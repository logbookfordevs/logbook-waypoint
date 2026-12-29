import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(await realpath(new URL('../node_modules/wxt/package.json', import.meta.url)));
const { parseHTML } = require('linkedom');

async function harness(stored = {}, href = 'https://example.com/app?page=1') {
  const { window } = parseHTML('<html><body><h1 id="target">Title</h1><div id="host"></div></body></html>');
  const root = window.document.querySelector('#host').attachShadow({ mode: 'open' });
  const listeners = [], events = new Map(), messages = [];
  const storage = structuredClone(stored);
  const rect = { left: 20, right: 120, top: 60, bottom: 90, width: 100, height: 30 };
  window.HTMLElement.prototype.getBoundingClientRect = () => rect;
  window.HTMLElement.prototype.setPointerCapture = () => {};
  window.HTMLElement.prototype.hasPointerCapture = () => false;
  window.HTMLElement.prototype.setCustomValidity = () => {};
  window.HTMLElement.prototype.reportValidity = () => true;
  window.getComputedStyle = () => ({ overflowX: 'visible', overflowY: 'visible' });
  window.location = new URL(href);
  window.innerWidth = 1000; window.innerHeight = 800; window.confirm = () => true;
  const ctx = vm.createContext({
    window, document: window.document, URL, structuredClone, console,
    navigator: { clipboard: { writeText: async () => {} } },
    requestAnimationFrame: () => 1, setInterval: () => 1,
    chrome: {
      storage: {
        local: { get: async () => structuredClone(storage), set: async values => Object.assign(storage, values) },
        onChanged: { addListener: callback => listeners.push(callback) },
      },
      runtime: { sendMessage: async request => {
        messages.push(request);
        try {
          storage.waypointJournals = ctx.WaypointJournalModel.apply(storage.waypointJournals, request.command, { id: `id-${messages.length}`, now: '2026-09-25' });
          return { success: true, data: structuredClone(storage.waypointJournals) };
        } catch (error) { return { success: false, error: error.message }; }
      } },
    },
    WaypointEvents: {
      on: (name, handler) => { if (!events.has(name)) events.set(name, []); events.get(name).push(handler); },
      emit: (name, value) => events.get(name)?.forEach(fn => fn(value)),
    },
    WaypointShadowHost: { getRoot: () => root, isVisible: () => true },
    WaypointAnnotationPopover: { dismiss() {} }, WaypointBadgeManager: { clearAll() {} },
    WaypointQueuePanel: { close() {} }, WaypointInspectionMode: { isActive: () => false, tempDisable() {} },
    WaypointMultiTargetSelection: { shouldHandle: () => false },
    WaypointAPI: { loadAnnotations: async () => [], getSkipDeleteConfirm: async () => false },
    WaypointElementContext: {
      generateSelector: target => `#${target.id}`,
      generate: async target => ({ selector: `#${target.id}`, tag: 'h1', text: target.textContent, classes: [] }),
      findElementBySelector: target => window.document.querySelector(target.selector),
    },
  });
  ctx.globalThis = ctx;
  for (const path of ['annotation-page.js', 'journal-model.js', 'content/modules/journal-geometry.js', 'content/modules/journal-mode.js']) {
    vm.runInContext(await readFile(new URL(`../public/${path}`, import.meta.url), 'utf8'), ctx);
  }
  await ctx.WaypointJournal.init();
  const toolbar = window.document.createElement('div');
  toolbar.innerHTML = '<button class="waypoint-tb-annotate">Pen</button>';
  root.appendChild(toolbar); ctx.WaypointJournal.attachToolbar(toolbar);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const click = async text => {
    const btn = [...root.querySelectorAll('button')].find(b => b.textContent === text || b.getAttribute('aria-label') === text);
    assert.ok(btn, `Button exists: ${text}`); btn.click(); await flush();
  };
  return { ctx, window, root, storage, messages, click, flush };
}

