import { useCallback, useState, type FormEvent } from 'react';
import type { GameRules, SaveGame } from '../../sim/types';
import {
  ARCADE_TYPES,
  MULTIPLAYER_MODES,
  SERVER_TYPES,
  UPCOMING_ARCADE,
  arcadeType,
  buildArcadeRules,
  buildMultiplayerRules,
  lobbyScene,
  lobbySelectionSummary,
  multiplayerMode,
  serverType,
  type LobbyState,
} from '../../lobby';
import { formatCredits, formatNumber } from '../../engine/format';
import { LOBBY_ART } from '../common/lobbyArt';
import { dismissProgressionNotice } from '../../Game/Progression/profileService';
import { useProgression } from '../../Game/Progression/useProgression';
import { ModePopout } from '../ModePopout/ModePopout';
import { defaultServerUrl, isValidServerUrl, normalizeServerUrl, sanitizeRoomCode, type NetworkOptions } from '../../multiplayer/protocol';
import { getLocalPlayerCard } from '../../multiplayer/playerCard';
import { IconCheck, IconChevronDown, IconClose, IconGlobe, IconLock, IconPlay, IconTrash, IconUsers } from '../common/icons';

const MP_URL_STORAGE_KEY = 'frontier-mp-server-v1';

function loadServerUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(MP_URL_STORAGE_KEY);
      if (stored) return stored;
    }
  } catch {
    // storage unavailable
  }
  return defaultServerUrl();
}

interface LobbyPlayProps {
  state: LobbyState;
  save: SaveGame | null;
  saveLoading: boolean;
  onChange: (patch: Partial<LobbyState>) => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
  onDeployArcade: (rules: GameRules) => void;
  onConnectMultiplayer: (rules: GameRules, network: NetworkOptions) => void;
  onOpenResearch: () => void;
}

