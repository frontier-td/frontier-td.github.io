import { describe, expect, it } from 'vitest';
import { FIXED_DT, Simulation } from './simulation';
import {
  RECEIVER_COST,
  TELEPORT_COOLDOWN,
  TELEPORT_MAX,
  TELEPORT_SMART_COST,
  teleporterCost,
} from './content';
import type { GameRules, ReceiverStructure, TeleporterStructure } from './types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'teleport-test',
    presetName: 'Teleport Test',
    startingCredits: 100000,
    baseHealth: 50000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 987654,
    ...over,
  };
}

function createSim(over: Partial<GameRules> = {}): Simulation {
  const sim = new Simulation(makeRules(over));
  const res = sim.foundBase(-2, -2);
  expect(res.ok, res.reason).toBe(true);
  return sim;
}

function baseCenter(sim: Simulation): { x: number; y: number } {
  const base = sim.getBase();
  return { x: Math.floor(base.x + base.w / 2), y: Math.floor(base.y + base.h / 2) };
}

/** Finds an open buildable cell for a 1×1 structure near the base. */
function findSpot(
  sim: Simulation,
  kind: 'teleporter' | 'receiver',
  skip: Set<string> = new Set(),
  radius = 14,
): { x: number; y: number } {
  const c = baseCenter(sim);
  const candidates: Array<{ x: number; y: number; d: number }> = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = c.x + dx;
      const y = c.y + dy;
      if (skip.has(`${x},${y}`)) continue;
      if (!sim.canPlace(kind, x, y).ok) continue;
      candidates.push({ x, y, d: Math.hypot(dx, dy) });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  if (candidates.length === 0) throw new Error(`No spot found for ${kind}`);
  return { x: candidates[0].x, y: candidates[0].y };
}

function placeReceiver(sim: Simulation, skip: Set<string> = new Set()): ReceiverStructure {
  // Choose a receiver outside the base's immediate ring so arriving enemies still have to march.
  const c = baseCenter(sim);
  let spot: { x: number; y: number } | null = null;
  for (let r = 3; r <= 14 && !spot; r++) {
    for (let dy = -r; dy <= r && !spot; dy++) {
      for (let dx = -r; dx <= r && !spot; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = c.x + dx;
        const y = c.y + dy;
        if (skip.has(`${x},${y}`)) continue;
        if (sim.isBaseAdjacent(x, y)) continue;
        if (!sim.canPlace('receiver', x, y).ok) continue;
        spot = { x, y };
      }
    }
  }
  expect(spot).not.toBeNull();
  const res = sim.placeStructure('receiver', spot!.x, spot!.y);
  expect(res.ok, res.reason).toBe(true);
  skip.add(`${spot!.x},${spot!.y}`);
  return sim.structures.get(res.id!) as ReceiverStructure;
}

function placeTeleporter(sim: Simulation, skip: Set<string> = new Set()): TeleporterStructure {
  const spot = findSpot(sim, 'teleporter', skip);
  const res = sim.placeStructure('teleporter', spot.x, spot.y);
  expect(res.ok, res.reason).toBe(true);
  skip.add(`${spot.x},${spot.y}`);
  return sim.structures.get(res.id!) as TeleporterStructure;
}

