// Pure procedural radial layout for the research graph. The layout consumes
// stable stage definitions and never changes gameplay prerequisites.

import type { ContentOrigin } from '../Content/ContentOrigin';

export interface LayoutStageInput {
  id: string;
  category: string;
  origin: ContentOrigin;
  modId?: string;
  sourceId?: string;
  prerequisites?: readonly string[];
  positionHint?: { preferredDirection?: number; preferredBranch?: string; priority?: number };
}

export interface ResearchLayoutNode {
  id: string;
  x: number;
  y: number;
  depth: number;
  angle: number;
  radius: number;
  groupKey: string;
  origin: ContentOrigin;
  modId?: string;
}

export interface ResearchLayoutEdge {
  from: string;
  to: string;
  crossGroup: boolean;
  modId?: string;
  origin: ContentOrigin;
}

export interface ResearchLayout {
  hub: { x: number; y: number };
  nodes: ResearchLayoutNode[];
  edges: ResearchLayoutEdge[];
  groups: Array<{ key: string; label: string; origin: ContentOrigin; modId?: string; startAngle: number; endAngle: number }>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number; width: number; height: number };
}

export const HUB_ID = '__hub__';
export const RESEARCH_RING_GAP = 170;
const CORE_BASE_RADIUS = 250;
const MOD_BASE_RADIUS = 350;
const MIN_NODE_DISTANCE = 132;

const CORE_ANCHOR_DEG: Record<string, number> = {
  extraction: 270,
  logistics: 306,
  industry: 342,
  energy: 378,
  defence: 414,
  weapons: 450,
  base: 486,
  water: 522,
  salvage: 558,
  finance: 594,
};

export const CAREER_RESEARCH_CATEGORIES = [
  'Extraction',
  'Transportation & Logistics',
  'Industrial Manufacturing',
  'Energy',
  'Defence',
  'Weapons',
  'Base Development',
  'Water & Environmental Systems',
  'Salvage & Recycling',
  'Finance & Commerce',
] as const;

const NAMED_CATEGORIES = ['extraction', 'logistics', 'industry', 'energy', 'defence', 'weapons', 'base', 'water', 'salvage', 'finance'];

/** Maps legacy and career research category labels onto ten canonical specialisations. */
export function normalizeResearchCategory(category: string): string {
  const key = (category || 'base').trim().toLowerCase();
  if (key === 'extraction' || key === 'resources') return 'extraction';
  if (key === 'transportation & logistics' || key === 'transportation and logistics' || key === 'logistics' || key === 'vehicles') return 'logistics';
  if (key === 'industrial manufacturing' || key === 'industry') return 'industry';
  if (key === 'energy') return 'energy';
  if (key === 'defence' || key === 'defense' || key === 'towers' || key === 'walls' || key === 'defences' || key === 'defenses' || key === 'traps') return 'defence';
  if (key === 'weapons' || key === 'weapons & projectiles' || key === 'projectiles' || key === 'abilities') return 'weapons';
  if (key === 'base development' || key === 'base' || key === 'general' || key === 'terrain') return 'base';
  if (key === 'water & environmental systems' || key === 'environmental systems' || key === 'environment' || key === 'water') return 'water';
  if (key === 'salvage & recycling' || key === 'salvage') return 'salvage';
  if (key === 'finance & commerce' || key === 'finance') return 'finance';
  if (NAMED_CATEGORIES.includes(key)) return key;
  return 'base';
}

export function categoryLabel(category: string): string {
  const norm = normalizeResearchCategory(category);
  const found = CAREER_RESEARCH_CATEGORIES.find((c) => normalizeResearchCategory(c) === norm);
  return found ?? norm;
}

function groupKeyFor(stage: LayoutStageInput): string {
  if (stage.origin === 'core') return `core:${normalizeResearchCategory(stage.category)}`;
  return `mod:${stage.modId ?? stage.sourceId ?? stage.id.split(':').slice(0, -1).join(':') ?? 'mod'}`;
}

function groupLabel(key: string): string {
  if (key.startsWith('core:')) return categoryLabel(key.slice(5));
  return key.slice(4);
}

function circularLerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface GroupBucket {
  key: string;
  origin: ContentOrigin;
  modId?: string;
  anchor: number;
  weight: number;
  stages: LayoutStageInput[];
  byId: Map<string, LayoutStageInput>;
  children: Map<string, string[]>;
  roots: string[];
  parentInGroup: Map<string, string[]>;
}

function buildGroup(key: string, stages: LayoutStageInput[], anchor: number): GroupBucket {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const children = new Map<string, string[]>();
  const parentInGroup = new Map<string, string[]>();
  for (const s of stages) {
    const parents = (s.prerequisites ?? []).filter((p) => byId.has(p)).sort();
    parentInGroup.set(s.id, parents);
    for (const p of parents) {
      const list = children.get(p) ?? [];
      list.push(s.id);
      children.set(p, list);
    }
  }
  for (const list of children.values()) list.sort();
  const roots = stages
    .filter((s) => (parentInGroup.get(s.id) ?? []).length === 0)
    .sort((a, b) => {
      const pa = a.positionHint?.priority ?? 0;
      const pb = b.positionHint?.priority ?? 0;
      if (pa !== pb) return pb - pa;
      const ba = a.positionHint?.preferredBranch ?? '';
      const bb = b.positionHint?.preferredBranch ?? '';
      if (ba !== bb) return ba.localeCompare(bb);
      return a.id.localeCompare(b.id);
    })
    .map((s) => s.id);
  const first = stages[0];
  const isCore = first.origin === 'core';
  return {
    key,
    origin: isCore ? 'core' : first.origin,
    modId: isCore ? undefined : (first.modId ?? first.sourceId),
    anchor,
    weight: isCore ? Math.max(1.2, stages.length * 1.0) : 1.6 + stages.length * 0.9,
    stages,
    byId,
    children,
    roots,
    parentInGroup,
  };
}

/**
 * Generates a deterministic radial layout from the registered research set.
 * Core categories radiate from the hub in familiar directions; each mod gets
 * its own angular region, sized by its research depth/count. Layout hints only
 * influence ordering inside a region — collisions are always resolved here.
 */
