// Research manager: builds the validated stage graph, tracks per-profile
// availability and exposes unlock operations plus the cached radial layout.

import { coreRegistry } from '../Content/coreContent';
import type { ResearchStageDef } from '../Content/domainTypes';
import {
  getPlayerProfile,
  getProgressionRevision,
  grantResearchWithProfile,
  subscribeProgression,
  unlockResearchWithProfile,
} from './profileService';
import { generateResearchLayout, normalizeResearchCategory, type ResearchLayout } from './researchLayout';
import { getResearchModifiers, type ResearchModifierQuery, type ResolvedResearchModifier } from './researchEffects';
import {
  getFeatureStageMap,
  getResearchCreditCost,
  getUnlockedFeatures,
  stageUnlockLabels,
} from './researchUnlocks';
import type { UnlockResult } from './types';

export type ResearchState = 'unlocked' | 'available' | 'locked' | 'unavailable';

export interface ResearchStageState {
  id: string;
  state: ResearchState;
  reason?: string;
  missingPrerequisites: string[];
}

export interface ResearchGraph {
  validStages: ResearchStageDef[];
  stageById: Map<string, ResearchStageDef>;
  cycleIds: Set<string>;
  unavailable: Map<string, string>;
}

const listeners = new Set<() => void>();
let registryRevision = 0;
let layoutCacheKey = '';
let layoutCache: ResearchLayout | null = null;
let graphCache: ResearchGraph | null = null;
const reportedDiagnostics = new Set<string>();

