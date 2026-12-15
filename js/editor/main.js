/**
 * Creator map editor. Not linked from the game menu.
 * Loads the same pack the game reads, then keeps one map file in this page.
 */

import {
  ACTIVE_THEME,
  BLOCK_ART_FILE,
  ICON_ITEM_FILE,
  ITEM_HOLD_FILE,
  UNIT_TEMPLATE_FILE,
  VEHICLE_ART_FILE,
  discoverArtGroups,
  listThemes,
  loadThemesManifest,
  setActiveTheme,
} from '../assets/closedCatalog.js';
import {
  MAX_SIDE,
  clearPageCache,
  createMapDoc,
  ensureMixSkills,
  ensurePlayerSpawns,
  exportMapText,
  hasPageCache,
  parseMapFile,
  peekPageCacheMeta,
  prepareMapForPackaging,
  readPageCache,
  sheetsFromPack,
  spawnPoint,
  spawnRow,
  writePageCache,
} from './mapDoc.js';
import { bakeTacticalData, assessNavGraphQuality } from './tacticalBaker.js';
import { mountMapView } from './mapView.js';
import {
  renderCatalogTrailPreview,
  renderPanel,
  renderPlacedTray,
  releaseTrailClaim,
  clearTrailPreview,
  syncObjectsLivePreview,
  clearFieldHelp,
  setFieldHelp,
} from './panels.js';
import {
  installAudioPack,
  warmSfxPool,
  playUiClick,
  playUiSelect,
  playUiDenial,
  unlockAudio,
} from '../audio/sfx.js';
import { formatCatalogId } from './recordForm.js';
import { isBlockTabKind, itemCategory } from './sheetForm.js';
import { initEmptyArtPools, renderTemplateThumb } from './unitArt.js';
import { installTooltipDelegation } from './uiTooltip.js';
import {
  mountWorkspaceSplit,
  syncOverlayWindows,
} from './workspaceSplit.js';
import { writeEditorTestPlay } from '../session/editorTestPlay.js';
import {
  firstTeamId,
  teamSelectOptions,
} from '../defs/teams.js';
import { askAlert, askConfirm, askPrompt, showToast } from './uiDialog.js';
import {
  baseFileName,
  downloadText,
  openMapFile,
  saveMapFile,
  saveMapFileAs,
} from './fileStore.js';
import { getUiCatalogNode, loadUiThemeCatalog } from '../ui/themeLoader.js';
import { readSvgText } from '../assets/readSvgText.js';
import {
  mountLoadingArtwork,
  updateMainLoadingArtwork,
} from '../ui/loadingArtwork.js';

const PACK_BASE = 'data/pack/';
const MAX_HISTORY = 60;
const TRAY_CACHE_KEY = 'theddos_editor_trays';
let editorLoadingSvg = null;
let editorLoadingArtworkPromise = null;
let editorLoadingProgress = 0;
let editorLoadingLabel = 'Reading pack…';

function ensureEditorLoadingArtwork() {
  if (!editorLoadingArtworkPromise) {
    editorLoadingArtworkPromise = mountLoadingArtwork(
      document.getElementById('editor-loading-art'),
      '/Asset/AssetSVG/Ui/Loading_main.svg'
    )
      .then((svg) => {
        editorLoadingSvg = svg;
        updateMainLoadingArtwork(svg, editorLoadingProgress, editorLoadingLabel);
        const fallback = document.getElementById('editor-loading-fallback');
        if (fallback) fallback.hidden = true;
        return svg;
      })
      .catch((err) => {
        const fallback = document.getElementById('editor-loading-fallback');
        if (fallback) fallback.hidden = false;
        console.error('[editor] loading artwork failed', err);
        return null;
      });
  }
  return editorLoadingArtworkPromise;
}

const state = {
  pack: null,
  doc: null,
  tab: 'area',
  areaId: '',
  spawnKey: '',
  rulesKey: 'rule',
  sheetIds: { unitId: '', weaponId: '', itemId: '', skillId: '' },
  toolMode: 'area', // 'area' | 'place-obj' | 'place-unit' | 'select'
  graphOverlayMode: 'off', // 'off' | 'graph' | 'quality' | 'manual'
  selectedPlacedIds: [],
  toolObjTemplate: '',
  toolUnitTemplate: '',
  toolObjTeam: 1,
  toolUnitTeam: 2,
  panelOpen: true,
  toolsOpen: true,
  uiMode: 'map', // 'map' | 'objects' | 'rules'
  showGrid: true,
  trayFade: 100,
  placeFilter: 'all', // 'all' | 'block' | 'vehicle' — unit picker filter
  /** Unit/Vehicle placement: false = Free (default), true = Snap to L3. Alt inverts. */
  placeSnap: false,
  flyoutTileSize: 56,
};

/** Disk file session (File System Access handle + dirty tracking). */
const fileSession = {
  handle: null,
  displayName: '',
  savedSnapshot: '',
  dirty: false,
};

/** Themes that failed art load this session — CREATE stays locked for them. */
const themeFailures = Object.create(null);

const history = {
  undo: [],
  redo: [],
  lastSnapshot: '',
};

const screens = {};

