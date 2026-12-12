/**
 * DefinitionRegistry — DOP lookup by id only.
 * Catalogs are filled from data/pack JSON at boot (loadDefinitionPack).
 * Lookups stay synchronous after that install.
 */

function cloneFreeze(value) {
  if (Array.isArray(value)) {
    const next = new Array(value.length);
    for (let i = 0; i < value.length; i++) next[i] = cloneFreeze(value[i]);
    return Object.freeze(next);
  }
  if (value && typeof value === 'object') {
    const next = {};
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
      next[keys[i]] = cloneFreeze(value[keys[i]]);
    }
    return Object.freeze(next);
  }
  return value;
}

function freezeMap(src) {
  const next = Object.create(null);
  if (!src || typeof src !== 'object') return Object.freeze(next);
  const keys = Object.keys(src);
  for (let i = 0; i < keys.length; i++) {
    next[keys[i]] = cloneFreeze(src[keys[i]]);
  }
  return Object.freeze(next);
}

/**
 * Shallow copy used for wave composition rows.
 * Array rows become plain objects (no .length), so pickArchetypeIdForWaveSlot
 * keeps using the wave table — same result as the previous in-module seed.
 */
function freezeArray(arr) {
  if (!Array.isArray(arr)) return Object.freeze([]);
  return Object.freeze(
    arr.map((x) => (x && typeof x === 'object' ? Object.freeze({ ...x }) : x))
  );
}

export let WEAPON_REGISTRY = Object.freeze(Object.create(null));
export let BLOCK_REGISTRY = Object.freeze(Object.create(null));
export let ITEM_REGISTRY = Object.freeze(Object.create(null));
export let SKILL_REGISTRY = Object.freeze(Object.create(null));
export let UNIT_ARCHETYPE_REGISTRY = Object.freeze(Object.create(null));
export let ARCHETYPE_ALIASES = Object.freeze(Object.create(null));
export let WAVE_ARCHETYPE_COMPOSITION = Object.freeze([]);
export let WAVE_ARCHETYPE_TABLE = Object.freeze([]);
export let WEAPON_UPGRADES = Object.freeze(Object.create(null));
export let CRAFT_RECIPES = Object.freeze([]);
export let CRAFT_CATEGORIES = Object.freeze([]);
const DEFAULT_CRAFT_CATEGORIES = Object.freeze(['Block', 'Gun', 'Turret', 'Ammo', 'Gen', 'Other', 'Unit']);
let _playUnitOverlay = Object.freeze(Object.create(null));
/** Pack weapons snapshot, restored when a map weapon overlay is cleared. */
let _packWeapons = Object.freeze(Object.create(null));
let _hasWeaponOverlay = false;
let _armorItems = Object.freeze(Object.create(null));
let _armorTypes = Object.freeze(['DEFAULT', 'BULLET', 'EXPLOSION', 'LAZER']);
export let ACTOR_REGISTRY = Object.freeze(Object.create(null));
/** Map/editor items for this match — win over pack on same id (Test Play / room map). */
let _playItemOverlay = Object.freeze(Object.create(null));
let _day = null;
let _rules = null;
let _ready = false;
let _version = '0';

/**
 * Editor wear tabs (Helmet/Vest/Shield) must resolve as runtime ARMOR/SHIELD.
 * Map sheets may still carry itemKind / legacy kind strings after category split.
 */
function normalizePlayWearItem(src) {
  if (!src || typeof src !== 'object') return src;
  const item = Object.assign({}, src);
  const kind = String(item.kind || '');
  const itemKind = String(item.itemKind || '');
  const slot = String(item.armorSlot || '').toUpperCase();
  const isHelmet =
    itemKind === 'Helmet' ||
    kind === 'Helmet' ||
    slot === 'TOP' ||
    slot === 'HEAD' ||
    slot === 'HAT';
  const isVest =
    itemKind === 'Vest' ||
    kind === 'Vest' ||
    (kind === 'ARMOR' && !isHelmet) ||
    (itemKind === 'Armor' && !isHelmet);
  const isShieldEnergy =
    itemKind === 'Shield Energy' || kind === 'Shield Energy';
  const isShield =
    kind === 'SHIELD' ||
    kind === 'Shield' ||
    itemKind === 'Shield' ||
    isShieldEnergy;
  if (isHelmet) {
    item.kind = 'ARMOR';
    item.armorSlot = 'TOP';
    item.itemKind = 'Helmet';
  } else if (isShield) {
    item.kind = 'SHIELD';
    item.itemKind = isShieldEnergy ? 'Shield Energy' : 'Shield';
    delete item.armorSlot;
  } else if (isVest) {
    item.kind = 'ARMOR';
    item.armorSlot = 'VEST';
    item.itemKind = 'Vest';
  }
  if (!item.id && src.id) item.id = src.id;
  return item;
}

