import {
  AI_EVENT_BOOSTS,
  AI_GOAL_BASE_WEIGHTS,
  AI_GOAL_TO_STAGE,
  AI_LOCAL_PATH,
  GAME_PACK,
  getBalancePack,
  L3_SIZE,
  TEAM,
  TURRET_DOGPILE_K,
  deriveCollisionLayer,
  getSenseRadiusPx,
  getUnitArchetype,
  getWeaponDef,
} from '../config.js';
import { getPlayUnitOverlay } from '../defs/registry.js';
import {
  applyEffectiveArchetypeToUnit,
  resolveEffectiveArchetype,
} from '../ai/archetypes.js';
import { claimAreaOrder, areaOrderGoal, steerAreaOrder } from './areaOrders.js';
import { playerTeamId } from '../defs/teams.js';
import {
  advanceUnitAlongChain,
  isUnitInsideSector,
  updateGeneralTarget,
} from '../ai/general.js';
import {
  applyLocalPathLayer,
  writeGeneralPathToBlackboard,
} from '../ai/local_group_manager.js';
import { territoryWalkGoal } from './territory.js';
import { marchIntoBaseChunk } from './march.js';
import { huntAreaGoal } from './huntArea.js';
import {
  equipArmorOnUnit,
  equipShieldOnUnit,
  ejectBrokenWearShield,
  getArmorDamageReduction,
  readLoadoutOrders,
} from '../player/inventory.js';
import {
  ensureMeleeSwing,
} from '../combat/meleeTools.js';
import {
  ensureUnitMorale,
  getPassiveDamageReduction,
  noteMoralePressure,
  seedMoraleFromArchetype,
} from '../combat/morale.js';
import {
  resolveUnitVsOccupancy,
} from '../world/occupancy.js';
import { resolveUnitVsVehicles } from './vehicle.js';
import {
  acquireUnit,
  clearMuzzleQueue,
  deactivateUnit,
} from '../world/pools.js';
import { pickPlayerSpawnPoint } from '../defs/spawnPolicy.js';
import {
  absorbDamageWithShield,
  seedShieldFromArchetype,
} from '../combat/shield.js';
import {
  ensureUnitSkills,
} from '../combat/skills.js';
import { ensureBlackboard, TargetKind } from '../ai/blackboard.js';
import {
  isHostileTeam,
  queryHostileInSense,
  registerSenseUnit,
  syncSenseIndexPositions,
  unregisterSenseUnit,
} from '../ai/senseIndex.js';
import { playSfx } from '../audio/sfx.js';
import { noteHitEvent } from '../ai/events.js';
import { decideUnitViaMediator } from '../ai/mediator.js';
import {
  ensureBlackboardStub,
} from '../combat/taunt.js';
import {
  canFireAmmo,
  createAmmoState,
} from '../combat/weapons.js';
import {
  applyDamageToBlock,
  getBlock,
} from './block.js';
import {
  clamp,
  pointInRectExpanded,
} from './geom.js';
import {
  tryPlace,
} from './place.js';
import {
  ensureUnitWearVisuals,
  skinGroupIdFromSheet,
  UNIT_VISUAL_ACTIONS,
} from '../view/unitVisual.js';
export function spawnPlayerNearWorldCenter(match) {
  const pack = getBalancePack();
  const { world, pools } = match;
  let u = null;
  if (match.playerUnitId >= 0) {
    u = pools.units[match.playerUnitId];
  }
  if (!u || !u.active) {
    u = acquireUnit(pools);
    if (!u) return null;
    match.playerUnitId = u.id;
  }

  resetPlayerStats(u, pack, match);
  fillHostSkinIfMissing(u, match, pack);
  const start = pickPlayerSpawnPoint(world);
  u.x = start.x;
  u.y = start.y;
  match.playerDead = false;
  match.cameraFreeFly = false;
  match.respawnTimer = 0;
  match.cameraSnapPending = true;
  registerSenseUnit(match, u);
  return u;
}

/** Host body id "PLAYER" may use menu cosmetic; any other unitId keeps its sheet look. */
function isHostPlayerBody(sheet, unitId) {
  const id = String((sheet && sheet.id) || unitId || '').toUpperCase();
  return id === 'PLAYER';
}

function fillHostSkinIfMissing(u, match, pack) {
  if (!u || u.skinGroupId) return;
  const sheet = match && match.hostUnitSheet;
  const allowMenu =
    !sheet || isHostPlayerBody(sheet, match && match.hostUnitId);
  u.skinGroupId = allowMenu
    ? (match && match.playerSkinGroupId) ||
      (pack && pack.playerDefaultSkinGroupId) ||
      'Default_skin_1'
    : skinGroupIdFromSheet(sheet);
}

