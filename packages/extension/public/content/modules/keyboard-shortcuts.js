// Option/Alt + letter shortcuts. Matching uses event.code because macOS
// Option turns event.key into a symbol (⌥A → "å").

var WaypointShortcuts = (() => {
  const isMac = /mac/i.test(globalThis.navigator?.platform || '');

  const BINDINGS = [
    { action: 'annotate', code: 'KeyA', label: 'Start or stop pinning' },
    { action: 'mode', code: 'KeyJ', label: 'Switch Agent and Journal' },
    { action: 'queue', code: 'KeyQ', label: 'Open Queue or Journals' },
    { action: 'copy', code: 'KeyC', label: 'Copy all' },
    { action: 't3', code: 'KeyT', label: 'Send to T3' },
    { action: 'screenshot', code: 'KeyS', label: 'Copy a screenshot' },
    { action: 'record', code: 'KeyR', label: 'Record or finish a clip' },
    { action: 'visibility', code: 'KeyH', label: 'Hide or show Waypoint' },
  ];

  function actionFor(event) {
    if (!event?.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return null;
    return BINDINGS.find(binding => binding.code === event.code)?.action ?? null;
  }

  function keyOf(action) {
    return BINDINGS.find(binding => binding.action === action)?.code.replace(/^Key/, '') ?? '';
  }

  function hint(action) {
    const key = keyOf(action);
    if (!key) return '';
    return isMac ? `⌥${key}` : `Alt+${key}`;
  }

  function aria(action) {
    const key = keyOf(action);
    return key ? `Alt+${key}` : '';
  }

  return { BINDINGS, actionFor, hint, aria };
})();
