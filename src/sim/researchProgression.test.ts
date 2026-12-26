import { beforeEach, describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import {
  MINER_MAX_LEVEL,
  MINER_MAX_PRESTIGE,
  TRAP_DEFS,
  TRAP_ORDER,
  WEAPONS,
  minerPrestigeCost,
  minerPrestigeMultiplier,
  minerUpgradeCost,
  minerWaveMultiplier,
  minerYieldPerSec,
} from './content';
import { AMMUNITION, DEFENSE_ORDER, ammoTrialCost } from './arsenal';
import {
  ammoFeature,
  defenseFeature,
  getFeatureStageMap,
  getUnlockedFeatures,
  structureFeature,
  terrainFeature,
  trapFeature,
  weaponFeature,
} from '../Game/Progression/researchUnlocks';
import { FIELD_RESEARCH_NODES, fieldResearchNode, validateFieldResearchUnlock } from '../Game/Progression/fieldResearch';
import { researchManager } from '../Game/Progression/ResearchService';
import {
  awardExperience,
  getPlayerProfile,
  getProgressionRecord,
  replaceProgressionForTests,
} from '../Game/Progression/profileService';
import { createInitialRecord, normalizeProgressionRecord } from '../Game/Progression/progressionState';
import {
  MISSILE_SILO_MAX_LEVEL,
  missileDamagePerHit,
  missileStockCap,
  resolveMissileVolley,
  samStockCap,
} from './missiles';
import { sanitizeAction } from '../multiplayer/actions';
import { cellKey } from './world';
import type { GameRules, MinerStructure, Structure, TurretConfig, WallStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'research-test',
    presetName: 'Research Test',
    startingCredits: 100000,
    baseHealth: 50000,
    totalWaves: 0,
    aircraftEnabled: true,
    enemyScaling: 1,
    seed: 24680,
    ...over,
  };
}

function createSim(over: Partial<GameRules> = {}): Simulation {
  const sim = new Simulation(makeRules(over));
  const res = sim.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  return sim;
}

const AUTOCANNON: TurretConfig = { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' };

function findDepositCell(sim: Simulation): { x: number; y: number } {
  for (const dep of sim.world.deposits.values()) {
    for (const c of dep.cells) {
      if (!sim.world.isExplored(c.x, c.y)) continue;
      if (sim.canPlace('miner', c.x, c.y).ok) return { x: c.x, y: c.y };
    }
  }
  throw new Error('No explored deposit cell found');
}

function findFreeCell(sim: Simulation): { x: number; y: number } {
  for (let r = 0; r < 30; r++) {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (!sim.world.isExplored(x, y)) continue;
        if (sim.occupancy.has(cellKey(x, y))) continue;
        if (sim.world.depositAt(x, y) || sim.world.obstacleAt(x, y)) continue;
        if (sim.world.terrainAt(x, y) === 2) continue;
        if (sim.terrainBlocks.has(cellKey(x, y))) continue;
        return { x, y };
      }
    }
  }
  throw new Error('No free cell found');
}

function findPlaceableCell(sim: Simulation, kind: 'wall' | 'turret', config?: TurretConfig): { x: number; y: number } {
  for (let r = 1; r < 30; r++) {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (!sim.world.isExplored(x, y)) continue;
        if (sim.canPlace(kind, x, y, config).ok) return { x, y };
      }
    }
  }
  throw new Error(`No placeable ${kind} cell found`);
}

function addMiner(sim: Simulation, ownerId: string, teamId: string | null, x: number, y: number, hp = 220): MinerStructure {
  const miner: MinerStructure = {
    id: sim.allocId(),
    kind: 'miner',
    x,
    y,
    w: 1,
    h: 1,
    hp,
    maxHp: hp,
    level: 0,
    prestige: 0,
    depositId: 'test-deposit',
    totalCost: 200,
    ownerId,
    ...(teamId ? { teamId } : {}),
  };
  sim.structures.set(miner.id, miner);
  sim.occupancy.set(cellKey(x, y), miner.id);
  sim.gridVersion++;
  return miner;
}

function addDummyWall(sim: Simulation, ownerId: string, teamId: string | null, x: number, y: number): WallStructure {
  const wall: WallStructure = {
    id: sim.allocId(),
    kind: 'wall',
    x,
    y,
    w: 1,
    h: 1,
    hp: 500,
    maxHp: 500,
    level: 0,
    armor: 0.2,
    totalCost: 40,
    ownerId,
    ...(teamId ? { teamId } : {}),
  };
  sim.structures.set(wall.id, wall);
  sim.occupancy.set(cellKey(x, y), wall.id);
  sim.gridVersion++;
  return wall;
}

function pvpSim(): Simulation {
  const sim = new Simulation(makeRules({ aircraftEnabled: false }));
  sim.setupMultiplayerMode('pvp', [{ id: 'alpha', name: 'Alpha' }, { id: 'beta', name: 'Beta' }]);
  sim.wallets.alpha = 100000;
  sim.wallets.beta = 100000;
  sim.setActivePlayer('alpha');
  return sim;
}

beforeEach(() => {
  replaceProgressionForTests(createInitialRecord(1_700_000_000_000));
});