test('Waypoint opens in Agent mode on dev hosts and Journal mode on other sites, remembering each choice separately', async () => {
  const local = await harness({}, 'http://localhost:5173/settings');
  assert.equal(local.ctx.WaypointJournal.isActive(), false, 'dev hosts default to Agent');

  const site = await harness({}, 'https://staging.example.com/settings');
  assert.equal(site.ctx.WaypointJournal.isActive(), true, 'other sites default to Journal');
  await site.click('Agent');
  assert.deepEqual({ ...site.storage.waypointAnnotationModeByHost }, { site: 'agent' });

  const reviewer = await harness(site.storage, 'https://www.example.org/');
  assert.equal(reviewer.ctx.WaypointJournal.isActive(), false, 'a reviewer who chose Agent keeps it on other sites');
  const developer = await harness(site.storage, 'http://127.0.0.1:3000/');
  assert.equal(developer.ctx.WaypointJournal.isActive(), false);
  await developer.click('Journal');
  assert.deepEqual({ ...developer.storage.waypointAnnotationModeByHost }, { site: 'agent', dev: 'journal' });
});

async function createJournal(h, name = 'Personal') {
  const form = h.root.querySelector('form');
  form.querySelector('input').value = name;
  form.dispatchEvent(new h.window.Event('submit', { cancelable: true }));
  await h.flush();
}

test('toolbar switches modes directly without opening the journal picker and retains collections', async () => {
  const h = await harness();
  await h.click('Journal');
  assert.equal(h.ctx.WaypointJournal.isActive(), true);
  assert.equal(h.root.querySelector('.waypoint-journal-panel'), null);
  assert.equal(h.root.querySelector('[data-mode="journal"]').getAttribute('aria-pressed'), 'true');
  h.ctx.WaypointJournal.openMenu();
  await createJournal(h);
  await h.click('Agent');
  assert.equal(h.ctx.WaypointJournal.isActive(), false);
  assert.equal(h.root.querySelector('.waypoint-journal-panel'), null);
  await h.click('Journal');
  assert.equal(h.root.querySelector('.waypoint-journal-panel'), null);
  h.ctx.WaypointJournal.openMenu();
  assert.equal(h.root.querySelector('select option').value, h.storage.waypointJournals.journals[0].id);
  assert.equal(h.root.querySelector('.waypoint-journal-panel [data-mode]'), null);
});

test('mode switch is icon-only with accessible names, and the keyboard toggle flips between modes', async () => {
  const h = await harness();
  const controls = [...h.root.querySelectorAll('.waypoint-journal-mode-switch [data-mode]')];

  assert.deepEqual(controls.map(control => control.getAttribute('aria-label')), ['Agent', 'Journal']);
  assert.ok(controls.every(control => control.querySelector('svg')));
  assert.ok(controls.every(control => !control.firstChild.textContent));

  const startedInJournal = h.ctx.WaypointJournal.isActive();
  assert.equal(h.ctx.WaypointJournal.toggleMode(), true);
  await h.flush();
  assert.equal(h.ctx.WaypointJournal.isActive(), !startedInJournal);
  assert.equal(h.root.querySelector('[data-mode="journal"]').getAttribute('aria-pressed'), String(!startedInJournal));

  h.ctx.WaypointJournal.toggleMode();
  await h.flush();
  assert.equal(h.ctx.WaypointJournal.isActive(), startedInJournal);
});

