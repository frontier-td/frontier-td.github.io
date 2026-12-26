// Core data types shared by the simulation, renderer and UI.
// Nothing in src/sim imports React or Three.js.

export interface Vec2 {
  x: number;
  y: number;
}

export type SimStatus = 'playing' | 'victory' | 'defeat';

/** Enemy glow immunities. Each maps to a tower damage family/counterpart. */
export type MutationId = 'kinetic' | 'laser' | 'plasma' | 'flame' | 'cryo' | 'saw' | 'wind' | 'radiation' | 'shock' | 'void';

/** Real multiplayer rules families. `solo` is the single-player Arcade/Local simulation. */
export type GameModeId = 'solo' | 'team-survival' | 'pvp' | 'team-vs-team';

export type ModeTeamId = 'alpha' | 'beta' | 'co-op';

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** Configurable world-generation feature rates (normalised by src/sim/worldGen.ts). */
export interface WorldGenConfig {
  /** Multiplier on random minable resource deposit formations per chunk (0 = none, 1 = default, up to 3). */
  depositRate: number;
  /** Multiplier on natural obstacle formations per chunk (0 = none, 1 = default, up to 2). */
  obstacleRate: number;
  /** Multiplier on natural hazard pools (lava in volcanic biomes, deep pools in swamps; 0 = none, up to 2.5). */
  hazardRate: number;
  /** How many fixed starter resource deposits are generated near the deployment zone (0–4). */
  starterDeposits: number;
  /** Force one biome everywhere (0–6); omitted means mixed procedural regions. */
  biome?: BiomeId;
}

export interface GameRules {
  presetId: string;
  presetName: string;
  /** Explicit rules family. Omitted in legacy saves, which behave as solo/shared-base. */
  gameMode?: GameModeId;
  startingCredits: number;
  baseHealth: number;
  /** 0 means endless. */
  totalWaves: number;
  /** Aircraft are strictly opt-in. Enables the Airbase and enemy air raids. */
  aircraftEnabled: boolean;
  /** Enemy health/damage scaling multiplier (0.7 - 1.5). */
  enemyScaling: number;
  /** World generation / RNG seed. */
  seed: number;
  /** Configurable world-generation feature rates (omitted legacy saves use defaults). */
  worldGen?: WorldGenConfig;
  /** Mod ids enabled for this match by the multiplayer host (optional; core-only when absent). */
  enabledMods?: string[];
}

// ---------------------------------------------------------------------------
// World / biomes / resources
// ---------------------------------------------------------------------------

export type BiomeId = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type TerrainKind = 0 | 1 | 2; // 0 = ground, 1 = rough, 2 = hazard

// Entity identifiers are namespaced strings in the data-driven content registry
// (`core:scout`, `community:frost-golem`, ...). Legacy bare core ids remain valid
// lookup aliases through the content facade.
export type ResourceType = string;

export interface Coord {
  x: number;
  y: number;
}

export type ObstacleKind = 'rock' | 'ice' | 'obsidian' | 'vegetation' | 'crater_rock';

export interface Obstacle {
  id: string;
  kind: ObstacleKind;
  biome: BiomeId;
  name: string;
  cells: Coord[];
  destructible: boolean;
  hp: number;
  maxHp: number;
  armour: number;
}

export interface Deposit {
  id: string;
  resource: ResourceType;
  biome: BiomeId;
  name: string;
  cells: Coord[];
  quantity: number;
  starter: boolean;
}

export interface SerializedWorld {
  seed: number;
  baseX: number | null;
  baseY: number | null;
  exploreCenterX: number;
  exploreCenterY: number;
  exploreRadius: number;
  exploreTier: number;
  /** Obstacle id -> remaining hp for any obstacle that has been damaged or destroyed. */
  obstacleMods: Record<string, number>;
}

// ---------------------------------------------------------------------------
// Towers
// ---------------------------------------------------------------------------

export type Policy = 'closest' | 'strongest' | 'weakest' | 'fastest' | 'siege_first';
export type TargetingMode = 'autonomous' | 'priority' | 'exclusive';
export type FrameId = string;
export type WeaponId = string;
export type ModifierId = string;
export type WeaponFamily = 'kinetic' | 'laser' | 'plasma' | 'flame' | 'cryo' | 'saw' | 'wind' | (string & {});
export type UpgradeStat = 'damage' | 'rate' | 'range' | 'velocity' | 'accuracy' | 'reload' | 'magazine' | 'crit' | 'ammoPotency';
export type AmmoId = string;

