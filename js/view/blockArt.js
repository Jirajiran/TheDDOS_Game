/**
 * BlockArt.svg — SizeView + Pivot_turrent + hull rasters for Base / Turret / walls.
 * Local offsets use SizeView center as origin (same contract as vehicle hull).
 */

import {
  BLOCK_ART_FILE,
  BLOCK_ART_IDS,
  discoverArtGroups,
  listDiscoveredGroups,
} from '../assets/closedCatalog.js';
import { readSvgText } from '../assets/readSvgText.js';
import { L3_SIZE } from '../config.js';
import { pixelFrameForBounds, rasterMarkupToEntry } from './artPool.js';
import { idMatchesBase, pivotMarkerLocal, stripFlSuffix } from './vehicleArt.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
function blockSvgUrl() {
  return BLOCK_ART_FILE() + '?v=20261126e';
}

/** @type {Map<string, { pivots: {x:number,y:number}[], sizeSide: number, sizeBox: object|null, origin: object|null, img: HTMLImageElement|null, layout: object|null }>} */
const _anchors = new Map();
/** @type {Promise<void>|null} */
let _load = null;

function parseMatrixAttr(el) {
  const t = (el && el.getAttribute && el.getAttribute('transform')) || '';
  const m = /matrix\s*\(\s*([^)]+)\)/i.exec(t);
  if (!m) return { e: 0, f: 0 };
  const p = m[1].split(/[\s,]+/).map(Number);
  return {
    e: Number.isFinite(p[4]) ? p[4] : 0,
    f: Number.isFinite(p[5]) ? p[5] : 0,
  };
}

function localOffset(el) {
  const m = parseMatrixAttr(el);
  return { x: m.e, y: m.f };
}

function isSizeViewId(id) {
  return stripFlSuffix(id || '').indexOf('SizeView') === 0;
}

/**
 * Clamp a measured SizeView size to whole 64px cells.
 * Measured values carry drawing-software fractions (63.5 / 127.5 / 128.1) —
 * snap to the canonical cell grid (round(size/64), min 1) so every size
 * formula downstream works in exact cells × 64, never in raw fractions.
 */
function cellsFromSize(sizeW, sizeH) {
  const w = Number(sizeW);
  const h = Number(sizeH);
  return {
    w: Number.isFinite(w) && w > 0 ? Math.max(1, Math.round(w / 64)) : 1,
    h: Number.isFinite(h) && h > 0 ? Math.max(1, Math.round(h / 64)) : 1,
  };
}

function unionBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * getBBox alone ignores the element's own transform — SizeView_2..9
 * at +64/+128 would collapse to one cell and Base would stretch ~2×.
 * Same contract as Editor unitArt.boxInSpace (getScreenCTM).
 */
function boxInSpace(el, space, svg) {
  let bb = null;
  try {
    bb = el.getBBox();
  } catch (err) {
    bb = null;
  }
  if (!bb || !(bb.width > 0) || !(bb.height > 0)) return null;
  const from = el.getScreenCTM();
  const to = space.getScreenCTM();
  if (!from || !to) {
    return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
  }
  const into = to.inverse();
  const corners = [
    [bb.x, bb.y],
    [bb.x + bb.width, bb.y],
    [bb.x, bb.y + bb.height],
    [bb.x + bb.width, bb.y + bb.height],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < corners.length; i++) {
    const point = svg.createSVGPoint();
    point.x = corners[i][0];
    point.y = corners[i][1];
    const placed = point.matrixTransform(from).matrixTransform(into);
    if (placed.x < minX) minX = placed.x;
    if (placed.y < minY) minY = placed.y;
    if (placed.x > maxX) maxX = placed.x;
    if (placed.y > maxY) maxY = placed.y;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function findAllByBase(root, base) {
  const out = [];
  if (!root || !base) return out;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (idMatchesBase(nodes[i].getAttribute('id') || '', base)) out.push(nodes[i]);
  }
  return out;
}

function hideEl(el) {
  if (!el) return;
  el.setAttribute('display', 'none');
  el.style.display = 'none';
}

/**
 * Union SizeView / SizeView_1..N in parent space (Base 3×3 true footprint).
 * oneSide = single cell for gun scale fallback (not the multi-cell union).
 */
function probeSizeViews(root, space, svg) {
  let union = null;
  let oneSide = 0;
  let count = 0;
  if (!root) return { union, oneSide, count };
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id') || '';
    if (!isSizeViewId(id)) continue;
    const box = boxInSpace(nodes[i], space, svg);
    if (!box || !(box.w > 0) || !(box.h > 0)) continue;
    count += 1;
    union = unionBox(union, box);
    oneSide = Math.max(oneSide, box.w, box.h);
  }
  return { union, oneSide, count };
}