test('journal notes stay open across click-away and reload, and hide together without changing saved data', async () => {
  const h = await harness();
  await h.click('Journal'); h.ctx.WaypointJournal.openMenu(); await createJournal(h);
  h.ctx.WaypointEvents.emit('inspection:elementClicked', { element: h.window.document.querySelector('#target') });
  await h.flush();
  assert.ok(h.root.querySelector('.waypoint-journal-saved textarea'), 'new pins use the compact taped-note editor');
  h.root.querySelector('textarea').value = 'A personal observation';
  await h.click('Save note');
  assert.equal(h.messages.at(-1).action, 'journalCommand');
  assert.equal(h.storage.waypointAnnotations, undefined);
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].comment, 'A personal observation');
  assert.ok(h.root.querySelector('.waypoint-journal-copy'));
  assert.equal(h.root.querySelector('[aria-label="Edit note"]'), null, 'no separate pencil control');
  h.window.document.dispatchEvent(new h.window.Event('pointerdown'));
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 1);
  const visibilityIcon = () => h.root.querySelector('[aria-label="Hide journal"], [aria-label="Show journal"]').querySelector('path').getAttribute('d');
  const openEye = visibilityIcon();
  await h.click('Hide journal');
  assert.equal(h.root.querySelector('.waypoint-journal-note'), null);
  assert.equal(h.root.querySelectorAll('.waypoint-journal-pin').length, 0);
  assert.notEqual(visibilityIcon(), openEye, 'a hidden journal shows a closed eye');
  assert.match(visibilityIcon(), /M2 2l20 20/);
  await h.click('Show journal');
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 1);
  assert.equal(visibilityIcon(), openEye);
  const reloaded = await harness(h.storage);
  assert.equal(reloaded.ctx.WaypointJournal.isActive(), true);
  assert.equal(reloaded.root.querySelectorAll('.waypoint-journal-pin').length, 1);
  assert.equal(reloaded.root.querySelectorAll('.waypoint-journal-saved').length, 1);
  await reloaded.click('Agent');
  assert.equal(reloaded.root.querySelectorAll('.waypoint-journal-pin').length, 0);
  assert.equal(reloaded.storage.waypointJournals.journals[0].entries.length, 1);
});

test('missing Targets remain manageable and reattach without deleting their note', async () => {
  const state = { waypointAnnotationModeByHost: { site: 'journal' }, waypointJournals: { version: 1, journals: [{ id: 'j', name: 'Personal', scope: 'https://example.com/app?page=1', entries: [{ id: 'e', comment: 'Keep me', seed: 1, targets: [{ selector: '#gone' }] }] }] } };
  const h = await harness(state);
  h.ctx.WaypointJournal.openMenu();
  assert.match(h.root.querySelector('.waypoint-journal-panel').textContent, /Target 1 is missing/);
  await h.click('Reattach');
  h.ctx.WaypointEvents.emit('inspection:elementClicked', { element: h.window.document.querySelector('#target') });
  await h.flush(); await h.flush();
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].targets[0].selector, '#target');
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].comment, 'Keep me');
});

test('a rejected save leaves the draft open with an actionable error', async () => {
  const h = await harness();
  await h.click('Journal'); h.ctx.WaypointJournal.openMenu(); await createJournal(h);
  h.ctx.WaypointEvents.emit('inspection:elementClicked', { element: h.window.document.querySelector('#target') });
  await h.flush();
  h.root.querySelector('textarea').value = 'Do not lose this';
  h.ctx.chrome.runtime.sendMessage = async () => ({ success: false, error: 'Storage is full. Free some space and try again.' });
  await h.click('Save note');
  assert.equal(h.root.querySelector('textarea').value, 'Do not lose this');
  assert.match(h.root.querySelector('[role="alert"]').textContent, /Storage is full/);
});

test('all entries render together and global visibility, editing, and deletion preserve the other notes', async () => {
  const state = { waypointAnnotationModeByHost: { site: 'journal' }, waypointJournals: { version: 1, journals: [{ id: 'j', name: 'Personal', scope: 'https://example.com/app?page=1', entries: ['First note', 'Second note'].map((comment, index) => ({ id: `e${index}`, comment, seed: index, targets: [{ selector: '#target' }] })) }] } };
  const h = await harness(state);
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 2);
  await h.click('Hide journal');
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 0);
  assert.equal(h.storage.waypointJournals.journals[0].entries.length, 2);
  await h.click('Show journal');
  const originalCard = h.root.querySelector('.waypoint-journal-saved');
  originalCard.querySelector('.waypoint-journal-copy').dispatchEvent(new h.window.Event('dblclick'));
  await h.flush();
  assert.equal(h.root.querySelector('.waypoint-journal-editing'), originalCard, 'double click edits the same taped note');
  h.root.querySelector('textarea').value = 'Updated first note';
  await h.click('Save note');
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 2);
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].comment, 'Updated first note');
  assert.equal(h.storage.waypointJournals.journals[0].entries[1].comment, 'Second note');
  await h.click('Delete note');
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 1);
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].comment, 'Second note');
});


