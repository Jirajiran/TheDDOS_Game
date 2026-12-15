/**
 * Shared SVG art builder for Units, Weapons, and Structures.
 * Used by both the Inspector previews (panels.js) and Map Canvas (mapView.js)
 * so map icons match preview art 1:1.
 */

import {
  artFileForGroupId,
  BLOCK_ART_FILE,
  closedModelGroupId,
  customUnitSkinKey,
  ITEM_HOLD_FILE,
  listClosedModelGroupIds,
  listDiscoveredGroups,
  resolvePartsFromSkinGroupId,
  resolvePreviewArtGroupId,
  resolveDiscoveredGroupId,
  resolveUnitParts,
  UNIT_RIG_GROUP_ID,
  ICON_ITEM_FILE,
  UNIT_TEMPLATE_FILE,
  VEHICLE_ART_FILE,
  vehicleStateArtGroupId,
} from '../assets/closedCatalog.js';
import {
  ART_POOL_CELL as SHARED_ART_POOL_CELL,
  ART_POOL_PIXEL as SHARED_ART_POOL_PIXEL,
  artPoolKeyLayer,
  artPoolKeyStructure as sharedArtPoolKeyStructure,
  artPoolKeyVehicle as sharedArtPoolKeyVehicle,
  ensureEntryImage,
  getGameplayArtPool,
  mergeIntoGameplayArtPool,
  rasterSvgXmlToEntry,
  yieldPaint as sharedYieldPaint,
} from '../view/artPool.js';
import { cssColor, shownUnitModel } from './recordForm.js';
import { shownWeaponModel, weaponPreviewSpec } from './sheetForm.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Unit_Catalog layer ids (ColdWar): Asset_Unit_Arm_*, Outfit_*_Bottom/Top, Art_Head. */
const LAYER_ARM_RE = /^(Arm_|Asset_Unit_Arm_|Asset_Arm_)/i;
const LAYER_BODY_RE = /^(Body_|Body$|Outfit_)/i;
const LAYER_BOTTOM_RE =
  /^(Outfit_.*_Bottom|Pivot_Outfit_Bottom|Pivot_Asset_Bottom)/i;
const LAYER_TOP_RE =
  /^(Outfit_.*_Top|Art_Head|Pivot_Outfit_Top|Pivot_Asset_Top)/i;

/**
 * Lineless pixel-art pool:
 * - ART_POOL_PIXEL = native sprite resolution per map cell (64×64)
 * - ART_POOL_CELL  = L3 display cell on the map (64×64) → 1× on map
 * Frame may expand past the cell if art overflows SizeView; anchor stays centered.
 * Unit gameplay layers stay separate (body/arm/top/bottom) — composites are editor thumbs only.
 */
export const ART_POOL_PIXEL = SHARED_ART_POOL_PIXEL;
export const ART_POOL_CELL = SHARED_ART_POOL_CELL;

const parsedCache = new WeakMap();
const sizeViewBoxCache = new Map();
const artPoolByPack = new WeakMap();
/** Draft / editor-preview only — never merged into gameplay until Apply / map paint. */
const previewPoolByPack = new WeakMap();

/**
 * Editor Ready: empty Main Draw + Preview pools (catalogs already on pack).
 * @param {object} pack
 */
export function initEmptyArtPools(pack) {
  if (!pack) return;
  const main = new Map();
  const preview = new Map();
  pack.artPool = main;
  pack.previewPool = preview;
  artPoolByPack.set(pack, main);
  previewPoolByPack.set(pack, preview);
}

export function getPreviewPool(pack) {
  if (!pack) return null;
  if (pack.previewPool) return pack.previewPool;
  return previewPoolByPack.get(pack) || null;
}

export function clearPreviewPool(pack) {
  const pool = getPreviewPool(pack);
  if (pool) pool.clear();
}

function ensurePreviewPool(pack) {
  if (!pack) return null;
  let pool = getPreviewPool(pack);
  if (!pool) {
    pool = new Map();
    pack.previewPool = pool;
    previewPoolByPack.set(pack, pool);
  }
  return pool;
}

/**
 * @param {object} pack
 * @param {{ pool?: 'preview'|'main' }|null} [opts]
 * @returns {{ pool: Map, promoteGameplay: boolean, tag: string }|null}
 */
function resolvePoolTarget(pack, opts) {
  if (!pack) return null;
  const mode = opts && opts.pool === 'main' ? 'main' : 'preview';
  if (mode === 'main') {
    return { pool: ensurePackPool(pack), promoteGameplay: true, tag: 'm:' };
  }
  return { pool: ensurePreviewPool(pack), promoteGameplay: false, tag: 'p:' };
}

export function parseUnitArt(svgText) {
  if (!svgText || svgText.indexOf('<svg') < 0) return null;
  return new DOMParser().parseFromString(svgText, 'image/svg+xml');
}

export function getParsedUnitArt(pack) {
  if (!pack || !pack.unitArt) return null;
  let parsed = parsedCache.get(pack);
  if (!parsed) {
    parsed = parseUnitArt(pack.unitArt);
    if (parsed) parsedCache.set(pack, parsed);
  }
  return parsed;
}

const domainParsedCache = new WeakMap();

function domainArtText(pack, file) {
  if (!pack) return '';
  const path = String(file || '');
  if (path === UNIT_TEMPLATE_FILE() || /Unit_Catalog\.svg$/i.test(path)) {
    return pack.unitArt || '';
  }
  if (path === VEHICLE_ART_FILE() || /Vehicle_Catalog\.svg$/i.test(path)) {
    return pack.vehicleArt || '';
  }
  if (path === ICON_ITEM_FILE() || /Icon_Catalog\.svg$/i.test(path)) {
    return pack.iconArt || '';
  }
  if (path === BLOCK_ART_FILE() || /Block_Catalog\.svg$/i.test(path)) {
    return pack.blockArt || '';
  }
  if (path === ITEM_HOLD_FILE() || /Weapon_Catalog\.svg$/i.test(path)) {
    return pack.itemHoldArt || '';
  }
  return pack.unitArt || '';
}

/** Parsed SVG for the file that hosts this group id. */
export function getParsedArtForGroup(pack, groupId) {
  const file = artFileForGroupId(groupId);
  const text = domainArtText(pack, file);
  if (!text) return null;
  let byFile = domainParsedCache.get(pack);
  if (!byFile) {
    byFile = Object.create(null);
    domainParsedCache.set(pack, byFile);
  }
  if (!byFile[file]) {
    byFile[file] = parseUnitArt(text);
  }
  return byFile[file];
}

/** Single closed art group preview (Armor / Block / Vehicle / Shield / Bullet). */
export function mountArtGroupPreview(pack, groupId) {
  const resolved = resolvePreviewArtGroupId(groupId) || groupId;
  const parsed = getParsedArtForGroup(pack, resolved);
  if (!parsed) return null;
  const clone = cloneArtGroup(parsed, resolved);
  if (!clone) return null;
  hideMeasures(clone);
  const svg = mountPreviewSvg(parsed.querySelector('defs'), [clone]);
  svg.setAttribute('data-art-id', resolved);
  return svg;
}

function pivotLocalOffset(root, baseName) {
  const all = pivotLocalOffsets(root, baseName);
  return all.length ? all[0] : null;
}

function pivotIdMatches(id, baseName) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  if (!base || !baseName) return false;
  if (base === baseName) return true;
  if (base.toLowerCase() === String(baseName).toLowerCase()) return true;
  return base.indexOf(baseName + '_') === 0 ||
    base.toLowerCase().indexOf(String(baseName).toLowerCase() + '_') === 0;
}

/** Weapon/turret mount pivots: 3-letter prefix, case-insensitive (tur/wea/wep/gun). */
const MOUNT_PIVOT_RE = /^Pivot_(tur|wea|wep|gun)[a-z]*(?:_(\d+))?$/i;

function isMountPivotId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  return MOUNT_PIVOT_RE.test(base);
}

function mountPivotSortIndex(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  const m = MOUNT_PIVOT_RE.exec(base);
  if (!m) return 0;
  return m[2] != null ? Number(m[2]) || 0 : 0;
}

/** Nested Layer_1 translate when Pivot_* share one parent matrix. */
function pivotNestedLayerOffset(el) {
  if (!el || !el.querySelector) return { x: 0, y: 0 };
  const layer =
    el.querySelector('[id="Layer_1"]') ||
    el.querySelector('[id^="Layer_"]');
  if (!layer) return { x: 0, y: 0 };
  return readTransformTranslate(layer.getAttribute('transform'));
}

/** Temporarily mount a detached SVG subtree so getBBox / CTM work. */
function withAttachedSvgRoot(root, fn) {
  if (!root) return fn();
  if (root.ownerSVGElement || String(root.nodeName || '').toLowerCase() === 'svg') {
    return fn();
  }
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '8');
  svg.setAttribute('height', '8');
  svg.style.cssText =
    'position:fixed;left:-10000px;top:-10000px;opacity:0;pointer-events:none;';
  document.body.appendChild(svg);
  svg.appendChild(root);
  try {
    return fn();
  } finally {
    if (svg.contains(root)) svg.removeChild(root);
    svg.remove();
  }
}

/**
 * Pivot local in SizeView space after normalize.
 * Prefer getBBox center of the pivot marker (handles Pivot_Weapon Layer_1 + path,
 * matrix scale, nested translates) — not group translate alone.
 */
function pivotLocalOffsets(root, baseName) {
  const out = [];
  if (!root || !baseName) return out;
  return withAttachedSvgRoot(root, () => {
    // After SizeView normalize, root translate (−sv) + child = offset from SizeView origin.
    const rootOff = readTransformTranslate(root.getAttribute('transform'));
    const nodes = root.querySelectorAll('[id]');
    const scored = [];
    for (let i = 0; i < nodes.length; i++) {
      const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
      if (!pivotIdMatches(id, baseName)) continue;
      const child = markerCenterUnderRoot(root, nodes[i]);
      scored.push({
        sort: mountPivotSortIndex(id),
        x: rootOff.x + child.x,
        y: rootOff.y + child.y,
      });
    }
    scored.sort((a, b) => a.sort - b.sort);
    for (let i = 0; i < scored.length; i++) {
      out.push({ x: scored[i].x, y: scored[i].y });
    }
    return out;
  });
}

/** All mount pivots via 3-letter prefix (Pivot_tur*, Pivot_wea*, Pivot_wep*, Pivot_gun*). */
function pivotMountLocals(root) {
  const out = [];
  if (!root) return out;
  return withAttachedSvgRoot(root, () => {
    const rootOff = readTransformTranslate(root.getAttribute('transform'));
    const nodes = root.querySelectorAll('[id]');
    const scored = [];
    for (let i = 0; i < nodes.length; i++) {
      const rawId = String(nodes[i].getAttribute('id') || '');
      const id = rawId.replace(/(_FL)+$/g, '');
      if (!isMountPivotId(id)) continue;
      const child = markerCenterUnderRoot(root, nodes[i]);
      scored.push({
        sort: mountPivotSortIndex(id),
        x: rootOff.x + child.x,
        y: rootOff.y + child.y,
      });
    }
    scored.sort((a, b) => a.sort - b.sort);
    for (let i = 0; i < scored.length; i++) {
      out.push({ x: scored[i].x, y: scored[i].y });
    }
    return out;
  });
}

/**
 * Pivot_Fire local (SizeView space) after normalize — muzzle for unit/turret fire.
 * Includes nested Layer_1 when present.
 */
export function readPivotFireLocal(root) {
  if (!root) return null;
  const rootOff = readTransformTranslate(root.getAttribute('transform'));
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (!/^Pivot_Fire$/i.test(id)) continue;
    const childOff = readTransformTranslate(nodes[i].getAttribute('transform'));
    const nest = pivotNestedLayerOffset(nodes[i]);
    return {
      x: rootOff.x + childOff.x + nest.x,
      y: rootOff.y + childOff.y + nest.y,
    };
  }
  return null;
}

/** Gimmick light art (drawn in-game with Hard Light blend). Off variants rest. */
const GIMMICK_LIGHT_RE = /light/i;
const GIMMICK_LIGHT_OFF_RE = /light.*(_off|off)$|(_off|off).*light/i;

/** Detach light_* / *Light*_* groups for top overlay; hide *_off if present. */
function extractLightOverlay(root) {
  if (!root) return [];
  const lights = [];
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const base = String(el.getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (/^Grimmick_Acton_/i.test(base) || /^Grimmic_Sensor$/i.test(base)) continue;
    if (GIMMICK_LIGHT_OFF_RE.test(base)) {
      el.setAttribute('display', 'none');
    } else if (GIMMICK_LIGHT_RE.test(base)) {
      lights.push(el);
    }
  }
  for (let i = 0; i < lights.length; i++) {
    if (lights[i].parentNode) lights[i].parentNode.removeChild(lights[i]);
  }
  return lights;
}

/** Gimmick barrel art (drawn in-game with recoil offset). */
const GIMMICK_BARREL_RE = /^Grimmick?_(Barrel|PreBullet)/i;

export function isGimmickLightId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  if (/^Grimmick_Acton_/i.test(base) || /^Grimmic_Sensor$/i.test(base)) return false;
  return GIMMICK_LIGHT_RE.test(base) && !GIMMICK_LIGHT_OFF_RE.test(base);
}

export function isGimmickBarrelId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  return GIMMICK_BARREL_RE.test(base) && !GIMMICK_LIGHT_RE.test(base);
}

/**
 * Detach gimmick light + barrel parts from a clone for separate sidecar
 * bakes. Missing parts are fine — returns empty lists, never throws.
 */
export function detachGimmickSidecars(root) {
  const lights = [];
  const barrels = [];
  if (!root) return { lights, barrels };
  // Detached nodes lose the root transform (SizeView-normalize −sv) — wrap
  // each in a <g> carrying it so sidecars share the main bake frame 1:1.
  const rootTransform = root.getAttribute && root.getAttribute('transform');
  const wrapNode = (el) => {
    if (!rootTransform || rootTransform === 'matrix(1,0,0,1,0,0)') return el;
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('transform', rootTransform);
    g.appendChild(el);
    return g;
  };
  const nodes = Array.prototype.slice.call(root.querySelectorAll('[id]'));
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || !el.parentNode) continue;
    const id = el.getAttribute('id') || '';
    if (isGimmickLightId(id)) {
      el.parentNode.removeChild(el);
      lights.push(wrapNode(el));
    } else if (isGimmickBarrelId(id)) {
      el.parentNode.removeChild(el);
      barrels.push(wrapNode(el));
    }
  }
  return { lights, barrels };
}

/**
 * Rasterize detached gimmick parts as sidecars sharing the MAIN bake frame
 * (opts.metricsOverride) so game draws can composite them 1:1 with the hull.
 * light → Hard Light overlay; barrel → recoil-offset overlay.
 */
async function buildGimmickSidecars(parsed, sidecars, sizeViewGroupId, opts) {
  const out = { light: null, barrel: null };
  if (!parsed || !sidecars) return out;
  const jobs = [
    ['light', sidecars.lights || []],
    ['barrel', sidecars.barrels || []],
  ];
  for (let i = 0; i < jobs.length; i++) {
    const kind = jobs[i][0];
    const nodes = jobs[i][1];
    if (!nodes.length) continue;
    try {
      out[kind] = await rasterNodesToEntry(parsed, nodes, sizeViewGroupId || '', {
        extraDefs: (opts && opts.extraDefs) || [],
        footprint: (opts && opts.footprint) || null,
        metricsOverride: (opts && opts.metricsOverride) || null,
        // Gradient light keeps smooth alpha; barrel keeps hard pixel alpha.
        smoothAlpha: kind === 'light',
      });
    } catch (err) {
      console.warn('[artPool] gimmick sidecar bake skipped:', err && err.message);
      out[kind] = null;
    }
  }
  return out;
}

function wrapTransformed(nodes, scale, ox, oy) {
  const g = document.createElementNS(SVG_NS, 'g');
  // scale 1 = authored SizeView; snap = translate only (no forced rescale).
  const s = scale != null ? scale : 1;
  g.setAttribute(
    'transform',
    'matrix(' + s + ',0,0,' + s + ',' + ox + ',' + oy + ')'
  );
  const serial = new XMLSerializer();
  let html = '';
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) html += serial.serializeToString(nodes[i]);
  }
  g.innerHTML = html;
  return g;
}

/** Non-uniform scale (Block W×H) around SizeView origin (0,0 after normalize). */
function wrapScaledXY(nodes, sx, sy, ox, oy) {
  const g = document.createElementNS(SVG_NS, 'g');
  const x = sx != null ? sx : 1;
  const y = sy != null ? sy : 1;
  g.setAttribute(
    'transform',
    'matrix(' + x + ',0,0,' + y + ',' + (ox || 0) + ',' + (oy || 0) + ')'
  );
  const serial = new XMLSerializer();
  let html = '';
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) html += serial.serializeToString(nodes[i]);
  }
  g.innerHTML = html;
  return g;
}

function countSizeViewMarkers(root) {
  if (!root || !root.querySelectorAll) return 0;
  let n = 0;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    // Match SizeView / SizeView_1..N only — not SizeViewArm.
    if (/^SizeView([_-]\d+)?$/i.test(id)) n += 1;
  }
  return n;
}

/** Expand 1× SizeView cell to footprint W×H SizeViews (centered). */
function expandCellForFootprint(cell, footprint) {
  if (!cell || !(cell.w > 0) || !(cell.h > 0)) return cell;
  const fw = Math.max(1, (footprint && footprint.w != null ? footprint.w : 1) | 0);
  const fh = Math.max(1, (footprint && footprint.h != null ? footprint.h : 1) | 0);
  if (fw === 1 && fh === 1) return cell;
  const cx = cell.x + cell.w / 2;
  const cy = cell.y + cell.h / 2;
  return {
    x: cx - (cell.w * fw) / 2,
    y: cy - (cell.h * fh) / 2,
    w: cell.w * fw,
    h: cell.h * fh,
  };
}