export function resetPlayerStats(u, pack, match) {
  const bal = pack || getBalancePack();
  const sheet = match && match.hostUnitSheet;
  const hostId = match && match.hostUnitId;
  const playerBody = !sheet || isHostPlayerBody(sheet, hostId);
  const team = playerTeamId(match, GAME_PACK && GAME_PACK.teams);
  u.active = true;
  u.typeId = 1;
  u.team = team;
  // role player = human input seat only — body comes from Host sheet / pack unit.
  u.role = 'player';
  u.collisionLayer = deriveCollisionLayer({ team, role: 'player' });
  u.pierceCost = 1;

  if (sheet) {
    const hpLo = sheet.hpRange ? sheet.hpRange[0] : null;
    const hpHi = sheet.hpRange ? sheet.hpRange[1] : null;
    const maxHp =
      sheet.maxHp != null
        ? sheet.maxHp | 0
        : hpLo != null && hpHi != null
          ? Math.round((hpLo + hpHi) / 2)
          : playerBody
            ? bal.playerMaxHp
            : bal.enemyMaxHp;
    u.sizeScale =
      sheet.sizeScale != null
        ? Number(sheet.sizeScale)
        : sheet.isBoss
          ? 1.5
          : 1;
    u.maxHp = Math.max(1, maxHp);
    u.hp = u.maxHp;
    u.speed =
      sheet.speed != null
        ? Number(sheet.speed)
        : playerBody
          ? bal.playerSpeed
          : bal.enemySpeed;
    u.radius =
      sheet.radius != null
        ? Number(sheet.radius)
        : Math.round(
            (playerBody ? bal.playerRadius : bal.enemyRadius) *
              (u.sizeScale || 1)
          );
    u.armorType =
      sheet.armorType ||
      (playerBody ? bal.playerArmorType : bal.enemyArmorType);
    u.priorityScore = resolvePriorityScore(sheet);
    u.priorityEnum =
      typeof sheet.priorityEnum === 'string' && sheet.priorityEnum
        ? sheet.priorityEnum
        : u.priorityEnum || '';
    u.archetypeId =
      hostId || (sheet.id ? String(sheet.id) : null) || u.archetypeId;
    // Skills from Host/unit sheet only — no hard FIST/SELF_HEAL invent.
    if (Array.isArray(sheet.activeSkills) && sheet.activeSkills.length) {
      u.skillIds = sheet.activeSkills.slice();
    } else if (Array.isArray(sheet.skills) && sheet.skills.length) {
      u.skillIds = sheet.skills.slice();
    } else if (Array.isArray(sheet.skillIds) && sheet.skillIds.length) {
      u.skillIds = sheet.skillIds.slice();
    } else {
      u.skillIds = [];
    }
  } else {
    u.sizeScale = 1;
    u.maxHp = bal.playerMaxHp;
    u.hp = bal.playerMaxHp;
    u.speed = bal.playerSpeed;
    u.radius = bal.playerRadius;
    u.armorType = bal.playerArmorType;
    // No Host sheet: no invented skills (HUD stays empty until sheet lists them).
    u.skillIds = [];
    u.priorityScore = 5;
  }

  const weaponId = match && match.startingWeaponId;
  u.weaponId = weaponId || null;
  u.vx = 0;
  u.vy = 0;
  u.facingRad = 0;
  u.aimRad = 0;
  u.targetAimRad = 0;
  u.targetFacingRad = 0;
  u.fireCooldown = 0;
  clearMuzzleQueue(u);
  u.aiStage = 'approach';
  u.groupId = -1;
  u.pivotIndex = 0;
  u.attackBlockId = -1;
  if (weaponId) Object.assign(u, createAmmoState(weaponId));
  ensureUnitMorale(u);
  ensureBlackboardStub(u);
  ensureUnitSkills(u);
  ensureMeleeSwing(u);
  u.skillSpeedMult = 1;
  u.shield = null;
  u.tauntTimer = 0;
  u.tauntedById = -1;
  u.activeArmorTopId = null;
  u.activeArmorVestId = null;
  u.activeArmorId = null;
  const topSlot =
    match && match.wornArmorTopSlot >= 0 ? match.wornArmorTopSlot : -1;
  const vestSlot =
    match && match.wornArmorVestSlot >= 0
      ? match.wornArmorVestSlot
      : match && match.wornArmorSlot >= 0
        ? match.wornArmorSlot
        : -1;
  if (topSlot >= 0 && match.inventory && match.inventory[topSlot]) {
    equipArmorOnUnit(u, match.inventory[topSlot].itemId);
  }
  if (vestSlot >= 0 && match.inventory && match.inventory[vestSlot]) {
    equipArmorOnUnit(u, match.inventory[vestSlot].itemId);
  }
  const shieldSlot =
    match && match.wornShieldSlot >= 0 ? match.wornShieldSlot : -1;
  const shieldItem =
    shieldSlot >= 0 && match.inventory && match.inventory[shieldSlot]
      ? match.inventory[shieldSlot].itemId
      : null;
  if (shieldItem) equipShieldOnUnit(u, shieldItem);
  else u.activeShieldId = null;
  // Skin from Host sheet; menu Default_skin_1 only when body is PLAYER.
  if (sheet) {
    const menuSkin =
      playerBody && match
        ? match.playerSkinGroupId || 'Default_skin_1'
        : undefined;
    u.skinGroupId = skinGroupIdFromSheet(sheet, menuSkin);
  } else {
    u.skinGroupId = null;
  }
  if (sheet) seedShieldFromArchetype(u, sheet);
  ensureUnitWearVisuals(u);
  u.visualAction = UNIT_VISUAL_ACTIONS.idle;
  u.visualActionPrev = UNIT_VISUAL_ACTIONS.idle;
  u.visualActionT = 0;
  u.armTweenT = 0;
  u.armTweenDur = 0;
}

export function spawnPlayer(match) {
  const pack = GAME_PACK;
  const { base, pools, world } = match;
  if (!base || !base.alive) {
    return spawnPlayerNearWorldCenter(match);
  }

  let u = null;
  if (match.playerUnitId >= 0) {
    u = pools.units[match.playerUnitId];
  }
  if (!u || !u.active) {
    u = acquireUnit(pools);
    if (!u) return null;
    match.playerUnitId = u.id;
  }

  resetPlayerStats(u, pack, match);
  fillHostSkinIfMissing(u, match, pack);
  const angle = (match.waveIndex * 1.7 + u.id) % (Math.PI * 2);
  const dist = base.w * 0.55 + L3_SIZE * 0.5;
  u.x = clamp(
    base.x + base.w / 2 + Math.cos(angle) * dist,
    u.radius,
    world.worldW - u.radius
  );
  u.y = clamp(
    base.y + base.h / 2 + Math.sin(angle) * dist,
    u.radius,
    world.worldH - u.radius
  );
  resolveUnitVsOccupancy(u, match.occupancy, (id) => getBlock(match, id));
  clampUnitInWorld(u, world);
  match.playerDead = false;
  match.cameraFreeFly = false;
  match.respawnTimer = 0;
  match.cameraSnapPending = true;
  registerSenseUnit(match, u);
  return u;
}

/**
 * Spawn a bought/crafted ally unit next to the player (Unit craft recipes).
 * Field init mirrors sim/wave.js spawnRows, on the player team.
 * Returns the unit or null when the pool/archetype is unavailable.
 */
