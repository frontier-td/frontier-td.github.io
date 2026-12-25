// Colony Command panel: progressive-disclosure management UI for Career mode.
// All numbers and mutations come from the authoritative CareerEngine; the panel
// re-renders from useCareer() and never computes economy transactions itself.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CAREER_RESOURCES,
  FLOOR_DEFS,
  FLOOR_STATUS_LABEL,
  IMPORT_CONFIG,
  RESOURCE_ORDER,
  ATTACK_CONFIG,
  columnCost,
} from '../Game/Career/config';
import { evaluateChallenge, type ConditionProgress } from '../Game/Career/challenges';
import { getCareerWeaponCatalog, MOD_BALANCE_WARNING } from '../Game/Career/weapons';
import { resetCareerForFreshStart, useCareer } from '../Game/Career/careerService';
import { useProgression } from '../Game/Progression/useProgression';
import type { CareerResult } from '../Game/Career/engine';
import type { FloorState } from '../Game/Career/types';
import { formatCredits, formatNumber } from '../format';
import { IconClose, IconCheck, IconWarning, IconLock } from './icons';

export type CareerPanelTab = 'overview' | 'base' | 'extraction' | 'industry' | 'economy' | 'challenges';
type TabId = CareerPanelTab;

interface CareerPanelProps {
  onClose: () => void;
  inGame?: boolean;
  onRevisitTutorial?: () => void;
  onOpenSave?: () => void;
  initialTab?: CareerPanelTab;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'base', label: 'Base Grid' },
  { id: 'extraction', label: 'Extraction' },
  { id: 'industry', label: 'Industry' },
  { id: 'economy', label: 'Economy' },
  { id: 'challenges', label: 'Challenges' },
];

function materialText(materials: Record<string, number>): string {
  const entries = Object.entries(materials).filter(([, q]) => q > 0);
  if (entries.length === 0) return 'No materials';
  return entries.map(([id, q]) => `${CAREER_RESOURCES[id]?.name ?? id} ×${q}`).join(' · ');
}

