/**
 * VehicleArt.svg — visual + named anchors (receive-side).
 * SizeView = size reference. Ignore trailing _FL… when matching base names.
 */

import {
  VEHICLE_ART_FILE,
  VEHICLE_ART_STATES,
  discoverArtGroups,
  listVehicleArtBases,
  normalizeVehicleArtBase,
  vehicleStateArtGroupId,
} from '../assets/closedCatalog.js';
import { L3_SIZE } from '../config.js';
import { GAME_PACK } from '../defs/gamePack.js';
import { readSvgText } from '../assets/readSvgText.js';
import { pixelFrameForBounds, rasterMarkupToEntry } from './artPool.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
function vehicleSvgUrl() {
  return VEHICLE_ART_FILE() + '?v=20261126a';
}

/**
 * No invented default hull: an unknown/empty artId simply has no art.
 * Kept as an empty sentinel for legacy imports — never resolved to a real base.
 */
export const DEFAULT_VEHICLE_ART_BASE = '';

export const VEHICLE_STATES = VEHICLE_ART_STATES;

/**
 * @type {Map<string, { img: HTMLImageElement, layout: {x:number,y:number,w:number,h:number}, anchors: object }>}
 * Keyed `${base}|${state}` — each Vehicle_<Name> template inherits the same
 * state set; missing states (e.g. MBT_70_Empty) fall back to Driven.
 */
const _stateArt = new Map();

function stateArtKey(base, state) {
  return normalizeVehicleArtBase(base || DEFAULT_VEHICLE_ART_BASE) + '|' + state;
}

function lookupStateArt(state, artId) {
  const base = normalizeVehicleArtBase(artId || '');
  if (!base) return null;
  const tried = [
    stateArtKey(base, state),
    stateArtKey(base, 'Driven'),
    stateArtKey(base, 'Empty'),
  ];
  for (let i = 0; i < tried.length; i++) {
    const hit = _stateArt.get(tried[i]);
    if (hit) return hit;
  }
  // Any loaded state of the same base (last resort).
  const prefix = base + '|';
  for (const [k, v] of _stateArt) {
    if (k.indexOf(prefix) === 0) return v;
  }
  // Lazy fallback: base not warmed by the match manifest — bake on demand.
  // Callers already tolerate null (center-exit / no-art fallbacks).
  ensureVehicleArt(base);
  return null;
}
/** @type {Promise<void>|null} */
let _load = null;

/** Strip export noise: trailing (_FL)+ only. */
export function stripFlSuffix(id) {
  return String(id || '').replace(/(_FL)+$/g, '');
}

/**
 * True when element's id matches base name ignoring _FL suffixes.
 * "Pivot_Unit", "Pivot_Unit_FL_FL" → base Pivot_Unit
 * "Area_interactive_1_FL" → Area_interactive_1
 */
export function idMatchesBase(id, base) {
  if (!id || !base) return false;
  const cleaned = stripFlSuffix(id);
  if (cleaned === base) return true;
  // Pivot_turrent_1..N / SizeView_1..N (not SizeViewArm — needs "_").
  if (cleaned.indexOf(base + '_') === 0) return true;
  return false;
}

function parseMatrixAttr(el) {
  const t = (el && el.getAttribute && el.getAttribute('transform')) || '';
  const m = /matrix\s*\(\s*([^)]+)\)/i.exec(t);
  if (!m) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const p = m[1].split(/[\s,]+/).map(Number);
  return {
    a: Number.isFinite(p[0]) ? p[0] : 1,
    b: Number.isFinite(p[1]) ? p[1] : 0,
    c: Number.isFinite(p[2]) ? p[2] : 0,
    d: Number.isFinite(p[3]) ? p[3] : 1,
    e: Number.isFinite(p[4]) ? p[4] : 0,
    f: Number.isFinite(p[5]) ? p[5] : 0,
  };
}

/** Local translation of a node (matrix e,f) relative to its group. */
function localOffset(el) {
  const m = parseMatrixAttr(el);
  return { x: m.e, y: m.f };
}

/**
 * Pivot marker local: group matrix + nested Layer_1 translate when pivots
 * share one parent matrix (Block_Base Pivot_turrent_1..N).
 */
export function pivotMarkerLocal(el) {
  const own = localOffset(el);
  if (!el || !el.querySelector) return own;
  const layer =
    el.querySelector('[id="Layer_1"]') ||
    el.querySelector('[id^="Layer_"]');
  if (!layer) return own;
  const lm = parseMatrixAttr(layer);
  return { x: own.x + lm.e, y: own.y + lm.f };
}

