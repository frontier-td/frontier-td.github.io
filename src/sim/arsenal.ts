// Advanced Arsenal data: ammunition, scalable upgrades, static defensive
// structures and engineered terrain. Pure data + pure formulas; the simulation
// consumes these definitions rather than hardcoding per-weapon behaviour.

import type { UpgradeStat, WeaponFamily } from './types';

// ---------------------------------------------------------------------------
// Ammunition
// ---------------------------------------------------------------------------

export type AmmoCategory = 'conventional' | 'experimental' | 'fantasy';

export type AmmoEffect =
  | 'standard'
  | 'armor_piercing'
  | 'explosive'
  | 'incendiary'
  | 'hollow_point'
  | 'fragmentation'
  | 'tracer'
  | 'ap_explosive'
  | 'cryo'
  | 'corrosive'
  | 'emp'
  | 'shock'
  | 'thermobaric'
  | 'magnetic'
  | 'plasma'
  | 'void'
  | 'quantum'
  | 'singularity'
  | 'chain_lightning'
  | 'frost_nova'
  | 'reality_fracture'
  | 'annihilation';

export interface AmmoDef {
  id: string;
  name: string;
  category: AmmoCategory;
  effect: AmmoEffect;
  description: string;
  /** Multiplicative base damage modifier. */
  damageMult: number;
  armorPenBonus: number;
  projectileSpeedMult: number;
  sizeMult: number;
  splashMult: number;
  splashAdd: number;
  critChanceBonus: number;
  /** One-time credit cost to unlock this ammunition for a weapon. No per-shot cost. */
  unlockCost: number;
  color: string;
  trailColor: string;
  altColor?: string;
  glow: boolean;
  // Effect-specific tunables
  burnDps?: number;
  burnDuration?: number;
  slowFactor?: number;
  slowDuration?: number;
  freezeChance?: number;
  corrodeDps?: number;
  corrodeDuration?: number;
  corrodeMaxStacks?: number;
  empDuration?: number;
  chainCount?: number;
  chainRange?: number;
  chainFalloff?: number;
  fragmentCount?: number;
  fragmentRadius?: number;
  fragmentDamageMult?: number;
  pullStrength?: number;
  pullRadius?: number;
  pullDuration?: number;
  captureRadius?: number;
  executeThreshold?: number;
  /** Maximum enemies one gravity well can swallow (optional; default unlimited when >0 captureRadius). */
  captureCount?: number;
  lightArmorBonus?: number;
  penetrateCount?: number;
  penetrateChance?: number;
  slowOnHit?: boolean;
}

function ammo(def: Partial<AmmoDef> & Pick<AmmoDef, 'id' | 'name' | 'category' | 'effect' | 'description' | 'unlockCost' | 'color'>): AmmoDef {
  return {
    damageMult: 1,
    armorPenBonus: 0,
    projectileSpeedMult: 1,
    sizeMult: 1,
    splashMult: 1,
    splashAdd: 0,
    critChanceBonus: 0,
    trailColor: def.color,
    glow: false,
    ...def,
  };
}

