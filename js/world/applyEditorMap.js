/**
 * Materialize editor / room map JSON into a live match.
 * Placeholders in the map file → real blocks/units/areas at load.
 * Editor maps do NOT keep FlatLand handmade red edgeAreas.
 */

import {
  getBalancePack,
  getBlockDef,
  getItemDef,
  getUnitArchetype,
  L3_SIZE,
  TEAM,
  deriveCollisionLayer,
} from '../config.js';
import { GAME_PACK } from '../defs/gamePack.js';
import {
  getDayConfig,
  WEAPON_UPGRADES,
  clearPlayItemOverlay,
  installPlayItemOverlay,
  installPlayUnitOverlay,
  installPlayWeaponOverlay,
} from '../defs/registry.js';
import {
  enemyTeamId,
  firstTeamId,
  playerTeamId,
  teamIdByRole,
} from '../defs/teams.js';
import { createAmmoState } from '../combat/weapons.js';
import { ensureUnitSkills } from '../combat/skills.js';
import { ensureMeleeSwing } from '../combat/meleeTools.js';
import { ensureUnitMorale, seedMoraleFromArchetype } from '../combat/morale.js';
import { seedShieldFromArchetype } from '../combat/shield.js';
import { ensureBlackboardStub } from '../combat/taunt.js';
import {
  equipArmorOnUnit,
  equipShieldOnUnit,
  readLoadoutOrders,
} from '../player/inventory.js';
import {
  applyEffectiveArchetypeToUnit,
  resolveEffectiveArchetype,
} from '../ai/archetypes.js';
import {
  ensureUnitWearVisuals,
  skinGroupIdFromSheet,
  UNIT_VISUAL_ACTIONS,
} from '../view/unitVisual.js';
import { acquireUnit } from './pools.js';
import { canPlaceFootprint, worldToL3 } from './occupancy.js';
import { rebuildTerritories } from '../sim/territory.js';
import {
  applyBaseChunkPipeMask,
  buildBaseChunk,
  ensureBaseStorage,
  registerBlock,
  syncBaseStorageFromGenerators,
} from '../sim/block.js';
import { createPlacedBlock } from '../sim/place.js';
import {
  isVehicleTemplateId,
  normalizeVehicleArtId,
  seatUnitInVehicle,
  spawnVehicle,
  VehicleState,
} from '../sim/vehicle.js';
import { refreshEdgeAreas } from './world.js';
import {
  installSenseTeams,
  rebuildSenseIndexFromMatch,
  registerSenseUnit,
  unregisterSenseUnit,
} from '../ai/senseIndex.js';
import { resetPlayerStats } from '../sim/unit.js';
import { sanitizeMapDoc } from '../editor/mapDoc.js';
import { bakeTacticalData, needsTacticalBake } from '../editor/tacticalBaker.js';
import { ensureUnitAiFields } from '../editor/defaultMapFactory.js';

function isVehicleItem(doc, templateId) {
  const rec = doc && doc.items && doc.items[templateId];
  return !!(rec && (rec.kind === 'VEHICLE' || rec.isVehicle));
}

/**
 * Weapon from loadout currentSlot only — never invent defaultWeapon
 * (empty / unarmed Editor loadout must stay weaponId null).
 */
function resolveSpawnWeaponId(orders) {
  return orders && orders.weaponId ? orders.weaponId : null;
}

/** Doc.units row loadout: Array (incl. []) wins; undefined → []. */
function editorSheetLoadout(docSheet, archetypeFallback) {
  if (docSheet) {
    return Array.isArray(docSheet.startingLoadout) ? docSheet.startingLoadout : [];
  }
  if (archetypeFallback && Array.isArray(archetypeFallback.startingLoadout)) {
    return archetypeFallback.startingLoadout;
  }
  return [];
}

/** Same wear contract as wave spawn — loadout On → unit activeArmor* / shield. */
function applyLoadoutWear(unit, orders) {
  if (!unit) return;
  unit.activeArmorId = null;
  unit.activeArmorTopId = null;
  unit.activeArmorVestId = null;
  unit.activeShieldId = null;
  if (!orders) return;
  if (orders.armorTopId) equipArmorOnUnit(unit, orders.armorTopId);
  if (orders.armorVestId || orders.armorId) {
    equipArmorOnUnit(unit, orders.armorVestId || orders.armorId);
  }
  if (orders.shieldId) equipShieldOnUnit(unit, orders.shieldId);
  ensureUnitWearVisuals(unit);
}

function isPlacedVehicle(doc, inst) {
  if (!inst || !inst.templateId) return false;
  return isVehicleTemplateId(inst.templateId) || isVehicleItem(doc, inst.templateId);
}

