// Data adapters feeding the shared ResearchTreeView for both permanent profile
// research and per-run Field Research.

import { researchManager } from '../../Game/Progression/ResearchService';
import {
  categoryLabel,
  generateResearchLayout,
  normalizeResearchCategory,
  type LayoutStageInput,
} from '../../Game/Progression/researchLayout';
import {
  FIELD_RESEARCH_NODES,
  fieldResearchNode,
} from '../../Game/Progression/fieldResearch';
import type { ResearchStageDef } from '../../Game/Content/domainTypes';
import type { ResearchLayout } from '../../Game/Progression/researchLayout';
import type { ResearchTreeEdgeView, ResearchTreeNodeView, ResearchNodeState } from './ResearchTreeView';

const DOMAIN_LABELS: Record<string, string> = {
  towers: 'Towers',
  walls: 'Walls',
  traps: 'Traps',
  weapons: 'Weapons',
  projectiles: 'Projectiles',
  resources: 'Resources',
  vehicles: 'Vehicles',
  terrain: 'Terrain',
  environment: 'Environment',
  abilities: 'Abilities',
  general: 'General',
};

const EFFECT_LABELS: Record<string, string> = {
  damage: 'Damage',
  range: 'Range',
  fireRate: 'Fire rate',
  cost: 'Construction cost',
  hp: 'Durability',
  armorPen: 'Armour penetration',
  splash: 'Blast radius',
  projectileSpeed: 'Projectile speed',
  burn: 'Burn effectiveness',
  slow: 'Slow effectiveness',
  movement: 'Terrain movement',
  yield: 'Resource yield',
  capacity: 'Capacity',
  ability: 'Ability power',
};

export function researchEffectText(effect: Pick<ResearchStageDef['effects'][number], 'type' | 'domain' | 'value' | 'unit' | 'target'>): string {
  const label = EFFECT_LABELS[effect.type] ?? effect.type;
  const domain = DOMAIN_LABELS[effect.domain] ?? effect.domain;
  const target = effect.target ? ` (${effect.target.split(':').pop()})` : '';
  if (effect.unit === 'flat') return `+${effect.value} ${label} · ${domain}${target}`;
  if (effect.unit === 'multiplier') return `×${effect.value} ${label} · ${domain}${target}`;
  const sign = effect.value >= 0 ? '+' : '−';
  return `${sign}${Math.abs(effect.value)}% ${label} · ${domain}${target}`;
}

export function researchStageEffectLines(stage: ResearchStageDef): string[] {
  const lines: string[] = [];
  const unlockLabels = researchManager.getUnlockLabels(stage);
  if (unlockLabels.length > 0) lines.push(`Unlocks: ${unlockLabels.join(', ')}`);
  for (const effect of stage.effects ?? []) lines.push(researchEffectText(effect));
  return lines;
}

export interface PermanentResearchData {
  stages: ResearchStageDef[];
  nodes: ResearchTreeNodeView[];
  edges: ResearchTreeEdgeView[];
  layout: ResearchLayout;
  stageById: Map<string, ResearchStageDef>;
}

let layoutStageCacheKey = '';
let layoutStageNodes: ResearchTreeNodeView[] = [];
let layoutStageEdges: ResearchTreeEdgeView[] = [];
let layoutStageLayout: ResearchLayout | null = null;

/** Builds permanent research tree nodes/edges from the committed/current research graph. */
export function buildPermanentResearchData(unlockedResearch: readonly string[]): PermanentResearchData {
  const stages = researchManager.getAllStages();
  const states = researchManager.getStageStates();
  const layout = researchManager.getLayout();
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const unlockedSet = new Set(unlockedResearch);
  const cacheKey = stages.map((s) => `${s.id}:${s.cost}:${(s.prerequisites ?? []).join(',')}`).join('|');
  if (cacheKey !== layoutStageCacheKey || !layoutStageLayout) {
    layoutStageCacheKey = cacheKey;
    layoutStageLayout = layout;
    const posById = new Map(layout.nodes.map((n) => [n.id, n]));
    // Each path from the hub (root node + everything that branches from it) gets its own
    // procedure-derived colour in the view. A node's path is its first prerequisite's path.
    const stageLookup = new Map(stages.map((s) => [s.id, s]));
    const rootCache = new Map<string, string>();
    const branchRootOf = (id: string, seen: Set<string> = new Set()): string => {
      const cached = rootCache.get(id);
      if (cached) return cached;
      if (seen.has(id)) return id;
      seen.add(id);
      const stage = stageLookup.get(id);
      const prereq = [...(stage?.prerequisites ?? [])].sort().find((p) => stageLookup.has(p));
      const root = prereq ? branchRootOf(prereq, seen) : id;
      rootCache.set(id, root);
      return root;
    };
    layoutStageNodes = [];
    for (const stage of stages) {
      const node = posById.get(stage.id);
      if (!node) continue;
      layoutStageNodes.push({
        id: stage.id,
        branchId: branchRootOf(stage.id),
        name: stage.name,
        category: categoryLabel(normalizeResearchCategory(stage.category)),
        icon: stage.icon,
        x: node.x,
        y: node.y,
        cost: stage.cost,
        costUnit: 'RP',
        state: 'locked',
        description: stage.description ?? '',
        effectLines: researchStageEffectLines(stage),
        prerequisites: [],
        kindLabel: (stage.unlocks?.length ?? 0) > 0 ? 'Permanent unlock' : 'Permanent upgrade',
      });
    }
    layoutStageEdges = layout.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      state: 'locked' as ResearchNodeState,
      crossGroup: edge.crossGroup,
    }));
  }
  const stageByNodeId = new Map(layoutStageNodes.map((n) => [n.id, n]));
  const nodes: ResearchTreeNodeView[] = layoutStageNodes.map((cached) => {
    const state = (states[cached.id]?.state ?? 'unavailable') as ResearchNodeState;
    const stage = stageById.get(cached.id)!;
    const prerequisites = (stage.prerequisites ?? []).map((id) => ({
      id,
      name: stageById.get(id)?.name ?? id,
      unlocked: unlockedSet.has(id),
    }));
    return { ...cached, state, prerequisites };
  });
  for (const n of nodes) stageByNodeId.set(n.id, n);
  const edges: ResearchTreeEdgeView[] = layoutStageEdges.map((edge) => ({
    ...edge,
    state: (nodes.find((n) => n.id === edge.to)?.state ?? 'locked') as ResearchNodeState,
  }));
  return { stages, nodes, edges, layout, stageById };
}