/**
 * Clamp a measured SizeView size to whole 64px cells. Measured values carry
 * drawing-software fractions (63.5 / 127.5 / 128.1) — snap with round(size/64)
 * (min 1) so size math always runs on exact cells × 64.
 */
function clampCellsFromSize(sizeW, sizeH) {
  const w = Number(sizeW);
  const h = Number(sizeH);
  return {
    w: Number.isFinite(w) && w > 0 ? Math.max(1, Math.round(w / 64)) : 1,
    h: Number.isFinite(h) && h > 0 ? Math.max(1, Math.round(h / 64)) : 1,
  };
}

/** Authored SizeView cells of an art group (clamped), or null when unmeasurable. */
function artCellsFromMeasureBox(sv) {
  if (!sv || typeof sv !== 'string') return null;
  const parts = sv.split(/\s+/).map(Number);
  if (parts.length < 4 || !(parts[2] > 0) || !(parts[3] > 0)) return null;
  return clampCellsFromSize(parts[2], parts[3]);
}

/**
 * Canonical cells for a structure record: its art group's authored SizeView
 * cells (clamped), falling back to record footprint only when the art is
 * unmeasurable (no artId / unknown group). Pool keys and entry footW/footH
 * both come from here so bake, map sprite, and Live Preview grid agree.
 */
function structureArtCells(pack, itemRecord) {
  const artId = resolveBlockArtId(itemRecord);
  if (artId && pack) {
    const resolved = resolvePreviewArtGroupId(artId) || artId;
    const parsed = getParsedArtForGroup(pack, resolved);
    if (parsed) {
      const cells = artCellsFromMeasureBox(measureSizeViewBox(parsed, resolved));
      if (cells) return cells;
    }
  }
  return itemFootprint(itemRecord);
}

/**
 * Gun group at Pivot_turrent — art from weapon sheet (any Weapon_* group).
 * Weapon_Turrent_* is just one name family, not a forced mount type.
 */
export function resolveMountGunGroup(weapon) {
  if (weapon && typeof weapon.mountArtId === 'string' && weapon.mountArtId.trim()) {
    const mount = weapon.mountArtId.trim();
    return resolvePreviewArtGroupId(mount) || mount;
  }
  return shownWeaponModel(weapon) || '';
}

/**
 * Local SizeView-space Pivot_turrent_* list (empty if none).
 * Vehicle artId may be base (Vehicle_ArmorCar) or stated (Vehicle_ArmorCar_Driven).
 */
export function listTurretPivotLocals(pack, artId) {
  if (!pack || !artId) return [];
  const raw = String(artId).trim();
  if (!raw) return [];
  const resolved = resolvePreviewArtGroupId(raw) || raw;
  const candidates = [];
  const add = (id) => {
    if (id && candidates.indexOf(id) < 0) candidates.push(id);
  };
  const isVehicle = /^Vehicle_/i.test(resolved) || /^Vehicle_/i.test(raw);
  if (isVehicle) {
    add(vehicleStateArtGroupId(resolved, 'Driven'));
    add(vehicleStateArtGroupId(raw, 'Driven'));
    add(vehicleStateArtGroupId(resolved, 'Empty'));
    add(vehicleStateArtGroupId(raw, 'Empty'));
    add(resolved);
    add(raw);
  } else {
    add(resolved);
    add(raw);
  }
  for (let c = 0; c < candidates.length; c++) {
    const hullId = candidates[c];
    const parsed = getParsedArtForGroup(pack, hullId);
    if (!parsed) continue;
    const clone = cloneArtGroup(parsed, hullId);
    if (!clone) continue;
    let pivots = pivotMountLocals(clone);
    if (!pivots.length) pivots = pivotLocalOffsets(clone, 'Pivot_turrent');
    if (!pivots.length) pivots = pivotLocalOffsets(clone, 'Pivot_Turret');
    if (pivots.length) return pivots;
  }
  return [];
}

/** Count Pivot_turrent on an art group (Base×4 / Turret×1 / Vehicle×N). */
export function countTurretPivots(pack, artId) {
  return listTurretPivotLocals(pack, artId).length;
}

function mergeDefs(list) {
  const defs = document.createElementNS(SVG_NS, 'defs');
  for (let i = 0; i < list.length; i++) {
    const src = list[i];
    if (!src) continue;
    const kids = src.childNodes;
    for (let k = 0; k < kids.length; k++) {
      defs.appendChild(kids[k].cloneNode(true));
    }
  }
  return defs;
}

/**
 * Vehicle sheet live SVG (legacy). Prefer ensureVehiclePoolEntry for Settings.
 */
export function mountVehicleCompositePreview(pack, record, doc) {
  const composed = composeVehicleLayerNodes(pack, record, doc);
  if (!composed) return null;
  const svg = mountPreviewSvg(mergeDefs(composed.defsList), composed.layers);
  svg.setAttribute('data-art-id', composed.artId);
  svg.setAttribute('data-layers', 'vehicle unit weapon');
  return svg;
}

export function recordSwatch(record) {
  if (record && typeof record.color === 'string' && record.color) return record.color;
  if (record && record.effect && typeof record.effect.color === 'string' && record.effect.color) {
    return record.effect.color;
  }
  return '#808080';
}

export function itemFootprint(record) {
  const fp = record && record.footprint;
  // Block Size floor is 1×1 — never 0,0.
  const w = Math.max(1, (fp && fp.w != null ? fp.w : 1) | 0);
  const h = Math.max(1, (fp && fp.h != null ? fp.h : 1) | 0);
  return { w, h };
}

export function weaponRecordOf(doc, weaponId) {
  if (!weaponId) return null;
  if (doc && doc.weapons && doc.weapons[weaponId]) return doc.weapons[weaponId];
  if (doc && doc.weapons) {
    const upper = String(weaponId).toUpperCase();
    if (doc.weapons[upper]) return doc.weapons[upper];
    const ids = Object.keys(doc.weapons);
    for (let i = 0; i < ids.length; i++) {
      const row = doc.weapons[ids[i]];
      if (!row) continue;
      if (row.id === weaponId || String(row.id || '').toUpperCase() === upper) return row;
      if (String(ids[i]).toUpperCase() === upper) return row;
    }
  }
  return { id: weaponId };
}

export function heldLoadout(record) {
  const list = record && Array.isArray(record.startingLoadout) ? record.startingLoadout : [];
  const index = record && record.currentSlot != null ? record.currentSlot | 0 : 0;
  const row = index >= 0 && index < list.length ? list[index] : null;
  return { index, row, list };
}

export function heldWeaponId(doc, itemId) {
  if (!itemId || !doc) return '';
  const item = doc.items ? doc.items[itemId] : null;
  if (item && typeof item.weaponId === 'string' && item.weaponId) return item.weaponId;
  if (doc.weapons && doc.weapons[itemId]) return itemId;
  return '';
}

/** Wear art ids — never held-in-hand (Vest/Helmet/Shield overlays only). */
function isWearArtGroupId(artId) {
  return /^Asset_Arm_Vest|^Asset_Top_|^Item_shiled/i.test(String(artId || ''));
}

/** Weapon_* catalog groups — SizeView scale 1 layer; never Held_At_Pivot. */
function isWeaponArtGroupId(artId) {
  return /^Weapon_/i.test(String(artId || ''));
}

/** Driver seat: Pivot_UnitDrive first, then Pivot_Unit. Never invent {0,0}. */
function vehicleDriverSeatLocal(hull) {
  return (
    pivotLocalOffset(hull, 'Pivot_UnitDrive') ||
    pivotLocalOffset(hull, 'Pivot_Unit') ||
    null
  );
}

/**
 * ARMOR / SHIELD / Vest / Helmet — wear channel only, never Pivot_Arm held.
 */
function isWearLoadoutItem(doc, itemId) {
  if (!itemId) return false;
  const raw = String(itemId).trim();
  if (isWearArtGroupId(raw)) return true;
  const items = doc && doc.items;
  const item =
    (items && (items[raw] || items[raw.toUpperCase()])) || null;
  if (!item) return isWearArtGroupId(raw);
  const kind = String(item.kind || '');
  const itemKind = String(item.itemKind || '');
  if (
    kind === 'ARMOR' ||
    kind === 'SHIELD' ||
    kind === 'Helmet' ||
    kind === 'Vest' ||
    itemKind === 'Helmet' ||
    itemKind === 'Vest' ||
    itemKind === 'Shield' ||
    itemKind === 'Shield Energy'
  ) {
    return true;
  }
  return isWearArtGroupId(item.artId);
}

/**
 * Holdable in hand: Weapon / Tool / Consumable / Placeable (not wear).
 */
function isHoldableLoadoutItem(doc, itemId) {
  if (!itemId || !doc) return false;
  if (isWearLoadoutItem(doc, itemId)) return false;
  const raw = String(itemId).trim();
  if (doc.weapons && (doc.weapons[raw] || doc.weapons[raw.toUpperCase()])) {
    return true;
  }
  const items = doc.items;
  const item =
    (items && (items[raw] || items[raw.toUpperCase()])) || null;
  if (!item) return false;
  if (item.weaponId) return true;
  const kind = String(item.kind || '');
  const itemKind = String(item.itemKind || item.pendingCategory || '');
  if (
    kind === 'WEAPON' ||
    kind === 'TOOL' ||
    kind === 'CONSUMABLE' ||
    kind === 'PLACEABLE' ||
    kind === 'Ammo' ||
    kind === 'Resource' ||
    kind === 'Block' ||
    kind === 'Turret' ||
    kind === 'Tool' ||
    itemKind === 'Melee' ||
    itemKind === 'Tool' ||
    itemKind === 'Block' ||
    itemKind === 'Turret' ||
    itemKind === 'Ammo' ||
    itemKind === 'Resource' ||
    itemKind === 'Consumable'
  ) {
    return true;
  }
  // Generic item with art — allow only if not classified as wear.
  return !!(item.artId && String(item.artId).trim() && !isWearLoadoutItem(doc, itemId));
}

/**
 * Held art for currentSlot only — empty hand for wear / empty slot.
 * Wear (ARMOR/SHIELD/Vest/Helmet/Asset_Arm_Vest_/Asset_Top_) never enters held pipe.
 */
export function resolveUnitWeaponSpec(doc, unitRecord) {
  if (!unitRecord) return null;
  const held = heldLoadout(unitRecord);
  const itemId = held.row && held.row.itemId ? String(held.row.itemId).trim() : '';
  if (!itemId) return null;
  // currentSlot on a wear row → bare hand (wear paints via resolveActiveWearSpec only).
  if (isWearLoadoutItem(doc, itemId)) return null;
  if (!isHoldableLoadoutItem(doc, itemId)) return null;
  const previewHold =
    unitRecord.previewHoldStyle === 'hold_Gun' || unitRecord.previewHoldStyle === 'hold_Gun_2'
      ? unitRecord.previewHoldStyle
      : '';
  const weaponId = heldWeaponId(doc, itemId);
  if (weaponId) {
    const weapon = weaponRecordOf(doc, weaponId);
    if (!weapon) return null;
    const spec = weaponPreviewSpec(weapon);
    if (previewHold) return Object.assign({}, spec, { hold: previewHold });
    return spec;
  }
  const item = doc && doc.items ? doc.items[itemId] || doc.items[itemId.toUpperCase()] : null;
  const art =
    item && typeof item.artId === 'string' && item.artId.trim()
      ? item.artId.trim()
      : '';
  if (!art || isWearArtGroupId(art)) return null;
  return { group: resolvePreviewArtGroupId(art) || art, hold: null };
}

/**
 * Active Vest / Helmet / Shield from startingLoadout Wear checkboxes.
 * Only rows with active === true (strict). Matches readLoadoutOrders / gameplay.
 * One art per channel (first active wins).
 */
export function resolveActiveWearSpec(doc, unitRecord) {
  const out = { vestArt: '', topArt: '', shieldArt: '' };
  const list =
    unitRecord && Array.isArray(unitRecord.startingLoadout)
      ? unitRecord.startingLoadout
      : [];
  const items = doc && doc.items;
  if (!items || !list.length) return out;
  let seenVest = false;
  let seenTop = false;
  let seenShield = false;
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    // Strict Wear On — inactive / missing active never paints Vest/Top/Shield.
    if (!row || row.active !== true || !row.itemId) continue;
    const rawId = String(row.itemId);
    const item =
      items[rawId] ||
      items[rawId.toUpperCase()] ||
      null;
    if (!item) continue;
    const art =
      resolvePreviewArtGroupId(item.artId) || String(item.artId || '').trim();
    if (!art) continue;
    const kind = String(item.kind || '');
    const itemKind = String(item.itemKind || '');
    const isShield =
      kind === 'SHIELD' ||
      kind === 'Shield' ||
      itemKind === 'Shield' ||
      itemKind === 'Shield Energy';
    if (isShield) {
      if (seenShield) continue;
      seenShield = true;
      out.shieldArt = art;
      continue;
    }
    const isArmor =
      kind === 'ARMOR' ||
      kind === 'Helmet' ||
      kind === 'Vest' ||
      itemKind === 'Helmet' ||
      itemKind === 'Vest';
    if (!isArmor) continue;
    const slot =
      itemKind === 'Helmet' ||
      kind === 'Helmet' ||
      String(item.armorSlot || '').toUpperCase() === 'TOP'
        ? 'TOP'
        : 'VEST';
    if (slot === 'TOP') {
      if (seenTop) continue;
      seenTop = true;
      out.topArt = art;
    } else {
      if (seenVest) continue;
      seenVest = true;
      out.vestArt = art;
    }
  }
  return out;
}

function isSizeViewId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  // SizeView / SizeView_1..N / SizeView-2..N (Illustrator suffix) — not
  // SizeViewArm (arm-local cell). Mirrors closedCatalog + gameplay probe.
  return /^SizeView([_-]\d+)?$/i.test(base);
}

/** Animated gimmick parts — detach for separate bake (both Grimmic_ / Grimmick_). */
const GIMMICK_PART_RE =
  /^Grimmick?_(Barrel|PreBullet|Shiled|Asset_Shiled)/i;
/** Gimmick / Action references — metadata only, then strip. */
const GIMMICK_META_RE = /^Grimmick_Acton_/i;

/** Reference-only ids — read as metadata, strip before raster (not drawn art). */
function isReferenceMarkerId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  if (!base) return false;
  if (/^SizeView/i.test(base)) return true;
  if (/^Collider/i.test(base)) return true;
  if (/^Pivot_/i.test(base)) return true;
  if (base.indexOf('Area_interactive') === 0) return true;
  if (/^Action_/i.test(base)) return true;
  if (/^Grimmic_Sensor$/i.test(base)) return true;
  if (GIMMICK_META_RE.test(base)) return true;
  return false;
}

function isGimmickPartId(id) {
  return GIMMICK_PART_RE.test(String(id || '').replace(/(_FL)+$/g, ''));
}

/**
 * Detach animated Grimmic(k)_* parts + collect Acton/Sensor transforms as metadata.
 * Call after SizeView normalize, before stripReferenceMarkers.
 * @returns {{ parts: {id:string, node:Element}[], meta: {id:string, transform:string}[] }}
 */
export function extractGimmickParts(clone) {
  const parts = [];
  const meta = [];
  if (!clone) return { parts, meta };
  const nodes = Array.prototype.slice.call(clone.querySelectorAll('[id]'));
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || !el.parentNode) continue;
    const id = el.getAttribute('id') || '';
    const base = id.replace(/(_FL)+$/g, '');
    if (isGimmickPartId(base)) {
      el.parentNode.removeChild(el);
      parts.push({ id: base, node: el });
      continue;
    }
    if (/^Grimmic_Sensor$/i.test(base) || GIMMICK_META_RE.test(base)) {
      meta.push({ id: base, transform: el.getAttribute('transform') || '' });
    }
  }
  return { parts, meta };
}

/** Parse SVG matrix(...) / translate(...) → translation tx,ty. */
function readTransformTranslate(transform) {
  const text = String(transform || '').trim();
  if (!text) return { x: 0, y: 0 };
  const mat = /matrix\s*\(\s*([^)]+)\)/i.exec(text);
  if (mat) {
    const parts = mat[1].split(/[\s,]+/).map(Number);
    if (parts.length >= 6 && parts.every((n) => !isNaN(n))) {
      return { x: parts[4], y: parts[5] };
    }
  }
  const tr = /translate\s*\(\s*([^)]+)\)/i.exec(text);
  if (tr) {
    const parts = tr[1].split(/[\s,]+/).map(Number);
    if (parts.length >= 1 && !isNaN(parts[0])) {
      return { x: parts[0], y: parts.length > 1 && !isNaN(parts[1]) ? parts[1] : 0 };
    }
  }
  return { x: 0, y: 0 };
}

/**
 * Primary catalog SizeView translate under a cloned root (artboard cell origin).
 * SizeView / SizeView_N only — never SizeViewArm (inner arm frame, e.g. Vest).
 */
function readPrimarySizeViewTranslate(root) {
  if (!root) return null;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (!isSizeViewId(id)) continue;
    return readTransformTranslate(nodes[i].getAttribute('transform'));
  }
  return null;
}

/** Move SizeView origin to (0,0) so unit / weapon / wear from different artboards stack. */
function normalizeCloneToSizeViewOrigin(clone) {
  if (!clone) return clone;
  const off = readPrimarySizeViewTranslate(clone);
  if (off) {
    clone.setAttribute(
      'transform',
      'matrix(1,0,0,1,' + -off.x + ',' + -off.y + ')'
    );
  } else {
    clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  }
  return clone;
}

/** Remove reference markers after metadata read — keeps them out of bbox / pixels. */
export function stripReferenceMarkers(clone, extra) {
  if (!clone) return;
  const nodes = Array.prototype.slice.call(clone.querySelectorAll('[id]'));
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || !el.parentNode) continue;
    const id = el.getAttribute('id') || '';
    if (isReferenceMarkerId(id) || (extra && extra(id))) {
      el.parentNode.removeChild(el);
    }
  }
}

