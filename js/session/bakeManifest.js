/**
 * Bake manifest (lazy bake, Segment Q) — WHICH art this match will use.
 *
 * Loading used to rasterize every catalog group (all unit skins, every
 * block/vehicle group) before the first frame: hundreds of bitmaps for a
 * scene that may show three of them. Now the match declares its art up
 * front and loading warms only that set; anything else (Craft/Upgrade/
 * Produce spawning new art mid-game) bakes on first use via the draw-time
 * fallbacks in unitVisual/blockArt/vehicleArt.
 *
 * Sources, in order (all truth, no invented defaults):
 *  1. The editor map doc itself — every placed object template, every
 *     unit archetype the doc defines. Doc records win over pack by id,
 *     mirroring resolveUnitArchetype/resolveBlockDef in applyEditorMap.
 *  2. Pack registries for those ids (blocks/items own artId; vehicles are
 *     items with isVehicle or Vehicle_* template ids).
 *  3. The host/player sheet + player skin + pack-wide defaults that
 *     always render (player unit, enemy default skin).
 *
 * A pack-only (room map) match has no editor doc — placedObjects is empty
 * and only the always-render set (3) plus skills' produced units apply.
 * Produce/Craft-spawned art that the manifest missed still arrives via
 * on-demand bake, so an incomplete manifest costs a one-frame pop-in,
 * never a missing sprite.
 */
import { GAME_PACK, getItemDef, getBlockDef, getUnitArchetype, getWeaponDef } from '../config.js';
import { skinGroupIdFromSheet, enemySkinGroupId } from '../view/unitVisual.js';
import { isVehicleTemplateId, normalizeVehicleArtId } from '../sim/vehicle.js';

function addTo(set, v) {
  const s = v == null ? '' : String(v).trim();
  if (s) set.add(s);
}

function eachRecordValue(coll, fn) {
  if (!coll) return;
  if (Array.isArray(coll)) {
    for (let i = 0; i < coll.length; i++) fn(coll[i]);
    return;
  }
  if (typeof coll === 'object') {
    const keys = Object.keys(coll);
    for (let i = 0; i < keys.length; i++) fn(coll[keys[i]]);
  }
}

/** Block artId for a template id: doc item override wins, then item, then block. */
function blockArtIdFor(doc, templateId) {
  if (!templateId) return '';
  const docItem = doc && doc.items ? doc.items[templateId] : null;
  if (docItem && typeof docItem.artId === 'string' && docItem.artId.trim()) {
    return docItem.artId.trim();
  }
  const item = getItemDef(templateId);
  if (item && typeof item.artId === 'string' && item.artId.trim()) {
    return item.artId.trim();
  }
  const block = getBlockDef(templateId);
  if (block && typeof block.artId === 'string' && block.artId.trim()) {
    return block.artId.trim();
  }
  return '';
}

/** Vehicle art base for a template id (items own artId; else normalize). */
function vehicleBaseFor(doc, templateId) {
  if (!templateId) return '';
  const docItem = doc && doc.items ? doc.items[templateId] : null;
  const item = docItem || getItemDef(templateId);
  const itemIsVehicle = item && (item.isVehicle || item.kind === 'VEHICLE');
  if (!itemIsVehicle && !isVehicleTemplateId(templateId)) return '';
  const raw =
    item && typeof item.artId === 'string' && item.artId.trim()
      ? item.artId.trim()
      : templateId;
  return normalizeVehicleArtId(raw);
}

function skillOutputIds(doc, out) {
  const skills = [];
  if (doc && doc.skills && typeof doc.skills === 'object') {
    const keys = Object.keys(doc.skills);
    for (let i = 0; i < keys.length; i++) skills.push(doc.skills[keys[i]]);
  }
  const packSkills = GAME_PACK && GAME_PACK.skills;
  if (packSkills && typeof packSkills === 'object') {
    const keys = Object.keys(packSkills);
    for (let i = 0; i < keys.length; i++) skills.push(packSkills[keys[i]]);
  }
  for (let i = 0; i < skills.length; i++) {
    const s = skills[i];
    if (!s || typeof s !== 'object') continue;
    addTo(out, s.outputId);
    addTo(out, s.produceUnitId);
    addTo(out, s.unitId);
  }
}

