// Wire protocol shared by the browser client and the authoritative server.
// Every gameplay mutation crosses the boundary as a serialisable PlayerAction;
// pre-game lobby messages configure the room, exchange player cards and chat.

import { normalizeRules } from '../sim/rules';
import type { GameRules, SerializedSim, SimEvent, SimStatus } from '../sim/types';
import { sanitizeAction, type ActionResult, type PlayerAction } from './actions';

export const PROTOCOL_VERSION = 4;
export const DEFAULT_SERVER_PORT = 8787;
export const DEFAULT_SERVER_URL = 'ws://localhost:8787';

export type LobbyPhase = 'lobby' | 'playing';

export const PRESET_AVATARS = ['default', 'pilot', 'vanguard', 'ranger', 'sentinel', 'medic', 'tech', 'raider'] as const;
export type PresetAvatarId = (typeof PRESET_AVATARS)[number];

export const AVATAR_PRESET_META: Record<PresetAvatarId, { label: string; glyph: string }> = {
  default: { label: 'Recruit', glyph: '◆' },
  pilot: { label: 'Pilot', glyph: '✈' },
  vanguard: { label: 'Vanguard', glyph: '⛨' },
  ranger: { label: 'Ranger', glyph: '◎' },
  sentinel: { label: 'Sentinel', glyph: '★' },
  medic: { label: 'Medic', glyph: '✚' },
  tech: { label: 'Technician', glyph: '⚙' },
  raider: { label: 'Raider', glyph: '⚡' },
};

export const PRESET_CHAT_MESSAGES: readonly string[] = [
  'Ready!',
  'Start when you are ready',
  'Give me a moment',
  'I will build the defences',
  'Please cover the left flank',
  'Good luck!',
  'GG',
];

export const GAME_SPEEDS = [1, 2, 3] as const;
export type GameSpeed = (typeof GAME_SPEEDS)[number];

/** Cooldown applied to the requester after the opposing party rejects a versus control request. */
export const CONTROL_REJECT_COOLDOWN_MS = 20_000;

export type ControlRequestKind = 'speed' | 'pause' | 'resume';

/** Pending versus-mode request that the opposing party must accept or reject. */
export interface ControlRequestInfo {
  id: string;
  kind: ControlRequestKind;
  /** Requested shared speed when kind === 'speed'. */
  speed?: GameSpeed;
  requestedBy: string;
  requestedByName: string;
  /** Player ids on the opposing side who may accept or reject. */
  targetIds: string[];
  createdAt: number;
}

export const PERMISSION_KEYS = ['startGame', 'editSettings', 'changeSpeed', 'chat'] as const;
export type PermissionKey = (typeof PERMISSION_KEYS)[number];
export type PermissionMap = Record<PermissionKey, boolean>;

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  startGame: 'Start game',
  editSettings: 'Edit lobby settings',
  changeSpeed: 'Change game speed',
  chat: 'Lobby chat',
};

export const ALL_PERMISSIONS: PermissionMap = { startGame: true, editSettings: true, changeSpeed: true, chat: true };
export const DEFAULT_PLAYER_PERMISSIONS: PermissionMap = { startGame: false, editSettings: false, changeSpeed: false, chat: true };

/** Server-wide defaults editable from the Server settings admin page. */
export interface ServerConfig {
  name: string;
  motd: string;
  defaultSpeed: GameSpeed;
  defaultPermissions: PermissionMap;
  /** Per-username (lowercase keys) permission overrides. */
  userPermissions: Record<string, Partial<PermissionMap>>;
}

export interface ServerConfigInput {
  name?: string;
  motd?: string;
  defaultSpeed?: number;
  defaultPermissions?: Partial<PermissionMap>;
}

export interface AdminPlayerInfo {
  id: string;
  name: string;
  level: number;
  host?: boolean;
  permissions: PermissionMap;
  overridden?: boolean;
}

export interface AdminRoomInfo {
  id: string;
  name: string;
  phase: LobbyPhase;
  speed: GameSpeed;
  players: AdminPlayerInfo[];
}

export const LOBBY_LIMITS = {
  nameMax: 40,
  usernameMax: 24,
  taglineMax: 60,
  chatMax: 240,
  chatHistory: 100,
  modsMax: 32,
  modIdMax: 120,
  minLevelMax: 999,
  maxPlayersMin: 1,
  maxPlayersMax: 8,
  avatarDataUrlMax: 60_000,
} as const;

export interface PlayerCardStats {
  level: number;
  experience: number;
  experienceToNextLevel: number;
  totalExperienceEarned: number;
  researchPoints: number;
  wavesCleared: number;
  maxWave: number;
  totalKills: number;
  bossKills: number;
  victories: number;
  defeats: number;
  playTimeSec: number;
  achievements: number;
  /** Persistent research stage ids unlocked by this player (omitted by legacy clients). */
  unlockedResearch?: string[];
}