/** @deprecated name — strips reference markers (no longer display:none only). */
export function hideMeasures(clone, extra) {
  stripReferenceMarkers(clone, extra);
}

export function cloneArtGroup(parsed, groupId) {
  if (!parsed || !groupId) return null;
  const resolved = resolvePreviewArtGroupId(groupId) || groupId;
  let src = parsed.getElementById(resolved);
  if (!src && resolved !== groupId) src = parsed.getElementById(groupId);
  // Legacy logical icon ids (Icon_*) → real SVG groups (IconGun_*).
  if (!src) {
    const alias = resolveDiscoveredGroupId(groupId) || resolveDiscoveredGroupId(resolved);
    if (alias) src = parsed.getElementById(alias);
  }
  if (!src) return null;
  const clone = src.cloneNode(true);
  // Drop catalog artboard placement on root, then align by inner SizeView origin.
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  normalizeCloneToSizeViewOrigin(clone);
  return clone;
}

export function weaponClone(parsed, groupName) {
  if (!groupName) return null;
  const resolved = resolvePreviewArtGroupId(groupName) || groupName;
  const clone = cloneArtGroup(parsed, resolved);
  if (!clone) return null;
  // Detach animated gimmicks; strip SizeView/Pivot/Action/Sensor before raster.
  extractGimmickParts(clone);
  stripReferenceMarkers(clone);
  return clone;
}

/** Clone weapon group but keep SizeView for measurement (caller hides after). */
export function weaponCloneWithSizeView(parsed, groupName) {
  if (!groupName) return null;
  const resolved = resolvePreviewArtGroupId(groupName) || groupName;
  return cloneArtGroup(parsed, resolved);
}

/** Weapon / item art from the closed file that hosts the group (ItemHold, etc.). */
export function cloneWeaponFromPack(pack, groupName) {
  if (!pack || !groupName) return null;
  const resolved = resolvePreviewArtGroupId(groupName) || groupName;
  const parsed = getParsedArtForGroup(pack, resolved);
  return weaponClone(parsed, resolved);
}

/** Defs document for a closed art group (needed when compositing across SVG files). */
export function defsForArtGroup(pack, groupName) {
  if (!pack || !groupName) return null;
  const resolved = resolvePreviewArtGroupId(groupName) || groupName;
  const parsed = getParsedArtForGroup(pack, resolved);
  return parsed ? parsed.querySelector('defs') : null;
}

/** Art group from record only — no silent invent when artId empty. */
export function resolveBlockArtId(record) {
  if (record && typeof record.artId === 'string' && record.artId.trim()) {
    return record.artId.trim();
  }
  return '';
}

export function isTurretWeaponArtId(artId) {
  const art = String(artId || '');
  if (!art) return false;
  if (/^Weapon_.*(?:turret|turrent)/i.test(art)) return true;
  return listDiscoveredGroups('Weapon_Catalog.svg').indexOf(art + '_Frame_shot') >= 0;
}

function hideNode(el) {
  el.setAttribute('display', 'none');
  el.style.display = 'none';
}

function layerIdBase(id) {
  return String(id || '').replace(/(_FL)+$/g, '');
}

function isArmLayerId(id) {
  return LAYER_ARM_RE.test(layerIdBase(id));
}

function isBottomLayerId(id) {
  return LAYER_BOTTOM_RE.test(layerIdBase(id));
}

function isTopLayerId(id) {
  return LAYER_TOP_RE.test(layerIdBase(id));
}

/**
 * Keep only direct children that belong to `kind`.
 * Arms stay under arms (below body); Asset_Unit_Arm_* must not remain in body/top.
 */
function filterSkinLayer(clone, kind) {
  if (!clone) return;
  stripReferenceMarkers(clone);
  const kids = Array.prototype.slice.call(clone.children || []);
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (!el || el.nodeType !== 1) continue;
    const id = el.getAttribute('id') || '';
    if (!id) continue;
    const arm = isArmLayerId(id);
    const bottom = isBottomLayerId(id);
    const top = isTopLayerId(id);
    let keep = false;
    if (kind === 'arms') keep = arm;
    else if (kind === 'assetBottom') keep = bottom;
    else if (kind === 'assetTop') keep = top;
    else if (kind === 'body') {
      // Body = torso pieces that are not arm / bottom / top.
      keep = !arm && !bottom && !top && !isReferenceMarkerId(id);
    }
    if (!keep) hideNode(el);
  }
}

function armPoseWhich(base) {
  if (/^Arm_1$/i.test(base) || /^Asset_Arm_1$/i.test(base) || /^Asset_Unit_Arm_1$/i.test(base)) {
    return 1;
  }
  if (/^Arm_2$/i.test(base) || /^Asset_Arm_2$/i.test(base) || /^Asset_Unit_Arm_2$/i.test(base)) {
    return 2;
  }
  return 0;
}

function parseAffineMatrix(transform) {
  const text = String(transform || '').trim();
  const m = /matrix\s*\(\s*([^)]+)\)/i.exec(text);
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

function mulAffine(A, B) {
  return {
    a: A.a * B.a + A.c * B.b,
    b: A.b * B.a + A.d * B.b,
    c: A.a * B.c + A.c * B.d,
    d: A.b * B.c + A.d * B.d,
    e: A.a * B.e + A.c * B.f + A.e,
    f: A.b * B.e + A.d * B.f + A.f,
  };
}

function invAffine(M) {
  const det = M.a * M.d - M.b * M.c;
  if (!det) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const id = 1 / det;
  return {
    a: M.d * id,
    b: -M.b * id,
    c: -M.c * id,
    d: M.a * id,
    e: (M.c * M.f - M.d * M.e) * id,
    f: (M.b * M.e - M.a * M.f) * id,
  };
}

function affineToAttr(M) {
  return (
    'matrix(' +
    M.a +
    ',' +
    M.b +
    ',' +
    M.c +
    ',' +
    M.d +
    ',' +
    M.e +
    ',' +
    M.f +
    ')'
  );
}

function findDirectArmRoot(actionGroup, which) {
  if (!actionGroup) return null;
  const kids = actionGroup.children || [];
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (!el || el.nodeType !== 1) continue;
    if (armPoseWhich(layerIdBase(el.getAttribute('id') || '')) === which) return el;
  }
  // Nested fallback (duplicate ids across catalog).
  const nodes = actionGroup.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (armPoseWhich(layerIdBase(nodes[i].getAttribute('id') || '')) === which) {
      return nodes[i];
    }
  }
  return null;
}

/**
 * Read pose matrix source under Asset_Unit_Arm_N.
 * Prefer Art_1_Arm; SizeViewArm only as authored Action_* fallback (never an attach host).
 */
function findArmPoseInner(armRoot) {
  if (!armRoot) return null;
  let artArm = null;
  let sizeViewArm = null;
  const kids = armRoot.children || [];
  for (let i = 0; i < kids.length; i++) {
    const base = layerIdBase(kids[i].getAttribute('id') || '');
    if (/^Art_1_Arm$/i.test(base) || /^Art_Arm$/i.test(base)) return kids[i];
    if (!sizeViewArm && /^SizeViewArm$/i.test(base)) sizeViewArm = kids[i];
  }
  const nodes = armRoot.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const base = layerIdBase(nodes[i].getAttribute('id') || '');
    if (!artArm && (/^Art_1_Arm$/i.test(base) || /^Art_Arm$/i.test(base))) {
      artArm = nodes[i];
      break;
    }
    if (!sizeViewArm && /^SizeViewArm$/i.test(base)) sizeViewArm = nodes[i];
  }
  return artArm || sizeViewArm;
}

/**
 * Attach host for arm / vest pieces — Art_1_Arm / Art_Arm only.
 * Never SizeViewArm (stripReferenceMarkers deletes it).
 */
function findArmAttachHost(armRoot) {
  if (!armRoot) return null;
  const kids = armRoot.children || [];
  for (let i = 0; i < kids.length; i++) {
    const base = layerIdBase(kids[i].getAttribute('id') || '');
    if (/^Art_1_Arm$/i.test(base) || /^Art_Arm$/i.test(base)) return kids[i];
  }
  const nodes = armRoot.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const base = layerIdBase(nodes[i].getAttribute('id') || '');
    if (/^Art_1_Arm$/i.test(base) || /^Art_Arm$/i.test(base)) return nodes[i];
  }
  return null;
}

function findPrimarySizeViewEl(group) {
  if (!group) return null;
  const nodes = group.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const base = layerIdBase(nodes[i].getAttribute('id') || '');
    if (/^SizeView([_-]\d+)?$/i.test(base)) return nodes[i];
  }
  return null;
}

/**
 * Pose in SizeView space: inv(SizeView) * Asset_Unit_Arm * Art_1_Arm|SizeViewArm.
 * Never return the raw Asset_Unit_Arm catalog-slot translate alone.
 */
function armPoseLocalMatrix(parsed, hold, which) {
  const name = hold === 'hold_Gun_2' ? 'Action_hold_Gun_2' : 'Action_hold_Gun';
  const group = parsed.getElementById(name);
  if (!group) return null;
  const armRoot = findDirectArmRoot(group, which);
  if (!armRoot) return null;
  const inner = findArmPoseInner(armRoot);
  const svEl = findPrimarySizeViewEl(group);
  const svM = parseAffineMatrix(svEl && svEl.getAttribute('transform'));
  const armM = parseAffineMatrix(armRoot.getAttribute('transform'));
  const artM = parseAffineMatrix(inner && inner.getAttribute('transform'));
  return mulAffine(mulAffine(invAffine(svM), armM), artM);
}

/** @deprecated name kept — returns SizeView-local pose attr for logging/tests. */
function armPoseTransform(parsed, hold, which) {
  const m = armPoseLocalMatrix(parsed, hold, which);
  return m ? affineToAttr(m) : '';
}

/** Identity affine. */
function identityAffine() {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

function translateAffine(x, y) {
  return { a: 1, b: 0, c: 0, d: 1, e: x || 0, f: y || 0 };
}

/**
 * Delta pose for arm wrappers: poseLocal * inv(idleLocal).
 * Cancels shared Art_1_Arm scale (~0.37) so wrappers never double-scale.
 */
function armDeltaPoseMatrix(parsed, hold, which, idleLocal) {
  const poseLocal = armPoseLocalMatrix(parsed, hold, which);
  if (!poseLocal) return identityAffine();
  if (!idleLocal) return poseLocal;
  return mulAffine(poseLocal, invAffine(idleLocal));
}

/**
 * Idle / Action local matrix from an arm socket already under a SizeView-normalized root.
 * local = inv(SizeView) * ArmRoot * Art_1_Arm|SizeViewArm — same basis as armPoseLocalMatrix.
 */
function armSocketLocalMatrix(rig, armRoot) {
  if (!rig || !armRoot) return identityAffine();
  const inner = findArmPoseInner(armRoot);
  const svEl = findPrimarySizeViewEl(rig);
  const svM = parseAffineMatrix(svEl && svEl.getAttribute('transform'));
  const armM = parseAffineMatrix(armRoot.getAttribute('transform'));
  const artM = parseAffineMatrix(inner && inner.getAttribute('transform'));
  return mulAffine(mulAffine(invAffine(svM), armM), artM);
}

/**
 * Apply delta pose onto ArmWrap_1|2 only (never nested Art_1_Arm).
 */
function applyModelArmPose(armsLayer, parsed, hold, idle1, idle2) {
  if (!armsLayer || !parsed || !hold) return;
  for (let which = 1; which <= 2; which++) {
    const wrap = armsLayer.querySelector('[id="ArmWrap_' + which + '"]');
    if (!wrap) continue;
    const idle = which === 1 ? idle1 : idle2;
    const delta = armDeltaPoseMatrix(parsed, hold, which, idle);
    const bp = {
      x: Number(wrap.getAttribute('data-bp-x')) || 0,
      y: Number(wrap.getAttribute('data-bp-y')) || 0,
    };
    setArmWrapTransform(wrap, bp, delta);
  }
}

/**
 * Asset_Arm_Default_* = unit default arms · Asset_Arm_<Other> (Vest/custom) = wear/item arms.
 * Both packs split into independent Asset_Arm_1|2 (never one centered blob).
 * Catalog cell offsets live on those arm roots — zero to (0,0) before snap.
 */
export function normalizeArmPackClone(clone) {
  if (!clone) return clone;
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const nodes = clone.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const base = layerIdBase(el.getAttribute('id') || '');
    if (
      /^Asset_Arm_[12]$/i.test(base) ||
      /^Asset_Unit_Arm_[12]$/i.test(base) ||
      /^Arm_[12]$/i.test(base)
    ) {
      el.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
    }
  }
  return clone;
}

/** @deprecated name — use normalizeArmPackClone (Default + Vest/custom). */
export function normalizeArmDefaultPackClone(clone) {
  return normalizeArmPackClone(clone);
}

/** Parent pack ids: Asset_Arm_Default_* or Asset_Arm_<Name> (not Asset_Arm_1|2 alone). */
function isArmPackArtId(groupId) {
  const id = String(groupId || '');
  if (/^Asset_Arm_[12]$/i.test(id)) return false;
  return /^Asset_Arm_/i.test(id);
}

/** Find Asset_Arm_N / Arm_N only under `packRoot` (duplicate ids — never document.getElementById). */
function findArmChildInPack(packRoot, which) {
  if (!packRoot) return null;
  const kids = packRoot.children || [];
  for (let i = 0; i < kids.length; i++) {
    const el = kids[i];
    if (!el || el.nodeType !== 1) continue;
    if (armPoseWhich(layerIdBase(el.getAttribute('id') || '')) === which) return el;
  }
  return findArmRootIn(packRoot, which);
}

function findSizeViewArmIn(armRoot) {
  if (!armRoot) return null;
  const kids = armRoot.children || [];
  for (let i = 0; i < kids.length; i++) {
    const base = layerIdBase(kids[i].getAttribute('id') || '');
    if (/^SizeViewArm$/i.test(base)) return kids[i];
  }
  const nodes = armRoot.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (/^SizeViewArm$/i.test(layerIdBase(nodes[i].getAttribute('id') || ''))) {
      return nodes[i];
    }
  }
  return null;
}

function findPivotArmIn(armRoot) {
  if (!armRoot) return null;
  const nodes = armRoot.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (/^Pivot_Arm$/i.test(layerIdBase(nodes[i].getAttribute('id') || ''))) {
      return nodes[i];
    }
  }
  return null;
}

/**
 * Split Asset_Arm_1|2 out of parent Asset_Arm_* pack (scoped query only).
 * @returns {{ arm1: Element|null, arm2: Element|null }}
 */
function extractArmPairFromPack(parsed, packId) {
  if (!parsed || !packId) return { arm1: null, arm2: null };
  const resolved = resolvePreviewArtGroupId(packId) || packId;
  const src = parsed.getElementById(resolved) || parsed.getElementById(packId);
  if (!src) return { arm1: null, arm2: null };
  const pack = src.cloneNode(true);
  normalizeArmPackClone(pack);
  const arm1 = findArmChildInPack(pack, 1);
  const arm2 = findArmChildInPack(pack, 2);
  if (arm1 && arm1.parentNode) arm1.parentNode.removeChild(arm1);
  if (arm2 && arm2.parentNode) arm2.parentNode.removeChild(arm2);
  if (arm1) arm1.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  if (arm2) arm2.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  return { arm1, arm2 };
}

/** Default arm pack when parts.armArtId is empty. */
const FALLBACK_ARM_PACK_ID = 'Asset_Arm_Default_1';

/** Held item scale at grip (currentSlot). */
const HELD_AT_PIVOT_SCALE = 0.75;

/**
 * Resolve arm pack id — empty → Asset_Arm_Default_1.
 */
function resolveArmPackId(parts, parsed) {
  const raw = parts && parts.armArtId != null ? String(parts.armArtId).trim() : '';
  if (raw) return raw;
  if (
    parsed &&
    (parsed.getElementById(FALLBACK_ARM_PACK_ID) ||
      parsed.getElementById(resolvePreviewArtGroupId(FALLBACK_ARM_PACK_ID)))
  ) {
    return FALLBACK_ARM_PACK_ID;
  }
  return FALLBACK_ARM_PACK_ID;
}

/**
 * Affine of `el` relative to `root` (parent-first chain).
 */
function localMatrixUnderRoot(root, el) {
  if (!el) return identityAffine();
  const chain = [];
  let cur = el;
  while (cur && cur !== root) {
    if (cur.nodeType === 1) chain.push(cur);
    cur = cur.parentNode;
  }
  let M = identityAffine();
  for (let i = chain.length - 1; i >= 0; i--) {
    M = mulAffine(M, parseAffineMatrix(chain[i].getAttribute('transform')));
  }
  return M;
}

/**
 * Marker position in `root` local space.
 * Prefer authored transform translate (detached clones often cannot getBBox).
 */
function markerCenterUnderRoot(root, el) {
  if (!el) return { x: 0, y: 0 };
  const M = localMatrixUnderRoot(root, el);
  let cx = 0;
  let cy = 0;
  try {
    if (el.ownerSVGElement) {
      const bb = el.getBBox();
      if (bb && (bb.width > 0 || bb.height > 0)) {
        cx = bb.x + bb.width * 0.5;
        cy = bb.y + bb.height * 0.5;
      }
    }
  } catch (err) {
    /* detached / empty — use transform origin */
  }
  return {
    x: M.a * cx + M.c * cy + M.e,
    y: M.b * cx + M.d * cy + M.f,
  };
}

function findPivotByBaseIn(root, baseName) {
  if (!root || !baseName) return null;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (pivotIdMatches(nodes[i].getAttribute('id') || '', baseName)) {
      return nodes[i];
    }
  }
  return null;
}

/**
 * SizeView-local point: rootOff (from normalizeCloneToSizeViewOrigin) + child
 * under Template_PlaceHold. Cancels catalog cell (-327,-157.6) so arms sit at
 * the same (0,0) basis as Asset_Body_* / Asset_Eye_*.
 */
