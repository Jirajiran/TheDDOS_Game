/**
 * Right-hand panels. One id is one record. Catalog ids are chosen, not typed.
 */

import { armorTypeNames, damageTypeNames, spawnRow } from './mapDoc.js';
import {
  appendDivider,
  appendSectionTitle,
  blankRecord,
  cssColor,
  buildCatalogListPicker,
  formatCatalogId,
  getFieldHelp,
  renderRecord,
  syncUnitExtendedIfOpen,
  unionShape,
  toReadableLabel,
} from './recordForm.js';
import {
  blankFor,
  isArmorTabKind,
  isBlockTabKind,
  isEngageableEntityCategory,
  itemCategory,
  itemHeadings,
  isTurretWeaponRecord,
  prependSettingsHeader,
  renderTyped,
  shownWeaponHold,
  skillEffectNames,
  weaponArtGroups,
} from './sheetForm.js';
import { scheduleMapVisibleInsets } from './mapView.js';
import {
  clearPreviewPool,
  countTurretPivots,
  ensureArtGroupPoolEntry,
  ensureStructurePoolEntry,
  ensureUnitPoolEntry,
  ensureVehiclePoolEntry,
  ensureWearPoolEntry,
  applyArtColorTint,
  ensureWeaponHeldPoolEntry,
  heldLoadout,
  heldWeaponId,
  mountPoolPreview,
  promoteSheetRecordToMainPool,
  recordSwatch,
  resolveBlockArtId,
  weaponRecordOf,
} from './unitArt.js';
import { drawMountAimOverlay } from './weaponMountForm.js';
import { TARGET_PRIORITY_PRESETS } from './weaponMounts.js';
import {
  TEAM_ROW_CAP,
  firstTeamId,
  teamIdsFromDoc,
  teamSelectOptions,
} from '../defs/teams.js';
import { GAME_PACK } from '../defs/gamePack.js';
import { getDayConfig } from '../defs/registry.js';
import { syncRulesUpgrades } from './defaultMapFactory.js';
import {
  artIdsForCategory,
  listBulletArtIds,
  listDiscoveredGroups,
  listIconArtIds,
  listWeaponShotFrameArtIds,
  listWeaponTurretArtIds,
  modelIdsForCategory,
} from '../assets/closedCatalog.js';

const TABS = [
  ['area', 'Area'],
  ['spawn', 'Spawns'],
  ['unit', 'Units'],
  ['weapon', 'Weapons'],
];
const TOP_TAB_SKIP = {
  Door: true,
  Wire: true,
  Heal: true,
  Generator: true,
  Factory: true,
  Base: true,
  Weapon: true,
  Helmet: true,
  Shield: true,
  'Shield Energy': true,
  Tool: true,
  Ammo: true,
  Backpack: true,
  Armor: true,
};
const ITEM_KINDS = itemHeadings();
for (let kindIndex = 0; kindIndex < ITEM_KINDS.length; kindIndex++) {
  if (TOP_TAB_SKIP[ITEM_KINDS[kindIndex]]) continue;
  const kind = ITEM_KINDS[kindIndex];
  const tabLabel = kind === 'Vest' || kind === 'Armor' ? 'Item' : kind;
  TABS.push(['item:' + kind, tabLabel]);
}
TABS.push(['skill', 'Skills'], ['rules', 'Rules']);

/** Objects mode: Units / Weapons / Items / Skills only. */
function isObjectsModeTab(tabId) {
  return (
    tabId === 'unit' ||
    tabId === 'weapon' ||
    tabId === 'skill' ||
    String(tabId || '').indexOf('item:') === 0
  );
}

/** Rules mode: Area / Spawns / Rules only. */
function isRulesModeTab(tabId) {
  return tabId === 'area' || tabId === 'spawn' || tabId === 'rules';
}

/** Tab indices allowed for the current WC3 workspace mode. */
function allowedTabIndices(api) {
  const mode = api && api.getUiMode ? api.getUiMode() : 'map';
  const out = [];
  for (let i = 0; i < TABS.length; i++) {
    const id = TABS[i][0];
    if (mode === 'objects' && isObjectsModeTab(id)) out.push(i);
    else if (mode === 'rules' && isRulesModeTab(id)) out.push(i);
  }
  return out;
}

const FACTION_CHOICES = ['ENEMY', 'FRIENDLY'];
const RELOAD_CHOICES = ['MAGAZINE', 'INDIVIDUAL_SHELL'];

let catalogPage = 0;

/** Active trail owner: settings | tools | placed | null (higher focus wins until released). */
let trailClaim = { source: null, kind: '', templateId: '' };

/**
 * Objects Live Preview claim (Settings select/hover) — never mirrors Trail DOM.
 * Independent of trailClaim so Map Inspector Tray stays clean in Objects mode.
 */
let livePreviewClaim = { source: null, kind: '', templateId: '' };

function syncTrailVisibility(trayEl) {
  if (!trayEl) return;
  const bar = document.getElementById('editor-field-help');
  const panel = document.getElementById('editor-placed-panel');
  const helpOn = !!(bar && !bar.hidden && String(bar.textContent || '').trim());
  const panelOn = !!(panel && panel.childNodes.length);
  trayEl.hidden = !(helpOn || panelOn || trailClaim.source);
  scheduleMapVisibleInsets();
}

/** Field help lives on the left tray (near placed-panel), not inside settings. */
export function setFieldHelp(text, opts) {
  const tray = document.getElementById('editor-placed-tray');
  const bar = document.getElementById('editor-field-help');
  if (!bar) return;
  const msg = text && String(text).trim() ? String(text).trim() : '';
  const warn = !!(opts && opts.warn);
  bar.classList.toggle('is-warn', warn && !!msg);
  if (!msg) {
    bar.textContent = '';
    bar.hidden = true;
    bar.classList.remove('is-warn');
  } else {
    bar.textContent = msg;
    bar.hidden = false;
  }
  syncTrailVisibility(tray);
  if (typeof window !== 'undefined') {
    window.__editorSetFieldHelp = setFieldHelp;
    window.__editorClearFieldHelp = clearFieldHelp;
  }
}

/** Hide help when pointer leaves a help-bearing control. */
export function clearFieldHelp() {
  setFieldHelp('');
}

function bindFieldHelpHover(el, resolveHelp) {
  if (!el || typeof resolveHelp !== 'function') return;
  el.addEventListener('pointerenter', () => setFieldHelp(resolveHelp()));
  el.addEventListener('pointerleave', () => clearFieldHelp());
}

/** Wipe trailClaim + livePreviewClaim + #editor-placed-panel (mode switch / deselect / hover end). */
export function clearTrailPreview() {
  trailClaim = { source: null, kind: '', templateId: '' };
  livePreviewClaim = { source: null, kind: '', templateId: '' };
  const panel = document.getElementById('editor-placed-panel');
  if (panel) panel.replaceChildren();
  const tray = document.getElementById('editor-placed-tray');
  syncTrailVisibility(tray);
  const body = document.getElementById('editor-objects-preview-body');
  if (body) body.replaceChildren();
}

function recordHasPreviewArt(def, previewKey) {
  if (!def) return false;
  if (previewKey === 'skillId') {
    // Skills may use icon/art or a clear placeholder — always previewable.
    return true;
  }
  if (previewKey === 'unitId') {
    if (def.model && String(def.model).trim()) return true;
    if (def.bodyArtId && String(def.bodyArtId).trim()) return true;
    if (def.artId && String(def.artId).trim()) return true;
    return false;
  }
  if (previewKey === 'weaponId') {
    if (def.artId && String(def.artId).trim()) return true;
    if (def.model && String(def.model).trim()) return true;
    if (def.iconId && String(def.iconId).trim()) return true;
    return !!(def.id && String(def.id).trim());
  }
  if (previewKey === 'itemId') {
    if (resolveBlockArtId(def)) return true;
    if (def.artId && String(def.artId).trim()) return true;
    if (def.model && String(def.model).trim()) return true;
    if (def.weaponId && String(def.weaponId).trim()) return true;
    const cat = itemCategory(def);
    return (
      cat === 'Block' ||
      cat === 'Turret' ||
      cat === 'Base' ||
      cat === 'Door' ||
      cat === 'Generator' ||
      cat === 'Factory' ||
      cat === 'Vehicle' ||
      cat === 'Weapon'
    );
  }
  if (def.artId && String(def.artId).trim()) return true;
  if (def.model && String(def.model).trim()) return true;
  if (def.iconId && String(def.iconId).trim()) return true;
  return false;
}

function sheetLivePreviewTarget(api) {
  if (!api || !api.getDoc) return null;
  const doc = api.getDoc();
  const tab = api.getTab ? api.getTab() : '';
  if (!doc || !tab) return null;
  if (tab === 'unit') {
    const id = api.getSelectedUnitId ? api.getSelectedUnitId() : api.getSheetId('unitId');
    if (!id) return null;
    return {
      kind: 'unit',
      templateId: id,
      previewKey: 'unitId',
      def: doc.units && doc.units[id],
    };
  }
  if (tab === 'weapon') {
    const id = api.getSheetId('weaponId');
    if (!id) return null;
    return {
      kind: 'weapon',
      templateId: id,
      previewKey: 'weaponId',
      def: doc.weapons && doc.weapons[id],
    };
  }
  if (tab === 'skill') {
    const id = api.getSheetId('skillId');
    if (!id) return null;
    return {
      kind: 'skill',
      templateId: id,
      previewKey: 'skillId',
      def: doc.skills && doc.skills[id],
    };
  }
  if (String(tab).indexOf('item:') === 0) {
    const id = api.getSheetId('itemId');
    if (!id) return null;
    return {
      kind: 'object',
      templateId: id,
      previewKey: 'itemId',
      def: doc.items && doc.items[id],
    };
  }
  return null;
}

/**
 * Objects-mode Live Preview from Settings record only — never clones Trail DOM.
 */
/** Floating Stats popover (same shell as #editor-tooltip-popover). */
let statsPopoverEl = null;
let statsPopoverHideTimer = 0;

function ensureStatsPopover() {
  if (statsPopoverEl && statsPopoverEl.isConnected) return statsPopoverEl;
  let el = document.getElementById('editor-preview-stats-popover');
  if (!el) {
    el = document.createElement('div');
    el.id = 'editor-preview-stats-popover';
    el.className = 'editor-preview-stats-popover';
    el.hidden = true;
    document.body.appendChild(el);
  }
  statsPopoverEl = el;
  return el;
}

function hideStatsPopover() {
  if (statsPopoverHideTimer) {
    clearTimeout(statsPopoverHideTimer);
    statsPopoverHideTimer = 0;
  }
  const el = ensureStatsPopover();
  el.hidden = true;
  el.replaceChildren();
}

function positionStatsPopover(anchorEl, pop) {
  if (!anchorEl || !pop) return;
  const pad = 8;
  const r = anchorEl.getBoundingClientRect();
  pop.hidden = false;
  const pr = pop.getBoundingClientRect();
  let left = r.left;
  let top = r.bottom + 6;
  if (left + pr.width > window.innerWidth - pad) {
    left = Math.max(pad, window.innerWidth - pr.width - pad);
  }
  if (left < pad) left = pad;
  if (top + pr.height > window.innerHeight - pad) {
    top = Math.max(pad, r.top - pr.height - 6);
  }
  pop.style.left = Math.round(left) + 'px';
  pop.style.top = Math.round(top) + 'px';
}

function showStatsPopover(anchorEl, lines) {
  const pop = ensureStatsPopover();
  pop.replaceChildren();
  const list = lines && lines.length ? lines : ['No stats'];
  for (let i = 0; i < list.length; i++) {
    const row = document.createElement('div');
    row.className = 'editor-preview-stat';
    row.textContent = list[i];
    pop.appendChild(row);
  }
  positionStatsPopover(anchorEl, pop);
}

function controlsBarBusy(body) {
  if (!body) return false;
  const bar = body.querySelector('.editor-preview-controls-bar');
  if (!bar) return false;
  if (bar.matches(':hover')) return true;
  const ae = document.activeElement;
  return !!(ae && bar.contains(ae));
}

export function syncObjectsLivePreview(api) {
  const body = document.getElementById('editor-objects-preview-body');
  if (!body) return;
  hideStatsPopover();
  body.replaceChildren();
  const mode = api && api.getUiMode ? api.getUiMode() : '';
  if (mode !== 'objects') return;

  let kind = '';
  let templateId = '';
  let previewKey = '';
  let def = null;

  if (livePreviewClaim.templateId) {
    kind = livePreviewClaim.kind;
    templateId = livePreviewClaim.templateId;
    const resolved = resolveCatalogPreviewTarget(api.getDoc(), kind, templateId);
    previewKey = resolved.previewKey;
    def = resolved.def;
  } else {
    const sheet = sheetLivePreviewTarget(api);
    if (sheet) {
      kind = sheet.kind;
      templateId = sheet.templateId;
      previewKey = sheet.previewKey;
      def = sheet.def;
    }
  }

  const note = document.createElement('p');
  note.className = 'editor-note';
  if (!templateId || !def) {
    note.textContent = 'Select a catalog record in Settings to preview it here.';
    body.appendChild(note);
    return;
  }

  let filling = false;
  const onReady = () => {
    if (filling) return;
    if (controlsBarBusy(body)) return;
    const still =
      (livePreviewClaim.templateId &&
        livePreviewClaim.templateId === templateId) ||
      (!livePreviewClaim.templateId &&
        sheetLivePreviewTarget(api) &&
        sheetLivePreviewTarget(api).templateId === templateId);
    if (!still) return;
    filling = true;
    try {
      syncObjectsLivePreview(api);
    } finally {
      filling = false;
    }
  };

  const previewWrap = previewFor(api, previewKey, def, {
    onReady: onReady,
    trail: true,
  });

  // Row 1 — controls bar ABOVE the square (zoom + Host/Hold + Stats).
  let zoom = Number(body.dataset.previewZoom);
  if (!isFinite(zoom) || zoom <= 0) zoom = 1;
  zoom = Math.max(0.5, Math.min(4, zoom));
  let panX = Number(body.dataset.previewPanX);
  let panY = Number(body.dataset.previewPanY);
  if (!isFinite(panX)) panX = 0;
  if (!isFinite(panY)) panY = 0;

  const controlsBar = document.createElement('div');
  controlsBar.className = 'editor-preview-controls-bar';
  const zoomOut = document.createElement('button');
  zoomOut.type = 'button';
  zoomOut.className = 'editor-btn-dark editor-preview-zoom-btn';
  zoomOut.textContent = '−';
  zoomOut.title = 'Zoom out';
  const zoomLabel = document.createElement('button');
  zoomLabel.type = 'button';
  zoomLabel.className = 'editor-btn-dark editor-preview-zoom-btn is-label';
  zoomLabel.title = 'Reset zoom & pan';
  const zoomIn = document.createElement('button');
  zoomIn.type = 'button';
  zoomIn.className = 'editor-btn-dark editor-preview-zoom-btn';
  zoomIn.textContent = '+';
  zoomIn.title = 'Zoom in';

  const square = document.createElement('div');
  square.className = 'editor-live-preview-square';
  const stage = document.createElement('div');
  stage.className = 'editor-preview-zoom-stage';
  const box =
    (previewWrap && previewWrap.querySelector && previewWrap.querySelector('.editor-preview-box')) ||
    null;
  if (box) {
    stage.appendChild(box);
  } else if (previewWrap) {
    stage.appendChild(previewWrap);
  }
  square.appendChild(stage);

  const applyView = () => {
    zoom = Math.max(0.5, Math.min(4, Number(zoom.toFixed(2))));
    body.dataset.previewZoom = String(zoom);
    body.dataset.previewPanX = String(panX);
    body.dataset.previewPanY = String(panY);
    stage.style.setProperty('--preview-zoom', String(zoom));
    stage.style.setProperty('--preview-pan-x', panX + 'px');
    stage.style.setProperty('--preview-pan-y', panY + 'px');
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
  };
  zoomOut.addEventListener('click', (ev) => {
    ev.stopPropagation();
    zoom -= 0.25;
    applyView();
  });
  zoomIn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    zoom += 0.25;
    applyView();
  });
  zoomLabel.addEventListener('click', (ev) => {
    ev.stopPropagation();
    zoom = 1;
    panX = 0;
    panY = 0;
    applyView();
  });
  square.addEventListener(
    'wheel',
    (ev) => {
      if (ev.target.closest('select, button, input, .editor-preview-controls-bar')) return;
      ev.preventDefault();
      zoom += ev.deltaY < 0 ? 0.1 : -0.1;
      applyView();
    },
    { passive: false }
  );

  // Drag-to-pan: only on the square — never intercept Host/Hold/Stats controls.
  let dragging = false;
  let dragLastX = 0;
  let dragLastY = 0;
  square.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    if (ev.target.closest('select, button, input, .editor-preview-controls-bar')) return;
    dragging = true;
    dragLastX = ev.clientX;
    dragLastY = ev.clientY;
    try {
      square.setPointerCapture(ev.pointerId);
    } catch (_) {}
  });
  square.addEventListener('pointermove', (ev) => {
    if (!dragging) return;
    panX += ev.clientX - dragLastX;
    panY += ev.clientY - dragLastY;
    dragLastX = ev.clientX;
    dragLastY = ev.clientY;
    applyView();
  });
  const endPan = (ev) => {
    if (!dragging) return;
    dragging = false;
    try {
      square.releasePointerCapture(ev.pointerId);
    } catch (_) {}
  };
  square.addEventListener('pointerup', endPan);
  square.addEventListener('pointercancel', endPan);

  const poseTools = document.createElement('div');
  poseTools.className = 'editor-preview-weapon-tools';
  if (previewKey === 'weaponId' && def) {
    const hostCtrl = weaponPreviewHostControl(def, api);
    const holdCtrl = weaponHoldControl(def, api);
    if (hostCtrl) poseTools.appendChild(hostCtrl);
    if (holdCtrl) poseTools.appendChild(holdCtrl);
  } else if (previewKey === 'unitId' && def) {
    const holdCtrl = unitHoldControl(def, api);
    if (holdCtrl) poseTools.appendChild(holdCtrl);
  }
  if (poseTools.childNodes.length) controlsBar.appendChild(poseTools);

  const statsLines = (previewStatusLines(api, previewKey, def) || []).slice();
  if (!statsLines.length && def && def.id) {
    statsLines.push('Id: ' + def.id);
  } else if (!statsLines.length) {
    statsLines.push('Id: ' + (templateId || '—'));
  }
  const statsBtn = document.createElement('button');
  statsBtn.type = 'button';
  statsBtn.className = 'editor-btn-dark editor-preview-stats-btn';
  statsBtn.textContent = 'Stats';
  statsBtn.title = 'Show preview stats';
  const openStats = (ev) => {
    if (ev) ev.stopPropagation();
    showStatsPopover(statsBtn, statsLines);
  };
  statsBtn.addEventListener('click', openStats);
  statsBtn.addEventListener('pointerenter', () => {
    if (statsPopoverHideTimer) {
      clearTimeout(statsPopoverHideTimer);
      statsPopoverHideTimer = 0;
    }
    showStatsPopover(statsBtn, statsLines);
  });
  statsBtn.addEventListener('pointerleave', () => {
    statsPopoverHideTimer = setTimeout(() => hideStatsPopover(), 160);
  });
  ensureStatsPopover().addEventListener('pointerenter', () => {
    if (statsPopoverHideTimer) {
      clearTimeout(statsPopoverHideTimer);
      statsPopoverHideTimer = 0;
    }
  });
  ensureStatsPopover().addEventListener('pointerleave', () => {
    statsPopoverHideTimer = setTimeout(() => hideStatsPopover(), 160);
  });

  controlsBar.appendChild(zoomOut);
  controlsBar.appendChild(zoomLabel);
  controlsBar.appendChild(zoomIn);
  controlsBar.appendChild(statsBtn);
  body.appendChild(controlsBar);
  applyView();

  body.appendChild(square);
  const caption =
    previewWrap && previewWrap.querySelector
      ? previewWrap.querySelector('.editor-preview-caption')
      : null;
  if (caption) body.appendChild(caption);
  if (previewKey === 'skillId') {
    note.textContent = 'Skill preview (icon or placeholder).';
  } else if (!recordHasPreviewArt(def, previewKey)) {
    note.textContent =
      'No Art / Model yet — placeholder shown. Set Art to bake a live sprite.';
  } else {
    note.textContent = 'Live preview (Settings record).';
  }
  body.appendChild(note);
  fitPreviewArt(body);
}

function claimLivePreview(source, api, kind, templateId) {
  livePreviewClaim = {
    source: source || null,
    kind: kind || '',
    templateId: templateId || '',
  };
  if (api) syncObjectsLivePreview(api);
}

function releaseLivePreviewClaim(source, api) {
  if (livePreviewClaim.source !== source) return;
  livePreviewClaim = { source: null, kind: '', templateId: '' };
  if (api) syncObjectsLivePreview(api);
}

export function claimTrailPreview(source, api, kind, templateId) {
  const mode = api && api.getUiMode ? api.getUiMode() : 'map';
  // Objects mode: Settings/tools hover feeds Live Preview only — keep Trail clean.
  if (mode === 'objects' && (source === 'settings' || source === 'tools')) {
    claimLivePreview(source, api, kind, templateId);
    return;
  }
  trailClaim = {
    source: source || null,
    kind: kind || '',
    templateId: templateId || '',
  };
  const tray = document.getElementById('editor-placed-tray');
  if (!tray || !api) return;
  if (templateId) fillCatalogPreview(tray, api, kind, templateId);
  else {
    const panel = tray.querySelector('#editor-placed-panel');
    if (panel) panel.replaceChildren();
  }
  syncTrailVisibility(tray);
}

export function releaseTrailClaim(source, api) {
  const mode = api && api.getUiMode ? api.getUiMode() : 'map';
  if (mode === 'objects' && (source === 'settings' || source === 'tools')) {
    releaseLivePreviewClaim(source, api);
    clearTrailPreview();
    return;
  }
  if (trailClaim.source !== source) return;
  trailClaim = { source: null, kind: '', templateId: '' };
  refreshTrail(api);
}

export function refreshTrail(api) {
  const tray = document.getElementById('editor-placed-tray');
  if (!tray) return;
  const mode = api && api.getUiMode ? api.getUiMode() : 'map';
  // Objects / Rules: Trail is for Map placed selection only — do not refill from settings.
  if (mode !== 'map') {
    if (trailClaim.source === 'settings' || trailClaim.source === 'tools') {
      clearTrailPreview();
    } else if (trailClaim.source === 'placed') {
      renderPlacedTray(tray, api);
    } else {
      syncTrailVisibility(tray);
    }
    return;
  }
  if (
    (trailClaim.source === 'settings' || trailClaim.source === 'tools') &&
    trailClaim.templateId
  ) {
    fillCatalogPreview(tray, api, trailClaim.kind, trailClaim.templateId);
    syncTrailVisibility(tray);
    return;
  }
  renderPlacedTray(tray, api);
}

