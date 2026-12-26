import { describe, expect, it } from 'vitest';
import { buildSpawnQueue, planWave, waveEnemyCount } from './content';
import type { GameRules } from './types';

function rules(aircraftEnabled = true): GameRules {
  return {
    presetId: 'growth-test',
    presetName: 'Growth Test',
    startingCredits: 900,
    baseHealth: 2600,
    totalWaves: 0,
    aircraftEnabled,
    enemyScaling: 1.05,
    seed: 424242,
  };
}

function countsFor(wave: number, r: GameRules): Record<string, number> {
  const out: Record<string, number> = {};
  for (const entry of planWave(wave, r).entries) out[entry.type] = entry.count;
  return out;
}

describe('unbounded wave growth', () => {
  it('removes the old per-type enemy caps so late waves field hundreds of vehicles', () => {
    const r = rules(true);
    const w42 = countsFor(42, r);
    // Previous hard caps were scout 40, swarm 30, saboteur 8, tank 8, siege 8, bomber 6.
    expect(w42.scout).toBeGreaterThan(40);
    expect(w42.swarm).toBeGreaterThan(30);
    expect(w42.saboteur).toBeGreaterThan(8);
    expect(w42.tank).toBeGreaterThan(8);
    expect(w42.siege).toBeGreaterThan(8);
    expect(w42.bomber).toBeGreaterThan(6);
    expect(waveEnemyCount(50, r)).toBeGreaterThan(150);
    expect(waveEnemyCount(74, r)).toBeGreaterThan(250);
  });

  it('keeps total wave size increasing as waves progress, while boss waves still trim their escort', () => {
    const r = rules(true);
    const waveTotals = [1, 4, 9, 14, 19, 24, 29, 34, 39, 44, 49, 54, 64, 74, 99].map((w) => waveEnemyCount(w, r));
    for (let i = 1; i < waveTotals.length; i++) expect(waveTotals[i]).toBeGreaterThan(waveTotals[i - 1]);
    for (const w of [5, 15, 25, 35, 50, 75]) {
      expect(planWave(w, r).boss).toBe(true);
      expect(countsFor(w, r).colossus).toBe(1);
    }
    // Later worlds are much larger than earlier ones: wave 100 roughly doubles wave 50.
    expect(waveEnemyCount(100, r)).toBeGreaterThan(waveEnemyCount(50, r) * 1.7);
    // Aircraft only appear when the optional rule is on.
    expect(countsFor(42, rules(false)).bomber).toBeUndefined();
    expect(countsFor(42, rules(true)).bomber).toBeGreaterThan(0);
  });

  it('spawn queues match the previewed total and defer overflow rather than dropping enemies', () => {
    const r = rules(true);
    for (const w of [1, 12, 27, 43, 61]) {
      const preview = planWave(w, r).entries.reduce((sum, e) => sum + e.count, 0);
      const queue = buildSpawnQueue(w, r);
      expect(queue).toHaveLength(preview);
      expect(queue).toHaveLength(waveEnemyCount(w, r));
      // Spawn times are monotonically non-decreasing and finite for every queued enemy.
      for (let i = 1; i < queue.length; i++) {
        expect(queue[i].time).toBeGreaterThanOrEqual(queue[i - 1].time);
        expect(Number.isFinite(queue[i].time)).toBe(true);
      }
    }
  });
});
