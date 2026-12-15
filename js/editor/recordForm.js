/**
 * One record, every key. The id is typed. Other strings are chosen from lists.
 * Numbers and switches stay numbers and switches.
 */

import { L3_SIZE } from '../config.js';
import {
  closedModelGroupId,
  CUSTOM_UNIT_ASSET_SLOTS,
} from '../assets/closedCatalog.js';
import {
  AI_ARCHETYPES,
  AI_ROLES,
  BLOCK_SIZE,
  allGoalIds,
  applyAiArchetype,
  blocksToSensePath,
  createDefaultGoalEntry,
  ensureUnitAiFields,
  normalizeAllowedGoalsList,
  sensePathToBlocks,
  worldToBlocks,
  blocksToWorld,
} from './defaultMapFactory.js';
import { attachTooltip } from './uiTooltip.js';

const TEXT_KEYS = { id: true, label: true, description: true };
const SPEED_BLOCKS_MIN = 0.01;
const SPEED_BLOCKS_MAX = 64;
/** Keep in sync with sheetForm.GENERATOR_OUTPUT_CAP (avoid circular import). */
const GEN_OUTPUT_CAP = 3;
const PRIORITY_MIN = 1;
const PRIORITY_MAX = 10;

/** Gun / model tokens kept as proper nouns (not Title_Case). */
const CATALOG_ACRONYMS = {
  SMG: 'SMG',
  AK47: 'AK47',
  RPG: 'RPG',
  M1991: 'M1991',
  M1911: 'M1911',
  KAR98: 'KAR98',
  '50CAL': '50Cal',
  HP: 'HP',
  AI: 'AI',
  ID: 'ID',
  T1: 'T1',
  T2: 'T2',
  T3: 'T3',
};

/**
 * Catalog id display / storage form: GRUNT_BASIC → Grunt_Basic.
 * Keeps gun tokens like SMG / M1991; normal words (Lazer, Grunt) use Title case.
 */
export function formatCatalogId(raw) {
  if (raw == null || raw === '') return '';
  const text = String(raw).trim();
  if (!text) return '';
  const parts = text.split('_');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) {
      out.push(part);
      continue;
    }
    const upper = part.toUpperCase();
    if (CATALOG_ACRONYMS[upper]) {
      out.push(CATALOG_ACRONYMS[upper]);
      continue;
    }
    if (/^\d/.test(part)) {
      out.push(part.toLowerCase() === part ? part : part.charAt(0) + part.slice(1).toLowerCase());
      continue;
    }
    out.push(part.charAt(0).toUpperCase() + part.slice(1).toLowerCase());
  }
  return out.join('_');
}

export const UNIT_MODEL_IDS = [
  'model.unit.default_1',
  'model.unit.default_2',
  'model.unit.default_3',
  'model.unit.default_4',
  'model.unit.default_5',
  'model.unit.default_6',
  'model.unit.custom',
];

export const UNIT_MODEL_CUSTOM = 'model.unit.custom';

/** Schema defaults for custom unit parts / priority (C1–C2) — pack may override later. */
export const UNIT_SCHEMA_DEFAULTS = Object.freeze({
  bodyArtId: '',
  armArtId: '',
  eyeArtId: '',
  topArtId: '',
  bottomArtId: '',
  priorityScore: 5,
  priorityEnum: 'COMBAT',
});

const CUSTOM_PART_DEFAULTS = UNIT_SCHEMA_DEFAULTS;

/** Ensure Dev custom part ids exist when model is custom. */
export function ensureCustomUnitParts(record) {
  if (!record || record.model !== UNIT_MODEL_CUSTOM) return;
  if (!record.bodyArtId) record.bodyArtId = CUSTOM_PART_DEFAULTS.bodyArtId;
  if (!record.armArtId) record.armArtId = CUSTOM_PART_DEFAULTS.armArtId;
  if (!record.eyeArtId) record.eyeArtId = CUSTOM_PART_DEFAULTS.eyeArtId;
  if (record.topArtId == null) record.topArtId = CUSTOM_PART_DEFAULTS.topArtId;
  if (record.bottomArtId == null) record.bottomArtId = CUSTOM_PART_DEFAULTS.bottomArtId;
  if (!Array.isArray(record.topArtIds)) {
    record.topArtIds = record.topArtId ? [String(record.topArtId)] : [];
  }
  if (!Array.isArray(record.bottomArtIds)) {
    record.bottomArtIds = record.bottomArtId ? [String(record.bottomArtId)] : [];
  }
  // Keep single-id mirrors in sync with first layer (compat).
  record.topArtId = record.topArtIds[0] || '';
  record.bottomArtId = record.bottomArtIds[0] || '';
}

const WEAPON_CHOICE_KEYS = {
  ammoTypeId: true,
  targetFaction: true,
  damageType: true,
  reloadType: true,
};

export function shownUnitModel(record) {
  const model = record && record.model;
  if (UNIT_MODEL_IDS.indexOf(model) >= 0) return model;
  // No hard Player→default_1 lock — unset sheet uses default_2 until author picks.
  return UNIT_MODEL_IDS[1];
}

export function isCustomUnitModel(record) {
  return !!(record && record.model === UNIT_MODEL_CUSTOM);
}

export function cssColor(value) {
  const text = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase();
  const short = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(text);
  if (short) return '#' + short[1] + short[1] + short[2] + short[2] + short[3] + short[3];
  return '#808080';
}

function blankLike(sample) {
  if (typeof sample === 'number') return 0;
  if (typeof sample === 'boolean') return false;
  if (typeof sample === 'string') return '';
  if (Array.isArray(sample)) return [];
  if (sample && typeof sample === 'object') {
    const next = {};
    const keys = Object.keys(sample);
    for (let i = 0; i < keys.length; i++) next[keys[i]] = blankLike(sample[keys[i]]);
    return next;
  }
  return '';
}

export function unionShape(records) {
  let shape = {};
  for (let i = 0; i < records.length; i++) shape = mergeShape(shape, records[i]);
  return shape;
}

function mergeShape(a, b) {
  if (b == null) return a === undefined ? b : a;
  if (Array.isArray(b)) {
    const sample = b.length ? b[0] : Array.isArray(a) ? a[0] : undefined;
    if (sample && typeof sample === 'object') return [mergeShape(Array.isArray(a) ? a[0] : {}, sample)];
    if (Array.isArray(a) && a.length) return a;
    return b.slice(0, 1);
  }
  if (typeof b === 'object') {
    const base = a && typeof a === 'object' && !Array.isArray(a) ? a : {};
    const out = {};
    const keys = Object.keys(base).concat(Object.keys(b));
    const seen = {};
    for (let i = 0; i < keys.length; i++) {
      if (seen[keys[i]]) continue;
      seen[keys[i]] = true;
      out[keys[i]] = mergeShape(base[keys[i]], b[keys[i]]);
    }
    return out;
  }
  return a === undefined ? b : a;
}

/** Hover help text for settings fields (shown in left Trail #editor-field-help). */
const FIELD_HELP = {
  id: 'Stable catalog id referenced by maps, loadouts, craft, and spawns. Renaming retargets linked rows.',
  label: 'Human-readable name in editor lists and UI. Does not change the catalog id.',
  color: 'Artwork tint for this record (editor preview + gameplay). Blank/default = untinted.',
  bulletColor: 'Tint applied to bulletArtId projectiles (editor + gameplay).',
  model:
    'Preset (default_1..6) or custom — all assemble on Template_PlaceHold + Asset_* parts.',
  bodyArtId: 'Custom Dev: body plate from Unit_Catalog (Asset_Body_1..4).',
  armArtId:
    'Custom Dev: arm pack from Unit_Catalog (Asset_Arm_Default_1..4 → Asset_Arm_1|2).',
  eyeArtId: 'Custom Dev: eye plate from Unit_Catalog (Asset_Eye_1..6).',
  topArtId: 'Custom Dev: optional top/helmet overlay (Asset_Top_*). Up to 3 layers via topArtIds.',
  bottomArtId: 'Custom Dev: optional bottom outfit. Up to 3 layers via bottomArtIds.',
  topArtIds: 'Ordered Top layers (≤3) composited on Template_PlaceHold.',
  bottomArtIds: 'Ordered Bottom layers (≤3) composited on Template_PlaceHold.',
  hpRange: 'Min/max HP roll for this unit template when it spawns or is placed.',
  speed: 'Walk speed in blocks per second (1 block = 64px). Min 0.01, max 64. Stored as world units internally.',
  turnRateRadPerSec: 'Vehicle hull turn rate (rad/s). Facing slews toward move intent — no snap. Collider nose leads.',
  bulletSpeedPxSec: 'Bullet speed in blocks per second (same scale as walk Speed). Stored as world px/s.',
  'Bullet Spd (blocks/s)': 'Bullet speed in blocks per second (1 block = 64px).',
  'Speed (blocks/s)': 'Walk speed in blocks per second (1 block = 64px).',
  priorityScore: 'Numeric target weight 1–10 for AI scoring (higher = more attractive).',
  priorityEnum:
    'WC3-style target class (HQ, OUTPOST, TURRET, WORKER, COMBAT, VEHICLE, RESOURCE, NONE). Used with targetPriorityList.',
  'Bot inf ammo': 'Non-player units skip mag consume while firing (not 999 ammo). Player still uses normal mags.',
  armorType: 'Armor column in the damage matrix. Multipliers below show damage×armor for this type.',
  preferredRange: 'AI preferred fight distance band (closer / mid / far) for this unit.',
  skills: 'Skill ids granted to this unit/placeable (passive, activatable, Generate, Produce).',
  startingLoadout: 'Starting inventory rows. Cap 6 without Backpack; backpack unlocks bonus slots.',
  currentSlot: 'Which loadout slot index is held/active first when the unit appears.',
  weaponId: 'Legacy single gun id — mirrored from weaponMounts[0]. Prefer Weapon Mounts (Shared / Per-Mount) for Base / Turret / Vehicle.',
  fireSyncMode: 'simultaneous = all mounts fire together; staggered = offset per Pivot_turrent.',
  'Fire sync': 'simultaneous = all mounts fire together; staggered = offset per Pivot_turrent.',
  baseAimDeg: 'Rest aim angle of this mount in degrees (0 = art forward / +Y, CCW). Shown as aim ray in Live Preview.',
  'Base aim (°)': 'Rest aim angle of this mount in degrees (0 = east / +X, CCW).',
  fireArcDeg: 'Max sweep cone in degrees for this mount (360 = free). Semi-transparent in Live Preview.',
  'Fire arc (°)': 'Max sweep cone in degrees for this mount (360 = free).',
  turretTurnRate: 'Mount slew speed in rad/s toward targets inside the fire arc.',
  'Turn rate (rad/s)': 'Mount slew speed in rad/s toward targets inside the fire arc.',
  targetPriority: 'Mount target class preset (HOSTILE, CLOSEST, PLAYER, VEHICLE, STRUCTURE, …).',
  'Target priority': 'Mount target class preset (HOSTILE, CLOSEST, PLAYER, VEHICLE, STRUCTURE, …).',
  defaultWeapon: 'Fallback gun id if loadout has no weapon. Set on the Units tab loadout when possible.',
  footprint: 'Occupied size in L3 cells (64×64). Minimum 1×1. Used for place overlap.',
  w: 'Footprint width in L3 cells (1 cell = 64×64). Minimum 1. Block art scales to W×H when the SVG has a single SizeView.',
  h: 'Footprint height in L3 cells (1 cell = 64×64). Minimum 1. Block art scales to W×H when the SVG has a single SizeView.',
  iconId: 'HUD / hotbar / inventory icon from Icon_Catalog.svg. Separate from artId (world / held object art).',
  maxHp: 'Maximum hit points for this placeable template. Placed instances copy this as Max HP.',
  detectRadius: 'How far a turret/vehicle searches for targets (editor shows blocks; 1 block = 64px).',
  'Detect Rad (blocks)': 'Detect radius in blocks (1 block = 64px). Drawn as a circle gizmo in Live Preview.',
  senseRadiusPath: 'Unit detect radius in blocks (stored as path fractions for runtime sense).',
  spreadDeg: 'Weapon cone spread in degrees.',
  'Spread (°)': 'Weapon cone spread in degrees.',
  muzzleLeadSec: 'Seconds of muzzle lead before the projectile/beam appears.',
  'Muzzle lead': 'Seconds of muzzle lead before the projectile/beam appears.',
  aiRole: 'Perception / reaction role — limits how sharp the bot feels without cheating rules.',
  reactionTimeSec: 'Delay before the bot reacts to new threats (seconds).',
  morale: 'Bravery 0–1. Lower morale retreats sooner when pressured.',
  fleeOnAllyCasualties: 'Retreat when nearby allies drop (morale pressure).',
  magCapacity: 'Rounds per magazine. Authored on the Weapons sheet; units only pick which weapon id to hold (Units → Loadout).',
  maxMags: 'Spare magazines carried with the weapon template (Weapons sheet). Units reference the weapon via Loadout.',
  reloadSec: 'Reload duration in seconds (Weapons sheet). Units do not override this — they hold a weapon id.',
  fireIntervalSec: 'Time between shots (Weapons sheet). Assign the weapon on Units → Loadout.',
  damage: 'Base damage before the armor matrix (Weapons sheet). Units pick the weapon id in Loadout.',
  damageType: 'Damage row in the matrix (Weapons sheet). Pair with a unit armorType to resolve final multipliers.',
  ammoTypeId: 'Ammo item consumed when firing (Weapons sheet). Units hold the weapon; ammo is weapon-defined.',
  infiniteAmmo: 'If on, this weapon/turret does not consume magazines.',
  pierceCost: 'How much pierce budget a projectile spends hitting this structure.',
  walkSolid: 'Blocks unit walking when true.',
  projectileSolid: 'Blocks projectiles when true (unless allow pass).',
  allowProjectilePass: 'Lets projectiles pass even if solid flags are set.',
  canToggle: 'Door can open/close in play.',
  Wave: 'Wave index locked to the side rail tab (wave N always equals N). Not editable here.',
  Time: 'Delay (seconds) after the wave starts before units at these spawn points appear. Advance policy (wait clear vs continuous) is under Rules → Wave advance.',
  Team: 'Team id for seats, waves, or placed instances (0 = neutral).',
  Area: 'One spawn point (map area). Add multiple points per wave — each gets the unit list.',
  'Win by waves': 'Optional win condition. When on, reaching Waves to win can end the match (see Win when).',
  'Waves to win': 'Target wave index for win-by-waves.',
  'Win when': 'CLEAR = need enemies wiped after reaching the wave. REACH = win as soon as that wave index is reached.',
  'Wave advance': 'CONTINUOUS = between-wave countdown always ticks. WAIT_CLEAR = next wave waits until current enemies are gone.',
  'Last stand': 'Secondary rule: keep playing after the defeat-condition base is destroyed.',
  'Base destroyed': 'Primary lose rule when the defeat-condition base dies.',
  Craft: 'When checked, this template can be crafted and ingredient rows are shown. Unchecked hides craft data UI.',
  Unit: 'Unit template used for this seat or wave row. Hover to preview in Trail.',
  Count: 'How many copies of that unit spawn in this wave row.',
  Art: 'Weapon SVG art group for preview and in-world draw (Weapons sheet).',
  Hold: 'Hold pose when a unit aims this weapon (Weapons sheet).',
  typeId: 'Internal placeable type tag. Not shown for Turrets in this editor.',
  armorSlot: 'TOP = hat/helmet (Asset_Top_*). VEST = body vest — vest arms draw over skin arms.',
  artId: 'World / held art group for this sheet type only (filtered — not the whole catalog). Empty = no invented art. Slot icons use iconId.',
  modelId: 'Vehicle closed model only (model.vehicle.*). Unit sheet uses model (model.unit.*).',
  previewHost: 'Live Preview host: unit = skin under gun; empty = gun only.',
  mobilityHpRatio: 'Hull HP ratio that triggers Mobility immobilized state.',
  mobilityRepairChance: 'Deterministic wrench repair success chance (0–1).',
  brokenClearSec: 'Seconds before a Broken wreck is cleared from the match.',
  driverProtection: 'Pierce/explosion bleed to driver while mounted (absorbRatio, allowPierce, explosionFactor).',
  startUnitDriven: 'Unit template that starts seated as driver (Driven). Empty = Nature/Empty.',
  bulletArtId: 'Projectile tracer art (Bullet_* from ItemHold) for this weapon only.',
  shotFrameArtId: 'Muzzle/shot frame art (Weapon_Turrent_*_Frame_shot) for this weapon.',
  'Defense (Resist %)': 'Extra damage reduction after Damage × Armor Matrix (Final = Base × Matrix × (1 − Resist%/100)).',
  resistPercent: 'Extra damage reduction after Damage × Armor Matrix (Final = Base × Matrix × (1 − Resist%/100)).',
};