function mountHost(defsClone) {
  const host = document.createElementNS(SVG_NS, 'svg');
  host.setAttribute('xmlns', SVG_NS);
  host.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  // Real pixel size so getScreenCTM is stable (8×8 broke multi-cell measure).
  host.setAttribute('width', '256');
  host.setAttribute('height', '256');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '-10000px';
  host.style.visibility = 'hidden';
  host.style.pointerEvents = 'none';
  if (defsClone) host.appendChild(defsClone);
  document.body.appendChild(host);
  return host;
}

async function collectGroupArt(sourceDoc, defs, groupId) {
  const src = sourceDoc.getElementById(groupId);
  if (!src) return null;
  const clone = src.cloneNode(true);
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const svg = mountHost(defs.cloneNode(true));
  const space = document.createElementNS(SVG_NS, 'g');
  space.appendChild(clone);
  svg.appendChild(space);

  // Measure SizeViews while still visible (CTM needs laid-out nodes).
  const probed = probeSizeViews(clone, space, svg);
  const sizeBox = probed.union;
  const oneSide = probed.oneSide > 0 ? probed.oneSide : 64;
  const frame = boxInSpace(clone, space, svg);
  let pivots = findAllByBase(clone, 'Pivot_turrent').map(pivotMarkerLocal);
  if (!pivots.length) pivots = findAllByBase(clone, 'Pivot_Turret').map(pivotMarkerLocal);

  const hideList = clone.querySelectorAll('[id]');
  for (let i = 0; i < hideList.length; i++) {
    const id = hideList[i].getAttribute('id') || '';
    if (isSizeViewId(id)) hideEl(hideList[i]);
    if (idMatchesBase(id, 'Pivot_turrent') || idMatchesBase(id, 'Pivot_Turret')) {
      hideEl(hideList[i]);
    }
  }
  // After hide, re-measure paint bounds in the same parent space.
  const paintContent = boxInSpace(clone, space, svg);
  const paintBox = unionBox(paintContent || frame, sizeBox);
  svg.remove();
  if (!paintBox || !(paintBox.w > 1) || !(paintBox.h > 1)) {
    return {
      pivots,
      sizeSide: oneSide,
      sizeBox,
      origin: sizeBox
        ? { x: sizeBox.x + sizeBox.w * 0.5, y: sizeBox.y + sizeBox.h * 0.5 }
        : null,
      img: null,
      layout: null,
    };
  }
  const pad = 2;
  const vb = {
    x: paintBox.x - pad,
    y: paintBox.y - pad,
    w: paintBox.w + pad * 2,
    h: paintBox.h + pad * 2,
  };
  const origin = sizeBox
    ? { x: sizeBox.x + sizeBox.w * 0.5, y: sizeBox.y + sizeBox.h * 0.5 }
    : { x: vb.x + vb.w * 0.5, y: vb.y + vb.h * 0.5 };
  const framePx = pixelFrameForBounds(vb.w, vb.h, L3_SIZE);
  const painted = src.cloneNode(true);
  painted.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const hidePaint = painted.querySelectorAll('[id]');
  for (let i = 0; i < hidePaint.length; i++) {
    const id = hidePaint[i].getAttribute('id') || '';
    if (isSizeViewId(id)) hideEl(hidePaint[i]);
    if (idMatchesBase(id, 'Pivot_turrent') || idMatchesBase(id, 'Pivot_Turret')) {
      hideEl(hidePaint[i]);
    }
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
  const out = {
    pivots,
    // one cell — guns stay 1:1; sizeBox carries full W×H footprint
    sizeSide: oneSide,
    sizeBox,
    origin,
    img,
    layout: vb,
    light: null,
    barrel: null,
  };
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
    return e && e.image ? { img: e.image, layout: vb, origin } : null;
  }
  out.light = await rasterSide(lightWrap, true);
  out.barrel = await rasterSide(barrelWrap);
  return out;
}