function readTrayPrefs() {
  try {
    const raw = sessionStorage.getItem(TRAY_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (typeof parsed.panelOpen === 'boolean') state.panelOpen = parsed.panelOpen;
    if (typeof parsed.toolsOpen === 'boolean') state.toolsOpen = parsed.toolsOpen;
  } catch (_) {}
}

function writeTrayPrefs() {
  try {
    sessionStorage.setItem(
      TRAY_CACHE_KEY,
      JSON.stringify({ panelOpen: state.panelOpen, toolsOpen: state.toolsOpen })
    );
  } catch (_) {}
}

function show(id) {
  const keys = Object.keys(screens);
  for (let i = 0; i < keys.length; i++) {
    screens[keys[i]].hidden = keys[i] !== id;
  }
  if (id === 'create') {
    setCreateError('');
    syncResumeDraftUi();
  }
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(url + ' → ' + res.status);
  return res.json();
}

async function loadPackDefs(onStatus) {
  onStatus('Reading pack…');
  const manifest = await fetchJson(PACK_BASE + 'pack_manifest.json');
  const files = manifest.files || {};
  const names = ['items', 'skills', 'weapons', 'units', 'rules', 'gamePack', 'armor', 'damageMatrix'];
  const pack = { manifest };
  for (let i = 0; i < names.length; i++) {
    const file = files[names[i]];
    if (!file) throw new Error('Missing pack file ' + names[i]);
    onStatus('Reading ' + file + '…');
    pack[names[i]] = await fetchJson(PACK_BASE + file);
  }
  pack.unitArt = '';
  pack.vehicleArt = '';
  pack.blockArt = '';
  pack.itemHoldArt = '';
  pack.iconArt = '';
  return pack;
}

async function fetchTextLogged(url, label) {
  console.info('[editor] fetch', label, url);
  let res;
  try {
    res = await fetch(url, { cache: 'no-cache' });
  } catch (err) {
    const detail = err && err.message ? err.message : String(err);
    console.error('[editor] Failed to fetch', label, url, err);
    throw new Error('Failed to fetch ' + label + ': ' + url + ' (' + detail + ')');
  }
  if (!res.ok) {
    console.error('[editor] HTTP', res.status, label, url);
    throw new Error(label + ' ' + url + ' → ' + res.status);
  }
  return readSvgText(res, label || url);
}

async function loadThemeArtIntoPack(pack, onStatus) {
  pack.artPoolWarnings = [];
  onStatus('Reading unit art…');
  const unitUrl = UNIT_TEMPLATE_FILE();
  const svgText = await fetchTextLogged(unitUrl, 'unit art');
  if (svgText.indexOf('<svg') < 0) {
    throw new Error('Unit art is not SVG: ' + unitUrl);
  }
  pack.unitArt = svgText;

  async function loadSvgOptional(url, label) {
    onStatus('Reading ' + label + '…');
    try {
      const text = await fetchTextLogged(url, label);
      return text.indexOf('<svg') >= 0 ? text : '';
    } catch (err) {
      console.warn('[editor] skip art', url, err && err.message ? err.message : err);
      pack.artPoolWarnings.push(String(err && err.message ? err.message : err));
      return '';
    }
  }
  pack.vehicleArt = await loadSvgOptional(VEHICLE_ART_FILE(), 'vehicle art');
  pack.blockArt = await loadSvgOptional(BLOCK_ART_FILE(), 'block art');
  pack.itemHoldArt = await loadSvgOptional(ITEM_HOLD_FILE(), 'item hold art');
  pack.iconArt = await loadSvgOptional(ICON_ITEM_FILE(), 'icon art');

  // SVG-driven discovery: real art = SizeView+Art_1 (or plate+Art_1), no MockUp.
  // New groups appear in pickers/previews with no code edit.
  const discoverInto = (text, file) => {
    if (!text) return;
    try {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
      if (!doc.querySelector('parsererror')) discoverArtGroups(doc, file);
    } catch (err) {
      console.warn('[editor] art discovery skipped', file, err && err.message ? err.message : err);
    }
  };
  discoverInto(pack.blockArt, 'Block_Catalog.svg');
  discoverInto(pack.vehicleArt, 'Vehicle_Catalog.svg');
  discoverInto(pack.itemHoldArt, 'Weapon_Catalog.svg');
  discoverInto(pack.iconArt, 'Icon_Catalog.svg');
  discoverInto(pack.unitArt, 'Unit_Catalog.svg');

  // Editor Ready: catalogs + defs only — no theme-wide bake. Preview/Main pools start empty.
  onStatus('Art catalogs ready…');
  initEmptyArtPools(pack);
  return pack;
}

async function loadResources(onStatus) {
  const pack = await loadPackDefs(onStatus);
  return loadThemeArtIntoPack(pack, onStatus);
}

function snapshotDoc(doc) {
  return doc ? JSON.stringify(doc) : '';
}

function pruneSelectedPlacedIds() {
  const list = (state.doc && state.doc.placedObjects) || [];
  state.selectedPlacedIds = state.selectedPlacedIds.filter((id) =>
    list.some((p) => p && p.id === id)
  );
}

function historyEntrySnap(entry) {
  return entry && typeof entry === 'object' ? entry.snap : entry;
}

function historyEntryLabel(entry) {
  return entry && typeof entry === 'object' && entry.label ? entry.label : 'Edit';
}

function updateHistoryUi() {
  const undoBtn = document.getElementById('editor-undo');
  const redoBtn = document.getElementById('editor-redo');
  const undoTop = history.undo.length ? history.undo[history.undo.length - 1] : null;
  const redoTop = history.redo.length ? history.redo[history.redo.length - 1] : null;
  if (undoBtn) {
    undoBtn.disabled = !undoTop;
    undoBtn.textContent = undoTop ? 'Undo: ' + historyEntryLabel(undoTop) : 'Undo';
  }
  if (redoBtn) {
    redoBtn.disabled = !redoTop;
    redoBtn.textContent = redoTop ? 'Redo: ' + historyEntryLabel(redoTop) : 'Redo';
  }
}

function resetHistory() {
  history.undo.length = 0;
  history.redo.length = 0;
  history.lastSnapshot = snapshotDoc(state.doc);
  updateHistoryUi();
}

function clearFileSession() {
  fileSession.handle = null;
  fileSession.displayName = '';
  fileSession.savedSnapshot = '';
  fileSession.dirty = false;
}

function markDocClean() {
  fileSession.savedSnapshot = state.doc ? snapshotDoc(state.doc) : '';
  fileSession.dirty = false;
  updateDocChrome();
}

function refreshDirtyFlag() {
  if (!state.doc) {
    fileSession.dirty = false;
    updateDocChrome();
    return;
  }
  const snap = snapshotDoc(state.doc);
  fileSession.dirty = !fileSession.savedSnapshot || snap !== fileSession.savedSnapshot;
  updateDocChrome();
}

function updateDocChrome() {
  const title = document.getElementById('editor-title');
  const copy = document.getElementById('editor-copy');
  const dirtyBadge = document.getElementById('editor-dirty-badge');
  if (!state.doc) {
    if (title) title.textContent = 'Map editor';
    document.title = 'Map editor';
    if (dirtyBadge) dirtyBadge.hidden = true;
    return;
  }
  const name = state.doc.name || 'untitled_map';
  const size = ' · ' + state.doc.pathCols + '×' + state.doc.pathRows;
  // Keep the map name clean — dirty marker lives on document.title + badge.
  if (title) title.textContent = name + size;
  document.title = (fileSession.dirty ? '* ' : '') + name + ' · Map editor';
  if (dirtyBadge) dirtyBadge.hidden = !fileSession.dirty;
  if (copy && fileSession.displayName) {
    const hint = fileSession.dirty ? 'Unsaved changes · ' : 'Saved · ';
    // Keep bake/status notes if they do not mention file session.
    const prev = copy.textContent || '';
    if (!prev || /^(Saved|Unsaved|Restored|Opened|Exported)/i.test(prev)) {
      copy.textContent = hint + fileSession.displayName;
    }
  }
}

function commitHistory(prevBase, label) {
  if (!state.doc) return;
  const next = snapshotDoc(state.doc);
  const base = prevBase || history.lastSnapshot;
  const action = label || 'Edit';
  if (base && next !== base) {
    history.undo.push({ snap: base, label: action });
    if (history.undo.length > MAX_HISTORY) history.undo.shift();
    history.redo.length = 0;
  }
  history.lastSnapshot = next;
  updateHistoryUi();
  refreshDirtyFlag();
}

function applyRestoredDoc(jsonText) {
  const restored = fillSheets(parseMapFile(jsonText));
  state.doc = restored;
  writePageCache(state.doc);
  history.lastSnapshot = snapshotDoc(state.doc);

  if (state.areaId && !state.doc.areas.some((a) => a.id === state.areaId)) {
    state.areaId = '';
  }
  pruneSelectedPlacedIds();

  syncToolDropdowns();
  view.paint();
  renderPanel(document.getElementById('editor-panel'), api());
  renderPlacedTray(document.getElementById('editor-placed-tray'), api());
  updateHistoryUi();
  refreshDirtyFlag();
}

function performUndo() {
  if (!history.undo.length || !state.doc) return;
  playUiClick();
  const current = snapshotDoc(state.doc);
  const prev = history.undo.pop();
  history.redo.push({ snap: current, label: historyEntryLabel(prev) });
  applyRestoredDoc(historyEntrySnap(prev));
}

function performRedo() {
  if (!history.redo.length || !state.doc) return;
  playUiClick();
  const current = snapshotDoc(state.doc);
  const next = history.redo.pop();
  history.undo.push({ snap: current, label: historyEntryLabel(next) });
  applyRestoredDoc(historyEntrySnap(next));
}

function api() {
  return {
    getDoc: () => state.doc,
    getPack: () => state.pack,
    getTab: () => state.tab,
    setTab: (tab) => {
      state.tab = tab;
    },
    getUiMode: () => state.uiMode || 'map',
    setUiMode: (mode) => setUiMode(mode),
    getSelectedAreaId: () => state.areaId,
    getSelectedArea: () => state.doc.areas.find((row) => row.id === state.areaId) || null,
    selectArea: (id) => {
      state.areaId = id || '';
    },
    getHighlightAreaId: () => {
      const row = spawnRow(state.doc, state.spawnKey);
      if (!row) return '';
      return spawnPoint(state.doc, row).areaId || '';
    },
    getSpawnMark: () => {
      const row = spawnRow(state.doc, state.spawnKey);
      if (!row) return null;
      const point = spawnPoint(state.doc, row);
      if (point.areaId) return null;
      return { x: point.x, y: point.y };
    },
    getSpawnKey: () => state.spawnKey,
    selectSpawnKey: (key) => {
      state.spawnKey = key || '';
    },
    getRulesKey: () => state.rulesKey || 'rule',
    selectRulesKey: (key) => {
      state.rulesKey =
        key === 'player' || key === 'armorType' || key === 'upgrades' || key === 'dayNight'
          ? key
          : 'rule';
    },
    getSelectedUnitId: () => state.sheetIds.unitId,
    selectUnit: (id) => {
      state.sheetIds.unitId = id;
    },
    getSheetId: (key) => state.sheetIds[key] || '',
    setSheetId: (key, id) => {
      state.sheetIds[key] = id;
    },
    getToolMode: () => state.toolMode || 'area',
    setToolMode: (mode) => {
      state.toolMode = mode || 'area';
    },
    getGraphOverlayMode: () => state.graphOverlayMode || 'off',
    setGraphOverlayMode: (mode) => {
      state.graphOverlayMode = mode || 'off';
    },
    getSelectedPlacedId: () => (state.selectedPlacedIds[0] || ''),
    getSelectedPlacedIds: () => state.selectedPlacedIds.slice(),
    setSelectedPlacedId: (id) => {
      state.selectedPlacedIds = id ? [id] : [];
      if (id) {
        releaseTrailClaim('tools', api());
        releaseTrailClaim('settings', api());
      }
    },
    setSelectedPlacedIds: (ids) => {
      const list = Array.isArray(ids) ? ids.filter(Boolean) : [];
      const seen = {};
      state.selectedPlacedIds = [];
      for (let i = 0; i < list.length; i++) {
        if (seen[list[i]]) continue;
        seen[list[i]] = true;
        state.selectedPlacedIds.push(list[i]);
      }
      if (state.selectedPlacedIds.length) {
        releaseTrailClaim('tools', api());
        releaseTrailClaim('settings', api());
      }
    },
    getToolObjTemplate: () => state.toolObjTemplate || '',
    setToolObjTemplate: (id) => {
      state.toolObjTemplate = id || '';
    },
    getToolUnitTemplate: () => state.toolUnitTemplate || '',
    setToolUnitTemplate: (id) => {
      state.toolUnitTemplate = id || '';
    },
    getToolObjTeam: () => (state.toolObjTeam != null ? state.toolObjTeam : 1),
    getToolUnitTeam: () => (state.toolUnitTeam != null ? state.toolUnitTeam : 2),
    getPlaceFilter: () => state.placeFilter || 'all',
    /** Base Snap preference for Unit/Vehicle (blocks always snap). */
    getPlaceSnap: () => !!state.placeSnap,
    setPlaceSnap: (on) => {
      state.placeSnap = !!on;
      syncPlaceSnapUi();
    },
    panelRoot: () => document.getElementById('editor-panel'),
    snapshot: () => snapshotDoc(state.doc),
    commitHistory: (prevBase, label) => commitHistory(prevBase, label),
    touch: (opts) => {
      if (state.doc) ensurePlayerSpawns(state.doc);
      writePageCache(state.doc);
      syncToolDropdownsIfChanged();
      if (!opts || !opts.skipHistory) {
        commitHistory(null, (opts && opts.historyLabel) || 'Edit');
      } else {
        refreshDirtyFlag();
      }
      updateStatusBar();
    },
    onViewState: (info) => {
      const zoomPct = info && info.zoomPct;
      const resetBtn = document.getElementById('tool-zoom-reset');
      if (resetBtn && zoomPct != null) resetBtn.textContent = zoomPct + '%';
      updateStatusBar(info);
    },
    playUiClick: () => playUiClick(),
    playUiDenial: () => playUiDenial(),
    rotateSelection: (stepRad) => rotateMapSelection(stepRad),
    paint: () => view.paint(),
    refreshPanel: () => {
      renderPanel(document.getElementById('editor-panel'), api());
      renderPlacedTray(document.getElementById('editor-placed-tray'), api());
      if (state.uiMode === 'objects') syncObjectsPreview();
    },
    confirm: (message, opts) => askConfirm(message, opts),
    alert: (message, opts) => askAlert(message, opts),
    prompt: (message, def, opts) => askPrompt(message, def, opts),
    toast: (message) => showToast(message),
  };
}

let view = {
  paint() {},
  zoomIn() {},
  zoomOut() {},
  resetView() {},
  refreshCursor() {},
};

function fillSheets(doc) {
  const sheets = sheetsFromPack(state.pack);
  if (!doc.weapons || !Object.keys(doc.weapons).length) doc.weapons = sheets.weapons;
  if (!doc.items || !Object.keys(doc.items).length) doc.items = sheets.items;
  if (!doc.skills || !Object.keys(doc.skills).length) doc.skills = sheets.skills;
  if (!doc.rules || !Object.keys(doc.rules).length) doc.rules = sheets.rules;
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix || typeof matrix !== 'object' || !Object.keys(matrix).length) doc.damageMatrix = sheets.damageMatrix;
  ensureMixSkills(doc);
  return doc;
}

/** @deprecated Prefer askAlert / askConfirm — kept as confirm for call sites. */
function askNotice(message) {
  return askConfirm(message);
}

function askClear() {
  return askConfirm('Clear the map in this tab? The page cache will be removed.', {
    title: 'Delete',
    variant: 'danger',
    okLabel: 'Delete',
    cancelLabel: 'Cancel',
  });
}

async function confirmDiscardIfDirty(actionLabel) {
  if (!fileSession.dirty || !state.doc) return true;
  return askConfirm(
    'You have unsaved changes' +
      (fileSession.displayName ? ' in ' + fileSession.displayName : '') +
      '.\nDiscard them and ' +
      (actionLabel || 'continue') +
      '?',
    {
      title: 'Unsaved changes',
      okLabel: 'Confirm',
      cancelLabel: 'Cancel',
    }
  );
}

