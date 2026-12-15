/**
 * Objects-mode UI for Multi-Pivot weaponMounts (Shared / Per-Mount).
 * Shared by Turret / Base / Vehicle.
 */

import { resolvePreviewArtGroupId } from '../assets/closedCatalog.js';
import {
  countTurretPivots,
  getParsedArtForGroup,
  itemFootprint,
  listTurretPivotLocals,
  measureSizeViewBox,
  resolveBlockArtId,
} from './unitArt.js';
import {
  CONTROL_MODE,
  FIRE_SYNC,
  TARGET_PRIORITY_PRESETS,
  copyMountZeroToAll,
  createEmptyMount,
  normalizeWeaponMounts,
  primaryWeaponId,
} from './weaponMounts.js';
import { PATH_SIZE } from '../config.js';
import { attachTooltip } from './uiTooltip.js';
import { getFieldHelp } from './recordForm.js';

/** record.id → 'shared' | 'per' */
const editModeById = Object.create(null);

function appendLabelRow(parent, labelText, control, short) {
  const row = document.createElement('label');
  row.className = short ? 'is-short editor-mount-field' : 'editor-fields editor-mount-field';
  if (!short) {
    row.style.display = 'flex';
    row.style.flexDirection = 'column';
    row.style.gap = '4px';
  }
  const head = document.createElement('span');
  head.className = 'editor-mount-field-label';
  head.textContent = labelText;
  const help = getFieldHelp(labelText, null, '');
  if (help) {
    attachTooltip(row, help);
    attachTooltip(head, help);
    row.dataset.tooltipText = help;
    row.title = help;
  }
  row.appendChild(head);
  row.appendChild(control);
  parent.appendChild(row);
  return row;
}

function weaponChoices(ctx, current) {
  const ids = (ctx.choices && ctx.choices('weaponId', current)) || [];
  const out = [''].concat(ids.filter(Boolean));
  if (current && out.indexOf(current) < 0) out.unshift(current);
  return out;
}

function priorityChoices(ctx, current) {
  const fromUnits =
    (ctx.choices && ctx.choices('targetPriorityList', current || '')) || [];
  const seen = Object.create(null);
  const out = [];
  const push = (id) => {
    const key = String(id || '').trim();
    if (!key || seen[key]) return;
    seen[key] = true;
    out.push(key);
  };
  for (let i = 0; i < TARGET_PRIORITY_PRESETS.length; i++) push(TARGET_PRIORITY_PRESETS[i]);
  for (let i = 0; i < fromUnits.length; i++) push(fromUnits[i]);
  if (current) push(current);
  return out;
}

function fillSelect(select, ids, current) {
  select.replaceChildren();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id === '' ? '(none)' : id;
    if (id === (current || '')) opt.selected = true;
    select.appendChild(opt);
  }
}

function degToRad(deg) {
  return (Number(deg) || 0) * (Math.PI / 180);
}

/**
 * Canonical SizeView cells from a measured union box string: clamp raw
 * fractions (63.5/127.5/128.1) to whole 64px cells — same rule as the bake
 * (measureMountedArt) and gameplay (drawBlockHull). Never record footprint.
 */
function cellsFromMeasureBox(sv) {
  const parts = String(sv || '')
    .trim()
    .split(/\s+/)
    .map(Number);
  if (parts.length < 4 || !(parts[2] > 0) || !(parts[3] > 0)) return null;
  return {
    w: Math.max(1, Math.round(parts[2] / 64)),
    h: Math.max(1, Math.round(parts[3] / 64)),
  };
}

/**
 * Resolve SizeView-space frame matching the Live Preview bake (viewBox / center / cell).
 * Prefers metrics stamped on the preview host from the pool entry.
 */