export interface PlayerCardInfo {
  username: string;
  /** Preset id (e.g. `pilot`) or a bounded `data:image/...;base64,...` thumbnail. */
  avatar: string;
  /** Hex accent color used on chat names and player cards. */
  accent: string;
  tagline: string;
  stats: PlayerCardStats;
}

export interface PlayerInfo {
  id: string;
  name: string;
  host?: boolean;
  /** False while the player's connection is dropped and their seat is held for reconnect. */
  online?: boolean;
  /** True when the player has readied up in the lobby; the host is always implicitly ready. */
  ready: boolean;
  card: PlayerCardInfo;
  /** Effective permissions in this room (host always has all). */
  permissions: PermissionMap;
}

export interface LobbyChatMessage {
  id: string;
  /** Null for system notices. */
  playerId: string | null;
  name: string;
  accent: string;
  text: string;
  kind: 'text' | 'preset' | 'system';
  ts: number;
}

export interface LobbySettings {
  name: string;
  rules: GameRules;
  enabledMods: string[];
  /** Minimum player-card level allowed to join; 0 disables level gating. */
  minLevel: number;
  maxPlayers: number;
  /** Shared simulation game speed (1×, 2× or 3×). */
  speed: GameSpeed;
  /** Incremented by the server whenever settings change. */
  revision: number;
}

export interface LobbySettingsInput {
  name?: string;
  rules?: Partial<GameRules>;
  enabledMods?: string[];
  minLevel?: number;
  maxPlayers?: number;
  speed?: number;
}

export interface LobbyState {
  id: string;
  name: string;
  hostId: string | null;
  phase: LobbyPhase;
  settings: LobbySettings;
  players: PlayerInfo[];
  chat: LobbyChatMessage[];
  createdAt: number;
}

export interface RoomCreateSpec {
  rules: GameRules;
  name?: string;
  settings?: LobbySettingsInput;
}

export type ClientMessage =
  | { type: 'join'; version: number; roomId?: string; create?: RoomCreateSpec; player?: { id?: string; name?: string; card?: PlayerCardInfo; resume?: string } }
  | { type: 'action'; seq: number; action: PlayerAction }
  | { type: 'updateLobby'; settings: LobbySettingsInput }
  | { type: 'setSpeed'; speed: number }
  | { type: 'requestPause'; paused: boolean }
  | { type: 'respondRequest'; id: string; accept: boolean }
  | { type: 'setAutoWaves'; enabled: boolean }
  | { type: 'setReady'; ready: boolean }
  | { type: 'lobbyChat'; text: string; kind?: 'text' | 'preset' }
  | { type: 'updateCard'; card: PlayerCardInfo }
  | { type: 'startGame' }
  | { type: 'returnToLobby' }
  | { type: 'leave' }
  | { type: 'adminLogin'; password: string }
  | { type: 'adminLogout' }
  | { type: 'adminUpdateConfig'; config: ServerConfigInput }
  | { type: 'adminSetUserPermissions'; username: string; permissions: Partial<PermissionMap> | null }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | {
      type: 'welcome';
      version: number;
      roomId: string;
      playerId: string;
      phase: LobbyPhase;
      rules: GameRules;
      players: PlayerInfo[];
      lobby: LobbyState;
      snapshotRateHz: number;
      /** Opaque token used to resume this seat after a dropped connection. */
      resumeToken?: string;
      /** True when this welcome restored an existing seat after a reconnect. */
      resumed?: boolean;
    }
  | { type: 'lobby'; lobby: LobbyState }
  | { type: 'gameStart'; rules: GameRules; lobby: LobbyState }
  | { type: 'speed'; speed: GameSpeed }
  | {
      type: 'state';
      tick: number;
      time: number;
      status: SimStatus;
      snapshot: SerializedSim;
      events: SimEvent[];
      autoWaves?: boolean;
      autoWaveIn?: number;
      /** True while the match is paused by an accepted versus request. */
      paused?: boolean;
      /** Pending versus control request awaiting an answer from the opposing side. */
      request?: ControlRequestInfo | null;
      /** Remaining reject cooldown per requester id, in milliseconds. */
      cooldowns?: Record<string, number>;
    }
  | { type: 'players'; players: PlayerInfo[] }
  | { type: 'adminState'; config: ServerConfig; rooms: AdminRoomInfo[] }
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
  /** Initial lobby configuration when hosting. */
  createSettings?: LobbySettingsInput;
  playerName?: string;
  playerCard?: PlayerCardInfo;
  /** Optional stable resume token (auto-generated by RemoteController) for reconnecting to the same seat. */
  resumeId?: string;
}

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error';

