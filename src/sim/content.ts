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
  WavePreview,
  WeaponDef,
  WeaponId,
} from './types';
import { RNG } from './rng';

// ---------------------------------------------------------------------------
// Global balance constants
// ---------------------------------------------------------------------------

export const WALL_COST = 25;
export const WALL_HP = 180;
export const ROADWAY_COST = 40;
export const ROADWAY_HP = 120;

export interface TrapDef {
  id: TrapKind;
  name: string;
  cost: number;
  hp: number;
  short: string;
  description: string;
  tags: string[];
}

/** Drivable traps. Vehicles cross all of them like open ground, so they never block a route. */
export const TRAP_DEFS: Record<TrapKind, TrapDef> = {
  roadway: {
    id: 'roadway',
    name: 'Vanishing Roadway',
    cost: ROADWAY_COST,
    hp: ROADWAY_HP,
    short: 'Snaps every 5th vehicle early on, slowing to every 10th later. Upgrades hold back the slowdown.',
    description:
      'A road plate that vanishes under the next vehicles and snaps them out of the convoy — every 5th vehicle at first, slowing to every 10th from wave 11. Even bosses count. Put it on a narrow path to catch whole columns; upgrades keep the snap rate higher for longer.',
    tags: ['Snaps any vehicle', 'Upgrades reduce slowdown'],
  },
  tar_pit: {
    id: 'tar_pit',
    name: 'Tar Pit',
    cost: 30,
    hp: 100,
    short: 'Sticky tar that halves the speed of ground vehicles.',
    description:
      'A pool of thick tar that clings to ground vehicles and halves their speed. Put it on a narrow path to bunch enemies up for your towers.',
    tags: ['Slows 50%', 'Passive'],
  },
  caltrops: {
    id: 'caltrops',
    name: 'Spike Strip',
    cost: 35,
    hp: 100,
    short: 'Punctures and slows the next ground vehicle.',
    description:
      'A hidden spike strip that punctures and slows the next ground vehicle to cross it. Perfect for narrow approaches where vehicles must pass one by one.',
    tags: ['Heavy damage', 'Re-arms'],
  },
  magnet_mine: {
    id: 'magnet_mine',
    name: 'Magnet Mine',
    cost: 55,
    hp: 120,
    short: 'Blasts nearby ground vehicles and throws survivors back.',
    description:
      'Detonates when a ground vehicle passes, blasting nearby vehicles and throwing survivors back. Best on narrow approaches; bosses resist the throw.',
    tags: ['Area blast', 'Knockback'],
  },
};

export const TRAP_ORDER: TrapKind[] = ['roadway', 'tar_pit', 'caltrops', 'magnet_mine'];
export const AIRBASE_COST = 500;
export const AIRBASE_HP = 650;
export const AIRBASE_W = 4;
export const AIRBASE_H = 3;
export const AIRCRAFT_COST = 160;
export const AIRCRAFT_CAPACITY = 3;
export const AIRCRAFT_UPKEEP = 5;
export const MAX_UPGRADE_LEVEL = 3;
export const SELL_REFUND = 0.5;

export const POLICY_OPTIONS: { id: Policy; name: string; description: string }[] = [
  { id: 'closest', name: 'Closest', description: 'Engage the nearest eligible enemy.' },
  { id: 'strongest', name: 'Strongest', description: 'Engage the enemy with the highest remaining health.' },
  { id: 'weakest', name: 'Weakest', description: 'Finish off the enemy with the lowest remaining health.' },
  { id: 'fastest', name: 'Fastest', description: 'Engage the fastest eligible enemy first.' },
  { id: 'siege_first', name: 'Siege first', description: 'Prioritise bosses, siege vehicles, tanks, saboteurs and aircraft.' },
];

// ---------------------------------------------------------------------------
// Tower components
// ---------------------------------------------------------------------------

