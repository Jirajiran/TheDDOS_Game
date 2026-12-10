/**
 * TheDDOS game server — static files (no-store) + REST rooms/saves + WebSocket.
 *
 * Dependency-free: only Node.js built-ins, so `node server/server.mjs` works
 * without `npm install`. Replaces serve_nocache.py for online play while the
 * Python script can still be used for a pure static fallback.
 *
 * Endpoints:
 *   GET    /api/health
 *   GET    /api/maps/alone
 *   GET    /api/rooms
 *   POST   /api/rooms
 *   GET    /api/rooms/:code
 *   POST   /api/rooms/:code/join | leave | kick | ready | start
 *   GET    /api/saves/:id
 *   POST   /api/saves
 *   WS     /ws?room=CODE&clientId=ID&name=NAME
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 8080;
const ROOM_TTL_MS = 30 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.fla': 'application/octet-stream',
  '.bat': 'text/plain; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
};

const SAVE_DIR = path.join(ROOT, 'data', 'saves');

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store, max-age=0',
    Pragma: 'no-cache',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  });
  if (res.req && res.req.method === 'HEAD') res.end();
  else res.end(payload);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (err) {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function safeReadJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function isInsideRoot(target) {
  const rel = path.relative(ROOT, target);
  // rel === '' means target === ROOT (allowed); anything else must stay inside.
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname || '/');
  if (rel.endsWith('/')) rel += 'index.html';
  const target = path.resolve(ROOT, '.' + rel);
  if (!isInsideRoot(target)) return json(res, 403, { ok: false, error: 'forbidden' });
  let stat;
  try {
    stat = fs.statSync(target);
  } catch (_) {
    return json(res, 404, { ok: false, error: 'not found' });
  }
  if (stat.isDirectory()) return serveStatic(req, res, rel.replace(/\/?$/, '/') + 'index.html');
  const ext = path.extname(target).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-store, max-age=0',
    Pragma: 'no-cache',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(target).pipe(res);
}

// ————————————————————————————————— Rooms —————————————————————————————————

/** @type {Map<string, Room>} */
const rooms = new Map();
/** @type {Set<WsClient>} */
const wsClients = new Set();

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function generateRoomCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const bytes = crypto.randomBytes(7);
    let code = '';
    for (let i = 0; i < 7; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
  return 'ROOM' + Date.now().toString(36).toUpperCase().slice(-4);
}

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function loadMapMeta(ref) {
  const fallback = {
    id: 'flatland_survival',
    name: 'FlatLand Survival (Wave 1-7)',
    gameMode: 'FLAT_SURVIVAL',
    worldPick: 'flat',
    type: 'FLATLAND',
    mapFile: 'data/maps/flatland_survival.json',
    lore: '',
  };
  if (!ref) return fallback;
  if (ref.mapFile) {
    const rel = String(ref.mapFile).replace(/^\/+/, '');
    if (!rel.startsWith('data/') || !rel.endsWith('.json')) {
      return Object.assign({}, fallback, ref, { mapFile: fallback.mapFile });
    }
    const full = path.resolve(ROOT, rel);
    if (isInsideRoot(full)) {
      const data = safeReadJson(full);
      if (data) return Object.assign({}, data, ref, { mapFile: rel });
    }
    return Object.assign({}, fallback, ref);
  }
  return Object.assign({}, fallback, ref);
}

function publicRoom(room) {
  if (!room) return null;
  return {
    code: room.code,
    status: room.status,
    hostClientId: room.hostClientId,
    hostName: room.hostName,
    maxPlayers: room.maxPlayers,
    map: room.map,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      slot: p.slot,
      ready: !!p.ready,
      isHost: p.id === room.hostClientId,
      connected: p.connected !== false,
    })),
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
  };
}

function roomSummary(room) {
  const r = publicRoom(room);
  return {
    code: r.code,
    id: r.code,
    name: (r.map && r.map.name) || r.code,
    map: r.map,
    status: r.status,
    players: r.players.filter((p) => p.connected).length,
    n: r.players.filter((p) => p.connected).length,
    max: r.maxPlayers,
    ready: r.players.filter((p) => p.ready && p.connected).length,
    hostName: r.hostName,
  };
}

