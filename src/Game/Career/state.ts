// Career state factory and defensive normalisation for persisted/imported data.

import {
  BASE_POWER_GENERATION,
  CAREER_STARTING_CURRENCY,
  DEFAULT_SELL_RATIOS,
  FLOOR_DEFS,
  RESOURCE_ORDER,
  TUTORIAL_STEPS,
} from './config';
import type {
  BaseColumnState,
  CareerState,
  CareerStats,
  ExtractionTeamState,
  FloorState,
  ImportOrderState,
  LedgerEntry,
  ProductionOrderState,
  ResourceNodeState,
} from './types';

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nonNeg(value: unknown, fallback = 0): number {
  return Math.max(0, num(value, fallback));
}

function int(value: unknown, fallback = 0, min = 0, max = 1_000_000_000): number {
  return Math.max(min, Math.min(max, Math.floor(num(value, fallback))));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function numberMap(value: unknown, onlyNonNegative = true): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(record(value))) {
    const n = num(raw, NaN);
    if (!Number.isFinite(n)) continue;
    if (onlyNonNegative && n < 0) continue;
    out[key] = n;
  }
  return out;
}

export function createEmptyStats(): CareerStats {
  return {
    enemiesDefeated: 0,
    attacksStarted: 0,
    attacksSurvived: 0,
    resourcesExtracted: 0,
    resourcesSold: 0,
    resourcesImported: 0,
    columnsPurchased: 0,
    floorsBuilt: 0,
    weaponsManufactured: 0,
    researchCompleted: 0,
    currencyEarned: 0,
    currencySpent: 0,
    timeSurvived: 0,
    structuresLost: 0,
    salvageCollected: 0,
    salvageProcessed: 0,
    teamsLost: 0,
    byResourceExtracted: {},
    byResourceSold: {},
    byEnemyDefeated: {},
  };
}

export function createInitialCareerState(now = Date.now(), seed = (now ^ 0x5f3759df) >>> 0): CareerState {
  const inventory: Record<string, number> = {};
  const reserved: Record<string, number> = {};
  const sellRatios: Record<string, number> = {};
  for (const id of RESOURCE_ORDER) {
    inventory[id] = 0;
    reserved[id] = 0;
    sellRatios[id] = DEFAULT_SELL_RATIOS[id] ?? 50;
  }
  return {
    version: 1,
    createdAt: now,
    lastTickAt: now,
    seed: seed >>> 0,
    worldSeed: seed >>> 0,
    totalPlaySeconds: 0,
    base: { x: null, y: null, width: 4, height: 4, deployed: false, hpRatio: 1 },
    columns: [{ index: 0, purchasedAt: now, floors: [] }],
    currency: CAREER_STARTING_CURRENCY,
    inventory,
    reserved,
    sellRatios,
    imports: [],
    production: [],
    ledger: [],
    totalIncome: 0,
    totalExpenses: 0,
    nodes: [],
    teams: [
      {
        id: 1,
        nodeId: null,
        phase: 'idle',
        x: 0,
        y: 0,
        level: 1,
        carryResource: null,
        carryAmount: 0,
        carryCapacity: 40,
        phaseTime: 0,
      },
    ],
    nextTeamCost: 150,
    nextOrderSeq: 1,
    power: { stored: 0, capacity: 0, generation: BASE_POWER_GENERATION, consumption: 0, deficit: false },
    researchProgress: 0,
    weaponStock: {},
    unlocks: [],
    challenges: { completed: {}, flags: {}, counters: {}, diagnostics: 0 },
    tutorial: { completed: false, step: 0, active: true },
    stats: createEmptyStats(),
    flags: {
      financialDeficit: false,
      financialDeficitSince: null,
      financialRecoveryCount: 0,
      powerDeficit: false,
      powerRecoveryCount: 0,
      waterShortage: false,
      infrastructureLost: 0,
      infrastructureRecoveryCount: 0,
      extractionInterrupted: false,
      extractionRecoveryCount: 0,
      attacksSurvived: 0,
    },
    attack: { active: false, nextIn: 0, tier: 0, composition: [], lastClearedAt: null, pendingSpawn: false },
    gameOver: { active: false, distressSeconds: 0 },
    warnings: [],
  };
}

