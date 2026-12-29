// Records this tab to a short local video. Waypoint's own UI stays hidden while
// recording, so the clip stops from the shortcut, Chrome's sharing bar, or the time limit.

var WaypointClipRecorder = (() => {
  const MAX_SECONDS = 60;
  const COUNTDOWN_SECONDS = 3;
  const BITS_PER_SECOND = 4_000_000;
  const FORMATS = [
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  let state = 'idle';
  let stream = null;
  let recorder = null;
  let countdown = null;
  let timer = null;
  let panel = null;
  let clipUrl = null;

  function isBusy() {
    return state !== 'idle';
  }

  function supportedFormat() {
    return FORMATS.find(format => MediaRecorder.isTypeSupported(format.mimeType)) ?? null;
  }

  function fileName(date, extension) {
    const pad = value => String(value).padStart(2, '0');
    const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
    const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('');
    return `waypoint-clip-${day}-${time}.${extension}`;
  }

  function formatSize(bytes) {
    return bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  function startError(error) {
    const detail = error?.message || '';
    if (error?.name === 'NotAllowedError') {
      if (/policy/i.test(detail)) return 'This page blocks screen capture, so Waypoint cannot record it.';
      if (/system/i.test(detail)) return 'Your system is blocking screen recording. Allow it for this browser in system settings, then try again.';
      return null;
    }
    return detail || 'Could not record this tab. Try again.';
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, className, onClick) {
    const node = element('button', `waypoint-btn ${className}`, label);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  function closePanel() {
    panel?.remove();
    panel = null;
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = null;
  }

  function openPanel(title) {
    closePanel();
    panel = element('section', 'waypoint-clip-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', title);
    panel.append(element('h2', '', title));
    WaypointShadowHost.getRoot().append(panel);
    return panel;
  }

  function showMessage(message) {
    const actions = element('div', 'waypoint-clip-actions');
    const dismiss = button('Close', 'waypoint-btn-secondary', closePanel);
    const text = element('p', '', message);
    text.setAttribute('role', 'alert');
    actions.append(dismiss);
    openPanel('Record a clip').append(text, actions);
    dismiss.focus();
  }

  function showPreview(blob, seconds, extension) {
    const view = openPanel('Your clip');
    clipUrl = URL.createObjectURL(blob);

    const video = element('video');
    Object.assign(video, { src: clipUrl, controls: true, loop: true, muted: true, playsInline: true });
    video.setAttribute('aria-label', 'Recorded clip');
    const describe = length => `${length.toFixed(1)} s · ${formatSize(blob.size)} · ${extension.toUpperCase()}`;
    const meta = element('p', '', describe(seconds));
    // Chrome sends no frames while the page is still, so the file can be shorter than the session.
    video.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(video.duration)) meta.textContent = describe(video.duration);
    }, { once: true });
    video.addEventListener('error', () => {
      video.remove();
      meta.textContent += ' · This page blocks the preview, but you can still download the clip.';
    }, { once: true });

    const name = fileName(new Date(), extension);
    const discard = button('Discard', 'waypoint-btn-secondary', closePanel);
    const again = button('Record again', 'waypoint-btn-secondary', start);
    const download = button('Download', 'waypoint-btn-primary', () => {
      const link = document.createElement('a');
      link.href = clipUrl;
      link.download = name;
      link.click();
      discard.textContent = 'Done';
    });

    const actions = element('div', 'waypoint-clip-actions');
    actions.append(discard, again, download);
    view.append(video, meta, actions);
    download.focus();
    video.play?.()?.catch(() => {});
  }

  function release() {
    clearTimeout(timer);
    timer = null;
    countdown?.remove();
    countdown = null;
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    recorder = null;
    window.removeEventListener('keydown', onKeydown, true);
    WaypointShadowHost.getHost().removeAttribute('data-waypoint-recording');
    WaypointEvents.emit('clip:active', { active: false });
    state = 'idle';
  }

  function stop() {
    if (state === 'countdown') release();
    else if (state === 'recording' && recorder.state !== 'inactive') recorder.stop();
  }

  // Runs before the page and in editable fields, where the regular shortcuts stay silent.
  function onKeydown(event) {
    if (WaypointShortcuts.actionFor(event) !== 'record') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  }

  function runCountdown(onDone) {
    countdown = element('div', 'waypoint-clip-countdown');
    countdown.setAttribute('role', 'status');
    const number = element('strong');
    const help = element('span');
    help.append(
      'To finish, press ', element('kbd', '', WaypointShortcuts.hint('record')),
      ` or stop sharing in Chrome. Stops by itself after ${MAX_SECONDS} seconds.`,
    );
    countdown.append(number, help);
    WaypointShadowHost.getRoot().append(countdown);

    const tick = remaining => {
      if (remaining === 0) {
        countdown.remove();
        countdown = null;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (state === 'countdown') onDone();
        }));
        return;
      }
      number.textContent = remaining;
      timer = setTimeout(tick, 1000, remaining - 1);
    };
    tick(COUNTDOWN_SECONDS);
  }

  function record(format) {
    const chunks = [];
    let startedAt = 0;

    try {
      recorder = new MediaRecorder(stream, { mimeType: format.mimeType, videoBitsPerSecond: BITS_PER_SECOND });
      recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
      recorder.addEventListener('stop', () => {
        const seconds = (performance.now() - startedAt) / 1000;
        release();
        if (!chunks.length) {
          showMessage('Nothing was recorded. Try again and let the clip run a little longer.');
          return;
        }
        showPreview(new Blob(chunks, { type: format.mimeType }), seconds, format.extension);
      }, { once: true });
      recorder.start();
    } catch (error) {
      release();
      showMessage(startError(error) ?? 'Could not record this tab. Try again.');
      return;
    }

    startedAt = performance.now();
    state = 'recording';
    timer = setTimeout(stop, MAX_SECONDS * 1000);
  }

  async function start() {
    if (isBusy()) return;
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
      showMessage('Recording needs localhost or an HTTPS page.');
      return;
    }
    const format = supportedFormat();
    if (!format) {
      showMessage('This browser cannot record video.');
      return;
    }

    state = 'requesting';
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { max: 30 }, width: { max: 1920 }, height: { max: 1920 } },
        audio: false,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
      });
    } catch (error) {
      state = 'idle';
      const message = startError(error);
      if (message) showMessage(message);
      return;
    }

    closePanel();
    state = 'countdown';
    stream.getVideoTracks()[0].addEventListener('ended', stop, { once: true });
    window.addEventListener('keydown', onKeydown, true);
    WaypointShadowHost.getHost().setAttribute('data-waypoint-recording', '');
    WaypointEvents.emit('clip:active', { active: true });
    runCountdown(() => record(format));
  }

  return { start, isBusy };
})();
globalThis.WaypointClipRecorder = WaypointClipRecorder;
