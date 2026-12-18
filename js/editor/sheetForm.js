/**
 * One settings panel per kind. The id field is the real string the game uses.
 */

import {
  artIdsForCategory,
  listDiscoveredGroups,
  modelIdFromVehicleArt,
} from '../assets/closedCatalog.js';
import { WEAPON_BTN_ART, weaponArtSpec } from '../view/cosmetics.js';
import { appendDivider, appendSectionTitle, formatCatalogId, renderRecord, toReadableLabel } from './recordForm.js';
import {
  BLOCK_SIZE,
  createDefaultSkillRecord,
  ensureSkillRecord,
  syncRulesUpgrades,
} from './defaultMapFactory.js';
import { GAME_PACK } from '../defs/gamePack.js';
import { appendWeaponMountSection } from './weaponMountForm.js';
import { FIRE_SYNC, normalizeWeaponMounts } from './weaponMounts.js';
import { countTurretPivots } from './unitArt.js';

function humanizeArtLabel(raw) {
  const s = String(raw || '')
    .replace(/^(Weapon_|Block_|Asset_|Item_|Icon_)/i, '')
    .replace(/_/g, ' ')
    .trim();
  return s;
}

function defaultRecordLabel(record, category) {
  const fromArt = humanizeArtLabel(record && record.artId);
  if (fromArt) return fromArt;
  if (category && record && record.id) return category + ' ' + record.id;
  return (record && record.id) || category || '';
}

const HOLD_STYLES = ['hold_Gun', 'hold_Gun_2'];

export const WEAPON_TYPES = [
  { value: 'Normal', label: 'Normal' },
  { value: 'Shotgun', label: 'Shotgun' },
  { value: 'Burst', label: 'Burst' },
  { value: 'Lazer', label: 'Lazer' },
  { value: 'Melee', label: 'Melee (Tool)' },
];

export const BLOCK_TAB_KINDS = ['Block', 'Door', 'Generator', 'Factory', 'Base'];
/** Item tab kinds — no Armor Slot picker; Kind alone sets wear channel. */
export const ARMOR_TAB_KINDS = ['Vest', 'Helmet', 'Shield', 'Shield Energy'];

export function isBlockTabKind(name) {
  return BLOCK_TAB_KINDS.indexOf(name) >= 0;
}

export function isArmorTabKind(name) {
  return ARMOR_TAB_KINDS.indexOf(name) >= 0 || name === 'Armor';
}

export function weaponArtGroups() {
  const names = Object.keys(WEAPON_BTN_ART);
  const groups = [];
  const seen = {};
  for (let i = 0; i < names.length; i++) {
    const group = WEAPON_BTN_ART[names[i]] && WEAPON_BTN_ART[names[i]].group;
    if (!group || seen[group]) continue;
    seen[group] = true;
    groups.push(group);
  }
  return groups;
}

export function shownWeaponModel(record) {
  if (record && typeof record.artId === 'string' && record.artId.trim()) {
    return record.artId.trim();
  }
  if (record && typeof record.model === 'string' && record.model.trim()) {
    return record.model.trim();
  }
  // No silent cosmetics / Colt invent — empty until user picks artId.
  return null;
}

/** Mirror artId ↔ model only; never invent art/icon from cosmetics hardcodes. */
export function ensureWeaponArtId(record) {
  if (!record) return;
  if (typeof record.artId === 'string' && record.artId.trim()) {
    record.model = record.artId.trim();
  } else if (typeof record.model === 'string' && record.model.trim()) {
    record.artId = record.model.trim();
    record.model = record.artId;
  }
}

export function isTurretWeaponRecord(record) {
  const art = shownWeaponModel(record) || '';
  if (!art) return false;
  // Family pattern, not a fixed list: any Weapon_* turret/turrent art, or any
  // art that has a discovered <art>_Frame_shot companion group.
  if (/^Weapon_.*(?:turret|turrent)/i.test(art)) return true;
  const discovered = listDiscoveredGroups('Weapon_Catalog.svg');
  return discovered.indexOf(art + '_Frame_shot') >= 0;
}

export function shownWeaponHold(record) {
  if (record && (record.holdStyle === 'hold_Gun' || record.holdStyle === 'hold_Gun_2')) return record.holdStyle;
  const spec = weaponArtSpec(record && record.id);
  if (spec && spec.pose === 'heavy') return 'hold_Gun_2';
  return 'hold_Gun';
}

export function weaponPreviewSpec(record) {
  return {
    group: shownWeaponModel(record),
    hold: shownWeaponHold(record),
  };
}

const WEAPON_IDENTITY = [
  'id',
  'label',
  'color',
  'bulletColor',
  'artId',
  'iconId',
  'bulletArtId',
];
const WEAPON_IDENTITY_TURRET = WEAPON_IDENTITY.concat(['shotFrameArtId']);
const WEAPON_BALLISTICS = [
  'baseDamage', 'cooldownSec', 'spreadDeg', 'maxDistancePath', 'aiFireRangePath',
  'muzzleLeadSec', 'projectileRadius',
];
const WEAPON_AMMO = [
  'magCapacity', 'maxMags', 'reloadSec', 'infiniteAmmo', 'ammoTypeId',
  'damageType', 'targetFaction',
];
const WEAPON_COMMON = WEAPON_IDENTITY.concat(WEAPON_BALLISTICS, WEAPON_AMMO);

const WEAPON_EXTRA = {
  Normal: ['bulletSpeedPxSec', 'pierceUnits'],
  Shotgun: ['pelletCount', 'bulletSpeedPxSec'],
  Burst: ['burstCount', 'burstIntervalSec', 'bulletSpeedPxSec'],
  Lazer: ['beamDurationSec'],
};

const PLACE_FLAGS = [
  'isDefeatCondition', 'isTurret', 'isHeal', 'isGen', 'isFactory', 'isDoor', 'isWire', 'isHarvest',
];

const PLACEABLE_CORE = [
  'id', 'label', 'color', 'artId', 'iconId', 'typeId', 'maxStack', 'maxHp', 'armorType',
  'priorityScore', 'priorityEnum', 'skills', 'pierceCost', 'footprint',
];

const TURRET_RECORD = PLACEABLE_CORE.concat([
  'weaponId', 'detectRadius', 'infiniteAmmo', 'fireSyncMode',
]);

const WEAR_CORE = ['id', 'label', 'color', 'maxStack', 'artId', 'iconId', 'markerColor'];
const VEST_HELMET_FIELDS = WEAR_CORE.concat(['damageReduction', 'armorType']);
const SHIELD_FIELDS = WEAR_CORE.concat([
  'shieldMaxHp', 'shieldRadius', 'shieldOffset', 'shieldPierceCost',
  'shieldAbsorbRatio', 'shieldRegenPerSec',
]);

const ITEM_FIELDS = {
  Block: PLACEABLE_CORE.concat([
    'walkSolid', 'projectileSolid', 'allowProjectilePass',
  ]),
  Door: PLACEABLE_CORE.concat(['canToggle']),
  Turret: TURRET_RECORD.slice(),
  Generator: PLACEABLE_CORE.concat(['generatorList']),
  Factory: PLACEABLE_CORE.slice(),
  Base: PLACEABLE_CORE.concat([
    'weaponId', 'detectRadius', 'infiniteAmmo', 'fireSyncMode', 'generatorList',
  ]),
  Weapon: ['id', 'label', 'color', 'weaponId', 'iconId', 'maxStack'],
  Resource: ['id', 'label', 'color', 'artId', 'iconId', 'maxStack'],
  Tool: ['id', 'label', 'color', 'artId', 'iconId', 'toolTier', 'maxStack', 'harvestDamage', 'structureDamage', 'repairAmount', 'meleeRole', 'activeDurationSec', 'cooldownSec'],
  Vest: VEST_HELMET_FIELDS.slice(),
  Helmet: VEST_HELMET_FIELDS.slice(),
  Shield: SHIELD_FIELDS.slice(),
  'Shield Energy': SHIELD_FIELDS.slice(),
  /** Authoring surface: art only — tier/slots stay in data, not nested form fields. */
  Backpack: ['artId', 'iconId'],
  /** Vehicle mirrors unit armor contract: maxHp + armorType + resistPercent (panel). */
  Vehicle: [
    'id', 'label', 'color', 'artId', 'iconId', 'maxHp', 'armorType', 'speed', 'speedBase',
    'speedMax', 'accel', 'brake', 'turnRateRadPerSec', 'weaponId', 'skills',
    'detectRadius', 'infiniteAmmo', 'fireSyncMode', 'priorityScore', 'priorityEnum',
    'mobilityHpRatio', 'mobilityRepairChance', 'brokenClearSec',
    'ramSpeedMin', 'ramDamage', 'driverProtection', 'startUnitDriven',
  ],
};

export const GENERATOR_OUTPUT_CAP = 3;

