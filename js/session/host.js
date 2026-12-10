import { GameMode } from '../config.js';

/**
 * Host authority surface — Local Host now; Host Hashing (room code) later.
 *
 * Authority model (AskKeep §7 Menu + Hashing join):
 * - Host runs Game Loop, AI General, Wave, collision.
 * - Clients send Action payloads; Host broadcasts snapshots.
 * - Hashing join = people who know the room code connect to Host
 *   (not a public online lobby / matchmaking).
 * - V1: Local Host + roster UI; same-machine mock join when code matches.
 */

export function createHostSession(options = {}) {
  const mode = options.gameMode || GameMode.FLAT_SURVIVAL;
  const roomCode = options.roomCode || generateRoomCode();
  return {
    /** true = this machine is authoritative sim */
    isHost: true,
    /**
     * LOCAL = single machine (Alone / offline fallback).
     * WS = room over server/server.mjs (Host Authority: host sims, clients send
     * actions, host broadcasts snapshots).
     */
    netTransport: options.netTransport || 'LOCAL',
    /** Client id used to address this tab on the room socket. */
    clientId: options.clientId || '',
    /** True when acting as a connected guest of someone else's Host. */
    isGuest: !!options.isGuest,
    /** Remote actions received from clients, drained by hostIngestActions. */
    remoteActions: [],
    roomCode,
    gameMode: mode,
    maxPlayers: 7,
    players: [
      {
        slot: 0,
        name: options.hostName || 'Player',
        isLocal: true,
        isHost: true,
        connected: true,
      },
    ],
    friendlyFire: false,
    pathGridN: options.pathGridN || 2,
    /**
     * Code-gated join (Hashing). Not public matchmaking.
     * LOCAL: mock guest when typed code matches roomCode (roster UI / prep).
     */
    joinEnabled: true,
    joinStubMessage:
      'Host Hashing — share room code with people nearby. Not a public online lobby.',
  };
}

/** Short shareable Host Hashing code (art placeholder was 1234567). */
export function generateRoomCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  const t = Date.now();
  for (let i = 0; i < 7; i++) {
    const idx = (t * (i + 5) + i * 31) % alphabet.length;
    code += alphabet[idx];
  }
  return code;
}