describe('research unlock catalog', () => {
  it('gates every weapon except base Autocannon, every ammo type except standard, traps, defences and support structures behind a research stage', () => {
    const gates = getFeatureStageMap();
    for (const weapon of Object.values(WEAPONS)) {
      if (!weapon) continue;
      if (weapon.id.replace(/^core:/, '') === 'autocannon') {
        expect(gates.has(weaponFeature(weapon.id))).toBe(false);
      } else {
        expect(gates.has(weaponFeature(weapon.id)), `weapon ${weapon.id}`).toBe(true);
      }
    }
    for (const id of Object.keys(AMMUNITION)) {
      if (id === 'standard') expect(gates.has(ammoFeature(id))).toBe(false);
      else expect(gates.has(ammoFeature(id)), `ammo ${id}`).toBe(true);
    }
    for (const trap of TRAP_ORDER) expect(gates.has(trapFeature(trap)), `trap ${trap}`).toBe(true);
    for (const defense of DEFENSE_ORDER) expect(gates.has(defenseFeature(defense)), `defence ${defense}`).toBe(true);
    for (const kind of ['wall', 'airbase', 'runway', 'miner', 'teleporter', 'receiver'] as const) {
      expect(gates.has(structureFeature(kind)), `structure ${kind}`).toBe(true);
    }
    // Natural terrain, baseline ammunition and the Autocannon are always unlocked by default.
    const defaults = getUnlockedFeatures([]);
    expect(defaults.has(terrainFeature('water'))).toBe(true);
    expect(defaults.has(terrainFeature('lava'))).toBe(true);
    expect(defaults.has(ammoFeature('standard'))).toBe(true);
    expect(defaults.has(weaponFeature('autocannon'))).toBe(true);
    expect(gates.has(terrainFeature('water'))).toBe(false);
    expect(gates.has(terrainFeature('lava'))).toBe(false);
    expect(defaults.has(structureFeature('miner'))).toBe(false);
    expect(defaults.has(weaponFeature('flamethrower'))).toBe(false);

    // Every unlock stage costs at least 2 RP and has a readable unlock label; ammo branches off towers.
    for (const [feature, stage] of gates) {
      expect(stage.unlocks, feature).toContain(feature);
      expect(stage.cost, `${feature} cost`).toBeGreaterThanOrEqual(2);
      expect(researchManager.getUnlockLabels(stage).length).toBeGreaterThan(0);
    }
    // Prerequisites form a valid acyclic graph with no missing references.
    expect(researchManager.getUnavailableStageIds()).toEqual([]);
    // Ordered progression: advanced weapons require earlier unlocks, and ammo branches from tower unlocks.
    expect(researchManager.getStage('core:unlock-lava_coater')?.prerequisites).toContain('core:unlock-flamethrower');
    expect(researchManager.getStage('core:unlock-ammo-high_explosive')?.prerequisites).toContain('core:unlock-ammo-incendiary');
    expect(researchManager.getStage('core:unlock-ammo-cryo_rounds')?.prerequisites).toContain('core:unlock-cryo_emitter');
    expect(researchManager.getStage('core:unlock-ammo-plasma')?.prerequisites).toContain('core:unlock-pulse_laser');
    expect(researchManager.getStage('core:unlock-ammo-void')?.prerequisites).toContain('core:unlock-ammo-plasma');
    expect(TRAP_ORDER.length).toBeGreaterThanOrEqual(5);
    expect(TRAP_DEFS.spring_trap.name).toMatch(/Spring/i);
  });

  it('persists battle research grants to the profile with prerequisite checks without awarding unlock XP', () => {
    // Prerequisite enforcement: Lava Coater needs Flamethrower first.
    expect(researchManager.grantUnlocked('core:unlock-lava_coater').ok).toBe(false);
    expect(researchManager.grantUnlocked('core:unlock-flamethrower').ok).toBe(true);
    expect(getPlayerProfile().unlockedResearch).toContain('core:unlock-flamethrower');
    expect(researchManager.getStageState('core:unlock-flamethrower').state).toBe('unlocked');
    expect(researchManager.getUnlockedFeatureSet().has(weaponFeature('flamethrower'))).toBe(true);
    expect(researchManager.grantUnlocked('core:unlock-flamethrower').ok).toBe(false); // duplicate
    // Research no longer feeds XP; levels come only from play.
    expect(getPlayerProfile().totalExperienceEarned).toBe(0);
    expect(researchManager.grantUnlocked('core:unlock-lava_coater').ok).toBe(true);
    // The unlock list survives serialisation/normalisation as a new session would load it.
    const snapshot = JSON.parse(JSON.stringify(getProgressionRecord()));
    const reloaded = normalizeProgressionRecord(snapshot);
    expect(reloaded.profile.unlockedResearch).toEqual(expect.arrayContaining(['core:unlock-flamethrower', 'core:unlock-lava_coater']));
    expect(getUnlockedFeatures(reloaded.profile.unlockedResearch).has(weaponFeature('lava_coater'))).toBe(true);

    // Menu / in-game permanent RP path uses profile Research Points and costs more than 1 per node.
    replaceProgressionForTests(createInitialRecord(1_700_000_000_000));
    awardExperience({ source: 'test', amount: 2140, reason: 'Five levels for RP research' });
    expect(getPlayerProfile().level).toBe(5);
    expect(getPlayerProfile().researchPoints).toBe(5);
    expect(researchManager.unlock('core:unlock-flamethrower').ok).toBe(true); // 2 RP
    expect(getPlayerProfile().researchPoints).toBe(3);
    expect(researchManager.unlock('core:unlock-lava_coater').ok).toBe(true); // 3 RP
    expect(getPlayerProfile().researchPoints).toBe(0);
    expect(researchManager.getUnlockedFeatureSet().has(weaponFeature('lava_coater'))).toBe(true);
  });
});