export const FRAMES: Record<FrameId, FrameDef> = {
  sentry: {
    id: 'sentry',
    name: 'Sentry Frame',
    cost: 60,
    hp: 180,
    damageMult: 1,
    rateMult: 1,
    rangeMult: 1,
    turnRate: 7.5,
    description: 'Balanced 1×1 mount. Cheap, quick to turn, no modifiers.',
  },
  bastion: {
    id: 'bastion',
    name: 'Bastion Frame',
    cost: 120,
    hp: 340,
    damageMult: 1.2,
    rateMult: 0.95,
    rangeMult: 1.1,
    turnRate: 5.5,
    description: 'Armoured heavy mount. +20% damage, +10% range, slower tracking.',
  },
  aegis: {
    id: 'aegis',
    name: 'Aegis Frame',
    cost: 110,
    hp: 250,
    damageMult: 0.9,
    rateMult: 1.15,
    rangeMult: 1.3,
    turnRate: 9.5,
    description: 'Long-range fire-control mount. +30% range, +15% fire rate.',
  },
};

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  autocannon: {
    id: 'autocannon',
    name: 'Autocannon',
    family: 'kinetic',
    techBand: 'Kinetic · Band I',
    cost: 80,
    damage: 13,
    fireRate: 4.2,
    range: 6.0,
    projectileSpeed: 22,
    splash: 0,
    armorPen: 0.1,
    critChance: 0.06,
    critMult: 1.6,
    canHitAir: true,
    requiresLos: true,
    homing: true,
    description: 'Rapid tracer fire. Reliable against swarm, scouts and aircraft.',
    color: '#ffd166',
  },
  railcannon: {
    id: 'railcannon',
    name: 'Rail Cannon',
    family: 'kinetic',
    techBand: 'Kinetic · Band III',
    cost: 160,
    damage: 78,
    fireRate: 0.5,
    range: 10.5,
    projectileSpeed: 38,
    splash: 0,
    armorPen: 0.5,
    critChance: 0.2,
    critMult: 2.0,
    canHitAir: false,
    requiresLos: true,
    homing: true,
    description: 'Long-range armour piercer. Cannot track aircraft. Excels at siege and boss components.',
    color: '#ffb347',
  },
  pulse_laser: {
    id: 'pulse_laser',
    name: 'Pulse Laser',
    family: 'laser',
    techBand: 'Laser · Band II',
    cost: 140,
    damage: 8,
    fireRate: 7.5,
    range: 7.0,
    projectileSpeed: 0,
    splash: 0,
    armorPen: 0.3,
    critChance: 0.08,
    critMult: 1.7,
    canHitAir: true,
    requiresLos: true,
    homing: false,
    description: 'Instant beam. Shreds shields and light armour; strong anti-air.',
    color: '#5fe3ff',
    airSpecialist: true,
  },
  plasma_mortar: {
    id: 'plasma_mortar',
    name: 'Plasma Mortar',
    family: 'plasma',
    techBand: 'Plasma · Band I',
    cost: 190,
    damage: 42,
    fireRate: 0.7,
    range: 8.5,
    projectileSpeed: 9,
    splash: 1.9,
    armorPen: 0.15,
    critChance: 0.03,
    critMult: 1.5,
    canHitAir: false,
    requiresLos: false,
    homing: false,
    description: 'Lobbed plasma shell. Arcs over walls and explodes in an area. Ground targets only.',
    color: '#c77dff',
  },
  flamethrower: {
    id: 'flamethrower',
    name: 'Flamethrower',
    family: 'flame',
    techBand: 'Incendiary · Band I',
    cost: 90,
    damage: 6,
    fireRate: 7.5,
    range: 4.0,
    projectileSpeed: 15,
    splash: 0.85,
    armorPen: 0.15,
    critChance: 0.02,
    critMult: 1.3,
    canHitAir: false,
    requiresLos: true,
    homing: true,
    description: 'Short-range cone of burning fuel. Washes groups in fire and leaves them burning. Ground only.',
    color: '#ff7a2f',
    innateModifier: 'incendiary',
  },
  cryo_emitter: {
    id: 'cryo_emitter',
    name: 'Cryo Emitter',
    family: 'cryo',
    techBand: 'Cryo · Band I',
    cost: 100,
    damage: 4.5,
    fireRate: 5,
    range: 5.8,
    projectileSpeed: 0,
    splash: 0,
    armorPen: 0.25,
    critChance: 0.02,
    critMult: 1.2,
    canHitAir: true,
    requiresLos: true,
    homing: false,
    description: 'Freezing beam. Light damage, but chills targets to 55% speed so walls and guns can finish them. Tracks aircraft.',
    color: '#8fe9ff',
    innateModifier: 'cryo',
    airSpecialist: true,
  },
  saw_blades: {
    id: 'saw_blades',
    name: 'Saw Blade Launcher',
    family: 'saw',
    techBand: 'Saw · Band I',
    cost: 95,
    damage: 18,
    fireRate: 1.5,
    range: 5.8,
    projectileSpeed: 12,
    splash: 0,
    armorPen: 0.35,
    critChance: 0.1,
    critMult: 1.5,
    canHitAir: false,
    requiresLos: true,
    homing: false,
    description: 'Spins out a serrated blade that slices through every enemy in its lane. Damage upgrades fit hardened and diamond-tipped teeth. Ground only.',
    color: '#e8f1f5',
  },
  tesla_coil: {
    id: 'tesla_coil',
    name: 'Tesla Coil',
    family: 'laser',
    techBand: 'Arc · Band II',
    cost: 120,
    damage: 27,
    fireRate: 1.7,
    range: 5.4,
    projectileSpeed: 0,
    splash: 0,
    armorPen: 0.2,
    critChance: 0.05,
    critMult: 1.5,
    canHitAir: true,
    requiresLos: true,
    homing: false,
    description: 'Chain lightning arcs from the primary target to up to three more enemies within 2.8 cells, losing 25% damage per jump. Tracks aircraft.',
    color: '#9fdcff',
    airSpecialist: true,
  },
  rocket_battery: {
    id: 'rocket_battery',
    name: 'Rocket Battery',
    family: 'plasma',
    techBand: 'Explosive · Band II',
    cost: 150,
    damage: 32,
    fireRate: 1.15,
    range: 8.0,
    projectileSpeed: 8.5,
    splash: 1.0,
    armorPen: 0.2,
    critChance: 0.05,
    critMult: 1.5,
    canHitAir: false,
    requiresLos: false,
    homing: true,
    description: 'Homing rockets that arc over walls and burst in a small blast. Reliable reach against clustered ground targets.',
    color: '#ff9d5c',
  },
  ray_gun: {
    id: 'ray_gun',
    name: 'Ray Gun',
    family: 'laser',
    techBand: 'Ray · Band II',
    cost: 130,
    damage: 24,
    fireRate: 2.4,
    range: 7.4,
    projectileSpeed: 0,
    splash: 0,
    armorPen: 0.3,
    critChance: 0.08,
    critMult: 1.6,
    canHitAir: true,
    requiresLos: true,
    homing: false,
    description: 'Fires a piercing ray that scorches every enemy in a straight line, dealing 75% damage after the first. Can sweep aircraft.',
    color: '#7dffb2',
  },
  tornado_tower: {
    id: 'tornado_tower',
    name: 'Tornado Tower',
    family: 'wind',
    techBand: 'Storm · Band II',
    cost: 110,
    damage: 5,
    fireRate: 0.8,
    range: 5.2,
    projectileSpeed: 0,
    splash: 2.0,
    armorPen: 0.1,
    critChance: 0,
    critMult: 1,
    canHitAir: false,
    requiresLos: false,
    homing: false,
    description: 'Summons a whirlwind that lifts nearby ground vehicles (not the Colossus) and carries them back away from the base. Damage upgrades strengthen the winds and push further.',
    color: '#9ff5e3',
  },
  lava_coater: {
    id: 'lava_coater',
    name: 'Lava Coater',
    family: 'flame',
    techBand: 'Magma · Band II',
    cost: 160,
    damage: 20,
    fireRate: 0.8,
    range: 7.0,
    projectileSpeed: 8.5,
    splash: 1.15,
    armorPen: 0.2,
    critChance: 0.03,
    critMult: 1.4,
    canHitAir: false,
    requiresLos: false,
    homing: false,
    description: 'Lobs a glob of molten rock that splashes the target and nearby vehicles, coating them in lava for 16 damage/s over 5s on top of impact damage. Ground only.',
    color: '#ff5a1f',
  },
};

