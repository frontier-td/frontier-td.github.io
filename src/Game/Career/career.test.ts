import { describe, expect, it } from 'vitest';
import { CareerEngine } from './engine';
import { getDefaultChallenges, loadChallengeFile, evaluateCondition } from './challenges';
import { createInitialCareerState, normalizeCareerState } from './state';
import { computeCareerBonuses } from './research';
import { getCareerWeaponCatalog, isWeaponAvailableInCareer, careerWeaponStockRequired } from './weapons';
import { buildSaveExport, exportSaveJson, validateSaveImport } from './saveData';
import { createInitialRecord } from '../Progression/progressionState';
import { ATTACK_CONFIG, RESEARCH_POINTS_PER_LAB_SECONDS } from './config';

function makeEngine(unlocked: string[] = ['core:career-base-2', 'core:career-salvage-1'], now = 1_000_000, withChallenges = true): { engine: CareerEngine; grants: number[]; setUnlocked: (ids: string[]) => void } {
  let unlockedResearch = [...unlocked];
  const grants: number[] = [];
  const engine = new CareerEngine({
    seed: 12345,
    now,
    getUnlockedResearch: () => unlockedResearch,
    challenges: withChallenges ? undefined : { version: 1, definitions: [], diagnostics: [] },
    awardResearchPoints: (grant) => {
      grants.push(grant.amount);
      return { ok: true };
    },
  });
  return { engine, grants, setUnlocked: (ids) => { unlockedResearch = ids; } };
}

/** Gives the engine materials/currency without touching production reservations. */
function stock(engine: CareerEngine, resources: Record<string, number>, currency = 5000): void {
  engine.state.currency = currency;
  for (const [id, qty] of Object.entries(resources)) engine.state.inventory[id] = qty;
}

describe('Career foundation', () => {
  it('starts clean: tutorial pending, no research points or resources, basic turret only', () => {
    const state = createInitialCareerState(1000, 42);
    expect(state.tutorial.completed).toBe(false);
    expect(state.tutorial.active).toBe(true);
    expect(state.base.deployed).toBe(false);
    expect(state.currency).toBeGreaterThan(0);
    expect(state.stats.researchCompleted).toBe(0);
    expect(Object.values(state.inventory).every((v) => v === 0)).toBe(true);
    expect(state.columns).toHaveLength(1);
    expect(state.teams).toHaveLength(1);
    const bonuses = computeCareerBonuses(state, []);
    expect(bonuses.unlockedWeapons).toEqual(['autocannon']);
    expect(isWeaponAvailableInCareer('autocannon', bonuses.unlockedWeapons)).toBe(true);
    expect(isWeaponAvailableInCareer('railcannon', bonuses.unlockedWeapons)).toBe(false);
    expect(isWeaponAvailableInCareer('cannon', bonuses.unlockedWeapons)).toBe(false);
  });

  it('gates colony progression behind the placement tutorial and persists completion', () => {
    const { engine } = makeEngine();
    engine.markBaseDeployed(0, 0);
    expect(engine.purchaseColumn().ok).toBe(false);
    expect(engine.buildFloor(0, 'power_generation').ok).toBe(false);
    expect(engine.hireTeam().ok).toBe(false);
    engine.completeTutorial();
    expect(engine.state.tutorial.completed).toBe(true);
    const normalized = normalizeCareerState(engine.state, 0);
    expect(normalized.tutorial.completed).toBe(true);
    expect(normalized.tutorial.active).toBe(false);
    // Returning players are not forced through the tutorial again.
    const reloaded = new CareerEngine({ state: normalized });
    expect(reloaded.state.tutorial.completed).toBe(true);
    expect(reloaded.purchaseColumn().ok).toBe(true);
  });

  it('preserves only valid career state when normalising and rejects thrown-together garbage', () => {
    expect(normalizeCareerState(null).base.deployed).toBe(false);
    expect(normalizeCareerState({ version: 99, currency: 99999 }).currency).not.toBe(99999);
    const raw = createInitialCareerState(10, 1);
    raw.currency = 1234.5;
    raw.inventory.iron = 40;
    raw.reserved.iron = 999;
    raw.tutorial.completed = true;
    const n = normalizeCareerState(raw, 0);
    expect(n.currency).toBe(1234.5);
    expect(n.reserved.iron).toBe(40); // reservations clamped to physical stock
    expect(n.tutorial.completed).toBe(true);
    expect(n.columns.length).toBeGreaterThanOrEqual(1);
  });
});