/** Schema defaults for placeable drafts — replace scattered magic numbers (C3). */
export const ITEM_SCHEMA_DEFAULTS = Object.freeze({
  maxHp: 100,
  maxHpVehicle: 400,
  detectRadius: 256,
  detectRadiusVehicle: 420,
  priorityScore: 5,
  priorityEnum: 'NONE',
});

const EFFECT = {
  MELEE_SWING: { damage: 18, hitUnits: true, hitBlocks: true, vfxSize: 54, color: '#e8dcc0' },
  TAUNT_PULSE: { radius: 288, durationSec: 5 },
  SPEED_BOOST: { speedMult: 1.35 },
  SHIELD_OVERCHARGE: { shieldBonus: 60 },
  HEAL_SELF: { amount: 5 },
  GENERATE_RESOURCE: { itemId: '', amount: 1, intervalSec: 30, rows: [{ itemId: '', amount: 1, intervalSec: 30 }] },
  PRODUCE_UNIT: { unitId: '', amount: 1, intervalSec: 45, cost: [] },
  UPGRADE_ITEM: { rows: [] },
};

const SKILL_HEAD = ['id', 'label', 'artId', 'castTimeSec', 'activeDurationSec', 'cooldownSec'];
const SKILL_TARGET_TYPES = ['Self', 'Ally', 'Enemy', 'Point / Area'];
// Effect Type is locked at creation (Draft Effect → effect.type); the
// settings form only displays it derived, never edits it.

function categorySelect(label, items, value, onChange) {
  const select = document.createElement('select');
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const option = document.createElement('option');
    if (item && typeof item === 'object') {
      option.value = item.value;
      option.textContent = item.label;
    } else {
      option.value = item;
      option.textContent = item;
    }
    select.appendChild(option);
  }
  select.value = value != null ? value : '';
  select.addEventListener('change', () => onChange(select.value));
  const wrap = document.createElement('label');
  wrap.className = 'is-short';
  const title = document.createElement('span');
  title.className = 'editor-field-label';
  title.textContent = label;
  wrap.appendChild(title);
  wrap.appendChild(select);
  return wrap;
}

function ensure(record, keys, defaults) {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (record[key] == null && defaults[key] != null) record[key] = defaults[key];
  }
}

export function weaponCategory(record) {
  if (record.projectileMode === 'CONTINUOUS_BEAM' || (record.beamDurationSec || 0) > 0) return 'Lazer';
  if ((record.pelletCount || 1) > 1) return 'Shotgun';
  if ((record.burstCount || 1) > 1) return 'Burst';
  return 'Normal';
}

function reloadTypeForCategory(category) {
  return category === 'Shotgun' ? 'INDIVIDUAL_SHELL' : 'MAGAZINE';
}

function applyWeapon(record, category) {
  record.projectileMode = category === 'Lazer' ? 'CONTINUOUS_BEAM' : 'PROJECTILE_RAYCAST';
  if (category === 'Shotgun') record.pelletCount = Math.max(2, record.pelletCount || 2);
  else record.pelletCount = 1;
  if (category === 'Burst') record.burstCount = Math.max(2, record.burstCount || 2);
  else record.burstCount = 1;
  if (category === 'Lazer') record.beamDurationSec = record.beamDurationSec > 0 ? record.beamDurationSec : 1;
  else record.beamDurationSec = 0;
  record.reloadType = reloadTypeForCategory(category);
  ensure(record, WEAPON_COMMON.concat(WEAPON_EXTRA[category] || WEAPON_EXTRA.Normal), {
    label: '',
    color: '#6b9fbf',
    baseDamage: 10,
    cooldownSec: 0.5,
    spreadDeg: 5,
    magCapacity: 10,
    maxMags: 3,
    maxDistancePath: 1,
    reloadSec: 1.4,
    infiniteAmmo: category === 'Lazer',
    ammoTypeId: null,
    targetFaction: 'ENEMY',
    damageType: category === 'Lazer' ? 'Lazer' : 'Bullet',
    reloadType: reloadTypeForCategory(category),
    muzzleLeadSec: 0.02,
    projectileRadius: 9,
    aiFireRangePath: 0.75,
    bulletSpeedPxSec: 1600,
    pierceUnits: 0,
    pelletCount: category === 'Shotgun' ? 5 : 1,
    burstCount: category === 'Burst' ? 3 : 1,
    burstIntervalSec: 0.06,
    beamDurationSec: category === 'Lazer' ? 1 : 0,
    artId: '',
    iconId: '',
    bulletArtId: '',
    bulletColor: '#ffe08a',
    shotFrameArtId: '',
    previewHost: 'unit',
  });
  if (typeof record.bulletColor !== 'string' || !record.bulletColor) {
    record.bulletColor = '#ffe08a';
  }
  ensureWeaponArtId(record);
  if (!record.label || record.label === record.id) {
    record.label = defaultRecordLabel(record, category);
  }
  if (!isTurretWeaponRecord(record)) delete record.shotFrameArtId;
}

export function itemHeadings() {
  return Object.keys(ITEM_FIELDS);
}

export function skillEffectNames() {
  return Object.keys(EFFECT);
}

const LOCKED_BACKPACK_IDS = {
  Backpack_T1: true,
  Backpack_T2: true,
  Backpack_T3: true,
  BACKPACK_T1: true,
  BACKPACK_T2: true,
  BACKPACK_T3: true,
};

export function isLockedBackpack(record) {
  return !!(record && !record.pending && LOCKED_BACKPACK_IDS[record.id]);
}

function isEnergyShieldRecord(record) {
  if (!record) return false;
  if (record.shieldVariant === 'ENERGY' || record.itemKind === 'Shield Energy') return true;
  const art = String(record.artId || '');
  const id = String(record.id || '');
  return /Enegy|Energy/i.test(art) || /ENERGY/i.test(id);
}

/** Display / rail category for an item record. */
export function itemCategory(record) {
  if (record.kind === 'WEAPON') return 'Weapon';
  if (
    record.kind === 'RESOURCE' ||
    record.kind === 'AMMO' ||
    record.typeId === 'AMMO' ||
    record.typeId === 'RESOURCE'
  ) {
    return 'Resource';
  }
  if (record.kind === 'TOOL') return 'Tool';
  if (record.kind === 'BACKPACK') return 'Backpack';
  if (record.kind === 'VEHICLE' || record.isVehicle) return 'Vehicle';
  if (record.kind === 'ARMOR') {
    if (record.itemKind === 'Helmet' || record.armorSlot === 'TOP') return 'Helmet';
    return 'Vest';
  }
  if (record.kind === 'SHIELD') {
    return isEnergyShieldRecord(record) ? 'Shield Energy' : 'Shield';
  }
  if (record.isDefeatCondition) return 'Base';
  if (record.isTurret) return 'Turret';
  if (record.isGen) return 'Generator';
  if (record.isFactory) return 'Factory';
  if (record.isDoor) return 'Door';
  return 'Block';
}

function storedItemKeys(category) {
  if (category === 'Ammo') return ITEM_FIELDS.Resource;
  if (category === 'Turret') return TURRET_RECORD;
  if (category === 'Armor') return ITEM_FIELDS.Vest;
  return ITEM_FIELDS[category];
}

/** Apply Kind → runtime kind + hidden armorSlot / shieldVariant. */
function applyWearKind(record, category) {
  record.itemKind = category;
  if (category === 'Vest') {
    record.kind = 'ARMOR';
    record.armorSlot = 'VEST';
    delete record.shieldVariant;
  } else if (category === 'Helmet') {
    record.kind = 'ARMOR';
    record.armorSlot = 'TOP';
    delete record.shieldVariant;
  } else if (category === 'Shield') {
    record.kind = 'SHIELD';
    record.shieldVariant = 'BASIC';
    delete record.armorSlot;
  } else if (category === 'Shield Energy') {
    record.kind = 'SHIELD';
    record.shieldVariant = 'ENERGY';
    delete record.armorSlot;
  }
}

