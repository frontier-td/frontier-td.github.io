// Concise, scannable rule summaries shown on the pre-deployment loading screen.
// Pure data builder so the wording and mode distinctions are easy to test.

import type { GameRules } from './sim/types';
import type { RulesDraft } from './sim/rules';
import { formatCredits, formatNumber } from './engine/format';
import {
  MULTIPLAYER_MODES,
  arcadeType,
  multiplayerMode,
  type ArcadeGameType,
  type MultiplayerMode,
} from './lobby';

export type BriefingContext = 'local' | 'multiplayer';

/** Pre-deployment loading/briefing durations: local 5s, multiplayer 8s. */
export const BRIEFING_LOAD_MS: Record<BriefingContext, number> = {
  local: 5000,
  multiplayer: 8000,
};

export function missionBriefingDurationMs(context: BriefingContext): number {
  return BRIEFING_LOAD_MS[context];
}

export interface MissionBriefingInput {
  context: BriefingContext;
  rules: GameRules;
  playerCount?: number;
  savedRunWave?: number | null;
}

export interface BriefingCard {
  id: 'squad' | 'objective' | 'economy';
  label: string;
  value: string;
  detail: string;
}

export interface BriefingCurrentMode {
  label: string;
  summary: string;
  detail: string;
}

export interface BriefingCondition {
  label: string;
  value: string;
}

export interface MissionBriefingContent {
  eyebrow: string;
  title: string;
  tag: string;
  headline: string;
  cards: BriefingCard[];
  mode: BriefingCurrentMode;
  conditions: BriefingCondition[];
  outcome: string;
}

function arcadeFromRules(rules: GameRules): ArcadeGameType {
  if (rules.presetId === 'arcade-endless') return 'endless';
  if (rules.presetId === 'arcade-daily') return 'daily';
  return 'quick-survival';
}

function multiplayerFromRules(rules: GameRules): MultiplayerMode {
  const match = MULTIPLAYER_MODES.find((mode) => rules.presetId === `multiplayer-${mode.id}`);
  if (match) return match.id;
  if (rules.gameMode === 'pvp') return 'pvp';
  if (rules.gameMode === 'team-vs-team') return 'team-vs-team';
  if (rules.gameMode === 'team-survival') return 'team-survival';
  return 'team-survival';
}

function waveValue(totalWaves: number): string {
  if (totalWaves === 0) return 'Endless defence';
  return `Survive ${totalWaves} wave${totalWaves === 1 ? '' : 's'}`;
}

function conditionList(rules: GameRules): BriefingCondition[] {
  const scaling = `${Number(rules.enemyScaling.toFixed(2))}×`;
  return [
    { label: 'Base health', value: formatNumber(rules.baseHealth) },
    { label: 'Starting credits', value: formatCredits(rules.startingCredits) },
    { label: 'Aircraft', value: rules.aircraftEnabled ? 'On' : 'Off' },
    { label: 'Enemy scaling', value: scaling },
  ];
}

function localBriefing(input: MissionBriefingInput): MissionBriefingContent {
  const { rules } = input;
  const format = arcadeType(arcadeFromRules(rules));
  const currentDraft: RulesDraft = {
    startingCredits: rules.startingCredits,
    baseHealth: rules.baseHealth,
    totalWaves: rules.totalWaves,
    aircraftEnabled: rules.aircraftEnabled,
    enemyScaling: rules.enemyScaling,
  };
  const custom = (Object.keys(format.draft) as (keyof RulesDraft)[]).some((key) => format.draft[key] !== currentDraft[key]);
  const savedWave = input.savedRunWave && input.savedRunWave > 0 ? input.savedRunWave : null;
  const waves = rules.totalWaves;

  return {
    eyebrow: savedWave ? `Local Play · Resume wave ${savedWave}` : 'Local Play · Mission briefing',
    title: format.name,
    tag: custom ? 'Solo · Custom rules' : format.dailySeed ? 'Solo · Daily challenge' : 'Solo defence',
    headline: savedWave
      ? `Resume at wave ${savedWave} and keep your command base alive.`
      : custom && format.id === 'endless'
        ? 'No final wave. Your custom Endless run — hold the line.'
        : custom
          ? `Your custom ${format.name} run. Keep the command base alive.`
          : format.id === 'endless'
            ? 'No final wave. See how long your defence holds.'
            : format.id === 'daily'
              ? 'One shared daily battlefield. Survive as long as you can.'
              : `Survive all ${waves} waves and protect the command base.`,
    cards: [
      {
        id: 'squad',
        label: 'Your role',
        value: 'Solo commander',
        detail: 'You control every wall, tower, upgrade and credit. No allies, no rival players.',
      },
      {
        id: 'objective',
        label: 'Objective',
        value: waveValue(waves),
        detail: waves === 0 ? 'Enemies march toward your base. Survive as long as you can.' : 'Enemies march toward your base. Clear every wave to win.',
      },
      {
        id: 'economy',
        label: 'Build & earn',
        value: 'Kills earn credits',
        detail: 'Spend credits on walls, turrets, upgrades, terrain and repairs.',
      },
    ],
    mode: {
      label: 'Local Play',
      summary: 'Solo defence. You against the waves — no other players.',
      detail: 'You alone control the base, credits, walls, towers and upgrades. There are no allies or rival players.',
    },
    conditions: conditionList(rules),
    outcome: waves === 0
      ? 'Lose if the command base reaches 0 HP. Endless has no final victory wave.'
      : `Win: survive wave ${waves} with the base alive. Lose: base health reaches 0.`,
  };
}

