import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import {
  MINER_AGGRO_RANGE,
  MINER_COST,
  MINER_HP,
  MINER_MAX_LEVEL,
  MINER_UPGRADE_COSTS,
  minerUpgradeCost,
  minerYieldPerSec,
} from './content';
import type { Coord, GameRules, MinerStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'miner-test',
    presetName: 'Miner Test',
    startingCredits: 100000,
    baseHealth: 50000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 13579,
    ...over,
  };
}

function createSim(over: Partial<GameRules> = {}): Simulation {
  const sim = new Simulation(makeRules(over));
  const res = sim.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  return sim;
}

/** Finds an explored, free resource deposit cell. */
function findDepositCell(sim: Simulation, skip: Set<string> = new Set()): { x: number; y: number; depositId: string } {
  for (const dep of sim.world.deposits.values()) {
    for (const c of dep.cells) {
      if (skip.has(`${c.x},${c.y}`)) continue;
      if (!sim.world.isExplored(c.x, c.y)) continue;
      if (sim.canPlace('miner', c.x, c.y).ok) return { x: c.x, y: c.y, depositId: dep.id };
    }
  }
  throw new Error('No free explored deposit cell found');
}

function buildMiner(sim: Simulation, skip: Set<string> = new Set()): MinerStructure {
  const cell = findDepositCell(sim, skip);
  const res = sim.placeStructure('miner', cell.x, cell.y);
  expect(res.ok, res.reason).toBe(true);
  skip.add(`${cell.x},${cell.y}`);
  return sim.structures.get(res.id!) as MinerStructure;
}

function tick(sim: Simulation, seconds: number, stop?: () => boolean): void {
  const n = Math.ceil(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    if (sim.status !== 'playing') break;
    sim.update(FIXED_DT);
    if (stop && stop()) break;
  }
}

function baseCenter(sim: Simulation): { x: number; y: number } {
  const base = sim.getBase();
  return { x: Math.floor(base.x + base.w / 2), y: Math.floor(base.y + base.h / 2) };
}

/** Finds an open explored cell at a given Chebyshev distance from a cell, preferring one that can spawn a ground enemy. */
function findCellAtRange(sim: Simulation, from: { x: number; y: number }, range: number, skip: Set<string> = new Set()): Coord | null {
  const c = baseCenter(sim);
  const candidates: Array<Coord & { d: number }> = [];
  for (let r = 2; r <= 15; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = from.x + dx;
        const y = from.y + dy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== range) continue;
        if (!sim.world.isExplored(x, y)) continue;
        if (sim.structureAtCell(x, y)) continue;
        if (sim.world.obstacleAt(x, y) || sim.world.depositAt(x, y)) continue;
        if (!sim.world.isPassableTerrain(x, y)) continue;
        if (skip.has(`${x},${y}`)) continue;
        candidates.push({ x, y, d: Math.hypot(x - c.x, y - c.y) });
      }
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const cand of candidates) {
    if (sim.computeEnemyRoute('scout', { x: cand.x, y: cand.y }, 12345, null)) return { x: cand.x, y: cand.y };
  }
  return null;
}