test('dragging a note header retains its new position without changing its text', async () => {
  const h = await harness({ waypointAnnotationModeByHost: { site: 'journal' }, waypointJournals: { version: 1, journals: [{ id: 'j', name: 'Personal', scope: 'https://example.com/app?page=1', entries: [{ id: 'e', comment: 'Move me', seed: 1, targets: [{ selector: '#target' }] }] }] } });
  const card = h.root.querySelector('.waypoint-journal-saved');
  const dispatch = (target, type, x, y) => {
    const event = new h.window.Event(type, { bubbles: true });
    Object.assign(event, { button: 0, pointerId: 1, clientX: x, clientY: y });
    target.dispatchEvent(event);
  };
  Object.defineProperty(card, 'offsetWidth', { value: 200 });
  Object.defineProperty(card, 'offsetHeight', { value: 100 });
  dispatch(card.querySelector('.waypoint-journal-heading'), 'pointerdown', 30, 70);
  dispatch(card, 'pointermove', 130, 170);
  assert.equal(card.style.left, '120px');
  assert.equal(card.style.top, '160px');
  dispatch(card, 'pointerup', 130, 170);
  assert.equal(card.classList.contains('waypoint-journal-dragging'), false);
  assert.equal(card.style.left, '120px');
  assert.equal(h.storage.waypointJournals.journals[0].entries[0].comment, 'Move me');
});

test('journal menu prioritizes selection and reveals creation only when requested', async () => {
  const h = await harness();
  await h.click('Journal'); h.ctx.WaypointJournal.openMenu();
  assert.equal(h.root.querySelector('form').hidden, false, 'first journal is immediately creatable');
  await createJournal(h);
  assert.equal(h.root.querySelector('form').hidden, true);
  assert.equal(h.root.querySelector('.waypoint-journal-count').textContent, '0 notes');
  assert.ok(h.root.querySelector('.waypoint-journal-picker [aria-label="Hide journal"]'));
  await h.click('New journal');
  assert.equal(h.root.querySelector('form').hidden, false);
  await createJournal(h, 'Second journal');
  assert.equal(h.storage.waypointJournals.journals.length, 2);
  assert.equal(h.root.querySelector('form').hidden, true);
  let storageTab;
  h.ctx.WaypointToolbar = { openDataStorage: tab => { storageTab = tab; } };
  await h.click('Journal storage');
  assert.equal(storageTab, 'journal');
  assert.equal(h.root.querySelector('.waypoint-journal-panel'), null);
});

test('first journal pen click creates a collection and resumes selection without a stuck toolbar', async () => {
  const h = await harness({ waypointAnnotationModeByHost: { site: 'journal' } });
  let active = false;
  h.ctx.WaypointInspectionMode.isActive = () => active;
  h.ctx.WaypointEvents.on('inspection:start', () => { active = true; h.ctx.WaypointEvents.emit('inspection:started'); });
  h.ctx.WaypointEvents.on('inspection:stop', () => { if (!active) return; active = false; h.ctx.WaypointEvents.emit('inspection:stopped'); });
  h.ctx.WaypointAPI = new Proxy(h.ctx.WaypointAPI, { get(target, key) { return target[key] || (async () => key === 'checkServerStatus' ? { connected: false } : null); } });
  h.ctx.navigator.platform = 'MacIntel';
  h.ctx.chrome.runtime.getURL = path => path;
  h.ctx.WaypointTheme = { get: () => 'light' };
  vm.runInContext(await readFile(new URL('../public/content/modules/keyboard-shortcuts.js', import.meta.url), 'utf8'), h.ctx);
  vm.runInContext(await readFile(new URL('../public/content/modules/floating-toolbar.js', import.meta.url), 'utf8'), h.ctx);
  await h.ctx.WaypointToolbar.init();
  const pen = h.root.querySelector('.waypoint-toolbar .waypoint-tb-annotate');
  assert.ok(pen);
  pen.click();
  assert.equal(active, false, 'journal with no collection refuses selection');
  assert.equal(pen.classList.contains('active'), false, 'toolbar must not stay selected after a nested stop');
  await h.flush();
  assert.equal(h.storage.waypointJournals.journals.length, 1);
  assert.equal(active, true, 'selection resumes after automatic journal creation');
  assert.equal(pen.classList.contains('active'), true);
  pen.click();
  assert.equal(active, false, 'pen still stops normally');
  pen.click();
  assert.equal(active, true, 'pen can restart normally');
});

