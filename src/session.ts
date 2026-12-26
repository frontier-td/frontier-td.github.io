import type {
  Deposit,
  EnemyType,
  FrameId,
  GameRules,
  ModifierId,
  Obstacle,
  Policy,
  ResourceType,
  SaveGame,
  SimEvent,
  SimStats,
  SimStatus,
  Structure,
  TowerWarning,
  TrapKind,
  TurretConfig,
  TurretStats,
  TurretStructure,
  UpgradeStat,
  WaveCombatStats,
  WavePreview,
  WaveRecord,
  WeaponId,
} from './sim/types';
import { Simulation, FIXED_DT, type FocusReport, type TurretStatusInfo } from './sim/simulation';
import {
  AIRCRAFT_CAPACITY,
  AIRCRAFT_COST,
  ENEMIES,
  ENEMY_ORDER,
  FRAMES,
  MINER_AGGRO_RANGE,
  MINER_MAX_LEVEL,
  MINER_MAX_PRESTIGE,
  MODIFIERS,
  POLICY_OPTIONS,
  RECEIVER_COST,
  SELL_REFUND,
  TELEPORT_MAX,
  TELEPORT_SMART_COST,
  UPGRADE_INFO,
  WALL_COST,
  WEAPONS,
  computeTurretStats,
  emptyUpgrades,
  minerPrestigeCost,
  minerPrestigeMultiplier,
  minerBaseYieldPerSec,
  minerUpgradeCost,
  minerWaveMultiplier,
  minerYieldPerSec,
  teleporterCost,
  turretCost,
  turretUpgradeCost,
  waveEnemyCount,
  planWave,
} from './sim/content';
import { MUTATION_DEFS, mutationSummary } from './sim/mutations';
import { buildCombatAnalysis, type CombatAnalysis } from './sim/analysis';
export type { CombatAnalysis, EnemyGlowExposure, TowerMakeupEntry } from './sim/analysis';
import {
  BASE_H,
  BASE_W,
  BIOME_NAMES,
  CHUNK_SIZE,
  DEPLOY_ANCHOR_MAX_X,
  DEPLOY_ANCHOR_MAX_Y,
  DEPLOY_ANCHOR_MIN,
  DEPLOY_REVEAL_RADIUS,
  DEPLOY_ZONE_RADIUS,
  RESOURCE_INFO,
  cellKey,
} from './sim/world';
import { Renderer, type EntityTextureKind, type GhostInfo, type RenderSelection, type RenderState } from './engine/render/Renderer';
import { draggedGhostCell, ghostCellFromWorld, isTouchLikePointer, pointHitsFootprint } from './engine/input/mobileInput';
import { AudioFx, type SoundName } from './engine/audio/audio';
import { deleteSaveFromDb, saveGameToDb } from './engine/save/db';
import { recordLifetime, type LifetimeBatch } from './achievements';
import { recordChallengeRun } from './challenges';
import { coreRegistry } from './Game/Content/coreContent';
import { customTowerTracker } from './Game/Achievements/CustomTowerTracker';
import { getModManager } from './Game/bootstrap';
import { ScriptRuntime } from './Game/ModRuntime/ScriptRuntime';
import type { ScriptHost } from './Game/ModRuntime/GameApi';
import { utf8Decode } from './Game/Security/Bytes';
import { getSettings, nextFrameSchedule, subscribeSettings, updateSettings, type FrameRateLimit, type GameSettings } from './settings';
import { PROGRESSION_CONFIG, researchPointsEarnedForLevels } from './Game/Progression/progressionConfig';
import { awardExperience, getPlayerProfile, getPublicPlayerInfo, getProgressionRevision, subscribeProgression } from './Game/Progression/profileService';
import { researchManager } from './Game/Progression/ResearchService';
import {
  defenseFeature,
  getFeatureStageMap,
  getUnlockedFeatures,
  structureFeature,
  terrainFeature,
  trapFeature,
  weaponFeature,
  type FeatureLockStatus,
} from './Game/Progression/researchUnlocks';
import {
  MISSILE_SILO_MAX_LEVEL,
  SAM_MAX_LEVEL,
  missileDamagePerHit,
  missileProductionSeconds,
  missileSiloUpgradeCost,
  missileStockCap,
  samStockCap,
  samUpgradeCost,
} from './sim/missiles';
import { syncProgressionAchievements } from './Game/Progression/achievementsBridge';
import { createLocalController, createRemoteController, type GameController } from './multiplayer/controller';
import type { ActionResult, PlayerAction } from './multiplayer/actions';
import type { ConnectionInfo, LobbySettingsInput, NetworkOptions, PlayerCardInfo } from './multiplayer/protocol';
import {
  AMMUNITION,
  DEFENSE_DEFS,
  UPGRADE_DEFS,
  UPGRADE_ORDER,
  WALL_MOUNTABLE_WEAPONS,
  canMountWeaponOnWall,
  defenseStats,
  defenseUpgradeCost,
  safeUpgradeLevel,
  wallUpgradeQuote,
  type DefenseType,
  type DefenseUpgradeStat,
  type EngineeredTerrain,
} from './sim/arsenal';

export type BuildTool =
  | { kind: 'wall' }
  | { kind: 'turret'; config: TurretConfig }
  | { kind: 'airbase' }
  | { kind: 'runway' }
  | { kind: 'teleporter' }
  | { kind: 'receiver' }
  | { kind: 'miner' }
  | { kind: 'trap'; trap: TrapKind; springSides?: number }
  | { kind: 'defense'; defenseType: DefenseType }
  | { kind: 'terrain'; terrain: EngineeredTerrain };

export type Selection =
  | { kind: 'enemy'; id: number; componentId?: string | null }
  | { kind: 'structure'; id: number }
  | { kind: 'deposit'; id: string }
  | { kind: 'obstacle'; id: string };

export type ModalKind = 'none' | 'tower' | 'menu' | 'summary';

export interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'good' | 'bad';
}

export interface BossComponentInfo {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  effectLabel: string;
  description: string;
  selected: boolean;
  radius: number;
  ox: number;
  oy: number;
}

export interface EnemyPanelInfo {
  id: number;
  type: EnemyType;
  name: string;
  role: string;
  description: string;
  hp: number;
  maxHp: number;
  armor: number;
  speed: number;
  reward: number;
  threat: number;
  ability: string;
  vulnerabilities: string;
  air: boolean;
  boss: boolean;
  effects: string[];
  /** Rare mutation immunities with glow colors. */
  mutations: Array<{ id: string; name: string; immunityLabel: string; color: string; description: string }>;
  components: BossComponentInfo[];
  selectedComponentId: string | null;
  focusMode: 'priority' | 'exclusive' | null;
  report: FocusReport | null;
}

export interface TurretPanelInfo {
  id: number;
  config: TurretConfig;
  stats: TurretStats;
  frameName: string;
  weaponName: string;
  modifierName: string;
  techBand: string;
  weaponDescription: string;
  modifierDescription: string;
  upgrades: TurretStructure['upgrades'];
  upgradeCosts: Record<UpgradeStat, number | null>;
  policy: Policy;
  status: TurretStatusInfo;
  totalCost: number;
  sellValue: number;
  repairCost: number;
  warning: TowerWarning | null;
  damageDealt: number;
  waveDamage: number;
  lastWaveDamage: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  accuracy: number | null;
  ammo: { compatible: string[]; unlocked: string[]; equipped: string; prerequisites: Record<string, string | null>; trialed: string[] };
  mountedOnWall?: boolean;
}

export interface EnemyBarricadePanelInfo {
  tier: number;
  armor: number;
  hint: string;
}

export interface WallPanelInfo {
  level: number;
  armor: number;
  hpMult: number;
  nextHpMult: number;
  nextArmor: number;
  upgradeCost: number;
  totalCost: number;
  mountableWeapons: string[];
  mountCosts: Record<string, number>;
  mount?: TurretPanelInfo;
}

export interface DefensePanelInfo {
  id: number;
  defenseType: DefenseType;
  name: string;
  category: string;
  description: string;
  tags: string[];
  levels: Record<string, number>;
  upgradeCosts: Record<DefenseUpgradeStat, number>;
  radius: number;
  damage: number;
  interval: number;
  captureRadius: number;
  bladeCount: number;
  rotationSpeed: number;
  armorPen: number;
  pullStrength: number;
  kills: number;
}

export interface BlackholePreviewInfo {
  x: number;
  y: number;
  radius: number;
  valid: boolean;
  affected: Array<{ id: number; name: string; distance: number }>;
  terrainWarning: boolean;
}

export interface StructurePanelInfo {
  id: number;
  kind: Structure['kind'];
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  sellValue: number;
  repairCost: number;
  canRepair: boolean;
  turret?: TurretPanelInfo;
  wall?: WallPanelInfo;
  /** Enemy-placed cover barricade (totals in hp/maxHp). */
  enemyBarricade?: EnemyBarricadePanelInfo;
  /** Owner display info for divided multiplayer modes. */
  ownerName?: string;
  teamName?: string | null;
  /** True when the selected structure belongs to another player/team and cannot be controlled. */
  hostile?: boolean;
  /** Missile strike details when the selected structure is a hostile Resource Miner in PvP / TvT. */
  missileTarget?: MissileTargetInfo;
  defense?: DefensePanelInfo;
  airbase?: { aircraftCount: number; capacity: number; aircraftCost: number };
  runway?: { jets: number };
  teleporter?: TeleporterPanelInfo;
  receiver?: ReceiverPanelInfo;
  miner?: MinerPanelInfo;
  roadway?: {
    trapType: TrapKind;
    passes: number;
    threshold: number;
    cooldown: number;
    chain: number;
    /** Other roadways within close proximity (Chebyshev distance ≤ 2). */
    proximity: number;
    /** Combined stacking penalty added to threshold and re-arm (vehicles / seconds). */
    stackPenalty: number;
    snaps: number;
    level: number;
    upgradeCost: number | null;
    springSides?: number;
    springSinceLast?: number;
  };
}

export interface TeleporterPanelInfo {
  receiverId: number | null;
  smartRouting: boolean;
  smartCost: number;
  teleports: number;
  /** Per-vehicle-type receiver overrides (enemy type -> receiver structure id). */
  rules: Record<string, number>;
  receivers: Array<{ id: number; x: number; y: number; distance: number; label: string }>;
  enemyTypes: Array<{ type: string; name: string }>;
}

export interface ReceiverPanelInfo {
  /** Teleporters that can deliver here (default link or smart rule). */
  linkedTeleporters: number;
  smartLinks: number;
  accessible: boolean;
}

export interface MinerPanelInfo {
  level: number;
  maxLevel: number;
  /** Prestige tier 0..MINER_MAX_PRESTIGE. */
  prestige: number;
  maxPrestige: number;
  /** Current credits per second at the current wave (includes prestige and wave scaling). */
  rate: number;
  /** Base rate before wave scaling at the current level/prestige. */
  baseRate: number;
  nextRate: number | null;
  upgradeCost: number | null;
  /** Cost to reset level and promote to the next prestige tier (null unless max level and below prestige cap). */
  prestigeCost: number | null;
  /** Yield after promoting to the next prestige tier at level 0 and the current wave. */
  nextPrestigeRate: number | null;
  /** Current wave economy multiplier applied to miner yield. */
  waveMultiplier: number;
  /** Prestige multiplier at the current tier. */
  prestigeMultiplier: number;
  extracted: number;
  depositName: string;
  aggroRange: number;
  /** Enemies currently within the targeting radius. */
  threatsNear: number;
}

export interface MissileTargetInfo {
  ownerName: string;
  teamName: string | null;
  defenderSamLevel: number;
  defenderInterceptors: number;
  attackerSiloLevel: number;
  attackerMissiles: number;
  damagePerHit: number;
  canStrike: boolean;
  reason?: string;
}

export interface MissileCommandInfo {
  enabled: boolean;
  siloLevel: number;
  siloMaxLevel: number;
  siloUpgradeCost: number | null;
  missiles: number;
  missileCap: number;
  missileRegenSeconds: number;
  samLevel: number;
  samMaxLevel: number;
  samUpgradeCost: number | null;
  interceptors: number;
  interceptorCap: number;
  samRegenSeconds: number;
  damagePerHit: number;
}

export interface DepositPanelInfo {
  id: string;
  resource: ResourceType;
  resourceName: string;
  colorCss: string;
  colorHex: number;
  quantity: number;
  cells: number;
  biomeName: string;
  starter: boolean;
  status: string;
  requirements: string;
  note: string;
  x: number;
  y: number;
}

export interface ObstaclePanelInfo {
  id: string;
  name: string;
  kind: string;
  biomeName: string;
  cells: number;
  destructible: boolean;
  hp: number;
  maxHp: number;
  armour: number;
  description: string;
  note: string;
  x: number;
  y: number;
}

export interface TurretSummary {
  id: number;
  weaponId: WeaponId;
  weaponName: string;
  frameId: FrameId;
  frameName: string;
  upgrades: { damage: number; rate: number; range: number };
  totalCost: number;
  damageDealt: number;
  waveDamage: number;
  lastWaveDamage: number;
  kills: number;
  shotsFired: number;
  shotsHit: number;
  accuracy: number | null;
  warning: TowerWarning | null;
}

export interface CombatSnapshot {
  waveActive: boolean;
  damage: number;
  kills: number;
  enemiesRemaining: number;
  bySource: Record<string, number>;
  byEnemyType: Record<string, number>;
  towers: TurretSummary[];
  mostEffective: TurretSummary | null;
  struggling: TurretSummary[];
  hasWaveData: boolean;
}

export interface DeployDepositInfo {
  id: string;
  resource: ResourceType;
  name: string;
  colorCss: string;
  distance: number;
  quantity: number;
  cells: number;
}

export interface DeployInfo {
  active: boolean;
  candidate: { x: number; y: number; valid: boolean; reason?: string; buildableNear: number } | null;
  zoneRadius: number;
  revealRadius: number;
  nearbyDeposits: DeployDepositInfo[];
  biomeName: string;
}

export interface ExplorationInfo {
  radius: number;
  tier: number;
  span: number;
  label: string;
  /** Credits needed for the next paid survey ring. */
  cost: number;
  affordable: boolean;
}

export interface SummaryInfo {
  victory: boolean;
  rules: GameRules;
  stats: SimStats;
  waveHistory: WaveRecord[];
  baseHp: number;
  credits: number;
  wavesCleared: number;
  totalWaves: number;
}

/** A registered non-core tower weapon offered in the Build panel. */
export interface ModTowerOption {
  id: string;
  name: string;
  description: string;
  cost: number;
  family: string;
  tags: string[];
  config: TurretConfig;
  origin: 'community' | 'custom';
}

export interface Snapshot {
  revision: number;
  startingCredits: number;
  credits: number;
  turretCount: number;
  wallCount: number;
  upgradesBought: number;
  turrets: TurretSummary[];
  baseHp: number;
  baseMaxHp: number;
  wave: number;
  totalWaves: number;
  waveActive: boolean;
  waveRemaining: number;
  enemiesAlive: number;
  status: SimStatus;
  rules: GameRules;
  paused: boolean;
  speed: number;
  /** True when waves auto-start after each intermission; toggled from the wave dock. */
  autoWaves: boolean;
  /** Seconds until the next automatic wave launch (0 when inactive or a wave is live). */
  autoWaveIn: number;
  buildTool: BuildTool | null;
  /** True when placement uses the touch move-then-confirm flow (X / tick buttons). */
  touchMode: boolean;
  towerDraft: TurretConfig;
  towerDraftStats: TurretStats;
  towerDraftCost: number;
  /** Current price multiplier for new tower-type structures (rises as towers are built). */
  towerCostMult: number;
  /** Community/custom towers registered through the content managers and offered for placement. */
  modTowers: ModTowerOption[];
  hover: { x: number; y: number; valid: boolean; reason?: string; cost: number; remove?: boolean } | null;
  selection: Selection | null;
  selectedEnemy: EnemyPanelInfo | null;
  selectedStructure: StructurePanelInfo | null;
  selectedDeposit: DepositPanelInfo | null;
  selectedObstacle: ObstaclePanelInfo | null;
  focus: { enemyId: number; name: string; componentId: string | null; componentName: string | null; mode: 'priority' | 'exclusive' } | null;
  exploration: ExplorationInfo;
  deploy: DeployInfo;
  repairBaseCost: number;
  canRepairBase: boolean;
  aircraftEnabled: boolean;
  hasAirbase: boolean;
  aircraftCount: number;
  aircraftCapacity: number;
  aircraftCost: number;
  teleporterCount: number;
  teleporterMax: number;
  nextTeleporterCost: number;
  receiverCount: number;
  receiverCost: number;
  preview: WavePreview;
  waveEnemyCount: number;
  toasts: ToastItem[];
  modal: ModalKind;
  summary: SummaryInfo | null;
  stats: SimStats;
  waveHistory: WaveRecord[];
  audioEnabled: boolean;
  damageNumbersEnabled: boolean;
  baseFlash: number;
  waveFlash: number;
  policyOptions: typeof POLICY_OPTIONS;
  sellRefundPct: number;
  wallCost: number;
  combat: CombatSnapshot;
  /** Tower makeup percentages and enemy anti-glow exposure for the analysis modal. */
  analysis: CombatAnalysis;
  /** Research lock status for every gated placement feature (weapons, ammo, traps, defences, support). */
  features: Record<string, FeatureLockStatus>;
  /** PvP / Team-vs-Team missile silo and SAM command state for the acting player. */
  missileCommand: MissileCommandInfo;
  /** Per-run Field Research points/nodes for the acting player (reset every new game). */
  fieldResearch: { points: number; nodes: string[] };
  /** Ammunition types temporarily trialed this game for the acting player. */
  trialAmmo: string[];
  /** True in PvP / Team vs Team matches (drives versus proposals and strategic UI). */
  versusMode: boolean;
  blackholePreview: BlackholePreviewInfo | null;
  /** Network session info when playing as a multiplayer client; null for local play. */
  connection: ConnectionInfo | null;
}

