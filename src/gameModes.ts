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
    summary: 'Co-op. Everyone shares one base and space, but each commander has their own wallet and income.',
    detail:
      'All players share the same grid and command base. Kills by your defences and wave bonuses pay your own wallet, so every commander builds, upgrades and contributes to the shared survival effort with their own credits. Win by surviving every wave; the whole squad loses if the shared base falls.',
  },
  {
    id: 'pve',
    name: 'PvE / Co-op',
    status: 'alias',
    statusLabel: 'Same as Team Survival',
    players: '1–8 players',
    goal: 'Defend one shared base',
    summary: 'Alias for Team Survival — shared base and space, individual wallets.',
    detail: 'PvE rooms use the exact Team Survival rules: one shared base and grid, each commander with their own income and wallet.',
  },
  {
    id: 'pvp',
    name: 'PvP',
    status: 'available',
    statusLabel: 'Playable · Free-for-all',
    players: '1–8 players',
    goal: 'Last base standing',
    summary: 'Every commander gets an equal divided territory, its own base and its own wallet. The same wave marches on every base.',
    detail:
      'The unlimited canvas is split into equal strips separated by permanent divider walls, with open north and south edges so no commander is ever landlocked and every base always has a reachable spawn route. The same enemy wave is sent to every base. Build only inside your own territory. Kills and wave bonuses pay your own wallet. Lose when your base falls; win as the last base standing, or with the highest surviving base health if several remain after the final wave.',
  },
  {
    id: 'team-vs-team',
    name: 'Team vs Team',
    status: 'available',
    statusLabel: 'Playable · Two squads',
    players: '2–8 players',
    goal: 'Beat the other squad',
    summary: 'Two squads each share one divided team territory and base, with individual wallets. The same wave is sent to both team bases.',
    detail:
      'Players alternate into Alpha and Beta squads. Each squad gets an equal territory separated by a permanent divider wall, open to the frontier so neither squad can be landlocked. Teammates share their squad base and building space, but each commander earns and spends their own credits. Lose your squad base and your squad is eliminated; the last squad with a base standing wins, or the squad with the higher surviving base health after the final wave.',
  },
];
