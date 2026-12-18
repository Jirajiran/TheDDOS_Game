/**
 * Raster Weapon_* groups from ItemHold.svg onto the gun mount.
 * Gameplay ids stay; this file is visual only.
 */

import {
  BULLET_ART_IDS,
  discoverArtGroups,
  listBulletArtIds,
  listDiscoveredGroups,
  resolveDiscoveredGroupId,
  ICON_ITEM_FILE,
  ITEM_HOLD_FILE,
  UNIT_TEMPLATE_FILE,
} from '../assets/closedCatalog.js';
import { L3_SIZE } from '../config.js';
import { fetchSvgTextCached } from '../assets/svgTextCache.js';
import { pixelFrameForBounds, rasterMarkupToEntry } from './artPool.js';

/** Guns / bullets live in ItemHold; Action_* arm poses stay on Unit_Template. */
function holdSvgUrl() {
  return ITEM_HOLD_FILE() + '?v=20261126a';
}
function unitSvgUrl() {
  // Bare URL (no ?v=) so the session text cache shares it with the menu
  // preload / Loading theme step — one download per session, not three.
  return UNIT_TEMPLATE_FILE();
}
function iconSvgUrl() {
  return ICON_ITEM_FILE() + '?v=20261126a';
}
const SVG_NS = 'http://www.w3.org/2000/svg';

/** @type {Map<string, HTMLImageElement|null>} */
const _images = new Map();
/** Gimmick barrel sidecars (recoil layer), keyed like _images. */
const _barrelImages = new Map();
/** @type {Promise<void>|null} */
let _load = null;
/** @type {Record<string, {arm1:object, arm2:object}>|null} */
let _armPoses = null;

const ACTION_GROUPS = Object.freeze({
  hold_Gun: 'Action_hold_Gun',
  Shoting: 'Action_Shoting',
  Reload_Shotgun: 'Action_Reload_Shotgun',
  Reload_Mag: 'Action_Reload_Mag',
  hold_Gun_2: 'Action_hold_Gun_2',
  Shoting_2: 'Action_Shoting_2',
  Reload_Mag_2: 'Action_Reload_Mag_2',
});

function parseMatrixAttr(el) {
  const t = (el && el.getAttribute && el.getAttribute('transform')) || '';
  const m = /matrix\s*\(\s*([^)]+)\)/i.exec(t);
  if (!m) return null;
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
  return { x: 0, y: 0 };
}

function sizeViewOffsetInGroup(group) {
  if (!group) return { x: 0, y: 0 };
  const nodes = group.querySelectorAll('[id]');
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (/^SizeView([_-]\d+)?$/i.test(id)) {
      return readTransformTranslate(nodes[i].getAttribute('transform'));
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '');
    if (/^SizeView/i.test(id)) {
      return readTransformTranslate(nodes[i].getAttribute('transform'));
    }
  }
  return readTransformTranslate(group.getAttribute('transform'));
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

function firstArm(group, prefixes) {
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  const nodes = group.querySelectorAll('[id]');
  for (let p = 0; p < list.length; p++) {
    const prefix = list[p];
    for (let i = 0; i < nodes.length; i++) {
      const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
      if (id === prefix || id.indexOf(prefix) === 0) return nodes[i];
    }
  }
  return null;
}

/**
 * Inner pose under Asset_Unit_Arm / Asset_Arm — prefer Art_1_Arm (survives strip).
 * SizeViewArm is read-only fallback for Action_* authored matrices.
 */
function firstArmPoseInner(armRoot) {
  if (!armRoot) return null;
  return (
    firstArm(armRoot, ['Art_1_Arm', 'Art_Arm']) ||
    firstArm(armRoot, ['SizeViewArm']) ||
    null
  );
}

/**
 * inv(SizeView) * Asset_Unit_Arm|Asset_Arm * (Art_1_Arm|SizeViewArm)
 * → pose in SizeView space (catalog slot + Action_* SizeView offset cancelled).
 */
function armPoseLocalFromAction(group, armPrefixes) {
  const armRoot = firstArm(group, armPrefixes);
  if (!armRoot) return null;
  const svEl = firstArm(group, ['SizeView']);
  const inner = firstArmPoseInner(armRoot);
  const svM = parseMatrixAttr(svEl) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const armM = parseMatrixAttr(armRoot) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const artM = parseMatrixAttr(inner) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  return mulAffine(mulAffine(invAffine(svM), armM), artM);
}

function isReferenceMarkerId(id) {
  const base = String(id || '').replace(/(_FL)+$/g, '');
  if (!base) return false;
  if (/^SizeView/i.test(base)) return true;
  if (/^Collider/i.test(base)) return true;
  if (/^Pivot_/i.test(base)) return true;
  if (/^Action_/i.test(base)) return true;
  if (/^Grimmic_Sensor$/i.test(base)) return true;
  if (/^Grimmick_Acton_/i.test(base)) return true;
  if (base.indexOf('Area_interactive') === 0) return true;
  return false;
}