function secondsText(s: number): string {
  if (s < 60) return `${Math.max(0, Math.ceil(s))}s`;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}m ${sec.toString().padStart(2, '0')}s`;
}

function ProgressRows({ rows, depth = 0 }: { rows: ConditionProgress[]; depth?: number }) {
  return (
    <ul className="cp-progress-list" style={{ marginLeft: depth * 12 }}>
      {rows.map((row, i) => (
        <li key={`${row.label}-${i}`} className={row.met ? 'met' : 'todo'}>
          {row.children ? (
            <>
              <span className={`cp-progress-mark ${row.met ? 'ok' : ''}`}>{row.met ? '✓' : '•'}</span>
              <span className="cp-progress-label">
                {row.label}: {row.current}/{row.target}
              </span>
              <ProgressRows rows={row.children} depth={depth + 1} />
            </>
          ) : (
            <>
              <span className={`cp-progress-mark ${row.met ? 'ok' : ''}`}>{row.met ? '✓' : '○'}</span>
              <span className="cp-progress-label">{row.label}</span>
              <b className="cp-progress-value">
                {formatNumber(row.current)} / {formatNumber(row.target)}
              </b>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function rewardText(def: { rewards: { research_points?: number; currency?: number; resources?: Record<string, number>; unlock?: string[] } }): string {
  const parts: string[] = [];
  if (def.rewards.research_points) parts.push(`${def.rewards.research_points} RP`);
  if (def.rewards.currency) parts.push(formatCredits(def.rewards.currency));
  if (def.rewards.resources) {
    for (const [id, qty] of Object.entries(def.rewards.resources)) parts.push(`${qty} ${CAREER_RESOURCES[id]?.name ?? id}`);
  }
  if (def.rewards.unlock?.length) parts.push(`Unlock: ${def.rewards.unlock.join(', ')}`);
  return parts.length > 0 ? parts.join(' · ') : 'No reward configured';
}

function floorOutput(floor: FloorState): string {
  const def = FLOOR_DEFS[floor.type];
  if (!def) return '';
  const lvl = floor.level;
  const pct = (v: number): string => `${Math.round(v * lvl * 100)}%`;
  const parts: string[] = [];
  if (def.power < 0) parts.push(`Generates ${Math.round(-def.power * lvl * 10) / 10} power`);
  if (def.power > 0) parts.push(`Uses ${Math.round(def.power * lvl * 10) / 10} power`);
  if (def.powerStorage) parts.push(`Storage +${def.powerStorage * lvl}`);
  if (def.water !== undefined && def.water < 0) parts.push(`Produces ${Math.round(-def.water * lvl * 10) / 10} water/s`);
  if (def.water !== undefined && def.water > 0) parts.push(`Uses ${Math.round(def.water * lvl * 10) / 100} water/s`);
  if (def.storage) parts.push(`Stock cap +${def.storage * lvl}`);
  if (def.researchRate) parts.push(`Research output ${pct(def.researchRate / 100)}`);
  if (def.factory) parts.push('Enables weapon manufacturing');
  if (def.recycling) parts.push('Enables salvage processing');
  if (def.bonuses) {
    for (const [key, val] of Object.entries(def.bonuses)) {
      if (!val) continue;
      const labels: Record<string, string> = {
        researchSpeed: 'Research speed',
        sellBonus: 'Sale prices',
        operatingCost: 'Operating costs',
        productionSpeed: 'Production speed',
        materialEfficiency: 'Material efficiency',
        extractionYield: 'Extraction yield',
        travelSpeed: 'Team travel speed',
        carryCapacity: 'Team capacity',
      };
      const sign = key === 'operatingCost' || key === 'materialEfficiency' ? '-' : '+';
      parts.push(`${labels[key] ?? key} ${sign}${Math.round(val * lvl)}%`);
    }
  }
  return parts.join(' · ') || def.description;
}

export function CareerPanel({ onClose, inGame = false, onRevisitTutorial, onOpenSave, initialTab = 'overview' }: CareerPanelProps) {
  const { state, engine, revision } = useCareer();
  const progression = useProgression();
  const [tab, setTab] = useState<TabId>(initialTab);
  const [selectedColumn, setSelectedColumn] = useState(0);
  const [selectedFloor, setSelectedFloor] = useState<number | null>(null);
  const [buildType, setBuildType] = useState<string | null>(null);
  const [sellQty, setSellQty] = useState(10);
  const [importResource, setImportResource] = useState('iron');
  const [importQty, setImportQty] = useState(50);
  const [teamTargets, setTeamTargets] = useState<Record<number, string>>({});
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Jump back to the top of each section when switching tabs.
  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [tab]);

  const act = (result: CareerResult, successText?: string): boolean => {
    if (result.ok) {
      setNotice(successText ? { tone: 'good', text: successText } : null);
      return true;
    }
    setNotice({ tone: 'bad', text: result.reason ?? 'Action unavailable' });
    return false;
  };

  const bonuses = engine.getBonuses();
  const operating = engine.getOperatingRate();
  const incomeEntries = state.ledger.filter((e) => e.amount > 0).slice(0, 3);
  const lastLedger = state.ledger.slice(0, 9);
  const now = Date.now();
  const currentColumn = state.columns.find((c) => c.index === selectedColumn) ?? state.columns[0];
  const floor = selectedFloor !== null ? currentColumn?.floors.find((f, i) => f.index === selectedFloor || i === selectedFloor) : undefined;
  const floorQuote = floor ? engine.getFloorUpgradeQuote(currentColumn?.index ?? 0, floor.index) : null;
  const nextColumnIndex = state.columns.reduce((m, c) => Math.max(m, c.index), -1) + 1;
  const nextColumnPrice = columnCost(nextColumnIndex);
  const catalog = useMemo(() => getCareerWeaponCatalog(), []);
  const moddedWeapons = catalog.filter((w) => w.modded);
  const activeOrders = state.production.filter((o) => o.status === 'in_progress');
  const inTransit = state.imports.filter((o) => o.status === 'in_transit');
  const completedChallenges = state.challenges.completed;
  const completedCount = Object.keys(completedChallenges).length;
  const challengeCtx = { state, unlockedResearchCount: progression.profile.unlockedResearch.length };
  const importQuote = engine.getImportQuote(importResource, importQty) ?? engine.getImportQuote(importResource, IMPORT_CONFIG.minQuantity)!;
  const storageCap = engine.getStorageCapacity();
  const step = state.tutorial.step;
  const titleId = `career-panel-title-${inGame ? 'game' : 'lobby'}`;

  const selectColumn = (index: number): void => {
    setSelectedColumn(index);
    setSelectedFloor(null);
    setBuildType(null);
  };

  return (
    <div className="career-overlay" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="career-panel panel-frame" data-rev={revision}>
        <header className="career-head">
          <div>
            <p className="overline">Career · Colony Command</p>
            <h2 id={titleId}>Colony Command</h2>
          </div>
          <div className="career-head-stats" aria-label="Colony summary">
            <span className="career-chip"><em>Funds</em><b>{formatCredits(state.currency)}</b></span>
            <span className={`career-chip ${state.power.deficit ? 'bad' : ''}`}>
              <em>Power</em>
              <b>{Math.round(state.power.generation * 10) / 10} / {Math.round(state.power.consumption * 10) / 10}</b>
            </span>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close Colony Command">
              <IconClose size={18} />
            </button>
          </div>
        </header>

        <nav className="career-tabs" aria-label="Colony sections">
          {TABS.map((t) => (
            <button key={t.id} type="button" className={`career-tab ${tab === t.id ? 'active' : ''}`} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
              {t.id === 'challenges' && completedCount > 0 && <span className="mini-count">{completedCount}</span>}
            </button>
          ))}
        </nav>

        {state.gameOver.active && (
          <div className="career-banner bad" role="alert">
            <IconWarning size={16} />
            <span>
              <b>Colony collapsed:</b> {state.gameOver.reason ?? 'The colony has failed.'} Import a save, or abandon this colony and begin again — your level, research and offline profile are kept.
            </span>
            <span className="cp-reset-actions">
              {confirmReset ? (
                <>
                  <button type="button" className="btn primary small" onClick={() => { resetCareerForFreshStart(); setConfirmReset(false); setNotice({ tone: 'good', text: 'Fresh colony ready. Return to Play to choose a new base site.' }); }}>
                    Confirm fresh colony
                  </button>
                  <button type="button" className="btn ghost small" onClick={() => setConfirmReset(false)}>Cancel</button>
                </>
              ) : (
                <button type="button" className="btn secondary small" onClick={() => setConfirmReset(true)}>Start fresh colony</button>
              )}
            </span>
          </div>
        )}
        {state.warnings.slice(-2).map((w) => (
          <div key={w} className="career-banner warn" role="status">
            <IconWarning size={15} />
            <span>{w}</span>
          </div>
        ))}
        {notice && (
          <div className={`career-banner ${notice.tone}`} role="status">
            {notice.tone === 'bad' ? <IconWarning size={15} /> : <IconCheck size={15} />}
            <span>{notice.text}</span>
            <button type="button" className="career-banner-x" onClick={() => setNotice(null)} aria-label="Dismiss message">
              <IconClose size={13} />
            </button>
          </div>
        )}

        <div className="career-body" ref={bodyRef}>
          {tab === 'overview' && (
            <div className="career-section">
              {!state.tutorial.completed && (
                <div className="career-card highlight">
                  <h3>Placement tutorial in progress</h3>
                  <p>
                    Follow the on-screen prompts: open Build, pick the Autocannon, preview a cell, and confirm placement. Colony expansion unlocks the moment the turret is placed.
                  </p>
                </div>
              )}
              {!state.base.deployed && (
                <div className="career-card highlight">
                  <h3>No base on record yet</h3>
                  <p>Return to Play and deploy a Career colony. Choose a clear site to establish your command base; resource nodes will generate around it.</p>
                </div>
              )}
              <div className="career-stat-grid">
                <div><span>Funds</span><b>{formatCredits(state.currency)}</b></div>
                <div><span>Net operating (estimate)</span><b className={operating.net >= 0 ? 'good' : 'bad'}>{operating.net >= 0 ? '+' : ''}{formatCredits(operating.net)}/s</b></div>
                <div><span>Income / Expenses</span><b>{formatCredits(state.totalIncome)} / {formatCredits(state.totalExpenses)}</b></div>
                <div><span>Power</span><b className={state.power.deficit ? 'bad' : 'good'}>{Math.round(state.power.generation * 10) / 10} gen · {Math.round(state.power.consumption * 10) / 10} use</b></div>
                <div><span>Energy stored</span><b>{Math.round(state.power.stored)} / {Math.round(state.power.capacity)}</b></div>
                <div><span>Storage</span><b>{formatNumber(storageCap)} per resource</b></div>
                <div><span>Research points</span><b>{progression.profile.researchPoints}</b></div>
                <div><span>Research progress</span><b>{Math.floor(state.researchProgress)} / 90 lab-seconds</b></div>
                <div><span>Attacks survived</span><b>{state.stats.attacksSurvived}</b></div>
                <div><span>Next hostile group</span><b>{state.attack.active ? 'Inbound now' : state.base.deployed ? `~${Math.max(0, Math.ceil(state.attack.nextIn))}s` : 'After deployment'}</b></div>
                <div><span>Extraction teams</span><b>{state.teams.length} / {engine.getMaxTeams()}</b></div>
                <div><span>Columns / floors</span><b>{state.columns.length} / {engine.getFloorCount()}</b></div>
              </div>
              <div className="career-card">
                <h3>How the colony grows</h3>
                <p>
                  Deploy teams to resource nodes; deliveries auto-sell the configured share and store the rest. Sell stock manually or import shortages at a price and delivery delay. Factory floors turn materials into weapon stock — research schematics first. Every floor and team adds operating cost, so keep income above upkeep or the colony eventually collapses.
                </p>
              </div>
              <div className="career-actions-row">
                {onRevisitTutorial && (
                  <button type="button" className="btn secondary small" onClick={onRevisitTutorial}>
                    Revisit placement tutorial
                  </button>
                )}
                {onOpenSave && (
                  <button type="button" className="btn secondary small" onClick={onOpenSave}>
                    Profile &amp; save data
                  </button>
                )}
              </div>
              {state.tutorial.completed && (
                <p className="field-help">
                  Tutorial complete. Placement step {step}/{5}. You can revisit the tutorial at any time; your colony progression stays unlocked.
                </p>
              )}
            </div>
          )}

          {tab === 'base' && (
            <div className="career-section">
              <div className="career-section-head">
                <div>
                  <h3>Base grid</h3>
                  <p className="field-help">Columns expand the colony sideways; floors stack vertically inside each purchased column. Nothing is capped by progression.</p>
                </div>
              </div>
              <div className="cp-column-strip" role="tablist" aria-label="Base columns">
                {state.columns.map((col) => (
                  <button
                    key={col.index}
                    type="button"
                    role="tab"
                    aria-selected={selectedColumn === col.index}
                    className={`cp-column-btn ${selectedColumn === col.index ? 'active' : ''}`}
                    onClick={() => selectColumn(col.index)}
                  >
                    <b>Column {col.index + 1}</b>
                    <em>{col.floors.length} floor{col.floors.length === 1 ? '' : 's'}</em>
                  </button>
                ))}
                <button
                  type="button"
                  className="cp-column-btn buy"
                  disabled={state.gameOver.active}
                  onClick={() => {
                    if (act(engine.purchaseColumn(Date.now()), `Column ${nextColumnIndex + 1} purchased.`)) {
                      selectColumn(nextColumnIndex);
                    }
                  }}
                >
                  <b>+ Column {nextColumnIndex + 1}</b>
                  <em>{formatCredits(nextColumnPrice)}</em>
                </button>
                {[1, 2].map((offset) => (
                  <span key={offset} className="cp-column-btn locked" aria-label={`Column ${nextColumnIndex + 1 + offset} unavailable`}>
                    <b>
                      <IconLock size={12} /> Column {nextColumnIndex + 1 + offset}
                    </b>
                    <em>Purchase the previous column first</em>
                  </span>
                ))}
              </div>

              {currentColumn && (
                <div className="cp-column-detail">
                  <div className="career-section-head">
                    <h3>Column {currentColumn.index + 1}</h3>
                    <span className="cp-meta">{currentColumn.floors.length} floor{currentColumn.floors.length === 1 ? '' : 's'} · base row (floor 0) handles extraction dispatch</span>
                  </div>
                  <div className="cp-floor-grid" role="list">
                    {currentColumn.floors.map((f) => (
                      <button
                        key={f.index}
                        type="button"
                        role="listitem"
                        className={`cp-floor-card status-${f.status} ${selectedFloor === f.index ? 'selected' : ''}`}
                        onClick={() => {
                          setSelectedFloor(f.index);
                          setBuildType(null);
                        }}
                      >
                        <span className="cp-floor-icon" aria-hidden="true">{f.type === 'factory' ? '⚙' : f.type === 'power_generation' ? '⚡' : f.type === 'research_lab' ? '⚗' : f.type === 'storage' ? '▦' : f.type === 'finance' ? '£' : '▣'}</span>
                        <span className="cp-floor-copy">
                          <b>{FLOOR_DEFS[f.type]?.name ?? f.type} <em>L{f.level}</em></b>
                          <small>{FLOOR_STATUS_LABEL[f.status]}{f.reason ? ` · ${f.reason}` : ''}</small>
                          <small>{floorOutput(f)}</small>
                        </span>
                      </button>
                    ))}
                    <button type="button" className="cp-floor-card add" onClick={() => { setBuildType(buildType === null ? FLOOR_DEFS[Object.keys(FLOOR_DEFS)[0]].id : null); setSelectedFloor(null); }}>
                      <span className="cp-floor-icon" aria-hidden="true">+</span>
                      <span className="cp-floor-copy">
                        <b>Construct floor {currentColumn.floors.length + 1}</b>
                        <small>Choose a specialisation, see all requirements before confirming</small>
                      </span>
                    </button>
                  </div>

                  {buildType !== null && (() => {
                    const q = engine.getFloorBuildQuote(buildType);
                    if (!q) return null;
                    return (
                      <div className="cp-floor-detail panel-frame">
                        <h4>Construct {q.def.name}</h4>
                        <p className="field-help">{q.def.description}</p>
                        <div className="cp-kv">
                          <span>Currency cost</span><b>{formatCredits(q.currency)}</b>
                          <span>Materials</span><b>{materialText(q.materials)}</b>
                          <span>Build time</span><b>{q.buildSeconds}s</b>
                          <span>Power</span><b>{q.def.power < 0 ? `+${-q.def.power} generation` : `${q.def.power} consumption`} per level</b>
                          {q.def.water !== undefined && <><span>Water</span><b>{q.def.water < 0 ? `+${-q.def.water} production` : `${q.def.water} consumption`} per level</b></>}
                          <span>Upkeep</span><b>{formatCredits(q.def.upkeep)}/s at L1</b>
                          <span>Research</span><b>{q.def.requiresResearch ?? 'None'}</b>
                        </div>
                        {!q.unlocked && <p className="cp-warn">Locked — requires research {q.def.requiresResearch}.</p>}
                        <div className="career-actions-row">
                          <button
                            type="button"
                            className="btn primary small"
                            disabled={!q.unlocked || state.currency + 1e-6 < q.currency}
                            onClick={() => {
                              if (act(engine.buildFloor(currentColumn.index, buildType, Date.now()), `${q.def.name} construction started.`)) {
                                setBuildType(null);
                              }
                            }}
                          >
                            Confirm construction · {formatCredits(q.currency)}
                          </button>
                          <button type="button" className="btn ghost small" onClick={() => setBuildType(null)}>Cancel</button>
                        </div>
                      </div>
                    );
                  })()}

                  {floor && currentColumn && (
                    <div className="cp-floor-detail panel-frame">
                      <h4>{FLOOR_DEFS[floor.type]?.name} · Column {currentColumn.index + 1} · Floor {floor.index + 1}</h4>
                      <p className="field-help">{FLOOR_DEFS[floor.type]?.description}</p>
                      <div className="cp-kv">
                        <span>Operational status</span><b className={`tone-${floor.status === 'operational' ? 'good' : floor.status === 'constructing' ? 'warn' : 'bad'}`}>{FLOOR_STATUS_LABEL[floor.status]}{floor.reason ? ` — ${floor.reason}` : ''}</b>
                        <span>Level</span><b>{floor.level} / {FLOOR_DEFS[floor.type]?.maxLevel}</b>
                        <span>Efficiency</span><b>{Math.round(floor.efficiency * 100)}%</b>
                        <span>Power</span><b>{(() => { const d = FLOOR_DEFS[floor.type]; if (!d) return '—'; const p = d.power * floor.level; return p < 0 ? `Generates ${-p} power` : p > 0 ? `Consumes ${p} power` : 'Passive'; })()}</b>
                        <span>Resource use</span><b>{floor.type === 'research_lab' ? 'No materials consumed' : 'See production/recipe panel'}</b>
                        <span>Production capacity</span><b>{floorOutput(floor)}</b>
                        <span>Current output</span><b>{floor.status === 'operational' ? `${Math.round(floor.efficiency * 100)}% effective` : 'Offline'}</b>
                        <span>Research bonuses applied</span><b>+{Math.round((bonuses.floorEfficiency - 1) * 100)}% floor efficiency</b>
                      </div>
                      {floor.status === 'constructing' && <p className="field-help">Completing in {secondsText(Math.max(0, (floor.completesAt - now) / 1000))}.</p>}
                      <div className="cp-inline-controls">
                        <label>
                          <span>Enabled</span>
                          <input
                            type="checkbox"
                            checked={floor.enabled}
                            disabled={floor.status === 'constructing'}
                            onChange={(e) => { act(engine.setFloorEnabled(currentColumn.index, floor.index, e.target.checked, Date.now())); }}
                          />
                        </label>
                        <label>
                          <span>Power priority</span>
                          <select value={floor.priority} onChange={(e) => act(engine.setFloorPriority(currentColumn.index, floor.index, Number(e.target.value), Date.now()))}>
                            <option value={1}>1 · Critical</option>
                            <option value={2}>2 · High</option>
                            <option value={3}>3 · Normal</option>
                            <option value={4}>4 · Standard</option>
                            <option value={5}>5 · Low</option>
                            <option value={6}>6 · Minimal</option>
                          </select>
                        </label>
                      </div>
                      {floorQuote && !floorQuote.maxed && (
                        <>
                          <p className="field-help">Upgrade to L{floor.level + 1}: {formatCredits(floorQuote.currency)} · {materialText(floorQuote.materials)}</p>
                          <button
                            type="button"
                            className="btn primary small"
                            onClick={() => {
                              if (act(engine.upgradeFloor(currentColumn.index, floor.index, Date.now()), `Upgraded to level ${floor.level}.`)) return;
                            }}
                          >
                            Upgrade floor
                          </button>
                        </>
                      )}
                      {floorQuote?.maxed && <p className="field-help">Maximum level reached.</p>}
                    </div>
                  )}
                </div>
              )}

              <div className="cp-floor-picker">
                <h4>Floor specialisations</h4>
                <div className="cp-picker-grid">
                  {Object.values(FLOOR_DEFS).map((def) => {
                    const quote = engine.getFloorBuildQuote(def.id);
                    const active = buildType === def.id;
                    return (
                      <button
                        key={def.id}
                        type="button"
                        className={`cp-pick ${active ? 'active' : ''} ${quote?.unlocked ? '' : 'locked'}`}
                        disabled={!quote?.unlocked}
                        onClick={() => setBuildType(def.id)}
                        title={quote?.unlocked ? `Select ${def.name}` : quote?.reason}
                      >
                        <b>{def.name}</b>
                        <em>{def.role} · {quote ? formatCredits(quote.currency) : ''}</em>
                        {!quote?.unlocked && <small><IconLock size={11} /> {quote?.reason}</small>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'extraction' && (
            <div className="career-section">
              <div className="career-section-head">
                <div>
                  <h3>Extraction &amp; logistics</h3>
                  <p className="field-help">
                    Assign teams to resource nodes around the colony. Teams travel out, extract up to their carrying capacity, return, then auto-sell the configured share of each delivery and store the rest. Depleted nodes stay listed as exhausted.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn secondary small"
                  disabled={state.gameOver.active || state.teams.length >= engine.getMaxTeams() || state.currency + 1e-6 < state.nextTeamCost}
                  onClick={() => act(engine.hireTeam(Date.now()), 'New extraction team hired and stationed at base.')}
                >
                  Hire team · {formatCredits(state.nextTeamCost)} ({state.teams.length}/{engine.getMaxTeams()})
                </button>
              </div>

              <div className="cp-team-list">
                {state.teams.map((team) => {
                  const node = team.nodeId ? state.nodes.find((n) => n.id === team.nodeId) : undefined;
                  const target = teamTargets[team.id] ?? state.nodes.find((n) => n.remaining > 0)?.id ?? '';
                  const upgradeCost = Math.round(90 * Math.pow(1.8, team.level - 1));
                  const canDeploy = team.phase === 'idle';
                  return (
                    <div className={`cp-team-card phase-${team.phase}`} key={team.id}>
                      <div className="cp-team-main">
                        <b>Team {team.id} <em>L{team.level}</em></b>
                        <span className="mini-tag">{team.phase === 'idle' ? 'Idle at base' : team.phase === 'outbound' ? 'Outbound' : team.phase === 'extracting' ? 'Extracting' : 'Returning'}</span>
                        <p className="field-help">
                          {team.nodeId && node ? `${CAREER_RESOURCES[node.resource]?.name ?? node.resource} node (${Math.round(node.remaining)} left) · ` : 'No node assigned · '}
                          Carry {Math.round(team.carryAmount)} / {Math.round(team.carryCapacity)} · Speed ×{(engine.getTeamSpeed(team, bonuses) / 6).toFixed(2)} · Yield ×{bonuses.extractionYield.toFixed(2)}
                        </p>
                      </div>
                      <div className="cp-team-controls">
                        {canDeploy ? (
                          <>
                            <select
                              aria-label={`Resource node for team ${team.id}`}
                              value={target}
                              onChange={(e) => setTeamTargets((prev) => ({ ...prev, [team.id]: e.target.value }))}
                            >
                              {state.nodes.map((n) => (
                                <option key={n.id} value={n.id} disabled={n.remaining <= 0}>
                                  {CAREER_RESOURCES[n.resource]?.name ?? n.resource} · {Math.round(n.remaining)} left{n.hazard ? ' · hazard' : ''}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="btn primary small"
                              disabled={!target || state.gameOver.active}
                              onClick={() => act(engine.assignTeam(team.id, target || null, Date.now()), `Team ${team.id} dispatched to the node.`)}
                            >
                              Deploy team
                            </button>
                            <button
                              type="button"
                              className="btn ghost small"
                              disabled={team.level >= 5 || state.currency + 1e-6 < upgradeCost || state.gameOver.active}
                              onClick={() => act(engine.upgradeTeam(team.id, Date.now()), `Team ${team.id} upgraded to level ${team.level + 1}.`)}
                            >
                              Upgrade · {team.level >= 5 ? 'MAX' : formatCredits(upgradeCost)}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="btn secondary small" onClick={() => act(engine.assignTeam(team.id, null, Date.now()), `Team ${team.id} recalled to base.`)}>
                            Recall team
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="career-subhead">
                <h3>Sector resource nodes</h3>
                <span className="cp-meta">{state.nodes.filter((n) => n.remaining > 0).length} / {state.nodes.length} active</span>
              </div>
              <div className="cp-node-grid">
                {state.nodes.map((node) => {
                  const def = CAREER_RESOURCES[node.resource];
                  const idleTeam = state.teams.find((t) => t.phase === 'idle');
                  const busyTeams = state.teams.filter((t) => t.nodeId === node.id && t.phase !== 'idle');
                  return (
                    <div key={node.id} className={`cp-node-card ${node.remaining <= 0 ? 'depleted' : ''}`} style={{ ['--res-color' as string]: def?.color ?? '#a4bd70' }}>
                      <div className="cp-node-head">
                        <span className="cp-node-dot" aria-hidden="true" />
                        <b>{def?.name ?? node.resource}</b>
                        <em>{Math.round(node.remaining)} / {node.initial}</em>
                      </div>
                      <div className="cp-node-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, (node.remaining / Math.max(1, node.initial)) * 100))}%` }} /></div>
                      <p className="field-help">
                        Node {node.id.replace('node-', '#')} at ({node.x}, {node.y}) · Rate {node.rate.toFixed(1)}/s · Difficulty ×{node.difficulty.toFixed(2)}
                        {node.hazard ? ` · Hazard: ${node.hazard}` : ''}
                      </p>
                      <div className="cp-node-foot">
                        {node.remaining <= 0 ? (
                          <span className="mini-tag">Depleted</span>
                        ) : busyTeams.length > 0 ? (
                          <span className="mini-tag ok-tag"><IconCheck size={11} /> Team {busyTeams.map((t) => t.id).join(', ')} assigned</span>
                        ) : idleTeam ? (
                          <button type="button" className="btn ghost small" onClick={() => act(engine.assignTeam(idleTeam.id, node.id, Date.now()), `Team ${idleTeam.id} dispatched to ${def?.name ?? node.resource}.`)}>
                            Send idle team {idleTeam.id}
                          </button>
                        ) : (
                          <span className="mini-tag">No idle team</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'industry' && (
            <div className="career-section">
              {moddedWeapons.length > 0 && (
                <div className="career-banner warn" role="note">
                  <IconWarning size={15} />
                  <span>{MOD_BALANCE_WARNING} ({moddedWeapons.map((w) => w.name).join(', ')})</span>
                </div>
              )}
              <div className="career-card">
                <h3>Manufacturing</h3>
                <p className="field-help">
                  Production needs an operational Factory and available (unreserved) materials. Starting a recipe reserves its materials immediately — reserved stock cannot be sold or double-spent. Factory speed: {Math.round(bonuses.productionSpeed * 100)}% · Material use: {Math.round((1 - bonuses.materialEfficiency) * 100)}%.
                </p>
                {!engine.hasActiveFactory() && <p className="cp-warn">No operational Factory yet. Build one on the Base Grid tab (requires power).</p>}
                <div className="cp-queue">
                  {activeOrders.length === 0 ? (
                    <p className="field-help">Production queue is empty.</p>
                  ) : (
                    activeOrders.map((o) => {
                      const info = catalog.find((w) => w.id === o.weaponId);
                      return (
                        <div className="cp-queue-item" key={o.id}>
                          <div>
                            <b>{info?.name ?? o.weaponId}</b>
                            <em>{secondsText(o.remainingSeconds)} remaining · consumes {o.power} power · reserved {materialText(o.reserved)}</em>
                          </div>
                          <button type="button" className="btn ghost small" onClick={() => act(engine.cancelProduction(o.id, Date.now()), 'Production cancelled — reserved materials released.')}>
                            Cancel
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="career-subhead">
                <h3>Weapon schematics &amp; recipes</h3>
                <span className="cp-meta">{bonuses.unlockedWeapons.length} unlocked</span>
              </div>
              <div className="cp-weapon-list">
                {catalog.map((info) => {
                  const quote = info.recipe ? engine.getProductionQuote(info.id) : null;
                  const stock = state.weaponStock[info.id] ?? 0;
                  const unlocked = info.modded || bonuses.unlockedWeapons.includes(info.id);
                  const blocked = quote?.blockedReason;
                  return (
                    <div className={`cp-weapon-row ${blocked ? 'blocked' : ''} ${info.modded ? 'modded' : ''}`} key={info.id}>
                      <div className="cp-weapon-main">
                        <b>{info.name}</b>
                        <span className="mini-tag">{info.category}</span>
                        {info.modded && <span className="mini-tag warn-tag">Community · {info.careerCompatible ? 'Career-compatible' : 'Unverified'}</span>}
                        {!info.modded && <span className="mini-tag">Stock {stock}</span>}
                        <p>{info.description}</p>
                        {info.modded ? (
                          <p className="cp-warn">Community weapons are available to deploy without manufacturing; they are outside Career balance guarantees.</p>
                        ) : (
                          <p className="field-help">
                            Research: {info.research ?? (info.defaultUnlocked ? 'Starter schematic' : '—')}
                            {quote ? ` · Materials: ${materialText(quote.materials)} · ${quote.recipe.seconds}s · ${quote.recipe.power} power` : ''}
                          </p>
                        )}
                      </div>
                      {!info.modded && (
                        <button
                          type="button"
                          className="btn secondary small"
                          disabled={Boolean(blocked) || !unlocked || !quote}
                          title={blocked ?? 'Start manufacturing'}
                          onClick={() => act(engine.startProduction(info.id, Date.now()), `${info.name} queued for manufacturing.`)}
                        >
                          {blocked ? <><IconLock size={12} /> {blocked}</> : 'Manufacture'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="career-card">
                <h3>Salvage &amp; recycling</h3>
                <p className="field-help">
                  Salvage: {formatNumber(state.inventory.salvage ?? 0)} (available {formatNumber(engine.getAvailable('salvage'))}) · Collected {formatNumber(state.stats.salvageCollected)} · Processed {formatNumber(state.stats.salvageProcessed)}. Yield multiplier ×{bonuses.salvageYield.toFixed(2)}.
                </p>
                {!engine.hasActiveRecycling() ? (
                  <p className="cp-warn">Requires an operational Salvage &amp; Recycling floor (unlocked by Salvage research). Enemy kills currently pay currency only.</p>
                ) : (
                  <div className="career-actions-row">
                    {[10, 25].map((qty) => (
                      <button key={qty} type="button" className="btn secondary small" disabled={engine.getAvailable('salvage') < 1} onClick={() => act(engine.processSalvage(qty, Date.now()), `Processed salvage into industrial materials.`)}>
                        Process {qty}
                      </button>
                    ))}
                    <button type="button" className="btn primary small" disabled={engine.getAvailable('salvage') < 1} onClick={() => act(engine.processSalvage(engine.getAvailable('salvage'), Date.now()), 'Processed all available salvage.')}>
                      Process all
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'economy' && (
            <div className="career-section">
              <div className="career-stat-grid four">
                <div><span>Balance</span><b className={state.currency < 0 ? 'bad' : 'good'}>{formatCredits(state.currency)}</b></div>
                <div><span>Total income</span><b>{formatCredits(state.totalIncome)}</b></div>
                <div><span>Total expenses</span><b>{formatCredits(state.totalExpenses)}</b></div>
                <div><span>Net operating rate</span><b className={operating.net >= 0 ? 'good' : 'bad'}>{operating.net >= 0 ? '+' : ''}{formatCredits(operating.net)}/s</b></div>
              </div>
              {state.flags.financialDeficit && (
                <div className="career-banner bad" role="alert">
                  <IconWarning size={15} />
                  <span>
                    Operating at a loss. {state.currency < -ATTACK_CONFIG.maxDelaySeconds ? '' : ''}
                    Debt limit {formatCredits(-220)}; distress timer {Math.max(0, Math.ceil(45 - state.gameOver.distressSeconds))}s remaining. Sell stock or reduce spending to recover.
                  </span>
                </div>
              )}
              <div className="career-card">
                <h3>Sell / use allocation</h3>
                <p className="field-help">
                  Each delivery auto-sells the configured sell share at the current price and stores the rest. Reserved stock for production is never sold. "Sell" moves only currently available (unreserved) stock.
                </p>
                <div className="cp-resource-table-wrap">
                  <table className="cp-resource-table">
                    <thead>
                      <tr>
                        <th scope="col">Resource</th>
                        <th scope="col">Stock</th>
                        <th scope="col">Reserved</th>
                        <th scope="col">Available</th>
                        <th scope="col">Sell / Use</th>
                        <th scope="col">Price</th>
                        <th scope="col">Sell</th>
                      </tr>
                    </thead>
                    <tbody>
                      {RESOURCE_ORDER.map((id) => {
                        const inv = state.inventory[id] ?? 0;
                        const reserved = state.reserved[id] ?? 0;
                        const available = engine.getAvailable(id);
                        const ratio = state.sellRatios[id] ?? 50;
                        const def = CAREER_RESOURCES[id];
                        return (
                          <tr key={id} className={reserved > 0 ? 'reserved' : ''}>
                            <th scope="row"><i className="cp-res-dot" style={{ background: def.color }} aria-hidden="true" />{def.name}</th>
                            <td>{formatNumber(inv)}</td>
                            <td>{formatNumber(reserved)}</td>
                            <td>{formatNumber(available)}</td>
                            <td>
                              <div className="cp-ratio">
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  step={5}
                                  value={ratio}
                                  aria-label={`${def.name} sell ratio`}
                                  onChange={(e) => { engine.setSellRatio(id, Number(e.target.value)); }}
                                />
                                <span>{ratio}% / {100 - ratio}%</span>
                              </div>
                            </td>
                            <td>{formatCredits(engine.getResourcePrice(id))}</td>
                            <td>
                              <button type="button" className="btn ghost tiny" disabled={available < 1 || state.gameOver.active} onClick={() => act(engine.sellResource(id, Math.min(sellQty, available), Date.now()), `Sold ${formatNumber(Math.min(sellQty, available))} ${def.name}.`)}>
                                Sell {sellQty}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <label className="cp-inline-field">
                  <span>Quick sell quantity</span>
                  <input type="number" min={1} max={10000} step={1} value={sellQty} onChange={(e) => setSellQty(Math.max(1, Math.floor(Number(e.target.value) || 1)))} />
                </label>
              </div>

              <div className="career-card">
                <h3>Import resources</h3>
                <p className="field-help">Imports cost a premium, incur a delivery fee and arrive after a delay. Payment is taken when the order is placed; delivery is applied once on arrival.</p>
                <div className="cp-import-form">
                  <label>
                    <span>Resource</span>
                    <select value={importResource} onChange={(e) => setImportResource(e.target.value)}>
                      {RESOURCE_ORDER.map((id) => (
                        <option key={id} value={id}>{CAREER_RESOURCES[id].name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span>Quantity ({IMPORT_CONFIG.minQuantity}–{IMPORT_CONFIG.maxQuantity})</span>
                    <input type="number" min={IMPORT_CONFIG.minQuantity} max={IMPORT_CONFIG.maxQuantity} step={5} value={importQty} onChange={(e) => setImportQty(Math.max(IMPORT_CONFIG.minQuantity, Math.min(IMPORT_CONFIG.maxQuantity, Math.floor(Number(e.target.value) || IMPORT_CONFIG.minQuantity))))} />
                  </label>
                  <div className="cp-import-quote">
                    <span>Unit {formatCredits(importQuote.unitPrice)}</span>
                    <span>Fee {formatCredits(importQuote.fee)}</span>
                    <b>Total {formatCredits(importQuote.total)}</b>
                    <span>ETA {importQuote.delaySeconds}s</span>
                  </div>
                  <button type="button" className="btn primary small" disabled={state.currency + 1e-6 < importQuote.total || state.gameOver.active} onClick={() => act(engine.purchaseImport(importResource, importQty, Date.now()), `Import ordered — arriving in ${importQuote.delaySeconds}s.`)}>
                    Order import · {formatCredits(importQuote.total)}
                  </button>
                </div>
                <div className="cp-queue">
                  {inTransit.length === 0 ? (
                    <p className="field-help">No imports in transit.</p>
                  ) : (
                    inTransit.map((o) => (
                      <div className="cp-queue-item" key={o.id}>
                        <div>
                          <b>{o.quantity} × {CAREER_RESOURCES[o.resource]?.name ?? o.resource}</b>
                          <em>Paid {formatCredits(o.totalCost)} · arrives in {secondsText(Math.max(0, (o.arrivesAt - now) / 1000))}</em>
                        </div>
                        <span className="mini-tag">In transit</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="career-card">
                <h3>Recent ledger</h3>
                {lastLedger.length === 0 ? (
                  <p className="field-help">No transactions yet.</p>
                ) : (
                  <ul className="cp-ledger">
                    {lastLedger.map((e) => (
                      <li key={e.id}>
                        <span className={`cp-ledger-amt ${e.amount >= 0 ? 'good' : 'bad'}`}>{e.amount >= 0 ? '+' : ''}{formatCredits(e.amount)}</span>
                        <span className="cp-ledger-label">{e.label}</span>
                        <em>{formatCredits(e.balance)}</em>
                      </li>
                    ))}
                  </ul>
                )}
                {incomeEntries.length === 0 && <p className="field-help">Sell extracted resources to generate income.</p>}
              </div>
            </div>
          )}

          {tab === 'challenges' && (
            <div className="career-section">
              <div className="career-section-head">
                <div>
                  <h3>Challenges</h3>
                  <p className="field-help">Loaded from JSON definitions and evaluated against authoritative colony state on gameplay events. Rewards are granted once; completed challenges remain listed.</p>
                </div>
                <span className="cp-meta">{completedCount} / {engine.challengeDefinitions.length} completed</span>
              </div>
              {engine.challengeDiagnostics.length > 0 && (
                <details className="career-card cp-diagnostics">
                  <summary>
                    {engine.challengeDiagnostics.filter((d) => d.severity === 'error').length} error(s), {engine.challengeDiagnostics.filter((d) => d.severity === 'warning').length} warning(s) in challenge definitions
                  </summary>
                  <ul>
                    {engine.challengeDiagnostics.map((d, i) => (
                      <li key={i} className={d.severity}>
                        <b>{d.severity.toUpperCase()} {d.code}</b> {d.challengeId ? `[${d.challengeId}]` : ''} {d.path}: {d.message}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {state.flags.financialRecoveryCount > 0 && (
                <p className="field-help">Recovery history: {state.flags.financialRecoveryCount} financial recover{(state.flags.financialRecoveryCount === 1) ? 'y' : 'ies'}, {state.flags.powerRecoveryCount} power recover{(state.flags.powerRecoveryCount === 1) ? 'y' : 'ies'}, {state.flags.infrastructureRecoveryCount} infrastructure recover{(state.flags.infrastructureRecoveryCount === 1) ? 'y' : 'ies'}.</p>
              )}
              <div className="cp-challenge-list">
                {[...engine.challengeDefinitions]
                  .map((def) => ({ def, ev: evaluateChallenge(def, challengeCtx) }))
                  .sort((a, b) => {
                    const ac = completedChallenges[a.def.id] ? 1 : 0;
                    const bc = completedChallenges[b.def.id] ? 1 : 0;
                    if (ac !== bc) return ac - bc;
                    return a.def.id.localeCompare(b.def.id);
                  })
                  .map(({ def, ev }) => {
                    const completion = completedChallenges[def.id];
                    const prereqLocked = ev.prerequisites.length > 0;
                    return (
                      <article key={def.id} className={`cp-challenge ${completion ? 'done' : ''} ${!completion && !ev.eligible ? 'locked' : ''}`}>
                        <header>
                          <div>
                            <h4>{def.name}</h4>
                            <p>{def.description}</p>
                          </div>
                          <div className="cp-challenge-tags">
                            {completion ? <span className="mini-tag ok-tag"><IconCheck size={11} /> Completed</span> : !ev.eligible ? <span className="mini-tag"><IconLock size={11} /> Prerequisites</span> : <span className="mini-tag">Active</span>}
                            <span className="mini-tag">{def.category}</span>
                            {def.difficulty && <span className={`mini-tag diff-${def.difficulty}`}>{def.difficulty}</span>}
                          </div>
                        </header>
                        {prereqLocked && (
                          <p className="cp-warn">Requires completed challenges: {ev.prerequisites.map((id) => engine.challengeDefinitions.find((d) => d.id === id)?.name ?? id).join(', ')}</p>
                        )}
                        {!completion && !ev.stateOk && <p className="cp-warn">State requirement not currently met: {def.stateRequirements?.join(', ')}</p>}
                        {!completion && ev.failed && <p className="cp-warn">Failure condition active — resolve it to make progress again.</p>}
                        <ProgressRows rows={ev.progress} />
                        <footer>
                          <span className="cp-reward"><b>Reward:</b> {rewardText(def)}</span>
                          {completion && <span className="cp-completed-at">Completed {new Date(completion.completedAt).toLocaleString()}</span>}
                        </footer>
                      </article>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