// Craft recipes are NOT exported from here: per-record editorCraft set in
// the panel rides inside the record JSON (Export JSON / Save). The game
// derives its craft catalog from editorCraft in registry.js.
function packagedExportText(forceBake) {
  const text = exportMapText(state.doc, { forceBake: !!forceBake });
  try {
    const packaged = prepareMapForPackaging(state.doc, { forceBake: !!forceBake });
    state.doc.navGraph = packaged.navGraph;
    state.doc.tacticalWaypoints = packaged.tacticalWaypoints;
    state.doc.tacticalMeta = packaged.tacticalMeta;
    state.doc.walkableGrid = packaged.walkableGrid;
    writePageCache(state.doc);
    if (view && typeof view.paint === 'function') view.paint();
  } catch (_) {}
  return text;
}

async function doSaveMap(opts) {
  if (!state.doc) return false;
  const forceAs = !!(opts && opts.saveAs);
  const suggested =
    (fileSession.displayName && baseFileName(fileSession.displayName)) ||
    ((state.doc.name || 'untitled_map') + '.json');
  const text = packagedExportText(true);
  let result = null;
  try {
    if (forceAs || !fileSession.handle) {
      result = await saveMapFileAs(text, suggested);
    } else {
      result = await saveMapFile(text, fileSession.handle, suggested);
    }
  } catch (err) {
    await askAlert(
      'Save failed: ' + (err && err.message ? err.message : String(err)),
      { title: 'Save' }
    );
    return false;
  }
  if (!result) return false;
  if (result.handle) fileSession.handle = result.handle;
  if (result.name) fileSession.displayName = baseFileName(result.name);
  markDocClean();
  const copy = document.getElementById('editor-copy');
  if (copy) {
    copy.textContent = result.downloaded
      ? 'Exported download · ' + (fileSession.displayName || suggested)
      : 'Saved · ' + (fileSession.displayName || suggested);
  }
  showToast(result.downloaded ? 'Downloaded ' + suggested : 'Saved');
  return true;
}

async function doOpenMap(fromWork) {
  const okDiscard = await confirmDiscardIfDirty('open another map');
  if (!okDiscard) return;
  let picked = null;
  try {
    picked = await openMapFile();
  } catch (err) {
    await askAlert(
      'Open failed: ' + (err && err.message ? err.message : String(err)),
      { title: 'Open' }
    );
    return;
  }
  if (!picked) return;
  try {
    state.doc = fillSheets(parseMapFile(picked.text));
    writePageCache(state.doc);
    clearEditorIdleSelection();
    state.spawnKey = '';
    state.rulesKey = 'rule';
    resetHistory();
    fileSession.handle = picked.handle || null;
    fileSession.displayName = baseFileName(picked.name);
    fileSession.savedSnapshot = '';
    fileSession.dirty = false;
    const themeId =
      (state.doc && state.doc.themeId) ||
      (document.getElementById('editor-theme-select') || {}).value ||
      'ColdWar';
    await runLoading({
      themeArt: true,
      themeId,
      force: !packArtCatalogsReady(state.pack),
    });
    openWork();
    markDocClean();
    const copy = document.getElementById('editor-copy');
    if (copy) copy.textContent = 'Opened · ' + fileSession.displayName;
    showToast('Opened ' + fileSession.displayName);
  } catch (err) {
    const message = err.message || String(err);
    if (fromWork && state.pack && state.doc) {
      const copy = document.getElementById('editor-copy');
      if (copy) copy.textContent = message;
      show('work');
    } else {
      show('create');
      setCreateError(message);
    }
  }
}

function updateStatusBar(viewInfo) {
  const l3El = document.getElementById('editor-status-l3');
  const toolEl = document.getElementById('editor-status-tool');
  const selEl = document.getElementById('editor-status-sel');
  const zoomEl = document.getElementById('editor-status-zoom');
  if (l3El) {
    const x = viewInfo && viewInfo.l3x != null ? viewInfo.l3x : '—';
    const y = viewInfo && viewInfo.l3y != null ? viewInfo.l3y : '—';
    l3El.textContent = 'L3: ' + x + ', ' + y;
  }
  if (toolEl) {
    const mode = state.toolMode || 'area';
    let tpl = '—';
    if (mode === 'place-unit') tpl = state.toolUnitTemplate || '—';
    else if (mode === 'place-obj') tpl = state.toolObjTemplate || '—';
    toolEl.textContent = 'Tool: ' + mode + (tpl !== '—' ? ' · ' + tpl : '');
  }
  if (selEl) {
    const n = (state.selectedPlacedIds && state.selectedPlacedIds.length) || 0;
    const area = state.areaId ? 1 : 0;
    selEl.textContent = n + area + ' selected';
  }
  if (zoomEl && viewInfo && viewInfo.zoomPct != null) {
    zoomEl.textContent = viewInfo.zoomPct + '%';
  }
}

function rotateMapSelection(stepRad) {
  if (!state.doc || !stepRad) return false;
  const ids = state.selectedPlacedIds || [];
  if (!ids.length || !Array.isArray(state.doc.placedObjects)) return false;
  const want = {};
  for (let i = 0; i < ids.length; i++) want[ids[i]] = true;
  let changed = false;
  for (let i = 0; i < state.doc.placedObjects.length; i++) {
    const inst = state.doc.placedObjects[i];
    if (!inst || !want[inst.id]) continue;
    const cur = inst.facingRad != null ? Number(inst.facingRad) : 0;
    inst.facingRad = cur + stepRad;
    // Normalize to (-PI, PI]
    while (inst.facingRad > Math.PI) inst.facingRad -= Math.PI * 2;
    while (inst.facingRad <= -Math.PI) inst.facingRad += Math.PI * 2;
    changed = true;
  }
  if (!changed) return false;
  api().touch({ historyLabel: 'Rotate' });
  if (view && view.paint) view.paint();
  renderPlacedTray(document.getElementById('editor-placed-tray'), api());
  playUiClick();
  return true;
}

function duplicateMapSelection() {
  if (!state.doc) return false;
  const L3 = 64;
  let changed = false;
  const newIds = [];
  if (state.selectedPlacedIds.length && Array.isArray(state.doc.placedObjects)) {
    const want = {};
    for (let i = 0; i < state.selectedPlacedIds.length; i++) {
      want[state.selectedPlacedIds[i]] = true;
    }
    const copies = [];
    for (let i = 0; i < state.doc.placedObjects.length; i++) {
      const src = state.doc.placedObjects[i];
      if (!src || !want[src.id]) continue;
      const copy = JSON.parse(JSON.stringify(src));
      copy.id =
        (src.kind === 'unit' ? 'unit_' : 'obj_') +
        Date.now().toString(36) +
        '_' +
        Math.random().toString(36).slice(2, 6);
      copy.x = (src.x || 0) + L3;
      copy.y = (src.y || 0) + L3;
      copies.push(copy);
      newIds.push(copy.id);
    }
    if (copies.length) {
      state.doc.placedObjects = state.doc.placedObjects.concat(copies);
      changed = true;
    }
  }
  if (state.areaId && Array.isArray(state.doc.areas)) {
    const area = state.doc.areas.find((a) => a && a.id === state.areaId);
    if (area) {
      const copy = JSON.parse(JSON.stringify(area));
      copy.id = 'area_' + Date.now().toString(36);
      copy.x = (area.x || 0) + L3;
      copy.y = (area.y || 0) + L3;
      state.doc.areas.push(copy);
      state.areaId = copy.id;
      changed = true;
    }
  }
  if (!changed) return false;
  if (newIds.length) state.selectedPlacedIds = newIds;
  api().touch({ historyLabel: 'Duplicate' });
  if (view && view.paint) view.paint();
  api().refreshPanel();
  playUiClick();
  return true;
}

function softLoadEditorAudio() {
  fetch('data/pack/audio.json')
    .then((res) => (res.ok ? res.json() : null))
    .then((doc) => {
      if (!doc) return;
      installAudioPack(doc);
      warmSfxPool();
      unlockAudio();
    })
    .catch(() => {});
}

function updateTrayUi() {
  const work = document.getElementById('screen-work');
  const panelTray = document.getElementById('editor-panel-tray');
  const panelToggle = document.getElementById('editor-panel-toggle');
  const flyout = document.getElementById('tool-flyout');
  const placedTray = document.getElementById('editor-placed-tray');
  const mapMode = state.uiMode === 'map';

  // Map mode: no right TABS panel tray — Tool Palette + Flyout + Inspector only.
  if (panelTray) {
    panelTray.hidden = mapMode;
    panelTray.classList.toggle('is-collapsed', !state.panelOpen || mapMode);
  }
  if (panelToggle) {
    panelToggle.hidden = mapMode;
    panelToggle.setAttribute(
      'aria-expanded',
      !mapMode && state.panelOpen ? 'true' : 'false'
    );
    const glyph = panelToggle.querySelector('.handle-glyph');
    if (glyph) glyph.textContent = state.panelOpen ? '›' : '‹';
  }

  if (flyout && !state.toolsOpen) {
    flyout.hidden = true;
  }

  if (work) {
    work.classList.toggle('has-tools-open', state.toolsOpen);
    work.classList.toggle('panel-collapsed', mapMode || !state.panelOpen);
    work.classList.toggle('map-grid-hidden', !state.showGrid);
  }
  if (placedTray) {
    const fade = Math.max(35, Math.min(100, Number(state.trayFade) || 100));
    placedTray.style.opacity = String(fade / 100);
  }
  if (view && typeof view.syncInsets === 'function') view.syncInsets();
}

/** Swap palette glyphs for UI_Icon_* from UI_Catalog when available. */
function applyPaletteUiIcons() {
  const map = [
    ['tool-mode-select', 'UI_Icon_Select'],
    ['tool-obj-preview', 'UI_Icon_Block'],
    ['tool-unit-preview', 'UI_Icon_Unit'],
    ['tool-vehicle-preview', 'UI_Icon_Vehicle'],
    ['tool-mode-area', 'UI_Icon_Area'],
  ];
  for (let i = 0; i < map.length; i++) {
    const btn = document.getElementById(map[i][0]);
    const node = getUiCatalogNode(map[i][1]);
    if (!btn || !node) continue;
    let glyph = btn.querySelector('.palette-glyph');
    if (!glyph) continue;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '-16 -16 32 32');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    // Clone children except SizeView plate.
    const kids = node.childNodes;
    for (let k = 0; k < kids.length; k++) {
      const child = kids[k];
      if (child.nodeType !== 1) continue;
      if (child.id === 'SizeView') continue;
      svg.appendChild(child.cloneNode(true));
    }
    glyph.replaceChildren(svg);
  }
}