/** Lava Coater burn: strong, sticky damage-over-time that refreshes on every hit. */
export const LAVA_COAT_DPS = 16;
export const LAVA_COAT_DURATION = 5;

export const MODIFIERS: Record<ModifierId, ModifierDef> = {
  none: {
    id: 'none',
    name: 'Standard Load',
    cost: 0,
    damageMult: 1,
    burnDps: 0,
    burnDuration: 0,
    slowFactor: 1,
    slowDuration: 0,
    description: 'No elemental payload.',
  },
  incendiary: {
    id: 'incendiary',
    name: 'Incendiary',
    cost: 45,
    damageMult: 0.92,
    burnDps: 7,
    burnDuration: 3,
    slowFactor: 1,
    slowDuration: 0,
    description: '−8% impact damage. Ignites targets for 7 damage/s over 3s.',
  },
  cryo: {
    id: 'cryo',
    name: 'Cryogenic',
    cost: 45,
    damageMult: 0.85,
    burnDps: 0,
    burnDuration: 0,
    slowFactor: 0.55,
    slowDuration: 1.6,
    description: '−15% impact damage. Chills targets to 55% speed for 1.6s.',
  },
};

export const UPGRADE_INFO: Record<'damage' | 'rate' | 'range', { name: string; effect: string; perLevel: number }> = {
  damage: { name: 'Damage', effect: '+18% damage per level', perLevel: 0.18 },
  rate: { name: 'Fire Rate', effect: '+9% fire rate per level', perLevel: 0.09 },
  range: { name: 'Range', effect: '+6% range per level', perLevel: 0.06 },
};

