// Declarative research modifiers. Gameplay systems query effective modifiers
// here instead of mutating arbitrary objects; effects stack additively by
// domain + type (or multiplicatively when unit is "multiplier").

import { coreRegistry } from '../Content/coreContent';
import { canonicalId } from '../Content/ContentIdentifier';
import type { ResearchEffectDef, ResearchStageDef } from '../Content/domainTypes';
import { getPlayerProfile, getProgressionRevision, subscribeProgression } from './profileService';

export interface ResearchModifierQuery {
  domain: string;
  targetId?: string;
}

export interface ResolvedResearchModifier extends ResearchEffectDef {
  stageId: string;
}

let registryRevision = 0;
let cacheKey = '';
let cachedUnlockedKey = '';
let cachedModifiers: ResolvedResearchModifier[] = [];

coreRegistry.subscribe(() => {
  registryRevision++;
  cacheKey = '';
});

function unlockedStages(): ResearchStageDef[] {
  const unlocked = new Set(getPlayerProfile().unlockedResearch);
  if (unlocked.size === 0) return [];
  const stages: ResearchStageDef[] = [];
  for (const stage of coreRegistry.research.stages()) {
    if (unlocked.has(stage.id)) stages.push(stage);
  }
  // Deterministic order so stacking is independent of registration order.
  stages.sort((a, b) => a.id.localeCompare(b.id));
  return stages;
}

function activeModifiers(): ResolvedResearchModifier[] {
  const unlockedKey = getPlayerProfile().unlockedResearch.join('|');
  const key = `${registryRevision}|${getProgressionRevision()}|${unlockedKey}`;
  if (key === cacheKey) return cachedModifiers;
  cacheKey = key;
  cachedUnlockedKey = unlockedKey;
  const out: ResolvedResearchModifier[] = [];
  for (const stage of unlockedStages()) {
    for (const effect of stage.effects ?? []) {
      out.push({ ...effect, stageId: stage.id });
    }
  }
  cachedModifiers = out;
  return out;
}

// Profile notice updates bump the progression revision; invalidate our key then.
subscribeProgression(() => {
  const unlockedKey = getPlayerProfile().unlockedResearch.join('|');
  if (unlockedKey !== cachedUnlockedKey) cacheKey = '';
});

function targetMatches(effect: ResearchEffectDef, query: ResearchModifierQuery): boolean {
  if (!effect.target) return true;
  if (!query.targetId) return false;
  return effect.target === query.targetId || effect.target === canonicalId(query.targetId) || canonicalId(effect.target) === canonicalId(query.targetId);
}

/** Returns all unlocked research effects applicable to a domain / entity. */
export function getResearchModifiers(query: ResearchModifierQuery): ResolvedResearchModifier[] {
  return activeModifiers().filter((effect) => effect.domain === query.domain && targetMatches(effect, query));
}

/** Sums additive modifiers; multipliers remain separate via `resolveResearchValue`. */
export function sumResearchModifiers(modifiers: readonly ResolvedResearchModifier[], type: string, unit: ResearchEffectDef['unit'] = 'percent'): number {
  let total = 0;
  for (const m of modifiers) {
    if (m.type === type && (m.unit ?? 'percent') === unit) total += m.value;
  }
  return total;
}

/** Resolves a combined additive percentage + multiplier set into a final scalar. */
export function resolveResearchMultiplier(modifiers: readonly ResolvedResearchModifier[], type: string): number {
  const pct = sumResearchModifiers(modifiers, type, 'percent') / 100;
  let mult = 1 + pct;
  for (const m of modifiers) {
    if (m.type === type && m.unit === 'multiplier') mult *= m.value;
  }
  return mult;
}

export interface TowerResearchModifiers {
  damageMult: number;
  rangeMult: number;
  fireRateMult: number;
  armorPenFlat: number;
}

export interface CostResearchModifiers {
  costMult: number;
  hpMult: number;
}

export function getTowerResearchModifiers(weaponId: string, frameId?: string): TowerResearchModifiers {
  const mods = getResearchModifiers({ domain: 'towers', targetId: canonicalId(weaponId) });
  const frameMods = frameId ? getResearchModifiers({ domain: 'towers', targetId: canonicalId(frameId) }) : [];
  const all = mods.concat(frameMods);
  const damage = resolveResearchMultiplier(all, 'damage');
  const range = resolveResearchMultiplier(all, 'range');
  const rate = resolveResearchMultiplier(all, 'fireRate');
  const armorPenFlat = sumResearchModifiers(all, 'armorPen', 'flat');
  return { damageMult: damage, rangeMult: range, fireRateMult: rate, armorPenFlat };
}

export function getCostResearchModifiers(domain: 'towers' | 'walls' | 'traps', targetId?: string): CostResearchModifiers {
  const mods = getResearchModifiers({ domain, targetId });
  // Negative construction-cost modifiers reduce cost: -10% => ×0.90.
  const costPct = sumResearchModifiers(mods, 'cost', 'percent') / 100;
  let costMult = 1 + costPct;
  for (const m of mods) if (m.type === 'cost' && m.unit === 'multiplier') costMult *= m.value;
  return {
    costMult: Math.max(0.25, costMult),
    hpMult: Math.max(0.25, resolveResearchMultiplier(mods, 'hp')),
  };
}

export function getTowerCostResearchMultiplier(weaponId?: string): number {
  const mods = getResearchModifiers({ domain: 'towers', targetId: weaponId ? canonicalId(weaponId) : undefined });
  const pct = sumResearchModifiers(mods, 'cost', 'percent') / 100;
  let mult = 1 + pct;
  for (const m of mods) if (m.type === 'cost' && m.unit === 'multiplier') mult *= m.value;
  return Math.max(0.25, mult);
}

/** Effective modifier query for any registered stage set (used by tests/tools). */
export function resolveModifiersForStages(
  stages: readonly ResearchStageDef[],
  unlocked: readonly string[],
  query: ResearchModifierQuery,
): ResolvedResearchModifier[] {
  const set = new Set(unlocked);
  const out: ResolvedResearchModifier[] = [];
  for (const stage of [...stages].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!set.has(stage.id)) continue;
    for (const effect of stage.effects ?? []) {
      if (effect.domain === query.domain && targetMatches(effect, query)) out.push({ ...effect, stageId: stage.id });
    }
  }
  return out;
}