/** Merge per-instance overrides (B5) onto spawn fields. Empty = inherit. */
function readPlacedOverrides(inst) {
  const ov = inst && inst.overrides && typeof inst.overrides === 'object' ? inst.overrides : null;
  const team =
    ov && ov.team != null
      ? ov.team | 0
      : inst && inst.team != null
        ? inst.team | 0
        : null;
  let faceRad =
    inst && inst.facingRad != null && Number.isFinite(Number(inst.facingRad))
      ? Number(inst.facingRad)
      : undefined;
  if (ov && ov.facingDeg != null && Number.isFinite(Number(ov.facingDeg))) {
    faceRad = (Number(ov.facingDeg) * Math.PI) / 180;
  }
  const hpOverride =
    ov && ov.hpOverride != null && Number.isFinite(Number(ov.hpOverride))
      ? Math.max(1, Number(ov.hpOverride))
      : null;
  return {
    ov,
    team,
    faceRad,
    hpOverride,
    initialSkin: ov && ov.initialSkin ? String(ov.initialSkin) : '',
    startOpen: !!(ov && ov.startOpen),
    startingLoadout:
      ov && Array.isArray(ov.startingLoadout) ? ov.startingLoadout : null,
    drops: ov && Array.isArray(ov.drops) ? ov.drops : null,
  };
}

/** Empty vehicle on map; optional startUnitDriven uses placed team for driver. */
function spawnPlacedVehicleFromInst(match, doc, inst) {
  const tpl =
    (doc && doc.items && doc.items[inst.templateId]) || Object.create(null);
  const placed = readPlacedOverrides(inst);
  const maxHp =
    inst.maxHp != null
      ? inst.maxHp
      : tpl.maxHp != null
        ? tpl.maxHp
        : 400;
  // Editor place = footprint top-left; entity sits on SizeView center.
  const placeX = inst.x || 0;
  const placeY = inst.y || 0;
  const faceRad = placed.faceRad;
  const faceDeg = faceRad != null ? (faceRad * 180) / Math.PI : 0;
  const rawMounts = Array.isArray(tpl.weaponMounts)
    ? tpl.weaponMounts
    : Array.isArray(inst.weaponMounts)
      ? inst.weaponMounts
      : undefined;
  const weaponMounts =
    rawMounts && faceDeg
      ? rawMounts.map((m) =>
          Object.assign({}, m, {
            baseAimDeg: (m && m.baseAimDeg != null ? Number(m.baseAimDeg) : 0) + faceDeg,
          })
        )
      : rawMounts;
  const vehicle = spawnVehicle(match, {
    artId: normalizeVehicleArtId(tpl.artId || inst.templateId),
    templateId: inst.templateId,
    x: placeX + L3_SIZE * 0.5,
    y: placeY + L3_SIZE * 0.5,
    facingRad: faceRad,
    state: VehicleState.Empty,
    team: placed.team,
    driverUnitId: null,
    hp:
      placed.hpOverride != null
        ? placed.hpOverride
        : inst.currentHp != null
          ? inst.currentHp
          : maxHp,
    maxHp: maxHp,
    speed: tpl.speed,
    speedMax: tpl.speedMax != null ? tpl.speedMax : tpl.speed,
    speedBase: tpl.speedBase,
    accel: tpl.accel,
    brake: tpl.brake,
    ramSpeedMin: tpl.ramSpeedMin,
    ramDamage: tpl.ramDamage,
    ramCooldownSec: tpl.ramCooldownSec,
    turnRateRadPerSec: tpl.turnRateRadPerSec,
    armorType: tpl.armorType,
    resistPercent: tpl.resistPercent,
    weaponId: tpl.weaponId || inst.weaponId,
    weaponMounts,
    fireSyncMode: tpl.fireSyncMode || inst.fireSyncMode,
    infiniteAmmo:
      tpl.infiniteAmmo != null ? tpl.infiniteAmmo : inst.infiniteAmmo,
    detectRadius: tpl.detectRadius,
    mobilityHpRatio: tpl.mobilityHpRatio,
    mobilityRepairChance: tpl.mobilityRepairChance,
    brokenClearSec: tpl.brokenClearSec,
    driverProtection: inst.driverProtection || tpl.driverProtection || undefined,
  });
  const startDriver = (inst.startUnitDriven || tpl.startUnitDriven || '').trim();
  if (vehicle && startDriver) {
    vehicle._startUnitDriven = startDriver;
    vehicle._startDriverTeam =
      placed.team != null ? placed.team : inst.team != null ? inst.team | 0 : null;
  }
  if (vehicle && placed.initialSkin) vehicle.skinGroupId = placed.initialSkin;
  if (vehicle && placed.startOpen) vehicle.startOpen = true;
  return vehicle;
}