function measureBox(el) {
  if (!el) return null;
  try {
    const bb = el.getBBox();
    if (!bb || !(bb.width > 0) || !(bb.height > 0)) return null;
    return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
  } catch (e) {
    return null;
  }
}

function unionBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const r = Math.max(a.x + a.w, b.x + b.w);
  const btm = Math.max(a.y + a.h, b.y + b.h);
  return { x: x, y: y, w: r - x, h: btm - y };
}

function hideEl(el) {
  if (!el) return;
  el.setAttribute('display', 'none');
}

function findAllByBase(root, base) {
  const out = [];
  if (!root || !base) return out;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id') || '';
    if (idMatchesBase(id, base)) out.push(nodes[i]);
  }
  return out;
}

function findFirstByBase(root, base) {
  const list = findAllByBase(root, base);
  return list[0] || null;
}

function sizeViewBox(root) {
  const nodes = findAllByBase(root, 'SizeView');
  // Also accept SizeView_FL… as SizeView base after strip — stripFl leaves SizeView.
  let box = null;
  for (let i = 0; i < nodes.length; i++) {
    box = unionBox(box, measureBox(nodes[i]));
  }
  if (box) return box;
  // Fallback: any id starting with SizeView (including FL chain before strip edge cases)
  const all = root.querySelectorAll('[id]');
  for (let i = 0; i < all.length; i++) {
    const id = all[i].getAttribute('id') || '';
    if (stripFlSuffix(id).indexOf('SizeView') !== 0) continue;
    box = unionBox(box, measureBox(all[i]));
  }
  return box;
}

/**
 * Pivot local relative to SizeView origin (TL translate) — same contract as
 * editor unitArt.pivotLocalOffset after normalizeCloneToSizeViewOrigin.
 */
function sizeViewNormalizedLocal(clone, el) {
  const sv = findFirstByBase(clone, 'SizeView');
  const svOff = sv ? localOffset(sv) : { x: 0, y: 0 };
  const own = pivotMarkerLocal(el);
  return { x: own.x - svOff.x, y: own.y - svOff.y };
}

function collectAnchors(clone) {
  // Driver seat: Pivot_UnitDrive first; Pivot_Unit only if UnitDrive missing.
  let seatEls = findAllByBase(clone, 'Pivot_UnitDrive');
  if (!seatEls.length) seatEls = findAllByBase(clone, 'Pivot_Unit');
  // Absolute locals (gameplay vehicleAnchorWorld subtracts SizeView center).
  // pivotMarkerLocal includes nested Layer_1 — same as turret pivots.
  const seat = seatEls.map(pivotMarkerLocal);
  // SizeView-TL-normalized (editor composeVehicleLayerNodes / unitArt space).
  const seatsSizeView = seatEls.map((el) => sizeViewNormalizedLocal(clone, el));
  const doors = findAllByBase(clone, 'Bg_Door').map(localOffset);
  const areas = [];
  for (let n = 1; n <= 8; n++) {
    const hits = findAllByBase(clone, 'Area_interactive_' + n);
    for (let i = 0; i < hits.length; i++) {
      areas.push(Object.assign({ index: n }, localOffset(hits[i])));
    }
  }
  // Bare Area_interactive (no index)
  const bare = findAllByBase(clone, 'Area_interactive');
  for (let i = 0; i < bare.length; i++) {
    areas.push(Object.assign({ index: 0 }, localOffset(bare[i])));
  }
  // Turret pivots: Pivot_turrent_* (blocks/ArmorCar) and Pivot_Weapon_* (tanks).
  // Any number allowed — order follows document order per family.
  let turrets = findAllByBase(clone, 'Pivot_turrent').map(pivotMarkerLocal);
  if (!turrets.length) turrets = findAllByBase(clone, 'Pivot_Turret').map(pivotMarkerLocal);
  if (!turrets.length) turrets = findAllByBase(clone, 'Pivot_Weapon').map(pivotMarkerLocal);
  const turret = turrets[0] || null;
  const blockTurret = findFirstByBase(clone, 'Block_Turrent_1') || findFirstByBase(clone, 'Block_Turret_1');
  const collider = findFirstByBase(clone, 'Collider_Vehicle');
  const sizeEl = findFirstByBase(clone, 'SizeView');
  const sizeBox = sizeViewBox(clone);
  const colliderBox = collider ? measureBox(collider) : null;
  const origin = sizeBox
    ? { x: sizeBox.x + sizeBox.w * 0.5, y: sizeBox.y + sizeBox.h * 0.5 }
    : null;
  return {
    sizeView: sizeEl ? localOffset(sizeEl) : { x: 0, y: 0 },
    sizeBox: sizeBox,
    /** SizeView center — entity / pivot origin (matches Editor place). */
    origin: origin,
    sizeSide: sizeBox ? Math.max(sizeBox.w, sizeBox.h) : 64,
    seats: seat,
    /** SizeView-TL-normalized seats (editor composeVehicleLayerNodes space). */
    seatsSizeView: seatsSizeView,
    doors: doors,
    areas: areas,
    /** All Pivot_turrent locals — one shared weaponId applies to every entry. */
    turrets: turrets,
    /** First pivot (compat). */
    turret: turret,
    blockTurret: blockTurret ? localOffset(blockTurret) : null,
    collider: collider ? localOffset(collider) : null,
    /** Local AABB of Collider_Vehicle — drive / hit extents. */
    colliderBox: colliderBox,
  };
}