/** Snapshot of the network session, exposed to the HUD and pre-game lobby. */
export interface ConnectionInfo {
  url: string;
  roomId: string | null;
  playerId: string | null;
  status: ConnectionStatus;
  error?: string;
  /** Server error code for the last error (e.g. room_not_found, level_gate, no_permission). */
  errorCode?: string;
  /** Current reconnect attempt number while status === 'reconnecting'. */
  reconnectAttempt?: number;
  players: PlayerInfo[];
  /** Null until the server welcomes the client; lobby before start, playing afterwards. */
  phase: LobbyPhase | null;
  lobby: LobbyState | null;
  /** Shared room game speed (authoritative for clients). */
  speed: GameSpeed;
  /** Shared room auto-next-wave setting (authoritative for clients). */
  autoWaves: boolean;
  /** Seconds until the server starts the next wave automatically when autoWaves is on. */
  autoWaveIn: number;
  /** True while the room simulation is paused (versus request accepted). */
  paused: boolean;
  /** Pending versus control request awaiting the opposing side. */
  controlRequest: ControlRequestInfo | null;
  /** Remaining cooldown (ms) before this player may send another control request. */
  controlCooldownMs: number;
  /** Effective permissions for this player in the current room. */
  permissions: PermissionMap;
}

// ---------------------------------------------------------------------------
// Sanitizers / helpers (shared by client, server and tests)
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function nonNegInt(v: unknown, fallback = 0, max = 1_000_000_000): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return fallback;
  return Math.min(max, Math.floor(v));
}

function finiteInt(v: unknown, fallback: number, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v)));
}

function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function sanitizeEnabledMods(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (out.length >= LOBBY_LIMITS.modsMax) break;
    if (typeof value !== 'string') continue;
    const id = value.trim().slice(0, LOBBY_LIMITS.modIdMax);
    if (!id || !/^[\w.:/-]+$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function sanitizeSpeed(raw: unknown, fallback: GameSpeed = 1): GameSpeed {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : NaN;
  return (GAME_SPEEDS as readonly number[]).includes(n) ? (n as GameSpeed) : fallback;
}

/** Strict speed parser for client messages: rejects values outside 1/2/3. */
export function parseGameSpeed(raw: unknown): GameSpeed | null {
  const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : NaN;
  return (GAME_SPEEDS as readonly number[]).includes(n) ? (n as GameSpeed) : null;
}

/** Validates a pending control request from a server state message. */
export function sanitizeControlRequest(raw: unknown): ControlRequestInfo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : '';
  const kind = raw.kind === 'speed' || raw.kind === 'pause' || raw.kind === 'resume' ? raw.kind : null;
  const requestedBy = typeof raw.requestedBy === 'string' ? raw.requestedBy.slice(0, 80) : '';
  if (!id || !kind || !requestedBy) return null;
  const speed = kind === 'speed' ? sanitizeSpeed(raw.speed, 1) : undefined;
  const targetIds = Array.isArray(raw.targetIds)
    ? raw.targetIds.filter((v): v is string => typeof v === 'string').slice(0, 16)
    : [];
  return {
    id,
    kind,
    ...(speed !== undefined ? { speed } : {}),
    requestedBy,
    requestedByName: cleanText(raw.requestedByName, LOBBY_LIMITS.usernameMax) || 'Player',
    targetIds,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : 0,
  };
}

export function sanitizePermissionMap(raw: unknown, base: PermissionMap = DEFAULT_PLAYER_PERMISSIONS): PermissionMap {
  const r = isRecord(raw) ? raw : {};
  const out: PermissionMap = { ...base };
  for (const key of PERMISSION_KEYS) {
    if (typeof r[key] === 'boolean') out[key] = r[key] as boolean;
  }
  return out;
}

export function sanitizePermissionPatch(raw: unknown): Partial<PermissionMap> {
  const r = isRecord(raw) ? raw : {};
  const out: Partial<PermissionMap> = {};
  for (const key of PERMISSION_KEYS) {
    if (typeof r[key] === 'boolean') out[key] = r[key] as boolean;
  }
  return out;
}

export function createDefaultServerConfig(): ServerConfig {
  return {
    name: 'FRONTIER Community Server',
    motd: '',
    defaultSpeed: 1,
    defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS },
    userPermissions: {},
  };
}