/**
 * Lazy bake (Segment Q): fetching/parsing the catalog SVG is cheap and
 * always needed; rasterizing every group to bitmaps is the RAM-expensive
 * part. Split the two: `loadBlockDoc` fetches + parses once, per-group
 * rasters happen in `bakeBlockGroup` — eagerly for the groups a match
 * declares (manifest warm, see preloadBlockArt(ids)) or on first draw
 * (drawBlockHull miss → ensureBlockArt). Unknown ids resolve to null and
 * are remembered in _missing so repeated draws never re-bake.
 */
let _doc = null;
let _defsNode = null;
const _pendingBake = new Map();
const _missing = new Set();

/** Fetch + parse the catalog only (no bitmaps) — cheap, always safe to kick early. */
export function loadBlockCatalog() {
  return loadBlockDoc();
}

function loadBlockDoc() {
  if (_load) return _load;
  _load = (async () => {
    _anchors.clear();
    _missing.clear();
    let text = '';
    try {
      const res = await fetch(blockSvgUrl());
      if (!res.ok) {
        console.warn(`[blockArt] SVG request failed (${res.status})`);
        return;
      }
      text = await readSvgText(res, blockSvgUrl());
    } catch (e) {
      console.warn('[blockArt] Could not load block SVG:', e);
      return;
    }
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return;
    const defs = doc.querySelector('defs');
    _defsNode = defs
      ? defs.cloneNode(true)
      : document.createElementNS(SVG_NS, 'defs');
    _doc = doc;
    // SVG-driven: every SizeView+Art_1 group in Block_Catalog, plus legacy ids.
    discoverArtGroups(doc, 'Block_Catalog.svg');
  })();
  return _load;
}

function allBlockGroupIds() {
  const ids = BLOCK_ART_IDS.slice();
  const found = listDiscoveredGroups('Block_Catalog.svg');
  for (let i = 0; i < found.length; i++) {
    if (ids.indexOf(found[i]) < 0) ids.push(found[i]);
  }
  return ids;
}

/** Bake one group now (idempotent). Returns the cached art or null. */
export async function bakeBlockGroup(artId) {
  if (!artId) return null;
  if (_anchors.has(artId)) return _anchors.get(artId);
  if (_missing.has(artId)) return null;
  if (_pendingBake.has(artId)) return _pendingBake.get(artId);
  const p = (async () => {
    await loadBlockDoc();
    if (!_doc || !_defsNode) return null;
    if (_anchors.has(artId)) return _anchors.get(artId);
    const art = await collectGroupArt(_doc, _defsNode, artId);
    if (art) _anchors.set(artId, art);
    else _missing.add(artId);
    return art || null;
  })().finally(() => _pendingBake.delete(artId));
  _pendingBake.set(artId, p);
  return p;
}

/** Fire-and-forget on-demand bake (draw-time fallback). */
export function ensureBlockArt(artId) {
  if (!artId || _anchors.has(artId) || _missing.has(artId) || _pendingBake.has(artId)) return;
  bakeBlockGroup(artId).catch(() => {});
}

/**
 * Load the catalog and bake at load time:
 *  - manifestArtIds given (match load): warm ONLY those groups.
 *  - omitted (editor/menu browsing): bake every discovered group, as before.
 */
export function preloadBlockArt(manifestArtIds) {
  return (async () => {
    await loadBlockDoc();
    if (!_doc) return;
    // Array (even empty) = exact warm set; only undefined means bake-all.
    const ids = Array.isArray(manifestArtIds)
      ? manifestArtIds.slice()
      : allBlockGroupIds();
    for (let i = 0; i < ids.length; i++) {
      await bakeBlockGroup(ids[i]);
    }
  })();
}

export function getBlockTurretAnchors(artId) {
  if (!artId) return null;
  return _anchors.get(artId) || null;
}

export function getBlockHullArt(artId) {
  if (!artId) return null;
  return _anchors.get(artId) || null;
}

/**
 * Draw BlockArt hull into footprint. Returns true when real art painted
 * (no empty color rect).
 */
