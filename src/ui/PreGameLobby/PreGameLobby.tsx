import { useEffect, useMemo, useRef, useState } from 'react';
import { PRESETS } from '../../sim/rules';
import type { WorldGenConfig } from '../../sim/types';
import { sanitizeWorldGen, worldGenFor } from '../../sim/worldGen';
import type { WorldSeedPreset } from '../../sim/worldPresets';
import { resolveGameMode } from '../../sim/modes';
import { buildMultiplayerRules, multiplayerMode } from '../../lobby';
import { getLocalPlayerCard, fileToAvatarDataUrl, savePlayerCardPrefs } from '../../multiplayer/playerCard';
import {
  AVATAR_PRESET_META,
  LOBBY_LIMITS,
  PRESET_AVATARS,
  PRESET_CHAT_MESSAGES,
  type ConnectionInfo,
  type LobbyChatMessage,
  type LobbySettings,
  type LobbySettingsInput,
  type PlayerCardInfo,
  type PlayerInfo,
  type PresetAvatarId,
} from '../../multiplayer/protocol';
import { getModManager } from '../../Game/bootstrap';
import { formatNumber } from '../../engine/format';
import { RulesDraftFields, SeedField, WorldGenFields, WorldPresetPicker } from '../common/RulesEditor';
import { IconCheck, IconChat, IconClose, IconGlobe, IconLock, IconPlay, IconSettings, IconUser, IconUsers, IconWarning } from '../common/icons';

const ACCENT_SWATCHES = ['#879d55', '#c9dba8', '#9aad6a', '#cf6c63', '#9d9a7a', '#e5e8e2'];

type LobbyGameMode = 'team-survival' | 'pvp' | 'team-vs-team';

interface DraftSettings {
  name: string;
  gameMode: LobbyGameMode;
  presetId: string;
  presetName: string;
  startingCredits: number;
  baseHealth: number;
  totalWaves: number;
  aircraftEnabled: boolean;
  enemyScaling: number;
  seed: number;
  worldGen: WorldGenConfig;
  enabledMods: string[];
  minLevel: number;
  maxPlayers: number;
  speed: number;
}

type LobbyView = 'main' | 'chat' | 'card' | 'settings';

function draftFromSettings(settings: LobbySettings): DraftSettings {
  const r = settings.rules;
  const resolved = resolveGameMode(r);
  const gameMode: LobbyGameMode = resolved === 'pvp' || resolved === 'team-vs-team' ? resolved : 'team-survival';
  return {
    name: settings.name,
    gameMode,
    presetId: r.presetId,
    presetName: r.presetName,
    startingCredits: r.startingCredits,
    baseHealth: r.baseHealth,
    totalWaves: r.totalWaves,
    aircraftEnabled: r.aircraftEnabled,
    enemyScaling: r.enemyScaling,
    seed: r.seed >>> 0,
    worldGen: worldGenFor(r),
    enabledMods: [...settings.enabledMods],
    minLevel: settings.minLevel,
    maxPlayers: settings.maxPlayers,
    speed: settings.speed,
  };
}

function inputFromDraft(d: DraftSettings): LobbySettingsInput {
  return {
    name: d.name,
    rules: {
      gameMode: d.gameMode,
      presetId: d.presetId,
      presetName: d.presetName,
      startingCredits: d.startingCredits,
      baseHealth: d.baseHealth,
      totalWaves: d.totalWaves,
      aircraftEnabled: d.aircraftEnabled,
      enemyScaling: d.enemyScaling,
      seed: d.seed >>> 0,
      worldGen: sanitizeWorldGen(d.worldGen),
    },
    enabledMods: [...d.enabledMods],
    minLevel: d.minLevel,
    maxPlayers: d.maxPlayers,
    speed: d.speed,
  };
}