function touch(room) {
  room.updatedAt = Date.now();
}

function findByClient(room, clientId) {
  if (!room || !clientId) return null;
  return room.players.find((p) => p.id === clientId) || null;
}

function reindex(room) {
  room.players.forEach((p, i) => {
    p.slot = i;
  });
}

function broadcastRoom(room, message, exceptClientId) {
  const payload = JSON.stringify(message);
  for (const client of wsClients) {
    if (!client.roomCode || client.roomCode !== room.code) continue;
    if (exceptClientId && client.clientId === exceptClientId) continue;
    wsSend(client, payload);
  }
}

function closeRoom(code, reason) {
  const room = rooms.get(code);
  if (!room) return;
  rooms.delete(code);
  broadcastRoom(room, {
    type: 'room-closed',
    roomCode: code,
    reason: reason || 'closed',
  });
}

function getRoomOr404(res, code) {
  const room = rooms.get(normalizeCode(code));
  if (!room) {
    json(res, 404, { ok: false, error: 'room not found', code: normalizeCode(code) });
    return null;
  }
  return room;
}

function upsertPlayer(room, clientId, name) {
  let player = findByClient(room, clientId);
  if (!player) {
    if (room.players.filter((p) => p.connected).length >= room.maxPlayers) return null;
    player = {
      id: clientId,
      name: String(name || `Guest ${room.players.length + 1}`).slice(0, 24),
      slot: room.players.length,
      ready: false,
      connected: true,
      joinedAt: Date.now(),
    };
    room.players.push(player);
  } else {
    player.connected = true;
    if (name) player.name = String(name).slice(0, 24);
  }
  reindex(room);
  touch(room);
  return player;
}

