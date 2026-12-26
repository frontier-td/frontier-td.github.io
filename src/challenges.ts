// Seasonal challenges: curated goals that teach refined tactics, reward XP and
// rotate with a named season. Pure data + a small localStorage-backed store;
// run tracking is fed from Simulation.runSummary() by the game session.

import { buildRules, type RulesDraft } from './sim/rules';
import type { GameRules } from './sim/types';
import { awardExperience } from './Game/Progression/profileService';

// ---------------------------------------------------------------------------
// Season metadata
// ---------------------------------------------------------------------------

export interface SeasonDef {
  id: string;
  /** Display label, e.g. "Season 01". */
  label: string;
  name: string;
  tagline: string;
  description: string;
  startsAt: string;
  endsAt: string;
}

export const SEASONS: readonly SeasonDef[] = [
  {
    id: 'season-01',
    label: 'Season 01',
    name: 'Iron Horizon',
    tagline: 'Precision over volume.',
    description:
      'Do more with less. This season rewards disciplined emplacements, engineered kill zones and mastery of every payload — not simply stacking more towers.',
    startsAt: '2026-11-05T00:00:00Z',
    endsAt: '2027-02-04T00:00:00Z',
  },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function toTime(now: Date | number): number {
  return typeof now === 'number' ? now : now.getTime();
}

/** The active season for the given date, or the nearest defined season when none is active. */
export function currentSeason(now: Date | number = new Date()): SeasonDef {
  const t = toTime(now);
  const active = SEASONS.find((s) => t >= Date.parse(s.startsAt) && t < Date.parse(s.endsAt));
  if (active) return active;
  const upcoming = SEASONS.find((s) => t < Date.parse(s.startsAt));
  return upcoming ?? SEASONS[SEASONS.length - 1];
}

export function seasonIsActive(season: SeasonDef, now: Date | number = new Date()): boolean {
  const t = toTime(now);
  return t >= Date.parse(season.startsAt) && t < Date.parse(season.endsAt);
}

export function seasonDaysLeft(season: SeasonDef, now: Date | number = new Date()): number {
  const t = toTime(now);
  const end = Date.parse(season.endsAt);
  if (t >= end) return 0;
  if (t < Date.parse(season.startsAt)) return Math.ceil((Date.parse(season.startsAt) - t) / DAY_MS);
  return Math.max(0, Math.ceil((end - t) / DAY_MS));
}

export function seasonDateLabel(season: SeasonDef, now: Date | number = new Date()): string {
  if (seasonIsActive(season, now)) return `${seasonDaysLeft(season, now)} days left`;
  const t = toTime(now);
  return t < Date.parse(season.startsAt) ? 'Upcoming' : 'Season ended';
}

// ---------------------------------------------------------------------------
// Run summary contract (matches Simulation.runSummary())
// ---------------------------------------------------------------------------

export interface ChallengeRunSummary {
  status: 'playing' | 'victory' | 'defeat';
  wave: number;
  wavesCleared: number;
  totalWaves: number;
  enemyScaling: number;
  presetId: string;
  baseHealth: number;
  baseMaxHealth: number;
  baseDamageTaken: number;
  credits: number;
  peakCombatTowers: number;
  turretsBuilt: number;
  defensesBuilt: number;
  wallMountsBuilt: number;
  ammoUsed: string[];
  killsByCategory: Record<string, number>;
}

export interface ChallengeResult {
  /** Current value for the challenge metric (clamped to target when stored). */
  value: number;
  complete: boolean;
}

// ---------------------------------------------------------------------------
// Challenge definitions
// ---------------------------------------------------------------------------

export type ChallengeCategory = 'Tactics' | 'Defence' | 'Engineering' | 'Energy' | 'Control' | 'Gravity' | 'Logistics' | 'Mastery';

export interface ChallengeDef {
  id: string;
  seasonId: string;
  title: string;
  category: ChallengeCategory;
  /** Objective shown prominently on the card. */
  brief: string;
  /** Short coaching note that points at the mechanic being tested. */
  hint: string;
  /** Metric caption, e.g. "Waves cleared with one tower". */
  metricLabel: string;
  target: number;
  rewardXp: number;
  /** Curated ruleset launched by the Attempt button. */
  draft: RulesDraft;
  evaluate: (run: ChallengeRunSummary) => ChallengeResult;
}

const countKills = (run: ChallengeRunSummary, category: string): number => {
  const n = run.killsByCategory?.[category];
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

const distinctAmmo = (run: ChallengeRunSummary): number => new Set((run.ammoUsed ?? []).filter((a) => typeof a === 'string' && a)).size;

const isWin = (run: ChallengeRunSummary): boolean => run.status === 'victory' && run.wavesCleared >= 10 && run.totalWaves >= 10;

export const CHALLENGES: readonly ChallengeDef[] = [
  {
    id: 'lone-sentry',
    seasonId: 'season-01',
    title: 'Lone Sentry',
    category: 'Tactics',
    brief: 'Clear 8 waves while never having more than one combat tower in play at a time.',
    hint: 'Walls, traps and engineered terrain do not count as combat towers, but a single turret, static defence or wall-mounted weapon must carry every wave alone. Reinvest in upgrades and pick ammunition that covers each wave.',
    metricLabel: 'Waves cleared with one tower',
    target: 8,
    rewardXp: 160,
    draft: { startingCredits: 1200, baseHealth: 2400, totalWaves: 10, aircraftEnabled: false, enemyScaling: 0.85 },
    evaluate: (run) => {
      const value = run.peakCombatTowers <= 1 ? Math.min(8, Math.max(0, run.wavesCleared)) : 0;
      return { value, complete: value >= 8 };
    },
  },
  {
    id: 'untouchable',
    seasonId: 'season-01',
    title: 'Untouchable',
    category: 'Defence',
    brief: 'Win a 10-wave run without the command base losing any health.',
    hint: 'A single leak fails the run. Layer slowing effects, chokepoints and priority fire so nothing reaches the base — repairs do not undo damage taken.',
    metricLabel: 'Zero-damage 10-wave victories',
    target: 1,
    rewardXp: 220,
    draft: { startingCredits: 900, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const clean = isWin(run) && run.baseDamageTaken <= 0 && run.baseHealth > 0;
      return { value: clean ? 1 : 0, complete: clean };
    },
  },
  {
    id: 'terrain-tactician',
    seasonId: 'season-01',
    title: 'Terrain Tactician',
    category: 'Engineering',
    brief: 'Destroy 20 enemies with engineered hazards in a single run.',
    hint: 'Dig water or lava channels across a route, then shove enemies in with a Push Tower or gravity well. Any ground vehicle forced into engineered terrain is destroyed.',
    metricLabel: 'Hazard kills in one run',
    target: 20,
    rewardXp: 170,
    draft: { startingCredits: 1000, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const value = Math.min(20, countKills(run, 'hazard'));
      return { value, complete: value >= 20 };
    },
  },
  {
    id: 'live-wire',
    seasonId: 'season-01',
    title: 'Live Wire',
    category: 'Energy',
    brief: 'Destroy 30 enemies with Electrical Gates or electrical arcs in one run.',
    hint: 'Funnel enemies through fortified corridors lined with Electrical Gates. Chain Lightning and Shock ammunition feed the same counter.',
    metricLabel: 'Electrical kills in one run',
    target: 30,
    rewardXp: 170,
    draft: { startingCredits: 1000, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const value = Math.min(30, countKills(run, 'shock'));
      return { value, complete: value >= 30 };
    },
  },
  {
    id: 'cold-steel',
    seasonId: 'season-01',
    title: 'Cold Steel',
    category: 'Control',
    brief: 'Destroy 15 enemies with Rotating Blade Towers in one run.',
    hint: 'Blades only hurt what physically touches a spinning arm. Chill, push or pull enemies into the hub, and invest in blade count and rotation speed.',
    metricLabel: 'Blade kills in one run',
    target: 15,
    rewardXp: 150,
    draft: { startingCredits: 1000, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const value = Math.min(15, countKills(run, 'blade'));
      return { value, complete: value >= 15 };
    },
  },
  {
    id: 'gravity-grave',
    seasonId: 'season-01',
    title: 'Gravity Grave',
    category: 'Gravity',
    brief: 'Destroy 12 enemies with gravity wells, Black Hole Towers or Singularity Rounds in one run.',
    hint: 'Soften packs before they reach the core: Singularity Rounds only swallow non-boss enemies below 55% health, while a Black Hole Tower captures anything dragged into its centre.',
    metricLabel: 'Gravity kills in one run',
    target: 12,
    rewardXp: 180,
    draft: { startingCredits: 1100, baseHealth: 2200, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const value = Math.min(12, countKills(run, 'void'));
      return { value, complete: value >= 12 };
    },
  },
  {
    id: 'ammo-scholar',
    seasonId: 'season-01',
    title: 'Ammo Scholar',
    category: 'Logistics',
    brief: 'Win a 10+ wave run after equipping at least 4 different ammunition types.',
    hint: 'Unlock ammunition for a turret and switch payloads to suit each wave. Standard rounds count as one of the four types; the win must come from a 10-wave-or-longer run.',
    metricLabel: 'Ammunition types equipped',
    target: 4,
    rewardXp: 200,
    draft: { startingCredits: 900, baseHealth: 2000, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1.0 },
    evaluate: (run) => {
      const value = Math.min(4, distinctAmmo(run));
      return { value, complete: value >= 4 && isWin(run) };
    },
  },
  {
    id: 'veteran-command',
    seasonId: 'season-01',
    title: 'Veteran Command',
    category: 'Mastery',
    brief: 'Win a run on Veteran difficulty or harder.',
    hint: 'Tight credits, a lighter base and sharper enemies. Bring a mixed defence, a working chokepoint and a plan for every Colossus.',
    metricLabel: 'Veteran or harder victory',
    target: 1,
    rewardXp: 320,
    draft: { startingCredits: 750, baseHealth: 1600, totalWaves: 20, aircraftEnabled: false, enemyScaling: 1.15 },
    evaluate: (run) => {
      const won = run.status === 'victory' && run.totalWaves >= 10 && run.enemyScaling >= 1.15;
      return { value: won ? 1 : 0, complete: won };
    },
  },
];

export function challengesForSeason(seasonId: string): readonly ChallengeDef[] {
  return CHALLENGES.filter((c) => c.seasonId === seasonId);
}

export function challengeById(id: string): ChallengeDef | undefined {
  return CHALLENGES.find((c) => c.id === id);
}

/** Builds a ready-to-play ruleset for attempting a challenge from the lobby. */
export function buildChallengeRules(challenge: ChallengeDef, seed?: number): GameRules {
  const resolvedSeed = seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  return buildRules(`challenge-${challenge.id}`, `Challenge · ${challenge.title}`, challenge.draft, resolvedSeed);
}

// ---------------------------------------------------------------------------
// Season progress store (localStorage-backed, subscribable)
// ---------------------------------------------------------------------------

export interface ChallengeEntry {
  value: number;
  completedAt?: number;
}

interface StoredSeason {
  entries: Record<string, ChallengeEntry>;
  updatedAt: number;
}

interface StoredChallenges {
  version: 1;
  seasons: Record<string, StoredSeason>;
}

export const CHALLENGE_STORAGE_KEY = 'frontier-challenges-v1';

let memoryStore: StoredChallenges | null = null;
let revision = 0;
const listeners = new Set<() => void>();

function emptyStore(): StoredChallenges {
  return { version: 1, seasons: {} };
}

function loadStore(): StoredChallenges {
  if (memoryStore) return memoryStore;
  memoryStore = emptyStore();
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(CHALLENGE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredChallenges> | null;
        if (parsed && typeof parsed === 'object' && parsed.seasons && typeof parsed.seasons === 'object') {
          const seasons: Record<string, StoredSeason> = {};
          for (const [seasonId, value] of Object.entries(parsed.seasons)) {
            if (!value || typeof value !== 'object') continue;
            const entries: Record<string, ChallengeEntry> = {};
            const rawEntries = (value as StoredSeason).entries;
            if (rawEntries && typeof rawEntries === 'object') {
              for (const [id, entry] of Object.entries(rawEntries)) {
                if (!entry || typeof entry !== 'object') continue;
                const val = Number((entry as ChallengeEntry).value);
                const completedAt = Number((entry as ChallengeEntry).completedAt);
                entries[id] = {
                  value: Number.isFinite(val) && val > 0 ? Math.floor(val) : 0,
                  ...(Number.isFinite(completedAt) && completedAt > 0 ? { completedAt } : {}),
                };
              }
            }
            seasons[seasonId] = {
              entries,
              updatedAt: Number.isFinite((value as StoredSeason).updatedAt) ? (value as StoredSeason).updatedAt : 0,
            };
          }
          memoryStore = { version: 1, seasons };
        }
      }
    }
  } catch {
    memoryStore = emptyStore();
  }
  return memoryStore;
}

