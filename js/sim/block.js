import {
  GAME_PACK,
  getBalancePack,
  L3_SIZE,
  TEAM,
  WIRE_MELEE_MULT,
  getItemDef,
  getUpgradeRecipe,
} from '../config.js';
import {
  buildBaseChunkNavPoints,
  clearBaseChunkL1Mask,
  maskBaseChunkL1Pipes,
} from '../ai/general.js';
import {
  addItemToInventory,
  consumeSlotItem,
  getActiveSlot,
  isToolSlot,
  isWeaponSlot,
} from '../player/inventory.js';
import {
  clearFootprint,
} from '../world/occupancy.js';
import { playSfx } from '../audio/sfx.js';
import { refreshEdgeAreas } from '../world/world.js';
import { rebuildTerritories } from './territory.js';
import { openHuntArea } from './huntArea.js';
import {
  ejectDropTowardPlayer,
  spawnDrop,
} from './drops.js';
import {
  scaledHitDamage,
} from './fire.js';
import {
  getPlayerUnit,
  slewAngle,
  spawnCraftedUnit,
} from './unit.js';
import {
  registerSenseBlock,
  unregisterSenseBlock,
} from '../ai/senseIndex.js';
import {
  VehicleState,
  isVehicleTemplateId,
  normalizeVehicleArtId,
  spawnVehicle,
  tryVehicleInteract,
  vehicleInteractHint,
  unitIsDriving,
} from './vehicle.js';
export function getBlock(match, id) {
  return match.blockById[id] || null;
}

export function registerBlock(match, block) {
  match.blocks.push(block);
  match.blockById[block.id] = block;
  registerSenseBlock(match, block);
}

export function initGeneratorList(list) {
  if (!list || !list.length) return null;
  const out = [];
  const cap = 3;
  for (let i = 0; i < list.length && out.length < cap; i++) {
    const g = list[i];
    if (!g || !g.itemId) continue;
    out.push({
      itemId: g.itemId,
      amount: g.amount,
      intervalSec: g.intervalSec,
      timer: g.intervalSec,
      stock: 0,
    });
  }
  return out.length ? out : null;
}

/** Ensure defeat-condition block has storage bags for receive UI. */

export function ensureBaseStorage(block) {
  if (!block) return null;
  if (!block.storage || !Array.isArray(block.storage.bags)) {
    block.storage = { bags: [] };
  }
  return block.storage;
}

/**
 * Mirror inherent generatorList stock into base.storage.bags
 * so receive panel / takeBaseResources see the same numbers.
 */

export function syncBaseStorageFromGenerators(block) {
  if (!block || !block.generatorList || !block.generatorList.length) return;
  const storage = ensureBaseStorage(block);
  for (let g = 0; g < block.generatorList.length; g++) {
    const gen = block.generatorList[g];
    if (!gen || !gen.itemId) continue;
    let bag = null;
    for (let i = 0; i < storage.bags.length; i++) {
      if (storage.bags[i].itemId === gen.itemId) {
        bag = storage.bags[i];
        break;
      }
    }
    if (!bag) {
      bag = { itemId: gen.itemId, count: 0 };
      storage.bags.push(bag);
    }
    bag.count = Math.max(0, gen.stock | 0);
  }
}

export function buildBaseChunk(match, base) {
  const pad = GAME_PACK.baseZonePaddingL3 * L3_SIZE;
  const zone = {
    x: base.x - pad,
    y: base.y - pad,
    w: base.w + pad * 2,
    h: base.h + pad * 2,
    cx: base.x + base.w / 2,
    cy: base.y + base.h / 2,
  };
  zone.navPoints = buildBaseChunkNavPoints(zone);
  return zone;
}

export function applyBaseChunkPipeMask(match) {
  if (!match.baseChunk) {
    clearBaseChunkL1Mask(match);
    return;
  }
  const mask = maskBaseChunkL1Pipes(match.world, match.baseChunk);
  match.pathPipeMask = mask;
  match.baseChunk.navPoints = mask.navPoints;
}

export function distToBlockAABB(px, py, b) {
  const nx = Math.max(b.x, Math.min(px, b.x + b.w));
  const ny = Math.max(b.y, Math.min(py, b.y + b.h));
  return Math.hypot(px - nx, py - ny);
}