export function spawnCraftedUnit(match, unitId, opts = {}) {
  if (!match || !match.pools || !unitId) return null;
  const pack = getBalancePack();
  // Editor Unit-tab record (map overlay) wins over the pack archetype,
  // same layering as resolveHostUnitSheet for placed/host units.
  const packArch = getUnitArchetype(unitId);
  const overlay = getPlayUnitOverlay(unitId);
  let archetype = packArch;
  if (overlay) {
    archetype = Object.assign({}, packArch || {}, overlay, {
      id: overlay.id || unitId,
    });
    if (!Array.isArray(archetype.startingLoadout) && packArch && Array.isArray(packArch.startingLoadout)) {
      archetype.startingLoadout = packArch.startingLoadout.slice();
    }
  }
  if (!archetype) return null;
  const u = acquireUnit(match.pools);
  if (!u) return null;
  const orders = readLoadoutOrders(
    archetype.startingLoadout,
    archetype.currentSlot
  );
  const weaponId = orders.weaponId;
  const hpLo = archetype.hpRange ? archetype.hpRange[0] : pack.enemyMaxHp;
  const hpHi = archetype.hpRange ? archetype.hpRange[1] : pack.enemyMaxHp + 4;
  const sizeScale =
    archetype.sizeScale || (archetype.isBoss ? 1.5 : 1) || 1;
  const team =
    opts.team != null
      ? opts.team | 0
      : playerTeamId(match, GAME_PACK && GAME_PACK.teams);
  u.active = true;
  u.typeId = 2;
  u.team = team;
  u.role = 'enemy';
  u.collisionLayer = deriveCollisionLayer({ team, role: 'enemy' });
  u.pierceCost = 1;
  u.skinGroupId = skinGroupIdFromSheet(archetype);
  u.visualAction = UNIT_VISUAL_ACTIONS.idle;
  u.visualActionPrev = UNIT_VISUAL_ACTIONS.idle;
  u.visualActionT = 0;
  u.armTweenT = 0;
  u.armTweenDur = 0;
  u.archetypeId = archetype.id || unitId;
  u.isBoss = !!archetype.isBoss;
  u.sizeScale = sizeScale;
  u.maxHp =
    archetype.maxHp != null && Number(archetype.maxHp) > 0
      ? Math.max(1, Math.round(Number(archetype.maxHp)))
      : Math.max(1, Math.round((hpLo + hpHi) / 2));
  u.hp = u.maxHp;
  u.speed =
    archetype.speed != null && Number(archetype.speed) > 0
      ? Number(archetype.speed)
      : pack.enemySpeed * (u.isBoss ? 0.85 : 1);
  {
    let pri = archetype.priorityScore != null ? Number(archetype.priorityScore) : 5;
    if (!isFinite(pri)) pri = 5;
    u.priorityScore = Math.max(1, Math.min(10, Math.round(pri)));
  }
  u.radius = Math.round((pack.enemyRadius || 16) * sizeScale);
  u.armorType = archetype.armorType || pack.enemyArmorType;
  u.meleeMultiplier = archetype.meleeMultiplier || 1;
  const flags = archetype.behaviorFlags || archetype.aiBehavior || {};
  u.retreatHpRatio =
    typeof flags.retreatHpRatio === 'number'
      ? flags.retreatHpRatio
      : pack.enemyRetreatHpRatio;
  u.weaponId = weaponId;
  if (weaponId) {
    Object.assign(u, createAmmoState(weaponId));
    u.mags = Math.max(u.mags, 2);
  } else {
    u.ammoInMag = 0;
    u.mags = 0;
  }
  const anchor =
    opts.anchorUnit ||
    getPlayerUnit(match) ||
    (match.pools.units[match.playerUnitId] && match.pools.units[match.playerUnitId].active
      ? match.pools.units[match.playerUnitId]
      : null);
  const ax = opts.x != null ? opts.x : anchor ? anchor.x : match.base ? match.base.x + match.base.w / 2 : 640;
  const ay = opts.y != null ? opts.y : anchor ? anchor.y : match.base ? match.base.y + match.base.h / 2 : 360;
  const ang = (u.id * 2.399963) % (Math.PI * 2);
  const dist = Math.max(48, (anchor ? anchor.radius || 16 : 16) + (u.radius || 16) + 8);
  u.x = ax + Math.cos(ang) * dist;
  u.y = ay + Math.sin(ang) * dist;
  u.vx = 0;
  u.vy = 0;
  u.facingRad = 0;
  u.aimRad = 0;
  u.targetAimRad = 0;
  u.targetFacingRad = 0;
  u.fireCooldown = 0;
  u.aiStage = 'approach';
  u.aiStrafeSign = u.id % 2 === 0 ? 1 : -1;
  u.aiStrafeTimer = 0.4;
  u.attackBlockId = -1;
  u.combatTargetKind = null;
  u.combatTargetId = -1;
  u.combatLockTimer = 0;
  u.aggroChase = false;
  u.aggroBlockId = -1;
  u.localGeneral = !!archetype.isLocalGeneral;
  u.steeringUsed = 0;
  u.steeringBudgetMax = AI_LOCAL_PATH.steeringBudgetMax;
  u.skillIds = archetype.activeSkills || [];
  seedMoraleFromArchetype(u, archetype);
  seedShieldFromArchetype(u, archetype);
  ensureUnitSkills(u);
  ensureMeleeSwing(u);
  ensureBlackboardStub(u);
  u.skillSpeedMult = 1;
  u.tauntTimer = 0;
  u.tauntedById = -1;
  u.activeArmorId = null;
  u.activeArmorTopId = null;
  u.activeArmorVestId = null;
  u.activeShieldId = null;
  if (orders.armorTopId) equipArmorOnUnit(u, orders.armorTopId);
  if (orders.armorVestId || orders.armorId) {
    equipArmorOnUnit(u, orders.armorVestId || orders.armorId);
  }
  if (orders.shieldId) equipShieldOnUnit(u, orders.shieldId);
  ensureUnitWearVisuals(u);
  u.hasPlacementSkill = !!archetype.hasPlacementSkill;
  u.inventory = null;
  u.activeHotbar = orders.currentSlot || 0;
  u.areaOrder = null;
  // Born clean: no tactical group and no vehicle seat from the recycled slot
  // (deactivateUnit clears these too — set here so the spawn reads complete
  // on its own). Same bot as wave spawns: no group of its own; a claimed
  // Area order (below) is just its first pathGoal into the shared pipeline.
  u.groupId = -1;
  u.pivotIndex = 0;
  u.pathGoalX = 0;
  u.pathGoalY = 0;
  u.vehicleId = null;
  u.hiddenInVehicle = false;
  u.vehicleTween = null;
  u._effectiveArchetype = null;
  u.fromEditorMap = false;
  u._burstTimer = 0;
  u._flankTimer = 0;
  u._archetypePhaseKey = null;
  const effective = resolveEffectiveArchetype(u, u.archetypeId);
  if (effective) {
    applyEffectiveArchetypeToUnit(u, effective, { syncWeapon: false });
    ensureUnitSkills(u);
  }
  u.weaponId = weaponId;
  claimAreaOrder(u, match);
  if (match.world) clampUnitInWorld(u, match.world);
  registerSenseUnit(match, u);
  return u;
}

export function getPlayerUnit(match) {
  if (!match || match.playerUnitId < 0) return null;
  const u = match.pools.units[match.playerUnitId];
  return u && u.active && u.role === 'player' ? u : null;
}

export function resolveUnitInventory(match, unit) {
  if (!unit) return null;
  if (unit.role === 'player') {
    return {
      inventory: match.inventory,
      activeHotbar: match.activeHotbar,
      shared: true,
    };
  }
  if (unit.inventory) {
    return {
      inventory: unit.inventory,
      activeHotbar: unit.activeHotbar != null ? unit.activeHotbar : 0,
      shared: false,
    };
  }
  return null;
}

