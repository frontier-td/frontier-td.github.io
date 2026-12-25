// Data-driven Career (colony) configuration: resources, floor specialisations,
// weapon manufacturing recipes, economy rules and the randomised attack
// director. Systems read from here rather than hardcoding per-entity logic.

import type { ChallengeRewardDef } from './types';

export interface CareerResourceDef {
  id: string;
  name: string;
  category: 'raw' | 'refined' | 'water' | 'salvage';
  basePrice: number;
  color: string;
  description: string;
}

export interface FloorDef {
  id: string;
  name: string;
  role: string;
  description: string;
  currencyCost: number;
  materials: Record<string, number>;
  buildSeconds: number;
  /** Power consumed per second (negative values generate power). */
  power: number;
  /** Power storage added by this floor. */
  powerStorage?: number;
  /** Water consumed per second (negative values produce water). */
  water?: number;
  /** Currency upkeep per second at level 1. */
  upkeep: number;
  priority: number;
  /** Extra storage capacity per level. */
  storage?: number;
  /** Partial career bonus contributions per level (percent or flat as noted). */
  bonuses?: Partial<Record<string, number>>;
  /** Enables weapon manufacturing on this floor. */
  factory?: boolean;
  /** Enables salvage recycling on this floor. */
  recycling?: boolean;
  /** Generates this many research-lab progress percent per level. */
  researchRate?: number;
  requiresResearch?: string;
  maxLevel: number;
}

export interface WeaponRecipeDef {
  weaponId: string;
  materials: Record<string, number>;
  seconds: number;
  power: number;
  requiresResearch?: string;
}

export interface CareerWeaponDef {
  id: string;
  name: string;
  category: string;
  family: string;
  description: string;
  /** Research stage id that unlocks the schematic. */
  research?: string;
  defaultUnlocked?: boolean;
  recipe?: WeaponRecipeDef;
  /** True for community/mod weapons that may alter balance. */
  modded?: boolean;
}

export interface AttackCompositionRule {
  minTier: number;
  types: string[];
  minCount: number;
  maxCount: number;
}

export const CAREER_RESOURCES: Record<string, CareerResourceDef> = {
  iron: { id: 'iron', name: 'Iron', category: 'raw', basePrice: 2.2, color: '#ffa24d', description: 'Structural frames and basic plating.' },
  copper: { id: 'copper', name: 'Copper', category: 'raw', basePrice: 3.2, color: '#e0723f', description: 'Conductive wiring and electronics.' },
  aluminium: { id: 'aluminium', name: 'Aluminium', category: 'raw', basePrice: 3.8, color: '#ffda43', description: 'Light frames and heat sinks.' },
  coal: { id: 'coal', name: 'Coal', category: 'raw', basePrice: 1.6, color: '#777777', description: 'Dense fuel for generators and smelting.' },
  stone: { id: 'stone', name: 'Stone', category: 'raw', basePrice: 1.2, color: '#aaaaaa', description: 'Basic construction masonry.' },
  water: { id: 'water', name: 'Water', category: 'water', basePrice: 0.8, color: '#00aaff', description: 'Coolant and colony life-support.' },
  fuel: { id: 'fuel', name: 'Fuel', category: 'refined', basePrice: 4.5, color: '#ffc04a', description: 'Rocket propellant and incendiaries.' },
  energy_crystal: { id: 'energy_crystal', name: 'Energy crystals', category: 'raw', basePrice: 7.5, color: '#45e8ff', description: 'Compact power cells for beam weapons.' },
  rare_earth: { id: 'rare_earth', name: 'Rare earths', category: 'raw', basePrice: 6.0, color: '#b07cff', description: 'Sensors and precision optics.' },
  tungsten: { id: 'tungsten', name: 'Tungsten', category: 'raw', basePrice: 5.2, color: '#c7d2e0', description: 'Dense penetrators and armour.' },
  titanium: { id: 'titanium', name: 'Titanium', category: 'raw', basePrice: 6.8, color: '#d7e3ee', description: 'High-strength aerospace frames.' },
  quantum: { id: 'quantum', name: 'Quantum materials', category: 'raw', basePrice: 14, color: '#ff5ce1', description: 'Experimental components for advanced systems.' },
  advanced_alloy: { id: 'advanced_alloy', name: 'Advanced alloys', category: 'refined', basePrice: 16, color: '#ffe7a3', description: 'Layered composites for endgame defences.' },
  salvage: { id: 'salvage', name: 'Salvage', category: 'salvage', basePrice: 3, color: '#9ab862', description: 'Recovered enemy components ready for recycling.' },
};

