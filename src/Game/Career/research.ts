// Career research effects: converts unlocked research stages and built floors
// into deterministic colony bonuses. All values are derived, never stored.

import type { CareerBonuses, CareerState } from './types';
import { FLOOR_DEFS, FLOOR_ORDER, CAREER_WEAPON_CATALOG } from './config';
import { coreRegistry } from '../Content/coreContent';
import { localId } from '../Content/ContentIdentifier';
import type { ResearchEffectDef, ResearchStageDef } from '../Content/domainTypes';

const PERCENT_BONUS_KEYS = [
  'extractionSpeed',
  'extractionYield',
  'carryCapacity',
  'travelSpeed',
  'productionSpeed',
  'powerGeneration',
  'powerStorage',
  'storageCapacity',
  'waterEfficiency',
  'salvageYield',
  'sellBonus',
  'constructionSpeed',
  'floorEfficiency',
  'researchSpeed',
] as const;

const REDUCTION_BONUS_KEYS = ['materialEfficiency', 'powerEfficiency', 'importDiscount', 'operatingCost'] as const;

export function defaultCareerBonuses(): CareerBonuses {
  const out: CareerBonuses = {
    extractionSpeed: 1,
    extractionYield: 1,
    carryCapacity: 1,
    travelSpeed: 1,
    automation: 0,
    productionSpeed: 1,
    materialEfficiency: 0,
    powerGeneration: 1,
    powerStorage: 1,
    powerEfficiency: 1,
    storageCapacity: 1,
    waterEfficiency: 1,
    salvageYield: 1,
    sellBonus: 1,
    importDiscount: 1,
    operatingCost: 1,
    constructionSpeed: 1,
    floorEfficiency: 1,
    researchSpeed: 1,
    unlockedWeapons: CAREER_WEAPON_CATALOG.filter((w) => w.defaultUnlocked).map((w) => w.id),
    enabledFloors: FLOOR_ORDER.filter((id) => !FLOOR_DEFS[id].requiresResearch),
  };
  return out;
}

/** Computes effective colony bonuses from unlocked research stages and operational floors. */
export function computeCareerBonuses(state: CareerState, unlockedResearch: readonly string[]): CareerBonuses {
  const unlocked = new Set(unlockedResearch);
  const bonuses = defaultCareerBonuses();
  const pct: Record<string, number> = {};
  const flat: Record<string, number> = {};
  const unlockedWeapons = new Set(bonuses.unlockedWeapons);
  const enabledFloors = new Set(bonuses.enabledFloors);

  const visitEffects = (effects: readonly ResearchEffectDef[] | undefined): void => {
    for (const effect of effects ?? []) {
      if (effect.type === 'weaponUnlock') {
        if (effect.target) unlockedWeapons.add(localId(effect.target));
        continue;
      }
      if ((PERCENT_BONUS_KEYS as readonly string[]).includes(effect.type) || (REDUCTION_BONUS_KEYS as readonly string[]).includes(effect.type)) {
        if (effect.unit === 'multiplier') pct[effect.type] = (pct[effect.type] ?? 0) + (effect.value - 1);
        else pct[effect.type] = (pct[effect.type] ?? 0) + effect.value;
      } else if (effect.type === 'automation') {
        flat[effect.type] = (flat[effect.type] ?? 0) + effect.value;
      }
    }
  };

  for (const rec of coreRegistry.research.allRecords()) {
    if (rec.kind !== 'stage') continue;
    if (!unlocked.has(rec.id)) continue;
    const def = rec.def as unknown as ResearchStageDef;
    visitEffects(def.effects);
    if (rec.origin === 'core') {
      enabledFloors.clear();
      for (const id of FLOOR_ORDER) {
        const req = FLOOR_DEFS[id].requiresResearch;
        if (!req || unlocked.has(req)) enabledFloors.add(id);
      }
    }
  }

  for (const col of state.columns) {
    for (const floor of col.floors) {
      if (floor.status !== 'operational' || !floor.enabled) continue;
      const def = FLOOR_DEFS[floor.type];
      if (!def) continue;
      const level = Math.max(1, floor.level);
      const eff = Math.max(0, floor.efficiency);
      for (const [key, value] of Object.entries(def.bonuses ?? {})) {
        if (typeof value === 'number') pct[key] = (pct[key] ?? 0) + value * level * eff;
      }
    }
  }

  for (const key of PERCENT_BONUS_KEYS) bonuses[key] = 1 + Math.max(-0.9, (pct[key] ?? 0) / 100);
  bonuses.automation = Math.max(0, flat.automation ?? 0);
  bonuses.materialEfficiency = Math.min(0.75, Math.max(0, (pct.materialEfficiency ?? 0) / 100));
  bonuses.powerEfficiency = Math.max(0.35, 1 - Math.max(0, (pct.powerEfficiency ?? 0) / 100));
  bonuses.importDiscount = Math.max(0.25, 1 - Math.max(0, (pct.importDiscount ?? 0) / 100));
  bonuses.operatingCost = Math.max(0.25, 1 - Math.max(0, (pct.operatingCost ?? 0) / 100));
  bonuses.unlockedWeapons = Array.from(unlockedWeapons);
  bonuses.enabledFloors = FLOOR_ORDER.filter((id) => enabledFloors.has(id));
  return bonuses;
}