/** PLACE Action → same tryPlace / occupancy / consume path for player + AI. */

export function slewAngle(current, target, rateRadPerSec, dt) {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  const maxStep = Math.max(0, rateRadPerSec) * dt;
  if (Math.abs(diff) <= maxStep) return target;
  return current + Math.sign(diff) * maxStep;
}

/** Seated / mounting driver = key only — hull owns motion; no foot physics. */
function unitSeatLocked(u) {
  return !!(u && u.vehicleId != null);
}

export function integrateUnitMotion(match, dt) {
  const units = match.pools.units;
  const { world, occupancy } = match;
  const getter = (id) => getBlock(match, id);
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.active) continue;
    // Driver pose is snapped in tickVehicleOccupants — skip foot integrate.
    if (unitSeatLocked(u)) {
      u.vx = 0;
      u.vy = 0;
      continue;
    }
    u.x += u.vx * dt;
    u.y += u.vy * dt;
    resolveUnitVsOccupancy(u, occupancy, getter);
    resolveUnitVsVehicles(u, match);
    clampUnitInWorld(u, world);
  }
}

export function separateUnits(match) {
  const units = match.pools.units;
  const active = [];
  for (let i = 0; i < units.length; i++) {
    if (units[i].active && !unitSeatLocked(units[i])) active.push(units[i]);
  }
  // Stronger soft push so AI squads do not death-ball into one cell.
  const soft = Math.max(
    0.65,
    GAME_PACK.unitPushSeparation != null ? GAME_PACK.unitPushSeparation : 0.4
  );
  // Spatial grid: cell >= the largest pair minDist, so any overlapping pair
  // sits in the same or an adjacent cell. Rebuilt every pass (pushes move
  // units); each unit is tested only against neighbours already in the grid
  // — same pushes as the old O(n²) loop, without the far pairs.
  let maxR = 0;
  for (let i = 0; i < active.length; i++) {
    if (active[i].radius > maxR) maxR = active[i].radius;
  }
  const cell = Math.max(8, maxR * 2 + 4);
  // Returns true when the pair needed a push.
  const pushPair = (a, b) => {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    const minDist = a.radius + b.radius + 4;
    // Cheap reject: if either axis alone exceeds minDist the pair cannot
    // overlap — skip the hypot entirely (most pairs on a big map).
    if (dx > minDist || dx < -minDist || dy > minDist || dy < -minDist) return false;
    let dist = Math.hypot(dx, dy);
    if (dist < 1e-6) {
      const nudge = minDist * 0.5;
      const side = a.id < b.id ? -1 : 1;
      a.x -= nudge * 0.5 * side;
      b.x += nudge * 0.5 * side;
      dx = b.x - a.x;
      dy = b.y - a.y;
      dist = Math.hypot(dx, dy) || 1e-6;
    }
    if (dist >= minDist) return false;
    const overlap = (minDist - dist) * soft;
    const nx = dx / dist;
    const ny = dy / dist;
    a.x -= nx * overlap * 0.5;
    a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5;
    b.y += ny * overlap * 0.5;
    return true;
  };
  for (let pass = 0; pass < 5; pass++) {
    let moved = false;
    const grid = new Map();
    for (let i = 0; i < active.length; i++) {
      const u = active[i];
      const cx = Math.floor(u.x / cell);
      const cy = Math.floor(u.y / cell);
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        for (let gx = cx - 1; gx <= cx + 1; gx++) {
          const bucket = grid.get(gx + ':' + gy);
          if (!bucket) continue;
          for (let k = 0; k < bucket.length; k++) {
            if (pushPair(bucket[k], u)) moved = true;
          }
        }
      }
      const key = cx + ':' + cy;
      const own = grid.get(key);
      if (own) own.push(u);
      else grid.set(key, [u]);
    }
    // No pair needed a push this pass — further passes would be no-ops.
    if (!moved) break;
  }
  const getter = (id) => getBlock(match, id);
  for (let i = 0; i < active.length; i++) {
    resolveUnitVsOccupancy(active[i], match.occupancy, getter);
    resolveUnitVsVehicles(active[i], match);
    clampUnitInWorld(active[i], match.world);
  }
}

export function clampUnitInWorld(u, world) {
  u.x = clamp(u.x, u.radius, world.worldW - u.radius);
  u.y = clamp(u.y, u.radius, world.worldH - u.radius);
}

export function applyDamageToUnit(match, unit, damage, ctx = {}) {
  if (!unit || !unit.active) return;
  const hpBefore = unit.hp;

  // Negative damage = heal (friendly medic / heal beam / heal pad).
  if (damage < 0) {
    unit.hp = Math.min(unit.maxHp, unit.hp - damage);
    return;
  }

  let dmg = damage;
  let shieldHit = false;
  if (!ctx.skipShield && unit.shield) {
    const abs = absorbDamageWithShield(unit, dmg);
    dmg = abs.leftover;
    shieldHit = abs.absorbed > 0;
    if (abs.broke) ejectBrokenWearShield(match, unit);
  }
  if (dmg <= 0) {
    if (ctx.impact && shieldHit) playSfx('combat.hit.shield');
    return;
  }

  const reduction = getPassiveDamageReduction(unit);
  if (reduction > 0) dmg *= 1 - reduction;
  const armorRed = getArmorDamageReduction(unit);
  if (armorRed > 0) dmg *= 1 - armorRed;

  unit.hp -= dmg;
  if (ctx.impact && dmg > 0) playSfx('combat.hit.body');
  noteMoralePressure(unit, 2);

  // Hostile-team hit → sticky aggro (any hostile team, not Player-hardcoded).
  if (
    unit.role !== 'player' &&
    unit.hp > 0 &&
    ctx.sourceTeam != null &&
    isHostileTeam(match, unit.team, ctx.sourceTeam)
  ) {
    unit.aggroChase = true;
    unit.aiStage = 'engage';
    noteHitEvent(unit, {
      fromTurret: !!ctx.fromTurret,
      sourceBlockId: ctx.sourceBlockId,
      sourceX: ctx.sourceX,
      sourceY: ctx.sourceY,
    });
    if (ctx.fromTurret && ctx.sourceBlockId >= 0) {
      const blk = getBlock(match, ctx.sourceBlockId);
      if (blk && blk.alive) {
        unit.aggroBlockId = blk.id;
        unit.combatTargetKind = 'block';
        unit.combatTargetId = blk.id;
        unit.combatLockTimer = 8;
        unit.targetAimRad = Math.atan2(
          blk.y + blk.h / 2 - unit.y,
          blk.x + blk.w / 2 - unit.x
        );
        return;
      }
    }
    const srcId = ctx.sourceUnitId != null ? ctx.sourceUnitId | 0 : -1;
    const srcUnit =
      srcId >= 0 && match.pools && match.pools.units[srcId]
        ? match.pools.units[srcId]
        : null;
    if (srcUnit && srcUnit.active) {
      unit.combatTargetKind = 'unit';
      unit.combatTargetId = srcUnit.id;
      unit.combatLockTimer = 8;
      unit.targetAimRad = Math.atan2(srcUnit.y - unit.y, srcUnit.x - unit.x);
    } else if (typeof ctx.sourceX === 'number') {
      unit.targetAimRad = Math.atan2(ctx.sourceY - unit.y, ctx.sourceX - unit.x);
    }
  }

  if (unit.hp > 0) return;

  unit.hp = 0;
  if (hpBefore > 0) playSfx('combat.death');
  if (unit.role === 'enemy') {
    match.enemiesAlive = Math.max(0, match.enemiesAlive - 1);
    match.stats.kills += 1;
  }
  if (unit.role === 'player') {
    match.playerDead = true;
    match.deathX = unit.x;
    match.deathY = unit.y;
    match.cameraFreeFly = true;
    match._freeFlyBooted = false;
    const pack = GAME_PACK;
    const wave = Math.max(1, match.waveIndex);
    match.respawnTimer =
      pack.respawnBaseSec + (wave - 1) * pack.respawnExtraPerWave;
  }
  unregisterSenseUnit(match, unit);
  deactivateUnit(unit);
}

