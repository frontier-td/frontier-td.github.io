// Authoritative room runtime shared by the Node server and tests.
// Pure TypeScript: no Node-only imports, transport-free (peers just have send()).

import { FIXED_DT, Simulation } from '../sim/simulation';
import type { GameRules, SimEvent } from '../sim/types';
import { applyAction, type ActionResult } from './actions';
import {
  PROTOCOL_VERSION,
  parseClientMessage,
  sanitizeRoomCode,
  type ClientMessage,
  type PlayerInfo,
  type RoomCreateSpec,
  type ServerMessage,
} from './protocol';

export interface RoomPeer {
  id: string;
  name: string;
  host?: boolean;
  send(message: ServerMessage): void;
}

export interface GameRoomOptions {
  snapshotRateHz?: number;
  emptyRoomTtlMs?: number;
  now?: () => number;
}

export interface RoomStats {
  id: string;
  players: number;
  tick: number;
  wave: number;
  status: string;
  createdAt: number;
}

const DEFAULT_SNAPSHOT_RATE_HZ = 20;
const MAX_BUFFERED_EVENTS = 1500;
const MAX_STEPS_PER_TICK = 20;

export class GameRoom {
  readonly id: string;
  readonly rules: GameRules;
  readonly sim: Simulation;
  readonly players = new Map<string, RoomPeer>();
  readonly snapshotRateHz: number;
  readonly createdAt: number;
  private readonly emptyRoomTtlMs: number;
  private readonly now: () => number;
  private accumulatorMs = 0;
  private broadcastAccumulatorMs = 0;
  private pendingEvents: SimEvent[] = [];
  private dirtyBroadcast = false;
  private hostId: string | null = null;
  private emptySince: number | null = null;

  constructor(id: string, rules: GameRules, options: GameRoomOptions = {}) {
    this.id = id;
    this.rules = rules;
    this.sim = new Simulation(rules);
    this.snapshotRateHz = Math.max(1, Math.min(60, options.snapshotRateHz ?? DEFAULT_SNAPSHOT_RATE_HZ));
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? 120_000;
    this.now = options.now ?? Date.now;
    this.createdAt = this.now();
  }

  get isEmpty(): boolean {
    return this.players.size === 0;
  }

  shouldExpire(nowMs: number): boolean {
    return this.players.size === 0 && this.emptySince !== null && nowMs - this.emptySince >= this.emptyRoomTtlMs;
  }

