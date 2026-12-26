import type {
  AirbaseStructure,
  RunwayStructure,
  ReceiverStructure,
  TeleporterStructure,
  MinerStructure,
  BaseStructure,
  BossComponentDef,
  BossComponentState,
  DamageKind,
  DefenseStructure,
  Deposit,
  Eligibility,
  Enemy,
  EnemyType,
  MutationId,
  FocusOrder,
  FrameId,
  GameRules,
  ImpactKind,
  ModeParticipant,
  ModeState,
  ModeTeamState,
  ModifierId,
  Obstacle,
  PlayerAircraft,
  PlayerMissileState,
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
  TerritoryState,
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
  assignModeTeams,
  computeTerritoryLayout,
  modeUsesTerritories,
  resolveGameMode,
  territorySafeRects,
  type ModeLayout,
} from './modes';
import { MAX_MUTATIONS, mutationForDamageKind, rollEnemyAdaptive, rollEnemyMutations } from './mutations';
import { enemyIntelligence, type EnemyIntelligence } from './intelligence';
import { worldGenFor } from './worldGen';
import {
  ammoFeature,
  defenseFeature,
  getFeatureStage,
  getResearchStageById,
  getUnlockedFeatures,
  structureFeature,
  terrainFeature,
  trapFeature,
  weaponFeature,
} from '../Game/Progression/researchUnlocks';
import {
  createMissileState,
  missileDamagePerHit,
  missileProductionSeconds,
  missileSiloUpgradeCost,
  missileStockCap,
  resolveMissileVolley,
  samStockCap,
  samUpgradeCost,
} from './missiles';
import {
  AIRCRAFT_CAPACITY,
  AIRCRAFT_COST,
  JET_ATTACK_INTERVAL,
  JET_DAMAGE,
  JET_RANGE,
  JET_SCAN_RANGE,
  JET_SPEED,
  JET_STANDOFF,
  RUNWAY_COST,
  RUNWAY_H,
  RUNWAY_HP,
  RUNWAY_JETS,
  RUNWAY_W,
  RECEIVER_COST,
  RECEIVER_HP,
  MINER_AGGRO_RANGE,
  MINER_ATTACK_RANGE,
  MINER_COST,
  MINER_HP,
  MINER_MAX_LEVEL,
  MINER_MAX_PRESTIGE,
  minerPrestigeCost,
  minerPrestigeMultiplier,
  minerUpgradeCost,
  minerWaveMultiplier,
  minerYieldPerSec,
  TELEPORT_COOLDOWN,
  TELEPORT_HP,
  TELEPORT_MAX,
  TELEPORT_SMART_COST,
  teleporterCost,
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
  turretUpgradeCost,
  emptyUpgrades,
  terrainMoveCost,
  terrainSpeedFactor,
  turretCost,
  waveBonus,
  waveScaling,
} from './content';
import {
  exploreCostForTier,
  BASE_H,
  BASE_W,
  ChunkedWorld,
  DEPLOY_ANCHOR_MAX_X,
  DEPLOY_ANCHOR_MAX_Y,
  DEPLOY_ANCHOR_MIN,
  DEPLOY_REVEAL_RADIUS,
  RESOURCE_INFO,
  TERRAIN_ATTACH_DIRS,
  biomeLabel,
  cellKey,
  hash01,
  hashU32,
  type Chunk,
} from './world';
import { bfsReach, cellId, findPath, type AStarResult, type Cell } from '../engine/navigation/pathfinding';
import { RNG } from '../engine/math/rng';
import { localId, canonicalId } from '../Game/Content/ContentIdentifier';
import { getCostResearchModifiers } from '../Game/Progression/researchEffects';
import {
  aggregateFieldEffects,
  fieldResearchNode,
  validateFieldResearchUnlock,
  type FieldResearchEffects,
} from '../Game/Progression/fieldResearch';
import {
  AMMUNITION,
  ammoPrerequisites,
  ammoTrialCost,
  ammoUnlockChain,
  DEFENSE_DEFS,
  STANDARD_AMMO,
  TERRAIN_DEFS,
  UPGRADE_DEFS,
  WALL_MOUNT_MIN_LEVEL,
  ammoPotency,
  canMountWeaponOnWall,
  compatibleAmmoFor,
  defenseStats,
  defenseUpgradeCost,
  enemyDisplacementMass,
  safeUpgradeLevel,
  towerCostMultiplier,
  wallUpgradeQuote,
  weaponMagazineProfile,
  type AmmoDef,
  type DefenseType,
  type DefenseUpgradeStat,
  type EngineeredTerrain,
} from './arsenal';

export const FIXED_DT = 1 / 60;
const BLOCK_SENTINEL = -2;
const SOLO_WALLET = 'solo';
const MODE_PLAYER_COLORS = ['#7fd4ff', '#ffb471', '#c9a0ff', '#8ee38e', '#ff8fa3', '#f2d675', '#8fe6d0', '#ff9f6b'];
const DIVIDER_WALL_HP = 1_000_000_000;
const SPRING_TRAP_CHANCE = 0.4;
const SPRING_TRAP_PITY = 5;
const SPRING_TRAP_COOLDOWN = 1.4;
const ENEMY_BARRICADE_MIN_WAVE = 2;
const BARRICADE_MISSILE_WEAPONS = ['rocket_battery', 'plasma_mortar'];
/** Rocket-escape bursts faster than this (tiles) that collide with a barrier/tower injure and daze the enemy. */
const ROCKET_CRASH_SPEED_THRESHOLD = 1.6;
const ROCKET_CRASH_BASE_DAMAGE = 22;
const ROCKET_CRASH_DAMAGE_PER_SPEED = 16;
const ROCKET_CRASH_DAZE_DURATION = 2.8;
const ROCKET_CRASH_DAZE_SPEED_FACTOR = 0.55;
const ROCKET_CRASH_DAZE_OUTGOING_FACTOR = 0.5;
const BOSS_INNATE_MUTATIONS: Record<string, MutationId[]> = {
  frost_warden: ['cryo'],
  dune_tyrant: ['flame'],
  skybreaker: ['plasma'],
};
export const SPRING_SIDES = { north: 1, east: 2, south: 4, west: 8 } as const;
const SPRING_SIDE_ORDER: ReadonlyArray<{ bit: number; name: 'north' | 'east' | 'south' | 'west'; dx: number; dy: number }> = [
  { bit: SPRING_SIDES.north, name: 'north', dx: 0, dy: 1 },
  { bit: SPRING_SIDES.east, name: 'east', dx: 1, dy: 0 },
  { bit: SPRING_SIDES.south, name: 'south', dx: 0, dy: -1 },
  { bit: SPRING_SIDES.west, name: 'west', dx: -1, dy: 0 },
];
const PLAYER_AIRCRAFT_SPEED = 3.4;
const BURN_TICK = 0.25;
const MAX_EVENTS = 8000;
/** Saboteurs treat a wall cell as slightly more expensive than open ground so they breach direct walls instead of long detours. */
const WALL_BREACH_COST = 1.5;
/** Long-range weapons that fire into the battle; Null Saboteurs detour to wreck these emplacements. */
const SABOTAGE_WEAPONS: readonly WeaponId[] = ['railcannon', 'plasma_mortar', 'rocket_battery'];
const SABOTAGE_COST = 0.8;
const MAX_TURRET_METRICS_TIME = 600;
/** Uniform base-contact distance for every ground chassis (small scouts through Colossi). */
const BASE_ASSAULT_CONTACT = 1.2;

export type BuildableKind = 'wall' | 'turret' | 'airbase' | 'runway' | 'teleporter' | 'receiver' | 'miner' | 'trap' | 'roadway';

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
  ammo?: AmmoDef;
  potency?: number;
  /** Crash/impact damage that ignores mutation immunity (e.g. rocket-escape collisions). */
  unavoidable?: boolean;
}

interface MinerRoute {
  minerId: number;
  path: Cell[] | null;
  index: number;
  version: number;
  retryAt: number;
}

interface GravityWell {
  x: number;
  y: number;
  radius: number;
  pullStrength: number;
  remaining: number;
  captureRadius: number;
  /** Non-boss enemies at or below this health fraction can be swallowed; 1 = always. */
  executeThreshold: number;
  /** Remaining enemies this well may swallow (0 = no capture). */
  capturesLeft: number;
  potency: number;
  sourceId?: number;
  kind: 'void' | 'singularity';
  ownerWeapon?: string;
  damagePerSecond: number;
  tickClock: number;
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
    mutationsSeen: {},
    adaptiveSeen: 0,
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

/** Per-run counters used by seasonal challenges and tactical run reviews. */
export interface RunMetrics {
  /** Largest number of damaging towers (turrets, static defences and mounted wall weapons) ever on the field at once. */
  combatTowersPeak: number;
  turretsBuilt: number;
  defensesBuilt: number;
  wallMountsBuilt: number;
  /** Ammunition types equipped at least once during the run. */
  ammoUsed: string[];
  /** Enemy kills grouped by damage category: hazard, shock, blade, void/gravity, radiation. */
  killsByCategory: Record<string, number>;
}

function emptyRunMetrics(): RunMetrics {
  return { combatTowersPeak: 0, turretsBuilt: 0, defensesBuilt: 0, wallMountsBuilt: 0, ammoUsed: [], killsByCategory: {} };
}

export function normalizeRunMetrics(raw: unknown): RunMetrics {
  const out = emptyRunMetrics();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  out.combatTowersPeak = int(r.combatTowersPeak);
  out.turretsBuilt = int(r.turretsBuilt);
  out.defensesBuilt = int(r.defensesBuilt);
  out.wallMountsBuilt = int(r.wallMountsBuilt);
  if (Array.isArray(r.ammoUsed)) {
    for (const a of r.ammoUsed) if (typeof a === 'string' && a && !out.ammoUsed.includes(a)) out.ammoUsed.push(a);
  }
  if (r.killsByCategory && typeof r.killsByCategory === 'object') {
    for (const [k, v] of Object.entries(r.killsByCategory as Record<string, unknown>)) out.killsByCategory[k] = int(v);
  }
  return out;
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
  /** Per-player credit wallets. Solo/legacy play uses the single SOLO_WALLET key. */
  wallets: Record<string, number> = {};
  /** Multiplayer mode roster, team assignment, subdivided territories and winners. */
  modeState: ModeState | null = null;
  /** Timestamp before the next enemy cover barricade may be deployed. */
  private enemyBarricadeNextAt = 0;
  /** Wallet currently used by `credits` (the acting player in multiplayer). */
  activePlayerId: string | null = null;
  get credits(): number {
    return this.wallets[this.walletKey()] ?? 0;
  }
  set credits(value: number) {
    this.wallets[this.walletKey()] = value;
  }
  nextId = 2;
  gridVersion = 1;

  structures = new Map<number, Structure>();
  baseId = 1;
  enemies = new Map<number, Enemy>();
  projectiles: Projectile[] = [];
  playerAircraft: PlayerAircraft[] = [];
  /** Engineered terrain added during the match (cellKey -> water | lava). */
  terrainBlocks = new Map<string, EngineeredTerrain>();
  /** Transient gravity wells created by void / singularity ammunition. */
  private gravityWells: GravityWell[] = [];
  focus: FocusOrder | null = null;
  status: SimStatus = 'playing';
  deploying = true;
  events: SimEvent[] = [];
  /** Per-enemy progress tracker used to recover any unit that stops making headway. */
  private stuckWatch = new Map<number, { x: number; y: number; t: number }>();
  /** Caps heavy A* route evaluations per simulation tick so periodic re-planning never causes a frame spike. */
  private routeBudget = 2;
  /** Ephemeral approach routes for enemies within 5 cells of a resource miner. */
  private minerRoutes = new Map<number, MinerRoute>();
  /**
   * Unlocked research stage ids per player wallet key. A missing entry means
   * "legacy/sandbox: everything unlocked" so unit tests and older saves keep
   * working; configured players (local profile, multiplayer cards) are gated.
   */
  private researchStagesByPlayer = new Map<string, Set<string>>();
  /** PvP / Team-vs-Team strategic missile silo and SAM state keyed by participant id. */
  private missileStates = new Map<string, PlayerMissileState>();
  /** Per-run Field Research Points earned from boss waves (reset every new game). */
  private fieldResearchPoints = new Map<string, number>();
  /** Per-run Field Research nodes unlocked with Field RP (reset every new game). */
  private fieldResearchNodes = new Map<string, Set<string>>();
  /** Per-run temporary ammunition trials bought with in-game credits for this game only. */
  private trialAmmo = new Map<string, Set<string>>();
  /**
   * Performance preference: maximum simultaneously active wave enemies (0 = unlimited).
   * Enforced by deferring new wave spawns, never by deleting enemies or skipping
   * wave completion. A wave still ends only after every queued enemy has spawned and been resolved.
   */
  maxActiveEnemies = 0;
  /** Per-run challenge/tactical counters (not part of the simulation's deterministic scoring). */
  runMetrics: RunMetrics = emptyRunMetrics();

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
    this.world = new ChunkedWorld(rules.seed, restoreWorld, worldGenFor(rules));
    this.wallets[SOLO_WALLET] = rules.startingCredits;
    this.deploying = !restoreWorld || restoreWorld.baseX === null;
  }

  // -------------------------------------------------------------------------
  // Multiplayer mode setup, wallets and ownership
  // -------------------------------------------------------------------------

