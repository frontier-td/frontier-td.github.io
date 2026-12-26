import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import { sanitizeAction } from '../multiplayer/actions';
import { buildSpawnQueue, ENEMIES, planWave, WEAPONS, TRAP_DEFS, TRAP_ORDER } from './content';
import { DEFENSE_ORDER } from './arsenal';
import { buildCombatAnalysis } from './analysis';
import { buildTowerGuide } from '../towerGuide';
import { GUIDE_BY_ID } from '../ui/common/guide';
import {
  MAX_MUTATIONS,
  MUTATION_DEFS,
  MUTATION_ORDER,
  mutationForDefenseType,
  mutationForWeaponFamily,
  rollEnemyAdaptive,
  rollEnemyMutations,
} from './mutations';
import { cellKey, localCoord, CHUNK_SIZE } from './world';
import { enemyIntelligence, intelligenceSummaryText } from './intelligence';
import type { DefenseStructure, Enemy, GameRules, PlayerAircraft, RoadwayStructure, WallStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'expansion-test',
    presetName: 'Expansion Test',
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

function addNaturalSource(sim: Simulation, x: number, y: number, type: 'lava' | 'water'): void {
  const chunk = sim.world.chunkAtCell(x, y);
  const i = localCoord(y) * CHUNK_SIZE + localCoord(x);
  chunk.terrain[i] = 2;
  chunk.biome[i] = type === 'lava' ? 5 : 6;
  chunk.version++;
}

function startEmptyWave(sim: Simulation): void {
  // Mark a wave active with no automatic spawns so manual test enemies stay in play.
  sim.waveActive = true;
  sim.spawnQueue = [];
  sim.waveTotal = 0;
  sim.spawnCursor = 0;
  sim.waveClock = 0;
}

function addBarricade(sim: Simulation, x: number, y: number, hp = 220, armor = 0.3, tier = 1): WallStructure {
  const wall: WallStructure = {
    id: sim.allocId(),
    kind: 'wall',
    x,
    y,
    w: 1,
    h: 1,
    hp,
    maxHp: hp,
    level: 0,
    armor,
    totalCost: 0,
    enemyBarricade: true,
    barricadeTier: tier,
  };
  sim.structures.set(wall.id, wall);
  sim.occupancy.set(cellKey(x, y), wall.id);
  sim.gridVersion++;
  return wall;
}

function seqRng(values: number[]): { next(): number } {
  let i = 0;
  return { next: () => values[Math.min(i++, values.length - 1)] ?? 0 };
}

describe('source-connected engineered terrain', () => {
  it('only allows lava/water attached (including diagonally) to a matching generated source or connected channel', () => {
    const sim = createSim();
    addNaturalSource(sim, 4, 4, 'water');
    addNaturalSource(sim, 8, 4, 'lava');
    expect(sim.world.naturalHazardAt(4, 4)).toBe('water');
    expect(sim.world.naturalHazardAt(8, 4)).toBe('lava');
    expect(sim.world.naturalHazardAt(0, 0)).toBeNull();

    // Disconnected placement is rejected.
    const far = sim.canPlaceTerrain('water', 0, 8);
    expect(far.ok).toBe(false);
    expect(far.reason).toMatch(/natural.*pool|attach/i);
    const farLava = sim.placeTerrain('lava', 0, 9);
    expect(farLava.ok).toBe(false);
    // Wrong source type does not attach either.
    const wrong = sim.placeTerrain('lava', 5, 5);
    expect(wrong.ok).toBe(false);
    expect(wrong.reason).toMatch(/lava/i);

    // Diagonal attachment from a natural water source, then chains in all four orthogonal directions.
    expect(sim.placeTerrain('water', 5, 5).ok).toBe(true);
    expect(sim.placeTerrain('water', 6, 5).ok).toBe(true); // right
    expect(sim.placeTerrain('water', 5, 6).ok).toBe(true); // up
    expect(sim.placeTerrain('water', 4, 5).ok).toBe(true); // left
    expect(sim.placeTerrain('water', 5, 3).ok).toBe(true); // diagonal from source / adjacent chain
    // Lava attaches diagonally to its own volcanic pool and chains from there.
    expect(sim.placeTerrain('lava', 7, 5).ok).toBe(true); // diagonal to (8,4)
    expect(sim.placeTerrain('lava', 6, 5).ok).toBe(false); // already water
    expect(sim.placeTerrain('lava', 7, 4).ok).toBe(true); // diagonal to source, chain from 7,5
    expect(sim.terrainAtCell(5, 5)).toBe('water');
    expect(sim.terrainAtCell(7, 5)).toBe('lava');
  });

  it('restricts Lava Coater placement to cells alongside lava, and only lava is accepted', () => {
    const sim = createSim();
    const config = { frameId: 'sentry', weaponId: 'lava_coater', modifierId: 'none', policy: 'closest' } as const;
    const denied = sim.placeStructure('turret', 2, 0, config);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toMatch(/lava/i);
    // Water next to it is not enough.
    addNaturalSource(sim, 1, 1, 'water');
    expect(sim.placeStructure('turret', 2, 0, config).ok).toBe(false);
    // Natural lava source diagonally adjacent satisfies the rule.
    const sim2 = createSim();
    addNaturalSource(sim2, 1, 1, 'lava');
    const ok = sim2.placeStructure('turret', 2, 0, config);
    expect(ok.ok, ok.reason).toBe(true);
    // Engineered lava channel adjacent also works.
    const sim3 = createSim();
    addNaturalSource(sim3, 0, 3, 'lava');
    expect(sim3.placeTerrain('lava', 1, 3).ok).toBe(true);
    expect(sim3.placeStructure('turret', 2, 3, config).ok).toBe(true);
  });
});

describe('spring trap', () => {
  it('launches in a selected spring side direction and guarantees a trigger by the fifth crossing', () => {
    const sim = createSim();
    const placed = sim.placeStructure('trap', 4, 4, undefined, 'spring_trap', 2); // east only
    expect(placed.ok, placed.reason).toBe(true);
    const trap = sim.structures.get(placed.id!) as RoadwayStructure;
    expect(trap.trapType).toBe('spring_trap');
    expect(trap.springSides).toBe(2);
    startEmptyWave(sim);
    trap.springSinceLast = 4; // pity forces the next crossing to launch
    const victim = sim.spawnEnemyAt('scout', 4, 4)!;
    sim.drainEvents();
    sim.update(FIXED_DT);
    const evs = sim.drainEvents();
    const launch = evs.find((e) => e.type === 'springLaunch');
    expect(launch).toBeDefined();
    expect(launch && launch.type === 'springLaunch' && launch.side).toBe('east');
    expect(victim.x).toBeGreaterThan(5.2);
    expect(trap.springSinceLast).toBe(0);
    expect(trap.snaps).toBe(1);
    expect(trap.cooldown).toBeGreaterThan(1);

    // Side directions: N = +y, S = -y, W = -x.
    for (const [sides, axis, sign] of [
      [1, 'y', 1],
      [4, 'y', -1],
      [8, 'x', -1],
    ] as const) {
      const s2 = createSim();
      const p = s2.placeStructure('trap', 4, 4, undefined, 'spring_trap', sides);
      expect(p.ok).toBe(true);
      const t2 = s2.structures.get(p.id!) as RoadwayStructure;
      startEmptyWave(s2);
      t2.springSinceLast = 4;
      const e = s2.spawnEnemyAt('scout', 4, 4)!;
      s2.update(FIXED_DT);
      if (axis === 'x') expect((e.x - 4.5) * sign).toBeGreaterThan(0.4);
      else expect((e.y - 4.5) * sign).toBeGreaterThan(0.4);
    }
  });

  it('at least one spring launch occurs within five ground crossings and aircraft ignore it', () => {
    const sim = createSim();
    const placed = sim.placeStructure('trap', 4, 4, undefined, 'spring_trap', 15);
    const trap = sim.structures.get(placed.id!) as RoadwayStructure;
    startEmptyWave(sim);
    let launches = 0;
    for (let i = 0; i < 5; i++) {
      const e = sim.spawnEnemyAt('scout', 4, 4)!;
      e.frozenUntil = sim.time + 100;
      sim.update(FIXED_DT);
      launches += sim.drainEvents().filter((ev) => ev.type === 'springLaunch').length;
      // Keep the trap ready for the next crossing so the five-crossing guarantee is measured cleanly.
      trap.cooldown = 0;
      sim.enemies.delete(e.id);
    }
    expect(launches).toBeGreaterThanOrEqual(1);

    const airSim = createSim({ aircraftEnabled: true });
    const airTrapPlacement = airSim.placeStructure('trap', 4, 4, undefined, 'spring_trap', 15);
    const airTrap = airSim.structures.get(airTrapPlacement.id!) as RoadwayStructure;
    startEmptyWave(airSim);
    airTrap.springSinceLast = 4;
    const bomber = airSim.spawnEnemyAt('bomber', 4, 4)!;
    airSim.update(FIXED_DT);
    expect(bomber.alive).toBe(true);
    expect(airTrap.snaps).toBe(0);
  });

  it('sanitizes spring side masks through the network action boundary and persists them', () => {
    expect(sanitizeAction({ type: 'placeStructure', kind: 'trap', x: 1, y: 2, trapType: 'spring_trap', springSides: 5 })).toEqual({
      type: 'placeStructure', kind: 'trap', x: 1, y: 2, trapType: 'spring_trap', springSides: 5,
    });
    expect(sanitizeAction({ type: 'placeStructure', kind: 'trap', x: 1, y: 2, trapType: 'spring_trap', springSides: 0 })).toBeNull();
    expect(sanitizeAction({ type: 'placeStructure', kind: 'trap', x: 1, y: 2, trapType: 'spring_trap', springSides: 16 })).toBeNull();

    const sim = createSim();
    const p = sim.placeStructure('trap', 4, 4, undefined, 'spring_trap', 10);
    expect(p.ok).toBe(true);
    const restored = Simulation.fromSerialized(sim.serialize());
    const rt = restored.structures.get(p.id!) as RoadwayStructure;
    expect(rt.trapType).toBe('spring_trap');
    expect(rt.springSides).toBe(10);
    expect(rt.springSinceLast).toBe(0);
    expect(TRAP_ORDER).toContain('spring_trap');
    expect(TRAP_DEFS.spring_trap.name).toMatch(/Spring/i);
  });
});

describe('smarter enemy traffic', () => {
  it('lets fast vehicles overtake slow non-armoured traffic on open ground', () => {
    const sim = createSim();
    sim.wave = 101; // Tier 5: overtaking is guaranteed when a lane is open
    startEmptyWave(sim);
    const slow = sim.spawnEnemyAt('scout', 7, 0)!;
    slow.slowUntil = 999;
    slow.slowFactor = 0.18;
    const fast = sim.spawnEnemyAt('scout', 9, 0)!;
    expect(fast).not.toBeNull();
    let maxLateral = 0;
    for (let i = 0; i < 150; i++) {
      sim.update(FIXED_DT);
      maxLateral = Math.max(maxLateral, Math.abs(fast.y - slow.y));
    }
    expect(maxLateral).toBeGreaterThan(0.18);
    expect(fast.x).toBeLessThan(slow.x - 0.2);
  });

  it('has fast vehicles tuck in behind tanks as cover instead of overtaking them', () => {
    const withTank = createSim();
    withTank.wave = 101; // Tier 5: guaranteed cover discipline and maximum cover range
    startEmptyWave(withTank);
    const tank = withTank.spawnEnemyAt('tank', 7, 0)!;
    const tucked = withTank.spawnEnemyAt('scout', 9, 0)!;
    for (let i = 0; i < 90; i++) withTank.update(FIXED_DT);
    expect(tucked.x).toBeGreaterThan(tank.x);

    const solo = createSim();
    solo.wave = 101;
    startEmptyWave(solo);
    const freeScout = solo.spawnEnemyAt('scout', 9, 0)!;
    const tankOnly = solo.spawnEnemyAt('tank', 7, 5)!;
    for (let i = 0; i < 90; i++) solo.update(FIXED_DT);
    expect(freeScout.x).toBeLessThan(tucked.x - 0.15);
    void tankOnly;
  });
});

describe('wave-scaled enemy intelligence', () => {
  it('raises adaptive chance, escape power, reload and barricade cadence across five 25-wave tiers', () => {
    const tiers = [1, 26, 51, 76, 101].map((w) => enemyIntelligence(w));
    expect(tiers.map((t) => t.tier)).toEqual([1, 2, 3, 4, 5]);
    expect(tiers.map((t) => t.label)).toEqual(['Basic', 'Coordinated', 'Tactical', 'Predictive', 'Relentless']);
    // Tier boundaries span 25 waves each and stay stable inside them.
    expect(enemyIntelligence(25).tier).toBe(1);
    expect(enemyIntelligence(26).tier).toBe(2);
    expect(enemyIntelligence(50).tier).toBe(2);
    expect(enemyIntelligence(51).tier).toBe(3);
    expect(enemyIntelligence(75).tier).toBe(3);
    expect(enemyIntelligence(76).tier).toBe(4);
    expect(enemyIntelligence(100).tier).toBe(4);
    expect(enemyIntelligence(101).tier).toBe(5);
    for (let i = 1; i < tiers.length; i++) {
      const prev = tiers[i - 1];
      const cur = tiers[i];
      expect(cur.adaptiveChance).toBeGreaterThan(prev.adaptiveChance);
      expect(cur.smartChance).toBeGreaterThan(prev.smartChance);
      expect(cur.rocketReloadScale).toBeLessThan(prev.rocketReloadScale);
      expect(cur.escapeScale).toBeGreaterThan(prev.escapeScale);
      expect(cur.coverRange).toBeGreaterThan(prev.coverRange);
      expect(cur.groundingRadius).toBeGreaterThanOrEqual(prev.groundingRadius);
      expect(cur.groundingDuration).toBeGreaterThan(prev.groundingDuration);
      expect(cur.barricadeCooldown).toBeLessThan(prev.barricadeCooldown);
      expect(cur.barricadeCap).toBeGreaterThanOrEqual(prev.barricadeCap);
      expect(cur.overtakeEdge).toBeLessThan(prev.overtakeEdge);
    }
    expect(enemyIntelligence(0).wave).toBe(1);
    expect(enemyIntelligence(NaN).wave).toBe(1);
    expect(intelligenceSummaryText(enemyIntelligence(76))).toContain('Tier 4 Predictive');
    // The adaptive roll threshold itself rises with wave intelligence.
    const low = enemyIntelligence(2).adaptiveChance;
    const high = enemyIntelligence(101).adaptiveChance;
    const middle = (low + high) / 2;
    expect(rollEnemyAdaptive(seqRng([middle]), 2, false)).toBe(false);
    expect(rollEnemyAdaptive(seqRng([middle]), 101, false)).toBe(true);
    expect(enemyIntelligence(6).barricadeTier).toBe(2);
    expect(enemyIntelligence(11).barricadeTier).toBe(3);
    // Waves 1–5 are deliberately forgiving: tiny smart chance, low adaptation, slow barricade cadence.
    expect(enemyIntelligence(5).smartChance).toBeLessThanOrEqual(0.03);
    expect(enemyIntelligence(5).adaptiveChance).toBeLessThan(0.1);
    expect(enemyIntelligence(5).barricadeCooldown).toBeGreaterThan(11);
  });

  it('keeps early-wave traffic basic: wave 1 fast vehicles neither overtake nor use tank cover', () => {
    const sim = createSim();
    sim.wave = 1;
    startEmptyWave(sim);
    const slow = sim.spawnEnemyAt('scout', 7, 0)!;
    slow.slowUntil = 999;
    slow.slowFactor = 0.18;
    const fast = sim.spawnEnemyAt('scout', 9, 0)!;
    let maxLateral = 0;
    for (let i = 0; i < 150; i++) {
      sim.update(FIXED_DT);
      maxLateral = Math.max(maxLateral, Math.abs(fast.y - slow.y));
    }
    expect(maxLateral).toBeLessThan(0.05);

    // With a tank advancing nearby (but not physically blocking), a wave-1 scout ignores it as cover,
    // whereas a high-intelligence scout deliberately slows to stay tucked behind the armour.
    const advanceWithNearbyTank = (wave: number): number => {
      const s = createSim();
      s.wave = wave;
      startEmptyWave(s);
      s.spawnEnemyAt('tank', 7, 2);
      const scout = s.spawnEnemyAt('scout', 9, 0)!;
      for (let i = 0; i < 90; i++) s.update(FIXED_DT);
      return 9 - scout.x;
    };
    const lowAdvance = advanceWithNearbyTank(1);
    const highAdvance = advanceWithNearbyTank(101);
    expect(lowAdvance).toBeGreaterThan(highAdvance + 0.8);
  });

  it('uses rockets only to jet out of Black Holes, never as offensive fire, and scales escapes with tier', () => {
    const probe = (wave: number, type: 'scout' | 'swarm' | 'tank' = 'scout', startX = 5) => {
      const sim = createSim();
      sim.wave = wave;
      const bh = sim.placeDefense('blackhole', 3, 0);
      expect(bh.ok, bh.reason).toBe(true);
      const tower = sim.structures.get(bh.id!) as DefenseStructure;
      startEmptyWave(sim);
      const e = sim.spawnEnemyAt(type, startX, 0)!;
      e.adaptive = true;
      e.rocketCooldown = 0;
      e.frozenUntil = 100;
      const hp0 = tower.hp;
      sim.drainEvents();
      sim.update(FIXED_DT);
      const evs = sim.drainEvents();
      const startDist = Math.hypot(startX + 0.5 - 3.5, 0.5 - 0.5);
      return {
        escaped: evs.some((ev) => ev.type === 'rocketEscape'),
        // No offensive rocket event type exists any more; Black Hole Towers never lose HP to enemy rockets.
        towerDamage: hp0 - tower.hp,
        moved: Math.hypot(e.x - 3.5, e.y - 0.5) - startDist,
        cooldown: e.rocketCooldown ?? 0,
        events: evs.map((ev) => ev.type),
      };
    };
    const early = probe(1);
    expect(early.escaped).toBe(true);
    expect(early.towerDamage).toBe(0);
    expect(early.moved).toBeGreaterThan(2.5);
    expect(early.events.some((t) => /enemyRocket/i.test(t))).toBe(false);

    const late = probe(101);
    expect(late.escaped).toBe(true);
    expect(late.towerDamage).toBe(0);
    expect(late.moved).toBeGreaterThan(early.moved + 0.3);
    expect(late.cooldown).toBeLessThan(early.cooldown);

    // Lighter chassis jet farther and reload faster than heavy armour.
    const light = probe(1, 'swarm');
    const heavy = probe(1, 'tank');
    expect(light.moved).toBeGreaterThan(heavy.moved + 1.2);
    expect(light.cooldown).toBeLessThan(heavy.cooldown);

    // A high-speed escape burst that slams into a wall injures and dazes the vehicle.
    const crash = createSim();
    crash.wave = 101;
    const bh = crash.placeDefense('blackhole', 3, 0);
    expect(bh.ok, bh.reason).toBe(true);
    const wall = crash.placeStructure('wall', 6, 0);
    expect(wall.ok, wall.reason).toBe(true);
    startEmptyWave(crash);
    const runner = crash.spawnEnemyAt('scout', 4, 0)!;
    runner.rocketCooldown = 0;
    runner.frozenUntil = 100;
    const hp0 = runner.hp;
    const speedBefore = runner.speed;
    crash.drainEvents();
    crash.update(FIXED_DT);
    expect(runner.hp).toBeLessThan(hp0);
    expect(runner.dazedUntil ?? 0).toBeGreaterThan(crash.time);
    // Dazed: slower and dealing reduced outgoing damage.
    const simAny = crash as unknown as { speedFactor: (e: Enemy) => number; enemyOutgoingFactor: (e: Enemy) => number };
    expect(simAny.speedFactor(runner)).toBeLessThan(0.7);
    expect(simAny.enemyOutgoingFactor(runner)).toBe(0.5);
    expect(speedBefore).toBeGreaterThan(0);
  });

  it('grounds adaptive units from further away and for longer at higher intelligence tiers', () => {
    const probe = (wave: number, x: number): { grounded: boolean; duration: number } => {
      const sim = createSim();
      sim.wave = wave;
      const gate = sim.placeDefense('gate', 4, 0);
      expect(gate.ok, gate.reason).toBe(true);
      startEmptyWave(sim);
      const e = sim.spawnEnemyAt('scout', x, 0)!;
      e.adaptive = true;
      e.frozenUntil = 100;
      sim.update(FIXED_DT);
      const grounded = sim.drainEvents().some((ev) => ev.type === 'grounded');
      return { grounded, duration: (e.groundedUntil ?? 0) - sim.time };
    };
    // Tier 1 grounding radius is 1 cell; Tier 2 (wave 26) reaches 2 cells with a longer duration.
    expect(probe(1, 2).grounded).toBe(false);
    const late = probe(26, 2);
    expect(late.grounded).toBe(true);
    expect(late.duration).toBeGreaterThan(probe(1, 3).duration);
  });
});

describe('mutations and adaptive countermeasures', () => {
  it('rolls rare mutations early, guarantees baseline glows every 10 waves, chains up to 5 and never all types', () => {
    expect(rollEnemyMutations(seqRng([0.0, 0.5, 0.2, 0.3]), 1)).toEqual([]);
    expect(rollEnemyMutations(seqRng([0.0, 0.5, 0.2, 0.3]), 9)).toHaveLength(1);
    expect(rollEnemyMutations(seqRng([0.0, 0.02, 0.1, 0.2, 0.3]), 5)).toHaveLength(2);
    expect(rollEnemyMutations(seqRng([0.0, 0.001, 0.1, 0.2, 0.3]), 5)).toHaveLength(3);
    // Baseline: wave 10 guarantees 1, wave 20 guarantees 2, wave 50 caps at 5.
    expect(rollEnemyMutations(seqRng([0.99, 0.0]), 10)).toHaveLength(1);
    expect(rollEnemyMutations(seqRng([0.99, 0.0, 0.0]), 20)).toHaveLength(2);
    const w50 = rollEnemyMutations(seqRng([0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), 50);
    expect(w50).toHaveLength(MAX_MUTATIONS);
    const w100 = rollEnemyMutations(seqRng([0.0, 0.0, 0.0, 0.0, 0.0, 0.0]), 100);
    expect(w100).toHaveLength(5);
    for (const set of [w50, w100]) {
      expect(new Set(set).size).toBe(set.length);
      expect(set.length).toBeLessThan(MUTATION_ORDER.length);
    }
    expect(MUTATION_ORDER.length).toBeGreaterThan(MAX_MUTATIONS);
    expect(rollEnemyAdaptive(seqRng([0.0]), 1, false)).toBe(false);
    expect(rollEnemyAdaptive(seqRng([0.99]), 10, false)).toBe(false);
    expect(rollEnemyAdaptive(seqRng([0.0]), 10, false)).toBe(true);
    expect(rollEnemyAdaptive(seqRng([0.99]), 1, true)).toBe(true);
  });

  it('maps every tower family and static defence to a counterpart glow that blocks matching damage', () => {
    const weaponGlows = new Set(Object.values(WEAPONS).filter(Boolean).map((w) => mutationForWeaponFamily(w!.family)));
    for (const type of DEFENSE_ORDER) weaponGlows.add(mutationForDefenseType(type));
    expect([...weaponGlows].sort()).toEqual([...MUTATION_ORDER].sort());
    for (const id of MUTATION_ORDER) {
      expect(MUTATION_DEFS[id].color).toMatch(/^#[0-9a-f]{6}$/i);
    }
    const sim = createSim();
    const e = sim.spawnEnemyAt('scout', 4, 0)!;
    e.mutations = ['kinetic', 'flame'];
    sim.drainEvents();
    const hp0 = e.hp;
    expect(sim.applyDamage(e, 100, { armorPen: 1, modifierId: 'none', sourceName: 'Test', kind: 'kinetic', crit: false })).toBe(0);
    expect(sim.applyDamage(e, 100, { armorPen: 1, modifierId: 'none', sourceName: 'Test', kind: 'flame', crit: false })).toBe(0);
    expect(e.hp).toBe(hp0);
    expect(sim.drainEvents().filter((ev) => ev.type === 'immune').length).toBe(2);
    expect(sim.applyDamage(e, 50, { armorPen: 1, modifierId: 'none', sourceName: 'Test', kind: 'laser', crit: false })).toBeGreaterThan(0);
    expect(e.hp).toBeLessThan(hp0);
    // Flame immunity also prevents ignition/burn application.
    const e2 = sim.spawnEnemyAt('scout', 4, 1)!;
    e2.mutations = ['flame'];
    sim.applyDamage(e2, 10, { armorPen: 0, modifierId: 'incendiary', sourceName: 'Test', kind: 'kinetic', crit: false });
    expect(e2.burnUntil).toBe(0);
  });

  it('spawns baseline glows at wave 10 and gives each new boss an innate glow, adaptive trait and components', () => {
    const sim = createSim();
    sim.wave = 10;
    sim.startWave();
    for (let i = 0; i < 70; i++) sim.update(FIXED_DT);
    expect(sim.enemies.size).toBeGreaterThan(0);
    expect([...sim.enemies.values()].every((e) => (e.mutations?.length ?? 0) >= 1)).toBe(true);
    expect(sim.stats.mutationsSeen && Object.values(sim.stats.mutationsSeen).some((n) => n > 0)).toBe(true);

    const bossSim = createSim();
    bossSim.wave = 25;
    const spawn = (bossSim as unknown as { spawnEnemy: (type: string, gate: number) => Enemy | null }).spawnEnemy.bind(bossSim);
    const cases: Array<[string, string]> = [
      ['frost_warden', 'cryo'],
      ['dune_tyrant', 'flame'],
      ['skybreaker', 'plasma'],
    ];
    for (const [type, innate] of cases) {
      const boss = spawn(type, 0);
      expect(boss, type).not.toBeNull();
      expect(boss!.boss?.components.length).toBeGreaterThanOrEqual(4);
      expect(boss!.adaptive).toBe(true);
      expect(boss!.mutations).toContain(innate);
      expect(boss!.mutations!.length).toBeLessThanOrEqual(5);
      if (type === 'skybreaker') expect(boss!.air).toBe(true);
    }
  });

  it('jets vehicles out of Black Hole fields with rockets and never damages the tower', () => {
    const sim = createSim();
    const bh = sim.placeDefense('blackhole', 3, 0);
    expect(bh.ok, bh.reason).toBe(true);
    const tower = sim.structures.get(bh.id!) as DefenseStructure;
    startEmptyWave(sim);
    const scout = sim.spawnEnemyAt('scout', 5, 0)!;
    scout.adaptive = true;
    scout.rocketCooldown = 0;
    scout.frozenUntil = 100;
    const hp0 = tower.hp;
    const x0 = scout.x;
    sim.drainEvents();
    sim.update(FIXED_DT);
    const evs = sim.drainEvents();
    expect(evs.some((e) => e.type === 'rocketEscape')).toBe(true);
    expect(evs.some((e) => (e as { type: string }).type === 'enemyRocket')).toBe(false);
    expect(tower.hp).toBe(hp0);
    expect(scout.x).toBeGreaterThan(x0 + 0.5);
    expect(scout.rocketCooldown ?? 0).toBeGreaterThan(1);

    const compare = createSim();
    const bh2 = compare.placeDefense('blackhole', 3, 0);
    expect(bh2.ok).toBe(true);
    startEmptyWave(compare);
    const light = compare.spawnEnemyAt('swarm', 5, 0)!;
    const heavy = compare.spawnEnemyAt('tank', 5, 1)!;
    for (const e of [light, heavy]) {
      e.rocketCooldown = 0;
      e.frozenUntil = 100;
    }
    compare.update(FIXED_DT);
    const lightDist = Math.hypot(light.x - 3.5, light.y - 0.5);
    const heavyDist = Math.hypot(heavy.x - 3.5, heavy.y - 0.5);
    expect(lightDist).toBeGreaterThan(heavyDist + 1.0);
    expect((light.rocketCooldown ?? 99) < (heavy.rocketCooldown ?? 0)).toBe(true);
  });

  it('adaptive units ground themselves against Electrical Gates after the first shock', () => {
    const sim = createSim();
    const gate = sim.placeDefense('gate', 4, 0);
    expect(gate.ok, gate.reason).toBe(true);
    startEmptyWave(sim);
    const e = sim.spawnEnemyAt('scout', 3, 0)!;
    e.adaptive = true;
    e.frozenUntil = 100;
    sim.drainEvents();
    sim.update(FIXED_DT);
    expect(sim.drainEvents().some((ev) => ev.type === 'grounded')).toBe(true);
    expect((e.groundedUntil ?? 0) > sim.time).toBe(true);

    const hp0 = e.hp;
    // With grounding active, shock damage is roughly reduced to 15%.
    sim.applyDamage(e, 100, { armorPen: 1, modifierId: 'none', sourceName: 'Gate', kind: 'shock', crit: false });
    const groundedLoss = hp0 - e.hp;
    expect(groundedLoss).toBeLessThan(25);
    const e2 = sim.spawnEnemyAt('scout', 4, 2)!;
    e2.adaptive = true;
    const hpFresh = e2.hp;
    sim.applyDamage(e2, 100, { armorPen: 1, modifierId: 'none', sourceName: 'Gate', kind: 'shock', crit: false });
    expect(hpFresh - e2.hp).toBeGreaterThan(groundedLoss * 2);
  });
});

describe('enemy cover barricades', () => {
  it('deploys at critical moments with a cooldown and cap, and hardens on later waves', () => {
    const low = createSim();
    low.wave = 3;
    low.waveActive = true;
    const e1 = low.spawnEnemyAt('scout', 4, 0)!;
    const e2 = low.spawnEnemyAt('scout', 5, 1)!;
    for (const e of [e1, e2]) {
      e.frozenUntil = 100;
      e.slowUntil = 100;
      e.slowFactor = 0.01;
    }
    low.update(FIXED_DT);
    const lowWalls = [...low.structures.values()].filter((s): s is WallStructure => s.kind === 'wall' && Boolean(s.enemyBarricade));
    expect(lowWalls.length).toBe(1);
    expect(lowWalls[0].barricadeTier).toBe(1);
    // Cooldown: no immediate spam on the next tick.
    low.update(FIXED_DT);
    expect([...low.structures.values()].filter((s) => s.kind === 'wall' && s.enemyBarricade).length).toBe(1);
    // Cap over a long window at wave 3 (max 2 active) — still no spam.
    for (let i = 0; i < 60 * 40; i++) low.update(FIXED_DT);
    const lowCount = [...low.structures.values()].filter((s) => s.kind === 'wall' && s.enemyBarricade).length;
    expect(lowCount).toBeGreaterThanOrEqual(1);
    expect(lowCount).toBeLessThanOrEqual(2);

    const high = createSim();
    high.wave = 10;
    high.waveActive = true;
    const h1 = high.spawnEnemyAt('scout', 4, 0)!;
    const h2 = high.spawnEnemyAt('scout', 5, 1)!;
    for (const e of [h1, h2]) {
      e.frozenUntil = 100;
      e.slowUntil = 100;
      e.slowFactor = 0.01;
    }
    high.update(FIXED_DT);
    const highWall = [...high.structures.values()].find((s): s is WallStructure => s.kind === 'wall' && Boolean(s.enemyBarricade))!;
    expect(highWall.barricadeTier).toBe(2);
    expect(highWall.maxHp).toBeGreaterThan(lowWalls[0].maxHp);
    expect(highWall.armor!).toBeGreaterThan(lowWalls[0].armor!);
  });

  it('blocks line of sight and Black Hole pulls while remaining passable to enemy routing', () => {
    const sim = createSim();
    const wall = addBarricade(sim, 4, 4);
    expect(sim.hasLineOfSight(2.5, 4.5, 5.5, 4.5, 9999)).toBe(false);
    expect(sim.canPlace('wall', 4, 4).ok).toBe(false);
    expect(sim.computeEnemyRoute('scout', { x: 6, y: 4 }, 77, null)).not.toBeNull();
    expect(sim.sellStructure(wall.id).ok).toBe(false);
    expect(sim.upgradeWall(wall.id).ok).toBe(false);

    // Black hole directly behind a barricade cannot pull the enemy behind it.
    const bh = sim.placeDefense('blackhole', 2, 4);
    expect(bh.ok, bh.reason).toBe(true);
    startEmptyWave(sim);
    const shielded = sim.spawnEnemyAt('scout', 5, 4)!;
    shielded.rocketCooldown = 999;
    shielded.frozenUntil = 100;
    shielded.slowUntil = 100;
    shielded.slowFactor = 0.01;
    const sx = shielded.x;
    for (let i = 0; i < 40; i++) sim.update(FIXED_DT);
    expect(shielded.x).toBeGreaterThan(sx - 0.25);

    // Without a barricade the same setup is pulled toward the tower.
    const open = createSim();
    expect(open.placeDefense('blackhole', 2, 4).ok).toBe(true);
    startEmptyWave(open);
    const pulled = open.spawnEnemyAt('scout', 5, 4)!;
    pulled.rocketCooldown = 999;
    pulled.frozenUntil = 100;
    pulled.slowUntil = 100;
    pulled.slowFactor = 0.01;
    const px = pulled.x;
    for (let i = 0; i < 40; i++) open.update(FIXED_DT);
    expect(pulled.x).toBeLessThan(px - 0.8);
  });

  it('blocks turret line of sight: conventional turrets cannot target or fire through enemy cover', () => {
    const sim = createSim();
    const wall = addBarricade(sim, 4, 4, 400);
    const gun = sim.placeStructure('turret', 1, 4, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(gun.ok, gun.reason).toBe(true);
    const turret = sim.structures.get(gun.id!)!;
    startEmptyWave(sim);
    const hidden = sim.spawnEnemyAt('scout', 6, 4)!;
    hidden.slowUntil = 100;
    hidden.slowFactor = 0.01;
    hidden.frozenUntil = 100;
    sim.drainEvents();
    for (let i = 0; i < 90; i++) sim.update(FIXED_DT);
    if (turret.kind === 'turret') {
      expect(turret.shotsFired).toBe(0);
      expect(turret.targetId).toBeNull();
    }
    expect(hidden.hp).toBe(hidden.maxHp);
    // Once the barricade is gone (e.g. destroyed by a missile tower or aircraft), LOS and targeting resume.
    (sim as unknown as { removeStructure: (id: number) => void }).removeStructure(wall.id);
    sim.update(FIXED_DT);
    if (turret.kind === 'turret') expect(turret.targetId).toBe(hidden.id);
  });

  it('cannot be destroyed by conventional towers, but missile towers and aircraft break it', () => {
    // Conventional autocannon does nothing to enemy cover.
    const conv = createSim();
    const wallA = addBarricade(conv, 4, 4, 120);
    const gun = conv.placeStructure('turret', 1, 4, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(gun.ok, gun.reason).toBe(true);
    for (let i = 0; i < 90; i++) conv.update(FIXED_DT);
    expect(wallA.hp).toBe(120);

    // Ground missile tower (Rocket Battery) destroys the barricade.
    const missile = createSim();
    const wallB = addBarricade(missile, 4, 4, 80);
    const rocket = missile.placeStructure('turret', 1, 4, { frameId: 'sentry', weaponId: 'rocket_battery', modifierId: 'none', policy: 'closest' });
    expect(rocket.ok, rocket.reason).toBe(true);
    missile.drainEvents();
    for (let i = 0; i < 150 && missile.structures.has(wallB.id); i++) missile.update(FIXED_DT);
    expect(missile.structures.has(wallB.id)).toBe(false);
    expect(missile.drainEvents().some((e) => e.type === 'structureDestroyed' && e.by === 'missile')).toBe(true);

    // Player aircraft destroys the barricade.
    const air = createSim({ aircraftEnabled: true });
    const wallC = addBarricade(air, 4, 4, 70);
    const interceptor: PlayerAircraft = {
      id: air.allocId(),
      x: 2,
      y: 4,
      angle: 0,
      cooldown: 0,
      targetId: null,
      orbitAngle: 0,
      airbaseId: 1,
      kind: 'interceptor',
    };
    air.playerAircraft.push(interceptor);
    air.drainEvents();
    for (let i = 0; i < 150 && air.structures.has(wallC.id); i++) air.update(FIXED_DT);
    expect(air.structures.has(wallC.id)).toBe(false);
    expect(air.drainEvents().some((e) => e.type === 'structureDestroyed' && e.by === 'aircraft')).toBe(true);
  });
});

describe('boss archetypes and milestone waves', () => {
  it('adds rotating bosses from wave 10 and sends multiple high-end enemies every 25 waves', () => {
    const rules = makeRules({ aircraftEnabled: true });
    const counts = (wave: number): Record<string, number> => Object.fromEntries(planWave(wave, rules).entries.map((e) => [e.type, e.count]));
    const highEnd = (wave: number): number => planWave(wave, rules).entries.reduce((sum, e) => sum + (ENEMIES[e.type]?.boss ? e.count : 0), 0);
    for (const type of ['colossus', 'frost_warden', 'dune_tyrant', 'skybreaker']) {
      expect(ENEMIES[type]?.boss).toBeDefined();
      expect(ENEMIES[type].boss!.components.length).toBeGreaterThanOrEqual(4);
    }
    expect(counts(5)).toMatchObject({ colossus: 1 });
    expect(counts(5).frost_warden ?? 0).toBe(0);
    expect(counts(10).frost_warden).toBe(1);
    expect(counts(20).dune_tyrant).toBe(1);
    expect(counts(30).skybreaker).toBe(1);
    // Every 25th wave is a milestone with multiple high-end enemies.
    const w25 = counts(25);
    expect(w25.colossus).toBe(1);
    expect(w25.frost_warden).toBeGreaterThanOrEqual(1);
    expect(w25.dune_tyrant).toBeGreaterThanOrEqual(1);
    expect(w25.skybreaker).toBeGreaterThanOrEqual(1);
    expect(highEnd(25)).toBeGreaterThanOrEqual(4);
    expect(highEnd(50)).toBeGreaterThan(highEnd(25));
    for (const w of [5, 10, 15, 25, 35, 50, 75]) {
      expect(planWave(w, rules).boss).toBe(true);
      expect(counts(w).colossus).toBe(1);
    }
    const queue = buildSpawnQueue(25, rules);
    const bossTypes = new Set(queue.filter((q) => ENEMIES[q.type]?.boss).map((q) => q.type));
    expect(bossTypes).toEqual(new Set(['colossus', 'frost_warden', 'dune_tyrant', 'skybreaker']));
  });
});

describe('tower guide & combat analysis', () => {
  it('covers every turret, defence and trap with stats, usage, tutorial and mutation counterpart', () => {
    const guide = buildTowerGuide();
    const turrets = guide.sections.find((s) => s.id === 'turrets')!.entries;
    const defences = guide.sections.find((s) => s.id === 'defences')!.entries;
    const traps = guide.sections.find((s) => s.id === 'traps')!.entries;
    expect(turrets).toHaveLength(Object.values(WEAPONS).filter(Boolean).length);
    expect(defences).toHaveLength(DEFENSE_ORDER.length);
    expect(traps).toHaveLength(TRAP_ORDER.length);
    for (const entry of [...turrets, ...defences, ...traps]) {
      expect(entry.name.length).toBeGreaterThan(0);
      expect(entry.stats.length).toBeGreaterThanOrEqual(3);
      expect(entry.usage.length).toBeGreaterThan(0);
      expect(entry.tutorial.length).toBeGreaterThan(0);
      expect(entry.mutation.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(MUTATION_DEFS[entry.mutation.id]).toBeDefined();
    }
    expect(traps.some((t) => /spring/i.test(t.name))).toBe(true);
    const glows = guide.mechanics.find((m) => m.id === 'mutations')!.glows!;
    expect(glows).toHaveLength(MUTATION_ORDER.length);
    const intelligence = guide.mechanics.find((m) => m.id === 'intelligence');
    expect(intelligence).toBeDefined();
    expect(intelligence!.lines.join(' ')).toMatch(/25-wave|1–25|waves 1–25/i);
    expect(guide.mechanics.find((m) => m.id === 'research')).toBeDefined();
    const barricadeBlock = guide.mechanics.find((m) => m.id === 'barricades')!;
    expect(barricadeBlock.lines.join(' ')).not.toMatch(/spam|active cap|cooldown/i);
    expect(barricadeBlock.lines.join(' ')).toMatch(/deploy.*more often|intelligence/i);
    const adaptiveBlock = guide.mechanics.find((m) => m.id === 'adaptive')!;
    expect(adaptiveBlock.lines.join(' ')).toMatch(/never fire rockets at Black Hole Towers/i);
    for (const topic of ['mutations', 'adaptive-enemies', 'enemy-barricade', 'bosses', 'enemy-intelligence', 'research', 'deposits', 'missiles']) {
      expect(GUIDE_BY_ID[topic]).toBeDefined();
    }
    expect(GUIDE_BY_ID['enemy-intelligence'].summary).toMatch(/1–25.*26–50.*51–75.*76–100.*101\+/s);
    expect(GUIDE_BY_ID['enemy-barricade'].how.join(' ')).not.toMatch(/spam/i);
  });

  it('tracks per-tower kills and reports tower makeup percentages plus anti-glow exposure', () => {
    const sim = createSim();
    const turretRes = sim.placeStructure('turret', 2, 0, { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    expect(turretRes.ok, turretRes.reason).toBe(true);
    const turret = sim.structures.get(turretRes.id!)!;
    const victim = sim.spawnEnemyAt('swarm', 4, 0)!;
    sim.applyDamage(victim, 99999, { armorPen: 1, modifierId: 'none', sourceName: 'Autocannon', sourceId: turret.id, kind: 'kinetic', crit: false });
    expect(turret.kind).toBe('turret');
    if (turret.kind === 'turret') expect(turret.kills).toBe(1);

    const secondTurret = sim.placeStructure('turret', 2, 3, { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' });
    expect(secondTurret.ok, secondTurret.reason).toBe(true);
    sim.stats.mutationsSeen = { flame: 3, kinetic: 1 };
    sim.stats.adaptiveSeen = 2;
    const mutated = sim.spawnEnemyAt('scout', 4, 0)!;
    mutated.mutations = ['flame', 'cryo'];
    mutated.adaptive = true;

    const analysis = buildCombatAnalysis(sim);
    expect(analysis.totalTowers).toBe(2);
    expect(analysis.towerMakeup).toHaveLength(2);
    const autocannon = analysis.towerMakeup.find((t) => /autocannon/i.test(t.name))!;
    const flamer = analysis.towerMakeup.find((t) => /flamethrower/i.test(t.name))!;
    expect(autocannon.kills).toBe(1);
    expect(autocannon.killPct).toBe(100);
    expect(autocannon.damagePct).toBe(100);
    expect(autocannon.counterpart).toMatch(/kinetic/i);
    expect(flamer.damagePct).toBe(0);
    expect(flamer.countPct).toBe(50);
    const flameGlow = analysis.enemyGlows.find((g) => g.id === 'flame')!;
    expect(flameGlow.count).toBeGreaterThanOrEqual(3);
    expect(flameGlow.activeCount).toBe(1);
    expect(flameGlow.blocks.join(' ')).toMatch(/Flamethrower/i);
    expect(flameGlow.blocks.join(' ')).toMatch(/Lava Coater/i);
    expect(analysis.enemyGlows.find((g) => g.id === 'cryo')?.count).toBe(1);
    expect(analysis.enemyGlows.find((g) => g.id === 'kinetic')?.blocks.join(' ')).toMatch(/Autocannon/i);
    expect(analysis.enemyGlows.reduce((sum, g) => sum + g.count, 0)).toBe(analysis.mutationInstances);
    expect(analysis.adaptiveSeen).toBe(2);
    expect(analysis.adaptiveActive).toBe(1);
  });
});
