/**
 * Resizable 3-pane workspace (Rail | Settings | Live Preview)
 * + Objects/Rules as gunmetal window panels over Map.
 */

const STORAGE_KEY = 'ddos.editor.wsSplit.v1';
const WINDOW_KEY = 'ddos.editor.wsWindow.v1';
const DEFAULTS = Object.freeze({ left: 20, mid: 60, right: 20 });
const MIN_PCT = 12;
const MAX_SIDE = 40;

const DEFAULT_WIN = Object.freeze({
  x: 0.08,
  y: 0.1,
  w: 0.84,
  h: 0.78,
  max: false,
});

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

/** Menubar bottom edge in host-local coords (px). */
function menubarBottomPx(hostRect) {
  const bar = document.querySelector('.editor-menubar');
  if (!bar || !hostRect) return 46;
  const r = bar.getBoundingClientRect();
  return Math.max(0, r.bottom - hostRect.top) + 6;
}

function minTopFrac(hostRect) {
  const h = Math.max(1, hostRect.height);
  return clamp(menubarBottomPx(hostRect) / h, 0, 0.4);
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

function normalizeTriplet(left, mid, right) {
  let L = clamp(Number(left) || DEFAULTS.left, MIN_PCT, MAX_SIDE);
  let R = clamp(Number(right) || DEFAULTS.right, MIN_PCT, MAX_SIDE);
  let M = 100 - L - R;
  if (M < MIN_PCT) {
    const deficit = MIN_PCT - M;
    const cutL = Math.min(deficit / 2, L - MIN_PCT);
    const cutR = deficit - cutL;
    L = clamp(L - cutL, MIN_PCT, MAX_SIDE);
    R = clamp(R - cutR, MIN_PCT, MAX_SIDE);
    M = 100 - L - R;
  }
  return { left: L, mid: M, right: R };
}

function applyCols(colsEl, sizes) {
  if (!colsEl || !sizes) return;
  colsEl.style.setProperty('--ws-left', sizes.left + '%');
  colsEl.style.setProperty('--ws-mid', sizes.mid + '%');
  colsEl.style.setProperty('--ws-right', sizes.right + '%');
}

function loadSizes(wsId) {
  const row = readJson(STORAGE_KEY)[wsId] || {};
  return normalizeTriplet(row.left, row.mid, row.right);
}

function saveSizes(wsId, sizes) {
  const all = readJson(STORAGE_KEY);
  all[wsId] = {
    left: sizes.left,
    mid: sizes.mid,
    right: sizes.right,
  };
  writeJson(STORAGE_KEY, all);
}

/**
 * Bind column splitters inside a `.editor-ws-cols` element.
 * @param {string} wsId 'objects' | 'rules'
 */
export function mountWorkspaceSplit(wsId) {
  const cols = document.getElementById('editor-ws-cols-' + wsId);
  if (!cols || cols.dataset.splitBound === '1') {
    if (cols) applyCols(cols, loadSizes(wsId));
    return;
  }
  cols.dataset.splitBound = '1';
  let sizes = loadSizes(wsId);
  applyCols(cols, sizes);

  const splitters = cols.querySelectorAll('.editor-ws-splitter');
  for (let i = 0; i < splitters.length; i++) {
    const handle = splitters[i];
    handle.addEventListener('pointerdown', (event) => {
      if (event.button != null && event.button !== 0) return;
      event.preventDefault();
      const edge = handle.getAttribute('data-edge') || 'left';
      const rect = cols.getBoundingClientRect();
      const startX = event.clientX;
      const start = { left: sizes.left, mid: sizes.mid, right: sizes.right };
      handle.classList.add('is-dragging');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (_) {}

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / Math.max(1, rect.width)) * 100;
        if (edge === 'left') {
          const nextL = clamp(start.left + dxPct, MIN_PCT, MAX_SIDE);
          const nextM = start.mid + (start.left - nextL);
          if (nextM < MIN_PCT) return;
          sizes = normalizeTriplet(nextL, nextM, start.right);
        } else {
          const nextR = clamp(start.right - dxPct, MIN_PCT, MAX_SIDE);
          const nextM = start.mid + (start.right - nextR);
          if (nextM < MIN_PCT) return;
          sizes = normalizeTriplet(start.left, nextM, nextR);
        }
        applyCols(cols, sizes);
      };

      const onUp = (ev) => {
        handle.classList.remove('is-dragging');
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        try {
          handle.releasePointerCapture(ev.pointerId);
        } catch (_) {}
        saveSizes(wsId, sizes);
      };

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }
}

function workHost() {
  return document.getElementById('screen-work') || document.body;
}

function loadWindowGeom(wsId) {
  const row = readJson(WINDOW_KEY)[wsId] || {};
  return {
    x: Number.isFinite(row.x) ? row.x : DEFAULT_WIN.x,
    y: Number.isFinite(row.y) ? row.y : DEFAULT_WIN.y,
    w: Number.isFinite(row.w) ? row.w : DEFAULT_WIN.w,
    h: Number.isFinite(row.h) ? row.h : DEFAULT_WIN.h,
    max: !!row.max,
  };
}

function saveWindowGeom(wsId, geom) {
  const all = readJson(WINDOW_KEY);
  all[wsId] = {
    x: geom.x,
    y: geom.y,
    w: geom.w,
    h: geom.h,
    max: !!geom.max,
  };
  writeJson(WINDOW_KEY, all);
}

function applyWindowGeom(pane, geom) {
  if (!pane || !geom) return;
  pane.classList.toggle('is-maximized', !!geom.max);
  const host = workHost().getBoundingClientRect();
  const yMin = minTopFrac(host);
  if (geom.max) {
    pane.style.left = '0';
    pane.style.top = menubarBottomPx(host) + 'px';
    pane.style.width = '100%';
    pane.style.height = 'calc(100% - ' + menubarBottomPx(host) + 'px)';
    return;
  }
  geom.y = clamp(geom.y, yMin, 1 - geom.h);
  geom.x = clamp(geom.x, 0, 1 - geom.w);
  const pct = (n) => clamp(n, 0.02, 0.96) * 100 + '%';
  pane.style.left = pct(geom.x);
  pane.style.top = pct(geom.y);
  pane.style.width = clamp(geom.w, 0.35, 0.96) * 100 + '%';
  pane.style.height = clamp(geom.h, 0.35, 0.96) * 100 + '%';
}

function ensureResizeHandles(pane) {
  if (!pane || pane.querySelector('.editor-window-resize')) return;
  const edges = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
  for (let i = 0; i < edges.length; i++) {
    const h = document.createElement('div');
    h.className = 'editor-window-resize editor-window-resize-' + edges[i];
    h.dataset.edge = edges[i];
    pane.appendChild(h);
  }
}

function bindWindowChrome(wsId, onCloseToMap) {
  const pane = document.getElementById('editor-mode-pane-' + wsId);
  if (!pane || pane.dataset.windowBound === '1') return;
  pane.dataset.windowBound = '1';
  pane.classList.add('editor-window-pane');
  ensureResizeHandles(pane);

  let geom = loadWindowGeom(wsId);
  applyWindowGeom(pane, geom);

  const titlebar = pane.querySelector('.editor-window-titlebar');
  const maxBtn = pane.querySelector('.editor-window-max');
  const closeBtn = pane.querySelector('.editor-window-close');

  const syncMaxLabel = () => {
    if (!maxBtn) return;
    maxBtn.textContent = geom.max ? '❐' : '□';
    maxBtn.title = geom.max ? 'Restore' : 'Maximize';
  };
  syncMaxLabel();

  if (closeBtn) {
    closeBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (typeof onCloseToMap === 'function') onCloseToMap();
    });
  }

  if (maxBtn) {
    maxBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      geom.max = !geom.max;
      applyWindowGeom(pane, geom);
      saveWindowGeom(wsId, geom);
      syncMaxLabel();
    });
  }

  if (titlebar) {
    titlebar.addEventListener('pointerdown', (event) => {
      if (event.button != null && event.button !== 0) return;
      if (event.target && event.target.closest && event.target.closest('button')) return;
      if (geom.max) return;
      event.preventDefault();
      const host = workHost().getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const origin = { x: geom.x, y: geom.y };
      titlebar.classList.add('is-dragging');
      try {
        titlebar.setPointerCapture(event.pointerId);
      } catch (_) {}

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / Math.max(1, host.width);
        const dy = (ev.clientY - startY) / Math.max(1, host.height);
        const yMin = minTopFrac(host);
        geom.x = clamp(origin.x + dx, 0, 1 - geom.w);
        geom.y = clamp(origin.y + dy, yMin, 1 - geom.h);
        applyWindowGeom(pane, geom);
      };
      const onUp = (ev) => {
        titlebar.classList.remove('is-dragging');
        titlebar.removeEventListener('pointermove', onMove);
        titlebar.removeEventListener('pointerup', onUp);
        titlebar.removeEventListener('pointercancel', onUp);
        try {
          titlebar.releasePointerCapture(ev.pointerId);
        } catch (_) {}
        saveWindowGeom(wsId, geom);
      };
      titlebar.addEventListener('pointermove', onMove);
      titlebar.addEventListener('pointerup', onUp);
      titlebar.addEventListener('pointercancel', onUp);
    });
  }

  const handles = pane.querySelectorAll('.editor-window-resize');
  for (let i = 0; i < handles.length; i++) {
    const handle = handles[i];
    handle.addEventListener('pointerdown', (event) => {
      if (event.button != null && event.button !== 0) return;
      if (geom.max) return;
      event.preventDefault();
      event.stopPropagation();
      const edge = handle.dataset.edge || 'se';
      const host = workHost().getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const origin = { x: geom.x, y: geom.y, w: geom.w, h: geom.h };
      handle.classList.add('is-dragging');
      try {
        handle.setPointerCapture(event.pointerId);
      } catch (_) {}

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / Math.max(1, host.width);
        const dy = (ev.clientY - startY) / Math.max(1, host.height);
        let x = origin.x;
        let y = origin.y;
        let w = origin.w;
        let h = origin.h;
        if (edge.indexOf('e') >= 0) w = origin.w + dx;
        if (edge.indexOf('s') >= 0) h = origin.h + dy;
        if (edge.indexOf('w') >= 0) {
          x = origin.x + dx;
          w = origin.w - dx;
        }
        if (edge.indexOf('n') >= 0) {
          y = origin.y + dy;
          h = origin.h - dy;
        }
        w = clamp(w, 0.35, 0.96);
        h = clamp(h, 0.35, 0.96);
        const yMin = minTopFrac(host);
        x = clamp(x, 0, 1 - w);
        y = clamp(y, yMin, 1 - h);
        geom = { x, y, w, h, max: false };
        applyWindowGeom(pane, geom);
      };
      const onUp = (ev) => {
        handle.classList.remove('is-dragging');
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        try {
          handle.releasePointerCapture(ev.pointerId);
        } catch (_) {}
        saveWindowGeom(wsId, geom);
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }
}

/** Show window panel over Map; Map stays visible. */
export function showEditorWindow(wsId) {
  const pane = document.getElementById('editor-mode-pane-' + wsId);
  if (!pane) return;
  pane.hidden = false;
  pane.classList.add('is-active', 'is-window-open');
  applyWindowGeom(pane, loadWindowGeom(wsId));
  mountWorkspaceSplit(wsId);
}

/** Hide window panel (Map remains). */
export function hideEditorWindow(wsId) {
  const pane = document.getElementById('editor-mode-pane-' + wsId);
  if (!pane) return;
  pane.hidden = true;
  pane.classList.remove('is-active', 'is-window-open');
}

/**
 * Map always visible. Objects/Rules open as overlay windows.
 * @param {'map'|'objects'|'rules'} uiMode
 * @param {{ onCloseToMap?: () => void }} [opts]
 */
export function syncOverlayWindows(uiMode, opts) {
  const mapPane = document.getElementById('editor-mode-pane-map');
  if (mapPane) {
    mapPane.hidden = false;
    mapPane.classList.add('is-active');
    mapPane.classList.add('is-map-backdrop');
  }

  const onClose = opts && typeof opts.onCloseToMap === 'function' ? opts.onCloseToMap : null;
  bindWindowChrome('objects', onClose);
  bindWindowChrome('rules', onClose);

  if (uiMode === 'objects') {
    hideEditorWindow('rules');
    showEditorWindow('objects');
  } else if (uiMode === 'rules') {
    hideEditorWindow('objects');
    showEditorWindow('rules');
  } else {
    hideEditorWindow('objects');
    hideEditorWindow('rules');
  }
}

/** @deprecated — windows are always panels now */
export function bindObjectsFloatButton() {}
export function syncObjectsFloatUi() {}
export function setObjectsFloating() {
  return false;
}
export function isObjectsFloating() {
  return false;
}