export const AMMUNITION_LIST: AmmoDef[] = [
  // Conventional
  ammo({ id: 'standard', name: 'Standard', category: 'conventional', effect: 'standard', description: 'General-purpose rounds. Balanced damage and inexpensive to unlock.', unlockCost: 0, color: '#ffe2b0' }),
  ammo({ id: 'armor_piercing', name: 'Armour Piercing', category: 'conventional', effect: 'armor_piercing', description: 'Tungsten-cored penetrators trade a little raw damage for much higher armour penetration.', damageMult: 0.95, armorPenBonus: 0.3, unlockCost: 45, color: '#ffd166' }),
  ammo({ id: 'high_explosive', name: 'High Explosive', category: 'conventional', effect: 'explosive', description: 'Detonates on impact with a much larger blast radius and stronger area damage.', damageMult: 1.12, splashMult: 1.6, splashAdd: 1.0, projectileSpeedMult: 0.92, unlockCost: 60, color: '#ff9f43' }),
  ammo({ id: 'incendiary', name: 'Incendiary', category: 'conventional', effect: 'incendiary', description: 'Ignites targets on impact, adding damage over time. Fire stacks with other burn sources.', damageMult: 0.9, burnDps: 10, burnDuration: 4, unlockCost: 50, color: '#ff7b3a' }),
  ammo({ id: 'hollow_point', name: 'Hollow Point', category: 'conventional', effect: 'hollow_point', description: 'Expanding rounds shred lightly armoured targets but struggle against heavy plating.', damageMult: 1.15, armorPenBonus: -0.08, lightArmorBonus: 1.5, unlockCost: 45, color: '#ffc38a' }),
  ammo({ id: 'fragmentation', name: 'Fragmentation', category: 'conventional', effect: 'fragmentation', description: 'Bursts into multiple damaging fragments around the impact point.', damageMult: 0.82, splashMult: 1.1, splashAdd: 0.35, fragmentCount: 5, fragmentRadius: 2.1, fragmentDamageMult: 0.32, unlockCost: 65, color: '#d9c7a1' }),
  ammo({ id: 'tracer', name: 'Tracer', category: 'conventional', effect: 'tracer', description: 'High-velocity rounds with alternating red and yellow glowing trails.', damageMult: 1.0, projectileSpeedMult: 1.18, unlockCost: 25, color: '#ff5f5f', trailColor: '#ff5f5f', altColor: '#ffe25f', glow: true }),
  ammo({ id: 'ap_explosive', name: 'Armour-Penetrating Explosive', category: 'conventional', effect: 'ap_explosive', description: 'Combines improved penetration with a compact explosive charge.', damageMult: 1.1, armorPenBonus: 0.2, splashMult: 1.35, splashAdd: 0.8, unlockCost: 85, color: '#ffb347' }),

  // Experimental
  ammo({ id: 'cryo_rounds', name: 'Cryogenic Rounds', category: 'experimental', effect: 'cryo', description: 'Freezing warheads chill targets and can briefly immobilise light vehicles.', damageMult: 0.85, slowFactor: 0.45, slowDuration: 3.2, freezeChance: 0.25, unlockCost: 120, color: '#9fe8ff', glow: true }),
  ammo({ id: 'corrosive_rounds', name: 'Corrosive Rounds', category: 'experimental', effect: 'corrosive', description: 'Acid doses stack damage over time and eat through heavy armour.', damageMult: 0.85, armorPenBonus: 0.15, corrodeDps: 8, corrodeDuration: 5, corrodeMaxStacks: 4, unlockCost: 130, color: '#a8ff5c', glow: true }),
  ammo({ id: 'emp_rounds', name: 'EMP Rounds', category: 'experimental', effect: 'emp', description: 'Disables enemy electronics for a short window, interrupting attacks and abilities.', damageMult: 0.8, empDuration: 2.6, unlockCost: 140, color: '#7fd8ff', glow: true }),
  ammo({ id: 'shock_rounds', name: 'Shock Rounds', category: 'experimental', effect: 'shock', description: 'Electrical rounds arc to nearby enemies on impact.', damageMult: 1.05, chainCount: 3, chainRange: 2.2, chainFalloff: 0.7, unlockCost: 150, color: '#8fe3ff', trailColor: '#d6f4ff', glow: true }),
  ammo({ id: 'thermobaric_rounds', name: 'Thermobaric Rounds', category: 'experimental', effect: 'thermobaric', description: 'Fuel-air warheads produce a huge burning blast, devastating clustered targets.', damageMult: 1.2, splashMult: 1.9, splashAdd: 1.0, burnDps: 8, burnDuration: 3, projectileSpeedMult: 0.9, unlockCost: 160, color: '#ff8a3c', glow: true }),
  ammo({ id: 'magnetic_rounds', name: 'Magnetic Rounds', category: 'experimental', effect: 'magnetic', description: 'Magnetic pulses drag nearby vehicles toward the impact and slow heavy armour.', damageMult: 0.9, pullStrength: 0.7, pullRadius: 2.1, pullDuration: 0.2, slowOnHit: true, slowFactor: 0.6, slowDuration: 2, unlockCost: 150, color: '#8fb8ff', glow: true }),

  // Fantasy
  ammo({ id: 'plasma', name: 'Plasma Rounds', category: 'fantasy', effect: 'plasma', description: 'High-energy bolts burst into searing plasma and ignite survivors.', damageMult: 1.3, splashMult: 1.25, splashAdd: 0.9, burnDps: 9, burnDuration: 3, unlockCost: 240, color: '#a66bff', trailColor: '#56b8ff', glow: true }),
  ammo({ id: 'void', name: 'Void Rounds', category: 'fantasy', effect: 'void', description: 'Impact tears a temporary gravitational distortion that pulls enemies inward. Overlapping wells share their pull.', damageMult: 1.1, pullStrength: 0.9, pullRadius: 2.1, pullDuration: 1.4, unlockCost: 300, color: '#4b2c7a', trailColor: '#b388ff', glow: true }),
  ammo({ id: 'quantum', name: 'Quantum Rounds', category: 'fantasy', effect: 'quantum', description: 'Phased projectiles have a chance to pass through several targets in a line.', damageMult: 1.18, projectileSpeedMult: 1.25, penetrateCount: 4, penetrateChance: 0.75, unlockCost: 340, color: '#6ff2ff', trailColor: '#d9ffff', glow: true }),
  ammo({ id: 'singularity', name: 'Singularity Rounds', category: 'fantasy', effect: 'singularity', description: "Implodes into a short-lived singularity. It swallows up to 2 non-boss enemies below 45% health that reach its core; sturdier targets take void damage and are shoved clear.", damageMult: 1.05, pullStrength: 0.8, pullRadius: 1.8, pullDuration: 1.4, captureRadius: 0.5, executeThreshold: 0.45, captureCount: 2, unlockCost: 560, color: '#211133', trailColor: '#b06bff', glow: true }),
  ammo({ id: 'chain_lightning', name: 'Chain Lightning', category: 'fantasy', effect: 'chain_lightning', description: 'Blue-white lightning leaps between nearby enemies with high retention.', damageMult: 1.1, chainCount: 4, chainRange: 2.6, chainFalloff: 0.8, unlockCost: 340, color: '#b7e8ff', trailColor: '#f2fbff', glow: true }),
  ammo({ id: 'frost_nova', name: 'Frost Nova', category: 'fantasy', effect: 'frost_nova', description: 'Impact expands into an icy field that heavily chills or freezes enemies in radius.', damageMult: 1.0, pullRadius: 2.3, slowFactor: 0.3, slowDuration: 2.8, freezeChance: 0.4, unlockCost: 340, color: '#c6f5ff', trailColor: '#8fd8ff', glow: true }),
  ammo({ id: 'reality_fracture', name: 'Reality Fracture', category: 'fantasy', effect: 'reality_fracture', description: 'A distortion field disrupts enemies: slows movement and disables attacks while inside.', damageMult: 1.05, pullRadius: 2.4, empDuration: 1.8, slowFactor: 0.6, slowDuration: 1.8, unlockCost: 380, color: '#d07bff', trailColor: '#ff9ff3', glow: true }),
  ammo({ id: 'annihilation', name: 'Annihilation Rounds', category: 'fantasy', effect: 'annihilation', description: 'Extremely expensive unstable rounds with devastating area damage and spectacular detonations.', damageMult: 2.4, armorPenBonus: 0.35, splashMult: 1.7, splashAdd: 1.0, burnDps: 12, burnDuration: 3, critChanceBonus: 0.08, unlockCost: 800, color: '#fff4c2', trailColor: '#ffb347', glow: true }),
];