export function selectedPrerequisiteLabels(
  prerequisites: readonly string[],
  stageById: Map<string, ResearchStageDef>,
  unlocked: readonly string[],
): Array<{ id: string; name: string; unlocked: boolean }> {
  const set = new Set(unlocked);
  return prerequisites.map((id) => ({ id, name: stageById.get(id)?.name ?? id, unlocked: set.has(id) }));
}

/** Builds the per-run Field Research tree (temporary; resets every game). */
export function buildFieldResearchData(progress: { points: number; nodes: readonly string[] }): {
  nodes: ResearchTreeNodeView[];
  edges: ResearchTreeEdgeView[];
} {
  const unlocked = new Set(progress.nodes);
  const inputs: LayoutStageInput[] = FIELD_RESEARCH_NODES.map((node) => ({
    id: node.id,
    category: node.category,
    origin: 'core',
    prerequisites: node.prerequisites,
    positionHint: { preferredBranch: node.branch, priority: node.prerequisites.length === 0 ? 2 : 1 },
  }));
  const layout = generateResearchLayout(inputs);
  const pos = new Map(layout.nodes.map((n) => [n.id, n]));
  const states = new Map<string, ResearchNodeState>();
  for (const node of FIELD_RESEARCH_NODES) {
    const prereqsOk = node.prerequisites.every((p) => unlocked.has(p));
    states.set(node.id, unlocked.has(node.id) ? 'unlocked' : prereqsOk ? 'available' : 'locked');
  }
  const fieldById = new Map(FIELD_RESEARCH_NODES.map((n) => [n.id, n]));
  const fieldRootCache = new Map<string, string>();
  const fieldBranchRoot = (id: string, seen: Set<string> = new Set()): string => {
    const cached = fieldRootCache.get(id);
    if (cached) return cached;
    if (seen.has(id)) return id;
    seen.add(id);
    const node = fieldById.get(id);
    const prereq = (node?.prerequisites ?? []).find((p) => fieldById.has(p));
    const root = prereq ? fieldBranchRoot(prereq, seen) : id;
    fieldRootCache.set(id, root);
    return root;
  };
  const nodes: ResearchTreeNodeView[] = FIELD_RESEARCH_NODES.map((node) => {
    const p = pos.get(node.id);
    const fn = node.effects;
    const effectLines: string[] = [];
    if (fn.damagePct) effectLines.push(`Turret damage +${Math.round(fn.damagePct * 100)}%`);
    if (fn.fireRatePct) effectLines.push(`Turret fire rate +${Math.round(fn.fireRatePct * 100)}%`);
    if (fn.rangePct) effectLines.push(`Turret range +${Math.round(fn.rangePct * 100)}%`);
    if (fn.armorPenFlat) effectLines.push(`Armour penetration +${fn.armorPenFlat.toFixed(2)}`);
    if (fn.critChanceFlat) effectLines.push(`Critical chance +${Math.round(fn.critChanceFlat * 100)}%`);
    if (fn.repairCostPct) effectLines.push(`Repair cost ${fn.repairCostPct < 0 ? '−' : '+'}${Math.abs(Math.round(fn.repairCostPct * 100))}%`);
    if (fn.minerYieldPct) effectLines.push(`Miner yield +${Math.round(fn.minerYieldPct * 100)}%`);
    if (fn.waveBonusPct) effectLines.push(`Wave clear bonus +${Math.round(fn.waveBonusPct * 100)}%`);
    effectLines.push(`Temporary — ${node.cost} Field RP, resets next game`);
    return {
      id: node.id,
      branchId: fieldBranchRoot(node.id),
      name: node.name,
      category: node.category,
      icon: node.glyph,
      x: p?.x ?? 0,
      y: p?.y ?? 0,
      cost: node.cost,
      costUnit: 'Field RP',
      state: states.get(node.id) ?? 'locked',
      description: node.description,
      effectLines,
      prerequisites: node.prerequisites.map((id) => ({
        id,
        name: fieldResearchNode(id)?.name ?? id,
        unlocked: unlocked.has(id),
      })),
      kindLabel: 'Field Research',
    };
  });
  const edges: ResearchTreeEdgeView[] = layout.edges.map((edge) => ({
    from: edge.from,
    to: edge.to,
    state: states.get(edge.to) ?? 'locked',
    crossGroup: edge.crossGroup,
  }));
  return { nodes, edges };
}
