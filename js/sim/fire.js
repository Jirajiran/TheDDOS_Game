import { playSfx, playWeaponSfx } from '../audio/sfx.js';
import { ActionType } from '../player/actions.js';
import {
  tryProjectileExplosion,
} from '../combat/areaTriggers.js';
import {
  GAME_PACK,
  L3_SIZE,
  PATH_SIZE,
  TEAM,
  defaultProjectileHitMask,
  deriveCollisionLayer,
  getBlockPierceCost,
  getEntityPierceCost,
  getPierceUnitBudget,
  getWeaponDef,
  layerHitsMask,
} from '../config.js';
import { resolveDamage } from '../defs/damageResolver.js';
import {
  getActiveSlot,
  equipArmorOnUnit,
  equipShieldOnUnit,
  ejectBrokenWearShield,
  isArmorSlot,
  isBackpackSlot,
  isShieldSlot,
} from '../player/inventory.js';
import { tryEquipBackpackFromSlot } from './drops.js';
import {
  blockProjectileSolid,
  worldToL3,
} from '../world/occupancy.js';
import {
  acquireProjectile,
  deactivateProjectileAt,
} from '../world/pools.js';
import {
  applyPendingBulletHits,
  ensureBulletHitQueues,
  queueUnitHit,
  swapBulletHitBuffers,
} from './bulletHits.js';
import { isHostileTeam } from '../ai/senseIndex.js';
import {
  clearReloadVisual,
  cutUnitVisualAction,
  getUnitArm1PivotWorld,
  shotVisualAction,
} from '../view/unitVisual.js';
import {
  absorbDamageWithShield,
  segmentHitsShield,
} from '../combat/shield.js';
import {
  beginReload,
  canFireAmmo,
  consumeAmmoForShot,
} from '../combat/weapons.js';
import {
  applyDamageToBlock,
  getBlock,
} from './block.js';
import {
  segmentHitsCircle,
} from './geom.js';
import {
  clearAmmoReload,
  getUnitWeaponAmmo,
  playerReloadOpts,
} from './reload.js';
import {
  applyDamageToUnit,
  getPlayerUnit,
} from './unit.js';
import {
  applyDamageToVehicle,
  findVehicleById,
  flushVehicleDriverDamage,
  vehicleAabb,
  vehicleAnchorWorld,
  vehicleTurretArmed,
  VehicleTurretMode,
} from './vehicle.js';
import { normalizeAngle, turretAlignedForFire } from './vehicleDrive.js';
import { blockTurretWorldPoints } from '../view/blockArt.js';
import { getVehicleAnchors } from '../view/vehicleArt.js';
import { getWeaponFirePivot } from '../view/weaponBtnArt.js';
import { BULLET_ART_IDS } from '../assets/closedCatalog.js';
import {
  createEmptyMount,
  FIRE_SYNC,
  primaryWeaponId,
} from '../editor/weaponMounts.js';

/** SizeView-local Pivot_Fire → world offset (same facing contract as held-gun draw). */
function firePivotWorldDelta(weapon, aimRad) {
  if (!weapon) return null;
  const local =
    getWeaponFirePivot(weapon.id) ||
    (weapon.artId ? getWeaponFirePivot(weapon.artId) : null) ||
    (weapon.mountArtId ? getWeaponFirePivot(weapon.mountArtId) : null);
  if (!local || !Number.isFinite(local.x) || !Number.isFinite(local.y)) {
    return null;
  }
  const packOff =
    GAME_PACK.unitVisualFacingOffsetRad != null
      ? GAME_PACK.unitVisualFacingOffsetRad
      : -Math.PI / 2;
  const ang = (typeof aimRad === 'number' ? aimRad : 0) + packOff;
  const scale = L3_SIZE / 64;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  return {
    x: (local.x * cos - local.y * sin) * scale,
    y: (local.x * sin + local.y * cos) * scale,
  };
}

/** Projectile art from weapon data — never by weapon id whitelist. */
function resolveBulletArtId(weapon) {
  if (!weapon) return null;
  if (weapon.projectileMode === 'CONTINUOUS_BEAM') return null;
  const raw =
    typeof weapon.bulletArtId === 'string' ? weapon.bulletArtId.trim() : '';
  if (raw && BULLET_ART_IDS.indexOf(raw) >= 0) return raw;
  if (raw) return raw;
  // Closed-catalog defaults by damage kind (pack should set bulletArtId explicitly).
  if (weapon.damageType === 'EXPLOSION') return 'Bullet_Rpg';
  return 'Bullet_Tracer_1';
}
export function pelletAimOffsetRad(match, unit, pelletIndex, spreadRad, simTime) {
  const tick = Math.floor(((simTime != null ? simTime : match.simTime) || 0) * 60);
  let h =
    (((unit.id | 0) + 1) * 73856093) ^
    (tick * 19349663) ^
    ((pelletIndex | 0) * 83492791);
  h = (h >>> 0) % 10000;
  return (h / 10000 - 0.5) * spreadRad;
}

export function playShotingVisual(unit, match) {
  cutUnitVisualAction(
    unit,
    shotVisualAction(unit, match),
    GAME_PACK.unitVisualShotingSec != null
      ? GAME_PACK.unitVisualShotingSec
      : 0.12
  );
}

/** Spawn pellet volley for one shot action (does not consume ammo / cooldown). */

export function spawnShotVolley(match, unit, weapon, aimRad, simTime) {
  const time = simTime != null ? simTime : match.simTime;
  const pellets = Math.max(1, weapon.pelletCount || 1);
  const spread = ((weapon.spreadDeg || 0) * Math.PI) / 180;
  for (let p = 0; p < pellets; p++) {
    const offset =
      pellets === 1
        ? pelletAimOffsetRad(match, unit, p, spread * 0.35, time)
        : pelletAimOffsetRad(match, unit, p, spread, time);
    spawnProjectile(match, unit, weapon, aimRad + offset);
  }
}

function muzzleLeadOf(weapon) {
  const v = weapon && weapon.muzzleLeadSec;
  return typeof v === 'number' && v > 0 ? v : 0;
}

function scheduleUnitVolley(match, unit, weapon, aimRad) {
  const simTime = match.simTime || 0;
  const lead = muzzleLeadOf(weapon);
  if (lead <= 0) {
    spawnShotVolley(match, unit, weapon, aimRad, simTime);
    return;
  }
  const q = unit.muzzleQueue;
  if (!q) {
    spawnShotVolley(match, unit, weapon, aimRad, simTime);
    return;
  }
  for (let i = 0; i < q.length; i++) {
    if (q[i].active) continue;
    q[i].active = true;
    q[i].t = lead;
    q[i].aimRad = aimRad;
    q[i].weaponId = weapon.id;
    q[i].simTime = simTime;
    return;
  }
  spawnShotVolley(match, unit, weapon, aimRad, simTime);
}

