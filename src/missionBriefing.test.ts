import { describe, expect, it } from 'vitest';
import { buildMissionBriefing } from './missionBriefing';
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

  it('describes multiplayer co-op rules accurately for team modes', () => {
    const content = buildMissionBriefing({
      context: 'multiplayer',
      rules: rules({ presetId: 'multiplayer-team-survival', presetName: 'Multiplayer · Team Survival', totalWaves: 15, baseHealth: 2600 }),
      playerCount: 3,
    });
    expect(content.title).toBe('Team Survival');
    expect(content.tag).toBe('Co-op · Team Survival');
    expect(content.headline).toMatch(/one squad/i);
    expect(content.cards[0].value).toBe('3 commanders · one team');
    expect(content.cards[0].detail).toMatch(/same side/i);
    expect(content.cards[1].value).toBe('Survive 15 waves');
    expect(content.mode.label).toBe('Team Survival');
    expect(content.mode.summary).toMatch(/shares one base.*one credit pool/i);
    expect(content.mode.detail).toMatch(/same grid/i);
    expect(content.outcome).toMatch(/win: survive all 15 waves/i);

    const soloHost = buildMissionBriefing({ context: 'multiplayer', rules: rules({ presetId: 'multiplayer-pve', totalWaves: 0 }), playerCount: 1 });
    expect(soloHost.title).toBe('PvE / Co-op');
    expect(soloHost.tag).toBe('Co-op · PvE');
    expect(soloHost.mode.label).toBe('PvE / Co-op');
    expect(soloHost.mode.summary).toMatch(/same shared-base rules as team survival/i);
    expect(soloHost.cards[0].value).toBe('1 commander · one team');
    expect(soloHost.cards[0].detail).toMatch(/only commander/i);
    expect(soloHost.cards[1].value).toBe('Endless defence');
  });

  it('labels PvP and Team vs Team as planned versus modes that still run co-op rules', () => {
    for (const id of ['pvp', 'team-vs-team'] as const) {
      const content = buildMissionBriefing({
        context: 'multiplayer',
        rules: rules({ presetId: `multiplayer-${id}`, presetName: `Multiplayer · ${id}` }),
        playerCount: 2,
      });
      expect(content.tag).toBe('Versus · planned');
      expect(content.headline).toMatch(/planned as a versus mode/i);
      expect(content.headline).toMatch(/shared-base co-op rules/i);
      expect(content.cards[0].value).toBe('Co-op rules active');
      expect(content.cards[0].detail).toMatch(/not implemented yet/i);
      expect(content.mode.label).toBe(id === 'pvp' ? 'PvP' : 'Team vs Team');
      expect(content.mode.summary).toMatch(/planned versus mode.*shared-base co-op/i);
      expect(content.mode.detail).toMatch(/no enemy players or separate teams yet/i);
      expect(content.outcome).toMatch(/not a versus match yet/i);
    }
  });
});