describe('simulation research gating and in-battle purchasing', () => {
  it('keeps Autocannon and natural terrain unlocked, locks everything else for a fresh profile, and applies permanent RP stages without credit costs', () => {
    const sim = createSim();
    sim.setPlayerResearchStages(null, []);
    sim.credits = 100000;
    const PULSE: TurretConfig = { ...AUTOCANNON, weaponId: 'pulse_laser' };
    // Autocannon is base-unlocked and placeable immediately.
    const autoCell = findPlaceableCell(sim, 'turret', AUTOCANNON);
    expect(sim.canPlace('turret', autoCell.x, autoCell.y, AUTOCANNON).ok).toBe(true);
    // Everything else gated is locked.
    const lockedChecks = [
      sim.canPlace('turret', 2, 0, PULSE),
      sim.canPlace('wall', 2, 0),
      sim.canPlace('miner', 2, 0),
      sim.canPlace('runway', 2, 0),
      sim.canPlace('airbase', 2, 0),
      sim.canPlace('teleporter', 2, 0),
      sim.canPlace('receiver', 2, 0),
      sim.canPlace('roadway', 3, 0),
      sim.canPlace('trap', 3, 0, undefined, 'tar_pit'),
      sim.canPlaceDefense('radiation', 2, 0),
    ];
    for (const check of lockedChecks) {
      expect(check.ok).toBe(false);
      expect(check.reason).toMatch(/Locked — research/i);
    }
    // Terrains are natural and remain unlocked; only the terrain-specific rules apply.
    expect(sim.isFeatureUnlocked(terrainFeature('water'))).toBe(true);
    expect(sim.isFeatureUnlocked(terrainFeature('lava'))).toBe(true);
    expect(sim.isFeatureUnlocked(ammoFeature('standard'))).toBe(true);
    expect(sim.isAmmoAvailable('tracer')).toBe(false);
    expect(sim.canPlaceTerrain('water', 20, 20).reason ?? '').not.toMatch(/Locked/);
    expect(sim.placeTerrain('water', 20, 20).reason ?? '').not.toMatch(/Locked/);
    // Permanent research stages add to the simulation unlock set with no in-match credit charge.
    const creditsBefore = sim.credits;
    sim.drainEvents();
    const pulseUnlock = sim.unlockResearchStage('core:unlock-pulse_laser');
    expect(pulseUnlock.ok, pulseUnlock.reason).toBe(true);
    expect(sim.credits).toBe(creditsBefore);
    expect(sim.drainEvents().some((ev) => ev.type === 'researchUnlock' && ev.stageId === 'core:unlock-pulse_laser')).toBe(true);
    expect(sim.unlockResearchStage('core:unlock-pulse_laser').ok).toBe(false);
    // Now Pulse Laser can be placed; other towers stay locked.
    expect(findPlaceableCell(sim, 'turret', PULSE)).toBeDefined();
    expect(sim.canPlace('turret', 2, 0, { ...AUTOCANNON, weaponId: 'rocket_battery' }).reason).toMatch(/Locked/);
    // Ordered prerequisites are enforced by the simulation itself.
    const skip = sim.unlockResearchStage('core:unlock-lava_coater');
    expect(skip.ok).toBe(false);
    expect(skip.reason).toMatch(/Requires.*Flamethrower/i);
    expect(sim.unlockResearchStage('core:unlock-flamethrower').ok).toBe(true);
    expect(sim.unlockResearchStage('core:unlock-lava_coater').ok).toBe(true);
    expect(sim.isFeatureUnlocked(weaponFeature('lava_coater'))).toBe(true);
    // Research state survives save serialisation.
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    expect(restored.isFeatureUnlocked(weaponFeature('autocannon'))).toBe(true);
    expect(restored.isFeatureUnlocked(weaponFeature('lava_coater'))).toBe(true);
    expect(restored.isFeatureUnlocked(weaponFeature('railcannon'))).toBe(false);
    // Legacy/unconfigured simulations keep all-unlocked behaviour for saves and tests.
    const sandbox = createSim();
    expect(sandbox.canPlace('turret', 2, 0, AUTOCANNON).ok).toBe(true);
  });

  it('gates wall mounts, turrets and ammunition per player, including per-game credit ammo trials', () => {
    const sim = pvpSim();
    sim.setPlayerResearchStages('alpha', ['core:unlock-wall', 'core:unlock-ammo-tracer']);
    sim.setPlayerResearchStages('beta', ['core:unlock-wall']);
    const cell = findPlaceableCell(sim, 'wall');
    sim.setActivePlayer('alpha');
    const wall = sim.placeStructure('wall', cell.x, cell.y);
    expect(wall.ok, wall.reason).toBe(true);
    expect(sim.upgradeWall(wall.id!).ok).toBe(true);
    // Alpha can mount base Autocannon and equip permanently researched Tracer; rocket battery is still locked.
    expect(sim.mountWallWeapon(wall.id!, AUTOCANNON).ok).toBe(true);
    expect(sim.setTurretAmmo(wall.id!, 'tracer').ok).toBe(true);
    expect(sim.isAmmoAvailable('tracer')).toBe(true);
    expect(sim.isAmmoAvailable('incendiary')).toBe(false);
    const cell2 = findPlaceableCell(sim, 'wall');
    const wall2 = sim.placeStructure('wall', cell2.x, cell2.y);
    expect(wall2.ok, wall2.reason).toBe(true);
    expect(sim.upgradeWall(wall2.id!).ok).toBe(true);
    const rocketMount = sim.mountWallWeapon(wall2.id!, { ...AUTOCANNON, weaponId: 'rocket_battery' });
    expect(rocketMount.ok).toBe(false);
    expect(rocketMount.reason).toMatch(/Locked/);

    // Beta gets base Autocannon (default unlock) but not Pulse Laser or Alpha's Tracer research.
    sim.setActivePlayer('beta');
    expect(sim.isFeatureUnlocked(weaponFeature('autocannon'))).toBe(true);
    const betaCell = findPlaceableCell(sim, 'turret', AUTOCANNON);
    expect(sim.canPlace('turret', betaCell.x, betaCell.y, AUTOCANNON).ok).toBe(true);
    expect(sim.isAmmoAvailable('tracer')).toBe(false);
    const placedBeta = sim.placeStructure('turret', betaCell.x, betaCell.y, AUTOCANNON);
    expect(placedBeta.ok, placedBeta.reason).toBe(true);
    expect(sim.setTurretAmmo(placedBeta.id!, 'tracer').reason).toMatch(/Locked/);

    // Beta trials Tracer for this game only with credits; Alpha's trial list never changes.
    const betaCredits = sim.walletOf('beta');
    const cost = ammoTrialCost('tracer');
    expect(cost).toBeGreaterThan(0);
    const trial = sim.unlockAmmoTrial('tracer');
    expect(trial.ok, trial.reason).toBe(true);
    expect(trial.cost).toBe(cost);
    expect(sim.walletOf('beta')).toBe(betaCredits - cost);
    expect(sim.getTrialAmmo('beta')).toEqual(['tracer']);
    expect(sim.getTrialAmmo('alpha')).toEqual([]);
    expect(sim.unlockAmmoTrial('tracer').ok).toBe(false); // already trialed this game
    expect(sim.setTurretAmmo(placedBeta.id!, 'tracer').ok).toBe(true);
    expect(sim.getTurretAmmoInfo(placedBeta.id!)?.unlocked).toContain('tracer');
    // Trial state survives save/load, but a brand-new game starts without it.
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    restored.setActivePlayer('beta');
    expect(restored.getTrialAmmo('beta')).toEqual(['tracer']);
    const fresh = pvpSim();
    fresh.setPlayerResearchStages('beta', ['core:unlock-wall']);
    fresh.setActivePlayer('beta');
    expect(fresh.getTrialAmmo('beta')).toEqual([]);
    expect(fresh.isAmmoAvailable('tracer')).toBe(false);
  });
});

