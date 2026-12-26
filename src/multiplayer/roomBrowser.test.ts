import { describe, expect, it } from 'vitest';
import {
  RoomScanError,
  parseOpenRooms,
  roomsEndpointForServer,
  scanOpenRooms,
} from './roomBrowser';

const roomPayload = {
  ok: true,
  rooms: [
    {
      id: 'K7M2Q',
      name: '  Friday Night Siege  ',
      phase: 'lobby',
      players: 2,
      maxPlayers: 4,
      minLevel: 3,
      host: 'RangerOne',
      status: 'lobby',
      createdAt: 1_700_000_000_000,
      enabledMods: ['core.overhaul', 42, '  '],
      speed: 2,
    },
    {
      id: 'K7M2Q',
      name: 'Duplicate id should be ignored',
      phase: 'lobby',
      players: 1,
      maxPlayers: 8,
    },
    {
      id: 'B2',
      name: '',
      phase: 'playing',
      players: 99,
      maxPlayers: 400,
      minLevel: -12,
      host: null,
      status: 'victory',
      createdAt: 'bad',
      enabledMods: 'nope',
      speed: 12,
    },
    { id: '', name: 'Missing id' },
    null,
  ],
};

describe('room browser discovery helpers', () => {
  it('derives the HTTP /rooms endpoint from any accepted server address', () => {
    expect(roomsEndpointForServer('192.168.1.20:8787')).toBe('http://192.168.1.20:8787/rooms');
    expect(roomsEndpointForServer('ws://localhost:8787/ws')).toBe('http://localhost:8787/rooms');
    expect(roomsEndpointForServer('wss://demo.trycloudflare.com/ws?x=1')).toBe('https://demo.trycloudflare.com/rooms');
    expect(roomsEndpointForServer('https://frontier.example.com')).toBe('https://frontier.example.com/rooms');
    expect(roomsEndpointForServer('not a server address')).toBeNull();
    expect(roomsEndpointForServer('ftp://example.com')).toBeNull();
  });

  it('sanitises room summaries, clamps values and removes duplicates', () => {
    const rooms = parseOpenRooms(roomPayload);
    expect(rooms).toHaveLength(2);
    expect(rooms[0]).toEqual({
      id: 'K7M2Q',
      name: 'Friday Night Siege',
      players: 2,
      maxPlayers: 4,
      minLevel: 3,
      host: 'RangerOne',
      status: 'lobby',
      createdAt: 1_700_000_000_000,
      enabledMods: ['core.overhaul'],
      speed: 2,
    });
    expect(rooms[1]).toMatchObject({
      id: 'B2',
      name: 'Lobby B2',
      players: 8,
      maxPlayers: 8,
      minLevel: 0,
      host: null,
      status: 'victory',
      createdAt: 0,
      enabledMods: [],
      speed: 3,
    });
  });

  it('returns an empty list for malformed room payloads', () => {
    expect(parseOpenRooms(null)).toEqual([]);
    expect(parseOpenRooms({})).toEqual([]);
    expect(parseOpenRooms({ rooms: 'nope' })).toEqual([]);
    expect(parseOpenRooms([])).toEqual([]);
  });

  it('scans a server and returns parsed open rooms', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify(roomPayload), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const result = await scanOpenRooms('wss://demo.example/ws', { fetchImpl: fakeFetch });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://demo.example/rooms');
    expect(calls[0].init?.method).toBe('GET');
    expect(result.endpoint).toBe('https://demo.example/rooms');
    expect(result.rooms.map((room) => room.id)).toEqual(['K7M2Q', 'B2']);
  });

  it('rejects invalid addresses before making a request', async () => {
    let called = false;
    const fakeFetch: typeof fetch = async () => {
      called = true;
      return new Response('{}');
    };
    await expect(scanOpenRooms('', { fetchImpl: fakeFetch })).rejects.toMatchObject({ code: 'invalid_address' });
    expect(called).toBe(false);
  });

  it('maps HTTP, malformed JSON and non-FRONTIER responses to readable errors', async () => {
    const httpError = await scanOpenRooms('localhost:8787', {
      fetchImpl: async () => new Response('not found', { status: 404 }),
    }).catch((error: unknown) => error);
    expect(httpError).toBeInstanceOf(RoomScanError);
    expect((httpError as RoomScanError).code).toBe('http');

    const badJson = await scanOpenRooms('localhost:8787', {
      fetchImpl: async () => new Response('<html>nope</html>', { status: 200 }),
    }).catch((error: unknown) => error);
    expect((badJson as RoomScanError).code).toBe('invalid_response');

    const wrongShape = await scanOpenRooms('localhost:8787', {
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    }).catch((error: unknown) => error);
    expect((wrongShape as RoomScanError).code).toBe('invalid_response');
  });

  it('reports network failures and timeouts with actionable messages', async () => {
    const networkError = await scanOpenRooms('localhost:8787', {
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    }).catch((error: unknown) => error);
    expect(networkError).toBeInstanceOf(RoomScanError);
    expect((networkError as RoomScanError).code).toBe('network');
    expect((networkError as RoomScanError).message).toMatch(/wss:\/\//);

    const timeoutError = await scanOpenRooms('localhost:8787', {
      timeoutMs: 5,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        }),
    }).catch((error: unknown) => error);
    expect(timeoutError).toBeInstanceOf(RoomScanError);
    expect((timeoutError as RoomScanError).code).toBe('timeout');
  });
});
