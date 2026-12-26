import { describe, expect, it } from 'vitest';
import { GameRoom } from '../multiplayer/authority';
import { createDefaultPlayerCard, type ServerMessage } from '../multiplayer/protocol';
import {
  TERRITORY_HEIGHT,
  TERRITORY_WIDTH,
  assignModeTeams,
  computeTerritoryLayout,
  modeUsesTerritories,
  resolveGameMode,
  territoryCountFor,
  territorySafeRects,
} from './modes';
import { Simulation } from './simulation';
import { buildMultiplayerRules } from '../lobby';
import type { BaseStructure, GameRules, WallStructure } from './types';

function pvpRules(over: Partial<GameRules> = {}): GameRules {
  return { ...buildMultiplayerRules('pvp', 424242), totalWaves: 3, ...over };
}
function tvTRules(over: Partial<GameRules> = {}): GameRules {
  return { ...buildMultiplayerRules('team-vs-team', 424242), totalWaves: 3, ...over };
}
function coopRules(over: Partial<GameRules> = {}): GameRules {
  return { ...buildMultiplayerRules('team-survival', 424242), totalWaves: 3, ...over };
}

function bases(sim: Simulation): BaseStructure[] {
  return Array.from(sim.structures.values()).filter((s): s is BaseStructure => s.kind === 'base');
}
function dividerWalls(sim: Simulation): WallStructure[] {
  return Array.from(sim.structures.values()).filter((s): s is WallStructure => s.kind === 'wall' && Boolean(s.divider));
}
function findBuildCell(sim: Simulation, overlaps: (x: number, y: number) => boolean): { x: number; y: number } {
  for (let y = -15; y <= 14; y++) {
    for (let x = -138; x <= 138; x++) {
      if (!overlaps(x, y)) continue;
      if (sim.canPlace('wall', x, y).ok) return { x, y };
    }
  }
  throw new Error('No buildable cell found');
}
function findFreeCell(sim: Simulation, overlaps: (x: number, y: number) => boolean): { x: number; y: number } {
  for (let y = -15; y <= 14; y++) {
    for (let x = -138; x <= 138; x++) {
      if (!overlaps(x, y)) continue;
      if (!sim.world.isExplored(x, y)) continue;
      if (sim.occupancy.has(`${x},${y}`)) continue;
      if (sim.terrainAtCell(x, y)) continue;
      if (sim.world.terrainAt(x, y) === 2) continue;
      if (sim.world.obstacleAt(x, y) || sim.world.depositAt(x, y)) continue;
      return { x, y };
    }
  }
  throw new Error('No free cell found');
}
function inTerritory(t: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number): boolean {
  return x >= t.x0 && x <= t.x1 && y >= t.y0 && y <= t.y1;
}

describe('mode territory layout', () => {
  it('lays out equal, contiguous strips separated by one-cell divider walls with open north/south frontiers', () => {
    for (const count of [2, 3, 4, 8]) {
      const layout = computeTerritoryLayout(count);
      expect(layout.territories).toHaveLength(count);
      for (const t of layout.territories) {
        expect(t.x1 - t.x0 + 1).toBe(TERRITORY_WIDTH);
        expect(t.y1 - t.y0 + 1).toBe(TERRITORY_HEIGHT);
        expect(t.baseX).toBeGreaterThanOrEqual(t.x0);
        expect(t.baseX + 3).toBeLessThanOrEqual(t.x1);
        expect(t.baseY).toBeGreaterThanOrEqual(t.y0);
        expect(t.baseY + 3).toBeLessThanOrEqual(t.y1);
      }
      for (let i = 0; i < count - 1; i++) {
        const left = layout.territories[i];
        const right = layout.territories[i + 1];
        expect(left.dividerX).toBe(left.x1 + 1);
        expect(right.x0).toBe(left.dividerX! + 1);
      }
      // Every territory keeps exposed top and bottom rows; no player can be landlocked.
      for (const t of layout.territories) {
        expect(t.y0).toBe(layout.minY);
        expect(t.y1).toBe(layout.maxY);
        const safe = territorySafeRects(t);
        expect(safe[0].y0).toBe(t.y0);
        expect(safe[0].y1).toBe(t.y1);
      }
    }
  });

  it('assigns PvP as free-for-all, TvT as two alternating squads and co-op as one team', () => {
    expect(assignModeTeams('pvp', ['a', 'b', 'c']).teams).toEqual([]);
    expect(assignModeTeams('pvp', ['a', 'b', 'c']).byPlayer.b.teamId).toBeNull();
    const tvt = assignModeTeams('team-vs-team', ['a', 'b', 'c', 'd']);
    expect(tvt.teams.map((t) => t.id)).toEqual(['alpha', 'beta']);
    expect(tvt.teams[0].playerIds).toEqual(['a', 'c']);
    expect(tvt.teams[1].playerIds).toEqual(['b', 'd']);
    const coop = assignModeTeams('team-survival', ['a', 'b']);
    expect(coop.teams).toHaveLength(1);
    expect(coop.teams[0].playerIds).toEqual(['a', 'b']);
    expect(modeUsesTerritories('team-survival')).toBe(false);
    expect(modeUsesTerritories('pvp')).toBe(true);
    expect(modeUsesTerritories('team-vs-team')).toBe(true);
    expect(territoryCountFor('pvp', 5)).toBe(5);
    expect(territoryCountFor('team-vs-team', 5)).toBe(2);
  });

  it('resolves real modes from explicit gameMode and legacy preset ids', () => {
    expect(resolveGameMode(pvpRules())).toBe('pvp');
    expect(resolveGameMode({ presetId: 'multiplayer-team-vs-team' })).toBe('team-vs-team');
    expect(resolveGameMode({ presetId: 'multiplayer-pve' })).toBe('team-survival');
    expect(resolveGameMode({ presetId: 'arcade-quick-survival' })).toBe('solo');
  });
});

