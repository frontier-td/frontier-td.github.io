// PvP / Team-vs-Team strategic missile warfare constants and pure resolution helpers.
// Offensive missiles can only strike hostile Resource Miners — never bases.
// Defenders automatically use surface-to-air interceptors: an attacking missile
// gets through only when the attacker's silo level is strictly greater than the
// defender's best SAM level; otherwise the defender's counter wins the exchange.
// Each incoming missile consumes at most one interceptor, so counts matter.

import type { PlayerMissileState } from './types';

export const MISSILE_SILO_MAX_LEVEL = 5;
export const SAM_MAX_LEVEL = 5;
/** Cost to buy the next silo level (index = current level). */
export const MISSILE_SILO_COSTS: readonly number[] = [250, 500, 900, 1500, 2400];
/** Cost to buy the next surface-to-air missile level (index = current level). */
export const SAM_COSTS: readonly number[] = [200, 400, 750, 1300, 2100];

export function createMissileState(): PlayerMissileState {
  return {
    siloLevel: 0,
    missiles: 0,
    samLevel: 0,
    interceptors: 0,
    nextMissileAt: 0,
    nextInterceptorAt: 0,
  };
}

/** Offensive missile stock cap at a silo level (0 when no silo is built). */
export function missileStockCap(siloLevel: number): number {
  const lv = Math.max(0, Math.min(MISSILE_SILO_MAX_LEVEL, Math.floor(siloLevel)));
  return lv <= 0 ? 0 : 2 + lv * 2;
}

/** Interceptor stock cap at a SAM level (0 when no SAM is built). */
export function samStockCap(samLevel: number): number {
  const lv = Math.max(0, Math.min(SAM_MAX_LEVEL, Math.floor(samLevel)));
  return lv <= 0 ? 0 : 2 + lv * 2;
}

export function missileSiloUpgradeCost(currentLevel: number): number | null {
  const lv = Math.max(0, Math.floor(Number.isFinite(currentLevel) ? currentLevel : 0));
  if (lv >= MISSILE_SILO_MAX_LEVEL) return null;
  return MISSILE_SILO_COSTS[lv] ?? null;
}

export function samUpgradeCost(currentLevel: number): number | null {
  const lv = Math.max(0, Math.floor(Number.isFinite(currentLevel) ? currentLevel : 0));
  if (lv >= SAM_MAX_LEVEL) return null;
  return SAM_COSTS[lv] ?? null;
}

/** Seconds between production ticks; a tick adds one missile / interceptor up to the cap. */
export function missileProductionSeconds(level: number): number {
  const lv = Math.max(0, Math.min(MISSILE_SILO_MAX_LEVEL, Math.floor(level)));
  return lv <= 0 ? 0 : Math.max(5, 12 - lv);
}

/** Damage dealt to a miner by each attacking missile that gets through interception. */
export function missileDamagePerHit(siloLevel: number): number {
  const lv = Math.max(0, Math.min(MISSILE_SILO_MAX_LEVEL, Math.floor(siloLevel)));
  return 90 + lv * 30;
}

export interface MissileVolleyOutcome {
  salvo: number;
  intercepted: number;
  leaked: number;
  countersUsed: number;
}

/**
 * Resolves one salvo against a defender's SAM level and pooled interceptor count.
 * Attackers win a 1:1 exchange only when attackerLevel > defenderSamLevel.
 */
export function resolveMissileVolley(
  attackerLevel: number,
  salvo: number,
  defenderSamLevel: number,
  defenderInterceptors: number,
): MissileVolleyOutcome {
  const total = Math.max(0, Math.floor(salvo));
  let counters = Math.max(0, Math.floor(defenderInterceptors));
  let intercepted = 0;
  let leaked = 0;
  let countersUsed = 0;
  const attackWinsExchange = attackerLevel > defenderSamLevel;
  for (let i = 0; i < total; i++) {
    if (counters > 0) {
      counters--;
      countersUsed++;
      if (attackWinsExchange) leaked++;
      else intercepted++;
    } else {
      leaked++;
    }
  }
  return { salvo: total, intercepted, leaked, countersUsed };
}
