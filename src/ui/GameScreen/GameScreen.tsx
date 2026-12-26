import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GameRules, SaveGame } from '../../sim/types';
import type { ConnectionInfo, ControlRequestInfo, NetworkOptions } from '../../multiplayer/protocol';
import { AIRBASE_COST, ENEMIES, MINER_COST, RUNWAY_COST, TRAP_DEFS, WEAPONS, turretCost } from '../../sim/content';
import { DEFENSE_DEFS, TERRAIN_DEFS } from '../../sim/arsenal';
import { localId } from '../../Game/Content/ContentIdentifier';
import type { AudioFx } from '../../engine/audio/audio';
import { GameSession, type Snapshot } from '../../session';
import { formatCredits, formatNumber } from '../../engine/format';
import { EnemyPanel, StructurePanel, DepositPanel, ObstaclePanel } from '../Panels/Panels';
import { PauseMenu, SummaryModal, TowerCreatorModal } from '../Modals/Modals';
import { PreGameLobby } from '../PreGameLobby/PreGameLobby';
import { MatchChat } from '../MatchChat/MatchChat';
import { BuildPanel, BasePanel, CreditsPanel, WavePanel, SettingsPanel } from '../HudPanels/HudPanels';
import { ResearchModal } from '../ResearchModal/ResearchModal';
import { CombatPanel, GuidePanel } from '../InfoPanels/InfoPanels';
import { TowerMakeupDialog } from '../TowerMakeup/TowerMakeupDialog';
import { InfoContext } from '../InfoButton/InfoButton';
import { useTutorial, type TutorialActionKind } from '../common/useTutorial';
import { useSheetDismiss } from '../common/useSheetDismiss';
import { buildMissionBriefing, missionBriefingDurationMs } from '../../missionBriefing';
import { MissionBriefing } from '../MissionBriefing/MissionBriefing';
// Secondary mod tooling is loaded on demand from both the lobby and a paused match.
const ModManager = lazy(() => import('../ModManager/ModManager').then((module) => ({ default: module.ModManager })));
const ModStudio = lazy(() => import('../ModStudio/ModStudio').then((module) => ({ default: module.ModStudio })));
import {
  IconBuild,
  IconChart,
  IconChat,
  IconCheck,
  IconClose,
  IconInfo,
  IconLock,
  IconPause,
  IconPlay,
  IconResearch,
  IconSettings,
  IconShield,
  IconWall,
  IconWarning,
} from '../common/icons';

interface GameScreenProps {
  rules: GameRules;
  save: SaveGame | null;
  /** Present when connected as a multiplayer client. */
  network?: NetworkOptions;
  audio: AudioFx;
  onExit: () => void;
  onRestart: (rules: GameRules, seed: number) => void;
}

type PanelId = 'build' | 'research' | 'base' | 'credits' | 'wave' | 'settings' | 'combat' | 'guide';

function baseTone(ratio: number): 'green' | 'amber' | 'red' {
  if (ratio > 0.55) return 'green';
  if (ratio > 0.28) return 'amber';
  return 'red';
}

function controlRequestLabel(req: ControlRequestInfo): string {
  if (req.kind === 'speed') return `${req.speed ?? 1}× speed`;
  if (req.kind === 'pause') return 'a pause';
  return 'resume';
}

function shortPreview(snap: Snapshot): string {
  const entries = snap.preview.entries;
  if (entries.length === 0) return '';
  const first = entries[0];
  const more = entries.length - 1;
  return `${first.count}× ${ENEMIES[first.type].name}${more > 0 ? ` +${more} more` : ''}`;
}

function buildHint(snap: Snapshot): { label: string; text: string; remove?: boolean } | null {
  const tool = snap.buildTool;
  if (!tool) return null;
  if (tool.kind === 'wall') {
    return { label: `Wall · ${formatCredits(snap.wallCost)}`, text: 'Choose a clear grid cell to place the wall.' };
  }
  if (tool.kind === 'airbase') {
    return { label: `Airbase · ${formatCredits(AIRBASE_COST)}`, text: 'Choose a clear 4×3 area to place the Airbase.' };
  }
  if (tool.kind === 'runway') {
    return { label: `Runway · ${formatCredits(RUNWAY_COST)}`, text: 'Choose a clear 4×2 area to lay the runway. Two jets launch immediately; build as many runways as you like.' };
  }
  if (tool.kind === 'miner') {
    return {
      label: `Resource Miner · ${formatCredits(MINER_COST)}`,
      text: 'Pick a discovered resource deposit cell. Extracts £2.0/s at level 0 and upgrades for more; enemies within 5 grid squares divert to destroy it.',
    };
  }
  if (tool.kind === 'teleporter') {
    return {
      label: `Teleporter Gate · ${formatCredits(snap.nextTeleporterCost)}`,
      text: `${snap.teleporterCount}/${snap.teleporterMax} gates built. Pick an open cell vehicles travel through — every ground vehicle crossing it is warped to its receiver. Each gate costs 1.5× the previous.`,
    };
  }
  if (tool.kind === 'receiver') {
    return {
      label: `Receiver · ${formatCredits(snap.receiverCost)}`,
      text: 'Pick an open cell with a clear route to the base. Teleported vehicles emerge here and resume their assault; construction cannot cut a receiver off from the base.',
    };
  }
  if (tool.kind === 'trap') {
    const trap = TRAP_DEFS[tool.trap];
    return {
      label: `${trap?.name ?? tool.trap} · ${formatCredits(trap?.cost ?? 0)}`,
      text: tool.trap === 'spring_trap'
        ? 'Pick any open cell. Toggle which sides carry springs below: a launched vehicle flies in that side’s direction (N = up, E = right, S = down, W = left).'
        : 'Pick any open cell — narrow paths catch the most enemies.',
    };
  }
  if (tool.kind === 'defense') {
    const def = DEFENSE_DEFS[tool.defenseType];
    return {
      label: `${def?.name ?? tool.defenseType} · ${formatCredits(Math.round((def?.cost ?? 0) * snap.towerCostMult))}`,
      text: tool.defenseType === 'blackhole'
        ? 'Place away from other towers — the gravity field reduces nearby turret range and fire rate by 15%. Review the interference warning for affected structures.'
        : def?.description ?? 'Choose a clear cell with good coverage.',
    };
  }
  if (tool.kind === 'terrain') {
    const def = TERRAIN_DEFS[tool.terrain];
    if (snap.hover?.remove) {
      return {
        label: 'Remove channel',
        text: 'Click to remove this engineered water or lava channel (no refund).',
        remove: true,
      };
    }
    return {
      label: `${def?.name ?? tool.terrain} · ${formatCredits(def?.cost ?? 0)} / cell`,
      text: tool.terrain === 'lava'
        ? 'Click or drag clear cells attached (up, down, left, right or diagonal) to a natural volcanic lava pool or existing connected lava channel. Click an existing channel to remove it. Must never seal the last route to the base.'
        : 'Click or drag clear cells attached (up, down, left, right or diagonal) to a natural swamp deep pool or existing connected water channel. Click an existing channel to remove it. Must never seal the last route to the base.',
    };
  }
  const weapon = WEAPONS[tool.config.weaponId];
  const lavaCoater = localId(tool.config.weaponId) === 'lava_coater';
  return {
    label: `${weapon?.name ?? tool.config.weaponId} turret · ${formatCredits(turretCost(tool.config))}`,
    text: lavaCoater
      ? 'Must be placed alongside a lava channel or natural volcanic lava pool (including diagonally).'
      : 'Move the preview over a clear grid cell to place the turret.',
  };
}