function isGimmickPartId(id) {
  return /^Grimmick?_(Barrel|PreBullet|Shiled|Asset_Shiled)/i.test(
    String(id || '').replace(/(_FL)+$/g, '')
  );
}

function normalizeCloneToSizeViewOrigin(clone) {
  if (!clone) return clone;
  const off = sizeViewOffsetInGroup(clone);
  clone.setAttribute(
    'transform',
    'matrix(1,0,0,1,' + -off.x + ',' + -off.y + ')'
  );
  return clone;
}

function stripReferenceMarkers(clone) {
  if (!clone) return;
  const nodes = Array.prototype.slice.call(clone.querySelectorAll('[id]'));
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || !el.parentNode) continue;
    const id = el.getAttribute('id') || '';
    if (isReferenceMarkerId(id) || isGimmickPartId(id)) {
      el.parentNode.removeChild(el);
    }
  }
}

const ART_ALIAS = Object.freeze({
  SMG_MODIFIED: 'SMG',
  AK47_MODIFIED: 'AK47',
  SHOTGUN_SHELL_MODIFIED: 'SHOTGUN_SHELL',
  SHOTGUN_BUCK_MODIFIED: 'SHOTGUN_BUCK',
  KAR98_MODIFIED: 'KAR98',
});

function artKey(weaponId) {
  return ART_ALIAS[weaponId] || weaponId;
}

/**
 * Idle local pose from Template_PlaceHold sockets (SizeView-normalized basis).
 * Used so Action poses become delta = pose * inv(idle) — no double Art_1_Arm scale.
 */
function idleArmLocalFromTemplate(doc, armPrefixes) {
  const rig =
    doc.getElementById('Template_PlaceHold') ||
    doc.getElementById('Defalult_Skin_2') ||
    doc.getElementById('Default_skin_2');
  if (!rig) return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  // Treat Template group as the Action-like root (has SizeView + Asset_Unit_Arm_*).
  return (
    armPoseLocalFromAction(rig, armPrefixes) || {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      e: 0,
      f: 0,
    }
  );
}

function readActionArmPoses(doc) {
  const out = {};
  const actions = Object.keys(ACTION_GROUPS);
  const ARM1 = ['Asset_Unit_Arm_1', 'Asset_Arm_1', 'Arm_1'];
  const ARM2 = ['Asset_Unit_Arm_2', 'Asset_Arm_2', 'Arm_2'];
  const idle1 = idleArmLocalFromTemplate(doc, ARM1);
  const idle2 = idleArmLocalFromTemplate(doc, ARM2);
  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    const group = doc.getElementById(ACTION_GROUPS[action]);
    if (!group) continue;
    // Absolute SizeView-local, then delta vs Template idle (scale cancels).
    const pose1 = armPoseLocalFromAction(group, ARM1);
    const pose2 = armPoseLocalFromAction(group, ARM2);
    if (!pose1 || !pose2) continue;
    const a1 = mulAffine(pose1, invAffine(idle1));
    const a2 = mulAffine(pose2, invAffine(idle2));
    // Pivot_Arm — absolute SizeView-local (grip world offset, not delta).
    let piv = null;
    const arm1Root = firstArm(group, ARM1);
    if (arm1Root) {
      const svEl = firstArm(group, ['SizeView']);
      const pivEl =
        firstArm(arm1Root, ['Pivot_Arm_1', 'Pivot_Arm']) ||
        firstArm(group, ['Pivot_Arm_1', 'Pivot_Arm']);
      const svM = parseMatrixAttr(svEl) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const armM = parseMatrixAttr(arm1Root) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      const pivM = parseMatrixAttr(pivEl) || { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
      piv = mulAffine(mulAffine(invAffine(svM), armM), pivM);
    }
    out[action] = { arm1: a1, arm2: a2, pivot1: piv };
  }
  return out;
}

/** Arm matrices from Unit_Template Action_* groups, or null until the file loads. */
export function getBtnActionArmPoses() {
  return _armPoses;
}

const CORE_IDS = ['Core_Red_1', 'Core_Red_2', 'Core_Green', 'Core_Black', 'Core_white'];

function hideEl(el) {
  if (!el) return;
  el.setAttribute('display', 'none');
}

