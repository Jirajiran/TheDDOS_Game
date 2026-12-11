/**
 * Skip-loading gate (dev/editor convenience).
 *
 * Enabled when ANY of these is true:
 *   ?skip=1 | ?skip=true | ?skip        (explicit ?skip=0/false forces OFF)
 *   ?dev=1  | ?dev=true
 *   #skip=1 (hash, e.g. alongside #room=CODE routes)
 *   localStorage skip_load === '1'
 *
 * Manual trigger while the loading screen is up (normal mode included):
 *   F2 key, or 3 clicks on the loading logo/artwork within 900ms.
 * The gate is a singleton: main.js arms it before the heavy import so a
 * skip pressed during "import-app" still fast-paths boot.js.
 */

let gate = null;

function paramEnabled(raw) {
  if (raw == null) return null; // absent
  const v = String(raw).trim().toLowerCase();
  if (v === '' || v === '1' || v === 'true' || v === 'yes') return true;
  if (v === '0' || v === 'false' || v === 'no') return false;
  return false;
}

export function isSkipLoadEnabled() {
  try {
    const q = new URLSearchParams(window.location.search || '');
    const skip = paramEnabled(q.get('skip'));
    if (skip != null) return skip; // explicit URL wins over localStorage
    if (paramEnabled(q.get('dev'))) return true;

    const hash = new URLSearchParams(String(window.location.hash || '').replace(/^#\/?/, '').split('#')[0]);
    if (paramEnabled(hash.get('skip')) || paramEnabled(hash.get('dev'))) return true;

    // Editor/webview contexts (Zaemit preview: file:, vscode-webview:, ...)
    // never sit through preload — the point there is pointing at the DOM.
    // Explicit ?skip=0 above still wins over this auto-skip.
    const proto = (window.location && window.location.protocol) || '';
    if (proto && !/^https?:$/.test(proto)) return true;

    return window.localStorage && window.localStorage.getItem('skip_load') === '1';
  } catch (_) {
    return false;
  }
}

export function getSkipGate() {
  if (gate) return gate;

  let skipped = false;
  let resolvePromise;
  const promise = new Promise((resolve) => { resolvePromise = resolve; });
  let clicks = 0;
  let lastClickAt = 0;
  let disposed = false;

  function onKeyDown(e) {
    if (e.key === 'F2') {
      e.preventDefault();
      trigger();
    }
  }
  function onClick(e) {
    const zone = e.target && e.target.closest
      ? e.target.closest('#loading-main-title, .brand-logo, #loading-main-art, .loading-artwork-host, #loading-gameplay')
      : null;
    if (!zone) return;
    const now = Date.now();
    clicks = now - lastClickAt <= 900 ? clicks + 1 : 1;
    lastClickAt = now;
    if (clicks >= 3) trigger();
  }
  function trigger() {
    if (skipped || disposed) return;
    skipped = true;
    resolvePromise();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('click', onClick, true);
    if (gate === api) gate = null;
  }

  const api = {
    promise,
    trigger,
    dispose,
    get isSkipped() { return skipped; },
  };

  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('click', onClick, true);
  gate = api;
  return api;
}
