import { describe, expect, it } from 'vitest';
import { GameRoom, RoomManager } from './authority';
import { RemoteController, type RemoteControllerOptions } from './controller';
import {
  ALL_PERMISSIONS,
  DEFAULT_PLAYER_PERMISSIONS,
  LOBBY_LIMITS,
  PRESET_AVATARS,
  PRESET_CHAT_MESSAGES,
  PROTOCOL_VERSION,
  applyLobbySettingsInput,
  applyServerConfigInput,
  createDefaultPlayerCard,
  createDefaultServerConfig,
  createLobbySettings,
  normalizeServerConfig,
  normalizeServerUrl,
  parseClientMessage,
  parseServerMessage,
  sanitizePermissionMap,
  sanitizePlayerCard,
  sanitizeSpeed,
  type LobbyState,
  type PlayerCardInfo,
  type ServerConfig,
  type ServerMessage,
} from './protocol';
import type { GameTransport } from './transport';
import type { GameRules as Rules } from '../sim/types';

function rules(over: Partial<Rules> = {}): Rules {
  return {
    presetId: 'lobby-test',
    presetName: 'Lobby Test',
    startingCredits: 900,
    baseHealth: 2600,
    totalWaves: 15,
    aircraftEnabled: false,
    enemyScaling: 1.05,
    seed: 12345,
    ...over,
  };
}

function cardFor(name: string, level: number): PlayerCardInfo {
  const base = createDefaultPlayerCard(name);
  return sanitizePlayerCard({ ...base, stats: { ...base.stats, level, totalKills: level * 10, wavesCleared: level * 2, victories: level } });
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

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
          { id: peerId, send: (serverMessage) => queueMicrotask(() => transport.onMessage?.(JSON.stringify(serverMessage))) },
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
  manager.registerPeer({ id: peerId, send: (serverMessage) => queueMicrotask(() => transport.onMessage?.(JSON.stringify(serverMessage))) });
  return new RemoteController({ ...options, transport });
}

describe('lobby protocol helpers', () => {
  it('normalizes server addresses from IP:port, hostnames and URLs', () => {
    expect(normalizeServerUrl('192.168.1.20:8787')).toBe('ws://192.168.1.20:8787');
    expect(normalizeServerUrl('  10.0.0.5:9000  ')).toBe('ws://10.0.0.5:9000');
    expect(normalizeServerUrl('host.local:8787')).toBe('ws://host.local:8787');
    expect(normalizeServerUrl('http://192.168.1.20:8787/')).toBe('ws://192.168.1.20:8787');
    expect(normalizeServerUrl('https://play.example.com')).toBe('wss://play.example.com');
    expect(normalizeServerUrl('ws://localhost:8787/ws')).toBe('ws://localhost:8787/ws');
    expect(normalizeServerUrl('wss://example.com/custom')).toBe('wss://example.com/custom');
    expect(normalizeServerUrl('')).toBeNull();
    expect(normalizeServerUrl('not a url')).toBeNull();
    expect(normalizeServerUrl('ftp://example.com')).toBeNull();
    expect(normalizeServerUrl('host:99999')).toBeNull();
  });

  it('sanitizes player cards: username, preset/uploaded avatar, accent, tagline and stats', () => {
    const clean = sanitizePlayerCard({
      username: '  Commander\u0000  Nova  ',
      avatar: 'pilot',
      accent: '#FFAA00',
      tagline: '  Wall engineer\n & lava fan  ',
      stats: { level: 12.9, maxWave: 40, totalKills: 500, victories: 3, achievements: 5, wavesCleared: -4 },
    });
    expect(clean.username).toBe('Commander Nova');
    expect(clean.avatar).toBe('pilot');
    expect(clean.accent).toBe('#ffaa00');
    expect(clean.tagline).toBe('Wall engineer & lava fan');
    expect(clean.stats).toMatchObject({ level: 12, maxWave: 40, totalKills: 500, victories: 3, achievements: 5, wavesCleared: 0 });
    // Unknown avatars/URLs fall back to the default preset; valid bounded image thumbnails survive.
    for (const bad of ['hacker', 'javascript:alert(1)', 'https://evil.example/x.png', 'data:text/html;base64,AAAA', 'data:image/svg+xml;base64,AAAA']) {
      expect(sanitizePlayerCard({ username: 'X', avatar: bad }).avatar).toBe('default');
    }
    const img = `data:image/png;base64,${'A'.repeat(64)}`;
    expect(sanitizePlayerCard({ username: 'X', avatar: img }).avatar).toBe(img);
    expect(sanitizePlayerCard({ username: 'X', avatar: `data:image/png;base64,${'A'.repeat(LOBBY_LIMITS.avatarDataUrlMax)}` }).avatar).toBe('default');
    // Overlong values are bounded and missing fields get safe defaults.
    const long = sanitizePlayerCard({ username: 'N'.repeat(80), tagline: 'T'.repeat(200), accent: 'red' });
    expect(long.username.length).toBe(LOBBY_LIMITS.usernameMax);
    expect(long.tagline.length).toBe(LOBBY_LIMITS.taglineMax);
    expect(long.accent).toBe('#879d55');
    expect(long.stats.level).toBe(0);
    expect(PRESET_AVATARS.length).toBeGreaterThan(4);
  });

  it('applies host lobby settings with clamping, mod sanitization and revision increments', () => {
    const base = createLobbySettings('ABC12', rules(), { name: 'Starting Lobby' });
    expect(base).toMatchObject({ name: 'Starting Lobby', minLevel: 0, maxPlayers: 8, enabledMods: [], revision: 1 });
    const patched = applyLobbySettingsInput(base, {
      name: '  Night Shift  ',
      rules: { startingCredits: 999999, baseHealth: 50, totalWaves: 99, enemyScaling: 9, aircraftEnabled: true, seed: 777 },
      enabledMods: ['community:alpha', 'community:alpha', 'bad id!', 'custom:tower-1'],
      minLevel: 5000,
      maxPlayers: 99,
    });
    expect(patched.name).toBe('Night Shift');
    expect(patched.rules.startingCredits).toBe(5000); // clamped to CUSTOM_LIMITS
    expect(patched.rules.baseHealth).toBe(500); // clamped to minimum
    expect(patched.rules.totalWaves).toBe(50); // clamped to max
    expect(patched.rules.enemyScaling).toBe(1.5); // clamped to max
    expect(patched.rules.aircraftEnabled).toBe(true);
    expect(patched.rules.seed).toBe(777);
    expect(patched.enabledMods).toEqual(['community:alpha', 'custom:tower-1']);
    expect(patched.minLevel).toBe(LOBBY_LIMITS.minLevelMax);
    expect(patched.maxPlayers).toBe(LOBBY_LIMITS.maxPlayersMax);
    expect(patched.revision).toBe(base.revision + 1);
    // Malformed patches do not crash and preserve previous values.
    const unchanged = applyLobbySettingsInput(patched, null);
    expect(unchanged.name).toBe('Night Shift');
    expect(unchanged.minLevel).toBe(patched.minLevel);
    expect(unchanged.revision).toBe(patched.revision + 1);
  });

  it('parses lobby chat, card updates, settings patches and start messages strictly', () => {
    expect(parseClientMessage({ type: 'lobbyChat', text: '  hello lobby  ', kind: 'preset' })).toEqual({ type: 'lobbyChat', text: 'hello lobby', kind: 'preset' });
    expect(parseClientMessage({ type: 'lobbyChat', text: '   ' })).toBeNull();
    expect(parseClientMessage({ type: 'lobbyChat', text: 'x'.repeat(500) })).toMatchObject({ text: 'x'.repeat(LOBBY_LIMITS.chatMax), kind: 'text' });
    expect(parseClientMessage({ type: 'updateLobby', settings: 'nope' })).toBeNull();
    expect(parseClientMessage({ type: 'updateLobby', settings: { name: 'X', maxPlayers: 4 } })).toMatchObject({ type: 'updateLobby', settings: { name: 'X', maxPlayers: 4 } });
    expect(parseClientMessage({ type: 'updateCard', card: { username: 'Nova', avatar: 'raider', accent: '#ffb648', tagline: 'hi', stats: { level: 3 } } })).toMatchObject({
      type: 'updateCard',
      card: { username: 'Nova', avatar: 'raider', accent: '#ffb648', stats: { level: 3 } },
    });
    expect(parseClientMessage({ type: 'updateCard', card: null })).toBeNull();
    expect(parseClientMessage({ type: 'startGame' })).toEqual({ type: 'startGame' });
    const welcome = parseServerMessage({
      type: 'welcome',
      version: PROTOCOL_VERSION,
      roomId: 'ROOM1',
      playerId: 'p1',
      phase: 'lobby',
      rules: rules(),
      players: [{ id: 'p1', name: 'Host', host: true, card: cardFor('Host', 2) }],
      lobby: {
        id: 'ROOM1',
        name: 'Test',
        hostId: 'p1',
        phase: 'lobby',
        settings: { name: 'Test', rules: rules(), enabledMods: ['community:alpha'], minLevel: 1, maxPlayers: 4, revision: 2 },
        players: [{ id: 'p1', name: 'Host', host: true, card: cardFor('Host', 2) }],
        chat: [{ id: 'c1', playerId: null, name: '', accent: '#9fb3c8', text: 'Host joined the lobby', kind: 'system', ts: 5 }],
        createdAt: 100,
      },
      snapshotRateHz: 20,
    });
    expect(welcome).toMatchObject({ type: 'welcome', phase: 'lobby', roomId: 'ROOM1', lobby: { settings: { minLevel: 1, maxPlayers: 4 } } });
    if (welcome?.type === 'welcome') expect(welcome.lobby.chat[0].kind).toBe('system');
    const start = parseServerMessage({ type: 'gameStart', rules: rules({ seed: 99 }), lobby: { id: 'ROOM1', name: 'Test', hostId: 'p1', phase: 'playing', settings: { name: 'Test', rules: rules(), enabledMods: [], minLevel: 0, maxPlayers: 8, revision: 3 }, players: [], chat: [], createdAt: 1 } });
    expect(start).toMatchObject({ type: 'gameStart', rules: { seed: 99 }, lobby: { phase: 'playing' } });
  });
});

