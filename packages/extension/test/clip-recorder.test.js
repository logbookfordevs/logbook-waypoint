import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const wxtPackage = await realpath(new URL('../node_modules/wxt/package.json', import.meta.url));
const { parseHTML } = createRequire(wxtPackage)('linkedom');
const source = name => readFile(new URL(`../public/content/modules/${name}`, import.meta.url), 'utf8');

async function harness({ share, mediaDevices, supported = ['video/mp4', 'video/webm'] } = {}) {
  const { window } = parseHTML('<html><body><div id="host"></div></body></html>');
  const host = window.document.querySelector('#host');
  const keyListeners = new Set();
  const timers = new Map();
  const revoked = [];
  let timerId = 0;
  let onTrackEnded = null;
  let trackStopped = false;

  const track = {
    addEventListener: (type, fn) => { if (type === 'ended') onTrackEnded = fn; },
    stop: () => { trackStopped = true; },
  };
  class FakeRecorder {
    static isTypeSupported = type => supported.includes(type);
    state = 'inactive';
    listeners = {};
    addEventListener(type, fn) { this.listeners[type] = fn; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.listeners.dataavailable({ data: new Blob(['frames']) });
      this.listeners.stop();
    }
  }

  const context = vm.createContext({
    window: {
      addEventListener: (type, fn) => keyListeners.add(fn),
      removeEventListener: (type, fn) => keyListeners.delete(fn),
    },
    document: window.document,
    navigator: {
      platform: 'MacIntel',
      mediaDevices: mediaDevices === null ? undefined : {
        getDisplayMedia: share ?? (async () => ({ getTracks: () => [track], getVideoTracks: () => [track] })),
      },
    },
    MediaRecorder: FakeRecorder,
    Blob,
    URL: { createObjectURL: () => 'blob:clip', revokeObjectURL: url => revoked.push(url) },
    performance,
    requestAnimationFrame: fn => fn(),
    setTimeout: (fn, delay, ...args) => { timers.set(++timerId, { delay, run: () => fn(...args) }); return timerId; },
    clearTimeout: id => timers.delete(id),
    WaypointShadowHost: { getRoot: () => host, getHost: () => host },
    WaypointEvents: { emit: () => {} },
  });
  context.globalThis = context;
  vm.runInContext(await source('keyboard-shortcuts.js'), context);
  vm.runInContext(await source('clip-recorder.js'), context);

  const runTimer = () => {
    const [id, timer] = [...timers][0];
    timers.delete(id);
    timer.run();
    return timer.delay;
  };
  return {
    clip: context.WaypointClipRecorder,
    host,
    revoked,
    runTimer,
    finishCountdown: () => { for (let second = 0; second < 3; second += 1) runTimer(); },
    pressRecord: () => {
      const event = { code: 'KeyR', altKey: true, preventDefault() {}, stopImmediatePropagation() {} };
      [...keyListeners].forEach(fn => fn(event));
    },
    stopSharing: () => onTrackEnded(),
    isTrackStopped: () => trackStopped,
    isHidden: () => host.hasAttribute('data-waypoint-recording'),
    preview: () => host.querySelector('.waypoint-clip-panel video'),
    message: () => host.querySelector('.waypoint-clip-panel p')?.textContent,
    clickButton: label => [...host.querySelectorAll('button')].find(node => node.textContent === label).click(),
  };
}

test('Waypoint stays hidden until the shortcut finishes the clip, then offers a preview', async () => {
  const h = await harness();
  await h.clip.start();
  assert.equal(h.isHidden(), true);
  h.finishCountdown();
  assert.equal(h.host.querySelector('.waypoint-clip-countdown'), null);
  assert.equal(h.isHidden(), true);

  h.pressRecord();

  assert.equal(h.isHidden(), false);
  assert.equal(h.isTrackStopped(), true);
  assert.equal(h.clip.isBusy(), false);
  assert.ok(h.preview());
  assert.match(h.message(), /MP4$/);
});

test('stopping from the browser sharing bar keeps the clip', async () => {
  const h = await harness();
  await h.clip.start();
  h.finishCountdown();
  h.stopSharing();

  assert.ok(h.preview());
  assert.equal(h.isHidden(), false);
});

test('a clip ends by itself at the time limit', async () => {
  const h = await harness();
  await h.clip.start();
  h.finishCountdown();

  assert.equal(h.runTimer(), 60_000);
  assert.ok(h.preview());
});

test('finishing during the countdown cancels without a clip', async () => {
  const h = await harness();
  await h.clip.start();
  h.pressRecord();

  assert.equal(h.preview(), null);
  assert.equal(h.isHidden(), false);
  assert.equal(h.isTrackStopped(), true);
  assert.equal(h.clip.isBusy(), false);
});

test('declining the share prompt is silent, but a blocked page is explained', async () => {
  const refuse = message => async () => { throw Object.assign(new Error(message), { name: 'NotAllowedError' }); };
  const declined = await harness({ share: refuse('Permission denied') });
  await declined.clip.start();
  assert.equal(declined.host.querySelector('.waypoint-clip-panel'), null);
  assert.equal(declined.clip.isBusy(), false);

  const blocked = await harness({ share: refuse('Access to the feature "display-capture" is disallowed by permissions policy.') });
  await blocked.clip.start();
  assert.match(blocked.message(), /page blocks screen capture/);
});

test('pages without capture support explain the requirement', async () => {
  const h = await harness({ mediaDevices: null });
  await h.clip.start();

  assert.match(h.message(), /localhost or an HTTPS page/);
});

test('discarding a clip releases it', async () => {
  const h = await harness({ supported: ['video/webm'] });
  await h.clip.start();
  h.finishCountdown();
  h.pressRecord();
  assert.match(h.message(), /WEBM$/);
  h.clickButton('Discard');

  assert.equal(h.preview(), null);
  assert.deepEqual(h.revoked, ['blob:clip']);
});