function field(label, input, kind) {
  const wrap = document.createElement('label');
  if (kind) wrap.className = kind;
  if (label) {
    const titleSpan = document.createElement('span');
    titleSpan.className = 'editor-field-label';
    titleSpan.textContent = label;
    wrap.appendChild(titleSpan);
  }
  const resolveHelp = () => {
    const value = input && 'value' in input ? input.value : '';
    return getFieldHelp(label, null, value);
  };
  const help = resolveHelp();
  if (help) {
    wrap.title = help;
    wrap.dataset.fieldHelp = help;
    wrap.dataset.tooltipText = help;
    bindFieldHelpHover(wrap, resolveHelp);
  }
  wrap.appendChild(input);
  return wrap;
}

function columnMark(text, kind) {
  const span = document.createElement('span');
  if (kind) span.className = kind;
  span.textContent = text;
  return span;
}

function numberOf(value, min, onChange) {
  const node = document.createElement('input');
  node.type = 'number';
  node.min = String(min);
  node.value = value == null ? '' : String(value);
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

function selectOf(options, value, onChange) {
  const node = document.createElement('select');
  const seen = {};
  for (let i = 0; i < options.length; i++) {
    if (seen[options[i].value]) continue;
    seen[options[i].value] = true;
    const option = document.createElement('option');
    option.value = options[i].value;
    option.textContent = options[i].label;
    node.appendChild(option);
  }
  node.value = value == null ? '' : String(value);
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

function choiceList(names, current) {
  const options = [{ value: '', label: '(none)' }];
  const seen = { '': true };
  for (let i = 0; i < names.length; i++) {
    if (!names[i] || seen[names[i]]) continue;
    seen[names[i]] = true;
    options.push({ value: names[i], label: names[i] });
  }
  if (current && !seen[current]) options.push({ value: current, label: current });
  return options;
}

function idList(ids, current) {
  const options = [];
  const seen = {};
  for (let i = 0; i < ids.length; i++) {
    if (!ids[i] || seen[ids[i]]) continue;
    seen[ids[i]] = true;
    options.push({ value: ids[i], label: formatCatalogId(ids[i]) });
  }
  if (current && !seen[current]) options.unshift({ value: current, label: formatCatalogId(current) });
  return options;
}

function parseUnitSpec(spec) {
  const text = String(spec || '');
  const cut = text.lastIndexOf(':');
  if (cut < 0) return { id: text.trim(), count: 1 };
  return {
    id: text.slice(0, cut).trim(),
    count: Math.max(1, parseInt(text.slice(cut + 1), 10) || 1),
  };
}

function collectStrings(records, key) {
  const out = [];
  function take(node) {
    if (typeof node === 'string') {
      if (node && out.indexOf(node) < 0) out.push(node);
      return;
    }
    if (!Array.isArray(node)) return;
    for (let i = 0; i < node.length; i++) take(node[i]);
  }
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walk(node[i]);
      return;
    }
    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      if (keys[i] === key) take(node[key]);
      else walk(node[keys[i]]);
    }
  }
  for (let i = 0; i < records.length; i++) walk(records[i]);
  return out;
}

function mapRecords(map) {
  const rows = [];
  const ids = Object.keys(map || {});
  for (let i = 0; i < ids.length; i++) rows.push(map[ids[i]]);
  return rows;
}

function measureControl(bar, text, className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  if (className) button.className = className;
  button.style.position = 'absolute';
  button.style.visibility = 'hidden';
  bar.appendChild(button);
  const width = button.offsetWidth;
  button.remove();
  return width;
}

function packTabPages(widths, gap, limit) {
  const pages = [];
  let page = [];
  let used = 0;
  for (let i = 0; i < widths.length; i++) {
    const need = widths[i] + (page.length ? gap : 0);
    if (page.length && used + need > limit) {
      pages.push(page);
      page = [i];
      used = widths[i];
    } else {
      page.push(i);
      used += need;
    }
  }
  if (page.length) pages.push(page);
  if (!pages.length) pages.push([]);
  return pages;
}

function tabPages(bar, api) {
  const allowed = allowedTabIndices(api);
  const style = getComputedStyle(bar);
  const gap = parseFloat(style.columnGap || style.gap) || 0;
  const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const content = bar.clientWidth - pad;
  const widths = [];
  const indexBySlot = [];
  for (let s = 0; s < allowed.length; s++) {
    const i = allowed[s];
    widths.push(measureControl(bar, TABS[i][1], ''));
    indexBySlot.push(i);
  }
  if (!widths.length) return [[]];
  if (content <= 0) {
    return [indexBySlot.slice()];
  }
  // Pack only when tabs truly overflow — never force a half-split that invents [>].
  const pager = Math.max(measureControl(bar, '<', 'is-pager'), measureControl(bar, '>', 'is-pager'));
  const total = widths.reduce((sum, w, i) => sum + w + (i ? gap : 0), 0);
  if (content > 0 && total <= content + 1) {
    return [indexBySlot.slice()];
  }
  const room = Math.max(48, content - pager * 2 - gap * 2);
  const packed = packTabPages(widths, gap, room);
  // Remap packed slot indices → real TABS indices.
  return packed.map((page) => page.map((slot) => indexBySlot[slot]));
}

function paintTabBar(bar, pages, root, api) {
  bar.replaceChildren();
  const page = pages[catalogPage] || [];
  if (catalogPage > 0) {
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'is-pager';
    prev.textContent = '<';
    prev.setAttribute('aria-label', 'Previous catalogs');
    prev.addEventListener('click', () => {
      catalogPage -= 1;
      renderPanel(root, api);
    });
    bar.appendChild(prev);
  }
  for (let i = 0; i < page.length; i++) {
    const index = page[i];
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = TABS[index][1];
    const on = api.getTab() === TABS[index][0];
    if (on) button.className = 'is-on';
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    button.addEventListener('click', () => {
      api.setTab(TABS[index][0]);
      renderPanel(root, api);
    });
    bar.appendChild(button);
  }
  if (catalogPage < pages.length - 1) {
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'is-pager';
    next.textContent = '>';
    next.setAttribute('aria-label', 'Next catalogs');
    next.addEventListener('click', () => {
      catalogPage += 1;
      renderPanel(root, api);
    });
    bar.appendChild(next);
  }
}

function appendTabBar(root, api) {
  const bar = document.createElement('div');
  bar.className = 'editor-tabs';
  root.appendChild(bar);
  let pages = tabPages(bar, api);
  for (let guard = 0; guard < 8; guard++) {
    if (catalogPage >= pages.length) catalogPage = Math.max(0, pages.length - 1);
    if (catalogPage < 0) catalogPage = 0;
    paintTabBar(bar, pages, root, api);
    if (bar.scrollWidth <= bar.clientWidth + 1) return;
    const page = pages[catalogPage];
    if (!page || page.length <= 1) return;
    const moved = page.pop();
    if (!pages[catalogPage + 1]) pages.push([]);
    pages[catalogPage + 1].unshift(moved);
  }
}

let panelRendering = false;
let panelRefreshQueued = false;

function workspaceHosts(api) {
  const mode = api && api.getUiMode ? api.getUiMode() : '';
  if (mode !== 'objects' && mode !== 'rules') return null;
  const tabs = document.getElementById('editor-ws-tabs-' + mode);
  const left = document.getElementById('editor-ws-left-' + mode);
  const mid = document.getElementById('editor-ws-mid-' + mode);
  if (!tabs || !left || !mid) return null;
  return { mode, tabs, left, mid };
}

export function renderPanel(root, api) {
  // Mid-build bake/onReady must not nest another renderPanel (was stacking 100s of benches).
  if (panelRendering) {
    panelRefreshQueued = true;
    return;
  }
  panelRendering = true;
  try {
    do {
      panelRefreshQueued = false;
      const ws = workspaceHosts(api);
      const prevRail = ws
        ? ws.left.querySelector('.editor-rail')
        : root.querySelector('.editor-rail');
      const prevSettings = ws
        ? ws.mid.querySelector('.editor-settings')
        : root.querySelector('.editor-settings');
      const railScroll = prevRail ? prevRail.scrollTop : 0;
      const settingsScroll = prevSettings ? prevSettings.scrollTop : 0;
      const doc = api.getDoc();
      if (ws) {
        ws.tabs.replaceChildren();
        ws.left.replaceChildren();
        ws.mid.replaceChildren();
        if (root) root.replaceChildren();
        appendTabBar(ws.tabs, api);
      } else {
        root.replaceChildren();
        appendTabBar(root, api);
      }

      const tab = api.getTab();
      const kind = itemKindOf(tab);
      const rail = renderRail(api, doc, tab);
      const settings = document.createElement('div');
      settings.className = 'editor-settings';
      if (tab === 'area') renderArea(settings, api, doc);
      else if (tab === 'spawn') renderSpawns(settings, api, doc);
      else if (tab === 'unit') renderSheet(settings, api, doc, doc.units, 'unitId', 'Unit');
      else if (tab === 'weapon') renderGear(settings, api, doc);
      else if (kind) renderSheet(settings, api, doc, doc.items, 'itemId', 'Item');
      else if (tab === 'skill') renderSkillSheet(settings, api, doc);
      else renderRules(settings, api, doc);

      if (ws) {
        ws.left.appendChild(rail);
        ws.mid.appendChild(settings);
      } else {
        const bench = document.createElement('div');
        bench.className = 'editor-bench';
        bench.appendChild(rail);
        bench.appendChild(settings);
        root.appendChild(bench);
      }
      rail.scrollTop = railScroll;
      settings.scrollTop = settingsScroll;
      fitPreviewArt(ws ? ws.mid : root);
      if (api.getUiMode && api.getUiMode() === 'objects') {
        syncObjectsLivePreview(api);
      }
    } while (panelRefreshQueued);
  } finally {
    panelRendering = false;
  }
}

/** Resolve Trail/catalog target — WEAPON items use weapon art, not color swatch. */
function resolveCatalogPreviewTarget(doc, kind, templateId) {
  if (!doc || !templateId) {
    return { previewKey: 'itemId', def: null, noteText: 'Object place preview' };
  }
  // Icon_* always routes to Icon_Catalog via artGroup — never Block/item type.
  if (kind === 'artGroup' || /^Icon_/i.test(String(templateId))) {
    return {
      previewKey: 'artGroup',
      def: { id: templateId, artId: templateId },
      noteText: /^Icon_/i.test(String(templateId)) ? 'Icon preview' : 'Art group preview',
    };
  }
  if (kind === 'unit') {
    const unitDef = doc.units && doc.units[templateId];
    if (unitDef) {
      return {
        previewKey: 'unitId',
        def: unitDef,
        noteText: 'Unit place preview',
      };
    }
    const vehicleItem = doc.items && doc.items[templateId];
    if (
      vehicleItem &&
      (vehicleItem.kind === 'VEHICLE' || vehicleItem.isVehicle)
    ) {
      return {
        previewKey: 'itemId',
        def: vehicleItem,
        noteText: 'Vehicle unit-host preview',
      };
    }
    return {
      previewKey: 'unitId',
      def: null,
      noteText: 'Unit place preview',
    };
  }
  if (kind === 'weapon' && doc.weapons && doc.weapons[templateId]) {
    return {
      previewKey: 'weaponId',
      def: doc.weapons[templateId],
      noteText: 'Weapon / loadout preview',
    };
  }
  if (kind === 'skill' && doc.skills && doc.skills[templateId]) {
    return {
      previewKey: 'skillId',
      def: doc.skills[templateId],
      noteText: 'Skill preview',
    };
  }

  const item = doc.items && doc.items[templateId];
  if (item) {
    const cat = itemCategory(item);
    if (cat === 'Weapon') {
      const wid =
        (typeof item.weaponId === 'string' && item.weaponId) || templateId;
      const weapon = weaponRecordOf(doc, wid) || item;
      return {
        previewKey: 'weaponId',
        def: weapon,
        noteText: 'Weapon / loadout preview',
      };
    }
    let noteText = 'Object place preview';
    if (cat === 'Turret') noteText = 'Turret place preview';
    else if (cat === 'Block' || cat === 'Base' || cat === 'Door') {
      noteText = 'Block place preview';
    }
    return { previewKey: 'itemId', def: item, noteText: noteText };
  }

  if (doc.weapons && doc.weapons[templateId]) {
    return {
      previewKey: 'weaponId',
      def: doc.weapons[templateId],
      noteText: 'Weapon / loadout preview',
    };
  }

  if (doc.units && doc.units[templateId]) {
    return {
      previewKey: 'unitId',
      def: doc.units[templateId],
      noteText: 'Unit place preview',
    };
  }

  if (doc.skills && doc.skills[templateId]) {
    return {
      previewKey: 'skillId',
      def: doc.skills[templateId],
      noteText: 'Skill preview',
    };
  }

  return { previewKey: 'itemId', def: null, noteText: 'Object place preview' };
}

/** Map → Objects jump target for Expand (no modal overlay). */
function objectsTabForPreview(previewKey, record) {
  if (previewKey === 'unitId') {
    return { tab: 'unit', sheetKey: 'unitId', id: record.id };
  }
  if (previewKey === 'weaponId') {
    return { tab: 'weapon', sheetKey: 'weaponId', id: record.id };
  }
  if (previewKey === 'skillId') {
    return { tab: 'skill', sheetKey: 'skillId', id: record.id };
  }
  if (previewKey === 'itemId' && record) {
    const cat = itemCategory(record);
    if (cat === 'Vehicle') {
      return { tab: 'item:Vehicle', sheetKey: 'itemId', id: record.id };
    }
    if (cat === 'Vest') {
      return { tab: 'item:Vest', sheetKey: 'itemId', id: record.id };
    }
    if (cat === 'Weapon') {
      const wid =
        (typeof record.weaponId === 'string' && record.weaponId.trim()) ||
        record.id;
      return { tab: 'weapon', sheetKey: 'weaponId', id: wid };
    }
    // Block / Turret / Base / Door / Generator / Factory share Block rail.
    return { tab: 'item:Block', sheetKey: 'itemId', id: record.id };
  }
  return null;
}

function expandRecordToObjects(api, previewKey, record) {
  if (!api || !record || !record.id) return;
  const target = objectsTabForPreview(previewKey, record);
  if (!target) return;
  const id = target.id || record.id;
  api.setSheetId(target.sheetKey, id);
  if (target.sheetKey === 'weaponId') {
    if (record.kind === 'TOOL') {
      api.setSheetId('gearPick', 'tool');
      api.setSheetId('meleeId', id);
      api.setSheetId('itemId', record.id);
    } else {
      api.setSheetId('gearPick', 'gun');
    }
  }
  api.setTab(target.tab);
  if (typeof api.setUiMode === 'function') api.setUiMode('objects');
  else if (api.refreshPanel) api.refreshPanel();
  if (api.playUiClick) api.playUiClick();
}

/** Expand only on Map Trail / Map Inspector — hidden in Objects workspace. */
function previewExpandOpts(api, previewKey, record) {
  const mode = api && api.getUiMode ? api.getUiMode() : 'map';
  if (mode !== 'map') return {};
  if (!record || !record.id) return {};
  if (previewKey === 'unitId' || previewKey === 'weaponId' || previewKey === 'skillId') {
    return {
      expand: true,
      onExpand: () => expandRecordToObjects(api, previewKey, record),
    };
  }
  if (previewKey === 'itemId') {
    const cat = itemCategory(record);
    if (
      cat === 'Block' ||
      cat === 'Turret' ||
      cat === 'Base' ||
      cat === 'Door' ||
      cat === 'Generator' ||
      cat === 'Factory' ||
      cat === 'Vehicle' ||
      cat === 'Weapon'
    ) {
      return {
        expand: true,
        onExpand: () => expandRecordToObjects(api, 'itemId', record),
      };
    }
  }
  return {};
}

function fillCatalogPreview(trayEl, api, kind, templateId) {
  const doc = api.getDoc();
  const panel = trayEl.querySelector('#editor-placed-panel') || trayEl;
  if (!doc || !templateId) {
    panel.replaceChildren();
    return;
  }
  const resolved = resolveCatalogPreviewTarget(doc, kind, templateId);
  const previewKey = resolved.previewKey;
  const def = resolved.def;
  const noteText = resolved.noteText;
  panel.replaceChildren();
  if (!def) return;

  // Trail-only bake refresh — never renderPanel (keeps Settings picker open).
  let trailFilling = false;
  const trailReady = () => {
    if (trailFilling) return;
    if (
      trailClaim.source &&
      trailClaim.kind === kind &&
      trailClaim.templateId === templateId
    ) {
      trailFilling = true;
      try {
        fillCatalogPreview(trayEl, api, kind, templateId);
      } finally {
        trailFilling = false;
      }
    }
  };

  trayEl.setAttribute('aria-label', 'Trail');
  const header = document.createElement('div');
  header.className = 'editor-placed-header';
  const title = document.createElement('span');
  title.className = 'editor-placed-title';
  title.textContent = 'Preview · ' + formatCatalogId(templateId);
  header.appendChild(title);
  panel.appendChild(header);
  panel.appendChild(
    previewFor(api, previewKey, def, { onReady: trailReady, trail: true })
  );
  const stats = previewStatusBlock(api, previewKey, def);
  if (stats) panel.appendChild(stats);
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent = noteText;
  panel.appendChild(note);
  fitPreviewArt(panel);
}

/** Claim trail preview from tools/settings hover (does not fight placed until released). */
export function renderCatalogTrailPreview(trayEl, api, kind, templateId, source) {
  claimTrailPreview(source || 'tools', api, kind, templateId);
  if (trayEl) syncTrailVisibility(trayEl);
}

function clearPlacedSelection(api) {
  if (api.setSelectedPlacedIds) api.setSelectedPlacedIds([]);
  else if (api.setSelectedPlacedId) api.setSelectedPlacedId('');
}

function selectedPlacedItems(api, doc) {
  const ids = api.getSelectedPlacedIds
    ? api.getSelectedPlacedIds()
    : (api.getSelectedPlacedId ? [api.getSelectedPlacedId()].filter(Boolean) : []);
  if (!doc || !Array.isArray(doc.placedObjects) || !ids.length) return [];
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const item = doc.placedObjects.find((p) => p && p.id === ids[i]);
    if (item) out.push(item);
  }
  return out;
}

function selectionIsSameType(items) {
  if (!items.length) return false;
  const kind = items[0].kind;
  const templateId = items[0].templateId || '';
  for (let i = 1; i < items.length; i++) {
    if (items[i].kind !== kind || (items[i].templateId || '') !== templateId) return false;
  }
  return true;
}

