// Per-match Field Research tree. Field Research Points are earned only by
// clearing boss waves (1 point per boss wave) and every node costs more than 1.
// Field nodes and points reset at the start of every new game; permanent
// research unlocks live in the profile research tree instead.

export type FieldResearchBranch = 'firepower' | 'logistics';

export interface FieldResearchEffects {
  /** Additive percentage bonuses (0.06 = +6%). */
  damagePct: number;
  fireRatePct: number;
  rangePct: number;
  /** Flat armour penetration addition. */
  armorPenFlat: number;
  /** Flat critical chance addition (0.04 = +4%). */
  critChanceFlat: number;
  /** Repair cost change (negative = cheaper; -0.15 = −15%). */
  repairCostPct: number;
  /** Miner extraction multiplier addition (+0.10 = +10%). */
  minerYieldPct: number;
  /** Wave clear bonus multiplier addition (+0.08 = +8%). */
  waveBonusPct: number;
}

export interface FieldResearchNode {
  id: string;
  name: string;
  branch: FieldResearchBranch;
  /** Display category label used by the skill-tree view. */
  category: string;
  glyph: string;
  description: string;
  /** Field Research Point cost; every upgrade costs more than 1. */
  cost: number;
  prerequisites: string[];
  effects: Partial<FieldResearchEffects>;
}

export const EMPTY_FIELD_EFFECTS: Readonly<FieldResearchEffects> = {
  damagePct: 0,
  fireRatePct: 0,
  rangePct: 0,
  armorPenFlat: 0,
  critChanceFlat: 0,
  repairCostPct: 0,
  minerYieldPct: 0,
  waveBonusPct: 0,
};

export const FIELD_RESEARCH_NODES: readonly FieldResearchNode[] = [
  // Firepower branch
  {
    id: 'field-damage-1', name: 'Calibrated Rounds I', branch: 'firepower', category: 'Firepower', glyph: '✦',
    description: 'All of your turrets deal +6% damage.', cost: 2, prerequisites: [],
    effects: { damagePct: 0.06 },
  },
  {
    id: 'field-damage-2', name: 'Calibrated Rounds II', branch: 'firepower', category: 'Firepower', glyph: '✦',
    description: 'All of your turrets deal an additional +8% damage.', cost: 3, prerequisites: ['field-damage-1'],
    effects: { damagePct: 0.08 },
  },
  {
    id: 'field-damage-3', name: 'Calibrated Rounds III', branch: 'firepower', category: 'Firepower', glyph: '✦',
    description: 'All of your turrets deal an additional +10% damage.', cost: 5, prerequisites: ['field-damage-2'],
    effects: { damagePct: 0.10 },
  },
  {
    id: 'field-rate-1', name: 'Rapid Loaders I', branch: 'firepower', category: 'Firepower', glyph: '»',
    description: 'All of your turrets fire 6% faster.', cost: 2, prerequisites: [],
    effects: { fireRatePct: 0.06 },
  },
  {
    id: 'field-rate-2', name: 'Rapid Loaders II', branch: 'firepower', category: 'Firepower', glyph: '»',
    description: 'All of your turrets fire an additional 8% faster.', cost: 3, prerequisites: ['field-rate-1'],
    effects: { fireRatePct: 0.08 },
  },
  {
    id: 'field-rate-3', name: 'Rapid Loaders III', branch: 'firepower', category: 'Firepower', glyph: '»',
    description: 'All of your turrets fire an additional 10% faster.', cost: 5, prerequisites: ['field-rate-2'],
    effects: { fireRatePct: 0.10 },
  },
  {
    id: 'field-range-1', name: 'Optics Array I', branch: 'firepower', category: 'Firepower', glyph: '◎',
    description: 'All of your turrets gain +6% range.', cost: 2, prerequisites: [],
    effects: { rangePct: 0.06 },
  },
  {
    id: 'field-range-2', name: 'Optics Array II', branch: 'firepower', category: 'Firepower', glyph: '◎',
    description: 'All of your turrets gain an additional +8% range.', cost: 3, prerequisites: ['field-range-1'],
    effects: { rangePct: 0.08 },
  },
  {
    id: 'field-pen-1', name: 'Tungsten Cores I', branch: 'firepower', category: 'Firepower', glyph: '➤',
    description: 'All of your turrets gain +0.04 armour penetration.', cost: 3, prerequisites: ['field-damage-1'],
    effects: { armorPenFlat: 0.04 },
  },
  {
    id: 'field-pen-2', name: 'Tungsten Cores II', branch: 'firepower', category: 'Firepower', glyph: '➤',
    description: 'All of your turrets gain an additional +0.04 armour penetration.', cost: 4, prerequisites: ['field-pen-1'],
    effects: { armorPenFlat: 0.04 },
  },
  {
    id: 'field-crit-1', name: 'Weak-Point Scanners', branch: 'firepower', category: 'Firepower', glyph: '◈',
    description: 'All of your turrets gain +4% critical chance.', cost: 3, prerequisites: ['field-rate-1'],
    effects: { critChanceFlat: 0.04 },
  },
  // Logistics branch
  {
    id: 'field-repair-1', name: 'Damage Control I', branch: 'logistics', category: 'Logistics', glyph: '✚',
    description: 'Repairing structures and the base costs 15% less.', cost: 2, prerequisites: [],
    effects: { repairCostPct: -0.15 },
  },
  {
    id: 'field-repair-2', name: 'Damage Control II', branch: 'logistics', category: 'Logistics', glyph: '✚',
    description: 'Repairs cost an additional 15% less (35% total reduction).', cost: 4, prerequisites: ['field-repair-1'],
    effects: { repairCostPct: -0.15 },
  },
  {
    id: 'field-mining-1', name: 'Miner Calibration I', branch: 'logistics', category: 'Logistics', glyph: '⛏',
    description: 'Your Resource Miners extract 10% more credits.', cost: 2, prerequisites: [],
    effects: { minerYieldPct: 0.10 },
  },
  {
    id: 'field-mining-2', name: 'Miner Calibration II', branch: 'logistics', category: 'Logistics', glyph: '⛏',
    description: 'Your Resource Miners extract an additional 15% credits (25% total).', cost: 4, prerequisites: ['field-mining-1'],
    effects: { minerYieldPct: 0.15 },
  },
  {
    id: 'field-supply-1', name: 'Supply Lines I', branch: 'logistics', category: 'Logistics', glyph: '▦',
    description: 'Wave-clear bonuses are 8% larger.', cost: 2, prerequisites: [],
    effects: { waveBonusPct: 0.08 },
  },
  {
    id: 'field-supply-2', name: 'Supply Lines II', branch: 'logistics', category: 'Logistics', glyph: '▦',
    description: 'Wave-clear bonuses are an additional 12% larger (20% total).', cost: 3, prerequisites: ['field-supply-1'],
    effects: { waveBonusPct: 0.12 },
  },
];

