// Enemy mutation immunities and their tower-counterpart glows.
// Pure data/helpers shared by the simulation, renderer, panels and Tower Guide.

import type { DamageKind, MutationId, WeaponFamily } from './types';
import type { DefenseType } from './arsenal';
import { enemyIntelligence } from './intelligence';

export interface MutationDef {
  id: MutationId;
  name: string;
  /** Short label shown in the enemy panel. */
  immunityLabel: string;
  color: string;
  colorHex: number;
  description: string;
}

export const MUTATION_DEFS: Record<MutationId, MutationDef> = {
  kinetic: {
    id: 'kinetic',
    name: 'Kinetic Ward',
    immunityLabel: 'Kinetic immune',
    color: '#ffd166',
    colorHex: 0xffd166,
    description: 'Ignores Autocannon and Rail Cannon kinetic damage.',
  },
  laser: {
    id: 'laser',
    name: 'Laser Ward',
    immunityLabel: 'Laser immune',
    color: '#5fe3ff',
    colorHex: 0x5fe3ff,
    description: 'Ignores Pulse Laser, Ray Gun and Tesla Coil laser/arc damage.',
  },
  plasma: {
    id: 'plasma',
    name: 'Plasma Ward',
    immunityLabel: 'Plasma immune',
    color: '#c77dff',
    colorHex: 0xc77dff,
    description: 'Ignores Plasma Mortar and Rocket Battery plasma explosions.',
  },
  flame: {
    id: 'flame',
    name: 'Flame Ward',
    immunityLabel: 'Flame immune',
    color: '#ff7a2f',
    colorHex: 0xff7a2f,
    description: 'Ignores Flamethrower and Lava Coater fire, lava coating and burning damage.',
  },
  cryo: {
    id: 'cryo',
    name: 'Cryo Ward',
    immunityLabel: 'Cryo immune',
    color: '#8fe9ff',
    colorHex: 0x8fe9ff,
    description: 'Ignores Cryo Emitter beams and cryogenic slowing/freezing.',
  },
  saw: {
    id: 'saw',
    name: 'Blade Ward',
    immunityLabel: 'Saw/Blade immune',
    color: '#e8f1f5',
    colorHex: 0xe8f1f5,
    description: 'Ignores Saw Blade Launcher discs and Rotating Blade Tower cuts.',
  },
  wind: {
    id: 'wind',
    name: 'Wind Ward',
    immunityLabel: 'Wind immune',
    color: '#9ff5e3',
    colorHex: 0x9ff5e3,
    description: 'Ignores Tornado Tower damage and knockback, and Push Tower displacement.',
  },
  radiation: {
    id: 'radiation',
    name: 'Radiation Ward',
    immunityLabel: 'Radiation immune',
    color: '#b9ff5c',
    colorHex: 0xb9ff5c,
    description: 'Ignores Radiation Tower fields.',
  },
  shock: {
    id: 'shock',
    name: 'Shock Ward',
    immunityLabel: 'Shock immune',
    color: '#d6f4ff',
    colorHex: 0xd6f4ff,
    description: 'Ignores Electrical Gate shock damage.',
  },
  void: {
    id: 'void',
    name: 'Void Ward',
    immunityLabel: 'Void immune',
    color: '#b388ff',
    colorHex: 0xb388ff,
    description: 'Ignores Black Hole Tower damage and grabs.',
  },
};

export const MUTATION_ORDER: readonly MutationId[] = [
  'kinetic',
  'laser',
  'plasma',
  'flame',
  'cryo',
  'saw',
  'wind',
  'radiation',
  'shock',
  'void',
];

const DAMAGE_KIND_MUTATION: Partial<Record<DamageKind | string, MutationId>> = {
  kinetic: 'kinetic',
  laser: 'laser',
  plasma: 'plasma',
  flame: 'flame',
  cryo: 'cryo',
  saw: 'saw',
  blade: 'saw',
  wind: 'wind',
  radiation: 'radiation',
  shock: 'shock',
  void: 'void',
};