export function renderPlacedTray(trayEl, api) {
  if (!trayEl) return;
  // Hover preview from settings/tools keeps ownership until released.
  if (
    (trailClaim.source === 'settings' || trailClaim.source === 'tools') &&
    trailClaim.templateId
  ) {
    fillCatalogPreview(trayEl, api, trailClaim.kind, trailClaim.templateId);
    syncTrailVisibility(trayEl);
    return;
  }

  const doc = api.getDoc();
  const items = selectedPlacedItems(api, doc);
  const panel = trayEl.querySelector('#editor-placed-panel') || trayEl;
  if (!items.length) {
    trailClaim = { source: null, kind: '', templateId: '' };
    panel.replaceChildren();
    syncTrailVisibility(trayEl);
    return;
  }

  const sameType = selectionIsSameType(items);
  const primary = items[0];
  trailClaim = {
    source: 'placed',
    kind: primary.kind === 'unit' ? 'unit' : 'object',
    templateId: sameType ? (primary.templateId || '') : '',
  };
  trayEl.setAttribute('aria-label', 'Trail');
  panel.replaceChildren();

  const header = document.createElement('div');
  header.className = 'editor-placed-header';
  const title = document.createElement('span');
  title.className = 'editor-placed-title';
  if (items.length === 1) {
    title.textContent = 'Trail · ' + formatCatalogId(primary.templateId || primary.id);
  } else if (sameType) {
    title.textContent = 'Trail · ' + formatCatalogId(primary.templateId || primary.id) + ' ×' + items.length;
  } else {
    title.textContent = 'Trail · ' + items.length + ' selected (mixed)';
  }
  header.appendChild(title);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'editor-placed-close editor-icon-close';
  closeBtn.innerHTML =
    '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">' +
    '<path d="M2 2L10 10M10 2L2 10" stroke="currentColor" stroke-width="1.8" stroke-linecap="square"/></svg>';
  closeBtn.title = 'Close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.addEventListener('click', () => {
    clearPlacedSelection(api);
    api.paint();
    renderPlacedTray(trayEl, api);
  });
  header.appendChild(closeBtn);
  panel.appendChild(header);

  if (sameType) {
    let def = null;
    let pKey = 'itemId';
    if (primary.kind === 'unit') {
      def = doc.units && doc.units[primary.templateId];
      pKey = 'unitId';
      if (!def && doc.items && doc.items[primary.templateId]) {
        const item = doc.items[primary.templateId];
        if (item.kind === 'VEHICLE' || item.isVehicle) {
          def = item;
          pKey = 'itemId';
        }
      }
    } else {
      def = doc.items && doc.items[primary.templateId];
    }
    if (def) {
      panel.appendChild(previewFor(api, pKey, def));
      const stats = previewStatusBlock(api, pKey, def);
      if (stats) panel.appendChild(stats);
    }
  } else {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'Mixed types — Team and Delete only.';
    panel.appendChild(note);
  }

  if (sameType) {
    let sharedMax = items[0].maxHp != null ? items[0].maxHp : items[0].currentHp || 100;
    let sharedCur = items[0].currentHp != null ? items[0].currentHp : sharedMax;
    let maxSame = true;
    let curSame = true;
    for (let i = 0; i < items.length; i++) {
      const maxHpVal = items[i].maxHp != null ? items[i].maxHp : items[i].currentHp || 100;
      const curHpVal = items[i].currentHp != null ? items[i].currentHp : maxHpVal;
      if (maxHpVal !== sharedMax) maxSame = false;
      if (curHpVal !== sharedCur) curSame = false;
      if (maxHpVal < sharedMax) sharedMax = maxHpVal;
    }

    const hpRow = document.createElement('div');
    hpRow.className = 'editor-placed-hp-row';

    const hpWrap = document.createElement('label');
    hpWrap.textContent = items.length > 1 ? 'Current HP (all)' : 'Current HP';
    const hpInput = document.createElement('input');
    hpInput.type = 'number';
    hpInput.min = '1';
    hpInput.max = String(sharedMax);
    hpInput.value = curSame ? String(sharedCur) : '';
    hpInput.placeholder = curSame ? '' : 'mixed';
    hpInput.addEventListener('change', () => {
      const next = Math.max(1, Number(hpInput.value) || 1);
      for (let i = 0; i < items.length; i++) {
        const maxHpVal = items[i].maxHp != null ? items[i].maxHp : items[i].currentHp || 100;
        items[i].currentHp = Math.min(maxHpVal, next);
      }
      hpInput.value = String(next);
      api.touch();
      api.paint();
    });
    hpWrap.appendChild(hpInput);
    hpRow.appendChild(hpWrap);

    const maxHpWrap = document.createElement('label');
    maxHpWrap.textContent = 'Max HP';
    const maxHpInput = document.createElement('input');
    maxHpInput.type = 'number';
    maxHpInput.value = maxSame ? String(sharedMax) : '';
    maxHpInput.placeholder = maxSame ? '' : 'mixed';
    maxHpInput.disabled = true;
    maxHpInput.title = 'From template — not editable';
    maxHpWrap.appendChild(maxHpInput);
    hpRow.appendChild(maxHpWrap);
    panel.appendChild(hpRow);
  }

  const teamWrap = document.createElement('label');
  teamWrap.textContent = items.length > 1 ? 'Team (all)' : 'Team';
  const teamSelect = document.createElement('select');
  const packTeams = GAME_PACK && GAME_PACK.teams;
  const teamOpts = teamSelectOptions(doc, null, packTeams);
  for (let i = 0; i < teamOpts.length; i++) {
    const opt = document.createElement('option');
    opt.value = teamOpts[i].value;
    opt.textContent = teamOpts[i].label;
    teamSelect.appendChild(opt);
  }
  let teamSame = true;
  const defaultTeam = firstTeamId(doc, packTeams);
  const team0 = items[0].team != null ? items[0].team : defaultTeam;
  for (let i = 1; i < items.length; i++) {
    const t = items[i].team != null ? items[i].team : defaultTeam;
    if (t !== team0) teamSame = false;
  }
  if (teamSame) teamSelect.value = String(team0);
  else {
    const mixed = document.createElement('option');
    mixed.value = '';
    mixed.textContent = 'mixed';
    teamSelect.insertBefore(mixed, teamSelect.firstChild);
    teamSelect.value = '';
  }
  teamSelect.addEventListener('change', () => {
    if (teamSelect.value === '') return;
    const next = Number(teamSelect.value) || 0;
    for (let i = 0; i < items.length; i++) {
      items[i].team = next;
      if (!items[i].overrides || typeof items[i].overrides !== 'object') {
        items[i].overrides = {};
      }
      items[i].overrides.team = next;
    }
    api.touch();
    api.paint();
  });
  teamWrap.appendChild(teamSelect);
  panel.appendChild(teamWrap);

  // Per-instance overrides (B5) — empty = inherit template.
  if (items.length === 1) {
    const inst = items[0];
    if (!inst.overrides || typeof inst.overrides !== 'object') inst.overrides = {};
    const ov = inst.overrides;
    const ovSec = document.createElement('div');
    ovSec.className = 'editor-placed-overrides';
    const ovTitle = document.createElement('p');
    ovTitle.className = 'editor-note editor-mount-subtitle';
    ovTitle.textContent = 'Overrides (instance)';
    ovSec.appendChild(ovTitle);

    const faceWrap = document.createElement('label');
    faceWrap.textContent = 'Rotation (°)';
    const faceIn = document.createElement('input');
    faceIn.type = 'number';
    faceIn.step = '45';
    const faceDeg =
      ov.facingDeg != null
        ? Number(ov.facingDeg)
        : ((Number(inst.facingRad) || 0) * 180) / Math.PI;
    faceIn.value = String(Math.round(faceDeg * 100) / 100);
    faceIn.addEventListener('change', () => {
      let deg = Number(faceIn.value);
      if (!isFinite(deg)) deg = 0;
      ov.facingDeg = deg;
      inst.facingRad = (deg * Math.PI) / 180;
      api.touch({ historyLabel: 'Facing Override' });
      api.paint();
    });
    faceWrap.appendChild(faceIn);
    ovSec.appendChild(faceWrap);

    const hpOvWrap = document.createElement('label');
    hpOvWrap.textContent = 'HP Override';
    const hpOvIn = document.createElement('input');
    hpOvIn.type = 'number';
    hpOvIn.min = '1';
    hpOvIn.placeholder = 'inherit';
    hpOvIn.value = ov.hpOverride != null ? String(ov.hpOverride) : '';
    hpOvIn.addEventListener('change', () => {
      const raw = hpOvIn.value.trim();
      if (!raw) {
        delete ov.hpOverride;
      } else {
        const n = Math.max(1, Number(raw) || 1);
        ov.hpOverride = n;
        inst.currentHp = n;
      }
      api.touch();
      api.paint();
    });
    hpOvWrap.appendChild(hpOvIn);
    ovSec.appendChild(hpOvWrap);

    const skinWrap = document.createElement('label');
    skinWrap.textContent = 'Initial Skin';
    const skinIn = document.createElement('input');
    skinIn.type = 'text';
    skinIn.placeholder = 'inherit';
    skinIn.value = ov.initialSkin != null ? String(ov.initialSkin) : '';
    skinIn.addEventListener('change', () => {
      const v = skinIn.value.trim();
      if (!v) delete ov.initialSkin;
      else ov.initialSkin = v;
      api.touch();
    });
    skinWrap.appendChild(skinIn);
    ovSec.appendChild(skinWrap);

    if (inst.kind === 'object') {
      const openLab = document.createElement('label');
      openLab.className = 'is-check';
      const openCb = document.createElement('input');
      openCb.type = 'checkbox';
      openCb.checked = ov.startOpen === true;
      openCb.addEventListener('change', () => {
        if (openCb.checked) ov.startOpen = true;
        else delete ov.startOpen;
        api.touch();
      });
      openLab.appendChild(openCb);
      openLab.appendChild(document.createTextNode(' Start Open / Enabled'));
      ovSec.appendChild(openLab);
    }

    const clearOv = document.createElement('button');
    clearOv.type = 'button';
    clearOv.className = 'editor-btn-dark';
    clearOv.textContent = 'Clear Overrides';
    clearOv.addEventListener('click', () => {
      inst.overrides = {};
      api.touch({ historyLabel: 'Clear Overrides' });
      renderPlacedTray(trayEl, api);
    });
    ovSec.appendChild(clearOv);
    panel.appendChild(ovSec);
  }

  const actionRow = document.createElement('div');
  actionRow.className = 'editor-btn-row';

  const rotBtn = document.createElement('button');
  rotBtn.type = 'button';
  rotBtn.className = 'ui-bevel';
  rotBtn.textContent = 'Rotate';
  rotBtn.title = 'Rotate 45° (R / E) · Q = reverse';
  rotBtn.addEventListener('click', (ev) => {
    const step = ev.shiftKey ? Math.PI / 2 : Math.PI / 4;
    if (api.rotateSelection) api.rotateSelection(step);
    else {
      for (let i = 0; i < items.length; i++) {
        const cur = Number(items[i].facingRad) || 0;
        items[i].facingRad = cur + step;
        if (!items[i].overrides || typeof items[i].overrides !== 'object') {
          items[i].overrides = {};
        }
        items[i].overrides.facingDeg = (items[i].facingRad * 180) / Math.PI;
      }
      api.touch({ historyLabel: 'Rotate Placed' });
      api.paint();
      renderPlacedTray(trayEl, api);
    }
  });
  actionRow.appendChild(rotBtn);

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'is-delete-record';
  delBtn.textContent = items.length > 1 ? 'Del all' : 'Del';
  delBtn.title = items.length > 1 ? 'Delete selected instances' : 'Delete placed instance';
  delBtn.addEventListener('click', () => {
    const drop = {};
    for (let i = 0; i < items.length; i++) drop[items[i].id] = true;
    doc.placedObjects = (doc.placedObjects || []).filter((p) => p && !drop[p.id]);
    clearPlacedSelection(api);
    api.touch({ historyLabel: 'Delete' });
    api.paint();
    renderPlacedTray(trayEl, api);
  });
  actionRow.appendChild(delBtn);
  panel.appendChild(actionRow);

  fitPreviewArt(panel);
  syncTrailVisibility(trayEl);
}

function railButton(label, on, onClick, hint) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.title = hint || label;
  if (hint) button.setAttribute('aria-label', hint);
  if (on) button.className = 'is-on';
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
  button.addEventListener('click', onClick);
  return button;
}

/** Search box that filters rail buttons by id/label text. */
function appendRailSearch(rail) {
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'editor-rail-search';
  input.placeholder = 'Search id / label…';
  input.setAttribute('aria-label', 'Filter catalog');
  input.addEventListener('input', () => {
    const q = String(input.value || '').trim().toLowerCase();
    const kids = rail.querySelectorAll('button');
    for (let i = 0; i < kids.length; i++) {
      const btn = kids[i];
      if (btn.textContent === '+') {
        btn.hidden = false;
        continue;
      }
      const text = (btn.textContent || '').toLowerCase();
      const title = (btn.title || '').toLowerCase();
      btn.hidden = !!(q && text.indexOf(q) < 0 && title.indexOf(q) < 0);
    }
  });
  rail.appendChild(input);
  return input;
}

/** Select a sheet row; returns false when id is already selected (skip remount flash). */
function selectSheetIfNew(api, key, id) {
  if (api.getSheetId(key) === id) return false;
  api.setSheetId(key, id);
  return true;
}

function renderPanelIfSheetChanged(api, key, id) {
  if (!selectSheetIfNew(api, key, id)) return;
  renderPanel(api.panelRoot(), api);
}

function renderRail(api, doc, tab) {
  const rail = document.createElement('div');
  rail.className = 'editor-rail';
  if (tab === 'area') {
    for (let i = 0; i < doc.areas.length; i++) {
      const id = doc.areas[i].id;
      rail.appendChild(
        railButton(id, api.getSelectedAreaId() === id, () => {
          if (api.getSelectedAreaId() === id) return;
          clearPlacedSelection(api);
          api.selectArea(id);
          api.paint();
          api.refreshPanel();
        })
      );
    }
    return rail;
  }
  if (tab === 'spawn') {
    const seats = doc.playerSpawns || [];
    rail.appendChild(
      railButton('Host', api.getSpawnKey() === 'host', () => {
        if (api.getSpawnKey() === 'host') return;
        api.selectSpawnKey('host');
        api.paint();
        renderPanel(api.panelRoot(), api);
      })
    );
    let playerCount = 0;
    for (let i = 0; i < seats.length; i++) {
      if (seats[i].role !== 'player') continue;
      const key = 'player:' + playerCount;
      const team = seats[i].team | 0;
      playerCount += 1;
      rail.appendChild(
        railButton('Player ' + team, api.getSpawnKey() === key, () => {
          if (api.getSpawnKey() === key) return;
          api.selectSpawnKey(key);
          api.paint();
          renderPanel(api.panelRoot(), api);
        })
      );
    }
    const teamCount = doc.teams && doc.teams.length ? doc.teams.length : 1;
    if (playerCount < teamCount) {
      rail.appendChild(
        railButton('+', false, () => {
          const used = {};
          for (let i = 0; i < seats.length; i++) {
            if (seats[i].role === 'player') used[seats[i].team | 0] = true;
          }
          let team = 0;
          const teams = doc.teams || [];
          for (let i = 0; i < teams.length; i++) {
            const id = teams[i].id | 0;
            if (id >= 1 && !used[id]) {
              team = id;
              break;
            }
          }
          if (!team) return;
          doc.playerSpawns.push({
            role: 'player',
            // Empty until user picks a unit — no Player / ids[0] invent.
            unitId: '',
            team: team,
            areaId: doc.areas[0] ? doc.areas[0].id : '',
          });
          api.selectSpawnKey('player:' + playerCount);
          api.touch();
          api.paint();
          renderPanel(api.panelRoot(), api);
        }, 'Add player')
      );
    }
    for (let i = 0; i < doc.spawns.length; i++) {
      const waveNum = i + 1;
      if (doc.spawns[i]) doc.spawns[i].wave = waveNum;
      const key = 'wave:' + i;
      rail.appendChild(
        railButton('wave ' + waveNum, api.getSpawnKey() === key, () => {
          if (api.getSpawnKey() === key) return;
          if (doc.spawns[i]) doc.spawns[i].wave = waveNum;
          api.selectSpawnKey(key);
          api.paint();
          renderPanel(api.panelRoot(), api);
        })
      );
    }
    rail.appendChild(
      railButton('+', false, () => {
        const area = api.getSelectedArea();
        const unitIds = Object.keys(doc.units || {});
        const waveNum = doc.spawns.length + 1;
        doc.spawns.push({
          wave: waveNum,
          timeStart: 0,
          team: 2,
          areaId: area ? area.id : doc.areas[0] ? doc.areas[0].id : '',
          points: [
            {
              areaId: area ? area.id : doc.areas[0] ? doc.areas[0].id : '',
              units: unitIds[0] ? [unitIds[0] + ':1'] : [],
            },
          ],
          units: unitIds[0] ? [unitIds[0] + ':1'] : [],
        });
        api.selectSpawnKey('wave:' + (doc.spawns.length - 1));
        api.touch();
        api.paint();
        renderPanel(api.panelRoot(), api);
      }, 'Add wave')
    );
    return rail;
  }
  if (tab === 'rules') {
    const key = api.getRulesKey();
    rail.appendChild(
      railButton('Rule', key === 'rule', () => {
        if (api.getRulesKey() === 'rule') return;
        api.selectRulesKey('rule');
        renderPanel(api.panelRoot(), api);
      })
    );
    rail.appendChild(
      railButton('Player', key === 'player', () => {
        if (api.getRulesKey() === 'player') return;
        api.selectRulesKey('player');
        renderPanel(api.panelRoot(), api);
      })
    );
    rail.appendChild(
      railButton('ArmorType', key === 'armorType', () => {
        if (api.getRulesKey() === 'armorType') return;
        api.selectRulesKey('armorType');
        renderPanel(api.panelRoot(), api);
      })
    );
    rail.appendChild(
      railButton('Upgrades', key === 'upgrades', () => {
        if (api.getRulesKey() === 'upgrades') return;
        api.selectRulesKey('upgrades');
        renderPanel(api.panelRoot(), api);
      })
    );
    rail.appendChild(
      railButton('DayNight', key === 'dayNight', () => {
        if (api.getRulesKey() === 'dayNight') return;
        api.selectRulesKey('dayNight');
        renderPanel(api.panelRoot(), api);
      })
    );
    return rail;
  }
  if (tab === 'weapon') {
    appendGearRail(rail, api, doc);
    return rail;
  }
  if (tab === 'skill') {
    appendSkillRail(rail, api, doc);
    return rail;
  }
  const kind = itemKindOf(tab);
  const sheet = sheetOf(doc, tab);
  if (kind) {
    appendKindRail(rail, api, sheet, kind);
    return rail;
  }
  appendRailSearch(rail);
  const ids = Object.keys(sheet.map);
  let selected = api.getSheetId(sheet.key) || '';
  // Event-driven: clear stale id only — never auto-select ids[0] / Player.
  if (selected && ids.indexOf(selected) < 0) {
    selected = '';
    api.setSheetId(sheet.key, '');
  }
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    rail.appendChild(
      railButton(formatCatalogId(id), selected === id, () => {
        renderPanelIfSheetChanged(api, sheet.key, id);
      }, formatCatalogId(id))
    );
  }
  rail.appendChild(
    railButton('+', false, () => {
      const rows = mapRecords(sheet.map);
      const id = nextId(sheet.map, kindPrefixForNew(tab));
      const row = sheet.key === 'unitId' ? blankRecord(unionShape(rows)) : blankFor(sheet.key);
      if (sheet.key === 'itemId') row._autoNamed = true;
      row.id = id;
      sheet.map[id] = row;
      api.setSheetId(sheet.key, id);
      api.touch({ historyLabel: 'Add Record' });
      renderPanel(api.panelRoot(), api);
    })
  );
  return rail;
}

function itemKindOf(tab) {
  if (typeof tab === 'string' && tab.indexOf('item:') === 0) return tab.slice(5);
  return '';
}

function idsOfKind(map, kind) {
  const ids = Object.keys(map || {});
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const group = itemRailGroup(map[ids[i]]);
    if (kind === 'Block') {
      if (isBlockTabKind(group)) out.push(ids[i]);
    } else if (kind === 'Vest' || kind === 'Armor' || kind === 'Helmet') {
      // Item tab rail: Vest + Helmet + Shield + Shield Energy
      if (isArmorTabKind(group)) out.push(ids[i]);
    } else if (kind === 'Resource') {
      if (group === 'Resource' || group === 'Ammo') out.push(ids[i]);
    } else if (group === kind) out.push(ids[i]);
  }
  return out;
}

const BLOCK_RAIL_SECTIONS = ['Block', 'Door', 'Generator', 'Factory', 'Base'];

function railHeading(text) {
  const node = document.createElement('p');
  node.className = 'editor-rail-label';
  node.textContent = text;
  return node;
}

function blockDisplayType(record) {
  const group = itemRailGroup(record);
  if (group === 'Wire' || group === 'Heal') return 'Block';
  return group;
}

function appendBlockRail(rail, api, sheet) {
  appendRailSearch(rail);
  const ids = Object.keys(sheet.map || {});
  const buckets = {};
  for (let s = 0; s < BLOCK_RAIL_SECTIONS.length; s++) buckets[BLOCK_RAIL_SECTIONS[s]] = [];
  for (let i = 0; i < ids.length; i++) {
    const typeName = blockDisplayType(sheet.map[ids[i]]);
    if (!buckets[typeName]) continue;
    buckets[typeName].push(ids[i]);
  }
  const flat = [];
  for (let s = 0; s < BLOCK_RAIL_SECTIONS.length; s++) {
    const list = buckets[BLOCK_RAIL_SECTIONS[s]];
    for (let i = 0; i < list.length; i++) flat.push(list[i]);
  }
  let selected = api.getSheetId(sheet.key) || '';
  if (selected && flat.indexOf(selected) < 0) {
    selected = '';
    api.setSheetId(sheet.key, '');
  }
  for (let s = 0; s < BLOCK_RAIL_SECTIONS.length; s++) {
    const typeName = BLOCK_RAIL_SECTIONS[s];
    rail.appendChild(railHeading(typeName));
    const list = buckets[typeName];
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      const label = formatCatalogId(id);
      rail.appendChild(
        railButton(label, selected === id, () => {
          renderPanelIfSheetChanged(api, sheet.key, id);
        }, label + ' · ' + typeName)
      );
    }
  }
  rail.appendChild(
    railButton('+', false, () => {
      const id = nextId(sheet.map, kindPrefixForNew('item:Block'));
      const row = blankFor(sheet.key, 'Block');
      row._autoNamed = true;
      row.id = id;
      sheet.map[id] = row;
      api.setSheetId(sheet.key, id);
      api.touch();
      renderPanel(api.panelRoot(), api);
    }, 'Add block')
  );
}

