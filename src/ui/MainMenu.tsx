import { lazy, Suspense, useCallback, useState } from 'react';
import type { GameRules, SaveGame } from '../sim/types';
import {
  DEFAULT_LOBBY_STATE,
  DEFAULT_PLAYER_IDENTITY,
  NAV_ITEMS,
  lobbyScene,
  type LobbySection,
  type LobbyState,
  type PlayerIdentity,
} from '../lobby';
import { useSettings } from '../settings';
import { LOBBY_ART } from './lobbyArt';
import { LobbyPlay } from './LobbyPlay';
import { CareerBriefing } from './CareerBriefing';
import { ServiceRecordDialog } from './ServiceRecordDialog';
import {
  IconMods,
  IconPlay,
  IconResearch,
  IconSettings,
  IconUser,
} from './icons';

// Secondary destinations load on demand so the lobby shell stays lightweight.
const ResearchScreen = lazy(() => import('./ResearchScreen').then((module) => ({ default: module.ResearchScreen })));
const ModsScreen = lazy(() => import('./ModsScreen').then((module) => ({ default: module.ModsScreen })));
const SettingsScreen = lazy(() => import('./SettingsScreen').then((module) => ({ default: module.SettingsScreen })));
const ModStudio = lazy(() => import('./ModStudio').then((module) => ({ default: module.ModStudio })));

interface MainMenuProps {
  save: SaveGame | null;
  saveLoading: boolean;
  onDeploy: (rules: GameRules) => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
}

const NAV_ICONS: Record<LobbySection, typeof IconPlay> = {
  play: IconPlay,
  research: IconResearch,
  mods: IconMods,
  settings: IconSettings,
};

function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
      <path d="M32 5l22 12.5v29L32 59 10 46.5v-29z" fill="#081923" stroke="#42ddf5" strokeWidth="2.2" />
      <path d="M32 16l13 7.5v17L32 48l-13-7.5v-17z" fill="none" stroke="rgba(66,221,245,0.35)" strokeWidth="1.2" />
      <path d="M32 12v40M13 22l38 20M51 22L13 42" stroke="rgba(66,221,245,0.14)" strokeWidth="1" />
      <circle cx="32" cy="32" r="5.5" fill="#42ddf5" />
      <circle cx="32" cy="32" r="11" fill="none" stroke="rgba(255,181,71,0.6)" strokeWidth="1.4" />
    </svg>
  );
}

function PlayerAvatar({ identity }: { identity: PlayerIdentity }) {
  if (identity.avatar === 'default') {
    return <IconUser size={19} />;
  }
  return <img src={identity.avatar} alt="" />;
}

export function MainMenu({ save, saveLoading, onDeploy, onContinue, onDiscardSave }: MainMenuProps) {
  const settings = useSettings();
  const [lobby, setLobby] = useState<LobbyState>({ ...DEFAULT_LOBBY_STATE });
  // Central player identity for the lobby; replace this state with account/profile data later.
  const [identity] = useState<PlayerIdentity>({ ...DEFAULT_PLAYER_IDENTITY });
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const scene = lobbyScene(lobby);
  const art = LOBBY_ART[scene];
  const activeNav = NAV_ITEMS.find((item) => item.id === lobby.activeSection) ?? NAV_ITEMS[0];
  const animateBackground = settings.backgroundEffects && !settings.reducedMotion;

  const go = useCallback((section: LobbySection) => {
    setLobby((prev) => (prev.activeSection === section ? prev : { ...prev, activeSection: section }));
  }, []);

  const patchLobby = useCallback((patch: Partial<LobbyState>) => {
    setLobby((prev) => ({ ...prev, ...patch }));
  }, []);

  const deployCareer = useCallback(
    (rules: GameRules) => {
      setBriefingOpen(false);
      onDeploy(rules);
    },
    [onDeploy],
  );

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
        <aside className="lobby-rail">
          <button type="button" className="lobby-rail-brand" onClick={() => go('play')} aria-label="FRONTIER — go to Play" title="FRONTIER">
            <BrandMark />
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
                    <Icon size={21} />
                  </span>
                  <span className="lobby-nav-label">{item.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="lobby-rail-foot" aria-hidden="true">
            <span>FRONTIER</span>
            <span>Field build</span>
          </div>
        </aside>

        <div className="lobby-main">
          <header className="lobby-topbar">
            <div className="lobby-topbar-brand">
              <BrandMark size={28} />
              <span>FRONTIER</span>
            </div>
            <div className="lobby-crumb" aria-label={`Current destination: ${activeNav.label}`}>
              <span>Frontier Command</span>
              <span className="lobby-crumb-sep" aria-hidden="true">
                /
              </span>
              <span className="lobby-crumb-current">{activeNav.label}</span>
            </div>
            <button
              type="button"
              className="player-badge"
              aria-label={`${identity.displayName} — open service record`}
              aria-haspopup="dialog"
              aria-expanded={profileOpen}
              title="Open service record"
              onClick={() => setProfileOpen(true)}
            >
              <span className="player-avatar" aria-hidden="true">
                <PlayerAvatar identity={identity} />
              </span>
              <span className="player-copy">
                <span className="player-name">{identity.displayName}</span>
                <span className="player-status">Local profile</span>
              </span>
            </button>
          </header>

          <main id="lobby-stage" className={`lobby-stage lobby-stage-${lobby.activeSection}`} tabIndex={-1}>
            <div key={lobby.activeSection} className="lobby-section">
              {lobby.activeSection === 'play' && (
                <LobbyPlay
                  state={lobby}
                  save={save}
                  saveLoading={saveLoading}
                  onChange={patchLobby}
                  onStartCareer={() => setBriefingOpen(true)}
                  onNewCareer={() => setBriefingOpen(true)}
                  onContinue={onContinue}
                  onDiscardSave={onDiscardSave}
                  onDeployArcade={deployArcade}
                  onOpenResearch={() => go('research')}
                />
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
      </div>

      {briefingOpen && <CareerBriefing hasSavedCareer={Boolean(save)} onDeploy={deployCareer} onClose={() => setBriefingOpen(false)} />}
      {profileOpen && <ServiceRecordDialog displayName={identity.displayName} onClose={() => setProfileOpen(false)} />}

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
