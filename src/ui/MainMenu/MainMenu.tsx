import { lazy, Suspense, useCallback, useState, type CSSProperties } from 'react';
import type { GameRules, SaveGame } from '../../sim/types';
import type { NetworkOptions } from '../../multiplayer/protocol';
import { getLocalPlayerCard } from '../../multiplayer/playerCard';
import {
  DEFAULT_LOBBY_STATE,
  NAV_ITEMS,
  lobbyScene,
  type LobbySection,
  type LobbyState,
} from '../../lobby';
import { useSettings } from '../../settings';
import { useProgression } from '../../Game/Progression/useProgression';
import { LOBBY_ART } from '../common/lobbyArt';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { LobbyPlay } from '../LobbyPlay/LobbyPlay';
import { ServiceRecordDialog } from '../ServiceRecordDialog/ServiceRecordDialog';
import {
  IconGlobe,
  IconMods,
  IconPlay,
  IconResearch,
  IconSettings,
  IconTrophy,
} from '../common/icons';

// Secondary destinations load on demand so the lobby shell stays lightweight.
const ChallengesScreen = lazy(() => import('../ChallengesScreen/ChallengesScreen').then((module) => ({ default: module.ChallengesScreen })));
const ResearchScreen = lazy(() => import('../ResearchScreen/ResearchScreen').then((module) => ({ default: module.ResearchScreen })));
const ModsScreen = lazy(() => import('../ModsScreen/ModsScreen').then((module) => ({ default: module.ModsScreen })));
const SettingsScreen = lazy(() => import('../SettingsScreen/SettingsScreen').then((module) => ({ default: module.SettingsScreen })));
const ServerSettingsScreen = lazy(() => import('../ServerSettingsScreen/ServerSettingsScreen').then((module) => ({ default: module.ServerSettingsScreen })));
const ModStudio = lazy(() => import('../ModStudio/ModStudio').then((module) => ({ default: module.ModStudio })));

interface MainMenuProps {
  save: SaveGame | null;
  saveLoading: boolean;
  onDeploy: (rules: GameRules) => void;
  onConnectMultiplayer: (rules: GameRules, network: NetworkOptions) => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
}

const NAV_ICONS: Record<LobbySection, typeof IconPlay> = {
  play: IconPlay,
  challenges: IconTrophy,
  research: IconResearch,
  mods: IconMods,
  server: IconGlobe,
  settings: IconSettings,
};

function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M32 5l22 12.5v29L32 59 10 46.5v-29z" fill="#101510" stroke="#879d55" strokeWidth="2.2" />
      <path d="M32 16l13 7.5v17L32 48l-13-7.5v-17z" fill="none" stroke="rgba(135,157,85,0.42)" strokeWidth="1.2" />
      <path d="M32 12v40M13 22l38 20M51 22L13 42" stroke="rgba(135,157,85,0.18)" strokeWidth="1" />
      <circle cx="32" cy="32" r="5.5" fill="#a4bd70" />
      <circle cx="32" cy="32" r="11" fill="none" stroke="rgba(135,157,85,0.7)" strokeWidth="1.4" />
    </svg>
  );
}