/** Append damage×armor multipliers for an armor column. */
export function armorMatrixHelpLine(doc, armorName) {
  if (!doc || !armorName) return '';
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix || typeof matrix !== 'object') return '';
  const parts = [];
  const rows = Object.keys(matrix);
  for (let i = 0; i < rows.length; i++) {
    const row = matrix[rows[i]];
    if (!row || typeof row !== 'object') continue;
    if (row[armorName] == null) continue;
    parts.push(toReadableLabel(rows[i]) + '=' + row[armorName]);
  }
  if (!parts.length) return '';
  return ' Values vs this armor: ' + parts.join(', ') + '.';
}

export function getFieldHelp(key, doc, currentValue) {
  if (!key) return '';
  const raw = String(key);
  let text = '';
  if (FIELD_HELP[raw]) text = FIELD_HELP[raw];
  else {
    const readable = toReadableLabel(raw);
    if (FIELD_HELP[readable]) text = FIELD_HELP[readable];
    else text = readable ? readable + ' — settings field for this record.' : '';
  }
  if ((raw === 'armorType' || toReadableLabel(raw) === 'Armor') && doc) {
    const armor = currentValue || '';
    text += armorMatrixHelpLine(doc, armor);
  }
  return text;
}

export function toReadableLabel(str) {
  if (!str) return '';
  const s = String(str);
  const dict = {
    DESTROY_BASE: 'Destroy Base',
    ELIMINATE_PLAYER: 'Eliminate Player',
    SURVIVE_RETREAT: 'Survive / Retreat',
    SEEK_HEAL_POINT: 'Seek Heal Point',
    REGROUP_ALLIES: 'Regroup Allies',
    BLOCK_TURRET: 'Turret',
    BLOCK_BASE: 'Base',
    MAGAZINE: 'Magazine',
    INDIVIDUAL_SHELL: 'Shell',
    PROJECTILE_RAYCAST: 'Raycast',
    MELEE_OBJECT: 'Melee',
    EXPLOSION: 'Explosion',
    Explosion: 'Explosion',
    BULLET: 'Bullet',
    Bullet: 'Bullet',
    LAZER: 'Laser',
    Lazer: 'Laser',
    DEFAULT: 'Default',
    Default: 'Default',
    MELEE_SWING: 'Melee Swing',
    TAUNT_PULSE: 'Taunt Pulse',
    SPEED_BOOST: 'Speed Boost',
    SHIELD_OVERCHARGE: 'Shield Overcharge',
    HEAL_SELF: 'Heal Self',
    PASS_THROUGH: 'Pass Through',
    HEAL_RADIUS: 'Heal Radius',
    MEDIUM: 'Medium',
    CLOSE: 'Close',
    LONG: 'Long',
    ENEMY: 'Enemy',
    FRIENDLY: 'Friendly',
    id: 'ID',
    label: 'Label',
    color: 'Color',
    model: 'Model',
    hpRange: 'HP Range',
    startingLoadout: 'Loadout',
    skills: 'Skills',
    currentSlot: 'Slot',
    armorType: 'Armor',
    speed: 'Speed',
    behaviorFlags: 'Behavior',
    allowedGoals: 'Goals',
    targetPriorityList: 'Priorities',
    retreatHpRatio: 'Retreat HP',
    preferredRange: 'Range',
    canRegroup: 'Regroup',
    damageType: 'Dmg Type',
    reloadType: 'Reload',
    targetFaction: 'Faction',
    ammoTypeId: 'Ammo ID',
    baseDamage: 'Damage',
    cooldownSec: 'Cooldown',
    bulletSpeedPxSec: 'Bullet Spd',
    explosionRadius: 'Exp Radius',
    explosionDamage: 'Exp Dmg',
    magCapacity: 'Mag Cap',
    maxMags: 'Max Mags',
    reloadSec: 'Reload (s)',
    spreadDeg: 'Spread',
    maxDistancePath: 'Max Range',
    aiFireRangePath: 'AI Range',
    muzzleLeadSec: 'Muzzle Lead',
    projectileRadius: 'Proj Rad',
    pierceUnits: 'Pierce',
    pelletCount: 'Pellets',
    burstCount: 'Burst',
    burstIntervalSec: 'Burst Gap',
    beamDurationSec: 'Beam (s)',
    infiniteAmmo: 'Inf Ammo',
    harvestDamage: 'Harvest Dmg',
    structureDamage: 'Struct Dmg',
    repairAmount: 'Repair',
    activeDurationSec: 'Active (s)',
    castTimeSec: 'Cast (s)',
    toolTier: 'Tier',
    meleeRole: 'Role',
    maxStack: 'Max Stack',
    damageReduction: 'Dmg Reduct',
    armorSlot: 'Armor Slot',
    artId: 'Art Id',
    iconId: 'Icon Id',
    modelId: 'Model Id',
    mobilityHpRatio: 'Mobility HP %',
    mobilityRepairChance: 'Repair Chance',
    brokenClearSec: 'Broken Clear Sec',
    driverProtection: 'Driver Protect',
    startUnitDriven: 'Start Unit Driven',
    bulletArtId: 'Bullet Art',
    shotFrameArtId: 'Shot Frame',
    previewHost: 'Preview Host',
    markerColor: 'Marker',
    shieldMaxHp: 'Shield HP',
    shieldRadius: 'Radius',
    shieldOffset: 'Offset',
    shieldPierceCost: 'Pierce Cost',
    shieldAbsorbRatio: 'Absorb',
    shieldRegenPerSec: 'Regen/s',
    backpackTier: 'Tier',
    backpackBonusSlots: 'Bonus Slots',
    walkSolid: 'Walk Solid',
    projectileSolid: 'Proj Solid',
    allowProjectilePass: 'Pass Shot',
    pierceCost: 'Pierce Cost',
    detectRadius: 'Detect Rad (blocks)',
    senseRadiusPath: 'Detect Rad (blocks)',
    aiRole: 'AI Role',
    reactionTimeSec: 'Reaction (s)',
    morale: 'Morale',
    fleeOnAllyCasualties: 'Flee On Ally Casualties',
    castRangeBlocks: 'Cast Range (blocks)',
    effectRadiusBlocks: 'Effect Radius (blocks)',
    castTimeSec: 'Cast Time (s)',
    cooldownSec: 'Cooldown (s)',
    durationSec: 'Duration (s)',
    power: 'Power / Value',
    targetType: 'Target Type',
    effectType: 'Effect Type',
    priorityScore: 'Priority',
    priorityEnum: 'Priority Class',
    generatorList: 'Gen List',
    genRate: 'Gen Rate',
    canToggle: 'Toggle',
    skillId: 'Skill',
    skills: 'Skills',
    activeSkills: 'Skills',
    typeId: 'Type ID',
    weaponId: 'Weapon',
    footprint: 'Size',
    w: 'Size W',
    h: 'Size H',
    // Never surface as "Tile" in Skills / forms.
    tile: 'Size',
    Tile: 'Size',
  };
  if (dict[s]) return dict[s];

  if (s.indexOf('_') >= 0 || /^[A-Z0-9-]+$/.test(s)) return formatCatalogId(s);
  return s
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

function helpCtxOf(ctx, getValue, warn) {
  return {
    doc: ctx && ctx.getDoc ? ctx.getDoc() : null,
    getValue: typeof getValue === 'function' ? getValue : () => '',
    warn: !!warn,
  };
}

/** Cross-sheet pointers — Trail help uses warn (red) so authors know stats live elsewhere. */
const CROSS_SHEET_HELP = {
  weaponId: true,
  defaultWeapon: true,
  ammoTypeId: true,
  skillId: true,
  skills: true,
  activeSkills: true,
};

function field(label, control, kind, helpCtx) {
  const wrap = document.createElement('label');
  if (kind) wrap.className = kind;
  if (label) {
    const titleSpan = document.createElement('span');
    titleSpan.className = 'editor-field-label';
    titleSpan.textContent = toReadableLabel(label);
    wrap.appendChild(titleSpan);
  }
  const resolveHelp = () => {
    const value = helpCtx && typeof helpCtx.getValue === 'function' ? helpCtx.getValue() : '';
    const doc = helpCtx && helpCtx.doc ? helpCtx.doc : null;
    return getFieldHelp(label, doc, value);
  };
  const help = resolveHelp();
  if (help) {
    wrap.dataset.fieldHelp = help;
    wrap.dataset.tooltipText = help;
    attachTooltip(wrap, resolveHelp);
    wrap.addEventListener('pointerenter', () => {
      const next = resolveHelp();
      const warn =
        (helpCtx && helpCtx.warn) ||
        CROSS_SHEET_HELP[label] ||
        CROSS_SHEET_HELP[String(label || '')];
      if (typeof window.__editorSetFieldHelp === 'function') {
        window.__editorSetFieldHelp(next, { warn: !!warn });
      }
    });
    wrap.addEventListener('pointerleave', () => {
      if (typeof window.__editorClearFieldHelp === 'function') {
        window.__editorClearFieldHelp();
      }
    });
  }
  wrap.appendChild(control);
  return wrap;
}

export function appendDivider(parent) {
  const hr = document.createElement('hr');
  hr.className = 'editor-divider is-full-row';
  parent.appendChild(hr);
  return hr;
}

export function appendSectionTitle(parent, text) {
  const heading = document.createElement('p');
  heading.className = 'editor-section-title is-full-row';
  heading.textContent = text;
  parent.appendChild(heading);
  return heading;
}

function orderedKeys(record, shape) {
  const seen = {};
  const keys = [];
  function add(key) {
    if (seen[key] || key == null) return;
    seen[key] = true;
    keys.push(key);
  }
  add('id');
  const names = Object.keys(record || {}).concat(Object.keys(shape || {}));
  for (let i = 0; i < names.length; i++) add(names[i]);
  return keys;
}

function unitFieldKeys(record, shape) {
  const allowed = [
    'id',
    'model',
    'hpRange',
    'startingLoadout',
    'skills',
    'currentSlot',
    'armorType',
    'speed',
    'priorityScore',
    'priorityEnum',
    'behaviorFlags',
    'allowedGoals',
    'targetPriorityList',
  ];
  const keys = [];
  for (let i = 0; i < allowed.length; i++) {
    const k = allowed[i];
    if (
      (record && Object.prototype.hasOwnProperty.call(record, k)) ||
      (shape && Object.prototype.hasOwnProperty.call(shape, k))
    ) {
      keys.push(k);
    }
  }
  return keys;
}

export function renderRecord(parent, record, shape, ctx) {
  renderObject(parent, record, shape, ctx, true);
}

export function blankRecord(sample) {
  return blankLike(sample);
}

function isItemRow(sample) {
  if (!sample || typeof sample !== 'object' || Array.isArray(sample)) return false;
  const keys = Object.keys(sample);
  if (keys.indexOf('itemId') < 0) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== 'itemId' && key !== 'count' && key !== 'active' && key !== 'amount' && key !== 'intervalSec') {
      return false;
    }
  }
  return true;
}

