import { useCallback, useState } from 'react';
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
import { DEFAULT_SERVER_URL, isValidServerUrl, sanitizeRoomCode, type NetworkOptions } from '../../multiplayer/protocol';
import { IconCheck, IconChevronDown, IconGlobe, IconLock, IconPlay, IconTrash, IconUsers } from '../common/icons';

const MP_URL_STORAGE_KEY = 'frontier-mp-server-v1';

function loadServerUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(MP_URL_STORAGE_KEY) || DEFAULT_SERVER_URL;
  } catch {
    // storage unavailable
  }
  return DEFAULT_SERVER_URL;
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
    if (!mpServerOk) {
      setMpConnectError('Enter a valid WebSocket server address (ws:// or wss://).');
      return;
    }
    setMpConnectError(null);
    persistServerUrl();
    const rules = buildMultiplayerRules(state.multiplayerMode);
    onConnectMultiplayer(rules, { url: mpServerUrl.trim(), createRules: rules, playerName: profile.username || 'DemoPlayer' });
  };
  const joinMultiplayerRoom = (): void => {
    if (!multiplayer || state.multiplayerServerType !== 'community') return;
    if (!mpServerOk) {
      setMpConnectError('Enter a valid WebSocket server address (ws:// or wss://).');
      return;
    }
    const roomId = sanitizeRoomCode(mpRoomCode);
    if (!roomId) {
      setMpConnectError('Enter the room code shared by the host.');
      return;
    }
    setMpConnectError(null);
    persistServerUrl();
    onConnectMultiplayer(buildMultiplayerRules(state.multiplayerMode), {
      url: mpServerUrl.trim(),
      roomId,
      playerName: profile.username || 'DemoPlayer',
    });
  };

  if (multiplayer) {
    ActionIcon = IconUsers;
    if (state.multiplayerServerType === 'community') {
      actionLabel = 'Host Match';
      actionNote = mpServerOk
        ? `Host a new ${multiMode.name} shared-command room at ${mpServerUrl.trim()} — you'll get a room code to share.`
        : 'Enter a valid WebSocket server address (ws:// or wss://) to host a room.';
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
                  <span>Direct connect</span>
                  <em>Authoritative server · shared base, credits and defences</em>
                </div>
                <div className="mp-connect-fields">
                  <label className="mp-connect-field mp-connect-url">
                    <span>Server address</span>
                    <input
                      type="url"
                      inputMode="url"
                      spellCheck={false}
                      autoComplete="off"
                      value={mpServerUrl}
                      placeholder="ws://localhost:8787"
                      onChange={(e) => {
                        setMpServerUrl(e.target.value);
                        setMpConnectError(null);
                      }}
                      aria-invalid={!mpServerOk}
                    />
                  </label>
                  <label className="mp-connect-field mp-connect-room">
                    <span>Room code</span>
                    <input
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      maxLength={8}
                      value={mpRoomCode}
                      placeholder="e.g. K7M2Q"
                      onChange={(e) => {
                        setMpRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                        setMpConnectError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') joinMultiplayerRoom();
                      }}
                    />
                  </label>
                  <button type="button" className="mp-connect-join" onClick={joinMultiplayerRoom} disabled={!mpServerOk || !sanitizeRoomCode(mpRoomCode)}>
                    Join room
                  </button>
                </div>
                <p className={`mp-connect-note ${mpConnectError ? 'error' : ''}`} role={mpConnectError ? 'alert' : 'status'}>
                  {mpConnectError ??
                    'Host Match below opens a new room on this server. To join an existing room, enter its code and choose Join room. Run the bundled server with `npm run server`.'}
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

      {modeOpen && (
        <ModePopout state={state} hasSave={Boolean(save)} saveLoading={saveLoading} onChange={onChange} onClose={closeMode} />
      )}
    </section>
  );
}