function blueprintPointInSizeView(rig, el) {
  if (!el) return { x: 0, y: 0 };
  const rootOff = readTransformTranslate(rig.getAttribute('transform'));
  const child = markerCenterUnderRoot(rig, el);
  return { x: rootOff.x + child.x, y: rootOff.y + child.y };
}

/**
 * Read Template_PlaceHold as Blueprint coords only (never rendered).
 * Always normalize SizeView → (0,0) then use rootOff + childOff.
 */
function readTemplateBlueprint(parsed) {
  if (!parsed) return null;
  const src =
    parsed.getElementById(UNIT_RIG_GROUP_ID) ||
    parsed.getElementById(resolvePreviewArtGroupId(UNIT_RIG_GROUP_ID));
  if (!src) return null;
  const rig = src.cloneNode(true);
  // SizeView at (-327,-157.6) → root translate (+327,+157.6); children stay authored.
  normalizeCloneToSizeViewOrigin(rig);
  const arm1 = findArmRootIn(rig, 1);
  const arm2 = findArmRootIn(rig, 2);
  const sva1 = arm1 && findSizeViewArmIn(arm1);
  const sva2 = arm2 && findSizeViewArmIn(arm2);
  const pivArm =
    (arm1 && findPivotArmIn(arm1)) || findPivotByBaseIn(rig, 'Pivot_Arm');
  const outfitTop = findPivotByBaseIn(rig, 'Pivot_Outfit_Top');
  const outfitBottom = findPivotByBaseIn(rig, 'Pivot_Outfit_Bottom');
  // When SizeViewArm shares the cell with SizeView, net ≈ (0,0); else residual offset.
  const arm1c = sva1
    ? blueprintPointInSizeView(rig, sva1)
    : arm1
      ? blueprintPointInSizeView(rig, arm1)
      : { x: 0, y: 0 };
  const arm2c = sva2
    ? blueprintPointInSizeView(rig, sva2)
    : arm2
      ? blueprintPointInSizeView(rig, arm2)
      : { x: 0, y: 0 };
  const piv = pivArm
    ? blueprintPointInSizeView(rig, pivArm)
    : { x: arm1c.x, y: arm1c.y };
  return {
    arm1: arm1c,
    arm2: arm2c,
    pivotArm: piv,
    /** Pivot_Arm relative to arm1 SizeViewArm center — held grip offset. */
    pivotArmRel: { x: piv.x - arm1c.x, y: piv.y - arm1c.y },
    outfitTop: outfitTop
      ? blueprintPointInSizeView(rig, outfitTop)
      : { x: 0, y: 0 },
    outfitBottom: outfitBottom
      ? blueprintPointInSizeView(rig, outfitBottom)
      : { x: 0, y: 0 },
    idle1: armSocketLocalMatrix(rig, arm1),
    idle2: armSocketLocalMatrix(rig, arm2),
  };
}

/**
 * Align Asset_Arm_N so its SizeViewArm center → (0,0), keep Art_1_Arm scale,
 * then strip SizeViewArm / Pivot_* (never nest under Template Art_1_Arm).
 */
function prepareArmPieceForWrapper(srcArm) {
  if (!srcArm) return null;
  const arm = srcArm;
  arm.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const sva = findSizeViewArmIn(arm);
  let cx = 0;
  let cy = 0;
  if (sva) {
    const c = markerCenterUnderRoot(arm, sva);
    cx = c.x;
    cy = c.y;
  }
  arm.setAttribute('transform', 'matrix(1,0,0,1,' + -cx + ',' + -cy + ')');
  // Keep Art_1_Arm authored scale (~0.37) — do not identity it.
  stripReferenceMarkers(arm);
  return arm;
}

function setArmWrapTransform(wrap, bpCenter, delta) {
  if (!wrap) return;
  const T = translateAffine(bpCenter.x, bpCenter.y);
  const D = delta || identityAffine();
  wrap.setAttribute('transform', affineToAttr(mulAffine(T, D)));
}

/**
 * Build clean ArmWrap_1|2 from Blueprint + Asset_Arm packs.
 * Vest (when wear.vestArt set from active loadout only) shares the same wrap at (0,0)
 * after SizeViewArm normalize — never a sibling vest layer / leftover pack.
 */
function buildBlueprintArmsLayer(parsed, parts, spec, pack, wear, bp) {
  const layer = document.createElementNS(SVG_NS, 'g');
  layer.setAttribute('id', 'Compose_Arms');
  layer.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  if (!bp) return layer;

  const packId = resolveArmPackId(parts, parsed);
  const pair = extractArmPairFromPack(parsed, packId);
  // Active Vest only — extract Arm_1|2 pieces; discard the vest pack shell.
  let vestPair = { arm1: null, arm2: null };
  const vestArt =
    wear && wear.vestArt && String(wear.vestArt).trim()
      ? String(wear.vestArt).trim()
      : '';
  if (vestArt) {
    const vestParsed =
      (pack && getParsedArtForGroup(pack, vestArt)) || parsed;
    vestPair = extractArmPairFromPack(vestParsed, vestArt);
  }

  for (let which = 1; which <= 2; which++) {
    const wrap = document.createElementNS(SVG_NS, 'g');
    wrap.setAttribute('id', 'ArmWrap_' + which);
    const bpCenter = which === 1 ? bp.arm1 : bp.arm2;
    wrap.setAttribute('data-bp-x', String(bpCenter.x));
    wrap.setAttribute('data-bp-y', String(bpCenter.y));
    const idle = which === 1 ? bp.idle1 : bp.idle2;
    const delta =
      spec && spec.hold
        ? armDeltaPoseMatrix(parsed, spec.hold, which, idle)
        : identityAffine();
    setArmWrapTransform(wrap, bpCenter, delta);

    const defArm = prepareArmPieceForWrapper(
      which === 1 ? pair.arm1 : pair.arm2
    );
    if (defArm) wrap.appendChild(defArm);
    // Same ArmWrap as Default — Blueprint (0,0) + Action delta together.
    const vestArm = prepareArmPieceForWrapper(
      which === 1 ? vestPair.arm1 : vestPair.arm2
    );
    if (vestArm) wrap.appendChild(vestArm);

    // Block / Item / Tool / Placeable only — Weapon_* is a template-space layer.
    if (
      which === 1 &&
      spec &&
      spec.group &&
      !isWearArtGroupId(spec.group) &&
      !isWeaponArtGroupId(spec.group)
    ) {
      const gun = pack
        ? cloneWeaponFromPack(pack, spec.group)
        : weaponClone(parsed, spec.group);
      if (gun) {
        const held = document.createElementNS(SVG_NS, 'g');
        held.setAttribute('id', 'Held_At_Pivot');
        const ox = bp.pivotArmRel.x;
        const oy = bp.pivotArmRel.y;
        held.setAttribute(
          'transform',
          'matrix(' +
            HELD_AT_PIVOT_SCALE +
            ',0,0,' +
            HELD_AT_PIVOT_SCALE +
            ',' +
            ox +
            ',' +
            oy +
            ')'
        );
        // Keep SizeView→(0,0) root from cloneArtGroup (do not wipe to identity).
        held.appendChild(gun);
        wrap.appendChild(held);
      }
    }
    layer.appendChild(wrap);
  }
  return layer;
}

/**
 * Build arms layer for custom compose (Blueprint wrappers — no Template DOM).
 */
function buildCustomArmsRoot(parsed, parts) {
  if (!parsed) return null;
  const bp = readTemplateBlueprint(parsed);
  return buildBlueprintArmsLayer(parsed, parts, null, null, null, bp);
}

/**
 * Assemble unit: Template_PlaceHold = Blueprint coords only.
 * Order: bottom → arms (+ active Vest inside ArmWrap) → body → eye → top/helm/shield.
 * wear must come from resolveActiveWearSpec (active === true only).
 * Never push Asset_Arm_Vest_* as its own layer.
 */
function composeOnTemplate(parsed, parts, spec, pack, wear) {
  if (!parsed || !parts) return [];
  const bp = readTemplateBlueprint(parsed);
  const arms = buildBlueprintArmsLayer(parsed, parts, spec, pack, wear, bp);

  const nodes = [];
  const bottomLayers =
    Array.isArray(parts.bottomArtIds) && parts.bottomArtIds.length
      ? parts.bottomArtIds
      : parts.bottomArtId
        ? [parts.bottomArtId]
        : [];
  for (let bi = 0; bi < bottomLayers.length; bi++) {
    const bottom = cloneArtGroup(parsed, bottomLayers[bi]);
    if (bottom) {
      stripReferenceMarkers(bottom);
      nodes.push(bottom);
    }
  }
  if (arms && arms.childNodes.length) nodes.push(arms);
  // Weapon_*: SizeView scale = 1 in Template space (not Held_At_Pivot / 0.75).
  if (spec && spec.group && isWeaponArtGroupId(spec.group) && !isWearArtGroupId(spec.group)) {
    const gun = pack
      ? cloneWeaponFromPack(pack, spec.group)
      : weaponClone(parsed, spec.group);
    if (gun) nodes.push(gun);
  }
  if (parts.bodyArtId) {
    const body = cloneArtGroup(parsed, parts.bodyArtId);
    if (body) {
      stripReferenceMarkers(body);
      nodes.push(body);
    }
  }
  if (parts.eyeArtId) {
    const eye = cloneArtGroup(parsed, parts.eyeArtId);
    if (eye) {
      stripReferenceMarkers(eye);
      nodes.push(eye);
    }
  }
  const topLayers =
    Array.isArray(parts.topArtIds) && parts.topArtIds.length
      ? parts.topArtIds
      : parts.topArtId
        ? [parts.topArtId]
        : [];
  for (let ti = 0; ti < topLayers.length; ti++) {
    const top = cloneArtGroup(parsed, topLayers[ti]);
    if (top) {
      stripReferenceMarkers(top);
      nodes.push(top);
    }
  }
  // Active Helmet / Shield overlays only — Vest is already inside ArmWrap.
  if (wear && wear.topArt && pack) {
    const helm = cloneWearArt(pack, wear.topArt);
    if (helm.node) nodes.push(helm.node);
  }
  if (wear && wear.shieldArt && pack) {
    const shield = cloneWearArt(pack, wear.shieldArt);
    if (shield.node) nodes.push(shield.node);
  }
  return nodes;
}

/**
 * Unit layers via Template_PlaceHold + part recipe (preset or custom).
 * `groupId` kept for callers; parts drive compose when provided or derived.
 * @param {Document} parsed Unit_Catalog doc
 * @param {string} groupId legacy skin id (unused when parts set)
 * @param {{ hold?: string, group?: string }|null} spec
 * @param {object} [pack]
 * @param {{ vestArt?: string, topArt?: string, shieldArt?: string }|null} [wear]
 * @param {{ bodyArtId?: string, armArtId?: string, eyeArtId?: string, topArtId?: string, bottomArtId?: string }|null} [parts]
 */
export function modelHoldNodes(parsed, groupId, spec, pack, wear, parts) {
  let resolved = parts || null;
  if (!resolved && groupId) {
    // Legacy Default_skin_N / custom| key → part recipe.
    resolved = resolvePartsFromSkinGroupId(groupId);
  }
  if (!resolved) {
    resolved = resolveUnitParts({ model: 'model.unit.default_2' });
  }
  return composeOnTemplate(parsed, resolved, spec, pack, wear);
}

/** Extra <defs> when a hold gun lives outside Unit_Template. */
export function extraDefsForWeaponSpec(pack, spec) {
  if (!pack || !spec || !spec.group) return [];
  const defs = defsForArtGroup(pack, spec.group);
  return defs ? [defs] : [];
}

/** Weapon + wear art defs for unit composite bake. */
export function extraDefsForUnitCompose(pack, spec, wear) {
  const list = extraDefsForWeaponSpec(pack, spec).slice();
  if (!pack || !wear) return list;
  const arts = [wear.vestArt, wear.topArt, wear.shieldArt];
  for (let i = 0; i < arts.length; i++) {
    if (!arts[i]) continue;
    const defs = defsForArtGroup(pack, arts[i]);
    if (defs) list.push(defs);
  }
  return list;
}

export function mountPreviewSvg(defs, nodes) {
  const serial = new XMLSerializer();
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  if (defs) svg.appendChild(defs.cloneNode(true));
  const host = document.createElementNS(SVG_NS, 'g');
  let html = '';
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) html += serial.serializeToString(nodes[i]);
  }
  host.innerHTML = html;
  svg.appendChild(host);
  return svg;
}

export function mountModelPreview(parsed, groupId, spec) {
  const nodes = modelHoldNodes(parsed, groupId, spec);
  if (!nodes.length) return null;
  const svg = mountPreviewSvg(parsed.querySelector('defs'), nodes);
  svg.setAttribute('data-skin', groupId);
  svg.setAttribute('data-layers', spec && spec.group ? 'bottom arm weapon body top' : 'bottom arm body top');
  return svg;
}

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
  if (!from || !to) return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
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
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function unionSpace(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const right = Math.max(a.x + a.w, b.x + b.w);
  const bottom = Math.max(a.y + a.h, b.y + b.h);
  return { x, y, w: right - x, h: bottom - y };
}

export function cellSnapSvg(parsed, groupName, fill, drawGun) {
  if (!groupName) return null;
  const gun = cloneArtGroup(parsed, groupName);
  if (!gun) return null;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '8');
  svg.setAttribute('height', '8');
  svg.style.position = 'absolute';
  svg.style.left = '-10000px';
  svg.style.top = '0';
  const defs = parsed.querySelector('defs');
  if (defs) svg.appendChild(defs.cloneNode(true));
  const host = document.createElementNS(SVG_NS, 'g');
  host.appendChild(gun);
  svg.appendChild(host);
  document.body.appendChild(svg);
  let cell = null;
  const nodes = gun.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id') || '';
    if (id.indexOf('SizeView') !== 0) continue;
    cell = unionSpace(cell, boxInSpace(nodes[i], host, svg));
  }
  const gunBox = boxInSpace(gun, host, svg);
  hideMeasures(gun);
  if (!drawGun) gun.remove();
  if (cell) {
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(cell.x));
    rect.setAttribute('y', String(cell.y));
    rect.setAttribute('width', String(cell.w));
    rect.setAttribute('height', String(cell.h));
    rect.setAttribute('fill', fill || '#1c2128');
    rect.setAttribute('stroke', '#2a2010');
    rect.setAttribute('stroke-width', '1');
    host.insertBefore(rect, host.firstChild);
  }
  const frame = unionSpace(cell, drawGun ? gunBox : null) || cell || gunBox;
  const pad = 4;
  if (frame && frame.w > 0 && frame.h > 0) {
    svg.setAttribute('viewBox', (frame.x - pad) + ' ' + (frame.y - pad) + ' ' + (frame.w + pad * 2) + ' ' + (frame.h + pad * 2));
  }
  svg.setAttribute('data-snap', 'kept');
  svg.classList.add('is-snap');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.position = '';
  svg.style.left = '';
  svg.style.top = '';
  svg.remove();
  return svg;
}

export function measureSizeViewBox(parsed, groupId) {
  // v2 = union SizeView / SizeView_1..N (Base 3×3 true footprint).
  const key = `sv2:${groupId}`;
  if (sizeViewBoxCache.has(key)) return sizeViewBoxCache.get(key);
  let vb = '-32 -32 64 64';
  const group = parsed ? cloneArtGroup(parsed, groupId) : null;
  if (group) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('width', '128');
    svg.setAttribute('height', '128');
    svg.style.position = 'fixed';
    svg.style.left = '-10000px';
    svg.style.top = '-10000px';
    svg.style.pointerEvents = 'none';
    const defs = parsed.querySelector('defs');
    if (defs) svg.appendChild(defs.cloneNode(true));
    const host = document.createElementNS(SVG_NS, 'g');
    host.appendChild(group);
    svg.appendChild(host);
    document.body.appendChild(svg);
    const probed = probeSizeViews(group, host, svg);
    svg.remove();
    const cell = probed.union;
    if (cell && cell.w > 0 && cell.h > 0) {
      // Keep fabric aspect (W×H); square pad only when nearly square.
      const cx = cell.x + cell.w / 2;
      const cy = cell.y + cell.h / 2;
      vb = `${cell.x} ${cell.y} ${cell.w} ${cell.h}`;
      if (Math.abs(cell.w - cell.h) < 1) {
        const side = Math.max(cell.w, cell.h);
        vb = `${cx - side / 2} ${cy - side / 2} ${side} ${side}`;
      }
    }
  }
  sizeViewBoxCache.set(key, vb);
  return vb;
}

/**
 * Ensures Unit_Template <defs> are mounted once inside the map SVG.
 */
export function ensureMapArtDefs(mapSvg, parsed) {
  if (!parsed) return null;
  const defs = parsed.querySelector('defs');
  if (!defs) return null;
  const clone = document.importNode(defs, true);
  clone.setAttribute('data-unit-art-defs', '1');
  return clone;
}

const pendingPoolBakes = new Set();

function ensurePackPool(pack) {
  if (!pack) return null;
  let pool = getArtPool(pack);
  if (!pool) {
    pool = new Map();
    pack.artPool = pool;
    artPoolByPack.set(pack, pool);
  }
  return pool;
}

/** Pool / skin key — always Template+parts recipe (preset or custom). */
function unitComposeGroupId(unitRecord) {
  const parts = resolveUnitParts(unitRecord);
  return customUnitSkinKey(parts) || UNIT_RIG_GROUP_ID;
}