/** AI-controlled unit (not the human input seat). Hostility is Team-based. */
export function isAiControlledUnit(unit) {
  return !!(unit && unit.active && unit.role !== 'player');
}

function teamCentroidMap(units) {
  const map = Object.create(null);
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!isAiControlledUnit(u)) continue;
    const t = u.team | 0;
    if (!map[t]) map[t] = { x: 0, y: 0, n: 0 };
    map[t].x += u.x;
    map[t].y += u.y;
    map[t].n += 1;
  }
  const keys = Object.keys(map);
  for (let k = 0; k < keys.length; k++) {
    const row = map[keys[k]];
    if (row.n > 0) {
      row.x /= row.n;
      row.y /= row.n;
    }
  }
  return map;
}

function idleWorldGoal(match, unit) {
  const world = match.world;
  if (world && world.worldW > 0) {
    // Spread idle goals on a ring so bots do not all path to one world center.
    const cx = world.worldW * 0.5;
    const cy = world.worldH * 0.5;
    const ang = ((unit.id * 2.399963) % (Math.PI * 2));
    const ring = 140 + (unit.id % 6) * 48;
    return {
      x: cx + Math.cos(ang) * ring,
      y: cy + Math.sin(ang) * ring,
      radius: 96,
    };
  }
  return { x: unit.x, y: unit.y, radius: 80 };
}

/**
 * Bot brain tick — Mediator + path prep.
 * Base is a high-value target when present/hostile, NOT a hard on/off for thinking.
 * Editor Areas are collider/spawn settings — not auto patrol / shoot targets.
 */
export function decideEnemyActions(match, dt) {
  const actions = [];
  if (!match || match.outcome) return actions;
  // Deterministic AI LOD counter (Mediator stagger); one step per bot brain tick.
  match.aiTick = (match.aiTick | 0) + 1;
  const pack = getBalancePack();
  const baseAlive = !!(match.base && match.base.alive);

  syncSenseIndexPositions(match);

  const player = getPlayerUnit(match);
  const base = match.base;
  let globalBx = null;
  let globalBy = null;
  if (baseAlive) {
    globalBx = base.x + base.w / 2;
    globalBy = base.y + base.h / 2;
    updateGeneralTarget(match, globalBx, globalBy);
  }

  const units = match.pools.units;
  // Once per step (was: inside pickStickyCombatTarget, i.e. once per enemy).
  recountTurretAttackers(match);
  const centroids = teamCentroidMap(units);

  for (let i = 0; i < units.length; i++) {
    const e = units[i];
    if (!isAiControlledUnit(e)) continue;

    ensureBlackboard(e);

    const teamRow = centroids[e.team | 0];
    const allyX = teamRow ? teamRow.x : e.x;
    const allyY = teamRow ? teamRow.y : e.y;
    const allyN = teamRow ? teamRow.n : 1;

    const hostileBase =
      baseAlive && isHostileTeam(match, e.team, base.team) ? base : null;
    let bx = hostileBase ? globalBx : null;
    let by = hostileBase ? globalBy : null;

    let pathGoal = null;
    let marchBlock = null;
    let holdGoal = false;
    // One bot, one pipeline: a claimed EnterArea order (from an Editor Area
    // or a pack Area) is just the first pathGoal source — same stage runners
    // (approach walk → engage aim/fire) handle it as any other goal. Block
    // spawns claim here too, so Produce/Craft/wave units behave identically.
    // steerAreaOrder clears the order on arrival; until then the goal feeds.
    claimAreaOrder(e, match);
    steerAreaOrder(e);
    pathGoal = areaOrderGoal(e);
    if (pathGoal) holdGoal = true;
    if (!pathGoal && hostileBase && match.baseChunk) {
      const march = marchIntoBaseChunk(match, e);
      if (march) {
        pathGoal = march.goal;
        marchBlock = march.attackBlock;
        holdGoal = true;
      }
    }
    if (!pathGoal) {
      pathGoal = advanceUnitAlongChain(match, e);
    }
    if (!pathGoal && !hostileBase) {
      pathGoal = huntAreaGoal(match, e);
      if (pathGoal) holdGoal = true;
      if (!pathGoal) {
        // FlatLand rim / territory only — do NOT hard-walk Editor mapAreas.
        pathGoal = territoryWalkGoal(match, e) || nextOpenEdgeGoal(match, e);
      }
    }
    if (!pathGoal) {
      pathGoal = hostileBase
        ? { x: bx, y: by, radius: 160 }
        : idleWorldGoal(match, e);
      e.pathGoalX = pathGoal.x;
      e.pathGoalY = pathGoal.y;
    }
    const group = match.general && match.general.groups[e.groupId];
    writeGeneralPathToBlackboard(e, group, pathGoal);

    const leftSector =
      group &&
      e.aiStage === 'engage' &&
      !isUnitInsideSector(group, e.x, e.y);
    if (leftSector) {
      e.combatTargetKind = null;
      e.combatTargetId = -1;
      e.combatLockTimer = 0;
    }

    const local = applyLocalPathLayer(match, e, pathGoal, {
      baseX: bx,
      baseY: by,
      leftSector: !!leftSector,
      config: AI_LOCAL_PATH,
      holdGoal,
      attackBlock: marchBlock,
    });
    pathGoal = local.goal;
    if (local.attackBlock) {
      e.attackBlockId = local.attackBlock.id;
    } else if (
      e.attackBlockId >= 0 &&
      e.aggroBlockId !== e.attackBlockId &&
      !(e.blackboard && e.blackboard.flags && e.blackboard.flags.STEERING_EXHAUSTED)
    ) {
      e.attackBlockId = -1;
    }

    const combatTarget = pickStickyCombatTarget(
      match,
      e,
      player,
      bx,
      by,
      pack,
      dt
    );
    if (!combatTarget) {
      e.combatTargetKind = null;
      e.combatTargetId = -1;
      e.combatTargetEnum = null;
      e.combatLockTimer = 0;
      // Drop sticky engage so Mediator returns to REACH_PATH_GOAL (walk, no shoot).
      e.aggroChase = false;
      e.aggroBlockId = -1;
    }

    const unitActions = decideUnitViaMediator(match, e, {
      dt,
      pack,
      pathGoal,
      combatTarget,
      allyX,
      allyY,
      allyN,
      leftSector: !!leftSector,
      canFireAmmo: (u, w) =>
        canFireAmmo(u, w, {
          role: u && u.role,
          botInfiniteAmmo: !!(
            (match.mapRules && match.mapRules.botInfiniteAmmo) ||
            (pack && pack.botInfiniteAmmo)
          ),
        }),
      getWeaponDef,
      goalBaseWeights: AI_GOAL_BASE_WEIGHTS,
      goalToStage: AI_GOAL_TO_STAGE,
      eventBoostTable: AI_EVENT_BOOSTS,
    });
    for (let a = 0; a < unitActions.length; a++) {
      actions.push(unitActions[a]);
    }

    if (
      !e.weaponId &&
      combatTarget &&
      combatTarget.kind === 'block' &&
      combatTarget.block &&
      combatTarget.dist < e.radius + 80
    ) {
      applyDamageToBlock(
        match,
        combatTarget.block,
        pack.enemyContactDps * dt,
        'DEFAULT',
        { sourceTeam: e.team, damageKind: 'CONTACT' }
      );
    }
  }

  return actions;
}