export const AMMUNITION: Record<string, AmmoDef> = Object.fromEntries(AMMUNITION_LIST.map((a) => [a.id, a]));
export const STANDARD_AMMO = AMMUNITION.standard;

/** Data-driven compatibility: core weapon -> compatible ammo ids. */
export const WEAPON_AMMO: Record<string, string[]> = {
  autocannon: ['standard', 'armor_piercing', 'high_explosive', 'incendiary', 'hollow_point', 'fragmentation', 'tracer', 'ap_explosive', 'cryo_rounds', 'corrosive_rounds', 'emp_rounds', 'shock_rounds', 'magnetic_rounds', 'plasma', 'quantum', 'singularity', 'chain_lightning', 'reality_fracture', 'annihilation'],
  railcannon: ['standard', 'armor_piercing', 'hollow_point', 'ap_explosive', 'cryo_rounds', 'corrosive_rounds', 'emp_rounds', 'magnetic_rounds', 'plasma', 'void', 'quantum', 'singularity', 'chain_lightning', 'annihilation'],
  plasma_mortar: ['standard', 'high_explosive', 'incendiary', 'fragmentation', 'ap_explosive', 'cryo_rounds', 'corrosive_rounds', 'thermobaric_rounds', 'plasma', 'void', 'singularity', 'frost_nova', 'reality_fracture', 'annihilation'],
  flamethrower: ['standard', 'incendiary', 'corrosive_rounds', 'thermobaric_rounds', 'emp_rounds', 'plasma', 'singularity', 'frost_nova', 'reality_fracture', 'annihilation'],
  cryo_emitter: ['standard', 'cryo_rounds', 'corrosive_rounds', 'magnetic_rounds', 'plasma', 'void', 'quantum', 'frost_nova', 'reality_fracture'],
  pulse_laser: ['standard', 'armor_piercing', 'emp_rounds', 'shock_rounds', 'plasma', 'void', 'quantum', 'singularity', 'chain_lightning', 'frost_nova', 'reality_fracture', 'annihilation'],
  ray_gun: ['standard', 'armor_piercing', 'hollow_point', 'emp_rounds', 'shock_rounds', 'plasma', 'void', 'quantum', 'singularity', 'chain_lightning', 'reality_fracture', 'annihilation'],
  saw_blades: ['standard', 'armor_piercing', 'hollow_point', 'tracer', 'cryo_rounds', 'corrosive_rounds', 'magnetic_rounds', 'quantum', 'chain_lightning', 'annihilation'],
  tesla_coil: ['standard', 'emp_rounds', 'shock_rounds', 'magnetic_rounds', 'plasma', 'void', 'quantum', 'chain_lightning', 'reality_fracture', 'annihilation'],
  rocket_battery: ['standard', 'high_explosive', 'fragmentation', 'ap_explosive', 'incendiary', 'cryo_rounds', 'thermobaric_rounds', 'magnetic_rounds', 'plasma', 'void', 'singularity', 'frost_nova', 'reality_fracture', 'annihilation'],
  tornado_tower: ['standard', 'fragmentation', 'high_explosive', 'cryo_rounds', 'magnetic_rounds', 'shock_rounds', 'plasma', 'void', 'singularity', 'frost_nova', 'reality_fracture'],
  lava_coater: ['standard', 'high_explosive', 'incendiary', 'fragmentation', 'corrosive_rounds', 'thermobaric_rounds', 'plasma', 'void', 'singularity', 'reality_fracture', 'annihilation'],
};

