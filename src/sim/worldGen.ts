// Configurable world-generation feature rates. Shared by rules normalisation,
// ChunkedWorld generation, seed presets and the offline/online setup UIs.

import type { WorldGenConfig } from './types';

export const WORLD_GEN_LIMITS = {
  depositRate: { min: 0, max: 3, step: 0.1 },
  obstacleRate: { min: 0, max: 2, step: 0.1 },
  hazardRate: { min: 0, max: 2.5, step: 0.1 },
  starterDeposits: { min: 0, max: 4, step: 1 },
} as const;

export const DEFAULT_WORLD_GEN: WorldGenConfig = {
  depositRate: 1,
  obstacleRate: 1,
  hazardRate: 1,
  starterDeposits: 4,
};

function clampStep(value: unknown, min: number, max: number, step: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const clamped = Math.max(min, Math.min(max, n));
  const stepped = Math.round(clamped / step) * step;
  const decimals = step >= 1 ? 0 : String(step).includes('.') ? Math.min(4, String(step).split('.')[1].length + 1) : 2;
  return Number(Math.max(min, Math.min(max, stepped)).toFixed(decimals));
}

/** Validates and clamps any stored/untrusted world-generation config. */
export function sanitizeWorldGen(input: Partial<WorldGenConfig> | null | undefined): WorldGenConfig {
  const raw = input && typeof input === 'object' ? input : {};
  const l = WORLD_GEN_LIMITS;
  return {
    depositRate: clampStep(raw.depositRate, l.depositRate.min, l.depositRate.max, l.depositRate.step, DEFAULT_WORLD_GEN.depositRate),
    obstacleRate: clampStep(raw.obstacleRate, l.obstacleRate.min, l.obstacleRate.max, l.obstacleRate.step, DEFAULT_WORLD_GEN.obstacleRate),
    hazardRate: clampStep(raw.hazardRate, l.hazardRate.min, l.hazardRate.max, l.hazardRate.step, DEFAULT_WORLD_GEN.hazardRate),
    starterDeposits: Math.round(clampStep(raw.starterDeposits, l.starterDeposits.min, l.starterDeposits.max, l.starterDeposits.step, DEFAULT_WORLD_GEN.starterDeposits)),
  };
}

export function worldGenFor(rules: { worldGen?: Partial<WorldGenConfig> } | null | undefined): WorldGenConfig {
  return sanitizeWorldGen(rules?.worldGen);
}

export function worldGenEqual(a: Partial<WorldGenConfig> | null | undefined, b: Partial<WorldGenConfig> | null | undefined): boolean {
  const x = sanitizeWorldGen(a);
  const y = sanitizeWorldGen(b);
  return x.depositRate === y.depositRate && x.obstacleRate === y.obstacleRate && x.hazardRate === y.hazardRate && x.starterDeposits === y.starterDeposits;
}

export function worldGenIsDefault(config: Partial<WorldGenConfig> | null | undefined): boolean {
  return worldGenEqual(config, DEFAULT_WORLD_GEN);
}

/** Expected random resource deposit formations per 32×32 chunk (base mean is ~0.7424 at rate 1). */
export function expectedDepositsPerChunk(config: Partial<WorldGenConfig> | null | undefined): number {
  return Math.round(0.7424 * sanitizeWorldGen(config).depositRate * 100) / 100;
}

export function worldGenFeatureLabels(config: Partial<WorldGenConfig> | null | undefined): string[] {
  const w = sanitizeWorldGen(config);
  const labels: string[] = [];
  labels.push(w.depositRate === 0 ? 'No random resource deposits' : `Resource deposits ×${w.depositRate.toFixed(1)} (~${expectedDepositsPerChunk(w)} per chunk)`);
  labels.push(w.obstacleRate === 0 ? 'No natural formations' : `Natural formations ×${w.obstacleRate.toFixed(1)}`);
  labels.push(w.hazardRate === 0 ? 'No lava or swamp pools' : `Lava & swamp pools ×${w.hazardRate.toFixed(1)}`);
  labels.push(w.starterDeposits === 0 ? 'No starter deposits' : `${w.starterDeposits} starter deposit${w.starterDeposits === 1 ? '' : 's'} near base`);
  return labels;
}
