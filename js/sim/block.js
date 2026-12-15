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

/**
 * Workshop ownership lives on the WORK skill itself — never on the host kind
 * and never on a separate "open panel" skill:
 *  - GENERATE_RESOURCE opens the gen panel; its stock/timer live PER ROW
 *    (`_genStock[skillId + ':r' + rowIndex]`), rows = the Gen list.
 *  - UPGRADE_ITEM opens the upgrade panel; which records the machine can
 *    convert and how fast (%) is per-row in THAT skill. The input→output
 *    pulse (name → new item + timeSec) lives once in `rules.upgrades`
 *    (Editor Rules table), falling back to the pack's weapon_upgrades.
 * Either skill on any block makes that block the owner of that shop.
 */

function resolveMatchSkillsMapEarly(match) {
  const doc = (match && (match.editorMapDoc || match.mapDoc)) || null;
  return doc && doc.skills ? doc.skills : null;
}

/** Skill ids attached to a block host (record `skills` mirrored at place). */
function blockSkillIds(block) {
  return block && Array.isArray(block.skills) ? block.skills : [];
}

/** First attached skill def whose effect matches `type`, or null. */
function blockSkillByEffect(match, block, type, effectType) {
  const skillsMap = resolveMatchSkillsMapEarly(match);
  if (!skillsMap) return null;
  const ids = blockSkillIds(block);
  for (let i = 0; i < ids.length; i++) {
    const sid = ids[i];
    if (typeof sid !== 'string' || !sid) continue;
    const def = skillsMap[sid];
    if (!def || def.pending) continue;
    const effect = def.effect || {};
    if (effect.type === type || def.effectType === effectType) return def;
  }
  return null;
}

/** First GENERATE_RESOURCE skill id attached to a block, or null. */
function blockGenSkillId(match, block) {
  const def = blockSkillByEffect(match, block, 'GENERATE_RESOURCE', 'Generate');
  return def ? def.id : null;
}

/** First UPGRADE_ITEM skill def attached to a block, or null. */
function blockUpgradeSkill(match, block) {
  return blockSkillByEffect(match, block, 'UPGRADE_ITEM', 'Upgrade');
}

/**
 * Generate rows of a skill def: `effect.rows` when present; legacy single
 * fields act as one row. Row timers/stock key by index (`sid:r0`, `sid:r1`…).
 */
function genRowsOf(def) {
  const effect = (def && def.effect) || {};
  if (Array.isArray(effect.rows) && effect.rows.length) {
    return effect.rows
      .map((r) => ({
        itemId: (r && r.itemId) || '',
        amount: Math.max(1, Number(r && r.amount) || 1),
        intervalSec: Math.max(0.25, Number(r && r.intervalSec) || Number(def.cooldownSec) || 30),
      }))
      .filter((r) => r.itemId);
  }
  return [
    {
      itemId: effect.itemId || '',
      amount: Math.max(1, Number(effect.amount) || 1),
      intervalSec: Math.max(0.25, Number(effect.intervalSec) || Number(def.cooldownSec) || 30),
    },
  ];
}

/** Per-row generate stock map (the only stock store for skill-driven gen). */
function genStockMap(block) {
  if (!block._genStock || typeof block._genStock !== 'object') {
    block._genStock = Object.create(null);
  }
  return block._genStock;
}

function genStockOf(block, key) {
  const map = genStockMap(block);
  const n = key ? map[key] : 0;
  return Math.max(0, Number(n) || 0);
}

/** Sum of every GENERATE_RESOURCE row stock on this host (hint/display). */
export function blockGenStockTotal(match, block) {
  if (!block || !block.alive) return 0;
  const skillsMap = resolveMatchSkillsMapEarly(match);
  if (!skillsMap) return 0;
  let total = 0;
  const ids = blockSkillIds(block);
  for (let i = 0; i < ids.length; i++) {
    const sid = ids[i];
    if (typeof sid !== 'string' || !sid) continue;
    const def = skillsMap[sid];
    if (!def || def.pending) continue;
    const effect = def.effect || {};
    if (effect.type !== 'GENERATE_RESOURCE' && def.effectType !== 'Generate') continue;
    const rows = genRowsOf(def);
    for (let r = 0; r < rows.length; r++) total += genStockOf(block, sid + ':r' + r);
  }
  return total;
}