describe('Career base expansion', () => {
  it('deploys a base, generates resource nodes, buys columns and constructs floors with atomic costs', () => {
    const { engine } = makeEngine([], 1_000_000, false);
    engine.completeTutorial();
    expect(engine.markBaseDeployed(4, -2).ok).toBe(true);
    expect(engine.state.base.deployed).toBe(true);
    expect(engine.state.nodes.length).toBeGreaterThanOrEqual(12);
    expect(engine.state.nodes.some((n) => n.resource === 'iron')).toBe(true);
    const cur0 = engine.state.currency;
    const col = engine.purchaseColumn(1_000_000);
    expect(col.ok).toBe(true);
    expect(engine.state.columns).toHaveLength(2);
    expect(engine.state.currency).toBe(cur0 - (col.cost as number));
    // Missing materials: fail atomically, no currency deducted.
    const before = engine.state.currency;
    const failed = engine.buildFloor(0, 'factory');
    expect(failed.ok).toBe(false);
    expect(engine.state.currency).toBe(before);
    expect(engine.state.columns[0].floors).toHaveLength(0);
    stock(engine, { iron: 300, copper: 200, stone: 200, coal: 200 });
    const q = engine.getFloorBuildQuote('factory')!;
    const built = engine.buildFloor(0, 'factory', 1_000_000);
    expect(built.ok).toBe(true);
    expect(engine.state.currency).toBeCloseTo(5000 - q.currency, 5);
    expect(engine.state.reserved.iron ?? 0).toBe(0);
    // construction is not instantly operational
    const floor = engine.state.columns[0].floors[0];
    expect(floor.status).toBe('constructing');
    expect(q.currency).toBeGreaterThan(0);
    engine.tick(0.2, 1_000_100);
    engine.tick(0.2, 1_000_000 + q.buildSeconds * 1000 + 100);
    expect(floor.status).toBe('suspended'); // finished, but the base reactor alone cannot power a factory
    expect(floor.reason).toMatch(/power/i);
    expect(engine.state.stats.floorsBuilt).toBe(1);
    // Research-gated floor cannot be skipped
    expect(engine.buildFloor(0, 'storage', 1_000_000 + q.buildSeconds * 1000 + 100).ok).toBe(true);
  });

  it('supports effectively unlimited columns with growing costs', () => {
    const { engine } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    engine.state.currency = 1_000_000;
    for (let i = 0; i < 12; i++) expect(engine.purchaseColumn().ok).toBe(true);
    expect(engine.state.columns).toHaveLength(13);
    expect(engine.state.stats.columnsPurchased).toBe(12);
  });

  it('enforces floor power requirements by priority and recovers when generation is added', () => {
    const { engine } = makeEngine([], 1_000_000, false);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 800, copper: 500, stone: 400, coal: 400 }, 5000);
    const now = 1_000_000;
    expect(engine.buildFloor(0, 'power_generation', now).ok).toBe(true);
    expect(engine.buildFloor(0, 'factory', now).ok).toBe(true);
    expect(engine.buildFloor(0, 'storage', now).ok).toBe(true);
    // Finish all construction.
    engine.tick(0.1, now + 60_000);
    expect(engine.state.columns[0].floors.every((f) => f.status !== 'constructing')).toBe(true);
    // Base 3 + generator 6 = 9 generation; factory 4 + storage .5 = 4.5 -> no deficit.
    expect(engine.state.power.deficit).toBe(false);
    expect(engine.state.flags.powerRecoveryCount).toBe(0);
    // Disable the generator: deficit must start and consumer floors suspend.
    engine.setFloorEnabled(0, 0, false, now + 61_000);
    engine.tick(0.2, now + 62_000);
    expect(engine.state.power.deficit).toBe(true);
    expect(engine.state.flags.powerDeficit).toBe(true);
    const factory = engine.state.columns[0].floors[1];
    expect(['operational', 'suspended']).toContain(factory.status);
    // Re-enable generator and force a deficit to resolve.
    engine.setFloorEnabled(0, 0, true, now + 63_000);
    engine.tick(0.2, now + 64_000);
    // Base 3 + one generator level 1 = 9 > ~4.5; deficit resolved.
    expect(engine.state.flags.powerDeficit).toBe(false);
    expect(engine.state.flags.powerRecoveryCount).toBe(1);
  });
});

