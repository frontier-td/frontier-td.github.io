// Wire protocol shared by the browser client and the authoritative server.
// Every gameplay mutation crosses the boundary as a serialisable PlayerAction.

import { normalizeRules } from '../sim/rules';
import type { GameRules, SerializedSim, SimEvent, SimStatus } from '../sim/types';
import { sanitizeAction, type ActionResult, type PlayerAction } from './actions';

export const PROTOCOL_VERSION = 1;
export const DEFAULT_SERVER_PORT = 8787;
export const DEFAULT_SERVER_URL = 'ws://localhost:8787';

export interface PlayerInfo {
  id: string;
  name: string;
  host?: boolean;
}

export interface RoomCreateSpec {
  rules: GameRules;
  name?: string;
}

export type ClientMessage =
  | { type: 'join'; version: number; roomId?: string; create?: RoomCreateSpec; player?: { id?: string; name?: string } }
  | { type: 'action'; seq: number; action: PlayerAction }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'welcome'; version: number; roomId: string; playerId: string; rules: GameRules; players: PlayerInfo[]; snapshotRateHz: number }
  | { type: 'state'; tick: number; time: number; status: SimStatus; snapshot: SerializedSim; events: SimEvent[] }
  | { type: 'players'; players: PlayerInfo[] }
  | { type: 'actionResult'; seq: number; action: string; result: ActionResult }
  | { type: 'error'; code: string; message: string; fatal?: boolean }
  | { type: 'pong'; t: number };

/** Connection details the UI hands to the client session. */
export interface NetworkOptions {
  url: string;
  /** Existing room code to join; omit to host a new room. */
  roomId?: string;
  /** Rules for hosting a new room. */
  createRules?: GameRules;
  playerName?: string;
}

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

/** Snapshot of the network session, exposed to the HUD. */
export interface ConnectionInfo {
  url: string;
  roomId: string | null;
  playerId: string | null;
  status: ConnectionStatus;
  error?: string;
  players: PlayerInfo[];
}

export function isValidServerUrl(url: string): boolean {
  return /^wss?:\/\/[^\s]+$/i.test(url.trim());
}

export function sanitizeRoomCode(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  return clean.length > 0 ? clean : undefined;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Parses and validates a client→server message. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'join') {
    const version = typeof raw.version === 'number' && Number.isFinite(raw.version) ? Math.floor(raw.version) : 0;
    const roomId = sanitizeRoomCode(typeof raw.roomId === 'string' ? raw.roomId : undefined);
    let create: RoomCreateSpec | undefined;
    if (isRecord(raw.create) && isRecord(raw.create.rules)) {
      const rules = normalizeRules(raw.create.rules as Partial<GameRules>);
      create = { rules, name: typeof raw.create.name === 'string' ? raw.create.name.slice(0, 80) : undefined };
    }
    let player: { id?: string; name?: string } | undefined;
    if (isRecord(raw.player)) {
      player = {
        id: typeof raw.player.id === 'string' ? raw.player.id.slice(0, 80) : undefined,
        name: typeof raw.player.name === 'string' ? raw.player.name.trim().slice(0, 32) : undefined,
      };
    }
    return { type: 'join', version, roomId, create, player };
  }
  if (raw.type === 'action') {
    const seq = typeof raw.seq === 'number' && Number.isFinite(raw.seq) ? Math.floor(raw.seq) : -1;
    if (seq < 0) return null;
    const action = sanitizeAction(raw.action);
    return action ? { type: 'action', seq, action } : null;
  }
  if (raw.type === 'ping') {
    const t = typeof raw.t === 'number' && Number.isFinite(raw.t) ? raw.t : 0;
    return { type: 'ping', t };
  }
  return null;
}

/** Parses and validates a server→client message. */
export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'welcome') {
    if (typeof raw.roomId !== 'string' || typeof raw.playerId !== 'string' || !isRecord(raw.rules)) return null;
    const players: PlayerInfo[] = Array.isArray(raw.players)
      ? raw.players.filter(isRecord).map((p) => ({ id: String(p.id ?? ''), name: String(p.name ?? 'Player'), ...(p.host ? { host: true } : {}) }))
      : [];
    return {
      type: 'welcome',
      version: typeof raw.version === 'number' ? raw.version : 0,
      roomId: raw.roomId,
      playerId: raw.playerId,
      rules: normalizeRules(raw.rules as Partial<GameRules>),
      players,
      snapshotRateHz: typeof raw.snapshotRateHz === 'number' && raw.snapshotRateHz > 0 ? raw.snapshotRateHz : 20,
    };
  }
  if (raw.type === 'state') {
    if (!isRecord(raw.snapshot)) return null;
    const events = Array.isArray(raw.events) ? (raw.events.filter(isRecord) as unknown as SimEvent[]) : [];
    const status: SimStatus = raw.status === 'victory' || raw.status === 'defeat' ? raw.status : 'playing';
    return {
      type: 'state',
      tick: typeof raw.tick === 'number' ? raw.tick : 0,
      time: typeof raw.time === 'number' ? raw.time : 0,
      status,
      snapshot: raw.snapshot as unknown as SerializedSim,
      events,
    };
  }
  if (raw.type === 'actionResult') {
    const seq = typeof raw.seq === 'number' ? Math.floor(raw.seq) : -1;
    if (seq < 0 || !isRecord(raw.result)) return null;
    const r = raw.result;
    return {
      type: 'actionResult',
      seq,
      action: typeof raw.action === 'string' ? raw.action : 'unknown',
      result: { ...r, ok: Boolean(r.ok), ...(typeof r.reason === 'string' ? { reason: r.reason } : {}) } as ActionResult,
    };
  }
  if (raw.type === 'players') {
    const players: PlayerInfo[] = Array.isArray(raw.players)
      ? raw.players.filter(isRecord).map((p) => ({ id: String(p.id ?? ''), name: String(p.name ?? 'Player'), ...(p.host ? { host: true } : {}) }))
      : [];
    return { type: 'players', players };
  }
  if (raw.type === 'error') {
    return {
      type: 'error',
      code: typeof raw.code === 'string' ? raw.code : 'error',
      message: typeof raw.message === 'string' ? raw.message : 'Server error',
      ...(raw.fatal ? { fatal: true } : {}),
    };
  }
  if (raw.type === 'pong') {
    return { type: 'pong', t: typeof raw.t === 'number' ? raw.t : 0 };
  }
  return null;
}