/** Maps an incoming damage kind to the mutation that grants immunity to it (null = untyped/hazard damage). */
export function mutationForDamageKind(kind: DamageKind | string | undefined): MutationId | null {
  if (!kind) return null;
  return DAMAGE_KIND_MUTATION[kind] ?? null;
}

/** Every turret weapon family has a matching glow immunity. */
export function mutationForWeaponFamily(family: WeaponFamily | string | undefined): MutationId {
  switch (String(family)) {
    case 'laser':
      return 'laser';
    case 'plasma':
      return 'plasma';
    case 'flame':
      return 'flame';
    case 'cryo':
      return 'cryo';
    case 'saw':
      return 'saw';
    case 'wind':
      return 'wind';
    default:
      return 'kinetic';
  }
}

/** Static defensive tower counterpart glows. */
export function mutationForDefenseType(type: DefenseType | string): MutationId {
  switch (type) {
    case 'radiation':
      return 'radiation';
    case 'blades':
      return 'saw';
    case 'push':
      return 'wind';
    case 'gate':
      return 'shock';
    case 'blackhole':
      return 'void';
    default:
      return 'kinetic';
  }
}

export interface MutationRng {
  next(): number;
}

/**
 * Rolls an enemy's mutation set when it spawns.
 * Single mutations are uncommon; double glows are very rare and triple glows rarer still.
 * Bosses have a higher chance to carry a single (or rarely multiple) ward.
 */
/** Hard cap: even late-game enemies only chain up to 5 glows, so a counter always exists. */
export const MAX_MUTATIONS = 5;

/**
 * Rolls an enemy's mutation set when it spawns.
 * - Waves 1–9: rare single mutation, very rare double/triple glow.
 * - Every 10 waves adds one guaranteed baseline glow (wave 10 → 1, wave 20 → 2 … capped at 5),
 *   with a small chance of one extra chained glow, never exceeding 5 total.
 * Bosses are always at least baseline + one extra (capped at 5).
 */
export function rollEnemyMutations(rng: MutationRng, wave: number, boss = false): MutationId[] {
  const w = Math.max(1, Math.floor(Number.isFinite(wave) ? wave : 1));
  const baseline = Math.min(MAX_MUTATIONS, Math.floor(w / 10));
  if (w < 2 && !boss) return [];
  let count = baseline;
  if (boss) {
    count = Math.max(count, baseline + 1);
  } else if (baseline === 0) {
    const chance = Math.min(0.24, 0.035 + w * 0.0055);
    if (rng.next() >= chance) return [];
    const countRoll = rng.next();
    count = countRoll < 0.006 ? 3 : countRoll < 0.036 ? 2 : 1;
  } else {
    // Baseline glows are guaranteed; a rare roll can chain one extra (still capped at 5).
    if (rng.next() < 0.08) count += 1;
  }
  count = Math.max(0, Math.min(MAX_MUTATIONS, count));
  const pool = [...MUTATION_ORDER];
  const out: MutationId[] = [];
  while (out.length < count && pool.length > 0) {
    const idx = Math.min(pool.length - 1, Math.floor(rng.next() * pool.length));
    out.push(pool.splice(idx, 1)[0]);
  }
  return out;
}

/**
 * Adaptive enemy trait: a subset of enemies (and every boss) reads the battlefield
 * and deploys countermeasures — voltage grounding against Electrical Gates.
 * Every ground vehicle also jets out of Black Hole fields with escape rockets;
 * intelligence scales escape strength and rocket reload speed.
 */
export function rollEnemyAdaptive(rng: MutationRng, wave: number, boss = false): boolean {
  if (boss) return true;
  // Wave-scaled enemy intelligence controls how often non-boss units adapt.
  const chance = enemyIntelligence(wave).adaptiveChance;
  if (chance <= 0) return false;
  return rng.next() < chance;
}

/** Human-readable summary for panels and guides. */
export function mutationSummary(mutations: readonly MutationId[] | undefined): string {
  if (!mutations || mutations.length === 0) return '';
  return mutations.map((id) => MUTATION_DEFS[id]?.name ?? id).join(' + ');
}