  playerInfos(): PlayerInfo[] {
    return Array.from(this.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      ...(p.id === this.hostId ? { host: true } : {}),
    }));
  }

  addPlayer(peer: RoomPeer): void {
    this.emptySince = null;
    const isHost = this.hostId === null;
    if (isHost) this.hostId = peer.id;
    const member: RoomPeer = { ...peer, host: isHost };
    this.players.set(peer.id, member);
    const welcome: ServerMessage = {
      type: 'welcome',
      version: PROTOCOL_VERSION,
      roomId: this.id,
      playerId: peer.id,
      rules: this.sim.rules,
      players: this.playerInfos(),
      snapshotRateHz: this.snapshotRateHz,
    };
    this.sendTo(peer.id, welcome);
    // A joiner receives the current authoritative state immediately, without replaying old events.
    this.sendStateTo(peer.id, []);
    this.broadcastPlayers();
  }

  removePlayer(playerId: string): void {
    if (!this.players.delete(playerId)) return;
    if (this.hostId === playerId) {
      const next = this.players.values().next().value as RoomPeer | undefined;
      this.hostId = next ? next.id : null;
      if (next) next.host = true;
    }
    this.broadcastPlayers();
    if (this.players.size === 0) this.emptySince = this.now();
  }

  sendError(playerId: string, code: string, message: string, fatal = false): void {
    this.sendTo(playerId, { type: 'error', code, message, ...(fatal ? { fatal: true } : {}) });
  }

  private sendTo(playerId: string, message: ServerMessage): void {
    const peer = this.players.get(playerId);
    if (!peer) return;
    try {
      peer.send(message);
    } catch {
      // A broken socket must not stall the room; the server transport will disconnect it.
    }
  }

  private broadcast(message: ServerMessage): void {
    for (const peer of this.players.values()) {
      try {
        peer.send(message);
      } catch {
        // ignore per-peer transport errors
      }
    }
  }

  private broadcastPlayers(): void {
    this.broadcast({ type: 'players', players: this.playerInfos() });
  }

  private flushEvents(): void {
    const events = this.sim.drainEvents();
    if (events.length === 0) return;
    for (const ev of events) this.pendingEvents.push(ev);
    if (this.pendingEvents.length > MAX_BUFFERED_EVENTS) {
      this.pendingEvents.splice(0, this.pendingEvents.length - MAX_BUFFERED_EVENTS);
    }
  }

  private stateMessage(events: SimEvent[]): ServerMessage {
    return {
      type: 'state',
      tick: this.sim.tick,
      time: this.sim.time,
      status: this.sim.status,
      snapshot: this.sim.serialize(),
      events,
    };
  }

  private sendStateTo(playerId: string, events: SimEvent[]): void {
    this.sendTo(playerId, this.stateMessage(events));
  }

  /** Builds the state once and sends it to every connected peer; used by timers and post-action sync. */
  broadcastState(): void {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    const message = this.stateMessage(events);
    this.broadcast(message);
    this.dirtyBroadcast = false;
    this.broadcastAccumulatorMs = 0;
  }

  /** Applies one authoritative player action. Returns the ActionResult sent back to the caller. */
  applyActionFrom(playerId: string, seq: number, action: Extract<ClientMessage, { type: 'action' }>['action']): ActionResult {
    const peer = this.players.get(playerId);
    if (!peer) return { ok: false, reason: 'Not in this room' };
    const result = applyAction(this.sim, action);
    this.flushEvents();
    this.sendTo(playerId, { type: 'actionResult', seq, action: action.type, result });
    // Any action can change state (even a rejected one may follow a stale prediction), so sync promptly.
    this.dirtyBroadcast = true;
    if (result.ok) this.broadcastState();
    else {
      // Keep predictions reconciled even when the action was rejected.
      this.sendStateTo(playerId, []);
    }
    return result;
  }

  handleClientMessage(playerId: string, message: ClientMessage): void {
    if (message.type === 'action') {
      this.applyActionFrom(playerId, message.seq, message.action);
      return;
    }
    if (message.type === 'ping') {
      this.sendTo(playerId, { type: 'pong', t: message.t });
    }
  }

  tick(dtMs: number): void {
    if (this.players.size === 0) return;
    const dt = Math.max(0, Math.min(250, Number.isFinite(dtMs) ? dtMs : 0));
    this.accumulatorMs += dt;
    const stepMs = FIXED_DT * 1000;
    let steps = 0;
    // Advance only an active, non-deploying match. Simulation.update() itself guards those states.
    while (this.accumulatorMs >= stepMs && steps < MAX_STEPS_PER_TICK) {
      this.accumulatorMs -= stepMs;
      steps++;
      if (this.sim.status === 'playing' && !this.sim.deploying) this.sim.update(FIXED_DT);
      this.flushEvents();
    }
    if (steps >= MAX_STEPS_PER_TICK) this.accumulatorMs = 0;
    this.broadcastAccumulatorMs += dt;
    const interval = 1000 / this.snapshotRateHz;
    if (this.dirtyBroadcast || this.broadcastAccumulatorMs >= interval) {
      this.broadcastState();
    }
  }

  stats(): RoomStats {
    return { id: this.id, players: this.players.size, tick: this.sim.tick, wave: this.sim.wave, status: this.sim.status, createdAt: this.createdAt };
  }
}

export interface ManagerPeer {
  id: string;
  name?: string;
  send(message: ServerMessage): void;
}

export interface ConnectResult {
  ok: boolean;
  room?: GameRoom;
  code?: string;
  reason?: string;
}

export interface RoomManagerOptions extends GameRoomOptions {
  idFactory?: () => string;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomRoomId(): string {
  let out = '';
  for (let i = 0; i < 5; i++) out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  return out;
}

export class RoomManager {
  readonly rooms = new Map<string, GameRoom>();
  private readonly peerRooms = new Map<string, string>();
  private readonly options: RoomManagerOptions;
  private readonly now: () => number;