function activeFlyoutKind() {
  const mode = state.toolMode || 'select';
  if (mode === 'place-obj' && state.placeFilter !== 'vehicle') return 'block';
  if (mode === 'place-unit' && state.placeFilter === 'vehicle') return 'vehicle';
  if (mode === 'place-unit') return 'unit';
  return '';
}

function updateToolUi() {
  const mode = state.toolMode || 'area';
  const btnArea = document.getElementById('tool-mode-area');
  const btnSelect = document.getElementById('tool-mode-select');
  const btnBlock = document.getElementById('tool-obj-preview');
  const btnUnit = document.getElementById('tool-unit-preview');
  const btnVehicle = document.getElementById('tool-vehicle-preview');

  if (btnArea) btnArea.classList.toggle('is-active', mode === 'area');
  if (btnSelect) btnSelect.classList.toggle('is-active', mode === 'select');
  if (btnBlock) {
    btnBlock.classList.toggle(
      'is-active',
      mode === 'place-obj' && state.placeFilter !== 'vehicle'
    );
  }
  if (btnUnit) {
    btnUnit.classList.toggle(
      'is-active',
      mode === 'place-unit' && state.placeFilter !== 'vehicle'
    );
  }
  if (btnVehicle) {
    btnVehicle.classList.toggle(
      'is-active',
      (mode === 'place-unit' || mode === 'place-obj') &&
        state.placeFilter === 'vehicle'
    );
  }
  syncToolFlyout();
}

function closeAllMenus() {
  const roots = document.querySelectorAll('.editor-menu-root');
  for (let i = 0; i < roots.length; i++) {
    const btn = roots[i].querySelector('.editor-menu-btn');
    const panel = roots[i].querySelector('.editor-menu-dropdown');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (panel) panel.hidden = true;
  }
}

function reparentEditorPanel(slotId) {
  const panel = document.getElementById('editor-panel');
  const slot = document.getElementById(slotId);
  if (!panel || !slot) return panel;
  if (panel.parentNode !== slot) slot.appendChild(panel);
  panel.hidden = false;
  return panel;
}

function syncObjectsPreview() {
  // Settings Live Preview only — never clone #editor-placed-panel (Trail).
  syncObjectsLivePreview(api());
}

/**
 * WC3-style workspace mode. Preserves doc/history; reparents #editor-panel.
 * @param {'map'|'objects'|'rules'} mode
 */