function analyzeStages(stages: readonly ResearchStageDef[]): ResearchGraph {
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const cycleIds = new Set<string>();
  const unavailable = new Map<string, string>();

  // Kahn topological sort over existing prerequisite edges detects cycles.
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const s of stages) {
    const prereqs = (s.prerequisites ?? []).filter((p) => stageById.has(p));
    indegree.set(s.id, prereqs.length);
    for (const p of prereqs) {
      const list = children.get(p) ?? [];
      list.push(s.id);
      children.set(p, list);
    }
  }
  const queue = stages.filter((s) => (indegree.get(s.id) ?? 0) === 0).map((s) => s.id).sort();
  const removed = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift()!;
    removed.add(id);
    for (const child of (children.get(id) ?? []).sort()) {
      const next = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, next);
      if (next === 0) queue.push(child);
    }
  }
  for (const s of stages) {
    if (!removed.has(s.id)) {
      cycleIds.add(s.id);
      unavailable.set(s.id, 'Circular research prerequisites detected; this stage was rejected');
    }
  }
  // Missing prerequisites mark a stage unavailable; dependants cascade.
  for (const s of stages) {
    const missing = (s.prerequisites ?? []).filter((p) => !stageById.has(p));
    if (missing.length > 0) unavailable.set(s.id, `Missing prerequisite${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
  }
  for (let pass = 0; pass < stages.length; pass++) {
    let changed = false;
    for (const s of stages) {
      if (unavailable.has(s.id)) continue;
      const blocking = (s.prerequisites ?? []).find((p) => unavailable.has(p) || cycleIds.has(p));
      if (blocking) {
        unavailable.set(s.id, `Prerequisite unavailable: ${blocking}`);
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Report each rejected/blocked stage once to the shared diagnostics log.
  for (const [id, reason] of unavailable) {
    const key = `${id}:${reason}`;
    if (reportedDiagnostics.has(key)) continue;
    reportedDiagnostics.add(key);
    const rec = coreRegistry.resolveIn('research', id);
    coreRegistry.diagnostics.error(
      cycleIds.has(id) ? 'research_cycle' : 'research_dependency',
      `${id}: ${reason}`,
      { domain: 'research', entityId: id, origin: rec?.origin, modId: rec?.modId, file: rec?.file },
    );
  }
  const validStages = stages.filter((s) => !cycleIds.has(s.id)).sort((a, b) => a.id.localeCompare(b.id));
  return { validStages, stageById, cycleIds, unavailable };
}

function ensureGraph(): ResearchGraph {
  if (graphCache) return graphCache;
  graphCache = analyzeStages(coreRegistry.research.stages());
  return graphCache;
}

function emit(): void {
  for (const fn of listeners) fn();
}

coreRegistry.subscribe((event) => {
  if (event.record.domain !== 'research') return;
  registryRevision++;
  graphCache = null;
  layoutCache = null;
  layoutCacheKey = '';
  emit();
});
subscribeProgression(() => emit());

export type ResearchServiceEvent = { type: 'registry' | 'progression' };

export const ResearchService = {
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  getDiagnostics() {
    return coreRegistry.diagnostics;
  },

  getRevision(): string {
    return `${registryRevision}:${getProgressionRevision()}`;
  },

  getAllStages(): ResearchStageDef[] {
    return ensureGraph().validStages.slice();
  },

  getStage(id: string): ResearchStageDef | undefined {
    return ensureGraph().stageById.get(id);
  },

  /** All stage definitions including rejected cycle stages (for inspection lists). */
  getStageDefinitions(): ResearchStageDef[] {
    return coreRegistry.research.stages().slice().sort((a, b) => a.id.localeCompare(b.id));
  },

  getCategories(): string[] {
    const cats = new Set<string>();
    for (const s of ensureGraph().validStages) cats.add(normalizeResearchCategory(s.category));
    return Array.from(cats).sort();
  },

  getStageState(id: string, unlockedOverride?: readonly string[]): ResearchStageState {
    const graph = ensureGraph();
    const stage = graph.stageById.get(id);
    const profile = getPlayerProfile();
    const unlocked = new Set(unlockedOverride ?? profile.unlockedResearch);
    if (!stage) return { id, state: 'unavailable', reason: 'Research stage does not exist', missingPrerequisites: [] };
    const unavailable = graph.unavailable.get(id);
    if (unavailable) return { id, state: 'unavailable', reason: unavailable, missingPrerequisites: [] };
    if (unlocked.has(id)) return { id, state: 'unlocked', missingPrerequisites: [] };
    const prereqs = stage.prerequisites ?? [];
    const missingPrerequisites = prereqs.filter((p) => !unlocked.has(p));
    if (missingPrerequisites.length === 0) return { id, state: 'available', missingPrerequisites: [] };
    const blockingUnavailable = missingPrerequisites.find((p) => graph.unavailable.has(p) || graph.cycleIds.has(p));
    if (blockingUnavailable) {
      return {
        id,
        state: 'unavailable',
        reason: `Prerequisite unavailable: ${blockingUnavailable}`,
        missingPrerequisites,
      };
    }
    return { id, state: 'locked', missingPrerequisites };
  },

  getStageStates(unlockedOverride?: readonly string[]): Record<string, ResearchStageState> {
    const out: Record<string, ResearchStageState> = {};
    for (const s of ensureGraph().validStages) out[s.id] = this.getStageState(s.id, unlockedOverride);
    return out;
  },

  getUnavailableStageIds(): string[] {
    const graph = ensureGraph();
    return Array.from(new Set([...graph.unavailable.keys(), ...graph.cycleIds]));
  },

  getModifiers(query: ResearchModifierQuery): ResolvedResearchModifier[] {
    return getResearchModifiers(query);
  },

  canUnlock(id: string): { ok: boolean; reason?: string } {
    const stage = ensureGraph().stageById.get(id);
    const profile = getPlayerProfile();
    if (!stage) return { ok: false, reason: 'Unknown research stage' };
    const state = this.getStageState(id);
    if (state.state === 'unlocked') return { ok: false, reason: 'Already unlocked' };
    if (state.state === 'unavailable') return { ok: false, reason: state.reason ?? 'Stage unavailable' };
    if (state.state === 'locked') return { ok: false, reason: `Requires ${state.missingPrerequisites.join(', ')}` };
    if (profile.researchPoints < stage.cost) return { ok: false, reason: `Need ${stage.cost} research point${stage.cost === 1 ? '' : 's'}; ${profile.researchPoints} available` };
    return { ok: true };
  },

  unlock(id: string, source = 'research'): UnlockResult {
    const check = this.canUnlock(id);
    if (!check.ok) return { ok: false, reason: check.reason };
    const stage = ensureGraph().stageById.get(id)!;
    return unlockResearchWithProfile({ id: stage.id, cost: stage.cost, prerequisites: stage.prerequisites ?? [] }, source);
  },

  /** In-battle credit price for a research stage. */
  getCreditCost(idOrStage: string | Pick<ResearchStageDef, 'cost' | 'creditCost'>): number {
    const stage = typeof idOrStage === 'string' ? ensureGraph().stageById.get(idOrStage) : idOrStage;
    return stage ? getResearchCreditCost(stage) : 0;
  },

  /** Concrete placement features currently unlocked by the persistent profile. */
  getUnlockedFeatureSet(unlockedOverride?: readonly string[]): Set<string> {
    return getUnlockedFeatures(unlockedOverride ?? getPlayerProfile().unlockedResearch);
  },

  isFeatureUnlocked(feature: string, unlockedOverride?: readonly string[]): boolean {
    return this.getUnlockedFeatureSet(unlockedOverride).has(feature);
  },

  /** Research stage (if any) that grants a placement feature key. */
  getUnlockStageForFeature(feature: string): ResearchStageDef | undefined {
    return getFeatureStageMap().get(feature);
  },

  /** Human-readable labels of everything a stage unlocks (weapon, ammo, trap, structure…). */
  getUnlockLabels(stage: Pick<ResearchStageDef, 'unlocks'>): string[] {
    return stageUnlockLabels(stage);
  },

  /** Checks whether a stage can be bought with in-match credits right now. */
  canUnlockWithCredits(id: string, credits: number): { ok: boolean; reason?: string; cost?: number } {
    const stage = ensureGraph().stageById.get(id);
    if (!stage) return { ok: false, reason: 'Unknown research stage' };
    const state = this.getStageState(id);
    const cost = getResearchCreditCost(stage);
    if (state.state === 'unlocked') return { ok: false, reason: 'Already unlocked', cost };
    if (state.state === 'unavailable') return { ok: false, reason: state.reason ?? 'Stage unavailable', cost };
    if (state.state === 'locked') return { ok: false, reason: `Requires ${state.missingPrerequisites.join(', ')}`, cost };
    if (credits < cost) return { ok: false, reason: `Insufficient credits — need £${cost}`, cost };
    return { ok: true, cost };
  },

  /**
   * Persists a stage unlocked during battle. The simulation is responsible for
   * validating and deducting the credit cost before this is called; this records
   * the stage in the profile (and awards research XP) so it persists across sessions.
   */
  grantUnlocked(id: string, source = 'battle'): UnlockResult {
    const stage = ensureGraph().stageById.get(id);
    if (!stage) return { ok: false, reason: 'Unknown research stage' };
    return grantResearchWithProfile({ id: stage.id, cost: stage.cost, prerequisites: stage.prerequisites ?? [] }, source);
  },

  getLayout(): ResearchLayout {
    const stages = ensureGraph().validStages;
    // Layout only depends on definitions, not unlock progress, so cache by content revision.
    const contentKey = `${registryRevision}:${stages.map((s) => s.id).join(',')}`;
    if (layoutCache && layoutCacheKey === contentKey) return layoutCache;
    layoutCache = generateResearchLayout(
      stages.map((s) => {
        const rec = coreRegistry.resolveIn('research', s.id);
        return {
          id: s.id,
          category: s.category,
          origin: rec?.origin ?? 'core',
          modId: rec?.modId,
          sourceId: rec?.sourceId,
          prerequisites: s.prerequisites,
          positionHint: s.positionHint,
        };
      }),
    );
    layoutCacheKey = contentKey;
    return layoutCache;
  },
};

export const researchManager = ResearchService;

/** Pure graph analysis helper exposed for deterministic tests/tools. */
export const analyzeResearchStages = analyzeStages;