export interface SessionCallbacks {
  onExit: () => void;
  onRestart: (rules: GameRules, seed: number) => void;
}

interface PointerRec {
  x: number;
  y: number;
  startX: number;
  startY: number;
  button: number;
  type: string;
}

interface ToastRecord extends ToastItem {
  expires: number;
}

const DEFAULT_CONFIG: TurretConfig = { frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' };
const TOWER_FRAMES: FrameId[] = ['sentry', 'bastion', 'aegis'];
const TOWER_WEAPONS: WeaponId[] = [
  'autocannon',
  'railcannon',
  'pulse_laser',
  'plasma_mortar',
  'flamethrower',
  'cryo_emitter',
  'saw_blades',
  'tesla_coil',
  'rocket_battery',
  'ray_gun',
  'tornado_tower',
  'lava_coater',
];
/** Ground-only fallback loadout used when the aircraft system is disabled (air-capable turrets are hidden). */
const GROUND_DRAFT_WEAPON: WeaponId = 'flamethrower';
const TOWER_MODIFIERS: ModifierId[] = ['none', 'incendiary', 'cryo'];
const POLICIES: Policy[] = ['closest', 'strongest', 'weakest', 'fastest', 'siege_first'];

/** Light haptic tick on devices that support the Vibration API (Android Chrome, etc.). */
function haptic(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    // Haptics are a progressive enhancement only.
  }
}

/** Builds the list of registered non-core tower weapons for the Build panel. */
function collectModTowers(existingTowerCount = 0): ModTowerOption[] {
  const out: ModTowerOption[] = [];
  for (const rec of coreRegistry.towers.recordsOfKind('weapon')) {
    if (rec.origin === 'core') continue;
    const weapon = WEAPONS[rec.id];
    if (!weapon) continue;
    const rawPolicy = (rec.def as { defaultPolicy?: unknown }).defaultPolicy;
    const policy: Policy = typeof rawPolicy === 'string' && (POLICIES as string[]).includes(rawPolicy) ? (rawPolicy as Policy) : 'closest';
    const config: TurretConfig = { frameId: 'sentry', weaponId: rec.id, modifierId: 'none', policy };
    out.push({
      id: rec.id,
      name: weapon.name,
      description: weapon.description ?? '',
      cost: turretCost(config, existingTowerCount),
      family: weapon.family,
      tags: [rec.origin === 'custom' ? 'Custom' : 'Community', weapon.family],
      config,
      origin: rec.origin === 'custom' ? 'custom' : 'community',
    });
  }
  return out;
}

const mobileLayout = (): boolean => window.innerWidth < 900;
const AUTO_WAVE_STORAGE_KEY = 'frontier-autoplay-v1';
/** Intermission grace period before autoplay launches the next wave. */
const AUTO_WAVE_DELAY = 3.5;