function setUiMode(mode) {
  const next =
    mode === 'objects' || mode === 'rules' || mode === 'map' ? mode : 'map';
  state.uiMode = next;
  const work = document.getElementById('screen-work');
  if (work) work.dataset.mode = next;

  // Top bar mode tabs
  const modeIds = ['map', 'objects', 'rules'];
  for (let i = 0; i < modeIds.length; i++) {
    const tab = document.getElementById('editor-mode-' + modeIds[i]);
    const on = modeIds[i] === next;
    if (tab) {
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  // Map is always the backdrop; Objects/Rules open as window panels over it.
  syncOverlayWindows(next, { onCloseToMap: () => setUiMode('map') });

  // Mode switch: wipe trailClaim + Trail panel so nothing stale leaks across modes.
  clearTrailPreview();
  releaseTrailClaim('settings', api());
  releaseTrailClaim('tools', api());

  let panel = document.getElementById('editor-panel');
  // Objects/Rules render into workspace hosts; #editor-panel stays a hidden logical root.
  if (panel) panel.hidden = true;
  if (next === 'objects' || next === 'rules') {
    mountWorkspaceSplit(next);
  }

  const tabNow = state.tab || 'area';
  if (next === 'rules') {
    if (tabNow !== 'area' && tabNow !== 'spawn' && tabNow !== 'rules') {
      state.tab = 'rules';
    }
  } else if (next === 'objects') {
    if (!isObjectsModeTabId(tabNow)) {
      state.tab = 'unit';
    }
  }

  if (panel && state.doc && next !== 'map') {
    renderPanel(panel, api());
  }
  if (state.doc) {
    renderPlacedTray(document.getElementById('editor-placed-tray'), api());
  }
  syncObjectsPreview();
  updateTrayUi();
  if (view && typeof view.paint === 'function') {
    view.paint();
    if (typeof view.syncInsets === 'function') view.syncInsets();
  }
  closeAllMenus();
}

function isObjectsModeTabId(tabId) {
  return (
    tabId === 'unit' ||
    tabId === 'weapon' ||
    tabId === 'skill' ||
    String(tabId || '').indexOf('item:') === 0
  );
}

function deleteSelection() {
  if (!state.doc) return false;
  if (state.selectedPlacedIds.length && Array.isArray(state.doc.placedObjects)) {
    const drop = {};
    for (let i = 0; i < state.selectedPlacedIds.length; i++) {
      drop[state.selectedPlacedIds[i]] = true;
    }
    const nextList = state.doc.placedObjects.filter(
      (item) => item && !drop[item.id]
    );
    if (nextList.length !== state.doc.placedObjects.length) {
      state.doc.placedObjects = nextList;
      state.selectedPlacedIds = [];
      api().touch();
      view.paint();
      api().refreshPanel();
      return true;
    }
  }
  if (state.areaId && Array.isArray(state.doc.areas)) {
    state.doc.areas = state.doc.areas.filter((a) => a && a.id !== state.areaId);
    state.areaId = '';
    api().touch();
    view.paint();
    api().refreshPanel();
    return true;
  }
  return false;
}

let lastDropdownSig = '';

function nonPendingIds(map) {
  return Object.keys(map || {}).filter((id) => map[id] && !map[id].pending);
}

function toolObjectIds(doc) {
  const items = (doc && doc.items) || {};
  return Object.keys(items).filter((id) => {
    const rec = items[id];
    if (!rec || rec.pending) return false;
    const cat = itemCategory(rec);
    // Placeables + Turret. Vehicle is a unit-host → Unit Tool Draw.
    return isBlockTabKind(cat) || cat === 'Turret';
  });
}

function toolVehicleIds(doc) {
  const items = (doc && doc.items) || {};
  return Object.keys(items).filter((id) => {
    const rec = items[id];
    return !!(rec && !rec.pending && itemCategory(rec) === 'Vehicle');
  });
}

/** Unit picker = unit sheets + Vehicle items (real unit-host placeables). */
function toolUnitIds(doc) {
  return nonPendingIds(doc && doc.units).concat(toolVehicleIds(doc));
}

let flyoutTooltipEl = null;

function ensureFlyoutTooltip() {
  if (flyoutTooltipEl) return flyoutTooltipEl;
  flyoutTooltipEl = document.createElement('div');
  flyoutTooltipEl.id = 'tool-flyout-tooltip';
  flyoutTooltipEl.className = 'tool-flyout-tooltip';
  flyoutTooltipEl.hidden = true;
  document.body.appendChild(flyoutTooltipEl);
  return flyoutTooltipEl;
}

function showFlyoutTooltip(text, clientX, clientY) {
  const tip = ensureFlyoutTooltip();
  tip.textContent = text || '';
  tip.hidden = !text;
  if (!text) return;
  tip.style.left = Math.round(clientX + 14) + 'px';
  tip.style.top = Math.round(clientY + 14) + 'px';
}

function hideFlyoutTooltip() {
  if (flyoutTooltipEl) flyoutTooltipEl.hidden = true;
}

/** Event-driven: clear hover trail/live preview back to selected record. */
function clearHoverPreviewClaims() {
  hideFlyoutTooltip();
  releaseTrailClaim('tools', api());
  releaseTrailClaim('settings', api());
  if (state.uiMode === 'objects') syncObjectsLivePreview(api());
  else clearTrailPreview();
}

function refreshTrailFromTools() {
  releaseTrailClaim('tools', api());
}

function refreshSlotPreview(kind, overrideId) {
  const previewKind = kind === 'object' || kind === 'block' ? 'object' : 'unit';
  const templateId =
    overrideId ||
    (previewKind === 'unit' ? state.toolUnitTemplate : state.toolObjTemplate);
  if (overrideId) {
    renderCatalogTrailPreview(
      document.getElementById('editor-placed-tray'),
      api(),
      previewKind,
      overrideId,
      'tools'
    );
  } else {
    refreshTrailFromTools();
  }
  if (state.uiMode === 'objects') syncObjectsPreview();
}

function closeToolFlyout() {
  const flyout = document.getElementById('tool-flyout');
  if (flyout) flyout.hidden = true;
  hideFlyoutTooltip();
  clearHoverPreviewClaims();
}

function closeToolPickers() {
  // Legacy name — flyout stays open until × / Select / Area / toggle off.
  hideFlyoutTooltip();
}

function flyoutIdsForKind(kind) {
  if (kind === 'block') return toolObjectIds(state.doc);
  if (kind === 'vehicle') return toolVehicleIds(state.doc);
  if (kind === 'unit') {
    return nonPendingIds(state.doc && state.doc.units);
  }
  return [];
}

function applyFlyoutTileSize(px) {
  const size = Math.max(40, Math.min(96, Math.round(Number(px) || 56)));
  state.flyoutTileSize = size;
  const grid = document.getElementById('tool-flyout-grid');
  if (grid) grid.style.setProperty('--flyout-tile-size', size + 'px');
}

function syncPlaceSnapUi() {
  const snapBtn = document.getElementById('tool-place-snap');
  const freeBtn = document.getElementById('tool-place-free');
  if (snapBtn) snapBtn.classList.toggle('is-on', !!state.placeSnap);
  if (freeBtn) freeBtn.classList.toggle('is-on', !state.placeSnap);
}

function fillToolFlyoutGrid(kind) {
  const grid = document.getElementById('tool-flyout-grid');
  if (!grid) return;
  applyFlyoutTileSize(state.flyoutTileSize);
  const ids = flyoutIdsForKind(kind);
  const selected =
    kind === 'block' ? state.toolObjTemplate || '' : state.toolUnitTemplate || '';
  const thumbKind = kind === 'block' ? 'object' : 'unit';
  grid.replaceChildren();

  const appendCell = (id, label) => {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className =
      'tool-flyout-cell' +
      (id === selected ? ' is-selected' : '') +
      (!id ? ' is-empty' : '');
    cell.setAttribute('role', 'option');
    cell.setAttribute('aria-selected', id === selected ? 'true' : 'false');
    cell.dataset.id = id;
    cell.dataset.label = (label || '').toLowerCase();
    cell.title = label;
    if (!id) cell.textContent = '—';
    else {
      renderTemplateThumb(cell, state.doc, state.pack, thumbKind, id);
    }
    cell.addEventListener('pointerenter', (ev) => {
      showFlyoutTooltip(label, ev.clientX, ev.clientY);
      if (id) refreshSlotPreview(thumbKind, id);
      else clearHoverPreviewClaims();
    });
    cell.addEventListener('pointermove', (ev) => {
      if (!cell.matches(':hover')) return;
      showFlyoutTooltip(label, ev.clientX, ev.clientY);
    });
    cell.addEventListener('pointerleave', () => {
      hideFlyoutTooltip();
      clearHoverPreviewClaims();
    });
    cell.addEventListener('click', () => {
      playUiClick();
      if (kind === 'block') state.toolObjTemplate = id;
      else state.toolUnitTemplate = id;
      fillToolFlyoutGrid(kind);
      clearHoverPreviewClaims();
      refreshSlotPreview(thumbKind);
      updateStatusBar();
      if (view && typeof view.paint === 'function') view.paint();
    });
    grid.appendChild(cell);
  };

  appendCell('', '—');
  for (let i = 0; i < ids.length; i++) {
    appendCell(ids[i], formatCatalogId(ids[i]));
  }
  if ((kind === 'vehicle' || kind === 'unit' || kind === 'block') && !ids.length) {
    const note = document.createElement('p');
    note.className = 'tool-flyout-empty-note';
    note.textContent =
      kind === 'vehicle'
        ? 'No Vehicle records yet — add one under Objects, or leave as —.'
        : kind === 'unit'
          ? 'No Unit records yet — add one under Objects, or leave as —.'
          : 'No Block / structure records yet — add one under Objects, or leave as —.';
    grid.appendChild(note);
  }
}

function syncToolFlyout() {
  const flyout = document.getElementById('tool-flyout');
  if (!flyout) return;
  const kind = activeFlyoutKind();
  if (!kind || !state.toolsOpen || state.uiMode !== 'map') {
    flyout.hidden = true;
    hideFlyoutTooltip();
    return;
  }
  const title = document.getElementById('tool-flyout-title');
  if (title) {
    title.textContent =
      kind === 'block' ? 'Block' : kind === 'vehicle' ? 'Vehicle' : 'Unit';
  }
  const teamObj = document.getElementById('tool-flyout-team-obj-wrap');
  const teamUnit = document.getElementById('tool-flyout-team-unit-wrap');
  const snapWrap = document.getElementById('tool-flyout-snap-wrap');
  if (teamObj) teamObj.hidden = kind !== 'block';
  if (teamUnit) teamUnit.hidden = kind === 'block';
  if (snapWrap) snapWrap.hidden = kind === 'block';
  syncPlaceSnapUi();
  flyout.hidden = false;
  fillToolFlyoutGrid(kind);
}

/** @deprecated Compat for syncToolDropdowns — rebuilds flyout grid. */
function fillToolPicker(kind, ids, currentId) {
  if (kind === 'unit') state.toolUnitTemplate = currentId || state.toolUnitTemplate || '';
  else state.toolObjTemplate = currentId || state.toolObjTemplate || '';
  if (activeFlyoutKind()) fillToolFlyoutGrid(activeFlyoutKind());
}

function packTeamsFallback() {
  const pack = state.pack;
  if (!pack) return null;
  if (Array.isArray(pack.teams)) return pack.teams;
  const gp = pack.gamePack && pack.gamePack.pack;
  return gp && Array.isArray(gp.teams) ? gp.teams : null;
}

/** Tools Team selects = Rules teams only + nature (0). */
function fillToolTeamSelect(selectEl, currentTeam, fallbackTeam) {
  if (!selectEl || !state.doc) return fallbackTeam | 0;
  const opts = teamSelectOptions(state.doc, { includeNeutral: true }, packTeamsFallback());
  const allowed = Object.create(null);
  selectEl.innerHTML = '';
  for (let i = 0; i < opts.length; i++) {
    const row = opts[i];
    allowed[row.value] = true;
    const opt = document.createElement('option');
    opt.value = row.value;
    opt.textContent = row.label;
    selectEl.appendChild(opt);
  }
  let next = currentTeam != null ? currentTeam | 0 : fallbackTeam | 0;
  if (!allowed[String(next)]) {
    next = fallbackTeam | 0;
    if (!allowed[String(next)]) {
      next = firstTeamId(state.doc, packTeamsFallback()) || 0;
    }
  }
  selectEl.value = String(next);
  return next;
}

function syncToolTeamSelects() {
  if (!state.doc) return;
  const fallback = firstTeamId(state.doc, packTeamsFallback()) || 1;
  const objTeam = document.getElementById('tool-obj-team');
  const unitTeam = document.getElementById('tool-unit-team');
  state.toolObjTeam = fillToolTeamSelect(objTeam, state.toolObjTeam, fallback);
  state.toolUnitTeam = fillToolTeamSelect(
    unitTeam,
    state.toolUnitTeam,
    fallback
  );
}

function syncToolDropdownsIfChanged() {
  if (!state.doc) return;
  const itemIds = toolObjectIds(state.doc);
  const unitIds = toolUnitIds(state.doc);
  const teamIds = (state.doc.teams || [])
    .map((row) => (row && row.id != null ? row.id : ''))
    .join(',');
  const sig = itemIds.join(',') + '|' + unitIds.join(',') + '|t:' + teamIds;
  if (sig !== lastDropdownSig) {
    syncToolDropdowns();
  } else {
    syncToolTeamSelects();
    refreshSlotPreview('object');
    refreshSlotPreview('unit');
  }
}

function syncToolDropdowns() {
  if (!state.doc) return;
  const itemIds = toolObjectIds(state.doc);
  const unitIds = toolUnitIds(state.doc);
  const teamIds = (state.doc.teams || [])
    .map((row) => (row && row.id != null ? row.id : ''))
    .join(',');
  lastDropdownSig = itemIds.join(',') + '|' + unitIds.join(',') + '|t:' + teamIds;

  // Event-driven: clear stale picks only — never auto-select ids[0].
  if (state.toolObjTemplate && itemIds.indexOf(state.toolObjTemplate) < 0) {
    state.toolObjTemplate = '';
  }
  if (state.toolUnitTemplate && unitIds.indexOf(state.toolUnitTemplate) < 0) {
    state.toolUnitTemplate = '';
  }

  fillToolPicker('object', itemIds, state.toolObjTemplate);
  fillToolPicker('unit', unitIds, state.toolUnitTemplate);
  refreshSlotPreview('object');
  refreshSlotPreview('unit');
  syncToolTeamSelects();
  syncToolFlyout();
}

/** Reset sheet / tool / placed / trail until the user clicks something. */
function clearEditorIdleSelection() {
  state.sheetIds = { unitId: '', weaponId: '', itemId: '', skillId: '' };
  state.toolObjTemplate = '';
  state.toolUnitTemplate = '';
  state.selectedPlacedIds = [];
  state.areaId = '';
  clearTrailPreview();
  releaseTrailClaim('settings', api());
  releaseTrailClaim('tools', api());
}

function openWork() {
  syncToolDropdowns();
  updateToolUi();
  updateTrayUi();
  resetHistory();
  updateDocChrome();
  show('work');
  setUiMode(state.uiMode || 'map');
  view.paint();
  view.refreshCursor();
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return !!target.isContentEditable;
}

function switchTool(mode) {
  state.toolMode = mode;
  updateToolUi();
  view.refreshCursor();
  view.paint();
}

function bindToolFlyout() {
  const closeBtn = document.getElementById('tool-flyout-close');
  const search = document.getElementById('tool-flyout-search');
  const grid = document.getElementById('tool-flyout-grid');
  const snapBtn = document.getElementById('tool-place-snap');
  const freeBtn = document.getElementById('tool-place-free');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      playUiClick();
      closeToolFlyout();
    });
  }
  if (search) {
    search.addEventListener('input', () => {
      const q = String(search.value || '').trim().toLowerCase();
      const cells = document.querySelectorAll('#tool-flyout-grid .tool-flyout-cell');
      for (let i = 0; i < cells.length; i++) {
        const el = cells[i];
        const id = el.dataset.id || '';
        const label = el.dataset.label || '';
        el.hidden = !!(q && id && id.toLowerCase().indexOf(q) < 0 && label.indexOf(q) < 0);
      }
    });
  }
  if (grid) {
    applyFlyoutTileSize(state.flyoutTileSize);
    grid.addEventListener(
      'wheel',
      (event) => {
        if (!event.ctrlKey) return;
        event.preventDefault();
        const step = event.deltaY > 0 ? -4 : 4;
        applyFlyoutTileSize((state.flyoutTileSize || 56) + step);
      },
      { passive: false }
    );
  }
  if (snapBtn) {
    snapBtn.addEventListener('click', () => {
      playUiClick();
      state.placeSnap = true;
      syncPlaceSnapUi();
      if (view && typeof view.paint === 'function') view.paint();
    });
  }
  if (freeBtn) {
    freeBtn.addEventListener('click', () => {
      playUiClick();
      state.placeSnap = false;
      syncPlaceSnapUi();
      if (view && typeof view.paint === 'function') view.paint();
    });
  }
  syncPlaceSnapUi();
}

function bindMenubar() {
  const nav = document.querySelector('.editor-menu-nav');
  if (nav) {
    nav.addEventListener('click', (event) => {
      const btn = event.target && event.target.closest && event.target.closest('.editor-menu-btn');
      if (btn) {
        event.stopPropagation();
        const name = btn.getAttribute('data-menu');
        const root = btn.closest('.editor-menu-root');
        const panel = root && root.querySelector('.editor-menu-dropdown');
        const open = panel && panel.hidden;
        closeAllMenus();
        if (open && panel) {
          panel.hidden = false;
          btn.setAttribute('aria-expanded', 'true');
        }
        return;
      }
      const item = event.target && event.target.closest && event.target.closest('[data-action]');
      if (!item) return;
      const action = item.getAttribute('data-action');
      closeAllMenus();
      if (action === 'new') document.getElementById('editor-new').click();
      else if (action === 'open') document.getElementById('editor-open').click();
      else if (action === 'save') document.getElementById('editor-save').click();
      else if (action === 'save-as') document.getElementById('editor-save-as').click();
      else if (action === 'export') document.getElementById('editor-export').click();
      else if (action === 'undo') performUndo();
      else if (action === 'redo') performRedo();
      else if (action === 'delete') deleteSelection();
      else if (action === 'toggle-panel') {
        state.panelOpen = !state.panelOpen;
        writeTrayPrefs();
        updateTrayUi();
      } else if (action === 'toggle-tools') {
        state.toolsOpen = !state.toolsOpen;
        writeTrayPrefs();
        updateTrayUi();
        if (state.toolsOpen && activeFlyoutKind()) syncToolFlyout();
        else closeToolFlyout();
      } else if (action === 'toggle-grid') {
        state.showGrid = !state.showGrid;
        updateTrayUi();
        if (view && view.paint) view.paint();
      }
    });
  }

  window.addEventListener('pointerdown', (event) => {
    const t = event.target;
    if (t && t.closest && t.closest('.editor-menu-root')) return;
    closeAllMenus();
  });

  const fade = document.getElementById('editor-tray-fade');
  if (fade) {
    fade.addEventListener('input', () => {
      state.trayFade = Number(fade.value) || 100;
      updateTrayUi();
    });
  }

  const modeSwitch = document.querySelector('.editor-mode-switch');
  if (modeSwitch) {
    modeSwitch.addEventListener('click', (event) => {
      const tab = event.target && event.target.closest && event.target.closest('[data-ui-mode]');
      if (!tab) return;
      playUiSelect();
      setUiMode(tab.getAttribute('data-ui-mode'));
    });
  }

  const fadeToggle = document.getElementById('editor-placed-fade-toggle');
  if (fadeToggle) {
    fadeToggle.addEventListener('click', () => {
      state.trayFade = state.trayFade <= 50 ? 100 : 45;
      const range = document.getElementById('editor-tray-fade');
      if (range) range.value = String(state.trayFade);
      updateTrayUi();
    });
  }
}

