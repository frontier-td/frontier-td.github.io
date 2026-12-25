import type {
  AirbaseStructure,
  BaseStructure,
  BossComponentDef,
  BossComponentState,
  DamageKind,
  Deposit,
  Eligibility,
  Enemy,
  EnemyType,
  FocusOrder,
  FrameId,
  GameRules,
  ImpactKind,
  ModifierId,
  Obstacle,
  PlayerAircraft,
  Projectile,
  ResourceType,
  RoadwayStructure,
  SerializedSim,
  SimEvent,
  SimStats,
  SimStatus,
  SpawnEntry,
  Structure,
  TargetingMode,
  TowerWarning,
  TrapKind,
  TurretConfig,
  TurretStats,
  TurretStructure,
  UpgradeStat,
  Vec2,
  WallStructure,
  WaveCombatStats,
  WaveRecord,
  WeaponDef,
  WeaponId,
} from './types';
import {
  AIRCRAFT_CAPACITY,
  AIRCRAFT_COST,
  AIRBASE_COST,
  AIRBASE_H,
  AIRBASE_HP,
  AIRBASE_W,
  ENEMIES,
  ENEMY_MOVEMENT,
  FRAMES,
  LAVA_COAT_DPS,
  LAVA_COAT_DURATION,
  MAX_UPGRADE_LEVEL,
  MODIFIERS,
  ROADWAY_COST,
  SELL_REFUND,
  TRAP_DEFS,
  WALL_COST,
  WALL_HP,
  WEAPONS,
  buildSpawnQueue,
  computeTurretStats,
  emptyMetrics,
  emptyUpgrades,
  terrainMoveCost,
  terrainSpeedFactor,
  turretCost,
  upgradeCost,
  waveBonus,
  waveScaling,
} from './content';
import {
  AUTO_EXPLORE_PER_WAVE,
  BASE_H,
  BASE_W,
  ChunkedWorld,
  DEPLOY_ANCHOR_MAX_X,
  DEPLOY_ANCHOR_MAX_Y,
  DEPLOY_ANCHOR_MIN,
  DEPLOY_REVEAL_RADIUS,
  RESOURCE_INFO,
  biomeLabel,
  cellKey,
  hash01,
  type Chunk,
} from './world';
import { bfsReach, cellId, findPath, type AStarResult, type Cell } from './pathfinding';
import { RNG } from './rng';
import { localId, canonicalId } from '../Game/Content/ContentIdentifier';
import { getCostResearchModifiers } from '../Game/Progression/researchEffects';

export const FIXED_DT = 1 / 60;
const BLOCK_SENTINEL = -2;
const PLAYER_AIRCRAFT_SPEED = 3.4;
const BURN_TICK = 0.25;
const MAX_EVENTS = 8000;
/** Saboteurs treat a wall cell as slightly more expensive than open ground so they breach direct walls instead of long detours. */
const WALL_BREACH_COST = 1.5;
/** Long-range weapons that fire into the battle; Null Saboteurs detour to wreck these emplacements. */
const SABOTAGE_WEAPONS: readonly WeaponId[] = ['railcannon', 'plasma_mortar', 'rocket_battery'];
const SABOTAGE_COST = 0.8;
const MAX_TURRET_METRICS_TIME = 600;

export type BuildableKind = 'wall' | 'turret' | 'airbase' | 'trap' | 'roadway';

export interface PlacementCheck {
  ok: boolean;
  reason?: string;
  cost: number;
  footprint: { x: number; y: number; w: number; h: number };
  hp: number;
}

export interface PlacementResult {
  ok: boolean;
  reason?: string;
  id?: number;
  cost?: number;
  x?: number;
  y?: number;
}

export interface DeploymentCheck {
  ok: boolean;
  reason?: string;
  footprint: { x: number; y: number; w: number; h: number };
  buildableNear: number;
}

export interface FocusReport {
  total: number;
  engaging: number;
  preparing: number;
  outOfRange: number;
  blocked: number;
  incompatible: number;
  destroyed: number;
}

export interface TurretStatusInfo {
  code: 'engaging' | 'preparing' | 'waiting' | 'scanning' | 'idle';
  label: string;
  targetId: number | null;
  targetName: string | null;
}

interface DamageOptions {
  armorPen: number;
  modifierId: ModifierId;
  sourceName: string;
  sourceId?: number;
  componentId?: string | null;
  isDot?: boolean;
  crit?: boolean;
  kind?: DamageKind;
}

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function emptyCombat(): WaveCombatStats {
  return { damage: 0, kills: 0, bySource: {}, byEnemyType: {} };
}

function cloneCombat(c: WaveCombatStats): WaveCombatStats {
  return { damage: c.damage, kills: c.kills, bySource: { ...c.bySource }, byEnemyType: { ...c.byEnemyType } };
}

function emptyStats(): SimStats {
  return {
    damageDealt: 0,
    damageBySource: {},
    kills: 0,
    killsByType: {},
    creditsEarned: 0,
    creditsSpent: 0,
    killCredits: 0,
    baseDamageTaken: 0,
    enemiesReachedBase: 0,
    wallsBuilt: 0,
    wallsLost: 0,
    wallsLostToSaboteur: 0,
    wallsLostToAircraft: 0,
    obstaclesDestroyed: 0,
    wavesCleared: 0,
    shotsFired: 0,
    componentKills: 0,
    timePlayed: 0,
  };
}

export function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export function angleDiff(target: number, current: number): number {
  return normalizeAngle(target - current);
}

/** World-space position of a boss component, rotated with the boss heading. */
export function bossComponentWorldPos(enemy: Enemy, compId: string): Vec2 | null {
  const def = ENEMIES[enemy.type].boss?.components.find((c) => c.id === compId);
  if (!def) return null;
  const c = Math.cos(enemy.angle);
  const s = Math.sin(enemy.angle);
  return { x: enemy.x + def.ox * c - def.oy * s, y: enemy.y + def.ox * s + def.oy * c };
}

export class Simulation {
  readonly rules: GameRules;
  rng: RNG;
  readonly world: ChunkedWorld;
  /** cellKey -> structure id (or BLOCK_SENTINEL while validating routes). */
  occupancy = new Map<string, number>();
  /** Numeric mirror of occupancy used by the A* hot path (avoids string keys per neighbour). */
  private occupancyNum = new Map<number, number>();
  /** Chunk lookup cache for route costing, keyed by numeric chunk coords. */
  private routeChunkCache = new Map<number, Chunk>();

  time = 0;
  tick = 0;
  credits: number;
  nextId = 2;
  gridVersion = 1;

  structures = new Map<number, Structure>();
  baseId = 1;
  enemies = new Map<number, Enemy>();
  projectiles: Projectile[] = [];
  playerAircraft: PlayerAircraft[] = [];
  focus: FocusOrder | null = null;
  status: SimStatus = 'playing';
  deploying = true;
  events: SimEvent[] = [];
  /** Per-enemy progress tracker used to recover any unit that stops making headway. */
  private stuckWatch = new Map<number, { x: number; y: number; t: number }>();
  /** Caps heavy A* route evaluations per simulation tick so periodic re-planning never causes a frame spike. */
  private routeBudget = 2;
  /**
   * Performance preference: maximum simultaneously active wave enemies (0 = unlimited).
   * Enforced by deferring new wave spawns, never by deleting enemies or skipping
   * wave completion. A wave still ends only after every queued enemy has spawned and been resolved.
   */
  maxActiveEnemies = 0;

  wave = 1;
  waveActive = false;
  spawnQueue: SpawnEntry[] = [];
  spawnCursor = 0;
  waveClock = 0;
  waveTotal = 0;
  waveSpawned = 0;
  waveKilled = 0;
  waveLeaked = 0;
  waveStartTime = 0;
  waveStartBaseDamage = 0;
  waveRewardCredits = 0;
  waveCombat: WaveCombatStats = emptyCombat();
  lastWaveCombat: WaveCombatStats = emptyCombat();

  stats: SimStats = emptyStats();
  waveHistory: WaveRecord[] = [];

  constructor(rules: GameRules, restoreWorld?: SerializedSim['world']) {
    this.rules = { ...rules };
    this.rng = new RNG(rules.seed);
    this.world = new ChunkedWorld(rules.seed, restoreWorld);
    this.credits = rules.startingCredits;
    this.deploying = !restoreWorld || restoreWorld.baseX === null;
  }

  // -------------------------------------------------------------------------
  // Basic helpers
  // -------------------------------------------------------------------------

  allocId(): number {
    return this.nextId++;
  }

  hasBase(): boolean {
    return this.structures.has(this.baseId);
  }

  getBase(): BaseStructure {
    const base = this.structures.get(this.baseId);
    if (!base || base.kind !== 'base') throw new Error('No command base has been founded yet');
    return base;
  }

  baseHp(): number {
    const base = this.structures.get(this.baseId);
    return base ? base.hp : 0;
  }

  structureAtCell(x: number, y: number): Structure | undefined {
    const id = this.occupancy.get(cellKey(x, y));
    if (id === undefined || id < 0) return undefined;
    return this.structures.get(id);
  }

  isBaseCell(x: number, y: number): boolean {
    const b = this.structures.get(this.baseId);
    if (!b) return false;
    return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
  }

  isBaseAdjacent(x: number, y: number): boolean {
    const b = this.structures.get(this.baseId);
    if (!b) return false;
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return false;
    return this.isBaseCell(x + 1, y) || this.isBaseCell(x - 1, y) || this.isBaseCell(x, y + 1) || this.isBaseCell(x, y - 1);
  }

  distanceToBase(x: number, y: number): number {
    const b = this.structures.get(this.baseId);
    if (!b) return Infinity;
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
    return Math.hypot(dx, dy);
  }

  private fillOccupancy(s: { x: number; y: number; w: number; h: number }, id: number): void {
    for (let yy = s.y; yy < s.y + s.h; yy++) {
      for (let xx = s.x; xx < s.x + s.w; xx++) {
        this.occupancy.set(cellKey(xx, yy), id);
        this.occupancyNum.set(cellId(xx, yy), id);
      }
    }
  }

  private clearOccupancy(s: { id: number; x: number; y: number; w: number; h: number }): void {
    for (let yy = s.y; yy < s.y + s.h; yy++) {
      for (let xx = s.x; xx < s.x + s.w; xx++) {
        const k = cellKey(xx, yy);
        if (this.occupancy.get(k) === s.id) this.occupancy.delete(k);
        if (this.occupancyNum.get(cellId(xx, yy)) === s.id) this.occupancyNum.delete(cellId(xx, yy));
      }
    }
  }

  emit(ev: SimEvent): void {
    this.events.push(ev);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - Math.floor(MAX_EVENTS * 0.8));
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  // -------------------------------------------------------------------------
  // Deployment: player-chosen starting base location
  // -------------------------------------------------------------------------

  canFoundBase(anchorX: number, anchorY: number): DeploymentCheck {
    const footprint = { x: anchorX, y: anchorY, w: BASE_W, h: BASE_H };
    const buildableNear = this.countBuildableAround(anchorX, anchorY);
    const fail = (reason: string): DeploymentCheck => ({ ok: false, reason, footprint, buildableNear });
    if (!this.deploying) return fail('The command base is already established');
    // Anywhere inside the starting area, inset 2 cells from its edge for spawning clearance.
    if (anchorX < DEPLOY_ANCHOR_MIN || anchorX > DEPLOY_ANCHOR_MAX_X || anchorY < DEPLOY_ANCHOR_MIN || anchorY > DEPLOY_ANCHOR_MAX_Y) {
      return fail('Outside the deployment zone — the base must fit inside the starting area, inset 2 cells from its edge');
    }
    for (let yy = anchorY; yy < anchorY + BASE_H; yy++) {
      for (let xx = anchorX; xx < anchorX + BASE_W; xx++) {
        if (!this.world.isExplored(xx, yy)) return fail('Outside the revealed area');
        if (this.world.obstacleAt(xx, yy)) return fail('Blocked by a natural obstacle');
        if (this.world.depositAt(xx, yy)) return fail('A resource deposit is in the way');
        const t = this.world.terrainAt(xx, yy);
        if (t === 2) return fail('Hazardous terrain — choose buildable ground');
      }
    }
    return { ok: true, footprint, buildableNear };
  }

  private countBuildableAround(anchorX: number, anchorY: number): number {
    const cx = anchorX + Math.floor(BASE_W / 2);
    const cy = anchorY + Math.floor(BASE_H / 2);
    let count = 0;
    for (let y = cy - 5; y <= cy + 4; y++) {
      for (let x = cx - 5; x <= cx + 4; x++) {
        if (!this.world.isExplored(x, y)) continue;
        if (this.world.terrainAt(x, y) !== 0) continue;
        if (this.world.obstacleAt(x, y) || this.world.depositAt(x, y)) continue;
        count++;
      }
    }
    return count;
  }