describe('teleporter gates and receivers', () => {
  it('escalates every gate by 1.5×, caps the network at 5 and sells for half', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const costs: number[] = [];
    const ids: number[] = [];
    for (let i = 0; i < TELEPORT_MAX; i++) {
      expect(sim.teleporterCount()).toBe(i);
      expect(sim.costFor('teleporter')).toBe(teleporterCost(i));
      const spot = findSpot(sim, 'teleporter', skip);
      const res = sim.placeStructure('teleporter', spot.x, spot.y);
      expect(res.ok, res.reason).toBe(true);
      costs.push(res.cost!);
      ids.push(res.id!);
      skip.add(`${spot.x},${spot.y}`);
    }
    expect(costs).toEqual([320, 480, 720, 1080, 1620]);
    for (let i = 1; i < costs.length; i++) expect(costs[i]).toBe(Math.round(costs[i - 1] * 1.5));
    expect(sim.teleporterCount()).toBe(TELEPORT_MAX);

    // A sixth gate is refused anywhere.
    const c = baseCenter(sim);
    let blocked = 0;
    for (let dy = -14; dy <= 14; dy++) {
      for (let dx = -14; dx <= 14; dx++) {
        const chk = sim.canPlace('teleporter', c.x + dx, c.y + dy);
        if (!chk.ok) {
          expect(chk.reason).toMatch(/limit/i);
          if (chk.reason?.includes('limit')) blocked++;
        }
      }
    }
    expect(blocked).toBeGreaterThan(0);
    expect(sim.placeStructure('teleporter', c.x + 6, c.y + 6).ok).toBe(false);

    // Selling frees a network slot and refunds half the gate's cost.
    const creditsBefore = sim.credits;
    const sold = sim.sellStructure(ids[ids.length - 1]);
    expect(sold.ok).toBe(true);
    expect(sold.refund).toBe(Math.floor(1620 * 0.5));
    expect(sim.credits).toBe(creditsBefore + 810);
    expect(sim.teleporterCount()).toBe(TELEPORT_MAX - 1);
    expect(sim.costFor('teleporter')).toBe(1620);
  });

  it('auto-links gates and receivers and lets a gate pick its default receiver', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const gate = placeTeleporter(sim, skip);
    expect(gate.receiverId).toBeNull();

    const r1 = placeReceiver(sim, skip);
    expect(gate.receiverId).toBe(r1.id);
    expect(sim.receiverCount()).toBe(1);

    // A new receiver is charged the flat receiver price.
    const creditsBefore = sim.credits;
    const r2 = placeReceiver(sim, skip);
    expect(sim.credits).toBe(creditsBefore - RECEIVER_COST);

    // A newly placed gate auto-links to the nearest receiver.
    const g2Spot = findSpot(sim, 'teleporter', skip);
    const g2Res = sim.placeStructure('teleporter', g2Spot.x, g2Spot.y);
    expect(g2Res.ok, g2Res.reason).toBe(true);
    const g2 = sim.structures.get(g2Res.id!) as TeleporterStructure;
    const d1 = Math.hypot(r1.x - g2Spot.x, r1.y - g2Spot.y);
    const d2 = Math.hypot(r2.x - g2Spot.x, r2.y - g2Spot.y);
    expect(g2.receiverId).toBe(d2 < d1 ? r2.id : r1.id);

    // Manual re-link and unlinking.
    expect(sim.setTeleportReceiver(gate.id, r2.id).ok).toBe(true);
    expect(gate.receiverId).toBe(r2.id);
    expect(sim.setTeleportReceiver(gate.id, 99999).ok).toBe(false);
    expect(sim.setTeleportReceiver(gate.id, null).ok).toBe(true);
    expect(gate.receiverId).toBeNull();
  });

  it('requires receivers to keep a route to the base and blocks walls/terrain that would cut them off', () => {
    const sim = createSim();
    const c = baseCenter(sim);
    const base = sim.getBase();
    // Find an open cell (not near the base) whose four orthogonal neighbours can hold walls.
    let found: { x: number; y: number } | null = null;
    outer: for (let r = 5; r <= 11 && !found; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = c.x + dx;
          const y = c.y + dy;
          if (x >= base.x - 1 && x <= base.x + base.w && y >= base.y - 1 && y <= base.y + base.h) continue;
          if (!sim.canPlace('receiver', x, y).ok) continue;
          const neighbours = [
            { x: x + 1, y },
            { x: x - 1, y },
            { x, y: y + 1 },
            { x, y: y - 1 },
          ];
          if (neighbours.every((n) => sim.canPlace('wall', n.x, n.y).ok)) {
            found = { x, y };
            break outer;
          }
        }
      }
    }
    expect(found).not.toBeNull();
    const cell = found!;
    const recRes = sim.placeStructure('receiver', cell.x, cell.y);
    expect(recRes.ok, recRes.reason).toBe(true);
    const neighbours = [
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
    ];
    // Three walls can close around the receiver; the fourth would sever its access to the base.
    for (let i = 0; i < 3; i++) {
      const w = sim.placeStructure('wall', neighbours[i].x, neighbours[i].y);
      expect(w.ok, w.reason).toBe(true);
    }
    const blockingWall = neighbours[3];
    const deniedWall = sim.canPlace('wall', blockingWall.x, blockingWall.y);
    expect(deniedWall.ok).toBe(false);
    expect(deniedWall.reason).toMatch(/receiver/i);
    // Put a natural lava source next to the blocking cell so terrain connectivity passes and the receiver rule is tested.
    const sx = blockingWall.x + (blockingWall.x - cell.x);
    const sy = blockingWall.y + (blockingWall.y - cell.y);
    const chunk = sim.world.chunkAtCell(sx, sy);
    const li = (sy & 31) * 32 + (sx & 31);
    chunk.terrain[li] = 2;
    chunk.biome[li] = 5;
    chunk.version++;
    const deniedTerrain = sim.canPlaceTerrain('lava', blockingWall.x, blockingWall.y);
    expect(deniedTerrain.ok).toBe(false);
    expect(deniedTerrain.reason).toMatch(/receiver/i);
    // The receiver still reports an open base route while one exit remains.
    const rec = sim.structures.get(recRes.id!) as ReceiverStructure;
    expect(sim.cellReachesBase(rec.x, rec.y)).toBe(true);
  });

  it('warps any ground vehicle crossing a gate to its linked receiver and exposes teleport events', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const receiver = placeReceiver(sim, skip);
    const gate = placeTeleporter(sim, skip);

    // A gate can be placed on a chokepoint-like cell and still leaves routes intact.
    expect(sim.routesIntact()).toBe(true);
    expect(sim.computeEnemyRoute('scout', { x: gate.x, y: gate.y }, 777, null)).not.toBeNull();

    const enemy = sim.spawnEnemyAt('scout', gate.x, gate.y);
    expect(enemy).not.toBeNull();
    // freeze it so it stands squarely on the pad before the teleport pass runs.
    enemy!.frozenUntil = sim.time + 100;
    sim.drainEvents();
    sim.update(FIXED_DT);

    expect(enemy!.x).toBeCloseTo(receiver.x + 0.5, 5);
    expect(enemy!.y).toBeCloseTo(receiver.y + 0.5, 5);
    expect(enemy!.teleportReadyAt).toBeGreaterThanOrEqual(sim.time + TELEPORT_COOLDOWN - 1e-6);
    expect(gate.teleports).toBe(1);

    const events = sim.drainEvents();
    const tp = events.find((ev) => ev.type === 'teleport');
    expect(tp).toBeDefined();
    if (tp && tp.type === 'teleport') {
      expect(tp).toMatchObject({
        enemyId: enemy!.id,
        enemyType: 'scout',
        teleporterId: gate.id,
        receiverId: receiver.id,
        fromX: gate.x + 0.5,
        fromY: gate.y + 0.5,
        toX: receiver.x + 0.5,
        toY: receiver.y + 0.5,
      });
    }

    // The enemy keeps marching to the base from the receiver and is not immediately warped again.
    const rx = enemy!.x;
    const ry = enemy!.y;
    enemy!.frozenUntil = 0;
    for (let i = 0; i < 30; i++) sim.update(FIXED_DT);
    expect(Math.hypot(enemy!.x - rx, enemy!.y - ry)).toBeGreaterThan(0.1);
    expect(gate.teleports).toBe(1);
  });

  it('does not teleport aircraft or vehicles without a destination receiver', () => {
    const sim = createSim({ aircraftEnabled: true });
    const skip = new Set<string>();
    const gate = placeTeleporter(sim, skip);
    // Unlinked gate: ground vehicle crosses without being moved.
    const walker = sim.spawnEnemyAt('scout', gate.x, gate.y);
    expect(walker).not.toBeNull();
    walker!.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(gate.teleports ?? 0).toBe(0);
    sim.killEnemy(walker!);

    const receiver = placeReceiver(sim, skip);
    expect(gate.receiverId).toBe(receiver.id);
    // Aircraft flies over the pad without being warped.
    const bomber = sim.spawnEnemyAt('bomber', gate.x, gate.y);
    expect(bomber).not.toBeNull();
    expect(bomber!.air).toBe(true);
    sim.drainEvents();
    sim.update(FIXED_DT);
    const teleported = sim.drainEvents().some((ev) => ev.type === 'teleport');
    expect(teleported).toBe(false);
    expect(Math.hypot(bomber!.x - (receiver.x + 0.5), bomber!.y - (receiver.y + 0.5))).toBeGreaterThan(2);
    expect(gate.teleports ?? 0).toBe(0);
  });

  it('charges a very expensive one-time Smart Routing upgrade and sends vehicle types to different receivers', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const r1 = placeReceiver(sim, skip);
    const r2 = placeReceiver(sim, skip);
    const gate = placeTeleporter(sim, skip);
    expect(gate.receiverId).not.toBeNull();

    // Rules cannot be configured before paying for Smart Routing.
    expect(sim.setTeleportRule(gate.id, 'scout', r2.id).ok).toBe(false);
    expect(gate.rules).toEqual({});

    // Upgrade is expensive, one-time, and rejected without funds.
    const savedCredits = sim.credits;
    sim.credits = TELEPORT_SMART_COST - 1;
    expect(sim.upgradeTeleporter(gate.id).ok).toBe(false);
    expect(sim.upgradeTeleporter(gate.id).reason).toMatch(/Insufficient/i);
    sim.credits = savedCredits;
    const before = sim.credits;
    const up = sim.upgradeTeleporter(gate.id);
    expect(up.ok).toBe(true);
    expect(up.cost).toBe(TELEPORT_SMART_COST);
    expect(sim.credits).toBe(before - TELEPORT_SMART_COST);
    expect(gate.smartRouting).toBe(true);
    expect(gate.totalCost).toBe(teleporterCost(0) + TELEPORT_SMART_COST);
    expect(sim.upgradeTeleporter(gate.id).ok).toBe(false);
    // Selling refunds half of the gate including the routing upgrade.
    expect(sim.sellValue(gate)).toBe(Math.floor(gate.totalCost * 0.5));

    // Default destination + per-vehicle overrides.
    expect(sim.setTeleportReceiver(gate.id, r1.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'scout', r2.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'tank', r1.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'scout', 424242).ok).toBe(false);

    // Scout obeys its rule -> r2.
    const scout = sim.spawnEnemyAt('scout', gate.x, gate.y)!;
    scout.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(scout.x).toBeCloseTo(r2.x + 0.5, 5);
    expect(scout.y).toBeCloseTo(r2.y + 0.5, 5);
    // Remove scout from the pad area so it does not interfere.
    sim.killEnemy(scout);

    // Tank has a rule -> r1.
    const tank = sim.spawnEnemyAt('tank', gate.x, gate.y)!;
    tank.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(tank.x).toBeCloseTo(r1.x + 0.5, 5);
    expect(tank.y).toBeCloseTo(r1.y + 0.5, 5);
    sim.killEnemy(tank);

    // Vehicles with no rule (swarm) fall back to the default receiver.
    const swarm = sim.spawnEnemyAt('swarm', gate.x, gate.y)!;
    swarm.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(swarm.x).toBeCloseTo(r1.x + 0.5, 5);
    sim.killEnemy(swarm);

    // Clearing a rule restores the default route for that vehicle type.
    expect(sim.setTeleportRule(gate.id, 'scout', null).ok).toBe(true);
    expect(gate.rules?.scout).toBeUndefined();
    const scout2 = sim.spawnEnemyAt('scout', gate.x, gate.y)!;
    scout2.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(scout2.x).toBeCloseTo(r1.x + 0.5, 5);
  });

  it('cleans up links and rules when a receiver or gate is sold', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const r1 = placeReceiver(sim, skip);
    const r2 = placeReceiver(sim, skip);
    const gate = placeTeleporter(sim, skip);
    expect(sim.upgradeTeleporter(gate.id).ok).toBe(true);
    expect(sim.setTeleportReceiver(gate.id, r2.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'scout', r2.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'tank', r1.id).ok).toBe(true);
    // Removing r2 falls back to the remaining receiver and drops rules pointing at it.
    const sold = sim.sellStructure(r2.id);
    expect(sold.ok).toBe(true);
    expect(gate.receiverId).toBe(r1.id);
    expect(gate.rules?.scout).toBeUndefined();
    expect(gate.rules?.tank).toBe(r1.id);

    // Removing the last receiver unlinks the gate.
    expect(sim.sellStructure(r1.id).ok).toBe(true);
    expect(gate.receiverId).toBeNull();
    expect(gate.rules?.tank).toBeUndefined();
    // Selling the gate removes it from the world; count drops.
    expect(sim.sellStructure(gate.id).ok).toBe(true);
    expect(sim.structures.has(gate.id)).toBe(false);
    expect(sim.teleporterCount()).toBe(0);
  });

  it('persists gates, receivers, links and smart rules across save/load and keeps teleporting afterwards', () => {
    const sim = createSim();
    const skip = new Set<string>();
    const r1 = placeReceiver(sim, skip);
    const r2 = placeReceiver(sim, skip);
    const gate = placeTeleporter(sim, skip);
    expect(sim.upgradeTeleporter(gate.id).ok).toBe(true);
    expect(sim.setTeleportReceiver(gate.id, r1.id).ok).toBe(true);
    expect(sim.setTeleportRule(gate.id, 'scout', r2.id).ok).toBe(true);
    const scout = sim.spawnEnemyAt('scout', gate.x, gate.y)!;
    scout.frozenUntil = sim.time + 100;
    sim.update(FIXED_DT);
    expect(gate.teleports).toBe(1);

    const snapshot = JSON.parse(JSON.stringify(sim.serialize()));
    const restored = Simulation.fromSerialized(snapshot);
    const rg = restored.structures.get(gate.id) as TeleporterStructure;
    expect(rg.kind).toBe('teleporter');
    expect(rg.receiverId).toBe(r1.id);
    expect(rg.smartRouting).toBe(true);
    expect(rg.rules?.scout).toBe(r2.id);
    expect(rg.teleports).toBe(1);
    expect((restored.structures.get(r2.id) as ReceiverStructure).kind).toBe('receiver');
    expect(restored.teleporterCount()).toBe(1);
    expect(restored.receiverCount()).toBe(2);
    // Pads stay drivable and links resolve after loading.
    const again = restored.spawnEnemyAt('scout', gate.x, gate.y)!;
    again.frozenUntil = restored.time + 100;
    restored.update(FIXED_DT);
    expect(again.x).toBeCloseTo(r2.x + 0.5, 5);
    expect(restored.drainEvents().some((ev) => ev.type === 'teleport')).toBe(true);
  });
});