/** Saw-blade damage tiers: each damage upgrade also hardens the blade and adds armour penetration. */
export const SAW_BLADE_TIERS = ['Serrated Teeth', 'Hardened Blades', 'Diamond-Tipped Blades'] as const;

export function upgradeDisplayName(weaponId: WeaponId, key: 'damage' | 'rate' | 'range', currentLevel: number): string {
  if (weaponId === 'saw_blades' && key === 'damage') {
    if (currentLevel <= 0) return `Damage · ${SAW_BLADE_TIERS[0]}`;
    return SAW_BLADE_TIERS[Math.min(2, currentLevel - 1)];
  }
  return UPGRADE_INFO[key].name;
}

export function upgradeDisplayEffect(weaponId: WeaponId, key: 'damage' | 'rate' | 'range', currentLevel: number): string {
  if (weaponId === 'saw_blades' && key === 'damage') {
    const next = SAW_BLADE_TIERS[Math.min(2, currentLevel)];
    return currentLevel <= 0
      ? `+18% damage: fit ${next.toLowerCase()} (+10% armour penetration)`
      : `+18% damage: upgrade to ${next} (+10% armour penetration)`;
  }
  return `${UPGRADE_INFO[key].effect}: +${Math.round(UPGRADE_INFO[key].perLevel * 100)}%`;
}

export function emptyUpgrades(): TurretUpgrades {
  return { damage: 0, rate: 0, range: 0 };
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

export const ENEMY_MOVEMENT: Record<EnemyType, EnemyMovementProfile> = {
  scout: { cls: 'light', congestion: 0.95, evaluatePeriod: 1.25, jitter: 0.2, obstacleBreaker: false },
  swarm: { cls: 'swarm', congestion: 1.15, evaluatePeriod: 1.6, jitter: 0.24, obstacleBreaker: false },
  tank: { cls: 'heavy', congestion: 0.45, evaluatePeriod: 2.4, jitter: 0.1, obstacleBreaker: false },
  siege: { cls: 'siege', congestion: 0.28, evaluatePeriod: 2.7, jitter: 0.08, obstacleBreaker: true },
  saboteur: { cls: 'engineer', congestion: 0.7, evaluatePeriod: 1.8, jitter: 0.14, obstacleBreaker: false },
  bomber: { cls: 'air', congestion: 0, evaluatePeriod: 99, jitter: 0, obstacleBreaker: false },
  colossus: { cls: 'boss', congestion: 0.18, evaluatePeriod: 3, jitter: 0.06, obstacleBreaker: true },
};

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
  return ROUGH_COSTS[ENEMY_MOVEMENT[type].cls][biome];
}

/** Movement-speed multiplier while a unit is standing in rough terrain. */
export function terrainSpeedFactor(type: EnemyType, biome: BiomeId, terrain: TerrainKind): number {
  const cost = terrainMoveCost(type, biome, terrain);
  if (cost === null) return 0;
  return Math.max(0.45, Math.min(1, 1 / cost));
}