/**
 * Mirror of Editor itemCategory() → game craft tab.
 * Editor 'Weapon' (kind WEAPON — guns also live in items.json) → 'Gun'.
 */
function craftCategoryForItemRecord(record) {
  if (!record) return 'Other';
  if (record.kind === 'WEAPON') return 'Gun';
  if (record.kind === 'AMMO' || record.typeId === 'AMMO') return 'Ammo';
  if (record.isTurret || record.typeId === 'TURRET') return 'Turret';
  if (record.isGen || record.typeId === 'GEN') return 'Gen';
  if (record.isDefeatCondition || record.isDoor) return 'Block';
  if (record.kind === 'PLACEABLE') return 'Block';
  // Pack ammo records are kind RESOURCE with AMMO_* ids (no typeId).
  if (String(record.id || '').toUpperCase().startsWith('AMMO_')) return 'Ammo';
  return 'Other';
}

function craftCostFromEditorCraft(craft) {
  if (!craft || typeof craft !== 'object' || craft.on !== true) return null;
  const rows = Array.isArray(craft.rows) ? craft.rows : [];
  const cost = {};
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || typeof row !== 'object' || !row.id) continue;
    // Editor panel only lists Resource ids — anything else is stale data.
    const ing = _playItemOverlay[row.id] || ITEM_REGISTRY[row.id];
    if (!ing || ing.pending) continue;
    const isResource =
      ing.kind !== 'WEAPON' &&
      (ing.kind === 'RESOURCE' ||
        ing.kind === 'AMMO' ||
        ing.typeId === 'RESOURCE' ||
        ing.typeId === 'AMMO');
    if (!isResource) continue;
    cost[row.id] = (cost[row.id] || 0) + Math.max(1, Number(row.count) | 0);
  }
  return Object.keys(cost).length ? cost : null;
}

/**
 * Craft catalog comes ONLY from per-record `editorCraft` (set in the
 * Editor panel, saved inside the record JSON) — NOT from pack craft.json.
 * Nothing ticked in Editor = no recipes shown. Truth over filler.
 * Overlay (map) items win over pack items on the same id.
 */
function refreshCraftRecipesFromRecords() {
  const recipes = [];
  const seen = Object.create(null);
  function collect(map, categoryFor) {
    if (!map || typeof map !== 'object') return;
    const ids = Object.keys(map);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const record = map[id];
      if (!record || record.pending) continue;
      const cost = craftCostFromEditorCraft(record.editorCraft);
      if (!cost) continue;
      const itemId = record.id || id;
      const recipeId = 'craft_' + String(itemId).toLowerCase();
      if (seen[recipeId]) continue;
      seen[recipeId] = true;
      recipes.push({
        id: recipeId,
        itemId: itemId,
        category: categoryFor(record),
        resultCount: 1,
        cost: cost,
      });
    }
  }
  // Overlay first: map/editor records win over pack on the same recipe id.
  collect(_playItemOverlay, craftCategoryForItemRecord);
  collect(ITEM_REGISTRY, craftCategoryForItemRecord);
  collect(WEAPON_REGISTRY, () => 'Gun');
  // Units: crafting spawns a friendly unit (see spawnCraftedUnit), the
  // recipe keeps its itemId = unit id plus an explicit unitId marker.
  function collectUnits(map) {
    if (!map || typeof map !== 'object') return;
    const ids = Object.keys(map);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const record = map[id];
      if (!record || record.pending) continue;
      const cost = craftCostFromEditorCraft(record.editorCraft);
      if (!cost) continue;
      const unitId = record.id || id;
      const recipeId = 'craft_' + String(unitId).toLowerCase();
      if (seen[recipeId]) continue;
      seen[recipeId] = true;
      recipes.push({
        id: recipeId,
        itemId: unitId,
        unitId: unitId,
        category: 'Unit',
        resultCount: 1,
        cost: cost,
      });
    }
  }
  collectUnits(_playUnitOverlay);
  collectUnits(ACTOR_REGISTRY);
  recipes.sort((a, b) => {
    const ca = DEFAULT_CRAFT_CATEGORIES.indexOf(a.category);
    const cb = DEFAULT_CRAFT_CATEGORIES.indexOf(b.category);
    if (ca !== cb) return ca - cb;
    return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
  });
  CRAFT_RECIPES = Object.freeze(recipes.map((r) => cloneFreeze(r)));
}