/**
 * Best interactable block within radius (door / gen / factory / base).
 * Scores distance + facing raycast so overlapping footprints resolve to what
 * the player is looking at (not only Euclidean nearest).
 */

export function findInteractTarget(match, unit, radius = GAME_PACK.interactRadius) {
  if (!match || !unit) return null;
  const face =
    unit.facingRad != null && Number.isFinite(unit.facingRad)
      ? unit.facingRad
      : unit.aimRad != null
        ? unit.aimRad
        : 0;
  const fx = Math.cos(face);
  const fy = Math.sin(face);
  let best = null;
  let bestScore = -Infinity;
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;
    if (!(b.canToggle || b.isGen || b.isFactory || b.isDefeatCondition)) continue;
    const d = distToBlockAABB(unit.x, unit.y, b);
    if (d > radius) continue;
    const cx = (b.x || 0) + (b.w || 64) * 0.5;
    const cy = (b.y || 0) + (b.h || 64) * 0.5;
    const dx = cx - unit.x;
    const dy = cy - unit.y;
    const len = Math.hypot(dx, dy) || 1;
    const facingDot = (dx / len) * fx + (dy / len) * fy;
    // Prefer in-front targets; soft-penalize behind. Closer still wins when aligned.
    const score = facingDot * 120 - d;
    if (score > bestScore) {
      bestScore = score;
      best = b;
    }
  }
  return best;
}

export function tryInteract(match, unit) {
  // Vehicle enter/exit shares E / INTERACT (Unified Input).
  if (tryVehicleInteract(match, unit)) return;

  const best = findInteractTarget(match, unit);
  if (!best) return;

  if (best.canToggle && best.isDoor) {
    // Enemies cannot open — player / driver only.
    if (unit.role !== 'player') return;
    best.isOpen = !best.isOpen;
    match.interactPrompt = best.isOpen ? 'Door open' : 'Door closed';
    return;
  }

  // Gen / Base → request UI panel (app opens receive panel; no window.prompt).
  if (unit.role !== 'player') return;

  if (best.isGen && best.genRate) {
    match.pendingUi = {
      type: 'receive-gen',
      blockId: best.id,
    };
    match.interactPrompt = `E: Gen ${best.genStock || 0}`;
    return;
  }

  if (best.isDefeatCondition) {
    match.pendingUi = {
      type: 'receive-base',
      blockId: best.id,
    };
    match.interactPrompt = 'E: Base';
    return;
  }

  if (best.isFactory) {
    interactFactory(match, best);
  }
}

/** Snapshot for Gen receive panel. */

export function getGenReceiveState(match, blockId) {
  const block = findBlockById(match, blockId);
  if (!block || !block.alive || !block.isGen) return null;
  return {
    blockId: block.id,
    label: block.label || block.itemId || 'Gen',
    itemId: block.genRate ? block.genRate.itemId : null,
    stock: block.genStock || 0,
    stockMax: block.genStockMax || 64,
    timerSec: Math.max(0, block.genTimer || 0),
    intervalSec: block.genRate ? block.genRate.intervalSec : 0,
    amountPerTick: block.genRate ? block.genRate.amount : 0,
    hp: block.hp,
    maxHp: block.maxHp,
  };
}

/**
 * Distance from AABB center to surface along unit direction (cos, sin).
 * Axis-aligned box half-extents hw/hh — needed so diagonal eject clears Gen/Base.
 */

export function aabbRayExitDist(hw, hh, cos, sin) {
  let t = Infinity;
  if (Math.abs(cos) > 1e-8) t = Math.min(t, hw / Math.abs(cos));
  if (Math.abs(sin) > 1e-8) t = Math.min(t, hh / Math.abs(sin));
  return Number.isFinite(t) ? t : Math.max(hw, hh);
}

/**
 * Eject stock as a world drop toward the player (pickup in-scene).
 * Does not write inventory directly — player walks to collect.
 * @param {{ hw?: number, hh?: number }} [boxHalf] half-extents of source block from center.
 *   When set, spawn at AABB surface + dropEjectMargin along player dir.
 */

