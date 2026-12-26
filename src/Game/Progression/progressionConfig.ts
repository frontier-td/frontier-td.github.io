// Configurable progression curve and reward values. Gameplay systems read from
// here instead of hardcoding experience numbers throughout the application.

export interface ProgressionConfig {
  curve: {
    /** XP needed for level 0→1. Later levels grow linearly plus quadratically. */
    baseXp: number;
    /** Linear XP growth added per current level. */
    perLevelXp: number;
    /** Quadratic slowdown: added per level squared so high levels take progressively longer. */
    quadraticXp: number;
    minXp: number;
    maxLevel: number;
    /** Bonus research points granted whenever a new level is a multiple of this interval. */
    milestoneLevels: number;
    /** Extra research points granted at each milestone level (on top of the normal 1 per level). */
    milestoneBonusPoints: number;
  };
  rewards: {
    enemyDefeat: number;
    waveClear: number;
    bossDefeat: number;
    matchVictory: number;
    matchDefeat: number;
    newEnemyDiscovery: number;
    firstTowerUse: number;
    researchUnlock: number;
    /** Maximum experience accepted from a single reward transaction. */
    maxSingleReward: number;
    /** Maximum experience a source may award per match (guards event floods). */
    maxPerSourcePerMatch: number;
  };
  achievementXp: Record<string, number>;
  limits: {
    maxTransactions: number;
    maxProcessedRewards: number;
    maxNotices: number;
    maxUnlockedResearch: number;
  };
}

export const PROGRESSION_CONFIG: ProgressionConfig = {
  // Deliberately slow curve: a typical campaign yields only a few early levels,
  // and each later level takes substantially more experience than the last.
  curve: { baseXp: 150, perLevelXp: 85, quadraticXp: 18, minXp: 50, maxLevel: 100000, milestoneLevels: 10, milestoneBonusPoints: 2 },
  rewards: {
    enemyDefeat: 2,
    waveClear: 15,
    bossDefeat: 30,
    matchVictory: 80,
    matchDefeat: 15,
    newEnemyDiscovery: 10,
    firstTowerUse: 5,
    // Research unlocks no longer feed XP: levels come from playing, not from the tree.
    researchUnlock: 0,
    maxSingleReward: 5000,
    maxPerSourcePerMatch: 50000,
  },
  achievementXp: {
    'first-blood': 25,
    'pest-control': 50,
    exterminator: 120,
    'hold-the-line': 40,
    'double-digits': 80,
    'frontier-veteran': 150,
    'beyond-horizon': 220,
    'boss-slayer': 80,
    'boss-reaper': 200,
    'know-your-enemy': 100,
    'wave-sweeper': 60,
    campaigner: 160,
    victor: 120,
    'war-chest': 60,
    'heavy-hitter': 80,
    marathon: 80,
    'first-custom-tower': 40,
    'custom-tower-placed': 30,
    'custom-tower-upgraded': 40,
    'custom-tower-kill': 60,
    'custom-tower-match': 60,
    'tower-architect': 100,
    'community-defender': 80,
  },
  limits: {
    maxTransactions: 600,
    maxProcessedRewards: 2000,
    maxNotices: 8,
    maxUnlockedResearch: 5000,
  },
};

/** XP needed to advance from current level L: base + perLevel×L + quadratic×L². */
export function xpForLevel(level: number, config: ProgressionConfig = PROGRESSION_CONFIG): number {
  const l = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  const quadratic = Number.isFinite(config.curve.quadraticXp) ? config.curve.quadraticXp : 0;
  return Math.max(config.curve.minXp, Math.round(config.curve.baseXp + config.curve.perLevelXp * l + quadratic * l * l));
}

/** Research points granted for reaching a specific level (1 normally, plus the milestone bonus every 10th level). */
export function researchPointsForLevel(level: number, config: ProgressionConfig = PROGRESSION_CONFIG): number {
  const l = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  const interval = Math.max(1, Math.floor(config.curve.milestoneLevels ?? 10));
  const bonus = config.curve.milestoneBonusPoints ?? 2;
  return 1 + (l % interval === 0 ? bonus : 0);
}

/** Total research points earned by reaching `level` from level 0. */
export function researchPointsEarnedForLevels(level: number, config: ProgressionConfig = PROGRESSION_CONFIG): number {
  const l = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  const interval = Math.max(1, Math.floor(config.curve.milestoneLevels ?? 10));
  const bonus = config.curve.milestoneBonusPoints ?? 2;
  return l + Math.floor(l / interval) * bonus;
}

export function achievementXp(id: string): number {
  return PROGRESSION_CONFIG.achievementXp[id] ?? 0;
}
