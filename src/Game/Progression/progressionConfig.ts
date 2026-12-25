// Configurable progression curve and reward values. Gameplay systems read from
// here instead of hardcoding experience numbers throughout the application.

export interface ProgressionConfig {
  curve: {
    baseXp: number;
    perLevelXp: number;
    minXp: number;
    maxLevel: number;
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
  curve: { baseXp: 100, perLevelXp: 50, minXp: 10, maxLevel: 100000 },
  rewards: {
    enemyDefeat: 8,
    waveClear: 40,
    bossDefeat: 100,
    matchVictory: 200,
    matchDefeat: 40,
    newEnemyDiscovery: 25,
    firstTowerUse: 15,
    researchUnlock: 10,
    maxSingleReward: 100000,
    maxPerSourcePerMatch: 50000,
  },
  achievementXp: {
    'first-blood': 50,
    'pest-control': 120,
    exterminator: 300,
    'hold-the-line': 100,
    'double-digits': 180,
    'frontier-veteran': 350,
    'beyond-horizon': 500,
    'boss-slayer': 200,
    'boss-reaper': 500,
    'know-your-enemy': 250,
    'wave-sweeper': 150,
    campaigner: 400,
    victor: 300,
    'war-chest': 150,
    'heavy-hitter': 200,
    marathon: 200,
    'first-custom-tower': 100,
    'custom-tower-placed': 80,
    'custom-tower-upgraded': 100,
    'custom-tower-kill': 150,
    'custom-tower-match': 150,
    'tower-architect': 250,
    'community-defender': 200,
  },
  limits: {
    maxTransactions: 600,
    maxProcessedRewards: 2000,
    maxNotices: 8,
    maxUnlockedResearch: 5000,
  },
};

/** XP needed to advance from current level L: XP(L) = 100 + 50 × L (L0→L1 = 100, L1→L2 = 150, …). */
export function xpForLevel(level: number, config: ProgressionConfig = PROGRESSION_CONFIG): number {
  const l = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  return Math.max(config.curve.minXp, Math.round(config.curve.baseXp + config.curve.perLevelXp * l));
}

export function achievementXp(id: string): number {
  return PROGRESSION_CONFIG.achievementXp[id] ?? 0;
}
