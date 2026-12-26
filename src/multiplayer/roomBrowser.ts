// Client helper for discovering open pre-game lobbies on a FRONTIER server.
// The standalone server already exposes GET /rooms (same origin as the WebSocket
// endpoint), so the Direct Connection browser can scan a server without joining it.

import { normalizeServerUrl } from './protocol';

export interface OpenRoom {
  id: string;
  name: string;
  players: number;
  maxPlayers: number;
  minLevel: number;
  host: string | null;
  status: string;
  createdAt: number;
  enabledMods: string[];
  speed: number;
}

export type RoomScanErrorCode = 'invalid_address' | 'timeout' | 'network' | 'http' | 'invalid_response';

export class RoomScanError extends Error {
  readonly code: RoomScanErrorCode;

  constructor(code: RoomScanErrorCode, message: string) {
    super(message);
    this.name = 'RoomScanError';
    this.code = code;
  }
}

export interface RoomScanOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface RoomScanResult {
  endpoint: string;
  rooms: OpenRoom[];
}

const DEFAULT_SCAN_TIMEOUT_MS = 8000;

function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

/** Converts a WS server address into the HTTP(S) URL of its `/rooms` endpoint. */
export function roomsEndpointForServer(serverAddress: string): string | null {
  const socketUrl = normalizeServerUrl(serverAddress);
  if (!socketUrl) return null;
  try {
    const url = new URL(socketUrl);
    url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    url.pathname = '/rooms';
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/** Validates and clamps the `/rooms` JSON payload before it reaches the UI. */
export function parseOpenRooms(raw: unknown): OpenRoom[] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
  const payload = raw as Record<string, unknown>;
  if (!Array.isArray(payload.rooms)) return [];

  const rooms: OpenRoom[] = [];
  const seen = new Set<string>();
  for (const item of payload.rooms) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const room = item as Record<string, unknown>;
    const id = cleanText(room.id, 64);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const maxPlayers = boundedInt(room.maxPlayers, 8, 1, 8);
    const rawStatus = cleanText(room.status, 24);
    rooms.push({
      id,
      name: cleanText(room.name, 40) || `Lobby ${id}`,
      players: boundedInt(room.players, 0, 0, maxPlayers),
      maxPlayers,
      minLevel: boundedInt(room.minLevel, 0, 0, 999),
      host: cleanText(room.host, 24) || null,
      status: room.phase === 'lobby' ? 'lobby' : rawStatus || 'lobby',
      createdAt: boundedInt(room.createdAt, 0, 0, Number.MAX_SAFE_INTEGER),
      enabledMods: Array.isArray(room.enabledMods)
        ? room.enabledMods.filter((mod): mod is string => typeof mod === 'string' && mod.trim().length > 0).slice(0, 32).map((mod) => mod.trim())
        : [],
      speed: boundedInt(room.speed, 1, 1, 3),
    });
  }
  return rooms;
}

/** Fetches and parses the list of open lobbies from a FRONTIER server. */
export async function scanOpenRooms(serverAddress: string, options: RoomScanOptions = {}): Promise<RoomScanResult> {
  const endpoint = roomsEndpointForServer(serverAddress);
  if (!endpoint) {
    throw new RoomScanError(
      'invalid_address',
      'Enter a valid server address, for example 192.168.1.20:8787 or wss://your-server.trycloudflare.com.',
    );
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new RoomScanError('network', 'This browser cannot scan servers. Open the game in a modern browser and try again.');
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_SCAN_TIMEOUT_MS;
  const controller = new AbortController();
  const abortFromCaller = (): void => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', abortFromCaller, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new RoomScanError('http', `Server replied with HTTP ${response.status}. Check that the address is a FRONTIER game server.`);
    }

    let raw: unknown;
    try {
      raw = await response.json();
    } catch {
      throw new RoomScanError('invalid_response', 'That server did not return a FRONTIER room list. Check the address and try again.');
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray((raw as { rooms?: unknown }).rooms)) {
      throw new RoomScanError('invalid_response', 'That server did not return a FRONTIER room list. Check the address and try again.');
    }
    return { endpoint, rooms: parseOpenRooms(raw) };
  } catch (error) {
    if (error instanceof RoomScanError) throw error;
    if (controller.signal.aborted) {
      const seconds = Math.max(1, Math.round(timeoutMs / 1000));
      throw new RoomScanError('timeout', `Scanning took longer than ${seconds}s. Check the server address and try again.`);
    }
    throw new RoomScanError(
      'network',
      'Could not reach that server. Check the address, make sure the server is running, and use a wss:// address when this page is on HTTPS.',
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abortFromCaller);
  }
}
