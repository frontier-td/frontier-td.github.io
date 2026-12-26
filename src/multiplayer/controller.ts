// The game controller boundary.
//
// LocalController: authoritative game in the browser. Every player action is
// applied directly to the local Simulation — identical to single-player history.
//
// RemoteController (client mode): connects to a multiplayer server. Player
// actions are sent as intents; the rendered/searchable Simulation is rebuilt
// from server state snapshots. The client never advances simulation time on its
// own; its display is purely driven by what the server sends down.

import { Simulation } from '../sim/simulation';
import type { GameRules, SaveGame, SerializedSim, SimEvent } from '../sim/types';
import { applyAction, type ActionResult, type PlayerAction } from './actions';
import {
  ALL_PERMISSIONS,
  DEFAULT_PLAYER_PERMISSIONS,
  createDefaultPlayerCard,
  parseGameSpeed,
  parseServerMessage,
  PROTOCOL_VERSION,
  sanitizePermissionMap,
  sanitizePlayerCard,
  type ClientMessage,
  type ConnectionInfo,
  type LobbySettingsInput,
  type NetworkOptions,
  type PlayerCardInfo,
  type ServerMessage,
} from './protocol';
import { createWebSocketTransport, type GameTransport } from './transport';

export interface GameController {
  readonly mode: 'local' | 'client';
  /** True when this controller owns simulation time (local / host). */
  readonly local: boolean;
  /** Simulation state used for rendering and read-only UI queries (shadow state on clients). */
  readonly sim: Simulation;
  /** Applies / sends a player action. */
  dispatch(action: PlayerAction): ActionResult;
  /** Advances simulation time. No-op on remote clients. */
  advance(dt: number): void;
  /** Returns simulation events (local) or events delivered by the server (client). */
  drainEvents(): SimEvent[];
  /** Serialises local state; null when the client has no local save authority. */
  serialize(): SerializedSim | null;
  setMaxActiveEnemies(limit: number): void;
  subscribe(listener: () => void): () => void;
  /** Connection status in client mode; null for local play. */
  connection(): ConnectionInfo | null;
  /** Pre-game lobby controls (no-ops in local play). */
  updateLobbySettings(settings: LobbySettingsInput): boolean;
  sendLobbyChat(text: string, kind?: 'text' | 'preset'): boolean;
  updatePlayerCard(card: PlayerCardInfo): boolean;
  /** Marks the local player ready / not ready in the pre-game lobby. */
  setReady(ready: boolean): boolean;
  startGame(settings?: LobbySettingsInput): boolean;
  /** Host/permitted player: return a finished room to the lobby for a rule change or new match. */
  returnToLobby(): boolean;
  /** Requests a shared game-speed change (1×/2×/3×) in multiplayer; no-op locally. */
  setGameSpeed(speed: number): boolean;
  /** Requests pause/resume in versus multiplayer matches; no-op locally. */
  requestPause(paused: boolean): boolean;
  /** Accepts or rejects a pending versus control request; no-op locally. */
  respondRequest(id: string, accept: boolean): boolean;
  /** Requests a shared auto-next-wave toggle in multiplayer; no-op locally. */
  setAutoWaves(enabled: boolean): boolean;
  /** Manually retries a dropped connection/reconnect attempt immediately. */
  retryConnection(): boolean;
  setRejectHandler(handler: (action: PlayerAction, result: ActionResult) => void): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Local (authoritative in-browser) controller
// ---------------------------------------------------------------------------

export class LocalController implements GameController {
  readonly mode = 'local' as const;
  readonly local = true;
  readonly sim: Simulation;

  constructor(rules: GameRules, save?: SaveGame | null) {
    this.sim = save ? Simulation.fromSerialized(save.sim) : new Simulation(rules);
  }

  dispatch(action: PlayerAction): ActionResult {
    return applyAction(this.sim, action);
  }

  advance(dt: number): void {
    this.sim.update(dt);
  }

  drainEvents(): SimEvent[] {
    return this.sim.drainEvents();
  }

  serialize(): SerializedSim | null {
    return this.sim.serialize();
  }

  setMaxActiveEnemies(limit: number): void {
    this.sim.setMaxActiveEnemies(limit);
  }