export function takeGenResources(match, blockId, amount = Infinity) {
  const block = findBlockById(match, blockId);
  if (!block || !block.alive || !block.isGen || !block.genRate) {
    return { taken: 0, itemId: null, reason: 'No gen' };
  }
  const itemId = block.genRate.itemId;
  const want = Math.min(
    block.genStock || 0,
    Number.isFinite(amount) ? amount : block.genStock || 0
  );
  if (want <= 0) return { taken: 0, itemId, reason: 'Empty' };

  const cx = block.x + block.w / 2;
  const cy = block.y + block.h / 2;
  const boxHalf = { hw: block.w * 0.5, hh: block.h * 0.5 };
  if (!ejectDropTowardPlayer(match, cx, cy, itemId, want, boxHalf)) {
    return { taken: 0, itemId, reason: 'Drop failed' };
  }
  block.genStock = (block.genStock || 0) - want;
  match.interactPrompt = `Ejected ${want} ${itemId} — walk to pick up`;
  return { taken: want, itemId, mode: 'world_drop' };
}

/**
 * Base receive panel state.
 */

export function getBaseReceiveState(match) {
  const base = match && match.base;
  if (!base || !base.alive) return null;
  const storage = base.storage || null;
  return {
    blockId: base.id,
    label: 'Base',
    hp: base.hp,
    maxHp: base.maxHp,
    hasStorageApi: !!storage,
    /** @type {Array<{ itemId: string, count: number }>} */
    bags: storage && Array.isArray(storage.bags) ? storage.bags : [],
    note: storage
      ? null
      : 'Base storage missing — place Base again or report bug',
  };
}

/**
 * Take base storage bag → world drop toward player (not inventory).
 */

export function takeBaseResources(match, itemId, amount = Infinity) {
  const base = match && match.base;
  if (!base || !base.alive) {
    return { taken: 0, itemId, reason: 'No base' };
  }
  const storage = base.storage;
  if (!storage || !Array.isArray(storage.bags)) {
    return {
      taken: 0,
      itemId,
      reason: 'Base storage API not ready',
    };
  }
  let bag = null;
  for (let i = 0; i < storage.bags.length; i++) {
    if (storage.bags[i].itemId === itemId) {
      bag = storage.bags[i];
      break;
    }
  }
  if (!bag || bag.count <= 0) {
    return { taken: 0, itemId, reason: 'Empty' };
  }
  const want = Math.min(
    bag.count,
    Number.isFinite(amount) ? amount : bag.count
  );

  const cx = base.x + base.w / 2;
  const cy = base.y + base.h / 2;
  const boxHalf = { hw: base.w * 0.5, hh: base.h * 0.5 };
  if (!ejectDropTowardPlayer(match, cx, cy, itemId, want, boxHalf)) {
    return { taken: 0, itemId, reason: 'Drop failed' };
  }
  bag.count -= want;
  if (base.generatorList) {
    for (let g = 0; g < base.generatorList.length; g++) {
      const gen = base.generatorList[g];
      if (gen && gen.itemId === itemId) gen.stock = bag.count;
    }
  }
  match.interactPrompt = `Ejected ${want} ${itemId} — walk to pick up`;
  return { taken: want, itemId, mode: 'world_drop' };
}

export function findBlockById(match, blockId) {
  if (!match || blockId == null) return null;
  for (let i = 0; i < match.blocks.length; i++) {
    if (match.blocks[i].id === blockId) return match.blocks[i];
  }
  return null;
}

export function interactFactory(match, factory) {
  match.pendingUi = { type: 'upgrade', blockId: factory.id };
  if (factory.factoryBusy) {
    match.interactPrompt = `Factory: ${Math.ceil(factory.factoryTimer)}s left`;
  } else if (factory.factoryWeaponId) {
    match.interactPrompt = 'Factory: upgrade ready';
  } else {
    match.interactPrompt = 'Factory: put a weapon in';
  }
}

/** Start an upgrade from one inventory slot. Guns with no recipe stay put. */
export function depositFactoryWeapon(match, factory, slotIndex) {
  if (!match || !factory || !factory.alive) return 'closed';
  if (factory.factoryBusy || factory.factoryWeaponId) return 'busy';
  const slot = match.inventory && match.inventory[slotIndex];
  if (!isWeaponSlot(slot)) return 'not-weapon';
  const weaponId = slot.weaponId || slot.itemId;
  const recipe = getUpgradeRecipe(weaponId);
  if (!recipe) {
    match.interactPrompt = 'No upgrade recipe';
    return 'no-recipe';
  }
  factory.factoryBusy = true;
  factory.factoryDuration = recipe.upgradeTimeSec;
  factory.factoryTimer = recipe.upgradeTimeSec;
  factory.factorySourceId = weaponId;
  factory._pendingResult = recipe.resultWeaponId;
  factory.factoryWeaponId = null;
  consumeSlotItem(match.inventory, slotIndex, 1);
  match.interactPrompt = `Upgrading → ${recipe.resultWeaponId}`;
  return 'ok';
}

