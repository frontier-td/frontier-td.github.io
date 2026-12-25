import { describe, expect, it } from 'vitest';
import {
  ARCADE_TYPES,
  DEFAULT_LOBBY_STATE,
  DEFAULT_PLAYER_IDENTITY,
  arcadeType,
  buildArcadeRules,
  dailySeed,
  lobbyScene,
  lobbySelectionSummary,
  soloMode,
} from './lobby';

describe('lobby state', () => {
  it('opens on Play with Solo → Career as the default selection', () => {
    expect(DEFAULT_LOBBY_STATE.activeSection).toBe('play');
    expect(DEFAULT_LOBBY_STATE.mode).toBe('solo');
    expect(DEFAULT_LOBBY_STATE.soloMode).toBe('career');
    expect(DEFAULT_LOBBY_STATE.multiplayerServerType).toBe('community');
    expect(DEFAULT_LOBBY_STATE.multiplayerMode).toBe('team-survival');
    expect(DEFAULT_LOBBY_STATE.selectedServerId).toBeUndefined();
  });

  it('provides the default DemoPlayer identity centrally', () => {
    expect(DEFAULT_PLAYER_IDENTITY.displayName).toBe('DemoPlayer');
    expect(DEFAULT_PLAYER_IDENTITY.avatar).toBe('default');
    expect(DEFAULT_PLAYER_IDENTITY.id.length).toBeGreaterThan(0);
  });

  it('chooses an environmental scene for each destination and mode', () => {
    expect(lobbyScene(DEFAULT_LOBBY_STATE)).toBe('grassland');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, soloMode: 'arcade' })).toBe('desert');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, mode: 'multiplayer' })).toBe('battlefield');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, mode: 'multiplayer', multiplayerServerType: 'official' })).toBe('snow');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, activeSection: 'research' })).toBe('forest');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, activeSection: 'settings' })).toBe('snow');
  });

  it('describes Career differently when a saved campaign exists', () => {
    const fresh = lobbySelectionSummary(DEFAULT_LOBBY_STATE, false);
    const saved = lobbySelectionSummary(DEFAULT_LOBBY_STATE, true);
    expect(fresh.title).toBe('Career');
    expect(fresh.modeLabel).toBe('Solo');
    expect(fresh.description).not.toBe(saved.description);
    expect(saved.description).toMatch(/saved/i);
  });

  it('reflects Arcade and Multiplayer selections in the lobby summary', () => {
    const arcade = lobbySelectionSummary({ ...DEFAULT_LOBBY_STATE, soloMode: 'arcade', arcadeType: 'endless' }, false);
    expect(arcade.title).toBe('Arcade');
    expect(arcade.description).toMatch(/never ends/i);

    const multi = lobbySelectionSummary(
      { ...DEFAULT_LOBBY_STATE, mode: 'multiplayer', multiplayerServerType: 'official', multiplayerMode: 'pvp' },
      false,
    );
    expect(multi.modeLabel).toBe('Multiplayer');
    expect(multi.title).toBe('PvP');
    expect(multi.kicker).toBe('Official Servers');
    expect(multi.description).toMatch(/not available/i);
  });

  it('exposes three playable Arcade formats with real gameplay rules', () => {
    expect(ARCADE_TYPES.map((t) => t.id)).toEqual(['quick-survival', 'endless', 'daily']);
    for (const type of ARCADE_TYPES) {
      const rules = buildArcadeRules(type.id, 12345);
      expect(rules.seed).toBe(12345);
      expect(rules.presetId).toBe(`arcade-${type.id}`);
      expect(rules.presetName).toBe(`Arcade · ${type.name}`);
    }

    const quick = buildArcadeRules('quick-survival', 1);
    expect(quick.totalWaves).toBe(10);
    expect(quick.aircraftEnabled).toBe(false);

    const endless = buildArcadeRules('endless', 1);
    expect(endless.totalWaves).toBe(0);
  });

  it('builds a stable, day-specific seed for the Daily Challenge', () => {
    const a = new Date(2026, 11, 25, 9, 30);
    const b = new Date(2026, 11, 25, 23, 59);
    const nextDay = new Date(2026, 11, 26, 0, 1);
    expect(dailySeed(a)).toBe(dailySeed(b));
    expect(dailySeed(a)).not.toBe(dailySeed(nextDay));
    expect(buildArcadeRules('daily', undefined, a).seed).toBe(dailySeed(a));
    expect(buildArcadeRules('daily', undefined, nextDay).seed).not.toBe(buildArcadeRules('daily', undefined, a).seed);
    expect(arcadeType('daily').dailySeed).toBe(true);
    expect(soloMode('arcade').name).toBe('Arcade');
  });
});