function mountHost(defsClone) {
  const host = document.createElementNS(SVG_NS, 'svg');
  host.setAttribute('xmlns', SVG_NS);
  host.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  host.setAttribute('width', '8');
  host.setAttribute('height', '8');
  host.style.position = 'absolute';
  host.style.left = '-9999px';
  host.style.top = '0';
  host.style.visibility = 'hidden';
  if (defsClone) host.appendChild(defsClone);
  document.body.appendChild(host);
  return host;
}

async function rasterState(sourceDoc, defs, groupId) {
  const src = sourceDoc.getElementById(groupId);
  if (!src) return null;
  const clone = src.cloneNode(true);
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const host = mountHost(defs.cloneNode(true));
  host.appendChild(clone);

  const anchors = collectAnchors(clone);
  const frame = measureBox(clone);
  const sizeView = sizeViewBox(clone);

  // Hide SizeView for paint (keep as measure reference only).
  const sizeNodes = clone.querySelectorAll('[id]');
  for (let i = 0; i < sizeNodes.length; i++) {
    const id = sizeNodes[i].getAttribute('id') || '';
    if (stripFlSuffix(id).indexOf('SizeView') === 0) hideEl(sizeNodes[i]);
  }

  const box = unionBox(frame, sizeView);
  host.remove();
  if (!box || !(box.w > 1) || !(box.h > 1)) return null;

  const pad = 2;
  const vb = {
    x: box.x - pad,
    y: box.y - pad,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
  };
  // Prefer SizeView center as entity origin (not full paint bbox mid).
  const origin = sizeView
    ? { x: sizeView.x + sizeView.w * 0.5, y: sizeView.y + sizeView.h * 0.5 }
    : { x: vb.x + vb.w * 0.5, y: vb.y + vb.h * 0.5 };
  if (anchors && !anchors.origin) anchors.origin = origin;
  const framePx = pixelFrameForBounds(vb.w, vb.h, L3_SIZE);
  const painted = src.cloneNode(true);
  painted.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const hideList = painted.querySelectorAll('[id]');
  for (let i = 0; i < hideList.length; i++) {
    const id = hideList[i].getAttribute('id') || '';
    if (stripFlSuffix(id).indexOf('SizeView') === 0) hideEl(hideList[i]);
  }
  // Gimmick sidecars — detach before raster; missing parts are fine.
  const lightWrap = document.createElementNS(SVG_NS, 'g');
  const barrelWrap = document.createElementNS(SVG_NS, 'g');
  const sideNodes = Array.prototype.slice.call(painted.querySelectorAll('[id]'));
  for (let i = 0; i < sideNodes.length; i++) {
    const el = sideNodes[i];
    if (!el.parentNode) continue;
    const base = stripFlSuffix(el.getAttribute('id') || '');
    if (/^Grimmick_Acton_/i.test(base) || /^Grimmic_Sensor$/i.test(base)) continue;
    const isOff = /light.*(_off|off)$|(_off|off).*light/i.test(base);
    if (isOff) {
      hideEl(el);
    } else if (/light/i.test(base)) {
      el.parentNode.removeChild(el);
      lightWrap.appendChild(el);
    } else if (/^Grimmick?_(Barrel|PreBullet)/i.test(base)) {
      el.parentNode.removeChild(el);
      barrelWrap.appendChild(el);
    }
  }
  const markup =
    `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${framePx.width}" height="${framePx.height}" ` +
    `viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">` +
    new XMLSerializer().serializeToString(defs) +
    new XMLSerializer().serializeToString(painted) +
    `</svg>`;
  const entry = await rasterMarkupToEntry(markup, framePx.width, framePx.height);
  const img = entry && entry.image;
  if (!img) return null;
  const out = { img: img, layout: vb, origin: origin, anchors: anchors };
  // Sidecar rasters share the hull viewBox so they composite 1:1.
  async function rasterSide(wrap, smoothAlpha) {
    if (!wrap.childNodes.length) return null;
    const m =
      `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
      `width="${framePx.width}" height="${framePx.height}" ` +
      `viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">` +
      new XMLSerializer().serializeToString(defs) +
      new XMLSerializer().serializeToString(wrap) +
      `</svg>`;
    // Light keeps authored gradient alpha; barrel keeps hard pixel alpha.
    const e = await rasterMarkupToEntry(
      m,
      framePx.width,
      framePx.height,
      smoothAlpha ? { keepAlpha: true } : null
    );
    return e && e.image ? { img: e.image, layout: vb, origin: origin } : null;
  }
  out.light = await rasterSide(lightWrap, true);
  out.barrel = await rasterSide(barrelWrap);
  return out;
}

