import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import { RUNWAY_COST, RUNWAY_H, RUNWAY_JETS, RUNWAY_W } from './content';
import type { GameRules, RunwayStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'runway-test',
    presetName: 'Runway Test',
    startingCredits: 100000,
    baseHealth: 50000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 424242,
    ...over,
  };
}

function createSim(over: Partial<GameRules> = {}): Simulation {
  const sim = new Simulation(makeRules(over));
  const res = sim.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  return sim;
}

function findRunwaySpot(sim: Simulation, skip: Set<string> = new Set()): { x: number; y: number } {
  for (let y = -12; y <= 12; y++) {
    for (let x = -12; x <= 12; x++) {
      if (skip.has(`${x},${y}`)) continue;
      if (sim.canPlace('runway', x, y).ok) return { x, y };
    }
  }
  throw new Error('No runway spot found');
}

function step(sim: Simulation, seconds: number): void {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    if (sim.status !== 'playing') break;
    sim.update(FIXED_DT);
  }
}

describe('airfield runway and player jets', () => {
  it('builds a 4×2 runway with jets even when the optional aircraft rule is off', () => {
    const sim = createSim({ aircraftEnabled: false });
    // Airbase is still gated behind the aircraft rule.
    const airbaseCheck = sim.canPlace('airbase', 4, 4);
    expect(airbaseCheck.ok).toBe(false);
    expect(airbaseCheck.reason).toMatch(/aircraft/i);
    // Runway is always available.
    const spot = findRunwaySpot(sim);
    const creditsBefore = sim.credits;
    const res = sim.placeStructure('runway', spot.x, spot.y);
    expect(res.ok, res.reason).toBe(true);
    expect(res.cost).toBe(RUNWAY_COST);
    expect(sim.credits).toBe(creditsBefore - RUNWAY_COST);
    const runway = sim.structures.get(res.id!) as RunwayStructure;
    expect(runway.kind).toBe('runway');
    expect(runway.w).toBe(RUNWAY_W);
    expect(runway.h).toBe(RUNWAY_H);
    // Two jets launch automatically, tied to the runway; interceptors still separate.
    const jets = sim.playerAircraft.filter((a) => a.kind === 'jet' && a.airbaseId === runway.id);
    expect(jets.length).toBe(RUNWAY_JETS);
    expect(sim.jetsFor(runway.id)).toBe(RUNWAY_JETS);
    expect(sim.aircraftCount()).toBe(0);
    // Airbase buildAircraft remains gated by the rules, not satisfied by runway jets.
    expect(sim.buildAircraft().ok).toBe(false);
    // Runways are stackable: build another, sell one — only its jets leave.
    const spot2 = findRunwaySpot(sim, new Set([`${spot.x},${spot.y}`]));
    const res2 = sim.placeStructure('runway', spot2.x, spot2.y);
    expect(res2.ok, res2.reason).toBe(true);
    expect(sim.playerAircraft.filter((a) => a.kind === 'jet').length).toBe(RUNWAY_JETS * 2);
    expect(sim.sellStructure(res.id!).ok).toBe(true);
    expect(sim.jetsFor(runway.id)).toBe(0);
    expect(sim.playerAircraft.filter((a) => a.kind === 'jet').length).toBe(RUNWAY_JETS);
    expect(sim.playerAircraft.every((a) => a.kind === 'jet' && a.airbaseId === res2.id)).toBe(true);
  });

  it('jets patrol their runway and attack ground and air targets', () => {
    const sim = createSim();
    const spot = findRunwaySpot(sim);
    const res = sim.placeStructure('runway', spot.x, spot.y);
    expect(res.ok, res.reason).toBe(true);
    const runway = sim.structures.get(res.id!) as RunwayStructure;
    expect(sim.startWave().ok).toBe(true);
    // Spawn targets close to the runway (a ground tank and an aircraft).
    const cx = Math.floor(runway.x + runway.w / 2);
    const cy = Math.floor(runway.y + runway.h / 2);
    const ground = sim.spawnEnemyAt('tank', cx + 3, cy);
    const air = sim.spawnEnemyAt('bomber', cx - 3, cy - 2);
    expect(ground).not.toBeNull();
    expect(air).not.toBeNull();
    ground!.frozenUntil = 100;
    air!.frozenUntil = 100;
    sim.drainEvents();
    step(sim, 4);
    expect(sim.stats.shotsFired).toBeGreaterThan(0);
    expect(sim.stats.damageBySource['Runway Jet'] ?? 0).toBeGreaterThan(0);
    expect(ground!.hp).toBeLessThan(ground!.maxHp);
    expect(air!.hp).toBeLessThan(air!.maxHp);
    // No local aircraft target → jets orbit instead of sitting idle on the strip.
    ground!.alive = false;
    air!.alive = false;
    const before = sim.playerAircraft.map((a) => ({ id: a.id, x: a.x, y: a.y }));
    step(sim, 1.5);
    const moved = sim.playerAircraft.some((a) => {
      const b = before.find((p) => p.id === a.id);
      return b && Math.hypot(a.x - b.x, a.y - b.y) > 0.2;
    });
    expect(moved).toBe(true);
  });

  it('persists runways and jet kinds through save/load and rejects blocked footprints', () => {
    const sim = createSim();
    const spot = findRunwaySpot(sim);
    const res = sim.placeStructure('runway', spot.x, spot.y);
    expect(res.ok).toBe(true);
    // Placing another runway overlapping the first is rejected.
    expect(sim.canPlace('runway', spot.x, spot.y).ok).toBe(false);
    const snapshot = JSON.parse(JSON.stringify(sim.serialize()));
    const restored = Simulation.fromSerialized(snapshot);
    const restoredRunway = restored.structures.get(res.id!);
    expect(restoredRunway?.kind).toBe('runway');
    expect(restoredRunway?.w).toBe(RUNWAY_W);
    const restoredJets = restored.playerAircraft.filter((a) => a.kind === 'jet' && a.airbaseId === res.id);
    expect(restoredJets.length).toBe(RUNWAY_JETS);
    expect(restored.canPlace('airbase', 8, 8).ok).toBe(false);
  });
});
