import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import type { GameRules, TurretStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'tornado-test',
    presetName: 'Tornado Test',
    startingCredits: 100000,
    baseHealth: 80000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 24680,
    ...over,
  };
}

function createSim(over: Partial<GameRules> = {}): Simulation {
  const sim = new Simulation(makeRules(over));
  expect(sim.foundBase(-2, -2).ok).toBe(true);
  return sim;
}

function buildTornado(sim: Simulation, x: number, y: number): TurretStructure {
  const res = sim.placeStructure('turret', x, y, { frameId: 'sentry', weaponId: 'tornado_tower', modifierId: 'none', policy: 'closest' });
  expect(res.ok, res.reason).toBe(true);
  return sim.structures.get(res.id!) as TurretStructure;
}

function startEmptyWave(sim: Simulation): void {
  expect(sim.startWave().ok).toBe(true);
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.waveSpawned = 0;
}

describe('tornado tower diminishing returns', () => {
  it('pushes the same vehicle back less each time so it can still close on the base', () => {
    const sim = createSim();
    const tower = buildTornado(sim, 2, 0);
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 6, 0)!;
    expect(tank).not.toBeNull();
    const jumps: number[] = [];
    let prevShots = tower.shotsFired;
    let prevDist = sim.distanceToBase(tank.x, tank.y);
    let pushedOnce = false;
    let reachedBase = false;
    for (let i = 0; i < Math.round(45 / FIXED_DT); i++) {
      sim.update(FIXED_DT);
      if (sim.status !== 'playing') break;
      const dist = sim.distanceToBase(tank.x, tank.y);
      if (tower.shotsFired > prevShots) {
        const delta = dist - prevDist;
        // A wind push happened when the distance to the base jumps noticeably outward; ignore shots that hit other things.
        if (delta > 0.12) {
          jumps.push(delta);
          pushedOnce = true;
        }
        prevShots = tower.shotsFired;
      }
      if (tank.alive) {
        prevDist = dist;
        if (dist <= 1.3) reachedBase = true;
      }
      if (sim.stats.baseDamageTaken > 0 || reachedBase) {
        reachedBase = true;
        break;
      }
    }
    expect(pushedOnce).toBe(true);
    expect(jumps.length).toBeGreaterThanOrEqual(3);
    // Successive pushes shrink: first > second > third (diminishing returns).
    expect(jumps[0]).toBeGreaterThan(jumps[1]);
    expect(jumps[1]).toBeGreaterThan(jumps[2]);
    // With diminishing returns the tank eventually gets close / reaches the base instead of being held forever.
    expect(reachedBase).toBe(true);
  });

  it('lets enemies through a cluster of tornado towers instead of making the base untouchable', () => {
    const sim = createSim();
    buildTornado(sim, 2, 0);
    buildTornado(sim, 2, 1);
    buildTornado(sim, 1, 2);
    startEmptyWave(sim);
    // A couple of heavy vehicles from different angles.
    const a = sim.spawnEnemyAt('tank', 6, 0)!;
    const b = sim.spawnEnemyAt('tank', 1, 6)!;
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    let closest = Infinity;
    for (let i = 0; i < Math.round(50 / FIXED_DT); i++) {
      sim.update(FIXED_DT);
      if (sim.status !== 'playing') break;
      for (const e of sim.enemies.values()) if (e.alive) closest = Math.min(closest, sim.distanceToBase(e.x, e.y));
      if (sim.stats.baseDamageTaken > 0) break;
    }
    // Enemies get close enough to hit the base despite three tornado towers guarding the approach.
    expect(sim.stats.baseDamageTaken).toBeGreaterThan(0);
    expect(closest).toBeLessThanOrEqual(1.3);
  });
});
