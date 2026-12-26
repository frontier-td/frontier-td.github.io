import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { GameRules, SaveGame, WorldGenConfig } from '../../sim/types';
import {
  ARCADE_TYPES,
  MULTIPLAYER_MODES,
  UPCOMING_ARCADE,
  arcadeType,
  buildLocalPlayRules,
  buildMultiplayerRules,
  dailySeed,
  isCustomLocalDraft,
  localPlayDraft,
  localPlaySeed,
  localPlayWorldGen,
  multiplayerMode,
  type ArcadeGameType,
  type LobbyState,
  type MultiplayerMode,
} from '../../lobby';
import { makeSeed, sanitizeDraft, type RulesDraft } from '../../sim/rules';
import { DEFAULT_WORLD_GEN, sanitizeWorldGen, worldGenIsDefault } from '../../sim/worldGen';
import { matchWorldSeedPreset, worldGenSummary, type WorldSeedPreset } from '../../sim/worldPresets';
import { formatCredits, formatNumber } from '../../engine/format';
import { dismissProgressionNotice } from '../../Game/Progression/profileService';
import { useProgression } from '../../Game/Progression/useProgression';
import { defaultServerUrl, normalizeServerUrl, type NetworkOptions, type PlayerCardInfo } from '../../multiplayer/protocol';
import { scanOpenRooms, RoomScanError, type OpenRoom } from '../../multiplayer/roomBrowser';
import { PlayerAvatar } from '../common/PlayerAvatar';
import { RulesDraftFields, SeedField, WorldGenFields, WorldPresetPicker } from '../common/RulesEditor';
import { useDialog } from '../common/useDialog';
import { GameModesDialog } from '../GameModesDialog/GameModesDialog';
import { TowerGuideDialog } from '../TowerGuide/TowerGuideDialog';
import {
  IconCheck,
  IconChevronRight,
  IconClose,
  IconCrosshair,
  IconEdit,
  IconGlobe,
  IconInfo,
  IconLock,
  IconPlay,
  IconRefresh,
  IconSave,
  IconSearch,
  IconServer,
  IconSettings,
  IconSwitch,
  IconTrash,
  IconUsers,
  IconWarning,
} from '../common/icons';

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

function rememberServerUrl(url: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MP_URL_STORAGE_KEY, url);
  } catch {
    // storage unavailable
  }
}

function compactServerLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

type PlayMode = 'local' | 'direct' | 'official';
type DirectStage = 'idle' | 'address' | 'scanning' | 'results' | 'error';

interface LobbyPlayProps {
  state: LobbyState;
  card: PlayerCardInfo;
  save: SaveGame | null;
  saveLoading: boolean;
  onChange: (patch: Partial<LobbyState>) => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
  onDeployArcade: (rules: GameRules) => void;
  onConnectMultiplayer: (rules: GameRules, network: NetworkOptions) => void;
  onOpenResearch: () => void;
  onOpenProfile: () => void;
  onEditProfile: () => void;
}

function playModeOf(state: LobbyState): PlayMode {
  if (state.mode === 'solo') return 'local';
  return state.multiplayerServerType === 'official' ? 'official' : 'direct';
}

function modeButtonLabel(mode: PlayMode): string {
  if (mode === 'local') return 'Offline';
  return mode === 'direct' ? 'Multiplayer: Direct Connect' : 'Multiplayer: Official Servers';
}

function nextPlayMode(mode: PlayMode): PlayMode {
  if (mode === 'local') return 'direct';
  return mode === 'direct' ? 'official' : 'local';
}

function sameDraft(a: RulesDraft, b: RulesDraft): boolean {
  return a.startingCredits === b.startingCredits
    && a.baseHealth === b.baseHealth
    && a.totalWaves === b.totalWaves
    && a.aircraftEnabled === b.aircraftEnabled
    && a.enemyScaling === b.enemyScaling;
}

