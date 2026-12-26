import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { getModManager } from '../../Game/bootstrap';
import { coreRegistry } from '../../Game/Content/coreContent';
import { HUB_ID } from '../../Game/Progression/researchLayout';

export type ResearchNodeState = 'unlocked' | 'available' | 'locked' | 'unavailable';

export interface ResearchTreeNodeView {
  id: string;
  /** Root path this node belongs to; every path gets its own procedural colour. */
  branchId?: string;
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

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const NODE_R = 34;
const MIN_VIEW_ZOOM = 1;
const ABS_MAX_VIEW_ZOOM = 24;
const ZOOM_STEP = 1.28;
const CANVAS_PADDING = 0.94;
/** Target largest on-screen world scale (CSS px per world unit) for the 100% zoom level. */
const MAX_SCREEN_SCALE = 0.64;

interface BranchColor {
  hue: number;
  accent: string;
  bright: string;
  dim: string;
  /** Desaturated ring for an available-but-unpurchased node. */
  availableRing: string;
  /** Even dimmer ring for locked nodes. */
  lockedRing: string;
  soft: string;
  fillLocked: string;
  fillAvailable: string;
  fillUnlocked: string;
  pillLocked: string;
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Procedural path colours: every root path gets a deterministic hue spread by
 * the golden angle, with saturation/lightness nudged by a hash of its id.
 */
export function buildBranchPalette(nodes: ReadonlyArray<Pick<ResearchTreeNodeView, 'id' | 'branchId'>>): Map<string, BranchColor> {
  const branchIds = Array.from(new Set(nodes.map((n) => n.branchId ?? n.id))).sort();
  const baseHue = hashString('frontier-research-tree-v1') % 360;
  const palette = new Map<string, BranchColor>();
  branchIds.forEach((id, index) => {
    const jitter = (hashString(`${id}:hue`) % 17) - 8;
    const hue = (((baseHue + index * 137.508 + jitter) % 360) + 360) % 360;
    // Restrained, military-fantasy jewel tones: muted saturation and mid lightness fit the
    // dark olive/graphite game UI while every root path still gets a distinct hue.
    const sat = 42 + (hashString(`${id}:sat`) % 14);
    const lum = 56 + (hashString(`${id}:lum`) % 8);
    const h = Math.round(hue);
    palette.set(id, {
      hue,
      accent: `hsl(${h}, ${sat}%, ${lum}%)`,
      bright: `hsl(${h}, ${Math.min(70, sat + 10)}%, ${Math.min(70, lum + 10)}%)`,
      dim: `hsl(${h}, ${Math.max(22, sat - 16)}%, 42%)`,
      availableRing: `hsl(${h}, ${Math.max(18, Math.round(sat * 0.5))}%, 45%)`,
      lockedRing: `hsl(${h}, ${Math.max(12, Math.round(sat * 0.3))}%, 33%)`,
      soft: `hsla(${h}, ${sat}%, ${lum}%, 0.16)`,
      fillLocked: `hsla(${h}, ${Math.max(18, Math.round(sat * 0.5))}%, 11%, 0.94)`,
      fillAvailable: `hsla(${h}, ${Math.max(16, Math.round(sat * 0.45))}%, 12%, 0.95)`,
      fillUnlocked: `hsla(${h}, ${Math.round(sat * 0.9)}%, 21%, 0.97)`,
      pillLocked: `hsla(${h}, ${Math.max(16, Math.round(sat * 0.45))}%, 11%, 0.95)`,
    });
  });
  return palette;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function viewportFitScale(rect: Rect, width: number, height: number): number {
  const w = Math.max(1, rect.x1 - rect.x0);
  const h = Math.max(1, rect.y1 - rect.y0);
  return Math.max(0.0001, Math.min(width / w, height / h) * CANVAS_PADDING);
}

function clampView(
  view: { zoom: number; panX: number; panY: number },
  rect: Rect,
  width: number,
  height: number,
  minZoom = MIN_VIEW_ZOOM,
  maxZoom = ABS_MAX_VIEW_ZOOM,
): { zoom: number; panX: number; panY: number } {
  const zoom = clamp(view.zoom, minZoom, maxZoom);
  const fit = viewportFitScale(rect, width, height);
  const visW = width / (fit * zoom);
  const visH = height / (fit * zoom);
  const contentW = rect.x1 - rect.x0;
  const contentH = rect.y1 - rect.y0;
  const slackX = Math.max(0, (contentW - visW) / 2);
  const slackY = Math.max(0, (contentH - visH) / 2);
  return { zoom, panX: clamp(view.panX, -slackX, slackX), panY: clamp(view.panY, -slackY, slackY) };
}

function clampText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const GLYPHS: Record<string, string> = {
  command: '✦', tower: '▲', crosshair: '◎', rate: '»', pierce: '➤', projectile: '➹', wall: '▦',
  trap: '✸', crystal: '◆', aircraft: '✈', terrain: '⛰', environment: '✧', flame: '♨', cryo: '❄',
  flask: '⚗', research: '⚗', shield: '⬢', radiation: '☢', saw: '✹', wind: '➤', gate: 'ϟ',
  void: '◉', portal: '◈', upgrades: '✦', firepower: '⚔', logistics: '⛁',
};

function glyphFor(icon: string): string {
  return GLYPHS[icon] ?? GLYPHS[icon.toLowerCase()] ?? (icon.length <= 2 ? icon : '✦');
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
    return () => { cancelled = true; };
  }, [stages]);
  return urls;
}

function glyphMark(icon: string): ReactNode {
  const key = icon.toLowerCase().replace(/^core:/, '');
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.1, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (key) {
    case 'command':
    case 'upgrades':
      return <path {...common} fill="currentColor" fillOpacity={0.16} d="M0 -12 L3.1 -4.1 L11.6 -4 L4.9 1.3 L7.1 9.6 L0 4.9 L-7.1 9.6 L-4.9 1.3 L-11.6 -4 L-3.1 -4.1 Z" />;
    case 'tower':
      return <g {...common}>
        <path d="M-8.5 11 L-5.4 -3 H5.4 L8.5 11 Z" />
        <path d="M-4.2 -8 H4.2 L5.2 -3 H-5.2 Z" />
        <path d="M-2.8 11 V3.5 H2.8 V11" />
        <circle cx="0" cy="-9.8" r="1.6" fill="currentColor" stroke="none" />
      </g>;
    case 'crosshair':
      return <g {...common}>
        <circle r="7.8" />
        <path d="M0 -12.5 V-4.5 M0 4.5 V12.5 M-12.5 0 H-4.5 M4.5 0 H12.5" />
        <circle r="1.9" fill="currentColor" stroke="none" />
      </g>;
    case 'rate':
      return <g {...common}><path d="M-10 -7 L-2 0 L-10 7" /><path d="M-1 -7 L7 0 L-1 7" /></g>;
    case 'pierce':
      return <g {...common}><path d="M-11 0 H8.5" /><path d="M3 -5 L9 0 L3 5" /><path d="M-11 -7 V7" /></g>;
    case 'projectile':
      return <g {...common}><path d="M-8.5 8.5 L5.5 -5.5" /><path d="M1.5 -10 H10 V-1.5" /><circle cx="-8.2" cy="8.2" r="2" fill="currentColor" stroke="none" /></g>;
    case 'trap':
      return <g {...common}><path d="M0 -11.5 L3 -2.5 L11.5 0 L3 3 L0 11.5 L-3 3 L-11.5 0 L-3 -2.5 Z" /><circle r="1.8" fill="currentColor" stroke="none" /></g>;
    case 'wall':
      return <g {...common}><rect x="-10" y="-7" width="20" height="14" rx="1.5" /><path d="M-10 0 H10 M-3.5 -7 V0 M3.5 -7 V0 M0 0 V7 M-6.5 0 V7 M6.5 0 V7" /></g>;
    case 'crystal':
      return <g {...common}><path d="M0 -12 L8.5 -3 L6 10 L-6 10 L-8.5 -3 Z" /><path d="M-8.5 -3 H8.5 M0 -12 V10 M-3.5 10 L-5 -3 M3.5 10 L5 -3" /></g>;
    case 'aircraft':
      return <path {...common} fill="currentColor" fillOpacity={0.16} d="M0 -12 L3.2 -3 L12 2 V4.8 L3 2.2 L2 9 L5 11 V12 L0 10 L-5 12 V11 L-2 9 L-3 2.2 L-12 4.8 V2 L-3.2 -3 Z" />;
    case 'terrain':
      return <g {...common}><path d="M-12 9 L-4 -5 L1 3 L5 -4 L12 9 Z" /><path d="M-4 -5 L-1.2 -0.8 L1 3" /></g>;
    case 'environment':
      return <g {...common}><path d="M-9 9 C-4 -9 8 -10 10 -10 C10 -1 5 9 -9 9 Z" /><path d="M-9 9 L4 -3" /></g>;
    case 'flask':
    case 'research':
      return <g {...common}><path d="M-4 -11 H4 M-2 -11 V-3 L-9 9 A1.4 1.4 0 0 0 -7.8 11 H7.8 A1.4 1.4 0 0 0 9 9 L2 -3 V-11" /><path d="M-5 5 H5" /></g>;
    case 'flame':
      return <path {...common} fill="currentColor" fillOpacity={0.16} d="M0 -12 C6 -5 9 -1 6 6 C4 11 -4 11 -6 6 C-8 2 -5 -2 -3 -5 C-2 -2 0 -1 1 -3 C2 -6 1 -9 0 -12 Z" />;
    case 'cryo':
      return <g {...common}><path d="M0 -12 V12 M-10.4 -6 L10.4 6 M-10.4 6 L10.4 -6" /><path d="M-3 -9 L0 -6 L3 -9 M-3 9 L0 6 L3 9 M-8 -2.4 L-4.2 -1.3 L-5.3 -5 M8 2.4 L4.2 1.3 L5.3 5 M-8 2.4 L-4.2 1.3 L-5.3 5 M8 -2.4 L4.2 -1.3 L5.3 -5" /></g>;
    case 'shield':
      return <g {...common}><path d="M0 -12 L10 -8 V1 C10 6 5 10 0 12 C-5 10 -10 6 -10 1 V-8 Z" /><path d="M-3.5 0 L-0.8 2.8 L4 -2.5" /></g>;
    case 'radiation':
      return <g {...common}><circle r="2" fill="currentColor" stroke="none" /><path d="M0 -10.5 L4.5 -2.8 H-4.5 Z" fill="currentColor" fillOpacity={0.25} /><path d="M-9.2 6.2 L-1.6 3.4 L-5.4 -0.2 Z" fill="currentColor" fillOpacity={0.25} /><path d="M9.2 6.2 L1.6 3.4 L5.4 -0.2 Z" fill="currentColor" fillOpacity={0.25} /></g>;
    case 'saw':
      return <g {...common}><path d="M0 -11.5 L3.1 -6.3 L9.1 -6.3 L8.1 -1.2 L12 3 L8.2 7.2 L6.2 11.4 L1 8.2 L-1 8.2 L-6.2 11.4 L-8.2 7.2 L-12 3 L-8.1 -1.2 L-9.1 -6.3 L-3.1 -6.3 Z" /><circle r="2.7" /></g>;
    case 'wind':
      return <g {...common}><path d="M-11 -5 H4 A3.5 3.5 0 1 0 0.5 -8.5" /><path d="M-11 0 H8 A3.5 3.5 0 1 1 4.5 3.5" /><path d="M-8 5 H0 A2.5 2.5 0 1 1 -2.5 7.5" /></g>;
    case 'gate':
    case 'portal':
      return <g {...common}><path d="M-8 11 V-1 A8 8 0 0 1 8 -1 V11" /><path d="M-4 11 V0 A4 4 0 0 1 4 0 V11" /><path d="M0 -11 V-6" /></g>;
    case 'void':
      return <g {...common}><circle r="8" /><circle r="2.5" fill="currentColor" stroke="none" /><path d="M-12 0 C-8 -7 8 -7 12 0" /></g>;
    case 'firepower':
      return <g {...common}><path d="M-9.5 9.5 L7.5 -7.5 M-9.5 -9.5 L7.5 7.5" /><path d="M2.5 -9.5 H9.5 V-2.5 M-2.5 9.5 H-9.5 V2.5" /></g>;
    case 'logistics':
      return <g {...common}><path d="M-10 -4 L0 -9 L10 -4 V7 L0 11 L-10 7 Z" /><path d="M-10 -4 L0 1 L10 -4 M0 1 V11" /></g>;
    default:
      return null;
  }
}

function NodeGlyph({ icon, iconUrl }: { icon: string; iconUrl?: string }) {
  if (iconUrl) return <image href={iconUrl} x={-17} y={-17} width={34} height={34} preserveAspectRatio="xMidYMid meet" />;
  const mark = glyphMark(icon);
  if (mark) return <g className="rtv-glyph-icon" aria-hidden="true">{mark}</g>;
  return <text y={7} textAnchor="middle" className="rtv-node-glyph-text" aria-hidden="true">{glyphFor(icon)}</text>;
}

function LockGlyph({ y = 0 }: { y?: number }) {
  return (
    <g transform={`translate(0 ${y})`} className="rtv-lock-glyph" aria-hidden="true">
      <rect x={-7} y={-1.5} width={14} height={11} rx={2.4} />
      <path d="M -4 -1.5 V -5 A 4 4 0 0 1 4 -5 V -1.5" fill="none" strokeWidth={2.2} strokeLinecap="round" />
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
  const [category, setCategory] = useState<string>('all');
  const [view, setView] = useState({ zoom: 1, panX: 0, panY: 0 });
  const [canvasSize, setCanvasSize] = useState({ w: 960, h: 620 });
  const [canvasMeasured, setCanvasMeasured] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [compactLayout, setCompactLayout] = useState(false);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const suppressClickRef = useRef(false);
  const dragRef = useRef<{ id: number; startX: number; startY: number; panX: number; panY: number; moved: boolean } | null>(null);
  const lastTapRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const palette = useMemo(() => buildBranchPalette(nodes), [nodes]);
  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const fallbackColor = useMemo<BranchColor>(() => ({
    hue: 84,
    accent: '#a4bd70',
    bright: '#d7e6b0',
    dim: '#56683e',
    availableRing: '#6b7a5f',
    lockedRing: '#465041',
    soft: 'rgba(164, 189, 112, 0.16)',
    fillLocked: 'rgba(18, 25, 16, 0.94)',
    fillAvailable: 'rgba(20, 28, 18, 0.95)',
    fillUnlocked: 'rgba(38, 54, 28, 0.97)',
    pillLocked: 'rgba(12, 18, 11, 0.95)',
  }), []);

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
  const selected = selectedId ? nodeById.get(selectedId) ?? null : null;
  const selectedColor = selected ? palette.get(selected.branchId ?? selected.id) ?? fallbackColor : fallbackColor;

  const boundsFor = (list: ResearchTreeNodeView[]): Rect => {
    let x0 = -128;
    let x1 = 128;
    let y0 = -122;
    let y1 = 142;
    for (const n of list) {
      x0 = Math.min(x0, n.x - 92);
      x1 = Math.max(x1, n.x + 92);
      y0 = Math.min(y0, n.y - 84);
      y1 = Math.max(y1, n.y + 112);
    }
    if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(y0) || !Number.isFinite(y1)) {
      return { x0: -320, y0: -280, x1: 320, y1: 300 };
    }
    return { x0, y0, x1, y1 };
  };

  const contentRect = useMemo<Rect>(() => boundsFor(visibleNodes.length > 0 ? visibleNodes : nodes), [visibleNodes, nodes]);
  const contentCenter = useMemo(
    () => ({ x: (contentRect.x0 + contentRect.x1) / 2, y: (contentRect.y0 + contentRect.y1) / 2 }),
    [contentRect],
  );
  const fitScale = viewportFitScale(contentRect, canvasSize.w, canvasSize.h);
  // 100% zoom means a consistently readable node size on every viewport (not a tiny fit of the
  // whole graph). On tall mobile canvases this targets the hub + initial ring height, letting the
  // ring spread horizontally with panning; zooming out goes down to the full-tree fit (Fit button).
  const maxScreenScale = useMemo(() => {
    const roots = nodes.filter((n) => (n.branchId ?? n.id) === n.id);
    const rootMaxY = (roots.length > 0 ? roots : nodes).reduce((max, n) => Math.max(max, Math.abs(n.y)), 0) + NODE_R + 22;
    const heightFit = (canvasSize.h / Math.max(1, rootMaxY * 2)) * 0.94;
    return clamp(Math.min(MAX_SCREEN_SCALE, heightFit), 0.22, MAX_SCREEN_SCALE);
  }, [nodes, canvasSize.h]);
  const maxViewZoom = Math.max(1, maxScreenScale / Math.max(0.0001, fitScale));
  const zoomPercent = Math.max(1, Math.round((view.zoom / maxViewZoom) * 100));
  const screenScale = fitScale * view.zoom;
  const detailVisible = screenScale >= 0.5;
  const visW = canvasSize.w / Math.max(0.0001, screenScale);
  const visH = canvasSize.h / Math.max(0.0001, screenScale);
  const centerX = contentCenter.x + view.panX;
  const centerY = contentCenter.y + view.panY;
  const viewBox = `${(centerX - visW / 2).toFixed(2)} ${(centerY - visH / 2).toFixed(2)} ${visW.toFixed(2)} ${visH.toFixed(2)}`;

  // Measure the canvas before applying the initial framing so the default focus matches the real viewport.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = (): void => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(240, Math.round(rect.width));
      const h = Math.max(220, Math.round(rect.height));
      setCanvasSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      if (rect.width > 0 && rect.height > 0) setCanvasMeasured(true);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Track compact/mobile layout so the detail panel becomes a tap-to-open bottom sheet.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 860px)');
    const update = (): void => setCompactLayout(query.matches);
    update();
    if (typeof query.addEventListener === 'function') query.addEventListener('change', update);
    else query.addListener?.(update);
    return () => {
      if (typeof query.removeEventListener === 'function') query.removeEventListener('change', update);
      else query.removeListener?.(update);
    };
  }, []);

  // Keep the viewport in bounds when the category, tree tab or canvas size changes.
  useEffect(() => {
    setView((current) => clampView(current, contentRect, canvasSize.w, canvasSize.h, MIN_VIEW_ZOOM, maxViewZoom));
  }, [contentRect, canvasSize.w, canvasSize.h, maxViewZoom]);

  useEffect(() => {
    if (!canvasMeasured) return;
    if (category === 'all') {
      setView(clampView(
        { zoom: maxViewZoom, panX: -contentCenter.x, panY: -contentCenter.y },
        contentRect,
        canvasSize.w,
        canvasSize.h,
        MIN_VIEW_ZOOM,
        maxViewZoom,
      ));
    } else {
      const focus = selectedId ? visibleNodes.find((n) => n.id === selectedId) ?? null : null;
      const baseCx = contentCenter.x;
      const baseCy = contentCenter.y;
      const targetCx = focus ? focus.x : baseCx;
      const targetCy = focus ? focus.y : baseCy;
      setView(clampView(
        { zoom: maxViewZoom, panX: targetCx - baseCx, panY: targetCy - baseCy },
        contentRect,
        canvasSize.w,
        canvasSize.h,
        MIN_VIEW_ZOOM,
        maxViewZoom,
      ));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, treeKey, canvasMeasured]);

  useEffect(() => {
    if (!compactLayout) setDetailSheetOpen(false);
  }, [compactLayout]);

  const visibleEdges = useMemo(
    () => edges.filter((e) => (e.from === HUB_ID || visibleSet.has(e.from)) && visibleSet.has(e.to)),
    [edges, visibleSet],
  );

  // In overview mode (many nodes, zoomed out) a fixed-size DOM callout keeps the selected
  // node's name readable without scaling tiny SVG text.
  const selectedCallout = useMemo(() => {
    if (!selected || !visibleSet.has(selected.id) || detailVisible) return null;
    const x = ((selected.x - (centerX - visW / 2)) / visW) * 100;
    const y = ((selected.y - (centerY - visH / 2)) / visH) * 100;
    if (x < 1 || x > 99 || y < 1 || y > 99) return null;
    return { x, y, color: selectedColor.accent };
  }, [selected, visibleSet, detailVisible, centerX, centerY, visW, visH, selectedColor]);

  const zoomAt = (clientX: number, clientY: number, targetZoom: number): void => {
    const el = wrapRef.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const current = viewRef.current;
    const rect = contentRect;
    const fit = viewportFitScale(rect, canvasSize.w, canvasSize.h);
    const cx = (rect.x0 + rect.x1) / 2 + current.panX;
    const cy = (rect.y0 + rect.y1) / 2 + current.panY;
    const curW = canvasSize.w / (fit * current.zoom);
    const curH = canvasSize.h / (fit * current.zoom);
    const rx = clamp((clientX - bounds.left) / bounds.width, 0, 1);
    const ry = clamp((clientY - bounds.top) / bounds.height, 0, 1);
    const worldX = cx + (rx - 0.5) * curW;
    const worldY = cy + (ry - 0.5) * curH;
    const zoom = clamp(targetZoom, MIN_VIEW_ZOOM, maxViewZoom);
    const nextW = canvasSize.w / (fit * zoom);
    const nextH = canvasSize.h / (fit * zoom);
    const nextCx = worldX - (rx - 0.5) * nextW;
    const nextCy = worldY - (ry - 0.5) * nextH;
    const contentCx = (rect.x0 + rect.x1) / 2;
    const contentCy = (rect.y0 + rect.y1) / 2;
    setView(clampView(
      { zoom, panX: nextCx - contentCx, panY: nextCy - contentCy },
      rect,
      canvasSize.w,
      canvasSize.h,
      MIN_VIEW_ZOOM,
      maxViewZoom,
    ));
  };
  const zoomAtRef = useRef(zoomAt);
  zoomAtRef.current = zoomAt;
  const viewEnvRef = useRef({ contentRect, canvasSize, maxViewZoom });
  viewEnvRef.current = { contentRect, canvasSize, maxViewZoom };

  // Non-passive wheel zoom anchored at the pointer.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0016);
      const current = viewRef.current;
      zoomAtRef.current(event.clientX, event.clientY, current.zoom * factor);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const zoomBy = (factor: number): void => {
    const el = wrapRef.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    zoomAt(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, viewRef.current.zoom * factor);
  };

  const resetFit = (): void => {
    setView({ zoom: 1, panX: 0, panY: 0 });
  };

  const focusNode = (id: string, targetZoom = maxViewZoom): void => {
    const node = nodeById.get(id);
    if (!node) return;
    const el = wrapRef.current;
    const rect = contentRect;
    const zoom = clamp(targetZoom, MIN_VIEW_ZOOM, maxViewZoom);
    const contentCx = (rect.x0 + rect.x1) / 2;
    const contentCy = (rect.y0 + rect.y1) / 2;
    // Centre the node but keep it slightly above the middle so the detail card/edge context stays visible.
    setView(clampView(
      { zoom, panX: node.x - contentCx, panY: node.y - contentCy + 24 },
      rect,
      canvasSize.w,
      canvasSize.h,
      MIN_VIEW_ZOOM,
      maxViewZoom,
    ));
    if (el) el.focus({ preventScroll: true });
  };

  const selectCategory = (id: string): void => {
    setCategory(id);
    setDetailSheetOpen(false);
    if (id === 'all') {
      const current = selectedId ? nodeById.get(selectedId) : null;
      const currentOnInitialRing = Boolean(current && (current.branchId ?? current.id) === current.id);
      if (!currentOnInitialRing) {
        const roots = nodes.filter((n) => (n.branchId ?? n.id) === n.id);
        const preferred = roots.find((n) => n.state === 'available') ?? roots.find((n) => n.state === 'unlocked') ?? roots[0] ?? nodes[0];
        if (preferred) onSelect(preferred.id);
      }
      return;
    }
    const list = nodes.filter((n) => n.category === id);
    if (!selectedId || !list.some((n) => n.id === selectedId)) {
      const preferred = list.find((n) => n.state === 'available') ?? list.find((n) => n.state === 'unlocked') ?? list[0];
      if (preferred) onSelect(preferred.id);
    }
  };

  const openDetailForSelection = (): void => {
    if (compactLayout) setDetailSheetOpen(true);
  };

  const handlePointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === 'touch') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    lastPointerTypeRef.current = event.pointerType;
    suppressClickRef.current = false;
    dragRef.current = {
      id: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      panX: viewRef.current.panX,
      panY: viewRef.current.panY,
      moved: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === 'touch') return;
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const el = wrapRef.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > 4) {
      drag.moved = true;
      setDragging(true);
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* older browsers */ }
    }
    if (!drag.moved) return;
    const fit = viewportFitScale(contentRect, canvasSize.w, canvasSize.h);
    const widthWorld = canvasSize.w / (fit * viewRef.current.zoom);
    const heightWorld = canvasSize.h / (fit * viewRef.current.zoom);
    const panX = drag.panX - dx * (widthWorld / bounds.width);
    const panY = drag.panY - dy * (heightWorld / bounds.height);
    setView(clampView(
      { zoom: viewRef.current.zoom, panX, panY },
      contentRect,
      canvasSize.w,
      canvasSize.h,
      MIN_VIEW_ZOOM,
      maxViewZoom,
    ));
  };

  const endPointer = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === 'touch') return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    } catch { /* ignore */ }
    const drag = dragRef.current;
    if (drag && drag.id === event.pointerId) {
      if (drag.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
      }
      dragRef.current = null;
      setDragging(false);
    }
  };

  // Native touch gestures (pan, pinch zoom, double-tap zoom/fit): handled directly with
  // non-passive listeners so zooming works reliably on iOS Safari and Android as well.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    type Gesture = {
      mode: 'pan' | 'pinch';
      startX: number;
      startY: number;
      startTime: number;
      moved: boolean;
      basePanX: number;
      basePanY: number;
      pinchDist: number;
      pinchZoom: number;
      pinchMidX: number;
      pinchMidY: number;
    };
    let gesture: Gesture | null = null;
    const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    const startPan = (touch: Touch): void => {
      const current = viewRef.current;
      gesture = {
        mode: 'pan',
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: nowMs(),
        moved: false,
        basePanX: current.panX,
        basePanY: current.panY,
        pinchDist: 1,
        pinchZoom: current.zoom,
        pinchMidX: touch.clientX,
        pinchMidY: touch.clientY,
      };
    };

    const startPinch = (touches: TouchList): void => {
      const a = touches[0];
      const b = touches[1];
      const current = viewRef.current;
      gesture = {
        mode: 'pinch',
        startX: (a.clientX + b.clientX) / 2,
        startY: (a.clientY + b.clientY) / 2,
        startTime: nowMs(),
        moved: true,
        basePanX: current.panX,
        basePanY: current.panY,
        pinchDist: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
        pinchZoom: current.zoom,
        pinchMidX: (a.clientX + b.clientX) / 2,
        pinchMidY: (a.clientY + b.clientY) / 2,
      };
    };

    const onTouchStart = (event: TouchEvent): void => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === 'function' && target.closest('.rtv-canvas-zoom')) return;
      lastPointerTypeRef.current = 'touch';
      if (event.touches.length >= 2) {
        event.preventDefault();
        startPinch(event.touches);
        setDragging(true);
      } else if (event.touches.length === 1) {
        startPan(event.touches[0]);
      }
    };

    const onTouchMove = (event: TouchEvent): void => {
      if (!gesture) return;
      const env = viewEnvRef.current;
      const bounds = el.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      const fit = viewportFitScale(env.contentRect, env.canvasSize.w, env.canvasSize.h);
      if (event.touches.length >= 2) {
        event.preventDefault();
        if (gesture.mode !== 'pinch') {
          startPinch(event.touches);
          return;
        }
        const a = event.touches[0];
        const b = event.touches[1];
        const dist = Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY));
        const midX = (a.clientX + b.clientX) / 2;
        const midY = (a.clientY + b.clientY) / 2;
        const zoom = clamp(gesture.pinchZoom * (dist / gesture.pinchDist), MIN_VIEW_ZOOM, env.maxViewZoom);
        const baseW = env.canvasSize.w / (fit * gesture.pinchZoom);
        const baseH = env.canvasSize.h / (fit * gesture.pinchZoom);
        const panX = gesture.basePanX + (midX - gesture.pinchMidX) * (baseW / bounds.width);
        const panY = gesture.basePanY + (midY - gesture.pinchMidY) * (baseH / bounds.height);
        suppressClickRef.current = true;
        setView(clampView(
          { zoom, panX, panY },
          env.contentRect,
          env.canvasSize.w,
          env.canvasSize.h,
          MIN_VIEW_ZOOM,
          env.maxViewZoom,
        ));
        return;
      }
      if (event.touches.length === 1) {
        const touch = event.touches[0];
        if (gesture.mode === 'pinch') {
          startPan(touch);
          return;
        }
        const dx = touch.clientX - gesture.startX;
        const dy = touch.clientY - gesture.startY;
        if (!gesture.moved && Math.hypot(dx, dy) > 5) {
          gesture.moved = true;
          setDragging(true);
        }
        if (!gesture.moved) return;
        event.preventDefault();
        const widthWorld = env.canvasSize.w / (fit * viewRef.current.zoom);
        const heightWorld = env.canvasSize.h / (fit * viewRef.current.zoom);
        const panX = gesture.basePanX - dx * (widthWorld / bounds.width);
        const panY = gesture.basePanY - dy * (heightWorld / bounds.height);
        setView(clampView(
          { zoom: viewRef.current.zoom, panX, panY },
          env.contentRect,
          env.canvasSize.w,
          env.canvasSize.h,
          MIN_VIEW_ZOOM,
          env.maxViewZoom,
        ));
      }
    };

    const onTouchEnd = (event: TouchEvent): void => {
      if (!gesture) return;
      if (event.touches.length === 1) {
        startPan(event.touches[0]);
        return;
      }
      if (event.touches.length > 1) return;
      const g = gesture;
      gesture = null;
      setDragging(false);
      if (g.mode !== 'pan') return;
      if (g.moved) {
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        return;
      }
      const duration = nowMs() - g.startTime;
      if (duration > 350) return;
      const changed = event.changedTouches[0];
      const x = changed ? changed.clientX : g.startX;
      const y = changed ? changed.clientY : g.startY;
      const hit = typeof document !== 'undefined' ? document.elementFromPoint(x, y) : null;
      const onNode = Boolean(hit && typeof hit.closest === 'function' && hit.closest('.rtv-node'));
      if (onNode) {
        lastTapRef.current = null;
        return;
      }
      const now = nowMs();
      const last = lastTapRef.current;
      if (last && now - last.time < 350 && Math.hypot(x - last.x, y - last.y) < 34) {
        lastTapRef.current = null;
        suppressClickRef.current = true;
        window.setTimeout(() => { suppressClickRef.current = false; }, 0);
        const env = viewEnvRef.current;
        if (viewRef.current.zoom >= env.maxViewZoom * 0.94) resetFit();
        else zoomAtRef.current(x, y, env.maxViewZoom);
      } else {
        lastTapRef.current = { x, y, time: now };
      }
    };

    const onTouchCancel = (): void => {
      gesture = null;
      setDragging(false);
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchCancel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const edgePath = (from: { x: number; y: number }, to: { x: number; y: number }, fromHub: boolean): string => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy) || 1;
    const startPad = fromHub ? 70 : 40;
    const endPad = 40;
    const x1 = from.x + (dx / len) * startPad;
    const y1 = from.y + (dy / len) * startPad;
    const x2 = to.x - (dx / len) * endPad;
    const y2 = to.y - (dy / len) * endPad;
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };

  // Hub orbit dots only show path colours that actually have visible nodes (no empty/ghost colours).
  const paletteDots = useMemo(() => {
    const visibleBranches = Array.from(new Set(visibleNodes.map((n) => n.branchId ?? n.id))).sort();
    const entries = visibleBranches.map((id) => palette.get(id) ?? fallbackColor);
    return entries.map((color, index) => {
      const angle = (-90 + (index * 360) / Math.max(1, entries.length)) * (Math.PI / 180);
      return { color, cx: Math.cos(angle) * 65, cy: Math.sin(angle) * 65, index };
    });
  }, [palette, visibleNodes, fallbackColor]);

  return (
    <section
      className={`rtv-root ${compactLayout && detailSheetOpen ? 'detail-open' : ''}`}
      aria-label={`${title} skill tree`}
      data-tree-key={treeKey}
    >
      <div className="rtv-backdrop" aria-hidden="true" />
      <header className="rtv-top">
        <div className="rtv-brand">
          <span className="rtv-brand-mark" aria-hidden="true">✦</span>
          <div className="rtv-brand-copy">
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
            <button type="button" className="rtv-close" onClick={onClose} aria-label={`Close ${title}`}>✕</button>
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
            <div className="rtv-category-chips" role="tablist" aria-label="Research branches">
              <button
                type="button"
                role="tab"
                aria-selected={category === 'all'}
                className={`rtv-chip ${category === 'all' ? 'active' : ''}`}
                onClick={() => selectCategory('all')}
              >
                All paths <em>{nodes.length}</em>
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
            <div className="rtv-zoom" role="group" aria-label="Tree zoom and pan">
              <button type="button" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={view.zoom <= MIN_VIEW_ZOOM + 0.001} aria-label="Zoom out">−</button>
              <span className="rtv-zoom-value">{zoomPercent}%</span>
              <button type="button" onClick={() => zoomBy(ZOOM_STEP)} disabled={view.zoom >= maxViewZoom - 0.001} aria-label="Zoom in">+</button>
              <button type="button" className="rtv-fit-btn" onClick={resetFit} title="Fit the current tree to the canvas">Fit</button>
            </div>
          </div>

          {headerExtra}
          {banner}

          {nodes.length === 0 ? (
            <div className="rtv-empty" role="status">{emptyMessage ?? 'No research nodes are available.'}</div>
          ) : (
            <div
              ref={wrapRef}
              className={`rtv-canvas-wrap ${dragging ? 'is-dragging' : ''} ${detailVisible ? 'is-detail' : 'is-overview'}`}
            >
              <svg
                className="rtv-canvas"
                viewBox={viewBox}
                preserveAspectRatio="xMidYMid meet"
                role="application"
                aria-label={`${title} interactive skill tree. Drag to pan, scroll or use the zoom controls to zoom.`}
                tabIndex={-1}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={endPointer}
                onPointerCancel={endPointer}
                onDoubleClick={(event) => {
                  // Touch double-taps are handled in endPointer (zoom in / fit); ignore the synthetic dblclick.
                  if (lastPointerTypeRef.current === 'touch') return;
                  if ((event.target as Element).closest('.rtv-node')) return;
                  resetFit();
                }}
              >
                <defs>
                  <radialGradient id="rtv-hub-glow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#c9dda1" stopOpacity="0.22" />
                    <stop offset="48%" stopColor="#5f7a46" stopOpacity="0.1" />
                    <stop offset="100%" stopColor="#06111a" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="rtv-hub-core" cx="38%" cy="32%" r="80%">
                    <stop offset="0%" stopColor="#415632" />
                    <stop offset="62%" stopColor="#1a2618" />
                    <stop offset="100%" stopColor="#0a110a" />
                  </radialGradient>
                </defs>

                <g className="rtv-edges" aria-hidden="true">
                  {visibleEdges.map((e) => {
                    const to = nodeById.get(e.to);
                    if (!to) return null;
                    const from = e.from === HUB_ID ? { x: 0, y: 0 } : nodeById.get(e.from);
                    if (!from) return null;
                    const color = palette.get(to.branchId ?? to.id) ?? fallbackColor;
                    const colorCss = e.state === 'locked' || e.state === 'unavailable' ? color.dim : color.accent;
                    return (
                      <g key={`${e.from}->${e.to}`} className={`rtv-edge-group state-${e.state}`} style={{ color: colorCss }}>
                        <path d={edgePath(from, to, e.from === HUB_ID)} className="rtv-edge-halo" vectorEffect="non-scaling-stroke" />
                        <path d={edgePath(from, to, e.from === HUB_ID)} className={`rtv-edge state-${e.state} ${e.crossGroup ? 'cross' : ''}`} vectorEffect="non-scaling-stroke" />
                      </g>
                    );
                  })}
                </g>

                <g className="rtv-hub" transform="translate(0 0)">
                  <circle r={132} fill="url(#rtv-hub-glow)" />
                  <circle r={65} className="rtv-hub-orbit outer" />
                  <circle r={52} className="rtv-hub-orbit inner" />
                  {paletteDots.map((dot) => (
                    <circle key={dot.index} cx={dot.cx} cy={dot.cy} r={4.2} className="rtv-hub-branch-dot" style={{ fill: dot.color.accent, color: dot.color.accent }} />
                  ))}
                  <circle r={38} fill="url(#rtv-hub-core)" className="rtv-hub-core" />
                  <text y={6} textAnchor="middle" className="rtv-hub-glyph">✦</text>
                  <text y={82} textAnchor="middle" className="rtv-hub-label">CORE</text>
                </g>

                <g className="rtv-nodes">
                  {visibleNodes.map((n) => {
                    const color = palette.get(n.branchId ?? n.id) ?? fallbackColor;
                    const selectedNode = selectedId === n.id;
                    const locked = n.state === 'locked' || n.state === 'unavailable';
                    const labelVisible = detailVisible;
                    const costText = n.state === 'unlocked' ? '✓' : `${n.cost} ${n.costUnit}`;
                    const pillW = Math.max(46, costText.length * 6.3 + 16);
                    const shortName = clampText(n.name, 21);
                    const ringColor = n.state === 'unavailable'
                      ? '#9c6661'
                      : n.state === 'unlocked'
                        ? color.accent
                        : n.state === 'available'
                          ? color.availableRing
                          : color.lockedRing;
                    const glyphColor = n.state === 'unlocked' ? color.bright : color.availableRing;
                    const discFill = n.state === 'unlocked' ? color.fillUnlocked : n.state === 'available' ? color.fillAvailable : color.fillLocked;
                    const style = {
                      '--rtv-accent': color.accent,
                      '--rtv-accent-bright': color.bright,
                      '--rtv-node-ring': ringColor,
                      '--rtv-node-glyph': glyphColor,
                      color: ringColor,
                    } as CSSProperties;
                    return (
                      <g
                        key={n.id}
                        transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`}
                        className={`rtv-node state-${n.state} ${selectedNode ? 'selected' : ''}`}
                        style={style}
                        role="button"
                        tabIndex={0}
                        aria-label={`${n.name}, ${n.state}, ${n.cost} ${n.costUnit}`}
                        aria-pressed={selectedNode}
                        onClick={(event) => {
                          event.stopPropagation();
                          if (suppressClickRef.current) return;
                          onSelect(n.id);
                          openDetailForSelection();
                        }}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          focusNode(n.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            onSelect(n.id);
                            openDetailForSelection();
                          }
                        }}
                      >
                        <title>{n.name} — {costText}</title>
                        <circle r={46} className="rtv-node-hit" />
                        {selectedNode && <circle r={NODE_R + 12} className="rtv-node-select-ring" />}
                        <circle r={NODE_R} className="rtv-node-frame" />
                        <circle r={NODE_R - 5.5} className="rtv-node-disc" style={{ fill: discFill }} />
                        {locked ? <LockGlyph y={1} /> : <NodeGlyph icon={n.icon} iconUrl={n.iconUrl} />}
                        {n.state === 'unlocked' && (
                          <g className="rtv-owned-badge" transform="translate(25 -25)" aria-hidden="true">
                            <circle r={10} />
                            <path d="M -4.2 0.2 L -1.2 3.2 L 4.4 -3" />
                          </g>
                        )}
                        {labelVisible && (
                          <g className="rtv-cost-pill" transform="translate(0 48)">
                            <rect x={-pillW / 2} y={-10} width={pillW} height={20} rx={10} style={{ fill: locked ? color.pillLocked : 'rgba(6, 11, 7, 0.95)' }} />
                            <text y={4} textAnchor="middle">{costText}</text>
                          </g>
                        )}
                        {labelVisible && (
                          <text y={78} textAnchor="middle" className="rtv-node-name">{shortName}</text>
                        )}
                      </g>
                    );
                  })}
                </g>
              </svg>

              <div className="rtv-legend" aria-hidden="true">
                <span className="owned"><i />Owned</span>
                <span className="available"><i />Available</span>
                <span className="locked"><i />Locked</span>
              </div>
              <div className="rtv-canvas-zoom" role="group" aria-label="Tree zoom controls">
                <button
                  type="button"
                  onClick={() => zoomBy(1 / ZOOM_STEP)}
                  disabled={view.zoom <= MIN_VIEW_ZOOM + 0.001}
                  aria-label="Zoom out"
                >
                  −
                </button>
                <span>{zoomPercent}%</span>
                <button
                  type="button"
                  onClick={() => zoomBy(ZOOM_STEP)}
                  disabled={view.zoom >= maxViewZoom - 0.001}
                  aria-label="Zoom in"
                >
                  +
                </button>
                <button type="button" className="rtv-fit-btn" onClick={resetFit} aria-label="Fit tree to canvas">Fit</button>
              </div>
              {selectedCallout && selected && (
                <div
                  className="rtv-selected-callout"
                  aria-hidden="true"
                  style={{ left: `${selectedCallout.x}%`, top: `${selectedCallout.y}%`, '--rtv-callout': selectedCallout.color } as CSSProperties}
                >
                  <b>{selected.name}</b>
                  <span>{selected.state === 'unlocked' ? '✓ Researched' : `${selected.cost} ${selected.costUnit}`}</span>
                </div>
              )}
              {!detailVisible && (
                <div className="rtv-overview-hint" aria-hidden="true">
                  <span>Zoomed out</span> Drag to pan · scroll or pinch to zoom · tap a node for details
                </div>
              )}
              <div className="rtv-pan-hint" aria-hidden="true">Drag to pan · Scroll to zoom · Double-click empty space to fit</div>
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

        {compactLayout && detailSheetOpen && (
          <div className="rtv-detail-scrim" onClick={() => setDetailSheetOpen(false)} aria-hidden="true" />
        )}
        <aside className="rtv-detail" aria-label="Selected research details" style={{ '--rtv-detail-accent': selectedColor.accent, '--rtv-detail-bright': selectedColor.bright, '--rtv-detail-soft': selectedColor.soft } as CSSProperties}>
          {compactLayout && (
            <button type="button" className="rtv-detail-close" onClick={() => setDetailSheetOpen(false)} aria-label="Close research details">✕</button>
          )}
          {selected ? (
            <>
              <div className="rtv-detail-accent" aria-hidden="true" />
              <p className="rtv-detail-kicker">
                <i aria-hidden="true" />
                {selected.kindLabel ? `${selected.kindLabel} · ${selected.category}` : selected.category}
              </p>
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
                  <p className="rtv-muted">None — roots this path directly from the core.</p>
                ) : (
                  <ul className="rtv-prereqs">
                    {selected.prerequisites.map((p) => {
                      const pColor = palette.get(nodeById.get(p.id)?.branchId ?? p.id) ?? fallbackColor;
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            className={p.unlocked ? 'ok' : 'missing'}
                            onClick={() => { onSelect(p.id); focusNode(p.id); }}
                          >
                            <span className="rtv-prereq-dot" style={{ background: pColor.accent }} aria-hidden="true" />
                            <span className="rtv-prereq-state" aria-hidden="true">{p.unlocked ? '✓' : '·'}</span>
                            {p.name}
                          </button>
                        </li>
                      );
                    })}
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
                <div className="rtv-unlocked-note" role="status">
                  ✓ Unlocked and active{selected.kindLabel === 'Field Research' ? ' this game' : ''}
                </div>
              )}
              {feedback && (
                <p className={`rtv-feedback ${feedback.tone}`} role="status">{feedback.text}</p>
              )}
            </>
          ) : (
            <div className="rtv-detail-empty">
              <span aria-hidden="true">✦</span>
              <h2>Select a node</h2>
              <p>Choose a medallion on the tree to inspect its cost, effects and prerequisites.</p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