function persistStore(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(CHALLENGE_STORAGE_KEY, JSON.stringify(loadStore()));
  } catch {
    // Storage may be unavailable (private mode / tests) — progress remains in memory.
  }
}

function emitChange(): void {
  revision++;
  for (const fn of listeners) fn();
}

export function subscribeChallenges(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getChallengesRevision(): number {
  return revision;
}

/** Clears all tracked challenge progress for the current browser profile. */
export function resetChallengeProgress(): void {
  memoryStore = emptyStore();
  persistStore();
  emitChange();
}

/** Test helper: drops the in-memory cache so the next read reloads from storage. */
export function resetChallengeStoreForTests(): void {
  memoryStore = null;
  emitChange();
}

function seasonStore(seasonId: string): StoredSeason {
  const store = loadStore();
  if (!store.seasons[seasonId]) store.seasons[seasonId] = { entries: {}, updatedAt: 0 };
  return store.seasons[seasonId];
}

export interface ChallengeView extends ChallengeDef {
  value: number;
  ratio: number;
  completed: boolean;
  completedAt: number | null;
}

export interface ChallengeSnapshot {
  season: SeasonDef;
  active: boolean;
  daysLeft: number;
  dateLabel: string;
  challenges: ChallengeView[];
  completedCount: number;
  totalCount: number;
  xpEarned: number;
  xpAvailable: number;
}

/** Builds the current season view including persisted progress. */
export function getChallengeSnapshot(now: Date | number = new Date()): ChallengeSnapshot {
  const season = currentSeason(now);
  const defs = challengesForSeason(season.id);
  const store = loadStore().seasons[season.id]?.entries ?? {};
  let completedCount = 0;
  let xpEarned = 0;
  let xpAvailable = 0;
  const challenges = defs.map((def) => {
    const entry = store[def.id];
    const completedAt = entry?.completedAt && entry.completedAt > 0 ? entry.completedAt : null;
    const completed = completedAt !== null;
    const raw = completed ? def.target : Math.max(0, Math.min(def.target, Math.floor(entry?.value ?? 0)));
    if (completed) {
      completedCount++;
      xpEarned += def.rewardXp;
    } else {
      xpAvailable += def.rewardXp;
    }
    return { ...def, value: raw, ratio: def.target > 0 ? Math.max(0, Math.min(1, raw / def.target)) : 0, completed, completedAt };
  });
  return {
    season,
    active: seasonIsActive(season, now),
    daysLeft: seasonIsActive(season, now) ? seasonDaysLeft(season, now) : 0,
    dateLabel: seasonDateLabel(season, now),
    challenges,
    completedCount,
    totalCount: challenges.length,
    xpEarned,
    xpAvailable,
  };
}

export interface ChallengeCompletionNotice {
  challenge: ChallengeDef;
  awardedXp: number;
  levelsGained: number;
}

/**
 * Folds a live/ended run summary into the current season's challenge progress.
 * Newly completed challenges are marked permanently for the season and award XP
 * once through the central progression service (idempotent across sessions).
 */
export function recordChallengeRun(run: ChallengeRunSummary, now: number = Date.now()): ChallengeCompletionNotice[] {
  const date = new Date(now);
  const season = currentSeason(date);
  const defs = challengesForSeason(season.id);
  if (defs.length === 0) return [];
  const store = seasonStore(season.id);
  const notices: ChallengeCompletionNotice[] = [];
  let changed = false;
  for (const def of defs) {
    const result = def.evaluate(run);
    const value = Math.max(0, Math.min(def.target, Math.floor(Number.isFinite(result.value) ? result.value : 0)));
    const entry: ChallengeEntry = store.entries[def.id] ?? { value: 0 };
    if (value > entry.value) {
      entry.value = value;
      changed = true;
    }
    if (result.complete && !entry.completedAt) {
      entry.completedAt = now;
      changed = true;
      const award = awardExperience({
        source: 'challenge',
        amount: def.rewardXp,
        reason: `Season challenge complete: ${def.title}`,
        idempotencyKey: `challenge:${season.id}:${def.id}`,
        metadata: { seasonId: season.id, challengeId: def.id },
      });
      notices.push({ challenge: def, awardedXp: award.ok ? (award.awarded ?? 0) : 0, levelsGained: award.levelsGained ?? 0 });
    }
    store.entries[def.id] = entry;
  }
  if (changed) {
    store.updatedAt = now;
    persistStore();
    emitChange();
  }
  return notices;
}