function turretOwnerAt(block, point, index) {
  return {
    id: -(block.id * 100 + (index | 0)),
    x: point.x,
    y: point.y,
    radius: Math.min(block.w, block.h) * 0.35,
    team: block.team != null ? block.team : TEAM.PLAYER,
    fromTurret: true,
    sourceBlockId: block.id,
  };
}

function ensureHostMounts(host) {
  if (!host) return [];
  let mounts = Array.isArray(host.weaponMounts) ? host.weaponMounts : null;
  if (!mounts || !mounts.length) {
    const wid = host.weaponId || null;
    mounts = wid ? [createEmptyMount({ weaponId: wid })] : [];
    host.weaponMounts = mounts;
  }
  if (!Array.isArray(host.mountRuntime)) host.mountRuntime = [];
  while (host.mountRuntime.length < mounts.length) {
    host.mountRuntime.push({
      aimRad:
        typeof host.turretAimRad === 'number' ? host.turretAimRad : 0,
      targetAimRad:
        typeof host.turretTargetAimRad === 'number'
          ? host.turretTargetAimRad
          : 0,
      fireCooldown: 0,
    });
  }
  return mounts;
}

function clampAimToMountArc(aimRad, mount, hullFacingRad) {
  const arc =
    mount && mount.fireArcDeg != null ? Number(mount.fireArcDeg) : 360;
  if (!(arc < 360)) return aimRad;
  const base =
    (hullFacingRad || 0) +
    ((mount && mount.baseAimDeg != null ? Number(mount.baseAimDeg) : 0) *
      Math.PI) /
      180;
  const half = (Math.max(0, arc) * 0.5 * Math.PI) / 180;
  let d = normalizeAngle(aimRad - base);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  if (d > half) d = half;
  if (d < -half) d = -half;
  return base + d;
}

function mountAimOf(host, index) {
  const rt = host.mountRuntime && host.mountRuntime[index];
  if (rt && typeof rt.aimRad === 'number') return rt.aimRad;
  if (typeof host.turretAimRad === 'number') return host.turretAimRad;
  return 0;
}

function fireOneMountShot(match, host, point, index, weapon, aim, ownerFactory) {
  const delta = firePivotWorldDelta(weapon, aim);
  const muzzle = delta
    ? { x: point.x + delta.x, y: point.y + delta.y }
    : point;
  const owner = ownerFactory(host, muzzle, index);
  if (weapon.projectileMode === 'CONTINUOUS_BEAM') {
    if (ownerHasActiveBeam(match, owner.id, host.id != null ? host.id : -1)) {
      return false;
    }
    spawnBeam(match, owner, weapon, aim);
  } else {
    spawnProjectile(match, owner, weapon, aim);
  }
  return true;
}

/** Fire armed mounts (simultaneous or staggered). */
function spawnMountVolley(match, host, points, ownerFactory, opts) {
  const mounts = ensureHostMounts(host);
  const sync =
    host.fireSyncMode === FIRE_SYNC.STAGGERED
      ? FIRE_SYNC.STAGGERED
      : FIRE_SYNC.SIMULTANEOUS;
  const onlyIndex = opts && typeof opts.mountIndex === 'number' ? opts.mountIndex : -1;
  const sharedAim = opts && typeof opts.aimRad === 'number' ? opts.aimRad : null;
  let fired = 0;
  let maxCd = 0;
  const n = Math.max(points.length, mounts.length);
  for (let i = 0; i < n; i++) {
    if (onlyIndex >= 0 && i !== onlyIndex) continue;
    const mount = mounts[i] || mounts[0];
    const weaponId = (mount && mount.weaponId) || (i === 0 ? host.weaponId : null);
    if (!weaponId) continue;
    const weapon = getWeaponDef(weaponId);
    if (!weapon) continue;
    const point = points[i] || points[0];
    if (!point) continue;
    if (sync === FIRE_SYNC.STAGGERED) {
      const rt = host.mountRuntime[i];
      if (rt && rt.fireCooldown > 0) continue;
    }
    const aim =
      sharedAim != null
        ? clampAimToMountArc(sharedAim, mount, opts && opts.hullFacingRad)
        : clampAimToMountArc(mountAimOf(host, i), mount, opts && opts.hullFacingRad);
    if (fireOneMountShot(match, host, point, i, weapon, aim, ownerFactory)) {
      fired += 1;
      const cd =
        weapon.projectileMode === 'CONTINUOUS_BEAM'
          ? (weapon.beamDurationSec || 0) + (weapon.cooldownSec || 0)
          : weapon.cooldownSec || 0.4;
      if (cd > maxCd) maxCd = cd;
      if (sync === FIRE_SYNC.STAGGERED && host.mountRuntime[i]) {
        host.mountRuntime[i].fireCooldown = cd;
      }
      if (host.mountRuntime[i]) {
        host.mountRuntime[i].aimRad = aim;
      }
    }
  }
  if (fired > 0) {
    if (sync === FIRE_SYNC.SIMULTANEOUS) host.fireCooldown = maxCd;
    host.turretAimRad =
      host.mountRuntime[0] && typeof host.mountRuntime[0].aimRad === 'number'
        ? host.mountRuntime[0].aimRad
        : host.turretAimRad;
    match.stats.shotsFired += fired;
    const sfxId = primaryWeaponId(host) || host.weaponId;
    if (sfxId) playWeaponSfx(sfxId);
  }
  return fired;
}

/** One shared weaponId — Pivot_turrent mount + Pivot_Fire muzzle (same as unit gun). */
function spawnTurretVolley(match, block, weapon, aim) {
  // Legacy single-weapon path still used by delayed muzzle lead.
  const points = blockTurretWorldPoints(block);
  const delta = firePivotWorldDelta(weapon, aim);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const muzzle = delta
      ? { x: p.x + delta.x, y: p.y + delta.y }
      : p;
    spawnProjectile(match, turretOwnerAt(block, muzzle, i), weapon, aim);
  }
}

function releaseTurretShot(match, block) {
  const weapon = getWeaponDef(block.muzzleWeaponId);
  block.muzzlePending = false;
  if (!weapon || !block.alive) return;
  spawnTurretVolley(match, block, weapon, block.muzzleAimRad);
}

function scheduleTurretShot(match, block, weapon, aim) {
  const lead = muzzleLeadOf(weapon);
  if (lead <= 0) {
    spawnTurretVolley(match, block, weapon, aim);
    return;
  }
  if (block.muzzlePending) releaseTurretShot(match, block);
  block.muzzlePending = true;
  block.muzzleLeadT = lead;
  block.muzzleAimRad = aim;
  block.muzzleWeaponId = weapon.id;
  block.muzzleSimTime = match.simTime || 0;
}

export function clearUnitBurst(unit) {
  if (!unit) return;
  unit.burstRemaining = 0;
  unit.burstIntervalT = 0;
}

export function unitWeaponBusy(match, unit) {
  if (!unit) return false;
  if ((unit.burstRemaining | 0) > 0) return true;
  return ownerHasActiveBeam(match, unit.id, -1);
}