test('journal opens immediately without source probes or screenshot capture', async () => {
  const h = await harness();
  await h.click('Journal'); h.ctx.WaypointJournal.openMenu(); await createJournal(h);
  let stopped = false, fullCaptureCalls = 0;
  h.ctx.WaypointEvents.on('inspection:stop', () => { stopped = true; });
  h.ctx.WaypointElementContext.generate = () => { fullCaptureCalls++; return new Promise(() => {}); };
  h.ctx.WaypointEvents.emit('inspection:elementClicked', { element: h.window.document.querySelector('#target') });
  assert.equal(stopped, true);
  assert.ok(h.root.querySelector('textarea'), 'editor opens without waiting for asynchronous capture');
  assert.equal(fullCaptureCalls, 0, 'Journal does not request Agent source or screenshot context');
  h.root.querySelector('textarea').value = 'Quick thought';
  await h.click('Save note');
  const target = h.storage.waypointJournals.journals[0].entries[0].targets[0];
  assert.equal(target.selector, '#target');
  assert.equal(target.element_context.text, 'Title');
});

function imageClipboard(h, write) {
  h.ctx.Blob = Blob;
  h.ctx.atob = atob;
  h.ctx.ClipboardItem = class { constructor(data) { this.data = data; } };
  h.ctx.requestAnimationFrame = callback => { queueMicrotask(callback); return 1; };
  h.ctx.navigator.clipboard.write = write;
}

test('clear all Journal data requires confirmation and preserves Agent storage across all page scopes', async () => {
  const h = await harness({ waypointAnnotationModeByHost: { site: 'journal' }, waypointAnnotations: [{ id: 'agent-note' }], waypointJournals: {
    version: 1, journals: [
      { id: 'one', name: 'Here', scope: 'https://example.com/app?page=1', url: 'https://example.com/app?page=1', entries: [{ id: 'note', comment: 'A saved note', targets: [{ selector: '#target' }], seed: 1 }] },
      { id: 'two', name: 'Elsewhere', scope: 'https://elsewhere.test/', url: 'https://elsewhere.test/', entries: [] },
    ],
  } });
  const container = h.window.document.createElement('div'); h.root.appendChild(container);
  h.ctx.WaypointJournal.renderStorage(container);
  h.window.confirm = () => false;
  await h.click('Clear all Journal data');
  assert.equal(h.storage.waypointJournals.journals.length, 2);
  assert.equal(h.messages.length, 0);
  h.window.confirm = message => { assert.match(message, /all 2 journals/); return true; };
  await h.click('Clear all Journal data');
  assert.equal(h.storage.waypointJournals.journals.length, 0);
  assert.deepEqual(h.storage.waypointAnnotations, [{ id: 'agent-note' }]);
  assert.equal(h.root.querySelectorAll('.waypoint-journal-pin').length, 0);
  assert.equal(h.root.querySelectorAll('.waypoint-journal-saved').length, 0);
  assert.match(container.textContent, /No stored journals/);
  assert.equal(container.querySelector('button'), null);
});

test('journal copy captures PNG artwork with controls hidden and restores them before delivering the image', async () => {
  const h = await harness({ waypointAnnotationModeByHost: { site: 'journal' } });
  let copied;
  imageClipboard(h, async items => { copied = await items[0].data['image/png']; });
  h.ctx.chrome.runtime.sendMessage = async request => {
    assert.equal(request.action, 'captureVisibleTabScreenshot');
    assert.equal(h.root.host.hasAttribute('data-waypoint-journal-capture'), true);
    return { success: true, dataUrl: 'data:image/png;base64,aW1hZ2U=' };
  };
  assert.equal(await h.ctx.WaypointJournal.copy(), true);
  assert.equal(copied.type, 'image/png');
  assert.equal(await copied.text(), 'image');
  assert.equal(h.root.host.hasAttribute('data-waypoint-journal-capture'), false);
  assert.equal(h.storage.waypointJournals, undefined, 'copy does not change stored notes');
});

