/**
 * App composer. Screen, drag, save, cheat, and the paint loop live in js/app/*.
 * This file builds the hub and wires intents. Match rules stay in sim.
 */
import {
  AppState,
  FEATURE_SNAPSHOT,
  GameMode,
  PATH_SIZE,
} from './config.js';
import { createCamera } from './view/camera.js';
import {
  attachOnlineRoom,
  createHostSession,
  detachOnlineRoom,
  hostKickPlayer,
  hostQueueRemoteActions,
  hostSetLocalName,
  hostSyncServerRoster,
  tryJoinRoom,
} from './session/host.js';
import { createMatchEnd } from './app/matchEnd.js';
import { createPlaySession } from './app/playSession.js';
import { createHotbarDrag } from './app/hotbarDrag.js';
import { createSaveFlow } from './app/saveFlow.js';
import { createCheatView } from './app/cheatView.js';
import { createScreen } from './app/screen.js';
import { createPlayLoop } from './app/playLoop.js';
import { createInput } from './player/input.js';
import { runBootPreload } from './session/boot.js';
import { assertMatchPlayReady, runLoading } from './session/loading.js';
import { createLoadingUi } from './session/loadingUi.js';
import { hasPendingEditorTestPlay } from './session/editorTestPlay.js';
import { resolvePlayMap } from './session/resolvePlayMap.js';
import { createMainMenuUi } from './mainMenuUi.js';
import { createPlayerUiGamePlay } from './playerUiGamePlay.js';
import { injectMenuSkinPreviews, isUnitVisualReady } from './view/unitVisual.js';
import {
  clearLocalSnapshot,
  hasLocalSnapshot,
  loadLocalSnapshotRaw,
  sanitizeLocalSnapshot,
} from './session/memento.js';
import { createPanels } from './ui/panels.js';
import {
  blockHasGenSkill,
  blockHasUpgradeSkill,
  getGenReceiveState,
  initMatchGameplay,
  restoreMatchFromSnapshot,
} from './sim.js';
import {
  parseRouteFromUrl,
  initRouteListener,
  syncUrlRoute,
} from './app/router.js';