  subscribe(_listener: () => void): () => void {
    return () => undefined;
  }

  connection(): ConnectionInfo | null {
    return null;
  }

  updateLobbySettings(_settings: LobbySettingsInput): boolean {
    return false;
  }

  sendLobbyChat(_text: string, _kind?: 'text' | 'preset'): boolean {
    return false;
  }

  updatePlayerCard(_card: PlayerCardInfo): boolean {
    return false;
  }

  setReady(_ready: boolean): boolean {
    return false;
  }

  startGame(_settings?: LobbySettingsInput): boolean {
    return false;
  }

  returnToLobby(): boolean {
    return false;
  }

  setGameSpeed(_speed: number): boolean {
    return false;
  }

  requestPause(_paused: boolean): boolean {
    return false;
  }

  respondRequest(_id: string, _accept: boolean): boolean {
    return false;
  }

  setAutoWaves(_enabled: boolean): boolean {
    return false;
  }

  retryConnection(): boolean {
    return false;
  }

  setRejectHandler(_handler: (action: PlayerAction, result: ActionResult) => void): void {
    // Local actions never get rejected asynchronously.
  }

  dispose(): void {
    // Nothing to release.
  }
}

// ---------------------------------------------------------------------------
// Remote (client) controller
// ---------------------------------------------------------------------------

export interface RemoteReconnectOptions {
  /** Delay before the first reconnect attempt (default 600 ms); doubles per attempt. */
  baseDelayMs?: number;
  /** Maximum backoff delay between attempts (default 4000 ms). */
  maxDelayMs?: number;
  /** Attempts before giving up with a manual-retry error (default 15). */
  maxAttempts?: number;
}

export interface RemoteControllerOptions {
  rules: GameRules;
  network: NetworkOptions;
  /** Injectable transport (tests); defaults to a browser WebSocket. */
  transport?: GameTransport;
  /** Creates a fresh transport for each reconnect attempt (overrides transport). */
  createTransport?: () => GameTransport;
  reconnect?: RemoteReconnectOptions;
}

export class RemoteController implements GameController {
  readonly mode = 'client' as const;
  readonly local = false;
  readonly sim: Simulation;

  private readonly network: NetworkOptions;
  private readonly makeTransport: () => GameTransport;
  private readonly reuseTransport: boolean;
  private readonly reconnectBaseDelayMs: number;
  private readonly reconnectMaxDelayMs: number;
  private readonly reconnectMaxAttempts: number;
  private transport: GameTransport | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private terminal = false;
  private everJoined = false;
  private resumeOnConnect = false;
  private resumeToken: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<number, PlayerAction>();
  private serverEvents: SimEvent[] = [];
  private info: ConnectionInfo;
  private seq = 0;
  private hasState = false;
  private disposed = false;
  private rejectHandler: (action: PlayerAction, result: ActionResult) => void = () => undefined;

  // Render smoothing: extrapolate moving entities between authoritative snapshots (never alters game authority).
  private prevEnemyPos = new Map<number, { x: number; y: number }>();
  private prevProjectilePos = new Map<number, { x: number; y: number }>();
  private prevAircraftPos = new Map<number, { x: number; y: number }>();
  private enemyVel = new Map<number, { vx: number; vy: number }>();
  private projectileVel = new Map<number, { vx: number; vy: number }>();
  private aircraftVel = new Map<number, { vx: number; vy: number }>();
  private lastStateAt = 0;
  private extrapolatedMs = 0;

