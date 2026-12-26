// Wave-scaled enemy intelligence. Each of the five tiers spans 25 waves:
// waves 1–25 are forgiving, then coordination and countermeasures ramp up.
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
  /** Multiplier on the rocket-escape burst used to jet out of Black Hole fields. */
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

export const INTELLIGENCE_TIER_SPAN = 25;

const TIER_LABELS: Record<IntelligenceTier, string> = {
  1: 'Basic',
  2: 'Coordinated',
  3: 'Tactical',
  4: 'Predictive',
  5: 'Relentless',
};

const TIER_RANGES: Record<IntelligenceTier, string> = {
  1: 'waves 1–25',
  2: 'waves 26–50',
  3: 'waves 51–75',
  4: 'waves 76–100',
  5: 'waves 101+',
};

const TIER_SUMMARIES: Record<IntelligenceTier, string> = {
  1: 'Enemies walk basic routes and rarely adapt or use cover.',
  2: 'Fast vehicles overtake slow traffic more often and adapt countermeasures a little sooner.',
  3: 'Fast vehicles use tank cover reliably; barricades deploy faster and grounding widens.',
  4: 'Coordinated overtakes, frequent adaptations and stronger rocket escapes.',
  5: 'Full battlefield awareness: always overtaking, maximal adaptation and the fastest barricades.',
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function tierForWave(wave: number): IntelligenceTier {
  return Math.min(5, 1 + Math.floor((wave - 1) / INTELLIGENCE_TIER_SPAN)) as IntelligenceTier;
}

export function intelligenceTierRange(tier: IntelligenceTier): string {
  return TIER_RANGES[tier];
}

export function enemyIntelligence(waveInput: number): EnemyIntelligence {
  const raw = Number.isFinite(waveInput) ? Math.floor(waveInput) : 1;
  const wave = Math.max(1, raw);
  const tier = tierForWave(wave);
  const adaptiveChance = wave < 2 ? 0 : Math.min(0.7, 0.03 + wave * 0.006);
  const smartChance = wave < 3 ? 0 : Math.min(1, (wave - 2) * 0.01);
  return {
    wave,
    tier,
    label: TIER_LABELS[tier],
    summary: TIER_SUMMARIES[tier],
    adaptiveChance,
    smartChance,
    coverRange: Math.min(9, 3 + (wave - 1) * 0.06),
    overtakeEdge: Math.max(1.1, 1.55 - wave * 0.0045),
    rocketReloadScale: clamp(1.3 - wave * 0.007, 0.6, 1.3),
    escapeScale: clamp(0.85 + wave * 0.005, 0.85, 1.35),
    groundingRadius: Math.min(3, 1 + Math.floor((wave - 1) / INTELLIGENCE_TIER_SPAN)),
    groundingDuration: Math.min(8, 4 + wave * 0.03),
    barricadeCooldown: Math.max(4.5, 13 - wave * 0.085),
    barricadeCap: Math.min(8, 2 + Math.floor(Math.max(0, wave - 1) / 16)),
    barricadeTier: 1 + Math.floor(Math.max(0, wave - 1) / 5),
  };
}

/** Compact truthful HUD line for the wave panel. */
export function intelligenceSummaryText(intel: EnemyIntelligence): string {
  const rounds = (n: number): string => `${Math.round(n * 100)}%`;
  return `Tier ${intel.tier} ${intel.label} (${intelligenceTierRange(intel.tier)}) · Adaptive ${rounds(intel.adaptiveChance)} · Maneuver ${rounds(intel.smartChance)} · Rockets ×${intel.rocketReloadScale.toFixed(2)} reload · Escapes ×${intel.escapeScale.toFixed(2)} · Barricades every ${intel.barricadeCooldown.toFixed(1)}s`;
}