function lookupId(raw, getters) {
  if (!raw) return { id: '', def: null };
  const id0 = String(raw);
  for (let g = 0; g < getters.length; g++) {
    const def = getters[g](id0);
    if (def) return { id: id0, def };
  }
  const upper = id0.toUpperCase();
  if (upper !== id0) {
    for (let g = 0; g < getters.length; g++) {
      const def = getters[g](upper);
      if (def) return { id: upper, def };
    }
  }
  // Soft match: Title_Case / camel → UPPER_SNAKE (Grunt_Basic → GRUNT_BASIC).
  const snake = id0.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
  if (snake !== upper) {
    for (let g = 0; g < getters.length; g++) {
      const def = getters[g](snake);
      if (def) return { id: snake, def };
    }
  }
  return { id: id0, def: null };
}

function resolveBlockDef(templateId) {
  const blockHit = lookupId(templateId, [getBlockDef]);
  const itemHit = lookupId(templateId, [getItemDef]);
  if (!blockHit.def && !itemHit.def) return null;
  const id = blockHit.id || itemHit.id;
  const def = Object.assign({}, blockHit.def || {}, itemHit.def || {});
  // items.json owns artId; blocks.json may omit it — keep Editor/Gameplay aligned.
  if (
    itemHit.def &&
    typeof itemHit.def.artId === 'string' &&
    itemHit.def.artId.trim()
  ) {
    def.artId = itemHit.def.artId.trim();
  }
  // Map doc item override (editor sheet).
  return { id, def };
}

function resolveUnitArchetype(templateId) {
  const hit = lookupId(templateId, [getUnitArchetype]);
  return hit.def ? { id: hit.id, def: hit.def } : null;
}

function spawnPointFromDoc(doc, row) {
  const areaId = row && row.areaId;
  const areas = (doc && doc.areas) || [];
  for (let i = 0; i < areas.length; i++) {
    if (areas[i].id === areaId) {
      return {
        x: areas[i].x + areas[i].w / 2,
        y: areas[i].y + areas[i].h / 2,
        areaId: areas[i].id,
      };
    }
  }
  const cols = Math.max(1, (doc && doc.pathCols) | 0);
  const rows = Math.max(1, (doc && doc.pathRows) | 0);
  const pathSize = (doc && doc.pathSize) || 1024;
  return {
    x: (cols * pathSize) / 2,
    y: (rows * pathSize) / 2,
    areaId: '',
  };
}

function hostSpawnRow(doc) {
  const seats = (doc && doc.playerSpawns) || [];
  for (let i = 0; i < seats.length; i++) {
    if (seats[i] && seats[i].role === 'host') return seats[i];
  }
  return seats[0] || null;
}

