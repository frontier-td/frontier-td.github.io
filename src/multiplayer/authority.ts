// Authoritative room runtime shared by the Node server and tests.
// Pure TypeScript: no Node-only imports, transport-free (peers just have send()).
//
// A room starts in the pre-game lobby. The host configures rules/generation/mods/level gate,
// everyone can chat and edit their player card, then the host starts the match (even solo).

import { FIXED_DT, Simulation } from '../sim/simulation';
import type { GameRules, SimEvent } from '../sim/types';
import { applyAction, type ActionResult } from './actions';
import {
  LOBBY_LIMITS,
  PRESET_CHAT_MESSAGES,
  PROTOCOL_VERSION,
  applyLobbySettingsInput,
  createLobbySettings,
  parseClientMessage,
  rulesForLobby,
  sanitizeChatText,
  sanitizePlayerCard,
  sanitizeRoomCode,
  type ClientMessage,
  type LobbyChatMessage,
  type LobbyPhase,
  type LobbySettings,
  type LobbySettingsInput,
  type LobbyState,
  type PlayerCardInfo,
  type PlayerInfo,
  type RoomCreateSpec,
  type ServerMessage,
} from './protocol';

export interface RoomPeer {
  id: string;
  name: string;
  host?: boolean;
  card?: PlayerCardInfo;
  send(message: ServerMessage): void;
}

export interface RoomMember extends RoomPeer {
  host: boolean;
  name: string;
  card: PlayerCardInfo;
}

export interface GameRoomOptions {
  snapshotRateHz?: number;
  emptyRoomTtlMs?: number;
  now?: () => number;
  /** Initial lobby configuration provided when hosting. */
  lobbySettings?: unknown;
  /** Optional lobby display name provided when hosting. */
  name?: string;
}

export interface RoomStats {
  id: string;
  name: string;
  phase: LobbyPhase;
  players: number;
  maxPlayers: number;
  minLevel: number;
  host: string | null;
  tick: number;
  wave: number;
  status: string;
  createdAt: number;
  enabledMods: string[];
}

const DEFAULT_SNAPSHOT_RATE_HZ = 20;
const MAX_BUFFERED_EVENTS = 1500;
const MAX_STEPS_PER_TICK = 20;

export class GameRoom {
  readonly id: string;
  /** Reactive rules for the room (lobby settings before start; final match rules once started). */
  rules: GameRules;
  settings: LobbySettings;
  phase: LobbyPhase = 'lobby';
  sim: Simulation;
  readonly players = new Map<string, RoomMember>();
  readonly snapshotRateHz: number;
  readonly createdAt: number;
  chat: LobbyChatMessage[] = [];
  private readonly emptyRoomTtlMs: number;
  private readonly now: () => number;
  private accumulatorMs = 0;
  private broadcastAccumulatorMs = 0;
  private pendingEvents: SimEvent[] = [];
  private dirtyBroadcast = false;
  private hostId: string | null = null;
  private emptySince: number | null = null;
  private chatSeq = 0;

