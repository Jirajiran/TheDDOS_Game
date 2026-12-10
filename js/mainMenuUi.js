/**
 * Main menu — thin bridge over the DOM shell (js/ui/shell/menuShell.js).
 *
 * No SVG / CreateJS artwork: the shell builds real HTML panels
 * (Alone / Join Room / Settings / Editor, player name, room code, roster)
 * whose buttons fire ordinary DOM events into the opts callbacks.
 * This file only adapts that shell to the API app.js already calls.
 */
import { createMenuShell } from './ui/shell/menuShell.js';
import { clampPlayableMenuSkinId } from './view/unitVisual.js';

export function createMainMenuUi(opts) {
  const mount = opts.mount;
  const state = {
    ready: false,
    svgRoot: null, // kept for callers that probe it (app.js skin-preview gate)
    playerName: 'Player',
    roomCode: '',
    skinId: 'Skin_Default_1',
    selectedRoom: null,
  };
  let shell = null;

  async function mountSvg() {
    if (!mount) throw new Error('mainMenuUi: missing mount');
    if (!shell) {
      shell = createMenuShell({
        mount,
        onPlay: () => opts.onPlay && opts.onPlay(),
        onEditor: () => (opts.onLink ? opts.onLink() : (window.location.href = 'editor.html')),
        onNameChange: (name) => {
          state.playerName = name;
          if (opts.nameInput) opts.nameInput.value = name;
          if (opts.onNameChange) opts.onNameChange(name);
        },
        onAudioToggle: (muted) => opts.onAudioToggle && opts.onAudioToggle(muted),
        onRoomState: (info) => opts.onRoomState && opts.onRoomState(info),
        onRemoteActions: (actions, from) => opts.onRemoteActions && opts.onRemoteActions(actions, from),
        onSnapshot: (s) => opts.onSnapshot && opts.onSnapshot(s),
        onSocketStatus: (s, d) => opts.onSocketStatus && opts.onSocketStatus(s, d),
      });
    }
    shell.mount();
    if (opts.nameInput && opts.nameInput.value) shell.setPlayerName(opts.nameInput.value);
    state.ready = true;
    return true;
  }

  return {
    state,
    mountSvg,
    mountDom: mountSvg,
    /** DOM shell needs no layout pass. */
    applyAll() {},
    layoutInputs() {},
    syncRoster() { /* shell re-renders roster on its own state changes */ },
    playEnterTween() {},
    gameModeFromPick() { return shell ? shell.gameModeFromPick() : 'FLAT_SURVIVAL'; },
    getSelectedRoom() {
      const room = shell ? shell.getSelectedRoom() : null;
      if (room) state.selectedRoom = room;
      return room || state.selectedRoom;
    },
    getPlayerName() { return shell ? shell.getPlayerName() : state.playerName; },
    getPlaySession() { return 'alone'; },
    getWorldPick() { return shell ? shell.getWorldPick() : 'flat'; },
    getSkinId() { return clampPlayableMenuSkinId(shell ? shell.getSkinId() : state.skinId); },
    getJoinText() { return shell ? shell.getJoinText() : ''; },
    getRoomConnection() {
      return shell && shell.getRoomConnection
        ? shell.getRoomConnection()
        : { roomCode: state.roomCode || '', online: false, isHost: true, room: null, socket: null };
    },
    isOnlineRoom() { return !!(shell && shell.isOnlineRoom && shell.isOnlineRoom()); },
    setRoomCode(code) {
      state.roomCode = String(code || '');
      if (shell) shell.setRoomCode(code);
    },
    setPlayerName(name) {
      state.playerName = String(name || 'Player').slice(0, 24);
      if (shell) shell.setPlayerName(state.playerName);
      if (opts.nameInput) opts.nameInput.value = state.playerName;
    },
    isReady() { return state.ready; },
  };
}
