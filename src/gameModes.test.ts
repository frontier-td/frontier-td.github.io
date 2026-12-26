import { describe, expect, it } from 'vitest';
import { GAME_MODES_GUIDE } from './gameModes';

describe('game modes field manual', () => {
  it('explicitly lists every mode with status, players, goal and explanation', () => {
    expect(GAME_MODES_GUIDE.map((mode) => mode.id)).toEqual(['local', 'team-survival', 'pve', 'pvp', 'team-vs-team']);
    for (const mode of GAME_MODES_GUIDE) {
      expect(mode.name.length).toBeGreaterThan(0);
      expect(mode.statusLabel.length).toBeGreaterThan(0);
      expect(mode.players.length).toBeGreaterThan(0);
      expect(mode.goal.length).toBeGreaterThan(0);
      expect(mode.summary.length).toBeGreaterThan(10);
      expect(mode.detail.length).toBeGreaterThan(20);
    }
  });

  it('marks Local Play, Team Survival, PvP and Team vs Team as playable, with PvE as a Team Survival alias', () => {
    const playable = GAME_MODES_GUIDE.filter((mode) => mode.status === 'available').map((mode) => mode.id);
    expect(playable).toEqual(['local', 'team-survival', 'pvp', 'team-vs-team']);
    const pve = GAME_MODES_GUIDE.find((mode) => mode.id === 'pve')!;
    expect(pve.status).toBe('alias');
    expect(pve.summary).toMatch(/alias for team survival/i);
    expect(pve.detail).toMatch(/own income and wallet/i);
  });

  it('defines real PvP and Team vs Team versus rules distinct from Team Survival co-op', () => {
    const pvp = GAME_MODES_GUIDE.find((mode) => mode.id === 'pvp')!;
    const tvt = GAME_MODES_GUIDE.find((mode) => mode.id === 'team-vs-team')!;
    const coop = GAME_MODES_GUIDE.find((mode) => mode.id === 'team-survival')!;
    expect(pvp.status).toBe('available');
    expect(tvt.status).toBe('available');
    expect(pvp.statusLabel).toMatch(/free-for-all/i);
    expect(tvt.statusLabel).toMatch(/two squads/i);
    expect(pvp.summary).toMatch(/equal divided territory.*own base.*own wallet/i);
    expect(tvt.summary).toMatch(/two squads each share one divided team territory and base.*individual wallets/i);
    expect(pvp.detail).toMatch(/divider walls/i);
    expect(pvp.detail).toMatch(/never landlocked|no commander is ever landlocked/i);
    expect(pvp.detail).toMatch(/same enemy wave|same wave/i);
    expect(pvp.detail).toMatch(/last base standing/i);
    expect(tvt.detail).toMatch(/Alpha and Beta squads/i);
    expect(tvt.detail).toMatch(/last squad with a base standing wins/i);
    expect(pvp.detail).not.toMatch(/not playable|planned/i);
    expect(tvt.detail).not.toMatch(/not playable|planned/i);
    expect(coop.summary).toMatch(/own wallet and income/i);
    expect(coop.detail).toMatch(/share the same grid/i);
  });
});