  private ringCells(fp: { x: number; y: number; w: number; h: number }): Cell[] {
    const cells: Cell[] = [];
    const seen = new Set<string>();
    for (let y = fp.y - 1; y <= fp.y + fp.h; y++) {
      for (let x = fp.x - 1; x <= fp.x + fp.w; x++) {
        if (x >= fp.x && x < fp.x + fp.w && y >= fp.y && y < fp.y + fp.h) continue;
        let adjacent = false;
        for (const [dx, dy] of DIRS) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= fp.x && nx < fp.x + fp.w && ny >= fp.y && ny < fp.y + fp.h) adjacent = true;
        }
        if (!adjacent) continue;
        const k = cellKey(x, y);
        if (seen.has(k)) continue;
        seen.add(k);
        cells.push({ x, y });
      }
    }
    return cells;
  }

  /** Finds a valid base anchor near (preferX, preferY) anywhere in the deployment bounds. */
  findValidBaseAnchor(preferX = -2, preferY = -2): { x: number; y: number } | null {
    let best: { x: number; y: number; d: number } | null = null;
    for (let ay = DEPLOY_ANCHOR_MIN; ay <= DEPLOY_ANCHOR_MAX_Y; ay++) {
      for (let ax = DEPLOY_ANCHOR_MIN; ax <= DEPLOY_ANCHOR_MAX_X; ax++) {
        if (!this.canFoundBase(ax, ay).ok) continue;
        const d = Math.hypot(ax - preferX, ay - preferY);
        if (!best || d < best.d) best = { x: ax, y: ay, d };
      }
    }
    return best ? { x: best.x, y: best.y } : null;
  }

  foundBase(anchorX: number, anchorY: number): PlacementResult {
    const check = this.canFoundBase(anchorX, anchorY);
    if (!check.ok) return { ok: false, reason: check.reason };
    const base: BaseStructure = {
      id: this.baseId,
      kind: 'base',
      x: anchorX,
      y: anchorY,
      w: BASE_W,
      h: BASE_H,
      hp: this.rules.baseHealth,
      maxHp: this.rules.baseHealth,
    };
    this.structures.set(base.id, base);
    this.fillOccupancy(base, base.id);
    this.world.foundBase(anchorX, anchorY);
    this.deploying = false;
    this.gridVersion++;
    this.emit({ type: 'basePlaced', x: anchorX, y: anchorY });
    return { ok: true, id: base.id, x: anchorX, y: anchorY };
  }

  deploymentDeposits(): { deposit: Deposit; distance: number }[] {
    const list = this.world.depositsNear(0, 0, DEPLOY_REVEAL_RADIUS);
    const seen = new Set<string>();
    const out: { deposit: Deposit; distance: number }[] = [];
    for (const dep of list) {
      if (seen.has(dep.id)) continue;
      seen.add(dep.id);
      const dist = Math.min(...dep.cells.map((c) => Math.round(Math.hypot(c.x + 0.5, c.y + 0.5))));
      out.push({ deposit: dep, distance: dist });
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  // -------------------------------------------------------------------------
  // Route checks and placement
  // -------------------------------------------------------------------------

  private passableForRoute(x: number, y: number): boolean {
    if (!this.world.isExplored(x, y)) return false;
    const id = this.occupancy.get(cellKey(x, y));
    if (id !== undefined) {
      // Vanishing roadways are drivable traps, not obstacles: they never block a route.
      const s = id >= 0 ? this.structures.get(id) : undefined;
      if (!s || s.kind !== 'roadway') return false;
    }
    return this.world.isPassableTerrain(x, y);
  }

  /** True when the base can still be reached from at least one point on the explored frontier. */
  routesIntact(extraBlock?: { x: number; y: number; w: number; h: number }): boolean {
    const base = this.structures.get(this.baseId);
    if (!base || base.kind !== 'base') return false;
    const blocked: string[] = [];
    if (extraBlock) {
      for (let yy = extraBlock.y; yy < extraBlock.y + extraBlock.h; yy++) {
        for (let xx = extraBlock.x; xx < extraBlock.x + extraBlock.w; xx++) {
          const k = cellKey(xx, yy);
          if (!this.occupancy.has(k)) {
            this.occupancy.set(k, BLOCK_SENTINEL);
            blocked.push(k);
          }
        }
      }
    }
    const ring = this.ringCells(base).filter((c) => this.passableForRoute(c.x, c.y));
    let ok = false;
    if (ring.length > 0) {
      ok = bfsReach({
        starts: ring,
        passable: (x, y) => this.passableForRoute(x, y),
        found: (x, y) => this.world.isBoundaryCell(x, y),
        maxVisited: 90000,
      });
    }
    for (const k of blocked) this.occupancy.delete(k);
    return ok;
  }

  footprintFor(kind: BuildableKind, cx: number, cy: number): { x: number; y: number; w: number; h: number } {
    if (kind === 'airbase') {
      return { x: cx - Math.floor(AIRBASE_W / 2), y: cy - Math.floor(AIRBASE_H / 2), w: AIRBASE_W, h: AIRBASE_H };
    }
    return { x: cx, y: cy, w: 1, h: 1 };
  }

  costFor(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): number {
    if (kind === 'wall') return Math.max(0, Math.round(WALL_COST * getCostResearchModifiers('walls', 'core:wall').costMult));
    if (kind === 'airbase') return Math.max(0, Math.round(AIRBASE_COST * getCostResearchModifiers('walls', 'core:airbase').costMult));
    if (kind === 'roadway') return Math.max(0, Math.round(TRAP_DEFS.roadway.cost * getCostResearchModifiers('traps', 'core:roadway').costMult));
    if (kind === 'trap') {
      const chosen = trapType ?? 'roadway';
      return Math.max(0, Math.round(TRAP_DEFS[chosen].cost * getCostResearchModifiers('traps', canonicalId(chosen)).costMult));
    }
    return config ? turretCost(config) : 0;
  }

  hpFor(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): number {
    if (kind === 'wall') return Math.round(WALL_HP * getCostResearchModifiers('walls', 'core:wall').hpMult);
    if (kind === 'airbase') return Math.round(AIRBASE_HP * getCostResearchModifiers('walls', 'core:airbase').hpMult);
    if (kind === 'roadway') return Math.round(TRAP_DEFS.roadway.hp * getCostResearchModifiers('traps', 'core:roadway').hpMult);
    if (kind === 'trap') {
      const chosen = trapType ?? 'roadway';
      return Math.round(TRAP_DEFS[chosen].hp * getCostResearchModifiers('traps', canonicalId(chosen)).hpMult);
    }
    return config ? FRAMES[config.frameId].hp : 0;
  }

  canPlace(kind: BuildableKind, cx: number, cy: number, config?: TurretConfig, trapType?: TrapKind): PlacementCheck {
    const fp = this.footprintFor(kind, cx, cy);
    const cost = this.costFor(kind, config, trapType);
    const hp = this.hpFor(kind, config, trapType);
    const isTrap = kind === 'trap' || kind === 'roadway';
    const fail = (reason: string): PlacementCheck => ({ ok: false, reason, cost, footprint: fp, hp });
    if (this.deploying) return fail('Deploy the command base first');
    if (this.status !== 'playing') return fail('Mission ended');
    if (kind === 'airbase' && !this.rules.aircraftEnabled) return fail('Aircraft system is disabled in these rules');
    if (kind === 'airbase' && this.firstAirbase()) return fail('Only one Airbase may be operational');
    if (kind === 'turret' && !config) return fail('Missing turret configuration');

    for (let yy = fp.y; yy < fp.y + fp.h; yy++) {
      for (let xx = fp.x; xx < fp.x + fp.w; xx++) {
        if (!this.world.isExplored(xx, yy)) return fail('Outside explored area — explore further first');
        const terrain = this.world.terrainAt(xx, yy);
        // Rough/uneven ground can be built on — it is a movement challenge for enemies, not a building ban.
        if (terrain === 2) return fail('Hazardous terrain — cannot build here');
        if (this.world.obstacleAt(xx, yy)) return fail('Blocked by a natural obstacle');
        if (this.world.depositAt(xx, yy)) return fail('Resource deposit in the way');
        if (this.occupancy.has(cellKey(xx, yy))) return fail('Cell occupied');
      }
    }
    // No part of a structure may be placed on top of an enemy (ground or air), even if that
    // enemy's centre is in an adjacent cell and only its body overlaps this footprint.
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const radius = Math.max(0.42, e.size * 0.5);
      const nx = Math.max(fp.x, Math.min(e.x, fp.x + fp.w));
      const ny = Math.max(fp.y, Math.min(e.y, fp.y + fp.h));
      if (Math.hypot(e.x - nx, e.y - ny) < radius + 0.08) return fail('Enemy in the way');
    }
    if (this.credits < cost) return fail(`Insufficient credits — need £${Math.ceil(cost - this.credits)} more`);
    // Traps are drivable, so they never seal a route.
    if (!isTrap && !this.routesIntact(fp)) return fail('Denied — permanent construction cannot seal the last route to the base');
    return { ok: true, cost, footprint: fp, hp };
  }

  placeStructure(kind: BuildableKind, cx: number, cy: number, config?: TurretConfig, trapType?: TrapKind): PlacementResult {
    const check = this.canPlace(kind, cx, cy, config, trapType);
    if (!check.ok) return { ok: false, reason: check.reason };
    const id = this.allocId();
    const fp = check.footprint;
    const common = { id, x: fp.x, y: fp.y, w: fp.w, h: fp.h, hp: check.hp, maxHp: check.hp };
    const isTrap = kind === 'trap' || kind === 'roadway';
    let s: Structure;
    if (kind === 'wall') {
      s = { ...common, kind: 'wall' } satisfies WallStructure;
    } else if (kind === 'airbase') {
      s = { ...common, kind: 'airbase', totalCost: check.cost } satisfies AirbaseStructure;
    } else if (isTrap) {
      const chosen: TrapKind = kind === 'roadway' ? 'roadway' : (trapType ?? 'roadway');
      s = {
        ...common,
        kind: 'roadway',
        trapType: chosen,
        totalCost: check.cost,
        passes: 0,
        cooldown: 0,
        seen: [],
        snaps: 0,
        level: 0,
      } satisfies RoadwayStructure;
    } else {
      const cfg = config as TurretConfig;
      s = {
        ...common,
        kind: 'turret',
        config: { ...cfg, policy: cfg.policy ?? 'closest' },
        upgrades: emptyUpgrades(),
        totalCost: check.cost,
        cooldown: 0,
        angle: -Math.PI / 2,
        targetId: null,
        thinkTimer: 0,
        shotsFired: 0,
        shotsHit: 0,
        kills: 0,
        damageDealt: 0,
        waveDamage: 0,
        lastWaveDamage: 0,
        metrics: emptyMetrics(),
        lastMetrics: emptyMetrics(),
      } satisfies TurretStructure;
    }
    this.credits -= check.cost;
    this.stats.creditsSpent += check.cost;
    this.structures.set(id, s);
    this.fillOccupancy(s, id);
    this.gridVersion++;
    if (kind === 'wall') this.stats.wallsBuilt++;
    const placedEntity = s.kind === 'turret' ? s.config.weaponId : s.kind === 'roadway' ? s.trapType : undefined;
    this.emit({ type: 'place', kind: s.kind, x: fp.x, y: fp.y, ...(placedEntity !== undefined ? { entityId: placedEntity } : {}) });
    return { ok: true, id, cost: check.cost, x: fp.x, y: fp.y };
  }

  sellValue(s: Structure): number {
    if (s.kind === 'base' || s.kind === 'wall') return Math.floor(WALL_COST * SELL_REFUND);
    return Math.floor(s.totalCost * SELL_REFUND);
  }

  sellStructure(id: number): { ok: boolean; refund?: number; reason?: string } {
    const s = this.structures.get(id);
    if (!s) return { ok: false, reason: 'Structure not found' };
    if (s.kind === 'base') return { ok: false, reason: 'The base cannot be sold' };
    const refund = this.sellValue(s);
    this.credits += refund;
    this.stats.creditsEarned += refund;
    this.removeStructure(id);
    if (s.kind === 'airbase') this.playerAircraft = this.playerAircraft.filter((a) => a.airbaseId !== id);
    this.emit({ type: 'sell', x: s.x, y: s.y });
    return { ok: true, refund };
  }

  upgradeTurret(id: number, stat: UpgradeStat): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'turret') return { ok: false, reason: 'Not a turret' };
    const level = s.upgrades[stat];
    if (level >= MAX_UPGRADE_LEVEL) return { ok: false, reason: 'Already at maximum level' };
    const cost = upgradeCost(s.totalCost, level);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${cost}` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.upgrades[stat] = level + 1;
    s.totalCost += cost;
    const hpGain = Math.round(FRAMES[s.config.frameId].hp * 0.12);
    s.maxHp += hpGain;
    s.hp = Math.min(s.maxHp, s.hp + hpGain);
    // Let the player see fresh performance data after investing in the tower.
    s.lastMetrics = emptyMetrics();
    s.metrics = emptyMetrics();
    this.emit({ type: 'upgrade', x: s.x, y: s.y, entityId: s.config.weaponId, structureKind: 'turret' });
    return { ok: true, cost };
  }

  /** Upgrades a Vanishing Roadway to offset the late-wave slowdown (max level 3). */
  upgradeRoadway(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'roadway') return { ok: false, reason: 'Not a vanishing roadway' };
    const level = s.level ?? 0;
    if (level >= MAX_UPGRADE_LEVEL) return { ok: false, reason: 'Already at maximum level' };
    const cost = this.roadwayUpgradeCost(level);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.totalCost += cost;
    s.level = level + 1;
    this.emit({ type: 'upgrade', x: s.x, y: s.y, entityId: s.trapType, structureKind: 'roadway' });
    return { ok: true, cost };
  }

  repairCostFor(s: Structure): number {
    const missing = Math.max(0, s.maxHp - s.hp);
    if (missing <= 0) return 0;
    return Math.max(1, Math.ceil(missing * 0.5));
  }

  repairStructure(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s) return { ok: false, reason: 'Structure not found' };
    const cost = this.repairCostFor(s);
    if (cost <= 0) return { ok: false, reason: 'Structure is undamaged' };
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${cost}` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.hp = s.maxHp;
    this.emit({ type: 'toast', text: 'Structure repaired', tone: 'good' });
    return { ok: true, cost };
  }

  repairBaseCost(): number {
    return this.hasBase() ? this.repairCostFor(this.getBase()) : 0;
  }

  repairBase(): { ok: boolean; reason?: string; cost?: number } {
    if (!this.hasBase()) return { ok: false, reason: 'No base yet' };
    return this.repairStructure(this.baseId);
  }

  setTurretPolicy(id: number, policy: TurretConfig['policy']): boolean {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'turret') return false;
    s.config.policy = policy;
    s.thinkTimer = 0;
    return true;
  }

  // -------------------------------------------------------------------------
  // Exploration (free, unlimited, every direction) and aircraft
  // -------------------------------------------------------------------------

  /** Reveals another ring of territory around the base. Always free. */
  exploreFurther(): { ok: boolean; reason?: string; cost?: number; radius?: number } {
    if (this.deploying) return { ok: false, reason: 'Deploy the base first' };
    this.world.exploreOnce();
    this.gridVersion++;
    this.emit({ type: 'explore', radius: this.world.exploreRadius });
    return { ok: true, cost: 0, radius: this.world.exploreRadius };
  }

  exploredSpan(): number {
    return this.world.exploreSpan();
  }

  aircraftCount(): number {
    return this.playerAircraft.length;
  }

  buildAircraft(): { ok: boolean; reason?: string; cost?: number } {
    if (!this.rules.aircraftEnabled) return { ok: false, reason: 'Aircraft system is disabled in these rules' };
    const airbase = this.firstAirbase();
    if (!airbase) return { ok: false, reason: 'Construct an Airbase first' };
    if (this.playerAircraft.length >= AIRCRAFT_CAPACITY) return { ok: false, reason: `Airbase wing is full (${AIRCRAFT_CAPACITY})` };
    if (this.credits < AIRCRAFT_COST) return { ok: false, reason: `Insufficient credits — need £${AIRCRAFT_COST}` };
    this.credits -= AIRCRAFT_COST;
    this.stats.creditsSpent += AIRCRAFT_COST;
    const id = this.allocId();
    this.playerAircraft.push({
      id,
      x: airbase.x + airbase.w / 2,
      y: airbase.y + airbase.h / 2,
      angle: 0,
      cooldown: 0,
      targetId: null,
      orbitAngle: this.playerAircraft.length * 2.1,
      airbaseId: airbase.id,
    });
    this.emit({ type: 'toast', text: 'Interceptor launched — autonomous air cover active', tone: 'good' });
    return { ok: true, cost: AIRCRAFT_COST };
  }

  firstAirbase(): AirbaseStructure | null {
    for (const s of this.structures.values()) if (s.kind === 'airbase') return s;
    return null;
  }

  /** There are no mandatory per-wave upkeep charges. Kept for API compatibility. */
  totalUpkeep(): number {
    return 0;
  }

  /**
   * Sets the performance cap on simultaneously active wave enemies. 0 restores
   * the engine default (unlimited). Existing enemies are never removed; new
   * spawns wait in the existing wave queue until room frees up.
   */
  setMaxActiveEnemies(limit: number): void {
    if (!Number.isFinite(limit) || limit <= 0) {
      this.maxActiveEnemies = 0;
      return;
    }
    this.maxActiveEnemies = Math.max(1, Math.floor(limit));
  }

  // -------------------------------------------------------------------------
  // Waves — starting and advancing is always free
  // -------------------------------------------------------------------------

  startWave(): { ok: boolean; reason?: string; upkeep?: number } {
    if (this.deploying) return { ok: false, reason: 'Deploy the command base first' };
    if (this.status !== 'playing') return { ok: false, reason: 'Mission ended' };
    if (this.waveActive) return { ok: false, reason: 'A wave is already in progress' };
    this.spawnQueue = buildSpawnQueue(this.wave, this.rules);
    this.spawnCursor = 0;
    this.waveClock = 0;
    this.waveTotal = this.spawnQueue.length;
    this.waveSpawned = 0;
    this.waveKilled = 0;
    this.waveLeaked = 0;
    this.waveStartTime = this.time;
    this.waveStartBaseDamage = this.stats.baseDamageTaken;
    this.waveRewardCredits = 0;
    this.waveCombat = emptyCombat();
    for (const s of this.structures.values()) {
      if (s.kind === 'turret') {
        s.waveDamage = 0;
        s.metrics = emptyMetrics();
      }
    }
    this.waveActive = true;
    this.emit({ type: 'waveStart', wave: this.wave });
    return { ok: true, upkeep: 0 };
  }

  waveRemaining(): number {
    if (!this.waveActive) return 0;
    return Math.max(0, this.waveTotal - this.waveSpawned) + this.enemies.size;
  }

  private finishWave(): void {
    const wave = this.wave;
    const bonus = waveBonus(wave);
    this.waveActive = false;
    this.credits += bonus;
    this.stats.creditsEarned += bonus;
    this.stats.wavesCleared++;
    for (const s of this.structures.values()) {
      if (s.kind === 'turret') {
        s.lastWaveDamage = s.waveDamage;
        s.lastMetrics = { ...s.metrics };
      }
    }
    this.lastWaveCombat = cloneCombat(this.waveCombat);
    this.world.autoExplore(AUTO_EXPLORE_PER_WAVE);
    this.waveHistory.push({
      wave,
      duration: Math.round((this.time - this.waveStartTime) * 10) / 10,
      kills: this.waveKilled,
      baseDamage: Math.round((this.stats.baseDamageTaken - this.waveStartBaseDamage) * 10) / 10,
      creditsEarned: this.waveRewardCredits + bonus,
      bonus,
    });
    this.emit({ type: 'waveClear', wave, bonus });
    if (this.rules.totalWaves > 0 && wave >= this.rules.totalWaves) {
      this.status = 'victory';
      this.emit({ type: 'gameOver', victory: true });
    } else {
      this.wave++;
    }
  }

  // -------------------------------------------------------------------------
  // Focus target
  // -------------------------------------------------------------------------

  setFocus(enemyId: number, mode: Exclude<TargetingMode, 'autonomous'>, componentId: string | null = null): boolean {
    const e = this.enemies.get(enemyId);
    if (!e || !e.alive) return false;
    let comp = componentId;
    if (comp) {
      const c = e.boss?.components.find((x) => x.id === comp);
      if (!c || c.destroyed) comp = null;
    }
    this.focus = { enemyId, componentId: comp, mode };
    this.emit({ type: 'focus', enemyId, mode });
    return true;
  }

  clearFocus(): void {
    if (!this.focus) return;
    this.focus = null;
    this.emit({ type: 'focus', enemyId: null, mode: 'autonomous' });
  }

  private validateFocus(): void {
    if (!this.focus) return;
    const e = this.enemies.get(this.focus.enemyId);
    if (!e || !e.alive) {
      this.focus = null;
      this.emit({ type: 'focus', enemyId: null, mode: 'autonomous' });
      return;
    }
    if (this.focus.componentId) {
      const c = e.boss?.components.find((x) => x.id === this.focus?.componentId);
      if (!c || c.destroyed) {
        this.focus.componentId = null;
        this.emit({ type: 'focus', enemyId: e.id, mode: this.focus.mode });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Eligibility, line of sight and targeting
  // -------------------------------------------------------------------------

  eligibility(t: TurretStructure, e: Enemy, componentId: string | null, stats?: TurretStats): Eligibility {
    const st = stats ?? computeTurretStats(t.config, t.upgrades);
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    const distance = Math.hypot(e.x - cx, e.y - cy);
    if (e.air && !st.canHitAir) return { eligible: false, reason: 'incompatible', distance };
    if (distance > st.range + 1e-6) return { eligible: false, reason: 'out_of_range', distance };
    if (componentId) {
      const c = e.boss?.components.find((x) => x.id === componentId);
      if (!c || c.destroyed) return { eligible: false, reason: 'component_destroyed', distance };
    }
    if (st.requiresLos && !this.hasLineOfSight(cx, cy, e.x, e.y, t.id)) return { eligible: false, reason: 'blocked', distance };
    return { eligible: true, reason: 'ok', distance };
  }

  hasLineOfSight(x0: number, y0: number, x1: number, y1: number, sourceId: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.2) return true;
    const steps = Math.max(2, Math.ceil(dist * 6));
    const tx = Math.floor(x1);
    const ty = Math.floor(y1);
    for (let i = 1; i < steps; i++) {
      const px = x0 + (dx * i) / steps;
      const py = y0 + (dy * i) / steps;
      const cx = Math.floor(px);
      const cy = Math.floor(py);
      if (cx === tx && cy === ty) continue;
      if (this.world.isSightBlocked(cx, cy)) return false;
      const sid = this.occupancy.get(cellKey(cx, cy));
      if (sid !== undefined && sid >= 0 && sid !== sourceId) return false;
    }
    return true;
  }

  private priorityRank(type: EnemyType): number {
    switch (type) {
      case 'colossus':
        return 0;
      case 'siege':
        return 1;
      case 'tank':
        return 2;
      case 'saboteur':
        return 3;
      case 'bomber':
        return 4;
      case 'swarm':
        return 5;
      default:
        return 6;
    }
  }

  private pickAutonomousTarget(t: TurretStructure, stats: TurretStats): Enemy | undefined {
    let best: Enemy | undefined;
    let bestScore = Infinity;
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const elig = this.eligibility(t, e, null, stats);
      if (!elig.eligible) continue;
      let score: number;
      switch (t.config.policy) {
        case 'strongest':
          score = -e.hp;
          break;
        case 'weakest':
          score = e.hp;
          break;
        case 'fastest':
          score = -(e.speed * (this.time < e.slowUntil ? e.slowFactor : 1));
          break;
        case 'siege_first':
          score = this.priorityRank(e.type) * 10000 + elig.distance;
          break;
        case 'closest':
        default:
          score = elig.distance;
          break;
      }
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  private recordTurretMetrics(t: TurretStructure, stats: TurretStats, window: number): void {
    if (!this.waveActive) return;
    let eligibleExists = false;
    let blockedExists = false;
    let incompatibleExists = false;
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - cx, e.y - cy);
      if (d > stats.range + 1.2) continue;
      if (e.air && !stats.canHitAir) {
        if (d <= stats.range + 0.5) incompatibleExists = true;
        continue;
      }
      if (d > stats.range) continue;
      if (stats.requiresLos && !this.hasLineOfSight(cx, cy, e.x, e.y, t.id)) {
        blockedExists = true;
        continue;
      }
      eligibleExists = true;
      break;
    }
    if (eligibleExists) t.metrics.eligibleTime += window;
    else if (blockedExists) t.metrics.blockedTime += window;
    else if (incompatibleExists) t.metrics.incompatibleTime += window;
    t.metrics.time = Math.min(MAX_TURRET_METRICS_TIME, t.metrics.time + window);
  }

  private updateTurret(t: TurretStructure, dt: number): void {
    const stats = computeTurretStats(t.config, t.upgrades);
    t.cooldown = Math.max(0, t.cooldown - dt);
    t.thinkTimer -= dt;
    const focus = this.focus;
    if (t.thinkTimer <= 0) {
      const window = 0.1 + (t.id % 5) * 0.015;
      this.recordTurretMetrics(t, stats, window);
      t.thinkTimer = window;
      const cur = t.targetId !== null ? this.enemies.get(t.targetId) : undefined;
      const curOk = !!cur && cur.alive && this.eligibility(t, cur, null, stats).eligible;
      const f = focus ? this.enemies.get(focus.enemyId) : undefined;
      const fOk = !!f && f.alive && this.eligibility(t, f, focus?.componentId ?? null, stats).eligible;
      let chosen: Enemy | undefined;
      if (focus && fOk) chosen = f;
      else if (focus && focus.mode === 'exclusive') chosen = undefined;
      else chosen = curOk ? cur : this.pickAutonomousTarget(t, stats);
      t.targetId = chosen ? chosen.id : null;
    }
    if (t.targetId === null) return;
    const target = this.enemies.get(t.targetId);
    if (!target || !target.alive) {
      t.thinkTimer = Math.min(t.thinkTimer, 0.03);
      return;
    }
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    const desired = Math.atan2(target.y - cy, target.x - cx);
    const diff = angleDiff(desired, t.angle);
    const rate = stats.turnRate * dt;
    t.angle = Math.abs(diff) <= rate ? desired : normalizeAngle(t.angle + Math.sign(diff) * rate);
    if (t.cooldown > 0) return;
    if (Math.abs(angleDiff(desired, t.angle)) > 0.14) return;
    const componentId = focus && focus.enemyId === target.id && focus.componentId ? focus.componentId : null;
    const elig = this.eligibility(t, target, componentId, stats);
    if (!elig.eligible) return;
    this.fireTurret(t, target, stats, componentId);
    t.cooldown = 1 / stats.fireRate;
  }

  /** Coats a ground vehicle in molten rock: a strong, sticky burn that refreshes on every hit. */
  private coatInLava(e: Enemy, sourceId?: number): void {
    if (!e.alive) return;
    e.burnUntil = Math.max(e.burnUntil, this.time + LAVA_COAT_DURATION);
    e.burnDps = Math.max(e.burnDps, LAVA_COAT_DPS);
    if (sourceId !== undefined) e.burnSourceId = sourceId;
    if (e.burnTick <= 0) e.burnTick = BURN_TICK;
  }

  private registerTurretHit(t: TurretStructure): void {
    t.shotsHit++;
    t.metrics.hits++;
  }

  private canGroundOccupy(x: number, y: number): boolean {
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const s = this.structureAtCell(cx, cy);
    if (s && s.kind !== 'roadway') return false;
    return this.world.isPassableTerrain(cx, cy);
  }

  /** Carries a ground enemy away from the base along the radial line, stopping at obstacles. Bosses resist. */
  private pushEnemyAway(e: Enemy, distance: number): number {
    if (e.air || e.boss) return 0;
    const base = this.structures.get(this.baseId);
    if (!base) return 0;
    const bcx = base.x + base.w / 2;
    const bcy = base.y + base.h / 2;
    let dx = e.x - bcx;
    let dy = e.y - bcy;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    const weight = e.type === 'tank' || e.type === 'siege' ? 0.6 : 1;
    let remaining = distance * weight;
    let nx = e.x;
    let ny = e.y;
    while (remaining > 0.04) {
      const step = Math.min(0.22, remaining);
      const tx = nx + dx * step;
      const ty = ny + dy * step;
      if (!this.canGroundOccupy(tx, ty)) break;
      nx = tx;
      ny = ty;
      remaining -= step;
    }
    const moved = Math.hypot(nx - e.x, ny - e.y);
    if (moved > 0.02) {
      e.x = nx;
      e.y = ny;
      // Force a fresh route from the new position on the next tick.
      e.path = null;
      e.pathIndex = 0;
      e.pathVersion = this.gridVersion;
    }
    return moved;
  }

  private fireTurret(t: TurretStructure, target: Enemy, stats: TurretStats, componentId: string | null): void {
    t.shotsFired++;
    t.metrics.shots++;
    this.stats.shotsFired++;
    const weapon = WEAPONS[t.config.weaponId];
    const modifierId = weapon.innateModifier ?? t.config.modifierId;
    const hitKind = this.weaponDamageKind(weapon);
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    const mx = cx + Math.cos(t.angle) * 0.42;
    const my = cy + Math.sin(t.angle) * 0.42;
    const crit = this.rng.chance(stats.critChance);
    const damage = stats.damage * (crit ? stats.critMult : 1);
    if (localId(weapon.id) === 'tornado_tower') {
      // Whirlwind centred on the target: light damage plus a push away from the base for nearby ground vehicles.
      this.emit({ type: 'shot', family: 'wind', beam: false, fromX: mx, fromY: my, toX: target.x, toY: target.y, color: weapon.color });
      const victims: Enemy[] = [];
      for (const e of this.enemies.values()) {
        if (!e.alive || e.air) continue;
        if (Math.hypot(e.x - target.x, e.y - target.y) <= 2.0 + e.size * 0.3) victims.push(e);
      }
      let anyDealt = false;
      let pushed = 0;
      const pushDistance = 2.4 + t.upgrades.damage * 0.35;
      for (const e of victims) {
        const dealt = this.applyDamage(e, damage, {
          armorPen: stats.armorPen,
          modifierId,
          sourceName: weapon.name,
          sourceId: t.id,
          componentId: e.id === target.id ? componentId : null,
          crit,
          kind: hitKind,
        });
        if (dealt > 0) anyDealt = true;
        if (e.alive) {
          const moved = this.pushEnemyAway(e, pushDistance);
          if (moved > 0.15) {
            pushed++;
            this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.65, kind: 'wind' });
          }
        }
        if (this.status !== 'playing') return;
      }
      if (anyDealt) this.registerTurretHit(t);
      if (pushed > 0 || victims.length === 0) this.emit({ type: 'impact', x: target.x, y: target.y, radius: 1.9, kind: 'wind' });
      return;
    }
    if (localId(weapon.id) === 'ray_gun') {
      // Piercing ray: hits every enemy along a straight line out to the weapon's range.
      const dx = target.x - cx;
      const dy = target.y - cy;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const reach = stats.range;
      const ex = mx + ux * (reach - 0.42);
      const ey = my + uy * (reach - 0.42);
      this.emit({ type: 'shot', family: 'laser', beam: true, fromX: mx, fromY: my, toX: ex, toY: ey, color: weapon.color });
      const pierced: { e: Enemy; along: number }[] = [];
      for (const e of this.enemies.values()) {
        if (!e.alive) continue;
        const rx = e.x - cx;
        const ry = e.y - cy;
        const along = rx * ux + ry * uy;
        if (along < -0.2 || along > reach + e.size * 0.4) continue;
        const lateral = Math.abs(rx * uy - ry * ux);
        if (lateral > 0.5 + e.size * 0.35) continue;
        pierced.push({ e, along });
      }
      pierced.sort((a, b) => a.along - b.along);
      if (!pierced.some((p) => p.e.id === target.id)) pierced.unshift({ e: target, along: len });
      let anyDealt = false;
      for (let i = 0; i < pierced.length; i++) {
        const e = pierced[i].e;
        if (!e.alive) continue;
        const dealt = this.applyDamage(e, damage * (i === 0 ? 1 : 0.75), {
          armorPen: stats.armorPen,
          modifierId,
          sourceName: weapon.name,
          sourceId: t.id,
          componentId: e.id === target.id ? componentId : null,
          crit,
          kind: hitKind,
        });
        if (dealt > 0) {
          anyDealt = true;
          this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.24, kind: 'laser' });
        }
        if (this.status !== 'playing') return;
      }
      if (anyDealt) this.registerTurretHit(t);
      return;
    }
    if (localId(weapon.id) === 'tesla_coil') {
      // Chain lightning: primary hit, then jump to the nearest unhit enemies with 25% falloff per jump.
      const struck = new Set<number>();
      let current: Enemy | undefined = target;
      let jumpDamage = damage;
      let fromX = mx;
      let fromY = my;
      let anyDealt = false;
      while (current && current.alive && struck.size < 4) {
        const cx2 = current.x;
        const cy2 = current.y;
        struck.add(current.id);
        this.emit({ type: 'shot', family: 'laser', beam: true, fromX, fromY, toX: cx2, toY: cy2, color: weapon.color });
        const dealt = this.applyDamage(current, jumpDamage, {
          armorPen: stats.armorPen,
          modifierId,
          sourceName: weapon.name,
          sourceId: t.id,
          componentId: struck.size === 1 ? componentId : null,
          crit,
          kind: hitKind,
        });
        if (dealt > 0) anyDealt = true;
        this.emit({ type: 'impact', x: cx2, y: cy2, radius: 0.24, kind: 'laser' });
        if (this.status !== 'playing') return;
        fromX = cx2;
        fromY = cy2;
        jumpDamage *= 0.75;
        let next: Enemy | undefined;
        let best = 2.8;
        for (const other of this.enemies.values()) {
          if (!other.alive || struck.has(other.id)) continue;
          const d = Math.hypot(other.x - cx2, other.y - cy2);
          if (d <= best) {
            best = d;
            next = other;
          }
        }
        current = next;
      }
      if (anyDealt) this.registerTurretHit(t);
      return;
    }
    if (weapon.family === 'laser' || weapon.family === 'cryo') {
      const kind: DamageKind = weapon.family === 'cryo' ? 'cryo' : 'laser';
      this.emit({ type: 'shot', family: weapon.family, beam: true, fromX: mx, fromY: my, toX: target.x, toY: target.y, color: weapon.color });
      const dealt = this.applyDamage(target, damage, {
        armorPen: stats.armorPen,
        modifierId,
        sourceName: weapon.name,
        sourceId: t.id,
        componentId,
        crit,
        kind: hitKind,
      });
      if (dealt > 0) this.registerTurretHit(t);
      this.emit({ type: 'impact', x: target.x, y: target.y, radius: 0.22, kind });
      return;
    }
    if (localId(weapon.id) === 'saw_blades') {
      // Launch a spinning blade in a straight line through the target; it slices every enemy along its lane.
      const dx = target.x - mx;
      const dy = target.y - my;
      const len = Math.hypot(dx, dy) || 1;
      const reach = Math.max(1.2, stats.range - 0.42);
      const tx = mx + (dx / len) * reach;
      const ty = my + (dy / len) * reach;
      const blade: Projectile = {
        id: this.allocId(),
        x: mx,
        y: my,
        tx,
        ty,
        targetId: target.id,
        componentId: null,
        speed: stats.projectileSpeed,
        splash: 0,
        damage,
        armorPen: stats.armorPen,
        modifierId,
        family: weapon.family,
        weaponId: weapon.id,
        homing: false,
        crit,
        sourceId: t.id,
        life: reach / stats.projectileSpeed + 0.08,
        hitIds: [],
      };
      this.projectiles.push(blade);
      this.emit({ type: 'shot', family: 'saw', beam: false, fromX: mx, fromY: my, toX: tx, toY: ty, color: weapon.color });
      return;
    }
    const projectile: Projectile = {
      id: this.allocId(),
      x: mx,
      y: my,
      tx: target.x,
      ty: target.y,
      targetId: target.id,
      componentId,
      speed: stats.projectileSpeed,
      splash: stats.splash,
      damage,
      armorPen: stats.armorPen,
      modifierId,
      family: weapon.family,
      weaponId: weapon.id,
      homing: stats.homing,
      crit,
      sourceId: t.id,
      life: Math.max(0.5, (stats.range / Math.max(1, stats.projectileSpeed)) * 1.6),
    };
    this.projectiles.push(projectile);
    this.emit({ type: 'shot', family: weapon.family, beam: false, fromX: mx, fromY: my, toX: target.x, toY: target.y, color: weapon.color });
  }

  // -------------------------------------------------------------------------
  // Damage, telemetry, kills, obstacles
  // -------------------------------------------------------------------------

  private trackDamage(t: TurretStructure | undefined, sourceName: string, amount: number, potential: number, targetType: EnemyType): void {
    if (amount <= 0) return;
    this.stats.damageDealt += amount;
    this.stats.damageBySource[sourceName] = (this.stats.damageBySource[sourceName] ?? 0) + amount;
    this.waveCombat.damage += amount;
    this.waveCombat.bySource[sourceName] = (this.waveCombat.bySource[sourceName] ?? 0) + amount;
    this.waveCombat.byEnemyType[targetType] = (this.waveCombat.byEnemyType[targetType] ?? 0) + amount;
    if (t) {
      t.damageDealt += amount;
      t.waveDamage += amount;
      t.metrics.damage += amount;
      t.metrics.mitigated += Math.max(0, potential - amount);
    }
  }

  private weaponDamageKind(weapon: WeaponDef): DamageKind {
    const family = String(weapon.family);
    if (family === 'laser' || family === 'plasma' || family === 'flame' || family === 'cryo' || family === 'saw' || family === 'wind') return family;
    return 'kinetic';
  }

  private projectileDamageKind(p: Projectile): DamageKind {
    const family = String(p.family);
    if (family === 'laser' || family === 'plasma' || family === 'flame' || family === 'cryo' || family === 'saw' || family === 'wind') return family;
    return 'kinetic';
  }

  applyDamage(e: Enemy, amount: number, opts: DamageOptions): number {
    if (!e.alive || this.status !== 'playing') return 0;
    const raw = amount;
    let dmg = amount;
    const boss = e.boss;
    const comp = boss && opts.componentId ? boss.components.find((c) => c.id === opts.componentId) : undefined;
    if (boss && boss.shieldActive && comp?.id !== 'shield') dmg *= 0.75;
    const armor = Math.max(0, Math.min(0.85, e.armor - opts.armorPen));
    dmg = Math.max(1, dmg * (1 - armor));

    const source = opts.sourceId !== undefined ? this.structures.get(opts.sourceId) : undefined;
    const turret = source && source.kind === 'turret' ? source : undefined;
    e.lastHitSourceId = opts.sourceId ?? e.lastHitSourceId;

    let bodyDamage = dmg;
    let totalApplied = 0;
    if (comp && !comp.destroyed) {
      const applied = Math.min(comp.hp, dmg);
      comp.hp -= applied;
      bodyDamage = dmg - applied;
      totalApplied += applied;
      this.trackDamage(turret, opts.sourceName, applied, raw * (applied / dmg), e.type);
      if (comp.hp <= 0.0001) {
        comp.hp = 0;
        this.destroyComponent(e, comp);
        if (!e.alive) return dmg;
      }
    }
    if (bodyDamage > 0) {
      const applied = Math.min(e.hp, bodyDamage);
      e.hp -= bodyDamage;
      totalApplied += applied;
      this.trackDamage(turret, opts.sourceName, applied, raw * (bodyDamage / dmg), e.type);
    }

    if (opts.modifierId === 'incendiary') {
      const mod = MODIFIERS.incendiary;
      e.burnUntil = Math.max(e.burnUntil, this.time + mod.burnDuration);
      e.burnDps = Math.max(e.burnDps, mod.burnDps);
      if (opts.sourceId !== undefined) e.burnSourceId = opts.sourceId;
      if (e.burnTick <= 0) e.burnTick = BURN_TICK;
    } else if (opts.modifierId === 'cryo') {
      const mod = MODIFIERS.cryo;
      e.slowUntil = Math.max(e.slowUntil, this.time + mod.slowDuration);
      e.slowFactor = Math.min(e.slowFactor, mod.slowFactor);
    }

    // Every actual application of damage produces one authoritative indicator event.
    // Amounts reflect what the enemy (or its component) really lost after armour and caps,
    // never the raw predicted weapon damage. DoT, traps, aircraft, explosions and mod
    // scripts all report through this same path.
    if (totalApplied > 0) {
      const weapon = turret ? WEAPONS[turret.config.weaponId] : undefined;
      const kind: DamageKind =
        opts.kind ??
        (weapon ? this.weaponDamageKind(weapon) : opts.modifierId === 'incendiary' ? 'flame' : opts.modifierId === 'cryo' ? 'cryo' : 'kinetic');
      this.emit({
        type: 'damage',
        targetId: e.id,
        x: e.x,
        y: e.y,
        amount: totalApplied,
        sourceId: turret?.id ?? opts.sourceId ?? 0,
        kind,
        crit: Boolean(opts.crit),
        ...(opts.isDot ? { isDot: true } : {}),
      });
    }

    if (e.hp <= 0) this.killEnemy(e);
    return totalApplied > 0 ? totalApplied : dmg;
  }

  private destroyComponent(e: Enemy, comp: BossComponentState): void {
    const boss = e.boss;
    if (!boss) return;
    comp.hp = 0;
    comp.destroyed = true;
    this.stats.componentKills++;
    const def = ENEMIES[e.type].boss?.components.find((c) => c.id === comp.id);
    const effect = def?.effect;
    if (effect === 'engine') {
      boss.speedDebuff = 0.5;
      e.speed = e.baseSpeed * 0.5;
    } else if (effect === 'shield') {
      boss.shieldActive = false;
    } else if (effect === 'cannon') {
      boss.damageDebuff = 0.5;
      e.baseDamage *= 0.5;
      e.attackInterval *= 1.5;
    } else if (effect === 'core' && !boss.coreDetonated) {
      boss.coreDetonated = true;
      const bonus = e.maxHp * 0.25;
      const applied = Math.min(e.hp, bonus);
      e.hp -= bonus;
      this.trackDamage(undefined, 'Core Detonation', applied, applied, e.type);
    }
    if (this.focus && this.focus.enemyId === e.id && this.focus.componentId === comp.id) this.focus.componentId = null;
    this.emit({ type: 'componentDestroyed', enemyId: e.id, componentId: comp.id, name: def?.name ?? comp.id, x: e.x, y: e.y });
    this.emit({ type: 'focus', enemyId: this.focus?.enemyId ?? null, mode: this.focus?.mode ?? 'autonomous' });
    if (e.hp <= 0) this.killEnemy(e);
  }

  killEnemy(e: Enemy): void {
    if (!e.alive) return;
    e.alive = false;
    this.enemies.delete(e.id);
    this.credits += e.reward;
    this.stats.kills++;
    this.stats.killCredits += e.reward;
    this.stats.creditsEarned += e.reward;
    this.waveRewardCredits += e.reward;
    this.stats.killsByType[e.type] = (this.stats.killsByType[e.type] ?? 0) + 1;
    if (this.waveActive) {
      this.waveKilled++;
      this.waveCombat.kills++;
    }
    let killerWeaponId: WeaponId | undefined;
    if (e.lastHitSourceId !== null) {
      const src = this.structures.get(e.lastHitSourceId);
      if (src && src.kind === 'turret') {
        src.kills++;
        killerWeaponId = src.config.weaponId;
      }
    }
    this.emit({
      type: 'kill',
      enemyType: e.type,
      x: e.x,
      y: e.y,
      reward: e.reward,
      boss: !!e.boss,
      ...(killerWeaponId !== undefined ? { sourceWeaponId: killerWeaponId } : {}),
    });
    if (this.focus && this.focus.enemyId === e.id) {
      this.focus = null;
      this.emit({ type: 'focus', enemyId: null, mode: 'autonomous' });
    }
  }

  damageBase(amount: number, sx: number, sy: number): void {
    if (this.status !== 'playing' || !this.hasBase()) return;
    const base = this.getBase();
    const applied = Math.min(base.hp, amount);
    base.hp = Math.max(0, base.hp - amount);
    this.stats.baseDamageTaken += applied;
    this.emit({ type: 'baseHit', damage: amount, x: sx, y: sy });
    if (base.hp <= 0) {
      this.status = 'defeat';
      this.emit({ type: 'gameOver', victory: false });
    }
  }

  private removeStructure(id: number): void {
    const s = this.structures.get(id);
    if (!s) return;
    this.clearOccupancy(s);
    this.structures.delete(id);
    this.gridVersion++;
  }

  private damageWall(wall: WallStructure, amount: number, by: 'saboteur' | 'aircraft'): void {
    wall.hp -= amount;
    if (by === 'saboteur') this.emit({ type: 'wallHit', x: wall.x + 0.5, y: wall.y + 0.5, by: 'saboteur' });
    else this.emit({ type: 'impact', x: wall.x + 0.5, y: wall.y + 0.5, radius: 0.9, kind: 'explosion' });
    if (wall.hp <= 0) {
      this.stats.wallsLost++;
      if (by === 'saboteur') this.stats.wallsLostToSaboteur++;
      else this.stats.wallsLostToAircraft++;
      this.removeStructure(wall.id);
      this.emit({ type: 'wallDestroyed', x: wall.x, y: wall.y, by });
    }
  }

  private damageStructure(s: Structure, amount: number): void {
    if (s.kind === 'base' || s.kind === 'wall' || s.kind === 'roadway') return;
    s.hp -= amount;
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    this.emit({ type: 'structureHit', x: cx, y: cy, by: 'saboteur' });
    if (s.hp > 0) return;
    const name = s.kind === 'airbase' ? 'Airbase' : s.kind === 'turret' ? WEAPONS[s.config.weaponId].name : 'Roadway';
    if (s.kind === 'airbase') this.playerAircraft = this.playerAircraft.filter((a) => a.airbaseId !== s.id);
    const kind = s.kind;
    const id = s.id;
    this.removeStructure(id);
    this.emit({ type: 'structureDestroyed', id, kind, x: cx, y: cy, by: 'saboteur', name });
  }

  // -------------------------------------------------------------------------
  // Enemy routing — independent, terrain-aware and congestion-aware
  // -------------------------------------------------------------------------

  private routeChunkAt(x: number, y: number): Chunk {
    const cx = x >> 5;
    const cy = y >> 5;
    const key = (cx + 32768) * 65536 + (cy + 32768);
    let chunk = this.routeChunkCache.get(key);
    if (!chunk) {
      chunk = this.world.getChunk(cx, cy);
      this.routeChunkCache.set(key, chunk);
    }
    return chunk;
  }

  private cellRouteCost(type: EnemyType, x: number, y: number, allowWalls: boolean, allowObstacles: boolean, congestion: Map<string, number> | null, jitter: number, jitterSeed: number): number {
    const cid = cellId(x, y);
    const sid = this.occupancyNum.get(cid);
    if (sid !== undefined) {
      const s = this.structures.get(sid);
      if (s && s.kind !== 'roadway') {
        if (allowWalls) {
          if (s.kind === 'wall') return WALL_BREACH_COST;
          // Saboteurs also route through (and wreck) long-range emplacements and Airbases.
          if (s.kind === 'airbase' || (s.kind === 'turret' && SABOTAGE_WEAPONS.includes(s.config.weaponId))) return SABOTAGE_COST;
        }
        return Infinity;
      }
      // Roadways are driven over like open ground; fall through to terrain + congestion costs.
    }
    const chunk = this.routeChunkAt(x, y);
    const li = (y & 31) * 32 + (x & 31);
    const obsId = chunk.obstacleCells.get(li);
    if (obsId) {
      if (allowObstacles) {
        const obs = this.world.obstacles.get(obsId);
        if (obs && obs.destructible) return 3 + obs.hp / 45;
      }
      return Infinity;
    }
    if (chunk.depositCells.has(li)) return Infinity;
    const terrain = chunk.terrain[li];
    const biome = chunk.biome[li];
    const baseCost = terrainMoveCost(type, biome as 0 | 1 | 2 | 3 | 4 | 5 | 6, terrain as 0 | 1 | 2);
    if (baseCost === null) return Infinity;
    let cost = baseCost;
    const profile = ENEMY_MOVEMENT[type];
    if (congestion && profile.congestion > 0) {
      const n = congestion.get(cellKey(x, y)) ?? 0;
      if (n > 0) cost += profile.congestion * Math.min(n, 5) * 0.55;
    }
    if (jitter > 0) cost += jitter * hash01(x, y, jitterSeed) * 0.8;
    return cost;
  }

  private routeOpts(e: Enemy, congestion: Map<string, number> | null) {
    const def = ENEMIES[e.type];
    const profile = ENEMY_MOVEMENT[e.type];
    return {
      allowWalls: def.saboteur,
      allowObstacles: profile.obstacleBreaker,
      congestion,
      jitter: profile.jitter,
      jitterSeed: e.id * 2654435761,
    };
  }

  /** Independent route search for one enemy from its current cell. */
  computeEnemyRoute(type: EnemyType, start: Cell, enemyId: number, congestion: Map<string, number> | null): AStarResult | null {
    const base = this.structures.get(this.baseId);
    if (!base || base.kind !== 'base') return null;
    const def = ENEMIES[type];
    const profile = ENEMY_MOVEMENT[type];
    const allowWalls = def.saboteur;
    const allowObstacles = profile.obstacleBreaker;
    const jitter = profile.jitter;
    const jitterSeed = enemyId * 2654435761;
    const margins = [12, 26, 46];
    for (const margin of margins) {
      const res = findPath({
        start,
        isGoal: (x, y) => this.isBaseAdjacent(x, y),
        heuristic: (x, y) => this.heuristicToBase(x, y),
        cost: (x, y) => this.cellRouteCost(type, x, y, allowWalls, allowObstacles, congestion, jitter, jitterSeed),
        bounds: {
          minX: Math.min(start.x, base.x) - margin,
          maxX: Math.max(start.x, base.x + base.w) + margin,
          minY: Math.min(start.y, base.y) - margin,
          maxY: Math.max(start.y, base.y + base.h) + margin,
        },
        maxExpansions: 7000,
      });
      if (res) return res;
    }
    return null;
  }

  private heuristicToBase(x: number, y: number): number {
    const b = this.structures.get(this.baseId);
    if (!b) return 0;
    const dx = Math.max(b.x - x, 0, x - (b.x + b.w - 1));
    const dy = Math.max(b.y - y, 0, y - (b.y + b.h - 1));
    return Math.max(0, dx + dy - 1);
  }

  private remainingPathCost(e: Enemy, congestion: Map<string, number> | null): number {
    if (!e.path || e.pathIndex >= e.path.length) return 0;
    const { allowWalls, allowObstacles, jitter, jitterSeed } = this.routeOpts(e, congestion);
    let total = 0;
    for (let i = e.pathIndex; i < e.path.length; i++) {
      const c = e.path[i];
      const step = this.cellRouteCost(e.type, c.x, c.y, allowWalls, allowObstacles, congestion, jitter, jitterSeed);
      if (!Number.isFinite(step)) return Infinity;
      total += step;
    }
    return total;
  }

  /**
   * Re-evaluates this enemy's own route. Called every simulation tick for every ground enemy so
   * new walls/formations, dead ends and live congestion are seen immediately. The current route
   * is only replaced when it is invalid or meaningfully more expensive, preventing oscillation.
   */
  private evaluateEnemyRoute(e: Enemy, congestion: Map<string, number> | null, force = false): void {
    if (e.air) return;
    const start: Cell = { x: Math.floor(e.x), y: Math.floor(e.y) };
    const res = this.computeEnemyRoute(e.type, start, e.id, congestion);
    const hasCurrent = e.path !== null && e.pathIndex < e.path.length;
    const nextBlocked = hasCurrent && e.path !== null ? this.isCellHardBlockedFor(e, e.path[e.pathIndex]) : false;
    const curCost = hasCurrent ? this.remainingPathCost(e, congestion) : Infinity;
    if (!res) {
      // Mark the attempt against the current grid so a failed search is retried on the evaluation timer, not every tick.
      e.pathVersion = this.gridVersion;
      // Keep an existing valid route so the unit can keep moving (or queued) until a route opens.
      if (!hasCurrent && e.path !== null && e.pathIndex >= e.path.length) {
        e.path = null;
        e.pathIndex = 0;
      }
      return;
    }
    if (force || !hasCurrent || nextBlocked || !Number.isFinite(curCost) || res.cost < curCost - 0.3) {
      e.path = res.path;
      e.pathIndex = 0;
      e.pathCost = res.cost;
      e.pathVersion = this.gridVersion;
    }
  }

  /** Structures a Null Saboteur is willing to stop and destroy en route: walls, Airbases and long-range weapons. */
  isSabotageTarget(s: Structure): boolean {
    if (s.kind === 'wall' || s.kind === 'airbase') return true;
    return s.kind === 'turret' && SABOTAGE_WEAPONS.includes(s.config.weaponId);
  }

  /** Number of other vanishing roadways in the surrounding 3×3 grid (Chebyshev distance 1). */
  roadwayChain(s: RoadwayStructure): number {
    let chain = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const other = this.structureAtCell(s.x + dx, s.y + dy);
        if (other && other.kind === 'roadway' && other.id !== s.id) chain++;
      }
    }
    return chain;
  }

  /** Vehicles needed for one snap before chain penalties: 5 early on, slowing by +1 every two waves up to +5 (10 total). */
  roadwayBaseThreshold(): number {
    return 5 + Math.min(5, Math.floor(Math.max(0, this.wave - 1) / 2));
  }

  /** Upgrade cost for the next roadway level (0→1, 1→2, 2→3). */
  roadwayUpgradeCost(level: number): number {
    return Math.round(ROADWAY_COST * 0.5 * (level + 1));
  }

  /** Threshold for one plate: wave base (5→10), reduced by its upgrade level (down to 5), plus chain tax (+1 per 3×3 neighbour, cap +6). */
  roadwayThresholdFor(s: RoadwayStructure): number {
    const base = Math.max(5, this.roadwayBaseThreshold() - (s.level ?? 0));
    return base + Math.min(6, this.roadwayChain(s));
  }

  /** Chained roadways also take longer to re-arm: 4s base +1s per neighbour in the 3×3 grid (capped at +6). */
  roadwayCooldownFor(s: RoadwayStructure): number {
    return 4 + Math.min(6, this.roadwayChain(s));
  }

  /** Advances every drivable trap: counts new ground vehicles on the tile and applies its effect. */
  private updateRoadways(dt: number): void {
    for (const s of [...this.structures.values()]) {
      if (s.kind !== 'roadway' || !this.structures.has(s.id)) continue;
      const trap: TrapKind = s.trapType ?? 'roadway';
      s.cooldown = Math.max(0, (s.cooldown ?? 0) - dt);
      const prev = new Set(s.seen ?? []);
      const inside: Enemy[] = [];
      for (const e of this.enemies.values()) {
        if (!e.alive || e.air) continue;
        if (Math.floor(e.x) === s.x && Math.floor(e.y) === s.y) inside.push(e);
      }
      s.seen = inside.map((e) => e.id);
      const newcomers = inside.filter((e) => !prev.has(e.id));
      if (newcomers.length === 0) continue;

      if (trap === 'tar_pit') {
        // Passive: every ground vehicle crossing is coated and slowed, no cooldown.
        for (const e of newcomers) {
          s.passes = (s.passes ?? 0) + 1;
          e.slowUntil = Math.max(e.slowUntil, this.time + 2.6);
          e.slowFactor = Math.min(e.slowFactor, e.boss ? 0.75 : 0.5);
          this.emit({ type: 'trapTrigger', x: s.x + 0.5, y: s.y + 0.5, trapType: 'tar_pit', enemyType: e.type });
        }
        continue;
      }
      if (s.cooldown > 0) continue;

      if (trap === 'caltrops') {
        const victim = newcomers[0];
        s.passes = (s.passes ?? 0) + 1;
        s.snaps = (s.snaps ?? 0) + 1;
        s.cooldown = 6;
        this.applyDamage(victim, 38, { armorPen: 0.5, modifierId: 'none', sourceName: 'Spike Strip', kind: 'kinetic', crit: false });
        if (victim.alive) {
          victim.slowUntil = Math.max(victim.slowUntil, this.time + 2.0);
          victim.slowFactor = Math.min(victim.slowFactor, 0.6);
        }
        this.emit({ type: 'trapTrigger', x: s.x + 0.5, y: s.y + 0.5, trapType: 'caltrops', enemyType: victim.type });
        continue;
      }
      if (trap === 'magnet_mine') {
        const first = newcomers[0];
        s.passes = (s.passes ?? 0) + 1;
        s.snaps = (s.snaps ?? 0) + 1;
        s.cooldown = 9;
        const cx = s.x + 0.5;
        const cy = s.y + 0.5;
        const victims = [...this.enemies.values()].filter((e) => e.alive && !e.air && Math.hypot(e.x - cx, e.y - cy) <= 2.4 + e.size * 0.3);
        for (const e of victims) {
          this.applyDamage(e, 42, { armorPen: 0.3, modifierId: 'none', sourceName: 'Magnet Mine', kind: 'plasma', crit: false });
          if (e.alive) this.pushEnemyAway(e, 1.8);
          if (this.status !== 'playing') return;
        }
        this.emit({ type: 'trapTrigger', x: cx, y: cy, trapType: 'magnet_mine', enemyType: first.type });
        continue;
      }

      // Vanishing Roadway: every Nth vehicle (any size, bosses included) is snapped out of the battle.
      const threshold = this.roadwayThresholdFor(s);
      for (const e of newcomers) {
        s.passes = (s.passes ?? 0) + 1;
        if (s.passes < threshold) continue;
        const chained = this.roadwayChain(s);
        s.passes = 0;
        s.cooldown = this.roadwayCooldownFor(s);
        s.snaps = (s.snaps ?? 0) + 1;
        this.emit({ type: 'roadwaySnap', x: s.x + 0.5, y: s.y + 0.5, enemyType: e.type, boss: !!e.boss, chained, threshold });
        this.killEnemy(e);
        break;
      }
    }
  }

  /** If a Saboteur's next planned cell holds a structure it can sabotage, returns it (locks the route onto that target). */
  private nextSabotageTarget(e: Enemy): Structure | null {
    if (e.type !== 'saboteur' || !e.path || e.pathIndex >= e.path.length) return null;
    const c = e.path[e.pathIndex];
    const s = this.structureAtCell(c.x, c.y);
    return s && this.isSabotageTarget(s) ? s : null;
  }

  private isCellHardBlockedFor(e: Enemy, next: Cell): boolean {
    const def = ENEMIES[e.type];
    const profile = ENEMY_MOVEMENT[e.type];
    const s = this.structureAtCell(next.x, next.y);
    if (s && s.kind !== 'roadway') {
      if (def.saboteur && this.isSabotageTarget(s)) return false;
      return true;
    }
    const chunk = this.routeChunkAt(next.x, next.y);
    const li = (next.y & 31) * 32 + (next.x & 31);
    const obsId = chunk.obstacleCells.get(li);
    if (obsId) {
      if (profile.obstacleBreaker) {
        const obs = this.world.obstacles.get(obsId);
        if (obs && obs.destructible) return false;
      }
      return true;
    }
    if (chunk.depositCells.has(li)) return true;
    const cost = terrainMoveCost(e.type, chunk.biome[li] as 0 | 1 | 2 | 3 | 4 | 5 | 6, chunk.terrain[li] as 0 | 1 | 2);
    return cost === null;
  }

  // -------------------------------------------------------------------------
  // Enemy spawning and updates
  // -------------------------------------------------------------------------

  private pickBoundaryCell(gateIdx: number, attempt: number): Cell | null {
    const R = this.world.exploreRadius;
    const ccx = this.world.exploreCenterX;
    const ccy = this.world.exploreCenterY;
    const side = (gateIdx + Math.floor(attempt / 8)) % 4;
    const along = this.rng.int(-R + 1, R);
    const outward = 1 + (attempt % 3 === 2 ? 1 : 0);
    let x = ccx;
    let y = ccy;
    if (side === 0) {
      x = ccx - R - outward;
      y = ccy + along;
    } else if (side === 1) {
      x = ccx + R + outward;
      y = ccy + along;
    } else if (side === 2) {
      x = ccx + along;
      y = ccy + R + outward;
    } else {
      x = ccx + along;
      y = ccy - R - outward;
    }
    if (this.structureAtCell(x, y)) return null;
    if (!this.world.isPassableTerrain(x, y)) return null;
    return { x, y };
  }

  private spawnEnemy(type: EnemyType, gateIdx: number): Enemy | null {
    const def = ENEMIES[type];
    const base = this.structures.get(this.baseId);
    if (!base) return null;
    const id = this.allocId();
    let spawnCell: Cell | null = null;
    let route: AStarResult | null = null;
    for (let attempt = 0; attempt < 32; attempt++) {
      const c = this.pickBoundaryCell(gateIdx, attempt);
      if (!c) continue;
      if (def.air) {
        spawnCell = c;
        break;
      }
      const res = this.computeEnemyRoute(type, c, id, null);
      if (res) {
        spawnCell = c;
        route = res;
        break;
      }
    }
    if (!spawnCell) return null;

    const scale = waveScaling(this.wave, this.rules);
    const hpScale = def.boss ? scale.bossHp : scale.hp;
    const maxHp = Math.round(def.hp * hpScale);
    const sx = spawnCell.x + 0.5;
    const sy = spawnCell.y + 0.5;
    const baseCx = base.x + base.w / 2;
    const baseCy = base.y + base.h / 2;
    const profile = ENEMY_MOVEMENT[type];
    const e: Enemy = {
      id,
      type,
      wave: this.wave,
      x: sx,
      y: sy,
      hp: maxHp,
      maxHp,
      armor: def.armor,
      speed: def.speed,
      baseSpeed: def.speed,
      air: def.air,
      size: def.size,
      angle: Math.atan2(baseCy - sy, baseCx - sx),
      reward: Math.round(def.reward * scale.reward),
      baseDamage: def.baseDamage * scale.damage,
      attackInterval: def.attackInterval,
      attackRange: def.attackRange,
      attackTimer: def.air ? 0.4 : 0,
      gate: gateIdx,
      path: route ? route.path : null,
      pathCost: route ? route.cost : 0,
      pathVersion: this.gridVersion,
      pathIndex: 0,
      thinkTimer: profile.evaluatePeriod * (0.55 + this.rng.next() * 0.5),
      blockedTime: 0,
      wallAttackTimer: 0,
      obstacleAttackTimer: 0,
      bombTimer: def.air ? 1.4 : 0,
      slowUntil: 0,
      slowFactor: 1,
      burnUntil: 0,
      burnDps: 0,
      burnTick: 0,
      burnSourceId: null,
      lastHitSourceId: null,
      reachedBase: false,
      alive: true,
    };
    if (def.boss) {
      e.boss = {
        components: def.boss.components.map((c) => {
          const hp = Math.round(c.hp * hpScale);
          return { id: c.id, hp, maxHp: hp, destroyed: false };
        }),
        shieldActive: true,
        speedDebuff: 1,
        damageDebuff: 1,
        coreDetonated: false,
      };
    }
    this.enemies.set(e.id, e);
    if (def.boss) this.emit({ type: 'spawn', x: e.x, y: e.y, boss: true });
    return e;
  }

  /** Test/diagnostic helper: spawn a ground enemy at a specific cell inside explored territory. */
  spawnEnemyAt(type: EnemyType, cellX: number, cellY: number): Enemy | null {
    const def = ENEMIES[type];
    const base = this.structures.get(this.baseId);
    if (!base) return null;
    const id = this.allocId();
    const profile = ENEMY_MOVEMENT[type];
    let route: AStarResult | null = null;
    if (!def.air) {
      route = this.computeEnemyRoute(type, { x: cellX, y: cellY }, id, null);
      if (!route) return null;
    }
    const scale = waveScaling(this.wave, this.rules);
    const hpScale = def.boss ? scale.bossHp : scale.hp;
    const maxHp = Math.round(def.hp * hpScale);
    const sx = cellX + 0.5;
    const sy = cellY + 0.5;
    const e: Enemy = {
      id,
      type,
      wave: this.wave,
      x: sx,
      y: sy,
      hp: maxHp,
      maxHp,
      armor: def.armor,
      speed: def.speed,
      baseSpeed: def.speed,
      air: def.air,
      size: def.size,
      angle: Math.atan2(base.y + base.h / 2 - sy, base.x + base.w / 2 - sx),
      reward: Math.round(def.reward * scale.reward),
      baseDamage: def.baseDamage * scale.damage,
      attackInterval: def.attackInterval,
      attackRange: def.attackRange,
      attackTimer: 0,
      gate: 0,
      path: route ? route.path : null,
      pathCost: route ? route.cost : 0,
      pathVersion: this.gridVersion,
      pathIndex: 0,
      thinkTimer: profile.evaluatePeriod * 0.7,
      blockedTime: 0,
      wallAttackTimer: 0,
      obstacleAttackTimer: 0,
      bombTimer: 0,
      slowUntil: 0,
      slowFactor: 1,
      burnUntil: 0,
      burnDps: 0,
      burnTick: 0,
      burnSourceId: null,
      lastHitSourceId: null,
      reachedBase: false,
      alive: true,
    };
    if (def.boss) {
      const scale2 = waveScaling(this.wave, this.rules);
      e.boss = {
        components: def.boss.components.map((c) => {
          const hp = Math.round(c.hp * scale2.bossHp);
          return { id: c.id, hp, maxHp: hp, destroyed: false };
        }),
        shieldActive: true,
        speedDebuff: 1,
        damageDebuff: 1,
        coreDetonated: false,
      };
    }
    this.enemies.set(e.id, e);
    return e;
  }

  private updateSpawns(dt: number): void {
    if (!this.waveActive) return;
    this.waveClock += dt;
    while (this.spawnCursor < this.spawnQueue.length && this.spawnQueue[this.spawnCursor].time <= this.waveClock) {
      // Deferred spawning: hold the queue when the active-enemy performance cap is reached.
      // The cursor is not advanced, so every queued enemy still spawns later and the wave
      // cannot complete until the full roster has been resolved.
      if (this.maxActiveEnemies > 0 && this.enemies.size >= this.maxActiveEnemies) break;
      const entry = this.spawnQueue[this.spawnCursor++];
      if (this.spawnEnemy(entry.type, entry.gate)) this.waveSpawned++;
      else {
        // Extremely unusual: no route from the first 32 candidates. Try again shortly with new candidates.
        entry.time = this.waveClock + 0.35;
        this.spawnCursor--;
        this.waveClock += 0.01;
        if (this.spawnCursor < 0) this.spawnCursor = 0;
        break;
      }
    }
  }

  private buildTrafficState(): { buckets: Map<string, Enemy[]>; congestion: Map<string, number> } {
    const buckets = new Map<string, Enemy[]>();
    const congestion = new Map<string, number>();
    for (const e of this.enemies.values()) {
      if (!e.alive || e.air) continue;
      const k = cellKey(Math.floor(e.x), Math.floor(e.y));
      const arr = buckets.get(k);
      if (arr) arr.push(e);
      else buckets.set(k, [e]);
      congestion.set(k, (congestion.get(k) ?? 0) + 1);
    }
    return { buckets, congestion };
  }

  private trafficFactor(e: Enemy, hx: number, hy: number, buckets: Map<string, Enemy[]>): number {
    let factor = 1;
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const arr = buckets.get(cellKey(cx + ox, cy + oy));
        if (!arr) continue;
        for (const o of arr) {
          if (o === e || !o.alive) continue;
          const dx = o.x - e.x;
          const dy = o.y - e.y;
          const along = dx * hx + dy * hy;
          if (along <= 0.02) continue;
          const sumSize = e.size + o.size;
          const minGap = 0.38 * sumSize;
          const look = 0.62 * sumSize + 0.15;
          if (along >= look) continue;
          const lateral = Math.abs(dx * hy - dy * hx);
          if (lateral > 0.42 * sumSize) continue;
          if (along < minGap) return 0.04;
          const f = 0.04 + 0.96 * ((along - minGap) / (look - minGap));
          if (f < factor) factor = f;
        }
      }
    }
    return factor;
  }

  private updateEnemies(dt: number): void {
    const { buckets, congestion } = this.buildTrafficState();
    const list = Array.from(this.enemies.values());
    for (const e of list) {
      if (!e.alive) continue;
      if (this.time < e.burnUntil && e.burnDps > 0) {
        e.burnTick -= dt;
        while (e.burnTick <= 0 && e.alive) {
          e.burnTick += BURN_TICK;
          this.applyDamage(e, e.burnDps * BURN_TICK, {
            armorPen: 1,
            modifierId: 'none',
            sourceName: 'Incendiary burn',
            sourceId: e.burnSourceId ?? undefined,
            isDot: true,
            kind: 'flame',
            crit: false,
          });
          if (this.status !== 'playing') return;
        }
        if (!e.alive) continue;
      } else {
        e.burnTick = 0;
      }
      if (e.air) this.updateAirEnemy(e, dt);
      else this.updateGroundEnemy(e, dt, buckets, congestion);
      if (this.status !== 'playing') return;
    }
  }

  private moveToward(e: Enemy, tx: number, ty: number, speed: number, buckets: Map<string, Enemy[]>): void {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.02) return;
    const hx = dx / dist;
    const hy = dy / dist;
    e.angle = Math.atan2(hy, hx);
    const tf = this.trafficFactor(e, hx, hy, buckets);
    if (tf < 0.25) e.blockedTime += FIXED_DT;
    const step = Math.min(dist, speed * this.speedFactor(e) * tf * FIXED_DT);
    e.x += hx * step;
    e.y += hy * step;
  }

  private updateGroundEnemy(e: Enemy, dt: number, buckets: Map<string, Enemy[]>, congestion: Map<string, number>): void {
    const def = ENEMIES[e.type];
    const profile = ENEMY_MOVEMENT[e.type];

    // Route validity is checked every tick (blocked next cell, new grid version, or no route), while the
    // full congestion-aware A* is refreshed on the unit's evaluation cadence and immediately on any grid change.
    // A Saboteur already closing on a sabotage target stays committed until it breaks it.
    e.thinkTimer -= dt;
    if (!this.nextSabotageTarget(e)) {
      const stale = e.pathVersion !== this.gridVersion;
      if (!e.path || stale || e.thinkTimer <= 0) {
        if (this.routeBudget > 0) {
          this.routeBudget--;
          this.evaluateEnemyRoute(e, congestion, true);
          e.thinkTimer = profile.evaluatePeriod * (0.8 + this.rng.next() * 0.4);
        } else {
          // Defer to the next tick: route validity is still checked now, but heavy searches stay time-sliced.
          e.thinkTimer = 0;
        }
      }
    }
    if (!e.path) {
      e.thinkTimer = Math.min(e.thinkTimer, 0.25);
      return;
    }

    let next: Cell | null = e.pathIndex < e.path.length ? e.path[e.pathIndex] : null;
    // If the route is now blocked by a new wall, obstacle or hazard, reroute immediately (subject to the per-tick search budget).
    let guard = 0;
    while (next && this.isCellHardBlockedFor(e, next) && guard++ < 2) {
      if (this.routeBudget <= 0) return;
      this.routeBudget--;
      this.evaluateEnemyRoute(e, congestion, true);
      e.thinkTimer = profile.evaluatePeriod * 0.75;
      next = e.path && e.pathIndex < e.path.length ? e.path[e.pathIndex] : null;
      if (!next) break;
    }
    if (next && this.isCellHardBlockedFor(e, next)) return;

    const base = this.structures.get(this.baseId);
    if (!base) return;

    let sabotageAhead: Structure | null = null;
    let obstacleAhead: Obstacle | null = null;
    if (next) {
      const s = this.structureAtCell(next.x, next.y);
      if (s && def.saboteur && this.isSabotageTarget(s)) sabotageAhead = s;
      if (!s) {
        const obs = this.world.obstacleAt(next.x, next.y);
        if (obs && profile.obstacleBreaker && obs.destructible) obstacleAhead = obs;
      }
    }

    if (sabotageAhead) {
      // Walls, long-range emplacements and Airbases are all fair game for a Null Saboteur.
      const tx = Math.max(sabotageAhead.x, Math.min(e.x, sabotageAhead.x + sabotageAhead.w));
      const ty = Math.max(sabotageAhead.y, Math.min(e.y, sabotageAhead.y + sabotageAhead.h));
      const dist = Math.hypot(tx - e.x, ty - e.y);
      e.angle = Math.atan2(ty - e.y, tx - e.x);
      if (dist > 0.96) {
        this.moveToward(e, tx, ty, e.speed * 0.85, buckets);
      } else {
        e.wallAttackTimer -= dt;
        if (e.wallAttackTimer <= 0) {
          e.wallAttackTimer = def.wallInterval;
          if (sabotageAhead.kind === 'wall') this.damageWall(sabotageAhead, def.wallDamage, 'saboteur');
          else this.damageStructure(sabotageAhead, def.wallDamage);
        }
      }
      this.recoverIfStuck(e, dt, congestion);
      return;
    }

    if (obstacleAhead) {
      const ox = next!.x + 0.5;
      const oy = next!.y + 0.5;
      const dist = Math.hypot(ox - e.x, oy - e.y);
      e.angle = Math.atan2(oy - e.y, ox - e.x);
      if (dist > 1.08) {
        this.moveToward(e, ox, oy, e.speed * 0.85, buckets);
      } else {
        e.obstacleAttackTimer -= dt;
        if (e.obstacleAttackTimer <= 0) {
          e.obstacleAttackTimer = Math.max(0.8, e.attackInterval * 0.65);
          const dmg = e.baseDamage * (e.type === 'colossus' ? 0.9 : 0.8);
          const res = this.world.damageObstacle(obstacleAhead.id, dmg, 0.15);
          if (res.hit) {
            this.emit({ type: 'obstacleHit', x: ox, y: oy, by: e.type === 'colossus' ? 'colossus' : 'siege' });
          }
          if (res.destroyed) {
            this.stats.obstaclesDestroyed++;
            this.gridVersion++;
            this.emit({ type: 'obstacleDestroyed', id: obstacleAhead.id, x: ox, y: oy, name: obstacleAhead.name });
          }
        }
      }
      return;
    }

    if (!next) {
      if (this.distanceToBase(e.x, e.y) <= Math.max(e.attackRange, 1.6)) this.enemyAttacksBase(e, dt);
      else e.thinkTimer = 0;
      return;
    }

    const baseDist = this.distanceToBase(e.x, e.y);
    if (baseDist <= e.attackRange) {
      this.enemyAttacksBase(e, dt);
      return;
    }

    const tx = next.x + 0.5;
    const ty = next.y + 0.5;
    const dx = tx - e.x;
    const dy = ty - e.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.04) {
      e.x = tx;
      e.y = ty;
      e.pathIndex++;
      return;
    }
    const hx = dx / dist;
    const hy = dy / dist;
    e.angle = Math.atan2(hy, hx);

    // Terrain speed penalty applies based on the cell being entered.
    const nb = this.world.biomeAt(next.x, next.y);
    const nt = this.world.terrainAt(next.x, next.y);
    const terrainSlow = terrainSpeedFactor(e.type, nb, nt) || 1;
    const tf = this.trafficFactor(e, hx, hy, buckets);
    if (tf < 0.24) {
      e.blockedTime += dt;
      if (e.blockedTime > 0.7) {
        e.blockedTime = 0;
        e.thinkTimer = Math.min(e.thinkTimer, 0.04);
      }
    } else {
      e.blockedTime = Math.max(0, e.blockedTime - dt * 0.6);
    }
    const step = e.speed * this.speedFactor(e) * terrainSlow * tf * dt;
    if (step >= dist) {
      e.x = tx;
      e.y = ty;
      e.pathIndex++;
    } else {
      e.x += hx * step;
      e.y += hy * step;
    }
    this.recoverIfStuck(e, dt, congestion);
  }

  /** Forces a fresh route (and frees a blocked edge) when a ground unit makes no progress. */
  private recoverIfStuck(e: Enemy, dt: number, congestion: Map<string, number>): void {
    const rec = this.stuckWatch.get(e.id);
    if (!rec) {
      this.stuckWatch.set(e.id, { x: e.x, y: e.y, t: 0 });
      return;
    }
    if (Math.hypot(e.x - rec.x, e.y - rec.y) > 0.35) {
      rec.x = e.x;
      rec.y = e.y;
      rec.t = 0;
      return;
    }
    rec.t += dt;
    if (rec.t < 0.85) return;
    rec.t = 0;
    rec.x = e.x;
    rec.y = e.y;
    this.evaluateEnemyRoute(e, congestion, true);
    const nextCell = e.path && e.pathIndex < e.path.length ? e.path[e.pathIndex] : null;
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    const ownCellBlocked = this.isCellHardBlockedFor(e, { x: cx, y: cy });
    if (!ownCellBlocked && (!nextCell || this.isCellHardBlockedFor(e, nextCell))) {
      // The unit is standing on a passable cell edge but its next step is blocked: settle it onto the
      // safe cell centre so the next fresh route starts cleanly instead of oscillating on the edge.
      e.x = cx + 0.5;
      e.y = cy + 0.5;
      this.evaluateEnemyRoute(e, congestion, true);
    }
  }

  private speedFactor(e: Enemy): number {
    return this.time < e.slowUntil ? e.slowFactor : 1;
  }

  private enemyAttacksBase(e: Enemy, dt: number): void {
    if (!e.reachedBase) {
      e.reachedBase = true;
      this.stats.enemiesReachedBase++;
    }
    const base = this.structures.get(this.baseId);
    if (!base) return;
    e.angle = Math.atan2(base.y + base.h / 2 - e.y, base.x + base.w / 2 - e.x);
    e.attackTimer -= dt;
    if (e.attackTimer <= 0) {
      e.attackTimer = e.attackInterval;
      this.damageBase(e.baseDamage, e.x, e.y);
    }
  }

  private updateAirEnemy(e: Enemy, dt: number): void {
    const def = ENEMIES[e.type];
    const base = this.structures.get(this.baseId);
    if (!base) return;
    const baseDist = this.distanceToBase(e.x, e.y);
    const bx = base.x + base.w / 2;
    const by = base.y + base.h / 2;
    const dx = bx - e.x;
    const dy = by - e.y;
    const dist = Math.hypot(dx, dy) || 1;
    if (baseDist > e.attackRange) {
      const step = e.speed * dt;
      e.x += (dx / dist) * step;
      e.y += (dy / dist) * step;
      e.angle = Math.atan2(dy, dx);
    } else {
      this.enemyAttacksBase(e, dt);
    }
    e.bombTimer -= dt;
    if (e.bombTimer <= 0) {
      let best: WallStructure | null = null;
      let bestDist = def.bombRadius;
      for (const s of this.structures.values()) {
        if (s.kind !== 'wall') continue;
        const d = Math.hypot(s.x + 0.5 - e.x, s.y + 0.5 - e.y);
        if (d <= bestDist) {
          bestDist = d;
          best = s;
        }
      }
      if (best) {
        e.bombTimer = def.bombInterval;
        const wx = best.x + 0.5;
        const wy = best.y + 0.5;
        this.emit({ type: 'bomb', x: wx, y: wy, radius: 1.2 });
        this.damageWall(best, def.bombDamage, 'aircraft');
      } else {
        e.bombTimer = 0.5;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Player aircraft
  // -------------------------------------------------------------------------

  private findAircraftTarget(a: PlayerAircraft): Enemy | undefined {
    let best: Enemy | undefined;
    let bestDist = Infinity;
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - a.x, e.y - a.y);
      if (d > 17) continue;
      const score = d - (e.air ? 2.5 : 0);
      if (score < bestDist) {
        bestDist = score;
        best = e;
      }
    }
    return best;
  }

  private updatePlayerAircraft(dt: number): void {
    if (this.playerAircraft.length === 0) return;
    const base = this.structures.get(this.baseId);
    if (!base) return;
    const baseX = base.x + base.w / 2;
    const baseY = base.y + base.h / 2;
    for (const a of this.playerAircraft) {
      a.cooldown = Math.max(0, a.cooldown - dt);
      let target = a.targetId !== null ? this.enemies.get(a.targetId) : undefined;
      if (!target || !target.alive) {
        target = this.findAircraftTarget(a);
        a.targetId = target ? target.id : null;
      }
      if (target) {
        const dx = target.x - a.x;
        const dy = target.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        a.angle = Math.atan2(dy, dx);
        const standoff = 2.3;
        if (dist > standoff) {
          const step = Math.min(dist - standoff, PLAYER_AIRCRAFT_SPEED * dt);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
        }
        if (dist <= 3.3 && a.cooldown <= 0) {
          a.cooldown = 0.22;
          this.stats.shotsFired++;
          this.emit({ type: 'shot', family: 'kinetic', beam: true, fromX: a.x, fromY: a.y, toX: target.x, toY: target.y, color: '#7df9ff' });
          this.applyDamage(target, 11, { armorPen: 0.35, modifierId: 'none', sourceName: 'Interceptor', kind: 'kinetic', crit: false });
        }
      } else {
        const radius = 5.2 + (a.id % 3) * 0.55;
        a.orbitAngle += dt * 0.85;
        const ox = baseX + Math.cos(a.orbitAngle) * radius;
        const oy = baseY + Math.sin(a.orbitAngle) * radius;
        const dx = ox - a.x;
        const dy = oy - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01) {
          const step = Math.min(dist, PLAYER_AIRCRAFT_SPEED * 0.85 * dt);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
          a.angle = Math.atan2(dy, dx);
        }
      }
      if (this.status !== 'playing') return;
    }
  }

  // -------------------------------------------------------------------------
  // Projectiles
  // -------------------------------------------------------------------------

  private cutWithBlade(p: Projectile): void {
    if (p.family !== 'saw') return;
    const weapon = WEAPONS[p.weaponId];
    const source = this.structures.get(p.sourceId);
    const turret = source && source.kind === 'turret' ? source : undefined;
    const already = p.hitIds ?? (p.hitIds = []);
    let newHits = 0;
    for (const e of [...this.enemies.values()]) {
      if (!e.alive || e.air) continue;
      if (already.includes(e.id)) continue;
      const reach = 0.55 + e.size * 0.38;
      if (Math.hypot(e.x - p.x, e.y - p.y) > reach) continue;
      already.push(e.id);
      const dealt = this.applyDamage(e, p.damage, {
        armorPen: p.armorPen,
        modifierId: p.modifierId,
        sourceName: weapon.name,
        sourceId: p.sourceId,
        componentId: null,
        crit: p.crit,
        kind: 'saw',
      });
      if (dealt > 0) {
        newHits++;
        this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.42, kind: 'saw' });
      }
      if (this.status !== 'playing') return;
    }
    if (newHits > 0 && turret) this.registerTurretHit(turret);
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      const target = this.enemies.get(p.targetId);
      if (p.homing && target && target.alive) {
        p.tx = target.x;
        p.ty = target.y;
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const dist = Math.hypot(dx, dy);
      const step = p.speed * dt;
      if (p.family === 'saw') this.cutWithBlade(p);
      if (p.life <= 0 || dist <= 0.12 || step >= dist) {
        if (p.life > 0) {
          p.x = p.tx;
          p.y = p.ty;
        }
        if (p.family === 'saw') this.cutWithBlade(p);
        this.projectiles.splice(i, 1);
        this.projectileArrives(p, target);
        if (this.status !== 'playing') return;
      } else if (dist > 0) {
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }
  }

  private projectileArrives(p: Projectile, target: Enemy | undefined): void {
    const weapon = WEAPONS[p.weaponId];
    const source = this.structures.get(p.sourceId);
    const turret = source && source.kind === 'turret' ? source : undefined;
    const impactKind: ImpactKind =
      p.family === 'saw'
        ? 'saw'
        : p.splash > 0
          ? p.family === 'flame'
            ? 'flame'
            : p.family === 'cryo'
              ? 'cryo'
              : 'plasma'
          : p.family === 'cryo'
            ? 'cryo'
            : 'kinetic';
    // Saw blades slice continuously while travelling; nothing extra happens at the end of their flight.
    if (p.family === 'saw') return;
    if (p.splash > 0) {
      this.emit({ type: 'impact', x: p.x, y: p.y, radius: p.splash, kind: impactKind });
      const list = Array.from(this.enemies.values());
      let any = false;
      for (const e of list) {
        if (!e.alive || e.air) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d > p.splash + e.size * 0.3) continue;
        const falloff = 1 - 0.5 * Math.max(0, Math.min(1, d / p.splash));
        const compId = e.id === p.targetId ? p.componentId : null;
        const dealt = this.applyDamage(e, p.damage * falloff, {
          armorPen: p.armorPen,
          modifierId: p.modifierId,
          sourceName: weapon.name,
          sourceId: p.sourceId,
          componentId: compId,
          crit: p.crit,
          kind: this.projectileDamageKind(p),
        });
        if (dealt > 0) any = true;
        // Lava Coater globs stick to every vehicle they splash, coating them in burning lava.
        if (localId(p.weaponId) === 'lava_coater' && e.alive) this.coatInLava(e, p.sourceId);
        if (this.status !== 'playing') return;
      }
      if (any && turret) this.registerTurretHit(turret);
      return;
    }
    if (target && target.alive) {
      this.emit({ type: 'impact', x: target.x, y: target.y, radius: 0.25, kind: impactKind });
      const dealt = this.applyDamage(target, p.damage, {
        armorPen: p.armorPen,
        modifierId: p.modifierId,
        sourceName: weapon.name,
        sourceId: p.sourceId,
        componentId: p.componentId,
        crit: p.crit,
        kind: this.projectileDamageKind(p),
      });
      if (dealt > 0 && turret) this.registerTurretHit(turret);
    } else {
      this.emit({ type: 'impact', x: p.x, y: p.y, radius: 0.12, kind: impactKind });
    }
  }

  // -------------------------------------------------------------------------
  // Main update
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Controlled script hooks (mod script host). Keep validation in GameApi;
  // these methods perform bounded gameplay operations on validated input.
  // -------------------------------------------------------------------------

  scriptDamageEnemy(enemyId: number, amount: number, opts: { armorPen?: number; source?: string } = {}): { ok: boolean; reason?: string } {
    const e = this.enemies.get(enemyId);
    if (!e || !e.alive) return { ok: false, reason: 'Enemy not found' };
    this.applyDamage(e, amount, { armorPen: Math.max(0, Math.min(1, opts.armorPen ?? 0)), modifierId: 'none', sourceName: opts.source ?? 'Mod script', kind: 'kinetic', crit: false });
    return { ok: true };
  }

  scriptApplyEnemyEffect(enemyId: number, effect: string, value?: number, duration?: number): { ok: boolean; reason?: string } {
    const e = this.enemies.get(enemyId);
    if (!e || !e.alive) return { ok: false, reason: 'Enemy not found' };
    const seconds = Math.max(0.1, Math.min(120, duration ?? 3));
    if (effect === 'burn' || effect === 'ignite') {
      e.burnDps = Math.max(e.burnDps, Math.max(0.1, Math.min(1_000_000, value ?? 8)));
      e.burnUntil = Math.max(e.burnUntil, this.time + seconds);
      if (e.burnTick <= 0) e.burnTick = BURN_TICK;
      return { ok: true };
    }
    if (effect === 'chill' || effect === 'slow') {
      e.slowFactor = Math.min(e.slowFactor, Math.max(0.1, Math.min(1, value ?? 0.6)));
      e.slowUntil = Math.max(e.slowUntil, this.time + seconds);
      return { ok: true };
    }
    return { ok: false, reason: `Unsupported enemy effect "${effect}" (use burn, chill or slow)` };
  }

  scriptSpawnEnemy(type: EnemyType, options: { x?: number; y?: number } = {}): { ok: boolean; enemyId?: number; reason?: string } {
    if (this.status !== 'playing') return { ok: false, reason: 'Mission is not active' };
    if (!this.hasBase()) return { ok: false, reason: 'No base deployed' };
    if (!ENEMIES[type]) return { ok: false, reason: `Unknown enemy type "${type}"` };
    const base = this.getBase();
    const candidates: Array<[number, number]> = [];
    if (options.x !== undefined && options.y !== undefined) candidates.push([Math.floor(options.x), Math.floor(options.y)]);
    else {
      const cx = base.x + Math.floor(base.w / 2);
      const cy = base.y + Math.floor(base.h / 2);
      for (let r = 6; r <= 10; r++) {
        candidates.push([cx - r, cy], [cx + r, cy], [cx, cy - r], [cx, cy + r]);
      }
    }
    for (const [cellX, cellY] of candidates) {
      const e = this.spawnEnemyAt(type, cellX, cellY);
      if (e) return { ok: true, enemyId: e.id };
    }
    return { ok: false, reason: 'No reachable spawn point for the enemy' };
  }

  /**
   * Spawns a randomised hostile attack group at the frontier boundary. Each
   * enemy receives its own route evaluation through the normal pathfinder, so
   * group members spread across alternate routes instead of following blindly.
   */
  spawnCareerAttack(types: readonly EnemyType[], tier = 0): { spawned: number; enemyIds: number[]; types: EnemyType[] } {
    const enemyIds: number[] = [];
    const spawnedTypes: EnemyType[] = [];
    if (this.status !== 'playing' || this.deploying || !this.hasBase()) return { spawned: 0, enemyIds, types: spawnedTypes };
    // Career threat scales with attack tier through the existing wave curve.
    this.wave = Math.max(1, tier * 2 + 1);
    const gates = 4;
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      if (!ENEMIES[type]) continue;
      if (ENEMIES[type].air && !this.rules.aircraftEnabled) continue;
      // Try each gate in a rotated order so groups enter from varied directions.
      let enemy: Enemy | null = null;
      for (let attempt = 0; attempt < gates && !enemy; attempt++) {
        enemy = this.spawnEnemy(type, (i + attempt) % gates);
      }
      if (enemy) {
        enemyIds.push(enemy.id);
        spawnedTypes.push(type);
      }
    }
    return { spawned: enemyIds.length, enemyIds, types: spawnedTypes };
  }

  update(dt: number): void {
    if (this.status !== 'playing' || this.deploying) return;
    this.time += dt;
    this.tick++;
    this.stats.timePlayed += dt;
    this.routeBudget = 2;

    this.updateSpawns(dt);
    this.updateEnemies(dt);
    if (this.status !== 'playing') return;
    this.updateRoadways(dt);
    if (this.status !== 'playing') return;

    for (const s of this.structures.values()) {
      if (s.kind === 'turret') {
        this.updateTurret(s, dt);
        if (this.status !== 'playing') return;
      }
    }

    this.updatePlayerAircraft(dt);
    if (this.status !== 'playing') return;
    this.updateProjectiles(dt);
    if (this.status !== 'playing') return;

    this.validateFocus();

    if (this.waveActive && this.spawnCursor >= this.spawnQueue.length && this.enemies.size === 0) {
      this.finishWave();
    }
  }

  // -------------------------------------------------------------------------
  // Focus report, status & tower warnings for the UI
  // -------------------------------------------------------------------------

  focusReport(enemyId: number, componentId: string | null): FocusReport {
    const report: FocusReport = { total: 0, engaging: 0, preparing: 0, outOfRange: 0, blocked: 0, incompatible: 0, destroyed: 0 };
    const e = this.enemies.get(enemyId);
    for (const s of this.structures.values()) {
      if (s.kind !== 'turret') continue;
      report.total++;
      if (!e || !e.alive) continue;
      const stats = computeTurretStats(s.config, s.upgrades);
      const elig = this.eligibility(s, e, componentId, stats);
      if (elig.eligible) {
        if (s.targetId === enemyId) report.engaging++;
        else report.preparing++;
      } else if (elig.reason === 'out_of_range') report.outOfRange++;
      else if (elig.reason === 'incompatible') report.incompatible++;
      else if (elig.reason === 'blocked') report.blocked++;
      else report.destroyed++;
    }
    return report;
  }

  turretStatus(t: TurretStructure): TurretStatusInfo {
    const stats = computeTurretStats(t.config, t.upgrades);
    const target = t.targetId !== null ? this.enemies.get(t.targetId) : undefined;
    if (target && target.alive) {
      const comp = this.focus && this.focus.enemyId === target.id ? this.focus.componentId : null;
      const elig = this.eligibility(t, target, comp, stats);
      if (elig.eligible) {
        return { code: 'engaging', label: `Engaging ${ENEMIES[target.type].name}`, targetId: target.id, targetName: ENEMIES[target.type].name };
      }
    }
    if (this.focus) {
      const f = this.enemies.get(this.focus.enemyId);
      if (f && f.alive) {
        const elig = this.eligibility(t, f, this.focus.componentId, stats);
        if (elig.eligible) {
          return { code: 'preparing', label: `Preparing to engage ${ENEMIES[f.type].name}`, targetId: f.id, targetName: ENEMIES[f.type].name };
        }
        if (this.focus.mode === 'exclusive') {
          const why =
            elig.reason === 'out_of_range'
              ? 'Out of range'
              : elig.reason === 'blocked'
                ? 'Line of sight blocked'
                : elig.reason === 'incompatible'
                  ? 'Cannot engage this target type'
                  : 'Component already destroyed';
          return { code: 'waiting', label: `Exclusive focus — ${why}`, targetId: f.id, targetName: ENEMIES[f.type].name };
        }
      }
    }
    return { code: 'scanning', label: 'Autonomous — scanning for targets', targetId: null, targetName: null };
  }

  /**
   * Evaluates whether a turret is materially underperforming during the current
   * wave (or the last completed wave between waves). Only real opportunity is
   * counted, so a turret that simply had no enemies in range is never flagged.
   */
  getTurretWarning(t: TurretStructure): TowerWarning | null {
    const m = this.waveActive ? t.metrics : t.lastMetrics;
    if (!m) return null;
    const observed = m.eligibleTime + m.blockedTime + m.incompatibleTime;
    if (observed < 3.5) return null;
    const stats = computeTurretStats(t.config, t.upgrades);

    if (m.incompatibleTime >= 3.5 && m.incompatibleTime > (m.eligibleTime + m.blockedTime) * 1.5) {
      return {
        code: 'incompatible',
        title: 'Tower underperforming',
        detail: 'Enemies passing through its range cannot be engaged by this weapon — for example, ground-only weapons against aircraft.',
        suggestion: 'Add an Autocannon or Pulse Laser for anti-air cover, or design an anti-air turret in the Turret Workshop.',
        critical: m.eligibleTime === 0,
      };
    }
    if (m.blockedTime >= 3.5 && m.blockedTime > m.eligibleTime * 1.25 && m.shots < Math.max(2, observed)) {
      return {
        code: 'blocked',
        title: 'Tower underperforming',
        detail: 'Line of sight is blocked: enemies are passing through its range, but walls, rock formations or other structures are blocking its shots.',
        suggestion: 'Reposition the turret or open a firing lane through your defences.',
        critical: false,
      };
    }
    const mitigationRatio = m.damage + m.mitigated > 0 ? m.mitigated / (m.damage + m.mitigated) : 0;
    if (m.eligibleTime >= 4 && m.hits >= 4 && mitigationRatio > 0.34 && m.damage > 0) {
      return {
        code: 'armour',
        title: 'Tower underperforming',
        detail: 'This weapon is struggling against armour — a large share of its direct damage is being absorbed by enemy armour.',
        suggestion: `Upgrade its damage or switch to a weapon with more armour penetration (Rail Cannon or Pulse Laser). Current penetration: ${Math.round(stats.armorPen * 100)}%.`,
        critical: mitigationRatio > 0.5,
      };
    }
    if (m.eligibleTime >= 5 && m.shots >= 6 && m.damage < stats.dps * m.eligibleTime * 0.16) {
      return {
        code: 'low_damage',
        title: 'Tower underperforming',
        detail: 'This turret is dealing very little damage compared with its potential, relative to the targets passing through its range.',
        suggestion: 'Upgrade Damage or Fire Rate, review its targeting policy, or replace it with a weapon better suited to the current enemies.',
        critical: m.eligibleTime >= 9,
      };
    }
    return null;
  }

  bossComponents(e: Enemy): BossComponentState[] {
    return e.boss ? e.boss.components : [];
  }

  componentDef(e: Enemy, compId: string): BossComponentDef | undefined {
    return ENEMIES[e.type].boss?.components.find((c) => c.id === compId);
  }

  depositInfo(id: string): Deposit | null {
    return this.world.deposits.get(id) ?? null;
  }

  obstacleInfo(id: string): Obstacle | null {
    return this.world.obstacles.get(id) ?? null;
  }

  biomeLabelAt(x: number, y: number): string {
    return biomeLabel(this.world.biomeAt(x, y));
  }

  resourceInfo(resource: ResourceType) {
    return RESOURCE_INFO[resource];
  }

  // -------------------------------------------------------------------------
  // Serialization
  // -------------------------------------------------------------------------

  serialize(): SerializedSim {
    return {
      version: 2,
      rules: { ...this.rules },
      rngState: this.rng.getState(),
      time: this.time,
      tick: this.tick,
      credits: this.credits,
      nextId: this.nextId,
      gridVersion: this.gridVersion,
      world: this.world.serialize(),
      structures: Array.from(this.structures.values()).map((s) => structuredClone(s)),
      enemies: Array.from(this.enemies.values()).map((e) => structuredClone(e)),
      projectiles: this.projectiles.map((p) => ({ ...p })),
      playerAircraft: this.playerAircraft.map((a) => ({ ...a })),
      focus: this.focus ? { ...this.focus } : null,
      status: this.status,
      wave: this.wave,
      waveActive: this.waveActive,
      spawnQueue: this.spawnQueue.map((s) => ({ ...s })),
      spawnCursor: this.spawnCursor,
      waveClock: this.waveClock,
      waveTotal: this.waveTotal,
      waveSpawned: this.waveSpawned,
      waveKilled: this.waveKilled,
      waveLeaked: this.waveLeaked,
      waveStartTime: this.waveStartTime,
      waveStartBaseDamage: this.waveStartBaseDamage,
      waveRewardCredits: this.waveRewardCredits,
      waveCombat: cloneCombat(this.waveCombat),
      lastWaveCombat: cloneCombat(this.lastWaveCombat),
      stats: { ...this.stats, damageBySource: { ...this.stats.damageBySource }, killsByType: { ...this.stats.killsByType } },
      waveHistory: this.waveHistory.map((w) => ({ ...w })),
    };
  }

  static fromSerialized(data: SerializedSim): Simulation {
    const sim = new Simulation(data.rules, data.world);
    sim.rng.setState(data.rngState);
    sim.time = data.time;
    sim.tick = data.tick;
    sim.credits = data.credits;
    sim.nextId = data.nextId;
    sim.gridVersion = data.gridVersion;
    sim.occupancy.clear();
    sim.occupancyNum.clear();
    sim.structures.clear();
    for (const s of data.structures) {
      const st = structuredClone(s);
      sim.structures.set(st.id, st);
      if (st.kind === 'base') sim.baseId = st.id;
      sim.fillOccupancy(st, st.id);
      if (st.kind === 'roadway') {
        if (!st.trapType) st.trapType = 'roadway';
        if (typeof st.passes !== 'number') st.passes = 0;
        if (typeof st.cooldown !== 'number') st.cooldown = 0;
        if (!Array.isArray(st.seen)) st.seen = [];
        if (typeof st.snaps !== 'number') st.snaps = 0;
        if (typeof st.level !== 'number') st.level = 0;
      }
      if (st.kind === 'turret') {
        st.targetId = null;
        st.thinkTimer = 0;
        if (!st.metrics) st.metrics = emptyMetrics();
        if (!st.lastMetrics) st.lastMetrics = emptyMetrics();
        if (st.shotsHit === undefined) st.shotsHit = 0;
        if (st.kills === undefined) st.kills = 0;
        if (st.waveDamage === undefined) st.waveDamage = 0;
        if (st.lastWaveDamage === undefined) st.lastWaveDamage = 0;
      }
    }
    sim.deploying = !sim.structures.has(sim.baseId);
    sim.enemies = new Map();
    for (const e of data.enemies) {
      const enemy = structuredClone(e);
      if (enemy.thinkTimer === undefined) enemy.thinkTimer = 0.8;
      if (enemy.blockedTime === undefined) enemy.blockedTime = 0;
      if (enemy.obstacleAttackTimer === undefined) enemy.obstacleAttackTimer = 0;
      if (enemy.pathCost === undefined) enemy.pathCost = 0;
      if (enemy.burnSourceId === undefined) enemy.burnSourceId = null;
      if (enemy.lastHitSourceId === undefined) enemy.lastHitSourceId = null;
      sim.enemies.set(enemy.id, enemy);
    }
    sim.projectiles = data.projectiles.map((p) => ({ ...p }));
    sim.playerAircraft = data.playerAircraft.map((a) => ({ ...a }));
    sim.focus = data.focus ? { ...data.focus } : null;
    sim.status = data.status;
    sim.wave = data.wave;
    sim.waveActive = data.waveActive;
    sim.spawnQueue = data.spawnQueue.map((s) => ({ ...s }));
    sim.spawnCursor = data.spawnCursor;
    sim.waveClock = data.waveClock;
    sim.waveTotal = data.waveTotal;
    sim.waveSpawned = data.waveSpawned;
    sim.waveKilled = data.waveKilled;
    sim.waveLeaked = data.waveLeaked;
    sim.waveStartTime = data.waveStartTime;
    sim.waveStartBaseDamage = data.waveStartBaseDamage ?? 0;
    sim.waveRewardCredits = data.waveRewardCredits ?? 0;
    sim.waveCombat = { ...emptyCombat(), ...(data.waveCombat ?? {}), bySource: { ...(data.waveCombat?.bySource ?? {}) }, byEnemyType: { ...(data.waveCombat?.byEnemyType ?? {}) } };
    sim.lastWaveCombat = { ...emptyCombat(), ...(data.lastWaveCombat ?? {}), bySource: { ...(data.lastWaveCombat?.bySource ?? {}) }, byEnemyType: { ...(data.lastWaveCombat?.byEnemyType ?? {}) } };
    sim.stats = { ...emptyStats(), ...data.stats, damageBySource: { ...(data.stats?.damageBySource ?? {}) }, killsByType: { ...(data.stats?.killsByType ?? {}) } };
    sim.waveHistory = (data.waveHistory ?? []).map((w) => ({ ...w }));
    return sim;
  }
}

export type { AStarResult, WeaponId, FrameId };