/** Lazy-bake unit composite. Default = Preview Pool (Draft). Pass `{ pool:'main' }` for map/Apply. */
export function ensureUnitPoolEntry(pack, doc, unitRecord, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  if (!target || !unitRecord) return null;
  const parts = resolveUnitParts(unitRecord);
  const groupId = unitComposeGroupId(unitRecord);
  const spec = resolveUnitWeaponSpec(doc, unitRecord);
  const wear = resolveActiveWearSpec(doc, unitRecord);
  const key = artPoolKeyUnit(groupId, spec, wear, parts);
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
      const parsed = getParsedUnitArt(pack);
      if (!parsed) return null;
      // Seed part original (weapon group) for Trail clone — same pool target.
      if (spec && spec.group) {
        ensureWeaponPoolEntry(
          pack,
          { artId: spec.group, model: spec.group },
          null,
          opts
        );
      }
      const nodes = modelHoldNodes(parsed, groupId, spec, pack, wear, parts);
      if (!nodes.length) return null;
      // Measure against Template_PlaceHold SizeView (shared rig origin).
      return rasterNodesToEntry(parsed, nodes, UNIT_RIG_GROUP_ID, {
        extraDefs: extraDefsForUnitCompose(pack, spec, wear),
      });
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

/** Lazy-bake weapon-only sprite. Default Preview Pool. */
export function ensureWeaponPoolEntry(pack, weaponRecord, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  if (!target || !weaponRecord) return null;
  const spec = weaponPreviewSpec(weaponRecord);
  if (!spec || !spec.group) return null;
  const key = artPoolKeyWeapon(spec.group);
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
      const resolved = resolvePreviewArtGroupId(spec.group) || spec.group;
      const gunParsed = getParsedArtForGroup(pack, resolved);
      const gun = cloneWeaponFromPack(pack, resolved);
      if (!gun || !gunParsed) return null;
      return rasterNodesToEntry(gunParsed, [gun], resolved);
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

/**
 * Weapons tab preview: unit+gun or gun-only (previewHost: unit | empty).
 */
export function ensureWeaponHeldPoolEntry(pack, weaponRecord, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  if (!target || !weaponRecord) return null;
  const spec = weaponPreviewSpec(weaponRecord);
  if (!spec || !spec.group) return null;
  const host =
    weaponRecord.previewHost === 'empty' || weaponRecord.previewHost === 'EMPTY'
      ? 'empty'
      : 'unit';
  if (host === 'empty') {
    return ensureWeaponPoolEntry(pack, weaponRecord, onReady, opts);
  }
  const parts = resolveUnitParts({ model: 'model.unit.default_1' });
  const groupId = customUnitSkinKey(parts) || UNIT_RIG_GROUP_ID;
  const key = artPoolKeyUnit(groupId, spec, null, parts) + '|host:' + host;
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
      const parsed = getParsedUnitArt(pack);
      if (!parsed) return null;
      // Part original: gun alone for Trail clone.
      ensureWeaponPoolEntry(pack, weaponRecord, null, opts);
      const nodes = modelHoldNodes(parsed, groupId, spec, pack, null, parts);
      if (!nodes.length) return null;
      return rasterNodesToEntry(parsed, nodes, UNIT_RIG_GROUP_ID, {
        extraDefs: extraDefsForWeaponSpec(pack, spec),
      });
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

const MAIN_POOL_OPTS = Object.freeze({ pool: 'main' });

/**
 * Map / tool unit icon — Main Draw Pool only (never Draft preview).
 */
function wrapFacing(node, x, y, width, height, facingRad) {
  if (!node) return null;
  if (facingRad == null || !Number.isFinite(Number(facingRad))) return node;
  const face = Number(facingRad);
  const wrap = document.createElementNS(SVG_NS, 'g');
  const cx = x + width / 2;
  const cy = y + height / 2;
  // Math 0=+X; art authored +Y → visual = facingRad - π/2.
  const deg = ((face - Math.PI / 2) * 180) / Math.PI;
  wrap.setAttribute('transform', 'rotate(' + deg + ' ' + cx + ' ' + cy + ')');
  wrap.appendChild(node);
  return wrap;
}

export function buildUnitMapIcon(parsed, doc, unitRecord, x, y, width, height, pack, onPoolReady, facingRad) {
  const entry = ensureUnitPoolEntry(pack, doc, unitRecord, onPoolReady, MAIN_POOL_OPTS);
  if (!entry) return null;
  return poolSpriteImage(entry, x, y, width, height, facingRad);
}

/**
 * Map / tool structure icon — Main Draw Pool.
 */
export function buildStructureMapIcon(parsed, doc, itemRecord, x, y, width, height, pack, onPoolReady, facingRad) {
  const entry = ensureStructurePoolEntry(pack, doc, itemRecord, onPoolReady, MAIN_POOL_OPTS);
  if (!entry) {
    const wrap = document.createElementNS(SVG_NS, 'g');
    wrap.setAttribute('class', 'map-structure-icon');
    const swatch = cssColor(recordSwatch(itemRecord));
    const pad = 2;
    const bg = document.createElementNS(SVG_NS, 'rect');
    bg.setAttribute('x', String(x + pad));
    bg.setAttribute('y', String(y + pad));
    bg.setAttribute('width', String(Math.max(8, width - pad * 2)));
    bg.setAttribute('height', String(Math.max(8, height - pad * 2)));
    bg.setAttribute('rx', '0');
    bg.setAttribute('fill', swatch);
    bg.setAttribute('stroke', '#2a2010');
    bg.setAttribute('stroke-width', '2');
    wrap.appendChild(bg);
    return wrapFacing(wrap, x, y, width, height, facingRad);
  }
  return poolSpriteImage(entry, x, y, width, height, facingRad);
}

/**
 * Map / tool vehicle icon — Main Draw Pool.
 */
export function buildVehicleMapIcon(parsed, doc, itemRecord, x, y, width, height, pack, onPoolReady, facingRad) {
  const entry = ensureVehiclePoolEntry(pack, itemRecord, doc, onPoolReady, MAIN_POOL_OPTS);
  if (!entry) return null;
  return poolSpriteImage(entry, x, y, width, height, facingRad);
}

function tagPoolEntry(entry, meta) {
  if (!entry || !meta) return entry;
  if (meta.footW != null) entry.footW = meta.footW;
  if (meta.footH != null) entry.footH = meta.footH;
  if (meta.pivots) entry.pivots = meta.pivots;
  if (meta.sizeSide != null) entry.sizeSide = meta.sizeSide;
  if (meta.kind) entry.kind = meta.kind;
  if (meta.lightEntry) entry.lightEntry = meta.lightEntry;
  if (meta.barrelEntry) entry.barrelEntry = meta.barrelEntry;
  ensureEntryImage(entry);
  return entry;
}

/** @type {Map<string, Array<() => void>>} */
const pendingPoolWaiters = new Map();

/**
 * @param {Map} pool
 * @param {string} key
 * @param {Function|null} onReady
 * @param {() => Promise<object|null>} bakeFn
 * @param {{ promoteGameplay?: boolean, pendTag?: string }} [bakeOpts]
 */
function schedulePoolBake(pool, key, onReady, bakeFn, bakeOpts) {
  // Cache hit: return entry only. Do NOT call onReady — callers that pass
  // refresh→renderTemplateThumb→ensure would recurse forever (stack overflow).
  if (pool.has(key)) return pool.get(key);
  const pend = ((bakeOpts && bakeOpts.pendTag) || '') + key;
  const promoteGameplay = !!(bakeOpts && bakeOpts.promoteGameplay);
  if (pendingPoolBakes.has(pend)) {
    if (onReady) {
      const list = pendingPoolWaiters.get(pend) || [];
      list.push(onReady);
      pendingPoolWaiters.set(pend, list);
    }
    return null;
  }
  pendingPoolBakes.add(pend);
  (async () => {
    let entry = null;
    try {
      entry = await bakeFn();
      if (entry) {
        pool.set(key, entry);
        // Main Draw only — Draft Preview must not touch gameplay.
        if (promoteGameplay) {
          const game = getGameplayArtPool();
          if (game) game.set(key, entry);
          else mergeIntoGameplayArtPool(new Map([[key, entry]]));
        }
      }
    } finally {
      pendingPoolBakes.delete(pend);
      const waiters = pendingPoolWaiters.get(pend) || [];
      pendingPoolWaiters.delete(pend);
      // Skip onReady when bake produced nothing — avoids refreshPanel→ensure storms.
      if (entry) {
        if (onReady) onReady(entry);
        for (let i = 0; i < waiters.length; i++) waiters[i](entry);
      }
    }
  })();
  return null;
}

/** Single closed art group → pixel (Block / Shield / Vest piece alone). */
/**
 * Icon_Catalog groups carry an Icon_Red_* red frame: the authored 1:1
 * window the art must stay inside. Normalize the clone so the plate center
 * lands on origin and clip to the plate rect. The plate is real art
 * (filled background behind the weapon) and stays painted.
 * NOTE: plate.getBBox() excludes the plate's own transform, so the plate
 * rect must go through getCTM (plate → viewport → clone-parent space) —
 * reading raw bbox/translate put the clip in the wrong square and the
 * preview came out blank.
 */
function normalizeIconClone(clone) {
  if (!clone) return clone;
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  const nodes = clone.querySelectorAll('[id]');
  let plate = null;
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (/^Icon_Red/i.test(id)) {
      plate = nodes[i];
      break;
    }
  }
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '64');
  svg.setAttribute('height', '64');
  svg.style.cssText =
    'position:fixed;left:-10000px;top:-10000px;opacity:0;pointer-events:none;overflow:hidden;';
  document.body.appendChild(svg);
  svg.appendChild(clone);
  let cx = 0;
  let cy = 0;
  let side = 64;
  let clipped = false;
  try {
    if (plate) {
      const bb = plate.getBBox();
      const toViewport = plate.getCTM();
      const fromViewport = clone.getCTM().inverse();
      const corners = [
        [bb.x, bb.y],
        [bb.x + bb.width, bb.y],
        [bb.x, bb.y + bb.height],
        [bb.x + bb.width, bb.y + bb.height],
      ].map(([x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(toViewport).matrixTransform(fromViewport);
        return [p.x, p.y];
      });
      const xs = corners.map((c) => c[0]);
      const ys = corners.map((c) => c[1]);
      const minX = Math.min.apply(null, xs);
      const minY = Math.min.apply(null, ys);
      const pw = Math.max.apply(null, xs) - minX;
      const ph = Math.max.apply(null, ys) - minY;
      cx = minX + pw * 0.5;
      cy = minY + ph * 0.5;
      side = Math.max(pw, ph, 1);
      // Clip in clone-LOCAL space (before the recentering transform below):
      // userSpaceOnUse clip-path coordinates are taken in the element's own
      // user space, i.e. the space its children are expressed in.
      const clipId = 'iconClip_' + Math.random().toString(36).slice(2, 10);
      const defs = document.createElementNS(SVG_NS, 'defs');
      const clip = document.createElementNS(SVG_NS, 'clipPath');
      clip.setAttribute('id', clipId);
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(minX));
      rect.setAttribute('y', String(minY));
      rect.setAttribute('width', String(side));
      rect.setAttribute('height', String(side));
      clip.appendChild(rect);
      defs.appendChild(clip);
      clone.insertBefore(defs, clone.firstChild);
      clone.setAttribute('clip-path', 'url(#' + clipId + ')');
      clipped = true;
      // Icon_Red_* is real art (filled plate behind the weapon) — keep it
      // painting under Art_*; the clip above bounds overflow to the plate.
    } else {
      const bb = clone.getBBox();
      if (bb && (bb.width > 0 || bb.height > 0)) {
        cx = bb.x + bb.width * 0.5;
        cy = bb.y + bb.height * 0.5;
        side = Math.max(bb.width, bb.height, 1);
      }
    }
  } catch (_) {
    if (plate) {
      const off = readTransformTranslate(plate.getAttribute('transform'));
      cx = off.x;
      cy = off.y;
    }
  }
  clone.setAttribute('transform', 'matrix(1,0,0,1,' + -cx + ',' + -cy + ')');
  // Stash metrics for measureMountedArt / raster when SizeView is absent.
  clone.setAttribute('data-icon-cx', '0');
  clone.setAttribute('data-icon-cy', '0');
  clone.setAttribute('data-icon-side', String(side));
  clone.setAttribute('data-icon-clipped', clipped ? '1' : '0');
  if (svg.contains(clone)) svg.removeChild(clone);
  svg.remove();
  return clone;
}

export function ensureArtGroupPoolEntry(pack, artId, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  const groupId = resolvePreviewArtGroupId(artId) || artId;
  if (!target || !groupId) return null;
  const key = artPoolKeyArtGroup(groupId);
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
      const parsed = getParsedArtForGroup(pack, groupId);
      let clone = cloneArtGroup(parsed, groupId);
      if (!clone || !parsed) return null;
      if (/^Icon_/i.test(groupId)) normalizeIconClone(clone);
      if (isArmPackArtId(groupId)) normalizeArmPackClone(clone);
      hideMeasures(clone);
      return rasterNodesToEntry(parsed, [clone], groupId);
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

/**
 * Block / Turret: Layer1 BlockArt (+ optional Layer2 weapon snapped to Pivot_turrent).
 * Gun keeps authored SizeView scale; one shared weaponId clones to every pivot.
 * Frame expands to footprint W×H SizeViews so Base 3×3 is not a 1-cell box.
 */
export function ensureStructurePoolEntry(pack, doc, itemRecord, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  // Never sync-call onReady on early exit — refreshPanel/paint would recurse.
  if (!target || !itemRecord) return null;
  const pool = target.pool;
  const bakeOpts = { promoteGameplay: target.promoteGameplay, pendTag: target.tag };
  const artId = resolveBlockArtId(itemRecord);
  const weapon =
    itemRecord.weaponId ? weaponRecordOf(doc, itemRecord.weaponId) : null;
  const gunGroup = weapon ? resolveMountGunGroup(weapon) : '';
  const fp = itemFootprint(itemRecord);
  const cells = structureArtCells(pack, itemRecord);
  const swatchKey = artId || recordSwatch(itemRecord);
  // Gameplay prefers hull-only + live guns (SizeView origin). Settings keeps with-gun.
  // Pool keys use canonical art cells (same values tagged as footW/footH) —
  // record footprint never enters the key when the art measures.
  const bodyKey = artPoolKeyStructure(swatchKey, '', cells.w, cells.h);
  const key = artPoolKeyStructure(swatchKey, gunGroup, cells.w, cells.h);

  async function bakeStructure(includeGuns) {

    const nodes = [];

    const defsList = [];

    let measureParsed = null;

    let sizeViewId = '';

    let pivots = [];

    let sizeSide = 64;

    let artCells = null;

    let lightLayers = [];

    let gimmickSidecars = { lights: [], barrels: [] };

    if (artId) {

      const resolved = resolvePreviewArtGroupId(artId) || artId;

      const blockParsed = getParsedArtForGroup(pack, resolved);

      const block = cloneArtGroup(blockParsed, resolved);

      if (block && blockParsed) {

        pivots = pivotMountLocals(block);

        if (!pivots.length) pivots = pivotLocalOffsets(block, 'Pivot_turrent');

        if (!pivots.length) pivots = pivotLocalOffsets(block, 'Pivot_Turret');

        const sv = measureSizeViewBox(blockParsed, resolved);

        // Authored cells from the SizeView union, clamped to whole 64px cells
        // (measured 127.5/128.1 -> 2). Art is drawn at exactly this many cells —
        // record footprint never stretches it (forced by art, uniform scale 1).
        artCells = artCellsFromMeasureBox(sv);
        if (artCells) sizeSide = 64;

        gimmickSidecars = detachGimmickSidecars(block);

        const svCount = countSizeViewMarkers(block);
        hideMeasures(block);

        // Art keeps its authored SizeView size verbatim (uniform, no per-axis
        // stretch to record footprint) — pivots stay in authored units.
        nodes.push(block);

        defsList.push(blockParsed.querySelector('defs'));

        measureParsed = blockParsed;

        sizeViewId = resolved;

      }

    }

    if (includeGuns && gunGroup) {

      const gunDefs = defsForArtGroup(pack, gunGroup);

      const spots = pivots.length ? pivots : [{ x: 0, y: 0 }];

      for (let p = 0; p < spots.length; p++) {

        const gun = cloneWeaponFromPack(pack, gunGroup);

        if (!gun) break;

        // Detach barrel gimmick from a raw clone → recoil sidecar (missing = skip).
        const rawGun = weaponCloneWithSizeView(
          getParsedArtForGroup(pack, gunGroup),
          gunGroup
        );
        if (rawGun) {
          const gunSide = detachGimmickSidecars(rawGun);
          const barrelsHere = gunSide.barrels.map((b) => wrapTransformed([b], 1, spots[p].x, spots[p].y));
          for (let bi = 0; bi < barrelsHere.length; bi++) gimmickSidecars.barrels.push(barrelsHere[bi]);
        }

        // scale 1 = authored SizeView; same weaponId at every Pivot_turrent.

        nodes.push(wrapTransformed([gun], 1, spots[p].x, spots[p].y));

      }

      if (gunDefs) defsList.push(gunDefs);

      if (!measureParsed) {

        measureParsed = getParsedArtForGroup(pack, gunGroup);

        sizeViewId = resolvePreviewArtGroupId(gunGroup) || gunGroup;

      }

    }

    // Light gimmicks bake as separate Hard Light sidecars — NOT in main nodes.

    let entry = null;

    if (!nodes.length) {

      // No artId → color foot only (data-driven; no invented Block_*).

      const host = document.createElementNS(SVG_NS, 'g');

      const bg = document.createElementNS(SVG_NS, 'rect');

      bg.setAttribute('x', '0');

      bg.setAttribute('y', '0');

      bg.setAttribute('width', String(64 * cells.w));

      bg.setAttribute('height', String(64 * cells.h));

      bg.setAttribute('fill', cssColor(recordSwatch(itemRecord)));

      host.appendChild(bg);

      const unitParsed = getParsedUnitArt(pack);

      if (!unitParsed) return null;

      entry = await rasterNodesToEntry(unitParsed, [host], '', { footprint: fp });

    } else {

      entry = await rasterNodesToEntry(measureParsed, nodes, sizeViewId, {

        extraDefs: defsList.filter((d) => d && d !== measureParsed.querySelector('defs')),

        footprint: fp,

      });

    }

    let sidecarLight = null;
    let sidecarBarrel = null;
    if (entry && (gimmickSidecars.lights.length || gimmickSidecars.barrels.length)) {
      const side = await buildGimmickSidecars(measureParsed, gimmickSidecars, sizeViewId, {
        extraDefs: defsList.filter((d) => d && d !== measureParsed.querySelector('defs')),
        footprint: fp,
        metricsOverride: {
          frameSide: entry.frameSide,
          cellSide: entry.cellSide,
          cx: entry.cx,
          cy: entry.cy,
        },
      });
      sidecarLight = side.light;
      sidecarBarrel = side.barrel;
    }

    return tagPoolEntry(entry, {

      footW: cells.w,

      footH: cells.h,

      pivots: pivots.slice(),

      sizeSide: sizeSide,

      kind: 'structure',

      bakedGuns: !!includeGuns && !!gunGroup,

      lightEntry: sidecarLight,

      barrelEntry: sidecarBarrel,

    });

  }

// Always ensure hull-only sprite for live Pivot_turrent layering.
  if (gunGroup && bodyKey !== key) {
    schedulePoolBake(pool, bodyKey, null, () => bakeStructure(false), bakeOpts);
  }

  return schedulePoolBake(pool, key, onReady, () => bakeStructure(!!gunGroup), bakeOpts);
}

/** Find first Asset_Unit_Arm_N / Asset_Arm_N / Arm_N under a root. */
function findArmRootIn(root, which) {
  if (!root) return null;
  const nodes = root.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    if (armPoseWhich(layerIdBase(nodes[i].getAttribute('id') || '')) === which) {
      return nodes[i];
    }
  }
  return null;
}

/**
 * Helmet / Shield overlay only — Vest must never become a sibling layer
 * (vest arms live only inside ArmWrap via buildBlueprintArmsLayer).
 */
function cloneWearArt(pack, artId) {
  if (!pack || !artId) return { node: null, defs: null };
  if (/^Asset_Arm_Vest/i.test(String(artId))) {
    return { node: null, defs: null };
  }
  const wearParsed = getParsedArtForGroup(pack, artId);
  const node = cloneArtGroup(wearParsed, artId);
  if (node) stripReferenceMarkers(node);
  return {
    node,
    defs: wearParsed ? wearParsed.querySelector('defs') : null,
  };
}

/**
 * Wear item preview: Vest → ArmWrap only (same Blueprint as Arm).
 * Top / Shield → unit + overlay layer (never vest pack as leftover node).
 */
export function composeWearHoldNodes(pack, itemRecord) {
  const artId = resolvePreviewArtGroupId(itemRecord.artId) || itemRecord.artId || '';
  if (!artId) return null;
  const parts = resolveUnitParts({ model: 'model.unit.default_1' });
  const skinId = customUnitSkinKey(parts) || UNIT_RIG_GROUP_ID;
  const unitParsed = getParsedUnitArt(pack);
  if (!unitParsed) return null;
  const wearParsed = getParsedArtForGroup(pack, artId);
  const defsList = [];
  if (wearParsed) defsList.push(wearParsed.querySelector('defs'));

  // Vest: only Asset_Arm_1|2 inside ArmWrap — discard original vest pack offset.
  if (/^Asset_Arm_Vest/i.test(artId)) {
    const nodes = composeOnTemplate(unitParsed, parts, null, pack, {
      vestArt: artId,
    });
    return { nodes, defsList, skinId, unitParsed };
  }

  const nodes = composeOnTemplate(unitParsed, parts, null, pack, null);
  if (/^Asset_Top_/i.test(artId) || /shiled|shield/i.test(artId)) {
    const wear = cloneArtGroup(wearParsed, artId);
    if (wear) {
      hideMeasures(wear);
      stripReferenceMarkers(wear);
      nodes.push(wear);
    }
  }
  return { nodes, defsList, skinId, unitParsed };
}

/**
 * Item wear: Layer1 Unit skin + Layer2 vest/helmet/shield art.
 */
export function ensureWearPoolEntry(pack, itemRecord, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  if (!target || !itemRecord) return null;
  const artId = resolvePreviewArtGroupId(itemRecord.artId) || itemRecord.artId || '';
  if (!artId) return null;
  const parts = resolveUnitParts({ model: 'model.unit.default_1' });
  const skinId = customUnitSkinKey(parts) || UNIT_RIG_GROUP_ID;
  const key = artPoolKeyWear(skinId, artId);
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
      const composed = composeWearHoldNodes(pack, itemRecord);
      if (!composed || !composed.nodes.length) return null;
      return rasterNodesToEntry(composed.unitParsed, composed.nodes, UNIT_RIG_GROUP_ID, {
        extraDefs: composed.defsList,
      });
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

/**
 * Resolve unit sheet like applyEditorMap.findDocUnitRow (case / id fallbacks).
 */
function findDocUnitRecord(doc, unitId) {
  if (!unitId || !doc || !doc.units) return null;
  const raw = String(unitId).trim();
  if (!raw) return null;
  if (doc.units[raw]) return doc.units[raw];
  const upper = raw.toUpperCase();
  if (doc.units[upper]) return doc.units[upper];
  const snake = raw.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
  if (snake !== upper && doc.units[snake]) return doc.units[snake];
  const keys = Object.keys(doc.units);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const row = doc.units[key];
    if (!row) continue;
    const keyUpper = String(key).toUpperCase();
    if (keyUpper === upper || keyUpper === snake) return row;
    const rid = row.id != null ? String(row.id) : '';
    if (rid === raw || rid.toUpperCase() === upper || rid.toUpperCase() === snake) {
      return row;
    }
  }
  return null;
}

/**
 * Build vehicle layer nodes for Settings bake.
 * Pivot_Unit = driver seat only · Pivot_turrent = guns only (never invent gun at 0,0 seat).
 * Draw stack: hull → driver → turrets.
 */
export function composeVehicleLayerNodes(pack, record, doc) {
  const artId = record && typeof record.artId === 'string' ? record.artId.trim() : '';
  if (!artId) return null;
  const drivenId =
    record && typeof record.startUnitDriven === 'string'
      ? record.startUnitDriven.trim()
      : '';
  const hullId = vehicleStateArtGroupId(artId, 'Driven');
  const vehicleParsed = getParsedArtForGroup(pack, hullId);
  if (!vehicleParsed) return null;
  const hull = cloneArtGroup(vehicleParsed, hullId);
  if (!hull) return null;

  // Seat vs turret pivots are independent channels — do not share fallbacks.
  // Pivot_UnitDrive first; Pivot_Unit only if UnitDrive missing. Never invent {0,0}.
  const seat = vehicleDriverSeatLocal(hull);
  let turrets = pivotMountLocals(hull);
  if (!turrets.length) turrets = pivotLocalOffsets(hull, 'Pivot_turrent');
  if (!turrets.length) turrets = pivotLocalOffsets(hull, 'Pivot_Turret');
  // No authored turret pivot → no gun layer (never drop a gun on the seat origin).
  const gimmickSidecars = detachGimmickSidecars(hull);
  const fp = itemFootprint(record);
  const svCount = countSizeViewMarkers(hull);
  hideMeasures(hull);

  // Hull keeps authored SizeView verbatim — record footprint never stretches
  // it per-axis (same forced-by-art contract as Block bake).
  const layers = [hull];
  const defsList = [vehicleParsed.querySelector('defs')];

  let skinId = '-';
  let wearKey = '-';
  const unitRecord = drivenId ? findDocUnitRecord(doc, drivenId) : null;
  if (unitRecord && seat) {
    const parts = resolveUnitParts(unitRecord);
    skinId = unitComposeGroupId(unitRecord);
    const wear = resolveActiveWearSpec(doc, unitRecord);
    wearKey =
      (wear.vestArt || '-') +
      '/' +
      (wear.topArt || '-') +
      '/' +
      (wear.shieldArt || '-') +
      '/' +
      (parts.bodyArtId || '') +
      '/' +
      (parts.armArtId || '') +
      '/' +
      (parts.eyeArtId || '');
    const unitParsed = getParsedUnitArt(pack);
    if (unitParsed) {
      const unitNodes = modelHoldNodes(unitParsed, skinId, null, pack, wear, parts);
      if (unitNodes.length) {
        // Driver only at Pivot_UnitDrive (fallback Pivot_Unit).
        layers.push(wrapTransformed(unitNodes, 1, seat.x, seat.y));
        defsList.push(unitParsed.querySelector('defs'));
        const wearDefs = extraDefsForUnitCompose(pack, null, wear);
        for (let d = 0; d < wearDefs.length; d++) {
          if (wearDefs[d]) defsList.push(wearDefs[d]);
        }
      }
    }
  }

  // Per-pivot weaponMounts[i]; legacy single weaponId seeds mount 0.
  const mounts = Array.isArray(record.weaponMounts) ? record.weaponMounts : [];
  const gunGroups = [];
  if (turrets.length) {
    for (let t = 0; t < turrets.length; t++) {
      const mount = mounts[t];
      const wid =
        (mount && mount.weaponId) ||
        (t === 0 && record.weaponId ? record.weaponId : '') ||
        '';
      if (!wid) {
        gunGroups.push('');
        continue;
      }
      const weapon = weaponRecordOf(doc, wid);
      const gunGroup = weapon ? resolveMountGunGroup(weapon) : '';
      gunGroups.push(gunGroup || '');
      if (!gunGroup) continue;
      const gun = cloneWeaponFromPack(pack, gunGroup);
      if (!gun) continue;
      const rawGun = weaponCloneWithSizeView(getParsedArtForGroup(pack, gunGroup), gunGroup);
      if (rawGun) {
        const gunSide = detachGimmickSidecars(rawGun);
        for (let bi = 0; bi < gunSide.barrels.length; bi++) {
          gimmickSidecars.barrels.push(wrapTransformed([gunSide.barrels[bi]], 1, turrets[t].x, turrets[t].y));
        }
      }
      layers.push(wrapTransformed([gun], 1, turrets[t].x, turrets[t].y));
      const gunDefs = defsForArtGroup(pack, gunGroup);
      if (gunDefs) defsList.push(gunDefs);
    }
  }
  const gunGroup = gunGroups.filter(Boolean).join('|') || '';

  // Hull light + gun barrels bake as sidecars (Hard Light / recoil), not in main.

  return {
    artId,
    hullId,
    skinId,
    wearKey,
    gunGroup,
    gimmickSidecars,
    layers,
    defsList,
    vehicleParsed,
    seatPivot: seat ? { x: seat.x, y: seat.y } : null,
    turretPivots: turrets.slice(),
  };
}

/**
 * Vehicle: hull + unit + weapon → one pixel sprite (fixes live-SVG scale blowup).
 */
export function ensureVehiclePoolEntry(pack, record, doc, onReady, opts) {
  const target = resolvePoolTarget(pack, opts);
  if (!target || !record) return null;
  const composed = composeVehicleLayerNodes(pack, record, doc);
  if (!composed) {
    const artId = record.artId || record.id || '';
    const want = vehicleStateArtGroupId(artId, 'Driven');
    console.warn(
      '[artPool] vehicle compose failed — missing SVG group',
      want,
      '(artId=' + artId + ')'
    );
    if (pack) {
      if (!Array.isArray(pack.artPoolWarnings)) pack.artPoolWarnings = [];
      pack.artPoolWarnings.push(
        'Vehicle art missing: asked ' + want + ' for artId=' + artId
      );
    }
    // No sync onReady — missing art must not refreshPanel/paint forever.
    return null;
  }
  const key = artPoolKeyVehicle(
    composed.artId,
    composed.skinId + '|' + (composed.wearKey || '-'),
    composed.gunGroup
  );
  return schedulePoolBake(
    target.pool,
    key,
    onReady,
    async () => {
    const again = composeVehicleLayerNodes(pack, record, doc);
    if (!again || !again.layers.length) return null;
    const fp = itemFootprint(record);
    const entry = await rasterNodesToEntry(again.vehicleParsed, again.layers, again.hullId, {
      extraDefs: again.defsList.filter(
        (d) => d && d !== again.vehicleParsed.querySelector('defs')
      ),
      footprint: fp,
    });
    let sideLight = null;
    let sideBarrel = null;
    const vSide = again.gimmickSidecars || { lights: [], barrels: [] };
    if (entry && (vSide.lights.length || vSide.barrels.length)) {
      const side = await buildGimmickSidecars(again.vehicleParsed, vSide, again.hullId, {
        extraDefs: again.defsList.filter(
          (d) => d && d !== again.vehicleParsed.querySelector('defs')
        ),
        footprint: fp,
        metricsOverride: {
          frameSide: entry.frameSide,
          cellSide: entry.cellSide,
          cx: entry.cx,
          cy: entry.cy,
        },
      });
      sideLight = side.light;
      sideBarrel = side.barrel;
    }
    return tagPoolEntry(entry, {
      footW: artCellsFromMeasureBox(measureSizeViewBox(vehicleParsed, hullId))?.w ?? fp.w,
      footH: artCellsFromMeasureBox(measureSizeViewBox(vehicleParsed, hullId))?.h ?? fp.h,
      pivots: again.turretPivots || [],
      kind: 'vehicle',
      lightEntry: sideLight,
      barrelEntry: sideBarrel,
    });
    },
    { promoteGameplay: target.promoteGameplay, pendTag: target.tag }
  );
}

/**
 * One compose for Map / Trail / Settings: Layer1 SizeView footprint + Layer2 gun.
 * Measures sync (offscreen). Gun keeps authored scale; overflow expands the frame.
 * @returns {{ host: SVGGElement, cell: {x:number,y:number,w:number,h:number}, content: {x:number,y:number,w:number,h:number}|null, defs: Element|null } | null}
 */
export function composeStructureLayers(parsed, doc, itemRecord, pack) {

  const swatch = cssColor(recordSwatch(itemRecord));

  const fp = structureArtCells(pack, itemRecord);

  const artId = resolveBlockArtId(itemRecord);

  const weapon =

    itemRecord && itemRecord.weaponId ? weaponRecordOf(doc, itemRecord.weaponId) : null;

  const gunGroup = weapon ? resolveMountGunGroup(weapon) : '';



  const host = document.createElementNS(SVG_NS, 'g');

  host.setAttribute('class', 'structure-layers');



  const bg = document.createElementNS(SVG_NS, 'rect');

  bg.setAttribute('class', 'structure-foot');

  bg.setAttribute('x', '0');

  bg.setAttribute('y', '0');

  // Canonical art cells (repositioned to the probed cell box below) —
  // never record footprint.
  bg.setAttribute('width', String(64 * fp.w));

  bg.setAttribute('height', String(64 * fp.h));

  bg.setAttribute('rx', '0');

  bg.setAttribute('fill', swatch);

  bg.setAttribute('stroke', '#2a2010');

  bg.setAttribute('stroke-width', '2');

  host.appendChild(bg);



  let defs = null;

  let measureDoc = parsed || null;

  let pivots = [];

  let lightLayers = [];



  if (artId && pack) {

    const resolved = resolvePreviewArtGroupId(artId) || artId;

    const blockParsed = getParsedArtForGroup(pack, resolved);

    const block = cloneArtGroup(blockParsed, resolved);

    if (block && blockParsed) {

      pivots = pivotMountLocals(block);

      if (!pivots.length) pivots = pivotLocalOffsets(block, 'Pivot_turrent');

      if (!pivots.length) pivots = pivotLocalOffsets(block, 'Pivot_Turret');

      lightLayers = extractLightOverlay(block);

      const svCount = countSizeViewMarkers(block);
      hideMeasures(block);

      // Authored SizeView verbatim — no per-axis stretch to record footprint.
      host.appendChild(block);

      const srcDefs = blockParsed.querySelector('defs');

      if (srcDefs) defs = srcDefs.cloneNode(true);

      measureDoc = blockParsed;

    }

  }



  if (gunGroup && pack) {

    const spots = pivots.length ? pivots : [{ x: 0, y: 0 }];

    for (let p = 0; p < spots.length; p++) {

      const gun = cloneWeaponFromPack(pack, gunGroup);

      if (!gun) break;

      gun.setAttribute('class', 'structure-gun');

      host.appendChild(wrapTransformed([gun], 1, spots[p].x, spots[p].y));

    }

    const gunDefs = defsForArtGroup(pack, gunGroup);

    if (gunDefs) {

      if (!defs) defs = gunDefs.cloneNode(true);

      else {

        const kids = gunDefs.childNodes;

        for (let k = 0; k < kids.length; k++) defs.appendChild(kids[k].cloneNode(true));

      }

    }

  } else if (gunGroup && measureDoc) {

    const gun = weaponCloneWithSizeView(measureDoc, gunGroup);

    if (gun) {

      gun.setAttribute('class', 'structure-gun');

      host.appendChild(gun);

    }

  }



  for (let i = 0; i < lightLayers.length; i++) {

    host.appendChild(lightLayers[i]);

  }



  const metrics = measureStructureHost(measureDoc, host, defs);

  let cell = metrics.cell || { x: 0, y: 0, w: 64, h: 64 };

  // Multi SizeView_1..N (Base 3×3) = authored true size; don't multiply footprint again.

  if (cell && cell.w > 0 && cell.h > 0) {
    // Snap the measured union to canonical whole cells (63.5/127.5/128.1 -> cells×64).
    const cells = clampCellsFromSize(cell.w, cell.h);
    const cxCell = cell.x + cell.w * 0.5;
    const cyCell = cell.y + cell.h * 0.5;
    cell = { x: cxCell - (cells.w * 64) / 2, y: cyCell - (cells.h * 64) / 2, w: cells.w * 64, h: cells.h * 64 };
  }

  bg.setAttribute('x', String(cell.x));

  bg.setAttribute('y', String(cell.y));

  bg.setAttribute('width', String(cell.w));

  bg.setAttribute('height', String(cell.h));

  hideMeasures(host);



  const content = metrics.content || cell;

  return { host, cell, content, defs };

}




function measureStructureHost(artDoc, host, defsClone) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '256');
  svg.setAttribute('height', '256');
  svg.style.position = 'fixed';
  svg.style.left = '-10000px';
  svg.style.top = '-10000px';
  svg.style.pointerEvents = 'none';
  if (defsClone) svg.appendChild(defsClone.cloneNode(true));
  else if (artDoc) {
    const defs = artDoc.querySelector('defs');
    if (defs) svg.appendChild(defs.cloneNode(true));
  }
  svg.appendChild(host);
  document.body.appendChild(svg);

  const probed = probeSizeViews(host, host, svg);
  // Probe content while SizeView still visible so bbox is stable; caller hides after.
  let content = null;
  try {
    content = boxInSpace(host, host, svg);
  } catch (_) {
    content = null;
  }
  svg.remove();
  // host was moved into temp svg — re-attach responsibility is caller's (still referenced).
  return { cell: probed.union, content, sizeCount: probed.count, oneSide: probed.oneSide };
}