describe('resource miners', () => {
  it('can only be built on resource deposits, costs a flat fee and exposes upgrade tiers', () => {
    const sim = createSim();
    const c = baseCenter(sim);
    // Non-deposit ground is rejected.
    let nonDeposit: { x: number; y: number } | null = null;
    for (let dy = -6; dy <= 6 && !nonDeposit; dy++) {
      for (let dx = -6; dx <= 6 && !nonDeposit; dx++) {
        const x = c.x + dx;
        const y = c.y + dy;
        if (!sim.world.isExplored(x, y)) continue;
        if (sim.world.depositAt(x, y)) continue;
        if (sim.world.obstacleAt(x, y) || sim.structureAtCell(x, y)) continue;
        if (!sim.world.isPassableTerrain(x, y)) continue;
        nonDeposit = { x, y };
      }
    }
    expect(nonDeposit).not.toBeNull();
    const denied = sim.canPlace('miner', nonDeposit!.x, nonDeposit!.y);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toMatch(/deposit/i);

    const cell = findDepositCell(sim);
    const creditsBefore = sim.credits;
    const placed = sim.placeStructure('miner', cell.x, cell.y);
    expect(placed.ok, placed.reason).toBe(true);
    expect(placed.cost).toBe(MINER_COST);
    expect(sim.credits).toBe(creditsBefore - MINER_COST);
    const miner = sim.structures.get(placed.id!) as MinerStructure;
    expect(miner.kind).toBe('miner');
    expect(miner.hp).toBe(MINER_HP);
    expect(miner.maxHp).toBe(MINER_HP);
    expect(miner.level).toBe(0);
    expect(miner.depositId).toBe(cell.depositId);
    // The occupied deposit cell cannot host a second miner.
    expect(sim.canPlace('miner', cell.x, cell.y).ok).toBe(false);
    // A second deposit cell can host another miner at the same price.
    const cell2 = findDepositCell(sim, new Set([`${cell.x},${cell.y}`]));
    const placed2 = sim.placeStructure('miner', cell2.x, cell2.y);
    expect(placed2.ok, placed2.reason).toBe(true);
    expect(placed2.cost).toBe(MINER_COST);

    // Yield curve and upgrade costs.
    expect(minerYieldPerSec(0)).toBe(2);
    expect(minerYieldPerSec(1)).toBe(2.8);
    expect(minerYieldPerSec(2)).toBe(3.6);
    expect(minerYieldPerSec(3)).toBe(4.4);
    expect(minerYieldPerSec(4)).toBe(5.2);
    for (let lvl = 0; lvl < MINER_MAX_LEVEL; lvl++) expect(minerUpgradeCost(lvl)).toBe(MINER_UPGRADE_COSTS[lvl]);
    expect(minerUpgradeCost(MINER_MAX_LEVEL)).toBeNull();

    // Upgrades raise extraction and a little durability.
    const beforeUpgrade = sim.credits;
    const hpBefore = miner.maxHp;
    for (let lvl = 0; lvl < MINER_MAX_LEVEL; lvl++) {
      const up = sim.upgradeMiner(miner.id);
      expect(up.ok, up.reason).toBe(true);
      expect(up.cost).toBe(MINER_UPGRADE_COSTS[lvl]);
      expect(miner.level).toBe(lvl + 1);
      expect(minerYieldPerSec(miner.level)).toBeGreaterThan(minerYieldPerSec(lvl));
    }
    expect(miner.maxHp).toBeGreaterThan(hpBefore);
    expect(sim.credits).toBe(beforeUpgrade - MINER_UPGRADE_COSTS.reduce((a, b) => a + b, 0));
    const maxed = sim.upgradeMiner(miner.id);
    expect(maxed.ok).toBe(false);
    expect(maxed.reason).toMatch(/maximum/i);

    // Not enough credits refuses an upgrade.
    const simPoor = createSim({ startingCredits: 100000 });
    const poorMiner = buildMiner(simPoor);
    simPoor.credits = 10;
    const poorUp = simPoor.upgradeMiner(poorMiner.id);
    expect(poorUp.ok).toBe(false);
    expect(poorUp.reason).toMatch(/Insufficient/i);

    // Selling refunds half of everything invested and leaves the deposit available again.
    const total = miner.totalCost;
    const creditsPreSell = sim.credits;
    const sold = sim.sellStructure(miner.id);
    expect(sold.ok).toBe(true);
    expect(sold.refund).toBe(Math.floor(total * 0.5));
    expect(sim.credits).toBe(creditsPreSell + Math.floor(total * 0.5));
    expect(sim.structures.has(miner.id)).toBe(false);
    expect(sim.canPlace('miner', cell.x, cell.y).ok).toBe(true);
  });

  it('banks steady passive income that scales with upgrades without breaking the bank', () => {
    const sim = createSim();
    const miner = buildMiner(sim);
    const start = sim.credits;
    const earnedStart = sim.stats.creditsEarned;
    tick(sim, 10);
    // Level 0: £2/s -> about £20 over ten seconds.
    const earned0 = sim.credits - start;
    expect(earned0).toBeGreaterThanOrEqual(19);
    expect(earned0).toBeLessThanOrEqual(21);
    expect(miner.extracted).toBe(earned0);
    expect(sim.stats.creditsEarned - earnedStart).toBe(earned0);

    // Upgrade to max level; extraction should rise to £5.2/s.
    for (let i = 0; i < MINER_MAX_LEVEL; i++) expect(sim.upgradeMiner(miner.id).ok).toBe(true);
    const before = sim.credits;
    tick(sim, 10);
    const earned4 = sim.credits - before;
    expect(earned4).toBeGreaterThanOrEqual(51);
    expect(earned4).toBeLessThanOrEqual(53);
    expect(earned0 / 10).toBeLessThan(5); // base rate is far from game-breaking
    expect(earned4 / 10).toBeLessThan(6); // max rate stays modest even at max level
    // Two miners stack their income.
    const miner2 = buildMiner(sim);
    expect(miner2).not.toBeNull();
    const before2 = sim.credits;
    tick(sim, 5);
    expect(sim.credits - before2).toBeGreaterThanOrEqual(25); // 5.2 + 2 = 7.2/s for 5s = 36
    expect(sim.credits - before2).toBeLessThanOrEqual(38);
  });

  it('diverts ground enemies within 5 grid squares to attack the miner', () => {
    const sim = createSim();
    const miner = buildMiner(sim);
    expect(MINER_AGGRO_RANGE).toBe(5);
    const spawn = findCellAtRange(sim, miner, MINER_AGGRO_RANGE);
    expect(spawn).not.toBeNull();
    const enemy = sim.spawnEnemyAt('scout', spawn!.x, spawn!.y);
    expect(enemy).not.toBeNull();
    const baseDamageStart = sim.stats.baseDamageTaken;
    tick(sim, 14, () => miner.hp < miner.maxHp);
    // The scout walked to the miner and began striking it rather than the base.
    expect(miner.hp).toBeLessThan(miner.maxHp);
    expect(sim.stats.baseDamageTaken).toBe(baseDamageStart);
    expect(Math.hypot(enemy!.x - (miner.x + 0.5), enemy!.y - (miner.y + 0.5))).toBeLessThanOrEqual(2.0);
    // A single scout should not delete a miner in a few seconds — the player has time to respond.
    expect(miner.hp).toBeGreaterThan(0);
  });

  it('keeps out-of-range enemies on their base route until they enter the 5-square radius', () => {
    const sim = createSim();
    const miner = buildMiner(sim);
    const cell = findCellAtRange(sim, miner, MINER_AGGRO_RANGE + 1);
    expect(cell).not.toBeNull();
    const enemy = sim.spawnEnemyAt('scout', cell!.x, cell!.y);
    expect(enemy).not.toBeNull();
    const hp0 = miner.hp;
    sim.update(FIXED_DT);
    // At Chebyshev distance 6 the scout is not assigned a miner approach route and takes no action against it.
    const minerRoutes = (sim as unknown as { minerRoutes: Map<number, unknown> }).minerRoutes;
    expect(minerRoutes.has(enemy!.id)).toBe(false);
    expect(miner.hp).toBe(hp0);
    // It moved along its normal base route instead of standing still.
    expect(Math.hypot(enemy!.x - (cell!.x + 0.5), enemy!.y - (cell!.y + 0.5))).toBeGreaterThan(0.001);
    // At Chebyshev distance 5 the same unit is assigned to a miner straight away.
    sim.killEnemy(enemy!);
    const near = findCellAtRange(sim, miner, MINER_AGGRO_RANGE);
    expect(near).not.toBeNull();
    const nearEnemy = sim.spawnEnemyAt('scout', near!.x, near!.y);
    expect(nearEnemy).not.toBeNull();
    sim.update(FIXED_DT);
    expect(minerRoutes.has(nearEnemy!.id)).toBe(true);
  });

  it('lets aircraft within range strafe miners', () => {
    const sim = createSim({ aircraftEnabled: true });
    const miner = buildMiner(sim);
    let cell: Coord | null = null;
    for (let r = 1; r <= 3 && !cell; r++) {
      for (let dy = -r; dy <= r && !cell; dy++) {
        for (let dx = -r; dx <= r && !cell; dx++) {
          if (!sim.world.isExplored(miner.x + dx, miner.y + dy)) continue;
          cell = { x: miner.x + dx, y: miner.y + dy };
        }
      }
    }
    expect(cell).not.toBeNull();
    const bomber = sim.spawnEnemyAt('bomber', cell!.x, cell!.y);
    expect(bomber).not.toBeNull();
    expect(bomber!.air).toBe(true);
    const hp0 = miner.hp;
    tick(sim, 6, () => miner.hp < hp0);
    expect(miner.hp).toBeLessThan(hp0);
  });

  it('persists miners, upgrades and extracted totals through save/load', () => {
    const sim = createSim();
    const miner = buildMiner(sim);
    expect(sim.upgradeMiner(miner.id).ok).toBe(true);
    expect(sim.upgradeMiner(miner.id).ok).toBe(true);
    tick(sim, 5);
    const extracted = miner.extracted ?? 0;
    expect(extracted).toBeGreaterThan(10);
    const snapshot = JSON.parse(JSON.stringify(sim.serialize()));
    const restored = Simulation.fromSerialized(snapshot);
    const rm = restored.structures.get(miner.id) as MinerStructure;
    expect(rm.kind).toBe('miner');
    expect(rm.level).toBe(2);
    expect(rm.depositId).toBe(miner.depositId);
    expect(rm.extracted).toBe(extracted);
    expect(rm.maxHp).toBe(miner.maxHp);
    expect(rm.totalCost).toBe(miner.totalCost);
    // Still extracts after loading and can be upgraded further.
    const before = restored.credits;
    tick(restored, 5);
    expect(restored.credits - before).toBeGreaterThanOrEqual(17);
    expect(restored.credits - before).toBeLessThanOrEqual(19);
    expect(restored.upgradeMiner(rm.id).ok).toBe(true);
    expect(rm.level).toBe(3);
  });
});
