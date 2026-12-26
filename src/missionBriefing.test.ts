import { describe, expect, it } from 'vitest';
import { buildMissionBriefing, missionBriefingDurationMs } from './missionBriefing';
import type { GameRules } from './sim/types';

function rules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'arcade-quick-survival',
    presetName: 'Arcade · Quick Survival',
    startingCredits: 900,
    baseHealth: 2000,
    totalWaves: 10,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 123,
    ...over,
  };
}

describe('mission briefing content', () => {
  it('uses 5s local loading and 8s multiplayer loading durations', () => {
    expect(missionBriefingDurationMs('local')).toBe(5000);
    expect(missionBriefingDurationMs('multiplayer')).toBe(8000);
  });

  it('describes Local Play as solo defence with concise objective and conditions', () => {
    const content = buildMissionBriefing({ context: 'local', rules: rules() });
    expect(content.eyebrow).toBe('Local Play · Mission briefing');
    expect(content.title).toBe('Quick Survival');
    expect(content.tag).toBe('Solo defence');
    expect(content.headline).toMatch(/survive all 10 waves/i);
    expect(content.cards.map((card) => card.id)).toEqual(['squad', 'objective', 'economy']);
    expect(content.cards[0].value).toBe('Solo commander');
    expect(content.cards[1].value).toBe('Survive 10 waves');
    expect(content.mode).toEqual({
      label: 'Local Play',
      summary: 'Solo defence. You against the waves — no other players.',
      detail: 'You alone control the base, credits, walls, towers and upgrades. There are no allies or rival players.',
    });
    expect(content.conditions).toMatchObject([
      { label: 'Base health', value: '2,000' },
      { label: 'Starting credits', value: '£900' },
      { label: 'Aircraft', value: 'Off' },
      { label: 'Enemy scaling', value: '1×' },
    ]);
    expect(content.outcome).toMatch(/win: survive wave 10/i);
  });

  it('flags custom local rules, endless/no-final-wave runs and saved-run resumption', () => {
    const custom = buildMissionBriefing({
      context: 'local',
      rules: rules({ presetId: 'arcade-endless', startingCredits: 1500, totalWaves: 7, aircraftEnabled: true, enemyScaling: 1.2 }),
    });
    expect(custom.title).toBe('Endless');
    expect(custom.tag).toBe('Solo · Custom rules');
    expect(custom.headline).toMatch(/custom endless run/i);
    expect(custom.cards[1].value).toBe('Survive 7 waves');
    expect(custom.conditions.find((c) => c.label === 'Aircraft')?.value).toBe('On');

    const endless = buildMissionBriefing({ context: 'local', rules: rules({ presetId: 'arcade-endless', presetName: 'Arcade · Endless', totalWaves: 0 }) });
    expect(endless.cards[1].value).toBe('Endless defence');
    expect(endless.headline).toMatch(/no final wave/i);
    expect(endless.outcome).toMatch(/no final victory wave/i);

    const resumed = buildMissionBriefing({ context: 'local', rules: rules({ totalWaves: 15 }), savedRunWave: 6 });
    expect(resumed.eyebrow).toBe('Local Play · Resume wave 6');
    expect(resumed.headline).toMatch(/resume at wave 6/i);
  });

  it('describes Team Survival as a shared base/space with individual wallets and income', () => {
    const content = buildMissionBriefing({
      context: 'multiplayer',
      rules: rules({ presetId: 'multiplayer-team-survival', presetName: 'Multiplayer · Team Survival', gameMode: 'team-survival', totalWaves: 15, baseHealth: 2600 }),
      playerCount: 3,
    });
    expect(content.title).toBe('Team Survival');
    expect(content.tag).toBe('Co-op · Team Survival');
    expect(content.headline).toMatch(/one shared base/i);
    expect(content.cards[0].value).toBe('3 commanders · one team');
    expect(content.cards[0].detail).toMatch(/same grid/i);
    expect(content.cards[1].value).toBe('Survive 15 waves');
    expect(content.cards[2].value).toBe('Own wallet · own income');
    expect(content.mode.label).toBe('Team Survival');
    expect(content.mode.summary).toMatch(/shared base and space.*own wallet/i);
    expect(content.mode.detail).toMatch(/credits remain personal/i);
    expect(content.outcome).toMatch(/Win: survive all 15 waves/i);

    const soloHost = buildMissionBriefing({
      context: 'multiplayer',
      rules: rules({ presetId: 'multiplayer-pve', presetName: 'Multiplayer · PvE / Co-op', gameMode: 'team-survival', totalWaves: 0 }),
      playerCount: 1,
    });
    expect(soloHost.title).toBe('PvE / Co-op');
    expect(soloHost.tag).toBe('Co-op · PvE');
    expect(soloHost.mode.label).toBe('PvE / Co-op');
    expect(soloHost.mode.summary).toMatch(/same rules as Team Survival/i);
    expect(soloHost.cards[0].value).toBe('1 commander · one team');
    expect(soloHost.cards[1].value).toBe('Endless defence');
  });

  it('describes real PvP divided territories, identical waves and last-base victory', () => {
    const content = buildMissionBriefing({
      context: 'multiplayer',
      rules: rules({ presetId: 'multiplayer-pvp', presetName: 'Multiplayer · PvP', gameMode: 'pvp', totalWaves: 15 }),
      playerCount: 3,
    });
    expect(content.title).toBe('PvP');
    expect(content.tag).toBe('Versus · Free-for-all');
    expect(content.headline).toMatch(/3 equal divided territories/i);
    expect(content.headline).toMatch(/last base standing/i);
    expect(content.cards[0].value).toBe('3 commanders · free-for-all');
    expect(content.cards[0].detail).toMatch(/equal strip/i);
    expect(content.cards[1].detail).toMatch(/same enemy wave.*every base/i);
    expect(content.cards[1].detail).toMatch(/not.*landlocked|no player is landlocked/i);
    expect(content.cards[2].value).toBe('Own wallet · own territory');
    expect(content.mode.label).toBe('PvP');
    expect(content.mode.summary).toMatch(/divided territories/i);
    expect(content.outcome).toMatch(/last base standing/i);
    expect(content.outcome).toMatch(/highest base health fraction after wave 15/i);
    expect(content.outcome).not.toMatch(/planned|not a versus/i);
  });

  it('describes real Team vs Team as two divided squad bases with own wallets', () => {
    const content = buildMissionBriefing({
      context: 'multiplayer',
      rules: rules({ presetId: 'multiplayer-team-vs-team', presetName: 'Multiplayer · Team vs Team', gameMode: 'team-vs-team', totalWaves: 12 }),
      playerCount: 4,
    });
    expect(content.title).toBe('Team vs Team');
    expect(content.tag).toBe('Versus · Two squads');
    expect(content.headline).toMatch(/Alpha squad vs Beta squad/i);
    expect(content.cards[0].value).toBe('4 commanders · 2 squads');
    expect(content.cards[0].detail).toMatch(/share their squad’s divided territory and base/i);
    expect(content.cards[0].detail).toMatch(/not their wallets/i);
    expect(content.cards[1].detail).toMatch(/same enemy wave.*both team bases/i);
    expect(content.cards[2].value).toBe('Own wallet · shared squad base');
    expect(content.mode.label).toBe('Team vs Team');
    expect(content.outcome).toMatch(/eliminate the rival squad/i);
    expect(content.outcome).toMatch(/wave 12/i);
    expect(content.outcome).not.toMatch(/planned/i);
  });
});