/**
 * Inspector structure preview — same compose as map icons.
 */
export function mountStructurePreviewSvg(pack, doc, itemRecord) {

  const artDoc = pack ? getParsedUnitArt(pack) : null;

  const composed = composeStructureLayers(artDoc, doc, itemRecord, pack);

  const svg = document.createElementNS(SVG_NS, 'svg');

  svg.setAttribute('width', '100%');

  svg.setAttribute('height', '100%');

  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  svg.setAttribute('overflow', 'visible');

  svg.setAttribute('shape-rendering', 'crispEdges');

  svg.classList.add('editor-preview-structure');



  if (!composed) {

    svg.setAttribute('viewBox', '0 0 64 64');

    return svg;

  }

  if (composed.defs) svg.appendChild(composed.defs);

  svg.appendChild(composed.host);



  // Frame = union of SizeView foot + gun overflow (Unit-style expand, no gun rescale).

  const cell = composed.cell;

  const content = composed.content;

  let frame = cell;

  if (content && content.w > 0 && content.h > 0) {

    frame = unionSpace(cell, content) || cell;

  }

  // After hideMeasures, re-measure content once attached for accurate gun overflow.

  const pad = 4;

  svg.setAttribute(

    'viewBox',

    frame.x - pad + ' ' + (frame.y - pad) + ' ' + (frame.w + pad * 2) + ' ' + (frame.h + pad * 2)

  );

  requestAnimationFrame(() => {

    if (!svg.isConnected) return;

    let box = null;

    try {

      box = composed.host.getBBox();

    } catch (_) {

      box = null;

    }

    if (box && box.width > 0 && box.height > 0) {

      svg.setAttribute(

        'viewBox',

        box.x - pad + ' ' + (box.y - pad) + ' ' + (box.width + pad * 2) + ' ' + (box.height + pad * 2)

      );

    }

  });

  return svg;

}