  constructor(id: string, rules: GameRules, options: GameRoomOptions = {}) {
    this.id = id;
    this.createdAt = options.now ? options.now() : Date.now();
    this.now = options.now ?? Date.now;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? 120_000;
    this.rules = rules;
    this.settings = createLobbySettings(id, rules, {
      ...(options.name ? { name: options.name } : {}),
      ...(options.lobbySettings && typeof options.lobbySettings === 'object' ? (options.lobbySettings as Record<string, unknown>) : {}),
    });
    this.rules = this.settings.rules;
    this.sim = new Simulation(this.settings.rules);
    this.snapshotRateHz = Math.max(1, Math.min(60, options.snapshotRateHz ?? DEFAULT_SNAPSHOT_RATE_HZ));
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
      name: p.card.username,
      ...(p.id === this.hostId ? { host: true } : {}),
      card: p.card,
    }));
  }

  lobbyState(): LobbyState {
    return {
      id: this.id,
      name: this.settings.name,
      hostId: this.hostId,
      phase: this.phase,
      settings: {
        ...this.settings,
        rules: { ...this.settings.rules },
        enabledMods: [...this.settings.enabledMods],
      },
      players: this.playerInfos(),
      chat: this.chat.map((m) => ({ ...m })),
      createdAt: this.createdAt,
    };
  }

  private pushChat(entry: Omit<LobbyChatMessage, 'id' | 'ts'>, ts = this.now()): void {
    this.chat.push({ ...entry, id: `c${++this.chatSeq}`, ts });
    if (this.chat.length > LOBBY_LIMITS.chatHistory) this.chat.splice(0, this.chat.length - LOBBY_LIMITS.chatHistory);
  }

  private systemChat(text: string): void {
    this.pushChat({ playerId: null, name: '', accent: '#9fb3c8', text: text.slice(0, LOBBY_LIMITS.chatMax), kind: 'system' });
  }

  addPlayer(peer: RoomPeer): void {
    this.emptySince = null;
    const isHost = this.hostId === null;
    if (isHost) this.hostId = peer.id;
    const card = sanitizePlayerCard(peer.card ?? { username: peer.name }, peer.name);
    const member: RoomMember = { ...peer, name: card.username, card, host: isHost };
    this.players.set(peer.id, member);
    if (this.phase === 'lobby') this.systemChat(`${card.username} joined the lobby`);
    const welcome: ServerMessage = {
      type: 'welcome',
      version: PROTOCOL_VERSION,
      roomId: this.id,
      playerId: peer.id,
      phase: this.phase,
      rules: this.rules,
      players: this.playerInfos(),
      lobby: this.lobbyState(),
      snapshotRateHz: this.snapshotRateHz,
    };
    this.sendTo(peer.id, welcome);
    // A joiner to a running match receives the current authoritative state immediately.
    if (this.phase === 'playing') this.sendStateTo(peer.id, []);
    this.broadcastLobby();
  }

  removePlayer(playerId: string): void {
    const leaving = this.players.get(playerId);
    if (!leaving) return;
    this.players.delete(playerId);
    if (this.hostId === playerId) {
      const next = this.players.values().next().value as RoomMember | undefined;
      this.hostId = next ? next.id : null;
      if (next) {
        next.host = true;
        if (this.phase === 'lobby') this.systemChat(`${next.card.username} is now the host`);
      }
    }
    if (this.phase === 'lobby' && leaving) this.systemChat(`${leaving.card.username} left the lobby`);
    if (this.players.size === 0) this.emptySince = this.now();
    this.broadcastLobby();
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

  broadcastPlayers(): void {
    this.broadcast({ type: 'players', players: this.playerInfos() });
  }

  broadcastLobby(): void {
    const lobby = this.lobbyState();
    this.broadcast({ type: 'lobby', lobby });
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
    if (this.phase !== 'playing') return;
    const events = this.pendingEvents;
    this.pendingEvents = [];
    const message = this.stateMessage(events);
    this.broadcast(message);
    this.dirtyBroadcast = false;
    this.broadcastAccumulatorMs = 0;
  }

  // -------------------------------------------------------------------------
  // Lobby operations
  // -------------------------------------------------------------------------

  /** Host-only lobby settings/rules/generation/mods/level-gate update. */
  updateLobbyFrom(playerId: string, patch: LobbySettingsInput): boolean {
    if (this.phase !== 'lobby') {
      this.sendError(playerId, 'lobby_closed', 'The match has already started');
      return false;
    }
    if (playerId !== this.hostId) {
      this.sendError(playerId, 'not_host', 'Only the host can change lobby settings');
      return false;
    }
    const next = applyLobbySettingsInput(this.settings, patch);
    this.settings = next;
    this.rules = next.rules;
    this.systemChat('Host updated the lobby settings');
    this.broadcastLobby();
    return true;
  }

  chatFrom(playerId: string, text: string, kind: 'text' | 'preset' = 'text'): void {
    if (this.phase !== 'lobby') {
      this.sendError(playerId, 'lobby_closed', 'The match has already started');
      return;
    }
    const member = this.players.get(playerId);
    if (!member) return;
    const clean = sanitizeChatText(text);
    if (!clean) return;
    const preset = kind === 'preset' && PRESET_CHAT_MESSAGES.includes(clean);
    this.pushChat({
      playerId,
      name: member.card.username,
      accent: member.card.accent,
      text: clean,
      kind: preset ? 'preset' : 'text',
    });
    this.broadcastLobby();
  }

  updateCardFrom(playerId: string, card: PlayerCardInfo): void {
    if (this.phase !== 'lobby') {
      this.sendError(playerId, 'lobby_closed', 'The match has already started');
      return;
    }
    const member = this.players.get(playerId);
    if (!member) return;
    const previousName = member.card.username;
    const clean = sanitizePlayerCard(card, member.card.username);
    member.card = clean;
    member.name = clean.username;
    if (clean.username !== previousName) this.systemChat(`${previousName} is now ${clean.username}`);
    this.broadcastLobby();
  }

  /** Host starts the match with the current lobby settings (works with only the host connected). */
  startGameFrom(playerId: string): boolean {
    if (this.phase !== 'lobby') {
      this.sendError(playerId, 'already_started', 'The match has already started');
      return false;
    }
    if (playerId !== this.hostId) {
      this.sendError(playerId, 'not_host', 'Only the host can start the match');
      return false;
    }
    const rules = rulesForLobby(this.settings);
    this.settings = { ...this.settings, rules, revision: this.settings.revision + 1 };
    this.rules = rules;
    this.sim = new Simulation(rules);
    this.phase = 'playing';
    this.accumulatorMs = 0;
    this.broadcastAccumulatorMs = 0;
    this.pendingEvents = [];
    this.dirtyBroadcast = false;
    this.systemChat('Host started the match');
    const lobby = this.lobbyState();
    this.broadcastLobby();
    this.broadcast({ type: 'gameStart', rules, lobby });
    this.broadcastState();
    return true;
  }

  /** Applies one authoritative player action. Returns the ActionResult sent back to the caller. */
  applyActionFrom(playerId: string, seq: number, action: Extract<ClientMessage, { type: 'action' }>['action']): ActionResult {
    const peer = this.players.get(playerId);
    if (!peer) return { ok: false, reason: 'Not in this room' };
    if (this.phase !== 'playing') {
      const result: ActionResult = { ok: false, reason: 'Waiting in the lobby — the host must start the match first' };
      this.sendTo(playerId, { type: 'actionResult', seq, action: action.type, result });
      return result;
    }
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
    switch (message.type) {
      case 'action':
        this.applyActionFrom(playerId, message.seq, message.action);
        return;
      case 'updateLobby':
        this.updateLobbyFrom(playerId, message.settings);
        return;
      case 'lobbyChat':
        this.chatFrom(playerId, message.text, message.kind ?? 'text');
        return;
      case 'updateCard':
        this.updateCardFrom(playerId, message.card);
        return;
      case 'startGame':
        this.startGameFrom(playerId);
        return;
      case 'ping':
        this.sendTo(playerId, { type: 'pong', t: message.t });
        return;
      default:
        return;
    }
  }

  tick(dtMs: number): void {
    if (this.players.size === 0 || this.phase !== 'playing') return;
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
    const host = this.hostId ? this.players.get(this.hostId) : undefined;
    return {
      id: this.id,
      name: this.settings.name,
      phase: this.phase,
      players: this.players.size,
      maxPlayers: this.settings.maxPlayers,
      minLevel: this.settings.minLevel,
      host: host ? host.card.username : null,
      tick: this.sim.tick,
      wave: this.sim.wave,
      status: this.phase === 'lobby' ? 'lobby' : this.sim.status,
      createdAt: this.createdAt,
      enabledMods: [...this.settings.enabledMods],
    };
  }
}