const FAMILY_AMMO: Record<string, string[]> = {
  kinetic: ['standard', 'armor_piercing', 'hollow_point', 'fragmentation', 'tracer', 'ap_explosive', 'quantum', 'chain_lightning'],
  laser: ['standard', 'emp_rounds', 'shock_rounds', 'plasma', 'quantum', 'singularity', 'reality_fracture', 'chain_lightning'],
  plasma: ['standard', 'high_explosive', 'incendiary', 'fragmentation', 'thermobaric_rounds', 'plasma', 'void', 'singularity', 'annihilation'],
  flame: ['standard', 'incendiary', 'corrosive_rounds', 'thermobaric_rounds', 'plasma', 'reality_fracture'],
  cryo: ['standard', 'cryo_rounds', 'frost_nova', 'corrosive_rounds', 'reality_fracture'],
  saw: ['standard', 'armor_piercing', 'hollow_point', 'tracer'],
  wind: ['standard', 'fragmentation', 'cryo_rounds', 'magnetic_rounds', 'void', 'frost_nova'],
};

export function compatibleAmmoFor(weaponId: string, family: WeaponFamily): string[] {
  const core = WEAPON_AMMO[weaponId] ?? WEAPON_AMMO[weaponId.replace(/^core:/, '')];
  if (core) return core;
  return FAMILY_AMMO[family] ?? ['standard'];
}

export function ammoUnlockedFor(turret: { ammoUnlocked?: string[]; config: { ammoId?: string } }): string[] {
  const list = turret.ammoUnlocked ?? ['standard'];
  return list.includes('standard') ? list : ['standard', ...list];
}

/**
 * Sequential unlock chain for a weapon: standard first, then every compatible
 * round ordered from cheapest to most advanced. There is no wave gate — every
 * tier is available from wave 1 once its predecessor is unlocked.
 */
export function ammoUnlockChain(weaponId: string, family: WeaponFamily): string[] {
  const base = compatibleAmmoFor(weaponId, family).filter((id) => Boolean(AMMUNITION[id]));
  const pos = new Map(base.map((id, i) => [id, i]));
  return [...base].sort((a, b) => {
    if (a === 'standard') return -1;
    if (b === 'standard') return 1;
    const ca = AMMUNITION[a]?.unlockCost ?? 0;
    const cb = AMMUNITION[b]?.unlockCost ?? 0;
    return ca - cb || (pos.get(a) ?? 0) - (pos.get(b) ?? 0);
  });
}

/** Previous ammunition in the chain that must already be unlocked before `ammoId`; null for standard. */
export function ammoPrerequisite(weaponId: string, family: WeaponFamily, ammoId: string): string | null {
  const chain = ammoUnlockChain(weaponId, family);
  const idx = chain.indexOf(ammoId);
  return idx > 0 ? chain[idx - 1] : null;
}

/** Map of ammoId -> prerequisite ammoId (null = standard / no prerequisite) for UI and validation. */
export function ammoPrerequisites(weaponId: string, family: WeaponFamily): Record<string, string | null> {
  const chain = ammoUnlockChain(weaponId, family);
  const out: Record<string, string | null> = {};
  chain.forEach((id, i) => {
    out[id] = i > 0 ? chain[i - 1] : null;
  });
  return out;
}

