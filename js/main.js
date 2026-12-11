/**
 * Entry — the loading screen is pure static DOM in index.html (no fetched
 * SVG artwork). Heavy graph loads via dynamic import().
 */
import { getSkipGate, isSkipLoadEnabled } from './session/skipLoad.js';
import { mountDevToolbar } from './dev/devToolbar.js';

const CACHE_BUST = '20261023k';

let bootProgress = 0;
let bootLabel = '';

function setBootUi(pct, _label) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  bootProgress = p;
  bootLabel = String(_label || '').replace(/^\s*\d+%\s*[—-]\s*/, '');
  const fill = document.getElementById('loading-main-fill');
  if (fill) {
    fill.style.width = `${p}%`;
  }
  const statusEl = document.getElementById('loadingStatus');
  if (statusEl) {
    statusEl.textContent = `Loading ${p}%`;
  }
  const tipEl = document.getElementById('tipText');
  if (tipEl && bootLabel) {
    tipEl.textContent = bootLabel;
  }
  // Keep legacy stubs in sync for fail path
  const legacy = document.getElementById('progress-fill');
  if (legacy) legacy.style.width = `${p}%`;
  const text = document.getElementById('progress-label');
  if (text && _label) text.textContent = _label;
}

function showMainLoading() {
  const main = document.getElementById('loading-main');
  const gp = document.getElementById('loading-gameplay');
  const fail = document.getElementById('loading-boot-panel');
  if (main) main.hidden = false;
  if (gp) gp.hidden = true;
  if (fail) fail.hidden = true;
}

function failBootUi(err) {
  window.__theDdosPhase = 'failed';
  showMainLoading();
  const msg = err && err.message ? err.message : String(err);
  const status = document.getElementById('loading-main-status');
  if (status) {
    status.hidden = false;
    status.textContent = `${msg} — reload the page`;
  }
  console.error('[TheDDOS] boot failed', err);
}

function collectDom() {
  return {
    screens: {
      menu: document.getElementById('screen-menu'),
      loading: document.getElementById('screen-loading'),
      playing: document.getElementById('screen-playing'),
    },
    progressFill: document.getElementById('progress-fill'),
    progressLabel: document.getElementById('progress-label'),
    loadingTitle: document.getElementById('loading-title'),
    loadingBootPanel: document.getElementById('loading-boot-panel'),
    loadingMain: document.getElementById('loading-main'),
    loadingGameplay: document.getElementById('loading-gameplay'),
    loadingMainFill: document.getElementById('loading-main-fill'),
    loadingGpFill: document.getElementById('loading-gp-fill'),
    loadingGpMap: document.getElementById('loading-gp-map'),
    loadingGpMode: document.getElementById('loading-gp-mode'),
    loadingGpPlayers: document.getElementById('loading-gp-players'),
    loadingGpEnemies: document.getElementById('loading-gp-enemies'),
    loadingGpReady: document.getElementById('loading-gp-ready'),
    canvas: document.getElementById('game-canvas'),
    playerUiMount: document.getElementById('player-ui-mount'),
    mainMenuMount: document.getElementById('main-menu-mount'),
    menuNameInput: document.getElementById('menu-name-input'),
    menuRoomInput: document.getElementById('menu-room-input'),
    menuJoinInput: document.getElementById('menu-join-input'),
    btnStart: document.getElementById('btn-start'),
    btnRestore: document.getElementById('btn-restore'),
    btnClearSnap: document.getElementById('btn-clear-snap'),
    snapStatus: document.getElementById('snap-status'),
    saveDropZone: document.getElementById('save-drop-zone'),
    saveFileInput: document.getElementById('save-file-input'),
    saveFileStatus: document.getElementById('save-file-status'),
    btnForceWin: document.getElementById('btn-force-win'),
    btnForceLose: document.getElementById('btn-force-lose'),
    btnFreeCraft: document.getElementById('btn-free-craft'),
    btnManualSave: document.getElementById('btn-manual-save'),
    btnCheat: document.getElementById('btn-cheat'),
    cheatPanel: document.getElementById('panel-cheat'),
    cheatClose: document.getElementById('cheat-close'),
    cheatZoomRange: document.getElementById('cheat-zoom-range'),
    cheatZoomIn: document.getElementById('cheat-zoom-in'),
    cheatZoomOut: document.getElementById('cheat-zoom-out'),
    cheatZoomValue: document.getElementById('cheat-zoom-value'),
    btnJoin: document.getElementById('btn-join'),
    selMode: document.getElementById('sel-mode'),
    roomCodeEl: document.getElementById('room-code'),
    joinStubEl: document.getElementById('join-stub'),
  };
}

window.__theDdosPhase = 'main-ready';
showMainLoading();
// Arm F2 / triple-click-logo skip before the heavy import; boot.js consumes it.
const skipGate = getSkipGate();
// Visible Skip / Dev Bypass button on the loading screen (static markup).
const skipBtn = document.getElementById('btn-skip-loading');
if (skipBtn) skipBtn.addEventListener('click', () => skipGate.trigger());
skipGate.promise.then(() => setBootUi(100, '100% — Ready (skip loading)'));
const skipLoad = isSkipLoadEnabled() || skipGate.isSkipped;
if (skipLoad) {
  setBootUi(100, '100% — Ready (skip loading)');
}
// Non-skip path: the static DOM loading view in index.html is the UI —
// no external SVG artwork is fetched or mounted over it.
if (!skipLoad) setBootUi(2, '2% — Importing app modules…');

// Fixed 1280x720 stage (desktop-window shell): #app is exactly 1280x720 in CSS,
// absolutely positioned at left/top 50%. This translates it back by half its
// SCALED size and scales it to fit the window, DOWN only when smaller; NEVER
// scale up — UI px never grow. (transform-origin: 0 0 in CSS.)
function fitStage() {
  const app = document.getElementById('app');
  if (!app) return;
  const s = Math.min(1, window.innerWidth / 1280, window.innerHeight / 720);
  app.style.transform = `translate(${-640 * s}px, ${-360 * s}px) scale(${s})`;
}
window.addEventListener('resize', fitStage);
fitStage();

(async function startTheDdos() {
  try {
    window.__theDdosPhase = 'import-app';
    if (!skipGate.isSkipped) setBootUi(4, '4% — Loading app.js (+ sim/config)…');

    const mod = await import('./app.js');
    if (!mod || typeof mod.createApp !== 'function') {
      throw new Error('app.js loaded but createApp missing');
    }

    window.__theDdosPhase = 'create-app';
    if (!skipGate.isSkipped) setBootUi(12, '12% — Creating Local Host…');
    const app = mod.createApp(collectDom());

    window.__theDdos = app;
    window.__wantToPlay = app;
    // Dev Screen Switcher (local/editor only) — mount now so the Loading
    // preview works even while boot is still running.
    mountDevToolbar(() => app);
    window.__theDdosPhase = 'boot';

    if (!skipGate.isSkipped) setBootUi(18, '18% — Boot preload…');
    const ok = await app.boot();
    if (!ok) {
      window.__theDdosPhase = 'failed';
      return;
    }
    window.__theDdosPhase = 'ready';
  } catch (err) {
    failBootUi(err);
  }
})();
