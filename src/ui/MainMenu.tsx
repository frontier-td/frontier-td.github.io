import { useMemo, useState } from 'react';
import type { GameRules, SaveGame } from '../sim/types';
import { CUSTOM_LIMITS, PRESETS, buildRules, makeSeed, sanitizeDraft, type RulesDraft } from '../sim/rules';
import { WALL_COST } from '../sim/content';
import { formatCredits, formatNumber } from '../format';
import { IconPlay, IconTrash } from './icons';
import { ServiceRecord } from './ServiceRecord';
import { ModManager } from './ModManager';
import { ModStudio } from './ModStudio';

interface MainMenuProps {
  save: SaveGame | null;
  saveLoading: boolean;
  onDeploy: (rules: GameRules) => void;
  onContinue: (save: SaveGame) => void;
  onDiscardSave: () => void;
}

type DifficultyId = 'recruit' | 'commander' | 'veteran' | 'custom';

interface DifficultyDef {
  id: DifficultyId;
  name: string;
  blurb: string;
  detail: string;
  draft: RulesDraft | null;
}

const DEFAULT_CUSTOM: RulesDraft = {
  startingCredits: 700,
  baseHealth: 2000,
  totalWaves: 15,
  aircraftEnabled: false,
  enemyScaling: 1.0,
};

const DIFFICULTIES: DifficultyDef[] = [
  {
    id: 'recruit',
    name: 'Recruit',
    blurb: 'For players learning the game.',
    detail: 'More starting credits, a tougher base and gentler enemy scaling. Aircraft stay grounded.',
    draft: PRESETS[0].draft,
  },
  {
    id: 'commander',
    name: 'Commander',
    blurb: 'The intended standard experience.',
    detail: 'Balanced credits, standard enemy scaling and a full 15-wave campaign with bosses every fifth wave.',
    draft: PRESETS[1].draft,
  },
  {
    id: 'veteran',
    name: 'Veteran',
    blurb: 'For experienced players.',
    detail: 'Fewer starting credits, a lighter base and tougher enemies over 20 waves.',
    draft: PRESETS[2].draft,
  },
  {
    id: 'custom',
    name: 'Custom',
    blurb: 'Configure your own rules.',
    detail: 'Set starting credits, base health, waves, enemy scaling and whether the aircraft system is available.',
    draft: null,
  },
];

const CREDIT_CHOICES: { label: string; value: number }[] = [
  { label: 'Lean', value: 550 },
  { label: 'Standard', value: 700 },
  { label: 'Stockpile', value: 900 },
];

function scalingWord(v: number): string {
  if (v < 0.9) return 'Easier';
  if (v < 1.08) return 'Standard';
  if (v < 1.25) return 'Harder';
  return 'Very hard';
}

function wavesLabel(w: number): string {
  return w === 0 ? 'Endless' : `${w} waves`;
}