/**

 * Bottom-tray tool thumb — pixel pool only (same entry as Settings).

 */


/** Fit catalog thumbnail SVG viewBox to visible content (+paddingFrac). Map canvas SizeView untouched. */
function fitThumbViewBox(svg, paddingFrac) {
  if (!svg || !svg.isConnected) return;
  let box = null;
  try {
    box = svg.getBBox();
  } catch (_) {
    box = null;
  }
  if (!box || !(box.width > 0) || !(box.height > 0)) return;
  const pad = Math.max(box.width, box.height) * (paddingFrac != null ? paddingFrac : 0.12);
  svg.setAttribute(
    'viewBox',
    box.x - pad + ' ' + (box.y - pad) + ' ' + (box.width + pad * 2) + ' ' + (box.height + pad * 2)
  );
}

export function renderTemplateThumb(container, doc, pack, kind, templateId, onPoolReady) {
  if (!container) return;
  container.replaceChildren();
  if (!doc || !templateId) return;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('overflow', 'hidden');
  svg.setAttribute('shape-rendering', 'crispEdges');
  const refresh = () => {
    if (onPoolReady) {
      onPoolReady();
      return;
    }
    // Defer self-repaint so a sync onReady path cannot stack-overflow.
    void Promise.resolve().then(() => {
      renderTemplateThumb(container, doc, pack, kind, templateId);
    });
  };
  const itemDef = doc.items && doc.items[templateId];
  const vehicleAsUnit =
    kind === 'unit' &&
    itemDef &&
    (itemDef.kind === 'VEHICLE' ||
      itemDef.isVehicle ||
      /^Vehicle_/i.test(String(itemDef.artId || '')));
  if (kind === 'unit' && !vehicleAsUnit) {
    const unitDef = (doc.units && doc.units[templateId]) || { id: templateId };
    const icon = buildUnitMapIcon(null, doc, unitDef, 12, 12, 40, 40, pack, refresh);
    if (icon) svg.appendChild(icon);
  } else {
    const def = itemDef || { id: templateId };
    const isVehicle =
      def &&
      (def.kind === 'VEHICLE' ||
        def.isVehicle ||
        /^Vehicle_/i.test(String(def.artId || '')));
    const fp = itemFootprint(def);
    const maxDim = Math.max(1, fp.w, fp.h);
    const box = 48;
    const w = (fp.w / maxDim) * box;
    const h = (fp.h / maxDim) * box;
    const ox = (64 - w) / 2;
    const oy = (64 - h) / 2;
    const icon = isVehicle
      ? buildVehicleMapIcon(null, doc, def, ox, oy, w, h, pack, refresh)
      : buildStructureMapIcon(null, doc, def, ox, oy, w, h, pack, refresh);
    if (icon) svg.appendChild(icon);
  }
  container.appendChild(svg);
  // Tight-fit after layout so equipped gear / mounts expand the frame.
  requestAnimationFrame(() => {
    fitThumbViewBox(svg, 0.12);
    requestAnimationFrame(() => fitThumbViewBox(svg, 0.12));
  });
}

export function artPoolKeyUnit(groupId, spec, wear, parts) {
  const hold = (spec && spec.hold) || '-';
  const gun = (spec && spec.group) || '-';
  const vest = (wear && wear.vestArt) || '-';
  const top = (wear && wear.topArt) || '-';
  const shield = (wear && wear.shieldArt) || '-';
  const custom =
    parts
      ? '|C:' +
        (parts.bodyArtId || '') +
        '/' +
        (parts.armArtId || '') +
        '/' +
        (parts.eyeArtId || '') +
        '/' +
        ((parts.bottomArtIds && parts.bottomArtIds.join('+')) || parts.bottomArtId || '') +
        '/' +
        ((parts.topArtIds && parts.topArtIds.join('+')) || parts.topArtId || '')
      : '';
  // u3 = unit + ItemHold weapon + active loadout wear (vest/helmet/shield) (+ custom parts).
  return (
    'u3:' +
    (groupId || '') +
    '|' +
    hold +
    '|' +
    gun +
    '|V:' +
    vest +
    '|T:' +
    top +
    '|S:' +
    shield +
    custom
  );
}

export function artPoolKeyWeapon(groupName) {
  return 'w2:' + (groupName || '');
}

export function artPoolKeyArtGroup(groupId) {
  return 'g:' + (groupId || '');
}

export function artPoolKeyStructure(artId, weaponGroup, footW, footH) {
  return sharedArtPoolKeyStructure(artId, weaponGroup, footW, footH);
}

export function artPoolKeyWear(skinId, artId) {
  // wear4 = vest worn over skin arms
  return 'wear4:' + (skinId || 'Default_skin_1') + '|' + (artId || '');
}

export function artPoolKeyVehicle(artId, skinId, weaponGroup) {
  return sharedArtPoolKeyVehicle(artId, skinId, weaponGroup);
}

export function getArtPool(pack) {
  if (!pack) return null;
  if (pack.artPool) return pack.artPool;
  return artPoolByPack.get(pack) || null;
}

/**
 * Apply → Main Draw: bake/promote only this sheet record (not theme-wide).
 * Copies from Preview Pool when the same key already exists; otherwise lazy-bakes into Main.
 * @param {object} pack
 * @param {object} doc
 * @param {string} sheetKey unitId|weaponId|itemId|…
 * @param {object} record
 * @param {Function} [onReady]
 */
export function promoteSheetRecordToMainPool(pack, doc, sheetKey, record, onReady) {
  if (!pack || !record) return null;
  const opts = MAIN_POOL_OPTS;
  if (sheetKey === 'unitId') {
    return ensureUnitPoolEntry(pack, doc, record, onReady, opts);
  }
  if (sheetKey === 'weaponId') {
    if (record.kind === 'TOOL' || record.pendingCategory === 'Melee') {
      return ensureArtGroupPoolEntry(pack, record.artId || record.model, onReady, opts);
    }
    return ensureWeaponHeldPoolEntry(pack, record, onReady, opts);
  }
  if (sheetKey === 'itemId') {
    const kind = String(record.kind || '');
    const itemKind = String(record.itemKind || record.pendingCategory || '');
    const isVehicle =
      kind === 'VEHICLE' ||
      record.isVehicle ||
      /^Vehicle_/i.test(String(record.artId || ''));
    if (isVehicle) return ensureVehiclePoolEntry(pack, record, doc, onReady, opts);
    const isWear =
      kind === 'ARMOR' ||
      kind === 'SHIELD' ||
      itemKind === 'Vest' ||
      itemKind === 'Helmet' ||
      itemKind === 'Shield' ||
      itemKind === 'Shield Energy' ||
      /^Asset_Arm_Vest|^Asset_Top_|^Item_shiled/i.test(String(record.artId || ''));
    if (isWear && record.artId) return ensureWearPoolEntry(pack, record, onReady, opts);
    if (
      kind === 'PLACEABLE' ||
      record.weaponId ||
      record.isTurret ||
      record.isDefeatCondition ||
      record.artId
    ) {
      return ensureStructurePoolEntry(pack, doc, record, onReady, opts);
    }
  }
  if (onReady) onReady(null);
  return null;
}

/**
 * Draw pool sprite as pixel rects (not <image>) so map viewBox zoom stays blocky.
 * Footprint-aware: one SizeView (cellSize) maps to width/footW world units.
 * Bake frame may include pad/overflow cells — center that frame on the footprint box
 * so SizeView origin matches ghostFrame / selection rect (no 1-cell drift).
 */
export function poolSpriteImage(entry, x, y, width, height, facingRad) {
  if (!entry) return null;
  const pixels = entry.pixels;
  const fw = entry.frameW | 0;
  const fh = entry.frameH | 0;
  if (!pixels || !fw || !fh) return null;

  const cell = entry.cellSize || ART_POOL_PIXEL;
  const footW = Math.max(1, entry.footW != null ? entry.footW | 0 : 1);
  const footH = Math.max(1, entry.footH != null ? entry.footH | 0 : 1);
  // One SizeView cell maps across footprint; pad/overflow expands equally around it.
  // Uniform scale from authored cells: width axis decides (height follows) —
  // the same formula as gameplay drawBlockHull (destW / (cellsW × 64)).
  const cellWorld = width > 0 ? width / footW : height > 0 ? height / footH : cell;
  const useScale = cellWorld / Math.max(1, cell);
  // Anchor on the canonical foot box (cells × cellSide at the SizeView union
  // center, stamped at bake time) so art centering matches gameplay even
  // when content overflows the frame asymmetrically. Legacy entries without
  // the stamp fall back to centering the whole square frame on the dest.
  const footOffX = entry.footOffX != null && isFinite(entry.footOffX) ? entry.footOffX : null;
  const footOffY = entry.footOffY != null && isFinite(entry.footOffY) ? entry.footOffY : null;
  let ox;
  let oy;
  if (footOffX != null && footOffY != null) {
    ox = x - footOffX * useScale;
    oy = y - footOffY * useScale;
  } else {
    const frameCellsX = fw / Math.max(1, cell);
    const frameCellsY = fh / Math.max(1, cell);
    ox = x - ((frameCellsX - footW) * 0.5) * cellWorld;
    oy = y - ((frameCellsY - footH) * 0.5) * cellWorld;
  }

  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('class', 'map-art-pool');
  g.setAttribute('shape-rendering', 'crispEdges');

  for (let py = 0; py < fh; py++) {
    let runX = -1;
    let runR = 0;
    let runG = 0;
    let runB = 0;
    const flush = (endX) => {
      if (runX < 0) return;
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(ox + runX * useScale));
      rect.setAttribute('y', String(oy + py * useScale));
      rect.setAttribute('width', String((endX - runX) * useScale));
      rect.setAttribute('height', String(useScale));
      rect.setAttribute('fill', 'rgb(' + runR + ',' + runG + ',' + runB + ')');
      g.appendChild(rect);
      runX = -1;
    };
    for (let px = 0; px < fw; px++) {
      const i = (py * fw + px) * 4;
      const a = pixels[i + 3];
      if (a < 128) {
        flush(px);
        continue;
      }
      const r = pixels[i];
      const gre = pixels[i + 1];
      const b = pixels[i + 2];
      if (runX < 0) {
        runX = px;
        runR = r;
        runG = gre;
        runB = b;
      } else if (r !== runR || gre !== runG || b !== runB) {
        flush(px);
        runX = px;
        runR = r;
        runG = gre;
        runB = b;
      }
    }
    flush(fw);
  }
  if (!g.childNodes.length) return null;
  if (facingRad == null || !Number.isFinite(Number(facingRad))) return g;
  const face = Number(facingRad);
  const wrap = document.createElementNS(SVG_NS, 'g');
  const cx = x + width / 2;
  const cy = y + height / 2;
  // Math 0=+X; art authored +Y → visual = facingRad - π/2.
  const deg = ((face - Math.PI / 2) * 180) / Math.PI;
  wrap.setAttribute('transform', 'rotate(' + deg + ' ' + cx + ' ' + cy + ')');
  wrap.appendChild(g);
  return wrap;
}

/** HTML img for inspector Trail / settings preview — fills the preview box. */
export function mountPoolPreview(entry) {
  if (!entry || !entry.dataUrl) return null;
  const img = document.createElement('img');
  img.src = entry.dataUrl;
  img.alt = '';
  img.className = 'editor-pool-sprite';
  img.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  // Same stacking box as mount-aim-overlay (inset 0 / 100% / meet) so zoom never drifts.
  img.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;max-width:100%;max-height:100%;' +
    'object-fit:contain;object-position:center;display:block;margin:0;' +
    'image-rendering:pixelated;image-rendering:crisp-edges;';
  return img;
}

/** True when color is empty / white / known untinted authoring default. */
export function isUntintedArtColor(color) {
  const raw = color && String(color).trim().toLowerCase();
  if (!raw || raw === '#' || raw === '#fff' || raw === '#ffffff') return true;
  // Authoring defaults written by migrate — leave artwork untinted.
  if (raw === '#c8c0b0' || raw === '#8a8a8a' || raw === '#6b9fbf') return true;
  return false;
}

/** Apply record.color as a multiply tint overlay (preserves alpha/outlines). */
export function applyArtColorTint(hostEl, color) {
  if (!hostEl) return;
  const prev = hostEl.querySelector('.editor-art-tint');
  if (prev) prev.remove();
  const raw = color && String(color).trim();
  if (!raw || isUntintedArtColor(raw)) return;
  const tint = document.createElement('div');
  tint.className = 'editor-art-tint';
  tint.style.cssText =
    'position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;opacity:0.55;background:' +
    raw +
    ';';
  if (getComputedStyle(hostEl).position === 'static') hostEl.style.position = 'relative';
  // Clip tint to the sprite box so outlines stay crisp against the preview chrome.
  const sprite = hostEl.querySelector('img.editor-pool-sprite, svg');
  if (sprite) {
    tint.style.inset = 'auto';
    tint.style.left = '0';
    tint.style.top = '0';
    tint.style.width = '100%';
    tint.style.height = '100%';
    tint.style.maskImage = 'none';
  }
  hostEl.appendChild(tint);
}

export function lookupUnitPoolEntry(pack, doc, unitRecord) {
  const pool = getArtPool(pack);
  if (!pool || !unitRecord) return null;
  const parts = resolveUnitParts(unitRecord);
  const groupId = unitComposeGroupId(unitRecord);
  const spec = resolveUnitWeaponSpec(doc, unitRecord);
  const wear = resolveActiveWearSpec(doc, unitRecord);
  return pool.get(artPoolKeyUnit(groupId, spec, wear, parts)) || null;
}

export function lookupWeaponPoolEntry(pack, weaponRecord) {
  const pool = getArtPool(pack);
  if (!pool || !weaponRecord) return null;
  const spec = weaponPreviewSpec(weaponRecord);
  return (spec && spec.group && pool.get(artPoolKeyWeapon(spec.group))) || null;
}

function yieldPaint() {
  return sharedYieldPaint();
}

/**
 * Probe SizeView / SizeView_1..N inside a group.
 * @returns {{ union: object|null, oneSide: number, count: number }}
 */
function isIconRedPlateId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  return /^Icon_Red/i.test(base);
}

function probeSizeViews(measureRoot, host, svg) {
  let union = null;
  let oneSide = 0;
  let count = 0;
  if (!measureRoot) return { union, oneSide, count };
  const nodes = measureRoot.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id') || '';
    if (!isSizeViewId(id) && !isIconRedPlateId(id)) continue;
    const box = boxInSpace(nodes[i], host, svg);
    if (!box || !(box.w > 0) || !(box.h > 0)) continue;
    count += 1;
    union = unionSpace(union, box);
    // One cell = max side of a single SizeView glyph (not the multi-cell union).
    oneSide = Math.max(oneSide, box.w, box.h);
  }
  return { union, oneSide, count };
}