function appendSkillRail(rail, api, doc) {
  appendRailSearch(rail);
  const skills = doc.skills || {};
  const ids = Object.keys(skills).filter((id) => {
    const upper = String(id || '').toUpperCase();
    // Skills tab: no Tile / Backpack entries or labels.
    if (upper === 'TILE' || upper.indexOf('BACKPACK') >= 0) return false;
    const rec = skills[id];
    const type = rec && rec.effect && rec.effect.type ? String(rec.effect.type).toUpperCase() : '';
    if (type === 'TILE' || type.indexOf('BACKPACK') >= 0) return false;
    return true;
  });
  const known = skillEffectNames();
  const buckets = {};
  const order = [];
  for (let i = 0; i < ids.length; i++) {
    const effect = skills[ids[i]] && skills[ids[i]].effect;
    let typeName = (effect && effect.type) || 'Skill';
    const typeUpper = String(typeName).toUpperCase();
    if (typeUpper === 'TILE' || typeUpper.indexOf('BACKPACK') >= 0) typeName = 'Skill';
    if (!buckets[typeName]) {
      buckets[typeName] = [];
      order.push(typeName);
    }
    buckets[typeName].push(ids[i]);
  }
  order.sort((a, b) => {
    const ai = known.indexOf(a);
    const bi = known.indexOf(b);
    if (ai >= 0 && bi >= 0) return ai - bi;
    if (ai >= 0) return -1;
    if (bi >= 0) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  let pick = api.getSheetId('skillId') || '';
  const flat = [];
  for (let s = 0; s < order.length; s++) {
    const list = buckets[order[s]];
    for (let i = 0; i < list.length; i++) flat.push(list[i]);
  }
  if (pick && flat.indexOf(pick) < 0) {
    pick = '';
    api.setSheetId('skillId', '');
  }
  for (let i = 0; i < flat.length; i++) {
    const id = flat[i];
    const label = formatCatalogId(id);
    rail.appendChild(
      railButton(label, pick === id, () => {
        renderPanelIfSheetChanged(api, 'skillId', id);
      }, label)
    );
  }
  rail.appendChild(
    railButton('+', false, () => {
      const id = nextId(skills, 'Skill');
      const row = blankFor('skillId', 'MELEE_SWING');
      row._autoNamed = true;
      row.id = id;
      skills[id] = row;
      api.setSheetId('skillId', id);
      api.touch();
      renderPanel(api.panelRoot(), api);
    }, 'Add skill')
  );
}

function renderSkillSheet(body, api, doc) {
  renderSheet(body, api, doc, doc.skills, 'skillId', 'Skill');
}

function appendKindRail(rail, api, sheet, kind) {
  if (kind === 'Block') {
    appendBlockRail(rail, api, sheet);
    return;
  }
  appendRailSearch(rail);
  const ids = idsOfKind(sheet.map, kind);
  let selected = api.getSheetId(sheet.key) || '';
  if (selected && ids.indexOf(selected) < 0) {
    selected = '';
    api.setSheetId(sheet.key, '');
  }
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    rail.appendChild(
      railButton(formatCatalogId(id), selected === id, () => {
        renderPanelIfSheetChanged(api, sheet.key, id);
      }, formatCatalogId(id))
    );
  }
  rail.appendChild(
    railButton('+', false, () => {
      const id = nextId(sheet.map, kindPrefixForNew('item:' + kind));
      const row = blankFor(sheet.key, kind);
      if (sheet.key === 'itemId') row._autoNamed = true;
      row.id = id;
      sheet.map[id] = row;
      api.setSheetId(sheet.key, id);
      api.touch();
      renderPanel(api.panelRoot(), api);
    })
  );
}

function itemRailGroup(record) {
  if (!record) return 'Block';
  if (record.pending) return record.pendingCategory || 'Block';
  return itemCategory(record);
}

function sheetOf(doc, tab) {
  if (tab === 'weapon') return { map: doc.weapons, key: 'weaponId', prefix: 'Weapon' };
  if (itemKindOf(tab)) return { map: doc.items, key: 'itemId', prefix: 'Item' };
  if (tab === 'skill') return { map: doc.skills, key: 'skillId', prefix: 'Skill' };
  return { map: doc.units, key: 'unitId', prefix: 'Unit' };
}

function nextId(map, prefix) {
  let n = Object.keys(map).length + 1;
  let id = formatCatalogId(prefix + '_' + n);
  while (map[id]) {
    n += 1;
    id = formatCatalogId(prefix + '_' + n);
  }
  return id;
}

/**
 * Id prefix for a new record, named by its kind: Units→Unit, Weapons→
 * Weapon, Skills→Skill, and each Item tab by its own kind (Turret_1,
 * Ammo_1, Tool_1, …) instead of a generic Item_N.
 */
function kindPrefixForNew(tab, record) {
  if (tab === 'unit') return 'Unit';
  if (tab === 'weapon') return 'Weapon';
  if (tab === 'skill') return 'Skill';
  const kind = itemKindOf(tab) || (record ? itemCategory(record) : '') || 'Item';
  if (kind === 'Generator') return 'Gen';
  if (kind === 'Vest' || kind === 'Armor') return 'Armor';
  if (kind === 'Shield' || kind === 'Shield Energy') return 'Shield';
  return String(kind).replace(/\s+/g, '_');
}

function gearLists(doc) {
  return {
    guns: Object.keys(doc.weapons || {}),
    tools: idsOfKind(doc.items || {}, 'Tool'),
  };
}

function syncGear(api, doc) {
  const lists = gearLists(doc);
  let pick = api.getSheetId('gearPick');
  if (pick !== 'gun' && pick !== 'tool') pick = 'gun';
  let id = pick === 'tool' ? api.getSheetId('meleeId') : api.getSheetId('weaponId');
  const list = pick === 'tool' ? lists.tools : lists.guns;
  // Event-driven: never invent guns[0]/tools[0] — clear stale pick only.
  if (!id || list.indexOf(id) < 0) {
    id = '';
    if (pick === 'tool') api.setSheetId('meleeId', '');
    else api.setSheetId('weaponId', '');
  }
  api.setSheetId('gearPick', pick);
  return { pick: pick, id: id, guns: lists.guns, tools: lists.tools };
}

function appendGearRail(rail, api, doc) {
  appendRailSearch(rail);
  const gear = syncGear(api, doc);
  for (let i = 0; i < gear.guns.length; i++) {
    const id = gear.guns[i];
    rail.appendChild(
      railButton(formatCatalogId(id), gear.pick === 'gun' && gear.id === id, () => {
        if (gear.pick === 'gun' && gear.id === id) return;
        api.setSheetId('gearPick', 'gun');
        api.setSheetId('weaponId', id);
        renderPanel(api.panelRoot(), api);
      }, formatCatalogId(id))
    );
  }
  for (let i = 0; i < gear.tools.length; i++) {
    const id = gear.tools[i];
    rail.appendChild(
      railButton(formatCatalogId(id), gear.pick === 'tool' && gear.id === id, () => {
        if (gear.pick === 'tool' && gear.id === id) return;
        api.setSheetId('gearPick', 'tool');
        api.setSheetId('meleeId', id);
        renderPanel(api.panelRoot(), api);
      }, formatCatalogId(id))
    );
  }
  rail.appendChild(
    railButton('+', false, () => {
      const id = nextId(doc.weapons, 'Weapon');
      const row = blankFor('weaponId', 'Normal');
      row.id = id;
      doc.weapons[id] = row;
      api.setSheetId('gearPick', 'gun');
      api.setSheetId('weaponId', id);
      api.touch();
      renderPanel(api.panelRoot(), api);
    }, 'Add piece')
  );
}

function renderGear(body, api, doc) {
  const gear = syncGear(api, doc);
  if (!gear.id) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent =
      gear.guns.length || gear.tools.length
        ? 'Select an item to edit.'
        : 'Add an id from the side tabs. It uses the same template as the others.';
    body.appendChild(note);
    return;
  }
  if (gear.pick === 'tool') {
    api.setSheetId('itemId', gear.id);
    renderSheet(body, api, doc, doc.items, 'itemId');
    return;
  }
  api.setSheetId('weaponId', gear.id);
  renderSheet(body, api, doc, doc.weapons, 'weaponId');
}