  constructor(options: RoomManagerOptions = {}) {
    this.options = options;
    this.now = options.now ?? Date.now;
  }

  private newRoomId(): string {
    const factory = this.options.idFactory ?? randomRoomId;
    for (let i = 0; i < 1000; i++) {
      const id = sanitizeRoomCode(factory());
      if (id && !this.rooms.has(id)) return id;
    }
    return `ROOM${Math.floor(Math.random() * 1e6)}`;
  }

  /** Handles a validated join message: creates a room or attaches the peer to an existing one. */
  connect(peer: ManagerPeer, join: Extract<ClientMessage, { type: 'join' }>): ConnectResult {
    if (join.version !== PROTOCOL_VERSION) {
      return { ok: false, code: 'version_mismatch', reason: `Protocol mismatch: server v${PROTOCOL_VERSION}, client v${join.version}` };
    }
    if (this.peerRooms.has(peer.id)) return { ok: false, code: 'already_joined', reason: 'Already in a room' };
    let room: GameRoom | undefined;
    if (join.roomId) {
      room = this.rooms.get(join.roomId);
      if (!room) return { ok: false, code: 'room_not_found', reason: `No room with code ${join.roomId}` };
    } else if (join.create) {
      const create: RoomCreateSpec = join.create;
      const id = this.newRoomId();
      room = new GameRoom(id, create.rules, {
        snapshotRateHz: this.options.snapshotRateHz,
        emptyRoomTtlMs: this.options.emptyRoomTtlMs,
        now: this.options.now,
      });
      this.rooms.set(id, room);
    } else {
      return { ok: false, code: 'bad_join', reason: 'Specify a room code to join or rules to host a new room' };
    }
    this.peerRooms.set(peer.id, room.id);
    const name = (join.player?.name ?? peer.name ?? 'Player').trim().slice(0, 32) || 'Player';
    room.addPlayer({ id: peer.id, name, send: (message) => peer.send(message) });
    return { ok: true, room };
  }

  roomOf(peerId: string): GameRoom | undefined {
    const id = this.peerRooms.get(peerId);
    return id ? this.rooms.get(id) : undefined;
  }

  /** Routes any client message (raw JSON or object) for a connected peer. */
  handleClientMessage(peerId: string, raw: unknown): void {
    const room = this.roomOf(peerId);
    if (!room || !room.players.has(peerId)) {
      const peer = this.peerLookup(peerId);
      peer?.send({ type: 'error', code: 'not_in_room', message: 'Join a room first', fatal: true });
      return;
    }
    let parsedJson: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        room.sendError(peerId, 'bad_json', 'Malformed JSON message');
        return;
      }
    }
    const message = parseClientMessage(parsedJson);
    if (!message) {
      room.sendError(peerId, 'bad_message', 'Malformed or unsupported message');
      return;
    }
    if (message.type === 'join') return; // already joined
    room.handleClientMessage(peerId, message);
  }

  /** Optional map of peer senders so errors can be returned to unjoined peers. */
  private peers = new Map<string, ManagerPeer>();
  registerPeer(peer: ManagerPeer): void {
    this.peers.set(peer.id, peer);
  }
  private peerLookup(peerId: string): ManagerPeer | undefined {
    return this.peers.get(peerId);
  }

  disconnect(peerId: string): void {
    const roomId = this.peerRooms.get(peerId);
    this.peerRooms.delete(peerId);
    this.peers.delete(peerId);
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.removePlayer(peerId);
    // Keep empty rooms around briefly so a refresh/reconnect can rejoin; prune in tickAll.
  }

  tickAll(dtMs: number): void {
    const nowMs = this.now();
    for (const [id, room] of this.rooms) {
      room.tick(dtMs);
      if (room.shouldExpire(nowMs)) this.rooms.delete(id);
    }
  }

  stats(): RoomStats[] {
    return Array.from(this.rooms.values()).map((room) => room.stats());
  }
}
