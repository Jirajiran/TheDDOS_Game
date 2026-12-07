/**
 * DOM menu shell mock (XP crimson).
 * UI flow only — preserves play/editor bridges via callbacks.
 * Skin drawer = visual mock (no real skin system).
 * Hash join → Mode Browser / host jump only when a room exists.
 */

import { playUiClick, playUiSelect } from '../../audio/sfx.js';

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
  const bottomRight = el('div', 'shell-bottom-right');
  bottomRight.appendChild(btnEditor);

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
  browserNav.appendChild(btnBrowserBack);
  browserNav.appendChild(el('div', '', ''));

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
    btnConfirm.textContent = r.name;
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
    renderTable();
    renderPreview();
    showScreen('browser');
  }

  function buildLobbyPlayers(map) {
    const selfName = state.playerName || 'Player';
    const list = [
      { id: 'self', name: selfName, team: 1, ready: false, isHost: true, isSelf: true },
      { id: 'bot_a', name: 'MockAlly', team: 1, ready: false, isHost: false, isSelf: false },
      { id: 'bot_b', name: 'MockRival', team: 2, ready: false, isHost: false, isSelf: false },
    ];
    if (state.mode === 'alone') {
      return [list[0]];
    }
    return list;
  }

  function renderLobby() {
    const map = state.lobbyMap;
    lobbyHeader.textContent = (map && map.name) || state.browserTitle || 'LOBBY';
    lobbyInfoBody.textContent =
      (map && map.lore) ||
      'Pre-match lobby. Toggle PLAY to ready. Match starts when ready > 50%.';
    rosterList.replaceChildren();
    for (let i = 0; i < state.lobbyPlayers.length; i++) {
      const p = state.lobbyPlayers[i];
      const li = el('li', '');
      li.appendChild(el('span', '', String(i + 1)));
      li.appendChild(el('span', '', p.name + (p.isHost ? ' · HOST' : '')));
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
      const dot = el('span', 'shell-ready-dot' + (p.ready ? ' is-on' : ''));
      li.appendChild(dot);
      rosterList.appendChild(li);
    }
    debugRow.replaceChildren();
    debugRow.appendChild(el('span', '', 'Debug ready:'));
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
    const readyCount = state.lobbyPlayers.filter((p) => p.ready).length;
    const total = Math.max(1, state.lobbyPlayers.length);
    btnPlay.textContent =
      'PLAY · ' + readyCount + '/' + total + (readyCount / total > 0.5 ? ' · GO' : '');
  }

  function enterLobby(map) {
    state.lobbyMap = map;
    state.lobbyPlayers = buildLobbyPlayers(map);
    // Alone: self starts not ready — user clicks PLAY
    renderLobby();
    showScreen('lobby');
  }

  function maybeLaunch() {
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

  btnAlone.addEventListener('click', () => {
    playUiSelect();
    fetch('data/folder1/alone_list.json')
      .then((res) => res.json())
      .then((list) => {
        const rows = Array.isArray(list)
          ? list.map((row, i) => ({
              id: row.id || 'alone_' + i,
              no: row.index != null ? row.index : i + 1,
              name: row.name || row.id || 'Map',
              max: row.maxroom != null ? row.maxroom : 1,
              n: row.currentroom != null ? row.currentroom : 0,
              lore: row.lore || '',
              gameMode: row.gameMode || 'FLAT_SURVIVAL',
              worldPick: row.worldPick || 'flat',
              mapFile: row.mapFile || row.map || '',
              type: row.type || 'FLATLAND',
            }))
          : MOCK_ALONE;
        openBrowser('alone', 'YOU.ALONE', rows.length ? rows : MOCK_ALONE);
      })
      .catch(() => openBrowser('alone', 'YOU.ALONE', MOCK_ALONE));
  });
  btnJoin.addEventListener('click', () => {
    openBrowser('join', 'EVERY_ONE.PEOPLE', MOCK_JOIN);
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

  function submitHash() {
    const hit = findRoomByHash(hashInput.value);
    if (!hit) {
      hashStatus.textContent =
        'Hash inactive — no live room. (Rooms are not auto-created on menu entry.)';
      // Still open join browser so user can pick a listed room.
      openBrowser('join', 'EVERY_ONE.PEOPLE', MOCK_JOIN);
      return;
    }
    hashStatus.textContent = 'Room found → Mode Browser (host: ' + hit.name + ')';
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
    if (r) enterLobby(r);
  });

  btnBrowserBack.addEventListener('click', () => showScreen('menu'));
  btnLobbyBack.addEventListener('click', () => showScreen('browser'));

  btnPlay.addEventListener('click', () => {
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
    setRoomCode(code) {
      hashInput.value = String(code || '').slice(0, 32);
    },
    getAudioMuted() {
      return state.audioMuted;
    },
  };
}
