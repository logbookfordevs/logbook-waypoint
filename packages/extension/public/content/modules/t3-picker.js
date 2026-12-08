// Toolbar popover that sends this project's pending annotations, with screenshots, to a T3 Code thread.

var WaypointT3Picker = (() => {
  let panel = null;
  let opener = null;

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
    ));
  }

  function close(restoreFocus = true) {
    document.removeEventListener('click', onOutsideClick);
    panel?.remove();
    panel = null;
    opener?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) opener?.focus?.();
    opener = null;
  }

  function onOutsideClick(event) {
    if (!panel) return;
    const path = event.composedPath?.() || [];
    if (!path.includes(panel) && !path.includes(opener)) close(false);
  }

  function position(anchor) {
    const rect = anchor.getBoundingClientRect();
    const inLowerHalf = rect.top > window.innerHeight / 2;
    panel.classList.toggle('above', inLowerHalf);
    panel.style.right = `${Math.max(12, window.innerWidth - rect.right)}px`;
    panel.style.top = inLowerHalf ? 'auto' : `${Math.max(12, rect.bottom + 10)}px`;
    panel.style.bottom = inLowerHalf ? `${Math.max(12, window.innerHeight - rect.top + 10)}px` : 'auto';
  }

  function renderMessage(html) {
    panel.innerHTML = `
      <header class="waypoint-t3-header"><h2>Send to T3</h2></header>
      <div class="waypoint-t3-body">${html}</div>
    `;
  }

  function renderNotConnected() {
    renderMessage(`
      <p>Connect Waypoint to T3 Code once, then try again:</p>
      <code class="waypoint-t3-command">waypoint t3 login --url &lt;MCP URL&gt;</code>
      <p>Copy the MCP URL from T3 Settings → Connections.</p>
    `);
  }

  function renderThread(thread, checked) {
    const meta = [thread.projectTitle, thread.status, thread.fullAccess ? 'full access' : null].filter(Boolean).join(' · ');
    return `
      <label class="waypoint-t3-thread">
        <input type="radio" name="waypoint-t3-thread" value="${escapeHTML(thread.threadId)}" ${checked ? 'checked' : ''}>
        <span class="waypoint-t3-thread-copy">
          <strong>${escapeHTML(thread.title)}</strong>
          <span>${escapeHTML(meta)}</span>
        </span>
        ${thread.suggested ? '<span class="waypoint-t3-badge">This project</span>' : ''}
      </label>
    `;
  }

  function plural(count, noun) {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
  }

  function renderSent(result, threadId, sent) {
    const title = result.threads.find(thread => thread.threadId === threadId)?.title ?? 'the thread';
    const shots = sent.screenshotCount ? ` and ${plural(sent.screenshotCount, 'screenshot')}` : '';
    const done = sent.doneCount ? `<p>Marked ${plural(sent.doneCount, 'annotation')} done.</p>` : '';
    renderMessage(`
      <p class="waypoint-t3-sent" role="status">Sent ${plural(sent.annotationCount, 'annotation')}${shots} to “${escapeHTML(title)}”.</p>
      ${done}
      <div class="waypoint-t3-actions">
        <button class="waypoint-t3-done" type="button">Done</button>
      </div>
    `);
    panel.querySelector('.waypoint-t3-done').addEventListener('click', () => close());
    panel.querySelector('.waypoint-t3-done').focus();
  }

  async function send(result, draft, threadId, { message, markDone }, onFailure) {
    try {
      const sent = await WaypointAPI.sendToT3(threadId, { message, annotationIds: draft.annotationIds, markDone });
      if (!sent.connected) {
        renderNotConnected();
        return;
      }
      renderSent(result, threadId, {
        annotationCount: sent.annotationCount ?? draft.annotationIds.length,
        screenshotCount: sent.screenshotCount ?? 0,
        doneCount: sent.doneCount ?? 0,
      });
    } catch (error) {
      onFailure(error?.message || 'Could not send to T3 Code');
    }
  }

  function initialThreadId(threads, lastThreadId) {
    if (threads.some(thread => thread.threadId === lastThreadId)) return lastThreadId;
    return threads.find(thread => thread.suggested)?.threadId ?? null;
  }

  function renderPicker(result, draft) {
    const initial = initialThreadId(result.threads, result.lastThreadId);
    const canMarkDone = draft.markDoneCount > 0 && typeof draft.markDoneMessage === 'string';
    const contents = [plural(draft.annotationIds.length, 'annotation'), draft.screenshotCount ? plural(draft.screenshotCount, 'screenshot') : null]
      .filter(Boolean)
      .join(' · ');
    renderMessage(`
      <div class="waypoint-t3-threads" role="radiogroup" aria-label="T3 threads">
        ${result.threads.map(thread => renderThread(thread, thread.threadId === initial)).join('')}
      </div>
      <details class="waypoint-t3-preview">
        <summary>Message <span>${escapeHTML(contents)}</span></summary>
        <textarea class="waypoint-t3-message" aria-label="Message to send" spellcheck="false" rows="9">${escapeHTML(draft.message)}</textarea>
      </details>
      ${canMarkDone ? `<label class="waypoint-t3-option"><input type="checkbox" class="waypoint-t3-mark-done"> Mark done when sent</label>` : ''}
      <div class="waypoint-t3-actions">
        <span class="waypoint-t3-feedback" role="status" aria-live="polite"></span>
        <button class="waypoint-t3-send" type="button" ${initial ? '' : 'disabled'}>Send</button>
      </div>
    `);

    const sendButton = panel.querySelector('.waypoint-t3-send');
    const feedback = panel.querySelector('.waypoint-t3-feedback');
    const messageField = panel.querySelector('.waypoint-t3-message');
    const markDoneField = panel.querySelector('.waypoint-t3-mark-done');
    const markDone = () => markDoneField?.checked === true;
    markDoneField?.addEventListener('change', () => {
      const untouched = [draft.message, draft.markDoneMessage].includes(messageField.value);
      if (untouched) messageField.value = markDone() ? draft.markDoneMessage : draft.message;
    });
    const selected = () => panel.querySelector('input[name="waypoint-t3-thread"]:checked')?.value;
    panel.querySelectorAll('input[name="waypoint-t3-thread"]').forEach(input => {
      input.addEventListener('change', () => { sendButton.disabled = !selected(); });
    });
    sendButton.addEventListener('click', () => {
      const threadId = selected();
      if (!threadId) return;
      const message = messageField.value;
      if (!message.trim()) {
        feedback.textContent = 'The message is empty.';
        return;
      }
      sendButton.disabled = true;
      sendButton.textContent = 'Sending…';
      send(result, draft, threadId, { message, markDone: markDone() }, error => {
        feedback.textContent = error;
        sendButton.disabled = false;
        sendButton.textContent = 'Send';
      });
    });
    (panel.querySelector('input:checked') || panel.querySelector('input'))?.focus();
  }

  async function open(anchor) {
    close(false);
    const root = WaypointShadowHost.getRoot();
    if (!root) return;
    opener = anchor;
    opener.setAttribute('aria-expanded', 'true');
    panel = document.createElement('section');
    panel.className = 'waypoint-t3-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Send to T3 Code');
    panel.onkeydown = event => { if (event.key === 'Escape') close(); };
    root.appendChild(panel);
    document.addEventListener('click', onOutsideClick);
    position(anchor);
    renderMessage('<p>Loading T3 threads…</p>');

    try {
      const draft = await WaypointAPI.getT3Draft();
      if (!panel) return;
      if (!draft.annotationIds?.length) {
        renderMessage('<p>No pending annotations in this project yet. Annotate something first.</p>');
        return;
      }
      const result = await WaypointAPI.getT3Threads();
      if (!panel) return;
      if (!result.connected) return renderNotConnected();
      if (!result.threads.length) {
        renderMessage('<p>No open T3 threads. Start one in T3 Code, then try again.</p>');
        return;
      }
      renderPicker(result, draft);
    } catch (error) {
      if (panel) renderMessage(`<p>${escapeHTML(error?.message || 'Could not reach T3 Code')}</p>`);
    }
  }

  function toggle(anchor) {
    if (panel) {
      close();
      return Promise.resolve();
    }
    return open(anchor);
  }

  return { close, toggle };
})();
globalThis.WaypointT3Picker = WaypointT3Picker;
