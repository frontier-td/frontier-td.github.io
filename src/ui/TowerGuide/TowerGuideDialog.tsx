import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { TOWER_GUIDE_DATA, type TowerGuideEntry } from '../../towerGuide';
import { formatCredits } from '../../engine/format';
import { useDialog } from '../common/useDialog';
import { IconClose, IconCrosshair, IconSearch, IconShield, IconTurret } from '../common/icons';

type GuideTab = 'turrets' | 'defences' | 'traps' | 'mechanics';

const TABS: Array<{ id: GuideTab; label: string }> = [
  { id: 'turrets', label: 'Turrets' },
  { id: 'defences', label: 'Static defences' },
  { id: 'traps', label: 'Traps' },
  { id: 'mechanics', label: 'Mechanics & glows' },
];

export interface TowerGuideDialogProps {
  onClose: () => void;
}

/**
 * In-menu Tower Guide: live stats, usage notes, quick tutorials and the matching
 * mutation counterpart glow for every turret, static defence and trap.
 */
export function TowerGuideDialog({ onClose }: TowerGuideDialogProps) {
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const [tab, setTab] = useState<GuideTab>('turrets');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => TOWER_GUIDE_DATA.sections[0]?.entries[0]?.id ?? '');

  const section = TOWER_GUIDE_DATA.sections.find((s) => s.id === tab) ?? TOWER_GUIDE_DATA.sections[0];
  const entries = useMemo(() => {
    const list = section?.entries ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((entry) =>
      `${entry.name} ${entry.role} ${entry.family} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase().includes(q),
    );
  }, [section, query]);
  const selected: TowerGuideEntry | undefined = entries.find((e) => e.id === selectedId) ?? entries[0];

  const selectTab = (next: GuideTab): void => {
    setTab(next);
    setQuery('');
    const nextSection = TOWER_GUIDE_DATA.sections.find((s) => s.id === next);
    if (nextSection?.entries[0]) setSelectedId(nextSection.entries[0].id);
  };

  return createPortal(
    <div className="tg-layer" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="tg-panel" role="dialog" aria-modal="true" aria-labelledby="tg-title" ref={dialogRef} tabIndex={-1}>
        <header className="tg-head">
          <div>
            <p className="overline">Field reference</p>
            <h2 id="tg-title">Tower guide</h2>
            <p>Stats, usage, quick tutorials and mutation counter-glows for every tower, defence and trap.</p>
          </div>
          <button type="button" className="tg-close" onClick={onClose} aria-label="Close tower guide" data-autofocus>
            <IconClose size={20} />
          </button>
        </header>

        <div className="tg-tabs" role="tablist" aria-label="Tower guide sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tg-tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => selectTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'mechanics' ? (
          <div className="tg-mechanics">
            {TOWER_GUIDE_DATA.mechanics.map((block) => (
              <article key={block.id} className="tg-mechanic-card">
                <h3>{block.title}</h3>
                <p className="tg-mechanic-summary">{block.summary}</p>
                <ul>
                  {block.lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
                {block.glows && (
                  <div className="tg-glow-grid">
                    {block.glows.map((glow) => (
                      <div key={glow.id} className="tg-glow-row">
                        <span className="tg-glow-swatch" style={{ background: glow.color, boxShadow: `0 0 10px ${glow.color}` }} aria-hidden="true" />
                        <div>
                          <b>{glow.name} <em>{glow.immunityLabel}</em></b>
                          <p>{glow.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="tg-body">
            <aside className="tg-side" aria-label="Guide entries">
              <label className="tg-search">
                <IconSearch size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={`Search ${section?.label.toLowerCase() ?? 'towers'}…`}
                  aria-label={`Search ${section?.label ?? 'towers'}`}
                />
              </label>
              <div className="tg-list" role="listbox" aria-label={section?.label ?? 'Towers'}>
                {entries.map((entry) => {
                  const active = selected?.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`tg-item ${active ? 'selected' : ''}`}
                      onClick={() => setSelectedId(entry.id)}
                    >
                      <span className="tg-item-dot" style={{ background: entry.color, boxShadow: `0 0 8px ${entry.color}88` }} aria-hidden="true" />
                      <span className="tg-item-copy">
                        <b>{entry.name}</b>
                        <em>{entry.role}</em>
                      </span>
                      <span className="tg-item-cost">{formatCredits(entry.cost)}</span>
                    </button>
                  );
                })}
                {entries.length === 0 && <p className="tg-empty">No entries match “{query}”.</p>}
              </div>
            </aside>

            {selected ? (
              <article className="tg-detail" aria-label={selected.name}>
                <header className="tg-detail-head">
                  <span className="tg-kind-icon" style={{ borderColor: `${selected.color}88`, color: selected.color }} aria-hidden="true">
                    {selected.kind === 'turret' ? <IconTurret size={22} /> : selected.kind === 'defense' ? <IconShield size={22} /> : <IconCrosshair size={22} />}
                  </span>
                  <div>
                    <p className="tg-detail-kicker">{selected.kind === 'turret' ? 'Turret weapon' : selected.kind === 'defense' ? 'Static defence' : 'Trap'} · {selected.role}</p>
                    <h3>{selected.name}</h3>
                    <div className="tg-chips">
                      <span className="tg-chip cost">{formatCredits(selected.cost)}</span>
                      {selected.hp !== null && <span className="tg-chip">{selected.hp} HP</span>}
                      <span className="tg-chip family">{selected.family}</span>
                      {selected.tags.slice(0, 3).map((tag) => (
                        <span className="tg-chip" key={tag}>{tag}</span>
                      ))}
                    </div>
                  </div>
                </header>

                <p className="tg-description">{selected.description}</p>

                <section className="tg-block" aria-label="Base statistics">
                  <h4>Base stats <em>(Sentry frame, no upgrades)</em></h4>
                  <dl className="tg-stats">
                    {selected.stats.map((s) => (
                      <div key={s.label}>
                        <dt>{s.label}</dt>
                        <dd>{s.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>

                <div className="tg-two-col">
                  <section className="tg-block">
                    <h4>How to use</h4>
                    <ul className="tg-bullets">
                      {selected.usage.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </section>
                  <section className="tg-block">
                    <h4>Quick tutorial</h4>
                    <ol className="tg-steps">
                      {selected.tutorial.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                  </section>
                </div>

                <section className="tg-placement">
                  <b>Placement:</b> {selected.placement}
                </section>

                {selected.tips.length > 0 && (
                  <section className="tg-block">
                    <h4>Good to know</h4>
                    <ul className="tg-bullets tips">
                      {selected.tips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="tg-counterpart" style={{ borderColor: `${selected.mutation.color}66` }}>
                  <span className="tg-glow-swatch" style={{ background: selected.mutation.color, boxShadow: `0 0 12px ${selected.mutation.color}` }} aria-hidden="true" />
                  <div>
                    <b>Counterpart glow: {selected.mutation.name} <em>({selected.mutation.immunityLabel})</em></b>
                    <p>{selected.mutation.description} Enemies carrying this glow ignore this tower's damage type.</p>
                  </div>
                </section>
              </article>
            ) : (
              <div className="tg-detail tg-empty">Select a tower to view its guide.</div>
            )}
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
