import * as THREE from 'three';
import type { Enemy, FocusOrder, FrameId, SimEvent, SimStatus, Structure, TrapKind, WeaponId } from '../../sim/types';
import { ENEMIES, MINER_AGGRO_RANGE, WEAPONS } from '../../sim/content';
import { AMMUNITION, defenseStats, type DefenseType } from '../../sim/arsenal';
import { bossComponentWorldPos, type Simulation } from '../../sim/simulation';
import { CHUNK_SIZE, DEPLOY_REVEAL_RADIUS, RESOURCE_INFO, WORLD_PAN_LIMIT } from '../../sim/world';
import { createTextures, type SpriteTextures } from './textures';
import { MUTATION_DEFS } from '../../sim/mutations';
import { localId } from '../../Game/Content/ContentIdentifier';
import { renderProfile, type GameSettings, type RenderProfile } from '../../settings';

export type EntityTextureKind = 'turretHead' | 'turretBase' | 'enemy' | 'trap';

export interface GhostInfo {
  tool: 'wall' | 'turret' | 'airbase' | 'runway' | 'base' | 'roadway' | 'trap' | 'defense' | 'terrain' | 'teleporter' | 'receiver' | 'miner';
  x: number;
  y: number;
  w: number;
  h: number;
  valid: boolean;
  range: number;
  cx: number;
  cy: number;
  /** Preview artwork hints for the translucent ghost structure. */
  frameId?: FrameId;
  weaponId?: WeaponId;
  trap?: TrapKind;
  defenseType?: string;
  terrain?: 'water' | 'lava';
}

export interface RenderSelection {
  kind: 'enemy' | 'structure' | 'deposit' | 'obstacle';
  id: number | string;
  componentId?: string | null;
}

export interface RenderState {
  ghost: GhostInfo | null;
  selection: RenderSelection | null;
  focus: FocusOrder | null;
  warningHoverId: number | null;
}

interface StructureView {
  group: THREE.Group;
  kind: Structure['kind'];
  head?: THREE.Mesh;
  baseMat?: THREE.MeshBasicMaterial;
  headMat?: THREE.MeshBasicMaterial;
  warning?: THREE.Mesh;
  warningMat?: THREE.MeshBasicMaterial;
  /** Orange/red low-health caution triangle floating above a damaged structure. */
  lowHp?: THREE.Mesh;
  lowHpMat?: THREE.MeshBasicMaterial;
  /** 3×3 cluster of upgrade pips: rows = damage / rate / range, columns = level 1-3. */
  pipGroup?: THREE.Group;
  pips?: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; row: number; col: number; filled: boolean }[];
  pipBackingMat?: THREE.MeshBasicMaterial;
  frameId?: string;
  weaponId?: string;
  trapType?: string;
  /** Static defence visual extras. */
  bladeGroup?: THREE.Group;
  blades?: THREE.Mesh[];
  fieldRing?: THREE.Mesh;
  fieldMat?: THREE.MeshBasicMaterial;
  coreMesh?: THREE.Mesh;
  coreMat?: THREE.MeshBasicMaterial;
  extraMats?: THREE.MeshBasicMaterial[];
  /** Static defence extras. */
  defenseType?: DefenseType;
  spinMesh?: THREE.Mesh;
  spinMat?: THREE.MeshBasicMaterial;
  /** Second alternating arc sheet for Electrical Gate crackle. */
  spinMesh2?: THREE.Mesh;
  spinMat2?: THREE.MeshBasicMaterial;
  pulseRing?: THREE.Mesh;
  pulseRingMat?: THREE.MeshBasicMaterial;
  pulse?: number;
  mountBase?: THREE.Mesh;
  mountBaseMat?: THREE.MeshBasicMaterial;
  /** Animated turret feedback */
  muzzle?: THREE.Mesh;
  muzzleMat?: THREE.MeshBasicMaterial;
  halo?: THREE.Mesh;
  haloMat?: THREE.MeshBasicMaterial;
  recoil?: number;
  flash?: number;
}

const UPGRADE_ROW_COLORS = [0xffb547, 0x5fe3ff, 0x74e39a] as const;

interface EnemyView {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  hpBg: THREE.Mesh;
  hpFg: THREE.Mesh;
  hpMat: THREE.MeshBasicMaterial;
  comps: Map<string, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>;
  /** Additive glow halos representing active mutation immunities. */
  auras: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; id: string }>;
  lastHp: number;
  flash: number;
  displaySize: number;
  enemyType?: string;
}

interface BeamFx {
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  ttl: number;
  max: number;
  opacity: number;
}

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  ttl: number;
  max: number;
  from: number;
  to: number;
  opacity: number;
}

interface ParticleFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  ttl: number;
  max: number;
  size0: number;
  size1: number;
  drag: number;
  active: boolean;
}

interface ChunkGroundView {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  data: Uint8Array;
  tex: THREE.DataTexture;
  key: string;
  version: number;
  active: boolean;
}

interface DamageNumber {
  el: HTMLSpanElement;
  ttl: number;
  max: number;
  x: number;
  y: number;
  rise: number;
  drift: number;
  active: boolean;
}

const CAM_MIN_ZOOM = 0.3;
const CAM_MAX_ZOOM = 2.6;
const MAX_CHUNK_VIEWS = 48;
const ROCK_CAP = 1600;
const DEPOSIT_CAP = 600;

const GROUND_VERT = /* glsl */ `
  varying vec2 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xy;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GROUND_FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uData;
  uniform float uSize;
  uniform vec2 uOrigin;
  uniform float uTime;
  uniform float uLineWidth;
  uniform vec2 uExploreCenter;
  uniform float uExploreRadius;
  uniform float uHasBase;
  uniform vec2 uBaseWorld;
  varying vec2 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec3 biomeGround(int b) {
    if (b == 0) return vec3(0.050, 0.130, 0.100);
    if (b == 1) return vec3(0.200, 0.140, 0.070);
    if (b == 2) return vec3(0.120, 0.190, 0.260);
    if (b == 3) return vec3(0.130, 0.145, 0.175);
    if (b == 4) return vec3(0.125, 0.105, 0.090);
    if (b == 5) return vec3(0.085, 0.070, 0.078);
    return vec3(0.060, 0.105, 0.075);
  }

  vec3 biomeRough(int b) {
    if (b == 0) return vec3(0.100, 0.140, 0.085);
    if (b == 1) return vec3(0.300, 0.205, 0.100);
    if (b == 2) return vec3(0.085, 0.150, 0.230);
    if (b == 3) return vec3(0.080, 0.090, 0.115);
    if (b == 4) return vec3(0.190, 0.165, 0.140);
    if (b == 5) return vec3(0.140, 0.105, 0.095);
    return vec3(0.075, 0.070, 0.045);
  }

  vec3 biomeHazard(int b) {
    vec2 cell = floor(vWorld);
    if (b == 5) {
      float pulse = 0.72 + 0.28 * sin(uTime * 2.1 + hash21(cell) * 6.28);
      return mix(vec3(0.50, 0.09, 0.02), vec3(1.0, 0.52, 0.12), pulse);
    }
    float shimmer = 0.5 + 0.5 * sin(uTime * 1.2 + vWorld.x * 1.2 + vWorld.y * 0.8);
    return mix(vec3(0.018, 0.065, 0.085), vec3(0.055, 0.175, 0.165), shimmer * 0.55);
  }

  void main() {
    vec2 local = vWorld - uOrigin;
    vec2 lcell = clamp(floor(local), vec2(0.0), vec2(uSize - 1.0));
    vec2 cuv = (lcell + 0.5) / uSize;
    vec4 info = texture2D(uData, cuv);
    int biome = int(floor(info.r * 255.0 / 30.0 + 0.5));
    int terrain = int(floor(info.g * 255.0 / 85.0 + 0.5));
    float variant = floor(info.b * 255.0 / 80.0 + 0.5);
    float flags = info.a * 255.0;
    float hasObstacle = step(127.5, flags);
    float hasDeposit = step(63.5, flags);
    vec2 cell = floor(vWorld);
    vec2 f = fract(vWorld);
    float h = hash21(cell);
    float exploredX = step(abs(cell.x - uExploreCenter.x), uExploreRadius);
    float exploredY = step(abs(cell.y - uExploreCenter.y), uExploreRadius);
    float explored = exploredX * exploredY;
    float boundaryD = max(abs(cell.x - uExploreCenter.x), abs(cell.y - uExploreCenter.y));
    float edgeGlow = explored * step(uExploreRadius - 0.85, boundaryD);

    vec3 col = biomeGround(biome);
    if (terrain == 1) {
      col = biomeRough(biome);
      float ripple = sin(vWorld.x * 3.4 + vWorld.y * 2.6 + h * 6.28) * 0.016;
      col += vec3(ripple, ripple * 0.8, ripple * 0.6);
    } else if (terrain == 2) {
      col = biomeHazard(biome);
    }
    col *= 0.9 + variant * 0.045 + (h - 0.5) * 0.05;
    float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    col += smoothstep(0.085, 0.0, edge) * vec3(0.018, 0.028, 0.034);
    col *= 1.0 - hasObstacle * 0.32;
    col *= 1.0 - hasDeposit * 0.12;

    vec3 unexplored = vec3(0.020, 0.034, 0.050) + biomeGround(biome) * 0.10;
    unexplored *= 0.85 + 0.3 * h;
    vec3 outCol = mix(unexplored, col, explored);

    if (uHasBase > 0.5) {
      float db = length(vWorld - uBaseWorld);
      outCol += vec3(0.018, 0.075, 0.095) * exp(-db * db / 80.0) * explored;
    }

    // Grid lines drawn in global coordinates so they stay seamless across chunk boundaries.
    vec2 gf = abs(fract(vWorld) - 0.5);
    vec2 distLine = vec2(0.5) - gf;
    vec2 line = 1.0 - smoothstep(vec2(0.0), vec2(uLineWidth), distLine);
    float grid = max(line.x, line.y);
    // Softened tactical grid: half-opacity, muted lines so terrain and defences stay dominant.
    vec3 gridCol = mix(vec3(0.13, 0.21, 0.25), vec3(0.24, 0.40, 0.44), explored);
    float gridAlpha = mix(0.06, 0.085, explored);
    outCol = mix(outCol, gridCol, grid * gridAlpha);

    vec2 mv = fract(vWorld / 8.0);
    vec2 mdist = min(mv, 1.0 - mv) * 8.0;
    vec2 mline = 1.0 - smoothstep(vec2(0.0), vec2(uLineWidth * 1.9), mdist);
    float major = max(mline.x, mline.y);
    outCol = mix(outCol, vec3(0.25, 0.44, 0.49), major * mix(0.045, 0.075, explored));

    outCol += vec3(0.09, 0.50, 0.62) * edgeGlow * 0.55;
    gl_FragColor = vec4(outCol, 1.0);
  }
`;

function cellKeyFor(x: number, y: number): string {
  return `${x},${y}`;
}