/** Put the finished weapon into the first empty inventory slot. */
export function collectFactoryWeapon(match, factory) {
  if (!match || !factory || factory.factoryBusy || !factory.factoryWeaponId) return 'empty';
  const leftover = addItemToInventory(match.inventory, factory.factoryWeaponId, 1);
  if (leftover !== 0) {
    match.interactPrompt = 'Inventory full';
    return 'full';
  }
  factory.factoryWeaponId = null;
  factory.factorySourceId = null;
  factory.factoryDuration = 0;
  factory._pendingResult = null;
  match.interactPrompt = 'Upgrade collected';
  return 'ok';
}

export function updateFactory(match, dt) {
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive || !b.isFactory || !b.factoryBusy) continue;
    b.factoryTimer -= dt;
    if (b.factoryTimer <= 0) {
      b.factoryTimer = 0;
      b.factoryBusy = false;
      b.factoryWeaponId = b._pendingResult || b.factoryWeaponId;
      b._pendingResult = null;
    }
  }
}

function blockHitSfx(block) {
  const kind = block && block.harvestKind;
  if (kind === 'TREE') return 'combat.hit.wood';
  if (kind === 'STONE' || kind === 'ORE') return 'combat.hit.stone';
  return 'combat.hit.block';
}

export function applyDamageToBlock(match, block, baseDamage, damageType, ctx = {}) {
  if (!block || !block.alive) return;

  const sourceTeam = ctx.sourceTeam;
  const damageKind = ctx.damageKind || 'PROJECTILE';
  const fromTurret = !!ctx.fromTurret;
  const skipLoot = !!ctx.skipLoot;

  // Turret bullets: skip damage to other turrets and all blocks except resources.
  if (fromTurret) {
    if (!block.isHarvest) return;
  }

  // Team grief: same team cannot destroy own BaseBlock; own blocks only TOOL.
  // Hostility is Team-based — not a Player-only special case.
  if (sourceTeam != null && (sourceTeam | 0) === (block.team | 0)) {
    if (block.isDefeatCondition) return;
    if (damageKind !== 'TOOL') return;
  }

  // Pierce vs resources: still pays pierce cost / HP, but heal-style negative ignored.
  if (baseDamage < 0) return;
  const hpBefore = block.hp;
  let dmg = scaledHitDamage(
    baseDamage,
    damageType,
    block.armorType || 'DEFAULT'
  );
  const resist =
    block.resistPercent &&
    block.resistPercent[damageType || 'DEFAULT'];
  if (typeof resist === 'number' && resist !== 0) {
    dmg *= Math.max(0, 1 - resist / 100);
  }
  if (block.isWire && damageType === 'DEFAULT') {
    dmg *= WIRE_MELEE_MULT;
  }
  block.hp -= dmg;
  if (ctx.impact && dmg > 0 && hpBefore > 0) playSfx(blockHitSfx(block));
  match.stats.damageDealt += dmg;
  if (block.hp <= 0) {
    destroyBlock(match, block, { skipLoot: skipLoot && !!block.isHarvest });
  }
}

export function destroyBlock(match, block, opts = {}) {
  if (!block || !block.alive) return;
  block.alive = false;
  unregisterSenseBlock(match, block);
  playSfx('world.broken');
  block.hp = 0;
  if (block.isGen) {
    block.genStock = 0;
    block.genTimer = 0;
  }
  clearFootprint(match.occupancy, block.gx, block.gy, block.fw, block.fh);

  // Piercing resources counts as block cost only — no loot drop.
  if (block.isHarvest && block.dropItemId && !opts.skipLoot) {
    spawnDrop(match, block.x + block.w / 2, block.y + block.h / 2, block.dropItemId, block.dropCount);
  }

  if (block.isDefeatCondition) {
    match.base = block;
    match.baseChunk = null;
    clearBaseChunkL1Mask(match);
    refreshEdgeAreas(match);
    openHuntArea(match);
    const loseMode = getBalancePack().loseMode === 2 ? 2 : 1;
    if (loseMode !== 2 && !match.outcome) match.outcome = 'lose';
  }
  if (block.isDefeatCondition || block.isTurret || block.isGen) {
    rebuildTerritories(match);
  }
}