/**
 * Map/editor weapons overlay — wins over pack weapons on the same id so
 * `editorCraft` ticked in the Editor Weapons tab reaches the game
 * (Test Play / room map), mirroring installPlayItemOverlay for items.
 */
export function installPlayWeaponOverlay(weaponsMap) {
  if (!weaponsMap || typeof weaponsMap !== 'object') return;
  const ids = Object.keys(weaponsMap);
  if (!ids.length) return;
  const merged = Object.create(null);
  const baseIds = Object.keys(_packWeapons);
  for (let i = 0; i < baseIds.length; i++) merged[baseIds[i]] = _packWeapons[baseIds[i]];
  let any = false;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const raw = weaponsMap[id];
    if (!raw || typeof raw !== 'object' || raw.pending) continue;
    merged[id] = cloneFreeze(Object.assign({}, raw, { id: raw.id || id }));
    any = true;
  }
  if (!any) return;
  _hasWeaponOverlay = true;
  WEAPON_REGISTRY = Object.freeze(merged);
  refreshCraftRecipesFromRecords();
}

export function clearPlayWeaponOverlay() {
  if (!_hasWeaponOverlay) return;
  _hasWeaponOverlay = false;
  WEAPON_REGISTRY = _packWeapons;
  refreshCraftRecipesFromRecords();
}

/** Clear map-scoped item overlay (new match / pack reinstall). */
export function clearPlayItemOverlay() {
  _playItemOverlay = Object.freeze(Object.create(null));
  _playUnitOverlay = Object.freeze(Object.create(null));
  clearPlayWeaponOverlay();
  refreshCraftRecipesFromRecords();
}

/**
 * Map/editor unit records — derivation source for Unit craft recipes
 * only (archetype lookups keep using pack ACTOR_REGISTRY / doc sheets).
 */
export function installPlayUnitOverlay(unitsMap) {
  const next = Object.create(null);
  if (unitsMap && typeof unitsMap === 'object') {
    const ids = Object.keys(unitsMap);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const raw = unitsMap[id];
      if (!raw || raw.pending) continue;
      next[id] = cloneFreeze(Object.assign({}, raw, { id: raw.id || id }));
    }
  }
  _playUnitOverlay = Object.freeze(next);
  refreshCraftRecipesFromRecords();
}

/** Map/editor unit record by id (Train/Craft spawn sheet), or null. */
export function getPlayUnitOverlay(id) {
  if (!id) return null;
  const m = _playUnitOverlay;
  if (!m) return null;
  return m[id] || m[String(id).toUpperCase()] || null;
}

/**
 * Install editor/map item catalog for lookups during play.
 * Overlay wins on id collision so Host loadout ids from the map resolve.
 * @param {Record<string, object>|null|undefined} itemsMap
 */
export function installPlayItemOverlay(itemsMap) {
  const next = Object.create(null);
  if (itemsMap && typeof itemsMap === 'object') {
    const keys = Object.keys(itemsMap);
    for (let i = 0; i < keys.length; i++) {
      const id = keys[i];
      const raw = itemsMap[id];
      if (!raw || raw.pending) continue;
      const normalized = normalizePlayWearItem(raw);
      if (!normalized) continue;
      const record = Object.assign({}, normalized, {
        id: normalized.id || id,
      });
      next[id] = Object.freeze(record);
      const upper = String(id).toUpperCase();
      if (upper !== id && !next[upper]) next[upper] = next[id];
    }
  }
  _playItemOverlay = Object.freeze(next);
  refreshCraftRecipesFromRecords();
}

function markReady() {
  _ready =
    Object.keys(WEAPON_REGISTRY).length > 0 &&
    Object.keys(BLOCK_REGISTRY).length > 0 &&
    Object.keys(ITEM_REGISTRY).length > 0 &&
    _rules != null &&
    _day != null;
  return _ready;
}

export function isDefsReady() {
  return _ready;
}

export function getDefsVersion() {
  return _version;
}