function nextOpenEdgeGoal(match, unit) {
  // Only FlatLand handmade rim — Editor mapAreas are not movement goals here.
  const areas = match.world && match.world.edgeAreas;
  if (!areas || !areas.length) return null;
  const open = [];
  for (let i = 0; i < areas.length; i++) {
    if (areas[i].open !== false) open.push(areas[i]);
  }
  if (!open.length) return null;
  if (unit.edgeWalkIndex == null) unit.edgeWalkIndex = unit.id % open.length;
  let index = unit.edgeWalkIndex % open.length;
  let area = open[index];
  const cx = area.x + area.w * 0.5;
  const cy = area.y + area.h * 0.5;
  if (Math.hypot(cx - unit.x, cy - unit.y) < 80) {
    index = (index + 1) % open.length;
    unit.edgeWalkIndex = index;
    area = open[index];
  }
  return {
    x: area.x + area.w * 0.5,
    y: area.y + area.h * 0.5,
    radius: 80,
  };
}

/**
 * Phase 3 — priorityEnum: map symbolic names to numeric scores (1-10).
 * Data may carry either priorityScore (number) or priorityEnum (string).
 */
export const PriorityEnum = Object.freeze({
  NONE:     1,
  RESOURCE: 2,
  WORKER:   3,
  OUTPOST:  4,
  TURRET:   5,
  COMBAT:   6,
  VEHICLE:  7,
  HQ:       8,
});

/** Resolve numeric priority from score or enum string. */
export function resolvePriorityScore(record) {
  if (!record) return 5;
  if (typeof record.priorityScore === 'number' && isFinite(record.priorityScore)) {
    return Math.max(1, Math.min(10, Math.round(record.priorityScore)));
  }
  if (typeof record.priorityEnum === 'string' && record.priorityEnum) {
    const key = record.priorityEnum.toUpperCase();
    if (PriorityEnum[key] != null) return PriorityEnum[key];
  }
  return 5;
}

/**
 * Soft-match a targetPriorityList entry to PriorityEnum label.
 * Example: "TURRET" ↔ PriorityEnum.TURRET (5).
 */
export function targetPriorityListMatchesEnum(list, enumKey) {
  if (!list || !list.length || !enumKey) return false;
  const upper = String(enumKey).toUpperCase();
  for (let i = 0; i < list.length; i++) {
    if (String(list[i]).toUpperCase() === upper) return true;
  }
  return false;
}

/** Score candidate: higher = better. Invalid / too far → negative. */

export function scoreCombatCandidate(kind, dist, sensePx, isPathBlocker, aggroChase, priorityScore) {
  const engage =
    typeof sensePx === 'number' && sensePx > 0
      ? sensePx
      : GAME_PACK.enemyEngageRadius;
  // Aggro chase ignores normal engage radius (sticky pursuit).
  if (!aggroChase && dist > engage * 1.25) return -1;
  // priorityScore 1–10 from data (Program Function input) — not hardcoded Base specials.
  let pri = typeof priorityScore === 'number' ? priorityScore : 5;
  if (!isFinite(pri)) pri = 5;
  pri = Math.max(1, Math.min(10, pri));
  let bias = pri * 12;
  if (kind === 'block' && isPathBlocker) bias += 40;
  else if (kind === 'unit' && aggroChase) bias += 50;
  return bias + (engage - Math.min(dist, engage));
}

/**
 * Phase 3 — bias score by archetype targetPriorityList order (0 = highest).
 * Maps combat kind (+ block flags) → TargetKind labels from NextPlan.
 */

/** Map priorityEnum / candidate → WC3-like class label. */
function priorityEnumOfCandidate(candidate) {
  if (!candidate) return 'NONE';
  if (candidate.priorityEnum) return String(candidate.priorityEnum).toUpperCase();
  const block = candidate.block;
  if (candidate.kind === 'base' || (block && block.isDefeatCondition)) return 'HQ';
  if (block && (block.isFactory || block.isGen)) return 'OUTPOST';
  if (block && (block.isTurret || candidate.targetKind === TargetKind.BLOCK_TURRET)) {
    return 'TURRET';
  }
  if (candidate.kind === 'vehicle' || (block && block.isVehicle)) return 'VEHICLE';
  if (candidate.kind === 'unit') {
    const role = candidate.unit && candidate.unit.role;
    if (role === 'player') return 'COMBAT';
    return 'COMBAT';
  }
  return 'NONE';
}