function fillSelect(select, options, value, rawText) {
  const seen = {};
  for (let i = 0; i < options.length; i++) {
    if (seen[options[i]]) continue;
    seen[options[i]] = true;
    const option = document.createElement('option');
    option.value = options[i];
    option.textContent = rawText ? String(options[i]) : toReadableLabel(options[i]);
    select.appendChild(option);
  }
  if (value && !seen[value]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = rawText ? String(value) : toReadableLabel(value);
    select.appendChild(option);
  }
  select.value = value == null ? '' : value;
}

function columnMark(text, kind) {
  const span = document.createElement('span');
  if (kind) span.className = kind;
  span.textContent = text;
  return span;
}

function lineHead(parent, cells, compact) {
  const head = document.createElement('div');
  head.className = compact ? 'editor-line is-head is-compact-head' : 'editor-line is-head';
  for (let i = 0; i < cells.length; i++) head.appendChild(columnMark(cells[i].text, cells[i].kind));
  parent.appendChild(head);
}

function itemHead(row, withRemove, opts) {
  const cells = [];
  if (opts && opts.slotNum) cells.push({ text: '#', kind: 'is-loadout-num' });
  cells.push({ text: 'Item', kind: 'is-grow' });
  if (row && 'count' in row) cells.push({ text: 'Qty', kind: 'is-short' });
  if (row && 'amount' in row) cells.push({ text: 'Amt', kind: 'is-short' });
  if (row && 'intervalSec' in row) cells.push({ text: 'Sec', kind: 'is-short' });
  if (row && 'active' in row) cells.push({ text: opts && opts.loadout ? 'Wear' : 'On', kind: 'is-check' });
  if (opts && opts.loadout) cells.push({ text: 'Held', kind: 'is-check' });
  if (withRemove !== false) cells.push({ text: '', kind: 'is-danger-slot' });
  return cells;
}

function trailKindForItemId(ctx, itemId) {
  if (!itemId) return 'object';
  if (ctx.weaponLoadout && ctx.weaponLoadout(itemId)) return 'object';
  const doc = ctx.getDoc ? ctx.getDoc() : null;
  if (doc && doc.units && doc.units[itemId]) return 'unit';
  return 'object';
}

/** Tools-style list picker so each row can fire hover preview (native <select> cannot). */
export function buildCatalogListPicker(opts) {
  const ids = Array.isArray(opts && opts.ids) ? opts.ids.slice() : [];
  let value = opts && opts.value != null ? String(opts.value) : '';
  const allowEmpty = !!(opts && opts.allowEmpty);
  const emptyLabel = (opts && opts.emptyLabel) || '(none)';
  const formatId = (opts && opts.formatId) || formatCatalogId;
  const onChange = opts && opts.onChange;
  const onHoverId = opts && opts.onHoverId;
  const onHoverEnd = opts && opts.onHoverEnd;

  const wrap = document.createElement('div');
  wrap.className = 'tool-picker editor-catalog-picker';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'tool-picker-btn';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  const menu = document.createElement('div');
  menu.className = 'tool-picker-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');

  const labelOf = (id) => (id ? formatId(id) : emptyLabel);
  const syncBtn = () => {
    const text = value ? labelOf(value) : emptyLabel;
    btn.textContent = text;
    btn.title = text;
  };
  syncBtn();

  const closeMenu = () => {
    if (menu.hidden) return;
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    if (onHoverEnd) onHoverEnd();
  };

  const fillMenu = () => {
    menu.replaceChildren();
    if (allowEmpty) {
      const blank = document.createElement('button');
      blank.type = 'button';
      blank.className = 'tool-picker-item' + (!value ? ' is-selected' : '');
      blank.setAttribute('role', 'option');
      blank.textContent = emptyLabel;
      blank.addEventListener('pointerenter', () => {
        if (onHoverEnd) onHoverEnd();
      });
      blank.addEventListener('click', (event) => {
        event.stopPropagation();
        value = '';
        syncBtn();
        closeMenu();
        if (onChange) onChange('');
      });
      menu.appendChild(blank);
    }
    for (let i = 0; i < ids.length; i++) {
      const id = String(ids[i] || '');
      if (!id) continue;
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'tool-picker-item' + (id === value ? ' is-selected' : '');
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', id === value ? 'true' : 'false');
      opt.dataset.id = id;
      opt.textContent = labelOf(id);
      opt.addEventListener('pointerenter', () => {
        if (onHoverId) onHoverId(id);
      });
      opt.addEventListener('focus', () => {
        if (onHoverId) onHoverId(id);
      });
      opt.addEventListener('click', (event) => {
        event.stopPropagation();
        value = id;
        syncBtn();
        closeMenu();
        if (onChange) onChange(id);
      });
      menu.appendChild(opt);
    }
  };

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    const opening = menu.hidden;
    document.querySelectorAll('.editor-catalog-picker .tool-picker-menu').forEach((node) => {
      if (node !== menu) {
        node.hidden = true;
        const host = node.closest('.editor-catalog-picker');
        const otherBtn = host && host.querySelector('.tool-picker-btn');
        if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
      }
    });
    if (!opening) {
      closeMenu();
      return;
    }
    fillMenu();
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    if (value && onHoverId) onHoverId(value);
  });

  // Event-driven: leave list → clear hover preview (menu stays open).
  menu.addEventListener('pointerleave', () => {
    if (onHoverEnd) onHoverEnd();
  });

  if (typeof document !== 'undefined' && !document.documentElement.dataset.editorCatalogPicker) {
    document.documentElement.dataset.editorCatalogPicker = '1';
    document.addEventListener('pointerdown', (event) => {
      const t = event.target;
      if (t && t.closest && t.closest('.editor-catalog-picker')) return;
      if (t && t.closest && t.closest('#editor-placed-tray')) return;
      document.querySelectorAll('.editor-catalog-picker .tool-picker-menu').forEach((node) => {
        if (node.hidden) return;
        node.hidden = true;
        const host = node.closest('.editor-catalog-picker');
        const otherBtn = host && host.querySelector('.tool-picker-btn');
        if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
      });
      // Outside picker: clear any hover claim (settings/tools).
      if (typeof window.__editorClearHoverPreview === 'function') {
        window.__editorClearHoverPreview();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      document.querySelectorAll('.editor-catalog-picker .tool-picker-menu').forEach((node) => {
        if (node.hidden) return;
        node.hidden = true;
        const host = node.closest('.editor-catalog-picker');
        const otherBtn = host && host.querySelector('.tool-picker-btn');
        if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
      });
      if (typeof window.__editorClearHoverPreview === 'function') {
        window.__editorClearHoverPreview();
      }
    });
  }

  wrap.appendChild(btn);
  wrap.appendChild(menu);
  wrap.getValue = () => value;
  return wrap;
}

function renderItemLine(parent, row, ctx, onRemove) {
  const line = document.createElement('div');
  line.className = ctx && ctx.loadoutWeapon
    ? 'editor-line is-compact-row editor-loadout-row'
    : 'editor-line is-compact-row';
  // Loadout slot number — maps 1:1 to currentSlot so the Held radio reads clearly.
  if (ctx && ctx.loadoutHeld && typeof ctx.loadoutHeld.index === 'number') {
    const num = document.createElement('span');
    num.className = 'editor-loadout-num';
    num.textContent = String(ctx.loadoutHeld.index + 1);
    num.title = 'Slot ' + (ctx.loadoutHeld.index + 1);
    line.appendChild(num);
  }
  // startingLoadout: weapons sheet + items (always), not only after a weapon is already picked.
  let choiceIds = [];
  if (ctx.loadoutWeapon && ctx.choices) {
    const seen = Object.create(null);
    const weaponIds = (ctx.choices('weaponId', row.itemId) || []).filter(Boolean);
    const itemIds = (ctx.choices('itemId', row.itemId) || []).filter(Boolean);
    for (let i = 0; i < weaponIds.length; i++) {
      const id = weaponIds[i];
      if (!id || seen[id]) continue;
      seen[id] = true;
      choiceIds.push(id);
    }
    for (let i = 0; i < itemIds.length; i++) {
      const id = itemIds[i];
      if (!id || seen[id]) continue;
      seen[id] = true;
      choiceIds.push(id);
    }
  } else {
    choiceIds = (ctx.choices('itemId', row.itemId) || []).filter(Boolean);
  }
  const picker = buildCatalogListPicker({
    ids: choiceIds,
    value: row.itemId || '',
    allowEmpty: true,
    emptyLabel: '(none)',
    onHoverId: (id) => {
      if (!ctx.trailPreview || !id) return;
      ctx.trailPreview(trailKindForItemId(ctx, id), id);
    },
    onHoverEnd: () => {
      if (ctx.trailRelease) ctx.trailRelease();
    },
    onChange: (id) => {
      row.itemId = id;
      const cap = ctx.stackCap ? ctx.stackCap(row.itemId) : 0;
      if (cap > 0 && (row.count | 0) > cap) row.count = cap;
      if (ctx.loadoutWeapon && ctx.canWear) {
        if (id && ctx.canWear(id)) {
          if (row.active !== true && row.active !== false) row.active = false;
        } else {
          delete row.active;
        }
      }
      if (ctx.trailRelease) ctx.trailRelease();
      ctx.touch(true);
    },
  });
  line.appendChild(field('', picker, ctx.loadoutWeapon ? 'is-loadout-item' : 'is-grow', {
    doc: ctx.getDoc ? ctx.getDoc() : null,
    getValue: () => picker.getValue(),
  }));
  if ('count' in row) {
    const cap = ctx.stackCap ? ctx.stackCap(row.itemId) : 0;
    let count = row.count == null ? 1 : row.count | 0;
    if (count < 1) count = 1;
    if (cap > 0 && count > cap) {
      count = cap;
      row.count = cap;
    }
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    if (cap > 0) input.max = String(cap);
    if (ctx.loadoutWeapon) input.className = 'editor-loadout-qty';
    input.value = String(count);
    input.addEventListener('change', () => {
      let next = Math.max(1, input.value | 0);
      if (cap > 0) next = Math.min(cap, next);
      row.count = next;
      input.value = String(next);
      ctx.touch(false);
    });
    line.appendChild(field('', input, 'is-short'));
  }
  if ('amount' in row) {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = String(row.amount == null ? 0 : row.amount);
    input.addEventListener('change', () => {
      row.amount = Number(input.value) || 0;
      ctx.touch(false);
    });
    line.appendChild(field('', input, 'is-short'));
  }
  if ('intervalSec' in row) {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = String(row.intervalSec == null ? 0 : row.intervalSec);
    input.addEventListener('change', () => {
      row.intervalSec = Math.max(0, Number(input.value) || 0);
      ctx.touch(false);
    });
    line.appendChild(field('', input, 'is-short'));
  }
  // Vest / Helmet / Shield / Shield Energy — Wear checkbox in unit loadout.
  // Non-wearable rows show a muted dash so the column stays aligned and reads
  // as intentionally not-applicable instead of a missing field. The `active`
  // key is still only written on wearable rows.
  const wearable =
    !!(ctx.canWear && row.itemId && ctx.canWear(row.itemId));
  if (ctx.loadoutWeapon) {
    if (wearable) {
      if (row.active !== true && row.active !== false) row.active = false;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = row.active === true;
      input.title = 'Wear / active';
      input.addEventListener('change', () => {
        row.active = input.checked;
        // Structural: refresh Settings preview (vest/helm/shield On).
        ctx.touch(true);
      });
      line.appendChild(field('', input, 'is-check'));
    } else {
      if ('active' in row) delete row.active;
      const dash = document.createElement('span');
      dash.className = 'editor-loadout-nowear';
      dash.textContent = '—';
      dash.title = 'Wear applies to Vest / Helmet / Shield only';
      line.appendChild(field('', dash, 'is-check'));
    }
    // Held: this row is the one in hand at spawn (currentSlot). Wear rows and
    // empty rows cannot be held — disabled with the reason as title.
    if (ctx.loadoutHeld && typeof ctx.loadoutHeld.index === 'number') {
      const held = ctx.loadoutHeld;
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'editor-loadout-held';
      radio.checked = held.index === held.currentSlot;
      if (wearable) {
        radio.disabled = true;
        radio.title = 'Worn items are not held — pick a weapon/item row';
      } else if (!row.itemId) {
        radio.disabled = true;
        radio.title = 'Empty slot — pick an item first';
      } else {
        radio.title = 'Held at spawn (Slot ' + (held.index + 1) + ')';
      }
      radio.addEventListener('change', () => {
        if (radio.checked) held.setHeld(held.index);
      });
      line.appendChild(field('', radio, 'is-check'));
    }
  } else if ('active' in row && wearable) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = row.active === true;
    input.addEventListener('change', () => {
      row.active = input.checked;
      ctx.touch(true);
    });
    line.appendChild(field('', input, 'is-check'));
  }
  if (onRemove) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'editor-btn-danger';
    remove.textContent = '×';
    remove.title = 'Remove';
    remove.setAttribute('aria-label', 'Remove');
    remove.addEventListener('click', onRemove);
    line.appendChild(remove);
  }
  parent.appendChild(line);
}