describe('pre-game lobby authority', () => {
  function setup() {
    const manager = new RoomManager({ snapshotRateHz: 20, now: () => 1000 });
    const hostMsgs: ServerMessage[] = [];
    const guestMsgs: ServerMessage[] = [];
    const hostPeer = { id: 'host', send: (m: ServerMessage) => hostMsgs.push(m) };
    const created = manager.connect(hostPeer, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules(), name: 'Host Lobby', settings: { maxPlayers: 4, minLevel: 0, enabledMods: [] } },
      player: { name: 'Host', card: cardFor('Host', 5) },
    });
    expect(created.ok).toBe(true);
    const room = created.room!;
    return { manager, room, hostPeer, hostMsgs, guestMsgs };
  }

  it('opens rooms in the lobby phase, applies host-only settings and broadcasts lobby updates', () => {
    const { manager, room, hostMsgs } = setup();
    expect(room.phase).toBe('lobby');
    expect(room.settings.name).toBe('Host Lobby');
    const welcome = hostMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>;
    expect(welcome.phase).toBe('lobby');
    expect(welcome.lobby.players[0]).toMatchObject({ name: 'Host', host: true, card: { stats: { level: 5 } } });
    expect(hostMsgs.some((m) => m.type === 'state')).toBe(false);

    // Non-host cannot change settings.
    const guest = manager.connect({ id: 'guest', send: (m) => guestMsgsPush(m) }, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'Guest', card: cardFor('Guest', 3) } });
    expect(guest.ok).toBe(true);
    function guestMsgsPush(_m: ServerMessage) {
      // guest message capture handled by dedicated test below
    }
    const before = room.settings.revision;
    room.handleClientMessage('guest', { type: 'updateLobby', settings: { name: 'Hijacked', minLevel: 99 } });
    expect(room.settings.name).toBe('Host Lobby');
    expect(room.settings.revision).toBe(before);

    // Host applies rules, generation seed, mods, level gate and max players.
    room.handleClientMessage('host', {
      type: 'updateLobby',
      settings: {
        name: 'Night Ops',
        rules: { presetId: 'custom', presetName: 'Custom Rules', startingCredits: 1400, baseHealth: 3200, totalWaves: 22, aircraftEnabled: true, enemyScaling: 1.2, seed: 424242 },
        enabledMods: ['community:alpha', 'custom:beta'],
        minLevel: 3,
        maxPlayers: 3,
      },
    });
    expect(room.settings).toMatchObject({
      name: 'Night Ops',
      enabledMods: ['community:alpha', 'custom:beta'],
      minLevel: 3,
      maxPlayers: 3,
      revision: before + 1,
      rules: { startingCredits: 1400, baseHealth: 3200, totalWaves: 22, aircraftEnabled: true, enemyScaling: 1.2, seed: 424242 },
    });
    const lobbyMsg = [...hostMsgs].reverse().find((m) => m.type === 'lobby') as Extract<ServerMessage, { type: 'lobby' }>;
    expect(lobbyMsg.lobby.settings.name).toBe('Night Ops');
    expect(lobbyMsg.lobby.players.map((p) => p.name)).toEqual(['Host', 'Guest']);
  });

  it('enforces level gating, capacity, auto-join and host migration', () => {
    const { manager, room } = setup();
    room.handleClientMessage('host', { type: 'updateLobby', settings: { minLevel: 5, maxPlayers: 2 } });
    // Too-low level player is refused with a clear level_gate reason.
    const lowMsgs: ServerMessage[] = [];
    const low = manager.connect({ id: 'low', send: (m) => lowMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Rookie', card: cardFor('Rookie', 4) },
    });
    expect(low.ok).toBe(false);
    expect(low.code).toBe('level_gate');
    expect(low.reason).toMatch(/requires level 5\+/);
    expect(room.players.size).toBe(1);

    // Level 5+ joins by room code.
    const kept: ServerMessage[] = [];
    const ok = manager.connect({ id: 'vet', send: (m) => kept.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Veteran', card: cardFor('Veteran', 5) },
    });
    expect(ok.ok).toBe(true);
    expect(room.players.size).toBe(2);
    // Room is full at maxPlayers=2.
    const full = manager.connect({ id: 'extra', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Extra', card: cardFor('Extra', 9) },
    });
    expect(full).toMatchObject({ ok: false, code: 'room_full' });

    // Joining with only IP:port (no room code) auto-joins the first open lobby once a seat is free.
    const room2 = new GameRoom('ROOM2', rules(), { snapshotRateHz: 20 });
    room2.addPlayer({ id: 'h2', name: 'Host2', card: cardFor('Host2', 1), send: () => undefined });
    const openManager = new RoomManager({ snapshotRateHz: 20 });
    openManager.rooms.set('ROOM2', room2);
    const auto = openManager.connect({ id: 'walker', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      player: { name: 'Walker', card: cardFor('Walker', 2) },
    });
    expect(auto.ok).toBe(true);
    expect(auto.room?.id).toBe('ROOM2');
    expect(auto.room?.players.has('walker')).toBe(true);
    // Auto-join also respects level gating and reports it.
    room2.handleClientMessage('h2', { type: 'updateLobby', settings: { minLevel: 10 } });
    const blocked = openManager.connect({ id: 'walker2', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      player: { name: 'Walker2', card: cardFor('Walker2', 2) },
    });
    expect(blocked).toMatchObject({ ok: false, code: 'level_gate' });

    // When the host leaves the lobby the next player becomes host and inherits controls.
    const hostMsgs: ServerMessage[] = [];
    manager.registerPeer({ id: 'vet', send: (m) => hostMsgs.push(m) });
    manager.disconnect('host');
    expect(room.players.size).toBe(1);
    expect(room.lobbyState().hostId).toBe('vet');
    expect(room.players.get('vet')?.host).toBe(true);
    room.handleClientMessage('vet', { type: 'updateLobby', settings: { name: 'Veteran Lobby', maxPlayers: 4 } });
    expect(room.settings.name).toBe('Veteran Lobby');
    expect(room.lobbyState().players[0]).toMatchObject({ name: 'Veteran', host: true });
  });

  it('supports lobby chat (text + presets), player card updates and system notices', () => {
    const { manager, room, hostMsgs } = setup();
    const guestMsgs: ServerMessage[] = [];
    const guest = manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 2) },
    });
    expect(guest.ok).toBe(true);

    // Raw JSON client message through the manager boundary (trimming/length enforcement).
    manager.handleClientMessage('guest', JSON.stringify({ type: 'lobbyChat', text: '  hello from guest  ' }));
    manager.handleClientMessage('host', JSON.stringify({ type: 'lobbyChat', text: PRESET_CHAT_MESSAGES[0], kind: 'preset' }));
    manager.handleClientMessage('guest', JSON.stringify({ type: 'lobbyChat', text: 'x'.repeat(500) }));
    manager.handleClientMessage('guest', JSON.stringify({ type: 'lobbyChat', text: '   ' })); // rejected by parser
    const chat = room.lobbyState().chat;
    const guestHello = chat.find((m) => m.text === 'hello from guest');
    expect(guestHello).toMatchObject({ playerId: 'guest', name: 'Guest', kind: 'text' });
    const preset = chat.find((m) => m.text === PRESET_CHAT_MESSAGES[0]);
    expect(preset).toMatchObject({ playerId: 'host', name: 'Host', kind: 'preset' });
    expect(chat.some((m) => m.kind === 'system' && /Guest joined the lobby/.test(m.text))).toBe(true);
    expect(chat.filter((m) => m.text.startsWith('x')).every((m) => m.text.length === LOBBY_LIMITS.chatMax)).toBe(true);
    const lastLobby = [...guestMsgs].reverse().find((m) => m.type === 'lobby') as Extract<ServerMessage, { type: 'lobby' }>;
    expect(lastLobby.lobby.chat.some((m) => m.text === 'hello from guest')).toBe(true);

    // Player card update: username, avatar, accent, tagline and self-reported stats propagate.
    const updated = sanitizePlayerCard({ username: 'Nova', avatar: 'ranger', accent: '#b388ff', tagline: 'Lava enjoyer', stats: { ...cardFor('Nova', 7).stats } });
    manager.handleClientMessage('guest', JSON.stringify({ type: 'updateCard', card: updated }));
    expect(room.players.get('guest')?.card).toMatchObject({ username: 'Nova', avatar: 'ranger', accent: '#b388ff', tagline: 'Lava enjoyer' });
    expect(room.lobbyState().players.find((p) => p.id === 'guest')?.card.stats.level).toBe(7);
    expect(room.lobbyState().chat.some((m) => m.kind === 'system' && m.text.includes('Guest is now Nova'))).toBe(true);
    const broadcast = [...hostMsgs].reverse().find((m) => m.type === 'lobby') as Extract<ServerMessage, { type: 'lobby' }>;
    expect(broadcast.lobby.players.find((p) => p.id === 'guest')?.name).toBe('Nova');
  });

  it('lets the host start solo or with everyone using final settings, then rejects actions before start and joins after start', () => {
    // Host starts solo with no other players connected.
    const soloManager = new RoomManager({ snapshotRateHz: 20 });
    const soloMsgs: ServerMessage[] = [];
    const created = soloManager.connect({ id: 'solo', send: (m) => soloMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules() },
      player: { name: 'Solo', card: cardFor('Solo', 1) },
    });
    const soloRoom = created.room!;
    // Action before start is rejected.
    const early = soloRoom.applyActionFrom('solo', 1, { type: 'startWave' });
    expect(early.ok).toBe(false);
    expect(early.reason).toMatch(/lobby/i);
    // Settings that are applied in the same ordered stream as startGame are used for the fresh simulation.
    expect(soloRoom.updateLobbyFrom('solo', { rules: { ...rules(), startingCredits: 1600, totalWaves: 7, seed: 555111, aircraftEnabled: true }, enabledMods: ['community:alpha'] })).toBe(true);
    expect(soloRoom.startGameFrom('solo')).toBe(true);
    expect(soloRoom.phase).toBe('playing');
    expect(soloRoom.players.size).toBe(1); // solo start allowed
    expect(soloRoom.sim.rules).toMatchObject({ startingCredits: 1600, totalWaves: 7, seed: 555111, aircraftEnabled: true, enabledMods: ['community:alpha'] });
    expect(soloMsgs.some((m) => m.type === 'gameStart')).toBe(true);
    expect(soloMsgs.some((m) => m.type === 'state')).toBe(true);
    // Base placement works after start; game start message carries the same rules.
    const startMsg = soloMsgs.find((m) => m.type === 'gameStart') as Extract<ServerMessage, { type: 'gameStart' }>;
    expect(startMsg.rules).toMatchObject({ startingCredits: 1600, totalWaves: 7, seed: 555111, enabledMods: ['community:alpha'] });
    expect(soloRoom.applyActionFrom('solo', 2, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);

    // Host + guest start: both get gameStart/state and a late join is refused.
    const { manager, room, hostMsgs, guestMsgs } = setup();
    expect(manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'Guest', card: cardFor('Guest', 2) } }).ok).toBe(true);
    room.handleClientMessage('guest', { type: 'startGame' }); // not host
    expect(room.phase).toBe('lobby');
    room.handleClientMessage('host', { type: 'updateLobby', settings: { rules: { ...rules(), seed: 8888, startingCredits: 1200 }, minLevel: 2, maxPlayers: 2 } });
    // Online non-host players must ready up before the host can start.
    room.handleClientMessage('host', { type: 'startGame' });
    expect(room.phase).toBe('lobby');
    room.handleClientMessage('guest', { type: 'setReady', ready: true });
    expect(room.playerInfos().find((p) => p.id === 'guest')?.ready).toBe(true);
    room.handleClientMessage('host', { type: 'startGame' });
    expect(room.phase).toBe('playing');
    expect(guestMsgs.some((m) => m.type === 'gameStart')).toBe(true);
    const guestStart = guestMsgs.find((m) => m.type === 'gameStart') as Extract<ServerMessage, { type: 'gameStart' }>;
    expect(guestStart.rules).toMatchObject({ seed: 8888, startingCredits: 1200 });
    expect(room.sim.rules).toMatchObject({ seed: 8888, startingCredits: 1200 });
    const late = manager.connect({ id: 'late', send: () => undefined }, { type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'Late', card: cardFor('Late', 9) } });
    expect(late).toMatchObject({ ok: false, code: 'in_progress' });
    expect(hostMsgs.some((m) => m.type === 'state')).toBe(true);
  });

  it('tracks ready-up state, blocks start until online guests are ready, and promotes a new host to ready', () => {
    const { manager, room, hostMsgs, guestMsgs } = setup();
    expect(room.playerInfos().find((p) => p.id === 'host')).toMatchObject({ ready: true });
    expect(room.setReadyFrom('host', false)).toBe(true);
    expect(room.playerInfos().find((p) => p.id === 'host')?.ready).toBe(true);

    const joined = manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 2) },
    });
    expect(joined.ok).toBe(true);
    expect(room.playerInfos().find((p) => p.id === 'guest')?.ready).toBe(false);

    expect(room.startGameFrom('host')).toBe(false);
    expect(hostMsgs.some((m) => m.type === 'error' && m.code === 'not_ready' && /Guest/.test(m.message))).toBe(true);

    room.handleClientMessage('guest', { type: 'setReady', ready: true });
    expect(room.playerInfos().find((p) => p.id === 'guest')?.ready).toBe(true);
    expect(guestMsgs.some((m) => m.type === 'lobby' && m.lobby.players.find((p) => p.id === 'guest')?.ready === true)).toBe(true);
    expect(room.lobbyState().chat.some((c) => c.kind === 'system' && /Guest is ready/.test(c.text))).toBe(true);

    expect(room.setReadyFrom('guest', false)).toBe(true);
    expect(room.startGameFrom('host')).toBe(false);
    expect(room.setReadyFrom('guest', true)).toBe(true);
    expect(room.startGameFrom('host')).toBe(true);
    expect(room.setReadyFrom('guest', false)).toBe(false);
    expect(guestMsgs.some((m) => m.type === 'error' && m.code === 'lobby_closed')).toBe(true);

    room.sim.status = 'defeat';
    expect(room.returnToLobbyFrom('host')).toBe(true);
    expect(room.playerInfos().find((p) => p.id === 'guest')?.ready).toBe(false);
    room.removePlayer('host');
    expect(room.lobbyState().hostId).toBe('guest');
    expect(room.playerInfos().find((p) => p.id === 'guest')).toMatchObject({ host: true, ready: true });
  });
});

