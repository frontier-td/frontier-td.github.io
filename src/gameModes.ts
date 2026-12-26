// Plain-language explanation of every mode shown in the UI, including what is
// actually playable today and what is still only planned.

export type GameModeStatus = 'available' | 'alias' | 'planned';

export interface GameModeGuideEntry {
  id: 'local' | 'team-survival' | 'pve' | 'pvp' | 'team-vs-team';
  name: string;
  status: GameModeStatus;
  statusLabel: string;
  players: string;
  goal: string;
  summary: string;
  detail: string;
}

export const GAME_MODES_GUIDE: readonly GameModeGuideEntry[] = [
  {
    id: 'local',
    name: 'Local Play',
    status: 'available',
    statusLabel: 'Playable',
    players: '1 player',
    goal: 'Survive the waves',
    summary: 'Solo tower defence. You against AI waves — no other players.',
    detail: 'You control every wall, tower, upgrade and credit. Pick Quick Survival, Endless or Daily Challenge and edit the rules before starting.',
  },
  {
    id: 'team-survival',
    name: 'Team Survival',
    status: 'available',
    statusLabel: 'Playable · Co-op',
    players: '1–8 players',
    goal: 'Defend one shared base',
    summary: 'Co-op. Everyone shares one base, one credit pool and every defence.',
    detail: 'All players are on the same team. Every commander can spend the shared credits, build on the same grid and start waves. Win together by surviving every wave.',
  },
  {
    id: 'pve',
    name: 'PvE / Co-op',
    status: 'alias',
    statusLabel: 'Same as Team Survival',
    players: '1–8 players',
    goal: 'Defend one shared base',
    summary: 'Not a separate mode yet — it uses Team Survival rules.',
    detail: 'For now this is another label for the same shared-base co-op match. There are no separate PvE objectives yet.',
  },
  {
    id: 'pvp',
    name: 'PvP',
    status: 'planned',
    statusLabel: 'Not available yet',
    players: 'Planned: free-for-all',
    goal: 'Last base standing',
    summary: 'Planned: every commander has their own base; the last base standing wins.',
    detail: 'Not playable in this build. PvP is intended as free-for-all versus, not a team mode. Old PvP rooms created here currently run shared-base co-op rules.',
  },
  {
    id: 'team-vs-team',
    name: 'Team vs Team',
    status: 'planned',
    statusLabel: 'Not available yet',
    players: 'Planned: two squads',
    goal: 'Beat the other squad',
    summary: 'Planned: two squads each defend their own base; the last squad with a base standing wins.',
    detail: 'Not playable in this build. Team vs Team is separate from PvP and from shared-base Team Survival. Old Team vs Team rooms currently run shared-base co-op rules.',
  },
];
