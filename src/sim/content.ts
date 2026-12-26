// Compatibility facade over the data-driven content registry.
//
// Core content is no longer hardcoded here: it is defined by JSON files under
// src/Game/Content/core/ and registered through the shared entity managers.
// The exports below preserve the existing gameplay API (WEAPONS, ENEMIES,
// FRAMES, MODIFIERS, TRAP_DEFS, ...) as read-only views over the registry so
// core and registered community/custom content are interchangeable at runtime.
// Legacy bare core ids (e.g. `autocannon`) remain accepted as lookup aliases;
// canonical definitions always carry namespaced ids (`core:autocannon`).

import { UPGRADE_DEFS, linearUpgradeMult, towerCostMultiplier, upgradeCostFor, weaponMagazineProfile } from './arsenal';
import type {
  BiomeId,
  EnemyDef,
  EnemyType,
  FrameDef,
  FrameId,
  GameRules,
  ModifierDef,
  ModifierId,
  Policy,
  SpawnEntry,
  TerrainKind,
  TrapKind,
  TurretConfig,
  TurretMetrics,
  TurretStats,
  TurretUpgrades,
  UpgradeStat,
  WavePreview,
  WeaponDef,
  WeaponId,
} from './types';
import { RNG } from '../engine/math/rng';
import { coreRegistry } from '../Game/Content/coreContent';
import { localId } from '../Game/Content/ContentIdentifier';
import type { EnemyEntityDef, EntityRecord, TowerWeaponDef } from '../Game/Content/domainTypes';
import { getTowerCostResearchMultiplier, getTowerResearchModifiers } from '../Game/Progression/researchEffects';

const registry = coreRegistry;

