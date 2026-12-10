/**
 * REST client for the TheDDOS game server (server/server.mjs).
 *
 * Defaults to the page origin (the Node server also serves the static site).
 * Override without code changes:
 *   localStorage.setItem('theddos_api_base', 'http://192.168.1.20:8080')
 * Every call throws ApiError; `err.offline === true` means the server could not
 * be reached and callers should fall back to Alone / local behaviour.
 */

export class ApiError extends Error {
  constructor(message, { status = 0, offline = false, body = null } = {}) {
    super(message || 'API error');
    this.name = 'ApiError';
    this.status = status;
    this.offline = offline;
    this.body = body;
  }
}

export function isOfflineError(err) {
  return !!(err && (err.offline === true || err.name === 'ApiError' && err.offline));
}

let cachedBase = null;
let serverOnline = false;
let lastHealthAt = 0;

export function getApiBase() {
  if (cachedBase != null) return cachedBase;
  let override = '';
  try {
    override = localStorage.getItem('theddos_api_base') || '';
  } catch (_) {}
  if (override) cachedBase = override.replace(/\/+$/, '');
  else if (typeof location !== 'undefined' && location.protocol.startsWith('http')) {
    cachedBase = location.origin;
  } else {
    cachedBase = 'http://127.0.0.1:8080';
  }
  return cachedBase;
}

export function setApiBase(base) {
  cachedBase = String(base || '').replace(/\/+$/, '') || null;
  lastHealthAt = 0;
}

export function getWsUrl(path = '/ws') {
  const base = getApiBase().replace(/^http/, 'ws').replace(/^https/, 'wss');
  return base + path;
}

export function isServerOnline() {
  return serverOnline;
}

export function markServerOffline() {
  serverOnline = false;
}

function roomPath(roomCode, action) {
  const code = encodeURIComponent(String(roomCode || '').trim().toUpperCase());
  return `/api/rooms/${code}${action ? '/' + action : ''}`;
}

async function request(path, { method = 'GET', body = undefined, timeout = 8000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(getApiBase() + path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      cache: 'no-store',
      credentials: 'omit',
    });
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (_) {
        data = { raw: text };
      }
    }
    if (!res.ok) {
      throw new ApiError((data && data.error) || 'HTTP ' + res.status, {
        status: res.status,
        body: data,
      });
    }
    serverOnline = true;
    lastHealthAt = Date.now();
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    serverOnline = false;
    throw new ApiError('Server unreachable', { offline: true });
  } finally {
    clearTimeout(timer);
  }
}

export async function apiHealth({ force = false } = {}) {
  if (!force && lastHealthAt && Date.now() - lastHealthAt < 5000) {
    return { ok: true, cached: true };
  }
  return request('/api/health', { timeout: 2500 });
}

export async function apiMapsAlone() {
  const data = await request('/api/maps/alone');
  return Array.isArray(data && data.maps) ? data.maps : [];
}

export async function apiListRooms() {
  const data = await request('/api/rooms');
  return Array.isArray(data && data.rooms) ? data.rooms : [];
}

export async function apiCreateRoom({ clientId, hostName, map, maxPlayers = 7, code } = {}) {
  return request('/api/rooms', {
    method: 'POST',
    body: { clientId, hostName, map, maxPlayers, code },
  });
}

export async function apiGetRoom(roomCode) {
  return request(roomPath(roomCode));
}

export async function apiJoinRoom(roomCode, { clientId, name } = {}) {
  return request(roomPath(roomCode, 'join'), {
    method: 'POST',
    body: { clientId, name },
  });
}

export async function apiLeaveRoom(roomCode, { clientId } = {}) {
  return request(roomPath(roomCode, 'leave'), {
    method: 'POST',
    body: { clientId },
  });
}

export async function apiKickRoom(roomCode, { clientId, targetId } = {}) {
  return request(roomPath(roomCode, 'kick'), {
    method: 'POST',
    body: { clientId, targetId },
  });
}

export async function apiReadyRoom(roomCode, { clientId, ready } = {}) {
  return request(roomPath(roomCode, 'ready'), {
    method: 'POST',
    body: { clientId, ready: !!ready },
  });
}

export async function apiStartRoom(roomCode, { clientId } = {}) {
  return request(roomPath(roomCode, 'start'), {
    method: 'POST',
    body: { clientId },
  });
}

export async function apiLoadSave(id) {
  const data = await request('/api/saves/' + encodeURIComponent(id));
  return data && data.save;
}

export async function apiSaveSnapshot(snapshot, id) {
  return request('/api/saves', {
    method: 'POST',
    body: { id, snapshot },
    timeout: 12000,
  });
}