function hideId(root, id) {
  const nodes = root.querySelectorAll('[id="' + id + '"]');
  for (let i = 0; i < nodes.length; i++) hideEl(nodes[i]);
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

/**
 * Clone Core_Black / Core_white onto each existing core slot transform.
 * Ready state leaves the gun's own Core_Red_* or Core_Green.
 * @param {'empty'|'ready'|'beam'} state
 * @param {'red'|'green'} kind
 */
function applyCoreState(weaponClone, sourceDoc, state, kind) {
  const slots =
    kind === 'green'
      ? ['Core_Green_1']
      : ['Core_Red_1', 'Core_Red_2'];
  if (state === 'ready') return;
  const srcId = state === 'beam' ? 'Core_white' : 'Core_Black';
  const src = sourceDoc.getElementById(srcId);
  if (!src) return;
  for (let i = 0; i < slots.length; i++) {
    const slot = weaponClone.querySelector('[id="' + slots[i] + '"]');
    if (!slot || !slot.parentNode) continue;
    const core = src.cloneNode(true);
    const t = slot.getAttribute('transform');
    if (t) core.setAttribute('transform', t);
    else core.removeAttribute('transform');
    slot.parentNode.insertBefore(core, slot);
    hideEl(slot);
  }
}

/** Pivot_Fire in SizeView-local space (after normalize). Includes nested Layer_1. */
function readPivotFireLocal(root) {
  if (!root) return null;
  const nodes = root.querySelectorAll('[id]');
  let fireEl = null;
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (/^Pivot_Fire$/i.test(id)) {
      fireEl = nodes[i];
      break;
    }
  }
  if (!fireEl) return null;
  const m = parseMatrixAttr(fireEl) || { e: 0, f: 0 };
  let x = m.e || 0;
  let y = m.f || 0;
  const layer =
    fireEl.querySelector('[id="Layer_1"]') ||
    fireEl.querySelector('[id^="Layer_"]');
  if (layer) {
    const lm = parseMatrixAttr(layer) || { e: 0, f: 0 };
    x += lm.e || 0;
    y += lm.f || 0;
  }
  // Root already SizeView-normalized (translate −sv on clone).
  const rootM = parseMatrixAttr(root) || { e: 0, f: 0 };
  return { x: (rootM.e || 0) + x, y: (rootM.f || 0) + y };
}

function prepareClone(sourceDoc, groupId, variant) {
  const src = sourceDoc.getElementById(groupId);
  if (!src) return null;
  const clone = src.cloneNode(true);
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  normalizeCloneToSizeViewOrigin(clone);
  // Capture muzzle before stripping Pivot_Fire.
  clone._firePivot = readPivotFireLocal(clone);
  // Detach gimmick parts + strip SizeView/Pivot/Action/Sensor before bbox/raster.
  stripReferenceMarkers(clone);
  if (variant === 'rpg-empty') hideId(clone, 'Bullet_Rpg_onGun');
  if (variant === 'pyro-body') {
    hideId(clone, 'Core_Red_1');
    hideId(clone, 'Core_Red_2');
    hideId(clone, 'Core_Green_1');
  }
  if (variant === 'pyro-empty' || variant === 'pyro-beam') {
    const kind = groupId.indexOf('Collagen') >= 0 ? 'green' : 'red';
    applyCoreState(
      clone,
      sourceDoc,
      variant === 'pyro-beam' ? 'beam' : 'empty',
      kind
    );
  }
  return clone;
}

function measureBox(el) {
  if (!el) return null;
  try {
    const bb = el.getBBox();
    if (!bb || !(bb.width > 0) || !(bb.height > 0)) return null;
    // getBBox() is in the element's LOCAL space (excludes its own transform),
    // but callers serialize the clone WITH that transform and use the box as
    // the raster viewBox in host space. Measuring raw put the viewBox at
    // catalog coords (~-389) while the art sat near origin — held guns baked
    // to a transparent sliver and drew ~389 units away from the unit.
    // Map the bbox corners through the full CTM (own transform included) so
    // the box is in host-svg space, matching the serialized markup.
    const ctm = el.getCTM && el.getCTM();
    if (!ctm) return { x: bb.x, y: bb.y, w: bb.width, h: bb.height };
    const pts = [
      [bb.x, bb.y],
      [bb.x + bb.width, bb.y],
      [bb.x, bb.y + bb.height],
      [bb.x + bb.width, bb.y + bb.height],
    ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(ctm));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min.apply(null, xs);
    const minY = Math.min.apply(null, ys);
    return {
      x: minX,
      y: minY,
      w: Math.max.apply(null, xs) - minX,
      h: Math.max.apply(null, ys) - minY,
    };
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

function sizeViewBox(root) {
  const nodes = root.querySelectorAll('[id]');
  let box = null;
  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i].getAttribute('id') || '';
    if (id.indexOf('SizeView') !== 0) continue;
    box = unionBox(box, measureBox(nodes[i]));
  }
  return box;
}

/**
 * Raster in the group's local SVG units.
 * SizeView stays in the coordinate frame (hidden, so it does not paint).
 * The viewBox is the union, so gun art past SizeView is kept.
 * @returns {Promise<HTMLImageElement|null>}
 */
