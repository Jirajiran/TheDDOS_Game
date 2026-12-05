/**
 * Creator map editor. Not linked from the game menu.
 * Loads the same pack the game reads, then keeps one map file in this page.
 */

import {
  BLOCK_ART_FILE,
  ITEM_HOLD_FILE,
  UNIT_TEMPLATE_FILE,
  VEHICLE_ART_FILE,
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
  clearFieldHelp,
  setFieldHelp,
} from './panels.js';
import { formatCatalogId } from './recordForm.js';
import { isBlockTabKind, itemCategory } from './sheetForm.js';
import { initEmptyArtPools, renderTemplateThumb } from './unitArt.js';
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

const PACK_BASE = 'data/pack/';
const MAX_HISTORY = 60;
const TRAY_CACHE_KEY = 'theddos_editor_trays';

const state = {
  pack: null,
  doc: null,
  tab: 'area',
  areaId: '',
  spawnKey: '',
  rulesKey: 'rule',
  sheetIds: { unitId: 'Player', weaponId: '', itemId: '', skillId: '' },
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
  return res.text();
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

function updateHistoryUi() {
  const undoBtn = document.getElementById('editor-undo');
  const redoBtn = document.getElementById('editor-redo');
  if (undoBtn) undoBtn.disabled = history.undo.length === 0;
  if (redoBtn) redoBtn.disabled = history.redo.length === 0;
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
  if (!state.doc) {
    if (title) title.textContent = 'Map editor';
    document.title = 'Map editor';
    return;
  }
  const star = fileSession.dirty ? '*' : '';
  const name = state.doc.name || 'untitled_map';
  const size = ' · ' + state.doc.pathCols + '×' + state.doc.pathRows;
  if (title) title.textContent = star + name + size;
  document.title = star + name + ' · Map editor';
  if (copy && fileSession.displayName) {
    const hint = fileSession.dirty ? 'Unsaved changes · ' : 'Saved · ';
    // Keep bake/status notes if they do not mention file session.
    const prev = copy.textContent || '';
    if (!prev || /^(Saved|Unsaved|Restored|Opened|Exported)/i.test(prev)) {
      copy.textContent = hint + fileSession.displayName;
    }
  }
}

function commitHistory(prevBase) {
  if (!state.doc) return;
  const next = snapshotDoc(state.doc);
  const base = prevBase || history.lastSnapshot;
  if (base && next !== base) {
    history.undo.push(base);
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
  const current = snapshotDoc(state.doc);
  const prev = history.undo.pop();
  history.redo.push(current);
  applyRestoredDoc(prev);
}

function performRedo() {
  if (!history.redo.length || !state.doc) return;
  const current = snapshotDoc(state.doc);
  const next = history.redo.pop();
  history.undo.push(current);
  applyRestoredDoc(next);
}

function api() {
  return {
    getDoc: () => state.doc,
    getPack: () => state.pack,
    getTab: () => state.tab,
    setTab: (tab) => {
      state.tab = tab;
    },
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
      state.rulesKey = key === 'player' || key === 'armorType' ? key : 'rule';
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
    panelRoot: () => document.getElementById('editor-panel'),
    snapshot: () => snapshotDoc(state.doc),
    commitHistory: (prevBase) => commitHistory(prevBase),
    touch: (opts) => {
      if (state.doc) ensurePlayerSpawns(state.doc);
      writePageCache(state.doc);
      syncToolDropdownsIfChanged();
      if (!opts || !opts.skipHistory) {
        commitHistory();
      } else {
        refreshDirtyFlag();
      }
    },
    onViewState: ({ zoomPct }) => {
      const resetBtn = document.getElementById('tool-zoom-reset');
      if (resetBtn) resetBtn.textContent = zoomPct + '%';
    },
    paint: () => view.paint(),
    refreshPanel: () => {
      renderPanel(document.getElementById('editor-panel'), api());
      renderPlacedTray(document.getElementById('editor-placed-tray'), api());
      if (state.uiMode === 'objects') syncObjectsPreview();
    },
    confirm: (message) => askConfirm(message),
    alert: (message) => askAlert(message),
    prompt: (message, def) => askPrompt(message, def),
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
    title: 'New map',
    okLabel: 'Clear',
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
      okLabel: 'Discard',
      cancelLabel: 'Cancel',
    }
  );
}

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
    state.areaId = '';
    state.selectedPlacedIds = [];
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
      setCreateError(message);
      show('create');
    }
  }
}

