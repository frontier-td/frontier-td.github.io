import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { getModManager } from '../Game/bootstrap';
import { coreRegistry } from '../Game/Content/coreContent';
import type { ResearchStageDef } from '../Game/Content/domainTypes';
import { categoryLabel, HUB_ID, normalizeResearchCategory, type ResearchLayoutEdge, type ResearchLayoutNode } from '../Game/Progression/researchLayout';
import { researchManager, type ResearchStageState } from '../Game/Progression/ResearchService';
import { useProgression } from '../Game/Progression/useProgression';
import type { ResolvedResearchModifier } from '../Game/Progression/researchEffects';
import { IconArrowLeft, IconCheck, IconLock, IconWarning } from './icons';

const MIN_ZOOM = 0.24;
const MAX_ZOOM = 2.4;
const DEFAULT_ZOOM = 0.6;
const NODE_RADIUS = 38;

const ICON_GLYPHS: Record<string, string> = {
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
};

function stageGlyph(stage: ResearchStageDef): string {
  return ICON_GLYPHS[stage.icon] ?? ICON_GLYPHS[stage.icon.toLowerCase()] ?? '✦';
}

function isBuiltinIconKey(icon: string): boolean {
  return Boolean(ICON_GLYPHS[icon] ?? ICON_GLYPHS[icon.toLowerCase()]);
}

const DOMAIN_LABELS: Record<string, string> = {
  towers: 'Towers',
  walls: 'Walls',
  traps: 'Traps',
  weapons: 'Weapons',
  projectiles: 'Projectiles',
  resources: 'Resources',
  vehicles: 'Vehicles',
  terrain: 'Terrain',
  environment: 'Environment',
  abilities: 'Abilities',
  general: 'General',
  colony: 'Colony',
  extraction: 'Extraction',
  logistics: 'Logistics',
  industry: 'Industry',
  energy: 'Energy',
  defence: 'Defence',
  water: 'Water systems',
  salvage: 'Salvage',
  finance: 'Finance',
};

const EFFECT_LABELS: Record<string, string> = {
  damage: 'Damage',
  range: 'Range',
  fireRate: 'Fire rate',
  cost: 'Construction cost',
  hp: 'Durability',
  armorPen: 'Armour penetration',
  splash: 'Blast radius',
  projectileSpeed: 'Projectile speed',
  burn: 'Burn effectiveness',
  slow: 'Slow effectiveness',
  movement: 'Terrain movement',
  yield: 'Resource yield',
  capacity: 'Capacity',
  ability: 'Ability power',
  extractionSpeed: 'Extraction speed',
  extractionYield: 'Extraction yield',
  carryCapacity: 'Carrying capacity',
  travelSpeed: 'Travel speed',
  automation: 'Automation slots',
  productionSpeed: 'Production speed',
  materialEfficiency: 'Material efficiency',
  productionCapacity: 'Production capacity',
  powerGeneration: 'Power generation',
  powerStorage: 'Power storage',
  powerEfficiency: 'Power efficiency',
  storageCapacity: 'Storage capacity',
  waterEfficiency: 'Water efficiency',
  salvageYield: 'Salvage yield',
  sellBonus: 'Sale prices',
  importDiscount: 'Import costs',
  operatingCost: 'Operating costs',
  constructionSpeed: 'Construction speed',
  floorEfficiency: 'Floor efficiency',
  researchSpeed: 'Research speed',
  weaponUnlock: 'Weapon unlock',
};

export function effectText(effect: Pick<ResolvedResearchModifier, 'type' | 'domain' | 'value' | 'unit' | 'target'>): string {
  const label = EFFECT_LABELS[effect.type] ?? effect.type;
  const domain = DOMAIN_LABELS[effect.domain] ?? effect.domain;
  const target = effect.target ? ` (${effect.target.split(':').pop()})` : '';
  if (effect.type === 'weaponUnlock') return `Unlocks ${effect.target ? effect.target.split(':').pop() : 'a weapon'} for manufacturing and deployment`;
  if (effect.unit === 'flat') return `+${effect.value} ${label} · ${domain}${target}`;
  if (effect.unit === 'multiplier') return `×${effect.value} ${label} · ${domain}${target}`;
  const sign = effect.value >= 0 ? '+' : '−';
  return `${sign}${Math.abs(effect.value)}% ${label} · ${domain}${target}`;
}