export const RESOURCE_ORDER: string[] = [
  'iron',
  'copper',
  'aluminium',
  'coal',
  'stone',
  'water',
  'fuel',
  'energy_crystal',
  'rare_earth',
  'tungsten',
  'titanium',
  'quantum',
  'advanced_alloy',
  'salvage',
];

export const DEFAULT_SELL_RATIOS: Record<string, number> = {
  iron: 40,
  copper: 70,
  aluminium: 20,
  coal: 30,
  stone: 15,
  water: 0,
  fuel: 50,
  energy_crystal: 40,
  rare_earth: 55,
  tungsten: 45,
  titanium: 40,
  quantum: 25,
  advanced_alloy: 35,
  salvage: 0,
};

export const CAREER_STARTING_CURRENCY = 520;
export const BASE_STORAGE_CAPACITY = 600;
export const BASE_POWER_GENERATION = 3;
export const BASE_ADMIN_UPKEEP = 0.2;
export const TEAM_UPKEEP = 0.12;
export const FINANCIAL_DISTRESS_LIMIT = 220;
export const FINANCIAL_DISTRESS_SECONDS = 45;
export const RESEARCH_POINTS_PER_LAB_SECONDS = 90;

export function columnCost(nextIndex: number): number {
  return Math.round(320 * Math.pow(1.55, Math.max(0, nextIndex - 1)));
}