function bindWork() {
  bindMenubar();
  bindToolFlyout();

  const btnArea = document.getElementById('tool-mode-area');
  const btnSelect = document.getElementById('tool-mode-select');
  const btnObjPreview = document.getElementById('tool-obj-preview');
  const btnUnitPreview = document.getElementById('tool-unit-preview');
  const btnVehicle = document.getElementById('tool-vehicle-preview');
  const objTeam = document.getElementById('tool-obj-team');
  const unitTeam = document.getElementById('tool-unit-team');

  const btnUndo = document.getElementById('editor-undo');
  const btnRedo = document.getElementById('editor-redo');
  const btnZoomIn = document.getElementById('tool-zoom-in');
  const btnZoomOut = document.getElementById('tool-zoom-out');
  const btnZoomReset = document.getElementById('tool-zoom-reset');
  const btnPanelToggle = document.getElementById('editor-panel-toggle');

  if (btnArea) btnArea.addEventListener('click', () => {
    playUiClick();
    state.placeFilter = 'all';
    switchTool('area');
    closeToolFlyout();
    updateStatusBar();
  });
  if (btnSelect) btnSelect.addEventListener('click', () => {
    playUiClick();
    state.placeFilter = 'all';
    switchTool('select');
    closeToolFlyout();
    updateStatusBar();
  });
  if (btnObjPreview) btnObjPreview.addEventListener('click', () => {
    playUiClick();
    const flyout = document.getElementById('tool-flyout');
    const already =
      state.toolMode === 'place-obj' &&
      state.placeFilter !== 'vehicle' &&
      flyout &&
      !flyout.hidden;
    if (already) {
      closeToolFlyout();
      return;
    }
    state.toolsOpen = true;
    state.placeFilter = 'block';
    switchTool('place-obj');
    syncToolDropdowns();
    updateStatusBar();
  });
  if (btnUnitPreview) btnUnitPreview.addEventListener('click', () => {
    playUiClick();
    const flyout = document.getElementById('tool-flyout');
    const already =
      state.toolMode === 'place-unit' &&
      state.placeFilter !== 'vehicle' &&
      flyout &&
      !flyout.hidden;
    if (already) {
      closeToolFlyout();
      return;
    }
    state.toolsOpen = true;
    state.placeFilter = 'all';
    if (state.toolUnitTemplate) {
      const units = nonPendingIds(state.doc && state.doc.units);
      if (units.indexOf(state.toolUnitTemplate) < 0) state.toolUnitTemplate = '';
    }
    switchTool('place-unit');
    syncToolDropdowns();
    updateStatusBar();
  });
  if (btnVehicle) btnVehicle.addEventListener('click', () => {
    playUiClick();
    const flyout = document.getElementById('tool-flyout');
    const already =
      state.toolMode === 'place-unit' &&
      state.placeFilter === 'vehicle' &&
      flyout &&
      !flyout.hidden;
    if (already) {
      closeToolFlyout();
      return;
    }
    state.placeFilter = 'vehicle';
    const vehicles = toolVehicleIds(state.doc);
    if (vehicles.indexOf(state.toolUnitTemplate) < 0) {
      state.toolUnitTemplate = '';
    }
    state.toolsOpen = true;
    switchTool('place-unit');
    syncToolDropdowns();
    updateStatusBar();
  });

  if (objTeam) {
    objTeam.addEventListener('change', () => {
      state.toolObjTeam = Number(objTeam.value) || 0;
    });
  }
  if (unitTeam) {
    unitTeam.addEventListener('change', () => {
      state.toolUnitTeam = Number(unitTeam.value) || 0;
    });
  }

  window.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (!target || !target.closest) return;
    if (target.closest('#tool-flyout') || target.closest('.tool-picker') || target.closest('.tool-picker-menu')) {
      return;
    }
    // Outside list/picker: clear hover preview (keep flyout open).
    clearHoverPreviewClaims();
  });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      clearHoverPreviewClaims();
      hideFlyoutTooltip();
    }
  });

  if (btnUndo) btnUndo.addEventListener('click', performUndo);
  if (btnRedo) btnRedo.addEventListener('click', performRedo);
  if (btnZoomIn) btnZoomIn.addEventListener('click', () => view.zoomIn());
  if (btnZoomOut) btnZoomOut.addEventListener('click', () => view.zoomOut());
  if (btnZoomReset) btnZoomReset.addEventListener('click', () => view.resetView());

  if (btnPanelToggle) {
    btnPanelToggle.addEventListener('click', () => {
      state.panelOpen = !state.panelOpen;
      writeTrayPrefs();
      updateTrayUi();
    });
  }

  document.getElementById('editor-export').addEventListener('click', () => {
    if (!state.doc) return;
    const name =
      (fileSession.displayName && baseFileName(fileSession.displayName)) ||
      ((state.doc.name || 'untitled_map') + '.json');
    const text = packagedExportText(true);
    downloadText(text, name.endsWith('.json') ? name : name + '.json');
    const copy = document.getElementById('editor-copy');
    if (copy) copy.textContent = 'Exported · ' + name;
    showToast('Exported ' + name);
  });

  const btnOpen = document.getElementById('editor-open');
  if (btnOpen) {
    btnOpen.addEventListener('click', () => {
      doOpenMap(true);
    });
  }
  const btnSave = document.getElementById('editor-save');
  if (btnSave) {
    btnSave.addEventListener('click', () => {
      doSaveMap({ saveAs: false });
    });
  }
  const btnSaveAs = document.getElementById('editor-save-as');
  if (btnSaveAs) {
    btnSaveAs.addEventListener('click', () => {
      doSaveMap({ saveAs: true });
    });
  }

  function syncGraphToolButtons() {
    const mode = state.graphOverlayMode || 'off';
    const ids = [
      ['tool-graph-auto', 'graph'],
      ['tool-graph-check', 'quality'],
      ['tool-graph-manual', 'manual'],
    ];
    for (let i = 0; i < ids.length; i++) {
      const btn = document.getElementById(ids[i][0]);
      if (!btn) continue;
      btn.classList.toggle('is-active', mode === ids[i][1]);
    }
  }

  const btnGraphAuto = document.getElementById('tool-graph-auto');
  const btnGraphCheck = document.getElementById('tool-graph-check');
  const btnGraphManual = document.getElementById('tool-graph-manual');
  if (btnGraphAuto) {
    btnGraphAuto.addEventListener('click', () => {
      if (!state.doc) return;
      bakeTacticalData(state.doc, { force: true });
      writePageCache(state.doc);
      state.graphOverlayMode = 'graph';
      syncGraphToolButtons();
      view.paint();
      askAlert(
        'Auto-bake done: ' +
          ((state.doc.navGraph && state.doc.navGraph.nodes && state.doc.navGraph.nodes.length) || 0) +
          ' nodes, ' +
          ((state.doc.tacticalWaypoints && state.doc.tacticalWaypoints.length) || 0) +
          ' cover points.',
        { title: 'Bake Graph' }
      );
    });
  }
  if (btnGraphCheck) {
    btnGraphCheck.addEventListener('click', () => {
      if (!state.doc) return;
      if (!state.doc.navGraph || !state.doc.navGraph.nodes || !state.doc.navGraph.nodes.length) {
        bakeTacticalData(state.doc, { force: true });
      }
      const issues = assessNavGraphQuality(state.doc);
      state.graphOverlayMode = 'quality';
      syncGraphToolButtons();
      view.paint();
      if (!issues.length) {
        askAlert('Graph quality: OK — no disconnected / weak-cover issues flagged.', {
          title: 'Check Graph',
        });
      } else {
        askAlert(
          'Graph quality:\n' + issues.map((x) => '• ' + x.message).join('\n'),
          { title: 'Check Graph' }
        );
      }
    });
  }
  if (btnGraphManual) {
    btnGraphManual.addEventListener('click', () => {
      state.graphOverlayMode =
        state.graphOverlayMode === 'manual' ? 'off' : 'manual';
      syncGraphToolButtons();
      view.paint();
      if (state.graphOverlayMode === 'manual') {
        askAlert(
          'Manual cleanup: click a cover square to toggle manualOverride. Auto-bake will keep those points.',
          { title: 'Edit Cover' }
        );
      }
    });
  }

  const btnTestPlay = document.getElementById('editor-test-play');
  if (btnTestPlay) {
    btnTestPlay.addEventListener('click', () => {
      const detail = { doc: state.doc, pack: state.pack };
      try {
        window.dispatchEvent(new CustomEvent('editor:testPlay', { detail }));
      } catch (_) {}
      const handoff = () => {
        try {
          // Same bytes as Export — 1 file = 1 map, then Gameplay loads that JSON.
          const exported = exportMapText(state.doc);
          const doc = JSON.parse(exported);
          writeEditorTestPlay(doc, {
            name: doc && doc.name,
            from: 'editor',
            exported: true,
            pathCols: doc.pathCols,
            pathRows: doc.pathRows,
            gameMode:
              (doc && doc.gameMode) ||
              (doc && doc.rules && doc.rules.gameMode) ||
              'FLAT_SURVIVAL',
          });
        } catch (err) {
          askAlert(
            'Test Play handoff failed: ' +
              (err && err.message ? err.message : String(err)),
            { title: 'Test Play' }
          );
          return;
        }
        // ?skip=1: boot fast-path (pack only) — test play reaches the match sooner.
        window.location.href = 'index.html?skip=1#/loading#from=editor';
      };
      if (typeof window.onEditorTestPlay === 'function') {
        try {
          const maybe = window.onEditorTestPlay(detail);
          if (maybe === false) return;
        } catch (_) {}
      }
      handoff();
    });
  }

  document.getElementById('editor-import').addEventListener('change', async (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = '';
    if (!file) return;
    const okDiscard = await confirmDiscardIfDirty('import another map');
    if (!okDiscard) return;
    await importMapFromFile(file, { fromWork: true });
  });

  document.getElementById('editor-new').addEventListener('click', async () => {
    // Keep themeFailures — broken themes stay locked for this session.
    if (fileSession.dirty) {
      const discard = await confirmDiscardIfDirty('create a new map');
      if (!discard) return;
    } else {
      const yes = await askClear();
      if (!yes) return;
    }
    clearPageCache();
    clearFileSession();
    state.doc = null;
    clearEditorIdleSelection();
    state.spawnKey = '';
    state.rulesKey = 'rule';
    resetHistory();
    resetCreateFormDefaults();
    fillThemeSelect();
    show('create');
  });

  window.addEventListener('keydown', (event) => {
    const modal = document.getElementById('editor-matrix-modal');
    const notice = document.getElementById('editor-notice');

    if (event.key === 'Escape') {
      closeToolPickers();
      if (modal && !modal.hidden) {
        modal.hidden = true;
        event.preventDefault();
        return;
      }
      if (notice && !notice.hidden) {
        const cancelBtn = document.getElementById('editor-notice-cancel');
        if (cancelBtn) cancelBtn.click();
        event.preventDefault();
        return;
      }
      if (screens.work && !screens.work.hidden && state.doc) {
        if (state.selectedPlacedIds.length || state.areaId) {
          state.selectedPlacedIds = [];
          state.areaId = '';
          view.paint();
          api().refreshPanel();
          event.preventDefault();
          return;
        }
        if (state.toolMode !== 'area') {
          switchTool('area');
          event.preventDefault();
          return;
        }
      }
    }

    if (!state.doc || !screens.work || screens.work.hidden) return;
    if ((modal && !modal.hidden) || (notice && !notice.hidden)) return;
    if (isTypingTarget(event.target)) return;

    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      const key = (event.key || '').toLowerCase();
      if (key === 'z') {
        if (event.shiftKey) performRedo();
        else performUndo();
        event.preventDefault();
        return;
      }
      if (key === 'y') {
        performRedo();
        event.preventDefault();
        return;
      }
      if (key === 's') {
        event.preventDefault();
        doSaveMap({ saveAs: !!event.shiftKey });
        return;
      }
      if (key === 'o') {
        event.preventDefault();
        doOpenMap(true);
        return;
      }
      if (key === 'd') {
        event.preventDefault();
        if (state.uiMode === 'map') duplicateMapSelection();
        return;
      }
    }

    if ((event.key === 'r' || event.key === 'R') && state.uiMode === 'map') {
      event.preventDefault();
      rotateMapSelection(event.shiftKey ? Math.PI / 4 : Math.PI / 2);
      return;
    }

    if (event.key === 'F3') {
      event.preventDefault();
      setUiMode('map');
      return;
    }
    if (event.key === 'F4') {
      event.preventDefault();
      setUiMode(state.uiMode === 'objects' ? 'rules' : 'objects');
      return;
    }
    if (event.key === 'F5') {
      event.preventDefault();
      const btn = document.getElementById('editor-test-play');
      if (btn) btn.click();
      return;
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (state.selectedPlacedIds.length && Array.isArray(state.doc.placedObjects)) {
        const drop = {};
        for (let i = 0; i < state.selectedPlacedIds.length; i++) drop[state.selectedPlacedIds[i]] = true;
        const nextList = state.doc.placedObjects.filter((item) => item && !drop[item.id]);
        if (nextList.length !== state.doc.placedObjects.length) {
          state.doc.placedObjects = nextList;
          state.selectedPlacedIds = [];
          api().touch();
          view.paint();
          api().refreshPanel();
          event.preventDefault();
          return;
        }
      }
      if (state.areaId && Array.isArray(state.doc.areas)) {
        const nextAreas = state.doc.areas.filter((row) => row.id !== state.areaId);
        if (nextAreas.length !== state.doc.areas.length) {
          state.doc.areas = nextAreas;
          state.areaId = '';
          api().touch();
          view.paint();
          api().refreshPanel();
          event.preventDefault();
          return;
        }
      }
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === '=' || event.key === '+') {
        view.zoomIn();
        event.preventDefault();
      } else if (event.key === '-') {
        view.zoomOut();
        event.preventDefault();
      } else if (event.key === '0') {
        view.resetView();
        event.preventDefault();
      }
    }
  });
}

