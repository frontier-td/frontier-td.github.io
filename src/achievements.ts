import type { EnemyType } from './sim/types';

export const LIFETIME_STORAGE_KEY = 'frontier-lifetime-v1';

export const ENEMY_TYPE_ORDER: EnemyType[] = ['scout', 'swarm', 'tank', 'siege', 'saboteur', 'bomber', 'colossus'];

export const ENEMY_TYPE_LABELS: Record<EnemyType, string> = {
  scout: 'Jackal Scouts',
  swarm: 'Mite Drones',
  tank: 'Bulwark Tanks',
  siege: 'Manticore Siege',
  saboteur: 'Null Saboteurs',
  bomber: 'Vulture Bombers',
  colossus: 'Siege Colossi',
};

/** Profile that persists across every run and every browser session on this device. */
export interface LifetimeStats {
  version: 1;
  totalKills: number;
  killsByType: Record<EnemyType, number>;
  bossKills: number;
  wavesCleared: number;
  maxWave: number;
  victories: number;
  defeats: number;
  creditsEarned: number;
  damageDealt: number;
  playTimeSec: number;
  updatedAt: number;
  /** Unique custom (Mod Studio) tower ids the player has created. */
  customTowersCreatedIds: string[];
  customTowersPlacedIds: string[];
  customTowersUpgradedIds: string[];
  customTowersMatchedIds: string[];
  /** Kills credited to custom towers. */
  customTowerKills: number;
  /** Unique community-origin towers the player has placed. */
  communityTowersUsedIds: string[];
}

/** Incremental deltas handed to the profile from a live run. */
export interface LifetimeBatch {
  kills?: Partial<Record<EnemyType, number>>;
  bossKills?: number;
  maxWave?: number;
  wavesCleared?: number;
  victories?: number;
  defeats?: number;
  creditsEarned?: number;
  damageDealt?: number;
  playTimeSec?: number;
  /** Custom tower ids newly created in the Mod Studio (never from installing mods). */
  customTowersCreated?: string[];
  customTowersPlaced?: string[];
  customTowersUpgraded?: string[];
  customTowerMatchesCompleted?: string[];
  customTowerKills?: number;
  communityTowersUsed?: string[];
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  /** Target value for the progress metric. */
  goal: number;
  progress: (stats: LifetimeStats) => number;
}