function asRecord(def: object | undefined): Record<string, unknown> {
  return (def ?? {}) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Live facades over domain managers
// ---------------------------------------------------------------------------

interface FacadeSource<T> {
  resolve(key: string): T | undefined;
  list(): T[];
  keyOf(def: T): string;
}

function createFacade<T>(source: FacadeSource<T>): Record<string, T> {
  const target: Record<string, T> = {};
  return new Proxy(target, {
    get(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      return source.resolve(prop);
    },
    has(_t, prop) {
      return typeof prop === 'string' && source.resolve(prop) !== undefined;
    },
    ownKeys() {
      const keys = new Set<string>();
      for (const def of source.list()) keys.add(source.keyOf(def));
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(_t, prop) {
      if (typeof prop !== 'string') return undefined;
      const def = source.resolve(prop);
      if (!def) return undefined;
      return { enumerable: true, configurable: true, writable: false, value: def };
    },
    set() {
      return false;
    },
    deleteProperty() {
      return false;
    },
  });
}

/** Core definitions are keyed by their legacy local alias; mod definitions by their full id. */
function aliasKey(id: string): string {
  return id.startsWith('core:') ? localId(id) : id;
}

function toWeaponDef(def: TowerWeaponDef): WeaponDef {
  const raw = asRecord(def);
  // Legacy facade exposes core modifier ids in bare form (`incendiary`), while
  // the registry definition keeps the canonical reference (`core:incendiary`).
  const innateModifier = typeof raw.innateModifier === 'string' ? aliasKey(raw.innateModifier) : undefined;
  return { ...raw, id: def.id, innateModifier } as unknown as WeaponDef;
}

function toFrameDef(def: object): FrameDef {
  return { ...asRecord(def), id: (def as { id: string }).id } as unknown as FrameDef;
}

function toModifierDef(def: object): ModifierDef {
  return { ...asRecord(def), id: (def as { id: string }).id } as unknown as ModifierDef;
}

function toEnemyDef(def: EnemyEntityDef): EnemyDef {
  const rec = asRecord(def);
  return {
    ...rec,
    type: (typeof rec.type === 'string' ? rec.type : def.id) as EnemyType,
  } as unknown as EnemyDef;
}

function toTrapDef(def: object, record: EntityRecord): TrapDef {
  const rec = asRecord(def);
  return {
    ...rec,
    id: aliasKey(record.id),
  } as unknown as TrapDef;
}

export interface TrapDef {
  id: TrapKind;
  name: string;
  cost: number;
  hp: number;
  short: string;
  description: string;
  tags: string[];
  behaviour?: string;
  upgradeable?: boolean;
  order?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = createFacade<WeaponDef>({
  resolve: (key) => {
    const def = registry.towers.getWeapon(key);
    return def ? toWeaponDef(def) : undefined;
  },
  list: () => registry.towers.weapons().map(toWeaponDef),
  keyOf: (def) => aliasKey(def.id),
}) as unknown as Record<WeaponId, WeaponDef>;

export const FRAMES: Record<FrameId, FrameDef> = createFacade<FrameDef>({
  resolve: (key) => {
    const def = registry.towers.getFrame(key);
    return def ? toFrameDef(def) : undefined;
  },
  list: () => registry.towers.frames().map(toFrameDef),
  keyOf: (def) => aliasKey(def.id),
}) as unknown as Record<FrameId, FrameDef>;

export const MODIFIERS: Record<ModifierId, ModifierDef> = createFacade<ModifierDef>({
  resolve: (key) => {
    const def = registry.towers.getModifier(key);
    return def ? toModifierDef(def) : undefined;
  },
  list: () => registry.towers.modifiers().map(toModifierDef),
  keyOf: (def) => aliasKey(def.id),
}) as unknown as Record<ModifierId, ModifierDef>;

export const ENEMIES: Record<EnemyType, EnemyDef> = createFacade<EnemyDef>({
  resolve: (key) => {
    const def = registry.enemies.getEnemy(key);
    return def ? toEnemyDef(def) : undefined;
  },
  list: () => registry.enemies.enemies().map(toEnemyDef),
  keyOf: (def) => aliasKey(def.type),
}) as unknown as Record<EnemyType, EnemyDef>;

export const TRAP_DEFS: Record<TrapKind, TrapDef> = createFacade<TrapDef>({
  resolve: (key) => {
    const record = registry.traps.getRecord(key);
    return record ? toTrapDef(record.def, record) : undefined;
  },
  list: () => registry.traps.allRecords().map((r) => toTrapDef(r.def, r)),
  keyOf: (def) => String(def.id),
}) as unknown as Record<TrapKind, TrapDef>;

// ---------------------------------------------------------------------------
// Balance constants read from core JSON definitions
// ---------------------------------------------------------------------------

const wallDef = registry.walls.getWall('core:wall');
const airbaseDef = registry.walls.getAirbase('core:airbase');
const aircraftDef = registry.vehicles.getAircraft('core:interceptor');
const roadwayDef = registry.traps.get('core:roadway');
const lavaCoat = registry.abilities.get('core:lava_coat');
const lavaParams = (lavaCoat?.parameters ?? {}) as { dps?: number; duration?: number };

export const WALL_COST = Number(wallDef?.cost ?? 25);
export const WALL_HP = Number(wallDef?.hp ?? 180);
export const ROADWAY_COST = Number(roadwayDef?.cost ?? 40);
export const ROADWAY_HP = Number(roadwayDef?.hp ?? 120);

export const AIRBASE_COST = Number(airbaseDef?.cost ?? 500);
export const AIRBASE_HP = Number(airbaseDef?.hp ?? 650);
export const AIRBASE_W = Number(airbaseDef?.w ?? 4);
export const AIRBASE_H = Number(airbaseDef?.h ?? 3);
export const AIRCRAFT_COST = Number(aircraftDef?.cost ?? 160);
export const AIRCRAFT_CAPACITY = Number(aircraftDef?.capacity ?? 3);
export const AIRCRAFT_UPKEEP = Number(aircraftDef?.upkeep ?? 5);
// Player-owned airfield runway + jets: independent of the optional enemy-aircraft rule; unlocked via research.
export const RUNWAY_COST = 220;
export const RUNWAY_HP = 360;
export const RUNWAY_W = 4;
export const RUNWAY_H = 2;
export const RUNWAY_JETS = 2;
export const JET_DAMAGE = 14;
export const JET_ATTACK_INTERVAL = 0.18;
export const JET_SPEED = 7.4;
export const JET_STANDOFF = 2.6;
export const JET_RANGE = 3.9;
export const JET_SCAN_RANGE = 15;
// Teleporter network: drivable entry gates + receivers. Every gate costs 1.5× the previous, max 5 per world.
export const TELEPORT_COST = 320;
export const TELEPORT_COST_GROWTH = 1.5;
export const TELEPORT_MAX = 5;
export const TELEPORT_HP = 260;
export const RECEIVER_COST = 180;
export const RECEIVER_HP = 200;
/** Very expensive one-time upgrade on a gate: per-vehicle-type destination rules. */
export const TELEPORT_SMART_COST = 800;
/** Seconds a vehicle cannot be teleported again after arriving (prevents instantaneous loops). */
export const TELEPORT_COOLDOWN = 2.2;

/** Price of the next teleporter gate when `count` gates already exist (0-indexed: 320, 480, 720, 1080, 1620). */
export function teleporterCost(count: number): number {
  const n = Math.max(0, Math.min(TELEPORT_MAX, Math.floor(Number.isFinite(count) ? count : 0)));
  return Math.round(TELEPORT_COST * Math.pow(TELEPORT_COST_GROWTH, n));
}
export const MAX_UPGRADE_LEVEL = 3;
export const SELL_REFUND = 0.5;
// Resource miners: passive, upgradable income built on resource deposits. Enemies within 5 cells target them.
export const MINER_COST = 200;
export const MINER_HP = 220;
export const MINER_MAX_LEVEL = 4;
export const MINER_BASE_RATE = 2;
export const MINER_RATE_PER_LEVEL = 0.8;
export const MINER_AGGRO_RANGE = 5;
export const MINER_ATTACK_RANGE = 1.25;
export const MINER_UPGRADE_COSTS: readonly number[] = [160, 280, 480, 800];
/** Number of prestige tiers beyond the normal level cap. */
export const MINER_MAX_PRESTIGE = 5;
/** Each prestige tier adds +60% to the miner's base extraction curve (tier 5 = ×4.0). */
export const MINER_PRESTIGE_YIELD_BONUS = 0.6;
/** Credit cost to promote from prestige tier i to i+1. */
export const MINER_PRESTIGE_COSTS: readonly number[] = [500, 900, 1600, 2800, 4800];
/** Level-upgrade cost multiplier at each prestige tier (+75% per tier). */
export const MINER_PRESTIGE_UPGRADE_GROWTH = 0.75;
/** Upper bound of the wave economy multiplier so late-wave miners stay relevant without runaway income. */
export const MINER_WAVE_YIELD_CAP = 2.5;

function clampMinerPrestige(prestige: unknown): number {
  const p = Math.floor(Number.isFinite(Number(prestige)) ? Number(prestige) : 0);
  return Math.max(0, Math.min(MINER_MAX_PRESTIGE, p));
}

/** Wave economy scaling for miner income: +4.5% per wave, capped at ×2.5 from wave 35. */
export function minerWaveMultiplier(wave: number): number {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  return Math.min(MINER_WAVE_YIELD_CAP, 1 + (w - 1) * 0.045);
}

/** Prestige multiplier applied to the miner's base extraction curve. */
export function minerPrestigeMultiplier(prestige: number): number {
  return 1 + clampMinerPrestige(prestige) * MINER_PRESTIGE_YIELD_BONUS;
}

/** Credits per second extracted by a miner before wave scaling at a given level and prestige tier. */
export function minerBaseYieldPerSec(level: number, prestige = 0): number {
  const lv = Math.max(0, Math.min(MINER_MAX_LEVEL, Math.floor(Number.isFinite(level) ? level : 0)));
  const base = (MINER_BASE_RATE + lv * MINER_RATE_PER_LEVEL) * minerPrestigeMultiplier(prestige);
  return Math.round(base * 100) / 100;
}

/** Actual credits per second at the current wave (base curve × prestige × wave economy multiplier). */
export function minerYieldPerSec(level: number, prestige = 0, wave = 1): number {
  const total = minerBaseYieldPerSec(level, prestige) * minerWaveMultiplier(wave);
  return Math.round(total * 100) / 100;
}

/** Cost of the next miner level upgrade, or null at max level for the current prestige tier. */
export function minerUpgradeCost(level: number, prestige = 0): number | null {
  const lv = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  if (lv >= MINER_MAX_LEVEL) return null;
  const p = clampMinerPrestige(prestige);
  return Math.round((MINER_UPGRADE_COSTS[lv] ?? 0) * (1 + p * MINER_PRESTIGE_UPGRADE_GROWTH));
}

/** Cost of the next prestige promotion, or null when max prestige or not yet at max level. */
export function minerPrestigeCost(level: number, prestige = 0): number | null {
  const lv = Math.max(0, Math.floor(Number.isFinite(level) ? level : 0));
  const p = clampMinerPrestige(prestige);
  if (lv < MINER_MAX_LEVEL || p >= MINER_MAX_PRESTIGE) return null;
  return MINER_PRESTIGE_COSTS[p] ?? null;
}

export const LAVA_COAT_DPS = Number(lavaParams.dps ?? 16);
export const LAVA_COAT_DURATION = Number(lavaParams.duration ?? 5);

export const POLICY_OPTIONS: { id: Policy; name: string; description: string }[] = [
  { id: 'closest', name: 'Closest', description: 'Engage the nearest eligible enemy.' },
  { id: 'strongest', name: 'Strongest', description: 'Engage the enemy with the highest remaining health.' },
  { id: 'weakest', name: 'Weakest', description: 'Finish off the enemy with the lowest remaining health.' },
  { id: 'fastest', name: 'Fastest', description: 'Engage the fastest eligible enemy first.' },
  { id: 'siege_first', name: 'Siege first', description: 'Prioritise bosses, siege vehicles, tanks, saboteurs and aircraft.' },
];

// ---------------------------------------------------------------------------
// Research techs (UPGRADE_INFO)
// ---------------------------------------------------------------------------

export interface UpgradeInfo {
  name: string;
  effect: string;
  perLevel: number;
}

function buildUpgradeInfo(): Record<'damage' | 'rate' | 'range', UpgradeInfo> {
  const fallback: Record<'damage' | 'rate' | 'range', UpgradeInfo> = {
    damage: { name: 'Damage', effect: '+16% damage per level', perLevel: 0.16 },
    rate: { name: 'Fire Rate', effect: '+8% fire rate per level', perLevel: 0.08 },
    range: { name: 'Range', effect: '+5.5% range per level', perLevel: 0.055 },
  };
  const out = { ...fallback };
  for (const tech of registry.research.techs()) {
    const key = localId(tech.id);
    if (key === 'damage' || key === 'rate' || key === 'range') {
      out[key] = { name: tech.name, effect: tech.effect.label, perLevel: tech.effect.perLevel };
    }
  }
  return out;
}

export const UPGRADE_INFO: Record<'damage' | 'rate' | 'range', UpgradeInfo> = buildUpgradeInfo();

const DEFAULT_SAW_BLADE_TIERS: string[] = ['Serrated Teeth', 'Hardened Blades', 'Diamond-Tipped Blades'];

function sawBladeTiers(weaponId: string): string[] {
  const weapon = WEAPONS[weaponId];
  const tiers = weapon && Array.isArray(weapon.upgradePath) ? (weapon.upgradePath as string[]) : null;
  return tiers && tiers.length > 0 ? tiers : DEFAULT_SAW_BLADE_TIERS;
}

/** Public read-only snapshot of the saw-blade damage tiers (for tests and UI legend). */
export const SAW_BLADE_TIERS: string[] = sawBladeTiers('saw_blades');

export function upgradeDisplayName(weaponId: WeaponId, key: UpgradeStat, currentLevel: number): string {
  if (localId(weaponId) === 'saw_blades' && key === 'damage') {
    const tiers = sawBladeTiers(weaponId);
    if (currentLevel <= 0) return `Damage · ${tiers[0]}`;
    return tiers[Math.min(tiers.length - 1, currentLevel - 1)];
  }
  return UPGRADE_DEFS[key].name;
}

export function upgradeDisplayEffect(weaponId: WeaponId, key: UpgradeStat, currentLevel: number): string {
  if (localId(weaponId) === 'saw_blades' && key === 'damage' && currentLevel === 0) {
    return `+16% damage: fit ${sawBladeTiers(weaponId)[0].toLowerCase()} (+10% armour penetration)`;
  }
  const def = UPGRADE_DEFS[key];
  return `Next level: ${def.effectLabel(currentLevel + 1)} · ${def.description}`;
}

export function emptyUpgrades(): TurretUpgrades {
  return { damage: 0, rate: 0, range: 0, velocity: 0, accuracy: 0, reload: 0, magazine: 0, crit: 0, ammoPotency: 0 };
}

/** Cost of the next progressive upgrade for a turret, scaled from its base construction cost. */
export function turretUpgradeCost(config: TurretConfig, stat: UpgradeStat, currentLevel: number): number {
  return upgradeCostFor(stat, turretCost(config), currentLevel);
}

export function emptyMetrics(): TurretMetrics {
  return { time: 0, eligibleTime: 0, blockedTime: 0, incompatibleTime: 0, shots: 0, hits: 0, damage: 0, mitigated: 0 };
}

// ---------------------------------------------------------------------------
// Movement intelligence profiles & terrain interaction
// ---------------------------------------------------------------------------

export type MobilityClass = 'light' | 'heavy' | 'siege' | 'swarm' | 'engineer' | 'air' | 'boss';

export interface EnemyMovementProfile {
  cls: MobilityClass;
  /** How strongly the unit avoids crowded cells when picking a route. */
  congestion: number;
  /** Seconds between route re-evaluations. */
  evaluatePeriod: number;
  /** Per-unit preference noise so two units rarely choose the exact same route. */
  jitter: number;
  /** Siege and Colossus units can smash destructible rock formations blocking their path. */
  obstacleBreaker: boolean;
}

const DEFAULT_MOVEMENT: Record<MobilityClass, EnemyMovementProfile> = {
  light: { cls: 'light', congestion: 0.95, evaluatePeriod: 1.25, jitter: 0.2, obstacleBreaker: false },
  heavy: { cls: 'heavy', congestion: 0.45, evaluatePeriod: 2.4, jitter: 0.1, obstacleBreaker: false },
  siege: { cls: 'siege', congestion: 0.28, evaluatePeriod: 2.7, jitter: 0.08, obstacleBreaker: true },
  swarm: { cls: 'swarm', congestion: 1.15, evaluatePeriod: 1.6, jitter: 0.24, obstacleBreaker: false },
  engineer: { cls: 'engineer', congestion: 0.7, evaluatePeriod: 1.8, jitter: 0.14, obstacleBreaker: false },
  air: { cls: 'air', congestion: 0, evaluatePeriod: 99, jitter: 0, obstacleBreaker: false },
  boss: { cls: 'boss', congestion: 0.18, evaluatePeriod: 3, jitter: 0.06, obstacleBreaker: true },
};

/** Movement profile for any registered enemy (core, community or custom). */
export function enemyMovement(type: EnemyType): EnemyMovementProfile {
  const def = registry.enemies.getEnemy(type);
  if (def?.movement) {
    const cls = def.movement.cls as MobilityClass;
    return {
      cls,
      congestion: def.movement.congestion,
      evaluatePeriod: def.movement.evaluatePeriod,
      jitter: def.movement.jitter,
      obstacleBreaker: def.movement.obstacleBreaker,
    };
  }
  if (def?.air) return DEFAULT_MOVEMENT.air;
  return DEFAULT_MOVEMENT.light;
}

export const ENEMY_MOVEMENT: Record<EnemyType, EnemyMovementProfile> = new Proxy({} as Record<EnemyType, EnemyMovementProfile>, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined;
    return enemyMovement(prop);
  },
  has(_t, prop) {
    return typeof prop === 'string' && registry.enemies.getEnemy(prop) !== undefined;
  },
  ownKeys() {
    return registry.enemies.enemies().map((def) => aliasKey(def.id));
  },
  getOwnPropertyDescriptor(_t, prop) {
    if (typeof prop !== 'string' || !registry.enemies.getEnemy(prop)) return undefined;
    return { enumerable: true, configurable: true, value: enemyMovement(prop) };
  },
});

/**
 * Multiplier applied to movement / A* cost when a unit crosses rough terrain.
 * Indexed by BiomeId: 0 Grassland, 1 Desert, 2 Ice, 3 Moon, 4 Rocky Highlands,
 * 5 Volcanic, 6 Swamp. Hovering swarm units ignore most penalties.
 */
const ROUGH_COSTS: Record<MobilityClass, readonly number[]> = {
  light: [1.15, 1.25, 1.25, 1.3, 1.35, 1.25, 1.7],
  swarm: [1.04, 1.08, 1.04, 1.1, 1.18, 1.04, 1.08],
  heavy: [1.3, 1.6, 1.45, 1.55, 1.45, 1.35, 1.9],
  siege: [1.35, 1.8, 1.35, 1.7, 1.55, 1.45, 2.1],
  engineer: [1.1, 1.15, 1.2, 1.2, 1.25, 1.15, 1.45],
  boss: [1.25, 1.5, 1.35, 1.65, 1.5, 1.3, 1.9],
  air: [1, 1, 1, 1, 1, 1, 1],
};

/** Cost of entering a cell for a given unit. `null` means the terrain is impassable. */
export function terrainMoveCost(type: EnemyType, biome: BiomeId, terrain: TerrainKind): number | null {
  if (terrain === 0) return 1;
  if (terrain === 2) return null;
  const cls = enemyMovement(type).cls;
  const row = ROUGH_COSTS[cls] ?? ROUGH_COSTS.light;
  return row[biome] ?? row[0];
}

/** Movement-speed multiplier while a unit is standing in rough terrain. */
export function terrainSpeedFactor(type: EnemyType, biome: BiomeId, terrain: TerrainKind): number {
  const cost = terrainMoveCost(type, biome, terrain);
  if (cost === null) return 0;
  return Math.max(0.45, Math.min(1, 1 / cost));
}

export function turretCost(config: TurretConfig, existingTowerCount = 0): number {
  const frame = FRAMES[config.frameId];
  const weapon = WEAPONS[config.weaponId];
  const modifier = MODIFIERS[config.modifierId];
  const base = (frame?.cost ?? 0) + (weapon?.cost ?? 0) + (modifier?.cost ?? 0);
  const researchMult = getTowerCostResearchMultiplier(config.weaponId);
  return Math.max(0, Math.round(base * researchMult * towerCostMultiplier(existingTowerCount)));
}

export function turretUpkeep(totalCost: number): number {
  return Math.max(1, Math.round(totalCost * 0.03));
}

/** Legacy helper retained for compatibility; progressive costs use turretUpgradeCost(). */
export function upgradeCost(totalCost: number, currentLevel: number): number {
  const cost = turretUpgradeCost({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, 'damage', currentLevel);
  void totalCost;
  return cost;
}

export function computeTurretStats(config: TurretConfig, upgrades: TurretUpgrades): TurretStats {
  const frame = FRAMES[config.frameId] ?? FRAMES.sentry;
  const weapon = WEAPONS[config.weaponId];
  if (!weapon) {
    throw new Error(`Unknown tower weapon "${config.weaponId}"`);
  }
  const lv = (key: UpgradeStat): number => {
    const value = (upgrades as unknown as Record<string, number | undefined>)[key] ?? 0;
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  };
  // Specialised weapons carry their own elemental payload (flamethrower burns, cryo emitter chills).
  const chosenModifier = MODIFIERS[weapon.innateModifier ?? config.modifierId] ?? MODIFIERS.none;
  const modifier = chosenModifier ?? { damageMult: 1, burnDps: 0, burnDuration: 0, slowFactor: 1, slowDuration: 0 };
  const dmgMult = frame.damageMult * modifier.damageMult * linearUpgradeMult(lv('damage'), UPGRADE_DEFS.damage.perLevel);
  const rateMult = frame.rateMult * linearUpgradeMult(lv('rate'), UPGRADE_DEFS.rate.perLevel);
  const rangeMult = frame.rangeMult * linearUpgradeMult(lv('range'), UPGRADE_DEFS.range.perLevel);
  const research = getTowerResearchModifiers(weapon.id, config.frameId);
  const damage = Math.min(1e12, weapon.damage * dmgMult * research.damageMult);
  const fireRate = Math.min(1e6, weapon.fireRate * rateMult * research.fireRateMult);
  const accuracyCrit = lv('accuracy') * UPGRADE_DEFS.accuracy.perLevel + lv('crit') * UPGRADE_DEFS.crit.perLevel;
  const mag = weaponMagazineProfile(weapon.id);
  const magazineSize = mag ? Math.max(1, Math.floor(mag.magazine * linearUpgradeMult(lv('magazine'), UPGRADE_DEFS.magazine.perLevel))) : 0;
  const reloadTime = mag ? Math.max(0.1, mag.reload * Math.pow(1 - UPGRADE_DEFS.reload.perLevel, lv('reload'))) : 0;
  return {
    damage,
    fireRate,
    range: Math.min(200, weapon.range * rangeMult * research.rangeMult),
    projectileSpeed: Math.min(1000, weapon.projectileSpeed * linearUpgradeMult(lv('velocity'), UPGRADE_DEFS.velocity.perLevel)),
    splash: weapon.splash * (1 + 0.04 * lv('ammoPotency')),
    armorPen: Math.min(1, weapon.armorPen + (localId(weapon.id) === 'saw_blades' ? lv('damage') * 0.1 : 0) + research.armorPenFlat),
    critChance: Math.min(1, weapon.critChance + accuracyCrit),
    critMult: weapon.critMult,
    canHitAir: weapon.canHitAir,
    requiresLos: weapon.requiresLos,
    homing: weapon.homing,
    burnDps: modifier.burnDps * linearUpgradeMult(lv('ammoPotency'), UPGRADE_DEFS.ammoPotency.perLevel),
    burnDuration: modifier.burnDuration,
    slowFactor: modifier.slowFactor,
    slowDuration: modifier.slowDuration,
    turnRate: frame.turnRate * (1 + lv('accuracy') * UPGRADE_DEFS.accuracy.perLevel),
    dps: damage * fireRate,
    accuracyCritBonus: accuracyCrit,
    magazineSize,
    reloadTime,
  };
}

// ---------------------------------------------------------------------------
// Wave planning (core roster plus registered community/custom enemies)
// ---------------------------------------------------------------------------

const CORE_ENEMY_ORDER = ['scout', 'swarm', 'saboteur', 'tank', 'siege', 'bomber', 'colossus', 'frost_warden', 'dune_tyrant', 'skybreaker'];

/** Core order stays as legacy bare ids; registered mod enemies append their canonical ids. */
export const ENEMY_ORDER: EnemyType[] = [...CORE_ENEMY_ORDER];

/** Registered enemies outside the core roster, in registration order. */
function extraEnemyIds(): string[] {
  const core = new Set(CORE_ENEMY_ORDER.map((id) => `core:${id}`));
  return registry.enemies
    .allRecords()
    .filter((r) => !core.has(r.id))
    .map((r) => r.id);
}

export function refreshContentFacades(): void {
  const extras = extraEnemyIds();
  ENEMY_ORDER.length = 0;
  ENEMY_ORDER.push(...CORE_ENEMY_ORDER, ...extras);
  TRAP_ORDER.length = 0;
  TRAP_ORDER.push(...registry.traps.ordered().map((t) => aliasKey(t.id) as TrapKind));
}

/**
 * Hit points and damage multiplier for an enemy spawned on a given wave.
 * `hp` scales regular units, `bossHp` scales bosses/components more gently, and
 * `reward` rises faster so later waves fund the heavier defences they demand.
 */
export function waveScaling(wave: number, rules: GameRules): { hp: number; bossHp: number; damage: number; reward: number } {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  return {
    // Compounding late-wave toughness keeps pace with unlimited tower upgrades and stacked abilities.
    hp: Math.pow(1.08, w - 1) * rules.enemyScaling,
    bossHp: Math.pow(1.07, w - 1) * rules.enemyScaling,
    damage: Math.pow(1.055, w - 1) * rules.enemyScaling,
    reward: 1 + 0.04 * (w - 1),
  };
}

/** Deterministic roster for a wave (used both for spawning and for the UI preview). */
export function planWave(wave: number, rules: GameRules): WavePreview {
  const counts: Partial<Record<EnemyType, number>> = {};
  // Total enemy count grows without an upper cap: the renderer/simulation draw and
  // active-spawn limits decide how many are shown at once, never the wave plan.
  counts.scout = 5 + Math.round(wave * 1.2);
  if (wave >= 2) counts.swarm = Math.round((wave - 1) * 2.2);
  if (wave >= 2) counts.saboteur = 1 + Math.floor((wave - 2) / 2);
  if (wave >= 3) counts.tank = 1 + Math.floor((wave - 3) / 3);
  if (wave >= 4) counts.siege = Math.floor((wave + 1) / 4);
  if (rules.aircraftEnabled && wave >= 3) counts.bomber = 1 + Math.floor((wave - 3) / 3);
  const boss = wave % 5 === 0;
  if (boss) {
    // Boss waves are about the Colossus: trim its escort so the player can focus fire and breathe between waves.
    for (const type of CORE_ENEMY_ORDER) {
      if (type === 'colossus') continue;
      const n = counts[type] ?? 0;
      if (n > 0) counts[type] = Math.max(1, Math.round(n * 0.7));
    }
    counts.colossus = 1;
  }
  // Additional boss archetypes rotate in from wave 10 onward (every 10th wave).
  if (wave >= 10 && wave % 10 === 0) {
    const cycle = Math.floor(wave / 10) % 3;
    const extra = cycle === 1 ? 'frost_warden' : cycle === 2 ? 'dune_tyrant' : 'skybreaker';
    counts[extra] = (counts[extra] ?? 0) + 1;
  }
  // Every 25th wave is a high-end milestone: multiple bosses of every archetype crash in together.
  if (wave >= 25 && wave % 25 === 0) {
    const tier = Math.max(1, Math.floor(wave / 25));
    counts.frost_warden = (counts.frost_warden ?? 0) + tier;
    counts.dune_tyrant = (counts.dune_tyrant ?? 0) + tier;
    counts.skybreaker = (counts.skybreaker ?? 0) + tier;
  }

  const entries: WavePreview['entries'] = [];
  for (const type of CORE_ENEMY_ORDER) {
    const count = counts[type] ?? 0;
    if (count > 0) entries.push({ type, name: ENEMIES[type].name, count });
  }
  // Community/custom enemies declare an optional spawn block. Without one they
  // stay out of automatic waves (scripts or future game modes can still spawn them).
  for (const id of extraEnemyIds()) {
    const def = registry.enemies.getEnemy(id);
    const spawn = def?.spawn;
    if (!def || !spawn) continue;
    const minWave = spawn.minWave ?? 2;
    if (wave < minWave) continue;
    if (spawn.bossOnly && !boss) continue;
    const max = spawn.maxCount ?? 4;
    const count = Math.max(1, Math.min(max, 1 + Math.floor((wave - minWave) / 3)));
    entries.push({ type: id, name: def.name, count });
  }
  return { wave, entries, boss };
}

/** Builds the timed spawn queue for a wave. Deterministic for (seed, wave, rules). */
export function buildSpawnQueue(wave: number, rules: GameRules): SpawnEntry[] {
  const preview = planWave(wave, rules);
  const rng = new RNG(((rules.seed >>> 0) ^ Math.imul(wave + 17, 2654435761) ^ (rules.aircraftEnabled ? 0xa5a5 : 0)) >>> 0);
  const tokens: EnemyType[] = [];
  const bossTokens: EnemyType[] = [];
  for (const entry of preview.entries) {
    const def = ENEMIES[entry.type];
    for (let i = 0; i < entry.count; i++) {
      if (def?.boss) bossTokens.push(entry.type);
      else tokens.push(entry.type);
    }
  }
  // Colossus always leads the high-end arrival, followed by the other boss archetypes.
  bossTokens.sort((a, b) => {
    const order = (t: EnemyType): number => (localId(t) === 'colossus' ? 0 : CORE_ENEMY_ORDER.indexOf(localId(t)) + 1);
    return order(a) - order(b);
  });
  // Fisher-Yates shuffle for variety while keeping the wave deterministic.
  for (let i = tokens.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    [tokens[i], tokens[j]] = [tokens[j], tokens[i]];
  }
  const queue: SpawnEntry[] = [];
  let t = 0.6;
  for (const type of tokens) {
    const def = ENEMIES[type];
    const spawnRule = registry.enemies.getEnemy(type)?.spawn;
    const coreGap = localId(type) === 'swarm' ? 0.26 : localId(type) === 'scout' ? 0.48 : localId(type) === 'saboteur' ? 0.7 : def.air ? 1.0 : localId(type) === 'tank' ? 0.95 : 1.35;
    const gapBase = spawnRule?.gap ?? coreGap;
    queue.push({ time: t, type, gate: rng.int(0, 4) });
    t += gapBase * rng.range(0.7, 1.3);
  }
  // Give the player a short breather after the escort is cleared before the bosses arrive.
  for (let i = 0; i < bossTokens.length; i++) {
    t += 4 + i * 2;
    queue.push({ time: t, type: bossTokens[i], gate: rng.int(0, 4) });
  }
  return queue;
}

/** Bonus credits paid for clearing a wave. Generous enough to rebuild and upgrade before the next push. */
export function waveBonus(wave: number): number {
  return 60 + wave * 16;
}

/** Total number of enemies in a wave, for HUD counters. */
export function waveEnemyCount(wave: number, rules: GameRules): number {
  return planWave(wave, rules).entries.reduce((sum, e) => sum + e.count, 0);
}

// ---------------------------------------------------------------------------
// Trap order and registry-driven synchronisation
// ---------------------------------------------------------------------------

export const TRAP_ORDER: TrapKind[] = [];

registry.subscribe(() => refreshContentFacades());
refreshContentFacades();