export function hotbarSwitchDelaySec() {
  const d = GAME_PACK.hotbarSwitchDelaySec;
  const v = typeof d === 'number' ? d : 0.1;
  return Math.min(0.1, Math.max(0, v));
}

export function commitHotbarSlot(match, unit, slotIndex, isPlayer) {
  const slot = slotIndex | 0;
  if (isPlayer) {
    if ((match.activeHotbar | 0) !== slot) {
      clearAmmoReload(getActiveSlot(match.inventory, match.activeHotbar));
      clearReloadVisual(unit);
      try {
        import('../audio/sfx.js').then((m) => m.playUiSelect && m.playUiSelect());
      } catch (_) {
        /* sfx optional */
      }
    }
    match.activeHotbar = slot;
    match.pendingHotbar = -1;
    match.hotbarSwitchT = 0;
    const s = getActiveSlot(match.inventory, match.activeHotbar);
    if (isBackpackSlot(s)) tryEquipBackpackFromSlot(match, match.activeHotbar);
  } else if (unit && unit.inventory) {
    if ((unit.activeHotbar | 0) !== slot) {
      clearAmmoReload(getActiveSlot(unit.inventory, unit.activeHotbar));
      clearAmmoReload(unit);
      clearReloadVisual(unit);
    }
    unit.activeHotbar = slot;
    unit.pendingHotbar = -1;
    unit.hotbarSwitchT = 0;
    const s = getActiveSlot(unit.inventory, unit.activeHotbar);
    if (isArmorSlot(s)) equipArmorOnUnit(unit, s.itemId);
    if (isShieldSlot(s)) equipShieldOnUnit(unit, s.itemId);
  }
}

export function markHotbarFireLock(match, unit) {
  const t = hotbarSwitchDelaySec();
  if (t <= 0) return;
  if (unit && unit.role === 'player') match.hotbarFireLockT = t;
  else if (unit) unit.hotbarFireLockT = t;
}

export function queueHotbarSelect(match, unit, slotIndex, isPlayer) {
  if (unitWeaponBusy(match, unit)) return;
  // 0.1s delay only after a shot (fire lock) — not merely for holding a weapon.
  const lock = isPlayer
    ? match.hotbarFireLockT || 0
    : (unit && unit.hotbarFireLockT) || 0;
  if (lock <= 0) {
    commitHotbarSlot(match, unit, slotIndex, isPlayer);
    return;
  }
  if (isPlayer) {
    match.pendingHotbar = slotIndex | 0;
    match.hotbarSwitchT = lock;
  } else {
    unit.pendingHotbar = slotIndex | 0;
    unit.hotbarSwitchT = lock;
  }
}

export function tickHotbarSwitches(match, dt) {
  match.hotbarFireLockT = Math.max(0, (match.hotbarFireLockT || 0) - dt);
  const player = getPlayerUnit(match);
  if (match.pendingHotbar >= 0) {
    if (player && unitWeaponBusy(match, player)) {
      // Hold timer while burst/beam locks switch.
    } else {
      match.hotbarSwitchT = Math.max(0, (match.hotbarSwitchT || 0) - dt);
      if (match.hotbarSwitchT <= 0 && (match.hotbarFireLockT || 0) <= 0) {
        commitHotbarSlot(match, player, match.pendingHotbar, true);
      }
    }
  }
  const units = match.pools.units;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.active) continue;
    u.hotbarFireLockT = Math.max(0, (u.hotbarFireLockT || 0) - dt);
    if (!u.inventory || u.pendingHotbar < 0) continue;
    if (unitWeaponBusy(match, u)) continue;
    u.hotbarSwitchT = Math.max(0, (u.hotbarSwitchT || 0) - dt);
    if (u.hotbarSwitchT <= 0 && (u.hotbarFireLockT || 0) <= 0) {
      commitHotbarSlot(match, u, u.pendingHotbar, false);
    }
  }
}

function fireAmmoOpts(match, unit) {
  return {
    role: unit && unit.role,
    botInfiniteAmmo: !!(
      match &&
      match.mapRules &&
      match.mapRules.botInfiniteAmmo
    ),
  };
}

export function fireProjectileShot(match, unit, weapon, ammo, playSound) {
  const opts = fireAmmoOpts(match, unit);
  const consumed = consumeAmmoForShot(ammo, weapon, opts);
  if (!consumed && !ignoresMag(weapon, opts)) return false;
  scheduleUnitVolley(match, unit, weapon, unit.aimRad);
  match.stats.shotsFired += 1;
  playShotingVisual(unit, match);
  if (playSound) playWeaponSfx(weapon.id);
  return true;
}

function ignoresMag(weapon, opts) {
  if (weapon && weapon.infiniteAmmo) return true;
  if (opts && opts.botInfiniteAmmo && opts.role && opts.role !== 'player') {
    return true;
  }
  return false;
}

export function tryFire(match, unit) {
  // Unarmed (empty hotbar / unit.weaponId null) → no shot, sfx, or muzzle FX.
  const { weapon, ammo } = getUnitWeaponAmmo(match, unit);
  if (!weapon) return;
  if ((unit.burstRemaining | 0) > 0) return;
  if (unit.fireCooldown > 0) return;
  const opts = fireAmmoOpts(match, unit);
  if (!canFireAmmo(ammo, weapon, opts)) {
    if (
      !ignoresMag(weapon, opts) &&
      ammo &&
      ammo.ammoInMag <= 0 &&
      ammo.mags > 0
    ) {
      const reloadOpts =
        unit.role === 'player' ? playerReloadOpts(match, weapon) : null;
      beginReload(ammo, weapon, reloadOpts);
    }
    return;
  }

  if (weapon.projectileMode === 'CONTINUOUS_BEAM') {
    if (!ignoresMag(weapon, opts)) {
      const consumed = consumeAmmoForShot(ammo, weapon, opts);
      if (!consumed) return;
    }
    // No stacking: fireCooldown covers beamDuration then cooldownSec.
    if (ownerHasActiveBeam(match, unit.id, -1)) return;
    spawnBeam(match, unit, weapon, unit.aimRad);
    const duration = weapon.beamDurationSec || 0;
    unit.fireCooldown = duration + (weapon.cooldownSec || 0);
    match.stats.shotsFired += 1;
    playShotingVisual(unit, match);
    playWeaponSfx(weapon.id);
    markHotbarFireLock(match, unit);
    return;
  }

  if (!fireProjectileShot(match, unit, weapon, ammo, true)) return;
  markHotbarFireLock(match, unit);

  const burst = Math.max(1, weapon.burstCount || 1);
  if (burst > 1) {
    unit.burstRemaining = burst - 1;
    unit.burstIntervalT =
      typeof weapon.burstIntervalSec === 'number'
        ? weapon.burstIntervalSec
        : 0.06;
    // Block new FIRE until sequential burst finishes.
    unit.fireCooldown = 1e6;
  } else {
    clearUnitBurst(unit);
    unit.fireCooldown = weapon.cooldownSec || 0;
  }
}

