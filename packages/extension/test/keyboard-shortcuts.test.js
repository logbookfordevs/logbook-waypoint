import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

async function loadShortcuts(platform) {
  const source = await readFile(new URL('../public/content/modules/keyboard-shortcuts.js', import.meta.url), 'utf8');
  const context = vm.createContext({ navigator: { platform } });
  context.globalThis = context;
  vm.runInContext(source, context);
  return context.WaypointShortcuts;
}

const press = (code, modifiers = {}) => ({
  code,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  ...modifiers,
});

test('Option shortcuts match the physical key even when macOS types a symbol', async () => {
  const shortcuts = await loadShortcuts('MacIntel');

  assert.equal(shortcuts.actionFor({ ...press('KeyA', { altKey: true }), key: 'å' }), 'annotate');
  assert.equal(shortcuts.actionFor(press('KeyJ', { altKey: true })), 'mode');
  assert.equal(shortcuts.actionFor(press('KeyQ', { altKey: true })), 'queue');
  assert.equal(shortcuts.actionFor(press('KeyH', { altKey: true })), 'visibility');
});

test('shortcuts ignore plain typing, other modifier chords, and key repeat', async () => {
  const shortcuts = await loadShortcuts('MacIntel');

  assert.equal(shortcuts.actionFor(press('KeyA')), null);
  assert.equal(shortcuts.actionFor(press('KeyA', { altKey: true, metaKey: true })), null);
  assert.equal(shortcuts.actionFor(press('KeyA', { altKey: true, shiftKey: true })), null);
  assert.equal(shortcuts.actionFor(press('KeyA', { altKey: true, repeat: true })), null);
  assert.equal(shortcuts.actionFor(press('KeyZ', { altKey: true })), null);
});

test('shortcut hints follow the platform convention', async () => {
  const mac = await loadShortcuts('MacIntel');
  const windows = await loadShortcuts('Win32');

  assert.equal(mac.hint('queue'), '⌥Q');
  assert.equal(windows.hint('queue'), 'Alt+Q');
  assert.equal(mac.aria('queue'), 'Alt+Q');
});

test('no shortcut deletes annotations', async () => {
  const shortcuts = await loadShortcuts('MacIntel');

  assert.ok(shortcuts.BINDINGS.every(binding => !/delete|clear/i.test(binding.action)));
});
