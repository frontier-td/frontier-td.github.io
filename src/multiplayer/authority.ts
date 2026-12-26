// Authoritative room runtime shared by the Node server and tests.
// Pure TypeScript: no Node-only imports, transport-free (peers just have send()).
//
// A room starts in the pre-game lobby. The host configures rules/generation/mods/level gate,
// everyone can chat and edit their player card, then the host starts the match (even solo).

import { FIXED_DT, Simulation } from '../sim/simulation';
import { resolveGameMode } from '../sim/modes';
import type { GameRules, SimEvent } from '../sim/types';
import { applyAction, type ActionResult } from './actions';
import {
  ALL_PERMISSIONS,
  CONTROL_REJECT_COOLDOWN_MS,
  LOBBY_LIMITS,
  PRESET_CHAT_MESSAGES,
  PROTOCOL_VERSION,
  applyLobbySettingsInput,
  applyServerConfigInput,
  createDefaultServerConfig,
  createLobbySettings,
  normalizeServerConfig,
  parseClientMessage,
  parseGameSpeed,
  rulesForLobby,
  sanitizeChatText,
  sanitizePermissionPatch,
  sanitizePlayerCard,
  sanitizeRoomCode,
  type AdminPlayerInfo,
  type AdminRoomInfo,
  type ClientMessage,
  type ControlRequestInfo,
  type ControlRequestKind,
  type GameSpeed,
  type LobbyChatMessage,
  type LobbyPhase,
  type LobbySettings,
  type LobbySettingsInput,
  type LobbyState,
  type PermissionKey,
  type PermissionMap,
  type PlayerCardInfo,
  type PlayerInfo,
  type RoomCreateSpec,
  type ServerConfig,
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
  /** False while the socket is gone and the seat is held for reconnect. */
  online: boolean;
  /** Opaque token handed to the client in welcome and required to resume this seat. */
  resumeToken: string;
  /** Ready-up flag for the pre-game lobby; the host is always implicitly ready. */
  ready: boolean;
  /** Timestamp of the disconnect (null while online). */
  disconnectedAt: number | null;
}

export interface GameRoomOptions {
  snapshotRateHz?: number;
  emptyRoomTtlMs?: number;
  now?: () => number;
  /** Initial lobby configuration provided when hosting. */
  lobbySettings?: unknown;
  /** Optional lobby display name provided when hosting. */
  name?: string;
  /** Server-wide permission defaults/overrides. */
  serverConfig?: ServerConfig;
  /** Called when players/permissions/room metadata change (admin page refresh). */
  onRoomChange?: () => void;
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
  speed: GameSpeed;
}

const DEFAULT_SNAPSHOT_RATE_HZ = 30;
const MAX_BUFFERED_EVENTS = 1500;
const MAX_STEPS_PER_TICK = 20;
/** Delay before the room automatically starts the next wave (matches solo autoplay). */
const AUTO_WAVE_DELAY_MS = 3500;