function updateTrayUi() {
  const work = document.getElementById('screen-work');
  const panelTray = document.getElementById('editor-panel-tray');
  const panelToggle = document.getElementById('editor-panel-toggle');
  const toolsTray = document.getElementById('editor-tools-tray');
  const toolsToggle = document.getElementById('editor-tools-toggle');
  const placedTray = document.getElementById('editor-placed-tray');

  if (panelTray) panelTray.classList.toggle('is-collapsed', !state.panelOpen);
  if (panelToggle) {
    panelToggle.setAttribute('aria-expanded', state.panelOpen ? 'true' : 'false');
    const glyph = panelToggle.querySelector('.handle-glyph');
    if (glyph) glyph.textContent = state.panelOpen ? '›' : '‹';
  }

  if (toolsTray) toolsTray.classList.toggle('is-collapsed', !state.toolsOpen);
  if (toolsToggle) {
    toolsToggle.setAttribute('aria-expanded', state.toolsOpen ? 'true' : 'false');
    const glyph = toolsToggle.querySelector('.handle-glyph');
    if (glyph) glyph.textContent = state.toolsOpen ? '⌄' : '⌃';
  }

  if (work) {
    work.classList.toggle('has-tools-open', state.toolsOpen);
    work.classList.toggle('panel-collapsed', !state.panelOpen);
    work.classList.toggle('map-grid-hidden', !state.showGrid);
  }
  if (placedTray) {
    const fade = Math.max(35, Math.min(100, Number(state.trayFade) || 100));
    placedTray.style.opacity = String(fade / 100);
  }
  if (view && typeof view.syncInsets === 'function') view.syncInsets();
}