function applyItem(record, category) {
  if (category === 'Wire' || category === 'Heal') category = 'Block';
  if (category === 'Armor') category = 'Vest';
  const fields = storedItemKeys(category);
  const wear = isArmorTabKind(category);
  const placeable =
    !!fields &&
    category !== 'Ammo' &&
    category !== 'Weapon' &&
    category !== 'Resource' &&
    category !== 'Tool' &&
    !wear &&
    category !== 'Backpack' &&
    category !== 'Vehicle';
  if (category === 'Ammo') record.kind = 'RESOURCE';
  else if (category === 'Vehicle') {
    record.kind = 'VEHICLE';
    record.isVehicle = true;
  } else if (wear) {
    applyWearKind(record, category);
  } else if (placeable) {
    record.kind = 'PLACEABLE';
    for (let i = 0; i < PLACE_FLAGS.length; i++) record[PLACE_FLAGS[i]] = false;
    if (category === 'Base') record.isDefeatCondition = true;
    if (category === 'Turret') record.isTurret = true;
    if (category === 'Generator') record.isGen = true;
    if (category === 'Factory') record.isFactory = true;
    if (category === 'Door') record.isDoor = true;
  } else if (category !== 'Ammo') {
    record.kind = category.toUpperCase();
  }
  ensure(record, fields || ITEM_FIELDS.Block, {
    label: '',
    color: '#8a8a8a',
    typeId: category === 'Ammo' ? 'RESOURCE' : category.toUpperCase(),
    maxStack: category === 'Resource' || category === 'Ammo' ? 64 : 1,
    maxHp:
      category === 'Vehicle'
        ? ITEM_SCHEMA_DEFAULTS.maxHpVehicle
        : ITEM_SCHEMA_DEFAULTS.maxHp,
    armorType: 'DEFAULT',
    skills: [],
    pierceCost: 1,
    walkSolid: true,
    projectileSolid: true,
    allowProjectilePass: false,
    canToggle: category === 'Door',
    blocksProjectiles: true,
    weaponId: '',
    weaponMounts: [],
    fireSyncMode: 'simultaneous',
    detectRadius:
      category === 'Vehicle'
        ? ITEM_SCHEMA_DEFAULTS.detectRadiusVehicle
        : ITEM_SCHEMA_DEFAULTS.detectRadius,
    infiniteAmmo: false,
    priorityScore: ITEM_SCHEMA_DEFAULTS.priorityScore,
    healFriendly: true,
    healRadius: 160,
    healPerSec: 8,
    areaMode: 'CONTINUOUS_TICK',
    triggerRadius: 160,
    effectRadius: 160,
    tickIntervalSec: 0.5,
    tickValue: 8,
    footprint: { w: 1, h: 1 },
    genRate: { itemId: '', amount: 1, intervalSec: 30 },
    generatorList: [],
    toolTier: 'TIER0',
    harvestDamage: 0,
    structureDamage: 0,
    repairAmount: 0,
    meleeRole: 'HARVEST_AXE',
    activeDurationSec: 0.1,
    cooldownSec: 0.2,
    damageReduction: category === 'Helmet' ? 0.1 : 0.2,
    markerColor: '#7a9ab0',
    // Empty until user picks — no Vehicle_ArmorCar / first-catalog invent.
    artId: '',
    iconId: '',
    speed: 220,
    turnRateRadPerSec: 2.4,
    mobilityHpRatio: 0.45,
    mobilityRepairChance: 0.55,
    brokenClearSec: 60,
    driverProtection: {
      allowPierce: true,
      absorbRatio: 0,
      explosionFactor: 1,
    },
    startUnitDriven: '',
    resistPercent: { DEFAULT: 0, BULLET: 0, EXPLOSION: 0, LAZER: 0 },
    shieldMaxHp: category === 'Shield Energy' ? 120 : 100,
    shieldRadius: 35,
    shieldOffset: 42,
    shieldPierceCost: 1,
    shieldAbsorbRatio: 1,
    shieldRegenPerSec: category === 'Shield Energy' ? 4 : 0,
    backpackTier: 1,
    backpackBonusSlots: 2,
  });
  if (category === 'Vehicle') {
    syncVehicleModelFromArt(record);
    // Mount length finalized in draft Apply once pack is available; keep array ready.
    if (!Array.isArray(record.weaponMounts)) record.weaponMounts = [];
  }
  if (!record.label || record.label === record.id) {
    record.label = defaultRecordLabel(record, category);
  }
}

function applyEffect(record, type) {
  const prev = record.effect || {};
  const spec = EFFECT[type] || EFFECT.MELEE_SWING;
  const next = { type: type };
  const keys = Object.keys(spec);
  for (let i = 0; i < keys.length; i++) {
    next[keys[i]] = prev[keys[i]] != null ? prev[keys[i]] : spec[keys[i]];
  }
  record.effect = next;
}

export function blankFor(key, category) {
  if (key === 'weaponId') return { id: '', pending: true, pendingCategory: category || 'Normal' };
  if (key === 'itemId') return { id: '', pending: true, pendingCategory: category || 'Block' };
  if (key === 'skillId') {
    const row = createDefaultSkillRecord('', category || 'Damage');
    row.pending = true;
    row.pendingCategory = category || 'MELEE_SWING';
    row.kind = 'skill';
    return row;
  }
  return { id: '', pending: true, pendingCategory: category || 'MELEE_SWING', kind: 'skill' };
}

function kindNote(parent, text) {
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent = toReadableLabel(text) || text;
  parent.appendChild(note);
}

function deleteButton(ctx, id) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'is-delete-record';
  button.textContent = 'Delete';
  button.addEventListener('click', async () => {
    const yes = ctx.confirm
      ? await ctx.confirm('Delete ' + id + '? This id and its side tab will be removed.', {
          title: 'Delete',
          variant: 'danger',
          okLabel: 'Delete',
          cancelLabel: 'Cancel',
        })
      : false;
    if (!yes) return;
    if (ctx.remove) ctx.remove(id);
  });
  return button;
}

function duplicateButton(ctx, record, selectedKey) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'is-duplicate-record';
  button.textContent = 'Duplicate';
  button.title = 'Duplicate this record with a new id';
  button.addEventListener('click', () => {
    if (!ctx || !record || !ctx.duplicateRecord) return;
    ctx.duplicateRecord(record, selectedKey);
  });
  return button;
}

function recordActionRow(ctx, record, selectedKey) {
  const row = document.createElement('div');
  row.className = 'editor-btn-row editor-settings-actions is-full-row';
  row.appendChild(duplicateButton(ctx, record, selectedKey));
  row.appendChild(deleteButton(ctx, record && record.id));
  return row;
}

/** Kind badge + Duplicate/Delete at the top of Settings (A13). */
export function prependSettingsHeader(body, kindLabel, ctx, record, selectedKey) {
  const head = document.createElement('div');
  head.className = 'editor-settings-head is-full-row';
  const kind = document.createElement('span');
  kind.className = 'editor-settings-kind';
  kind.textContent = kindLabel || 'Record';
  head.appendChild(kind);
  if (record && record.id) {
    const id = document.createElement('span');
    id.className = 'editor-settings-id';
    id.textContent = record.id;
    head.appendChild(id);
  }
  const actions = document.createElement('div');
  actions.className = 'editor-settings-actions';
  actions.appendChild(duplicateButton(ctx, record, selectedKey));
  actions.appendChild(deleteButton(ctx, record && record.id));
  head.appendChild(actions);
  body.appendChild(head);
}

export function finishDraft(key, record) {
  const category = record.pendingCategory;
  if (key === 'weaponId') {
    if (category === 'Melee') {
      record.kind = 'TOOL';
      applyItem(record, 'Tool');
    } else applyWeapon(record, category || 'Normal');
  } else if (key === 'itemId') applyItem(record, category || 'Block');
  else {
    applyEffect(record, category || 'MELEE_SWING');
    ensureSkillRecord(record);
    record.kind = 'skill';
  }
  delete record.pending;
  delete record.pendingCategory;
  // Auto-name flag is draft-only; never persist it into the saved record.
  delete record._autoNamed;
}

/** Id prefix from the Kind chosen in Draft (Generator records are Gen_*). */
function draftKindPrefix(category) {
  let kind = String(category || 'Block');
  if (kind === 'Wire' || kind === 'Heal') kind = 'Block';
  if (kind === 'Armor') kind = 'Vest';
  if (kind === 'Generator') return 'Gen';
  if (kind === 'Vest') return 'Armor';
  if (kind === 'Shield Energy') return 'Shield';
  return kind.replace(/\s+/g, '_');
}

/** Id prefix from the Effect chosen in Draft (skills named by their effect). */
function draftSkillPrefix(effectKey) {
  const key = String(effectKey || 'MELEE_SWING').toUpperCase();
  if (key === 'GENERATE_RESOURCE') return 'Gen';
  if (key === 'PRODUCE_UNIT') return 'Produce';
  if (key === 'UPGRADE_ITEM') return 'Upgrade';
  if (key === 'HEAL_SELF' || key === 'HEAL_RADIUS') return 'Heal';
  if (key === 'PASS_THROUGH') return 'Spawn';
  return formatCatalogId(key.split('_')[0]) || 'Skill';
}

function nextDraftId(map, prefix) {
  let n = Object.keys(map || {}).length + 1;
  let id = formatCatalogId(prefix + '_' + n);
  while (map && map[id]) {
    n += 1;
    id = formatCatalogId(prefix + '_' + n);
  }
  return id;
}

function normalizedWeaponDraftType(pendingCategory) {
  if (pendingCategory === 'Melee' || pendingCategory === 'Tool') return 'Melee';
  if (pendingCategory === 'Shotgun' || pendingCategory === 'Burst' || pendingCategory === 'Lazer') return pendingCategory;
  return 'Normal';
}