function findDocUnitRow(doc, unitId) {
  if (!unitId || !doc || !doc.units) return null;
  const raw = String(unitId);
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
 * Host body sheet = map Settings row over pack archetype (loadout/model/stats).
 * Role "player" is control only — never invent units.PLAYER here.
 */
function resolveHostUnitSheet(doc, unitId) {
  if (!unitId) return null;
  const raw = String(unitId);
  const docRow = findDocUnitRow(doc, raw);
  const resolved = resolveUnitArchetype(raw);
  const packDef = resolved
    ? resolved.def
    : getUnitArchetype(raw) || null;
  if (docRow && packDef) {
    const merged = Object.assign({}, packDef, docRow, {
      id: docRow.id || (resolved && resolved.id) || packDef.id || raw,
    });
    // Intentional empty Array [] must win — only fill from pack when missing entirely.
    const docLoad = docRow.startingLoadout;
    const packLoad = packDef.startingLoadout;
    if (!Array.isArray(docLoad)) {
      if (Array.isArray(packLoad)) {
        merged.startingLoadout = packLoad.slice();
      } else {
        merged.startingLoadout = [];
      }
      if (docRow.currentSlot == null && packDef.currentSlot != null) {
        merged.currentSlot = packDef.currentSlot;
      }
    } else {
      merged.startingLoadout = docLoad;
    }
    const docSkills =
      (Array.isArray(docRow.activeSkills) && docRow.activeSkills) ||
      (Array.isArray(docRow.skills) && docRow.skills) ||
      null;
    const packSkills =
      (Array.isArray(packDef.activeSkills) && packDef.activeSkills) ||
      (Array.isArray(packDef.skills) && packDef.skills) ||
      null;
    if (packSkills && packSkills.length && (!docSkills || !docSkills.length)) {
      merged.activeSkills = packSkills.slice();
    }
    if (
      (merged.speed == null || Number(merged.speed) === 0) &&
      !(packDef.speed > 0)
    ) {
      delete merged.speed;
    } else if (
      (docRow.speed == null || Number(docRow.speed) === 0) &&
      packDef.speed > 0
    ) {
      merged.speed = packDef.speed;
    }
    return merged;
  }
  if (docRow) {
    if (!docRow.id) {
      const next = Object.assign({}, docRow);
      next.id = raw;
      return next;
    }
    return docRow;
  }
  return packDef;
}

/**
 * Bind Host seat from map doc onto match — unitId/team/sheet drive the controlled unit.
 * Call before spawnPlayer so resetPlayerStats is data-driven (not hard Player).
 */
export function bindHostSeatFromDoc(match, doc) {
  if (!match) return null;
  const row = hostSpawnRow(doc);
  match.hostSpawnRow = row || null;
  const packTeams = GAME_PACK && GAME_PACK.teams;
  if (!row) {
    match.hostUnitId = null;
    match.hostUnitSheet = null;
    match.playerTeam = teamIdByRole('player', doc, packTeams);
    return null;
  }
  const unitId = row.unitId ? String(row.unitId) : '';
  const resolved = unitId ? resolveUnitArchetype(unitId) : null;
  const sheet = resolveHostUnitSheet(doc, unitId);
  match.hostUnitSheet = sheet;
  match.hostUnitId =
    (resolved && resolved.id) ||
    (sheet && sheet.id ? String(sheet.id) : null) ||
    unitId ||
    null;
  match.playerTeam =
    row.team != null ? row.team | 0 : teamIdByRole('player', doc, packTeams);
  return row;
}

function clearFlatLandEdge(world) {
  if (!world) return;
  world.edgeAreas = [];
  world.skipEdgeAreas = true;
  world.disableEdgePlaceLock = true;
  const paths = world.paths || [];
  for (let i = 0; i < paths.length; i++) {
    if (paths[i]) paths[i].edge = false;
  }
}

/**
 * Install editor trigger areas; clear FlatLand handmade red edgeAreas.
 */
export function installEditorAreas(match, doc) {
  if (!match || !match.world) return;
  clearFlatLandEdge(match.world);

  const src = (doc && Array.isArray(doc.areas) ? doc.areas : []) || [];
  const mapped = [];
  for (let i = 0; i < src.length; i++) {
    const a = src[i];
    if (!a) continue;
    mapped.push({
      id: a.id || 'area_' + (i + 1),
      pathIndex: 0,
      x: a.x | 0,
      y: a.y | 0,
      w: Math.max(1, a.w | 0),
      h: Math.max(1, a.h | 0),
      open: a.open !== false,
      fromEditor: true,
      label: a.label || a.id || '',
    });
  }
  match.mapAreas = mapped;
  match.editorAreas = mapped.slice();
}

/**
 * Place object placeholders from the map file into real blocks.
 */
export function materializePlacedObjects(match, doc) {
  if (!match || !doc) return;
  const placed = Array.isArray(doc.placedObjects) ? doc.placedObjects : [];
  let needTerritory = false;

  for (let i = 0; i < placed.length; i++) {
    const inst = placed[i];
    if (!inst || inst.kind === 'unit') continue;
    if (isPlacedVehicle(doc, inst)) {
      spawnPlacedVehicleFromInst(match, doc, inst);
      continue;
    }
    const resolved = resolveBlockDef(inst.templateId);
    if (!resolved) {
      console.warn('[map] unknown placeable', inst.templateId);
      continue;
    }
    const { id: itemId, def: blockDef } = resolved;
    if (!blockDef.footprint) {
      console.warn('[map] no footprint', itemId);
      continue;
    }
    const fw = blockDef.footprint.w || 1;
    const fh = blockDef.footprint.h || 1;
    const { gx, gy } = worldToL3(inst.x || 0, inst.y || 0);
    if (!canPlaceFootprint(match.occupancy, gx, gy, fw, fh, null)) {
      console.warn('[map] footprint blocked', itemId, gx, gy);
      continue;
    }
    const packTeams = GAME_PACK && GAME_PACK.teams;
    const placedOv = readPlacedOverrides(inst);
    const team =
      placedOv.team != null
        ? placedOv.team
        : blockDef.team != null
          ? blockDef.team
          : playerTeamId(match, packTeams) || firstTeamId(doc, packTeams);
    // Gen/Factory → Skills already migrated on doc.items via migrateLegacyGenFactoryToSkills.
    const block = createPlacedBlock(match, itemId, gx, gy, blockDef, { team });
    if (placedOv.hpOverride != null) {
      block.hp = Math.max(1, placedOv.hpOverride | 0);
    } else if (inst.currentHp != null) {
      block.hp = Math.max(1, inst.currentHp | 0);
      if (inst.maxHp != null) block.maxHp = Math.max(block.hp, inst.maxHp | 0);
    }
    if (placedOv.faceRad != null) block.facingRad = placedOv.faceRad;
    if (placedOv.startOpen) block.startOpen = true;
    if (placedOv.initialSkin) block.skinGroupId = placedOv.initialSkin;
    registerBlock(match, block);

    if (block.isDefeatCondition) {
      match.base = block;
      match.basePlaced = true;
      ensureBaseStorage(block);
      syncBaseStorageFromGenerators(block);
      match.baseChunk = buildBaseChunk(match, block);
      applyBaseChunkPipeMask(match);
      needTerritory = true;
    } else if (block.isTurret || block.isGen) {
      needTerritory = true;
    }
  }

  if (match.basePlaced && match.base) {
    const pack = getBalancePack();
    const rules = match.mapRules || (doc && doc.rules) || null;
    match.phase = 'setup';
    match.waveCountdown =
      (rules && rules.setupPhaseDurationSec != null
        ? rules.setupPhaseDurationSec
        : pack.setupPhaseDurationSec) | 0;
    match.waveActive = false;
    match.waveIndex = 0;
    match.interactPrompt = 'Map loaded — setup';
    refreshEdgeAreas(match);
  }

  if (needTerritory) rebuildTerritories(match);
}

/**
 * Spawn unit placeholders from the map file.
 */
export function materializePlacedUnits(match, doc) {
  if (!match || !doc || !match.pools) return;
  const placed = Array.isArray(doc.placedObjects) ? doc.placedObjects : [];
  const pack = getBalancePack();
  match.editorPlacedUnits = [];

  for (let i = 0; i < placed.length; i++) {
    const inst = placed[i];
    if (!inst || inst.kind !== 'unit') continue;
    // Vehicle placed via Unit Tool Draw — still a vehicle, not a grunt.
    if (isPlacedVehicle(doc, inst)) {
      spawnPlacedVehicleFromInst(match, doc, inst);
      continue;
    }
    const placedOv = readPlacedOverrides(inst);
    match.editorPlacedUnits.push({
      templateId: inst.templateId,
      x: inst.x || 0,
      y: inst.y || 0,
      team:
        placedOv.team != null
          ? placedOv.team
          : enemyTeamId(match, GAME_PACK && GAME_PACK.teams),
      currentHp: placedOv.hpOverride != null ? placedOv.hpOverride : inst.currentHp,
      maxHp: inst.maxHp,
    });

    const resolved = resolveUnitArchetype(inst.templateId);
    const archetype = resolved ? resolved.def : getUnitArchetype('GRUNT_BASIC');
    const archId = resolved ? resolved.id : 'GRUNT_BASIC';
    const u = acquireUnit(match.pools);
    if (!u) break;

    const packTeams = GAME_PACK && GAME_PACK.teams;
    const team =
      placedOv.team != null
        ? placedOv.team
        : enemyTeamId(match, packTeams);
    // Player seat is only the human-controlled unit — map bots stay AI on any team.
    const docSheet = findDocUnitRow(doc, inst.templateId);
    const sheet = docSheet || archetype;
    const loadoutSrc =
      placedOv.startingLoadout || editorSheetLoadout(docSheet, archetype);
    const orders = readLoadoutOrders(
      loadoutSrc,
      (sheet && sheet.currentSlot) != null
        ? sheet.currentSlot
        : archetype && archetype.currentSlot
    );
    const weaponId = resolveSpawnWeaponId(orders);
    const hpLo = archetype && archetype.hpRange ? archetype.hpRange[0] : pack.enemyMaxHp;
    const hpHi = archetype && archetype.hpRange ? archetype.hpRange[1] : pack.enemyMaxHp + 4;
    const maxHp =
      inst.maxHp != null
        ? inst.maxHp | 0
        : Math.round((hpLo + hpHi) / 2);

    u.active = true;
    u.typeId = 2;
    u.team = team;
    u.role = 'enemy';
    u.collisionLayer = deriveCollisionLayer({
      team,
      role: u.role,
    });
    u.pierceCost = 1;
    u.skinGroupId = placedOv.initialSkin || skinGroupIdFromSheet(sheet);
    u.visualAction = UNIT_VISUAL_ACTIONS.idle;
    u.visualActionPrev = UNIT_VISUAL_ACTIONS.idle;
    u.visualActionT = 0;
    u.armTweenT = 0;
    u.armTweenDur = 0;
    u.archetypeId = archetype ? archetype.id : archId;
    u.isBoss = !!(archetype && archetype.isBoss);
    u.sizeScale =
      (archetype && (archetype.sizeScale || (archetype.isBoss ? 1.5 : 1))) || 1;
    u.maxHp = Math.max(1, maxHp);
    u.hp =
      placed.hpOverride != null
        ? Math.max(1, Math.min(u.maxHp, placed.hpOverride | 0))
        : inst.currentHp != null
          ? Math.max(1, Math.min(u.maxHp, inst.currentHp | 0))
          : u.maxHp;
    u.speed = pack.enemySpeed * (u.isBoss ? 0.85 : 1);
    u.radius = Math.round(pack.enemyRadius * (u.sizeScale || 1));
    u.armorType = (archetype && archetype.armorType) || pack.enemyArmorType;
    u.meleeMultiplier = (archetype && archetype.meleeMultiplier) || 1;
    u.weaponId = weaponId || null;
    if (weaponId) {
      Object.assign(u, createAmmoState(weaponId));
      u.mags = Math.max(u.mags || 0, 2);
    } else {
      u.ammoInMag = 0;
      u.mags = 0;
    }
    // Editor stores cell top-left; spawn at cell center.
    u.x = (inst.x || 0) + L3_SIZE * 0.5;
    u.y = (inst.y || 0) + L3_SIZE * 0.5;
    u.vx = 0;
    u.vy = 0;
    {
      const face = placed.faceRad != null ? placed.faceRad : 0;
      u.facingRad = face;
      u.aimRad = face;
      u.targetAimRad = face;
      u.targetFacingRad = face;
    }
    u.fireCooldown = 0;
    u.aiStage = 'approach';
    u.groupId = -1;
    u.pivotIndex = 0;
    u.attackBlockId = -1;
    u.fromEditorMap = true;
    ensureBlackboardStub(u);
    ensureUnitMorale(u);
    if (archetype) {
      seedMoraleFromArchetype(u, archetype);
      seedShieldFromArchetype(u, archetype);
    }
    applyLoadoutWear(u, orders);
    u.activeHotbar = orders.currentSlot || 0;
    const effective = resolveEffectiveArchetype(u, u.archetypeId);
    if (effective) applyEffectiveArchetypeToUnit(u, effective, { syncWeapon: false });
    ensureUnitSkills(u);
    ensureMeleeSwing(u);
    registerSenseUnit(match, u);
    // Wave-clear: bots not on the Host seat team.
    const playerTeam = playerTeamId(match, GAME_PACK && GAME_PACK.teams);
    if (team !== playerTeam) {
      match.enemiesAlive = (match.enemiesAlive || 0) + 1;
    }
  }
}

/**
 * One-shot: legacy isGen/generatorList / isFactory → Skill entries + skills[].
 * Keeps flags for UI compat; runtime prefers skill Generate/Produce ticks.
 */
function migrateLegacyGenFactoryToSkills(doc) {
  if (!doc || !doc.items) return;
  if (!doc.skills || typeof doc.skills !== 'object') doc.skills = {};
  const keys = Object.keys(doc.items);
  for (let i = 0; i < keys.length; i++) {
    const rec = doc.items[keys[i]];
    if (!rec || rec.pending) continue;
    if (!Array.isArray(rec.skills)) {
      rec.skills = rec.skillId ? [rec.skillId] : [];
    }
    if (rec.isGen || (Array.isArray(rec.generatorList) && rec.generatorList.length)) {
      const sid = 'GEN_' + (rec.id || keys[i]);
      if (!doc.skills[sid]) {
        const first =
          Array.isArray(rec.generatorList) && rec.generatorList[0]
            ? rec.generatorList[0]
            : rec.genRate || {};
        doc.skills[sid] = {
          id: sid,
          label: (rec.label || rec.id || 'Gen') + ' Generate',
          effectType: 'Generate',
          activationMode: 'Passive',
          defaultEnabled: true,
          effect: {
            type: 'GENERATE_RESOURCE',
            rows: [
              {
                itemId: first.itemId || '',
                amount: first.amount != null ? first.amount : 1,
                intervalSec: first.intervalSec != null ? first.intervalSec : 30,
              },
            ],
            // Legacy mirrors of row 0 for older readers.
            itemId: first.itemId || '',
            amount: first.amount != null ? first.amount : 1,
            intervalSec: first.intervalSec != null ? first.intervalSec : 30,
          },
          cooldownSec: first.intervalSec != null ? first.intervalSec : 30,
          power: first.amount != null ? first.amount : 1,
        };
      }
      if (rec.skills.indexOf(sid) < 0) rec.skills.push(sid);
    }
    if (rec.isFactory) {
      const sid = 'PROD_' + (rec.id || keys[i]);
      if (!doc.skills[sid]) {
        doc.skills[sid] = {
          id: sid,
          label: (rec.label || rec.id || 'Factory') + ' Produce',
          effectType: 'Produce',
          activationMode: 'Passive',
          defaultEnabled: true,
          effect: {
            type: 'PRODUCE_UNIT',
            unitId: '',
            amount: 1,
            intervalSec: 45,
          },
          cooldownSec: 45,
          power: 1,
        };
      }
      if (rec.skills.indexOf(sid) < 0) rec.skills.push(sid);
      // Upgrade machine skill: converts the pack's known inputs at as-is speed
      // (speedPct 0); the input→output pulse itself lives in rules.upgrades /
      // pack weapon_upgrades — this skill only says what THIS machine can do.
      const upgSid = 'UPGD_' + (rec.id || keys[i]);
      if (!doc.skills[upgSid]) {
        const packRows = Object.keys(WEAPON_UPGRADES || {}).map((inputId) => ({
          itemId: inputId,
          outputId: WEAPON_UPGRADES[inputId].resultWeaponId || '',
          timeSec: Number(WEAPON_UPGRADES[inputId].upgradeTimeSec) || 15,
          speedPct: 0,
        }));
        doc.skills[upgSid] = {
          id: upgSid,
          label: (rec.label || rec.id || 'Factory') + ' Upgrade',
          effectType: 'Upgrade',
          activationMode: 'Passive',
          defaultEnabled: true,
          effect: { type: 'UPGRADE_ITEM', rows: packRows },
          cooldownSec: 0,
          power: 0,
        };
      }
      if (rec.skills.indexOf(upgSid) < 0) rec.skills.push(upgSid);
    }
  }
}

/**
 * Apply editor map doc onto a loaded match (areas + placeholds).
 */
export function applyEditorMapDoc(match, doc) {
  if (!match || !doc) return match;

  // Runtime fallback: complete schema + bake tactical if editor skipped packaging.
  let ready = doc;
  try {
    ready = sanitizeMapDoc(doc);
    if (needsTacticalBake(ready)) bakeTacticalData(ready, { force: false });
    const units = ready.units || {};
    const unitIds = Object.keys(units);
    for (let i = 0; i < unitIds.length; i++) {
      ensureUnitAiFields(units[unitIds[i]]);
    }
  } catch (_) {
    ready = doc;
  }

  match.editorMapDoc = ready;
  match.editorSpawns = Array.isArray(ready.spawns) ? ready.spawns.slice() : [];
  match.editorPlayerSpawns = Array.isArray(ready.playerSpawns)
    ? ready.playerSpawns.slice()
    : [];
  match.editorNavGraph = ready.navGraph || null;
  match.editorTacticalWaypoints = ready.tacticalWaypoints || [];
  if (ready.rules && typeof ready.rules === 'object') {
    match.mapRules = Object.assign({}, match.mapRules || {}, ready.rules);
  }

  // Per-map Day/Night time (Editor Rules → doc.rules.day): merge the four
  // core time fields over pack day.json; unset fields keep pack values.
  {
    const dayOver =
      ready.rules && ready.rules.day && typeof ready.rules.day === 'object'
        ? ready.rules.day
        : null;
    let packDay = null;
    try {
      packDay = getDayConfig();
    } catch (e) {
      packDay = null;
    }
    if (packDay || dayOver) {
      match.dayConfig = Object.assign({}, packDay || {}, dayOver || {});
    }
  }

  // Host loadout Helmet/Vest/Shield live on doc.items — pack registry alone misses them.
  if (ready.items && typeof ready.items === 'object') {
    migrateLegacyGenFactoryToSkills(ready);
    installPlayItemOverlay(ready.items);
  } else {
    clearPlayItemOverlay();
  }
  // Editor Weapons tab craft toggles (editorCraft) ride on doc.weapons.
  if (ready.weapons && typeof ready.weapons === 'object') {
    installPlayWeaponOverlay(ready.weapons);
  }
  // Editor Unit tab craft toggles (editorCraft) ride on doc.units.
  if (ready.units && typeof ready.units === 'object') {
    installPlayUnitOverlay(ready.units);
  }

  installSenseTeams(match, ready.teams);
  bindHostSeatFromDoc(match, ready);
  installEditorAreas(match, ready);
  materializePlacedObjects(match, ready);
  materializePlacedUnits(match, ready);
  seatStartUnitDriven(match, ready);
  rebuildSenseIndexFromMatch(match);

  return match;
}

/**
 * Vehicles with startUnitDriven: spawn that unit template and seat as Driven.
 */
function seatStartUnitDriven(match, doc) {
  const list = match && match.vehicles;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const vehicle = list[i];
    if (!vehicle || !vehicle.active || !vehicle._startUnitDriven) continue;
    if (vehicle.driverUnitId != null) continue;
    const unitId = vehicle._startUnitDriven;
    const team =
      vehicle._startDriverTeam != null
        ? vehicle._startDriverTeam
        : enemyTeamId(match, GAME_PACK && GAME_PACK.teams);
    const unit = spawnEditorUnitAt(match, doc, {
      templateId: unitId,
      x: vehicle.x,
      y: vehicle.y,
      team,
    });
    delete vehicle._startUnitDriven;
    delete vehicle._startDriverTeam;
    if (unit) seatUnitInVehicle(match, unit, vehicle);
  }
}