export function tickWeaponBursts(match, dt) {
  const units = match.pools.units;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit.active || (unit.burstRemaining | 0) <= 0) continue;
    const { weapon, ammo } = getUnitWeaponAmmo(match, unit);
    if (!weapon) {
      clearUnitBurst(unit);
      unit.fireCooldown = 0;
      continue;
    }
    unit.burstIntervalT = Math.max(0, (unit.burstIntervalT || 0) - dt);
    if (unit.burstIntervalT > 0) continue;

    const burstOpts = fireAmmoOpts(match, unit);
    if (!canFireAmmo(ammo, weapon, burstOpts)) {
      clearUnitBurst(unit);
      unit.fireCooldown = weapon.cooldownSec || 0;
      if (
        !ignoresMag(weapon, burstOpts) &&
        ammo &&
        ammo.ammoInMag <= 0 &&
        ammo.mags > 0
      ) {
        const reloadOpts =
          unit.role === 'player' ? playerReloadOpts(match, weapon) : null;
        beginReload(ammo, weapon, reloadOpts);
      }
      continue;
    }

    if (!fireProjectileShot(match, unit, weapon, ammo, false)) {
      clearUnitBurst(unit);
      unit.fireCooldown = weapon.cooldownSec || 0;
      continue;
    }

    unit.burstRemaining -= 1;
    if (unit.burstRemaining > 0) {
      unit.burstIntervalT =
        typeof weapon.burstIntervalSec === 'number'
          ? weapon.burstIntervalSec
          : 0.06;
      unit.fireCooldown = 1e6;
    } else {
      clearUnitBurst(unit);
      unit.fireCooldown = weapon.cooldownSec || 0;
    }
  }
}

export function tickMuzzleLead(match, dt) {
  const units = match.pools.units;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const q = unit.muzzleQueue;
    if (!q) continue;
    for (let s = 0; s < q.length; s++) {
      const slot = q[s];
      if (!slot.active) continue;
      if (!unit.active) {
        slot.active = false;
        continue;
      }
      slot.t -= dt;
      if (slot.t > 0) continue;
      const weapon = getWeaponDef(slot.weaponId);
      slot.active = false;
      if (!weapon) continue;
      spawnShotVolley(match, unit, weapon, slot.aimRad, slot.simTime);
    }
  }
  const blocks = match.blocks;
  if (!blocks) return;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block.muzzlePending) continue;
    if (!block.alive) {
      block.muzzlePending = false;
      continue;
    }
    block.muzzleLeadT -= dt;
    if (block.muzzleLeadT > 0) continue;
    releaseTurretShot(match, block);
  }
}

/** Muzzle origin: Pivot_Fire (SizeView space) when available; else arm pivot / rim. */
function unitMuzzleOrigin(owner, aimRad) {
  const cos = Math.cos(aimRad);
  const sin = Math.sin(aimRad);
  const ox = owner.x != null ? owner.x : owner.cx;
  const oy = owner.y != null ? owner.y : owner.cy;
  // Turret / vehicle pseudo-owners already sit on muzzle world point.
  if (owner && (owner.fromTurret || owner.fromVehicle)) {
    return { x: ox, y: oy };
  }
  const weaponId = owner && owner.weaponId;
  const weapon = weaponId ? getWeaponDef(weaponId) : null;
  const delta = firePivotWorldDelta(weapon, aimRad);
  if (delta && Number.isFinite(ox) && Number.isFinite(oy)) {
    return { x: ox + delta.x, y: oy + delta.y };
  }
  const piv =
    owner && owner.role !== undefined ? getUnitArm1PivotWorld(owner) : null;
  if (piv && Number.isFinite(piv.x) && Number.isFinite(piv.y)) {
    const barrel = Math.max(10, (owner.radius || 20) * 0.45);
    return { x: piv.x + cos * barrel, y: piv.y + sin * barrel };
  }
  const muzzle = (owner.radius || 20) + 2;
  return { x: ox + cos * muzzle, y: oy + sin * muzzle };
}

export function spawnProjectile(match, owner, weapon, aimRad) {
  const proj = acquireProjectile(match.pools);
  if (!proj) return null;

  const cos = Math.cos(aimRad);
  const sin = Math.sin(aimRad);
  const maxRange = (weapon.maxDistancePath || 1) * PATH_SIZE;
  const speed = weapon.bulletSpeedPxSec || 400;
  const origin = unitMuzzleOrigin(owner, aimRad);

  proj.active = true;
  proj.x = origin.x;
  proj.y = origin.y;
  proj.prevX = proj.x;
  proj.prevY = proj.y;
  proj.speed = speed;
  proj.vx = cos * speed;
  proj.vy = sin * speed;
  proj.damage = weapon.baseDamage;
  proj.damageType = weapon.damageType;
  proj.ownerId = owner.id != null ? owner.id : -1;
  proj.team = owner.team != null ? owner.team : TEAM.PLAYER;
  proj.traveled = 0;
  proj.maxRange = maxRange;
  proj.radius = weapon.projectileRadius || 4;
  proj.pierceLeft = getPierceUnitBudget(weapon);
  proj.blockPierceLeft = proj.pierceLeft; // shared budget (legacy field kept in sync)
  proj.pierceConfig = weapon.pierceConfig || null;
  proj.weaponId = weapon.id;
  proj.bulletArtId = resolveBulletArtId(weapon);
  proj.bulletColor = typeof weapon.bulletColor === 'string' && weapon.bulletColor ? weapon.bulletColor : '';
  proj.targetFaction = weapon.targetFaction || 'ENEMY';
  proj.hitMask = defaultProjectileHitMask(proj.team, proj.targetFaction);
  proj.hitBlockIds = [];
  proj.fromTurret = !!owner.fromTurret;
  proj.fromVehicle = !!owner.fromVehicle;
  proj.sourceVehicleId =
    owner.sourceVehicleId != null ? owner.sourceVehicleId : -1;
  proj.sourceBlockId = owner.sourceBlockId != null ? owner.sourceBlockId : -1;
  proj.noLootOnPierce = true;
  proj.isBeam = false;
  proj.explosionRadius = weapon.explosionRadius || 0;
  proj.explosionDamage =
    weapon.explosionDamage != null ? weapon.explosionDamage : weapon.baseDamage;
  return proj;
}

export function ownerHasActiveBeam(match, ownerId, sourceBlockId) {
  if (!match.beams || !match.beams.length) return false;
  for (let i = 0; i < match.beams.length; i++) {
    const b = match.beams[i];
    if (!b.active) continue;
    if (sourceBlockId >= 0 && b.sourceBlockId === sourceBlockId) return true;
    if (sourceBlockId < 0 && b.ownerId === ownerId && !(b.sourceBlockId >= 0)) {
      return true;
    }
  }
  return false;
}