/**
 * The `upgrades` pulse for one input id: `{ outputId, timeSec }` or null.
 * Source order: map Rules table (`rules.upgrades`, Editor-set) → pack
 * `weapon_upgrades` (legacy recipes). Any item kind can be an input.
 */
export function upgradeRowFor(match, itemId) {
  if (!itemId) return null;
  const list = match && match.mapRules && Array.isArray(match.mapRules.upgrades)
    ? match.mapRules.upgrades
    : null;
  if (list) {
    for (let i = 0; i < list.length; i++) {
      const row = list[i];
      if (row && (row.itemId === itemId || row.inputId === itemId) && row.outputId) {
        return {
          outputId: row.outputId,
          timeSec: Math.max(0.1, Number(row.timeSec) || 10),
        };
      }
    }
  }
  const recipe = getUpgradeRecipe(itemId);
  if (recipe && recipe.resultWeaponId) {
    return {
      outputId: recipe.resultWeaponId,
      timeSec: Math.max(0.1, Number(recipe.upgradeTimeSec) || 10),
    };
  }
  return null;
}

/** Machine row for `itemId` inside an UPGRADE_ITEM skill, or null. */
function upgradeSkillRow(def, itemId) {
  const rows = def && def.effect && Array.isArray(def.effect.rows) ? def.effect.rows : [];
  for (let i = 0; i < rows.length; i++) {
    if (rows[i] && rows[i].itemId === itemId) return rows[i];
  }
  return null;
}

/**
 * Effective conversion for one machine row: the row's OWN cloned
 * outputId/timeSec win (each machine may format the same item
 * differently); rows cloned before timeSec existed fall back to the
 * Rules/pack pulse. Time × skill % (0% = as-is 100%).
 */
function upgradeMachineRow(match, def, itemId) {
  const row = upgradeSkillRow(def, itemId);
  if (!row) return null;
  const pulse = upgradeRowFor(match, itemId);
  const outputId = row.outputId || (pulse && pulse.outputId) || '';
  if (!outputId) return null;
  const baseTime =
    Number(row.timeSec) > 0 ? Number(row.timeSec) : pulse ? pulse.timeSec : 0;
  if (!(baseTime > 0)) return null;
  const pct = Number(row.speedPct) || 0;
  const mult = pct > 0 ? pct / 100 : 1;
  return { outputId, duration: Math.max(0.1, baseTime * mult) };
}

/** Upgrade work state per UPGRADE_ITEM skill id on the owner block. */
function upgradeStateOf(block, skillId) {
  if (!block._upgradeBySkill || typeof block._upgradeBySkill !== 'object') {
    block._upgradeBySkill = Object.create(null);
  }
  if (!block._upgradeBySkill[skillId]) {
    block._upgradeBySkill[skillId] = {
      busy: false,
      timer: 0,
      duration: 0,
      weaponId: null,
      resultId: null,
      sourceId: null,
    };
  }
  return block._upgradeBySkill[skillId];
}

