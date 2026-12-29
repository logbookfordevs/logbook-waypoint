// Select text on the page to leave a Note: a comment anchored to a Text Quote, done once it is sent.

var WaypointTextNotes = (() => {
  const HIGHLIGHT_NAME = 'waypoint-note';
  const QUOTE_PREVIEW_LENGTH = 140;
  let bubble = null;
  let composer = null;
  let pendingRange = null;

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
  }

  function oneLine(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
  }

  function truncate(value, length) {
    return value.length > length ? `${value.slice(0, length - 1)}…` : value;
  }

  function handles(annotation) {
    return Boolean(WaypointAnnotationTargets.get(annotation)[0]?.text_quote);
  }

  function isAvailable() {
    return WaypointShadowHost.isVisible()
      && !WaypointInspectionMode.isActive()
      && !globalThis.WaypointJournal?.isActive();
  }

  function isEditable(node) {
    const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return Boolean(element?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
  }

  function anchorElement(range) {
    const container = range.commonAncestorContainer;
    return container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement;
  }

  function selectedRange() {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    if (!selection.toString().trim() || isEditable(range.startContainer) || isEditable(range.endContainer)) return null;
    if (WaypointShadowHost.getHost()?.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  function endRect(range) {
    const rects = Array.from(range.getClientRects()).filter(rect => rect.width || rect.height);
    return rects.at(-1) ?? range.getBoundingClientRect();
  }

  function hideBubble() {
    bubble?.remove();
    bubble = null;
  }

  function showBubble(range) {
    hideBubble();
    const root = WaypointShadowHost.getRoot();
    if (!root) return;
    const rect = endRect(range);
    bubble = document.createElement('button');
    bubble.type = 'button';
    bubble.className = 'waypoint-note-bubble';
    bubble.textContent = 'Annotate';
    bubble.style.left = `${Math.min(window.innerWidth - 100, Math.max(8, rect.right - 40))}px`;
    bubble.style.top = `${Math.min(window.innerHeight - 40, rect.bottom + 8)}px`;
    bubble.addEventListener('mousedown', event => event.preventDefault());
    bubble.addEventListener('click', event => {
      event.stopPropagation();
      const range = pendingRange;
      hideBubble();
      if (range) openComposer({ range });
    });
    root.appendChild(bubble);
  }

  function onSelectionSettled() {
    if (composer) return;
    const range = isAvailable() ? selectedRange() : null;
    pendingRange = range?.cloneRange() ?? null;
    if (pendingRange) showBubble(pendingRange);
    else hideBubble();
  }

  function closeComposer() {
    composer?.remove();
    composer = null;
  }

  function positionNear(panel, rect) {
    const below = rect.bottom + 10;
    const fitsBelow = below + 260 < window.innerHeight;
    panel.style.left = `${Math.min(window.innerWidth - 332, Math.max(12, rect.left))}px`;
    panel.style.top = fitsBelow ? `${below}px` : 'auto';
    panel.style.bottom = fitsBelow ? 'auto' : `${Math.max(12, window.innerHeight - rect.top + 10)}px`;
  }

  function openComposer({ range = null, annotation = null, anchorRect = null }) {
    closeComposer();
    const root = WaypointShadowHost.getRoot();
    if (!root) return;
    const editing = Boolean(annotation);
    const quote = editing
      ? WaypointAnnotationTargets.get(annotation)[0].text_quote.exact
      : WaypointTextQuote.fromRange(range, document.body)?.exact;
    if (!quote) return;
    const tracked = editing && annotation.note !== true;

    composer = document.createElement('section');
    composer.className = 'waypoint-note-composer';
    composer.setAttribute('role', 'dialog');
    composer.setAttribute('aria-label', editing ? 'Edit note' : 'New note');
    composer.innerHTML = `
      <blockquote class="waypoint-note-quote">${escapeHTML(truncate(oneLine(quote), QUOTE_PREVIEW_LENGTH))}</blockquote>
      <textarea class="waypoint-note-input" rows="3" placeholder="Your note" aria-label="Note">${escapeHTML(annotation?.comment ?? '')}</textarea>
      <label class="waypoint-note-track"><input type="checkbox" class="waypoint-note-track-input" ${tracked ? 'checked' : ''}> Track as task</label>
      <div class="waypoint-note-actions">
        ${editing ? '<button type="button" class="waypoint-note-delete">Delete</button>' : ''}
        <span class="waypoint-note-feedback" role="status" aria-live="polite"></span>
        <button type="button" class="waypoint-note-cancel">Cancel</button>
        <button type="button" class="waypoint-note-save">Save</button>
      </div>
    `;
    root.appendChild(composer);
    positionNear(composer, anchorRect ?? endRect(range));

    const input = composer.querySelector('.waypoint-note-input');
    const feedback = composer.querySelector('.waypoint-note-feedback');
    const save = async () => {
      const comment = input.value.trim();
      if (!comment) {
        feedback.textContent = 'Write a note first.';
        return;
      }
      const track = composer.querySelector('.waypoint-note-track-input').checked;
      try {
        if (editing) await updateNote(annotation, comment, track);
        else await createNote(range, comment, track);
        closeComposer();
        document.getSelection()?.removeAllRanges();
      } catch (error) {
        feedback.textContent = error?.message || 'Could not save the note.';
      }
    };

    composer.querySelector('.waypoint-note-save').addEventListener('click', save);
    composer.querySelector('.waypoint-note-cancel').addEventListener('click', closeComposer);
    composer.querySelector('.waypoint-note-delete')?.addEventListener('click', async () => {
      await WaypointAPI.deleteAnnotation(annotation.id);
      WaypointEvents.emit('annotation:deleted', { id: annotation.id, annotation });
      closeComposer();
    });
    composer.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') closeComposer();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) save();
    });
    input.focus();
  }

  async function createNote(range, comment, track) {
    const element = anchorElement(range);
    const quote = WaypointTextQuote.fromRange(range, document.body);
    const context = await WaypointElementContext.generate(element);
    const elementRect = element.getBoundingClientRect();
    const end = endRect(range);
    const now = new Date().toISOString();
    const annotation = {
      id: WaypointAnnotationId.create(),
      url: window.location.href,
      url_path: `${window.location.pathname}${window.location.search}${window.location.hash}`,
      targets: [{
        selector: context.selector,
        viewport: context.viewport,
        element_context: { tag: context.tag, classes: context.classes, text: context.text, position: context.position },
        source_file_path: context.source_mapping?.source_file_path || null,
        source_line_range: context.source_mapping?.source_line_range || null,
        component_name: context.source_mapping?.component_name || null,
        project_area: context.source_mapping?.project_area || 'unknown',
        source_map_available: context.source_mapping?.source_map_available || false,
        parent_chain: context.parent_chain || null,
        badge_offset: { x: end.right - elementRect.left + 12, y: end.top - elementRect.top - 4 },
        text_quote: quote,
      }],
      comment,
      status: 'pending',
      created_at: now,
      updated_at: now,
      ...(track ? {} : { note: true }),
    };
    await WaypointAPI.saveAnnotation(annotation);
    WaypointEvents.emit('annotation:saved', { annotation, element });
  }

  async function updateNote(annotation, comment, track) {
    const note = !track;
    await WaypointAPI.updateAnnotation(annotation.id, { comment, note });
    WaypointEvents.emit('annotation:updated', { id: annotation.id, comment, note });
  }

  function edit(annotation, element) {
    hideBubble();
    const range = quoteRange(annotation);
    const anchorRect = range ? endRect(range) : element?.getBoundingClientRect() ?? new DOMRect(window.innerWidth / 2, 80, 0, 0);
    openComposer({ annotation, anchorRect });
  }

  function quoteRange(annotation) {
    const target = WaypointAnnotationTargets.get(annotation)[0];
    if (!target?.text_quote) return null;
    const scoped = target.selector ? WaypointElementContext.findElementBySelector(target.selector) : null;
    return (scoped && WaypointTextQuote.toRange(target.text_quote, scoped))
      || WaypointTextQuote.toRange(target.text_quote, document.body);
  }

  function renderHighlights(annotations) {
    if (!globalThis.CSS?.highlights || typeof Highlight !== 'function') return;
    if (!WaypointShadowHost.isVisible() || globalThis.WaypointJournal?.isActive()) {
      CSS.highlights.delete(HIGHLIGHT_NAME);
      return;
    }
    const ranges = WaypointAnnotationStatus.filterRenderable(annotations)
      .filter(handles)
      .map(quoteRange)
      .filter(Boolean);
    if (ranges.length) CSS.highlights.set(HIGHLIGHT_NAME, new Highlight(...ranges));
    else CSS.highlights.delete(HIGHLIGHT_NAME);
  }

  function injectHighlightStyle() {
    if (document.querySelector('[data-waypoint-note-highlight]')) return;
    const style = document.createElement('style');
    style.setAttribute('data-waypoint-note-highlight', 'true');
    style.textContent = `::highlight(${HIGHLIGHT_NAME}) { background-color: rgba(250, 204, 21, 0.32); text-decoration: underline 2px rgba(202, 138, 4, 0.7); }`;
    document.head.appendChild(style);
  }

  function init() {
    injectHighlightStyle();
    const settle = () => setTimeout(onSelectionSettled, 0);
    document.addEventListener('mouseup', settle);
    document.addEventListener('keyup', event => { if (event.shiftKey || event.key === 'Shift') settle(); });
    document.addEventListener('selectionchange', () => { if (document.getSelection()?.isCollapsed) hideBubble(); });
    window.addEventListener('scroll', hideBubble, { passive: true });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') hideBubble(); });
    WaypointEvents.on('annotations:render', renderHighlights);
    WaypointEvents.on('clip:active', ({ active }) => {
      const style = document.querySelector('[data-waypoint-note-highlight]');
      if (style?.sheet) style.sheet.disabled = active;
    });
    WaypointEvents.on('overlay:closed', () => {
      hideBubble();
      closeComposer();
      globalThis.CSS?.highlights?.delete(HIGHLIGHT_NAME);
    });
  }

  return { init, handles, edit };
})();

globalThis.WaypointTextNotes = WaypointTextNotes;