export function LobbyPlay({ state, save, saveLoading, onChange, onContinue, onDiscardSave, onDeployArcade, onConnectMultiplayer, onOpenResearch }: LobbyPlayProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const latestLevelUp = progression.notices[progression.notices.length - 1];
  const xpRatio = Math.min(1, profile.experience / Math.max(1, profile.experienceToNextLevel));
  const [modeOpen, setModeOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [mpServerUrl, setMpServerUrl] = useState(loadServerUrl);
  const [mpRoomCode, setMpRoomCode] = useState('');
  const [mpConnectError, setMpConnectError] = useState<string | null>(null);
  const [directOpen, setDirectOpen] = useState(false);
  const [djServer, setDjServer] = useState('');
  const [djRoom, setDjRoom] = useState('');
  const [djError, setDjError] = useState<string | null>(null);
  const closeMode = useCallback(() => setModeOpen(false), []);

  const summary = lobbySelectionSummary(state, Boolean(save));
  const art = LOBBY_ART[lobbyScene(state)];
  const arcade = arcadeType(state.arcadeType);
  const server = serverType(state.multiplayerServerType);
  const multiMode = multiplayerMode(state.multiplayerMode);

  const multiplayer = state.mode === 'multiplayer';

  const savedBase = save?.sim.structures.find((structure) => structure.kind === 'base');
  const savedBaseHp = savedBase?.hp ?? save?.rules.baseHealth ?? 0;

  let actionLabel = 'Play Arcade';
  let actionNote = `${arcade.meta} · Starts immediately with ${arcade.name} rules.`;
  let actionDisabled = false;
  let actionUnavailable = false;
  let action: () => void = () => onDeployArcade(buildArcadeRules(state.arcadeType));
  let ActionIcon = IconPlay;

  const mpServerOk = isValidServerUrl(mpServerUrl);
  const persistServerUrl = (): void => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MP_URL_STORAGE_KEY, mpServerUrl.trim());
    } catch {
      // ignore storage failures
    }
  };
  const hostMultiplayerRoom = (): void => {
    if (!multiplayer || state.multiplayerServerType !== 'community') return;
    const url = normalizeServerUrl(mpServerUrl);
    if (!url) {
      setMpConnectError('Enter the host IP:port (for example 192.168.1.20:8787) or a ws:// / wss:// address.');
      return;
    }
    setMpConnectError(null);
    setMpServerUrl(url);
    persistServerUrl();
    const rules = buildMultiplayerRules(state.multiplayerMode);
    const card = getLocalPlayerCard();
    onConnectMultiplayer(rules, {
      url,
      createRules: rules,
      createSettings: { name: `${card.username}'s lobby`, maxPlayers: 8, minLevel: 0, enabledMods: [] },
      playerName: card.username,
      playerCard: card,
    });
  };
  const joinMultiplayerRoom = (): void => {
    if (!multiplayer || state.multiplayerServerType !== 'community') return;
    const url = normalizeServerUrl(mpServerUrl);
    if (!url) {
      setMpConnectError('Enter the host IP:port (for example 192.168.1.20:8787) or a ws:// / wss:// address.');
      return;
    }
    setMpConnectError(null);
    persistServerUrl();
    const roomId = sanitizeRoomCode(mpRoomCode);
    const card = getLocalPlayerCard();
    // No room code means "join the first open lobby on this server".
    onConnectMultiplayer(buildMultiplayerRules(state.multiplayerMode), {
      url,
      ...(roomId ? { roomId } : {}),
      playerName: card.username,
      playerCard: card,
    });
  };

  const directUrlOk = isValidServerUrl(djServer);
  const openDirectJoin = (): void => {
    setDjServer(mpServerUrl);
    setDjRoom(mpRoomCode);
    setDjError(null);
    setDirectOpen(true);
  };
  const submitDirectJoin = (event: FormEvent): void => {
    event.preventDefault();
    const url = normalizeServerUrl(djServer);
    if (!url) {
      setDjError('Enter the host IP:port or a ws:// / wss:// address (for example 192.168.1.20:8787 or wss://your-tunnel.trycloudflare.com).');
      return;
    }
    const roomId = sanitizeRoomCode(djRoom);
    const card = getLocalPlayerCard();
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MP_URL_STORAGE_KEY, url);
    } catch {
      // storage unavailable
    }
    setDirectOpen(false);
    onConnectMultiplayer(buildMultiplayerRules(state.multiplayerMode), {
      url,
      ...(roomId ? { roomId } : {}),
      playerName: card.username,
      playerCard: card,
    });
  };

  if (multiplayer) {
    ActionIcon = IconUsers;
    if (state.multiplayerServerType === 'community') {
      actionLabel = 'Host Match';
      actionNote = mpServerOk
        ? `Open a pre-game lobby on ${normalizeServerUrl(mpServerUrl) ?? mpServerUrl.trim()} — set rules, generation, mods and level gating, chat, then start with friends or solo.`
        : 'Enter the server IP:port (e.g. 192.168.1.20:8787) or a ws:// / wss:// address to host.';
      actionDisabled = !mpServerOk;
      actionUnavailable = false;
      action = hostMultiplayerRoom;
    } else {
      actionLabel = 'Find Match';
      actionNote = `${server.name}: ${server.availability}`;
      actionDisabled = true;
      actionUnavailable = true;
      action = () => undefined;
    }
  }

  const waveTotal = save && save.rules.totalWaves > 0 ? ` of ${save.rules.totalWaves}` : save ? ' · Endless' : '';

  return (
    <section className="lobby-play" aria-label="Play lobby">
      <div className="lobby-play-main">
        {latestLevelUp && (
          <div className="levelup-banner" role="status" aria-live="polite">
            <span className="levelup-mark" aria-hidden="true">★</span>
            <div className="levelup-copy">
              <b>LEVEL UP!</b>
              <span>
                Level {latestLevelUp.fromLevel} → Level {latestLevelUp.toLevel} · +{latestLevelUp.researchPoints} Research Point{latestLevelUp.researchPoints === 1 ? '' : 's'} earned
              </span>
            </div>
            <div className="levelup-actions">
              <button type="button" className="levelup-open" onClick={onOpenResearch}>Open Research</button>
              <button type="button" className="levelup-dismiss" onClick={() => dismissProgressionNotice(latestLevelUp.id)}>Dismiss</button>
            </div>
          </div>
        )}

        <div className="lobby-progress" aria-label="Player progression">
          <div className="lp-level">
            <span>Level</span>
            <b>{profile.level}</b>
          </div>
          <div className="lp-xp">
            <div className="lp-xp-row">
              <span>Progress to level {profile.level + 1}</span>
              <b>{formatNumber(profile.experience)} / {formatNumber(profile.experienceToNextLevel)} XP</b>
            </div>
            <span className="lp-bar" aria-hidden="true"><i style={{ width: `${Math.round(xpRatio * 100)}%` }} /></span>
          </div>
          <button type="button" className="lp-rp" onClick={onOpenResearch} title="Open the research tree">
            <b>{profile.researchPoints}</b>
            <span>Research Point{profile.researchPoints === 1 ? '' : 's'}</span>
          </button>
        </div>

        <div className="lobby-mode-block">
          <p className="lobby-mode-meta">
            <span className="lobby-mode-pill">{summary.modeLabel}</span>
            <span className="lobby-mode-context">
              {multiplayer ? `${server.name} · ${multiMode.name}` : state.soloMode === 'arcade' ? `Arcade · ${arcade.name}` : 'Selected mode'}
            </span>
          </p>
          <h1 className="lobby-title">
            <button type="button" className="lobby-title-btn" onClick={() => setModeOpen(true)} aria-haspopup="dialog" aria-expanded={modeOpen}>
              <span>{summary.title}</span>
              <span className="lobby-title-change">
                Change <IconChevronDown size={18} />
              </span>
            </button>
          </h1>
          <p className="lobby-mode-kicker">{summary.kicker}</p>
          <p className="lobby-mode-desc">{summary.description}</p>
        </div>

        {!multiplayer && (
          <div className="lobby-inline-block lobby-arcade-block" aria-labelledby="lobby-arcade-label">
            <div className="lobby-inline-head">
              <span className="lobby-inline-label" id="lobby-arcade-label">
                Arcade format
              </span>
              <span className="lobby-inline-hint">Choose a short-session format</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Arcade format">
              {ARCADE_TYPES.map((type) => {
                const selected = state.arcadeType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={type.blurb}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ arcadeType: type.id, mode: 'solo', soloMode: 'arcade' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {type.name}
                  </button>
                );
              })}
            </div>
            <p className="lobby-inline-note">
              {arcade.blurb} <span className="lobby-inline-muted">In development: {UPCOMING_ARCADE.map((u) => u.name).join(', ')}.</span>
            </p>
          </div>
        )}

        {multiplayer && (
          <div className="lobby-inline-block lobby-multi-block" aria-label="Multiplayer options">
            <div className="lobby-inline-head">
              <span className="lobby-inline-label">Server category</span>
              <span className="lobby-inline-hint">Community servers are open to everyone</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Server category">
              {SERVER_TYPES.map((option) => {
                const selected = state.multiplayerServerType === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ multiplayerServerType: option.id, mode: 'multiplayer' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {option.name.replace(' Servers', '')}
                  </button>
                );
              })}
            </div>
            <div className="lobby-inline-head lobby-inline-head-second">
              <span className="lobby-inline-label">Game type</span>
              <span className="lobby-inline-hint">{multiMode.blurb}</span>
            </div>
            <div className="lobby-choice-row" role="radiogroup" aria-label="Multiplayer game type">
              {MULTIPLAYER_MODES.map((option) => {
                const selected = state.multiplayerMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    title={option.blurb}
                    className={`lobby-choice ${selected ? 'selected' : ''}`}
                    onClick={() => onChange({ multiplayerMode: option.id, mode: 'multiplayer' })}
                  >
                    {selected && <IconCheck size={13} />}
                    {option.name}
                  </button>
                );
              })}
            </div>
            {state.multiplayerServerType === 'community' ? (
              <div className="mp-connect" aria-label="Direct connect">
                <div className="mp-connect-head">
                  <IconGlobe size={15} aria-hidden="true" />
                  <span>Direct connect · pre-game lobby</span>
                  <em>IP:port or ws:// URL · room code optional when one lobby is open</em>
                </div>
                <div className="mp-connect-fields">
                  <label className="mp-connect-field mp-connect-url">
                    <span>Server IP:port / WebSocket URL</span>
                    <input
                      type="text"
                      inputMode="url"
                      spellCheck={false}
                      autoComplete="off"
                      value={mpServerUrl}
                      placeholder="192.168.1.20:8787"
                      onChange={(e) => {
                        setMpServerUrl(e.target.value);
                        setMpConnectError(null);
                      }}
                      aria-invalid={!mpServerOk}
                    />
                  </label>
                  <label className="mp-connect-field mp-connect-room">
                    <span>Room code (optional)</span>
                    <input
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      maxLength={24}
                      value={mpRoomCode}
                      placeholder="Leave blank for open lobby"
                      onChange={(e) => {
                        setMpRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                        setMpConnectError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') joinMultiplayerRoom();
                      }}
                    />
                  </label>
                  <button type="button" className="mp-connect-join" onClick={joinMultiplayerRoom} disabled={!mpServerOk}>
                    Join lobby
                  </button>
                </div>
                <p className={`mp-connect-note ${mpConnectError ? 'error' : ''}`} role={mpConnectError ? 'alert' : 'status'}>
                  {mpConnectError ??
                    'Host Match opens a pre-game lobby where the host sets rules, world generation seed, enabled mods and level gating, and everyone can chat and edit their player card. Run `npm run server` on the host computer, then join from this page with its server address. On this HTTPS site browsers require a `wss://` address (built-in TLS or a TLS tunnel/reverse proxy).'}
                </p>
              </div>
            ) : (
              <div className="lobby-unavailable" role="status">
                <IconLock size={15} aria-hidden="true" />
                <span>
                  <b>{server.name}</b> — {server.availability}
                </span>
              </div>
            )}
          </div>
        )}

        <div className="lobby-action-zone">
          <div className="lobby-primary-row">
            <button
              type="button"
              className={`lobby-primary ${actionUnavailable ? 'is-unavailable' : ''}`}
              onClick={action}
              disabled={actionDisabled}
              aria-describedby="lobby-action-note"
            >
              <ActionIcon size={20} />
              <span>{actionLabel}</span>
              {actionUnavailable && <em>Not yet available</em>}
            </button>
            <button
              type="button"
              className="lobby-direct-join"
              onClick={openDirectJoin}
              title="Join a multiplayer lobby by server address and room number"
            >
              <IconGlobe size={19} aria-hidden="true" />
              <span>
                <b>Direct Join</b>
                <em>Address + room number</em>
              </span>
            </button>
          </div>
          <p id="lobby-action-note" className="lobby-action-note" role="status">
            {actionNote}
          </p>

          {!multiplayer && save && (
            <div className="lobby-save-row">
              <div className="lobby-save-copy">
                <span className="lobby-save-label">Saved run</span>
                <b>
                  {save.rules.presetName} · Wave {save.sim.wave}
                  {waveTotal} · {formatNumber(Math.ceil(savedBaseHp))} base HP · {formatCredits(save.sim.credits)}
                </b>
              </div>
              <div className="lobby-save-actions">
                <button type="button" className="lobby-text-btn" onClick={() => onContinue(save)}>
                  Continue run
                </button>
                <span className="lobby-save-divider" aria-hidden="true" />
                <button
                  type="button"
                  className={`lobby-text-btn danger ${confirmDiscard ? 'confirming' : ''}`}
                  onClick={() => {
                    if (confirmDiscard) {
                      onDiscardSave();
                      setConfirmDiscard(false);
                    } else {
                      setConfirmDiscard(true);
                    }
                  }}
                  onBlur={() => setConfirmDiscard(false)}
                >
                  <IconTrash size={13} aria-hidden="true" />
                  {confirmDiscard ? 'Confirm discard' : 'Discard'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="lobby-scene-caption" aria-hidden="true">
        <span>{art.sector}</span>
        <span>{art.caption}</span>
      </p>

      {directOpen && (
        <div
          className="dj-backdrop"
          role="presentation"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDirectOpen(false);
          }}
        >
          <form className="dj-modal panel-frame" role="dialog" aria-modal="true" aria-labelledby="dj-title" onSubmit={submitDirectJoin}>
            <header className="dj-head">
              <div>
                <p className="overline">Multiplayer</p>
                <h2 id="dj-title">Direct Join</h2>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDirectOpen(false)} aria-label="Close Direct Join">
                <IconClose size={18} />
              </button>
            </header>
            <p className="dj-copy">Enter the host's server address and room number to join their pre-game lobby.</p>
            <label className="dj-field">
              <span>Server address (IP:port or wss:// URL)</span>
              <input
                type="text"
                inputMode="url"
                spellCheck={false}
                autoComplete="off"
                autoFocus
                value={djServer}
                onChange={(e) => {
                  setDjServer(e.target.value);
                  setDjError(null);
                }}
                placeholder="192.168.1.20:8787 or wss://your-tunnel.trycloudflare.com"
              />
            </label>
            <label className="dj-field">
              <span>Room number</span>
              <input
                type="text"
                spellCheck={false}
                autoComplete="off"
                maxLength={24}
                value={djRoom}
                onChange={(e) => {
                  setDjRoom(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                  setDjError(null);
                }}
                placeholder="e.g. K7M2Q — leave blank for the first open lobby"
              />
            </label>
            {djError && <p className="dj-error" role="alert">{djError}</p>}
            <p className="dj-note">
              On this HTTPS site browsers require a <code>wss://</code> server address — <code>npm run server</code> prints one automatically.
            </p>
            <div className="dj-actions">
              <button type="button" className="btn ghost" onClick={() => setDirectOpen(false)}>Cancel</button>
              <button type="submit" className="lobby-primary dj-submit" disabled={!directUrlOk}>
                <IconGlobe size={18} aria-hidden="true" />
                <span>Join lobby</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {modeOpen && (
        <ModePopout state={state} hasSave={Boolean(save)} saveLoading={saveLoading} onChange={onChange} onClose={closeMode} />
      )}
    </section>
  );
}
