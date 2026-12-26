// Curated preset world seeds. Each preset bundles a fixed 32-bit seed with
// world-generation feature rates (resource deposits, hazards, obstacles and
// starter deposits) and optional rule features such as aircraft operations.
// Choosing a preset applies the seed and enables those features immediately.

import type { WorldGenConfig } from './types';
import { DEFAULT_WORLD_GEN, sanitizeWorldGen, worldGenEqual, worldGenFeatureLabels } from './worldGen';

export interface WorldSeedPreset {
  id: string;
  name: string;
  seed: number;
  tagline: string;
  description: string;
  /** Short feature tags used by the preset picker. */
  tags: string[];
  worldGen: WorldGenConfig;
  /** When set, selecting this preset also enables/disables aircraft operations. */
  aircraftEnabled?: boolean;
}

export const WORLD_SEED_PRESETS: readonly WorldSeedPreset[] = [
  {
    id: 'standard-frontier',
    name: 'Standard Frontier',
    seed: 424242,
    tagline: 'Balanced mixed-biome frontier.',
    description: 'The classic FRONTIER world: default deposit, obstacle and hazard rates with four starter deposits near the base.',
    tags: ['Balanced', 'Default'],
    worldGen: { ...DEFAULT_WORLD_GEN },
  },
  {
    id: 'mineral-rush',
    name: 'Mineral Rush',
    seed: 104729,
    tagline: 'Rich deposits and wide-open building lanes.',
    description: 'Triple random resource deposits and four starter deposits, with sparse natural formations so miners can be placed and defended easily.',
    tags: ['Mineral-rich', 'Open terrain'],
    worldGen: { depositRate: 3, obstacleRate: 0.4, hazardRate: 0.8, starterDeposits: 4 },
  },
  {
    id: 'volcanic-forge',
    name: 'Volcanic Forge',
    seed: 271828,
    tagline: 'Lava-heavy volcanic terrain with strong deposits.',
    description: 'Hazard pools are more than twice as common — volcanic lava feeds Lava Coater towers and kills careless vehicles — while resource deposits are above average.',
    tags: ['Volcanic hazards', 'Rich deposits'],
    worldGen: { depositRate: 1.5, obstacleRate: 1.2, hazardRate: 2.2, starterDeposits: 3 },
  },
  {
    id: 'swamp-trove',
    name: 'Swamp Trove',
    seed: 314159,
    tagline: 'Deep pools, dense thickets and abundant deposits.',
    description: 'Swamp deep pools and natural formations are dense, while resource deposits flourish. Good for terrain-control builds that use water sources.',
    tags: ['Swamp pools', 'Dense cover'],
    worldGen: { depositRate: 2.2, obstacleRate: 1.4, hazardRate: 2, starterDeposits: 4 },
  },
  {
    id: 'skyfall-basin',
    name: 'Skyfall Basin',
    seed: 8675309,
    tagline: 'Aircraft operations enabled over open terrain.',
    description: 'Turns on the optional aircraft system (Airbase, interceptors and enemy bombers) with moderate deposits and few natural formations.',
    tags: ['Aircraft enabled', 'Open terrain'],
    worldGen: { depositRate: 1.2, obstacleRate: 0.7, hazardRate: 1.2, starterDeposits: 3 },
    aircraftEnabled: true,
  },
  {
    id: 'fortress-basin',
    name: 'Fortress Basin',
    seed: 777777,
    tagline: 'Dense natural formations with aircraft enabled.',
    description: 'Doubles natural obstacle formations for a maze-like battlefield and enables aircraft operations, with three starter deposits to get mining started.',
    tags: ['Dense formations', 'Aircraft enabled'],
    worldGen: { depositRate: 1, obstacleRate: 2, hazardRate: 1, starterDeposits: 3 },
    aircraftEnabled: true,
  },
  {
    id: 'barren-frontier',
    name: 'Barren Frontier',
    seed: 161803,
    tagline: 'Sparse cover and scarce deposits.',
    description: 'A lean expedition scenario: fewer random deposits, only two starter deposits, sparse formations and calmer hazard pools.',
    tags: ['Scarce resources', 'Sparse cover'],
    worldGen: { depositRate: 0.5, obstacleRate: 0.4, hazardRate: 0.5, starterDeposits: 2 },
  },
  {
    id: 'scorched-earth',
    name: 'Scorched Earth',
    seed: 902107,
    tagline: 'Maximum deposit rate with heavy hazards.',
    description: 'Every chunk is thick with resource deposits and hazard pools, and obstacles are plentiful. High risk, high mining income.',
    tags: ['Max deposits', 'Hazard-heavy'],
    worldGen: { depositRate: 3, obstacleRate: 1.5, hazardRate: 2.4, starterDeposits: 4 },
  },
];

export function worldSeedPreset(id: string): WorldSeedPreset | undefined {
  return WORLD_SEED_PRESETS.find((p) => p.id === id);
}

/** Returns the preset matching the current seed, rates and optional aircraft feature. */
export function matchWorldSeedPreset(
  seed: number,
  worldGen: Partial<WorldGenConfig> | null | undefined,
  aircraftEnabled?: boolean,
): WorldSeedPreset | undefined {
  const cleanSeed = (Number.isFinite(seed) ? seed : 0) >>> 0;
  const cleanWorld = sanitizeWorldGen(worldGen);
  return WORLD_SEED_PRESETS.find((preset) => {
    if ((preset.seed >>> 0) !== cleanSeed) return false;
    if (!worldGenEqual(preset.worldGen, cleanWorld)) return false;
    if (preset.aircraftEnabled !== undefined && aircraftEnabled !== undefined && preset.aircraftEnabled !== aircraftEnabled) return false;
    return true;
  });
}

/** Truthful list of enabled features for display on preset cards and summaries. */
export function worldSeedPresetFeatures(preset: Pick<WorldSeedPreset, 'worldGen' | 'aircraftEnabled'>): string[] {
  const labels = worldGenFeatureLabels(preset.worldGen);
  if (preset.aircraftEnabled === true) labels.unshift('Aircraft operations enabled');
  else if (preset.aircraftEnabled === false) labels.unshift('Aircraft operations disabled');
  return labels;
}

/** Short human-readable summary of custom/arbitrary world settings. */
export function worldGenSummary(worldGen: Partial<WorldGenConfig> | null | undefined): string {
  const clean = sanitizeWorldGen(worldGen);
  return `Deposits ×${clean.depositRate.toFixed(1)} · Formations ×${clean.obstacleRate.toFixed(1)} · Hazards ×${clean.hazardRate.toFixed(1)} · ${clean.starterDeposits} starter`;
}