function renderDraft(body, key, record, ctx) {
  if (key === 'weaponId') {
    const draftType = normalizedWeaponDraftType(record.pendingCategory);
    record.pendingCategory = draftType;
    body.appendChild(categorySelect('Type', WEAPON_TYPES, draftType, (next) => {
      record.pendingCategory = next;
      if (ctx.touch) ctx.touch(true);
    }));
  } else if (key === 'itemId') {
    let category = record.pendingCategory || 'Block';
    if (category === 'Wire' || category === 'Heal') {
      category = 'Block';
      record.pendingCategory = 'Block';
    }
    if (category === 'Armor') {
      category = 'Vest';
      record.pendingCategory = 'Vest';
    }
    if (isBlockTabKind(category)) {
      body.appendChild(categorySelect('Kind', BLOCK_TAB_KINDS, category, (next) => {
        record.pendingCategory = next;
        if (next !== 'Base' && next !== 'Turret') delete record.artId;
        if (ctx.touch) ctx.touch(true);
      }));
    } else if (isArmorTabKind(category)) {
      body.appendChild(categorySelect('Kind', ARMOR_TAB_KINDS, category, (next) => {
        record.pendingCategory = next;
      }));
    } else {
      kindNote(body, category);
    }
    // Base / Turret / Vehicle: pick artId before Apply (pivot layout lives on the art).
    if (category === 'Base' || category === 'Turret' || category === 'Vehicle') {
      const artIds = artIdsForCategory(category, record);
      const note = document.createElement('p');
      note.className = 'editor-note';
      note.textContent =
        category === 'Vehicle'
          ? 'Art Id required before Apply — detects Pivot_Turret_* / Pivot_turrent and Pivot_UnitDrive for mounts & seat.'
          : category === 'Base'
            ? 'Art Id required before Apply — Base art pivots (Pivot_turrent) for weapon snap.'
            : 'Art Id required before Apply — Turret art pivots (Pivot_turrent) for weapon snap.';
      body.appendChild(note);
      const artChoices = [{ value: '', label: '(pick art…)' }].concat(
        artIds.map((id) => ({ value: id, label: id }))
      );
      const artValue =
        record.artId && artIds.indexOf(record.artId) >= 0 ? record.artId : '';
      if (!artValue) record.artId = '';
      body.appendChild(
        categorySelect('Art Id', artChoices, artValue, (next) => {
          record.artId = next || '';
          if (next && ctx.trailPreview) ctx.trailPreview('artGroup', next);
          if (ctx.touch) ctx.touch(false);
        })
      );
    }
  } else {
    const names = Object.keys(EFFECT);
    body.appendChild(categorySelect('Effect', names, record.pendingCategory || 'MELEE_SWING', (next) => {
      record.pendingCategory = next;
    }));
  }
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.textContent = 'Apply';
  apply.addEventListener('click', () => {
    if (
      key === 'itemId' &&
      (record.pendingCategory === 'Base' ||
        record.pendingCategory === 'Turret' ||
        record.pendingCategory === 'Vehicle') &&
      !(record.artId && String(record.artId).trim())
    ) {
      if (ctx.setFieldHelp) {
        ctx.setFieldHelp('Pick Art Id before Apply (pivot snap depends on art).', {
          warn: true,
        });
      }
      return;
    }
    const draftCat = record.pendingCategory;
    // Name by the Kind/Effect SET in Draft, not by the tab clicked: Block tab +
    // Generator → Gen_N (Factory_N, Door_N, Base_N, …); Skill Effect
    // PRODUCE_UNIT → Produce_N, GENERATE_RESOURCE → Gen_N, MELEE_SWING → Melee_N.
    // Only auto-named drafts rename — an id the user typed is never touched.
    if ((key === 'itemId' || key === 'skillId') && record._autoNamed && ctx.getDoc && ctx.rename) {
      const doc = ctx.getDoc();
      const map = (key === 'skillId' ? (doc && doc.skills) : (doc && doc.items)) || {};
      const prefix = key === 'skillId' ? draftSkillPrefix(draftCat) : draftKindPrefix(draftCat);
      const nextIdForKind = nextDraftId(map, prefix);
      if (nextIdForKind && nextIdForKind !== record.id) ctx.rename(nextIdForKind);
    }
    finishDraft(key, record);
    // Vehicle / Base / Turret: Art Id → pivot detect → weaponMounts before first Settings paint.
    if (
      key === 'itemId' &&
      (draftCat === 'Vehicle' ||
        draftCat === 'Base' ||
        draftCat === 'Turret' ||
        record.kind === 'VEHICLE' ||
        record.isVehicle ||
        record.isTurret ||
        record.isDefeatCondition)
    ) {
      if (draftCat === 'Vehicle' || record.kind === 'VEHICLE' || record.isVehicle) {
        syncVehicleModelFromArt(record);
      }
      const pack = ctx.getPack ? ctx.getPack() : null;
      normalizeWeaponMounts(record, countTurretPivots(pack, record.artId || ''));
    }
    // Draft → Main Draw: bake/promote only this record (not theme-wide).
    if (ctx.promoteArt) ctx.promoteArt(key, record);
    if (ctx.afterApply) ctx.afterApply(record);
    else ctx.touch(true);
  });
  body.appendChild(apply);
  body.appendChild(recordActionRow(ctx, record, key));
}

function resolveDamageTypes(ctx) {
  if (Array.isArray(ctx && ctx.damageTypes) && ctx.damageTypes.length) {
    return ctx.damageTypes.slice();
  }
  const doc = ctx && typeof ctx.getDoc === 'function' ? ctx.getDoc() : null;
  const rulesTypes = doc && doc.rules && Array.isArray(doc.rules.damageTypes) ? doc.rules.damageTypes : null;
  if (rulesTypes && rulesTypes.length) return rulesTypes.slice();
  const matrix = doc && doc.damageMatrix && doc.damageMatrix.matrix;
  if (matrix && typeof matrix === 'object' && !Array.isArray(matrix)) {
    const keys = Object.keys(matrix);
    if (keys.length) return keys;
  }
  return [];
}

/**
 * Resist % column — types come from doc damage matrix / rules (never a hardcoded set).
 */
function renderResistPercentColumn(parent, record, ctx) {
  const damageTypes = resolveDamageTypes(ctx);
  if (!record.resistPercent || typeof record.resistPercent !== 'object' || Array.isArray(record.resistPercent)) {
    record.resistPercent = {};
  }
  for (let i = 0; i < damageTypes.length; i++) {
    if (record.resistPercent[damageTypes[i]] == null) record.resistPercent[damageTypes[i]] = 0;
  }

  const col = document.createElement('div');
  col.className = 'editor-resist-column';
  if (!damageTypes.length) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'No damage types defined yet — add them under Rules.';
    col.appendChild(note);
    parent.appendChild(col);
    return;
  }
  for (let i = 0; i < damageTypes.length; i++) {
    const typeName = damageTypes[i];
    const cell = document.createElement('label');
    cell.className = 'editor-resist-cell is-short';
    cell.textContent = typeName + ' %';
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = '100';
    input.step = '1';
    input.value = String(
      Math.max(0, Math.min(100, Number(record.resistPercent[typeName]) || 0))
    );
    input.addEventListener('change', () => {
      let n = Number(input.value);
      if (!isFinite(n)) n = 0;
      n = Math.max(0, Math.min(100, n));
      input.value = String(n);
      record.resistPercent[typeName] = n;
      ctx.touch(false);
    });
    cell.appendChild(input);
    col.appendChild(cell);
  }
  parent.appendChild(col);
}

function openItemResistModal(record, ctx, damageTypes) {
  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  const title = modal && modal.querySelector('h2');
  if (!modal || !body) return;
  if (title) title.textContent = 'Resist % · ' + (record.id || 'Item');
  body.replaceChildren();
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent =
    'ลดดาเมจเพิ่มเติมจากค่าที่ผ่าน Damage × Armor Matrix แล้ว (Final = Base × Matrix × (1 − Resist%/100)).';
  body.appendChild(note);
  renderResistPercentColumn(body, record, ctx);
  modal.hidden = false;
  const restore = () => {
    if (title && title.dataset.prevTitle != null) {
      title.textContent = title.dataset.prevTitle;
      delete title.dataset.prevTitle;
    }
    modal.hidden = true;
  };
  if (title) title.dataset.prevTitle = title.dataset.prevTitle || title.textContent || '';
  const done = document.getElementById('editor-matrix-done');
  const close = document.getElementById('editor-matrix-close');
  if (done) {
    done.onclick = () => {
      restore();
      if (ctx && ctx.touch) ctx.touch(false);
    };
  }
  if (close) close.onclick = restore;
}

