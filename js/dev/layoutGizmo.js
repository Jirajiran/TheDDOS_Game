/**
 * Layout Gizmo — move/resize handles for the shell UI layer (dev only).
 *
 * Why: the Zaemit Visual Editor has no move arrows, and dragging a child
 * in flow layout sticks to its parent. This in-page gizmo fixes both:
 *  - click a box to select it (outline + 4 move arrows + 4 resize corners)
 *  - drag the box body or any arrow  -> move (inline left/top in px)
 *  - drag a corner                   -> resize (inline width/height in px)
 *  - Arrow keys nudge 1px (Shift = 10px) when a box is selected
 *  - first move/resize "absolutifies" the element: it becomes
 *    position:absolute relative to its offsetParent at its CURRENT visual
 *    spot, so a child can be moved independently of its parent's flow.
 *
 * Coordinates are stage-space (1280x720). fitStage() may scale #app with a
 * CSS transform; all pointer deltas are divided by the current scale.
 *
 * Toggle it OFF before saving index.html from the Visual Editor so the
 * gizmo overlay nodes never land in the authored markup.
 *
 * Safety model: every gizmo edit is PENDING (preview only) until Apply.
 *  - Revert restores the exact inline style from before the first edit.
 *  - Apply commits to the DOM and saves the styles to localStorage
 *    (this browser only); turning the gizmo back ON re-applies them.
 *  - Baking into index.html still goes through Copy style or a Zaemit
 *    save with the gizmo OFF.
 */

const STAGE_W = 1280;
const STAGE_H = 720;
const OVERLAY_ID = 'layout-gizmo';
const PANEL_ID = 'layout-gizmo-panel';

let active = false;
let selected = null;
let drag = null; // { mode, startX, startY, origLeft, origTop, origW, origH }
let overlay = null;
let panel = null;
let ui = {}; // cached overlay handles + panel inputs
let pickDepth = 0; // step-selection depth (click 1 = L1, fast re-click = deeper)
let lastPickAt = 0;
let lastPickEl = null;
let suppressClickUntil = 0; // gizmo-handled pointerdown must not activate the button under it
const pendingStyles = new Map(); // el -> inline style cssText before first gizmo edit since last Apply
const GIZMO_STORE_KEY = 'layoutGizmoAppliedV1';

function snapshotIfPending(el) {
  if (el && !pendingStyles.has(el)) pendingStyles.set(el, el.style.cssText || '');
}

function cssPath(el) {
  const app = appEl();
  if (!el || !app) return null;
  if (el.id) {
    try { return '#' + CSS.escape(el.id); } catch (e) { return null; }
  }
  const parts = [];
  let cur = el;
  while (cur && cur !== app) {
    let part = cur.tagName.toLowerCase();
    const parent = cur.parentElement;
    if (parent) {
      const sibs = Array.prototype.filter.call(parent.children, (c) => c.tagName === cur.tagName);
      if (sibs.length > 1) part += ':nth-of-type(' + (sibs.indexOf(cur) + 1) + ')';
    }
    parts.unshift(part);
    cur = parent;
  }
  return parts.length ? '#app > ' + parts.join(' > ') : null;
}

/** Apply: commit pending inline styles to the DOM + save them per-browser (localStorage). */
function applyPending() {
  if (!pendingStyles.size) return;
  try {
    const stored = JSON.parse(window.localStorage.getItem(GIZMO_STORE_KEY) || '{}');
    pendingStyles.forEach((snap, el) => {
      const key = cssPath(el);
      if (key) stored[key] = el.style.cssText || '';
    });
    window.localStorage.setItem(GIZMO_STORE_KEY, JSON.stringify(stored));
  } catch (e) { /* file:// or private mode: DOM commit still stands */ }
  pendingStyles.clear();
}

/** Revert: restore every pending element to its pre-gizmo inline style. */
function revertPending() {
  pendingStyles.forEach((snap, el) => {
    if (snap) el.style.cssText = snap;
    else el.removeAttribute('style');
  });
  pendingStyles.clear();
}

/** Re-apply previously Applied styles when the gizmo is turned on again. */
function reapplyStored() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(GIZMO_STORE_KEY) || '{}');
    Object.keys(stored).forEach((sel) => {
      const el = document.querySelector(sel);
      if (el && !pendingStyles.has(el)) el.style.cssText = stored[sel] || '';
    });
  } catch (e) { /* ignore bad storage */ }
}