function renderHpRange(parent, holder, ctx) {
  const raw = Array.isArray(holder.hpRange) ? holder.hpRange : [];
  const shown = [raw.length ? raw[0] : 0, raw.length > 1 ? raw[1] : 0];
  const stack = document.createElement('div');
  stack.className = 'editor-hp-range';
  const title = document.createElement('span');
  title.textContent = toReadableLabel('hpRange');
  stack.appendChild(title);
  const row = document.createElement('div');
  row.className = 'editor-hp-range-row';
  const placeholders = ['Min', 'Max'];
  for (let i = 0; i < 2; i++) {
    if (i === 1) {
      const sep = document.createElement('span');
      sep.className = 'editor-hp-range-sep';
      sep.textContent = '–';
      row.appendChild(sep);
    }
    const input = document.createElement('input');
    input.type = 'number';
    input.placeholder = placeholders[i];
    input.setAttribute('aria-label', 'HP ' + placeholders[i]);
    input.value = String(shown[i] == null ? 0 : shown[i]);
    input.addEventListener('change', () => {
      const next = Array.isArray(holder.hpRange) ? holder.hpRange.slice() : shown.slice();
      while (next.length < 2) next.push(0);
      next[i] = Number(input.value) || 0;
      holder.hpRange = next;
      input.value = String(next[i]);
      ctx.touch(false);
    });
    row.appendChild(input);
  }
  stack.appendChild(row);
  parent.appendChild(stack);
}

function hasRecordKey(record, shape, key) {
  return (
    (record && Object.prototype.hasOwnProperty.call(record, key)) ||
    (shape && Object.prototype.hasOwnProperty.call(shape, key))
  );
}

function renderUnitField(parent, record, shape, ctx, key, opts) {
  const sample = shape ? shape[key] : undefined;
  const value = record[key] === undefined ? blankLike(sample) : record[key];
  renderValue(
    parent,
    key,
    value,
    sample,
    (next) => {
      record[key] = next;
      if (key === 'model' && next === UNIT_MODEL_CUSTOM) ensureCustomUnitParts(record);
      ctx.touch(key === 'id' || key === 'model');
    },
    ctx,
    record,
    key === 'id',
    opts
  );
}

function worldSpeedToBlocks(speed) {
  const cell = L3_SIZE > 0 ? L3_SIZE : 64;
  const n = Number(speed);
  if (!isFinite(n) || n <= 0) return SPEED_BLOCKS_MIN;
  return Math.max(SPEED_BLOCKS_MIN, Math.min(SPEED_BLOCKS_MAX, n / cell));
}

function blocksToWorldSpeed(blocks) {
  const cell = L3_SIZE > 0 ? L3_SIZE : 64;
  let b = Number(blocks);
  if (!isFinite(b)) b = SPEED_BLOCKS_MIN;
  b = Math.max(SPEED_BLOCKS_MIN, Math.min(SPEED_BLOCKS_MAX, b));
  return b * cell;
}

function clampPriority(raw) {
  const n = Number(raw);
  if (!isFinite(n)) return 5;
  return Math.max(PRIORITY_MIN, Math.min(PRIORITY_MAX, Math.round(n)));
}

function ownKey(record, key) {
  return !!(record && Object.prototype.hasOwnProperty.call(record, key));
}

function ensureAiBehaviorData(record) {
  ensureUnitAiFields(record);
}

function appendAiNumberField(parent, label, value, opts, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-ai-field' + (opts && opts.short ? ' is-short' : '');
  wrap.textContent = label;
  const input = document.createElement('input');
  input.type = 'number';
  if (opts && opts.min != null) input.min = String(opts.min);
  if (opts && opts.max != null) input.max = String(opts.max);
  input.step = opts && opts.step != null ? String(opts.step) : 'any';
  input.value = String(value);
  input.addEventListener('change', () => onChange(Number(input.value)));
  wrap.appendChild(input);
  parent.appendChild(wrap);
  return input;
}

function appendAiSelect(parent, label, options, value, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-ai-field is-wide';
  wrap.textContent = label;
  const select = document.createElement('select');
  for (let i = 0; i < options.length; i++) {
    const option = document.createElement('option');
    option.value = options[i];
    option.textContent = options[i];
    select.appendChild(option);
  }
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  wrap.appendChild(select);
  parent.appendChild(wrap);
  return select;
}

function appendAiCheckbox(parent, label, checked, onChange) {
  const wrap = document.createElement('label');
  wrap.className = 'editor-ai-check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !!checked;
  input.addEventListener('change', () => onChange(input.checked));
  wrap.appendChild(input);
  wrap.appendChild(document.createTextNode(' ' + label));
  parent.appendChild(wrap);
  return input;
}

function renderAiGoalsEditor(parent, record, onStructural) {
  record.allowedGoals = normalizeAllowedGoalsList(record.allowedGoals);
  const list = record.allowedGoals;
  const block = document.createElement('div');
  block.className = 'editor-ai-goals is-full-row';
  const title = document.createElement('p');
  title.className = 'editor-section-title';
  title.textContent = 'Goals (priority + H*)';
  block.appendChild(title);
  const goalChoices = allGoalIds();
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    const row = document.createElement('div');
    row.className = 'editor-ai-goal-row';
    const select = document.createElement('select');
    for (let g = 0; g < goalChoices.length; g++) {
      const option = document.createElement('option');
      option.value = goalChoices[g];
      option.textContent = goalChoices[g];
      select.appendChild(option);
    }
    if (goalChoices.indexOf(entry.goalId) < 0) {
      const option = document.createElement('option');
      option.value = entry.goalId;
      option.textContent = entry.goalId;
      select.appendChild(option);
    }
    select.value = entry.goalId;
    select.addEventListener('change', () => {
      entry.goalId = select.value;
      onStructural(false);
    });
    const pri = document.createElement('input');
    pri.type = 'number';
    pri.min = '0';
    pri.max = '100';
    pri.title = 'Priority';
    pri.value = String(entry.priority);
    pri.addEventListener('change', () => {
      let n = Number(pri.value);
      if (!isFinite(n)) n = 50;
      entry.priority = Math.max(0, Math.min(100, Math.round(n)));
      pri.value = String(entry.priority);
      onStructural(false);
    });
    const resume = document.createElement('label');
    resume.className = 'editor-ai-check';
    const resumeInput = document.createElement('input');
    resumeInput.type = 'checkbox';
    resumeInput.checked = entry.resumeOnInterrupt !== false;
    resumeInput.title = 'Resume on Interrupt (History H*)';
    resumeInput.addEventListener('change', () => {
      entry.resumeOnInterrupt = resumeInput.checked;
      onStructural(false);
    });
    resume.appendChild(resumeInput);
    resume.appendChild(document.createTextNode(' Resume H*'));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'editor-btn-danger editor-btn-dark';
    remove.textContent = '×';
    remove.title = 'Remove goal';
    remove.addEventListener('click', () => {
      list.splice(i, 1);
      onStructural(true);
    });
    row.appendChild(select);
    row.appendChild(pri);
    row.appendChild(resume);
    row.appendChild(remove);
    block.appendChild(row);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'editor-btn-dark';
  add.textContent = 'Add Goal';
  add.addEventListener('click', () => {
    const used = Object.create(null);
    for (let i = 0; i < list.length; i++) used[list[i].goalId] = true;
    let pick = goalChoices[0] || 'ELIMINATE_PLAYER';
    for (let i = 0; i < goalChoices.length; i++) {
      if (!used[goalChoices[i]]) {
        pick = goalChoices[i];
        break;
      }
    }
    list.push(createDefaultGoalEntry(pick));
    onStructural(true);
  });
  block.appendChild(add);
  parent.appendChild(block);
}

function renderAiBehaviorBody(body, record, shape, ctx) {
  ensureAiBehaviorData(record);
  body.replaceChildren();
  // Settings pane: expand inline (no nested scroll). Modal keeps its own scroll host.
  const inSettings =
    !!(body.closest && body.closest('.editor-settings')) ||
    body.classList.contains('editor-ai-inline');
  const scroll = document.createElement('div');
  if (!inSettings) scroll.className = 'editor-matrix-scroll';
  const wrap = document.createElement('div');
  wrap.className = 'editor-fields editor-ai-panel' + (inSettings ? '' : ' is-full-row');

  const refresh = (structural) => {
    // Self-remount AI body; soft-touch so Extended modal is not wiped.
    if (structural) renderAiBehaviorBody(body, record, shape, ctx);
    if (ctx && ctx.touch) ctx.touch(false);
  };

  const subLabel = (text) => {
    const p = document.createElement('p');
    p.className = 'editor-ai-sublabel';
    p.textContent = text;
    wrap.appendChild(p);
  };

  subLabel('Role & Perception');
  const roleGrid = document.createElement('div');
  roleGrid.className = 'editor-ai-grid';
  appendAiSelect(roleGrid, 'AI Role', AI_ROLES.slice(), record.aiRole || 'Grunt', (next) => {
    record.aiRole = next;
    refresh(false);
  });
  appendAiNumberField(
    roleGrid,
    'Reaction Time (s)',
    record.reactionTimeSec,
    { short: true, min: 0, max: 3, step: 0.05 },
    (n) => {
      record.reactionTimeSec = isFinite(n) ? Math.max(0, n) : 0.35;
      refresh(false);
    }
  );
  wrap.appendChild(roleGrid);

  const archRow = document.createElement('div');
  archRow.className = 'editor-ai-grid';
  const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
  if (doc && (!doc.aiTemplates || typeof doc.aiTemplates !== 'object')) {
    doc.aiTemplates = {};
  }
  const customKeys = doc && doc.aiTemplates ? Object.keys(doc.aiTemplates) : [];
  const archKeys = Object.keys(AI_ARCHETYPES).concat(
    customKeys.filter((k) => !AI_ARCHETYPES[k])
  );
  appendAiSelect(archRow, 'Apply Archetype Template', archKeys, archKeys[0], () => {});
  const applyArch = document.createElement('button');
  applyArch.type = 'button';
  applyArch.className = 'editor-btn-dark';
  applyArch.textContent = 'Apply Template';
  applyArch.title = 'Stamp archetype values onto this unit (not locked — edit freely after)';
  applyArch.addEventListener('click', () => {
    const select = archRow.querySelector('select');
    const key = select && select.value;
    if (key && doc && doc.aiTemplates && doc.aiTemplates[key] && !AI_ARCHETYPES[key]) {
      const tpl = doc.aiTemplates[key];
      record.aiRole = tpl.role || record.aiRole;
      if (tpl.reactionTimeSec != null) record.reactionTimeSec = tpl.reactionTimeSec;
      if (tpl.morale != null) record.morale = tpl.morale;
      if (tpl.fleeOnAllyCasualties != null) {
        record.fleeOnAllyCasualties = !!tpl.fleeOnAllyCasualties;
      }
      if (Array.isArray(tpl.allowedGoals)) {
        record.allowedGoals = JSON.parse(JSON.stringify(tpl.allowedGoals));
      }
      if (tpl.behaviorFlags && typeof tpl.behaviorFlags === 'object') {
        record.behaviorFlags = Object.assign({}, tpl.behaviorFlags);
      }
    } else {
      applyAiArchetype(record, key);
    }
    refresh(true);
  });
  archRow.appendChild(applyArch);
  const saveArch = document.createElement('button');
  saveArch.type = 'button';
  saveArch.className = 'editor-btn-dark';
  saveArch.textContent = 'Save as Template';
  saveArch.title = 'Store current AI values on this map (doc.aiTemplates)';
  saveArch.addEventListener('click', async () => {
    if (!doc) return;
    if (!doc.aiTemplates || typeof doc.aiTemplates !== 'object') doc.aiTemplates = {};
    let name = record.aiRole || 'Custom';
    if (ctx && typeof ctx.prompt === 'function') {
      name = await ctx.prompt('Template name', name, { title: 'Save AI Template' });
    }
    if (!name || !String(name).trim()) return;
    const id = String(name).trim().replace(/\s+/g, '_');
    doc.aiTemplates[id] = {
      role: record.aiRole || 'Grunt',
      reactionTimeSec: record.reactionTimeSec,
      morale: record.morale,
      fleeOnAllyCasualties: !!record.fleeOnAllyCasualties,
      allowedGoals: JSON.parse(JSON.stringify(record.allowedGoals || [])),
      behaviorFlags: Object.assign({}, record.behaviorFlags || {}),
    };
    if (ctx.touch) ctx.touch(true);
    refresh(true);
  });
  archRow.appendChild(saveArch);
  wrap.appendChild(archRow);

  appendDivider(wrap);
  subLabel('Morale & Behavior');
  const moraleGrid = document.createElement('div');
  moraleGrid.className = 'editor-ai-grid';
  appendAiNumberField(
    moraleGrid,
    'Morale / Bravery (0–1)',
    record.morale,
    { short: true, min: 0, max: 1, step: 0.05 },
    (n) => {
      record.morale = Math.max(0, Math.min(1, isFinite(n) ? n : 0.55));
      refresh(false);
    }
  );
  const checkRow = document.createElement('div');
  checkRow.className = 'editor-ai-checks';
  appendAiCheckbox(checkRow, 'Flee On Ally Casualties', record.fleeOnAllyCasualties, (v) => {
    record.fleeOnAllyCasualties = v;
    refresh(false);
  });
  moraleGrid.appendChild(checkRow);
  wrap.appendChild(moraleGrid);

  appendDivider(wrap);
  renderAiGoalsEditor(wrap, record, refresh);

  appendDivider(wrap);
  const flagsBlock = document.createElement('div');
  flagsBlock.className = 'editor-ai-flags is-full-row';
  const flagsTitle = document.createElement('p');
  flagsTitle.className = 'editor-ai-sublabel';
  flagsTitle.textContent = 'Behavior Flags';
  flagsBlock.appendChild(flagsTitle);
  const flags = record.behaviorFlags;
  const flagGrid = document.createElement('div');
  flagGrid.className = 'editor-ai-grid';
  appendAiNumberField(
    flagGrid,
    'Retreat HP',
    flags.retreatHpRatio,
    { short: true, min: 0, max: 1, step: 0.05 },
    (n) => {
      flags.retreatHpRatio = Math.max(0, Math.min(1, isFinite(n) ? n : 0.25));
      refresh(false);
    }
  );
  appendAiSelect(
    flagGrid,
    'Range',
    ['CLOSE', 'MEDIUM', 'LONG_RANGE'],
    flags.preferredRange || 'MEDIUM',
    (next) => {
      flags.preferredRange = next;
      refresh(false);
    }
  );
  flagsBlock.appendChild(flagGrid);
  const flagChecks = document.createElement('div');
  flagChecks.className = 'editor-ai-checks';
  appendAiCheckbox(flagChecks, 'Regroup', flags.canRegroup, (v) => {
    flags.canRegroup = v;
    refresh(false);
  });
  appendAiCheckbox(flagChecks, 'Relentless', flags.relentless, (v) => {
    flags.relentless = v;
    refresh(false);
  });
  appendAiCheckbox(flagChecks, 'Flee On Approach', flags.fleeOnApproach, (v) => {
    flags.fleeOnApproach = v;
    refresh(false);
  });
  appendAiCheckbox(flagChecks, 'Ignore Non Path Obstacles', flags.ignoreNonPathObstacles, (v) => {
    flags.ignoreNonPathObstacles = v;
    refresh(false);
  });
  flagsBlock.appendChild(flagChecks);
  wrap.appendChild(flagsBlock);

  appendDivider(wrap);
  subLabel('Target Priority');
  renderUnitField(wrap, record, shape, ctx, 'targetPriorityList');

  if (inSettings) {
    body.appendChild(wrap);
  } else {
    scroll.appendChild(wrap);
    body.appendChild(scroll);
  }
}