describe('PvP free-for-all mode', () => {
  it('creates one equal territory, base and divider walls per player with no landlocked player', () => {
    const sim = new Simulation(pvpRules());
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
      { id: 'p3', name: 'Charlie' },
    ]);
    expect(sim.deploying).toBe(false);
    expect(sim.modeState?.mode).toBe('pvp');
    expect(sim.modeState?.territories).toHaveLength(3);
    expect(bases(sim)).toHaveLength(3);
    expect(dividerWalls(sim)).toHaveLength((3 - 1) * TERRITORY_HEIGHT);
    // Two divider wall columns, each spanning the full height, between adjacent territories.
    const wallXs = new Set(dividerWalls(sim).map((w) => w.x));
    expect(wallXs.size).toBe(2);
    for (const territory of sim.modeState!.territories) {
      const base = sim.structures.get(territory.baseId);
      expect(base?.kind).toBe('base');
      expect(inTerritory(territory, base!.x, base!.y)).toBe(true);
      expect(territory.ownerIds).toHaveLength(1);
      // Carved lane and base pocket guarantee an open route from both exposed edges.
      for (const y of [territory.y0, territory.y1]) {
        const route = sim.computeEnemyRoute('scout', { x: base!.x + 2, y }, 99, null, territory.baseId);
        expect(route).not.toBeNull();
        expect(route!.path.length).toBeGreaterThan(0);
      }
    }
    // Divider walls are uncrossable by ground routing, but each territory is independently reachable.
    const leftBase = sim.modeState!.territories[0].baseId;
    const rightBase = sim.modeState!.territories[1].baseId;
    expect(sim.computeEnemyRoute('scout', { x: sim.structures.get(rightBase)!.x + 2, y: sim.modeState!.territories[1].y0 }, 7, null, leftBase)).toBeNull();
  });

  it('sends the identical wave roster to every base', () => {
    const sim = new Simulation(pvpRules({ totalWaves: 5 }));
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    expect(sim.startWave().ok).toBe(true);
    const baseIds = sim.modeState!.territories.map((t) => t.baseId);
    expect(baseIds).toHaveLength(2);
    const queues = new Map<number, Array<{ time: number; type: string; gate: number }>>();
    for (const id of baseIds) queues.set(id, []);
    for (const entry of sim.spawnQueue) {
      expect(entry.targetBaseId).toBeDefined();
      expect(baseIds).toContain(entry.targetBaseId);
      queues.get(entry.targetBaseId!)!.push({ time: entry.time, type: entry.type, gate: entry.gate });
    }
    expect(queues.get(baseIds[0])).toEqual(queues.get(baseIds[1]));
    expect(sim.waveTotal).toBe(queues.get(baseIds[0])!.length * 2);
    // Advance briefly: both bases receive living enemies with valid routes.
    for (let i = 0; i < 90; i++) sim.update(1 / 60);
    const byBase = new Map<number, number>();
    for (const e of sim.enemies.values()) {
      expect(e.alive).toBe(true);
      expect(e.path).not.toBeNull();
      byBase.set(e.targetBaseId ?? -1, (byBase.get(e.targetBaseId ?? -1) ?? 0) + 1);
    }
    expect([...byBase.keys()].sort()).toEqual([...baseIds].sort());
  });

  it('keeps wallets separate, restricts construction to own territory and only lets owners sell', () => {
    const sim = new Simulation(pvpRules());
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits);
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits);
    const ter1 = sim.modeState!.territories[0];
    const ter2 = sim.modeState!.territories[1];
    sim.setActivePlayer('p1');
    const ownCell = findBuildCell(sim, (x, y) => inTerritory(ter1, x, y));
    const cost = sim.costFor('wall');
    const placed = sim.placeStructure('wall', ownCell.x, ownCell.y);
    expect(placed.ok).toBe(true);
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits - cost);
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits);
    // Cannot build in another player's territory.
    const enemyCell = findFreeCell(sim, (x, y) => inTerritory(ter2, x, y));
    const denied = sim.placeStructure('wall', enemyCell.x, enemyCell.y);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toMatch(/territory/i);
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits - cost);
    // Player 2 builds their own wall; player 1 cannot sell it.
    sim.setActivePlayer('p2');
    const placed2 = sim.placeStructure('wall', enemyCell.x, enemyCell.y);
    expect(placed2.ok).toBe(true);
    sim.setActivePlayer('p1');
    const sold = sim.sellStructure(placed2.id!);
    expect(sold.ok).toBe(false);
    expect(sold.reason).toMatch(/(your own|belonging to you)/i);
    // Credits are never shared across wallets.
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits - cost);
  });

  it('eliminates destroyed bases and awards victory to the last base standing', () => {
    const sim = new Simulation(pvpRules());
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
      { id: 'p3', name: 'Charlie' },
    ]);
    const [t1, t2, t3] = sim.modeState!.territories;
    sim.damageBase(1_000_000, 0, 0, t1.baseId);
    expect(sim.status).toBe('playing');
    expect(sim.modeState!.participants.find((p) => p.id === 'p1')?.alive).toBe(false);
    expect(sim.structures.has(t1.baseId)).toBe(false);
    // Dead player's territory is locked to them.
    sim.setActivePlayer('p1');
    const cell = findFreeCell(sim, (x, y) => inTerritory(t1, x, y));
    expect(sim.placeStructure('wall', cell.x, cell.y).ok).toBe(false);
    sim.damageBase(1_000_000, 0, 0, t2.baseId);
    expect(sim.status).toBe('victory');
    expect(sim.modeState!.resolved).toBe(true);
    expect(sim.modeState!.winnerIds).toEqual(['p3']);
    expect(sim.modeState!.participants.filter((p) => p.alive).map((p) => p.id)).toEqual(['p3']);
    expect(sim.structures.has(t3.baseId)).toBe(true);
  });

  it('never lets a player wall off the last route from their frontier to their base', () => {
    const sim = new Simulation(pvpRules());
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    sim.setActivePlayer('p1');
    const territory = sim.modeState!.territories[0];
    const base = sim.structures.get(territory.baseId) as BaseStructure;
    const ring: Array<{ x: number; y: number }> = [];
    for (let x = base.x; x < base.x + base.w; x++) {
      ring.push({ x, y: base.y - 1 });
      ring.push({ x, y: base.y + base.h });
    }
    for (let y = base.y; y < base.y + base.h; y++) {
      ring.push({ x: base.x - 1, y });
      ring.push({ x: base.x + base.w, y });
    }
    expect(ring).toHaveLength(16);
    let placed = 0;
    let blocked: { ok: boolean; reason?: string } = { ok: true };
    for (const cell of ring) {
      const res = sim.placeStructure('wall', cell.x, cell.y);
      if (res.ok) placed++;
      else {
        blocked = res;
        break;
      }
    }
    expect(placed).toBe(ring.length - 1);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(/seal.*route|cannot seal/i);
    // The surviving gap still gives enemies a legal route to the base.
    const gap = ring.find((c) => !sim.structureAtCell(c.x, c.y))!;
    expect(gap).toBeDefined();
    expect(sim.computeEnemyRoute('scout', { x: territory.x0 + 17, y: territory.y0 }, 123, null, base.id)).not.toBeNull();
    expect(sim.routesIntact()).toBe(true);
  });

  it('awards the final-wave win to the surviving base with the highest health ratio', () => {
    const sim = new Simulation(pvpRules({ totalWaves: 1 }));
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    const [t1, t2] = sim.modeState!.territories;
    sim.damageBase(sim.rules.baseHealth * 0.5, 0, 0, t2.baseId);
    expect(sim.startWave().ok).toBe(true);
    let guard = 0;
    while (sim.status === 'playing' && guard++ < 4000) {
      sim.update(1 / 60);
      for (const e of [...sim.enemies.values()]) sim.killEnemy(e);
    }
    expect(sim.status).toBe('victory');
    expect(sim.modeState!.winnerIds).toEqual(['p1']);
    expect(sim.structures.has(t1.baseId)).toBe(true);
  });
});

