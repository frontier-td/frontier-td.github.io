// Domain catalogue for the data-driven entity architecture. Adding a new domain
// means adding it here, providing a validator in schemas.ts and (optionally) a
// manager subclass in managers.ts — existing managers never need to change.

export const CONTENT_DOMAINS = [
  'towers',
  'enemies',
  'walls',
  'research',
  'resources',
  'vehicles',
  'traps',
  'placeables',
  'projectiles',
  'terrain',
  'environment',
  'abilities',
  'effects',
] as const;

export type ContentDomain = (typeof CONTENT_DOMAINS)[number];

export const DOMAIN_LABELS: Record<ContentDomain, string> = {
  towers: 'Towers',
  enemies: 'Enemies',
  walls: 'Walls & Defensive Structures',
  research: 'Research',
  resources: 'Resource Nodes',
  vehicles: 'Vehicles',
  traps: 'Traps',
  placeables: 'Placeable Objects',
  projectiles: 'Projectiles & Weapons',
  terrain: 'Terrain',
  environment: 'Environmental Objects',
  abilities: 'Abilities',
  effects: 'Special Effects',
};

/** Repository directory names under src/Game/Content/ (core) and inside mod packages. */
export const DOMAIN_DIRECTORIES: Record<ContentDomain, string> = {
  towers: 'Towers',
  enemies: 'Enemies',
  walls: 'Walls',
  research: 'Research',
  resources: 'Resources',
  vehicles: 'Vehicles',
  traps: 'Traps',
  placeables: 'Placeables',
  projectiles: 'Projectiles',
  terrain: 'Terrain',
  environment: 'Environment',
  abilities: 'Abilities',
  effects: 'Effects',
};

export const DIRECTORY_TO_DOMAIN: Record<string, ContentDomain> = Object.fromEntries(
  (Object.entries(DOMAIN_DIRECTORIES) as [ContentDomain, string][]).map(([domain, dir]) => [dir.toLowerCase(), domain]),
);

export const DOMAIN_KINDS: Record<ContentDomain, readonly string[]> = {
  towers: ['weapon', 'frame', 'modifier'],
  enemies: ['enemy'],
  walls: ['wall', 'airbase'],
  research: ['tech', 'tree', 'stage'],
  resources: ['resource'],
  vehicles: ['aircraft', 'vehicle'],
  traps: ['trap'],
  placeables: ['placeable', 'base'],
  projectiles: ['projectile'],
  terrain: ['biome', 'terrain'],
  environment: ['obstacle'],
  abilities: ['ability'],
  effects: ['effect'],
};

export type EntityDef = Record<string, unknown> & {
  id: string;
  kind: string;
  name: string;
  description?: string;
  assets?: Record<string, string>;
};

export interface EntityRegistrationContext {
  /** Origin stamped by the trusted pipeline. Never read from the definition. */
  origin: import('./ContentOrigin').ContentOrigin;
  /** `core` for core repository content, otherwise the owning mod/mode id. */
  sourceId: string;
  /** File path for diagnostics. */
  file?: string;
  /** Owning mod package id, when applicable. */
  modId?: string;
}

export interface EntityRecord<T extends EntityDef = EntityDef> {
  readonly id: string;
  readonly domain: ContentDomain;
  readonly kind: string;
  readonly origin: import('./ContentOrigin').ContentOrigin;
  readonly sourceId: string;
  readonly file?: string;
  readonly modId?: string;
  readonly def: Readonly<T>;
  readonly assets: Readonly<Record<string, string>>;
}

export type ContentLifecycleEvent =
  | { type: 'registered'; record: EntityRecord }
  | { type: 'removed'; record: EntityRecord };

export type ContentLifecycleListener = (event: ContentLifecycleEvent) => void;

/** Domain entity shapes used by managers and typed callers. All fields from JSON. */
export interface TowerWeaponDef extends EntityDef {
  kind: 'weapon';
  family: string;
  techBand: string;
  cost: number;
  damage: number;
  fireRate: number;
  range: number;
  projectileSpeed: number;
  splash: number;
  armorPen: number;
  critChance: number;
  critMult: number;
  canHitAir: boolean;
  requiresLos: boolean;
  homing: boolean;
  color: string;
  innateModifier?: string;
  airSpecialist?: boolean;
  projectileRef?: string;
  abilityRefs?: string[];
  researchRef?: string;
  upgradePath?: string[];
}

export interface TowerFrameDef extends EntityDef {
  kind: 'frame';
  cost: number;
  hp: number;
  damageMult: number;
  rateMult: number;
  rangeMult: number;
  turnRate: number;
}

export interface TowerModifierDef extends EntityDef {
  kind: 'modifier';
  cost: number;
  damageMult: number;
  burnDps: number;
  burnDuration: number;
  slowFactor: number;
  slowDuration: number;
  abilityRefs?: string[];
}

export interface EnemyMovementDef {
  cls: string;
  congestion: number;
  evaluatePeriod: number;
  jitter: number;
  obstacleBreaker: boolean;
}

export interface EnemyEntityDef extends EntityDef {
  kind: 'enemy';
  role: string;
  hp: number;
  speed: number;
  armor: number;
  reward: number;
  baseDamage: number;
  attackInterval: number;
  attackRange: number;
  size: number;
  air: boolean;
  saboteur: boolean;
  threat: number;
  ability?: string;
  vulnerabilities?: string;
  wallDamage: number;
  wallInterval: number;
  bombDamage: number;
  bombInterval: number;
  bombRadius: number;
  movement?: EnemyMovementDef;
  boss?: unknown;
  spawn?: { minWave?: number; maxCount?: number; gap?: number; bossOnly?: boolean };
}

export interface TrapEntityDef extends EntityDef {
  kind: 'trap';
  cost: number;
  hp: number;
  short: string;
  tags: string[];
  behaviour?: string;
  upgradeable?: boolean;
  abilityRefs?: string[];
}

export interface ResearchTechDef extends EntityDef {
  kind: 'tech';
  maxLevel: number;
  effect: { stat: string; perLevel: number; label: string };
  weaponRefs?: string[];
  prerequisites?: string[];
  tier?: number;
}

export interface ResearchTreeDef extends EntityDef {
  kind: 'tree';
  nodes: Array<{ techRef: string; prerequisites?: string[]; cost?: number }>;
}

export interface ResearchEffectDef {
  type: string;
  domain: string;
  target?: string;
  value: number;
  unit?: 'percent' | 'flat' | 'multiplier';
}

export interface ResearchPositionHintDef {
  preferredDirection?: number;
  preferredBranch?: string;
  priority?: number;
}

/** Persistent progression research stage (distinct from in-match upgrade "tech"). */
export interface ResearchStageDef extends EntityDef {
  kind: 'stage';
  icon: string;
  category: string;
  /** Research-point cost when unlocked from the menu Research screen. */
  cost: number;
  /** Optional credit cost to buy this unlock during a match (fallback: cost × 200). */
  creditCost?: number;
  /** Placement feature keys unlocked by this stage (e.g. `weapon:autocannon`, `ammo:tracer`). */
  unlocks?: string[];
  prerequisites?: string[];
  effects: ResearchEffectDef[];
  positionHint?: ResearchPositionHintDef;
}