/** Open AI & Behavior in the shared editor modal (same pattern as Damage Matrix). */
function openAiBehaviorModal(record, shape, ctx) {
  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  const title = modal && modal.querySelector('h2');
  if (!modal || !body) return;
  ensureAiBehaviorData(record);
  if (title) {
    title.dataset.prevTitle = title.textContent || '';
    title.textContent = 'AI & Behavior';
  }
  renderAiBehaviorBody(body, record, shape, ctx);
  modal.hidden = false;
  const restore = () => {
    if (title && title.dataset.prevTitle != null) {
      title.textContent = title.dataset.prevTitle;
      delete title.dataset.prevTitle;
    }
    modal.hidden = true;
  };
  const done = document.getElementById('editor-matrix-done');
  const close = document.getElementById('editor-matrix-close');
  if (done) {
    done.onclick = () => {
      restore();
      if (ctx && ctx.touch) ctx.touch();
    };
  }
  if (close) close.onclick = restore;
}

function renderAiBehaviorPanel(parent, record, shape, ctx) {
  // Always expand AI & Behavior inline (Objects + Map tray) — never modal-only.
  appendCollapsible(
    parent,
    'AI & Behavior',
    (body) => {
      const host = document.createElement('div');
      host.className = 'editor-ai-inline';
      body.appendChild(host);
      renderAiBehaviorBody(host, record, shape, ctx);
    },
    true
  );
}

/** Drop legacy Unit keys that still hang on old map sheets. */
function migrateUnitRecord(record) {
  if (!record) return;
  if (Array.isArray(record.activeSkills) && !Array.isArray(record.skills)) {
    record.skills = record.activeSkills.slice();
  }
  if (ownKey(record, 'activeSkills')) delete record.activeSkills;
  if (!record.model || typeof record.model !== 'string') {
    record.model = 'model.unit.default_1';
  }
  // Always ensure General identity fields exist (legacy Player sheets omit some).
  if (typeof record.label !== 'string') record.label = record.id || '';
  if (typeof record.color !== 'string' || !record.color) record.color = '#c8c0b0';
  if (typeof record.iconId !== 'string') record.iconId = '';
  if (record.maxHp == null && !Array.isArray(record.hpRange)) record.maxHp = 100;
  if (typeof record.armorType !== 'string' || !record.armorType) record.armorType = 'DEFAULT';
  if (record.priorityScore == null || !isFinite(Number(record.priorityScore))) {
    record.priorityScore = UNIT_SCHEMA_DEFAULTS.priorityScore;
  }
  if (typeof record.priorityEnum !== 'string' || !record.priorityEnum) {
    record.priorityEnum = UNIT_SCHEMA_DEFAULTS.priorityEnum;
  }
  if (!Array.isArray(record.startingLoadout)) record.startingLoadout = [];
  if (record.currentSlot == null) record.currentSlot = 0;
  if (!Array.isArray(record.skills)) record.skills = [];
  if (!Array.isArray(record.drops)) {
    record.drops = Array.isArray(record.loot) ? record.loot.slice() : [];
  }
  if (record.model === UNIT_MODEL_CUSTOM) ensureCustomUnitParts(record);
  // Strip obsolete one-off keys that confused old Settings layouts.
  const drop = [
    'weapon',
    'heldWeapon',
    'armorId',
    'vestId',
    'helmetId',
    'wearIds',
  ];
  for (let i = 0; i < drop.length; i++) {
    if (ownKey(record, drop[i])) delete record[drop[i]];
  }
}

/** Live remount hook while Unit Extended Settings modal is open. */
let unitExtendedRemount = null;

/**
 * Call from side Quick Inspector after field edits so the open Extended modal
 * (and its preview) stay in sync without a full panel rebuild.
 */
export function syncUnitExtendedIfOpen(opts) {
  if (typeof unitExtendedRemount === 'function') {
    unitExtendedRemount(opts || {});
  }
}

function refreshUnitComposePreview(record, ctx, boxEl) {
  if (!boxEl) return;
  if (ctx && typeof ctx.mountUnitPreview === 'function') {
    ctx.mountUnitPreview(record, boxEl);
    return;
  }
  boxEl.replaceChildren();
  const swatch = document.createElement('div');
  swatch.className = 'editor-preview-swatch';
  swatch.style.background = '#2a3038';
  boxEl.appendChild(swatch);
}

/** Sync side Settings preview box with the same record (live). */
function syncSideUnitPreview(record, ctx) {
  if (!ctx || typeof ctx.mountUnitPreview !== 'function' || !record) return;
  const settingsBox = document.querySelector(
    '.editor-settings .editor-preview-box'
  );
  if (settingsBox) ctx.mountUnitPreview(record, settingsBox);
}

/** Remount compact side inspector while Extended modal stays open. */
function syncSideUnitQuickForm(record, shape, ctx) {
  const host = document.querySelector('.editor-settings .editor-unit-quick-host');
  if (!host || !record) return;
  host.replaceChildren();
  const quickCtx = Object.assign({}, ctx, {
    unitLayout: true,
    unitQuick: true,
    unitExtendedHost: false,
  });
  renderUnitQuickInspector(host, record, shape, quickCtx);
}

function renderLayerArtList(td, record, listKey, singleKey, ids, ctx, onPartChange) {
  ensureCustomUnitParts(record);
  if (!Array.isArray(record[listKey])) record[listKey] = [];
  const host = document.createElement('div');
  host.className = 'editor-layer-art-list';
  const rebuild = () => {
    host.replaceChildren();
    const list = record[listKey];
    for (let i = 0; i < list.length; i++) {
      const row = document.createElement('div');
      row.className = 'editor-line is-compact-row';
      const idx = i;
      const picker = buildCatalogListPicker({
        ids,
        value: list[idx] || '',
        allowEmpty: true,
        emptyLabel: '(none)',
        formatId: (id) => id,
        onChange: (id) => {
          list[idx] = id || '';
          record[singleKey] = list[0] || '';
          if (typeof onPartChange === 'function') onPartChange();
          if (ctx && ctx.touch) ctx.touch(false);
        },
        onHoverId: (id) => {
          if (!ctx || !ctx.trailPreview || !id) return;
          ctx.trailPreview('artGroup', id);
        },
        onHoverEnd: () => {
          if (ctx && ctx.trailRelease) ctx.trailRelease();
        },
      });
      const grow = document.createElement('div');
      grow.className = 'is-grow';
      grow.appendChild(picker);
      row.appendChild(grow);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'editor-btn-danger';
      remove.textContent = '×';
      remove.title = 'Remove layer';
      remove.addEventListener('click', () => {
        list.splice(idx, 1);
        record[singleKey] = list[0] || '';
        rebuild();
        if (typeof onPartChange === 'function') onPartChange();
        if (ctx && ctx.touch) ctx.touch(true);
      });
      row.appendChild(remove);
      host.appendChild(row);
    }
    if (list.length < 3) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'editor-list-add';
      add.textContent = '+ Layer';
      add.addEventListener('click', () => {
        list.push(ids[0] || '');
        record[singleKey] = list[0] || '';
        rebuild();
        if (typeof onPartChange === 'function') onPartChange();
        if (ctx && ctx.touch) ctx.touch(true);
      });
      host.appendChild(add);
    }
  };
  rebuild();
  td.appendChild(host);
}

/**
 * Custom Parts table on Template_PlaceHold (Body / Arm / Eye / Top / Bottom).
 * Top/Bottom support up to 3 ordered overlapping layers.
 */