function cleanUserPermissions(raw: unknown): Record<string, Partial<PermissionMap>> {
  const out: Record<string, Partial<PermissionMap>> = {};
  if (!isRecord(raw)) return out;
  let count = 0;
  for (const [rawName, rawPerms] of Object.entries(raw)) {
    if (count >= 200) break;
    const name = cleanText(rawName, LOBBY_LIMITS.usernameMax).toLowerCase();
    if (!name) continue;
    const patch = sanitizePermissionPatch(rawPerms);
    if (Object.keys(patch).length === 0) continue;
    out[name] = patch;
    count++;
  }
  return out;
}

/** Validates a complete or partial server config (used for persistence and admin state parsing). */
export function normalizeServerConfig(raw: unknown, base?: ServerConfig): ServerConfig {
  const fallback = base ?? createDefaultServerConfig();
  const r = isRecord(raw) ? raw : {};
  return {
    name: cleanText(r.name, 48) || fallback.name,
    motd: cleanText(r.motd, 200),
    defaultSpeed: sanitizeSpeed(r.defaultSpeed, fallback.defaultSpeed),
    defaultPermissions: sanitizePermissionMap(r.defaultPermissions, fallback.defaultPermissions),
    userPermissions: r.userPermissions !== undefined ? cleanUserPermissions(r.userPermissions) : fallback.userPermissions,
  };
}

/** Applies an admin config patch over the current server config. */
export function applyServerConfigInput(current: ServerConfig, input: unknown): ServerConfig {
  const patch = isRecord(input) ? input : {};
  return {
    name: patch.name !== undefined ? cleanText(patch.name, 48) || current.name : current.name,
    motd: patch.motd !== undefined ? cleanText(patch.motd, 200) : current.motd,
    defaultSpeed: patch.defaultSpeed !== undefined ? sanitizeSpeed(patch.defaultSpeed, current.defaultSpeed) : current.defaultSpeed,
    defaultPermissions: patch.defaultPermissions !== undefined ? sanitizePermissionMap(patch.defaultPermissions, current.defaultPermissions) : current.defaultPermissions,
    userPermissions: current.userPermissions,
  };
}

export function sanitizeChatText(raw: unknown): string {
  return cleanText(raw, LOBBY_LIMITS.chatMax);
}

export function sanitizeAvatar(raw: unknown): string {
  if (typeof raw !== 'string') return 'default';
  const value = raw.trim();
  if ((PRESET_AVATARS as readonly string[]).includes(value)) return value;
  if (value.startsWith('data:image/')) {
    if (value.length > LOBBY_LIMITS.avatarDataUrlMax) return 'default';
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return 'default';
    return value;
  }
  return 'default';
}

export function sanitizeAccent(raw: unknown): string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim().toLowerCase() : '#879d55';
}

export function createDefaultPlayerCard(username = 'DemoPlayer', stats?: Partial<PlayerCardStats>): PlayerCardInfo {
  const s = stats ?? {};
  return {
    username: cleanText(username, LOBBY_LIMITS.usernameMax) || 'Player',
    avatar: 'default',
    accent: '#879d55',
    tagline: '',
    stats: {
      level: nonNegInt(s.level, 0, 100_000),
      experience: nonNegInt(s.experience),
      experienceToNextLevel: Math.max(1, nonNegInt(s.experienceToNextLevel, 100)),
      totalExperienceEarned: nonNegInt(s.totalExperienceEarned),
      researchPoints: nonNegInt(s.researchPoints),
      wavesCleared: nonNegInt(s.wavesCleared),
      maxWave: nonNegInt(s.maxWave),
      totalKills: nonNegInt(s.totalKills),
      bossKills: nonNegInt(s.bossKills),
      victories: nonNegInt(s.victories),
      defeats: nonNegInt(s.defeats),
      playTimeSec: nonNegInt(s.playTimeSec),
      achievements: nonNegInt(s.achievements),
      ...(Array.isArray(s.unlockedResearch)
        ? {
            unlockedResearch: s.unlockedResearch
              .filter((id): id is string => typeof id === 'string')
              .map((id) => id.trim().slice(0, 160))
              .filter(Boolean)
              .slice(0, 500),
          }
        : {}),
    },
  };
}

export const DEFAULT_PLAYER_CARD: PlayerCardInfo = createDefaultPlayerCard('DemoPlayer');

