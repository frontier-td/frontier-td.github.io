// Career (colony development) domain types. Pure data contracts shared by the
// simulation-facing runtime, the persistent service, UI and save import tools.

export type FloorStatus = 'constructing' | 'operational' | 'suspended';

export interface FloorState {
  index: number;
  type: string;
  level: number;
  status: FloorStatus;
  startedAt: number;
  completesAt: number;
  enabled: boolean;
  priority: number;
  /** Operational efficiency 0..1 after power/water/priority effects. */
  efficiency: number;
  reason?: string;
}

export interface BaseColumnState {
  index: number;
  purchasedAt: number;
  floors: FloorState[];
}

export interface ImportOrderState {
  id: string;
  resource: string;
  quantity: number;
  unitPrice: number;
  deliveryFee: number;
  totalCost: number;
  orderedAt: number;
  arrivesAt: number;
  status: 'in_transit' | 'delivered' | 'cancelled';
}

export interface ProductionOrderState {
  id: string;
  weaponId: string;
  startedAt: number;
  remainingSeconds: number;
  totalSeconds: number;
  reserved: Record<string, number>;
  power: number;
  status: 'in_progress' | 'completed' | 'cancelled';
}

export interface ResourceNodeState {
  id: string;
  resource: string;
  x: number;
  y: number;
  remaining: number;
  initial: number;
  difficulty: number;
  hazard?: string;
  rate: number;
}

export type ExtractionPhase = 'idle' | 'outbound' | 'extracting' | 'returning';

export interface ExtractionTeamState {
  id: number;
  nodeId: string | null;
  phase: ExtractionPhase;
  x: number;
  y: number;
  level: number;
  carryResource: string | null;
  carryAmount: number;
  carryCapacity: number;
  /** Seconds spent in current phase (extracting: progress toward a batch/trip). */
  phaseTime: number;
}

export interface LedgerEntry {
  id: string;
  at: number;
  amount: number;
  category: 'sale' | 'import' | 'operating' | 'construction' | 'combat' | 'challenge' | 'grant' | 'salvage' | 'other';
  label: string;
  balance: number;
}

export interface CareerStats {
  enemiesDefeated: number;
  attacksStarted: number;
  attacksSurvived: number;
  resourcesExtracted: number;
  resourcesSold: number;
  resourcesImported: number;
  columnsPurchased: number;
  floorsBuilt: number;
  weaponsManufactured: number;
  researchCompleted: number;
  currencyEarned: number;
  currencySpent: number;
  timeSurvived: number;
  structuresLost: number;
  salvageCollected: number;
  salvageProcessed: number;
  teamsLost: number;
  byResourceExtracted: Record<string, number>;
  byResourceSold: Record<string, number>;
  byEnemyDefeated: Record<string, number>;
}

export interface ChallengeRewardDef {
  research_points?: number;
  currency?: number;
  resources?: Record<string, number>;
  unlock?: string[];
}

export interface ChallengeCompletion {
  completedAt: number;
  rewardsGranted: boolean;
}

export interface CareerState {
  version: 1;
  createdAt: number;
  lastTickAt: number;
  seed: number;
  /** Deterministic world generation seed for the colony's sector. */
  worldSeed: number;
  totalPlaySeconds: number;
  base: {
    x: number | null;
    y: number | null;
    width: number;
    height: number;
    deployed: boolean;
    hpRatio: number;
  };
  columns: BaseColumnState[];
  currency: number;
  inventory: Record<string, number>;
  reserved: Record<string, number>;
  sellRatios: Record<string, number>;
  imports: ImportOrderState[];
  production: ProductionOrderState[];
  ledger: LedgerEntry[];
  totalIncome: number;
  totalExpenses: number;
  nodes: ResourceNodeState[];
  teams: ExtractionTeamState[];
  nextTeamCost: number;
  nextOrderSeq: number;
  power: {
    stored: number;
    capacity: number;
    generation: number;
    consumption: number;
    deficit: boolean;
  };
  /** Automatic research-lab progress in seconds; converted to research points in batches. */
  researchProgress: number;
  /** Salvage is held in inventory['salvage'] and processed explicitly or by recycling floors. */
  weaponStock: Record<string, number>;
  unlocks: string[];
  challenges: {
    completed: Record<string, ChallengeCompletion>;
    flags: Record<string, boolean>;
    counters: Record<string, number>;
    diagnostics: number;
  };
  tutorial: {
    completed: boolean;
    step: number;
    active: boolean;
  };
  stats: CareerStats;
  flags: {
    financialDeficit: boolean;
    financialDeficitSince: number | null;
    financialRecoveryCount: number;
    powerDeficit: boolean;
    powerRecoveryCount: number;
    waterShortage: boolean;
    infrastructureLost: number;
    infrastructureRecoveryCount: number;
    extractionInterrupted: boolean;
    extractionRecoveryCount: number;
    attacksSurvived: number;
  };
  attack: {
    active: boolean;
    nextIn: number;
    tier: number;
    composition: string[];
    lastClearedAt: number | null;
    pendingSpawn: boolean;
  };
  gameOver: {
    active: boolean;
    reason?: string;
    at?: number;
    distressSeconds: number;
  };
  warnings: string[];
}

export interface CareerBonuses {
  extractionSpeed: number;
  extractionYield: number;
  carryCapacity: number;
  travelSpeed: number;
  automation: number;
  productionSpeed: number;
  materialEfficiency: number;
  powerGeneration: number;
  powerStorage: number;
  powerEfficiency: number;
  storageCapacity: number;
  waterEfficiency: number;
  salvageYield: number;
  sellBonus: number;
  importDiscount: number;
  operatingCost: number;
  constructionSpeed: number;
  floorEfficiency: number;
  researchSpeed: number;
  /** Weapon ids unlocked by research (bare ids). */
  unlockedWeapons: string[];
  /** Floor type ids unlocked by research or available by default. */
  enabledFloors: string[];
}

export interface CareerEvent {
  type: string;
  at: number;
  [key: string]: unknown;
}