/** Install pack JSON docs. Does not merge a second hardcoded catalog. */
export function installPackData(pack) {
  if (!pack) return _ready;
  clearPlayItemOverlay();

  if (pack.weapons && pack.weapons.weapons) {
    WEAPON_REGISTRY = freezeMap(pack.weapons.weapons);
    _packWeapons = WEAPON_REGISTRY;
    _hasWeaponOverlay = false;
  }
  if (pack.blocks && pack.blocks.blocks) {
    BLOCK_REGISTRY = freezeMap(pack.blocks.blocks);
  }
  if (pack.items && pack.items.items) {
    ITEM_REGISTRY = freezeMap(pack.items.items);
  }
  // Placeable art lives on items.json — copy artId onto blocks so gameplay
  // getBlockDef matches Editor Item art (Block_Base / walls / turrets).
  if (Object.keys(ITEM_REGISTRY).length && Object.keys(BLOCK_REGISTRY).length) {
    const merged = Object.create(null);
    const bids = Object.keys(BLOCK_REGISTRY);
    for (let i = 0; i < bids.length; i++) {
      const id = bids[i];
      const b = BLOCK_REGISTRY[id];
      const item = ITEM_REGISTRY[id];
      if (
        b &&
        item &&
        typeof item.artId === 'string' &&
        item.artId.trim() &&
        !(b.artId && String(b.artId).trim())
      ) {
        merged[id] = Object.freeze(Object.assign({}, b, { artId: item.artId.trim() }));
      } else {
        merged[id] = b;
      }
    }
    BLOCK_REGISTRY = Object.freeze(merged);
  }
  if (pack.skills && pack.skills.skills) {
    SKILL_REGISTRY = freezeMap(pack.skills.skills);
  }
  const unitDoc = pack.units || {};
  const legacyArch = pack.archetypes || {};
  const unitSheet = Object.assign(
    {},
    legacyArch.archetypes || {},
    unitDoc.units || {}
  );
  if (Object.keys(unitSheet).length) {
    const frozenUnits = freezeMap(unitSheet);
    ACTOR_REGISTRY = frozenUnits;
    UNIT_ARCHETYPE_REGISTRY = frozenUnits;
  }
  const aliases = unitDoc.aliases || legacyArch.aliases;
  const waveComposition = unitDoc.waveComposition || legacyArch.waveComposition;
  const waveTable = unitDoc.waveTable || legacyArch.waveTable;
  if (aliases) ARCHETYPE_ALIASES = freezeMap(aliases);
  if (waveComposition) WAVE_ARCHETYPE_COMPOSITION = freezeArray(waveComposition);
  if (waveTable) WAVE_ARCHETYPE_TABLE = Object.freeze(waveTable.slice());
  if (pack.weaponUpgrades && pack.weaponUpgrades.upgrades) {
    WEAPON_UPGRADES = freezeMap(pack.weaponUpgrades.upgrades);
  }
  if (pack.craft) {
    // craft.json recipes are ignored on purpose — the catalog comes from
    // per-record editorCraft only (see refreshCraftRecipesFromRecords).
    // Categories still come from the pack file when present.
    if (pack.craft.categories) {
      CRAFT_CATEGORIES = Object.freeze(pack.craft.categories.slice());
    }
  }
  if (!CRAFT_CATEGORIES.length) CRAFT_CATEGORIES = DEFAULT_CRAFT_CATEGORIES;
  refreshCraftRecipesFromRecords();
  if (pack.day && typeof pack.day === 'object') {
    _day = Object.freeze({ ...pack.day });
  }
  if (pack.rules && typeof pack.rules === 'object') {
    const next = { ...pack.rules };
    if (Array.isArray(pack.rules.playerActiveSkills)) {
      next.playerActiveSkills = Object.freeze(pack.rules.playerActiveSkills.slice());
    }
    _rules = Object.freeze(next);
  }

  const asrc = pack.armor || {};
  if (Array.isArray(asrc.armorTypes) && asrc.armorTypes.length) {
    _armorTypes = Object.freeze(asrc.armorTypes.slice());
  }
  if (asrc.items) {
    _armorItems = freezeMap(asrc.items);
  }

  _version =
    (pack && pack.version) ||
    (pack && pack.manifest && pack.manifest.version) ||
    _version ||
    '1';
  return markReady();
}

export function seedWeaponsFromRegistry(registry) {
  if (!registry) return;
  WEAPON_REGISTRY = freezeMap(registry);
  markReady();
}

export function seedBlocksFromRegistry(registry) {
  if (!registry) return;
  BLOCK_REGISTRY = freezeMap(registry);
  markReady();
}

export function seedItemsFromRegistry(registry) {
  if (!registry) return;
  ITEM_REGISTRY = freezeMap(registry);
  markReady();
}

