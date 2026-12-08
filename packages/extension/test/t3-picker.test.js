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
  const calls = { threads: 0, sends: [], payloads: [] };
  const context = vm.createContext({
    window,
    document: window.document,
    WaypointShadowHost: { getRoot: () => root },
    WaypointAPI: {
      getT3Draft: async () => ({
        scope: 'http://localhost:3000/*',
        message: 'Waypoint · draft message',
        markDoneMessage: 'Waypoint · done message',
        markDoneCount: pending,
        annotationIds: Array.from({ length: pending }, (_, index) => `a${index}`),
        screenshotCount: pending ? 1 : 0,
      }),
      getT3Threads: async () => { calls.threads += 1; return threads; },
      sendToT3: async (threadId, payload) => {
        calls.sends.push(threadId);
        calls.payloads.push(payload);
        return { connected: true, annotationCount: payload.annotationIds.length, screenshotCount: 1 };
      },
    },
    globalThis: null,
  });
  context.globalThis = context;
  vm.runInContext(await readFile(pickerUrl, 'utf8'), context, { filename: 't3-picker.js' });
  const opener = window.document.querySelector('#opener');
  opener.getBoundingClientRect = () => ({ top: 20, bottom: 56, right: 1180 });
  await context.WaypointT3Picker.toggle(opener);
  return { root, calls, opener, window };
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
  assert.match(panel.textContent, /Sent 2 annotations and 1 screenshot to “Fix auth refresh”/);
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
  assert.match(panel.textContent, /Sent 2 annotations and 1 screenshot to “Polish landing page”/);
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

test('the message is previewed, editable, and sent as edited with the drafted annotations', async () => {
  const { root, calls } = await openPicker();
  const panel = root.querySelector('.waypoint-t3-panel');
  assert.match(panel.querySelector('.waypoint-t3-preview summary').textContent, /2 annotations · 1 screenshot/);

  const field = panel.querySelector('.waypoint-t3-message');
  assert.equal(field.value, 'Waypoint · draft message');
  field.value = 'Waypoint · draft message\nKeep the brand color.';
  panel.querySelector('.waypoint-t3-send').click();
  await settle();

  assert.deepEqual(JSON.parse(JSON.stringify(calls.payloads)), [{
    message: 'Waypoint · draft message\nKeep the brand color.',
    annotationIds: ['a0', 'a1'],
    markDone: false,
  }]);
});

test('an emptied message is not sent', async () => {
  const { root, calls } = await openPicker();
  const panel = root.querySelector('.waypoint-t3-panel');
  panel.querySelector('.waypoint-t3-message').value = '   ';
  panel.querySelector('.waypoint-t3-send').click();
  await settle();
  assert.deepEqual(calls.sends, []);
  assert.match(panel.querySelector('.waypoint-t3-feedback').textContent, /empty/);
});

test('mark done starts unchecked and, when ticked, swaps in the done message and asks the server to mark them', async () => {
  const { root, calls, window } = await openPicker();
  const panel = root.querySelector('.waypoint-t3-panel');
  const checkbox = panel.querySelector('.waypoint-t3-mark-done');
  assert.notEqual(checkbox.checked, true);

  checkbox.checked = true;
  checkbox.dispatchEvent(new window.Event('change'));
  assert.equal(panel.querySelector('.waypoint-t3-message').value, 'Waypoint · done message');

  panel.querySelector('.waypoint-t3-send').click();
  await settle();
  assert.equal(calls.payloads[0].markDone, true);
  assert.equal(calls.payloads[0].message, 'Waypoint · done message');
});