/** Validates and clamps any client-supplied player card. */
export function sanitizePlayerCard(raw: unknown, fallbackName = 'Player'): PlayerCardInfo {
  const r = isRecord(raw) ? raw : {};
  const username = cleanText(r.username, LOBBY_LIMITS.usernameMax) || cleanText(fallbackName, LOBBY_LIMITS.usernameMax) || 'Player';
  const rawStats = isRecord(r.stats) ? r.stats : {};
  const base = createDefaultPlayerCard(username, {
    level: typeof rawStats.level === 'number' ? rawStats.level : 0,
    experience: typeof rawStats.experience === 'number' ? rawStats.experience : 0,
    experienceToNextLevel: typeof rawStats.experienceToNextLevel === 'number' ? rawStats.experienceToNextLevel : 100,
    totalExperienceEarned: typeof rawStats.totalExperienceEarned === 'number' ? rawStats.totalExperienceEarned : 0,
    researchPoints: typeof rawStats.researchPoints === 'number' ? rawStats.researchPoints : 0,
    wavesCleared: typeof rawStats.wavesCleared === 'number' ? rawStats.wavesCleared : 0,
    maxWave: typeof rawStats.maxWave === 'number' ? rawStats.maxWave : 0,
    totalKills: typeof rawStats.totalKills === 'number' ? rawStats.totalKills : 0,
    bossKills: typeof rawStats.bossKills === 'number' ? rawStats.bossKills : 0,
    victories: typeof rawStats.victories === 'number' ? rawStats.victories : 0,
    defeats: typeof rawStats.defeats === 'number' ? rawStats.defeats : 0,
    playTimeSec: typeof rawStats.playTimeSec === 'number' ? rawStats.playTimeSec : 0,
    achievements: typeof rawStats.achievements === 'number' ? rawStats.achievements : 0,
    ...(Array.isArray(rawStats.unlockedResearch) ? { unlockedResearch: rawStats.unlockedResearch as string[] } : {}),
  });
  return {
    ...base,
    avatar: sanitizeAvatar(r.avatar),
    accent: sanitizeAccent(r.accent),
    tagline: cleanText(r.tagline, LOBBY_LIMITS.taglineMax),
  };
}

function sanitizeLobbyName(raw: unknown, fallback: string): string {
  return cleanText(raw, LOBBY_LIMITS.nameMax) || fallback;
}

export function createLobbySettings(roomId: string, rules: GameRules, input?: unknown): LobbySettings {
  const baseRules = normalizeRules(rules);
  const base: LobbySettings = {
    name: baseRules.presetName || `Lobby ${roomId}`,
    rules: baseRules,
    enabledMods: [],
    minLevel: 0,
    maxPlayers: 8,
    speed: 1,
    revision: 0,
  };
  return applyLobbySettingsInput(base, input);
}

/** Applies a host-supplied settings patch over current lobby settings, clamp-validating every field. */
export function applyLobbySettingsInput(current: LobbySettings, input: unknown): LobbySettings {
  const patch = isRecord(input) ? input : {};
  const rules = isRecord(patch.rules) ? normalizeRules({ ...current.rules, ...(patch.rules as Partial<GameRules>) }) : current.rules;
  const enabledMods = Array.isArray(patch.enabledMods) ? sanitizeEnabledMods(patch.enabledMods) : current.enabledMods;
  return {
    name: sanitizeLobbyName(patch.name, current.name),
    rules,
    enabledMods,
    minLevel: finiteInt(patch.minLevel, current.minLevel, 0, LOBBY_LIMITS.minLevelMax),
    maxPlayers: finiteInt(patch.maxPlayers, current.maxPlayers, LOBBY_LIMITS.maxPlayersMin, LOBBY_LIMITS.maxPlayersMax),
    speed: patch.speed !== undefined ? sanitizeSpeed(patch.speed, current.speed) : current.speed,
    revision: current.revision + 1,
  };
}

/** Final game rules at match start: the lobby rules plus enabled mod ids. */
export function rulesForLobby(settings: LobbySettings): GameRules {
  const rules = normalizeRules(settings.rules);
  if (settings.enabledMods.length > 0) rules.enabledMods = [...settings.enabledMods];
  else delete rules.enabledMods;
  return rules;
}

export function isValidServerUrl(url: string): boolean {
  return normalizeServerUrl(url) !== null;
}

/**
 * Accepts `IP:port`, `host`, `ws://…`, `wss://…`, `http://…` or `https://…` and returns a
 * canonical WebSocket URL, or null when it cannot be parsed.
 */
export function normalizeServerUrl(input: string): string | null {
  let value = (input ?? '').trim();
  if (!value || /\s/.test(value)) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    if (/^[\w.-]+(?::\d{1,5})?(?:\/.*)?$/.test(value) || /^\[[0-9a-fA-F:]+\](?::\d{1,5})?$/.test(value)) value = `ws://${value}`;
    else return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol === 'http:') url.protocol = 'ws:';
    else if (url.protocol === 'https:') url.protocol = 'wss:';
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
    if (!url.hostname) return null;
    if (url.port && (Number(url.port) < 1 || Number(url.port) > 65535)) return null;
    const path = url.pathname === '/' ? '' : url.pathname;
    return `${url.protocol}//${url.host}${path}${url.search}`;
  } catch {
    return null;
  }
}

