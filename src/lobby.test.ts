import { describe, expect, it } from 'vitest';
import {
  ARCADE_TYPES,
  DEFAULT_LOBBY_STATE,
  DEFAULT_PLAYER_IDENTITY,
  arcadeType,
  buildArcadeRules,
  buildLocalPlayRules,
  buildMultiplayerRules,
  dailySeed,
  isCustomLocalDraft,
  localPlayDraft,
  localPlaySeed,
  lobbyScene,
  lobbySelectionSummary,
  soloMode,
} from './lobby';

describe('lobby state', () => {
  it('opens on Play with Solo Arcade as the default selection', () => {
    expect(DEFAULT_LOBBY_STATE.activeSection).toBe('play');
    expect(DEFAULT_LOBBY_STATE.mode).toBe('solo');
    expect(DEFAULT_LOBBY_STATE.soloMode).toBe('arcade');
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
    expect(lobbyScene(DEFAULT_LOBBY_STATE)).toBe('desert');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, mode: 'multiplayer' })).toBe('battlefield');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, mode: 'multiplayer', multiplayerServerType: 'official' })).toBe('snow');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, activeSection: 'research' })).toBe('forest');
    expect(lobbyScene({ ...DEFAULT_LOBBY_STATE, activeSection: 'settings' })).toBe('snow');
  });

  it('describes Solo Arcade as the only lobby solo mode', () => {
    const summary = lobbySelectionSummary(DEFAULT_LOBBY_STATE, false);
    expect(summary.title).toBe('Arcade');
    expect(summary.modeLabel).toBe('Solo');
    expect(soloMode('arcade').name).toBe('Arcade');
  });

  it('reflects Arcade and Multiplayer selections in the lobby summary', () => {
    const arcade = lobbySelectionSummary({ ...DEFAULT_LOBBY_STATE, arcadeType: 'endless' }, false);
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

  it('builds real mode rulesets for multiplayer rooms', () => {
    const rules = buildMultiplayerRules('team-survival', 4242);
    expect(rules.seed).toBe(4242);
    expect(rules.presetId).toBe('multiplayer-team-survival');
    expect(rules.presetName).toContain('Multiplayer');
    expect(rules.gameMode).toBe('team-survival');
    expect(rules.totalWaves).toBeGreaterThanOrEqual(10);
    expect(rules.aircraftEnabled).toBe(false);
    const pvp = buildMultiplayerRules('pvp', 7);
    expect(pvp.presetId).toBe('multiplayer-pvp');
    expect(pvp.gameMode).toBe('pvp');
    const tvt = buildMultiplayerRules('team-vs-team', 8);
    expect(tvt.presetId).toBe('multiplayer-team-vs-team');
    expect(tvt.gameMode).toBe('team-vs-team');
    const pve = buildMultiplayerRules('pve', 9);
    expect(pve.presetId).toBe('multiplayer-pve');
    expect(pve.gameMode).toBe('team-survival');
  });

  it('uses the selected Arcade draft by default and applies custom Local Play rules and seeds', () => {
    const defaults = localPlayDraft(DEFAULT_LOBBY_STATE);
    expect(defaults).toEqual(arcadeType('quick-survival').draft);
    expect(isCustomLocalDraft(DEFAULT_LOBBY_STATE)).toBe(false);
    const base = buildLocalPlayRules(DEFAULT_LOBBY_STATE, new Date(2026, 11, 25));
    expect(base.presetName).toBe('Arcade · Quick Survival');
    expect(base.startingCredits).toBe(900);
    expect(base.totalWaves).toBe(10);

    const custom = {
      ...DEFAULT_LOBBY_STATE,
      localRules: { startingCredits: 1500, baseHealth: 3200, totalWaves: 0, aircraftEnabled: true, enemyScaling: 1.2 },
      localSeed: 777,
    };
    expect(isCustomLocalDraft(custom)).toBe(true);
    expect(localPlayDraft(custom)).toEqual(custom.localRules);
    expect(localPlaySeed(custom)).toBe(777);
    const rules = buildLocalPlayRules(custom);
    expect(rules.presetName).toBe('Arcade · Quick Survival · Custom');
    expect(rules.startingCredits).toBe(1500);
    expect(rules.baseHealth).toBe(3200);
    expect(rules.totalWaves).toBe(0);
    expect(rules.aircraftEnabled).toBe(true);
    expect(rules.enemyScaling).toBe(1.2);
    expect(rules.seed).toBe(777);

    const daily = { ...DEFAULT_LOBBY_STATE, arcadeType: 'daily' as const, localRules: { ...arcadeType('daily').draft, startingCredits: 1200 } };
    const day = new Date(2026, 11, 25, 12);
    expect(localPlaySeed(daily, day)).toBe(dailySeed(day));
    expect(buildLocalPlayRules(daily, day).seed).toBe(dailySeed(day));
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
