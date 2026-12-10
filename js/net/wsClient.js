/**
 * WebSocket client for room lobby + Host-authority sync (server/server.mjs /ws).
 *
 * Usage:
 *   const sock = createRoomSocket({
 *     roomCode, clientId, name,
 *     onMessage: (msg) => {...},
 *     onStatus: (status, detail) => {...},
 *   });
 *   sock.send({ type: 'ready', ready: true });
 *   sock.close();
 *
 * Reconnects with capped exponential backoff unless close() was called.
 * Messages are plain JSON objects (server protocol: hello/room/start/action/
 * snapshot/kicked/room-closed/ready).
 */
import { getWsUrl, markServerOffline } from './apiClient.js';

export function createRoomSocket(options = {}) {
  const roomCode = String(options.roomCode || '').trim().toUpperCase();
  const clientId = String(options.clientId || '');
  const name = String(options.name || 'Player').slice(0, 24);
  const onMessage = typeof options.onMessage === 'function' ? options.onMessage : () => {};
  const onStatus = typeof options.onStatus === 'function' ? options.onStatus : () => {};
  const autoReconnect = options.autoReconnect !== false;

  let socket = null;
  let closedByUser = false;
  let attempt = 0;
  let reconnectTimer = 0;
  let pingTimer = 0;
  let status = 'idle';

  function setStatus(next, detail) {
    status = next;
    if (next === 'offline') markServerOffline();
    try {
      onStatus(next, detail);
    } catch (_) {}
  }

  function buildUrl() {
    const q = new URLSearchParams();
    if (roomCode) q.set('room', roomCode);
    if (clientId) q.set('clientId', clientId);
    if (name) q.set('name', name);
    return getWsUrl('/ws') + (q.toString() ? '?' + q.toString() : '');
  }

  function scheduleReconnect() {
    if (!autoReconnect || closedByUser) return;
    attempt += 1;
    const delay = Math.min(8000, 500 * Math.pow(2, Math.min(attempt, 4)));
    setStatus('reconnecting', { attempt, delay });
    reconnectTimer = setTimeout(() => connect(), delay);
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        send({ type: 'ping' });
      }
    }, 20000);
  }

  function stopPing() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = 0;
    }
  }

  function connect() {
    if (closedByUser) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    setStatus('connecting');
    let ws;
    try {
      ws = new WebSocket(buildUrl());
    } catch (err) {
      setStatus('offline', err);
      scheduleReconnect();
      return;
    }
    socket = ws;

    ws.onopen = () => {
      attempt = 0;
      setStatus('open');
      startPing();
      // The URL already attaches us; hello keeps the roster in sync on reconnect.
      if (roomCode && clientId) send({ type: 'hello', room: roomCode, clientId, name });
    };

    ws.onmessage = (ev) => {
      let msg = null;
      try {
        msg = JSON.parse(ev.data);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ping') {
        // Keep transport alive; server expects nothing back for its ws ping.
        return;
      }
      if (msg.type === 'hello-ok' && msg.room) attempt = 0;
      try {
        onMessage(msg);
      } catch (err) {
        console.warn('[ws] message handler failed', err);
      }
    };

    ws.onerror = () => {
      setStatus('error');
    };

    ws.onclose = () => {
      stopPing();
      socket = null;
      if (closedByUser) {
        setStatus('closed');
        return;
      }
      setStatus('closed');
      scheduleReconnect();
    };
  }

  function send(obj) {
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(obj));
      return true;
    } catch (_) {
      return false;
    }
  }

  function close() {
    closedByUser = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = 0;
    }
    stopPing();
    if (socket) {
      try {
        socket.close(1000, 'leaving');
      } catch (_) {}
      socket = null;
    }
    setStatus('closed');
  }

  connect();

  return {
    send,
    close,
    isOpen() {
      return !!(socket && socket.readyState === WebSocket.OPEN);
    },
    getStatus() {
      return status;
    },
  };
}