export interface TurretConfig {
  frameId: FrameId;
  weaponId: WeaponId;
  modifierId: ModifierId;
  policy: Policy;
  /** Equipped ammunition type; defaults to standard when omitted (legacy saves). */
  ammoId?: AmmoId;
}

export interface TurretUpgrades {
  damage: number;
  rate: number;
  range: number;
  /** Additional unlimited upgrade tracks (optional for legacy saves/tests). */
  velocity?: number;
  accuracy?: number;
  reload?: number;
  magazine?: number;
  crit?: number;
  ammoPotency?: number;
}

export interface FrameDef {
  id: FrameId;
  name: string;
  cost: number;
  hp: number;
  damageMult: number;
  rateMult: number;
  rangeMult: number;
  turnRate: number;
  description: string;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  family: WeaponFamily;
  techBand: string;
  cost: number;
  damage: number;
  fireRate: number;
  range: number;
  projectileSpeed: number;
  splash: number;
  armorPen: number;
  critChance: number;
  critMult: number;
  canHitAir: boolean;
  requiresLos: boolean;
  homing: boolean;
  description: string;
  color: string;
  /** Built-in elemental effect that overrides the selected payload (e.g. flamethrower always ignites). */
  innateModifier?: ModifierId;
  /** Specialist anti-air tower: hidden from menus when the optional aircraft system is disabled. */
  airSpecialist?: boolean;
  /** Projectile definition id used by the content registry. */
  projectileRef?: string;
  /** Ability definitions triggered by this weapon. */
  abilityRefs?: string[];
  /** Research technology that unlocks or governs this weapon. */
  researchRef?: string;
  /** Named damage-tier path (e.g. saw blade teeth). */
  upgradePath?: string[];
}

export interface ModifierDef {
  id: ModifierId;
  name: string;
  cost: number;
  damageMult: number;
  burnDps: number;
  burnDuration: number;
  slowFactor: number;
  slowDuration: number;
  description: string;
}

export interface TurretStats {
  damage: number;
  fireRate: number;
  range: number;
  projectileSpeed: number;
  splash: number;
  armorPen: number;
  critChance: number;
  critMult: number;
  canHitAir: boolean;
  requiresLos: boolean;
  homing: boolean;
  burnDps: number;
  burnDuration: number;
  slowFactor: number;
  slowDuration: number;
  turnRate: number;
  /** Nominal single-target damage per second, before armour and crits. */
  dps: number;
  /** Effective accuracy: bonus critical chance from the Accuracy upgrade. */
  accuracyCritBonus?: number;
  /** Magazine size (0 = not applicable) and reload duration in seconds. */
  magazineSize?: number;
  reloadTime?: number;
  /** Effective turret turn rate after accuracy upgrades. */
  turnRateAccuracy?: number;
}

export interface TurretMetrics {
  /** Seconds of relevant opportunity observed. */
  time: number;
  eligibleTime: number;
  blockedTime: number;
  incompatibleTime: number;
  shots: number;
  hits: number;
  damage: number;
  /** Raw damage lost to armour/shields on direct hits. */
  mitigated: number;
}

export interface TowerWarning {
  code: 'armour' | 'blocked' | 'incompatible' | 'low_damage';
  title: string;
  detail: string;
  suggestion: string;
  critical: boolean;
}

// ---------------------------------------------------------------------------
// Structures
// ---------------------------------------------------------------------------

export type StructureKind = 'base' | 'wall' | 'turret' | 'airbase' | 'roadway' | 'defense' | 'runway' | 'teleporter' | 'receiver' | 'miner';

/** Drivable trap variants laid with Build → Traps (core ids and registered mod traps). */
export type TrapKind = string;

export interface StructureCommon {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  /** Player who paid for this structure (multiplayer income/ownership). */
  ownerId?: string;
  /** Team that owns this structure (Team vs Team bases). */
  teamId?: string;
}

export interface BaseStructure extends StructureCommon {
  kind: 'base';
}

