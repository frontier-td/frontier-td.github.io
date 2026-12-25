// Authoritative Career colony simulation. One engine instance owns a
// CareerState; gameplay (sessions), UI and persistence all read and mutate it
// through validated methods. Economy transactions are atomic: a failed
// validation never partially deducts currency or materials, and reserved
// production inputs cannot be sold or consumed twice.

import {
  ATTACK_COMPOSITIONS,
  ATTACK_CONFIG,
  BASE_ADMIN_UPKEEP,
  BASE_POWER_GENERATION,
  CAREER_RESOURCES,
  EXTRACTION_CONFIG,
  FINANCIAL_DISTRESS_LIMIT,
  FINANCIAL_DISTRESS_SECONDS,
  FLOOR_DEFS,
  FLOOR_ORDER,
  IMPORT_CONFIG,
  RESEARCH_POINTS_PER_LAB_SECONDS,
  RESOURCE_ORDER,
  SALVAGE_RECIPE,
  TEAM_UPKEEP,
  columnCost,
  floorBuildScale,
  floorUpgradeCost,
  type ChallengeDefinition,
  type FloorDef,
} from './config';
import { evaluateChallenge, getDefaultChallenges, type ChallengeContext, type LoadedChallenges } from './challenges';
import { computeCareerBonuses } from './research';
import { createInitialCareerState, normalizeCareerState } from './state';
import { careerWeaponStockRequired, getCareerWeaponInfo } from './weapons';
import type {
  CareerBonuses,
  CareerEvent,
  CareerState,
  ExtractionTeamState,
  FloorState,
  LedgerEntry,
  ProductionOrderState,
  ResourceNodeState,
} from './types';

export interface CareerResult {
  ok: boolean;
  reason?: string;
  cost?: number;
  [key: string]: unknown;
}

export interface CareerEngineOptions {
  state?: CareerState;
  now?: number;
  seed?: number;
  getUnlockedResearch?: () => readonly string[];
  awardResearchPoints?: (grant: { amount: number; source: string; reason: string; idempotencyKey: string }) => {
    ok: boolean;
    duplicate?: boolean;
    reason?: string;
  };
  challenges?: LoadedChallenges;
  onChange?: (event?: CareerEvent) => void;
}

interface PowerPass {
  generation: number;
  capacity: number;
  requestedDemand: number;
  poweredDemand: number;
  deficit: boolean;
  productionPowerOk: Set<string>;
  stored: number;
}