/** Theme SVG catalogs loaded (Ready). Art pools stay empty until lazy preview / Apply / map paint. */
function packArtCatalogsReady(pack) {
  return !!(pack && pack.unitArt && String(pack.unitArt).indexOf('<svg') >= 0);
}

function packDefsReady(pack) {
  return !!(pack && pack.units && pack.weapons && pack.items);
}

/**
 * Load pack defs and/or theme art.
 * Menu→Editor: defs only until Create confirms theme.
 * @param {{ force?: boolean, themeArt?: boolean, themeId?: string }} [opts]
 */
async function runLoading(opts) {
  const force = !!(opts && opts.force);
  const loadArt = !!(opts && opts.themeArt);
  void ensureEditorLoadingArtwork();
  show('loading');
  const label = document.getElementById('editor-load-label');
  const error = document.getElementById('editor-load-error');
  const fill = document.getElementById('editor-load-fill');
  const pctEl = document.getElementById('editor-load-pct');
  if (error) error.textContent = '';
  let progress = 4;
  const setProgress = (pct, text) => {
    progress = Math.max(0, Math.min(100, pct));
    editorLoadingProgress = progress;
    if (text) editorLoadingLabel = text;
    if (label) label.textContent = text || label.textContent;
    if (fill) fill.style.width = progress + '%';
    if (pctEl) pctEl.textContent = 'Loading ' + Math.round(progress) + '%';
    updateMainLoadingArtwork(editorLoadingSvg, progress, editorLoadingLabel);
  };
  if (!force && loadArt && packArtCatalogsReady(state.pack)) {
    setProgress(100, 'Ready (cached catalogs)');
    return state.pack;
  }
  if (!force && !loadArt && packDefsReady(state.pack) && !packArtCatalogsReady(state.pack)) {
    setProgress(100, 'Pack defs ready');
    return state.pack;
  }
  const themeId = (opts && opts.themeId) || undefined;
  if (loadArt && themeId && !isThemeUsable(themeId)) {
    const reason =
      (themeFailures[themeId] && themeFailures[themeId].reason) ||
      ('Theme "' + themeId + '" is not usable');
    if (error) error.textContent = reason;
    throw new Error(reason);
  }
  setProgress(4, loadArt ? 'Confirm theme — loading art…' : 'Reading pack…');
  try {
    if (themeId) setActiveTheme(themeId);
    if (!packDefsReady(state.pack) || (force && !loadArt)) {
      state.pack = await loadPackDefs((text) => {
        setProgress(Math.min(40, progress + 4), text);
      });
    }
    if (loadArt) {
      await loadThemeArtIntoPack(state.pack, (text) => {
        setProgress(Math.min(92, progress + 4), text);
      });
      const warns = state.pack && state.pack.artPoolWarnings;
      if (warns && warns.length) {
        const msg = warns.slice(0, 3).join(' · ');
        if (error) error.textContent = msg;
        console.warn('[editor] art catalog warnings:', warns);
        setCreateError(msg);
      }
      setProgress(96, 'UI theme swatches…');
      await loadUiThemeCatalog({ themeId: themeId || ACTIVE_THEME, force: true });
      applyPaletteUiIcons();
    } else {
      // Soft load UI chrome even before Create confirms full theme art.
      await loadUiThemeCatalog({ themeId: themeId || ACTIVE_THEME });
      applyPaletteUiIcons();
    }
    setProgress(100, 'Ready');
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (error) error.textContent = msg;
    if (loadArt && themeId) markThemeFailed(themeId, msg);
    throw err;
  }
  return state.pack;
}

function themeManifestOk(themeId) {
  const themes = listThemes();
  for (let i = 0; i < themes.length; i++) {
    if (themes[i].id === themeId) return themes[i].ok !== false;
  }
  return true;
}

function isThemeUsable(themeId) {
  if (!themeId) return false;
  if (!themeManifestOk(themeId)) return false;
  if (themeFailures[themeId]) return false;
  return true;
}

function markThemeFailed(themeId, reason) {
  if (!themeId) return;
  themeFailures[themeId] = {
    reason: String(reason || 'Theme art load failed'),
    at: Date.now(),
  };
  console.warn('[editor] theme locked after failure:', themeId, themeFailures[themeId].reason);
  fillThemeSelect();
  syncCreateGate();
}

function fillThemeSelect() {
  const sel = document.getElementById('editor-theme-select');
  if (!sel) return;
  const prev = sel.value;
  const themes = listThemes();
  sel.replaceChildren();
  for (let i = 0; i < themes.length; i++) {
    const t = themes[i];
    const opt = document.createElement('option');
    opt.value = t.id;
    const failed = themeFailures[t.id];
    if (t.ok === false) {
      opt.textContent = t.id + ' (incomplete catalogs)';
      opt.disabled = true;
    } else if (failed) {
      opt.textContent = t.id + ' (load failed — locked)';
      opt.disabled = true;
    } else {
      opt.textContent = t.id;
    }
    sel.appendChild(opt);
  }
  const usable = themes.filter((t) => isThemeUsable(t.id));
  if (prev && isThemeUsable(prev)) sel.value = prev;
  else if (usable.length) {
    const preferred = usable.find((t) => t.id === 'ColdWar') || usable[0];
    sel.value = preferred.id;
  }
  syncCreateGate();
}

function syncCreateGate() {
  const sel = document.getElementById('editor-theme-select');
  const btn = document.getElementById('editor-create');
  const themeId = sel && sel.value;
  const ok = isThemeUsable(themeId);
  if (btn) {
    btn.disabled = !ok;
    btn.title = ok
      ? 'Create map (loads Theme catalogs)'
      : 'Selected theme is incomplete or failed — pick another';
  }
  if (!ok && themeId && themeFailures[themeId]) {
    setCreateError(themeFailures[themeId].reason);
  } else if (!ok && themeId && !themeManifestOk(themeId)) {
    setCreateError('Theme "' + themeId + '" is incomplete in themes.json (missing catalog SVGs).');
  }
}

function setCreateError(message) {
  const error = document.getElementById('editor-create-error');
  if (error) error.textContent = message || '';
}

function syncResumeDraftUi() {
  const btn = document.getElementById('editor-resume-draft');
  if (!btn) return;
  const meta = peekPageCacheMeta();
  if (!meta || !hasPageCache()) {
    btn.hidden = true;
    return;
  }
  btn.hidden = false;
  const size =
    meta.pathCols && meta.pathRows
      ? ' · ' + meta.pathCols + '×' + meta.pathRows
      : '';
  btn.textContent = 'Resume · ' + (meta.name || 'draft') + size;
}