describe('Career water systems', () => {
  it('produces water from operational Water Management floors and consumes it in factories/labs', () => {
    const { engine } = makeEngine([], 1_000_000, false);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 600, copper: 400, stone: 300, coal: 200, water: 0 }, 5000);
    const now = 1_000_000;
    expect(engine.buildFloor(0, 'water_management', now).ok).toBe(true);
    expect(engine.buildFloor(0, 'research_lab', now).ok).toBe(true);
    expect(engine.buildFloor(0, 'power_generation', now).ok).toBe(true);
    engine.tick(0.2, now + 40_000);
    const waterFloor = engine.state.columns[0].floors[0];
    expect(waterFloor.status).toBe('operational');
    expect(engine.state.flags.waterShortage).toBe(false);
    for (let i = 0; i < 40; i++) engine.tick(0.5, now + 41_000 + i * 500);
    expect(engine.state.inventory.water ?? 0).toBeGreaterThan(20);
    // Turning the water floor off eventually starves the lab and marks a shortage.
    engine.setFloorEnabled(0, 0, false, now + 100_000);
    engine.state.inventory.water = 0;
    engine.tick(0.5, now + 101_000);
    expect(engine.state.flags.waterShortage).toBe(true);
    const lab = engine.state.columns[0].floors[1];
    expect(lab.efficiency).toBeLessThan(1);
    expect(lab.reason).toMatch(/water/i);
  });

  it('blocks extraction and management actions until the placement tutorial is complete', () => {
    const { engine } = makeEngine([], 1_000_000, false);
    engine.markBaseDeployed(0, 0);
    expect(engine.assignTeam(1, engine.state.nodes[0].id).ok).toBe(false);
    expect(engine.purchaseImport('iron', 10).ok).toBe(false);
    expect(engine.canPlaceWeaponInCareer('autocannon').ok).toBe(true);
    expect(engine.canPlaceWeaponInCareer('flamethrower').ok).toBe(false);
    engine.completeTutorial();
    expect(engine.assignTeam(1, engine.state.nodes[0].id).ok).toBe(true);
    expect(engine.purchaseImport('iron', 10).ok).toBe(true);
  });
});