function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api, ...
  const method = req.method || 'GET';

  if (parts[1] === 'health') {
    return json(res, 200, {
      ok: true,
      server: 'TheDDOS',
      uptimeSec: Math.round(process.uptime()),
      rooms: rooms.size,
      clients: wsClients.size,
      now: Date.now(),
    });
  }

  if (parts[1] === 'maps' && parts[2] === 'alone') {
    const list = safeReadJson(path.join(ROOT, 'data', 'folder1', 'alone_list.json'));
    if (!Array.isArray(list)) return json(res, 500, { ok: false, error: 'alone_list.json unreadable' });
    const rows = list.map((row, i) => {
      const mapFile = row.mapFile || row.map || '';
      const meta = mapFile ? safeReadJson(path.resolve(ROOT, mapFile)) || {} : {};
      return Object.assign({}, meta, row, { index: row.index != null ? row.index : i + 1, mapFile });
    });
    return json(res, 200, { ok: true, maps: rows });
  }

  if (parts[1] === 'rooms') {
    const code = parts[2] ? normalizeCode(parts[2]) : '';
    const action = parts[3] ? String(parts[3]).toLowerCase() : '';

    if (method === 'GET' && !code) {
      const list = [];
      rooms.forEach((room) => list.push(roomSummary(room)));
      list.sort((a, b) => a.code.localeCompare(b.code));
      return json(res, 200, { ok: true, rooms: list });
    }

    if (method === 'POST' && !code) {
      return readBody(req)
        .then((body) => {
          const clientId = String(body.clientId || '').trim() || `anon_${crypto.randomUUID()}`;
          const hostName = String(body.hostName || body.name || 'Host').slice(0, 24);
          const map = loadMapMeta(body.map || body.roomData || { mapFile: body.mapFile });
          const codeValue = body.code ? normalizeCode(body.code) : generateRoomCode();
          if (rooms.has(codeValue)) {
            return json(res, 409, { ok: false, error: 'room code already active', code: codeValue });
          }
          const room = {
            code: codeValue,
            status: 'lobby',
            hostClientId: clientId,
            hostName,
            maxPlayers: Math.max(2, Math.min(16, Number(body.maxPlayers) || 7)),
            map,
            players: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          rooms.set(codeValue, room);
          upsertPlayer(room, clientId, hostName);
          const pub = publicRoom(room);
          broadcastRoom(room, { type: 'room', room: pub });
          return json(res, 201, { ok: true, room: pub, roomCode: codeValue });
        })
        .catch((err) => json(res, 400, { ok: false, error: err.message }));
    }

    if (method === 'GET' && code) {
      const room = getRoomOr404(res, code);
      if (!room) return;
      return json(res, 200, { ok: true, room: publicRoom(room) });
    }

    if (method === 'POST' && code && action) {
      const room = getRoomOr404(res, code);
      if (!room) return;
      return readBody(req)
        .then((body) => {
          const clientId = String(body.clientId || '').trim();
          if (!clientId) return json(res, 400, { ok: false, error: 'clientId required' });

          if (action === 'join') {
            const player = upsertPlayer(room, clientId, body.name);
            if (!player) return json(res, 409, { ok: false, error: 'room full' });
            const pub = publicRoom(room);
            broadcastRoom(room, { type: 'room', room: pub, event: 'join', playerId: clientId });
            return json(res, 200, { ok: true, room: pub, isHost: room.hostClientId === clientId });
          }

          if (action === 'leave') {
            const idx = room.players.findIndex((p) => p.id === clientId);
            if (idx >= 0) room.players.splice(idx, 1);
            if (room.hostClientId === clientId) {
              closeRoom(room.code, 'host left');
              return json(res, 200, { ok: true, closed: true });
            }
            reindex(room);
            touch(room);
            const pub = publicRoom(room);
            broadcastRoom(room, { type: 'room', room: pub, event: 'leave', playerId: clientId });
            return json(res, 200, { ok: true, room: pub });
          }

          if (action === 'kick') {
            if (room.hostClientId !== clientId) {
              return json(res, 403, { ok: false, error: 'only host can kick' });
            }
            const targetId = String(body.targetId || '');
            const idx = room.players.findIndex((p) => p.id === targetId && p.id !== room.hostClientId);
            if (idx < 0) return json(res, 404, { ok: false, error: 'player not found' });
            const [kicked] = room.players.splice(idx, 1);
            reindex(room);
            touch(room);
            const pub = publicRoom(room);
            broadcastRoom(room, { type: 'kicked', room: pub, kicked: { id: kicked.id, name: kicked.name } });
            return json(res, 200, { ok: true, room: pub, kicked: { id: kicked.id, name: kicked.name } });
          }

          if (action === 'ready') {
            const player = findByClient(room, clientId);
            if (!player) return json(res, 404, { ok: false, error: 'player not in room' });
            player.ready = !!body.ready;
            touch(room);
            const pub = publicRoom(room);
            broadcastRoom(room, { type: 'room', room: pub, event: 'ready', playerId: clientId });
            return json(res, 200, { ok: true, room: pub });
          }

          if (action === 'start') {
            if (room.hostClientId !== clientId) {
              return json(res, 403, { ok: false, error: 'only host can start' });
            }
            room.status = 'playing';
            touch(room);
            const pub = publicRoom(room);
            broadcastRoom(room, { type: 'start', room: pub });
            return json(res, 200, { ok: true, room: pub });
          }

          return json(res, 400, { ok: false, error: 'unknown action' });
        })
        .catch((err) => json(res, 400, { ok: false, error: err.message }));
    }
  }

  if (parts[1] === 'saves') {
    const id = parts[2] ? decodeURIComponent(parts[2]) : '';
    if (method === 'GET' && id) {
      const snap = safeReadJson(path.join(SAVE_DIR, `${id.replace(/[^A-Za-z0-9_-]/g, '')}.json`));
      if (!snap) return json(res, 404, { ok: false, error: 'save not found' });
      return json(res, 200, { ok: true, save: snap });
    }
    if (method === 'POST') {
      return readBody(req, 16 * 1024 * 1024)
        .then((body) => {
          const saveId = String(body.id || `save_${crypto.randomUUID()}`).replace(/[^A-Za-z0-9_-]/g, '');
          const record = { id: saveId, savedAt: Date.now(), snapshot: body.snapshot || body };
          fs.mkdirSync(SAVE_DIR, { recursive: true });
          fs.writeFileSync(path.join(SAVE_DIR, `${saveId}.json`), JSON.stringify(record));
          return json(res, 201, { ok: true, id: saveId, savedAt: record.savedAt });
        })
        .catch((err) => json(res, 400, { ok: false, error: err.message }));
    }
  }

  return json(res, 404, { ok: false, error: 'unknown endpoint' });
}

