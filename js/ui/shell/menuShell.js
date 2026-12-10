/**
 * DOM menu shell mock (XP crimson).
 * UI flow only — preserves play/editor bridges via callbacks.
 * Skin drawer = visual mock (no real skin system).
 * Hash join → Mode Browser / host jump only when a room exists.
 */

import { playUiClick, playUiSelect } from '../../audio/sfx.js';
import {
  apiListRooms,
  apiMapsAlone,
  apiCreateRoom,
  apiJoinRoom,
  apiLeaveRoom,
  apiKickRoom,
  apiReadyRoom,
  apiStartRoom,
  isOfflineError,
} from '../../net/apiClient.js';
import { createRoomSocket } from '../../net/wsClient.js';

const LOG_UPDATES = [
  {
    date: '25/10/2026',
    lines: ['+New Audio', '+New Thing', '+Fix Thing'],
  },
  {
    date: '03/12/2026',
    lines: ['+Menu shell mock (DOM)', '+Defer Theme load to match loading', '+Skin preview stage mock'],
  },
];

const MOCK_ALONE = [
  {
    id: 'flatland_survival',
    no: 1,
    name: 'FlatLand Survival (Wave 1-7)',
    max: 1,
    n: 1,
    lore: 'Tactical base defense survival on flat ground. Defend your base block (1,000 HP) against 7 waves of enemies.',
    gameMode: 'FLAT_SURVIVAL',
    worldPick: 'flat',
    mapFile: 'data/maps/flatland_survival.json',
    type: 'FLATLAND',
  },
  {
    id: 'flatland_resource',
    no: 2,
    name: 'Resource Gathering Outpost',
    max: 1,
    n: 0,
    lore: 'Resource extraction zone with generator blocks, crafting stations, and tactical supplies.',
    gameMode: 'WORLD_TYPE',
    worldPick: 'flat',
    mapFile: 'data/maps/flatland_resource.json',
    type: 'RESOURCE',
  },
];