function normalizeFloor(raw: unknown, index: number, now: number): FloorState | null {
  const r = record(raw);
  const type = typeof r.type === 'string' && FLOOR_DEFS[r.type] ? r.type : '';
  if (!type) return null;
  const status = r.status === 'constructing' || r.status === 'suspended' || r.status === 'operational' ? r.status : 'operational';
  const state: FloorState = {
    index,
    type,
    level: int(r.level, 1, 1, FLOOR_DEFS[type].maxLevel),
    status: status === 'constructing' ? 'constructing' : 'operational',
    startedAt: nonNeg(r.startedAt, now),
    completesAt: nonNeg(r.completesAt, now),
    enabled: r.enabled !== false,
    priority: int(r.priority, FLOOR_DEFS[type].priority, 1, 6),
    efficiency: Math.max(0.25, Math.min(1.5, num(r.efficiency, 1))),
  };
  if (state.status === 'constructing') {
    state.completesAt = Math.max(state.completesAt, now);
  }
  if (typeof r.reason === 'string' && r.reason) state.reason = r.reason;
  return state;
}

/** Repairs a persisted/imported CareerState into a safe, complete shape. Never invents progression. */
export function normalizeCareerState(raw: unknown, now = Date.now()): CareerState {
  const base = createInitialCareerState(now);
  const r = record(raw);
  if (num(r.version, 0) !== 1) return base;
  base.worldSeed = (int(r.worldSeed, base.worldSeed, 0, 0xffffffff) >>> 0) || base.worldSeed;
  base.seed = (int(r.seed, base.seed, 0, 0xffffffff) >>> 0) || base.seed;
  const baseRaw = record(r.base);
  const baseX = typeof baseRaw.x === 'number' && Number.isFinite(baseRaw.x) ? Math.floor(baseRaw.x) : null;
  const baseY = typeof baseRaw.y === 'number' && Number.isFinite(baseRaw.y) ? Math.floor(baseRaw.y) : null;
  const deployed = Boolean(baseRaw.deployed) && baseX !== null && baseY !== null;
  base.base = {
    x: deployed ? baseX : null,
    y: deployed ? baseY : null,
    width: 4,
    height: 4,
    deployed,
    hpRatio: Math.max(0, Math.min(1, num(baseRaw.hpRatio, 1))),
  };

  const columnsRaw = Array.isArray(r.columns) ? r.columns : [];
  const columns: BaseColumnState[] = [];
  columnsRaw.forEach((colRaw, ci) => {
    const c = record(colRaw);
    const index = int(c.index, ci, 0, 100000);
    if (columns.some((x) => x.index === index)) return;
    const floorsRaw = Array.isArray(c.floors) ? c.floors : [];
    const floors: FloorState[] = [];
    floorsRaw.forEach((fRaw, fi) => {
      const floor = normalizeFloor(fRaw, fi, now);
      if (floor) floors.push(floor);
    });
    columns.push({ index, purchasedAt: nonNeg(c.purchasedAt, now), floors });
  });
  columns.sort((a, b) => a.index - b.index);
  if (!columns.some((c) => c.index === 0)) columns.unshift({ index: 0, purchasedAt: now, floors: [] });
  base.columns = columns;

  base.currency = num(r.currency, 0);
  base.totalIncome = nonNeg(r.totalIncome);
  base.totalExpenses = nonNeg(r.totalExpenses);
  base.inventory = numberMap(r.inventory);
  base.reserved = numberMap(r.reserved);
  base.sellRatios = { ...base.sellRatios, ...numberMap(r.sellRatios) };
  for (const id of Object.keys(base.sellRatios)) base.sellRatios[id] = Math.max(0, Math.min(100, base.sellRatios[id]));
  for (const id of RESOURCE_ORDER) {
    if (base.inventory[id] === undefined) base.inventory[id] = 0;
    if (base.reserved[id] === undefined) base.reserved[id] = 0;
  }
  // Reserved quantities can never exceed physical stock.
  for (const [id, qty] of Object.entries(base.reserved)) {
    const stock = base.inventory[id] ?? 0;
    if (qty > stock) base.reserved[id] = Math.max(0, stock);
  }

  const imports: ImportOrderState[] = [];
  for (const rawOrder of Array.isArray(r.imports) ? r.imports : []) {
    const o = record(rawOrder);
    const resource = typeof o.resource === 'string' ? o.resource : '';
    if (!resource || base.inventory[resource] === undefined) continue;
    const status = o.status === 'delivered' || o.status === 'cancelled' || o.status === 'in_transit' ? o.status : 'in_transit';
    imports.push({
      id: typeof o.id === 'string' ? o.id : `imp-${imports.length + 1}`,
      resource,
      quantity: nonNeg(o.quantity),
      unitPrice: nonNeg(o.unitPrice),
      deliveryFee: nonNeg(o.deliveryFee),
      totalCost: nonNeg(o.totalCost),
      orderedAt: nonNeg(o.orderedAt, now),
      arrivesAt: nonNeg(o.arrivesAt, now),
      status,
    });
  }
  base.imports = imports.slice(-40);

  const production: ProductionOrderState[] = [];
  for (const rawOrder of Array.isArray(r.production) ? r.production : []) {
    const o = record(rawOrder);
    const weaponId = typeof o.weaponId === 'string' ? o.weaponId : '';
    if (!weaponId) continue;
    const status = o.status === 'completed' || o.status === 'cancelled' || o.status === 'in_progress' ? o.status : 'in_progress';
    production.push({
      id: typeof o.id === 'string' ? o.id : `prod-${production.length + 1}`,
      weaponId,
      startedAt: nonNeg(o.startedAt, now),
      remainingSeconds: nonNeg(o.remainingSeconds),
      totalSeconds: Math.max(0.1, nonNeg(o.totalSeconds, 1)),
      reserved: numberMap(o.reserved),
      power: nonNeg(o.power),
      status,
    });
  }
  base.production = production.slice(-30);

  const ledger: LedgerEntry[] = [];
  for (const rawEntry of Array.isArray(r.ledger) ? r.ledger : []) {
    const e = record(rawEntry);
    ledger.push({
      id: typeof e.id === 'string' ? e.id : `l-${ledger.length + 1}`,
      at: nonNeg(e.at, now),
      amount: num(e.amount),
      category: (typeof e.category === 'string' ? e.category : 'other') as LedgerEntry['category'],
      label: typeof e.label === 'string' ? e.label.slice(0, 120) : 'Entry',
      balance: num(e.balance),
    });
  }
  base.ledger = ledger.slice(0, 80);

  const nodes: ResourceNodeState[] = [];
  for (const rawNode of Array.isArray(r.nodes) ? r.nodes : []) {
    const n = record(rawNode);
    const id = typeof n.id === 'string' ? n.id : '';
    const resource = typeof n.resource === 'string' ? n.resource : '';
    if (!id || !resource) continue;
    const initial = nonNeg(n.initial, 0);
    nodes.push({
      id,
      resource,
      x: num(n.x),
      y: num(n.y),
      remaining: Math.min(initial, nonNeg(n.remaining)),
      initial,
      difficulty: Math.max(0.4, Math.min(2, num(n.difficulty, 1))),
      hazard: typeof n.hazard === 'string' ? n.hazard : undefined,
      rate: Math.max(1, nonNeg(n.rate, 6)),
    });
  }
  base.nodes = nodes;

  const teams: ExtractionTeamState[] = [];
  for (const rawTeam of Array.isArray(r.teams) ? r.teams : []) {
    const t = record(rawTeam);
    const phase = t.phase === 'outbound' || t.phase === 'extracting' || t.phase === 'returning' ? t.phase : 'idle';
    teams.push({
      id: int(t.id, teams.length + 1, 1, 100000),
      nodeId: typeof t.nodeId === 'string' ? t.nodeId : null,
      phase,
      x: num(t.x),
      y: num(t.y),
      level: int(t.level, 1, 1, 5),
      carryResource: typeof t.carryResource === 'string' ? t.carryResource : null,
      carryAmount: nonNeg(t.carryAmount),
      carryCapacity: Math.max(1, nonNeg(t.carryCapacity, 40)),
      phaseTime: nonNeg(t.phaseTime),
    });
  }
  if (teams.length > 0) base.teams = teams;

  base.nextTeamCost = Math.max(1, nonNeg(r.nextTeamCost, 150));
  base.nextOrderSeq = Math.max(1, int(r.nextOrderSeq, 1, 1, 1_000_000_000));
  const powerRaw = record(r.power);
  base.power = {
    stored: nonNeg(powerRaw.stored),
    capacity: nonNeg(powerRaw.capacity),
    generation: nonNeg(powerRaw.generation, BASE_POWER_GENERATION),
    consumption: nonNeg(powerRaw.consumption),
    deficit: Boolean(powerRaw.deficit),
  };
  base.researchProgress = Math.max(0, nonNeg(r.researchProgress) % 100000);
  base.weaponStock = numberMap(r.weaponStock);
  base.unlocks = Array.isArray(r.unlocks) ? r.unlocks.filter((u): u is string => typeof u === 'string').slice(0, 200) : [];
  base.totalPlaySeconds = nonNeg(r.totalPlaySeconds);
  base.lastTickAt = nonNeg(r.lastTickAt, now);

  const ch = record(r.challenges);
  base.challenges.completed = {};
  for (const [id, rawCompletion] of Object.entries(record(ch.completed))) {
    const c = record(rawCompletion);
    base.challenges.completed[id] = { completedAt: nonNeg(c.completedAt, now), rewardsGranted: c.rewardsGranted !== false };
  }
  base.challenges.flags = {};
  for (const [k, v] of Object.entries(record(ch.flags))) if (typeof v === 'boolean') base.challenges.flags[k] = v;
  base.challenges.counters = numberMap(ch.counters);
  base.challenges.diagnostics = int(ch.diagnostics, 0, 0, 10000);

  const tut = record(r.tutorial);
  base.tutorial = {
    completed: Boolean(tut.completed),
    step: int(tut.step, 0, 0, TUTORIAL_STEPS.length - 1),
    active: Boolean(tut.active) && !Boolean(tut.completed),
  };

  const statsRaw = record(r.stats);
  const stats = createEmptyStats();
  for (const key of Object.keys(stats) as Array<keyof CareerStats>) {
    const rawVal = statsRaw[key];
    if (key === 'byResourceExtracted' || key === 'byResourceSold' || key === 'byEnemyDefeated') {
      (stats[key] as Record<string, number>) = numberMap(rawVal);
    } else {
      (stats[key] as number) = nonNeg(rawVal);
    }
  }
  base.stats = stats;

  const flagsRaw = record(r.flags);
  base.flags = {
    financialDeficit: Boolean(flagsRaw.financialDeficit),
    financialDeficitSince: typeof flagsRaw.financialDeficitSince === 'number' && Number.isFinite(flagsRaw.financialDeficitSince) ? flagsRaw.financialDeficitSince : null,
    financialRecoveryCount: nonNeg(flagsRaw.financialRecoveryCount),
    powerDeficit: Boolean(flagsRaw.powerDeficit),
    powerRecoveryCount: nonNeg(flagsRaw.powerRecoveryCount),
    waterShortage: Boolean(flagsRaw.waterShortage),
    infrastructureLost: nonNeg(flagsRaw.infrastructureLost),
    infrastructureRecoveryCount: nonNeg(flagsRaw.infrastructureRecoveryCount),
    extractionInterrupted: Boolean(flagsRaw.extractionInterrupted),
    extractionRecoveryCount: nonNeg(flagsRaw.extractionRecoveryCount),
    attacksSurvived: nonNeg(flagsRaw.attacksSurvived),
  };

  const attackRaw = record(r.attack);
  base.attack = {
    active: false,
    nextIn: deployed ? nonNeg(attackRaw.nextIn, 30) : nonNeg(attackRaw.nextIn, 0),
    tier: int(attackRaw.tier, 0, 0, 8),
    composition: [],
    lastClearedAt: typeof attackRaw.lastClearedAt === 'number' && Number.isFinite(attackRaw.lastClearedAt) ? attackRaw.lastClearedAt : null,
    pendingSpawn: false,
  };

  const goRaw = record(r.gameOver);
  base.gameOver = {
    active: Boolean(goRaw.active),
    reason: typeof goRaw.reason === 'string' ? goRaw.reason : undefined,
    at: typeof goRaw.at === 'number' && Number.isFinite(goRaw.at) ? goRaw.at : undefined,
    distressSeconds: nonNeg(goRaw.distressSeconds),
  };
  base.warnings = [];
  return base;
}