export interface ManagerPeer {
  id: string;
  name?: string;
  card?: PlayerCardInfo;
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

  /** Why a card cannot join a room, or null when allowed. */
  private joinBlock(room: GameRoom, card: PlayerCardInfo): ConnectResult | null {
    if (room.phase !== 'lobby') {
      return { ok: false, code: 'in_progress', reason: 'This match is already in progress — wait for the host to open a new lobby' };
    }
    if (room.players.size >= room.settings.maxPlayers) {
      return { ok: false, code: 'room_full', reason: `Room is full (${room.players.size}/${room.settings.maxPlayers})` };
    }
    if (card.stats.level < room.settings.minLevel) {
      return {
        ok: false,
        code: 'level_gate',
        reason: `Level gate: this server requires level ${room.settings.minLevel}+ (your card is level ${card.stats.level})`,
      };
    }
    return null;
  }

  /** Handles a validated join message: creates a lobby, joins a room by code, or auto-joins the first open lobby. */
  connect(peer: ManagerPeer, join: Extract<ClientMessage, { type: 'join' }>): ConnectResult {
    if (join.version !== PROTOCOL_VERSION) {
      return { ok: false, code: 'version_mismatch', reason: `Protocol mismatch: server v${PROTOCOL_VERSION}, client v${join.version}` };
    }
    if (this.peerRooms.has(peer.id)) return { ok: false, code: 'already_joined', reason: 'Already in a room' };
    const card = sanitizePlayerCard(join.player?.card ?? { username: join.player?.name ?? peer.name ?? 'Player' }, join.player?.name ?? peer.name ?? 'Player');

    if (join.roomId) {
      const room = this.rooms.get(join.roomId);
      if (!room) return { ok: false, code: 'room_not_found', reason: `No room with code ${join.roomId}` };
      const blocked = this.joinBlock(room, card);
      if (blocked) return blocked;
      return this.attach(peer, room, card);
    }

    if (join.create) {
      const create: RoomCreateSpec = join.create;
      const id = this.newRoomId();
      const rawSettings = create.settings && typeof create.settings === 'object' ? create.settings : {};
      const lobbySettings: LobbySettingsInput = { ...rawSettings, ...(create.name ? { name: create.name } : {}) };
      const room = new GameRoom(id, create.rules, {
        snapshotRateHz: this.options.snapshotRateHz,
        emptyRoomTtlMs: this.options.emptyRoomTtlMs,
        now: this.options.now,
        lobbySettings: { maxPlayers: 8, minLevel: 0, enabledMods: [], ...lobbySettings },
      });
      this.rooms.set(id, room);
      return this.attach(peer, room, card);
    }

    // No room code and no create request: join the first joinable live lobby.
    // Empty rooms are kept briefly for reconnect/TTL and must not trap IP:port-only joins.
    let gateFailure: ConnectResult | null = null;
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) continue;
      const blocked = this.joinBlock(room, card);
      if (blocked) {
        if (blocked.code === 'level_gate' && !gateFailure) gateFailure = blocked;
        continue;
      }
      return this.attach(peer, room, card);
    }
    if (gateFailure) return gateFailure;
    return { ok: false, code: 'no_open_lobby', reason: 'No open lobby found — ask the host for their IP:port and room code, or host a match' };
  }

  private attach(peer: ManagerPeer, room: GameRoom, card: PlayerCardInfo): ConnectResult {
    this.peerRooms.set(peer.id, room.id);
    room.addPlayer({ id: peer.id, name: card.username, card, send: (message) => peer.send(message) });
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

  /** Open pre-game lobbies, used by the HTTP /rooms discovery endpoint. */
  openRooms(): RoomStats[] {
    return this.stats().filter((r) => r.phase === 'lobby' && r.players > 0);
  }
}
