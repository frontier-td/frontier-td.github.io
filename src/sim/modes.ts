// Fair spatial subdivision and team assignment for multiplayer game modes.
// Pure geometry/data so the layout can be unit-tested without a renderer.

import type { GameModeId, ModeTeamId } from './types';
import { BASE_H, BASE_W } from './world';

export const TERRITORY_WIDTH = 34;
export const TERRITORY_HEIGHT = 32;
export const TERRITORY_TOP = -16;
export const TERRITORY_BASE_Y = -2;
export const TERRITORY_GAP = 1;

export const TEAM_META: Record<ModeTeamId, { name: string; color: string }> = {
  alpha: { name: 'Alpha Squad', color: '#4fc3f7' },
  beta: { name: 'Beta Squad', color: '#ff8a65' },
  'co-op': { name: 'Co-op Squad', color: '#9ccc65' },
};

export interface TerritoryLayout {
  index: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  baseX: number;
  baseY: number;
  /** Column occupied by the divider wall between this territory and the next one. */
  dividerX: number | null;
}

export interface ModeLayout {
  territories: TerritoryLayout[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  centerY: number;
  /** Exploration radius needed for the shader/placement checks to cover every territory. */
  revealRadius: number;
}

/** Rules family resolved from explicit gameMode or legacy preset id. */
export function resolveGameMode(rules: { gameMode?: GameModeId; presetId?: string }): GameModeId {
  if (rules.gameMode) return rules.gameMode;
  if (rules.presetId === 'multiplayer-pvp') return 'pvp';
  if (rules.presetId === 'multiplayer-team-vs-team') return 'team-vs-team';
  if (rules.presetId === 'multiplayer-team-survival' || rules.presetId === 'multiplayer-pve') return 'team-survival';
  return 'solo';
}

/** Number of divided territories created for a mode with `playerCount` players. */
export function territoryCountFor(mode: GameModeId, playerCount: number): number {
  const players = Math.max(1, Math.floor(playerCount));
  if (mode === 'pvp') return players;
  if (mode === 'team-vs-team') return 2;
  return 1;
}

/**
 * Divides the unlimited canvas into equal vertical strips separated by one-cell
 * divider walls. Every strip keeps open north/south edges so no territory is
 * ever enclosed or landlocked.
 */
export function computeTerritoryLayout(count: number): ModeLayout {
  const n = Math.max(1, Math.floor(count));
  const totalWidth = n * TERRITORY_WIDTH + (n - 1) * TERRITORY_GAP;
  const startX = -Math.floor(totalWidth / 2);
  const y0 = TERRITORY_TOP;
  const y1 = y0 + TERRITORY_HEIGHT - 1;
  const territories: TerritoryLayout[] = [];
  let cursor = startX;
  for (let i = 0; i < n; i++) {
    const x0 = cursor;
    const x1 = x0 + TERRITORY_WIDTH - 1;
    const baseX = x0 + Math.floor((TERRITORY_WIDTH - BASE_W) / 2);
    const dividerX = i < n - 1 ? x1 + TERRITORY_GAP : null;
    territories.push({ index: i, x0, x1, y0, y1, baseX, baseY: TERRITORY_BASE_Y, dividerX });
    cursor = x1 + TERRITORY_GAP + 1;
  }
  const minX = territories[0].x0;
  const maxX = territories[n - 1].x1;
  const minY = y0;
  const maxY = y1;
  const centerX = Math.round((minX + maxX) / 2);
  const centerY = Math.round((minY + maxY) / 2);
  const revealRadius = Math.max(
    Math.abs(minX - centerX),
    Math.abs(maxX - centerX),
    Math.abs(minY - centerY),
    Math.abs(maxY - centerY),
    20,
  );
  return { territories, minX, maxX, minY, maxY, centerX, centerY, revealRadius };
}

/** Guaranteed carved buildable pocket and spawn lane cells for one territory. */
export function territorySafeRects(layout: TerritoryLayout): Array<{ x0: number; y0: number; x1: number; y1: number }> {
  const laneX0 = layout.baseX + 1;
  const laneX1 = layout.baseX + 3;
  return [
    {
      x0: laneX0,
      y0: layout.y0,
      x1: laneX1,
      y1: layout.y1,
    },
    {
      x0: layout.baseX - 5,
      y0: layout.baseY - 5,
      x1: layout.baseX + BASE_W + 4,
      y1: layout.baseY + BASE_H + 4,
    },
  ];
}

export interface TeamAssignment {
  teamId: ModeTeamId | null;
  index: number;
}

/** Assigns players to teams: PvP is every commander for themselves; TvT alternates squads; co-op is one team. */
export function assignModeTeams(mode: GameModeId, playerIds: string[]): { teams: Array<{ id: ModeTeamId; name: string; color: string; playerIds: string[] }>; byPlayer: Record<string, TeamAssignment> } {
  const ids = [...playerIds];
  if (mode === 'solo' || mode === 'pvp') {
    const byPlayer: Record<string, TeamAssignment> = {};
    ids.forEach((id, index) => {
      byPlayer[id] = { teamId: null, index };
    });
    return { teams: [], byPlayer };
  }
  if (mode === 'team-vs-team') {
    const alpha = ids.filter((_, i) => i % 2 === 0);
    const beta = ids.filter((_, i) => i % 2 === 1);
    const teams: Array<{ id: ModeTeamId; name: string; color: string; playerIds: string[] }> = [];
    if (alpha.length > 0) teams.push({ id: 'alpha', name: TEAM_META.alpha.name, color: TEAM_META.alpha.color, playerIds: alpha });
    if (beta.length > 0) teams.push({ id: 'beta', name: TEAM_META.beta.name, color: TEAM_META.beta.color, playerIds: beta });
    const byPlayer: Record<string, TeamAssignment> = {};
    ids.forEach((id, index) => {
      byPlayer[id] = { teamId: index % 2 === 0 ? 'alpha' : 'beta', index: index % 2 };
    });
    return { teams, byPlayer };
  }
  const team = { id: 'co-op' as const, name: TEAM_META['co-op'].name, color: TEAM_META['co-op'].color, playerIds: ids };
  const byPlayer: Record<string, TeamAssignment> = {};
  ids.forEach((id, index) => {
    byPlayer[id] = { teamId: 'co-op', index };
  });
  return { teams: [team], byPlayer };
}

/** True when mode divides the canvas into separate player/team territories. */
export function modeUsesTerritories(mode: GameModeId): boolean {
  return mode === 'pvp' || mode === 'team-vs-team';
}