test('failed capture or clipboard write restores journal controls and reports a recoverable error', async () => {
  for (const failsCapture of [true, false]) {
    const h = await harness({ waypointAnnotationModeByHost: { site: 'journal' } });
    imageClipboard(h, async items => {
      if (!failsCapture) throw new Error('Clipboard permission denied.');
      await items[0].data['image/png'];
    });
    h.ctx.chrome.runtime.sendMessage = async () => failsCapture
      ? { success: false, error: 'Capture permission denied.' }
      : { success: true, dataUrl: 'data:image/png;base64,aW1hZ2U=' };
    assert.equal(await h.ctx.WaypointJournal.copy(), false);
    assert.equal(h.root.host.hasAttribute('data-waypoint-journal-capture'), false);
    assert.match(h.root.querySelector('[role="alert"]').textContent, /permission denied/);
  }
});


test('saving new journal notes resumes selection for consecutive pins while editing does not', async () => {
  const h = await harness();
  await h.click('Journal'); h.ctx.WaypointJournal.openMenu(); await createJournal(h);
  let selecting = false;
  h.ctx.WaypointEvents.on('inspection:start', () => { selecting = true; h.ctx.WaypointEvents.emit('inspection:started'); });
  h.ctx.WaypointEvents.on('inspection:stop', () => { selecting = false; h.ctx.WaypointEvents.emit('inspection:stopped'); });
  for (const comment of ['First thought', 'Another thought']) {
    if (comment === 'First thought') h.ctx.WaypointEvents.emit('inspection:start');
    assert.equal(selecting, true, 'next pin needs no pen activation');
    h.ctx.WaypointEvents.emit('inspection:elementClicked', { element: h.window.document.querySelector('#target') });
    await h.flush();
    assert.equal(selecting, false, 'selection pauses while writing');
    h.root.querySelector('textarea').value = comment;
    await h.click('Save note');
    assert.equal(selecting, true, 'successful creation resumes selection');
  }
  assert.equal(h.storage.waypointJournals.journals[0].entries.length, 2);
  h.ctx.WaypointEvents.emit('inspection:stop');
  h.root.querySelector('[aria-label="Edit note: First thought"]').dispatchEvent(new h.window.Event('dblclick'));
  await h.flush();
  h.root.querySelector('textarea').value = 'Revised thought';
  await h.click('Save note');
  assert.equal(selecting, false, 'editing existing notes does not activate the pen');
});

test('Agent mode has its own screenshot button and explains failures outside the Journal panel', async () => {
  const h = await harness({ waypointAnnotationModeByHost: { site: 'agent' } });
  h.ctx.WaypointAPI = new Proxy(h.ctx.WaypointAPI, { get(target, key) { return target[key] || (async () => key === 'checkServerStatus' ? { connected: false } : null); } });
  h.ctx.WaypointQueuePanel = { close() {} };
  h.ctx.navigator.platform = 'MacIntel';
  h.ctx.chrome.runtime.getURL = path => path;
  for (const name of ['keyboard-shortcuts', 'floating-toolbar']) {
    vm.runInContext(await readFile(new URL(`../public/content/modules/${name}.js`, import.meta.url), 'utf8'), h.ctx);
  }
  h.ctx.WaypointShadowHost.isVisible = () => true;
  await h.ctx.WaypointToolbar.init();
  const screenshot = h.root.querySelector('.waypoint-tb-screenshot');
  assert.equal(screenshot.hasAttribute('hidden'), false);

  h.ctx.navigator.clipboard = undefined;
  assert.equal(h.ctx.WaypointToolbar.runShortcut('screenshot'), true);
  await h.flush();
  assert.equal(h.root.querySelector('.waypoint-journal-panel'), null);
  assert.match(h.root.querySelector('.waypoint-confirm-backdrop').textContent, /Image copying is unavailable/);

  h.ctx.WaypointJournal.toggleMode();
  await h.flush();
  assert.equal(screenshot.hasAttribute('hidden'), true, 'Journal keeps its single camera button');
});