  constructor(options: RemoteControllerOptions) {
    this.network = options.network;
    // Placeholder state so UI/renderer have a valid Simulation while connecting.
    this.sim = new Simulation(options.rules);
    this.info = {
      url: options.network.url,
      roomId: options.network.roomId ?? null,
      playerId: null,
      status: 'connecting',
      players: [],
      phase: null,
      lobby: null,
      speed: 1,
      autoWaves: false,
      autoWaveIn: 0,
      paused: false,
      controlRequest: null,
      controlCooldownMs: 0,
      permissions: { ...DEFAULT_PLAYER_PERMISSIONS },
    };
    const injected = options.transport;
    this.reuseTransport = Boolean(injected) && !options.createTransport;
    this.makeTransport = options.createTransport ?? (injected ? () => injected : () => createWebSocketTransport(options.network.url));
    const rc = options.reconnect ?? {};
    this.reconnectBaseDelayMs = Math.max(5, Number.isFinite(rc.baseDelayMs) ? Number(rc.baseDelayMs) : 600);
    this.reconnectMaxDelayMs = Math.max(this.reconnectBaseDelayMs, Number.isFinite(rc.maxDelayMs) ? Number(rc.maxDelayMs) : 4000);
    this.reconnectMaxAttempts = Math.max(1, Math.floor(Number.isFinite(rc.maxAttempts) ? Number(rc.maxAttempts) : 15));
    this.resumeToken = options.network.resumeId ?? null;
    this.resumeOnConnect = Boolean(options.network.resumeId);
    this.openTransport();
  }

  private openTransport(): void {
    if (!this.reuseTransport && this.transport) {
      const old = this.transport;
      this.transport = null;
      try {
        old.close();
      } catch {
        // already closed
      }
    }
    let t: GameTransport;
    try {
      t = this.makeTransport();
    } catch (error) {
      this.handleTransportError(error instanceof Error ? error.message : 'Could not open connection');
      return;
    }
    this.transport = t;
    t.onOpen = () => {
      if (this.disposed || this.terminal || this.transport !== t) return;
      this.sendJoin();
    };
    t.onMessage = (text) => {
      if (this.disposed || this.transport !== t) return;
      this.handleServerText(text);
    };
    t.onClose = (closeInfo) => {
      if (this.disposed || this.transport !== t) return;
      this.handleClose(closeInfo);
    };
    t.onError = (message) => {
      if (this.disposed || this.transport !== t) return;
      this.handleTransportError(message);
    };
    try {
      t.connect();
    } catch (error) {
      this.handleTransportError(error instanceof Error ? error.message : 'Could not open connection');
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private resetExtrapolation(): void {
    this.prevEnemyPos.clear();
    this.prevProjectilePos.clear();
    this.prevAircraftPos.clear();
    this.enemyVel.clear();
    this.projectileVel.clear();
    this.aircraftVel.clear();
    this.lastStateAt = 0;
    this.extrapolatedMs = 0;
  }

  private sendJoin(): void {
    const card = sanitizePlayerCard(
      this.network.playerCard ?? createDefaultPlayerCard(this.network.playerName ?? 'DemoPlayer'),
      this.network.playerName ?? 'Player',
    );
    const resuming = Boolean(this.resumeOnConnect && this.resumeToken);
    const roomId = this.everJoined ? this.info.roomId : this.network.roomId;
    const message: ClientMessage = {
      type: 'join',
      version: PROTOCOL_VERSION,
      ...(roomId ? { roomId } : {}),
      ...(!resuming && !this.everJoined && this.network.createRules
        ? {
            create: {
              rules: this.network.createRules,
              ...(this.network.createSettings ? { settings: this.network.createSettings } : {}),
            },
          }
        : {}),
      player: { name: card.username, card, ...(resuming && this.resumeToken ? { resume: this.resumeToken } : {}) },
    };
    this.transport?.send(JSON.stringify(message));
  }

  private notify(): void {
    if (this.disposed) return;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Listener failures must not break the network loop.
      }
    }
  }

  private applyLobbyInfo(lobby: NonNullable<ConnectionInfo['lobby']>): void {
    this.info.lobby = lobby;
    this.info.phase = lobby.phase;
    this.info.players = lobby.players;
    this.info.roomId = lobby.id;
    this.info.speed = parseGameSpeed(lobby.settings.speed) ?? 1;
    if (lobby.phase === 'lobby') {
      this.info.paused = false;
      this.info.controlRequest = null;
      this.info.controlCooldownMs = 0;
    }
    const self = lobby.players.find((p) => p.id === this.info.playerId);
    if (self) this.info.permissions = sanitizePermissionMap(self.permissions, lobby.hostId === self.id ? ALL_PERMISSIONS : DEFAULT_PLAYER_PERMISSIONS);
  }

