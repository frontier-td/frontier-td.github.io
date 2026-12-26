// FRONTIER authoritative multiplayer server.
// Run with: npm run server   (bundles this file to server/dist/server.mjs and starts it)
// Environment: PORT (default 8787), HOST (default 0.0.0.0).

import http from 'node:http';
import { attachWebSocketServer, type WsConnection } from './ws';
import { RoomManager } from '../src/multiplayer/authority';
import {
  DEFAULT_SERVER_PORT,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ClientMessage,
  type ServerMessage,
} from '../src/multiplayer/protocol';

const PORT = Number(process.env.PORT || DEFAULT_SERVER_PORT);
const HOST = process.env.HOST || '0.0.0.0';
const TICK_MS = 16;
const startedAt = Date.now();

const manager = new RoomManager({ snapshotRateHz: 20 });

function jsonResponse(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
  });
  res.end(text);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (url.pathname === '/health') {
    jsonResponse(res, 200, {
      ok: true,
      service: 'frontier-multiplayer',
      protocol: PROTOCOL_VERSION,
      uptimeMs: Date.now() - startedAt,
      rooms: manager.stats(),
    });
    return;
  }
  if (url.pathname === '/' || url.pathname === '/ws') {
    jsonResponse(res, 200, {
      service: 'FRONTIER multiplayer server',
      protocol: PROTOCOL_VERSION,
      websocket: '/ws',
      health: '/health',
      hint: 'Open FRONTIER, choose Multiplayer -> Community, then host or join a room.',
    });
    return;
  }
  jsonResponse(res, 404, { ok: false, error: 'Not found' });
});

let peerSeq = 0;

attachWebSocketServer(server, (conn: WsConnection) => {
  const peerId = `p${++peerSeq}`;
  let joined = false;
  const send = (message: ServerMessage): void => {
    conn.send(JSON.stringify(message));
  };
  manager.registerPeer({ id: peerId, send });
  send({
    type: 'error',
    code: 'hello',
    message: `FRONTIER multiplayer v${PROTOCOL_VERSION} — send join with roomId or create rules`,
  });

  conn.onMessage = (text: string) => {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      send({ type: 'error', code: 'bad_json', message: 'Malformed JSON message' });
      return;
    }
    const message: ClientMessage | null = parseClientMessage(raw);
    if (!message) {
      send({ type: 'error', code: 'bad_message', message: 'Malformed or unsupported message' });
      return;
    }
    if (!joined) {
      if (message.type !== 'join') {
        send({ type: 'error', code: 'join_required', message: 'Send a join message first', fatal: true });
        return;
      }
      const result = manager.connect({ id: peerId, send }, message);
      if (!result.ok) {
        send({ type: 'error', code: result.code ?? 'join_failed', message: result.reason ?? 'Could not join room', fatal: true });
        setTimeout(() => conn.close(1008, result.reason ?? 'join failed'), 40);
        return;
      }
      joined = true;
      console.log(`[room ${result.room!.id}] ${peerId} joined (${result.room!.players.size} players)`);
      return;
    }
    manager.handleClientMessage(peerId, message);
  };

  conn.onClose = () => {
    manager.disconnect(peerId);
    if (joined) console.log(`[server] ${peerId} disconnected`);
  };
});

const tickTimer = setInterval(() => manager.tickAll(TICK_MS), TICK_MS);
// Do not keep the process alive solely for the timer when the HTTP server has shut down.
tickTimer.unref?.();

server.listen(PORT, HOST, () => {
  console.log(`FRONTIER multiplayer server listening on ws://localhost:${PORT}/ws (health: http://localhost:${PORT}/health)`);
});

function shutdown(): void {
  clearInterval(tickTimer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