// ————————————————————————————— WebSocket ——————————————————————————————

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** @typedef {{socket: import('node:net').Socket, roomCode: string, clientId: string, alive: boolean, buffer: Buffer}} WsClient */

function wsFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, data]);
}

function wsSend(client, payload, opcode = 0x1) {
  try {
    if (client.socket && !client.socket.destroyed) client.socket.write(wsFrame(payload, opcode));
  } catch (_) {
    /* socket gone */
  }
}

function parseFrames(client, onMessage, onClose) {
  let buf = client.buffer;
  while (buf.length >= 2) {
    const b0 = buf[0];
    const b1 = buf[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (buf.length < 4) break;
      len = buf.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (buf.length < 10) break;
      len = Number(buf.readBigUInt64BE(2));
      offset = 10;
    }
    const maskOffset = offset;
    if (masked) offset += 4;
    if (buf.length < offset + len) break;
    const mask = masked ? buf.subarray(maskOffset, maskOffset + 4) : null;
    let payload = Buffer.from(buf.subarray(offset, offset + len));
    if (mask) {
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    }
    buf = buf.subarray(offset + len);
    if (opcode === 0x8) {
      onClose();
      return;
    }
    if (opcode === 0x9) {
      wsSend(client, payload, 0xa);
      continue;
    }
    if (opcode === 0xa) continue;
    if (opcode === 0x1 || opcode === 0x0 || opcode === 0x2) {
      try {
        const text = payload.toString('utf8');
        if (text) onMessage(text);
      } catch (_) {
        /* ignore malformed */
      }
    }
  }
  client.buffer = buf;
}

function wsDisconnect(client, reason) {
  if (!wsClients.has(client)) return;
  wsClients.delete(client);
  const room = client.roomCode ? rooms.get(client.roomCode) : null;
  if (!room) return;
  if (room.hostClientId === client.clientId) {
    closeRoom(room.code, reason || 'host disconnected');
    return;
  }
  const player = findByClient(room, client.clientId);
  if (player) {
    player.connected = false;
    const idx = room.players.indexOf(player);
    if (idx >= 0) room.players.splice(idx, 1);
    reindex(room);
    touch(room);
    broadcastRoom(room, { type: 'room', room: publicRoom(room), event: 'leave', playerId: client.clientId });
  }
}