export interface WallStructure extends StructureCommon {
  kind: 'wall';
  totalCost?: number;
  /** Progressive fortification level (unlimited). */
  level?: number;
  /** Damage-resistance fraction granted by fortification levels. */
  armor?: number;
  /** Optional wall-mounted weapon using the normal turret simulation. */
  mount?: TurretStructure;
  /** Mode-generated uncrossable divider wall separating player/team territories. */
  divider?: boolean;
  /** Enemy-placed cover barricade: passable to enemies, blocks line of sight and can only be destroyed by aircraft or missile towers. */
  enemyBarricade?: boolean;
  /** Fortification tier of an enemy barricade (grows over waves). */
  barricadeTier?: number;
}

export interface TurretStructure extends StructureCommon {
  kind: 'turret';
  config: TurretConfig;
  upgrades: TurretUpgrades;
  totalCost: number;
  /** One-time unlocked ammunition types for this weapon (standard always included). */
  ammoUnlocked?: AmmoId[];
  /** Runtime magazine state. */
  magazineLeft?: number;
  reloadTimer?: number;
  cooldown: number;
  angle: number;
  targetId: number | null;
  thinkTimer: number;
  shotsFired: number;
  shotsHit: number;
  kills: number;
  damageDealt: number;
  waveDamage: number;
  lastWaveDamage: number;
  metrics: TurretMetrics;
  lastMetrics: TurretMetrics;
}

export interface AirbaseStructure extends StructureCommon {
  kind: 'airbase';
  totalCost: number;
}

/** Player-built airfield strip (4×2). Independent of the aircraft rule, research-gated, stackable; launches two jets on completion. */
export interface RunwayStructure extends StructureCommon {
  kind: 'runway';
  totalCost: number;
}

/** Drivable warp gate (1×1). Ground vehicles crossing it are teleported to its linked receiver. */
export interface TeleporterStructure extends StructureCommon {
  kind: 'teleporter';
  totalCost: number;
  /** Default destination receiver; null when unlinked. */
  receiverId: number | null;
  /** Expensive Smart Routing upgrade: per-vehicle-type destination overrides (enemy type -> receiver id). */
  smartRouting?: boolean;
  rules?: Record<EnemyType, number>;
  /** Vehicles teleported through this gate. */
  teleports?: number;
}

/** Exit pad (1×1) for teleporters. Must always keep an open route to the command base. */
export interface ReceiverStructure extends StructureCommon {
  kind: 'receiver';
  totalCost: number;
}

/**
 * Resource Miner built on a resource deposit cell. Extracts credits into the player's bank
 * over time (upgradable yield) and is targeted by enemies that come within 5 grid squares.
 */
export interface MinerStructure extends StructureCommon {
  kind: 'miner';
  totalCost: number;
  /** Upgrade level 0..MINER_MAX_LEVEL; each level raises extraction rate. */
  level: number;
  /** Prestige tier 0..MINER_MAX_PRESTIGE; each tier multiplies yield and resets level to 0 on promotion. */
  prestige?: number;
  /** World deposit id under this miner. */
  depositId: string;
  /** Fractional credit remainder carried between ticks. */
  buffer?: number;
  /** Lifetime credits extracted by this miner. */
  extracted?: number;
}

/** Disguised road trap: vehicles drive over it; every Nth vehicle is snapped away. */
export interface RoadwayStructure extends StructureCommon {
  kind: 'roadway';
  /** Which drivable trap this tile is (defaults to the vanishing roadway). */
  trapType: TrapKind;
  /** Spring trap: bitmask of sides with springs (1=N, 2=E, 4=S, 8=W). */
  springSides?: number;
  /** Spring trap: ground vehicles that crossed since the last spring trigger (0-4). */
  springSinceLast?: number;
  totalCost: number;
  /** Vehicles counted toward the next snap. */
  passes: number;
  /** Seconds until re-armed after a snap. */
  cooldown: number;
  /** Enemy ids currently standing on this tile (each vehicle counts once per pass). */
  seen: number[];
  /** Snap count so far. */
  snaps: number;
  /** Upgrade level 0-3; each level offsets the late-wave slowdown penalty by one vehicle. */
  level: number;
}