export function updateBlockSystems(match, dt) {
  const player = getPlayerUnit(match);
  const turnRate = GAME_PACK.turretTurnRateRadPerSec;
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;

    const armedId =
      b.weaponId ||
      (Array.isArray(b.weaponMounts) &&
        b.weaponMounts.some((m) => m && m.weaponId) &&
        (b.weaponMounts.find((m) => m && m.weaponId) || {}).weaponId);
    const isArmed = b.isTurret || (b.isDefeatCondition && armedId);
    if (isArmed && typeof b.turretTargetAimRad === 'number') {
      if (typeof b.turretAimRad !== 'number') b.turretAimRad = 0;
      b.turretAimRad = slewAngle(b.turretAimRad, b.turretTargetAimRad, turnRate, dt);
      // Per-mount slew (uses mount.turretTurnRate when set).
      if (Array.isArray(b.mountRuntime) && Array.isArray(b.weaponMounts)) {
        for (let m = 0; m < b.mountRuntime.length; m++) {
          const rt = b.mountRuntime[m];
          const mount = b.weaponMounts[m];
          if (!rt || typeof rt.targetAimRad !== 'number') continue;
          const rate =
            mount && mount.turretTurnRate != null
              ? Number(mount.turretTurnRate) || turnRate
              : turnRate;
          if (typeof rt.aimRad !== 'number') rt.aimRad = b.turretAimRad;
          rt.aimRad = slewAngle(rt.aimRad, rt.targetAimRad, rate, dt);
        }
      }
    }

    if (b.isHeal && player && !b.areaTrigger) {
      // Legacy fallback if areaTrigger missing — prefer CONTINUOUS_TICK pad.
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      if (Math.hypot(player.x - cx, player.y - cy) <= b.healRadius) {
        player.hp = Math.min(player.maxHp, player.hp + b.healPerSec * dt);
      }
    }

    if (b.isGen && b.genRate) {
      b.genTimer -= dt;
      if (b.genTimer <= 0) {
        b.genTimer = b.genRate.intervalSec;
        b.genStock = Math.min(
          b.genStockMax,
          b.genStock + b.genRate.amount
        );
      }
    }

    // Skill-driven Generate / Produce (from attached skills on Block/Turret/Vehicle hosts).
    tickBlockGenerateSkills(match, b, dt);
    tickBlockProduceSkills(match, b, dt);

    // Inherent BaseBlock multi-resource generators (legacy; also fed by migration).
    if (b.generatorList && b.generatorList.length) {
      for (let g = 0; g < b.generatorList.length; g++) {
        const gen = b.generatorList[g];
        gen.timer -= dt;
        if (gen.timer <= 0) {
          gen.timer = gen.intervalSec;
          gen.stock = Math.min(64, gen.stock + gen.amount);
        }
      }
      if (b.isDefeatCondition) syncBaseStorageFromGenerators(b);
    }
  }
}

function resolveMatchSkillsMap(match) {
  const doc = (match && (match.editorMapDoc || match.mapDoc)) || null;
  return doc && doc.skills ? doc.skills : null;
}