describe('Team Survival co-op mode', () => {
  it('shares one base and space while giving each commander their own wallet and income', () => {
    const sim = new Simulation(coopRules({ totalWaves: 1 }));
    sim.setupMultiplayerMode('team-survival', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    expect(sim.deploying).toBe(true);
    expect(sim.modeState?.territories).toEqual([]);
    expect(bases(sim)).toHaveLength(0);
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits);
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits);
    // Either co-op partner can deploy the single shared base.
    sim.setActivePlayer('p1');
    expect(sim.foundBase(-2, -2).ok).toBe(true);
    expect(bases(sim)).toHaveLength(1);
    expect(sim.deploying).toBe(false);
    const cost = sim.costFor('wall');
    const cell1 = findBuildCell(sim, () => true);
    expect(sim.placeStructure('wall', cell1.x, cell1.y).ok).toBe(true);
    sim.setActivePlayer('p2');
    const cell2 = findBuildCell(sim, (x, y) => !(x === cell1.x && y === cell1.y));
    expect(sim.placeStructure('wall', cell2.x, cell2.y).ok).toBe(true);
    // Same shared board, separate wallets: each paid for their own wall.
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits - cost);
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits - cost);
    // Wave clear income: each living commander is paid the wave bonus independently.
    expect(sim.startWave().ok).toBe(true);
    let guard = 0;
    while (sim.status === 'playing' && guard++ < 4000) {
      sim.update(1 / 60);
      for (const e of [...sim.enemies.values()]) sim.killEnemy(e);
    }
    expect(sim.status).toBe('victory');
    const bonus = sim.waveHistory[0].bonus;
    expect(bonus).toBeGreaterThan(0);
    // Kill rewards go to the killer/base owner wallet; wave-clear income is paid to each commander.
    expect(sim.walletOf('p1')).toBe(sim.rules.startingCredits - cost + bonus + sim.waveRewardCredits);
    expect(sim.walletOf('p2')).toBe(sim.rules.startingCredits - cost + bonus);
    expect(sim.modeState!.winnerIds).toEqual(['p1', 'p2']);
  });

  it('shares one base objective: losing it defeats the whole squad', () => {
    const sim = new Simulation(coopRules());
    sim.setupMultiplayerMode('team-survival', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    sim.setActivePlayer('p1');
    expect(sim.foundBase(-2, -2).ok).toBe(true);
    sim.damageBase(1_000_000, 0, 0);
    expect(sim.status).toBe('defeat');
    expect(sim.modeState!.participants.every((p) => !p.alive)).toBe(true);
  });
});