  private computeVisualVelocities(fresh: Simulation, now: number): void {
    const elapsed = this.lastStateAt > 0 ? (now - this.lastStateAt) / 1000 : 0;
    const valid = elapsed > 0.004 && elapsed < 0.6;
    const nextEnemyPos = new Map<number, { x: number; y: number }>();
    const enemyVel = new Map<number, { vx: number; vy: number }>();
    for (const e of fresh.enemies.values()) {
      if (!e.alive) continue;
      nextEnemyPos.set(e.id, { x: e.x, y: e.y });
      if (!valid) continue;
      const prev = this.prevEnemyPos.get(e.id);
      if (!prev) continue;
      let vx = (e.x - prev.x) / elapsed;
      let vy = (e.y - prev.y) / elapsed;
      // Teleports / wave spawns jump far; never extrapolate those.
      if (Math.hypot(vx, vy) > 16) { vx = 0; vy = 0; }
      enemyVel.set(e.id, { vx, vy });
    }
    const nextProjectilePos = new Map<number, { x: number; y: number }>();
    const projectileVel = new Map<number, { vx: number; vy: number }>();
    for (const pr of fresh.projectiles) {
      nextProjectilePos.set(pr.id, { x: pr.x, y: pr.y });
      if (!valid) continue;
      const prev = this.prevProjectilePos.get(pr.id);
      if (!prev) continue;
      let vx = (pr.x - prev.x) / elapsed;
      let vy = (pr.y - prev.y) / elapsed;
      if (Math.hypot(vx, vy) > 32) { vx = 0; vy = 0; }
      projectileVel.set(pr.id, { vx, vy });
    }
    const nextAircraftPos = new Map<number, { x: number; y: number }>();
    const aircraftVel = new Map<number, { vx: number; vy: number }>();
    for (const a of fresh.playerAircraft) {
      nextAircraftPos.set(a.id, { x: a.x, y: a.y });
      if (!valid) continue;
      const prev = this.prevAircraftPos.get(a.id);
      if (!prev) continue;
      let vx = (a.x - prev.x) / elapsed;
      let vy = (a.y - prev.y) / elapsed;
      if (Math.hypot(vx, vy) > 26) { vx = 0; vy = 0; }
      aircraftVel.set(a.id, { vx, vy });
    }
    this.prevEnemyPos = nextEnemyPos;
    this.prevProjectilePos = nextProjectilePos;
    this.prevAircraftPos = nextAircraftPos;
    this.enemyVel = enemyVel;
    this.projectileVel = projectileVel;
    this.aircraftVel = aircraftVel;
    this.lastStateAt = now;
    this.extrapolatedMs = 0;
  }

  private handleServerText(text: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    const message = parseServerMessage(parsed);
    if (!message) return;
    this.handleServerMessage(message);
  }