export function spawnBeam(match, owner, weapon, aimRad) {
  if (!match.beams) match.beams = [];
  const cos = Math.cos(aimRad);
  const sin = Math.sin(aimRad);
  const maxRange = (weapon.maxDistancePath || 1) * PATH_SIZE;
  const team = owner.team != null ? owner.team : TEAM.PLAYER;
  const targetFaction = weapon.targetFaction || 'ENEMY';
  const origin = unitMuzzleOrigin(owner, aimRad);
  const x0 = origin.x;
  const y0 = origin.y;
  match.beams.push({
    active: true,
    x0,
    y0,
    x1: x0 + cos * maxRange,
    y1: y0 + sin * maxRange,
    aimRad,
    maxRange,
    damage: weapon.baseDamage,
    damageType: weapon.damageType,
    team,
    targetFaction,
    hitMask: defaultProjectileHitMask(team, targetFaction),
    ownerId: owner.id != null ? owner.id : -1,
    sourceBlockId: owner.sourceBlockId != null ? owner.sourceBlockId : -1,
    fromTurret: !!owner.fromTurret,
    fromVehicle: !!owner.fromVehicle,
    sourceVehicleId:
      owner.sourceVehicleId != null ? owner.sourceVehicleId : -1,
    durationLeft: weapon.beamDurationSec || 1,
    tickAcc: 0,
    tickInterval: 0.2,
    color: weapon.color || '#ff6b9a',
    weaponId: weapon.id,
    pierceLeft: getPierceUnitBudget(weapon),
    pierceBudgetMax: getPierceUnitBudget(weapon),
  });
}

export function tryTurretFire(match, blockId, aimRad) {
  const block = getBlock(match, blockId);
  if (!block || !block.alive) return;
  const mounts = ensureHostMounts(block);
  const armed = primaryWeaponId(block) || block.weaponId;
  if (!armed && !mounts.some((m) => m && m.weaponId)) return;
  if (
    block.fireSyncMode !== FIRE_SYNC.STAGGERED &&
    block.fireCooldown > 0
  ) {
    return;
  }
  const aim =
    typeof aimRad === 'number'
      ? aimRad
      : typeof block.turretAimRad === 'number'
        ? block.turretAimRad
        : block.turretTargetAimRad || 0;
  block.turretTargetAimRad = aim;
  const points = blockTurretWorldPoints(block);
  // Multi-mount path (also covers single shared weaponId).
  if (mounts.length || points.length) {
    spawnMountVolley(match, block, points, turretOwnerAt, { aimRad: aim });
    return;
  }
  const weapon = getWeaponDef(armed);
  if (!weapon) return;
  scheduleTurretShot(match, block, weapon, aim);
  block.fireCooldown = weapon.cooldownSec;
  match.stats.shotsFired += 1;
  playWeaponSfx(weapon.id);
}

export function decideTurretActions(match) {
  const actions = [];
  const units = match.pools.units;
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;
    ensureHostMounts(b);
    const armed = primaryWeaponId(b) || b.weaponId;
    const isArmed = b.isTurret || (b.isDefeatCondition && armed);
    if (!isArmed || !armed) continue;
    if (b.fireSyncMode !== FIRE_SYNC.STAGGERED && b.fireCooldown > 0) {
      continue;
    }

    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    let best = null;
    let bestD = b.detectRadius || PATH_SIZE;
    for (let u = 0; u < units.length; u++) {
      const e = units[u];
      if (!e.active) continue;
      // Fire at hostile teams only (map hostileTo) — not a hardcoded anti-Player skip.
      if (!isHostileTeam(match, b.team, e.team)) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) continue;
    const aim = Math.atan2(best.y - cy, best.x - cx);
    b.turretTargetAimRad = aim;
    const mounts = b.weaponMounts || [];
    for (let m = 0; m < Math.max(1, mounts.length); m++) {
      const mount = mounts[m] || createEmptyMount({ weaponId: armed });
      if (mount.controlMode === 'MANUAL') continue;
      const clamped = clampAimToMountArc(aim, mount, 0);
      if (b.mountRuntime[m]) b.mountRuntime[m].targetAimRad = clamped;
    }
    actions.push({
      type: ActionType.FIRE,
      turretBlockId: b.id,
      aimRad: aim,
    });
  }
  return actions.concat(decideVehicleTurretActions(match));
}

function vehicleTurretWorldPoints(vehicle) {
  const anchors = getVehicleAnchors(
    vehicle.driverUnitId != null ? 'Driven' : 'Empty'
  );
  // Pivot_turrent only — empty list if none (do not fire from seat/origin).
  const locals =
    anchors && anchors.turrets && anchors.turrets.length
      ? anchors.turrets
      : anchors && anchors.turret
        ? [anchors.turret]
        : [];
  const out = [];
  for (let i = 0; i < locals.length; i++) {
    out.push(vehicleAnchorWorld(vehicle, locals[i]));
  }
  return out;
}

function vehicleTurretOwnerAt(vehicle, point, index) {
  return {
    id: -(100000 + vehicle.id * 10 + (index | 0)),
    x: point.x,
    y: point.y,
    radius: 18,
    team: vehicle.team,
    fromTurret: true,
    fromVehicle: true,
    sourceVehicleId: vehicle.id,
  };
}

/** Fire vehicle gun — Multi-Pivot mounts (legacy shared weaponId still works). */
export function tryVehicleTurretFire(match, vehicleId, aimRad) {
  const vehicle = findVehicleById(match, vehicleId);
  if (!vehicleTurretArmed(vehicle)) return;
  ensureHostMounts(vehicle);
  if (
    vehicle.fireSyncMode !== FIRE_SYNC.STAGGERED &&
    vehicle.fireCooldown > 0
  ) {
    return;
  }
  if (typeof aimRad === 'number') {
    vehicle.turretTargetAimRad = aimRad;
  }
  // Gate FIRE until barrel slewed onto target (Idea fireTolerance).
  const want =
    typeof aimRad === 'number'
      ? aimRad
      : typeof vehicle.turretTargetAimRad === 'number'
        ? vehicle.turretTargetAimRad
        : null;
  if (want != null && !turretAlignedForFire(vehicle, want)) return;
  const aim =
    typeof vehicle.turretAimRad === 'number'
      ? vehicle.turretAimRad
      : want != null
        ? want
        : vehicle.facingRad || 0;
  const points = vehicleTurretWorldPoints(vehicle);
  spawnMountVolley(match, vehicle, points, vehicleTurretOwnerAt, {
    aimRad: aim,
    hullFacingRad: vehicle.facingRad || 0,
  });
}

/**
 * Assist bot (or AI driver): auto aim+fire while vehicle armed.
 * Player MANUAL skips auto-fire (player FIRE action handles shots).
 */