/** Resolve GENERATE_RESOURCE skill effects attached to a placeable. */
function tickBlockGenerateSkills(match, block, dt) {
  if (!block || !block.alive || !Array.isArray(block.skills) || !block.skills.length) return;
  const skillsMap = resolveMatchSkillsMap(match);
  if (!skillsMap) return;
  if (!block._skillGenTimers) block._skillGenTimers = Object.create(null);
  for (let i = 0; i < block.skills.length; i++) {
    const sid = block.skills[i];
    if (typeof sid !== 'string' || !sid) continue;
    const def = skillsMap[sid];
    if (!def || def.pending) continue;
    const effect = def.effect || {};
    const isGen =
      effect.type === 'GENERATE_RESOURCE' ||
      def.effectType === 'Generate';
    if (!isGen) continue;
    const interval = Math.max(0.25, Number(effect.intervalSec) || Number(def.cooldownSec) || 30);
    const amount = Math.max(1, Number(effect.amount) || 1);
    const itemId = effect.itemId || '';
    if (!block._skillGenTimers[sid]) block._skillGenTimers[sid] = interval;
    block._skillGenTimers[sid] -= dt;
    if (block._skillGenTimers[sid] > 0) continue;
    block._skillGenTimers[sid] = interval;
    // Mirror into genStock when this is a Gen host; else grow generatorList row.
    if (block.isGen || block.genRate) {
      block.genStock = Math.min(block.genStockMax || 64, (block.genStock || 0) + amount);
      if (itemId && block.genRate && !block.genRate.itemId) block.genRate.itemId = itemId;
    } else if (Array.isArray(block.generatorList)) {
      let row = null;
      for (let g = 0; g < block.generatorList.length; g++) {
        if (block.generatorList[g] && block.generatorList[g].itemId === itemId) {
          row = block.generatorList[g];
          break;
        }
      }
      if (!row && itemId) {
        row = { itemId, amount, intervalSec: interval, stock: 0, timer: interval };
        block.generatorList.push(row);
      }
      if (row) row.stock = Math.min(64, (row.stock || 0) + amount);
    }
  }
}

/** Active units in play — the pool the global Train limit counts against. */
function countActiveUnits(match) {
  let n = 0;
  const units = (match && match.pools && match.pools.units) || [];
  for (let i = 0; i < units.length; i++) if (units[i].active) n++;
  // Produced vehicles count toward the same global Train ceiling.
  const vehicles = (match && match.vehicles) || [];
  for (let i = 0; i < vehicles.length; i++) if (vehicles[i].active) n++;
  return n;
}

/** Vehicle record (item def) behind a Produce unitId, or null for foot units. */
function producedVehicleDef(unitId) {
  const def = getItemDef(unitId);
  if (def && (def.kind === 'VEHICLE' || def.isVehicle)) return def;
  if (!def && isVehicleTemplateId(unitId)) return {};
  return null;
}

/** Spawn an empty Vehicle from its item record beside the producing Block. */
function spawnProducedVehicle(match, block, unitId, def, cx, cy) {
  const maxHp = def && def.maxHp != null && Number(def.maxHp) > 0 ? Number(def.maxHp) : 400;
  return spawnVehicle(match, {
    artId: normalizeVehicleArtId((def && def.artId) || unitId),
    templateId: unitId,
    x: cx,
    y: cy,
    state: VehicleState.Empty,
    team: block.team,
    driverUnitId: null,
    hp: maxHp,
    maxHp,
    speed: def ? def.speed : undefined,
    speedMax: def && def.speedMax != null ? def.speedMax : def ? def.speed : undefined,
    speedBase: def ? def.speedBase : undefined,
    accel: def ? def.accel : undefined,
    brake: def ? def.brake : undefined,
    ramSpeedMin: def ? def.ramSpeedMin : undefined,
    ramDamage: def ? def.ramDamage : undefined,
    ramCooldownSec: def ? def.ramCooldownSec : undefined,
    turnRateRadPerSec: def ? def.turnRateRadPerSec : undefined,
    armorType: def ? def.armorType : undefined,
    resistPercent: def ? def.resistPercent : undefined,
    weaponId: def ? def.weaponId || null : null,
    weaponMounts: def && Array.isArray(def.weaponMounts) ? def.weaponMounts : undefined,
    fireSyncMode: def ? def.fireSyncMode : undefined,
    infiniteAmmo: def ? def.infiniteAmmo : undefined,
    detectRadius: def ? def.detectRadius : undefined,
    mobilityHpRatio: def ? def.mobilityHpRatio : undefined,
    mobilityRepairChance: def ? def.mobilityRepairChance : undefined,
    brokenClearSec: def ? def.brokenClearSec : undefined,
    driverProtection: def ? def.driverProtection : undefined,
  });
}

/** Global ceiling for Train (PRODUCE_UNIT) spawns — Rules.trainUnitLimit. */
function trainUnitLimit(match) {
  const fromMap = match && match.mapRules ? match.mapRules.trainUnitLimit : null;
  if (fromMap != null && isFinite(fromMap)) return Math.max(0, fromMap | 0);
  const pack = getBalancePack();
  const v = pack && pack.trainUnitLimit;
  return v != null && isFinite(v) ? Math.max(0, v | 0) : 150;
}

