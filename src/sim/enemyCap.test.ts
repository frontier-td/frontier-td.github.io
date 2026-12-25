import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import type { GameRules } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'test-cap',
    presetName: 'Performance Cap Test',
    startingCredits: 100000,
    baseHealth: 500000,
    totalWaves: 1,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 424242,
    ...over,
  };
}

function deployedSim(withTurrets = false): Simulation {
  const sim = new Simulation(makeRules());
  const res = sim.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  if (withTurrets) {
    // Enough autocannon coverage around the command base to actually clear each wave.
    let placed = 0;
    for (const [x, y] of [
      [-4, -4],
      [2, -4],
      [-4, 2],
      [2, 2],
      [-5, -1],
      [3, -1],
      [-1, -5],
      [-1, 3],
      [-6, -6],
      [4, -6],
      [-6, 4],
      [4, 4],
    ]) {
      const turret = sim.placeStructure('turret', x, y, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
      if (turret.ok) placed++;
    }
    expect(placed).toBeGreaterThanOrEqual(4);
  }
  return sim;
}

function step(sim: Simulation, seconds: number, onTick?: () => void): void {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    if (sim.status !== 'playing') break;
    sim.drainEvents();
    sim.update(FIXED_DT);
    onTick?.();
  }
}

describe('maximum active enemies performance setting', () => {
  it('defers wave spawns at the cap without deleting enemies or blocking wave completion', () => {
    const sim = deployedSim(true);
    sim.setMaxActiveEnemies(2);
    expect(sim.startWave().ok).toBe(true);
    const totalQueued = sim.waveTotal;
    expect(totalQueued).toBeGreaterThan(2);

    let peak = 0;
    for (let i = 0; i < 60 * 240 && sim.status === 'playing'; i++) {
      sim.drainEvents();
      sim.update(FIXED_DT);
      peak = Math.max(peak, sim.enemies.size);
      expect(sim.enemies.size).toBeLessThanOrEqual(2);
    }

    expect(peak).toBe(2);
    // Every queued enemy was spawned; nothing was silently dropped.
    expect(sim.spawnCursor).toBe(sim.spawnQueue.length);
    expect(sim.waveSpawned).toBe(totalQueued);
    expect(sim.stats.wavesCleared).toBe(1);
    expect(sim.status).toBe('victory');
  });

  it('never removes existing enemies when the cap is lowered mid-wave', () => {
    const sim = deployedSim();
    expect(sim.startWave().ok).toBe(true);
    // Spawn until at least three enemies are active with no cap.
    for (let i = 0; i < 60 * 20 && sim.enemies.size < 3; i++) {
      sim.drainEvents();
      sim.update(FIXED_DT);
    }
    const before = sim.enemies.size;
    expect(before).toBeGreaterThanOrEqual(3);

    sim.setMaxActiveEnemies(1);
    const idsBefore = new Set(sim.enemies.keys());
    sim.update(FIXED_DT);
    // Existing entities are untouched; only new spawns are deferred.
    expect(sim.enemies.size).toBeGreaterThanOrEqual(before);
    for (const id of idsBefore) expect(sim.enemies.has(id)).toBe(true);

    const spawnedBefore = sim.waveSpawned;
    step(sim, 0.4);
    expect(sim.waveSpawned).toBe(spawnedBefore); // no new spawns while above the cap
  });

  it('restores unlimited spawning with 0 (engine default)', () => {
    const sim = deployedSim();
    sim.setMaxActiveEnemies(1);
    expect(sim.maxActiveEnemies).toBe(1);
    sim.setMaxActiveEnemies(0);
    expect(sim.maxActiveEnemies).toBe(0);
    sim.setMaxActiveEnemies(-12);
    expect(sim.maxActiveEnemies).toBe(0);
    expect(sim.startWave().ok).toBe(true);
    step(sim, 9);
    expect(sim.enemies.size).toBeGreaterThan(1);
  });
});