export function turretCost(config: TurretConfig): number {
  return FRAMES[config.frameId].cost + WEAPONS[config.weaponId].cost + MODIFIERS[config.modifierId].cost;
}

export function turretUpkeep(totalCost: number): number {
  return Math.max(1, Math.round(totalCost * 0.03));
}

export function upgradeCost(totalCost: number, currentLevel: number): number {
  return Math.round(totalCost * 0.3 * (currentLevel + 1));
}

export function computeTurretStats(config: TurretConfig, upgrades: TurretUpgrades): TurretStats {
  const frame = FRAMES[config.frameId];
  const weapon = WEAPONS[config.weaponId];
  // Specialised weapons carry their own elemental payload (flamethrower burns, cryo emitter chills).
  const modifier = MODIFIERS[weapon.innateModifier ?? config.modifierId];
  const dmgMult = frame.damageMult * modifier.damageMult * (1 + UPGRADE_INFO.damage.perLevel * upgrades.damage);
  const rateMult = frame.rateMult * (1 + UPGRADE_INFO.rate.perLevel * upgrades.rate);
  const rangeMult = frame.rangeMult * (1 + UPGRADE_INFO.range.perLevel * upgrades.range);
  const damage = weapon.damage * dmgMult;
  const fireRate = weapon.fireRate * rateMult;
  return {
    damage,
    fireRate,
    range: weapon.range * rangeMult,
    projectileSpeed: weapon.projectileSpeed,
    splash: weapon.splash,
    armorPen: weapon.armorPen + (weapon.id === 'saw_blades' ? upgrades.damage * 0.1 : 0),
    critChance: weapon.critChance,
    critMult: weapon.critMult,
    canHitAir: weapon.canHitAir,
    requiresLos: weapon.requiresLos,
    homing: weapon.homing,
    burnDps: modifier.burnDps,
    burnDuration: modifier.burnDuration,
    slowFactor: modifier.slowFactor,
    slowDuration: modifier.slowDuration,
    turnRate: frame.turnRate,
    dps: damage * fireRate,
  };
}

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