export function decideVehicleTurretActions(match) {
  const actions = [];
  const list = match.vehicles || [];
  const units = match.pools.units;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    ensureHostMounts(v);
    const armed = primaryWeaponId(v) || v.weaponId;
    if (!vehicleTurretArmed(v) || !armed) continue;
    if (v.fireSyncMode !== FIRE_SYNC.STAGGERED && v.fireCooldown > 0) continue;
    const driver = units[v.driverUnitId];
    const playerDriven = driver && driver.role === 'player';
    if (playerDriven && v.turretMode === VehicleTurretMode.MANUAL) continue;

    let best = null;
    let bestD = v.detectRadius || PATH_SIZE;
    for (let u = 0; u < units.length; u++) {
      const e = units[u];
      if (!e.active || e.hiddenInVehicle) continue;
      if (e.id === v.driverUnitId) continue;
      if (!isHostileTeam(match, v.team, e.team)) continue;
      const d = Math.hypot(e.x - v.x, e.y - v.y);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    if (!best) continue;
    const aim = Math.atan2(best.y - v.y, best.x - v.x);
    v.turretTargetAimRad = aim;
    const mounts = v.weaponMounts || [];
    for (let m = 0; m < Math.max(1, mounts.length); m++) {
      const mount = mounts[m] || createEmptyMount({ weaponId: armed });
      if (
        playerDriven &&
        (mount.controlMode === 'MANUAL' ||
          v.turretMode === VehicleTurretMode.MANUAL)
      ) {
        continue;
      }
      const clamped = clampAimToMountArc(aim, mount, v.facingRad || 0);
      if (v.mountRuntime[m]) v.mountRuntime[m].targetAimRad = clamped;
    }
    // Only emit FIRE when barrel is on target — else keep slewing.
    if (!turretAlignedForFire(v, aim)) continue;
    actions.push({
      type: ActionType.FIRE,
      vehicleId: v.id,
      aimRad: typeof v.turretAimRad === 'number' ? v.turretAimRad : aim,
    });
  }
  return actions;
}

/**
 * Distance from point to block AABB edge (0 if inside).
 * Large footprints (Gen 2×2 / Base 3×3) stay interactable when touching sides.
 */

export function updateCooldowns(match, dt) {
  const units = match.pools.units;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.active) continue;
    if (u.fireCooldown > 0) u.fireCooldown = Math.max(0, u.fireCooldown - dt);
  }
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;
    if (b.fireCooldown > 0) b.fireCooldown = Math.max(0, b.fireCooldown - dt);
    const rts = b.mountRuntime;
    if (rts) {
      for (let m = 0; m < rts.length; m++) {
        if (rts[m] && rts[m].fireCooldown > 0) {
          rts[m].fireCooldown = Math.max(0, rts[m].fireCooldown - dt);
        }
      }
    }
  }
  const vehicles = match.vehicles || [];
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (!v) continue;
    const rts = v.mountRuntime;
    if (!rts) continue;
    for (let m = 0; m < rts.length; m++) {
      if (rts[m] && rts[m].fireCooldown > 0) {
        rts[m].fireCooldown = Math.max(0, rts[m].fireCooldown - dt);
      }
    }
  }
}

export function unitMatchesFaction(unit, projectileTeam, targetFaction) {
  if (!unit || !unit.active) return false;
  if (targetFaction === 'FRIENDLY') return unit.team === projectileTeam;
  return unit.team !== projectileTeam;
}

export function entityCollisionLayer(ent) {
  if (!ent) return 0;
  if (typeof ent.collisionLayer === 'number') return ent.collisionLayer;
  return deriveCollisionLayer(ent);
}

/** Prefer hitMask; fall back to team/faction while migrating. */

export function canHitUnit(pOrBeam, unit) {
  if (!unit || !unit.active) return false;
  // Driver is hit via vehicle pierce/explosion protection, not direct body shots.
  if (unit.hiddenInVehicle) return false;
  if (pOrBeam.hitMask != null) {
    return layerHitsMask(entityCollisionLayer(unit), pOrBeam.hitMask);
  }
  return unitMatchesFaction(unit, pOrBeam.team, pOrBeam.targetFaction || 'ENEMY');
}

export function canHitBlock(pOrBeam, block) {
  if (!block || !block.alive) return false;
  if (!blockProjectileSolid(block)) return false;
  // Heal / friendly beams only target units — do not stop on placeables.
  if ((pOrBeam.targetFaction || 'ENEMY') === 'FRIENDLY') return false;
  // Wire always collides with projectiles (incl. own-team) — force fist/melee.
  if (block.isWire || block.blocksProjectiles) {
    if (pOrBeam.hitMask != null) {
      return layerHitsMask(entityCollisionLayer(block), pOrBeam.hitMask);
    }
    return true;
  }
  if (pOrBeam.hitMask != null) {
    return layerHitsMask(entityCollisionLayer(block), pOrBeam.hitMask);
  }
  // Fallback: own-team placeables are non-collision for that team's shots (harvest still hits).
  if (block.team === pOrBeam.team && !block.isHarvest) return false;
  return true;
}

