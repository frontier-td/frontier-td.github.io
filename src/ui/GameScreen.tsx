import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GameRules, SaveGame } from '../sim/types';
import { AIRBASE_COST, ENEMIES, TRAP_DEFS, WEAPONS, turretCost } from '../sim/content';
import type { AudioFx } from '../audio/audio';
import { GameSession, type Snapshot } from '../session';
import { formatCredits, formatNumber } from '../format';
import { EnemyPanel, StructurePanel, DepositPanel, ObstaclePanel } from './Panels';
import { PauseMenu, SummaryModal, TowerCreatorModal } from './Modals';
import { BuildPanel, ResearchPanel, BasePanel, CreditsPanel, WavePanel, SettingsPanel } from './HudPanels';
import { CombatPanel, GuidePanel } from './InfoPanels';
import { InfoContext } from './InfoButton';
import { useTutorial, type TutorialActionKind } from './useTutorial';
import { useSheetDismiss } from './useSheetDismiss';
import { CareerWorldOverlay } from './CareerWorldOverlay';
import type { CareerPanelTab } from './CareerPanel';
// Secondary mod tooling is loaded on demand from both the lobby and a paused match.
const ModManager = lazy(() => import('./ModManager').then((module) => ({ default: module.ModManager })));
const ModStudio = lazy(() => import('./ModStudio').then((module) => ({ default: module.ModStudio })));
const CareerPanel = lazy(() => import('./CareerPanel').then((module) => ({ default: module.CareerPanel })));
import {
  IconBuild,
  IconChart,
  IconCheck,
  IconClose,
  IconInfo,
  IconPause,
  IconPlay,
  IconResearch,
  IconSettings,
  IconShield,
  IconWall,
  IconWarning,
} from './icons';