export function createApp(dom) {
  const initialRoute = parseRouteFromUrl();
  const state = {
    appState: AppState.BOOT,
    match: null,
    result: null,
    camera: createCamera(),
    rafId: 0,
    lastTs: 0,
    loadingLocked: false,
    /** false until runBootPreload finishes — Start/Restore gated. */
    bootReady: false,
    boot: null,
    input: null,
    host: createHostSession({
      gameMode: GameMode.FLAT_SURVIVAL,
      roomCode: initialRoute.roomCode || undefined,
    }),
    panels: null,
    /** Elapsed since last throttled autosave while PLAYING. */
    autosaveAcc: 0,
    /** Hub click → SELECT_HOTBAR applied next tick (Unified Input). */
    pendingHotbarSelect: -1,
    /** Fist (Q / button) → CAST_SKILL FIST next tick. */
    pendingFistCast: false,
    /** SELF_HEAL (C / Skill_Show_2) → CAST_SKILL next tick. */
    pendingHealCast: false,
    /** E / btn_interactive → INTERACT applied next tick. */
    pendingInteract: false,
    pendingTake: null,
    /** Hold-F unequip backpack accumulator (sec). */
    fHoldAcc: 0,
    /** Live server room info (null = local/Alone). */
    onlineRoom: null,
    roomSocketStatus: 'idle',
    lastRemoteSnapshot: null,
    lastRemoteSnapshotAt: 0,
  };

  const {
    screens,
    progressFill,
    progressLabel,
    loadingTitle,
    loadingBootPanel,
    loadingMain,
    loadingGameplay,
    loadingMainFill,
    loadingGpFill,
    loadingGpMap,
    loadingGpMode,
    loadingGpPlayers,
    loadingGpEnemies,
    loadingGpReady,
    canvas,
    btnStart,
    btnRestore,
    btnClearSnap,
    snapStatus,
    saveDropZone,
    saveFileInput,
    saveFileStatus,
    btnForceWin,
    btnForceLose,
    btnFreeCraft,
    btnManualSave,
    btnCheat,
    cheatPanel,
    cheatClose,
    cheatZoomRange,
    cheatZoomIn,
    cheatZoomOut,
    cheatZoomValue,
    btnJoin,
    selMode,
    roomCodeEl,
    joinStubEl,
    mainMenuMount,
    menuNameInput,
    menuRoomInput,
    menuJoinInput,
    playerUiMount,
  } = dom;

  if (!canvas) {
    throw new Error('Missing #game-canvas — open via play-local.bat (HTTP), not file://');
  }
  if (!screens || !screens.menu || !screens.loading || !screens.playing) {
    throw new Error('Missing screen elements — hard refresh (Ctrl+Shift+R)');
  }
  if (!progressFill || !progressLabel) {
    throw new Error('Missing loading progress elements');
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  state.input = createInput(canvas, {
    isActive: () => state.appState === AppState.PLAYING,
    onChatPointerDismiss: () => {
      const playerUi = hub.playerUi;
      if (playerUi && playerUi.isChatOpen && playerUi.isChatOpen()) {
        playerUi.closeChat();
      }
    },
  });

  /** @type {ReturnType<typeof createMainMenuUi>|null} */
  let mainMenuUi = null;
  /** @type {ReturnType<typeof createPlayerUiGamePlay>|null} */
  let playerUi = null;
  let loadingUi = null;

  const hub = {
    state,
    canvas,
    ctx,
    dom,
    get playerUi() {
      return playerUi;
    },
    get mainMenuUi() {
      return mainMenuUi;
    },
    get loadingUi() {
      return loadingUi;
    },
    queueFactoryTake(slotIndex, role) {
      const match = state.match;
      const blockId =
        playerUi && playerUi.getUpgradeBlockId ? playerUi.getUpgradeBlockId() : null;
      if (!match || blockId == null) return;
      const slot = slotIndex == null ? match.activeHotbar || 0 : slotIndex;
      state.pendingTake = {
        kind: 'factory',
        blockId,
        slotIndex: slot,
        role: role || 'take',
      };
    },
  };

  loadingUi = createLoadingUi({
    mainEl: loadingMain,
    gameplayEl: loadingGameplay,
    mainFill: loadingMainFill,
    gpFill: loadingGpFill,
    gpMap: loadingGpMap,
    gpMode: loadingGpMode,
    gpPlayers: loadingGpPlayers,
    gpEnemies: loadingGpEnemies,
    gpReady: loadingGpReady,
    mainStatus: document.getElementById('loading-main-status'),
    gpStatus: document.getElementById('loading-gp-status'),
  });

  const hotbar = createHotbarDrag(hub);
  const saveFlow = createSaveFlow(hub);
  const cheat = createCheatView(hub);
  const playLoop = createPlayLoop(hub);
  const screen = createScreen(hub);
  Object.assign(hub, hotbar, saveFlow, cheat, playLoop, screen);
  initRouteListener(hub);
  syncUrlRoute(hub);

  function dispatchUi(intent, payload) {
    switch (intent) {
      case 'craftToggle':
        if (state.panels) state.panels.toggleCraft();
        break;
      case 'craftClose':
        if (state.panels) state.panels.close();
        break;
      case 'craftConfirm':
        if (state.panels) state.panels.confirmSelectedCraft();
        break;
      case 'craftCatalog':
        if (state.panels) state.panels.setCraftCategory(payload);
        break;
      case 'craftSlot':
        if (state.panels) state.panels.selectCraftSlot(payload | 0);
        break;
      case 'interact':
        if (state.panels && state.panels.isReceiveOpen()) state.panels.close();
        else state.pendingInteract = true;
        break;
      case 'castFist':
        state.pendingFistCast = true;
        break;
      case 'castHeal':
        state.pendingHealCast = true;
        break;
      case 'settingOpen':
        if (state.panels && state.panels.isOpen()) state.panels.close();
        hub.closeCheat();
        if (playerUi) playerUi.setSettingOpen(true);
        if (state.input) state.input.setUiBlocked(true);
        break;
      case 'settingClose':
        if (playerUi) playerUi.setSettingOpen(false);
        if (state.input) state.input.setUiBlocked(false);
        break;
      case 'leaveGame':
        if (playerUi) {
          playerUi.setSettingOpen(false);
          playerUi.setEndOpen(false);
        }
        if (state.input) {
          state.input.setUiBlocked(false);
          if (state.input.setChatMode) state.input.setChatMode(false);
        }
        hub.enterMenu();
        break;
      case 'audioToggle':
        break;
      case 'genTake':
        handleSvgGenTake(payload);
        break;
      case 'factoryTake':
        hub.queueFactoryTake();
        break;
      case 'genClose':
        if (state.panels) state.panels.close();
        break;
      case 'chatToggle':
        if (playerUi && playerUi.toggleChat) playerUi.toggleChat();
        break;
      default:
        break;
    }
  }
  hub.dispatchUi = dispatchUi;

  if (mainMenuMount) {
    mainMenuUi = createMainMenuUi({
      mount: mainMenuMount,
      nameInput: menuNameInput || undefined,
      roomInput: menuRoomInput || undefined,
      joinInput: menuJoinInput || undefined,
      saveFileInput: saveFileInput || undefined,
      getPlayers: () => (state.host && state.host.players) || [],
      isHost: () => !!(state.host && state.host.isHost),
      onNameChange: (name) => {
        hostSetLocalName(state.host, name);
        if (mainMenuUi) mainMenuUi.syncRoster();
      },
      onKick: (slot) => {
        const res = hostKickPlayer(state.host, slot);
        if (joinStubEl) joinStubEl.textContent = res.message;
        if (mainMenuUi) mainMenuUi.syncRoster();
        hub.refreshLobbyUi();
      },
      onPlay: () => {
        if (!state.bootReady || state.loadingLocked) return;
        if (mainMenuUi) {
          state.host.gameMode = mainMenuUi.gameModeFromPick();
          if (selMode) selMode.value = state.host.gameMode;
          hostSetLocalName(state.host, mainMenuUi.getPlayerName());
        }
        const pick = mainMenuUi ? mainMenuUi.getWorldPick() : 'flat';
        if (pick === 'loadFile' && FEATURE_SNAPSHOT) {
          if (hasLocalSnapshot()) {
            startMatch({ restore: true });
            return;
          }
          if (saveFileInput) {
            saveFileInput.click();
            return;
          }
        }
        startMatch({ restore: false });
      },
      onJoinStub: () => {
        const typed =
          (mainMenuUi && mainMenuUi.getJoinText()) ||
          (menuJoinInput && menuJoinInput.value) ||
          '';
        const name = mainMenuUi ? mainMenuUi.getPlayerName() : 'Guest';
        const res = tryJoinRoom(state.host, typed, name);
        if (joinStubEl) {
          joinStubEl.dataset.locked = '1';
          joinStubEl.textContent = res.message;
        }
        if (mainMenuUi) mainMenuUi.syncRoster();
        hub.refreshLobbyUi();
      },
      onLoadFile: () => {
        if (!FEATURE_SNAPSHOT) return;
        if (saveFileInput) saveFileInput.click();
      },
      onAudioToggle: () => {},
      onRoomState: (info) => {
        state.onlineRoom = info || null;
        if (info && info.online) {
          attachOnlineRoom(state.host, {
            roomCode: info.roomCode,
            clientId: info.clientId,
            isHost: info.isHost,
          });
          if (info.room) {
            hostSyncServerRoster(state.host, info.room);
            const mode = info.room.map && info.room.map.gameMode;
            if (mode) {
              state.host.gameMode = mode;
              if (selMode) selMode.value = mode;
            }
            if (joinStubEl) {
              joinStubEl.textContent = info.isHost
                ? 'Hosting room ' + info.roomCode
                : 'Joined room ' + info.roomCode;
            }
          }
        } else {
          detachOnlineRoom(state.host);
        }
        if (mainMenuUi) mainMenuUi.syncRoster();
        hub.refreshLobbyUi();
      },
      onRemoteActions: (actions) => {
        hostQueueRemoteActions(state.host, actions);
      },
      onSnapshot: (snapshot) => {
        state.lastRemoteSnapshot = snapshot;
        state.lastRemoteSnapshotAt = Date.now();
      },
      onSocketStatus: (status) => {
        state.roomSocketStatus = status;
      },
      onLink: async () => {
        if (state.loadingLocked) return;
        state.loadingLocked = true;
        try {
          hub.setAppState(AppState.LOADING);
          hub.setLoadingTitle('Opening editor');
          if (loadingBootPanel) loadingBootPanel.hidden = true;
          screens.menu.hidden = true;
          screens.menu.classList.remove('is-active');
          screens.loading.hidden = false;
          screens.loading.classList.add('is-active');
          loadingUi.showMain();
          loadingUi.setMeta({
            worldPick: 'editor',
            playerNames: [(mainMenuUi && mainMenuUi.getPlayerName()) || 'Player'],
            progress: 0,
          });
          const steps = [
            [12, 'Pack contract…'],
            [35, 'Art pool pipeline…'],
            [62, 'Editor shell…'],
            [88, 'Hand-off…'],
            [100, 'Ready'],
          ];
          for (let i = 0; i < steps.length; i++) {
            hub.reportLoadProgress(steps[i][0], steps[i][1]);
            loadingUi.setMeta({ progress: steps[i][0] / 100 });
            await new Promise((r) => setTimeout(r, 90));
          }
          window.location.href = 'editor.html';
        } finally {
          // Navigation may cancel; unlock if still here.
          state.loadingLocked = false;
        }
      },
    });
  }

  if (playerUiMount) {
    playerUi = createPlayerUiGamePlay({
      mount: playerUiMount,
      onCraftToggle: () => dispatchUi('craftToggle'),
      onCraftClose: () => dispatchUi('craftClose'),
      onConfirmCraft: () => dispatchUi('craftConfirm'),
      onCatalog: (cat) => dispatchUi('craftCatalog', cat),
      onCraftSlotSelect: (idx) => dispatchUi('craftSlot', idx),
      onHotbarSelect: (i) => {
        state.pendingHotbarSelect = i;
        hub.refreshHotbar();
      },
      onHotbarDown: (i, e) => hub.beginHotbarDrag(i, e),
      onHotbarDouble: (i) => hub.queueFactoryTake(i, 'deposit'),
      onFactoryTake: (role) => {
        if (role) hub.queueFactoryTake(undefined, role);
        else dispatchUi('factoryTake');
      },
      onUpgradeClose: () => {
        if (state.panels) state.panels.close();
      },
      onSettingOpen: () => dispatchUi('settingOpen'),
      onSettingClose: () => dispatchUi('settingClose'),
      onLeaveGame: () => dispatchUi('leaveGame'),
      onAudioToggle: () => dispatchUi('audioToggle'),
      onInteractive: () => dispatchUi('interact'),
      onGenTake: (resId) => dispatchUi('genTake', resId),
      onGenClose: () => dispatchUi('genClose'),
      onCastFist: () => dispatchUi('castFist'),
      onCastHeal: () => dispatchUi('castHeal'),
      onCastSkillSlot: (slotIndex) => {
        if ((slotIndex | 0) === 0) dispatchUi('castFist');
        else if ((slotIndex | 0) === 1) dispatchUi('castHeal');
      },
      onCastSkill: (skillId) => {
        // Map sheet skill id → Host skill slot 0/1 (Q / C), not hard FIST/SELF_HEAL names.
        const match = state.match;
        const player =
          match && match.units
            ? match.units.find((u) => u && u.active && u.role === 'player')
            : null;
        const ids =
          player && Array.isArray(player.skillIds) ? player.skillIds : [];
        const idx = ids.indexOf(skillId);
        if (idx === 0) dispatchUi('castFist');
        else if (idx === 1) dispatchUi('castHeal');
      },
      onChatOpen: (open) => {
        if (state.input && state.input.setChatMode) {
          state.input.setChatMode(!!open);
        }
      },
      onChatSend: (text) => {
        if (text === '-FreeAll' && state.match) {
          state.match.freeCraft = true;
          hub.syncDebugHudButtons(state.match);
        }
      },
    });
    if (state.input && state.input.setStickSource) {
      state.input.setStickSource(() => (playerUi ? playerUi.getStickPose() : null));
    }
  }

  function handleSvgGenTake(resId) {
    const match = state.match;
    if (!match || !state.panels) return;
    const receiveCtx = state.panels.getReceiveCtx && state.panels.getReceiveCtx();
    if (!receiveCtx) return;
    if (receiveCtx.type === 'receive-gen') {
      const st = getGenReceiveState(match, receiveCtx.blockId, receiveCtx.skillId);
      const rows = st && Array.isArray(st.rows) && st.rows.length ? st.rows : st ? [st] : [];
      const hasRow = rows.some((r) => r && r.itemId === resId);
      if (!st || !hasRow) return;
      state.pendingTake = { kind: 'gen', blockId: receiveCtx.blockId, itemId: resId };
    } else if (receiveCtx.type === 'receive-base') {
      state.pendingTake = { kind: 'base', itemId: resId };
    }
    if (state.panels.refreshSvgGenIfOpen) state.panels.refreshSvgGenIfOpen();
  }

  state.panels = createPanels(
    {},
    {
      getMatch: () => state.match,
      canOpen: () => state.appState === AppState.PLAYING && !!state.match,
      playerUi: {
        isReady: () => !!(playerUi && playerUi.isReady()),
        setCraftOpen: (on) => playerUi && playerUi.setCraftOpen(on),
        setGenOpen: (on, genCtx) => playerUi && playerUi.setGenOpen(on, genCtx),
        isGenOpen: () => !!(playerUi && playerUi.isGenOpen && playerUi.isGenOpen()),
        setUpgradeOpen: (on, upCtx) => playerUi && playerUi.setUpgradeOpen(on, upCtx),
        syncCraftSlots: (recipes, idx) =>
          playerUi && playerUi.syncCraftSlots(recipes, idx),
        syncCatalogVisual: (cat) =>
          playerUi && playerUi.syncCatalogVisual && playerUi.syncCatalogVisual(cat),
        syncGenPanel: (info) =>
          playerUi && playerUi.syncGenPanel && playerUi.syncGenPanel(info),
      },
      onOpen: () => {
        hub.closeCheat();
        if (playerUi) playerUi.setSettingOpen(false);
        state.input.setUiBlocked(true);
      },
      onClose: () => {
        if (playerUi && !playerUi.isSettingOpen()) {
          state.input.setUiBlocked(false);
        }
      },
      onInventoryChanged: () => {
        hub.refreshHotbar();
      },
      onTakeGen: (blockId) => {
        state.pendingTake = { kind: 'gen', blockId };
      },
      onTakeBase: (itemId) => {
        state.pendingTake = { kind: 'base', itemId };
      },
    }
  );

  const matchEnd = createMatchEnd(hub);
  hub.endMatch = matchEnd.endMatch;
  const { forceResult } = matchEnd;
  const playSession = createPlaySession(hub);
  hub.updatePlaying = playSession.updatePlaying;

  async function boot() {
    if (state.bootReady) {
      hub.enterMenu();
      return true;
    }
    if (state.loadingLocked) return false;
    state.loadingLocked = true;
    hub.setMenuInteractable(false);
    hub.setAppState(AppState.BOOT);
    hub.setLoadingTitle('Booting TheDDOS');
    progressFill.style.width = '0%';
    progressLabel.textContent = '0% — Starting…';

    try {
      if (loadingBootPanel) loadingBootPanel.hidden = true;
      loadingUi.showMain();

      const payload = await runBootPreload((pct, label) => {
        hub.reportLoadProgress(pct, label);
      });
      if (!payload || !payload.ready) {
        throw new Error('Boot incomplete');
      }
      if (FEATURE_SNAPSHOT) {
        const snapCheck = sanitizeLocalSnapshot();
        if (snapCheck.cleared) {
          console.warn('[boot] cleared corrupt autosave:', snapCheck.reason);
        }
      } else {
        console.info('[boot] FEATURE_SNAPSHOT=false — autosave/restore deferred');
      }
      state.boot = payload;
      state.bootReady = true;
      if (mainMenuUi && !mainMenuUi.isReady()) {
        hub.reportLoadProgress(98, 'Main menu…');
        await mainMenuUi.mountSvg();
      }
      if (mainMenuUi && mainMenuUi.isReady() && initialRoute.roomCode) {
        // Shared link (#room=CODE): prefill the Room Code input.
        mainMenuUi.setRoomCode(initialRoute.roomCode);
      }
      if (
        mainMenuUi &&
        mainMenuUi.isReady() &&
        mainMenuUi.state.svgRoot &&
        isUnitVisualReady()
      ) {
        try {
          await injectMenuSkinPreviews(mainMenuUi.state.svgRoot);
        } catch (_) {
          /* preview optional — DOM shell has no svgRoot */
        }
      }
      hub.reportLoadProgress(100, 'Ready');
      loadingUi.hide();
      hub.setMenuInteractable(true);
      if (hasPendingEditorTestPlay()) {
        // Hand off lock to startMatch — do not clear in finally.
        state.loadingLocked = false;
        await startMatch({ fromEditor: true, autoEditor: true, restore: false });
        return true;
      }
      hub.enterMenu();
      state.loadingLocked = false;
      return true;
    } catch (err) {
      console.error(err);
      hub.showFailPanel(
        (err && err.message ? err.message : 'Boot failed') + ' — reload the page'
      );
      state.bootReady = false;
      hub.setMenuInteractable(false);
      state.loadingLocked = false;
      return false;
    }
  }

  async function startMatch(opts = {}) {
    if (!state.bootReady) return;
    if (state.loadingLocked) return;
    state.loadingLocked = true;
    state.result = null;
    const wantRestore = !!(FEATURE_SNAPSHOT && opts.restore);
    const restoreSnap = wantRestore ? loadLocalSnapshotRaw() : null;

    if (!wantRestore) {
      clearLocalSnapshot();
    }

    const selectedRoom =
      opts.room ||
      (mainMenuUi && mainMenuUi.getSelectedRoom && mainMenuUi.getSelectedRoom()) ||
      null;

    const MATCH_LOADING_MIN_MS = 1100;
    const loadUiStartedAt = performance.now();
    let playMap = null;

    try {
      // Resolve map BEFORE world alloc — no JSON ⇒ cannot play (1 file = 1 map).
      playMap = await resolvePlayMap({
        editorPayload: opts.editorTestPlay || null,
        room: selectedRoom,
        usePendingEditor: !!(
          opts.fromEditor ||
          opts.autoEditor ||
          opts.usePendingEditor
        ),
      });

      if (playMap && playMap.gameMode) {
        state.host.gameMode = playMap.gameMode;
        if (selMode) selMode.value = playMap.gameMode;
      } else if (mainMenuUi && mainMenuUi.isReady()) {
        state.host.gameMode = mainMenuUi.gameModeFromPick();
        if (selMode) selMode.value = state.host.gameMode;
      } else if (selMode) {
        state.host.gameMode = selMode.value;
      }
      if (restoreSnap && restoreSnap.gameMode) {
        state.host.gameMode = restoreSnap.gameMode;
        if (selMode) selMode.value = restoreSnap.gameMode;
      }

      hub.setAppState(AppState.LOADING);
      hub.setLoadingTitle(
        playMap.roomMeta && playMap.roomMeta.name
          ? 'Loading ' + playMap.roomMeta.name
          : 'Loading match'
      );
      progressFill.style.width = '0%';
      progressLabel.textContent = '0% — Starting…';
      if (playerUi && playerUi.clearChat) playerUi.clearChat();

      const worldPick =
        playMap.worldPick ||
        (mainMenuUi ? mainMenuUi.getWorldPick() : 'flat');
      const playerNames = ((state.host && state.host.players) || []).map(
        (p) => (p && p.name) || 'Player'
      );

      if (loadingBootPanel) loadingBootPanel.hidden = true;

      screens.menu.hidden = true;
      screens.menu.classList.remove('is-active');
      screens.playing.hidden = true;
      screens.playing.classList.remove('is-active');
      screens.loading.hidden = false;
      screens.loading.classList.add('is-active');

      // Brand loading (THE DDOS + red bar) — same as boot / image-2 design.
      loadingUi.showMain();
      loadingUi.setMeta({
        worldPick,
        playerNames,
        progress: 0,
      });
      await new Promise((r) => requestAnimationFrame(() => r()));

      // Keep playing off-screen until warm paint — loading stays on top.
      screens.playing.hidden = true;
      screens.playing.classList.remove('is-active', 'is-warming');

      const match = await runLoading(
        (pct, label) => {
          hub.reportLoadProgress(pct * 0.9, label);
        },
        {
          playMap,
          pathCols: playMap.pathCols,
          pathRows: playMap.pathRows,
        }
      );

      if (!match || !match.pools || !match.world) {
        throw new Error('Loading incomplete');
      }

      if (restoreSnap) {
        restoreMatchFromSnapshot(match, restoreSnap);
        match.host = state.host;
      } else {
        initMatchGameplay(match, {
          gameMode: playMap.gameMode || state.host.gameMode,
          host: state.host,
          menuSkinId: mainMenuUi ? mainMenuUi.getSkinId() : 'Skin_Default_1',
          playMap,
          fromEditor: playMap.source === 'editor',
        });
      }
      state.match = match;
      state.camera.zoom = hub.getMatchZoom(match);
      state.autosaveAcc = 0;

      hub.reportLoadProgress(92, 'First world paint…');
      await hub.warmFirstWorldPaint(match);

      hub.reportLoadProgress(96, 'Player UI…');
      if (playerUi && playerUiMount) {
        if (!playerUi.isReady()) await playerUi.mountSvg();
        else playerUi.layout();
        hub.resizeCanvas();
        if (playerUi.isReady()) playerUi.layout();
        hub.refreshHotbar();
      } else {
        throw new Error('PlayerUI mount missing — SVG HUD required');
      }
      if (!playerUi.isReady()) {
        throw new Error('Player UI mount incomplete');
      }

      assertMatchPlayReady(match, {
        playerUiReady: true,
        firstPaintOk: true,
      });

      hub.reportLoadProgress(100, 'Ready');
      const held = performance.now() - loadUiStartedAt;
      if (held < MATCH_LOADING_MIN_MS) {
        await new Promise((r) => setTimeout(r, MATCH_LOADING_MIN_MS - held));
      }

      // Final gate — still LOADING until this moment.
      assertMatchPlayReady(match, {
        playerUiReady: playerUi.isReady(),
        firstPaintOk: true,
      });
      if (state.appState !== AppState.LOADING) {
        throw new Error('Play gate: left LOADING before ready');
      }

      loadingUi.hide();
      screens.playing.hidden = false;
      screens.playing.classList.add('is-active');
      screens.playing.classList.remove('is-warming');
      screens.loading.hidden = true;
      screens.loading.classList.remove('is-active');
      hub.setAppState(AppState.PLAYING);
      hub.syncDebugHudButtons(match);
      hub.startLoop();
    } catch (err) {
      console.error(err);
      screens.playing.classList.remove('is-warming');
      hub.showFailPanel(
        `Load failed: ${err && err.message ? err.message : err} — back to menu`
      );
      await new Promise((r) => setTimeout(r, 1200));
      hub.enterMenu();
    } finally {
      state.loadingLocked = false;
    }
  }
  hub.startMatch = startMatch;

  btnStart.addEventListener('click', () => {
    startMatch({ restore: false });
  });
  if (btnRestore) {
    btnRestore.addEventListener('click', () => {
      if (!FEATURE_SNAPSHOT || !hasLocalSnapshot()) {
        hub.refreshLobbyUi();
        return;
      }
      startMatch({ restore: true });
    });
  }
  if (btnClearSnap) {
    btnClearSnap.addEventListener('click', () => {
      if (!FEATURE_SNAPSHOT) return;
      clearLocalSnapshot();
      hub.refreshLobbyUi();
    });
  }
  if (btnForceWin) btnForceWin.addEventListener('click', () => forceResult('win'));
  if (btnForceLose) btnForceLose.addEventListener('click', () => forceResult('lose'));
  if (btnJoin) {
    btnJoin.addEventListener('click', () => {
      const typed =
        (mainMenuUi && mainMenuUi.getJoinText()) ||
        (menuJoinInput && menuJoinInput.value) ||
        '';
      const name = mainMenuUi ? mainMenuUi.getPlayerName() : 'Guest';
      const res = tryJoinRoom(state.host, typed, name);
      if (joinStubEl) {
        joinStubEl.dataset.locked = '1';
        joinStubEl.textContent = res.message;
      }
      if (mainMenuUi) mainMenuUi.syncRoster();
      hub.refreshLobbyUi();
    });
  }
  if (selMode) {
    selMode.addEventListener('change', () => {
      state.host.gameMode = selMode.value;
    });
  }
  window.addEventListener('keydown', (e) => {
    if (state.appState !== AppState.PLAYING) return;
    if (e.key === 'F9') forceResult('win');
    if (e.key === 'F10') forceResult('lose');
  });

  saveFlow.bind();
  cheat.bind();
  playLoop.bind();

  hub.setMenuInteractable(false);
  hub.setAppState(AppState.BOOT);
  hub.setLoadingTitle('Booting TheDDOS');

  // --- Dev Screen Switcher (js/dev/devToolbar.js) ---------------------------
  // Drives the REAL AppState + panels setters so the Visual Editor previews
  // the live layout. Returns false when boot is not ready yet.
  function devFindBlock(pred) {
    const blocks = state.match && state.match.blocks;
    if (!blocks) return null;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b && b.alive !== false && pred(b)) return b;
    }
    return null;
  }

  async function devEnsurePlaying() {
    if (state.appState === AppState.PLAYING && state.match) return true;
    if (state.match) {
      // Match alive but screen switched away (e.g. Loading preview) —
      // restore the playing screen without a reload.
      screens.menu.hidden = true;
      screens.menu.classList.remove('is-active');
      screens.loading.hidden = true;
      screens.loading.classList.remove('is-active');
      screens.playing.hidden = false;
      screens.playing.classList.add('is-active');
      hub.setAppState(AppState.PLAYING);
      hub.startLoop();
      return state.appState === AppState.PLAYING;
    }
    if (!state.bootReady || state.loadingLocked) return false;
    await startMatch({ restore: false });
    return state.appState === AppState.PLAYING;
  }

  async function devShowScreen(kind) {
    const panels = state.panels;
    switch (kind) {
      case 'loading':
        hub.stopLoop();
        hub.setAppState(AppState.LOADING);
        hub.setLoadingTitle('Loading (dev preview)');
        hub.reportLoadProgress(65, 'Dev preview — loading screen');
        if (loadingUi) loadingUi.showMain();
        return true;
      case 'menu':
        hub.enterMenu();
        return true;
      case 'hub':
        if (!(await devEnsurePlaying())) return false;
        if (panels) panels.close();
        return true;
      case 'craft':
        if (!(await devEnsurePlaying())) return false;
        if (panels) panels.openCraft();
        return true;
      case 'gen': {
        if (!(await devEnsurePlaying())) return false;
        const gen = devFindBlock((b) => blockHasGenSkill(state.match, b));
        const base = devFindBlock((b) => b.isDefeatCondition);
        if (panels && gen) panels.openReceive({ type: 'receive-gen', blockId: gen.id });
        else if (panels && base) panels.openReceive({ type: 'receive-base', blockId: base.id });
        else if (playerUi) {
          // No gen/base placed yet — show the panel shell (CSS preview).
          playerUi.setGenOpen(true, { type: 'receive-gen', blockId: null });
          if (playerUi.syncGenPanel) playerUi.syncGenPanel(null);
          if (state.input) state.input.setUiBlocked(true);
        }
        return true;
      }
      case 'upgrade': {
        if (!(await devEnsurePlaying())) return false;
        const factory = devFindBlock((b) => blockHasUpgradeSkill(state.match, b));
        if (panels && factory && state.match) {
          // Real flow: sim sets pendingUi, panels.consumePendingUi opens it.
          state.match.pendingUi = { type: 'upgrade', blockId: factory.id };
          panels.consumePendingUi(state.match);
        } else if (playerUi) {
          playerUi.setUpgradeOpen(true, factory ? { blockId: factory.id } : {});
          if (state.input) state.input.setUiBlocked(true);
        }
        return true;
      }
      default:
        return false;
    }
  }

  return {
    state,
    boot,
    startMatch,
    forceResult,
    enterMenu: hub.enterMenu,
    devShowScreen,
    PATH_SIZE,
  };
}
