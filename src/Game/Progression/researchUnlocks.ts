// Research-gated placement features. Every placeable structure, tower weapon,
// ammunition type and trap maps to a feature key unlocked by a research stage.
// Terrain water/lava are natural and standard ammunition is the baseline round,
// so those stay unlocked by default.

import { coreRegistry } from '../Content/coreContent';
import type { ResearchStageDef } from '../Content/domainTypes';
import { AMMUNITION, DEFENSE_DEFS, TERRAIN_DEFS, type DefenseType, type EngineeredTerrain } from '../../sim/arsenal';
import { TRAP_DEFS, WEAPONS } from '../../sim/content';
import type { TrapKind } from '../../sim/types';

export const DEFAULT_UNLOCKED_FEATURES: readonly string[] = [
  // Natural terrain and the base-issue Autocannon + standard ammunition are always available.
  'terrain:water',
  'terrain:lava',
  'ammo:standard',
  'weapon:autocannon',
];

export function weaponFeature(weaponId: string): string {
  return `weapon:${String(weaponId).replace(/^core:/, '')}`;
}

export function ammoFeature(ammoId: string): string {
  return `ammo:${String(ammoId).replace(/^core:/, '')}`;
}

export function trapFeature(trapId: TrapKind | string): string {
  return `trap:${String(trapId).replace(/^core:/, '')}`;
}

export function defenseFeature(defenseType: DefenseType | string): string {
  return `defense:${String(defenseType).replace(/^core:/, '')}`;
}

export function structureFeature(kind: 'wall' | 'airbase' | 'runway' | 'miner' | 'teleporter' | 'receiver'): string {
  return `structure:${kind}`;
}

export function terrainFeature(terrain: EngineeredTerrain | string): string {
  return `terrain:${String(terrain).replace(/^core:/, '')}`;
}

function unlockStages(): ResearchStageDef[] {
  return coreRegistry.research.stages().filter((s) => Array.isArray(s.unlocks) && s.unlocks.length > 0);
}

/** Feature key -> research stage that unlocks it. */
export function getFeatureStageMap(): Map<string, ResearchStageDef> {
  const map = new Map<string, ResearchStageDef>();
  for (const stage of unlockStages()) {
    for (const feature of stage.unlocks ?? []) {
      if (!map.has(feature)) map.set(feature, stage);
    }
  }
  return map;
}

export function getGatedFeatures(): Set<string> {
  return new Set(getFeatureStageMap().keys());
}

export function isFeatureGated(feature: string): boolean {
  return getFeatureStageMap().has(feature);
}

export function getFeatureStage(feature: string): ResearchStageDef | undefined {
  return getFeatureStageMap().get(feature);
}

/** Research stage definition by canonical id (e.g. `core:unlock-autocannon`). */
export function getResearchStageById(id: string): ResearchStageDef | undefined {
  return coreRegistry.research.stages().find((s) => s.id === id);
}

/**
 * Resolves the persistent unlocked-stage list into the concrete feature keys
 * usable in a match. Default natural terrain and standard ammo are always on.
 */
export function getUnlockedFeatures(unlockedStageIds: readonly string[] | undefined | null): Set<string> {
  const unlocked = new Set<string>(DEFAULT_UNLOCKED_FEATURES);
  const stageIds = new Set(unlockedStageIds ?? []);
  if (stageIds.size === 0) return unlocked;
  for (const stage of unlockStages()) {
    if (!stageIds.has(stage.id)) continue;
    for (const feature of stage.unlocks ?? []) unlocked.add(feature);
  }
  return unlocked;
}

/** In-battle credit price for a research stage (explicit creditCost, else RP cost × 200). */
export function getResearchCreditCost(stage: Pick<ResearchStageDef, 'cost' | 'creditCost'>): number {
  if (typeof stage.creditCost === 'number' && Number.isFinite(stage.creditCost)) return Math.max(0, Math.round(stage.creditCost));
  return Math.max(0, Math.round((Number.isFinite(stage.cost) ? stage.cost : 0) * 200));
}

/** Human-readable label for a feature key (used in research details and locked build items). */
export function featureLabel(feature: string): string {
  const [kind, ...rest] = feature.split(':');
  const id = rest.join(':');
  switch (kind) {
    case 'weapon': {
      const w = WEAPONS[id] ?? WEAPONS[`core:${id}`];
      return w ? `${w.name} turret` : `Weapon ${id}`;
    }
    case 'ammo': {
      const a = AMMUNITION[id] ?? AMMUNITION[`core:${id}`];
      return a ? `${a.name} ammunition` : `Ammunition ${id}`;
    }
    case 'trap': {
      const t = TRAP_DEFS[id as TrapKind] ?? TRAP_DEFS[`core:${id}` as TrapKind];
      return t ? `${t.name} trap` : `Trap ${id}`;
    }
    case 'defense': {
      const def = DEFENSE_DEFS[id as DefenseType];
      return def ? def.name : `Defence ${id}`;
    }
    case 'terrain': {
      const t = TERRAIN_DEFS[id as EngineeredTerrain];
      return t ? `${t.name} (natural)` : `Terrain ${id}`;
    }
    case 'structure': {
      switch (id) {
        case 'wall':
          return 'Walls';
        case 'airbase':
          return 'Airbase';
        case 'runway':
          return 'Runway';
        case 'miner':
          return 'Resource Miner';
        case 'teleporter':
          return 'Teleporter Gate';
        case 'receiver':
          return 'Teleport Receiver';
        default:
          return `Structure ${id}`;
      }
    }
    default:
      return feature;
  }
}

export function stageUnlockLabels(stage: Pick<ResearchStageDef, 'unlocks'>): string[] {
  return (stage.unlocks ?? []).map(featureLabel);
}

export interface FeatureLockStatus {
  feature: string;
  gated: boolean;
  unlocked: boolean;
  stageId: string | null;
  stageName: string | null;
  /** Persistent Research Point price to unlock this feature. */
  rpCost: number;
}

export function getFeatureLockStatus(feature: string, unlockedStageIds: readonly string[] | undefined | null): FeatureLockStatus {
  const stage = getFeatureStage(feature);
  const unlocked = getUnlockedFeatures(unlockedStageIds).has(feature);
  return {
    feature,
    gated: Boolean(stage),
    unlocked,
    stageId: stage?.id ?? null,
    stageName: stage?.name ?? null,
    rpCost: stage?.cost ?? 0,
  };
}