function renderCustomUnitPartsSection(parent, record, ctx, onPartChange) {
  ensureCustomUnitParts(record);
  appendDivider(parent);
  appendSectionTitle(parent, 'Custom Parts (Template_PlaceHold)');
  const table = document.createElement('table');
  table.className = 'editor-custom-unit-table';
  const thead = document.createElement('thead');
  thead.innerHTML = '<tr><th>Slot</th><th>Asset</th></tr>';
  table.appendChild(thead);
  const tbody = document.createElement('tbody');
  for (let i = 0; i < CUSTOM_UNIT_ASSET_SLOTS.length; i++) {
    const slot = CUSTOM_UNIT_ASSET_SLOTS[i];
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = slot.label;
    if (slot.hint) th.title = slot.hint;
    tr.appendChild(th);
    const td = document.createElement('td');
    const ids = Array.isArray(slot.ids) ? slot.ids.slice() : [];
    if (slot.key === 'topArtId') {
      renderLayerArtList(td, record, 'topArtIds', 'topArtId', ids, ctx, onPartChange);
    } else if (slot.key === 'bottomArtId') {
      renderLayerArtList(td, record, 'bottomArtIds', 'bottomArtId', ids, ctx, onPartChange);
    } else {
      const picker = buildCatalogListPicker({
        ids,
        value: record[slot.key] || '',
        allowEmpty: !slot.required,
        emptyLabel: '(none)',
        formatId: (id) => id,
        onChange: (id) => {
          record[slot.key] = id || '';
          if (typeof onPartChange === 'function') onPartChange();
          if (ctx && ctx.touch) ctx.touch(false);
        },
        onHoverId: (id) => {
          if (!ctx || !ctx.trailPreview || !id) return;
          ctx.trailPreview('artGroup', id);
        },
        onHoverEnd: () => {
          if (ctx && ctx.trailRelease) ctx.trailRelease();
        },
      });
      td.appendChild(picker);
    }
    tr.appendChild(td);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  parent.appendChild(table);
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent =
    'Body / Arm / Eye / Top(≤3) / Bottom(≤3) snap onto Template_PlaceHold. Switching Model presets clears stale custom override in compose.';
  parent.appendChild(note);
}

/**
 * Side `.editor-settings` Pre-setting / Quick Inspector (compact).
 * Full Identity / Stats / Loadout / Resist / Skills / AI / Custom Parts live in Extended modal.
 */
function renderUnitQuickInspector(parent, record, shape, ctx) {
  migrateUnitRecord(record);
  ensureUnitAiFields(record);

  const banner = document.createElement('p');
  banner.className = 'editor-note editor-unit-quick-banner is-full-row';
  banner.textContent =
    'Quick Inspector — use Objects mode for the full workspace form.';
  parent.appendChild(banner);

  appendSectionTitle(parent, 'General');
  {
    const idRow = document.createElement('div');
    idRow.className = 'editor-general-grid editor-engage-general';
    if (ownKey(record, 'id') || hasRecordKey(record, shape, 'id')) {
      renderUnitField(idRow, record, shape, ctx, 'id', { identity: true });
    }
    if (ownKey(record, 'model')) {
      renderUnitField(idRow, record, shape, ctx, 'model', { identity: true });
    }
    parent.appendChild(idRow);
  }
  if (ownKey(record, 'hpRange') && Array.isArray(record.hpRange)) {
    const lo = Number(record.hpRange[0]);
    const hi = Number(record.hpRange[1]);
    if (!(lo > 0) && !(hi > 0)) record.hpRange = [100, 100];
    renderUnitField(parent, record, shape, ctx, 'hpRange');
  } else if (ownKey(record, 'maxHp')) {
    if (!(Number(record.maxHp) > 0)) record.maxHp = 100;
    renderUnitField(parent, record, shape, ctx, 'maxHp', { fullWidth: true, minVal: 1 });
  }
  const hasArmorQuick = ownKey(record, 'armorType');
  if (hasArmorQuick) {
    renderUnitField(parent, record, shape, ctx, 'armorType', { fullWidth: true });
  }

  appendDivider(parent);
  appendSectionTitle(parent, 'Stats');
  const hasSpeed = ownKey(record, 'speed');
  if (hasSpeed && !(Number(record.speed) > 0)) {
    record.speed = blocksToWorldSpeed(3.125);
  }
  if (hasSpeed) {
    renderUnitField(parent, record, shape, ctx, 'speed', { fullWidth: true });
  }
  if (!ownKey(record, 'priorityScore')) record.priorityScore = 5;
  renderUnitField(parent, record, shape, ctx, 'priorityScore', { fullWidth: true });

  if (ownKey(record, 'startingLoadout')) {
    appendDivider(parent);
    appendSectionTitle(parent, 'Loadout (quick)');
    if (Array.isArray(record.startingLoadout)) {
      const summary = document.createElement('p');
      summary.className = 'editor-note';
      const n = record.startingLoadout.filter((row) => row && row.itemId).length;
      summary.textContent =
        n + ' loadout item(s) — edit full list in Extended Settings.';
      parent.appendChild(summary);
    }
  }

  appendDivider(parent);
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'editor-btn-dark';
  openBtn.textContent = 'Open Extended Settings…';
  openBtn.title = 'Full Unit form: Combat, Resist, Skills, AI, Custom Parts';
  openBtn.addEventListener('click', () => openUnitFullSettingsOverlay(record, ctx));
  parent.appendChild(openBtn);
}

/**
 * Centered Unit Extended Settings — full unit form (not Custom-only).
 * Side `.editor-settings` stays Quick Inspector and syncs live with this modal.
 */
export function openUnitFullSettingsOverlay(record, ctx) {
  if (!record) return;
  migrateUnitRecord(record);
  ensureUnitAiFields(record);
  if (record.model === UNIT_MODEL_CUSTOM) ensureCustomUnitParts(record);

  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  const title = modal && modal.querySelector('h2');
  const done = document.getElementById('editor-matrix-done');
  const close = document.getElementById('editor-matrix-close');
  if (!modal || !body) return;
  if (title) {
    title.dataset.prevTitle = title.textContent || '';
    title.textContent = 'Unit Extended Settings · ' + (record.id || 'Unit');
  }
  if (done) {
    done.dataset.prevLabel = done.textContent || '';
    done.textContent = 'Done & Apply';
  }
  body.replaceChildren();

  const doc = ctx && typeof ctx.getDoc === 'function' ? ctx.getDoc() : null;
  const shape =
    (ctx && ctx.unitShape) ||
    (doc && doc.units ? unionShape(Object.keys(doc.units).map((k) => doc.units[k])) : record);

  const layout = document.createElement('div');
  layout.className = 'editor-unit-extended-layout';

  const previewCol = document.createElement('div');
  previewCol.className = 'editor-unit-extended-preview';
  const previewLabel = document.createElement('p');
  previewLabel.className = 'editor-note';
  previewLabel.textContent = 'Compose preview';
  previewCol.appendChild(previewLabel);
  const previewBox = document.createElement('div');
  previewBox.className = 'editor-preview-box editor-custom-unit-preview-box';
  previewCol.appendChild(previewBox);
  layout.appendChild(previewCol);

  const formCol = document.createElement('div');
  formCol.className = 'editor-unit-extended-form';
  layout.appendChild(formCol);
  body.appendChild(layout);

  const paintPreview = () => {
    refreshUnitComposePreview(record, ctx, previewBox);
    syncSideUnitPreview(record, ctx);
  };

  const baseTouch = ctx && ctx.touch ? ctx.touch.bind(ctx) : null;
  let modalCtx = null;
  const remountForm = () => {
    formCol.replaceChildren();
    renderUnitSections(formCol, record, shape, modalCtx);
  };
  modalCtx = Object.assign({}, ctx, {
    unitLayout: true,
    unitQuick: false,
    unitExtendedHost: true,
    unitShape: shape,
    touch: (structural) => {
      paintPreview();
      syncSideUnitQuickForm(record, shape, ctx);
      if (structural) remountForm();
      // Soft side sync only while modal is open (avoid full panel wipe).
      if (baseTouch) baseTouch(false);
    },
  });

  unitExtendedRemount = (opts) => {
    paintPreview();
    if (opts && opts.remountForm) remountForm();
    syncSideUnitQuickForm(record, shape, ctx);
  };

  remountForm();
  paintPreview();

  modal.hidden = false;
  const restore = () => {
    unitExtendedRemount = null;
    if (title && title.dataset.prevTitle != null) {
      title.textContent = title.dataset.prevTitle;
      delete title.dataset.prevTitle;
    }
    if (done && done.dataset.prevLabel != null) {
      done.textContent = done.dataset.prevLabel;
      delete done.dataset.prevLabel;
    }
    modal.hidden = true;
  };
  if (done) {
    done.onclick = () => {
      restore();
      if (ctx && ctx.trailRelease) ctx.trailRelease();
      if (ctx && ctx.touch) ctx.touch(true);
    };
  }
  if (close) {
    close.onclick = () => {
      restore();
      if (ctx && ctx.trailRelease) ctx.trailRelease();
      if (ctx && ctx.touch) ctx.touch(true);
    };
  }
}

/** @deprecated alias */
export function openCustomUnitAssetsModal(record, ctx) {
  openUnitFullSettingsOverlay(record, ctx);
}

function appendCollapsible(parent, title, buildFn, openByDefault) {
  const details = document.createElement('details');
  details.className = 'editor-collapse is-full-row';
  if (openByDefault) details.open = true;
  const summary = document.createElement('summary');
  summary.textContent = title;
  details.appendChild(summary);
  const body = document.createElement('div');
  body.className = 'editor-collapse-body';
  details.appendChild(body);
  buildFn(body);
  parent.appendChild(details);
  return details;
}

function resolveUnitDamageTypes(ctx) {
  if (Array.isArray(ctx && ctx.damageTypes) && ctx.damageTypes.length) {
    return ctx.damageTypes.slice();
  }
  const doc = ctx && typeof ctx.getDoc === 'function' ? ctx.getDoc() : null;
  const rulesTypes =
    doc && doc.rules && Array.isArray(doc.rules.damageTypes) ? doc.rules.damageTypes : null;
  if (rulesTypes && rulesTypes.length) return rulesTypes.slice();
  const matrix = doc && doc.damageMatrix && doc.damageMatrix.matrix;
  if (matrix && typeof matrix === 'object' && !Array.isArray(matrix)) {
    const keys = Object.keys(matrix);
    if (keys.length) return keys;
  }
  return [];
}

function renderResistFields(parent, record, ctx) {
  if (!record.resistPercent || typeof record.resistPercent !== 'object') {
    record.resistPercent = {};
  }
  const damageTypes = resolveUnitDamageTypes(ctx);
  const col = document.createElement('div');
  col.className = 'editor-resist-column is-full-row';
  if (!damageTypes.length) {
    const empty = document.createElement('p');
    empty.className = 'editor-note';
    empty.textContent = 'No damage types defined yet — add them under Rules.';
    col.appendChild(empty);
    parent.appendChild(col);
    return;
  }
  for (let i = 0; i < damageTypes.length; i++) {
    const typeName = damageTypes[i];
    if (record.resistPercent[typeName] == null) record.resistPercent[typeName] = 0;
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
      if (ctx && ctx.touch) ctx.touch(false);
    });
    cell.appendChild(input);
    col.appendChild(cell);
  }
  parent.appendChild(col);
  const resistNote = document.createElement('p');
  resistNote.className = 'editor-note';
  resistNote.textContent =
    'ลดดาเมจเพิ่มเติมจากค่าที่ผ่าน Damage × Armor Matrix แล้ว';
  parent.appendChild(resistNote);
}

function renderUnitSections(parent, record, shape, ctx) {
  migrateUnitRecord(record);
  ensureUnitAiFields(record);
  if (!Array.isArray(record.drops)) record.drops = Array.isArray(record.loot) ? record.loot.slice() : [];
  if (!ownKey(record, 'priorityScore')) {
    record.priorityScore = UNIT_SCHEMA_DEFAULTS.priorityScore;
  }
  if (!ownKey(record, 'priorityEnum')) {
    record.priorityEnum = UNIT_SCHEMA_DEFAULTS.priorityEnum;
  }
  if (!ownKey(record, 'skills') && !(ownKey(record, 'activeSkills'))) record.skills = [];

  // 1. General — shared identity / visual / targetable core (always show core fields)
  appendSectionTitle(parent, 'General');
  {
    const grid = document.createElement('div');
    grid.className = 'editor-general-grid editor-engage-general';
    renderUnitField(grid, record, shape, ctx, 'id', { identity: true });
    renderUnitField(grid, record, shape, ctx, 'label');
    renderUnitField(grid, record, shape, ctx, 'model', { identity: true });
    renderUnitField(grid, record, shape, ctx, 'iconId');
    renderUnitField(grid, record, shape, ctx, 'color');
    if (Array.isArray(record.hpRange)) {
      const lo = Number(record.hpRange[0]);
      const hi = Number(record.hpRange[1]);
      if (!(lo > 0) && !(hi > 0)) record.hpRange = [100, 100];
      renderUnitField(grid, record, shape, ctx, 'hpRange');
    } else {
      if (!(Number(record.maxHp) > 0)) record.maxHp = 100;
      renderUnitField(grid, record, shape, ctx, 'maxHp', { minVal: 1 });
    }
    renderUnitField(grid, record, shape, ctx, 'armorType');
    renderUnitField(grid, record, shape, ctx, 'priorityEnum');
    renderUnitField(grid, record, shape, ctx, 'priorityScore');
    parent.appendChild(grid);
  }
  if (record.model === UNIT_MODEL_CUSTOM) {
    renderCustomUnitPartsSection(parent, record, ctx, () => {
      if (ctx && typeof ctx.mountUnitPreview === 'function') {
        const box =
          parent.closest('.editor-unit-extended-layout') &&
          parent
            .closest('.editor-unit-extended-layout')
            .querySelector('.editor-preview-box');
        if (box) refreshUnitComposePreview(record, ctx, box);
      }
      syncSideUnitPreview(record, ctx);
    });
  }

  // 2. Defense (Resist %)
  appendDivider(parent);
  appendSectionTitle(parent, 'Defense (Resist %)');
  renderResistFields(parent, record, ctx);

  // 3. Combat, AI & Mobility — Detect + speed + loadout + AI in one section
  appendDivider(parent);
  appendSectionTitle(parent, 'Combat, AI & Mobility');
  {
    const combat = document.createElement('div');
    combat.className = 'editor-engage-combat editor-general-grid';
    const detectInput = document.createElement('input');
    detectInput.type = 'number';
    detectInput.min = '0.25';
    detectInput.max = '64';
    detectInput.step = '0.25';
    detectInput.value = String(Number(sensePathToBlocks(record.senseRadiusPath).toFixed(2)));
    detectInput.title = '1 block = ' + (BLOCK_SIZE || 64) + 'px';
    detectInput.addEventListener('change', () => {
      let b = Number(detectInput.value);
      if (!isFinite(b) || b <= 0) b = 4;
      record.senseRadiusPath = blocksToSensePath(b);
      detectInput.value = String(Number(sensePathToBlocks(record.senseRadiusPath).toFixed(2)));
      if (ctx && ctx.touch) ctx.touch(false);
    });
    combat.appendChild(
      field('Detect Rad (blocks)', detectInput, 'is-short', helpCtxOf(ctx, () => detectInput.value))
    );
    const hasSpeed = ownKey(record, 'speed');
    if (hasSpeed && !(Number(record.speed) > 0)) {
      record.speed = blocksToWorldSpeed(3.125);
    }
    if (hasSpeed) {
      renderUnitField(combat, record, shape, ctx, 'speed', { fullWidth: true });
    }
    parent.appendChild(combat);
  }
  if (ownKey(record, 'startingLoadout')) {
    const loadoutHost = document.createElement('div');
    loadoutHost.className = 'editor-engage-loadout is-full-row';
    renderUnitField(loadoutHost, record, shape, ctx, 'startingLoadout', { hideTitle: true });
    parent.appendChild(loadoutHost);
  }
  {
    const aiHost = document.createElement('div');
    aiHost.className = 'editor-ai-inline is-full-row';
    ensureAiBehaviorData(record);
    renderAiBehaviorBody(aiHost, record, shape, ctx);
    parent.appendChild(aiHost);
  }

  // 4. Skills
  appendDivider(parent);
  appendSectionTitle(parent, 'Skills');
  {
    const skillsHost = document.createElement('div');
    skillsHost.className = 'editor-engage-skills is-full-row';
    if (ownKey(record, 'activeSkills') && !ownKey(record, 'skills')) {
      renderUnitField(skillsHost, record, shape, ctx, 'activeSkills', { hideTitle: true });
    } else {
      if (!ownKey(record, 'skills')) record.skills = [];
      renderUnitField(skillsHost, record, shape, ctx, 'skills', { hideTitle: true });
    }
    parent.appendChild(skillsHost);
  }
  // 5. Drops & Economy — rendered by panels.js after the form
}

