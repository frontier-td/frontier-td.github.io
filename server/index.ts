// FRONTIER authoritative multiplayer server.
// Standalone process: the web app always runs from https://frontier-td.github.io/ (or the local Vite dev server)
// and connects here over WebSocket. This server has no static hosting responsibilities.
//
// Run with: npm run server        (bundles this file to server/dist/server.mjs and starts it)
// Environment:
//   PORT      listening port (default 8787)
//   HOST      bind address (default 0.0.0.0)
//   TLS_CERT  optional PEM certificate path to serve wss:// directly
//   TLS_KEY   optional PEM private key path (required with TLS_CERT)

import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { attachWebSocketServer, type WsConnection } from './ws';
import { RoomManager } from '../src/multiplayer/authority';
import {
  DEFAULT_SERVER_PORT,
  PROTOCOL_VERSION,
  createDefaultServerConfig,
  normalizeServerConfig,
  parseClientMessage,
  type ClientMessage,
  type ServerConfig,
  type ServerMessage,
} from '../src/multiplayer/protocol';

const PORT = Number(process.env.PORT || DEFAULT_SERVER_PORT);
const HOST = process.env.HOST || '0.0.0.0';
const TICK_MS = 16;
const startedAt = Date.now();
const TLS_CERT = process.env.TLS_CERT?.trim();
const TLS_KEY = process.env.TLS_KEY?.trim();
const USE_TLS = Boolean(TLS_CERT && TLS_KEY);

const CONFIG_PATH = process.env.FRONTIER_SERVER_CONFIG?.trim() || path.resolve(process.cwd(), '.frontier-server-config.json');

function loadServerConfig(): ServerConfig {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return normalizeServerConfig(JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')));
    }
  } catch (error) {
    console.warn(`[server] Could not read ${CONFIG_PATH}; using defaults (${error instanceof Error ? error.message : String(error)}).`);
  }
  return createDefaultServerConfig();
}

function saveServerConfig(config: ServerConfig): void {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8');
  } catch (error) {
    console.warn(`[server] Could not save ${CONFIG_PATH}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD ?? '').trim() || randomBytes(3).toString('hex').toUpperCase();
const ADMIN_PASSWORD_FROM_ENV = Boolean((process.env.ADMIN_PASSWORD ?? '').trim());

const manager = new RoomManager({
  snapshotRateHz: 30,
  serverConfig: loadServerConfig(),
  adminPassword: ADMIN_PASSWORD,
  onConfigChange: saveServerConfig,
});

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

function requestHandler(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    jsonResponse(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }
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
  if (url.pathname === '/rooms') {
    jsonResponse(res, 200, { ok: true, rooms: manager.openRooms() });
    return;
  }
  if (url.pathname === '/' || url.pathname === '/ws') {
    jsonResponse(res, 200, {
      ok: true,
      service: 'FRONTIER multiplayer server',
      protocol: PROTOCOL_VERSION,
      websocket: '/ws',
      health: '/health',
      rooms: '/rooms',
      webApp: 'https://frontier-td.github.io/',
      hint: 'Open the FRONTIER web app, choose Multiplayer -> Community, and connect with this server address.',
    });
    return;
  }
  jsonResponse(res, 404, { ok: false, error: 'Not found' });
}

let server: http.Server | https.Server;
if (USE_TLS) {
  try {
    const cert = fs.readFileSync(TLS_CERT as string);
    const key = fs.readFileSync(TLS_KEY as string);
    server = https.createServer({ cert, key }, requestHandler);
  } catch (error) {
    console.error(`[server] Could not read TLS_CERT / TLS_KEY: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
} else {
  server = http.createServer(requestHandler);
}

let peerSeq = 0;

attachWebSocketServer(server as unknown as http.Server, (conn: WsConnection) => {
  const peerId = `p${++peerSeq}`;
  let joined = false;
  const send = (message: ServerMessage): void => {
    conn.send(JSON.stringify(message));
  };
  manager.registerPeer({ id: peerId, send });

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
    if (message.type.startsWith('admin')) {
      manager.handleAdminMessage(peerId, message);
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
      console.log(`[room ${result.room!.id}] ${peerId} joined lobby (${result.room!.players.size} players)`);
      return;
    }
    manager.handleClientMessage(peerId, message);
  };

  conn.onClose = () => {
    if (joined) {
      const room = manager.roomOf(peerId);
      // Hold the seat for a short reconnect grace window instead of kicking the player out.
      manager.detach(peerId);
      if (room) console.log(`[room ${room.id}] ${peerId} disconnected — seat held for reconnect`);
    } else {
      manager.disconnect(peerId);
    }
  };
});

let lastTickAt = performance.now();
const tickTimer = setInterval(() => {
  const now = performance.now();
  const elapsed = Math.max(0, Math.min(250, now - lastTickAt));
  lastTickAt = now;
  manager.tickAll(elapsed);
}, TICK_MS);
// Do not keep the process alive solely for the timer when the server has shut down.
tickTimer.unref?.();

function lanAddresses(): string[] {
  const out: string[] = [];
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const ni of list ?? []) {
        if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
      }
    }
  } catch {
    // ignore interface enumeration failures
  }
  return out;
}

server.listen(PORT, HOST, () => {
  const scheme = USE_TLS ? 'wss' : 'ws';
  console.log(`FRONTIER multiplayer server listening on ${HOST}:${PORT} (${scheme})`);
  console.log(`  WebSocket endpoint:  ${scheme}://localhost:${PORT}/ws`);
  for (const ip of lanAddresses()) {
    console.log(`  LAN endpoint:        ${scheme}://${ip}:${PORT}/ws   (address to enter: ${ip}:${PORT} or ${scheme}://${ip}:${PORT}/ws)`);
  }
  console.log(`  Health / open rooms: http://localhost:${PORT}/health  ·  http://localhost:${PORT}/rooms`);
  console.log('  Web app:             https://frontier-td.github.io/  (Multiplayer -> Community)');
  console.log('  Server settings:     open the web app -> Server -> log in with the admin password');
  console.log(`  Admin password:      ${ADMIN_PASSWORD_FROM_ENV ? 'from ADMIN_PASSWORD env' : ADMIN_PASSWORD}${ADMIN_PASSWORD_FROM_ENV ? '' : '  (temporary — set ADMIN_PASSWORD to keep it stable)'}`);
  console.log(`  Server config file:  ${CONFIG_PATH}`);
  if (!USE_TLS) {
    console.log('  Note: HTTPS pages require wss://. For direct TLS set TLS_CERT and TLS_KEY, or run a TLS tunnel/reverse proxy in front of this server.');
  }
});

function shutdown(): void {
  clearInterval(tickTimer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