/**
 * Resolve PRODUCE_UNIT skill effects (Train): on each interval the host
 * Block spawns its unit beside itself, on the Block's own team, leashed
 * to the Block center (pivot) with radius = half the Block's SizeView
 * span — see leash handling in sim.js unit movement.
 */
function tickBlockProduceSkills(match, block, dt) {
  if (!block || !block.alive || !Array.isArray(block.skills) || !block.skills.length) return;
  const skillsMap = resolveMatchSkillsMap(match);
  if (!skillsMap) return;
  if (!block._skillProdTimers) block._skillProdTimers = Object.create(null);
  for (let i = 0; i < block.skills.length; i++) {
    const sid = block.skills[i];
    if (typeof sid !== 'string' || !sid) continue;
    const def = skillsMap[sid];
    if (!def || def.pending) continue;
    const effect = def.effect || {};
    const isProd =
      effect.type === 'PRODUCE_UNIT' ||
      def.effectType === 'Produce';
    if (!isProd) continue;
    const interval = Math.max(0.5, Number(effect.intervalSec) || Number(def.cooldownSec) || 45);
    if (!block._skillProdTimers[sid]) block._skillProdTimers[sid] = interval;
    block._skillProdTimers[sid] -= dt;
    if (block._skillProdTimers[sid] > 0) continue;
    block._skillProdTimers[sid] = interval;
    const unitId = effect.unitId || '';
    if (!unitId) continue;
    const amount = Math.max(1, Number(effect.amount) || 1);
    const remaining = trainUnitLimit(match) - countActiveUnits(match);
    if (remaining <= 0) continue;
    const cx = block.x + block.w / 2;
    const cy = block.y + block.h / 2;
    const homeRadius = Math.max(block.w || 0, block.h || 0) / 2;
    const n = Math.min(amount, remaining);
    // Produce may target a Vehicle record — spawn it as a Vehicle (no leash:
    // vehicles are parked where produced, not walked back by the unit loop).
    const vehicleDef = producedVehicleDef(unitId);
    for (let k = 0; k < n; k++) {
      if (vehicleDef) {
        spawnProducedVehicle(match, block, unitId, vehicleDef, cx, cy);
        continue;
      }
      spawnCraftedUnit(match, unitId, {
        team: block.team,
        x: cx,
        y: cy,
        homeBlockId: block.id,
        homeBlock: block,
        homeX: cx,
        homeY: cy,
        homeRadius,
      });
    }
  }
}

export function updateInteractPrompt(match) {
  const player = getPlayerUnit(match);
  if (!player) {
    match.interactPrompt = '';
    return;
  }
  // Keep last explicit prompt briefly; refresh proximity hint.
  let hint = vehicleInteractHint(match, player);
  if (unitIsDriving(player)) {
    if (hint) match.interactPrompt = hint;
    return;
  }
  const pack = GAME_PACK;
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;
    const d = distToBlockAABB(player.x, player.y, b);
    if (d > pack.interactRadius) continue;
    if (b.isDoor) hint = `E: ${b.isOpen ? 'Close' : 'Open'} door`;
    else if (b.isGen) hint = `E: Open Gen (${b.genStock || 0})`;
    else if (b.isDefeatCondition) hint = 'E: Open Base';
    else if (b.isFactory) hint = 'E: Factory upgrade';
  }
  const slot = getActiveSlot(match.inventory, match.activeHotbar);
  if (isToolSlot(slot)) {
    const def = getItemDef(slot.itemId);
    if (def && def.meleeRole === 'REPAIR_WRENCH') {
      hint = hint || 'LMB: wrench (repair friendly structures)';
    } else {
      hint = hint || 'LMB: tool (facing volume — harvest / walls)';
    }
  }
  if (hint) match.interactPrompt = hint;
}

/**
 * Enemy AI: General pivots + Approach/Engage/Retreat + firearms.
 * Combat target is sticky (pick once, hold) with hysteresis — no per-frame thrash.
 */
/**
 * Enemy AI entry — path/perception prep, then Mediator → Stage → Unified Input.
 * Pipeline: Event(+Δpriority) → argmax Goal → GoalToStage → Stage Actions.
 */