describe('Team vs Team mode', () => {
  it('divides two team territories, shares each team base, and keeps individual wallets', () => {
    const sim = new Simulation(tvTRules());
    sim.setupMultiplayerMode('team-vs-team', [
      { id: 'a1', name: 'Alpha 1' },
      { id: 'b1', name: 'Bravo 1' },
      { id: 'a2', name: 'Alpha 2' },
      { id: 'b2', name: 'Bravo 2' },
    ]);
    expect(sim.modeState?.territories).toHaveLength(2);
    expect(bases(sim)).toHaveLength(2);
    expect(dividerWalls(sim)).toHaveLength(TERRITORY_HEIGHT);
    const [alphaT, betaT] = sim.modeState!.territories;
    expect(alphaT.teamId).toBe('alpha');
    expect(betaT.teamId).toBe('beta');
    expect(alphaT.ownerIds).toEqual(['a1', 'a2']);
    expect(betaT.ownerIds).toEqual(['b1', 'b2']);
    expect(sim.modeState!.participants.find((p) => p.id === 'a1')?.baseId).toBe(alphaT.baseId);
    expect(sim.modeState!.participants.find((p) => p.id === 'a2')?.baseId).toBe(alphaT.baseId);
    expect(sim.modeState!.participants.find((p) => p.id === 'b1')?.baseId).toBe(betaT.baseId);
    // Teammates share their squad's space; enemy squad territory is blocked.
    sim.setActivePlayer('a1');
    const alphaCell = findBuildCell(sim, (x, y) => inTerritory(alphaT, x, y));
    expect(sim.placeStructure('wall', alphaCell.x, alphaCell.y).ok).toBe(true);
    const cost = sim.costFor('wall');
    sim.setActivePlayer('a2');
    const alphaCell2 = findBuildCell(sim, (x, y) => inTerritory(alphaT, x, y) && !(x === alphaCell.x && y === alphaCell.y));
    expect(sim.placeStructure('wall', alphaCell2.x, alphaCell2.y).ok).toBe(true);
    expect(sim.walletOf('a1')).toBe(sim.rules.startingCredits - cost);
    expect(sim.walletOf('a2')).toBe(sim.rules.startingCredits - cost);
    const betaCell = findFreeCell(sim, (x, y) => inTerritory(betaT, x, y));
    expect(sim.placeStructure('wall', betaCell.x, betaCell.y).ok).toBe(false);
    // Same wave is sent to both team bases.
    expect(sim.startWave().ok).toBe(true);
    const targets = new Set(sim.spawnQueue.map((e) => e.targetBaseId));
    expect(targets.size).toBe(2);
    expect(targets.has(alphaT.baseId)).toBe(true);
    expect(targets.has(betaT.baseId)).toBe(true);
  });

  it('ends the match when a team loses its base: the last squad standing wins', () => {
    const sim = new Simulation(tvTRules());
    sim.setupMultiplayerMode('team-vs-team', [
      { id: 'a1', name: 'Alpha 1' },
      { id: 'b1', name: 'Bravo 1' },
      { id: 'a2', name: 'Alpha 2' },
      { id: 'b2', name: 'Bravo 2' },
    ]);
    const [alphaT] = sim.modeState!.territories;
    sim.damageBase(1_000_000, 0, 0, alphaT.baseId);
    expect(sim.status).toBe('victory');
    expect(sim.modeState!.resolved).toBe(true);
    expect(sim.modeState!.winnerTeamIds).toEqual(['beta']);
    expect(sim.modeState!.winnerIds).toEqual(['b1', 'b2']);
    expect(sim.modeState!.participants.filter((p) => p.alive).map((p) => p.id)).toEqual(['b1', 'b2']);
  });
});