export function updateProjectiles(match, dt) {
  ensureBulletHitQueues(match);
  // Frame N: resolve hits recorded on frame N-1 (deferred execution).
  applyPendingBulletHits(match, applyDamageToUnit);

  const pools = match.pools;
  const projs = pools.projectiles;
  const units = pools.units;
  let i = 0;
  while (i < (pools.projectileActiveCount | 0)) {
    const p = projs[i];

    p.prevX = p.x;
    p.prevY = p.y;
    const step = p.speed * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.traveled += step;

    if (
      p.traveled >= p.maxRange ||
      p.x < 0 ||
      p.y < 0 ||
      p.x > match.world.worldW ||
      p.y > match.world.worldH
    ) {
      if (p.explosionRadius > 0) {
        tryProjectileExplosion(match, p, {
          applyDamageToUnit,
          applyDamageToBlock,
          applyDamageToVehicle,
        });
      }
      i = deactivateProjectileAt(pools, i);
      continue;
    }

    const hits = collectProjectileSegmentHits(match, p, units);
    let pierce = p.pierceLeft | 0;
    let stopped = false;
    for (let h = 0; h < hits.length; h++) {
      const hit = hits[h];
      if (hit.kind === 'block') {
        const weapon = p.weaponId ? getWeaponDef(p.weaponId) : null;
        const cost = getBlockPierceCost(weapon, hit.block);
        applyDamageToBlock(match, hit.block, p.damage, p.damageType, {
          sourceTeam: p.team,
          damageKind: 'PROJECTILE',
          fromTurret: !!p.fromTurret,
          fromPierce: true,
          skipLoot: !!p.noLootOnPierce,
          impact: true,
        });
        if (!p.hitBlockIds) p.hitBlockIds = [];
        p.hitBlockIds.push(hit.block.id);
        if (cost > pierce) {
          stopped = true;
          break;
        }
        pierce -= cost;
        p.pierceLeft = pierce;
        p.blockPierceLeft = pierce;
        continue;
      }
      if (hit.kind === 'vehicle') {
        const cost = 2;
        applyDamageToVehicle(match, hit.vehicle, p.damage, {
          sourceTeam: p.team,
          damageKind: 'PROJECTILE',
          pierceToDriver: 0.35,
          fromTurret: !!p.fromTurret,
          impact: true,
        });
        if (cost > pierce) {
          stopped = true;
          break;
        }
        pierce -= cost;
        p.pierceLeft = pierce;
        p.blockPierceLeft = pierce;
        continue;
      }
      if (hit.kind === 'shield') {
        const unit = hit.unit;
        const abs = absorbDamageWithShield(unit, p.damage);
        if (abs.broke) ejectBrokenWearShield(match, unit);
        if (abs.absorbed > 0 && abs.leftover <= 0) playSfx('combat.hit.shield');
        if (abs.leftover > 0) {
          const dmg = scaledHitDamage(
            abs.leftover,
            p.damageType,
            unit.armorType || 'DEFAULT'
          );
          // Body damage after shield: queue for next frame.
          queueUnitHit(match, {
            targetId: unit.id,
            generation: unit.generation | 0,
            damage: dmg,
            damageType: p.damageType,
            sourceTeam: p.team,
            sourceUnitId: p.ownerId,
            fromTurret: !!p.fromTurret,
            sourceBlockId: p.sourceBlockId,
            sourceX: p.prevX,
            sourceY: p.prevY,
            skipShield: true,
          });
        }
        const cost = abs.pierceCost || (unit.shield && unit.shield.pierceCost) || 1;
        if (cost > pierce || abs.broke || abs.leftover <= 0) {
          stopped = true;
          break;
        }
        pierce -= cost;
        p.pierceLeft = pierce;
        p.blockPierceLeft = pierce;
        continue;
      }
      const unit = hit.unit;
      const cost = getEntityPierceCost(unit);
      const dmg = scaledHitDamage(
        p.damage,
        p.damageType,
        unit.armorType || 'DEFAULT'
      );
      queueUnitHit(match, {
        targetId: unit.id,
        generation: unit.generation | 0,
        damage: dmg,
        damageType: p.damageType,
        sourceTeam: p.team,
        sourceUnitId: p.ownerId,
        fromTurret: !!p.fromTurret,
        sourceBlockId: p.sourceBlockId,
        sourceX: p.prevX,
        sourceY: p.prevY,
        skipShield: false,
      });
      if (cost > pierce) {
        stopped = true;
        break;
      }
      pierce -= cost;
      p.pierceLeft = pierce;
      p.blockPierceLeft = pierce;
    }
    if (stopped) {
      if (p.explosionRadius > 0) {
        tryProjectileExplosion(match, p, {
          applyDamageToUnit,
          applyDamageToBlock,
          applyDamageToVehicle,
        });
      }
      i = deactivateProjectileAt(pools, i);
      continue;
    }
    i += 1;
  }

  // Frame N hits become pending for frame N+1.
  swapBulletHitBuffers(match);
}

function segmentHitsVehicleAabb(p, v) {
  const box = vehicleAabb(v);
  const x0 = p.prevX;
  const y0 = p.prevY;
  const x1 = p.x;
  const y1 = p.y;
  // Coarse: either endpoint inside or closest point on segment near box center within radius.
  const cx = box.x + box.w * 0.5;
  const cy = box.y + box.h * 0.5;
  const t = segmentClosestT(x0, y0, x1, y1, cx, cy);
  const px = x0 + (x1 - x0) * t;
  const py = y0 + (y1 - y0) * t;
  const nx = Math.max(box.x, Math.min(px, box.x + box.w));
  const ny = Math.max(box.y, Math.min(py, box.y + box.h));
  const rad = (p.radius || 0) + 2;
  return Math.hypot(px - nx, py - ny) <= rad;
}

function canHitVehicle(p, v) {
  if (!v || !v.active) return false;
  if (v.team != null && p.team === v.team) return false;
  // Nature (no team) can be damaged by anyone.
  return true;
}

export function collectProjectileSegmentHits(match, p, units) {
  const hits = [];
  const hitBlock = projectileHitsBlock(match, p);
  if (hitBlock) {
    const t = segmentClosestT(
      p.prevX,
      p.prevY,
      p.x,
      p.y,
      hitBlock.x + hitBlock.w * 0.5,
      hitBlock.y + hitBlock.h * 0.5
    );
    hits.push({ kind: 'block', t, block: hitBlock });
  }
  const vehicles = match.vehicles || [];
  for (let vi = 0; vi < vehicles.length; vi++) {
    const v = vehicles[vi];
    if (!canHitVehicle(p, v)) continue;
    // Never hit the hull that fired (turret / passenger) — keep weapon pipeline intact.
    if (p.sourceVehicleId != null && p.sourceVehicleId === v.id) continue;
    if (!segmentHitsVehicleAabb(p, v)) continue;
    const t = segmentClosestT(p.prevX, p.prevY, p.x, p.y, v.x, v.y);
    hits.push({ kind: 'vehicle', t, vehicle: v });
  }
  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    if (!canHitUnit(p, unit)) continue;
    const shieldHit = segmentHitsShield(
      unit,
      p.prevX,
      p.prevY,
      p.x,
      p.y,
      p.radius || 0
    );
    if (shieldHit.hit) {
      hits.push({ kind: 'shield', t: shieldHit.t, unit });
      continue;
    }
    if (
      segmentHitsCircle(
        p.prevX,
        p.prevY,
        p.x,
        p.y,
        unit.x,
        unit.y,
        unit.radius + p.radius
      )
    ) {
      const t = segmentClosestT(p.prevX, p.prevY, p.x, p.y, unit.x, unit.y);
      hits.push({ kind: 'unit', t, unit });
    }
  }
  hits.sort((a, b) => a.t - b.t);
  return hits;
}

export function segmentClosestT(x0, y0, x1, y1, px, py) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 0) return 0;
  let t = ((px - x0) * dx + (py - y0) * dy) / len2;
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  return t;
}

export function syncBeamToOwner(match, b) {
  if (b.sourceBlockId >= 0) {
    const block = getBlock(match, b.sourceBlockId);
    if (!block || !block.alive) {
      b.active = false;
      return false;
    }
    const aim =
      typeof block.turretAimRad === 'number'
        ? block.turretAimRad
        : block.turretTargetAimRad || 0;
    const ox = block.x + block.w / 2;
    const oy = block.y + block.h / 2;
    const muzzle = Math.min(block.w, block.h) * 0.35 + 2;
    b.aimRad = aim;
    b.x0 = ox + Math.cos(aim) * muzzle;
    b.y0 = oy + Math.sin(aim) * muzzle;
    return true;
  }
  if (b.ownerId >= 0 && match.pools && match.pools.units[b.ownerId]) {
    const owner = match.pools.units[b.ownerId];
    if (!owner || !owner.active) {
      b.active = false;
      return false;
    }
    const aim = owner.aimRad || 0;
    const origin = unitMuzzleOrigin(owner, aim);
    b.aimRad = aim;
    b.x0 = origin.x;
    b.y0 = origin.y;
    return true;
  }
  return true;
}