export function normalizeRoomCode(code) {
  return String(code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

export function hostSetLocalName(session, name) {
  if (!session || !session.players || !session.players[0]) return;
  const n = String(name || 'Player').trim().slice(0, 24) || 'Player';
  session.players[0].name = n;
}

export function hostAddPlayer(session, opts = {}) {
  if (!session || !session.players) {
    return { ok: false, message: 'No host session' };
  }
  if (session.players.length >= (session.maxPlayers || 7)) {
    return { ok: false, message: 'Room full (max 7)' };
  }
  const slot = session.players.length;
  const player = {
    slot,
    name: String(opts.name || `Guest ${slot}`).trim().slice(0, 24) || `Guest ${slot}`,
    isLocal: !!opts.isLocal,
    isHost: false,
    connected: true,
  };
  session.players.push(player);
  return { ok: true, player, message: `${player.name} joined` };
}

/** Host kicks a non-host slot. Slot 0 (Host) cannot be kicked. */
export function hostKickPlayer(session, slot) {
  if (!session || !session.isHost || !session.players) {
    return { ok: false, message: 'Only Host can kick' };
  }
  const i = Number(slot);
  if (!Number.isFinite(i) || i <= 0) {
    return { ok: false, message: 'Cannot kick Host' };
  }
  if (i >= session.players.length) {
    return { ok: false, message: 'Player not found' };
  }
  const removed = session.players.splice(i, 1)[0];
  for (let s = 0; s < session.players.length; s++) {
    session.players[s].slot = s;
  }
  return {
    ok: true,
    message: `${removed.name} kicked`,
    player: removed,
  };
}

/**
 * Future: ingest remote Action list into Host queue.
 * V1: identity — returns local actions unchanged.
 */
export function hostIngestActions(session, localActions, remoteActions) {
  if (!session || !session.isHost) return localActions || [];
  let remote = remoteActions;
  if (remote == null && Array.isArray(session.remoteActions) && session.remoteActions.length) {
    remote = session.remoteActions.splice(0, session.remoteActions.length);
  }
  if (!remote || !remote.length) return localActions || [];
  return (localActions || []).concat(remote);
}

/** Queue Actions received from a client (WS) for the next Host tick. */
export function hostQueueRemoteActions(session, actions) {
  if (!session || !session.isHost) return 0;
  if (!Array.isArray(session.remoteActions)) session.remoteActions = [];
  if (!Array.isArray(actions) || !actions.length) return session.remoteActions.length;
  for (let i = 0; i < actions.length; i++) {
    if (actions[i] && typeof actions[i] === 'object') session.remoteActions.push(actions[i]);
  }
  // Bound the queue so a spamming client cannot grow it forever.
  if (session.remoteActions.length > 256) {
    session.remoteActions.splice(0, session.remoteActions.length - 256);
  }
  return session.remoteActions.length;
}

/**
 * Attach a live server room to the host session.
 * Host → authoritative sim; Guest → local preview sim that forwards actions.
 */
export function attachOnlineRoom(session, info = {}) {
  if (!session) return null;
  session.netTransport = 'WS';
  session.roomCode = normalizeRoomCode(info.roomCode || session.roomCode);
  session.clientId = String(info.clientId || '');
  session.isHost = info.isHost !== false;
  session.isGuest = info.isHost === false;
  if (!Array.isArray(session.remoteActions)) session.remoteActions = [];
  return session;
}

export function detachOnlineRoom(session) {
  if (!session) return;
  session.netTransport = 'LOCAL';
  session.isHost = true;
  session.isGuest = false;
  session.clientId = '';
  session.remoteActions = [];
}

/** Replace the host roster from a server room payload (players[] with names). */
export function hostSyncServerRoster(session, room) {
  if (!session || !room || !Array.isArray(room.players)) return session;
  const localName = session.players && session.players[0] ? session.players[0].name : 'Player';
  session.roomCode = normalizeRoomCode(room.code || session.roomCode);
  session.players = room.players.map((p, i) => ({
    slot: i,
    name: p.name || `Guest ${i + 1}`,
    isLocal: !!p.isHost,
    isHost: !!p.isHost,
    clientId: p.id || '',
    ready: !!p.ready,
    connected: p.connected !== false,
    isSelf: p.id === session.clientId,
  }));
  if (!session.players.length) {
    session.players = [
      {
        slot: 0,
        name: localName || 'Player',
        isLocal: true,
        isHost: session.isHost,
        connected: true,
      },
    ];
  }
  return session;
}

/**
 * Future: serialize snapshot for clients.
 * V1: returns lightweight debug summary.
 */
export function hostBuildSnapshot(match) {
  if (!match) return null;
  const player = match.pools && match.pools.units && match.playerUnitId >= 0
    ? match.pools.units[match.playerUnitId]
    : null;
  return {
    roomCode: match.host ? match.host.roomCode : '',
    waveIndex: match.waveIndex,
    phase: match.phase,
    baseHp: match.base && match.base.alive ? match.base.hp : 0,
    enemiesAlive: match.enemiesAlive,
    outcome: match.outcome,
    simTime: match.simTime != null ? match.simTime : match.time || 0,
    player: player
      ? { x: player.x, y: player.y, hp: player.hp, maxHp: player.maxHp }
      : null,
  };
}

/**
 * Join via Host Hashing code.
 * @param {object} session host session (authoritative)
 * @param {string} code typed from Input placeholder slot
 * @param {string} [joinerName] from YOUR NAME
 */
export function tryJoinRoom(session, code, joinerName) {
  if (!session) {
    return { ok: false, message: 'No host session' };
  }
  if (!session.joinEnabled) {
    return {
      ok: false,
      message: session.joinStubMessage || 'Join disabled',
    };
  }
  const want = normalizeRoomCode(code);
  const have = normalizeRoomCode(session.roomCode);
  if (!want) {
    return { ok: false, message: 'Type room code in Input, then Join' };
  }
  if (want !== have) {
    return {
      ok: false,
      message: 'Wrong code — ask the Host for their Hashing code',
    };
  }

  // WS transport: real join is performed by the menu shell through REST + WS.
  if (session.netTransport === 'WS') {
    return {
      ok: false,
      message: `Online room ${session.roomCode} — use JOIN ROOM to join by code.`,
    };
  }

  // LOCAL transport: mock guest for roster UI until Peer Hashing is wired.
  if (session.netTransport === 'LOCAL') {
    const guestName =
      String(joinerName || '').trim() &&
      String(joinerName).trim() !== session.players[0].name
        ? String(joinerName).trim()
        : `Guest ${session.players.length}`;
    return hostAddPlayer(session, {
      name: guestName,
      isLocal: false,
      isHost: false,
    });
  }

  return {
    ok: false,
    message: 'Hashing transport not ready — Local Host only',
  };
}