async function rasterLocal(defs, clone, box, pad, framePx) {
  if (!box || !(box.w > 1) || !(box.h > 1)) return null;
  const edge = pad == null ? 1 : pad;
  const vb = {
    x: box.x - edge,
    y: box.y - edge,
    w: box.w + edge * 2,
    h: box.h + edge * 2,
  };
  const pixelSize =
    framePx || pixelFrameForBounds(vb.w, vb.h, L3_SIZE);
  const markup =
    `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${pixelSize.width}" height="${pixelSize.height}" ` +
    `viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">` +
    new XMLSerializer().serializeToString(defs) +
    new XMLSerializer().serializeToString(clone) +
    `</svg>`;
  const entry = await rasterMarkupToEntry(markup, pixelSize.width, pixelSize.height);
  const img = entry && entry.image;
  if (img) img._layout = vb;
  return img;
}

async function rasterGroup(sourceDoc, defs, groupId, variant) {
  const painted = prepareClone(sourceDoc, groupId, variant);
  if (!painted) return null;
  // Barrel gimmick → recoil sidecar sharing the main frame (if authored).
  if (variant === 'base' || variant === 'rpg-loaded' || variant === 'rpg-empty' || variant === 'pyro-body') {
    const src = sourceDoc.getElementById(groupId);
    if (src) {
      const raw = src.cloneNode(true);
      raw.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
      normalizeCloneToSizeViewOrigin(raw);
      const barrelNodes = [];
      const all = raw.querySelectorAll('[id]');
      for (let i = 0; i < all.length; i++) {
        const id = String(all[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
        if (/^Grimmick?_(Barrel|PreBullet)/i.test(id)) barrelNodes.push(all[i]);
      }
      for (let i = 0; i < barrelNodes.length; i++) {
        if (barrelNodes[i].parentNode) barrelNodes[i].parentNode.removeChild(barrelNodes[i]);
      }
      if (barrelNodes.length) {
        const bhost = mountHost(defs.cloneNode(true));
        const wrap = document.createElementNS(SVG_NS, 'g');
        // Carry the raw root transform (SizeView-normalize) the detached
        // nodes lost, so the sidecar shares the main raster frame 1:1.
        const rawTransform = raw.getAttribute('transform');
        if (rawTransform && rawTransform !== 'matrix(1,0,0,1,0,0)') {
          wrap.setAttribute('transform', rawTransform);
        }
        for (let i = 0; i < barrelNodes.length; i++) wrap.appendChild(barrelNodes[i]);
        bhost.appendChild(wrap);
        // Some barrel groups wrap real art in children whose own bbox works
        // even when the wrapper's getBBox is empty — union child boxes (CTM).
        let bframe = measureBox(wrap);
        if (!bframe) {
          for (let i = 0; i < wrap.childNodes.length; i++) {
            const kid = wrap.childNodes[i];
            const kb = kid && kid.getBBox ? measureBox(kid) : null;
            if (kb) bframe = bframe ? unionBox(bframe, kb) : kb;
          }
        }
        bhost.remove();
        if (bframe) painted._barrelWrap = wrap;
        if (bframe) painted._barrelFrame = bframe;
      }
    }
  }
  const firePivot = painted._firePivot || null;
  const host = mountHost(defs.cloneNode(true));
  host.appendChild(painted);
  // Markers already stripped — measure art bbox in SizeView-normalized space.
  const frame = measureBox(painted);
  host.remove();
  const img = await rasterLocal(defs, painted, frame);
  if (img && firePivot) img._firePivot = firePivot;
  // Recoil barrel sidecar — same viewBox as main so it composites 1:1.
  if (img && painted._barrelWrap) {
    try {
      const bimg = await rasterLocal(defs, painted._barrelWrap, frame);
      if (bimg) img._barrelImg = bimg;
    } catch (e) {
      /* missing barrel art is fine */
    }
  }
  return img;
}

function isolateCores(clone, sourceDoc, state, kind) {
  const kids = clone.children;
  for (let i = 0; i < kids.length; i++) {
    const id = kids[i].getAttribute('id') || '';
    if (id.indexOf('Core_') !== 0) hideEl(kids[i]);
  }
  if (state !== 'ready') {
    applyCoreState(clone, sourceDoc, state === 'white' ? 'beam' : 'empty', kind);
  }
}

async function rasterFixed(defs, clone, vb) {
  if (!vb || !(vb.w > 1) || !(vb.h > 1)) return null;
  const pixelSize = pixelFrameForBounds(vb.w, vb.h, L3_SIZE);
  const markup =
    `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${pixelSize.width}" height="${pixelSize.height}" ` +
    `viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}">` +
    new XMLSerializer().serializeToString(defs) +
    new XMLSerializer().serializeToString(clone) +
    `</svg>`;
  const entry = await rasterMarkupToEntry(markup, pixelSize.width, pixelSize.height);
  const img = entry && entry.image;
  if (img) img._layout = vb;
  return img;
}

async function rasterCoreLayer(sourceDoc, defs, groupId, state, kind, frame) {
  const painted = prepareClone(sourceDoc, groupId, 'base');
  if (!painted || !frame) return null;
  isolateCores(painted, sourceDoc, state, kind);
  return rasterFixed(defs, painted, frame);
}

/** Placed mask window, including the shift inside the icon. mask itself has no getBBox. */
function iconPlateBox(clone) {
  const mask = clone.querySelector('mask');
  if (!mask) return null;
  const probe = document.createElementNS(SVG_NS, 'g');
  const kids = mask.childNodes;
  for (let i = 0; i < kids.length; i++) probe.appendChild(kids[i].cloneNode(true));
  clone.appendChild(probe);
  const box = measureBox(probe);
  clone.removeChild(probe);
  return box;
}

/**
 * Icon_Catalog red frame (Icon_Red_*) — the authored 1:1 window every icon
 * must stay inside. Returns the plate rect in CLONE-LOCAL coordinates
 * (the space clone's children live in), computed via CTM so nested
 * transforms (plate translate + inner scale) are accounted for.
 * getBBox alone is wrong here: it excludes the plate's own transform.
 */
function iconRedPlate(clone) {
  if (!clone) return null;
  const nodes = clone.querySelectorAll('[id]');
  let plate = null;
  for (let i = 0; i < nodes.length; i++) {
    const id = String(nodes[i].getAttribute('id') || '').replace(/(_FL)+$/g, '');
    if (/^Icon_Red/i.test(id)) {
      plate = nodes[i];
      break;
    }
  }
  if (!plate) return null;
  try {
    const bb = plate.getBBox();
    if (!bb || !(bb.width > 0) || !(bb.height > 0)) return null;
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
    const x = Math.min.apply(null, xs);
    const y = Math.min.apply(null, ys);
    return {
      plate,
      box: {
        x,
        y,
        w: Math.max.apply(null, xs) - x,
        h: Math.max.apply(null, ys) - y,
      },
    };
  } catch (_) {
    return null;
  }
}

/** Clip a clone to a rect expressed in its own local (children) space. */
function clipCloneToLocalRect(clone, box) {
  const clipId = 'iconClip_' + Math.random().toString(36).slice(2, 10);
  const defs = document.createElementNS(SVG_NS, 'defs');
  const clip = document.createElementNS(SVG_NS, 'clipPath');
  clip.setAttribute('id', clipId);
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', String(box.x));
  rect.setAttribute('y', String(box.y));
  rect.setAttribute('width', String(box.w));
  rect.setAttribute('height', String(box.h));
  clip.appendChild(rect);
  defs.appendChild(clip);
  clone.insertBefore(defs, clone.firstChild);
  clone.setAttribute('clip-path', 'url(#' + clipId + ')');
}

/** Flying rocket only. SizeView is the body reference and stays out of the shot. */
async function rasterProjectile(sourceDoc, defs, groupId) {
  const src = sourceDoc.getElementById(groupId);
  if (!src) return null;
  const clone = src.cloneNode(true);
  clone.setAttribute('transform', 'matrix(1,0,0,1,0,0)');
  normalizeCloneToSizeViewOrigin(clone);
  stripReferenceMarkers(clone);
  const host = mountHost(defs.cloneNode(true));
  host.appendChild(clone);
  const box = measureBox(clone);
  host.remove();
  return rasterLocal(defs, clone, box);
}

async function rasterIcon(sourceDoc, defs, groupId) {
  const src = sourceDoc.getElementById(groupId);
  if (!src) return null;
  const clone = src.cloneNode(true);
  // Normalize SizeView offset so the art's origin sits at (0,0) in the clone
  normalizeCloneToSizeViewOrigin(clone);
  stripReferenceMarkers(clone);
  const host = mountHost(defs.cloneNode(true));
  host.appendChild(clone);
  // Red frame rules: viewBox = plate rect, art clipped to plate.
  // Icon_Red_* is REAL art (filled plate behind the weapon) — keep it
  // painting under Art_*; only clip overflow to the plate bounds.
  // Legacy mask window (if any) still wins when present.
  const redPlate = iconRedPlate(clone);
  const maskPlate = iconPlateBox(clone);
  let box = maskPlate || (redPlate && redPlate.box) || measureBox(clone);
  if (redPlate && redPlate.box && !maskPlate) {
    clipCloneToLocalRect(clone, redPlate.box);
  }
  host.remove();
  // Use L3_SIZE as the reference frame pixel size (same default rasterLocal uses),
  // instead of Math.max(box.w, box.h) which was incorrect.
  const framePx = pixelFrameForBounds(box.w, box.h, L3_SIZE);
  return rasterLocal(defs, clone, box, 0, framePx);
}

/**
 * Lazy bake (Segment R) — same split as blockArt/vehicleArt: fetch + parse
 * + discover the three catalogs once (`loadWeaponDocs`), rasterize per
 * weapon row on demand. `preloadWeaponBtnArt(table, manifestIds)` warms
 * only the declared rows (match load); omitted manifest = legacy bake-all
 * (editor/menu browsing). Getter misses kick the on-demand bake and keep
 * returning null this frame — callers already tolerate that until ready.
 */
let _docs = null; // { doc, defs, iconDoc, iconDefs }
const _pendingRow = new Map();
const _missingRow = new Set();
let _rowTable = null;

function loadWeaponDocs() {
  if (_load) return _load;
  _load = (async () => {
    let holdText = '';
    let unitText = '';
    let iconText = '';
    try {
      // Shared session cache: Unit_Catalog text is the same file the menu
      // preload and Loading theme step fetch — download it once per session.
      const settled = await Promise.allSettled([
        fetchSvgTextCached(holdSvgUrl()),
        fetchSvgTextCached(unitSvgUrl()),
        fetchSvgTextCached(iconSvgUrl()),
      ]);
      const labels = ['Hold', 'Unit', 'Icon'];
      for (let i = 0; i < settled.length; i++) {
        if (settled[i].status === 'fulfilled') {
          if (i === 0) holdText = settled[i].value;
          else if (i === 1) unitText = settled[i].value;
          else iconText = settled[i].value;
        } else {
          console.warn(
            `[weaponBtnArt] ${labels[i]} SVG request failed (${settled[i].reason && settled[i].reason.message})`
          );
        }
      }
    } catch (e) {
      console.warn('[weaponBtnArt] Could not load SVG catalogs:', e);
      return;
    }
    if (unitText) {
      const unitDoc = new DOMParser().parseFromString(unitText, 'image/svg+xml');
      if (!unitDoc.querySelector('parsererror')) {
        _armPoses = readActionArmPoses(unitDoc);
      }
    }
    if (!holdText) return;
    const doc = new DOMParser().parseFromString(holdText, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return;
    const defs = doc.querySelector('defs');
    if (!defs) return;
    let iconDoc = null;
    let iconDefs = null;
    if (iconText) {
      iconDoc = new DOMParser().parseFromString(iconText, 'image/svg+xml');
      if (iconDoc.querySelector('parsererror')) iconDoc = null;
      else iconDefs = iconDoc.querySelector('defs') || defs;
    }
    // SVG-driven discovery (SizeView+Art_1 / plate+Art_1, no MockUp): new
    // Weapon_*/Bullet_*/Icon* groups load with no table edit.
    discoverArtGroups(doc, 'Weapon_Catalog.svg');
    if (iconDoc) discoverArtGroups(iconDoc, 'Icon_Catalog.svg');
    _docs = { doc, defs, iconDoc, iconDefs };
  })();
  return _load;
}

/** Bake one table row (weapon image variants + core + icon). Idempotent. */
async function bakeWeaponRow(id, spec) {
  if (!id || !spec || !spec.group || !_docs) return null;
  if (_pendingRow.has(id)) return _pendingRow.get(id);
  const p = (async () => {
    const { doc, defs, iconDoc, iconDefs } = _docs;
    const variants = spec.rpg
      ? ['rpg-loaded', 'rpg-empty']
      : spec.core
        ? ['pyro-body']
        : ['base'];
    let frame = null;
    let anyImg = false;
    for (let v = 0; v < variants.length; v++) {
      const key = id + ':' + variants[v];
      const img = await rasterGroup(doc, defs, spec.group, variants[v]);
      _images.set(key, img);
      // Also index by art group so Editor artId / fire-pivot lookup hits.
      if (spec.group && spec.group !== id) {
        _images.set(spec.group + ':' + variants[v], img);
      }
      if (img) anyImg = true;
      if (img && img._layout) frame = img._layout;
    }
    if (spec.core && frame) {
      const states = ['ready', 'white'];
      for (let s = 0; s < states.length; s++) {
        const core = await rasterCoreLayer(
          doc,
          defs,
          spec.group,
          states[s],
          spec.core,
          frame
        );
        _images.set(id + ':core:' + states[s], core);
      }
    }
    if (spec.icon) {
      const iconSrc = iconDoc || doc;
      const iconDefNode = iconDefs || defs;
      // Legacy logical icon ids (Icon_Colt_1911) → real IconGun_* groups.
      const realIcon = resolveDiscoveredGroupId(spec.icon) || spec.icon;
      const icon = await rasterIcon(iconSrc, iconDefNode, realIcon);
      _images.set('icon:' + id, icon);
      _images.set('icon:' + spec.icon, icon);
      _images.set('icon:' + realIcon, icon);
      if (icon) anyImg = true;
    }
    if (!anyImg) _missingRow.add(id);
    return anyImg ? id : null;
  })().finally(() => _pendingRow.delete(id));
  _pendingRow.set(id, p);
  return p;
}

/** Discovered Weapon_* group not in the table (tank guns etc.), own id. */
async function bakeDiscoveredWeapon(gid) {
  if (!gid || !_docs || _missingRow.has(gid) || _pendingRow.has(gid)) return null;
  if (_images.get(gid + ':base')) return gid;
  const p = (async () => {
    const img = await rasterGroup(_docs.doc, _docs.defs, gid, 'base');
    if (img) _images.set(gid + ':base', img);
    else _missingRow.add(gid);
    return img ? gid : null;
  })().finally(() => _pendingRow.delete(gid));
  _pendingRow.set(gid, p);
  return p;
}

/** Discovered icon group not bound to a table row, own id. */
async function bakeDiscoveredIcon(gid) {
  if (!gid || !_docs || !_docs.iconDoc) return null;
  const key = 'icon:' + gid;
  if (_images.get(key)) return gid;
  const pendingKey = 'iconrow:' + gid;
  if (_pendingRow.has(pendingKey)) return _pendingRow.get(pendingKey);
  const p = (async () => {
    const icon = await rasterIcon(_docs.iconDoc, _docs.iconDefs || _docs.defs, gid);
    if (icon) _images.set(key, icon);
    return icon ? gid : null;
  })().finally(() => _pendingRow.delete(pendingKey));
  _pendingRow.set(pendingKey, p);
  return p;
}

/** Bullet_* raster under its own proj key. */
async function bakeProjectile(artId) {
  if (!artId || !_docs) return null;
  const key = 'proj:' + artId;
  if (_images.has(key)) return artId;
  const pendingKey = 'projrow:' + artId;
  if (_pendingRow.has(pendingKey)) return _pendingRow.get(pendingKey);
  const p = (async () => {
    const img = await rasterProjectile(_docs.doc, _docs.defs, artId);
    _images.set(key, img);
    return img ? artId : null;
  })().finally(() => _pendingRow.delete(pendingKey));
  _pendingRow.set(pendingKey, p);
  return p;
}

/**
 * Fire-and-forget on-demand bake behind every getter miss. Resolves which
 * table row (if any) owns the asked id, then bakes it; discovered group /
 * icon / bullet ids bake under their own keys. Unknown ids are remembered
 * so repeated draws never re-bake.
 */
export function ensureWeaponBtnArt(weaponId) {
  if (!weaponId) return;
  const table = _rowTable;
  const run = (async () => {
    await loadWeaponDocs();
    if (!_docs) return;
    const raw = String(weaponId);
    const aliasId = artKey(raw);
    const spec =
      (table && (table[aliasId] || table[raw])) || null;
    if (spec) {
      const rowId = table[aliasId] ? aliasId : raw;
      if (!_missingRow.has(rowId)) await bakeWeaponRow(rowId, spec);
      return;
    }
    if (/^Weapon_/i.test(raw)) {
      await bakeDiscoveredWeapon(raw);
      return;
    }
    // No table registered yet: stay silent (a later preload may register
    // the row) — only a KNOWN table that lacks the id marks it missing.
    if (!table || _missingRow.has(raw)) return;
    _missingRow.add(raw);
  })().catch(() => {});
  return run;
}

/** Fire-and-forget on-demand bake for a projectile art id. */
export function ensureProjectileArt(artId) {
  if (!artId) return;
  (async () => {
    await loadWeaponDocs();
    if (_docs) await bakeProjectile(artId);
  })().catch(() => {});
}

/** Fire-and-forget on-demand bake for an icon group id. */
export function ensureWeaponIconArt(iconId) {
  if (!iconId) return;
  (async () => {
    await loadWeaponDocs();
    if (_docs) await bakeDiscoveredIcon(iconId);
  })().catch(() => {});
}

/**
 * @param {Record<string, { group: string, core?: string|null, rpg?: boolean }>} table
 * @param {string[]|null} [manifestIds] weapon ids to warm (exact set, may be
 *   empty); omitted/null = legacy bake-all (table rows + discovered groups
 *   + bullets). Discovered extras not in the table bake on demand.
 */
export function preloadWeaponBtnArt(table, manifestIds) {
  _rowTable = table || _rowTable;
  return (async () => {
    await loadWeaponDocs();
    if (!_docs) return;
    const { doc, iconDoc } = _docs;
    if (Array.isArray(manifestIds)) {
      for (let i = 0; i < manifestIds.length; i++) {
        const mid = manifestIds[i];
        const spec = table && table[mid];
        if (spec) await bakeWeaponRow(mid, spec);
        else if (/^Bullet_/i.test(String(mid))) await bakeProjectile(mid);
        else if (/^Weapon_/i.test(String(mid))) await bakeDiscoveredWeapon(mid);
      }
      return;
    }
    const ids = Object.keys(table || {});
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const spec = table[id];
      if (!spec || !spec.group) continue;
      await bakeWeaponRow(id, spec);
    }
    // Discovered Weapon_* groups not in the table (new guns/tank guns):
    // raster under their own group id so authored artId resolves directly.
    const weaponGroups = listDiscoveredGroups('Weapon_Catalog.svg');
    for (let w = 0; w < weaponGroups.length; w++) {
      const gid = weaponGroups[w];
      if (!/^Weapon_/i.test(gid)) continue;
      await bakeDiscoveredWeapon(gid);
    }
    // Discovered icons not bound to a table row (new Icon*/IconSkill_*).
    if (iconDoc) {
      const iconGroups = listDiscoveredGroups('Icon_Catalog.svg');
      for (let w = 0; w < iconGroups.length; w++) {
        await bakeDiscoveredIcon(iconGroups[w]);
      }
    }
    // Bullet_* arts: discovered set first, legacy closed set as alias fallback.
    const bulletIds = listBulletArtIds();
    for (let b = 0; b < bulletIds.length; b++) {
      await bakeProjectile(bulletIds[b]);
    }
  })();
}

export function getWeaponBtnImage(weaponId, variant) {
  const img = _images.get(artKey(weaponId) + ':' + variant) || null;
  // Lazy fallback: row/group not warmed by the match manifest — bake on
  // first use; caller draws its no-art fallback this frame.
  if (!img) ensureWeaponBtnArt(weaponId);
  return img;
}

/** Gimmick barrel sidecar image (recoil layer) or null when not authored. */
export function getWeaponBtnBarrelImage(weaponId, variant) {
  const img = getWeaponBtnImage(weaponId, variant);
  return (img && img._barrelImg) || null;
}

/** Local SVG viewBox the weapon raster uses. SizeView sits inside this frame. */
export function getWeaponBtnLayout(weaponId, variant) {
  const img = getWeaponBtnImage(weaponId, variant);
  return (img && img._layout) || null;
}

/**
 * SizeView-local Pivot_Fire for muzzle (unit + turret). Null until raster ready.
 * @returns {{x:number,y:number}|null}
 */
export function getWeaponFirePivot(weaponId) {
  if (!weaponId) return null;
  const keys = ['base', 'rpg-loaded', 'rpg-empty', 'pyro-body'];
  const id = artKey(weaponId);
  for (let i = 0; i < keys.length; i++) {
    const img = _images.get(id + ':' + keys[i]);
    if (img && img._firePivot) return img._firePivot;
  }
  // Editor artId may be the SVG group name itself.
  for (let i = 0; i < keys.length; i++) {
    const img = _images.get(String(weaponId) + ':' + keys[i]);
    if (img && img._firePivot) return img._firePivot;
  }
  // Not baked yet (manifest miss) — kick the row bake; muzzle falls back
  // to the unit-origin pivot until the raster lands.
  ensureWeaponBtnArt(weaponId);
  return null;
}

export function getWeaponCoreImage(weaponId, state) {
  const img = _images.get(artKey(weaponId) + ':core:' + state) || null;
  if (!img) ensureWeaponBtnArt(weaponId);
  return img;
}

export function getProjectileArt(artId) {
  const img = _images.get('proj:' + artId) || null;
  if (!img) ensureProjectileArt(artId);
  return img;
}

/** Raster of a mapped Icon_* group, or null until preload finishes. */
export function getWeaponIconImage(weaponOrItemId, iconId) {
  if (iconId) {
    const byIcon = _images.get('icon:' + iconId);
    if (byIcon) return byIcon;
    // Lazy fallback: explicit icon group not warmed yet.
    ensureWeaponIconArt(iconId);
    // Row-owned icon (table spec.icon) bakes with its weapon row below.
  }
  const found =
    _images.get('icon:' + artKey(weaponOrItemId)) ||
    (weaponOrItemId ? _images.get('icon:' + weaponOrItemId) : null) ||
    null;
  if (!found) ensureWeaponBtnArt(weaponOrItemId);
  return found;
}

/** Data URL for a mapped Icon_* group, or null. Optional iconId overrides weapon map. */
export function getWeaponIconHref(weaponOrItemId, iconId) {
  const img = getWeaponIconImage(weaponOrItemId, iconId);
  return img && img.src ? img.src : null;
}

/** Authored icon box in SVG units. Null until the icon has rastered. */
export function getWeaponIconLayout(weaponOrItemId, iconId) {
  const img = getWeaponIconImage(weaponOrItemId, iconId);
  return (img && img._layout) || null;
}