/** Validates whether `ammoId` may be unlocked now (already-unlocked rounds always pass). */
export function ammoUnlockState(
  weaponId: string,
  family: WeaponFamily,
  unlocked: readonly string[],
  ammoId: string,
): { ok: boolean; prerequisite: string | null; reason?: string } {
  const chain = ammoUnlockChain(weaponId, family);
  const idx = chain.indexOf(ammoId);
  if (idx < 0) return { ok: false, prerequisite: null, reason: 'Incompatible ammunition' };
  if (idx === 0 || unlocked.includes(ammoId)) return { ok: true, prerequisite: null };
  const prev = chain[idx - 1];
  if (!unlocked.includes(prev)) {
    const prevDef = AMMUNITION[prev];
    return {
      ok: false,
      prerequisite: prev,
      reason: `Unlock ${prevDef?.name ?? prev} first — ammunition unlocks in sequence`,
    };
  }
  return { ok: true, prerequisite: prev };
}

/** In-match credit cost to trial an ammunition type for the current game only. */
export function ammoTrialCost(ammoId: string): number {
  const a = AMMUNITION[ammoId];
  if (!a) return 0;
  return Math.max(30, Math.round((a.unlockCost * 2.5) / 5) * 5);
}

/** Potency multiplier for ammunition-specific special effects (not base damage). */
export function ammoPotency(level: number): number {
  return 1 + 0.08 * Math.max(0, level);
}

// ---------------------------------------------------------------------------
// Tower cost escalation (built towers increase future tower prices)
// ---------------------------------------------------------------------------

/** Each existing tower adds 3% (compounding) to the price of the next tower-like structure. */
export const TOWER_COST_ESCALATION = 0.03;

/** Price multiplier applied to turrets, wall-mounted weapons and static defence towers. */
export function towerCostMultiplier(existingTowerCount: number): number {
  const count = Math.max(0, Math.floor(Number.isFinite(existingTowerCount) ? existingTowerCount : 0));
  return Math.min(1e6, Math.pow(1 + TOWER_COST_ESCALATION, count));
}

// ---------------------------------------------------------------------------
// Continuous weapon upgrades
// ---------------------------------------------------------------------------

export interface UpgradeDef {
  id: UpgradeStat;
  name: string;
  description: string;
  baseFactor: number;
  growth: number;
  perLevel: number;
  unit: 'percent' | 'flat';
  /** Whether this upgrade applies to the given weapon (e.g. magazine only when a weapon has a magazine). */
  applies: (weaponId: string) => boolean;
  effectLabel: (level: number) => string;
}

const ALL_WEAPONS = (): boolean => true;
const MAGAZINE_RELOAD: Record<string, { magazine: number; reload: number }> = {
  autocannon: { magazine: 36, reload: 1.25 },
};

export function weaponMagazineProfile(weaponId: string): { magazine: number; reload: number } | null {
  return MAGAZINE_RELOAD[weaponId] ?? MAGAZINE_RELOAD[weaponId.replace(/^core:/, '')] ?? null;
}

export const UPGRADE_ORDER: UpgradeStat[] = ['damage', 'rate', 'range', 'velocity', 'accuracy', 'reload', 'magazine', 'crit', 'ammoPotency'];

export const UPGRADE_DEFS: Record<UpgradeStat, UpgradeDef> = {
  damage: {
    id: 'damage', name: 'Damage', description: 'Increases damage of every projectile or beam by 16% of base damage per level.',
    baseFactor: 0.4, growth: 1.62, perLevel: 0.16, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${Math.round(l * 16)}% base damage (${(1 + 0.16 * l).toFixed(2)}×)`,
  },
  rate: {
    id: 'rate', name: 'Fire Rate', description: 'Fire 8% faster per level relative to base fire rate.',
    baseFactor: 0.45, growth: 1.68, perLevel: 0.08, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 8).toFixed(0)}% fire rate (${(1 + 0.08 * l).toFixed(2)}×)`,
  },
  range: {
    id: 'range', name: 'Range', description: 'Extends effective engagement range by 5.5% per level.',
    baseFactor: 0.34, growth: 1.58, perLevel: 0.055, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 5.5).toFixed(1)}% range (${(1 + 0.055 * l).toFixed(2)}×)`,
  },
  velocity: {
    id: 'velocity', name: 'Projectile Velocity', description: 'Increases projectile speed by 10% per level, reducing lead time and travel delay.',
    baseFactor: 0.25, growth: 1.5, perLevel: 0.1, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 10).toFixed(0)}% projectile velocity`,
  },
  accuracy: {
    id: 'accuracy', name: 'Accuracy', description: 'Stabilised targeting: +3.5% critical chance and +3.5% turret turn rate per level.',
    baseFactor: 0.32, growth: 1.58, perLevel: 0.035, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 3.5).toFixed(1)}% critical chance, +${(l * 3.5).toFixed(1)}% turn rate`,
  },
  reload: {
    id: 'reload', name: 'Reload Speed', description: 'Cuts magazine reload time by 8% per level (multiplicative, always improving).',
    baseFactor: 0.28, growth: 1.5, perLevel: 0.08, unit: 'percent', applies: (id) => Boolean(weaponMagazineProfile(id)),
    effectLabel: (l) => `-${Math.round((1 - Math.pow(0.92, l)) * 100)}% reload time`,
  },
  magazine: {
    id: 'magazine', name: 'Magazine Capacity', description: 'Adds 12% more rounds per magazine per level.',
    baseFactor: 0.34, growth: 1.56, perLevel: 0.12, unit: 'percent', applies: (id) => Boolean(weaponMagazineProfile(id)),
    effectLabel: (l) => `+${(l * 12).toFixed(0)}% magazine capacity`,
  },
  crit: {
    id: 'crit', name: 'Critical Hit', description: 'Increases critical hit probability by 3.5 percentage points per level.',
    baseFactor: 0.45, growth: 1.72, perLevel: 0.035, unit: 'flat', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 3.5).toFixed(1)}% critical chance`,
  },
  ammoPotency: {
    id: 'ammoPotency', name: 'Ammunition Potency', description: 'Improves all special ammunition effects (status damage, blast, pull, duration) by 6% per level.',
    baseFactor: 0.38, growth: 1.62, perLevel: 0.06, unit: 'percent', applies: ALL_WEAPONS,
    effectLabel: (l) => `+${(l * 6).toFixed(0)}% special ammunition effect strength`,
  },
};