function resolvePreviewWorldFrame(host, record, pack) {
  const ds = host && host.dataset ? host.dataset : null;
  let viewBox = ds && ds.previewViewBox ? String(ds.previewViewBox).trim() : '';
  let cx = ds && ds.previewCx != null ? Number(ds.previewCx) : NaN;
  let cy = ds && ds.previewCy != null ? Number(ds.previewCy) : NaN;
  let cellSide = ds && ds.previewCellSide != null ? Number(ds.previewCellSide) : NaN;
  let frameSide = ds && ds.previewFrameSide != null ? Number(ds.previewFrameSide) : NaN;

  if (!viewBox || !isFinite(cx) || !isFinite(cy) || !(cellSide > 0)) {
    const artId =
      resolveBlockArtId(record) ||
      (record && typeof record.artId === 'string' ? record.artId.trim() : '');
    const resolved = artId ? resolvePreviewArtGroupId(artId) || artId : '';
    const parsed = pack && resolved ? getParsedArtForGroup(pack, resolved) : null;
    const sv = parsed && resolved ? measureSizeViewBox(parsed, resolved) : '';
    const parts = String(sv || '')
      .trim()
      .split(/\s+/)
      .map(Number);
    if (parts.length >= 4 && parts.every(isFinite)) {
      const x = parts[0];
      const y = parts[1];
      const w = Math.max(parts[2], 1);
      const h = Math.max(parts[3], 1);
      // Canonical cells (same formula as the measureMountedArt bake):
      // cellSide is always 64, the union snaps to whole cells around its
      // own center, and the frame carries the same +1 cell pad ring the
      // bake uses. Record footprint never stretches the frame — the
      // overlay matches the sprite before and after the async bake lands
      // (the dataset stamp then takes over).
      cellSide = 64;
      const cells = cellsFromMeasureBox(sv) || {
        w: Math.max(1, Math.round(w / 64)),
        h: Math.max(1, Math.round(h / 64)),
      };
      cx = x + w / 2;
      cy = y + h / 2;
      frameSide = (Math.max(cells.w, cells.h) + 2) * cellSide;
      viewBox =
        cx - frameSide / 2 + ' ' + (cy - frameSide / 2) + ' ' + frameSide + ' ' + frameSide;
    }
  }

  if (!viewBox || !isFinite(cx) || !isFinite(cy)) {
    const side = 64;
    cx = side / 2;
    cy = side / 2;
    cellSide = side;
    frameSide = side;
    viewBox = '0 0 ' + side + ' ' + side;
  }
  if (!(cellSide > 0)) cellSide = 64;
  if (!(frameSide > 0)) {
    const bits = viewBox.split(/\s+/).map(Number);
    frameSide = bits.length >= 4 ? Math.max(bits[2], bits[3], cellSide) : cellSide;
  }
  return { viewBox, cx, cy, cellSide, frameSide };
}

function readHostPivots(host) {
  if (!host || !host.dataset || !host.dataset.previewPivots) return null;
  try {
    const list = JSON.parse(host.dataset.previewPivots);
    return Array.isArray(list) ? list : null;
  } catch (_) {
    return null;
  }
}

/** Real weapon range in world px: maxDistancePath × PATH_SIZE (matches sim). */
function mountRangeWorld(pack, mount) {
  const weaponId = mount && mount.weaponId;
  if (!weaponId || !pack || !pack.weapons) return 0;
  const def = pack.weapons[weaponId];
  const n = def && Number(def.maxDistancePath);
  return n > 0 ? n * PATH_SIZE : 0;
}

/**
 * Live Preview overlay in SizeView world space (same viewBox as the pool sprite).
 * Draws detect radius, base-aim rays, fire-arc cones, pivot dots, turn-rate labels.
 */
