import { describe, expect, it } from 'vitest';
import { RemoteController, type RemoteControllerOptions } from './controller';
import { GameRoom, RoomManager } from './authority';
import { PROTOCOL_VERSION, parseClientMessage, parseServerMessage } from './protocol';
import { sanitizeAction } from './actions';
import type { GameTransport } from './transport';
import type { GameRules } from '../sim/types';

function makeRules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'mp-test',
    presetName: 'MP Test',
    startingCredits: 5000,
    baseHealth: 10000,
    totalWaves: 0,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 424242,
    ...over,
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Wires a RemoteController transport directly to a RoomManager room (no sockets). */
function attachController(manager: RoomManager, peerId: string, options: Omit<RemoteControllerOptions, 'transport'>): RemoteController {
  let joined = false;
  const transport: GameTransport = {
    connect() {
      queueMicrotask(() => transport.onOpen?.());
    },
    send(text: string) {
      const raw = JSON.parse(text);
      const message = parseClientMessage(raw);
      if (!joined) {
        if (message?.type !== 'join') return;
        const result = manager.connect(
          {
            id: peerId,
            send: (serverMessage) => queueMicrotask(() => transport.onMessage?.(JSON.stringify(serverMessage))),
          },
          message,
        );
        joined = result.ok;
        if (!result.ok) {
          queueMicrotask(() =>
            transport.onMessage?.(JSON.stringify({ type: 'error', code: result.code ?? 'join_failed', message: result.reason ?? 'join failed', fatal: true })),
          );
        }
        return;
      }
      queueMicrotask(() => manager.handleClientMessage(peerId, raw));
    },
    close() {
      if (joined) manager.disconnect(peerId);
      joined = false;
    },
  };
  manager.registerPeer({
    id: peerId,
    send: (serverMessage) => queueMicrotask(() => transport.onMessage?.(JSON.stringify(serverMessage))),
  });
  return new RemoteController({ ...options, transport });
}