function multiplayerBriefing(input: MissionBriefingInput): MissionBriefingContent {
  const { rules } = input;
  const mode = multiplayerMode(multiplayerFromRules(rules));
  const players = Math.max(1, Math.round(input.playerCount ?? 1));
  const waves = rules.totalWaves;
  const commanders = `${players} commander${players === 1 ? '' : 's'}`;
  const waveGoal = waveValue(waves);

  if (mode.id === 'pvp') {
    return {
      eyebrow: 'Direct Connection · Mission briefing',
      title: mode.name,
      tag: 'Versus · Free-for-all',
      headline: `${commanders}. ${players === 1 ? 'One divided territory' : `${players} equal divided territories`}. Same wave, every base — last base standing wins.`,
      cards: [
        {
          id: 'squad',
          label: 'Your territory',
          value: `${commanders} · free-for-all`,
          detail: 'Every commander owns one equal strip of canvas, its own base and its own wallet. Permanent divider walls split the strips.',
        },
        {
          id: 'objective',
          label: 'Objective',
          value: waveGoal,
          detail: 'The same enemy wave marches on every base. Each strip keeps open north and south edges so no player is landlocked and enemies always have a route to every base.',
        },
        {
          id: 'economy',
          label: 'Build & earn',
          value: 'Own wallet · own territory',
          detail: 'Kills by your defences and wave bonuses pay only your wallet. You can only build, upgrade and sell inside your own territory.',
        },
      ],
      mode: {
        label: 'PvP',
        summary: 'Free-for-all in equal divided territories. Last base standing wins.',
        detail: `Each base faces the same wave independently. Your base falling eliminates you; if several bases survive the final wave, the highest surviving base health fraction wins.`,
      },
      conditions: conditionList(rules),
      outcome: waves === 0
        ? 'Endless: your base falling eliminates you; the last base standing wins.'
        : `Win: be the last base standing, or hold the highest base health fraction after wave ${waves}. Lose: your own base reaches 0 HP.`,
    };
  }

  if (mode.id === 'team-vs-team') {
    return {
      eyebrow: 'Direct Connection · Mission briefing',
      title: mode.name,
      tag: 'Versus · Two squads',
      headline: 'Alpha squad vs Beta squad. Two divided team territories, one surviving squad.',
      cards: [
        {
          id: 'squad',
          label: 'Your squad',
          value: `${commanders} · 2 squads`,
          detail: 'Players alternate into Alpha and Beta. Teammates share their squad’s divided territory and base, but not their wallets.',
        },
        {
          id: 'objective',
          label: 'Objective',
          value: waveGoal,
          detail: 'The same enemy wave is sent to both team bases. Divider walls split the two territories; each keeps open north and south edges so every base is always reachable.',
        },
        {
          id: 'economy',
          label: 'Build & earn',
          value: 'Own wallet · shared squad base',
          detail: 'Each commander earns and spends their own credits, and can build anywhere in their squad’s territory to defend the shared team base.',
        },
      ],
      mode: {
        label: 'Team vs Team',
        summary: 'Two squads, two divided bases, individual wallets. Last squad with a base standing wins.',
        detail: 'Losing your squad base eliminates the whole squad. If both bases survive the final wave, the squad with the higher surviving base health fraction wins.',
      },
      conditions: conditionList(rules),
      outcome: waves === 0
        ? 'Endless: losing your squad base eliminates your squad; the last squad with a base standing wins.'
        : `Win: eliminate the rival squad or hold the higher surviving base health fraction after wave ${waves}. Lose: your squad base reaches 0 HP.`,
    };
  }

  // Team Survival (and its PvE / Co-op alias): shared base/space, individual wallets.
  return {
    eyebrow: 'Direct Connection · Mission briefing',
    title: mode.name,
    tag: mode.id === 'pve' ? 'Co-op · PvE' : 'Co-op · Team Survival',
    headline: 'One squad. One shared base. Each commander earns their own credits.',
    cards: [
      {
        id: 'squad',
        label: 'Your squad',
        value: players === 1 ? '1 commander · one team' : `${commanders} · one team`,
        detail: 'Everyone shares the same grid and command base. Any commander can add walls, towers and upgrades anywhere in the shared space.',
      },
      {
        id: 'objective',
        label: 'Objective',
        value: waveGoal,
        detail: 'Protect the one shared command base together. There is no rival squad — every player contributes to the same survival effort.',
      },
      {
        id: 'economy',
        label: 'Build & earn',
        value: 'Own wallet · own income',
        detail: 'Each commander starts with their own credits and earns their own wave bonuses and kill income. Spending comes from your own wallet.',
      },
    ],
    mode: {
      label: mode.name,
      summary: mode.id === 'pve'
        ? 'Co-op alias: same rules as Team Survival.'
        : 'Co-op. One shared base and space; every commander has their own wallet and income.',
      detail: 'Team Survival lets all players occupy the same space and pool their defensive effort, while each player’s credits remain personal.',
    },
    conditions: conditionList(rules),
    outcome: waves === 0
      ? 'Endless: lose if the shared command base reaches 0 HP. There is no final victory wave.'
      : `Win: survive all ${waves} waves with the shared base alive. Lose: the shared base reaches 0 HP.`,
  };
}

export function buildMissionBriefing(input: MissionBriefingInput): MissionBriefingContent {
  return input.context === 'multiplayer' ? multiplayerBriefing(input) : localBriefing(input);
}