export function drawMountAimOverlay(host, record, pack) {
  if (!host) return;
  const old = host.querySelectorAll(
    '.mount-aim-overlay, .preview-detect-gizmo, .mount-pivot-badge'
  );
  for (let i = 0; i < old.length; i++) old[i].remove();
  if (!record) return;

  const artId =
    resolveBlockArtId(record) ||
    (typeof record.artId === 'string' ? record.artId.trim() : '');
  const hostPivots = readHostPivots(host);
  let pivots = hostPivots && hostPivots.length ? hostPivots.slice() : [];
  if (!pivots.length && pack && artId) {
    // Normalized-clone pivots are SizeView-origin locals — the same space
    // as the bake frame (union center) and the fallback frame above.
    // Plotted raw: record footprint never scales them per-axis.
    pivots = listTurretPivotLocals(pack, artId);
  }
  const mounts = Array.isArray(record.weaponMounts) ? record.weaponMounts : [];

  let detectWorld = 0;
  if (record.detectRadius != null && Number(record.detectRadius) > 0) {
    detectWorld = Number(record.detectRadius);
  } else if (record.senseRadiusPath != null) {
    detectWorld = Number(record.senseRadiusPath) * 64;
  }
  // The block grid shows for every structure/block preview (known art),
  // even with no pivots/mounts/detect — aim/arc/pivot marks below keep
  // their own conditions.
  const showGrid = !!artId;
  if (!showGrid && !pivots.length && !mounts.length && !(detectWorld > 0)) return;

  if (getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }

  const frame = resolvePreviewWorldFrame(host, record, pack);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'mount-aim-overlay');
  svg.setAttribute('viewBox', frame.viewBox);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  svg.style.cssText =
    'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:3;';

  const strokeScale = Math.max(frame.cellSide / 64, frame.frameSide / 256, 0.5);

  // Uniform tile/chunk grid: authored cells centered, +1 cell ring (1x1 -> true 3x3).
  // Single stroke set only — no secondary inset border / double hash lines.
  if (showGrid) {
    const cell = Math.max(1, frame.cellSide);
    const fp = itemFootprint(record);
    // Stamped bake feet are canonical art cells. Before the bake lands,
    // fall back to cells clamped from the measured SizeView — never fp.
    let footW = fp.w;
    let footH = fp.h;
    if (!(host.dataset && host.dataset.previewFootW != null) && pack && artId) {
      const resolvedGrid = resolvePreviewArtGroupId(artId) || artId;
      const parsedGrid = getParsedArtForGroup(pack, resolvedGrid);
      const gridCells = parsedGrid
        ? cellsFromMeasureBox(measureSizeViewBox(parsedGrid, resolvedGrid))
        : null;
      if (gridCells) {
        footW = gridCells.w;
        footH = gridCells.h;
      }
    }
    if (host.dataset && host.dataset.previewFootW != null) {
      const stampedW = Number(host.dataset.previewFootW);
      if (stampedW > 0) footW = stampedW;
    }
    if (host.dataset && host.dataset.previewFootH != null) {
      const stampedH = Number(host.dataset.previewFootH);
      if (stampedH > 0) footH = stampedH;
    }
    if (!(footW > 0)) footW = 1;
    if (!(footH > 0)) footH = 1;
    const padCells = 1;
    const gridCols = footW + padCells * 2;
    const gridRows = footH + padCells * 2;
    const originX = frame.cx - (footW * 0.5 + padCells) * cell;
    const originY = frame.cy - (footH * 0.5 + padCells) * cell;
    const maxX = originX + gridCols * cell;
    const maxY = originY + gridRows * cell;
    // Keep the pool-sprite viewBox — never re-fit overlay alone (Art/Grid/Pivot lock).
    const grid = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    grid.setAttribute('class', 'preview-block-grid');
    for (let k = 0; k <= gridCols; k++) {
      const x = originX + k * cell;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(x));
      line.setAttribute('y1', String(originY));
      line.setAttribute('x2', String(x));
      line.setAttribute('y2', String(maxY));
      line.setAttribute('stroke', '#222933');
      line.setAttribute('stroke-width', String(0.85 * strokeScale));
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      grid.appendChild(line);
    }
    for (let m = 0; m <= gridRows; m++) {
      const y = originY + m * cell;
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', String(originX));
      line.setAttribute('y1', String(y));
      line.setAttribute('x2', String(maxX));
      line.setAttribute('y2', String(y));
      line.setAttribute('stroke', '#222933');
      line.setAttribute('stroke-width', String(0.85 * strokeScale));
      line.setAttribute('vector-effect', 'non-scaling-stroke');
      grid.appendChild(line);
    }
    svg.appendChild(grid);
    if (host.classList) host.classList.add('has-block-grid');
  }

  if (detectWorld > 0) {
    // detectRadius is world px (64 = 1 SizeView cell) — stroke only, no heavy fill.
    const r = detectWorld * (frame.cellSide / 64);
    const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    circle.setAttribute('cx', String(frame.cx));
    circle.setAttribute('cy', String(frame.cy));
    circle.setAttribute('r', String(r));
    circle.setAttribute('fill', 'none');
    circle.setAttribute('stroke', 'rgba(255, 47, 20, 0.7)');
    circle.setAttribute('stroke-width', String(1.1 * strokeScale));
    circle.setAttribute('stroke-dasharray', 4 * strokeScale + ' ' + 3 * strokeScale);
    svg.appendChild(circle);
  }

  const n = Math.min(Math.max(pivots.length, 1), Math.max(mounts.length, 0));
  for (let i = 0; i < n; i++) {
    const mount = mounts[i] || createEmptyMount();
    const raw = pivots[i];
    const pt =
      raw && isFinite(raw.x) && isFinite(raw.y)
        ? { x: raw.x, y: raw.y }
        : { x: frame.cx, y: frame.cy };
    const aim = degToRad(mount.baseAimDeg != null ? mount.baseAimDeg : 0);
    // Art authored +Y (down in SVG). Preview guns are baked unrotated, so
    // baseAimDeg 0 must point along the barrel (+Y), not opposite (−Y).
    const screenAim = aim + Math.PI / 2;
    const arcDeg = Math.max(
      0,
      Math.min(360, Number(mount.fireArcDeg != null ? mount.fireArcDeg : 360))
    );
    // Aim indicator length = a REAL range, never a decorative stub:
    // 1) mounted weapon range (maxDistancePath × PATH_SIZE, same as sim)
    // 2) the record's own detect radius (world px) when no weapon is mounted
    // Scaled into preview space (64 world px = 1 cell in the medium scale
    // the bake assumed) and clamped to the preview half-frame so the tip +
    // label stay visible; the label always prints the true distance.
    const rangeWorld = mountRangeWorld(pack, mount) || detectWorld || 0;
    const previewScale = frame.cellSide / 64;
    const halfFrame = Math.max(1, frame.frameSide * 0.48);
    const rawRadius = rangeWorld > 0 ? rangeWorld * previewScale : 0;
    const radius =
      rawRadius > 0
        ? Math.min(rawRadius, halfFrame)
        : Math.max(frame.cellSide * 0.42, 18);
    const tipX = pt.x + Math.cos(screenAim) * radius;
    const tipY = pt.y + Math.sin(screenAim) * radius;
    const sw = 0.9 * strokeScale;
    const headLen = 4.5 * strokeScale;

    if (arcDeg > 0 && arcDeg < 360) {
      const half = degToRad(arcDeg) * 0.5;
      const a0 = screenAim - half;
      const a1 = screenAim + half;
      const x0 = pt.x + Math.cos(a0) * radius;
      const y0 = pt.y + Math.sin(a0) * radius;
      const x1 = pt.x + Math.cos(a1) * radius;
      const y1 = pt.y + Math.sin(a1) * radius;
      const large = arcDeg > 180 ? 1 : 0;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'd',
        'M ' +
          pt.x +
          ' ' +
          pt.y +
          ' L ' +
          x0 +
          ' ' +
          y0 +
          ' A ' +
          radius +
          ' ' +
          radius +
          ' 0 ' +
          large +
          ' 1 ' +
          x1 +
          ' ' +
          y1 +
          ' Z'
      );
      path.setAttribute('fill', rawRadius > radius ? 'none' : 'rgba(88, 166, 255, 0.22)');
      path.setAttribute('stroke', 'rgba(88, 166, 255, 0.65)');
      path.setAttribute('stroke-width', String(sw));
      svg.appendChild(path);
    } else if (arcDeg >= 360) {
      const circle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      circle.setAttribute('cx', String(pt.x));
      circle.setAttribute('cy', String(pt.y));
      circle.setAttribute('r', String(radius));
      circle.setAttribute('fill', rawRadius > radius ? 'none' : 'rgba(88, 166, 255, 0.12)');
      circle.setAttribute('stroke', 'rgba(88, 166, 255, 0.45)');
      circle.setAttribute('stroke-width', String(sw));
      circle.setAttribute('stroke-dasharray', 3 * strokeScale + ' ' + 2 * strokeScale);
      svg.appendChild(circle);
    }

    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', String(pt.x));
    line.setAttribute('y1', String(pt.y));
    line.setAttribute('x2', String(tipX));
    line.setAttribute('y2', String(tipY));
    line.setAttribute('stroke', '#58a6ff');
    line.setAttribute('stroke-width', String(1.4 * strokeScale));
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);

    const head = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    const left = screenAim + Math.PI * 0.8;
    const right = screenAim - Math.PI * 0.8;
    head.setAttribute(
      'points',
      tipX +
        ',' +
        tipY +
        ' ' +
        (tipX + Math.cos(left) * headLen) +
        ',' +
        (tipY + Math.sin(left) * headLen) +
        ' ' +
        (tipX + Math.cos(right) * headLen) +
        ',' +
        (tipY + Math.sin(right) * headLen)
    );
    head.setAttribute('fill', '#58a6ff');
    svg.appendChild(head);

    const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    dot.setAttribute('cx', String(pt.x));
    dot.setAttribute('cy', String(pt.y));
    dot.setAttribute('r', String(2.2 * strokeScale));
    dot.setAttribute('fill', '#ffd700');
    svg.appendChild(dot);

    if (rangeWorld > 0) {
      // Range label pinned inside the preview frame near the tip (blocks =
      // world px / 64) so the blue gizmo reads as an actual distance even
      // when the true range overflows the small preview viewBox.
      const pad = 4 * strokeScale;
      const lx = Math.max(
        frame.cx - halfFrame + pad,
        Math.min(tipX, frame.cx + halfFrame - pad)
      );
      const ly = Math.max(
        frame.cy - halfFrame + pad,
        Math.min(tipY - 3 * strokeScale, frame.cy + halfFrame - pad)
      );
      const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      label.setAttribute('x', String(lx));
      label.setAttribute('y', String(ly));
      label.setAttribute('text-anchor', 'middle');
      label.setAttribute('fill', '#8ec5ff');
      label.setAttribute('font-size', String(9 * strokeScale));
      label.setAttribute('font-weight', '700');
      label.textContent = (rangeWorld / 64).toFixed(1) + 'u';
      svg.appendChild(label);
    }
  }

  host.appendChild(svg);
}