  /** Configures a live room roster, wallets and (for divided modes) territories, bases and divider walls. */
  setupMultiplayerMode(mode: GameRules['gameMode'], roster: Array<{ id: string; name?: string }>): void {
    const resolved = mode && mode !== 'solo' ? mode : resolveGameMode(this.rules);
    if (resolved === 'solo') return;
    const seen = new Set<string>();
    const clean = roster.filter((p) => {
      if (!p || !p.id || seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });
    const players = clean.length > 0 ? clean : [{ id: 'player-1', name: 'Commander' }];
    const ids = players.map((p) => p.id);
    const assignments = assignModeTeams(resolved, ids);
    const teams: ModeTeamState[] = assignments.teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      playerIds: [...t.playerIds],
    }));
    const participants: ModeParticipant[] = players.map((p, index) => {
      const team = teams.find((t) => t.playerIds.includes(p.id));
      return {
        id: p.id,
        name: p.name || `Commander ${index + 1}`,
        teamId: team?.id ?? null,
        alive: true,
        baseId: null,
        territoryId: null,
      };
    });
    this.modeState = {
      mode: resolved,
      participants,
      teams,
      territories: [],
      winnerIds: [],
      winnerTeamIds: [],
      resolved: false,
    };
    this.wallets = {};
    for (const p of participants) this.wallets[p.id] = this.rules.startingCredits;
    this.activePlayerId = participants[0]?.id ?? null;
    if (modeUsesTerritories(resolved)) this.setupDividedMode();
  }

  private setupDividedMode(): void {
    const state = this.modeState;
    if (!state) return;
    const teamMode = state.mode === 'team-vs-team';
    const count = teamMode ? Math.max(1, state.teams.length) : Math.max(1, state.participants.length);
    const layout: ModeLayout = computeTerritoryLayout(count);
    // Carve safe buildable pockets, spawn lanes and divider strips before placing structures.
    layout.territories.forEach((t) => {
      for (const rect of territorySafeRects(t)) this.world.carveRect(rect.x0, rect.y0, rect.x1, rect.y1);
      if (t.dividerX !== null) this.world.carveRect(t.dividerX, t.y0, t.dividerX, t.y1);
    });
    this.nextId = 2;
    const territories: TerritoryState[] = [];
    layout.territories.forEach((t, index) => {
      let ownerIds: string[] = [];
      let teamId: string | null = null;
      let color = MODE_PLAYER_COLORS[index % MODE_PLAYER_COLORS.length];
      if (teamMode) {
        const team = state.teams[index];
        if (team) {
          ownerIds = [...team.playerIds];
          teamId = team.id;
          color = team.color;
        }
      } else {
        const player = state.participants[index];
        if (player) {
          ownerIds = [player.id];
          color = MODE_PLAYER_COLORS[index % MODE_PLAYER_COLORS.length];
        }
      }
      const baseId = index === 0 ? this.baseId : this.allocId();
      const base: BaseStructure = {
        id: baseId,
        kind: 'base',
        x: t.baseX,
        y: t.baseY,
        w: BASE_W,
        h: BASE_H,
        hp: this.rules.baseHealth,
        maxHp: this.rules.baseHealth,
        ...(teamId ? { teamId } : {}),
        ...(!teamId && ownerIds.length === 1 ? { ownerId: ownerIds[0] } : {}),
      };
      this.structures.set(base.id, base);
      this.fillOccupancy(base, base.id);
      const territory: TerritoryState = {
        id: `territory-${index + 1}`,
        ownerIds,
        teamId,
        color,
        x0: t.x0,
        y0: t.y0,
        x1: t.x1,
        y1: t.y1,
        baseId,
        dividerX: t.dividerX,
      };
      territories.push(territory);
      for (const player of state.participants) {
        if (ownerIds.includes(player.id)) {
          player.baseId = baseId;
          player.territoryId = territory.id;
        }
      }
    });
    // Uncrossable divider walls between adjacent territories. Each strip keeps open north/south edges.
    for (const territory of territories) {
      if (territory.dividerX === null) continue;
      for (let y = territory.y0; y <= territory.y1; y++) {
        const id = this.allocId();
        const wall: WallStructure = {
          id,
          kind: 'wall',
          x: territory.dividerX,
          y,
          w: 1,
          h: 1,
          hp: DIVIDER_WALL_HP,
          maxHp: DIVIDER_WALL_HP,
          level: 0,
          armor: 0.75,
          totalCost: 0,
          divider: true,
        };
        this.structures.set(id, wall);
        this.fillOccupancy(wall, id);
      }
    }
    state.territories = territories;
    const primary = this.structures.get(this.baseId);
    if (primary && primary.kind === 'base') {
      this.world.baseX = primary.x;
      this.world.baseY = primary.y;
    }
    this.world.exploreCenterX = layout.centerX;
    this.world.exploreCenterY = layout.centerY;
    this.world.exploreRadius = layout.revealRadius;
    this.world.exploreTier = 0;
    this.world.deploying = false;
    this.deploying = false;
    this.gridVersion++;
  }

  private walletKey(): string {
    if (this.activePlayerId && this.wallets[this.activePlayerId] !== undefined) return this.activePlayerId;
    const first = this.modeState?.participants[0]?.id;
    if (first && this.wallets[first] !== undefined) return first;
    return SOLO_WALLET;
  }

  /** Selects which participant's wallet subsequent spending/income uses. */
  setActivePlayer(playerId: string | null): void {
    this.activePlayerId = playerId;
  }

  /**
   * Configures a player's persistent research unlocks for gating. Pass `null`
   * stageIds to restore legacy/sandbox all-unlocked behaviour for that player.
   */
  setPlayerResearchStages(playerId: string | null, stageIds: readonly string[] | null): void {
    const key = playerId ?? SOLO_WALLET;
    if (stageIds === null) this.researchStagesByPlayer.delete(key);
    else this.researchStagesByPlayer.set(key, new Set(stageIds));
  }

  /** Unlocked research stage ids for a player, or null when that player is in all-unlocked fallback mode. */
  getPlayerResearchStages(playerId?: string | null): string[] | null {
    const key = playerId ?? this.walletKey();
    const set = this.researchStagesByPlayer.get(key);
    return set ? [...set] : null;
  }

  /** Feature-gating helper for a specific player wallet key. */
  private isFeatureUnlockedFor(key: string, feature: string): boolean {
    if (!getFeatureStage(feature)) return true; // ungated core content or mod content
    const stages = this.researchStagesByPlayer.get(key);
    if (!stages) return true; // legacy / sandbox: everything unlocked
    return getUnlockedFeatures(Array.from(stages)).has(feature);
  }

  /** True when the acting player has researched the feature (or gating is not configured). */
  isFeatureUnlocked(feature: string): boolean {
    return this.isFeatureUnlockedFor(this.walletKey(), feature);
  }

  private featureLockedReason(feature: string): string | null {
    if (this.isFeatureUnlocked(feature)) return null;
    const stage = getFeatureStage(feature);
    return `Locked — research ${stage?.name ?? feature} in Research first`;
  }

  /** Feature key required to place a buildable structure, or null when it has no research gate. */
  featureForBuildable(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): string | null {
    switch (kind) {
      case 'wall':
        return structureFeature('wall');
      case 'airbase':
        return structureFeature('airbase');
      case 'runway':
        return structureFeature('runway');
      case 'miner':
        return structureFeature('miner');
      case 'teleporter':
        return structureFeature('teleporter');
      case 'receiver':
        return structureFeature('receiver');
      case 'roadway':
        return trapFeature('roadway');
      case 'trap':
        return trapFeature(trapType ?? 'roadway');
      case 'turret':
        return config ? weaponFeature(config.weaponId) : null;
      default:
        return null;
    }
  }

  /** Whether the acting player's research unlocks the given buildable. */
  canResearchPlace(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): boolean {
    const feature = this.featureForBuildable(kind, config, trapType);
    return !feature || this.isFeatureUnlocked(feature);
  }

  /**
   * Buys a research stage with in-match credits for the acting player. The
   * matching profile persistence happens in the session (local/host flow);
   * the simulation owns prerequisite + credit validation and the unlock set.
   */
  /**
   * Adds a permanently researched stage to the acting player's simulation state.
   * Permanent nodes are paid for with profile Research Points (validated and
   * persisted by the progression service); the simulation only owns unlock state.
   */
  unlockResearchStage(stageId: string): { ok: boolean; reason?: string; name?: string } {
    const key = this.walletKey();
    const stages = this.researchStagesByPlayer.get(key);
    if (!stages) return { ok: false, reason: 'Research is already unlocked' };
    const def = getResearchStageById(stageId);
    if (!def) return { ok: false, reason: 'Unknown research stage' };
    if (stages.has(def.id)) return { ok: false, reason: 'Already researched' };
    const missing = (def.prerequisites ?? []).filter((p) => !stages.has(p));
    if (missing.length > 0) {
      const names = missing.map((id) => getResearchStageById(id)?.name ?? id).join(', ');
      return { ok: false, reason: `Requires ${names} first` };
    }
    stages.add(def.id);
    this.emit({ type: 'researchUnlock', stageId: def.id, name: def.name, playerId: key });
    return { ok: true, name: def.name };
  }

  // -------------------------------------------------------------------------
  // Per-run Field Research (temporary upgrades) and ammunition trials
  // -------------------------------------------------------------------------

  /** Run-scoped Field Research state for a player (defaults to the acting player). */
  getFieldResearchState(playerId?: string | null): { points: number; nodes: string[] } {
    const key = playerId ?? this.walletKey();
    return {
      points: Math.max(0, Math.floor(this.fieldResearchPoints.get(key) ?? 0)),
      nodes: Array.from(this.fieldResearchNodes.get(key) ?? []),
    };
  }

  /** Run-scoped temporary ammo trials for a player (defaults to the acting player). */
  getTrialAmmo(playerId?: string | null): string[] {
    const key = playerId ?? this.walletKey();
    return Array.from(this.trialAmmo.get(key) ?? []);
  }

  private fieldEffectsForKey(key: string): FieldResearchEffects {
    return aggregateFieldEffects(this.fieldResearchNodes.get(key) ?? []);
  }

  /** Player key used for field bonuses on a structure. */
  private fieldOwnerKey(s: Structure): string {
    if (s.ownerId) return s.ownerId;
    if (this.modeState && s.kind === 'base' && s.teamId) {
      const team = this.modeState.teams.find((t) => t.id === s.teamId);
      return team?.playerIds[0] ?? this.walletKey();
    }
    return this.modeState ? this.walletKey() : SOLO_WALLET;
  }

  /** Current Field Research point total for the acting player. */
  get fieldPoints(): number {
    return this.getFieldResearchState().points;
  }

  /**
   * Unlocks a temporary Field Research node for the acting player using Field RP
   * earned from boss waves. Resets at the start of every new game.
   */
  unlockFieldResearch(nodeId: string): { ok: boolean; reason?: string; cost?: number; points?: number; name?: string } {
    const key = this.walletKey();
    const unlocked = this.fieldResearchNodes.get(key) ?? new Set<string>();
    const points = Math.max(0, Math.floor(this.fieldResearchPoints.get(key) ?? 0));
    const check = validateFieldResearchUnlock(nodeId, unlocked, points);
    if (!check.ok) return { ok: false, reason: check.reason, cost: check.cost };
    const def = fieldResearchNode(nodeId)!;
    if (!this.fieldResearchNodes.has(key)) this.fieldResearchNodes.set(key, unlocked);
    unlocked.add(def.id);
    const remaining = points - (check.cost ?? 0);
    this.fieldResearchPoints.set(key, remaining);
    this.emit({ type: 'fieldResearchUnlock', nodeId: def.id, name: def.name, playerId: key, points: remaining });
    return { ok: true, cost: check.cost, points: remaining, name: def.name };
  }

  /** Awards 1 Field RP to every living player (solo player gets 1) after a boss wave. */
  private awardBossWaveFieldPoints(wave: number): void {
    const keys = this.modeState
      ? this.modeState.participants.filter((p) => p.alive).map((p) => p.id)
      : [SOLO_WALLET];
    for (const key of keys) {
      const total = Math.max(0, Math.floor(this.fieldResearchPoints.get(key) ?? 0)) + 1;
      this.fieldResearchPoints.set(key, total);
      this.emit({ type: 'fieldResearchPoint', playerId: key, amount: 1, total, wave });
    }
  }

  /** True when the ammo round can be equipped by the acting player right now (permanent or this-game trial). */
  isAmmoAvailable(ammoId: string): boolean {
    if (ammoId === 'standard') return true;
    if (!AMMUNITION[ammoId]) return false;
    if (this.isFeatureUnlocked(ammoFeature(ammoId))) return true;
    return this.trialAmmo.get(this.walletKey())?.has(ammoId) ?? false;
  }

  /** Buys a per-game temporary trial of an ammunition type with credits (resets next game). */
  unlockAmmoTrial(ammoId: string): { ok: boolean; reason?: string; cost?: number } {
    const ammo = AMMUNITION[ammoId];
    if (!ammo) return { ok: false, reason: 'Unknown ammunition' };
    if (ammoId === 'standard') return { ok: false, reason: 'Standard ammunition is always available' };
    if (this.isFeatureUnlocked(ammoFeature(ammoId))) return { ok: false, reason: 'Already permanently researched' };
    const key = this.walletKey();
    const set = this.trialAmmo.get(key) ?? new Set<string>();
    if (set.has(ammoId)) return { ok: false, reason: 'Already trialed for this game' };
    const cost = ammoTrialCost(ammoId);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more`, cost };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    this.trialAmmo.set(key, set);
    set.add(ammoId);
    this.emit({ type: 'ammoTrial', ammoId, playerId: key, cost });
    return { ok: true, cost };
  }

  // -------------------------------------------------------------------------
  // PvP / Team-vs-Team strategic missiles (miners only) and SAM counters
  // -------------------------------------------------------------------------

  /** Strategic missiles are only active in divided PvP and Team-vs-Team matches. */
  missileWarfareEnabled(): boolean {
    const mode = this.modeState?.mode;
    return mode === 'pvp' || mode === 'team-vs-team';
  }

  private ensureMissileState(playerId: string): PlayerMissileState {
    let state = this.missileStates.get(playerId);
    if (!state) {
      state = createMissileState();
      this.missileStates.set(playerId, state);
    }
    return state;
  }

  /** Read-only strategic state for a participant (defaults to the acting player). */
  getMissileState(playerId?: string | null): PlayerMissileState {
    const key = playerId ?? this.walletKey();
    const state = this.missileStates.get(key);
    return state ? { ...state } : createMissileState();
  }

  /** Defender team members whose pooled interceptors and best SAM level guard the miner. */
  private samDefendersFor(target: Structure): ModeParticipant[] {
    const state = this.modeState;
    if (!state) return [];
    if (state.mode === 'team-vs-team') {
      const teamId = target.teamId ?? state.participants.find((p) => p.id === target.ownerId)?.teamId ?? null;
      if (teamId) return state.participants.filter((p) => p.alive && p.teamId === teamId);
    }
    const owner = state.participants.find((p) => p.id === target.ownerId);
    return owner && owner.alive ? [owner] : [];
  }

  /** Pooled defensive SAM capability for a defender group: highest level and total ready interceptors. */
  pooledSamDefense(defenderIds: readonly string[]): { samLevel: number; interceptors: number; members: ModeParticipant[] } {
    const state = this.modeState;
    const members = state ? state.participants.filter((p) => defenderIds.includes(p.id) && p.alive) : [];
    let samLevel = 0;
    let interceptors = 0;
    for (const p of members) {
      const st = this.missileStates.get(p.id);
      if (!st) continue;
      samLevel = Math.max(samLevel, st.samLevel);
      interceptors += st.interceptors;
    }
    return { samLevel, interceptors, members };
  }

  private confirmHostileMinerTarget(target: Structure, actor: ModeParticipant): string | null {
    const state = this.modeState;
    if (!state) return 'Missile strikes require a PvP or Team vs Team match';
    if (target.kind === 'base') return 'Bases cannot be targeted by missiles';
    if (target.kind !== 'miner') return 'Missiles can only target enemy Resource Miners';
    const targetTeam = target.teamId ?? state.participants.find((p) => p.id === target.ownerId)?.teamId ?? null;
    const sameTeam = Boolean(actor.teamId && targetTeam && actor.teamId === targetTeam);
    if (sameTeam || target.ownerId === actor.id) return 'Cannot target your own team’s miner';
    // In PvP a miner belonging to an eliminated participant is still fair game if it exists.
    if (state.mode === 'team-vs-team' && actor.teamId && targetTeam === actor.teamId) return 'Cannot target your own team’s miner';
    return null;
  }

  /** Buys the next offensive missile silo level for the acting player. */
  upgradeMissileSilo(): { ok: boolean; reason?: string; cost?: number; level?: number; missiles?: number } {
    if (!this.missileWarfareEnabled()) return { ok: false, reason: 'Missile silos are only available in PvP and Team vs Team modes' };
    const actor = this.actorParticipant();
    if (!actor) return { ok: false, reason: 'No commander in this match' };
    if (!actor.alive) return { ok: false, reason: 'Your base was destroyed — spectating' };
    const state = this.ensureMissileState(actor.id);
    const cost = missileSiloUpgradeCost(state.siloLevel);
    if (cost === null) return { ok: false, reason: 'Missile silo is already at maximum level' };
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    state.siloLevel += 1;
    state.missiles = missileStockCap(state.siloLevel);
    state.nextMissileAt = this.time + missileProductionSeconds(state.siloLevel);
    this.emit({ type: 'missileUpgrade', playerId: actor.id, kind: 'silo', level: state.siloLevel });
    return { ok: true, cost, level: state.siloLevel, missiles: state.missiles };
  }

  /** Buys the next surface-to-air missile level for the acting player. */
  upgradeSam(): { ok: boolean; reason?: string; cost?: number; level?: number; interceptors?: number } {
    if (!this.missileWarfareEnabled()) return { ok: false, reason: 'Surface-to-air missiles are only available in PvP and Team vs Team modes' };
    const actor = this.actorParticipant();
    if (!actor) return { ok: false, reason: 'No commander in this match' };
    if (!actor.alive) return { ok: false, reason: 'Your base was destroyed — spectating' };
    const state = this.ensureMissileState(actor.id);
    const cost = samUpgradeCost(state.samLevel);
    if (cost === null) return { ok: false, reason: 'Surface-to-air missiles are already at maximum level' };
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    state.samLevel += 1;
    state.interceptors = samStockCap(state.samLevel);
    state.nextInterceptorAt = this.time + missileProductionSeconds(state.samLevel);
    this.emit({ type: 'missileUpgrade', playerId: actor.id, kind: 'sam', level: state.samLevel });
    return { ok: true, cost, level: state.samLevel, interceptors: state.interceptors };
  }

  /**
   * Launches a salvo of offensive missiles at a hostile Resource Miner. The
   * defender's pooled SAM automatically engages: each interceptor consumes one
   * incoming missile and wins unless the attacker's silo level is strictly
   * higher. Leftover missiles hit the miner for silo-scaled damage. Bases and
   * every non-miner structure are rejected targets.
   */
  launchMissileStrike(
    targetId: number,
    count: number,
  ): { ok: boolean; reason?: string; salvo?: number; intercepted?: number; leaked?: number; damage?: number; destroyed?: boolean; targetName?: string } {
    if (!this.missileWarfareEnabled()) return { ok: false, reason: 'Missile strikes are only available in PvP and Team vs Team modes' };
    const actor = this.actorParticipant();
    if (!actor) return { ok: false, reason: 'No commander in this match' };
    if (!actor.alive) return { ok: false, reason: 'Your base was destroyed — spectating' };
    const target = this.structures.get(targetId);
    if (!target) return { ok: false, reason: 'Target no longer exists' };
    const targetError = this.confirmHostileMinerTarget(target, actor);
    if (targetError) return { ok: false, reason: targetError };
    const attacker = this.ensureMissileState(actor.id);
    if (attacker.siloLevel < 1) return { ok: false, reason: 'Build a Missile Silo first (Base panel → Missile Command)' };
    if (attacker.missiles < 1) return { ok: false, reason: 'No missiles in the silo — wait for reload' };
    const requested = Math.floor(Number.isFinite(count) ? count : 1);
    const salvo = Math.max(1, Math.min(attacker.missiles, requested));
    const defenders = this.samDefendersFor(target);
    const pooled = this.pooledSamDefense(defenders.map((p) => p.id));
    const outcome = resolveMissileVolley(attacker.siloLevel, salvo, pooled.samLevel, pooled.interceptors);
    attacker.missiles -= outcome.salvo;
    // Spend defensive interceptors from the team pool (highest SAM level first).
    let toSpend = outcome.countersUsed;
    for (const member of [...pooled.members].sort((a, b) => (this.getMissileState(b.id).samLevel - this.getMissileState(a.id).samLevel) || a.id.localeCompare(b.id))) {
      if (toSpend <= 0) break;
      const st = this.ensureMissileState(member.id);
      const take = Math.min(st.interceptors, toSpend);
      st.interceptors -= take;
      toSpend -= take;
    }
    const tx = target.x + target.w / 2;
    const ty = target.y + target.h / 2;
    const actorBase = actor.baseId !== null ? this.structures.get(actor.baseId) : undefined;
    const fromX = actorBase ? actorBase.x + actorBase.w / 2 : tx;
    const fromY = actorBase ? actorBase.y + actorBase.h / 2 : ty;
    this.emit({ type: 'missileLaunch', playerId: actor.id, targetId, fromX, fromY, x: tx, y: ty, count: outcome.salvo });
    if (outcome.intercepted > 0) this.emit({ type: 'missileIntercept', x: tx, y: ty, count: outcome.intercepted });
    let damage = 0;
    let destroyed = false;
    const targetName = 'Resource Miner';
    if (outcome.leaked > 0) {
      damage = outcome.leaked * missileDamagePerHit(attacker.siloLevel);
      const before = target.hp;
      this.damageStructure(target, damage, 'missile');
      destroyed = !this.structures.has(target.id) || target.hp <= 0;
      this.emit({ type: 'missileImpact', x: tx, y: ty, count: outcome.leaked, damage: Math.max(0, before - Math.max(0, target.hp)) });
    }
    return {
      ok: true,
      salvo: outcome.salvo,
      intercepted: outcome.intercepted,
      leaked: outcome.leaked,
      damage,
      destroyed,
      targetName,
    };
  }

  /** Advances missile silo and SAM stockpiles for every participant while the match runs. */
  private updateMissileProduction(): void {
    if (!this.missileWarfareEnabled() || !this.modeState) return;
    for (const p of this.modeState.participants) {
      if (!p.alive) continue;
      const st = this.ensureMissileState(p.id);
      if (st.siloLevel > 0) {
        const cap = missileStockCap(st.siloLevel);
        if (st.missiles < cap) {
          if (st.nextMissileAt <= 0) st.nextMissileAt = this.time + missileProductionSeconds(st.siloLevel);
          while (st.missiles < cap && this.time >= st.nextMissileAt) {
            st.missiles += 1;
            st.nextMissileAt += missileProductionSeconds(st.siloLevel);
          }
        } else {
          st.nextMissileAt = this.time + missileProductionSeconds(st.siloLevel);
        }
      }
      if (st.samLevel > 0) {
        const cap = samStockCap(st.samLevel);
        if (st.interceptors < cap) {
          if (st.nextInterceptorAt <= 0) st.nextInterceptorAt = this.time + missileProductionSeconds(st.samLevel);
          while (st.interceptors < cap && this.time >= st.nextInterceptorAt) {
            st.interceptors += 1;
            st.nextInterceptorAt += missileProductionSeconds(st.samLevel);
          }
        } else {
          st.nextInterceptorAt = this.time + missileProductionSeconds(st.samLevel);
        }
      }
    }
  }

  walletOf(playerId: string): number {
    return this.wallets[playerId] ?? 0;
  }

  private creditWallet(playerId: string | null | undefined, amount: number): string {
    const key = playerId && this.wallets[playerId] !== undefined ? playerId : this.walletKey();
    this.wallets[key] = (this.wallets[key] ?? 0) + amount;
    return key;
  }

  private actorParticipant(): ModeParticipant | null {
    if (!this.modeState) return null;
    return (
      this.modeState.participants.find((p) => p.id === this.activePlayerId) ??
      this.modeState.participants[0] ??
      null
    );
  }

  private placementOwnership(): { ownerId?: string; teamId?: string } {
    const actor = this.actorParticipant();
    if (!actor) return {};
    return { ownerId: actor.id, ...(actor.teamId ? { teamId: actor.teamId } : {}) };
  }

  /** Reason the acting player cannot build here, or null when allowed. */
  private actorBuildBlock(fp: { x: number; y: number; w: number; h: number }): string | null {
    const state = this.modeState;
    if (!state) return null;
    const actor = this.actorParticipant();
    if (!actor) return 'No commander in this match';
    if (!actor.alive) return 'Your base was destroyed — spectating';
    if (!modeUsesTerritories(state.mode)) return null;
    const territory = state.territories.find((t) => t.id === actor.territoryId);
    if (!territory) return 'Your territory is no longer available';
    for (let y = fp.y; y < fp.y + fp.h; y++) {
      for (let x = fp.x; x < fp.x + fp.w; x++) {
        if (x < territory.x0 || x > territory.x1 || y < territory.y0 || y > territory.y1) {
          return 'Outside your territory — build inside your own divided zone';
        }
      }
    }
    return null;
  }

  /** Whether the acting player is allowed to control/upgrade/sell an existing structure. */
  private canControlStructure(s: Structure): boolean {
    const state = this.modeState;
    if (s.kind === 'wall' && s.enemyBarricade) return false;
    if (!state) return true;
    const actor = this.actorParticipant();
    if (!actor) return true;
    if (!actor.alive) return false;
    if (s.kind === 'wall' && s.enemyBarricade) return false;
    if (!modeUsesTerritories(state.mode)) return true;
    if (s.kind === 'wall' && s.divider) return false;
    if (state.mode === 'team-vs-team') {
      if (s.teamId && s.teamId === actor.teamId) return true;
      if (s.ownerId) {
        const owner = state.participants.find((p) => p.id === s.ownerId);
        return Boolean(owner && owner.teamId === actor.teamId);
      }
      return false;
    }
    return s.ownerId === actor.id;
  }

  /** True when a structure belongs to another player/team in a divided match. */
  isHostileStructure(s: Structure): boolean {
    const state = this.modeState;
    if (!state || !modeUsesTerritories(state.mode)) return false;
    if (s.kind === 'wall' && (s.enemyBarricade || s.divider)) return false;
    const actor = this.actorParticipant();
    if (!actor) return false;
    return !this.canControlStructure(s);
  }

  private territoryForBase(baseId: number): TerritoryState | null {
    return this.modeState?.territories.find((t) => t.baseId === baseId) ?? null;
  }

  /** Divider walls conceptually run the full height of the divided canvas (no route may cross them). */
  private isDividerColumn(x: number): boolean {
    const list = this.modeState?.territories;
    if (!list) return false;
    for (const t of list) {
      if (t.dividerX !== null && t.dividerX === x) return true;
    }
    return false;
  }

  private isTerritoryFrontier(t: TerritoryState, x: number, y: number): boolean {
    if (x < t.x0 || x > t.x1 || y < t.y0 || y > t.y1) return false;
    return y === t.y0 || y === t.y1;
  }

  private baseForTarget(targetBaseId?: number): BaseStructure | null {
    const id = targetBaseId ?? this.baseId;
    const base = this.structures.get(id);
    return base && base.kind === 'base' && base.hp > 0 ? base : null;
  }

  private aliveBases(): BaseStructure[] {
    const out: BaseStructure[] = [];
    for (const s of this.structures.values()) {
      if (s.kind === 'base' && s.hp > 0) out.push(s);
    }
    return out;
  }

  /** Base belonging to the active/acting player (or the primary base in solo/shared play). */
  localBase(): BaseStructure | undefined {
    const state = this.modeState;
    const actor = this.actorParticipant();
    if (state && actor) {
      if (actor.teamId) {
        const territory = state.territories.find((t) => t.teamId === actor.teamId);
        if (territory) {
          const base = this.structures.get(territory.baseId);
          if (base && base.kind === 'base') return base;
        }
      }
      if (actor.baseId !== null) {
        const base = this.structures.get(actor.baseId);
        if (base && base.kind === 'base') return base;
      }
    }
    const base = this.structures.get(this.baseId);
    return base && base.kind === 'base' ? base : undefined;
  }

  // -------------------------------------------------------------------------
  // Basic helpers
  // -------------------------------------------------------------------------

  allocId(): number {
    return this.nextId++;
  }

  hasBase(): boolean {
    return this.aliveBases().length > 0;
  }

  getBase(): BaseStructure {
    const base = this.structures.get(this.baseId);
    if (!base || base.kind !== 'base') throw new Error('No command base has been founded yet');
    return base;
  }

  baseHp(): number {
    const base = this.localBase() ?? this.structures.get(this.baseId);
    return base && base.kind === 'base' ? base.hp : 0;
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
    return this.isBaseAdjacentTo(this.structures.get(this.baseId), x, y);
  }

  private isBaseAdjacentTo(b: Structure | undefined, x: number, y: number): boolean {
    if (!b) return false;
    if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return false;
    const inside = (cx: number, cy: number): boolean => cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h;
    return inside(x + 1, y) || inside(x - 1, y) || inside(x, y + 1) || inside(x, y - 1);
  }

  distanceToBase(x: number, y: number, targetBaseId?: number): number {
    const raw = this.structures.get(targetBaseId ?? this.baseId);
    const b = raw && raw.kind === 'base' ? raw : undefined;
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
    if (this.modeState && this.modeState.participants.length > 0) {
      const actor = this.actorParticipant();
      if (actor && !actor.alive) return fail('Your base was destroyed — spectating');
    }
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
    const ownership = this.placementOwnership();
    const base: BaseStructure = {
      id: this.baseId,
      kind: 'base',
      x: anchorX,
      y: anchorY,
      w: BASE_W,
      h: BASE_H,
      hp: this.rules.baseHealth,
      maxHp: this.rules.baseHealth,
      ...ownership,
    };
    this.structures.set(base.id, base);
    this.fillOccupancy(base, base.id);
    this.world.foundBase(anchorX, anchorY);
    this.deploying = false;
    if (this.modeState) {
      for (const p of this.modeState.participants) {
        if (p.baseId === null) p.baseId = base.id;
      }
    }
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
    if (this.isDividerColumn(x)) return false;
    const id = this.occupancy.get(cellKey(x, y));
    if (id !== undefined) {
      // Vanishing roadways are drivable traps, not obstacles: they never block a route.
      const s = id >= 0 ? this.structures.get(id) : undefined;
      const passableStructure =
        s?.kind === 'roadway' ||
        s?.kind === 'teleporter' ||
        s?.kind === 'receiver' ||
        (s?.kind === 'wall' && Boolean(s.enemyBarricade)) ||
        (s?.kind === 'defense' && DEFENSE_DEFS[s.defenseType as DefenseType]?.blocksRouting === false);
      if (!s || !passableStructure) return false;
    }
    if (this.terrainBlocks.has(cellKey(x, y))) return false;
    return this.world.isPassableTerrain(x, y);
  }

  /** True when every living base can still be reached from its territory/explored frontier. */
  routesIntact(extraBlock?: { x: number; y: number; w: number; h: number }): boolean {
    const bases = this.aliveBases();
    if (bases.length === 0) return false;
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
    let allOk = true;
    for (const base of bases) {
      const territory = this.territoryForBase(base.id);
      const ring = this.ringCells(base).filter((c) => this.passableForRoute(c.x, c.y));
      let ok = false;
      if (ring.length > 0) {
        ok = bfsReach({
          starts: ring,
          passable: (x, y) => this.passableForRoute(x, y),
          found: (x, y) => (territory ? this.isTerritoryFrontier(territory, x, y) : this.world.isBoundaryCell(x, y)),
          maxVisited: 90000,
        });
      }
      if (!ok) {
        allOk = false;
        break;
      }
    }
    for (const k of blocked) this.occupancy.delete(k);
    return allOk;
  }

  /** True when a ground vehicle at (cx, cy) has a legal open route to the command base's perimeter. */
  cellReachesBase(cx: number, cy: number): boolean {
    if (!this.passableForRoute(cx, cy)) return false;
    return bfsReach({
      starts: [{ x: cx, y: cy }],
      passable: (x, y) => this.passableForRoute(x, y),
      found: (x, y) => this.isBaseAdjacent(x, y),
      maxVisited: 90000,
    });
  }

  /**
   * Every placed receiver must always be able to access the base (same accessibility rule as the
   * frontier route). Validates with an optional structure footprint temporarily treated as solid.
   */
  receiversAccessible(extraBlock?: { x: number; y: number; w: number; h: number }): boolean {
    const receivers: ReceiverStructure[] = [];
    for (const s of this.structures.values()) if (s.kind === 'receiver') receivers.push(s);
    if (receivers.length === 0) return true;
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
    let ok = true;
    for (const r of receivers) {
      if (!this.cellReachesBase(r.x, r.y)) {
        ok = false;
        break;
      }
    }
    for (const k of blocked) this.occupancy.delete(k);
    return ok;
  }

  footprintFor(kind: BuildableKind, cx: number, cy: number): { x: number; y: number; w: number; h: number } {
    if (kind === 'airbase') {
      return { x: cx - Math.floor(AIRBASE_W / 2), y: cy - Math.floor(AIRBASE_H / 2), w: AIRBASE_W, h: AIRBASE_H };
    }
    if (kind === 'runway') {
      return { x: cx - Math.floor(RUNWAY_W / 2), y: cy - Math.floor(RUNWAY_H / 2), w: RUNWAY_W, h: RUNWAY_H };
    }
    return { x: cx, y: cy, w: 1, h: 1 };
  }

  // -------------------------------------------------------------------------
  // Engineered terrain (water / lava channels)
  // -------------------------------------------------------------------------

  terrainAtCell(x: number, y: number): EngineeredTerrain | undefined {
    return this.terrainBlocks.get(cellKey(x, y));
  }

  /** Generated terrain source for the given engineered channel type, if this cell is a natural pool. */
  naturalTerrainSourceAt(x: number, y: number): EngineeredTerrain | null {
    return this.world.naturalHazardAt(x, y);
  }

  /**
   * True when placing `type` at (cx,cy) touches a matching natural source directly
   * (orthogonally or diagonally) or connects through an existing matching channel
   * that already reaches a source.
   */
  private terrainConnectsToSource(type: EngineeredTerrain, cx: number, cy: number): boolean {
    const sourceAt = (x: number, y: number): boolean => this.naturalTerrainSourceAt(x, y) === type;
    const sameEngineered = (x: number, y: number): boolean => this.terrainBlocks.get(cellKey(x, y)) === type;
    const visited = new Set<string>();
    const queue: Array<{ x: number; y: number }> = [];
    for (const [dx, dy] of TERRAIN_ATTACH_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (sourceAt(nx, ny)) return true;
      if (sameEngineered(nx, ny)) {
        const k = cellKey(nx, ny);
        if (!visited.has(k)) {
          visited.add(k);
          queue.push({ x: nx, y: ny });
        }
      }
    }
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const [dx, dy] of TERRAIN_ATTACH_DIRS) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (sourceAt(nx, ny)) return true;
        if (!sameEngineered(nx, ny)) continue;
        const k = cellKey(nx, ny);
        if (visited.has(k)) continue;
        visited.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
    return false;
  }

  /** True when a footprint is alongside (8-way) an existing lava channel or natural volcanic lava pool. */
  private touchesLava(fp: { x: number; y: number; w: number; h: number }): boolean {
    for (let y = fp.y - 1; y <= fp.y + fp.h; y++) {
      for (let x = fp.x - 1; x <= fp.x + fp.w; x++) {
        if (x >= fp.x && x < fp.x + fp.w && y >= fp.y && y < fp.y + fp.h) continue;
        if (this.terrainBlocks.get(cellKey(x, y)) === 'lava') return true;
        if (this.naturalTerrainSourceAt(x, y) === 'lava') return true;
      }
    }
    return false;
  }

  canPlaceTerrain(type: EngineeredTerrain, cx: number, cy: number): { ok: boolean; reason?: string; cost: number } {
    const def = TERRAIN_DEFS[type];
    const cost = def?.cost ?? 0;
    const fail = (reason: string) => ({ ok: false, reason, cost });
    if (!def) return fail('Unknown terrain type');
    if (this.deploying) return fail('Deploy the command base first');
    if (this.status !== 'playing') return fail('Mission ended');
    const terrainLock = this.featureLockedReason(terrainFeature(type));
    if (terrainLock) return fail(terrainLock);
    const terrBlock = this.actorBuildBlock({ x: cx, y: cy, w: 1, h: 1 });
    if (terrBlock) return fail(terrBlock);
    if (!this.world.isExplored(cx, cy)) return fail('Outside explored area — explore further first');
    if (this.terrainBlocks.has(cellKey(cx, cy))) return fail('Terrain already engineered here');
    if (this.structureAtCell(cx, cy)) return fail('Structure in the way');
    if (this.isBaseCell(cx, cy)) return fail('Cannot replace the command base');
    if (this.world.obstacleAt(cx, cy)) return fail('Blocked by a natural obstacle');
    if (this.world.depositAt(cx, cy)) return fail('Resource deposit in the way');
    if (this.world.terrainAt(cx, cy) === 2) return fail('Natural hazard already occupies this cell');
    if (!this.terrainConnectsToSource(type, cx, cy)) {
      return fail(
        type === 'lava'
          ? 'Lava must attach to a natural volcanic lava pool (orthogonally or diagonally)'
          : 'Water must attach to a natural swamp deep pool (orthogonally or diagonally)',
      );
    }
    for (const e of this.enemies.values()) {
      if (!e.alive || e.air) continue;
      if (Math.floor(e.x) === cx && Math.floor(e.y) === cy) return fail('Enemy in the way');
    }
    if (this.credits < cost) return fail(`Insufficient credits — need £${Math.ceil(cost - this.credits)} more`);
    const key = cellKey(cx, cy);
    this.terrainBlocks.set(key, type);
    const intact = this.routesIntact();
    const receiversOk = this.receiversAccessible();
    this.terrainBlocks.delete(key);
    if (!intact) return fail('Denied — engineered terrain cannot seal the last route to the base');
    if (!receiversOk) return fail('Denied — engineered terrain cannot cut a receiver off from the base');
    return { ok: true, cost };
  }

  placeTerrain(type: EngineeredTerrain, cx: number, cy: number): PlacementResult {
    const check = this.canPlaceTerrain(type, cx, cy);
    if (!check.ok) return { ok: false, reason: check.reason };
    this.terrainBlocks.set(cellKey(cx, cy), type);
    this.credits -= check.cost;
    this.stats.creditsSpent += check.cost;
    this.gridVersion++;
    this.emit({ type: 'terrain', x: cx, y: cy, terrain: type });
    return { ok: true, cost: check.cost, x: cx, y: cy };
  }

  /** Removes engineered terrain (no refund). Returns true when a block was removed. */
  removeTerrain(cx: number, cy: number): boolean {
    const key = cellKey(cx, cy);
    if (!this.terrainBlocks.has(key)) return false;
    if (this.modeState && modeUsesTerritories(this.modeState.mode)) {
      const actor = this.actorParticipant();
      const territory = actor ? this.modeState.territories.find((t) => t.id === actor.territoryId) : undefined;
      if (!actor?.alive || !territory || cx < territory.x0 || cx > territory.x1 || cy < territory.y0 || cy > territory.y1) return false;
    }
    this.terrainBlocks.delete(key);
    this.gridVersion++;
    this.emit({ type: 'terrain', x: cx, y: cy, terrain: 'clear' });
    return true;
  }

  // -------------------------------------------------------------------------
  // Static defensive structures (radiation, blades, push, gate, black hole)
  // -------------------------------------------------------------------------

  canPlaceDefense(type: DefenseType, cx: number, cy: number): PlacementCheck {
    const def = DEFENSE_DEFS[type];
    const fp = { x: cx, y: cy, w: 1, h: 1 };
    if (!def) return { ok: false, reason: 'Unknown defensive structure', cost: 0, footprint: fp, hp: 0 };
    const cost = Math.max(0, Math.round(def.cost * towerCostMultiplier(this.towerCount())));
    const hp = def.hp;
    const fail = (reason: string): PlacementCheck => ({ ok: false, reason, cost, footprint: fp, hp });
    if (this.deploying) return fail('Deploy the command base first');
    if (this.status !== 'playing') return fail('Mission ended');
    const defLock = this.featureLockedReason(defenseFeature(type));
    if (defLock) return fail(defLock);
    const terrBlock = this.actorBuildBlock(fp);
    if (terrBlock) return fail(terrBlock);
    if (!this.world.isExplored(cx, cy)) return fail('Outside explored area — explore further first');
    if (this.world.terrainAt(cx, cy) === 2) return fail('Hazardous terrain — cannot build here');
    if (this.world.obstacleAt(cx, cy)) return fail('Blocked by a natural obstacle');
    if (this.world.depositAt(cx, cy)) return fail('Resource deposit in the way');
    if (this.occupancy.has(cellKey(cx, cy))) return fail('Cell occupied');
    if (this.terrainBlocks.has(cellKey(cx, cy))) return fail('Engineered terrain in the way');
    if (this.isBaseCell(cx, cy)) return fail('Cell occupied by the command base');
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const radius = Math.max(0.42, e.size * 0.5);
      const nx = Math.max(cx, Math.min(e.x, cx + 1));
      const ny = Math.max(cy, Math.min(e.y, cy + 1));
      if (Math.hypot(e.x - nx, e.y - ny) < radius + 0.08) return fail('Enemy in the way');
    }
    if (this.credits < cost) return fail(`Insufficient credits — need £${Math.ceil(cost - this.credits)} more`);
    if (def.blocksRouting) {
      if (!this.routesIntact(fp)) return fail('Denied — permanent construction cannot seal the last route to the base');
      if (!this.receiversAccessible(fp)) return fail('Denied — construction cannot cut a receiver off from the base');
    }
    return { ok: true, cost, footprint: fp, hp };
  }

  placeDefense(type: DefenseType, cx: number, cy: number): PlacementResult {
    const check = this.canPlaceDefense(type, cx, cy);
    if (!check.ok) return { ok: false, reason: check.reason };
    const id = this.allocId();
        const s: DefenseStructure = {
      id,
      kind: 'defense',
      defenseType: type,
      kills: 0,
      x: cx,
      y: cy,
      w: 1,
      h: 1,
      hp: check.hp,
      maxHp: check.hp,
      totalCost: check.cost,
      upgrades: {},
      cooldown: 0,
      angle: -Math.PI / 2,
      spin: 0,
      hitTimers: {},
      ...this.placementOwnership(),
    };
    this.credits -= check.cost;
    this.stats.creditsSpent += check.cost;
    this.structures.set(id, s);
    this.fillOccupancy(s, id);
    this.gridVersion++;
    this.runMetrics.defensesBuilt++;
    this.noteCombatTowersPeak();
    this.emit({ type: 'place', kind: 'defense', x: cx, y: cy, entityId: type });
    return { ok: true, id, cost: check.cost, x: cx, y: cy };
  }

  /** Lists structures that would be affected by a black hole tower placed at (cx, cy). */
  blackholeInfluenceAt(cx: number, cy: number, levels: Record<string, number> = {}): Array<{ id: number; name: string; distance: number; x: number; y: number }> {
    const stats = defenseStats('blackhole', levels);
    const radius = stats.radius;
    const tx = cx + 0.5;
    const ty = cy + 0.5;
    const out: Array<{ id: number; name: string; distance: number; x: number; y: number }> = [];
    for (const s of this.structures.values()) {
      if (s.kind === 'base' || s.kind === 'roadway') continue;
      if (s.x === cx && s.y === cy) continue;
      const sx = s.x + s.w / 2;
      const sy = s.y + s.h / 2;
      const d = Math.hypot(sx - tx, sy - ty);
      if (d > radius) continue;
      const name = s.kind === 'turret' ? WEAPONS[s.config.weaponId].name : s.kind === 'defense' ? DEFENSE_DEFS[s.defenseType as DefenseType]?.name ?? 'Defence' : s.kind === 'airbase' ? 'Airbase' : s.kind === 'runway' ? 'Runway' : s.kind === 'teleporter' ? 'Teleporter' : s.kind === 'receiver' ? 'Receiver' : s.kind === 'miner' ? 'Resource Miner' : s.kind === 'wall' ? (s.mount ? `Wall + ${WEAPONS[s.mount.config.weaponId].name}` : 'Wall') : 'Structure';
      out.push({ id: s.id, name, distance: Math.round(d * 10) / 10, x: sx, y: sy });
    }
    out.sort((a, b) => a.distance - b.distance);
    return out;
  }

  upgradeDefense(id: number, stat: DefenseUpgradeStat): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'defense') return { ok: false, reason: 'Not a defensive structure' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only upgrade your own defences' };
    const def = DEFENSE_DEFS[s.defenseType as DefenseType];
    if (!def || !def.upgrades[stat]) return { ok: false, reason: 'Unknown upgrade for this structure' };
    const level = safeUpgradeLevel(s.upgrades[stat] ?? 0);
    const cost = defenseUpgradeCost(def, stat, level);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.upgrades[stat] = level + 1;
    s.totalCost += cost;
    const hpGain = Math.round(def.hp * 0.1);
    s.maxHp += hpGain;
    s.hp = Math.min(s.maxHp, s.hp + hpGain);
    this.emit({ type: 'upgrade', x: s.x, y: s.y, entityId: s.defenseType, structureKind: 'defense' });
    return { ok: true, cost };
  }

  /** Number of tower-type structures currently built (turrets, wall-mounted weapons and static defences). */
  towerCount(): number {
    let count = 0;
    for (const s of this.structures.values()) {
      if (s.kind === 'turret' || s.kind === 'defense' || (s.kind === 'wall' && s.mount)) count++;
    }
    return count;
  }

  /** Teleporter gates placed so far (max 5 per world). */
  teleporterCount(): number {
    let n = 0;
    for (const s of this.structures.values()) if (s.kind === 'teleporter') n++;
    return n;
  }

  receiverCount(): number {
    let n = 0;
    for (const s of this.structures.values()) if (s.kind === 'receiver') n++;
    return n;
  }

  private receivers(): ReceiverStructure[] {
    const out: ReceiverStructure[] = [];
    for (const s of this.structures.values()) if (s.kind === 'receiver') out.push(s);
    return out;
  }

  private nearestReceiver(x: number, y: number): ReceiverStructure | null {
    let best: ReceiverStructure | null = null;
    let bestDist = Infinity;
    for (const r of this.receivers()) {
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestDist || (d === bestDist && best && r.id < best.id)) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  private noteCombatTowersPeak(): void {
    const n = this.towerCount();
    if (n > this.runMetrics.combatTowersPeak) this.runMetrics.combatTowersPeak = n;
  }

  private noteAmmoUsed(ammoId: string | undefined): void {
    const id = ammoId || 'standard';
    if (!this.runMetrics.ammoUsed.includes(id)) this.runMetrics.ammoUsed.push(id);
  }

  private noteKillCategory(category: string): void {
    this.runMetrics.killsByCategory[category] = (this.runMetrics.killsByCategory[category] ?? 0) + 1;
  }

  /** Current price multiplier applied to the next tower-type structure. */
  towerCostMultiplier(): number {
    return towerCostMultiplier(this.towerCount());
  }

  /** Current escalated build cost for a wall-mounted weapon. */
  wallMountCost(config: TurretConfig): number {
    return turretCost(config, this.towerCount());
  }

  costFor(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): number {
    if (kind === 'wall') return Math.max(0, Math.round(WALL_COST * getCostResearchModifiers('walls', 'core:wall').costMult));
    if (kind === 'airbase') return Math.max(0, Math.round(AIRBASE_COST * getCostResearchModifiers('walls', 'core:airbase').costMult));
    if (kind === 'runway') return RUNWAY_COST;
    if (kind === 'teleporter') return teleporterCost(this.teleporterCount());
    if (kind === 'receiver') return RECEIVER_COST;
    if (kind === 'miner') return MINER_COST;
    if (kind === 'roadway') return Math.max(0, Math.round(TRAP_DEFS.roadway.cost * getCostResearchModifiers('traps', 'core:roadway').costMult));
    if (kind === 'trap') {
      const chosen = trapType ?? 'roadway';
      return Math.max(0, Math.round(TRAP_DEFS[chosen].cost * getCostResearchModifiers('traps', canonicalId(chosen)).costMult));
    }
    // Turret-like structures become slightly more expensive with every existing tower.
    return config ? turretCost(config, this.towerCount()) : 0;
  }

  hpFor(kind: BuildableKind, config?: TurretConfig, trapType?: TrapKind): number {
    if (kind === 'wall') return Math.round(WALL_HP * getCostResearchModifiers('walls', 'core:wall').hpMult);
    if (kind === 'airbase') return Math.round(AIRBASE_HP * getCostResearchModifiers('walls', 'core:airbase').hpMult);
    if (kind === 'runway') return RUNWAY_HP;
    if (kind === 'teleporter') return TELEPORT_HP;
    if (kind === 'receiver') return RECEIVER_HP;
    if (kind === 'miner') return MINER_HP;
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
    const feature = this.featureForBuildable(kind, config, trapType);
    if (feature) {
      const locked = this.featureLockedReason(feature);
      if (locked) return fail(locked);
    }
    const terrBlock = this.actorBuildBlock(fp);
    if (terrBlock) return fail(terrBlock);
    if (kind === 'turret' && config) {
      const weaponLock = this.featureLockedReason(weaponFeature(config.weaponId));
      if (weaponLock) return fail(weaponLock);
      if (config.ammoId && !this.isAmmoAvailable(config.ammoId)) {
        const stage = getFeatureStage(ammoFeature(config.ammoId));
        return fail(`Locked — research ${stage?.name ?? `${AMMUNITION[config.ammoId]?.name ?? config.ammoId} ammo`} or trial it for this game`);
      }
    }
    if (kind === 'airbase' && !this.rules.aircraftEnabled) return fail('Aircraft system is disabled in these rules');
    if (kind === 'airbase' && this.firstAirbase()) return fail('Only one Airbase may be operational');
    if (kind === 'turret' && config && localId(config.weaponId) === 'lava_coater' && !this.touchesLava(fp)) {
      return fail('Lava Coater must be built alongside a lava block or natural lava pool');
    }
    if (kind === 'teleporter' && this.teleporterCount() >= TELEPORT_MAX) return fail(`Teleporter network limit reached (${TELEPORT_MAX} gates max)`);
    if (kind === 'miner' && !this.world.depositAt(cx, cy)) return fail('Resource Miner must be built on a resource deposit');
    if (kind === 'turret' && !config) return fail('Missing turret configuration');

    for (let yy = fp.y; yy < fp.y + fp.h; yy++) {
      for (let xx = fp.x; xx < fp.x + fp.w; xx++) {
        if (!this.world.isExplored(xx, yy)) return fail('Outside explored area — explore further first');
        const terrain = this.world.terrainAt(xx, yy);
        // Rough/uneven ground can be built on — it is a movement challenge for enemies, not a building ban.
        if (terrain === 2) return fail('Hazardous terrain — cannot build here');
        if (this.world.obstacleAt(xx, yy)) return fail('Blocked by a natural obstacle');
        if (this.world.depositAt(xx, yy) && kind !== 'miner') return fail('Resource deposit in the way');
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
    // The receiver pad is placed on open ground and must itself have a route to the base.
    if (kind === 'receiver' && !this.cellReachesBase(cx, cy)) return fail('Receiver must have an open route to the base');
    // Traps, teleporters and receivers are drivable pass-through pads, so they never seal a route.
    // Miners occupy an already-impassable deposit cell, so they cannot change routing either.
    const passablePad = kind === 'teleporter' || kind === 'receiver';
    if (!isTrap && !passablePad && kind !== 'miner') {
      if (!this.routesIntact(fp)) return fail('Denied — permanent construction cannot seal the last route to the base');
      if (!this.receiversAccessible(fp)) return fail('Denied — construction cannot cut a receiver off from the base');
    }
    return { ok: true, cost, footprint: fp, hp };
  }

  placeStructure(kind: BuildableKind, cx: number, cy: number, config?: TurretConfig, trapType?: TrapKind, springSides?: number): PlacementResult {
    const check = this.canPlace(kind, cx, cy, config, trapType);
    if (!check.ok) return { ok: false, reason: check.reason };
    const id = this.allocId();
    const fp = check.footprint;
    const common = { id, x: fp.x, y: fp.y, w: fp.w, h: fp.h, hp: check.hp, maxHp: check.hp, ...this.placementOwnership() };
    const isTrap = kind === 'trap' || kind === 'roadway';
    let s: Structure;
    if (kind === 'wall') {
      s = { ...common, kind: 'wall', level: 0, armor: 0, totalCost: check.cost } satisfies WallStructure;
    } else if (kind === 'airbase') {
      s = { ...common, kind: 'airbase', totalCost: check.cost } satisfies AirbaseStructure;
    } else if (kind === 'runway') {
      s = { ...common, kind: 'runway', totalCost: check.cost } satisfies RunwayStructure;
    } else if (kind === 'teleporter') {
      const nearest = this.nearestReceiver(cx, cy);
      s = {
        ...common,
        kind: 'teleporter',
        totalCost: check.cost,
        receiverId: nearest?.id ?? null,
        smartRouting: false,
        rules: {},
        teleports: 0,
      } satisfies TeleporterStructure;
    } else if (kind === 'receiver') {
      s = { ...common, kind: 'receiver', totalCost: check.cost } satisfies ReceiverStructure;
    } else if (kind === 'miner') {
      s = {
        ...common,
        kind: 'miner',
        totalCost: check.cost,
        level: 0,
        prestige: 0,
        depositId: this.world.depositAt(fp.x, fp.y)?.id ?? '',
        buffer: 0,
        extracted: 0,
      } satisfies MinerStructure;
    } else if (isTrap) {
      const chosen: TrapKind = kind === 'roadway' ? 'roadway' : (trapType ?? 'roadway');
      const sides = chosen === 'spring_trap' ? ((springSides ?? 15) & 15) || 15 : undefined;
      s = {
        ...common,
        kind: 'roadway',
        trapType: chosen,
        ...(sides !== undefined ? { springSides: sides, springSinceLast: 0 } : {}),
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
    if (s.kind === 'runway') this.launchRunwayJets(s);
    if (s.kind === 'receiver') {
      // Auto-link any unlinked gates to the first available receiver.
      for (const t of this.structures.values()) {
        if (t.kind === 'teleporter' && (t.receiverId === null || t.receiverId === undefined)) t.receiverId = s.id;
      }
    }
    if (kind === 'wall') this.stats.wallsBuilt++;
    if (s.kind === 'turret') {
      this.runMetrics.turretsBuilt++;
      this.noteAmmoUsed(s.config.ammoId ?? 'standard');
      this.noteCombatTowersPeak();
    }
    const placedEntity = s.kind === 'turret' ? s.config.weaponId : s.kind === 'roadway' ? s.trapType : undefined;
    this.emit({ type: 'place', kind: s.kind, x: fp.x, y: fp.y, ...(placedEntity !== undefined ? { entityId: placedEntity } : {}) });
    return { ok: true, id, cost: check.cost, x: fp.x, y: fp.y };
  }

  sellValue(s: Structure): number {
    if (s.kind === 'base') return 0;
    if (s.kind === 'wall') return Math.floor(((s.totalCost ?? WALL_COST)) * SELL_REFUND);
    return Math.floor(s.totalCost * SELL_REFUND);
  }

  sellStructure(id: number): { ok: boolean; refund?: number; reason?: string } {
    const s = this.structures.get(id);
    if (!s) return { ok: false, reason: 'Structure not found' };
    if (s.kind === 'base') return { ok: false, reason: 'The base cannot be sold' };
    if (s.kind === 'wall' && s.divider) return { ok: false, reason: 'Mode divider walls are permanent' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only sell structures belonging to you' };
    const refund = this.sellValue(s);
    this.credits += refund;
    this.stats.creditsEarned += refund;
    this.removeStructure(id);
    if (s.kind === 'airbase' || s.kind === 'runway') this.playerAircraft = this.playerAircraft.filter((a) => a.airbaseId !== id);
    this.emit({ type: 'sell', x: s.x, y: s.y });
    return { ok: true, refund };
  }

  /** Locate a turret, including weapons mounted on fortified walls (sharing the wall id). */
  private findTurretById(id: number): TurretStructure | undefined {
    const s = this.structures.get(id);
    if (!s) return undefined;
    if (s.kind === 'turret') return s;
    if (s.kind === 'wall' && s.mount) return s.mount;
    return undefined;
  }

  upgradeTurret(id: number, stat: UpgradeStat): { ok: boolean; reason?: string; cost?: number } {
    const s = this.findTurretById(id);
    if (!s) return { ok: false, reason: 'Not a turret' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only upgrade your own defences' };
    const def = UPGRADE_DEFS[stat];
    if (!def) return { ok: false, reason: 'Unknown upgrade' };
    if (!def.applies(s.config.weaponId)) return { ok: false, reason: `${def.name} does not apply to this weapon` };
    const level = safeUpgradeLevel((s.upgrades as unknown as Record<string, number | undefined>)[stat] ?? 0);
    const cost = turretUpgradeCost(s.config, stat, level);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${cost}` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    (s.upgrades as unknown as Record<string, number>)[stat] = level + 1;
    s.totalCost += cost;
    const host = this.structures.get(id);
    if (host && host.kind === 'wall') {
      // Upgrading a wall-mounted weapon also reinforces the host wall slightly.
      host.totalCost = (host.totalCost ?? WALL_COST) + cost;
      const gain = Math.round(FRAMES[s.config.frameId].hp * 0.06);
      host.maxHp += gain;
      host.hp = Math.min(host.maxHp, host.hp + gain);
    } else if (host && host.kind === 'turret') {
      const hpGain = Math.round(FRAMES[s.config.frameId].hp * 0.12);
      s.maxHp += hpGain;
      s.hp = Math.min(s.maxHp, s.hp + hpGain);
    }
    // Let the player see fresh performance data after investing.
    s.lastMetrics = emptyMetrics();
    s.metrics = emptyMetrics();
    this.emit({ type: 'upgrade', x: s.x, y: s.y, entityId: s.config.weaponId, structureKind: host?.kind === 'wall' ? 'wall' : 'turret' });
    return { ok: true, cost };
  }

  /** Returns this weapon's compatible ammunition ids and which are already unlocked. */
  getTurretAmmoInfo(id: number): { compatible: string[]; unlocked: string[]; equipped: string; weaponId: string; prerequisites: Record<string, string | null> } | null {
    const s = this.findTurretById(id);
    if (!s) return null;
    const weapon = WEAPONS[s.config.weaponId];
    if (!weapon) return null;
    // Display / unlock order is the sequential chain (cheapest tier first, no wave gating).
    const compatible = ammoUnlockChain(s.config.weaponId, weapon.family);
    // Ammunition availability comes from permanent research or a per-game credit trial.
    const unlocked = compatible.filter((id) => this.isAmmoAvailable(id));
    if (!unlocked.includes('standard')) unlocked.unshift('standard');
    const equipped = unlocked.includes(s.config.ammoId ?? 'standard') ? (s.config.ammoId ?? 'standard') : 'standard';
    return {
      compatible,
      unlocked,
      equipped,
      weaponId: s.config.weaponId,
      prerequisites: ammoPrerequisites(s.config.weaponId, weapon.family),
    };
  }

  /** Equips researched ammunition. Ammunition types unlock via research, never per-turret credit fees. */
  setTurretAmmo(id: number, ammoId: string): { ok: boolean; reason?: string; cost?: number; unlockedNow?: boolean } {
    const s = this.findTurretById(id);
    if (!s) return { ok: false, reason: 'Not a turret' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only modify your own turrets' };
    const weapon = WEAPONS[s.config.weaponId];
    const ammo = AMMUNITION[ammoId];
    if (!ammo || !weapon) return { ok: false, reason: 'Unknown ammunition' };
    const compatible = compatibleAmmoFor(s.config.weaponId, weapon.family);
    if (!compatible.includes(ammoId)) return { ok: false, reason: `${ammo.name} is not compatible with ${weapon.name}` };
    if (!this.isAmmoAvailable(ammoId)) {
      const stage = getFeatureStage(ammoFeature(ammoId));
      return { ok: false, reason: `Locked — research ${stage?.name ?? `${ammo.name} ammo`} or trial it for this game` };
    }
    // Keep the legacy per-turret list in sync with researched ammunition for old saves/UI.
    const unlocked = s.ammoUnlocked && s.ammoUnlocked.length > 0 ? s.ammoUnlocked : ['standard'];
    s.ammoUnlocked = unlocked;
    if (!unlocked.includes(ammoId)) unlocked.push(ammoId);
    s.config.ammoId = ammoId;
    this.noteAmmoUsed(ammoId);
    // Fresh magazine when switching ammunition type.
    s.magazineLeft = undefined;
    s.reloadTimer = 0;
    this.emit({ type: 'upgrade', x: s.x, y: s.y, entityId: s.config.weaponId, structureKind: this.structures.get(id)?.kind === 'wall' ? 'wall' : 'turret' });
    return { ok: true, cost: 0, unlockedNow: false };
  }

  /** Progressive fortification upgrade for a wall (unlimited levels; cost grows exponentially). */
  upgradeWall(id: number): { ok: boolean; reason?: string; cost?: number } {
    const wall = this.structures.get(id);
    if (!wall || wall.kind !== 'wall') return { ok: false, reason: 'Not a wall' };
    if (wall.divider) return { ok: false, reason: 'Mode divider walls are permanent' };
    if (!this.canControlStructure(wall)) return { ok: false, reason: 'You can only upgrade your own walls' };
    const level = safeUpgradeLevel(wall.level ?? 0);
    const quote = wallUpgradeQuote(level, this.hpFor('wall') || WALL_HP);
    if (this.credits < quote.cost) return { ok: false, reason: `Insufficient credits — need £${quote.cost}` };
    this.credits -= quote.cost;
    this.stats.creditsSpent += quote.cost;
    const baseMax = this.hpFor('wall') || WALL_HP;
    const newMax = Math.max(1, Math.min(1_000_000_000, Math.round(baseMax * quote.nextHpMult)));
    const gain = newMax - wall.maxHp;
    wall.level = level + 1;
    wall.maxHp = newMax;
    wall.hp = Math.min(newMax, Math.max(wall.hp + Math.max(0, gain), wall.hp));
    wall.armor = quote.nextArmor;
    wall.totalCost = (wall.totalCost ?? WALL_COST) + quote.cost;
    this.emit({ type: 'upgrade', x: wall.x, y: wall.y, entityId: 'wall', structureKind: 'wall' });
    return { ok: true, cost: quote.cost };
  }

  /** Installs a compatible weapon on a fortified wall. Requires wall level >= 1. */
  mountWallWeapon(wallId: number, config: TurretConfig): { ok: boolean; reason?: string; cost?: number } {
    const wall = this.structures.get(wallId);
    if (!wall || wall.kind !== 'wall') return { ok: false, reason: 'Select a wall first' };
    if (wall.divider) return { ok: false, reason: 'Mode divider walls cannot mount weapons' };
    if (!this.canControlStructure(wall)) return { ok: false, reason: 'You can only mount weapons on your own walls' };
    if (wall.mount) return { ok: false, reason: 'This wall already has a mounted weapon' };
    if (safeUpgradeLevel(wall.level ?? 0) < WALL_MOUNT_MIN_LEVEL) return { ok: false, reason: 'Fortify the wall once before mounting a weapon' };
    if (!canMountWeaponOnWall(config.weaponId) || !WEAPONS[config.weaponId]) return { ok: false, reason: 'This weapon cannot be mounted on a wall' };
    const mountLock = this.featureLockedReason(weaponFeature(config.weaponId));
    if (mountLock) return { ok: false, reason: mountLock };
    if (config.ammoId && !this.isAmmoAvailable(config.ammoId)) {
      const stage = getFeatureStage(ammoFeature(config.ammoId));
      return { ok: false, reason: `Locked — research ${stage?.name ?? `${AMMUNITION[config.ammoId]?.name ?? config.ammoId} ammo`} or trial it for this game` };
    }
    const cost = this.wallMountCost(config);
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${cost}` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    const mount: TurretStructure = {
      id: wall.id,
      kind: 'turret',
      x: wall.x,
      y: wall.y,
      w: 1,
      h: 1,
      hp: wall.hp,
      maxHp: wall.maxHp,
      config: { ...config, ammoId: config.ammoId ?? 'standard', policy: config.policy ?? 'closest' },
      upgrades: emptyUpgrades(),
      totalCost: cost,
      ammoUnlocked: ['standard'],
      ...this.placementOwnership(),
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
    };
    wall.mount = mount;
    wall.totalCost = (wall.totalCost ?? WALL_COST) + cost;
    this.runMetrics.wallMountsBuilt++;
    this.noteAmmoUsed(mount.config.ammoId ?? 'standard');
    this.noteCombatTowersPeak();
    this.emit({ type: 'upgrade', x: wall.x, y: wall.y, entityId: mount.config.weaponId, structureKind: 'wall' });
    return { ok: true, cost };
  }

  unmountWallWeapon(wallId: number): { ok: boolean; reason?: string; refund?: number } {
    const wall = this.structures.get(wallId);
    if (!wall || wall.kind !== 'wall' || !wall.mount) return { ok: false, reason: 'No mounted weapon on this wall' };
    if (!this.canControlStructure(wall)) return { ok: false, reason: 'You can only modify your own walls' };
    const refund = Math.floor(wall.mount.totalCost * SELL_REFUND);
    wall.mount = undefined;
    wall.totalCost = Math.max(WALL_COST, (wall.totalCost ?? WALL_COST) - (wall.totalCost ?? 0) * 0);
    this.credits += refund;
    this.stats.creditsEarned += refund;
    this.emit({ type: 'toast', text: 'Wall weapon removed', tone: 'info' });
    return { ok: true, refund };
  }

  /** Cost quote for the next wall or defense upgrade (used by UI). */
  wallUpgradeQuote(wallId: number): { cost: number; hpMult: number; armor: number; nextHpMult: number; nextArmor: number } | null {
    const wall = this.structures.get(wallId);
    if (!wall || wall.kind !== 'wall') return null;
    return wallUpgradeQuote(safeUpgradeLevel(wall.level ?? 0), this.hpFor('wall') || WALL_HP);
  }

  /** Upgrades a Vanishing Roadway to offset the late-wave slowdown (max level 3). */
  upgradeRoadway(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'roadway') return { ok: false, reason: 'Not a vanishing roadway' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only upgrade your own traps' };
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

  // -------------------------------------------------------------------------
  // Teleporter network: linking + expensive per-vehicle smart routing
  // -------------------------------------------------------------------------

  /** Buys the expensive one-time Smart Routing upgrade for one teleporter gate. */
  upgradeTeleporter(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'teleporter') return { ok: false, reason: 'Not a teleporter' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only upgrade your own teleporters' };
    if (s.smartRouting) return { ok: false, reason: 'Smart Routing is already installed on this gate' };
    const cost = TELEPORT_SMART_COST;
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.smartRouting = true;
    s.rules = s.rules ?? {};
    s.totalCost += cost;
    this.emit({ type: 'upgrade', x: s.x, y: s.y, structureKind: 'teleporter' });
    return { ok: true, cost };
  }

  /** Sets (or clears) a gate's default receiver. */
  setTeleportReceiver(id: number, receiverId: number | null): { ok: boolean; reason?: string } {
    const t = this.structures.get(id);
    if (!t || t.kind !== 'teleporter') return { ok: false, reason: 'Not a teleporter' };
    if (!this.canControlStructure(t)) return { ok: false, reason: 'You can only modify your own teleporters' };
    if (receiverId !== null) {
      const r = this.structures.get(receiverId);
      if (!r || r.kind !== 'receiver') return { ok: false, reason: 'Receiver not found' };
    }
    t.receiverId = receiverId;
    return { ok: true };
  }

  /**
   * Sets one vehicle-type rule for a Smart Routing gate. `receiverId === null` clears the rule so
   * that vehicle type falls back to the gate's default receiver.
   */
  setTeleportRule(id: number, enemyType: EnemyType, receiverId: number | null): { ok: boolean; reason?: string } {
    const t = this.structures.get(id);
    if (!t || t.kind !== 'teleporter') return { ok: false, reason: 'Not a teleporter' };
    if (!this.canControlStructure(t)) return { ok: false, reason: 'You can only modify your own teleporters' };
    if (!t.smartRouting) return { ok: false, reason: 'Purchase Smart Routing on this gate first' };
    if (!ENEMIES[enemyType]) return { ok: false, reason: 'Unknown vehicle type' };
    if (receiverId !== null) {
      const r = this.structures.get(receiverId);
      if (!r || r.kind !== 'receiver') return { ok: false, reason: 'Receiver not found' };
    }
    t.rules = t.rules ?? {};
    if (receiverId === null) delete t.rules[enemyType];
    else t.rules[enemyType] = receiverId;
    return { ok: true };
  }

  /** Resolves which receiver a given vehicle should arrive at for this gate (rule override, else default). */
  private teleportDestination(e: Enemy, t: TeleporterStructure): ReceiverStructure | null {
    let rid: number | null = t.receiverId ?? null;
    if (t.smartRouting && t.rules) {
      const override = t.rules[e.type];
      if (typeof override === 'number') rid = override;
    }
    let r = rid !== null ? this.structures.get(rid) : undefined;
    if ((!r || r.kind !== 'receiver') && rid !== t.receiverId) {
      r = t.receiverId !== null ? this.structures.get(t.receiverId) : undefined;
    }
    return r && r.kind === 'receiver' ? r : null;
  }

  private teleportUnitsAt(t: TeleporterStructure, arrivals: Enemy[], dt: number): void {
    void dt;
    for (const e of this.enemies.values()) {
      if (!e.alive || e.air) continue;
      if (Math.floor(e.x) !== t.x || Math.floor(e.y) !== t.y) continue;
      if (this.time < (e.teleportReadyAt ?? 0)) continue;
      const r = this.teleportDestination(e, t);
      if (!r) continue;
      const fromX = e.x;
      const fromY = e.y;
      e.x = r.x + 0.5;
      e.y = r.y + 0.5;
      e.teleportReadyAt = this.time + TELEPORT_COOLDOWN;
      e.path = null;
      e.pathIndex = 0;
      e.pathVersion = -1;
      e.pathCost = 0;
      e.thinkTimer = 0;
      e.blockedTime = 0;
      this.stuckWatch.delete(e.id);
      t.teleports = (t.teleports ?? 0) + 1;
      arrivals.push(e);
      this.emit({
        type: 'teleport',
        enemyId: e.id,
        enemyType: e.type,
        teleporterId: t.id,
        receiverId: r.id,
        fromX,
        fromY,
        toX: e.x,
        toY: e.y,
      });
    }
  }

  /** Teleports any ground vehicle standing on a warp gate to its resolved receiver. */
  private updateTeleporters(dt: number): void {
    let hasGate = false;
    for (const s of this.structures.values()) if (s.kind === 'teleporter') { hasGate = true; break; }
    if (!hasGate) return;
    const arrivals: Enemy[] = [];
    for (const t of [...this.structures.values()]) {
      if (t.kind !== 'teleporter' || !this.structures.has(t.id)) continue;
      this.teleportUnitsAt(t, arrivals, dt);
    }
  }

  // -------------------------------------------------------------------------
  // Resource miners: passive income + enemy targeting
  // -------------------------------------------------------------------------

  private updateMiners(dt: number): void {
    for (const s of this.structures.values()) {
      if (s.kind !== 'miner' || s.hp <= 0) continue;
      // Yield scales with the current wave (capped), prestige tier and Field Research mining bonuses.
      const ownerKey = this.fieldOwnerKey(s);
      const fx = this.fieldEffectsForKey(ownerKey);
      const total = (s.buffer ?? 0) + minerYieldPerSec(s.level ?? 0, s.prestige ?? 0, this.wave) * (1 + fx.minerYieldPct) * dt;
      const whole = Math.floor(total);
      if (whole > 0) {
        s.buffer = total - whole;
        s.extracted = (s.extracted ?? 0) + whole;
        this.creditWallet(s.ownerId, whole);
        this.stats.creditsEarned += whole;
      } else {
        s.buffer = total;
      }
    }
  }

  /** Upgrades a miner one level to extract more credits per second. */
  upgradeMiner(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'miner') return { ok: false, reason: 'Not a resource miner' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only upgrade your own miner' };
    const level = Math.max(0, Math.floor(s.level ?? 0));
    const prestige = Math.max(0, Math.floor(s.prestige ?? 0));
    const cost = minerUpgradeCost(level, prestige);
    if (cost === null) {
      return {
        ok: false,
        reason: prestige < MINER_MAX_PRESTIGE
          ? 'Miner is at maximum level — prestige it to raise the upgrade cap'
          : 'Miner is already at maximum level and prestige',
      };
    }
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.level = level + 1;
    s.totalCost += cost;
    const gain = Math.round(MINER_HP * 0.1 + prestige * 12);
    s.maxHp += gain;
    s.hp = Math.min(s.maxHp, s.hp + gain);
    this.emit({ type: 'upgrade', x: s.x, y: s.y, structureKind: 'miner' });
    return { ok: true, cost };
  }

  /**
   * Promotes a max-level miner to the next prestige tier. Level resets to 0,
   * the base extraction curve is multiplied (×1.6 at tier 1 … ×4.0 at tier 5)
   * and upgrades can be bought again at the new tier's prices.
   */
  prestigeMiner(id: number): { ok: boolean; reason?: string; cost?: number; prestige?: number } {
    const s = this.structures.get(id);
    if (!s || s.kind !== 'miner') return { ok: false, reason: 'Not a resource miner' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only promote your own miner' };
    const level = Math.max(0, Math.floor(s.level ?? 0));
    const prestige = Math.max(0, Math.floor(s.prestige ?? 0));
    if (prestige >= MINER_MAX_PRESTIGE) return { ok: false, reason: 'Miner is already at maximum prestige' };
    if (level < MINER_MAX_LEVEL) return { ok: false, reason: `Reach level ${MINER_MAX_LEVEL} before promoting to prestige tier ${prestige + 1}` };
    const cost = minerPrestigeCost(level, prestige);
    if (cost === null) return { ok: false, reason: 'Miner cannot be promoted further' };
    if (this.credits < cost) return { ok: false, reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more` };
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    s.prestige = prestige + 1;
    s.level = 0;
    s.totalCost += cost;
    const gain = Math.round(MINER_HP * 0.15);
    s.maxHp += gain;
    s.hp = Math.min(s.maxHp, s.hp + gain);
    this.emit({ type: 'upgrade', x: s.x, y: s.y, structureKind: 'miner' });
    return { ok: true, cost, prestige: s.prestige };
  }

  /** Current credits per second for a miner at the current wave (for UI/snapshots). */
  minerDisplayYield(level: number, prestige: number, wave = this.wave): number {
    return minerYieldPerSec(level, prestige, wave);
  }

  minerPrestigeMultiplierFor(prestige: number): number {
    return minerPrestigeMultiplier(prestige);
  }

  minerWaveMultiplierFor(wave = this.wave): number {
    return minerWaveMultiplier(wave);
  }

  /** Nearest living miner within 5 grid squares (Chebyshev) of an enemy, or null. */
  private targetMinerFor(e: Enemy): MinerStructure | null {
    const ex = Math.floor(e.x);
    const ey = Math.floor(e.y);
    let best: MinerStructure | null = null;
    let bestDist = Infinity;
    for (const s of this.structures.values()) {
      if (s.kind !== 'miner' || s.hp <= 0) continue;
      if (Math.max(Math.abs(ex - s.x), Math.abs(ey - s.y)) > MINER_AGGRO_RANGE) continue;
      const d = Math.hypot(e.x - (s.x + 0.5), e.y - (s.y + 0.5));
      if (d < bestDist || (d === bestDist && best && s.id < best.id)) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  /** Short A* to a cell orthogonally adjacent to a miner (the deposit cell itself is impassable). */
  private computeApproachRoute(
    type: EnemyType,
    start: Cell,
    tx: number,
    ty: number,
    enemyId: number,
    congestion: Map<string, number> | null,
  ): AStarResult | null {
    const def = ENEMIES[type];
    const profile = ENEMY_MOVEMENT[type];
    const allowWalls = def.saboteur;
    const allowObstacles = profile.obstacleBreaker;
    const jitter = profile.jitter;
    const jitterSeed = enemyId * 2654435761;
    const isGoal = (x: number, y: number): boolean => Math.abs(x - tx) + Math.abs(y - ty) === 1;
    const heuristic = (x: number, y: number): number => Math.max(0, Math.abs(x - tx) + Math.abs(y - ty) - 1);
    for (const margin of [8, 16, 28]) {
      const res = findPath({
        start,
        isGoal,
        heuristic,
        cost: (x, y) => this.cellRouteCost(type, x, y, allowWalls, allowObstacles, congestion, jitter, jitterSeed),
        bounds: {
          minX: Math.min(start.x, tx) - margin,
          maxX: Math.max(start.x, tx) + margin,
          minY: Math.min(start.y, ty) - margin,
          maxY: Math.max(start.y, ty) + margin,
        },
        maxExpansions: 3500,
      });
      if (res) return res;
    }
    return null;
  }

  /**
   * Enemies within MINER_AGGRO_RANGE grid squares divert to attack a miner. Returns true when
   * this tick was spent moving toward / striking a miner (so the base route logic is skipped).
   */
  private updateMinerAggro(e: Enemy, dt: number, buckets: Map<string, Enemy[]>, congestion: Map<string, number>): boolean {
    const target = this.targetMinerFor(e);
    let rec = this.minerRoutes.get(e.id);
    if (!target) {
      if (rec) {
        this.minerRoutes.delete(e.id);
        e.path = null;
        e.pathIndex = 0;
        e.pathVersion = -1;
        e.thinkTimer = 0;
      }
      return false;
    }
    if (rec && rec.minerId !== target.id) {
      rec = undefined;
      this.minerRoutes.delete(e.id);
    }
    const needsRoute = !rec || rec.version !== this.gridVersion || (rec.path === null && this.time >= rec.retryAt);
    if (needsRoute) {
      if (this.routeBudget <= 0) {
        // No search budget this tick: keep following a still-valid cached route, or let the base AI run.
        if (!rec || rec.path === null) return false;
        if (rec.index < rec.path.length && this.isCellHardBlockedFor(e, rec.path[rec.index])) return false;
      } else {
        this.routeBudget--;
        const res = this.computeApproachRoute(e.type, { x: Math.floor(e.x), y: Math.floor(e.y) }, target.x, target.y, e.id, congestion);
        rec = { minerId: target.id, path: res ? res.path : null, index: 0, version: this.gridVersion, retryAt: res ? 0 : this.time + 0.6 };
        this.minerRoutes.set(e.id, rec);
        if (!rec.path) return false;
      }
    }
    if (!rec || !rec.path) return false;

    if (rec.index < rec.path.length) {
      const next = rec.path[rec.index];
      const tx = next.x + 0.5;
      const ty = next.y + 0.5;
      const dx = tx - e.x;
      const dy = ty - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.04) {
        e.x = tx;
        e.y = ty;
        rec.index++;
      } else {
        const hx = dx / dist;
        const hy = dy / dist;
        e.angle = Math.atan2(hy, hx);
        const nb = this.world.biomeAt(next.x, next.y);
        const nt = this.world.terrainAt(next.x, next.y);
        const terrainSlow = terrainSpeedFactor(e.type, nb, nt) || 1;
        const tf = this.trafficFactor(e, hx, hy, buckets);
        if (tf < 0.24) {
          e.blockedTime += dt;
          if (e.blockedTime > 0.7) {
            e.blockedTime = 0;
            rec.version = -1;
          }
        } else {
          e.blockedTime = Math.max(0, e.blockedTime - dt * 0.6);
        }
        const step = Math.min(dist, e.speed * this.speedFactor(e) * terrainSlow * tf * dt);
        if (step >= dist) {
          e.x = tx;
          e.y = ty;
          rec.index++;
        } else {
          e.x += hx * step;
          e.y += hy * step;
        }
        return true;
      }
    }

    const cxm = target.x + 0.5;
    const cym = target.y + 0.5;
    const mdx = cxm - e.x;
    const mdy = cym - e.y;
    const mdist = Math.hypot(mdx, mdy);
    if (mdist > MINER_ATTACK_RANGE + 0.75) {
      // Drifted away from the route end — rebuild the approach next tick.
      rec.path = null;
      rec.version = -1;
      rec.index = 0;
      rec.retryAt = 0;
      return true;
    }
    e.angle = Math.atan2(mdy, mdx);
    if (mdist > MINER_ATTACK_RANGE) {
      const hx = mdx / (mdist || 1);
      const hy = mdy / (mdist || 1);
      const step = Math.min(mdist - MINER_ATTACK_RANGE + 0.05, e.speed * this.speedFactor(e) * dt);
      e.x += hx * step;
      e.y += hy * step;
      return true;
    }
    if (this.time < (e.empUntil ?? 0)) return true;
    e.attackTimer -= dt;
    if (e.attackTimer <= 0) {
      e.attackTimer = Math.max(0.35, e.attackInterval);
      this.damageStructure(target, e.baseDamage * this.enemyOutgoingFactor(e));
      if (!this.structures.has(target.id)) {
        this.minerRoutes.delete(e.id);
        e.path = null;
        e.pathIndex = 0;
        e.pathVersion = -1;
        e.thinkTimer = 0;
      }
    }
    return true;
  }

  repairCostFor(s: Structure): number {
    const missing = Math.max(0, s.maxHp - s.hp);
    if (missing <= 0) return 0;
    const fx = this.fieldEffectsForKey(this.fieldOwnerKey(s));
    const multiplier = Math.max(0.3, 1 + fx.repairCostPct);
    return Math.max(1, Math.round(Math.ceil(missing * 0.5) * multiplier));
  }

  repairStructure(id: number): { ok: boolean; reason?: string; cost?: number } {
    const s = this.structures.get(id);
    if (!s) return { ok: false, reason: 'Structure not found' };
    if (!this.canControlStructure(s)) return { ok: false, reason: 'You can only repair your own structures' };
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
    const base = this.localBase();
    return base ? this.repairCostFor(base) : 0;
  }

  repairBase(): { ok: boolean; reason?: string; cost?: number } {
    const base = this.localBase();
    if (!base || base.hp <= 0) return { ok: false, reason: 'No base yet' };
    return this.repairStructure(base.id);
  }

  setTurretPolicy(id: number, policy: TurretConfig['policy']): boolean {
    const s = this.findTurretById(id);
    if (!s || !this.canControlStructure(s)) return false;
    s.config.policy = policy;
    s.thinkTimer = 0;
    return true;
  }

  // -------------------------------------------------------------------------
  // Exploration (purchased survey rings) and aircraft
  // -------------------------------------------------------------------------

  /** Credits required for the next survey ring; price grows with every ring already purchased. */
  exploreCost(): number {
    return exploreCostForTier(this.world.exploreTier);
  }

  /**
   * Purchases another ring of territory around the base. Exploration is never automatic:
   * each ring has an escalating credit cost and must be bought by the player.
   */
  exploreFurther(): { ok: boolean; reason?: string; cost?: number; radius?: number } {
    if (this.deploying) return { ok: false, reason: 'Deploy the base first' };
    if (this.status !== 'playing') return { ok: false, reason: 'Mission ended' };
    const cost = this.exploreCost();
    if (this.credits < cost) {
      return {
        ok: false,
        reason: `Insufficient credits — need £${Math.ceil(cost - this.credits)} more to survey the next ring (£${cost})`,
        cost,
      };
    }
    this.credits -= cost;
    this.stats.creditsSpent += cost;
    this.world.exploreOnce();
    this.gridVersion++;
    this.emit({ type: 'explore', radius: this.world.exploreRadius, cost });
    return { ok: true, cost, radius: this.world.exploreRadius };
  }

  exploredSpan(): number {
    return this.world.exploreSpan();
  }

  /** Number of Airbase interceptors (runway jets are counted separately per runway). */
  aircraftCount(): number {
    let n = 0;
    for (const a of this.playerAircraft) if (a.kind !== 'jet') n++;
    return n;
  }

  /** Jets currently airborne from a specific runway. */
  jetsFor(runwayId: number): number {
    let n = 0;
    for (const a of this.playerAircraft) if (a.kind === 'jet' && a.airbaseId === runwayId) n++;
    return n;
  }

  /** Launches the two autonomous jets that belong to a newly built runway. */
  private launchRunwayJets(runway: RunwayStructure): void {
    for (let i = 0; i < RUNWAY_JETS; i++) {
      this.playerAircraft.push({
        id: this.allocId(),
        x: runway.x + runway.w / 2 + (i - (RUNWAY_JETS - 1) / 2) * 1.2,
        y: runway.y + runway.h / 2,
        angle: 0,
        cooldown: i * 0.1,
        targetId: null,
        orbitAngle: (i / RUNWAY_JETS) * Math.PI * 2,
        airbaseId: runway.id,
        kind: 'jet',
      });
    }
    this.emit({ type: 'toast', text: 'Runway online — jets airborne', tone: 'good' });
  }

  buildAircraft(): { ok: boolean; reason?: string; cost?: number } {
    if (!this.rules.aircraftEnabled) return { ok: false, reason: 'Aircraft system is disabled in these rules' };
    const airbase = this.firstAirbase();
    if (!airbase) return { ok: false, reason: 'Construct an Airbase first' };
    if (this.aircraftCount() >= AIRCRAFT_CAPACITY) return { ok: false, reason: `Airbase wing is full (${AIRCRAFT_CAPACITY})` };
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
      orbitAngle: this.aircraftCount() * 2.1,
      airbaseId: airbase.id,
      kind: 'interceptor',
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
    const roster = buildSpawnQueue(this.wave, this.rules);
    const bases = this.aliveBases();
    const targets = bases.length > 0 ? bases : [];
    if (this.modeState && targets.length > 1) {
      // Same enemy wave composition sent to every living base (one copy per base).
      const expanded: SpawnEntry[] = [];
      for (const base of targets) {
        for (const entry of roster) expanded.push({ ...entry, targetBaseId: base.id });
      }
      expanded.sort((a, b) => a.time - b.time);
      this.spawnQueue = expanded;
    } else {
      const targetId = targets[0]?.id;
      this.spawnQueue = roster.map((entry) => ({
        ...entry,
        ...(this.modeState && targetId !== undefined ? { targetBaseId: targetId } : {}),
      }));
    }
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
      const turret = s.kind === 'turret' ? s : s.kind === 'wall' ? s.mount : undefined;
      if (turret) {
        turret.waveDamage = 0;
        turret.metrics = emptyMetrics();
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
    const recipients = this.modeState
      ? this.modeState.participants.filter((p) => p.alive).map((p) => p.id)
      : [];
    if (recipients.length > 0) {
      // Co-op / divided modes: each surviving commander earns their own wave income (with their Field Research bonus).
      for (const id of recipients) {
        const scaled = Math.round(bonus * (1 + this.fieldEffectsForKey(id).waveBonusPct));
        this.creditWallet(id, scaled);
        this.stats.creditsEarned += scaled;
      }
    } else {
      const scaled = Math.round(bonus * (1 + this.fieldEffectsForKey(SOLO_WALLET).waveBonusPct));
      this.credits += scaled;
      this.stats.creditsEarned += scaled;
    }
    // Boss waves award run-scoped Field Research Points (exactly 1 per boss wave per living player).
    const bossWave = this.spawnQueue.some((entry) => Boolean(ENEMIES[entry.type]?.boss));
    this.stats.wavesCleared++;
    for (const s of this.structures.values()) {
      const turret = s.kind === 'turret' ? s : s.kind === 'wall' ? s.mount : undefined;
      if (turret) {
        turret.lastWaveDamage = turret.waveDamage;
        turret.lastMetrics = { ...turret.metrics };
      }
    }
    this.lastWaveCombat = cloneCombat(this.waveCombat);
    this.waveHistory.push({
      wave,
      duration: Math.round((this.time - this.waveStartTime) * 10) / 10,
      kills: this.waveKilled,
      baseDamage: Math.round((this.stats.baseDamageTaken - this.waveStartBaseDamage) * 10) / 10,
      creditsEarned: this.waveRewardCredits + bonus,
      bonus,
    });
    this.emit({ type: 'waveClear', wave, bonus });
    if (bossWave) this.awardBossWaveFieldPoints(wave);
    if (this.rules.totalWaves > 0 && wave >= this.rules.totalWaves) {
      this.resolveFinalWaveVictory();
    } else {
      this.wave++;
    }
  }

  /** Decides the match winner when the final scheduled wave is cleared. */
  private resolveFinalWaveVictory(): void {
    const state = this.modeState;
    if (!state) {
      this.status = 'victory';
      this.emit({ type: 'gameOver', victory: true });
      return;
    }
    if (!modeUsesTerritories(state.mode)) {
      state.resolved = true;
      state.winnerIds = state.participants.filter((p) => p.alive).map((p) => p.id);
      state.winnerTeamIds = state.teams.map((t) => t.id);
      this.status = 'victory';
      this.emit({ type: 'gameOver', victory: true });
      return;
    }
    const baseRatio = (baseId: number | null): number => {
      if (baseId === null) return -1;
      const b = this.structures.get(baseId);
      if (!b || b.kind !== 'base' || b.hp <= 0) return -1;
      return b.hp / Math.max(1, b.maxHp);
    };
    state.resolved = true;
    if (state.mode === 'pvp') {
      const alive = state.participants.filter((p) => p.alive);
      if (alive.length === 0) {
        this.status = 'defeat';
        this.emit({ type: 'gameOver', victory: false });
        return;
      }
      const best = Math.max(...alive.map((p) => baseRatio(p.baseId)));
      state.winnerIds = alive.filter((p) => baseRatio(p.baseId) === best).map((p) => p.id);
      this.status = 'victory';
      this.emit({ type: 'gameOver', victory: true });
      return;
    }
    const teamScores = state.teams
      .filter((team) => team.playerIds.length > 0)
      .map((team) => {
        const territory = state.territories.find((t) => t.teamId === team.id);
        return { team, ratio: baseRatio(territory?.baseId ?? null) };
      })
      .filter((entry) => entry.ratio >= 0);
    if (teamScores.length === 0) {
      this.status = 'defeat';
      this.emit({ type: 'gameOver', victory: false });
      return;
    }
    const best = Math.max(...teamScores.map((e) => e.ratio));
    const winners = teamScores.filter((entry) => entry.ratio === best).map((entry) => entry.team);
    state.winnerTeamIds = winners.map((t) => t.id);
    const winnerSet = new Set(state.winnerTeamIds);
    state.winnerIds = state.participants.filter((p) => p.teamId !== null && winnerSet.has(p.teamId)).map((p) => p.id);
    this.status = 'victory';
    this.emit({ type: 'gameOver', victory: true });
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
    const st = stats ?? this.getTurretStats(t);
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

  /** Black-hole towers interfere with nearby turrets, reducing range and fire rate by 15% per field. */
  private turretInterference(t: TurretStructure): number {
    let factor = 1;
    const tx = t.x + 0.5;
    const ty = t.y + 0.5;
    for (const s of this.structures.values()) {
      if (s.kind !== 'defense' || s.defenseType !== 'blackhole') continue;
      const radius = defenseStats('blackhole', s.upgrades ?? {}).radius;
      if (Math.hypot(s.x + 0.5 - tx, s.y + 0.5 - ty) <= radius) factor *= 0.85;
    }
    return factor;
  }

  /** Effective turret stats including run Field Research bonuses and Black Hole interference. */
  getTurretStats(t: TurretStructure): TurretStats {
    const stats = computeTurretStats(t.config, t.upgrades);
    const fx = this.fieldEffectsForKey(this.fieldOwnerKey(t));
    if (fx.damagePct || fx.fireRatePct || fx.rangePct || fx.armorPenFlat || fx.critChanceFlat) {
      stats.damage *= 1 + fx.damagePct;
      stats.fireRate *= 1 + fx.fireRatePct;
      stats.range *= 1 + fx.rangePct;
      stats.armorPen = Math.min(1, stats.armorPen + fx.armorPenFlat);
      stats.critChance = Math.min(1, stats.critChance + fx.critChanceFlat);
      stats.dps = stats.damage * stats.fireRate;
    }
    const factor = this.turretInterference(t);
    if (factor < 0.999) {
      stats.range *= factor;
      stats.fireRate *= factor;
      stats.dps = stats.damage * stats.fireRate;
    }
    return stats;
  }

  private isMissileTurret(t: TurretStructure): boolean {
    return BARRICADE_MISSILE_WEAPONS.includes(localId(t.config.weaponId));
  }

  private nearestEnemyBarricade(t: TurretStructure, stats: TurretStats): WallStructure | null {
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    let best: WallStructure | null = null;
    let bestDist = stats.range + 0.3;
    for (const s of this.structures.values()) {
      if (s.kind !== 'wall' || !s.enemyBarricade || s.hp <= 0) continue;
      const d = Math.hypot(s.x + 0.5 - cx, s.y + 0.5 - cy);
      if (d <= bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  private fireMissileAtBarricade(t: TurretStructure, wall: WallStructure, stats: TurretStats, dt: number): void {
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    const desired = Math.atan2(wall.y + 0.5 - cy, wall.x + 0.5 - cx);
    const diff = angleDiff(desired, t.angle);
    const rate = stats.turnRate * dt;
    t.angle = Math.abs(diff) <= rate ? desired : normalizeAngle(t.angle + Math.sign(diff) * rate);
    if (t.cooldown > 0) return;
    if (Math.abs(angleDiff(desired, t.angle)) > 0.14) return;
    t.cooldown = 1 / Math.max(0.05, stats.fireRate);
    t.shotsFired++;
    this.stats.shotsFired++;
    const weapon = WEAPONS[t.config.weaponId];
    const mx = cx + Math.cos(t.angle) * 0.42;
    const my = cy + Math.sin(t.angle) * 0.42;
    this.emit({
      type: 'shot',
      family: weapon.family,
      beam: false,
      fromX: mx,
      fromY: my,
      toX: wall.x + 0.5,
      toY: wall.y + 0.5,
      color: weapon.color,
      sourceId: t.id,
    });
    this.emit({ type: 'impact', x: wall.x + 0.5, y: wall.y + 0.5, radius: 0.7, kind: 'explosion' });
    this.damageEnemyBarricade(wall, stats.damage * 1.35, 'missile');
  }

  private updateTurret(t: TurretStructure, dt: number): void {
    const stats = this.getTurretStats(t);
    if (t.reloadTimer && t.reloadTimer > 0) {
      t.reloadTimer -= dt;
      if (t.reloadTimer <= 0) {
        t.reloadTimer = 0;
        t.magazineLeft = stats.magazineSize || undefined;
      }
      return;
    }
    if (stats.magazineSize && t.magazineLeft === undefined) t.magazineLeft = stats.magazineSize;
    t.cooldown = Math.max(0, t.cooldown - dt);
    t.thinkTimer -= dt;
    // Ground-to-ground missile towers (Rocket Battery / Plasma Mortar) can crack enemy cover barricades.
    if (this.isMissileTurret(t) && !this.focus) {
      const wall = this.nearestEnemyBarricade(t, stats);
      if (wall) {
        t.targetId = null;
        this.fireMissileAtBarricade(t, wall, stats, dt);
        return;
      }
    }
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
    if (s && !(s.kind === 'roadway' || (s.kind === 'wall' && s.enemyBarricade) || (s.kind === 'defense' && DEFENSE_DEFS[s.defenseType as DefenseType]?.blocksRouting === false))) return false;
    return this.world.isPassableTerrain(cx, cy) || this.terrainBlocks.has(cellKey(cx, cy));
  }

  /** Knockback resist stacks cap and decay cadence (seconds without a push). */
  private static readonly KNOCKBACK_MAX_RESIST = 6;
  private static readonly KNOCKBACK_RESET_AFTER = 5;
  private static readonly KNOCKBACK_DECAY_STEP = 2;

  /**
   * Carries a ground enemy away from the base along the radial line, stopping at obstacles. Bosses resist.
   * Repeated pushes on the same vehicle suffer diminishing returns (stacking resist that decays again
   * after a few seconds without wind hits), so a wall of tornado towers can delay but never permanently
   * deny access to the base.
   */
  private pushEnemyAway(e: Enemy, distance: number): number {
    if (e.air || e.boss || e.mutations?.includes('wind')) return 0;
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
    // Diminishing returns: each successive push on the same vehicle is weaker, capped at 6 stacks.
    const lastPush = e.knockbackLastAt ?? -1e9;
    const sincePush = this.time - lastPush;
    let resist = e.knockbackResist ?? 0;
    if (sincePush > Simulation.KNOCKBACK_RESET_AFTER) resist = 0;
    else if (sincePush > Simulation.KNOCKBACK_DECAY_STEP) resist = Math.max(0, resist - 1);
    const stacks = Math.min(Simulation.KNOCKBACK_MAX_RESIST, Math.max(0, resist));
    const diminishing = 1 / (1 + stacks * 0.85);
    let remaining = distance * weight * diminishing;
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
      // Build resist only when the push actually moved the vehicle (capped for stability).
      e.knockbackResist = Math.min(Simulation.KNOCKBACK_MAX_RESIST, stacks + 1);
      e.knockbackLastAt = this.time;
      // Force a fresh route from the new position on the next tick.
      e.path = null;
      e.pathIndex = 0;
      e.pathVersion = this.gridVersion;
    }
    return moved;
  }

  // -------------------------------------------------------------------------
  // Ammunition resolution, status effects and gravity helpers
  // -------------------------------------------------------------------------

  private turretAmmo(t: TurretStructure): AmmoDef {
    return AMMUNITION[t.config.ammoId ?? 'standard'] ?? STANDARD_AMMO;
  }

  /** Moves a ground enemy by a displacement vector, stopping at blocking structures/obstacles but allowing hazards. */
  private displaceEnemy(e: Enemy, dx: number, dy: number, distance: number): number {
    return this.displaceEnemyDetailed(e, dx, dy, distance).moved;
  }

  /** Same as displaceEnemy, also reporting what stopped the push (used for rocket-escape crash impacts). */
  private displaceEnemyDetailed(
    e: Enemy,
    dx: number,
    dy: number,
    distance: number,
  ): { moved: number; blockedBy: Structure | null; blockedByBarrier: boolean; hazard: boolean } {
    if (!e.alive || e.air || distance <= 0) return { moved: 0, blockedBy: null, blockedByBarrier: false, hazard: false };
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    let nx = e.x;
    let ny = e.y;
    let remaining = distance;
    let blockedBy: Structure | null = null;
    let blockedByBarrier = false;
    let hazard = false;
    while (remaining > 0.04) {
      const step = Math.min(0.18, remaining);
      const tx = nx + ux * step;
      const ty = ny + uy * step;
      const cx = Math.floor(tx);
      const cy = Math.floor(ty);
      const s = this.structureAtCell(cx, cy);
      const passableStructure = s && (s.kind === 'roadway' || (s.kind === 'defense' && DEFENSE_DEFS[s.defenseType as DefenseType]?.blocksRouting === false));
      if (s && !passableStructure) {
        blockedBy = s;
        break;
      }
      if (this.world.obstacleAt(cx, cy) || this.world.depositAt(cx, cy)) {
        blockedByBarrier = true;
        break;
      }
      if (this.terrainBlocks.has(cellKey(cx, cy))) {
        // Stop inside the hazard cell so the caller can resolve the environmental kill.
        nx = cx + 0.5;
        ny = cy + 0.5;
        hazard = true;
        break;
      }
      nx = tx;
      ny = ty;
      remaining -= step;
    }
    const moved = Math.hypot(nx - e.x, ny - e.y);
    if (moved > 0.02) {
      e.x = nx;
      e.y = ny;
      e.path = null;
      e.pathIndex = 0;
      e.pathVersion = -1;
      e.thinkTimer = Math.min(e.thinkTimer, 0.05);
    }
    return { moved, blockedBy, blockedByBarrier, hazard };
  }

  /** Destroys any ground enemy standing in engineered water/lava (or natural hazard if forced there). */
  private consumeHazard(e: Enemy): boolean {
    if (!e.alive || e.air) return false;
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    const engineered = this.terrainBlocks.get(cellKey(cx, cy));
    if (engineered) {
      e.lastDamageKind = 'hazard';
      e.lastDamageSource = 'Engineered terrain';
      this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.8, kind: engineered === 'lava' ? 'flame' : 'cryo' });
      this.killEnemy(e);
      return true;
    }
    return false;
  }

  /** Pulls enemies inside a radius toward a point; returns number affected. Hazards remain lethal. */
  private pullEnemiesToward(cx: number, cy: number, radius: number, distance: number, excludeId?: number, strengthScale = 1): number {
    let affected = 0;
    for (const e of this.enemies.values()) {
      if (!e.alive || (excludeId !== undefined && e.id === excludeId)) continue;
      if (this.barricadeBlocksLine(cx, cy, e.x, e.y)) continue;
      const dx = cx - e.x;
      const dy = cy - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > radius + e.size * 0.3 || dist < 0.02) continue;
      const mass = enemyDisplacementMass(e.type, e.air, !!e.boss);
      const pull = Math.min(dist - 0.02, (distance * strengthScale) / Math.max(0.6, mass));
      if (pull > 0.01) {
        const moved = this.displaceEnemy(e, dx, dy, pull);
        if (moved > 0.01 && !e.boss && !e.air) {
          affected++;
          this.consumeHazard(e);
        }
      }
    }
    return affected;
  }

  private applyAmmoStatus(e: Enemy, ammo: AmmoDef, potency: number): void {
    if (!e.alive || ammo.effect === 'standard' || ammo.effect === 'tracer') return;
    const p = Math.max(0.25, potency);
    if (ammo.burnDps && ammo.burnDuration && !e.mutations?.includes('flame')) {
      e.burnDps = Math.max(e.burnDps, ammo.burnDps * p);
      e.burnUntil = Math.max(e.burnUntil, this.time + ammo.burnDuration);
      if (e.burnTick <= 0) e.burnTick = BURN_TICK;
    }
    if (ammo.slowFactor !== undefined && ammo.slowDuration && !e.mutations?.includes('cryo')) {
      e.slowFactor = Math.min(e.slowFactor, Math.max(0.15, ammo.slowFactor));
      e.slowUntil = Math.max(e.slowUntil, this.time + ammo.slowDuration * Math.min(2, p));
    }
    if (ammo.freezeChance && !e.mutations?.includes('cryo')) {
      const chance = Math.min(0.9, ammo.freezeChance * (0.8 + 0.2 * p));
      if (this.rng.chance(chance) && !e.boss) {
        if (e.air) {
          e.slowFactor = Math.min(e.slowFactor, 0.35);
          e.slowUntil = Math.max(e.slowUntil, this.time + (ammo.slowDuration ?? 2) * 0.6);
        } else {
          e.frozenUntil = Math.max(e.frozenUntil ?? 0, this.time + (ammo.slowDuration ?? 2) * Math.min(1.8, p));
        }
        this.emit({ type: 'status', x: e.x, y: e.y, status: 'frozen' });
      }
    }
    if (ammo.corrodeDps && ammo.corrodeDuration) {
      const active = (e.corrodeUntil ?? 0) > this.time;
      e.corrodeStacks = Math.min(ammo.corrodeMaxStacks ?? 3, (active ? e.corrodeStacks ?? 0 : 0) + 1);
      e.corrodeDps = ammo.corrodeDps * p;
      e.corrodeUntil = this.time + ammo.corrodeDuration;
      if (e.corrodeTick === undefined || e.corrodeTick <= 0) e.corrodeTick = BURN_TICK;
    }
    if (ammo.empDuration) {
      e.empUntil = Math.max(e.empUntil ?? 0, this.time + ammo.empDuration * Math.min(2, p));
      this.emit({ type: 'status', x: e.x, y: e.y, status: 'emp' });
    }
  }

  private addGravityWell(x: number, y: number, ammo: AmmoDef, potency: number, damage: number, sourceId?: number): void {
    if (ammo.effect !== 'void' && ammo.effect !== 'singularity') return;
    const p = Math.max(0.5, potency);
    const radius = (ammo.pullRadius ?? 2.4) * (1 + 0.04 * (p - 1));
    const duration = (ammo.pullDuration ?? 1.8) * Math.min(1.6, p);
    this.gravityWells.push({
      x,
      y,
      radius,
      pullStrength: (ammo.pullStrength ?? 1) * p,
      remaining: duration,
      captureRadius: ammo.effect === 'singularity' ? (ammo.captureRadius ?? 0.8) * (1 + 0.06 * (p - 1)) : 0,
      executeThreshold: ammo.effect === 'singularity' ? Math.max(0, Math.min(1, ammo.executeThreshold ?? 1)) : 0,
      capturesLeft: ammo.effect === 'singularity' ? Math.max(1, Math.min(8, Math.floor(ammo.captureCount ?? 2))) : 0,
      potency: p,
      sourceId,
      kind: ammo.effect,
      damagePerSecond: ammo.effect === 'singularity' ? damage * 0.25 * Math.min(2, p) : 0,
      tickClock: 0,
    });
    this.emit({ type: 'pulse', x, y, radius, kind: ammo.effect === 'singularity' ? 'singularity' : 'void', color: ammo.trailColor });
    if (this.gravityWells.length > 24) this.gravityWells.splice(0, this.gravityWells.length - 24);
  }

  /** Applies ammunition-specific impact behaviours once per projectile or beam hit. */
  private triggerAmmoImpact(
    target: Enemy | null,
    x: number,
    y: number,
    t: TurretStructure,
    ammo: AmmoDef,
    potency: number,
    rawDamage: number,
    crit: boolean,
    allowSplash: boolean,
  ): void {
    if (this.status !== 'playing') return;
    void crit;
    const p = Math.max(0.5, potency);
    const sourceId = t.id;
    const weapon = WEAPONS[t.config.weaponId];
    switch (ammo.effect) {
      case 'fragmentation': {
        const count = ammo.fragmentCount ?? 4;
        const radius = (ammo.fragmentRadius ?? 2.0) * (1 + 0.04 * (p - 1));
        const victims: Enemy[] = [];
        for (const e of this.enemies.values()) {
          if (!e.alive || (target && e.id === target.id)) continue;
          if (Math.hypot(e.x - x, e.y - y) <= radius + e.size * 0.3) victims.push(e);
        }
        victims.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
        for (const e of victims.slice(0, count)) {
          this.emit({ type: 'shot', family: 'kinetic', beam: false, fromX: x, fromY: y, toX: e.x, toY: e.y, color: ammo.color, sourceId: t.id });
          this.applyDamage(e, rawDamage * (ammo.fragmentDamageMult ?? 0.3) * p, {
            armorPen: 0.15, modifierId: 'none', sourceName: weapon.name, sourceId, kind: 'kinetic', crit: false, ammo: { ...ammo, effect: 'standard', damageMult: 1 },
          });
          if (this.status !== 'playing') return;
        }
        this.emit({ type: 'impact', x, y, radius, kind: 'kinetic' });
        break;
      }
      case 'shock':
      case 'chain_lightning': {
        const maxJumps = ammo.chainCount ?? 3;
        const range = (ammo.chainRange ?? 2.4) * (1 + 0.03 * (p - 1));
        const falloff = ammo.chainFalloff ?? 0.7;
        const struck = new Set<number>();
        if (target) struck.add(target.id);
        let fromX = x;
        let fromY = y;
        let jumpBase = rawDamage;
        let last = target;
        for (let i = 0; i < maxJumps; i++) {
          let best: Enemy | undefined;
          let bestDist = Infinity;
          for (const e of this.enemies.values()) {
            if (!e.alive || struck.has(e.id)) continue;
            const d = Math.hypot(e.x - fromX, e.y - fromY);
            if (d <= range + e.size * 0.3 && d < bestDist) {
              bestDist = d;
              best = e;
            }
          }
          if (!best) break;
          struck.add(best.id);
          jumpBase *= falloff;
          this.emit({ type: 'arc', fromX, fromY, toX: best.x, toY: best.y, color: ammo.color });
          this.emit({ type: 'shot', family: 'laser', beam: false, fromX, fromY, toX: best.x, toY: best.y, color: ammo.color, sourceId: t.id });
          this.applyDamage(best, jumpBase, {
            armorPen: 0.2, modifierId: 'none', sourceName: weapon.name, sourceId, kind: 'shock', crit: false, ammo: { ...ammo, effect: 'standard', damageMult: 1 },
          });
          fromX = best.x;
          fromY = best.y;
          last = best;
          if (this.status !== 'playing') return;
        }
        void last;
        break;
      }
      case 'magnetic': {
        this.emit({ type: 'pulse', x, y, radius: ammo.pullRadius ?? 2.2, kind: 'void', color: ammo.color });
        this.pullEnemiesToward(x, y, (ammo.pullRadius ?? 2.2) * (1 + 0.05 * (p - 1)), (ammo.pullStrength ?? 0.6) * p * 0.9, target?.id);
        break;
      }
      case 'void':
      case 'singularity': {
        this.addGravityWell(x, y, ammo, p, rawDamage, sourceId);
        break;
      }
      case 'frost_nova': {
        const radius = (ammo.pullRadius ?? 2.4) * (1 + 0.04 * (p - 1));
        this.emit({ type: 'pulse', x, y, radius, kind: 'frost', color: ammo.color });
        for (const e of this.enemies.values()) {
          if (!e.alive) continue;
          if (Math.hypot(e.x - x, e.y - y) > radius + e.size * 0.3) continue;
          e.slowFactor = Math.min(e.slowFactor, ammo.slowFactor ?? 0.3);
          e.slowUntil = Math.max(e.slowUntil, this.time + (ammo.slowDuration ?? 3) * Math.min(1.8, p));
          if (ammo.freezeChance && this.rng.chance(Math.min(0.75, ammo.freezeChance * (0.8 + 0.2 * p))) && !e.boss) {
            if (e.air) e.slowFactor = Math.min(e.slowFactor, 0.35);
            else e.frozenUntil = Math.max(e.frozenUntil ?? 0, this.time + (ammo.slowDuration ?? 3));
          }
        }
        break;
      }
      case 'reality_fracture': {
        const radius = (ammo.pullRadius ?? 2.6) * (1 + 0.04 * (p - 1));
        this.emit({ type: 'pulse', x, y, radius, kind: 'fracture', color: ammo.color });
        for (const e of this.enemies.values()) {
          if (!e.alive) continue;
          if (Math.hypot(e.x - x, e.y - y) > radius + e.size * 0.3) continue;
          e.slowFactor = Math.min(e.slowFactor, ammo.slowFactor ?? 0.55);
          e.slowUntil = Math.max(e.slowUntil, this.time + (ammo.slowDuration ?? 2.2) * Math.min(1.8, p));
          e.empUntil = Math.max(e.empUntil ?? 0, this.time + (ammo.empDuration ?? 2.2) * Math.min(1.8, p));
        }
        break;
      }
      case 'annihilation': {
        this.emit({ type: 'pulse', x, y, radius: 1.8, kind: 'annihilation', color: ammo.color });
        break;
      }
      default:
        break;
    }
    // Explosive ammunition adds a blast to direct/beam weapons (projectile splash is handled separately).
    if (allowSplash && (ammo.splashMult > 1 || ammo.splashAdd > 0)) {
      const baseSplash = weapon.splash ?? 0;
      const radius = baseSplash * ammo.splashMult + ammo.splashAdd;
      if (radius > 0.2) {
        this.emit({ type: 'impact', x, y, radius, kind: 'explosion' });
        for (const e of this.enemies.values()) {
          if (!e.alive || (target && e.id === target.id)) continue;
          const d = Math.hypot(e.x - x, e.y - y);
          if (d > radius + e.size * 0.3) continue;
          const falloff = 1 - 0.5 * Math.max(0, Math.min(1, d / radius));
          this.applyDamage(e, rawDamage * falloff * 0.55, {
            armorPen: 0.1, modifierId: 'none', sourceName: weapon.name, sourceId, kind: 'plasma', crit: false, ammo, potency: p,
          });
          if (this.status !== 'playing') return;
        }
      }
    }
  }

  private fireTurret(t: TurretStructure, target: Enemy, stats: TurretStats, componentId: string | null): void {
    t.shotsFired++;
    t.metrics.shots++;
    this.stats.shotsFired++;
    const weapon = WEAPONS[t.config.weaponId];
    const modifierId = weapon.innateModifier ?? t.config.modifierId;
    const hitKind = this.weaponDamageKind(weapon);
    const ammo = this.turretAmmo(t);
    const potency = ammoPotency(safeUpgradeLevel(t.upgrades.ammoPotency ?? 0));
    const cx = t.x + 0.5;
    const cy = t.y + 0.5;
    const mx = cx + Math.cos(t.angle) * 0.42;
    const my = cy + Math.sin(t.angle) * 0.42;
    const crit = this.rng.chance(Math.min(1, stats.critChance + ammo.critChanceBonus));
    const damage = stats.damage * (crit ? stats.critMult : 1);
    const shotColor = ammo.effect === 'standard' ? weapon.color : ammo.altColor ?? ammo.color;
    // Magazine consumption is authoritative at fire time; reloading begins when the magazine empties.
    const magProfile = weaponMagazineProfile(weapon.id);
    if (magProfile) {
      if (t.magazineLeft === undefined) t.magazineLeft = stats.magazineSize || magProfile.magazine;
      t.magazineLeft = Math.max(0, t.magazineLeft - 1);
      if (t.magazineLeft <= 0) t.reloadTimer = stats.reloadTime || magProfile.reload;
    }
    if (localId(weapon.id) === 'tornado_tower') {
      // Whirlwind centred on the target: light damage plus a push away from the base for nearby ground vehicles.
      this.emit({ type: 'shot', family: 'wind', beam: false, fromX: mx, fromY: my, toX: target.x, toY: target.y, color: shotColor, sourceId: t.id });
      const victims: Enemy[] = [];
      for (const e of this.enemies.values()) {
        if (!e.alive || e.air) continue;
        if (Math.hypot(e.x - target.x, e.y - target.y) <= 2.0 + e.size * 0.3) victims.push(e);
      }
      let anyDealt = false;
      let pushed = 0;
      const pushDistance = 2.2 + t.upgrades.damage * 0.3;
      for (const e of victims) {
        const dealt = this.applyDamage(e, damage, {
          armorPen: stats.armorPen,
          modifierId,
          sourceName: weapon.name,
          sourceId: t.id,
          componentId: e.id === target.id ? componentId : null,
          crit,
          kind: hitKind,
          ammo,
          potency,
        });
        if (dealt > 0) anyDealt = true;
        if (e.alive) {
          const moved = this.pushEnemyAway(e, pushDistance * Math.sqrt(potency));
          if (moved > 0.15) {
            pushed++;
            this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.65, kind: 'wind' });
          }
        }
        if (this.status !== 'playing') return;
      }
      if (anyDealt) this.registerTurretHit(t);
      this.triggerAmmoImpact(target, target.x, target.y, t, ammo, potency, damage, crit, false);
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
      this.emit({ type: 'shot', family: 'laser', beam: true, fromX: mx, fromY: my, toX: ex, toY: ey, color: shotColor, sourceId: t.id });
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
          ammo,
          potency,
        });
        if (dealt > 0) {
          anyDealt = true;
          this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.24, kind: 'laser' });
        }
        if (this.status !== 'playing') return;
      }
      if (anyDealt) this.registerTurretHit(t);
      this.triggerAmmoImpact(target, target.x, target.y, t, ammo, potency, damage, crit, false);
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
        this.emit({ type: 'shot', family: 'laser', beam: true, fromX, fromY, toX: cx2, toY: cy2, color: shotColor, sourceId: t.id });
        const dealt = this.applyDamage(current, jumpDamage, {
          armorPen: stats.armorPen,
          modifierId,
          sourceName: weapon.name,
          sourceId: t.id,
          componentId: struck.size === 1 ? componentId : null,
          crit,
          kind: hitKind,
          ammo,
          potency,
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
      this.triggerAmmoImpact(target, target.x, target.y, t, ammo, potency, damage, crit, false);
      return;
    }
    if (weapon.family === 'laser' || weapon.family === 'cryo') {
      const kind: DamageKind = weapon.family === 'cryo' ? 'cryo' : 'laser';
      this.emit({ type: 'shot', family: weapon.family, beam: true, fromX: mx, fromY: my, toX: target.x, toY: target.y, color: shotColor, sourceId: t.id });
      const dealt = this.applyDamage(target, damage, {
        armorPen: stats.armorPen,
        modifierId,
        sourceName: weapon.name,
        sourceId: t.id,
        componentId,
        crit,
        kind: hitKind,
        ammo,
        potency,
      });
      if (dealt > 0) this.registerTurretHit(t);
      this.emit({ type: 'impact', x: target.x, y: target.y, radius: 0.22, kind });
      this.triggerAmmoImpact(target, target.x, target.y, t, ammo, potency, damage, crit, true);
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
      const bladeSpeed = Math.min(1000, stats.projectileSpeed * ammo.projectileSpeedMult);
      const blade: Projectile = {
        id: this.allocId(),
        x: mx,
        y: my,
        tx,
        ty,
        targetId: target.id,
        componentId: null,
        speed: bladeSpeed,
        splash: 0,
        damage,
        armorPen: stats.armorPen,
        modifierId,
        family: weapon.family,
        weaponId: weapon.id,
        homing: false,
        crit,
        sourceId: t.id,
        life: reach / Math.max(1, bladeSpeed) + 0.08,
        hitIds: [],
        ammoId: ammo.id,
        ammoPotency: potency,
      };
      this.projectiles.push(blade);
      this.emit({ type: 'shot', family: 'saw', beam: false, fromX: mx, fromY: my, toX: tx, toY: ty, color: shotColor, sourceId: t.id });
      return;
    }
    const projectileSpeed = Math.min(1000, stats.projectileSpeed * ammo.projectileSpeedMult);
    const baseSplash = stats.splash > 0 ? stats.splash : 0;
    const effectiveSplash = ammo.splashMult === 1 && ammo.splashAdd === 0 ? baseSplash : Math.min(20, baseSplash * ammo.splashMult + ammo.splashAdd);
    const projectile: Projectile = {
      id: this.allocId(),
      x: mx,
      y: my,
      tx: target.x,
      ty: target.y,
      targetId: target.id,
      componentId,
      speed: projectileSpeed,
      splash: effectiveSplash,
      damage,
      armorPen: stats.armorPen,
      modifierId,
      family: weapon.family,
      weaponId: weapon.id,
      homing: stats.homing,
      crit,
      sourceId: t.id,
      life: Math.max(0.5, (stats.range / Math.max(1, projectileSpeed)) * 1.6),
      ammoId: ammo.id,
      ammoPotency: potency,
      tracerAlt: ammo.effect === 'tracer' ? this.rng.chance(0.5) : undefined,
    };
    this.projectiles.push(projectile);
    const color = ammo.effect === 'tracer' && ammo.altColor ? (projectile.tracerAlt ? ammo.altColor : ammo.color) : shotColor;
    this.emit({ type: 'shot', family: weapon.family, beam: false, fromX: mx, fromY: my, toX: target.x, toY: target.y, color, sourceId: t.id });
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
    const source = opts.sourceId !== undefined ? this.structures.get(opts.sourceId) : undefined;
    const turret = source && source.kind === 'turret' ? source : source && source.kind === 'wall' ? source.mount : undefined;
    const weapon = turret ? WEAPONS[turret.config.weaponId] : undefined;
    const kind: DamageKind =
      opts.kind ??
      (weapon ? this.weaponDamageKind(weapon) : opts.modifierId === 'incendiary' ? 'flame' : opts.modifierId === 'cryo' ? 'cryo' : 'kinetic');
    const mutationId = mutationForDamageKind(kind);
    if (!opts.unavoidable && mutationId && e.mutations?.includes(mutationId)) {
      e.lastDamageSource = opts.sourceName;
      this.emit({ type: 'immune', targetId: e.id, x: e.x, y: e.y, mutation: mutationId, kind });
      return 0;
    }
    const raw = amount;
    let dmg = amount;
    const boss = e.boss;
    const comp = boss && opts.componentId ? boss.components.find((c) => c.id === opts.componentId) : undefined;
    const ammo = opts.ammo;
    if (ammo) {
      dmg *= ammo.damageMult;
      if (ammo.effect === 'hollow_point' && e.armor < 0.25) dmg *= ammo.lightArmorBonus ?? 1.4;
    }
    if (boss && boss.shieldActive && comp?.id !== 'shield') dmg *= 0.75;
    if (kind === 'shock' && e.adaptive) {
      if (this.time < (e.groundedUntil ?? 0)) {
        dmg *= 0.15; // voltage grounding dumps almost all Electrical Gate current
      } else {
        e.groundedUntil = this.time + this.intelligence.groundingDuration;
        this.emit({ type: 'grounded', x: e.x, y: e.y, enemyType: e.type });
      }
    }
    const armor = Math.max(0, Math.min(0.85, e.armor - (opts.armorPen + (ammo?.armorPenBonus ?? 0))));
    dmg = Math.max(1, dmg * (1 - armor));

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

    if (opts.modifierId === 'incendiary' && !e.mutations?.includes('flame')) {
      const mod = MODIFIERS.incendiary;
      e.burnUntil = Math.max(e.burnUntil, this.time + mod.burnDuration);
      e.burnDps = Math.max(e.burnDps, mod.burnDps);
      if (opts.sourceId !== undefined) e.burnSourceId = opts.sourceId;
      if (e.burnTick <= 0) e.burnTick = BURN_TICK;
    } else if (opts.modifierId === 'cryo' && !e.mutations?.includes('cryo')) {
      const mod = MODIFIERS.cryo;
      e.slowUntil = Math.max(e.slowUntil, this.time + mod.slowDuration);
      e.slowFactor = Math.min(e.slowFactor, mod.slowFactor);
    }
    if (ammo && !opts.isDot) this.applyAmmoStatus(e, ammo, opts.potency ?? 1);

    // Every actual application of damage produces one authoritative indicator event.
    // Amounts reflect what the enemy (or its component) really lost after armour and caps,
    // never the raw predicted weapon damage. DoT, traps, aircraft, explosions and mod
    // scripts all report through this same path.
    if (totalApplied > 0) {
      e.lastDamageKind = kind;
      e.lastDamageSource = opts.sourceName;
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
    const rewardOwner = this.killRewardOwner(e);
    this.creditWallet(rewardOwner, e.reward);
    this.stats.kills++;
    this.stats.killCredits += e.reward;
    this.stats.creditsEarned += e.reward;
    this.waveRewardCredits += e.reward;
    this.stats.killsByType[e.type] = (this.stats.killsByType[e.type] ?? 0) + 1;
    const killKind = e.lastDamageKind;
    if (killKind === 'hazard' || killKind === 'shock' || killKind === 'blade' || killKind === 'void' || killKind === 'radiation') {
      this.noteKillCategory(killKind);
    }
    if (this.waveActive) {
      this.waveKilled++;
      this.waveCombat.kills++;
    }
    let killerWeaponId: WeaponId | undefined;
    if (e.lastHitSourceId !== null) {
      const src = this.structures.get(e.lastHitSourceId);
      const killerTurret = src && src.kind === 'turret' ? src : src && src.kind === 'wall' ? src.mount : undefined;
      if (killerTurret) {
        killerTurret.kills++;
        killerWeaponId = killerTurret.config.weaponId;
      } else if (src && src.kind === 'defense') {
        src.kills = (src.kills ?? 0) + 1;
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

  /** Chooses whose wallet receives a kill reward (killer owner, else target-base owner, else actor). */
  private killRewardOwner(e: Enemy): string | null {
    if (!this.modeState) return null;
    const src = e.lastHitSourceId !== null ? this.structures.get(e.lastHitSourceId) : undefined;
    if (src?.ownerId && this.wallets[src.ownerId] !== undefined) return src.ownerId;
    const base = this.baseForTarget(e.targetBaseId);
    if (base?.ownerId && this.wallets[base.ownerId] !== undefined) return base.ownerId;
    if (base?.teamId) {
      const team = this.modeState.teams.find((t) => t.id === base.teamId);
      const ownerId = team?.playerIds.find((id) => this.wallets[id] !== undefined);
      if (ownerId) return ownerId;
    }
    if (src?.teamId) {
      const team = this.modeState.teams.find((t) => t.id === src.teamId);
      const ownerId = team?.playerIds.find((id) => this.wallets[id] !== undefined);
      if (ownerId) return ownerId;
    }
    return this.walletKey();
  }

  damageBase(amount: number, sx: number, sy: number, targetBaseId?: number): void {
    if (this.status !== 'playing') return;
    const base = this.baseForTarget(targetBaseId);
    if (!base) return;
    const applied = Math.min(base.hp, amount);
    base.hp = Math.max(0, base.hp - amount);
    this.stats.baseDamageTaken += applied;
    this.emit({ type: 'baseHit', damage: amount, x: sx, y: sy });
    if (base.hp <= 0) this.handleBaseDestroyed(base);
  }

  /** Eliminates a base's owner/team, updates mode outcomes and clears enemies targeting the fallen base. */
  private handleBaseDestroyed(base: BaseStructure): void {
    const state = this.modeState;
    if (!state) {
      this.status = 'defeat';
      this.emit({ type: 'gameOver', victory: false });
      return;
    }
    if (!modeUsesTerritories(state.mode)) {
      for (const p of state.participants) p.alive = false;
      state.resolved = true;
      state.winnerIds = [];
      state.winnerTeamIds = [];
      this.status = 'defeat';
      this.emit({ type: 'gameOver', victory: false });
      return;
    }
    for (const p of state.participants) {
      if (p.baseId === base.id) p.alive = false;
    }
    // Clear enemies that were marching on this base so the wave can still resolve.
    for (const [enemyId, enemy] of [...this.enemies.entries()]) {
      if ((enemy.targetBaseId ?? this.baseId) !== base.id) continue;
      enemy.alive = false;
      this.enemies.delete(enemyId);
      if (this.waveActive) this.waveLeaked++;
    }
    this.removeStructure(base.id);
    if (this.baseId === base.id) {
      const next = this.aliveBases()[0];
      if (next) {
        this.baseId = next.id;
        this.world.baseX = next.x;
        this.world.baseY = next.y;
      }
    }
    const aliveBases = this.aliveBases();
    if (aliveBases.length === 0) {
      state.resolved = true;
      this.status = 'defeat';
      this.emit({ type: 'gameOver', victory: false });
      return;
    }
    if (state.mode === 'pvp') {
      const alivePlayers = state.participants.filter((p) => p.alive);
      if (alivePlayers.length === 1) {
        state.resolved = true;
        state.winnerIds = [alivePlayers[0].id];
        this.status = 'victory';
        this.emit({ type: 'gameOver', victory: true });
      }
      return;
    }
    if (state.mode === 'team-vs-team') {
      const aliveTeamIds = state.teams
        .filter((team) => state.territories.some((t) => t.teamId === team.id && this.structures.has(t.baseId) && (this.structures.get(t.baseId)?.hp ?? 0) > 0))
        .map((team) => team.id);
      if (aliveTeamIds.length <= 1) {
        state.resolved = true;
        if (aliveTeamIds.length === 1) {
          state.winnerTeamIds = [aliveTeamIds[0]];
          state.winnerIds = state.participants.filter((p) => p.teamId === aliveTeamIds[0]).map((p) => p.id);
          this.status = 'victory';
          this.emit({ type: 'gameOver', victory: true });
        } else {
          this.status = 'defeat';
          this.emit({ type: 'gameOver', victory: false });
        }
      }
    }
  }

  private removeStructure(id: number): void {
    const s = this.structures.get(id);
    if (!s) return;
    if (s.kind === 'miner') {
      // Release any enemies heading for this miner and reset their base routes from their current cell.
      for (const [enemyId, rec] of [...this.minerRoutes]) {
        if (rec.minerId !== id) continue;
        this.minerRoutes.delete(enemyId);
        const en = this.enemies.get(enemyId);
        if (en) {
          en.path = null;
          en.pathIndex = 0;
          en.pathVersion = -1;
          en.thinkTimer = 0;
        }
      }
    }
    if (s.kind === 'receiver') {
      // Clear links and smart rules pointing at this receiver; fall back to another receiver when one exists.
      let fallback: ReceiverStructure | null = null;
      for (const other of this.structures.values()) {
        if (other.kind === 'receiver' && other.id !== id) {
          fallback = other;
          break;
        }
      }
      for (const t of this.structures.values()) {
        if (t.kind !== 'teleporter') continue;
        if (t.receiverId === id) t.receiverId = fallback ? fallback.id : null;
        if (t.rules) {
          for (const key of Object.keys(t.rules) as EnemyType[]) {
            if (t.rules[key] === id) delete t.rules[key];
          }
        }
      }
    }
    this.clearOccupancy(s);
    this.structures.delete(id);
    this.gridVersion++;
  }

  private damageWall(wall: WallStructure, amount: number, by: 'saboteur' | 'aircraft'): void {
    const armor = Math.max(0, Math.min(0.75, wall.armor ?? 0));
    wall.hp -= amount * (1 - armor);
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

  private damageStructure(s: Structure, amount: number, by: 'saboteur' | 'missile' = 'saboteur'): void {
    if (s.kind === 'base' || s.kind === 'wall' || s.kind === 'roadway') return;
    s.hp -= amount;
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2;
    this.emit({ type: 'structureHit', x: cx, y: cy, by });
    if (s.hp > 0) return;
    const name = s.kind === 'airbase' ? 'Airbase' : s.kind === 'runway' ? 'Runway' : s.kind === 'teleporter' ? 'Teleporter' : s.kind === 'receiver' ? 'Receiver' : s.kind === 'miner' ? 'Resource Miner' : s.kind === 'turret' ? WEAPONS[s.config.weaponId].name : s.kind === 'defense' ? DEFENSE_DEFS[s.defenseType as DefenseType]?.name ?? 'Defence' : 'Roadway';
    if (s.kind === 'airbase' || s.kind === 'runway') this.playerAircraft = this.playerAircraft.filter((a) => a.airbaseId !== s.id);
    const kind = s.kind;
    const id = s.id;
    this.removeStructure(id);
    this.emit({ type: 'structureDestroyed', id, kind, x: cx, y: cy, by, name });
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
    if (this.isDividerColumn(x)) return Infinity;
    const cid = cellId(x, y);
    const sid = this.occupancyNum.get(cid);
    if (sid !== undefined) {
      const s = this.structures.get(sid);
      const passThrough = s && (s.kind === 'roadway' || (s.kind === 'wall' && s.enemyBarricade) || s.kind === 'teleporter' || s.kind === 'receiver' || (s.kind === 'defense' && DEFENSE_DEFS[s.defenseType as DefenseType]?.blocksRouting === false));
      if (s && !passThrough) {
        if (s.kind === 'wall' && s.divider) return Infinity;
        if (allowWalls) {
          if (s.kind === 'wall') return WALL_BREACH_COST;
          // Saboteurs also route through (and wreck) long-range emplacements and Airbases.
          if (s.kind === 'airbase' || s.kind === 'runway' || s.kind === 'defense' || (s.kind === 'turret' && SABOTAGE_WEAPONS.includes(s.config.weaponId))) return SABOTAGE_COST;
        }
        return Infinity;
      }
      // Roadways and electrical gates are traversed like open ground; fall through to terrain + congestion costs.
    }
    if (this.terrainBlocks.has(cellKey(x, y))) return Infinity;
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

  /** Independent route search for one enemy from its current cell to its target base. */
  computeEnemyRoute(type: EnemyType, start: Cell, enemyId: number, congestion: Map<string, number> | null, targetBaseId?: number): AStarResult | null {
    const base = this.baseForTarget(targetBaseId);
    if (!base) return null;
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
        isGoal: (x, y) => this.isBaseAdjacentTo(base, x, y),
        heuristic: (x, y) => this.heuristicToBase(x, y, base),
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

  private heuristicToBase(x: number, y: number, base?: BaseStructure): number {
    const b = base ?? this.structures.get(this.baseId);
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
    const res = this.computeEnemyRoute(e.type, start, e.id, congestion, e.targetBaseId);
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
    if (s.kind === 'wall' && (s.divider || s.enemyBarricade)) return false;
    if (s.kind === 'wall' || s.kind === 'airbase' || s.kind === 'runway' || s.kind === 'defense') return true;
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

  /** Other vanishing roadways within close proximity (Chebyshev distance ≤ 2, a 5×5 footprint). */
  roadwayProximity(s: RoadwayStructure): number {
    let near = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx === 0 && dy === 0) continue;
        const other = this.structureAtCell(s.x + dx, s.y + dy);
        if (other && other.kind === 'roadway' && other.id !== s.id) near++;
      }
    }
    return near;
  }

  /**
   * Stacking nerf for a plate: immediate neighbours (3×3) plus all roadways in close
   * proximity (5×5). Each nearby stacked plate adds +1 vehicle threshold and +1s
   * re-arm, capped at +10, so a corridor of 5 stacked roadways is never an active blocker.
   */
  roadwayStackPenalty(s: RoadwayStructure): number {
    return Math.min(10, this.roadwayChain(s) + this.roadwayProximity(s));
  }

  /** Threshold for one plate: wave base (5→10), reduced by upgrade level (down to 5), plus stacking penalty (cap +10). */
  roadwayThresholdFor(s: RoadwayStructure): number {
    const base = Math.max(5, this.roadwayBaseThreshold() - (s.level ?? 0));
    return base + this.roadwayStackPenalty(s);
  }

  /** Stacked roadways also take longer to re-arm: 4s base +1s per stacked plate in proximity (capped at +10). */
  roadwayCooldownFor(s: RoadwayStructure): number {
    return 4 + this.roadwayStackPenalty(s);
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
      if (trap === 'spring_trap') {
        const sidesMask = ((s.springSides ?? 15) & 15) || 15;
        const activeSides = SPRING_SIDE_ORDER.filter((side) => (sidesMask & side.bit) !== 0);
        const sides = activeSides.length > 0 ? activeSides : [SPRING_SIDE_ORDER[0]];
        for (const e of newcomers) {
          s.passes = (s.passes ?? 0) + 1;
          s.springSinceLast = (s.springSinceLast ?? 0) + 1;
          const forced = s.springSinceLast >= SPRING_TRAP_PITY;
          if (s.cooldown > 0 && !forced) continue;
          if (!forced && !this.rng.chance(SPRING_TRAP_CHANCE)) continue;
          const side = sides[Math.min(sides.length - 1, this.rng.int(0, sides.length - 1))];
          const mass = enemyDisplacementMass(e.type, e.air, !!e.boss);
          const launchDistance = Math.max(0.65, 5.0 / Math.sqrt(Math.max(0.55, mass)));
          const moved = this.displaceEnemy(e, side.dx, side.dy, launchDistance);
          s.springSinceLast = 0;
          s.snaps = (s.snaps ?? 0) + 1;
          s.cooldown = SPRING_TRAP_COOLDOWN;
          this.emit({
            type: 'springLaunch',
            x: s.x + 0.5,
            y: s.y + 0.5,
            side: side.name,
            enemyType: e.type,
            distance: moved,
          });
          if (e.alive && moved > 0.01) this.consumeHazard(e);
          if (this.status !== 'playing') return;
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
        e.lastDamageKind = 'snap';
        e.lastDamageSource = 'Vanishing roadway';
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
    if (this.isDividerColumn(next.x)) return true;
    const s = this.structureAtCell(next.x, next.y);
    if (s && !(s.kind === 'roadway' || s.kind === 'teleporter' || s.kind === 'receiver' || (s.kind === 'wall' && s.enemyBarricade) || (s.kind === 'defense' && DEFENSE_DEFS[s.defenseType as DefenseType]?.blocksRouting === false))) {
      if (def.saboteur && this.isSabotageTarget(s)) return false;
      return true;
    }
    if (this.terrainBlocks.has(cellKey(next.x, next.y))) return true;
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

  /** Picks a passable spawn cell on the open north/south edge of a territory (falls back to the explored boundary). */
  private pickSpawnCell(type: EnemyType, base: BaseStructure, gateIdx: number, attempt: number): Cell | null {
    void type;
    const territory = this.territoryForBase(base.id);
    if (!territory) return this.pickBoundaryCell(gateIdx, attempt);
    const width = territory.x1 - territory.x0 + 1;
    const sides = attempt % 2 === 0 ? [territory.y0, territory.y1] : [territory.y1, territory.y0];
    // Prefer the carved 3-cell lane so a fresh route always exists; scan the rest if it is walled off.
    for (const sideIndex of [0, 1]) {
      const y = sides[sideIndex];
      for (const x of [base.x + 2, base.x + 1, base.x + 3]) {
        if (x < territory.x0 || x > territory.x1) continue;
        if (this.structureAtCell(x, y)) continue;
        if (this.terrainBlocks.has(cellKey(x, y))) continue;
        if (!this.world.isPassableTerrain(x, y)) continue;
        return { x, y };
      }
    }
    const start = (attempt * 7 + gateIdx * 5) % width;
    const step = width > 1 ? 5 : 1;
    for (let k = 0; k < width; k++) {
      const x = territory.x0 + ((start + k * step) % width);
      for (const y of sides) {
        if (this.structureAtCell(x, y)) continue;
        if (this.terrainBlocks.has(cellKey(x, y))) continue;
        if (!this.world.isPassableTerrain(x, y)) continue;
        return { x, y };
      }
    }
    return null;
  }

  /** Deterministic per-spawn mutation/trait roll independent from the main gameplay RNG. */
  private rollSpawnTraits(enemyId: number, type: EnemyType, boss: boolean): { mutations?: MutationId[]; adaptive?: boolean } {
    const seed = hashU32(this.rules.seed ^ 0x6d757461, enemyId, this.wave) || 1;
    const rng = new RNG(seed);
    const rolled = rollEnemyMutations(rng, this.wave, boss);
    const innate = boss ? (BOSS_INNATE_MUTATIONS[localId(type)] ?? []) : [];
    const mutations = Array.from(new Set([...innate, ...rolled])).slice(0, MAX_MUTATIONS);
    const adaptive = rollEnemyAdaptive(rng, this.wave, boss);
    return {
      ...(mutations.length > 0 ? { mutations } : {}),
      ...(adaptive ? { adaptive: true } : {}),
    };
  }

  private spawnEnemy(type: EnemyType, gateIdx: number, targetBaseId?: number): Enemy | null {
    const def = ENEMIES[type];
    const base = this.baseForTarget(targetBaseId);
    if (!base) return null;
    const id = this.allocId();
    let spawnCell: Cell | null = null;
    let route: AStarResult | null = null;
    for (let attempt = 0; attempt < 32; attempt++) {
      const c = this.pickSpawnCell(type, base, gateIdx, attempt);
      if (!c) continue;
      if (def.air) {
        spawnCell = c;
        break;
      }
      const res = this.computeEnemyRoute(type, c, id, null, base.id);
      if (res) {
        spawnCell = c;
        route = res;
        break;
      }
    }
    if (!spawnCell) return null;

    const traits = this.rollSpawnTraits(id, type, !!def.boss);
    if (traits.mutations) {
      if (!this.stats.mutationsSeen) this.stats.mutationsSeen = {};
      for (const m of traits.mutations) this.stats.mutationsSeen[m] = (this.stats.mutationsSeen[m] ?? 0) + 1;
    }
    if (traits.adaptive) this.stats.adaptiveSeen = (this.stats.adaptiveSeen ?? 0) + 1;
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
      targetBaseId: base.id,
      ...traits,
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

  /** Test/diagnostic helper: spawn a ground enemy at a specific cell targeting a base. */
  spawnEnemyAt(type: EnemyType, cellX: number, cellY: number, targetBaseId?: number): Enemy | null {
    const def = ENEMIES[type];
    const base = this.baseForTarget(targetBaseId);
    if (!base) return null;
    const id = this.allocId();
    const profile = ENEMY_MOVEMENT[type];
    let route: AStarResult | null = null;
    if (!def.air) {
      route = this.computeEnemyRoute(type, { x: cellX, y: cellY }, id, null, base.id);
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
      targetBaseId: base.id,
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
      // A base eliminated mid-wave no longer receives its pending copies of the wave.
      if (entry.targetBaseId !== undefined && !this.baseForTarget(entry.targetBaseId)) {
        this.waveSpawned++;
        continue;
      }
      if (this.spawnEnemy(entry.type, entry.gate, entry.targetBaseId)) this.waveSpawned++;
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

  /** Nearest vehicle queued directly ahead in the movement cone. */
  private findTrafficBlocker(e: Enemy, hx: number, hy: number, buckets: Map<string, Enemy[]>): Enemy | null {
    let best: Enemy | null = null;
    let bestAlong = Infinity;
    const cx = Math.floor(e.x);
    const cy = Math.floor(e.y);
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) {
        const arr = buckets.get(cellKey(cx + ox, cy + oy));
        if (!arr) continue;
        for (const o of arr) {
          if (o === e || !o.alive || o.air) continue;
          const dx = o.x - e.x;
          const dy = o.y - e.y;
          const along = dx * hx + dy * hy;
          if (along <= 0.02) continue;
          const sumSize = e.size + o.size;
          const look = 0.62 * sumSize + 0.25;
          if (along >= look) continue;
          const lateral = Math.abs(dx * hy - dy * hx);
          if (lateral > 0.48 * sumSize) continue;
          if (along < bestAlong) {
            bestAlong = along;
            best = o;
          }
        }
      }
    }
    return best;
  }

  /** Current wave's enemy intelligence profile (all AI countermeasures scale with it). */
  private get intelligence(): EnemyIntelligence {
    return enemyIntelligence(this.wave);
  }

  /**
   * Deterministic per-decision smartness roll: lower waves rarely execute smart maneuvers,
   * later waves do so more often until it is guaranteed. Never consumes the shared gameplay RNG.
   */
  private smartMoveAllowed(e: Enemy, salt: number, interval = 0.75): boolean {
    const chance = this.intelligence.smartChance;
    if (chance <= 0) return false;
    if (chance >= 1) return true;
    const bucket = Math.floor(this.time / interval);
    let h = (Math.imul(e.id | 0, 0x9e3779b1) ^ Math.imul(bucket | 0, 0x85ebca6b) ^ Math.imul(salt | 0, 0xc2b2ae35)) >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x7feb352d) >>> 0;
    h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b) >>> 0;
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296 < chance;
  }

  private isFastVehicle(e: Enemy): boolean {
    return !e.air && !e.boss && e.baseSpeed >= 1.6;
  }

  private effectiveBaseSpeed(e: Enemy): number {
    const slow = this.time < e.slowUntil ? e.slowFactor : 1;
    const dazed = this.time < (e.dazedUntil ?? 0) ? (e.dazedFactor ?? ROCKET_CRASH_DAZE_SPEED_FACTOR) : 1;
    return e.baseSpeed * slow * dazed;
  }

  /** Outgoing damage multiplier while dazed by a high-speed rocket-escape crash. */
  private enemyOutgoingFactor(e: Enemy): number {
    return this.time < (e.dazedUntil ?? 0) ? ROCKET_CRASH_DAZE_OUTGOING_FACTOR : 1;
  }

  private isArmoredCover(e: Enemy): boolean {
    if (e.air) return false;
    if (e.type === 'tank' || e.type === 'siege' || e.type === 'colossus') return true;
    return (ENEMIES[e.type]?.armor ?? 0) >= 0.3;
  }

  /** Fast units tuck in behind advancing armoured tanks instead of racing ahead to die first. */
  private coverSpeedCap(e: Enemy): number {
    if (!this.isFastVehicle(e)) return Infinity;
    // Lower-intelligence waves do not recognise armour as cover; higher waves tuck in reliably from further away.
    if (!this.smartMoveAllowed(e, 2, 0.5)) return Infinity;
    const base = this.baseForTarget(e.targetBaseId);
    if (!base) return Infinity;
    const eDist = this.distanceToBase(e.x, e.y, base.id);
    if (!Number.isFinite(eDist)) return Infinity;
    const intel = this.intelligence;
    const coverRange = intel.coverRange;
    const lateralLimit = Math.max(1.4, coverRange * 0.36);
    let cap = Infinity;
    const bx = base.x + base.w / 2;
    const by = base.y + base.h / 2;
    for (const o of this.enemies.values()) {
      if (o === e || !o.alive || !this.isArmoredCover(o)) continue;
      if ((o.targetBaseId ?? this.baseId) !== (e.targetBaseId ?? this.baseId)) continue;
      const oDist = this.distanceToBase(o.x, o.y, base.id);
      if (!(oDist < eDist - 0.15)) continue;
      const dx = e.x - o.x;
      const dy = e.y - o.y;
      const d = Math.hypot(dx, dy);
      if (d > coverRange || d < 0.05) continue;
      const bd = Math.hypot(bx - o.x, by - o.y) || 1;
      const ux = (bx - o.x) / bd;
      const uy = (by - o.y) / bd;
      const behind = -(dx * ux + dy * uy);
      const lateral = Math.abs(dx * uy - dy * ux);
      if (behind < -0.4 || behind > coverRange || lateral > lateralLimit) continue;
      const advance = Math.max(0.22, o.speed * this.speedFactor(o));
      cap = Math.min(cap, advance * 1.06);
    }
    return cap;
  }

  private enemyBarricades(): WallStructure[] {
    const out: WallStructure[] = [];
    for (const s of this.structures.values()) {
      if (s.kind === 'wall' && s.enemyBarricade && s.hp > 0) out.push(s);
    }
    return out;
  }

  /** True when an enemy barricade sits on the line between two points (blocks Black Hole pull/capture). */
  private barricadeBlocksLine(x0: number, y0: number, x1: number, y1: number): boolean {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.2) return false;
    const steps = Math.max(2, Math.ceil(dist * 3.2));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const cx = Math.floor(x0 + dx * t);
      const cy = Math.floor(y0 + dy * t);
      const s = this.structureAtCell(cx, cy);
      if (s && s.kind === 'wall' && s.enemyBarricade && s.hp > 0) return true;
    }
    return false;
  }

  /** Aircraft/missile destruction of an enemy cover barricade. */
  private damageEnemyBarricade(s: WallStructure, amount: number, by: 'aircraft' | 'missile'): void {
    if (!s.enemyBarricade || s.hp <= 0) return;
    const armor = Math.max(0, Math.min(0.7, s.armor ?? 0.25));
    const applied = Math.max(1, amount * (1 - armor * 0.55));
    s.hp -= applied;
    this.emit({ type: 'structureHit', x: s.x + 0.5, y: s.y + 0.5, by });
    if (s.hp > 0) return;
    const name = `Enemy Barricade · Tier ${s.barricadeTier ?? 1}`;
    const id = s.id;
    this.removeStructure(id);
    this.emit({ type: 'structureDestroyed', id, kind: 'wall', x: s.x + 0.5, y: s.y + 0.5, by, name });
  }

  private updateAdaptiveCountermeasures(e: Enemy, dt: number): void {
    if (e.air) return;
    const intel = this.intelligence;
    e.rocketCooldown = Math.max(0, (e.rocketCooldown ?? 0) - dt);
    const ex = Math.floor(e.x);
    const ey = Math.floor(e.y);
    if (e.adaptive) {
      // Voltage grounding: adaptive units brace themselves when approaching an Electrical Gate.
      // Higher-intelligence waves arm grounding from further away and hold it longer.
      for (const s of this.structures.values()) {
        if (s.kind !== 'defense' || s.defenseType !== 'gate' || s.hp <= 0) continue;
        if (Math.max(Math.abs(ex - s.x), Math.abs(ey - s.y)) > intel.groundingRadius) continue;
        if (this.time >= (e.groundedUntil ?? 0)) {
          e.groundedUntil = this.time + intel.groundingDuration;
          this.emit({ type: 'grounded', x: e.x, y: e.y, enemyType: e.type });
        }
        break;
      }
    }
    // Ground vehicles caught inside a Black Hole field burn escape rockets to jet out.
    // No vehicle fires offensive rockets at Black Hole Towers — rockets are purely an escape burst.
    // Lighter chassis jet much farther; higher-intelligence waves jet farther and reload faster.
    let target: DefenseStructure | null = null;
    let bestDist = Infinity;
    for (const s of this.structures.values()) {
      if (s.kind !== 'defense' || s.defenseType !== 'blackhole' || s.hp <= 0) continue;
      const d = Math.hypot(s.x + 0.5 - e.x, s.y + 0.5 - e.y);
      const st = defenseStats('blackhole', (s.upgrades ?? {}) as Record<string, number>);
      if (d > st.radius + 0.35) continue;
      if (d < bestDist) {
        bestDist = d;
        target = s;
      }
    }
    if (!target || (e.rocketCooldown ?? 0) > 0) return;
    const tx = target.x + 0.5;
    const ty = target.y + 0.5;
    const mass = enemyDisplacementMass(e.type, false, !!e.boss);
    // Rocket-jump away from the gravity core. Lighter chassis get a much bigger escape burst.
    let ax = e.x - tx;
    let ay = e.y - ty;
    const al = Math.hypot(ax, ay);
    if (al < 0.05) {
      const base = this.baseForTarget(e.targetBaseId);
      if (base) {
        ax = base.x + base.w / 2 - e.x;
        ay = base.y + base.h / 2 - e.y;
      } else {
        ax = 1;
        ay = 0;
      }
    }
    const fromX = e.x;
    const fromY = e.y;
    const radius = defenseStats('blackhole', (target.upgrades ?? {}) as Record<string, number>).radius;
    const escapeBase = Math.max(1.2, Math.min(2.8, radius * 0.9));
    const boost = Math.min(4.8, Math.max(0.55, escapeBase * Math.sqrt(1.65 / Math.max(0.55, mass))) * intel.escapeScale);
    const displacement = this.displaceEnemyDetailed(e, ax, ay, boost);
    // High-speed escape jumps that slam into a barrier, wall or tower injure the vehicle and daze it.
    if ((displacement.blockedBy || displacement.blockedByBarrier) && boost > ROCKET_CRASH_SPEED_THRESHOLD) {
      const crashDamage = Math.round(ROCKET_CRASH_BASE_DAMAGE + (boost - ROCKET_CRASH_SPEED_THRESHOLD) * ROCKET_CRASH_DAMAGE_PER_SPEED);
      const hx = displacement.blockedBy ? displacement.blockedBy.x + 0.5 : e.x;
      const hy = displacement.blockedBy ? displacement.blockedBy.y + 0.5 : e.y;
      this.emit({ type: 'impact', x: hx, y: hy, radius: 0.7, kind: 'explosion' });
      if (e.alive) {
        this.applyDamage(e, crashDamage, {
          armorPen: 0.35,
          modifierId: 'none',
          sourceName: 'Rocket escape crash',
          kind: 'kinetic',
          crit: false,
          unavoidable: true,
        });
      }
      if (e.alive) {
        e.dazedUntil = Math.max(e.dazedUntil ?? 0, this.time + ROCKET_CRASH_DAZE_DURATION);
        e.dazedFactor = Math.min(e.dazedFactor ?? 1, ROCKET_CRASH_DAZE_SPEED_FACTOR);
        this.emit({ type: 'grounded', x: e.x, y: e.y, enemyType: e.type });
      }
    }
    e.rocketCooldown = Math.max(1.1, (1.5 + mass * 0.55) * intel.rocketReloadScale);
    this.emit({ type: 'rocketEscape', x: fromX, y: fromY, toX: e.x, toY: e.y, enemyType: e.type });
    if (e.alive && displacement.hazard) this.consumeHazard(e);
  }

  /** Enemies deploy occasional cover barricades at critical moments — limited count and cooldown, never spam. */
  private updateEnemyBarricades(dt: number): void {
    void dt;
    if (!this.waveActive || this.wave < ENEMY_BARRICADE_MIN_WAVE) return;
    if (this.time < this.enemyBarricadeNextAt) return;
    const intel = this.intelligence;
    const active = this.enemyBarricades();
    const maxActive = intel.barricadeCap;
    if (active.length >= maxActive) return;
    const ground: Enemy[] = [];
    for (const e of this.enemies.values()) if (e.alive && !e.air) ground.push(e);
    if (ground.length < 2) return;
    // Pick a ground enemy near the fight: close to a player tower/base or already under fire.
    let chosen: Enemy | null = null;
    let threatX = 0;
    let threatY = 0;
    let bestScore = Infinity;
    for (const e of ground) {
      const baseDist = this.distanceToBase(e.x, e.y, e.targetBaseId);
      let nearTower: Structure | null = null;
      let nearDist = Infinity;
      for (const s of this.structures.values()) {
        if (s.kind === 'base' || (s.kind === 'wall' && (s.enemyBarricade || s.divider)) || s.kind === 'roadway') continue;
        const d = Math.hypot(s.x + 0.5 - e.x, s.y + 0.5 - e.y);
        if (d < 8.5 && d < nearDist) {
          nearDist = d;
          nearTower = s;
        }
      }
      const critical = nearTower !== null || baseDist <= 11;
      if (!critical) continue;
      // Cluster bonus: prefer a vehicle with allies nearby that can share the cover.
      let allies = 0;
      for (const o of ground) {
        if (o !== e && Math.hypot(o.x - e.x, o.y - e.y) <= 5) allies++;
      }
      if (allies === 0 && baseDist > 7) continue;
      const score = (nearTower ? nearDist : baseDist) - allies * 0.8;
      if (score < bestScore) {
        bestScore = score;
        chosen = e;
        if (nearTower) {
          threatX = nearTower.x + 0.5;
          threatY = nearTower.y + 0.5;
        } else {
          const base = this.baseForTarget(e.targetBaseId);
          threatX = base ? base.x + base.w / 2 : e.x;
          threatY = base ? base.y + base.h / 2 : e.y;
        }
      }
    }
    if (!chosen) return;
    const dx = threatX - chosen.x;
    const dy = threatY - chosen.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const candidates: Array<{ x: number; y: number }> = [];
    // Smarter waves probe more positions (including further ahead along the threat line) for a clean blocking cell.
    const aheadList = intel.tier >= 3 ? [1.5, 1.1, 2.2, 0.8, 3.0, 1.9] : [1.5, 1.1, 2.2, 0.8];
    const spread = intel.tier >= 4 ? 0.45 : 0.9;
    for (const ahead of aheadList) {
      const px = chosen.x + ux * ahead;
      const py = chosen.y + uy * ahead;
      candidates.push({ x: Math.floor(px), y: Math.floor(py) });
      candidates.push({ x: Math.floor(px - uy * spread), y: Math.floor(py + ux * spread) });
      candidates.push({ x: Math.floor(px + uy * spread), y: Math.floor(py - ux * spread) });
    }
    let cell: { x: number; y: number } | null = null;
    for (const c of candidates) {
      if (this.isBaseCell(c.x, c.y)) continue;
      if (this.structureAtCell(c.x, c.y)) continue;
      if (!this.world.isExplored(c.x, c.y)) continue;
      if (this.world.obstacleAt(c.x, c.y) || this.world.depositAt(c.x, c.y)) continue;
      if (this.terrainBlocks.has(cellKey(c.x, c.y))) continue;
      if (!this.world.isPassableTerrain(c.x, c.y)) continue;
      // Avoid blocking a player receiver/teleporter footprint; free barricade cell found.
      cell = c;
      break;
    }
    if (!cell) return;
    const tier = intel.barricadeTier;
    const maxHp = Math.round((130 + this.wave * 24 + tier * 28) * this.rules.enemyScaling);
    const barricade: WallStructure = {
      id: this.allocId(),
      kind: 'wall',
      x: cell.x,
      y: cell.y,
      w: 1,
      h: 1,
      hp: maxHp,
      maxHp,
      level: 0,
      armor: Math.min(0.7, 0.24 + tier * 0.055),
      totalCost: 0,
      enemyBarricade: true,
      barricadeTier: tier,
    };
    this.structures.set(barricade.id, barricade);
    this.fillOccupancy(barricade, barricade.id);
    this.gridVersion++;
    this.enemyBarricadeNextAt = this.time + intel.barricadeCooldown;
    this.emit({ type: 'barricadePlace', x: cell.x, y: cell.y });
  }

  private updateEnemies(dt: number): void {
    const { buckets, congestion } = this.buildTrafficState();
    const list = Array.from(this.enemies.values());
    for (const e of list) {
      if (!e.alive) continue;
      if (this.consumeHazard(e)) continue;
      if (this.time < (e.corrodeUntil ?? 0) && (e.corrodeDps ?? 0) > 0) {
        e.corrodeTick = (e.corrodeTick ?? 0) - dt;
        while (e.corrodeTick <= 0 && e.alive) {
          e.corrodeTick += BURN_TICK;
          const stacks = Math.max(1, e.corrodeStacks ?? 1);
          this.applyDamage(e, (e.corrodeDps ?? 0) * stacks * BURN_TICK, {
            armorPen: 0.85, modifierId: 'none', sourceName: 'Corrosive rounds', isDot: true, kind: 'acid', crit: false,
          });
          if (this.status !== 'playing') return;
        }
        if (!e.alive) continue;
      }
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
    this.updateAdaptiveCountermeasures(e, dt);

    // Enemies within 5 grid squares of a resource miner divert to attack it.
    if (this.updateMinerAggro(e, dt, buckets, congestion)) return;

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

    const base = this.baseForTarget(e.targetBaseId);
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
      } else if (this.time < (e.empUntil ?? 0)) {
        return;
      } else {
        e.wallAttackTimer -= dt;
        if (e.wallAttackTimer <= 0) {
          e.wallAttackTimer = def.wallInterval;
          if (sabotageAhead.kind === 'wall') this.damageWall(sabotageAhead, def.wallDamage * this.enemyOutgoingFactor(e), 'saboteur');
          else this.damageStructure(sabotageAhead, def.wallDamage * this.enemyOutgoingFactor(e));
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
      } else if (this.time < (e.empUntil ?? 0)) {
        return;
      } else {
        e.obstacleAttackTimer -= dt;
        if (e.obstacleAttackTimer <= 0) {
          e.obstacleAttackTimer = Math.max(0.8, e.attackInterval * 0.65);
          const dmg = e.baseDamage * (e.type === 'colossus' ? 0.9 : 0.8) * this.enemyOutgoingFactor(e);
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

    // Ground units must traverse their route to the base like every other vehicle. Bigger chassis
    // (tanks, siege engines, Colossi) no longer stop at weapon range to bombard the base through
    // walls or across hazards: only an enemy that has actually reached the base perimeter attacks.
    if (!next) {
      if (this.distanceToBase(e.x, e.y, base.id) <= BASE_ASSAULT_CONTACT) this.enemyAttacksBase(e, dt);
      else e.thinkTimer = 0;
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
    const tfBase = this.trafficFactor(e, hx, hy, buckets);
    let tf = tfBase;
    let lateralDrift = 0;
    const blocker = tfBase < 0.6 ? this.findTrafficBlocker(e, hx, hy, buckets) : null;
    if (
      blocker &&
      this.isFastVehicle(e) &&
      this.effectiveBaseSpeed(e) > this.effectiveBaseSpeed(blocker) * this.intelligence.overtakeEdge &&
      this.smartMoveAllowed(e, 1, 0.6) &&
      !this.isArmoredCover(blocker)
    ) {
      // Overtake slower non-armoured traffic by edging into a clear adjacent lane.
      if (!e.overtakeDir || this.time > (e.overtakeUntil ?? 0)) {
        const lx = -hy;
        const ly = hx;
        const leftOk = this.canGroundOccupy(e.x + lx * 0.8, e.y + ly * 0.8) && this.canGroundOccupy(e.x + lx * 0.4, e.y + ly * 0.4);
        const rightOk = this.canGroundOccupy(e.x - lx * 0.8, e.y - ly * 0.8) && this.canGroundOccupy(e.x - lx * 0.4, e.y - ly * 0.4);
        e.overtakeDir = leftOk ? 1 : rightOk ? -1 : 0;
        e.overtakeUntil = this.time + 0.95;
      }
      const dir = e.overtakeDir ?? 0;
      if (dir !== 0) {
        const lx = -hy * dir;
        const ly = hx * dir;
        if (this.canGroundOccupy(e.x + lx * 0.7, e.y + ly * 0.7)) {
          lateralDrift = dir;
          tf = Math.max(tf, 0.8);
          e.blockedTime = 0;
        } else {
          e.overtakeDir = -dir;
          e.overtakeUntil = this.time + 0.45;
        }
      }
    } else if (!blocker && this.time > (e.overtakeUntil ?? 0)) {
      e.overtakeDir = 0;
    }
    if (tf < 0.24) {
      e.blockedTime += dt;
      if (e.blockedTime > 0.7) {
        e.blockedTime = 0;
        e.thinkTimer = Math.min(e.thinkTimer, 0.04);
      }
    } else {
      e.blockedTime = Math.max(0, e.blockedTime - dt * 0.6);
    }
    let speed = e.speed * this.speedFactor(e) * terrainSlow * tf;
    const coverCap = this.coverSpeedCap(e);
    if (coverCap < speed) speed = coverCap;
    if (lateralDrift !== 0) {
      const lx = -hy * lateralDrift;
      const ly = hx * lateralDrift;
      const driftStep = Math.min(1.35, e.baseSpeed * 0.55) * dt;
      const nx = e.x + lx * driftStep;
      const ny = e.y + ly * driftStep;
      if (this.canGroundOccupy(nx, ny)) {
        e.x = nx;
        e.y = ny;
      }
    }
    const remainingToCell = Math.hypot(tx - e.x, ty - e.y);
    const step = speed * dt;
    if (step >= remainingToCell) {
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
    if (this.time < (e.frozenUntil ?? 0)) return 0.06;
    const slow = this.time < e.slowUntil ? e.slowFactor : 1;
    const dazed = this.time < (e.dazedUntil ?? 0) ? (e.dazedFactor ?? ROCKET_CRASH_DAZE_SPEED_FACTOR) : 1;
    return slow * dazed;
  }

  private enemyAttacksBase(e: Enemy, dt: number): void {
    if (this.time < (e.empUntil ?? 0)) return; // EMP / reality fracture disables weapon systems
    if (!e.reachedBase) {
      e.reachedBase = true;
      this.stats.enemiesReachedBase++;
    }
    const base = this.baseForTarget(e.targetBaseId);
    if (!base) return;
    e.angle = Math.atan2(base.y + base.h / 2 - e.y, base.x + base.w / 2 - e.x);
    e.attackTimer -= dt;
    if (e.attackTimer <= 0) {
      e.attackTimer = e.attackInterval;
      this.damageBase(e.baseDamage * this.enemyOutgoingFactor(e), e.x, e.y, base.id);
    }
  }

  private updateAirEnemy(e: Enemy, dt: number): void {
    const def = ENEMIES[e.type];
    const base = this.baseForTarget(e.targetBaseId);
    if (!base) return;
    // Aircraft within 5 grid squares of a miner make a strafing run on it instead of the base.
    const strafeTarget = this.targetMinerFor(e);
    if (strafeTarget) {
      const mx = strafeTarget.x + 0.5;
      const my = strafeTarget.y + 0.5;
      const dx = mx - e.x;
      const dy = my - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      e.angle = Math.atan2(dy, dx);
      const standoff = 1.05;
      if (dist > standoff) {
        const step = Math.min(dist - standoff, e.speed * dt);
        e.x += (dx / dist) * step;
        e.y += (dy / dist) * step;
      }
      if (dist <= standoff + 0.5) {
        if (this.time < (e.empUntil ?? 0)) return;
        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = e.attackInterval;
          this.damageStructure(strafeTarget, e.baseDamage);
        }
      }
      return;
    }
    const baseDist = this.distanceToBase(e.x, e.y, base.id);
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
    if (this.time < (e.empUntil ?? 0)) return;
    e.bombTimer -= dt;
    if (e.bombTimer <= 0) {
      let best: WallStructure | null = null;
      let bestDist = def.bombRadius;
      for (const s of this.structures.values()) {
        if (s.kind !== 'wall' || s.divider) continue;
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
    const isJet = a.kind === 'jet';
    const scanRange = isJet ? JET_SCAN_RANGE : 17;
    let best: Enemy | undefined;
    let bestDist = Infinity;
    for (const e of this.enemies.values()) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - a.x, e.y - a.y);
      if (d > scanRange) continue;
      const score = d - (e.air ? (isJet ? 1.2 : 2.5) : 0);
      if (score < bestDist) {
        bestDist = score;
        best = e;
      }
    }
    return best;
  }

  private findBarricadeTarget(a: PlayerAircraft): WallStructure | undefined {
    const isJet = a.kind === 'jet';
    const scanRange = isJet ? JET_SCAN_RANGE + 4 : 14;
    let best: WallStructure | undefined;
    let bestDist = Infinity;
    for (const s of this.structures.values()) {
      if (s.kind !== 'wall' || !s.enemyBarricade || s.hp <= 0) continue;
      const d = Math.hypot(s.x + 0.5 - a.x, s.y + 0.5 - a.y);
      if (d <= scanRange && d < bestDist) {
        bestDist = d;
        best = s;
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
      const isJet = a.kind === 'jet';
      const origin = this.structures.get(a.airbaseId);
      if (isJet && (!origin || origin.kind !== 'runway')) continue;
      a.cooldown = Math.max(0, a.cooldown - dt);
      let target = a.targetId !== null ? this.enemies.get(a.targetId) : undefined;
      if (!target || !target.alive) {
        target = this.findAircraftTarget(a);
        a.targetId = target ? target.id : null;
      }
      const speed = isJet ? JET_SPEED : PLAYER_AIRCRAFT_SPEED;
      // Air force can also clear enemy cover barricades once no enemy is closer in its scan.
      let barricade: WallStructure | undefined;
      if (!target) {
        const existing = a.barricadeTargetId != null ? this.structures.get(a.barricadeTargetId) : undefined;
        barricade = existing && existing.kind === 'wall' && existing.enemyBarricade && existing.hp > 0 ? existing : this.findBarricadeTarget(a);
        a.barricadeTargetId = barricade ? barricade.id : null;
      } else {
        a.barricadeTargetId = null;
      }
      if (target) {
        const dx = target.x - a.x;
        const dy = target.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        a.angle = Math.atan2(dy, dx);
        const standoff = isJet ? JET_STANDOFF : 2.3;
        if (dist > standoff) {
          const step = Math.min(dist - standoff, speed * dt);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
        }
        const attackRange = isJet ? JET_RANGE : 3.3;
        if (dist <= attackRange && a.cooldown <= 0) {
          a.cooldown = isJet ? JET_ATTACK_INTERVAL : 0.22;
          this.stats.shotsFired++;
          this.emit({ type: 'shot', family: 'kinetic', beam: true, fromX: a.x, fromY: a.y, toX: target.x, toY: target.y, color: isJet ? '#9fe8ff' : '#7df9ff' });
          this.applyDamage(target, isJet ? JET_DAMAGE : 11, { armorPen: isJet ? 0.4 : 0.35, modifierId: 'none', sourceName: isJet ? 'Runway Jet' : 'Interceptor', kind: 'kinetic', crit: false });
        }
      } else if (barricade) {
        const tx = barricade.x + 0.5;
        const ty = barricade.y + 0.5;
        const dx = tx - a.x;
        const dy = ty - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        a.angle = Math.atan2(dy, dx);
        const standoff = isJet ? 2.8 : 2.1;
        if (dist > standoff) {
          const step = Math.min(dist - standoff, speed * dt);
          a.x += (dx / dist) * step;
          a.y += (dy / dist) * step;
        }
        const attackRange = isJet ? JET_RANGE + 0.4 : 3.4;
        if (dist <= attackRange && a.cooldown <= 0) {
          a.cooldown = isJet ? JET_ATTACK_INTERVAL : 0.22;
          this.stats.shotsFired++;
          this.emit({ type: 'shot', family: 'kinetic', beam: true, fromX: a.x, fromY: a.y, toX: tx, toY: ty, color: isJet ? '#9fe8ff' : '#7df9ff' });
          this.emit({ type: 'impact', x: tx, y: ty, radius: 0.5, kind: 'explosion' });
          this.damageEnemyBarricade(barricade, isJet ? JET_DAMAGE * 1.7 : 11 * 1.9, 'aircraft');
        }
      } else {
        const orbitCenterX = isJet && origin ? origin.x + origin.w / 2 : baseX;
        const orbitCenterY = isJet && origin ? origin.y + origin.h / 2 : baseY;
        const radius = isJet ? 3.4 + (a.id % 3) * 0.4 : 5.2 + (a.id % 3) * 0.55;
        a.orbitAngle += dt * (isJet ? 1.25 : 0.85);
        const ox = orbitCenterX + Math.cos(a.orbitAngle) * radius;
        const oy = orbitCenterY + Math.sin(a.orbitAngle) * radius;
        const dx = ox - a.x;
        const dy = oy - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.01) {
          const step = Math.min(dist, speed * 0.85 * dt);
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
    const turret = source && source.kind === 'turret' ? source : source && source.kind === 'wall' ? source.mount : undefined;
    const ammo = AMMUNITION[p.ammoId ?? 'standard'] ?? STANDARD_AMMO;
    const potency = p.ammoPotency ?? 1;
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
        ammo,
        potency,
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
    const turret = source && source.kind === 'turret' ? source : source && source.kind === 'wall' ? source.mount : undefined;
    const ammo = AMMUNITION[p.ammoId ?? 'standard'] ?? STANDARD_AMMO;
    const potency = p.ammoPotency ?? 1;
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
          ammo,
          potency,
        });
        if (dealt > 0) any = true;
        // Lava Coater globs stick to every vehicle they splash, coating them in burning lava.
        if (localId(p.weaponId) === 'lava_coater' && e.alive) this.coatInLava(e, p.sourceId);
        if (this.status !== 'playing') return;
      }
      if (any && turret) this.registerTurretHit(turret);
      if (turret && this.status === 'playing') {
        this.triggerAmmoImpact(target && target.alive ? target : null, p.x, p.y, turret, ammo, potency, p.damage, p.crit, false);
        if (ammo.effect === 'quantum' && target) this.penetrateQuantum(p, target, turret, ammo, potency);
      }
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
        ammo,
        potency,
      });
      if (dealt > 0 && turret) this.registerTurretHit(turret);
      if (turret && this.status === 'playing') {
        this.triggerAmmoImpact(target, target.x, target.y, turret, ammo, potency, p.damage, p.crit, false);
        if (this.status === 'playing' && ammo.effect === 'quantum') this.penetrateQuantum(p, target, turret, ammo, potency);
      }
    } else {
      this.emit({ type: 'impact', x: p.x, y: p.y, radius: 0.12, kind: impactKind });
      if (turret && this.status === 'playing') this.triggerAmmoImpact(null, p.x, p.y, turret, ammo, potency, p.damage, p.crit, false);
    }
  }

  /** Quantum rounds phase through a line of targets behind the primary hit. */
  private penetrateQuantum(p: Projectile, primary: Enemy, turret: TurretStructure, ammo: AmmoDef, potency: number): void {
    if (!this.rng.chance(Math.min(0.95, (ammo.penetrateChance ?? 0.7) * (0.8 + 0.2 * potency)))) return;
    const ox = turret.x + 0.5;
    const oy = turret.y + 0.5;
    const dx = p.x - ox;
    const dy = p.y - oy;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const candidates: Array<{ e: Enemy; along: number }> = [];
    for (const e of this.enemies.values()) {
      if (!e.alive || e.id === primary.id) continue;
      const rx = e.x - primary.x;
      const ry = e.y - primary.y;
      const along = rx * ux + ry * uy;
      if (along < 0.15 || along > 8) continue;
      const lateral = Math.abs(rx * uy - ry * ux);
      if (lateral > 0.55 + e.size * 0.3) continue;
      candidates.push({ e, along });
    }
    candidates.sort((a, b) => a.along - b.along);
    const maxCount = Math.min(6, safeUpgradeLevel(ammo.penetrateCount ?? 3));
    let fromX = p.x;
    let fromY = p.y;
    for (const { e } of candidates.slice(0, maxCount)) {
      if (!e.alive) continue;
      this.emit({ type: 'shot', family: 'laser', beam: true, fromX, fromY, toX: e.x, toY: e.y, color: ammo.trailColor });
      this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.2, kind: 'laser' });
      this.applyDamage(e, p.damage * 0.75, {
        armorPen: p.armorPen, modifierId: p.modifierId, sourceName: WEAPONS[p.weaponId].name, sourceId: p.sourceId,
        componentId: null, crit: false, kind: 'laser', ammo, potency,
      });
      fromX = e.x;
      fromY = e.y;
      if (this.status !== 'playing') return;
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

  // -------------------------------------------------------------------------
  // Static defence runtime
  // -------------------------------------------------------------------------

  private updateDefenses(dt: number): void {
    let enemyList: Enemy[] | null = null;
    const activeEnemies = (): Enemy[] => {
      if (!enemyList) enemyList = Array.from(this.enemies.values()).filter((e) => e.alive);
      return enemyList;
    };
    // Radiation fields saturate: each enemy takes full damage from the strongest covering field
    // and only 30% from every additional overlapping Radiation Tower.
    const radOwner = new Map<number, number>();
    const radBest = new Map<number, number>();
    if (this.enemies.size > 0) {
      for (const s of this.structures.values()) {
        if (s.kind !== 'defense' || s.defenseType !== 'radiation') continue;
        const st = defenseStats('radiation', (s.upgrades ?? {}) as Record<string, number>);
        const rcx = s.x + 0.5;
        const rcy = s.y + 0.5;
        for (const e of this.enemies.values()) {
          if (!e.alive) continue;
          if (Math.hypot(e.x - rcx, e.y - rcy) > st.radius + e.size * 0.3) continue;
          if (st.damage > (radBest.get(e.id) ?? -1)) {
            radBest.set(e.id, st.damage);
            radOwner.set(e.id, s.id);
          }
        }
      }
    }
    for (const s of this.structures.values()) {
      if (s.kind !== 'defense') continue;
      const type = s.defenseType as DefenseType;
      const def = DEFENSE_DEFS[type];
      if (!def) continue;
      const st = defenseStats(type, s.upgrades as Record<string, number>);
      s.cooldown = Math.max(0, (s.cooldown ?? 0) - dt);
      const cx = s.x + 0.5;
      const cy = s.y + 0.5;
      if (type === 'radiation') {
        if (s.cooldown > 0) continue;
        s.cooldown = st.interval;
        let touched = false;
        for (const e of activeEnemies()) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - cx, e.y - cy);
          if (d > st.radius + e.size * 0.3) continue;
          const share = radOwner.get(e.id) === s.id ? 1 : 0.3;
          this.applyDamage(e, st.damage * share, { armorPen: st.armorPen, modifierId: 'none', sourceName: def.name, sourceId: s.id, kind: 'radiation', crit: false });
          touched = true;
          if (this.status !== 'playing') return;
        }
        if (touched) this.emit({ type: 'pulse', x: cx, y: cy, radius: st.radius, kind: 'radiation', color: '#c8ff6a' });
        continue;
      }
      if (type === 'blades') {
        s.spin = ((s.spin ?? 0) + st.rotationSpeed * dt) % (Math.PI * 2);
        s.angle = s.spin;
        s.hitTimers = s.hitTimers ?? {};
        let touched = false;
        for (const e of activeEnemies()) {
          if (!e.alive || e.air) continue;
          const dx = e.x - cx;
          const dy = e.y - cy;
          const dist = Math.hypot(dx, dy);
          if (dist > st.radius + e.size * 0.35) continue;
          if ((s.hitTimers[e.id] ?? 0) > this.time) continue;
          const enemyAngle = Math.atan2(dy, dx);
          let collides = false;
          for (let i = 0; i < st.bladeCount; i++) {
            const bladeAngle = s.spin + (i * Math.PI * 2) / st.bladeCount;
            const delta = Math.abs(normalizeAngle(enemyAngle - bladeAngle));
            const tol = (0.24 + e.size * 0.22) / Math.max(0.55, dist) + 0.1;
            if (delta <= tol) {
              collides = true;
              break;
            }
          }
          if (!collides) continue;
          s.hitTimers[e.id] = this.time + st.interval;
          this.applyDamage(e, st.damage, { armorPen: 0.25, modifierId: 'none', sourceName: def.name, sourceId: s.id, kind: 'blade', crit: false });
          this.emit({ type: 'impact', x: e.x, y: e.y, radius: 0.4, kind: 'saw' });
          touched = true;
          if (this.status !== 'playing') return;
        }
        if (touched) this.emit({ type: 'pulse', x: cx, y: cy, radius: st.radius, kind: 'blades', color: '#e8f4ff' });
        continue;
      }
      if (type === 'push') {
        if (s.cooldown > 0) continue;
        s.cooldown = st.interval;
        const effLv = safeUpgradeLevel(s.upgrades.efficiency ?? 0);
        const efficiency = 1 + 0.06 * effLv;
        let pushedAny = 0;
        for (const e of activeEnemies()) {
          if (!e.alive || e.air) continue;
          const dx = e.x - cx;
          const dy = e.y - cy;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist > st.radius + e.size * 0.3) continue;
          const mass = enemyDisplacementMass(e.type, false, !!e.boss);
          const pushDistance = (st.pullStrength / mass) * efficiency;
          if (pushDistance < 0.05) continue;
          if (e.mutations?.includes('wind')) continue;
          const moved = this.displaceEnemy(e, dx, dy, pushDistance);
          if (moved > 0.05) {
            pushedAny++;
            this.consumeHazard(e);
          }
          if (this.status !== 'playing') return;
        }
        this.emit({ type: 'pulse', x: cx, y: cy, radius: st.radius, kind: 'push', color: '#7fe7ff' });
        void pushedAny;
        continue;
      }
      if (type === 'gate') {
        if (s.cooldown > 0) continue;
        s.cooldown = st.interval;
        let touched = false;
        for (const e of activeEnemies()) {
          if (!e.alive) continue;
          const d = Math.hypot(e.x - cx, e.y - cy);
          if (d > st.radius + 0.3 + e.size * 0.25) continue;
          this.emit({ type: 'arc', fromX: cx + (this.rng.next() - 0.5) * 0.5, fromY: cy - 0.35, toX: e.x, toY: e.y, color: '#9fe6ff' });
          this.applyDamage(e, st.damage, { armorPen: st.armorPen, modifierId: 'none', sourceName: def.name, sourceId: s.id, kind: 'shock', crit: false });
          touched = true;
          if (this.status !== 'playing') return;
        }
        if (touched) this.emit({ type: 'pulse', x: cx, y: cy, radius: st.radius, kind: 'gate', color: '#8fdcff' });
        continue;
      }
      if (type === 'blackhole') {
        if (s.cooldown > 0) continue;
        s.cooldown = st.interval;
        this.emit({ type: 'pulse', x: cx, y: cy, radius: st.radius, kind: 'blackhole', color: '#9b6bff' });
        for (const e of activeEnemies()) {
          if (!e.alive || e.mutations?.includes('void')) continue;
          if (this.barricadeBlocksLine(cx, cy, e.x, e.y)) continue;
          const dx = cx - e.x;
          const dy = cy - e.y;
          const dist = Math.hypot(dx, dy);
          if (dist > st.radius + e.size * 0.3) continue;
          const mass = e.boss ? 5 : e.air ? 2.4 : Math.max(0.7, enemyDisplacementMass(e.type, false, false) * 0.62);
          const pull = Math.min(dist - 0.02, st.pullStrength / mass);
          if (pull > 0.01) {
            this.displaceEnemy(e, dx, dy, pull);
            if (!e.air) this.consumeHazard(e);
          }
          if (!e.alive || this.status !== 'playing') continue;
          const after = Math.hypot(cx - e.x, cy - e.y);
          if (after <= st.captureRadius + e.size * 0.25) {
            if (e.boss) {
              this.applyDamage(e, 160, { armorPen: 0.6, modifierId: 'none', sourceName: def.name, sourceId: s.id, kind: 'void', crit: false });
              if (e.alive) this.displaceEnemy(e, e.x - cx, e.y - cy, st.captureRadius * 2.5 + 0.5);
            } else {
              e.lastDamageKind = 'void';
              e.lastDamageSource = def.name;
              e.lastHitSourceId = s.id;
              this.emit({ type: 'pulse', x: e.x, y: e.y, radius: 0.9, kind: 'singularity', color: '#c39bff' });
              this.killEnemy(e);
            }
          }
          if (this.status !== 'playing') return;
        }
      }
    }
  }

  /** Resolves temporary gravity wells created by void / singularity ammunition. */
  private updateGravityWells(dt: number): void {
    if (this.gravityWells.length === 0) return;
    const list = Array.from(this.enemies.values());
    // Overlapping wells interfere: each additional well covering the same enemy scales the pull by 1/sqrt(count).
    const wellLoad = new Map<number, number>();
    for (const e of list) {
      if (!e.alive) continue;
      let n = 0;
      for (const w of this.gravityWells) {
        if (Math.hypot(w.x - e.x, w.y - e.y) <= w.radius + e.size * 0.3) n++;
      }
      if (n > 1) wellLoad.set(e.id, n);
    }
    for (let wi = this.gravityWells.length - 1; wi >= 0; wi--) {
      const w = this.gravityWells[wi];
      w.remaining -= dt;
      if (w.remaining <= 0) {
        this.gravityWells.splice(wi, 1);
        continue;
      }
      w.tickClock += dt;
      const tickDamage = w.tickClock >= 0.35 && w.damagePerSecond > 0;
      if (tickDamage) w.tickClock = 0;
      for (const e of list) {
        if (!e.alive || e.mutations?.includes('void')) continue;
        if (this.barricadeBlocksLine(w.x, w.y, e.x, e.y)) continue;
        const dx = w.x - e.x;
        const dy = w.y - e.y;
        const dist = Math.hypot(dx, dy);
        if (dist > w.radius + e.size * 0.3) continue;
        const mass = e.boss ? 4.5 : e.air ? 2.2 : Math.max(0.65, enemyDisplacementMass(e.type, false, false) * 0.6);
        const load = wellLoad.get(e.id) ?? 1;
        const saturation = load > 1 ? 1 / Math.sqrt(load) : 1;
        const pull = Math.min(Math.max(0, dist - 0.02), (w.pullStrength * dt / mass) * 2.1 * saturation);
        if (pull > 0.002) {
          this.displaceEnemy(e, dx, dy, pull);
          if (!e.air) this.consumeHazard(e);
        }
        if (!e.alive || this.status !== 'playing') continue;
        if (tickDamage) {
          this.applyDamage(e, w.damagePerSecond * 0.35, { armorPen: 0.35, modifierId: 'none', sourceName: 'Gravity well', sourceId: w.sourceId, kind: 'void', crit: false });
          if (!e.alive || this.status !== 'playing') continue;
        }
        if (w.captureRadius > 0) {
          const after = Math.hypot(w.x - e.x, w.y - e.y);
          if (after <= w.captureRadius + e.size * 0.2) {
            if (e.boss) {
              this.applyDamage(e, 160, { armorPen: 0.6, modifierId: 'none', sourceName: 'Singularity', sourceId: w.sourceId, kind: 'void', crit: false });
              if (e.alive) this.displaceEnemy(e, e.x - w.x, e.y - w.y, w.captureRadius * 2 + 0.4);
            } else if (w.capturesLeft > 0 && (w.executeThreshold >= 1 || e.hp / Math.max(1, e.maxHp) <= w.executeThreshold)) {
              e.lastDamageKind = 'void';
              e.lastDamageSource = 'Singularity';
              w.capturesLeft--;
              this.emit({ type: 'pulse', x: e.x, y: e.y, radius: 0.85, kind: 'singularity', color: '#c39bff' });
              this.killEnemy(e);
              if (w.capturesLeft <= 0) w.captureRadius = 0;
            } else if (w.capturesLeft > 0) {
              // Sturdy targets resist execution: one void burst per enemy per short window, then they are shoved clear of the core.
              if (this.time >= (e.nextGravityBurst ?? 0)) {
                e.nextGravityBurst = this.time + 0.65;
                this.applyDamage(e, 90 * w.potency, { armorPen: 0.55, modifierId: 'none', sourceName: 'Singularity', sourceId: w.sourceId, kind: 'void', crit: false });
              }
              if (e.alive) {
                this.displaceEnemy(e, e.x - w.x, e.y - w.y, w.captureRadius * 2.2 + 0.4);
                this.emit({ type: 'pulse', x: e.x, y: e.y, radius: 0.7, kind: 'void', color: '#b388ff' });
              }
            }
          }
        }
        if (this.status !== 'playing') return;
      }
      if (this.status !== 'playing') return;
    }
  }

  update(dt: number): void {
    if (this.status !== 'playing' || this.deploying) return;
    this.time += dt;
    this.tick++;
    this.stats.timePlayed += dt;
    this.routeBudget = 2;
    this.updateMiners(dt);
    this.updateMissileProduction();

    this.updateSpawns(dt);
    this.updateEnemies(dt);
    if (this.status !== 'playing') return;
    this.updateTeleporters(dt);
    if (this.status !== 'playing') return;
    this.updateRoadways(dt);
    if (this.status !== 'playing') return;

    for (const s of this.structures.values()) {
      if (s.kind === 'turret') {
        this.updateTurret(s, dt);
        if (this.status !== 'playing') return;
      } else if (s.kind === 'wall' && s.mount) {
        this.updateTurret(s.mount, dt);
        if (this.status !== 'playing') return;
      }
    }
    this.updateDefenses(dt);
    if (this.status !== 'playing') return;
    this.updateGravityWells(dt);
    if (this.status !== 'playing') return;

    this.updatePlayerAircraft(dt);
    if (this.status !== 'playing') return;
    this.updateProjectiles(dt);
    if (this.status !== 'playing') return;
    this.updateEnemyBarricades(dt);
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
      const stats = this.getTurretStats(s);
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
    const stats = this.getTurretStats(t);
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

  /** Compact per-run summary used for seasonal challenge progress and run reviews. */
  runSummary(): {
    status: SimStatus;
    wave: number;
    wavesCleared: number;
    totalWaves: number;
    enemyScaling: number;
    presetId: string;
    baseHealth: number;
    baseMaxHealth: number;
    baseDamageTaken: number;
    credits: number;
    peakCombatTowers: number;
    turretsBuilt: number;
    defensesBuilt: number;
    wallMountsBuilt: number;
    ammoUsed: string[];
    killsByCategory: Record<string, number>;
  } {
    return {
      status: this.status,
      wave: this.wave,
      wavesCleared: this.stats.wavesCleared,
      totalWaves: this.rules.totalWaves,
      enemyScaling: this.rules.enemyScaling,
      presetId: this.rules.presetId,
      baseHealth: this.hasBase() ? this.getBase().hp : 0,
      baseMaxHealth: this.rules.baseHealth,
      baseDamageTaken: this.stats.baseDamageTaken,
      credits: this.credits,
      peakCombatTowers: this.runMetrics.combatTowersPeak,
      turretsBuilt: this.runMetrics.turretsBuilt,
      defensesBuilt: this.runMetrics.defensesBuilt,
      wallMountsBuilt: this.runMetrics.wallMountsBuilt,
      ammoUsed: [...this.runMetrics.ammoUsed],
      killsByCategory: { ...this.runMetrics.killsByCategory },
    };
  }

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
      stats: { ...this.stats, damageBySource: { ...this.stats.damageBySource }, killsByType: { ...this.stats.killsByType }, mutationsSeen: { ...(this.stats.mutationsSeen ?? {}) } },
      waveHistory: this.waveHistory.map((w) => ({ ...w })),
      runMetrics: { ...this.runMetrics, ammoUsed: [...this.runMetrics.ammoUsed], killsByCategory: { ...this.runMetrics.killsByCategory } },
      wallets: { ...this.wallets },
      researchStages: Object.fromEntries(Array.from(this.researchStagesByPlayer.entries()).map(([key, stages]) => [key, Array.from(stages)])),
      fieldResearch: Object.fromEntries(Array.from(new Set([...this.fieldResearchPoints.keys(), ...this.fieldResearchNodes.keys()])).map((key) => [
        key,
        { points: Math.max(0, Math.floor(this.fieldResearchPoints.get(key) ?? 0)), nodes: Array.from(this.fieldResearchNodes.get(key) ?? []) },
      ])),
      trialAmmo: Object.fromEntries(Array.from(this.trialAmmo.entries()).map(([key, set]) => [key, Array.from(set)])),
      missileStates: Object.fromEntries(Array.from(this.missileStates.entries()).map(([key, st]) => [key, { ...st }])),
      modeState: this.modeState
        ? {
            ...this.modeState,
            participants: this.modeState.participants.map((p) => ({ ...p })),
            teams: this.modeState.teams.map((t) => ({ ...t, playerIds: [...t.playerIds] })),
            territories: this.modeState.territories.map((t) => ({ ...t, ownerIds: [...t.ownerIds] })),
            winnerIds: [...this.modeState.winnerIds],
            winnerTeamIds: [...this.modeState.winnerTeamIds],
          }
        : null,
      terrain: Array.from(this.terrainBlocks.entries()).map(([key, type]) => {
        const [x, y] = key.split(',').map(Number);
        return { x, y, type };
      }),
    };
  }

  static fromSerialized(data: SerializedSim): Simulation {
    const sim = new Simulation(data.rules, data.world);
    sim.rng.setState(data.rngState);
    sim.time = data.time;
    sim.tick = data.tick;
    sim.wallets = data.wallets && typeof data.wallets === 'object' ? { ...data.wallets } : { [SOLO_WALLET]: data.credits };
    sim.activePlayerId = null;
    sim.researchStagesByPlayer = new Map(
      Object.entries(data.researchStages ?? {})
        .filter(([, ids]) => Array.isArray(ids))
        .map(([key, ids]) => [key, new Set((ids as unknown[]).filter((id): id is string => typeof id === 'string'))]),
    );
    sim.fieldResearchPoints = new Map();
    sim.fieldResearchNodes = new Map();
    for (const [key, raw] of Object.entries(data.fieldResearch ?? {})) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as { points?: unknown; nodes?: unknown };
      const points = typeof r.points === 'number' && Number.isFinite(r.points) ? Math.max(0, Math.floor(r.points)) : 0;
      const nodes = Array.isArray(r.nodes) ? r.nodes.filter((id): id is string => typeof id === 'string' && Boolean(fieldResearchNode(id))) : [];
      sim.fieldResearchPoints.set(key, points);
      sim.fieldResearchNodes.set(key, new Set(nodes));
    }
    sim.trialAmmo = new Map(
      Object.entries(data.trialAmmo ?? {})
        .filter(([, ids]) => Array.isArray(ids))
        .map(([key, ids]) => [key, new Set((ids as unknown[]).filter((id): id is string => typeof id === 'string' && Boolean(AMMUNITION[id])))]),
    );
    sim.missileStates = new Map();
    for (const [key, raw] of Object.entries(data.missileStates ?? {})) {
      if (!raw || typeof raw !== 'object') continue;
      const base = createMissileState();
      const r = raw as Partial<PlayerMissileState>;
      const num = (v: unknown, min: number, max: number, fallback: number): number =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
      const siloLevel = Math.floor(num(r.siloLevel, 0, 5, 0));
      const samLevel = Math.floor(num(r.samLevel, 0, 5, 0));
      sim.missileStates.set(key, {
        siloLevel,
        missiles: Math.floor(num(r.missiles, 0, missileStockCap(siloLevel), base.missiles)),
        samLevel,
        interceptors: Math.floor(num(r.interceptors, 0, samStockCap(samLevel), base.interceptors)),
        nextMissileAt: num(r.nextMissileAt, 0, Number.MAX_SAFE_INTEGER, 0),
        nextInterceptorAt: num(r.nextInterceptorAt, 0, Number.MAX_SAFE_INTEGER, 0),
      });
    }
    sim.modeState = data.modeState
      ? {
          ...data.modeState,
          participants: data.modeState.participants.map((p) => ({ ...p })),
          teams: data.modeState.teams.map((t) => ({ ...t, playerIds: [...t.playerIds] })),
          territories: data.modeState.territories.map((t) => ({ ...t, ownerIds: [...t.ownerIds] })),
          winnerIds: [...data.modeState.winnerIds],
          winnerTeamIds: [...data.modeState.winnerTeamIds],
        }
      : null;
    sim.nextId = data.nextId;
    sim.gridVersion = data.gridVersion;
    sim.occupancy.clear();
    sim.occupancyNum.clear();
    sim.structures.clear();
    sim.baseId = 1;
    let foundBase = false;
    for (const s of data.structures) {
      const st = structuredClone(s);
      sim.structures.set(st.id, st);
      if (st.kind === 'base' && (!foundBase || st.hp > 0)) {
        if (!foundBase || (sim.structures.get(sim.baseId)?.hp ?? 0) <= 0) sim.baseId = st.id;
        foundBase = true;
      }
      sim.fillOccupancy(st, st.id);
      if (st.kind === 'roadway') {
        if (!st.trapType) st.trapType = 'roadway';
        if (typeof st.passes !== 'number') st.passes = 0;
        if (typeof st.cooldown !== 'number') st.cooldown = 0;
        if (!Array.isArray(st.seen)) st.seen = [];
        if (typeof st.snaps !== 'number') st.snaps = 0;
        if (typeof st.level !== 'number') st.level = 0;
        if (st.trapType === 'spring_trap') {
          st.springSides = st.springSides && st.springSides > 0 ? (st.springSides & 15) || 15 : 15;
          st.springSinceLast = typeof st.springSinceLast === 'number' ? Math.max(0, Math.min(4, Math.floor(st.springSinceLast))) : 0;
        }
      }
      const normalizeTurret = (t: TurretStructure): void => {
        t.targetId = null;
        t.thinkTimer = 0;
        t.reloadTimer = t.reloadTimer ?? 0;
        t.upgrades = { ...emptyUpgrades(), ...t.upgrades };
        if (!t.ammoUnlocked || !Array.isArray(t.ammoUnlocked)) t.ammoUnlocked = ['standard'];
        if (!t.ammoUnlocked.includes('standard')) t.ammoUnlocked.unshift('standard');
        if (!t.metrics) t.metrics = emptyMetrics();
        if (!t.lastMetrics) t.lastMetrics = emptyMetrics();
        if (t.shotsHit === undefined) t.shotsHit = 0;
        if (t.kills === undefined) t.kills = 0;
        if (t.waveDamage === undefined) t.waveDamage = 0;
        if (t.lastWaveDamage === undefined) t.lastWaveDamage = 0;
      };
      if (st.kind === 'turret') normalizeTurret(st);
      if (st.kind === 'wall') {
        st.level = typeof st.level === 'number' ? st.level : 0;
        st.armor = typeof st.armor === 'number' ? st.armor : 0;
        st.totalCost = typeof st.totalCost === 'number' ? st.totalCost : WALL_COST;
        if (st.mount) normalizeTurret(st.mount);
      }
      if (st.kind === 'defense') {
        st.upgrades = st.upgrades ?? {};
        st.hitTimers = st.hitTimers ?? {};
        st.spin = st.spin ?? 0;
        st.cooldown = st.cooldown ?? 0;
        st.totalCost = st.totalCost ?? DEFENSE_DEFS[st.defenseType as DefenseType]?.cost ?? 0;
      }
      if (st.kind === 'teleporter') {
        st.receiverId = typeof st.receiverId === 'number' ? st.receiverId : null;
        st.smartRouting = !!st.smartRouting;
        st.rules = st.rules && typeof st.rules === 'object' ? { ...st.rules } : {};
        st.teleports = typeof st.teleports === 'number' && st.teleports > 0 ? Math.floor(st.teleports) : 0;
        st.totalCost = typeof st.totalCost === 'number' ? st.totalCost : teleporterCost(0);
      }
      if (st.kind === 'receiver') {
        st.totalCost = typeof st.totalCost === 'number' ? st.totalCost : RECEIVER_COST;
      }
      if (st.kind === 'miner') {
        st.level = Math.max(0, Math.min(MINER_MAX_LEVEL, Math.floor(typeof st.level === 'number' ? st.level : 0)));
        st.prestige = Math.max(0, Math.min(MINER_MAX_PRESTIGE, Math.floor(typeof st.prestige === 'number' && Number.isFinite(st.prestige) ? st.prestige : 0)));
        st.totalCost = typeof st.totalCost === 'number' ? st.totalCost : MINER_COST;
        st.buffer = typeof st.buffer === 'number' && st.buffer >= 0 ? st.buffer : 0;
        st.extracted = typeof st.extracted === 'number' && st.extracted >= 0 ? Math.floor(st.extracted) : 0;
        if (!st.depositId) st.depositId = sim.world.depositAt(st.x, st.y)?.id ?? '';
      }
    }
    sim.deploying = !sim.aliveBases().some((b) => b.hp > 0);
    // Legacy saves without modeState / divided bases keep the old single-base deployment rule.
    if (!sim.modeState && !sim.structures.has(sim.baseId)) sim.deploying = true;
    sim.activePlayerId = sim.modeState?.participants[0]?.id ?? null;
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
    for (const a of sim.playerAircraft) if (a.kind !== 'jet' && a.kind !== 'interceptor') a.kind = 'interceptor';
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
    sim.stats = { ...emptyStats(), ...data.stats, damageBySource: { ...(data.stats?.damageBySource ?? {}) }, killsByType: { ...(data.stats?.killsByType ?? {}) }, mutationsSeen: { ...(data.stats?.mutationsSeen ?? {}) }, adaptiveSeen: data.stats?.adaptiveSeen ?? 0 };
    sim.waveHistory = (data.waveHistory ?? []).map((w) => ({ ...w }));
    sim.runMetrics = normalizeRunMetrics(data.runMetrics);
    sim.terrainBlocks.clear();
    for (const block of data.terrain ?? []) {
      if (block && (block.type === 'water' || block.type === 'lava') && Number.isFinite(block.x) && Number.isFinite(block.y)) {
        sim.terrainBlocks.set(cellKey(Math.floor(block.x), Math.floor(block.y)), block.type);
      }
    }
    // Legacy saves without ammo fields are upgraded transparently.
    for (const st of sim.structures.values()) {
      if (st.kind === 'turret') {
        st.config.ammoId = st.config.ammoId ?? 'standard';
        st.ammoUnlocked = st.ammoUnlocked && st.ammoUnlocked.length > 0 ? st.ammoUnlocked : ['standard'];
      } else if (st.kind === 'wall' && st.mount) {
        st.mount.config.ammoId = st.mount.config.ammoId ?? 'standard';
        st.mount.ammoUnlocked = st.mount.ammoUnlocked && st.mount.ammoUnlocked.length > 0 ? st.mount.ammoUnlocked : ['standard'];
      }
    }
    return sim;
  }
}

export type { AStarResult, WeaponId, FrameId };
