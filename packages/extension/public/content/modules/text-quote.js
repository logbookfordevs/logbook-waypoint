// Anchors a selected passage as a Text Quote (exact text plus nearby context) and finds it again after reloads.

var WaypointTextQuote = (() => {
  const CONTEXT_LENGTH = 32;
  const SKIPPED_PARENTS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'TEMPLATE']);

  function quoteAt(text, start, end) {
    if (!(start >= 0 && end > start && end <= text.length)) return null;
    const exact = text.slice(start, end);
    if (!exact.trim()) return null;
    return {
      exact,
      prefix: text.slice(Math.max(0, start - CONTEXT_LENGTH), start),
      suffix: text.slice(end, end + CONTEXT_LENGTH),
    };
  }

  function sharedTailLength(left, right) {
    let length = 0;
    while (length < left.length && length < right.length && left[left.length - 1 - length] === right[right.length - 1 - length]) length += 1;
    return length;
  }

  function sharedHeadLength(left, right) {
    let length = 0;
    while (length < left.length && length < right.length && left[length] === right[length]) length += 1;
    return length;
  }

  function locate(text, quote) {
    if (!quote?.exact) return null;
    let best = null;
    for (let start = text.indexOf(quote.exact); start !== -1; start = text.indexOf(quote.exact, start + 1)) {
      const end = start + quote.exact.length;
      const score = sharedTailLength(text.slice(Math.max(0, start - CONTEXT_LENGTH), start), quote.prefix ?? '')
        + sharedHeadLength(text.slice(end, end + CONTEXT_LENGTH), quote.suffix ?? '');
      if (!best || score > best.score) best = { start, end, score };
    }
    return best && { start: best.start, end: best.end };
  }

  function textIndex(root) {
    const nodes = [];
    let text = '';
    const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: node => (SKIPPED_PARENTS.has(node.parentElement?.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push({ node, start: text.length });
      text += node.data;
    }
    return { nodes, text };
  }

  function offsetOf(index, container, offset) {
    if (container.nodeType === Node.TEXT_NODE) {
      const entry = index.nodes.find(candidate => candidate.node === container);
      return entry ? entry.start + offset : null;
    }
    const probe = container.ownerDocument.createRange();
    probe.setStart(container, offset);
    const after = index.nodes.find(candidate => probe.comparePoint(candidate.node, 0) >= 0);
    return after ? after.start : index.text.length;
  }

  function pointAt(index, offset, preferNext) {
    for (const [position, entry] of index.nodes.entries()) {
      const end = entry.start + entry.node.data.length;
      const isLast = position === index.nodes.length - 1;
      if (offset < end || (offset === end && (!preferNext || isLast))) return { node: entry.node, offset: offset - entry.start };
    }
    return null;
  }

  function fromRange(range, root) {
    const index = textIndex(root);
    const start = offsetOf(index, range.startContainer, range.startOffset);
    const end = offsetOf(index, range.endContainer, range.endOffset);
    if (start === null || end === null) return null;
    return quoteAt(index.text, start, end);
  }

  function toRange(quote, root) {
    const index = textIndex(root);
    const found = locate(index.text, quote);
    if (!found) return null;
    const start = pointAt(index, found.start, true);
    const end = pointAt(index, found.end, false);
    if (!start || !end) return null;
    const range = root.ownerDocument.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    return range;
  }

  return { quoteAt, locate, fromRange, toRange };
})();

globalThis.WaypointTextQuote = WaypointTextQuote;