function renderArea(body, api, doc) {
  const area = api.getSelectedArea();
  if (!area) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'Drag a rectangle on the map. Each area becomes a side tab.';
    body.appendChild(note);
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'editor-prop-grid';
  grid.appendChild(
    field(
      'Action',
      selectOf(choiceList(['MoveTo'], area.action || ''), area.action || '', (value) => {
        area.action = value;
        if (!area.action) delete area.action;
        api.touch();
      }),
      'is-short'
    )
  );
  grid.appendChild(
    field(
      'Condition',
      selectOf(choiceList(['EnterArea'], area.condition || ''), area.condition || '', (value) => {
        area.condition = value;
        if (!area.condition) delete area.condition;
        if (area.condition !== 'EnterArea') {
          delete area.team;
          delete area.teams;
        }
        api.touch();
        renderPanel(api.panelRoot(), api);
      }),
      'is-short'
    )
  );
  const names = [];
  for (let i = 0; i < doc.areas.length; i++) {
    if (doc.areas[i].id !== area.id) names.push(doc.areas[i].id);
  }
  grid.appendChild(
    field(
      'Target area',
      selectOf(choiceList(names, area.target || ''), area.target || '', (value) => {
        area.target = value;
        if (!area.target) delete area.target;
        api.touch();
      }),
      'is-short'
    )
  );
  body.appendChild(grid);
  if (area.condition === 'EnterArea') {
    const column = document.createElement('div');
    column.className = 'editor-stack is-full-row';
    renderAreaTeams(column, api, area);
    body.appendChild(column);
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Delete area';
  remove.addEventListener('click', async () => {
    const yes = api.confirm
      ? await api.confirm('Delete area ' + (area.id || '') + '?', {
          title: 'Delete',
          variant: 'danger',
          okLabel: 'Delete',
          cancelLabel: 'Cancel',
        })
      : true;
    if (!yes) return;
    doc.areas = doc.areas.filter((row) => row.id !== area.id);
    api.selectArea('');
    api.touch();
    api.paint();
    renderPanel(api.panelRoot(), api);
  });
  body.appendChild(remove);
}

function rulesTeamIds(doc) {
  const ids = teamIdsFromDoc(doc, GAME_PACK && GAME_PACK.teams);
  return ids.length ? ids : [];
}

function ensureAreaTeams(area, doc) {
  const allowed = rulesTeamIds(doc);
  const allow = Object.create(null);
  for (let i = 0; i < allowed.length; i++) allow[allowed[i]] = true;
  if (!Array.isArray(area.teams)) {
    const first = area.team == null || area.team === '' ? allowed[0] : area.team | 0;
    area.teams = [allow[first] ? first : allowed[0]];
  }
  const next = [];
  for (let i = 0; i < area.teams.length; i++) {
    const id = area.teams[i] | 0;
    if (allow[id]) next.push(id);
  }
  area.teams = next.length ? next : [allowed[0]];
  area.team = area.teams[0];
  return area.teams;
}

function renderAreaTeams(column, api, area) {
  const doc = api.getDoc ? api.getDoc() : null;
  const teams = ensureAreaTeams(area, doc);
  const allowed = rulesTeamIds(doc);
  const options = [];
  for (let i = 0; i < allowed.length; i++) {
    options.push({ value: String(allowed[i]), label: String(allowed[i]) });
  }
  for (let i = 0; i < teams.length; i++) {
    const line = document.createElement('div');
    line.className = 'editor-line';
    line.appendChild(
      field(
        i === 0 ? 'Team' : '',
        selectOf(options, teams[i], (value) => {
          teams[i] = value | 0;
          area.team = teams.length ? teams[0] | 0 : undefined;
          if (!teams.length) delete area.team;
          api.touch();
        }),
        'is-grow'
      )
    );
    line.appendChild(
      xButton('Remove team', () => {
        teams.splice(i, 1);
        if (teams.length) area.team = teams[0] | 0;
        else delete area.team;
        api.touch();
        renderPanel(api.panelRoot(), api);
      })
    );
    column.appendChild(line);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = 'Add';
  add.setAttribute('aria-label', 'Add team');
  add.addEventListener('click', () => {
    const used = {};
    for (let i = 0; i < teams.length; i++) used[teams[i] | 0] = true;
    let next = allowed[0];
    for (let n = 0; n < allowed.length; n++) {
      if (!used[allowed[n]]) {
        next = allowed[n];
        break;
      }
    }
    teams.push(next);
    area.team = teams[0] | 0;
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  column.appendChild(add);
}

function seatTeamOptions(doc, row) {
  const options = [];
  const used = {};
  const seats = doc.playerSpawns || [];
  const host = row && row.role === 'host';
  for (let i = 0; i < seats.length; i++) {
    if (host || seats[i] === row || seats[i].role === 'host') continue;
    used[seats[i].team | 0] = true;
  }
  const teams = doc.teams || [];
  for (let i = 0; i < teams.length; i++) {
    const id = teams[i].id | 0;
    if (id < 1 || used[id]) continue;
    options.push({ value: String(id), label: String(id) });
  }
  const current = row.team | 0;
  if (current && !used[current] && !options.some((option) => option.value === String(current))) {
    options.unshift({ value: String(current), label: String(current) });
  }
  if (!options.length) options.push({ value: String(current || 1), label: String(current || 1) });
  return options;
}

/** Seat / host: single area only. */
function appendSeatAreaRow(body, api, doc, row) {
  const line = document.createElement('div');
  line.className = 'editor-line';
  const allAreas = (doc.areas || []).map((area) => area.id).filter(Boolean);
  if (!allAreas.length) {
    const center = document.createElement('span');
    center.textContent = 'Path center';
    line.appendChild(field('Area', center));
  } else {
    line.appendChild(
      field(
        'Area',
        selectOf(idList(allAreas, row.areaId || ''), row.areaId || '', (value) => {
          row.areaId = value;
          api.touch();
          api.paint();
        }),
        'is-grow'
      )
    );
  }
  body.appendChild(line);
}

/**
 * Migrate legacy wave row → points[{ areaId, units }].
 * Each Area box owns its own unit list (not shared across the wave).
 */
function normalizeWavePoints(row) {
  if (!row) return [];
  if (Array.isArray(row.points) && row.points.length) {
    for (let i = 0; i < row.points.length; i++) {
      const p = row.points[i] || {};
      if (!Array.isArray(p.units)) p.units = [];
      row.points[i] = p;
    }
    row.areaId = row.points[0].areaId || '';
    return row.points;
  }
  const units = Array.isArray(row.units) ? row.units.slice() : [];
  const ids = Array.isArray(row.areaIds) && row.areaIds.length
    ? row.areaIds.slice()
    : row.areaId
      ? [row.areaId]
      : [''];
  row.points = ids.map((areaId, i) => ({
    areaId: areaId || '',
    units: i === 0 ? units : [],
  }));
  if (!row.points.length) row.points = [{ areaId: '', units: [] }];
  row.areaId = row.points[0].areaId || '';
  delete row.areaIds;
  // Keep row.units as mirror of first point for older readers.
  row.units = row.points[0].units;
  return row.points;
}

function appendWaveUnitRows(body, api, doc, point, refresh) {
  const unitIds = Object.keys(doc.units || {});
  const specs = Array.isArray(point.units) ? point.units : [];
  if (specs.length) {
    const head = document.createElement('div');
    head.className = 'editor-line is-head is-compact-head editor-spawn-unit-row';
    head.appendChild(columnMark('Unit', 'is-grow'));
    head.appendChild(columnMark('Count', 'is-short'));
    head.appendChild(columnMark('', 'is-remove'));
    body.appendChild(head);
  }
  for (let i = 0; i < specs.length; i++) {
    const spec = parseUnitSpec(specs[i]);
    const unitLine = document.createElement('div');
    unitLine.className = 'editor-line is-compact-row editor-spawn-unit-row';
    const unitPicker = settingsUnitPicker(api, unitIds, spec.id, (value) => {
      point.units[i] = value + ':' + spec.count;
      api.touch();
      refresh();
    });
    const unitField = field('', unitPicker, 'is-grow');
    bindFieldHelpHover(unitField, () => getFieldHelp('Unit'));
    unitLine.appendChild(unitField);
    const countField = field(
      '',
      numberOf(spec.count, 1, (value) => {
        point.units[i] = spec.id + ':' + Math.max(1, value | 0);
        api.touch();
        refresh();
      }),
      'is-short'
    );
    bindFieldHelpHover(countField, () => getFieldHelp('Count'));
    unitLine.appendChild(countField);
    const dropUnit = document.createElement('button');
    dropUnit.type = 'button';
    dropUnit.className = 'editor-btn-danger is-x';
    dropUnit.title = 'Remove unit';
    dropUnit.textContent = '×';
    dropUnit.addEventListener('click', () => {
      point.units.splice(i, 1);
      api.touch();
      refresh();
    });
    unitLine.appendChild(dropUnit);
    body.appendChild(unitLine);
  }
  const addUnit = document.createElement('button');
  addUnit.type = 'button';
  addUnit.className = 'editor-list-add editor-spawn-add-unit';
  addUnit.textContent = '+ Add unit';
  addUnit.addEventListener('click', () => {
    if (!unitIds[0]) return;
    if (!Array.isArray(point.units)) point.units = [];
    point.units.push(unitIds[0] + ':1');
    api.touch();
    refresh();
  });
  body.appendChild(addUnit);
}

/** Wave: each Area is its own box with its own units. */
function appendWaveSpawnPoints(body, api, doc, row) {
  appendSectionTitle(body, 'Spawn points');
  const points = normalizeWavePoints(row);
  const allAreas = (doc.areas || []).map((area) => area.id).filter(Boolean);
  const refresh = () => {
    row.areaId = (row.points && row.points[0] && row.points[0].areaId) || '';
    row.units = (row.points && row.points[0] && row.points[0].units) || [];
    renderPanel(api.panelRoot(), api);
  };
  if (!allAreas.length) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'No areas on map — add an Area first, or points spawn at path center.';
    body.appendChild(note);
  }
  for (let i = 0; i < points.length; i++) {
    const idx = i;
    const point = points[idx];
    const box = document.createElement('div');
    box.className = 'editor-fields editor-spawn-point';
    const areaLine = document.createElement('div');
    areaLine.className = 'editor-line is-compact-row editor-spawn-point-head';
    if (allAreas.length) {
      areaLine.appendChild(
        field(
          'Area',
          selectOf(idList(allAreas, point.areaId || ''), point.areaId || '', (value) => {
            point.areaId = value;
            api.touch();
            api.paint();
            refresh();
          }),
          'is-grow'
        )
      );
    } else {
      const center = document.createElement('span');
      center.textContent = 'Path center';
      areaLine.appendChild(field('Area', center, 'is-grow'));
    }
    const dropPoint = document.createElement('button');
    dropPoint.type = 'button';
    dropPoint.className = 'editor-btn-danger is-x';
    dropPoint.textContent = '×';
    dropPoint.title = 'Remove this Area group';
    dropPoint.addEventListener('click', () => {
      row.points.splice(idx, 1);
      if (!row.points.length) row.points = [{ areaId: '', units: [] }];
      api.touch();
      api.paint();
      refresh();
    });
    areaLine.appendChild(dropPoint);
    box.appendChild(areaLine);
    appendWaveUnitRows(box, api, doc, point, refresh);
    body.appendChild(box);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = 'Add Area group';
  add.addEventListener('click', () => {
    const used = {};
    for (let i = 0; i < points.length; i++) {
      if (points[i].areaId) used[points[i].areaId] = true;
    }
    const pick = allAreas.find((id) => !used[id]) || allAreas[0] || '';
    row.points.push({ areaId: pick, units: [] });
    api.touch();
    api.paint();
    refresh();
  });
  body.appendChild(add);
}

function settingsUnitPicker(api, unitIds, currentId, onPick) {
  return buildCatalogListPicker({
    ids: unitIds,
    value: currentId || '',
    allowEmpty: false,
    formatId: formatCatalogId,
    onHoverId: (id) => {
      renderCatalogTrailPreview(document.getElementById('editor-placed-tray'), api, 'unit', id, 'settings');
    },
    onHoverEnd: () => releaseTrailClaim('settings', api),
    onChange: (id) => {
      releaseTrailClaim('settings', api);
      if (onPick) onPick(id);
    },
  });
}

function renderSeat(body, api, doc, row, canDelete) {
  const grid = document.createElement('div');
  grid.className = 'editor-prop-grid';
  grid.appendChild(
    field(
      'Player teams',
      selectOf(
        [
          { value: 'friendly', label: 'Friendly' },
          { value: 'friendlyFire', label: 'Friendly Fire' },
        ],
        doc.playerFriendlyFire ? 'friendlyFire' : 'friendly',
        (value) => {
          doc.playerFriendlyFire = value === 'friendlyFire';
          api.touch();
        }
      ),
      'is-short'
    )
  );
  const unitIds = Object.keys(doc.units || {});
  const seatUnitPicker = settingsUnitPicker(api, unitIds, row.unitId || '', (value) => {
    row.unitId = value;
    api.touch();
  });
  grid.appendChild(field('Unit', seatUnitPicker, 'is-short'));
  grid.appendChild(
    field(
      'Team',
      selectOf(seatTeamOptions(doc, row), row.team, (value) => {
        row.team = value | 0;
        api.touch();
        api.paint();
        renderPanel(api.panelRoot(), api);
      }),
      'is-short'
    )
  );
  body.appendChild(grid);
  appendSeatAreaRow(body, api, doc, row);
  if (!canDelete) return;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Delete row';
  remove.addEventListener('click', async () => {
    const yes = api.confirm
      ? await api.confirm('Delete player seat?', {
          title: 'Delete',
          variant: 'danger',
          okLabel: 'Delete',
          cancelLabel: 'Cancel',
        })
      : true;
    if (!yes) return;
    doc.playerSpawns = (doc.playerSpawns || []).filter((seat) => seat !== row);
    api.selectSpawnKey('host');
    api.touch();
    api.paint();
    renderPanel(api.panelRoot(), api);
  });
  body.appendChild(remove);
}

function renderSpawns(body, api, doc) {
  const key = api.getSpawnKey();
  const row = spawnRow(doc, key);
  if (!row) {
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent = 'Choose Host, a player, or a wave from the side tabs.';
    body.appendChild(note);
    return;
  }
  if (key === 'host' || key.indexOf('player:') === 0) {
    renderSeat(body, api, doc, row, key !== 'host');
    return;
  }

  const waveIndex = key.indexOf('wave:') === 0 ? (key.slice(5) | 0) : -1;
  const waveNum = waveIndex >= 0 ? waveIndex + 1 : Math.max(1, row.wave | 0);
  row.wave = waveNum;

  const grid = document.createElement('div');
  grid.className = 'editor-prop-grid';
  const waveInput = numberOf(waveNum, 1, () => {});
  waveInput.disabled = true;
  waveInput.title = 'Locked to rail tab wave ' + waveNum;
  grid.appendChild(field('Wave', waveInput, 'is-short'));
  grid.appendChild(
    field(
      'Time',
      numberOf(row.timeStart, 0, (value) => {
        row.timeStart = Math.max(0, Number(value) || 0);
        api.touch();
      }),
      'is-short'
    )
  );
  const teamIds = rulesTeamIds(doc);
  const teams = [];
  for (let i = 0; i < teamIds.length; i++) {
    teams.push({ value: String(teamIds[i]), label: String(teamIds[i]) });
  }
  grid.appendChild(
    field(
      'Team',
      selectOf(teams, row.team, (value) => {
        row.team = value | 0;
        api.touch();
      }),
      'is-short'
    )
  );
  body.appendChild(grid);
  appendWaveSpawnPoints(body, api, doc, row);

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Delete row';
  remove.addEventListener('click', async () => {
    const yes = api.confirm
      ? await api.confirm('Delete spawn row?', {
          title: 'Delete',
          variant: 'danger',
          okLabel: 'Delete',
          cancelLabel: 'Cancel',
        })
      : true;
    if (!yes) return;
    const index = key.slice(5) | 0;
    doc.spawns.splice(index, 1);
    api.selectSpawnKey('');
    api.touch();
    api.paint();
    renderPanel(api.panelRoot(), api);
  });
  body.appendChild(remove);
}

function renderSheet(body, api, doc, map, selectedKey) {
  const rows = mapRecords(map);
  let current = api.getSheetId(selectedKey) || '';
  if (current && !rows.some((row) => row.id === current)) {
    current = '';
    api.setSheetId(selectedKey, '');
  }
  const record = current ? rows.find((row) => row.id === current) : null;
  if (!record) {
    clearPreviewPool(api.getPack ? api.getPack() : null);
    previewOwnerKey = '';
    previewGeneration += 1;
    const note = document.createElement('p');
    note.className = 'editor-note';
    note.textContent =
      rows.length
        ? 'Select an item to edit.'
        : 'Add an id from the side tabs. It uses the same template as the others.';
    body.appendChild(note);
    return;
  }
  // Objects workspace uses the right Live Preview column — no duplicate mid-column preview.
  const uiMode = api.getUiMode ? api.getUiMode() : '';
  if (uiMode !== 'objects') {
    body.appendChild(previewFor(api, selectedKey, record));
    const sheetStats = previewStatusBlock(api, selectedKey, record);
    if (sheetStats) body.appendChild(sheetStats);
  }
  const shape = unionShape(rows);
  const ctx = {
    inlinePanels: uiMode === 'objects',
    canWear: (itemId) => {
      const item = doc.items && doc.items[itemId];
      if (!item) return false;
      const kind = String(item.kind || '');
      const itemKind = String(item.itemKind || '');
      if (kind === 'ARMOR' || kind === 'SHIELD') return true;
      // After Helmet tab split, tolerate tab names still on the row.
      return (
        kind === 'Helmet' ||
        kind === 'Vest' ||
        kind === 'Shield' ||
        kind === 'Shield Energy' ||
        itemKind === 'Helmet' ||
        itemKind === 'Vest' ||
        itemKind === 'Shield' ||
        itemKind === 'Shield Energy'
      );
    },
    stackCap: (itemId) => {
      const item = doc.items && doc.items[itemId];
      return item && item.kind === 'WEAPON' ? 1 : 0;
    },
    unitLayout: selectedKey === 'unitId',
    /** Objects mode = full workspace form (no Expand / no Extended modal). */
    unitQuick: false,
    /** Objects: Resist / AI expand inline (no modal overlay). */
    unitExtendedHost: uiMode === 'objects',
    weaponLoadout: (itemId) => {
      if (!itemId) return false;
      const item = doc.items && doc.items[itemId];
      if (item && item.kind === 'WEAPON') return true;
      return !!(doc.weapons && doc.weapons[itemId] && (!item || item.kind === 'WEAPON'));
    },
    armorTypes: armorTypeNames(doc),
    damageTypes: damageTypeNames(doc),
    choices: (key, current) => choiceIds(doc, key, current, record, selectedKey),
    rename: (next) => {
      const normalized = formatCatalogId(next);
      if (!normalized || normalized === record.id || map[normalized]) return;
      const prev = record.id;
      // A user-typed id is intentional — stop Apply-time kind naming.
      delete record._autoNamed;
      map[normalized] = record;
      record.id = normalized;
      delete map[prev];
      retarget(doc, selectedKey, prev, normalized);
      api.setSheetId(selectedKey, normalized);
      if (selectedKey === 'itemId' && api.getSheetId('gearPick') === 'tool') {
        api.setSheetId('meleeId', normalized);
      }
      api.touch();
      renderPanel(api.panelRoot(), api);
    },
    promoteArt: (key, row) => {
      const pack = api.getPack ? api.getPack() : null;
      promoteSheetRecordToMainPool(pack, doc, key, row, () => {
        if (api.paint) api.paint();
      });
    },
    afterApply: selectedKey === 'weaponId' ? (row) => {
      if (row.kind === 'TOOL') {
        const prev = row.id;
        delete doc.weapons[prev];
        let id = prev;
        if (doc.items[id]) {
          id = nextId(doc.items, kindPrefixForNew('item:Tool'));
          row.id = id;
        }
        doc.items[id] = row;
        api.setSheetId('gearPick', 'tool');
        api.setSheetId('meleeId', id);
        api.setSheetId('itemId', id);
      }
      api.touch();
      renderPanel(api.panelRoot(), api);
    } : null,
    confirm: (message, opts) =>
      api.confirm ? api.confirm(message, opts) : Promise.resolve(false),
    prompt: (message, def, opts) =>
      api.prompt ? api.prompt(message, def, opts) : Promise.resolve(def),
    touch: (structural) => {
      api.touch();
      api.paint();
      // Keep open Extended modal in sync with side Quick Inspector edits.
      if (selectedKey === 'unitId') {
        syncUnitExtendedIfOpen({ remountForm: !!structural });
      }
      if (structural) renderPanel(api.panelRoot(), api);
    },
    remove: () => {
      delete map[record.id];
      api.setSheetId(selectedKey, '');
      api.touch({ historyLabel: 'Delete Record' });
      renderPanel(api.panelRoot(), api);
    },
    duplicateRecord: (src) => {
      if (!src || !map) return;
      const prefix =
        selectedKey === 'unitId'
          ? 'Unit'
          : selectedKey === 'weaponId'
            ? 'Weapon'
            : selectedKey === 'skillId'
              ? 'Skill'
              : selectedKey === 'itemId'
                ? kindPrefixForNew('item:' + itemCategory(src))
                : 'Item';
      const id = nextId(map, prefix);
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = id;
      if (copy.label) copy.label = String(copy.label) + ' Copy';
      map[id] = copy;
      api.setSheetId(selectedKey, id);
      api.touch({ historyLabel: 'Duplicate Record' });
      renderPanel(api.panelRoot(), api);
    },
    trailPreview: (kind, templateId) => {
      if (!templateId) return;
      renderCatalogTrailPreview(
        document.getElementById('editor-placed-tray'),
        api,
        kind,
        templateId,
        'settings'
      );
    },
    trailRelease: () => releaseTrailClaim('settings', api),
    getDoc: () => doc,
    getPack: () => (api.getPack ? api.getPack() : null),
    /** Mount unit composite into an element (Extended Settings / side preview). */
    mountUnitPreview: (unitRecord, boxEl) => {
      if (!boxEl || !unitRecord) return;
      const pack = api.getPack ? api.getPack() : null;
      const docNow = api.getDoc ? api.getDoc() : doc;
      const paint = (entry) => {
        if (entry) mountEntryIntoPreviewBox(boxEl, entry);
      };
      const pooled = ensureUnitPoolEntry(pack, docNow, unitRecord, paint);
      if (pooled) paint(pooled);
    },
  };
  if (selectedKey !== 'unitId') {
    renderTyped(body, selectedKey, record, ctx);
    const category = record
      ? record.pending
        ? record.pendingCategory || 'Block'
        : itemCategory(record)
      : '';
    if (isEngageableEntityCategory(category)) {
      renderDropsAndEconomy(body, api, doc, record, selectedKey, {
        craft: showsCraft(selectedKey, record),
      });
    } else {
      if (showsCraft(selectedKey, record)) renderCraft(body, api, doc, record);
      if (showsDrops(selectedKey, record)) renderDropRows(body, api, doc, record, selectedKey);
    }
    return;
  }
  prependSettingsHeader(body, 'Unit', ctx, record, selectedKey);
  appendDivider(body);
  renderRecord(body, record, shape, ctx);
  renderDropsAndEconomy(body, api, doc, record, selectedKey, { craft: true });
}

function showsCraft(selectedKey, record) {
  if (!record) return false;
  if (selectedKey === 'weaponId') return true;
  if (selectedKey !== 'itemId') return false;
  const category = record.pending ? record.pendingCategory || 'Block' : itemCategory(record);
  if (isBlockTabKind(category) || isArmorTabKind(category) || category === 'Vehicle') {
    return true;
  }
  return (
    category === 'Turret' ||
    category === 'Ammo' ||
    category === 'Tool' ||
    category === 'Resource'
  );
}

function readEditorCraft(record) {
  const craft = record && record.editorCraft;
  if (!craft || typeof craft !== 'object' || Array.isArray(craft)) return { on: false, rows: [] };
  return { on: craft.on === true, rows: Array.isArray(craft.rows) ? craft.rows : [] };
}

function editorCraftOf(record) {
  if (!record.editorCraft || typeof record.editorCraft !== 'object' || Array.isArray(record.editorCraft)) {
    record.editorCraft = { on: false, rows: [] };
  }
  if (!Array.isArray(record.editorCraft.rows)) record.editorCraft.rows = [];
  return record.editorCraft;
}

function showsDrops(selectedKey, record) {
  if (!record || record.pending) return false;
  if (selectedKey === 'unitId') return true;
  if (selectedKey !== 'itemId') return false;
  const cat = itemCategory(record);
  return isEngageableEntityCategory(cat) || isBlockTabKind(cat);
}

function normalizeDropRow(row) {
  if (!row || typeof row !== 'object') {
    return { itemId: '', min: 1, max: 1, chance: 1 };
  }
  const itemId = row.itemId || row.id || '';
  const min = Math.max(1, Number(row.min != null ? row.min : row.count) || 1);
  const max = Math.max(min, Number(row.max != null ? row.max : min) || min);
  let chance = Number(row.chance);
  if (!isFinite(chance)) chance = 1;
  chance = Math.max(0, Math.min(1, chance));
  return { itemId, min, max, chance };
}

/** Unified drops[] for Units / Block / Turret / Vehicle (persists in map JSON). */
function readLootRows(record) {
  if (!record) return [];
  if (!Array.isArray(record.drops)) {
    if (Array.isArray(record.loot)) record.drops = record.loot.slice();
    else record.drops = [];
  }
  // Soft-migrate legacy block single-drop.
  if (!record.drops.length && record.dropItemId) {
    record.drops.push({
      itemId: record.dropItemId,
      min: Math.max(1, record.dropCount | 0 || 1),
      max: Math.max(1, record.dropCount | 0 || 1),
      chance: 1,
    });
  }
  const out = [];
  for (let i = 0; i < record.drops.length; i++) {
    out.push(normalizeDropRow(record.drops[i]));
  }
  // Normalize in place so JSON stays clean.
  record.drops = out;
  return out;
}

function writeLootRows(record, rows) {
  if (!record) return;
  const cleaned = [];
  for (let i = 0; i < rows.length; i++) {
    cleaned.push(normalizeDropRow(rows[i]));
  }
  record.drops = cleaned;
  record.loot = cleaned;
  // Keep legacy single-drop mirrors for harvest/runtime readers.
  if (cleaned.length) {
    record.dropItemId = cleaned[0].itemId || null;
    record.dropCount = cleaned[0].max || cleaned[0].min || 1;
  } else {
    delete record.dropItemId;
    delete record.dropCount;
  }
  delete record.editorDrops;
}

function renderDropsAndEconomy(body, api, doc, record, selectedKey, opts) {
  if (!record || record.pending) return;
  appendDivider(body);
  const wrap = document.createElement('div');
  wrap.className = 'editor-drops-section editor-drops-economy is-full-row';
  appendSectionTitle(wrap, 'Drops & Economy');

  const lootHead = document.createElement('p');
  lootHead.className = 'editor-note editor-mount-subtitle';
  lootHead.textContent = 'Drops / Loot';
  wrap.appendChild(lootHead);

  const ids = resourceItemIds(doc.items);
  const rows = readLootRows(record);
  const listGrid = document.createElement('div');
  listGrid.className = 'editor-list-grid editor-drops-grid';
  if (rows.length) {
    const head = document.createElement('div');
    head.className = 'editor-line is-head is-compact-head editor-drops-row';
    head.appendChild(columnMark('itemId', 'is-grow'));
    head.appendChild(columnMark('min', 'is-short'));
    head.appendChild(columnMark('max', 'is-short'));
    head.appendChild(columnMark('chance', 'is-short'));
    head.appendChild(columnMark('', 'is-remove'));
    listGrid.appendChild(head);
  }
  for (let i = 0; i < rows.length; i++) {
    const line = document.createElement('div');
    line.className = 'editor-line is-compact-row editor-drops-row';
    const options = [];
    for (let n = 0; n < ids.length; n++) options.push({ value: ids[n], label: ids[n] });
    if (rows[i].itemId && ids.indexOf(rows[i].itemId) < 0) {
      options.unshift({ value: rows[i].itemId, label: rows[i].itemId });
    }
    if (!options.length) options.push({ value: '', label: '(none)' });
    const current = options.some((option) => option.value === rows[i].itemId)
      ? rows[i].itemId
      : options[0].value;
    const pick = selectOf(options, current, (value) => {
      const list = readLootRows(record);
      if (!list[i]) return;
      list[i].itemId = value;
      writeLootRows(record, list);
      api.touch();
    });
    pick.setAttribute('aria-label', 'Drop itemId');
    pick.title = 'itemId';
    const minIn = numberOf(rows[i].min, 1, (value) => {
      const list = readLootRows(record);
      if (!list[i]) return;
      list[i].min = Math.max(1, value | 0);
      if (list[i].max < list[i].min) list[i].max = list[i].min;
      writeLootRows(record, list);
      api.touch();
    });
    minIn.setAttribute('aria-label', 'Drop min');
    minIn.placeholder = 'min';
    minIn.title = 'min';
    const maxIn = numberOf(rows[i].max, 1, (value) => {
      const list = readLootRows(record);
      if (!list[i]) return;
      list[i].max = Math.max(list[i].min || 1, value | 0);
      writeLootRows(record, list);
      api.touch();
    });
    maxIn.setAttribute('aria-label', 'Drop max');
    maxIn.placeholder = 'max';
    maxIn.title = 'max';
    const chanceIn = numberOf(rows[i].chance, 0, (value) => {
      const list = readLootRows(record);
      if (!list[i]) return;
      let c = Number(value);
      if (!isFinite(c)) c = 1;
      list[i].chance = Math.max(0, Math.min(1, c));
      writeLootRows(record, list);
      api.touch();
    });
    chanceIn.step = '0.05';
    chanceIn.min = '0';
    chanceIn.max = '1';
    chanceIn.setAttribute('aria-label', 'Drop chance');
    chanceIn.placeholder = 'chance';
    chanceIn.title = 'chance';
    // Empty labels — column header carries the names (Crafting-style compact rows).
    line.appendChild(field('', pick, 'is-grow editor-drops-item'));
    line.appendChild(field('', minIn, 'is-short editor-drops-num'));
    line.appendChild(field('', maxIn, 'is-short editor-drops-num'));
    line.appendChild(field('', chanceIn, 'is-short editor-drops-num'));
    const remove = xButton('Remove drop', () => {
      const list = readLootRows(record);
      list.splice(i, 1);
      writeLootRows(record, list);
      api.touch();
      renderPanel(api.panelRoot(), api);
    });
    remove.classList.add('editor-drops-remove');
    line.appendChild(remove);
    listGrid.appendChild(line);
  }
  wrap.appendChild(listGrid);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'editor-btn-dark editor-list-add';
  add.textContent = '+ Add Drop';
  add.setAttribute('aria-label', 'Add drop');
  add.addEventListener('click', () => {
    const list = readLootRows(record);
    list.push({
      itemId: ids[0] || '',
      min: 1,
      max: 1,
      chance: 1,
    });
    writeLootRows(record, list);
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  wrap.appendChild(add);

  body.appendChild(wrap);

  if (opts && opts.craft) {
    renderCraft(wrap, api, doc, record, { nested: true });
  }
}

/** Legacy entry — redirects to unified loot rows (Weapons/Resource keep craft separate). */
function renderDropRows(body, api, doc, record, selectedKey) {
  renderDropsAndEconomy(body, api, doc, record, selectedKey, { craft: false });
}

function resourceItemIds(items) {
  const ids = [];
  const keys = Object.keys(items || {});
  for (let i = 0; i < keys.length; i++) {
    const row = items[keys[i]];
    if (!row || row.pending) continue;
    const group = itemCategory(row);
    if (group !== 'Resource' && group !== 'Ammo') continue;
    const id = typeof row.id === 'string' && row.id ? row.id : keys[i];
    if (!id || ids.indexOf(id) >= 0) continue;
    ids.push(id);
  }
  return ids;
}

function renderCraft(body, api, doc, record, opts) {
  const craft = readEditorCraft(record);
  const nested = !!(opts && opts.nested);
  if (!nested) {
    appendDivider(body);
    appendSectionTitle(body, 'Crafting');
  } else {
    const sub = document.createElement('p');
    sub.className = 'editor-note editor-mount-subtitle';
    sub.textContent = 'Crafting';
    body.appendChild(sub);
  }
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = craft.on;
  toggle.addEventListener('change', () => {
    const state = editorCraftOf(record);
    state.on = toggle.checked;
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  body.appendChild(field('Craft', toggle));
  // Upgrade tick: this record gets a row (Name + Time) in the Rules
  // upgrades table — the game's upgrade pulse. Output starts from the
  // pack recipe when one exists.
  const upgToggle = document.createElement('input');
  upgToggle.type = 'checkbox';
  upgToggle.checked = record.editorUpgrade === true;
  upgToggle.addEventListener('change', () => {
    record.editorUpgrade = upgToggle.checked;
    record.editorUpgradeAt = upgToggle.checked ? Date.now() : 0;
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  body.appendChild(field('Upgrade', upgToggle));
  // Unchecked = hide craft rows entirely (data stays on record.editorCraft).
  if (!craft.on) return;

  const box = document.createElement('div');
  box.className = 'editor-craft';
  const ids = resourceItemIds(doc.items);
  const rows = craft.rows;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || typeof row !== 'object') continue;
    const line = document.createElement('div');
    line.className = 'editor-line is-compact-row';
    const options = [];
    for (let n = 0; n < ids.length; n++) options.push({ value: ids[n], label: ids[n] });
    if (!options.length) options.push({ value: '', label: '(none)' });
    const current = ids.indexOf(row.id) >= 0 ? row.id : options[0].value;
    const pick = selectOf(options, current, (value) => {
      const state = editorCraftOf(record);
      if (!state.rows[i] || typeof state.rows[i] !== 'object') return;
      state.rows[i].id = value;
      api.touch();
    });
    pick.setAttribute('aria-label', 'Resource');
    const count = numberOf(Math.max(1, row.count | 0), 1, (value) => {
      const state = editorCraftOf(record);
      if (!state.rows[i] || typeof state.rows[i] !== 'object') return;
      state.rows[i].count = Math.max(1, value | 0);
      api.touch();
    });
    count.setAttribute('aria-label', 'Count');
    line.appendChild(field('', pick, 'is-grow'));
    line.appendChild(field('', count, 'is-short'));
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'editor-btn-danger is-remove-text';
    removeBtn.textContent = '× Remove';
    removeBtn.title = 'Remove ingredient';
    removeBtn.setAttribute('aria-label', 'Remove ingredient');
    removeBtn.addEventListener('click', () => {
      const state = editorCraftOf(record);
      state.rows.splice(i, 1);
      api.touch();
      renderPanel(api.panelRoot(), api);
    });
    line.appendChild(removeBtn);
    box.appendChild(line);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'editor-list-add';
  add.textContent = '+ Add';
  add.addEventListener('click', () => {
    if (!ids.length) return;
    const state = editorCraftOf(record);
    state.on = true;
    state.rows.push({ id: ids[0], count: 1 });
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  box.appendChild(add);
  body.appendChild(box);
}

function nonPendingIds(map) {
  return Object.keys(map || {}).filter((id) => map[id] && !map[id].pending);
}

function ammoItemIds(items) {
  // Ammo shares the Resource pipe — weapon ammoTypeId picks any Resource stock.
  return resourceItemIds(items);
}

function sheetCategoryOf(doc, record, selectedKey) {
  if (selectedKey === 'unitId') return 'Unit';
  if (selectedKey === 'weaponId') return 'Weapon';
  if (selectedKey === 'skillId') return 'Skill';
  if (record) {
    if (record.pending) return record.pendingCategory || 'Block';
    return itemCategory(record);
  }
  return 'Block';
}

function choiceIds(doc, key, current, record, selectedKey) {
  const units = mapRecords(doc.units);
  const weapons = mapRecords(doc.weapons).filter((r) => r && !r.pending);
  const items = mapRecords(doc.items).filter((r) => r && !r.pending);
  const skills = mapRecords(doc.skills).filter((r) => r && !r.pending);
  const category = sheetCategoryOf(doc, record, selectedKey);
  let ids = [];
  if (key === 'model') {
    // Unit sheet only — never mix vehicle models.
    ids = modelIdsForCategory('Unit');
  } else if (key === 'modelId') {
    ids = modelIdsForCategory(category === 'Vehicle' ? 'Vehicle' : 'Unit');
  } else if (key === 'armorSlot') {
    ids = ['TOP', 'VEST'];
  } else if (key === 'artId') {
    if (category === 'Weapon') {
      const held = weaponArtGroups();
      const turrets = listWeaponTurretArtIds();
      ids = held.slice();
      for (let i = 0; i < turrets.length; i++) {
        if (ids.indexOf(turrets[i]) < 0) ids.push(turrets[i]);
      }
    } else {
      ids = artIdsForCategory(category, record || {});
    }
  } else if (key === 'iconId') {
    ids = listIconArtIds();
  } else if (key === 'bulletArtId') {
    ids = listBulletArtIds();
  } else if (key === 'shotFrameArtId') {
    const art = String((record && (record.artId || record.model)) || '');
    const frameId = art ? art + '_Frame_shot' : '';
    const discovered = listDiscoveredGroups('Weapon_Catalog.svg');
    if (frameId && discovered.indexOf(frameId) >= 0) {
      ids = [frameId];
    } else if (/^Weapon_Turrent_[123]$/i.test(art)) {
      ids = listWeaponShotFrameArtIds(art);
    } else {
      ids = [];
    }
  } else if (key === 'previewHost') {
    ids = ['unit', 'empty'];
  } else if (key === 'startUnitDriven') {
    ids = [''].concat(nonPendingIds(doc.units));
  } else if (key === 'ammoTypeId') {
    ids = ammoItemIds(doc.items);
  } else if (key === 'targetFaction') {
    ids = FACTION_CHOICES.slice();
  } else if (key === 'damageType') {
    ids = damageTypeNames(doc);
  } else if (key === 'reloadType') {
    ids = RELOAD_CHOICES.slice();
  } else if (key === 'armorType') {
    ids = armorTypeNames(doc);
  } else if (key === 'itemId') {
    ids = nonPendingIds(doc.items);
  } else if (key === 'defaultWeapon' || key === 'weaponId') {
    ids = nonPendingIds(doc.weapons);
    // Base / Turret: prefer Weapon_Turrent_* when present. Vehicle uses any weapon art.
    if (key === 'weaponId' && (category === 'Base' || category === 'Turret')) {
      const turretIds = ids.filter((id) =>
        isTurretWeaponRecord(doc.weapons[id])
      );
      if (turretIds.length) ids = turretIds;
    }
  } else if (key === 'skills' || key === 'activeSkills' || key === 'skillId') {
    ids = nonPendingIds(doc.skills);
  } else if (key === 'allowedGoals' || key === 'goalId') {
    ids = [
      'DESTROY_BASE',
      'ELIMINATE_PLAYER',
      'ELIMINATE_TARGET',
      'REACH_PATH_GOAL',
      'SURVIVE_RETREAT',
      'SEEK_HEAL_POINT',
      'HOLD_SECTOR',
      'REGROUP_ALLIES',
      'PLACE_TRAP',
      'REPAIR_STRUCTURE',
      'PROTECT_ALLY',
      'FLANK_POSITION',
      'SUICIDE_ATTACK',
    ];
  } else if (key === 'targetPriorityList') {
    ids = collectStrings(units, 'targetPriorityList');
    if (!ids.length) {
      ids = TARGET_PRIORITY_PRESETS.slice().concat(['TURRET', 'BASE', 'UNIT', 'ENEMY_UNIT']);
    } else {
      for (let i = 0; i < TARGET_PRIORITY_PRESETS.length; i++) {
        if (ids.indexOf(TARGET_PRIORITY_PRESETS[i]) < 0) ids.push(TARGET_PRIORITY_PRESETS[i]);
      }
    }
  } else if (key === 'preferredRange') {
    ids = ['CLOSE', 'MEDIUM', 'LONG_RANGE'];
  } else if (key === 'priorityEnum') {
    ids = ['NONE', 'HQ', 'OUTPOST', 'TURRET', 'WORKER', 'COMBAT', 'VEHICLE', 'RESOURCE'];
  } else if (key === 'aiRole') {
    ids = ['Grunt', 'Sidekick', 'Sniper', 'Vanguard', 'Boss_1v1'];
  } else {
    ids = collectStrings(units.concat(weapons, items, skills), key);
  }
  if (current && ids.indexOf(current) < 0) ids = [current].concat(ids);
  return ids;
}

function rewriteUnitSpecList(list, prev, next) {
  if (!Array.isArray(list)) return;
  for (let n = 0; n < list.length; n++) {
    const spec = parseUnitSpec(list[n]);
    if (spec.id === prev) list[n] = next + ':' + spec.count;
  }
}

function retarget(doc, kind, prev, next) {
  if (kind === 'unitId') {
    for (let i = 0; i < doc.spawns.length; i++) {
      const row = doc.spawns[i];
      rewriteUnitSpecList(row.units, prev, next);
      const points = Array.isArray(row.points) ? row.points : [];
      for (let p = 0; p < points.length; p++) {
        rewriteUnitSpecList(points[p] && points[p].units, prev, next);
      }
    }
    const seats = doc.playerSpawns || [];
    for (let i = 0; i < seats.length; i++) {
      if (seats[i].unitId === prev) seats[i].unitId = next;
    }
  }
  if (Array.isArray(doc.placedObjects)) {
    const targetKind = kind === 'unitId' ? 'unit' : kind === 'itemId' ? 'object' : '';
    if (targetKind) {
      for (let i = 0; i < doc.placedObjects.length; i++) {
        const inst = doc.placedObjects[i];
        if (inst && inst.kind === targetKind && inst.templateId === prev) {
          inst.templateId = next;
        }
      }
    }
  }
  const sheets = [doc.units, doc.weapons, doc.items];
  for (let s = 0; s < sheets.length; s++) {
    const rows = mapRecords(sheets[s]);
    for (let i = 0; i < rows.length; i++) rewriteRefs(rows[i], prev, next);
  }
}

function rewriteRefs(node, prev, next) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (node[i] === prev) node[i] = next;
      else rewriteRefs(node[i], prev, next);
    }
    return;
  }
  const keys = Object.keys(node);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === 'id' || keys[i] === 'label' || keys[i] === 'description' || keys[i] === 'color') continue;
    if (node[keys[i]] === prev) node[keys[i]] = next;
    else rewriteRefs(node[keys[i]], prev, next);
  }
}

/** Tracks which sheet record owns Preview Pool; change clears stale Draft bakes. */
let previewOwnerKey = '';
/** Bumps only when Settings current owner changes — same current keeps waiters alive. */
let previewGeneration = 0;

function emptyPreviewFrame() {
  return previewFrame().wrap;
}

/** Mount (or replace) pool sprite inside an existing preview box. */
function mountEntryIntoPreviewBox(box, entry, tintColor) {
  if (!box || !entry) return false;
  const prev = box.querySelectorAll('img.editor-pool-sprite');
  for (let i = 0; i < prev.length; i++) prev[i].remove();
  const img = mountPoolPreview(entry);
  if (!img) return false;
  // Share bake frame with mount-aim / detect overlays (SizeView world space).
  if (entry.viewBox) box.dataset.previewViewBox = entry.viewBox;
  else delete box.dataset.previewViewBox;
  if (entry.cx != null && isFinite(entry.cx)) box.dataset.previewCx = String(entry.cx);
  else delete box.dataset.previewCx;
  if (entry.cy != null && isFinite(entry.cy)) box.dataset.previewCy = String(entry.cy);
  else delete box.dataset.previewCy;
  if (entry.cellSide != null && entry.cellSide > 0) {
    box.dataset.previewCellSide = String(entry.cellSide);
  } else delete box.dataset.previewCellSide;
  if (entry.frameSide != null && entry.frameSide > 0) {
    box.dataset.previewFrameSide = String(entry.frameSide);
  } else delete box.dataset.previewFrameSide;
  if (entry.footW != null && entry.footW > 0) {
    box.dataset.previewFootW = String(entry.footW);
  } else delete box.dataset.previewFootW;
  if (entry.footH != null && entry.footH > 0) {
    box.dataset.previewFootH = String(entry.footH);
  } else delete box.dataset.previewFootH;
  if (Array.isArray(entry.pivots) && entry.pivots.length) {
    try {
      box.dataset.previewPivots = JSON.stringify(entry.pivots);
    } catch (_) {
      delete box.dataset.previewPivots;
    }
  } else delete box.dataset.previewPivots;
  box.appendChild(img);
  applyArtColorTint(box, tintColor);
  return true;
}

function previewFor(api, key, record, opts) {
  const pack = api.getPack ? api.getPack() : null;
  const isTrail = !!(opts && opts.trail);
  const owner = record && record.id ? key + ':' + record.id : '';
  // Trail hover must not wipe Draft Preview Pool for the Settings current.
  if (!isTrail) {
    if (owner !== previewOwnerKey) {
      clearPreviewPool(pack);
      previewOwnerKey = owner;
      previewGeneration += 1;
    }
  }
  const gen = previewGeneration;
  const ownerAtStart = previewOwnerKey;
  if (!record && key !== 'artGroup') {
    if (!isTrail) {
      clearPreviewPool(pack);
      previewOwnerKey = '';
      previewGeneration += 1;
    }
    return emptyPreviewFrame();
  }
  const baseReady = (opts && opts.onReady) || refreshWhenReady(api);
  const onReady = (entry) => {
    // Drop only when Settings current owner changed (not every re-render).
    if (!isTrail && (gen !== previewGeneration || ownerAtStart !== previewOwnerKey)) {
      return;
    }
    if (baseReady) baseReady(entry);
  };
  if (key === 'artGroup') {
    return artGroupPoolPreview(api, record && record.artId, record, onReady);
  }
  if (key === 'skillId') return skillPreview(api, record, onReady);
  if (key === 'unitId') return unitPreview(api, record, onReady);
  if (key === 'weaponId') {
    if (record && record.pending && record.pendingCategory === 'Melee') {
      return colorPreview(recordSwatch(record));
    }
    return weaponPreview(api, record, onReady);
  }
  if (key === 'itemId') {
    const category =
      record && record.pending
        ? record.pendingCategory || 'Block'
        : itemCategory(record);
    if (category === 'Weapon') {
      const doc = api.getDoc ? api.getDoc() : null;
      const wid =
        (record && typeof record.weaponId === 'string' && record.weaponId) ||
        (record && record.id) ||
        '';
      const weapon = weaponRecordOf(doc, wid) || record;
      return weaponPreview(api, weapon, onReady, record);
    }
    if (category === 'Vehicle') {
      return vehicleCompositePreview(api, record, onReady);
    }
    if (
      category === 'Armor' ||
      category === 'Vest' ||
      category === 'Helmet' ||
      category === 'Shield' ||
      category === 'Shield Energy'
    ) {
      return wearPreview(api, record, onReady);
    }
    if (
      category === 'Block' ||
      category === 'Turret' ||
      category === 'Base' ||
      category === 'Door' ||
      category === 'Generator' ||
      category === 'Factory'
    ) {
      return structurePoolPreview(api, record, onReady);
    }
    // Remaining categories (Material, Consumable, Tool, ...): live-preview
    // the authored icon instead of falling through to a bare color swatch.
    const iconId =
      (record && typeof record.iconId === 'string' && record.iconId.trim()) || '';
    const artId =
      (record && typeof record.artId === 'string' && record.artId.trim()) || '';
    if (iconId) return artGroupPoolPreview(api, iconId, record, onReady);
    if (artId) return artGroupPoolPreview(api, artId, record, onReady);
  }
  return colorPreview(recordSwatch(record));
}

function drawDetectRadiusGizmo(_box, _record) {
  // Detect circle shares the SizeView overlay SVG in drawMountAimOverlay.
}

/** Attach pool sprite or swatch; refresh panel when lazy-bake finishes. */
function attachPoolPreview(api, frame, entry, mountRecord) {
  const tint =
    (mountRecord && mountRecord.color) ||
    (entry && entry.tintColor) ||
    '';
  if (entry) mountEntryIntoPreviewBox(frame.box, entry, tint);
  if (mountRecord && frame && frame.box) {
    const pack = api && api.getPack ? api.getPack() : null;
    requestAnimationFrame(() => {
      drawMountAimOverlay(frame.box, mountRecord, pack);
      drawDetectRadiusGizmo(frame.box, mountRecord);
    });
  }
  return frame.wrap;
}

let panelRefreshScheduled = false;

function refreshWhenReady(api) {
  return (entry) => {
    // Picker open: refresh Trail, and still paint Settings current preview (do not swallow).
    if (trailClaim.source === 'settings' || trailClaim.source === 'tools') {
      refreshTrail(api);
      const root = api.panelRoot ? api.panelRoot() : null;
      const box = root && root.querySelector('.editor-settings .editor-preview-box');
      if (entry && box) {
        const target = sheetLivePreviewTarget(api);
        const tint = (target && target.def && target.def.color) || '';
        mountEntryIntoPreviewBox(box, entry, tint);
        const pack = api.getPack ? api.getPack() : null;
        if (target && target.def) {
          requestAnimationFrame(() => drawMountAimOverlay(box, target.def, pack));
        }
        return;
      }
      // Cache landed but no entry arg — soft remount via panel refresh coalesce.
    }
    if (!api.refreshPanel) return;
    // Always defer + coalesce — sync refresh mid-renderPanel used to append duplicate benches.
    if (panelRefreshScheduled || panelRendering) {
      panelRefreshQueued = true;
      return;
    }
    panelRefreshScheduled = true;
    void Promise.resolve().then(() => {
      panelRefreshScheduled = false;
      if (api.refreshPanel) api.refreshPanel();
    });
  };
}

/** Single art group as pixel (fallback when wear composite has no artId). */
function artGroupPoolPreview(api, artId, record, onReady) {
  const frame = previewFrame();
  const pack = api.getPack ? api.getPack() : null;
  const groupId = artId || (record && record.artId) || '';
  if (!groupId) {
    const swatch = document.createElement('div');
    swatch.className = 'editor-preview-swatch';
    swatch.style.background = cssColor(recordSwatch(record));
    frame.box.appendChild(swatch);
    return frame.wrap;
  }
  const ready = onReady || refreshWhenReady(api);
  const entry = ensureArtGroupPoolEntry(pack, groupId, ready);
  return attachPoolPreview(api, frame, entry, record);
}

/** Vest/Helmet/Shield: Unit + item → pixel. */
function wearPreview(api, record, onReady) {
  const frame = previewFrame();
  const pack = api.getPack ? api.getPack() : null;
  if (!(record && record.artId)) {
    return artGroupPoolPreview(api, '', record, onReady);
  }
  const ready = onReady || refreshWhenReady(api);
  const entry = ensureWearPoolEntry(pack, record, ready);
  return attachPoolPreview(api, frame, entry, record);
}

/** Block / Turret: BlockArt + optional weapon → pixel. */
function structurePoolPreview(api, record, onReady) {
  const frame = previewFrame(previewExpandOpts(api, 'itemId', record));
  frame.box.classList.add('is-structure');
  const pack = api.getPack ? api.getPack() : null;
  const doc = api.getDoc ? api.getDoc() : null;
  const ready = onReady || refreshWhenReady(api);
  const entry = ensureStructurePoolEntry(pack, doc, record, ready);
  if (entry) return attachPoolPreview(api, frame, entry, record);
  // No art yet / still baking: swatch only. Never call structurePreview here —
  // that used to recurse (structurePreview → structurePoolPreview) and freeze Add.
  if (!resolveBlockArtId(record) && !(record && record.weaponId)) {
    const swatch = document.createElement('div');
    swatch.className = 'editor-preview-swatch';
    swatch.style.background = cssColor(recordSwatch(record));
    frame.box.appendChild(swatch);
  }
  requestAnimationFrame(() => drawMountAimOverlay(frame.box, record, pack));
  return frame.wrap;
}

/** Vehicle: hull + unit + weapon → pixel. */
function vehicleCompositePreview(api, record, onReady) {
  const frame = previewFrame(previewExpandOpts(api, 'itemId', record));
  const artId = record && typeof record.artId === 'string' ? record.artId.trim() : '';
  if (!artId) {
    const swatch = document.createElement('div');
    swatch.className = 'editor-preview-swatch';
    swatch.style.background = cssColor(recordSwatch(record));
    frame.box.appendChild(swatch);
    return frame.wrap;
  }
  const pack = api.getPack ? api.getPack() : null;
  const doc = api.getDoc ? api.getDoc() : null;
  const ready = onReady || refreshWhenReady(api);
  const entry = ensureVehiclePoolEntry(pack, record, doc, ready);
  return attachPoolPreview(api, frame, entry, record);
}

function pushStat(lines, label, value) {
  if (value == null || value === '') return;
  lines.push(label + ': ' + value);
}

function previewStatusLines(api, key, record) {
  if (!record) return [];
  const doc = api.getDoc ? api.getDoc() : null;
  const lines = [];

  if (key === 'unitId') {
    if (record.id) pushStat(lines, 'Id', record.id);
    if (Array.isArray(record.hpRange) && record.hpRange.length >= 2) {
      pushStat(lines, 'HP', record.hpRange[0] + ' – ' + record.hpRange[1]);
    } else if (record.maxHp != null) {
      pushStat(lines, 'HP', record.maxHp);
    }
    if (record.speed != null) pushStat(lines, 'Speed', record.speed);
    if (record.armorType) pushStat(lines, 'Armor', record.armorType);
    if (record.senseRadiusPath != null) {
      pushStat(lines, 'Detect', Number(record.senseRadiusPath).toFixed(2) + ' blocks');
    }
    const skills =
      (Array.isArray(record.activeSkills) && record.activeSkills) ||
      (Array.isArray(record.skills) && record.skills) ||
      [];
    if (skills.length) pushStat(lines, 'Skills', skills.join(', '));
    const held = heldLoadout(record);
    if (held.row && held.row.itemId) {
      pushStat(lines, 'Held', held.row.itemId);
      const wid = heldWeaponId(doc, held.row.itemId);
      if (wid) {
        const w = weaponRecordOf(doc, wid);
        if (w && w.baseDamage != null) pushStat(lines, 'Weapon dmg', w.baseDamage);
      }
    } else if (record.defaultWeapon) {
      pushStat(lines, 'Weapon', record.defaultWeapon);
    }
    return lines;
  }

  if (key === 'weaponId') {
    if (record.baseDamage != null) pushStat(lines, 'Damage', record.baseDamage);
    if (record.cooldownSec != null) pushStat(lines, 'Cooldown', record.cooldownSec + 's');
    if (record.damageType) pushStat(lines, 'Dmg type', record.damageType);
    if (record.magCapacity != null) pushStat(lines, 'Mag', record.magCapacity);
    if (record.maxDistancePath != null) {
      pushStat(lines, 'Range (path)', record.maxDistancePath);
    }
    if (record.spreadDeg != null) pushStat(lines, 'Spread', record.spreadDeg + '°');
    return lines;
  }

  if (key === 'skillId') {
    pushStat(lines, 'Type', 'Skill');
    if (record.targetType) pushStat(lines, 'Target', record.targetType);
    if (record.effectType) pushStat(lines, 'Effect', record.effectType);
    if (record.cooldownSec != null) pushStat(lines, 'Cooldown', record.cooldownSec + 's');
    if (record.castRangeBlocks != null) {
      pushStat(lines, 'Cast range', record.castRangeBlocks + ' blocks');
    }
    if (record.power != null) pushStat(lines, 'Power', record.power);
    return lines;
  }

  // itemId — Block / Turret / Base / other
  const cat =
    record.pending ? record.pendingCategory || 'Block' : itemCategory(record);
  if (record.id) pushStat(lines, 'Id', record.id);
  if (record.maxHp != null) pushStat(lines, 'HP', record.maxHp);
  if (record.armorType) pushStat(lines, 'Armor', record.armorType);
  if (cat === 'Turret' || record.isTurret || cat === 'Base' || cat === 'Vehicle') {
    pushStat(lines, 'Type', cat === 'Vehicle' ? 'Vehicle' : cat === 'Base' ? 'Base' : 'Turret');
    const mountWeapons = Array.isArray(record.weaponMounts)
      ? record.weaponMounts.filter((m) => m && m.weaponId).map((m) => m.weaponId)
      : [];
    const wid = record.weaponId || mountWeapons[0];
    if (wid) {
      pushStat(
        lines,
        'Weapon',
        mountWeapons.length > 1 ? mountWeapons.join(', ') : wid
      );
      const w = weaponRecordOf(doc, wid);
      if (w && w.baseDamage != null) pushStat(lines, 'Damage', w.baseDamage);
      if (w && w.cooldownSec != null) pushStat(lines, 'Cooldown', w.cooldownSec + 's');
    }
    if (record.fireSyncMode) pushStat(lines, 'Fire sync', record.fireSyncMode);
    if (record.detectRadius != null) {
      const blocks = Number(record.detectRadius) / 64;
      pushStat(
        lines,
        'Detect',
        record.detectRadius +
          (isFinite(blocks) ? ' (' + Number(blocks.toFixed(2)) + ' blocks)' : '')
      );
    }
    const turnRates = Array.isArray(record.weaponMounts)
      ? record.weaponMounts
          .map((m) => (m && m.turretTurnRate != null ? Number(m.turretTurnRate) : null))
          .filter((n) => n != null && isFinite(n))
      : [];
    if (turnRates.length) {
      pushStat(
        lines,
        'Turn',
        turnRates.map((n) => n.toFixed(1) + ' rad/s').join(', ')
      );
    } else if (record.turnRateRadPerSec != null) {
      pushStat(lines, 'Turn', Number(record.turnRateRadPerSec).toFixed(2) + ' rad/s');
    }
    if (record.artId && api.getPack) {
      const pivots = countTurretPivots(api.getPack(), record.artId);
      if (pivots > 0) {
        pushStat(
          lines,
          'Turret pivots',
          pivots + (pivots > 1 ? ' (multi-mount)' : ' (single)')
        );
      }
    }
    if (record.footprint) {
      const fp = record.footprint;
      pushStat(lines, 'Footprint', (fp.w || 1) + '×' + (fp.h || 1));
    }
  } else if (cat === 'Weapon') {
    const wid = record.weaponId || record.id;
    const w = weaponRecordOf(doc, wid);
    if (w) return previewStatusLines(api, 'weaponId', w);
  } else {
    pushStat(lines, 'Type', cat || 'Item');
    if (record.pierceCost != null) pushStat(lines, 'Pierce cost', record.pierceCost);
    if (record.footprint) {
      const fp = record.footprint;
      pushStat(lines, 'Footprint', (fp.w || 1) + '×' + (fp.h || 1));
    }
  }
  if (!lines.length && record.id) pushStat(lines, 'Id', record.id);
  return lines;
}

function previewStatusBlock(api, key, record) {
  const lines = previewStatusLines(api, key, record);
  if (!lines.length) return null;
  const wrap = document.createElement('div');
  wrap.className = 'editor-preview-stats-wrap';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'editor-preview-stats-toggle';
  const label = document.createElement('span');
  label.textContent = 'Stats';
  const chev = document.createElement('span');
  chev.textContent = '▾';
  toggle.appendChild(label);
  toggle.appendChild(chev);
  toggle.addEventListener('click', () => {
    const collapsed = wrap.classList.toggle('is-collapsed');
    chev.textContent = collapsed ? '▸' : '▾';
  });
  const box = document.createElement('div');
  box.className = 'editor-preview-stats';
  for (let i = 0; i < lines.length; i++) {
    const row = document.createElement('div');
    row.className = 'editor-preview-stat';
    row.textContent = lines[i];
    box.appendChild(row);
  }
  wrap.appendChild(toggle);
  wrap.appendChild(box);
  return wrap;
}

function previewFrame(opts) {
  const wrap = document.createElement('div');
  wrap.className = 'editor-preview';
  let toolbar = null;
  if (opts && (opts.expand || opts.previewHostControl)) {
    toolbar = document.createElement('div');
    toolbar.className = 'editor-preview-toolbar';
    if (opts.expand) {
      const expand = document.createElement('button');
      expand.type = 'button';
      expand.className = 'editor-btn-dark editor-preview-expand ui-bevel';
      expand.textContent = 'Expand';
      expand.title = 'Open this record in Objects mode';
      expand.addEventListener('click', () => {
        if (opts.onExpand) opts.onExpand();
      });
      toolbar.appendChild(expand);
    }
    if (opts.previewHostControl) toolbar.appendChild(opts.previewHostControl);
    wrap.appendChild(toolbar);
  }
  const box = document.createElement('div');
  box.className = 'editor-preview-box';
  wrap.appendChild(box);
  return { wrap: wrap, box: box, toolbar: toolbar };
}

/** Skill Live Preview / Trail — iconId / artId, else clear SK placeholder. */
function skillPreview(api, record, onReady) {
  const frame = previewFrame(previewExpandOpts(api, 'skillId', record));
  frame.box.classList.add('is-skill');
  const pack = api.getPack ? api.getPack() : null;
  const icon =
    (record && typeof record.iconId === 'string' && record.iconId.trim()) ||
    (record && typeof record.artId === 'string' && record.artId.trim()) ||
    '';
  if (icon) {
    const ready = onReady || refreshWhenReady(api);
    const entry = ensureArtGroupPoolEntry(pack, icon, ready);
    if (entry) return attachPoolPreview(api, frame, entry);
    attachPoolPreview(api, frame, null);
  }
  if (!frame.box.childNodes.length) {
    const ph = document.createElement('div');
    ph.className = 'editor-skill-placeholder';
    const glyph = document.createElement('span');
    glyph.className = 'editor-skill-placeholder-glyph';
    glyph.textContent = 'SK';
    const label = document.createElement('span');
    label.className = 'editor-skill-placeholder-label';
    label.textContent = formatCatalogId(
      (record && (record.label || record.id)) || 'Skill'
    );
    ph.appendChild(glyph);
    ph.appendChild(label);
    frame.box.appendChild(ph);
  }
  return frame.wrap;
}

function colorPreview(color) {
  const frame = previewFrame();
  const swatch = document.createElement('div');
  swatch.className = 'editor-preview-swatch';
  swatch.style.background = cssColor(color);
  frame.box.appendChild(swatch);
  return frame.wrap;
}

function fitPreviewArt(root) {

  const svgs = root.querySelectorAll('.editor-preview-box svg');

  for (let i = 0; i < svgs.length; i++) {

    const svg = svgs[i];

    if (svg.getAttribute('data-snap') === 'kept') continue;

    const host = svg.querySelector('g');

    let box = null;

    if (host) {

      try {

        box = host.getBBox();

      } catch (err) {

        box = null;

      }

    }

    const pad = 4;

    if (box && box.width > 0 && box.height > 0) {

      svg.setAttribute(

        'viewBox',

        (box.x - pad) + ' ' + (box.y - pad) + ' ' + (box.width + pad * 2) + ' ' + (box.height + pad * 2)

      );

    } else {

      svg.setAttribute('viewBox', '-120 -120 360 360');

    }

    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

  }

}




function previewCaption(text) {
  const note = document.createElement('p');
  note.className = 'editor-preview-caption';
  note.textContent = text;
  return note;
}

function refreshLivePreviewOnly(api) {
  if (api && typeof api.touch === 'function') api.touch(false);
  syncObjectsLivePreview(api);
}

function weaponPreviewHostControl(record, api) {
  if (!record) return null;
  if (!record.previewHost) record.previewHost = 'unit';
  const wrap = document.createElement('label');
  wrap.className = 'editor-preview-host-wrap';
  const cap = document.createElement('span');
  cap.textContent = 'Host';
  wrap.appendChild(cap);
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'Preview Host');
  [
    { value: 'unit', label: 'Unit' },
    { value: 'empty', label: 'Weapon Only' },
  ].forEach((row) => {
    const opt = document.createElement('option');
    opt.value = row.value;
    opt.textContent = row.label;
    if (row.value === record.previewHost) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  sel.addEventListener('click', (ev) => ev.stopPropagation());
  sel.addEventListener('change', () => {
    record.previewHost = sel.value || 'unit';
    refreshLivePreviewOnly(api);
  });
  wrap.appendChild(sel);
  return wrap;
}

function weaponHoldControl(record, api) {
  if (!record) return null;
  const wrap = document.createElement('label');
  wrap.className = 'editor-preview-hold-wrap';
  const cap = document.createElement('span');
  cap.textContent = 'Hold';
  wrap.appendChild(cap);
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'Hold style');
  const current = shownWeaponHold(record);
  ['hold_Gun', 'hold_Gun_2'].forEach((id) => {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    if (id === current) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  sel.addEventListener('click', (ev) => ev.stopPropagation());
  sel.addEventListener('change', () => {
    record.holdStyle = sel.value || 'hold_Gun';
    refreshLivePreviewOnly(api);
  });
  wrap.appendChild(sel);
  return wrap;
}

/** Units Live Preview — pose toggle (does not rewrite loadout weapon holdStyle). */
function unitHoldControl(record, api) {
  if (!record) return null;
  if (record.previewHoldStyle !== 'hold_Gun' && record.previewHoldStyle !== 'hold_Gun_2') {
    record.previewHoldStyle = 'hold_Gun';
  }
  const wrap = document.createElement('label');
  wrap.className = 'editor-preview-hold-wrap';
  const cap = document.createElement('span');
  cap.textContent = 'Hold';
  wrap.appendChild(cap);
  const sel = document.createElement('select');
  sel.setAttribute('aria-label', 'Unit hold pose');
  ['hold_Gun', 'hold_Gun_2'].forEach((id) => {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = id;
    if (id === record.previewHoldStyle) opt.selected = true;
    sel.appendChild(opt);
  });
  sel.addEventListener('pointerdown', (ev) => ev.stopPropagation());
  sel.addEventListener('click', (ev) => ev.stopPropagation());
  sel.addEventListener('change', () => {
    record.previewHoldStyle = sel.value || 'hold_Gun';
    refreshLivePreviewOnly(api);
  });
  wrap.appendChild(sel);
  return wrap;
}

function weaponPreview(api, record, onReady, expandRecord) {
  const expandSrc = expandRecord || record;
  const baseOpts =
    previewExpandOpts(
      api,
      expandRecord && expandRecord !== record ? 'itemId' : 'weaponId',
      expandSrc
    ) || {};
  const frame = previewFrame(
    Object.assign({}, baseOpts, {
      previewHostControl: weaponPreviewHostControl(record, api),
    })
  );
  frame.box.classList.add('is-weapon-hold');
  const pack = api.getPack ? api.getPack() : null;
  const ready = onReady || refreshWhenReady(api);
  const entry = ensureWeaponHeldPoolEntry(pack, record, ready);
  return attachPoolPreview(api, frame, entry, record);
}

function structurePreview(api, record) {
  // Same pool path as Settings structurePoolPreview — no live SVG fork.
  return structurePoolPreview(api, record);
}

function wearLine(doc, list) {
  const armor = [];
  const shield = [];
  for (let i = 0; i < list.length; i++) {
    const row = list[i];
    if (!row || !row.itemId) continue;
    const item = doc && doc.items ? doc.items[row.itemId] : null;
    if (!item) continue;
    const state = row.active === true ? ' active' : ' inactive';
    const kind = String(item.kind || '');
    const itemKind = String(item.itemKind || '');
    const isArmor =
      kind === 'ARMOR' ||
      kind === 'Helmet' ||
      kind === 'Vest' ||
      itemKind === 'Helmet' ||
      itemKind === 'Vest';
    const isShield =
      kind === 'SHIELD' ||
      kind === 'Shield' ||
      itemKind === 'Shield' ||
      itemKind === 'Shield Energy';
    if (isArmor) armor.push(row.itemId + state);
    if (isShield) shield.push(row.itemId + state);
  }
  const armorText = armor.length ? 'Armor ' + armor.join(', ') : 'Armor inactive';
  const shieldText = shield.length ? 'Shield ' + shield.join(', ') : 'Shield inactive';
  return armorText + '. ' + shieldText + '.';
}

function unitCaption(doc, record) {
  const held = heldLoadout(record);
  const itemId = held.row && held.row.itemId ? held.row.itemId : '(none)';
  return 'Slot ' + (held.index + 1) + ': ' + itemId + ' · ' + wearLine(doc, held.list);
}

/** Build form ctx so Expand / Extended Settings can edit the full unit form. */
function unitSettingsCtx(api, doc) {
  const docNow = () => (api.getDoc ? api.getDoc() : doc);
  return {
    getDoc: docNow,
    getPack: () => (api.getPack ? api.getPack() : null),
    armorTypes: armorTypeNames(docNow()),
    damageTypes: damageTypeNames(docNow()),
    choices: (key, current) => {
      const d = docNow();
      const map = d && d.units;
      const rows = map ? Object.keys(map).map((k) => map[k]) : [];
      const record = rows.find((row) => row && row.id === current) || rows[0] || {};
      return choiceIds(d, key, current, record, 'unitId');
    },
    canWear: (itemId) => {
      const d = docNow();
      const item = d.items && d.items[itemId];
      if (!item) return false;
      const kind = String(item.kind || '');
      const itemKind = String(item.itemKind || '');
      if (kind === 'ARMOR' || kind === 'SHIELD') return true;
      return (
        kind === 'Helmet' ||
        kind === 'Vest' ||
        kind === 'Shield' ||
        kind === 'Shield Energy' ||
        itemKind === 'Helmet' ||
        itemKind === 'Vest' ||
        itemKind === 'Shield' ||
        itemKind === 'Shield Energy'
      );
    },
    stackCap: (itemId) => {
      const d = docNow();
      const item = d.items && d.items[itemId];
      return item && item.kind === 'WEAPON' ? 1 : 0;
    },
    weaponLoadout: (itemId) => {
      if (!itemId) return false;
      const d = docNow();
      const item = d.items && d.items[itemId];
      if (item && item.kind === 'WEAPON') return true;
      return !!(d.weapons && d.weapons[itemId] && (!item || item.kind === 'WEAPON'));
    },
    trailPreview: (kind, templateId) => {
      if (!templateId) return;
      renderCatalogTrailPreview(
        document.getElementById('editor-placed-tray'),
        api,
        kind,
        templateId,
        'settings'
      );
    },
    trailRelease: () => releaseTrailClaim('settings', api),
    mountUnitPreview: (unitRecord, boxEl) => {
      if (!boxEl || !unitRecord) return;
      const pack = api.getPack ? api.getPack() : null;
      const paint = (entry) => {
        if (entry) mountEntryIntoPreviewBox(boxEl, entry);
      };
      const pooled = ensureUnitPoolEntry(pack, docNow(), unitRecord, paint);
      if (pooled) paint(pooled);
    },
    touch: (structural) => {
      api.touch();
      api.paint();
      syncUnitExtendedIfOpen({ remountForm: !!structural });
      if (structural && api.refreshPanel) api.refreshPanel();
    },
  };
}

/** Settings + Trail/placed: same ensureUnitPoolEntry → modelHoldNodes layer stack. */
function unitPreview(api, record, onReady) {
  const doc = api.getDoc ? api.getDoc() : null;
  const frame = previewFrame(previewExpandOpts(api, 'unitId', record));
  const pack = api.getPack ? api.getPack() : null;
  const ready = onReady || refreshWhenReady(api);
  const pooled = ensureUnitPoolEntry(pack, doc, record, ready);
  if (pooled) mountEntryIntoPreviewBox(frame.box, pooled, record && record.color);
  frame.wrap.appendChild(previewCaption(unitCaption(doc, record)));
  return frame.wrap;
}

function xButton(label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'editor-btn-danger';
  button.textContent = '×';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

function nextTeamId(teams) {
  const used = {};
  let max = 0;
  for (let i = 0; i < teams.length; i++) {
    const id = teams[i].id | 0;
    if (id > 0) used[id] = true;
    if (id > max) max = id;
  }
  const next = max + 1;
  if (next >= 1 && next <= TEAM_ROW_CAP && !used[next]) return next;
  for (let id = 1; id <= TEAM_ROW_CAP; id++) {
    if (!used[id]) return id;
  }
  return 0;
}

function resizeTeams(teams, count) {
  const n = Math.max(0, Math.min(TEAM_ROW_CAP, count | 0));
  while (teams.length > n) teams.pop();
  while (teams.length < n) {
    const id = nextTeamId(teams);
    if (!id) break;
    teams.push({ id: id, name: 'Team ' + id, hostileTo: [], allyTo: [] });
  }
}

function nextForceId(forces) {
  let max = 0;
  for (let i = 0; i < forces.length; i++) {
    const id = forces[i] && forces[i].id | 0;
    if (id > max) max = id;
  }
  return max + 1;
}

/** Recompute symmetric allyTo/hostileTo from doc.forces (sim still reads teams only). */
function compileTeamRelationsFromForces(doc) {
  const teams = Array.isArray(doc.teams) ? doc.teams : [];
  const forces = Array.isArray(doc.forces) ? doc.forces : [];
  for (let i = 0; i < teams.length; i++) {
    if (!teams[i]) continue;
    teams[i].allyTo = [];
    teams[i].hostileTo = [];
  }
  const byId = Object.create(null);
  for (let i = 0; i < teams.length; i++) {
    if (teams[i] && teams[i].id) byId[teams[i].id] = teams[i];
  }
  const forceOf = Object.create(null);
  for (let f = 0; f < forces.length; f++) {
    const force = forces[f];
    if (!force || !Array.isArray(force.teamIds)) continue;
    for (let t = 0; t < force.teamIds.length; t++) {
      forceOf[force.teamIds[t]] = force;
    }
  }
  for (let i = 0; i < teams.length; i++) {
    const a = teams[i];
    if (!a) continue;
    for (let j = 0; j < teams.length; j++) {
      const b = teams[j];
      if (!b || a.id === b.id) continue;
      const fa = forceOf[a.id];
      const fb = forceOf[b.id];
      let ally = false;
      if (fa && fb && fa === fb && fa.allied !== false) ally = true;
      if (ally) {
        if (a.allyTo.indexOf(b.id) < 0) a.allyTo.push(b.id);
      } else if (a.hostileTo.indexOf(b.id) < 0) {
        a.hostileTo.push(b.id);
      }
    }
  }
}

/** Reconstruct doc.forces from existing allyTo when missing (old maps). */
function ensureForcesFromTeams(doc) {
  if (Array.isArray(doc.forces) && doc.forces.length) return;
  const teams = Array.isArray(doc.teams) ? doc.teams : [];
  const forces = [];
  const assigned = Object.create(null);
  let fid = 1;
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    if (!t || assigned[t.id]) continue;
    const allies = Array.isArray(t.allyTo) ? t.allyTo.filter((id) => !assigned[id]) : [];
    const memberIds = [t.id].concat(allies);
    for (let m = 0; m < memberIds.length; m++) assigned[memberIds[m]] = true;
    forces.push({
      id: fid++,
      name: memberIds.length > 1 ? 'Force ' + (fid - 1) : 'Force ' + (fid - 1),
      allied: memberIds.length > 1,
      sharedVision: false,
      teamIds: memberIds,
    });
  }
  doc.forces = forces;
  compileTeamRelationsFromForces(doc);
}

function renderPlayerRules(body, api, doc) {
  if (!Array.isArray(doc.teams)) doc.teams = [];
  if (doc.teams.length > TEAM_ROW_CAP) {
    resizeTeams(doc.teams, TEAM_ROW_CAP);
  }
  ensureForcesFromTeams(doc);
  if (!Array.isArray(doc.forces)) doc.forces = [];
  const teams = doc.teams;
  const forces = doc.forces;
  const refresh = () => {
    compileTeamRelationsFromForces(doc);
    api.touch();
    renderPanel(api.panelRoot(), api);
  };

  // —— Players / Teams ——
  const teamHead = document.createElement('div');
  teamHead.className = 'editor-team-head is-full-row';
  const teamTitle = document.createElement('p');
  teamTitle.className = 'editor-note';
  teamTitle.textContent = 'Players / Teams (' + teams.length + '/' + TEAM_ROW_CAP + ')';
  teamHead.appendChild(teamTitle);
  const addTeam = document.createElement('button');
  addTeam.type = 'button';
  addTeam.className = 'editor-list-add';
  addTeam.textContent = '+ Add Team';
  addTeam.disabled = teams.length >= TEAM_ROW_CAP;
  addTeam.addEventListener('click', () => {
    if (teams.length >= TEAM_ROW_CAP) return;
    resizeTeams(teams, teams.length + 1);
    const newest = teams[teams.length - 1];
    if (newest) {
      if (!newest.color) newest.color = '#c8c0b0';
      if (!newest.controller) newest.controller = teams.length === 1 ? 'Player' : 'Bot';
    }
    refresh();
  });
  teamHead.appendChild(addTeam);
  body.appendChild(teamHead);

  // Teams table header: Team | Name | Color | Controller | (ลบ)
  const teamTableHead = document.createElement('div');
  teamTableHead.className = 'editor-line is-head is-compact-head is-full-row';
  teamTableHead.appendChild(columnMark('Team', 'is-short'));
  teamTableHead.appendChild(columnMark('Name', 'is-grow'));
  teamTableHead.appendChild(columnMark('Color', 'is-short'));
  teamTableHead.appendChild(columnMark('Controller', 'is-short'));
  teamTableHead.appendChild(columnMark('', 'is-danger-slot'));
  body.appendChild(teamTableHead);

  for (let i = 0; i < teams.length; i++) {
    const team = teams[i];
    if (!team.name) team.name = 'Team ' + team.id;
    if (!team.color) team.color = '#c8c0b0';
    if (!team.controller) team.controller = i === 0 ? 'Player' : 'Bot';
    if (!Array.isArray(team.allyTo)) team.allyTo = [];
    if (!Array.isArray(team.hostileTo)) team.hostileTo = [];

    const row = document.createElement('div');
    row.className = 'editor-line is-compact-row is-full-row editor-team-row';
    const idLab = document.createElement('span');
    idLab.className = 'is-short editor-team-id';
    idLab.textContent = 'Team ' + team.id;
    row.appendChild(idLab);

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = team.name;
    nameInput.className = 'editor-team-name-input';
    nameInput.setAttribute('aria-label', 'Team ' + team.id + ' name');
    nameInput.addEventListener('change', () => {
      team.name = nameInput.value.trim() || 'Team ' + team.id;
      api.touch();
    });
    row.appendChild(field('', nameInput, 'is-grow'));

    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.className = 'editor-team-color';
    colorInput.value = /^#/.test(team.color) ? team.color : '#c8c0b0';
    colorInput.title = 'Team color';
    colorInput.setAttribute('aria-label', 'Team ' + team.id + ' color');
    colorInput.addEventListener('change', () => {
      team.color = colorInput.value;
      api.touch();
    });
    row.appendChild(field('', colorInput, 'is-short'));

    const ctrl = document.createElement('select');
    ctrl.className = 'editor-team-controller';
    ctrl.setAttribute('aria-label', 'Team ' + team.id + ' controller');
    ['Player', 'Bot', 'Neutral'].forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      if (c === team.controller) opt.selected = true;
      ctrl.appendChild(opt);
    });
    ctrl.addEventListener('change', () => {
      team.controller = ctrl.value || 'Bot';
      api.touch();
    });
    row.appendChild(field('', ctrl, 'is-short'));

    const removeTeam = document.createElement('button');
    removeTeam.type = 'button';
    removeTeam.className = 'editor-btn-danger editor-team-remove';
    removeTeam.textContent = '×';
    removeTeam.addEventListener('click', () => {
      const removedId = team.id;
      teams.splice(i, 1);
      for (let f = 0; f < forces.length; f++) {
        if (!forces[f] || !Array.isArray(forces[f].teamIds)) continue;
        forces[f].teamIds = forces[f].teamIds.filter((id) => id !== removedId);
      }
      refresh();
    });
    row.appendChild(removeTeam);
    body.appendChild(row);
  }

  appendDivider(body);

  // —— Forces ——
  const forceHead = document.createElement('div');
  forceHead.className = 'editor-team-head is-full-row';
  const forceTitle = document.createElement('p');
  forceTitle.className = 'editor-note';
  forceTitle.textContent = 'Forces (' + forces.length + ')';
  forceHead.appendChild(forceTitle);
  const addForce = document.createElement('button');
  addForce.type = 'button';
  addForce.className = 'editor-list-add';
  addForce.textContent = '+ Add Force';
  addForce.addEventListener('click', () => {
    forces.push({
      id: nextForceId(forces),
      name: 'Force ' + (forces.length + 1),
      allied: true,
      sharedVision: false,
      teamIds: [],
    });
    refresh();
  });
  forceHead.appendChild(addForce);
  body.appendChild(forceHead);

  // Forces matrix: rows = forces, columns = teams. A ticked cell means the
  // team belongs to that force — a team lives in at most one force, so
  // ticking it here moves it out of any other force (same rule the old
  // chip+assign card enforced).
  const forceTable = document.createElement('table');
  forceTable.className = 'editor-matrix editor-force-matrix is-full-row';
  const forceHeadRow = document.createElement('tr');
  const forceCorner = document.createElement('th');
  forceCorner.textContent = 'Force \\ Team';
  forceHeadRow.appendChild(forceCorner);
  for (let ti = 0; ti < teams.length; ti++) {
    const t = teams[ti];
    const th = document.createElement('th');
    th.textContent = 'Team ' + t.id + (t.name ? ' · ' + t.name : '');
    th.title = 'Team ' + t.id;
    forceHeadRow.appendChild(th);
  }
  const alliedHead = document.createElement('th');
  alliedHead.textContent = 'Allied';
  forceHeadRow.appendChild(alliedHead);
  forceHeadRow.appendChild(document.createElement('th'));
  forceTable.appendChild(forceHeadRow);

  if (!forces.length) {
    const emptyRow = document.createElement('tr');
    const emptyCell = document.createElement('td');
    emptyCell.colSpan = teams.length + 3;
    emptyCell.textContent = 'No forces yet — use + Add Force.';
    emptyRow.appendChild(emptyCell);
    forceTable.appendChild(emptyRow);
  }

  for (let fi = 0; fi < forces.length; fi++) {
    const force = forces[fi];
    if (!force.teamIds) force.teamIds = [];
    if (force.allied == null) force.allied = true;
    if (force.sharedVision == null) force.sharedVision = false;
    if (!force.name) force.name = 'Force ' + force.id;
    // Shared Vision / Fog of War is not implemented in runtime yet — keep the
    // stored value false and render no dead UI for it (same as the old card).
    force.sharedVision = false;

    const tr = document.createElement('tr');

    const nameCell = document.createElement('td');
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = force.name;
    nameInput.setAttribute('aria-label', force.name + ' name');
    nameInput.addEventListener('change', () => {
      force.name = nameInput.value.trim() || 'Force ' + force.id;
      api.touch();
    });
    nameCell.appendChild(nameInput);
    tr.appendChild(nameCell);

    for (let ti = 0; ti < teams.length; ti++) {
      const team = teams[ti];
      const tid = team.id;
      const td = document.createElement('td');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = force.teamIds.indexOf(tid) >= 0;
      cb.setAttribute(
        'aria-label',
        force.name + ' includes Team ' + tid + (team.name ? ' ' + team.name : '')
      );
      cb.title = 'Team ' + tid + (team.name ? ' · ' + team.name : '');
      cb.addEventListener('change', () => {
        if (cb.checked) {
          for (let f = 0; f < forces.length; f++) {
            if (!forces[f] || !Array.isArray(forces[f].teamIds)) continue;
            forces[f].teamIds = forces[f].teamIds.filter((x) => x !== tid);
          }
          if (force.teamIds.indexOf(tid) < 0) force.teamIds.push(tid);
        } else {
          force.teamIds = force.teamIds.filter((x) => x !== tid);
        }
        refresh();
      });
      td.appendChild(cb);
      tr.appendChild(td);
    }

    const alliedCell = document.createElement('td');
    const alliedCb = document.createElement('input');
    alliedCb.type = 'checkbox';
    alliedCb.checked = force.allied !== false;
    alliedCb.setAttribute('aria-label', force.name + ' allied');
    alliedCb.title = 'Allied force — teams inside are friendly to each other';
    alliedCb.addEventListener('change', () => {
      force.allied = alliedCb.checked;
      refresh();
    });
    alliedCell.appendChild(alliedCb);
    tr.appendChild(alliedCell);

    const removeCell = document.createElement('td');
    const removeForce = document.createElement('button');
    removeForce.type = 'button';
    removeForce.className = 'editor-btn-danger';
    removeForce.textContent = '×';
    removeForce.title = 'Remove force';
    removeForce.setAttribute('aria-label', 'Remove ' + force.name);
    removeForce.addEventListener('click', () => {
      forces.splice(fi, 1);
      refresh();
    });
    removeCell.appendChild(removeForce);
    tr.appendChild(removeCell);

    forceTable.appendChild(tr);
  }
  body.appendChild(forceTable);

  appendDivider(body);
  const natureNote = document.createElement('p');
  natureNote.className = 'editor-note';
  natureNote.textContent =
    'Nature / Team 0 = built-in Neutral map resources (outside removable Team 1..N). Allies/enemies compile into doc.teams for gameplay.';
  body.appendChild(natureNote);
}

/**
 * Day / Night (Rules trail): per-map clock fields preset to pack
 * defaults (day.json), editable. Stored in doc.rules.day.
 */
function renderDayNight(body, api, doc) {
  let packDay = null;
  try {
    packDay = getDayConfig();
  } catch (e) {
    packDay = null;
  }
  const dayHead = document.createElement('div');
  dayHead.className = 'editor-team-head is-full-row';
  const dayTitle = document.createElement('p');
  dayTitle.className = 'editor-note';
  dayTitle.textContent = 'Day / Night';
  dayHead.appendChild(dayTitle);
  body.appendChild(dayHead);

  const dayGrid = document.createElement('div');
  dayGrid.className = 'editor-prop-grid';
  const dayFields = [
    ['dayLengthSec', 'Day length (sec)', 1440, 1, null],
    ['startHour', 'Start hour (0-24)', 6, 0, 24],
    ['dawnHour', 'Dawn hour (0-24)', 6, 0, 24],
    ['duskHour', 'Dusk hour (0-24)', 18, 0, 24],
  ];
  for (const [key, label, fallback, min, max] of dayFields) {
    const stored =
      doc.rules && doc.rules.day && typeof doc.rules.day === 'object'
        ? doc.rules.day[key]
        : undefined;
    const packVal =
      packDay && typeof packDay[key] === 'number' ? packDay[key] : fallback;
    const input = document.createElement('input');
    input.type = 'number';
    input.className = 'editor-number-input';
    input.step = 'any';
    if (min != null) input.min = String(min);
    if (max != null) input.max = String(max);
    input.setAttribute('aria-label', label + ' (per-map override)');
    // Preset to the stored per-map value, or the pack default — always
    // editable, never blank-by-default.
    input.value =
      typeof stored === 'number' && Number.isFinite(stored)
        ? String(stored)
        : String(packVal);
    input.addEventListener('change', () => {
      const raw = input.value.trim();
      const val = raw === '' ? NaN : Number(raw);
      if (!doc.rules || typeof doc.rules !== 'object') doc.rules = {};
      if (!doc.rules.day || typeof doc.rules.day !== 'object') doc.rules.day = {};
      if (Number.isFinite(val)) {
        doc.rules.day[key] = val;
      } else {
        // Cleared/invalid -> fall back to the pack default and show it.
        doc.rules.day[key] = packVal;
        input.value = String(packVal);
      }
      api.touch();
    });
    dayGrid.appendChild(field(label, input, 'is-short'));
  }
  body.appendChild(dayGrid);
  const dayNote = document.createElement('p');
  dayNote.className = 'editor-note';
  dayNote.textContent =
    'Per-map clock — preset to pack defaults (day.json), edit freely. Grimmick light strengthens at night.';
  body.appendChild(dayNote);
}

function renderRules(body, api, doc) {
  if (api.getRulesKey() === 'player') {
    renderPlayerRules(body, api, doc);
    return;
  }
  if (api.getRulesKey() === 'armorType') {
    renderArmorTypeTable(body, api, doc);
    return;
  }
  if (api.getRulesKey() === 'upgrades') {
    renderUpgradesTable(body, api, doc);
    return;
  }
  if (api.getRulesKey() === 'dayNight') {
    renderDayNight(body, api, doc);
    return;
  }
  const rules = doc.rules || (doc.rules = {});
  matchNumbers(body, api, rules);
}

/**
 * Upgrade pulse table (Rules): Name (locked) + Time (editable) only.
 * Rows derive from records ticked `editorUpgrade`, newest tick first;
 * What an item becomes is per-machine (cloned into UPGRADE skill rows),
 * never shown here.
 */
function renderUpgradesTable(body, api, doc) {
  const rules = doc.rules || (doc.rules = {});
  syncRulesUpgrades(
    doc,
    GAME_PACK && GAME_PACK.weaponUpgrades ? GAME_PACK.weaponUpgrades.upgrades : null
  );
  const rows = Array.isArray(rules.upgrades) ? rules.upgrades : [];
  appendSectionTitle(body, 'Upgrades (' + rows.length + ')');
  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent =
    'Rows come from records ticked Upgrade (Weapons / Items), newest first. Only Time is editable here — a machine still needs its own UPGRADE skill row to convert an item.';
  body.appendChild(note);
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = 'Open Matrix Table';
  openBtn.addEventListener('click', () => {
    openUpgradesMatrixModal(api, doc);
  });
  body.appendChild(openBtn);
  if (!rows.length) return;
  const head = document.createElement('div');
  head.className = 'editor-line is-head is-compact-head';
  head.appendChild(columnMark('Name', 'is-grow'));
  head.appendChild(columnMark('Time (sec)', 'is-short'));
  body.appendChild(head);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const line = document.createElement('div');
    line.className = 'editor-line is-compact-row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = row.itemId || '';
    nameInput.disabled = true;
    line.appendChild(field('', nameInput, 'is-grow'));
    const timeInput = numberOf(row.timeSec != null ? row.timeSec : 15, 0, (value) => {
      const t = Number(value);
      row.timeSec = isFinite(t) && t > 0 ? t : 15;
      api.touch();
    });
    timeInput.setAttribute('aria-label', 'Upgrade time ' + (row.itemId || ''));
    line.appendChild(field('', timeInput, 'is-short'));
    body.appendChild(line);
  }
}

/**
 * Same modal shell as the Damage/Armor matrix (#editor-matrix-modal):
 * the upgrade pulse as a real table — Name (row head, locked) · Time
 * (editable). What an item becomes is NOT shown here: each machine's
 * UPGRADE skill clones its own output/time per row and may differ.
 * Newest tick first, like the inline list.
 */
function openUpgradesMatrixModal(api, doc) {
  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  if (!modal || !body) return;
  const rules = doc.rules || (doc.rules = {});
  syncRulesUpgrades(
    doc,
    GAME_PACK && GAME_PACK.weaponUpgrades ? GAME_PACK.weaponUpgrades.upgrades : null
  );
  const rows = Array.isArray(rules.upgrades) ? rules.upgrades : [];

  const title = modal.querySelector('h2');
  if (title) title.textContent = 'Upgrade Time Matrix';
  body.replaceChildren();

  const note = document.createElement('p');
  note.className = 'editor-note';
  note.style.fontSize = '13px';
  note.textContent =
    'Rows: items ticked Upgrade (newest first). Name is locked — only Time is editable. What each item becomes is set per machine in its UPGRADE skill rows.';
  body.appendChild(note);

  const scrollWrap = document.createElement('div');
  scrollWrap.className = 'editor-matrix-scroll';

  const table = document.createElement('table');
  table.className = 'editor-matrix';

  const thead = document.createElement('thead');
  const head = document.createElement('tr');
  const headers = ['Item \\ Time', 'Time (sec)'];
  for (let h = 0; h < headers.length; h++) {
    const th = document.createElement('th');
    th.textContent = headers[h];
    head.appendChild(th);
  }
  thead.appendChild(head);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const tr = document.createElement('tr');

    const th = document.createElement('th');
    th.textContent = row.itemId || '';
    tr.appendChild(th);

    const td = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.value = row.timeSec != null ? String(row.timeSec) : '15';
    input.setAttribute('aria-label', 'Upgrade time ' + (row.itemId || ''));
    input.addEventListener('change', () => {
      const t = Number(input.value);
      row.timeSec = isFinite(t) && t > 0 ? t : 15;
      input.value = String(row.timeSec);
      api.touch();
    });
    td.appendChild(input);
    tr.appendChild(td);

    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  scrollWrap.appendChild(table);
  body.appendChild(scrollWrap);

  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'editor-note';
    empty.textContent = 'No items ticked Upgrade yet.';
    body.appendChild(empty);
  }

  modal.hidden = false;

  const closeBtn = document.getElementById('editor-matrix-close');
  const doneBtn = document.getElementById('editor-matrix-done');
  const closeModal = () => {
    modal.hidden = true;
    renderPanel(api.panelRoot(), api);
  };
  if (closeBtn) closeBtn.onclick = closeModal;
  if (doneBtn) doneBtn.onclick = closeModal;
  modal.onclick = (e) => {
    if (e.target === modal) closeModal();
  };
}

function normalizeTypeId(raw) {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function nextMatrixTypeId(existing, prefix) {
  let n = existing.length + 1;
  let candidate = prefix + '_' + n;
  while (existing.indexOf(candidate) >= 0) {
    n += 1;
    candidate = prefix + '_' + n;
  }
  return candidate;
}

function addArmorType(doc, rawName) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const existing = armorTypeNames(doc);
  const name = normalizeTypeId(rawName) || nextMatrixTypeId(existing, 'Armor');
  if (existing.indexOf(name) >= 0) return false;
  const rowKeys = damageTypeNames(doc);
  for (let i = 0; i < rowKeys.length; i++) {
    const r = rowKeys[i];
    if (!matrix[r] || typeof matrix[r] !== 'object') matrix[r] = {};
    matrix[r][name] = 1;
  }
  return true;
}

function renameArmorType(doc, prevCol, rawNext) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const nextCol = normalizeTypeId(rawNext);
  const existing = armorTypeNames(doc);
  if (!nextCol || nextCol === prevCol || existing.indexOf(nextCol) >= 0) return false;
  const rowKeys = Object.keys(matrix);
  for (let i = 0; i < rowKeys.length; i++) {
    const row = matrix[rowKeys[i]];
    if (!row || typeof row !== 'object') continue;
    const rebuilt = {};
    const cols = Object.keys(row);
    for (let c = 0; c < cols.length; c++) {
      const k = cols[c];
      rebuilt[k === prevCol ? nextCol : k] = row[k];
    }
    if (!Object.prototype.hasOwnProperty.call(rebuilt, nextCol)) rebuilt[nextCol] = 1;
    matrix[rowKeys[i]] = rebuilt;
  }
  const sheets = [doc.units, doc.items];
  for (let s = 0; s < sheets.length; s++) {
    const rows = mapRecords(sheets[s]);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].armorType === prevCol) rows[i].armorType = nextCol;
      if (rows[i].resistPercent && typeof rows[i].resistPercent === 'object' && Object.prototype.hasOwnProperty.call(rows[i].resistPercent, prevCol)) {
        rows[i].resistPercent[nextCol] = rows[i].resistPercent[prevCol];
        delete rows[i].resistPercent[prevCol];
      }
    }
  }
  return true;
}