const EPS = 1e-6;
const rand2 = (v: number): number => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export class CareerEngine {
  state: CareerState;
  readonly challengeDiagnostics: LoadedChallenges['diagnostics'];
  readonly challengeDefinitions: ChallengeDefinition[];
  private readonly options: CareerEngineOptions;
  private readonly listeners = new Set<(event: CareerEvent) => void>();
  private readonly rewardListeners = new Set<(event: CareerEvent) => void>();
  private evaluating = false;
  private lastNotify = 0;
  private ledgerOperatingAccum = 0;
  private ledgerOperatingAt = 0;

  constructor(options: CareerEngineOptions = {}) {
    this.options = options;
    const now = options.now ?? Date.now();
    this.state = options.state ? normalizeCareerState(options.state, now) : createInitialCareerState(now, options.seed);
    const loaded = options.challenges ?? getDefaultChallenges();
    this.challengeDiagnostics = loaded.diagnostics;
    this.challengeDefinitions = loaded.definitions;
    this.state.challenges.diagnostics = loaded.diagnostics.filter((d) => d.severity === 'error').length;
    if (this.options.getUnlockedResearch && this.state.columns.length > 0) {
      // Recompute derived operational status lazily on the next tick.
    }
  }

  // -------------------------------------------------------------------------
  // Subscriptions and shared helpers
  // -------------------------------------------------------------------------

  subscribe(listener: (event: CareerEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeRewards(listener: (event: CareerEvent) => void): () => void {
    this.rewardListeners.add(listener);
    return () => this.rewardListeners.delete(listener);
  }

  private unlocked(): readonly string[] {
    return this.options.getUnlockedResearch ? this.options.getUnlockedResearch() : [];
  }

  getBonuses(): CareerBonuses {
    return computeCareerBonuses(this.state, this.unlocked());
  }

  /** Dispatches events to listeners. Never lets a listener crash gameplay. */
  private dispatch(events: readonly CareerEvent[]): void {
    for (const ev of events) {
      for (const listener of this.listeners) {
        try {
          listener(ev);
        } catch (err) {
          console.warn('[FRONTIER] Career listener failed', err);
        }
      }
    }
  }

  private notify(force = false): void {
    if (!this.options.onChange) return;
    const now = Date.now();
    if (!force && now - this.lastNotify < 220) return;
    this.lastNotify = now;
    this.options.onChange();
  }

  private emit(events: CareerEvent[], now: number): void {
    this.dispatch(events);
    this.evaluateChallenges(now);
    this.notify(true);
  }

  private nextSeq(): number {
    this.state.nextOrderSeq = (this.state.nextOrderSeq % 1_000_000_000) + 1;
    return this.state.nextOrderSeq;
  }

  private id(prefix: string): string {
    return `${prefix}-${this.nextSeq()}`;
  }

  private rng(): number {
    this.state.seed = (Math.imul(this.state.seed, 1664525) + 1013904223) >>> 0;
    return this.state.seed / 4294967296;
  }

  private rngRange(min: number, max: number): number {
    return min + (max - min) * this.rng();
  }

  private get storageCapacity(): number {
    let capacity = 600;
    const bonuses = this.getBonuses();
    for (const col of this.state.columns) {
      for (const floor of col.floors) {
        if (floor.status === 'constructing' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def?.storage) capacity += def.storage * floor.level * Math.max(0.5, floor.efficiency);
      }
    }
    return Math.round(capacity * bonuses.storageCapacity);
  }

  getStorageCapacity(): number {
    return this.storageCapacity;
  }

  getAvailable(resource: string): number {
    const stock = this.state.inventory[resource] ?? 0;
    const reserved = this.state.reserved[resource] ?? 0;
    return Math.max(0, stock - reserved);
  }

  /** Adds stock without exceeding storage capacity. Returns the amount actually stored. */
  private addResourceCapped(resource: string, amount: number): number {
    if (!(amount > 0)) return 0;
    const current = this.state.inventory[resource] ?? 0;
    const room = Math.max(0, this.storageCapacity - current);
    const stored = Math.min(amount, room);
    if (stored > 0) this.state.inventory[resource] = current + stored;
    return stored;
  }

  private hasOperationalFloor(predicate: (def: FloorDef) => boolean): boolean {
    for (const col of this.state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def && predicate(def)) return true;
      }
    }
    return false;
  }

  hasActiveFactory(): boolean {
    return this.hasOperationalFloor((def) => def.factory === true);
  }

  hasActiveRecycling(): boolean {
    return this.hasOperationalFloor((def) => def.recycling === true);
  }

  getFloorCount(): number {
    let n = 0;
    for (const col of this.state.columns) n += col.floors.length;
    return n;
  }

  getMaxTeams(): number {
    const bonuses = this.getBonuses();
    let logisticsSlots = 0;
    for (const col of this.state.columns) {
      for (const floor of col.floors) {
        if (floor.type === 'logistics' && floor.status === 'operational' && floor.enabled) logisticsSlots += floor.level;
      }
    }
    return Math.min(EXTRACTION_CONFIG.maxTeamsHardCap, EXTRACTION_CONFIG.baseMaxTeams + bonuses.automation + logisticsSlots);
  }

  private pushLedger(category: LedgerEntry['category'], label: string, amount: number, now: number): void {
    this.state.ledger.unshift({
      id: `l-${this.nextSeq()}`,
      at: now,
      amount: rand2(amount),
      category,
      label,
      balance: rand2(this.state.currency),
    });
    if (this.state.ledger.length > 80) this.state.ledger.length = 80;
  }

  /** Spends currency atomically and records the expense. Fails without changes when funds are insufficient. */
  private spend(amount: number, category: LedgerEntry['category'], label: string, now: number): boolean {
    if (!(amount >= 0) || !Number.isFinite(amount)) return false;
    if (this.state.currency + EPS < amount) return false;
    this.state.currency = rand2(this.state.currency - amount);
    this.state.totalExpenses += amount;
    this.state.stats.currencySpent += amount;
    this.pushLedger(category, label, -amount, now);
    return true;
  }

  private grantCurrency(amount: number, category: LedgerEntry['category'], label: string, now: number, countIncome = true): void {
    if (!(amount > 0)) return;
    this.state.currency = rand2(this.state.currency + amount);
    if (countIncome) {
      this.state.totalIncome += amount;
      this.state.stats.currencyEarned += amount;
    }
    this.pushLedger(category, label, amount, now);
  }

  /** Checks and consumes material costs. Reserves/costs never partially apply. */
  private consumeMaterials(materials: Record<string, number>, useReserved = false): boolean {
    for (const [id, qty] of Object.entries(materials)) {
      const available = useReserved ? this.state.reserved[id] ?? 0 : this.getAvailable(id);
      if (qty > 0 && available + EPS < qty) return false;
    }
    for (const [id, qty] of Object.entries(materials)) {
      if (!(qty > 0)) continue;
      this.state.inventory[id] = Math.max(0, (this.state.inventory[id] ?? 0) - qty);
      if (useReserved) this.state.reserved[id] = Math.max(0, (this.state.reserved[id] ?? 0) - qty);
    }
    return true;
  }

  private missingMaterials(materials: Record<string, number>): string[] {
    const missing: string[] = [];
    for (const [id, qty] of Object.entries(materials)) {
      if (this.getAvailable(id) + EPS < qty) {
        const short = Math.ceil(qty - this.getAvailable(id));
        missing.push(`${CAREER_RESOURCES[id]?.name ?? id} ×${short}`);
      }
    }
    return missing;
  }

  // -------------------------------------------------------------------------
  // Finance state transitions
  // -------------------------------------------------------------------------

  private reconcileFinance(now: number, events: CareerEvent[]): void {
    const flags = this.state.flags;
    if (this.state.currency < 0 && !flags.financialDeficit) {
      flags.financialDeficit = true;
      flags.financialDeficitSince = now;
      events.push({ type: 'FinancialDeficitStarted', at: now, balance: this.state.currency });
      this.state.warnings = ['The colony is operating at a loss. Sell resources, reduce spending or restore income before reserves run out.'];
    } else if (this.state.currency >= 0 && flags.financialDeficit) {
      flags.financialDeficit = false;
      flags.financialDeficitSince = null;
      flags.financialRecoveryCount++;
      this.state.gameOver.distressSeconds = 0;
      events.push({ type: 'FinancialDeficitResolved', at: now, balance: this.state.currency, recoveries: flags.financialRecoveryCount });
      this.state.warnings = [];
    }
    if (this.state.currency < -FINANCIAL_DISTRESS_LIMIT) {
      const warning = `Debt exceeds emergency limits (−£${FINANCIAL_DISTRESS_LIMIT}). Restore a positive balance before the distress timer expires.`;
      if (!this.state.warnings.includes(warning)) this.state.warnings.push(warning);
    }
  }

  // -------------------------------------------------------------------------
  // Tutorial
  // -------------------------------------------------------------------------

  setTutorialStep(step: number): void {
    const max = 5;
    this.state.tutorial.step = Math.max(0, Math.min(max, Math.floor(step)));
    this.notify(true);
  }

  advanceTutorial(now = Date.now()): void {
    const nextStep = Math.min(5, this.state.tutorial.step + 1);
    if (this.state.tutorial.completed) {
      // Revisiting the tutorial never re-locks progression: just walk through the prompts and dismiss.
      this.state.tutorial.step = nextStep;
      this.state.tutorial.active = nextStep < 5;
      this.notify(true);
      return;
    }
    this.state.tutorial.step = nextStep;
    if (this.state.tutorial.step >= 5) this.completeTutorial(now);
    else this.notify(true);
  }

  completeTutorial(now = Date.now()): void {
    if (this.state.tutorial.completed) {
      this.state.tutorial.active = false;
      this.notify(true);
      return;
    }
    this.state.tutorial.completed = true;
    this.state.tutorial.active = false;
    this.state.tutorial.step = 5;
    this.emit([{ type: 'TutorialCompleted', at: now }], now);
  }

  revisitTutorial(): void {
    this.state.tutorial.active = true;
    this.state.tutorial.step = 0;
    this.notify(true);
  }

  dismissTutorial(): void {
    this.state.tutorial.active = false;
    this.notify(true);
  }

  // -------------------------------------------------------------------------
  // Base deployment and resource nodes
  // -------------------------------------------------------------------------

  markBaseDeployed(anchorX: number, anchorY: number, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (this.state.base.deployed) return { ok: false, reason: 'The base is already established' };
    this.state.base.x = Math.floor(anchorX);
    this.state.base.y = Math.floor(anchorY);
    this.state.base.width = 4;
    this.state.base.height = 4;
    this.state.base.deployed = true;
    this.state.base.hpRatio = 1;
    const cx = this.state.base.x + 2;
    const cy = this.state.base.y + 2;
    for (const team of this.state.teams) {
      team.x = cx;
      team.y = cy;
      team.phase = 'idle';
      team.nodeId = null;
    }
    this.generateNodes(cx, cy);
    this.state.attack.nextIn = this.rngRange(ATTACK_CONFIG.firstMinSeconds, ATTACK_CONFIG.firstMaxSeconds);
    this.state.attack.active = false;
    this.state.attack.pendingSpawn = false;
    const events: CareerEvent[] = [{ type: 'BaseDeployed', at: now, x: this.state.base.x, y: this.state.base.y }];
    this.emit(events, now);
    return { ok: true };
  }

  private generateNodes(baseCx: number, baseCy: number): void {
    if (this.state.nodes.length > 0) return;
    const lead = ['iron', 'copper', 'coal', 'stone', 'water', 'aluminium'];
    const pool = ['iron', 'iron', 'copper', 'copper', 'coal', 'stone', 'aluminium', 'aluminium', 'water', 'fuel', 'fuel', 'energy_crystal', 'energy_crystal', 'rare_earth', 'tungsten', 'titanium'];
    const nodes: ResourceNodeState[] = [];
    const total = 18;
    for (let i = 0; i < total; i++) {
      const angle = (i / total) * Math.PI * 2 + this.rngRange(-0.16, 0.16);
      const radius = i < 6 ? this.rngRange(6, 10) : this.rngRange(8.5, 18);
      const x = Math.round(baseCx + Math.cos(angle) * radius);
      const y = Math.round(baseCy + Math.sin(angle) * radius);
      const resource = i < lead.length ? lead[i] : pool[Math.floor(this.rng() * pool.length)];
      const difficulty = i < lead.length ? this.rngRange(0.9, 1.05) : this.rngRange(0.75, 1.35);
      const initial = Math.round(this.rngRange(550, 1400) * (i < lead.length ? 1.25 : 1));
      const hazard = i >= lead.length && ['energy_crystal', 'rare_earth', 'tungsten', 'titanium', 'quantum'].includes(resource) && this.rng() < 0.35 ? 'Unstable terrain' : undefined;
      nodes.push({
        id: `node-${i + 1}`,
        resource,
        x,
        y,
        remaining: initial,
        initial,
        difficulty,
        hazard,
        rate: rand2(this.rngRange(4.2, 7.2) * difficulty),
      });
    }
    this.state.nodes = nodes;
  }

  // -------------------------------------------------------------------------
  // Base expansion: columns and floors
  // -------------------------------------------------------------------------

  purchaseColumn(now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.base.deployed) return { ok: false, reason: 'Deploy the base first' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    const index = this.state.columns.reduce((max, c) => Math.max(max, c.index), -1) + 1;
    const cost = columnCost(index);
    if (this.state.currency + EPS < cost) return { ok: false, reason: `Not enough currency (need £${cost})`, cost };
    if (!this.spend(cost, 'construction', `Base column ${index + 1}`, now)) return { ok: false, reason: 'Not enough currency', cost };
    this.state.columns.push({ index, purchasedAt: now, floors: [] });
    this.state.stats.columnsPurchased++;
    const events: CareerEvent[] = [{ type: 'BaseExpanded', at: now, column: index, cost }];
    this.emit(events, now);
    return { ok: true, cost, column: index };
  }

  /** Returns the scaled build requirements for a new floor without modifying state. */
  getFloorBuildQuote(type: string): { def: FloorDef; currency: number; materials: Record<string, number>; buildSeconds: number; unlocked: boolean; reason?: string } | null {
    const def = FLOOR_DEFS[type];
    if (!def) return null;
    const bonuses = this.getBonuses();
    const scale = floorBuildScale(this.getFloorCount());
    const currency = Math.round(def.currencyCost * scale);
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(def.materials)) {
      materials[id] = Math.max(1, Math.ceil(qty * scale * (1 - bonuses.materialEfficiency)));
    }
    const unlocked = bonuses.enabledFloors.includes(type);
    return {
      def,
      currency,
      materials,
      buildSeconds: Math.max(2, Math.round((def.buildSeconds / Math.max(0.2, bonuses.constructionSpeed)) * 10) / 10),
      unlocked,
      reason: unlocked ? undefined : `Requires research: ${def.requiresResearch}`,
    };
  }

  buildFloor(columnIndex: number, type: string, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.base.deployed) return { ok: false, reason: 'Deploy the base first' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    const col = this.state.columns.find((c) => c.index === columnIndex);
    if (!col) return { ok: false, reason: 'Column has not been purchased' };
    const quote = this.getFloorBuildQuote(type);
    if (!quote) return { ok: false, reason: 'Unknown floor specialisation' };
    if (!quote.unlocked) return { ok: false, reason: `Requires research: ${quote.def.requiresResearch}` };
    if (this.state.currency + EPS < quote.currency) return { ok: false, reason: `Not enough currency (need £${quote.currency})`, cost: quote.currency };
    const missing = this.missingMaterials(quote.materials);
    if (missing.length > 0) return { ok: false, reason: `Missing materials: ${missing.join(', ')}` };
    if (!this.spend(quote.currency, 'construction', `${quote.def.name} (Column ${columnIndex + 1})`, now)) return { ok: false, reason: 'Not enough currency' };
    if (!this.consumeMaterials(quote.materials)) return { ok: false, reason: 'Missing construction materials' };
    const index = col.floors.length;
    const floor: FloorState = {
      index,
      type,
      level: 1,
      status: 'constructing',
      startedAt: now,
      completesAt: now + quote.buildSeconds * 1000,
      enabled: true,
      priority: quote.def.priority,
      efficiency: 1,
    };
    col.floors.push(floor);
    const events: CareerEvent[] = [{ type: 'FloorConstructionStarted', at: now, column: columnIndex, floor: index, floorType: type, completesAt: floor.completesAt, cost: quote.currency }];
    this.emit(events, now);
    return { ok: true, cost: quote.currency, column: columnIndex, floor: index, completesAt: floor.completesAt };
  }

  upgradeFloor(columnIndex: number, floorIndex: number, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    const floor = this.findFloor(columnIndex, floorIndex);
    if (!floor) return { ok: false, reason: 'Floor not found' };
    if (floor.status === 'constructing') return { ok: false, reason: 'Finish construction first' };
    const def = FLOOR_DEFS[floor.type];
    if (!def) return { ok: false, reason: 'Unknown floor type' };
    if (floor.level >= def.maxLevel) return { ok: false, reason: 'Maximum level reached' };
    const raw = floorUpgradeCost(def, floor.level);
    const bonuses = this.getBonuses();
    const currency = Math.round(raw.currency * (1 + 0.08 * this.getFloorCount()));
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(raw.materials)) materials[id] = Math.max(1, Math.ceil(qty * (1 - bonuses.materialEfficiency)));
    if (this.state.currency + EPS < currency) return { ok: false, reason: `Not enough currency (need £${currency})`, cost: currency };
    const missing = this.missingMaterials(materials);
    if (missing.length > 0) return { ok: false, reason: `Missing materials: ${missing.join(', ')}` };
    if (!this.spend(currency, 'construction', `Upgrade ${def.name} L${floor.level + 1}`, now)) return { ok: false, reason: 'Not enough currency' };
    this.consumeMaterials(materials);
    floor.level += 1;
    const events: CareerEvent[] = [{ type: 'FloorUpgraded', at: now, column: columnIndex, floor: floorIndex, floorType: floor.type, level: floor.level, cost: currency }];
    this.emit(events, now);
    return { ok: true, cost: currency, level: floor.level };
  }

  getFloorUpgradeQuote(columnIndex: number, floorIndex: number): { currency: number; materials: Record<string, number>; maxed: boolean } | null {
    const floor = this.findFloor(columnIndex, floorIndex);
    if (!floor) return null;
    const def = FLOOR_DEFS[floor.type];
    if (!def) return null;
    if (floor.level >= def.maxLevel) return { currency: 0, materials: {}, maxed: true };
    const raw = floorUpgradeCost(def, floor.level);
    const bonuses = this.getBonuses();
    const currency = Math.round(raw.currency * (1 + 0.08 * this.getFloorCount()));
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(raw.materials)) materials[id] = Math.max(1, Math.ceil(qty * (1 - bonuses.materialEfficiency)));
    return { currency, materials, maxed: false };
  }

  setFloorEnabled(columnIndex: number, floorIndex: number, enabled: boolean, now = Date.now()): CareerResult {
    const floor = this.findFloor(columnIndex, floorIndex);
    if (!floor) return { ok: false, reason: 'Floor not found' };
    if (floor.status === 'constructing') return { ok: false, reason: 'Under construction' };
    floor.enabled = enabled;
    floor.status = enabled ? 'operational' : 'suspended';
    floor.reason = enabled ? undefined : 'Disabled';
    floor.efficiency = enabled ? 1 : 0;
    this.emit([{ type: 'FloorToggled', at: now, column: columnIndex, floor: floorIndex, enabled }], now);
    return { ok: true };
  }

  setFloorPriority(columnIndex: number, floorIndex: number, priority: number, _now = Date.now()): CareerResult {
    const floor = this.findFloor(columnIndex, floorIndex);
    if (!floor) return { ok: false, reason: 'Floor not found' };
    floor.priority = clamp(Math.round(priority), 1, 6);
    this.notify(true);
    return { ok: true, priority: floor.priority };
  }

  findFloor(columnIndex: number, floorIndex: number): FloorState | undefined {
    const col = this.state.columns.find((c) => c.index === columnIndex);
    return col?.floors.find((f, i) => f.index === floorIndex || i === floorIndex);
  }

  // -------------------------------------------------------------------------
  // Economy: sell/use ratios, manual sales, imports
  // -------------------------------------------------------------------------

  setSellRatio(resource: string, pct: number): CareerResult {
    if (!CAREER_RESOURCES[resource]) return { ok: false, reason: 'Unknown resource' };
    if (!Number.isFinite(pct)) return { ok: false, reason: 'Ratio must be a number' };
    this.state.sellRatios[resource] = clamp(Math.round(pct), 0, 100);
    this.notify(true);
    return { ok: true, ratio: this.state.sellRatios[resource] };
  }

  getResourcePrice(resource: string): number {
    const def = CAREER_RESOURCES[resource];
    if (!def) return 0;
    return rand2(def.basePrice * this.getBonuses().sellBonus);
  }

  getImportQuote(resource: string, quantity: number): { unitPrice: number; fee: number; total: number; delaySeconds: number } | null {
    const def = CAREER_RESOURCES[resource];
    if (!def) return null;
    const qty = clamp(Math.floor(quantity), IMPORT_CONFIG.minQuantity, IMPORT_CONFIG.maxQuantity);
    const bonuses = this.getBonuses();
    const unitPrice = rand2(def.basePrice * IMPORT_CONFIG.priceMult * bonuses.importDiscount);
    const fee = rand2(IMPORT_CONFIG.feeBase + qty * IMPORT_CONFIG.feePerUnit);
    const delaySeconds = clamp(IMPORT_CONFIG.baseDelaySeconds + qty * IMPORT_CONFIG.perUnitDelaySeconds, IMPORT_CONFIG.baseDelaySeconds, IMPORT_CONFIG.maxDelaySeconds);
    return { unitPrice, fee, total: rand2(unitPrice * qty + fee), delaySeconds: Math.round(delaySeconds) };
  }

  /** Manual sale of available (unreserved) stock. Reserved production inputs can never be sold. */
  sellResource(resource: string, quantity: number, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    const def = CAREER_RESOURCES[resource];
    if (!def) return { ok: false, reason: 'Unknown resource' };
    if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, reason: 'Quantity must be greater than zero' };
    const qty = Math.min(quantity, this.getAvailable(resource));
    if (qty <= 0) return { ok: false, reason: `No available ${def.name} to sell (reserved stock cannot be sold)` };
    const price = this.getResourcePrice(resource);
    const revenue = rand2(qty * price);
    this.state.inventory[resource] = Math.max(0, (this.state.inventory[resource] ?? 0) - qty);
    this.grantCurrency(revenue, 'sale', `Sold ${Math.round(qty * 100) / 100} ${def.name}`, now);
    this.state.stats.resourcesSold += qty;
    this.state.stats.byResourceSold[resource] = (this.state.stats.byResourceSold[resource] ?? 0) + qty;
    const events: CareerEvent[] = [{ type: 'ResourceSold', at: now, resource, quantity: qty, revenue, price }];
    this.emit(events, now);
    return { ok: true, revenue, quantity: qty, price };
  }

  /** Internal distribution on extraction delivery: sells the configured share and stores the rest. */
  private distributeDelivered(resource: string, amount: number, now: number, events: CareerEvent[]): { stored: number; sold: number; revenue: number } {
    const def = CAREER_RESOURCES[resource];
    if (!def || amount <= 0) return { stored: 0, sold: 0, revenue: 0 };
    const ratio = clamp(this.state.sellRatios[resource] ?? 0, 0, 100) / 100;
    const intendedSell = amount * ratio;
    const intendedUse = amount - intendedSell;
    const stored = this.addResourceCapped(resource, intendedUse);
    const overflow = intendedUse - stored;
    const sold = intendedSell + overflow;
    let revenue = 0;
    if (sold > 0) {
      revenue = rand2(sold * this.getResourcePrice(resource));
      this.grantCurrency(revenue, 'sale', `Auto-sold ${rand2(sold)} ${def.name}`, now);
      this.state.stats.resourcesSold += sold;
      this.state.stats.byResourceSold[resource] = (this.state.stats.byResourceSold[resource] ?? 0) + sold;
      events.push({ type: 'ResourceSold', at: now, resource, quantity: sold, revenue, price: this.getResourcePrice(resource), auto: true });
    }
    return { stored, sold, revenue };
  }

  purchaseImport(resource: string, quantity: number, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    const def = CAREER_RESOURCES[resource];
    if (!def) return { ok: false, reason: 'Unknown resource' };
    if (!Number.isFinite(quantity) || quantity < IMPORT_CONFIG.minQuantity || quantity > IMPORT_CONFIG.maxQuantity) {
      return { ok: false, reason: `Import quantity must be between ${IMPORT_CONFIG.minQuantity} and ${IMPORT_CONFIG.maxQuantity}` };
    }
    const qty = Math.floor(quantity);
    const quote = this.getImportQuote(resource, qty);
    if (!quote) return { ok: false, reason: 'Unknown resource' };
    if (this.state.currency + EPS < quote.total) return { ok: false, reason: `Not enough currency (need £${quote.total})`, cost: quote.total };
    this.spend(quote.total, 'import', `Import ${qty} ${def.name}`, now);
    const order = {
      id: this.id('imp'),
      resource,
      quantity: qty,
      unitPrice: quote.unitPrice,
      deliveryFee: quote.fee,
      totalCost: quote.total,
      orderedAt: now,
      arrivesAt: now + quote.delaySeconds * 1000,
      status: 'in_transit' as const,
    };
    this.state.imports.push(order);
    if (this.state.imports.length > 40) this.state.imports.splice(0, this.state.imports.length - 40);
    const events: CareerEvent[] = [{ type: 'ImportOrdered', at: now, orderId: order.id, resource, quantity: qty, cost: quote.total, arrivesAt: order.arrivesAt }];
    this.emit(events, now);
    return { ok: true, cost: quote.total, orderId: order.id, arrivesAt: order.arrivesAt };
  }

  // -------------------------------------------------------------------------
  // Production
  // -------------------------------------------------------------------------

  getProductionQuote(weaponId: string): { recipe: { materials: Record<string, number>; seconds: number; power: number }; materials: Record<string, number>; blockedReason?: string } | null {
    const info = getCareerWeaponInfo(weaponId);
    if (!info?.recipe) return null;
    const bonuses = this.getBonuses();
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(info.recipe.materials)) {
      materials[id] = Math.max(1, Math.ceil(qty * (1 - bonuses.materialEfficiency)));
    }
    let blockedReason: string | undefined;
    if (info.modded) blockedReason = 'Community weapons are not manufacturable';
    else if (!isUnlocked(info.id, bonuses.unlockedWeapons)) blockedReason = `Requires research: ${info.research ?? 'unknown'}`;
    else if (this.state.tutorial.completed === false) blockedReason = 'Complete the placement tutorial first';
    else if (!this.hasActiveFactory()) blockedReason = 'Requires an operational Factory floor';
    else {
      const missing = this.missingMaterials(materials);
      if (missing.length > 0) blockedReason = `Missing materials: ${missing.join(', ')}`;
    }
    return { recipe: info.recipe, materials, blockedReason };
  }

  startProduction(weaponId: string, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    const info = getCareerWeaponInfo(weaponId);
    if (!info || info.modded || !info.recipe) return { ok: false, reason: 'This weapon has no manufacturing recipe' };
    const bonuses = this.getBonuses();
    if (!isUnlocked(info.id, bonuses.unlockedWeapons)) return { ok: false, reason: `Requires research: ${info.research ?? 'unknown'}` };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    if (!this.hasActiveFactory()) return { ok: false, reason: 'Requires an operational Factory floor' };
    const activeOrders = this.state.production.filter((o) => o.status === 'in_progress');
    if (activeOrders.length >= 12) return { ok: false, reason: 'Production queue is full' };
    const materials: Record<string, number> = {};
    for (const [id, qty] of Object.entries(info.recipe.materials)) {
      materials[id] = Math.max(1, Math.ceil(qty * (1 - bonuses.materialEfficiency)));
    }
    const missing = this.missingMaterials(materials);
    if (missing.length > 0) return { ok: false, reason: `Missing materials: ${missing.join(', ')}` };
    // Reserve materials: physical stock is unchanged, but reserved inputs cannot be sold or reserved twice.
    for (const [id, qty] of Object.entries(materials)) {
      this.state.reserved[id] = (this.state.reserved[id] ?? 0) + qty;
    }
    const order: ProductionOrderState = {
      id: this.id('prod'),
      weaponId: info.id,
      startedAt: now,
      remainingSeconds: info.recipe.seconds,
      totalSeconds: info.recipe.seconds,
      reserved: materials,
      power: info.recipe.power,
      status: 'in_progress',
    };
    this.state.production.push(order);
    if (this.state.production.length > 30) this.state.production.splice(0, this.state.production.length - 30);
    const events: CareerEvent[] = [{ type: 'ProductionStarted', at: now, orderId: order.id, weaponId: info.id, materials }];
    this.emit(events, now);
    return { ok: true, orderId: order.id };
  }

  cancelProduction(orderId: string, now = Date.now()): CareerResult {
    const order = this.state.production.find((o) => o.id === orderId && o.status === 'in_progress');
    if (!order) return { ok: false, reason: 'Production order not found' };
    for (const [id, qty] of Object.entries(order.reserved)) {
      this.state.reserved[id] = Math.max(0, (this.state.reserved[id] ?? 0) - qty);
    }
    order.status = 'cancelled';
    order.remainingSeconds = 0;
    this.trimProductionHistory();
    const events: CareerEvent[] = [{ type: 'ProductionCancelled', at: now, orderId, weaponId: order.weaponId }];
    this.emit(events, now);
    return { ok: true };
  }

  private trimProductionHistory(): void {
    const active = this.state.production.filter((o) => o.status === 'in_progress');
    const done = this.state.production.filter((o) => o.status !== 'in_progress').slice(-4);
    const keep = new Set([...active, ...done].map((o) => o.id));
    this.state.production = this.state.production.filter((o) => keep.has(o.id));
  }

  /** Career placement check: schematic unlocked, tutorial complete and manufactured stock available when required. */
  canPlaceWeaponInCareer(weaponId: string): { ok: boolean; reason?: string } {
    const info = getCareerWeaponInfo(weaponId);
    if (!info) return { ok: false, reason: 'Weapon is not available in Career' };
    if (!this.state.tutorial.completed) {
      // The placement tutorial uses the basic turret; nothing else is unlocked until it is completed.
      if (!info.modded && info.defaultUnlocked) return { ok: true };
      return { ok: false, reason: 'Complete the placement tutorial first' };
    }
    if (info.modded) return { ok: true };
    const bonuses = this.getBonuses();
    if (!isUnlocked(info.id, bonuses.unlockedWeapons)) return { ok: false, reason: `Locked — requires research (${info.research ?? 'schematic'})` };
    if (careerWeaponStockRequired(info.id) && (this.state.weaponStock[info.id] ?? 0) < 1) {
      return { ok: false, reason: `No ${info.name} in stock — manufacture one in a Factory first` };
    }
    return { ok: true };
  }

  consumeWeaponOnPlacement(weaponId: string, now = Date.now()): void {
    const info = getCareerWeaponInfo(weaponId);
    if (!info || !careerWeaponStockRequired(info.id)) return;
    this.state.weaponStock[info.id] = Math.max(0, (this.state.weaponStock[info.id] ?? 0) - 1);
    this.emit([{ type: 'WeaponDeployed', at: now, weaponId: info.id }], now);
  }

  // -------------------------------------------------------------------------
  // Extraction teams
  // -------------------------------------------------------------------------

  getTeamCapacity(team: ExtractionTeamState, bonuses: CareerBonuses): number {
    return Math.round(EXTRACTION_CONFIG.baseCarry * (1 + 0.1 * (team.level - 1)) * bonuses.carryCapacity);
  }

  getTeamSpeed(team: ExtractionTeamState, bonuses: CareerBonuses): number {
    return EXTRACTION_CONFIG.baseSpeed * (1 + 0.08 * (team.level - 1)) * bonuses.travelSpeed;
  }

  hireTeam(now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.base.deployed) return { ok: false, reason: 'Deploy the base first' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    if (this.state.teams.length >= this.getMaxTeams()) return { ok: false, reason: 'No team slots — build Logistics floors or research Automated Dispatch' };
    const cost = this.state.nextTeamCost;
    if (this.state.currency + EPS < cost) return { ok: false, reason: `Not enough currency (need £${cost})`, cost };
    this.spend(cost, 'other', 'Hire extraction team', now);
    const id = this.state.teams.reduce((max, t) => Math.max(max, t.id), 0) + 1;
    const bonuses = this.getBonuses();
    const cx = (this.state.base.x ?? 0) + 2;
    const cy = (this.state.base.y ?? 0) + 2;
    const team: ExtractionTeamState = {
      id,
      nodeId: null,
      phase: 'idle',
      x: cx,
      y: cy,
      level: 1,
      carryResource: null,
      carryAmount: 0,
      carryCapacity: 0,
      phaseTime: 0,
    };
    team.carryCapacity = this.getTeamCapacity(team, bonuses);
    this.state.teams.push(team);
    this.state.nextTeamCost = Math.round(EXTRACTION_CONFIG.teamCostBase * Math.pow(EXTRACTION_CONFIG.teamCostGrowth, this.state.teams.length));
    const events: CareerEvent[] = [{ type: 'TeamHired', at: now, teamId: id, cost }];
    this.emit(events, now);
    return { ok: true, teamId: id, cost };
  }

  upgradeTeam(teamId: number, now = Date.now()): CareerResult {
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    const team = this.state.teams.find((t) => t.id === teamId);
    if (!team) return { ok: false, reason: 'Team not found' };
    if (team.phase !== 'idle') return { ok: false, reason: 'Team must be idle at base to upgrade' };
    if (team.level >= 5) return { ok: false, reason: 'Team is at maximum level' };
    const cost = Math.round(90 * Math.pow(1.8, team.level - 1));
    if (this.state.currency + EPS < cost) return { ok: false, reason: `Not enough currency (need £${cost})`, cost };
    this.spend(cost, 'other', `Upgrade extraction team ${team.id}`, now);
    team.level += 1;
    team.carryCapacity = this.getTeamCapacity(team, this.getBonuses());
    this.emit([{ type: 'TeamUpgraded', at: now, teamId, level: team.level, cost }], now);
    return { ok: true, cost, level: team.level };
  }

  assignTeam(teamId: number, nodeId: string | null, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    const team = this.state.teams.find((t) => t.id === teamId);
    if (!team) return { ok: false, reason: 'Team not found' };
    if (nodeId === null) {
      if (team.phase === 'extracting') {
        // Recall: keep what is extracted and return to base.
        team.phase = 'returning';
        team.nodeId = null;
        this.emit([{ type: 'TeamRecalled', at: now, teamId }], now);
        return { ok: true };
      }
      team.nodeId = null;
      team.phase = team.carryAmount > 0 ? 'returning' : 'idle';
      this.notify(true);
      return { ok: true };
    }
    const node = this.state.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, reason: 'Resource node not found' };
    if (node.remaining <= 0) return { ok: false, reason: 'Resource node is depleted' };
    if (team.phase !== 'idle') return { ok: false, reason: 'Team is already deployed — recall it first' };
    team.nodeId = node.id;
    team.phase = 'outbound';
    team.phaseTime = 0;
    team.carryResource = node.resource;
    team.carryAmount = 0;
    team.carryCapacity = this.getTeamCapacity(team, this.getBonuses());
    const events: CareerEvent[] = [{ type: 'TeamDeployed', at: now, teamId, nodeId, resource: node.resource }];
    this.emit(events, now);
    return { ok: true, teamId, nodeId };
  }

  private depositCarry(team: ExtractionTeamState, now: number, events: CareerEvent[]): void {
    if (team.carryAmount <= 0 || !team.carryResource) {
      team.carryAmount = 0;
      team.carryResource = null;
      return;
    }
    const resource = team.carryResource;
    const amount = team.carryAmount;
    const { stored, sold, revenue } = this.distributeDelivered(resource, amount, now, events);
    this.state.stats.resourcesExtracted += 0;
    team.carryAmount = 0;
    team.carryResource = null;
    if (this.state.flags.extractionInterrupted) {
      this.state.flags.extractionInterrupted = false;
      this.state.flags.extractionRecoveryCount++;
      events.push({ type: 'ExtractionOperationRecovered', at: now });
    }
    events.push({ type: 'ResourceDelivered', at: now, teamId: team.id, resource, quantity: amount, stored, sold, revenue });
    if (revenue > 0) {
      events.push({ type: 'ResourceSold', at: now, resource, quantity: sold, revenue, price: this.getResourcePrice(resource), auto: true });
    }
  }

  // -------------------------------------------------------------------------
  // Salvage and combat rewards
  // -------------------------------------------------------------------------

  processSalvage(amount: number, now = Date.now()): CareerResult {
    if (this.state.gameOver.active) return { ok: false, reason: 'The colony has failed' };
    if (!this.state.tutorial.completed) return { ok: false, reason: 'Complete the placement tutorial first' };
    if (!this.hasActiveRecycling()) return { ok: false, reason: 'Requires an operational Salvage & Recycling floor' };
    if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: 'Amount must be greater than zero' };
    const available = this.getAvailable('salvage');
    const qty = Math.min(available, amount);
    if (qty < 1) return { ok: false, reason: 'No available salvage to process' };
    const bonuses = this.getBonuses();
    this.state.inventory.salvage = Math.max(0, (this.state.inventory.salvage ?? 0) - qty);
    const produced: Record<string, number> = {};
    for (const [id, per10] of Object.entries(SALVAGE_RECIPE)) {
      const yieldQty = Math.floor((qty / 10) * per10 * bonuses.salvageYield);
      if (yieldQty <= 0) continue;
      const stored = this.addResourceCapped(id, yieldQty);
      if (stored > 0) produced[id] = stored;
    }
    this.state.stats.salvageProcessed += qty;
    const events: CareerEvent[] = [{ type: 'SalvageProcessed', at: now, amount: qty, produced }];
    this.emit(events, now);
    return { ok: true, amount: qty, produced };
  }

  /** Called by the session for every defeated enemy. Currency is credited by the match simulation; salvage is handled here. */
  recordEnemyKill(enemyType: string, reward: number, now = Date.now()): void {
    const events: CareerEvent[] = [];
    this.state.stats.enemiesDefeated++;
    this.state.stats.byEnemyDefeated[enemyType] = (this.state.stats.byEnemyDefeated[enemyType] ?? 0) + 1;
    events.push({ type: 'EnemyDefeated', at: now, enemyType, reward });
    const bonuses = this.getBonuses();
    const canSalvage = this.hasActiveRecycling() || bonuses.salvageYield > 1.001;
    if (canSalvage) {
      const base = reward >= 150 ? 10 : reward >= 60 ? 5 : reward >= 25 ? 3 : 1;
      const amount = Math.round(base * bonuses.salvageYield);
      const stored = this.addResourceCapped('salvage', amount);
      if (stored > 0) {
        this.state.stats.salvageCollected += stored;
        events.push({ type: 'SalvageRecovered', at: now, enemyType, amount: stored });
      }
    }
    this.emit(events, now);
  }

  recordInfrastructureLost(kind: string, now = Date.now()): void {
    this.state.stats.structuresLost++;
    this.state.flags.infrastructureLost++;
    if (kind === 'turret' || kind === 'base' || kind === 'generator' || kind === 'extraction') {
      // Track interrupted operations for recovery challenges.
      if (kind === 'base' || kind === 'turret') this.state.flags.extractionInterrupted = this.state.flags.extractionInterrupted || false;
    }
    if (kind === 'extraction') this.state.flags.extractionInterrupted = true;
    this.emit([{ type: 'InfrastructureDestroyed', at: now, kind }], now);
  }

  /** Called when hostile fire interrupts an active extraction operation; the next completed delivery counts as a recovery. */
  recordExtractionInterrupted(): void {
    if (this.state.teams.some((t) => t.phase !== 'idle')) this.state.flags.extractionInterrupted = true;
  }

  recordInfrastructureRecovered(now = Date.now()): void {
    if (this.state.flags.infrastructureLost > this.state.flags.infrastructureRecoveryCount) {
      this.state.flags.infrastructureRecoveryCount++;
      this.emit([{ type: 'InfrastructureRecovered', at: now, recoveries: this.state.flags.infrastructureRecoveryCount }], now);
    }
  }

  recordBaseHpRatio(ratio: number): void {
    this.state.base.hpRatio = clamp(ratio, 0, 1);
  }

  // -------------------------------------------------------------------------
  // Attack director (spawning is executed by the session)
  // -------------------------------------------------------------------------

  takePendingAttack(): { composition: string[]; tier: number } | null {
    if (!this.state.attack.pendingSpawn) return null;
    this.state.attack.pendingSpawn = false;
    return { composition: [...this.state.attack.composition], tier: this.state.attack.tier };
  }

  private beginAttack(now: number): void {
    const tier = Math.min(ATTACK_CONFIG.maxTier, Math.floor(this.state.stats.attacksSurvived / ATTACK_CONFIG.attacksPerTier));
    const rules = ATTACK_COMPOSITIONS.filter((r) => r.minTier <= tier);
    const rule = rules[rules.length - 1] ?? ATTACK_COMPOSITIONS[0];
    const count = Math.round(this.rngRange(rule.minCount, rule.maxCount));
    const composition: string[] = [];
    for (let i = 0; i < count; i++) composition.push(rule.types[Math.floor(this.rng() * rule.types.length)]);
    // Higher tiers occasionally include a heavier escort.
    if (tier >= 3 && this.rng() < 0.55) composition.push('tank');
    if (tier >= 5 && this.rng() < 0.35) composition.push('siege');
    this.state.attack.active = true;
    this.state.attack.tier = tier;
    this.state.attack.composition = composition;
    this.state.attack.pendingSpawn = true;
    this.state.stats.attacksStarted++;
    this.emit([{ type: 'AttackStarted', at: now, tier, composition: [...composition] }], now);
  }

  attackSurvived(now = Date.now()): void {
    if (!this.state.attack.active) return;
    this.state.attack.active = false;
    this.state.attack.composition = [];
    this.state.attack.pendingSpawn = false;
    this.state.attack.lastClearedAt = now;
    this.state.stats.attacksSurvived++;
    this.state.flags.attacksSurvived = this.state.stats.attacksSurvived;
    const delayRange = Math.max(ATTACK_CONFIG.minDelaySeconds, ATTACK_CONFIG.baseMaxSeconds - this.state.stats.attacksSurvived * ATTACK_CONFIG.scalingSecondsPerAttack);
    this.state.attack.nextIn = clamp(this.rngRange(Math.max(ATTACK_CONFIG.minSeconds, delayRange - 24), delayRange), ATTACK_CONFIG.minDelaySeconds, ATTACK_CONFIG.maxDelaySeconds);
    this.emit([{ type: 'AttackSurvived', at: now, attacksSurvived: this.state.stats.attacksSurvived, nextIn: this.state.attack.nextIn }], now);
  }

  triggerGameOver(reason: string, now = Date.now()): void {
    if (this.state.gameOver.active) return;
    this.state.gameOver.active = true;
    this.state.gameOver.reason = reason;
    this.state.gameOver.at = now;
    this.state.attack.active = false;
    this.state.attack.pendingSpawn = false;
    this.emit([{ type: 'GameOver', at: now, reason }], now);
  }

  /**
   * Folds cash earned or spent outside the colony ledger (match simulation
   * bounties, turret purchases, repairs) into the single Career wallet.
   */
  applyExternalCash(newBalance: number, delta: number, reason: 'combat' | 'field', now = Date.now()): void {
    if (!Number.isFinite(newBalance) || !Number.isFinite(delta) || Math.abs(delta) < 0.0001) {
      this.state.currency = rand2(newBalance);
      return;
    }
    const before = this.state.currency;
    this.state.currency = rand2(newBalance);
    if (delta > 0) {
      this.state.totalIncome += delta;
      this.state.stats.currencyEarned += delta;
      this.pushLedger(reason === 'combat' ? 'combat' : 'other', reason === 'combat' ? 'Combat bounties' : 'Field income', delta, now);
    } else {
      this.state.totalExpenses += -delta;
      this.state.stats.currencySpent += -delta;
      this.pushLedger(reason === 'combat' ? 'other' : 'other', reason === 'combat' ? 'Field expenditure' : 'Turret construction & upgrades', delta, now);
    }
    const events: CareerEvent[] = [{ type: 'CurrencySynced', at: now, delta, before, balance: this.state.currency }];
    this.reconcileFinance(now, events);
    this.emit(events, now);
  }

  // -------------------------------------------------------------------------
  // Tick: construction, power, water, upkeep, imports, production, teams
  // -------------------------------------------------------------------------

  private tickPower(dt: number): PowerPass {
    const state = this.state;
    const bonuses0 = this.getBonuses();
    // 1. Classify floors; reset power allocations.
    const generationFloors: FloorState[] = [];
    const consumerFloors: FloorState[] = [];
    let baseGeneration = BASE_POWER_GENERATION * bonuses0.powerGeneration;
    let capacity = 0;
    for (const col of state.columns) {
      for (const floor of col.floors) {
        const def = FLOOR_DEFS[floor.type];
        if (!def) continue;
        if (floor.status === 'constructing') continue;
        if (!floor.enabled) {
          floor.status = 'suspended';
          floor.reason = 'Disabled';
          floor.efficiency = 0;
          continue;
        }
        if (def.powerStorage) capacity += def.powerStorage * floor.level * bonuses0.powerStorage;
        if (def.power < 0) {
          floor.status = 'operational';
          floor.reason = undefined;
          floor.efficiency = 1;
          generationFloors.push(floor);
        } else {
          consumerFloors.push(floor);
          // Provisional operational status for bonus calculation; finalised below.
          floor.status = 'operational';
        }
      }
    }
    let generation = baseGeneration;
    for (const floor of generationFloors) {
      const def = FLOOR_DEFS[floor.type];
      generation += -def.power * floor.level * bonuses0.powerGeneration;
      floor.efficiency = 1;
    }
    const bonusesPower = this.getBonuses();
    generation = baseGeneration + generationFloors.reduce((sum, f) => sum + -FLOOR_DEFS[f.type].power * f.level * bonusesPower.powerGeneration, 0);
    capacity = 0;
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status === 'constructing' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def?.powerStorage) capacity += def.powerStorage * floor.level * bonusesPower.powerStorage;
      }
    }

    // 2. Allocate generation to consumer floors in priority order.
    consumerFloors.sort((a, b) => a.priority - b.priority || a.index - b.index);
    const floorNeeds = new Map<FloorState, number>();
    let requestedDemand = 0;
    for (const floor of consumerFloors) {
      const def = FLOOR_DEFS[floor.type];
      const need = def.power * floor.level * bonusesPower.powerEfficiency;
      floorNeeds.set(floor, need);
      requestedDemand += need;
    }
    const activeOrders = state.production.filter((o) => o.status === 'in_progress');
    for (const order of activeOrders) requestedDemand += order.power;

    const storedAvail = dt > 0 ? state.power.stored / dt : 0;
    let remainingPower = generation + Math.max(0, storedAvail);
    const productionPowerOk = new Set<string>();
    let poweredDemand = 0;
    for (const floor of consumerFloors) {
      const need = floorNeeds.get(floor) ?? 0;
      if (remainingPower + EPS >= need) {
        remainingPower -= need;
        poweredDemand += need;
        floor.status = 'operational';
        if (floor.reason === 'Insufficient power') floor.reason = undefined;
        // efficiency set during water pass (defaults to 1)
        if (floor.efficiency <= 0) floor.efficiency = 1;
      } else {
        floor.status = 'suspended';
        floor.reason = 'Insufficient power';
        floor.efficiency = 0;
      }
    }
    for (const order of activeOrders) {
      if (remainingPower + EPS >= order.power) {
        remainingPower -= order.power;
        poweredDemand += order.power;
        productionPowerOk.add(order.id);
      }
    }
    // 3. Battery buffer and capacity.
    const deficit = requestedDemand > generation + EPS;
    let stored = state.power.stored;
    if (poweredDemand > generation) {
      const draw = (poweredDemand - generation) * dt;
      stored = Math.max(0, stored - draw);
    } else {
      stored = Math.min(capacity, stored + (generation - poweredDemand) * dt);
    }
    if (capacity <= 0) stored = 0;
    return { generation, capacity, requestedDemand, poweredDemand, deficit, productionPowerOk, stored };
  }

  private tickWater(dt: number): { shortage: boolean } {
    const state = this.state;
    const bonuses = this.getBonuses();
    const cap = this.storageCapacity;
    // Water-generating floors add water first.
    let produced = 0;
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def && def.water !== undefined && def.water < 0) {
          produced += -def.water * floor.level * bonuses.waterEfficiency * dt;
        }
      }
    }
    if (produced > 0) {
      const current = state.inventory.water ?? 0;
      state.inventory.water = Math.min(cap, current + produced);
    }
    const consumers: FloorState[] = [];
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def && def.water !== undefined && def.water > 0) consumers.push(floor);
      }
    }
    consumers.sort((a, b) => a.priority - b.priority || a.index - b.index);
    let shortage = false;
    let water = state.inventory.water ?? 0;
    for (const floor of consumers) {
      const def = FLOOR_DEFS[floor.type];
      const need = def.water! * floor.level * dt;
      if (water + EPS >= need) {
        water -= need;
        floor.efficiency = Math.min(1.5, 1 * bonuses.floorEfficiency);
        if (floor.reason === 'Water shortage') floor.reason = undefined;
      } else {
        floor.efficiency = 0.5 * Math.min(1.5, bonuses.floorEfficiency);
        floor.reason = 'Water shortage';
        shortage = true;
      }
    }
    // Non-water consumers receive the standard efficiency multiplier.
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (!def) continue;
        if (def.water !== undefined && def.water > 0) continue;
        floor.efficiency = Math.min(1.5, bonuses.floorEfficiency);
      }
    }
    state.inventory.water = Math.max(0, water);
    return { shortage };
  }

  private finishProduction(order: ProductionOrderState, now: number, events: CareerEvent[]): void {
    for (const [id, qty] of Object.entries(order.reserved)) {
      this.state.inventory[id] = Math.max(0, (this.state.inventory[id] ?? 0) - qty);
      this.state.reserved[id] = Math.max(0, (this.state.reserved[id] ?? 0) - qty);
    }
    order.status = 'completed';
    order.remainingSeconds = 0;
    this.state.weaponStock[order.weaponId] = (this.state.weaponStock[order.weaponId] ?? 0) + 1;
    this.state.stats.weaponsManufactured++;
    const info = getCareerWeaponInfo(order.weaponId);
    events.push({ type: 'WeaponManufactured', at: now, orderId: order.id, weaponId: order.weaponId, name: info?.name ?? order.weaponId });
  }

  tick(dt: number, now = Date.now()): void {
    const state = this.state;
    if (state.gameOver.active || !(dt > 0)) return;
    const d = Math.min(dt, 0.5);
    const prevSecond = Math.floor(state.totalPlaySeconds);
    state.totalPlaySeconds += d;
    state.stats.timeSurvived += d;
    state.lastTickAt = now;
    const events: CareerEvent[] = [];

    // 1. Finish construction.
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status === 'constructing' && now >= floor.completesAt) {
          floor.status = floor.enabled ? 'operational' : 'suspended';
          floor.reason = floor.enabled ? undefined : 'Disabled';
          floor.efficiency = floor.enabled ? 1 : 0;
          state.stats.floorsBuilt++;
          events.push({ type: 'FloorConstructed', at: now, column: col.index, floor: floor.index, floorType: floor.type, level: floor.level });
        }
      }
    }

    // 2. Power + water allocate operational status and efficiency.
    const power = this.tickPower(d);
    const water = this.tickWater(d);
    // 3. Recompute bonuses from the freshly settled floors.
    const bonuses = this.getBonuses();

    // 4. Operating expenses.
    let upkeep = BASE_ADMIN_UPKEEP + state.teams.length * TEAM_UPKEEP;
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status === 'constructing') continue;
        const def = FLOOR_DEFS[floor.type];
        if (!def || !floor.enabled) continue;
        const statusFactor = floor.status === 'operational' ? 1 : 0.35;
        upkeep += def.upkeep * (1 + 0.2 * (floor.level - 1)) * statusFactor;
      }
    }
    upkeep *= bonuses.operatingCost;
    if (upkeep > 0) {
      state.currency = rand2(state.currency - upkeep * d);
      state.totalExpenses += upkeep * d;
      state.stats.currencySpent += upkeep * d;
      this.ledgerOperatingAccum += upkeep * d;
      if (now - this.ledgerOperatingAt >= 4000 && this.ledgerOperatingAccum >= 0.5) {
        this.ledgerOperatingAt = now;
        this.pushLedger('operating', 'Operating costs', -this.ledgerOperatingAccum, now);
        this.ledgerOperatingAccum = 0;
      }
    }
    this.reconcileFinance(now, events);

    // 5. Imports arriving during this tick.
    for (const order of state.imports) {
      if (order.status !== 'in_transit' || now < order.arrivesAt) continue;
      order.status = 'delivered';
      const stored = this.addResourceCapped(order.resource, order.quantity);
      const lost = order.quantity - stored;
      state.stats.resourcesImported += stored;
      events.push({ type: 'ImportDelivered', at: now, orderId: order.id, resource: order.resource, quantity: stored, lost });
      if (lost > 0.001) state.warnings.push(`Import overflow: ${rand2(lost)} ${CAREER_RESOURCES[order.resource]?.name ?? order.resource} was lost to storage limits.`);
    }

    // 6. Production progress.
    const factoryOk = this.hasActiveFactory();
    for (const order of state.production) {
      if (order.status !== 'in_progress') continue;
      if (!factoryOk || !power.productionPowerOk.has(order.id)) continue;
      order.remainingSeconds -= d * bonuses.productionSpeed;
      if (order.remainingSeconds <= 0) this.finishProduction(order, now, events);
    }
    this.trimProductionHistory();

    // 7. Research labs generate progress; converted to research points in batches.
    let researchProgressGain = 0;
    for (const col of state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (!def?.researchRate) continue;
        researchProgressGain += (def.researchRate / 100) * floor.level * Math.max(0.5, floor.efficiency) * d;
      }
    }
    state.researchProgress += researchProgressGain * bonuses.researchSpeed;
    while (state.researchProgress >= RESEARCH_POINTS_PER_LAB_SECONDS) {
      const grantKey = `career-lab-rp:${state.challenges.counters['career:labRp'] ?? 0}`;
      const result = this.options.awardResearchPoints?.({ amount: 1, source: 'research-lab', reason: 'Research laboratory output', idempotencyKey: grantKey });
      if (!result || !result.ok) {
        if (result?.duplicate) {
          // Already granted in an earlier process: consume progress and continue.
          state.challenges.counters['career:labRp'] = (state.challenges.counters['career:labRp'] ?? 0) + 1;
          state.researchProgress -= RESEARCH_POINTS_PER_LAB_SECONDS;
          continue;
        }
        break;
      }
      state.challenges.counters['career:labRp'] = (state.challenges.counters['career:labRp'] ?? 0) + 1;
      state.researchProgress -= RESEARCH_POINTS_PER_LAB_SECONDS;
      events.push({ type: 'ResearchPointGenerated', at: now, amount: 1, source: 'research-lab' });
    }

    // 8. Extraction teams.
    this.tickTeams(d, now, bonuses, events);

    // 9. Publish power/water state and transitions.
    const wasDeficit = state.flags.powerDeficit;
    state.power = {
      stored: power.stored,
      capacity: power.capacity,
      generation: power.generation,
      consumption: power.requestedDemand,
      deficit: power.deficit,
    };
    if (power.deficit && !wasDeficit) {
      state.flags.powerDeficit = true;
      events.push({ type: 'PowerDeficitStarted', at: now });
      state.warnings.push('Power deficit: consumption exceeds generation. Floors are being suspended by priority.');
    } else if (!power.deficit && wasDeficit) {
      state.flags.powerDeficit = false;
      state.flags.powerRecoveryCount++;
      events.push({ type: 'PowerDeficitResolved', at: now, recoveries: state.flags.powerRecoveryCount });
      state.warnings = state.warnings.filter((w) => !w.startsWith('Power deficit'));
    }
    const wasWater = state.flags.waterShortage;
    state.flags.waterShortage = water.shortage;
    if (water.shortage && !wasWater) events.push({ type: 'WaterShortageStarted', at: now });
    else if (!water.shortage && wasWater) events.push({ type: 'WaterShortageResolved', at: now });

    // 10. Economic distress timer / game over.
    if (state.currency < -FINANCIAL_DISTRESS_LIMIT) {
      state.gameOver.distressSeconds += d;
      if (state.gameOver.distressSeconds >= FINANCIAL_DISTRESS_SECONDS) {
        this.triggerGameOver('Economic collapse — the colony could not sustain its operating costs.', now);
        return;
      }
    } else {
      state.gameOver.distressSeconds = 0;
    }

    // 11. Randomised attack director.
    if (state.base.deployed && !state.attack.active && !state.gameOver.active) {
      state.attack.nextIn -= d;
      if (state.attack.nextIn <= 0) this.beginAttack(now);
    }

    if (events.length > 0) this.dispatch(events);
    const secondChanged = Math.floor(state.totalPlaySeconds) !== prevSecond;
    if (events.length > 0 || secondChanged) this.evaluateChallenges(now);
    this.notify(secondChanged);
  }

  private tickTeams(dt: number, now: number, bonuses: CareerBonuses, events: CareerEvent[]): void {
    const state = this.state;
    if (!state.base.deployed || state.base.x === null || state.base.y === null) return;
    const homeX = state.base.x + 2;
    const homeY = state.base.y + 2;
    for (const team of state.teams) {
      const speed = this.getTeamSpeed(team, bonuses);
      const capacity = Math.max(team.carryAmount, this.getTeamCapacity(team, bonuses));
      team.carryCapacity = capacity;
      if (team.phase === 'idle' || !team.nodeId) continue;
      const node = state.nodes.find((n) => n.id === team.nodeId);
      if (team.phase === 'outbound') {
        if (!node || node.remaining <= 0) {
          team.phase = 'returning';
          continue;
        }
        const tx = node.x + 0.5;
        const ty = node.y + 0.5;
        const dist = Math.hypot(tx - team.x, ty - team.y);
        const step = speed * dt;
        if (step >= dist) {
          team.x = tx;
          team.y = ty;
          team.phase = 'extracting';
          team.phaseTime = 0;
        } else {
          team.x += ((tx - team.x) / dist) * step;
          team.y += ((ty - team.y) / dist) * step;
        }
        continue;
      }
      if (team.phase === 'extracting') {
        if (!node || node.remaining <= 0) {
          team.phase = 'returning';
          continue;
        }
        const room = capacity - team.carryAmount;
        if (room <= EPS) {
          team.phase = 'returning';
          continue;
        }
        const rate = node.rate * bonuses.extractionSpeed * (1 + 0.12 * (team.level - 1)) * Math.max(0.5, node.difficulty);
        const amount = Math.min(room, node.remaining, rate * dt);
        node.remaining = Math.max(0, node.remaining - amount);
        team.carryResource = node.resource;
        team.carryAmount += amount;
        team.x = node.x + 0.5;
        team.y = node.y + 0.5;
        team.phaseTime += dt;
        // Accumulate extraction statistics as material is actually removed from the node.
        this.state.stats.resourcesExtracted += amount;
        this.state.stats.byResourceExtracted[node.resource] = (this.state.stats.byResourceExtracted[node.resource] ?? 0) + amount;
        events.push({ type: 'ResourceExtracted', at: now, teamId: team.id, nodeId: node.id, resource: node.resource, amount });
        if (team.carryAmount >= capacity - EPS || node.remaining <= EPS) team.phase = 'returning';
        continue;
      }
      if (team.phase === 'returning') {
        const dist = Math.hypot(homeX - team.x, homeY - team.y);
        const step = speed * dt;
        if (step >= dist) {
          team.x = homeX;
          team.y = homeY;
          this.depositCarry(team, now, events);
          const stillThere = node && node.remaining > 0;
          if (stillThere && bonuses.automation > 0 && team.nodeId) {
            // Automated dispatch: research unlocks continuous round trips.
            team.phase = 'outbound';
            team.phaseTime = 0;
          } else {
            team.phase = 'idle';
            team.nodeId = null;
          }
        } else {
          team.x += ((homeX - team.x) / dist) * step;
          team.y += ((homeY - team.y) / dist) * step;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Challenge evaluation and rewards
  // -------------------------------------------------------------------------

  private challengeContext(): ChallengeContext {
    return { state: this.state, unlockedResearchCount: this.unlocked().length };
  }

  private completeChallenge(def: ChallengeDefinition, now: number): CareerEvent {
    const rewards = def.rewards;
    this.state.challenges.completed[def.id] = { completedAt: now, rewardsGranted: true };
    this.state.challenges.counters[`completed:${def.id}`] = (this.state.challenges.counters[`completed:${def.id}`] ?? 0) + 1;
    const granted: Record<string, unknown> = {};
    if (rewards.currency && rewards.currency > 0) {
      this.grantCurrency(rewards.currency, 'challenge', `Challenge reward: ${def.name}`, now, false);
      granted.currency = rewards.currency;
    }
    if (rewards.resources) {
      const storedMap: Record<string, number> = {};
      for (const [id, qty] of Object.entries(rewards.resources)) {
        const stored = this.addResourceCapped(id, qty);
        if (stored > 0) storedMap[id] = stored;
      }
      granted.resources = storedMap;
    }
    if (rewards.research_points && rewards.research_points > 0) {
      const result = this.options.awardResearchPoints?.({
        amount: rewards.research_points,
        source: 'challenge',
        reason: `Challenge completed: ${def.name}`,
        idempotencyKey: `challenge:${def.id}:rp`,
      });
      granted.researchPoints = result?.ok ? rewards.research_points : 0;
      if (result && result.ok) this.state.stats.researchCompleted += 0;
    }
    if (rewards.unlock) {
      for (const u of rewards.unlock) {
        if (!this.state.unlocks.includes(u)) this.state.unlocks.push(u);
      }
      granted.unlocks = [...rewards.unlock];
    }
    return { type: 'ChallengeCompleted', at: now, challengeId: def.id, name: def.name, rewards: granted };
  }

  evaluateChallenges(now = Date.now()): void {
    if (this.evaluating) return;
    this.evaluating = true;
    const completedEvents: CareerEvent[] = [];
    try {
      for (let pass = 0; pass < 6; pass++) {
        const ctx = this.challengeContext();
        let progressed = false;
        for (const def of this.challengeDefinitions) {
          if (this.state.challenges.completed[def.id] && !def.repeatable) continue;
          let evaluation;
          try {
            evaluation = evaluateChallenge(def, ctx);
          } catch (err) {
            console.warn('[FRONTIER] Challenge evaluation failed', def.id, err);
            continue;
          }
          if (!evaluation.completed) continue;
          if (def.prerequisites?.some((p) => !this.state.challenges.completed[p])) continue;
          completedEvents.push(this.completeChallenge(def, now));
          progressed = true;
        }
        if (!progressed) break;
      }
    } finally {
      this.evaluating = false;
    }
    if (completedEvents.length > 0) {
      this.dispatch(completedEvents);
      for (const ev of completedEvents) for (const listener of this.rewardListeners) listener(ev);
      this.notify(true);
    }
  }

  /** Snapshots a plain state object safe for persistence/export. */
  exportState(): CareerState {
    return JSON.parse(JSON.stringify(this.state)) as CareerState;
  }

  /** Replaces state after a validated save import and re-evaluates derived flags. */
  replaceState(raw: unknown, now = Date.now()): void {
    this.state = normalizeCareerState(raw, now);
    this.state.challenges.diagnostics = this.challengeDiagnostics.filter((d) => d.severity === 'error').length;
    this.notify(true);
  }

  // -------------------------------------------------------------------------
  // Summary helpers for UI
  // -------------------------------------------------------------------------

  getOperatingRate(): { income: number; expenses: number; net: number } {
    // Projected steady-state figures for display; actual values come from transactions.
    const bonuses = this.getBonuses();
    let expenses = (BASE_ADMIN_UPKEEP + this.state.teams.length * TEAM_UPKEEP) * bonuses.operatingCost;
    for (const col of this.state.columns) {
      for (const floor of col.floors) {
        if (floor.status === 'constructing' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (!def) continue;
        const factor = floor.status === 'operational' ? 1 : 0.35;
        expenses += def.upkeep * (1 + 0.2 * (floor.level - 1)) * factor * bonuses.operatingCost;
      }
    }
    let income = 0;
    for (const col of this.state.columns) {
      for (const floor of col.floors) {
        if (floor.status !== 'operational' || !floor.enabled) continue;
        const def = FLOOR_DEFS[floor.type];
        if (def?.researchRate) income += 0; // research points are not currency
      }
    }
    // Expected extraction income is conservative: teams carrying a load estimated at average resource price.
    const avgPrice = 3.2 * bonuses.sellBonus;
    for (const team of this.state.teams) {
      if (team.phase === 'idle' && !team.nodeId) continue;
      const cap = Math.max(1, team.carryCapacity);
      const speed = this.getTeamSpeed(team, bonuses);
      const dist = 10;
      const cycle = (dist * 2) / speed + cap / (EXTRACTION_CONFIG.baseRate * bonuses.extractionSpeed) + 1;
      const avgSellRatio = this.state.sellRatios.iron / 100;
      income += (cap / cycle) * avgPrice * Math.max(0.25, avgSellRatio);
    }
    return { income: rand2(income), expenses: rand2(expenses), net: rand2(income - expenses) };
  }

  getOrderedResources(): string[] {
    return [...RESOURCE_ORDER];
  }

  getFloorOrder(): string[] {
    return [...FLOOR_ORDER];
  }
}

function isUnlocked(weaponId: string, unlockedWeapons: readonly string[]): boolean {
  return unlockedWeapons.includes(weaponId);
}

/** Pure helper used by tests and the service to create an engine wired to progression. */
export function createCareerEngine(options: CareerEngineOptions = {}): CareerEngine {
  return new CareerEngine(options);
}
