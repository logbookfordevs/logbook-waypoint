import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const wxtPackage = await realpath(new URL('../node_modules/wxt/package.json', import.meta.url));
const { parseHTML } = createRequire(wxtPackage)('linkedom');
const pickerUrl = new URL('../public/content/modules/t3-picker.js', import.meta.url);

const THREADS = [
  { threadId: 'thread-site', title: 'Polish landing page', projectTitle: 'Site', status: 'running', suggested: true },
  { threadId: 'thread-other', title: 'Fix auth refresh', projectTitle: 'API', status: 'idle', suggested: false },
];

async function openPicker({ pending = 2, threads = { connected: true, scope: 'http://localhost:3000/*', threads: THREADS, lastThreadId: null } } = {}) {
  const { window } = parseHTML('<html><body><div id="root"></div><button id="opener">Send to T3</button></body></html>');
  window.innerHeight = 900;
  window.innerWidth = 1200;
  const root = window.document.querySelector('#root');
  const calls = { threads: 0, sends: [] };
  const context = vm.createContext({
    window,
    document: window.document,
    WaypointShadowHost: { getRoot: () => root },
    WaypointAnnotationStatus: { isActionable: annotation => annotation.status === 'pending' },
    WaypointAPI: {
      loadProjectAnnotations: async () => Array.from({ length: pending }, (_, index) => ({ id: `a${index}`, status: 'pending' })),
      getT3Threads: async () => { calls.threads += 1; return threads; },
      sendToT3: async threadId => { calls.sends.push(threadId); return { connected: true, delivery: 'queued' }; },
    },
    globalThis: null,
  });
  context.globalThis = context;
  vm.runInContext(await readFile(pickerUrl, 'utf8'), context, { filename: 't3-picker.js' });
  const opener = window.document.querySelector('#opener');
  opener.getBoundingClientRect = () => ({ top: 20, bottom: 56, right: 1180 });
  await context.WaypointT3Picker.toggle(opener);
  return { root, calls, opener };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('the picker always asks, preselecting the remembered thread', async () => {
  const { root, calls } = await openPicker({
    threads: { connected: true, scope: 'http://localhost:3000/*', threads: THREADS, lastThreadId: 'thread-other' },
  });

  assert.deepEqual(calls.sends, []);
  const panel = root.querySelector('.waypoint-t3-panel');
  assert.equal(panel.querySelector('input:checked').value, 'thread-other');

  panel.querySelector('.waypoint-t3-send').click();
  await settle();
  assert.deepEqual(calls.sends, ['thread-other']);
  assert.match(panel.textContent, /Asked “Fix auth refresh” to read 2 pending annotations/);
});

test('a settled thread is never preselected, even when remembered', async () => {
  const threads = [
    { threadId: 'thread-done', title: 'Finished work', projectTitle: 'Site', status: 'completed', suggested: true, settled: true },
    ...THREADS,
  ];
  const { root } = await openPicker({
    threads: { connected: true, scope: 'http://localhost:3000/*', threads, lastThreadId: 'thread-done' },
  });

  const panel = root.querySelector('.waypoint-t3-panel');
  assert.equal(panel.querySelector('input:checked').value, 'thread-site');
  assert.match(panel.querySelector('.is-settled').textContent, /settled/);
});

test('without a remembered thread, the picker preselects the page project and sends on confirm', async () => {
  const { root, calls } = await openPicker();

  assert.deepEqual(calls.sends, []);
  const panel = root.querySelector('.waypoint-t3-panel');
  assert.equal(panel.querySelector('input:checked').value, 'thread-site');
  assert.match(panel.textContent, /This project/);

  panel.querySelector('.waypoint-t3-send').click();
  await settle();
  assert.deepEqual(calls.sends, ['thread-site']);
  assert.match(panel.textContent, /Asked “Polish landing page” to read 2 pending annotations/);
});

test('nothing pending means no T3 call at all', async () => {
  const { root, calls } = await openPicker({ pending: 0 });
  assert.equal(calls.threads, 0);
  assert.match(root.querySelector('.waypoint-t3-panel').textContent, /No pending annotations/);
});

test('a missing T3 login shows the one-time connect command', async () => {
  const { root, calls } = await openPicker({ threads: { connected: false } });
  assert.deepEqual(calls.sends, []);
  assert.match(root.querySelector('.waypoint-t3-command').textContent, /waypoint t3 login --url/);
});

test('the toolbar button toggles the popover and reports its state', async () => {
  const { root, opener } = await openPicker();
  assert.equal(opener.getAttribute('aria-expanded'), 'true');
  root.querySelector('.waypoint-t3-panel').onkeydown({ key: 'Escape' });
  assert.equal(root.querySelector('.waypoint-t3-panel'), null);
  assert.equal(opener.getAttribute('aria-expanded'), 'false');
});