/** Minimal unit spawn for vehicle start driver (AI role). */
function spawnEditorUnitAt(match, doc, opts) {
  if (!match || !match.pools || !opts || !opts.templateId) return null;
  const resolved = resolveUnitArchetype(opts.templateId);
  const archetype = resolved ? resolved.def : getUnitArchetype('GRUNT_BASIC');
  const archId = resolved ? resolved.id : 'GRUNT_BASIC';
  const u = acquireUnit(match.pools);
  if (!u) return null;
  const pack = getBalancePack();
  const packTeams = GAME_PACK && GAME_PACK.teams;
  const team = opts.team != null ? opts.team | 0 : enemyTeamId(match, packTeams);
  const docSheet = findDocUnitRow(doc, opts.templateId);
  const sheet = docSheet || archetype;
  const orders = readLoadoutOrders(
    editorSheetLoadout(docSheet, archetype),
    (sheet && sheet.currentSlot) != null
      ? sheet.currentSlot
      : archetype && archetype.currentSlot
  );
  const weaponId = resolveSpawnWeaponId(orders);
  const hpLo = archetype && archetype.hpRange ? archetype.hpRange[0] : pack.enemyMaxHp;
  const hpHi = archetype && archetype.hpRange ? archetype.hpRange[1] : pack.enemyMaxHp + 4;
  const maxHp = Math.round((hpLo + hpHi) / 2);

  u.active = true;
  u.typeId = 2;
  u.team = team;
  u.role = 'enemy';
  u.collisionLayer = deriveCollisionLayer({ team, role: u.role });
  u.pierceCost = 1;
  u.skinGroupId = skinGroupIdFromSheet(sheet);
  u.visualAction = UNIT_VISUAL_ACTIONS.idle;
  u.visualActionPrev = UNIT_VISUAL_ACTIONS.idle;
  u.archetypeId = archetype ? archetype.id : archId;
  u.isBoss = !!(archetype && archetype.isBoss);
  u.sizeScale =
    (archetype && (archetype.sizeScale || (archetype.isBoss ? 1.5 : 1))) || 1;
  u.maxHp = Math.max(1, maxHp);
  u.hp = u.maxHp;
  u.speed = pack.enemySpeed * (u.isBoss ? 0.85 : 1);
  u.radius = Math.round(pack.enemyRadius * (u.sizeScale || 1));
  u.x = opts.x || 0;
  u.y = opts.y || 0;
  u.facingRad = 0;
  u.aimRad = 0;
  u.weaponId = weaponId || null;
  if (weaponId) Object.assign(u, createAmmoState(weaponId));
  else {
    u.ammoInMag = 0;
    u.mags = 0;
  }
  u.fromEditorMap = true;
  ensureUnitMorale(u);
  seedMoraleFromArchetype(u, archetype);
  ensureBlackboardStub(u);
  ensureUnitSkills(u);
  ensureMeleeSwing(u);
  seedShieldFromArchetype(u, archetype);
  applyLoadoutWear(u, orders);
  u.activeHotbar = orders.currentSlot || 0;
  const effective = resolveEffectiveArchetype(u, u.archetypeId);
  if (effective) applyEffectiveArchetypeToUnit(u, effective, { syncWeapon: false });
  registerSenseUnit(match, u);
  return u;
}