/** Settings: Objects = inline collapsible; otherwise modal. */
function renderResistOpenButton(parent, record, ctx) {
  if (!record.resistPercent || typeof record.resistPercent !== 'object') {
    record.resistPercent = {};
  }
  const damageTypes = resolveDamageTypes(ctx);
  for (let i = 0; i < damageTypes.length; i++) {
    if (record.resistPercent[damageTypes[i]] == null) record.resistPercent[damageTypes[i]] = 0;
  }
  // Engageable placeables: always inline Defense grid (5-section layout).
  if (ctx && (ctx.inlinePanels || ctx.engageLayout)) {
    renderResistPercentColumn(parent, record, ctx);
    return;
  }
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = 'Edit Resist %';
  openBtn.title = 'Open Resist % panel';
  openBtn.addEventListener('click', () => openItemResistModal(record, ctx, damageTypes));
  parent.appendChild(openBtn);
}

/** Units / Block / Turret / Vehicle share the same Settings section spine. */
export function isEngageableEntityCategory(category) {
  return (
    category === 'Block' ||
    category === 'Turret' ||
    category === 'Vehicle' ||
    category === 'Base' ||
    category === 'Door' ||
    category === 'Generator' ||
    category === 'Factory'
  );
}

function placeableShowsCombat(record, category) {
  if (category === 'Turret' || category === 'Vehicle' || category === 'Base') return true;
  if (!record) return false;
  if (record.isTurret || record.isDefeatCondition || record.isFactory) return true;
  if (record.weaponId) return true;
  if (Array.isArray(record.weaponMounts)) {
    for (let i = 0; i < record.weaponMounts.length; i++) {
      if (record.weaponMounts[i] && record.weaponMounts[i].weaponId) return true;
    }
  }
  if (Number(record.detectRadius) > 0) return true;
  return false;
}

function ensurePlaceableDrops(record) {
  if (!record) return;
  if (!Array.isArray(record.drops)) {
    if (Array.isArray(record.loot)) record.drops = record.loot.slice();
    else record.drops = [];
  }
  // Soft-migrate legacy single drop into drops[].
  if (
    !record.drops.length &&
    record.dropItemId
  ) {
    record.drops.push({
      itemId: record.dropItemId,
      min: Math.max(1, record.dropCount | 0 || 1),
      max: Math.max(1, record.dropCount | 0 || 1),
      chance: 1,
    });
  }
}

function renderArmorExtra(parent, record, ctx) {
  renderResistOpenButton(parent, record, ctx);
  const bonus = document.createElement('label');
  bonus.textContent = 'bonusHp';
  const input = document.createElement('input');
  input.type = 'number';
  input.value = String(record.bonusHp || 0);
  input.addEventListener('change', () => {
    record.bonusHp = Number(input.value) || 0;
    ctx.touch(false);
  });
  bonus.appendChild(input);
  parent.appendChild(bonus);
}

/** Multi-skill list for Turret / Block / Base / Vehicle (matches Units). */
function migratePlaceableSkills(record) {
  if (!record) return;
  if (!Array.isArray(record.skills)) {
    if (record.skillId) record.skills = [String(record.skillId)];
    else if (Array.isArray(record.activeSkills)) record.skills = record.activeSkills.slice();
    else record.skills = [];
  }
  if (record.skillId) delete record.skillId;
  if (record.activeSkills) delete record.activeSkills;
}

function renderPlaceableSkills(parent, record, ctx) {
  migratePlaceableSkills(record);
  renderRecord(parent, record, record, Object.assign({}, ctx, {
    only: ['skills'],
    // Section title lives outside; keep empty list compact (header + Add only).
    fieldOpts: { skills: { hideTitle: true } },
  }));
}

function syncVehicleModelFromArt(record) {
  if (!record) return;
  record.modelId = modelIdFromVehicleArt(record.artId);
}

/** Keep Vest/Helmet/Vehicle/Block resist + armorSlot contracts current. */
export function migrateItemRecord(record) {
  if (!record || record.pending) return;
  const kind = itemCategory(record);
  if (kind === 'Helmet') {
    record.kind = 'ARMOR';
    record.armorSlot = 'TOP';
    record.itemKind = 'Helmet';
  } else if (kind === 'Vest' || (record.kind === 'ARMOR' && record.armorSlot !== 'TOP')) {
    if (kind === 'Vest' || record.itemKind === 'Vest') {
      record.kind = 'ARMOR';
      record.armorSlot = 'VEST';
      record.itemKind = 'Vest';
    }
  }
  if (
    kind === 'Vehicle' ||
    kind === 'Base' ||
    kind === 'Turret' ||
    kind === 'Block' ||
    kind === 'Vest' ||
    kind === 'Helmet'
  ) {
    if (!record.resistPercent || typeof record.resistPercent !== 'object') {
      record.resistPercent = {};
    }
    migratePlaceableSkills(record);
  }
  if (kind === 'Vehicle') {
    if (record.turnRateRadPerSec != null) {
      record.turnRateRadPerSec = Number(record.turnRateRadPerSec) || 0;
    }
    if (record.speedMax == null && record.speed != null) {
      record.speedMax = record.speed;
    }
    if (!record.armorType) record.armorType = 'DEFAULT';
  }
}

