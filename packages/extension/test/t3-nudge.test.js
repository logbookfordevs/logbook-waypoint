import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const moduleUrl = new URL('../public/background/t3-nudge.js', import.meta.url);

async function loadNudge({ responses, store = {} }) {
  const context = vm.createContext({ globalThis: null });
  context.globalThis = context;
  vm.runInContext(await readFile(moduleUrl, 'utf8'), context, { filename: 't3-nudge.js' });

  const requests = [];
  const events = [];
  const nudge = context.WaypointT3Nudge.create({
    serverUrl: () => 'http://127.0.0.1:3846',
    fetchImpl: async (url, options = {}) => {
      requests.push({ url, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null });
      events.push('fetch');
      const [status, payload] = responses.shift();
      return { ok: status < 400, status, json: async () => payload };
    },
    storage: {
      get: async keys => Object.fromEntries(keys.filter(key => key in store).map(key => [key, store[key]])),
      set: async values => Object.assign(store, values),
    },
    syncAnnotations: async () => { events.push('sync'); },
    randomId: () => 'request0001',
  });
  return { nudge, requests, events, store };
}

const THREADS = [
  { threadId: 'thread-site', title: 'Site work', suggested: true },
  { threadId: 'thread-other', title: 'Other', suggested: false },
];

test('sending syncs first, queues the nudge, and remembers the thread for that scope', async () => {
  const { nudge, requests, events, store } = await loadNudge({
    responses: [[200, { scope: 'http://localhost:3000/*', threadId: 'thread-site', delivery: 'queued' }]],
  });

  const result = await nudge.send('http://localhost:3000/account', 'thread-site');

  assert.deepEqual(events, ['sync', 'fetch']);
  assert.deepEqual(requests, [{
    url: 'http://127.0.0.1:3846/api/t3/nudge',
    method: 'POST',
    body: { threadId: 'thread-site', page: 'http://localhost:3000/account', requestId: 'request0001', markDone: false },
  }]);
  assert.equal(result.delivery, 'queued');
  assert.deepEqual(JSON.parse(JSON.stringify(store.waypointT3Targets)), { 'http://localhost:3000/*': 'thread-site' });
});

test('thread lists preselect the remembered thread only while T3 still offers it', async () => {
  const store = { waypointT3Targets: { 'http://localhost:3000/*': 'thread-other', 'http://localhost:4000/*': 'gone' } };
  const { nudge, requests } = await loadNudge({
    store,
    responses: [
      [200, { scope: 'http://localhost:3000/*', threads: THREADS }],
      [200, { scope: 'http://localhost:4000/*', threads: THREADS }],
    ],
  });

  assert.equal((await nudge.threads('http://localhost:3000/a?b=1')).lastThreadId, 'thread-other');
  assert.deepEqual(requests[0], { url: 'http://127.0.0.1:3846/api/t3/threads', method: 'POST', body: { page: 'http://localhost:3000/a?b=1' } });
  assert.equal((await nudge.threads('http://localhost:4000/')).lastThreadId, null);
});

test('a missing T3 login is reported as not connected rather than an error', async () => {
  const { nudge } = await loadNudge({ responses: [[409, { error: 'Run waypoint t3 login' }]] });
  const result = await nudge.threads('http://localhost:3000/');
  assert.equal(result.connected, false);
  assert.match(result.error, /t3 login/);
});

test('an unreachable Waypoint server explains how to start it', async () => {
  const context = vm.createContext({ globalThis: null });
  context.globalThis = context;
  vm.runInContext(await readFile(moduleUrl, 'utf8'), context);
  const nudge = context.WaypointT3Nudge.create({
    serverUrl: () => 'http://127.0.0.1:3846',
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
    storage: { get: async () => ({}), set: async () => {} },
    syncAnnotations: async () => {},
    randomId: () => 'request0001',
  });
  await assert.rejects(nudge.threads('http://localhost:3000/'), /waypoint start/);
});

test('drafting syncs first so the message reflects annotations made moments ago', async () => {
  const draft = { scope: 'http://localhost:3000/*', message: 'Waypoint · 1 pending annotation', annotationIds: ['a1'], screenshotCount: 0 };
  const { nudge, requests, events } = await loadNudge({ responses: [[200, draft]] });

  const result = await nudge.draft('http://localhost:3000/account');

  assert.deepEqual(events, ['sync', 'fetch']);
  assert.deepEqual(requests, [{ url: 'http://127.0.0.1:3846/api/t3/draft', method: 'POST', body: { page: 'http://localhost:3000/account' } }]);
  assert.equal(result.message, draft.message);
});

test('an edited message and its drafted annotations travel with the send', async () => {
  const { nudge, requests } = await loadNudge({ responses: [[200, { scope: 'http://localhost:3000/*', threadId: 'thread-site' }]] });

  await nudge.send('http://localhost:3000/', 'thread-site', { message: 'Edited', annotationIds: ['a1'], markDone: false });

  assert.deepEqual(requests[0].body, { threadId: 'thread-site', page: 'http://localhost:3000/', requestId: 'request0001', message: 'Edited', annotationIds: ['a1'], markDone: false });
});