/** True on phones/tablets with a touch-first pointer (Playwright mobile and real devices). */
const isCoarsePointer = (): boolean => {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

function accuracyLabel(shotsFired: number, shotsHit: number): number | null {
  if (shotsFired <= 0) return null;
  return Math.max(0, Math.min(1, shotsHit / shotsFired));
}

export class GameSession {
  readonly sim: Simulation;
  /** Game controller boundary: local authority in solo play, remote client in multiplayer. */
  readonly controller: GameController;
  readonly renderer: Renderer;
  readonly audio: AudioFx;
  private callbacks: SessionCallbacks;
  private unsubscribeController: () => void = () => undefined;
  private remoteCameraReady = false;
  private lastConnectionStatus: ConnectionInfo['status'] | null = null;
  private lastConnectionError: string | undefined;
  private lastConnectionMeta = '';

  paused = false;
  speed = 1;
  /** Autoplay preference: automatically start the next wave after a short intermission. */
  autoWaves = false;
  private autoWaveIn = 0;
  modal: ModalKind = 'none';
  selection: Selection | null = null;
  buildTool: BuildTool | null = null;
  towerDraft: TurretConfig = { ...DEFAULT_CONFIG };
  summary: SummaryInfo | null = null;
  damageNumbersEnabled = true;
  private toasts: ToastRecord[] = [];
  private toastSeq = 1;
  private baseFlash = 0;
  private waveFlash = 0;
  private revision = 0;
  private listeners = new Set<(s: Snapshot) => void>();
  private lastEmit = 0;

  private deployAnchor: { x: number; y: number } = { x: -2, y: -2 };
  private hoverCell: { x: number; y: number } | null = null;
  private ghost: GhostInfo | null = null;
  private hoverInfo: Snapshot['hover'] = null;
  private hoverWarningId: number | null = null;
  private lastPointer = { x: 0, y: 0 };
  private hasLastPointer = false;

  private pointers = new Map<number, PointerRec>();
  private pinch: { dist: number; midX: number; midY: number } | null = null;
  private panning = false;
  /** Touch/pen gesture flags: dragging the deployment preview or a ghost tower. */
  private ghostConfirmMode = isCoarsePointer();
  private deployDragging = false;
  private draggingGhost = false;
  private ghostDragMoved = false;
  private ghostDragOffset = { x: 0, y: 0 };
  private ghostDragStart = { x: 0, y: 0 };
  private paintingWalls = false;
  private lastPaintCell = '';
  private suppressTap = false;
  private keysDown = new Set<string>();
  private lastDeny = { text: '', at: 0 };

  /** Lifelong profile sync: cumulative sim counters are folded into localStorage every few seconds. */
  private lifetimeBaseline = { damageDealt: 0, creditsEarned: 0, timePlayed: 0 };
  private lastLifetimeSync = typeof performance !== 'undefined' ? performance.now() : 0;

  private scriptRuntime: ScriptRuntime | null = null;

  private raf = 0;
  private lastFrame = 0;
  private accumulator = 0;
  private prewarmQueue: Array<{ cx: number; cy: number }> | null = null;
  private prewarmCursor = 0;
  private disposed = false;
  private finalized = false;
  private lastSelectionSig = '';
  private frameRateLimit: FrameRateLimit = 0;
  private nextFrameAt = 0;
  private unsubscribeSettings: () => void = () => {};
  private readonly sessionId = `match-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  private eventBatchSeq = 0;
  private unsubscribeProgression: () => void = () => {};
  private lastProgressionRevision = 0;
  private lastPlayerLevel = 1;
  private lastPlayerXp = 0;
  private lastUnlockedResearch: string[] = [];
  private seenAchievements = new Set<string>();

  private boundHandlers: {
    down: (e: PointerEvent) => void;
    move: (e: PointerEvent) => void;
    up: (e: PointerEvent) => void;
    cancel: (e: PointerEvent) => void;
    leave: (e: PointerEvent) => void;
    wheel: (e: WheelEvent) => void;
    context: (e: Event) => void;
    keydown: (e: KeyboardEvent) => void;
    keyup: (e: KeyboardEvent) => void;
    blur: () => void;
    visibility: () => void;
  };

  constructor(container: HTMLElement, rules: GameRules, audio: AudioFx, callbacks: SessionCallbacks, save?: SaveGame | null, network?: NetworkOptions) {
    const effectiveRules = save ? save.rules : rules;
    // All gameplay actions flow through the controller. Solo play uses the local authority;
    // multiplayer clients connect to a server and render what it sends down.
    this.controller = network
      ? createRemoteController({ rules: effectiveRules, network })
      : createLocalController(effectiveRules, save);
    this.sim = this.controller.sim;
    // Local play gates construction by the persistent profile's research unlocks.
    // Multiplayer servers receive each player's unlocked stages through the player card instead.
    if (this.controller.local) this.sim.setPlayerResearchStages(null, getPlayerProfile().unlockedResearch);
    this.unsubscribeController = this.controller.subscribe(() => this.handleControllerUpdate());
    this.controller.setRejectHandler((_action, result) => this.deny(result.reason ?? 'Server rejected the action'));
    this.lifetimeBaseline = { damageDealt: this.sim.stats.damageDealt, creditsEarned: this.sim.stats.creditsEarned, timePlayed: this.sim.stats.timePlayed };
    this.audio = audio;
    this.callbacks = callbacks;
    const initialSettings = getSettings();
    this.renderer = new Renderer(container, initialSettings);
    this.damageNumbersEnabled = initialSettings.damageNumbers;
    this.frameRateLimit = initialSettings.frameRateLimit;
    this.controller.setMaxActiveEnemies(initialSettings.maxActiveEnemies);
    this.renderer.setDamageNumbers(this.damageNumbersEnabled);
    this.unsubscribeSettings = subscribeSettings(() => this.applySettings(getSettings()));
    try {
      this.autoWaves = localStorage.getItem(AUTO_WAVE_STORAGE_KEY) === '1';
    } catch {
      this.autoWaves = false;
    }

    if (save?.camera) {
      this.renderer.setCameraState(save.camera.x, save.camera.y, save.camera.zoom);
    } else if (this.sim.deploying) {
      const defaultAnchor = this.sim.findValidBaseAnchor(-2, -2);
      this.deployAnchor = defaultAnchor ?? { x: -2, y: -2 };
      const deployZoom = mobileLayout() ? 0.5 : 0.78;
      // Frame the base preview in the clear strip above the mobile deployment sheet.
      this.renderer.setCameraState(0, mobileLayout() ? -8.5 : -3.2, deployZoom);
    } else {
      const base = this.sim.getBase();
      this.renderer.setCameraState(base.x + base.w / 2, base.y + base.h / 2, mobileLayout() ? 1.12 : 1);
    }

    this.boundHandlers = {
      down: (e) => this.onPointerDown(e),
      move: (e) => this.onPointerMove(e),
      up: (e) => this.onPointerUp(e, 'pointerup'),
      cancel: (e) => this.onPointerUp(e, 'pointercancel'),
      leave: (e) => this.onPointerLeave(e),
      wheel: (e) => this.onWheel(e),
      context: (e) => e.preventDefault(),
      keydown: (e) => this.onKeyDown(e),
      keyup: (e) => this.onKeyUp(e),
      blur: () => this.keysDown.clear(),
      visibility: () => {
        if (document.hidden && this.sim.status === 'playing' && !this.sim.deploying && this.modal === 'none') this.paused = true;
      },
    };
    const c = this.renderer.canvas;
    c.addEventListener('pointerdown', this.boundHandlers.down);
    c.addEventListener('pointermove', this.boundHandlers.move);
    c.addEventListener('pointerup', this.boundHandlers.up);
    c.addEventListener('pointercancel', this.boundHandlers.cancel);
    c.addEventListener('pointerleave', this.boundHandlers.leave);
    c.addEventListener('wheel', this.boundHandlers.wheel, { passive: false });
    c.addEventListener('contextmenu', this.boundHandlers.context);
    window.addEventListener('keydown', this.boundHandlers.keydown);
    window.addEventListener('keyup', this.boundHandlers.keyup);
    window.addEventListener('blur', this.boundHandlers.blur);
    document.addEventListener('visibilitychange', this.boundHandlers.visibility);

    this.initScriptRuntime();
    this.lastProgressionRevision = getProgressionRevision();
    const initialProfile = getPlayerProfile();
    this.lastPlayerLevel = initialProfile.level;
    this.lastPlayerXp = initialProfile.totalExperienceEarned;
    this.lastUnlockedResearch = [...initialProfile.unlockedResearch];
    this.seenAchievements = new Set(initialProfile.achievements.map((a) => a.id));
    this.unsubscribeProgression = subscribeProgression(() => this.forwardProgressionEvents());
    void this.loadModEntityTextures();

    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // -------------------------------------------------------------------------
  // Subscription / lifecycle
  // -------------------------------------------------------------------------

  subscribe(fn: (s: Snapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.buildSnapshot());
    return () => this.listeners.delete(fn);
  }

  /**
   * Time-sliced terrain pre-generation used while the briefing/loading screen is up
   * (5s local, 8s multiplayer) so first gameplay frames don't stall generating chunks.
   */
  prewarmStep(maxChunks = 2): boolean {
    if (!this.prewarmQueue) {
      const world = this.sim.world;
      const rects: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
      const territories = this.sim.modeState?.territories ?? [];
      if (territories.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const t of territories) {
          minX = Math.min(minX, t.x0);
          minY = Math.min(minY, t.y0);
          maxX = Math.max(maxX, t.x1);
          maxY = Math.max(maxY, t.y1);
        }
        rects.push({ x0: minX - 4, y0: minY - 4, x1: maxX + 4, y1: maxY + 4 });
      } else {
        const base = this.sim.localBase();
        const cx = base ? base.x + base.w / 2 : world.exploreCenterX;
        const cy = base ? base.y + base.h / 2 : world.exploreCenterY;
        const r = world.deploying ? DEPLOY_REVEAL_RADIUS : Math.min(world.exploreRadius, 64);
        rects.push({ x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r });
      }
      const seen = new Set<string>();
      const queue: Array<{ cx: number; cy: number }> = [];
      for (const rect of rects) {
        const c0x = Math.floor(rect.x0 / CHUNK_SIZE);
        const c1x = Math.floor(rect.x1 / CHUNK_SIZE);
        const c0y = Math.floor(rect.y0 / CHUNK_SIZE);
        const c1y = Math.floor(rect.y1 / CHUNK_SIZE);
        for (let cy = c0y; cy <= c1y; cy++) {
          for (let cx = c0x; cx <= c1x; cx++) {
            const key = `${cx},${cy}`;
            if (seen.has(key)) continue;
            seen.add(key);
            queue.push({ cx, cy });
          }
        }
      }
      this.prewarmQueue = queue;
      this.prewarmCursor = 0;
    }
    let budget = Math.max(1, Math.floor(maxChunks));
    while (budget-- > 0 && this.prewarmCursor < this.prewarmQueue.length) {
      const { cx, cy } = this.prewarmQueue[this.prewarmCursor++];
      this.sim.world.getChunk(cx, cy);
    }
    return this.prewarmCursor < this.prewarmQueue.length;
  }

  /** Single funnel for every player action (local apply or network intent). */
  private act(action: PlayerAction): ActionResult {
    return this.controller.dispatch(action);
  }

  private resetMultiplayerRound(): void {
    // A rematch / return-to-lobby starts a fresh shared round; clear the finished-match summary state.
    this.finalized = false;
    this.summary = null;
    this.modal = 'none';
    this.selection = null;
    this.buildTool = null;
    this.ghost = null;
    this.hoverInfo = null;
    this.hoverWarningId = null;
    this.pointers.clear();
    this.pinch = null;
    this.paintingWalls = false;
    this.paused = false;
    this.accumulator = 0;
    this.remoteCameraReady = false;
    this.lastSelectionSig = '';
  }

  private handleControllerUpdate(): void {
    const conn = this.controller.connection();
    let metaChanged = false;
    let forceEmit = false;
    if (!this.controller.local && this.finalized && (conn?.phase === 'lobby' || this.sim.status === 'playing')) {
      this.resetMultiplayerRound();
      forceEmit = true;
    }
    if (conn) {
      const prevError = this.lastConnectionError;
      if (conn.status !== this.lastConnectionStatus || conn.error !== prevError) {
        const prev = this.lastConnectionStatus;
        this.lastConnectionStatus = conn.status;
        this.lastConnectionError = conn.error;
        if (conn.status === 'connected') {
          if (prev === 'connecting') {
            this.pushToast(`Connected to room ${conn.roomId}`, 'good');
          } else if (prev === 'reconnecting' || prev === 'disconnected' || prev === 'error') {
            this.pushToast(`Reconnected to room ${conn.roomId}`, 'good');
          }
          if (conn.error && conn.error !== prevError) {
            // Server rejected a lobby/speed/gameplay request (for example a missing permission).
            this.pushToast(conn.error, 'bad');
          }
        } else if (conn.status === 'reconnecting') {
          // Only announce the drop once; the overlay shows the live attempt number.
          if (prev !== 'reconnecting') this.pushToast(conn.error ?? 'Connection lost — reconnecting…', 'bad');
        } else if ((conn.status === 'error' || conn.status === 'disconnected') && conn.error) {
          this.pushToast(conn.error, 'bad');
        }
      }
      const meta = [
        conn.status,
        conn.phase,
        conn.speed,
        conn.playerId,
        conn.roomId,
        conn.lobby?.phase ?? '',
        conn.lobby?.settings.revision ?? -1,
        conn.lobby?.players.length ?? 0,
        conn.lobby?.players.filter((p) => p.online === false).length ?? 0,
        conn.lobby?.chat.length ?? 0,
        conn.error ?? '',
        conn.errorCode ?? '',
        conn.reconnectAttempt ?? 0,
        conn.autoWaves ? 'auto:1' : 'auto:0',
        conn.paused ? 'paused' : 'running',
        conn.controlRequest ? `${conn.controlRequest.id}:${conn.controlRequest.kind}:${conn.controlRequest.speed ?? ''}` : 'no-req',
        String(Math.ceil(conn.controlCooldownMs / 1000)),
        JSON.stringify(conn.permissions),
      ].join('|');
      if (meta !== this.lastConnectionMeta) {
        this.lastConnectionMeta = meta;
        metaChanged = true;
      }
    }
    if (this.controller.mode === 'client' && !this.remoteCameraReady && !this.sim.deploying) {
      const base = this.sim.localBase() ?? this.sim.structures.get(this.sim.baseId);
      if (base && base.kind === 'base') {
        this.remoteCameraReady = true;
        this.renderer.setCameraState(base.x + base.w / 2, base.y + base.h / 2, mobileLayout() ? 1.12 : 1);
      }
    }
    // Authoritative snapshots arrive at 30 Hz; only rebuild React state for them at ~10 Hz.
    // Lobby/permission/phase/speed changes and server events still update immediately.
    if (metaChanged || forceEmit || !conn || conn.phase !== 'playing' || performance.now() - this.lastEmit >= 95) this.emit();
  }


  private emit(): void {
    this.lastEmit = performance.now();
    this.revision++;
    if (this.listeners.size === 0) return;
    const snap = this.buildSnapshot();
    for (const fn of this.listeners) fn(snap);
  }

  private emitNow(): void {
    this.emit();
  }

  /** Pushes central settings into the renderer, simulation and frame limiter. */
  private applySettings(settings: GameSettings): void {
    this.renderer.applySettings(settings);
    this.controller.setMaxActiveEnemies(settings.maxActiveEnemies);
    if (this.frameRateLimit !== settings.frameRateLimit) this.nextFrameAt = 0;
    this.frameRateLimit = settings.frameRateLimit;
    if (this.damageNumbersEnabled !== settings.damageNumbers) {
      this.damageNumbersEnabled = settings.damageNumbers;
      this.renderer.setDamageNumbers(this.damageNumbersEnabled);
    }
    if (this.audio.enabled !== settings.sound) this.audio.enabled = settings.sound;
  }

  private frame = (now: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    // Frame rate limit: skip this display frame without advancing simulation time.
    const gate = nextFrameSchedule(now, this.nextFrameAt, this.frameRateLimit);
    this.nextFrameAt = gate.nextFrameAt;
    if (!gate.allow) return;
    const rawDt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = Math.max(0, Math.min(0.1, rawDt));

    this.handleCameraKeys(dt);

    if (this.controller.local && this.sim.status === 'playing' && !this.sim.deploying && !this.isPaused()) {
      this.accumulator += dt * this.speed;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 12) {
        this.controller.advance(FIXED_DT);
        this.accumulator -= FIXED_DT;
        steps++;
        if (this.sim.status !== 'playing') break;
      }
      if (steps >= 12) this.accumulator = 0;
    }
    if (!this.controller.local) this.controller.advance(dt);
    this.updateAutoWave(dt);

    const events = this.controller.drainEvents();
    if (events.length > 0) this.processEvents(events);
    if (now - this.lastLifetimeSync >= 4000) {
      this.lastLifetimeSync = now;
      this.syncLifetimeTotals();
    }
    if (events.some((ev) => ev.type === 'waveClear' || ev.type === 'gameOver')) this.syncLifetimeTotals(true);

    if (this.sim.status !== 'playing' && !this.finalized) this.finalizeGameOver();

    this.validateSelectionState();
    this.recomputeGhost();

    const renderState: RenderState = {
      ghost: this.modal === 'none' ? this.ghost : null,
      selection: this.selection as RenderSelection | null,
      focus: this.sim.focus,
      warningHoverId: this.hoverWarningId,
    };
    this.renderer.render(this.sim, renderState, dt, now / 1000, this.sim.status);

    const dirty = this.sim.status !== 'playing' || events.length > 0;
    // Mobile HUD refreshes a little less often to keep React off the frame budget on phones.
    const emitEvery = mobileLayout() ? 160 : 110;
    if (dirty || now - this.lastEmit > emitEvery) this.emit();
  };

  destroy(): void {
    if (this.disposed) return;
    this.syncLifetimeTotals(true);
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unsubscribeController();
    this.controller.dispose();
    const c = this.renderer.canvas;
    c.removeEventListener('pointerdown', this.boundHandlers.down);
    c.removeEventListener('pointermove', this.boundHandlers.move);
    c.removeEventListener('pointerup', this.boundHandlers.up);
    c.removeEventListener('pointercancel', this.boundHandlers.cancel);
    c.removeEventListener('pointerleave', this.boundHandlers.leave);
    c.removeEventListener('wheel', this.boundHandlers.wheel);
    c.removeEventListener('contextmenu', this.boundHandlers.context);
    window.removeEventListener('keydown', this.boundHandlers.keydown);
    window.removeEventListener('keyup', this.boundHandlers.keyup);
    window.removeEventListener('blur', this.boundHandlers.blur);
    document.removeEventListener('visibilitychange', this.boundHandlers.visibility);
    this.unsubscribeSettings();
    this.unsubscribeProgression();
    this.scriptRuntime?.dispose();
    this.scriptRuntime = null;
    this.renderer.dispose();
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------
  // Mod script host
  // -------------------------------------------------------------------------

  /** Applies custom texture/icon overrides declared by registered non-core entities. */
  private async loadModEntityTextures(): Promise<void> {
    try {
      const manager = getModManager();
      if (manager.listInstalled().length === 0) return;
      for (const rec of coreRegistry.allRecords()) {
        if (rec.origin === 'core' || !rec.sourceId) continue;
        const assetPath = rec.assets.texture ?? rec.assets.icon;
        if (!assetPath) continue;
        const kind: EntityTextureKind | null =
          rec.domain === 'enemies'
            ? 'enemy'
            : rec.domain === 'traps'
              ? 'trap'
              : rec.domain === 'towers'
                ? rec.kind === 'frame'
                  ? 'turretBase'
                  : rec.kind === 'weapon'
                    ? 'turretHead'
                    : null
                : null;
        if (!kind) continue;
        const resolved = await manager.assetResolver.resolve(rec.sourceId, assetPath);
        if (!resolved?.objectUrl) continue;
        try {
          await this.renderer.loadEntityTexture(kind, rec.id, resolved.objectUrl);
        } catch {
          // Invalid image data: keep the procedural texture fallback.
        }
      }
    } catch (err) {
      console.warn('[FRONTIER] Custom entity textures could not be loaded:', err);
    }
  }

  private initScriptRuntime(): void {
    // Mod scripts execute only on the authoritative local instance; network clients render server state.
    if (!this.controller.local) return;
    try {
      const manager = getModManager();
      const withScripts = manager.listInstalled().filter((m) => m.scripts.length > 0);
      if (withScripts.length === 0) return;
      const runtime = new ScriptRuntime({ host: this.createScriptHost(), diagnostics: manager.diagnostics });
      for (const mod of withScripts) {
        const scripts = mod.scripts
          .map((s) => {
            const bytes = mod.packageFiles[s.path];
            if (!bytes) {
              manager.diagnostics.error('script_load', `Script "${s.path}" is missing from the cached package; reinstall the mod to restore it`, { modId: mod.manifest.id, file: s.path });
              return null;
            }
            return { path: s.path, name: s.name, permissions: s.permissions, code: utf8Decode(bytes) };
          })
          .filter((s): s is { path: string; name: string | undefined; permissions: typeof mod.scripts[number]['permissions']; code: string } => s !== null);
        if (scripts.length > 0) runtime.loadMod(mod.manifest.id, scripts);
      }
      this.scriptRuntime = runtime;
      runtime.dispatchEvent('game:start', { wave: this.sim.wave, credits: this.sim.credits, rules: this.sim.rules as unknown as Record<string, unknown> });
    } catch (err) {
      console.warn('[FRONTIER] Mod scripts could not be initialised:', err);
    }
  }

  private createScriptHost(): ScriptHost {
    return {
      getSnapshot: () => ({
        credits: this.sim.credits,
        wave: this.sim.wave,
        waveActive: this.sim.waveActive,
        status: this.sim.status,
        time: this.sim.time,
        enemies: this.sim.enemies.size,
        towers: Array.from(this.sim.structures.values()).filter((s) => s.kind === 'turret').length,
        research: coreRegistry.research.techs().map((t) => t.id),
      }),
      damageEnemy: (enemyId, amount, options) => this.sim.scriptDamageEnemy(enemyId, amount, { armorPen: options?.armorPen, source: options?.source }),
      applyEnemyEffect: (enemyId, effect, value, duration) => this.sim.scriptApplyEnemyEffect(enemyId, effect, value, duration),
      addCredits: (amount) => {
        this.sim.credits += amount;
        this.sim.stats.creditsEarned += amount;
        return { ok: true };
      },
      spendCredits: (amount) => {
        if (this.sim.credits < amount) return { ok: false, reason: 'Insufficient credits' };
        this.sim.credits -= amount;
        this.sim.stats.creditsSpent += amount;
        return { ok: true };
      },
      isResearchUnlocked: (techId) => {
        const id = techId.includes(':') ? techId : `core:${techId}`;
        return getPlayerProfile().unlockedResearch.includes(id);
      },
      unlockResearch: (techId) => {
        const id = techId.includes(':') ? techId : `core:${techId}`;
        const res = researchManager.unlock(id, 'mod-script');
        return res.ok ? { ok: true } : { ok: false, reason: res.reason ?? 'Research could not be unlocked' };
      },
      getPlayerInfo: () => getPublicPlayerInfo(),
      spawnEnemy: (enemyId, options) => this.sim.scriptSpawnEnemy(enemyId, { x: options?.x, y: options?.y }),
    };
  }

  /** Dispatches progression lifecycle events to installed mod scripts. */
  private forwardProgressionEvents(): void {
    const rev = getProgressionRevision();
    if (rev === this.lastProgressionRevision) return;
    this.lastProgressionRevision = rev;
    const runtime = this.scriptRuntime;
    const profile = getPlayerProfile();
    if (!runtime) {
      if (this.controller.local) this.sim.setPlayerResearchStages(null, profile.unlockedResearch);
      this.lastPlayerLevel = profile.level;
      this.lastPlayerXp = profile.totalExperienceEarned;
      this.lastUnlockedResearch = [...profile.unlockedResearch];
      this.seenAchievements = new Set(profile.achievements.map((a) => a.id));
      return;
    }
    if (this.controller.local) this.sim.setPlayerResearchStages(null, profile.unlockedResearch);
    // Level-up feedback is centralised here so rewards from any source notify the player once.
    if (profile.level > this.lastPlayerLevel) {
      const gained = researchPointsEarnedForLevels(profile.level) - researchPointsEarnedForLevels(this.lastPlayerLevel);
      runtime.dispatchEvent('player:level-up', {
        fromLevel: this.lastPlayerLevel,
        toLevel: profile.level,
        researchPoints: gained,
        level: profile.level,
        researchPointsAvailable: profile.researchPoints,
      });
      this.pushToast(
        `LEVEL UP — Level ${this.lastPlayerLevel} → ${profile.level} · +${gained} research point${gained === 1 ? '' : 's'} earned`,
        'good',
      );
    }
    if (profile.totalExperienceEarned > this.lastPlayerXp) {
      runtime.dispatchEvent('player:experience', {
        gained: profile.totalExperienceEarned - this.lastPlayerXp,
        totalExperience: profile.totalExperienceEarned,
        level: profile.level,
      });
    }
    for (const id of profile.unlockedResearch) {
      if (!this.lastUnlockedResearch.includes(id)) runtime.dispatchEvent('research:unlocked', { researchId: id });
    }
    for (const achievement of profile.achievements) {
      if (!this.seenAchievements.has(achievement.id)) runtime.dispatchEvent('player:achievement', { achievementId: achievement.id });
    }
    this.lastPlayerLevel = profile.level;
    this.lastPlayerXp = profile.totalExperienceEarned;
    this.lastUnlockedResearch = [...profile.unlockedResearch];
    this.seenAchievements = new Set(profile.achievements.map((a) => a.id));
  }

  private forwardEventsToScripts(events: SimEvent[]): void {
    const runtime = this.scriptRuntime;
    if (!runtime) return;
    for (const ev of events) {
      switch (ev.type) {
        case 'place':
          if (ev.entityId) runtime.dispatchEvent('tower:placed', { ...ev });
          break;
        case 'upgrade':
          if (ev.entityId) runtime.dispatchEvent('tower:upgraded', { ...ev });
          break;
        case 'kill':
          runtime.dispatchEvent('enemy:killed', { ...ev });
          break;
        case 'waveStart':
          runtime.dispatchEvent('wave:start', { wave: ev.wave });
          break;
        case 'waveClear':
          runtime.dispatchEvent('wave:clear', { wave: ev.wave, bonus: ev.bonus });
          break;
        case 'gameOver':
          runtime.dispatchEvent('game:over', { victory: ev.victory });
          break;
        case 'spawn':
          runtime.dispatchEvent('enemy:spawned', { ...ev });
          break;
        default:
          break;
      }
    }
  }

  /** Records custom/community tower lifecycle events through the shared achievement tracker. */
  private recordTowerLifecycle(events: SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'place' && ev.kind === 'turret' && ev.entityId) customTowerTracker.handle({ action: 'placed', towerId: ev.entityId });
      else if (ev.type === 'upgrade' && ev.structureKind === 'turret' && ev.entityId) customTowerTracker.handle({ action: 'upgraded', towerId: ev.entityId });
      else if (ev.type === 'kill' && ev.sourceWeaponId) customTowerTracker.handle({ action: 'kill', towerId: ev.sourceWeaponId });
    }
  }

  isPaused(): boolean {
    return this.paused || this.modal === 'tower' || this.modal === 'menu';
  }

  private handleCameraKeys(dt: number): void {
    if (this.modal !== 'none' || this.keysDown.size === 0) return;
    const dist = 560 * dt;
    let dx = 0;
    let dy = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) dy += dist;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) dy -= dist;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) dx += dist;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) dx -= dist;
    if (dx !== 0 || dy !== 0) {
      this.renderer.panByScreen(dx, dy);
      this.refreshHoverAfterCamera();
    }
  }

  private refreshHoverAfterCamera(): void {
    if (this.hasLastPointer) this.updateHoverAt(this.lastPointer.x, this.lastPointer.y);
  }

  // -------------------------------------------------------------------------
  // Events, toasts, game over
  // -------------------------------------------------------------------------

  /** Folds discrete simulation events into the lifelong profile (kills by type, bosses, waves, wins/losses). */
  private recordLifetimeEvents(events: SimEvent[]): void {
    const batch: LifetimeBatch = {};
    const kills: Partial<Record<EnemyType, number>> = {};
    let maxWave = 0;
    let wavesCleared = 0;
    let bossKills = 0;
    let victories = 0;
    let defeats = 0;
    for (const ev of events) {
      if (ev.type === 'kill') {
        kills[ev.enemyType] = (kills[ev.enemyType] ?? 0) + 1;
        if (ev.boss) bossKills++;
      } else if (ev.type === 'waveStart') {
        maxWave = Math.max(maxWave, ev.wave);
      } else if (ev.type === 'waveClear') {
        wavesCleared++;
        maxWave = Math.max(maxWave, ev.wave);
      } else if (ev.type === 'gameOver') {
        if (ev.victory) victories++;
        else defeats++;
      }
    }
    if (Object.keys(kills).length > 0) batch.kills = kills;
    if (bossKills > 0) batch.bossKills = bossKills;
    if (maxWave > 0) batch.maxWave = maxWave;
    if (wavesCleared > 0) batch.wavesCleared = wavesCleared;
    if (victories > 0) batch.victories = victories;
    if (defeats > 0) batch.defeats = defeats;
    if (Object.keys(batch).length > 0) recordLifetime(batch);
    if (this.sim.stats.kills > 0 || this.sim.stats.wavesCleared > 0 || batch.bossKills || batch.victories) syncProgressionAchievements();
  }

  /** Folds wave-clear/game-over run summaries into seasonal challenge progress and announces completions. */
  private recordChallengeProgress(): void {
    const notices = recordChallengeRun(this.sim.runSummary());
    for (const n of notices) {
      this.pushToast(
        `Challenge complete — ${n.challenge.title}${n.awardedXp > 0 ? ` · +${n.awardedXp} XP` : ''}`,
        'good',
      );
    }
    if (notices.length > 0) this.emitNow();
  }

  /** Awards configured experience for qualifying gameplay events through the central reward service. */
  private awardGameplayExperience(events: SimEvent[]): void {
    this.eventBatchSeq++;
    let combatXp = 0;
    let combatReasons = new Set<string>();
    for (const ev of events) {
      if (ev.type === 'kill') {
        combatXp += ev.boss ? PROGRESSION_CONFIG.rewards.bossDefeat : PROGRESSION_CONFIG.rewards.enemyDefeat;
        combatReasons.add(ev.boss ? 'boss' : 'enemy');
        awardExperience({
          source: 'discovery',
          amount: PROGRESSION_CONFIG.rewards.newEnemyDiscovery,
          reason: `New enemy discovered: ${ev.enemyType}`,
          idempotencyKey: `discover:${ev.enemyType}`,
        });
      } else if (ev.type === 'waveClear') {
        awardExperience({
          source: 'gameplay',
          amount: PROGRESSION_CONFIG.rewards.waveClear,
          reason: `Wave ${ev.wave} completed`,
          idempotencyKey: `${this.sessionId}:wave:${ev.wave}:clear`,
          matchId: this.sessionId,
        });
      } else if (ev.type === 'gameOver') {
        const res = awardExperience({
          source: 'gameplay',
          amount: ev.victory ? PROGRESSION_CONFIG.rewards.matchVictory : PROGRESSION_CONFIG.rewards.matchDefeat,
          reason: ev.victory ? 'Match victory' : 'Match completed',
          idempotencyKey: `${this.sessionId}:game-over`,
          matchId: this.sessionId,
        });
        if (res.ok && res.awarded) this.pushToast(`+${res.awarded} XP · ${ev.victory ? 'Match victory' : 'Match complete'}`, 'good');
      }
    }
    if (combatXp > 0) {
      awardExperience({
        source: 'gameplay',
        amount: combatXp,
        reason: 'Enemy defeats',
        idempotencyKey: `${this.sessionId}:combat:${this.eventBatchSeq}`,
        matchId: this.sessionId,
        metadata: { kinds: Array.from(combatReasons) },
      });
    }
  }

  /** Every few seconds, fold cumulative run totals (damage, earnings, play time) into the profile. */
  private syncLifetimeTotals(force = false): void {
    const s = this.sim.stats;
    const dmg = s.damageDealt - this.lifetimeBaseline.damageDealt;
    const credits = s.creditsEarned - this.lifetimeBaseline.creditsEarned;
    const seconds = s.timePlayed - this.lifetimeBaseline.timePlayed;
    if (dmg < 0 || credits < 0 || seconds < 0) {
      this.lifetimeBaseline = { damageDealt: s.damageDealt, creditsEarned: s.creditsEarned, timePlayed: s.timePlayed };
      return;
    }
    if (!force && dmg < 0.5 && credits < 1 && seconds < 0.5) return;
    if (dmg < 0.01 && credits < 1 && seconds < 0.01) return;
    this.lifetimeBaseline = { damageDealt: s.damageDealt, creditsEarned: s.creditsEarned, timePlayed: s.timePlayed };
    recordLifetime({
      damageDealt: Math.max(0, dmg),
      creditsEarned: Math.max(0, Math.round(credits)),
      playTimeSec: Math.max(0, seconds),
    });
    syncProgressionAchievements();
  }

  private processEvents(events: SimEvent[]): void {
    this.awardGameplayExperience(events);
    this.recordLifetimeEvents(events);
    if (events.some((ev) => ev.type === 'waveClear' || ev.type === 'gameOver')) this.recordChallengeProgress();
    this.forwardEventsToScripts(events);
    this.recordTowerLifecycle(events);
    for (const ev of events) {
      this.renderer.handleEvent(ev);
      switch (ev.type) {
        case 'shot':
          if (ev.family === 'kinetic') this.audio.play('shot_kinetic');
          else if (ev.family === 'laser') this.audio.play('shot_laser');
          else this.audio.play('shot_plasma');
          break;
        case 'impact':
          if (ev.kind === 'plasma' || ev.kind === 'explosion') this.audio.play('explosion');
          break;
        case 'bomb':
        case 'kill':
          this.audio.play('explosion');
          break;
        case 'obstacleHit':
          this.audio.play('wall');
          break;
        case 'obstacleDestroyed':
          this.audio.play('explosion');
          this.pushToast(`${ev.name} cleared — new ground opened`, 'good');
          break;
        case 'baseHit':
          this.baseFlash++;
          haptic(35);
          this.audio.play('alarm');
          break;
        case 'wallHit':
          this.audio.play('wall');
          break;
        case 'wallDestroyed':
          this.audio.play('explosion');
          this.pushToast(`Wall breached by ${ev.by === 'saboteur' ? 'a Null Saboteur' : 'an enemy bomber'}`, 'bad');
          break;
        case 'structureHit':
          this.audio.play('wall');
          break;
        case 'structureDestroyed':
          this.audio.play('explosion');
          this.pushToast(ev.by === 'missile' ? `Missile strike destroyed ${ev.name}` : `Enemy forces destroyed your ${ev.name}`, ev.by === 'missile' ? 'warn' : 'bad');
          break;
        case 'roadwaySnap': {
          this.audio.play(ev.boss ? 'explosion' : 'wall');
          if (ev.boss) {
            this.pushToast(`Vanishing roadway snapped the ${ENEMIES[ev.enemyType].name}!`, 'good');
          }
          break;
        }
        case 'trapTrigger':
          this.audio.play(ev.trapType === 'magnet_mine' ? 'explosion' : 'wall');
          break;
        case 'springLaunch':
          this.audio.play('wall');
          break;
        case 'missileLaunch':
          this.audio.play('shot_plasma');
          break;
        case 'missileIntercept':
          this.audio.play('explosion');
          break;
        case 'missileImpact':
          this.audio.play('explosion');
          break;
        case 'missileUpgrade':
          this.audio.play('upgrade');
          break;
        case 'researchUnlock':
          if (this.isOwnPlayerKey(ev.playerId)) {
            this.audio.play('upgrade');
            this.pushToast(`Permanently researched: ${ev.name}`, 'good');
          }
          break;
        case 'fieldResearchPoint':
          if (this.isOwnPlayerKey(ev.playerId)) {
            this.audio.play('upgrade');
            this.pushToast(`Boss wave cleared — +1 Field Research Point (${ev.total} available this game)`, 'good');
          }
          break;
        case 'fieldResearchUnlock':
          if (this.isOwnPlayerKey(ev.playerId)) {
            this.audio.play('upgrade');
            this.pushToast(`Field research unlocked: ${ev.name} · ${ev.points} Field RP left`, 'good');
          }
          break;
        case 'ammoTrial': {
          if (this.isOwnPlayerKey(ev.playerId)) {
            this.audio.play('upgrade');
            const ammoName = AMMUNITION[ev.ammoId]?.name ?? ev.ammoId;
            this.pushToast(`Ammo trial: ${ammoName} available for this game only · -£${ev.cost}`, 'good');
          }
          break;
        }
        case 'barricadePlace':
          this.audio.play('place');
          break;
        case 'componentDestroyed':
          this.pushToast(`Component destroyed: ${ev.name}`, 'good');
          break;
        case 'spawn':
          if (ev.boss) {
            this.pushToast('SIEGE COLOSSUS inbound — select it to inspect components', 'bad');
            this.audio.play('wave');
          }
          break;
        case 'waveStart':
          this.waveFlash++;
          haptic(18);
          this.audio.play('wave');
          break;
        case 'waveClear':
          haptic([12, 28, 12]);
          this.pushToast(`Wave ${ev.wave} cleared · +£${ev.bonus} bonus`, 'good');
          this.audio.play('upgrade');
          void this.autoSave();
          break;
        case 'explore': {
          const span = this.sim.exploredSpan();
          this.pushToast(`Survey complete — ${span}×${span} cells revealed${ev.cost ? ` · -£${ev.cost}` : ''}`, 'good');
          break;
        }
        case 'basePlaced':
          break;
        case 'focus':
        case 'damage':
        case 'toast':
        default:
          break;
      }
    }
  }

  pushToast(text: string, tone: ToastItem['tone'] = 'info'): void {
    const now = performance.now();
    if ((tone === 'warn' || tone === 'bad') && this.lastDeny.text === text && now - this.lastDeny.at < 900) return;
    if (tone === 'warn' || tone === 'bad') this.lastDeny = { text, at: now };
    const last = this.toasts[this.toasts.length - 1];
    if (last && last.text === text && now - (last.expires - 4200) < 700) {
      last.expires = now + 4200;
      return;
    }
    this.toasts.push({ id: this.toastSeq++, text, tone, expires: now + 4200 });
    if (this.toasts.length > 5) this.toasts.shift();
    this.emitNow();
  }

  private deny(text: string, sound = true): void {
    const now = performance.now();
    if (this.lastDeny.text === text && now - this.lastDeny.at < 900) return;
    this.lastDeny = { text, at: now };
    this.pushToast(text, 'warn');
    haptic(22);
    if (sound) this.audio.play('deny');
  }

  private finalizeGameOver(): void {
    if (this.finalized) return;
    this.finalized = true;
    for (const structure of this.sim.structures.values()) {
      if (structure.kind === 'turret') customTowerTracker.handle({ action: 'match-completed', towerId: structure.config.weaponId });
    }
    const victory = this.sim.status === 'victory';
    this.summary = {
      victory,
      rules: this.sim.rules,
      stats: { ...this.sim.stats, damageBySource: { ...this.sim.stats.damageBySource }, killsByType: { ...this.sim.stats.killsByType } },
      waveHistory: this.sim.waveHistory.map((w) => ({ ...w })),
      baseHp: Math.max(0, Math.round(this.sim.baseHp())),
      credits: Math.round(this.sim.credits),
      wavesCleared: this.sim.stats.wavesCleared,
      totalWaves: this.sim.rules.totalWaves,
    };
    this.modal = 'summary';
    this.buildTool = null;
    this.ghost = null;
    this.paintingWalls = false;
    this.pointers.clear();
    this.pinch = null;
    this.audio.play(victory ? 'victory' : 'defeat');
    void deleteSaveFromDb();
    this.emitNow();
  }

  private validateSelectionState(): void {
    const sel = this.selection;
    if (!sel) {
      this.lastSelectionSig = '';
      return;
    }
    if (sel.kind === 'enemy') {
      const e = this.sim.enemies.get(sel.id);
      if (!e || !e.alive) {
        this.selection = null;
        this.lastSelectionSig = '';
        return;
      }
      if (sel.componentId) {
        const c = e.boss?.components.find((x) => x.id === sel.componentId);
        if (!c || c.destroyed) sel.componentId = null;
      }
      const sig = `${sel.id}:${sel.componentId ?? ''}:${e.hp.toFixed(0)}:${this.sim.focus?.enemyId ?? ''}:${this.sim.focus?.componentId ?? ''}:${this.sim.focus?.mode ?? ''}`;
      if (sig !== this.lastSelectionSig) this.lastSelectionSig = sig;
    } else if (sel.kind === 'structure') {
      if (!this.sim.structures.has(sel.id)) this.selection = null;
    } else if (sel.kind === 'obstacle') {
      if (!this.sim.world.obstacles.has(sel.id)) this.selection = null;
    } else if (sel.kind === 'deposit') {
      if (!this.sim.world.deposits.has(sel.id)) this.selection = null;
    }
  }

  // -------------------------------------------------------------------------
  // Pointer input
  // -------------------------------------------------------------------------

  private onPointerDown(e: PointerEvent): void {
    if (this.modal !== 'none') return;
    this.audio.unlock();
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.hasLastPointer = true;
    const rec: PointerRec = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, button: e.button, type: e.pointerType };
    this.pointers.set(e.pointerId, rec);
    if (isTouchLikePointer(rec.type) && !this.ghostConfirmMode) {
      // Any touch/pen input permanently switches placement to the move-then-confirm flow (X / tick).
      this.ghostConfirmMode = true;
      this.emitNow();
    } else if (!isTouchLikePointer(rec.type) && this.ghostConfirmMode && !isCoarsePointer()) {
      // Hybrid laptops: switching back to a mouse restores click-to-place and hides the touch controls.
      this.ghostConfirmMode = false;
      this.emitNow();
    }
    try {
      this.renderer.canvas.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (this.pointers.size >= 2) {
      this.suppressTap = true;
      this.paintingWalls = false;
      this.panning = false;
      this.deployDragging = false;
      this.draggingGhost = false;
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      this.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2 };
      return;
    }
    if (e.button === 2) {
      this.suppressTap = true;
      this.handleRightClick();
      return;
    }
    if (this.sim.deploying) {
      // On touch, dragging the base preview moves the base itself (two fingers still pan/zoom the camera).
      if (rec.type !== 'mouse') {
        this.deployDragging = true;
        this.suppressTap = true;
        this.setDeployAnchorFromClient(e.clientX, e.clientY, true);
      }
      return;
    }
    // Touch-drag on the ghost structure moves the preview (and its range ring); dragging anywhere else pans the camera.
    if (this.buildTool && isTouchLikePointer(rec.type) && this.ghost && this.pointerHitsGhost(e.clientX, e.clientY)) {
      this.draggingGhost = true;
      this.ghostDragMoved = false;
      this.ghostDragStart = { x: e.clientX, y: e.clientY };
      this.suppressTap = true;
      const w = this.renderer.screenToWorld(e.clientX, e.clientY);
      this.ghostDragOffset = { x: w.x - this.ghost.x, y: w.y - this.ghost.y };
      this.audio.play('select');
      return;
    }
    if (this.buildTool && this.buildTool.kind === 'wall' && e.button === 0 && rec.type === 'mouse') {
      // Desktop walls paint by dragging; touch uses the movable ghost wall + tick/cross confirmation instead.
      this.paintingWalls = true;
      this.suppressTap = true;
      this.tryPlaceAtClient(e.clientX, e.clientY, true);
      this.lastPaintCell = this.cellKeyAtClient(e.clientX, e.clientY);
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.modal !== 'none') return;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.hasLastPointer = true;
    const rec = this.pointers.get(e.pointerId);
    const prevX = rec?.x ?? e.clientX;
    const prevY = rec?.y ?? e.clientY;
    if (rec) {
      rec.x = e.clientX;
      rec.y = e.clientY;
    }
    if (this.pointers.size === 2 && this.pinch) {
      const pts = Array.from(this.pointers.values());
      const a = pts[0];
      const b = pts[1];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      this.renderer.zoomAt(midX, midY, dist / this.pinch.dist);
      this.renderer.panByScreen(midX - this.pinch.midX, midY - this.pinch.midY);
      this.panning = true;
      this.suppressTap = true;
      this.pinch = { dist, midX, midY };
      return;
    }
    if (rec && this.pointers.size === 1) {
      if (this.sim.deploying && this.deployDragging) {
        this.setDeployAnchorFromClient(e.clientX, e.clientY, true);
        return;
      }
      if (this.draggingGhost) {
        this.updateGhostDragFromClient(e.clientX, e.clientY);
        return;
      }
      if (this.paintingWalls && this.buildTool?.kind === 'wall') {
        const key = this.cellKeyAtClient(e.clientX, e.clientY);
        if (key !== this.lastPaintCell) {
          this.lastPaintCell = key;
          this.tryPlaceAtClient(e.clientX, e.clientY, true);
        }
      } else {
        const dist = Math.hypot(e.clientX - rec.startX, e.clientY - rec.startY);
        const threshold = rec.type === 'mouse' ? 5 : 12;
        if (this.panning || dist > threshold) {
          // A drag pans the camera; it must never count as a click/tap (e.g. placing the base).
          this.panning = true;
          this.suppressTap = true;
          this.renderer.panByScreen(e.clientX - prevX, e.clientY - prevY);
        }
      }
    }
    // Hover previews are a mouse affordance; touch taps act directly, so skip ghost recomputation while dragging/pinching.
    if (e.pointerType === 'mouse') this.updateHoverAt(e.clientX, e.clientY);
  }

  private onPointerUp(e: PointerEvent, kind: 'pointerup' | 'pointercancel'): void {
    const rec = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    try {
      this.renderer.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (this.pointers.size < 2) this.pinch = null;
    if (this.pointers.size === 1) {
      const remaining = Array.from(this.pointers.values())[0];
      remaining.startX = remaining.x;
      remaining.startY = remaining.y;
      this.suppressTap = true;
      this.panning = false;
      return;
    }
    if (this.pointers.size === 0) {
      this.paintingWalls = false;
      this.panning = false;
      const wasDeployDrag = this.deployDragging;
      const wasGhostDrag = this.draggingGhost;
      this.deployDragging = false;
      this.draggingGhost = false;
      const suppress = this.suppressTap;
      this.suppressTap = false;
      if (kind === 'pointerup' && rec && wasDeployDrag) {
        this.dropDeployment();
      } else if (kind === 'pointerup' && rec && wasGhostDrag) {
        // Releasing a dragged ghost leaves it in place for tick/X. A tap near the ghost (no drag) moves the preview to that cell.
        this.draggingGhost = false;
        if (!this.ghostDragMoved) {
          this.updateGhostCellFromClient(e.clientX, e.clientY);
          this.audio.play('select');
        }
        this.recomputeGhost();
        this.emitNow();
      } else if (kind === 'pointerup' && rec && !suppress && rec.button === 0 && this.modal === 'none') {
        this.handleTap(e.clientX, e.clientY);
      }
      if (e.pointerType === 'mouse') this.updateHoverAt(e.clientX, e.clientY);
    }
  }

  private onPointerLeave(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    if (this.pointers.size > 0) return;
    this.hasLastPointer = false;
    this.hoverWarningId = null;
    if (this.sim.deploying) return;
    this.hoverCell = null;
    this.ghost = null;
    this.hoverInfo = null;
  }

  private onWheel(e: WheelEvent): void {
    if (this.modal !== 'none') return;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0013));
    this.renderer.zoomAt(e.clientX, e.clientY, Math.max(0.7, Math.min(1.4, factor)));
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.hasLastPointer = true;
    this.updateHoverAt(e.clientX, e.clientY);
  }

  private cellKeyAtClient(clientX: number, clientY: number): string {
    const w = this.renderer.screenToWorld(clientX, clientY);
    return cellKey(Math.floor(w.x), Math.floor(w.y));
  }

  private handleRightClick(): void {
    if (this.modal !== 'none') return;
    if (this.sim.deploying) return;
    if (this.buildTool) {
      this.cancelBuild();
      this.audio.play('ui');
    } else if (this.selection) {
      this.clearSelection();
    }
  }

  private handleTap(clientX: number, clientY: number): void {
    if (this.modal !== 'none') return;
    if (this.sim.deploying) {
      // Clicking a valid cell in the base-position grid establishes the base there immediately.
      this.setDeployAnchorFromClient(clientX, clientY);
      const chk = this.sim.canFoundBase(this.deployAnchor.x, this.deployAnchor.y);
      if (chk.ok) this.confirmDeployment();
      else {
        this.audio.play('deny');
        this.deny(chk.reason ?? 'Cannot establish the base there');
      }
      return;
    }
    if (this.buildTool) {
      if (this.ghostConfirmMode) {
        // Touch: tapping the grid repositions the ghost preview; tick confirms, X cancels.
        this.updateGhostCellFromClient(clientX, clientY);
        this.audio.play('select');
        this.emitNow();
      } else {
        this.tryPlaceAtClient(clientX, clientY, false);
      }
      return;
    }
    const world = this.renderer.screenToWorld(clientX, clientY);
    const warningId = this.renderer.pickWarning(world.x, world.y, this.sim);
    if (warningId !== null) {
      this.selectStructure(warningId, true);
      this.audio.play('select');
      return;
    }
    const picked = this.renderer.pick(world.x, world.y, this.sim);
    if (picked) {
      if (picked.kind === 'enemy') this.selectEnemy(Number(picked.id), picked.componentId ?? null, true);
      else if (picked.kind === 'structure') this.selectStructure(Number(picked.id), true);
      else if (picked.kind === 'deposit') this.selectDeposit(String(picked.id), true);
      else this.selectObstacle(String(picked.id), true);
      this.audio.play('select');
    } else {
      this.clearSelection();
    }
  }

  private clampDeployAnchor(x: number, y: number): { x: number; y: number } {
    return {
      x: Math.max(DEPLOY_ANCHOR_MIN, Math.min(DEPLOY_ANCHOR_MAX_X, x)),
      y: Math.max(DEPLOY_ANCHOR_MIN, Math.min(DEPLOY_ANCHOR_MAX_Y, y)),
    };
  }

  private setDeployAnchorFromClient(clientX: number, clientY: number, quiet = false): void {
    const w = this.renderer.screenToWorld(clientX, clientY);
    this.deployAnchor = this.clampDeployAnchor(Math.floor(w.x) - 2, Math.floor(w.y) - 2);
    this.recomputeGhost();
    if (!quiet) {
      this.audio.play('select');
      this.emitNow();
    }
  }

  private dropDeployment(): void {
    if (!this.sim.deploying) return;
    const chk = this.sim.canFoundBase(this.deployAnchor.x, this.deployAnchor.y);
    if (chk.ok) {
      this.confirmDeployment();
    } else {
      this.audio.play('deny');
      this.deny(chk.reason ?? 'Cannot establish the base there');
    }
  }

  private pointerHitsGhost(clientX: number, clientY: number): boolean {
    const g = this.ghost;
    if (!g) return false;
    const w = this.renderer.screenToWorld(clientX, clientY);
    return pointHitsFootprint(w.x, w.y, g, 0.6);
  }

  private updateGhostCellFromClient(clientX: number, clientY: number): void {
    const w = this.renderer.screenToWorld(clientX, clientY);
    this.hoverCell = ghostCellFromWorld(w.x, w.y);
    this.recomputeGhost();
  }

  /** Keeps the grabbed point under the finger while dragging a ghost (works for 4×3 Airbase ghosts too). */
  private updateGhostDragFromClient(clientX: number, clientY: number): void {
    const g = this.ghost;
    if (!g) return;
    if (Math.hypot(clientX - this.ghostDragStart.x, clientY - this.ghostDragStart.y) > 6) this.ghostDragMoved = true;
    const w = this.renderer.screenToWorld(clientX, clientY);
    this.hoverCell = draggedGhostCell(
      w.x,
      w.y,
      this.ghostDragOffset.x,
      this.ghostDragOffset.y,
      g.w,
      g.h,
      this.buildTool?.kind === 'airbase' || this.buildTool?.kind === 'runway',
    );
    this.recomputeGhost();
  }

  /** Mobile tick button: commits the ghost preview at its current cell. */
  confirmGhostPlacement(): void {
    if (this.modal !== 'none' || this.sim.status !== 'playing' || this.sim.deploying) return;
    const tool = this.buildTool;
    const cell = this.hoverCell;
    if (!tool || !cell || !this.ghostConfirmMode) return;
    if (this.modal !== 'none') return;
    this.draggingGhost = false;
    this.placeAtCell(cell.x, cell.y, false);
  }

  private findDefaultGhostCell(): { x: number; y: number } | null {
    const tool = this.buildTool;
    const base = this.sim.structures.get(this.sim.baseId);
    if (!tool || !base) return null;
    const bx = Math.floor(base.x + base.w / 2);
    const by = Math.floor(base.y + base.h / 2);
    // Prefer open ground right next to the base that is visible in the zoomed portrait viewport.
    const rightX = base.x + base.w;
    const leftX = base.x - 1;
    const topY = base.y + base.h;
    const bottomY = base.y - 1;
    const preferred: [number, number][] = [
      [rightX, base.y + base.h - 1],
      [rightX, base.y],
      [leftX, base.y + base.h - 1],
      [leftX, base.y],
      [base.x + 1, topY + 1],
      [base.x + 1, bottomY - 1],
      [base.x + 2, topY + 1],
      [base.x + 2, bottomY - 1],
      [rightX + 1, base.y + 1],
      [leftX - 1, base.y + 1],
    ];
    for (const [x, y] of preferred) {
      if (this.checkToolPlacement(tool, x, y).ok) return { x, y };
    }
    for (let r = 3; r <= 10; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (this.checkToolPlacement(tool, bx + dx, by + dy).ok) return { x: bx + dx, y: by + dy };
        }
      }
    }
    return null;
  }



  private updateHoverAt(clientX: number, clientY: number): void {
    if (this.modal !== 'none') {
      this.ghost = null;
      this.hoverInfo = null;
      this.hoverWarningId = null;
      return;
    }
    const world = this.renderer.screenToWorld(clientX, clientY);
    const cx = Math.floor(world.x);
    const cy = Math.floor(world.y);
    if (this.sim.deploying) {
      this.deployAnchor = this.clampDeployAnchor(cx - 2, cy - 2);
      this.hoverCell = { x: cx, y: cy };
      this.hoverWarningId = null;
      this.recomputeGhost();
      return;
    }
    this.hoverCell = { x: cx, y: cy };
    if (!this.buildTool) {
      this.hoverWarningId = this.renderer.pickWarning(world.x, world.y, this.sim);
    } else {
      this.hoverWarningId = null;
    }
    this.recomputeGhost();
  }

  private checkToolPlacement(tool: BuildTool, cx: number, cy: number): { ok: boolean; reason?: string; cost: number; footprint: { x: number; y: number; w: number; h: number }; hp: number; remove?: boolean } {
    if (tool.kind === 'defense') return this.sim.canPlaceDefense(tool.defenseType, cx, cy);
    if (tool.kind === 'terrain') {
      // Clicking an existing engineered channel with a terrain tool selected clears it (no refund).
      if (this.sim.terrainAtCell(cx, cy)) return { ok: true, cost: 0, footprint: { x: cx, y: cy, w: 1, h: 1 }, hp: 0, remove: true };
      const chk = this.sim.canPlaceTerrain(tool.terrain, cx, cy);
      return { ok: chk.ok, reason: chk.reason, cost: chk.cost, footprint: { x: cx, y: cy, w: 1, h: 1 }, hp: 0 };
    }
    const config = tool.kind === 'turret' ? tool.config : undefined;
    const trap = tool.kind === 'trap' ? tool.trap : undefined;
    return this.sim.canPlace(tool.kind, cx, cy, config, trap);
  }

  private buildBlackholePreview(): BlackholePreviewInfo | null {
    const tool = this.buildTool;
    if (!tool || tool.kind !== 'defense' || tool.defenseType !== 'blackhole' || !this.hoverCell || this.sim.deploying) return null;
    const chk = this.sim.canPlaceDefense('blackhole', this.hoverCell.x, this.hoverCell.y);
    const st = defenseStats('blackhole', {});
    const affected = this.sim.blackholeInfluenceAt(this.hoverCell.x, this.hoverCell.y, {});
    return {
      x: this.hoverCell.x,
      y: this.hoverCell.y,
      radius: st.radius,
      valid: chk.ok,
      affected: affected.map((a) => ({ id: a.id, name: a.name, distance: a.distance })),
      terrainWarning: affected.length > 0,
    };
  }

  private recomputeGhost(): void {
    if (this.modal !== 'none') {
      this.ghost = null;
      this.hoverInfo = null;
      return;
    }
    if (this.sim.deploying) {
      const chk = this.sim.canFoundBase(this.deployAnchor.x, this.deployAnchor.y);
      this.ghost = {
        tool: 'base',
        x: this.deployAnchor.x,
        y: this.deployAnchor.y,
        w: BASE_W,
        h: BASE_H,
        valid: chk.ok,
        range: 0,
        cx: this.deployAnchor.x + 2,
        cy: this.deployAnchor.y + 2,
      };
      this.hoverInfo = null;
      return;
    }
    if (!this.buildTool || !this.hoverCell) {
      this.ghost = null;
      this.hoverInfo = null;
      return;
    }
    const tool = this.buildTool;
    const chk = this.checkToolPlacement(tool, this.hoverCell.x, this.hoverCell.y);
    let range = 0;
    let cx = this.hoverCell.x + 0.5;
    let cy = this.hoverCell.y + 0.5;
    if (tool.kind === 'turret') {
      range = computeTurretStats(tool.config, emptyUpgrades()).range;
    } else if (tool.kind === 'defense') {
      const def = DEFENSE_DEFS[tool.defenseType];
      range = def ? defenseStats(tool.defenseType, {}).radius : 0;
    } else if (tool.kind === 'airbase' || tool.kind === 'runway') {
      cx = chk.footprint.x + chk.footprint.w / 2;
      cy = chk.footprint.y + chk.footprint.h / 2;
    }
    this.ghost = {
      tool: tool.kind,
      x: chk.footprint.x,
      y: chk.footprint.y,
      w: chk.footprint.w,
      h: chk.footprint.h,
      valid: chk.ok,
      range,
      cx,
      cy,
      frameId: tool.kind === 'turret' ? tool.config.frameId : undefined,
      weaponId: tool.kind === 'turret' ? tool.config.weaponId : undefined,
      trap: tool.kind === 'trap' ? tool.trap : undefined,
      defenseType: tool.kind === 'defense' ? tool.defenseType : undefined,
      terrain: tool.kind === 'terrain' ? tool.terrain : undefined,
    };
    this.hoverInfo = { x: this.hoverCell.x, y: this.hoverCell.y, valid: chk.ok, reason: chk.reason, cost: chk.cost, ...(chk.remove ? { remove: true } : {}) };
  }

  private tryPlaceAtClient(clientX: number, clientY: number, painting: boolean): boolean {
    if (!this.buildTool || this.modal !== 'none' || this.sim.deploying) return false;
    const world = this.renderer.screenToWorld(clientX, clientY);
    return this.placeAtCell(Math.floor(world.x), Math.floor(world.y), painting);
  }

  private placeAtCell(cx: number, cy: number, painting: boolean): boolean {
    const tool = this.buildTool;
    if (!tool) return false;
    const config = tool.kind === 'turret' ? tool.config : undefined;
    const trap = tool.kind === 'trap' ? tool.trap : undefined;
    const springSides = tool.kind === 'trap' && tool.trap === 'spring_trap' ? tool.springSides : undefined;
    const removing = tool.kind === 'terrain' && Boolean(this.sim.terrainAtCell(cx, cy));
    const res =
      tool.kind === 'defense'
        ? this.act({ type: 'placeDefense', defenseType: tool.defenseType, x: cx, y: cy })
        : tool.kind === 'terrain'
          ? removing
            ? this.act({ type: 'removeTerrain', x: cx, y: cy })
            : this.act({ type: 'placeTerrain', terrain: tool.terrain, x: cx, y: cy })
          : this.act({ type: 'placeStructure', kind: tool.kind, x: cx, y: cy, config, trapType: trap, springSides });
    if (res.ok) {
      this.audio.play(removing ? 'sell' : 'place');
      haptic(10);
      // One-tap/drop placement on touch ends the placement mode cleanly; walls/terrain keep extending until cancelled.
      if (tool.kind === 'airbase' || ((tool.kind === 'wall' || tool.kind === 'terrain') ? false : this.ghostConfirmMode)) {
        this.buildTool = null;
        this.ghost = null;
        this.hoverInfo = null;
        this.hoverCell = null;
        this.draggingGhost = false;
        this.emitNow();
        return true;
      }
      this.recomputeGhost();
      this.emitNow();
      return true;
    }
    if (res.reason) {
      if (painting && res.reason === 'Cell occupied') this.audio.play('deny');
      else this.deny(res.reason);
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Keyboard
  // -------------------------------------------------------------------------

  private onKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    if ((e.code === 'Space' || e.code === 'Enter') && target && typeof target.closest === 'function' && target.closest('button, a, [role="button"], summary')) return;
    if (this.modal === 'tower' || this.modal === 'menu' || this.modal === 'summary') {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.modal === 'tower' || this.modal === 'menu') this.closeModal();
      }
      return;
    }
    if (this.sim.deploying) {
      if (e.code === 'Enter') {
        e.preventDefault();
        this.confirmDeployment();
      }
      return;
    }
    this.keysDown.add(e.code);
    switch (e.code) {
      case 'Space':
        e.preventDefault();
        this.togglePause();
        break;
      case 'Escape':
        if (this.buildTool) this.cancelBuild();
        else if (this.selection) this.clearSelection();
        break;
      case 'Digit1':
      case 'Numpad1':
        this.setSpeed(1);
        break;
      case 'Digit2':
      case 'Numpad2':
        this.setSpeed(2);
        break;
      case 'Digit3':
      case 'Numpad3':
        this.setSpeed(3);
        break;
      case 'KeyF':
        this.issueFocus('priority');
        break;
      case 'KeyX':
        this.clearFocus();
        break;
      case 'Enter': {
        const active = document.activeElement as HTMLElement | null;
        if (active && active !== document.body && typeof active.closest === 'function' && active.closest('button, a, [role="button"], summary')) return;
        if (!this.sim.waveActive && this.sim.status === 'playing') this.startWave();
        break;
      }
      case 'Equal':
      case 'NumpadAdd':
      case 'Minus':
      case 'NumpadSubtract': {
        const rect = this.renderer.canvas.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        this.renderer.zoomAt(cx, cy, e.code === 'Minus' || e.code === 'NumpadSubtract' ? 1 / 1.12 : 1.12);
        this.refreshHoverAfterCamera();
        break;
      }
      default:
        break;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keysDown.delete(e.code);
  }

  // -------------------------------------------------------------------------
  // Player actions
  // -------------------------------------------------------------------------

  togglePause(): void {
    if (this.sim.status !== 'playing' || this.sim.deploying || this.modal === 'summary') return;
    if (!this.controller.local) {
      // Versus matches: either party can request a pause or resume and the opposing side answers.
      const conn = this.controller.connection();
      if (!conn) return;
      if (!this.isVersusSnapshot()) {
        this.deny('Pause requests are only available in versus matches — other online matches run continuously');
        return;
      }
      if (conn.controlRequest) {
        this.deny(conn.controlRequest.requestedBy === conn.playerId
          ? 'Waiting for the opposing side to answer your request'
          : 'Answer the pending request first');
        return;
      }
      if (conn.controlCooldownMs > 0) {
        this.deny(`Request rejected recently — try again in ${Math.ceil(conn.controlCooldownMs / 1000)}s`);
        return;
      }
      if (this.controller.requestPause(!conn.paused)) this.audio.play('ui');
      else this.deny('Could not send the pause request');
      this.emitNow();
      return;
    }
    this.paused = !this.paused;
    this.audio.play('ui');
    this.emitNow();
  }

  /** True while the current match is a versus mode (PvP or Team vs Team). */
  private isVersusSnapshot(): boolean {
    const mode = this.sim.modeState?.mode;
    return mode === 'pvp' || mode === 'team-vs-team';
  }

  /** Accepts or rejects the pending versus control request (speed/pause) from the opposing side. */
  respondControlRequest(id: string, accept: boolean): void {
    if (this.controller.local) return;
    if (this.controller.respondRequest(id, accept)) this.audio.play('ui');
    else this.deny('Could not answer the request');
    this.emitNow();
  }

  setSpeed(speed: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const next = Math.max(1, Math.min(3, Math.round(Number.isFinite(speed) ? speed : 1)));
    if (this.controller.local) {
      this.speed = next;
      this.paused = false;
      this.audio.play('ui');
      this.emitNow();
      return;
    }
    // Multiplayer: speed is shared with the whole room. In versus matches this becomes a request
    // the opposing side accepts or rejects; otherwise the server authorises it via permission.
    const conn = this.controller.connection();
    if (conn?.phase !== 'playing') return;
    if (this.isVersusSnapshot()) {
      if (conn.controlRequest) {
        this.deny(conn.controlRequest.requestedBy === conn.playerId
          ? 'Waiting for the opposing side to answer your request'
          : 'Answer the pending request first');
        return;
      }
      if (conn.controlCooldownMs > 0) {
        this.deny(`Request rejected recently — try again in ${Math.ceil(conn.controlCooldownMs / 1000)}s`);
        return;
      }
      if (next === conn.speed) return;
    }
    if (this.controller.setGameSpeed(next)) this.audio.play('ui');
    else this.deny('Could not change the shared game speed');
    this.emitNow();
  }

  toggleAudio(): void {
    const enabled = !this.audio.enabled;
    this.audio.setEnabled(enabled);
    updateSettings({ sound: enabled });
    this.emitNow();
  }

  toggleDamageNumbers(): void {
    this.damageNumbersEnabled = !this.damageNumbersEnabled;
    this.renderer.setDamageNumbers(this.damageNumbersEnabled);
    updateSettings({ damageNumbers: this.damageNumbersEnabled });
    this.audio.play('ui');
    this.emitNow();
  }

  // -------------------------------------------------------------------------
  // Base deployment
  // -------------------------------------------------------------------------

  centerDeployment(): void {
    if (!this.sim.deploying) return;
    const anchor = this.sim.findValidBaseAnchor(-2, -2) ?? { x: -2, y: -2 };
    this.deployAnchor = anchor;
    this.renderer.setCameraState(0, mobileLayout() ? -8.5 : -3.2, mobileLayout() ? 0.5 : 0.78);
    this.recomputeGhost();
    this.emitNow();
  }

  confirmDeployment(): void {
    if (!this.sim.deploying) return;
    const res = this.act({ type: 'foundBase', x: this.deployAnchor.x, y: this.deployAnchor.y });
    if (!res.ok) {
      this.deny(res.reason ?? 'Cannot establish the base there');
      return;
    }
    this.audio.play('place');
    haptic(15);
    const base = this.sim.getBase();
    this.paused = false;
    this.renderer.setCameraState(base.x + base.w / 2, base.y + base.h / 2, mobileLayout() ? 1.12 : 1);
    this.hoverCell = null;
    this.ghost = null;
    this.hoverInfo = null;
    this.recomputeGhost();
    this.pushToast('Command base established. Build your defences, then start the first wave.', 'good');
    this.emitNow();
  }

  // -------------------------------------------------------------------------
  // Build / selection actions
  // -------------------------------------------------------------------------

  /** Returns true when the acting player has researched the given placement feature; otherwise denies with a clear reason. */
  private ensureBuildFeature(feature: string): boolean {
    const status = this.buildFeatureStatusesSafe()[feature];
    if (!status || status.unlocked) return true;
    this.deny(`Locked — research ${status.stageName ?? 'this equipment'} in the Research panel first`);
    return false;
  }

  private buildFeatureStatusesSafe(): Record<string, FeatureLockStatus> {
    return this.buildFeatureStatuses();
  }

  selectBuildWall(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('wall'))) return;
    if (this.modal !== 'none') this.modal = 'none';
    if (this.buildTool?.kind === 'wall') this.buildTool = null;
    else {
      this.buildTool = { kind: 'wall' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Toggles placement mode for a static defensive structure (radiation, blades, push, gate, black hole). */
  selectBuildDefense(defenseType: DefenseType): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(defenseFeature(defenseType))) return;
    if (this.modal !== 'none') this.modal = 'none';
    if (this.buildTool?.kind === 'defense' && this.buildTool.defenseType === defenseType) {
      this.buildTool = null;
    } else {
      this.buildTool = { kind: 'defense', defenseType };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode && this.buildTool) {
      this.hoverCell = this.findDefaultGhostCell();
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Toggles placement mode for engineered terrain (water / lava channels). */
  selectBuildTerrain(terrain: EngineeredTerrain): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(terrainFeature(terrain))) return;
    if (this.modal !== 'none') this.modal = 'none';
    if (this.buildTool?.kind === 'terrain' && this.buildTool.terrain === terrain) {
      this.buildTool = null;
    } else {
      this.buildTool = { kind: 'terrain', terrain };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode && this.buildTool) {
      this.hoverCell = this.findDefaultGhostCell();
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Toggles placement mode for a drivable trap type (multiple traps can be placed in sequence). */
  selectBuildTrap(trap: TrapKind, springSides?: number): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(trapFeature(trap))) return;
    if (this.modal !== 'none') this.modal = 'none';
    if (this.buildTool?.kind === 'trap' && this.buildTool.trap === trap) this.buildTool = null;
    else {
      this.buildTool = {
        kind: 'trap',
        trap,
        ...(trap === 'spring_trap' ? { springSides: ((springSides ?? 15) & 15) || 15 } : {}),
      };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Toggles one side (bitmask 1/2/4/8) of the Spring Trap being placed; at least one side stays active. */
  toggleSpringSide(bit: number): void {
    if (this.buildTool?.kind !== 'trap' || this.buildTool.trap !== 'spring_trap') return;
    const current = ((this.buildTool.springSides ?? 15) & 15) || 15;
    const next = current ^ (bit & 15);
    if ((next & 15) === 0) {
      this.deny('Keep at least one spring side active');
      return;
    }
    this.buildTool = { ...this.buildTool, springSides: next & 15 };
    this.audio.play('select');
    this.recomputeGhost();
    this.emitNow();
  }

  /** Toggles placement mode for the Vanishing Roadway trap. */
  selectBuildRoadway(): void {
    this.selectBuildTrap('roadway');
  }

  upgradeRoadway(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeRoadway', id });
    if (!res.ok) {
      this.deny(res.reason ?? 'Cannot upgrade this trap');
      return;
    }
    this.audio.play('upgrade');
    this.pushToast('Vanishing Roadway upgraded — late-wave slowdown reduced by one vehicle', 'good');
    this.emitNow();
  }

  selectBuildAirbase(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('airbase'))) return;
    if (!this.sim.rules.aircraftEnabled) {
      this.deny('Aircraft system is disabled in these rules');
      return;
    }
    if (this.modal !== 'none') this.modal = 'none';
    if (this.buildTool?.kind === 'airbase') this.buildTool = null;
    else {
      this.buildTool = { kind: 'airbase' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Selects the airfield runway for placement. Stackable, independent of the aircraft rule, and gated by research. */
  selectBuildRunway(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('runway'))) return;
    if (this.buildTool?.kind === 'runway') this.buildTool = null;
    else {
      if (this.modal !== 'none') this.modal = 'none';
      this.buildTool = { kind: 'runway' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Selects the teleporter entry gate for placement (drivable warp pad, escalating cost, max 5). */
  selectBuildTeleporter(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('teleporter'))) return;
    if (this.buildTool?.kind === 'teleporter') this.buildTool = null;
    else {
      if (this.modal !== 'none') this.modal = 'none';
      this.buildTool = { kind: 'teleporter' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Selects a teleporter receiver pad for placement. */
  selectBuildReceiver(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('receiver'))) return;
    if (this.buildTool?.kind === 'receiver') this.buildTool = null;
    else {
      if (this.modal !== 'none') this.modal = 'none';
      this.buildTool = { kind: 'receiver' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Selects a resource miner for placement on a resource deposit. */
  selectBuildMiner(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(structureFeature('miner'))) return;
    if (this.buildTool?.kind === 'miner') this.buildTool = null;
    else {
      if (this.modal !== 'none') this.modal = 'none';
      this.buildTool = { kind: 'miner' };
      this.selection = null;
    }
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.buildTool ? this.findDefaultGhostCell() : null;
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  /** Selects a predefined or custom turret loadout for immediate placement. */
  beginTurretPlacement(config: TurretConfig): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    if (!this.ensureBuildFeature(weaponFeature(config.weaponId))) return;
    this.towerDraft = { ...config };
    this.buildTool = { kind: 'turret', config: { ...config } };
    this.modal = 'none';
    this.selection = null;
    this.ghost = null;
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      // On touch, show a draggable ghost tower (with its range ring) near the base straight away.
      this.hoverCell = this.findDefaultGhostCell();
      this.recomputeGhost();
    } else if (this.hasLastPointer) {
      this.updateHoverAt(this.lastPointer.x, this.lastPointer.y);
    }
    this.emitNow();
  }

  private refreshDraftForRules(): void {
    if (this.sim.rules.aircraftEnabled) return;
    if (WEAPONS[this.towerDraft.weaponId].airSpecialist) this.towerDraft = { ...this.towerDraft, weaponId: GROUND_DRAFT_WEAPON };
  }

  openTowerCreator(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    this.refreshDraftForRules();
    if (this.modal === 'tower') {
      this.modal = 'none';
    } else {
      this.modal = 'tower';
      this.buildTool = null;
      this.ghost = null;
    }
    this.audio.play('ui');
    this.emitNow();
  }

  closeModal(): void {
    if (this.modal === 'tower' || this.modal === 'menu') {
      this.modal = 'none';
      this.audio.play('ui');
      if (this.hasLastPointer && !this.sim.deploying) this.updateHoverAt(this.lastPointer.x, this.lastPointer.y);
      this.emitNow();
    }
  }

  openMenu(): void {
    if (this.modal === 'summary' || this.sim.status !== 'playing' || this.sim.deploying) return;
    this.modal = 'menu';
    this.buildTool = null;
    this.ghost = null;
    this.audio.play('ui');
    this.emitNow();
  }

  setTowerDraft(patch: Partial<TurretConfig>): void {
    const next = { ...this.towerDraft, ...patch };
    if (next.frameId !== this.towerDraft.frameId && !TOWER_FRAMES.includes(next.frameId)) next.frameId = this.towerDraft.frameId;
    if (next.weaponId !== this.towerDraft.weaponId && (!TOWER_WEAPONS.includes(next.weaponId) || (!this.sim.rules.aircraftEnabled && WEAPONS[next.weaponId].airSpecialist))) {
      next.weaponId = this.towerDraft.weaponId;
    }
    if (next.modifierId !== this.towerDraft.modifierId && !TOWER_MODIFIERS.includes(next.modifierId)) next.modifierId = this.towerDraft.modifierId;
    if (next.policy !== this.towerDraft.policy && !POLICIES.includes(next.policy)) next.policy = this.towerDraft.policy;
    this.towerDraft = next;
    if (this.buildTool?.kind === 'turret') this.buildTool = { kind: 'turret', config: { ...next } };
    this.audio.play('select');
    this.emitNow();
  }

  confirmTowerDraft(): void {
    this.buildTool = { kind: 'turret', config: { ...this.towerDraft } };
    this.modal = 'none';
    this.selection = null;
    this.audio.play('ui');
    if (this.ghostConfirmMode) {
      this.hoverCell = this.findDefaultGhostCell();
      this.recomputeGhost();
    } else {
      this.refreshHoverAfterCamera();
    }
    this.emitNow();
  }

  cancelBuild(): void {
    if (this.buildTool) {
      this.buildTool = null;
      this.ghost = null;
      this.hoverInfo = null;
      this.hoverCell = null;
      this.paintingWalls = false;
      this.draggingGhost = false;
      this.emitNow();
    }
  }

  clearSelection(): void {
    if (this.selection) {
      this.selection = null;
      this.emitNow();
    }
  }

  private selectEnemy(id: number, componentId: string | null, fromPointer: boolean): void {
    if (this.buildTool) this.buildTool = null;
    const e = this.sim.enemies.get(id);
    if (!e) return;
    this.selection = { kind: 'enemy', id, componentId };
    if (!fromPointer) this.audio.play('select');
    this.emitNow();
  }

  private selectStructure(id: number, fromPointer: boolean): void {
    if (this.buildTool) this.buildTool = null;
    this.selection = { kind: 'structure', id };
    if (!fromPointer) this.audio.play('select');
    this.emitNow();
  }

  private selectDeposit(id: string, fromPointer: boolean): void {
    if (this.buildTool) this.buildTool = null;
    if (!this.sim.world.deposits.has(id)) return;
    this.selection = { kind: 'deposit', id };
    if (!fromPointer) this.audio.play('select');
    this.emitNow();
  }

  private selectObstacle(id: string, fromPointer: boolean): void {
    if (this.buildTool) this.buildTool = null;
    if (!this.sim.world.obstacles.has(id)) return;
    this.selection = { kind: 'obstacle', id };
    if (!fromPointer) this.audio.play('select');
    this.emitNow();
  }

  selectEnemyById(id: number): void {
    this.selectEnemy(id, null, false);
  }

  selectStructureById(id: number): void {
    this.selectStructure(id, false);
  }

  selectDepositById(id: string): void {
    this.selectDeposit(id, false);
  }

  selectBossComponent(enemyId: number, componentId: string): void {
    this.selectComponent(enemyId, componentId);
  }

  selectComponent(enemyId: number, componentId: string | null): void {
    const e = this.sim.enemies.get(enemyId);
    if (!e) return;
    if (componentId) {
      const c = e.boss?.components.find((x) => x.id === componentId);
      if (!c || c.destroyed) return;
    }
    this.selection = { kind: 'enemy', id: enemyId, componentId };
    this.audio.play('select');
    this.emitNow();
  }

  issueFocus(mode: 'priority' | 'exclusive'): void {
    const sel = this.selection;
    if (!sel || sel.kind !== 'enemy') {
      this.deny('Select an enemy first');
      return;
    }
    const comp = sel.componentId ?? null;
    const ok = this.act({ type: 'setFocus', enemyId: sel.id, mode, componentId: comp }).ok;
    if (!ok) {
      this.deny('Target is no longer available');
      return;
    }
    this.audio.play('ui');
    this.emitNow();
  }

  clearFocus(): void {
    if (!this.sim.focus) return;
    this.act({ type: 'clearFocus' });
    this.audio.play('ui');
    this.emitNow();
  }

  setTurretPolicy(id: number, policy: Policy): void {
    if (this.act({ type: 'setTurretPolicy', id, policy }).ok) {
      this.audio.play('ui');
      this.emitNow();
    }
  }

  upgradeTurret(id: number, stat: UpgradeStat): void {
    const res = this.act({ type: 'upgradeTurret', id, stat });
    if (res.ok) {
      this.audio.play('upgrade');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  setTurretAmmo(id: number, ammoId: string): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'setTurretAmmo', id, ammoId });
    if (res.ok) {
      this.audio.play('upgrade');
      const ammo = AMMUNITION[ammoId];
      this.pushToast(res.unlockedNow ? `${ammo?.name ?? ammoId} unlocked for this weapon · -£${res.cost ?? 0}` : `Ammunition set: ${ammo?.name ?? ammoId}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  upgradeDefense(id: number, stat: DefenseUpgradeStat): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeDefense', id, stat });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Defence upgraded · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  upgradeWall(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeWall', id });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Wall fortified · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  mountWallWeapon(id: number, weaponId: WeaponId): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const config: TurretConfig = { frameId: 'sentry', weaponId, modifierId: 'none', policy: 'closest', ammoId: 'standard' };
    const res = this.act({ type: 'mountWallWeapon', wallId: id, config });
    if (res.ok) {
      this.audio.play('place');
      this.pushToast(`Mounted ${WEAPONS[weaponId]?.name ?? weaponId} on wall · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  unmountWallWeapon(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'unmountWallWeapon', wallId: id });
    if (res.ok) {
      this.audio.play('ui');
      this.pushToast(`Wall weapon removed · +£${res.refund ?? 0}`, 'info');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /** Buys the expensive one-time Smart Routing upgrade for a teleporter gate. */
  upgradeTeleporter(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeTeleporter', id });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Smart Routing installed — set per-vehicle destinations · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /** Upgrades a resource miner to raise its extraction rate. */
  upgradeMiner(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeMiner', id });
    if (res.ok) {
      this.audio.play('upgrade');
      const s = this.sim.structures.get(id);
      const rate = s && s.kind === 'miner' ? minerYieldPerSec(s.level, s.prestige ?? 0, this.sim.wave) : 0;
      this.pushToast(`Miner upgraded — extracting £${rate.toFixed(2)}/s · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /** Promotes a max-level miner to its next prestige tier (resets level, multiplies yield). */
  prestigeMiner(id: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'prestigeMiner', id });
    if (res.ok) {
      this.audio.play('upgrade');
      const s = this.sim.structures.get(id);
      const rate = s && s.kind === 'miner' ? minerYieldPerSec(s.level, s.prestige ?? 0, this.sim.wave) : 0;
      this.pushToast(`Miner promoted to prestige tier ${res.prestige ?? 1} — extracting £${rate.toFixed(2)}/s · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /**
   * Buys a research stage with in-match credits. The simulation validates and
   * deducts credits (locally or on the authoritative server) and the unlock is
   * persisted to the profile so it survives reloads and future sessions.
   */
  unlockResearch(stageId: string): boolean {
    if (this.sim.status !== 'playing') return false;
    const stage = researchManager.getStage(stageId);
    if (!stage) {
      this.deny('Unknown research stage');
      return false;
    }
    // Permanent unlocks spend persistent profile Research Points and are saved to the profile.
    const check = researchManager.canUnlock(stageId);
    if (!check.ok) {
      this.deny(check.reason ?? 'Cannot research this yet');
      return false;
    }
    const res = this.act({ type: 'unlockResearch', stageId });
    if (!res.ok) {
      this.deny(res.reason ?? 'Could not research this stage');
      return false;
    }
    const unlocked = researchManager.unlock(stageId, 'battle');
    if (!unlocked.ok && !/already unlocked/i.test(unlocked.reason ?? '')) {
      this.deny(unlocked.reason ?? 'Profile could not save this research');
      return false;
    }
    this.emitNow();
    return true;
  }

  /** Unlocks a temporary Field Research node with Field RP earned from boss waves (resets next game). */
  unlockFieldResearch(nodeId: string): boolean {
    if (this.sim.status !== 'playing') return false;
    const res = this.act({ type: 'unlockFieldResearch', nodeId });
    if (!res.ok) {
      this.deny(res.reason ?? 'Could not unlock field research');
      return false;
    }
    this.emitNow();
    return true;
  }

  /** Buys a temporary per-game ammunition trial with credits (resets at the start of the next game). */
  unlockAmmoTrial(ammoId: string): boolean {
    if (this.sim.status !== 'playing') return false;
    const res = this.act({ type: 'unlockAmmoTrial', ammoId });
    if (!res.ok) {
      this.deny(res.reason ?? 'Could not start this ammunition trial');
      return false;
    }
    this.emitNow();
    return true;
  }

  upgradeMissileSilo(): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeMissileSilo' });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Missile silo Lv ${res.level} — ${res.missiles} missiles ready · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  upgradeSam(): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'upgradeSam' });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Surface-to-air missiles Lv ${res.level} — ${res.interceptors} interceptors ready · -£${res.cost ?? 0}`, 'good');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /** Launches a salvo of strategic missiles at a hostile Resource Miner (PvP / Team vs Team). */
  launchMissileStrike(targetId: number, count: number): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'launchMissileStrike', targetId, count });
    if (res.ok) {
      const salvo = res.salvo ?? count;
      const intercepted = res.intercepted ?? 0;
      const leaked = res.leaked ?? 0;
      if (leaked <= 0) {
        this.pushToast(`All ${salvo} missile${salvo === 1 ? '' : 's'} intercepted by enemy SAM`, 'warn');
      } else {
        this.pushToast(
          `${leaked} of ${salvo} missile${salvo === 1 ? '' : 's'} hit ${res.targetName ?? 'Resource Miner'} for ${Math.round(res.damage ?? 0)} damage${intercepted > 0 ? ` · ${intercepted} intercepted` : ''}`,
          res.destroyed ? 'good' : 'info',
        );
      }
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  setTeleportReceiver(id: number, receiverId: number | null): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'setTeleportReceiver', id, receiverId });
    if (res.ok) {
      this.audio.play('ui');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  setTeleportRule(id: number, enemyType: string, receiverId: number | null): void {
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    const res = this.act({ type: 'setTeleportRule', id, enemyType, receiverId });
    if (res.ok) {
      this.audio.play('ui');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  repairStructure(id: number): void {
    const res = this.act({ type: 'repairStructure', id });
    if (res.ok) {
      this.audio.play('upgrade');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  repairBase(): void {
    const res = this.act({ type: 'repairBase' });
    if (res.ok) {
      this.audio.play('upgrade');
      this.pushToast(`Base repaired for £${res.cost}`, 'good');
    } else if (res.reason) this.deny(res.reason);
  }

  sellStructure(id: number): void {
    const s = this.sim.structures.get(id);
    if (!s || s.kind === 'base') return;
    const res = this.act({ type: 'sellStructure', id });
    if (res.ok) {
      this.selection = null;
      this.audio.play('sell');
      this.pushToast(`Structure sold · +£${res.refund}`, 'info');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  exploreExpansion(): void {
    const res = this.act({ type: 'exploreFurther' });
    if (res.ok) {
      this.audio.play('upgrade');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  buildAircraft(): void {
    const res = this.act({ type: 'buildAircraft' });
    if (res.ok) {
      this.audio.play('aircraft');
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  /** Autoplay controller: counts down between waves and launches the next one when enabled. */
  private updateAutoWave(dt: number): void {
    if (!this.controller.local || !this.autoWaves || this.sim.status !== 'playing' || this.sim.deploying || this.sim.waveActive) {
      this.autoWaveIn = 0;
      return;
    }
    // The first wave always needs a manual Start after the base is placed; autoplay resumes from later waves.
    if (this.sim.wave <= 1 && this.sim.stats.wavesCleared === 0) {
      this.autoWaveIn = 0;
      return;
    }
    if (this.isPaused()) return; // hold the countdown while the pause/tower menu is open
    if (this.autoWaveIn <= 0) this.autoWaveIn = AUTO_WAVE_DELAY;
    this.autoWaveIn -= dt;
    if (this.autoWaveIn > 0) return;
    this.autoWaveIn = 0;
    const res = this.act({ type: 'startWave' });
    if (res.ok) {
      this.audio.play('wave');
      this.emitNow();
    } else {
      // e.g. transient state prevented the launch — try again shortly
      this.autoWaveIn = 1;
    }
  }

  // -------------------------------------------------------------------------
  // Multiplayer pre-game lobby controls
  // -------------------------------------------------------------------------

  updateLobbySettings(settings: LobbySettingsInput): boolean {
    return this.controller.updateLobbySettings(settings);
  }

  sendLobbyChat(text: string, kind: 'text' | 'preset' = 'text'): boolean {
    return this.controller.sendLobbyChat(text, kind);
  }

  updatePlayerCard(card: PlayerCardInfo): boolean {
    return this.controller.updatePlayerCard(card);
  }

  setLobbyReady(ready: boolean): boolean {
    return this.controller.setReady(ready);
  }

  /** Host/permitted: optionally apply the latest draft settings, then start the shared match. */
  startMultiplayerGame(settings?: LobbySettingsInput): boolean {
    return this.controller.startGame(settings);
  }

  /** Host/permitted: start a fresh rematch after a finished multiplayer game (everyone follows). */
  requestRematch(): boolean {
    return this.controller.startGame();
  }

  /** Host/permitted: return a finished room to the pre-game lobby with the same players. */
  requestReturnToLobby(): boolean {
    return this.controller.returnToLobby();
  }

  /** Manual retry from the disconnect overlay or lobby wait screen (no-op in solo play). */
  retryConnection(): boolean {
    return this.controller.retryConnection();
  }

  /** Toggles autoplay (solo: local preference; multiplayer: shared room setting run by the server). */
  toggleAutoWaves(): void {
    if (!this.controller.local) {
      const conn = this.controller.connection();
      if (!conn || conn.phase !== 'playing') {
        this.deny('Auto-next wave is available once the match is running');
        return;
      }
      if (conn.status !== 'connected') {
        this.deny('Connection lost — reconnecting to the room…');
        return;
      }
      const next = !conn.autoWaves;
      if (!this.controller.setAutoWaves(next)) {
        this.deny('Could not update auto-next wave');
        return;
      }
      this.pushToast(
        next ? 'Auto-next wave on — the room will start each wave automatically' : 'Auto-next wave off',
        'info',
      );
      this.emitNow();
      return;
    }
    this.autoWaves = !this.autoWaves;
    try {
      localStorage.setItem(AUTO_WAVE_STORAGE_KEY, this.autoWaves ? '1' : '0');
    } catch {
      // storage may be unavailable — preference still applies for this session
    }
    if (!this.autoWaves) this.autoWaveIn = 0;
    else if (!this.sim.deploying && !this.sim.waveActive && this.sim.status === 'playing' && !(this.sim.wave <= 1 && this.sim.stats.wavesCleared === 0)) {
      this.autoWaveIn = AUTO_WAVE_DELAY;
    }
    const firstWaveManual = this.autoWaves && this.sim.wave <= 1 && this.sim.stats.wavesCleared === 0;
    this.pushToast(
      this.autoWaves
        ? firstWaveManual
          ? 'Autoplay on — start wave 1 manually; later waves auto-start'
          : `Autoplay on — next wave auto-starts in ${Math.round(AUTO_WAVE_DELAY)}s`
        : 'Autoplay paused',
      'info',
    );
    this.emitNow();
  }

  startWave(): void {
    if (this.sim.deploying) {
      this.deny('Choose a base location and establish the base first');
      return;
    }
    if (this.sim.status !== 'playing') return;
    if (this.modal === 'tower' || this.modal === 'menu') this.modal = 'none';
    const res = this.act({ type: 'startWave' });
    if (res.ok) {
      this.autoWaveIn = 0;
      this.emitNow();
    } else if (res.reason) this.deny(res.reason);
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  private buildSave(): SaveGame {
    return {
      version: 2,
      savedAt: Date.now(),
      rules: this.sim.rules,
      sim: this.sim.serialize(),
      camera: this.renderer.cameraState(),
    };
  }

  async saveNow(): Promise<boolean> {
    if (!this.controller.local) {
      this.pushToast('Saving is disabled in multiplayer — the server owns this match', 'info');
      return false;
    }
    if (this.sim.status !== 'playing' || this.sim.deploying) return false;
    const ok = await saveGameToDb(this.buildSave());
    if (ok) this.pushToast('Installation saved locally', 'good');
    else this.pushToast('Could not save — browser storage unavailable', 'bad');
    return ok;
  }

  private async autoSave(): Promise<void> {
    if (!this.controller.local) return;
    if (this.sim.status !== 'playing' || this.sim.deploying) return;
    await saveGameToDb(this.buildSave());
  }

  async quitToMenu(save = true): Promise<void> {
    if (save && this.controller.local && this.sim.status === 'playing' && !this.sim.deploying) await saveGameToDb(this.buildSave());
    this.callbacks.onExit();
  }

  restartWithRules(): void {
    const rules = this.sim.rules;
    const seed = (Math.floor(Math.random() * 0xffffffff) ^ Date.now()) >>> 0;
    this.callbacks.onRestart(rules, seed);
  }

  // -------------------------------------------------------------------------
  // Snapshot building
  // -------------------------------------------------------------------------

  private buildDepositPanel(dep: Deposit): DepositPanelInfo {
    const info = RESOURCE_INFO[dep.resource];
    const cx = dep.cells.reduce((s, c) => s + c.x, 0) / dep.cells.length + 0.5;
    const cy = dep.cells.reduce((s, c) => s + c.y, 0) / dep.cells.length + 0.5;
    return {
      id: dep.id,
      resource: dep.resource,
      resourceName: info.name,
      colorCss: info.css,
      colorHex: info.color,
      quantity: dep.quantity,
      cells: dep.cells.length,
      biomeName: BIOME_NAMES[dep.biome],
      starter: dep.starter,
      status: 'Unclaimed deposit',
      requirements: 'Mining Facility and a transport route',
      note: 'Resource deposits need a mining facility, and extracted resources must be transported back to the base. Extraction and logistics are not available in this build yet — treat deposits as future expansion sites and plan your base nearby.',
      x: cx,
      y: cy,
    };
  }

  private buildObstaclePanel(obs: Obstacle): ObstaclePanelInfo {
    const cx = obs.cells.reduce((s, c) => s + c.x, 0) / obs.cells.length + 0.5;
    const cy = obs.cells.reduce((s, c) => s + c.y, 0) / obs.cells.length + 0.5;
    const descriptions: Record<string, string> = {
      rock: 'A natural rock formation occupying several grid cells. It blocks movement, construction and line of sight.',
      ice: 'A thick ice shelf. It blocks ground movement and construction; siege vehicles can smash through weaker shelves.',
      crater_rock: 'Hard lunar rock thrown up around ancient craters. It blocks movement, construction and line of sight.',
      obsidian: 'A jagged volcanic spire. It blocks movement, construction and line of sight.',
      vegetation: 'A dense mass of roots and thicket. It blocks movement and construction, and can be cleared by siege vehicles.',
    };
    const isBreachable = obs.destructible;
    return {
      id: obs.id,
      name: obs.name,
      kind: obs.kind,
      biomeName: BIOME_NAMES[obs.biome],
      cells: obs.cells.length,
      destructible: obs.destructible,
      hp: Math.max(0, obs.hp),
      maxHp: obs.maxHp,
      armour: obs.armour,
      description: descriptions[obs.kind] ?? 'A natural formation blocking the grid.',
      note: isBreachable
        ? 'Destructible: Manticore Siege vehicles and Siege Colossi can smash through this formation when it blocks their route.'
        : 'Indestructible natural formation — route around it or use it as a choke point.',
      x: cx,
      y: cy,
    };
  }

  private buildTurretPanelInfo(t: TurretStructure, mountedOnWall = false): TurretPanelInfo {
    const stats = this.sim.getTurretStats(t);
    const weapon = WEAPONS[t.config.weaponId];
    const modifier = MODIFIERS[t.config.modifierId] ?? MODIFIERS.none;
    const upgrades = { ...emptyUpgrades(), ...t.upgrades };
    const upgradeCosts = {} as Record<UpgradeStat, number | null>;
    for (const stat of UPGRADE_ORDER) {
      if (!UPGRADE_DEFS[stat].applies(t.config.weaponId)) {
        upgradeCosts[stat] = null;
        continue;
      }
      const level = safeUpgradeLevel((upgrades as unknown as Record<string, number | undefined>)[stat] ?? 0);
      upgradeCosts[stat] = turretUpgradeCost(t.config, stat, level);
    }
    const ammoInfo = this.sim.getTurretAmmoInfo(t.id) ?? { compatible: ['standard'], unlocked: ['standard'], equipped: t.config.ammoId ?? 'standard', prerequisites: {} };
    const repairCost = mountedOnWall ? 0 : this.sim.repairCostFor(t);
    return {
      id: t.id,
      config: { ...t.config },
      stats,
      frameName: FRAMES[t.config.frameId]?.name ?? t.config.frameId,
      weaponName: weapon.name,
      modifierName: modifier.name,
      techBand: weapon.techBand,
      weaponDescription: weapon.description,
      modifierDescription: modifier.description,
      upgrades,
      upgradeCosts,
      policy: t.config.policy,
      status: this.sim.turretStatus(t),
      totalCost: t.totalCost,
      sellValue: Math.floor(t.totalCost * SELL_REFUND),
      repairCost,
      warning: this.sim.getTurretWarning(t),
      damageDealt: Math.round(t.damageDealt),
      waveDamage: Math.round(t.waveDamage),
      lastWaveDamage: Math.round(t.lastWaveDamage),
      kills: t.kills,
      shotsFired: t.shotsFired,
      shotsHit: t.shotsHit,
      accuracy: accuracyLabel(t.shotsFired, t.shotsHit),
      ammo: {
        compatible: ammoInfo.compatible,
        unlocked: ammoInfo.unlocked,
        equipped: ammoInfo.equipped,
        prerequisites: ammoInfo.prerequisites,
        trialed: this.sim.getTrialAmmo(this.currentPlayerId()),
      },
      mountedOnWall,
    };
  }

  private buildSelectionPanels(): {
    enemy: EnemyPanelInfo | null;
    structure: StructurePanelInfo | null;
    deposit: DepositPanelInfo | null;
    obstacle: ObstaclePanelInfo | null;
  } {
    const empty = { enemy: null, structure: null, deposit: null, obstacle: null };
    const sel = this.selection;
    if (!sel) return empty;
    if (sel.kind === 'deposit') {
      const dep = this.sim.world.deposits.get(sel.id);
      return dep ? { ...empty, deposit: this.buildDepositPanel(dep) } : empty;
    }
    if (sel.kind === 'obstacle') {
      const obs = this.sim.world.obstacles.get(sel.id);
      return obs ? { ...empty, obstacle: this.buildObstaclePanel(obs) } : empty;
    }
    if (sel.kind === 'enemy') {
      const e = this.sim.enemies.get(sel.id);
      if (!e || !e.alive) return empty;
      const def = ENEMIES[e.type];
      const effects: string[] = [];
      if (this.sim.time < e.slowUntil) effects.push('Chilled');
      if (this.sim.time < e.burnUntil) effects.push('Burning');
      if (e.boss?.shieldActive) effects.push('Shielded');
      if (e.adaptive) effects.push('Adaptive');
      if ((e.groundedUntil ?? 0) > this.sim.time) effects.push('Grounded');
      if (e.mutations && e.mutations.length > 0) effects.push(mutationSummary(e.mutations));
      const mutations = (e.mutations ?? []).map((id) => {
        const def = MUTATION_DEFS[id];
        return {
          id,
          name: def?.name ?? id,
          immunityLabel: def?.immunityLabel ?? 'Immune',
          color: def?.color ?? '#ffffff',
          description: def?.description ?? '',
        };
      });
      const components: BossComponentInfo[] = [];
      if (e.boss && def.boss) {
        for (const c of e.boss.components) {
          const cdef = def.boss.components.find((d) => d.id === c.id);
          if (!cdef) continue;
          components.push({
            id: c.id,
            name: cdef.name,
            hp: Math.max(0, c.hp),
            maxHp: c.maxHp,
            destroyed: c.destroyed,
            effectLabel: cdef.effectLabel,
            description: cdef.description,
            selected: sel.componentId === c.id,
            radius: cdef.radius,
            ox: cdef.ox,
            oy: cdef.oy,
          });
        }
      }
      const selectedComp = sel.componentId && components.some((c) => c.id === sel.componentId && !c.destroyed) ? sel.componentId : null;
      const focusMode = this.sim.focus && this.sim.focus.enemyId === e.id ? this.sim.focus.mode : null;
      const report = this.sim.focus && this.sim.focus.enemyId === e.id ? this.sim.focusReport(e.id, this.sim.focus.componentId) : null;
      return {
        ...empty,
        enemy: {
          id: e.id,
          type: e.type,
          name: def.name,
          role: def.role,
          description: def.description,
          hp: Math.max(0, e.hp),
          maxHp: e.maxHp,
          armor: e.armor,
          speed: e.speed * (this.sim.time < e.slowUntil ? e.slowFactor : 1),
          reward: e.reward,
          threat: def.threat,
          ability: def.ability,
          vulnerabilities: def.vulnerabilities,
          air: e.air,
          boss: !!e.boss,
          effects,
          mutations,
          components,
          selectedComponentId: selectedComp,
          focusMode,
          report,
        },
      };
    }
    const s = this.sim.structures.get(sel.id);
    if (!s) return empty;
    const repairCost = this.sim.repairCostFor(s);
    const panel: StructurePanelInfo = {
      id: s.id,
      kind: s.kind,
      x: s.x,
      y: s.y,
      w: s.w,
      h: s.h,
      hp: Math.max(0, s.hp),
      maxHp: s.maxHp,
      sellValue: s.kind === 'base' ? 0 : this.sim.sellValue(s),
      repairCost,
      canRepair: repairCost > 0 && this.sim.credits >= repairCost,
    };
    const modeState = this.sim.modeState;
    if (modeState) {
      const owner = s.ownerId ? modeState.participants.find((p) => p.id === s.ownerId) : undefined;
      const team = s.teamId ? modeState.teams.find((t) => t.id === s.teamId) : undefined;
      if (owner) panel.ownerName = owner.name;
      if (team) panel.teamName = team.name;
      if (this.sim.isHostileStructure(s)) {
        panel.hostile = true;
        panel.canRepair = false;
        panel.sellValue = 0;
      }
    }
    if (s.kind === 'turret') {
      panel.turret = this.buildTurretPanelInfo(s);
    } else if (s.kind === 'wall') {
      if (s.enemyBarricade) {
        panel.enemyBarricade = {
          tier: s.barricadeTier ?? 1,
          armor: s.armor ?? 0,
          hint: 'Enemy cover barricade. It blocks line of sight and Black Hole pulls, and is immune to conventional ground fire. Destroy it with aircraft (Runway jets / Airbase interceptors) or ground missile towers (Rocket Battery / Plasma Mortar).',
        };
        return { ...empty, structure: panel };
      }
      const level = safeUpgradeLevel(s.level ?? 0);
      const quote = wallUpgradeQuote(level, WALL_COST);
      panel.wall = {
        level,
        armor: s.armor ?? 0,
        hpMult: quote.hpMult,
        nextHpMult: quote.nextHpMult,
        nextArmor: quote.nextArmor,
        upgradeCost: quote.cost,
        totalCost: s.totalCost ?? WALL_COST,
        mountableWeapons: WALL_MOUNTABLE_WEAPONS.filter((w) => canMountWeaponOnWall(w)),
        mountCosts: Object.fromEntries(
          WALL_MOUNTABLE_WEAPONS.filter((w) => canMountWeaponOnWall(w)).map((w) => [
            w,
            this.sim.wallMountCost({ frameId: 'sentry', weaponId: w, modifierId: 'none', policy: 'closest' }),
          ]),
        ),
        mount: s.mount ? this.buildTurretPanelInfo(s.mount, true) : undefined,
      };
    } else if (s.kind === 'defense') {
      const type = s.defenseType as DefenseType;
      const def = DEFENSE_DEFS[type];
      if (def) {
        const st = defenseStats(type, s.upgrades ?? {});
        const upgradeCosts = {} as Record<DefenseUpgradeStat, number>;
        for (const stat of ['damage', 'range', 'frequency', 'efficiency'] as DefenseUpgradeStat[]) {
          upgradeCosts[stat] = defenseUpgradeCost(def, stat, safeUpgradeLevel(s.upgrades?.[stat] ?? 0));
        }
        panel.defense = {
          id: s.id,
          defenseType: type,
          name: def.name,
          category: def.category,
          description: def.description,
          tags: def.tags,
          levels: { ...(s.upgrades ?? {}) },
          upgradeCosts,
          radius: st.radius,
          damage: st.damage,
          interval: st.interval,
          captureRadius: st.captureRadius,
          bladeCount: st.bladeCount,
          rotationSpeed: st.rotationSpeed,
          armorPen: st.armorPen,
          pullStrength: st.pullStrength,
          kills: s.kills ?? 0,
        };
      }
    } else if (s.kind === 'airbase') {
      panel.airbase = { aircraftCount: this.sim.aircraftCount(), capacity: AIRCRAFT_CAPACITY, aircraftCost: AIRCRAFT_COST };
    } else if (s.kind === 'runway') {
      panel.runway = { jets: this.sim.jetsFor(s.id) };
    } else if (s.kind === 'teleporter') {
      const recs: Array<{ id: number; x: number; y: number; distance: number; label: string }> = [];
      for (const r of this.sim.structures.values()) {
        if (r.kind !== 'receiver') continue;
        const distance = Math.round(Math.hypot(r.x - s.x, r.y - s.y) * 10) / 10;
        recs.push({ id: r.id, x: r.x, y: r.y, distance, label: `#${r.id} · (${r.x}, ${r.y}) · ${distance} cells` });
      }
      recs.sort((a, b) => a.distance - b.distance || a.id - b.id);
      panel.teleporter = {
        receiverId: typeof s.receiverId === 'number' ? s.receiverId : null,
        smartRouting: !!s.smartRouting,
        smartCost: TELEPORT_SMART_COST,
        teleports: s.teleports ?? 0,
        rules: { ...(s.rules ?? {}) },
        receivers: recs,
        enemyTypes: ENEMY_ORDER.filter((type) => ENEMIES[type] && !ENEMIES[type].air).map((type) => ({ type, name: ENEMIES[type].name })),
      };
    } else if (s.kind === 'receiver') {
      let linked = 0;
      let smart = 0;
      for (const t of this.sim.structures.values()) {
        if (t.kind !== 'teleporter') continue;
        if (t.receiverId === s.id) linked++;
        if (t.smartRouting && t.rules) {
          for (const target of Object.values(t.rules)) if (target === s.id) smart++;
        }
      }
      panel.receiver = {
        linkedTeleporters: linked + smart,
        smartLinks: smart,
        accessible: this.sim.cellReachesBase(s.x, s.y),
      };
    } else if (s.kind === 'miner') {
      const level = Math.max(0, Math.floor(s.level ?? 0));
      const prestige = Math.max(0, Math.floor(s.prestige ?? 0));
      const nextCost = minerUpgradeCost(level, prestige);
      const dep = this.sim.world.deposits.get(s.depositId) ?? this.sim.world.depositAt(s.x, s.y);
      let threatsNear = 0;
      for (const e of this.sim.enemies.values()) {
        if (!e.alive) continue;
        if (Math.max(Math.abs(Math.floor(e.x) - s.x), Math.abs(Math.floor(e.y) - s.y)) <= MINER_AGGRO_RANGE) threatsNear++;
      }
      const prestigeCost = minerPrestigeCost(level, prestige);
      const nextPrestigeRate = prestigeCost !== null ? minerYieldPerSec(0, prestige + 1, this.sim.wave) : null;
      panel.miner = {
        level,
        maxLevel: MINER_MAX_LEVEL,
        prestige,
        maxPrestige: MINER_MAX_PRESTIGE,
        rate: minerYieldPerSec(level, prestige, this.sim.wave),
        baseRate: minerBaseYieldPerSec(level, prestige),
        nextRate: nextCost !== null ? minerYieldPerSec(level + 1, prestige, this.sim.wave) : null,
        upgradeCost: nextCost,
        prestigeCost,
        nextPrestigeRate,
        waveMultiplier: minerWaveMultiplier(this.sim.wave),
        prestigeMultiplier: minerPrestigeMultiplier(prestige),
        extracted: s.extracted ?? 0,
        depositName: dep ? RESOURCE_INFO[dep.resource].name : 'Resource',
        aggroRange: MINER_AGGRO_RANGE,
        threatsNear,
      };
      if (panel.hostile && modeState) {
        const ownerId = s.ownerId ?? modeState.participants.find((p) => p.teamId !== null && p.teamId === s.teamId)?.id ?? null;
        const defenderIds = modeState.mode === 'team-vs-team'
          ? modeState.participants.filter((p) => p.alive && p.teamId !== null && p.teamId === s.teamId).map((p) => p.id)
          : modeState.participants.filter((p) => p.alive && p.id === ownerId).map((p) => p.id);
        const pooled = this.sim.pooledSamDefense(defenderIds);
        const attacker = this.sim.getMissileState(this.currentPlayerId());
        const canStrike = this.sim.missileWarfareEnabled() && attacker.siloLevel > 0 && attacker.missiles > 0;
        panel.missileTarget = {
          ownerName: panel.ownerName ?? 'Enemy commander',
          teamName: panel.teamName ?? null,
          defenderSamLevel: pooled.samLevel,
          defenderInterceptors: pooled.interceptors,
          attackerSiloLevel: attacker.siloLevel,
          attackerMissiles: attacker.missiles,
          damagePerHit: missileDamagePerHit(attacker.siloLevel),
          canStrike,
          ...(canStrike
            ? {}
            : { reason: attacker.siloLevel < 1 ? 'Build a Missile Silo in the Base panel → Missile Command' : 'No missiles ready — wait for the silo to reload' }),
        };
      }
    } else if (s.kind === 'roadway') {
      const chain = this.sim.roadwayChain(s);
      const level = s.level ?? 0;
      panel.roadway = {
        trapType: s.trapType ?? 'roadway',
        passes: s.passes,
        threshold: this.sim.roadwayThresholdFor(s),
        cooldown: s.cooldown,
        chain,
        proximity: this.sim.roadwayProximity(s),
        stackPenalty: this.sim.roadwayStackPenalty(s),
        snaps: s.snaps,
        level,
        upgradeCost: (s.trapType ?? 'roadway') === 'roadway' && level < 3 ? this.sim.roadwayUpgradeCost(level) : null,
        ...((s.trapType ?? 'roadway') === 'spring_trap'
          ? { springSides: s.springSides ?? 15, springSinceLast: s.springSinceLast ?? 0 }
          : {}),
      };
    }
    return { ...empty, structure: panel };
  }

  private buildFocusInfo(): Snapshot['focus'] {
    const f = this.sim.focus;
    if (!f) return null;
    const e = this.sim.enemies.get(f.enemyId);
    if (!e || !e.alive) return null;
    let componentName: string | null = null;
    if (f.componentId) {
      const c = e.boss?.components.find((x) => x.id === f.componentId);
      if (c && !c.destroyed) componentName = this.sim.componentDef(e, f.componentId)?.name ?? null;
    }
    return { enemyId: f.enemyId, name: ENEMIES[e.type].name, componentId: f.componentId && componentName ? f.componentId : null, componentName, mode: f.mode };
  }

  private buildDeployInfo(): DeployInfo {
    const world = this.sim.world;
    if (!this.sim.deploying) {
      return { active: false, candidate: null, zoneRadius: DEPLOY_ZONE_RADIUS, revealRadius: DEPLOY_REVEAL_RADIUS, nearbyDeposits: [], biomeName: '' };
    }
    const chk = this.sim.canFoundBase(this.deployAnchor.x, this.deployAnchor.y);
    const cx = this.deployAnchor.x + 2;
    const cy = this.deployAnchor.y + 2;
    const deposits = this.sim.deploymentDeposits();
    const nearby = deposits
      .map(({ deposit }) => {
        const dist = Math.min(...deposit.cells.map((c) => Math.hypot(c.x + 0.5 - cx, c.y + 0.5 - cy)));
        const info = RESOURCE_INFO[deposit.resource];
        return {
          id: deposit.id,
          resource: deposit.resource,
          name: info.name,
          colorCss: info.css,
          distance: Math.round(dist * 10) / 10,
          quantity: deposit.quantity,
          cells: deposit.cells.length,
        };
      })
      .filter((d) => d.distance <= DEPLOY_REVEAL_RADIUS)
      .sort((a, b) => a.distance - b.distance);
    const biome = world.biomeAt(cx, cy);
    return {
      active: true,
      candidate: { x: this.deployAnchor.x, y: this.deployAnchor.y, valid: chk.ok, reason: chk.reason, buildableNear: chk.buildableNear },
      zoneRadius: DEPLOY_ZONE_RADIUS,
      revealRadius: DEPLOY_REVEAL_RADIUS,
      nearbyDeposits: nearby,
      biomeName: BIOME_NAMES[biome],
    };
  }

  private buildCombatSnapshot(turrets: TurretSummary[]): CombatSnapshot {
    const sim = this.sim;
    const active = sim.waveActive;
    const combat: WaveCombatStats = active ? sim.waveCombat : sim.lastWaveCombat;
    const scored = turrets.map((t) => ({ ...t, scoredDamage: active ? t.waveDamage : t.lastWaveDamage }));
    const most = scored.filter((t) => t.scoredDamage > 0).sort((a, b) => b.scoredDamage - a.scoredDamage)[0] ?? null;
    const struggling = turrets.filter((t) => t.warning !== null);
    return {
      waveActive: active,
      damage: Math.round(combat.damage),
      kills: combat.kills,
      enemiesRemaining: sim.waveRemaining(),
      bySource: { ...combat.bySource },
      byEnemyType: { ...combat.byEnemyType },
      towers: turrets,
      mostEffective: most ? turrets.find((t) => t.id === most.id) ?? null : null,
      struggling,
      hasWaveData: combat.damage > 0 || combat.kills > 0 || sim.waveActive,
    };
  }

  private currentPlayerId(): string | null {
    if (this.sim.modeState) return this.sim.activePlayerId ?? this.controller.connection()?.playerId ?? this.sim.modeState.participants[0]?.id ?? null;
    return null;
  }

  /** True when a simulation event's playerId refers to the local human player. */
  private isOwnPlayerKey(playerId: string): boolean {
    if (!this.sim.modeState) return true; // solo: the only human controls every wallet key
    const self = this.controller.connection()?.playerId ?? this.sim.activePlayerId;
    return Boolean(self && playerId === self);
  }

  /** Lock status for every research-gated placement feature for the acting player. */
  private buildFeatureStatuses(): Record<string, FeatureLockStatus> {
    const stages = this.sim.getPlayerResearchStages(this.currentPlayerId());
    const unlockedSet = stages === null ? null : getUnlockedFeatures(stages);
    const out: Record<string, FeatureLockStatus> = {};
    for (const [feature, stage] of getFeatureStageMap()) {
      out[feature] = {
        feature,
        gated: true,
        unlocked: unlockedSet === null ? true : unlockedSet.has(feature),
        stageId: stage.id,
        stageName: stage.name,
        rpCost: stage.cost,
      };
    }
    return out;
  }

  private buildMissileCommand(): MissileCommandInfo {
    const st = this.sim.getMissileState(this.currentPlayerId());
    return {
      enabled: this.sim.missileWarfareEnabled(),
      siloLevel: st.siloLevel,
      siloMaxLevel: MISSILE_SILO_MAX_LEVEL,
      siloUpgradeCost: missileSiloUpgradeCost(st.siloLevel),
      missiles: st.missiles,
      missileCap: missileStockCap(st.siloLevel),
      missileRegenSeconds: missileProductionSeconds(st.siloLevel),
      samLevel: st.samLevel,
      samMaxLevel: SAM_MAX_LEVEL,
      samUpgradeCost: samUpgradeCost(st.samLevel),
      interceptors: st.interceptors,
      interceptorCap: samStockCap(st.samLevel),
      samRegenSeconds: missileProductionSeconds(st.samLevel),
      damagePerHit: missileDamagePerHit(st.siloLevel),
    };
  }

  private buildSnapshot(): Snapshot {
    const sim = this.sim;
    const world = sim.world;
    const now = performance.now();
    const activeToasts: ToastItem[] = this.toasts.filter((t) => t.expires > now).map((t) => ({ id: t.id, text: t.text, tone: t.tone }));
    const panels = this.modal === 'none' || this.modal === 'tower' ? this.buildSelectionPanels() : { enemy: null, structure: null, deposit: null, obstacle: null };
    const base = sim.localBase() ?? sim.structures.get(sim.baseId);
    const baseHp = base ? Math.max(0, Math.round(base.hp)) : sim.rules.baseHealth;
    const baseMax = base ? base.maxHp : sim.rules.baseHealth;
    const repairBaseCost = base ? sim.repairCostFor(base) : 0;

    let turretCount = 0;
    let wallCount = 0;
    let upgradesBought = 0;
    const turrets: TurretSummary[] = [];
    for (const st of sim.structures.values()) {
      if (st.kind === 'wall') wallCount++;
      else if (st.kind === 'turret') {
        turretCount++;
        upgradesBought += st.upgrades.damage + st.upgrades.rate + st.upgrades.range;
        turrets.push({
          id: st.id,
          weaponId: st.config.weaponId,
          weaponName: WEAPONS[st.config.weaponId].name,
          frameId: st.config.frameId,
          frameName: FRAMES[st.config.frameId].name,
          upgrades: { ...st.upgrades },
          totalCost: st.totalCost,
          damageDealt: Math.round(st.damageDealt),
          waveDamage: Math.round(st.waveDamage),
          lastWaveDamage: Math.round(st.lastWaveDamage),
          kills: st.kills,
          shotsFired: st.shotsFired,
          shotsHit: st.shotsHit,
          accuracy: accuracyLabel(st.shotsFired, st.shotsHit),
          warning: sim.getTurretWarning(st),
        });
      }
    }

    const exploreSpan = world.deploying ? DEPLOY_REVEAL_RADIUS * 2 + 1 : world.exploreSpan();
    const exploreCost = sim.exploreCost();
    const exploration: ExplorationInfo = {
      radius: world.deploying ? DEPLOY_REVEAL_RADIUS : world.exploreRadius,
      tier: world.exploreTier,
      span: exploreSpan,
      label: `${exploreSpan}×${exploreSpan} cells`,
      cost: exploreCost,
      affordable: !world.deploying && sim.status === 'playing' && sim.credits >= exploreCost,
    };
    const draftStats = computeTurretStats(this.towerDraft, emptyUpgrades());
    const draftCost = this.sim.costFor('turret', this.towerDraft);

    return {
      revision: this.revision,
      startingCredits: sim.rules.startingCredits,
      credits: Math.round(sim.credits),
      turretCount,
      wallCount,
      upgradesBought,
      turrets,
      baseHp,
      baseMaxHp: baseMax,
      wave: sim.wave,
      totalWaves: sim.rules.totalWaves,
      waveActive: sim.waveActive,
      waveRemaining: sim.waveRemaining(),
      enemiesAlive: sim.enemies.size,
      status: sim.status,
      rules: sim.rules,
      paused: this.controller.local
        ? (!sim.deploying && this.isPaused())
        : Boolean(this.controller.connection()?.paused && sim.status === 'playing' && sim.modeState && (sim.modeState.mode === 'pvp' || sim.modeState.mode === 'team-vs-team')),
      speed: this.controller.local ? this.speed : this.controller.connection()?.speed ?? 1,
      autoWaves: this.controller.local ? this.autoWaves : this.controller.connection()?.autoWaves ?? false,
      autoWaveIn: (() => {
        const on = this.controller.local ? this.autoWaves : this.controller.connection()?.autoWaves ?? false;
        if (!on || sim.deploying || sim.waveActive || sim.status !== 'playing') return 0;
        return Math.max(0, this.controller.local ? this.autoWaveIn : this.controller.connection()?.autoWaveIn ?? 0);
      })(),
      touchMode: this.ghostConfirmMode,
      buildTool: this.buildTool
        ? this.buildTool.kind === 'turret'
          ? { kind: 'turret', config: { ...this.buildTool.config } }
          : this.buildTool.kind === 'trap'
            ? { kind: 'trap', trap: this.buildTool.trap, ...(this.buildTool.springSides !== undefined ? { springSides: this.buildTool.springSides } : {}) }
            : this.buildTool.kind === 'defense'
              ? { kind: 'defense', defenseType: this.buildTool.defenseType }
              : this.buildTool.kind === 'terrain'
                ? { kind: 'terrain', terrain: this.buildTool.terrain }
                : { kind: this.buildTool.kind }
        : null,
      towerDraft: { ...this.towerDraft },
      towerDraftStats: draftStats,
      towerDraftCost: draftCost,
      towerCostMult: this.sim.towerCostMultiplier(),
      modTowers: collectModTowers(this.sim.towerCount()),
      hover: this.hoverInfo,
      selection: this.selection,
      selectedEnemy: panels.enemy,
      selectedStructure: panels.structure,
      selectedDeposit: panels.deposit,
      selectedObstacle: panels.obstacle,
      focus: this.buildFocusInfo(),
      exploration,
      deploy: this.buildDeployInfo(),
      repairBaseCost,
      canRepairBase: repairBaseCost > 0 && sim.credits >= repairBaseCost,
      aircraftEnabled: sim.rules.aircraftEnabled,
      hasAirbase: sim.firstAirbase() !== null,
      aircraftCount: sim.aircraftCount(),
      aircraftCapacity: AIRCRAFT_CAPACITY,
      aircraftCost: AIRCRAFT_COST,
      teleporterCount: sim.teleporterCount(),
      teleporterMax: TELEPORT_MAX,
      nextTeleporterCost: teleporterCost(sim.teleporterCount()),
      receiverCount: sim.receiverCount(),
      receiverCost: RECEIVER_COST,
      preview: planWave(sim.wave, sim.rules),
      waveEnemyCount: waveEnemyCount(sim.wave, sim.rules),
      toasts: activeToasts,
      modal: this.modal,
      summary: this.summary,
      stats: sim.stats,
      waveHistory: sim.waveHistory,
      audioEnabled: this.audio.enabled,
      damageNumbersEnabled: this.damageNumbersEnabled,
      baseFlash: this.baseFlash,
      waveFlash: this.waveFlash,
      policyOptions: POLICY_OPTIONS,
      sellRefundPct: SELL_REFUND,
      wallCost: WALL_COST,
      combat: this.buildCombatSnapshot(turrets),
      analysis: buildCombatAnalysis(sim),
      features: this.buildFeatureStatuses(),
      missileCommand: this.buildMissileCommand(),
      fieldResearch: sim.getFieldResearchState(this.currentPlayerId()),
      trialAmmo: sim.getTrialAmmo(this.currentPlayerId()),
      versusMode: sim.modeState?.mode === 'pvp' || sim.modeState?.mode === 'team-vs-team',
      blackholePreview: this.buildBlackholePreview(),
      connection: this.controller.connection(),
    };
  }
}

export { UPGRADE_INFO, computeTurretStats, emptyUpgrades };
export type { SoundName, WaveCombatStats };