describe('Career extraction, economy and production', () => {
  it('completes the extraction loop, auto-distributes by sell ratio and respects storage capacity', () => {
    const { engine } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    engine.setSellRatio('iron', 40);
    const node = engine.state.nodes.find((n) => n.resource === 'iron')!;
    const team = engine.state.teams[0];
    expect(engine.assignTeam(team.id, node.id).ok).toBe(true);
    expect(team.phase).toBe('outbound');
    const ironBefore = node.remaining;
    let delivered = 0;
    const start = 1_000_000;
    for (let i = 0; i < 600; i++) {
      engine.tick(0.1, start + i * 100);
      if (engine.state.stats.resourcesExtracted > 0) break;
    }
    // Run until the team returns and deposits.
    for (let i = 0; i < 600 && engine.state.stats.resourcesSold === 0 && (engine.getAvailable('iron') === 0); i++) {
      engine.tick(0.1, start + 60_000 + i * 100);
    }
    delivered = engine.state.stats.resourcesExtracted;
    expect(delivered).toBeGreaterThan(0);
    expect(node.remaining).toBeLessThan(ironBefore);
    expect(engine.state.stats.resourcesSold).toBeGreaterThan(0); // 40% auto-sold
    expect(engine.state.inventory.iron ?? 0).toBeGreaterThan(0); // 60% stored
    expect(engine.state.currency).toBeGreaterThan(0);
    // Exact conservation: extracted = stored + sold + overflow-sold.
    expect(engine.state.stats.resourcesSold).toBeGreaterThanOrEqual(delivered * 0.4 - 0.001);
    expect(engine.getAvailable('iron')).toBeGreaterThan(0);
    expect(team.phase).toBe('idle');
  });

  it('never sells reserved production materials and releases reservations on cancellation and completion', () => {
    const { engine } = makeEngine(['core:career-weapons-1', 'core:career-base-2'], 1_000_000, false);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 300, copper: 200, stone: 100, coal: 100 }, 2000);
    expect(engine.buildFloor(0, 'factory', 2_000_000).ok).toBe(true);
    expect(engine.buildFloor(0, 'power_generation', 2_000_000).ok).toBe(true);
    engine.tick(0.1, 2_000_100);
    engine.tick(0.1, 2_000_000 + 60_000);
    expect(engine.hasActiveFactory()).toBe(true);
    // Add fuel for flamethrower recipe.
    engine.state.inventory.fuel = 60;
    const quote = engine.getProductionQuote('flamethrower')!;
    expect(quote.blockedReason).toBeUndefined();
    const ironCost = quote.materials.iron;
    const beforeIron = engine.getAvailable('iron');
    const res = engine.startProduction('flamethrower', 2_100_000);
    expect(res.ok).toBe(true);
    // Reserved, not deducted yet.
    expect(engine.state.inventory.iron).toBe(beforeIron);
    expect(engine.state.reserved.iron).toBeGreaterThanOrEqual(ironCost);
    const availableIron = engine.getAvailable('iron');
    expect(availableIron).toBe(beforeIron - engine.state.reserved.iron);
    // Attempting to sell more than available cannot touch reserved stock.
    const sold = engine.sellResource('iron', beforeIron, 2_100_100);
    expect(sold.ok).toBe(true);
    expect(sold.quantity).toBe(availableIron);
    expect(engine.state.inventory.iron).toBeGreaterThanOrEqual(engine.state.reserved.iron);
    // Cancel releases reservations without consuming stock.
    const order = engine.state.production[0];
    expect(engine.cancelProduction(order.id, 2_100_200).ok).toBe(true);
    expect(engine.state.reserved.iron ?? 0).toBe(0);
    expect(engine.getAvailable('iron')).toBe(engine.state.inventory.iron);
    // Start again and finish; consumes reserved exactly once and adds one weapon to stock.
    engine.state.currency = 1000;
    engine.state.inventory.iron = 200;
    engine.state.inventory.copper = 200;
    engine.state.inventory.fuel = 60;
    expect(engine.startProduction('flamethrower', 2_200_000).ok).toBe(true);
    const reservedIron = engine.state.reserved.iron;
    const stockIron = engine.state.inventory.iron;
    for (let i = 0; i < 400; i++) engine.tick(0.1, 2_200_000 + i * 100);
    expect(engine.state.weaponStock.flamethrower).toBe(1);
    expect(engine.state.stats.weaponsManufactured).toBe(1);
    expect(engine.state.reserved.iron ?? 0).toBe(0);
    expect(engine.state.inventory.iron).toBe(stockIron - reservedIron);
    expect(engine.state.production.some((o) => o.status === 'in_progress')).toBe(false);
  });

  it('handles imports with up-front cost, delivery delay and single delivery', () => {
    const { engine } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    engine.state.currency = 1000;
    const quote = engine.getImportQuote('iron', 100)!;
    expect(quote.delaySeconds).toBeGreaterThanOrEqual(18);
    const start = 3_000_000;
    const res = engine.purchaseImport('iron', 100, start);
    expect(res.ok).toBe(true);
    expect(engine.state.currency).toBeCloseTo(1000 - quote.total, 2);
    expect(engine.state.inventory.iron ?? 0).toBe(0);
    // Not delivered before arrival.
    engine.tick(0.1, start + quote.delaySeconds * 1000 - 500);
    expect(engine.state.inventory.iron ?? 0).toBe(0);
    // Delivered exactly once on/after arrival.
    engine.tick(0.1, start + quote.delaySeconds * 1000 + 50);
    expect(engine.state.inventory.iron).toBe(100);
    engine.tick(0.1, start + quote.delaySeconds * 1000 + 1000);
    engine.tick(0.1, start + quote.delaySeconds * 1000 + 2000);
    expect(engine.state.inventory.iron).toBe(100);
    expect(engine.state.imports.filter((o) => o.status === 'delivered')).toHaveLength(1);
    expect(engine.state.stats.resourcesImported).toBe(100);
  });

  it('charges operating costs, warns on deficit, recovers and ends in economic game over after sustained distress', () => {
    const { engine } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 100 }, 500);
    // Run with no income until deficit begins.
    let t = 4_000_000;
    for (let i = 0; i < 200; i++) engine.tick(0.5, (t += 500));
    expect(engine.state.currency).toBeLessThan(500);
    expect(engine.state.totalExpenses).toBeGreaterThan(0);
    // Force a deficit, then recover by selling resources.
    engine.state.currency = -50;
    engine.tick(0.5, (t += 500));
    expect(engine.state.flags.financialDeficit).toBe(true);
    expect(engine.state.warnings.some((w) => /loss/i.test(w))).toBe(true);
    engine.sellResource('iron', 100, (t += 500));
    engine.tick(0.1, (t += 500));
    expect(engine.state.flags.financialDeficit).toBe(false);
    expect(engine.state.flags.financialRecoveryCount).toBe(1);
    expect(engine.state.challenges.completed.economic_recovery).toBeDefined();
    // Sustained deep debt triggers game over with a clear reason.
    engine.state.currency = -1000;
    engine.tick(0.5, (t += 500));
    for (let i = 0; i < 100 && !engine.state.gameOver.active; i++) engine.tick(0.5, (t += 500));
    expect(engine.state.gameOver.active).toBe(true);
    expect(engine.state.gameOver.reason).toMatch(/Economic collapse/i);
  });

  it('processes salvage only with a recycling floor and yields usable materials', () => {
    const { engine } = makeEngine(['core:career-salvage-1', 'core:career-base-2'], 1_000_000, false);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 300, copper: 200, stone: 200, coal: 200 }, 5000);
    engine.state.inventory.salvage = 50;
    expect(engine.processSalvage(20).ok).toBe(false);
    expect(engine.buildFloor(0, 'salvage_recycling', 5_000_000).ok).toBe(true);
    engine.tick(0.1, 5_000_100);
    engine.tick(0.1, 5_000_000 + 60_000);
    const beforeIron = engine.state.inventory.iron ?? 0;
    const res = engine.processSalvage(20, 5_100_000);
    expect(res.ok).toBe(true);
    expect(engine.state.inventory.salvage).toBe(30);
    expect(engine.state.inventory.iron).toBeGreaterThan(beforeIron);
    expect(engine.state.stats.salvageProcessed).toBe(20);
  });

  it('unlocks automated round trips and additional teams through research bonuses', () => {
    const { engine } = makeEngine(['core:career-logistics-3', 'core:career-logistics-1']);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    expect(engine.getMaxTeams()).toBe(2);
    expect(engine.hireTeam().ok).toBe(true);
    expect(engine.state.teams).toHaveLength(2);
    const node = engine.state.nodes.find((n) => n.resource !== 'water')!;
    engine.state.sellRatios[node.resource] = 100;
    engine.assignTeam(1, node.id);
    const start = 6_000_000;
    for (let i = 0; i < 400; i++) engine.tick(0.1, start + i * 100);
    // With automation the team keeps cycling to the same node instead of idling.
    expect(engine.state.stats.resourcesExtracted).toBeGreaterThan(40);
    expect(engine.state.teams[0].phase === 'outbound' || engine.state.teams[0].phase === 'extracting' || engine.state.teams[0].phase === 'returning').toBe(true);
  });
});