const MAX_SAFE_MULT = 1e9;

/** Numerically safe progressive level: no arbitrary rejection; absurd levels are clamped only for arithmetic. */
export function safeUpgradeLevel(level: number): number {
  if (!Number.isFinite(level) || level <= 0) return 0;
  return Math.min(1_000_000, Math.floor(level));
}

/** Linear growth multiplier for additive per-level stats, clamped to a finite bound. */
export function linearUpgradeMult(level: number, perLevel: number): number {
  const safe = safeUpgradeLevel(level);
  return Math.max(1, Math.min(MAX_SAFE_MULT, 1 + perLevel * safe));
}

/** Exponential cost of the next upgrade from the current level: BaseCost × GrowthRate^level. */
export function upgradeCostFor(stat: UpgradeStat, weaponBaseCost: number, currentLevel: number): number {
  const def = UPGRADE_DEFS[stat];
  const base = Math.max(5, weaponBaseCost * def.baseFactor);
  const level = safeUpgradeLevel(currentLevel);
  const raw = base * Math.pow(def.growth, level);
  if (!Number.isFinite(raw)) return Number.MAX_SAFE_INTEGER;
  return Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, Math.round(raw)));
}

/** Legacy compatibility helper: cost growth uses the tower's base cost. */
export function legacyUpgradeCost(totalCost: number, currentLevel: number): number {
  const level = safeUpgradeLevel(currentLevel);
  const raw = totalCost * 0.3 * Math.pow(1.55, level);
  return Number.isFinite(raw) ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(raw)) : Number.MAX_SAFE_INTEGER;
}

// ---------------------------------------------------------------------------
// Static defensive structures
// ---------------------------------------------------------------------------

export type DefenseType = 'radiation' | 'blades' | 'push' | 'blackhole' | 'gate';
export type DefenseUpgradeStat = 'damage' | 'range' | 'frequency' | 'efficiency';

export interface DefenseDef {
  id: DefenseType;
  name: string;
  category: string;
  description: string;
  cost: number;
  hp: number;
  /** Blocks enemy routing (false for gates, which enemies may walk through). */
  blocksRouting: boolean;
  baseRadius: number;
  baseDamage: number;
  baseInterval: number;
  /** Visual / tactical tags. */
  tags: string[];
  upgrades: Record<DefenseUpgradeStat, { name: string; baseCost: number; growth: number; effect: number; description: string }>;
  mountable?: boolean;
}

export const DEFENSE_ORDER: DefenseType[] = ['radiation', 'blades', 'push', 'gate', 'blackhole'];