function highlightPivot(api, pack, artId, mountIndex, record) {
  const body = document.getElementById('editor-objects-preview-body');
  const tray = document.getElementById('editor-placed-panel');
  const hosts = [body, tray].filter(Boolean);
  for (let h = 0; h < hosts.length; h++) {
    const host = hosts[h];
    const box = host.querySelector('.editor-preview-box') || host;
    drawMountAimOverlay(box, record, pack);
    const badge = document.createElement('div');
    badge.className = 'mount-pivot-badge';
    badge.textContent = mountIndex != null ? String(mountIndex + 1) : '';
    badge.style.cssText =
      'position:absolute;top:8px;right:8px;z-index:4;min-width:22px;height:22px;' +
      'border-radius:11px;background:#2f6fed;color:#fff;font-size:12px;font-weight:700;' +
      'display:flex;align-items:center;justify-content:center;pointer-events:none;' +
      'box-shadow:0 0 0 2px rgba(47,111,237,0.35);';
    const old = host.querySelectorAll('.mount-pivot-badge');
    for (let i = 0; i < old.length; i++) old[i].remove();
    if (mountIndex != null && mountIndex >= 0) host.appendChild(badge);
  }
  void api;
  void artId;
}

function clearPivotHighlight() {
  const nodes = document.querySelectorAll('.mount-pivot-badge');
  for (let i = 0; i < nodes.length; i++) nodes[i].remove();
}