const NODE_BY_ID = new Map(FIELD_RESEARCH_NODES.map((n) => [n.id, n]));
const EFFECT_CACHE = new Map<string, FieldResearchEffects>();

export function fieldResearchNode(id: string): FieldResearchNode | undefined {
  return NODE_BY_ID.get(id);
}

/** Sums the effects of the given unlocked field nodes (cached per set). */
export function aggregateFieldEffects(nodeIds: Iterable<string>): FieldResearchEffects {
  const list = Array.from(new Set(nodeIds)).filter((id) => NODE_BY_ID.has(id)).sort();
  const key = list.join('|');
  const cached = EFFECT_CACHE.get(key);
  if (cached) return cached;
  const total: FieldResearchEffects = { ...EMPTY_FIELD_EFFECTS };
  for (const id of list) {
    const fx = NODE_BY_ID.get(id)!.effects;
    total.damagePct += fx.damagePct ?? 0;
    total.fireRatePct += fx.fireRatePct ?? 0;
    total.rangePct += fx.rangePct ?? 0;
    total.armorPenFlat += fx.armorPenFlat ?? 0;
    total.critChanceFlat += fx.critChanceFlat ?? 0;
    total.repairCostPct += fx.repairCostPct ?? 0;
    total.minerYieldPct += fx.minerYieldPct ?? 0;
    total.waveBonusPct += fx.waveBonusPct ?? 0;
  }
  EFFECT_CACHE.set(key, total);
  return total;
}

export function fieldResearchUnlockedEffects(unlocked: Iterable<string>): FieldResearchEffects {
  return aggregateFieldEffects(unlocked);
}

export function validateFieldResearchUnlock(
  nodeId: string,
  unlocked: ReadonlySet<string>,
  points: number,
): { ok: boolean; reason?: string; cost?: number } {
  const node = NODE_BY_ID.get(nodeId);
  if (!node) return { ok: false, reason: 'Unknown field research' };
  if (unlocked.has(node.id)) return { ok: false, reason: 'Already researched this game' };
  const missing = node.prerequisites.filter((p) => !unlocked.has(p));
  if (missing.length > 0) {
    const names = missing.map((p) => NODE_BY_ID.get(p)?.name ?? p).join(', ');
    return { ok: false, reason: `Requires ${names} first`, cost: node.cost };
  }
  if (points < node.cost) return { ok: false, reason: `Need ${node.cost} Field RP (have ${points})`, cost: node.cost };
  return { ok: true, cost: node.cost };
}

/** Human-readable list of active field effects for summaries/UI. */
export function fieldEffectsSummary(fx: FieldResearchEffects): string[] {
  const out: string[] = [];
  if (fx.damagePct) out.push(`Turrets +${Math.round(fx.damagePct * 100)}% damage`);
  if (fx.fireRatePct) out.push(`Turrets +${Math.round(fx.fireRatePct * 100)}% fire rate`);
  if (fx.rangePct) out.push(`Turrets +${Math.round(fx.rangePct * 100)}% range`);
  if (fx.armorPenFlat) out.push(`Turrets +${fx.armorPenFlat.toFixed(2)} armour pen`);
  if (fx.critChanceFlat) out.push(`Turrets +${Math.round(fx.critChanceFlat * 100)}% crit`);
  if (fx.repairCostPct) out.push(`Repairs ${Math.round(fx.repairCostPct * 100)}%`);
  if (fx.minerYieldPct) out.push(`Miners +${Math.round(fx.minerYieldPct * 100)}% yield`);
  if (fx.waveBonusPct) out.push(`Wave bonuses +${Math.round(fx.waveBonusPct * 100)}%`);
  return out;
}
