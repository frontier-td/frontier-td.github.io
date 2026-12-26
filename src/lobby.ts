import type { GameRules, WorldGenConfig } from './sim/types';
import { buildRules, sanitizeDraft, type RulesDraft } from './sim/rules';
import { sanitizeWorldGen } from './sim/worldGen';

// ---------------------------------------------------------------------------
// Lobby state, player identity and game-mode catalogues.
//
// Pure data and helpers only: UI components read from here instead of
// duplicating mode, server or identity rules.
// ---------------------------------------------------------------------------

export type LobbySection = 'play' | 'challenges' | 'research' | 'mods' | 'server' | 'settings';
export type LobbyMode = 'solo' | 'multiplayer';
export type SoloMode = 'arcade';
export type ArcadeGameType = 'quick-survival' | 'endless' | 'daily';
export type MultiplayerServerType = 'community' | 'official';
export type MultiplayerMode = 'team-survival' | 'pvp' | 'team-vs-team' | 'pve';
export type LobbyScene = 'grassland' | 'forest' | 'desert' | 'snow' | 'battlefield';

export interface PlayerIdentity {
  id: string;
  displayName: string;
  /** Identifier for a built-in default avatar; future accounts can supply a URL or asset id. */
  avatar: string;
}

export interface LobbyState {
  activeSection: LobbySection;
  mode: LobbyMode;
  soloMode: SoloMode;
  arcadeType: ArcadeGameType;
  multiplayerServerType: MultiplayerServerType;
  multiplayerMode: MultiplayerMode;
  selectedServerId?: string;
  /** Custom Local Play rule overrides; omitted means use the selected Arcade format's defaults. */
  localRules?: RulesDraft;
  /** Fixed Local Play world-generation seed; omitted uses the Daily seed or a fresh random seed. */
  localSeed?: number;
  /** Local Play world-generation feature rates (preset or custom); omitted uses defaults. */
  localWorldGen?: WorldGenConfig;
}

export const DEFAULT_PLAYER_IDENTITY: PlayerIdentity = {
  id: 'local-demoplayer',
  displayName: 'DemoPlayer',
  avatar: 'default',
};

export const DEFAULT_LOBBY_STATE: LobbyState = {
  activeSection: 'play',
  mode: 'solo',
  soloMode: 'arcade',
  arcadeType: 'quick-survival',
  multiplayerServerType: 'community',
  multiplayerMode: 'team-survival',
};

export const NAV_ITEMS: ReadonlyArray<{ id: LobbySection; label: string; description: string }> = [
  { id: 'play', label: 'Play', description: 'Lobby and game modes' },
  { id: 'challenges', label: 'Challenges', description: 'Seasonal challenges and XP rewards' },
  { id: 'research', label: 'Research', description: 'Weapons, upgrades and field technology' },
  { id: 'mods', label: 'Mods', description: 'Community content and Mod Studio' },
  { id: 'server', label: 'Server', description: 'Server admin defaults and player permissions' },
  { id: 'settings', label: 'Settings', description: 'Graphics, performance and interface' },
];

export interface SoloModeOption {
  id: SoloMode;
  name: string;
  kicker: string;
  blurb: string;
  detail: string;
}

export const SOLO_MODES: readonly SoloModeOption[] = [
  {
    id: 'arcade',
    name: 'Arcade',
    kicker: 'Short-session battles',
    blurb: 'Jump into a compact challenge with clear rules and a fresh battlefield.',
    detail:
      'Arcade distils the defence game into focused sessions. Quick formats such as Endless and the Daily Challenge are playable today; more variants are in development.',
  },
];

export interface ArcadeTypeOption {
  id: ArcadeGameType;
  name: string;
  blurb: string;
  detail: string;
  /** Short rule strip shown in the lobby. */
  meta: string;
  draft: RulesDraft;
  dailySeed?: boolean;
}