export function MainMenu({ save, saveLoading, onDeploy, onConnectMultiplayer, onContinue, onDiscardSave }: MainMenuProps) {
  const settings = useSettings();
  const progression = useProgression();
  const [lobby, setLobby] = useState<LobbyState>({ ...DEFAULT_LOBBY_STATE });
  const [studioOpen, setStudioOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // The trading card and header badge both represent the current local player,
  // online or offline. Card preferences are stored locally and sent when joining.
  const playerCard = getLocalPlayerCard();
  const scene = lobbyScene(lobby);
  const art = LOBBY_ART[scene];
  const animateBackground = settings.backgroundEffects && !settings.reducedMotion;

  const go = useCallback((section: LobbySection) => {
    setLobby((prev) => (prev.activeSection === section ? prev : { ...prev, activeSection: section }));
  }, []);

  const patchLobby = useCallback((patch: Partial<LobbyState>) => {
    setLobby((prev) => ({ ...prev, ...patch }));
  }, []);

  const deployArcade = useCallback(
    (rules: GameRules) => {
      onDeploy(rules);
    },
    [onDeploy],
  );

  return (
    <div className={`lobby-root lobby-section-${lobby.activeSection} ${animateBackground ? 'bg-animated' : 'bg-static'}`}>
      <a className="skip-link" href="#lobby-stage">
        Skip to content
      </a>

      <div className="lobby-bg" aria-hidden="true">
        <img key={art.src} className="lobby-bg-img" src={art.src} alt="" decoding="async" draggable={false} />
        <div className="lobby-bg-scrim" />
        <div className="lobby-bg-vignette" />
        {animateBackground && (
          <div className="lobby-atmosphere">
            <span />
            <span />
            <span />
          </div>
        )}
      </div>

      <div className="lobby-shell">
        <header className="lobby-header">
          <button type="button" className="lobby-header-brand" onClick={() => go('play')} aria-label="FRONTIER — go to Play" title="FRONTIER">
            <BrandMark size={32} />
            <span className="lobby-brand-word">FRONTIER</span>
          </button>

          <nav className="lobby-nav" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = NAV_ICONS[item.id];
              const active = lobby.activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`lobby-nav-item ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  title={item.description}
                  onClick={() => go(item.id)}
                >
                  <span className="lobby-nav-icon" aria-hidden="true">
                    <Icon size={15} />
                  </span>
                  <span className="lobby-nav-label">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="lobby-header-right">
            <button
              type="button"
              className="player-badge"
              aria-label={`${playerCard.username}, level ${progression.profile.level} — open service record`}
              aria-haspopup="dialog"
              aria-expanded={profileOpen}
              title="Open service record"
              onClick={() => setProfileOpen(true)}
            >
              <span className="player-avatar" aria-hidden="true" style={{ '--player-accent': playerCard.accent } as CSSProperties}>
                <PlayerAvatar avatar={playerCard.avatar} name={playerCard.username} />
              </span>
              <span className="player-copy">
                <span className="player-name">{playerCard.username}</span>
                <span className="player-status">Local profile</span>
              </span>
              <span className="player-level" aria-label={`Level ${progression.profile.level}`}>
                LV {progression.profile.level}
              </span>
            </button>
          </div>
        </header>

        <main id="lobby-stage" className={`lobby-stage lobby-stage-${lobby.activeSection}`} tabIndex={-1}>
          <div key={lobby.activeSection} className="lobby-section">
            {lobby.activeSection === 'play' && (
              <LobbyPlay
                state={lobby}
                card={playerCard}
                save={save}
                saveLoading={saveLoading}
                onChange={patchLobby}
                onContinue={onContinue}
                onDiscardSave={onDiscardSave}
                onDeployArcade={deployArcade}
                onConnectMultiplayer={onConnectMultiplayer}
                onOpenResearch={() => go('research')}
                onOpenProfile={() => setProfileOpen(true)}
              />
            )}
            {lobby.activeSection === 'challenges' && (
              <Suspense
                fallback={
                  <div className="lobby-section-loading" role="status">
                    Loading Challenges…
                  </div>
                }
              >
                <ChallengesScreen onBackToPlay={() => go('play')} onDeploy={onDeploy} />
              </Suspense>
            )}
            {lobby.activeSection === 'research' && (
              <Suspense
                fallback={
                  <div className="lobby-section-loading" role="status">
                    Loading Research…
                  </div>
                }
              >
                <ResearchScreen onBackToPlay={() => go('play')} />
              </Suspense>
            )}
            {lobby.activeSection === 'mods' && (
              <Suspense
                fallback={
                  <div className="lobby-section-loading" role="status">
                    Loading Mod Manager…
                  </div>
                }
              >
                <ModsScreen onOpenStudio={() => setStudioOpen(true)} />
              </Suspense>
            )}
            {lobby.activeSection === 'server' && (
              <Suspense
                fallback={
                  <div className="lobby-section-loading" role="status">
                    Loading Server settings…
                  </div>
                }
              >
                <ServerSettingsScreen />
              </Suspense>
            )}
            {lobby.activeSection === 'settings' && (
              <Suspense
                fallback={
                  <div className="lobby-section-loading" role="status">
                    Loading Settings…
                  </div>
                }
              >
                <SettingsScreen />
              </Suspense>
            )}
          </div>
        </main>
      </div>

      {profileOpen && <ServiceRecordDialog displayName={playerCard.username} onClose={() => setProfileOpen(false)} />}

      {studioOpen && (
        <Suspense
          fallback={
            <div className="lobby-loading-overlay" role="status">
              Loading Mod Studio…
            </div>
          }
        >
          <ModStudio onClose={() => setStudioOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