function renderSkillForm(body, record, ctx) {
  ensureSkillRecord(record);
  if (!record.activationMode) record.activationMode = 'Active';
  if (record.defaultEnabled == null) record.defaultEnabled = true;
  prependSettingsHeader(body, 'Skill', ctx, record, 'skillId');
  appendDivider(body);
  appendSectionTitle(body, 'General');
  renderRecord(body, record, record, Object.assign({}, ctx, {
    only: ['id', 'label', 'artId'],
  }));
  body.appendChild(
    categorySelect(
      'Activation',
      [
        { value: 'Passive', label: 'Passive' },
        { value: 'Active', label: 'Active' },
        { value: 'Toggle', label: 'Toggle' },
      ],
      record.activationMode || 'Active',
      (next) => {
        record.activationMode = next || 'Active';
        if (ctx.touch) ctx.touch(false);
      }
    )
  );
  const enLab = document.createElement('label');
  enLab.className = 'is-check';
  const enCb = document.createElement('input');
  enCb.type = 'checkbox';
  enCb.checked = record.defaultEnabled !== false;
  enCb.addEventListener('change', () => {
    record.defaultEnabled = enCb.checked;
    if (ctx.touch) ctx.touch(false);
  });
  enLab.appendChild(enCb);
  enLab.appendChild(document.createTextNode(' Enabled by Default'));
  body.appendChild(enLab);
  body.appendChild(categorySelect('Target Type', SKILL_TARGET_TYPES, record.targetType || 'Enemy', (next) => {
    record.targetType = next;
    if (ctx.touch) ctx.touch(false);
  }));
  appendDivider(body);
  // Timing & Range fields only drive cast-style unit skills. Work skills
  // (Generate/Produce/Upgrade) tick from their own rows/effect intervals and
  // never read castTimeSec/cooldownSec/castRangeBlocks/effectRadiusBlocks —
  // showing them only invites editing numbers nothing uses. Stored values
  // stay untouched; this only changes what the form renders.
  const isWorkSkill =
    record.effectType === 'Generate' ||
    record.effectType === 'Produce' ||
    record.effectType === 'Upgrade';
  if (!isWorkSkill) {
    appendSectionTitle(body, 'Timing & Range');
    renderRecord(body, record, record, Object.assign({}, ctx, {
      only: ['cooldownSec', 'castTimeSec', 'castRangeBlocks', 'effectRadiusBlocks'],
    }));
    const unitNote = document.createElement('p');
    unitNote.className = 'editor-note';
    unitNote.textContent = 'Ranges in blocks (1 block = ' + BLOCK_SIZE + 'px). Timing in seconds.';
    body.appendChild(unitNote);
    appendDivider(body);
  }
  appendSectionTitle(body, 'Effect');
  // Locked: derived from effect.type (chosen at creation via Draft Effect).
  body.appendChild(lockedField('Effect Type', record.effectType || 'Damage'));
  // Power/Duration are dead fields for list-driven effects: Generate and
  // Produce carry their own intervalSec, Upgrade rows carry timeSec. Hide
  // them there instead of showing numbers nothing reads. Existing stored
  // values are untouched — this only changes what the form renders.
  const genericOnly =
    record.effectType === 'Generate' ||
    record.effectType === 'Produce' ||
    record.effectType === 'Upgrade'
      ? []
      : ['power', 'durationSec'];
  renderRecord(body, record, record, Object.assign({}, ctx, {
    only: genericOnly,
  }));
  // Keep legacy effect blob in sync for runtime readers.
  if (!record.effect || typeof record.effect !== 'object') record.effect = {};
  record.effect.type =
    record.effectType === 'Heal'
      ? 'HEAL_SELF'
      : record.effectType === 'Buff'
        ? 'SPEED_BOOST'
        : record.effectType === 'Spawn'
          ? 'PASS_THROUGH'
          : record.effectType === 'Generate'
            ? 'GENERATE_RESOURCE'
            : record.effectType === 'Produce'
              ? 'PRODUCE_UNIT'
              : record.effectType === 'Upgrade'
                ? 'UPGRADE_ITEM'
                : 'MELEE_SWING';
  if (record.effectType === 'Damage' || record.effectType === 'Heal') {
    record.effect.damage = record.power;
    record.effect.amount = record.power;
  }
  if (record.effectType === 'Generate') {
    // Gen list: rows are the truth; legacy single fields mirror row 0.
    const eff = record.effect;
    if (!Array.isArray(eff.rows) || !eff.rows.length) {
      eff.rows = [{
        itemId: eff.itemId || '',
        amount: eff.amount != null ? eff.amount : 1,
        intervalSec: eff.intervalSec != null ? eff.intervalSec : 30,
      }];
    }
    const syncGenMirror = () => {
      const r0 = eff.rows[0] || {};
      eff.itemId = r0.itemId || '';
      eff.amount = r0.amount != null ? r0.amount : 1;
      eff.intervalSec = r0.intervalSec != null ? r0.intervalSec : 30;
      record.cooldownSec = eff.intervalSec;
    };
    syncGenMirror();
    skillTableHead(body, ['Item', 'Amount', 'Interval Sec', '']);
    for (let ri = 0; ri < eff.rows.length; ri++) {
      const row = eff.rows[ri];
      if (!row || typeof row !== 'object') continue;
      const idx = ri;
      const line = document.createElement('div');
      line.className = 'editor-line is-compact-row editor-skill-row is-full-row';
      line.appendChild(
        skillEffectSelect('Gen Item ' + (idx + 1), skillResourceItemIds(ctx, row.itemId), row.itemId, (next) => {
          eff.rows[idx].itemId = next;
          syncGenMirror();
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(
        skillEffectNumber('Amount row ' + (idx + 1), row.amount != null ? row.amount : 1, (next) => {
          eff.rows[idx].amount = next;
          syncGenMirror();
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(
        skillEffectNumber('Interval Sec row ' + (idx + 1), row.intervalSec != null ? row.intervalSec : 30, (next) => {
          eff.rows[idx].intervalSec = next;
          syncGenMirror();
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(skillRowRemove('Remove gen row ' + (idx + 1), () => {
        eff.rows.splice(idx, 1);
        if (!eff.rows.length) eff.rows.push({ itemId: '', amount: 1, intervalSec: 30 });
        syncGenMirror();
        if (ctx.touch) ctx.touch(true);
      }));
      body.appendChild(line);
    }
    const addGen = document.createElement('button');
    addGen.type = 'button';
    addGen.className = 'editor-list-add';
    addGen.textContent = '+ Add Gen Row';
    addGen.addEventListener('click', () => {
      eff.rows.push({ itemId: '', amount: 1, intervalSec: 30 });
      syncGenMirror();
      if (ctx.touch) ctx.touch(true);
    });
    body.appendChild(addGen);
  }
  if (record.effectType === 'Produce') {
    record.effect.unitId = record.effect.unitId || '';
    record.effect.amount = record.effect.amount != null ? record.effect.amount : 1;
    record.effect.intervalSec = record.effect.intervalSec != null ? record.effect.intervalSec : 45;
    body.appendChild(
      skillEffectSelect('Unit Id', skillUnitIds(ctx, record.effect.unitId), record.effect.unitId, (next) => {
        record.effect.unitId = next;
        if (ctx.touch) ctx.touch(false);
      })
    );
    body.appendChild(
      skillEffectNumber('Amount', record.effect.amount, (next) => {
        record.effect.amount = next;
        if (ctx.touch) ctx.touch(false);
      })
    );
    body.appendChild(
      skillEffectNumber('Interval Sec', record.effect.intervalSec, (next) => {
        record.effect.intervalSec = next;
        record.cooldownSec = next;
        if (ctx.touch) ctx.touch(false);
      })
    );
  }
  if (record.effectType === 'Upgrade') {
    // UPGRADE skill owns the upgrade panel for its host block (OPEN_PANEL
    // cancelled). Each row is this machine's OWN record of a conversion:
    // adding an item clones output+time from the Rules table (or pack),
    // then the author edits them here freely — other machines may format
    // the same item differently. Effective time in game: row timeSec ×
    // (speedPct > 0 ? speedPct/100 : 1). No row = this machine can't do it.
    const eff = record.effect;
    if (!Array.isArray(eff.rows)) eff.rows = [];
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent =
      'Only items with a row here can be upgraded by this machine. Output + Time are cloned from Rules when the row is added — edit them here per machine. Speed %: 0 = this row time as-is, 50 = twice as fast.';
    body.appendChild(note);
    skillTableHead(body, ['Item', 'Output', 'Time Sec', 'Speed %', '']);
    for (let ri = 0; ri < eff.rows.length; ri++) {
      const row = eff.rows[ri];
      if (!row || typeof row !== 'object') continue;
      const idx = ri;
      const line = document.createElement('div');
      line.className = 'editor-line is-compact-row editor-skill-row is-full-row';
      line.appendChild(
        skillEffectSelect('Item ' + (idx + 1), skillUpgradeItemIds(ctx, row.itemId), row.itemId, (next) => {
          // Changing the item re-clones its pulse (Rules → pack) so the
          // row starts from the right defaults; edits after that are free.
          const pulse = cloneUpgradePulse(ctx, next);
          eff.rows[idx].itemId = next;
          eff.rows[idx].outputId = pulse.outputId;
          eff.rows[idx].timeSec = pulse.timeSec;
          if (ctx.touch) ctx.touch(true);
        }, true)
      );
      line.appendChild(
        skillEffectSelect('Output ' + (idx + 1), skillUpgradeItemIds(ctx, row.outputId), row.outputId, (next) => {
          eff.rows[idx].outputId = next;
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(
        skillEffectNumber('Time Sec row ' + (idx + 1), row.timeSec != null ? row.timeSec : 15, (next) => {
          eff.rows[idx].timeSec = next;
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(
        skillEffectNumber('Speed % row ' + (idx + 1), row.speedPct != null ? row.speedPct : 0, (next) => {
          eff.rows[idx].speedPct = next;
          if (ctx.touch) ctx.touch(false);
        }, true)
      );
      line.appendChild(skillRowRemove('Remove upgrade row ' + (idx + 1), () => {
        eff.rows.splice(idx, 1);
        if (ctx.touch) ctx.touch(true);
      }));
      body.appendChild(line);
    }
    const addRow = document.createElement('button');
    addRow.type = 'button';
    addRow.className = 'editor-list-add';
    addRow.textContent = '+ Add Item';
    addRow.addEventListener('click', () => {
      const ids = skillUpgradeItemIds(ctx, '');
      const first = ids[0] || '';
      const pulse = cloneUpgradePulse(ctx, first);
      eff.rows.push({ itemId: first, outputId: pulse.outputId, timeSec: pulse.timeSec, speedPct: 0 });
      if (ctx.touch) ctx.touch(true);
    });
    body.appendChild(addRow);
  }
  record.activeDurationSec = record.durationSec;
}

/** Read-only locked field (kind chosen at creation — shown, not edited). */
function lockedField(label, value) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-field';
  const caption = document.createElement('span');
  caption.textContent = label;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value != null && value !== '' ? String(value) : '';
  input.disabled = true;
  input.title = 'Locked by the type chosen when this record was created';
  wrap.appendChild(caption);
  wrap.appendChild(input);
  return wrap;
}

function skillEffectField(label, value, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-field';
  const caption = document.createElement('span');
  caption.textContent = label;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = value != null ? String(value) : '';
  input.addEventListener('change', () => onChange(input.value.trim()));
  wrap.appendChild(caption);
  wrap.appendChild(input);
  return wrap;
}

/** Compact table header for effect row lists (Item | Output | Time …). */
function skillTableHead(parent, labels) {
  const head = document.createElement('div');
  head.className = 'editor-line is-head is-compact-head editor-skill-head is-full-row';
  for (let i = 0; i < labels.length; i++) {
    const cell = document.createElement('span');
    const label = labels[i];
    cell.className =
      label === 'Item' || label === 'Output'
        ? 'is-skillwide'
        : label === '' ? 'is-danger-slot' : 'is-numhead';
    cell.textContent = label;
    head.appendChild(cell);
  }
  parent.appendChild(head);
  return head;
}

/** × remove button for one effect row. */
function skillRowRemove(label, onClick) {
  const rm = document.createElement('button');
  rm.type = 'button';
  rm.className = 'editor-btn-danger';
  rm.textContent = '×';
  rm.title = 'Remove row';
  rm.setAttribute('aria-label', label);
  rm.addEventListener('click', onClick);
  return rm;
}

/** Dropdown variant of skillEffectField — pick an existing id, no typing. */
function skillEffectSelect(label, options, value, onChange, quiet) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-field' + (quiet ? ' is-quiet is-wide' : '');
  const caption = document.createElement('span');
  caption.textContent = label;
  if (quiet) caption.hidden = true;
  const select = document.createElement('select');
  if (quiet) select.setAttribute('aria-label', label);
  const list = Array.isArray(options) ? options.slice() : [];
  const cur = value != null ? String(value) : '';
  if (cur && list.indexOf(cur) < 0) list.unshift(cur);
  if (!list.length) list.push('');
  for (let i = 0; i < list.length; i++) {
    const opt = document.createElement('option');
    opt.value = list[i];
    opt.textContent = list[i] || '(none)';
    if (list[i] === cur) opt.selected = true;
    select.appendChild(opt);
  }
  select.value = cur;
  select.addEventListener('change', () => onChange(select.value.trim()));
  wrap.appendChild(caption);
  wrap.appendChild(select);
  return wrap;
}

/**
 * Unit ids a Produce skill may spawn — ONLY records in this doc: the Unit
 * tab records AND Vehicle items (a vehicle is a producible unit here; the
 * game spawns it as a Vehicle). Never the pack list.
 */
function skillUnitIds(ctx, current) {
  const ids = [];
  const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
  const docUnits = doc && doc.units ? Object.keys(doc.units) : [];
  for (let i = 0; i < docUnits.length; i++) {
    const row = doc.units[docUnits[i]];
    if (!row || row.pending) continue;
    const id = typeof row.id === 'string' && row.id ? row.id : docUnits[i];
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  const docItems = doc && doc.items ? doc.items : {};
  const docKeys = Object.keys(docItems);
  for (let i = 0; i < docKeys.length; i++) {
    const row = docItems[docKeys[i]];
    if (!row || row.pending) continue;
    const id = typeof row.id === 'string' && row.id ? row.id : docKeys[i];
    const isVehicle =
      itemCategory(row) === 'Vehicle' ||
      row.kind === 'VEHICLE' ||
      !!row.isVehicle ||
      /^Vehicle_/i.test(id || '');
    if (!isVehicle) continue;
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  if (current && ids.indexOf(current) < 0) ids.unshift(current);
  return ids;
}

/** Resource/Ammo item ids a Generate skill may produce — doc records only. */
function skillResourceItemIds(ctx, current) {
  const ids = [];
  const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
  const docItems = doc && doc.items ? doc.items : {};
  const docKeys = Object.keys(docItems);
  for (let i = 0; i < docKeys.length; i++) {
    const row = docItems[docKeys[i]];
    if (!row || row.pending) continue;
    const group = itemCategory(row);
    if (group !== 'Resource' && group !== 'Ammo') continue;
    const id = typeof row.id === 'string' && row.id ? row.id : docKeys[i];
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  if (current && ids.indexOf(current) < 0) ids.unshift(current);
  return ids;
}

/**
 * Clone pulse values (outputId + timeSec) for a NEW upgrade row: first
 * the Rules table row for this item (author intent), then the pack
 * `weapon_upgrades` recipe, else blank/15. The clone belongs to THIS
 * skill record afterwards — editing it never writes back to Rules.
 */
function cloneUpgradePulse(ctx, itemId) {
  const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
  if (doc && itemId) {
    syncRulesUpgrades(
      doc,
      GAME_PACK && GAME_PACK.weaponUpgrades ? GAME_PACK.weaponUpgrades.upgrades : null
    );
    const rows = (doc.rules && doc.rules.upgrades) || [];
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].itemId === itemId) {
        return {
          outputId: rows[i].outputId || '',
          timeSec: Number(rows[i].timeSec) > 0 ? Number(rows[i].timeSec) : 15,
        };
      }
    }
  }
  const pack =
    GAME_PACK && GAME_PACK.weaponUpgrades && GAME_PACK.weaponUpgrades.upgrades
      ? GAME_PACK.weaponUpgrades.upgrades
      : {};
  const hit = itemId ? pack[itemId] : null;
  if (hit) {
    return {
      outputId: hit.resultWeaponId || hit.outputId || '',
      timeSec: Number(hit.upgradeTimeSec != null ? hit.upgradeTimeSec : hit.timeSec) || 15,
    };
  }
  return { outputId: '', timeSec: 15 };
}

/**
 * Item ids an Upgrade row may convert — any tangible doc record: Weapons,
 * Items (any kind), Units records. Doc-only, never the pack list.
 */
function skillUpgradeItemIds(ctx, current) {
  const ids = [];
  const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
  const pushFrom = (map) => {
    const keys = Object.keys(map || {});
    for (let i = 0; i < keys.length; i++) {
      const row = map[keys[i]];
      if (!row || row.pending) continue;
      const id = typeof row.id === 'string' && row.id ? row.id : keys[i];
      if (id && ids.indexOf(id) < 0) ids.push(id);
    }
  };
  pushFrom(doc && doc.weapons);
  pushFrom(doc && doc.items);
  pushFrom(doc && doc.units);
  if (current && ids.indexOf(current) < 0) ids.unshift(current);
  return ids;
}

function skillEffectNumber(label, value, onChange, quiet) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-field' + (quiet ? ' is-quiet is-num' : '');
  const caption = document.createElement('span');
  caption.textContent = label;
  if (quiet) caption.hidden = true;
  const input = document.createElement('input');
  if (quiet) input.setAttribute('aria-label', label);
  input.type = 'number';
  input.step = 'any';
  input.value = value != null ? String(value) : '';
  input.addEventListener('change', () => {
    const n = Number(input.value);
    onChange(isFinite(n) ? n : 0);
  });
  wrap.appendChild(caption);
  wrap.appendChild(input);
  return wrap;
}

export function renderTyped(body, key, record, ctx) {
  if (record.pending) {
    renderDraft(body, key, record, ctx);
    return;
  }
  if (key === 'skillId') {
    renderSkillForm(body, record, ctx);
    return;
  }
  if (key === 'itemId') migrateItemRecord(record);
  if (key === 'weaponId') {
    const category = weaponCategory(record);
    record.reloadType = reloadTypeForCategory(category);
    ensureWeaponArtId(record);
    if (typeof record.bulletColor !== 'string' || !record.bulletColor) {
      record.bulletColor = '#ffe08a';
    }
    if (typeof record.color !== 'string' || !record.color) record.color = '#6b9fbf';
    if (typeof record.label !== 'string') record.label = '';
    if (!record.previewHost) record.previewHost = 'unit';
    if (!isTurretWeaponRecord(record)) delete record.shotFrameArtId;
    prependSettingsHeader(body, category || 'Weapon', ctx, record, key);
    appendDivider(body);
    appendSectionTitle(body, 'General');
    body.appendChild(categorySelect('Hold', HOLD_STYLES, shownWeaponHold(record), (next) => {
      record.holdStyle = next;
      ctx.touch(true);
    }));
    const identityFields = isTurretWeaponRecord(record)
      ? WEAPON_IDENTITY_TURRET
      : WEAPON_IDENTITY;
    renderRecord(body, record, record, Object.assign({}, ctx, {
      only: identityFields,
      afterField: (fieldKey, next) => {
        if (fieldKey === 'artId') {
          record.model = next || '';
          if (!isTurretWeaponRecord(record)) delete record.shotFrameArtId;
          ctx.touch(true);
        }
        if (fieldKey === 'previewHost') ctx.touch(true);
      },
    }));
    appendDivider(body);
    appendSectionTitle(body, 'Ballistics');
    renderRecord(body, record, record, Object.assign({}, ctx, {
      only: WEAPON_BALLISTICS.concat(WEAPON_EXTRA[category] || WEAPON_EXTRA.Normal),
    }));
    appendDivider(body);
    appendSectionTitle(body, 'Ammo & Target');
    renderRecord(body, record, record, Object.assign({}, ctx, {
      only: WEAPON_AMMO,
    }));
    return;
  }
  if (key === 'itemId') {
    const category = itemCategory(record);
    let fields = storedItemKeys(category) || ITEM_FIELDS.Block;
    if (!record.pending) {
      fields = fields.filter((name) => name !== 'typeId' && name !== 'modelId' && name !== 'armorSlot');
    }
    if (category === 'Vehicle') syncVehicleModelFromArt(record);
    kindNote(
      body,
      isLockedBackpack(record)
        ? 'Backpack'
        : category === 'Tool'
          ? 'Melee (Tool)'
          : category
    );
    appendDivider(body);
    if (category === 'Weapon' && record.maxStack !== 1) record.maxStack = 1;
    // weaponId / fireSync / infiniteAmmo edited in Weapon Mounts section for armed placeables.
    const mountCategories =
      category === 'Base' || category === 'Turret' || category === 'Vehicle';
    let fieldsForForm = fields;
    if (mountCategories) {
      fieldsForForm = fields.filter(
        (name) =>
          name !== 'weaponId' &&
          name !== 'fireSyncMode' &&
          name !== 'infiniteAmmo'
      );
      if (record.fireSyncMode !== FIRE_SYNC.STAGGERED) {
        record.fireSyncMode = FIRE_SYNC.SIMULTANEOUS;
      }
    }
    const formCtx = Object.assign({}, ctx, {
      only: fieldsForForm,
      lockMaxStack:
        category === 'Weapon' ||
        category === 'Vest' ||
        category === 'Helmet' ||
        category === 'Backpack' ||
        category === 'Shield',
      afterField: (fieldKey, next) => {
        if (fieldKey === 'artId' && category === 'Vehicle') {
          syncVehicleModelFromArt(record);
        }
        if (fieldKey === 'artId' && mountCategories) {
          const pack = ctx.getPack ? ctx.getPack() : null;
          const pivots = countTurretPivots(pack, next || record.artId || '');
          normalizeWeaponMounts(record, pivots);
          ctx.touch(true);
        }
      },
    });
    if (category === 'Backpack') {
      prependSettingsHeader(body, 'Backpack', ctx, record, key);
      appendDivider(body);
      appendSectionTitle(body, 'General');
      // Locked T1–T3 keep id/tier in data; UI only adjusts art (no nested stack fields).
      renderRecord(body, record, record, Object.assign({}, formCtx, { only: ['artId'] }));
      return;
    }
    migratePlaceableSkills(record);
    ensurePlaceableDrops(record);
    if (record.priorityScore == null) record.priorityScore = 5;
    if (!record.priorityEnum) record.priorityEnum = category === 'Turret' ? 'TURRET' : category === 'Vehicle' ? 'VEHICLE' : 'NONE';

    const fieldsNoSkill = fieldsForForm.filter(
      (name) => name !== 'skillId' && name !== 'skills' && name !== 'activeSkills'
    );

    if (isEngageableEntityCategory(category)) {
      prependSettingsHeader(body, category, ctx, record, key);
      appendDivider(body);
      renderEngageablePlaceableSections(body, record, category, fieldsNoSkill, formCtx, ctx, mountCategories);
      return;
    }

    // Non-engageable items (Resource / Tool / Armor / …) keep a simple layout.
    prependSettingsHeader(body, category || 'Item', ctx, record, key);
    appendDivider(body);
    const topKeys = ['id', 'label', 'color', 'artId', 'iconId', 'footprint', 'maxHp', 'armorType'];
    const topOnly = topKeys.filter((name) => fieldsNoSkill.indexOf(name) >= 0);
    const restOnly = fieldsNoSkill.filter((name) => topOnly.indexOf(name) < 0);
    if (topOnly.length) {
      appendSectionTitle(body, 'General');
      renderRecord(body, record, record, Object.assign({}, formCtx, { only: topOnly }));
    }
    if (restOnly.length) {
      appendDivider(body);
      appendSectionTitle(body, 'Stats & Flags');
      renderRecord(body, record, record, Object.assign({}, formCtx, { only: restOnly }));
    }
    if (category === 'Vest' || category === 'Helmet') {
      renderArmorExtra(body, record, ctx);
    }
    if (category === 'Shield' || category === 'Shield Energy') {
      const pierce = document.createElement('p');
      pierce.className = 'editor-note';
      pierce.textContent = 'The projectile requests the pierce. The shield charges shieldPierceCost.';
      body.appendChild(pierce);
    }
  }
}

/**
 * Shared 5-section Settings spine for Block / Turret / Vehicle (+ Block-tab cousins).
 * Order: General → Defense → Combat, AI & Mobility → Skills → (Drops via panels).
 */
function renderEngageablePlaceableSections(body, record, category, fieldsNoSkill, formCtx, ctx, mountCategories) {
  const engageCtx = Object.assign({}, formCtx, { engageLayout: true });

  // 1. General
  const lockArtAfterApply =
    !record.pending &&
    (category === 'Vehicle' || category === 'Turret' || category === 'Base');
  const generalKeys = [
    'id',
    'label',
    'artId',
    'iconId',
    'color',
    'footprint',
    'maxHp',
    'armorType',
    'priorityEnum',
    'priorityScore',
  ].filter((name) => fieldsNoSkill.indexOf(name) >= 0 || name === 'priorityEnum' || name === 'priorityScore');
  // Always expose priority pair even if absent from ITEM_FIELDS slice.
  if (fieldsNoSkill.indexOf('priorityScore') < 0) fieldsNoSkill.push('priorityScore');
  if (fieldsNoSkill.indexOf('priorityEnum') < 0) fieldsNoSkill.push('priorityEnum');
  appendSectionTitle(body, 'General');
  {
    const grid = document.createElement('div');
    grid.className = 'editor-general-grid editor-engage-general';
    let onlyGeneral = generalKeys.filter((name, i, arr) => arr.indexOf(name) === i);
    if (lockArtAfterApply) {
      onlyGeneral = onlyGeneral.filter((name) => name !== 'artId');
      const locked = document.createElement('label');
      locked.className = 'editor-field editor-art-locked';
      const cap = document.createElement('span');
      cap.textContent = 'Art Id';
      const tag = document.createElement('span');
      tag.className = 'editor-art-locked-tag';
      tag.textContent = record.artId || '(none)';
      tag.title = 'Art Id is locked after Apply (pivot mounts stay valid).';
      locked.appendChild(cap);
      locked.appendChild(tag);
      grid.appendChild(locked);
    }
    renderRecord(
      grid,
      record,
      record,
      Object.assign({}, engageCtx, {
        only: onlyGeneral,
        fieldOpts: lockArtAfterApply
          ? Object.assign({}, engageCtx.fieldOpts || {}, { artId: { locked: true } })
          : engageCtx.fieldOpts,
      })
    );
    body.appendChild(grid);
  }

  // 2. Defense
  appendDivider(body);
  appendSectionTitle(body, 'Defense (Resist %)');
  renderResistOpenButton(body, record, engageCtx);

  // 3. Combat, AI & Mobility
  const combatKeys = fieldsNoSkill.filter((name) => generalKeys.indexOf(name) < 0);
  const wallOnly = category === 'Block' && !placeableShowsCombat(record, category);
  const mountOk = !!mountCategories && !wallOnly;
  const VEHICLE_MOBILITY = [
    'startUnitDriven',
    'speed',
    'speedBase',
    'speedMax',
    'accel',
    'brake',
    'turnRateRadPerSec',
    'detectRadius',
    'mobilityHpRatio',
    'mobilityRepairChance',
    'brokenClearSec',
    'ramSpeedMin',
    'ramDamage',
    'driverProtection',
  ];
  const WALL_KEYS = [
    'walkSolid',
    'projectileSolid',
    'allowProjectilePass',
    'pierceCost',
    'isHarvest',
    'isWire',
    'isDoor',
    'canToggle',
    'generatorList',
  ].concat(PLACE_FLAGS);

  appendDivider(body);
  appendSectionTitle(body, 'Combat, AI & Mobility');
  const combatHost = document.createElement('div');
  combatHost.className = 'editor-engage-combat editor-general-grid';
  body.appendChild(combatHost);

  if (category === 'Turret' || category === 'Base') {
    if (record.detectRadius == null) record.detectRadius = 192;
    renderRecord(
      combatHost,
      record,
      record,
      Object.assign({}, engageCtx, { only: ['detectRadius'] })
    );
  } else if (category === 'Vehicle') {
    const mobilityKeys = VEHICLE_MOBILITY.filter((n) => fieldsNoSkill.indexOf(n) >= 0);
    if (mobilityKeys.length) {
      renderRecord(
        combatHost,
        record,
        record,
        Object.assign({}, engageCtx, { only: mobilityKeys })
      );
    }
  } else if (wallOnly) {
    const wallKeys = combatKeys.filter((n) => WALL_KEYS.indexOf(n) >= 0);
    if (wallKeys.length) {
      renderRecord(
        combatHost,
        record,
        record,
        Object.assign({}, engageCtx, { only: wallKeys })
      );
    } else {
      const note = document.createElement('p');
      note.className = 'editor-note';
      note.textContent = 'Non-combat structure — collision flags only. Arm it to reveal mounts.';
      combatHost.appendChild(note);
    }
  } else {
    // Armed / special Block cousins (Door, Gen, Factory, combat Block)
    const more = combatKeys.filter(
      (n) => n !== 'weaponId' && n !== 'fireSyncMode' && n !== 'infiniteAmmo'
    );
    if (more.length) {
      renderRecord(
        combatHost,
        record,
        record,
        Object.assign({}, engageCtx, { only: more })
      );
    }
  }

  if (mountOk) {
    appendWeaponMountSection(combatHost, record, ctx, { nested: true });
  }

  // 4. Skills
  appendDivider(body);
  appendSectionTitle(body, 'Skills');
  const skillsHost = document.createElement('div');
  skillsHost.className = 'editor-engage-skills is-full-row';
  body.appendChild(skillsHost);
  renderPlaceableSkills(skillsHost, record, Object.assign({}, engageCtx, {
    only: ['skills'],
  }));
  // 5. Drops & Economy — panels.js after form
}

export {
  WEAPON_COMMON,
  WEAPON_BALLISTICS,
  WEAPON_AMMO,
  WEAPON_EXTRA,
  ITEM_FIELDS,
  SKILL_HEAD,
};