/**
 * @param {{ mapDoc?: object|null, hostSheet?: object|null, playerSkinGroupId?: string|null }} [opts]
 * @returns {{ skins: string[], blockArtIds: string[], vehicleBases: string[], weaponIds: string[] }}
 *   weaponIds mixes table weapon ids, Weapon_* group ids (editor artId /
 *   turret guns), and Bullet_* art ids — preloadWeaponBtnArt routes each.
 */
export function collectBakeManifest(opts = {}) {
  const doc = opts.mapDoc || null;
  const skins = new Set();
  const blockArtIds = new Set();
  const vehicleBases = new Set();
  const weaponIds = new Set();
  const templateIds = new Set();

  // 1) Placed objects (editor truth): blocks, vehicles, unit spawns.
  const placed = doc && Array.isArray(doc.placedObjects) ? doc.placedObjects : [];
  for (let i = 0; i < placed.length; i++) {
    const inst = placed[i];
    if (inst) addTo(templateIds, inst.templateId);
  }

  // 2) Unit archetypes the doc defines may spawn at runtime (waves/produce).
  eachRecordValue(doc && doc.units, (row) => {
    if (row) addTo(templateIds, row.id);
  });

  // 3) Skills can produce/generate ids that are not placed on the map.
  const skillIds = new Set();
  skillOutputIds(doc, skillIds);
  skillIds.forEach((id) => addTo(templateIds, id));

  // Resolve every candidate template id against doc/pack truth.
  const addWeapon = (wid) => {
    if (!wid) return;
    addTo(weaponIds, wid);
    const wdef = getWeaponDef(wid);
    if (wdef) {
      // Authored bullet art (Bullet_Rpg…) bakes with the weapon; tracer
      // ids route to the same projectile bake.
      addTo(weaponIds, wdef.bulletArtId);
      addTo(weaponIds, wdef.artId);
      addTo(weaponIds, wdef.mountArtId);
    }
  };
  templateIds.forEach((tid) => {
    const vBase = vehicleBaseFor(doc, tid);
    if (vBase) addTo(vehicleBases, vBase);
    const bArt = blockArtIdFor(doc, tid);
    if (bArt) addTo(blockArtIds, bArt);
    // Mounted/linked weapon (turret blocks, vehicle guns, weapon items).
    const item = getItemDef(tid);
    if (item) addWeapon(item.weaponId);
    const block = getBlockDef(tid);
    if (block) addWeapon(block.weaponId);
    addWeapon(getWeaponDef(tid) ? tid : null);
    const arch = getUnitArchetype(tid);
    if (arch) {
      addTo(skins, skinGroupIdFromSheet(arch));
      addWeapon(arch.defaultWeapon);
      const loadout = arch.startingLoadout;
      if (Array.isArray(loadout)) {
        for (let i = 0; i < loadout.length; i++) {
          const e = loadout[i];
          if (typeof e === 'string') addWeapon(e);
          else if (e && typeof e === 'object') {
            addWeapon(e.weaponId || e.itemId);
            const li = e.itemId ? getItemDef(e.itemId) : null;
            if (li) addWeapon(li.weaponId);
          }
        }
      }
    }
  });

  // 4) Always-render set: host sheet (player body), menu skin, enemy default.
  const hostSheet = opts.hostSheet || null;
  if (hostSheet) addTo(skins, skinGroupIdFromSheet(hostSheet));
  if (opts.playerSkinGroupId) addTo(skins, opts.playerSkinGroupId);
  addTo(skins, enemySkinGroupId());

  // Pack player default skin (pack declares it; sim falls back to it too).
  const pack = GAME_PACK || {};
  if (pack.playerDefaultSkinGroupId) addTo(skins, pack.playerDefaultSkinGroupId);
  if (pack.enemyDefaultSkinGroupId) addTo(skins, pack.enemyDefaultSkinGroupId);

  return {
    skins: Array.from(skins),
    blockArtIds: Array.from(blockArtIds),
    vehicleBases: Array.from(vehicleBases),
    weaponIds: Array.from(weaponIds),
  };
}