function handleWsMessage(client, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (_) {
    return;
  }
  if (!msg || typeof msg !== 'object') return;
  const room = client.roomCode ? rooms.get(client.roomCode) : msg.roomCode ? rooms.get(normalizeCode(msg.roomCode)) : null;

  if (msg.type === 'hello') {
    const code = normalizeCode(msg.room || msg.roomCode);
    const target = rooms.get(code);
    if (!target) {
      wsSend(client, JSON.stringify({ type: 'error', error: 'room not found', roomCode: code }));
      return;
    }
    client.roomCode = code;
    client.clientId = String(msg.clientId || client.clientId || '');
    upsertPlayer(target, client.clientId, msg.name);
    wsSend(client, JSON.stringify({ type: 'hello-ok', room: publicRoom(target) }));
    broadcastRoom(target, { type: 'room', room: publicRoom(target) });
    return;
  }

  if (!room) {
    wsSend(client, JSON.stringify({ type: 'error', error: 'not attached to a room' }));
    return;
  }

  if (msg.type === 'ready' && client.clientId) {
    const player = findByClient(room, client.clientId);
    if (player) {
      player.ready = !!msg.ready;
      touch(room);
      broadcastRoom(room, { type: 'room', room: publicRoom(room), event: 'ready', playerId: client.clientId });
    }
    return;
  }

  if (msg.type === 'action') {
    // Client action → Host only (Host Authority).
    if (room.hostClientId === client.clientId) return;
    for (const peer of wsClients) {
      if (peer.roomCode !== room.code) continue;
      if (peer.clientId !== room.hostClientId) continue;
      wsSend(
        peer,
        JSON.stringify({
          type: 'action',
          from: client.clientId,
          actions: Array.isArray(msg.actions) ? msg.actions : [],
        })
      );
    }
    return;
  }

  if (msg.type === 'snapshot') {
    // Host → every client in the room.
    if (room.hostClientId !== client.clientId) return;
    touch(room);
    broadcastRoom(
      room,
      { type: 'snapshot', snapshot: msg.snapshot, at: Date.now() },
      client.clientId
    );
    return;
  }

  if (msg.type === 'start') {
    if (room.hostClientId !== client.clientId) return;
    room.status = 'playing';
    touch(room);
    broadcastRoom(room, { type: 'start', room: publicRoom(room) });
    return;
  }

  if (msg.type === 'kick') {
    if (room.hostClientId !== client.clientId) return;
    const idx = room.players.findIndex((p) => p.id === msg.targetId);
    if (idx < 0) return;
    const [kicked] = room.players.splice(idx, 1);
    reindex(room);
    touch(room);
    broadcastRoom(room, { type: 'kicked', room: publicRoom(room), kicked: { id: kicked.id, name: kicked.name } });
    return;
  }

  if (msg.type === 'ping') {
    wsSend(client, JSON.stringify({ type: 'pong', at: Date.now() }));
  }
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || HOST}`);
  } catch (_) {
    return json(res, 400, { ok: false, error: 'bad url' });
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    });
    return res.end();
  }

  if (url.pathname.startsWith('/api/')) {
    try {
      return handleApi(req, res, url);
    } catch (err) {
      console.error('[api]', err);
      return json(res, 500, { ok: false, error: 'internal error' });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return json(res, 405, { ok: false, error: 'method not allowed' });
  }
  return serveStatic(req, res, url.pathname);
});

server.on('upgrade', (req, socket) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || HOST}`);
  } catch (_) {
    socket.destroy();
    return;
  }
  if (url.pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );

  /** @type {WsClient} */
  const client = {
    socket,
    roomCode: '',
    clientId: '',
    alive: true,
    buffer: Buffer.alloc(0),
  };
  const roomCode = normalizeCode(url.searchParams.get('room'));
  const clientId = String(url.searchParams.get('clientId') || '').slice(0, 64);
  const name = String(url.searchParams.get('name') || '').slice(0, 24);
  const room = roomCode ? rooms.get(roomCode) : null;
  if (room && clientId) {
    client.roomCode = roomCode;
    client.clientId = clientId;
    upsertPlayer(room, clientId, name);
    wsClients.add(client);
    wsSend(client, JSON.stringify({ type: 'hello-ok', room: publicRoom(room) }));
    broadcastRoom(room, { type: 'room', room: publicRoom(room) });
  } else {
    wsClients.add(client);
    client.roomCode = roomCode;
    client.clientId = clientId;
    if (roomCode) wsSend(client, JSON.stringify({ type: 'error', error: 'room not found', roomCode }));
  }

  socket.on('data', (chunk) => {
    client.buffer = client.buffer.length ? Buffer.concat([client.buffer, chunk]) : chunk;
    parseFrames(
      client,
      (text) => handleWsMessage(client, text),
      () => {
        wsSend(client, Buffer.alloc(0), 0x8);
        socket.end();
        wsDisconnect(client, 'client closed');
      }
    );
  });
  socket.on('close', () => wsDisconnect(client, 'socket closed'));
  socket.on('error', () => wsDisconnect(client, 'socket error'));
  socket.on('end', () => wsDisconnect(client, 'socket ended'));
});

const heartbeat = setInterval(() => {
  const now = Date.now();
  rooms.forEach((room) => {
    if (now - room.updatedAt > ROOM_TTL_MS) closeRoom(room.code, 'expired');
  });
  for (const client of wsClients) {
    if (client.socket.destroyed) {
      wsDisconnect(client, 'dead socket');
      continue;
    }
    try {
      client.socket.write(wsFrame(Buffer.from('{"type":"ping"}', 'utf8'), 0x9));
    } catch (_) {
      wsDisconnect(client, 'heartbeat failed');
    }
  }
}, 30000);
heartbeat.unref?.();

server.listen(PORT, HOST, () => {
  console.log(`TheDDOS server on http://${HOST}:${PORT}/`);
  console.log(`REST: /api/health · /api/rooms · /api/maps/alone · /api/saves`);
  console.log(`WS:   ws://${HOST}:${PORT}/ws?room=CODE&clientId=ID`);
  console.log('Ctrl+C to stop.');
});