describe('Field Research (per-game temporary tree) and boss-wave points', () => {
  const finishCurrentWave = (sim: Simulation): void => {
    (sim as unknown as { finishWave(): void }).finishWave();
  };

  it('defines a temporary field tree whose nodes all cost more than 1 Field RP', () => {
    expect(FIELD_RESEARCH_NODES.length).toBeGreaterThanOrEqual(12);
    for (const node of FIELD_RESEARCH_NODES) {
      expect(node.cost).toBeGreaterThanOrEqual(2);
      expect(node.description.length).toBeGreaterThan(0);
      for (const pre of node.prerequisites) expect(fieldResearchNode(pre)).toBeDefined();
      // Prerequisites are either empty or point at an earlier node in the same branch.
      for (const pre of node.prerequisites) {
        const parent = fieldResearchNode(pre)!;
        expect(parent.branch).toBe(node.branch);
      }
    }
    expect(fieldResearchNode('missing-node')).toBeUndefined();
    const locked = validateFieldResearchUnlock('field-damage-2', new Set(), 10);
    expect(locked.ok).toBe(false);
    expect(locked.reason).toMatch(/Requires|prerequisite/i);
    const poor = validateFieldResearchUnlock('field-damage-1', new Set(), 1);
    expect(poor.ok).toBe(false);
    expect(poor.reason).toMatch(/Field RP/i);
    const ok = validateFieldResearchUnlock('field-damage-1', new Set(), 2);
    expect(ok).toMatchObject({ ok: true, cost: 2 });
  });

  it('awards exactly 1 Field RP only on boss waves, enforces costs, applies turret bonuses and resets next game', () => {
    const sim = createSim();
    sim.credits = 100000;
    const cell = findPlaceableCell(sim, 'turret', AUTOCANNON);
    const placed = sim.placeStructure('turret', cell.x, cell.y, AUTOCANNON);
    expect(placed.ok, placed.reason).toBe(true);
    const turret = sim.structures.get(placed.id!) as Extract<Structure, { kind: 'turret' }>;
    const baseDamage = sim.getTurretStats(turret).damage;
    const baseRate = sim.getTurretStats(turret).fireRate;
    const baseRange = sim.getTurretStats(turret).range;
    sim.drainEvents();

    // Wave 5 is a boss wave: clearing it awards exactly 1 Field RP.
    sim.wave = 5;
    expect(sim.startWave().ok).toBe(true);
    finishCurrentWave(sim);
    expect(sim.getFieldResearchState()).toEqual({ points: 1, nodes: [] });
    const bossEvents = sim.drainEvents().filter((ev) => ev.type === 'fieldResearchPoint');
    expect(bossEvents).toHaveLength(1);
    expect(bossEvents[0]).toMatchObject({ amount: 1, total: 1, wave: 5 });

    // Non-boss wave 6 awards nothing.
    expect(sim.wave).toBe(6);
    expect(sim.startWave().ok).toBe(true);
    finishCurrentWave(sim);
    expect(sim.getFieldResearchState().points).toBe(1);
    expect(sim.drainEvents().some((ev) => ev.type === 'fieldResearchPoint')).toBe(false);

    // A 2-cost node cannot be bought with 1 Field RP.
    const poor = sim.unlockFieldResearch('field-damage-1');
    expect(poor.ok).toBe(false);
    expect(poor.reason).toMatch(/Field RP/i);
    expect(sim.unlockFieldResearch('field-rate-1').ok).toBe(false);

    // Second boss wave (wave 10) brings the total to 2 Field RP.
    sim.wave = 10;
    expect(sim.startWave().ok).toBe(true);
    finishCurrentWave(sim);
    expect(sim.getFieldResearchState().points).toBe(2);
    sim.drainEvents();

    const bough = sim.unlockFieldResearch('field-damage-1');
    expect(bough.ok, bough.reason).toBe(true);
    expect(bough).toMatchObject({ cost: 2, points: 0, name: 'Calibrated Rounds I' });
    expect(sim.getFieldResearchState()).toEqual({ points: 0, nodes: ['field-damage-1'] });
    expect(sim.drainEvents().some((ev) => ev.type === 'fieldResearchUnlock' && ev.nodeId === 'field-damage-1')).toBe(true);
    // Duplicate and unaffordable purchases are rejected.
    expect(sim.unlockFieldResearch('field-damage-1').ok).toBe(false);
    expect(sim.unlockFieldResearch('field-rate-1').ok).toBe(false);

    // The unlocked node immediately improves existing turrets (+6% damage).
    const stats = sim.getTurretStats(turret);
    expect(stats.damage).toBeCloseTo(baseDamage * 1.06, 5);
    expect(stats.fireRate).toBeCloseTo(baseRate, 5);
    expect(stats.range).toBeCloseTo(baseRange, 5);

    // Field state survives saving/loading the same game...
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    expect(restored.getFieldResearchState()).toEqual({ points: 0, nodes: ['field-damage-1'] });
    // ...but every new game resets field nodes and points while keeping permanent research.
    const nextGame = createSim();
    nextGame.setPlayerResearchStages(null, ['core:unlock-pulse_laser']);
    expect(nextGame.getFieldResearchState()).toEqual({ points: 0, nodes: [] });
    expect(nextGame.isFeatureUnlocked(weaponFeature('pulse_laser'))).toBe(true);
  });

  it('keeps Field Research per player in versus matches and sanitizes the new actions', () => {
    const sim = pvpSim();
    // Two boss waves award 2 Field RP to each living participant.
    for (const wave of [5, 10]) {
      sim.wave = wave;
      expect(sim.startWave().ok).toBe(true);
      finishCurrentWave(sim);
    }
    expect(sim.getFieldResearchState('alpha')).toEqual({ points: 2, nodes: [] });
    expect(sim.getFieldResearchState('beta')).toEqual({ points: 2, nodes: [] });
    sim.setActivePlayer('alpha');
    expect(sim.unlockFieldResearch('field-repair-1').ok).toBe(true);
    expect(sim.getFieldResearchState('alpha')).toEqual({ points: 0, nodes: ['field-repair-1'] });
    expect(sim.getFieldResearchState('beta')).toEqual({ points: 2, nodes: [] });

    expect(sanitizeAction({ type: 'unlockResearch', stageId: 'core:unlock-cryo_emitter' })).toEqual({ type: 'unlockResearch', stageId: 'core:unlock-cryo_emitter' });
    expect(sanitizeAction({ type: 'unlockResearch', stageId: 'community:mod-pack:unlock-ammo-high_explosive' })).toEqual({ type: 'unlockResearch', stageId: 'community:mod-pack:unlock-ammo-high_explosive' });
    expect(sanitizeAction({ type: 'unlockResearch', stageId: 'missing-namespace' })).toBeNull();
    expect(sanitizeAction({ type: 'unlockFieldResearch', nodeId: 'field-damage-1' })).toEqual({ type: 'unlockFieldResearch', nodeId: 'field-damage-1' });
    expect(sanitizeAction({ type: 'unlockFieldResearch', nodeId: '../bad id' })).toBeNull();
    expect(sanitizeAction({ type: 'unlockAmmoTrial', ammoId: 'tracer' })).toEqual({ type: 'unlockAmmoTrial', ammoId: 'tracer' });
    expect(sanitizeAction({ type: 'unlockAmmoTrial', ammoId: '' })).toBeNull();
  });
});