function appEl() {
  return document.getElementById('app');
}

function scaleOf() {
  const app = appEl();
  if (!app) return 1;
  const r = app.getBoundingClientRect();
  return r.width > 0 ? r.width / STAGE_W : 1;
}

/** Element rect in stage coordinates (left/top/width/height). */
function stageRect(el) {
  const app = appEl();
  const r = el.getBoundingClientRect();
  const a = app.getBoundingClientRect();
  const s = a.width > 0 ? a.width / STAGE_W : 1;
  return {
    left: (r.left - a.left) / s,
    top: (r.top - a.top) / s,
    width: r.width / s,
    height: r.height / s,
  };
}

/**
 * Make el position:absolute at its current visual spot, relative to its
 * (new) offsetParent. This is what "unsticks" a flow child from its parent.
 */
function absolutify(el) {
  snapshotIfPending(el);
  const cs = window.getComputedStyle(el);
  if (cs.position === 'absolute') return;
  const r = stageRect(el);
  el.style.position = 'absolute';
  const parent = el.offsetParent || appEl();
  const pr = stageRect(parent);
  el.style.left = `${Math.round(r.left - pr.left)}px`;
  el.style.top = `${Math.round(r.top - pr.top)}px`;
}

function ensureOverlay() {
  const app = appEl();
  if (!app) return null;
  if (overlay && overlay.isConnected) return overlay;
  overlay = document.createElement('div');
  overlay.id = OVERLAY_ID;
  overlay.setAttribute('data-layout-gizmo', '');
  overlay.style.cssText =
    'position:absolute;left:0;top:0;width:1280px;height:720px;z-index:9999;pointer-events:none;';
  const mk = (name, css) => {
    const d = document.createElement('div');
    d.dataset.gizmoHandle = name;
    d.style.cssText = css;
    overlay.appendChild(d);
    return d;
  };
  const base =
    'position:absolute;background:#2dd4bf;border:1px solid #04211c;pointer-events:auto;box-sizing:border-box;';
  // Outline is visual only (pointer-events:none) so clicks pass through to
  // nested children — click a child to select it, drag the parent's own
  // body (handled in onPointerDown) or any arrow to move the parent.
  ui.outline = mk('outline', base + 'background:transparent;border:2px solid #2dd4bf;cursor:move;pointer-events:none;');
  ui.moveArea = ui.outline;
  ui.n = mk('n', base + 'width:18px;height:18px;border-radius:50%;cursor:ns-resize;');
  ui.s = mk('s', base + 'width:18px;height:18px;border-radius:50%;cursor:ns-resize;');
  ui.w = mk('w', base + 'width:18px;height:18px;border-radius:50%;cursor:ew-resize;');
  ui.e = mk('e', base + 'width:18px;height:18px;border-radius:50%;cursor:ew-resize;');
  ui.nw = mk('nw', base + 'width:14px;height:14px;cursor:nwse-resize;');
  ui.ne = mk('ne', base + 'width:14px;height:14px;cursor:nesw-resize;');
  ui.sw = mk('sw', base + 'width:14px;height:14px;cursor:nesw-resize;');
  ui.se = mk('se', base + 'width:14px;height:14px;cursor:nwse-resize;');
  app.appendChild(overlay);
  return overlay;
}

