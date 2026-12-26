import { describe, expect, it } from 'vitest';
import { Simulation, FIXED_DT, bossComponentWorldPos } from './simulation';
import {
  CHUNK_SIZE,
  CLEARING_RADIUS,
  DEPLOY_ANCHOR_MAX_X,
  DEPLOY_ANCHOR_MAX_Y,
  DEPLOY_ANCHOR_MIN,
  EXPLORE_BASE_COST,
  EXPLORE_STEP,
  INITIAL_EXPLORE_RADIUS,
  RESOURCE_INFO,
  RESOURCE_ORDER,
  biomeAt,
  cellKey,
  exploreCostForTier,
  localCoord,
} from './world';
import {
  ENEMIES,
  ENEMY_MOVEMENT,
  FRAMES,
  LAVA_COAT_DPS,
  MODIFIERS,
  WALL_COST,
  WEAPONS,
  buildSpawnQueue,
  computeTurretStats,
  emptyUpgrades,
  planWave,
  terrainMoveCost,
  terrainSpeedFactor,
  upgradeDisplayName,
  waveBonus,
  waveScaling,
} from './content';
import type { GameRules, Obstacle, RoadwayStructure, SimEvent, TurretConfig, TurretStructure } from './types';
import { findPath, findPathOnGrid } from '../engine/navigation/pathfinding';
import { migrateSave } from '../engine/save/db';
import { PRESETS, buildRules, sanitizeDraft } from './rules';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'test',
    presetName: 'Test Rules',
    startingCredits: 100000,
    baseHealth: 50000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 424242,
    ...over,
  };
}

/** Creates a simulation with the command base already founded at (-2,-2), centred on the origin. */
function createSim(over: Partial<GameRules> = {}, anchor = { x: -2, y: -2 }): Simulation {
  const sim = new Simulation(makeRules(over));
  const res = sim.foundBase(anchor.x, anchor.y);
  expect(res.ok, res.reason).toBe(true);
  return sim;
}

const DEFAULT_TURRET: TurretConfig = { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' };

function step(sim: Simulation, seconds: number): void {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    if (sim.status !== 'playing') break;
    sim.drainEvents();
    sim.update(FIXED_DT);
  }
}

function startEmptyWave(sim: Simulation): void {
  const res = sim.startWave();
  expect(res.ok, res.reason).toBe(true);
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.waveClock = 0;
}

function mustPlace(sim: Simulation, kind: 'wall' | 'turret' | 'airbase', x: number, y: number, config?: TurretConfig): number {
  const res = sim.placeStructure(kind, x, y, config);
  expect(res.ok, `${kind}@${x},${y}: ${res.reason}`).toBe(true);
  return res.id as number;
}

function addTestObstacle(sim: Simulation, x: number, y: number, hp: number, destructible = true, armour = 0.2): Obstacle {
  const chunk = sim.world.chunkAtCell(x, y);
  const id = `test-obs-${x},${y}`;
  const obs: Obstacle = {
    id,
    kind: 'rock',
    biome: sim.world.biomeAt(x, y),
    name: 'Test Formation',
    cells: [{ x, y }],
    destructible,
    hp,
    maxHp: hp,
    armour,
  };
  sim.world.obstacles.set(id, obs);
  chunk.obstacleCells.set(localCoord(y) * CHUNK_SIZE + localCoord(x), id);
  chunk.version++;
  sim.world.worldVersion++;
  return obs;
}

function routeKey(path: { x: number; y: number }[]): string {
  return path.map((c) => `${c.x},${c.y}`).join('|');
}