export function targetPriorityBias(unit, candidate) {
  let bonus = 0;
  // Enum match against unit.targetPriorityList and unit.priorityEnum preferences.
  const enumLabel = priorityEnumOfCandidate(candidate);
  const list = unit && unit.targetPriorityList;
  if (list && list.length) {
    const enumIdx = list.indexOf(enumLabel);
    if (enumIdx >= 0) bonus += (list.length - enumIdx) * 20;
    else if (list.indexOf(enumLabel.replace(/^BLOCK_/, '')) >= 0) bonus += 15;
  }
  if (unit && unit.priorityEnum && enumLabel === String(unit.priorityEnum).toUpperCase()) {
    bonus += 25;
  }

  if (!list || !list.length || !candidate) return bonus;
  let label = null;
  if (candidate.kind === 'unit') {
    // Hostile unit — Enum TargetKind; PLAYER is one hostile kind, not the only lock.
    const tk = candidate.targetKind;
    if (tk === TargetKind.PLAYER || list.indexOf('PLAYER') >= 0) {
      label = list.indexOf('PLAYER') >= 0 ? 'PLAYER' : 'ENEMY_UNIT';
    } else if (list.indexOf('ENEMY_UNIT') >= 0) {
      label = 'ENEMY_UNIT';
    } else {
      label = 'PLAYER';
    }
    if (list.indexOf(label) < 0 && list.indexOf('ENEMY_UNIT') >= 0) {
      label = 'ENEMY_UNIT';
    }
  } else if (candidate.kind === 'base' || candidate.targetKind === TargetKind.BLOCK_BASE) {
    label = 'BLOCK_BASE';
  } else if (candidate.kind === 'block' && candidate.block) {
    if (candidate.block.isTurret || candidate.targetKind === TargetKind.BLOCK_TURRET) {
      label = 'BLOCK_TURRET';
    } else if (candidate.block.isDefeatCondition) {
      label = 'BLOCK_BASE';
    } else {
      label = 'BLOCK_OTHER';
    }
  }
  if (!label) return bonus;
  let idx = list.indexOf(label);
  // Phase 3 — soft-match enum aliases: TURRET↔BLOCK_TURRET, HQ↔BLOCK_BASE, etc.
  if (idx < 0) {
    const _ALIASES = {
      BLOCK_TURRET: 'TURRET',
      BLOCK_BASE: 'HQ',
      BLOCK_OTHER: 'OUTPOST',
      ENEMY_UNIT: 'COMBAT',
      PLAYER: 'COMBAT',
    };
    const alias = _ALIASES[label];
    if (alias) idx = list.indexOf(alias);
  }
  if (idx < 0) {
    return bonus - 80;
  }
  return bonus + (list.length - idx) * 35;
}

/** Dogpile: Score = priorityScore / (distance + currentAttackers * K). */

export function scoreTurretPriority(block, dist, attackers) {
  const pri = resolvePriorityScore(block);
  return pri / (dist + attackers * TURRET_DOGPILE_K + 1);
}

export function recountTurretAttackers(match) {
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (b.alive) b.currentAttackers = 0;
  }
  const units = match.pools.units;
  for (let i = 0; i < units.length; i++) {
    const e = units[i];
    if (!isAiControlledUnit(e)) continue;
    if (e.combatTargetKind === 'block' && e.combatTargetId >= 0) {
      const b = getBlock(match, e.combatTargetId);
      if (b && b.alive && (b.isTurret || b.isDefeatCondition)) {
        b.currentAttackers = (b.currentAttackers || 0) + 1;
      }
    }
  }
}

/**
 * Sticky combat lock: keep focus until invalid / far / meaningful score gap after lock timer.
 */