describe('remote controller lobby flow', () => {
  it('synchronizes settings, chat, player cards and the game start between host and client', async () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const host = attachController(manager, 'h1', {
      rules: rules(),
      network: { url: 'memory://lobby', createRules: rules(), createSettings: { name: 'Client Test', maxPlayers: 4, minLevel: 0, enabledMods: [] }, playerName: 'HostUser', playerCard: cardFor('HostUser', 6) },
    });
    await flush();
    expect(host.connection()).toMatchObject({ status: 'connected', phase: 'lobby' });
    expect(host.connection()?.lobby?.name).toBe('Client Test');
    const roomId = host.connection()!.roomId!;

    const guest = attachController(manager, 'g1', {
      rules: rules(),
      network: { url: 'memory://lobby', roomId, playerName: 'GuestUser', playerCard: cardFor('GuestUser', 2) },
    });
    await flush();
    expect(guest.connection()).toMatchObject({ status: 'connected', phase: 'lobby' });
    const lobby0 = guest.connection()?.lobby as LobbyState;
    expect(lobby0.players.map((p) => p.name)).toEqual(['HostUser', 'GuestUser']);
    expect(lobby0.players.find((p) => p.id === 'h1')?.host).toBe(true);
    // No gameplay action is accepted before the host starts.
    expect(guest.dispatch({ type: 'startWave' }).ok).toBe(false);

    // Host updates settings; both clients converge on the normalized values.
    expect(host.updateLobbySettings({ name: 'Friday Night', rules: { ...rules(), startingCredits: 1500, seed: 31337, totalWaves: 12 }, enabledMods: ['community:alpha'], minLevel: 2, maxPlayers: 2 })).toBe(true);
    await flush();
    expect(guest.connection()?.lobby?.name).toBe('Friday Night');
    expect(guest.connection()?.lobby?.settings.rules.seed).toBe(31337);
    expect(guest.connection()?.lobby?.settings.enabledMods).toEqual(['community:alpha']);
    expect(host.connection()?.lobby?.settings.rules.startingCredits).toBe(1500);
    // Non-host settings attempts are ignored by the authority and surface an error without disconnecting.
    expect(guest.updateLobbySettings({ name: 'Nope' })).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.name).toBe('Friday Night');
    expect(guest.connection()?.status).toBe('connected');

    // Chat and preset messages.
    expect(guest.sendLobbyChat('Hello from the guest')).toBe(true);
    expect(host.sendLobbyChat(PRESET_CHAT_MESSAGES[1], 'preset')).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.chat.some((m) => m.text === 'Hello from the guest' && m.name === 'GuestUser')).toBe(true);
    expect(guest.connection()?.lobby?.chat.some((m) => m.text === PRESET_CHAT_MESSAGES[1] && m.kind === 'preset' && m.name === 'HostUser')).toBe(true);

    // Guest edits card; host sees the card + stats.
    const newCard = sanitizePlayerCard({ username: 'Field Guest', avatar: 'medic', accent: '#ffb648', tagline: 'Frontline repairs', stats: cardFor('Field Guest', 4).stats });
    expect(guest.updatePlayerCard(newCard)).toBe(true);
    await flush();
    const seen = host.connection()?.lobby?.players.find((p) => p.id === 'g1');
    expect(seen).toMatchObject({ name: 'Field Guest', card: { avatar: 'medic', accent: '#ffb648', tagline: 'Frontline repairs', stats: { level: 4 } } });

    // Only the host can start, and guests must ready up; both transition and receive state.
    expect(guest.startGame()).toBe(true); // sent, rejected by server
    await flush();
    expect(host.startGame()).toBe(true); // sent, rejected by server because the guest is not ready
    await flush();
    expect(host.connection()?.phase).toBe('lobby');
    expect(guest.connection()?.phase).toBe('lobby');
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.players.find((p) => p.id === 'g1')?.ready).toBe(true);
    expect(guest.connection()?.phase).toBe('lobby');
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('playing');
    expect(guest.connection()?.phase).toBe('playing');
    expect(host.connection()?.lobby?.phase).toBe('playing');
    // In-match chat stays available; lobby-only helpers are refused while the game runs.
    expect(host.sendLobbyChat('in match chat is open')).toBe(true);
    await flush();
    expect(guest.connection()?.lobby?.chat.some((m) => m.text === 'in match chat is open')).toBe(true);
    expect(host.updateLobbySettings({ name: 'Nope' })).toBe(false);
    expect(guest.startGame()).toBe(false);
    // Gameplay starts with the host's final rules and works.
    expect(guest.sim.rules).toMatchObject({ startingCredits: 1500, seed: 31337, totalWaves: 12 });
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();
    expect(guest.sim.getBase()).toMatchObject({ x: -2, y: -2 });
    guest.dispose();
    host.dispose();
  });

  it('reports level-gate rejection to a client trying to join a gated lobby', async () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const host = attachController(manager, 'h2', {
      rules: rules(),
      network: { url: 'memory://gate', createRules: rules(), createSettings: { minLevel: 8, maxPlayers: 4 }, playerName: 'Host', playerCard: cardFor('Host', 10) },
    });
    await flush();
    const roomId = host.connection()!.roomId!;
    const low = attachController(manager, 'g2', {
      rules: rules(),
      network: { url: 'memory://gate', roomId, playerName: 'Rookie', playerCard: cardFor('Rookie', 3) },
    });
    await flush();
    expect(low.connection()?.status).toBe('error');
    expect(low.connection()?.error).toMatch(/Level gate.*requires level 8\+/);
    expect(low.connection()?.lobby).toBeNull();
    low.dispose();
    host.dispose();
  });
});