const MOCK_JOIN = [
  {
    id: 'asia_east_1',
    no: 1,
    name: 'Asia East Official #1',
    max: 4,
    n: 2,
    lore: 'Dedicated low-latency server in Tokyo. FlatLand waves — host sets map.',
    gameMode: 'FLAT_SURVIVAL',
    worldPick: 'flat',
    mapFile: 'data/maps/flatland_survival.json',
    type: 'FLATLAND',
    hostHash: 'ABC1234',
  },
  {
    id: 'eu_west_2',
    no: 2,
    name: 'EU West Scrim #2',
    max: 6,
    n: 1,
    lore: 'Community room. Hash join when the host is live.',
    gameMode: 'FLAT_SURVIVAL',
    worldPick: 'flat',
    mapFile: 'data/maps/flatland_survival.json',
    type: 'FLATLAND',
    hostHash: 'EUWEST2',
  },
];

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function cleanCode(raw) {
  return String(raw || '')
    .trim()
    .replace(/^#/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function rowFromAlone(row, i) {
  return {
    id: row.id || 'alone_' + i,
    no: row.no != null ? row.no : row.index != null ? row.index : i + 1,
    name: row.name || row.id || 'Map',
    max: row.max != null ? row.max : row.maxroom != null ? row.maxroom : 1,
    n: row.n != null ? row.n : row.currentroom != null ? row.currentroom : 0,
    lore: row.lore || '',
    gameMode: row.gameMode || 'FLAT_SURVIVAL',
    worldPick: row.worldPick || 'flat',
    mapFile: row.mapFile || row.map || '',
    type: row.type || 'FLATLAND',
  };
}

function rowFromLiveRoom(r, i) {
  const map = r.map || {};
  return {
    id: r.code,
    code: r.code,
    no: i + 1,
    name: (map.name || r.name || r.code) + ' · ' + r.code,
    max: r.max != null ? r.max : 7,
    n: r.players != null ? r.players : r.n || 0,
    ready: r.ready || 0,
    lore: map.lore || 'Live room — join by Room Code with the Host.',
    gameMode: map.gameMode || 'FLAT_SURVIVAL',
    worldPick: map.worldPick || 'flat',
    mapFile: map.mapFile || '',
    type: map.type || 'FLATLAND',
    hostName: r.hostName || 'Host',
    live: true,
  };
}

function bevelBtn(label, extraClass) {
  const b = el('button', 'shell-btn' + (extraClass ? ' ' + extraClass : ''), label);
  b.type = 'button';
  b.addEventListener('click', () => playUiClick());
  return b;
}

/**
 * @param {{
 *   mount: HTMLElement,
 *   onPlay?: () => void,
 *   onEditor?: () => void,
 *   onNameChange?: (name: string) => void,
 *   onAudioToggle?: (muted: boolean) => void,
 * }} opts
 */
export function createMenuShell(opts) {
  const mount = opts.mount;
  const clientId =
    'cli_' +
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now() + '_' + Math.floor(Math.random() * 100000));
  const state = {
    screen: 'menu', // menu | browser | lobby
    playerName: 'Player',
    audioMuted: false,
    skinOpen: false,
    mode: 'alone', // alone | join
    browserTitle: 'YOU.ALONE',
    rooms: MOCK_ALONE.slice(),
    sortKey: 'no',
    sortDir: 1,
    selectedId: MOCK_ALONE[0].id,
    previewMode: 'text', // text | image
    lobbyMap: null,
    lobbyPlayers: [],
    hashHint: '',
    clientId,
    online: false,
    offline: false,
    isHost: false,
    room: null,
    roomSocket: null,
    aloneRooms: MOCK_ALONE.slice(),
    joinRooms: [],
    serverNotice: '',
  };

  const root = el('div', 'menu-shell is-active');
  root.id = 'menu-shell-root';
  root.setAttribute('aria-label', 'THE DDOS menu shell');

  const viewMenu = el('div', 'shell-view shell-view--menu is-on');
  const viewBrowser = el('div', 'shell-view shell-view--browser');
  const viewLobby = el('div', 'shell-view shell-view--lobby');
  root.appendChild(viewMenu);
  root.appendChild(viewBrowser);
  root.appendChild(viewLobby);

  // —— Menu pieces ——
  const badgeName = el('div', '', state.playerName);
  const nameInput = el('input', 'shell-input');
  nameInput.type = 'text';
  nameInput.maxLength = 24;
  nameInput.value = state.playerName;
  nameInput.autocomplete = 'nickname';
  nameInput.id = 'shell-menu-name';

  const logBox = el('div', 'shell-panel shell-log');
  const logTitle = el('h3', '', 'LOG UPDATE');
  logBox.appendChild(logTitle);
  for (let i = 0; i < LOG_UPDATES.length; i++) {
    const block = LOG_UPDATES[i];
    logBox.appendChild(el('div', '', 'LOG UPDATE ' + block.date));
    const ul = el('ul', '');
    for (let j = 0; j < block.lines.length; j++) {
      ul.appendChild(el('li', '', block.lines[j]));
    }
    logBox.appendChild(ul);
  }

  const badge = el('div', 'shell-panel shell-player-badge');
  badge.appendChild(el('div', 'shell-avatar', 'UNIT'));
  const badgeCol = el('div', '');
  badgeCol.appendChild(el('div', '', 'PLAYER'));
  badgeCol.appendChild(badgeName);
  badge.appendChild(badgeCol);

  const topLeft = el('div', 'shell-top-left');
  topLeft.appendChild(badge);
  topLeft.appendChild(logBox);

  const emblem = el('div', 'shell-emblem');
  emblem.appendChild(el('span', '', 'THE DDOS'));
  const nameWrap = el('div', 'shell-name-wrap');
  nameWrap.appendChild(nameInput);
  const modeRow = el('div', 'shell-mode-row');
  const btnAlone = bevelBtn('ALONE');
  const btnJoin = bevelBtn('JOIN ROOM');
  modeRow.appendChild(btnAlone);
  modeRow.appendChild(btnJoin);
  const center = el('div', 'shell-center');
  center.appendChild(emblem);
  center.appendChild(nameWrap);
  center.appendChild(modeRow);

  const btnMute = bevelBtn('AUDIO', 'is-blue');
  btnMute.title = 'Mute / unmute';
  btnMute.id = 'shell-btn-mute';
  const hashWrap = el('div', 'shell-hash-wrap');
  hashWrap.appendChild(el('label', '', 'Enter hash'));
  const hashInput = el('input', 'shell-input');
  hashInput.type = 'text';
  hashInput.placeholder = 'Enter';
  hashInput.maxLength = 32;
  hashInput.id = 'shell-hash-input';
  hashWrap.appendChild(hashInput);
  const hashStatus = el('div', 'shell-skin-note', '');
  hashWrap.appendChild(hashStatus);
  const bottomLeft = el('div', 'shell-bottom-left');
  bottomLeft.appendChild(btnMute);
  bottomLeft.appendChild(hashWrap);

  const btnEditor = bevelBtn('EDITOR', 'is-grey');
  btnEditor.id = 'shell-btn-editor';
  btnEditor.title = 'Open map editor';
  const btnSettings = bevelBtn('SETTINGS', 'is-blue');
  btnSettings.id = 'shell-btn-settings';
  btnSettings.title = 'Name + audio settings';
  const bottomRight = el('div', 'shell-bottom-right');
  bottomRight.appendChild(btnSettings);
  bottomRight.appendChild(btnEditor);

  // Settings popover — reuses the main name input + AUDIO button logic.
  const settingsPanel = el('div', 'shell-panel shell-settings');
  settingsPanel.id = 'shell-settings-panel';
  settingsPanel.hidden = true;
  const settingsTitle = el('div', 'shell-settings-title', 'SETTINGS');
  const settingsNameLabel = el('label', 'shell-settings-label', 'Player name');
  const settingsNameInput = el('input', 'shell-input');
  settingsNameInput.type = 'text';
  settingsNameInput.maxLength = 24;
  settingsNameInput.value = state.playerName;
  settingsNameInput.id = 'shell-settings-name';
  settingsNameLabel.htmlFor = settingsNameInput.id;
  const settingsAudioBtn = bevelBtn('AUDIO', 'is-blue');
  settingsAudioBtn.id = 'shell-settings-audio';
  const settingsCloseBtn = bevelBtn('CLOSE', 'is-grey');
  settingsPanel.append(
    settingsTitle,
    settingsNameLabel,
    settingsNameInput,
    settingsAudioBtn,
    settingsCloseBtn
  );

  const skinDrawer = el('aside', 'shell-skin-drawer');
  const skinTab = bevelBtn('SKIN');
  skinTab.className += ' shell-skin-tab';
  const skinStage = el('div', 'shell-panel shell-skin-stage');
  skinStage.appendChild(el('div', 'shell-skin-preview', 'Preview stage\n(default unit)'));
  skinStage.appendChild(
    el(
      'p',
      'shell-skin-note',
      'Mock only — stacked preview. Real skin pick deferred (may conflict with Editor).'
    )
  );
  skinDrawer.appendChild(skinTab);
  skinDrawer.appendChild(skinStage);

  viewMenu.appendChild(topLeft);
  viewMenu.appendChild(center);
  viewMenu.appendChild(skinDrawer);
  viewMenu.appendChild(bottomLeft);
  viewMenu.appendChild(bottomRight);
  viewMenu.appendChild(settingsPanel);

  // —— Browser ——
  const browserHeader = el('div', 'shell-panel shell-header', 'YOU.ALONE');
  const browserSplit = el('div', 'shell-split');
  const tableWrap = el('div', 'shell-panel shell-table-wrap');
  const table = el('table', 'shell-table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  const cols = [
    { key: 'no', label: 'No.' },
    { key: 'name', label: 'Name Room' },
    { key: 'max', label: 'MAX' },
    { key: 'n', label: 'N' },
  ];
  for (let c = 0; c < cols.length; c++) {
    const th = el('th', '', cols[c].label);
    th.dataset.sort = cols[c].key;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  table.appendChild(thead);
  table.appendChild(tbody);
  tableWrap.appendChild(table);

  const preview = el('div', 'shell-panel shell-preview');
  const previewTools = el('div', 'shell-preview-tools');
  const btnMag = bevelBtn('🔍');
  btnMag.title = 'Toggle description / image preview';
  const btnConfirm = bevelBtn('Select map');
  previewTools.appendChild(btnMag);
  previewTools.appendChild(btnConfirm);
  const previewBody = el('div', 'shell-panel is-inset shell-preview-body', '');
  preview.appendChild(previewTools);
  preview.appendChild(previewBody);
  browserSplit.appendChild(tableWrap);
  browserSplit.appendChild(preview);

  const browserNav = el('div', 'shell-nav-row');
  const btnBrowserBack = bevelBtn('← Back');
  const btnHostRoom = bevelBtn('HOST ROOM', 'is-gold');
  btnHostRoom.id = 'shell-btn-host-room';
  btnHostRoom.title = 'Create a live room with the selected map';
  btnHostRoom.hidden = true;
  browserNav.appendChild(btnBrowserBack);
  browserNav.appendChild(el('div', '', ''));
  browserNav.appendChild(btnHostRoom);

  viewBrowser.appendChild(browserHeader);
  viewBrowser.appendChild(browserSplit);
  viewBrowser.appendChild(browserNav);

  // —— Lobby ——
  const lobbyHeader = el('div', 'shell-panel shell-header', 'LOBBY');
  const lobbySplit = el('div', 'shell-split');
  const rosterPanel = el('div', 'shell-panel');
  const rosterList = el('ul', 'shell-roster');
  rosterPanel.appendChild(rosterList);
  const lobbyInfo = el('div', 'shell-panel shell-preview');
  const lobbyInfoBody = el('div', 'shell-panel is-inset shell-preview-body', '');
  const btnPlay = bevelBtn('PLAY', 'is-gold');
  btnPlay.id = 'shell-btn-play';
  lobbyInfo.appendChild(lobbyInfoBody);
  lobbyInfo.appendChild(btnPlay);
  const debugRow = el('div', 'shell-debug');
  debugRow.appendChild(el('span', '', 'Debug ready:'));
  lobbyInfo.appendChild(debugRow);
  lobbySplit.appendChild(rosterPanel);
  lobbySplit.appendChild(lobbyInfo);

  const lobbyNav = el('div', 'shell-nav-row');
  const btnLobbyBack = bevelBtn('← Back');
  lobbyNav.appendChild(btnLobbyBack);
  lobbyNav.appendChild(el('div', '', ''));

  viewLobby.appendChild(lobbyHeader);
  viewLobby.appendChild(lobbySplit);
  viewLobby.appendChild(lobbyNav);

  function showScreen(name) {
    state.screen = name;
    viewMenu.classList.toggle('is-on', name === 'menu');
    viewBrowser.classList.toggle('is-on', name === 'browser');
    viewLobby.classList.toggle('is-on', name === 'lobby');
  }

  function selectedRoom() {
    for (let i = 0; i < state.rooms.length; i++) {
      if (state.rooms[i].id === state.selectedId) return state.rooms[i];
    }
    return state.rooms[0] || null;
  }

  function sortRooms() {
    const key = state.sortKey;
    const dir = state.sortDir;
    state.rooms.sort((a, b) => {
      let av = a[key];
      let bv = b[key];
      if (key === 'name') {
        av = String(a.name || '');
        bv = String(b.name || '');
        return av.localeCompare(bv) * dir;
      }
      return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
    });
  }

  function renderTable() {
    sortRooms();
    tbody.replaceChildren();
    for (let i = 0; i < state.rooms.length; i++) {
      const r = state.rooms[i];
      const tr = document.createElement('tr');
      if (r.id === state.selectedId) tr.classList.add('is-selected');
      tr.dataset.id = r.id;
      const cells = [r.no, r.name, r.max, r.n];
      for (let c = 0; c < cells.length; c++) {
        tr.appendChild(el('td', '', String(cells[c])));
      }
      tr.addEventListener('click', () => {
        state.selectedId = r.id;
        renderTable();
        renderPreview();
        btnConfirm.textContent = r.name;
      });
      tbody.appendChild(tr);
    }
  }

  function renderPreview() {
    const r = selectedRoom();
    if (!r) {
      previewBody.textContent = '';
      return;
    }
    btnConfirm.textContent =
      state.mode === 'join'
        ? 'JOIN · ' + (r.code || r.hostHash || r.name)
        : r.name;
    if (state.previewMode === 'image') {
      previewBody.classList.add('is-image');
      previewBody.textContent = '[ Map image preview mock ]\n' + r.id;
    } else {
      previewBody.classList.remove('is-image');
      previewBody.textContent = r.lore || '';
    }
  }

  function openBrowser(mode, title, rooms, selectId) {
    state.mode = mode;
    state.browserTitle = title;
    state.rooms = rooms.map((r) => Object.assign({}, r));
    state.selectedId = selectId || (state.rooms[0] && state.rooms[0].id) || '';
    state.previewMode = 'text';
    browserHeader.textContent = title;
    btnHostRoom.hidden = mode !== 'join';
    renderTable();
    renderPreview();
    showScreen('browser');
  }

  // —— Online room helpers (REST + WS) ——

  function connectionInfo() {
    return {
      roomCode: (state.room && state.room.code) || '',
      clientId: state.clientId,
      isHost: state.isHost,
      online: state.online,
      room: state.room,
      socket: state.roomSocket,
    };
  }

  function notifyRoomState() {
    if (typeof opts.onRoomState === 'function') {
      try {
        opts.onRoomState(connectionInfo());
      } catch (err) {
        console.warn('[menuShell] onRoomState failed', err);
      }
    }
  }

  function playersFromRoom(room) {
    return ((room && room.players) || []).map((p, i) => ({
      id: p.id || 'p' + i,
      name: p.name || 'Guest ' + (i + 1),
      team: 1,
      ready: !!p.ready,
      isHost: !!p.isHost,
      isSelf: p.id === state.clientId,
      connected: p.connected !== false,
      slot: p.slot != null ? p.slot : i,
    }));
  }

  function applyRoom(room) {
    if (!room) return;
    state.room = room;
    state.online = true;
    state.offline = false;
    state.isHost = room.hostClientId === state.clientId || !!room.isHost;
    state.lobbyMap = room.map || state.lobbyMap;
    state.lobbyPlayers = playersFromRoom(room);
    notifyRoomState();
  }

  function handleRoomMessage(msg) {
    if (!msg || !msg.type) return;
    if (msg.type === 'room' || msg.type === 'hello-ok') {
      if (msg.room) applyRoom(msg.room);
      if (state.screen === 'lobby') renderLobby();
      return;
    }
    if (msg.type === 'start') {
      if (msg.room) applyRoom(msg.room);
      if (state.isHost) return; // Host already launched locally
      if (typeof opts.onPlay === 'function') opts.onPlay();
      return;
    }
    if (msg.type === 'kicked') {
      const kickedId = msg.kicked && msg.kicked.id;
      if (kickedId && kickedId === state.clientId) {
        leaveOnlineRoom('Kicked by Host', false);
        openBrowser('join', 'EVERY_ONE.PEOPLE', state.joinRooms.length ? state.joinRooms : MOCK_JOIN);
      } else if (msg.room) {
        applyRoom(msg.room);
        if (state.screen === 'lobby') renderLobby();
      }
      return;
    }
    if (msg.type === 'room-closed') {
      if (state.online) {
        leaveOnlineRoom('Room closed by Host', false);
        showScreen('menu');
      }
      return;
    }
    if (msg.type === 'action') {
      if (state.isHost && typeof opts.onRemoteActions === 'function') {
        opts.onRemoteActions(Array.isArray(msg.actions) ? msg.actions : [], msg.from);
      }
      return;
    }
    if (msg.type === 'snapshot') {
      if (typeof opts.onSnapshot === 'function') opts.onSnapshot(msg.snapshot);
    }
  }

  function connectRoomSocket(roomCode) {
    if (state.roomSocket) {
      state.roomSocket.close();
      state.roomSocket = null;
    }
    state.roomSocket = createRoomSocket({
      roomCode,
      clientId: state.clientId,
      name: state.playerName,
      onMessage: handleRoomMessage,
      onStatus: (status, detail) => {
        if (status === 'open') {
          hashStatus.textContent = 'Room ' + roomCode + ' — connected';
        } else if (status === 'reconnecting') {
          hashStatus.textContent = 'Room ' + roomCode + ' — reconnecting…';
        } else if (status === 'offline') {
          hashStatus.textContent = 'Server offline — local lobby fallback';
          state.offline = true;
        }
        if (typeof opts.onSocketStatus === 'function') opts.onSocketStatus(status, detail);
      },
    });
  }

  function enterOnlineLobby(room) {
    applyRoom(room);
    connectRoomSocket(room.code);
    renderLobby();
    showScreen('lobby');
  }

  function leaveOnlineRoom(reason, notifyServer) {
    const code = state.room && state.room.code;
    if (state.roomSocket) {
      state.roomSocket.close();
      state.roomSocket = null;
    }
    if (notifyServer !== false && code) {
      apiLeaveRoom(code, { clientId: state.clientId }).catch(() => {});
    }
    state.online = false;
    state.room = null;
    state.isHost = false;
    state.lobbyPlayers = [];
    state.lobbyMap = null;
    if (reason) hashStatus.textContent = reason;
    notifyRoomState();
  }

  async function loadAloneRows() {
    try {
      const maps = await apiMapsAlone();
      if (maps && maps.length) {
        state.aloneRooms = maps.map(rowFromAlone);
        state.offline = false;
        return state.aloneRooms;
      }
    } catch (_) {}
    try {
      const res = await fetch('data/folder1/alone_list.json', { cache: 'no-store' });
      const list = await res.json();
      if (Array.isArray(list) && list.length) {
        state.aloneRooms = list.map(rowFromAlone);
        return state.aloneRooms;
      }
    } catch (_) {}
    return MOCK_ALONE.slice();
  }

  async function loadJoinRows() {
    try {
      const rooms = await apiListRooms();
      state.joinRooms = rooms.map(rowFromLiveRoom);
      state.offline = false;
      return state.joinRooms;
    } catch (err) {
      state.offline = isOfflineError(err);
      return MOCK_JOIN.map((r, i) => Object.assign(rowFromAlone(r, i), { hostHash: r.hostHash }));
    }
  }

  async function createOnlineRoom(mapRow) {
    try {
      const payload = {
        clientId: state.clientId,
        hostName: state.playerName,
        map: {
          id: mapRow.id,
          name: mapRow.name,
          mapFile: mapRow.mapFile,
          gameMode: mapRow.gameMode,
          worldPick: mapRow.worldPick,
          type: mapRow.type,
          lore: mapRow.lore,
        },
        maxPlayers: 7,
      };
      const res = await apiCreateRoom(payload);
      const room = res && res.room ? res.room : res;
      if (!room || !room.code) throw new Error('Room create failed');
      enterOnlineLobby(room);
      hashStatus.textContent = 'Room created — share code ' + room.code;
      return true;
    } catch (err) {
      if (isOfflineError(err)) {
        state.offline = true;
        hashStatus.textContent = 'Server offline — local lobby';
        enterLobby(mapRow);
        return false;
      }
      hashStatus.textContent = err.message || 'Could not create room';
      return false;
    }
  }

  async function joinOnlineRoom(rawCode, mapRow) {
    const code = cleanCode(rawCode);
    if (!code) {
      hashStatus.textContent = 'Type a Room Code first';
      return false;
    }
    try {
      const res = await apiJoinRoom(code, { clientId: state.clientId, name: state.playerName });
      const room = res && res.room ? res.room : res;
      if (!room) throw new Error('Room join failed');
      enterOnlineLobby(room);
      hashStatus.textContent = 'Joined room ' + room.code;
      return true;
    } catch (err) {
      if (isOfflineError(err)) {
        state.offline = true;
        if (mapRow) {
          hashStatus.textContent = 'Server offline — local lobby';
          enterLobby(mapRow);
          return false;
        }
        hashStatus.textContent = 'Server offline — room join unavailable';
        return false;
      }
      if (err.status === 404) {
        hashStatus.textContent = 'Room not found: ' + code;
      } else {
        hashStatus.textContent = err.message || 'Could not join room';
      }
      return false;
    }
  }

  async function toggleOnlineReady(nextReady) {
    if (!state.room) return;
    const want = nextReady != null ? !!nextReady : !(state.lobbyPlayers.find((p) => p.isSelf) || {}).ready;
    try {
      const res = await apiReadyRoom(state.room.code, { clientId: state.clientId, ready: want });
      if (res && res.room) applyRoom(res.room);
    } catch (err) {
      if (!isOfflineError(err)) hashStatus.textContent = err.message || 'Ready failed';
      const self = state.lobbyPlayers.find((p) => p.isSelf);
      if (self) self.ready = want;
    }
    if (state.roomSocket) state.roomSocket.send({ type: 'ready', ready: want });
    renderLobby();
  }

  async function startOnlineRoom() {
    if (!state.room) return;
    try {
      await apiStartRoom(state.room.code, { clientId: state.clientId });
      if (state.roomSocket) state.roomSocket.send({ type: 'start' });
    } catch (err) {
      if (!isOfflineError(err)) {
        hashStatus.textContent = err.message || 'Start failed';
        return;
      }
    }
    if (typeof opts.onPlay === 'function') opts.onPlay();
  }

  async function kickOnlinePlayer(targetId) {
    if (!state.room || !targetId) return;
    try {
      const res = await apiKickRoom(state.room.code, { clientId: state.clientId, targetId });
      if (res && res.room) applyRoom(res.room);
    } catch (err) {
      if (!isOfflineError(err)) hashStatus.textContent = err.message || 'Kick failed';
    }
    if (state.roomSocket) state.roomSocket.send({ type: 'kick', targetId });
  }

  function buildLobbyPlayers(map) {
    const selfName = state.playerName || 'Player';
    const list = [
      { id: 'self', name: selfName, team: 1, ready: false, isHost: true, isSelf: true, connected: true },
      { id: 'bot_a', name: 'MockAlly', team: 1, ready: false, isHost: false, isSelf: false, connected: true },
      { id: 'bot_b', name: 'MockRival', team: 2, ready: false, isHost: false, isSelf: false, connected: true },
    ];
    if (state.mode === 'alone') {
      return [list[0]];
    }
    return list;
  }

  function renderLobby() {
    const map = state.lobbyMap;
    const code = state.room && state.room.code;
    lobbyHeader.textContent =
      ((map && map.name) || state.browserTitle || 'LOBBY') + (code ? ' · ' + code : '');
    lobbyInfoBody.replaceChildren();
    lobbyInfoBody.appendChild(el('div', '', (map && map.lore) || 'Pre-match lobby.'));
    if (code) {
      const codeRow = el('div', 'shell-room-code', 'ROOM CODE: ' + code);
      codeRow.id = 'shell-room-code';
      codeRow.title = 'Share this code — others join from JOIN ROOM → Enter hash';
      lobbyInfoBody.appendChild(codeRow);
    }
    lobbyInfoBody.appendChild(
      el(
        'div',
        'shell-skin-note',
        state.online
          ? state.isHost
            ? 'ONLINE · Host Authority — you start the match.'
            : 'ONLINE · Guest — follow the Host; toggle READY.'
          : state.offline
            ? 'OFFLINE · local lobby (server unreachable)'
            : 'LOCAL · solo lobby'
      )
    );

    rosterList.replaceChildren();
    for (let i = 0; i < state.lobbyPlayers.length; i++) {
      const p = state.lobbyPlayers[i];
      const li = el('li', '');
      li.appendChild(el('span', '', String(i + 1)));
      li.appendChild(el('span', '', p.name + (p.isHost ? ' · HOST' : '') + (p.isSelf ? ' · YOU' : '')));
      if (!state.online) {
        const sel = document.createElement('select');
        for (let t = 1; t <= 4; t++) {
          const opt = document.createElement('option');
          opt.value = String(t);
          opt.textContent = 'Team ' + t;
          if (p.team === t) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener('change', () => {
          p.team = Number(sel.value) || 1;
        });
        li.appendChild(sel);
      }
      const dot = el('span', 'shell-ready-dot' + (p.ready ? ' is-on' : ''));
      li.appendChild(dot);
      if (state.online && state.isHost && !p.isHost) {
        const kick = bevelBtn('KICK', 'is-grey');
        kick.title = 'Kick ' + p.name;
        kick.addEventListener('click', () => kickOnlinePlayer(p.id));
        li.appendChild(kick);
      }
      rosterList.appendChild(li);
    }

    debugRow.replaceChildren();
    const readyCount = state.lobbyPlayers.filter((p) => p.ready).length;
    const total = Math.max(1, state.lobbyPlayers.length);
    debugRow.appendChild(el('span', '', 'Ready: ' + readyCount + '/' + total));

    if (state.online) {
      const self = state.lobbyPlayers.find((p) => p.isSelf);
      if (!state.isHost && self) {
        const b = bevelBtn(self.ready ? 'UNREADY' : 'READY');
        b.addEventListener('click', () => toggleOnlineReady(!self.ready));
        debugRow.appendChild(b);
      }
      btnPlay.textContent = state.isHost
        ? 'PLAY · START ROOM' + (readyCount ? ' (' + readyCount + ' ready)' : '')
        : 'PLAY · ' + (self && self.ready ? 'READY ✓' : 'READY');
      btnPlay.dataset.online = '1';
      return;
    }

    for (let i = 0; i < state.lobbyPlayers.length; i++) {
      const p = state.lobbyPlayers[i];
      if (p.isSelf) continue;
      const b = bevelBtn((p.ready ? 'Unready ' : 'Ready ') + p.name);
      b.addEventListener('click', () => {
        p.ready = !p.ready;
        renderLobby();
        maybeLaunch();
      });
      debugRow.appendChild(b);
    }
    btnPlay.dataset.online = '';
    btnPlay.textContent =
      'PLAY · ' + readyCount + '/' + total + (readyCount / total > 0.5 ? ' · GO' : '');
  }

  function enterLobby(map) {
    state.online = false;
    state.room = null;
    state.isHost = false;
    state.lobbyMap = map;
    state.lobbyPlayers = buildLobbyPlayers(map);
    notifyRoomState();
    // Alone: self starts not ready — user clicks PLAY
    renderLobby();
    showScreen('lobby');
  }

  function maybeLaunch() {
    if (state.online) return;
    const total = state.lobbyPlayers.length;
    if (!total) return;
    const ready = state.lobbyPlayers.filter((p) => p.ready).length;
    if (ready / total > 0.5) {
      if (typeof opts.onPlay === 'function') opts.onPlay();
    }
  }

  function findRoomByHash(raw) {
    const h = String(raw || '')
      .trim()
      .replace(/^#/, '')
      .toUpperCase();
    if (!h) return null;
    const pools = MOCK_JOIN.concat(MOCK_ALONE);
    for (let i = 0; i < pools.length; i++) {
      if (pools[i].hostHash && String(pools[i].hostHash).toUpperCase() === h) {
        return pools[i];
      }
    }
    return null;
  }

  // Events
  nameInput.addEventListener('input', () => {
    state.playerName = String(nameInput.value || 'Player').slice(0, 24);
    badgeName.textContent = state.playerName;
    if (opts.onNameChange) opts.onNameChange(state.playerName);
  });

  btnAlone.addEventListener('click', async () => {
    playUiSelect();
    const rows = await loadAloneRows();
    state.joinRooms = state.joinRooms || [];
    openBrowser('alone', 'YOU.ALONE', rows.length ? rows : MOCK_ALONE);
  });
  btnJoin.addEventListener('click', async () => {
    playUiSelect();
    const rows = await loadJoinRows();
    openBrowser(
      'join',
      'EVERY_ONE.PEOPLE',
      rows.length ? rows : MOCK_JOIN,
      rows[0] && rows[0].id
    );
    if (!rows.length) {
      hashStatus.textContent = state.offline
        ? 'Server offline — no live rooms. HOST ROOM falls back to local lobby.'
        : 'No live rooms yet — HOST ROOM creates one.';
    }
  });

  skinTab.addEventListener('click', () => {
    state.skinOpen = !state.skinOpen;
    skinDrawer.classList.toggle('is-open', state.skinOpen);
  });

  btnMute.addEventListener('click', () => {
    state.audioMuted = !state.audioMuted;
    btnMute.textContent = state.audioMuted ? 'MUTED' : 'AUDIO';
    if (opts.onAudioToggle) opts.onAudioToggle(state.audioMuted);
  });

  async function submitHash() {
    const code = cleanCode(hashInput.value);
    if (!code) {
      hashStatus.textContent = 'Type a Room Code (from the Host), then Join';
      return;
    }
    const joined = await joinOnlineRoom(code);
    if (joined) return;
    if (!state.offline) return;

    // Offline fallback: mock hash lookup so the local UI still works.
    const hit = findRoomByHash(code);
    if (!hit) {
      hashStatus.textContent = 'Server offline — no local room for ' + code;
      openBrowser('join', 'EVERY_ONE.PEOPLE', MOCK_JOIN);
      return;
    }
    hashStatus.textContent = 'Offline mock room → ' + hit.name;
    openBrowser('join', 'EVERY_ONE.PEOPLE', MOCK_JOIN, hit.id);
  }

  hashInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      submitHash();
    }
  });

  btnEditor.addEventListener('click', () => {
    if (typeof opts.onEditor === 'function') opts.onEditor();
  });

  function syncSettingsPanel() {
    settingsNameInput.value = nameInput.value;
    settingsAudioBtn.textContent = btnMute.textContent;
  }

  btnSettings.addEventListener('click', () => {
    settingsPanel.hidden = !settingsPanel.hidden;
    if (!settingsPanel.hidden) {
      syncSettingsPanel();
      settingsNameInput.focus();
      settingsNameInput.select();
    }
  });

  settingsCloseBtn.addEventListener('click', () => {
    settingsPanel.hidden = true;
  });

  settingsNameInput.addEventListener('input', () => {
    nameInput.value = settingsNameInput.value;
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
  });

  settingsAudioBtn.addEventListener('click', () => {
    btnMute.click();
    settingsAudioBtn.textContent = btnMute.textContent;
  });

  for (let c = 0; c < cols.length; c++) {
    const th = headRow.children[c];
    th.addEventListener('click', () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) state.sortDir *= -1;
      else {
        state.sortKey = key;
        state.sortDir = 1;
      }
      renderTable();
    });
  }

  btnMag.addEventListener('click', () => {
    state.previewMode = state.previewMode === 'text' ? 'image' : 'text';
    renderPreview();
  });

  btnConfirm.addEventListener('click', () => {
    const r = selectedRoom();
    if (!r) return;
    if (state.mode === 'join') {
      joinOnlineRoom(r.code || r.hostHash || r.id, r);
      return;
    }
    enterLobby(r);
  });

  btnHostRoom.addEventListener('click', () => {
    const r = selectedRoom();
    if (r) createOnlineRoom(r);
  });

  btnBrowserBack.addEventListener('click', () => showScreen('menu'));
  btnLobbyBack.addEventListener('click', () => {
    if (state.online) leaveOnlineRoom('Left the room');
    showScreen('browser');
    if (state.mode === 'join') {
      loadJoinRows().then((rows) => {
        if (state.screen === 'browser' && state.mode === 'join') {
          openBrowser('join', 'EVERY_ONE.PEOPLE', rows, state.selectedId);
        }
      });
    }
  });

  btnPlay.addEventListener('click', () => {
    if (state.online) {
      if (state.isHost) startOnlineRoom();
      else toggleOnlineReady();
      return;
    }
    const self = state.lobbyPlayers.find((p) => p.isSelf);
    if (self) self.ready = !self.ready;
    renderLobby();
    maybeLaunch();
  });

  function mountShell() {
    mount.replaceChildren();
    mount.appendChild(root);
    // Hide legacy overlays — shell owns inputs
    const overlays = document.querySelector('.main-menu-overlays');
    if (overlays) overlays.style.display = 'none';
    showScreen('menu');
    renderTable();
    renderPreview();
  }

  return {
    mount: mountShell,
    root,
    getPlayerName() {
      return state.playerName || 'Player';
    },
    setPlayerName(name) {
      state.playerName = String(name || 'Player').slice(0, 24);
      nameInput.value = state.playerName;
      badgeName.textContent = state.playerName;
    },
    getWorldPick() {
      const m = state.lobbyMap || selectedRoom();
      return (m && m.worldPick) || 'flat';
    },
    getSelectedRoom() {
      return state.lobbyMap || selectedRoom();
    },
    gameModeFromPick() {
      const m = state.lobbyMap || selectedRoom();
      return (m && m.gameMode) || 'FLAT_SURVIVAL';
    },
    getSkinId() {
      return 'Skin_Default_1';
    },
    getJoinText() {
      return String(hashInput.value || '');
    },
    getRoomConnection() {
      return connectionInfo();
    },
    isOnlineRoom() {
      return !!state.online;
    },
    leaveRoom() {
      leaveOnlineRoom('Left the room');
    },
    refreshJoinRooms() {
      return loadJoinRows();
    },
    setRoomCode(code) {
      hashInput.value = String(code || '').slice(0, 32);
    },
    getAudioMuted() {
      return state.audioMuted;
    },
  };
}