function NetPill({ conn }: { conn: ConnectionInfo }) {
  const full =
    conn.status === 'connected'
      ? `ONLINE · ROOM ${conn.roomId ?? '—'}`
      : conn.status === 'connecting'
        ? 'CONNECTING…'
        : conn.status === 'reconnecting'
          ? `RECONNECTING${conn.reconnectAttempt ? ` · ${conn.reconnectAttempt}` : ''}…`
          : conn.status === 'error'
            ? 'OFFLINE'
            : 'DISCONNECTED';
  const compact =
    conn.status === 'connected'
      ? `${conn.roomId ?? '—'}${conn.players.length > 1 ? ` · ${conn.players.length}P` : ''}`
      : conn.status === 'reconnecting'
        ? `↻ ${conn.roomId ?? '—'}`
        : conn.status === 'connecting'
          ? '…'
          : 'OFF';
  return (
    <span
      className={`net-pill status-${conn.status}`}
      role="status"
      title={
        conn.error
          ? conn.error
          : `Online · Room ${conn.roomId ?? '—'} · ${conn.players.length} player${conn.players.length === 1 ? '' : 's'} · ${conn.url}`
      }
    >
      <i aria-hidden="true" />
      <span className="net-pill-text">
        <span className="net-pill-full">{full}</span>
        <span className="net-pill-compact">{compact}</span>
      </span>
      {conn.status === 'connected' && conn.players.length > 0 && <em className="net-pill-full">{conn.players.length}P</em>}
    </span>
  );
}

