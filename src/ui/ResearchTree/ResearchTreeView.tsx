import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { getModManager } from '../../Game/bootstrap';
import { coreRegistry } from '../../Game/Content/coreContent';
import { HUB_ID } from '../../Game/Progression/researchLayout';

export type ResearchNodeState = 'unlocked' | 'available' | 'locked' | 'unavailable';

export interface ResearchTreeNodeView {
  id: string;
  name: string;
  category: string;
  icon: string;
  iconUrl?: string;
  x: number;
  y: number;
  cost: number;
  costUnit: string;
  state: ResearchNodeState;
  description: string;
  effectLines: string[];
  prerequisites: Array<{ id: string; name: string; unlocked: boolean }>;
  /** Optional small tag shown in the detail panel (e.g. "Ammunition", "Permanent"). */
  kindLabel?: string;
}

export interface ResearchTreeEdgeView {
  from: string;
  to: string;
  state: ResearchNodeState;
  crossGroup?: boolean;
}

export interface ResearchTreeTab {
  id: string;
  label: string;
  active: boolean;
  badge?: string;
  onClick: () => void;
}

export interface ResearchTreeAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  tone?: 'primary' | 'trial';
}

export interface ResearchTreeViewProps {
  treeKey: string;
  title: string;
  subtitle: string;
  points: number;
  pointsLabel: string;
  pointsHint?: string;
  nodes: ResearchTreeNodeView[];
  edges: ResearchTreeEdgeView[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  primaryAction?: ResearchTreeAction | null;
  secondaryAction?: ResearchTreeAction | null;
  feedback?: { tone: 'good' | 'bad'; text: string } | null;
  tabs?: ResearchTreeTab[];
  headerExtra?: ReactNode;
  footerExtra?: ReactNode;
  onClose?: () => void;
  level?: number;
  xp?: number;
  xpNext?: number;
  emptyMessage?: string;
  banner?: ReactNode;
}

const GLYPHS: Record<string, string> = {
  command: '✦',
  tower: '▲',
  crosshair: '◎',
  rate: '»',
  pierce: '➤',
  projectile: '➹',
  ballistics: '◈',
  wall: '▦',
  trap: '✸',
  crystal: '◆',
  aircraft: '✈',
  terrain: '⛰',
  environment: '✧',
  flame: '♨',
  cryo: '❄',
  flask: '⚗',
  research: '⚗',
  shield: '⬢',
  radiation: '☢',
  saw: '✹',
  wind: '➤',
  gate: 'ϟ',
  void: '◉',
  portal: '◈',
  upgrades: '✦',
  firepower: '⚔',
  logistics: '⛁',
};

function glyphFor(icon: string): string {
  return GLYPHS[icon] ?? GLYPHS[icon.toLowerCase()] ?? (icon.length <= 2 ? icon : '✦');
}

function clampText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Resolve mod/custom research icons through the validated asset cache (core icons use glyphs). */
export function useResearchIconUrls(stages: ReadonlyArray<{ id: string; icon: string }>): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    const manager = getModManager();
    void (async () => {
      const out: Record<string, string> = {};
      for (const stage of stages) {
        if (GLYPHS[stage.icon] || GLYPHS[stage.icon.toLowerCase()]) continue;
        const rec = coreRegistry.resolveIn('research', stage.id);
        const assetPath = rec?.assets.icon ?? (stage.icon.includes('/') ? stage.icon : undefined);
        if (!rec || !assetPath) continue;
        try {
          const resolved = await manager.assetResolver.resolve(rec.sourceId, assetPath);
          if (resolved?.objectUrl) out[stage.id] = resolved.objectUrl;
        } catch {
          // Missing/invalid icon falls back to the default glyph.
        }
      }
      if (!cancelled) setUrls(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [stages]);
  return urls;
}

function LockGlyph({ x = 0, y = 0 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className="rtv-lock-glyph" aria-hidden="true">
      <rect x={-7} y={-2} width={14} height={11} rx={2.2} />
      <path d="M -4 -2 V -5 A 4 4 0 0 1 4 -5 V -2" fill="none" strokeWidth={2.2} strokeLinecap="round" />
    </g>
  );
}

export function ResearchTreeView({
  treeKey,
  title,
  subtitle,
  points,
  pointsLabel,
  pointsHint,
  nodes,
  edges,
  selectedId,
  onSelect,
  primaryAction,
  secondaryAction,
  feedback,
  tabs,
  headerExtra,
  footerExtra,
  onClose,
  level,
  xp,
  xpNext,
  emptyMessage,
  banner,
}: ResearchTreeViewProps) {
  // Category focus is internal so switching tabs resets naturally via treeKey.
  const [category, setCategory] = useState<string>('all');
  const [zoom, setZoom] = useState(1);

  const categories = useMemo(() => {
    const counts = new Map<string, { label: string; count: number }>();
    for (const n of nodes) {
      const entry = counts.get(n.category) ?? { label: n.category, count: 0 };
      entry.count++;
      counts.set(n.category, entry);
    }
    return Array.from(counts.entries()).map(([id, v]) => ({ id, label: v.label, count: v.count }));
  }, [nodes]);

  const visibleNodes = useMemo(
    () => (category === 'all' ? nodes : nodes.filter((n) => n.category === category)),
    [nodes, category],
  );
  const visibleSet = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;

  const bounds = useMemo(() => {
    const list = visibleNodes.length > 0 ? visibleNodes : nodes;
    let minX = -140;
    let maxX = 140;
    let minY = -140;
    let maxY = 140;
    for (const n of list) {
      minX = Math.min(minX, n.x - 104);
      maxX = Math.max(maxX, n.x + 104);
      minY = Math.min(minY, n.y - 116);
      maxY = Math.max(maxY, n.y + 104);
    }
    const w = Math.max(360, (maxX - minX) / zoom);
    const h = Math.max(300, (maxY - minY) / zoom);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }, [visibleNodes, nodes, zoom]);

  const visibleEdges = useMemo(
    () => edges.filter((e) => (e.from === HUB_ID || visibleSet.has(e.from)) && visibleSet.has(e.to)),
    [edges, visibleSet],
  );

  const edgePath = (from: { x: number; y: number }, to: { x: number; y: number }): string => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const startPad = Math.hypot(from.x, from.y) < 0.01 ? 56 : 38;
    const endPad = 40;
    const x1 = from.x + (dx / len) * startPad;
    const y1 = from.y + (dy / len) * startPad;
    const x2 = to.x - (dx / len) * endPad;
    const y2 = to.y - (dy / len) * endPad;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  const selectCategory = (id: string): void => {
    setCategory(id);
    setZoom(1);
    const list = id === 'all' ? nodes : nodes.filter((n) => n.category === id);
    if (selectedId && list.some((n) => n.id === selectedId)) return;
    const preferred = list.find((n) => n.state === 'available') ?? list.find((n) => n.state === 'unlocked') ?? list[0];
    if (preferred) onSelect(preferred.id);
  };

  return (
    <section className="rtv-root" aria-label={`${title} skill tree`} data-tree-key={treeKey}>
      <div className="rtv-backdrop" aria-hidden="true" />
      <header className="rtv-top">
        <div className="rtv-brand">
          <span className="rtv-brand-mark" aria-hidden="true">✦</span>
          <div>
            <p className="rtv-overline">{pointsLabel}</p>
            <h1>{title}</h1>
          </div>
        </div>
        <p className="rtv-subtitle">{subtitle}</p>
        <div className="rtv-top-actions">
          <span className="rtv-points-chip" title={pointsHint}>
            <b>{points}</b>
            <em>{pointsLabel}</em>
          </span>
          {onClose && (
            <button type="button" className="rtv-close" onClick={onClose} aria-label={`Close ${title}`}>
              ✕
            </button>
          )}
        </div>
      </header>

      {tabs && tabs.length > 0 && (
        <div className="rtv-tabs" role="tablist" aria-label="Research tree modes">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.active}
              className={`rtv-tab ${tab.active ? 'active' : ''}`}
              onClick={tab.onClick}
            >
              {tab.label}
              {tab.badge && <span>{tab.badge}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="rtv-body">
        <div className="rtv-tree-column">
          <div className="rtv-tree-toolbar">
            <div className="rtv-category-chips" role="tablist" aria-label="Research categories">
              <button
                type="button"
                role="tab"
                aria-selected={category === 'all'}
                className={`rtv-chip ${category === 'all' ? 'active' : ''}`}
                onClick={() => selectCategory('all')}
              >
                All <em>{nodes.length}</em>
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={category === c.id}
                  className={`rtv-chip ${category === c.id ? 'active' : ''}`}
                  onClick={() => selectCategory(c.id)}
                >
                  {c.label} <em>{c.count}</em>
                </button>
              ))}
            </div>
            <div className="rtv-zoom" role="group" aria-label="Tree zoom">
              <button type="button" onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))} aria-label="Zoom out">−</button>
              <span>{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(1.9, Number((z + 0.15).toFixed(2))))} aria-label="Zoom in">+</button>
            </div>
          </div>

          {headerExtra}
          {banner}

          {nodes.length === 0 ? (
            <div className="rtv-empty" role="status">{emptyMessage ?? 'No research nodes are available.'}</div>
          ) : (
            <div className="rtv-canvas-wrap">
              <svg
                className="rtv-canvas"
                viewBox={`${bounds.x.toFixed(1)} ${bounds.y.toFixed(1)} ${bounds.w.toFixed(1)} ${bounds.h.toFixed(1)}`}
                preserveAspectRatio="xMidYMid meet"
                role="application"
                aria-label={`${title} interactive skill tree`}
              >
                <defs>
                  <radialGradient id="rtv-hub-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#7fe4ff" stopOpacity="0.34" />
                    <stop offset="55%" stopColor="#3a8fb7" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#06111a" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="rtv-node-unlocked" cx="38%" cy="32%" r="75%">
                    <stop offset="0%" stopColor="#2d6f7c" />
                    <stop offset="70%" stopColor="#11303d" />
                    <stop offset="100%" stopColor="#0a1d28" />
                  </radialGradient>
                  <radialGradient id="rtv-node-available" cx="38%" cy="32%" r="75%">
                    <stop offset="0%" stopColor="#77621c" />
                    <stop offset="70%" stopColor="#3f3210" />
                    <stop offset="100%" stopColor="#221a07" />
                  </radialGradient>
                  <radialGradient id="rtv-node-locked" cx="38%" cy="32%" r="75%">
                    <stop offset="0%" stopColor="#22313b" />
                    <stop offset="75%" stopColor="#101a22" />
                    <stop offset="100%" stopColor="#0a1118" />
                  </radialGradient>
                </defs>

                <g className="rtv-edges" aria-hidden="true">
                  {visibleEdges.map((e) => {
                    const from = e.from === HUB_ID ? { x: 0, y: 0 } : nodeById.get(e.from);
                    const to = nodeById.get(e.to);
                    if (!to) return null;
                    const start = from ?? { x: 0, y: 0 };
                    return (
                      <path
                        key={`${e.from}->${e.to}`}
                        d={edgePath(start, to)}
                        className={`rtv-edge state-${e.state} ${e.crossGroup ? 'cross' : ''}`}
                      />
                    );
                  })}
                </g>

                {category === 'all' && (
                  <g className="rtv-hub" transform="translate(0 0)">
                    <circle r={112} fill="url(#rtv-hub-glow)" />
                    <circle r={56} className="rtv-hub-ring outer" />
                    <circle r={44} className="rtv-hub-ring inner" />
                    <circle r={34} className="rtv-hub-core" />
                    <text y={6} textAnchor="middle" className="rtv-hub-glyph">✦</text>
                    <text y={76} textAnchor="middle" className="rtv-hub-label">CORE</text>
                  </g>
                )}

                <g className="rtv-nodes">
                  {visibleNodes.map((n) => {
                    const selected = selectedId === n.id;
                    const locked = n.state === 'locked' || n.state === 'unavailable';
                    const showGlyph = !locked;
                    const costText = n.state === 'unlocked' ? '✓' : `${n.cost} ${n.costUnit}`;
                    const pillW = Math.max(48, costText.length * 6.4 + 14);
                    const shortName = clampText(n.name, 21);
                    return (
                      <g
                        key={n.id}
                        transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`}
                        className={`rtv-node state-${n.state} ${selected ? 'selected' : ''}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${n.name}, ${n.state}, ${n.cost} ${n.costUnit}`}
                        aria-pressed={selected}
                        onClick={() => onSelect(n.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelect(n.id);
                          }
                        }}
                      >
                        <title>{n.name}</title>
                        <circle r={42} className="rtv-node-hit" />
                        {selected && <circle r={45} className="rtv-node-select-ring" />}
                        {n.state === 'available' && <circle r={39} className="rtv-node-pulse" />}
                        <circle r={34} className="rtv-node-disc" />
                        <circle r={29} className="rtv-node-inner" />
                        {showGlyph ? (
                          n.iconUrl ? (
                            <image href={n.iconUrl} x={-16} y={-16} width={32} height={32} preserveAspectRatio="xMidYMid meet" />
                          ) : (
                            <text y={7} textAnchor="middle" className="rtv-node-glyph">{glyphFor(n.icon)}</text>
                          )
                        ) : (
                          <LockGlyph y={1} />
                        )}
                        <g className="rtv-cost-pill" transform="translate(0 46)">
                          <rect x={-pillW / 2} y={-10} width={pillW} height={20} rx={10} />
                          <text y={4} textAnchor="middle">{costText}</text>
                        </g>
                        <text y={76} textAnchor="middle" className="rtv-node-name">{shortName}</text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>
          )}

          <footer className="rtv-bottom">
            <div className="rtv-points-big">
              <b>{points}</b>
              <span>{pointsLabel}</span>
            </div>
            {typeof level === 'number' && xp !== undefined && xpNext !== undefined && (
              <div className="rtv-level">
                <span className="rtv-level-badge">{level}</span>
                <div className="rtv-xp">
                  <i style={{ width: `${Math.min(100, Math.round((xp / Math.max(1, xpNext)) * 100))}%` }} />
                </div>
                <em>{xp} / {xpNext} XP</em>
              </div>
            )}
            {footerExtra}
          </footer>
        </div>

        <aside className="rtv-detail" aria-label="Selected research details">
          {selected ? (
            <>
              <p className="rtv-detail-kicker">{selected.kindLabel ?? selected.category}</p>
              <h2>{selected.name}</h2>
              <div className="rtv-detail-state-row">
                <span className={`rtv-state-pill state-${selected.state}`}>
                  {selected.state === 'unlocked' ? 'Unlocked' : selected.state === 'available' ? 'Available' : selected.state === 'locked' ? 'Locked' : 'Unavailable'}
                </span>
                <span className="rtv-detail-cost">{selected.state === 'unlocked' ? 'Researched' : `${selected.cost} ${selected.costUnit}`}</span>
              </div>
              <p className="rtv-description">{selected.description}</p>

              {selected.effectLines.length > 0 && (
                <div className="rtv-detail-block">
                  <h3>Effects</h3>
                  <ul className="rtv-effects">
                    {selected.effectLines.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                </div>
              )}

              <div className="rtv-detail-block">
                <h3>Prerequisites</h3>
                {selected.prerequisites.length === 0 ? (
                  <p className="rtv-muted">None — available from the start of this tree.</p>
                ) : (
                  <ul className="rtv-prereqs">
                    {selected.prerequisites.map((p) => (
                      <li key={p.id}>
                        <button type="button" className={p.unlocked ? 'ok' : 'missing'} onClick={() => onSelect(p.id)}>
                          <span aria-hidden="true">{p.unlocked ? '✓' : '·'}</span>
                          {p.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {(primaryAction || secondaryAction) && selected.state !== 'unlocked' && (
                <div className="rtv-detail-actions">
                  {primaryAction && (
                    <button
                      type="button"
                      className="rtv-action primary"
                      disabled={primaryAction.disabled}
                      title={primaryAction.title ?? primaryAction.label}
                      onClick={primaryAction.onClick}
                    >
                      {primaryAction.label}
                    </button>
                  )}
                  {secondaryAction && (
                    <button
                      type="button"
                      className="rtv-action trial"
                      disabled={secondaryAction.disabled}
                      title={secondaryAction.title ?? secondaryAction.label}
                      onClick={secondaryAction.onClick}
                    >
                      {secondaryAction.label}
                    </button>
                  )}
                  {primaryAction?.disabled && primaryAction.title && <p className="rtv-action-reason">{primaryAction.title}</p>}
                </div>
              )}
              {selected.state === 'unlocked' && (
                <div className="rtv-unlocked-note" role="status">✓ Unlocked and active{selected.kindLabel === 'Field Research' ? ' this game' : ''}</div>
              )}
              {feedback && (
                <p className={`rtv-feedback ${feedback.tone}`} role="status">{feedback.text}</p>
              )}
            </>
          ) : (
            <div className="rtv-detail-empty">
              <span aria-hidden="true">✦</span>
              <h2>Select a node</h2>
              <p>Choose a node on the skill tree to inspect its cost, effects and prerequisites.</p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