/**
 * Lazy bake (Segment Q) — same split as blockArt: fetch/parse once
 * (`loadVehicleDoc`), rasterize per base on demand. `preloadVehicleArt`
 * with a manifest warms only the bases the match declares; omitted =
 * bake every discovered base (editor browsing). Draw/sim lookups that
 * miss kick `ensureVehicleArt` and fall back this frame (no seats →
 * center-exit fallback in vehicle.js; see vehicleExitAnchor).
 */
let _doc = null;
let _defsNode = null;
const _pendingBake = new Map();
const _missingBase = new Set();

/** Fetch + parse the catalog only (no bitmaps) — cheap, always safe to kick early. */
export function loadVehicleCatalog() {
  return loadVehicleDoc();
}

function loadVehicleDoc() {
  if (_load) return _load;
  _load = (async () => {
    let text = '';
    try {
      const res = await fetch(vehicleSvgUrl());
      if (!res.ok) {
        console.warn(`[vehicleArt] SVG request failed (${res.status})`);
        return;
      }
      text = await readSvgText(res, vehicleSvgUrl());
    } catch (e) {
      console.warn('[vehicleArt] Could not load vehicle SVG:', e);
      return;
    }
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return;
    const defs = doc.querySelector('defs');
    _defsNode = defs ? defs.cloneNode(true) : document.createElementNS(SVG_NS, 'defs');
    _doc = doc;
    // SVG-driven: SizeView+Art_1 Vehicle_<Name>_<State> groups (no MockUp).
    discoverArtGroups(doc, 'Vehicle_Catalog.svg');
  })();
  return _load;
}

/** Bake all states of one base now (idempotent). */
export async function bakeVehicleBase(baseRaw) {
  const base = normalizeVehicleArtBase(baseRaw || '');
  if (!base) return null;
  if (_pendingBake.has(base)) return _pendingBake.get(base);
  const p = (async () => {
    await loadVehicleDoc();
    if (!_doc || !_defsNode) return null;
    if (_missingBase.has(base)) return null;
    let any = false;
    for (let i = 0; i < VEHICLE_STATES.length; i++) {
      const state = VEHICLE_STATES[i];
      const key = stateArtKey(base, state);
      if (_stateArt.has(key)) { any = true; continue; }
      const groupId = vehicleStateArtGroupId(base, state);
      const art = await rasterState(_doc, _defsNode, groupId);
      // Missing state group (MBT_70_Empty…) is fine — lookup falls back.
      if (art) { _stateArt.set(key, art); any = true; }
    }
    if (!any) _missingBase.add(base);
    return any ? base : null;
  })().finally(() => _pendingBake.delete(base));
  _pendingBake.set(base, p);
  return p;
}

/** Fire-and-forget on-demand bake (draw/sim fallback). */
export function ensureVehicleArt(artId) {
  const base = normalizeVehicleArtBase(artId || '');
  if (!base || _missingBase.has(base) || _pendingBake.has(base)) return;
  // Already baked any state of this base? lookupStateArt covers it.
  const prefix = base + '|';
  for (const k of _stateArt.keys()) {
    if (k.indexOf(prefix) === 0) return;
  }
  bakeVehicleBase(base).catch(() => {});
}

/**
 * Load the catalog and bake at load time:
 *  - manifestBases given (match load): warm ONLY those bases.
 *  - omitted (editor/menu browsing): bake every discovered base, as before.
 */