export const FLOOR_DEFS: Record<string, FloorDef> = {
  power_generation: {
    id: 'power_generation',
    name: 'Power Generation',
    role: 'Energy',
    description: 'Conventional generators fed by the colony grid. Each level adds 6 power and 30 storage capacity.',
    currencyCost: 180,
    materials: { iron: 45, copper: 25, coal: 20 },
    buildSeconds: 16,
    power: -6,
    powerStorage: 30,
    upkeep: 0.45,
    priority: 1,
    bonuses: {},
    maxLevel: 5,
  },
  research_lab: {
    id: 'research_lab',
    name: 'Research Laboratory',
    role: 'Research',
    description: 'Generates research progress. Every 90 seconds of powered operation yields 1 research point.',
    currencyCost: 200,
    materials: { iron: 35, copper: 30, stone: 15 },
    buildSeconds: 20,
    power: 3,
    water: 0.35,
    upkeep: 0.55,
    priority: 2,
    researchRate: 100,
    bonuses: { researchSpeed: 20 },
    maxLevel: 5,
  },
  finance: {
    id: 'finance',
    name: 'Finance Department',
    role: 'Economy',
    description: 'Improves trade revenue by 6% and trims operating costs by 6% per level.',
    currencyCost: 160,
    materials: { iron: 25, copper: 20, stone: 20 },
    buildSeconds: 16,
    power: 1.5,
    upkeep: 0.4,
    priority: 3,
    bonuses: { sellBonus: 6, operatingCost: 6 },
    maxLevel: 5,
  },
  factory: {
    id: 'factory',
    name: 'Factory',
    role: 'Industry',
    description: 'Required to manufacture weapons. Each level adds 10% production speed.',
    currencyCost: 220,
    materials: { iron: 60, copper: 25, stone: 20 },
    buildSeconds: 22,
    power: 4,
    water: 0.3,
    upkeep: 0.8,
    priority: 4,
    factory: true,
    bonuses: { productionSpeed: 10 },
    maxLevel: 5,
  },
  resource_processing: {
    id: 'resource_processing',
    name: 'Resource Processing',
    role: 'Extraction',
    description: 'Sorts and enriches extracted ore: +10% extraction yield per level.',
    currencyCost: 170,
    materials: { iron: 40, copper: 15, stone: 25 },
    buildSeconds: 18,
    power: 2,
    water: 0.2,
    upkeep: 0.45,
    priority: 5,
    bonuses: { extractionYield: 10 },
    maxLevel: 5,
  },
  storage: {
    id: 'storage',
    name: 'Storage',
    role: 'Logistics',
    description: 'Adds 700 units of capacity for every resource per level.',
    currencyCost: 120,
    materials: { iron: 30, stone: 30 },
    buildSeconds: 12,
    power: 0.5,
    upkeep: 0.2,
    priority: 6,
    storage: 700,
    maxLevel: 5,
  },
  water_management: {
    id: 'water_management',
    name: 'Water Management',
    role: 'Water',
    description: 'Collects and distributes water: +2.5 water per second per level.',
    currencyCost: 150,
    materials: { iron: 30, copper: 15, stone: 15 },
    buildSeconds: 16,
    power: 2,
    water: -2.5,
    upkeep: 0.4,
    priority: 4,
    bonuses: {},
    maxLevel: 5,
  },
  logistics: {
    id: 'logistics',
    name: 'Logistics',
    role: 'Logistics',
    description: 'Coordinates extraction teams: +10% travel speed and carrying capacity, and one extra team slot per level.',
    currencyCost: 160,
    materials: { iron: 35, copper: 20, aluminium: 10 },
    buildSeconds: 16,
    power: 1,
    upkeep: 0.35,
    priority: 5,
    bonuses: { travelSpeed: 10, carryCapacity: 10 },
    maxLevel: 5,
  },
  salvage_recycling: {
    id: 'salvage_recycling',
    name: 'Salvage & Recycling',
    role: 'Salvage',
    description: 'Unlocks salvage processing: converts recovered components into usable industrial materials. +10% salvage yield per level.',
    currencyCost: 190,
    materials: { iron: 35, copper: 25, stone: 15 },
    buildSeconds: 20,
    power: 2.5,
    upkeep: 0.5,
    priority: 5,
    recycling: true,
    bonuses: { salvageYield: 10 },
    requiresResearch: 'core:career-salvage-1',
    maxLevel: 5,
  },
  weapon_development: {
    id: 'weapon_development',
    name: 'Weapon Development',
    role: 'Industry',
    description: 'Prototypes and refines weapon production: +10% production speed and +5% material efficiency per level.',
    currencyCost: 260,
    materials: { iron: 45, copper: 35, rare_earth: 15, energy_crystal: 8 },
    buildSeconds: 26,
    power: 3.5,
    upkeep: 0.7,
    priority: 4,
    bonuses: { productionSpeed: 10, materialEfficiency: 5 },
    requiresResearch: 'core:career-base-2',
    maxLevel: 5,
  },
  defence_operations: {
    id: 'defence_operations',
    name: 'Defence Operations',
    role: 'Defence',
    description: 'Coordinates sector defence: +10% production speed and +5% material efficiency per level.',
    currencyCost: 180,
    materials: { iron: 45, copper: 25, stone: 15 },
    buildSeconds: 18,
    power: 1.5,
    upkeep: 0.45,
    priority: 4,
    bonuses: { productionSpeed: 10, materialEfficiency: 5 },
    maxLevel: 5,
  },
};

export const FLOOR_ORDER: string[] = [
  'power_generation',
  'research_lab',
  'finance',
  'factory',
  'resource_processing',
  'storage',
  'water_management',
  'logistics',
  'salvage_recycling',
  'weapon_development',
  'defence_operations',
];

/** Currency/material scaling for building another floor in the colony. */
export function floorBuildScale(totalFloorsBuilt: number): number {
  return 1 + 0.14 * Math.max(0, totalFloorsBuilt);
}

export function floorUpgradeCost(def: FloorDef, currentLevel: number): { currency: number; materials: Record<string, number> } {
  const mult = 0.75 * Math.pow(1.6, Math.max(0, currentLevel));
  const materials: Record<string, number> = {};
  for (const [id, amount] of Object.entries(def.materials)) materials[id] = Math.max(1, Math.round(amount * mult));
  return { currency: Math.round(def.currencyCost * mult), materials };
}

export const IMPORT_CONFIG = {
  minQuantity: 10,
  maxQuantity: 500,
  priceMult: 2.2,
  feeBase: 25,
  feePerUnit: 0.15,
  baseDelaySeconds: 18,
  perUnitDelaySeconds: 0.06,
  maxDelaySeconds: 90,
};

export const EXTRACTION_CONFIG = {
  baseSpeed: 5,
  baseCarry: 40,
  baseRate: 6,
  teamCostBase: 150,
  teamCostGrowth: 1.5,
  maxTeamsHardCap: 12,
  baseMaxTeams: 1,
  extractionCycleSeconds: 0,
};