export class GameRoom {
  readonly id: string;
  /** Reactive rules for the room (lobby settings before start; final match rules once started). */
  rules: GameRules;
  settings: LobbySettings;
  phase: LobbyPhase = 'lobby';
  /** Shared simulation speed multiplier for this room (1×/2×/3×). */
  speed: GameSpeed = 1;
  /** Shared room auto-next-wave setting (server-timed for all players). */
  autoWaves = false;
  /** True while the room simulation is paused by an accepted versus request. */
  paused = false;
  /** Milliseconds remaining before the room auto-starts the next wave. */
  private autoWaveInMs = 0;
  /** Pending versus control request awaiting an answer from the opposing side. */
  private pendingRequest: ControlRequestInfo | null = null;
  /** Per-requester reject cooldown timestamps (ms, `now()`-based). */
  private readonly requestCooldowns = new Map<string, number>();
  private requestSeq = 0;
  sim: Simulation;
  readonly players = new Map<string, RoomMember>();
  readonly snapshotRateHz: number;
  readonly createdAt: number;
  chat: LobbyChatMessage[] = [];
  private serverConfig: ServerConfig;
  private readonly onRoomChange?: () => void;
  private readonly emptyRoomTtlMs: number;
  private readonly now: () => number;
  private accumulatorMs = 0;
  private broadcastAccumulatorMs = 0;
  private pendingEvents: SimEvent[] = [];
  private dirtyBroadcast = false;
  private hostId: string | null = null;
  private emptySince: number | null = null;
  private chatSeq = 0;
  private resumeSeq = 0;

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
    this.speed = this.settings.speed;
    this.sim = new Simulation(this.settings.rules);
    this.serverConfig = normalizeServerConfig(options.serverConfig ?? createDefaultServerConfig());
    this.onRoomChange = options.onRoomChange;
    this.snapshotRateHz = Math.max(1, Math.min(60, options.snapshotRateHz ?? DEFAULT_SNAPSHOT_RATE_HZ));
  }

  private notifyChanged(): void {
    try {
      this.onRoomChange?.();
    } catch {
      // admin refresh failures must not break the room
    }
  }

  /** Applies updated server-wide permission defaults/overrides to this room. */
  setServerConfig(config: ServerConfig): void {
    this.serverConfig = normalizeServerConfig(config);
    if (this.phase === 'lobby') this.broadcastLobby();
    else this.broadcastLobby();
    this.notifyChanged();
  }

  /** Effective permissions for a member: host always has all; others get defaults + per-username override. */
  private effectivePermissions(member: RoomMember): PermissionMap {
    if (member.id === this.hostId) return { ...ALL_PERMISSIONS };
    const base = this.serverConfig.defaultPermissions;
    const override = this.serverConfig.userPermissions[member.card.username.toLowerCase()];
    return {
      startGame: override?.startGame ?? base.startGame,
      editSettings: override?.editSettings ?? base.editSettings,
      changeSpeed: override?.changeSpeed ?? base.changeSpeed,
      chat: override?.chat ?? base.chat,
    };
  }

  private hasOverride(member: RoomMember): boolean {
    return Object.prototype.hasOwnProperty.call(this.serverConfig.userPermissions, member.card.username.toLowerCase());
  }

  hasPermission(playerId: string, key: PermissionKey): boolean {
    const member = this.players.get(playerId);
    if (!member) return false;
    return this.effectivePermissions(member)[key];
  }

  private permissionDenied(playerId: string, key: PermissionKey): false {
    const labels: Record<PermissionKey, string> = {
      startGame: 'start the game',
      editSettings: 'edit lobby settings',
      changeSpeed: 'change the shared game speed',
      chat: 'use lobby chat',
    };
    this.sendError(playerId, 'no_permission', `You do not have permission to ${labels[key]}`);
    return false;
  }

  adminRoomInfo(): AdminRoomInfo {
    const players: AdminPlayerInfo[] = [];
    for (const member of this.players.values()) {
      players.push({
        id: member.id,
        name: member.card.username,
        level: member.card.stats.level,
        ...(member.id === this.hostId ? { host: true } : {}),
        permissions: this.effectivePermissions(member),
        ...(member.id !== this.hostId && this.hasOverride(member) ? { overridden: true } : {}),
      });
    }
    return { id: this.id, name: this.settings.name, phase: this.phase, speed: this.speed, players };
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
      online: p.online,
      ready: p.id === this.hostId ? true : p.ready,
      card: p.card,
      permissions: this.effectivePermissions(p),
    }));
  }

  private newResumeToken(): string {
    this.resumeSeq++;
    return `r${this.resumeSeq.toString(36)}${Math.random().toString(36).slice(2, 12)}`;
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
    const member: RoomMember = {
      ...peer,
      name: card.username,
      card,
      host: isHost,
      online: true,
      ready: isHost,
      resumeToken: this.newResumeToken(),
      disconnectedAt: null,
    };
    this.players.set(peer.id, member);
    if (this.phase === 'lobby') {
      this.systemChat(`${card.username} joined the lobby`);
      if (this.serverConfig.motd) this.systemChat(`Server message: ${this.serverConfig.motd}`);
    }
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
      resumeToken: member.resumeToken,
    };
    this.sendTo(peer.id, welcome);
    // A joiner to a running match receives the current authoritative state immediately.
    if (this.phase === 'playing') this.sendStateTo(peer.id, []);
    this.broadcastLobby();
    this.notifyChanged();
  }

  removePlayer(playerId: string): void {
    const leaving = this.players.get(playerId);
    if (!leaving) return;
    this.players.delete(playerId);
    this.requestCooldowns.delete(playerId);
    if (this.pendingRequest) {
      if (this.pendingRequest.requestedBy === playerId) {
        this.pendingRequest = null;
      } else {
        const targets = this.pendingRequest.targetIds.filter((id) => id !== playerId);
        this.pendingRequest = targets.length > 0 ? { ...this.pendingRequest, targetIds: targets } : null;
      }
    }
    if (this.hostId === playerId) {
      const next = (Array.from(this.players.values()).find((p) => p.online) ?? this.players.values().next().value) as RoomMember | undefined;
      this.hostId = next ? next.id : null;
      if (next) {
        next.host = true;
        next.ready = true;
        if (this.phase === 'lobby') this.systemChat(`${next.card.username} is now the host`);
      }
    }
    if (this.phase === 'lobby' && leaving) this.systemChat(`${leaving.card.username} left the lobby`);
    if (this.players.size === 0) this.emptySince = this.now();
    this.broadcastLobby();
    this.notifyChanged();
  }

  sendError(playerId: string, code: string, message: string, fatal = false): void {
    this.sendTo(playerId, { type: 'error', code, message, ...(fatal ? { fatal: true } : {}) });
  }

  private sendTo(playerId: string, message: ServerMessage): void {
    const peer = this.players.get(playerId);
    if (!peer || !peer.online) return;
    try {
      peer.send(message);
    } catch {
      // A broken socket must not stall the room; the server transport will disconnect it.
    }
  }

  private broadcast(message: ServerMessage): void {
    for (const peer of this.players.values()) {
      if (!peer.online) continue;
      try {
        peer.send(message);
      } catch {
        // ignore per-peer transport errors
      }
    }
  }

  /** Marks a player offline while holding their seat for the reconnect grace window. */
  detachPlayer(playerId: string, at = this.now()): boolean {
    const member = this.players.get(playerId);
    if (!member || !member.online) return false;
    member.online = false;
    member.disconnectedAt = at;
    this.systemChat(`${member.card.username} lost connection — waiting for reconnect`);
    this.broadcastLobby();
    this.notifyChanged();
    return true;
  }

  /** Reattaches a new socket to a held seat and replays welcome + authoritative state. */
  resumePlayer(playerId: string, peer: RoomPeer, cardInput?: PlayerCardInfo): boolean {
    const member = this.players.get(playerId);
    if (!member) return false;
    const wasOffline = !member.online;
    const prevName = member.card.username;
    const nextCard = cardInput ? sanitizePlayerCard(cardInput, prevName) : member.card;
    member.card = nextCard;
    member.name = nextCard.username;
    member.send = peer.send;
    member.online = true;
    member.disconnectedAt = null;
    if (this.phase === 'lobby' && nextCard.username !== prevName) this.systemChat(`${prevName} is now ${nextCard.username}`);
    if (wasOffline) this.systemChat(`${nextCard.username} reconnected`);
    const welcome: ServerMessage = {
      type: 'welcome',
      version: PROTOCOL_VERSION,
      roomId: this.id,
      playerId: member.id,
      phase: this.phase,
      rules: this.rules,
      players: this.playerInfos(),
      lobby: this.lobbyState(),
      snapshotRateHz: this.snapshotRateHz,
      resumeToken: member.resumeToken,
      resumed: true,
    };
    this.sendTo(member.id, welcome);
    if (this.phase === 'playing') this.sendStateTo(member.id, []);
    this.broadcastLobby();
    this.notifyChanged();
    return true;
  }

  /** Removes seats whose reconnect grace period elapsed. */
  pruneDisconnected(nowMs: number, graceMs: number): string[] {
    const removed: string[] = [];
    for (const [id, member] of Array.from(this.players.entries())) {
      if (member.online || member.disconnectedAt === null) continue;
      if (nowMs - member.disconnectedAt < graceMs) continue;
      removed.push(id);
      this.removePlayer(id);
    }
    return removed;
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
      autoWaves: this.autoWaves,
      autoWaveIn: Math.max(0, this.autoWaveInMs / 1000),
      paused: this.paused,
      request: this.pendingRequest ? { ...this.pendingRequest, targetIds: [...this.pendingRequest.targetIds] } : null,
      cooldowns: this.cooldownSnapshot(),
    };
  }

  private cooldownSnapshot(): Record<string, number> {
    const now = this.now();
    const out: Record<string, number> = {};
    for (const [playerId, until] of this.requestCooldowns) {
      const remaining = Math.max(0, until - now);
      if (remaining > 0) out[playerId] = remaining;
    }
    return out;
  }

  /** True while a versus-mode match (PvP or Team vs Team) is running in this room. */
  private inVersusMatch(): boolean {
    if (this.phase !== 'playing') return false;
    const mode = this.sim.modeState?.mode ?? resolveGameMode(this.sim.rules);
    return mode === 'pvp' || mode === 'team-vs-team';
  }

  private firstWaveAwaitingManualStart(): boolean {
    return this.sim.wave <= 1 && this.sim.stats.wavesCleared === 0;
  }

  /** Player ids on the side(s) opposing the requester. */
  private opposingPlayerIds(playerId: string): string[] {
    const participants = this.sim.modeState?.participants ?? [];
    const me = participants.find((p) => p.id === playerId);
    if (!me) return Array.from(this.players.keys()).filter((id) => id !== playerId);
    return participants
      .filter((p) => p.id !== playerId && (me.teamId === null || p.teamId !== me.teamId))
      .map((p) => p.id);
  }

  private clearControlState(): void {
    this.pendingRequest = null;
    this.requestCooldowns.clear();
    this.paused = false;
  }

  private applyControlChange(kind: ControlRequestKind, speed?: GameSpeed): void {
    if (kind === 'speed' && speed) {
      this.speed = speed;
      this.settings = { ...this.settings, speed, revision: this.settings.revision + 1 };
      this.broadcast({ type: 'speed', speed });
    } else if (kind === 'pause') {
      this.paused = true;
      this.accumulatorMs = 0;
    } else if (kind === 'resume') {
      this.paused = false;
      this.accumulatorMs = 0;
    }
  }

  /** Creates a versus-mode control request that the opposing side must accept or reject. */
  private createControlRequest(playerId: string, kind: ControlRequestKind, speed: GameSpeed | null): boolean {
    const member = this.players.get(playerId);
    if (!member) return false;
    if (kind === 'speed' && speed === null) {
      this.sendError(playerId, 'bad_speed', 'Game speed must be 1×, 2× or 3×');
      return false;
    }
    // Requests that match current state are harmless no-ops.
    if (kind === 'speed' && speed === this.speed) return true;
    if (kind === 'pause' && this.paused) return true;
    if (kind === 'resume' && !this.paused) return true;
    if (this.pendingRequest) {
      this.sendError(playerId, 'request_pending', 'Another request is already waiting for an answer');
      return false;
    }
    const now = this.now();
    const cooldownUntil = this.requestCooldowns.get(playerId) ?? 0;
    if (cooldownUntil > now) {
      const secs = Math.ceil((cooldownUntil - now) / 1000);
      this.sendError(playerId, 'request_cooldown', `Request on cooldown — rejected recently, try again in ${secs}s`);
      return false;
    }
    const targetIds = this.opposingPlayerIds(playerId);
    if (targetIds.length === 0) {
      // No opposing player present: apply immediately.
      this.applyControlChange(kind, speed ?? undefined);
      this.broadcastState();
      this.notifyChanged();
      return true;
    }
    const label = kind === 'speed' ? `${speed}× speed` : kind === 'pause' ? 'pause' : 'resume';
    this.pendingRequest = {
      id: `req-${++this.requestSeq}`,
      kind,
      ...(kind === 'speed' ? { speed: speed as GameSpeed } : {}),
      requestedBy: playerId,
      requestedByName: member.card.username,
      targetIds,
      createdAt: now,
    };
    this.systemChat(`${member.card.username} requested ${label} — waiting for the opposing side`);
    this.broadcastState();
    this.notifyChanged();
    return true;
  }

  /** Versus pause/resume request (in non-versus matches, pausing online is not offered). */
  requestPauseFrom(playerId: string, paused: boolean): boolean {
    if (this.phase !== 'playing') {
      this.sendError(playerId, 'lobby_closed', 'Pause requests are only available during a match');
      return false;
    }
    if (!this.inVersusMatch()) {
      this.sendError(playerId, 'pause_unavailable', 'Pause requests are only available in versus matches');
      return false;
    }
    return this.createControlRequest(playerId, paused ? 'pause' : 'resume', null);
  }

  /** Accepts or rejects the pending versus request; only the opposing side may respond. */
  respondRequestFrom(playerId: string, id: string, accept: boolean): boolean {
    const member = this.players.get(playerId);
    if (!member) return false;
    const req = this.pendingRequest;
    if (!req || req.id !== id) {
      this.sendError(playerId, 'no_request', 'That request is no longer pending');
      return false;
    }
    if (req.requestedBy === playerId) {
      this.sendError(playerId, 'own_request', 'You cannot answer your own request');
      return false;
    }
    if (!req.targetIds.includes(playerId)) {
      this.sendError(playerId, 'not_opponent', 'Only the opposing side can answer this request');
      return false;
    }
    this.pendingRequest = null;
    const label = req.kind === 'speed' ? `${req.speed}× speed` : req.kind;
    if (accept) {
      this.applyControlChange(req.kind, req.speed);
      this.systemChat(`${member.card.username} accepted ${req.requestedByName}'s ${label} request`);
    } else {
      this.requestCooldowns.set(req.requestedBy, this.now() + CONTROL_REJECT_COOLDOWN_MS);
      this.systemChat(`${member.card.username} rejected ${req.requestedByName}'s ${label} request`);
    }
    this.broadcastState();
    this.notifyChanged();
    return true;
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
    if (!this.hasPermission(playerId, 'editSettings')) return this.permissionDenied(playerId, 'editSettings');
    const next = applyLobbySettingsInput(this.settings, patch);
    this.settings = next;
    this.rules = next.rules;
    this.speed = next.speed;
    const member = this.players.get(playerId);
    this.systemChat(`${member?.card.username ?? 'Host'} updated the lobby settings`);
    this.broadcastLobby();
    this.notifyChanged();
    return true;
  }

  /**
   * Shared game-speed change. In a running versus match either side may request a speed and the
   * opposing side accepts or rejects; otherwise the changeSpeed permission applies immediately.
   */
  setSpeedFrom(playerId: string, rawSpeed: number): boolean {
    const speed = parseGameSpeed(rawSpeed);
    if (this.phase === 'playing' && this.inVersusMatch()) {
      return this.createControlRequest(playerId, 'speed', speed);
    }
    if (!this.hasPermission(playerId, 'changeSpeed')) return this.permissionDenied(playerId, 'changeSpeed');
    if (speed === null) {
      this.sendError(playerId, 'bad_speed', 'Game speed must be 1×, 2× or 3×');
      return false;
    }
    if (speed === this.speed && this.settings.speed === speed) return true;
    this.speed = speed;
    this.settings = { ...this.settings, speed, revision: this.settings.revision + 1 };
    if (this.phase === 'lobby') this.broadcastLobby();
    else this.broadcast({ type: 'speed', speed });
    this.notifyChanged();
    return true;
  }

  /** Shared auto-next-wave toggle (any seated player; the server runs the countdown for everyone). */
  setAutoWavesFrom(playerId: string, enabled: boolean): boolean {
    const member = this.players.get(playerId);
    if (!member) return false;
    if (this.phase !== 'playing') {
      this.sendError(playerId, 'lobby_closed', 'Auto-next wave is available once the match is running');
      return false;
    }
    const next = Boolean(enabled);
    if (this.autoWaves !== next) {
      this.autoWaves = next;
      this.autoWaveInMs = 0;
      if (next && this.sim.status === 'playing' && !this.sim.deploying && !this.sim.waveActive && !this.firstWaveAwaitingManualStart()) {
        this.autoWaveInMs = AUTO_WAVE_DELAY_MS;
      }
      this.systemChat(`${member.card.username} turned auto-next wave ${next ? 'on' : 'off'}`);
      this.broadcastLobby();
    }
    this.broadcastState();
    this.notifyChanged();
    return true;
  }

  chatFrom(playerId: string, text: string, kind: 'text' | 'preset' = 'text'): void {
    // Room chat stays available in the lobby and during the match.
    if (!this.hasPermission(playerId, 'chat')) {
      this.permissionDenied(playerId, 'chat');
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
    this.notifyChanged();
  }

  /** Updates a lobby player's ready-up flag; the host is always ready and only lobby-phase changes are allowed. */
  setReadyFrom(playerId: string, ready: boolean): boolean {
    if (this.phase !== 'lobby') {
      this.sendError(playerId, 'lobby_closed', 'Ready status is only available in the pre-game lobby');
      return false;
    }
    const member = this.players.get(playerId);
    if (!member) return false;
    if (member.id === this.hostId) return true; // Host is implicitly ready.
    const next = Boolean(ready);
    if (member.ready === next) return true;
    member.ready = next;
    this.systemChat(`${member.card.username} ${next ? 'is ready' : 'is not ready'}`);
    this.broadcastLobby();
    this.notifyChanged();
    return true;
  }

  /** Host starts the match with the current lobby settings (works with only the host connected). */
  startGameFrom(playerId: string): boolean {
    const isRematch = this.phase === 'playing';
    if (isRematch && this.sim.status === 'playing') {
      this.sendError(playerId, 'already_started', 'The match is still in progress');
      return false;
    }
    if (!this.hasPermission(playerId, 'startGame')) return this.permissionDenied(playerId, 'startGame');
    if (!isRematch) {
      const waiting = Array.from(this.players.values()).filter((p) => p.online && p.id !== this.hostId && !p.ready);
      if (waiting.length > 0) {
        const names = waiting.map((p) => p.card.username).join(', ');
        this.sendError(playerId, 'not_ready', `Waiting for ${names} to ready up`);
        return false;
      }
    }
    const rules = rulesForLobby(this.settings);
    this.settings = { ...this.settings, rules, revision: this.settings.revision + 1 };
    this.rules = rules;
    this.speed = this.settings.speed;
    const sim = new Simulation(rules);
    const mode = resolveGameMode(rules);
    if (mode !== 'solo') {
      const roster = Array.from(this.players.values()).map((p) => ({ id: p.id, name: p.card.username }));
      sim.setupMultiplayerMode(mode, roster);
      // Each player's persistent research unlocks gate what they can build. Cards from
      // legacy clients omit unlockedResearch; those players keep all-unlocked fallback.
      for (const p of this.players.values()) {
        const stages = p.card.stats.unlockedResearch;
        if (Array.isArray(stages)) sim.setPlayerResearchStages(p.id, stages);
      }
    } else {
      const host = this.hostId ? this.players.get(this.hostId) : undefined;
      const stages = host?.card.stats.unlockedResearch;
      if (Array.isArray(stages)) sim.setPlayerResearchStages(null, stages);
    }
    this.sim = sim;
    this.phase = 'playing';
    this.accumulatorMs = 0;
    this.broadcastAccumulatorMs = 0;
    this.autoWaveInMs = 0;
    this.pendingEvents = [];
    this.dirtyBroadcast = false;
    this.clearControlState();
    this.systemChat(isRematch ? 'Host started a rematch' : 'Host started the match');
    const lobby = this.lobbyState();
    this.broadcastLobby();
    this.broadcast({ type: 'gameStart', rules, lobby });
    this.broadcastState();
    this.notifyChanged();
    return true;
  }

  /** Returns a finished room to the pre-game lobby with the same players (host / edit permission). */
  returnToLobbyFrom(playerId: string): boolean {
    if (this.phase !== 'playing') {
      this.sendError(playerId, 'already_lobby', 'The room is already in the lobby');
      return false;
    }
    if (this.sim.status === 'playing') {
      this.sendError(playerId, 'match_in_progress', 'Finish the current match before returning to the lobby');
      return false;
    }
    if (!this.hasPermission(playerId, 'editSettings')) return this.permissionDenied(playerId, 'editSettings');
    this.phase = 'lobby';
    this.rules = this.settings.rules;
    this.speed = this.settings.speed;
    this.clearControlState();
    this.sim = new Simulation(this.settings.rules);
    this.accumulatorMs = 0;
    this.broadcastAccumulatorMs = 0;
    this.autoWaveInMs = 0;
    this.pendingEvents = [];
    this.dirtyBroadcast = false;
    this.settings = { ...this.settings, revision: this.settings.revision + 1 };
    for (const member of this.players.values()) member.ready = member.id === this.hostId;
    const member = this.players.get(playerId);
    this.systemChat(`${member?.card.username ?? 'Host'} returned the room to the lobby`);
    this.broadcastLobby();
    this.notifyChanged();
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
    const participant = this.sim.modeState?.participants.find((p) => p.id === playerId);
    if (participant && !participant.alive) {
      const result: ActionResult = { ok: false, reason: 'Your base was destroyed — spectating the rest of the match' };
      this.sendTo(playerId, { type: 'actionResult', seq, action: action.type, result });
      return result;
    }
    this.sim.setActivePlayer(playerId);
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
      case 'setSpeed':
        this.setSpeedFrom(playerId, message.speed);
        return;
      case 'requestPause':
        this.requestPauseFrom(playerId, message.paused);
        return;
      case 'respondRequest':
        this.respondRequestFrom(playerId, message.id, message.accept);
        return;
      case 'setAutoWaves':
        this.setAutoWavesFrom(playerId, message.enabled);
        return;
      case 'setReady':
        this.setReadyFrom(playerId, message.ready);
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
      case 'returnToLobby':
        this.returnToLobbyFrom(playerId);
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
    // If every seat is temporarily offline, freeze the simulation until someone reconnects.
    let anyOnline = false;
    for (const member of this.players.values()) {
      if (member.online) { anyOnline = true; break; }
    }
    if (!anyOnline) return;
    const dt = Math.max(0, Math.min(250, Number.isFinite(dtMs) ? dtMs : 0));
    if (!this.paused) {
      this.accumulatorMs += dt * this.speed;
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
      this.updateAutoWave(dt);
    }
    this.broadcastAccumulatorMs += dt;
    const interval = 1000 / this.snapshotRateHz;
    if (this.dirtyBroadcast || this.broadcastAccumulatorMs >= interval) {
      this.broadcastState();
    }
  }

  /** Server-side autoplay countdown: only runs while a match is active and at least one player is online. */
  private updateAutoWave(dtMs: number): void {
    if (!this.autoWaves || this.sim.status !== 'playing' || this.sim.deploying || this.sim.waveActive || this.firstWaveAwaitingManualStart()) {
      this.autoWaveInMs = 0;
      return;
    }
    if (this.autoWaveInMs <= 0) this.autoWaveInMs = AUTO_WAVE_DELAY_MS;
    this.autoWaveInMs -= dtMs;
    if (this.autoWaveInMs > 0) return;
    this.autoWaveInMs = 0;
    const result = applyAction(this.sim, { type: 'startWave' });
    if (result.ok) {
      this.flushEvents();
      this.dirtyBroadcast = true;
    } else {
      // Transient state blocked the launch (e.g. base gone); retry shortly.
      this.autoWaveInMs = 1000;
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
      speed: this.speed,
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
  /** Server-wide defaults/permission overrides (admin settings page). */
  serverConfig?: ServerConfig;
  /** Password for the Server settings admin login (empty disables admin login). */
  adminPassword?: string;
  /** Called after admin config changes (used by the Node server to persist JSON). */
  onConfigChange?: (config: ServerConfig) => void;
  /** How long a dropped player's seat is held for reconnect (default 90s). */
  reconnectGraceMs?: number;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomRoomId(): string {
  let out = '';
  for (let i = 0; i < 5; i++) out += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  return out;
}

export class RoomManager {
  readonly rooms = new Map<string, GameRoom>();
  /** connection peer id -> room id */
  private readonly peerRooms = new Map<string, string>();
  /** connection peer id -> canonical room member id (differs after resuming on a new socket) */
  private readonly peerSeats = new Map<string, string>();
  /** `${roomId}:${memberId}` -> current connection peer id */
  private readonly seatConnections = new Map<string, string>();
  private readonly adminPeers = new Set<string>();
  private readonly options: RoomManagerOptions;
  private readonly now: () => number;
  private serverConfig: ServerConfig;
  private readonly adminPassword: string;
  private readonly reconnectGraceMs: number;

  constructor(options: RoomManagerOptions = {}) {
    this.options = options;
    this.now = options.now ?? Date.now;
    this.serverConfig = normalizeServerConfig(options.serverConfig ?? createDefaultServerConfig());
    this.adminPassword = typeof options.adminPassword === 'string' ? options.adminPassword : '';
    this.reconnectGraceMs = Math.max(0, Number.isFinite(options.reconnectGraceMs) ? Number(options.reconnectGraceMs) : 90_000);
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

    // Reconnect: resume the same seat, host status and permissions if the token is still held.
    const resumeToken = join.player?.resume;
    if (resumeToken) {
      const room = join.roomId
        ? this.rooms.get(join.roomId)
        : Array.from(this.rooms.values()).find((r) => Array.from(r.players.values()).some((m) => m.resumeToken === resumeToken));
      if (!room) {
        return {
          ok: false,
          code: 'room_not_found',
          reason: join.roomId
            ? `Room ${join.roomId} is no longer available — the server may have restarted`
            : 'The room is no longer available — the server may have restarted',
        };
      }
      const member = Array.from(room.players.values()).find((m) => m.resumeToken === resumeToken);
      if (!member) {
        return { ok: false, code: 'seat_expired', reason: 'Your previous seat is no longer available (reconnect window expired) — return to the menu to rejoin' };
      }
      return this.resumeSeat(peer, room, member.id, card);
    }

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
        serverConfig: this.serverConfig,
        onRoomChange: () => this.broadcastAdminState(),
        lobbySettings: { maxPlayers: 8, minLevel: 0, enabledMods: [], speed: this.serverConfig.defaultSpeed, ...lobbySettings },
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
    this.peerSeats.set(peer.id, peer.id);
    this.seatConnections.set(`${room.id}:${peer.id}`, peer.id);
    room.addPlayer({ id: peer.id, name: card.username, card, send: (message) => peer.send(message) });
    return { ok: true, room };
  }

  private resumeSeat(peer: ManagerPeer, room: GameRoom, memberId: string, card: PlayerCardInfo): ConnectResult {
    const seatKey = `${room.id}:${memberId}`;
    const previousConn = this.seatConnections.get(seatKey);
    if (previousConn && previousConn !== peer.id) {
      // Take over from a stale/half-open socket for the same seat.
      this.peerRooms.delete(previousConn);
      this.peerSeats.delete(previousConn);
      this.peers.delete(previousConn);
    }
    this.peerRooms.set(peer.id, room.id);
    this.peerSeats.set(peer.id, memberId);
    this.seatConnections.set(seatKey, peer.id);
    const ok = room.resumePlayer(memberId, { id: peer.id, name: card.username, card, send: (message) => peer.send(message) }, card);
    if (!ok) {
      this.peerRooms.delete(peer.id);
      this.peerSeats.delete(peer.id);
      if (this.seatConnections.get(seatKey) === peer.id) this.seatConnections.delete(seatKey);
      return { ok: false, code: 'seat_expired', reason: 'Your previous seat is no longer available — return to the menu to rejoin' };
    }
    return { ok: true, room };
  }

  private connectionOf(peerId: string): { room: GameRoom; memberId: string } | null {
    const roomId = this.peerRooms.get(peerId);
    if (!roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) return null;
    const memberId = this.peerSeats.get(peerId) ?? peerId;
    if (!room.players.has(memberId)) return null;
    return { room, memberId };
  }

  roomOf(peerId: string): GameRoom | undefined {
    return this.connectionOf(peerId)?.room;
  }

  // -------------------------------------------------------------------------
  // Server admin (login with password; configure defaults + per-user permissions)
  // -------------------------------------------------------------------------

  private sendToPeer(peerId: string, message: ServerMessage): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    try {
      peer.send(message);
    } catch {
      // broken socket; ignore
    }
  }

  adminStateMessage(): ServerMessage {
    const rooms: AdminRoomInfo[] = Array.from(this.rooms.values()).map((room) => room.adminRoomInfo());
    return {
      type: 'adminState',
      config: normalizeServerConfig(this.serverConfig),
      rooms,
    };
  }

  /** Pushes the latest server config, rooms and player permissions to every logged-in admin connection. */
  broadcastAdminState(): void {
    if (this.adminPeers.size === 0) return;
    const message = this.adminStateMessage();
    for (const peerId of this.adminPeers) this.sendToPeer(peerId, message);
  }

  /** Routes parsed admin messages (allowed on any connected WebSocket, joined or not). */
  handleAdminMessage(peerId: string, message: ClientMessage): boolean {
    if (message.type === 'adminLogin') {
      if (!this.adminPassword || message.password !== this.adminPassword) {
        this.sendToPeer(peerId, { type: 'error', code: 'bad_admin_password', message: 'Incorrect admin password' });
        return false;
      }
      this.adminPeers.add(peerId);
      this.sendToPeer(peerId, this.adminStateMessage());
      return true;
    }
    if (message.type === 'adminLogout') {
      this.adminPeers.delete(peerId);
      return true;
    }
    if (!message.type.startsWith('admin')) return false;
    if (!this.adminPeers.has(peerId)) {
      this.sendToPeer(peerId, { type: 'error', code: 'admin_required', message: 'Log in as server admin first' });
      return false;
    }
    if (message.type === 'adminUpdateConfig') {
      this.serverConfig = applyServerConfigInput(this.serverConfig, message.config);
      this.applyServerConfig();
      return true;
    }
    if (message.type === 'adminSetUserPermissions') {
      const key = message.username.trim().toLowerCase();
      if (!key) return false;
      if (message.permissions === null) delete this.serverConfig.userPermissions[key];
      else {
        const patch = sanitizePermissionPatch(message.permissions);
        if (Object.keys(patch).length === 0) return false;
        this.serverConfig = { ...this.serverConfig, userPermissions: { ...this.serverConfig.userPermissions, [key]: patch } };
      }
      this.applyServerConfig();
      return true;
    }
    return false;
  }

  private applyServerConfig(): void {
    for (const room of this.rooms.values()) room.setServerConfig(this.serverConfig);
    try {
      this.options.onConfigChange?.(normalizeServerConfig(this.serverConfig));
    } catch {
      // persistence failures should not break admin changes
    }
    this.broadcastAdminState();
  }

  /** Snapshot of the server config (tests / diagnostics). */
  getServerConfig(): ServerConfig {
    return normalizeServerConfig(this.serverConfig);
  }

  /** Routes any client message (raw JSON or object) for a connected peer. */
  handleClientMessage(peerId: string, raw: unknown): void {
    let parsedJson: unknown = raw;
    if (typeof raw === 'string') {
      try {
        parsedJson = JSON.parse(raw);
      } catch {
        const target = this.connectionOf(peerId);
        if (target) target.room.sendError(target.memberId, 'bad_json', 'Malformed JSON message');
        else this.peerLookup(peerId)?.send({ type: 'error', code: 'bad_json', message: 'Malformed JSON message' });
        return;
      }
    }
    const message = parseClientMessage(parsedJson);
    if (message?.type === 'leave') {
      this.disconnect(peerId);
      return;
    }
    const target = this.connectionOf(peerId);
    if (!target) {
      this.peerLookup(peerId)?.send({ type: 'error', code: 'not_in_room', message: 'Join a room first', fatal: true });
      return;
    }
    if (!message) {
      target.room.sendError(target.memberId, 'bad_message', 'Malformed or unsupported message');
      return;
    }
    if (message.type === 'join') return; // already joined
    target.room.handleClientMessage(target.memberId, message);
  }

  /** Optional map of peer senders so errors can be returned to unjoined peers. */
  private peers = new Map<string, ManagerPeer>();
  registerPeer(peer: ManagerPeer): void {
    this.peers.set(peer.id, peer);
  }
  private peerLookup(peerId: string): ManagerPeer | undefined {
    return this.peers.get(peerId);
  }

  /** Explicit removal (clean leave, test teardown): frees the seat immediately. */
  disconnect(peerId: string): void {
    const wasAdmin = this.adminPeers.delete(peerId);
    const roomId = this.peerRooms.get(peerId);
    const memberId = this.peerSeats.get(peerId) ?? peerId;
    this.peerRooms.delete(peerId);
    this.peerSeats.delete(peerId);
    this.peers.delete(peerId);
    const seatKey = roomId ? `${roomId}:${memberId}` : null;
    if (seatKey && this.seatConnections.get(seatKey) === peerId) this.seatConnections.delete(seatKey);
    if (!roomId) {
      if (wasAdmin) this.broadcastAdminState();
      return;
    }
    const room = this.rooms.get(roomId);
    if (!room) return;
    room.removePlayer(memberId);
    // Keep empty rooms around briefly so a refresh/reconnect can rejoin; prune in tickAll.
  }

  /** Unexpected socket close: keeps the seat available for reconnect until the grace window expires. */
  detach(peerId: string): void {
    const wasAdmin = this.adminPeers.delete(peerId);
    const roomId = this.peerRooms.get(peerId);
    const memberId = this.peerSeats.get(peerId) ?? peerId;
    this.peerRooms.delete(peerId);
    this.peerSeats.delete(peerId);
    this.peers.delete(peerId);
    const seatKey = roomId ? `${roomId}:${memberId}` : null;
    if (seatKey && this.seatConnections.get(seatKey) === peerId) this.seatConnections.delete(seatKey);
    if (wasAdmin) this.broadcastAdminState();
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (!room || !room.players.has(memberId)) return;
    room.detachPlayer(memberId);
  }

  tickAll(dtMs: number): void {
    const nowMs = this.now();
    for (const [id, room] of this.rooms) {
      room.tick(dtMs);
      if (room.players.size > 0) room.pruneDisconnected(nowMs, this.reconnectGraceMs);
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