describe('shared game speed, permissions and server admin', () => {
  function setupAdmin(over: { minLevel?: number } = {}) {
    const manager = new RoomManager({ snapshotRateHz: 30, adminPassword: 'secret-admin', now: () => 1000 });
    const hostMsgs: ServerMessage[] = [];
    const guestMsgs: ServerMessage[] = [];
    const adminMsgs: ServerMessage[] = [];
    const created = manager.connect({ id: 'host', send: (m) => hostMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules(), name: 'Speed Room', settings: { maxPlayers: 4, ...(over.minLevel ? { minLevel: over.minLevel } : {}) } },
      player: { name: 'Host', card: cardFor('Host', 3) },
    });
    const room = created.room!;
    const guest = manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 1) },
    });
    expect(guest.ok).toBe(true);
    manager.registerPeer({ id: 'admin', send: (m) => adminMsgs.push(m) });
    const adminSend = (msg: Record<string, unknown>) => {
      const parsed = parseClientMessage(msg);
      expect(parsed).not.toBeNull();
      manager.handleAdminMessage('admin', parsed!);
    };
    return { manager, room, hostMsgs, guestMsgs, adminMsgs, adminSend };
  }

  it('gives the host all permissions and regular players safe defaults', () => {
    const { room } = setupAdmin();
    const infos = room.playerInfos();
    const host = infos.find((p) => p.id === 'host')!;
    const guest = infos.find((p) => p.id === 'guest')!;
    expect(host.permissions).toEqual(ALL_PERMISSIONS);
    expect(guest.permissions).toEqual(DEFAULT_PLAYER_PERMISSIONS);
    expect(room.hasPermission('host', 'startGame')).toBe(true);
    expect(room.hasPermission('guest', 'startGame')).toBe(false);
    // Guest cannot start or edit lobby settings out of the box.
    room.handleClientMessage('guest', { type: 'startGame' });
    expect(room.phase).toBe('lobby');
    room.handleClientMessage('guest', { type: 'updateLobby', settings: { name: 'Nope' } });
    expect(room.settings.name).toBe('Speed Room');
  });

  it('shares game speed: host changes apply to the room; guests need the changeSpeed permission', () => {
    const { room, hostMsgs, guestMsgs } = setupAdmin();
    // Host changes speed in lobby -> settings + broadcast.
    room.handleClientMessage('host', { type: 'setSpeed', speed: 3 });
    expect(room.speed).toBe(3);
    expect(room.settings.speed).toBe(3);
    expect([...guestMsgs].reverse().find((m) => m.type === 'lobby')).toMatchObject({ lobby: { settings: { speed: 3 } } });
    // Guest without permission is refused.
    room.handleClientMessage('guest', { type: 'setSpeed', speed: 2 });
    expect(room.speed).toBe(3);
    expect(guestMsgs.some((m) => m.type === 'error' && m.code === 'no_permission')).toBe(true);
    // Host starts; shared speed drives the authoritative simulation and speed changes broadcast to clients.
    room.setReadyFrom('guest', true);
    room.handleClientMessage('host', { type: 'startGame' });
    expect(room.phase).toBe('playing');
    expect(room.speed).toBe(3);
    expect(room.applyActionFrom('host', 1, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    const t0 = room.sim.time;
    for (let i = 0; i < 60; i++) room.tick(16.67);
    const advancedAt3x = room.sim.time - t0;
    expect(advancedAt3x).toBeGreaterThan(2.6); // ~3 seconds simulated per second at 3×
    expect(advancedAt3x).toBeLessThan(3.4);
    room.handleClientMessage('host', { type: 'setSpeed', speed: 1 });
    expect(room.speed).toBe(1);
    expect(hostMsgs.concat(guestMsgs).some((m) => m.type === 'speed' && m.speed === 1)).toBe(true);
    const t1 = room.sim.time;
    for (let i = 0; i < 60; i++) room.tick(16.67);
    const advancedAt1x = room.sim.time - t1;
    expect(advancedAt1x).toBeGreaterThan(0.85);
    expect(advancedAt1x).toBeLessThan(1.2);
    expect(advancedAt3x).toBeGreaterThan(advancedAt1x * 2.2);
    // Invalid speeds are rejected.
    room.handleClientMessage('host', { type: 'setSpeed', speed: 99 });
    expect(room.speed).toBe(1);
  });

  it('lets an admin log in with the password and manage defaults + per-user permissions', () => {
    // Attach a listener through config change callback on a fresh manager to check persistence callback.
    const persisted: ServerConfig[] = [];
    const manager = new RoomManager({
      snapshotRateHz: 30,
      adminPassword: 'pw-123',
      onConfigChange: (c) => persisted.push(c),
    });
    const adminMsgs2: ServerMessage[] = [];
    manager.registerPeer({ id: 'adm', send: (m) => adminMsgs2.push(m) });
    const sendAdm = (msg: Record<string, unknown>) => manager.handleAdminMessage('adm', parseClientMessage(msg)!);
    // Not logged in yet.
    sendAdm({ type: 'adminUpdateConfig', config: { name: 'Hacked' } });
    expect(manager.getServerConfig().name).toBe('FRONTIER Community Server');
    expect(adminMsgs2.some((m) => m.type === 'error' && m.code === 'admin_required')).toBe(true);
    // Wrong password.
    sendAdm({ type: 'adminLogin', password: 'wrong' });
    expect(adminMsgs2.some((m) => m.type === 'error' && m.code === 'bad_admin_password')).toBe(true);
    expect(manager.adminStateMessage()).toMatchObject({ type: 'adminState', rooms: [] });
    // Empty password config disables admin login entirely.
    const locked = new RoomManager({ adminPassword: '' });
    const lockedMsgs: ServerMessage[] = [];
    locked.registerPeer({ id: 'a', send: (m) => lockedMsgs.push(m) });
    locked.handleAdminMessage('a', { type: 'adminLogin', password: '' });
    expect(lockedMsgs.some((m) => m.type === 'error' && m.code === 'bad_admin_password')).toBe(true);

    // Good password -> adminState with config + rooms.
    sendAdm({ type: 'adminLogin', password: 'pw-123' });
    const stateMsg = adminMsgs2.find((m) => m.type === 'adminState') as Extract<ServerMessage, { type: 'adminState' }>;
    expect(stateMsg).toBeDefined();
    expect(stateMsg.config).toMatchObject({ name: 'FRONTIER Community Server', defaultSpeed: 1 });
    expect(stateMsg.config.defaultPermissions).toEqual(DEFAULT_PLAYER_PERMISSIONS);

    // Admin changes defaults: default speed 2, default changeSpeed + startGame allowed.
    sendAdm({
      type: 'adminUpdateConfig',
      config: { name: 'Night Watch Server', motd: 'Be excellent', defaultSpeed: 2, defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS, startGame: true, changeSpeed: true } },
    });
    expect(manager.getServerConfig()).toMatchObject({
      name: 'Night Watch Server',
      motd: 'Be excellent',
      defaultSpeed: 2,
      defaultPermissions: { startGame: true, editSettings: false, changeSpeed: true, chat: true },
    });
    expect(persisted).toHaveLength(1);
    expect(persisted[0].name).toBe('Night Watch Server');
    expect([...adminMsgs2].reverse().find((m) => m.type === 'adminState')).toMatchObject({ config: { defaultSpeed: 2 } });

    // Per-user override + reset.
    sendAdm({ type: 'adminSetUserPermissions', username: 'Rookie', permissions: { startGame: false, editSettings: false, changeSpeed: false, chat: false } });
    expect(manager.getServerConfig().userPermissions.rookie).toEqual({ startGame: false, editSettings: false, changeSpeed: false, chat: false });
    sendAdm({ type: 'adminSetUserPermissions', username: 'Rookie', permissions: null });
    expect(manager.getServerConfig().userPermissions.rookie).toBeUndefined();
    // Logout stops admin updates.
    sendAdm({ type: 'adminLogout' });
    sendAdm({ type: 'adminUpdateConfig', config: { name: 'After logout' } });
    expect(manager.getServerConfig().name).toBe('Night Watch Server');
    // New rooms created after the config change inherit defaultSpeed and permissions.
    const newHostMsgs: ServerMessage[] = [];
    const newGuestMsgs: ServerMessage[] = [];
    const created = manager.connect({ id: 'newhost', send: (m) => newHostMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules(), name: 'New Room' },
      player: { name: 'NewHost', card: cardFor('NewHost', 4) },
    });
    expect(created.ok).toBe(true);
    const newRoom = created.room!;
    expect(newRoom.settings.speed).toBe(2);
    expect(newRoom.speed).toBe(2);
    manager.connect({ id: 'newguest', send: (m) => newGuestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: newRoom.id,
      player: { name: 'NewGuest', card: cardFor('NewGuest', 2) },
    });
    const newGuest = newRoom.playerInfos().find((p) => p.id === 'newguest')!;
    expect(newGuest.permissions).toMatchObject({ startGame: true, editSettings: false, changeSpeed: true, chat: true });
    // The granted permissions really work: guest changes shared speed and starts? start allowed too, test speed.
    newRoom.handleClientMessage('newguest', { type: 'setSpeed', speed: 3 });
    expect(newRoom.speed).toBe(3);
  });

  it('propagates admin permission changes to existing rooms immediately and broadcasts admin state updates', () => {
    const { room, guestMsgs, adminMsgs, adminSend } = setupAdmin();
    adminSend({ type: 'adminLogin', password: 'secret-admin' });
    expect(adminMsgs.some((m) => m.type === 'adminState' && m.rooms[0]?.players.length === 2)).toBe(true);
    // Grant Guest changeSpeed via user override.
    adminSend({ type: 'adminSetUserPermissions', username: 'Guest', permissions: { ...DEFAULT_PLAYER_PERMISSIONS, changeSpeed: true } });
    const guestInfo = room.playerInfos().find((p) => p.id === 'guest')!;
    expect(guestInfo.permissions.changeSpeed).toBe(true);
    expect(guestMsgs.some((m) => m.type === 'lobby' && m.lobby.players.find((p) => p.id === 'guest')?.permissions.changeSpeed === true)).toBe(true);
    const latestAdmin = [...adminMsgs].reverse().find((m) => m.type === 'adminState') as Extract<ServerMessage, { type: 'adminState' }>;
    const guestAdminView = latestAdmin.rooms[0].players.find((p) => p.name === 'Guest')!;
    expect(guestAdminView).toMatchObject({ permissions: { changeSpeed: true }, overridden: true });
    // Guest can now change speed.
    room.handleClientMessage('guest', { type: 'setSpeed', speed: 2 });
    expect(room.speed).toBe(2);
    // Default permission update reaches rooms; users with explicit overrides keep the override until reset.
    adminSend({ type: 'adminUpdateConfig', config: { defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS, editSettings: true } } });
    const gInfo2 = room.playerInfos().find((p) => p.id === 'guest')!;
    expect(gInfo2.permissions.editSettings).toBe(false); // explicit in Guest's override
    expect(gInfo2.permissions.changeSpeed).toBe(true);
    adminSend({ type: 'adminSetUserPermissions', username: 'Guest', permissions: null });
    const gInfo3 = room.playerInfos().find((p) => p.id === 'guest')!;
    expect(gInfo3.permissions.editSettings).toBe(true); // falls back to new default
    expect(gInfo3.permissions.changeSpeed).toBe(false); // falls back to default false
    adminSend({ type: 'adminSetUserPermissions', username: 'Guest', permissions: { ...DEFAULT_PLAYER_PERMISSIONS, changeSpeed: true } });
    // Admin state broadcast includes speed and room details.
    const latest2 = [...adminMsgs].reverse().find((m) => m.type === 'adminState') as Extract<ServerMessage, { type: 'adminState' }>;
    expect(latest2.rooms[0]).toMatchObject({ id: room.id, name: 'Speed Room', phase: 'lobby', speed: 2 });
  });

  it('validates speed and permission helpers strictly', () => {
    expect(sanitizeSpeed(1)).toBe(1);
    expect(sanitizeSpeed(2)).toBe(2);
    expect(sanitizeSpeed(3)).toBe(3);
    expect(sanitizeSpeed(99, 1)).toBe(1);
    expect(sanitizeSpeed('3', 2)).toBe(2);
    expect(parseClientMessage({ type: 'setSpeed', speed: 2 })).toEqual({ type: 'setSpeed', speed: 2 });
    expect(parseClientMessage({ type: 'setSpeed', speed: 4 })).toBeNull();
    expect(parseClientMessage({ type: 'adminLogin', password: 'secret' })).toEqual({ type: 'adminLogin', password: 'secret' });
    expect(parseClientMessage({ type: 'adminLogin' })).toBeNull();
    expect(parseClientMessage({ type: 'adminSetUserPermissions', username: '  Nova ', permissions: { changeSpeed: true, bogus: true } })).toEqual({
      type: 'adminSetUserPermissions',
      username: 'Nova',
      permissions: { changeSpeed: true },
    });
    expect(parseClientMessage({ type: 'adminSetUserPermissions', username: 'Nova', permissions: null })).toEqual({ type: 'adminSetUserPermissions', username: 'Nova', permissions: null });
    expect(parseClientMessage({ type: 'adminSetUserPermissions', username: '', permissions: { changeSpeed: true } })).toBeNull();
    expect(parseClientMessage({ type: 'adminUpdateConfig', config: [] })).toBeNull();
    expect(sanitizePermissionMap({ startGame: true, chat: 'no', extra: true })).toMatchObject({ startGame: true, editSettings: false, changeSpeed: false, chat: true });
    const defaults = createDefaultServerConfig();
    expect(defaults.defaultSpeed).toBe(1);
    const changed = applyServerConfigInput(defaults, { name: '  Custom  ', defaultSpeed: 99, defaultPermissions: { changeSpeed: true } });
    expect(changed.name).toBe('Custom');
    expect(changed.defaultSpeed).toBe(1);
    expect(changed.defaultPermissions.changeSpeed).toBe(true);
    expect(normalizeServerConfig({ userPermissions: { ' MixedCase ': { chat: false }, bad: { nope: true } } }).userPermissions).toEqual({ mixedcase: { chat: false } });
    const parsedAdmin = parseServerMessage({
      type: 'adminState',
      config: { name: 'S', motd: '', defaultSpeed: 2, defaultPermissions: { ...DEFAULT_PLAYER_PERMISSIONS }, userPermissions: {} },
      rooms: [{ id: 'R1', name: 'Room', phase: 'playing', speed: 3, players: [{ id: 'p1', name: 'P', host: true, permissions: ALL_PERMISSIONS, card: cardFor('P', 5) }] }],
    });
    expect(parsedAdmin).toMatchObject({ type: 'adminState', config: { defaultSpeed: 2 }, rooms: [{ id: 'R1', phase: 'playing', speed: 3, players: [{ name: 'P', host: true, level: 5 }] }] });
  });
});

