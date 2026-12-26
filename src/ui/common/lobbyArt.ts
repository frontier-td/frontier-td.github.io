import battlefieldUrl from '../../assets/lobby/battlefield.svg';
import desertUrl from '../../assets/lobby/desert.svg';
import forestUrl from '../../assets/lobby/forest.svg';
import grasslandUrl from '../../assets/lobby/grassland.svg';
import snowUrl from '../../assets/lobby/snow.svg';
import type { LobbyScene } from '../../lobby';

export interface LobbyArt {
  src: string;
  caption: string;
  sector: string;
}

export const LOBBY_ART: Record<LobbyScene, LobbyArt> = {
  grassland: { src: grasslandUrl, caption: 'Grassland Frontier', sector: 'Sector 01' },
  forest: { src: forestUrl, caption: 'Verdant Reach', sector: 'Sector 02' },
  desert: { src: desertUrl, caption: 'Ashen Dunes', sector: 'Sector 03' },
  snow: { src: snowUrl, caption: 'Frostline Ridge', sector: 'Sector 04' },
  battlefield: { src: battlefieldUrl, caption: 'Highland Redoubt', sector: 'Sector 05' },
};