function LocalSetupPopout({ state, onApply, onClose }: { state: LobbyState; onApply: (patch: Partial<LobbyState>) => void; onClose: () => void }) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const initialFormat = arcadeType(state.arcadeType);
  const [formatId, setFormatId] = useState<ArcadeGameType>(state.arcadeType);
  const [draft, setDraft] = useState<RulesDraft>(() => localPlayDraft(state));
  const [seed, setSeed] = useState<number>(() => localPlaySeed(state) ?? (initialFormat.dailySeed ? dailySeed() : makeSeed()));
  const [worldGen, setWorldGen] = useState<WorldGenConfig>(() => localPlayWorldGen(state));
  const [resetKey, setResetKey] = useState(0);
  const selected = arcadeType(formatId);
  const customised = !sameDraft(draft, selected.draft);
  const activePreset = matchWorldSeedPreset(seed, worldGen, draft.aircraftEnabled);

  const chooseFormat = (id: ArcadeGameType): void => {
    const next = arcadeType(id);
    setFormatId(id);
    setDraft({ ...next.draft });
    setSeed(next.dailySeed ? dailySeed() : makeSeed());
    setWorldGen({ ...DEFAULT_WORLD_GEN });
    setResetKey((key) => key + 1);
  };

  const resetToDefaults = (): void => {
    setDraft({ ...selected.draft });
    setSeed(selected.dailySeed ? dailySeed() : makeSeed());
    setWorldGen({ ...DEFAULT_WORLD_GEN });
    setResetKey((key) => key + 1);
  };

  const applySeedPreset = (preset: WorldSeedPreset): void => {
    setSeed(preset.seed >>> 0);
    setWorldGen(sanitizeWorldGen(preset.worldGen));
    if (preset.aircraftEnabled !== undefined) {
      setDraft((prev) => ({ ...prev, aircraftEnabled: preset.aircraftEnabled as boolean }));
    }
    setResetKey((key) => key + 1);
  };

  const apply = (): void => {
    onApply({
      mode: 'solo',
      soloMode: 'arcade',
      arcadeType: formatId,
      localRules: sanitizeDraft(draft),
      localSeed: seed >>> 0,
      localWorldGen: sanitizeWorldGen(worldGen),
    });
    onClose();
  };

  return createPortal(
    <div className="mp-layer local-setup-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="mp-panel local-setup-panel" role="dialog" aria-modal="true" aria-labelledby="local-setup-title" ref={dialogRef} tabIndex={-1}>
        <header className="mp-head local-setup-head">
          <div>
            <p className="overline">Local Play</p>
            <h2 id="local-setup-title">Configure game</h2>
            <p className="local-setup-sub">Pick a format, then fine-tune the rules and world seed for this run.</p>
          </div>
          <button type="button" className="mp-close" onClick={onClose} aria-label="Close local game setup" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="mp-body local-setup-body">
          <div className="local-format-grid" role="radiogroup" aria-label="Arcade format">
            {ARCADE_TYPES.map((type) => {
              const active = formatId === type.id;
              return (
                <button
                  key={type.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`local-format-card ${active ? 'selected' : ''}`}
                  onClick={() => chooseFormat(type.id)}
                >
                  <span className="local-format-radio" aria-hidden="true">{active && <IconCheck size={13} />}</span>
                  <span className="local-format-copy">
                    <span className="local-format-top"><b>{type.name}</b><em>{type.meta}</em></span>
                    <span className="local-format-blurb">{type.blurb}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="local-format-note">
            <div>
              <span className="local-section-kicker">Selected format</span>
              <b>{selected.name}</b>
            </div>
            <p>{selected.detail}</p>
          </div>

          <section className="local-rules-panel" aria-labelledby="local-rules-title">
            <div className="local-rules-head">
              <div>
                <span className="local-section-kicker">Rules</span>
                <h3 id="local-rules-title">Specific settings</h3>
              </div>
              <div className="local-rules-actions">
                <span className={`local-rule-badge ${customised ? 'is-custom' : ''}`}>{customised ? 'Custom rules' : 'Format defaults'}</span>
                <button type="button" className="local-rule-reset" onClick={resetToDefaults} disabled={!customised}>Reset to defaults</button>
              </div>
            </div>
            <RulesDraftFields key={`draft-${formatId}-${resetKey}`} draft={draft} onChange={setDraft} />
          </section>

          <section className="local-seed-panel" aria-labelledby="local-seed-title">
            <div className="local-rules-head">
              <div>
                <span className="local-section-kicker">World generation &amp; features</span>
                <h3 id="local-seed-title">Preset seeds &amp; spawn rates</h3>
              </div>
              <div className="local-rules-actions">
                {selected.dailySeed && <span className="local-rule-badge">Daily seed</span>}
                <span className={`local-rule-badge ${activePreset ? 'is-preset' : ''}`}>{activePreset ? activePreset.name : 'Custom world'}</span>
              </div>
            </div>
            <WorldPresetPicker
              seed={seed}
              worldGen={worldGen}
              aircraftEnabled={draft.aircraftEnabled}
              onApply={applySeedPreset}
            />
            <SeedField key={`seed-${formatId}-${resetKey}`} seed={seed} onChange={(next) => setSeed(next)} />
            <WorldGenFields worldGen={worldGen} onChange={(next) => setWorldGen(next)} />
            <p className="local-seed-hint">
              Every run from this seed generates the same terrain, deposits and formations. Preset seeds enable their listed features and rates immediately; every spawn rate stays editable. {activePreset ? '' : `Current rates: ${worldGenSummary(worldGen)}.`}
            </p>
          </section>

          <div className="local-upcoming" aria-label="Formats in development">
            <span>In development</span>
            {UPCOMING_ARCADE.map((item) => (
              <em key={item.name} title={item.note}>{item.name}</em>
            ))}
          </div>
        </div>

        <footer className="mp-foot local-setup-foot">
          <p>Local Play runs on this device. Progress saves automatically after each cleared wave.</p>
          <div className="local-setup-actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn primary local-setup-done" onClick={apply}>Apply settings</button>
          </div>
        </footer>
      </section>
    </div>,
    document.body,
  );
}

interface TradingCardProps {
  card: PlayerCardInfo;
  level: number;
  experience: number;
  experienceToNextLevel: number;
  researchPoints: number;
  playMode: PlayMode;
  onOpenProfile: () => void;
  onEditProfile: () => void;
}

function TradingCard({ card, level, experience, experienceToNextLevel, researchPoints, playMode, onOpenProfile, onEditProfile }: TradingCardProps) {
  const xpPercent = Math.max(0, Math.min(100, Math.round((experience / Math.max(1, experienceToNextLevel)) * 100)));
  const statusLabel = playMode === 'local' ? 'Offline · Local profile' : playMode === 'direct' ? 'Online · Direct Connection' : 'Online · Official Servers';

  return (
    <aside className="player-card-stage" aria-label="Player profile trading card">
      <span className="player-card-glow" aria-hidden="true" />
      <article className={`trading-card trading-card-${playMode}`} style={{ '--card-accent': card.accent } as CSSProperties}>
        <div className="trading-card-frame" aria-hidden="true" />
        <header className="trading-card-top">
          <span className="trading-card-brand"><i aria-hidden="true" />FRONTIER</span>
          <span className="trading-card-edition">Command Card <em>01</em></span>
        </header>

        <div className="trading-card-portrait">
          <span className="trading-card-orbit" aria-hidden="true" />
          <span className="trading-card-halo" aria-hidden="true" />
          <PlayerAvatar avatar={card.avatar} name={card.username} className="trading-card-avatar" />
          <span className="trading-card-level" aria-label={`Level ${level}`}>
            <em>LVL</em>
            <b>{level}</b>
          </span>
        </div>

        <div className="trading-card-identity">
          <p className="trading-card-overline">Field Commander</p>
          <h2>{card.username}</h2>
          <p className="trading-card-tagline">{card.tagline || 'Hold the line. Build the future.'}</p>
        </div>

        <div className="trading-card-xp" aria-label={`Level progress: ${formatNumber(experience)} of ${formatNumber(experienceToNextLevel)} XP`}>
          <div className="trading-card-xp-row">
            <span>Level progress</span>
            <b>{formatNumber(experience)} / {formatNumber(experienceToNextLevel)} XP</b>
          </div>
          <span className="trading-card-xp-bar" aria-hidden="true"><i style={{ width: `${xpPercent}%` }} /></span>
        </div>

        <dl className="trading-card-stats">
          <div><dt>Waves cleared</dt><dd>{formatNumber(card.stats.wavesCleared)}</dd></div>
          <div><dt>Best wave</dt><dd>{formatNumber(card.stats.maxWave)}</dd></div>
          <div><dt>Victories</dt><dd>{formatNumber(card.stats.victories)}</dd></div>
          <div><dt>Research</dt><dd>{formatNumber(researchPoints)} RP</dd></div>
        </dl>

        <footer className="trading-card-foot">
          <span className={`trading-card-status status-${playMode}`}>
            <i aria-hidden="true" />
            {statusLabel}
          </span>
          <span className="trading-card-serial" aria-hidden="true">FR-{String(level).padStart(3, '0')}</span>
        </footer>
      </article>
      <div className="player-card-actions">
        <button type="button" className="player-card-edit-btn" onClick={onEditProfile}>
          <IconEdit size={14} aria-hidden="true" />
          Edit profile
        </button>
        <button type="button" className="player-card-record-btn" onClick={onOpenProfile}>
          Service record
          <IconChevronRight size={13} aria-hidden="true" />
        </button>
      </div>
      <p className="player-card-caption">Same card is shared when you play online.</p>
    </aside>
  );
}

export function LobbyPlay({
  state,
  card,
  save,
  saveLoading,
  onChange,
  onContinue,
  onDiscardSave,
  onDeployArcade,
  onConnectMultiplayer,
  onOpenResearch,
  onOpenProfile,
  onEditProfile,
}: LobbyPlayProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const latestLevelUp = progression.notices[progression.notices.length - 1];

  const [localSetupOpen, setLocalSetupOpen] = useState(false);
  const [modesOpen, setModesOpen] = useState(false);
  const [towerGuideOpen, setTowerGuideOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [officialHint, setOfficialHint] = useState(false);

  const [directStage, setDirectStage] = useState<DirectStage>('idle');
  const [serverInput, setServerInput] = useState(loadServerUrl);
  const [scannedUrl, setScannedUrl] = useState<string | null>(null);
  const [rooms, setRooms] = useState<OpenRoom[]>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => scanAbortRef.current?.abort(), []);

  const playMode = playModeOf(state);
  const arcade = arcadeType(state.arcadeType);
  const localDraft = localPlayDraft(state);
  const localWorld = localPlayWorldGen(state);
  const localWorldPreset = matchWorldSeedPreset(localPlaySeed(state) ?? 0, localWorld, localDraft.aircraftEnabled);
  const customLocal = isCustomLocalDraft(state);
  const normalizedInput = normalizeServerUrl(serverInput);
  const nextMode = nextPlayMode(playMode);

  const savedBase = save?.sim.structures.find((structure) => structure.kind === 'base');
  const savedBaseHp = savedBase?.hp ?? save?.rules.baseHealth ?? 0;
  const waveTotal = save && save.rules.totalWaves > 0 ? ` of ${save.rules.totalWaves}` : save ? ' · Endless' : '';

  const selectTab = (tab: 'local' | 'online'): void => {
    if (tab === 'local') {
      if (playMode !== 'local') onChange({ mode: 'solo', soloMode: 'arcade' });
      return;
    }
    if (playMode === 'local') onChange({ mode: 'multiplayer', multiplayerServerType: 'community' });
  };

  const handleMainTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const target: 'local' | 'online' = event.key === 'Home'
      ? 'local'
      : event.key === 'End'
        ? 'online'
        : playMode === 'local'
          ? 'online'
          : 'local';
    selectTab(target);
    requestAnimationFrame(() => document.getElementById(target === 'local' ? 'play-tab-local' : 'play-tab-online')?.focus());
  };

  const cycleMode = (): void => {
    if (nextMode === 'local') {
      onChange({ mode: 'solo', soloMode: 'arcade' });
    } else if (nextMode === 'direct') {
      setOfficialHint(false);
      onChange({ mode: 'multiplayer', multiplayerServerType: 'community' });
    } else {
      onChange({ mode: 'multiplayer', multiplayerServerType: 'official' });
    }
  };

  const runScan = useCallback(async (rawAddress: string): Promise<void> => {
    const url = normalizeServerUrl(rawAddress);
    if (!url) {
      setScanError('Enter a valid server address, for example 192.168.1.20:8787 or wss://your-server.trycloudflare.com.');
      setDirectStage('error');
      return;
    }
    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setOfficialHint(false);
    setServerInput(url);
    setScanError(null);
    setDirectStage('scanning');
    try {
      const result = await scanOpenRooms(url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setRooms(result.rooms);
      setScannedUrl(url);
      rememberServerUrl(url);
      setDirectStage('results');
    } catch (error) {
      if (controller.signal.aborted) return;
      setScanError(error instanceof RoomScanError ? error.message : 'Could not scan that server. Check the address and try again.');
      setDirectStage('error');
    }
  }, []);

  const openAddressForm = (): void => {
    scanAbortRef.current?.abort();
    setOfficialHint(false);
    setScanError(null);
    setServerInput((current) => current || loadServerUrl());
    setDirectStage('address');
  };

  const submitAddress = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void runScan(serverInput);
  };

  const cancelScan = (): void => {
    scanAbortRef.current?.abort();
    setScanError(null);
    setDirectStage(scannedUrl ? 'results' : 'idle');
  };

  const selectableModes = MULTIPLAYER_MODES.filter((mode) => mode.id !== 'pve');
  const selectedMode = multiplayerMode(state.multiplayerMode === 'pve' ? 'team-survival' : state.multiplayerMode);
  const selectedModeMeta: Record<string, { tag: string; detail: string }> = {
    'team-survival': {
      tag: 'Co-op · Shared base',
      detail: 'One shared base and building space. Every commander earns and spends their own wallet toward the shared survival effort.',
    },
    pvp: {
      tag: 'PvP · Divided territories',
      detail: 'Equal divided territories with divider walls, one base and wallet per player. The same wave hits every base; last base standing wins.',
    },
    'team-vs-team': {
      tag: 'Team vs Team · Two squads',
      detail: 'Alpha and Beta each get a divided team territory and shared squad base, with individual wallets. Last squad with a base standing wins.',
    },
  };

  const selectMultiplayerMode = (id: MultiplayerMode): void => {
    onChange({ mode: 'multiplayer', multiplayerServerType: 'community', multiplayerMode: id });
  };

  const joinRoom = (room: OpenRoom): void => {
    const url = normalizeServerUrl(serverInput);
    if (!url) return;
    rememberServerUrl(url);
    onConnectMultiplayer(buildMultiplayerRules('team-survival'), {
      url,
      roomId: room.id,
      playerName: card.username,
      playerCard: card,
    });
  };

  const startNewLobby = (): void => {
    const url = normalizeServerUrl(serverInput);
    if (!url) return;
    rememberServerUrl(url);
    const rules = buildMultiplayerRules(state.multiplayerMode === 'pve' ? 'team-survival' : state.multiplayerMode);
    onConnectMultiplayer(rules, {
      url,
      createRules: rules,
      createSettings: { name: `${card.username}'s lobby`, maxPlayers: 8, minLevel: 0, enabledMods: [] },
      playerName: card.username,
      playerCard: card,
    });
  };

  const renderDirectBody = () => {
    if (directStage === 'idle') {
      return (
        <div className="direct-idle">
          <div className="direct-hero">
            <span className="direct-icon" aria-hidden="true"><IconServer size={24} /></span>
            <div>
              <h2>Scan a server for open lobbies</h2>
              <p>Paste the server address from your host, scan for open rooms, then join one — or start a new lobby of your own.</p>
            </div>
          </div>
          <ol className="direct-steps" aria-label="How Direct Connection works">
            <li><span>1</span>Connect</li>
            <li><span>2</span>Paste address</li>
            <li><span>3</span>Join or host</li>
          </ol>
          <button type="button" className="play-primary connect-btn" onClick={openAddressForm}>
            <IconGlobe size={19} aria-hidden="true" />
            <span>Connect</span>
          </button>
        </div>
      );
    }

    if (directStage === 'address') {
      return (
        <form className="direct-form" onSubmit={submitAddress} noValidate>
          <label className="direct-label" htmlFor="direct-server-address">Server address</label>
          <input
            id="direct-server-address"
            className="direct-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus
            value={serverInput}
            onChange={(event) => {
              setServerInput(event.target.value);
              setScanError(null);
            }}
            placeholder="192.168.1.20:8787 or wss://your-server.trycloudflare.com"
            aria-describedby="direct-server-help"
            aria-invalid={serverInput.trim().length > 0 && !normalizedInput ? true : undefined}
          />
          <p id="direct-server-help" className="direct-help">
            Paste the address printed by <code>npm run server</code>. On this HTTPS site, use the <code>wss://</code> address. No room code needed — you’ll pick from the scanned list.
          </p>
          <div className="direct-actions">
            <button type="button" className="play-ghost" onClick={cancelScan}>Back</button>
            <button type="submit" className="play-primary direct-scan-btn" disabled={!normalizedInput}>
              <IconSearch size={18} aria-hidden="true" />
              <span>Scan rooms</span>
            </button>
          </div>
        </form>
      );
    }

    if (directStage === 'scanning') {
      return (
        <div className="direct-scanning">
          <div className="direct-status" role="status" aria-live="polite">
            <span className="play-spinner" aria-hidden="true" />
            <div>
              <b>Scanning {compactServerLabel(serverInput)}…</b>
              <p>Looking for open pre-game lobbies. This usually takes a moment.</p>
            </div>
          </div>
          <div className="direct-actions">
            <button type="button" className="play-ghost" onClick={cancelScan}>Cancel</button>
          </div>
        </div>
      );
    }

    if (directStage === 'error') {
      return (
        <div className="direct-error-wrap">
          <div className="direct-error" role="alert">
            <span className="direct-error-icon" aria-hidden="true"><IconWarning size={20} /></span>
            <div>
              <b>Couldn’t scan that server</b>
              <p>{scanError ?? 'Check the server address and try again.'}</p>
              {serverInput && <code>{serverInput}</code>}
            </div>
          </div>
          <div className="direct-actions">
            <button type="button" className="play-ghost" onClick={openAddressForm}>Change address</button>
            <button type="button" className="play-primary direct-scan-btn" onClick={() => void runScan(serverInput)}>
              <IconRefresh size={17} aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        </div>
      );
    }

    const scannedAddress = scannedUrl ?? serverInput;
    return (
      <div className="direct-results">
        <p className="sr-only" role="status">
          {rooms.length > 0
            ? `${rooms.length} open ${rooms.length === 1 ? 'lobby' : 'lobbies'} found on ${compactServerLabel(scannedAddress)}.`
            : `No open lobbies found on ${compactServerLabel(scannedAddress)}.`}
        </p>
        <div className="direct-results-head">
          <div className="direct-server-id">
            <span>Scanned server</span>
            <code title={scannedAddress}>{compactServerLabel(scannedAddress)}</code>
          </div>
          <div className="direct-results-actions">
            <button type="button" className="play-link-btn" onClick={openAddressForm}>Change</button>
            <button type="button" className="play-link-btn" onClick={() => void runScan(scannedAddress)}>
              <IconRefresh size={14} aria-hidden="true" />
              Rescan
            </button>
          </div>
        </div>

        {rooms.length > 0 ? (
          <>
            <div className="direct-list-head">
              <b>{rooms.length} open {rooms.length === 1 ? 'lobby' : 'lobbies'}</b>
              <span>Join a room or start your own</span>
            </div>
            <ul className="room-list" aria-label={`Open lobbies on ${compactServerLabel(scannedAddress)}`}>
              {rooms.map((room) => {
                const full = room.players >= room.maxPlayers;
                const levelBlocked = room.minLevel > card.stats.level;
                const canJoin = !full && !levelBlocked;
                const joinLabel = full ? 'Full' : levelBlocked ? `Lvl ${room.minLevel}` : 'Join';
                return (
                  <li key={room.id} className={`room-card ${!canJoin ? 'is-blocked' : ''}`}>
                    <div className="room-main">
                      <div className="room-title-row">
                        <b>{room.name}</b>
                        <code className="room-code" title={`Room code ${room.id}`}>{room.id}</code>
                      </div>
                      <div className="room-meta">
                        <span><IconUsers size={13} aria-hidden="true" />{room.players}/{room.maxPlayers} players</span>
                        {room.host && <span>Host · {room.host}</span>}
                        <span className={room.minLevel > 0 ? 'room-gate' : ''}>Min level {room.minLevel}</span>
                        <span>{room.speed}× speed</span>
                        {room.enabledMods.length > 0 && <span>{room.enabledMods.length} mod{room.enabledMods.length === 1 ? '' : 's'}</span>}
                      </div>
                      {levelBlocked && !full && (
                        <p className="room-block-note">Requires level {room.minLevel} — your card is level {card.stats.level}.</p>
                      )}
                    </div>
                    <button
                      type="button"
                      className="room-join-btn"
                      disabled={!canJoin}
                      onClick={() => joinRoom(room)}
                      aria-label={canJoin ? `Join ${room.name}, room ${room.id}` : `${joinLabel}: ${room.name}`}
                    >
                      <span>{joinLabel}</span>
                      {canJoin && <IconChevronRight size={15} aria-hidden="true" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <div className="direct-empty">
            <span className="direct-empty-icon" aria-hidden="true"><IconServer size={24} /></span>
            <b>No open lobbies on this server</b>
            <p>Start a new lobby below, then share its room code with your squad.</p>
          </div>
        )}

        <div className="new-lobby">
          <div className="new-lobby-head">
            <div>
              <span className="new-lobby-kicker">Start fresh</span>
              <b>Start a new lobby</b>
            </div>
            <span className="new-lobby-note">You’ll be the host</span>
          </div>
          <div className="new-lobby-mode">
            <div className="new-lobby-modes" role="radiogroup" aria-label="New lobby game mode">
              {selectableModes.map((mode) => {
                const selected = selectedMode.id === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`mode-chip ${selected ? 'selected' : ''}`}
                    title={mode.blurb}
                    onClick={() => selectMultiplayerMode(mode.id)}
                  >
                    {selected && <IconCheck size={12} aria-hidden="true" />}
                    {mode.name}
                  </button>
                );
              })}
            </div>
            <span className="new-lobby-mode-tag">{selectedModeMeta[selectedMode.id]?.tag ?? 'Co-op · Team Survival'}</span>
            <p>{selectedModeMeta[selectedMode.id]?.detail ?? selectedMode.blurb}</p>
          </div>
          <button type="button" className="play-secondary new-lobby-btn" onClick={startNewLobby}>
            <IconUsers size={18} aria-hidden="true" />
            <span>Start new lobby</span>
          </button>
          <p className="new-lobby-help">
            You’ll be the host. Share the room code once you’re in.{' '}
            <button type="button" className="play-link-btn" onClick={() => setModesOpen(true)}>All game modes</button>
          </p>
        </div>
      </div>
    );
  };

  const onlineTitle = playMode === 'official' ? 'Official Servers' : 'Direct Connection';

  return (
    <section className={`lobby-play play-mode-${playMode}`} aria-label="Play lobby">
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

      <div className="play-layout">
        <div className="play-panel panel-frame">
          <div className="play-tabs" role="tablist" aria-label="Play destination">
            <button
              type="button"
              role="tab"
              id="play-tab-local"
              aria-selected={playMode === 'local'}
              aria-controls="play-panel-local"
              tabIndex={playMode === 'local' ? 0 : -1}
              className={`play-tab ${playMode === 'local' ? 'is-selected' : ''}`}
              onClick={() => selectTab('local')}
              onKeyDown={handleMainTabKeyDown}
            >
              Local Play
            </button>
            <button
              type="button"
              role="tab"
              id="play-tab-online"
              aria-selected={playMode !== 'local'}
              aria-controls="play-panel-online"
              tabIndex={playMode !== 'local' ? 0 : -1}
              className={`play-tab ${playMode !== 'local' ? 'is-selected' : ''}`}
              onClick={() => selectTab('online')}
              onKeyDown={handleMainTabKeyDown}
            >
              Online
            </button>
          </div>

          <div className="play-panel-body">
            {playMode === 'local' ? (
              <div className="play-local" role="tabpanel" id="play-panel-local" aria-labelledby="play-tab-local">
                <div className="play-intro">
                  <p className="play-kicker">
                    <span className="play-live-dot" aria-hidden="true" />
                    Offline · Local profile
                    {customLocal && <span className="play-custom-pill">Custom rules</span>}
                  </p>
                  <h1 className="play-title">{arcade.name}</h1>
                  <p className="play-desc">{arcade.blurb}</p>
                </div>

                <dl className="play-facts" aria-label={`${arcade.name} rules`}>
                  <div><dt>Waves</dt><dd>{localDraft.totalWaves === 0 ? 'Endless' : localDraft.totalWaves}</dd></div>
                  <div><dt>Base HP</dt><dd>{formatNumber(localDraft.baseHealth)}</dd></div>
                  <div><dt>Credits</dt><dd>{formatCredits(localDraft.startingCredits)}</dd></div>
                  <div><dt>Aircraft</dt><dd>{localDraft.aircraftEnabled ? 'On' : 'Off'}</dd></div>
                  <div><dt>World features</dt><dd>{localWorldPreset ? `${localWorldPreset.name} · seed #${localWorldPreset.seed}` : worldGenIsDefault(localWorld) ? `Default rates · seed ${localPlaySeed(state) !== undefined ? `#${localPlaySeed(state)}` : 'random'}` : `Custom rates · ${worldGenSummary(localWorld)}`}</dd></div>
                </dl>

                <button
                  type="button"
                  className="play-config-btn"
                  onClick={() => setLocalSetupOpen(true)}
                  aria-haspopup="dialog"
                  aria-expanded={localSetupOpen}
                >
                  <span className="play-config-icon" aria-hidden="true"><IconSettings size={18} /></span>
                  <span className="play-config-copy">
                    <b>Game setup</b>
                    <em>
                      {customLocal ? 'Custom rules' : arcade.name} · {localWorldPreset ? localWorldPreset.name : 'Custom world'} · {localDraft.totalWaves === 0 ? 'Endless' : `${localDraft.totalWaves} waves`} · {formatCredits(localDraft.startingCredits)}
                    </em>
                  </span>
                  <span className="play-config-action">Configure <IconChevronRight size={15} aria-hidden="true" /></span>
                </button>

                {saveLoading ? (
                  <div className="session-card session-card-loading" role="status">Checking saved session…</div>
                ) : save ? (
                  <div className="session-card">
                    <span className="session-icon" aria-hidden="true"><IconSave size={18} /></span>
                    <div className="session-copy">
                      <span className="session-kicker">Saved session</span>
                      <b>{save.rules.presetName} · Wave {save.sim.wave}{waveTotal}</b>
                      <span>{formatNumber(Math.ceil(savedBaseHp))} base HP · {formatCredits(save.sim.credits)}</span>
                    </div>
                    <div className="session-actions">
                      <button type="button" className="play-secondary session-continue" onClick={() => onContinue(save)}>Continue</button>
                      <button
                        type="button"
                        className={`session-discard ${confirmDiscard ? 'confirming' : ''}`}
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
                        {confirmDiscard ? 'Confirm' : 'Discard'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="session-card session-card-empty">
                    <span className="session-icon" aria-hidden="true"><IconSave size={18} /></span>
                    <div className="session-copy">
                      <span className="session-kicker">Saved session</span>
                      <b>No saved run yet</b>
                      <span>Your run saves automatically after each cleared wave.</span>
                    </div>
                  </div>
                )}

                <div className="play-actions">
                  <button type="button" className="play-primary" onClick={() => onDeployArcade(buildLocalPlayRules(state))}>
                    <IconPlay size={20} aria-hidden="true" />
                    <span>Start Game</span>
                  </button>
                  <p className="play-action-note">
                    Starts immediately with {customLocal ? 'your custom rules' : `${arcade.name} rules`}.
                  </p>
                </div>
              </div>
            ) : (
              <div className="play-online" role="tabpanel" id="play-panel-online" aria-labelledby="play-tab-online">
                <div className="play-intro">
                  <p className="play-kicker"><span className="play-live-dot is-online" aria-hidden="true" />Online · {playMode === 'official' ? 'Official Servers' : 'Direct Connection'}</p>
                  <h1 className="play-title play-title-sm">{onlineTitle}</h1>
                  <p className="play-desc">
                    {playMode === 'official'
                      ? 'Managed matchmaking for consistent, ranked-ready play.'
                      : 'Join a self-hosted or community server. Scan its open lobbies, pick a room, or host your own.'}
                  </p>
                </div>

                <div className="online-tabs" role="tablist" aria-label="Online server type">
                  <button
                    type="button"
                    role="tab"
                    id="online-tab-official"
                    aria-selected={playMode === 'official'}
                    aria-disabled="true"
                    aria-controls={playMode === 'official' ? 'online-panel-official' : undefined}
                    className={`online-tab is-disabled ${playMode === 'official' ? 'is-selected' : ''}`}
                    title="Official Servers are not available yet"
                    onClick={() => {
                      if (playMode !== 'official') setOfficialHint(true);
                    }}
                  >
                    <IconLock size={14} aria-hidden="true" />
                    <span>Official Servers</span>
                    <em>Soon</em>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    id="online-tab-direct"
                    aria-selected={playMode === 'direct'}
                    aria-controls={playMode === 'direct' ? 'online-panel-direct' : undefined}
                    className={`online-tab ${playMode === 'direct' ? 'is-selected' : ''}`}
                    onClick={() => {
                      setOfficialHint(false);
                      if (playMode !== 'direct') onChange({ mode: 'multiplayer', multiplayerServerType: 'community' });
                    }}
                  >
                    <IconGlobe size={14} aria-hidden="true" />
                    <span>Direct Connection</span>
                  </button>
                </div>

                {playMode === 'official' ? (
                  <div className="online-unavailable" id="online-panel-official" role="tabpanel" aria-labelledby="online-tab-official">
                    <span className="online-unavailable-icon" aria-hidden="true"><IconLock size={24} /></span>
                    <h2>Official Servers are not live yet</h2>
                    <p>Managed matchmaking and premium accounts are still in development. Direct Connection is available now for self-hosted and community lobbies.</p>
                    <button
                      type="button"
                      className="play-primary online-switch-btn"
                      onClick={() => onChange({ mode: 'multiplayer', multiplayerServerType: 'community' })}
                    >
                      <IconGlobe size={18} aria-hidden="true" />
                      <span>Use Direct Connection</span>
                    </button>
                  </div>
                ) : (
                  <div className="online-direct" id="online-panel-direct" role="tabpanel" aria-labelledby="online-tab-direct">
                    {officialHint && (
                      <p className="online-hint" role="status">Official Servers are coming soon — use Direct Connection to play online today.</p>
                    )}
                    {renderDirectBody()}
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className="play-panel-foot">
            <button
              type="button"
              className={`mode-switch mode-${playMode}`}
              onClick={cycleMode}
              aria-label={`Play mode: ${modeButtonLabel(playMode)}. Click to switch to ${modeButtonLabel(nextMode)}.`}
              title={`Switch to ${modeButtonLabel(nextMode)}`}
            >
              <span className="mode-switch-icon" aria-hidden="true">
                {playMode === 'local' ? <IconPlay size={14} /> : <IconGlobe size={14} />}
              </span>
              <span className="mode-switch-copy">
                <em>Play mode</em>
                <b>{modeButtonLabel(playMode)}</b>
              </span>
              <IconSwitch size={15} aria-hidden="true" />
            </button>
            <button type="button" className="mode-guide-btn tower-guide-btn" onClick={() => setTowerGuideOpen(true)}>
              <IconCrosshair size={14} aria-hidden="true" />
              Tower guide
            </button>
            <button type="button" className="mode-guide-btn" onClick={() => setModesOpen(true)}>
              <IconInfo size={14} aria-hidden="true" />
              Game modes
            </button>
          </footer>
        </div>

        <TradingCard
          card={card}
          level={profile.level}
          experience={profile.experience}
          experienceToNextLevel={profile.experienceToNextLevel}
          researchPoints={profile.researchPoints}
          playMode={playMode}
          onOpenProfile={onOpenProfile}
          onEditProfile={onEditProfile}
        />
      </div>

      {localSetupOpen && <LocalSetupPopout state={state} onApply={onChange} onClose={() => setLocalSetupOpen(false)} />}
      {modesOpen && <GameModesDialog onClose={() => setModesOpen(false)} />}
      {towerGuideOpen && <TowerGuideDialog onClose={() => setTowerGuideOpen(false)} />}
    </section>
  );
}
