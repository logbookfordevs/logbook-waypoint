import { targetHasScreenshot } from './annotation-media.js';
import { annotationTargets } from './annotation-summary.js';

export const MAX_T3_SCREENSHOTS = 8;
export const MAX_T3_MESSAGE_LENGTH = 100_000;
const MAX_DETAILED_ANNOTATIONS = 20;
const MAX_COMMENT_LENGTH = 2_000;
const MAX_TEXT_SNIPPET = 80;
const MAX_QUOTE_LENGTH = 300;

function truncate(value, length) {
  const text = String(value ?? '').trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function oneLine(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function pagePath(annotationUrl, scope) {
  const base = scope.endsWith('*') ? scope.slice(0, -1) : scope;
  if (annotationUrl?.startsWith(base)) return `/${annotationUrl.slice(base.length).replace(/^\//, '')}`;
  return annotationUrl ?? '';
}

function elementLabel(target) {
  const context = target?.element_context ?? {};
  const tag = context.tag || 'element';
  const id = context.id ? `#${context.id}` : '';
  const classes = Array.isArray(context.classes) ? context.classes.slice(0, 2).map(name => `.${name}`).join('') : '';
  const text = oneLine(context.text);
  return `<${tag}${id}${classes}>${text ? ` "${truncate(text, MAX_TEXT_SNIPPET)}"` : ''}`;
}

function sourceLabel(target) {
  const identity = target?.source_identity ?? target ?? {};
  const file = identity.source_file_path;
  const range = identity.source_line_range;
  const lines = typeof range === 'string' && range
    ? `:${range}`
    : Number.isFinite(range?.start)
      ? `:${range.start}${Number.isFinite(range.end) && range.end !== range.start ? `-${range.end}` : ''}`
      : '';
  const location = file ? `${file}${lines}` : '';
  const component = identity.component_name;
  if (component && location) return `${component} (${location})`;
  return component || location || '';
}

function sizeLabel(target) {
  const position = target?.element_context?.position;
  if (!Number.isFinite(position?.width) || !Number.isFinite(position?.height)) return '';
  return `${Math.round(position.width)}×${Math.round(position.height)}`;
}

function quoteLine(target) {
  const context = target.element_context ?? {};
  const classes = Array.isArray(context.classes) ? context.classes.slice(0, 2).map(name => `.${name}`).join('') : '';
  const where = [`<${context.tag || 'element'}${classes}>`, target.selector ? `\`${target.selector}\`` : null].filter(Boolean).join(' · ');
  return `On "${truncate(oneLine(target.text_quote.exact), MAX_QUOTE_LENGTH)}" in ${where}`;
}

function targetLine(target) {
  if (target?.text_quote?.exact) return quoteLine(target);
  const parts = [elementLabel(target)];
  if (target?.selector) parts.push(`\`${target.selector}\``);
  const size = sizeLabel(target);
  if (size) parts.push(size);
  const source = sourceLabel(target);
  if (source) parts.push(source);
  return parts.join(' · ');
}

function viewportLabel(targets) {
  const viewport = targets.find(target => target?.viewport)?.viewport;
  if (!Number.isFinite(viewport?.width) || !Number.isFinite(viewport?.height)) return '';
  return `viewport ${viewport.width}×${viewport.height}`;
}

function extraContextNotes(annotation) {
  const notes = [];
  if (annotation.design_intent?.action) notes.push(`Design Action: ${annotation.design_intent.action}`);
  else if (annotation.design_intent) notes.push('Design Action');
  if (annotation.variant_intent || annotation.variant_request) notes.push('asks for variants');
  if (annotation.css && !elementEdits(annotation)) notes.push('has element edits');
  if (annotation.has_attachments || annotation.attachments?.length) notes.push('has image attachments');
  return notes;
}

function elementEdits(annotation) {
  const changes = annotation.pending_changes;
  if (!changes || typeof changes !== 'object') return '';
  return Object.entries(changes)
    .filter(([, change]) => change && typeof change === 'object' && 'value' in change)
    .slice(0, 12)
    .map(([property, change]) => `${property}: ${oneLine(change.original) || '(unset)'} → ${oneLine(change.value)}`)
    .join('; ');
}

function quoteComment(comment) {
  const text = truncate(comment, MAX_COMMENT_LENGTH) || '(no comment)';
  return text.split('\n').map(line => `   > ${line}`).join('\n');
}

export function isNote(annotation) {
  return annotation.note === true
    && annotation.design_intent === undefined
    && annotation.variant_intent === undefined
    && annotation.variant_request === undefined;
}

function footer({ tracked, done }) {
  if (!tracked) return 'These are notes, marked done in Waypoint once sent; nothing to claim or resolve.';
  const lifecycle = 'Use the waypoint skill: claim each listed ID before editing, resolve it when done.';
  const rest = done ? ' Entries without an ID are notes, marked done once sent.' : '';
  return `${lifecycle}${rest} \`waypoint inspect <id>\` has the full captured context.`;
}

export function composeT3Message({ scope, annotations }) {
  const screenshots = [];
  const detailed = annotations.slice(0, MAX_DETAILED_ANNOTATIONS);
  const remaining = annotations.slice(MAX_DETAILED_ANNOTATIONS);
  const doneIds = detailed.filter(isNote).map(annotation => annotation.id);
  const markedDone = annotation => doneIds.includes(annotation.id);
  const taskCount = annotations.length - doneIds.length;
  const counts = [
    taskCount ? `${taskCount} pending ${taskCount === 1 ? 'annotation' : 'annotations'}` : null,
    doneIds.length ? `${doneIds.length} ${doneIds.length === 1 ? 'note' : 'notes'}` : null,
  ].filter(Boolean).join(', ');
  const lines = [`Waypoint · ${counts} · ${scope}`, ''];

  detailed.forEach((annotation, index) => {
    const targets = annotationTargets(annotation);
    const location = [pagePath(annotation.url, scope), viewportLabel(targets)].filter(Boolean).join(' · ');
    const label = markedDone(annotation) ? '' : `\`${annotation.id}\` `;
    lines.push(`${index + 1}. ${label}on ${location}`);
    lines.push(quoteComment(annotation.comment));
    targets.forEach(target => lines.push(`   - ${targetLine(target)}`));

    const shotLabels = [];
    targets.forEach((target, targetIndex) => {
      if (!targetHasScreenshot(target) || screenshots.length >= MAX_T3_SCREENSHOTS) return;
      screenshots.push({ annotationId: annotation.id, targetIndex });
      shotLabels.push(`image ${screenshots.length}`);
    });
    if (shotLabels.length) lines.push(`   - Screenshot: ${shotLabels.join(', ')}`);

    const edits = elementEdits(annotation);
    if (edits) lines.push(`   - Element edits: ${truncate(edits, 600)}`);

    const notes = extraContextNotes(annotation);
    if (notes.length) lines.push(`   - ${notes.join('; ')}: see \`waypoint inspect ${annotation.id}\``);
    lines.push('');
  });

  if (remaining.length) {
    lines.push(`${remaining.length} more: ${remaining.map(annotation => `\`${annotation.id}\``).join(', ')}. Read them with \`waypoint read ${scope}\`.`);
    lines.push('');
  }

  lines.push(footer({ tracked: doneIds.length < annotations.length, done: doneIds.length > 0 }));

  return {
    message: lines.join('\n'),
    annotationIds: annotations.map(annotation => annotation.id),
    doneIds,
    screenshots,
  };
}