export const ARCADE_TYPES: readonly ArcadeTypeOption[] = [
  {
    id: 'quick-survival',
    name: 'Quick Survival',
    blurb: 'Ten waves. One compact defence. No aircraft.',
    detail: 'A complete ten-wave stand with standard credits and a fixed 2,000-health command base. Ideal for a first Arcade run.',
    meta: '10 waves · Recruit-equivalent economy',
    draft: { startingCredits: 900, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
  },
  {
    id: 'endless',
    name: 'Endless',
    blurb: 'No final wave. See how long the line holds.',
    detail: 'The assault never ends. Waves keep scaling, bosses keep arriving, and the only question is how many you can repel.',
    meta: 'Endless waves · Standard economy',
    draft: { startingCredits: 900, baseHealth: 2200, totalWaves: 0, aircraftEnabled: false, enemyScaling: 1.05 },
  },
  {
    id: 'daily',
    name: 'Daily Challenge',
    blurb: 'One fixed battlefield. The same fight for everyone today.',
    detail: 'A twelve-wave challenge with a stable daily seed and slightly sharper enemies. The battlefield is identical for every player until the next day.',
    meta: '12 waves · Seeded daily · Sharper enemies',
    draft: { startingCredits: 850, baseHealth: 2000, totalWaves: 12, aircraftEnabled: false, enemyScaling: 1.1 },
    dailySeed: true,
  },
];

/** Formats that are planned but not playable yet — never rendered as clickable options. */
export const UPCOMING_ARCADE: readonly { name: string; note: string }[] = [
  { name: 'Speedrun', note: 'Timed formats' },
  { name: 'Boss Rush', note: 'Boss gauntlets' },
  { name: 'Challenges', note: 'Rule modifiers' },
];

export const MULTIPLAYER_MODES: readonly { id: MultiplayerMode; name: string; blurb: string }[] = [
  { id: 'team-survival', name: 'Team Survival', blurb: 'Shared base and space · own wallet for each commander.' },
  { id: 'pvp', name: 'PvP', blurb: 'Divided territories, own base each · last base standing.' },
  { id: 'team-vs-team', name: 'Team vs Team', blurb: 'Two squads, divided team bases · own wallets.' },
  { id: 'pve', name: 'PvE / Co-op', blurb: 'Alias for Team Survival — shared base, own wallet.' },
];

export interface ServerTypeOption {
  id: MultiplayerServerType;
  name: string;
  kicker: string;
  blurb: string;
  detail: string;
  availability: string;
}

export const SERVER_TYPES: readonly ServerTypeOption[] = [
  {
    id: 'community',
    name: 'Community Servers',
    kicker: 'Direct connect available',
    blurb: 'Player-hosted battles. Host a pre-game lobby or join by IP:port. No premium account required.',
    detail:
      'Community servers are self-hosted over WebSocket. Host Match opens a pre-game lobby with chat, player cards, level gating, host rules/generation/mods and ready-up. Team Survival/PvE shares one base and space with individual wallets; PvP divides the canvas into per-player territories with divider walls and last-base-standing victory; Team vs Team gives each of two squads a divided territory and shared base with individual wallets. Third-party server browsing and official matchmaking are not implemented yet.',
    availability: 'Direct connect is available — host a pre-game lobby or join by IP:port below.',
  },
  {
    id: 'official',
    name: 'Official Servers',
    kicker: 'Premium matchmaking',
    blurb: 'Managed matchmaking on official infrastructure for consistent, ranked-ready play.',
    detail:
      'Official servers will use premium authentication and managed matchmaking for supported modes. Premium accounts and official matchmaking do not exist yet.',
    availability: 'Official matchmaking requires premium authentication, which is not available yet.',
  },
];

export function arcadeType(id: ArcadeGameType): ArcadeTypeOption {
  return ARCADE_TYPES.find((t) => t.id === id) ?? ARCADE_TYPES[0];
}

export function soloMode(id: SoloMode): SoloModeOption {
  return SOLO_MODES.find((m) => m.id === id) ?? SOLO_MODES[0];
}

export function serverType(id: MultiplayerServerType): ServerTypeOption {
  return SERVER_TYPES.find((s) => s.id === id) ?? SERVER_TYPES[0];
}

export function multiplayerMode(id: MultiplayerMode): { id: MultiplayerMode; name: string; blurb: string } {
  return MULTIPLAYER_MODES.find((m) => m.id === id) ?? MULTIPLAYER_MODES[0];
}

/**
 * Stable local-day seed for the Daily Challenge. Uses an FNV-1a hash of the
 * local calendar date so every player sees the same map on the same day.
 */
export function dailySeed(date: Date = new Date()): number {
  const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function buildArcadeRules(id: ArcadeGameType, seed?: number, now: Date = new Date()): GameRules {
  const def = arcadeType(id);
  const resolvedSeed = seed ?? (def.dailySeed ? dailySeed(now) : (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  return buildRules(`arcade-${def.id}`, `Arcade · ${def.name}`, def.draft, resolvedSeed);
}

/** Effective Local Play rules draft: custom overrides when present, otherwise the selected Arcade format draft. */
export function localPlayDraft(state: LobbyState): RulesDraft {
  const preset = arcadeType(state.arcadeType);
  return state.localRules ? sanitizeDraft(state.localRules) : { ...preset.draft };
}

/** True when the current Local Play draft differs from the selected Arcade format's defaults. */
export function isCustomLocalDraft(state: LobbyState): boolean {
  const preset = arcadeType(state.arcadeType);
  const draft = localPlayDraft(state);
  return (Object.keys(draft) as (keyof RulesDraft)[]).some((key) => draft[key] !== preset.draft[key]);
}

/** Effective Local Play seed: explicit seed, Daily seed for Daily Challenge, or undefined for a fresh random seed. */
export function localPlaySeed(state: LobbyState, now: Date = new Date()): number | undefined {
  if (state.localSeed !== undefined) return state.localSeed >>> 0;
  return arcadeType(state.arcadeType).dailySeed ? dailySeed(now) : undefined;
}

/** Effective Local Play world-generation feature rates (preset or custom, defaults when omitted). */
export function localPlayWorldGen(state: LobbyState): WorldGenConfig {
  return sanitizeWorldGen(state.localWorldGen);
}

/** Builds Local Play rules from the selected format plus any specific rule edits, fixed seed and world features. */
export function buildLocalPlayRules(state: LobbyState, now: Date = new Date()): GameRules {
  const preset = arcadeType(state.arcadeType);
  const draft = localPlayDraft(state);
  const seed = localPlaySeed(state, now) ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const name = isCustomLocalDraft(state) ? `Arcade · ${preset.name} · Custom` : `Arcade · ${preset.name}`;
  return buildRules(`arcade-${preset.id}`, name, draft, seed, localPlayWorldGen(state));
}

/**
 * Ruleset for a multiplayer room. Every mode has real rules selected by
 * `gameMode`: shared-base Team Survival (with individual wallets), split-territory
 * free-for-all PvP, or split-territory two-squad Team vs Team.
 */
export function buildMultiplayerRules(mode: MultiplayerMode, seed?: number, worldGen?: Partial<WorldGenConfig>): GameRules {
  const def = multiplayerMode(mode);
  const resolvedSeed = seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  const normalizedMode: MultiplayerMode = mode === 'pve' ? 'team-survival' : mode;
  const rules = buildRules(
    `multiplayer-${def.id}`,
    `Multiplayer · ${def.name}`,
    { startingCredits: 900, baseHealth: 2600, totalWaves: 15, aircraftEnabled: false, enemyScaling: 1.05 },
    resolvedSeed,
    worldGen,
  );
  rules.gameMode = normalizedMode;
  return rules;
}

export const SECTION_SCENES: Record<Exclude<LobbySection, 'play'>, LobbyScene> = {
  challenges: 'battlefield',
  research: 'forest',
  mods: 'grassland',
  server: 'battlefield',
  settings: 'snow',
};

/** Chooses the environmental scene for the current lobby destination and mode. */
export function lobbyScene(state: LobbyState): LobbyScene {
  if (state.activeSection !== 'play') return SECTION_SCENES[state.activeSection];
  if (state.mode === 'solo') return 'desert';
  return state.multiplayerServerType === 'official' ? 'snow' : 'battlefield';
}

/** Short plain-language summary used under the selected mode title. */
export function lobbySelectionSummary(state: LobbyState, _hasSave: boolean): { modeLabel: string; title: string; kicker: string; description: string } {
  if (state.mode === 'solo') {
    const option = soloMode(state.soloMode);
    const arcade = arcadeType(state.arcadeType);
    return {
      modeLabel: 'Solo',
      title: 'Arcade',
      kicker: option.kicker,
      description: arcade.detail,
    };
  }
  const server = serverType(state.multiplayerServerType);
  const game = multiplayerMode(state.multiplayerMode);
  return {
    modeLabel: 'Multiplayer',
    title: game.name,
    kicker: server.name,
    description: `${server.blurb} ${server.availability}`,
  };
}