function safeInt(value: string, fallback: number): number {
  if (value.trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function CardAvatar({ card, size = 'md' }: { card: PlayerCardInfo; size?: 'sm' | 'md' | 'lg' }) {
  if (card.avatar.startsWith('data:image/')) {
    return <img className={`pgl-avatar pgl-avatar-${size}`} src={card.avatar} alt="" style={{ borderColor: card.accent }} />;
  }
  const meta = AVATAR_PRESET_META[(card.avatar as PresetAvatarId)] ?? AVATAR_PRESET_META.default;
  return (
    <span
      className={`pgl-avatar pgl-avatar-${size}`}
      style={{ color: card.accent, borderColor: `${card.accent}99`, background: `${card.accent}1f` }}
      aria-hidden="true"
    >
      {meta.glyph}
    </span>
  );
}

interface PlayerCardDraft {
  username: string;
  avatar: string;
  accent: string;
  tagline: string;
  stats: PlayerCardInfo['stats'];
}

function CardMessageRow({ msg, youId, hostId }: { msg: LobbyChatMessage; youId: string | null; hostId: string | null }) {
  if (msg.kind === 'system') {
    return <div className="pgl-chat-system">{msg.text}</div>;
  }
  return (
    <div className={`pgl-chat-row ${msg.kind === 'preset' ? 'preset' : ''} ${msg.playerId === youId ? 'mine' : ''}`}>
      <span className="pgl-chat-name" style={{ color: msg.accent }}>
        {msg.name}
        {msg.playerId === hostId ? ' ★' : ''}
      </span>
      <span className={`pgl-chat-text ${msg.kind === 'preset' ? 'is-preset' : ''}`}>{msg.text}</span>
    </div>
  );
}

function PlayerRosterCard({ player, youId, hostId }: { player: PlayerInfo; youId: string | null; hostId: string | null }) {
  const c = player.card;
  const offline = player.online === false;
  const isHost = player.id === hostId;
  return (
    <article className={`pgl-player ${isHost ? 'is-host' : ''} ${player.id === youId ? 'is-you' : ''} ${offline ? 'is-offline' : ''} ${player.ready ? 'is-ready' : ''}`}>
      <CardAvatar card={c} size="md" />
      <div className="pgl-player-main">
        <div className="pgl-player-top">
          <b style={{ color: c.accent }}>{c.username}</b>
          {isHost && <span className="pgl-badge host">HOST</span>}
          {player.id === youId && <span className="pgl-badge you">YOU</span>}
          {offline && <span className="pgl-badge offline">RECONNECTING</span>}
          {!offline && (isHost || player.ready) && <span className="pgl-badge ready is-ready">READY</span>}
          {!offline && !isHost && !player.ready && <span className="pgl-badge ready is-waiting">NOT READY</span>}
          <span className="pgl-badge level">LV {c.stats.level}</span>
        </div>
        {c.tagline && <em className="pgl-player-tagline">{c.tagline}</em>}
      </div>
    </article>
  );
}

export interface PreGameLobbyProps {
  conn: ConnectionInfo;
  onUpdateSettings: (settings: LobbySettingsInput) => void;
  onStartGame: (settings?: LobbySettingsInput) => void;
  onSendChat: (text: string, kind?: 'text' | 'preset') => void;
  onUpdateCard: (card: PlayerCardInfo) => void;
  onSetReady: (ready: boolean) => void;
  onRetry: () => void;
  onExit: () => void;
}

/**
 * Simple pre-game lobby: roster + Start button on the main screen.
 * Chat, the player-card editor and match settings live in focused sheets behind buttons.
 */
export function PreGameLobby({ conn, onUpdateSettings, onStartGame, onSendChat, onUpdateCard, onSetReady, onRetry, onExit }: PreGameLobbyProps) {
  const lobby = conn.lobby;
  const lobbyId = lobby?.id ?? null;
  const settingsRevision = lobby?.settings.revision ?? -1;
  const [view, setView] = useState<LobbyView>('main');
  const [draft, setDraft] = useState<DraftSettings | null>(() => (lobby ? draftFromSettings(lobby.settings) : null));
  const [dirty, setDirty] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const you = lobby?.players.find((p) => p.id === conn.playerId) ?? null;
  const isHost = Boolean(lobby && conn.playerId && lobby.hostId === conn.playerId);
  const canEditSettings = Boolean(you?.permissions.editSettings);
  const canStartGame = Boolean(you?.permissions.startGame);
  const youReady = Boolean(you?.ready);
  const waitingPlayers = lobby
    ? lobby.players.filter((p) => p.id !== lobby.hostId && p.online !== false && !p.ready)
    : [];
  const allReady = waitingPlayers.length === 0;
  const readyCount = lobby ? lobby.players.filter((p) => p.id === lobby.hostId || p.ready).length : 0;
  const waitingNames = waitingPlayers.map((p) => p.card.username).join(', ');
  const cardSeed = you?.card ?? getLocalPlayerCard();
  const [cardDraft, setCardDraft] = useState<PlayerCardDraft>(() => ({
    username: cardSeed.username,
    avatar: cardSeed.avatar,
    accent: cardSeed.accent,
    tagline: cardSeed.tagline,
    stats: cardSeed.stats,
  }));
  const [cardBusy, setCardBusy] = useState(false);
  const [cardMsg, setCardMsg] = useState<string | null>(null);
  const cardInitKey = `${lobbyId ?? ''}:${conn.playerId ?? ''}`;
  const lastCardInit = useRef('');
  const lastCardServerJson = useRef('');

  const installedMods = useMemo(() => {
    try {
      return getModManager().listInstalled();
    } catch {
      return [];
    }
  }, []);
  const installedModNames = useMemo(
    () => installedMods.map((m) => ({ id: m.manifest.id, name: m.manifest.name || m.manifest.id, version: m.manifest.version || '' })),
    [installedMods],
  );

  // Sync the host settings draft whenever the server publishes new settings (Apply / another host edit).
  useEffect(() => {
    if (!lobby) return;
    setDraft(draftFromSettings(lobby.settings));
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lobbyId, settingsRevision]);

  // Sync the player card editor when entering a lobby or after the server echoes our saved card.
  useEffect(() => {
    if (!you) return;
    const serverJson = JSON.stringify(you.card);
    if (lastCardInit.current !== cardInitKey) {
      lastCardInit.current = cardInitKey;
      lastCardServerJson.current = '';
    }
    if (serverJson !== lastCardServerJson.current) {
      if (!lastCardInit.current.startsWith(`${cardInitKey}:loaded`) || lastCardServerJson.current !== '') {
        lastCardInit.current = `${cardInitKey}:loaded`;
        lastCardServerJson.current = serverJson;
        setCardDraft({ ...you.card, stats: { ...you.card.stats } });
        setCardMsg(null);
      }
    }
  }, [you, cardInitKey]);

  useEffect(() => {
    if (view !== 'chat') return;
    const el = chatListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lobby?.chat.length, view]);

  // Close the sheet if the match starts or connection drops.
  useEffect(() => {
    if (!lobby || conn.phase !== 'lobby' || conn.status !== 'connected') setView('main');
  }, [lobby, conn.phase, conn.status]);

  if (!lobby || conn.status !== 'connected') {
    const reconnecting = conn.status === 'reconnecting';
    const inRoom = Boolean(conn.roomId);
    const title =
      conn.status === 'error'
        ? inRoom
          ? 'Disconnected from lobby'
          : 'Could not join lobby'
        : reconnecting
          ? inRoom
            ? 'Reconnecting to lobby…'
            : 'Connecting to lobby…'
          : conn.status === 'connecting' || !conn.phase
            ? 'Connecting to lobby…'
            : conn.status === 'disconnected'
              ? 'Disconnected from server'
              : 'Loading lobby…';
    const canRetry = reconnecting || conn.status === 'disconnected' || conn.errorCode === 'reconnect_failed';
    return (
      <section className="pgl-root pgl-root-wait" aria-label="Pre-game lobby connection">
        <div className="pgl-wait-card panel-frame" role="status">
          <p className="overline">FRONTIER · Multiplayer</p>
          <h1>{title}</h1>
          <p className="pgl-wait-url"><IconGlobe size={15} aria-hidden="true" /> {conn.url}{conn.roomId ? ` · room ${conn.roomId}` : ''}</p>
          {conn.error && (
            <div className="pgl-error-box" role="alert">
              <IconWarning size={17} aria-hidden="true" />
              <span>{conn.error}</span>
            </div>
          )}
          {reconnecting && (
            <p className="pgl-wait-hint">
              {inRoom
                ? 'Your seat and host settings are held for a short grace period — the lobby resumes automatically when the connection returns.'
                : 'Trying to reach the server automatically — this retries a few times, or use Retry now.'}
            </p>
          )}
          {(conn.status === 'connecting' || (reconnecting && !inRoom)) && (
            <p className="pgl-wait-hint">
              Contacting the server… If this hangs, check that the host is running <code>npm run server</code> and that the server address is reachable. Because the web app is served over HTTPS, browsers require a <code>wss://</code> address (enable TLS on the server or use a TLS tunnel/reverse proxy).
            </p>
          )}
          <div className="pgl-wait-actions">
            {canRetry && (
              <button type="button" className="btn primary" onClick={onRetry}>
                {reconnecting ? 'Retry now' : 'Reconnect'}
              </button>
            )}
            <button type="button" className="btn secondary" onClick={onExit}>Back to main menu</button>
          </div>
        </div>
      </section>
    );
  }

  const hostName = lobby.players.find((p) => p.id === lobby.hostId)?.card.username ?? 'Host';
  const activePreset = PRESETS.find((p) => p.id === (canEditSettings && draft ? draft.presetId : lobby.settings.rules.presetId));
  const shown = canEditSettings && draft ? draft : draftFromSettings(lobby.settings);

  const sendChat = (text: string, kind: 'text' | 'preset' = 'text') => {
    const clean = text.trim();
    if (!clean) return;
    onSendChat(clean, kind);
    setChatInput('');
  };

  const copyCode = () => {
    try {
      void navigator.clipboard?.writeText(lobby.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  const markDraft = (patch: Partial<DraftSettings>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  const applyMode = (id: LobbyGameMode) => {
    const preset = buildMultiplayerRules(id, shown.seed);
    markDraft({
      gameMode: id,
      presetId: preset.presetId,
      presetName: preset.presetName,
      startingCredits: preset.startingCredits,
      baseHealth: preset.baseHealth,
      totalWaves: preset.totalWaves,
      aircraftEnabled: preset.aircraftEnabled,
      enemyScaling: preset.enemyScaling,
    });
  };

  const applyPreset = (presetId: string) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    markDraft({
      presetId: preset.id,
      presetName: preset.name,
      startingCredits: preset.draft.startingCredits,
      baseHealth: preset.draft.baseHealth,
      totalWaves: preset.draft.totalWaves,
      aircraftEnabled: preset.draft.aircraftEnabled,
      enemyScaling: preset.draft.enemyScaling,
    });
  };

  const applySeedPreset = (preset: WorldSeedPreset) => {
    markDraft({
      seed: preset.seed >>> 0,
      worldGen: sanitizeWorldGen(preset.worldGen),
      ...(preset.aircraftEnabled !== undefined ? { aircraftEnabled: preset.aircraftEnabled } : {}),
    });
  };

  const toggleMod = (id: string) => {
    if (!draft) return;
    const next = draft.enabledMods.includes(id) ? draft.enabledMods.filter((m) => m !== id) : [...draft.enabledMods, id];
    markDraft({ enabledMods: next.slice(0, LOBBY_LIMITS.modsMax) });
  };

  const saveCard = () => {
    setCardMsg(null);
    const saved = savePlayerCardPrefs({
      username: cardDraft.username,
      avatar: cardDraft.avatar,
      accent: cardDraft.accent,
      tagline: cardDraft.tagline,
    });
    setCardDraft({ ...saved, stats: { ...saved.stats } });
    onUpdateCard(saved);
    setCardMsg('Card saved and sent to the lobby with your latest stats.');
  };

  const refreshStats = () => {
    setCardMsg(null);
    const fresh = getLocalPlayerCard({ username: cardDraft.username, avatar: cardDraft.avatar, accent: cardDraft.accent, tagline: cardDraft.tagline });
    setCardDraft({ ...fresh, stats: { ...fresh.stats } });
    onUpdateCard(fresh);
    setCardMsg('Stats refreshed from this browser and sent.');
  };

  const onAvatarFile = async (file: File | undefined) => {
    if (!file) return;
    setCardBusy(true);
    setCardMsg(null);
    try {
      const dataUrl = await fileToAvatarDataUrl(file);
      setCardDraft((prev) => ({ ...prev, avatar: dataUrl }));
      setCardMsg('Image ready — press Save & send card to share it.');
    } catch (error) {
      setCardMsg(error instanceof Error ? error.message : 'Could not read that image.');
    } finally {
      setCardBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const closeSheet = () => setView('main');

  const sheetTitle = view === 'chat' ? 'Lobby chat' : view === 'card' ? 'Your player card' : view === 'settings' ? 'Match settings' : '';

  return (
    <section className="pgl-root" aria-label="Pre-game lobby">
      <div className="pgl-shell">
        <header className="pgl-top panel-frame">
          <div className="pgl-brand">
            <span className="pgl-logo" aria-hidden="true">FRONTIER</span>
            <span className="pgl-sub">PRE-GAME LOBBY</span>
          </div>
          <div className="pgl-room-meta">
            <b className="pgl-room-name">{lobby.name}</b>
            <button type="button" className="pgl-code" onClick={copyCode} title="Copy room code">
              ROOM <strong>{lobby.id}</strong> <span>{copied ? 'Copied!' : 'Copy'}</span>
            </button>
            <span className="pgl-server-chip" title={conn.url}><IconGlobe size={13} aria-hidden="true" /> {conn.url}</span>
          </div>
          <button type="button" className="btn ghost small pgl-leave" onClick={onExit}>Leave lobby</button>
        </header>

        {conn.error && (
          <div className="pgl-banner error" role="alert">
            <IconWarning size={15} aria-hidden="true" /> {conn.error}
          </div>
        )}

        <div className="pgl-main">
          <div className="pgl-hero panel-frame">
            <p className="overline">Pre-game lobby</p>
            <h1>{lobby.name}</h1>
            <p className="pgl-hero-sub">
              {isHost
                ? 'You are the host. Start the match when everyone is ready.'
                : 'Press Ready up. The host starts the match when everyone is ready.'}
            </p>
            <div className="pgl-hero-chips">
              <span className="pgl-hero-chip"><IconUsers size={13} aria-hidden="true" /> {lobby.players.length}/{lobby.settings.maxPlayers} players</span>
              <span className="pgl-hero-chip">{multiplayerMode(shown.gameMode).name}</span>
              <span className={`pgl-hero-chip pgl-ready-chip ${allReady ? 'is-all-ready' : ''}`}>
                <IconCheck size={13} aria-hidden="true" /> {readyCount}/{lobby.players.length} ready
              </span>
              {lobby.settings.minLevel > 0 && (
                <span className="pgl-hero-chip gate"><IconLock size={12} aria-hidden="true" /> Level {lobby.settings.minLevel}+ only</span>
              )}
              <span className="pgl-hero-summary">{shown.presetName || activePreset?.name || 'Custom Rules'} · {shown.totalWaves === 0 ? 'Endless' : `${shown.totalWaves} waves`} · {'\u00A3'}{shown.startingCredits}</span>
            </div>
          </div>

          <section className="pgl-main-players" aria-labelledby="pgl-roster-title">
            <header className="pgl-panel-head">
              <h2 id="pgl-roster-title"><IconUsers size={16} aria-hidden="true" /> Players <em>{lobby.players.length}/{lobby.settings.maxPlayers}</em></h2>
              <span className="pgl-hint">Friends join with room code <b>{lobby.id}</b>.</span>
            </header>
            <div className="pgl-player-grid">
              {lobby.players.map((p) => (
                <PlayerRosterCard key={p.id} player={p} youId={conn.playerId} hostId={lobby.hostId} />
              ))}
            </div>
          </section>

          <div className="pgl-secondary-row" aria-label="Lobby options">
            <button type="button" className="pgl-secondary-btn" onClick={() => setView('chat')} title="Open lobby chat">
              <IconChat size={15} aria-hidden="true" /> Chat
              {lobby.chat.length > 0 && <em>{lobby.chat.length}</em>}
            </button>
            <button type="button" className="pgl-secondary-btn" onClick={() => setView('card')} title="Edit your player card">
              <IconUser size={15} aria-hidden="true" /> Card
            </button>
            <button type="button" className="pgl-secondary-btn" onClick={() => setView('settings')} title={canEditSettings ? 'Open match settings' : 'View match settings'}>
              <IconSettings size={15} aria-hidden="true" /> Settings
            </button>
          </div>

          <div className="pgl-main-actions panel-frame">
            <div className="pgl-cta-copy" role="status" aria-live="polite">
              <b>
                {isHost
                  ? allReady
                    ? lobby.players.length <= 1 ? 'Ready for solo deployment' : 'Everyone is ready'
                    : 'Waiting on players'
                  : youReady
                    ? allReady ? 'You are ready' : 'You are ready — waiting on others'
                    : 'Your turn'}
              </b>
              <span>
                {isHost
                  ? allReady
                    ? lobby.players.length <= 1
                      ? 'Start when you are ready.'
                      : `${readyCount}/${lobby.players.length} ready — start the match when you are ready.`
                    : `${waitingNames || 'A player'} ${waitingPlayers.length === 1 ? "hasn't" : "haven't"} readied up yet.`
                  : youReady
                    ? allReady
                      ? `Waiting for ${hostName} to start the match.`
                      : `Waiting on ${waitingPlayers.length} more player${waitingPlayers.length === 1 ? '' : 's'} before ${hostName} can start.`
                    : `Press Ready up so ${hostName} knows you are set.`}
              </span>
            </div>
            <div className="pgl-cta-actions">
              {!isHost && (
                <button
                  type="button"
                  className={`pgl-ready-btn ${youReady ? 'is-ready' : ''}`}
                  onClick={() => onSetReady(!youReady)}
                  aria-pressed={youReady}
                  title={youReady ? 'Cancel ready status' : 'Mark yourself ready for launch'}
                >
                  <span className="pgl-ready-btn-icon" aria-hidden="true"><IconCheck size={18} /></span>
                  <span>
                    <b>{youReady ? 'Ready' : 'Ready up'}</b>
                    <em>{youReady ? 'Tap to cancel' : 'Tell the host you are set'}</em>
                  </span>
                </button>
              )}
              {isHost && (
                <button
                  type="button"
                  className="pgl-start-btn"
                  onClick={() => onStartGame(dirty && draft ? inputFromDraft(draft) : undefined)}
                  disabled={!allReady}
                  title={!allReady ? `Waiting for ${waitingNames} to ready up` : undefined}
                >
                  <IconPlay size={20} aria-hidden="true" />
                  <span>
                    <b>Start game</b>
                    <em>
                      {!allReady
                        ? `Waiting for ${waitingPlayers.length} player${waitingPlayers.length === 1 ? '' : 's'}`
                        : lobby.players.length <= 1
                          ? 'Solo — start now'
                          : 'All ready — start now'}
                    </em>
                  </span>
                </button>
              )}
              {!isHost && canStartGame && youReady && allReady && (
                <button
                  type="button"
                  className="pgl-start-btn pgl-start-btn-alt"
                  onClick={() => onStartGame(dirty && draft ? inputFromDraft(draft) : undefined)}
                >
                  <IconPlay size={18} aria-hidden="true" />
                  <span>
                    <b>Start</b>
                    <em>Host access</em>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {view !== 'main' && (
        <div
          className="pgl-sheet-wrap"
          role="dialog"
          aria-modal="true"
          aria-label={sheetTitle}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeSheet();
          }}
        >
          <div className="pgl-sheet panel-frame">
            <header className="pgl-sheet-head">
              <div>
                <p className="overline">Pre-game lobby</p>
                <h2>{sheetTitle}</h2>
              </div>
              <button type="button" className="icon-btn" onClick={closeSheet} aria-label={`Close ${sheetTitle}`}>
                <IconClose size={18} />
              </button>
            </header>

            <div className="pgl-sheet-body">
              {view === 'chat' && (
                <div className="pgl-sheet-chat">
                  <div className="pgl-chat-list" ref={chatListRef} role="log" aria-live="polite" aria-label="Lobby chat messages">
                    {lobby.chat.length === 0 && <p className="pgl-chat-empty">No messages yet — say hello or tap a preset below.</p>}
                    {lobby.chat.map((msg) => (
                      <CardMessageRow key={msg.id} msg={msg} youId={conn.playerId} hostId={lobby.hostId} />
                    ))}
                  </div>
                  <div className="pgl-presets" aria-label="Preset messages">
                    {PRESET_CHAT_MESSAGES.map((text) => (
                      <button key={text} type="button" className="pgl-preset-chip" onClick={() => sendChat(text, 'preset')}>
                        {text}
                      </button>
                    ))}
                  </div>
                  <form
                    className="pgl-chat-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendChat(chatInput, 'text');
                    }}
                  >
                    <input
                      type="text"
                      maxLength={LOBBY_LIMITS.chatMax}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Message the lobby…"
                      aria-label="Lobby chat message"
                      autoComplete="off"
                    />
                    <button type="submit" className="btn cyan small" disabled={!chatInput.trim()}>Send</button>
                  </form>
                </div>
              )}

              {view === 'card' && (
                <div className="pgl-card-editor">
                  <div className="pgl-card-preview">
                    <CardAvatar card={{ ...cardDraft }} size="lg" />
                    <div className="pgl-card-preview-copy">
                      <b style={{ color: cardDraft.accent }}>{cardDraft.username || 'Player'}</b>
                      <em>{cardDraft.tagline || 'No tagline yet'}</em>
                      <span>Sends your name, avatar, accent and locally recorded stats to everyone in this lobby.</span>
                    </div>
                  </div>

                  <div className="pgl-setting-grid">
                    <label className="pgl-field">
                      <span>Username</span>
                      <input
                        type="text"
                        maxLength={LOBBY_LIMITS.usernameMax}
                        value={cardDraft.username}
                        onChange={(e) => setCardDraft((prev) => ({ ...prev, username: e.target.value }))}
                        placeholder="Player name"
                        spellCheck={false}
                      />
                    </label>
                    <label className="pgl-field">
                      <span>Tagline</span>
                      <input
                        type="text"
                        maxLength={LOBBY_LIMITS.taglineMax}
                        value={cardDraft.tagline}
                        onChange={(e) => setCardDraft((prev) => ({ ...prev, tagline: e.target.value }))}
                        placeholder="e.g. Wall engineer · loves lava"
                        spellCheck={false}
                      />
                    </label>
                  </div>

                  <div className="pgl-avatar-picker" role="group" aria-label="Preset avatars">
                    {PRESET_AVATARS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={`pgl-avatar-option ${cardDraft.avatar === id ? 'selected' : ''}`}
                        style={{ color: cardDraft.accent, borderColor: cardDraft.avatar === id ? cardDraft.accent : undefined }}
                        onClick={() => setCardDraft((prev) => ({ ...prev, avatar: id }))}
                        title={AVATAR_PRESET_META[id].label}
                        aria-pressed={cardDraft.avatar === id}
                      >
                        {AVATAR_PRESET_META[id].glyph}
                      </button>
                    ))}
                  </div>

                  <div className="pgl-card-row">
                    <div className="pgl-accent-picker" role="group" aria-label="Accent color">
                      {ACCENT_SWATCHES.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={`pgl-swatch ${cardDraft.accent === color ? 'selected' : ''}`}
                          style={{ background: color }}
                          onClick={() => setCardDraft((prev) => ({ ...prev, accent: color }))}
                          aria-label={`Accent ${color}`}
                          aria-pressed={cardDraft.accent === color}
                        />
                      ))}
                    </div>
                    <label className="pgl-upload-btn">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => void onAvatarFile(e.target.files?.[0])}
                        disabled={cardBusy}
                      />
                      {cardBusy ? 'Processing…' : 'Upload image'}
                    </label>
                  </div>

                  <div className="pgl-stat-grid" aria-label="Your stats sent with the card">
                    <div><span>XP total</span><b>{formatNumber(cardDraft.stats.totalExperienceEarned)}</b></div>
                    <div><span>Highest wave</span><b>{cardDraft.stats.maxWave > 0 ? cardDraft.stats.maxWave : '—'}</b></div>
                    <div><span>Kills</span><b>{formatNumber(cardDraft.stats.totalKills)}</b></div>
                    <div><span>Waves cleared</span><b>{formatNumber(cardDraft.stats.wavesCleared)}</b></div>
                    <div><span>Victories</span><b>{formatNumber(cardDraft.stats.victories)}</b></div>
                    <div><span>Colossi</span><b>{formatNumber(cardDraft.stats.bossKills)}</b></div>
                  </div>

                  {cardMsg && <p className="pgl-card-msg" role="status">{cardMsg}</p>}
                  <div className="pgl-sheet-footer">
                    <button type="button" className="btn cyan small" onClick={saveCard} disabled={!cardDraft.username.trim()}>
                      <IconCheck size={14} aria-hidden="true" /> Save &amp; send card
                    </button>
                    <button type="button" className="btn ghost small" onClick={refreshStats}>Refresh stats</button>
                    <button type="button" className="btn secondary small" onClick={closeSheet}>Done</button>
                  </div>
                </div>
              )}

              {view === 'settings' && (
                <div className="pgl-settings">
                  {!canEditSettings && (
                    <div className="pgl-waiting">
                      <IconLock size={15} aria-hidden="true" />
                      <span>Waiting for <b>{hostName}</b> to start the match. Only the host can change these settings.</span>
                    </div>
                  )}

                  <div className="pgl-setting-block">
                    <h3>Game mode</h3>
                    <div className="pgl-preset-grid" role="group" aria-label="Game mode">
                      {(['team-survival', 'pvp', 'team-vs-team'] as const).map((id) => {
                        const mode = multiplayerMode(id);
                        const tag = id === 'team-survival' ? 'Co-op' : id === 'pvp' ? 'Free-for-all' : '2 squads';
                        return (
                          <button
                            key={id}
                            type="button"
                            className={`pgl-rule-preset ${shown.gameMode === id ? 'selected' : ''}`}
                            disabled={!canEditSettings}
                            onClick={() => applyMode(id)}
                            title={mode.blurb}
                          >
                            <b>{mode.name}</b>
                            <span>{tag}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="pgl-hint">
                      {shown.gameMode === 'pvp'
                        ? 'Free-for-all: equal divided territories, divider walls, own base and wallet each. Same wave to every base; last base standing wins.'
                        : shown.gameMode === 'team-vs-team'
                          ? 'Two squads: Alpha and Beta each share a divided territory and squad base with individual wallets. Same wave to both bases; last squad standing wins.'
                          : 'Co-op: all players share one base and building space, while each commander earns and spends their own wallet toward the shared survival effort.'}
                    </p>
                  </div>

                  <div className="pgl-setting-block">
                    <h3>Rules preset</h3>
                    <div className="pgl-preset-grid" role="group" aria-label="Rules preset">
                      {PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className={`pgl-rule-preset ${shown.presetId === preset.id ? 'selected' : ''}`}
                          disabled={!canEditSettings}
                          onClick={() => applyPreset(preset.id)}
                          title={preset.description}
                        >
                          <b>{preset.name}</b>
                          <span>{preset.codename}</span>
                        </button>
                      ))}
                    </div>
                    {activePreset && <p className="pgl-hint">{activePreset.tagline}</p>}
                  </div>

                  <label className="pgl-field pgl-field-wide">
                    <span>Room name</span>
                    <input
                      type="text"
                      maxLength={LOBBY_LIMITS.nameMax}
                      value={shown.name}
                      disabled={!canEditSettings}
                      onChange={(e) => markDraft({ name: e.target.value })}
                      placeholder="My lobby"
                    />
                  </label>
                  <RulesDraftFields
                    key={shown.presetId}
                    draft={shown}
                    onChange={(next) => markDraft(next)}
                    disabled={!canEditSettings}
                  />

                  <div className="pgl-setting-block">
                    <h3>Shared game speed</h3>
                    <div className="pgl-speed-row" role="group" aria-label="Shared game speed">
                      {[1, 2, 3].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className={`pgl-speed-btn ${shown.speed === n ? 'selected' : ''}`}
                          disabled={!canEditSettings}
                          onClick={() => markDraft({ speed: n })}
                          aria-pressed={shown.speed === n}
                        >
                          {n}×
                        </button>
                      ))}
                    </div>
                    <p className="pgl-hint">Applies to everyone in the room. During the match the same controls live in the HUD and change the shared simulation speed for all players.</p>
                  </div>

                  <div className="pgl-setting-block">
                    <h3>World generation &amp; features</h3>
                    <WorldPresetPicker
                      seed={shown.seed}
                      worldGen={shown.worldGen}
                      aircraftEnabled={shown.aircraftEnabled}
                      onApply={applySeedPreset}
                      disabled={!canEditSettings}
                    />
                    <SeedField
                      seed={shown.seed}
                      onChange={(seed) => markDraft({ seed })}
                      disabled={!canEditSettings}
                    />
                    <WorldGenFields
                      worldGen={shown.worldGen}
                      onChange={(worldGen) => markDraft({ worldGen })}
                      disabled={!canEditSettings}
                    />
                    <p className="pgl-hint">
                      Every player generates the same terrain, deposits and formations from this seed and these spawn rates. Preset seeds apply their listed features (including aircraft operations when shown) and stay editable afterwards.
                    </p>
                  </div>

                  <div className="pgl-setting-block">
                    <h3>Enabled mods</h3>
                    {installedModNames.length === 0 ? (
                      <p className="pgl-hint">No mods installed in this browser. Install mods from the lobby Mods screen, then enable them here.</p>
                    ) : (
                      <div className="pgl-mod-list">
                        {installedModNames.map((mod) => {
                          const on = shown.enabledMods.includes(mod.id);
                          return (
                            <label key={mod.id} className={`pgl-mod-row ${on ? 'on' : ''}`}>
                              <input type="checkbox" checked={on} disabled={!canEditSettings} onChange={() => toggleMod(mod.id)} />
                              <span><b>{mod.name}</b><em>{mod.id}{mod.version ? ` · v${mod.version}` : ''}</em></span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {shown.enabledMods.length > 0 && <p className="pgl-hint">Enabled: {shown.enabledMods.join(', ')}</p>}
                    <p className="pgl-hint">
                      Enabled mods are stored in the lobby and match rules. The bundled server runs core content; keep the same mods installed on every player's device for modded towers to work.
                    </p>
                  </div>

                  <div className="pgl-setting-block">
                    <h3>Join rules</h3>
                    <div className="pgl-setting-grid">
                      <label className="pgl-field">
                        <span>Minimum player level</span>
                        <input
                          type="number"
                          min={0}
                          max={LOBBY_LIMITS.minLevelMax}
                          step={1}
                          value={shown.minLevel}
                          disabled={!canEditSettings}
                          onChange={(e) => markDraft({ minLevel: Math.max(0, Math.min(LOBBY_LIMITS.minLevelMax, safeInt(e.target.value, shown.minLevel))) })}
                        />
                      </label>
                      <label className="pgl-field">
                        <span>Max players</span>
                        <input
                          type="number"
                          min={LOBBY_LIMITS.maxPlayersMin}
                          max={LOBBY_LIMITS.maxPlayersMax}
                          step={1}
                          value={shown.maxPlayers}
                          disabled={!canEditSettings}
                          onChange={(e) => markDraft({ maxPlayers: Math.max(LOBBY_LIMITS.maxPlayersMin, Math.min(LOBBY_LIMITS.maxPlayersMax, safeInt(e.target.value, shown.maxPlayers))) })}
                        />
                      </label>
                    </div>
                    <p className="pgl-hint">Players below the minimum card level are refused when joining (0 disables the gate). Max players 1–{LOBBY_LIMITS.maxPlayersMax}.</p>
                  </div>

                  <div className="pgl-sheet-footer">
                    {canEditSettings ? (
                      <>
                        <button type="button" className="btn secondary small" disabled={!dirty} onClick={() => draft && onUpdateSettings(inputFromDraft(draft))}>
                          <IconCheck size={14} aria-hidden="true" /> Apply settings
                        </button>
                        <button
                          type="button"
                          className="btn cyan small"
                          onClick={() => {
                            if (dirty && draft) onUpdateSettings(inputFromDraft(draft));
                            closeSheet();
                          }}
                        >
                          Apply &amp; close
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn secondary small" onClick={closeSheet}>Done</button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