/** Default server URL for a freshly opened web app (the web app is always served separately). */
export function defaultServerUrl(): string {
  return DEFAULT_SERVER_URL;
}

export function sanitizeRoomCode(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24);
  return clean.length > 0 ? clean : undefined;
}

// ---------------------------------------------------------------------------
// Message parsers
// ---------------------------------------------------------------------------

function parsePlayerInfo(raw: unknown): PlayerInfo | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : '';
  if (!id) return null;
  const fallbackName = cleanText(raw.name, LOBBY_LIMITS.usernameMax) || 'Player';
  const card = raw.card !== undefined ? sanitizePlayerCard(raw.card, fallbackName) : createDefaultPlayerCard(fallbackName);
  return {
    id,
    name: card.username,
    ...(raw.host ? { host: true } : {}),
    ...(typeof raw.online === 'boolean' ? { online: raw.online } : {}),
    ready: raw.ready === true,
    card,
    permissions: sanitizePermissionMap(raw.permissions),
  };
}

function parsePlayerInfos(raw: unknown): PlayerInfo[] {
  if (!Array.isArray(raw)) return [];
  const out: PlayerInfo[] = [];
  for (const item of raw) {
    const parsed = parsePlayerInfo(item);
    if (parsed) out.push(parsed);
  }
  return out;
}

function parseChatMessages(raw: unknown): LobbyChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: LobbyChatMessage[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const text = sanitizeChatText(item.text);
    if (!text) continue;
    const kind = item.kind === 'system' || item.kind === 'preset' ? item.kind : 'text';
    out.push({
      id: typeof item.id === 'string' ? item.id.slice(0, 80) : `c${out.length}`,
      playerId: typeof item.playerId === 'string' ? item.playerId.slice(0, 80) : null,
      name: cleanText(item.name, LOBBY_LIMITS.usernameMax),
      accent: sanitizeAccent(item.accent),
      text,
      kind,
      ts: nonNegInt(item.ts, 0, 10_000_000_000_000),
    });
  }
  return out.slice(-LOBBY_LIMITS.chatHistory);
}

function parseSettings(raw: unknown, fallbackRules: GameRules): LobbySettings {
  const base = createLobbySettings('', fallbackRules);
  if (!isRecord(raw)) return { ...base, revision: 1 };
  const merged: LobbySettings = {
    name: sanitizeLobbyName(raw.name, base.name),
    rules: isRecord(raw.rules) ? normalizeRules(raw.rules as Partial<GameRules>) : base.rules,
    enabledMods: sanitizeEnabledMods(raw.enabledMods),
    minLevel: finiteInt(raw.minLevel, 0, 0, LOBBY_LIMITS.minLevelMax),
    maxPlayers: finiteInt(raw.maxPlayers, 8, LOBBY_LIMITS.maxPlayersMin, LOBBY_LIMITS.maxPlayersMax),
    speed: sanitizeSpeed(raw.speed, 1),
    revision: Math.max(1, finiteInt(raw.revision, 1, 1, 1_000_000_000)),
  };
  return merged;
}

function parseLobbyState(raw: unknown, fallback?: { roomId: string; rules: GameRules; players: PlayerInfo[]; phase: LobbyPhase }): LobbyState | null {
  if (!isRecord(raw)) {
    if (!fallback) return null;
    const settings = { ...createLobbySettings(fallback.roomId, fallback.rules), revision: 1 };
    return {
      id: fallback.roomId,
      name: settings.name,
      hostId: fallback.players.find((p) => p.host)?.id ?? fallback.players[0]?.id ?? null,
      phase: fallback.phase,
      settings,
      players: fallback.players,
      chat: [],
      createdAt: 0,
    };
  }
  const id = typeof raw.id === 'string' && raw.id ? raw.id : fallback?.roomId ?? '';
  if (!id) return null;
  const fallbackRules = fallback?.rules ?? normalizeRules(undefined);
  const rules = isRecord(raw.settings) && isRecord((raw.settings as Record<string, unknown>).rules)
    ? normalizeRules((raw.settings as Record<string, unknown>).rules as Partial<GameRules>)
    : fallbackRules;
  const settings = parseSettings(raw.settings, rules);
  const players = parsePlayerInfos(raw.players);
  const phase: LobbyPhase = raw.phase === 'playing' ? 'playing' : raw.phase === 'lobby' ? 'lobby' : fallback?.phase ?? 'lobby';
  return {
    id,
    name: sanitizeLobbyName(raw.name, settings.name),
    hostId: typeof raw.hostId === 'string' ? raw.hostId : players.find((p) => p.host)?.id ?? players[0]?.id ?? null,
    phase,
    settings,
    players,
    chat: parseChatMessages(raw.chat),
    createdAt: nonNegInt(raw.createdAt, 0, 10_000_000_000_000),
  };
}