function ensurePanel() {
  if (panel && panel.isConnected) return panel;
  panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.setAttribute('data-layout-gizmo', '');
  panel.style.cssText =
    'position:fixed;left:10px;bottom:10px;z-index:99999;display:flex;gap:6px;align-items:center;' +
    'background:rgba(6,14,18,.94);border:1px solid #2dd4bf;color:#c8f5ee;padding:6px 8px;' +
    'font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;';
  const label = document.createElement('span');
  label.id = 'gizmo-label';
  label.textContent = 'GIZMO: nothing selected';
  label.style.cssText = 'max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  panel.appendChild(label);
  ui.label = label;
  const mkNum = (name, title) => {
    const wrap = document.createElement('label');
    wrap.title = title;
    wrap.style.cssText = 'display:flex;gap:2px;align-items:center;';
    wrap.appendChild(document.createTextNode(name));
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.style.cssText =
      'width:52px;background:#0e2230;color:#c8f5ee;border:1px solid #1f4d5a;padding:2px 3px;font:inherit;';
    inp.addEventListener('change', () => applyPanelNumbers());
    wrap.appendChild(inp);
    panel.appendChild(wrap);
    return inp;
  };
  ui.inX = mkNum('X', 'left / stage X');
  ui.inY = mkNum('Y', 'top / stage Y');
  ui.inW = mkNum('W', 'width');
  ui.inH = mkNum('H', 'height');
  const btnCopy = document.createElement('button');
  btnCopy.type = 'button';
  btnCopy.textContent = 'Copy style';
  btnCopy.title = "Copy the element's inline style (paste into index.html)";
  btnCopy.style.cssText =
    'background:#0e2230;color:#c8f5ee;border:1px solid #2dd4bf;padding:3px 8px;cursor:pointer;font:inherit;';
  btnCopy.addEventListener('click', () => {
    if (!selected) return;
    const txt = selected.getAttribute('style') || '';
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(() => {
        if (ui.label) ui.label.textContent = 'style copied ✓';
      });
    }
  });
  panel.appendChild(btnCopy);
  const btnApply = document.createElement('button');
  btnApply.type = 'button';
  btnApply.textContent = 'Apply';
  btnApply.title = 'Commit pending gizmo edits (DOM + saved in this browser). Revert first if the move was a mistake.';
  btnApply.style.cssText = btnCopy.style.cssText + 'background:#8a5a10;color:#ffe9b0;border-color:#ffcf4d;font-weight:700;';
  btnApply.addEventListener('click', () => {
    applyPending();
    if (ui.label) ui.label.textContent = 'applied ✓ saved in this browser';
    refresh();
  });
  panel.appendChild(btnApply);
  const btnRevert = document.createElement('button');
  btnRevert.style.cssText = btnCopy.style.cssText;
  btnRevert.type = 'button';
  btnRevert.textContent = 'Revert';
  btnRevert.title = 'Undo all gizmo edits since the last Apply (restores original inline styles)';
  btnRevert.addEventListener('click', () => {
    revertPending();
    if (ui.label) ui.label.textContent = 'reverted ✓';
    refresh();
  });
  panel.appendChild(btnRevert);
  const btnClear = document.createElement('button');
  btnClear.type = 'button';
  btnClear.textContent = 'Deselect';
  btnClear.style.cssText = btnCopy.style.cssText;
  btnClear.addEventListener('click', () => select(null));
  panel.appendChild(btnClear);
  document.body.appendChild(panel);
  return panel;
}

function applyPanelNumbers() {
  if (!selected) return;
  absolutify(selected);
  const parent = selected.offsetParent || appEl();
  const pr = stageRect(parent);
  const set = (inp, prop, stageVal) => {
    const v = parseFloat(inp.value);
    if (!Number.isFinite(v)) return;
    if (prop === 'left') selected.style.left = `${Math.round(v - pr.left)}px`;
    else if (prop === 'top') selected.style.top = `${Math.round(v - pr.top)}px`;
    else selected.style[prop] = `${Math.round(v)}px`;
  };
  set(ui.inX, 'left');
  set(ui.inY, 'top');
  set(ui.inW, 'width');
  set(ui.inH, 'height');
  refresh();
}