function removeArmorType(doc, col) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const cols = armorTypeNames(doc);
  if (cols.length <= 1) return false;
  const remaining = cols.filter((c) => c !== col);
  const fallback = remaining.indexOf('Default') >= 0 ? 'Default' : remaining[0];
  const rowKeys = Object.keys(matrix);
  for (let i = 0; i < rowKeys.length; i++) {
    if (matrix[rowKeys[i]] && typeof matrix[rowKeys[i]] === 'object') {
      delete matrix[rowKeys[i]][col];
    }
  }
  const sheets = [doc.units, doc.items];
  for (let s = 0; s < sheets.length; s++) {
    const rows = mapRecords(sheets[s]);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].armorType === col) rows[i].armorType = fallback;
      if (rows[i].resistPercent && typeof rows[i].resistPercent === 'object') {
        delete rows[i].resistPercent[col];
      }
    }
  }
  return true;
}

function addDamageType(doc, rawName) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const existing = damageTypeNames(doc);
  const name = normalizeTypeId(rawName) || nextMatrixTypeId(existing, 'Dmg');
  if (existing.indexOf(name) >= 0) return false;
  const cols = armorTypeNames(doc);
  const row = {};
  for (let c = 0; c < cols.length; c++) row[cols[c]] = 1;
  matrix[name] = row;
  return true;
}