describe('resource miner prestige and wave-scaled yield', () => {
  it('promotes a max-level miner through five prestige tiers, multiplying yield far beyond £5/s', () => {
    expect(minerYieldPerSec(0, 0, 1)).toBe(2);
    expect(minerYieldPerSec(MINER_MAX_LEVEL, 0, 1)).toBeCloseTo(5.2, 5);
    expect(minerPrestigeMultiplier(0)).toBe(1);
    expect(minerPrestigeMultiplier(1)).toBeCloseTo(1.6, 5);
    expect(minerPrestigeMultiplier(5)).toBeCloseTo(4, 5);
    expect(minerWaveMultiplier(1)).toBe(1);
    expect(minerWaveMultiplier(10)).toBeCloseTo(1.405, 5);
    expect(minerWaveMultiplier(35)).toBe(2.5);
    expect(minerWaveMultiplier(999)).toBe(2.5);
    // Prestige curve: far beyond the old £5.2/s ceiling, but wave-capped.
    expect(minerYieldPerSec(MINER_MAX_LEVEL, 5, 1)).toBeCloseTo(20.8, 5);
    expect(minerYieldPerSec(MINER_MAX_LEVEL, 5, 35)).toBeCloseTo(52, 5);
    expect(minerYieldPerSec(MINER_MAX_LEVEL, 5, 100)).toBeCloseTo(52, 5);
    expect(minerUpgradeCost(0, 1)).toBe(Math.round(160 * 1.75));
    expect(minerPrestigeCost(3, 0)).toBeNull();
    expect(minerPrestigeCost(MINER_MAX_LEVEL, 0)).toBe(500);
    expect(minerPrestigeCost(MINER_MAX_LEVEL, MINER_MAX_PRESTIGE)).toBeNull();

    const sim = createSim();
    sim.credits = 10_000_000;
    const cell = findDepositCell(sim);
    const placed = sim.placeStructure('miner', cell.x, cell.y);
    expect(placed.ok, placed.reason).toBe(true);
    const miner = sim.structures.get(placed.id!) as MinerStructure;
    // Prestige is locked until level 4.
    expect(sim.prestigeMiner(miner.id).ok).toBe(false);
    for (let i = 0; i < MINER_MAX_LEVEL; i++) expect(sim.upgradeMiner(miner.id).ok).toBe(true);
    expect(miner.level).toBe(4);
    expect(sim.upgradeMiner(miner.id).ok).toBe(false);
    const creditsBefore = sim.credits;
    const promoted = sim.prestigeMiner(miner.id);
    expect(promoted.ok, promoted.reason).toBe(true);
    expect(promoted.cost).toBe(500);
    expect(miner.prestige).toBe(1);
    expect(miner.level).toBe(0);
    expect(sim.credits).toBe(creditsBefore - 500);
    expect(minerYieldPerSec(miner.level, miner.prestige ?? 0, sim.wave)).toBeCloseTo(3.2, 5);
    // Level upgrades cost more at higher prestige tiers.
    const up1 = sim.upgradeMiner(miner.id);
    expect(up1.ok).toBe(true);
    expect(up1.cost).toBe(Math.round(160 * 1.75));
    // Promote all the way to tier 5 and max level again.
    for (let tier = 1; tier < MINER_MAX_PRESTIGE; tier++) {
      while (miner.level < MINER_MAX_LEVEL) expect(sim.upgradeMiner(miner.id).ok).toBe(true);
      const res = sim.prestigeMiner(miner.id);
      expect(res.ok, res.reason).toBe(true);
      expect(miner.prestige).toBe(tier + 1);
      expect(miner.level).toBe(0);
    }
    expect(sim.prestigeMiner(miner.id).ok).toBe(false); // already max prestige
    while (miner.level < MINER_MAX_LEVEL) expect(sim.upgradeMiner(miner.id).ok).toBe(true);
    expect(sim.upgradeMiner(miner.id).ok).toBe(false);
    expect(sim.prestigeMiner(miner.id).ok).toBe(false);
    // Wave-scaled passive income: tier 5 + level 4 at wave 35 yields £52/s (2× £26/s base at wave 1).
    sim.wave = 1;
    const beforeWaveIncome = sim.credits;
    for (let i = 0; i < 60; i++) sim.update(FIXED_DT);
    const atWave1 = sim.credits - beforeWaveIncome;
    sim.wave = 35;
    const beforeLateIncome = sim.credits;
    for (let i = 0; i < 60; i++) sim.update(FIXED_DT);
    const atWave35 = sim.credits - beforeLateIncome;
    expect(atWave1).toBeGreaterThanOrEqual(20);
    expect(atWave1).toBeLessThanOrEqual(22);
    expect(atWave35).toBeGreaterThanOrEqual(51);
    expect(atWave35).toBeLessThanOrEqual(53);
    expect(atWave35).toBeGreaterThan(atWave1 * 2.3);
    expect(atWave35).toBeGreaterThan(5.2 * 5); // far beyond the original £5.2/s ceiling
    // Prestige survives save/load.
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    const rm = restored.structures.get(miner.id) as MinerStructure;
    expect(rm.prestige).toBe(MINER_MAX_PRESTIGE);
    expect(rm.level).toBe(MINER_MAX_LEVEL);
    expect(exportActionSanitizePrestige(miner.id)).toBe(true);
  });
});