/** Parses and validates a client→server message. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  if (raw.type === 'join') {
    const version = typeof raw.version === 'number' && Number.isFinite(raw.version) ? Math.floor(raw.version) : 0;
    const roomId = sanitizeRoomCode(typeof raw.roomId === 'string' ? raw.roomId : undefined);
    let create: RoomCreateSpec | undefined;
    if (isRecord(raw.create)) {
      const rules = isRecord(raw.create.rules) ? normalizeRules(raw.create.rules as Partial<GameRules>) : normalizeRules(undefined);
      const name = typeof raw.create.name === 'string' ? cleanText(raw.create.name, LOBBY_LIMITS.nameMax) : undefined;
      const settings = isRecord(raw.create.settings) ? (raw.create.settings as LobbySettingsInput) : undefined;
      create = { rules, ...(name ? { name } : {}), ...(settings ? { settings } : {}) };
    }
    let player: { id?: string; name?: string; card?: PlayerCardInfo; resume?: string } | undefined;
    if (isRecord(raw.player)) {
      const rawName = cleanText(raw.player.name, LOBBY_LIMITS.usernameMax);
      const card = raw.player.card !== undefined
        ? sanitizePlayerCard(raw.player.card, rawName || 'Player')
        : createDefaultPlayerCard(rawName || 'Player');
      const resume = typeof raw.player.resume === 'string' && /^[\w-]{8,64}$/.test(raw.player.resume.trim()) ? raw.player.resume.trim() : undefined;
      player = {
        ...(typeof raw.player.id === 'string' ? { id: raw.player.id.slice(0, 80) } : {}),
        name: card.username,
        card,
        ...(resume ? { resume } : {}),
      };
    }
    return { type: 'join', version, ...(roomId ? { roomId } : {}), ...(create ? { create } : {}), ...(player ? { player } : {}) };
  }
  if (raw.type === 'leave') {
    return { type: 'leave' };
  }
  if (raw.type === 'action') {
    const seq = typeof raw.seq === 'number' && Number.isFinite(raw.seq) ? Math.floor(raw.seq) : -1;
    if (seq < 0) return null;
    const action = sanitizeAction(raw.action);
    return action ? { type: 'action', seq, action } : null;
  }
  if (raw.type === 'updateLobby') {
    if (!isRecord(raw.settings)) return null;
    return { type: 'updateLobby', settings: raw.settings as LobbySettingsInput };
  }
  if (raw.type === 'setSpeed') {
    const speed = parseGameSpeed(raw.speed);
    return speed === null ? null : { type: 'setSpeed', speed };
  }
  if (raw.type === 'requestPause') {
    if (typeof raw.paused !== 'boolean') return null;
    return { type: 'requestPause', paused: raw.paused };
  }
  if (raw.type === 'respondRequest') {
    const id = typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : '';
    if (!id || typeof raw.accept !== 'boolean') return null;
    return { type: 'respondRequest', id, accept: raw.accept };
  }
  if (raw.type === 'setAutoWaves') {
    if (typeof raw.enabled !== 'boolean') return null;
    return { type: 'setAutoWaves', enabled: raw.enabled };
  }
  if (raw.type === 'setReady') {
    if (typeof raw.ready !== 'boolean') return null;
    return { type: 'setReady', ready: raw.ready };
  }
  if (raw.type === 'returnToLobby') {
    return { type: 'returnToLobby' };
  }
  if (raw.type === 'adminLogin') {
    if (typeof raw.password !== 'string') return null;
    return { type: 'adminLogin', password: raw.password.slice(0, 128) };
  }
  if (raw.type === 'adminLogout') {
    return { type: 'adminLogout' };
  }
  if (raw.type === 'adminUpdateConfig') {
    if (!isRecord(raw.config)) return null;
    return { type: 'adminUpdateConfig', config: raw.config as ServerConfigInput };
  }
  if (raw.type === 'adminSetUserPermissions') {
    const username = cleanText(raw.username, LOBBY_LIMITS.usernameMax);
    if (!username) return null;
    if (raw.permissions === null) return { type: 'adminSetUserPermissions', username, permissions: null };
    if (!isRecord(raw.permissions)) return null;
    return { type: 'adminSetUserPermissions', username, permissions: sanitizePermissionPatch(raw.permissions) };
  }
  if (raw.type === 'lobbyChat') {
    const text = sanitizeChatText(raw.text);
    if (!text) return null;
    return { type: 'lobbyChat', text, kind: raw.kind === 'preset' ? 'preset' : 'text' };
  }
  if (raw.type === 'updateCard') {
    if (!isRecord(raw.card)) return null;
    return { type: 'updateCard', card: sanitizePlayerCard(raw.card) };
  }
  if (raw.type === 'startGame') {
    return { type: 'startGame' };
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
    const rules = normalizeRules(raw.rules as Partial<GameRules>);
    const players = parsePlayerInfos(raw.players);
    const phase: LobbyPhase = raw.phase === 'playing' ? 'playing' : 'lobby';
    const lobby = parseLobbyState(raw.lobby, { roomId: raw.roomId, rules, players, phase });
    if (!lobby) return null;
    return {
      type: 'welcome',
      version: typeof raw.version === 'number' ? raw.version : 0,
      roomId: raw.roomId,
      playerId: raw.playerId,
      phase,
      rules,
      players,
      lobby,
      snapshotRateHz: typeof raw.snapshotRateHz === 'number' && raw.snapshotRateHz > 0 ? raw.snapshotRateHz : 20,
      ...(typeof raw.resumeToken === 'string' && /^[\w-]{8,80}$/.test(raw.resumeToken) ? { resumeToken: raw.resumeToken } : {}),
      ...(raw.resumed ? { resumed: true } : {}),
    };
  }
  if (raw.type === 'lobby') {
    const lobby = parseLobbyState(raw.lobby);
    return lobby ? { type: 'lobby', lobby } : null;
  }
  if (raw.type === 'gameStart') {
    if (!isRecord(raw.lobby)) return null;
    const lobby = parseLobbyState(raw.lobby);
    if (!lobby) return null;
    const rules = isRecord(raw.rules) ? normalizeRules(raw.rules as Partial<GameRules>) : lobby.settings.rules;
    return { type: 'gameStart', rules, lobby: { ...lobby, phase: 'playing' } };
  }
  if (raw.type === 'speed') {
    const speed = parseGameSpeed(raw.speed);
    return speed === null ? null : { type: 'speed', speed };
  }
  if (raw.type === 'adminState') {
    const config = normalizeServerConfig(raw.config);
    const rooms: AdminRoomInfo[] = [];
    if (Array.isArray(raw.rooms)) {
      for (const item of raw.rooms) {
        if (!isRecord(item)) continue;
        const id = typeof item.id === 'string' ? item.id : '';
        if (!id) continue;
        const players: AdminPlayerInfo[] = [];
        if (Array.isArray(item.players)) {
          for (const p of item.players) {
            if (!isRecord(p) || typeof p.id !== 'string') continue;
            const fallbackName = cleanText(p.name, LOBBY_LIMITS.usernameMax) || 'Player';
            const pc = p.card !== undefined ? sanitizePlayerCard(p.card, fallbackName) : createDefaultPlayerCard(fallbackName);
            const lvl = nonNegInt(isRecord(p.card) && isRecord(p.card.stats) ? p.card.stats.level : p.level, 0, 100_000);
            players.push({
              id: p.id,
              name: pc.username,
              level: lvl,
              ...(p.host ? { host: true } : {}),
              permissions: sanitizePermissionMap(p.permissions, ALL_PERMISSIONS),
              ...(p.overridden ? { overridden: true } : {}),
            });
          }
        }
        rooms.push({
          id,
          name: cleanText(item.name, LOBBY_LIMITS.nameMax) || `Room ${id}`,
          phase: item.phase === 'playing' ? 'playing' : 'lobby',
          speed: sanitizeSpeed(item.speed, 1),
          players,
        });
      }
    }
    return { type: 'adminState', config, rooms };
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
      ...(typeof raw.autoWaves === 'boolean' ? { autoWaves: raw.autoWaves } : {}),
      ...(typeof raw.autoWaveIn === 'number' && Number.isFinite(raw.autoWaveIn) ? { autoWaveIn: Math.max(0, Math.min(60, raw.autoWaveIn)) } : {}),
      ...(typeof raw.paused === 'boolean' ? { paused: raw.paused } : {}),
      ...(raw.request === null ? { request: null } : (() => {
        const request = sanitizeControlRequest(raw.request);
        return request ? { request } : {};
      })()),
      ...(isRecord(raw.cooldowns)
        ? {
            cooldowns: Object.fromEntries(
              Object.entries(raw.cooldowns)
                .filter(([, v]) => typeof v === 'number' && Number.isFinite(v))
                .slice(0, 32)
                .map(([k, v]) => [k.slice(0, 80), Math.max(0, Math.min(120_000, v as number))]),
            ),
          }
        : {}),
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
    return { type: 'players', players: parsePlayerInfos(raw.players) };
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