describe('multiplayer protocol & action validation', () => {
  it('parses and sanitises client messages with strict validation', () => {
    expect(parseClientMessage(null)).toBeNull();
    expect(parseClientMessage({ type: 'action', seq: 1, action: { type: 'sellStructure', id: -3 } })).toBeNull();
    expect(parseClientMessage({ type: 'action', seq: -1, action: { type: 'startWave' } })).toBeNull();
    const sell = parseClientMessage({ type: 'action', seq: 4, action: { type: 'sellStructure', id: 12, extra: 'ignored' } });
    expect(sell).toEqual({ type: 'action', seq: 4, action: { type: 'sellStructure', id: 12 } });
    expect(sanitizeAction({ type: 'placeStructure', kind: 'bogus', x: 1, y: 2 })).toBeNull();
    expect(sanitizeAction({ type: 'placeStructure', kind: 'turret', x: 1, y: 2, config: { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' } })).toMatchObject({ type: 'placeStructure', kind: 'turret', x: 1, y: 2 });
    expect(sanitizeAction({ type: 'placeDefense', defenseType: 'plasma', x: 1, y: 2 })).toBeNull();
    expect(sanitizeAction({ type: 'removeTerrain', x: 5, y: 6, extra: 'ignored' })).toEqual({ type: 'removeTerrain', x: 5, y: 6 });
    expect(sanitizeAction({ type: 'removeTerrain', x: '5', y: 6 })).toBeNull();
    expect(sanitizeAction({ type: 'upgradeTurret', id: 2, stat: 'not-a-stat' })).toBeNull();
    expect(sanitizeAction({ type: 'setFocus', enemyId: 3, mode: 'autonomous', componentId: null })).toBeNull();
    expect(sanitizeAction({ type: 'setFocus', enemyId: 3, mode: 'exclusive', componentId: 'core' })).toEqual({ type: 'setFocus', enemyId: 3, mode: 'exclusive', componentId: 'core' });
    expect(sanitizeAction({ type: 'foundBase', x: 1e9, y: 0 })).toBeNull();
    expect(sanitizeAction({ type: 'exploreFurther', junk: true })).toEqual({ type: 'exploreFurther' });
    // Ready-up messages validate strictly at the protocol boundary.
    expect(parseClientMessage({ type: 'setReady', ready: true })).toEqual({ type: 'setReady', ready: true });
    expect(parseClientMessage({ type: 'setReady', ready: false, extra: 'ignored' })).toEqual({ type: 'setReady', ready: false });
    expect(parseClientMessage({ type: 'setReady', ready: 'yes' })).toBeNull();
    expect(parseClientMessage({ type: 'setReady' })).toBeNull();
    // Teleporter network and miner actions validate strictly at the network boundary.
    expect(sanitizeAction({ type: 'placeStructure', kind: 'teleporter', x: 2, y: 3 })).toEqual({ type: 'placeStructure', kind: 'teleporter', x: 2, y: 3 });
    expect(sanitizeAction({ type: 'placeStructure', kind: 'receiver', x: -2, y: 3 })).toEqual({ type: 'placeStructure', kind: 'receiver', x: -2, y: 3 });
    expect(sanitizeAction({ type: 'placeStructure', kind: 'miner', x: 9, y: 4 })).toEqual({ type: 'placeStructure', kind: 'miner', x: 9, y: 4 });
    expect(sanitizeAction({ type: 'upgradeMiner', id: 7 })).toEqual({ type: 'upgradeMiner', id: 7 });
    expect(sanitizeAction({ type: 'upgradeMiner', id: -1 })).toBeNull();
    expect(sanitizeAction({ type: 'upgradeTeleporter', id: 7 })).toEqual({ type: 'upgradeTeleporter', id: 7 });
    expect(sanitizeAction({ type: 'setTeleportReceiver', id: 7, receiverId: 9 })).toEqual({ type: 'setTeleportReceiver', id: 7, receiverId: 9 });
    expect(sanitizeAction({ type: 'setTeleportReceiver', id: 7, receiverId: null })).toEqual({ type: 'setTeleportReceiver', id: 7, receiverId: null });
    expect(sanitizeAction({ type: 'setTeleportReceiver', id: 7, receiverId: -3 })).toBeNull();
    expect(sanitizeAction({ type: 'setTeleportRule', id: 7, enemyType: 'scout', receiverId: 9 })).toEqual({ type: 'setTeleportRule', id: 7, enemyType: 'scout', receiverId: 9 });
    expect(sanitizeAction({ type: 'setTeleportRule', id: 7, enemyType: 'scout', receiverId: null })).toEqual({ type: 'setTeleportRule', id: 7, enemyType: 'scout', receiverId: null });
    expect(sanitizeAction({ type: 'setTeleportRule', id: 7, enemyType: '   ', receiverId: 9 })).toBeNull();
    expect(sanitizeAction({ type: 'setTeleportRule', id: 7, enemyType: 'scout', receiverId: 'nine' })).toBeNull();
  });

  it('round-trips join/state messages through the protocol parsers', () => {
    const rules = makeRules();
    const join = parseClientMessage({
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules, name: 'Room' },
      player: { name: '  Host  ' },
    });
    expect(join).toMatchObject({ type: 'join', version: PROTOCOL_VERSION, player: { name: 'Host' }, create: { rules: { presetId: 'mp-test' } } });
    const welcome = parseServerMessage({ type: 'welcome', version: PROTOCOL_VERSION, roomId: 'ABC12', playerId: 'p1', rules, players: [{ id: 'p1', name: 'Host', host: true }], snapshotRateHz: 20 });
    expect(welcome).toMatchObject({ type: 'welcome', roomId: 'ABC12', playerId: 'p1' });
    expect(parseServerMessage({ type: 'state', tick: 1, time: 0.1, status: 'playing', snapshot: { version: 2 }, events: [] })).toMatchObject({ type: 'state', tick: 1 });
    expect(parseServerMessage({ type: 'state', tick: 1, time: 0.1, status: 'weird', snapshot: null, events: [] })).toBeNull();
    expect(parseServerMessage({ type: 'error', code: 'x', message: 'boom', fatal: true })).toEqual({ type: 'error', code: 'x', message: 'boom', fatal: true });
  });
});

describe('authoritative rooms and remote client mode', () => {
  it('creates/joins rooms, validates join failures and tracks host + players', () => {
    const manager = new RoomManager({ snapshotRateHz: 20, now: () => 1000 });
    const messages: unknown[] = [];
    const peer = { id: 'peer1', send: (m: unknown) => messages.push(m) };
    const rules = makeRules();
    expect(manager.connect(peer, { type: 'join', version: PROTOCOL_VERSION }).ok).toBe(false);
    expect(manager.connect(peer, { type: 'join', version: 999, roomId: 'NOPE' })).toMatchObject({ ok: false, code: 'version_mismatch' });
    expect(manager.connect(peer, { type: 'join', version: PROTOCOL_VERSION, roomId: 'NOPE' })).toMatchObject({ ok: false, code: 'room_not_found' });
    const created = manager.connect(peer, { type: 'join', version: PROTOCOL_VERSION, create: { rules }, player: { name: 'Host' } });
    expect(created.ok).toBe(true);
    const room = created.room!;
    expect(room.id).toMatch(/^[A-Z0-9]{5}$/);
    expect(room.players.get('peer1')).toMatchObject({ name: 'Host', host: true });
    expect(messages.some((m) => (m as { type: string }).type === 'welcome')).toBe(true);
    // Rooms open in the pre-game lobby: no simulation state is streamed until the host starts.
    expect(messages.some((m) => (m as { type: string }).type === 'lobby')).toBe(true);
    expect(messages.some((m) => (m as { type: string }).type === 'state')).toBe(false);
    expect(room.phase).toBe('lobby');
    // Duplicate join on same peer is refused.
    expect(manager.connect(peer, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id }).ok).toBe(false);
    // Second peer joins the same lobby and receives host/player info.
    const secondMessages: unknown[] = [];
    const second = manager.connect({ id: 'peer2', send: (m) => secondMessages.push(m) }, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'Wingman' } });
    expect(second.ok).toBe(true);
    expect(room.players.size).toBe(2);
    const welcome2 = secondMessages.find((m) => (m as { type: string }).type === 'welcome') as { players: Array<{ name: string; host?: boolean }>; phase: string };
    expect(welcome2.phase).toBe('lobby');
    expect(welcome2.players.map((p) => p.name)).toEqual(expect.arrayContaining(['Host', 'Wingman']));
    expect(manager.roomOf('peer2')).toBe(room);
    // A late join after the host starts is refused because the shared match is in progress.
    room.setReadyFrom('peer2', true);
    room.handleClientMessage('peer1', { type: 'startGame' });
    expect(room.phase).toBe('playing');
    expect(messages.some((m) => (m as { type: string }).type === 'state')).toBe(true);
    expect(manager.connect({ id: 'peer3', send: () => undefined }, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id }).ok).toBe(false);
    // Disconnect removes the peer; empty rooms expire after their TTL.
    manager.disconnect('peer2');
    expect(room.players.size).toBe(1);
    manager.disconnect('peer1');
    expect(room.players.size).toBe(0);
    manager.tickAll(16);
    expect(manager.rooms.has(room.id)).toBe(true);
    const late = new RoomManager({ emptyRoomTtlMs: 0, now: () => 1000 });
    const p = { id: 'p', send: () => undefined };
    const r = late.connect(p, { type: 'join', version: PROTOCOL_VERSION, create: { rules } }).room!;
    late.disconnect('p');
    late.tickAll(16);
    expect(late.rooms.has(r.id)).toBe(false);
  });

  it('remote client renders server state only, applies actions via the server, and reconciles rejected predictions', async () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const rules = makeRules();
    const host = attachController(manager, 'p1', { rules, network: { url: 'memory://test', createRules: rules, playerName: 'Host' } });
    expect(host.mode).toBe('client');
    expect(host.local).toBe(false);
    await flush();
    expect(host.connection()?.status).toBe('connected');
    expect(host.connection()?.roomId).toBeTruthy();
    const roomId = host.connection()!.roomId!;
    expect(host.connection()?.playerId).toBe('p1');
    expect(host.connection()?.players).toHaveLength(1);
    expect(host.sim.deploying).toBe(true);

    // Second client joins the same authoritative room.
    const guest = attachController(manager, 'p2', { rules, network: { url: 'memory://test', roomId, playerName: 'Guest' } });
    await flush();
    expect(guest.connection()?.status).toBe('connected');
    expect(guest.connection()?.roomId).toBe(roomId);
    expect(guest.connection()?.players).toHaveLength(2);
    expect(guest.sim.deploying).toBe(true);
    expect(host.connection()?.phase).toBe('lobby');
    expect(guest.connection()?.phase).toBe('lobby');

    // Host starts the match from the lobby once the guest is ready; both sides transition to the authoritative simulation.
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('lobby'); // blocked while the guest is not ready
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.players.find((p) => p.id === 'p2')?.ready).toBe(true);
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('playing');
    expect(guest.connection()?.phase).toBe('playing');

    // Client time never advances locally.
    const timeBefore = guest.sim.time;
    guest.advance(1);
    expect(guest.sim.time).toBe(timeBefore);

    // Simultaneous conflicting base deployments: server accepts the first and rejects the second.
    const rejected: Array<{ action: string; reason?: string }> = [];
    guest.setRejectHandler((action, result) => rejected.push({ action: action.type, reason: result.reason }));
    const hostPrediction = host.dispatch({ type: 'foundBase', x: -2, y: -2 });
    const guestPrediction = guest.dispatch({ type: 'foundBase', x: -6, y: -6 });
    expect(hostPrediction.ok).toBe(true);
    expect(guestPrediction.ok).toBe(true);
    await flush();
    expect(host.sim.deploying).toBe(false);
    expect(guest.sim.deploying).toBe(false);
    expect(host.sim.getBase()).toMatchObject({ x: -2, y: -2 });
    // Guest prediction was overwritten by the server's authoritative snapshot.
    expect(guest.sim.getBase()).toMatchObject({ x: -2, y: -2 });
    expect(rejected).toHaveLength(1);
    expect(rejected[0].action).toBe('foundBase');
    expect(rejected[0].reason).toMatch(/base/i);

    // Guest places a turret: action travels to the server, both clients' state shows it.
    const placed = guest.dispatch({
      type: 'placeStructure',
      kind: 'turret',
      x: 2,
      y: 0,
      config: { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' },
    });
    expect(placed.ok).toBe(true);
    await flush();
    const hostStructures = [...host.sim.structures.values()].filter((s) => s.kind === 'turret');
    const guestStructures = [...guest.sim.structures.values()].filter((s) => s.kind === 'turret');
    expect(hostStructures).toHaveLength(1);
    expect(guestStructures).toHaveLength(1);
    expect(hostStructures[0].id).toBe(guestStructures[0].id);
    expect(host.sim.credits).toBe(guest.sim.credits);
    const turretId = guestStructures[0].id;
    // Guest receives authoritative events through drainEvents().
    const guestEvents = guest.drainEvents();
    expect(guestEvents.some((ev) => ev.type === 'place' && ev.kind === 'turret')).toBe(true);

    // Upgrading via action syncs both sides.
    const upgrade = host.dispatch({ type: 'upgradeTurret', id: turretId, stat: 'damage' });
    expect(upgrade.ok).toBe(true);
    await flush();
    const gTurret = guest.sim.structures.get(turretId);
    expect(gTurret?.kind === 'turret' && gTurret.upgrades.damage).toBe(1);

    // Server ticks advance authoritative time and stream snapshots; clients only mirror them.
    const beforeTick = guest.sim.time;
    host.dispatch({ type: 'startWave' });
    await flush();
    expect(guest.sim.waveActive).toBe(true);
    for (let i = 0; i < 12; i++) manager.tickAll(50);
    await flush();
    expect(host.sim.time).toBeGreaterThan(beforeTick);
    expect(guest.sim.time).toBeGreaterThan(beforeTick);
    expect(host.sim.time).toBeCloseTo(guest.sim.time, 5);

    // Client serialize() has no local save authority.
    expect(guest.serialize()).toBeNull();

    guest.dispose();
    host.dispose();
    await flush();
    const room = manager.rooms.get(roomId);
    expect(room).toBeDefined();
    expect(room!.players.size).toBe(0);
  });

  it('replicates miners and teleporter network configuration through authoritative actions', async () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const rules = makeRules();
    const host = attachController(manager, 'p9', { rules, network: { url: 'memory://test', createRules: rules, playerName: 'Host' } });
    await flush();
    const roomId = host.connection()!.roomId!;
    const guest = attachController(manager, 'p10', { rules, network: { url: 'memory://test', roomId, playerName: 'Guest' } });
    await flush();
    expect(guest.connection()?.status).toBe('connected');
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();
    const sim = host.sim;

    // Miner on an explored deposit cell (force the origin chunks so starter deposits are registered).
    for (let cy = -1; cy <= 0; cy++) for (let cx = -1; cx <= 0; cx++) sim.world.getChunk(cx, cy);
    let depCell: { x: number; y: number } | null = null;
    outerDep: for (const dep of sim.world.deposits.values()) {
      for (const c of dep.cells) {
        if (!sim.world.isExplored(c.x, c.y)) continue;
        if (!sim.canPlace('miner', c.x, c.y).ok) continue;
        depCell = { x: c.x, y: c.y };
        break outerDep;
      }
    }
    expect(depCell).not.toBeNull();
    const minerRes = host.dispatch({ type: 'placeStructure', kind: 'miner', x: depCell!.x, y: depCell!.y });
    expect(minerRes.ok, minerRes.reason).toBe(true);
    await flush();
    expect(guest.sim.structures.get(minerRes.id!)?.kind).toBe('miner');

    // Receiver outside the base ring + teleporter gate.
    const baseC = Math.floor((sim.getBase().x + sim.getBase().w / 2));
    const baseCy = Math.floor((sim.getBase().y + sim.getBase().h / 2));
    let recCell: { x: number; y: number } | null = null;
    let tpCell: { x: number; y: number } | null = null;
    for (let r = 3; r <= 12 && !recCell; r++) {
      for (let dy = -r; dy <= r && !recCell; dy++) {
        for (let dx = -r; dx <= r && !recCell; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = baseC + dx;
          const y = baseCy + dy;
          if (!sim.canPlace('receiver', x, y).ok) continue;
          recCell = { x, y };
          tpCell = null;
          for (let ty = -r; ty <= r && !tpCell; ty++) {
            for (let tx = -r; tx <= r && !tpCell; tx++) {
              if (Math.max(Math.abs(tx), Math.abs(ty)) !== r) continue;
              const px = baseC + tx;
              const py = baseCy + ty;
              if (px === x && py === y) continue;
              if (sim.canPlace('teleporter', px, py).ok) tpCell = { x: px, y: py };
            }
          }
          if (!tpCell) recCell = null;
        }
      }
    }
    expect(recCell).not.toBeNull();
    expect(tpCell).not.toBeNull();
    const recRes = host.dispatch({ type: 'placeStructure', kind: 'receiver', x: recCell!.x, y: recCell!.y });
    expect(recRes.ok, recRes.reason).toBe(true);
    const tpRes = host.dispatch({ type: 'placeStructure', kind: 'teleporter', x: tpCell!.x, y: tpCell!.y });
    expect(tpRes.ok, tpRes.reason).toBe(true);
    await flush();
    expect(guest.sim.structures.get(recRes.id!)?.kind).toBe('receiver');
    const gTp = guest.sim.structures.get(tpRes.id!);
    expect(gTp?.kind).toBe('teleporter');
    if (gTp?.kind === 'teleporter') expect(gTp.receiverId).toBe(recRes.id);

    // Guest upgrades the miner; both sides agree.
    expect(guest.dispatch({ type: 'upgradeMiner', id: minerRes.id! }).ok).toBe(true);
    await flush();
    expect(host.sim.structures.get(minerRes.id!)).toMatchObject({ kind: 'miner', level: 1 });
    expect(guest.sim.structures.get(minerRes.id!)).toMatchObject({ kind: 'miner', level: 1 });

    // Safe rules must be paid for; after the upgrade the smart rule replicates.
    expect(guest.dispatch({ type: 'setTeleportRule', id: tpRes.id!, enemyType: 'scout', receiverId: recRes.id! }).ok).toBe(false);
    expect(guest.dispatch({ type: 'upgradeTeleporter', id: tpRes.id! }).ok).toBe(true);
    expect(guest.dispatch({ type: 'setTeleportReceiver', id: tpRes.id!, receiverId: recRes.id! }).ok).toBe(true);
    expect(guest.dispatch({ type: 'setTeleportRule', id: tpRes.id!, enemyType: 'scout', receiverId: recRes.id! }).ok).toBe(true);
    expect(guest.dispatch({ type: 'setTeleportRule', id: tpRes.id!, enemyType: 'tank', receiverId: null }).ok).toBe(true);
    await flush();
    for (const c of [host, guest]) {
      const tp = c.sim.structures.get(tpRes.id!);
      expect(tp).toMatchObject({ kind: 'teleporter', smartRouting: true, receiverId: recRes.id });
      if (tp?.kind === 'teleporter') expect(tp.rules?.scout).toBe(recRes.id);
    }
    expect(host.sim.credits).toBeCloseTo(guest.sim.credits, 5);

    // Server ticks keep passive miner income synchronized.
    for (let i = 0; i < 80; i++) manager.tickAll(50);
    await flush();
    const hostMiner = host.sim.structures.get(minerRes.id!);
    const guestMiner = guest.sim.structures.get(minerRes.id!);
    expect(hostMiner?.kind === 'miner' && (hostMiner.extracted ?? 0)).toBeGreaterThan(0);
    expect(guestMiner?.kind === 'miner' && guestMiner.extracted).toBe(hostMiner?.kind === 'miner' ? hostMiner.extracted : -1);
    expect(guest.sim.credits).toBeCloseTo(host.sim.credits, 5);

    guest.dispose();
    host.dispose();
  });

  it('reports join failures and disconnects to the client connection state', async () => {
    const manager = new RoomManager();
    const rules = makeRules();
    const bad = attachController(manager, 'p1', { rules, network: { url: 'memory://test', roomId: 'GHOST' } });
    await flush();
    expect(bad.connection()?.status).toBe('error');
    expect(bad.connection()?.error).toMatch(/No room|not found/i);
    expect(bad.dispatch({ type: 'startWave' }).ok).toBe(false);
    bad.dispose();

    // Disconnect after joining transitions status and surfaces an error.
    const manager2 = new RoomManager();
    const host = attachController(manager2, 'p1', { rules, network: { url: 'memory://test', createRules: rules } });
    await flush();
    expect(host.connection()?.status).toBe('connected');
    const roomId = host.connection()!.roomId!;
    manager2.disconnect('p1');
    manager2.rooms.get(roomId)?.sendError('p1', 'test', 'kicked'); // no-op: peer already gone
    host.dispose();
  });
});