describe('authoritative multiplayer room mode wiring', () => {
  it('starts PvP with real divided bases, routes each player action to their wallet/territory and rejects eliminated players', () => {
    const room = new GameRoom('PVP1', pvpRules(), { snapshotRateHz: 10, now: () => 1000 });
    const sent = new Map<string, ServerMessage[]>();
    const add = (id: string, name: string) => {
      sent.set(id, []);
      room.addPlayer({ id, name, card: createDefaultPlayerCard(name), send: (message) => sent.get(id)!.push(message) });
    };
    add('p1', 'Alpha');
    add('p2', 'Bravo');
    expect(room.startGameFrom('p1')).toBe(false); // guest must ready up first
    expect(room.setReadyFrom('p2', true)).toBe(true);
    expect(room.startGameFrom('p1')).toBe(true);
    expect(room.phase).toBe('playing');
    expect(room.sim.modeState?.mode).toBe('pvp');
    expect(room.sim.deploying).toBe(false);
    expect(room.sim.modeState?.territories).toHaveLength(2);
    expect(room.sim.walletOf('p1')).toBe(room.rules.startingCredits);
    expect(room.sim.walletOf('p2')).toBe(room.rules.startingCredits);
    const [t1, t2] = room.sim.modeState!.territories;
    const ownCell = findBuildCell(room.sim, (x, y) => inTerritory(t1, x, y));
    const built = room.applyActionFrom('p1', 1, { type: 'placeStructure', kind: 'wall', x: ownCell.x, y: ownCell.y });
    expect(built.ok).toBe(true);
    expect(room.sim.walletOf('p1')).toBe(room.rules.startingCredits - room.sim.costFor('wall'));
    expect(room.sim.walletOf('p2')).toBe(room.rules.startingCredits);
    // Final state snapshot carries each wallet, mode state and territories to every client.
    const lastState = [...sent.get('p2')!].reverse().find((m): m is Extract<ServerMessage, { type: 'state' }> => m.type === 'state');
    expect(lastState?.snapshot.wallets).toEqual(room.sim.wallets);
    expect(lastState?.snapshot.modeState?.territories).toHaveLength(2);
    expect(lastState?.snapshot.structures.some((s) => s.kind === 'wall' && (s as WallStructure).divider)).toBe(true);
    // Eliminating Bravo ends the PvP match; Bravo can no longer act afterwards.
    room.sim.damageBase(1_000_000, 0, 0, t2.baseId);
    expect(room.sim.status).toBe('victory');
    expect(room.sim.modeState?.winnerIds).toEqual(['p1']);
    const rejected = room.applyActionFrom('p2', 2, { type: 'startWave' });
    expect(rejected.ok).toBe(false);
    expect(rejected.reason).toMatch(/destroyed|spectating/i);
  });

  it('starts Team vs Team with two squad bases and keeps solo/legacy rooms on shared-base deployment', () => {
    const room = new GameRoom('TVT1', tvTRules(), { snapshotRateHz: 10 });
    room.addPlayer({ id: 'a1', name: 'Alpha1', card: createDefaultPlayerCard('Alpha1'), send: () => undefined });
    room.addPlayer({ id: 'b1', name: 'Bravo1', card: createDefaultPlayerCard('Bravo1'), send: () => undefined });
    room.addPlayer({ id: 'a2', name: 'Alpha2', card: createDefaultPlayerCard('Alpha2'), send: () => undefined });
    room.addPlayer({ id: 'b2', name: 'Bravo2', card: createDefaultPlayerCard('Bravo2'), send: () => undefined });
    for (const id of ['b1', 'a2', 'b2']) room.setReadyFrom(id, true);
    expect(room.startGameFrom('a1')).toBe(true);
    expect(room.sim.modeState?.mode).toBe('team-vs-team');
    expect(bases(room.sim)).toHaveLength(2);
    expect(room.sim.modeState?.teams.map((t) => t.playerIds)).toEqual([['a1', 'a2'], ['b1', 'b2']]);
    // Legacy test-style room rules without a gameMode still use manual shared-base deployment.
    const legacy = new GameRoom('OLD1', { ...pvpRules(), gameMode: undefined, presetId: 'lobby-test' });
    legacy.addPlayer({ id: 'solo', name: 'Solo', card: createDefaultPlayerCard('Solo'), send: () => undefined });
    expect(legacy.startGameFrom('solo')).toBe(true);
    expect(legacy.sim.modeState).toBeNull();
    expect(legacy.sim.deploying).toBe(true);
    expect(legacy.applyActionFrom('solo', 1, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
  });
});

describe('mode serialization round-trip', () => {
  it('preserves territories, divider walls, wallets, ownership and enemy base targets', () => {
    const sim = new Simulation(pvpRules());
    sim.setupMultiplayerMode('pvp', [
      { id: 'p1', name: 'Alpha' },
      { id: 'p2', name: 'Bravo' },
    ]);
    sim.setActivePlayer('p1');
    const ter = sim.modeState!.territories[0];
    const cell = findBuildCell(sim, (x, y) => inTerritory(ter, x, y));
    expect(sim.placeStructure('wall', cell.x, cell.y).ok).toBe(true);
    expect(sim.startWave().ok).toBe(true);
    for (let i = 0; i < 10; i++) sim.update(1 / 60);
    const restored = Simulation.fromSerialized(sim.serialize());
    expect(restored.modeState).toEqual(sim.modeState);
    expect(restored.wallets).toEqual(sim.wallets);
    expect(restored.deploying).toBe(false);
    expect(bases(restored)).toHaveLength(2);
    expect(dividerWalls(restored)).toHaveLength((2 - 1) * TERRITORY_HEIGHT);
    expect(restored.walletOf('p1')).toBe(sim.walletOf('p1'));
    expect(restored.walletOf('p2')).toBe(sim.walletOf('p2'));
    expect([...restored.enemies.values()].every((e) => typeof e.targetBaseId === 'number')).toBe(true);
    expect(restored.localBase()?.ownerId).toBe('p1');
  });
});
