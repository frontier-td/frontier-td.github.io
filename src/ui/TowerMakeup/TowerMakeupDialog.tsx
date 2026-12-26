import { createPortal } from 'react-dom';
import type { CombatAnalysis } from '../../session';
import { formatNumber } from '../../engine/format';
import { useDialog } from '../common/useDialog';
import { IconChart, IconClose, IconWarning } from '../common/icons';

export interface TowerMakeupDialogProps {
  analysis: CombatAnalysis;
  onClose: () => void;
}

/** Modal popover: tower makeup percentages plus the enemy mutation glows seen most often. */
export function TowerMakeupDialog({ analysis, onClose }: TowerMakeupDialogProps) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const { towerMakeup, enemyGlows, totalTowers, totalDamage, totalKills, mutationInstances, adaptiveSeen, adaptiveActive } = analysis;
  const maxDamage = Math.max(1, ...towerMakeup.map((t) => t.damage));
  const maxGlow = Math.max(1, ...enemyGlows.map((g) => g.count));

  return createPortal(
    <div className="tm-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="tm-panel" role="dialog" aria-modal="true" aria-labelledby="tm-title" ref={dialogRef} tabIndex={-1}>
        <header className="tm-head">
          <div>
            <p className="overline">Combat analysis</p>
            <h2 id="tm-title">Tower makeup &amp; anti-glows</h2>
            <p>See which towers make up your damage and kills, and which enemy mutation glows are showing up most.</p>
          </div>
          <button type="button" className="tm-close" onClick={onClose} aria-label="Close tower makeup" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="tm-body">
          <div className="tm-summary">
            <div><span>Towers built</span><b>{formatNumber(totalTowers)}</b></div>
            <div><span>Tower damage</span><b>{formatNumber(totalDamage)}</b></div>
            <div><span>Tower kills</span><b>{formatNumber(totalKills)}</b></div>
            <div><span>Mutation glows seen</span><b>{formatNumber(mutationInstances)}</b></div>
          </div>

          <section className="tm-section" aria-label="Tower makeup">
            <div className="tm-section-head">
              <h3><IconChart size={15} aria-hidden="true" /> Tower makeup</h3>
              <span>Share of built count, damage and kills by tower</span>
            </div>
            {towerMakeup.length === 0 ? (
              <p className="tm-empty">No towers built yet. Build turrets or static defences to populate the makeup breakdown.</p>
            ) : (
              <div className="tm-list">
                {towerMakeup.map((t) => (
                  <article className="tm-tower-row" key={t.id}>
                    <span className="tm-dot" style={{ background: t.color, boxShadow: `0 0 8px ${t.color}88` }} aria-hidden="true" />
                    <div className="tm-tower-main">
                      <div className="tm-tower-top">
                        <b>{t.name}</b>
                        <em>{t.count} built · {formatNumber(t.kills)} kills · {formatNumber(t.damage)} dmg</em>
                      </div>
                      <div className="tm-bars">
                        <div className="tm-bar-row">
                          <span>Damage</span>
                          <span className="tm-bar"><i style={{ width: `${Math.max(1, (t.damage / maxDamage) * 100)}%`, background: t.color }} /></span>
                          <b>{t.damagePct}%</b>
                        </div>
                        <div className="tm-bar-row thin">
                          <span>Kills</span>
                          <span className="tm-bar"><i style={{ width: `${Math.max(1, t.killPct)}%`, background: t.counterpartColor }} /></span>
                          <b>{t.killPct}%</b>
                        </div>
                      </div>
                    </div>
                    <div className="tm-share">
                      <span title="Share of all built towers">{t.countPct}% <em>built</em></span>
                      <span title="Enemy glow that ignores this tower"><i style={{ background: t.counterpartColor }} /> {t.counterpart}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="tm-section" aria-label="Enemy anti-glows">
            <div className="tm-section-head">
              <h3><IconWarning size={15} aria-hidden="true" /> Anti-glows enemies brought</h3>
              <span>Mutation immunities encountered in this match — build counter tower families</span>
            </div>
            {enemyGlows.length === 0 ? (
              <p className="tm-empty">
                No mutation glows have appeared yet. Mutations start rarely from wave 2, and every 10 waves adds a guaranteed baseline glow (up to 5 chained glows).
              </p>
            ) : (
              <div className="tm-glow-list">
                {enemyGlows.map((g) => (
                  <article className="tm-glow-row" key={g.id} style={{ borderColor: `${g.color}55` }}>
                    <span className="tm-glow-dot" style={{ background: g.color, boxShadow: `0 0 10px ${g.color}` }} aria-hidden="true" />
                    <div className="tm-glow-main">
                      <div className="tm-glow-top">
                        <b>{g.immunityLabel}</b>
                        <em>{g.count} seen · {g.sharePct}% share{g.activeCount > 0 ? ` · ${g.activeCount} active now` : ''}</em>
                      </div>
                      <span className="tm-glow-bar"><i style={{ width: `${Math.max(3, (g.count / maxGlow) * 100)}%`, background: g.color }} /></span>
                      <p><b>Blocks:</b> {g.blocks.join(', ') || '—'}</p>
                      <p className="tm-glow-desc">{g.description}</p>
                    </div>
                    <b className="tm-glow-share">{g.sharePct}%</b>
                  </article>
                ))}
              </div>
            )}
            <p className="tm-adaptive-note">
              <b>Adaptive enemies encountered:</b> {formatNumber(adaptiveSeen)}
              {adaptiveActive > 0 ? ` · ${adaptiveActive} active now` : ''}. Vehicles caught in Black Hole fields jet out with escape rockets (never firing at towers); high-speed crashes into barriers injure and daze them; grounded units resist Electrical Gates. Watch for the Adaptive and Grounded tags in the enemy panel.
            </p>
          </section>
        </div>
      </section>
    </div>,
    document.body,
  );
}