function renameDamageType(doc, prevRow, rawNext) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const nextRow = normalizeTypeId(rawNext);
  const existing = damageTypeNames(doc);
  if (!nextRow || nextRow === prevRow || existing.indexOf(nextRow) >= 0) return false;
  const rebuilt = {};
  const rowKeys = Object.keys(matrix);
  for (let i = 0; i < rowKeys.length; i++) {
    const k = rowKeys[i];
    rebuilt[k === prevRow ? nextRow : k] = matrix[k];
  }
  doc.damageMatrix.matrix = rebuilt;
  const weapons = mapRecords(doc.weapons);
  for (let i = 0; i < weapons.length; i++) {
    if (weapons[i].damageType === prevRow) weapons[i].damageType = nextRow;
  }
  return true;
}

function removeDamageType(doc, rowName) {
  const matrix = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!matrix) return false;
  const rows = damageTypeNames(doc);
  if (rows.length <= 1) return false;
  const remaining = rows.filter((r) => r !== rowName);
  const fallback = remaining.indexOf('Default') >= 0 ? 'Default' : remaining[0];
  delete matrix[rowName];
  const weapons = mapRecords(doc.weapons);
  for (let i = 0; i < weapons.length; i++) {
    if (weapons[i].damageType === rowName) weapons[i].damageType = fallback;
  }
  return true;
}