/**
 * Place / refresh the controlled unit from Host seat (unitId + team + sheet).
 * Not locked to archetype id "Player" — role player means human seat only.
 */
export function applyEditorPlayerSpawn(match, doc) {
  if (!match || !doc) return;
  const row = bindHostSeatFromDoc(match, doc) || hostSpawnRow(doc);
  if (!row) return;
  const point = spawnPointFromDoc(doc, row);
  const u =
    match.playerUnitId >= 0 && match.pools
      ? match.pools.units[match.playerUnitId]
      : null;
  if (!u || !u.active) return;

  // Re-bind body from Host sheet (stats/skin/loadout already on match).
  unregisterSenseUnit(match, u);
  resetPlayerStats(u, getBalancePack(), match);
  u.x = point.x;
  u.y = point.y;
  if (match.world) {
    const pad = L3_SIZE;
    u.x = Math.max(pad, Math.min(match.world.worldW - pad, u.x));
    u.y = Math.max(pad, Math.min(match.world.worldH - pad, u.y));
  }
  registerSenseUnit(match, u);
  match.cameraSnapPending = true;
}

/**
 * Apply resolved play map (editor doc and/or room catalog JSON).
 */
export function applyResolvedPlayMap(match, resolved) {
  if (!match || !resolved) return match;

  match.playMap = resolved;
  match.mapSource = resolved.source;
  match.mapFile = resolved.mapFile || '';
  match.roomMeta = resolved.roomMeta || null;
  match.mapRules = resolved.rules || null;
  match.mapBase = resolved.base || null;
  match.mapResources = resolved.resources || null;

  if (resolved.gameMode) match.gameMode = resolved.gameMode;

  const doc = resolved.mapDoc;
  if (doc) {
    applyEditorMapDoc(match, doc);
    match.fromEditorTestPlay = resolved.source === 'editor';
  } else if (resolved.roomMap && resolved.roomMap.placedObjects) {
    applyEditorMapDoc(match, resolved.roomMap);
  } else if (resolved.source === 'editor') {
    installEditorAreas(match, { areas: [] });
  }

  return match;
}