export const DEFENSE_DEFS: Record<DefenseType, DefenseDef> = {
  radiation: {
    id: 'radiation', name: 'Radiation Tower', category: 'Static Defence', cost: 150, hp: 260, blocksRouting: true,
    baseRadius: 2.5, baseDamage: 10, baseInterval: 0.6, tags: ['Area denial', 'Persistent field', 'Field saturation'],
    description: 'Emits a persistent radiation field that damages enemies inside its radius. Overlapping fields do not stack: the strongest field deals full damage and each additional overlapping tower deals only 30%.',
    upgrades: {
      damage: { name: 'Radiation Intensity', baseCost: 50, growth: 1.62, effect: 0.2, description: '+20% radiation damage per level' },
      range: { name: 'Field Radius', baseCost: 52, growth: 1.62, effect: 0.16, description: '+0.16 cells radius per level' },
      frequency: { name: 'Emission Cycle', baseCost: 62, growth: 1.66, effect: 0.07, description: '+7% damage tick frequency per level' },
      efficiency: { name: 'Containment', baseCost: 66, growth: 1.66, effect: 0.05, description: '+5% radiation penetration per level' },
    },
  },
  blades: {
    id: 'blades', name: 'Rotating Blade Tower', category: 'Static Defence', cost: 150, hp: 280, blocksRouting: true,
    baseRadius: 1.75, baseDamage: 24, baseInterval: 0.38, tags: ['Melee sweep', 'Collision damage'],
    description: 'A continuously rotating assembly of blades. Enemies are damaged only when a physical blade actually sweeps through them, with a short per-target collision interval.',
    upgrades: {
      damage: { name: 'Sharpened Edges', baseCost: 52, growth: 1.58, effect: 0.25, description: '+25% damage per collision' },
      range: { name: 'Blade Span', baseCost: 50, growth: 1.6, effect: 0.2, description: '+0.2 cells blade coverage per level' },
      frequency: { name: 'Drive Speed', baseCost: 48, growth: 1.56, effect: 0.14, description: '+14% rotation speed per level' },
      efficiency: { name: 'Blade Count', baseCost: 95, growth: 1.95, effect: 1, description: '+1 blade every level (max 8)' },
    },
  },
  push: {
    id: 'push', name: 'Push Tower', category: 'Static Defence', cost: 160, hp: 260, blocksRouting: true,
    baseRadius: 3.0, baseDamage: 1.45, baseInterval: 2.4, tags: ['Force pulse', 'Hazard combo'],
    description: 'Pulses directional force that displaces enemies away from the tower. Light units fly far, heavy armour resists. Pushing enemies into water or lava destroys them.',
    upgrades: {
      damage: { name: 'Pulse Strength', baseCost: 55, growth: 1.6, effect: 0.22, description: '+22% push strength per level' },
      range: { name: 'Force Radius', baseCost: 48, growth: 1.6, effect: 0.2, description: '+0.2 cells effective radius per level' },
      frequency: { name: 'Activation Rate', baseCost: 62, growth: 1.65, effect: 0.08, description: '+8% pulse frequency per level' },
      efficiency: { name: 'Focus Coils', baseCost: 82, growth: 1.68, effect: 0.06, description: '+6% displacement against heavy units per level' },
    },
  },
  gate: {
    id: 'gate', name: 'Electrical Gate', category: 'Static Defence', cost: 100, hp: 220, blocksRouting: false,
    baseRadius: 0.95, baseDamage: 6, baseInterval: 0.4, tags: ['Pass-through', 'Repeated shock'],
    description: 'Enemies walk straight through this electrified frame, taking repeated small shocks while in contact. Combine with walls and turrets for a kill zone.',
    upgrades: {
      damage: { name: 'Electrical Intensity', baseCost: 36, growth: 1.58, effect: 0.22, description: '+22% shock damage per level' },
      range: { name: 'Field Coverage', baseCost: 38, growth: 1.6, effect: 0.12, description: '+0.12 cells field reach per level' },
      frequency: { name: 'Arc Frequency', baseCost: 45, growth: 1.62, effect: 0.09, description: '+9% shock frequency per level' },
      efficiency: { name: 'Arc Penetration', baseCost: 52, growth: 1.65, effect: 0.05, description: '+5% electrical armour penetration per level' },
    },
  },
  blackhole: {
    id: 'blackhole', name: 'Black Hole Tower', category: 'Gravitational', cost: 680, hp: 520, blocksRouting: true,
    baseRadius: 3.7, baseDamage: 0.8, baseInterval: 2.2, tags: ['Gravity pulse', 'Capture', 'Interference'],
    description: 'Creates a gravitational well that periodically drags enemies toward its core. Enemies reaching the capture radius are swallowed. Its field also interferes with nearby towers (their range and fire rate drop by 15%).',
    upgrades: {
      damage: { name: 'Gravitational Strength', baseCost: 135, growth: 1.75, effect: 0.25, description: '+25% pull strength per level' },
      range: { name: 'Event Horizon', baseCost: 155, growth: 1.78, effect: 0.28, description: '+0.28 cells gravitational radius per level' },
      frequency: { name: 'Compression Cycle', baseCost: 155, growth: 1.74, effect: 0.07, description: '+7% pull pulse frequency per level' },
      efficiency: { name: 'Core Density', baseCost: 175, growth: 1.8, effect: 0.03, description: '+0.03 cells capture radius per level' },
    },
  },
};

