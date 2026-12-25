import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ENEMY_TYPE_ORDER,
  achievementStatuses,
  applyLifetimeBatch,
  createEmptyLifetimeStats,
  formatPlayTime,
  normalizeLifetimeStats,
  unlockedAchievementCount,
} from './achievements';

describe('lifelong service record and achievements', () => {
  it('starts empty with a counter for every enemy type', () => {
    const stats = createEmptyLifetimeStats();
    expect(stats.totalKills).toBe(0);
    expect(stats.maxWave).toBe(0);
    expect(Object.keys(stats.killsByType).sort()).toEqual([...ENEMY_TYPE_ORDER].sort());
    for (const type of ENEMY_TYPE_ORDER) expect(stats.killsByType[type]).toBe(0);
    expect(unlockedAchievementCount(stats)).toBe(0);
    expect(formatPlayTime(0)).toBe('0s');
    expect(formatPlayTime(125)).toBe('2m 5s');
    expect(formatPlayTime(3660)).toBe('1h 1m');
  });

  it('folds kills by type, bosses, waves, wins and cumulative totals into the profile', () => {
    const stats = createEmptyLifetimeStats();
    applyLifetimeBatch(stats, { kills: { scout: 12, tank: 3 }, maxWave: 5 });
    expect(stats.totalKills).toBe(15);
    expect(stats.killsByType.scout).toBe(12);
    expect(stats.killsByType.tank).toBe(3);
    expect(stats.killsByType.colossus).toBe(0);
    expect(stats.maxWave).toBe(5);

    applyLifetimeBatch(stats, {
      kills: { colossus: 1, swarm: 4 },
      bossKills: 1,
      maxWave: 10,
      wavesCleared: 9,
      victories: 1,
      creditsEarned: 2450,
      damageDealt: 5123.5,
      playTimeSec: 600,
    });
    expect(stats.totalKills).toBe(20);
    expect(stats.killsByType.colossus).toBe(1);
    expect(stats.bossKills).toBe(1);
    expect(stats.maxWave).toBe(10); // never decreases
    expect(stats.wavesCleared).toBe(9);
    expect(stats.victories).toBe(1);
    expect(stats.creditsEarned).toBe(2450);
    expect(stats.damageDealt).toBeCloseTo(5123.5, 5);
    expect(stats.playTimeSec).toBe(600);

    // A later, lower wave reading never regresses the record.
    applyLifetimeBatch(stats, { maxWave: 3 });
    expect(stats.maxWave).toBe(10);
  });

  it('unlocks achievements from lifetime totals and reports per-achievement progress', () => {
    const stats = createEmptyLifetimeStats();
    applyLifetimeBatch(stats, { kills: { scout: 1 }, maxWave: 1 });
    let statuses = achievementStatuses(stats);
    const first = statuses.find((a) => a.id === 'first-blood')!;
    expect(first.unlocked).toBe(true);
    expect(first.ratio).toBe(1);
    const pest = statuses.find((a) => a.id === 'pest-control')!;
    expect(pest.unlocked).toBe(false);
    expect(pest.value).toBe(1);
    expect(pest.ratio).toBeCloseTo(0.01, 5);

    applyLifetimeBatch(stats, { kills: { scout: 99, tank: 1, siege: 1, saboteur: 1, swarm: 1, bomber: 1, colossus: 1 }, bossKills: 1, maxWave: 10, wavesCleared: 10, victories: 1, creditsEarned: 10000, damageDealt: 100000, playTimeSec: 3600 });
    statuses = achievementStatuses(stats);
    const byId = new Map(statuses.map((a) => [a.id, a]));
    for (const id of ['first-blood', 'pest-control', 'hold-the-line', 'double-digits', 'boss-slayer', 'know-your-enemy', 'wave-sweeper', 'victor', 'war-chest', 'heavy-hitter', 'marathon']) {
      expect(byId.get(id)?.unlocked, id).toBe(true);
    }
    expect(byId.get('exterminator')?.unlocked).toBe(false);
    expect(byId.get('exterminator')?.value).toBe(106);
    expect(byId.get('frontier-veteran')?.unlocked).toBe(false);
    expect(unlockedAchievementCount(stats)).toBe(statuses.filter((a) => a.unlocked).length);
  });

  it('keeps achievement definitions unique and well-formed', () => {
    const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
    expect(ids.size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.goal).toBeGreaterThan(0);
      expect(a.title.length).toBeGreaterThan(0);
      expect(a.description.length).toBeGreaterThan(0);
    }
  });

  it('normalizes missing, corrupt or malicious stored data safely', () => {
    expect(normalizeLifetimeStats(null).totalKills).toBe(0);
    expect(normalizeLifetimeStats('nonsense').totalKills).toBe(0);
    const repaired = normalizeLifetimeStats({
      totalKills: -5,
      killsByType: { scout: 7, tank: '12', bogus: 99, colossus: 2 },
      maxWave: 3.9,
      creditsEarned: -100,
      damageDealt: 'oops',
      bossKills: 1,
    });
    expect(repaired.killsByType.scout).toBe(7);
    expect(repaired.killsByType.tank).toBe(0);
    expect(repaired.killsByType.colossus).toBe(2);
    expect(repaired.totalKills).toBe(9); // derived from valid per-type counts
    expect(repaired.maxWave).toBe(3);
    expect(repaired.creditsEarned).toBe(0);
    expect(repaired.damageDealt).toBe(0);
    expect(repaired.bossKills).toBe(1);
    expect('bogus' in repaired.killsByType).toBe(false);
  });
});