export const ENEMIES: Record<EnemyType, EnemyDef> = {
  scout: {
    type: 'scout',
    name: 'Jackal Scout',
    role: 'Light Recon',
    hp: 46,
    speed: 2.25,
    armor: 0,
    reward: 12,
    baseDamage: 7,
    attackInterval: 1.0,
    attackRange: 1.4,
    size: 0.72,
    air: false,
    saboteur: false,
    threat: 1,
    description: 'Fast reconnaissance bike. Rushes the base in loose packs.',
    ability: 'High speed. Slows down when queued behind heavier vehicles.',
    vulnerabilities: 'All weapons. Crowd-control and area damage.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
  },
  swarm: {
    type: 'swarm',
    name: 'Mite Drone',
    role: 'Swarm',
    hp: 24,
    speed: 2.7,
    armor: 0,
    reward: 6,
    baseDamage: 4,
    attackInterval: 0.8,
    attackRange: 1.35,
    size: 0.5,
    air: false,
    saboteur: false,
    threat: 1,
    description: 'Expendable drone that overwhelms defences through numbers and congestion.',
    ability: 'Very fast, very fragile. Packs tightly in corridors.',
    vulnerabilities: 'Autocannons, plasma splash, incendiary, cryo.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
  },
  tank: {
    type: 'tank',
    name: 'Bulwark Tank',
    role: 'Heavy Assault',
    hp: 260,
    speed: 0.95,
    armor: 0.35,
    reward: 46,
    baseDamage: 26,
    attackInterval: 1.4,
    attackRange: 1.5,
    size: 0.95,
    air: false,
    saboteur: false,
    threat: 3,
    description: 'Armoured main battle tank built to absorb fire and lead columns.',
    ability: '35% armour. Its slow speed creates queues behind it in narrow corridors.',
    vulnerabilities: 'Rail Cannon, Pulse Laser, armour-piercing and plasma.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
  },
  siege: {
    type: 'siege',
    name: 'Manticore Siege',
    role: 'Siege Artillery',
    hp: 560,
    speed: 0.6,
    armor: 0.45,
    reward: 90,
    baseDamage: 46,
    attackInterval: 2.2,
    attackRange: 2.6,
    size: 1.1,
    air: false,
    saboteur: false,
    threat: 5,
    description: 'Self-propelled siege gun. Opens fire on the base from two cells away.',
    ability: '45% armour. Stops early and bombards from range, blocking the corridor behind it.',
    vulnerabilities: 'Rail Cannon, focused fire, plasma mortar.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
  },
  saboteur: {
    type: 'saboteur',
    name: 'Null Saboteur',
    role: 'Wall Breacher',
    hp: 90,
    speed: 1.9,
    armor: 0.1,
    reward: 40,
    baseDamage: 12,
    attackInterval: 1.2,
    attackRange: 1.4,
    size: 0.72,
    air: false,
    saboteur: true,
    threat: 3,
    description: 'Fast combat engineer carrying thermal cutting charges.',
    ability: 'Paths straight through wall lines and cuts walls open. Walls are otherwise immune to ground forces.',
    vulnerabilities: 'Focus fire, cryo, anything that stops it before it reaches the wall.',
    wallDamage: 26,
    wallInterval: 0.8,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
  },
  bomber: {
    type: 'bomber',
    name: 'Vulture Bomber',
    role: 'Air Raider',
    hp: 150,
    speed: 1.75,
    armor: 0.15,
    reward: 65,
    baseDamage: 20,
    attackInterval: 1.5,
    attackRange: 2.2,
    size: 1.0,
    air: true,
    saboteur: false,
    threat: 4,
    description: 'Ground-attack aircraft that ignores walls and terrain.',
    ability: 'Flies straight to the base. Drops breaching bombs on nearby walls. Only appears when aircraft are enabled.',
    vulnerabilities: 'Autocannon and Pulse Laser. Rail Cannon and Plasma Mortar cannot hit air.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 45,
    bombInterval: 3.5,
    bombRadius: 4.5,
  },
  colossus: {
    type: 'colossus',
    name: 'Siege Colossus',
    role: 'BOSS · Mobile Fortress',
    hp: 1900,
    speed: 0.45,
    armor: 0.22,
    reward: 700,
    baseDamage: 50,
    attackInterval: 2.6,
    attackRange: 2.6,
    size: 2.4,
    air: false,
    saboteur: false,
    threat: 10,
    description: 'A rolling fortress with independently targetable systems. Every five waves it leads the assault.',
    ability: 'Shield Generator reduces incoming damage by 25%. The Siege Cannon bombards the base. The Drive Engine sets its pace.',
    vulnerabilities: 'Select a component on the battlefield (or in this panel) and issue FOCUS FIRE. Destroying components strips its defences.',
    wallDamage: 0,
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
    boss: {
      name: 'Siege Colossus',
      title: 'Mobile Fortress',
      components: [
        {
          id: 'engine',
          name: 'Drive Engine',
          ox: -0.58,
          oy: 0.52,
          radius: 0.44,
          hp: 300,
          effect: 'engine',
          effectLabel: 'Destroyed: halves movement speed.',
          description: 'Propulsion plant. A crippled engine leaves the Colossus crawling in kill zones.',
        },
        {
          id: 'shield',
          name: 'Shield Generator',
          ox: 0.42,
          oy: -0.62,
          radius: 0.4,
          hp: 260,
          effect: 'shield',
          effectLabel: 'Active: −25% damage taken by the hull and other components. Destroy it to remove the shield.',
          description: 'Projects a layered energy shield around the fortress.',
        },
        {
          id: 'cannon',
          name: 'Siege Cannon',
          ox: 0.58,
          oy: 0.5,
          radius: 0.42,
          hp: 280,
          effect: 'cannon',
          effectLabel: 'Destroyed: −50% base damage.',
          description: 'Main bombardment battery. Disabling it protects the base.',
        },
        {
          id: 'core',
          name: 'Reactor Core',
          ox: 0,
          oy: 0,
          radius: 0.34,
          hp: 360,
          effect: 'core',
          effectLabel: 'Destroyed: detonates for 25% of the Colossus\'s maximum health and collapses the shield.',
          description: 'Exposed power core at the heart of the hull.',
        },
      ],
    },
  },
};

export const ENEMY_ORDER: EnemyType[] = ['scout', 'swarm', 'saboteur', 'tank', 'siege', 'bomber', 'colossus'];

