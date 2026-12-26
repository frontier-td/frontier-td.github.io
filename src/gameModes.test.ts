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

  it('marks only Local Play and Team Survival as distinct playable modes', () => {
    const playable = GAME_MODES_GUIDE.filter((mode) => mode.status === 'available').map((mode) => mode.id);
    expect(playable).toEqual(['local', 'team-survival']);
    const pve = GAME_MODES_GUIDE.find((mode) => mode.id === 'pve')!;
    expect(pve.status).toBe('alias');
    expect(pve.summary).toMatch(/not a separate mode/i);
  });

  it('defines PvP and Team vs Team as separate planned versus modes, not co-op', () => {
    const pvp = GAME_MODES_GUIDE.find((mode) => mode.id === 'pvp')!;
    const tvt = GAME_MODES_GUIDE.find((mode) => mode.id === 'team-vs-team')!;
    expect(pvp.status).toBe('planned');
    expect(tvt.status).toBe('planned');
    expect(pvp.players).toMatch(/free-for-all/i);
    expect(tvt.players).toMatch(/two squads/i);
    expect(pvp.summary).toMatch(/own base/i);
    expect(tvt.summary).toMatch(/two squads each defend their own base/i);
    expect(pvp.detail).toMatch(/not playable in this build/i);
    expect(tvt.detail).toMatch(/separate from PvP.*Team Survival/i);
  });
});