export interface CoreWeaponSeed {
  id: string;
  category: string;
  research?: string;
  defaultUnlocked?: boolean;
}

/** Career metadata for core weapons plus manufacturing recipes. */
export const CAREER_WEAPON_CATALOG: CoreWeaponSeed[] = [
  { id: 'autocannon', category: 'Ballistics', defaultUnlocked: true },
  { id: 'flamethrower', category: 'Thermal', research: 'core:career-weapons-1' },
  { id: 'cryo_emitter', category: 'Cryogenic', research: 'core:career-weapons-2' },
  { id: 'saw_blades', category: 'Kinetic', research: 'core:career-weapons-2' },
  { id: 'longbow', category: 'Archery', research: 'core:career-weapons-2' },
  { id: 'pulse_laser', category: 'Energy', research: 'core:career-weapons-3' },
  { id: 'tesla_coil', category: 'Electro-Weapons', research: 'core:career-weapons-3' },
  { id: 'ray_gun', category: 'Energy', research: 'core:career-weapons-3' },
  { id: 'plasma_mortar', category: 'Explosives', research: 'core:career-weapons-4' },
  { id: 'rocket_battery', category: 'Explosives', research: 'core:career-weapons-4' },
  { id: 'tornado_tower', category: 'Wind', research: 'core:career-weapons-4' },
  { id: 'gale_emitter', category: 'Wind', research: 'core:career-weapons-4' },
  { id: 'railcannon', category: 'Ballistics', research: 'core:career-weapons-5' },
  { id: 'lava_coater', category: 'Thermal', research: 'core:career-weapons-5' },
  { id: 'skyfall_battery', category: 'Anti-Air', research: 'core:career-weapons-5' },
  { id: 'venom_mortar', category: 'Chemical', research: 'core:career-weapons-5' },
];

export const WEAPON_RECIPES: Record<string, WeaponRecipeDef> = {
  flamethrower: { weaponId: 'flamethrower', materials: { iron: 30, fuel: 20, copper: 15 }, seconds: 20, power: 2 },
  cryo_emitter: { weaponId: 'cryo_emitter', materials: { iron: 35, copper: 30, energy_crystal: 10 }, seconds: 24, power: 2 },
  saw_blades: { weaponId: 'saw_blades', materials: { iron: 45, coal: 15, copper: 10 }, seconds: 22, power: 2 },
  longbow: { weaponId: 'longbow', materials: { iron: 25, copper: 20, aluminium: 15 }, seconds: 18, power: 1 },
  pulse_laser: { weaponId: 'pulse_laser', materials: { copper: 30, energy_crystal: 15, rare_earth: 10 }, seconds: 26, power: 3 },
  tesla_coil: { weaponId: 'tesla_coil', materials: { copper: 40, energy_crystal: 12, iron: 20 }, seconds: 28, power: 3 },
  ray_gun: { weaponId: 'ray_gun', materials: { energy_crystal: 20, rare_earth: 15, quantum: 5 }, seconds: 34, power: 4 },
  plasma_mortar: { weaponId: 'plasma_mortar', materials: { iron: 40, fuel: 25, titanium: 10 }, seconds: 30, power: 3 },
  rocket_battery: { weaponId: 'rocket_battery', materials: { iron: 35, fuel: 30, aluminium: 15 }, seconds: 26, power: 2 },
  tornado_tower: { weaponId: 'tornado_tower', materials: { copper: 25, aluminium: 25, energy_crystal: 10 }, seconds: 30, power: 4 },
  gale_emitter: { weaponId: 'gale_emitter', materials: { aluminium: 20, copper: 20, energy_crystal: 8 }, seconds: 24, power: 3 },
  railcannon: { weaponId: 'railcannon', materials: { iron: 50, tungsten: 25, titanium: 10 }, seconds: 36, power: 4 },
  lava_coater: { weaponId: 'lava_coater', materials: { iron: 35, coal: 25, fuel: 15 }, seconds: 28, power: 3 },
  skyfall_battery: { weaponId: 'skyfall_battery', materials: { iron: 40, copper: 20, aluminium: 15, tungsten: 10 }, seconds: 32, power: 3 },
  venom_mortar: { weaponId: 'venom_mortar', materials: { iron: 30, copper: 25, fuel: 20, rare_earth: 10 }, seconds: 30, power: 3 },
};