function updateToolUi() {
  const mode = state.toolMode || 'area';
  const btnArea = document.getElementById('tool-mode-area');
  const btnSelect = document.getElementById('tool-mode-select');
  const btnBlock = document.getElementById('tool-obj-preview');
  const btnUnit = document.getElementById('tool-unit-preview');
  const btnVehicle = document.getElementById('tool-vehicle-preview');
  const slotObj = document.getElementById('tool-slot-obj');
  const slotUnit = document.getElementById('tool-slot-unit');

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
  if (slotObj) slotObj.classList.toggle('is-active', mode === 'place-obj');
  if (slotUnit) slotUnit.classList.toggle('is-active', mode === 'place-unit');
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
  const body = document.getElementById('editor-objects-preview-body');
  const tray = document.getElementById('editor-placed-tray');
  const placed = document.getElementById('editor-placed-panel');
  if (!body) return;
  body.replaceChildren();
  if (state.uiMode !== 'objects') return;
  const note = document.createElement('p');
  note.className = 'editor-note';
  if (placed && placed.childNodes.length) {
    // Mirror trail/preview nodes into Objects Live Preview column.
    for (let i = 0; i < placed.childNodes.length; i++) {
      body.appendChild(placed.childNodes[i].cloneNode(true));
    }
    note.textContent = 'Live preview (from inspector trail).';
    body.appendChild(note);
  } else {
    note.textContent = 'Select a catalog record — preview appears in the inspector trail and here.';
    body.appendChild(note);
  }
  if (tray) {
    /* trail stays available when returning to Map */
  }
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

  const panes = ['map', 'objects', 'rules'];
  for (let i = 0; i < panes.length; i++) {
    const pane = document.getElementById('editor-mode-pane-' + panes[i]);
    const tab = document.getElementById('editor-mode-' + panes[i]);
    const on = panes[i] === next;
    if (pane) {
      pane.hidden = !on;
      pane.classList.toggle('is-active', on);
    }
    if (tab) {
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
    }
  }

  let slot = 'editor-panel-slot-map';
  if (next === 'objects') slot = 'editor-panel-slot-objects';
  if (next === 'rules') slot = 'editor-panel-slot-rules';
  const panel = reparentEditorPanel(slot);

  const tabNow = state.tab || 'area';
  if (next === 'rules') {
    state.tab = 'rules';
  } else if (next === 'objects') {
    if (
      tabNow === 'rules' ||
      tabNow === 'area' ||
      tabNow === 'spawn'
    ) {
      state.tab = 'unit';
    }
  } else if (next === 'map') {
    if (tabNow !== 'area' && tabNow !== 'spawn' && tabNow !== 'rules') {
      // Keep object sheet tab so Map panel can still edit if opened; prefer area.
      state.tab = 'area';
    }
  }

  if (panel && state.doc) {
    renderPanel(panel, api());
    renderPlacedTray(document.getElementById('editor-placed-tray'), api());
  }
  syncObjectsPreview();
  updateTrayUi();
  if (view && typeof view.paint === 'function' && next === 'map') {
    view.paint();
    if (typeof view.syncInsets === 'function') view.syncInsets();
  }
  closeAllMenus();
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

function refreshTrailFromTools() {
  releaseTrailClaim('tools', api());
}

function refreshSlotPreview(kind, overrideId) {
  const el = document.getElementById(kind === 'unit' ? 'tool-unit-preview' : 'tool-obj-preview');
  const templateId = overrideId || (kind === 'unit' ? state.toolUnitTemplate : state.toolObjTemplate);
  // Palette buttons keep glyph/label — thumbnails go to trail / Live Preview only.
  if (el && !el.classList.contains('palette-btn')) {
    renderTemplateThumb(el, state.doc, state.pack, kind, templateId);
  }
  if (overrideId) {
    renderCatalogTrailPreview(
      document.getElementById('editor-placed-tray'),
      api(),
      kind,
      overrideId,
      'tools'
    );
  } else {
    refreshTrailFromTools();
  }
  if (state.uiMode === 'objects') syncObjectsPreview();
}

function closeToolPickers(exceptKind) {
  const objMenu = document.getElementById('tool-obj-menu');
  const objBtn = document.getElementById('tool-obj-picker-btn');
  const unitMenu = document.getElementById('tool-unit-menu');
  const unitBtn = document.getElementById('tool-unit-picker-btn');
  if (exceptKind !== 'object' && objMenu && !objMenu.hidden) {
    objMenu.hidden = true;
    if (objBtn) objBtn.setAttribute('aria-expanded', 'false');
    releaseTrailClaim('tools', api());
    refreshSlotPreview('object');
  }
  if (exceptKind !== 'unit' && unitMenu && !unitMenu.hidden) {
    unitMenu.hidden = true;
    if (unitBtn) unitBtn.setAttribute('aria-expanded', 'false');
    releaseTrailClaim('tools', api());
    refreshSlotPreview('unit');
  }
}

function fillToolPicker(kind, ids, currentId) {
  const btn = document.getElementById(kind === 'unit' ? 'tool-unit-picker-btn' : 'tool-obj-picker-btn');
  const menu = document.getElementById(kind === 'unit' ? 'tool-unit-menu' : 'tool-obj-menu');
  if (btn) btn.textContent = currentId ? formatCatalogId(currentId) : '—';
  if (!menu) return;
  menu.replaceChildren();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const opt = document.createElement('button');
    opt.type = 'button';
    opt.className = 'tool-picker-item' + (id === currentId ? ' is-selected' : '');
    opt.setAttribute('role', 'option');
    opt.setAttribute('aria-selected', id === currentId ? 'true' : 'false');
    opt.dataset.id = id;
    opt.textContent = formatCatalogId(id);
    opt.addEventListener('pointerenter', () => {
      refreshSlotPreview(kind, id);
    });
    opt.addEventListener('focus', () => {
      refreshSlotPreview(kind, id);
    });
    opt.addEventListener('click', () => {
      if (kind === 'unit') {
        state.toolUnitTemplate = id;
      } else {
        state.toolObjTemplate = id;
      }
      fillToolPicker(kind, ids, id);
      menu.hidden = true;
      if (btn) btn.setAttribute('aria-expanded', 'false');
      releaseTrailClaim('tools', api());
      refreshSlotPreview(kind);
      switchTool(kind === 'unit' ? 'place-unit' : 'place-obj');
    });
    menu.appendChild(opt);
  }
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

  if (!state.toolObjTemplate || itemIds.indexOf(state.toolObjTemplate) < 0) {
    state.toolObjTemplate = itemIds[0] || '';
  }
  if (!state.toolUnitTemplate || unitIds.indexOf(state.toolUnitTemplate) < 0) {
    state.toolUnitTemplate = unitIds[0] || '';
  }

  fillToolPicker('object', itemIds, state.toolObjTemplate);
  fillToolPicker('unit', unitIds, state.toolUnitTemplate);
  refreshSlotPreview('object');
  refreshSlotPreview('unit');
  syncToolTeamSelects();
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

function wirePicker(kind) {
  const picker = document.getElementById(kind === 'unit' ? 'tool-unit-picker' : 'tool-obj-picker');
  const btn = document.getElementById(kind === 'unit' ? 'tool-unit-picker-btn' : 'tool-obj-picker-btn');
  const menu = document.getElementById(kind === 'unit' ? 'tool-unit-menu' : 'tool-obj-menu');
  if (!picker || !btn || !menu) return;

  btn.addEventListener('click', (event) => {
    event.stopPropagation();
    const nextOpen = menu.hidden;
    closeToolPickers(kind);
    menu.hidden = !nextOpen;
    btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    if (!nextOpen) refreshSlotPreview(kind);
  });

  menu.addEventListener('pointerleave', () => {
    releaseTrailClaim('tools', api());
  });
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
  const btnToolsToggle = document.getElementById('editor-tools-toggle');

  if (btnArea) btnArea.addEventListener('click', () => {
    closeToolPickers();
    state.placeFilter = 'all';
    switchTool('area');
  });
  if (btnSelect) btnSelect.addEventListener('click', () => {
    closeToolPickers();
    state.placeFilter = 'all';
    switchTool('select');
  });
  if (btnObjPreview) btnObjPreview.addEventListener('click', () => {
    closeToolPickers();
    state.placeFilter = 'block';
    switchTool('place-obj');
  });
  if (btnUnitPreview) btnUnitPreview.addEventListener('click', () => {
    closeToolPickers();
    state.placeFilter = 'all';
    // Prefer a non-vehicle unit template when available.
    const units = nonPendingIds(state.doc && state.doc.units);
    if (units.length) state.toolUnitTemplate = units[0];
    switchTool('place-unit');
    syncToolDropdowns();
  });
  if (btnVehicle) btnVehicle.addEventListener('click', () => {
    closeToolPickers();
    state.placeFilter = 'vehicle';
    const vehicles = toolVehicleIds(state.doc);
    if (vehicles.length) {
      state.toolUnitTemplate = vehicles[0];
      switchTool('place-unit');
      syncToolDropdowns();
    } else {
      askAlert('No Vehicle records in this map yet — add one under Objects.', {
        title: 'Vehicle',
      });
      updateToolUi();
    }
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

  wirePicker('object');
  wirePicker('unit');

  window.addEventListener('pointerdown', (event) => {
    const target = event.target;
    if (target && target.closest && target.closest('.tool-picker')) return;
    closeToolPickers();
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

  if (btnToolsToggle) {
    btnToolsToggle.addEventListener('click', () => {
      state.toolsOpen = !state.toolsOpen;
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
        window.location.href = 'index.html#/loading#from=editor';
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
    state.areaId = '';
    state.selectedPlacedIds = [];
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
  show('loading');
  const label = document.getElementById('editor-load-label');
  const error = document.getElementById('editor-load-error');
  const fill = document.getElementById('editor-load-fill');
  const pctEl = document.getElementById('editor-load-pct');
  if (error) error.textContent = '';
  let progress = 4;
  const setProgress = (pct, text) => {
    progress = Math.max(0, Math.min(100, pct));
    if (label) label.textContent = text || label.textContent;
    if (fill) fill.style.width = progress + '%';
    if (pctEl) pctEl.textContent = 'Loading ' + Math.round(progress) + '%';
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
  const hint = document.getElementById('editor-resume-hint');
  if (!btn) return;
  const meta = peekPageCacheMeta();
  if (!meta || !hasPageCache()) {
    btn.hidden = true;
    if (hint) {
      hint.hidden = true;
      hint.textContent = '';
    }
    return;
  }
  btn.hidden = false;
  const size =
    meta.pathCols && meta.pathRows
      ? ' · ' + meta.pathCols + '×' + meta.pathRows
      : '';
  btn.textContent = 'Resume · ' + (meta.name || 'draft') + size;
  if (hint) {
    hint.hidden = false;
    hint.textContent =
      'A cached draft is on this browser. Resume opens it, or Create / Import starts fresh (New map clears the draft).';
  }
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
    setCreateError(
      (themeFailures[themeId] && themeFailures[themeId].reason) ||
        'Draft theme "' + themeId + '" is locked/incomplete — pick another theme or clear draft.'
    );
    syncCreateGate();
    show('create');
    return false;
  }
  try {
    await runLoading({ themeArt: true, themeId, force: !packArtCatalogsReady(state.pack) });
    state.doc = fillSheets(cached);
    if (!state.doc.themeId) state.doc.themeId = themeId;
    state.areaId = '';
    state.selectedPlacedIds = [];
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
    setCreateError(msg);
    show('create');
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
    state.areaId = '';
    state.selectedPlacedIds = [];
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
      setCreateError(message);
      show('create');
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
        setCreateError(err.message || String(err));
        show('create');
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
        // Blank None/NOPE: empty catalogs — still seed 2 default teams (Player / Enemy).
        state.doc = createMapDoc({
          name: document.getElementById('editor-name').value,
          pathCols: cols.value,
          pathRows: rows.value,
          units: {},
          weapons: {},
          items: {},
          skills: {},
          rules: sheets.rules,
          damageMatrix: sheets.damageMatrix,
        });
      }
      state.doc.themeId = themeId;
      state.areaId = '';
      state.selectedPlacedIds = [];
      clearFileSession();
      resetHistory();
      writePageCache(state.doc);
      openWork();
      markDocClean();
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.error('[editor] create failed', err);
      markThemeFailed(themeId, msg);
      setCreateError(msg);
      show('create');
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
      state.areaId = '';
      state.selectedPlacedIds = [];
      state.spawnKey = '';
      state.rulesKey = 'rule';
      resetHistory();
      resetCreateFormDefaults();
      syncResumeDraftUi();
      syncCreateGate();
      show('create');
    })
    .catch((err) => {
      const msg = err && err.message ? err.message : String(err);
      console.error('[editor] enter failed', err);
      setCreateError(msg);
      fillThemeSelect();
      syncCreateGate();
      show('create');
    });
}

function boot() {
  // Field help targets #editor-field-help in the left Trail tray.
  if (typeof window !== 'undefined') {
    window.__editorSetFieldHelp = setFieldHelp;
    window.__editorClearFieldHelp = clearFieldHelp;
  }
  readTrayPrefs();
  screens.loading = document.getElementById('screen-loading');
  screens.create = document.getElementById('screen-create');
  screens.work = document.getElementById('screen-work');
  view = mountMapView(document.getElementById('editor-svg'), api());
  bindCreate();
  bindWork();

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