export function generateResearchLayout(stages: readonly LayoutStageInput[]): ResearchLayout {
  const sortedStages = [...stages].sort((a, b) => a.id.localeCompare(b.id));
  const buckets = new Map<string, LayoutStageInput[]>();
  for (const stage of sortedStages) {
    const key = groupKeyFor(stage);
    const list = buckets.get(key) ?? [];
    list.push(stage);
    buckets.set(key, list);
  }
  const coreBuckets = Array.from(buckets.entries()).filter(([key]) => key.startsWith('core:'));
  const modKeys = Array.from(buckets.keys()).filter((key) => !key.startsWith('core:')).sort();
  const groups: GroupBucket[] = [];
  for (const [key, list] of coreBuckets) {
    const cat = key.slice(5);
    const anchor = CORE_ANCHOR_DEG[cat] ?? 360 + (groups.length * 37) % 360;
    groups.push(buildGroup(key, list, anchor));
  }
  // Interleave each mod region at a stable position around the wheel.
  modKeys.forEach((key, i) => {
    const anchor = 270 + ((i + 1) * 360) / (modKeys.length + 1) + 15;
    groups.push(buildGroup(key, buckets.get(key) ?? [], anchor));
  });
  // Order by anchor around the wheel starting at 270° (top), keeping mods and core interleaved.
  groups.sort((a, b) => {
    const na = (((a.anchor % 360) + 360) % 360 + 90) % 360; // 0 at 270° (top)
    const nb = (((b.anchor % 360) + 360) % 360 + 90) % 360;
    if (Math.abs(na - nb) > 0.001) return na - nb;
    return a.key.localeCompare(b.key);
  });

  const totalWeight = groups.reduce((sum, g) => sum + g.weight, 0) || 1;
  const twoPi = Math.PI * 2;
  let cursor = -Math.PI / 2; // top of the wheel
  const groupRanges: Array<{ key: string; start: number; end: number }> = [];
  for (const g of groups) {
    const span = (g.weight / totalWeight) * twoPi;
    groupRanges.push({ key: g.key, start: cursor, end: cursor + span });
    cursor += span;
  }
  const rangeByKey = new Map(groupRanges.map((r) => [r.key, r]));

  const rawNodes = new Map<string, { x: number; y: number; depth: number; angle: number; radius: number; groupKey: string; origin: ContentOrigin; modId?: string }>();
  const edges: ResearchLayoutEdge[] = [];
  const edgeSeen = new Set<string>();

  for (const group of groups) {
    const range = rangeByKey.get(group.key)!;
    const span = range.end - range.start;
    const pad = Math.min(span * 0.06, 0.035);
    const innerStart = range.start + pad;
    const innerEnd = range.end - pad;
    const innerSpan = Math.max(0.001, innerEnd - innerStart);
    const baseRadius = group.origin === 'core' ? CORE_BASE_RADIUS : MOD_BASE_RADIUS;

    // Depth via longest path inside the group (cycle-free stages are guaranteed by the graph builder).
    const depthCache = new Map<string, number>();
    const computeDepth = (id: string, stack: Set<string>): number => {
      if (depthCache.has(id)) return depthCache.get(id)!;
      if (stack.has(id)) return 0;
      stack.add(id);
      const parents = group.parentInGroup.get(id) ?? [];
      let depth = 0;
      for (const p of parents) depth = Math.max(depth, computeDepth(p, stack) + 1);
      stack.delete(id);
      depthCache.set(id, depth);
      return depth;
    };
    for (const s of group.stages) computeDepth(s.id, new Set());

    const leafCache = new Map<string, number>();
    const leafCount = (id: string): number => {
      if (leafCache.has(id)) return leafCache.get(id)!;
      const kids = group.children.get(id) ?? [];
      const count = kids.length === 0 ? 1 : kids.reduce((sum, k) => sum + leafCount(k), 0);
      leafCache.set(id, count);
      return count;
    };
    const totalLeaves = Math.max(1, group.roots.reduce((sum, r) => sum + leafCount(r), 0));

    const assign = (id: string, start: number, end: number): void => {
      const stage = group.byId.get(id)!;
      const depth = depthCache.get(id) ?? 0;
      const mid = (start + end) / 2;
      const radius = baseRadius + depth * RESEARCH_RING_GAP;
      // Optional preferredDirection is a small nudging hint, bounded so regions stay separate.
      const hint = typeof stage.positionHint?.preferredDirection === 'number' && Number.isFinite(stage.positionHint.preferredDirection)
        ? Math.max(-1, Math.min(1, stage.positionHint.preferredDirection)) * Math.min(0.08, (end - start) * 0.25)
        : 0;
      const angle = mid + hint;
      rawNodes.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, depth, angle, radius, groupKey: group.key, origin: stage.origin, modId: group.modId });
      const kids = (group.children.get(id) ?? []).slice().sort((a, b) => {
        const pa = group.byId.get(a)?.positionHint?.priority ?? 0;
        const pb = group.byId.get(b)?.positionHint?.priority ?? 0;
        if (pa !== pb) return pb - pa;
        return a.localeCompare(b);
      });
      if (kids.length === 0) return;
      const kidTotal = kids.reduce((sum, k) => sum + leafCount(k), 0) || 1;
      let childCursor = start;
      for (const kid of kids) {
        const w = leafCount(kid) / kidTotal;
        const childEnd = childCursor + (end - start) * w;
        assign(kid, childCursor, childEnd);
        childCursor = childEnd;
      }
    };

    let rootCursor = innerStart;
    for (const root of group.roots) {
      const w = leafCount(root) / totalLeaves;
      const rootEnd = rootCursor + innerSpan * w;
      assign(root, rootCursor, rootEnd);
      rootCursor = rootEnd;
    }
    // Any stage unreachable from a root (should not occur without cycles) still gets placed deterministically.
    for (const s of group.stages) {
      if (!rawNodes.has(s.id)) {
        const angle = circularLerp(innerStart, innerEnd, 0.5);
        const radius = baseRadius + ((depthCache.get(s.id) ?? 0) + 1) * RESEARCH_RING_GAP;
        rawNodes.set(s.id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, depth: depthCache.get(s.id) ?? 0, angle, radius, groupKey: group.key, origin: s.origin, modId: group.modId });
      }
    }
  }

  // Collision avoidance pass: deterministic radial push for overlapping nodes.
  const placed: Array<{ id: string; x: number; y: number }> = [];
  const orderedIds = Array.from(rawNodes.keys()).sort((a, b) => {
    const na = rawNodes.get(a)!;
    const nb = rawNodes.get(b)!;
    const ga = groupRanges.findIndex((r) => r.key === na.groupKey);
    const gb = groupRanges.findIndex((r) => r.key === nb.groupKey);
    return ga - gb || na.depth - nb.depth || na.angle - nb.angle || a.localeCompare(b);
  });
  for (const id of orderedIds) {
    const n = rawNodes.get(id)!;
    let radius = n.radius;
    let x = n.x;
    let y = n.y;
    for (let attempt = 0; attempt < 64; attempt++) {
      let clash = false;
      for (const other of placed) {
        const dx = x - other.x;
        const dy = y - other.y;
        if (dx * dx + dy * dy < MIN_NODE_DISTANCE * MIN_NODE_DISTANCE) {
          clash = true;
          break;
        }
      }
      if (!clash) break;
      radius += 46;
      x = Math.cos(n.angle) * radius;
      y = Math.sin(n.angle) * radius;
    }
    n.x = x;
    n.y = y;
    n.radius = radius;
    placed.push({ id, x, y });
  }

  // Edges: prerequisite → stage (including cross-group / cross-mod prerequisites).
  const allById = new Map<string, LayoutStageInput>(sortedStages.map((s) => [s.id, s]));
  for (const stage of sortedStages) {
    const prereqs = [...(stage.prerequisites ?? [])].sort();
    if (prereqs.length === 0) {
      edges.push({ from: HUB_ID, to: stage.id, crossGroup: false, origin: stage.origin, modId: stage.modId });
      continue;
    }
    for (const p of prereqs) {
      const key = `${p}->${stage.id}`;
      if (edgeSeen.has(key) || !allById.has(p) || !rawNodes.has(stage.id)) continue;
      edgeSeen.add(key);
      const parent = allById.get(p)!;
      const parentGroup = groupKeyFor(parent);
      const nodeGroup = groupKeyFor(stage);
      edges.push({
        from: p,
        to: stage.id,
        crossGroup: parentGroup !== nodeGroup,
        origin: stage.origin,
        modId: stage.modId,
      });
    }
  }

  const nodes: ResearchLayoutNode[] = sortedStages
    .filter((s) => rawNodes.has(s.id))
    .map((s) => {
      const n = rawNodes.get(s.id)!;
      return {
        id: s.id,
        x: Math.round(n.x * 100) / 100,
        y: Math.round(n.y * 100) / 100,
        depth: n.depth,
        angle: Math.round(n.angle * 10000) / 10000,
        radius: Math.round(n.radius * 100) / 100,
        groupKey: n.groupKey,
        origin: n.origin,
        modId: n.modId,
      };
    });

  let minX = -90;
  let maxX = 90;
  let minY = -90;
  let maxY = 90;
  for (const n of nodes) {
    minX = Math.min(minX, n.x - 64);
    maxX = Math.max(maxX, n.x + 64);
    minY = Math.min(minY, n.y - 64);
    maxY = Math.max(maxY, n.y + 64);
  }

  return {
    hub: { x: 0, y: 0 },
    nodes,
    edges,
    groups: groups.map((g) => ({
      key: g.key,
      label: groupLabel(g.key),
      origin: g.origin,
      modId: g.modId,
      startAngle: rangeByKey.get(g.key)!.start,
      endAngle: rangeByKey.get(g.key)!.end,
    })),
    bounds: { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY },
  };
}