function measureMountedArt(parsed, nodes, sizeViewGroupId, extraDefs, footprint) {

  const svg = document.createElementNS(SVG_NS, 'svg');

  svg.setAttribute('width', '256');

  svg.setAttribute('height', '256');

  svg.style.position = 'fixed';

  svg.style.left = '-10000px';

  svg.style.top = '-10000px';

  svg.style.pointerEvents = 'none';

  const defsList = [(parsed && parsed.querySelector('defs'))].concat(extraDefs || []);

  svg.appendChild(mergeDefs(defsList));

  const host = document.createElementNS(SVG_NS, 'g');

  for (let i = 0; i < nodes.length; i++) {

    if (nodes[i]) host.appendChild(nodes[i]);

  }

  svg.appendChild(host);

  document.body.appendChild(svg);



  // SizeView lives on the raw group; layered clones hide it — probe separately.

  let probe = { union: null, oneSide: 0, count: 0 };

  if (sizeViewGroupId) {

    const measureRoot = cloneArtGroup(parsed, sizeViewGroupId);

    if (measureRoot) {

      const wrap = document.createElementNS(SVG_NS, 'g');

      wrap.setAttribute('opacity', '0');

      wrap.appendChild(measureRoot);

      host.appendChild(wrap);

      probe = probeSizeViews(measureRoot, host, svg);

      wrap.remove();

    }

  }



  hideMeasures(host);

  const content = boxInSpace(host, host, svg);

  // Icon_* clones stash plate side after normalizeIconClone — never inherit 1280×720 artboard.
  let iconSide = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (!n || !n.getAttribute) continue;
    const sideAttr = Number(n.getAttribute('data-icon-side'));
    if (sideAttr > 0) {
      iconSide = Math.max(iconSide, sideAttr);
    }
  }
  const isIconMeasure =
    iconSide > 0 || /^Icon_/i.test(String(sizeViewGroupId || ''));

  svg.remove();



  const fallbackSide = 64;

  let cx = 0;

  let cy = 0;

  // cellSide = ONE SizeView (guns stay 1:1).

  let cellSide =
    probe.oneSide > 0
      ? probe.oneSide
      : isIconMeasure && content && content.w > 0
        ? Math.max(content.w, content.h, iconSide || 1)
        : iconSide > 0
          ? iconSide
          : fallbackSide;

  // Canonical cell: a probed SizeView is always exactly 64 units per cell
  // (measured 63.994/127.5/128.1 snaps to whole cells) — never a raw fraction.
  if (!isIconMeasure && probe.union && probe.count > 0) {
    cellSide = 64;
  }

  let footCell = probe.union;



  if (footCell && footCell.w > 0 && footCell.h > 0) {

    cx = footCell.x + footCell.w / 2;

    cy = footCell.y + footCell.h / 2;

    // Forced by art: the measured union snaps to canonical whole cells
    // (round(size/64) × 64, exact integers) — record footprint never expands,
    // stretches, or re-frames it. Raw fractions (63.5/127.5/128.1) die here.
    if (!isIconMeasure) {
      const cells = clampCellsFromSize(footCell.w, footCell.h);
      footCell = {
        x: cx - (cells.w * 64) / 2,
        y: cy - (cells.h * 64) / 2,
        w: cells.w * 64,
        h: cells.h * 64,
      };
    }

  } else if (content && content.w > 0 && content.h > 0) {

    cx = content.x + content.w / 2;

    cy = content.y + content.h / 2;

    if (isIconMeasure) {
      // Icons are already centered by normalizeIconClone — keep a tight square frame.
      footCell = {
        x: cx - cellSide / 2,
        y: cy - cellSide / 2,
        w: cellSide,
        h: cellSide,
      };
    } else {
      // No SizeView probed: one canonical cell at the content center —
      // footprint does not invent extra cells.
      footCell = { x: cx - cellSide / 2, y: cy - cellSide / 2, w: cellSide, h: cellSide };
    }

  }



  // Icon_* normalized clones are already recentered on the Icon_Red plate
  // center (normalizeIconClone sets transform -cx,-cy + data-icon-side).
  // The SizeView/Icon_Red probe above measures a RAW clone in catalog
  // coordinates, so its union/cx/cy point at the wrong square and the
  // raster comes out blank. Frame icons strictly by the plate itself.
  if (iconSide > 0) {
    cx = 0;
    cy = 0;
    cellSide = iconSide;
    footCell = {
      x: -iconSide / 2,
      y: -iconSide / 2,
      w: iconSide,
      h: iconSide,
    };
  }

  // Frame = SizeView footprint square; overflow expands symmetrically in whole cells
  // so Art bake + mount-aim overlay share one world viewBox (1 cell = cellSide).

  let frameSide = cellSide;

  if (footCell && footCell.w > 0 && footCell.h > 0) {

    frameSide = Math.max(frameSide, footCell.w, footCell.h);

  }

  if (!isIconMeasure && content && content.w > 0 && content.h > 0) {

    const left = cx - content.x;

    const right = content.x + content.w - cx;

    const top = cy - content.y;

    const bottom = content.y + content.h - cy;

    const need = Math.max(left, right, top, bottom) * 2;

    if (need > frameSide) frameSide = need;

  }

  if (cellSide > 0) {
    frameSide = Math.ceil(frameSide / cellSide) * cellSide;
  }

  // Preview pad ring is 1 cell around the AUTHORED cells — bake covers that
  // span (canonical cells from the clamped footCell, not record footprint).
  if (!isIconMeasure && footCell && cellSide > 0) {
    const fw = Math.max(1, Math.round(footCell.w / 64));
    const fh = Math.max(1, Math.round(footCell.h / 64));
    const minCells = Math.max(fw, fh) + 2;
    frameSide = Math.max(frameSide, minCells * cellSide);
  } else if (isIconMeasure && cellSide > 0) {
    // Tiny plate pad — still keep whole cells.
    frameSide = Math.max(frameSide, cellSide);
  }



  return { cx, cy, cellSide, frameSide, footCell };

}




async function rasterNodesToEntry(parsed, nodes, sizeViewGroupId, opts) {
  if (!nodes || !nodes.length) return null;
  const extraDefs = (opts && opts.extraDefs) || [];
  const footprint = (opts && opts.footprint) || null;
  // Fresh clones — measureMountedArt consumes/moves nodes into temp SVG.
  const fresh = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) fresh.push(nodes[i].cloneNode(true));
  }
  // Sidecar bakes pass metricsOverride so light/barrel share the main frame.
  const metrics =
    (opts && opts.metricsOverride) ||
    measureMountedArt(parsed, fresh, sizeViewGroupId, extraDefs, footprint);
  if (!metrics || !(metrics.frameSide > 0) || !(metrics.cellSide > 0)) return null;

  const framePx = Math.max(
    ART_POOL_PIXEL,
    Math.ceil((metrics.frameSide / metrics.cellSide) * ART_POOL_PIXEL)
  );
  const hiPx = framePx * 2;
  const viewBox =
    metrics.cx -
    metrics.frameSide / 2 +
    ' ' +
    (metrics.cy - metrics.frameSide / 2) +
    ' ' +
    metrics.frameSide +
    ' ' +
    metrics.frameSide;

  const drawNodes = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]) drawNodes.push(nodes[i].cloneNode(true));
  }
  const defsList = [(parsed && parsed.querySelector('defs'))].concat(extraDefs);
  const svg = mountPreviewSvg(mergeDefs(defsList), drawNodes);
  hideMeasures(svg);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', String(hiPx));
  svg.setAttribute('height', String(hiPx));
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.setAttribute('shape-rendering', 'crispEdges');

  const xml = new XMLSerializer().serializeToString(svg);
  // Light sidecars keep authored alpha falloff (smoothAlpha) — the binary
  // alpha cut would turn their gradients into hard discs in-game.
  const entry = await rasterSvgXmlToEntry(
    xml,
    framePx,
    opts && opts.smoothAlpha ? { keepAlpha: true } : null
  );
  if (entry) {
    entry.viewBox = viewBox;
    entry.cx = metrics.cx;
    entry.cy = metrics.cy;
    entry.frameSide = metrics.frameSide;
    entry.cellSide = metrics.cellSide;
    // Foot-box anchor in frame pixels: top-left of the measured foot cell
    // (canonical cells × cellSide around the union center) inside the bake
    // frame. poolSpriteImage anchors on this so map centering matches
    // gameplay drawBlockHull (union-center origin), not the square frame.
    const fc = metrics.footCell;
    if (fc && fc.w > 0 && fc.h > 0 && metrics.cellSide > 0) {
      const frameL = metrics.cx - metrics.frameSide / 2;
      const frameT = metrics.cy - metrics.frameSide / 2;
      entry.footOffX = ((fc.x - frameL) / metrics.cellSide) * ART_POOL_PIXEL;
      entry.footOffY = ((fc.y - frameT) / metrics.cellSide) * ART_POOL_PIXEL;
    }
  }
  return entry;
}

function packSheetMap(pack, key) {
  const raw = pack && pack[key];
  if (!raw || typeof raw !== 'object') return {};
  if (raw[key] && typeof raw[key] === 'object') return raw[key];
  return raw;
}

function collectWeaponGroups(pack) {
  const seen = {};
  const out = [];
  const add = (name) => {
    if (!name || seen[name]) return;
    seen[name] = true;
    out.push(name);
  };
  const weapons = packSheetMap(pack, 'weapons');
  const wids = Object.keys(weapons);
  for (let i = 0; i < wids.length; i++) {
    if (weapons[wids[i]] && weapons[wids[i]].pending) continue;
    add(shownWeaponModel(weapons[wids[i]]));
  }
  // No Weapon_Colt_1911 invent when pack has no weapon art yet.
  return out;
}

function collectUnitJobs(pack, skins, weaponGroups) {
  const jobs = [];
  const seen = {};
  const add = (groupId, spec, wear) => {
    const key = artPoolKeyUnit(groupId, spec, wear);
    if (seen[key]) return;
    seen[key] = true;
    jobs.push({ key, groupId, spec, wear: wear || null });
  };
  const holds = ['hold_Gun', 'hold_Gun_2'];
  for (let s = 0; s < skins.length; s++) {
    const groupId = skins[s];
    add(groupId, null, null);
    for (let h = 0; h < holds.length; h++) {
      for (let g = 0; g < weaponGroups.length; g++) {
        add(groupId, { hold: holds[h], group: weaponGroups[g] }, null);
      }
    }
  }
  const docLite = {
    weapons: packSheetMap(pack, 'weapons'),
    items: packSheetMap(pack, 'items'),
    units: packSheetMap(pack, 'units'),
  };
  const units = docLite.units;
  const uids = Object.keys(units);
  for (let i = 0; i < uids.length; i++) {
    const record = units[uids[i]];
    if (!record || record.pending) continue;
    const parts = resolveUnitParts(record);
    const groupId = unitComposeGroupId(record);
    const wear = resolveActiveWearSpec(docLite, record);
    const spec = resolveUnitWeaponSpec(docLite, record);
    const key = artPoolKeyUnit(groupId, spec, wear, parts);
    if (seen[key]) continue;
    seen[key] = true;
    jobs.push({ key, groupId, spec, wear: wear || null, parts });
  }
  return jobs;
}

/**
 * Bake SVG → lineless pixel-art pool during the loading screen.
 * - Weapons / unit composites: single entry (editor map + Trail thumbs)
 * - Unit layers (body/arm/top/bottom): separate keys so gameplay can animate with matrices
 */
export async function buildArtPool(pack, onProgress) {
  const parsed = getParsedUnitArt(pack);
  const pool = new Map();
  // Bind early so ensure*PoolEntry bakes into THIS map (Settings = one source).
  pack.artPool = pool;
  artPoolByPack.set(pack, pool);
  if (!parsed) {
    mergeIntoGameplayArtPool(pool);
    return pool;
  }

  const skins = listClosedModelGroupIds();
  const weaponGroups = collectWeaponGroups(pack);
  const unitJobs = collectUnitJobs(pack, skins, weaponGroups);
  const layerKinds = ['assetBottom', 'arms', 'body', 'assetTop'];
  const total = unitJobs.length + weaponGroups.length + skins.length * layerKinds.length;
  let done = 0;

  const report = (label) => {
    if (onProgress) onProgress(label, done, total);
  };

  for (let i = 0; i < weaponGroups.length; i++) {
    const group = weaponGroups[i];
    report('Building art pool · weapons ' + (i + 1) + '/' + weaponGroups.length);
    const resolved = resolvePreviewArtGroupId(group) || group;
    const gunParsed = getParsedArtForGroup(pack, resolved) || parsed;
    const gun = cloneWeaponFromPack(pack, resolved) || weaponClone(parsed, resolved);
    if (gun && gunParsed) {
      const entry = await rasterNodesToEntry(gunParsed, [gun], resolved);
      if (entry) pool.set(artPoolKeyWeapon(group), entry);
    }
    done += 1;
    if (i % 2 === 1) await yieldPaint();
  }

  for (let s = 0; s < skins.length; s++) {
    const groupId = skins[s];
    report('Building art pool · layers ' + groupId);
    for (let k = 0; k < layerKinds.length; k++) {
      const kind = layerKinds[k];
      const clone = cloneArtGroup(parsed, groupId);
      if (clone) {
        filterSkinLayer(clone, kind);
        const layerKey =
          kind === 'arms'
            ? artPoolKeyLayer('armComposite', groupId)
            : artPoolKeyLayer(kind, groupId);
        const entry = await rasterNodesToEntry(parsed, [clone], groupId);
        if (entry) pool.set(layerKey, entry);
      }
      done += 1;
    }
    await yieldPaint();
  }

  for (let i = 0; i < unitJobs.length; i++) {
    const job = unitJobs[i];
    report('Building art pool · units ' + (i + 1) + '/' + unitJobs.length);
    if (pool.has(job.key)) {
      done += 1;
      continue;
    }
    const nodes = modelHoldNodes(
      parsed,
      job.groupId,
      job.spec,
      pack,
      job.wear,
      job.parts || null
    );
    if (nodes.length) {
      const entry = await rasterNodesToEntry(parsed, nodes, UNIT_RIG_GROUP_ID, {
        extraDefs: extraDefsForUnitCompose(pack, job.spec, job.wear),
      });
      if (entry) pool.set(job.key, entry);
    }
    done += 1;
    if (i % 2 === 1) await yieldPaint();
  }

  // Placeable composites — same entries Settings / Trail / Tools / map / gameplay use.
  const items = packSheetMap(pack, 'items');
  const itemIds = Object.keys(items);
  const docLite = {
    weapons: packSheetMap(pack, 'weapons'),
    items: items,
    units: packSheetMap(pack, 'units'),
  };
  function waitBake(getHit) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      let hit = null;
      try {
        hit = getHit(finish);
      } catch (err) {
        console.warn('[artPool] placeable bake threw', err);
        finish(null);
        return;
      }
      if (hit) {
        finish(hit);
        return;
      }
      // Sync miss with no scheduled callback → do not hang the loading screen.
      setTimeout(() => {
        if (!settled) {
          console.warn('[artPool] placeable bake timed out / skipped');
          finish(null);
        }
      }, 12000);
    });
  }
  function isWearArtId(artId) {
    return /^Asset_Arm_Vest|^Asset_Top_|^Item_shiled/i.test(String(artId || ''));
  }
  function isWearItem(record) {
    if (!record) return false;
    // ARMOR (Vest/Helmet) + SHIELD are wear — never structure/placeable bake.
    if (record.kind === 'ARMOR' || record.kind === 'SHIELD') return true;
    return isWearArtId(record.artId);
  }

  for (let i = 0; i < itemIds.length; i++) {
    const record = items[itemIds[i]];
    if (!record || record.pending) continue;
    const isVehicle =
      record.kind === 'VEHICLE' ||
      record.isVehicle ||
      /^Vehicle_/i.test(String(record.artId || ''));
    report(
      'Building art pool · placeables ' + (i + 1) + '/' + itemIds.length
    );
    if (isVehicle) {
      await waitBake((done) =>
        ensureVehiclePoolEntry(pack, record, docLite, done, MAIN_POOL_OPTS)
      );
    } else if (isWearItem(record) && record.artId) {
      // Wear BEFORE structure — artId alone used to send Helmet/Vest into empty foot bake.
      await waitBake((done) => ensureWearPoolEntry(pack, record, done, MAIN_POOL_OPTS));
    } else if (
      record.kind === 'PLACEABLE' ||
      record.weaponId ||
      record.isTurret ||
      record.isDefeatCondition ||
      (record.artId && !isWearItem(record))
    ) {
      await waitBake((done) =>
        ensureStructurePoolEntry(pack, docLite, record, done, MAIN_POOL_OPTS)
      );
    }
    if (i % 2 === 1) await yieldPaint();
  }

  // Gameplay draws the same sprites Settings baked.
  mergeIntoGameplayArtPool(pool);
  const warns = (pack.artPoolWarnings && pack.artPoolWarnings.length) || 0;
  report(
    'Art pool ready · ' +
      pool.size +
      ' sprites' +
      (warns ? ' · ' + warns + ' warn' : '')
  );
  return pool;
}

export { artPoolKeyLayer };

/** Lookup structure composite (Settings key) from pack or gameplay pool. */
export function lookupStructurePoolEntry(pack, doc, itemRecord) {
  const artId = resolveBlockArtId(itemRecord);
  const weapon =
    itemRecord && itemRecord.weaponId
      ? weaponRecordOf(doc, itemRecord.weaponId)
      : null;
  const gunGroup = weapon ? resolveMountGunGroup(weapon) : '';
  const cells = structureArtCells(pack, itemRecord);
  const key = artPoolKeyStructure(
    artId || recordSwatch(itemRecord),
    gunGroup,
    cells.w,
    cells.h
  );
  const local = getArtPool(pack);
  if (local && local.has(key)) return local.get(key);
  const game = getGameplayArtPool();
  return (game && game.get(key)) || null;
}

export function lookupVehiclePoolEntry(pack, doc, record) {
  if (!record) return null;
  const composed = composeVehicleLayerNodes(pack, record, doc);
  if (!composed) return null;
  const key = artPoolKeyVehicle(
    composed.artId,
    composed.skinId + '|' + (composed.wearKey || '-'),
    composed.gunGroup
  );
  const local = getArtPool(pack);
  if (local && local.has(key)) return local.get(key);
  const game = getGameplayArtPool();
  return (game && game.get(key)) || null;
}
