/**
 * Objects-mode UI for Multi-Pivot weaponMounts (Shared / Per-Mount).
 */

import { countTurretPivots, listTurretPivotLocals } from './unitArt.js';
import {
  CONTROL_MODE,
  FIRE_SYNC,
  copyMountZeroToAll,
  createEmptyMount,
  normalizeWeaponMounts,
  primaryWeaponId,
} from './weaponMounts.js';

/** record.id → 'shared' | 'per' */
const editModeById = Object.create(null);

function appendLabelRow(parent, labelText, control) {
  const row = document.createElement('label');
  row.className = 'editor-fields';
  row.style.display = 'grid';
  row.style.gap = '4px';
  row.style.marginBottom = '8px';
  const span = document.createElement('span');
  span.textContent = labelText;
  row.appendChild(span);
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

function highlightPivot(api, pack, artId, mountIndex) {
  const body = document.getElementById('editor-objects-preview-body');
  const tray = document.getElementById('editor-placed-panel');
  const hosts = [body, tray].filter(Boolean);
  const pivots = listTurretPivotLocals(pack, artId);
  for (let h = 0; h < hosts.length; h++) {
    const host = hosts[h];
    let overlay = host.querySelector('.mount-pivot-overlay');
    if (!overlay) {
      overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      overlay.setAttribute('class', 'mount-pivot-overlay');
      overlay.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;';
      if (getComputedStyle(host).position === 'static') {
        host.style.position = 'relative';
      }
      host.appendChild(overlay);
    }
    overlay.replaceChildren();
    if (mountIndex == null || mountIndex < 0 || !pivots[mountIndex]) continue;
    const p = pivots[mountIndex];
    // Approximate: place a badge; precise SVG mapping varies by preview scale.
    const badge = document.createElement('div');
    badge.className = 'mount-pivot-badge';
    badge.textContent = String(mountIndex + 1);
    badge.style.cssText =
      'position:absolute;top:8px;right:8px;z-index:2;min-width:22px;height:22px;' +
      'border-radius:11px;background:#2f6fed;color:#fff;font-size:12px;font-weight:700;' +
      'display:flex;align-items:center;justify-content:center;pointer-events:none;' +
      'box-shadow:0 0 0 2px rgba(47,111,237,0.35);';
    // Remove prior badges in this host.
    const old = host.querySelectorAll('.mount-pivot-badge');
    for (let i = 0; i < old.length; i++) old[i].remove();
    host.appendChild(badge);
    void p;
  }
  if (api && typeof api.toast === 'function' && mountIndex != null) {
    /* quiet highlight — no toast spam */
  }
}

function clearPivotHighlight() {
  const nodes = document.querySelectorAll('.mount-pivot-badge, .mount-pivot-overlay');
  for (let i = 0; i < nodes.length; i++) nodes[i].remove();
}

function mountEditorRow(parent, mount, index, ctx, opts) {
  const box = document.createElement('div');
  box.className = 'weapon-mount-row';
  box.style.cssText =
    'border:1px solid #303844;border-radius:4px;padding:10px;margin-bottom:8px;background:#161b22;';
  box.dataset.mountIndex = String(index);

  const head = document.createElement('div');
  head.style.cssText =
    'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
  const title = document.createElement('strong');
  title.textContent = 'Mount #' + (index + 1);
  title.style.fontSize = '12px';
  head.appendChild(title);
  box.appendChild(head);

  const weaponSel = document.createElement('select');
  fillSelect(weaponSel, weaponChoices(ctx, mount.weaponId || ''), mount.weaponId || '');
  weaponSel.addEventListener('change', () => {
    mount.weaponId = weaponSel.value || null;
    opts.onChange();
  });
  appendLabelRow(box, 'Weapon', weaponSel);

  const baseAim = document.createElement('input');
  baseAim.type = 'number';
  baseAim.step = '1';
  baseAim.value = String(mount.baseAimDeg != null ? mount.baseAimDeg : 0);
  baseAim.addEventListener('change', () => {
    mount.baseAimDeg = Number(baseAim.value) || 0;
    opts.onChange();
  });
  appendLabelRow(box, 'Base aim (°)', baseAim);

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
  appendLabelRow(box, 'Fire arc (°)', arc);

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
  appendLabelRow(box, 'Control', control);

  const turn = document.createElement('input');
  turn.type = 'number';
  turn.min = '0';
  turn.step = '0.1';
  turn.value = String(mount.turretTurnRate != null ? mount.turretTurnRate : 4.5);
  turn.addEventListener('change', () => {
    mount.turretTurnRate = Math.max(0, Number(turn.value) || 0);
    opts.onChange();
  });
  appendLabelRow(box, 'Turn rate (rad/s)', turn);

  const prio = document.createElement('input');
  prio.type = 'text';
  prio.value = mount.targetPriority || 'HOSTILE';
  prio.addEventListener('change', () => {
    mount.targetPriority = prio.value || 'HOSTILE';
    opts.onChange();
  });
  appendLabelRow(box, 'Target priority', prio);

  const focus = () => highlightPivot(opts.api, opts.pack, opts.artId, index);
  box.addEventListener('pointerenter', focus);
  box.addEventListener('focusin', focus);
  box.addEventListener('pointerleave', () => clearPivotHighlight());

  parent.appendChild(box);
}

/**
 * Append Multi-Pivot section for Turret / Base / Vehicle records.
 */
export function appendWeaponMountSection(body, record, ctx) {
  const pack = ctx.getPack ? ctx.getPack() : null;
  const artId = (record && record.artId) || '';
  const pivotCount = countTurretPivots(pack, artId);
  const mounts = normalizeWeaponMounts(record, pivotCount);

  appendDivider(body);
  const title = document.createElement('h3');
  title.className = 'editor-section-title';
  title.textContent = 'Weapon Mounts';
  title.style.cssText = 'margin:0 0 8px;font-size:13px;color:#e6e1d6;';
  body.appendChild(title);

  const meta = document.createElement('p');
  meta.className = 'editor-note';
  meta.textContent =
    pivotCount === 0
      ? 'No Pivot_turrent on this art — mounts hidden. Chassis detect / ammo still apply if armed later.'
      : 'Auto-scanned ' +
        pivotCount +
        '× Pivot_turrent. Legacy weaponId maps to Mount #1.';
  body.appendChild(meta);

  // Chassis
  const chassis = document.createElement('div');
  chassis.style.marginBottom = '10px';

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
  appendLabelRow(chassis, 'Fire sync', syncSel);

  const inf = document.createElement('input');
  inf.type = 'checkbox';
  inf.checked = !!record.infiniteAmmo;
  inf.addEventListener('change', () => {
    record.infiniteAmmo = !!inf.checked;
    touch(ctx, false);
  });
  appendLabelRow(chassis, 'Infinite ammo', inf);

  body.appendChild(chassis);

  if (pivotCount === 0) {
    record.weaponId = primaryWeaponId(record);
    return;
  }

  const idKey = record.id || artId || 'anon';
  let mode = editModeById[idKey] || (pivotCount > 1 ? 'shared' : 'per');
  if (pivotCount === 1) mode = 'per';

  if (pivotCount > 1) {
    const modeBar = document.createElement('div');
    modeBar.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;';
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

  const onChange = () => {
    if (mode === 'shared' && pivotCount > 1) {
      copyMountZeroToAll(record);
    }
    record.weaponId = primaryWeaponId(record);
    normalizeWeaponMounts(record, pivotCount);
    touch(ctx, false);
  };

  const opts = {
    onChange,
    api: ctx,
    pack,
    artId,
  };

  if (mode === 'shared' && pivotCount > 1) {
    mounts[0] = createEmptyMount(mounts[0]);
    mountEditorRow(body, mounts[0], 0, ctx, opts);
    const hint = document.createElement('p');
    hint.className = 'editor-note';
    hint.textContent = 'Shared: edits apply to all ' + pivotCount + ' mounts.';
    body.appendChild(hint);
  } else {
    for (let i = 0; i < mounts.length; i++) {
      mountEditorRow(body, mounts[i], i, ctx, opts);
    }
  }
}

function touch(ctx, structural) {
  if (ctx.touch) ctx.touch(!!structural);
}

function appendDivider(body) {
  const hr = document.createElement('hr');
  hr.className = 'editor-divider';
  hr.style.cssText = 'border:0;border-top:1px solid #303844;margin:12px 0;';
  body.appendChild(hr);
}