export function pickStickyCombatTarget(match, e, player, bx, by, pack, dt) {
  e.combatLockTimer = Math.max(0, (e.combatLockTimer || 0) - dt);

  // Quick Win: If we already have a valid sticky target from last step and
  // combatLockTimer is still active, verify it's still in range and alive
  // with a cheap check — if so, return it without rebuilding the full
  // candidates array and sense query each step.
  if (e.combatTargetKind && e.combatTargetId >= 0 && e.combatLockTimer > 0) {
    const checkSense = getSenseRadiusPx(e) || pack.enemyEngageRadius;
    if (e.combatTargetKind === 'block') {
      const blk = getBlock(match, e.combatTargetId);
      if (blk && blk.alive) {
        const dx = blk.x + blk.w / 2 - e.x;
        const dy = blk.y + blk.h / 2 - e.y;
        if (Math.hypot(dx, dy) <= checkSense * 1.3) {
          return {
            kind: e.combatTargetKind,
            id: e.combatTargetId,
            targetKind: e.combatTargetEnum,
            dist: Math.hypot(dx, dy),
            block: blk,
            score: 0,
          };
        }
      }
    } else if (e.combatTargetKind === 'base') {
      if (match.base && match.base.alive) {
        const dx = match.base.x - e.x;
        const dy = match.base.y - e.y;
        if (Math.hypot(dx, dy) <= checkSense * 1.3) {
          return {
            kind: e.combatTargetKind,
            id: e.combatTargetId,
            targetKind: e.combatTargetEnum,
            dist: Math.hypot(dx, dy),
            block: match.base,
            score: 0,
          };
        }
      }
    }
    // For 'unit' kind or if the cheap check failed, fall through to normal flow.
  }

  // NOTE: recountTurretAttackers is hoisted to decideEnemyActions (once per
  // step) — calling it here multiplied an O(blocks+units) scan by every enemy.
  const candidates = [];
  const aggro = !!e.aggroChase;
  const sense = getSenseRadiusPx(e) || pack.enemyEngageRadius;
  const queryR = aggro ? sense * 2.5 : sense * 1.25;

  // Path-blocker reserved by local steering (already known id — not a world scan).
  if (e.attackBlockId >= 0) {
    const blk = getBlock(match, e.attackBlockId);
    if (blk && blk.alive) {
      const x = blk.x + blk.w / 2;
      const y = blk.y + blk.h / 2;
      const dist = Math.hypot(x - e.x, y - e.y);
      candidates.push({
        kind: 'block',
        id: blk.id,
        x,
        y,
        dist,
        block: blk,
        targetKind: TargetKind.BLOCK_OTHER,
        score: scoreCombatCandidate(
          'block',
          dist,
          sense,
          true,
          false,
          blk.priorityScore
        ),
      });
    } else {
      e.attackBlockId = -1;
    }
  }

  if (e.aggroBlockId >= 0) {
    const ab = getBlock(match, e.aggroBlockId);
    if (ab && ab.alive) {
      const x = ab.x + ab.w / 2;
      const y = ab.y + ab.h / 2;
      const dist = Math.hypot(x - e.x, y - e.y);
      const dog = scoreTurretPriority(ab, dist, ab.currentAttackers || 0);
      candidates.push({
        kind: 'block',
        id: ab.id,
        x,
        y,
        dist,
        block: ab,
        targetKind: TargetKind.BLOCK_TURRET,
        score:
          scoreCombatCandidate(
            'block',
            dist,
            sense,
            false,
            true,
            ab.priorityScore
          ) +
          dog * 100,
      });
    } else {
      e.aggroBlockId = -1;
    }
  }

  // Sense Field: binary-search hostile team buckets only (Enum TargetKind on entries).
  const sensed = queryHostileInSense(match, e, queryR);
  const seen = Object.create(null);
  for (let i = 0; i < candidates.length; i++) {
    seen[candidates[i].kind + ':' + candidates[i].id] = true;
  }
  for (let i = 0; i < sensed.length; i++) {
    const hit = sensed[i];
    const key = hit.kind + ':' + hit.id;
    if (seen[key]) continue;
    seen[key] = true;
    if (hit.kind === 'unit') {
      candidates.push({
        kind: 'unit',
        id: hit.id,
        x: hit.x,
        y: hit.y,
        dist: hit.dist,
        unit: hit.unit,
        targetKind: hit.targetKind || TargetKind.ENEMY_UNIT,
        score: scoreCombatCandidate(
          'unit',
          hit.dist,
          sense,
          false,
          aggro && hit.unit && player && hit.unit.id === player.id,
          hit.unit && hit.unit.priorityScore
        ),
      });
    } else if (hit.kind === 'base') {
      const dog = hit.block
        ? scoreTurretPriority(hit.block, hit.dist, hit.block.currentAttackers || 0)
        : 0;
      const pri = hit.block && hit.block.priorityScore;
      candidates.push({
        kind: 'base',
        id: hit.id,
        x: hit.x,
        y: hit.y,
        dist: hit.dist,
        block: hit.block,
        targetKind: TargetKind.BLOCK_BASE,
        score:
          scoreCombatCandidate('base', hit.dist, sense, false, false, pri) +
          dog * 20,
      });
    } else {
      const dog = hit.block
        ? scoreTurretPriority(hit.block, hit.dist, hit.block.currentAttackers || 0)
        : 0;
      const pri = hit.block && hit.block.priorityScore;
      candidates.push({
        kind: 'block',
        id: hit.id,
        x: hit.x,
        y: hit.y,
        dist: hit.dist,
        block: hit.block,
        targetKind: hit.targetKind || TargetKind.BLOCK_OTHER,
        score:
          dog * 80 +
          scoreCombatCandidate('block', hit.dist, sense, false, false, pri),
      });
    }
  }

  // Strategic base goal (path layer) — only if still outside sense index hit.
  if (bx != null && by != null && match.base && match.base.alive) {
    const baseId = match.base.id;
    if (!seen['base:' + baseId] && !seen['block:' + baseId]) {
      const bd = Math.hypot(bx - e.x, by - e.y);
      candidates.push({
        kind: 'base',
        id: baseId,
        x: bx,
        y: by,
        dist: bd,
        block: match.base,
        targetKind: TargetKind.BLOCK_BASE,
        score: scoreCombatCandidate(
          'base',
          bd,
          sense,
          false,
          false,
          match.base.priorityScore
        ),
      });
    }
  }

  let sticky = null;
  if (e.combatTargetKind) {
    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.kind === e.combatTargetKind && c.id === e.combatTargetId) {
        sticky = c;
        break;
      }
    }
    if (sticky && !aggro && sticky.dist > sense * 1.3) {
      sticky = null;
    }
    if (sticky && sticky.score < 0) sticky = null;
  }

  let best = null;
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (c.score < 0) continue;
    const scored = c.score + targetPriorityBias(e, c);
    if (!best || scored > best._scored) {
      best = c;
      best._scored = scored;
    }
  }

  const reselectGap = Math.max(50, sense * 0.14);
  let chosen = sticky;
  if (sticky) {
    if (
      best &&
      (best.kind !== sticky.kind || best.id !== sticky.id) &&
      best.score > sticky.score + reselectGap &&
      e.combatLockTimer <= 0
    ) {
      chosen = best;
      e.combatLockTimer = 0.65;
    }
  } else if (best) {
    chosen = best;
    e.combatLockTimer = 0.65;
  }

  if (chosen) {
    e.combatTargetKind = chosen.kind;
    e.combatTargetId = chosen.id;
    e.combatTargetEnum = chosen.targetKind || null;
  } else {
    e.combatTargetKind = null;
    e.combatTargetId = -1;
    e.combatTargetEnum = null;
    e.combatLockTimer = 0;
  }
  return chosen;
}

export function applyEnemyContactDamage(match, dt) {
  const pack = GAME_PACK;
  const units = match.pools.units;

  for (let i = 0; i < units.length; i++) {
    const e = units[i];
    if (!isAiControlledUnit(e)) continue;

    // Contact any hostile unit in melee range (multi-team, not Player-only).
    for (let j = 0; j < units.length; j++) {
      const other = units[j];
      if (!other.active || other.id === e.id) continue;
      if (!isHostileTeam(match, e.team, other.team)) continue;
      const d = Math.hypot(other.x - e.x, other.y - e.y);
      if (d < (other.radius || 20) + (e.radius || 20) + 2) {
        applyDamageToUnit(match, other, pack.enemyContactDps * dt, {
          sourceTeam: e.team,
          sourceUnitId: e.id,
          damageKind: 'CONTACT',
        });
      }
    }

    const blocks = match.blocks || [];
    for (let b = 0; b < blocks.length; b++) {
      const blk = blocks[b];
      if (!blk || !blk.alive || !blk.isDefeatCondition) continue;
      if (!isHostileTeam(match, e.team, blk.team)) continue;
      if (!pointInRectExpanded(e.x, e.y, blk, e.radius)) continue;
      applyDamageToBlock(match, blk, pack.enemyBaseContactDps * dt, 'DEFAULT', {
        sourceTeam: e.team,
        damageKind: 'CONTACT',
      });
    }
  }
}

export function updatePlayerRespawn(match, dt) {
  if (!match.playerDead) return;
  if (!match.base || !match.base.alive) return;
  match.respawnTimer -= dt;
  if (match.respawnTimer > 0) return;
  spawnPlayer(match);
}