export function updateBeams(match, dt) {
  if (!match.beams || !match.beams.length) return;
  const units = match.pools.units;
  const next = [];
  for (let i = 0; i < match.beams.length; i++) {
    const b = match.beams[i];
    if (!b.active) continue;
    if (!syncBeamToOwner(match, b)) continue;

    b.durationLeft -= dt;
    if (b.durationLeft <= 0) continue;

    const tip = castBeamRay(match, b, units, false);
    b.x1 = tip.x1;
    b.y1 = tip.y1;

    b.tickAcc += dt;
    while (b.tickAcc >= b.tickInterval) {
      b.tickAcc -= b.tickInterval;
      syncBeamToOwner(match, b);
      b.pierceLeft = b.pierceBudgetMax | 0;
      const tickTip = castBeamRay(match, b, units, true);
      b.x1 = tickTip.x1;
      b.y1 = tickTip.y1;
    }
    next.push(b);
  }
  match.beams = next;
}

/**
 * Cast beam ray with shared pierce budget. Updates visual end tip.
 * @param {boolean} applyDamage — when true, apply tick damage along segment.
 */

export function castBeamRay(match, b, units, applyDamage) {
  const cos = Math.cos(b.aimRad);
  const sin = Math.sin(b.aimRad);
  const xMax = b.x0 + cos * b.maxRange;
  const yMax = b.y0 + sin * b.maxRange;
  const hits = [];

  for (let u = 0; u < units.length; u++) {
    const unit = units[u];
    if (!canHitUnit(b, unit)) continue;
    const hit = rayHitsCircle(b.x0, b.y0, xMax, yMax, unit.x, unit.y, unit.radius + 6);
    if (hit) hits.push({ kind: 'unit', t: hit.t, unit });
  }

  for (let i = 0; i < match.blocks.length; i++) {
    const block = match.blocks[i];
    if (!canHitBlock(b, block)) continue;
    const hit = rayHitsAABB(b.x0, b.y0, xMax, yMax, block.x, block.y, block.w, block.h);
    if (hit) hits.push({ kind: 'block', t: hit.t, block });
  }

  const vehicles = match.vehicles || [];
  for (let vi = 0; vi < vehicles.length; vi++) {
    const v = vehicles[vi];
    if (!canHitVehicle(b, v)) continue;
    if (b.sourceVehicleId != null && b.sourceVehicleId === v.id) continue;
    const box = vehicleAabb(v);
    const hit = rayHitsAABB(b.x0, b.y0, xMax, yMax, box.x, box.y, box.w, box.h);
    if (hit) hits.push({ kind: 'vehicle', t: hit.t, vehicle: v });
  }

  hits.sort((a, c) => a.t - c.t);

  let pierce = b.pierceLeft | 0;
  let endT = 1;
  for (let h = 0; h < hits.length; h++) {
    const hit = hits[h];
    const cost =
      hit.kind === 'block'
        ? getBlockPierceCost(b.weaponId ? getWeaponDef(b.weaponId) : null, hit.block)
        : hit.kind === 'vehicle'
          ? 2
          : getEntityPierceCost(hit.unit);

    if (applyDamage) {
      if (hit.kind === 'unit') {
        const unit = hit.unit;
        const dmg = scaledHitDamage(
          b.damage,
          b.damageType,
          unit.armorType || 'DEFAULT'
        );
        applyDamageToUnit(match, unit, dmg, {
          sourceTeam: b.team,
          sourceUnitId: b.ownerId,
          fromTurret: !!b.fromTurret,
          sourceBlockId: b.sourceBlockId,
          sourceX: b.x0,
          sourceY: b.y0,
        });
        if (dmg > 0) match.stats.damageDealt += dmg;
      } else if (hit.kind === 'vehicle') {
        applyDamageToVehicle(match, hit.vehicle, b.damage, {
          sourceTeam: b.team,
          damageKind: 'PROJECTILE',
          pierceToDriver: 0.35,
          fromTurret: !!b.fromTurret,
          impact: true,
        });
      } else {
        applyDamageToBlock(match, hit.block, b.damage, b.damageType, {
          sourceTeam: b.team,
          damageKind: 'PROJECTILE',
          fromTurret: !!b.fromTurret,
          fromPierce: true,
          skipLoot: true,
        });
      }
    }

    if (cost > pierce) {
      endT = hit.t;
      break;
    }
    pierce -= cost;
  }
  b.pierceLeft = pierce;
  return {
    x1: b.x0 + (xMax - b.x0) * endT,
    y1: b.y0 + (yMax - b.y0) * endT,
  };
}

/** Ray-circle: returns {t} in [0,1] if hit. */

export function rayHitsCircle(x0, y0, x1, y1, cx, cy, r) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const fx = x0 - cx;
  const fy = y0 - cy;
  const a = dx * dx + dy * dy;
  const bb = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;
  let disc = bb * bb - 4 * a * c;
  if (disc < 0 || a <= 0) return null;
  disc = Math.sqrt(disc);
  const t = (-bb - disc) / (2 * a);
  if (t < 0 || t > 1) return null;
  return { t };
}

/** Segment vs AABB (Liang-Barsky); returns entry {t} in [0,1]. */

export function rayHitsAABB(x0, y0, x1, y1, bx, by, bw, bh) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x0 - bx, bx + bw - x0, y0 - by, by + bh - y0];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
    } else {
      const r = q[i] / p[i];
      if (p[i] < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t0 > t1) return null;
  return { t: t0 };
}

export function projectileHitsBlock(match, p) {
  const occ = match.occupancy;
  if (!occ) return null;
  const samples = 4;
  for (let s = 0; s <= samples; s++) {
    const t = s / samples;
    const x = p.prevX + (p.x - p.prevX) * t;
    const y = p.prevY + (p.y - p.prevY) * t;
    const { gx, gy } = worldToL3(x, y);
    if (gx < 0 || gy < 0 || gx >= occ.cols || gy >= occ.rows) continue;
    const owner = occ.cells[gy * occ.cols + gx];
    if (owner < 0) continue;
    if (p.hitBlockIds && p.hitBlockIds.indexOf(owner) >= 0) continue;
    const block = getBlock(match, owner);
    if (!canHitBlock(p, block)) continue;
    return block;
  }
  return null;
}

/**
 * @param {object} [ctx]
 * @param {number} [ctx.sourceTeam]
 * @param {'TOOL'|'PROJECTILE'|'CONTACT'} [ctx.damageKind]
 * @param {boolean} [ctx.fromTurret]
 */

export function scaledHitDamage(amount, damageType, armorType) {
  if (!(amount > 0)) return amount;
  return resolveDamage({
    amount,
    damageType: damageType || 'DEFAULT',
    armorType: armorType || 'DEFAULT',
  }).hpDelta;
}