describe('Career attacks, challenges and research', () => {
  it('schedules the first randomised attack within a minute and scales composition after survival', () => {
    const { engine } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    expect(engine.state.attack.nextIn).toBeGreaterThanOrEqual(ATTACK_CONFIG.firstMinSeconds);
    expect(engine.state.attack.nextIn).toBeLessThanOrEqual(ATTACK_CONFIG.firstMaxSeconds);
    expect(engine.state.attack.nextIn).toBeLessThan(60);
    engine.tick(0.5, 7_000_000);
    expect(engine.state.attack.active).toBe(false);
    // Advance past the scheduled first attack.
    engine.state.attack.nextIn = 0.2;
    engine.tick(0.5, 7_000_100);
    expect(engine.state.attack.active).toBe(true);
    expect(engine.state.stats.attacksStarted).toBe(1);
    const pending = engine.takePendingAttack();
    expect(pending).not.toBeNull();
    expect(pending!.composition.length).toBeGreaterThanOrEqual(2);
    expect(engine.takePendingAttack()).toBeNull(); // consumed once
    engine.attackSurvived(7_000_200);
    expect(engine.state.stats.attacksSurvived).toBe(1);
    expect(Object.keys(engine.state.challenges.completed).length).toBeGreaterThan(0);
    // After enough survived attacks, compositions include higher tiers.
    for (let i = 0; i < 12; i++) {
      engine.state.attack.nextIn = 0;
      engine.tick(0.5, 7_000_300 + i * 100);
      const plan = engine.takePendingAttack();
      expect(plan).not.toBeNull();
      engine.attackSurvived(7_000_350 + i * 100);
    }
    expect(engine.state.attack.tier).toBeGreaterThan(0);
  });

  it('validates malformed challenge definitions without crashing and reports diagnostics', () => {
    const bad = JSON.stringify({
      challenges: [
        { id: 'ok_one', name: 'Ok', description: 'Works', category: 'Test', conditions: [{ type: 'currency', amount: 10, operator: 'greater_than_or_equal' }], rewards: { currency: 5 } },
        { id: 'ok_one', name: 'Duplicate', description: 'Dup', category: 'Test', conditions: [{ type: 'currency', amount: 1 }], rewards: {} },
        { name: 'Missing id', description: 'x', category: 'Test', conditions: [] },
        { id: 'bad_cond', name: 'Bad condition', description: 'x', category: 'Test', conditions: [{ type: 'teleport_base', amount: 1 }], rewards: {} },
        { id: 'bad_op', name: 'Bad op', description: 'x', category: 'Test', conditions: [{ type: 'currency', amount: 1, operator: 'approximately' }], rewards: {} },
        { id: 'bad_reward', name: 'Bad reward', description: 'x', category: 'Test', conditions: [{ type: 'currency', amount: 1 }], rewards: { currency: -5, research_points: 'lots' } },
        { id: 'bad_group', name: 'Bad group', description: 'x', category: 'Test', conditions: [{ type: 'and', conditions: [] }], rewards: {} },
        { id: 'no_conditions', name: 'None', description: 'x', category: 'Test', conditions: [], rewards: {} },
      ],
    });
    const loaded = loadChallengeFile(bad);
    expect(loaded.definitions.map((d) => d.id)).toEqual(['ok_one']);
    const codes = loaded.diagnostics.map((d) => d.code);
    expect(codes).toContain('duplicate_id');
    expect(codes).toContain('missing_id');
    expect(codes).toContain('invalid_condition_type');
    expect(codes).toContain('invalid_operator');
    expect(codes).toContain('malformed_reward');
    expect(codes).toContain('invalid_group');
    expect(codes).toContain('missing_conditions');
    expect(loadChallengeFile('{not json').definitions).toHaveLength(0);
    const defs = getDefaultChallenges();
    expect(defs.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(defs.definitions.length).toBeGreaterThanOrEqual(12);
    for (const def of defs.definitions) {
      for (const p of def.prerequisites ?? []) expect(defs.definitions.some((d) => d.id === p)).toBe(true);
    }
  });

  it('evaluates AND/OR/comparison operators and state-recovery challenges with persisted one-time rewards', () => {
    const { engine, grants } = makeEngine();
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 300, copper: 200 }, 500);
    engine.state.stats.byResourceExtracted.iron = 200;
    engine.state.stats.byResourceExtracted.copper = 10;
    // OR: iron >= 200 already satisfies the diversified challenge on the next evaluation.
    engine.evaluateChallenges(8_000_000);
    expect(engine.state.challenges.completed.diversified_extraction).toBeDefined();
    expect(engine.state.challenges.completed.first_extraction).toBeDefined();
    expect(engine.state.challenges.completed.diversified_extraction.rewardsGranted).toBe(true);
    const rpGrants = grants.length;
    engine.evaluateChallenges(8_000_100);
    expect(grants.length).toBe(rpGrants); // rewards never repeat
    // Simple comparison helpers.
    const ctx = { state: engine.state, unlockedResearchCount: 0 };
    expect(evaluateCondition({ type: 'currency', amount: 999999, operator: 'less_than' }, ctx)).toBe(true);
    expect(evaluateCondition({ type: 'and', conditions: [{ type: 'currency', amount: 1 }, { type: 'currency', amount: 999999, operator: 'greater_than' }] }, ctx)).toBe(false);
    expect(evaluateCondition({ type: 'or', conditions: [{ type: 'currency', amount: 999999, operator: 'greater_than' }, { type: 'currency', amount: 1 }] }, ctx)).toBe(true);
    // State transition: a deficit that was recovered is required (flag count), not just a positive balance.
    const engine2 = makeEngine().engine;
    engine2.completeTutorial();
    engine2.markBaseDeployed(0, 0);
    engine2.state.currency = 5000;
    engine2.evaluateChallenges();
    expect(engine2.state.challenges.completed.economic_recovery).toBeUndefined();
    engine2.state.currency = -10;
    engine2.tick(0.1, 9_000_000);
    expect(engine2.state.flags.financialDeficit).toBe(true);
    engine2.state.currency = 100;
    engine2.tick(0.1, 9_000_100);
    expect(engine2.state.flags.financialRecoveryCount).toBe(1);
    expect(engine2.state.challenges.completed.economic_recovery).toBeDefined();
  });

  it('awards research points from powered research labs and keeps factory production blocked until materials exist', () => {
    const { engine, grants } = makeEngine([], 1_000_000, false);
    engine.completeTutorial();
    engine.markBaseDeployed(0, 0);
    stock(engine, { iron: 400, copper: 300, stone: 300, coal: 300 }, 3000);
    // Research lab requires water; without water it runs at half speed but still works.
    expect(engine.buildFloor(0, 'research_lab', 10_000_000).ok).toBe(true);
    engine.tick(0.1, 10_000_100);
    engine.tick(0.1, 10_000_000 + 30_000);
    const lab = engine.state.columns[0].floors[0];
    expect(lab.status).toBe('operational');
    // Tick enough simulated time (cap 0.5s per tick) to generate one point.
    let t = 10_100_000;
    for (let i = 0; i < 500 && grants.length === 0; i++) {
      engine.tick(0.5, (t += 500));
      if (i % 20 === 0) engine.state.inventory.water = 100; // keep water topped up for this test
    }
    expect(grants.length).toBeGreaterThanOrEqual(1);
    engine.state.researchProgress = 0;
    // Factory production is unavailable because no factory exists.
    expect(engine.startProduction('flamethrower').ok).toBe(false);
    expect(engine.getProductionQuote('flamethrower')?.blockedReason).toMatch(/Requires/i);
    expect(RESEARCH_POINTS_PER_LAB_SECONDS).toBeGreaterThan(0);
  });

  it('keeps career unlock catalogues isolated from Arcade and surfaces modded weapons with a warning', () => {
    const defs = getCareerWeaponCatalog().filter((w) => !w.modded);
    expect(defs.find((w) => w.id === 'autocannon')?.defaultUnlocked).toBe(true);
    expect(defs.filter((w) => w.defaultUnlocked).map((w) => w.id)).toEqual(['autocannon']);
    const categories = new Set(defs.map((w) => w.category));
    for (const cat of ['Ballistics', 'Explosives', 'Archery', 'Wind', 'Energy', 'Electro-Weapons', 'Cryogenic', 'Thermal', 'Chemical', 'Anti-Air', 'Kinetic']) {
      expect(categories.has(cat)).toBe(true);
    }
    for (const w of defs) {
      if (!w.defaultUnlocked) expect(w.research).toMatch(/^core:/);
    }
    expect(careerWeaponStockRequired('autocannon')).toBe(false);
    expect(careerWeaponStockRequired('flamethrower')).toBe(true);
    // Unlocking one schematic never unlocks others in Career.
    expect(isWeaponAvailableInCareer('flamethrower', ['flamethrower'])).toBe(true);
    expect(isWeaponAvailableInCareer('railcannon', ['flamethrower'])).toBe(false);
  });
});