/** Salvage conversion: each unit of salvage yields these raw materials (per batch of 10). */
export const SALVAGE_RECIPE: Record<string, number> = {
  iron: 4,
  copper: 2,
  aluminium: 1,
  rare_earth: 0.4,
  titanium: 0.5,
};

export const ATTACK_CONFIG = {
  /** First hostile group arrives within this window after base deployment. */
  firstMinSeconds: 24,
  firstMaxSeconds: 48,
  /** Random delay range between attacks at low progression. */
  baseMinSeconds: 32,
  baseMaxSeconds: 58,
  minSeconds: 18,
  maxSeconds: 40,
  /** Delay shrinks as attacks accumulate. */
  scalingSecondsPerAttack: 1.4,
  minDelaySeconds: 16,
  maxDelaySeconds: 55,
  /** Tier increases every N survived attacks. */
  attacksPerTier: 3,
  maxTier: 8,
};

export const ATTACK_COMPOSITIONS: AttackCompositionRule[] = [
  { minTier: 0, types: ['scout', 'swarm'], minCount: 2, maxCount: 3 },
  { minTier: 1, types: ['scout', 'swarm', 'saboteur'], minCount: 3, maxCount: 4 },
  { minTier: 2, types: ['scout', 'swarm', 'saboteur', 'tank'], minCount: 3, maxCount: 5 },
  { minTier: 4, types: ['scout', 'saboteur', 'tank', 'bomber'], minCount: 4, maxCount: 6 },
  { minTier: 6, types: ['tank', 'siege', 'saboteur', 'bomber', 'swarm'], minCount: 4, maxCount: 7 },
  { minTier: 7, types: ['colossus', 'tank', 'siege', 'saboteur', 'bomber'], minCount: 3, maxCount: 5 },
];

export const TUTORIAL_STEPS: ReadonlyArray<{ id: string; title: string; body: string }> = [
  { id: 'welcome', title: 'Welcome to the frontier', body: 'Your colony depends on you. This quick interactive tutorial shows you where the base sits, how to place your first turret, and how enemies react to it.' },
  { id: 'open_build', title: 'Open the Build menu', body: 'Select BUILD in the action bar. Only the basic Autocannon is unlocked at the start.' },
  { id: 'select_turret', title: 'Select the Autocannon', body: 'Choose the Autocannon turret. Green cells are valid placements; red cells are blocked.' },
  { id: 'preview', title: 'Preview a placement', body: 'Move the ghost turret onto clear ground near your base. Watch the range ring: enemies coming from the frontier will have to pass through it.' },
  { id: 'confirm', title: 'Confirm placement', body: 'Place the turret. It automatically engages nearby enemies and shows a damage number on every hit.' },
  { id: 'attack', title: 'Watch for the first raid', body: 'Hostile groups arrive at random. Keep the turret covering the approaches to your base, then open the Colony panel to turn salvage into income.' },
];

export const FLOOR_STATUS_LABEL: Record<string, string> = {
  constructing: 'Under construction',
  operational: 'Operational',
  suspended: 'Suspended',
};

export interface ChallengeDefinition {
  id: string;
  name: string;
  description: string;
  category: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  prerequisites?: string[];
  conditions: ChallengeConditionDef[];
  failureConditions?: ChallengeConditionDef[];
  stateRequirements?: string[];
  repeatable?: boolean;
  rewards: ChallengeRewardDef;
}

export type ConditionOperator = 'greater_than' | 'less_than' | 'equal_to' | 'greater_than_or_equal' | 'less_than_or_equal';

export interface ChallengeConditionDef {
  type: string;
  conditions?: ChallengeConditionDef[];
  operator?: ConditionOperator;
  amount?: number;
  value?: number;
  resource?: string;
  floor?: string;
  state?: string;
}

export interface ChallengeFile {
  version: number;
  challenges: ChallengeDefinition[];
}

export interface CareerRuntimeSnapshot {
  currency: number;
  powerGeneration: number;
  powerConsumption: number;
  powerDeficit: boolean;
  storageCapacity: number;
  maxTeams: number;
  floorCounts: Record<string, number>;
}