export function MainMenu({ save, saveLoading, onDeploy, onContinue, onDiscardSave }: MainMenuProps) {
  const [difficulty, setDifficulty] = useState<DifficultyId>('commander');
  const [customDraft, setCustomDraft] = useState<RulesDraft>({ ...DEFAULT_CUSTOM });
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [communityView, setCommunityView] = useState<'none' | 'mods' | 'studio'>('none');
  const [studioReturn, setStudioReturn] = useState<'menu' | 'mods'>('menu');

  const active = DIFFICULTIES.find((d) => d.id === difficulty) ?? DIFFICULTIES[1];
  const rawDraft = difficulty === 'custom' ? customDraft : active.draft ?? DEFAULT_CUSTOM;
  const clean = useMemo(() => sanitizeDraft(rawDraft), [rawDraft]);
  const selectedName = difficulty === 'custom' ? 'Custom Rules' : active.name;
  const isCustom = difficulty === 'custom';

  const customise = () => {
    setCustomDraft({ ...sanitizeDraft(rawDraft) });
    setDifficulty('custom');
  };

  const patch = (p: Partial<RulesDraft>) => setCustomDraft((prev) => ({ ...prev, ...p }));

  const start = () => {
    const rules = buildRules(difficulty, selectedName, sanitizeDraft(rawDraft), makeSeed());
    onDeploy(rules);
  };

  const choose = (id: DifficultyId) => {
    setDifficulty(id);
    setConfirmDiscard(false);
  };

  return (
    <div className="menu-root">
      <div className="menu-bg" aria-hidden="true">
        <div className="menu-bg-grid" />
        <div className="menu-bg-glow" />
        <div className="menu-bg-vignette" />
      </div>

      <div className="menu-shell">
        <header className="menu-header">
          <div className="menu-brand-row">
            <div className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 64 64" width="56" height="56">
                <rect x="2" y="2" width="60" height="60" rx="12" fill="#0A1824" stroke="#1C3545" />
                <path d="M18 18h28v28H18z" fill="none" stroke="rgba(66,221,245,0.25)" strokeWidth="1.2" />
                <path d="M18 32h28M32 18v28" stroke="rgba(66,221,245,0.2)" strokeWidth="1" />
                <path d="M32 13l14 8v22l-14 8-14-8V21z" fill="#081722" stroke="#42DDF5" strokeWidth="2.2" />
                <circle cx="32" cy="32" r="5" fill="#42DDF5" />
              </svg>
            </div>
            <div className="brand-copy">
              <p className="overline">New game</p>
              <h1>FRONTIER</h1>
              <p className="brand-lead">
                Command a military installation on a hostile frontier. Shape the grid, build your defences and hold the base against every assault wave.
              </p>
            </div>
          </div>

          {save && (
            <div className="continue-strip" aria-label="Saved game">
              <div className="continue-copy">
                <b>Saved game</b>
                <span>
                  {save.rules.presetName} · Wave {save.sim.wave} · {formatCredits(save.sim.credits)}
                </span>
              </div>
              <div className="continue-actions">
                <button type="button" className="btn primary small" onClick={() => onContinue(save)}>
                  <IconPlay size={14} /> Continue
                </button>
                <button
                  type="button"
                  className={`btn ghost small ${confirmDiscard ? 'danger' : ''}`}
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
                  <IconTrash size={14} /> {confirmDiscard ? 'Confirm discard' : 'Discard'}
                </button>
              </div>
            </div>
          )}
          {saveLoading && !save && <div className="continue-strip loading">Checking for a saved game…</div>}
        </header>

        <nav className="menu-community" aria-label="Community content">
          <div className="menu-community-copy">
            <b>Community content</b>
            <span>Inspect and install community mods and modpacks, or build your own towers, enemies and research trees in the Mod Studio.</span>
          </div>
          <div className="btn-row">
            <button type="button" className="btn secondary small" onClick={() => setCommunityView('mods')}>
              Mod Manager
            </button>
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                setStudioReturn('menu');
                setCommunityView('studio');
              }}
            >
              Mod Studio
            </button>
          </div>
        </nav>

        <main className="menu-layout">
          <section className="difficulty-section" aria-labelledby="difficulty-heading">
            <div className="section-heading">
              <h2 id="difficulty-heading">Choose a difficulty</h2>
              <p>You can change the details in Custom rules if you want more control.</p>
            </div>
            <div className="difficulty-grid" role="radiogroup" aria-label="Difficulty">
              {DIFFICULTIES.map((d) => {
                const selected = difficulty === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`difficulty-card ${selected ? 'selected' : ''}`}
                    onClick={() => choose(d.id)}
                  >
                    <span className="difficulty-radio" aria-hidden="true" />
                    <span className="difficulty-text">
                      <b>{d.name}</b>
                      <em>{d.blurb}</em>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="difficulty-detail">
              <h3>{active.name}</h3>
              <p>{active.detail}</p>
            </div>
            <div className="good-to-know">
              <h3>Good to know</h3>
              <ul>
                <li>Explore an endless, procedurally generated world and choose where to place your base.</li>
                <li>Walls cost {formatCredits(WALL_COST)} and channel enemy movement. Only Saboteurs and, when enabled, aircraft can break them.</li>
                <li>Starting a wave is free — no wave fees or upkeep. Credits come from bounties and wave bonuses.</li>
              </ul>
            </div>
          </section>

          <aside className="menu-side">
            <section className="summary-card" aria-labelledby="summary-heading">
              <div className="section-heading compact">
                <h2 id="summary-heading">Mission summary</h2>
                <span className="summary-difficulty">{selectedName}</span>
              </div>
              <dl className="summary-grid">
                <div>
                  <dt>Starting credits</dt>
                  <dd>{formatCredits(clean.startingCredits)}</dd>
                </div>
                <div>
                  <dt>Base health</dt>
                  <dd>{formatNumber(clean.baseHealth)}</dd>
                </div>
                <div>
                  <dt>Waves</dt>
                  <dd>{wavesLabel(clean.totalWaves)}</dd>
                </div>
                <div>
                  <dt>Aircraft</dt>
                  <dd className={clean.aircraftEnabled ? 'is-on' : ''}>{clean.aircraftEnabled ? 'Enabled' : 'Off'}</dd>
                </div>
              </dl>
              <p className="summary-note">
                {clean.aircraftEnabled
                  ? 'Aircraft add an Airbase, interceptors and enemy bombers that can breach walls.'
                  : 'Aircraft are optional and off by default. Enable them in Custom rules if you want an Airbase and enemy bombers.'}
              </p>
              {!isCustom && (
                <button type="button" className="btn secondary full" onClick={customise}>
                  Customise rules
                </button>
              )}
            </section>

            <div className="start-block">
              <button type="button" className="btn start-btn" onClick={start}>
                <IconPlay size={17} />
                <span>Start game</span>
              </button>
              <p className="start-note">Defend the base across every wave to win. Progress saves locally after each cleared wave.</p>
            </div>

            {isCustom && (
              <section className="custom-card" aria-labelledby="custom-heading">
                <div className="section-heading compact">
                  <h2 id="custom-heading">Custom rules</h2>
                  <button type="button" className="link-btn" onClick={() => setCustomDraft({ ...DEFAULT_CUSTOM })}>
                    Reset defaults
                  </button>
                </div>

                <div className="custom-group">
                  <div className="field-label">
                    <label htmlFor="rule-credits">Starting credits</label>
                    <b>{formatCredits(clean.startingCredits)}</b>
                  </div>
                  <div className="choice-row" role="group" aria-label="Starting credits presets">
                    {CREDIT_CHOICES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        className={`choice-chip ${clean.startingCredits === c.value ? 'selected' : ''}`}
                        aria-pressed={clean.startingCredits === c.value}
                        onClick={() => patch({ startingCredits: c.value })}
                      >
                        {c.label} · {formatCredits(c.value)}
                      </button>
                    ))}
                  </div>
                  <input
                    id="rule-credits"
                    type="range"
                    min={CUSTOM_LIMITS.startingCredits.min}
                    max={CUSTOM_LIMITS.startingCredits.max}
                    step={CUSTOM_LIMITS.startingCredits.step}
                    value={clean.startingCredits}
                    onChange={(e) => patch({ startingCredits: Number(e.target.value) })}
                  />
                  <p className="field-help">Credits pay for construction, upgrades, repairs and aircraft only. Starting waves is free — there are no wave fees or upkeep.</p>
                </div>

                <div className="custom-grid">
                  <div className="custom-group">
                    <div className="field-label">
                      <label htmlFor="rule-basehp">Base health</label>
                      <b>{formatNumber(clean.baseHealth)} HP</b>
                    </div>
                    <input
                      id="rule-basehp"
                      type="range"
                      min={CUSTOM_LIMITS.baseHealth.min}
                      max={CUSTOM_LIMITS.baseHealth.max}
                      step={CUSTOM_LIMITS.baseHealth.step}
                      value={clean.baseHealth}
                      onChange={(e) => patch({ baseHealth: Number(e.target.value) })}
                    />
                    <div className="field-scale">
                      <span>{formatNumber(CUSTOM_LIMITS.baseHealth.min)}</span>
                      <span>{formatNumber(CUSTOM_LIMITS.baseHealth.max)}</span>
                    </div>
                  </div>

                  <div className="custom-group">
                    <div className="field-label">
                      <label htmlFor="rule-scaling">Enemy difficulty</label>
                      <b>{scalingWord(clean.enemyScaling)} <em>{clean.enemyScaling.toFixed(2)}×</em></b>
                    </div>
                    <input
                      id="rule-scaling"
                      type="range"
                      min={CUSTOM_LIMITS.enemyScaling.min}
                      max={CUSTOM_LIMITS.enemyScaling.max}
                      step={CUSTOM_LIMITS.enemyScaling.step}
                      value={clean.enemyScaling}
                      onChange={(e) => patch({ enemyScaling: Number(e.target.value) })}
                    />
                    <div className="field-scale">
                      <span>Easier</span>
                      <span>Standard</span>
                      <span>Very hard</span>
                    </div>
                  </div>
                </div>

                <div className="custom-group waves-group">
                  <div className="field-label">
                    <label htmlFor="rule-waves">Number of waves</label>
                    <b>{rawDraft.totalWaves === 0 ? 'Endless' : clean.totalWaves}</b>
                  </div>
                  <div className="waves-row">
                    <input
                      id="rule-waves"
                      type="number"
                      min={CUSTOM_LIMITS.totalWaves.min}
                      max={CUSTOM_LIMITS.totalWaves.max}
                      step={1}
                      value={rawDraft.totalWaves === 0 ? 15 : rawDraft.totalWaves}
                      disabled={rawDraft.totalWaves === 0}
                      onChange={(e) => patch({ totalWaves: Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))) })}
                    />
                    <label className="check-inline">
                      <input type="checkbox" checked={rawDraft.totalWaves === 0} onChange={(e) => patch({ totalWaves: e.target.checked ? 0 : 15 })} />
                      <span>Endless</span>
                    </label>
                  </div>
                  <p className="field-help">A boss arrives every fifth wave. Endless mode continues without a final wave.</p>
                </div>

                <label className={`toggle-row ${rawDraft.aircraftEnabled ? 'on' : ''}`}>
                  <input type="checkbox" checked={rawDraft.aircraftEnabled} onChange={(e) => patch({ aircraftEnabled: e.target.checked })} />
                  <span className="toggle-switch" aria-hidden="true">
                    <span />
                  </span>
                  <span className="toggle-text">
                    <b>Aircraft system</b>
                    <em>
                      {rawDraft.aircraftEnabled
                        ? 'On — build an Airbase and interceptors, and face enemy bombers that can breach walls.'
                        : 'Off — ground campaign only. Turn on to add an Airbase, interceptors and enemy bombers.'}
                    </em>
                  </span>
                </label>
                <p className="field-help fixed-note">Walls always cost {formatCredits(WALL_COST)}. Starting waves is always free — credits are only spent on construction, upgrades and repairs.</p>
              </section>
            )}

            <ServiceRecord />
          </aside>
        </main>

        <footer className="menu-footer">
          <p>No monetisation, microtransactions or paid upgrades. All progression happens through play.</p>
        </footer>
      </div>

      {communityView === 'mods' && (
        <ModManager
          onClose={() => setCommunityView('none')}
          onOpenStudio={() => {
            setStudioReturn('mods');
            setCommunityView('studio');
          }}
        />
      )}
      {communityView === 'studio' && <ModStudio onClose={() => setCommunityView(studioReturn === 'mods' ? 'mods' : 'none')} />}
    </div>
  );
}