interface GameScreenProps {
  rules: GameRules;
  save: SaveGame | null;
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

function shortPreview(snap: Snapshot): string {
  const entries = snap.preview.entries;
  if (entries.length === 0) return '';
  const first = entries[0];
  const more = entries.length - 1;
  return `${first.count}× ${ENEMIES[first.type].name}${more > 0 ? ` +${more} more` : ''}`;
}

function buildHint(snap: Snapshot): { label: string; text: string } | null {
  const tool = snap.buildTool;
  if (!tool) return null;
  if (tool.kind === 'wall') {
    return { label: `Wall · ${formatCredits(snap.wallCost)}`, text: 'Choose a clear grid cell to place the wall.' };
  }
  if (tool.kind === 'airbase') {
    return { label: `Airbase · ${formatCredits(AIRBASE_COST)}`, text: 'Choose a clear 4×3 area to place the Airbase.' };
  }
  if (tool.kind === 'trap') {
    const trap = TRAP_DEFS[tool.trap];
    return { label: `${trap?.name ?? tool.trap} · ${formatCredits(trap?.cost ?? 0)}`, text: 'Pick any open cell — narrow paths catch the most enemies.' };
  }
  const weapon = WEAPONS[tool.config.weaponId];
  return { label: `${weapon?.name ?? tool.config.weaponId} turret · ${formatCredits(turretCost(tool.config))}`, text: 'Move the preview over a clear grid cell to place the turret.' };
}

export function GameScreen({ rules, save, audio, onExit, onRestart }: GameScreenProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [guideTopic, setGuideTopic] = useState<string | null>(null);
  const [communityView, setCommunityView] = useState<'none' | 'mods' | 'studio'>('none');
  const [careerOpen, setCareerOpen] = useState(false);
  const [careerTab, setCareerTab] = useState<CareerPanelTab>('overview');
  const [studioReturn, setStudioReturn] = useState<'pause' | 'mods'>('pause');
  const sessionRef = useRef<GameSession | null>(null);
  const callbacksRef = useRef({ onExit, onRestart });
  callbacksRef.current = { onExit, onRestart };
  const tutorial = useTutorial(snap);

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
  }, [rules, save, audio]);

  // Close popovers whenever a modal dialog opens or deployment begins.
  useEffect(() => {
    if (snap?.modal && snap.modal !== 'none') setPanel((p) => (p ? null : p));
    if (snap?.deploy.active) setPanel((p) => (p ? null : p));
  }, [snap?.modal, snap?.deploy.active]);

  // Grabber bars are real: drag a bottom sheet (popover or selected-structure drawer) down to dismiss it.
  useSheetDismiss(
    () => setPanel(null),
    () => {
      sessionRef.current?.clearSelection();
    },
  );

  // Colony Command pauses the battlefield while open; closing resumes cleanly.
  useEffect(() => {
    sessionRef.current?.setPanelPause(careerOpen && Boolean(snap?.careerMode));
    return () => {
      sessionRef.current?.setPanelPause(false);
    };
  }, [careerOpen, snap?.careerMode]);

  useEffect(() => {
    if (snap?.modal && snap.modal !== 'none' && !snap?.deploy.active) setCareerOpen(false);
  }, [snap?.modal, snap?.deploy.active]);

  useEffect(() => {
    if (!careerOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        setCareerOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [careerOpen]);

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
          setPanel((p) => {
            const next = p === 'build' ? null : 'build';
            if (next === 'build') sess.noteBuildOpened();
            return next;
          });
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
          if (sess.sim.rules.mode === 'career') {
            setPanel(null);
            setCareerTab('base');
            setCareerOpen(true);
          } else {
            setPanel((p) => (p === 'base' ? null : 'base'));
          }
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
  const shell = (children: ReactNode) => (
    <InfoContext.Provider value={openInfo}>
      <div className={`game-root ${snap?.careerMode ? 'is-career' : ''} ${snap?.career?.tutorial.active ? `tutorial-step-${snap.career.tutorial.step}` : ''}`}>
        <div className="battlefield" ref={containerRef} />
        {children}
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
                <span className="deploy-chip">{snap.careerMode ? 'Career Colony' : 'Deployment'}</span>
              </div>
              <span className="deploy-top-meta">{snap.rules.presetName} · {formatCredits(snap.credits)} starting credits</span>
            </header>

            <div className="deploy-card panel-frame" role="dialog" aria-modal="false" aria-labelledby="deploy-title">
              <div className="deploy-card-head">
                <div>
                  <p className="overline">Step 1 · {snap.careerMode ? 'Establish your colony base' : 'Establish your base'}</p>
                  <h2 id="deploy-title">{snap.careerMode ? 'Choose a colony site' : 'Choose a base location'}</h2>
                </div>
                <button type="button" className="btn ghost small" onClick={() => void s.quitToMenu(false)}>
                  Back to menu
                </button>
              </div>
              <p className="deploy-instruction">
                {snap.careerMode ? 'Choose where your command ship will land. The colony base can be founded on any valid site; nearby resource nodes shape your early extraction routes.' : 'Move the preview across the starting area and click any valid cell to establish your base right there — or press Establish base. Valid sites show a green footprint.'}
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
                  <IconPlay size={16} /> {snap.careerMode ? 'Establish colony here' : 'Establish base here'}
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

  const togglePanel = (id: PanelId) => {
    const next = panel === id ? null : id;
    if (next && s.buildTool) s.cancelBuild();
    if (id === 'guide' && next) setGuideTopic(guideTopic ?? 'getting-started');
    if (next === 'build') s.noteBuildOpened();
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
        {snap.careerMode && (
          <CareerWorldOverlay sessionRef={sessionRef} career={snap.career} active={snap.careerMode} onSkipConstruction={() => s.skipCareerDeployment()} />
        )}
        <div className="hud">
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
              {snap.careerMode && snap.career && (
                <>
                  <span className="career-hud-chip" title="Available research points">
                    <i aria-hidden="true">⚗</i> {snap.career.researchPoints} RP
                  </span>
                  <span className="career-hud-chip" title="Active extraction teams">
                    <i aria-hidden="true">⛏</i> {snap.career.activeTeams}/{snap.career.teams}
                  </span>
                </>
              )}
            </div>

            <div className="hud-center">
              <button
                type="button"
                className={`hud-metric base-metric ${panel === 'base' || careerOpen ? 'active' : ''}`}
                onClick={() => (snap.careerMode ? (setCareerTab('base'), setCareerOpen(true)) : togglePanel('base'))}
                aria-expanded={snap.careerMode ? careerOpen : panel === 'base'}
                aria-label={`Base health: ${Math.ceil(snap.baseHp)} of ${snap.baseMaxHp}. Open ${snap.careerMode ? 'colony' : 'base'} management`}
                title={snap.careerMode ? 'Base condition — open Colony Command' : 'Base health — click to manage the base'}
              >
                <span className="hud-metric-row">
                  <span className="hud-metric-label"><IconShield size={13} /> Base health</span>
                  <b className="hud-metric-value">{formatNumber(Math.ceil(snap.baseHp))} <em>/ {formatNumber(snap.baseMaxHp)}</em></b>
                </span>
                <span className="health-bar" role="presentation">
                  <span className={`tone-${tone}`} style={{ width: `${Math.max(0, Math.min(1, baseRatio)) * 100}%` }} />
                </span>
              </button>

              {snap.careerMode && snap.career ? (
                <button
                  type="button"
                  className={`hud-metric wave-metric career-metric ${snap.career.attack.active ? 'is-active' : ''} ${snap.career.power.deficit ? 'is-danger' : ''}`}
                  onClick={() => (setCareerTab('overview'), setCareerOpen(true))}
                  aria-expanded={careerOpen}
                  aria-label={`Colony power ${Math.round(snap.career.power.generation * 10) / 10} generation, ${Math.round(snap.career.power.consumption * 10) / 10} consumption. ${snap.career.attack.active ? 'Hostile raid in progress' : `Next raid in about ${snap.career.attack.nextIn} seconds`}. Open Colony Command`}
                  title="Colony overview — power, raids and base status"
                >
                  <span className="hud-metric-label">Power <em>{Math.round(snap.career.power.generation * 10) / 10} gen · {Math.round(snap.career.power.consumption * 10) / 10} use</em></span>
                  <span className={`wave-metric-sub ${snap.career.power.deficit ? 'tone-bad' : ''}`}>
                    {snap.career.attack.active ? (
                      <>
                        <i className="live-dot danger" aria-hidden="true" /> Hostile raid active
                      </>
                    ) : (
                      <>
                        {snap.career.power.deficit ? 'Power deficit · ' : ''}
                        Next raid ~{snap.career.attack.nextIn}s · {snap.career.attacksSurvived} survived
                      </>
                    )}
                  </span>
                </button>
              ) : (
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
              )}
            </div>

            <div className="hud-right">
              <button
                type="button"
                className={`icon-btn ${snap.paused ? 'active' : ''}`}
                onClick={() => s.togglePause()}
                aria-label={snap.paused ? 'Resume simulation' : 'Pause simulation'}
                title={snap.paused ? 'Resume (Space)' : 'Pause (Space)'}
              >
                {snap.paused ? <IconPlay size={17} /> : <IconPause size={17} />}
              </button>
              <div className="speed-group" role="group" aria-label="Simulation speed">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`speed-btn ${!snap.paused && snap.speed === n ? 'active' : ''}`}
                    onClick={() => s.setSpeed(n)}
                    aria-pressed={!snap.paused && snap.speed === n}
                    title={`${n}× speed`}
                  >
                    {n}×
                  </button>
                ))}
              </div>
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

          {!snap.careerMode && tutorialPrompt && snap.status === 'playing' && !snap.paused && (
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

          {snap.careerMode && snap.career && snap.career.tutorial.active && snap.status === 'playing' && (
            <aside className={`career-tutorial-card panel-frame ct-step-${snap.career.tutorial.step}`} role="status" aria-live="polite" aria-label="Interactive placement tutorial">
              <div className="ct-top">
                <span className="overline">Placement tutorial · Step {snap.career.tutorial.step + 1} of {snap.career.tutorial.totalSteps}</span>
                <div className="ct-dots" aria-hidden="true">
                  {Array.from({ length: snap.career.tutorial.totalSteps }).map((_, i) => (
                    <i key={i} className={i <= snap.career!.tutorial.step ? 'on' : ''} />
                  ))}
                </div>
              </div>
              <h3>{snap.career.tutorial.title}</h3>
              <p>{snap.career.tutorial.body}</p>
              {snap.career.tutorial.step === 0 && (
                <button type="button" className="btn primary small ct-start" onClick={() => s.startCareerTutorialStep()}>
                  <IconPlay size={14} /> Begin tutorial
                </button>
              )}
              {snap.career.tutorial.step === 1 && <p className="ct-hint">Tap the highlighted <b>Build</b> action below.</p>}
              {snap.career.tutorial.step === 2 && <p className="ct-hint">Select the highlighted <b>Autocannon</b> in the Build panel.</p>}
              {snap.career.tutorial.step === 3 && <p className="ct-hint">Move the ghost turret (or drag it on touch) until the preview turns green and the range ring shows.</p>}
              {snap.career.tutorial.step === 4 && (
                <p className="ct-hint">
                  {snap.touchMode ? 'Tap the highlighted ✓ button to confirm placement.' : 'Click the highlighted cell (or press ✓ on touch) to confirm placement.'}
                </p>
              )}
            </aside>
          )}

          {snap.baseFlash > 0 && <div key={`b${snap.baseFlash}`} className="fx-base-hit" aria-hidden="true" />}
          {snap.waveFlash > 0 && <div key={`w${snap.waveFlash}`} className="fx-wave-start" aria-hidden="true" />}

          {snap.paused && snap.modal === 'none' && (
            <div className="paused-banner" role="status">
              <IconPause size={13} /> Paused — press Space to resume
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
                waveActive={snap.waveActive}
                onClose={() => s.clearSelection()}
                onSetPolicy={(id, policy) => s.setTurretPolicy(id, policy)}
                onUpgrade={(id, stat) => s.upgradeTurret(id, stat)}
                onUpgradeTrap={(id) => s.upgradeRoadway(id)}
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
            {placing && (
              <div className={`build-hint ${snap.touchMode ? 'touch-ui' : ''} ${snap.hover && !snap.hover.valid ? 'invalid' : ''}`} role="status">
                <span className="build-hint-text">
                  <b>Placing {placing.label}</b>
                  <span className="hint-desktop"> — {placing.text} Right-click or Esc to cancel.</span>
                  <span className="hint-mobile"> — Drag the preview or tap a cell to move it, then tap ✓ to place.</span>
                </span>
                {snap.hover && !snap.hover.valid && snap.hover.reason && <span className="build-hint-reason">{snap.hover.reason}</span>}
                <div className="build-hint-controls">
                  <button type="button" className="hint-circle hint-x" aria-label="Cancel placement" title="Cancel placement" onClick={() => s.cancelBuild()}>
                    <IconClose size={18} />
                  </button>
                  <button
                    type="button"
                    className={`hint-circle hint-tick ${snap.careerMode && snap.career?.tutorial.active && snap.career.tutorial.step === 4 ? 'tutorial-highlight' : ''}`}
                    aria-label={`Place ${placing.label.split(' · ')[0]} here`}
                    title="Place here"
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
                  className={`action-btn ${panel === 'build' || snap.buildTool?.kind === 'turret' || snap.buildTool?.kind === 'airbase' ? 'active' : ''} ${snap.careerMode && snap.career?.tutorial.active && snap.career.tutorial.step === 1 ? 'tutorial-highlight' : ''}`}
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
                  className={`action-btn ${snap.buildTool?.kind === 'wall' ? 'active' : ''}`}
                  onClick={() => {
                    setPanel(null);
                    s.selectBuildWall();
                  }}
                  aria-pressed={snap.buildTool?.kind === 'wall'}
                  title="Walls — click or drag to place. Shape enemy routes (Q)"
                >
                  <IconWall size={21} />
                  <span>Walls</span>
                  <kbd>Q</kbd>
                </button>
                <button
                  type="button"
                  className={`action-btn ${panel === 'research' ? 'active' : ''}`}
                  onClick={() => togglePanel('research')}
                  aria-expanded={panel === 'research'}
                  title="Research — weapon systems, upgrades and payloads (R)"
                >
                  <IconResearch size={21} />
                  <span>Research</span>
                  <kbd>R</kbd>
                </button>
                {snap.careerMode ? (
                  <button
                    type="button"
                    className={`action-btn ${careerOpen ? 'active' : ''} ${snap.career?.tutorial.completed ? '' : 'is-locked'}`}
                    onClick={() => { setCareerTab('base'); setCareerOpen(true); }}
                    aria-expanded={careerOpen}
                    title="Colony — base grid, floors, power, extraction, finance and challenges (C)"
                  >
                    <IconShield size={21} />
                    <span>Colony</span>
                    <kbd>C</kbd>
                  </button>
                ) : (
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
                )}
              </nav>

              {snap.careerMode && snap.career ? (
                <div className={`wave-dock panel-frame career-dock ${snap.career.attack.active ? 'active' : ''}`}>
                  <button type="button" className="wave-status-btn" onClick={() => { setCareerTab('overview'); setCareerOpen(true); }} title="Open colony overview">
                    <span className="wave-radar" aria-hidden="true" />
                    <span className="wave-status-copy">
                      <b>{snap.career.attack.active ? 'Hostile raid in progress' : 'Colonisation in progress'}</b>
                      <em>
                        {snap.career.attack.active
                          ? `${snap.enemiesAlive} hostile${snap.enemiesAlive === 1 ? '' : 's'} active · repairs open in Colony`
                          : `Next raid ~${snap.career.attack.nextIn}s · ${snap.career.attacksSurvived} survived · Colony (C)`}
                      </em>
                    </span>
                  </button>
                </div>
              ) : (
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
                      <em>Start free</em>
                    </button>
                    <button type="button" className="btn launch" onClick={() => s.startWave()} disabled={snap.status !== 'playing'} title="Start the next wave (Enter) — always free">
                      <IconPlay size={16} />
                      <span>Start Wave</span>
                    </button>
                  </>
                )}
              </div>
              )}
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
              onPickTrap={(trap) => {
                setPanel(null);
                s.selectBuildTrap(trap);
              }}
              onOpenWorkshop={() => {
                setPanel(null);
                s.openTowerCreator();
                tutorial.complete('turret_workshop');
              }}
              onExplore={() => s.exploreExpansion()}
            />
          )}
          {panel === 'research' && snap.modal === 'none' && (
            <ResearchPanel
              snap={snap}
              onClose={() => setPanel(null)}
              onManageTurret={(id) => {
                setPanel(null);
                s.selectStructureById(id);
              }}
              onOpenWorkshop={() => {
                setPanel(null);
                s.openTowerCreator();
                tutorial.complete('turret_workshop');
              }}
            />
          )}
          {panel === 'base' && snap.modal === 'none' && (
            <BasePanel snap={snap} onClose={() => setPanel(null)} onRepairBase={() => s.repairBase()} onOpenCredits={() => setPanel('credits')} onOpenMenu={() => { setPanel(null); s.openMenu(); }} />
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
        {careerOpen && snap.careerMode && snap.modal === 'none' && !snap.deploy.active && (
          <Suspense fallback={<div className="lobby-loading-overlay" role="status">Loading Colony Command…</div>}>
            <CareerPanel
              inGame
              initialTab={careerTab}
              onClose={() => setCareerOpen(false)}
              onRevisitTutorial={() => {
                setCareerOpen(false);
                s.revisitCareerTutorial();
              }}
            />
          </Suspense>
        )}
        {snap.modal === 'summary' && snap.summary && (
          <SummaryModal summary={snap.summary} onRestart={() => s.restartWithRules()} onExit={() => void s.quitToMenu(false)} />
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
    </>,
  );
}