function renderMatrixTypeEditor(body, api, doc, title, names, placeholder, handlers) {
  appendSectionTitle(body, title + ' (' + names.length + ')');
  const list = document.createElement('div');
  list.className = 'editor-type-list';
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const line = document.createElement('div');
    line.className = 'editor-line is-compact-row';
    const input = document.createElement('input');
    input.value = name;
    input.setAttribute('aria-label', title + ' ' + name);
    input.addEventListener('change', () => {
      if (handlers.rename(name, input.value)) {
        api.touch();
        renderPanel(api.panelRoot(), api);
      } else {
        input.value = name;
      }
    });
    line.appendChild(field('', input, 'is-grow'));
    const del = xButton('Remove ' + name, () => {
      if (handlers.remove(name)) {
        api.touch();
        renderPanel(api.panelRoot(), api);
      }
    });
    del.disabled = names.length <= 1;
    line.appendChild(del);
    list.appendChild(line);
  }
  body.appendChild(list);

  const addLine = document.createElement('div');
  addLine.className = 'editor-line is-compact-row';
  const addInput = document.createElement('input');
  addInput.placeholder = placeholder;
  addInput.setAttribute('aria-label', placeholder);
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'editor-type-add-btn';
  addBtn.textContent = '+ Add';
  const submitAdd = () => {
    if (handlers.add(addInput.value)) {
      api.touch();
      renderPanel(api.panelRoot(), api);
    }
  };
  addBtn.addEventListener('click', submitAdd);
  addInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitAdd();
    }
  });
  addLine.appendChild(field('', addInput, 'is-grow'));
  addLine.appendChild(addBtn);
  body.appendChild(addLine);
}

function renderArmorTypeTable(body, api, doc) {
  const stored = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!stored) return;
  const rows = damageTypeNames(doc);
  const cols = armorTypeNames(doc);

  const card = document.createElement('div');
  card.className = 'editor-fields';

  const note = document.createElement('p');
  note.className = 'editor-note';
  note.textContent = `Matrix: ${rows.length} Damage × ${cols.length} Armor`;
  card.appendChild(note);

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.textContent = 'Open Matrix Table';
  openBtn.addEventListener('click', () => {
    openDamageMatrixModal(api, doc);
  });
  card.appendChild(openBtn);
  body.appendChild(card);

  appendDivider(body);

  const typeCols = document.createElement('div');
  typeCols.className = 'editor-matrix-type-cols is-full-row';
  const armorCol = document.createElement('div');
  armorCol.className = 'editor-matrix-type-col';
  const damageCol = document.createElement('div');
  damageCol.className = 'editor-matrix-type-col';
  renderMatrixTypeEditor(armorCol, api, doc, 'Armor Types', cols, 'New armor (e.g. HEAVY)', {
    add: (val) => addArmorType(doc, val),
    rename: (prev, next) => renameArmorType(doc, prev, next),
    remove: (name) => removeArmorType(doc, name),
  });
  renderMatrixTypeEditor(damageCol, api, doc, 'Damage Types', rows, 'New damage (e.g. FIRE)', {
    add: (val) => addDamageType(doc, val),
    rename: (prev, next) => renameDamageType(doc, prev, next),
    remove: (name) => removeDamageType(doc, name),
  });
  typeCols.appendChild(armorCol);
  typeCols.appendChild(damageCol);
  body.appendChild(typeCols);
}

function openDamageMatrixModal(api, doc) {
  const modal = document.getElementById('editor-matrix-modal');
  const body = document.getElementById('editor-matrix-body');
  const title = modal && modal.querySelector('h2');
  if (!modal || !body) return;

  const stored = doc.damageMatrix && doc.damageMatrix.matrix;
  if (!stored) return;
  const rows = damageTypeNames(doc);
  const cols = armorTypeNames(doc);

  if (title) title.textContent = 'Damage & Armor Multiplier Matrix';
  body.replaceChildren();

  const note = document.createElement('p');
  note.className = 'editor-note';
  note.style.fontSize = '13px';
  note.textContent = 'Rows: Damage (Attacker) · Columns: Armor (Defender).';
  body.appendChild(note);

  const scrollWrap = document.createElement('div');
  scrollWrap.className = 'editor-matrix-scroll';

  const table = document.createElement('table');
  table.className = 'editor-matrix';

  const thead = document.createElement('thead');
  const group = document.createElement('tr');
  const blank = document.createElement('th');
  blank.textContent = '';
  group.appendChild(blank);
  const span = document.createElement('th');
  span.colSpan = cols.length || 1;
  span.textContent = 'Armor (Defender)';
  group.appendChild(span);
  thead.appendChild(group);

  const head = document.createElement('tr');
  const corner = document.createElement('th');
  corner.textContent = 'Damage \\ Armor';
  head.appendChild(corner);
  for (let c = 0; c < cols.length; c++) {
    const th = document.createElement('th');
    th.textContent = toReadableLabel ? toReadableLabel(cols[c]) : cols[c];
    head.appendChild(th);
  }
  thead.appendChild(head);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (let r = 0; r < rows.length; r++) {
    const tr = document.createElement('tr');
    const rowName = rows[r];
    const th = document.createElement('th');
    th.textContent = toReadableLabel ? toReadableLabel(rowName) : rowName;
    tr.appendChild(th);
    const row = stored[rowName] && typeof stored[rowName] === 'object' ? stored[rowName] : {};
    for (let c = 0; c < cols.length; c++) {
      const colName = cols[c];
      const td = document.createElement('td');
      const input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.value = row[colName] == null ? '0' : String(row[colName]);
      input.setAttribute('aria-label', rowName + ' ' + colName);
      input.addEventListener('change', () => {
        if (!doc.damageMatrix.matrix[rowName] || typeof doc.damageMatrix.matrix[rowName] !== 'object') {
          doc.damageMatrix.matrix[rowName] = {};
        }
        const next = Number(input.value);
        doc.damageMatrix.matrix[rowName][colName] = isFinite(next) ? next : 0;
        input.value = String(doc.damageMatrix.matrix[rowName][colName]);
        api.touch();
      });
      td.appendChild(input);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  scrollWrap.appendChild(table);
  body.appendChild(scrollWrap);

  modal.hidden = false;

  const closeBtn = document.getElementById('editor-matrix-close');
  const doneBtn = document.getElementById('editor-matrix-done');
  const closeModal = () => {
    modal.hidden = true;
  };

  if (closeBtn) closeBtn.onclick = closeModal;
  if (doneBtn) doneBtn.onclick = closeModal;
  modal.onclick = (e) => {
    if (e.target === modal) closeModal();
  };
}

function matchNumbers(body, api, rules) {
  // Rule = win/lose + optional secondary toggles. Spawn owns wave timing/units.
  // Architecture (groups, dodge) and FlatLand spawn formula stay in pack — not here.
  const grid = document.createElement('div');
  grid.className = 'editor-prop-grid';

  grid.appendChild(
    field(
      'Base destroyed',
      selectOf(
        [
          { value: '1', label: 'Lose immediately' },
          { value: '2', label: 'Lose only with the player down' },
        ],
        rules.loseMode === 1 ? 1 : 2,
        (value) => {
          rules.loseMode = value | 0;
          api.touch();
        }
      ),
      'is-short'
    )
  );

  const last = document.createElement('input');
  last.type = 'checkbox';
  last.checked = rules.lastStand === true;
  last.addEventListener('change', () => {
    rules.lastStand = last.checked;
    api.touch();
  });
  grid.appendChild(field('Last stand', last, 'is-check'));

  const winByWaves =
    rules.winByWaves === true ||
    (rules.winByWaves == null && (rules.targetWaveToWin | 0) > 0);
  const winToggle = document.createElement('input');
  winToggle.type = 'checkbox';
  winToggle.checked = winByWaves;
  winToggle.addEventListener('change', () => {
    rules.winByWaves = winToggle.checked;
    if (winToggle.checked && !(rules.targetWaveToWin > 0)) {
      rules.targetWaveToWin = 5;
    }
    api.touch();
    renderPanel(api.panelRoot(), api);
  });
  grid.appendChild(field('Win by waves', winToggle, 'is-check'));

  if (winToggle.checked) {
    grid.appendChild(
      field(
        'Waves to win',
        numberOf(rules.targetWaveToWin > 0 ? rules.targetWaveToWin : 5, 1, (value) => {
          rules.targetWaveToWin = Math.max(1, Number(value) || 1);
          rules.winByWaves = true;
          api.touch();
        }),
        'is-short'
      )
    );
    grid.appendChild(
      field(
        'Win when',
        selectOf(
          [
            { value: 'CLEAR', label: 'Reach wave + clear enemies' },
            { value: 'REACH', label: 'Reach wave (enemies may remain)' },
          ],
          String(rules.waveWinMode || 'CLEAR').toUpperCase() === 'REACH'
            ? 'REACH'
            : 'CLEAR',
          (value) => {
            rules.waveWinMode = value;
            api.touch();
          }
        ),
        'is-short'
      )
    );
  }

  grid.appendChild(
    field(
      'Wave advance',
      selectOf(
        [
          { value: 'CONTINUOUS', label: 'Countdown always (parallel)' },
          { value: 'WAIT_CLEAR', label: 'Wait until wave cleared' },
        ],
        String(rules.waveAdvanceMode || 'CONTINUOUS').toUpperCase() ===
          'WAIT_CLEAR'
          ? 'WAIT_CLEAR'
          : 'CONTINUOUS',
        (value) => {
          rules.waveAdvanceMode = value;
          api.touch();
        }
      ),
      'is-short'
    )
  );

  const botInf = document.createElement('input');
  botInf.type = 'checkbox';
  botInf.checked = rules.botInfiniteAmmo === true;
  botInf.addEventListener('change', () => {
    rules.botInfiniteAmmo = botInf.checked;
    api.touch();
  });
  grid.appendChild(field('Bot inf ammo', botInf, 'is-check'));

  grid.appendChild(
    field(
      'Train unit limit',
      numberOf(rules.trainUnitLimit != null ? rules.trainUnitLimit : 150, 0, (value) => {
        rules.trainUnitLimit = Math.max(0, Math.floor(Number(value) || 0));
        api.touch();
      }),
      'is-short'
    )
  );
  body.appendChild(grid);
}
