/**
 * Multi-Pivot weaponMounts schema (Block / Turret / Base / Vehicle).
 * Legacy single weaponId → weaponMounts[0] for backward compatibility.
 */

export const FIRE_SYNC = Object.freeze({
  SIMULTANEOUS: 'simultaneous',
  STAGGERED: 'staggered',
});

export const CONTROL_MODE = Object.freeze({
  ASSIST_BOT: 'ASSIST_BOT',
  MANUAL: 'MANUAL',
});

/** Mount target-priority presets (also valid entries for unit targetPriorityList). */
export const TARGET_PRIORITY_PRESETS = Object.freeze([
  'HOSTILE',
  'CLOSEST',
  'STRONGEST',
  'WEAKEST',
  'PLAYER',
  'VEHICLE',
  'STRUCTURE',
]);

function normalizeTargetPriority(raw) {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (!value) return 'HOSTILE';
  if (TARGET_PRIORITY_PRESETS.indexOf(value) >= 0) return value;
  return value;
}

/** @returns {object} */
export function createEmptyMount(partial) {
  const p = partial || {};
  return {
    weaponId: p.weaponId != null && p.weaponId !== '' ? p.weaponId : null,
    baseAimDeg: p.baseAimDeg != null ? Number(p.baseAimDeg) || 0 : 0,
    fireArcDeg: p.fireArcDeg != null ? Number(p.fireArcDeg) || 360 : 360,
    controlMode:
      p.controlMode === CONTROL_MODE.MANUAL
        ? CONTROL_MODE.MANUAL
        : CONTROL_MODE.ASSIST_BOT,
    targetPriority: normalizeTargetPriority(p.targetPriority),
    turretTurnRate:
      p.turretTurnRate != null ? Number(p.turretTurnRate) || 0 : 4.5,
  };
}

/** First armed mount weapon id (legacy readers). */
export function primaryWeaponId(record) {
  if (!record) return null;
  const mounts = record.weaponMounts;
  if (Array.isArray(mounts)) {
    for (let i = 0; i < mounts.length; i++) {
      const id = mounts[i] && mounts[i].weaponId;
      if (id) return id;
    }
  }
  return record.weaponId || null;
}

/**
 * Ensure weaponMounts length === pivotCount; seed from legacy weaponId.
 * Also syncs chassis fields + record.weaponId mirror.
 * @param {object} record
 * @param {number} pivotCount
 * @returns {object[]}
 */
export function normalizeWeaponMounts(record, pivotCount) {
  if (!record || typeof record !== 'object') return [];
  const n = Math.max(0, pivotCount | 0);
  let mounts = Array.isArray(record.weaponMounts) ? record.weaponMounts.slice() : [];

  // Legacy: single weaponId → mount[0]
  if ((!mounts.length || mounts.every((m) => !m || !m.weaponId)) && record.weaponId) {
    if (!mounts.length) mounts = [createEmptyMount({ weaponId: record.weaponId })];
    else mounts[0] = createEmptyMount(Object.assign({}, mounts[0], { weaponId: record.weaponId }));
  }

  if (n === 0) {
    // No pivots on selected art — do not invent Mount #1 rows.
    record.weaponMounts = [];
    return [];
  }

  while (mounts.length < n) {
    const seed =
      mounts[0] && mounts[0].weaponId
        ? createEmptyMount({
            weaponId: null,
            baseAimDeg: mounts[0].baseAimDeg,
            fireArcDeg: mounts[0].fireArcDeg,
            controlMode: mounts[0].controlMode,
            targetPriority: mounts[0].targetPriority,
            turretTurnRate: mounts[0].turretTurnRate,
          })
        : createEmptyMount();
    mounts.push(seed);
  }
  if (mounts.length > n) mounts = mounts.slice(0, n);

  for (let i = 0; i < mounts.length; i++) {
    mounts[i] = createEmptyMount(mounts[i] || {});
  }

  record.weaponMounts = mounts;
  if (record.fireSyncMode !== FIRE_SYNC.STAGGERED) {
    record.fireSyncMode = FIRE_SYNC.SIMULTANEOUS;
  }
  if (typeof record.infiniteAmmo !== 'boolean') {
    record.infiniteAmmo = !!record.infiniteAmmo;
  }
  // Mirror for old code paths.
  record.weaponId = primaryWeaponId(record) || null;
  return mounts;
}

/** Chassis + mounts blob for runtime spawn. */
export function turretLoadoutFromRecord(record, pivotCount) {
  const mounts = normalizeWeaponMounts(record || {}, pivotCount);
  return {
    weaponId: primaryWeaponId(record),
    weaponMounts: mounts.map((m) => createEmptyMount(m)),
    fireSyncMode:
      record && record.fireSyncMode === FIRE_SYNC.STAGGERED
        ? FIRE_SYNC.STAGGERED
        : FIRE_SYNC.SIMULTANEOUS,
    infiniteAmmo: !!(record && record.infiniteAmmo),
    detectRadius: record && record.detectRadius != null ? record.detectRadius : undefined,
  };
}

/** Shared → copy mount 0 fields onto every mount (keeps per-index slots). */
export function copyMountZeroToAll(record) {
  if (!record || !Array.isArray(record.weaponMounts) || !record.weaponMounts.length) {
    return;
  }
  const src = createEmptyMount(record.weaponMounts[0]);
  for (let i = 1; i < record.weaponMounts.length; i++) {
    record.weaponMounts[i] = createEmptyMount(src);
  }
  record.weaponId = primaryWeaponId(record);
}

export function hostHasAnyMountWeapon(host) {
  if (!host) return false;
  if (primaryWeaponId(host)) return true;
  return !!(host.weaponId);
}