function syncCreateSectorPreview() {
  const grid = document.getElementById('editor-create-sector-grid');
  const meta = document.getElementById('editor-create-sector-meta');
  const colsEl = document.getElementById('editor-cols');
  const rowsEl = document.getElementById('editor-rows');
  if (!grid) return;
  const cols = Math.max(1, Math.min(8, Number(colsEl && colsEl.value) || 3));
  const rows = Math.max(1, Math.min(8, Number(rowsEl && rowsEl.value) || 3));
  grid.style.setProperty('--grid-cols', String(cols));
  grid.style.setProperty('--grid-rows', String(rows));
  grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
  grid.style.gridTemplateRows = 'repeat(' + rows + ', 1fr)';
  grid.replaceChildren();
  const total = cols * rows;
  for (let i = 0; i < total; i++) {
    const cell = document.createElement('div');
    cell.className = 'editor-create-sector-cell';
    grid.appendChild(cell);
  }
  if (meta) meta.textContent = total + ' SECTORS TOTAL';
}

async function tryOpenCachedDraft() {
  const cached = readPageCache();
  if (!cached) return false;
  const themeSel = document.getElementById('editor-theme-select');
  const themeId =
    (cached && cached.themeId) ||
    (themeSel && themeSel.value) ||
    'ColdWar';
  if (!isThemeUsable(themeId)) {
    show('create');
    setCreateError(
      (themeFailures[themeId] && themeFailures[themeId].reason) ||
        'Draft theme "' + themeId + '" is locked/incomplete — pick another theme or clear draft.'
    );
    syncCreateGate();
    return false;
  }
  try {
    await runLoading({ themeArt: true, themeId, force: !packArtCatalogsReady(state.pack) });
    state.doc = fillSheets(cached);
    if (!state.doc.themeId) state.doc.themeId = themeId;
    clearEditorIdleSelection();
    state.spawnKey = '';
    state.rulesKey = 'rule';
    writePageCache(state.doc);
    // Resume draft: no disk handle; treat restored cache as clean baseline.
    clearFileSession();
    openWork();
    markDocClean();
    const copy = document.getElementById('editor-copy');
    if (copy) copy.textContent = 'Restored from browser cache';
    return true;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.error('[editor] resume draft failed', err);
    markThemeFailed(themeId, msg);
    show('create');
    setCreateError(msg);
    syncCreateGate();
    return false;
  }
}

function resetCreateFormDefaults() {
  const name = document.getElementById('editor-name');
  const cols = document.getElementById('editor-cols');
  const rows = document.getElementById('editor-rows');
  if (name) name.value = 'untitled_map';
  if (cols) cols.value = '3';
  if (rows) rows.value = '3';
  setCreateError('');
  syncResumeDraftUi();
}

/**
 * Load a map JSON file into the editor and open the work screen.
 * Shared by work-bar Import, create-screen Import, and drag-drop.
 */
async function importMapFromFile(file, opts = {}) {
  if (!file) return;
  const fromWork = !!opts.fromWork;
  try {
    const text = await file.text();
    state.doc = fillSheets(parseMapFile(text));
    writePageCache(state.doc);
    clearEditorIdleSelection();
    state.spawnKey = '';
    state.rulesKey = 'rule';
    resetHistory();
    // <input type=file> has no persistent handle — Save will prompt Save As.
    fileSession.handle = null;
    fileSession.displayName = baseFileName(file.name || '');
    fileSession.savedSnapshot = '';
    fileSession.dirty = false;
    const themeId =
      (state.doc && state.doc.themeId) ||
      (document.getElementById('editor-theme-select') || {}).value ||
      'ColdWar';
    await runLoading({
      themeArt: true,
      themeId,
      force: !packArtCatalogsReady(state.pack),
    });
    openWork();
    markDocClean();
    const copy = document.getElementById('editor-copy');
    if (copy && fileSession.displayName) {
      copy.textContent = 'Opened · ' + fileSession.displayName;
    }
  } catch (err) {
    const message = err.message || String(err);
    if (fromWork && state.pack && state.doc) {
      document.getElementById('editor-copy').textContent = message;
      show('work');
    } else {
      show('create');
      setCreateError(message);
    }
  }
}

function bindCreateDrop(screen) {
  if (!screen) return;
  let dragDepth = 0;
  screen.addEventListener('dragenter', (event) => {
    event.preventDefault();
    dragDepth += 1;
    screen.classList.add('is-drop-target');
  });
  screen.addEventListener('dragleave', (event) => {
    event.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) screen.classList.remove('is-drop-target');
  });
  screen.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  });
  screen.addEventListener('drop', async (event) => {
    event.preventDefault();
    dragDepth = 0;
    screen.classList.remove('is-drop-target');
    const file =
      event.dataTransfer &&
      event.dataTransfer.files &&
      event.dataTransfer.files[0];
    if (!file) return;
    const name = String(file.name || '').toLowerCase();
    if (name && !name.endsWith('.json')) {
      setCreateError('Drop a map JSON file (.json)');
      return;
    }
    await importMapFromFile(file, { fromWork: false });
  });
}

function bindCreate() {
  const cols = document.getElementById('editor-cols');
  const rows = document.getElementById('editor-rows');
  cols.max = String(MAX_SIDE);
  rows.max = String(MAX_SIDE);
  const onSectorChange = () => syncCreateSectorPreview();
  cols.addEventListener('input', onSectorChange);
  cols.addEventListener('change', onSectorChange);
  rows.addEventListener('input', onSectorChange);
  rows.addEventListener('change', onSectorChange);
  syncCreateSectorPreview();

  const resumeBtn = document.getElementById('editor-resume-draft');
  if (resumeBtn) {
    resumeBtn.addEventListener('click', async () => {
      setCreateError('');
      if (!hasPageCache()) {
        setCreateError('No cached draft found');
        syncResumeDraftUi();
        return;
      }
      try {
        const ok = await tryOpenCachedDraft();
        if (!ok) {
          syncResumeDraftUi();
          syncCreateGate();
        }
      } catch (err) {
        show('create');
        setCreateError(err.message || String(err));
        syncCreateGate();
      }
    });
  }

  const themeSel = document.getElementById('editor-theme-select');
  if (themeSel) {
    themeSel.addEventListener('change', () => {
      setCreateError('');
      syncCreateGate();
    });
  }

  document.getElementById('editor-create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    setCreateError('');
    const themeId =
      (document.getElementById('editor-theme-select') || {}).value || 'ColdWar';
    if (!isThemeUsable(themeId)) {
      syncCreateGate();
      return;
    }
    const createBtn = document.getElementById('editor-create');
    if (createBtn) createBtn.disabled = true;
    try {
      // Confirm theme → load Theme catalogs (deferred from menu→editor entry).
      await runLoading({ themeArt: true, themeId, force: true });
      const templateVal = document.getElementById('editor-template-select').value;
      const sheets = sheetsFromPack(state.pack);
      if (templateVal && templateVal !== 'nope' && templateVal !== 'none') {
        const text = await fetchTextLogged(templateVal, 'map template');
        state.doc = fillSheets(parseMapFile(text));
        state.doc.name = document.getElementById('editor-name').value || state.doc.name;
        state.doc.pathCols = clampSide(cols.value) || state.doc.pathCols;
        state.doc.pathRows = clampSide(rows.value) || state.doc.pathRows;
      } else {
        // Blank maps copy pack skills while leaving the other catalogs empty.
        state.doc = createMapDoc({
          name: document.getElementById('editor-name').value,
          pathCols: cols.value,
          pathRows: rows.value,
          units: {},
          weapons: {},
          items: {},
          skills: sheets.skills,
          rules: sheets.rules,
          damageMatrix: sheets.damageMatrix,
        });
      }
      state.doc.themeId = themeId;
      clearEditorIdleSelection();
      clearFileSession();
      resetHistory();
      writePageCache(state.doc);
      openWork();
      markDocClean();
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.error('[editor] create failed', err);
      markThemeFailed(themeId, msg);
      show('create');
      setCreateError(msg);
      syncCreateGate();
    }
  });

  const createImport = document.getElementById('editor-create-import');
  if (createImport) {
    createImport.addEventListener('change', async (event) => {
      const file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (!file) return;
      await importMapFromFile(file, { fromWork: false });
    });
  }

  bindCreateDrop(document.getElementById('screen-create'));
}

function enterEditor() {
  // Menu→Editor: pack defs + theme list only.
  // Do NOT auto-resume draft (that was loading Theme art immediately).
  // User confirms via Resume button or CREATE (theme pick).
  return loadThemesManifest()
    .then(() => runLoading({ themeArt: false }))
    .then(() => {
      fillThemeSelect();
      state.doc = null;
      clearEditorIdleSelection();
      state.spawnKey = '';
      state.rulesKey = 'rule';
      resetHistory();
      resetCreateFormDefaults();
      show('create');
      syncCreateGate();
    })
    .catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      console.error('[editor] enter failed', err);
      fillThemeSelect();
      show('create');
      setCreateError(msg);
      syncCreateGate();
    });
}

/** Fixed 1280x720 stage, scaled DOWN only — mirrors fitStage() in js/main.js. */
function fitEditorStage() {
  const stage = document.getElementById('editor-stage');
  if (!stage) return;
  const s = Math.min(1, innerWidth / 1280, innerHeight / 720);
  stage.style.transform =
    'translate(' + -640 * s + 'px, ' + -360 * s + 'px) scale(' + s + ')';
}

function boot() {
  fitEditorStage();
  addEventListener('resize', fitEditorStage);
  // Field help targets #editor-field-help in the left Trail tray.
  if (typeof window !== 'undefined') {
    window.__editorSetFieldHelp = setFieldHelp;
    window.__editorClearFieldHelp = clearFieldHelp;
    window.__editorClearHoverPreview = clearHoverPreviewClaims;
  }
  installTooltipDelegation(document);
  readTrayPrefs();
  softLoadEditorAudio();
  screens.loading = document.getElementById('screen-loading');
  screens.create = document.getElementById('screen-create');
  screens.work = document.getElementById('screen-work');
  mountWorkspaceSplit('objects');
  mountWorkspaceSplit('rules');
  view = mountMapView(document.getElementById('editor-svg'), api());
  bindCreate();
  bindWork();
  updateStatusBar({ zoomPct: 100 });

  window.addEventListener('beforeunload', (event) => {
    if (!state.doc) return;
    try {
      writePageCache(state.doc);
    } catch (_) {
      /* ignore */
    }
    // Browser may still show a native leave prompt — only when dirty.
    if (!fileSession.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });
  window.addEventListener('pagehide', () => {
    if (state.doc) {
      try {
        writePageCache(state.doc);
      } catch (_) {
        /* ignore */
      }
    }
  });

  enterEditor();
}

boot();