export interface DefenseStructure extends StructureCommon {
  kind: 'defense';
  defenseType: string;
  totalCost: number;
  /** Kills credited to this static tower. */
  kills?: number;
  upgrades: Record<string, number>;
  cooldown: number;
  angle: number;
  /** Rotation for blades, accumulator for pulses and contact timers. */
  spin?: number;
  hitTimers?: Record<number, number>;
  lastTargetId?: number | null;
}

export type Structure = BaseStructure | WallStructure | TurretStructure | AirbaseStructure | RunwayStructure | TeleporterStructure | ReceiverStructure | MinerStructure | RoadwayStructure | DefenseStructure;

// ---------------------------------------------------------------------------
// Enemies
// ---------------------------------------------------------------------------

export type EnemyType = string;
export type BossEffect = 'engine' | 'shield' | 'cannon' | 'core';

export interface BossComponentDef {
  id: string;
  name: string;
  /** Offset in cells from the boss centre, un-rotated. */
  ox: number;
  oy: number;
  radius: number;
  hp: number;
  effect: BossEffect;
  description: string;
  effectLabel: string;
}

export interface BossDef {
  name: string;
  title: string;
  components: BossComponentDef[];
}

export interface EnemyDef {
  type: EnemyType;
  name: string;
  role: string;
  hp: number;
  speed: number;
  armor: number;
  reward: number;
  baseDamage: number;
  attackInterval: number;
  attackRange: number;
  size: number;
  air: boolean;
  saboteur: boolean;
  threat: number;
  description: string;
  ability: string;
  vulnerabilities: string;
  /** Damage a saboteur deals to a wall per sabotage tick. */
  wallDamage: number;
  wallInterval: number;
  /** Bomber payload against walls. */
  bombDamage: number;
  bombInterval: number;
  bombRadius: number;
  boss?: BossDef;
}