function ConnectionOverlay({ conn, onRetry, onLeave }: { conn: ConnectionInfo; onRetry: () => void; onLeave: () => void }) {
  const reconnecting = conn.status === 'reconnecting';
  const canRetry = reconnecting || conn.status === 'disconnected' || conn.errorCode === 'reconnect_failed';
  const title = reconnecting
    ? conn.roomId
      ? 'Reconnecting to the room…'
      : 'Connecting to the server…'
    : conn.errorCode === 'reconnect_failed'
      ? 'Connection lost'
      : 'Disconnected';
  return (
    <div className="conn-overlay" role="alertdialog" aria-modal="true" aria-labelledby="conn-overlay-title" aria-describedby="conn-overlay-copy">
      <div className="conn-card panel-frame">
        <p className="overline">Multiplayer{conn.roomId ? ` · Room ${conn.roomId}` : ''}</p>
        <h2 id="conn-overlay-title">{title}</h2>
        <p id="conn-overlay-copy" className="conn-copy">
          {conn.error ?? 'Connection to the server was lost.'}
        </p>
        {reconnecting && (
          <div className="conn-progress" aria-hidden="true">
            <i />
          </div>
        )}
        <p className="conn-note">
          {reconnecting
            ? 'Live updates are paused while you are offline. The room keeps your seat for a short grace period — reconnecting resumes the same match.'
            : conn.errorCode === 'reconnect_failed'
              ? 'Live updates are paused while you are offline. Retry once your connection is back, or leave to return to the main menu.'
              : 'The server restarted or this room closed, so your previous seat can no longer be restored. Leave to return to the menu and join or host a new room.'}
        </p>
        <div className="conn-actions">
          <button type="button" className="btn ghost" onClick={onLeave}>
            Leave room
          </button>
          {canRetry && (
            <button type="button" className="btn primary" onClick={onRetry}>
              Retry now
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function GameScreen({ rules, save, network, audio, onExit, onRestart }: GameScreenProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [guideTopic, setGuideTopic] = useState<string | null>(null);
  const [communityView, setCommunityView] = useState<'none' | 'mods' | 'studio'>('none');
  const [studioReturn, setStudioReturn] = useState<'pause' | 'mods'>('pause');
  const sessionRef = useRef<GameSession | null>(null);
  const callbacksRef = useRef({ onExit, onRestart });
  callbacksRef.current = { onExit, onRestart };
  const tutorial = useTutorial(snap);
  const [matchChatOpen, setMatchChatOpen] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [briefingDismissed, setBriefingDismissed] = useState(false);
  const [makeupOpen, setMakeupOpen] = useState(false);
  const lastChatCountRef = useRef<number | null>(null);

  // Track unread room chat while in a live multiplayer match; reset between rounds/lobby.
  useEffect(() => {
    if (snap?.connection && snap.connection.status !== 'connected') setMatchChatOpen(false);
  }, [snap?.connection?.status]);

  useEffect(() => {
    const conn = snap?.connection;
    if (!conn || conn.phase !== 'playing') {
      lastChatCountRef.current = null;
      setMatchChatOpen(false);
      setUnreadChat(0);
      return;
    }
    const count = conn.lobby?.chat.length ?? 0;
    if (matchChatOpen) {
      lastChatCountRef.current = count;
      setUnreadChat(0);
      return;
    }
    if (lastChatCountRef.current === null) {
      lastChatCountRef.current = count;
      return;
    }
    if (count > lastChatCountRef.current) {
      const added = count - lastChatCountRef.current;
      setUnreadChat((u) => Math.min(99, u + added));
    }
    lastChatCountRef.current = count;
  }, [snap?.connection?.phase, snap?.connection?.lobby?.chat.length, matchChatOpen]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let session: GameSession;
    try {
      session = new GameSession(
        el,
        rules,
        audio,
        {
          onExit: () => callbacksRef.current.onExit(),
          onRestart: (r, seed) => callbacksRef.current.onRestart(r, seed),
        },
        save,
        network,
      );
    } catch (err) {
      console.error('[FRONTIER] Renderer failed to start', err);
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    sessionRef.current = session;
    if (import.meta.env.DEV) (window as unknown as { __FRONTIER__?: GameSession }).__FRONTIER__ = session;
    const unsub = session.subscribe(setSnap);
    return () => {
      unsub();
      session.destroy();
      sessionRef.current = null;
      if (import.meta.env.DEV) delete (window as unknown as { __FRONTIER__?: GameSession }).__FRONTIER__;
    };
  }, [rules, save, network, audio]);

  // Close popovers whenever a modal dialog opens or deployment begins.
  useEffect(() => {
    if (snap?.modal && snap.modal !== 'none') {
      setPanel((p) => (p ? null : p));
      setMatchChatOpen(false);
    }
    if (snap?.deploy.active) setPanel((p) => (p ? null : p));
  }, [snap?.modal, snap?.deploy.active]);

  const briefingVisible = Boolean(snap) && !briefingDismissed && (!snap!.connection || snap!.connection.phase === 'playing');

  // Use the briefing/loading window to pre-generate terrain chunks in time-sliced steps.
  useEffect(() => {
    if (!briefingVisible) return;
    let raf = 0;
    const step = (): void => {
      const sess = sessionRef.current;
      if (!sess) return;
      const more = sess.prewarmStep(2);
      if (more) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [briefingVisible]);

  // Grabber bars are real: drag a bottom sheet (popover or selected-structure drawer) down to dismiss it.
  useSheetDismiss(
    () => setPanel(null),
    () => {
      sessionRef.current?.clearSelection();
    },
  );

  // Panel and action shortcuts. Gameplay shortcuts live in GameSession.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const sess = sessionRef.current;
      if (!sess) return;
      if (sess.modal !== 'none' || sess.sim.deploying) return;
      if (e.code === 'Escape') {
        setPanel((p) => {
          if (p) {
            e.preventDefault();
            return null;
          }
          return p;
        });
        return;
      }
      if (e.repeat) return;
      switch (e.code) {
        case 'KeyB':
          e.preventDefault();
          if (sess.buildTool) sess.cancelBuild();
          setPanel((p) => (p === 'build' ? null : 'build'));
          break;
        case 'KeyQ':
          e.preventDefault();
          setPanel(null);
          sess.selectBuildWall();
          break;
        case 'KeyR':
          e.preventDefault();
          if (sess.buildTool) sess.cancelBuild();
          setPanel((p) => (p === 'research' ? null : 'research'));
          break;
        case 'KeyC':
          e.preventDefault();
          if (sess.buildTool) sess.cancelBuild();
          setPanel((p) => (p === 'base' ? null : 'base'));
          break;
        case 'KeyE':
          e.preventDefault();
          setPanel(null);
          sess.openTowerCreator();
          break;
        case 'KeyM':
          e.preventDefault();
          setPanel(null);
          sess.openMenu();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const s = sessionRef.current;

  if (error) {
    return (
      <div className="webgl-error">
        <div className="panel-frame error-card" role="alert">
          <p className="overline">Rendering unavailable</p>
          <h1>WebGL2 could not start</h1>
          <p>
            FRONTIER renders its 2D top-down battlefield with Three.js on WebGL2. Your browser or device refused to create a WebGL2 context. Try updating the browser,
            enabling hardware acceleration, or closing other graphics-heavy tabs.
          </p>
          <p className="error-detail">{error}</p>
          <button type="button" className="btn primary" onClick={onExit}>
            Back to main menu
          </button>
        </div>
      </div>
    );
  }

  const openInfo = (topic: string) => {
    const sess = sessionRef.current;
    if (!sess) return;
    if (sess.buildTool) sess.cancelBuild();
    setGuideTopic(topic);
    setPanel('guide');
  };

  // One persistent battlefield container across loading, deployment and gameplay.
  // Separate early-return trees would detach the WebGL canvas when the phase changes.
  let briefingOverlay: ReactNode = null;
  const shell = (children: ReactNode) => (
    <InfoContext.Provider value={openInfo}>
      <div className="game-root">
        <div className="battlefield" ref={containerRef} />
        {children}
        {briefingOverlay}
      </div>
    </InfoContext.Provider>
  );

  if (!snap || !s) {
    return shell(
      <div className="loading-boot" role="status">
        Preparing the battlefield…
      </div>,
    );
  }

  // Loading/briefing screen: shown between starting the game and deployment for
  // local sessions, and once a multiplayer room transitions out of the lobby.
  const showBriefing = briefingVisible;
  const briefingContext = snap.connection ? 'multiplayer' : 'local';
  const briefingDuration = missionBriefingDurationMs(briefingContext);

  if (showBriefing) {
    const briefing = buildMissionBriefing({
      context: briefingContext,
      rules: snap.rules,
      playerCount: snap.connection?.players.length ?? 1,
      savedRunWave: save ? snap.wave : null,
    });
    briefingOverlay = (
      <MissionBriefing
        content={briefing}
        roomName={snap.connection?.lobby?.name ?? null}
        durationMs={briefingDuration}
        onContinue={() => setBriefingDismissed(true)}
      />
    );
  }

  const connectionOverlay =
    snap.connection && snap.connection.phase === 'playing' && snap.connection.status !== 'connected' && snap.connection.status !== 'connecting' ? (
      <ConnectionOverlay conn={snap.connection} onRetry={() => s.retryConnection()} onLeave={() => void s.quitToMenu(false)} />
    ) : null;

  // -------------------------------------------------------------------------
  // Multiplayer pre-game lobby (connecting, lobby, join errors) — the persistent
  // battlefield container remains mounted underneath so the renderer survives the handoff.
  // -------------------------------------------------------------------------
  if (snap.connection && snap.connection.phase !== 'playing') {
    return shell(
      <PreGameLobby
        conn={snap.connection}
        onRetry={() => s.retryConnection()}
        onUpdateSettings={(settings) => {
          s.updateLobbySettings(settings);
        }}
        onStartGame={(settings) => {
          s.startMultiplayerGame(settings);
        }}
        onSendChat={(text, kind) => {
          s.sendLobbyChat(text, kind);
        }}
        onUpdateCard={(card) => {
          s.updatePlayerCard(card);
        }}
        onSetReady={(ready) => {
          s.setLobbyReady(ready);
        }}
        onExit={() => {
          void s.quitToMenu(false);
        }}
      />,
    );
  }

  // -------------------------------------------------------------------------
  // Deployment phase: choose where to establish the command base
  // -------------------------------------------------------------------------
  if (snap.deploy.active) {
    const dep = snap.deploy;
    const cand = dep.candidate;
    return shell(
      <div className="hud deploy-hud">
            <header className="deploy-top panel-frame">
              <div className="hud-brand">
                <span className="hud-logo" aria-hidden="true">
                  <svg viewBox="0 0 32 32" width="26" height="26">
                    <path d="M4 4h24v24H4z" fill="#0A1824" stroke="#1C3545" />
                    <path d="M16 6l8 4.5v11L16 26l-8-4.5v-11z" fill="#081722" stroke="#42DDF5" strokeWidth="1.5" />
                    <circle cx="16" cy="16" r="2.6" fill="#42DDF5" />
                  </svg>
                </span>
                <b className="hud-brand-name">FRONTIER</b>
                <span className="deploy-chip">Deployment</span>
              </div>
              <span className="deploy-top-meta">{snap.rules.presetName} · {formatCredits(snap.credits)} starting credits</span>
              {snap.connection && <NetPill conn={snap.connection} />}
            </header>

            <div className="deploy-card panel-frame" role="dialog" aria-modal="false" aria-labelledby="deploy-title">
              <div className="deploy-card-head">
                <div>
                  <p className="overline">Step 1 · Establish your base</p>
                  <h2 id="deploy-title">Choose a base location</h2>
                </div>
                <button type="button" className="btn ghost small" onClick={() => void s.quitToMenu(false)}>
                  Back to menu
                </button>
              </div>
              <p className="deploy-instruction">
                Move the preview across the starting area and click any valid cell to establish your base right there — or press Establish base. Valid sites show a green footprint.
              </p>

              <div className="deploy-status-row">
                <div className="deploy-site">
                  <span className="metric-label">Selected site</span>
                  <b>{dep.biomeName || 'Unknown terrain'}</b>
                  <em>{cand ? `Centre ${cand.x + 2}, ${cand.y + 2} · ${cand.buildableNear} buildable cells nearby` : 'Move over the grid'}</em>
                </div>
                <div className={`deploy-validity ${cand?.valid ? 'ok' : 'bad'}`} role="status">
                  {cand?.valid ? (
                    <>
                      <IconShield size={15} /> Valid site — safe ground with open routes
                    </>
                  ) : (
                    <>
                      <IconWarning size={15} /> {cand?.reason ?? 'Choose a location inside the deployment zone'}
                    </>
                  )}
                </div>
              </div>

              <div className="deploy-deposits">
                <span className="section-label">Resource deposits within reach</span>
                {dep.nearbyDeposits.length === 0 ? (
                  <p className="field-help">No deposits within reach of this site. Try moving closer to a glowing deposit.</p>
                ) : (
                  <div className="deploy-deposit-list">
                    {dep.nearbyDeposits.map((d) => (
                      <span className="deploy-deposit-chip" key={d.id}>
                        <i style={{ background: d.colorCss, boxShadow: `0 0 8px ${d.colorCss}` }} aria-hidden="true" />
                        <b>{d.name}</b>
                        <em>{d.distance} cells · {formatNumber(d.quantity)} units</em>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="deploy-actions">
                <button type="button" className="btn ghost" onClick={() => s.centerDeployment()}>
                  Recentre view
                </button>
                <button type="button" className="btn primary" onClick={() => s.confirmDeployment()} disabled={!cand?.valid}>
                  <IconPlay size={16} /> Establish base here
                </button>
              </div>
              <p className="deploy-hint">
                <span className="hint-desktop">Click a cell to place the base · drag to pan · wheel or pinch to zoom · you can pick anywhere in the revealed starting area except the 2-cell edge inset.</span>
                <span className="hint-mobile">Drag the base preview across the grid and release to found it · use two fingers to pan or pinch-zoom · any revealed site outside the 2-cell edge inset works.</span>
              </p>
            </div>

            <div className="toasts" aria-live="polite" aria-atomic="false">
              {snap.toasts.map((t) => (
                <div key={t.id} className={`toast tone-${t.tone}`}>
                  {t.tone === 'bad' || t.tone === 'warn' ? <IconWarning size={14} /> : null}
                  <span>{t.text}</span>
                </div>
              ))}
            </div>
            {connectionOverlay}
      </div>,
    );
  }

  // -------------------------------------------------------------------------
  // Normal gameplay HUD
  // -------------------------------------------------------------------------
  const endless = snap.totalWaves === 0;
  const baseRatio = snap.baseMaxHp > 0 ? snap.baseHp / snap.baseMaxHp : 0;
  const tone = baseTone(baseRatio);
  const placing = buildHint(snap);
  const tutorialPrompt = tutorial.prompt;
  const hasOverlay = panel !== null && snap.modal === 'none' && !snap.deploy.active;
  const strugglingCount = snap.combat.struggling.length;
  const conn = snap.connection;
  const pendingRequest = conn?.controlRequest ?? null;
  const isOwnPending = Boolean(pendingRequest && conn?.playerId && pendingRequest.requestedBy === conn.playerId);
  const canRespondPending = Boolean(
    pendingRequest && conn?.playerId && pendingRequest.requestedBy !== conn.playerId
    && (pendingRequest.targetIds.length === 0 || pendingRequest.targetIds.includes(conn.playerId)),
  );
  const cooldownSecs = conn ? Math.ceil(conn.controlCooldownMs / 1000) : 0;
  const versusControlLocked = Boolean(conn && snap.versusMode && (pendingRequest || cooldownSecs > 0));
  const controlLockTitle = pendingRequest ? 'A control request is waiting for an answer' : `Request rejected recently — try again in ${cooldownSecs}s`;

  const togglePanel = (id: PanelId) => {
    const next = panel === id ? null : id;
    if (next && s.buildTool) s.cancelBuild();
    if (id === 'guide' && next) setGuideTopic(guideTopic ?? 'getting-started');
    setPanel(next);
  };

  const runTutorialAction = (action: TutorialActionKind) => {
    switch (action) {
      case 'open_build':
        setPanel('build');
        break;
      case 'select_walls':
        setPanel(null);
        s.selectBuildWall();
        break;
      case 'start_wave':
        setPanel(null);
        s.startWave();
        break;
      case 'select_turret': {
        const first = snap.turrets[0];
        if (first) {
          setPanel(null);
          s.selectStructureById(first.id);
          tutorial.complete('upgrade_turret');
        }
        break;
      }
      case 'open_workshop':
        setPanel(null);
        s.openTowerCreator();
        tutorial.complete('turret_workshop');
        break;
      default:
        break;
    }
  };

  return shell(
    <>
        <div className="hud">
          {matchChatOpen && snap.connection && snap.connection.phase === 'playing' && (
            <MatchChat conn={snap.connection} onSend={(text, kind) => s.sendLobbyChat(text, kind)} onClose={() => setMatchChatOpen(false)} />
          )}
          <header className="hud-top panel-frame" aria-label="Command status">
            <div className="hud-left">
              <div className="hud-brand" title="FRONTIER">
                <span className="hud-logo" aria-hidden="true">
                  <svg viewBox="0 0 32 32" width="28" height="28">
                    <path d="M4 4h24v24H4z" fill="#0A1824" stroke="#1C3545" />
                    <path d="M4 16h24M16 4v24" stroke="rgba(66,221,245,0.25)" strokeWidth="0.8" />
                    <path d="M16 6l8 4.5v11L16 26l-8-4.5v-11z" fill="#081722" stroke="#42DDF5" strokeWidth="1.5" />
                    <circle cx="16" cy="16" r="2.6" fill="#42DDF5" />
                  </svg>
                </span>
                <b className="hud-brand-name">FRONTIER</b>
              </div>
              {snap.connection && <NetPill conn={snap.connection} />}
              <button
                type="button"
                className={`credits-button ${panel === 'credits' ? 'active' : ''}`}
                onClick={() => togglePanel('credits')}
                aria-expanded={panel === 'credits'}
                aria-label={`Credits: ${formatCredits(snap.credits)}. Open credit details`}
                title="Credits — click for income details"
              >
                <span className="credit-icon" aria-hidden="true">£</span>
                <span className="credit-amount">{formatCredits(snap.credits)}</span>
              </button>
            </div>

            <div className="hud-center">
              <button
                type="button"
                className={`hud-metric base-metric ${panel === 'base' ? 'active' : ''}`}
                onClick={() => togglePanel('base')}
                aria-expanded={panel === 'base'}
                aria-label={`Base health: ${Math.ceil(snap.baseHp)} of ${snap.baseMaxHp}. Open base management`}
                title="Base health — click to manage the base"
              >
                <span className="hud-metric-row">
                  <span className="hud-metric-label"><IconShield size={13} /> Base health</span>
                  <b className="hud-metric-value">{formatNumber(Math.ceil(snap.baseHp))} <em>/ {formatNumber(snap.baseMaxHp)}</em></b>
                </span>
                <span className="health-bar" role="presentation">
                  <span className={`tone-${tone}`} style={{ width: `${Math.max(0, Math.min(1, baseRatio)) * 100}%` }} />
                </span>
              </button>

              <button
                type="button"
                className={`hud-metric wave-metric ${panel === 'wave' ? 'active' : ''} ${snap.waveActive ? 'is-active' : ''}`}
                onClick={() => togglePanel('wave')}
                aria-expanded={panel === 'wave'}
                aria-label={`Wave ${snap.wave}${endless ? '' : ` of ${snap.totalWaves}`}. ${snap.waveActive ? `${snap.waveRemaining} enemies remaining` : 'Staging'}. Open wave details`}
                title="Wave details"
              >
                <span className="hud-metric-label">Wave {snap.wave} <em>/ {endless ? '∞' : snap.totalWaves}</em></span>
                <span className="wave-metric-sub">
                  {snap.waveActive ? (
                    <>
                      <i className="live-dot" aria-hidden="true" /> {snap.waveRemaining} remaining
                    </>
                  ) : snap.preview.boss ? (
                    'Boss wave next'
                  ) : (
                    `Next: ${shortPreview(snap)}`
                  )}
                </span>
              </button>
            </div>

            <div className="hud-right">
              {(!snap.connection || snap.versusMode) && (
                <button
                  type="button"
                  className={`icon-btn ${snap.paused ? 'active' : ''}`}
                  onClick={() => s.togglePause()}
                  disabled={versusControlLocked}
                  aria-label={snap.paused ? 'Resume simulation' : 'Pause simulation'}
                  title={versusControlLocked ? controlLockTitle : snap.connection ? (snap.paused ? 'Request resume (opponent must accept)' : 'Request pause (opponent must accept)') : snap.paused ? 'Resume (Space)' : 'Pause (Space)'}
                >
                  {snap.paused ? <IconPlay size={17} /> : <IconPause size={17} />}
                </button>
              )}
              {conn && snap.versusMode && cooldownSecs > 0 && !pendingRequest && (
                <span className="control-cooldown" title="Rejected requests trigger a short cooldown before you can request again">
                  Cooldown {cooldownSecs}s
                </span>
              )}
              <div
                className={`speed-group ${snap.connection ? 'shared' : ''}`}
                role="group"
                aria-label={snap.connection ? 'Shared game speed' : 'Simulation speed'}
                title={
                  snap.connection
                    ? snap.versusMode
                      ? 'Versus speed — request a speed and the opposing side accepts or rejects'
                      : snap.connection.permissions.changeSpeed
                        ? 'Shared game speed — applies to everyone in the room'
                        : 'Shared game speed — you do not have permission to change it'
                    : 'Simulation speed'
                }
              >
                {[1, 2, 3].map((n) => {
                  const speedLocked = snap.connection
                    ? snap.versusMode
                      ? versusControlLocked
                      : !snap.connection.permissions.changeSpeed
                    : false;
                  return (
                    <button
                      key={n}
                      type="button"
                      className={`speed-btn ${!snap.paused && snap.speed === n ? 'active' : ''}`}
                      onClick={() => s.setSpeed(n)}
                      disabled={speedLocked}
                      aria-pressed={!snap.paused && snap.speed === n}
                      title={speedLocked
                        ? snap.versusMode ? controlLockTitle : `${n}× shared speed (permission required)`
                        : snap.connection
                          ? snap.versusMode ? `${n}× speed — request (opposing side must accept)` : `${n}× shared speed`
                          : `${n}× speed`}
                    >
                      {n}×
                    </button>
                  );
                })}
              </div>
              {snap.connection && (
                <button
                  type="button"
                  className={`icon-btn chat-btn ${matchChatOpen ? 'active' : ''}`}
                  onClick={() => setMatchChatOpen((v) => !v)}
                  aria-label={`Room chat${unreadChat > 0 ? `, ${unreadChat} unread` : ''}`}
                  aria-expanded={matchChatOpen}
                  title="Room chat"
                >
                  <IconChat size={18} />
                  {unreadChat > 0 && <span className="btn-badge" aria-hidden="true">{unreadChat > 9 ? '9+' : unreadChat}</span>}
                </button>
              )}
              <button
                type="button"
                className={`icon-btn combat-btn ${panel === 'combat' ? 'active' : ''}`}
                onClick={() => togglePanel('combat')}
                aria-expanded={panel === 'combat'}
                aria-label={`Combat statistics${strugglingCount > 0 ? `, ${strugglingCount} towers need attention` : ''}`}
                title="Combat statistics"
              >
                <IconChart size={18} />
                {strugglingCount > 0 && <span className="btn-badge" aria-hidden="true">{strugglingCount}</span>}
              </button>
              <button
                type="button"
                className={`icon-btn makeup-btn ${makeupOpen ? 'active' : ''}`}
                onClick={() => setMakeupOpen(true)}
                aria-label="Tower makeup and enemy anti-glows"
                title="Tower makeup % and anti-glows"
              >
                <span className="makeup-glyph" aria-hidden="true">%</span>
              </button>
              <button
                type="button"
                className={`icon-btn ctl-info ${panel === 'guide' ? 'active' : ''}`}
                onClick={() => openInfo(guideTopic ?? 'getting-started')}
                aria-label="Open field guide"
                title="Field guide"
              >
                <IconInfo size={18} />
              </button>
              <button
                type="button"
                className={`icon-btn ${panel === 'settings' ? 'active' : ''}`}
                onClick={() => togglePanel('settings')}
                aria-label="Settings"
                aria-expanded={panel === 'settings'}
                title="Settings"
              >
                <IconSettings size={18} />
              </button>
            </div>
          </header>

          <div className="toasts" aria-live="polite" aria-atomic="false">
            {snap.toasts.map((t) => (
              <div key={t.id} className={`toast tone-${t.tone}`}>
                {t.tone === 'bad' || t.tone === 'warn' ? <IconWarning size={14} /> : null}
                <span>{t.text}</span>
              </div>
            ))}
          </div>

          {tutorialPrompt && snap.status === 'playing' && !snap.paused && !pendingRequest && (
            <aside className="tutorial-prompt" role="status" aria-live="polite" aria-label="Gameplay tip">
              <div className="tutorial-copy">
                <b>{tutorialPrompt.title}</b>
                <p>{tutorialPrompt.body}</p>
              </div>
              <div className="tutorial-actions">
                {tutorialPrompt.action && tutorialPrompt.actionLabel && (
                  <button type="button" className="btn cyan small" onClick={() => runTutorialAction(tutorialPrompt.action as TutorialActionKind)}>
                    {tutorialPrompt.actionLabel}
                  </button>
                )}
                <button type="button" className="icon-btn small" aria-label="Dismiss tip" title="Dismiss tip" onClick={() => tutorial.dismiss(tutorialPrompt.id)}>
                  <IconClose size={15} />
                </button>
              </div>
            </aside>
          )}

          {snap.baseFlash > 0 && <div key={`b${snap.baseFlash}`} className="fx-base-hit" aria-hidden="true" />}
          {snap.waveFlash > 0 && <div key={`w${snap.waveFlash}`} className="fx-wave-start" aria-hidden="true" />}

          {pendingRequest && conn && snap.modal === 'none' && (
            <div className={`control-request-banner ${isOwnPending ? 'waiting' : 'incoming'}`} role="status">
              <div className="control-request-copy">
                <b>
                  {isOwnPending
                    ? `Request sent — ${controlRequestLabel(pendingRequest)}`
                    : canRespondPending
                      ? `${pendingRequest.requestedByName} requests ${controlRequestLabel(pendingRequest)}`
                      : `Your side requested ${controlRequestLabel(pendingRequest)}`}
                </b>
                <span>
                  {isOwnPending || !canRespondPending
                    ? 'Waiting for the opposing side to accept or reject'
                    : 'Accept or reject — a rejection starts their request cooldown'}
                </span>
              </div>
              {canRespondPending && (
                <div className="control-request-actions">
                  <button type="button" className="btn primary small" onClick={() => s.respondControlRequest(pendingRequest.id, true)}>
                    Accept
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => s.respondControlRequest(pendingRequest.id, false)}>
                    Reject
                  </button>
                </div>
              )}
            </div>
          )}

          {snap.paused && snap.modal === 'none' && (
            <div className="paused-banner" role="status">
              <IconPause size={13} /> {conn ? 'Match paused — request resume to continue' : 'Paused — press Space to resume'}
            </div>
          )}

          <div className="context-dock">
            {snap.selectedEnemy && (
              <EnemyPanel
                info={snap.selectedEnemy}
                focus={snap.focus}
                onClose={() => s.clearSelection()}
                onFocus={(mode) => {
                  s.issueFocus(mode);
                  tutorial.complete('focus_target');
                }}
                onClearFocus={() => s.clearFocus()}
                onSelectComponent={(componentId) => s.selectComponent(snap.selectedEnemy!.id, componentId)}
              />
            )}
            {snap.selectedStructure && (
              <StructurePanel
                info={snap.selectedStructure}
                credits={snap.credits}
                towerCostMult={snap.towerCostMult}
                wave={snap.wave}
                waveActive={snap.waveActive}
                onClose={() => s.clearSelection()}
                onSetPolicy={(id, policy) => s.setTurretPolicy(id, policy)}
                onUpgrade={(id, stat) => s.upgradeTurret(id, stat)}
                onSetAmmo={(id, ammoId) => s.setTurretAmmo(id, ammoId)}
                onTrialAmmo={(ammoId) => s.unlockAmmoTrial(ammoId)}
                onUpgradeDefense={(id, stat) => s.upgradeDefense(id, stat)}
                onUpgradeWall={(id) => s.upgradeWall(id)}
                onMountWall={(id, weaponId) => s.mountWallWeapon(id, weaponId)}
                onUnmountWall={(id) => s.unmountWallWeapon(id)}
                onUpgradeTrap={(id) => s.upgradeRoadway(id)}
                onUpgradeTeleporter={(id) => s.upgradeTeleporter(id)}
                onUpgradeMiner={(id) => s.upgradeMiner(id)}
                onPrestigeMiner={(id) => s.prestigeMiner(id)}
                onLaunchMissileStrike={(targetId, count) => s.launchMissileStrike(targetId, count)}
                onSetTeleportReceiver={(id, receiverId) => s.setTeleportReceiver(id, receiverId)}
                onSetTeleportRule={(id, enemyType, receiverId) => s.setTeleportRule(id, enemyType, receiverId)}
                onSell={(id) => s.sellStructure(id)}
                onRepair={(id) => s.repairStructure(id)}
                onBuildAircraft={() => s.buildAircraft()}
                onOpenWorkshop={() => {
                  s.openTowerCreator();
                  tutorial.complete('turret_workshop');
                }}
                onOpenMenu={() => {
                  setPanel(null);
                  s.openMenu();
                }}
              />
            )}
            {snap.selectedDeposit && <DepositPanel info={snap.selectedDeposit} onClose={() => s.clearSelection()} />}
            {snap.selectedObstacle && <ObstaclePanel info={snap.selectedObstacle} onClose={() => s.clearSelection()} />}
          </div>

          <footer className="hud-bottom">
            {snap.blackholePreview && (
              <div className={`blackhole-warning panel-frame ${snap.blackholePreview.valid ? '' : 'invalid'}`} role="alert">
                <div className="bh-head">
                  <IconWarning size={16} />
                  <b>Black hole tower · gravitational interference warning</b>
                </div>
                <p>
                  Gravitational radius <b>{snap.blackholePreview.radius.toFixed(1)} cells</b>. Any turret inside this field loses <b>15% range and fire rate</b>.
                </p>
                {snap.blackholePreview.affected.length > 0 ? (
                  <ul className="bh-list">
                    {snap.blackholePreview.affected.slice(0, 6).map((a) => (
                      <li key={a.id}>{a.name} <em>{a.distance.toFixed(1)} cells away</em></li>
                    ))}
                    {snap.blackholePreview.affected.length > 6 && <li>+{snap.blackholePreview.affected.length - 6} more structures</li>}
                  </ul>
                ) : (
                  <p className="bh-clear">No existing structures are inside the influence radius at this position.</p>
                )}
                <p className="bh-hint">Move the preview away from valuable towers, or accept the trade-off. The warning disappears after placement.</p>
              </div>
            )}
            {placing && (
              <div className={`build-hint ${snap.touchMode ? 'touch-ui' : ''} ${snap.hover && !snap.hover.valid ? 'invalid' : ''}`} role="status">
                <span className="build-hint-text">
                  <b>{placing.remove ? placing.label : `Placing ${placing.label}`}</b>
                  <span className="hint-desktop"> — {placing.text} {placing.remove ? 'Right-click or Esc to finish.' : 'Right-click or Esc to cancel.'}</span>
                  <span className="hint-mobile"> — {placing.remove ? 'Tap ✓ to remove this channel (no refund).' : 'Drag the preview or tap a cell to move it, then tap ✓ to place.'}</span>
                </span>
                {snap.buildTool?.kind === 'trap' && snap.buildTool.trap === 'spring_trap' && (
                  <div className="spring-sides" role="group" aria-label="Spring trap sides">
                    <span>Spring sides</span>
                    {([
                      { bit: 1, label: 'N', dir: 'Up' },
                      { bit: 2, label: 'E', dir: 'Right' },
                      { bit: 4, label: 'S', dir: 'Down' },
                      { bit: 8, label: 'W', dir: 'Left' },
                    ] as const).map((side) => {
                      const active = Boolean(((snap.buildTool?.kind === 'trap' ? snap.buildTool.springSides ?? 15 : 15) & side.bit));
                      return (
                        <button
                          key={side.bit}
                          type="button"
                          className={`spring-side-btn ${active ? 'active' : ''}`}
                          aria-pressed={active}
                          title={`${side.dir} spring ${active ? 'active' : 'off'}`}
                          onClick={() => s.toggleSpringSide(side.bit)}
                        >
                          {side.label}
                        </button>
                      );
                    })}
                  </div>
                )}
                {snap.hover && !snap.hover.valid && snap.hover.reason && <span className="build-hint-reason">{snap.hover.reason}</span>}
                <div className="build-hint-controls">
                  <button type="button" className="hint-circle hint-x" aria-label="Cancel placement" title="Cancel placement" onClick={() => s.cancelBuild()}>
                    <IconClose size={18} />
                  </button>
                  <button
                    type="button"
                    className="hint-circle hint-tick"
                    aria-label={`${placing.remove ? 'Remove' : 'Place'} ${placing.label.split(' · ')[0]} here`}
                    title={placing.remove ? 'Remove here' : 'Place here'}
                    disabled={snap.hover ? !snap.hover.valid : false}
                    onClick={() => s.confirmGhostPlacement()}
                  >
                    <IconCheck size={20} />
                  </button>
                </div>
              </div>
            )}
            <div className="bottom-row">
              <nav className="action-bar panel-frame" aria-label="Main actions">
                <button
                  type="button"
                  className={`action-btn ${panel === 'build' || snap.buildTool ? 'active' : ''}`}
                  onClick={() => togglePanel('build')}
                  aria-expanded={panel === 'build'}
                  title="Build — turrets, Airbase, Turret Workshop and Explore (B)"
                >
                  <IconBuild size={21} />
                  <span>Build</span>
                  <kbd>B</kbd>
                </button>
                <button
                  type="button"
                  className={`action-btn ${snap.buildTool?.kind === 'wall' ? 'active' : ''} ${snap.features?.['structure:wall'] && !snap.features['structure:wall'].unlocked ? 'locked' : ''}`}
                  onClick={() => {
                    setPanel(null);
                    if (snap.features?.['structure:wall'] && !snap.features['structure:wall'].unlocked) {
                      setPanel('research');
                      return;
                    }
                    s.selectBuildWall();
                  }}
                  aria-pressed={snap.buildTool?.kind === 'wall'}
                  title={
                    snap.features?.['structure:wall'] && !snap.features['structure:wall'].unlocked
                      ? `Walls locked — research ${snap.features['structure:wall'].stageName} in Research (${snap.features['structure:wall'].rpCost} RP)`
                      : 'Walls — click or drag to place. Shape enemy routes (Q)'
                  }
                >
                  {snap.features?.['structure:wall'] && !snap.features['structure:wall'].unlocked ? <IconLock size={21} /> : <IconWall size={21} />}
                  <span>Walls</span>
                  <kbd>Q</kbd>
                </button>
                <button
                  type="button"
                  className={`action-btn ${panel === 'research' ? 'active' : ''}`}
                  onClick={() => togglePanel('research')}
                  aria-expanded={panel === 'research'}
                  title="Research — Field Research and permanent unlock trees (R)"
                >
                  <IconResearch size={21} />
                  <span>Research</span>
                  <kbd>R</kbd>
                </button>
                <button
                  type="button"
                  className={`action-btn ${panel === 'base' ? 'active' : ''}`}
                  onClick={() => togglePanel('base')}
                  aria-expanded={panel === 'base'}
                  title="Base — health, repairs and installation overview (C)"
                >
                  <IconShield size={21} />
                  <span>Base</span>
                  <kbd>C</kbd>
                </button>
              </nav>

              <div className={`wave-dock panel-frame ${snap.waveActive ? 'active' : ''}`}>
                {snap.waveActive ? (
                  <button
                    type="button"
                    className={`wave-status-btn ${panel === 'wave' ? 'active' : ''}`}
                    onClick={() => togglePanel('wave')}
                    aria-expanded={panel === 'wave'}
                    title="Wave details"
                  >
                    <span className="wave-radar" aria-hidden="true" />
                    <span className="wave-status-copy">
                      <b>Wave {snap.wave} in progress</b>
                      <em>{snap.waveRemaining} {snap.waveRemaining === 1 ? 'enemy' : 'enemies'} remaining</em>
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`wave-meta ${panel === 'wave' ? 'active' : ''}`}
                      onClick={() => togglePanel('wave')}
                      aria-expanded={panel === 'wave'}
                      title="Wave details"
                    >
                      <b>Wave {snap.wave}</b>
                      <em>{snap.autoWaves && snap.autoWaveIn > 0 ? `Auto in ${Math.max(1, Math.ceil(snap.autoWaveIn))}s` : 'Start'}</em>
                    </button>
                    <button type="button" className="btn launch" onClick={() => s.startWave()} disabled={snap.status !== 'playing'} title="Start the next wave (Enter)">
                      <IconPlay size={16} />
                      <span>Start</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className={`wave-auto-btn ${snap.autoWaves ? 'on' : ''}`}
                  onClick={() => s.toggleAutoWaves()}
                  aria-pressed={snap.autoWaves}
                  aria-label={snap.autoWaves ? 'Pause auto-next wave' : 'Enable auto-next wave'}
                  title={
                    snap.autoWaves
                      ? snap.waveActive
                        ? snap.connection
                          ? 'Auto-next wave on for the room — the next wave starts automatically'
                          : 'Autoplay on — the next wave starts automatically'
                        : `${snap.connection ? 'Auto-next wave on for the room' : 'Autoplay on'} — Wave ${snap.wave} starts automatically${snap.autoWaveIn > 0 ? ` in ${Math.ceil(snap.autoWaveIn)}s` : ''}`
                      : snap.connection
                        ? 'Auto-next wave off — click to enable room auto-next wave'
                        : 'Autoplay off — click to auto-start waves'
                  }
                >
                  {snap.autoWaves ? <IconPause size={16} /> : <IconPlay size={16} />}
                </button>
              </div>
            </div>
          </footer>

          {hasOverlay && <div className="panel-backdrop" onMouseDown={() => setPanel(null)} aria-hidden="true" />}
          {panel === 'build' && snap.modal === 'none' && (
            <BuildPanel
              snap={snap}
              onClose={() => setPanel(null)}
              onPickTurret={(config) => {
                setPanel(null);
                s.beginTurretPlacement(config);
              }}
              onPickAirbase={() => {
                setPanel(null);
                s.selectBuildAirbase();
              }}
              onPickRunway={() => {
                setPanel(null);
                s.selectBuildRunway();
              }}
              onPickMiner={() => {
                setPanel(null);
                s.selectBuildMiner();
              }}
              onPickTeleporter={() => {
                setPanel(null);
                s.selectBuildTeleporter();
              }}
              onPickReceiver={() => {
                setPanel(null);
                s.selectBuildReceiver();
              }}
              onPickTrap={(trap) => {
                setPanel(null);
                s.selectBuildTrap(trap);
              }}
              onPickDefense={(defenseType) => {
                setPanel(null);
                s.selectBuildDefense(defenseType);
              }}
              onPickTerrain={(terrain) => {
                setPanel(null);
                s.selectBuildTerrain(terrain);
              }}
              onOpenWorkshop={() => {
                setPanel(null);
                s.openTowerCreator();
                tutorial.complete('turret_workshop');
              }}
              onOpenResearch={() => {
                setPanel('research');
              }}
              onExplore={() => s.exploreExpansion()}
            />
          )}
          {panel === 'research' && snap.modal === 'none' && (
            <ResearchModal
              snap={snap}
              onClose={() => setPanel(null)}
              onUnlockPermanent={(stageId) => s.unlockResearch(stageId)}
              onUnlockField={(nodeId) => s.unlockFieldResearch(nodeId)}
              onTrialAmmo={(ammoId) => s.unlockAmmoTrial(ammoId)}
            />
          )}
          {panel === 'base' && snap.modal === 'none' && (
            <BasePanel
              snap={snap}
              onClose={() => setPanel(null)}
              onRepairBase={() => s.repairBase()}
              onOpenCredits={() => setPanel('credits')}
              onOpenMenu={() => {
                setPanel(null);
                s.openMenu();
              }}
              onUpgradeMissileSilo={() => s.upgradeMissileSilo()}
              onUpgradeSam={() => s.upgradeSam()}
            />
          )}
          {panel === 'credits' && snap.modal === 'none' && <CreditsPanel snap={snap} onClose={() => setPanel(null)} />}
          {panel === 'wave' && snap.modal === 'none' && (
            <WavePanel
              snap={snap}
              onClose={() => setPanel(null)}
              onStartWave={() => {
                setPanel(null);
                s.startWave();
              }}
            />
          )}
          {panel === 'settings' && snap.modal === 'none' && (
            <SettingsPanel
              snap={snap}
              tutorialEnabled={tutorial.enabled}
              onToggleTutorial={(enabled) => tutorial.setEnabled(enabled)}
              onToggleSound={() => s.toggleAudio()}
              onToggleDamageNumbers={() => s.toggleDamageNumbers()}
              onOpenGuide={() => {
                setGuideTopic('getting-started');
                setPanel('guide');
              }}
              onClose={() => setPanel(null)}
              onOpenMenu={() => {
                setPanel(null);
                s.openMenu();
              }}
              onSave={() => void s.saveNow()}
            />
          )}
          {panel === 'combat' && snap.modal === 'none' && (
            <CombatPanel
              combat={snap.combat}
              rules={snap.rules}
              wave={snap.wave}
              onClose={() => setPanel(null)}
              onOpenMakeup={() => setMakeupOpen(true)}
              onSelectTower={(id) => {
                setPanel(null);
                s.selectStructureById(id);
              }}
            />
          )}
          {panel === 'guide' && snap.modal === 'none' && <GuidePanel topic={guideTopic} onClose={() => setPanel(null)} />}
        </div>

        {snap.modal === 'tower' && (
          <TowerCreatorModal snap={snap} onClose={() => s.closeModal()} onDraft={(patch) => s.setTowerDraft(patch)} onConfirm={() => s.confirmTowerDraft()} />
        )}
        {makeupOpen && <TowerMakeupDialog analysis={snap.analysis} onClose={() => setMakeupOpen(false)} />}
        {snap.modal === 'menu' && (
          <PauseMenu
            snap={snap}
            onResume={() => s.closeModal()}
            onSave={() => void s.saveNow()}
            onToggleAudio={() => s.toggleAudio()}
            onQuit={() => void s.quitToMenu(true)}
            onOpenMods={() => setCommunityView('mods')}
            onOpenStudio={() => {
              setStudioReturn('pause');
              setCommunityView('studio');
            }}
          />
        )}
        {snap.modal === 'summary' && snap.summary && (
          <SummaryModal
            summary={snap.summary}
            multiplayer={Boolean(snap.connection)}
            canRematch={Boolean(snap.connection?.permissions.startGame)}
            canReturnToLobby={Boolean(snap.connection?.permissions.editSettings)}
            onReturnToLobby={() => {
              s.requestReturnToLobby();
            }}
            onRestart={() => {
              if (snap.connection) {
                s.requestRematch();
              } else {
                s.restartWithRules();
              }
            }}
            onExit={() => void s.quitToMenu(false)}
          />
        )}
        {communityView !== 'none' && (
          <Suspense
            fallback={
              <div className="lobby-loading-overlay" role="status">
                {communityView === 'mods' ? 'Loading Mod Manager…' : 'Loading Mod Studio…'}
              </div>
            }
          >
            {communityView === 'mods' && (
              <ModManager
                inGame
                onClose={() => setCommunityView('none')}
                onOpenStudio={() => {
                  setStudioReturn('mods');
                  setCommunityView('studio');
                }}
              />
            )}
            {communityView === 'studio' && <ModStudio onClose={() => setCommunityView(studioReturn === 'mods' ? 'mods' : 'none')} />}
          </Suspense>
        )}
        {connectionOverlay}
    </>,
  );
}