/** Enemy mass / displacement resistance multipliers for push and gravity effects. */
export const ENEMY_DISPLACEMENT_MASS: Record<string, number> = {
  swarm: 0.55,
  scout: 0.8,
  saboteur: 0.95,
  tank: 2.2,
  siege: 3.2,
  bomber: 99,
  colossus: 7,
};

export function enemyDisplacementMass(type: string, air: boolean, boss: boolean): number {
  if (air) return 999;
  const key = type.replace(/^core:/, '');
  if (boss) return Math.max(7, ENEMY_DISPLACEMENT_MASS[key] ?? 5);
  return ENEMY_DISPLACEMENT_MASS[key] ?? 1.4;
}

/** Weapons that may be installed on fortified walls. */
export const WALL_MOUNTABLE_WEAPONS = ['autocannon', 'cryo_emitter', 'pulse_laser', 'rocket_battery'];
export const WALL_MOUNT_MIN_LEVEL = 1;

export function canMountWeaponOnWall(weaponId: string): boolean {
  return WALL_MOUNTABLE_WEAPONS.includes(weaponId.replace(/^core:/, ''));
}

export function wallUpgradeQuote(level: number, baseWallCost: number): { cost: number; hpMult: number; armor: number; nextHpMult: number; nextArmor: number } {
  const lvl = safeUpgradeLevel(level);
  const costRaw = Math.max(20, baseWallCost) * 0.9 * Math.pow(1.6, lvl);
  const hpMult = Math.min(500, Math.pow(1.3, lvl));
  const nextHpMult = Math.min(500, Math.pow(1.3, lvl + 1));
  return {
    cost: Number.isFinite(costRaw) ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(costRaw)) : Number.MAX_SAFE_INTEGER,
    hpMult,
    armor: Math.min(0.6, lvl * 0.04),
    nextHpMult,
    nextArmor: Math.min(0.6, (lvl + 1) * 0.04),
  };
}

// ---------------------------------------------------------------------------
// Engineered terrain
// ---------------------------------------------------------------------------

export type EngineeredTerrain = 'water' | 'lava';

export const TERRAIN_DEFS: Record<EngineeredTerrain, { name: string; cost: number; color: number; css: string; description: string }> = {
  water: { name: 'Water Channel', cost: 14, color: 0x1b8fd6, css: '#1b8fd6', description: 'Impassable to normal routing. Any ground vehicle forced into deep water is destroyed. Barriers cannot be sealed by terrain.' },
  lava: { name: 'Lava Channel', cost: 26, color: 0xff5a1f, css: '#ff5a1f', description: 'Impassable to normal routing. Ground vehicles contacting lava are destroyed instantly. Expensive, powerful environmental hazard.' },
};

export function defenseUpgradeCost(def: DefenseDef, stat: DefenseUpgradeStat, level: number): number {
  const u = def.upgrades[stat];
  const raw = u.baseCost * Math.pow(u.growth, safeUpgradeLevel(level));
  return Number.isFinite(raw) ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(raw)) : Number.MAX_SAFE_INTEGER;
}

export function defenseStats(type: DefenseType, levels: Partial<Record<DefenseUpgradeStat, number>>): {
  radius: number; damage: number; interval: number; pullStrength: number; captureRadius: number; bladeCount: number; rotationSpeed: number; armorPen: number;
} {
  const def = DEFENSE_DEFS[type];
  const lv = (k: DefenseUpgradeStat): number => safeUpgradeLevel(levels[k] ?? 0);
  const freqMult = Math.min(8, 1 + def.upgrades.frequency.effect * lv('frequency'));
  const radius = Math.min(40, def.baseRadius + def.upgrades.range.effect * lv('range') * (type === 'blades' || type === 'push' || type === 'blackhole' || type === 'radiation' ? 1 : 1));
  const damage = def.baseDamage * (1 + def.upgrades.damage.effect * lv('damage'));
  const interval = Math.max(0.08, def.baseInterval / freqMult);
  return {
    radius,
    damage: Math.min(1e9, damage),
    interval,
    pullStrength: Math.min(1e6, def.baseDamage * (1 + def.upgrades.damage.effect * lv('damage'))),
    captureRadius: type === 'blackhole' ? Math.min(3.5, 0.8 + def.upgrades.efficiency.effect * lv('efficiency')) : 0.8,
    bladeCount: type === 'blades' ? Math.min(8, 2 + lv('efficiency')) : 1,
    rotationSpeed: type === 'blades' ? Math.min(40, 2.4 + def.upgrades.frequency.effect * lv('frequency') * 1.2) : 0,
    armorPen: Math.min(0.85, 0.15 + def.upgrades.efficiency.effect * lv('efficiency')),
  };
}