/** Shop summary for sim.js/UI: attached UPGRADE_ITEM skill + its live state. */
export function upgradeInfoFor(match, block) {
  if (!block || !block.alive) return null;
  const def = blockUpgradeSkill(match, block);
  if (def) {
    const st = upgradeStateOf(block, def.id);
    return {
      skillId: def.id,
      busy: !!st.busy,
      timer: st.timer,
      duration: st.duration || 0,
      weaponId: st.weaponId,
      resultId: st.resultId,
      sourceId: st.sourceId,
    };
  }
  if (block.isFactory) {
    return {
      skillId: null,
      busy: !!block.factoryBusy,
      timer: block.factoryTimer,
      duration: block.factoryDuration || 0,
      weaponId: block.factoryWeaponId,
      resultId: block._pendingResult || null,
      sourceId: block.factorySourceId,
    };
  }
  return null;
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
    if (
      !(
        b.canToggle ||
        b.isGen ||
        b.isFactory ||
        b.isDefeatCondition ||
        blockGenSkillId(match, b) ||
        blockUpgradeSkill(match, b)
      )
    )
      continue;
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

  // Panels follow the work skills themselves: Generate → gen panel,
  // UPGRADE_ITEM → upgrade panel. Host kind/flags never gate them; only
  // the owner team may use its shop (same-team, like the legacy flow).
  if (unit.role !== 'player') return;

  const sameTeam = (unit.team | 0) === (best.team | 0);
  if (sameTeam && blockUpgradeSkill(match, best)) {
    interactFactory(match, best);
    return;
  }
  if (sameTeam && blockGenSkillId(match, best)) {
    match.pendingUi = {
      type: 'receive-gen',
      blockId: best.id,
      skillId: blockGenSkillId(match, best),
    };
    match.interactPrompt = `E: Gen ${blockGenStockTotal(match, best)}`;
    return;
  }

  // Legacy fallbacks (pack records without work skills).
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

export function getGenReceiveState(match, blockId, skillId) {
  const block = findBlockById(match, blockId);
  if (!block || !block.alive) return null;
  // Skill-driven path: stock/item/timer belong to ONE Generate skill.
  const sid = skillId || blockGenSkillId(match, block);
  if (sid) {
    const skillsMap = resolveMatchSkillsMapEarly(match);
    const def = skillsMap ? skillsMap[sid] : null;
    if (def && !def.pending) {
      const timers = block._skillGenTimers || {};
      const rows = genRowsOf(def).map((row, index) => {
        const key = sid + ':r' + index;
        return {
          rowKey: key,
          itemId: row.itemId,
          stock: genStockOf(block, key),
          stockMax: 64,
          timerSec: Math.max(0, Number(timers[key]) || 0),
          intervalSec: row.intervalSec,
          amountPerTick: row.amount,
        };
      });
      const first = rows[0] || {
        itemId: '',
        stock: 0,
        stockMax: 64,
        timerSec: 0,
        intervalSec: 30,
        amountPerTick: 1,
      };
      return {
        blockId: block.id,
        skillId: sid,
        label: block.label || block.itemId || 'Gen',
        // Legacy mirrors of row 0 (older UI reads these).
        itemId: first.itemId,
        stock: first.stock,
        stockMax: first.stockMax,
        timerSec: first.timerSec,
        intervalSec: first.intervalSec,
        amountPerTick: first.amountPerTick,
        rows,
        hp: block.hp,
        maxHp: block.maxHp,
      };
    }
  }
  // Legacy genRate path (pack records without skill gen yet).
  if (!block.isGen) return null;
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

export function takeGenResources(match, blockId, amount = Infinity, skillId, itemIdHint) {
  const block = findBlockById(match, blockId);
  if (!block || !block.alive) {
    return { taken: 0, itemId: null, reason: 'No gen' };
  }
  // Skill path: take from ONE Gen row's stock (never a shared block pool).
  // `itemIdHint` picks the row; without it, the first row holding stock.
  const sid = skillId || blockGenSkillId(match, block);
  if (sid) {
    const skillsMap = resolveMatchSkillsMapEarly(match);
    const def = skillsMap ? skillsMap[sid] : null;
    if (def && !def.pending) {
      const rows = genRowsOf(def);
      let rowIndex = -1;
      for (let r = 0; r < rows.length; r++) {
        if (itemIdHint && rows[r].itemId === itemIdHint) {
          rowIndex = r;
          break;
        }
        if (!itemIdHint && genStockOf(block, sid + ':r' + r) > 0) {
          rowIndex = r;
          break;
        }
      }
      if (rowIndex < 0 && itemIdHint) {
        return { taken: 0, itemId: itemIdHint, reason: 'Empty' };
      }
      if (rowIndex < 0) rowIndex = 0;
      const itemId = rows[rowIndex] ? rows[rowIndex].itemId : '';
      const key = sid + ':r' + rowIndex;
      const stock = genStockOf(block, key);
      const want = Math.min(stock, Number.isFinite(amount) ? amount : stock);
      if (want <= 0) return { taken: 0, itemId, reason: 'Empty' };
      const cx = block.x + block.w / 2;
      const cy = block.y + block.h / 2;
      const boxHalf = { hw: block.w * 0.5, hh: block.h * 0.5 };
      if (!ejectDropTowardPlayer(match, cx, cy, itemId, want, boxHalf)) {
        return { taken: 0, itemId, reason: 'Drop failed' };
      }
      genStockMap(block)[key] = stock - want;
      match.interactPrompt = `Ejected ${want} ${itemId} — walk to pick up`;
      return { taken: want, itemId, mode: 'world_drop' };
    }
  }
  // Legacy genRate path.
  if (!block.isGen || !block.genRate) {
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

/**
 * Upgrade work state lives on the UPGRADE_ITEM skill's owner block,
 * per skill id (`_upgradeBySkill`). Legacy isFactory blocks keep `factory*`.
 * A deposit needs BOTH: a pulse row (rules.upgrades / pack) AND a machine
 * row in this skill (what this machine can do + its speed % for that record).
 */
function upgradeStateFor(match, block) {
  const def = blockUpgradeSkill(match, block);
  return def ? upgradeStateOf(block, def.id) : null;
}

export function interactFactory(match, factory) {
  match.pendingUi = { type: 'upgrade', blockId: factory.id };
  const info = upgradeInfoFor(match, factory);
  if (info && info.busy) {
    match.interactPrompt = `Factory: ${Math.ceil(info.timer)}s left`;
  } else if (info && info.weaponId) {
    match.interactPrompt = 'Factory: upgrade ready';
  } else {
    match.interactPrompt = 'Factory: put an item in';
  }
}

/** Start a conversion from one inventory slot. Items with no machine row stay put. */
export function depositFactoryWeapon(match, factory, slotIndex) {
  if (!match || !factory || !factory.alive) return 'closed';
  const info = upgradeInfoFor(match, factory);
  if (info && (info.busy || info.weaponId)) return 'busy';
  const slot = match.inventory && match.inventory[slotIndex];
  if (!slot) return 'not-weapon';
  const itemId = slot.weaponId || slot.itemId;
  if (!itemId) return 'not-weapon';
  const def = blockUpgradeSkill(match, factory);
  if (def) {
    // This machine's own cloned row decides output + time (Rules/pack
    // pulse only seeds rows that predate cloning).
    const conv = upgradeMachineRow(match, def, itemId);
    if (!conv) {
      match.interactPrompt = 'No upgrade recipe';
      return 'no-recipe';
    }
    const st = upgradeStateOf(factory, def.id);
    st.busy = true;
    st.duration = conv.duration;
    st.timer = conv.duration;
    st.sourceId = itemId;
    st.resultId = conv.outputId;
    st.weaponId = null;
    consumeSlotItem(match.inventory, slotIndex, 1);
    match.interactPrompt = `Upgrading → ${conv.outputId}`;
    return 'ok';
  }
  // Legacy isFactory: weapons only, pack recipes.
  if (!isWeaponSlot(slot)) return 'not-weapon';
  const recipe = getUpgradeRecipe(itemId);
  if (!recipe) {
    match.interactPrompt = 'No upgrade recipe';
    return 'no-recipe';
  }
  factory.factoryBusy = true;
  factory.factoryDuration = recipe.upgradeTimeSec;
  factory.factoryTimer = recipe.upgradeTimeSec;
  factory.factorySourceId = itemId;
  factory._pendingResult = recipe.resultWeaponId;
  factory.factoryWeaponId = null;
  consumeSlotItem(match.inventory, slotIndex, 1);
  match.interactPrompt = `Upgrading → ${recipe.resultWeaponId}`;
  return 'ok';
}

/** Put the finished item into the first empty inventory slot. */
export function collectFactoryWeapon(match, factory) {
  if (!match || !factory) return 'empty';
  const st = upgradeStateFor(match, factory);
  const busy = st ? st.busy : factory.factoryBusy;
  const held = st ? st.weaponId : factory.factoryWeaponId;
  if (busy || !held) return 'empty';
  const leftover = addItemToInventory(match.inventory, held, 1);
  if (leftover !== 0) {
    match.interactPrompt = 'Inventory full';
    return 'full';
  }
  if (st) {
    st.weaponId = null;
    st.sourceId = null;
    st.duration = 0;
    st.resultId = null;
  } else {
    factory.factoryWeaponId = null;
    factory.factorySourceId = null;
    factory.factoryDuration = 0;
    factory._pendingResult = null;
  }
  match.interactPrompt = 'Upgrade collected';
  return 'ok';
}

export function updateFactory(match, dt) {
  for (let i = 0; i < match.blocks.length; i++) {
    const b = match.blocks[i];
    if (!b.alive) continue;
    // Skill-owned upgrade work (any block ticking UPGRADE_ITEM).
    const st = upgradeStateFor(match, b);
    if (st && st.busy) {
      st.timer -= dt;
      if (st.timer <= 0) {
        st.timer = 0;
        st.busy = false;
        st.weaponId = st.resultId || st.weaponId;
        st.resultId = null;
      }
      continue;
    }
    // Legacy isFactory work.
    if (!b.isFactory || !b.factoryBusy) continue;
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
  // Per-row gen stock + per-skill upgrade work die with their owner.
  block._genStock = Object.create(null);
  block._upgradeBySkill = Object.create(null);
  block._skillGenTimers = Object.create(null);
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
    // Each Gen-list row ticks on its own timer into its own stock pool
    // (`sid:rN`) — rows on one host never share stock or timing.
    const rows = genRowsOf(def);
    const map = genStockMap(block);
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      const key = sid + ':r' + r;
      if (!block._skillGenTimers[key]) block._skillGenTimers[key] = row.intervalSec;
      block._skillGenTimers[key] -= dt;
      if (block._skillGenTimers[key] > 0) continue;
      block._skillGenTimers[key] = row.intervalSec;
      if (row.itemId) {
        map[key] = Math.min(64, (map[key] || 0) + row.amount);
      }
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
 * Block spawns its unit beside itself, on the Block's own team. Plain
 * spawn — no home/leash; the unit waits for Area orders or its own AI.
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
    const n = Math.min(amount, remaining);
    const vehicleDef = producedVehicleDef(unitId);
    for (let k = 0; k < n; k++) {
      if (vehicleDef) {
        spawnProducedVehicle(match, block, unitId, vehicleDef, cx, cy);
        continue;
      }
      // Plain spawn — no home/leash: the unit just stands where it was born
      // and waits for Area orders (EnterArea) or its own AI to move it.
      spawnCraftedUnit(match, unitId, {
        team: block.team,
        x: cx,
        y: cy,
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
    else if (
      (player.team | 0) === (b.team | 0) &&
      blockGenSkillId(match, b)
    )
      hint = `E: Open Gen (${blockGenStockTotal(match, b)})`;
    else if (b.isGen) hint = `E: Open Gen (${b.genStock || 0})`;
    else if (b.isDefeatCondition) hint = 'E: Open Base';
    else if (
      (player.team | 0) === (b.team | 0) &&
      blockUpgradeSkill(match, b)
    )
      hint = 'E: Factory upgrade';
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