function exportActionSanitizePrestige(id: number): boolean {
  return sanitizeAction({ type: 'prestigeMiner', id })?.type === 'prestigeMiner';
}

describe('PvP / Team-vs-Team strategic missiles and SAM', () => {
  it('resolves volleys one-for-one: attacker wins only at a strictly higher level; counts matter', () => {
    // Higher attacker level: counters are consumed but every missile gets through.
    expect(resolveMissileVolley(2, 3, 1, 2)).toEqual({ salvo: 3, intercepted: 0, leaked: 3, countersUsed: 2 });
    // Equal level favours the defender; leftover missiles with no counters get through.
    expect(resolveMissileVolley(1, 3, 1, 2)).toEqual({ salvo: 3, intercepted: 2, leaked: 1, countersUsed: 2 });
    // Lower attacker level loses every countered exchange.
    expect(resolveMissileVolley(1, 2, 3, 5)).toEqual({ salvo: 2, intercepted: 2, leaked: 0, countersUsed: 2 });
    // No interceptors ready: everything gets through.
    expect(resolveMissileVolley(1, 4, 5, 0)).toEqual({ salvo: 4, intercepted: 0, leaked: 4, countersUsed: 0 });
    expect(missileStockCap(0)).toBe(0);
    expect(missileStockCap(1)).toBe(4);
    expect(missileStockCap(MISSILE_SILO_MAX_LEVEL)).toBe(12);
    expect(samStockCap(1)).toBe(4);
    expect(missileDamagePerHit(1)).toBe(120);
    expect(missileDamagePerHit(5)).toBe(240);
    expect(sanitizeAction({ type: 'launchMissileStrike', targetId: 3, count: 2 })).toEqual({ type: 'launchMissileStrike', targetId: 3, count: 2 });
    expect(sanitizeAction({ type: 'launchMissileStrike', targetId: 3, count: 0 })).toBeNull();
    expect(sanitizeAction({ type: 'upgradeMissileSilo' })).toEqual({ type: 'upgradeMissileSilo' });
    expect(sanitizeAction({ type: 'upgradeSam' })).toEqual({ type: 'upgradeSam' });
  });

  it('lets players strike only hostile miners, never bases or structures, and lets defenders counter by level', () => {
    const sim = pvpSim();
    const baseCell = findFreeCell(sim);
    const wall = addDummyWall(sim, 'beta', null, baseCell.x, baseCell.y);
    const betaMinerCell = findFreeCell(sim);
    const betaMiner = addMiner(sim, 'beta', null, betaMinerCell.x, betaMinerCell.y, 500);
    const alphaMinerCell = findFreeCell(sim);
    const alphaMiner = addMiner(sim, 'alpha', null, alphaMinerCell.x, alphaMinerCell.y, 500);
    const betaBase = sim.structures.get(sim.modeState!.participants.find((p) => p.id === 'beta')!.baseId!)!;

    // Missile warfare is disabled outside PvP / Team vs Team.
    const solo = createSim();
    expect(solo.missileWarfareEnabled()).toBe(false);
    expect(solo.upgradeMissileSilo().ok).toBe(false);
    expect(solo.upgradeSam().ok).toBe(false);
    expect(solo.launchMissileStrike(betaMiner.id, 1).ok).toBe(false);

    sim.setActivePlayer('alpha');
    expect(sim.upgradeMissileSilo().ok).toBe(true); // Lv 1 · £250 · 4 missiles
    expect(sim.getMissileState('alpha')).toMatchObject({ siloLevel: 1, missiles: 4 });
    expect(sim.wallets.alpha).toBe(100000 - 250);

    // No silo / no ammo errors are clear.
    expect(sim.launchMissileStrike(betaBase.id, 1).reason).toMatch(/Bases cannot be targeted/i);
    expect(sim.launchMissileStrike(wall.id, 1).reason).toMatch(/only target enemy Resource Miners/i);
    expect(sim.launchMissileStrike(alphaMiner.id, 1).reason).toMatch(/own team/i);
    expect(betaBase.hp).toBe(betaBase.maxHp);
    expect(wall.hp).toBe(wall.maxHp);

    // Beta builds SAM Lv 1 (4 interceptors). Equal level (1 vs 1): defender wins each exchange.
    sim.setActivePlayer('beta');
    expect(sim.upgradeSam().ok).toBe(true);
    expect(sim.getMissileState('beta')).toMatchObject({ samLevel: 1, interceptors: 4 });
    sim.setActivePlayer('alpha');
    const hp0 = betaMiner.hp;
    const blocked = sim.launchMissileStrike(betaMiner.id, 2);
    expect(blocked.ok, blocked.reason).toBe(true);
    expect(blocked).toMatchObject({ salvo: 2, intercepted: 2, leaked: 0, damage: 0, destroyed: false });
    expect(betaMiner.hp).toBe(hp0);
    expect(sim.getMissileState('beta').interceptors).toBe(2);
    expect(sim.getMissileState('alpha').missiles).toBe(2);

    // Alpha upgrades to silo Lv 2 (> SAM Lv 1): its missiles now win the exchange, but counters are still spent.
    const up = sim.upgradeMissileSilo();
    expect(up.ok).toBe(true);
    expect(sim.getMissileState('alpha')).toMatchObject({ siloLevel: 2, missiles: 6 });
    const strike = sim.launchMissileStrike(betaMiner.id, 2);
    expect(strike.ok, strike.reason).toBe(true);
    expect(strike).toMatchObject({ salvo: 2, intercepted: 0, leaked: 2, damage: 300 });
    expect(sim.getMissileState('beta').interceptors).toBe(0);
    expect(betaMiner.hp).toBe(hp0 - 300);
    expect(sim.getMissileState('alpha').missiles).toBe(4);

    // A third strike is completely unopposed and destroys the miner.
    sim.drainEvents();
    const lethal = sim.launchMissileStrike(betaMiner.id, 2);
    expect(lethal.ok).toBe(true);
    expect(lethal.leaked).toBe(2);
    expect(lethal.destroyed).toBe(true);
    expect(sim.structures.has(betaMiner.id)).toBe(false);
    expect(sim.drainEvents().some((ev) => ev.type === 'structureDestroyed' && ev.by === 'missile')).toBe(true);
    // Bases remain untouchable even after the miner is gone.
    expect(sim.launchMissileStrike(betaBase.id, 1).ok).toBe(false);
    expect(betaBase.hp).toBe(betaBase.maxHp);

    // Stock recharges automatically over time.
    const before = sim.getMissileState('alpha').missiles;
    for (let i = 0; i < Math.ceil(12 / FIXED_DT); i++) sim.update(FIXED_DT);
    expect(sim.getMissileState('alpha').missiles).toBeGreaterThan(before);
    // Strategic state survives save/load.
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    expect(restored.getMissileState('alpha').siloLevel).toBe(2);
    expect(restored.getMissileState('beta').samLevel).toBe(1);
  });

  it('pools the defending team’s best SAM level and interceptors in Team vs Team', () => {
    const sim = new Simulation(makeRules({ aircraftEnabled: false }));
    // Alternating team assignment: a1 + a2 = alpha; b1 + b2 = beta.
    sim.setupMultiplayerMode('team-vs-team', [
      { id: 'a1', name: 'Alpha One' },
      { id: 'b1', name: 'Beta One' },
      { id: 'a2', name: 'Alpha Two' },
      { id: 'b2', name: 'Beta Two' },
    ]);
    for (const id of ['a1', 'b1', 'a2', 'b2']) sim.wallets[id] = 100000;
    const minerCell = findFreeCell(sim);
    const miner = addMiner(sim, 'b1', 'beta', minerCell.x, minerCell.y, 600);
    // b2 owns the SAM network; b1 owns the miner. The team pool is what defends b1's miner.
    sim.setActivePlayer('b2');
    expect(sim.upgradeSam().ok).toBe(true);
    expect(sim.upgradeSam().ok).toBe(true); // pooled SAM Lv 2, 6 interceptors
    sim.setActivePlayer('a1');
    expect(sim.upgradeMissileSilo().ok).toBe(true);
    expect(sim.upgradeMissileSilo().ok).toBe(true); // silo Lv 2 — equal to pooled SAM → defender wins
    expect(sim.pooledSamDefense(['b1', 'b2'])).toMatchObject({ samLevel: 2, interceptors: 6 });
    const tied = sim.launchMissileStrike(miner.id, 1);
    expect(tied.ok).toBe(true);
    expect(tied).toMatchObject({ salvo: 1, intercepted: 1, leaked: 0, damage: 0 });
    expect(miner.hp).toBe(600);
    // Pooled interceptors are drawn from b2's stock.
    expect(sim.getMissileState('b2').interceptors).toBe(5);
    // A silo Lv 3 beats the pooled SAM Lv 2; the counter still consumes one interceptor.
    expect(sim.upgradeMissileSilo().ok).toBe(true);
    const win = sim.launchMissileStrike(miner.id, 1);
    expect(win.ok).toBe(true);
    expect(win).toMatchObject({ salvo: 1, intercepted: 0, leaked: 1 });
    expect(win.damage).toBe(missileDamagePerHit(3));
    expect(sim.getMissileState('b2').interceptors).toBe(4);
    expect(miner.hp).toBe(600 - missileDamagePerHit(3));
  });
});

// Keep Structure import referenced for helper clarity in future extensions.
export type _Structure = Structure;
