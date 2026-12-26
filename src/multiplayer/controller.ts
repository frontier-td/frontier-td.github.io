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
  createDefaultPlayerCard,
  parseServerMessage,
  PROTOCOL_VERSION,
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
  startGame(settings?: LobbySettingsInput): boolean;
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

  startGame(_settings?: LobbySettingsInput): boolean {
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

export interface RemoteControllerOptions {
  rules: GameRules;
  network: NetworkOptions;
  /** Injectable transport (tests); defaults to a browser WebSocket. */
  transport?: GameTransport;
}

export class RemoteController implements GameController {
  readonly mode = 'client' as const;
  readonly local = false;
  readonly sim: Simulation;

  private readonly network: NetworkOptions;
  private readonly transport: GameTransport;
  private readonly listeners = new Set<() => void>();
  private readonly pending = new Map<number, PlayerAction>();
  private serverEvents: SimEvent[] = [];
  private info: ConnectionInfo;
  private seq = 0;
  private hasState = false;
  private disposed = false;
  private rejectHandler: (action: PlayerAction, result: ActionResult) => void = () => undefined;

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
    };
    this.transport = options.transport ?? createWebSocketTransport(options.network.url);
    this.transport.onOpen = () => this.sendJoin();
    this.transport.onMessage = (text) => this.handleServerText(text);
    this.transport.onClose = (closeInfo) => this.handleClose(closeInfo);
    this.transport.onError = (message) => this.handleTransportError(message);
    this.transport.connect();
  }

  private sendJoin(): void {
    const card = sanitizePlayerCard(
      this.network.playerCard ?? createDefaultPlayerCard(this.network.playerName ?? 'DemoPlayer'),
      this.network.playerName ?? 'Player',
    );
    const message: ClientMessage = {
      type: 'join',
      version: PROTOCOL_VERSION,
      ...(this.network.roomId ? { roomId: this.network.roomId } : {}),
      ...(this.network.createRules
        ? {
            create: {
              rules: this.network.createRules,
              ...(this.network.createSettings ? { settings: this.network.createSettings } : {}),
            },
          }
        : {}),
      player: { name: card.username, card },
    };
    this.transport.send(JSON.stringify(message));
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
          this.info.status = 'error';
          this.info.error = `Server protocol v${message.version} is not compatible with v${PROTOCOL_VERSION}`;
          this.notify();
          this.transport.close();
          return;
        }
        this.info.roomId = message.roomId;
        this.info.playerId = message.playerId;
        this.info.players = message.players;
        this.info.phase = message.phase;
        this.info.lobby = message.lobby;
        this.info.status = 'connected';
        this.info.error = undefined;
        this.notify();
        break;
      }
      case 'lobby': {
        this.info.roomId = message.lobby.id;
        this.info.phase = message.lobby.phase;
        this.info.lobby = message.lobby;
        this.info.players = message.lobby.players;
        this.info.error = undefined;
        this.notify();
        break;
      }
      case 'gameStart': {
        this.info.phase = 'playing';
        this.info.lobby = { ...message.lobby, phase: 'playing' };
        this.info.players = message.lobby.players;
        this.info.error = undefined;
        this.notify();
        break;
      }
      case 'state': {
        try {
          const fresh = Simulation.fromSerialized(message.snapshot);
          // Keep the same Simulation object so every renderer/UI reference stays valid.
          Object.assign(this.sim, fresh);
          // Prediction events are never surfaced; only server-authoritative events drive feedback.
          (this.sim as unknown as { events: SimEvent[] }).events = [];
          this.hasState = true;
          if (message.events.length > 0) {
            for (const ev of message.events) this.serverEvents.push(ev);
            if (this.serverEvents.length > 6000) this.serverEvents.splice(0, this.serverEvents.length - 6000);
          }
          this.info.status = 'connected';
          this.info.error = undefined;
          this.notify();
        } catch {
          this.info.status = 'error';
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
        if (message.fatal) {
          this.info.status = 'error';
          this.notify();
        }
        break;
      }
      case 'pong':
        break;
      default:
        break;
    }
  }

  private handleClose(closeInfo?: { code?: number; reason?: string }): void {
    if (this.disposed) return;
    if (this.info.status !== 'error') this.info.status = 'disconnected';
    if (!this.info.error) {
      const reason = closeInfo?.reason?.trim();
      this.info.error = reason ? `Disconnected: ${reason}` : 'Disconnected from server';
    }
    this.notify();
  }

  private handleTransportError(message: string): void {
    if (this.disposed) return;
    if (this.info.status !== 'connected') {
      this.info.status = 'error';
      this.info.error = `Connection failed: ${message}`;
      this.notify();
    }
  }

  dispatch(action: PlayerAction): ActionResult {
    if (this.info.status !== 'connected' || !this.hasState) {
      const reason =
        this.info.phase === 'lobby'
          ? 'Waiting in the lobby — the host must start the match first'
          : this.info.status === 'connecting'
            ? 'Connecting to server…'
            : this.info.error ?? 'Not connected to a server';
      return { ok: false, reason };
    }
    // Responsive prediction: validate/apply to the shadow state for immediate UI feedback.
    // The server remains authoritative; the next state snapshot overwrites this shadow.
    const prediction = applyAction(this.sim, action);
    (this.sim as unknown as { events: SimEvent[] }).events = [];
    if (!prediction.ok) return prediction;
    const seq = ++this.seq;
    this.pending.set(seq, action);
    const envelope: ClientMessage = { type: 'action', seq, action };
    this.transport.send(JSON.stringify(envelope));
    return prediction;
  }

  advance(_dt: number): void {
    // Server-authoritative time only.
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

  private sendLobbyEnvelope(message: ClientMessage): boolean {
    if (this.disposed || this.info.status !== 'connected' || this.info.phase !== 'lobby') return false;
    try {
      this.transport.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  updateLobbySettings(settings: LobbySettingsInput): boolean {
    return this.sendLobbyEnvelope({ type: 'updateLobby', settings });
  }

  sendLobbyChat(text: string, kind: 'text' | 'preset' = 'text'): boolean {
    return this.sendLobbyEnvelope({ type: 'lobbyChat', text, kind });
  }

  updatePlayerCard(card: PlayerCardInfo): boolean {
    return this.sendLobbyEnvelope({ type: 'updateCard', card: sanitizePlayerCard(card) });
  }

  /** Host starts the match; an optional settings patch is applied first in the same ordered stream. */
  startGame(settings?: LobbySettingsInput): boolean {
    if (settings && !this.sendLobbyEnvelope({ type: 'updateLobby', settings })) return false;
    return this.sendLobbyEnvelope({ type: 'startGame' });
  }

  setRejectHandler(handler: (action: PlayerAction, result: ActionResult) => void): void {
    this.rejectHandler = handler;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pending.clear();
    this.listeners.clear();
    this.transport.close();
  }
}

export function createLocalController(rules: GameRules, save?: SaveGame | null): LocalController {
  return new LocalController(rules, save);
}

export function createRemoteController(options: RemoteControllerOptions): RemoteController {
  return new RemoteController(options);
}
