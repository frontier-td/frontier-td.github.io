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
export const RESEARCH_RING_GAP = 185;
const CORE_BASE_RADIUS = 430;
const MOD_BASE_RADIUS = 500;
const MIN_NODE_DISTANCE = 132;

const CORE_ANCHOR_DEG: Record<string, number> = {
  upgrades: 270,
  towers: 315,
  ammunition: 350,
  defences: 30,
  traps: 75,
  vehicles: 115,
  resources: 155,
  logistics: 200,
  general: 225,
  weapons: 350,
  walls: 30,
  terrain: 240,
  environment: 250,
  abilities: 260,
};

const NAMED_CATEGORIES = ['general', 'upgrades', 'towers', 'ammunition', 'defences', 'traps', 'vehicles', 'resources', 'logistics', 'firepower', 'terrain', 'environment', 'abilities'];

export function normalizeResearchCategory(category: string): string {
  const key = (category || 'general').trim().toLowerCase();
  if (key === 'towers') return 'towers';
  if (key === 'ammunition' || key === 'ammo' || key === 'weapons & projectiles' || key === 'weapons' || key === 'projectiles') return 'ammunition';
  if (key === 'defences' || key === 'defenses') return 'defences';
  if (key === 'walls') return 'defences';
  if (key === 'traps') return 'traps';
  if (key === 'resources') return 'resources';
  if (key === 'vehicles') return 'vehicles';
  if (key === 'logistics') return 'logistics';
  if (key === 'upgrades' || key === 'upgrade') return 'upgrades';
  if (key === 'firepower') return 'firepower';
  if (key === 'terrain') return 'terrain';
  if (key === 'environment' || key === 'environmental systems') return 'environment';
  if (key === 'abilities') return 'abilities';
  if (NAMED_CATEGORIES.includes(key)) return key;
  return 'general';
}

export function categoryLabel(category: string): string {
  return category
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

function groupKeyFor(stage: LayoutStageInput): string {
  if (stage.origin === 'core') return `core:${normalizeResearchCategory(stage.category)}`;
  return `mod:${stage.modId ?? stage.sourceId ?? stage.id.split(':').slice(0, -1).join(':') ?? 'mod'}`;
}

function groupLabel(key: string): string {
  if (key.startsWith('core:')) return categoryLabel(key.slice(5));
  return key.slice(4);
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
  const allById = new Map(sortedStages.map((s) => [s.id, s]));
  const existingPrereqs = new Map<string, string[]>();
  for (const s of sortedStages) {
    existingPrereqs.set(s.id, [...(s.prerequisites ?? [])].filter((p) => allById.has(p)).sort());
  }
  const primaryParent = new Map<string, string>();
  for (const s of sortedStages) {
    const prereqs = existingPrereqs.get(s.id) ?? [];
    if (prereqs.length > 0) primaryParent.set(s.id, prereqs[0]);
  }
  const children = new Map<string, string[]>();
  for (const s of sortedStages) {
    const parent = primaryParent.get(s.id);
    if (!parent) continue;
    const list = children.get(parent) ?? [];
    list.push(s.id);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort();

  // Depth is the longest prerequisite chain across every prerequisite (not just the primary parent).
  const depthCache = new Map<string, number>();
  const depthOf = (id: string, stack: Set<string> = new Set()): number => {
    const cached = depthCache.get(id);
    if (cached !== undefined) return cached;
    if (stack.has(id)) return 0;
    stack.add(id);
    let depth = 0;
    for (const p of existingPrereqs.get(id) ?? []) depth = Math.max(depth, depthOf(p, stack) + 1);
    stack.delete(id);
    depthCache.set(id, depth);
    return depth;
  };
  for (const s of sortedStages) depthOf(s.id);

  // Spread every root path over an equal slice of the full circle (all directions),
  // with equal radial rings. Empty space is reserved naturally for future growth.
  const rootIds: string[] = [];
  const seenRoots = new Set<string>();
  for (const group of groups) {
    for (const id of group.roots) {
      if (primaryParent.has(id) || seenRoots.has(id)) continue;
      seenRoots.add(id);
      rootIds.push(id);
    }
  }
  for (const s of sortedStages) {
    if (primaryParent.has(s.id) || seenRoots.has(s.id)) continue;
    seenRoots.add(s.id);
    rootIds.push(s.id);
  }
  const rootCount = Math.max(1, rootIds.length);
  const slice = twoPi / rootCount;
  const placePath = (id: string, start: number, end: number, guard = 0): void => {
    const stage = allById.get(id)!;
    const depth = depthOf(id);
    const angle = (start + end) / 2;
    const baseRadius = stage.origin === 'core' ? CORE_BASE_RADIUS : MOD_BASE_RADIUS;
    const radius = baseRadius + depth * RESEARCH_RING_GAP;
    rawNodes.set(id, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      depth,
      angle,
      radius,
      groupKey: groupKeyFor(stage),
      origin: stage.origin,
      modId: stage.modId,
    });
    const kids = (children.get(id) ?? []).slice().sort((a, b) => {
      const pa = allById.get(a)?.positionHint?.priority ?? 0;
      const pb = allById.get(b)?.positionHint?.priority ?? 0;
      if (pa !== pb) return pb - pa;
      return a.localeCompare(b);
    });
    if (kids.length === 0 || guard > sortedStages.length) return;
    const span = (end - start) / kids.length;
    kids.forEach((kid, index) => placePath(kid, start + index * span, start + (index + 1) * span, guard + 1));
  };
  rootIds.forEach((root, index) => {
    const start = -Math.PI / 2 + index * slice;
    placePath(root, start, start + slice);
  });
  // Protective fallback: any stage not reached still gets a deterministic outer-ring slot.
  let orphanIndex = 0;
  for (const s of sortedStages) {
    if (rawNodes.has(s.id)) continue;
    const angle = -Math.PI / 2 + ((orphanIndex++ + 0.5) / Math.max(1, sortedStages.length)) * twoPi;
    const baseRadius = s.origin === 'core' ? CORE_BASE_RADIUS : MOD_BASE_RADIUS;
    const depth = depthCache.get(s.id) ?? 0;
    const radius = baseRadius + (depth + 1) * RESEARCH_RING_GAP;
    rawNodes.set(s.id, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      depth,
      angle,
      radius,
      groupKey: groupKeyFor(s),
      origin: s.origin,
      modId: s.modId,
    });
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