export function preloadVehicleArt(manifestBases) {
  return (async () => {
    await loadVehicleDoc();
    if (!_doc) return;
    // Array (even empty) = exact warm set; only undefined means bake-all.
    const bases = Array.isArray(manifestBases)
      ? manifestBases.slice()
      : listVehicleArtBases();
    for (let i = 0; i < bases.length; i++) {
      await bakeVehicleBase(bases[i]);
    }
  })();
}

export function isVehicleArtReady() {
  return _stateArt.size > 0;
}

export function getVehicleStateArt(state, artId) {
  return lookupStateArt(state, artId);
}

/** Anchors for a state (seats, areas, …) or null. artId optional (template base). */
export function getVehicleAnchors(state, artId) {
  const art = lookupStateArt(state, artId);
  return art ? art.anchors : null;
}

/**
 * Pick exit/enter area index: prefer facing, else deterministic modulo.
 * @param {{ x:number, y:number, index?:number }[]} areas
 * @param {number} facingRad
 * @param {number} keyInt unit/vehicle id for modulo
 */
export function pickInteractiveArea(areas, facingRad, keyInt) {
  if (!areas || !areas.length) return null;
  if (areas.length === 1) return areas[0];
  const fx = Math.cos(facingRad || 0);
  const fy = Math.sin(facingRad || 0);
  let best = null;
  let bestDot = -Infinity;
  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    const len = Math.hypot(a.x, a.y) || 1;
    const dot = (a.x / len) * fx + (a.y / len) * fy;
    if (dot > bestDot) {
      bestDot = dot;
      best = a;
    }
  }
  if (bestDot > 0.15) return best;
  const n = areas.length;
  return areas[((keyInt | 0) % n + n) % n];
}

/**
 * Draw vehicle hull centered at world (x,y).
 * facingRad = math aim (0=+X); art faces +Y — same offset as units/guns.
 * Optional `color` applies a multiply tint over the hull (skips defaults).
 */
export function drawVehicleArt(ctx, state, x, y, facingRad, zoom, color, opts) {
  const art = lookupStateArt(state, opts && (opts.artId || opts.base));
  if (!art || !art.img) return false;
  const img = art.img;
  const layout = art.layout;
  const packOff =
    GAME_PACK && GAME_PACK.unitVisualFacingOffsetRad != null
      ? GAME_PACK.unitVisualFacingOffsetRad
      : -Math.PI / 2;
  const visual = (facingRad || 0) + packOff;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(visual);
  // Pin SizeView center on entity (same origin as pivots / Editor).
  const ox =
    art.origin && Number.isFinite(art.origin.x)
      ? art.origin.x
      : layout.x + layout.w * 0.5;
  const oy =
    art.origin && Number.isFinite(art.origin.y)
      ? art.origin.y
      : layout.y + layout.h * 0.5;
  const scale = 1;
  const dx = (layout.x - ox) * scale;
  const dy = (layout.y - oy) * scale;
  const dw = layout.w * scale;
  const dh = layout.h * scale;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, dx, dy, dw, dh);
  // Gimmick sidecars (optional): light = Hard Light, barrel = recoil offset.
  const recoilPx = opts && typeof opts.recoilPx === 'number' && opts.recoilPx > 0 ? opts.recoilPx : 0;
  const lightAlpha =
    opts && typeof opts.lightAlpha === 'number' ? opts.lightAlpha : 1;
  const drawSide = (side, mode, oy) => {
    if (!side || !side.img || !side.layout) return;
    // Alpha 0 light = invisible by day; skip the hard-light composite entirely.
    if (mode === 'hard-light' && !(lightAlpha > 0)) return;
    if (mode === 'hard-light') {
      ctx.globalCompositeOperation = 'hard-light';
      if (lightAlpha >= 0 && lightAlpha < 1) ctx.globalAlpha = lightAlpha;
    }
    ctx.drawImage(
      side.img,
      (side.layout.x - ox) * scale,
      (side.layout.y - oy) * scale,
      side.layout.w * scale,
      side.layout.h * scale
    );
    if (mode === 'hard-light') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  };
  drawSide(art.light, 'hard-light', oy);
  // Art faces +Y locally, so backward (recoil) is +origin offset → -Y shift.
  drawSide(art.barrel, 'normal', oy + recoilPx);
  const tint = color && String(color).trim();
  const tintKey = tint ? tint.toLowerCase() : '';
  if (
    tint &&
    tintKey !== '#c8c0b0' &&
    tintKey !== '#8a8a8a' &&
    tintKey !== '#6b9fbf' &&
    tintKey !== '#fff' &&
    tintKey !== '#ffffff'
  ) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = tint;
    ctx.fillRect(dx, dy, dw, dh);
  }
  ctx.restore();
  return true;
}