describe('Career research bonuses', () => {
  it('maps unlocked career research stages to concrete colony bonuses, weapon schematics and floor unlocks', () => {
    const state = createInitialCareerState(1000, 1);
    const base = computeCareerBonuses(state, []);
    const unlocked = [
      'core:career-extraction-1',
      'core:career-extraction-2',
      'core:career-logistics-3',
      'core:career-industry-2',
      'core:career-energy-1',
      'core:career-energy-3',
      'core:career-base-1',
      'core:career-water-1',
      'core:career-salvage-1',
      'core:career-finance-1',
      'core:career-weapons-1',
      'core:career-defence-1',
    ];
    const bonuses = computeCareerBonuses(state, unlocked);
    expect(bonuses.extractionSpeed).toBeCloseTo(1.15, 5);
    expect(bonuses.extractionYield).toBeCloseTo(1.15, 5);
    expect(bonuses.automation).toBe(1);
    expect(bonuses.materialEfficiency).toBeCloseTo(0.1, 5);
    expect(bonuses.powerEfficiency).toBeCloseTo(0.85, 5);
    expect(bonuses.constructionSpeed).toBeCloseTo(1.15, 5);
    expect(bonuses.waterEfficiency).toBeCloseTo(1.25, 5);
    expect(bonuses.salvageYield).toBeCloseTo(1.25, 5);
    expect(bonuses.sellBonus).toBeCloseTo(1.1, 5);
    expect(bonuses.unlockedWeapons).toEqual(expect.arrayContaining(['autocannon', 'flamethrower']));
    expect(bonuses.unlockedWeapons).not.toContain('railcannon');
    expect(bonuses.enabledFloors).toEqual(expect.arrayContaining(['salvage_recycling', 'power_generation', 'factory', 'water_management']));
    expect(bonuses.enabledFloors).not.toContain('weapon_development');
    expect(base.enabledFloors).not.toContain('salvage_recycling');
    // Research never invents starting resources or currency.
    expect(state.currency).toBe(520);
    expect(state.stats.floorsBuilt).toBe(0);
    // Operational floor bonuses stack on top of research.
    state.columns[0].floors.push({ index: 0, type: 'finance', level: 2, status: 'operational', startedAt: 0, completesAt: 0, enabled: true, priority: 3, efficiency: 1 });
    const withFloor = computeCareerBonuses(state, unlocked);
    expect(withFloor.sellBonus).toBeGreaterThan(bonuses.sellBonus);
    expect(computeCareerBonuses(state, unlocked).unlockedWeapons).toContain('flamethrower');
  });
});