function mountEditorRow(parent, mount, index, ctx, opts) {
  const box = document.createElement('div');
  box.className = 'weapon-mount-row editor-mount-card';
  box.dataset.mountIndex = String(index);

  const head = document.createElement('div');
  head.className = 'editor-mount-card-head';
  const title = document.createElement('strong');
  title.textContent = 'Mount #' + (index + 1);
  head.appendChild(title);
  box.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'editor-mount-fields';

  const weaponSel = document.createElement('select');
  fillSelect(weaponSel, weaponChoices(ctx, mount.weaponId || ''), mount.weaponId || '');
  weaponSel.addEventListener('change', () => {
    mount.weaponId = weaponSel.value || null;
    opts.onChange();
  });
  appendLabelRow(grid, 'Weapon', weaponSel, true);

  const baseAim = document.createElement('input');
  baseAim.type = 'number';
  baseAim.step = '1';
  baseAim.value = String(mount.baseAimDeg != null ? mount.baseAimDeg : 0);
  baseAim.addEventListener('change', () => {
    mount.baseAimDeg = Number(baseAim.value) || 0;
    opts.onChange();
  });
  appendLabelRow(grid, 'Base aim (°)', baseAim, true);

  const arc = document.createElement('input');
  arc.type = 'number';
  arc.min = '0';
  arc.max = '360';
  arc.step = '1';
  arc.value = String(mount.fireArcDeg != null ? mount.fireArcDeg : 360);
  arc.addEventListener('change', () => {
    mount.fireArcDeg = Math.max(0, Math.min(360, Number(arc.value) || 360));
    opts.onChange();
  });
  appendLabelRow(grid, 'Fire arc (°)', arc, true);

  const control = document.createElement('select');
  fillSelect(
    control,
    [CONTROL_MODE.ASSIST_BOT, CONTROL_MODE.MANUAL],
    mount.controlMode || CONTROL_MODE.ASSIST_BOT
  );
  control.addEventListener('change', () => {
    mount.controlMode = control.value;
    opts.onChange();
  });
  appendLabelRow(grid, 'Control', control, true);

  const turn = document.createElement('input');
  turn.type = 'number';
  turn.min = '0';
  turn.step = '0.1';
  turn.value = String(mount.turretTurnRate != null ? mount.turretTurnRate : 4.5);
  turn.addEventListener('change', () => {
    mount.turretTurnRate = Math.max(0, Number(turn.value) || 0);
    opts.onChange();
  });
  appendLabelRow(grid, 'Turn rate (rad/s)', turn, true);

  const prio = document.createElement('select');
  const curPrio = mount.targetPriority || 'HOSTILE';
  fillSelect(prio, priorityChoices(ctx, curPrio), curPrio);
  prio.addEventListener('change', () => {
    mount.targetPriority = prio.value || 'HOSTILE';
    opts.onChange();
  });
  appendLabelRow(grid, 'Target priority', prio, true);

  box.appendChild(grid);

  const focus = () => highlightPivot(opts.api, opts.pack, opts.artId, index, opts.record);
  box.addEventListener('pointerenter', focus);
  box.addEventListener('focusin', focus);
  box.addEventListener('pointerleave', () => clearPivotHighlight());

  parent.appendChild(box);
}