function refresh() {
  if (!overlay || !selected || !selected.isConnected) {
    if (overlay) overlay.style.display = 'none';
    return;
  }
  // Alignment: the overlay's origin must coincide with #app's origin in
  // stage space; correct once whenever the containing block drifts.
  const app = appEl();
  if (app && overlay.isConnected) {
    const orr = overlay.getBoundingClientRect();
    const arr = app.getBoundingClientRect();
    const sc = arr.width > 0 ? arr.width / STAGE_W : 1;
    const dxs = (arr.left - orr.left) / sc;
    const dys = (arr.top - orr.top) / sc;
    if (Math.abs(dxs) > 0.6 || Math.abs(dys) > 0.6) {
      overlay.style.left = `${(parseFloat(overlay.style.left) || 0) + dxs}px`;
      overlay.style.top = `${(parseFloat(overlay.style.top) || 0) + dys}px`;
    }
  }
  const r = stageRect(selected);
  overlay.style.display = '';
  const place = (el, x, y) => {
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  };
  place(ui.outline, r.left, r.top);
  ui.outline.style.width = `${r.width}px`;
  ui.outline.style.height = `${r.height}px`;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  place(ui.n, cx - 9, r.top - 9);
  place(ui.s, cx - 9, r.top + r.height - 9);
  place(ui.w, r.left - 9, cy - 9);
  place(ui.e, r.left + r.width - 9, cy - 9);
  place(ui.nw, r.left - 7, r.top - 7);
  place(ui.ne, r.left + r.width - 7, r.top - 7);
  place(ui.sw, r.left - 7, r.top + r.height - 7);
  place(ui.se, r.left + r.width - 7, r.top + r.height - 7);
  if (ui.label) {
    const id = selected.id ? `#${selected.id}` : '';
    const cls = selected.className && typeof selected.className === 'string'
      ? '.' + selected.className.trim().split(/\s+/).join('.')
      : '';
    ui.label.textContent = `${selected.tagName.toLowerCase()}${id}${cls}` +
      (pendingStyles.size ? `  •  ${pendingStyles.size} pending — Apply or Revert` : '');
  }
  if (ui.inX) {
    ui.inX.value = String(Math.round(r.left));
    ui.inY.value = String(Math.round(r.top));
    ui.inW.value = String(Math.round(r.width));
    ui.inH.value = String(Math.round(r.height));
  }
}

function select(el) {
  selected = el;
  if (!el) {
    pickDepth = 0;
    lastPickAt = 0;
    lastPickEl = null;
  }
  if (!active) return;
  ensureOverlay();
  ensurePanel();
  refresh();
}

function startDrag(e, mode) {
  if (!selected) return;
  snapshotIfPending(selected);
  absolutify(selected);
  const rect0 = stageRect(selected);
  drag = {
    mode,
    startX: e.clientX,
    startY: e.clientY,
    origLeft: selected.offsetLeft || 0,
    origTop: selected.offsetTop || 0,
    origW: Math.round(rect0.width) || selected.offsetWidth || 0,
    origH: Math.round(rect0.height) || selected.offsetHeight || 0,
  };
  e.preventDefault();
  e.stopPropagation();
}

function onPointerMove(e) {
  if (!drag || !selected) return;
  const s = scaleOf() || 1;
  const dx = (e.clientX - drag.startX) / s;
  const dy = (e.clientY - drag.startY) / s;
  const m = drag.mode;
  if (m === 'move') {
    selected.style.left = `${Math.round(drag.origLeft + dx)}px`;
    selected.style.top = `${Math.round(drag.origTop + dy)}px`;
  } else {
    if (m.includes('e')) selected.style.width = `${Math.max(4, Math.round(drag.origW + dx))}px`;
    if (m.includes('s')) selected.style.height = `${Math.max(4, Math.round(drag.origH + dy))}px`;
    if (m.includes('w')) {
      const w = Math.max(4, Math.round(drag.origW - dx));
      selected.style.width = `${w}px`;
      selected.style.left = `${Math.round(drag.origLeft + (drag.origW - w))}px`;
    }
    if (m.includes('n')) {
      const h = Math.max(4, Math.round(drag.origH - dy));
      selected.style.height = `${h}px`;
      selected.style.top = `${Math.round(drag.origTop + (drag.origH - h))}px`;
    }
  }
  refresh();
}

/**
 * Authored-box chain for a hit element, top-down: [L1 group, ..., hit].
 * Stops at the first ancestor whose parent is a view container
 * (.shell-view / #hud-dom / .screen / .menu-shell / #app).
 */
function boxChain(hit) {
  const app = appEl();
  const path = [];
  let el = hit;
  while (el && el !== app) {
    path.push(el);
    const p = el.parentElement;
    if (!p || p === app || p.id === 'hud-dom' || p.id === 'main-menu-mount' ||
        p.classList.contains('shell-view') || p.classList.contains('screen') ||
        p.classList.contains('menu-shell')) break;
    el = p;
  }
  return path.reverse();
}

function onClickCapture(e) {
  if (!active || Date.now() > suppressClickUntil) return;
  suppressClickUntil = 0;
  if (panel && panel.contains(e.target)) return; // panel buttons (Apply/Revert/...) must work
  e.preventDefault();
  e.stopPropagation();
}

