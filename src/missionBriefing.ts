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
  return match?.id ?? 'team-survival';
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
  const plannedVersus = mode.id === 'pvp' || mode.id === 'team-vs-team';
  const waves = rules.totalWaves;
  const commanders = `${players} commander${players === 1 ? '' : 's'}`;

  const squadDetail = plannedVersus
    ? `You selected ${mode.name}, but versus play is not implemented yet. Everyone currently defends the same base.`
    : players === 1
      ? 'You are the only commander in this room. Anyone who joins defends the same base with you.'
      : 'Everyone is on the same side. There are no enemy players in this build.';

  return {
    eyebrow: 'Direct Connection · Mission briefing',
    title: mode.name,
    tag: plannedVersus ? 'Versus · planned' : mode.id === 'pve' ? 'Co-op · PvE' : 'Co-op · Team Survival',
    headline: plannedVersus
      ? `${mode.name} is planned as a versus mode. This room runs shared-base co-op rules today.`
      : mode.id === 'pve'
        ? 'Co-op defence. Everyone shares one base and survives together.'
        : 'One squad. One shared base. Hold the line together.',
    cards: [
      {
        id: 'squad',
        label: 'Your squad',
        value: plannedVersus ? 'Co-op rules active' : `${commanders} · one team`,
        detail: squadDetail,
      },
      {
        id: 'objective',
        label: 'Objective',
        value: waveValue(waves),
        detail: 'Protect the shared command base from the frontier assault.',
      },
      {
        id: 'economy',
        label: 'Shared command',
        value: 'One base · one credit pool',
        detail: 'Every commander can build, upgrade and spend from the same reserves.',
      },
    ],
    mode: {
      label: mode.name,
      summary: plannedVersus
        ? 'Planned versus mode. This room runs shared-base co-op.'
        : mode.id === 'pve'
          ? 'Co-op. Same shared-base rules as Team Survival.'
          : 'Co-op. Everyone shares one base, one credit pool and all defences.',
      detail: plannedVersus
        ? 'No enemy players or separate teams yet — everyone defends the same base.'
        : 'Every commander can spend the same credits, place defences on the same grid and start waves together.',
    },
    conditions: conditionList(rules),
    outcome: plannedVersus
      ? `Selected ${mode.name} is not a versus match yet. ${waves === 0 ? 'Protect the shared base as long as you can.' : `Survive all ${waves} waves with the shared base alive.`}`
      : waves === 0
        ? 'Lose if the shared command base reaches 0 HP. Endless has no final victory wave.'
        : `Win: survive all ${waves} waves with the shared base alive. Lose: base health reaches 0.`,
  };
}

export function buildMissionBriefing(input: MissionBriefingInput): MissionBriefingContent {
  return input.context === 'multiplayer' ? multiplayerBriefing(input) : localBriefing(input);
}