describe('post-match sync: rematch, return to lobby and in-match chat', () => {
  it('allows chat during the match and lets the host rematch or return to lobby after a finished game', () => {
    const manager = new RoomManager({ snapshotRateHz: 30, now: () => 1000 });
    const hostMsgs: ServerMessage[] = [];
    const guestMsgs: ServerMessage[] = [];
    const created = manager.connect({ id: 'host', send: (m) => hostMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules(), name: 'Sync Room' },
      player: { name: 'Host', card: cardFor('Host', 3) },
    });
    const room = created.room!;
    manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 1) },
    });
    expect(room.setReadyFrom('guest', true)).toBe(true);
    expect(room.startGameFrom('host')).toBe(true);
    expect(room.applyActionFrom('host', 1, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);

    // Chat works during the match (not only in the pre-game lobby) and broadcasts to everyone.
    hostMsgs.length = 0;
    guestMsgs.length = 0;
    room.handleClientMessage('guest', { type: 'lobbyChat', text: 'gg wp', kind: 'text' });
    expect(room.lobbyState().chat.some((c) => c.text === 'gg wp' && c.name === 'Guest' && c.kind === 'text')).toBe(true);
    expect(hostMsgs.some((m) => m.type === 'lobby' && m.lobby.phase === 'playing' && m.lobby.chat.some((c) => c.text === 'gg wp'))).toBe(true);

    // While the match is still running, rematch and return-to-lobby are refused.
    expect(room.startGameFrom('host')).toBe(false);
    expect(room.returnToLobbyFrom('host')).toBe(false);
    expect(room.phase).toBe('playing');

    // Match finishes (victory). Guest lacks start/edit permissions; host keeps full control.
    room.sim.status = 'victory';
    expect(room.startGameFrom('guest')).toBe(false);
    expect(room.returnToLobbyFrom('guest')).toBe(false);

    // Rematch: fresh authoritative simulation, same players, both receive gameStart + state.
    hostMsgs.length = 0;
    guestMsgs.length = 0;
    expect(room.startGameFrom('host')).toBe(true);
    expect(room.phase).toBe('playing');
    expect(room.sim.status).toBe('playing');
    expect(room.sim.stats.kills).toBe(0);
    expect(room.players.size).toBe(2);
    expect(guestMsgs.some((m) => m.type === 'gameStart' && m.rules.presetId === 'lobby-test')).toBe(true);
    expect(guestMsgs.some((m) => m.type === 'state')).toBe(true);
    // New match accepts actions again (deployment base placement).
    expect(room.applyActionFrom('guest', 2, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);

    // Finish again (defeat) -> host returns the whole room to the lobby for rule changes.
    room.sim.status = 'defeat';
    guestMsgs.length = 0;
    expect(room.returnToLobbyFrom('host')).toBe(true);
    expect(room.phase).toBe('lobby');
    expect(room.sim.status).toBe('playing');
    const lobbyMsg = guestMsgs.find((m) => m.type === 'lobby' && m.lobby.phase === 'lobby') as Extract<ServerMessage, { type: 'lobby' }>;
    expect(lobbyMsg).toBeDefined();
    expect(lobbyMsg.lobby.players.map((p) => p.name)).toEqual(['Host', 'Guest']);
    expect(lobbyMsg.lobby.players.find((p) => p.id === 'host')?.ready).toBe(true);
    expect(lobbyMsg.lobby.players.find((p) => p.id === 'guest')?.ready).toBe(false);
    expect(lobbyMsg.lobby.chat.some((c) => c.text.includes('returned the room to the lobby'))).toBe(true);
    // Readiness resets when returning to the lobby; host can change rules/speed once the guest readies again.
    expect(room.updateLobbyFrom('host', { name: 'Sync Room v2', speed: 2 })).toBe(true);
    expect(room.startGameFrom('host')).toBe(false);
    expect(room.setReadyFrom('guest', true)).toBe(true);
    expect(room.startGameFrom('host')).toBe(true);
    expect(room.phase).toBe('playing');
    expect(room.speed).toBe(2);
  });

  it('keeps remote clients in sync through finish, rematch, return-to-lobby and restart', async () => {
    const manager = new RoomManager({ snapshotRateHz: 30 });
    const host = attachController(manager, 'h1', { rules: rules(), network: { url: 'memory://sync', createRules: rules(), playerName: 'Host', playerCard: cardFor('Host', 3) } });
    await flush();
    const roomId = host.connection()!.roomId!;
    const guest = attachController(manager, 'g1', { rules: rules(), network: { url: 'memory://sync', roomId, playerName: 'Guest', playerCard: cardFor('Guest', 1) } });
    await flush();
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();
    const room = manager.rooms.get(roomId)!;

    // In-match chat syncs between clients.
    expect(guest.sendLobbyChat('nice defence', 'text')).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.chat.some((c) => c.text === 'nice defence' && c.name === 'Guest')).toBe(true);
    expect(guest.connection()?.lobby?.chat.some((c) => c.text === 'nice defence')).toBe(true);

    // Match finishes; both clients converge on the victory state.
    room.sim.status = 'victory';
    room.tick(60);
    await flush();
    expect(host.sim.status).toBe('victory');
    expect(guest.sim.status).toBe('victory');

    // Non-host cannot rematch; host rematch resets both clients to a fresh live match.
    expect(guest.startGame()).toBe(true); // sent but rejected by the server
    await flush();
    expect(room.sim.status).toBe('victory');
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('playing');
    expect(guest.connection()?.phase).toBe('playing');
    expect(host.sim.status).toBe('playing');
    expect(guest.sim.status).toBe('playing');
    expect(guest.sim.deploying).toBe(true);
    expect(guest.sim.stats.kills).toBe(0);
    // State syncs again after rematch: guest prediction/actions work once base is placed.
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();
    expect(guest.sim.deploying).toBe(false);
    expect(guest.sim.getBase()).toMatchObject({ x: -2, y: -2 });

    // Finish again then host returns everyone to the lobby; both phases switch together.
    room.sim.status = 'defeat';
    room.tick(60);
    await flush();
    expect(guest.sim.status).toBe('defeat');
    expect(host.returnToLobby()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('lobby');
    expect(guest.connection()?.phase).toBe('lobby');
    expect(guest.connection()?.roomId).toBe(roomId);
    expect(guest.connection()?.lobby?.players.map((p) => p.name)).toEqual(['Host', 'Guest']);
    // Clients cannot send gameplay actions while back in the lobby, but can chat again.
    expect(guest.dispatch({ type: 'startWave' }).ok).toBe(false);
    expect(guest.sendLobbyChat('back in lobby', 'text')).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.chat.some((c) => c.text === 'back in lobby')).toBe(true);

    // Returning to the lobby clears guest readiness; the next start waits for a fresh ready-up.
    expect(guest.connection()?.lobby?.players.find((p) => p.id === 'g1')?.ready).toBe(false);
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.connection()?.phase).toBe('lobby');
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(guest.connection()?.lobby?.players.find((p) => p.id === 'g1')?.ready).toBe(true);
    expect(host.startGame()).toBe(true);
    await flush();
    expect(guest.connection()?.phase).toBe('playing');
    expect(guest.sim.status).toBe('playing');
    expect(guest.sim.deploying).toBe(true);
    guest.dispose();
    host.dispose();
  });
});