  private handleServerMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome': {
        if (message.version !== PROTOCOL_VERSION) {
          this.failTerminal('version_mismatch', `Server protocol v${message.version} is not compatible with v${PROTOCOL_VERSION}`);
          return;
        }
        this.everJoined = true;
        this.resumeOnConnect = true;
        if (message.resumeToken) this.resumeToken = message.resumeToken;
        this.clearReconnectTimer();
        this.reconnectAttempt = 0;
        this.pending.clear();
        this.terminal = false;
        this.info.roomId = message.roomId;
        this.info.playerId = message.playerId;
        this.applyLobbyInfo(message.lobby);
        this.info.status = 'connected';
        this.info.error = undefined;
        this.info.errorCode = undefined;
        this.info.reconnectAttempt = undefined;
        this.notify();
        break;
      }
      case 'lobby': {
        this.applyLobbyInfo(message.lobby);
        this.info.error = undefined;
        this.info.errorCode = undefined;
        this.notify();
        break;
      }
      case 'gameStart': {
        this.applyLobbyInfo({ ...message.lobby, phase: 'playing' });
        this.info.paused = false;
        this.info.controlRequest = null;
        this.info.controlCooldownMs = 0;
        this.info.error = undefined;
        this.info.errorCode = undefined;
        this.notify();
        break;
      }
      case 'speed': {
        const speed = parseGameSpeed(message.speed);
        if (speed !== null) {
          this.info.speed = speed;
          this.notify();
        }
        break;
      }
      case 'state': {
        try {
          const fresh = Simulation.fromSerialized(message.snapshot);
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          this.computeVisualVelocities(fresh, nowMs);
          // Keep the same Simulation object so every renderer/UI reference stays valid.
          Object.assign(this.sim, fresh);
          // The snapshot is shared room state; bind its wallet/territory queries to this client's seat.
          this.sim.setActivePlayer(this.info.playerId);
          // Prediction events are never surfaced; only server-authoritative events drive feedback.
          (this.sim as unknown as { events: SimEvent[] }).events = [];
          if (typeof message.autoWaves === 'boolean') this.info.autoWaves = message.autoWaves;
          if (typeof message.autoWaveIn === 'number') this.info.autoWaveIn = message.autoWaveIn;
          this.info.paused = Boolean(message.paused);
          this.info.controlRequest = message.request ?? null;
          this.info.controlCooldownMs = this.info.playerId ? message.cooldowns?.[this.info.playerId] ?? 0 : 0;
          this.hasState = true;
          if (message.events.length > 0) {
            for (const ev of message.events) this.serverEvents.push(ev);
            if (this.serverEvents.length > 6000) this.serverEvents.splice(0, this.serverEvents.length - 6000);
          }
          this.info.status = 'connected';
          this.info.error = undefined;
          this.info.errorCode = undefined;
          this.notify();
        } catch {
          this.info.status = 'error';
          this.info.errorCode = 'bad_state';
          this.info.error = 'Failed to apply state received from the server';
          this.notify();
        }
        break;
      }
      case 'players': {
        this.info.players = message.players;
        this.notify();
        break;
      }
      case 'actionResult': {
        const action = this.pending.get(message.seq);
        this.pending.delete(message.seq);
        if (!message.result.ok && action) {
          try {
            this.rejectHandler(action, message.result);
          } catch {
            // ignore handler errors
          }
        }
        break;
      }
      case 'error': {
        this.info.error = message.message;
        this.info.errorCode = message.code;
        if (message.fatal) {
          this.failTerminal(message.code, message.message);
          return;
        }
        this.notify();
        break;
      }
      case 'pong':
        break;
      default:
        break;
    }
  }

  private failTerminal(code: string, message: string): void {
    this.terminal = true;
    this.clearReconnectTimer();
    this.info.status = 'error';
    this.info.error = message;
    this.info.errorCode = code;
    this.info.reconnectAttempt = undefined;
    this.notify();
    const t = this.transport;
    try {
      t?.close();
    } catch {
      // already closed
    }
  }

  private handleClose(closeInfo?: { code?: number; reason?: string }): void {
    if (this.disposed || this.terminal) return;
    this.pending.clear();
    this.resetExtrapolation();
    const reason = closeInfo?.reason?.trim();
    const detail = reason || (closeInfo?.code ? `socket closed (${closeInfo.code})` : undefined);
    this.scheduleReconnect(detail);
  }

  private handleTransportError(message: string): void {
    if (this.disposed || this.terminal) return;
    // A socket error is normally followed by a close event; only schedule here if we are not connected yet.
    if (this.info.status === 'connected') return;
    this.scheduleReconnect(`connection error: ${message}`);
  }

  private scheduleReconnect(detail?: string): void {
    if (this.disposed || this.terminal || this.reconnectTimer !== null) return;
    if (this.reconnectAttempt >= this.reconnectMaxAttempts) {
      this.terminal = true;
      this.info.status = 'error';
      this.info.errorCode = 'reconnect_failed';
      this.info.reconnectAttempt = undefined;
      this.info.error = this.everJoined
        ? `Lost connection to the room${detail ? ` (${detail})` : ''} — could not reconnect after ${this.reconnectMaxAttempts} attempts. The server or room may be gone; return to the menu to rejoin.`
        : `Could not reach the server${detail ? ` (${detail})` : ''} after ${this.reconnectMaxAttempts} attempts. Check the address and that the host server is running.`;
      this.notify();
      return;
    }
    this.reconnectAttempt++;
    this.info.status = 'reconnecting';
    this.info.reconnectAttempt = this.reconnectAttempt;
    this.info.errorCode = undefined;
    const lead = this.everJoined ? 'Connection lost' : 'Could not reach the server';
    const suffix = detail ? ` (${detail})` : '';
    this.info.error = `${lead}${suffix}. Reconnecting — attempt ${this.reconnectAttempt}/${this.reconnectMaxAttempts}…`;
    this.notify();
    const delay = Math.min(this.reconnectMaxDelayMs, this.reconnectBaseDelayMs * Math.pow(2, this.reconnectAttempt - 1));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.disposed || this.terminal) return;
      this.openTransport();
    }, delay);
  }

  dispatch(action: PlayerAction): ActionResult {
    if (this.info.phase === 'lobby') {
      return { ok: false, reason: 'Waiting in the lobby — the host must start the match first' };
    }
    if (this.info.status !== 'connected' || !this.hasState) {
      const reason =
        this.info.status === 'connecting'
          ? 'Connecting to server…'
          : this.info.status === 'reconnecting'
            ? 'Connection lost — reconnecting to the room…'
            : this.info.error ?? 'Not connected to a server';
      return { ok: false, reason };
    }
    // Responsive prediction: validate/apply to the shadow state for immediate UI feedback.
    // The server remains authoritative; the next state snapshot overwrites this shadow.
    const prediction = applyAction(this.sim, action);
    (this.sim as unknown as { events: SimEvent[] }).events = [];
    if (!prediction.ok) return prediction;
    const seq = ++this.seq;
    const envelope: ClientMessage = { type: 'action', seq, action };
    if (!this.sendRaw(envelope)) return { ok: false, reason: 'Connection lost — could not send the action' };
    this.pending.set(seq, action);
    return prediction;
  }

  advance(dt: number): void {
    // Server-authoritative simulation only; this only smooths the visual positions of moving entities
    // between snapshots (capped extrapolation) so remote gameplay renders smoothly at display refresh rate.
    if (this.info.status !== 'connected' || this.info.phase !== 'playing' || !this.hasState) return;
    const dtSec = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 0));
    if (dtSec <= 0 || this.extrapolatedMs >= 130) return;
    const use = Math.min(dtSec, (130 - this.extrapolatedMs) / 1000);
    this.extrapolatedMs += use * 1000;
    for (const e of this.sim.enemies.values()) {
      const v = this.enemyVel.get(e.id);
      if (!v) continue;
      e.x += v.vx * use;
      e.y += v.vy * use;
    }
    for (const pr of this.sim.projectiles) {
      const v = this.projectileVel.get(pr.id);
      if (!v) continue;
      pr.x += v.vx * use;
      pr.y += v.vy * use;
    }
    for (const a of this.sim.playerAircraft) {
      const v = this.aircraftVel.get(a.id);
      if (!v) continue;
      a.x += v.vx * use;
      a.y += v.vy * use;
    }
  }

  drainEvents(): SimEvent[] {
    if (this.serverEvents.length === 0) return [];
    const events = this.serverEvents;
    this.serverEvents = [];
    return events;
  }

  serialize(): SerializedSim | null {
    return null;
  }

  setMaxActiveEnemies(_limit: number): void {
    // Enemy caps are enforced by the server.
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  connection(): ConnectionInfo {
    return {
      ...this.info,
      players: [...this.info.players],
      permissions: { ...this.info.permissions },
      lobby: this.info.lobby
        ? {
            ...this.info.lobby,
            settings: { ...this.info.lobby.settings, rules: { ...this.info.lobby.settings.rules }, enabledMods: [...this.info.lobby.settings.enabledMods] },
            players: [...this.info.lobby.players],
            chat: [...this.info.lobby.chat],
          }
        : null,
    };
  }

  private sendRaw(message: ClientMessage): boolean {
    const t = this.transport;
    if (this.disposed || !t || this.info.status !== 'connected') return false;
    try {
      t.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private sendLobbyEnvelope(message: ClientMessage): boolean {
    if (this.info.phase !== 'lobby') return false;
    return this.sendRaw(message);
  }

  updateLobbySettings(settings: LobbySettingsInput): boolean {
    return this.sendLobbyEnvelope({ type: 'updateLobby', settings });
  }

  sendLobbyChat(text: string, kind: 'text' | 'preset' = 'text'): boolean {
    // Room chat is allowed both in the pre-game lobby and during the match.
    if (this.info.phase === null) return false;
    return this.sendRaw({ type: 'lobbyChat', text, kind });
  }

  updatePlayerCard(card: PlayerCardInfo): boolean {
    return this.sendLobbyEnvelope({ type: 'updateCard', card: sanitizePlayerCard(card) });
  }

  setReady(ready: boolean): boolean {
    return this.sendLobbyEnvelope({ type: 'setReady', ready: Boolean(ready) });
  }

  /** Starts the match (or requests a rematch after a finished game); optional settings patch applies first. */
  startGame(settings?: LobbySettingsInput): boolean {
    if (this.disposed || this.info.status !== 'connected') return false;
    if (this.info.phase === 'playing') {
      // Rematch request: only meaningful once the current match has finished; the server checks permission.
      if (this.sim.status === 'playing') return false;
      return this.sendRaw({ type: 'startGame' });
    }
    if (settings && !this.sendLobbyEnvelope({ type: 'updateLobby', settings })) return false;
    return this.sendLobbyEnvelope({ type: 'startGame' });
  }

  returnToLobby(): boolean {
    if (this.info.phase !== 'playing') return false;
    return this.sendRaw({ type: 'returnToLobby' });
  }

  /** Requests a shared speed change; the server authorises via the changeSpeed permission and broadcasts to everyone. */
  setGameSpeed(speed: number): boolean {
    const next = parseGameSpeed(speed);
    if (next === null || this.info.phase === null) return false;
    return this.sendRaw({ type: 'setSpeed', speed: next });
  }

  /** Requests pause/resume in a versus match; the opposing side must accept or reject. */
  requestPause(paused: boolean): boolean {
    if (this.info.phase !== 'playing') return false;
    return this.sendRaw({ type: 'requestPause', paused: Boolean(paused) });
  }

  /** Accepts or rejects the pending versus control request. */
  respondRequest(id: string, accept: boolean): boolean {
    if (this.info.phase !== 'playing') return false;
    if (!/^[\w-]{1,64}$/.test(id)) return false;
    return this.sendRaw({ type: 'respondRequest', id, accept: Boolean(accept) });
  }

  /** Requests a shared auto-next-wave toggle; the server runs one countdown for the whole room. */
  setAutoWaves(enabled: boolean): boolean {
    if (this.info.phase !== 'playing') return false;
    if (!this.sendRaw({ type: 'setAutoWaves', enabled })) return false;
    // Optimistic UI; the next authoritative state snapshot confirms it.
    this.info.autoWaves = enabled;
    this.info.autoWaveIn = 0;
    this.notify();
    return true;
  }

  retryConnection(): boolean {
    if (this.disposed) return false;
    if (this.info.status === 'connected' || this.info.status === 'connecting') return false;
    if (this.terminal && this.info.errorCode !== 'reconnect_failed') return false;
    this.clearReconnectTimer();
    this.terminal = false;
    this.reconnectAttempt = 1;
    this.info.status = 'reconnecting';
    this.info.errorCode = undefined;
    this.info.reconnectAttempt = 1;
    this.info.error = this.everJoined ? 'Reconnecting to the room…' : 'Connecting to the server…';
    this.notify();
    this.openTransport();
    return true;
  }

  setRejectHandler(handler: (action: PlayerAction, result: ActionResult) => void): void {
    this.rejectHandler = handler;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearReconnectTimer();
    this.pending.clear();
    const t = this.transport;
    this.transport = null;
    if (t) {
      if (this.info.status === 'connected') {
        try {
          t.send(JSON.stringify({ type: 'leave' } satisfies ClientMessage));
        } catch {
          // best-effort leave; socket may already be closing
        }
      }
      try {
        t.close();
      } catch {
        // already closed
      }
    }
    this.listeners.clear();
    this.resetExtrapolation();
  }
}

export function createLocalController(rules: GameRules, save?: SaveGame | null): LocalController {
  return new LocalController(rules, save);
}

export function createRemoteController(options: RemoteControllerOptions): RemoteController {
  return new RemoteController(options);
}
