// Wave-scaled enemy intelligence. Early waves field predictable, basic traffic;
// later waves coordinate faster, adapt more often and use stronger countermeasures.
// Pure helpers shared by simulation, HUD and guide.

export type IntelligenceTier = 1 | 2 | 3 | 4 | 5;

export interface EnemyIntelligence {
  wave: number;
  tier: IntelligenceTier;
  label: string;
  summary: string;
  /** Chance per eligible spawn that a non-boss enemy is Adaptive. */
  adaptiveChance: number;
  /** Chance per decision window that a fast vehicle performs a smart maneuver (overtake / cover tuck). */
  smartChance: number;
  /** Maximum distance (tiles) at which fast vehicles will tuck behind armoured cover. */
  coverRange: number;
  /** Minimum speed ratio over a blocker before a fast vehicle will attempt an overtake. */
  overtakeEdge: number;
  /** Multiplier on Black Hole escape rocket cooldown (lower = faster reload at high waves). */
  rocketReloadScale: number;
  /** Multiplier on adaptive rocket damage against Black Hole Towers. */
  rocketDamageScale: number;
  /** Extra range (tiles) at which adaptive fast units engage Black Hole Towers with rockets. */
  rocketRangeBonus: number;
  /** Multiplier on rocket-escape displacement out of Black Hole fields. */
  escapeScale: number;
  /** Chebyshev cell radius in which adaptive units can arm voltage grounding near an Electrical Gate. */
  groundingRadius: number;
  /** How long voltage grounding lasts once armed. */
  groundingDuration: number;
  /** Seconds between enemy barricade deployments. */
  barricadeCooldown: number;
  /** Max simultaneous enemy barricades. */
  barricadeCap: number;
  /** Barricade tier (1 at wave 2, +1 every 5 waves). */
  barricadeTier: number;
}

const TIER_LABELS: Record<IntelligenceTier, string> = {
  1: 'Basic',
  2: 'Coordinated',
  3: 'Tactical',
  4: 'Predictive',
  5: 'Relentless',
};

const TIER_SUMMARIES: Record<IntelligenceTier, string> = {
  1: 'Enemies walk basic routes and rarely adapt or use cover.',
  2: 'Fast vehicles begin overtaking slow traffic and occasionally adapt.',
  3: 'Fast vehicles use tank cover and rockets; barricades harden.',
  4: 'Coordinated overtakes, frequent adaptations and tougher cover.',
  5: 'Full battlefield awareness: always overtaking, maximal adaptation and fast barricades.',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function tierForWave(wave: number): IntelligenceTier {
  if (wave >= 35) return 5;
  if (wave >= 20) return 4;
  if (wave >= 10) return 3;
  if (wave >= 5) return 2;
  return 1;
}

export function enemyIntelligence(waveInput: number): EnemyIntelligence {
  const raw = Number.isFinite(waveInput) ? Math.floor(waveInput) : 1;
  const wave = Math.max(1, raw);
  const tier = tierForWave(wave);
  const adaptiveChance = wave < 2 ? 0 : Math.min(0.7, 0.05 + wave * 0.02);
  const smartChance = wave < 3 ? 0 : Math.min(1, 0.2 + (wave - 3) * 0.045);
  return {
    wave,
    tier,
    label: TIER_LABELS[tier],
    summary: TIER_SUMMARIES[tier],
    adaptiveChance,
    smartChance,
    coverRange: Math.min(9, 3 + wave * 0.2),
    overtakeEdge: Math.max(1.1, 1.55 - wave * 0.015),
    rocketReloadScale: clamp(1.3 - wave * 0.018, 0.6, 1.3),
    rocketDamageScale: clamp(0.6 + wave * 0.025, 0.6, 1.5),
    rocketRangeBonus: clamp(2.5 + wave * 0.1, 2.5, 6),
    escapeScale: clamp(0.85 + wave * 0.015, 0.85, 1.35),
    groundingRadius: Math.min(3, 1 + Math.floor(wave / 10)),
    groundingDuration: Math.min(8, 4 + wave * 0.08),
    barricadeCooldown: Math.max(4.5, 13 - wave * 0.3),
    barricadeCap: Math.min(8, 2 + Math.floor(wave / 4)),
    barricadeTier: 1 + Math.floor(Math.max(0, wave - 1) / 5),
  };
}

/** Compact truthful HUD line for the wave panel. */
export function intelligenceSummaryText(intel: EnemyIntelligence): string {
  const rounds = (n: number): string => `${Math.round(n * 100)}%`;
  return `Tier ${intel.tier} ${intel.label} · Adaptive ${rounds(intel.adaptiveChance)} · Maneuver ${rounds(intel.smartChance)} · Rockets ×${intel.rocketDamageScale.toFixed(2)} · Barricades every ${intel.barricadeCooldown.toFixed(1)}s`;
}