export function seedSkillsFromRegistry(registry) {
  if (!registry) return;
  SKILL_REGISTRY = freezeMap(registry);
}

export function seedArchetypesFromRegistries(opts = {}) {
  if (opts.archetypes) UNIT_ARCHETYPE_REGISTRY = freezeMap(opts.archetypes);
  if (opts.aliases) ARCHETYPE_ALIASES = freezeMap(opts.aliases);
  if (opts.waveComposition) {
    WAVE_ARCHETYPE_COMPOSITION = freezeArray(opts.waveComposition);
  }
  if (opts.waveTable) WAVE_ARCHETYPE_TABLE = Object.freeze(opts.waveTable.slice());
}

export function seedWeaponUpgradesFromRegistry(registry) {
  if (!registry) return;
  WEAPON_UPGRADES = freezeMap(registry);
}

export function seedCraftFromData(categories, recipes) {
  // Recipes argument intentionally unused — catalog derives from records.
  if (categories) CRAFT_CATEGORIES = Object.freeze(categories.slice());
  refreshCraftRecipesFromRecords();
}

export function seedActorsFromRegistry(registry) {
  if (!registry) return;
  ACTOR_REGISTRY = freezeMap(registry);
}

export function getWeapon(id) {
  return id ? WEAPON_REGISTRY[id] || null : null;
}

export function getBlock(id) {
  return id ? BLOCK_REGISTRY[id] || null : null;
}

export function getItem(id) {
  if (!id) return null;
  // Map overlay first — editor Host loadout / custom Helmet·Vest·Shield sheets.
  if (_playItemOverlay[id]) return _playItemOverlay[id];
  if (ITEM_REGISTRY[id]) return ITEM_REGISTRY[id];
  const upper = String(id).toUpperCase();
  if (upper !== id) {
    if (_playItemOverlay[upper]) return _playItemOverlay[upper];
    if (ITEM_REGISTRY[upper]) return ITEM_REGISTRY[upper];
  }
  return null;
}

export function getSkill(id) {
  return id ? SKILL_REGISTRY[id] || null : null;
}

export function getArchetype(id) {
  if (!id) return null;
  const resolved = ARCHETYPE_ALIASES[id] || id;
  return UNIT_ARCHETYPE_REGISTRY[resolved] || UNIT_ARCHETYPE_REGISTRY[id] || null;
}

export function getWeaponUpgrade(weaponId) {
  return weaponId ? WEAPON_UPGRADES[weaponId] || null : null;
}

export function getArmorItem(id) {
  return id ? _armorItems[id] || null : null;
}

export function getActor(id) {
  return id ? ACTOR_REGISTRY[id] || null : null;
}

/** Day/night rules from data/pack/day.json. */
export function getDayConfig() {
  if (!_day) {
    throw new Error('Day pack not loaded (data/pack/day.json)');
  }
  return _day;
}

/** Match rules from data/pack/rules.json. Unit bodies live in units.json. */
export function getRulesConfig() {
  if (!_rules) {
    throw new Error('Rules pack not loaded (data/pack/rules.json)');
  }
  return _rules;
}

export function listWeaponIds() {
  return Object.keys(WEAPON_REGISTRY);
}

export function listBlockIds() {
  return Object.keys(BLOCK_REGISTRY);
}

export function listItemIds() {
  return Object.keys(ITEM_REGISTRY);
}

export function listArchetypeIds() {
  return Object.keys(UNIT_ARCHETYPE_REGISTRY);
}

export function getArmorTypes() {
  return _armorTypes;
}

export function getWaveArchetypeTable() {
  return WAVE_ARCHETYPE_TABLE;
}

export function getWaveArchetypeComposition() {
  return WAVE_ARCHETYPE_COMPOSITION;
}

export function getCraftRecipes() {
  return CRAFT_RECIPES;
}

export function getCraftCategories() {
  return CRAFT_CATEGORIES;
}

export function getCraftRecipeById(recipeId) {
  for (let i = 0; i < CRAFT_RECIPES.length; i++) {
    const r = CRAFT_RECIPES[i];
    if (r.disabled || r.enabled === false) continue;
    if (r.id === recipeId) return r;
  }
  return null;
}

export function getCraftRecipesByCategory(category) {
  const out = [];
  for (let i = 0; i < CRAFT_RECIPES.length; i++) {
    const r = CRAFT_RECIPES[i];
    if (r.disabled || r.enabled === false) continue;
    if (r.category === category) out.push(r);
  }
  return out;
}