function originLabel(stage: ResearchStageDef): string {
  const rec = coreRegistry.resolveIn('research', stage.id);
  if (!rec || rec.origin === 'core') return 'Core technology';
  const owner = rec.modId ?? rec.sourceId;
  return `${rec.origin === 'custom' ? 'Custom mod' : 'Community mod'} · ${owner}`;
}

function stateLabel(state: ResearchStageState): string {
  switch (state.state) {
    case 'unlocked':
      return 'Unlocked';
    case 'available':
      return 'Available';
    case 'locked':
      return 'Locked';
    case 'unavailable':
      return 'Unavailable';
  }
}

function stateGlyph(state: ResearchStageState['state']): string {
  switch (state) {
    case 'unlocked':
      return '✓';
    case 'available':
      return '+';
    case 'locked':
      return '·';
    case 'unavailable':
      return '!';
  }
}

interface ViewState {
  cx: number;
  cy: number;
  zoom: number;
}

interface ResearchScreenProps {
  onBackToPlay: () => void;
}

export function ResearchScreen({ onBackToPlay }: ResearchScreenProps) {
  const progression = useProgression();
  const profile = progression.profile;
  const [, setResearchTick] = useState(0);
  const [selectedId, setSelectedId] = useState<string>('');
  const [feedback, setFeedback] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const [iconUrls, setIconUrls] = useState<Record<string, string>>({});
  const viewportRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<SVGGElement>(null);
  const [viewport, setViewport] = useState({ w: 880, h: 620 });
  const [view, setView] = useState<ViewState>({ cx: 0, cy: 0, zoom: DEFAULT_ZOOM });
  const viewRef = useRef(view);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const dragRef = useRef<{ pointerId: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number; ax: number; ay: number } | null>(null);
  const commitTimer = useRef<number | null>(null);

  useEffect(() => researchManager.subscribe(() => setResearchTick((t) => t + 1)), []);

  const stages = useMemo(() => researchManager.getAllStages(), [progression.revision, progression.profile.unlockedResearch.length]);
  const stageById = useMemo(() => new Map(stages.map((s) => [s.id, s])), [stages]);
  const states = useMemo(() => researchManager.getStageStates(), [progression.revision, progression.profile.unlockedResearch, stages]);
  const layout = useMemo(() => researchManager.getLayout(), [stages]);
  const layoutNodeById = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);

  // Ensure a valid selection; prefer the first available stage initially.
  useEffect(() => {
    if (stages.length === 0) return;
    if (selectedId && stageById.has(selectedId)) return;
    const preferred = stages.find((s) => states[s.id]?.state === 'available') ?? stages[0];
    setSelectedId(preferred.id);
  }, [stages, stageById, states, selectedId]);

  // Resolve uploaded mod research icons through the validated asset cache.
  useEffect(() => {
    let cancelled = false;
    const manager = getModManager();
    void (async () => {
      const urls: Record<string, string> = {};
      for (const stage of stages) {
        if (isBuiltinIconKey(stage.icon)) continue;
        const rec = coreRegistry.resolveIn('research', stage.id);
        const assetPath = rec?.assets.icon ?? (stage.icon.includes('/') ? stage.icon : undefined);
        if (!rec || !assetPath) continue;
        try {
          const resolved = await manager.assetResolver.resolve(rec.sourceId, assetPath);
          if (resolved?.objectUrl) urls[stage.id] = resolved.objectUrl;
        } catch {
          // Missing/invalid icon falls back to the default glyph.
        }
      }
      if (!cancelled) setIconUrls(urls);
    })();
    return () => {
      cancelled = true;
    };
  }, [stages]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = (): void => setViewport({ w: Math.max(280, el.clientWidth), h: Math.max(320, el.clientHeight) });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /**
   * Imperative viewport transform: panning/zooming updates one <g> transform
   * directly at display rate. React re-renders (culling + LOD) are committed at
   * most every ~80 ms during gestures and immediately when a gesture ends.
   */
  const applyWorldTransform = useCallback((next: ViewState): void => {
    const el = worldRef.current;
    const host = viewportRef.current;
    if (!el || !host) return;
    const w = host.clientWidth || viewport.w;
    const h = host.clientHeight || viewport.h;
    el.setAttribute('transform', `translate(${(w / 2).toFixed(1)} ${(h / 2).toFixed(1)}) scale(${next.zoom.toFixed(4)}) translate(${(-next.cx).toFixed(1)} ${(-next.cy).toFixed(1)})`);
  }, [viewport.h, viewport.w]);

  const scheduleCommit = useCallback((): void => {
    if (commitTimer.current !== null) return;
    commitTimer.current = window.setTimeout(() => {
      commitTimer.current = null;
      setView({ ...viewRef.current });
    }, 80);
  }, []);

  const commitView = useCallback(
    (next: ViewState | ((prev: ViewState) => ViewState)): void => {
      const resolved = typeof next === 'function' ? next(viewRef.current) : next;
      viewRef.current = resolved;
      applyWorldTransform(resolved);
      if (commitTimer.current !== null) {
        window.clearTimeout(commitTimer.current);
        commitTimer.current = null;
      }
      setView(resolved);
    },
    [applyWorldTransform],
  );

  useLayoutEffect(() => {
    viewRef.current = view;
    applyWorldTransform(view);
  }, [view, viewport, applyWorldTransform]);

  // Native non-passive wheel listener so the page never scrolls while zooming.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const v = viewRef.current;
      const mx = event.clientX - rect.left - rect.width / 2;
      const my = event.clientY - rect.top - rect.height / 2;
      const worldX = v.cx + mx / v.zoom;
      const worldY = v.cy + my / v.zoom;
      const factor = Math.exp(-event.deltaY * 0.0013);
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.zoom * factor));
      const next = { cx: worldX - mx / zoom, cy: worldY - my / zoom, zoom };
      viewRef.current = next;
      applyWorldTransform(next);
      scheduleCommit();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyWorldTransform, scheduleCommit]);

  useEffect(
    () => () => {
      if (commitTimer.current !== null) window.clearTimeout(commitTimer.current);
    },
    [],
  );

  const centerOn = useCallback(
    (x: number, y: number, zoom?: number) => {
      commitView((prev) => ({ ...prev, cx: x, cy: y, zoom: zoom ?? prev.zoom }));
    },
    [commitView],
  );

  const fitTree = useCallback(() => {
    const pad = 110;
    const w = Math.max(120, layout.bounds.width + pad * 2);
    const h = Math.max(120, layout.bounds.height + pad * 2);
    const dims = viewportRef.current;
    const vw = dims?.clientWidth || viewport.w;
    const vh = dims?.clientHeight || viewport.h;
    const z = Math.max(MIN_ZOOM, Math.min(1.15, Math.min(vw / w, vh / h)));
    commitView({ cx: (layout.bounds.minX + layout.bounds.maxX) / 2, cy: (layout.bounds.minY + layout.bounds.maxY) / 2, zoom: z });
  }, [layout, viewport, commitView]);

  const zoomBy = useCallback(
    (factor: number) => {
      commitView((prev) => ({ ...prev, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor)) }));
    },
    [commitView],
  );

  const focusStage = useCallback(
    (id: string) => {
      setSelectedId(id);
      const node = layoutNodeById.get(id);
      if (node) commitView((prev) => ({ ...prev, cx: node.x, cy: node.y, zoom: Math.max(prev.zoom, 0.92) }));
      setFeedback(null);
    },
    [layoutNodeById, commitView],
  );

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if ((event.target as Element).closest('.rt-node')) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const v = viewRef.current;
    if (pointersRef.current.size === 1) {
      dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, cx: v.cx, cy: v.cy };
      pinchRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const rect = event.currentTarget.getBoundingClientRect();
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left - rect.width / 2;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top - rect.height / 2;
      dragRef.current = null;
      pinchRef.current = { dist, zoom: v.zoom, ax: v.cx + midX / v.zoom, ay: v.cy + midY / v.zoom };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!pointersRef.current.has(event.pointerId)) return;
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const current = viewRef.current;
    let next: ViewState | null = null;
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const rect = event.currentTarget.getBoundingClientRect();
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const pinch = pinchRef.current;
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinch.zoom * (dist / pinch.dist)));
      const midX = (pts[0].x + pts[1].x) / 2 - rect.left - rect.width / 2;
      const midY = (pts[0].y + pts[1].y) / 2 - rect.top - rect.height / 2;
      next = { zoom, cx: pinch.ax - midX / zoom, cy: pinch.ay - midY / zoom };
    } else {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      next = { ...current, cx: drag.cx - (event.clientX - drag.x) / current.zoom, cy: drag.cy - (event.clientY - drag.y) / current.zoom };
    }
    viewRef.current = next;
    applyWorldTransform(next);
    scheduleCommit();
  };

  const endDrag = (event: ReactPointerEvent<SVGSVGElement>): void => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size === 0) {
      dragRef.current = null;
      pinchRef.current = null;
      commitView({ ...viewRef.current });
    } else if (pointersRef.current.size === 1) {
      pinchRef.current = null;
      const [pointerId, pt] = Array.from(pointersRef.current.entries())[0];
      const v = viewRef.current;
      dragRef.current = { pointerId, x: pt.x, y: pt.y, cx: v.cx, cy: v.cy };
      commitView({ ...v });
    }
  };

  const onNodeKeyDown = (event: KeyboardEvent<SVGGElement>, id: string): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      focusStage(id);
    }
  };

  const selected = selectedId ? stageById.get(selectedId) : undefined;
  const selectedState = selected ? states[selected.id] : undefined;
  const unlockCheck = selected ? researchManager.canUnlock(selected.id) : { ok: false };
  const lod: 'low' | 'mid' | 'high' = view.zoom >= 0.9 ? 'high' : view.zoom >= 0.5 ? 'mid' : 'low';
  const nodeRadius = lod === 'low' ? 17 : lod === 'mid' ? 30 : NODE_RADIUS;
  const worldW = viewport.w / view.zoom;
  const worldH = viewport.h / view.zoom;
  const cullPad = 130 / view.zoom;
  const vbX = view.cx - worldW / 2;
  const vbY = view.cy - worldH / 2;
  const inView = (x: number, y: number): boolean => x >= vbX - cullPad && x <= vbX + worldW + cullPad && y >= vbY - cullPad && y <= vbY + worldH + cullPad;
  const visibleNodes = layout.nodes.filter((n) => inView(n.x, n.y));
  const visibleEdges = layout.edges.filter((edge) => {
    const to = layoutNodeById.get(edge.to);
    if (!to) return false;
    const from = edge.from === HUB_ID ? layout.hub : layoutNodeById.get(edge.from);
    if (!from) return false;
    return inView(from.x, from.y) || inView(to.x, to.y);
  });

  const edgePath = (edge: ResearchLayoutEdge): { d: string; fromX: number; fromY: number; toX: number; toY: number } | null => {
    const to = layoutNodeById.get(edge.to);
    if (!to) return null;
    const from = edge.from === HUB_ID ? layout.hub : layoutNodeById.get(edge.from);
    if (!from) return null;
    // Stop the line at the node rims so arrowheads/edges stay readable.
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const startPad = edge.from === HUB_ID ? (lod === 'low' ? 34 : 54) : nodeRadius + 4;
    const endPad = nodeRadius + 8;
    const x1 = from.x + (dx / len) * startPad;
    const y1 = from.y + (dy / len) * startPad;
    const x2 = to.x - (dx / len) * endPad;
    const y2 = to.y - (dy / len) * endPad;
    return { d: `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y };
  };

  const groupLabels = useMemo(() => {
    return layout.groups
      .map((group) => {
        const nodes = layout.nodes.filter((n) => n.groupKey === group.key);
        if (nodes.length === 0) return null;
        const maxRadius = Math.max(...nodes.map((n) => n.radius)) + 82;
        const angle = (group.startAngle + group.endAngle) / 2;
        return {
          key: group.key,
          label: group.origin === 'core' ? categoryLabel(group.label) : `MOD · ${group.modId ?? group.label}`,
          mod: group.origin !== 'core',
          x: Math.cos(angle) * maxRadius,
          y: Math.sin(angle) * maxRadius,
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
  }, [layout]);

  const unlock = (): void => {
    if (!selected) return;
    const res = researchManager.unlock(selected.id);
    if (res.ok) {
      setFeedback({ tone: 'good', text: `Unlocked ${selected.name}. ${selected.effects.map(effectText).join(' · ') || 'Stage added to your research record.'}` });
    } else {
      setFeedback({ tone: 'bad', text: res.reason ?? 'Research could not be unlocked.' });
    }
  };

  const xpRatio = Math.min(1, profile.experience / Math.max(1, profile.experienceToNextLevel));

  return (
    <section className="scr rt-screen" aria-labelledby="research-title">
      <header className="rt-head">
        <div>
          <p className="overline">Procedural technology network</p>
          <h1 id="research-title">Research</h1>
          <p className="scr-lead">
            Earn experience through battle and achievements. Every level grants one research point — spend points to expand your frontier capabilities.
          </p>
        </div>
        <div className="rt-head-side">
          <div className="rt-player-progress" aria-label="Player progression">
            <span className="rt-level">LEVEL {profile.level}</span>
            <span className="rt-xp-bar" aria-hidden="true">
              <i style={{ width: `${Math.round(xpRatio * 100)}%` }} />
            </span>
            <span className="rt-xp-text">
              {profile.experience} / {profile.experienceToNextLevel} XP
            </span>
            <span className="rt-rp-chip" title="Research points are earned only by levelling up">
              <b>{profile.researchPoints}</b> RP
            </span>
          </div>
          <button type="button" className="scr-back" onClick={onBackToPlay}>
            <IconArrowLeft size={16} /> Return to Play
          </button>
        </div>
      </header>

      <div className="rt-layout">
        <div className="rt-tree-wrap">
          <div className="rt-toolbar" role="toolbar" aria-label="Research tree controls">
            <div className="rt-toolbar-rp" role="status">
              <b>{profile.researchPoints}</b>
              <span>{profile.researchPoints === 1 ? 'research point available' : 'research points available'}</span>
            </div>
            <div className="rt-toolbar-actions">
              <button type="button" onClick={() => centerOn(0, 0, Math.max(DEFAULT_ZOOM, view.zoom))} title="Return to the central hub">
                Centre
              </button>
              <button type="button" onClick={fitTree} title="Fit the entire research network in view">
                Fit tree
              </button>
              <button type="button" onClick={() => zoomBy(1 / 1.22)} aria-label="Zoom out">
                −
              </button>
              <button type="button" onClick={() => zoomBy(1.22)} aria-label="Zoom in">
                +
              </button>
            </div>
          </div>

          <div className="rt-legend" aria-label="Node state legend">
            <span><i className="lg unlocked">✓</i> Unlocked</span>
            <span><i className="lg available">+</i> Available</span>
            <span><i className="lg locked">·</i> Locked</span>
            <span><i className="lg unavailable">!</i> Unavailable</span>
            <span className="rt-hint">Drag to pan · scroll or pinch to zoom · select a node for details</span>
          </div>

          <div className="rt-viewport" ref={viewportRef}>
            {stages.length === 0 ? (
              <div className="rt-empty" role="status">
                No valid research stages are registered. Core and mod research stages appear here automatically.
              </div>
            ) : (
              <svg
                className={`rt-svg lod-${lod}`}
                role="application"
                aria-label="Interactive procedural research tree. Drag to pan, pinch or scroll to zoom, and select a node for details."
                viewBox={`0 0 ${viewport.w} ${viewport.h}`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                onDoubleClick={() => centerOn(0, 0, Math.max(DEFAULT_ZOOM, viewRef.current.zoom))}
              >
                <defs>
                  <radialGradient id="rt-hub-glow">
                    <stop offset="0%" stopColor="#a4bd70" stopOpacity="0.3" />
                    <stop offset="100%" stopColor="#a4bd70" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <g ref={worldRef} className="rt-world">
                <g className="rt-groups">
                  {groupLabels.map((g) => (
                    <text key={g.key} x={g.x} y={g.y} textAnchor="middle" className={`rt-group-label ${g.mod ? 'mod' : ''}`}>
                      {g.label}
                    </text>
                  ))}
                </g>
                <g className="rt-edges">
                  {visibleEdges.map((edge) => {
                    const geom = edgePath(edge);
                    if (!geom) return null;
                    const targetState = states[edge.to]?.state ?? 'unavailable';
                    const active = targetState === 'unlocked';
                    const available = targetState === 'available';
                    return (
                      <path
                        key={`${edge.from}->${edge.to}`}
                        d={geom.d}
                        className={`rt-edge ${active ? 'unlocked' : available ? 'available' : targetState === 'unavailable' ? 'unavailable' : 'locked'} ${edge.crossGroup ? 'cross' : ''}`}
                      />
                    );
                  })}
                </g>
                <g className="rt-hub" transform="translate(0 0)">
                  <circle r="68" fill="url(#rt-hub-glow)" />
                  <circle r="50" className="rt-hub-ring" />
                  <circle r="42" className="rt-hub-core" />
                  <text y="4" textAnchor="middle" className="rt-hub-glyph">✦</text>
                  <text y="78" textAnchor="middle" className="rt-node-label hub">Research Hub</text>
                </g>
                <g className="rt-nodes">
                  {visibleNodes.map((node: ResearchLayoutNode) => {
                    const stage = stageById.get(node.id);
                    if (!stage) return null;
                    const state = states[node.id] ?? { id: node.id, state: 'unavailable' as const, missingPrerequisites: [] };
                    const selectedNode = selectedId === node.id;
                    const url = iconUrls[node.id];
                    const shortName = stage.name.length > 20 ? `${stage.name.slice(0, 19)}…` : stage.name;
                    return (
                      <g
                        key={node.id}
                        className={`rt-node state-${state.state} ${selectedNode ? 'selected' : ''} ${node.origin !== 'core' ? 'mod' : ''}`}
                        transform={`translate(${node.x} ${node.y})`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${stage.name}, ${stateLabel(state)}, ${stage.cost === 0 ? 'free' : `${stage.cost} research points`}`}
                        aria-pressed={selectedNode}
                        onClick={() => focusStage(node.id)}
                        onKeyDown={(e) => onNodeKeyDown(e, node.id)}
                      >
                        <circle r={nodeRadius + 12} fill="transparent" />
                        {selectedNode && <circle r={nodeRadius + 9} className="rt-node-select" />}
                        <circle r={nodeRadius} className="rt-node-ring" />
                        <circle r={nodeRadius - 6} className="rt-node-body" />
                        {url && lod !== 'low' ? (
                          <image href={url} x={-nodeRadius * 0.58} y={-nodeRadius * 0.58} width={nodeRadius * 1.16} height={nodeRadius * 1.16} preserveAspectRatio="xMidYMid meet" />
                        ) : (
                          <text y={lod === 'low' ? 0 : Math.round(nodeRadius * 0.24)} textAnchor="middle" className="rt-node-glyph">{stageGlyph(stage)}</text>
                        )}
                        <g className="rt-node-badge" transform={`translate(${nodeRadius - 8} ${-nodeRadius + 6})`}>
                          <circle r="12" />
                          <text y="4.5" textAnchor="middle">{stateGlyph(state.state)}</text>
                        </g>
                        {node.origin !== 'core' && <circle r={nodeRadius + 4} className="rt-node-mod-ring" />}
                        <text y={nodeRadius + 23} textAnchor="middle" className="rt-node-label">{shortName}</text>
                        {stage.cost > 0 && (
                          <text y={nodeRadius + 40} textAnchor="middle" className="rt-node-cost">{stage.cost} RP</text>
                        )}
                      </g>
                    );
                  })}
                </g>
                </g>
              </svg>
            )}
          </div>
        </div>

        <aside className="rt-details" aria-live="polite" aria-label="Selected research details">
          {selected && selectedState ? (
            <>
              <div className="rt-details-top">
                <span className={`rt-details-icon state-${selectedState.state}`} aria-hidden="true">
                  {iconUrls[selected.id] ? <img src={iconUrls[selected.id]} alt="" /> : stageGlyph(selected)}
                </span>
                <div>
                  <p className="overline">{categoryLabel(normalizeResearchCategory(selected.category))}</p>
                  <h2>{selected.name}</h2>
                  <p className="rt-origin">{originLabel(selected)}</p>
                </div>
              </div>

              <div className={`rt-state-banner state-${selectedState.state}`}>
                <b>{stateLabel(selectedState)}</b>
                <span>
                  {selectedState.state === 'unlocked'
                    ? 'Effects are active for every qualifying battlefield system.'
                    : selectedState.state === 'available'
                      ? 'Prerequisites satisfied. Spend research points to unlock this stage.'
                      : selectedState.state === 'locked'
                        ? `Requires ${selectedState.missingPrerequisites.map((id) => stageById.get(id)?.name ?? id).join(', ')}.`
                        : selectedState.reason ?? 'This stage is currently unavailable.'}
                </span>
              </div>

              <p className="rt-description">{selected.description}</p>

              <dl className="rt-facts">
                <div>
                  <dt>Research cost</dt>
                  <dd>{selected.cost === 0 ? 'Free' : `${selected.cost} RP`}</dd>
                </div>
                <div>
                  <dt>Origin</dt>
                  <dd>{originLabel(selected)}</dd>
                </div>
              </dl>

              <div className="rt-section">
                <h3>Effects</h3>
                {selected.effects.length === 0 ? (
                  <p className="rt-muted">This stage has no passive modifiers.</p>
                ) : (
                  <ul className="rt-effects">
                    {selected.effects.map((effect, i) => (
                      <li key={`${effect.type}-${effect.domain}-${i}`}>{effectText(effect)}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rt-section">
                <h3>Prerequisites</h3>
                {(selected.prerequisites ?? []).length === 0 ? (
                  <p className="rt-muted">None — this branch starts at the hub.</p>
                ) : (
                  <ul className="rt-prereqs">
                    {(selected.prerequisites ?? []).map((id) => {
                      const p = stageById.get(id);
                      const unlocked = profile.unlockedResearch.includes(id);
                      return (
                        <li key={id}>
                          <button type="button" className={`rt-prereq ${unlocked ? 'ok' : 'missing'}`} onClick={() => focusStage(id)} disabled={!p}>
                            <span aria-hidden="true">{unlocked ? '✓' : p ? '·' : '!'}</span>
                            <span>{p?.name ?? id}</span>
                            <em>{unlocked ? 'Unlocked' : p ? `${p.cost} RP` : 'Missing'}</em>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {selectedState.state === 'unlocked' ? (
                <div className="rt-unlocked-note" role="status">
                  <IconCheck size={16} aria-hidden="true" /> Unlocked and active
                </div>
              ) : (
                <div className="rt-unlock-box">
                  <button
                    type="button"
                    className="rt-unlock-btn"
                    disabled={!unlockCheck.ok}
                    onClick={unlock}
                    title={unlockCheck.ok ? `Unlock ${selected.name}` : unlockCheck.reason}
                  >
                    {selectedState.state === 'unavailable' ? <IconWarning size={16} aria-hidden="true" /> : <IconLock size={16} aria-hidden="true" />}
                    {selectedState.state === 'unavailable'
                      ? 'Unavailable'
                      : `Unlock${selected.cost > 0 ? ` · ${selected.cost} RP` : ' · Free'}`}
                  </button>
                  {!unlockCheck.ok && <p className="rt-unlock-reason">{unlockCheck.reason}</p>}
                </div>
              )}

              {feedback && (
                <p className={`rt-feedback ${feedback.tone}`} role="status">
                  {feedback.text}
                </p>
              )}
            </>
          ) : (
            <p className="rt-muted">Select a research stage on the tree to inspect its cost, prerequisites and effects.</p>
          )}
        </aside>
      </div>
    </section>
  );
}
