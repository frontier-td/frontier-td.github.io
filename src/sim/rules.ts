import type { GameRules, WorldGenConfig } from './types';
import { WALL_COST } from './content';
import { sanitizeWorldGen } from './worldGen';

export interface RulesDraft {
  startingCredits: number;
  baseHealth: number;
  totalWaves: number;
  aircraftEnabled: boolean;
  enemyScaling: number;
}

export interface PresetDef {
  id: string;
  name: string;
  codename: string;
  tagline: string;
  description: string;
  draft: RulesDraft;
}

export const CUSTOM_LIMITS = {
  startingCredits: { min: 200, max: 5000, step: 50 },
  baseHealth: { min: 500, max: 10000, step: 100 },
  totalWaves: { min: 1, max: 50, step: 1 },
  enemyScaling: { min: 0.7, max: 1.5, step: 0.05 },
} as const;

export const PRESETS: PresetDef[] = [
  {
    id: 'recruit',
    name: 'Recruit',
    codename: 'CASUAL',
    tagline: 'Learn the grid. Build a defence. Enjoy the fireworks.',
    description:
      'A forgiving first deployment: generous credits, a reinforced base and light enemy scaling across 10 waves. Aircraft stay grounded.',
    draft: { startingCredits: 1100, baseHealth: 2800, totalWaves: 10, aircraftEnabled: false, enemyScaling: 0.8 },
  },
  {
    id: 'commander',
    name: 'Commander',
    codename: 'STANDARD',
    tagline: 'The intended FRONTIER experience.',
    description:
      'Balanced economy and threats across 15 waves. Saboteurs arrive from wave 2, siege artillery from wave 4, and a tuned Colossus leads every fifth wave with a reduced escort.',
    draft: { startingCredits: 900, baseHealth: 2200, totalWaves: 15, aircraftEnabled: false, enemyScaling: 1.0 },
  },
  {
    id: 'veteran',
    name: 'Veteran',
    codename: 'HARD',
    tagline: 'Tight credits. Harder pushes. No margin for a weak layout.',
    description:
      'Lean starting credits, a lighter base and tougher enemies over 20 waves. Designed for players who optimise maze geometry and fire control.',
    draft: { startingCredits: 750, baseHealth: 1600, totalWaves: 20, aircraftEnabled: false, enemyScaling: 1.15 },
  },
  {
    id: 'skymarshal',
    name: 'Sky Marshal',
    codename: 'AIR OPT-IN',
    tagline: 'Open the skies — and accept what flies in.',
    description:
      'Standard ground rules with the optional aircraft system enabled: build an Airbase and launch interceptors, while enemy Vulture Bombers raid your walls and base.',
    draft: { startingCredits: 1000, baseHealth: 2200, totalWaves: 15, aircraftEnabled: true, enemyScaling: 1.0 },
  },
];

export function makeSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

export function sanitizeDraft(draft: RulesDraft): RulesDraft {
  const l = CUSTOM_LIMITS;
  return {
    startingCredits: clampInt(draft.startingCredits, l.startingCredits.min, l.startingCredits.max),
    baseHealth: clampInt(draft.baseHealth, l.baseHealth.min, l.baseHealth.max),
    totalWaves: draft.totalWaves === 0 ? 0 : clampInt(draft.totalWaves, l.totalWaves.min, l.totalWaves.max),
    aircraftEnabled: Boolean(draft.aircraftEnabled),
    enemyScaling: clampStep(draft.enemyScaling, l.enemyScaling.min, l.enemyScaling.max, l.enemyScaling.step),
  };
}

export function buildRules(
  presetId: string,
  presetName: string,
  draft: RulesDraft,
  seed = makeSeed(),
  worldGen?: Partial<WorldGenConfig>,
): GameRules {
  const clean = sanitizeDraft(draft);
  return {
    presetId,
    presetName,
    startingCredits: clean.startingCredits,
    baseHealth: clean.baseHealth,
    totalWaves: clean.totalWaves,
    aircraftEnabled: clean.aircraftEnabled,
    enemyScaling: clean.enemyScaling,
    seed: seed >>> 0,
    worldGen: sanitizeWorldGen(worldGen),
  };
}

export function rulesToDraft(rules: GameRules): RulesDraft {
  return {
    startingCredits: rules.startingCredits,
    baseHealth: rules.baseHealth,
    totalWaves: rules.totalWaves,
    aircraftEnabled: rules.aircraftEnabled,
    enemyScaling: rules.enemyScaling,
  };
}

export function wallCostNote(): string {
  return `Walls cost £${WALL_COST}. Permanent construction must always leave at least one route from the frontier to the base.`;
}

function clampInt(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, Math.round(v)));
}

function clampStep(v: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(v)) return min;
  const clamped = Math.max(min, Math.min(max, v));
  // Avoid floating-point noise such as 1.2000000000000002 from step rounding.
  return Number((Math.round(clamped / step) * step).toFixed(4));
}

/** Validates rules loaded from storage or a save file. */
export function normalizeRules(input: Partial<GameRules> | null | undefined): GameRules {
  const fallback = PRESETS[1];
  const draft = sanitizeDraft({
    startingCredits: Number(input?.startingCredits ?? fallback.draft.startingCredits),
    baseHealth: Number(input?.baseHealth ?? fallback.draft.baseHealth),
    totalWaves: Number(input?.totalWaves ?? fallback.draft.totalWaves),
    aircraftEnabled: Boolean(input?.aircraftEnabled),
    enemyScaling: Number(input?.enemyScaling ?? fallback.draft.enemyScaling),
  });
  const rules = buildRules(
    typeof input?.presetId === 'string' ? input.presetId : 'custom',
    typeof input?.presetName === 'string' ? input.presetName : 'Custom Rules',
    draft,
    Number.isFinite(input?.seed) ? Number(input?.seed) : makeSeed(),
    sanitizeWorldGen(input?.worldGen),
  );
  if (Array.isArray(input?.enabledMods)) {
    const mods: string[] = [];
    const seen = new Set<string>();
    for (const raw of input.enabledMods) {
      if (mods.length >= 32) break;
      if (typeof raw !== 'string') continue;
      const id = raw.trim().slice(0, 120);
      if (!id || !/^[\w.:/-]+$/.test(id) || seen.has(id)) continue;
      seen.add(id);
      mods.push(id);
    }
    if (mods.length > 0) rules.enabledMods = mods;
  }
  const mode = input?.gameMode;
  if (mode === 'solo' || mode === 'team-survival' || mode === 'pvp' || mode === 'team-vs-team') {
    rules.gameMode = mode;
  }
  return rules;
}
