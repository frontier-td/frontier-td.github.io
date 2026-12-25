import { useMemo, useState } from 'react';
import type { GameRules } from '../sim/types';
import { CUSTOM_LIMITS, PRESETS, buildRules, makeSeed, sanitizeDraft, type RulesDraft } from '../sim/rules';
import { WALL_COST } from '../sim/content';
import { formatCredits, formatNumber } from '../format';
import { IconCheck, IconClose, IconPlay } from './icons';
import { useDialog } from './useDialog';

interface CareerBriefingProps {
  hasSavedCareer: boolean;
  onDeploy: (rules: GameRules) => void;
  onClose: () => void;
}

type DifficultyId = string;

const DEFAULT_CUSTOM: RulesDraft = {
  startingCredits: 700,
  baseHealth: 2000,
  totalWaves: 15,
  aircraftEnabled: false,
  enemyScaling: 1.0,
};

const CREDIT_CHOICES: { label: string; value: number }[] = [
  { label: 'Lean', value: 550 },
  { label: 'Standard', value: 700 },
  { label: 'Stockpile', value: 900 },
];

interface DifficultyDef {
  id: DifficultyId;
  name: string;
  blurb: string;
  detail: string;
  draft: RulesDraft | null;
}

const DIFFICULTIES: DifficultyDef[] = [
  ...PRESETS.map((p) => ({
    id: p.id,
    name: p.name,
    blurb: p.tagline,
    detail: p.description,
    draft: p.draft,
  })),
  {
    id: 'custom',
    name: 'Custom',
    blurb: 'Set your own rules.',
    detail: 'Choose starting credits, base health, waves, enemy scaling and whether the optional aircraft system is available.',
    draft: null,
  },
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

export function CareerBriefing({ hasSavedCareer, onDeploy, onClose }: CareerBriefingProps) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const [difficulty, setDifficulty] = useState<DifficultyId>('commander');
  const [customDraft, setCustomDraft] = useState<RulesDraft>({ ...DEFAULT_CUSTOM });

  const active = DIFFICULTIES.find((d) => d.id === difficulty) ?? DIFFICULTIES[1];
  const rawDraft = difficulty === 'custom' ? customDraft : active.draft ?? DEFAULT_CUSTOM;
  const clean = useMemo(() => sanitizeDraft(rawDraft), [rawDraft]);
  const selectedName = difficulty === 'custom' ? 'Custom Career' : active.name;
  const isCustom = difficulty === 'custom';

  const patch = (p: Partial<RulesDraft>): void => setCustomDraft((prev) => ({ ...prev, ...p }));

  const start = (): void => {
    // Career colonies use an endless, randomised-attack ruleset with the full aircraft roster available.
    const careerDraft: RulesDraft = { ...clean, totalWaves: 0, aircraftEnabled: true, startingCredits: 520 };
    const rules = buildRules(`career-${difficulty}`, `${selectedName} Colony`, careerDraft, makeSeed(), 'career');
    onDeploy(rules);
  };

  return (
    <div className="brief-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="brief-modal" role="dialog" aria-modal="true" aria-labelledby="brief-title" ref={dialogRef} tabIndex={-1}>
        <header className="brief-head">
          <div>
            <p className="overline">New colony</p>
            <h2 id="brief-title">Plan your deployment</h2>
            <p>Choose a threat level for your colony's sector. Career is an endless colony-building mode: pick a base site, place your first turret, extract resources and survive randomised raids.</p>
          </div>
          <button type="button" className="brief-close" onClick={onClose} aria-label="Close deployment briefing" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="brief-body">
          <section className="brief-config" aria-labelledby="brief-difficulty-title">
            <div className="brief-section-head">
              <h3 id="brief-difficulty-title">Campaign difficulty</h3>
              <span>{selectedName}</span>
            </div>
            <div className="brief-difficulty" role="radiogroup" aria-label="Campaign difficulty">
              {DIFFICULTIES.map((d) => {
                const selected = difficulty === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`brief-diff ${selected ? 'selected' : ''}`}
                    onClick={() => setDifficulty(d.id)}
                  >
                    <span className="brief-diff-mark" aria-hidden="true">
                      {selected && <IconCheck size={13} />}
                    </span>
                    <span className="brief-diff-text">
                      <b>{d.name}</b>
                      <em>{d.blurb}</em>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="brief-detail">
              <h4>{active.name}</h4>
              <p>{active.detail}</p>
            </div>

            {isCustom && (
              <div className="brief-custom" aria-label="Custom career rules">
                <div className="brief-custom-head">
                  <h4>Custom rules</h4>
                  <button type="button" className="lobby-text-btn" onClick={() => setCustomDraft({ ...DEFAULT_CUSTOM })}>
                    Reset values
                  </button>
                </div>

                <div className="brief-field">
                  <div className="brief-field-label">
                    <label htmlFor="career-credits">Starting credits</label>
                    <b>{formatCredits(clean.startingCredits)}</b>
                  </div>
                  <div className="brief-chips" role="group" aria-label="Starting credit presets">
                    {CREDIT_CHOICES.map((c) => (
                      <button
                        key={c.value}
                        type="button"
                        className={`brief-chip ${clean.startingCredits === c.value ? 'selected' : ''}`}
                        aria-pressed={clean.startingCredits === c.value}
                        onClick={() => patch({ startingCredits: c.value })}
                      >
                        {c.label} · {formatCredits(c.value)}
                      </button>
                    ))}
                  </div>
                  <input
                    id="career-credits"
                    type="range"
                    min={CUSTOM_LIMITS.startingCredits.min}
                    max={CUSTOM_LIMITS.startingCredits.max}
                    step={CUSTOM_LIMITS.startingCredits.step}
                    value={clean.startingCredits}
                    onChange={(e) => patch({ startingCredits: Number(e.target.value) })}
                  />
                  <p className="brief-help">Credits pay for construction, upgrades, repairs and aircraft only. Starting waves is free.</p>
                </div>

                <div className="brief-field-grid">
                  <div className="brief-field">
                    <div className="brief-field-label">
                      <label htmlFor="career-basehp">Base health</label>
                      <b>{formatNumber(clean.baseHealth)} HP</b>
                    </div>
                    <input
                      id="career-basehp"
                      type="range"
                      min={CUSTOM_LIMITS.baseHealth.min}
                      max={CUSTOM_LIMITS.baseHealth.max}
                      step={CUSTOM_LIMITS.baseHealth.step}
                      value={clean.baseHealth}
                      onChange={(e) => patch({ baseHealth: Number(e.target.value) })}
                    />
                    <div className="brief-scale">
                      <span>{formatNumber(CUSTOM_LIMITS.baseHealth.min)}</span>
                      <span>{formatNumber(CUSTOM_LIMITS.baseHealth.max)}</span>
                    </div>
                  </div>
                  <div className="brief-field">
                    <div className="brief-field-label">
                      <label htmlFor="career-scaling">Enemy difficulty</label>
                      <b>
                        {scalingWord(clean.enemyScaling)} <em>{clean.enemyScaling.toFixed(2)}×</em>
                      </b>
                    </div>
                    <input
                      id="career-scaling"
                      type="range"
                      min={CUSTOM_LIMITS.enemyScaling.min}
                      max={CUSTOM_LIMITS.enemyScaling.max}
                      step={CUSTOM_LIMITS.enemyScaling.step}
                      value={clean.enemyScaling}
                      onChange={(e) => patch({ enemyScaling: Number(e.target.value) })}
                    />
                    <div className="brief-scale">
                      <span>Easier</span>
                      <span>Standard</span>
                      <span>Very hard</span>
                    </div>
                  </div>
                </div>

                <div className="brief-field">
                  <div className="brief-field-label">
                    <label htmlFor="career-waves">Number of waves</label>
                    <b>{rawDraft.totalWaves === 0 ? 'Endless' : clean.totalWaves}</b>
                  </div>
                  <div className="brief-waves">
                    <input
                      id="career-waves"
                      type="number"
                      min={CUSTOM_LIMITS.totalWaves.min}
                      max={CUSTOM_LIMITS.totalWaves.max}
                      step={1}
                      value={rawDraft.totalWaves === 0 ? 15 : rawDraft.totalWaves}
                      disabled={rawDraft.totalWaves === 0}
                      onChange={(e) => patch({ totalWaves: Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))) })}
                    />
                    <label className="brief-check">
                      <input type="checkbox" checked={rawDraft.totalWaves === 0} onChange={(e) => patch({ totalWaves: e.target.checked ? 0 : 15 })} />
                      <span>Endless</span>
                    </label>
                  </div>
                  <p className="brief-help">A boss arrives every fifth wave. Endless continues without a final wave.</p>
                </div>

                <label className={`brief-toggle ${rawDraft.aircraftEnabled ? 'on' : ''}`}>
                  <input type="checkbox" checked={rawDraft.aircraftEnabled} onChange={(e) => patch({ aircraftEnabled: e.target.checked })} />
                  <span className="brief-toggle-track" aria-hidden="true">
                    <span />
                  </span>
                  <span>
                    <b>Aircraft system</b>
                    <em>
                      {rawDraft.aircraftEnabled
                        ? 'On — build an Airbase and interceptors, and face enemy bombers that can breach walls.'
                        : 'Off — ground campaign only. Turn on to add an Airbase, interceptors and enemy bombers.'}
                    </em>
                  </span>
                </label>
              </div>
            )}
          </section>

          <aside className="brief-summary" aria-labelledby="brief-summary-title">
            <p className="overline">Mission summary</p>
            <h3 id="brief-summary-title">{selectedName}</h3>
            <dl className="brief-summary-grid">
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
            <p className="brief-summary-note">{active.detail}</p>

            {hasSavedCareer && (
              <p className="brief-warning" role="note">
                A saved career already exists. Starting a new one replaces that save after you clear your first wave.
              </p>
            )}

            <div className="brief-actions">
              <button type="button" className="brief-deploy" onClick={start}>
                <IconPlay size={17} />
                <span>Deploy</span>
              </button>
              <button type="button" className="btn ghost" onClick={onClose}>
                Back to lobby
              </button>
            </div>

            <ul className="brief-notes">
              <li>Explore the frontier and choose where to found your command base.</li>
              <li>Walls cost {formatCredits(WALL_COST)} and channel enemy movement.</li>
              <li>Waves are free to start. Progress autosaves after every cleared wave.</li>
            </ul>
          </aside>
        </div>
      </div>
    </div>
  );
}
