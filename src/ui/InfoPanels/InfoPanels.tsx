import { useEffect, useState } from 'react';
import type { GameRules } from '../../sim/types';
import type { CombatSnapshot, TurretSummary } from '../../session';
import { ENEMIES } from '../../sim/content';
import { RESOURCE_INFO, RESOURCE_ORDER } from '../../sim/world';
import { formatNumber } from '../../engine/format';
import { BIOME_GUIDE, GUIDE_BY_ID, GUIDE_CATEGORIES, GUIDE_TOPICS, type GuideCategory } from '../common/guide';
import { InfoButton } from '../InfoButton/InfoButton';
import { IconChart, IconClose, IconInfo, IconWarning } from '../common/icons';

function accuracyText(acc: number | null): string {
  return acc === null ? '—' : `${Math.round(acc * 100)}%`;
}

// ---------------------------------------------------------------------------
// Combat overview & detailed statistics
// ---------------------------------------------------------------------------

interface CombatPanelProps {
  combat: CombatSnapshot;
  rules: GameRules;
  wave: number;
  onClose: () => void;
  onSelectTower: (id: number) => void;
  onOpenMakeup?: () => void;
}

export function CombatPanel({ combat, rules, wave, onClose, onSelectTower, onOpenMakeup }: CombatPanelProps) {
  const period = combat.waveActive ? 'This wave' : 'Last wave';
  const sourceRows = Object.entries(combat.bySource)
    .filter(([, v]) => v > 0.5)
    .sort((a, b) => b[1] - a[1]);
  const maxSource = sourceRows.length > 0 ? sourceRows[0][1] : 1;
  const enemyRows = Object.entries(combat.byEnemyType)
    .filter(([, v]) => v > 0.5)
    .sort((a, b) => b[1] - a[1]);
  const sortedTowers = [...combat.towers].sort((a, b) => {
    const da = combat.waveActive ? a.waveDamage : a.lastWaveDamage;
    const db = combat.waveActive ? b.waveDamage : b.lastWaveDamage;
    return db - da;
  });
  const mostDamage = combat.mostEffective ? (combat.waveActive ? combat.mostEffective.waveDamage : combat.mostEffective.lastWaveDamage) : 0;

  const towerRow = (t: TurretSummary, showWarning: boolean) => {
    const dmg = combat.waveActive ? t.waveDamage : t.lastWaveDamage;
    return (
      <button key={t.id} type="button" className={`combat-tower-row ${t.warning && showWarning ? 'warned' : ''}`} onClick={() => onSelectTower(t.id)} title="Select this turret">
        <span className="combat-tower-main">
          <b>{t.weaponName}</b>
          <em>{t.frameName}</em>
        </span>
        <span className="combat-tower-stats">
          <span><b>{formatNumber(dmg)}</b> dmg</span>
          <span><b>{t.kills}</b> kills</span>
          <span><b>{accuracyText(t.accuracy)}</b> acc</span>
        </span>
        {t.warning && showWarning ? <i className="warning-dot" aria-label={t.warning.title} /> : null}
      </button>
    );
  };

  return (
    <section className="popover-panel panel-frame panel-combat" role="dialog" aria-modal="false" aria-labelledby="panel-combat-title">
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="pop-head">
        <div>
          <h2 id="panel-combat-title">Combat</h2>
          <p>{combat.waveActive ? `Live performance · Wave ${wave}` : combat.hasWaveData ? `Last wave performance · Wave ${Math.max(1, wave - 1)}` : 'No wave data yet'}</p>
        </div>
        <div className="pop-head-actions">
          {onOpenMakeup && (
            <button type="button" className="btn secondary small combat-makeup-btn" onClick={onOpenMakeup} title="Open tower makeup percentages and enemy anti-glows">
              Tower makeup &amp; anti-glows
            </button>
          )}
          <InfoButton topic="tower-performance" label="About tower performance" />
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close combat panel">
            <IconClose size={18} />
          </button>
        </div>
      </header>
      <div className="pop-body">
        <div className="combat-summary-grid">
          <div>
            <span>{period} damage</span>
            <b>{formatNumber(combat.damage)}</b>
          </div>
          <div>
            <span>{period} kills</span>
            <b>{combat.kills}</b>
          </div>
          <div>
            <span>Enemies remaining</span>
            <b>{combat.enemiesRemaining}</b>
          </div>
          <div>
            <span>Towers needing attention</span>
            <b className={combat.struggling.length > 0 ? 'warn-text' : ''}>{combat.struggling.length}</b>
          </div>
        </div>

        {combat.hasWaveData && combat.mostEffective ? (
          <div className="most-effective">
            <span className="section-label">Most effective tower</span>
            <button type="button" className="most-effective-row" onClick={() => onSelectTower(combat.mostEffective!.id)}>
              <span>
                <b>{combat.mostEffective.weaponName}</b> <em>{combat.mostEffective.frameName}</em>
              </span>
              <span className="most-effective-value">{formatNumber(mostDamage)} dmg</span>
            </button>
          </div>
        ) : (
          <p className="field-help">Start a wave to see live damage, kills and tower performance. There are no wave fees — launch whenever your defence is ready.</p>
        )}

        {combat.struggling.length > 0 && (
          <section className="combat-section" aria-label="Towers needing attention">
            <div className="section-line">
              <h3><IconWarning size={14} /> Needs attention</h3>
              <span className="helper">Click a tower to inspect or upgrade it</span>
            </div>
            <div className="struggling-list">
              {combat.struggling.map((t) => (
                <button key={t.id} type="button" className="struggling-row" onClick={() => onSelectTower(t.id)}>
                  <span className="struggling-head">
                    <b>{t.weaponName}</b>
                    <em>{t.warning?.title}</em>
                  </span>
                  <span className="struggling-detail">{t.warning?.detail}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {combat.towers.length > 0 && (
          <section className="combat-section" aria-label="Tower performance">
            <div className="section-line">
              <h3><IconChart size={14} /> Towers</h3>
              <span className="helper">{combat.waveActive ? 'This wave' : 'Last wave'} damage, kills and accuracy</span>
            </div>
            <div className="combat-tower-list">{sortedTowers.map((t) => towerRow(t, true))}</div>
          </section>
        )}

        <details className="more-details">
          <summary>Detailed statistics</summary>
          <div className="detail-block">
            <h4>Damage by source</h4>
            {sourceRows.length === 0 ? (
              <p className="field-help">No damage recorded for this period.</p>
            ) : (
              <div className="source-list">
                {sourceRows.map(([name, value]) => (
                  <div className="source-row" key={name}>
                    <span className="source-name">{name}</span>
                    <span className="source-bar"><i style={{ width: `${Math.max(4, (value / maxSource) * 100)}%` }} /></span>
                    <b>{formatNumber(value)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="detail-block">
            <h4>Damage by enemy type</h4>
            {enemyRows.length === 0 ? (
              <p className="field-help">No enemy damage recorded for this period.</p>
            ) : (
              <div className="source-list">
                {enemyRows.map(([type, value]) => (
                  <div className="source-row" key={type}>
                    <span className="source-name">{ENEMIES[type as keyof typeof ENEMIES]?.name ?? type}</span>
                    <span className="source-bar"><i style={{ width: `${Math.max(4, (value / maxSource) * 100)}%` }} /></span>
                    <b>{formatNumber(value)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="detail-block">
            <h4>Installation totals</h4>
            <dl className="detail-dl">
              <div><dt>Total damage dealt</dt><dd>{formatNumber(combat.towers.reduce((s, t) => s + t.damageDealt, 0))}</dd></div>
              <div><dt>Total kills by turrets</dt><dd>{formatNumber(combat.towers.reduce((s, t) => s + t.kills, 0))}</dd></div>
              <div><dt>Turrets built</dt><dd>{combat.towers.length}</dd></div>
              <div><dt>Difficulty</dt><dd>{rules.presetName}</dd></div>
            </dl>
          </div>
        </details>
        <p className="field-help">Damage numbers appear over enemies that are hit; you can switch them off in Settings.</p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Field guide / tips library
// ---------------------------------------------------------------------------

interface GuidePanelProps {
  topic: string | null;
  onClose: () => void;
}

export function GuidePanel({ topic, onClose }: GuidePanelProps) {
  const initial = topic && GUIDE_BY_ID[topic] ? GUIDE_BY_ID[topic] : GUIDE_BY_ID['getting-started'];
  const [category, setCategory] = useState<GuideCategory>(initial.category);
  const [expanded, setExpanded] = useState<string>(initial.id);

  useEffect(() => {
    if (topic && GUIDE_BY_ID[topic]) {
      setCategory(GUIDE_BY_ID[topic].category);
      setExpanded(topic);
    }
  }, [topic]);

  const topics = GUIDE_TOPICS.filter((t) => t.category === category);

  const selectCategory = (cat: GuideCategory) => {
    setCategory(cat);
    const first = GUIDE_TOPICS.find((t) => t.category === cat);
    setExpanded(first ? first.id : '');
  };

  return (
    <section className="popover-panel panel-frame panel-guide" role="dialog" aria-modal="false" aria-labelledby="panel-guide-title">
      <div className="sheet-grabber" aria-hidden="true" />
      <header className="pop-head">
        <div>
          <h2 id="panel-guide-title">Field guide</h2>
          <p>Helpful notes, available whenever you want them.</p>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close field guide">
          <IconClose size={18} />
        </button>
      </header>
      <div className="guide-tabs" role="tablist" aria-label="Guide categories">
        {GUIDE_CATEGORIES.map((cat) => (
          <button key={cat} type="button" role="tab" aria-selected={cat === category} className={`guide-tab ${cat === category ? 'active' : ''}`} onClick={() => selectCategory(cat)}>
            {cat}
          </button>
        ))}
      </div>
      <div className="pop-body guide-body">
        {topics.map((t) => {
          const open = expanded === t.id;
          return (
            <article key={t.id} className={`guide-topic ${open ? 'open' : ''}`}>
              <button type="button" className="guide-topic-head" aria-expanded={open} onClick={() => setExpanded(open ? '' : t.id)}>
                <span className="guide-topic-title">
                  <b>{t.title}</b>
                  <em>{t.summary}</em>
                </span>
                <span className="guide-toggle" aria-hidden="true">{open ? '−' : '+'}</span>
              </button>
              {open && (
                <div className="guide-topic-body">
                  <p><b>What it is:</b> {t.what}</p>
                  <p><b>Why it matters:</b> {t.why}</p>
                  <ul>
                    {t.how.map((h, i) => (
                      <li key={i}>{h}</li>
                    ))}
                  </ul>
                  {t.tips && t.tips.length > 0 && (
                    <div className="guide-tips">
                      <span><IconInfo size={13} /> Tips</span>
                      <ul>
                        {t.tips.map((tip, i) => (
                          <li key={i}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {category === 'Terrain' && (
          <section className="guide-extra" aria-label="Biome reference">
            <h3>Biome reference</h3>
            <div className="biome-reference">
              {BIOME_GUIDE.map((b) => (
                <div key={b.id} className={`biome-ref-item biome-${b.id}`}>
                  <b>{b.name}</b>
                  <span>{b.terrain}</span>
                  <em>{b.ground} {b.rough}{b.hazard ? ` ${b.hazard}` : ''}</em>
                </div>
              ))}
            </div>
          </section>
        )}

        {category === 'Resources' && (
          <section className="guide-extra" aria-label="Resource colour legend">
            <h3>Resource colour legend</h3>
            <div className="resource-legend">
              {RESOURCE_ORDER.map((r) => (
                <div key={r} className="legend-row">
                  <i style={{ background: RESOURCE_INFO[r].css, boxShadow: `0 0 8px ${RESOURCE_INFO[r].css}` }} aria-hidden="true" />
                  <b>{RESOURCE_INFO[r].name}</b>
                </div>
              ))}
            </div>
            <p className="field-help">The same resource always uses the same colour on the battlefield and in selection panels.</p>
          </section>
        )}
      </div>
    </section>
  );
}