describe('disconnect recovery and seat resumption', () => {
  const waitFor = async (check: () => boolean, timeoutMs = 2000): Promise<void> => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error('waitFor timed out');
  };

  it('parses leave messages and welcome resume tokens', () => {
    expect(parseClientMessage({ type: 'leave' })).toEqual({ type: 'leave' });
    expect(parseClientMessage({ type: 'join', version: PROTOCOL_VERSION, player: { name: 'A', resume: 'short' } })).not.toHaveProperty('player.resume');
    const token = 'rabc12345678';
    expect(parseClientMessage({ type: 'join', version: PROTOCOL_VERSION, player: { name: 'A', resume: token } })).toMatchObject({ player: { resume: token } });
    const welcome = parseServerMessage({
      type: 'welcome',
      version: PROTOCOL_VERSION,
      roomId: 'ROOM1',
      playerId: 'p1',
      phase: 'playing',
      rules: rules(),
      players: [{ id: 'p1', name: 'A', online: false }],
      lobby: { id: 'ROOM1' },
      snapshotRateHz: 30,
      resumeToken: token,
      resumed: true,
    }) as Extract<ServerMessage, { type: 'welcome' }> | null;
    expect(welcome).toMatchObject({ resumeToken: token, resumed: true });
    expect(welcome?.players[0].online).toBe(false);
  });

  it('holds seats for a grace window, freezes the sim when everyone is offline, and resumes host permissions + state', () => {
    const clock = { t: 1000 };
    const manager = new RoomManager({ snapshotRateHz: 30, now: () => clock.t, reconnectGraceMs: 5000 });
    const hostMsgs: ServerMessage[] = [];
    const guestMsgs: ServerMessage[] = [];
    const created = manager.connect({ id: 'host', send: (m) => hostMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules(), name: 'Recovery Room' },
      player: { name: 'Host', card: cardFor('Host', 3) },
    });
    const room = created.room!;
    const guestJoin = manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 1) },
    });
    expect(guestJoin.ok).toBe(true);
    const hostToken = (hostMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>).resumeToken!;
    const guestToken = (guestMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>).resumeToken!;
    expect(hostToken).toBeTruthy();
    expect(guestToken).toBeTruthy();
    expect(hostToken).not.toBe(guestToken);
    expect(hostMsgs.find((m) => m.type === 'welcome')).toMatchObject({ resumeToken: hostToken });
    expect(room.playerInfos().every((p) => p.online === true)).toBe(true);
    expect(room.setReadyFrom('guest', true)).toBe(true);

    expect(room.startGameFrom('host')).toBe(true);
    expect(room.applyActionFrom('host', 1, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    for (let i = 0; i < 6; i++) manager.tickAll(50);
    const before = room.sim.time;
    expect(before).toBeGreaterThan(0);

    // Guest socket drops: seat stays, marked offline, host still drives the sim.
    manager.detach('guest');
    expect(room.players.size).toBe(2);
    expect(room.playerInfos().find((p) => p.id === 'guest')?.online).toBe(false);
    expect(room.phase).toBe('playing');
    expect(hostMsgs.some((m) => m.type === 'lobby' && m.lobby.players.some((p) => p.id === 'guest' && p.online === false))).toBe(true);
    expect(room.lobbyState().chat.some((c) => c.text.includes('Guest lost connection'))).toBe(true);
    for (let i = 0; i < 6; i++) manager.tickAll(50);
    expect(room.sim.time).toBeGreaterThan(before);
    expect(room.applyActionFrom('host', 2, { type: 'placeStructure', kind: 'turret', x: 2, y: 0, config: { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' } }).ok).toBe(true);

    // Host drops too: all seats offline freezes the authoritative simulation.
    manager.detach('host');
    const frozen = room.sim.time;
    for (let i = 0; i < 10; i++) manager.tickAll(50);
    expect(room.sim.time).toBe(frozen);
    expect(manager.rooms.has(room.id)).toBe(true);

    // Host resumes on a new socket: same canonical playerId, host status, permissions and immediate state.
    const hostResumeMsgs: ServerMessage[] = [];
    const resumedHost = manager.connect({ id: 'host-new', send: (m) => hostResumeMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Host', card: cardFor('Host', 3), resume: hostToken },
    });
    expect(resumedHost.ok).toBe(true);
    const hostWelcome = hostResumeMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>;
    expect(hostWelcome).toMatchObject({ playerId: 'host', roomId: room.id, resumed: true, phase: 'playing', resumeToken: hostToken });
    expect(hostWelcome.lobby.hostId).toBe('host');
    expect(hostWelcome.players.find((p) => p.id === 'host')).toMatchObject({ online: true, host: true, permissions: ALL_PERMISSIONS });
    expect(hostResumeMsgs.some((m) => m.type === 'state')).toBe(true);
    expect(room.players.get('host')?.online).toBe(true);
    expect(room.hasPermission('host', 'startGame')).toBe(true);

    // Actions over the resumed connection map to the canonical seat and the sim advances again.
    manager.handleClientMessage('host-new', { type: 'action', seq: 3, action: { type: 'startWave' } });
    expect(room.sim.waveActive).toBe(true);
    expect(hostResumeMsgs.some((m) => m.type === 'actionResult' && m.seq === 3 && m.result.ok)).toBe(true);
    for (let i = 0; i < 6; i++) manager.tickAll(50);
    expect(room.sim.time).toBeGreaterThan(frozen);

    // Guest resumes after the match progressed: gets the authoritative state incl. the turret placed while offline.
    const guestResumeMsgs: ServerMessage[] = [];
    const resumedGuest = manager.connect({ id: 'guest-new', send: (m) => guestResumeMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 1), resume: guestToken },
    });
    expect(resumedGuest.ok).toBe(true);
    const guestWelcome = guestResumeMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>;
    expect(guestWelcome).toMatchObject({ playerId: 'guest', roomId: room.id, resumed: true, phase: 'playing', resumeToken: guestToken });
    expect(guestWelcome.players.find((p) => p.id === 'guest')?.online).toBe(true);
    expect(guestResumeMsgs.some((m) => m.type === 'state')).toBe(true);
    expect(room.players.size).toBe(2);
    expect(room.playerInfos().find((p) => p.id === 'guest')?.host).toBeUndefined();
    expect(room.hasPermission('guest', 'startGame')).toBe(false);
    expect(room.lobbyState().chat.some((c) => c.text.includes('Guest reconnected'))).toBe(true);

    // A second resume for the same seat takes over a stale/half-open connection; tearing down the old one keeps the seat.
    const takeoverMsgs: ServerMessage[] = [];
    const takeover = manager.connect({ id: 'host-new2', send: (m) => takeoverMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Host', card: cardFor('Host', 3), resume: hostToken },
    });
    expect(takeover.ok).toBe(true);
    expect(manager.roomOf('host-new')).toBeUndefined();
    expect(manager.roomOf('host-new2')).toBe(room);
    manager.detach('host-new');
    expect(room.players.has('host')).toBe(true);
    expect(room.players.get('host')?.online).toBe(true);

    // Guest drops and the grace window expires: seat removed, token rejected.
    manager.detach('guest-new');
    expect(room.players.has('guest')).toBe(true);
    clock.t += 5001;
    manager.tickAll(16);
    expect(room.players.has('guest')).toBe(false);
    expect(room.players.size).toBe(1);
    const expired = manager.connect({ id: 'guest-late', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', resume: guestToken },
    });
    expect(expired).toMatchObject({ ok: false, code: 'seat_expired' });

    // Clean leave frees the seat immediately (no grace hold).
    manager.handleClientMessage('host-new2', { type: 'leave' });
    expect(room.players.size).toBe(0);
    expect(manager.roomOf('host-new2')).toBeUndefined();
  });

  it('migrates host after the grace window expires and rejects a stale resume token', () => {
    const clock = { t: 2000 };
    const manager = new RoomManager({ snapshotRateHz: 30, now: () => clock.t, reconnectGraceMs: 3000 });
    const hostMsgs: ServerMessage[] = [];
    const guestMsgs: ServerMessage[] = [];
    const room = manager.connect({ id: 'host', send: (m) => hostMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules() },
      player: { name: 'Host', card: cardFor('Host', 3) },
    }).room!;
    manager.connect({ id: 'guest', send: (m) => guestMsgs.push(m) }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Guest', card: cardFor('Guest', 2) },
    });
    const hostToken = (hostMsgs.find((m) => m.type === 'welcome') as Extract<ServerMessage, { type: 'welcome' }>).resumeToken!;
    manager.detach('host');
    expect(room.players.get('host')?.online).toBe(false);
    expect(room.lobbyState().hostId).toBe('host');
    clock.t += 1000;
    manager.tickAll(16);
    expect(room.players.has('host')).toBe(true);
    clock.t += 2500;
    manager.tickAll(16);
    expect(room.players.has('host')).toBe(false);
    expect(room.lobbyState().hostId).toBe('guest');
    expect(room.players.get('guest')?.host).toBe(true);
    const stale = manager.connect({ id: 'host-late', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      roomId: room.id,
      player: { name: 'Host', resume: hostToken },
    });
    expect(stale).toMatchObject({ ok: false, code: 'seat_expired' });
  });

  it('auto-reconnects a RemoteController with state catch-up, in-match chat and terminal room-loss errors', async () => {
    const manager = new RoomManager({ snapshotRateHz: 30, reconnectGraceMs: 5000 });
    interface FakeEntry { t: GameTransport; drop: () => void }
    const transports: FakeEntry[] = [];
    const createTransport = (): GameTransport => {
      let connId = '';
      let joined = false;
      let open = false;
      const t: GameTransport = {
        connect() {
          connId = `conn${transports.length + 1}`;
          open = true;
          manager.registerPeer({ id: connId, send: (m) => queueMicrotask(() => { if (open) t.onMessage?.(JSON.stringify(m)); }) });
          queueMicrotask(() => { if (open) t.onOpen?.(); });
        },
        send(text: string) {
          if (!open) return;
          const raw = JSON.parse(text);
          const message = parseClientMessage(raw);
          if (!joined) {
            if (message?.type !== 'join') return;
            const result = manager.connect({ id: connId, send: (m) => queueMicrotask(() => { if (open) t.onMessage?.(JSON.stringify(m)); }) }, message);
            joined = result.ok;
            if (!result.ok) {
              queueMicrotask(() => { if (open) t.onMessage?.(JSON.stringify({ type: 'error', code: result.code ?? 'join_failed', message: result.reason ?? 'join failed', fatal: true })); });
            }
            return;
          }
          if (message?.type === 'leave') {
            joined = false;
            open = false;
            manager.disconnect(connId);
            return;
          }
          queueMicrotask(() => { if (open) manager.handleClientMessage(connId, raw); });
        },
        close() {
          if (!open) return;
          open = false;
          if (joined) {
            joined = false;
            manager.detach(connId);
          }
        },
      };
      const entry: FakeEntry = {
        t,
        drop: () => {
          if (!open) return;
          open = false;
          const wasJoined = joined;
          joined = false;
          if (wasJoined) manager.detach(connId);
          t.onClose?.({ code: 1006, reason: 'network drop' });
        },
      };
      transports.push(entry);
      return t;
    };
    const reconnect = { baseDelayMs: 8, maxDelayMs: 20, maxAttempts: 4 };
    const host = new RemoteController({ rules: rules(), network: { url: 'memory://reconnect', createRules: rules(), playerName: 'Host', playerCard: cardFor('Host', 3) }, createTransport, reconnect });
    await waitFor(() => host.connection()?.status === 'connected');
    const roomId = host.connection()!.roomId!;
    const guest = new RemoteController({ rules: rules(), network: { url: 'memory://reconnect', roomId, playerName: 'Guest', playerCard: cardFor('Guest', 1) }, createTransport, reconnect });
    await waitFor(() => guest.connection()?.status === 'connected');
    const guestCanonical = guest.connection()!.playerId!;
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();

    // Drop guest's socket: controller reports reconnecting immediately and keeps the frozen last view.
    const guestTransport = transports[1];
    guestTransport.drop();
    expect(guest.connection()?.status).toBe('reconnecting');
    expect(guest.connection()?.reconnectAttempt).toBe(1);
    expect(guest.connection()?.phase).toBe('playing');
    expect(guest.connection()?.error).toMatch(/Connection lost.*Reconnecting — attempt 1\/4/);
    expect(guest.dispatch({ type: 'startWave' }).ok).toBe(false);
    const guestTimeWhileOffline = guest.sim.time;
    guest.advance(1);
    expect(guest.sim.time).toBe(guestTimeWhileOffline);

    // Host keeps playing and places a turret while the guest is offline.
    expect(host.dispatch({ type: 'placeStructure', kind: 'turret', x: 2, y: 0, config: { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' } }).ok).toBe(true);
    await flush();

    // Automatic reconnect restores the same seat and catches up authoritative state.
    await waitFor(() => guest.connection()?.status === 'connected');
    expect(guest.connection()?.playerId).toBe(guestCanonical);
    expect(guest.connection()?.roomId).toBe(roomId);
    expect(guest.connection()?.reconnectAttempt).toBeUndefined();
    expect(guest.connection()?.error).toBeUndefined();
    const hostTurret = [...host.sim.structures.values()].find((s) => s.kind === 'turret');
    expect(hostTurret).toBeDefined();
    expect(guest.sim.structures.get(hostTurret!.id)?.kind).toBe('turret');
    expect(manager.rooms.get(roomId)?.players.get(guestCanonical)?.online).toBe(true);
    expect(manager.rooms.get(roomId)?.players.size).toBe(2);

    // Chat works again after reconnect and syncs to the host.
    expect(guest.sendLobbyChat('back online')).toBe(true);
    await flush();
    expect(host.connection()?.lobby?.chat.some((c) => c.text === 'back online')).toBe(true);

    // If the room disappears (server restart), reconnect stops with a clear terminal error and no retry loop.
    const beforeLoss = transports.length;
    manager.rooms.delete(roomId);
    transports[transports.length - 1].drop();
    expect(guest.connection()?.status).toBe('reconnecting');
    await waitFor(() => guest.connection()?.status === 'error');
    expect(guest.connection()?.errorCode).toBe('room_not_found');
    expect(guest.connection()?.error).toMatch(/no longer available|restarted/i);
    expect(transports.length).toBe(beforeLoss + 1); // one reconnect attempt observed the error
    expect(guest.retryConnection()).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(transports.length).toBe(beforeLoss + 1);

    guest.dispose();
    host.dispose();
  });

  it('gives up after max reconnect attempts with a manual-retry error, then retries on demand', async () => {
    let attempts = 0;
    const controller = new RemoteController({
      rules: rules(),
      network: { url: 'memory://offline' },
      reconnect: { baseDelayMs: 5, maxDelayMs: 5, maxAttempts: 3 },
      createTransport: () => {
        const t: GameTransport = {
          connect() {
            attempts++;
            queueMicrotask(() => t.onClose?.({ code: 1006, reason: 'offline' }));
          },
          send() {},
          close() {},
        };
        return t;
      },
    });
    await flush();
    expect(controller.connection()?.status).toBe('reconnecting');
    await waitFor(() => controller.connection()?.status === 'error', 1200);
    expect(controller.connection()?.errorCode).toBe('reconnect_failed');
    expect(controller.connection()?.error).toMatch(/after 3 attempts/);
    expect(attempts).toBe(4); // initial connect + 3 reconnect attempts
    expect(controller.retryConnection()).toBe(true);
    expect(controller.connection()?.status).toBe('reconnecting');
    await waitFor(() => controller.connection()?.status === 'error', 1200);
    expect(controller.connection()?.errorCode).toBe('reconnect_failed');
    expect(attempts).toBe(7); // 3 more attempts after manual retry
    controller.dispose();
  });
});

describe('shared auto-next wave in multiplayer', () => {
  it('parses setAutoWaves messages and state auto-wave fields', () => {
    expect(parseClientMessage({ type: 'setAutoWaves', enabled: true })).toEqual({ type: 'setAutoWaves', enabled: true });
    expect(parseClientMessage({ type: 'setAutoWaves', enabled: false })).toEqual({ type: 'setAutoWaves', enabled: false });
    expect(parseClientMessage({ type: 'setAutoWaves', enabled: 'yes' })).toBeNull();
    expect(parseClientMessage({ type: 'setAutoWaves' })).toBeNull();
    const state = parseServerMessage({ type: 'state', tick: 1, time: 0.1, status: 'playing', snapshot: { version: 2 }, events: [], autoWaves: true, autoWaveIn: 2.25 });
    expect(state).toMatchObject({ type: 'state', autoWaves: true, autoWaveIn: 2.25 });
    const clamped = parseServerMessage({ type: 'state', tick: 1, time: 0.1, status: 'playing', snapshot: { version: 2 }, events: [], autoWaves: false, autoWaveIn: 999 });
    expect(clamped).toMatchObject({ type: 'state', autoWaves: false, autoWaveIn: 60 });
  });

  it('runs a server-timed auto-next wave for the whole room and syncs the toggle', async () => {
    const manager = new RoomManager({ snapshotRateHz: 30 });
    const host = attachController(manager, 'aw-h', { rules: rules(), network: { url: 'memory://auto', createRules: rules(), playerName: 'Host', playerCard: cardFor('Host', 3) } });
    await flush();
    const roomId = host.connection()!.roomId!;
    const guest = attachController(manager, 'aw-g', { rules: rules(), network: { url: 'memory://auto', roomId, playerName: 'Guest', playerCard: cardFor('Guest', 1) } });
    await flush();
    expect(host.connection()).toMatchObject({ autoWaves: false, autoWaveIn: 0 });
    expect(guest.connection()).toMatchObject({ autoWaves: false, autoWaveIn: 0 }); // default off in multiplayer
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.startGame()).toBe(true);
    await flush();
    expect(host.dispatch({ type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    await flush();
    const room = manager.rooms.get(roomId)!;

    // Any seated player can enable it; both clients converge and chat records the change.
    expect(guest.setAutoWaves(true)).toBe(true);
    await flush();
    expect(host.connection()?.autoWaves).toBe(true);
    expect(guest.connection()?.autoWaves).toBe(true);
    expect(room.lobbyState().chat.some((c) => c.kind === 'system' && /Guest turned auto-next wave on/.test(c.text))).toBe(true);

    // Wave 1 must be started manually even with autoplay enabled: no countdown and no auto-launch.
    for (let i = 0; i < 100; i++) manager.tickAll(50);
    await flush();
    expect(room.sim.wave).toBe(1);
    expect(room.sim.waveActive).toBe(false);
    expect(guest.connection()?.autoWaveIn).toBe(0);
    expect(host.connection()?.autoWaveIn).toBe(0);

    // Manual wave 1 start; once it clears, autoplay takes over for later waves.
    const hostId = host.connection()!.playerId!;
    const started = room.applyActionFrom(hostId, 1, { type: 'startWave' });
    expect(started.ok, started.reason).toBe(true);
    expect(room.sim.waveActive).toBe(true);
    const internal = room.sim as unknown as { spawnQueue: Array<{ time: number; type: string }>; finishWave(): void };
    internal.spawnQueue = [{ time: 0, type: 'scout' }];
    internal.finishWave();
    for (let i = 0; i < 40; i++) manager.tickAll(50);
    await flush();
    expect(room.sim.waveActive).toBe(false);
    expect(guest.connection()?.autoWaveIn).toBeGreaterThan(0.5);
    expect(host.connection()?.autoWaveIn).toBeCloseTo(guest.connection()?.autoWaveIn ?? -1, 4);

    // Crossing the delay starts wave 2 authoritatively for everyone.
    for (let i = 0; i < 40; i++) manager.tickAll(50);
    await flush();
    expect(room.sim.waveActive).toBe(true);
    expect(room.sim.wave).toBe(2);
    expect(host.sim.waveActive).toBe(true);
    expect(guest.sim.waveActive).toBe(true);
    expect(host.connection()?.autoWaves).toBe(true);
    expect(guest.connection()?.autoWaves).toBe(true);

    // Either player can turn it off again; all clients sync off and countdown clears.
    expect(host.setAutoWaves(false)).toBe(true);
    await flush();
    expect(host.connection()?.autoWaves).toBe(false);
    expect(guest.connection()?.autoWaves).toBe(false);
    expect(host.connection()?.autoWaveIn).toBe(0);
    expect(room.lobbyState().chat.some((c) => c.kind === 'system' && /Host turned auto-next wave off/.test(c.text))).toBe(true);

    guest.dispose();
    host.dispose();
  });

  it('freezes the auto-wave countdown when every player is offline', () => {
    const manager = new RoomManager({ snapshotRateHz: 30, reconnectGraceMs: 60_000 });
    const created = manager.connect({ id: 'solo-host', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules() },
      player: { name: 'Host', card: cardFor('Host', 3) },
    });
    const room = created.room!;
    expect(room.startGameFrom('solo-host')).toBe(true);
    expect(room.applyActionFrom('solo-host', 1, { type: 'foundBase', x: -2, y: -2 }).ok).toBe(true);
    expect(room.setAutoWavesFrom('solo-host', true)).toBe(true);
    for (let i = 0; i < 40; i++) manager.tickAll(50); // 2s of the 3.5s countdown
    manager.detach('solo-host');
    const frozenAt = room.sim.time;
    for (let i = 0; i < 100; i++) manager.tickAll(50); // 5s offline, longer than the remaining countdown
    expect(room.sim.time).toBe(frozenAt);
    expect(room.sim.waveActive).toBe(false);
  });
});

describe('multiplayer research gating', () => {
  it('propagates each player card’s unlockedResearch into the authoritative simulation and persists in-match unlocks for that player only', () => {
    const manager = new RoomManager({ snapshotRateHz: 20, now: () => 1000 });
    const withStages = (name: string, stages: string[]): PlayerCardInfo => {
      const base = cardFor(name, 5);
      return sanitizePlayerCard({ ...base, stats: { ...base.stats, unlockedResearch: stages } });
    };
    const hostCard = withStages('Host', ['core:unlock-wall']);
    const guestCard = withStages('Guest', ['core:unlock-wall']);
    expect(guestCard.stats.unlockedResearch).toEqual(['core:unlock-wall']);
    // Legacy cards without unlockedResearch stay unchanged (all-unlocked fallback for old clients/tests).
    expect('unlockedResearch' in cardFor('Legacy', 2).stats).toBe(false);

    const created = manager.connect({ id: 'host', send: () => undefined }, {
      type: 'join',
      version: PROTOCOL_VERSION,
      create: { rules: rules({ gameMode: 'pvp', startingCredits: 2000 }) },
      player: { name: 'Host', card: hostCard },
    });
    expect(created.ok).toBe(true);
    const room = created.room!;
    expect(manager.connect({ id: 'guest', send: () => undefined }, {
      type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'Guest', card: guestCard },
    }).ok).toBe(true);
    room.setReadyFrom('guest', true);
    expect(room.startGameFrom('host')).toBe(true);
    expect(room.phase).toBe('playing');
    expect(room.sim.modeState?.mode).toBe('pvp');
    expect(room.sim.getPlayerResearchStages('host')).toEqual(['core:unlock-wall']);
    expect(room.sim.getPlayerResearchStages('guest')).toEqual(['core:unlock-wall']);

    // Guest cannot place a locked turret; the rejection is a research lock, not a territory/credit error.
    const locked = room.applyActionFrom('guest', 1, {
      type: 'placeStructure', kind: 'turret', x: 0, y: 0,
      config: { frameId: 'sentry', weaponId: 'railcannon', modifierId: 'none', policy: 'closest' },
    });
    expect(locked.ok).toBe(false);
    expect(locked.reason).toMatch(/Locked — research/i);

    // Guest permanently unlocks Flamethrower with profile RP (validated/persisted by the session);
    // the authoritative sim just records the unlock for Guest and never charges in-match credits.
    const creditsBefore = room.sim.walletOf('guest');
    const bought = room.applyActionFrom('guest', 2, { type: 'unlockResearch', stageId: 'core:unlock-flamethrower' });
    expect(bought.ok, bought.reason).toBe(true);
    expect(room.sim.walletOf('guest')).toBe(creditsBefore);
    expect(room.sim.getPlayerResearchStages('guest')).toContain('core:unlock-flamethrower');
    expect(room.sim.getPlayerResearchStages('host')).not.toContain('core:unlock-flamethrower');
    // Duplicate and prerequisite failures are rejected.
    expect(room.applyActionFrom('guest', 3, { type: 'unlockResearch', stageId: 'core:unlock-flamethrower' }).ok).toBe(false);
    expect(room.applyActionFrom('guest', 4, { type: 'unlockResearch', stageId: 'core:unlock-railcannon' }).ok).toBe(false);
    // Host still cannot use Flamethrower; guest's research lock is cleared for it.
    const hostLocked = room.applyActionFrom('host', 5, {
      type: 'placeStructure', kind: 'turret', x: 0, y: 0,
      config: { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' },
    });
    expect(hostLocked.ok).toBe(false);
    expect(hostLocked.reason).toMatch(/Locked — research/i);
    const guestUnlocked = room.applyActionFrom('guest', 6, {
      type: 'placeStructure', kind: 'turret', x: 0, y: 0,
      config: { frameId: 'sentry', weaponId: 'flamethrower', modifierId: 'none', policy: 'closest' },
    });
    expect(guestUnlocked.reason ?? '').not.toMatch(/Locked — research/i);
  });
});

describe('versus speed and pause request system', () => {
  it('parses pause/response messages and sanitizes pending request state', () => {
    expect(parseClientMessage({ type: 'requestPause', paused: true })).toEqual({ type: 'requestPause', paused: true });
    expect(parseClientMessage({ type: 'requestPause', paused: 'yes' })).toBeNull();
    expect(parseClientMessage({ type: 'respondRequest', id: 'req-1', accept: false })).toEqual({ type: 'respondRequest', id: 'req-1', accept: false });
    expect(parseClientMessage({ type: 'respondRequest', id: 'bad id', accept: true })).toBeNull();
    expect(parseClientMessage({ type: 'respondRequest', id: 'req-1', accept: 'yes' })).toBeNull();

    const state = parseServerMessage({
      type: 'state',
      tick: 5,
      time: 1,
      status: 'playing',
      snapshot: { version: 2 },
      events: [],
      paused: true,
      request: { id: 'req-9', kind: 'speed', speed: 3, requestedBy: 'p1', requestedByName: 'Host', targetIds: ['p2', 7], createdAt: 123 },
      cooldowns: { p1: 12_000, p2: 'bad', p3: 999_999 },
    });
    expect(state).toMatchObject({
      type: 'state',
      paused: true,
      request: { id: 'req-9', kind: 'speed', speed: 3, requestedBy: 'p1', targetIds: ['p2'] },
      cooldowns: { p1: 12_000, p3: 120_000 },
    });
    expect(state?.type === 'state' && state.request).toBeTruthy();
    const cleared = parseServerMessage({ type: 'state', tick: 1, time: 0, status: 'playing', snapshot: {}, events: [], paused: false, request: null });
    expect(cleared).toMatchObject({ type: 'state', paused: false, request: null });
  });

  it('routes versus speed and pause through opponent accept/reject with a reject cooldown, and freezes time while paused', async () => {
    const clock = { t: 1_000_000 };
    const manager = new RoomManager({ snapshotRateHz: 30, now: () => clock.t });
    const host = attachController(manager, 'vf-h', {
      rules: rules({ gameMode: 'pvp' }),
      network: { url: 'memory://versus', createRules: rules({ gameMode: 'pvp', startingCredits: 2000 }), playerName: 'Host', playerCard: cardFor('Host', 4) },
    });
    await flush();
    const roomId = host.connection()!.roomId!;
    const guest = attachController(manager, 'vf-g', {
      rules: rules({ gameMode: 'pvp' }),
      network: { url: 'memory://versus', roomId, playerName: 'Guest', playerCard: cardFor('Guest', 4) },
    });
    await flush();
    const room = manager.rooms.get(roomId)!;
    const hostId = host.connection()!.playerId!;
    const guestId = guest.connection()!.playerId!;
    expect(guest.setReady(true)).toBe(true);
    await flush();
    expect(host.startGame()).toBe(true);
    await flush();
    expect(room.phase).toBe('playing');
    expect(host.connection()?.speed).toBe(1);
    expect(guest.connection()?.paused).toBe(false);

    // Host requests 2× speed: nothing changes until the opponent accepts.
    expect(host.setGameSpeed(2)).toBe(true);
    await flush();
    let req = host.connection()?.controlRequest;
    expect(req).toMatchObject({ kind: 'speed', speed: 2, requestedBy: hostId });
    expect(req?.targetIds).toEqual([guestId]);
    expect(host.connection()?.speed).toBe(1);
    expect(guest.connection()?.controlRequest?.id).toBe(req?.id);
    manager.tickAll(500);
    await flush();
    expect(room.speed).toBe(1);

    // Rejecting starts the requester's cooldown and clears the request; no speed change.
    expect(guest.respondRequest(req!.id, false)).toBe(true);
    await flush();
    expect(host.connection()?.controlRequest).toBeNull();
    expect(guest.connection()?.controlRequest).toBeNull();
    expect(host.connection()?.speed).toBe(1);
    expect(host.connection()?.controlCooldownMs).toBeGreaterThan(15_000);
    expect(guest.connection()?.controlCooldownMs).toBe(0);
    expect(room.lobbyState().chat.some((c) => c.kind === 'system' && /Guest rejected Host's 2× speed request/.test(c.text))).toBe(true);

    // While on cooldown the requester cannot send another request.
    expect(host.setGameSpeed(3)).toBe(true);
    await flush();
    expect(host.connection()?.controlRequest).toBeNull();
    expect(host.connection()?.error ?? '').toMatch(/cooldown/i);

    // Cooldown expires with the clock; the next request can be accepted by the guest.
    clock.t += 21_000;
    manager.tickAll(50);
    await flush();
    expect(host.connection()?.controlCooldownMs).toBe(0);
    expect(host.setGameSpeed(2)).toBe(true);
    await flush();
    req = guest.connection()?.controlRequest;
    expect(req).toMatchObject({ kind: 'speed', speed: 2 });
    // The requester cannot answer their own request.
    expect(host.respondRequest(req!.id, true)).toBe(true);
    await flush();
    expect(host.connection()?.error ?? '').toMatch(/own request/i);
    expect(room.speed).toBe(1);
    expect(guest.respondRequest(req!.id, true)).toBe(true);
    await flush();
    expect(room.speed).toBe(2);
    expect(host.connection()?.speed).toBe(2);
    expect(guest.connection()?.speed).toBe(2);

    // Pause request: accepted pause freezes simulation time while state broadcasts continue.
    expect(guest.requestPause(true)).toBe(true);
    await flush();
    req = host.connection()?.controlRequest;
    expect(req).toMatchObject({ kind: 'pause', requestedBy: guestId });
    for (let i = 0; i < 10; i++) manager.tickAll(50);
    await flush();
    const beforePause = room.sim.time;
    expect(host.respondRequest(req!.id, true)).toBe(true);
    await flush();
    expect(room.paused).toBe(true);
    expect(host.connection()?.paused).toBe(true);
    expect(guest.connection()?.paused).toBe(true);
    for (let i = 0; i < 20; i++) manager.tickAll(50);
    await flush();
    expect(room.sim.time).toBe(beforePause);

    // Resume requires another accepted request.
    expect(host.requestPause(false)).toBe(true);
    await flush();
    req = guest.connection()?.controlRequest;
    expect(req).toMatchObject({ kind: 'resume' });
    expect(guest.respondRequest(req!.id, true)).toBe(true);
    await flush();
    expect(room.paused).toBe(false);
    for (let i = 0; i < 10; i++) manager.tickAll(50);
    await flush();
    expect(room.sim.time).toBeGreaterThan(beforePause);

    // Rematch clears pending requests, pause and cooldowns.
    expect(host.requestPause(true)).toBe(true);
    await flush();
    expect(room.paused).toBe(false);
    room.sim.status = 'defeat';
    expect(room.startGameFrom(hostId)).toBe(true);
    await flush();
    expect(room.paused).toBe(false);
    expect(host.connection()?.controlRequest).toBeNull();
    expect(host.connection()?.paused).toBe(false);
    expect(guest.connection()?.controlRequest).toBeNull();

    guest.dispose();
    host.dispose();
  });

  it('accepts answers from either opposing-team member in Team vs Team but never from allies or the requester', () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const sent = new Map<string, ServerMessage[]>();
    const join = (id: string, extra: { create?: { rules: Rules }; roomId?: string }) => {
      const messages: ServerMessage[] = [];
      sent.set(id, messages);
      const result = manager.connect({ id, send: (m) => messages.push(m) }, {
        type: 'join',
        version: PROTOCOL_VERSION,
        ...extra,
        player: { name: id, card: cardFor(id, 5) },
      });
      expect(result.ok).toBe(true);
      return result;
    };
    const created = join('a1', { create: { rules: rules({ gameMode: 'team-vs-team', startingCredits: 2000 }) } });
    const room = created.room!;
    join('b1', { roomId: room.id });
    join('a2', { roomId: room.id });
    join('b2', { roomId: room.id });
    for (const id of ['b1', 'a2', 'b2']) room.setReadyFrom(id, true);
    expect(room.startGameFrom('a1')).toBe(true);
    // Alternating teams: a1 + a2 vs b1 + b2.
    expect(room.sim.modeState?.teams.find((t) => t.playerIds.includes('a1'))?.playerIds).toEqual(['a1', 'a2']);

    room.handleClientMessage('a1', { type: 'setSpeed', speed: 3 });
    const req = (sent.get('b1')!.filter((m) => m.type === 'state').pop() as Extract<ServerMessage, { type: 'state' }>).request;
    expect(req).toMatchObject({ kind: 'speed', speed: 3, requestedBy: 'a1' });
    expect(req?.targetIds.sort()).toEqual(['b1', 'b2']);

    // Ally a2 cannot answer; requester a1 cannot answer; opponent b2 can accept.
    room.handleClientMessage('a2', { type: 'respondRequest', id: req!.id, accept: true });
    expect(room.speed).toBe(1);
    expect(sent.get('a2')!.some((m) => m.type === 'error' && m.code === 'not_opponent')).toBe(true);
    room.handleClientMessage('a1', { type: 'respondRequest', id: req!.id, accept: true });
    expect(room.speed).toBe(1);
    expect(sent.get('a1')!.some((m) => m.type === 'error' && m.code === 'own_request')).toBe(true);
    room.handleClientMessage('b2', { type: 'respondRequest', id: req!.id, accept: true });
    expect(room.speed).toBe(3);
    expect(room.settings.speed).toBe(3);
    expect(sent.get('a1')!.some((m) => m.type === 'speed' && m.speed === 3)).toBe(true);

    // One pending request at a time; a rejected team request triggers cooldown for that requester only.
    room.handleClientMessage('b1', { type: 'setSpeed', speed: 2 });
    const pending = (sent.get('a1')!.filter((m) => m.type === 'state').pop() as Extract<ServerMessage, { type: 'state' }>).request!;
    expect(pending.targetIds.sort()).toEqual(['a1', 'a2']);
    room.handleClientMessage('a1', { type: 'setSpeed', speed: 1 });
    expect(sent.get('a1')!.some((m) => m.type === 'error' && m.code === 'request_pending')).toBe(true);
    room.handleClientMessage('a2', { type: 'respondRequest', id: pending.id, accept: false });
    expect(room.speed).toBe(3);
    room.handleClientMessage('b1', { type: 'setSpeed', speed: 1 });
    expect(sent.get('b1')!.some((m) => m.type === 'error' && m.code === 'request_cooldown')).toBe(true);
    // b2 was not the rejected requester, so b2 can still request.
    room.handleClientMessage('b2', { type: 'setSpeed', speed: 2 });
    const next = (sent.get('a1')!.filter((m) => m.type === 'state').pop() as Extract<ServerMessage, { type: 'state' }>).request;
    expect(next).toMatchObject({ kind: 'speed', speed: 2, requestedBy: 'b2' });
  });

  it('rejects pause requests outside versus modes and keeps non-versus permission rules', () => {
    const manager = new RoomManager({ snapshotRateHz: 20 });
    const sent: ServerMessage[] = [];
    const created = manager.connect({ id: 'p1', send: (m) => sent.push(m) }, {
      type: 'join', version: PROTOCOL_VERSION,
      create: { rules: rules({ startingCredits: 2000 }) },
      player: { name: 'p1', card: cardFor('p1', 2) },
    });
    expect(created.ok).toBe(true);
    const room = created.room!;
    expect(created.room!.sim.modeState).toBeNull();
    manager.connect({ id: 'p2', send: () => undefined }, {
      type: 'join', version: PROTOCOL_VERSION, roomId: room.id, player: { name: 'p2', card: cardFor('p2', 2) },
    });
    room.setReadyFrom('p2', true);
    expect(room.startGameFrom('p1')).toBe(true);
    room.handleClientMessage('p1', { type: 'requestPause', paused: true });
    expect(room.paused).toBe(false);
    expect(sent.some((m) => m.type === 'error' && m.code === 'pause_unavailable')).toBe(true);
    // Host has changeSpeed and changes co-op speed immediately, without a request.
    room.handleClientMessage('p1', { type: 'setSpeed', speed: 2 });
    expect(room.speed).toBe(2);
    const state = sent.filter((m) => m.type === 'state').pop() as Extract<ServerMessage, { type: 'state' }>;
    expect(state.request).toBeNull();
    expect(state.paused).toBe(false);
  });
});
