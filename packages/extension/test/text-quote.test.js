import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({ globalThis: null });
context.globalThis = context;
vm.runInContext(await readFile(new URL('../public/content/modules/text-quote.js', import.meta.url), 'utf8'), context);
const { quoteAt, locate } = context.WaypointTextQuote;

const PAGE = 'Focus Area lives in tab 1. Later, Focus Area appears again in tab 2 for video.';

test('a quote keeps the selected text with the text around it', () => {
  const start = PAGE.lastIndexOf('Focus Area');
  const quote = quoteAt(PAGE, start, start + 'Focus Area'.length);
  assert.equal(quote.exact, 'Focus Area');
  assert.equal(quote.prefix, 'cus Area lives in tab 1. Later, ');
  assert.equal(quote.suffix, ' appears again in tab 2 for vide');
});

test('whitespace-only selections are not quotes', () => {
  assert.equal(quoteAt(PAGE, 5, 6), null);
  assert.equal(quoteAt(PAGE, 5, 5), null);
});

test('a repeated passage is found again by its surrounding text', () => {
  const second = PAGE.lastIndexOf('Focus Area');
  const quote = quoteAt(PAGE, second, second + 'Focus Area'.length);
  assert.deepEqual({ ...locate(PAGE, quote) }, { start: second, end: second + 'Focus Area'.length });
});

test('the quote survives edits elsewhere on the page and disappears with its text', () => {
  const quote = quoteAt(PAGE, PAGE.indexOf('tab 2'), PAGE.indexOf('tab 2') + 5);
  const edited = `New intro paragraph. ${PAGE}`;
  assert.equal(edited.slice(locate(edited, quote).start, locate(edited, quote).end), 'tab 2');
  assert.equal(locate(PAGE.replace('tab 2', 'the video tab'), quote), null);
});