function nonNegInt(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function nonNegFloat(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

const MAX_TRACKED_IDS = 500;

/** Merges string id lists with de-duplication, length and count bounds. */
function mergeIds(existing: string[], incoming: unknown): string[] {
  if (!Array.isArray(incoming)) return existing;
  const out = [...existing];
  const seen = new Set(out);
  for (const raw of incoming) {
    if (out.length >= MAX_TRACKED_IDS) break;
    if (typeof raw !== 'string') continue;
    const id = raw.trim().slice(0, 160);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function normalizeIds(raw: unknown): string[] {
  return mergeIds([], raw);
}

export function createEmptyLifetimeStats(): LifetimeStats {
  const killsByType = {} as Record<EnemyType, number>;
  for (const type of ENEMY_TYPE_ORDER) killsByType[type] = 0;
  return {
    version: 1,
    totalKills: 0,
    killsByType,
    bossKills: 0,
    wavesCleared: 0,
    maxWave: 0,
    victories: 0,
    defeats: 0,
    creditsEarned: 0,
    damageDealt: 0,
    playTimeSec: 0,
    updatedAt: 0,
    customTowersCreatedIds: [],
    customTowersPlacedIds: [],
    customTowersUpgradedIds: [],
    customTowersMatchedIds: [],
    customTowerKills: 0,
    communityTowersUsedIds: [],
  };
}

/** Coerces unknown/old stored data into a valid profile without ever throwing. */
export function normalizeLifetimeStats(raw: unknown): LifetimeStats {
  const out = createEmptyLifetimeStats();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const kills = r.killsByType && typeof r.killsByType === 'object' ? (r.killsByType as Record<string, unknown>) : {};
  for (const type of ENEMY_TYPE_ORDER) out.killsByType[type] = nonNegInt(kills[type]);
  out.totalKills = Math.max(nonNegInt(r.totalKills), ENEMY_TYPE_ORDER.reduce((sum, type) => sum + out.killsByType[type], 0));
  out.bossKills = nonNegInt(r.bossKills);
  out.wavesCleared = nonNegInt(r.wavesCleared);
  out.maxWave = nonNegInt(r.maxWave);
  out.victories = nonNegInt(r.victories);
  out.defeats = nonNegInt(r.defeats);
  out.creditsEarned = nonNegInt(r.creditsEarned);
  out.damageDealt = nonNegFloat(r.damageDealt);
  out.playTimeSec = nonNegFloat(r.playTimeSec);
  out.updatedAt = nonNegInt(r.updatedAt);
  out.customTowersCreatedIds = normalizeIds(r.customTowersCreatedIds);
  out.customTowersPlacedIds = normalizeIds(r.customTowersPlacedIds);
  out.customTowersUpgradedIds = normalizeIds(r.customTowersUpgradedIds);
  out.customTowersMatchedIds = normalizeIds(r.customTowersMatchedIds);
  out.customTowerKills = nonNegInt(r.customTowerKills);
  out.communityTowersUsedIds = normalizeIds(r.communityTowersUsedIds);
  return out;
}

/** Applies live-run deltas to a profile in place and returns it. Pure with respect to storage. */
export function applyLifetimeBatch(stats: LifetimeStats, batch: LifetimeBatch): LifetimeStats {
  if (batch.kills) {
    for (const type of ENEMY_TYPE_ORDER) {
      const add = nonNegInt(batch.kills[type]);
      if (add > 0) {
        stats.killsByType[type] += add;
        stats.totalKills += add;
      }
    }
  }
  stats.bossKills += nonNegInt(batch.bossKills);
  stats.wavesCleared += nonNegInt(batch.wavesCleared);
  stats.maxWave = Math.max(stats.maxWave, nonNegInt(batch.maxWave));
  stats.victories += nonNegInt(batch.victories);
  stats.defeats += nonNegInt(batch.defeats);
  stats.creditsEarned += nonNegInt(batch.creditsEarned);
  stats.damageDealt += nonNegFloat(batch.damageDealt);
  stats.playTimeSec += nonNegFloat(batch.playTimeSec);
  stats.customTowersCreatedIds = mergeIds(stats.customTowersCreatedIds, batch.customTowersCreated);
  stats.customTowersPlacedIds = mergeIds(stats.customTowersPlacedIds, batch.customTowersPlaced);
  stats.customTowersUpgradedIds = mergeIds(stats.customTowersUpgradedIds, batch.customTowersUpgraded);
  stats.customTowersMatchedIds = mergeIds(stats.customTowersMatchedIds, batch.customTowerMatchesCompleted);
  stats.customTowerKills += nonNegInt(batch.customTowerKills);
  stats.communityTowersUsedIds = mergeIds(stats.communityTowersUsedIds, batch.communityTowersUsed);
  return stats;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-blood', title: 'First Blood', description: 'Destroy your first enemy.', goal: 1, progress: (s) => s.totalKills },
  { id: 'pest-control', title: 'Pest Control', description: 'Destroy 100 enemies.', goal: 100, progress: (s) => s.totalKills },
  { id: 'exterminator', title: 'Exterminator', description: 'Destroy 1,000 enemies.', goal: 1000, progress: (s) => s.totalKills },
  { id: 'hold-the-line', title: 'Hold the Line', description: 'Reach wave 5.', goal: 5, progress: (s) => s.maxWave },
  { id: 'double-digits', title: 'Double Digits', description: 'Reach wave 10.', goal: 10, progress: (s) => s.maxWave },
  { id: 'frontier-veteran', title: 'Frontier Veteran', description: 'Reach wave 20.', goal: 20, progress: (s) => s.maxWave },
  { id: 'beyond-horizon', title: 'Beyond the Horizon', description: 'Reach wave 30.', goal: 30, progress: (s) => s.maxWave },
  { id: 'boss-slayer', title: 'Colossus Slayer', description: 'Destroy a Siege Colossus.', goal: 1, progress: (s) => s.bossKills },
  { id: 'boss-reaper', title: 'Colossus Reaper', description: 'Destroy 10 Siege Colossi.', goal: 10, progress: (s) => s.bossKills },
  {
    id: 'know-your-enemy',
    title: 'Know Your Enemy',
    description: 'Destroy at least one of every enemy type.',
    goal: ENEMY_TYPE_ORDER.length,
    progress: (s) => ENEMY_TYPE_ORDER.filter((type) => s.killsByType[type] > 0).length,
  },
  { id: 'wave-sweeper', title: 'Wave Sweeper', description: 'Clear 10 waves.', goal: 10, progress: (s) => s.wavesCleared },
  { id: 'campaigner', title: 'Campaigner', description: 'Clear 50 waves.', goal: 50, progress: (s) => s.wavesCleared },
  { id: 'victor', title: 'Victor', description: 'Win a campaign.', goal: 1, progress: (s) => s.victories },
  { id: 'war-chest', title: 'War Chest', description: 'Earn £10,000 in total.', goal: 10000, progress: (s) => s.creditsEarned },
  { id: 'heavy-hitter', title: 'Heavy Hitter', description: 'Deal 100,000 damage.', goal: 100000, progress: (s) => s.damageDealt },
  { id: 'marathon', title: 'Long Haul', description: 'Play for one hour.', goal: 3600, progress: (s) => s.playTimeSec },
  {
    id: 'first-custom-tower',
    title: 'First Custom Tower',
    description: 'Create a custom tower in the Mod Studio.',
    goal: 1,
    progress: (s) => s.customTowersCreatedIds.length,
  },
  {
    id: 'custom-tower-placed',
    title: 'Field Test',
    description: 'Place a custom tower on the battlefield.',
    goal: 1,
    progress: (s) => s.customTowersPlacedIds.length,
  },
  {
    id: 'custom-tower-upgraded',
    title: 'Custom Calibration',
    description: 'Upgrade a custom tower.',
    goal: 1,
    progress: (s) => s.customTowersUpgradedIds.length,
  },
  {
    id: 'custom-tower-kill',
    title: 'Bespoke Firepower',
    description: 'Defeat an enemy with a custom tower.',
    goal: 1,
    progress: (s) => s.customTowerKills,
  },
  {
    id: 'custom-tower-match',
    title: 'Home-Grown Defence',
    description: 'Complete a match with a custom tower in play.',
    goal: 1,
    progress: (s) => s.customTowersMatchedIds.length,
  },
  {
    id: 'tower-architect',
    title: 'Tower Architect',
    description: 'Create 3 unique custom towers.',
    goal: 3,
    progress: (s) => s.customTowersCreatedIds.length,
  },
  {
    id: 'community-defender',
    title: 'Community Defender',
    description: 'Use 3 different community towers in battle.',
    goal: 3,
    progress: (s) => s.communityTowersUsedIds.length,
  },
];

export interface AchievementStatus extends AchievementDef {
  value: number;
  ratio: number;
  unlocked: boolean;
}

export function achievementStatuses(stats: LifetimeStats): AchievementStatus[] {
  return ACHIEVEMENTS.map((def) => {
    const value = def.progress(stats);
    return { ...def, value, ratio: Math.max(0, Math.min(1, value / def.goal)), unlocked: value >= def.goal };
  });
}

export function unlockedAchievementCount(stats: LifetimeStats): number {
  return ACHIEVEMENTS.reduce((count, def) => count + (def.progress(stats) >= def.goal ? 1 : 0), 0);
}

// ---------------------------------------------------------------------------
// Browser persistence + change notifications
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();

export function subscribeLifetime(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emitLifetimeChange(): void {
  for (const fn of listeners) fn();
}

export function loadLifetimeStats(): LifetimeStats {
  try {
    if (typeof localStorage === 'undefined') return createEmptyLifetimeStats();
    const raw = localStorage.getItem(LIFETIME_STORAGE_KEY);
    if (!raw) return createEmptyLifetimeStats();
    return normalizeLifetimeStats(JSON.parse(raw));
  } catch {
    return createEmptyLifetimeStats();
  }
}

export function saveLifetimeStats(stats: LifetimeStats): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LIFETIME_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // Storage can be unavailable (private mode / quota); achievements remain in memory for this run.
  }
}

/** Clears all lifetime service statistics and achievements, persisting a clean record. */
export function resetLifetimeStats(): LifetimeStats {
  const stats = createEmptyLifetimeStats();
  stats.updatedAt = Date.now();
  saveLifetimeStats(stats);
  emitLifetimeChange();
  return stats;
}

/** Loads, mutates and persists the lifelong profile, then notifies any subscribed UI. */
export function recordLifetime(batch: LifetimeBatch): LifetimeStats {
  const stats = applyLifetimeBatch(loadLifetimeStats(), batch);
  stats.updatedAt = Date.now();
  saveLifetimeStats(stats);
  emitLifetimeChange();
  return stats;
}

export function formatPlayTime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec % 60}s`;
  return `${sec}s`;
}