function openUnitResistModal(record, ctx) {
  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  const title = modal && modal.querySelector('h2');
  if (!modal || !body) return;
  if (title) {
    title.dataset.prevTitle = title.textContent || '';
    title.textContent = 'Resist % · ' + (record.id || 'Unit');
  }
  body.replaceChildren();
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent =
    'ลดดาเมจเพิ่มเติมจากค่าที่ผ่าน Damage × Armor Matrix แล้ว (Final = Base × Matrix × (1 − Resist%/100)).';
  body.appendChild(note);
  if (!record.resistPercent || typeof record.resistPercent !== 'object') {
    record.resistPercent = {};
  }
  const damageTypes = resolveUnitDamageTypes(ctx);
  const col = document.createElement('div');
  col.className = 'editor-resist-column';
  if (!damageTypes.length) {
    const empty = document.createElement('p');
    empty.className = 'editor-note';
    empty.textContent = 'No damage types defined yet — add them under Rules.';
    col.appendChild(empty);
  }
  for (let i = 0; i < damageTypes.length; i++) {
    const typeName = damageTypes[i];
    if (record.resistPercent[typeName] == null) record.resistPercent[typeName] = 0;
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
      if (ctx && ctx.touch) ctx.touch(false);
    });
    cell.appendChild(input);
    col.appendChild(cell);
  }
  body.appendChild(col);
  modal.hidden = false;
  const restore = () => {
    if (title && title.dataset.prevTitle != null) {
      title.textContent = title.dataset.prevTitle;
      delete title.dataset.prevTitle;
    }
    modal.hidden = true;
  };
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

function renderObject(parent, record, shape, ctx, isRoot, objOpts) {
  if (isRoot && !ctx.only && ctx.unitLayout) {
    if (ctx.unitQuick) {
      const host = document.createElement('div');
      host.className = 'editor-unit-quick-host';
      parent.appendChild(host);
      renderUnitQuickInspector(host, record, shape, ctx);
    } else {
      renderUnitSections(parent, record, shape, ctx);
    }
    return;
  }
  const keys = isRoot && ctx.only ? ctx.only : isRoot && ctx.unitLayout ? unitFieldKeys(record, shape) : orderedKeys(record, shape);
  let line = null;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!isRoot && key === 'id' && (record[key] == null || record[key] === '')) continue;
    if (key === 'active' && ctx.canWear && !ctx.canWear(record.itemId)) continue;
    // currentSlot is edited per-row (Held radio) in the loadout table — never
    // as a standalone field in the generic loop.
    if (key === 'currentSlot' && isRoot && Array.isArray(record.startingLoadout)) continue;
    const sample = shape ? shape[key] : undefined;
    const value = record[key] === undefined ? blankLike(sample) : record[key];
    const short = typeof value === 'number' || typeof value === 'boolean';
    let host = parent;
    if (short) {
      if (!line) {
        line = document.createElement('div');
        line.className = 'editor-line';
        parent.appendChild(line);
      }
      host = line;
    } else {
      line = null;
    }
    const keyOpts =
      (ctx && ctx.fieldOpts && ctx.fieldOpts[key]) || objOpts || null;
    renderValue(host, key, value, sample, (next) => {
      record[key] = next;
      if (ctx.afterField) ctx.afterField(key, next);
      const refreshArt =
        key === 'id' ||
        key === 'model' ||
        key === 'modelId' ||
        key === 'artId' ||
        key === 'bodyArtId' ||
        key === 'armArtId' ||
        key === 'eyeArtId' ||
        key === 'topArtId' ||
        key === 'bottomArtId' ||
        key === 'armorSlot' ||
        key === 'startUnitDriven' ||
        key === 'previewHost' ||
        key === 'bulletArtId' ||
        key === 'shotFrameArtId' ||
        key === 'weaponId';
      // iconId: Trail + Settings preview via trailPreview (no structural remount).
      ctx.touch(refreshArt);
    }, ctx, record, isRoot && key === 'id', keyOpts);
  }
}

function renderChoiceControl(parent, key, value, setValue, ctx) {
  const select = document.createElement('select');
  const names = ctx.choices(key, value);
  const seen = {};
  if (!value) {
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '(none)';
    select.appendChild(blank);
    seen[''] = true;
  }
  for (let i = 0; i < names.length; i++) {
    if (names[i] == null || seen[names[i]]) continue;
    seen[names[i]] = true;
    const option = document.createElement('option');
    option.value = names[i];
    option.textContent = names[i];
    select.appendChild(option);
  }
  if (value && !seen[value]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = value;
    select.appendChild(option);
  }
  select.value = value || '';
  select.addEventListener('change', () => {
    if (key === 'ammoTypeId' && !select.value) setValue(null);
    else setValue(select.value);
  });
  parent.appendChild(field(key, select, '', helpCtxOf(ctx, () => select.value)));
}