/**
 * Hit points and damage multiplier for an enemy spawned on a given wave.
 * `hp` scales regular units, `bossHp` scales bosses/components more gently, and
 * `reward` rises faster so later waves fund the heavier defences they demand.
 */
export function waveScaling(wave: number, rules: GameRules): { hp: number; bossHp: number; damage: number; reward: number } {
  return {
    hp: (1 + 0.1 * (wave - 1)) * rules.enemyScaling,
    bossHp: (1 + 0.075 * (wave - 1)) * rules.enemyScaling,
    damage: (1 + 0.045 * (wave - 1)) * rules.enemyScaling,
    reward: 1 + 0.05 * (wave - 1),
  };
}

/** Deterministic roster for a wave (used both for spawning and for the UI preview). */
export function planWave(wave: number, rules: GameRules): WavePreview {
  const counts: Partial<Record<EnemyType, number>> = {};
  counts.scout = Math.min(40, 5 + Math.round(wave * 1.2));
  if (wave >= 2) counts.swarm = Math.min(30, Math.round((wave - 1) * 2.2));
  if (wave >= 2) counts.saboteur = Math.min(8, 1 + Math.floor((wave - 2) / 2));
  if (wave >= 3) counts.tank = Math.min(8, 1 + Math.floor((wave - 3) / 3));
  if (wave >= 4) counts.siege = Math.min(8, Math.floor((wave + 1) / 4));
  if (rules.aircraftEnabled && wave >= 3) counts.bomber = Math.min(6, 1 + Math.floor((wave - 3) / 3));
  const boss = wave % 5 === 0;
  if (boss) {
    // Boss waves are about the Colossus: trim its escort so the player can focus fire and breathe between waves.
    for (const type of ENEMY_ORDER) {
      if (type === 'colossus') continue;
      const n = counts[type] ?? 0;
      if (n > 0) counts[type] = Math.max(1, Math.round(n * 0.7));
    }
    counts.colossus = 1;
  }

  const entries: WavePreview['entries'] = [];
  for (const type of ENEMY_ORDER) {
    const count = counts[type] ?? 0;
    if (count > 0) entries.push({ type, name: ENEMIES[type].name, count });
  }
  return { wave, entries, boss };
}

/** Builds the timed spawn queue for a wave. Deterministic for (seed, wave, rules). */
export function buildSpawnQueue(wave: number, rules: GameRules): SpawnEntry[] {
  const preview = planWave(wave, rules);
  const rng = new RNG(((rules.seed >>> 0) ^ Math.imul(wave + 17, 2654435761) ^ (rules.aircraftEnabled ? 0xa5a5 : 0)) >>> 0);
  const tokens: EnemyType[] = [];
  let bosses = 0;
  for (const entry of preview.entries) {
    if (entry.type === 'colossus') {
      bosses = entry.count;
      continue;
    }
    for (let i = 0; i < entry.count; i++) tokens.push(entry.type);
  }
  // Fisher-Yates shuffle for variety while keeping the wave deterministic.
  for (let i = tokens.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    [tokens[i], tokens[j]] = [tokens[j], tokens[i]];
  }
  const queue: SpawnEntry[] = [];
  let t = 0.6;
  for (const type of tokens) {
    const def = ENEMIES[type];
    const gapBase = type === 'swarm' ? 0.26 : type === 'scout' ? 0.48 : type === 'saboteur' ? 0.7 : def.air ? 1.0 : type === 'tank' ? 0.95 : 1.35;
    queue.push({ time: t, type, gate: rng.int(0, 4) });
    t += gapBase * rng.range(0.7, 1.3);
  }
  // Give the player a short breather after the escort is cleared before the Colossus arrives.
  for (let i = 0; i < bosses; i++) {
    t += 4 + i * 2;
    queue.push({ time: t, type: 'colossus', gate: rng.int(0, 4) });
  }
  return queue;
}

/** Bonus credits paid for clearing a wave. Generous enough to rebuild and upgrade before the next push. */
export function waveBonus(wave: number): number {
  return 70 + wave * 18;
}

/** Total number of enemies in a wave, for HUD counters. */
export function waveEnemyCount(wave: number, rules: GameRules): number {
  return planWave(wave, rules).entries.reduce((sum, e) => sum + e.count, 0);
}