export interface BossComponentState {
  id: string;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface BossState {
  components: BossComponentState[];
  shieldActive: boolean;
  speedDebuff: number;
  damageDebuff: number;
  coreDetonated: boolean;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  wave: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  armor: number;
  /** Effective movement speed in cells/sec (includes permanent boss debuffs). */
  speed: number;
  baseSpeed: number;
  air: boolean;
  size: number;
  angle: number;
  reward: number;
  baseDamage: number;
  attackInterval: number;
  attackRange: number;
  attackTimer: number;
  gate: number;
  path: Vec2[] | null;
  pathVersion: number;
  pathIndex: number;
  pathCost: number;
  thinkTimer: number;
  blockedTime: number;
  wallAttackTimer: number;
  obstacleAttackTimer: number;
  bombTimer: number;
  slowUntil: number;
  slowFactor: number;
  burnUntil: number;
  burnDps: number;
  burnTick: number;
  burnSourceId: number | null;
  lastHitSourceId: number | null;
  reachedBase: boolean;
  alive: boolean;
  /** Base this enemy marches on (defaults to the primary base for legacy/single-base play). */
  targetBaseId?: number;
  /** Rare mutation immunities shown as coloured glows; absent/empty for normal enemies. */
  mutations?: MutationId[];
  /** Adaptive enemies deploy battlefield countermeasures (voltage grounding against Electrical Gates). */
  adaptive?: boolean;
  /** Timestamp until which an adaptive enemy is grounded against Electrical Gate shocks. */
  groundedUntil?: number;
  /** Cooldown before the next rocket-escape jet burst out of a Black Hole field. */
  rocketCooldown?: number;
  /** Timestamp until which a high-speed rocket-escape crash leaves the enemy dazed. */
  dazedUntil?: number;
  /** Speed multiplier while dazed (reduced effectiveness also halves outgoing damage). */
  dazedFactor?: number;
  /** Active lateral overtaking lane sign (-1/left, +1/right) and expiry for smarter traffic. */
  overtakeDir?: number;
  overtakeUntil?: number;
  boss?: BossState;
  /** Ammunition status effects (all optional so legacy saves load unchanged). */
  corrodeUntil?: number;
  corrodeDps?: number;
  corrodeStacks?: number;
  corrodeTick?: number;
  empUntil?: number;
  frozenUntil?: number;
  /** Pending capture by a singularity / black hole (prevents duplicate kill credit). */
  capturedAt?: number;
  /** Last damage type/source that actually hurt this enemy (used for challenge tracking). */
  lastDamageKind?: string;
  lastDamageSource?: string;
  /** Cooldown timestamp for repeated singularity core bursts. */
  nextGravityBurst?: number;
  /** Cannot be teleported again before this simulation time (prevents endless pad loops). */
  teleportReadyAt?: number;
  /** Stacked knockback resistance from repeated wind pushes (diminishing returns); decays over time. */
  knockbackResist?: number;
  /** Simulation time of the last wind push, used to decay knockbackResist. */
  knockbackLastAt?: number;
}

export interface PlayerAircraft {
  id: number;
  x: number;
  y: number;
  angle: number;
  cooldown: number;
  targetId: number | null;
  orbitAngle: number;
  /** Source hangar structure id (Airbase for interceptors, Runway for jets). */
  airbaseId: number;
  /** Jet patrol target / enemy barricade target. */
  barricadeTargetId?: number | null;
  /** Interceptors orbit the base; jets patrol their runway and hunt across a wider radius. */
  kind?: 'interceptor' | 'jet';
}

// ---------------------------------------------------------------------------
// Projectiles, focus orders, events, stats
// ---------------------------------------------------------------------------

export interface Projectile {
  id: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  targetId: number;
  componentId: string | null;
  speed: number;
  splash: number;
  damage: number;
  armorPen: number;
  modifierId: ModifierId;
  family: WeaponFamily;
  weaponId: WeaponId;
  homing: boolean;
  crit: boolean;
  sourceId: number;
  life: number;
  /** Enemies already cut by a spinning saw blade (so each blade hits each target once). */
  hitIds?: number[];
  /** Ammunition type in flight. */
  ammoId?: AmmoId;
  /** Alternating colour flag for tracer rounds. */
  tracerAlt?: boolean;
  /** Ammunition potency at the moment of firing. */
  ammoPotency?: number;
}

export interface FocusOrder {
  enemyId: number;
  componentId: string | null;
  mode: Exclude<TargetingMode, 'autonomous'>;
}

export type EligibilityReason = 'ok' | 'incompatible' | 'out_of_range' | 'blocked' | 'component_destroyed';

export interface Eligibility {
  eligible: boolean;
  reason: EligibilityReason;
  distance: number;
}

export type DamageKind = 'kinetic' | 'laser' | 'plasma' | 'flame' | 'cryo' | 'saw' | 'wind' | 'shock' | 'radiation' | 'void' | 'blade' | 'acid';
export type ImpactKind = DamageKind | 'explosion';

export type SimEvent =
  | { type: 'shot'; family: WeaponFamily; beam: boolean; fromX: number; fromY: number; toX: number; toY: number; color: string; sourceId?: number }
  | { type: 'impact'; x: number; y: number; radius: number; kind: ImpactKind }
  | { type: 'bomb'; x: number; y: number; radius: number }
  | { type: 'kill'; enemyType: EnemyType; x: number; y: number; reward: number; boss: boolean; sourceWeaponId?: WeaponId }
  | { type: 'damage'; targetId: number; x: number; y: number; amount: number; sourceId: number; kind: DamageKind; crit: boolean; isDot?: boolean }
  | { type: 'baseHit'; damage: number; x: number; y: number }
  | { type: 'wallHit'; x: number; y: number; by: 'saboteur' | 'aircraft' }
  | { type: 'wallDestroyed'; x: number; y: number; by: 'saboteur' | 'aircraft' }
  | { type: 'structureHit'; x: number; y: number; by: 'saboteur' | 'rocket' | 'missile' | 'aircraft' }
  | { type: 'structureDestroyed'; id: number; kind: StructureKind; x: number; y: number; by: 'saboteur' | 'rocket' | 'missile' | 'aircraft'; name: string }
  | { type: 'roadwaySnap'; x: number; y: number; enemyType: EnemyType; boss: boolean; chained: number; threshold: number }
  | { type: 'trapTrigger'; x: number; y: number; trapType: TrapKind; enemyType: EnemyType | null }
  | { type: 'springLaunch'; x: number; y: number; side: 'north' | 'east' | 'south' | 'west'; enemyType: EnemyType; distance: number }
  | { type: 'immune'; targetId: number; x: number; y: number; mutation: MutationId; kind: DamageKind | string }
  | { type: 'rocketEscape'; x: number; y: number; toX: number; toY: number; enemyType: EnemyType }
  | { type: 'missileUpgrade'; playerId: string; kind: 'silo' | 'sam'; level: number }
  | { type: 'missileLaunch'; playerId: string; targetId: number; fromX: number; fromY: number; x: number; y: number; count: number }
  | { type: 'missileIntercept'; x: number; y: number; count: number }
  | { type: 'missileImpact'; x: number; y: number; count: number; damage: number }
  | { type: 'barricadePlace'; x: number; y: number }
  | { type: 'grounded'; x: number; y: number; enemyType: EnemyType }
  | { type: 'teleport'; enemyId: number; enemyType: EnemyType; teleporterId: number; receiverId: number; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'obstacleHit'; x: number; y: number; by: 'siege' | 'colossus' }
  | { type: 'obstacleDestroyed'; id: string; x: number; y: number; name: string }
  | { type: 'pulse'; x: number; y: number; radius: number; kind: 'radiation' | 'push' | 'blackhole' | 'void' | 'frost' | 'fracture' | 'singularity' | 'blades' | 'gate' | 'annihilation'; color?: string }
  | { type: 'arc'; fromX: number; fromY: number; toX: number; toY: number; color: string }
  | { type: 'terrain'; x: number; y: number; terrain: 'water' | 'lava' | 'clear' }
  | { type: 'status'; x: number; y: number; status: 'emp' | 'frozen' | 'corroded' | 'pull'; radius?: number }
  | { type: 'componentDestroyed'; enemyId: number; componentId: string; name: string; x: number; y: number }
  | { type: 'componentHit'; enemyId: number; componentId: string }
  | { type: 'place'; kind: StructureKind; x: number; y: number; entityId?: string }
  | { type: 'sell'; x: number; y: number }
  | { type: 'upgrade'; x: number; y: number; entityId?: string; structureKind?: StructureKind }
  | { type: 'researchUnlock'; stageId: string; name: string; playerId: string }
  | { type: 'fieldResearchPoint'; playerId: string; amount: number; total: number; wave: number }
  | { type: 'fieldResearchUnlock'; nodeId: string; name: string; playerId: string; points: number }
  | { type: 'ammoTrial'; ammoId: string; playerId: string; cost: number }
  | { type: 'spawn'; x: number; y: number; boss: boolean }
  | { type: 'focus'; enemyId: number | null; mode: TargetingMode }
  | { type: 'waveStart'; wave: number }
  | { type: 'waveClear'; wave: number; bonus: number }
  | { type: 'gameOver'; victory: boolean }
  | { type: 'basePlaced'; x: number; y: number }
  | { type: 'explore'; radius: number; cost?: number }
  | { type: 'toast'; text: string; tone: 'info' | 'warn' | 'good' };

export interface SimStats {
  damageDealt: number;
  damageBySource: Record<string, number>;
  kills: number;
  killsByType: Record<string, number>;
  /** Mutation glows encountered on spawned enemies (mutation id -> count). */
  mutationsSeen?: Record<string, number>;
  /** Adaptive enemies encountered. */
  adaptiveSeen?: number;
  creditsEarned: number;
  creditsSpent: number;
  killCredits: number;
  baseDamageTaken: number;
  enemiesReachedBase: number;
  wallsBuilt: number;
  wallsLost: number;
  wallsLostToSaboteur: number;
  wallsLostToAircraft: number;
  obstaclesDestroyed: number;
  wavesCleared: number;
  shotsFired: number;
  componentKills: number;
  timePlayed: number;
}

export interface WaveRecord {
  wave: number;
  duration: number;
  kills: number;
  baseDamage: number;
  creditsEarned: number;
  bonus: number;
}

export interface WaveCombatStats {
  damage: number;
  kills: number;
  bySource: Record<string, number>;
  byEnemyType: Record<string, number>;
}

export interface WavePreview {
  wave: number;
  entries: { type: EnemyType; name: string; count: number }[];
  boss: boolean;
}

// ---------------------------------------------------------------------------
// Serialization shapes
// ---------------------------------------------------------------------------

export interface SpawnEntry {
  time: number;
  type: EnemyType;
  gate: number;
  /** Set when the wave is duplicated toward multiple bases in divided modes. */
  targetBaseId?: number;
}

/** One player's strategic missile silo and surface-to-air counter state (PvP / Team vs Team). */
export interface PlayerMissileState {
  /** Offensive missile silo level (0 = not built, max MISSILE_SILO_MAX_LEVEL). */
  siloLevel: number;
  /** Offensive missiles currently stocked (max 2 + 2 × siloLevel). */
  missiles: number;
  /** Surface-to-air missile level (0 = not built, max SAM_MAX_LEVEL). */
  samLevel: number;
  /** Interceptor missiles currently stocked (max 2 + 2 × samLevel). */
  interceptors: number;
  /** Simulation timestamp of the next offensive missile production tick. */
  nextMissileAt: number;
  /** Simulation timestamp of the next interceptor production tick. */
  nextInterceptorAt: number;
}

/** One player's state inside a multiplayer mode. */
export interface ModeParticipant {
  id: string;
  name: string;
  teamId: string | null;
  alive: boolean;
  /** Base this player defends (same id for team-mates in Team vs Team). */
  baseId: number | null;
  territoryId: string | null;
}

/** A fair, contiguous slice of the shared canvas owned by a player or team. */
export interface TerritoryState {
  id: string;
  ownerIds: string[];
  teamId: string | null;
  color: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  baseId: number;
  dividerX: number | null;
}

export interface ModeTeamState {
  id: string;
  name: string;
  color: string;
  playerIds: string[];
}

export interface ModeState {
  mode: Exclude<GameModeId, 'solo'>;
  participants: ModeParticipant[];
  teams: ModeTeamState[];
  territories: TerritoryState[];
  /** PvP winners: player ids that won the match. */
  winnerIds: string[];
  /** Team vs Team winners: team ids that won the match. */
  winnerTeamIds: string[];
  /** True once the match outcome has been decided. */
  resolved: boolean;
}

export interface SerializedSim {
  version: 2;
  rules: GameRules;
  rngState: number;
  time: number;
  tick: number;
  credits: number;
  nextId: number;
  gridVersion: number;
  world: SerializedWorld;
  structures: Structure[];
  enemies: Enemy[];
  projectiles: Projectile[];
  playerAircraft: PlayerAircraft[];
  focus: FocusOrder | null;
  status: SimStatus;
  wave: number;
  waveActive: boolean;
  spawnQueue: SpawnEntry[];
  spawnCursor: number;
  waveClock: number;
  waveTotal: number;
  waveSpawned: number;
  waveKilled: number;
  waveLeaked: number;
  waveStartTime: number;
  waveStartBaseDamage: number;
  waveRewardCredits: number;
  waveCombat: WaveCombatStats;
  lastWaveCombat: WaveCombatStats;
  stats: SimStats;
  waveHistory: WaveRecord[];
  /** Per-player wallets (keyed by participant id) in multiplayer modes. Optional for legacy saves. */
  wallets?: Record<string, number>;
  /** Multiplayer mode roster, territories, team ownership and winners. */
  modeState?: ModeState | null;
  /** Per-player unlocked research stage ids (absent = legacy all-unlocked gating). */
  researchStages?: Record<string, string[]>;
  /** Per-run Field Research state keyed by player wallet id (resets each new game). */
  fieldResearch?: Record<string, { points: number; nodes: string[] }>;
  /** Per-run temporarily trialed ammunition ids keyed by player wallet id. */
  trialAmmo?: Record<string, string[]>;
  /** PvP / Team-vs-Team strategic missile silo and SAM state per participant. */
  missileStates?: Record<string, PlayerMissileState>;
  /** Engineered terrain blocks (optional for legacy saves). */
  terrain?: Array<{ x: number; y: number; type: 'water' | 'lava' }>;
  /** Per-run challenge/tactical counters (optional for older saves). */
  runMetrics?: {
    combatTowersPeak: number;
    turretsBuilt: number;
    defensesBuilt: number;
    wallMountsBuilt: number;
    ammoUsed: string[];
    killsByCategory: Record<string, number>;
  };
}

export interface SaveGame {
  version: 2;
  savedAt: number;
  rules: GameRules;
  sim: SerializedSim;
  camera?: { x: number; y: number; zoom: number };
}