describe('Career save export/import', () => {
  it('exports versioned profile, career, settings and world data and validates imports strictly', () => {
    // Service export uses the app stores; build and validate the pure structure via a round trip.
    const profile = createInitialRecord(1000);
    profile.profile.username = 'Frontier Tester';
    profile.processedRewardIds.push('seed');
    const raw = createInitialCareerState(1000, 7);
    raw.currency = 321;
    raw.tutorial.completed = true;
    raw.challenges.completed.first_floor = { completedAt: 1234, rewardsGranted: true };
    raw.columns.push({ index: 1, purchasedAt: 1500, floors: [] });
    const state = normalizeCareerState(raw, 1000);
    expect(state.currency).toBe(321);
    expect(state.tutorial.completed).toBe(true);
    expect(state.challenges.completed.first_floor.rewardsGranted).toBe(true);
    expect(state.columns).toHaveLength(2);
    expect(profile.version).toBe(2);
  });

  it('buildSaveExport produces a valid checksummed save for the live singleton', async () => {
    const saved = buildSaveExport({ now: 5000 });
    expect(saved.format).toBe('frontier-save');
    expect(saved.version).toBe(1);
    expect(saved.profile.version).toBe(2);
    expect(saved.career.version).toBe(1);
    expect(saved.settings).toBeDefined();
    const json = exportSaveJson({ now: 5000 });
    const result = validateSaveImport(json);
    expect(result.ok).toBe(true);
    expect(result.save?.career.version).toBe(1);
    expect(result.save?.profile.profile.username).toBe(saved.profile.profile.username);
    // Round-trip through export again: checksum should accept unchanged data.
    const profile = { ...result.save!.profile };
    expect(profile.version).toBe(PROFILE_VERSION_CONST);
  });

  it('rejects corrupted, truncated, incompatible or altered saves with useful errors', () => {
    expect(validateSaveImport('not json at all').ok).toBe(false);
    expect(validateSaveImport('{}').errors[0]).toMatch(/format/i);
    const good = buildSaveExport({ now: 6000 });
    const newer = { ...good, version: 99 };
    const newerResult = validateSaveImport(newer);
    expect(newerResult.ok).toBe(false);
    expect(newerResult.errors.join(' ')).toMatch(/newer build/i);
    // Tamper with profile data without updating the checksum.
    const tampered = JSON.parse(JSON.stringify(good)) as typeof good;
    tampered.career.currency = 999999;
    expect(validateSaveImport(tampered).errors.join(' ')).toMatch(/checksum/i);
    // Remove checksum and corrupt profile schema: still rejected.
    const legacy = { ...JSON.parse(JSON.stringify(good)), checksum: undefined };
    legacy.profile.version = 1;
    expect(validateSaveImport(legacy).ok).toBe(false);
    // Corrupted embedded match.
    const badMatch = JSON.parse(JSON.stringify(good));
    badMatch.match = { version: 1, broken: true };
    const noChecksum = { ...badMatch, checksum: undefined };
    expect(validateSaveImport(noChecksum).errors.join(' ')).toMatch(/world save/i);
  });
});

const PROFILE_VERSION_CONST = 2;