function onPointerDown(e) {
  if (!active) return;
  const handle = e.target && e.target.dataset ? e.target.dataset.gizmoHandle : null;
  if (handle && overlay && overlay.contains(e.target)) {
    suppressClickUntil = Date.now() + 900;
    if (handle === 'outline') startDrag(e, 'move');
    else if (handle === 'n' || handle === 's' || handle === 'w' || handle === 'e') startDrag(e, 'move');
    else startDrag(e, handle); // nw/ne/sw/se resize
    return;
  }
  if (panel && panel.contains(e.target)) return; // let panel controls work
  const app = appEl();
  if (!app || !app.contains(e.target)) return;
  if (overlay && overlay.contains(e.target)) return;
  // Dragging the selected box's own body moves it.
  if (selected && e.target === selected) {
    suppressClickUntil = Date.now() + 900;
    startDrag(e, 'move');
    return;
  }
  // Step selection (Adobe Animate style): click 1 = L1 group, a fast
  // re-click on the same spot steps one level deeper, Shift+click up.
  const chain = boxChain(e.target);
  if (!chain.length) return;
  const now = Date.now();
  let depth = 0;
  if (e.shiftKey && selected) {
    const idx = chain.indexOf(selected);
    depth = idx > 0 ? idx - 1 : 0;
  } else if (lastPickEl === e.target && now - lastPickAt < 450) {
    depth = Math.min(pickDepth + 1, chain.length - 1);
  }
  pickDepth = depth;
  lastPickAt = now;
  lastPickEl = e.target;
  suppressClickUntil = now + 900;
  // Gizmo pick mode: select instead of activating the element.
  e.preventDefault();
  e.stopPropagation();
  select(chain[depth]);
}

function onPointerUp() {
  drag = null;
}

function onKeyDown(e) {
  if (!active || !selected) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (e.key === 'Escape') {
    // Step up one level; at the top level, deselect.
    e.preventDefault();
    const p = selected.parentElement;
    const isContainer = !p || p === appEl() || p.id === 'hud-dom' || p.id === 'main-menu-mount' ||
      p.classList.contains('shell-view') || p.classList.contains('screen') ||
      p.classList.contains('menu-shell');
    select(isContainer ? null : p);
    return;
  }
  const step = e.shiftKey ? 10 : 1;
  let used = true;
  absolutify(selected);
  if (e.key === 'ArrowLeft') selected.style.left = `${(selected.offsetLeft || 0) - step}px`;
  else if (e.key === 'ArrowRight') selected.style.left = `${(selected.offsetLeft || 0) + step}px`;
  else if (e.key === 'ArrowUp') selected.style.top = `${(selected.offsetTop || 0) - step}px`;
  else if (e.key === 'ArrowDown') selected.style.top = `${(selected.offsetTop || 0) + step}px`;
  else used = false;
  if (used) {
    e.preventDefault();
    refresh();
  }
}

function setLayoutGizmo(on) {
  active = !!on;
  if (active) {
    ensureOverlay();
    ensurePanel();
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointermove', onPointerMove, true);
    document.addEventListener('pointerup', onPointerUp, true);
    document.addEventListener('keydown', onKeyDown, true);
    reapplyStored();
    refresh();
  } else {
    document.removeEventListener('click', onClickCapture, true);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    document.removeEventListener('keydown', onKeyDown, true);
    drag = null;
    selected = null;
    if (overlay && overlay.isConnected) overlay.remove();
    if (panel && panel.isConnected) panel.remove();
    overlay = null;
    panel = null;
  }
  return active;
}

export function isLayoutGizmoActive() {
  return active;
}

/** Adds a GIZMO toggle button into the dev toolbar body. */
export function mountLayoutGizmoToggle(toolbarBody) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dev-toolbar__btn';
  btn.style.gridColumn = '1/-1';
  btn.textContent = '◈ GIZMO OFF';
  btn.title = 'Layout gizmo: click a box, drag to move / corners to resize. Edits are pending until Apply (Revert undoes them). Toggle OFF before saving in the Visual Editor.';
  btn.addEventListener('click', () => {
    const on = setLayoutGizmo(!active);
    btn.textContent = on ? '◈ GIZMO ON' : '◈ GIZMO OFF';
    btn.classList.toggle('is-active', on);
  });
  if (toolbarBody) toolbarBody.appendChild(btn);
  return btn;
}