describe('GameRoom runtime', () => {
  it('ticks only active matches, broadcasts events, and ignores empty rooms', async () => {
    const rules = makeRules();
    const room = new GameRoom('ROOM1', rules, { snapshotRateHz: 10 });
    const messages: unknown[] = [];
    const peer = { id: 'a', name: 'A', send: (m: unknown) => messages.push(m) };
    room.addPlayer(peer);
    // A lobby room does not tick the simulation; the host starts the match explicitly.
    room.tick(100);
    expect(room.sim.time).toBe(0);
    room.handleClientMessage('a', { type: 'startGame' });
    expect(room.phase).toBe('playing');
    // Before base deployment time does not advance.
    room.tick(100);
    expect(room.sim.time).toBe(0);
    const found = room.applyActionFrom('a', 1, { type: 'foundBase', x: -2, y: -2 });
    expect(found.ok).toBe(true);
    room.tick(50);
    expect(room.sim.time).toBeGreaterThan(0);
    messages.length = 0;
    room.tick(100);
    const stateMessages = messages.filter((m) => (m as { type?: string }).type === 'state') as Array<{ snapshot: { structures: Array<{ kind: string }> } }>;
    expect(stateMessages.length).toBeGreaterThanOrEqual(1);
    expect(stateMessages[stateMessages.length - 1].snapshot.structures.some((s) => s.kind === 'base')).toBe(true);
    // Invalid/malformed messages get errors, not crashes.
    room.handleClientMessage('a', { type: 'ping', t: 5 });
    expect(messages.some((m) => (m as { type: string }).type === 'pong')).toBe(true);
    room.removePlayer('a');
    const timeAfterLeave = room.sim.time;
    room.tick(100);
    expect(room.sim.time).toBe(timeAfterLeave);
  });
});
