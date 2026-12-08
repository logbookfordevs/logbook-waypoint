import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_T3_SCREENSHOTS, composeT3Message } from '../lib/t3-message.js';

const SCOPE = 'file:///Users/me/site/*';

function annotation(index, extra = {}) {
  return {
    id: `waypoint_1750000000000_note${String(index).padStart(5, '0')}`,
    url: 'file:///Users/me/site/report.html',
    comment: `Comment ${index}`,
    status: 'pending',
    selector: `#item-${index}`,
    viewport: { width: 390, height: 844 },
    element_context: { tag: 'button', classes: ['cta', 'primary', 'large'], text: '  Start   free trial ', position: { width: 120.4, height: 40 } },
    ...extra,
  };
}

test('each annotation reads like an inline comment on its element, without needing the CLI', () => {
  const { message, annotationIds } = composeT3Message({
    scope: SCOPE,
    annotations: [annotation(1, {
      comment: 'This button wraps on mobile\nand the label is too long',
      source_identity: { component_name: 'Hero', source_file_path: 'src/Hero.tsx', source_line_range: { start: 12, end: 30 } },
    })],
  });

  assert.deepEqual(annotationIds, ['waypoint_1750000000000_note00001']);
  assert.match(message, /^Waypoint · 1 pending annotation · file:\/\/\/Users\/me\/site\/\*/);
  assert.match(message, /1\. `waypoint_1750000000000_note00001` on \/report\.html · viewport 390×844/);
  assert.match(message, /> This button wraps on mobile\n {3}> and the label is too long/);
  assert.match(message, /<button\.cta\.primary> "Start free trial" · `#item-1` · 120×40 · Hero \(src\/Hero\.tsx:12-30\)/);
  assert.match(message, /claim each listed ID before editing/);
});

test('screenshots are numbered in send order and capped at what one T3 message can carry', () => {
  const annotations = Array.from({ length: 10 }, (_, index) => annotation(index, { screenshot: { attachment_id: `shot-${index}` } }));
  const { message, screenshots } = composeT3Message({ scope: SCOPE, annotations });

  assert.equal(screenshots.length, MAX_T3_SCREENSHOTS);
  assert.deepEqual(screenshots[0], { annotationId: annotations[0].id, targetIndex: 0 });
  assert.match(message, /Screenshot: image 8/);
  assert.doesNotMatch(message, /image 9/);
});

test('context that does not fit inline points the agent at inspect for that annotation only', () => {
  const { message } = composeT3Message({
    scope: SCOPE,
    annotations: [
      annotation(1, { design_intent: { schema_version: 1, workflow: 'impeccable', action: 'quieter' }, css: 'color: red' }),
      annotation(2),
    ],
  });

  assert.match(message, /Design Action: quieter; has element edits: see `waypoint inspect waypoint_1750000000000_note00001`/);
  assert.doesNotMatch(message, /inspect waypoint_1750000000000_note00002/);
});

test('large batches list the overflow by ID instead of dropping it', () => {
  const annotations = Array.from({ length: 23 }, (_, index) => annotation(index));
  const { message, annotationIds } = composeT3Message({ scope: SCOPE, annotations });

  assert.equal(annotationIds.length, 23);
  assert.match(message, /3 more: `waypoint_1750000000000_note00020`, `waypoint_1750000000000_note00021`, `waypoint_1750000000000_note00022`/);
  assert.match(message, /waypoint read file:\/\/\/Users\/me\/site\/\*/);
});

test('element edits made in the browser are spelled out inline', () => {
  const { message } = composeT3Message({
    scope: SCOPE,
    annotations: [annotation(1, { pending_changes: { marginTop: { original: '2px', value: '0px' }, fontSize: { original: '16px', value: '14px' } } })],
  });

  assert.match(message, /Element edits: marginTop: 2px → 0px; fontSize: 16px → 14px/);
  assert.doesNotMatch(message, /inspect waypoint_1750000000000_note00001/);
});

test('notes on quoted text carry only the quote and the comment, with no lifecycle work for the agent', () => {
  const quoted = { text_quote: { exact: 'Camera  Settings1 → Focus Area', prefix: '', suffix: '' }, selector: 'main > p', element_context: { tag: 'p', classes: ['lede'] } };
  const note = index => annotation(index, { note: true, targets: [quoted] });
  const { message, doneIds } = composeT3Message({ scope: SCOPE, annotations: [note(1), note(2)] });

  assert.deepEqual(doneIds, [note(1).id, note(2).id]);
  assert.match(message, /^Waypoint · 2 notes · /);
  assert.match(message, /1\. on \/report\.html/);
  assert.match(message, /- On "Camera Settings1 → Focus Area" in <p\.lede> · `main > p`/);
  assert.doesNotMatch(message, /`waypoint_1750000000000_note0000[12]`/);
  assert.match(message, /These are notes, marked done in Waypoint once sent; nothing to claim or resolve\./);
});

test('tasks keep their IDs next to notes, and a note with a Design Action stays a task', () => {
  const designNote = annotation(1, { note: true, design_intent: { schema_version: 1, workflow: 'impeccable', action: 'polish' } });
  const { message, doneIds } = composeT3Message({ scope: SCOPE, annotations: [designNote, annotation(2, { note: true })] });

  assert.deepEqual(doneIds, [annotation(2).id]);
  assert.match(message, /^Waypoint · 1 pending annotation, 1 note · /);
  assert.match(message, /1\. `waypoint_1750000000000_note00001` on/);
  assert.match(message, /2\. on \/report\.html/);
  assert.match(message, /Entries without an ID are notes, marked done once sent\./);
});