export function drawBlockHull(ctx, artId, x, y, w, h, opts) {
  const art = getBlockHullArt(artId);
  // Lazy fallback: group not warmed by the match manifest (Craft/Upgrade
  // created it mid-game) — kick the bake, caller draws pool/color fallback
  // this frame and real art next frame.
  if (!art) ensureBlockArt(artId);
  if (!art || !art.img || !art.layout || !(art.layout.w > 0)) return false;
  const sizeBox = art.sizeBox;
  const boxW = sizeBox && sizeBox.w > 0 ? sizeBox.w : art.layout.w;
  const boxH = sizeBox && sizeBox.h > 0 ? sizeBox.h : art.layout.h;
  const origin = art.origin || {
    x: art.layout.x + art.layout.w * 0.5,
    y: art.layout.y + art.layout.h * 0.5,
  };
  // Uniform scale from whole cells of the authored SizeView (never per-axis
  // stretch): 1 cell = 64px, so scale = destW / (cellsW × 64).
  const cells = cellsFromSize(boxW, boxH);
  const scale = w > 0 ? w / (cells.w * 64) : 1;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    art.img,
    (art.layout.x - origin.x) * scale,
    (art.layout.y - origin.y) * scale,
    art.layout.w * scale,
    art.layout.h * scale
  );
  // Gimmick sidecars (optional): light = Hard Light; barrel = recoil offset
  // in world space (opts.dx/dy) — blocks are unrotated, turret aim decides.
  // opts.lightAlpha = time-of-day intensity (caller: nightBlend; 0 by day).
  const lightAlpha =
    opts && typeof opts.lightAlpha === 'number' ? opts.lightAlpha : 1;
  const drawSide = (side, mode, dx, dy) => {
    if (!side || !side.img || !side.layout) return;
    // Alpha 0 light = invisible by day; skip the hard-light composite entirely.
    if (mode === 'hard-light' && !(lightAlpha > 0)) return;
    if (mode === 'hard-light') {
      ctx.globalCompositeOperation = 'hard-light';
      if (lightAlpha >= 0 && lightAlpha < 1) ctx.globalAlpha = lightAlpha;
    }
    ctx.drawImage(
      side.img,
      (side.layout.x - origin.x) * scale + dx,
      (side.layout.y - origin.y) * scale + dy,
      side.layout.w * scale,
      side.layout.h * scale
    );
    if (mode === 'hard-light') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  };
  drawSide(art.light, 'hard-light', 0, 0);
  const recoilDx = opts && typeof opts.dx === 'number' ? opts.dx : 0;
  const recoilDy = opts && typeof opts.dy === 'number' ? opts.dy : 0;
  drawSide(art.barrel, 'normal', recoilDx, recoilDy);
  ctx.restore();
  return true;
}

/**
 * World-space muzzle points for a placed block (shared weapon at every pivot).
 * Pivot SVG coords − SizeView origin, then map onto footprint (like vehicle).
 */
export function blockTurretWorldPoints(block) {
  if (!block) return [];
  const cx = block.x + block.w / 2;
  const cy = block.y + block.h / 2;
  const artId = block.artId || '';
  const anchors = getBlockTurretAnchors(artId);
  if (!anchors || !anchors.pivots || !anchors.pivots.length) {
    return [{ x: cx, y: cy }];
  }
  const sizeBox = anchors.sizeBox;
  const origin =
    anchors.origin ||
    (sizeBox
      ? { x: sizeBox.x + sizeBox.w * 0.5, y: sizeBox.y + sizeBox.h * 0.5 }
      : { x: 0, y: 0 });
  const boxW = sizeBox && sizeBox.w > 0 ? sizeBox.w : anchors.sizeSide || 64;
  const boxH = sizeBox && sizeBox.h > 0 ? sizeBox.h : anchors.sizeSide || 64;
  // Same uniform cell scale as drawBlockHull — pivots stay glued to the art.
  const cells = cellsFromSize(boxW, boxH);
  const scale = block.w > 0 ? block.w / (cells.w * 64) : L3_SIZE / 64;
  const out = [];
  for (let i = 0; i < anchors.pivots.length; i++) {
    const p = anchors.pivots[i];
    const lx = ((p.x || 0) - origin.x) * scale;
    const ly = ((p.y || 0) - origin.y) * scale;
    out.push({ x: cx + lx, y: cy + ly });
  }
  return out.length ? out : [{ x: cx, y: cy }];
}