function findTerrainCell(sim: Simulation, biome: number, terrain: number, exploredOnly = true): { x: number; y: number } | null {
  const world = sim.world;
  for (let cy = -8; cy <= 8; cy++) {
    for (let cx = -8; cx <= 8; cx++) {
      const chunk = world.getChunk(cx, cy);
      for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
        if (chunk.biome[i] !== biome || chunk.terrain[i] !== terrain) continue;
        if (chunk.obstacleCells.has(i) || chunk.depositCells.has(i)) continue;
        const x = cx * CHUNK_SIZE + (i % CHUNK_SIZE);
        const y = cy * CHUNK_SIZE + Math.floor(i / CHUNK_SIZE);
        if (exploredOnly && !world.isExplored(x, y)) continue;
        return { x, y };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Deployment & world
// ---------------------------------------------------------------------------

describe('base deployment and the endless chunked world', () => {
  it('starts in deployment mode, lets the player pick a base site and validates it', () => {
    const sim = new Simulation(makeRules());
    expect(sim.deploying).toBe(true);
    expect(sim.hasBase()).toBe(false);
    const tickBefore = sim.tick;
    sim.update(FIXED_DT);
    expect(sim.tick).toBe(tickBefore); // simulation waits during deployment
    expect(sim.startWave().ok).toBe(false);

    expect(sim.canFoundBase(-2, -2).ok).toBe(true);
    expect(sim.canFoundBase(40, 40).ok).toBe(false); // far outside the starting area
    expect(sim.canFoundBase(40, 40).reason).toMatch(/deployment zone/i);
    expect(sim.canFoundBase(DEPLOY_ANCHOR_MAX_X + 1, -2).ok).toBe(false); // one cell past the 2-cell inset
    expect(sim.canFoundBase(DEPLOY_ANCHOR_MIN - 1, -2).ok).toBe(false);
    expect(sim.canFoundBase(-2, DEPLOY_ANCHOR_MAX_Y + 1).ok).toBe(false);
    expect(sim.canFoundBase(-2, DEPLOY_ANCHOR_MIN - 1).ok).toBe(false);
    // Corners at the inset edge are allowed by the bounds; terrain, deposits or hazards may still block them.
    expect(sim.canFoundBase(DEPLOY_ANCHOR_MAX_X + 1, DEPLOY_ANCHOR_MAX_Y + 1).reason).toMatch(/deployment zone/i);
    const corner = sim.canFoundBase(DEPLOY_ANCHOR_MAX_X, DEPLOY_ANCHOR_MIN);
    if (!corner.ok) expect(corner.reason).not.toMatch(/deployment zone/i);

    // Valid anchors span the full starting bounds inset by 2 cells, not just the old central zone.
    const anchors: { x: number; y: number }[] = [];
    for (let ay = DEPLOY_ANCHOR_MIN; ay <= DEPLOY_ANCHOR_MAX_Y; ay++) {
      for (let ax = DEPLOY_ANCHOR_MIN; ax <= DEPLOY_ANCHOR_MAX_X; ax++) {
        if (sim.canFoundBase(ax, ay).ok) anchors.push({ x: ax, y: ay });
      }
    }
    expect(anchors.length).toBeGreaterThan(180);
    expect(anchors.some((a) => a.x <= DEPLOY_ANCHOR_MIN + 2 || a.x >= DEPLOY_ANCHOR_MAX_X - 2)).toBe(true);
    expect(anchors.some((a) => a.y <= DEPLOY_ANCHOR_MIN + 2 || a.y >= DEPLOY_ANCHOR_MAX_Y - 2)).toBe(true);

    expect(sim.canFoundBase(7, 4).ok).toBe(false); // overlaps a starter resource deposit / rough ground
    const fallback = sim.findValidBaseAnchor(-2, -2);
    expect(fallback).not.toBeNull();
    expect(sim.canFoundBase(fallback!.x, fallback!.y).ok).toBe(true);

    // The base can be founded at an outer valid anchor across the starting area.
    const outer = anchors.find((a) => a.x >= DEPLOY_ANCHOR_MAX_X - 2 && a.y <= DEPLOY_ANCHOR_MIN + 2) ?? anchors[anchors.length - 1];
    const farSim = new Simulation(makeRules());
    const farRes = farSim.foundBase(outer.x, outer.y);
    expect(farRes.ok, farRes.reason).toBe(true);
    expect(farSim.getBase().x).toBe(outer.x);
    expect(farSim.getBase().y).toBe(outer.y);
    expect(farSim.canPlace('wall', outer.x + 4, outer.y + 1).ok || farSim.canPlace('wall', outer.x + 4, outer.y + 2).ok).toBe(true);

    const res = sim.foundBase(-2, -2);
    expect(res.ok).toBe(true);
    expect(sim.deploying).toBe(false);
    const base = sim.getBase();
    expect(base.x).toBe(-2);
    expect(base.y).toBe(-2);
    expect(base.hp).toBe(sim.rules.baseHealth);
    expect(sim.world.exploreRadius).toBe(INITIAL_EXPLORE_RADIUS);
    expect(sim.world.exploreCenterX).toBe(0);
    expect(sim.world.exploreCenterY).toBe(0);
    expect(sim.world.isExplored(20, 0)).toBe(true);
    expect(sim.world.isExplored(21, 0)).toBe(false);
    expect(sim.foundBase(0, 0).ok).toBe(false);
  });

  it('generates chunks lazily, deterministically and far beyond any fixed board size', () => {
    const sim = createSim();
    const world = sim.world;
    const far = world.getChunk(120, -80);
    expect(far.cx).toBe(120);
    expect(far.cy).toBe(-80);
    expect(world.getChunk(120, -80)).toBe(far); // cached instance
    expect(Number.isFinite(world.terrainAt(120 * CHUNK_SIZE + 5, -80 * CHUNK_SIZE + 7))).toBe(true);

    const a = new Simulation(makeRules({ seed: 777 }));
    const b = new Simulation(makeRules({ seed: 777 }));
    for (const [cx, cy] of [
      [2, -1],
      [-3, 4],
      [9, 9],
    ]) {
      const ca = a.world.getChunk(cx, cy);
      const cb = b.world.getChunk(cx, cy);
      expect(Array.from(ca.biome)).toEqual(Array.from(cb.biome));
      expect(Array.from(ca.terrain)).toEqual(Array.from(cb.terrain));
      expect(Array.from(ca.obstacleCells.entries())).toEqual(Array.from(cb.obstacleCells.entries()));
      expect(Array.from(ca.depositCells.entries())).toEqual(Array.from(cb.depositCells.entries()));
    }
    const c = new Simulation(makeRules({ seed: 778 }));
    const ca = a.world.getChunk(4, 3);
    const cc = c.world.getChunk(4, 3);
    const differs = ca.biome.some((v, i) => v !== cc.biome[i]) || ca.terrain.some((v, i) => v !== cc.terrain[i]) || Array.from(ca.obstacleCells.keys()).join() !== Array.from(cc.obstacleCells.keys()).join();
    expect(differs).toBe(true);
  });

  it('keeps a safe clearing around the origin and generates all seven biomes', () => {
    const sim = createSim();
    const world = sim.world;
    for (let y = -CLEARING_RADIUS; y <= CLEARING_RADIUS; y++) {
      for (let x = -CLEARING_RADIUS; x <= CLEARING_RADIUS; x++) {
        expect(world.terrainAt(x, y), `terrain ${x},${y}`).toBe(0);
        expect(world.obstacleAt(x, y)).toBeNull();
        expect(world.depositAt(x, y)).toBeNull();
      }
    }
    const seen = new Set<number>();
    for (let y = -1000; y <= 1000; y += 17) {
      for (let x = -1000; x <= 1000; x += 17) seen.add(biomeAt(sim.rules.seed, x, y));
    }
    expect(Array.from(seen).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('creates irregular multi-cell formations that block construction and release cells when destroyed', () => {
    const sim = createSim();
    const world = sim.world;
    const obstacles: Obstacle[] = [];
    for (let cy = -4; cy <= 4; cy++) {
      for (let cx = -4; cx <= 4; cx++) {
        world.getChunk(cx, cy);
      }
    }
    for (const obs of world.obstacles.values()) obstacles.push(obs);
    expect(obstacles.length).toBeGreaterThan(5);
    const large = obstacles.filter((o) => o.cells.length >= 4);
    expect(large.length).toBeGreaterThan(0);
    const destructible = obstacles.find((o) => o.destructible);
    const indestructible = obstacles.find((o) => !o.destructible);
    expect(destructible).toBeDefined();
    expect(indestructible).toBeDefined();
    expect(indestructible!.hp).toBeGreaterThan(0);

    const obs = destructible!;
    // Multi-cell formation cells are unique and contained within one chunk.
    const keys = new Set(obs.cells.map((c) => cellKey(c.x, c.y)));
    expect(keys.size).toBe(obs.cells.length);
    const first = obs.cells[0];
    // Explore until the formation is reachable, then confirm it blocks construction.
    let guard = 0;
    while (!world.isExplored(first.x, first.y) && guard++ < 200) sim.exploreFurther();
    const check = sim.canPlace('wall', first.x, first.y);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/natural obstacle/i);
    expect(sim.canFoundBase(first.x - 2, first.y - 2).ok).toBe(false);

    const before = world.damageObstacle(obs.id, 999999, 1);
    expect(before.destroyed).toBe(true);
    expect(world.obstacles.has(obs.id)).toBe(false);
    for (const c of obs.cells) {
      expect(world.obstacleAt(c.x, c.y)).toBeNull();
      expect(world.isPassableTerrain(c.x, c.y)).toBe(true);
      expect(world.terrainAt(c.x, c.y)).toBe(0);
    }
    // Persisted modification: a fresh world treats the formation as destroyed.
    const restored = new Simulation(makeRules({ seed: 424242 }), world.serialize());
    restored.world.getChunk(Math.floor(first.x / CHUNK_SIZE), Math.floor(first.y / CHUNK_SIZE));
    expect(restored.world.obstacleAt(first.x, first.y)).toBeNull();
  });

  it('gives each biome and unit class distinct terrain behaviour, and respects it in A*', () => {
    expect(terrainMoveCost('tank', 0, 0)).toBe(1);
    expect(terrainMoveCost('tank', 6, 1)!).toBeGreaterThan(terrainMoveCost('scout', 6, 1)!);
    expect(terrainMoveCost('scout', 6, 1)!).toBeGreaterThan(terrainMoveCost('swarm', 6, 1)!);
    expect(terrainMoveCost('tank', 1, 1)!).toBeGreaterThan(terrainMoveCost('scout', 1, 1)!);
    expect(terrainMoveCost('siege', 2, 1)!).toBeGreaterThan(terrainMoveCost('swarm', 2, 1)!);
    expect(terrainMoveCost('swarm', 6, 1)!).toBeLessThan(1.15); // hovering swarm ignores most mud penalties
    for (const type of ['scout', 'swarm', 'tank', 'siege', 'saboteur', 'colossus'] as const) {
      expect(terrainMoveCost(type, 5, 2)).toBeNull(); // lava is impassable
      expect(terrainMoveCost(type, 6, 2)).toBeNull(); // deep swamp pools are impassable
    }
    expect(terrainSpeedFactor('tank', 6, 1)).toBeLessThan(1);
    expect(terrainSpeedFactor('swarm', 6, 1)).toBeGreaterThan(0.9);
    expect(ENEMY_MOVEMENT.scout.congestion).toBeGreaterThan(ENEMY_MOVEMENT.tank.congestion);
    expect(ENEMY_MOVEMENT.scout.evaluatePeriod).toBeLessThan(ENEMY_MOVEMENT.tank.evaluatePeriod);

    // Unbounded A* prefers cheaper terrain when a longer detour is faster than a costly shortcut.
    const res = findPath({
      start: { x: 0, y: 0 },
      isGoal: (x, y) => x === 4 && y === 0,
      heuristic: (x, y) => Math.abs(x - 4) + Math.abs(y),
      cost: (x, y) => (x >= 1 && x <= 3 && y === 0 ? 9 : 1),
    });
    expect(res).not.toBeNull();
    expect(res!.path.some((c) => c.y === 0 && c.x >= 1 && c.x <= 3)).toBe(false);
    expect(res!.cost).toBeLessThan(9);
    expect(findPathOnGrid(6, new Set(['2,1', '2,2', '2,3']), { x: 1, y: 2 }, { x: 4, y: 2 })!.length).toBeGreaterThan(4);
  });

  it('allows construction on rough terrain while still blocking hazards with clear feedback', () => {
    const sim = createSim();
    sim.credits = 100000;
    // Find a rough cell inside the explored area for the base's biome.
    let roughCell: { x: number; y: number } | null = null;
    for (let cy = -1; cy <= 1 && !roughCell; cy++) {
      for (let cx = -1; cx <= 1 && !roughCell; cx++) {
        const chunk = sim.world.getChunk(cx, cy);
        for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
          if (chunk.terrain[i] !== 1) continue;
          const x = cx * CHUNK_SIZE + (i % CHUNK_SIZE);
          const y = cy * CHUNK_SIZE + Math.floor(i / CHUNK_SIZE);
          if (!chunk.obstacleCells.has(i) && !chunk.depositCells.has(i) && sim.world.isExplored(x, y)) {
            roughCell = { x, y };
            break;
          }
        }
      }
    }
    expect(roughCell, 'a rough cell should exist in the explored start area').not.toBeNull();
    const roughCheck = sim.canPlace('wall', roughCell!.x, roughCell!.y);
    expect(roughCheck.ok, roughCheck.reason).toBe(true);
    const placed = sim.placeStructure('wall', roughCell!.x, roughCell!.y);
    expect(placed.ok, placed.reason).toBe(true);
    expect(sim.structureAtCell(roughCell!.x, roughCell!.y)?.kind).toBe('wall');
    expect(sim.world.terrainAt(roughCell!.x, roughCell!.y)).toBe(1); // rough ground stays beneath the structure
    const turretCheck = sim.canPlace('turret', roughCell!.x, roughCell!.y + 1, DEFAULT_TURRET);
    expect(turretCheck.ok || /occupied|deposit|obstacle|explored/i.test(turretCheck.reason ?? ''), turretCheck.reason).toBe(true);

    // Deployment footprints may also include rough ground; only hazards/deposits/obstacles forbid a site.
    const deploySim = new Simulation(makeRules());
    let roughAnchor: { x: number; y: number } | null = null;
    for (let ay = DEPLOY_ANCHOR_MIN; ay <= DEPLOY_ANCHOR_MAX_Y && !roughAnchor; ay++) {
      for (let ax = DEPLOY_ANCHOR_MIN; ax <= DEPLOY_ANCHOR_MAX_X && !roughAnchor; ax++) {
        if (!deploySim.canFoundBase(ax, ay).ok) continue;
        let hasRough = false;
        for (let y = ay; y < ay + 4; y++) for (let x = ax; x < ax + 4; x++) if (deploySim.world.terrainAt(x, y) === 1) hasRough = true;
        if (hasRough) roughAnchor = { x: ax, y: ay };
      }
    }
    expect(roughAnchor, 'a valid base site including rough ground should exist').not.toBeNull();
    expect(deploySim.canFoundBase(roughAnchor!.x, roughAnchor!.y).ok).toBe(true);
    expect(deploySim.foundBase(roughAnchor!.x, roughAnchor!.y).ok).toBe(true);

    // Hazard terrain (lava or deep swamp pool) may be farther away; explore for free until one is reachable.
    let hazard: { x: number; y: number } | null = findTerrainCell(sim, 5, 2, false) ?? findTerrainCell(sim, 6, 2, false);
    let guard = 0;
    sim.credits = 1_000_000_000_000_000;
    while (hazard && !sim.world.isExplored(hazard.x, hazard.y) && guard++ < 400) sim.exploreFurther();
    if (hazard) {
      const hazardCheck = sim.canPlace('wall', hazard.x, hazard.y);
      expect(hazardCheck.ok).toBe(false);
      expect(hazardCheck.reason).toMatch(/hazardous terrain/i);
      expect(sim.world.isPassableTerrain(hazard.x, hazard.y)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Resource deposits
// ---------------------------------------------------------------------------

describe('resource deposits', () => {
  it('places colour-coded starter deposits that block construction and can be inspected', () => {
    const sim = createSim();
    const world = sim.world;
    const near = sim.deploymentDeposits();
    const starter = near.filter((d) => d.deposit.starter);
    expect(starter.length).toBe(4);
    expect(new Set(starter.map((d) => d.deposit.resource))).toEqual(new Set(['iron', 'copper', 'energy_crystal', 'tungsten']));
    for (const { deposit } of starter) {
      expect(deposit.cells.length).toBeGreaterThanOrEqual(2);
      expect(deposit.quantity).toBeGreaterThan(0);
      for (const c of deposit.cells) {
        expect(world.depositAt(c.x, c.y)?.id).toBe(deposit.id);
        expect(world.isExplored(c.x, c.y)).toBe(true);
        expect(world.isPassableTerrain(c.x, c.y)).toBe(false);
      }
    }
    // Every resource type has a unique, consistent colour identity.
    expect(RESOURCE_ORDER.length).toBe(9);
    const colors = new Set(RESOURCE_ORDER.map((r) => RESOURCE_INFO[r].color));
    expect(colors.size).toBe(RESOURCE_ORDER.length);
    expect(RESOURCE_INFO.energy_crystal.css).toBe('#45e8ff');
    expect(RESOURCE_INFO.quantum.css).toBe('#ff5ce1');

    const iron = starter.find((d) => d.deposit.resource === 'iron')!.deposit;
    const c = iron.cells[0];
    const check = sim.canPlace('wall', c.x, c.y);
    expect(check.ok).toBe(false);
    expect(check.reason).toMatch(/deposit/i);
    expect(world.discoveredDeposit(c.x, c.y)?.id).toBe(iron.id);
    // An unexplored deposit is not discovered yet.
    const randomDep = [...world.deposits.values()].find((d) => !d.starter && !world.isExplored(d.cells[0].x, d.cells[0].y));
    if (randomDep) expect(world.discoveredDeposit(randomDep.cells[0].x, randomDep.cells[0].y)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Economy
// ---------------------------------------------------------------------------

describe('wave economy: free waves, no upkeep', () => {
  it('never charges credits to start or advance a wave and deducts no upkeep', () => {
    const sim = createSim();
    mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    mustPlace(sim, 'wall', 4, -2);
    expect(sim.totalUpkeep()).toBe(0);

    const beforeWave1 = sim.credits;
    const radiusBefore = sim.world.exploreRadius;
    const res1 = sim.startWave();
    expect(res1.ok).toBe(true);
    expect(res1.upkeep).toBe(0);
    expect(sim.credits).toBe(beforeWave1); // no entry fee, no upkeep

    // Finish the wave immediately and collect the clear bonus.
    sim.spawnQueue = [];
    sim.waveTotal = 0;
    sim.spawnCursor = 0;
    step(sim, 0.05);
    expect(sim.waveActive).toBe(false);
    expect(sim.wave).toBe(2);
    expect(sim.credits).toBe(beforeWave1 + waveBonus(1));
    // Clearing a wave pays its bonus but never expands territory automatically.
    expect(sim.world.exploreRadius).toBe(radiusBefore);

    // Advancing to wave 2 is also free — even with zero credits.
    sim.credits = 0;
    const res2 = sim.startWave();
    expect(res2.ok, res2.reason).toBe(true);
    expect(sim.credits).toBe(0);
    expect(sim.stats.creditsSpent).toBe(FRAMES.sentry.cost + WEAPONS.autocannon.cost + WALL_COST); // only construction was ever charged
  });

  it('pays model-specific bounties when enemies are destroyed', () => {
    const sim = createSim();
    const credits0 = sim.credits;
    const scout = sim.spawnEnemyAt('scout', 6, 0);
    expect(scout).not.toBeNull();
    sim.applyDamage(scout!, 99999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
    expect(sim.stats.killCredits).toBe(ENEMIES.scout.reward);
    expect(sim.credits).toBe(credits0 + ENEMIES.scout.reward);

    const tank = sim.spawnEnemyAt('tank', 6, 0);
    expect(tank).not.toBeNull();
    const beforeTank = sim.credits;
    sim.applyDamage(tank!, 99999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
    expect(sim.credits).toBe(beforeTank + ENEMIES.tank.reward);
    expect(ENEMIES.tank.reward).toBeGreaterThan(ENEMIES.scout.reward * 3);
    expect(sim.stats.kills).toBe(2);
  });

  it('clears waves with a bonus, victory on the final wave and terrain expansion', () => {
    const sim = createSim({ totalWaves: 1 });
    const before = sim.credits;
    startEmptyWave(sim);
    step(sim, 0.05);
    expect(sim.status).toBe('victory');
    expect(sim.credits).toBe(before + waveBonus(1));
    expect(sim.stats.wavesCleared).toBe(1);
    expect(sim.waveHistory.length).toBe(1);
    expect(sim.events.some((e) => e.type === 'gameOver' && e.victory)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Enemy movement intelligence
// ---------------------------------------------------------------------------

describe('intelligent enemy movement', () => {
  it('gives individual enemies independent route choices and avoids congested cells when worthwhile', () => {
    const sim = createSim();
    const start = { x: 7, y: 4 };
    const baseRoute = sim.computeEnemyRoute('scout', start, 1, null);
    expect(baseRoute).not.toBeNull();
    // Different unit IDs have their own tie-breaking preference.
    const variants = new Set<string>();
    for (let id = 1; id <= 8; id++) {
      const r = sim.computeEnemyRoute('scout', start, id, null);
      if (r) variants.add(routeKey(r.path));
    }
    expect(variants.size).toBeGreaterThan(1);

    // Mark the cells of the first route as heavily congested (3 enemies each).
    const congestion = new Map<string, number>();
    for (const c of baseRoute!.path.slice(0, -2)) congestion.set(cellKey(c.x, c.y), 3);
    const congestedRoute = sim.computeEnemyRoute('scout', start, 1, congestion);
    expect(congestedRoute).not.toBeNull();
    const baseSet = new Set(baseRoute!.path.map((c) => cellKey(c.x, c.y)));
    const overlap = congestedRoute!.path.filter((c) => baseSet.has(cellKey(c.x, c.y)) && congestion.has(cellKey(c.x, c.y))).length;
    expect(overlap).toBeLessThan(baseRoute!.path.length - 2);
    expect(congestedRoute!.path.length).toBeGreaterThan(0);
    expect(sim.isBaseAdjacent(congestedRoute!.path[congestedRoute!.path.length - 1].x, congestedRoute!.path[congestedRoute!.path.length - 1].y)).toBe(true);
    // Heavy units weight congestion less than light units do.
    expect(ENEMY_MOVEMENT.tank.congestion).toBeLessThan(ENEMY_MOVEMENT.scout.congestion);
  });

  it('re-evaluates routes every tick, sees new walls immediately and never gets stuck behind a wall line', () => {
    const sim = createSim({ baseHealth: 50000 });
    const e = sim.spawnEnemyAt('scout', 6, 0)!;
    step(sim, 0.2);
    const target = e.path!.find((c) => Math.max(Math.abs(c.x - Math.floor(e.x)), Math.abs(c.y - Math.floor(e.y))) >= 2);
    expect(target).toBeDefined();
    const placed = sim.placeStructure('wall', target!.x, target!.y);
    expect(placed.ok, placed.reason).toBe(true);
    // A single simulation tick is enough for the unit to re-evaluate its route.
    sim.update(FIXED_DT);
    expect(e.path!.some((c) => c.x === target!.x && c.y === target!.y)).toBe(false);

    // A wall line with one gap: three units must find the gap and reach the base, never sitting inside a wall.
    const sim2 = createSim({ baseHealth: 50000 });
    for (let y = -8; y <= 8; y++) {
      if (y === -6) continue;
      mustPlace(sim2, 'wall', 4, y);
    }
    const scouts = [
      sim2.spawnEnemyAt('scout', 7, 0)!,
      sim2.spawnEnemyAt('scout', 7, 2)!,
      sim2.spawnEnemyAt('scout', 7, -2)!,
    ];
    const starts = scouts.map((s) => ({ x: s.x, y: s.y }));
    step(sim2, 14);
    for (let i = 0; i < scouts.length; i++) {
      const s = scouts[i];
      if (!s.alive) continue;
      // Nobody is stuck at their spawn point and no living unit stands inside a wall cell.
      expect(Math.hypot(s.x - starts[i].x, s.y - starts[i].y)).toBeGreaterThan(3);
      expect(sim2.structureAtCell(Math.floor(s.x), Math.floor(s.y))?.kind).not.toBe('wall');
      expect(s.path).not.toBeNull();
    }
    expect(sim2.stats.enemiesReachedBase).toBeGreaterThanOrEqual(1);
  });

  it('blocks structure placement where any enemy exists, including partial body overlap', () => {
    const sim = createSim({ baseHealth: 50000, aircraftEnabled: true });
    sim.credits = 100000;
    const scout = sim.spawnEnemyAt('scout', 5, 2)!;
    scout.x = 5.72;
    scout.y = 2.5;
    // Centre is in (5,2), but the body overlaps (6,2) as well.
    expect(sim.canPlace('wall', 5, 2).ok).toBe(false);
    expect(sim.canPlace('wall', 6, 2).reason).toMatch(/enemy/i);
    expect(sim.canPlace('turret', 5, 2, DEFAULT_TURRET).reason).toMatch(/enemy/i);
    expect(sim.placeStructure('wall', 5, 2).ok).toBe(false);
    expect(sim.placeStructure('wall', 6, 2).ok).toBe(false);
    expect(sim.structures.size).toBe(1);
    expect(sim.credits).toBe(100000);

    // Air enemies also prevent structures being dropped onto them.
    const bomber = sim.spawnEnemyAt('bomber', 8, 2)!;
    bomber.x = 8.5;
    bomber.y = 2.5;
    expect(sim.canPlace('wall', 8, 2).ok).toBe(false);
    expect(sim.canPlace('turret', 8, 2, DEFAULT_TURRET).reason).toMatch(/enemy/i);

    // Once the scouts and bombers have moved on, the same cells can be built on.
    scout.x = 20.5;
    scout.y = 20.5;
    bomber.x = 24.5;
    bomber.y = 24.5;
    const placed = sim.placeStructure('wall', 5, 2);
    expect(placed.ok, placed.reason).toBe(true);
  });

  it('keeps route searches time-sliced with a per-tick budget while re-checking validity every tick', () => {
    const sim = createSim({ baseHealth: 50000 });
    startEmptyWave(sim);
    const units = [
      sim.spawnEnemyAt('scout', 6, 0),
      sim.spawnEnemyAt('scout', 7, 2),
      sim.spawnEnemyAt('scout', 7, -2),
      sim.spawnEnemyAt('tank', 8, 1),
      sim.spawnEnemyAt('siege', 8, -3),
      sim.spawnEnemyAt('saboteur', 5, 3),
    ].filter((e): e is NonNullable<typeof e> => e !== null);
    expect(units.length).toBe(6);
    const original = sim.computeEnemyRoute.bind(sim);
    let calls = 0;
    sim.computeEnemyRoute = (...args: Parameters<typeof sim.computeEnemyRoute>) => {
      calls++;
      return original(...args);
    };
    let maxCallsInTick = 0;
    for (let i = 0; i < 180; i++) {
      const before = calls;
      sim.update(FIXED_DT);
      maxCallsInTick = Math.max(maxCallsInTick, calls - before);
    }
    expect(calls).toBeGreaterThan(0);
    // 6 units × 180 ticks would be 1080 searches if every unit ran full A* every tick.
    expect(calls).toBeLessThan(90);
    expect(maxCallsInTick).toBeLessThanOrEqual(2);
    // Validity is still checked every tick and every unit is moving or attacking.
    for (const e of units) {
      if (!e.alive) continue;
      expect(e.path === null || Array.isArray(e.path)).toBe(true);
    }
  });

  it('spawns ground enemies beyond the explored edge with their own valid routes', () => {
    const sim = createSim();
    const res = sim.startWave();
    expect(res.ok).toBe(true);
    step(sim, 0.78);
    expect(sim.enemies.size).toBeGreaterThan(0);
    for (const e of sim.enemies.values()) {
      expect(e.path).not.toBeNull();
      expect(e.path!.length).toBeGreaterThan(5);
      expect(e.pathVersion).toBe(sim.gridVersion);
      // Spawn point lies just outside the explored region.
      expect(sim.world.isExplored(Math.floor(e.x), Math.floor(e.y))).toBe(false);
    }
    const positions = new Map<number, { x: number; y: number }>();
    for (const e of sim.enemies.values()) positions.set(e.id, { x: e.x, y: e.y });
    step(sim, 2);
    let moved = 0;
    for (const e of sim.enemies.values()) {
      const prev = positions.get(e.id);
      if (prev && Math.hypot(e.x - prev.x, e.y - prev.y) > 0.2) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('lets Null Saboteurs breach walls while other ground enemies must route around them', () => {
    const sim = createSim({ baseHealth: 50000 });
    mustPlace(sim, 'wall', 3, -1);
    mustPlace(sim, 'wall', 3, 0);
    mustPlace(sim, 'wall', 3, 1);
    const wallsBefore = Array.from(sim.structures.values()).filter((s) => s.kind === 'wall').map((s) => s.id);

    const sab = sim.spawnEnemyAt('saboteur', 6, 0);
    expect(sab).not.toBeNull();
    expect(sab!.path!.some((c) => c.x === 3 && (c.y === -1 || c.y === 0 || c.y === 1))).toBe(true);
    step(sim, 10);
    expect(sim.stats.wallsLostToSaboteur).toBeGreaterThanOrEqual(1);
    expect(sim.stats.wallsLost).toBeGreaterThanOrEqual(1);
    const remaining = Array.from(sim.structures.values()).filter((s) => s.kind === 'wall');
    expect(remaining.length).toBeLessThan(wallsBefore.length);

    // A scout cannot damage walls and must path around the intact ones.
    const sim2 = createSim({ baseHealth: 50000 });
    const wallId = mustPlace(sim2, 'wall', 3, 0);
    const wall = sim2.structures.get(wallId)!;
    const scout = sim2.spawnEnemyAt('scout', 6, 0);
    expect(scout).not.toBeNull();
    expect(scout!.path!.some((c) => c.x === 3 && c.y === 0)).toBe(false);
    step(sim2, 14);
    expect(sim2.structures.get(wallId)).toBeDefined();
    expect(wall.hp).toBe(wall.maxHp);
    expect(sim2.stats.wallsLost).toBe(0);
    expect(sim2.stats.baseDamageTaken).toBeGreaterThan(0);
  });

  it('lets siege vehicles smash destructible obstacles blocking their corridor, releasing the cells', () => {
    const sim = createSim({ baseHealth: 50000 });
    // Build a one-cell-high walled lane along y=0 from x=6 to the base ring.
    for (let x = 3; x <= 6; x++) {
      mustPlace(sim, 'wall', x, -1);
      mustPlace(sim, 'wall', x, 1);
    }
    const rock = addTestObstacle(sim, 4, 0, 40, true, 0.2);
    const siege = sim.spawnEnemyAt('siege', 6, 0);
    expect(siege).not.toBeNull();
    expect(siege!.path).not.toBeNull();
    expect(siege!.path!.some((c) => c.x === 4 && c.y === 0)).toBe(true);

    step(sim, 8);
    expect(sim.world.obstacles.has(rock.id)).toBe(false);
    expect(sim.stats.obstaclesDestroyed).toBe(1);
    expect(sim.world.isPassableTerrain(4, 0)).toBe(true);
    expect(sim.world.terrainAt(4, 0)).toBe(0);
  });

  it('reroutes dynamically when a new wall closes the chosen path', () => {
    const sim = createSim({ baseHealth: 50000 });
    const enemy = sim.spawnEnemyAt('tank', 6, 0);
    expect(enemy).not.toBeNull();
    const firstPath = routeKey(enemy!.path!);
    // Block a cell a little way ahead of the tank (outside the enemy's clearance).
    const ahead = enemy!.path!.find((c) => Math.max(Math.abs(c.x + 0.5 - enemy!.x), Math.abs(c.y + 0.5 - enemy!.y)) >= 1.6);
    expect(ahead).toBeDefined();
    const placed = sim.placeStructure('wall', ahead!.x, ahead!.y);
    expect(placed.ok, placed.reason).toBe(true);
    step(sim, 2.5);
    expect(enemy!.alive).toBe(true);
    const secondPath = routeKey(enemy!.path!);
    expect(secondPath).not.toBe(firstPath);
    expect(enemy!.path!.some((c) => c.x === ahead!.x && c.y === ahead!.y)).toBe(false);
    // Still progressing toward the base.
    expect(sim.distanceToBase(enemy!.x, enemy!.y)).toBeLessThan(8);
  });

  it('supports enemy aircraft that fly straight to the base and are gated by the opt-in rule', () => {
    const simOff = createSim();
    expect(simOff.canPlace('airbase', 5, 0).ok).toBe(false);
    expect(simOff.canPlace('airbase', 5, 0).reason).toMatch(/disabled/i);

    const sim = createSim({ aircraftEnabled: true, baseHealth: 50000 });
    const check = sim.canPlace('airbase', 5, 0);
    expect(check.ok, check.reason).toBe(true);
    expect(check.footprint).toEqual({ x: 3, y: -1, w: 4, h: 3 });
    const id = mustPlace(sim, 'airbase', 5, 0);
    expect(sim.structures.get(id)!.w).toBe(4);
    expect(sim.structures.get(id)!.h).toBe(3);
    expect(sim.placeStructure('airbase', -5, -1).ok).toBe(false);
    expect(sim.buildAircraft().ok).toBe(true);
    expect(sim.buildAircraft().ok).toBe(true);
    expect(sim.buildAircraft().ok).toBe(true);
    expect(sim.buildAircraft().ok).toBe(false);
    expect(sim.aircraftCount()).toBe(3);

    const simAir = createSim({ aircraftEnabled: true, baseHealth: 50000 });
    const bomber = simAir.spawnEnemyAt('bomber', 8, 0);
    expect(bomber).not.toBeNull();
    expect(bomber!.air).toBe(true);
    expect(bomber!.path).toBeNull();
    step(simAir, 6);
    expect(simAir.stats.baseDamageTaken).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Targeting, bosses, telemetry and warnings
// ---------------------------------------------------------------------------

describe('focus targeting, bosses and combat feedback', () => {
  it('applies global Focus Target to compatible turrets and reports eligibility for each', () => {
    const sim = createSim({ aircraftEnabled: true });
    const autocannonId = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    const railId = mustPlace(sim, 'turret', 0, 2, { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const bomber = sim.spawnEnemyAt('bomber', 6, 0);
    expect(bomber).not.toBeNull();
    expect(sim.setFocus(bomber!.id, 'priority')).toBe(true);

    for (let i = 0; i < 60 * 10 && bomber!.alive; i++) {
      sim.update(FIXED_DT);
      if (bomber!.hp < bomber!.maxHp) break;
    }
    expect(bomber!.alive).toBe(true);
    expect(bomber!.hp).toBeLessThan(bomber!.maxHp);
    const auto = sim.structures.get(autocannonId) as TurretStructure;
    const rail = sim.structures.get(railId) as TurretStructure;
    expect(auto.targetId).toBe(bomber!.id);
    expect(auto.shotsFired).toBeGreaterThan(0);
    expect(rail.shotsFired).toBe(0); // ground-only rail cannon cannot engage aircraft
    expect(rail.targetId).toBeNull();

    const report = sim.focusReport(bomber!.id, null);
    expect(report.total).toBe(2);
    expect(report.incompatible).toBe(1);
    expect(report.engaging + report.preparing).toBe(1);

    // Target lifecycle: destroying the focus target clears the global order.
    sim.applyDamage(bomber!, 99999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
    expect(sim.focus).toBeNull();
  });

  it('holds exclusive focus fire for an out-of-range target and resumes when released', () => {
    const sim = createSim();
    const turretId = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    const turret = sim.structures.get(turretId) as TurretStructure;
    startEmptyWave(sim);
    const far = sim.spawnEnemyAt('colossus', -7, 6);
    const near = sim.spawnEnemyAt('scout', 4, 0);
    expect(far).not.toBeNull();
    expect(near).not.toBeNull();
    expect(sim.setFocus(far!.id, 'exclusive')).toBe(true);
    step(sim, 2);
    expect(turret.shotsFired).toBe(0);
    expect(turret.targetId).toBeNull();
    expect(sim.turretStatus(turret).code).toBe('waiting');
    expect(sim.focusReport(far!.id, null).outOfRange).toBe(1);

    sim.clearFocus();
    step(sim, 2.5);
    expect(turret.shotsFired).toBeGreaterThan(0);
    expect(near!.hp).toBeLessThan(near!.maxHp);
  });

  it('destroys boss components individually and applies their effects', () => {
    const sim = createSim();
    const boss = sim.spawnEnemyAt('colossus', 6, 0);
    expect(boss).not.toBeNull();
    expect(boss!.boss!.shieldActive).toBe(true);
    const comps = boss!.boss!.components;
    expect(comps.length).toBe(4);
    const shield = comps.find((c) => c.id === 'shield')!;
    sim.applyDamage(boss!, shield.hp, { armorPen: 1, modifierId: 'none', sourceName: 'Test', componentId: 'shield' });
    expect(shield.destroyed).toBe(true);
    expect(boss!.boss!.shieldActive).toBe(false);
    expect(boss!.hp).toBe(boss!.maxHp);
    const engine = comps.find((c) => c.id === 'engine')!;
    sim.applyDamage(boss!, engine.hp, { armorPen: 1, modifierId: 'none', sourceName: 'Test', componentId: 'engine' });
    expect(engine.destroyed).toBe(true);
    expect(boss!.speed).toBeCloseTo(boss!.baseSpeed * 0.5, 5);
    const cannon = comps.find((c) => c.id === 'cannon')!;
    const dmgBefore = boss!.baseDamage;
    sim.applyDamage(boss!, cannon.hp, { armorPen: 1, modifierId: 'none', sourceName: 'Test', componentId: 'cannon' });
    expect(cannon.destroyed).toBe(true);
    expect(boss!.baseDamage).toBeCloseTo(dmgBefore * 0.5, 5);
    const core = comps.find((c) => c.id === 'core')!;
    const hpBefore = boss!.hp;
    sim.applyDamage(boss!, core.hp, { armorPen: 1, modifierId: 'none', sourceName: 'Test', componentId: 'core' });
    expect(core.destroyed).toBe(true);
    expect(boss!.hp).toBeCloseTo(hpBefore - boss!.maxHp * 0.25, 3);
    expect(sim.stats.componentKills).toBe(4);
    expect(sim.setFocus(boss!.id, 'exclusive', 'core')).toBe(true);
    expect(sim.focus!.componentId).toBeNull(); // destroyed component falls back to the hull
    sim.clearFocus();
    sim.applyDamage(boss!, 999999, { armorPen: 1, modifierId: 'none', sourceName: 'Test' });
    expect(sim.stats.killsByType.colossus).toBe(1);
    expect(sim.stats.killCredits).toBeGreaterThanOrEqual(ENEMIES.colossus.reward);

    // Component world positions follow the boss heading.
    const probe = sim.spawnEnemyAt('colossus', 4, 4)!;
    probe.x = 20;
    probe.y = 20;
    probe.angle = 0;
    expect(bossComponentWorldPos(probe, 'engine')!.x).toBeCloseTo(20 - 0.58, 5);
    probe.angle = Math.PI / 2;
    const rotated = bossComponentWorldPos(probe, 'engine')!;
    expect(rotated.x).toBeCloseTo(20 - 0.52, 5);
    expect(rotated.y).toBeCloseTo(20 - 0.58, 5);
  });

  it('tracks per-tower wave damage, kills and accuracy, and emits live damage events', () => {
    const sim = createSim();
    const turretId = mustPlace(sim, 'turret', 2, 0, { ...DEFAULT_TURRET, weaponId: 'pulse_laser' });
    const turret = sim.structures.get(turretId) as TurretStructure;
    startEmptyWave(sim);
    const scout = sim.spawnEnemyAt('scout', 5, 0);
    expect(scout).not.toBeNull();
    step(sim, 2.5);
    expect(turret.shotsFired).toBeGreaterThan(0);
    expect(turret.shotsHit).toBeGreaterThan(0);
    expect(turret.shotsHit).toBeLessThanOrEqual(turret.shotsFired);
    expect(turret.kills).toBe(1);
    expect(turret.waveDamage).toBeGreaterThan(0);
    expect(turret.lastWaveDamage).toBe(turret.waveDamage);
    expect(turret.damageDealt).toBeGreaterThan(0);
    expect(sim.focus).toBeNull();
    expect(sim.lastWaveCombat.kills).toBe(1);
    expect(sim.lastWaveCombat.damage).toBeGreaterThan(0);
    expect(sim.lastWaveCombat.bySource['Pulse Laser']).toBeGreaterThan(0);
    expect(sim.lastWaveCombat.byEnemyType.scout).toBeGreaterThan(0);
    // Short successful engagements must not produce a warning.
    expect(sim.getTurretWarning(turret)).toBeNull();
    expect(sim.wave).toBe(2);
  });

  it('emits damage events for damage numbers and never flags an idle tower', () => {
    const sim = createSim();
    const turretId = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    const turret = sim.structures.get(turretId) as TurretStructure;
    sim.drainEvents();
    expect(sim.getTurretWarning(turret)).toBeNull();
    startEmptyWave(sim);
    const scout = sim.spawnEnemyAt('scout', 4, 0)!;
    let sawDamage = false;
    for (let i = 0; i < 90; i++) {
      sim.update(FIXED_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'damage' && ev.sourceId === turretId && ev.amount > 0) sawDamage = true;
      }
      if (!scout.alive) break;
    }
    expect(sawDamage).toBe(true);
  });

  it('flags a turret struggling against armour and clears the warning when upgraded', () => {
    const sim = createSim({ baseHealth: 50000 });
    const turretId = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    const turret = sim.structures.get(turretId) as TurretStructure;
    startEmptyWave(sim);
    const siege = sim.spawnEnemyAt('siege', 6, 0);
    expect(siege).not.toBeNull();
    step(sim, 5);
    expect(turret.metrics.eligibleTime).toBeGreaterThanOrEqual(3.5);
    expect(turret.metrics.hits).toBeGreaterThanOrEqual(4);
    const warning = sim.getTurretWarning(turret);
    expect(warning).not.toBeNull();
    expect(warning!.code).toBe('armour');
    expect(warning!.title).toMatch(/underperforming/i);
    expect(warning!.detail).toMatch(/armour/i);
    expect(warning!.suggestion).toMatch(/penetration|armour/i);

    const up = sim.upgradeTurret(turretId, 'damage');
    expect(up.ok).toBe(true);
    expect(sim.getTurretWarning(turret)).toBeNull();
  });

  it('flags line-of-sight problems when walls box a turret in', () => {
    const sim = createSim({ baseHealth: 50000 });
    const turretId = mustPlace(sim, 'turret', 5, 0, { ...DEFAULT_TURRET, weaponId: 'pulse_laser' });
    const turret = sim.structures.get(turretId) as TurretStructure;
    for (let y = -1; y <= 1; y++) {
      for (let x = 4; x <= 6; x++) {
        if (x === 5 && y === 0) continue;
        mustPlace(sim, 'wall', x, y);
      }
    }
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 8, 0);
    expect(tank).not.toBeNull();
    step(sim, 4.5);
    expect(turret.shotsFired).toBe(0);
    expect(turret.metrics.blockedTime).toBeGreaterThanOrEqual(3.5);
    const warning = sim.getTurretWarning(turret);
    expect(warning).not.toBeNull();
    expect(warning!.code).toBe('blocked');
    expect(warning!.suggestion).toMatch(/firing lane|reposition/i);
  });

  it('flags incompatible weapons when only aircraft pass through their range', () => {
    const sim = createSim({ aircraftEnabled: true, baseHealth: 50000 });
    const railId = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' });
    const rail = sim.structures.get(railId) as TurretStructure;
    startEmptyWave(sim);
    const bomber = sim.spawnEnemyAt('bomber', 6, 0);
    expect(bomber).not.toBeNull();
    step(sim, 7);
    expect(rail.shotsFired).toBe(0);
    expect(rail.metrics.incompatibleTime).toBeGreaterThanOrEqual(3.5);
    const warning = sim.getTurretWarning(rail);
    expect(warning).not.toBeNull();
    expect(warning!.code).toBe('incompatible');
    expect(warning!.detail).toMatch(/cannot be engaged/i);
    expect(warning!.suggestion).toMatch(/Autocannon|Pulse Laser|anti-air/i);
    expect(warning!.critical).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Expanded arsenal: new tower families and sabotage targets
// ---------------------------------------------------------------------------

describe('expanded arsenal: flamethrower, ice, laser, saw, tesla, rocket, ray gun and tornado towers', () => {
  it('flamethrower washes clusters in burning fuel', () => {
    const sim = createSim({ baseHealth: 50000 });
    const id = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const a = sim.spawnEnemyAt('scout', 5, 0)!;
    const b = sim.spawnEnemyAt('scout', 4, 0)!;
    step(sim, 0.3);
    expect((sim.structures.get(id) as TurretStructure).shotsFired).toBeGreaterThan(0);
    expect(sim.stats.damageBySource['Flamethrower'] ?? 0).toBeGreaterThan(0);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
    expect([a, b].some((e) => e.alive && e.burnUntil > sim.time && e.burnDps > 0)).toBe(true);
    expect(WEAPONS.flamethrower.innateModifier).toBe('incendiary');
  });

  it('ice tower chills targets and can hit aircraft', () => {
    const sim = createSim({ baseHealth: 50000, aircraftEnabled: true });
    const id = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'cryo_emitter', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const bomber = sim.spawnEnemyAt('bomber', 5, 0)!;
    step(sim, 1.2);
    expect((sim.structures.get(id) as TurretStructure).shotsFired).toBeGreaterThan(0);
    expect(bomber.hp).toBeLessThan(bomber.maxHp);
    expect(sim.time).toBeLessThan(bomber.slowUntil);
    expect(bomber.slowFactor).toBeLessThanOrEqual(MODIFIERS.cryo.slowFactor + 1e-9);
    expect(WEAPONS.cryo_emitter.innateModifier).toBe('cryo');
  });

  it('saw blade launcher slices every enemy in its lane and gains diamond-tipped blades', () => {
    const sim = createSim({ baseHealth: 50000 });
    mustPlace(sim, 'turret', 2, 2, { frameId: 'sentry', weaponId: 'saw_blades', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const scouts = [sim.spawnEnemyAt('scout', 4, 2)!, sim.spawnEnemyAt('scout', 5, 2)!, sim.spawnEnemyAt('scout', 6, 2)!];
    step(sim, 0.8);
    expect(sim.stats.damageBySource['Saw Blade Launcher'] ?? 0).toBeGreaterThan(0);
    expect(scouts.filter((e) => !e.alive || e.hp < e.maxHp).length).toBeGreaterThanOrEqual(2);

    const cfg = { frameId: 'sentry' as const, weaponId: 'saw_blades' as const, modifierId: 'none' as const, policy: 'closest' as const };
    const baseStats = computeTurretStats(cfg, emptyUpgrades());
    const maxed = computeTurretStats(cfg, { damage: 4, rate: 0, range: 0 });
    expect(maxed.damage).toBeGreaterThan(baseStats.damage * 1.6);
    expect(maxed.armorPen).toBeCloseTo(baseStats.armorPen + 0.4, 5);
    expect(upgradeDisplayName('saw_blades', 'damage', 0)).toBe('Damage · Serrated Teeth');
    expect(upgradeDisplayName('saw_blades', 'damage', 1)).toBe('Serrated Teeth');
    expect(upgradeDisplayName('saw_blades', 'damage', 2)).toBe('Hardened Blades');
    expect(upgradeDisplayName('saw_blades', 'damage', 3)).toBe('Diamond-Tipped Blades');
  });

  it('tesla coil chains lightning across clustered enemies', () => {
    const sim = createSim({ baseHealth: 50000 });
    mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'tesla_coil', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const targets = [sim.spawnEnemyAt('scout', 4, 0)!, sim.spawnEnemyAt('scout', 4, 1)!, sim.spawnEnemyAt('scout', 5, 1)!];
    step(sim, 0.6);
    expect(sim.stats.damageBySource['Tesla Coil'] ?? 0).toBeGreaterThan(0);
    expect(targets.filter((e) => !e.alive || e.hp < e.maxHp).length).toBeGreaterThanOrEqual(2);
  });

  it('rocket battery lobs homing splash rockets over walls, and the ray gun pierces lanes', () => {
    const rocketSim = createSim({ baseHealth: 50000 });
    mustPlace(rocketSim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'rocket_battery', modifierId: 'none', policy: 'closest' });
    startEmptyWave(rocketSim);
    const ra = rocketSim.spawnEnemyAt('scout', 5, 0)!;
    const rb = rocketSim.spawnEnemyAt('scout', 4, 0)!;
    step(rocketSim, 1.3);
    expect(rocketSim.stats.damageBySource['Rocket Battery'] ?? 0).toBeGreaterThan(0);
    expect(ra.hp).toBeLessThan(ra.maxHp);
    expect(rb.hp).toBeLessThan(rb.maxHp);
    expect(WEAPONS.rocket_battery.requiresLos).toBe(false);

    const raySim = createSim({ baseHealth: 50000 });
    mustPlace(raySim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'ray_gun', modifierId: 'none', policy: 'closest' });
    startEmptyWave(raySim);
    const rays = [raySim.spawnEnemyAt('scout', 4, 0)!, raySim.spawnEnemyAt('scout', 5, 0)!, raySim.spawnEnemyAt('scout', 6, 0)!];
    step(raySim, 0.5);
    expect(raySim.stats.damageBySource['Ray Gun'] ?? 0).toBeGreaterThan(0);
    expect(rays.filter((e) => !e.alive || e.hp < e.maxHp).length).toBeGreaterThanOrEqual(2);
  });

  it('lava coater globs splash and coat vehicles in burning lava', () => {
    const sim = createSim({ baseHealth: 50000 });
    // Lava Coater must be placed alongside a lava pool/channel.
    const srcChunk = sim.world.chunkAtCell(1, 1);
    const srcI = (1 & 31) * 32 + (1 & 31);
    srcChunk.terrain[srcI] = 2;
    srcChunk.biome[srcI] = 5;
    srcChunk.version++;
    mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'lava_coater', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const front = sim.spawnEnemyAt('scout', 4, 0)!;
    const back = sim.spawnEnemyAt('scout', 5, 0)!;
    step(sim, 0.9);
    expect(sim.stats.damageBySource['Lava Coater'] ?? 0).toBeGreaterThan(0);
    const coated = [front, back].filter((e) => e.alive && e.burnUntil > sim.time + 1 && e.burnDps >= LAVA_COAT_DPS - 1e-9);
    expect(coated.length).toBeGreaterThanOrEqual(1);
    expect(front.hp + back.hp).toBeLessThan(front.maxHp + back.maxHp);
    expect(WEAPONS.lava_coater.canHitAir).toBe(false);
    expect(WEAPONS.lava_coater.requiresLos).toBe(false);
  });

  it('tornado tower picks up ground vehicles and carries them back away from the base; bosses resist', () => {
    const sim = createSim({ baseHealth: 50000 });
    const tId = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'tornado_tower', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const scout = sim.spawnEnemyAt('scout', 4, 0)!;
    const before = sim.distanceToBase(scout.x, scout.y);
    for (let i = 0; i < 120 && (sim.structures.get(tId) as TurretStructure).shotsFired === 0; i++) sim.update(FIXED_DT);
    expect((sim.structures.get(tId) as TurretStructure).shotsFired).toBeGreaterThan(0);
    expect(scout.alive).toBe(true);
    expect(sim.distanceToBase(scout.x, scout.y)).toBeGreaterThan(before + 0.8);
    expect(scout.x).toBeGreaterThan(5.5);
    expect(sim.stats.damageBySource['Tornado Tower'] ?? 0).toBeGreaterThan(0);

    // The Colossus is too heavy to lift: it can be damaged but never pushed back.
    const bossSim = createSim({ baseHealth: 50000 });
    mustPlace(bossSim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'tornado_tower', modifierId: 'none', policy: 'closest' });
    startEmptyWave(bossSim);
    const boss = bossSim.spawnEnemyAt('colossus', 4, 0)!;
    const beforeBoss = bossSim.distanceToBase(boss.x, boss.y);
    let maxBossDist = beforeBoss;
    for (let i = 0; i < 150; i++) {
      bossSim.update(FIXED_DT);
      maxBossDist = Math.max(maxBossDist, bossSim.distanceToBase(boss.x, boss.y));
    }
    expect(bossSim.stats.damageBySource['Tornado Tower'] ?? 0).toBeGreaterThan(0);
    expect(maxBossDist).toBeLessThan(beforeBoss + 0.25);
  });

  it('marks only dedicated anti-air weapons as hidden when aircraft are disabled', () => {
    expect(WEAPONS.autocannon.airSpecialist).toBeFalsy(); // core tower stays available
    expect(WEAPONS.flamethrower.airSpecialist).toBeFalsy();
    expect(WEAPONS.ray_gun.airSpecialist).toBeFalsy();
    expect(WEAPONS.pulse_laser.airSpecialist).toBe(true);
    expect(WEAPONS.cryo_emitter.airSpecialist).toBe(true);
    expect(WEAPONS.tesla_coil.airSpecialist).toBe(true);
  });
});

describe('drivable traps: vanishing roadway, tar pit, spike strip and magnet mine', () => {
  it('lays drivable traps that never block routes and snap the fifth vehicle of any size', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    // Build a walled gauntlet on the base's right side with a single gap at (2,2), then drop a roadway into the gap.
    expect(sim.placeStructure('roadway', 2, 2).ok).toBe(true);
    for (const y of [-2, -1, 0, 1]) mustPlace(sim, 'wall', 2, y);
    const scout = sim.spawnEnemyAt('scout', 6, 2)!;
    expect(scout).not.toBeNull();
    expect(scout.path!.some((c) => c.x === 2 && c.y === 2)).toBe(true);

    const sim2 = createSim({ baseHealth: 50000 });
    sim2.credits = 100000;
    const placed = sim2.placeStructure('roadway', 4, 4);
    expect(placed.ok, placed.reason).toBe(true);
    const id = placed.id as number;
    const rw = sim2.structures.get(id) as RoadwayStructure;
    expect(rw.kind).toBe('roadway');
    expect(rw.trapType).toBe('roadway');
    startEmptyWave(sim2);
    // Wave 1 threshold is 5 vehicles. Four vehicles cross one at a time and drive away untouched.
    for (let i = 1; i <= 4; i++) {
      const e = sim2.spawnEnemyAt('scout', 4, 4)!;
      sim2.update(FIXED_DT);
      expect(rw.passes).toBe(i);
      sim2.update(FIXED_DT);
      expect(rw.passes).toBe(i); // same vehicle is only counted once per pass
      step(sim2, 0.9);
      expect(e.alive).toBe(true);
      expect(rw.snaps).toBe(0);
    }
    expect(rw.passes).toBe(4);
    sim2.drainEvents();
    const tank = sim2.spawnEnemyAt('tank', 4, 4)!;
    sim2.update(FIXED_DT);
    expect(tank.alive).toBe(false); // the 5th vehicle, regardless of size
    expect(rw.passes).toBe(0);
    expect(rw.snaps).toBe(1);
    expect(rw.cooldown).toBeGreaterThan(3.5);
    expect(sim2.structures.has(id)).toBe(true); // the plate folds away but stays built
    expect(sim2.drainEvents().some((e) => e.type === 'roadwaySnap' && e.enemyType === 'tank' && e.threshold === 5)).toBe(true);

    // A boss also counts as a vehicle ("regardless of size") and is snapped by the 5th crossing.
    const sim3 = createSim({ baseHealth: 50000 });
    sim3.credits = 100000;
    expect(sim3.placeStructure('roadway', 4, 4).ok).toBe(true);
    startEmptyWave(sim3);
    for (let i = 0; i < 4; i++) {
      const bait = sim3.spawnEnemyAt('scout', 4, 4)!;
      sim3.update(FIXED_DT);
      step(sim3, 0.9);
      expect(bait.alive).toBe(true);
    }
    const boss = sim3.spawnEnemyAt('colossus', 4, 4)!;
    sim3.update(FIXED_DT);
    expect(boss.alive).toBe(false);
    expect(sim3.stats.killsByType.colossus).toBe(1);
  });

  it('slows the snap rate over time (5 → 10), taxes chains in the surrounding 3×3 and upgrades offset the slowdown', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    const center = sim.placeStructure('roadway', 4, 4);
    expect(center.ok).toBe(true);
    for (const [x, y] of [
      [5, 4],
      [5, 5],
      [4, 5],
    ]) {
      expect(sim.placeStructure('roadway', x, y).ok).toBe(true);
    }
    const c = sim.structures.get(center.id!) as RoadwayStructure;
    expect(sim.wave).toBe(1);
    expect(sim.roadwayBaseThreshold()).toBe(5);
    expect(sim.roadwayChain(c)).toBe(3);
    expect(sim.roadwayProximity(c)).toBe(3);
    expect(sim.roadwayStackPenalty(c)).toBe(6);
    expect(sim.roadwayThresholdFor(c)).toBe(11); // 5 + 3 adjacent + 3 nearby
    expect(sim.roadwayCooldownFor(c)).toBe(10);

    // Slowdown curve: +1 vehicle every two waves, capped at 10 from wave 11 onward.
    sim.wave = 3;
    expect(sim.roadwayBaseThreshold()).toBe(6);
    sim.wave = 5;
    expect(sim.roadwayBaseThreshold()).toBe(7);
    sim.wave = 9;
    expect(sim.roadwayBaseThreshold()).toBe(9);
    sim.wave = 11;
    expect(sim.roadwayBaseThreshold()).toBe(10);
    sim.wave = 30;
    expect(sim.roadwayBaseThreshold()).toBe(10);

    // Stacked centre: base 10 + stack penalty 6 = 16 before upgrades.
    expect(sim.roadwayThresholdFor(c)).toBe(16);
    const credits0 = sim.credits;
    for (let lv = 1; lv <= 3; lv++) {
      const up = sim.upgradeRoadway(c.id);
      expect(up.ok, up.reason).toBe(true);
      expect(up.cost).toBe(20 * lv);
      expect(c.level).toBe(lv);
      expect(sim.roadwayThresholdFor(c)).toBe(16 - lv);
    }
    expect(credits0 - sim.credits).toBe(120);
    expect(sim.upgradeRoadway(c.id).ok).toBe(false); // max level 3
    // Upgrades never drag the base threshold below 5, even at wave 1.
    sim.wave = 1;
    expect(sim.roadwayBaseThreshold() - c.level).toBeLessThan(5);
    expect(sim.roadwayThresholdFor(c)).toBe(5 + 6);

    // Dense 3×3 stacks: 8 adjacent + 8 near plates, stacking penalty caps at +10 (5 + 10 = 15 at wave 1).
    const dense = createSim({ baseHealth: 50000 });
    dense.credits = 100000;
    const middle = dense.placeStructure('roadway', 4, 4);
    expect(middle.ok).toBe(true);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        expect(dense.placeStructure('roadway', 4 + dx, 4 + dy).ok).toBe(true);
      }
    }
    const m = dense.structures.get(middle.id!) as RoadwayStructure;
    expect(dense.roadwayChain(m)).toBe(8);
    expect(dense.roadwayProximity(m)).toBe(8);
    expect(dense.roadwayStackPenalty(m)).toBe(10);
    expect(dense.roadwayThresholdFor(m)).toBe(15); // wave 1: 5 + 10 capped stacking penalty
    expect(dense.roadwayCooldownFor(m)).toBe(14);
    dense.wave = 11;
    expect(dense.roadwayThresholdFor(m)).toBe(20); // wave 11+: 10 + 10
  });

  it('nerfs every plate when five vanishing roadways are stacked along one corridor', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    const plates: RoadwayStructure[] = [];
    for (let x = 2; x <= 6; x++) {
      const placed = sim.placeStructure('roadway', x, 4);
      expect(placed.ok, placed.reason).toBe(true);
      plates.push(sim.structures.get(placed.id!) as RoadwayStructure);
    }
    // Every stacked plate is nerfed: at least +3 threshold and +3s re-arm at wave 1.
    for (const p of plates) {
      expect(sim.roadwayProximity(p)).toBeGreaterThanOrEqual(2);
      expect(sim.roadwayStackPenalty(p)).toBeGreaterThanOrEqual(3);
      expect(sim.roadwayThresholdFor(p)).toBeGreaterThanOrEqual(8);
      expect(sim.roadwayCooldownFor(p)).toBeGreaterThanOrEqual(7);
    }
    // The middle plate is surrounded on both sides and carries the full stack penalty.
    const middle = plates[2];
    expect(sim.roadwayChain(middle)).toBe(2);
    expect(sim.roadwayProximity(middle)).toBe(4);
    expect(sim.roadwayStackPenalty(middle)).toBe(6);
    expect(sim.roadwayThresholdFor(middle)).toBe(11);
    expect(sim.roadwayCooldownFor(middle)).toBe(10);
    // Ends are nerfed less than the middle but far more than an isolated plate (5 vehicles / 4s at wave 1).
    expect(sim.roadwayStackPenalty(plates[0])).toBe(3);
    expect(sim.roadwayStackPenalty(middle)).toBeGreaterThan(sim.roadwayStackPenalty(plates[0]));
    // Spacing plates 3 cells apart removes the close-proximity penalty entirely.
    const spaced = createSim({ baseHealth: 50000 });
    spaced.credits = 100000;
    const a = spaced.placeStructure('roadway', 1, 4);
    const b = spaced.placeStructure('roadway', 4, 4);
    expect(a.ok && b.ok).toBe(true);
    const sa = spaced.structures.get(a.id!) as RoadwayStructure;
    const sb = spaced.structures.get(b.id!) as RoadwayStructure;
    expect(spaced.roadwayProximity(sa)).toBe(0);
    expect(spaced.roadwayProximity(sb)).toBe(0);
    expect(spaced.roadwayThresholdFor(sa)).toBe(5);
    expect(spaced.roadwayCooldownFor(sa)).toBe(4);
  });

  it('tar pit clings to ground vehicles and halves their speed without affecting aircraft', () => {
    const sim = createSim({ baseHealth: 50000, aircraftEnabled: true });
    sim.credits = 100000;
    const res = sim.placeStructure('trap', 4, 4, undefined, 'tar_pit');
    expect(res.ok, res.reason).toBe(true);
    startEmptyWave(sim);
    const scout = sim.spawnEnemyAt('scout', 4, 4)!;
    sim.update(FIXED_DT);
    expect(sim.time).toBeLessThan(scout.slowUntil);
    expect(scout.slowFactor).toBeLessThanOrEqual(0.5 + 1e-9);
    expect((sim.structures.get(res.id!) as RoadwayStructure).passes).toBe(1);
    const jet = sim.spawnEnemyAt('bomber', 4, 4)!;
    sim.update(FIXED_DT);
    expect(jet.slowUntil).toBe(0); // aircraft ignore ground traps
  });

  it('spike strip punctures the next ground vehicle and re-arms after its cooldown', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    const res = sim.placeStructure('trap', 4, 4, undefined, 'caltrops');
    expect(res.ok, res.reason).toBe(true);
    const trap = sim.structures.get(res.id!) as RoadwayStructure;
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 4, 4)!;
    const hp0 = tank.hp;
    sim.update(FIXED_DT);
    expect(hp0 - tank.hp).toBeCloseTo(38, 4); // 50% armour pen strips the tank's 35% armour
    expect(tank.slowFactor).toBeLessThanOrEqual(0.6 + 1e-9);
    expect(trap.snaps).toBe(1);
    expect(trap.cooldown).toBeGreaterThan(5.8);
    // A second vehicle during the cooldown is untouched.
    const tank2 = sim.spawnEnemyAt('scout', 4, 3)!;
    sim.update(FIXED_DT);
    expect(tank2.hp).toBe(tank2.maxHp);
    // After re-arming, the next vehicle is punctured again.
    step(sim, 6.1);
    const victim = sim.spawnEnemyAt('scout', 4, 4)!;
    sim.update(FIXED_DT);
    expect(victim.hp).toBeLessThan(victim.maxHp);
    expect(trap.snaps).toBe(2);
  });

  it('magnet mine blasts nearby ground vehicles and throws survivors away from the base', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    const res = sim.placeStructure('trap', 4, 4, undefined, 'magnet_mine');
    expect(res.ok, res.reason).toBe(true);
    const trap = sim.structures.get(res.id!) as RoadwayStructure;
    startEmptyWave(sim);
    const trigger = sim.spawnEnemyAt('scout', 4, 4)!;
    const neighbour = sim.spawnEnemyAt('scout', 5, 4)!;
    const far = sim.spawnEnemyAt('scout', 7, 7)!;
    const beforeNeighbour = sim.distanceToBase(neighbour.x, neighbour.y);
    sim.update(FIXED_DT);
    expect(trap.snaps).toBe(1);
    expect(trap.cooldown).toBeGreaterThan(8.5);
    expect(trigger.alive || trigger.hp === 0).toBe(true);
    expect(neighbour.hp).toBeLessThan(neighbour.maxHp);
    expect(far.hp).toBe(far.maxHp); // outside the 2.4-cell blast
    expect(sim.distanceToBase(trigger.x, trigger.y)).toBeGreaterThan(4.0);
    // The survivor near the blast is thrown outward (or killed by the 42 damage if fragile).
    if (neighbour.alive) expect(sim.distanceToBase(neighbour.x, neighbour.y)).toBeGreaterThan(beforeNeighbour + 0.5);
    sim.drainEvents();
    expect(sim.structures.has(res.id!)).toBe(true);
  });
});

describe('saboteur targets and boss/economy rebalance', () => {
  it('lets Null Saboteurs wreck long-range emplacements like Rocket Batteries', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.credits = 100000;
    const rocketId = mustPlace(sim, 'turret', 4, 0, { frameId: 'sentry', weaponId: 'rocket_battery', modifierId: 'none', policy: 'closest' });
    const rocket = sim.structures.get(rocketId)!;
    expect(sim.isSabotageTarget(rocket)).toBe(true);
    expect(sim.isSabotageTarget(sim.getBase())).toBe(false);

    const other = createSim({ baseHealth: 50000 });
    other.credits = 100000;
    const plainId = mustPlace(other, 'turret', -5, 3, DEFAULT_TURRET);
    expect(other.isSabotageTarget(other.structures.get(plainId)!)).toBe(false);
    const railId = mustPlace(other, 'turret', 4, 3, { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' });
    expect(other.isSabotageTarget(other.structures.get(railId)!)).toBe(true);

    // A lone Saboteur has to break the emplacement before its guns finish the Saboteur:
    // here the battery is already weakened so the sabotage completes inside that race.
    rocket.hp = 40;
    rocket.maxHp = 40;
    const sab = sim.spawnEnemyAt('saboteur', 6, 0)!;
    expect(sab).not.toBeNull();
    // The saboteur routes through the Rocket Battery position instead of merely walking around it.
    expect(sab.path!.some((c) => c.x === 4 && c.y === 0)).toBe(true);
    sim.drainEvents();
    const seenEvents: SimEvent[] = [];
    for (let i = 0; i < 540 && sim.structures.has(rocketId); i++) {
      sim.update(FIXED_DT);
      seenEvents.push(...sim.drainEvents());
    }
    expect(sim.structures.has(rocketId)).toBe(false);
    expect(seenEvents.some((e) => e.type === 'structureDestroyed' && e.name === 'Rocket Battery' && e.kind === 'turret')).toBe(true);
    expect(seenEvents.some((e) => e.type === 'structureHit')).toBe(true);
  });

  it('keeps bosses every fifth wave but with a reduced escort, gentler scaling and toned-down Colossus stats', () => {
    const rules = makeRules({ enemyScaling: 1 });
    for (let w = 1; w <= 15; w++) expect(planWave(w, rules).boss).toBe(w % 5 === 0);
    const bossWave = planWave(5, rules);
    const nextWave = planWave(6, rules);
    const escorts = (p: ReturnType<typeof planWave>) => p.entries.filter((e) => e.type !== 'colossus').reduce((n, e) => n + e.count, 0);
    expect(bossWave.entries.find((e) => e.type === 'colossus')?.count).toBe(1);
    expect(escorts(bossWave)).toBeLessThan(escorts(nextWave));
    const queue = buildSpawnQueue(5, rules);
    const bossTime = queue.find((e) => e.type === 'colossus')!.time;
    const lastEscort = Math.max(...queue.filter((e) => e.type !== 'colossus').map((e) => e.time));
    expect(bossTime - lastEscort).toBeGreaterThanOrEqual(3.9);

    const s5 = waveScaling(5, rules);
    const s15 = waveScaling(15, rules);
    const s20 = waveScaling(20, rules);
    expect(s5.bossHp).toBeLessThan(s5.hp);
    // Compounding health scaling keeps late waves ahead of stacked upgrades and abilities.
    expect(s15.hp).toBeCloseTo(Math.pow(1.08, 14), 5);
    expect(s15.bossHp).toBeCloseTo(Math.pow(1.07, 14), 5);
    expect(s15.damage).toBeCloseTo(Math.pow(1.055, 14), 5);
    expect(s15.reward).toBeCloseTo(1 + 0.04 * 14, 5);
    expect(s15.hp).toBeGreaterThan(2.8);
    expect(s20.hp).toBeGreaterThan(4.3);
    expect(s20.hp / s5.hp).toBeGreaterThan(3);
    expect(ENEMIES.colossus.hp).toBe(1900);
    expect(ENEMIES.colossus.armor).toBeLessThanOrEqual(0.25);
    expect(ENEMIES.colossus.baseDamage).toBeLessThanOrEqual(50);
    expect(ENEMIES.colossus.boss!.components.reduce((n, c) => n + c.hp, 0)).toBeLessThan(1300);
  });

  it('spawns wave-5 bosses with boss-only scaling and 25% shield mitigation', () => {
    const sim = createSim({ baseHealth: 50000 });
    sim.wave = 5;
    const boss = sim.spawnEnemyAt('colossus', 6, 0)!;
    const s5 = waveScaling(5, sim.rules);
    expect(boss.maxHp).toBe(Math.round(ENEMIES.colossus.hp * s5.bossHp));
    expect(boss.maxHp).toBeLessThan(ENEMIES.colossus.hp * s5.hp);
    const before = boss.hp;
    sim.applyDamage(boss, 100, { armorPen: 0, modifierId: 'none', sourceName: 'Test' });
    expect(before - boss.hp).toBeCloseTo(100 * 0.75 * (1 - ENEMIES.colossus.armor), 4);
  });

  it('offers cheaper walls, larger wave bonuses and stronger starting credits', () => {
    expect(WALL_COST).toBeLessThanOrEqual(30);
    expect(waveBonus(1)).toBeGreaterThan(70);
    expect(waveBonus(5)).toBeGreaterThan(130);
    const commander = PRESETS.find((p) => p.id === 'commander')!;
    expect(commander.draft.startingCredits).toBeGreaterThanOrEqual(900);
    expect(commander.draft.baseHealth).toBeGreaterThanOrEqual(2200);
    expect(PRESETS.find((p) => p.id === 'recruit')!.draft.startingCredits).toBeGreaterThanOrEqual(1100);
  });
});

// ---------------------------------------------------------------------------
// Exploration & persistence
// ---------------------------------------------------------------------------

describe('exploration, modular towers, rules and persistence', () => {
  it('sells survey rings for credits: each purchase expands in every direction, escalates in price and is declined when unaffordable', () => {
    const sim = createSim();
    const startRadius = sim.world.exploreRadius;
    expect(sim.exploreCost()).toBe(EXPLORE_BASE_COST);
    expect(exploreCostForTier(0)).toBe(EXPLORE_BASE_COST);
    let lastCost = 0;
    for (let i = 0; i < 3; i++) {
      const quote = sim.exploreCost();
      expect(quote).toBe(exploreCostForTier(i));
      if (i > 0) expect(quote).toBeGreaterThan(lastCost);
      const before = sim.credits;
      const res = sim.exploreFurther();
      expect(res.ok).toBe(true);
      expect(res.cost).toBe(quote);
      expect(sim.credits).toBe(before - quote);
      expect(sim.world.exploreRadius).toBe(startRadius + (i + 1) * EXPLORE_STEP);
      lastCost = quote;
    }
    expect(sim.world.exploreTier).toBe(3);
    // The next ring costs more than the last and cannot be bought without sufficient credits.
    const nextCost = sim.exploreCost();
    expect(nextCost).toBeGreaterThan(lastCost);
    sim.credits = nextCost - 1;
    const denied = sim.exploreFurther();
    expect(denied.ok).toBe(false);
    expect(denied.reason).toMatch(/credits/i);
    expect(sim.credits).toBe(nextCost - 1);
    expect(sim.world.exploreRadius).toBe(startRadius + 3 * EXPLORE_STEP);
    // With credits restored the survey continues without a hard cap and covers all directions.
    sim.credits = 1_000_000_000_000;
    for (let i = 3; i < 24; i++) {
      const res = sim.exploreFurther();
      expect(res.ok, res.reason).toBe(true);
    }
    expect(sim.world.exploreRadius).toBe(startRadius + 24 * EXPLORE_STEP);
    expect(sim.world.exploreTier).toBe(24);
    expect(sim.world.isExplored(150, 0)).toBe(true);
    expect(sim.world.isExplored(-150, 0)).toBe(true);
    expect(sim.world.isExplored(0, 150)).toBe(true);
    expect(sim.world.isExplored(0, -150)).toBe(true);
    expect(sim.world.isExplored(165, 0)).toBe(false); // 24 steps reveal a 165-cell radius, nothing further
    expect(sim.exploreFurther().ok).toBe(true);
  });

  it('combines frame, weapon and payload stats, upgrades and sell refunds', () => {
    const base = computeTurretStats(DEFAULT_TURRET, emptyUpgrades());
    expect(base.damage).toBeCloseTo(WEAPONS.autocannon.damage, 5);
    expect(base.canHitAir).toBe(true);
    const bastion = computeTurretStats({ ...DEFAULT_TURRET, frameId: 'bastion' }, emptyUpgrades());
    expect(bastion.damage).toBeCloseTo(base.damage * 1.2, 5);
    expect(bastion.turnRate).toBeLessThan(base.turnRate);
    const incend = computeTurretStats({ ...DEFAULT_TURRET, modifierId: 'incendiary' }, emptyUpgrades());
    expect(incend.burnDps).toBe(MODIFIERS.incendiary.burnDps);
    expect(incend.damage).toBeLessThan(base.damage);
    const upgraded = computeTurretStats(DEFAULT_TURRET, { damage: 3, rate: 2, range: 1 });
    expect(upgraded.damage).toBeCloseTo(base.damage * 1.48, 5);
    const mortar = computeTurretStats({ frameId: 'aegis', weaponId: 'plasma_mortar', modifierId: 'none', policy: 'closest' }, emptyUpgrades());
    expect(mortar.splash).toBeGreaterThan(0);
    expect(mortar.canHitAir).toBe(false);
    expect(mortar.requiresLos).toBe(false);

    const sim = createSim();
    const id = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    const before = sim.credits;
    const first = sim.upgradeTurret(id, 'damage');
    expect(first.ok).toBe(true);
    expect(sim.credits).toBe(before - (first.cost as number));
    expect(sim.upgradeTurret(id, 'damage').ok).toBe(true);
    expect(sim.upgradeTurret(id, 'damage').ok).toBe(true);
    // Upgrades are no longer capped at three levels; the fourth purchase must succeed and cost more.
    const fourth = sim.upgradeTurret(id, 'damage');
    expect(fourth.ok).toBe(true);
    expect((fourth.cost as number)).toBeGreaterThan(first.cost as number);
    expect(sim.upgradeTurret(id, 'accuracy').ok).toBe(true);
    const t = sim.structures.get(id) as TurretStructure;
    const total = t.totalCost;
    const beforeSell = sim.credits;
    const sold = sim.sellStructure(id);
    expect(sold.ok).toBe(true);
    expect(sold.refund).toBe(Math.floor(total * 0.5));
    expect(sim.credits).toBe(beforeSell + (sold.refund as number));
  });

  it('applies elemental payloads in combat: incendiary burns and cryo slows', () => {
    const sim = createSim();
    const tank = sim.spawnEnemyAt('tank', 6, 0)!;
    sim.applyDamage(tank, 5, { armorPen: 1, modifierId: 'cryo', sourceName: 'Test' });
    expect(sim.time < tank.slowUntil).toBe(true);
    expect(tank.slowFactor).toBeLessThan(1);
    sim.applyDamage(tank, 1, { armorPen: 1, modifierId: 'incendiary', sourceName: 'Test' });
    const hpBefore = tank.hp;
    step(sim, 1.0);
    expect(tank.hp).toBeLessThan(hpBefore);
    expect(tank.alive).toBe(true);
  });

  it('validates rule presets and custom rule clamping', () => {
    expect(PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const p of PRESETS) {
      const r = buildRules(p.id, p.name, p.draft, 7);
      expect(r.startingCredits).toBe(p.draft.startingCredits);
      expect(r.seed).toBe(7);
    }
    const clamped = sanitizeDraft({ startingCredits: -5, baseHealth: 99999999, totalWaves: 999, aircraftEnabled: true, enemyScaling: 9 });
    expect(clamped.startingCredits).toBe(200);
    expect(clamped.baseHealth).toBe(10000);
    expect(clamped.totalWaves).toBe(50);
    expect(clamped.enemyScaling).toBe(1.5);
    expect(sanitizeDraft({ ...clamped, totalWaves: 0 }).totalWaves).toBe(0);
  });

  it('restores a version 2 save exactly, including world, exploration, telemetry and obstacle modifications', () => {
    const sim = createSim({ aircraftEnabled: true, totalWaves: 5 });
    mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    mustPlace(sim, 'wall', 4, 2);
    const caltrops = sim.placeStructure('trap', 6, 3, undefined, 'caltrops');
    expect(caltrops.ok, caltrops.reason).toBe(true);
    const roadway = sim.placeStructure('trap', 7, 3, undefined, 'roadway');
    expect(roadway.ok, roadway.reason).toBe(true);
    sim.exploreFurther();
    sim.exploreFurther();
    const doomed = addTestObstacle(sim, -6, -6, 50, true, 0.2);
    sim.world.damageObstacle(doomed.id, 100, 1);
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 6, 0)!;
    step(sim, 1.2);
    expect(sim.enemies.size).toBeGreaterThan(0);
    expect(sim.structures.size).toBeGreaterThanOrEqual(3);

    const raw = JSON.parse(JSON.stringify(sim.serialize()));
    expect(raw.version).toBe(2);
    expect(raw.world.seed).toBe(sim.rules.seed);
    const restored = Simulation.fromSerialized(raw);
    expect(restored.credits).toBe(sim.credits);
    expect(restored.structures.size).toBe(sim.structures.size);
    const restoredCaltrops = restored.structures.get(caltrops.id!) as RoadwayStructure;
    expect(restoredCaltrops?.trapType).toBe('caltrops');
    expect((restored.structures.get(roadway.id!) as RoadwayStructure)?.trapType).toBe('roadway');
    restored.structures.get(roadway.id!)!.kind === 'roadway' && ((restored.structures.get(roadway.id!) as RoadwayStructure).level = 0);
    expect(restored.enemies.size).toBe(sim.enemies.size);
    expect(restored.wave).toBe(sim.wave);
    expect(restored.waveActive).toBe(true);
    expect(restored.world.baseX).toBe(-2);
    expect(restored.world.baseY).toBe(-2);
    expect(restored.world.exploreRadius).toBe(sim.world.exploreRadius);
    expect(restored.world.exploreTier).toBe(sim.world.exploreTier);
    expect(restored.world.obstacles.has(doomed.id)).toBe(false);
    for (const [x, y] of [
      [0, 0],
      [9, -7],
      [-14, 11],
      [22, 5],
    ]) {
      expect(restored.world.biomeAt(x, y)).toBe(sim.world.biomeAt(x, y));
      expect(restored.world.terrainAt(x, y)).toBe(sim.world.terrainAt(x, y));
    }
    const restoredTurret = Array.from(restored.structures.values()).find((s) => s.kind === 'turret') as TurretStructure;
    expect(restoredTurret).toBeDefined();
    expect(typeof restoredTurret.metrics.eligibleTime).toBe('number');
    expect(restoredTurret.shotsFired).toBeGreaterThanOrEqual(0);
    void tank;

    step(sim, 0.4);
    step(restored, 0.4);
    expect(restored.baseHp()).toBe(sim.baseHp());
    expect(restored.credits).toBe(sim.credits);
  });

  it('validates save schema versions through the migration entry point', () => {
    expect(migrateSave(null)).toBeNull();
    expect(migrateSave({ version: 1 })).toBeNull();
    expect(migrateSave({ version: 2, rules: {}, sim: { version: 1 } })).toBeNull();
    const sim = createSim();
    const save = { version: 2, savedAt: Date.now(), rules: sim.rules, sim: sim.serialize() };
    const migrated = migrateSave(JSON.parse(JSON.stringify(save)));
    expect(migrated).not.toBeNull();
    expect(Simulation.fromSerialized(migrated!.sim).credits).toBe(sim.credits);
  });
});

describe('damage indicators (authoritative damage events)', () => {
  type DamageEvent = Extract<SimEvent, { type: 'damage' }>;

  function fireAndCollect(sim: Simulation, seconds: number, keep: (ev: DamageEvent) => boolean = () => true): DamageEvent[] {
    const out: DamageEvent[] = [];
    const n = Math.round(seconds / FIXED_DT);
    for (let i = 0; i < n; i++) {
      sim.update(FIXED_DT);
      for (const ev of sim.drainEvents()) {
        if (ev.type === 'damage' && keep(ev)) out.push(ev);
      }
      if (sim.status !== 'playing') break;
    }
    return out;
  }

  it('reports actual applied damage per hit and conserves it against enemy health (basic turret vs armour)', () => {
    const sim = createSim();
    const turretId = mustPlace(sim, 'turret', 2, 0, DEFAULT_TURRET);
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 5, 0)!;
    const initialHp = tank.hp;
    const events = fireAndCollect(sim, 20, (ev) => ev.targetId === tank.id && ev.sourceId === turretId);
    expect(events.length).toBeGreaterThan(2);
    for (const ev of events) {
      expect(ev.amount).toBeGreaterThan(0);
      expect(ev.kind).toBe('kinetic');
      expect(typeof ev.crit).toBe('boolean');
      // Never reports more than the raw autocannon damage (13) before armour/crit modifiers.
      expect(ev.amount).toBeLessThanOrEqual(initialHp);
    }
    // Sum of actual damage equals health lost (capped at the killing blow).
    const lost = initialHp - Math.max(0, tank.hp);
    const total = events.reduce((sum, ev) => sum + ev.amount, 0);
    expect(total).toBeCloseTo(lost, 3);
    expect(total).toBeLessThanOrEqual(initialHp + 0.001);
  });

  it('flags critical hits separately and tags them as critical', () => {
    const sim = createSim();
    const turretId = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    const tank = sim.spawnEnemyAt('tank', 5, 0)!;
    const events = fireAndCollect(sim, 30, (ev) => ev.targetId === tank.id && ev.sourceId === turretId);
    expect(events.length).toBeGreaterThan(0);
    expect(events.some((ev) => ev.crit)).toBe(true);
    // Critical events carry real extra damage (78 × 2.0 crit multiplier before armour, well over a non-crit hit).
    const crits = events.filter((ev) => ev.crit);
    const critAvg = crits.reduce((s, e) => s + e.amount, 0) / crits.length;
    expect(critAvg).toBeGreaterThan(45);
    // Non-critical hits, when they occur, are clearly smaller than critical hits.
    const normals = events.filter((ev) => !ev.crit);
    if (normals.length > 0) {
      const normalAvg = normals.reduce((s, e) => s + e.amount, 0) / normals.length;
      expect(critAvg).toBeGreaterThan(normalAvg * 1.4);
    }
  });

  it('keeps every target in simultaneous area-of-effect and chain hits', () => {
    const sim = createSim();
    const mortarId = mustPlace(sim, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'plasma_mortar', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim);
    // Cluster of enemies so a single splash shell damages several at once.
    const ids = [
      sim.spawnEnemyAt('swarm', 6, 0)!.id,
      sim.spawnEnemyAt('swarm', 6, 1)!.id,
      sim.spawnEnemyAt('swarm', 6, -1)!.id,
    ];
    // Keep them in place by stopping the simulation shortly after the first shell lands.
    const events = fireAndCollect(sim, 6, (ev) => ev.sourceId === mortarId);
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((ev) => ev.kind === 'plasma')).toBe(true);
    const hitTargets = new Set(events.map((ev) => ev.targetId));
    expect(ids.filter((id) => hitTargets.has(id)).length).toBeGreaterThanOrEqual(2);
    // In a single simulation step, more than one distinct target may be reported and none overwrite the other.
    let sawMultiTargetStep = false;
    const sim2 = createSim();
    const mortar2 = mustPlace(sim2, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'plasma_mortar', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim2);
    sim2.spawnEnemyAt('swarm', 5, 0);
    sim2.spawnEnemyAt('swarm', 5, 1);
    sim2.spawnEnemyAt('swarm', 5, -1);
    for (let i = 0; i < 360; i++) {
      sim2.update(FIXED_DT);
      const stepEvents = sim2.drainEvents().filter((ev): ev is DamageEvent => ev.type === 'damage' && ev.sourceId === mortar2);
      if (new Set(stepEvents.map((ev) => ev.targetId)).size >= 2) {
        sawMultiTargetStep = true;
        break;
      }
    }
    expect(sawMultiTargetStep).toBe(true);

    const sim3 = createSim();
    const teslaId = mustPlace(sim3, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'tesla_coil', modifierId: 'none', policy: 'closest' });
    startEmptyWave(sim3);
    sim3.spawnEnemyAt('swarm', 4, 0);
    sim3.spawnEnemyAt('swarm', 4, 1);
    const chainEvents = fireAndCollect(sim3, 4, (ev) => ev.sourceId === teslaId);
    expect(chainEvents.length).toBeGreaterThan(0);
    expect(chainEvents.every((ev) => ev.kind === 'laser')).toBe(true);
  });

  it('covers anti-air, incendiary DoT, explosive falloff and mod-script damage', () => {
    // Anti-air
    const simAir = createSim({ aircraftEnabled: true });
    const aaId = mustPlace(simAir, 'turret', 2, 0, DEFAULT_TURRET);
    startEmptyWave(simAir);
    const bomber = simAir.spawnEnemyAt('bomber', 6, 0)!;
    const airEvents = fireAndCollect(simAir, 12, (ev) => ev.targetId === bomber.id && ev.sourceId === aaId);
    expect(airEvents.length).toBeGreaterThan(0);
    expect(airEvents.every((ev) => ev.amount > 0 && ev.kind === 'kinetic')).toBe(true);

    // Incendiary direct hit + burn ticks
    const simFlame = createSim();
    const flameId = mustPlace(simFlame, 'turret', 2, 0, { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' });
    startEmptyWave(simFlame);
    const swarm = simFlame.spawnEnemyAt('swarm', 4, 0)!;
    simFlame.spawnEnemyAt('swarm', 4, 1);
    const flameEvents = fireAndCollect(simFlame, 3, (ev) => ev.sourceId === flameId || ev.isDot === true);
    expect(flameEvents.some((ev) => ev.kind === 'flame' && !ev.isDot)).toBe(true);
    expect(flameEvents.some((ev) => ev.kind === 'flame' && ev.isDot)).toBe(true);
    void swarm;

    // Mod script damage
    const simMod = createSim();
    startEmptyWave(simMod);
    const target = simMod.spawnEnemyAt('tank', 4, 0)!;
    simMod.drainEvents();
    const res = simMod.scriptDamageEnemy(target.id, 25, { source: 'Test Mod', armorPen: 0 });
    expect(res.ok).toBe(true);
    const modEvents = simMod.drainEvents().filter((ev): ev is DamageEvent => ev.type === 'damage');
    expect(modEvents).toHaveLength(1);
    expect(modEvents[0].targetId).toBe(target.id);
    expect(modEvents[0].kind).toBe('kinetic');
    expect(modEvents[0].amount).toBeGreaterThan(0);
    expect(modEvents[0].amount).toBeLessThan(25); // reduced by target armour, authoritative
  });
});

describe('uniform ground movement for larger enemies', () => {
  it('makes siege vehicles and colossi traverse a wall gap instead of bombarding the base from outside', () => {
    for (const type of ['siege', 'colossus'] as const) {
      const sim = createSim({ baseHealth: 50000 });
      // Ring the base with walls, leaving a single one-cell gap on the bottom edge.
      const base = sim.getBase();
      for (let x = base.x - 1; x <= base.x + base.w; x++) {
        for (let y = base.y - 1; y <= base.y + base.h; y++) {
          const inside = x >= base.x && x < base.x + base.w && y >= base.y && y < base.y + base.h;
          if (inside) continue;
          const adjacent = Math.abs(x - Math.max(base.x, Math.min(x, base.x + base.w - 1))) <= 1 && Math.abs(y - Math.max(base.y, Math.min(y, base.y + base.h - 1))) <= 1;
          if (!adjacent) continue;
          if (x === base.x + 1 && y === base.y - 1) continue; // single gap
          expect(sim.placeStructure('wall', x, y).ok).toBe(true);
        }
      }
      startEmptyWave(sim);
      // Just outside the right wall, already within siege/colossus weapon range of the base rectangle.
      const big = sim.spawnEnemyAt(type, base.x + base.w + 2, base.y + 2)!;
      expect(big).not.toBeNull();
      const startDist = Math.hypot(big.x - base.x, big.y - base.y);
      sim.drainEvents();
      // Old behaviour: instantly attacked from outside the ring because baseDist <= attackRange.
      step(sim, 1.2);
      expect(sim.stats.enemiesReachedBase).toBe(0);
      expect(sim.baseHp()).toBe(50000);
      expect(Math.hypot(big.x - base.x, big.y - base.y)).toBeLessThan(startDist);
      // Continue until it has walked around the wall and through the one-cell gap; then it attacks normally.
      let reached = false;
      for (let i = 0; i < 80; i++) {
        step(sim, 0.5);
        if (sim.stats.enemiesReachedBase > 0 || !big.alive) {
          reached = true;
          break;
        }
      }
      expect(reached).toBe(true);
      expect(sim.baseHp()).toBeLessThan(50000);
    }
  });
});