/**
 * Append Multi-Pivot section for Turret / Base / Vehicle records.
 * @param {object} [opts]
 * @param {boolean} [opts.nested] When true, skip outer divider/title (parent owns Combat section).
 */
export function appendWeaponMountSection(body, record, ctx, sectionOpts) {
  const nested = !!(sectionOpts && sectionOpts.nested);
  body = (() => {
    const wrap = document.createElement('div');
    wrap.className = 'editor-weapon-mounts is-full-row';
    body.appendChild(wrap);
    return wrap;
  })();
  const pack = ctx.getPack ? ctx.getPack() : null;
  const artId = (record && record.artId) || '';
  const pivotCount = countTurretPivots(pack, artId);

  if (!nested) {
    appendDivider(body);
    const title = document.createElement('h3');
    title.className = 'editor-section-title';
    title.textContent = 'Weapon Mounts';
    body.appendChild(title);
  } else {
    const sub = document.createElement('p');
    sub.className = 'editor-note editor-mount-subtitle';
    sub.textContent = 'Mounts';
    body.appendChild(sub);
  }

  const meta = document.createElement('p');
  meta.className = 'editor-note';
  if (pivotCount === 0) {
    meta.textContent =
      'Selected Art has no Pivot_Turret / Pivot_turrent mounts — pick an artId with turret pivots, or leave mounts empty.';
  } else {
    meta.textContent =
      'Auto-scanned ' +
      pivotCount +
      '× Pivot_turrent. Legacy weaponId maps to Mount #1.';
  }
  body.appendChild(meta);

  if (pivotCount === 0) {
    record.weaponMounts = [];
    return;
  }

  // Chassis — short fields in prop grid
  const chassis = document.createElement('div');
  chassis.className = 'editor-prop-grid';

  const syncSel = document.createElement('select');
  fillSelect(
    syncSel,
    [FIRE_SYNC.SIMULTANEOUS, FIRE_SYNC.STAGGERED],
    record.fireSyncMode || FIRE_SYNC.SIMULTANEOUS
  );
  syncSel.addEventListener('change', () => {
    record.fireSyncMode = syncSel.value;
    touch(ctx, false);
  });
  appendLabelRow(chassis, 'Fire sync', syncSel, true);

  const inf = document.createElement('input');
  inf.type = 'checkbox';
  inf.checked = !!record.infiniteAmmo;
  inf.addEventListener('change', () => {
    record.infiniteAmmo = !!inf.checked;
    touch(ctx, false);
  });
  appendLabelRow(chassis, 'Infinite ammo', inf, true);

  body.appendChild(chassis);

  const mounts = normalizeWeaponMounts(record, pivotCount);

  const idKey = record.id || artId || 'anon';
  let mode = editModeById[idKey] || (pivotCount > 1 ? 'shared' : 'per');
  if (pivotCount <= 1) mode = 'per';

  if (pivotCount > 1) {
    const modeBar = document.createElement('div');
    modeBar.className = 'editor-mount-mode-bar';
    const sharedBtn = document.createElement('button');
    sharedBtn.type = 'button';
    sharedBtn.textContent = 'Shared';
    sharedBtn.className = mode === 'shared' ? 'is-on' : '';
    const perBtn = document.createElement('button');
    perBtn.type = 'button';
    perBtn.textContent = 'Per-Mount';
    perBtn.className = mode === 'per' ? 'is-on' : '';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Copy #1 to All';
    sharedBtn.addEventListener('click', () => {
      editModeById[idKey] = 'shared';
      copyMountZeroToAll(record);
      touch(ctx, true);
    });
    perBtn.addEventListener('click', () => {
      editModeById[idKey] = 'per';
      touch(ctx, true);
    });
    copyBtn.addEventListener('click', () => {
      copyMountZeroToAll(record);
      touch(ctx, true);
    });
    modeBar.appendChild(sharedBtn);
    modeBar.appendChild(perBtn);
    modeBar.appendChild(copyBtn);
    body.appendChild(modeBar);
  }

  const refreshOverlay = () => {
    const bodyPrev = document.getElementById('editor-objects-preview-body');
    const tray = document.getElementById('editor-placed-panel');
    const hosts = [bodyPrev, tray].filter(Boolean);
    for (let h = 0; h < hosts.length; h++) {
      const box = hosts[h].querySelector('.editor-preview-box') || hosts[h];
      drawMountAimOverlay(box, record, pack);
    }
  };

  const onChange = () => {
    if (mode === 'shared' && pivotCount > 1) {
      copyMountZeroToAll(record);
    }
    record.weaponId = primaryWeaponId(record);
    normalizeWeaponMounts(record, pivotCount);
    touch(ctx, false);
    refreshOverlay();
  };

  const opts = {
    onChange,
    api: ctx,
    pack,
    artId,
    record,
  };

  const mountsGrid = document.createElement('div');
  mountsGrid.className = 'editor-mount-list';
  if (mode === 'shared' && pivotCount > 1) {
    mounts[0] = createEmptyMount(mounts[0]);
    mountEditorRow(mountsGrid, mounts[0], 0, ctx, opts);
    body.appendChild(mountsGrid);
    const hint = document.createElement('p');
    hint.className = 'editor-note';
    hint.textContent = 'Shared: edits apply to all ' + pivotCount + ' mounts.';
    body.appendChild(hint);
  } else {
    for (let i = 0; i < mounts.length; i++) {
      mountEditorRow(mountsGrid, mounts[i], i, ctx, opts);
    }
    body.appendChild(mountsGrid);
  }

  // Paint aim/arc overlay into Live Preview after layout.
  requestAnimationFrame(refreshOverlay);
}

function touch(ctx, structural) {
  if (ctx.touch) ctx.touch(!!structural);
}

function appendDivider(body) {
  const hr = document.createElement('hr');
  hr.className = 'editor-divider';
  body.appendChild(hr);
}