function hashCell(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export class Renderer {
  readonly webgl: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.OrthographicCamera;
  readonly canvas: HTMLCanvasElement;
  private container: HTMLElement;
  private tex: SpriteTextures;
  /** Custom textures resolved from installed entity asset declarations (mods override procedural fallbacks). */
  private readonly customTextures = new Map<string, THREE.Texture>();
  /** Compact device profile (phones/tablets): lower pixel ratio, no MSAA, lighter effects, closer camera. */
  private readonly lite: boolean;
  private readonly pixelRatioCap: number;
  /** Live performance/quality profile, updated through applySettings without recreating the renderer. */
  private settings: GameSettings;
  private profile: RenderProfile;
  private enemySyncCounter = 0;

  // Camera (global world coordinates)
  camX = 0;
  camY = 0;
  camZoom = 1;
  private halfW = 16;
  private halfH = 11;
  private width = 1;
  private height = 1;
  private shake = 0;
  private resizeObserver: ResizeObserver;

  // Chunked ground pool
  private chunkViews: ChunkGroundView[] = [];
  private chunkViewByKey = new Map<string, ChunkGroundView>();

  // Instanced terrain props
  private rockMesh: THREE.InstancedMesh;
  private crystalMesh: THREE.InstancedMesh;
  private glowMesh: THREE.InstancedMesh;
  private lastPropKey = '';

  // Scene object caches
  private structureViews = new Map<number, StructureView>();
  private terrainViews = new Map<string, { type: 'water' | 'lava'; x: number; y: number; group: THREE.Group; edges: THREE.Mesh[]; glow?: THREE.Mesh; ambient?: THREE.Mesh; sheen?: THREE.Mesh }>();
  private terrainMats!: {
    water: THREE.MeshBasicMaterial;
    lava: THREE.MeshBasicMaterial;
    waterBank: THREE.MeshBasicMaterial;
    lavaBank: THREE.MeshBasicMaterial;
    /** Additive pulsing halo drawn over engineered lava cells. */
    lavaGlow: THREE.MeshBasicMaterial;
    /** Wide soft ambient glow that bleeds heat onto neighbouring ground around lava. */
    lavaAmbient: THREE.MeshBasicMaterial;
    /** Additive shimmer layer for engineered water cells. */
    waterSheen: THREE.MeshBasicMaterial;
    waterTex: THREE.CanvasTexture;
    waterSheenTex: THREE.CanvasTexture;
    lavaTex: THREE.CanvasTexture;
  };
  private enemyViews = new Map<number, EnemyView>();
  private emberAccumulator = 0;
  private aircraftViews = new Map<number, THREE.Mesh>();
  private projectileViews = new Map<number, { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();

  private plane = new THREE.PlaneGeometry(1, 1);
  private barGeo = new THREE.PlaneGeometry(1, 1);
  private hpBgMat = new THREE.MeshBasicMaterial({ color: 0x061018, transparent: true, opacity: 0.8, depthTest: false, depthWrite: false });
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  // Overlays
  private ghostCells: THREE.Mesh[] = [];
  private ghostMat: THREE.MeshBasicMaterial;
  private ghostRange: THREE.LineLoop;
  private ghostRangeMat: THREE.LineBasicMaterial;
  private ghostBase: THREE.Mesh;
  private ghostBaseMat: THREE.MeshBasicMaterial;
  private ghostPreviewBase: THREE.Mesh;
  private ghostPreviewBaseMat: THREE.MeshBasicMaterial;
  private ghostPreviewHead: THREE.Mesh;
  private ghostPreviewHeadMat: THREE.MeshBasicMaterial;
  private selectionRing: THREE.Mesh;
  private selectionMat: THREE.MeshBasicMaterial;
  /** Effective operating range drawn for the currently selected tower/structure. */
  private selectionRange: THREE.LineLoop;
  private selectionRangeMat: THREE.LineBasicMaterial;
  private selectionRangeFill: THREE.Mesh;
  private selectionRangeFillMat: THREE.MeshBasicMaterial;
  private focusRing: THREE.Mesh;
  private focusMat: THREE.MeshBasicMaterial;
  private compRing: THREE.Mesh;
  private compMat: THREE.MeshBasicMaterial;

  // Feedback overlays
  private damageLayer: HTMLDivElement;
  private damageNumbers: DamageNumber[] = [];
  private pendingDamage: Array<{ x: number; y: number; targetId: number; amount: number; kind: string; crit: boolean; isDot?: boolean }> = [];
  private damagePoolCursor = 0;
  private damageNumbersEnabled = true;
  private tooltipEl: HTMLDivElement;
  private tooltipKey = '';
  private tooltipTitle: HTMLElement;
  private tooltipDetail: HTMLElement;
  private tooltipSuggest: HTMLElement;

  // Effects
  private beams: BeamFx[] = [];
  private rings: RingFx[] = [];
  private ringPool: RingFx[] = [];
  private particles: ParticleFx[] = [];
  private particleCursor = 0;

  // Contact shadows (pooled, instanced) — enabled and scaled by the shadow quality setting.
  private shadowMesh: THREE.InstancedMesh;
  private shadowMat: THREE.MeshBasicMaterial;

  constructor(container: HTMLElement, settings: GameSettings) {
    this.container = container;
    this.settings = settings;
    this.profile = renderProfile(settings);
    this.tex = createTextures();
    this.terrainMats = this.createTerrainMaterials();
    // Phones get a lighter renderer profile: MSAA is expensive on mobile GPUs and 1.5× DPR is already crisp.
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    this.lite = coarse || Math.min(window.innerWidth, window.innerHeight) < 700;
    this.pixelRatioCap = this.lite ? 1.5 : 2;
    this.webgl = new THREE.WebGLRenderer({ antialias: !this.lite, alpha: false, powerPreference: 'high-performance' });
    this.webgl.setClearColor(0x040a10, 1);
    this.configureTextureQuality();
    this.webgl.setPixelRatio(this.effectivePixelRatio());
    this.canvas = this.webgl.domElement;
    this.canvas.style.display = 'block';
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.touchAction = 'none';
    this.canvas.style.outline = 'none';
    this.canvas.setAttribute('aria-label', 'FRONTIER battlefield grid');
    container.appendChild(this.canvas);

    // DOM overlay for damage numbers and warning tooltip.
    this.damageLayer = document.createElement('div');
    this.damageLayer.className = 'damage-layer';
    container.appendChild(this.damageLayer);
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'indicator-tip';
    this.tooltipEl.setAttribute('role', 'tooltip');
    this.tooltipTitle = document.createElement('strong');
    this.tooltipDetail = document.createElement('span');
    this.tooltipSuggest = document.createElement('em');
    this.tooltipEl.append(this.tooltipTitle, this.tooltipDetail, this.tooltipSuggest);
    container.appendChild(this.tooltipEl);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-this.halfW, this.halfW, this.halfH, -this.halfH, 0.1, 200);
    this.camera.position.set(this.camX, this.camY, 50);

    // Instanced terrain props (rebuilt when visible chunks / modifications change).
    this.rockMesh = new THREE.InstancedMesh(this.plane, new THREE.MeshBasicMaterial({ map: this.tex.rock, transparent: true, depthTest: false, depthWrite: false }), ROCK_CAP);
    this.crystalMesh = new THREE.InstancedMesh(this.plane, new THREE.MeshBasicMaterial({ map: this.tex.crystal, transparent: true, depthTest: false, depthWrite: false }), DEPOSIT_CAP);
    this.glowMesh = new THREE.InstancedMesh(
      this.plane,
      new THREE.MeshBasicMaterial({ map: this.tex.glow, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false }),
      DEPOSIT_CAP,
    );
    for (const [mesh, order] of [
      [this.rockMesh, 2],
      [this.crystalMesh, 3],
      [this.glowMesh, 3],
    ] as [THREE.InstancedMesh, number][]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      this.scene.add(mesh);
    }

    // Pooled contact shadows sit above the ground (0) and below props (2+) and structures (4+).
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.tex.glow,
      color: 0x000000,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.InstancedMesh(this.plane, this.shadowMat, 640);
    this.shadowMesh.count = 0;
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.renderOrder = 1;
    this.shadowMesh.visible = false;
    this.scene.add(this.shadowMesh);

    // Ghost overlays
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0x4dffc3, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });
    const ghostGeo = new THREE.PlaneGeometry(0.96, 0.96);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(ghostGeo, this.ghostMat);
      m.visible = false;
      m.renderOrder = 9;
      this.ghostCells.push(m);
      this.scene.add(m);
    }
    const rangePts: THREE.Vector3[] = [];
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      rangePts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    this.ghostRangeMat = new THREE.LineBasicMaterial({ color: 0x6fe7ff, transparent: true, opacity: 0.6, depthTest: false });
    this.ghostRange = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(rangePts), this.ghostRangeMat);
    this.ghostRange.visible = false;
    this.ghostRange.renderOrder = 9;
    this.scene.add(this.ghostRange);

    this.ghostBaseMat = new THREE.MeshBasicMaterial({ map: this.tex.base, transparent: true, opacity: 0.62, depthTest: false, depthWrite: false });
    this.ghostBase = new THREE.Mesh(this.plane, this.ghostBaseMat);
    this.ghostBase.visible = false;
    this.ghostBase.renderOrder = 9;
    this.scene.add(this.ghostBase);

    // Translucent preview of the actual tower / wall / trap being placed (moves with the ghost).
    this.ghostPreviewBaseMat = new THREE.MeshBasicMaterial({ map: this.tex.wall, transparent: true, opacity: 0.72, depthTest: false, depthWrite: false });
    this.ghostPreviewBase = new THREE.Mesh(this.plane, this.ghostPreviewBaseMat);
    this.ghostPreviewBase.visible = false;
    this.ghostPreviewBase.renderOrder = 8;
    this.scene.add(this.ghostPreviewBase);
    this.ghostPreviewHeadMat = new THREE.MeshBasicMaterial({ map: this.tex.turretHeads.autocannon, transparent: true, opacity: 0.72, depthTest: false, depthWrite: false });
    this.ghostPreviewHead = new THREE.Mesh(this.plane, this.ghostPreviewHeadMat);
    this.ghostPreviewHead.visible = false;
    this.ghostPreviewHead.renderOrder = 8;
    this.scene.add(this.ghostPreviewHead);

    // Selection, focus and component rings
    this.selectionMat = new THREE.MeshBasicMaterial({ color: 0x6fe7ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
    this.selectionRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.63, 48), this.selectionMat);
    this.selectionRing.visible = false;
    this.selectionRing.renderOrder = 9;
    this.scene.add(this.selectionRing);

    // Selected tower true-range overlay: crisp ring + faint area fill (drawn under structures).
    const selectedRangePts: THREE.Vector3[] = [];
    for (let i = 0; i < 128; i++) {
      const a = (i / 128) * Math.PI * 2;
      selectedRangePts.push(new THREE.Vector3(Math.cos(a), Math.sin(a), 0));
    }
    this.selectionRangeMat = new THREE.LineBasicMaterial({ color: 0x6fe7ff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthTest: false });
    this.selectionRange = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(selectedRangePts), this.selectionRangeMat);
    this.selectionRange.visible = false;
    this.selectionRange.renderOrder = 2;
    this.scene.add(this.selectionRange);
    this.selectionRangeFillMat = new THREE.MeshBasicMaterial({ color: 0x6fe7ff, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    this.selectionRangeFill = new THREE.Mesh(new THREE.CircleGeometry(1, 72), this.selectionRangeFillMat);
    this.selectionRangeFill.visible = false;
    this.selectionRangeFill.renderOrder = 1;
    this.scene.add(this.selectionRangeFill);

    this.focusMat = new THREE.MeshBasicMaterial({ color: 0xff5a66, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
    this.focusRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.72, 40), this.focusMat);
    this.focusRing.visible = false;
    this.focusRing.renderOrder = 9;
    this.scene.add(this.focusRing);

    this.compMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
    this.compRing = new THREE.Mesh(new THREE.RingGeometry(0.44, 0.52, 40), this.compMat);
    this.compRing.visible = false;
    this.compRing.renderOrder = 10;
    this.scene.add(this.compRing);

    // Particle pool
    for (let i = 0; i < 300; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.glow, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.visible = false;
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      this.particles.push({ mesh, mat, vx: 0, vy: 0, ttl: 0, max: 1, size0: 0.2, size1: 0, drag: 3, active: false });
    }

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  // -------------------------------------------------------------------------
  // Camera
  // -------------------------------------------------------------------------

  private effectivePixelRatio(): number {
    const capped = Math.min(window.devicePixelRatio || 1, this.pixelRatioCap);
    return Math.max(0.35, capped * this.profile.renderScale);
  }

  private configureTexture(tex: THREE.Texture): void {
    const quality = this.settings.textureQuality;
    if (quality === 'low') {
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    } else if (quality === 'medium') {
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = 1;
    } else {
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = Math.min(8, Math.max(4, this.webgl.capabilities.getMaxAnisotropy()));
    }
    tex.needsUpdate = true;
  }

  /** Applies texture filtering quality to every procedural and mod-supplied sprite texture. */
  private configureTextureQuality(): void {
    for (const tex of this.tex.all) this.configureTexture(tex);
    for (const tex of this.customTextures.values()) this.configureTexture(tex);
  }

  /** Applies live settings changes without rebuilding the WebGL context. */
  applySettings(next: GameSettings): void {
    const prev = this.settings;
    this.settings = next;
    this.profile = renderProfile(next);
    if (prev.textureQuality !== next.textureQuality) this.configureTextureQuality();
    if (prev.renderScale !== next.renderScale) this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.width = w;
    this.height = h;
    this.webgl.setPixelRatio(this.effectivePixelRatio());
    this.webgl.setSize(w, h, false);
    const aspect = w / h;
    // Portrait phones frame fewer cells so towers and enemies read clearly at arm's length.
    const viewHeight = this.lite && aspect < 0.85 ? 19.5 : aspect < 1 ? 24 : 22;
    this.halfH = viewHeight / 2;
    this.halfW = this.halfH * aspect;
    this.camera.left = -this.halfW;
    this.camera.right = this.halfW;
    this.camera.top = this.halfH;
    this.camera.bottom = -this.halfH;
    this.camera.updateProjectionMatrix();
    this.clampCamera();
  }

  clampCamera(): void {
    this.camX = Math.max(-WORLD_PAN_LIMIT, Math.min(WORLD_PAN_LIMIT, this.camX));
    this.camY = Math.max(-WORLD_PAN_LIMIT, Math.min(WORLD_PAN_LIMIT, this.camY));
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    return {
      x: this.camX + nx * (this.halfW / this.camZoom),
      y: this.camY + ny * (this.halfH / this.camZoom),
    };
  }

  /** Convert a world position to container-relative CSS pixels. */
  worldToClient(wx: number, wy: number): { x: number; y: number } {
    const nx = ((wx - this.camX) * this.camZoom) / this.halfW;
    const ny = ((wy - this.camY) * this.camZoom) / this.halfH;
    return { x: (nx * 0.5 + 0.5) * this.width, y: (0.5 - ny * 0.5) * this.height };
  }

  panByScreen(dxPx: number, dyPx: number): void {
    const ux = (this.halfW * 2) / this.camZoom / this.width;
    const uy = (this.halfH * 2) / this.camZoom / this.height;
    this.camX -= dxPx * ux;
    this.camY += dyPx * uy;
    this.clampCamera();
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const before = this.screenToWorld(clientX, clientY);
    const next = Math.max(CAM_MIN_ZOOM, Math.min(CAM_MAX_ZOOM, this.camZoom * factor));
    this.camZoom = next;
    this.camX = before.x - nx * (this.halfW / next);
    this.camY = before.y - ny * (this.halfH / next);
    this.clampCamera();
  }

  cameraState(): { x: number; y: number; zoom: number } {
    return { x: this.camX, y: this.camY, zoom: this.camZoom };
  }

  setCameraState(x: number, y: number, zoom: number): void {
    this.camZoom = Math.max(CAM_MIN_ZOOM, Math.min(CAM_MAX_ZOOM, zoom));
    this.camX = x;
    this.camY = y;
    this.clampCamera();
  }

  invalidate(): void {
    this.lastPropKey = '';
  }

  setDamageNumbers(enabled: boolean): void {
    this.damageNumbersEnabled = enabled;
    if (!enabled) {
      for (const n of this.damageNumbers) {
        n.active = false;
        n.el.style.display = 'none';
      }
      this.pendingDamage.length = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Picking
  // -------------------------------------------------------------------------

  pick(worldX: number, worldY: number, sim: Simulation, ignoreEnemies = false): RenderSelection | null {
    if (!ignoreEnemies) {
      for (const e of sim.enemies.values()) {
        if (!e.alive) continue;
        if (e.boss) {
          for (const c of e.boss.components) {
            if (c.destroyed) continue;
            const def = sim.componentDef(e, c.id);
            if (!def) continue;
            const pos = bossComponentWorldPos(e, c.id);
            if (!pos) continue;
            if (Math.hypot(pos.x - worldX, pos.y - worldY) <= Math.max(0.42, def.radius * 1.15)) {
              return { kind: 'enemy', id: e.id, componentId: c.id };
            }
          }
        }
        const radius = Math.max(0.42, e.size * 0.68);
        if (Math.hypot(e.x - worldX, e.y - worldY) <= radius) return { kind: 'enemy', id: e.id };
      }
    }
    const cx = Math.floor(worldX);
    const cy = Math.floor(worldY);
    const s = sim.structureAtCell(cx, cy);
    if (s) return { kind: 'structure', id: s.id };
    if (sim.world.isExplored(cx, cy)) {
      const dep = sim.world.depositAt(cx, cy);
      if (dep) return { kind: 'deposit', id: dep.id };
      const obs = sim.world.obstacleAt(cx, cy);
      if (obs) return { kind: 'obstacle', id: obs.id };
    }
    return null;
  }

  pickWarning(worldX: number, worldY: number, sim: Simulation): number | null {
    for (const s of sim.structures.values()) {
      if (s.kind !== 'turret') continue;
      if (!sim.getTurretWarning(s)) continue;
      if (Math.abs(worldX - (s.x + 0.5)) <= 0.36 && Math.abs(worldY - (s.y + 0.5 + 0.68)) <= 0.36) return s.id;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // Chunked ground
  // -------------------------------------------------------------------------

  private acquireChunkView(key: string): ChunkGroundView {
    const existing = this.chunkViewByKey.get(key);
    if (existing) return existing;
    let view: ChunkGroundView | undefined;
    if (this.chunkViews.length < MAX_CHUNK_VIEWS) {
      const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * 4);
      const tex = new THREE.DataTexture(data, CHUNK_SIZE, CHUNK_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = false;
      const mat = new THREE.ShaderMaterial({
        vertexShader: GROUND_VERT,
        fragmentShader: GROUND_FRAG,
        uniforms: {
          uData: { value: tex },
          uSize: { value: CHUNK_SIZE },
          uOrigin: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
          uLineWidth: { value: 0.05 },
          uExploreCenter: { value: new THREE.Vector2(0, 0) },
          uExploreRadius: { value: DEPLOY_REVEAL_RADIUS },
          uHasBase: { value: 0 },
          uBaseWorld: { value: new THREE.Vector2(0, 0) },
        },
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE), mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 0;
      this.scene.add(mesh);
      view = { mesh, mat, data, tex, key, version: -1, active: false };
      this.chunkViews.push(view);
    } else {
      view = this.chunkViews.find((v) => !v.active && this.chunkViewByKey.get(v.key) === v);
      if (view) this.chunkViewByKey.delete(view.key);
    }
    if (!view) return this.chunkViews[0];
    view.key = key;
    view.version = -1;
    view.mat.uniforms.uOrigin.value.set(0, 0);
    this.chunkViewByKey.set(key, view);
    return view;
  }

  private fillChunkData(view: ChunkGroundView, sim: Simulation, cx: number, cy: number): void {
    const chunk = sim.world.getChunk(cx, cy);
    const d = view.data;
    for (let i = 0; i < CHUNK_SIZE * CHUNK_SIZE; i++) {
      const flags = (chunk.obstacleCells.has(i) ? 128 : 0) | (chunk.depositCells.has(i) ? 64 : 0);
      d[i * 4] = chunk.biome[i] * 30;
      d[i * 4 + 1] = chunk.terrain[i] * 85;
      d[i * 4 + 2] = chunk.variant[i] * 80;
      d[i * 4 + 3] = flags;
    }
    view.version = chunk.version;
    view.tex.needsUpdate = true;
  }

  private visibleChunkCoords(sim: Simulation): { cx: number; cy: number; key: string }[] {
    const pad = 8;
    const x0 = this.camX - this.halfW / this.camZoom - pad;
    const x1 = this.camX + this.halfW / this.camZoom + pad;
    const y0 = this.camY - this.halfH / this.camZoom - pad;
    const y1 = this.camY + this.halfH / this.camZoom + pad;
    const c0x = Math.floor(x0 / CHUNK_SIZE);
    const c1x = Math.floor(x1 / CHUNK_SIZE);
    const c0y = Math.floor(y0 / CHUNK_SIZE);
    const c1y = Math.floor(y1 / CHUNK_SIZE);
    const out: { cx: number; cy: number; key: string }[] = [];
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) out.push({ cx, cy, key: `${cx},${cy}` });
    }
    void sim;
    return out;
  }

  private syncChunks(sim: Simulation, worldTime: number, lineWidth: number): void {
    const world = sim.world;
    const coords = this.visibleChunkCoords(sim);
    const active = new Set<string>();
    const ecx = world.deploying ? 0 : world.exploreCenterX;
    const ecy = world.deploying ? 0 : world.exploreCenterY;
    const er = world.deploying ? DEPLOY_REVEAL_RADIUS : world.exploreRadius;
    const base = world.baseX !== null && world.baseY !== null ? sim.structures.get(sim.baseId) : undefined;
    for (const c of coords) {
      active.add(c.key);
      const v = this.acquireChunkView(c.key);
      const chunk = world.getChunk(c.cx, c.cy);
      if (v.version !== chunk.version) this.fillChunkData(v, sim, c.cx, c.cy);
      const ox = c.cx * CHUNK_SIZE;
      const oy = c.cy * CHUNK_SIZE;
      v.mesh.position.set(ox + CHUNK_SIZE / 2, oy + CHUNK_SIZE / 2, 0);
      v.mesh.visible = true;
      v.active = true;
      const u = v.mat.uniforms;
      u.uOrigin.value.set(ox, oy);
      u.uTime.value = worldTime;
      u.uLineWidth.value = lineWidth;
      u.uExploreCenter.value.set(ecx, ecy);
      u.uExploreRadius.value = er;
      u.uHasBase.value = base ? 1 : 0;
      u.uBaseWorld.value.set(base ? base.x + base.w / 2 : 0, base ? base.y + base.h / 2 : 0);
    }
    for (const v of this.chunkViews) {
      if (!active.has(v.key)) {
        v.mesh.visible = false;
        v.active = false;
      }
    }
    this.rebuildPropsIfNeeded(sim, coords);
  }

  private rebuildPropsIfNeeded(sim: Simulation, coords: { cx: number; cy: number; key: string }[]): void {
    const world = sim.world;
    const base = sim.structures.get(sim.baseId);
    let key = `${world.worldVersion}|${world.deploying ? 'd' : `${world.exploreCenterX},${world.exploreCenterY},${world.exploreRadius}`}|${base ? `${base.x},${base.y}` : 'nobase'}`;
    for (const c of coords) key += `|${c.key}:${world.getChunk(c.cx, c.cy).version}`;
    key += `|${world.obstacles.size}|${world.obstacleMods.size}`;
    if (key === this.lastPropKey) return;
    this.lastPropKey = key;

    const kindTint: Record<string, [number, number, number]> = {
      rock: [0.95, 0.95, 0.98],
      ice: [0.7, 0.9, 1.05],
      crater_rock: [0.92, 0.84, 0.72],
      obsidian: [0.62, 0.48, 0.86],
      vegetation: [0.5, 0.86, 0.6],
    };

    let rockCount = 0;
    let crystalCount = 0;
    for (const c of coords) {
      const chunk = world.getChunk(c.cx, c.cy);
      const ox = c.cx * CHUNK_SIZE;
      const oy = c.cy * CHUNK_SIZE;
      for (const [li, obsId] of chunk.obstacleCells) {
        if (rockCount >= ROCK_CAP) break;
        const lx = li % CHUNK_SIZE;
        const ly = Math.floor(li / CHUNK_SIZE);
        const gx = ox + lx;
        const gy = oy + ly;
        if (!world.isExplored(gx, gy)) continue;
        const obs = world.obstacles.get(obsId);
        if (!obs) continue;
        const h = hashCell(gx, gy);
        const sc = 0.98 + h * 0.2;
        this.dummy.position.set(gx + 0.5, gy + 0.5, 0.16);
        this.dummy.rotation.set(0, 0, h * Math.PI * 2);
        this.dummy.scale.set(sc, sc, 1);
        this.dummy.updateMatrix();
        this.rockMesh.setMatrixAt(rockCount, this.dummy.matrix);
        const tint = kindTint[obs.kind] ?? kindTint.rock;
        this.tmpColor.setRGB(tint[0] * (0.9 + h * 0.2), tint[1] * (0.9 + h * 0.2), tint[2] * (0.9 + h * 0.2));
        this.rockMesh.setColorAt(rockCount, this.tmpColor);
        rockCount++;
      }
      for (const [li, depId] of chunk.depositCells) {
        if (crystalCount >= DEPOSIT_CAP) break;
        const lx = li % CHUNK_SIZE;
        const ly = Math.floor(li / CHUNK_SIZE);
        const gx = ox + lx;
        const gy = oy + ly;
        if (!world.isExplored(gx, gy)) continue;
        const dep = world.deposits.get(depId);
        if (!dep) continue;
        const info = RESOURCE_INFO[dep.resource];
        const h = hashCell(gx + 7, gy - 3);
        const sc = 0.92 + h * 0.22;
        this.dummy.position.set(gx + 0.5, gy + 0.5, 0.2);
        this.dummy.rotation.set(0, 0, h * Math.PI * 2);
        this.dummy.scale.set(sc, sc, 1);
        this.dummy.updateMatrix();
        this.crystalMesh.setMatrixAt(crystalCount, this.dummy.matrix);
        this.tmpColor.setHex(info.color);
        this.crystalMesh.setColorAt(crystalCount, this.tmpColor);

        this.dummy.position.set(gx + 0.5, gy + 0.5, 0.14);
        this.dummy.rotation.set(0, 0, 0);
        const gs = 1.55 + h * 0.35;
        this.dummy.scale.set(gs, gs, 1);
        this.dummy.updateMatrix();
        this.glowMesh.setMatrixAt(crystalCount, this.dummy.matrix);
        this.tmpColor.setHex(info.color);
        this.glowMesh.setColorAt(crystalCount, this.tmpColor);
        crystalCount++;
      }
    }
    this.rockMesh.count = rockCount;
    this.rockMesh.visible = rockCount > 0;
    this.rockMesh.instanceMatrix.needsUpdate = true;
    if (this.rockMesh.instanceColor) this.rockMesh.instanceColor.needsUpdate = true;
    this.crystalMesh.count = crystalCount;
    this.crystalMesh.visible = crystalCount > 0;
    this.crystalMesh.instanceMatrix.needsUpdate = true;
    if (this.crystalMesh.instanceColor) this.crystalMesh.instanceColor.needsUpdate = true;
    this.glowMesh.count = crystalCount;
    this.glowMesh.visible = crystalCount > 0;
    this.glowMesh.instanceMatrix.needsUpdate = true;
    if (this.glowMesh.instanceColor) this.glowMesh.instanceColor.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Structures, warnings
  // -------------------------------------------------------------------------

  private textureFor(kind: EntityTextureKind, id: string, fallback: THREE.Texture): THREE.Texture {
    return this.customTextures.get(`${kind}:${id}`) ?? this.customTextures.get(`${kind}:${localId(id)}`) ?? fallback;
  }

  /**
   * Registers a validated custom texture for an entity id (canonical or core
   * alias) and updates any existing views using it. Entity asset references are
   * resolved dynamically from content definitions, never hardcoded.
   */
  setEntityTexture(kind: EntityTextureKind, id: string, texture: THREE.Texture): void {
    this.customTextures.set(`${kind}:${id}`, texture);
    this.customTextures.set(`${kind}:${localId(id)}`, texture);
    const matches = (value: string | undefined): boolean => !!value && (value === id || localId(value) === localId(id));
    if (kind === 'turretHead' || kind === 'turretBase') {
      for (const view of this.structureViews.values()) {
        if (view.kind !== 'turret') continue;
        if (kind === 'turretHead' && matches(view.weaponId) && view.headMat) {
          view.headMat.map = texture;
          view.headMat.needsUpdate = true;
        }
        if (kind === 'turretBase' && matches(view.frameId) && view.baseMat) {
          view.baseMat.map = texture;
          view.baseMat.needsUpdate = true;
        }
      }
    } else if (kind === 'enemy') {
      for (const view of this.enemyViews.values()) {
        if (matches(view.enemyType)) {
          view.mat.map = texture;
          view.mat.needsUpdate = true;
        }
      }
    } else if (kind === 'trap') {
      for (const view of this.structureViews.values()) {
        if (view.kind === 'roadway' && matches(view.trapType) && view.baseMat) {
          view.baseMat.map = texture;
          view.baseMat.needsUpdate = true;
        }
      }
    }
  }

  /**
   * Loads an image from a validated asset object URL (served from the local
   * browser cache) and binds it as the entity's texture.
   */
  async loadEntityTexture(kind: EntityTextureKind, id: string, url: string): Promise<void> {
    const loader = new THREE.TextureLoader();
    const texture = await new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(
        url,
        (loaded) => resolve(loaded),
        undefined,
        () => reject(new Error(`Could not decode texture for ${kind} ${id}`)),
      );
    });
    texture.colorSpace = THREE.SRGBColorSpace;
    this.configureTexture(texture);
    this.setEntityTexture(kind, id, texture);
    if (url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url);
    }
  }

  private createStructureView(s: Structure): StructureView {
    const group = new THREE.Group();
    if (s.kind === 'base') {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.base, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(s.w, s.h, 1);
      mesh.renderOrder = 4;
      group.add(mesh);
      group.position.set(s.x + s.w / 2, s.y + s.h / 2, 0.3);
      return { group, kind: s.kind, baseMat: mat };
    }
    if (s.kind === 'airbase') {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.airbase, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(s.w, s.h, 1);
      mesh.renderOrder = 4;
      group.add(mesh);
      group.position.set(s.x + s.w / 2, s.y + s.h / 2, 0.3);
      return { group, kind: s.kind, baseMat: mat };
    }
    if (s.kind === 'runway') {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.runway, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(s.w, s.h, 1);
      mesh.renderOrder = 4;
      group.add(mesh);
      group.position.set(s.x + s.w / 2, s.y + s.h / 2, 0.3);
      return { group, kind: s.kind, baseMat: mat };
    }
    if (s.kind === 'teleporter' || s.kind === 'receiver') {
      const isGate = s.kind === 'teleporter';
      const mat = new THREE.MeshBasicMaterial({ map: isGate ? this.tex.teleporter : this.tex.receiver, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(0.98, 0.98, 1);
      mesh.renderOrder = 3;
      group.add(mesh);
      // Spinning energy ring around the pad; pulses on every teleport transit.
      const color = isGate ? 0xa678ff : 0xffb648;
      const fieldMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const fieldRing = new THREE.Mesh(new THREE.RingGeometry(0.41, 0.475, 40), fieldMat);
      fieldRing.position.z = 0.008;
      fieldRing.renderOrder = 3;
      group.add(fieldRing);
      group.position.set(s.x + 0.5, s.y + 0.5, 0.24);
      return { group, kind: s.kind, baseMat: mat, fieldRing, fieldMat, pulse: 0, extraMats: [fieldMat] };
    }
    if (s.kind === 'miner') {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.miner, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(0.98, 0.98, 1);
      mesh.renderOrder = 4;
      group.add(mesh);
      // Rotating drill overlay spins faster at higher extraction levels.
      const spinMat = new THREE.MeshBasicMaterial({ map: this.tex.minerDrill, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
      const spinMesh = new THREE.Mesh(this.plane, spinMat);
      spinMesh.position.z = 0.012;
      spinMesh.renderOrder = 5;
      group.add(spinMesh);
      const fieldMat = new THREE.MeshBasicMaterial({ color: 0xffb648, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const fieldRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.5, 40), fieldMat);
      fieldRing.position.z = -0.004;
      fieldRing.renderOrder = 3;
      group.add(fieldRing);
      group.position.set(s.x + 0.5, s.y + 0.5, 0.26);
      return { group, kind: s.kind, baseMat: mat, spinMesh, spinMat, fieldRing, fieldMat, extraMats: [spinMat, fieldMat] };
    }
    if (s.kind === 'roadway') {
      const fallbackTrap =
        s.trapType === 'tar_pit'
          ? this.tex.tarpit
          : s.trapType === 'caltrops'
            ? this.tex.caltrops
            : s.trapType === 'magnet_mine'
              ? this.tex.magnetMine
              : s.trapType === 'spring_trap'
                ? this.tex.springTrap
                : this.tex.roadway;
      const trapTex = this.textureFor('trap', s.trapType ?? 'roadway', fallbackTrap);
      const mat = new THREE.MeshBasicMaterial({ map: trapTex, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(0.96, 0.96, 1);
      mesh.renderOrder = 3;
      group.add(mesh);
      const extraMats: THREE.MeshBasicMaterial[] = [];
      if (s.trapType === 'spring_trap') {
        // Bright edge embers show which sides carry active springs.
        const sides = ((s.springSides ?? 15) & 15) || 15;
        const sideMat = new THREE.MeshBasicMaterial({
          map: this.tex.glow,
          color: 0xffd166,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
        });
        extraMats.push(sideMat);
        const addSide = (bit: number, px: number, py: number, sx: number, sy: number): void => {
          if ((sides & bit) === 0) return;
          const sideMesh = new THREE.Mesh(this.plane, sideMat);
          sideMesh.position.set(px, py, 0.04);
          sideMesh.scale.set(sx, sy, 1);
          sideMesh.renderOrder = 4;
          group.add(sideMesh);
        };
        addSide(1, 0, 0.42, 0.42, 0.18); // north = +y
        addSide(2, 0.42, 0, 0.18, 0.42); // east = +x
        addSide(4, 0, -0.42, 0.42, 0.18); // south = -y
        addSide(8, -0.42, 0, 0.18, 0.42); // west = -x
      }
      group.position.set(s.x + 0.5, s.y + 0.5, 0.2);
      return { group, kind: s.kind, baseMat: mat, trapType: s.trapType ?? 'roadway', extraMats };
    }
    if (s.kind === 'wall') {
      const mat = new THREE.MeshBasicMaterial({ map: this.tex.wall, transparent: true, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(this.plane, mat);
      mesh.scale.set(0.98, 0.98, 1);
      mesh.renderOrder = 4;
      group.add(mesh);
      group.position.set(s.x + 0.5, s.y + 0.5, 0.3);
      return { group, kind: s.kind, baseMat: mat };
    }
    if (s.kind === 'turret') {
      const fallbackBase = this.tex.turretBases[s.config.frameId] ?? this.tex.turretBases.sentry;
      const fallbackHead = this.tex.turretHeads[s.config.weaponId] ?? this.tex.turretHeads.autocannon;
      const baseMat = new THREE.MeshBasicMaterial({ map: this.textureFor('turretBase', s.config.frameId, fallbackBase), transparent: true, depthTest: false, depthWrite: false });
      const base = new THREE.Mesh(this.plane, baseMat);
      base.scale.set(0.98, 0.98, 1);
      base.renderOrder = 4;
      group.add(base);
      const headMat = new THREE.MeshBasicMaterial({ map: this.textureFor('turretHead', s.config.weaponId, fallbackHead), transparent: true, depthTest: false, depthWrite: false });
      const head = new THREE.Mesh(this.plane, headMat);
      head.scale.set(1.14, 1.14, 1);
      head.position.z = 0.01;
      head.renderOrder = 5;
      group.add(head);
      // Always-present upgrade markers; hidden until the tower has at least one upgrade.
      // Top row = Damage (amber), middle = Fire Rate (cyan), bottom = Range (green).
      const pipGroup = new THREE.Group();
      pipGroup.position.z = 0.035;
      pipGroup.visible = false;
      // Dark backing plate keeps the markers legible over turret art, walls or the base.
      const pipBackingMat = new THREE.MeshBasicMaterial({ color: 0x06121b, transparent: true, opacity: 0.78, depthTest: false, depthWrite: false });
      const pipBacking = new THREE.Mesh(this.plane, pipBackingMat);
      pipBacking.position.set(0, -0.325, -0.012);
      pipBacking.scale.set(0.48, 0.37, 1);
      pipBacking.renderOrder = 6;
      pipGroup.add(pipBacking);
      const pips: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; row: number; col: number; filled: boolean }[] = [];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const mat = new THREE.MeshBasicMaterial({ map: this.tex.pipEmpty, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false, color: 0x91a3b0 });
          const mesh = new THREE.Mesh(this.plane, mat);
          mesh.renderOrder = 7;
          mesh.position.set((col - 1) * 0.135, -0.21 - row * 0.115, 0);
          mesh.scale.set(0.125, 0.125, 1);
          pipGroup.add(mesh);
          pips.push({ mesh, mat, row, col, filled: false });
        }
      }
      group.add(pipGroup);
      // Animated upgrade halo: dim at level 0, brightens and speeds up as the tower is upgraded.
      const accentNum = s.config.frameId === 'bastion' ? 0xffb648 : s.config.frameId === 'aegis' ? 0x9f8cff : 0x5fe3ff;
      const haloMat = new THREE.MeshBasicMaterial({ color: accentNum, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.58, 0.65, 40), haloMat);
      halo.position.z = 0.012;
      halo.renderOrder = 5;
      group.add(halo);
      // Muzzle flash sprite, positioned at the barrel tip while firing.
      const muzzleMat = new THREE.MeshBasicMaterial({ map: this.tex.glow, color: 0xfff3c4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
      const muzzle = new THREE.Mesh(this.plane, muzzleMat);
      muzzle.visible = false;
      muzzle.renderOrder = 8;
      group.add(muzzle);
      group.position.set(s.x + 0.5, s.y + 0.5, 0.3);
      return { group, kind: s.kind, head, baseMat, headMat, pipGroup, pips, pipBackingMat, frameId: s.config.frameId, weaponId: s.config.weaponId, halo, haloMat, muzzle, muzzleMat, recoil: 0, flash: 0 };
    }
    if (s.kind === 'defense') {
      const type = (s.defenseType ?? 'radiation') as DefenseType;
      const extraMats: THREE.MeshBasicMaterial[] = [];
      // Emplacement base gantry.
      const baseMat = new THREE.MeshBasicMaterial({
        map: this.tex.defenseBases[type] ?? this.tex.defenseBases.radiation,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const baseMesh = new THREE.Mesh(this.plane, baseMat);
      baseMesh.renderOrder = 4;
      group.add(baseMesh);
      extraMats.push(baseMat);
      // Animated overlay: accretion swirl, radiation vanes or gate arcs.
      const overlayTex = this.tex.defenseOverlays[type];
      let spinMesh: THREE.Mesh | undefined;
      let spinMat: THREE.MeshBasicMaterial | undefined;
      if (overlayTex) {
        spinMat = new THREE.MeshBasicMaterial({
          map: overlayTex,
          transparent: true,
          opacity: 0.85,
          blending: type === 'radiation' ? THREE.NormalBlending : THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
        });
        spinMesh = new THREE.Mesh(this.plane, spinMat);
        spinMesh.position.z = type === 'blackhole' ? 0.012 : 0.03;
        spinMesh.renderOrder = type === 'blackhole' ? 5 : 7;
        group.add(spinMesh);
        extraMats.push(spinMat);
      }
      let spinMesh2: THREE.Mesh | undefined;
      let spinMat2: THREE.MeshBasicMaterial | undefined;
      if (overlayTex && type === 'gate' && !this.lite) {
        // A second counter-rotated arc sheet flickers out of phase, giving the gate a live crackle.
        spinMat2 = new THREE.MeshBasicMaterial({
          map: overlayTex,
          transparent: true,
          opacity: 0.4,
          blending: THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
        });
        spinMesh2 = new THREE.Mesh(this.plane, spinMat2);
        spinMesh2.position.z = 0.034;
        spinMesh2.rotation.z = Math.PI;
        spinMesh2.renderOrder = 8;
        group.add(spinMesh2);
        extraMats.push(spinMat2);
      }
      // Superstructure (reactor drum, turbine hub, emitter cone, pylon caps, event horizon).
      const coreMat = new THREE.MeshBasicMaterial({
        map: this.tex.defenseHeads[type] ?? this.tex.defenseHeads.radiation,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const coreMesh = new THREE.Mesh(this.plane, coreMat);
      coreMesh.position.z = 0.02;
      coreMesh.renderOrder = 6;
      group.add(coreMesh);
      extraMats.push(coreMat);
      const color = type === 'radiation' ? 0xb9ff5c : type === 'blades' ? 0xf2b84b : type === 'push' ? 0x6fe7ff : type === 'gate' ? 0x8fdcff : 0xa06bff;
      // Soft range aura showing the active field radius.
      const fieldMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: type === 'blackhole' ? 0.2 : 0.11,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const fieldRing = new THREE.Mesh(new THREE.RingGeometry(0.965, 1.0, 72), fieldMat);
      fieldRing.position.z = 0.33;
      fieldRing.renderOrder = 2;
      group.add(fieldRing);
      extraMats.push(fieldMat);
      // Emission ripple triggered by pulse events.
      const pulseRingMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 56), pulseRingMat);
      pulseRing.position.z = 0.32;
      pulseRing.renderOrder = 3;
      pulseRing.visible = false;
      group.add(pulseRing);
      extraMats.push(pulseRingMat);
      // Textured saw arms for the Rotating Blade Tower.
      let bladeGroup: THREE.Group | undefined;
      const blades: THREE.Mesh[] = [];
      if (type === 'blades') {
        bladeGroup = new THREE.Group();
        bladeGroup.position.z = 0.03;
        const bladeMat = new THREE.MeshBasicMaterial({ map: this.tex.bladeArm, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
        extraMats.push(bladeMat);
        const bladeGeo = new THREE.PlaneGeometry(1, 0.26);
        bladeGeo.translate(0.5, 0, 0);
        for (let i = 0; i < 8; i++) {
          const blade = new THREE.Mesh(bladeGeo, bladeMat);
          blade.renderOrder = 5;
          bladeGroup.add(blade);
          blades.push(blade);
        }
        group.add(bladeGroup);
      }
      group.position.set(s.x + 0.5, s.y + 0.5, 0.3);
      return { group, kind: s.kind, defenseType: type, coreMesh, coreMat, fieldRing, fieldMat, bladeGroup, blades, spinMesh, spinMat, spinMesh2, spinMat2, pulseRing, pulseRingMat, pulse: 0, extraMats };
    }
    // Every Structure kind is handled above; this satisfies the return type.
    return { group, kind: 'wall' };
  }

  /** Builds seamless, tileable procedural textures and shared materials for engineered water and lava channels. */
  private createTerrainMaterials(): Renderer['terrainMats'] {
    const TAU = Math.PI * 2;
    const makeTex = (kind: 'water' | 'lava'): THREE.CanvasTexture => {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const img = ctx.createImageData(size, size);
        for (let py = 0; py < size; py++) {
          for (let px = 0; px < size; px++) {
            const u = px / size;
            const v = py / size;
            let r: number; let g: number; let b: number;
            if (kind === 'water') {
              // Seamless periodic wave field: adjacent cells line up into a continuous river.
              const w1 = Math.sin(TAU * (u * 2 + 0.14 * Math.sin(TAU * v) + 0.08 * Math.sin(TAU * (v + u))));
              const w2 = Math.sin(TAU * (v * 3 - 0.12 * Math.sin(TAU * (u * 2))));
              const w3 = Math.sin(TAU * (u * 1 + v * 1 + 0.2 * Math.sin(TAU * v)));
              const ripple = Math.max(0, w1 * 0.5 + w2 * 0.3 + w3 * 0.2);
              const foam = Math.max(0, w1 * 0.6 + w3 * 0.55 - 0.72);
              // Caustic glints: sharp bright crests riding the wave interference field.
              const caustic = Math.pow(Math.max(0, w1 * 0.55 + w2 * 0.45), 5);
              const depth = 0.5 + 0.5 * Math.sin(TAU * (u * 1 - v * 2 + 0.1 * Math.sin(TAU * u)));
              r = 5 + depth * 12 + ripple * 28 + foam * 168 + caustic * 150;
              g = 52 + depth * 36 + ripple * 98 + foam * 158 + caustic * 188;
              b = 98 + depth * 44 + ripple * 112 + foam * 142 + caustic * 170;
            } else {
              // Seamless glowing magma veins flowing between dark basalt crust plates.
              const v1 = Math.sin(TAU * (u * 2 + 0.2 * Math.sin(TAU * (v * 2))));
              const v2 = Math.sin(TAU * (v * 2 - 0.22 * Math.sin(TAU * (u * 2)) + 0.15));
              const field = v1 * 0.55 + v2 * 0.45;
              const crack = Math.max(0, 1 - Math.abs(field) * 3.6);
              const crust = 0.5 + 0.5 * Math.sin(TAU * (u * 3 - v * 2 + 0.14 * Math.sin(TAU * v)));
              r = 70 + crust * 72 + crack * 200;
              g = 20 + crust * 44 + crack * 176;
              b = 6 + crust * 16 + crack * 78;
            }
            const i = (py * size + px) * 4;
            img.data[i] = Math.max(0, Math.min(255, r));
            img.data[i + 1] = Math.max(0, Math.min(255, g));
            img.data[i + 2] = Math.max(0, Math.min(255, b));
            img.data[i + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.needsUpdate = true;
      return tex;
    };
    const waterTex = makeTex('water');
    const waterSheenTex = waterTex.clone();
    waterSheenTex.needsUpdate = true;
    const lavaTex = makeTex('lava');
    return {
      waterTex,
      waterSheenTex,
      lavaTex,
      water: new THREE.MeshBasicMaterial({ map: waterTex, transparent: true, opacity: 0.97, depthTest: false, depthWrite: false }),
      lava: new THREE.MeshBasicMaterial({ map: lavaTex, transparent: true, opacity: 0.98, depthTest: false, depthWrite: false }),
      waterBank: new THREE.MeshBasicMaterial({ color: 0x052238, transparent: true, opacity: 0.94, depthTest: false, depthWrite: false }),
      lavaBank: new THREE.MeshBasicMaterial({ color: 0x260804, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }),
      waterSheen: new THREE.MeshBasicMaterial({
        map: waterSheenTex,
        color: 0x8eeaff,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
      lavaGlow: new THREE.MeshBasicMaterial({
        map: this.tex.glow,
        color: 0xff6a1f,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
      lavaAmbient: new THREE.MeshBasicMaterial({
        map: this.tex.glow,
        color: 0xff4d14,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
      }),
    };
  }

  /**
   * Renders engineered water/lava cells as full grid-square tiles with seamless animated flow.
   * Adjacent cells of the same type hide their shared edge, so connected placements read as a river,
   * while a dark bank line is drawn only where the channel meets another terrain type or open ground.
   */
  private syncTerrain(sim: Simulation, time: number, dt: number): void {
    const mats = this.terrainMats;
    const env = this.profile.environmentLevel;
    // Flow the seamless textures; all cells share one map per terrain type so motion is continuous across cells.
    mats.waterTex.offset.set((time * 0.045) % 1, (time * 0.022) % 1);
    mats.waterSheenTex.offset.set((0.37 - time * 0.031) % 1, (0.21 + time * 0.018) % 1);
    mats.lavaTex.offset.set((-time * 0.026) % 1, (time * 0.018) % 1);
    mats.waterSheen.opacity = env > 0 ? 0.2 + 0.075 * Math.sin(time * 2.3) + 0.03 * Math.sin(time * 5.1) : 0;
    // Pulsing heat shimmer for lava channels: shared material opacity plus gentle per-cell breathing.
    mats.lavaGlow.opacity = 0.36 + 0.14 * Math.sin(time * 3.2) + 0.05 * Math.sin(time * 7.9);
    mats.lavaAmbient.opacity = (env >= 1 ? 0.2 : 0.15) + 0.07 * Math.sin(time * 1.7 + 0.8) + 0.025 * Math.sin(time * 4.3);
    const seen = new Set<string>();
    const embersEnabled = !this.lite && env >= 1 && this.profile.effectsEnabled && this.profile.particleDensity > 0.5;
    const lavaCells: Array<[number, number]> = [];
    for (const [key, type] of sim.terrainBlocks) {
      seen.add(key);
      let v = this.terrainViews.get(key);
      if (v && v.type !== type) {
        this.scene.remove(v.group);
        this.terrainViews.delete(key);
        v = undefined;
      }
      let x: number;
      let y: number;
      if (v) {
        x = v.x;
        y = v.y;
      } else {
        const comma = key.indexOf(',');
        x = Number(key.slice(0, comma));
        y = Number(key.slice(comma + 1));
      }
      if (embersEnabled && type === 'lava') lavaCells.push([x, y]);
      if (!v) {
        const group = new THREE.Group();
        const tile = new THREE.Mesh(this.plane, type === 'lava' ? mats.lava : mats.water);
        tile.position.z = 0.17;
        tile.scale.set(1, 1, 1);
        tile.renderOrder = 2;
        group.add(tile);
        let glow: THREE.Mesh | undefined;
        let ambient: THREE.Mesh | undefined;
        let sheen: THREE.Mesh | undefined;
        if (type === 'lava') {
          // Wide soft ambient bloom (desktop/high environment) bleeds heat beyond the cell; a tighter hot halo sits over the tile.
          if (!this.lite && env > 0) {
            ambient = new THREE.Mesh(this.plane, mats.lavaAmbient);
            ambient.position.z = 0.16;
            ambient.scale.set(2.05, 2.05, 1);
            ambient.renderOrder = 1;
            group.add(ambient);
          }
          glow = new THREE.Mesh(this.plane, mats.lavaGlow);
          glow.position.z = 0.175;
          glow.scale.set(1.34, 1.34, 1);
          glow.renderOrder = 3;
          group.add(glow);
        } else if (!this.lite && env > 0) {
          // Additive shimmer glints make water read as a living surface (rich FX skipped on lite/mobile devices).
          sheen = new THREE.Mesh(this.plane, mats.waterSheen);
          sheen.position.z = 0.174;
          sheen.scale.set(1, 1, 1);
          sheen.renderOrder = 3;
          group.add(sheen);
        }
        const edges: THREE.Mesh[] = [];
        const bankMat = type === 'lava' ? mats.lavaBank : mats.waterBank;
        // top / right / bottom / left bank strips sitting just inside the cell boundary
        for (let i = 0; i < 4; i++) {
          const edge = new THREE.Mesh(this.plane, bankMat);
          edge.renderOrder = 4;
          edge.position.z = 0.18;
          if (i === 0) { edge.position.y = 0.5 - 0.035; edge.scale.set(1, 0.07, 1); }
          else if (i === 1) { edge.position.x = 0.5 - 0.035; edge.scale.set(0.07, 1, 1); }
          else if (i === 2) { edge.position.y = -0.5 + 0.035; edge.scale.set(1, 0.07, 1); }
          else { edge.position.x = -0.5 + 0.035; edge.scale.set(0.07, 1, 1); }
          edges.push(edge);
          group.add(edge);
        }
        this.scene.add(group);
        v = { type, x, y, group, edges, glow, ambient, sheen };
        this.terrainViews.set(key, v);
      }
      v.group.position.set(x + 0.5, y + 0.5, 0);
      if (v.glow) {
        const gs = 1.36 + 0.06 * Math.sin(time * 2.6 + x * 0.9 + y * 0.7);
        v.glow.scale.set(gs, gs, 1);
      }
      if (v.ambient) {
        const as = 2.06 + 0.13 * Math.sin(time * 1.6 + x * 0.55 + y * 0.65);
        v.ambient.scale.set(as, as, 1);
      }
      // Draw banks only along edges that border a different terrain type or open ground.
      // Natural volcanic/swamp pools of the same type count as attached, hiding the seam against generated lava/water.
      // Diagonal attachments also open the corner so channels read as one continuous flowing mass.
      const same = (nx: number, ny: number): boolean =>
        sim.terrainBlocks.get(cellKeyFor(nx, ny)) === type || sim.world.naturalHazardAt(nx, ny) === type;
      const orientEdge = (edge: THREE.Mesh, px: number, py: number, axis: 'x' | 'y', orthSame: boolean, diagNeg: boolean, diagPos: boolean): void => {
        if (orthSame || (diagNeg && diagPos)) {
          edge.visible = false;
          return;
        }
        edge.visible = true;
        const half = diagNeg || diagPos;
        if (axis === 'x') {
          edge.position.set(diagNeg ? 0.25 : diagPos ? -0.25 : 0, py, 0.18);
          edge.scale.set(half ? 0.5 : 1, 0.07, 1);
        } else {
          edge.position.set(px, diagNeg ? 0.25 : diagPos ? -0.25 : 0, 0.18);
          edge.scale.set(0.07, half ? 0.5 : 1, 1);
        }
      };
      orientEdge(v.edges[0], 0, 0.465, 'x', same(x, y + 1), same(x - 1, y + 1), same(x + 1, y + 1));
      orientEdge(v.edges[1], 0.465, 0, 'y', same(x + 1, y), same(x + 1, y - 1), same(x + 1, y + 1));
      orientEdge(v.edges[2], 0, -0.465, 'x', same(x, y - 1), same(x - 1, y - 1), same(x + 1, y - 1));
      orientEdge(v.edges[3], -0.465, 0, 'y', same(x - 1, y), same(x - 1, y - 1), same(x - 1, y + 1));
    }
    for (const [key, v] of this.terrainViews) {
      if (seen.has(key)) continue;
      this.scene.remove(v.group);
      this.terrainViews.delete(key);
    }
    // High-environment embers: a slow trickle of glowing sparks rising from lava cells.
    if (embersEnabled && lavaCells.length > 0) {
      const rate = 2.4 + Math.min(6, lavaCells.length * 0.22);
      this.emberAccumulator = Math.min(3, this.emberAccumulator + dt * rate);
      while (this.emberAccumulator >= 1) {
        this.emberAccumulator -= 1;
        const [lx, ly] = lavaCells[Math.floor(Math.random() * lavaCells.length)];
        const ex = lx + 0.12 + Math.random() * 0.76;
        const ey = ly + 0.12 + Math.random() * 0.76;
        const warm = Math.random() < 0.35 ? 0xffd166 : Math.random() < 0.6 ? 0xff8a3c : 0xff5a1f;
        this.spawnParticle(
          ex,
          ey,
          new THREE.Color(warm),
          (Math.random() - 0.5) * 0.35,
          0.25 + Math.random() * 0.45,
          0.75 + Math.random() * 0.75,
          0.05 + Math.random() * 0.045,
          0.012,
          0.25,
        );
      }
    } else {
      this.emberAccumulator = 0;
    }
  }

  /** Applies recoil, muzzle flash and upgrade-halo animation to a turret or wall-mounted weapon. */
  private animateTurretView(view: StructureView, angle: number, dt: number, time: number, accent: number, upgradeLevels: number): void {
    view.recoil = Math.max(0, (view.recoil ?? 0) - dt * 10);
    view.flash = Math.max(0, (view.flash ?? 0) - dt * 14);
    const kick = (view.recoil ?? 0) * 0.12;
    if (view.head) {
      view.head.rotation.z = angle;
      view.head.position.x = -Math.cos(angle) * kick;
      view.head.position.y = -Math.sin(angle) * kick;
    }
    if (view.muzzle) {
      const active = (view.flash ?? 0) > 0.02;
      view.muzzle.visible = active;
      if (active && view.muzzleMat) {
        const f = view.flash ?? 0;
        view.muzzle.position.set(Math.cos(angle) * 0.5, Math.sin(angle) * 0.5, 0.42);
        const size = 0.36 + f * 0.55;
        view.muzzle.scale.set(size, size, 1);
        view.muzzle.rotation.z = time * 5.5;
        view.muzzleMat.opacity = Math.min(1, f * 1.35);
      }
    }
    if (view.halo && view.haloMat) {
      const load = Math.min(1, upgradeLevels / 12);
      view.halo.rotation.z = time * (0.35 + load * 0.55);
      view.haloMat.opacity = 0.13 + load * 0.27 + 0.05 * Math.sin(time * 2.6 + view.group.position.x);
      view.haloMat.color.setHex(load >= 0.999 ? 0xffd166 : accent);
      const hs = 1.04 + load * 0.26 + 0.03 * Math.sin(time * 3 + view.group.position.y);
      view.halo.scale.set(hs, hs, 1);
    }
  }

  private syncStructures(sim: Simulation, dt: number, time: number): void {
    for (const s of sim.structures.values()) {
      let view = this.structureViews.get(s.id);
      if (!view) {
        view = this.createStructureView(s);
        this.scene.add(view.group);
        this.structureViews.set(s.id, view);
      }
      if (s.kind === 'roadway' && view.baseMat) {
        // Fades while re-arming after a snap, so players can see which traps are live.
        view.baseMat.opacity = s.cooldown > 0 ? 0.32 : 0.96;
        view.baseMat.color.setHex(s.cooldown > 0 ? 0x7d8a93 : 0xffffff);
      }
      if (s.kind === 'runway' && view.baseMat) {
        // Damaged runways shift warmer like walls so low-health markers read at a glance.
        const ratio = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 0;
        view.baseMat.color.setRGB(1, 0.55 + 0.45 * ratio, 0.5 + 0.5 * ratio);
      }
      if (s.kind === 'teleporter' || s.kind === 'receiver') {
        const isGate = s.kind === 'teleporter';
        const pulse = 0.5 + 0.5 * Math.sin(time * 2.8 + s.id * 1.2);
        const fired = view.pulse ?? 0;
        if (view.baseMat) view.baseMat.opacity = Math.min(1, 0.9 + 0.08 * pulse + fired * 0.12);
        if (view.fieldRing && view.fieldMat) {
          view.fieldRing.rotation.z = time * (isGate ? 0.55 : -0.32) + s.id;
          const sc = 1 + 0.035 * Math.sin(time * 3 + s.id) + fired * 0.1;
          view.fieldRing.scale.set(sc, sc, 1);
          view.fieldMat.opacity = Math.min(1, 0.18 + 0.16 * pulse + fired * 0.32);
        }
        view.pulse = Math.max(0, fired - dt * 2.2);
      }
      if (s.kind === 'miner') {
        const lvl = s.level ?? 0;
        if (view.spinMesh && view.spinMat) {
          view.spinMesh.rotation.z = time * (1.5 + lvl * 0.4);
          view.spinMat.opacity = 0.8 + 0.16 * Math.sin(time * 4.3 + s.id);
          const ss = 0.94 + lvl * 0.018;
          view.spinMesh.scale.set(ss, ss, 1);
        }
        if (view.baseMat) view.baseMat.opacity = 0.93 + 0.05 * Math.sin(time * 2.3 + s.id);
        if (view.fieldRing && view.fieldMat) {
          view.fieldRing.rotation.z = time * 0.25;
          const sc = 1 + 0.025 * Math.sin(time * 2.8 + s.id) + lvl * 0.02;
          view.fieldRing.scale.set(sc, sc, 1);
          view.fieldMat.opacity = 0.1 + 0.06 * Math.sin(time * 2.4 + s.id) + lvl * 0.02;
        }
      }
      if (s.kind === 'wall' && view.baseMat) {
        if (s.enemyBarricade) {
          // Enemy cover reads as hostile crimson-steel plating.
          const ratio = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 0;
          view.baseMat.color.setRGB(0.95, 0.34 + 0.3 * ratio, 0.4 + 0.22 * ratio);
          view.baseMat.opacity = Math.min(1, 0.86 + (1 - ratio) * 0.12);
        } else {
          // Show structural wear: undamaged walls stay steel-blue, damaged walls shift toward hot orange.
          const ratio = s.maxHp > 0 ? Math.max(0, Math.min(1, s.hp / s.maxHp)) : 0;
          view.baseMat.color.setRGB(1, 0.48 + 0.52 * ratio, 0.42 + 0.58 * ratio);
          // Fortified walls gain a brighter, thicker-looking rim as they are upgraded.
          const lvl = s.level ?? 0;
          view.baseMat.opacity = Math.min(1, 0.82 + lvl * 0.04);
        }
        if (s.mount) {
          if (!view.head) {
            if (!view.mountBase) {
              view.mountBaseMat = new THREE.MeshBasicMaterial({ map: this.tex.wallMount, transparent: true, depthTest: false, depthWrite: false });
              view.mountBase = new THREE.Mesh(this.plane, view.mountBaseMat);
              view.mountBase.scale.set(0.92, 0.92, 1);
              view.mountBase.position.z = 0.012;
              view.mountBase.renderOrder = 4;
              view.group.add(view.mountBase);
            }
            const fallbackHead = this.tex.turretHeads[s.mount.config.weaponId] ?? this.tex.turretHeads.autocannon;
            view.headMat = new THREE.MeshBasicMaterial({ map: this.textureFor('turretHead', s.mount.config.weaponId, fallbackHead), transparent: true, depthTest: false, depthWrite: false });
            view.head = new THREE.Mesh(this.plane, view.headMat);
            view.head.scale.set(0.94, 0.94, 1);
            view.head.position.z = 0.028;
            view.head.renderOrder = 5;
            view.group.add(view.head);
            if (!view.muzzle) {
              view.muzzleMat = new THREE.MeshBasicMaterial({ map: this.tex.glow, color: 0xfff3c4, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false });
              view.muzzle = new THREE.Mesh(this.plane, view.muzzleMat);
              view.muzzle.visible = false;
              view.muzzle.renderOrder = 8;
              view.group.add(view.muzzle);
            }
          }
          const mountLevels = Object.values(s.mount.upgrades ?? {}).reduce((sum, lv) => sum + (typeof lv === 'number' ? lv : 0), 0);
          this.animateTurretView(view, s.mount.angle, dt, time, 0x74e39a, mountLevels);
        }
      }
      if (s.kind === 'defense') {
        const type = (s.defenseType ?? 'radiation') as DefenseType;
        const st = defenseStats(type, (s.upgrades ?? {}) as Record<string, number>);
        const wear = s.maxHp > 0 ? Math.max(0.25, Math.min(1, s.hp / s.maxHp)) : 1;
        const pulse = (view.pulse = Math.max(0, (view.pulse ?? 0) - dt * 2.4));
        if (view.fieldRing && view.fieldMat) {
          view.fieldRing.visible = type !== 'blades';
          view.fieldRing.scale.set(st.radius, st.radius, 1);
          view.fieldRing.rotation.z = time * (type === 'radiation' ? 0.12 : type === 'blackhole' ? -0.08 : 0.05);
          const baseOp = type === 'blackhole' ? 0.2 : 0.11;
          view.fieldMat.opacity = (baseOp + 0.045 * Math.sin(time * 2.4 + s.id)) * wear + pulse * 0.18;
        }
        if (view.pulseRing && view.pulseRingMat) {
          if (pulse > 0.01) {
            const sc = 0.5 + Math.max(0, st.radius - 0.5) * Math.min(1, (1 - pulse) * 1.35);
            view.pulseRing.visible = true;
            view.pulseRing.scale.set(sc, sc, 1);
            view.pulseRingMat.opacity = (type === 'blades' ? 0.3 : 0.55) * pulse * wear;
          } else {
            view.pulseRing.visible = false;
          }
        }
        if (type === 'blackhole' && view.spinMesh && view.spinMat) {
          view.spinMesh.rotation.z = -time * 0.75;
          view.spinMat.opacity = 0.78 + 0.14 * Math.sin(time * 2.3 + s.id);
          const ss = 1 + 0.025 * Math.sin(time * 1.9);
          view.spinMesh.scale.set(ss, ss, 1);
        } else if (type === 'radiation' && view.spinMesh && view.spinMat) {
          view.spinMesh.rotation.z = time * 0.5;
          view.spinMat.opacity = 0.62 + 0.26 * Math.sin(time * 3 + s.id);
        } else if (type === 'gate' && view.spinMesh && view.spinMat) {
          const f1 = Math.abs(Math.sin(time * 10.5 + s.id * 0.7));
          view.spinMat.opacity = Math.min(1, 0.5 + 0.5 * f1 + pulse * 0.35);
          view.spinMesh.rotation.z = Math.sin(time * 12.7 + s.id) * 0.05;
          view.spinMesh.scale.set(1 + 0.025 * Math.sin(time * 17 + s.id), 1 + 0.02 * Math.cos(time * 15 + s.id), 1);
          if (view.spinMat2 && view.spinMesh2) {
            const f2 = Math.abs(Math.sin(time * 6.9 + s.id * 1.9));
            view.spinMat2.opacity = Math.min(1, 0.28 + 0.55 * f2 + pulse * 0.45);
            view.spinMesh2.rotation.z = Math.PI + Math.sin(time * 8.3 + s.id) * 0.06;
            view.spinMesh2.scale.set(1 + 0.018 * Math.cos(time * 13 + s.id), 1 + 0.025 * Math.sin(time * 16 + s.id), 1);
          }
          if (view.coreMat) view.coreMat.color.setHex(pulse > 0.12 ? 0xd9f6ff : 0xffffff);
        }
        if (view.coreMat && view.coreMesh) {
          view.coreMat.opacity = 0.93 + 0.07 * Math.sin(time * 2.2 + s.id);
          if (type !== 'blades') {
            const cs = 1 + 0.015 * Math.sin(time * 2.8 + s.id) + pulse * 0.03;
            view.coreMesh.scale.set(cs, cs, 1);
          }
        }
        if (type === 'blades' && view.bladeGroup && view.blades) {
          view.bladeGroup.rotation.z = s.spin ?? 0;
          for (let i = 0; i < view.blades.length; i++) {
            const blade = view.blades[i];
            blade.visible = i < st.bladeCount;
            blade.rotation.z = (i * Math.PI * 2) / st.bladeCount;
            blade.scale.set(st.radius, 1, 1);
          }
        }
      }
      if (s.kind === 'turret') {
        const accentNum = s.config.frameId === 'bastion' ? 0xffb648 : s.config.frameId === 'aegis' ? 0x9f8cff : 0x5fe3ff;
        const upgradeTotal = (Object.values(s.upgrades ?? {}) as unknown[]).reduce<number>((sum, lv) => sum + (typeof lv === 'number' ? lv : 0), 0);
        this.animateTurretView(view, s.angle, dt, time, accentNum, upgradeTotal);
        if (view.pipGroup && view.pips) {
          const levels = [s.upgrades.damage, s.upgrades.rate, s.upgrades.range];
          const total = levels[0] + levels[1] + levels[2];
          view.pipGroup.visible = total > 0;
          if (total > 0) {
            for (const pip of view.pips) {
              const filled = pip.col < levels[pip.row];
              if (pip.filled !== filled) {
                pip.filled = filled;
                pip.mat.map = filled ? this.tex.pipFilled : this.tex.pipEmpty;
                pip.mat.needsUpdate = true;
              }
              pip.mat.color.setHex(filled ? UPGRADE_ROW_COLORS[pip.row] : 0x91a3b0);
              pip.mat.opacity = filled ? 1 : 0.7;
            }
          }
        }
        const warning = sim.getTurretWarning(s);
        if (warning) {
          if (!view.warning) {
            const wm = new THREE.MeshBasicMaterial({ map: this.tex.warning, transparent: true, depthTest: false, depthWrite: false });
            const wMesh = new THREE.Mesh(this.plane, wm);
            wMesh.renderOrder = 8;
            this.scene.add(wMesh);
            view.warning = wMesh;
            view.warningMat = wm;
          }
          view.warning.visible = true;
          view.warning.position.set(s.x + 0.5, s.y + 0.5 + 0.68 + 0.025 * Math.sin(time * 5 + s.id), 0.86);
          const ws = 0.34 + 0.03 * Math.sin(time * 6 + s.id);
          view.warning.scale.set(ws, ws, 1);
          view.warningMat?.color.setHex(warning.critical ? 0xff5c6e : 0xffb547);
          if (view.warningMat) view.warningMat.opacity = 0.82 + 0.18 * Math.sin(time * 5 + s.id * 0.7);
        } else if (view.warning) {
          view.warning.visible = false;
        }
      }
      // Low-health caution marker: any damaged structure at or below 35% health gets a floating orange triangle
      // (red-orange and faster-pulsing in the critical <15% range). Select the structure to repair it if affordable.
      const hpRatio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
      const showLowHp = sim.status === 'playing' && !sim.deploying && s.kind !== 'roadway' && hpRatio > 0 && hpRatio <= 0.35;
      if (showLowHp) {
        if (!view.lowHp) {
          const lowMat = new THREE.MeshBasicMaterial({ map: this.tex.warning, transparent: true, depthTest: false, depthWrite: false });
          const lowMesh = new THREE.Mesh(this.plane, lowMat);
          lowMesh.renderOrder = 9;
          this.scene.add(lowMesh);
          view.lowHp = lowMesh;
          view.lowHpMat = lowMat;
        }
        const critical = hpRatio <= 0.15;
        const bob = 0.055 * Math.sin(time * (critical ? 7 : 4.2) + s.id * 1.3);
        const cx = s.x + s.w / 2;
        const cy = s.w > 1 || s.h > 1 ? s.y + s.h + 0.34 + bob : s.y + 0.5 + 0.95 + bob;
        view.lowHp.visible = true;
        view.lowHp.position.set(cx, cy, 0.9);
        const pulse = Math.sin(time * (critical ? 8 : 4.6) + s.id * 0.7);
        const size = (critical ? 0.34 : 0.29) + 0.04 * pulse;
        view.lowHp.scale.set(size, size, 1);
        if (view.lowHpMat) {
          view.lowHpMat.color.setHex(critical ? 0xff5a2c : 0xffa53a);
          view.lowHpMat.opacity = 0.8 + 0.2 * pulse;
        }
      } else if (view.lowHp) {
        view.lowHp.visible = false;
      }
    }
    for (const [id, view] of this.structureViews) {
      if (!sim.structures.has(id)) {
        this.scene.remove(view.group);
        view.baseMat?.dispose();
        view.headMat?.dispose();
        view.mountBaseMat?.dispose();
        if (view.pips) for (const pip of view.pips) pip.mat.dispose();
        view.pipBackingMat?.dispose();
        view.muzzleMat?.dispose();
        view.haloMat?.dispose();
        if (view.halo) view.halo.geometry.dispose();
        if (view.extraMats) for (const m of view.extraMats) m.dispose();
        if (view.fieldRing) view.fieldRing.geometry.dispose();
        if (view.pulseRing) view.pulseRing.geometry.dispose();
        if (view.blades && view.blades.length > 0) view.blades[0].geometry.dispose();
        if (view.warning) {
          this.scene.remove(view.warning);
          view.warningMat?.dispose();
        }
        if (view.lowHp) {
          this.scene.remove(view.lowHp);
          view.lowHpMat?.dispose();
        }
        this.structureViews.delete(id);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Enemies and player aircraft
  // -------------------------------------------------------------------------

  private createEnemyView(e: Enemy): EnemyView {
    const mat = new THREE.MeshBasicMaterial({ map: this.textureFor('enemy', e.type, this.tex.enemies[e.type] ?? this.tex.enemies.scout), transparent: true, depthTest: false, depthWrite: false });
    const mesh = new THREE.Mesh(this.plane, mat);
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    const hpBg = new THREE.Mesh(this.barGeo, this.hpBgMat);
    hpBg.renderOrder = 8;
    this.scene.add(hpBg);
    const hpMat = new THREE.MeshBasicMaterial({ color: 0x62ff9e, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
    const hpFg = new THREE.Mesh(this.barGeo, hpMat);
    hpFg.renderOrder = 8;
    this.scene.add(hpFg);
    return { mesh, mat, hpBg, hpFg, hpMat, comps: new Map(), auras: [], lastHp: e.hp, flash: 0, displaySize: e.size * 1.22, enemyType: e.type };
  }

  private removeEnemyView(v: EnemyView): void {
    this.scene.remove(v.mesh);
    this.scene.remove(v.hpBg);
    this.scene.remove(v.hpFg);
    v.mat.dispose();
    v.hpMat.dispose();
    for (const c of v.comps.values()) {
      this.scene.remove(c.mesh);
      c.mat.dispose();
    }
    v.comps.clear();
    for (const aura of v.auras) {
      this.scene.remove(aura.mesh);
      aura.mat.dispose();
    }
    v.auras.length = 0;
  }

  /**
   * Hard cap on enemy sprites drawn at once. The simulation still runs every
   * enemy (hundreds can be active); excess units off-screen are simply skipped
   * and appear as soon as they enter the view or nearer units die.
   */
  private enemyDrawLimit(): number {
    const detail = this.settings.enemyDetail;
    const base = detail === 'low' ? 110 : detail === 'high' ? 240 : 180;
    return this.lite ? Math.min(base, 90) : base;
  }

  /** Picks which living enemies to draw: bosses/focus first, then visible enemies closest to the camera. */
  private drawableEnemies(sim: Simulation): Enemy[] {
    const alive: Enemy[] = [];
    for (const e of sim.enemies.values()) if (e.alive) alive.push(e);
    const limit = this.enemyDrawLimit();
    if (alive.length <= limit) return alive;
    const vw = this.halfW / Math.max(0.05, this.camZoom) + 1.5;
    const vh = this.halfH / Math.max(0.05, this.camZoom) + 1.5;
    const cx = this.camX;
    const cy = this.camY;
    const focusId = sim.focus?.enemyId ?? -1;
    const scored = alive.map((e) => {
      const dx = Math.abs(e.x - cx);
      const dy = Math.abs(e.y - cy);
      const onScreen = dx <= vw && dy <= vh;
      const dist = Math.hypot(dx, dy);
      const priority = e.boss || e.id === focusId ? 0 : onScreen ? 1 : 2;
      return { e, priority, dist };
    });
    scored.sort((a, b) => a.priority - b.priority || a.dist - b.dist);
    return scored.slice(0, limit).map((s) => s.e);
  }

  private syncEnemies(sim: Simulation, dt: number, time: number): void {
    const drawn = this.drawableEnemies(sim);
    const drawnIds = new Set<number>();
    for (const e of drawn) {
      if (!e.alive) continue;
      drawnIds.add(e.id);
      let v = this.enemyViews.get(e.id);
      if (!v) {
        v = this.createEnemyView(e);
        this.enemyViews.set(e.id, v);
      }
      if (e.hp < v.lastHp - 0.01) v.flash = Math.min(1, v.flash + 0.55);
      v.lastHp = e.hp;
      const size = v.displaySize;
      v.mesh.position.set(e.x, e.y, 0.6);
      v.mesh.rotation.z = e.angle;
      v.mesh.scale.set(size, size, 1);
      v.flash = Math.max(0, v.flash - dt * 5);

      // Mutation glows: one additive aura per ward, fanned out for multi-glow chains.
      const mutations = e.mutations ?? [];
      while (v.auras.length < mutations.length) {
        const mat = new THREE.MeshBasicMaterial({
          map: this.tex.glow,
          transparent: true,
          opacity: 0.6,
          blending: THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.plane, mat);
        mesh.renderOrder = 5;
        this.scene.add(mesh);
        v.auras.push({ mesh, mat, id: '' });
      }
      while (v.auras.length > mutations.length) {
        const extra = v.auras.pop()!;
        this.scene.remove(extra.mesh);
        extra.mat.dispose();
      }
      for (let i = 0; i < mutations.length; i++) {
        const id = mutations[i];
        const aura = v.auras[i];
        const def = MUTATION_DEFS[id];
        aura.id = id;
        const pulse = 1 + 0.09 * Math.sin(time * (4.2 + i * 0.7) + e.id * 0.9 + i * 1.4);
        const scale = size * (1.55 + i * 0.34) * pulse;
        aura.mesh.visible = true;
        aura.mesh.position.set(e.x, e.y, 0.57 - i * 0.005);
        aura.mesh.scale.set(scale, scale, 1);
        aura.mesh.rotation.z = time * (0.45 + i * 0.16) + i * 0.8;
        aura.mat.color.setHex(def?.colorHex ?? 0xffffff);
        aura.mat.opacity = 0.42 + 0.14 * Math.sin(time * 3.1 + e.id + i * 1.1);
      }

      let r = 1;
      let g = 1;
      let b = 1;
      if (sim.time < e.slowUntil) {
        r *= 0.62;
        g *= 0.9;
        b *= 1.25;
      }
      if (sim.time < e.burnUntil) {
        // High detail flickers the burn tint; lower detail keeps a steady, cheaper colour cue.
        const f = this.settings.enemyDetail === 'high' ? 0.5 + 0.5 * Math.sin(time * 24 + e.id) : 0.72;
        r *= 1.12 + 0.18 * f;
        g *= 0.88;
        b *= 0.8;
      }
      if (v.flash > 0) {
        r += v.flash * 1.2;
        g += v.flash * 1.0;
        b += v.flash * 0.9;
      }
      v.mat.color.setRGB(r, g, b);

      const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
      const bw = Math.max(0.58, size * (e.boss ? 0.72 : 0.62));
      const bh = e.boss ? 0.1 : 0.068;
      const by = e.y + size * (e.boss ? 0.42 : 0.48) + (e.boss ? 0.24 : 0.16);
      v.hpBg.position.set(e.x, by, 0.82);
      v.hpBg.scale.set(bw + 0.05, bh + 0.04, 1);
      v.hpFg.position.set(e.x - bw / 2 + (bw * ratio) / 2, by, 0.83);
      v.hpFg.scale.set(Math.max(0.0001, bw * ratio), bh, 1);
      if (ratio > 0.55) v.hpMat.color.setHex(0x62ff9e);
      else if (ratio > 0.28) v.hpMat.color.setHex(0xffc857);
      else v.hpMat.color.setHex(0xff5a66);

      if (e.boss) {
        for (const comp of e.boss.components) {
          let cv = v.comps.get(comp.id);
          if (!cv) {
            const cMat = new THREE.MeshBasicMaterial({ map: this.tex.bossComponents[comp.id], transparent: true, depthTest: false, depthWrite: false });
            const cMesh = new THREE.Mesh(this.plane, cMat);
            cMesh.renderOrder = 7;
            this.scene.add(cMesh);
            cv = { mesh: cMesh, mat: cMat };
            v.comps.set(comp.id, cv);
          }
          const def = sim.componentDef(e, comp.id);
          const pos = bossComponentWorldPos(e, comp.id);
          if (!def || !pos || comp.destroyed) {
            cv.mesh.visible = false;
          } else {
            cv.mesh.visible = true;
            const pulse =
              e.boss.shieldActive && comp.id === 'shield' && this.settings.enemyDetail === 'high' ? 1 + 0.06 * Math.sin(time * 5 + 1.3) : 1;
            cv.mesh.position.set(pos.x, pos.y, 0.7);
            cv.mesh.rotation.z = e.angle;
            cv.mesh.scale.set(def.radius * 2.75 * pulse, def.radius * 2.75 * pulse, 1);
          }
        }
      }
    }
    for (const [id, v] of this.enemyViews) {
      if (!drawnIds.has(id)) {
        this.removeEnemyView(v);
        this.enemyViews.delete(id);
      }
    }
  }

  private syncAircraft(sim: Simulation): void {
    const seen = new Set<number>();
    for (const a of sim.playerAircraft) {
      seen.add(a.id);
      const isJet = a.kind === 'jet';
      let mesh = this.aircraftViews.get(a.id);
      if (!mesh) {
        const mat = new THREE.MeshBasicMaterial({ map: isJet ? this.tex.jetFighter : this.tex.playerAircraft, transparent: true, depthTest: false, depthWrite: false });
        mesh = new THREE.Mesh(this.plane, mat);
        mesh.renderOrder = 6;
        this.scene.add(mesh);
        this.aircraftViews.set(a.id, mesh);
      }
      mesh.position.set(a.x, a.y, 0.66);
      mesh.rotation.z = a.angle;
      const scale = isJet ? 1.5 : 1.22;
      mesh.scale.set(scale, scale, 1);
    }
    for (const [id, mesh] of this.aircraftViews) {
      if (!seen.has(id)) {
        this.scene.remove(mesh);
        (mesh.material as THREE.MeshBasicMaterial).dispose();
        this.aircraftViews.delete(id);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Projectiles
  // -------------------------------------------------------------------------

  private syncProjectiles(sim: Simulation, time: number): void {
    const seen = new Set<number>();
    for (const p of sim.projectiles) {
      seen.add(p.id);
      let v = this.projectileViews.get(p.id);
      const ammo = p.ammoId ? AMMUNITION[p.ammoId] : undefined;
      if (!v) {
        const isSaw = p.family === 'saw';
        const ammoColor = ammo
          ? ammo.effect === 'tracer' && p.tracerAlt && ammo.altColor
            ? ammo.altColor
            : ammo.color
          : undefined;
        const mat = new THREE.MeshBasicMaterial({
          map: isSaw ? this.tex.sawBlade : this.tex.glow,
          color: new THREE.Color(isSaw ? 0xffffff : (ammoColor ?? WEAPONS[p.weaponId]?.color ?? '#ffffff')),
          transparent: true,
          blending: isSaw ? THREE.NormalBlending : THREE.AdditiveBlending,
          depthTest: false,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.plane, mat);
        mesh.renderOrder = 8;
        this.scene.add(mesh);
        v = { mesh, mat };
        this.projectileViews.set(p.id, v);
      }
      const ang = Math.atan2(p.ty - p.y, p.tx - p.x);
      v.mesh.position.set(p.x, p.y, 0.8);
      if (p.family === 'saw') {
        // Spinning saw blade disc.
        v.mesh.rotation.z = time * 17 + p.id * 1.7;
        v.mesh.scale.set(0.78, 0.78, 1);
      } else {
        v.mesh.rotation.z = ang;
        const sizeMult = ammo?.sizeMult ?? 1;
        if (p.family === 'flame') v.mesh.scale.set(0.46 * sizeMult, 0.46 * sizeMult, 1);
        else if (p.splash > 0) v.mesh.scale.set(0.42 * sizeMult, 0.42 * sizeMult, 1);
        else if (p.family === 'kinetic') v.mesh.scale.set(0.56 * sizeMult, 0.14 * (ammo?.glow ? 1.8 : 1) * sizeMult, 1);
        else v.mesh.scale.set(0.36 * sizeMult, 0.16 * (ammo?.glow ? 1.8 : 1) * sizeMult, 1);
        // Glowing ammunition leaves a lightweight pooled particle trail (visual only; no gameplay authority).
        if (ammo?.glow && this.profile.effectsEnabled && this.profile.particleDensity > 0 && Math.random() < (this.lite ? 0.22 : 0.42)) {
          this.spawnParticle(p.x, p.y, new THREE.Color(ammo.trailColor), -Math.cos(ang) * 0.5, -Math.sin(ang) * 0.5, 0.2, 0.25 * sizeMult, 0.03, 2.4);
        }
      }
    }
    for (const [id, v] of this.projectileViews) {
      if (!seen.has(id)) {
        this.scene.remove(v.mesh);
        v.mat.dispose();
        this.projectileViews.delete(id);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Overlays
  // -------------------------------------------------------------------------

  private syncOverlays(sim: Simulation, state: RenderState, time: number): void {
    const ghost = state.ghost;
    let gi = 0;
    this.ghostBase.visible = false;
    this.ghostPreviewBase.visible = false;
    this.ghostPreviewHead.visible = false;
    if (ghost) {
      const ghostTint = ghost.tool === 'terrain' ? (ghost.valid ? (ghost.terrain === 'lava' ? 0xff6a2a : 0x3bb6ff) : 0xff5566) : ghost.valid ? 0x57ffc4 : 0xff5566;
      this.ghostMat.color.setHex(ghostTint);
      this.ghostMat.opacity = 0.28 + 0.1 * Math.sin(time * 7);
      for (let yy = ghost.y; yy < ghost.y + ghost.h; yy++) {
        for (let xx = ghost.x; xx < ghost.x + ghost.w; xx++) {
          const m = this.ghostCells[gi++];
          if (!m) break;
          m.visible = true;
          m.position.set(xx + 0.5, yy + 0.5, 0.75);
        }
      }
      if (ghost.tool === 'base') {
        this.ghostBase.visible = true;
        this.ghostBase.position.set(ghost.x + ghost.w / 2, ghost.y + ghost.h / 2, 0.83);
        this.ghostBase.scale.set(ghost.w, ghost.h, 1);
        this.ghostBaseMat.color.setHex(ghost.valid ? 0x9fffe0 : 0xff6a7a);
        this.ghostBaseMat.opacity = 0.55 + 0.12 * Math.sin(time * 4);
      }
      if (ghost.tool !== 'base') {
        const tint = ghost.valid ? 0x9fffe0 : 0xff7b8a;
        const pulse = 0.66 + 0.12 * Math.sin(time * 5);
        const setTex = (mat: THREE.MeshBasicMaterial, tex: THREE.Texture) => {
          if (mat.map !== tex) {
            mat.map = tex;
            mat.needsUpdate = true;
          }
        };
        this.ghostPreviewBaseMat.color.setHex(tint);
        this.ghostPreviewBaseMat.opacity = pulse;
        this.ghostPreviewHeadMat.color.setHex(tint);
        this.ghostPreviewHeadMat.opacity = pulse;
        if (ghost.tool === 'turret' && ghost.frameId && ghost.weaponId) {
          setTex(this.ghostPreviewBaseMat, this.textureFor('turretBase', ghost.frameId, this.tex.turretBases[ghost.frameId] ?? this.tex.turretBases.sentry));
          setTex(this.ghostPreviewHeadMat, this.textureFor('turretHead', ghost.weaponId, this.tex.turretHeads[ghost.weaponId] ?? this.tex.turretHeads.autocannon));
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.98, 0.98, 1);
          this.ghostPreviewHead.visible = true;
          this.ghostPreviewHead.position.set(ghost.cx, ghost.cy, 0.81);
          this.ghostPreviewHead.scale.set(1.14, 1.14, 1);
        } else if (ghost.tool === 'airbase' || ghost.tool === 'runway') {
          setTex(this.ghostPreviewBaseMat, ghost.tool === 'runway' ? this.tex.runway : this.tex.airbase);
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(ghost.w, ghost.h, 1);
        } else if (ghost.tool === 'teleporter' || ghost.tool === 'receiver') {
          setTex(this.ghostPreviewBaseMat, ghost.tool === 'teleporter' ? this.tex.teleporter : this.tex.receiver);
          this.ghostPreviewBaseMat.color.setHex(ghost.valid ? 0xffffff : 0xff7b8a);
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.98, 0.98, 1);
        } else if (ghost.tool === 'miner') {
          setTex(this.ghostPreviewBaseMat, this.tex.miner);
          this.ghostPreviewBaseMat.color.setHex(ghost.valid ? 0xffffff : 0xff7b8a);
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.98, 0.98, 1);
        } else if (ghost.tool === 'wall') {
          setTex(this.ghostPreviewBaseMat, this.tex.wall);
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.96, 0.96, 1);
        } else if (ghost.tool === 'defense') {
          const defType = (ghost.defenseType ?? 'radiation') as DefenseType;
          setTex(this.ghostPreviewBaseMat, this.tex.defenseBases[defType] ?? this.tex.defenseBases.radiation);
          setTex(this.ghostPreviewHeadMat, this.tex.defenseHeads[defType] ?? this.tex.defenseHeads.radiation);
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.98, 0.98, 1);
          this.ghostPreviewHead.visible = true;
          this.ghostPreviewHead.position.set(ghost.cx, ghost.cy, 0.81);
          this.ghostPreviewHead.scale.set(0.98, 0.98, 1);
          const defColor = defType === 'radiation' ? 0xb9ff5c : defType === 'blades' ? 0xdbe8f2 : defType === 'push' ? 0x6fe7ff : defType === 'gate' ? 0x8fdcff : 0xa06bff;
          this.ghostPreviewBaseMat.color.setHex(ghost.valid ? defColor : 0xff7b8a);
          this.ghostPreviewHeadMat.color.setHex(ghost.valid ? defColor : 0xff7b8a);
        } else if (ghost.tool === 'terrain') {
          this.ghostPreviewBase.visible = false;
          this.ghostPreviewHead.visible = false;
        } else if (ghost.tool === 'trap' || ghost.tool === 'roadway') {
          const trap = ghost.trap ?? 'roadway';
          const fallbackTrap =
            trap === 'tar_pit'
              ? this.tex.tarpit
              : trap === 'caltrops'
                ? this.tex.caltrops
                : trap === 'magnet_mine'
                  ? this.tex.magnetMine
                  : trap === 'spring_trap'
                    ? this.tex.springTrap
                    : this.tex.roadway;
          setTex(this.ghostPreviewBaseMat, this.textureFor('trap', trap, fallbackTrap));
          this.ghostPreviewBase.visible = true;
          this.ghostPreviewBase.position.set(ghost.cx, ghost.cy, 0.8);
          this.ghostPreviewBase.scale.set(0.96, 0.96, 1);
        }
      }
      if (ghost.range > 0) {
        this.ghostRange.visible = true;
        this.ghostRange.position.set(ghost.cx, ghost.cy, 0.5);
        this.ghostRange.scale.set(ghost.range, ghost.range, 1);
        this.ghostRangeMat.color.setHex(ghost.valid ? 0x6fe7ff : 0xff5566);
        this.ghostRangeMat.opacity = 0.45 + 0.15 * Math.sin(time * 5);
      } else {
        this.ghostRange.visible = false;
      }
    } else {
      this.ghostRange.visible = false;
    }
    for (let i = gi; i < this.ghostCells.length; i++) this.ghostCells[i].visible = false;

    // Selection ring
    this.selectionRing.visible = false;
    this.compRing.visible = false;
    const sel = state.selection;
    if (sel) {
      if (sel.kind === 'enemy') {
        const e = sim.enemies.get(Number(sel.id));
        if (e && e.alive) {
          const size = e.size * 1.22;
          const baseR = e.boss ? size * 0.56 : Math.max(0.52, size * 0.6);
          this.selectionRing.visible = true;
          this.selectionRing.position.set(e.x, e.y, 0.9);
          const s = (baseR / 0.63) * (1 + 0.03 * Math.sin(time * 6));
          this.selectionRing.scale.set(s, s, 1);
          this.selectionMat.color.setHex(0x6fe7ff);
          if (sel.componentId && e.boss) {
            const comp = e.boss.components.find((c) => c.id === sel.componentId);
            const def = sim.componentDef(e, sel.componentId);
            const pos = bossComponentWorldPos(e, sel.componentId);
            if (comp && !comp.destroyed && def && pos) {
              this.compRing.visible = true;
              this.compRing.position.set(pos.x, pos.y, 0.92);
              const cs = (def.radius * 1.55) / 0.52;
              this.compRing.scale.set(cs, cs, 1);
              this.compMat.opacity = 0.75 + 0.2 * Math.sin(time * 6);
            }
          }
        }
      } else if (sel.kind === 'structure') {
        const st = sim.structures.get(Number(sel.id));
        if (st) {
          const dim = Math.max(st.w, st.h);
          const s = (dim * 0.68 + 0.28) / 0.63;
          this.selectionRing.visible = true;
          this.selectionRing.position.set(st.x + st.w / 2, st.y + st.h / 2, 0.9);
          this.selectionRing.scale.set(s, s, 1);
          if (st.kind === 'base') this.selectionMat.color.setHex(0xffb547);
          else this.selectionMat.color.setHex(0x6fe7ff);
        }
      } else {
        const cells = sel.kind === 'deposit' ? sim.world.deposits.get(String(sel.id))?.cells : sim.world.obstacles.get(String(sel.id))?.cells;
        if (cells && cells.length > 0) {
          let sx = 0;
          let sy = 0;
          for (const c of cells) {
            sx += c.x + 0.5;
            sy += c.y + 0.5;
          }
          const cx = sx / cells.length;
          const cy = sy / cells.length;
          let radius = 0.7;
          for (const c of cells) radius = Math.max(radius, Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy) + 0.45);
          const s = (radius / 0.63) * (1 + 0.03 * Math.sin(time * 5));
          this.selectionRing.visible = true;
          this.selectionRing.position.set(cx, cy, 0.9);
          this.selectionRing.scale.set(s, s, 1);
          this.selectionMat.color.setHex(sel.kind === 'deposit' ? 0x6fe7ff : 0xffb547);
        }
      }
    }

    // Selected structure true operating range (effective range incl. upgrades, ammo and interference).
    let selectedRange: { x: number; y: number; radius: number; color: number } | null = null;
    if (sel && sel.kind === 'structure') {
      const st = sim.structures.get(Number(sel.id));
      if (st) {
        if (st.kind === 'turret') {
          const color = st.config.frameId === 'bastion' ? 0xffb648 : st.config.frameId === 'aegis' ? 0x9f8cff : 0x5fe3ff;
          selectedRange = { x: st.x + 0.5, y: st.y + 0.5, radius: sim.getTurretStats(st).range, color };
        } else if (st.kind === 'wall' && st.mount) {
          const color = st.mount.config.frameId === 'bastion' ? 0xffb648 : st.mount.config.frameId === 'aegis' ? 0x9f8cff : 0x5fe3ff;
          selectedRange = { x: st.x + 0.5, y: st.y + 0.5, radius: sim.getTurretStats(st.mount).range, color };
        } else if (st.kind === 'defense') {
          const defType = st.defenseType as DefenseType;
          const color = defType === 'radiation' ? 0xb9ff5c : defType === 'blades' ? 0xdbe8f2 : defType === 'push' ? 0x6fe7ff : defType === 'gate' ? 0x8fdcff : 0xa06bff;
          selectedRange = { x: st.x + 0.5, y: st.y + 0.5, radius: defenseStats(defType, st.upgrades ?? {}).radius, color };
        } else if (st.kind === 'miner') {
          selectedRange = { x: st.x + 0.5, y: st.y + 0.5, radius: MINER_AGGRO_RANGE, color: 0xffb648 };
        }
      }
    }
    if (selectedRange && selectedRange.radius > 0) {
      this.selectionRange.visible = true;
      this.selectionRange.position.set(selectedRange.x, selectedRange.y, 0.36);
      this.selectionRange.scale.set(selectedRange.radius, selectedRange.radius, 1);
      this.selectionRangeMat.color.setHex(selectedRange.color);
      this.selectionRangeMat.opacity = 0.82 + 0.12 * Math.sin(time * 3.2);
      this.selectionRangeFill.visible = true;
      this.selectionRangeFill.position.set(selectedRange.x, selectedRange.y, 0.34);
      this.selectionRangeFill.scale.set(selectedRange.radius, selectedRange.radius, 1);
      this.selectionRangeFillMat.color.setHex(selectedRange.color);
      this.selectionRangeFillMat.opacity = 0.05 + 0.015 * Math.sin(time * 3.2);
    } else {
      this.selectionRange.visible = false;
      this.selectionRangeFill.visible = false;
    }

    // Focus order marker
    this.focusRing.visible = false;
    const focus = state.focus ?? sim.focus;
    if (focus) {
      const e = sim.enemies.get(focus.enemyId);
      if (e && e.alive) {
        let fx = e.x;
        let fy = e.y;
        let radius = e.boss ? e.size * 1.22 * 0.58 : Math.max(0.55, e.size * 1.22 * 0.58);
        if (focus.componentId) {
          const pos = bossComponentWorldPos(e, focus.componentId);
          const def = sim.componentDef(e, focus.componentId);
          if (pos && def) {
            fx = pos.x;
            fy = pos.y;
            radius = def.radius * 1.7;
          }
        }
        this.focusRing.visible = true;
        this.focusRing.position.set(fx, fy, 0.91);
        this.focusRing.rotation.z = time * 1.6;
        const s = (radius / 0.72) * (1 + 0.04 * Math.sin(time * 7));
        this.focusRing.scale.set(s, s, 1);
        this.focusMat.opacity = 0.7 + 0.25 * Math.sin(time * 7);
        this.focusMat.color.setHex(focus.mode === 'exclusive' ? 0xff3355 : 0xff8a4d);
      }
    }
  }

  private updateTooltip(sim: Simulation, warningHoverId: number | null): void {
    if (warningHoverId === null) {
      this.tooltipEl.style.display = 'none';
      this.tooltipKey = '';
      return;
    }
    const s = sim.structures.get(warningHoverId);
    if (!s || s.kind !== 'turret') {
      this.tooltipEl.style.display = 'none';
      return;
    }
    const w = sim.getTurretWarning(s);
    if (!w) {
      this.tooltipEl.style.display = 'none';
      return;
    }
    const key = `${s.id}:${w.code}:${w.critical}:${w.detail}`;
    if (key !== this.tooltipKey) {
      this.tooltipKey = key;
      this.tooltipEl.classList.toggle('critical', w.critical);
      this.tooltipTitle.textContent = `${w.title} — ${WEAPONS[s.config.weaponId]?.name ?? s.config.weaponId}`;
      this.tooltipDetail.textContent = w.detail;
      this.tooltipSuggest.textContent = `Suggested action: ${w.suggestion}`;
    }
    const pt = this.worldToClient(s.x + 0.5, s.y + 0.5 + 0.68);
    const tipW = 268;
    const left = Math.max(8, Math.min(this.width - tipW - 8, pt.x + 16));
    const top = Math.max(8, Math.min(this.height - 110, pt.y - 22));
    this.tooltipEl.style.display = 'block';
    this.tooltipEl.style.left = `${Math.round(left)}px`;
    this.tooltipEl.style.top = `${Math.round(top)}px`;
  }

  // -------------------------------------------------------------------------
  // Damage numbers (DOM overlay, independent of WebGL)
  // -------------------------------------------------------------------------

  private spawnDamageNumber(x: number, y: number, amount: number, kind: string, crit: boolean): void {
    if (!this.damageNumbersEnabled || amount < 0.5) return;
    const pt = this.worldToClient(x, y);
    // Pooled DOM nodes: grow up to 64 simultaneous indicators, then recycle the oldest slot.
    let slot: DamageNumber | undefined = this.damageNumbers.find((n) => !n.active);
    if (!slot && this.damageNumbers.length < 64) {
      const el = document.createElement('span');
      el.className = 'damage-number';
      el.setAttribute('aria-hidden', 'true');
      this.damageLayer.appendChild(el);
      slot = { el, ttl: 0, max: 0.72, x: 0, y: 0, rise: 0, drift: 0, active: false };
      this.damageNumbers.push(slot);
    }
    if (!slot) {
      for (let i = 0; i < this.damageNumbers.length; i++) {
        const candidate = this.damageNumbers[(this.damagePoolCursor + i) % this.damageNumbers.length];
        if (!slot || candidate.ttl < slot.ttl) slot = candidate;
      }
      this.damagePoolCursor = (this.damagePoolCursor + 1) % Math.max(1, this.damageNumbers.length);
    }
    if (!slot) return;
    slot.active = true;
    slot.ttl = crit ? 0.95 : 0.72;
    slot.max = slot.ttl;
    slot.x = pt.x;
    slot.y = pt.y;
    // Deterministic spread by slot index keeps simultaneous hits on one target readable.
    const idx = this.damageNumbers.indexOf(slot);
    const spread = ((idx % 5) - 2) * 13 + (crit ? 10 : 0);
    slot.rise = (crit ? 40 : 28) + (idx % 4) * 6;
    slot.drift = spread;
    slot.el.className = `damage-number kind-${kind}${crit ? ' crit' : ''}`;
    slot.el.textContent = crit ? `${Math.max(1, Math.round(amount))}!` : `${Math.max(1, Math.round(amount))}`;
    slot.el.style.display = 'block';
    slot.el.style.opacity = '1';
    slot.el.style.transform = `translate(calc(-50% + ${spread.toFixed(1)}px), -50%)`;
  }

  private updateDamageNumbers(dt: number): void {
    // Flush queued events without dropping any: each frame spawns a bounded batch,
    // merging only truly simultaneous hits on the same target from the same source.
    let spawned = 0;
    while (this.pendingDamage.length > 0 && spawned < 12) {
      const p = this.pendingDamage.shift()!;
      // Coalesce multiple queued events for the same target/damage type into one indicator
      // (rapid fire and DoT floods) while preserving every distinct simultaneous target.
      for (let i = this.pendingDamage.length - 1; i >= 0; i--) {
        const other = this.pendingDamage[i];
        if (other.targetId === p.targetId && other.kind === p.kind && other.crit === p.crit && Math.hypot(other.x - p.x, other.y - p.y) < 0.35) {
          p.amount += other.amount;
          this.pendingDamage.splice(i, 1);
        }
      }
      this.spawnDamageNumber(p.x, p.y, p.amount, p.kind, p.crit);
      spawned++;
    }
    for (const n of this.damageNumbers) {
      if (!n.active) continue;
      n.ttl -= dt;
      if (n.ttl <= 0) {
        n.active = false;
        n.el.style.display = 'none';
        continue;
      }
      const prog = 1 - n.ttl / n.max;
      const rise = n.rise * (1 - Math.pow(1 - prog, 2));
      const drift = n.drift * prog;
      n.el.style.transform = `translate(calc(-50% + ${drift.toFixed(1)}px), calc(-50% - ${rise.toFixed(1)}px)) scale(${n.el.classList.contains('crit') ? 1 + 0.18 * (1 - prog) : 1})`;
      n.el.style.opacity = `${Math.max(0, Math.min(1, (1 - prog) * 1.5)).toFixed(2)}`;
    }
  }

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------

  private spawnParticle(x: number, y: number, color: THREE.Color | number, vx: number, vy: number, ttl: number, size0: number, size1: number, drag = 3): void {
    if (!this.profile.effectsEnabled) return;
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.active = true;
    p.ttl = ttl;
    p.max = ttl;
    p.vx = vx;
    p.vy = vy;
    p.size0 = size0;
    p.size1 = size1;
    p.drag = drag;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, 0.95);
    p.mesh.scale.set(size0, size0, 1);
    p.mesh.rotation.z = Math.random() * Math.PI;
    p.mat.color.set(color);
    p.mat.opacity = 1;
  }

  private spawnRing(x: number, y: number, color: number, from: number, to: number, ttl: number, opacity = 0.9): void {
    if (!this.profile.effectsEnabled || this.profile.particleDensity < 0.5) return;
    let ring = this.ringPool.find((r) => r.ttl <= 0);
    if (!ring) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.86, 1.0, 48), mat);
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      ring = { mesh, mat, ttl: 0, max: 1, from, to, opacity };
      this.ringPool.push(ring);
    }
    ring.mesh.visible = true;
    ring.mesh.position.set(x, y, 0.93);
    ring.mesh.scale.set(from, from, 1);
    ring.mat.color.set(color);
    ring.mat.opacity = opacity;
    ring.ttl = ttl;
    ring.max = ttl;
    ring.from = from;
    ring.to = to;
    ring.opacity = opacity;
    this.rings.push(ring);
  }

  private addBeam(x0: number, y0: number, x1: number, y1: number, color: string | number, ttl: number, opacity: number): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([x0, y0, 0.97, x1, y1, 0.97]), 3));
    const mat = new THREE.LineBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity, blending: THREE.AdditiveBlending, depthTest: false });
    const line = new THREE.Line(geo, mat);
    line.renderOrder = 9;
    this.scene.add(line);
    this.beams.push({ line, mat, ttl, max: ttl, opacity });
  }

  private spawnExplosion(x: number, y: number, radius: number, kind: 'kill' | 'explosion' | 'plasma' | 'laser' | 'kinetic' | 'flame' | 'cryo' | 'saw' | 'wind' | 'wall' | 'spark' | 'shock' | 'radiation' | 'void' | 'blade' | 'acid'): void {
    const configs: Record<string, { color: number; count: number; speed: number; size: number; ttl: number; ring: number }> = {
      kill: { color: 0xff8a4d, count: 9, speed: 2.6, size: 0.32, ttl: 0.45, ring: 0.75 },
      explosion: { color: 0xff7a3c, count: 16, speed: 3.4, size: 0.44, ttl: 0.6, ring: 0.95 },
      plasma: { color: 0xc77dff, count: 12, speed: 2.8, size: 0.4, ttl: 0.5, ring: 0.9 },
      flame: { color: 0xff7a2f, count: 8, speed: 2.3, size: 0.3, ttl: 0.34, ring: 0.55 },
      cryo: { color: 0x8fe9ff, count: 6, speed: 1.9, size: 0.26, ttl: 0.32, ring: 0.48 },
      saw: { color: 0xe8f1f5, count: 5, speed: 2.6, size: 0.2, ttl: 0.2, ring: 0 },
      wind: { color: 0x9ff5e3, count: 10, speed: 2.4, size: 0.28, ttl: 0.42, ring: 0.75 },
      laser: { color: 0x6fe7ff, count: 3, speed: 2.2, size: 0.2, ttl: 0.2, ring: 0 },
      kinetic: { color: 0xffd166, count: 4, speed: 2.6, size: 0.2, ttl: 0.25, ring: 0 },
      wall: { color: 0xffb648, count: 10, speed: 2.4, size: 0.3, ttl: 0.45, ring: 0.6 },
      spark: { color: 0xffb648, count: 3, speed: 2.0, size: 0.18, ttl: 0.22, ring: 0 },
      shock: { color: 0x8fdcff, count: 6, speed: 2.8, size: 0.22, ttl: 0.26, ring: 0.45 },
      radiation: { color: 0xc8ff6a, count: 7, speed: 2.0, size: 0.26, ttl: 0.4, ring: 0.55 },
      void: { color: 0xb388ff, count: 8, speed: 1.6, size: 0.3, ttl: 0.45, ring: 0.7 },
      blade: { color: 0xe8f4ff, count: 6, speed: 2.4, size: 0.22, ttl: 0.24, ring: 0.3 },
      acid: { color: 0xa8ff5c, count: 5, speed: 1.8, size: 0.24, ttl: 0.34, ring: 0.35 },
    };
    const cfg = configs[kind] ?? configs.kill;
    const scale = Math.max(0.6, Math.min(2.2, radius));
    const density = this.profile.particleDensity;
    if (density <= 0) return;
    // Settings density and the compact phone profile both scale additive overdraw down.
    const particleCount = Math.max(1, Math.round(cfg.count * density * (this.lite ? 0.55 : 1)));
    for (let i = 0; i < particleCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = cfg.speed * (0.35 + Math.random() * 0.8) * (0.6 + scale * 0.5);
      const col = new THREE.Color(cfg.color);
      if (i % 3 === 0) col.lerp(new THREE.Color(0xfff3d6), 0.55);
      this.spawnParticle(
        x + (Math.random() - 0.5) * 0.25 * scale,
        y + (Math.random() - 0.5) * 0.25 * scale,
        col,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        cfg.ttl * (0.6 + Math.random() * 0.6),
        cfg.size * (0.6 + Math.random() * 0.6) * scale,
        0.02,
        3.2,
      );
    }
    if (cfg.ring > 0) this.spawnRing(x, y, cfg.color, 0.15, cfg.ring * scale * (radius > 1 ? radius : 1), 0.32, 0.8);
  }

  /** Rebuilds the pooled contact-shadow instance list for the current shadow quality tier. */
  private syncShadows(sim: Simulation): void {
    const level = this.profile.shadowLevel;
    if (level <= 0) {
      this.shadowMesh.count = 0;
      this.shadowMesh.visible = false;
      return;
    }
    const max = 640;
    const d = this.dummy;
    let n = 0;
    const add = (x: number, y: number, sx: number, sy = sx): void => {
      if (n >= max) return;
      d.position.set(x, y, 0.04);
      d.rotation.set(0, 0, 0);
      d.scale.set(sx, sy, 1);
      d.updateMatrix();
      this.shadowMesh.setMatrixAt(n++, d.matrix);
    };
    for (const s of sim.structures.values()) {
      if (s.kind === 'base' || s.kind === 'airbase' || s.kind === 'runway') add(s.x + s.w / 2, s.y + s.h / 2 - 0.1, s.w * 1.18, s.h * 1.14);
      else if (s.kind === 'wall') add(s.x + 0.5, s.y + 0.42, 1.08);
      else if (s.kind === 'turret') add(s.x + 0.5, s.y + 0.42, 1.04);
      else add(s.x + 0.5, s.y + 0.5, 0.86);
    }
    for (const e of sim.enemies.values()) {
      if (!e.alive) continue;
      if (level === 1 && !e.boss) continue;
      const spread = e.size * (e.boss ? 1.45 : 1.18);
      add(e.x, e.y - e.size * 0.18, spread, spread * 0.82);
    }
    if (level >= 3) {
      for (const a of sim.playerAircraft) add(a.x + 0.32, a.y - 0.34, 0.72);
    }
    this.shadowMesh.count = n;
    this.shadowMesh.instanceMatrix.needsUpdate = true;
    this.shadowMesh.visible = n > 0;
  }

  handleEvent(ev: SimEvent): void {
    switch (ev.type) {
      case 'shot': {
        if (ev.sourceId !== undefined) {
          const view = this.structureViews.get(ev.sourceId);
          if (view) {
            view.recoil = Math.min(1.35, (view.recoil ?? 0) + (ev.beam ? 0.5 : 0.8));
            view.flash = 1;
            if (view.muzzleMat) view.muzzleMat.color.set(ev.color);
          }
        }
        if (ev.beam) {
          this.addBeam(ev.fromX, ev.fromY, ev.toX, ev.toY, ev.color, ev.family === 'laser' ? 0.075 : 0.06, ev.family === 'laser' ? 0.95 : 0.8);
          this.spawnParticle(ev.fromX, ev.fromY, new THREE.Color(ev.color), 0, 0, 0.1, 0.32, 0.05, 0);
        } else {
          const ang = Math.atan2(ev.toY - ev.fromY, ev.toX - ev.fromX);
          this.spawnParticle(ev.fromX, ev.fromY, new THREE.Color(ev.color), Math.cos(ang) * 1.2, Math.sin(ang) * 1.2, 0.12, 0.34, 0.04, 2);
        }
        break;
      }
      case 'impact':
        this.spawnExplosion(ev.x, ev.y, ev.radius, ev.kind);
        break;
      case 'bomb':
        this.spawnExplosion(ev.x, ev.y, 1.5, 'explosion');
        this.shake = Math.max(this.shake, 0.28);
        break;
      case 'kill':
        this.spawnExplosion(ev.x, ev.y, ev.boss ? 2.2 : 0.8, ev.boss ? 'explosion' : 'kill');
        if (ev.boss) {
          this.shake = Math.max(this.shake, 0.65);
          this.spawnRing(ev.x, ev.y, 0xffc857, 0.4, 5.5, 0.8, 0.9);
        } else {
          this.shake = Math.max(this.shake, 0.06);
        }
        break;
      case 'damage': {
        if (!this.damageNumbersEnabled) break;
        this.pendingDamage.push({
          x: ev.x,
          y: ev.y,
          targetId: ev.targetId ?? Math.round(ev.x * 1000) * 100000 + Math.round(ev.y * 1000),
          amount: ev.amount,
          kind: ev.kind,
          crit: ev.crit,
          isDot: ev.isDot,
        });
        // Hard bound on queued indicators; oldest events spill immediately instead of being overwritten.
        if (this.pendingDamage.length > 160) {
          const overflow = this.pendingDamage.splice(0, this.pendingDamage.length - 160);
          for (const p of overflow) this.spawnDamageNumber(p.x, p.y, p.amount, p.kind, p.crit);
        }
        break;
      }
      case 'arc':
        this.addBeam(ev.fromX, ev.fromY, ev.toX, ev.toY, ev.color, 0.14, 0.95);
        this.spawnParticle(ev.toX, ev.toY, new THREE.Color(ev.color), 0, 0, 0.16, 0.26, 0.06, 2);
        break;
      case 'pulse': {
        if (ev.kind === 'radiation' || ev.kind === 'blades' || ev.kind === 'push' || ev.kind === 'gate' || ev.kind === 'blackhole') {
          for (const v of this.structureViews.values()) {
            if (v.kind !== 'defense' || v.defenseType !== ev.kind) continue;
            const dx = v.group.position.x - ev.x;
            const dy = v.group.position.y - ev.y;
            if (dx * dx + dy * dy < 0.16) {
              v.pulse = 1;
              break;
            }
          }
        }
        const colorMap: Record<string, number> = {
          radiation: 0xc8ff6a, push: 0x7fe7ff, blackhole: 0x9b6bff, void: 0xb388ff, frost: 0xa9ecff,
          fracture: 0xd07bff, singularity: 0xc39bff, blades: 0xe8f4ff, gate: 0x8fdcff, annihilation: 0xffe08a,
        };
        const color = colorMap[ev.kind] ?? 0xffffff;
        this.spawnRing(ev.x, ev.y, color, Math.min(0.4, ev.radius * 0.25), ev.radius, ev.kind === 'annihilation' ? 0.5 : 0.42, 0.72);
        if (ev.kind === 'annihilation') {
          this.spawnExplosion(ev.x, ev.y, Math.max(1.4, ev.radius), 'explosion');
          this.shake = Math.max(this.shake, 0.3);
        } else if (ev.kind === 'blackhole' || ev.kind === 'singularity' || ev.kind === 'void') {
          if (this.profile.effectsEnabled && this.profile.particleDensity > 0) {
            for (let i = 0; i < 4; i++) {
              const a = Math.random() * Math.PI * 2;
              this.spawnParticle(ev.x + Math.cos(a) * ev.radius * 0.6, ev.y + Math.sin(a) * ev.radius * 0.6, new THREE.Color(color), -Math.cos(a) * 1.6, -Math.sin(a) * 1.6, 0.35, 0.24, 0.05, 1.8);
            }
          }
        }
        break;
      }
      case 'terrain':
        if (ev.terrain !== 'clear') {
          this.spawnRing(ev.x + 0.5, ev.y + 0.5, ev.terrain === 'lava' ? 0xff5a1f : 0x1b8fd6, 0.2, 0.7, 0.3, 0.8);
        }
        break;
      case 'status':
        this.spawnExplosion(ev.x, ev.y, ev.radius ?? 0.4, ev.status === 'frozen' ? 'cryo' : ev.status === 'emp' ? 'shock' : ev.status === 'corroded' ? 'acid' : 'void');
        break;
      case 'obstacleHit':
        this.spawnExplosion(ev.x, ev.y, 0.45, 'wall');
        this.shake = Math.max(this.shake, 0.06);
        break;
      case 'obstacleDestroyed':
        this.spawnExplosion(ev.x, ev.y, 1.5, 'wall');
        this.shake = Math.max(this.shake, 0.26);
        break;
      case 'baseHit':
        this.shake = Math.max(this.shake, 0.16);
        this.spawnExplosion(ev.x, ev.y, 0.55, 'spark');
        break;
      case 'wallHit':
        this.spawnExplosion(ev.x, ev.y, 0.35, 'spark');
        break;
      case 'wallDestroyed':
        this.spawnExplosion(ev.x, ev.y, 1.0, 'wall');
        this.shake = Math.max(this.shake, 0.2);
        break;
      case 'structureHit':
        this.spawnExplosion(ev.x, ev.y, 0.45, 'spark');
        break;
      case 'structureDestroyed':
        this.spawnExplosion(ev.x, ev.y, 1.35, 'explosion');
        this.shake = Math.max(this.shake, 0.28);
        break;
      case 'roadwaySnap':
        // The disguised plate folds open, swallows the vehicle, then snaps shut.
        this.spawnExplosion(ev.x, ev.y, ev.boss ? 1.9 : 0.95, ev.boss ? 'explosion' : 'wind');
        this.spawnRing(ev.x, ev.y, 0x9ff5e3, 0.25, ev.boss ? 2.6 : 1.2, 0.34, 0.9);
        this.shake = Math.max(this.shake, ev.boss ? 0.45 : 0.14);
        break;
      case 'teleport': {
        const fromView = this.structureViews.get(ev.teleporterId);
        const toView = this.structureViews.get(ev.receiverId);
        if (fromView) fromView.pulse = 1;
        if (toView) toView.pulse = 1;
        this.addBeam(ev.fromX, ev.fromY, ev.toX, ev.toY, '#c9b2ff', 0.22, 0.9);
        this.spawnRing(ev.fromX, ev.fromY, 0xb388ff, 0.24, 0.85, 0.45, 0.9);
        this.spawnRing(ev.toX, ev.toY, 0xffc45c, 0.24, 0.85, 0.5, 0.9);
        if (this.profile.effectsEnabled && this.profile.particleDensity > 0) {
          for (let i = 0; i < 3; i++) {
            const a = Math.random() * Math.PI * 2;
            this.spawnParticle(ev.fromX + Math.cos(a) * 0.3, ev.fromY + Math.sin(a) * 0.3, new THREE.Color(0xc5a6ff), -Math.cos(a) * 0.9, -Math.sin(a) * 0.9, 0.32, 0.22, 0.04, 2.2);
            const b = Math.random() * Math.PI * 2;
            this.spawnParticle(ev.toX + Math.cos(b) * 0.3, ev.toY + Math.sin(b) * 0.3, new THREE.Color(0xffcf7a), Math.cos(b) * 0.9, Math.sin(b) * 0.9, 0.34, 0.22, 0.04, 2.0);
          }
        }
        break;
      }
      case 'trapTrigger':
        if (ev.trapType === 'magnet_mine') {
          this.spawnExplosion(ev.x, ev.y, 2.3, 'explosion');
          this.spawnRing(ev.x, ev.y, 0x7fd0ff, 0.3, 2.4, 0.35, 0.9);
          this.shake = Math.max(this.shake, 0.3);
        } else if (ev.trapType === 'caltrops') {
          this.spawnExplosion(ev.x, ev.y, 0.65, 'saw');
          this.shake = Math.max(this.shake, 0.08);
        } else if (ev.trapType === 'tar_pit') {
          this.spawnExplosion(ev.x, ev.y, 0.35, 'spark');
        }
        break;
      case 'springLaunch': {
        this.spawnExplosion(ev.x, ev.y, 0.55, 'wind');
        this.spawnRing(ev.x, ev.y, 0xffd166, 0.24, 1.1, 0.35, 0.85);
        this.addBeam(ev.x, ev.y, ev.x, ev.y, '#ffe08a', 0.2, 0.4);
        this.shake = Math.max(this.shake, 0.08);
        break;
      }
      case 'immune': {
        const color = MUTATION_DEFS[ev.mutation]?.colorHex ?? 0xffffff;
        this.spawnRing(ev.x, ev.y, color, 0.18, 0.85, 0.28, 0.8);
        break;
      }
      case 'missileLaunch': {
        this.addBeam(ev.fromX, ev.fromY, ev.x, ev.y, '#ff9f6b', 0.16, 0.5);
        this.spawnRing(ev.fromX, ev.fromY, 0xffb648, 0.2, 1.1, 0.32, 0.85);
        this.shake = Math.max(this.shake, 0.1);
        break;
      }
      case 'missileIntercept': {
        const n = Math.max(1, Math.min(6, ev.count));
        for (let i = 0; i < n; i++) {
          const a = i * 1.3;
          const r = 0.45 + 0.2 * (i % 3);
          this.spawnRing(ev.x + Math.cos(a) * r, ev.y + Math.sin(a) * r, 0x9fe6ff, 0.2, 0.9, 0.3, 0.85);
        }
        this.shake = Math.max(this.shake, 0.12);
        break;
      }
      case 'missileImpact': {
        this.spawnExplosion(ev.x, ev.y, 1.0 + Math.min(2, ev.count) * 0.3, 'explosion');
        this.spawnRing(ev.x, ev.y, 0xff7a4d, 0.25, 1.8, 0.4, 0.9);
        this.shake = Math.max(this.shake, 0.2);
        break;
      }
      case 'grounded': {
        this.spawnRing(ev.x, ev.y, 0x9ff5e3, 0.18, 0.8, 0.3, 0.8);
        break;
      }
      case 'rocketEscape': {
        this.addBeam(ev.x, ev.y, ev.toX, ev.toY, '#ffb648', 0.16, 0.45);
        this.spawnRing(ev.x, ev.y, 0xffb648, 0.2, 0.9, 0.28, 0.85);
        break;
      }
      case 'barricadePlace': {
        this.spawnRing(ev.x + 0.5, ev.y + 0.5, 0xff6b7a, 0.22, 1.0, 0.4, 0.85);
        this.spawnExplosion(ev.x + 0.5, ev.y + 0.5, 0.5, 'wall');
        break;
      }
      case 'componentDestroyed':
        this.spawnExplosion(ev.x, ev.y, 1.4, 'explosion');
        this.shake = Math.max(this.shake, 0.32);
        break;
      case 'spawn':
        if (ev.boss) {
          this.spawnRing(ev.x, ev.y, 0xff5a66, 0.3, 2.6, 0.7, 0.85);
          this.shake = Math.max(this.shake, 0.14);
        }
        break;
      case 'place':
        this.spawnRing(ev.x + 0.5, ev.y + 0.5, 0x6fe7ff, 0.2, 0.95, 0.28, 0.75);
        break;
      case 'sell':
        this.spawnExplosion(ev.x + 0.5, ev.y + 0.5, 0.5, 'kinetic');
        break;
      case 'upgrade':
        this.spawnRing(ev.x + 0.5, ev.y + 0.5, 0xffd166, 0.2, 1.0, 0.35, 0.85);
        break;
      case 'basePlaced':
        this.spawnRing(ev.x + 2, ev.y + 2, 0x6fe7ff, 0.6, 4.4, 0.7, 0.8);
        break;
      case 'explore':
        this.spawnRing(this.camX, this.camY, 0x42ddf5, 1.0, 6.0, 0.6, 0.25);
        break;
      default:
        break;
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.ttl -= dt;
      if (b.ttl <= 0) {
        this.scene.remove(b.line);
        b.line.geometry.dispose();
        b.mat.dispose();
        this.beams.splice(i, 1);
      } else {
        b.mat.opacity = b.opacity * (b.ttl / b.max);
      }
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.ttl -= dt;
      if (r.ttl <= 0) {
        r.ttl = 0;
        r.mesh.visible = false;
        this.rings.splice(i, 1);
      } else {
        const p = 1 - r.ttl / r.max;
        const sc = r.from + (r.to - r.from) * (1 - Math.pow(1 - p, 2));
        r.mesh.scale.set(sc, sc, 1);
        r.mat.opacity = r.opacity * (1 - p);
      }
    }
    for (const p of this.particles) {
      if (!p.active) continue;
      p.ttl -= dt;
      if (p.ttl <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      const prog = 1 - p.ttl / p.max;
      const sc = p.size0 + (p.size1 - p.size0) * prog;
      p.mesh.scale.set(sc, sc, 1);
      p.mat.opacity = Math.pow(p.ttl / p.max, 1.15);
    }
  }

  // -------------------------------------------------------------------------
  // Frame render
  // -------------------------------------------------------------------------

  render(sim: Simulation, state: RenderState, dt: number, time: number, status: SimStatus): void {
    const safeDt = Math.min(dt, 0.05);
    const worldPerPixel = (this.halfH * 2) / this.camZoom / Math.max(1, this.height);
    const lineWidth = Math.max(0.01, worldPerPixel * 1.15);

    // Environment effects control ground shimmer, hazard pulse and deposit glow animation.
    const env = this.profile.environmentLevel;
    const worldTime = env >= 1 ? time : env > 0 ? time * 0.35 : 0;
    this.syncChunks(sim, worldTime, lineWidth);
    this.syncStructures(sim, safeDt, time);
    this.syncTerrain(sim, time, safeDt);
    // Low enemy detail updates visual transforms every other frame; the simulation stays at full rate.
    const enemyMod = this.profile.enemySyncModulo;
    this.enemySyncCounter = (this.enemySyncCounter + 1) % Math.max(1, enemyMod);
    if (enemyMod <= 1 || this.enemySyncCounter === 0) {
      this.syncEnemies(sim, enemyMod > 1 ? Math.min(0.1, safeDt * enemyMod) : safeDt, time);
    }
    this.syncAircraft(sim);
    this.syncProjectiles(sim, time);
    this.syncShadows(sim);
    this.syncOverlays(sim, state, time);
    this.updateEffects(safeDt);
    this.updateDamageNumbers(safeDt);
    this.updateTooltip(sim, state.warningHoverId);
    (this.glowMesh.material as THREE.MeshBasicMaterial).opacity =
      env >= 1 ? 0.48 + 0.16 * Math.sin(time * 2.2) : env > 0 ? 0.45 + 0.05 * Math.sin(time * 1.1) : 0.44;

    if (!this.settings.screenShake || this.settings.reducedMotion) this.shake = 0;
    let sx = 0;
    let sy = 0;
    if (this.shake > 0.002) {
      sx = (Math.random() - 0.5) * 2 * this.shake;
      sy = (Math.random() - 0.5) * 2 * this.shake;
      this.shake *= Math.exp(-dt * 8);
    } else {
      this.shake = 0;
    }
    this.camera.position.set(this.camX + sx, this.camY + sy, 50);
    this.camera.zoom = this.camZoom;
    this.camera.updateProjectionMatrix();

    if (status !== 'playing' && this.focusRing.visible) this.focusRing.visible = false;
    this.webgl.render(this.scene, this.camera);
  }

  dispose(): void {
    this.resizeObserver.disconnect();
    for (const v of this.enemyViews.values()) this.removeEnemyView(v);
    this.enemyViews.clear();
    for (const v of this.structureViews.values()) {
      this.scene.remove(v.group);
      v.baseMat?.dispose();
      v.headMat?.dispose();
      v.mountBaseMat?.dispose();
      if (v.extraMats) for (const m of v.extraMats) m.dispose();
      if (v.warning) {
        this.scene.remove(v.warning);
        v.warningMat?.dispose();
      }
      if (v.lowHp) {
        this.scene.remove(v.lowHp);
        v.lowHpMat?.dispose();
      }
    }
    this.structureViews.clear();
    for (const v of this.terrainViews.values()) this.scene.remove(v.group);
    this.terrainViews.clear();
    if (this.terrainMats) {
      this.terrainMats.waterTex.dispose();
      this.terrainMats.lavaTex.dispose();
      this.terrainMats.water.dispose();
      this.terrainMats.lava.dispose();
      this.terrainMats.waterBank.dispose();
      this.terrainMats.lavaBank.dispose();
      this.terrainMats.lavaGlow.dispose();
      this.terrainMats.lavaAmbient.dispose();
      this.terrainMats.waterSheen.dispose();
      this.terrainMats.waterSheenTex.dispose();
    }
    for (const m of this.aircraftViews.values()) {
      this.scene.remove(m);
      (m.material as THREE.MeshBasicMaterial).dispose();
    }
    this.aircraftViews.clear();
    for (const v of this.projectileViews.values()) {
      this.scene.remove(v.mesh);
      v.mat.dispose();
    }
    this.projectileViews.clear();
    for (const b of this.beams) {
      this.scene.remove(b.line);
      b.line.geometry.dispose();
      b.mat.dispose();
    }
    for (const v of this.chunkViews) {
      this.scene.remove(v.mesh);
      v.tex.dispose();
      v.mat.dispose();
      v.mesh.geometry.dispose();
    }
    this.chunkViews = [];
    this.chunkViewByKey.clear();
    for (const mesh of [this.rockMesh, this.crystalMesh, this.glowMesh, this.shadowMesh]) {
      this.scene.remove(mesh);
      (mesh.material as THREE.MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.ghostBaseMat.dispose();
    this.ghostPreviewBaseMat.dispose();
    this.ghostPreviewHeadMat.dispose();
    this.selectionRange.geometry.dispose();
    this.selectionRangeMat.dispose();
    this.selectionRangeFill.geometry.dispose();
    this.selectionRangeFillMat.dispose();
    for (const t of this.tex.all) t.dispose();
    this.plane.dispose();
    this.barGeo.dispose();
    this.webgl.dispose();
    this.damageLayer.remove();
    this.tooltipEl.remove();
    if (this.canvas.parentElement === this.container) this.container.removeChild(this.canvas);
  }
}

/** Returns a compact description of a turret's effective range for previews. */
export function enemyDisplayName(e: Enemy): string {
  return ENEMIES[e.type].name;
}