function renderValue(parent, key, value, sample, setValue, ctx, holder, isRootId, opts) {
  const fullWidth = !!(opts && opts.fullWidth);
  const identityClass = opts && opts.identity ? 'is-short is-identity' : '';
  const slotClass = opts && opts.slot ? 'is-short is-slot' : '';
  const hideTitle = !!(opts && opts.hideTitle);
  if (key === 'hpRange') {
    renderHpRange(parent, holder, ctx);
    return;
  }
  if (WEAPON_CHOICE_KEYS[key]) {
    renderChoiceControl(parent, key, value == null ? '' : String(value), setValue, ctx);
    return;
  }
  if (value == null) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = toReadableLabel(key) + ': (none)';
    parent.appendChild(note);
    return;
  }
  // Vehicle turn / accel keys must stay number inputs even if a stale string leaked in.
  const FORCE_NUMBER = {
    turnRateRadPerSec: true,
    speedBase: true,
    speedMax: true,
    accel: true,
    brake: true,
    ramSpeedMin: true,
    ramDamage: true,
    ramCooldownSec: true,
    mobilityHpRatio: true,
    mobilityRepairChance: true,
    brokenClearSec: true,
  };
  if (FORCE_NUMBER[key] && typeof value !== 'number') {
    value = Number(value);
    if (!isFinite(value)) value = 0;
    if (holder) holder[key] = value;
  }
  if (typeof value === 'number') {
    const numberClass = slotClass || (fullWidth ? '' : 'is-short');
    if (key === 'currentSlot') {
      const select = document.createElement('select');
      for (let n = 1; n <= 6; n++) {
        const option = document.createElement('option');
        option.value = String(n);
        option.textContent = String(n);
        select.appendChild(option);
      }
      const shown = Math.min(6, Math.max(1, (value | 0) + 1));
      select.value = String(shown);
      select.addEventListener('change', () => setValue((select.value | 0) - 1));
      parent.appendChild(
        field(key, select, slotClass || numberClass || 'is-short is-slot', helpCtxOf(ctx, () => select.value))
      );
      return;
    }
    if (key === 'speed' || key === 'bulletSpeedPxSec') {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = String(SPEED_BLOCKS_MIN);
      input.max = String(SPEED_BLOCKS_MAX);
      input.step = '0.01';
      const blocks = worldSpeedToBlocks(value);
      input.value = String(Number(blocks.toFixed(4)));
      input.title = 'Blocks per second (1 block = ' + (L3_SIZE || 64) + 'px)';
      input.addEventListener('change', () => {
        let b = Number(input.value);
        if (!isFinite(b) || b <= 0) b = SPEED_BLOCKS_MIN;
        b = Math.max(SPEED_BLOCKS_MIN, Math.min(SPEED_BLOCKS_MAX, b));
        input.value = String(b);
        setValue(blocksToWorldSpeed(b));
      });
      const label =
        key === 'bulletSpeedPxSec' ? 'Bullet Spd (blocks/s)' : 'Speed (blocks/s)';
      const lab = field(label, input, numberClass, helpCtxOf(ctx, () => input.value));
      parent.appendChild(lab);
      return;
    }
    if (key === 'detectRadius') {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0.25';
      input.max = '64';
      input.step = '0.25';
      const blocks = worldToBlocks(value);
      input.value = String(Number((blocks || 0).toFixed(2)));
      input.title = '1 block = ' + (BLOCK_SIZE || L3_SIZE || 64) + 'px';
      input.addEventListener('change', () => {
        let b = Number(input.value);
        if (!isFinite(b) || b < 0) b = 0;
        input.value = String(b);
        setValue(blocksToWorld(b));
      });
      parent.appendChild(
        field('Detect Rad (blocks)', input, numberClass, helpCtxOf(ctx, () => input.value))
      );
      return;
    }
    if (key === 'senseRadiusPath') {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0.25';
      input.max = '64';
      input.step = '0.25';
      input.value = String(Number(sensePathToBlocks(value).toFixed(2)));
      input.addEventListener('change', () => {
        let b = Number(input.value);
        if (!isFinite(b) || b <= 0) b = 4;
        setValue(blocksToSensePath(b));
      });
      parent.appendChild(
        field('Detect Rad (blocks)', input, numberClass, helpCtxOf(ctx, () => input.value))
      );
      return;
    }
    if (key === 'turnRateRadPerSec') {
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '0.01';
      input.min = '0';
      input.value = String(value);
      input.addEventListener('change', () => {
        let next = Number(input.value);
        if (!isFinite(next) || next < 0) next = 0;
        input.value = String(next);
        setValue(next);
      });
      parent.appendChild(field(key, input, numberClass, helpCtxOf(ctx, () => input.value)));
      return;
    }
    if (key === 'priorityScore') {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = String(PRIORITY_MIN);
      input.max = String(PRIORITY_MAX);
      input.step = '1';
      input.value = String(clampPriority(value));
      input.addEventListener('change', () => {
        const next = clampPriority(input.value);
        input.value = String(next);
        setValue(next);
      });
      parent.appendChild(field(key, input, numberClass, helpCtxOf(ctx, () => input.value)));
      return;
    }
    if (key === 'mobilityHpRatio' || key === 'mobilityRepairChance' || key === 'chance') {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.max = '1';
      input.step = '0.01';
      let shown = Number(value);
      if (!isFinite(shown)) shown = key === 'chance' ? 1 : 0;
      shown = Math.max(0, Math.min(1, shown));
      input.value = String(shown);
      input.addEventListener('change', () => {
        let next = Number(input.value);
        if (!isFinite(next)) next = 0;
        next = Math.max(0, Math.min(1, next));
        input.value = String(next);
        setValue(next);
      });
      parent.appendChild(field(key, input, numberClass, helpCtxOf(ctx, () => input.value)));
      return;
    }
    if (key === 'maxStack' && ctx.lockMaxStack) {
      if (holder && holder.maxStack !== 1) holder.maxStack = 1;
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '1';
      input.max = '1';
      input.value = '1';
      input.disabled = true;
      parent.appendChild(field(key, input, numberClass, helpCtxOf(ctx)));
      return;
    }
    const input = document.createElement('input');
    input.type = 'number';
    const minVal = opts && typeof opts.minVal === 'number' ? opts.minVal : null;
    if (minVal != null) input.min = String(minVal);
    input.value = String(minVal != null ? Math.max(minVal, Number(value) || minVal) : value);
    input.addEventListener('change', () => {
      let next = Number(input.value);
      if (!isFinite(next)) next = minVal != null ? minVal : 0;
      if (minVal != null) {
        next = Math.max(minVal, Math.round(next));
        input.value = String(next);
      }
      setValue(next);
    });
    parent.appendChild(field(key, input, numberClass, helpCtxOf(ctx, () => input.value)));
    return;
  }
  if (typeof value === 'boolean') {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = value;
    input.addEventListener('change', () => setValue(input.checked));
    parent.appendChild(field(key, input, 'is-short', helpCtxOf(ctx, () => String(input.checked))));
    return;
  }
  if (typeof value === 'string') {
    if (key === 'color' || key === 'bulletColor') {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = cssColor(value || (key === 'bulletColor' ? '#ffe08a' : '#c8c0b0'));
      input.addEventListener('input', () => {
        setValue(input.value);
        if (key === 'color') {
          const swatch = document.querySelector('#editor-panel .editor-preview-swatch');
          if (swatch) swatch.style.background = input.value;
        }
      });
      parent.appendChild(field(key, input, 'is-short', helpCtxOf(ctx, () => input.value)));
      return;
    }
    if (key === 'model') {
      const currentModel = shownUnitModel(holder);
      const picker = buildCatalogListPicker({
        ids: UNIT_MODEL_IDS.slice(),
        value: currentModel,
        allowEmpty: false,
        formatId: (id) => id,
        onChange: (id) => setValue(id),
        onHoverId: (id) => {
          if (!ctx.trailPreview) return;
          if (id === UNIT_MODEL_CUSTOM) return;
          const groupId = closedModelGroupId(id) || id;
          if (!groupId) return;
          ctx.trailPreview('artGroup', groupId);
        },
        onHoverEnd: () => {
          if (ctx.trailRelease) ctx.trailRelease();
        },
      });
      parent.appendChild(
        field(
          key,
          picker,
          identityClass || 'is-short is-identity',
          helpCtxOf(ctx, () => shownUnitModel(holder))
        )
      );
      return;
    }
    if (isRootId || TEXT_KEYS[key]) {
      const input = document.createElement('input');
      input.value = value;
      input.addEventListener('change', () => {
        const next = input.value.trim();
        if (!next) return;
        if (isRootId) ctx.rename(next);
        else setValue(next);
      });
      const textClass =
        identityClass ||
        (key === 'id' || key === 'label' ? 'is-short is-identity' : '');
      parent.appendChild(field(key, input, textClass, helpCtxOf(ctx, () => input.value)));
      return;
    }
    const options = ctx.choices(key, value);
    const artTrailKeys = {
      artId: true,
      iconId: true,
      bulletArtId: true,
      shotFrameArtId: true,
      modelId: true,
    };
    if (artTrailKeys[key] && ctx.choices) {
      if (opts && opts.locked) {
        const tag = document.createElement('span');
        tag.className = 'editor-art-locked-tag';
        tag.textContent = value || '(none)';
        tag.title = 'Locked after Apply';
        parent.appendChild(field(key, tag, '', helpCtxOf(ctx, () => value || '')));
        return;
      }
      const ids = (options || []).filter(Boolean);
      const picker = buildCatalogListPicker({
        ids,
        value: value || '',
        allowEmpty: true,
        emptyLabel: '(none)',
        formatId: (id) => id,
        onChange: (id) => {
          setValue(id);
          if (key === 'iconId' && ctx.trailPreview && id) {
            ctx.trailPreview('artGroup', id);
          }
        },
        onHoverId: (id) => {
          if (ctx.trailPreview) ctx.trailPreview('artGroup', id);
        },
        onHoverEnd: () => {
          if (ctx.trailRelease) ctx.trailRelease();
        },
      });
      parent.appendChild(field(key, picker, '', helpCtxOf(ctx, () => value || '')));
      return;
    }
    if (key === 'previewHost') {
      const select = document.createElement('select');
      ['unit', 'empty'].forEach((opt) => {
        const option = document.createElement('option');
        option.value = opt;
        option.textContent = opt === 'unit' ? 'Unit + weapon' : 'Weapon only';
        select.appendChild(option);
      });
      select.value = value === 'empty' ? 'empty' : 'unit';
      select.addEventListener('change', () => setValue(select.value));
      parent.appendChild(field(key, select, '', helpCtxOf(ctx, () => select.value)));
      return;
    }
    const select = document.createElement('select');
    const seen = {};
    if (!value) {
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = '(none)';
      select.appendChild(blank);
      seen[''] = true;
    }
    for (let i = 0; i < options.length; i++) {
      if (seen[options[i]]) continue;
      seen[options[i]] = true;
      const option = document.createElement('option');
      option.value = options[i];
      option.textContent = options[i];
      select.appendChild(option);
    }
    if (value && !seen[value]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = value;
      select.appendChild(option);
    }
    select.value = value || '';
    select.addEventListener('change', () => setValue(select.value));
    parent.appendChild(field(key, select, '', helpCtxOf(ctx, () => select.value)));
    return;
  }
  if (Array.isArray(value)) {
    const owned = Array.isArray(holder[key]);
    const list = owned ? holder[key] : value;
    const hasHeldSlot =
      key === 'startingLoadout' && holder && 'currentSlot' in holder;
    const childCtx = Object.assign({}, ctx, {
      loadoutWeapon: key === 'startingLoadout',
      loadoutHeld: hasHeldSlot
        ? {
            index: -1,
            currentSlot: (Number(holder.currentSlot) || 0) | 0,
            setHeld(idx) {
              if (idx === ((Number(holder.currentSlot) || 0) | 0)) return;
              holder.currentSlot = idx;
              ctx.touch(true);
            },
          }
        : null,
      touch(structural) {
        if (!owned) holder[key] = list;
        ctx.touch(structural);
      },
    });
    const block = document.createElement('div');
    block.className = 'editor-fields is-full-row';
    if (
      key === 'startingLoadout' ||
      key === 'generatorList' ||
      key === 'allowedGoals' ||
      key === 'weaponMounts' ||
      key === 'skills' ||
      key === 'activeSkills'
    ) {
      block.classList.add('editor-fields-span');
    }
    if (!hideTitle) {
      const title = document.createElement('p');
      title.className = 'editor-note';
      title.textContent = toReadableLabel(key);
      block.appendChild(title);
    }
    const itemSample = Array.isArray(sample) && sample.length ? sample[0] : list[0];
    const itemList = key === 'startingLoadout' || key === 'generatorList' || isItemRow(itemSample) || (list[0] && isItemRow(list[0]));
    const kind = itemList ? 'item' : list.length ? typeof list[0] : itemSample == null ? 'string' : typeof itemSample;
    const skillList = key === 'skills' || key === 'activeSkills';
    const useListGrid =
      key === 'startingLoadout' ||
      key === 'skills' ||
      key === 'activeSkills' ||
      key === 'generatorList' ||
      key === 'allowedGoals' ||
      key === 'targetPriorityList' ||
      key === 'weaponMounts';
    const listGrid = document.createElement('div');
    listGrid.className = 'editor-list-grid';
    if (key === 'startingLoadout') listGrid.classList.add('editor-loadout-grid');
    // Loadout rows go straight into the block as an aligned table (head + rows);
    // other list grids keep their chip layout.
    const rowsHost = useListGrid && key !== 'startingLoadout' ? listGrid : block;
    if (kind === 'string') {
      if (skillList && list.length && !useListGrid) {
        lineHead(block, [
          { text: 'Skill', kind: 'is-grow' },
          { text: '', kind: 'is-danger-slot' },
        ], true);
      }
      for (let i = 0; i < list.length; i++) {
        const line = document.createElement('div');
        line.className = 'editor-line is-compact-row';
        const select = document.createElement('select');
        fillSelect(select, childCtx.choices(key, list[i]), list[i], skillList);
        select.addEventListener('change', () => {
          list[i] = select.value;
          childCtx.touch(true);
        });
        line.appendChild(field('', select, 'is-grow'));
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'editor-btn-danger';
        remove.textContent = '×';
        remove.title = 'Remove';
        remove.setAttribute('aria-label', 'Remove');
        remove.addEventListener('click', () => {
          list.splice(i, 1);
          childCtx.touch(true);
        });
        line.appendChild(remove);
        rowsHost.appendChild(line);
      }
    } else if (kind === 'number') {
      for (let i = 0; i < list.length; i++) {
        const input = document.createElement('input');
        input.type = 'number';
        input.value = String(list[i]);
        input.addEventListener('change', () => {
          list[i] = Number(input.value) || 0;
          childCtx.touch(false);
        });
        rowsHost.appendChild(input);
      }
    } else if (itemList) {
      const headSample =
        key === 'startingLoadout'
          ? Object.assign({}, list[0] || { itemId: '', count: 1 }, { active: false })
          : list[0];
      const isLoadout = key === 'startingLoadout';
      if (headSample && (!useListGrid || isLoadout)) {
        lineHead(
          rowsHost,
          itemHead(headSample, true, {
            loadout: isLoadout,
            slotNum: isLoadout && hasHeldSlot,
          }),
          true
        );
      }
      for (let i = 0; i < list.length; i++) {
        if (isLoadout && childCtx.loadoutHeld) {
          childCtx.loadoutHeld.index = i;
          childCtx.loadoutHeld.currentSlot = (Number(holder.currentSlot) || 0) | 0;
        }
        renderItemLine(rowsHost, list[i], childCtx, () => {
          list.splice(i, 1);
          // The held row moved: keep currentSlot on the same item when it
          // shifts up; removing the held row falls back to the first slot.
          if (childCtx.loadoutHeld) {
            const cur = (Number(holder.currentSlot) || 0) | 0;
            if (i < cur) holder.currentSlot = cur - 1;
            else if (i === cur) holder.currentSlot = 0;
          }
          childCtx.touch(true);
        });
      }
    } else {
      for (let i = 0; i < list.length; i++) {
        const card = document.createElement('div');
        card.className = 'editor-nest';
        renderObject(card, list[i], itemSample || {}, childCtx, false);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'is-delete-record';
        remove.textContent = 'Remove';
        remove.addEventListener('click', () => {
          list.splice(i, 1);
          childCtx.touch(true);
        });
        card.appendChild(remove);
        rowsHost.appendChild(card);
      }
    }
    if (useListGrid && key !== 'startingLoadout') block.appendChild(listGrid);
    if (key === 'startingLoadout') block.classList.add('editor-loadout-table');
    if (skillList && list.length >= 3) {
      parent.appendChild(block);
      return;
    }
    const loadoutCap = (() => {
      if (key !== 'startingLoadout') return Infinity;
      const unit = holder;
      const doc = ctx && ctx.getDoc ? ctx.getDoc() : null;
      let bonus = 0;
      if (doc && unit && Array.isArray(unit.startingLoadout)) {
        for (let li = 0; li < unit.startingLoadout.length; li++) {
          const row = unit.startingLoadout[li];
          if (!row || !row.itemId || !doc.items) continue;
          const it = doc.items[row.itemId];
          if (!it) continue;
          const isPack =
            it.itemKind === 'Backpack' ||
            it.kind === 'BACKPACK' ||
            /^Backpack/i.test(String(it.id || ''));
          if (isPack) {
            bonus = Math.max(bonus, Number(it.backpackBonusSlots) || Number(it.bonusSlots) || 3);
          }
        }
      }
      return 6 + bonus;
    })();
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'editor-list-add';
    const addMap = {
      startingLoadout: 'Add Item',
      skills: 'Add Skill',
      activeSkills: 'Add Skill',
      allowedGoals: 'Add Goal',
      targetPriorityList: 'Add Priority',
      generatorList: 'Add Output',
    };
    add.textContent =
      key === 'startingLoadout'
        ? 'Add Item (' + list.length + '/' + loadoutCap + ')'
        : addMap[key] || ('Add ' + toReadableLabel(key));
    add.addEventListener('click', () => {
      if (skillList && list.length >= 3) return;
      if (key === 'generatorList' && list.length >= GEN_OUTPUT_CAP) return;
      if (key === 'startingLoadout' && list.length >= loadoutCap) return;
      if (kind === 'string') {
        const options = childCtx.choices(key, '');
        list.push(options[0] || '');
      } else if (kind === 'item') {
        list.push(key === 'generatorList'
          ? { itemId: '', amount: 1, intervalSec: 30 }
          : { itemId: '', count: 1 });
      } else if (kind === 'number') list.push(0);
      else if (itemSample && typeof itemSample === 'object') list.push(blankLike(itemSample));
      else return;
      childCtx.touch(true);
    });
    if (key === 'generatorList') {
      add.disabled = list.length >= GEN_OUTPUT_CAP;
      add.title = 'Max ' + GEN_OUTPUT_CAP + ' generator outputs';
    }
    if (key === 'startingLoadout') {
      add.disabled = list.length >= loadoutCap;
      add.title =
        loadoutCap <= 6
          ? 'Max 6 slots without Backpack'
          : 'Max ' + loadoutCap + ' slots (6 + backpack bonus)';
    }
    block.appendChild(add);
    parent.appendChild(block);
    return;
  }
  if (typeof value === 'object') {
    const owned = holder[key] && typeof holder[key] === 'object' && !Array.isArray(holder[key]);
    const target = owned ? holder[key] : value;
    const childCtx = Object.assign({}, ctx, {
      touch(structural) {
        if (!owned) holder[key] = target;
        ctx.touch(structural);
      },
    });
    if (isItemRow(target)) {
      lineHead(parent, itemHead(target, false));
      renderItemLine(parent, target, childCtx, null);
      return;
    }
    // Footprint: pack Size W / Size H into the parent flex-wrap flow (no full-row Size heading).
    if (key === 'footprint') {
      if (target.w == null || !isFinite(Number(target.w))) target.w = 1;
      if (target.h == null || !isFinite(Number(target.h))) target.h = 1;
      target.w = Math.max(1, Number(target.w) || 1);
      target.h = Math.max(1, Number(target.h) || 1);
      renderValue(
        parent,
        'w',
        target.w,
        1,
        (next) => {
          target.w = Math.max(1, Number(next) || 1);
          childCtx.touch(true);
        },
        childCtx,
        target,
        false,
        { minVal: 1 }
      );
      renderValue(
        parent,
        'h',
        target.h,
        1,
        (next) => {
          target.h = Math.max(1, Number(next) || 1);
          childCtx.touch(true);
        },
        childCtx,
        target,
        false,
        { minVal: 1 }
      );
      return;
    }
    const block = document.createElement('div');
    block.className = 'editor-fields is-full-row';
    const title = document.createElement('p');
    title.className = 'editor-note';
    title.textContent = toReadableLabel(key);
    block.appendChild(title);
    renderObject(block, target, sample && typeof sample === 'object' ? sample : {}, childCtx, false);
    parent.appendChild(block);
  }
}
