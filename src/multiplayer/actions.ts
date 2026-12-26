// Player actions: the single vocabulary through which the game is controlled.
// Local play applies actions directly to the local Simulation; network play
// sends the same serialisable actions to the authoritative server.

import type {
  DefenseType,
  DefenseUpgradeStat,
  EngineeredTerrain,
} from '../sim/arsenal';
import { DEFENSE_ORDER, TERRAIN_DEFS, UPGRADE_ORDER } from '../sim/arsenal';
import type { BuildableKind } from '../sim/simulation';
import type {
  Policy,
  TargetingMode,
  TrapKind,
  TurretConfig,
  UpgradeStat,
  WeaponId,
  FrameId,
  ModifierId,
} from '../sim/types';

export type PlayerAction =
  | { type: 'foundBase'; x: number; y: number }
  | { type: 'placeStructure'; kind: BuildableKind; x: number; y: number; config?: TurretConfig; trapType?: TrapKind; springSides?: number }
  | { type: 'placeDefense'; defenseType: DefenseType; x: number; y: number }
  | { type: 'placeTerrain'; terrain: EngineeredTerrain; x: number; y: number }
  | { type: 'removeTerrain'; x: number; y: number }
  | { type: 'upgradeTurret'; id: number; stat: UpgradeStat }
  | { type: 'upgradeDefense'; id: number; stat: DefenseUpgradeStat }
  | { type: 'upgradeWall'; id: number }
  | { type: 'upgradeRoadway'; id: number }
  | { type: 'upgradeTeleporter'; id: number }
  | { type: 'upgradeMiner'; id: number }
  | { type: 'prestigeMiner'; id: number }
  | { type: 'unlockResearch'; stageId: string }
  | { type: 'unlockFieldResearch'; nodeId: string }
  | { type: 'unlockAmmoTrial'; ammoId: string }
  | { type: 'upgradeMissileSilo' }
  | { type: 'upgradeSam' }
  | { type: 'launchMissileStrike'; targetId: number; count: number }
  | { type: 'setTeleportReceiver'; id: number; receiverId: number | null }
  | { type: 'setTeleportRule'; id: number; enemyType: string; receiverId: number | null }
  | { type: 'setTurretAmmo'; id: number; ammoId: string }
  | { type: 'setTurretPolicy'; id: number; policy: Policy }
  | { type: 'mountWallWeapon'; wallId: number; config: TurretConfig }
  | { type: 'unmountWallWeapon'; wallId: number }
  | { type: 'sellStructure'; id: number }
  | { type: 'repairStructure'; id: number }
  | { type: 'repairBase' }
  | { type: 'exploreFurther' }
  | { type: 'buildAircraft' }
  | { type: 'startWave' }
  | { type: 'setFocus'; enemyId: number; mode: 'priority' | 'exclusive'; componentId: string | null }
  | { type: 'clearFocus' };

/** JSON-serialisable result returned by every action. */
export interface ActionResult {
  ok: boolean;
  reason?: string;
  cost?: number;
  refund?: number;
  id?: number;
  x?: number;
  y?: number;
  unlockedNow?: boolean;
  radius?: number;
  upkeep?: number;
  stageId?: string;
  name?: string;
  points?: number;
  ammoId?: string;
  level?: number;
  missiles?: number;
  interceptors?: number;
  salvo?: number;
  intercepted?: number;
  leaked?: number;
  destroyed?: boolean;
  targetName?: string;
  prestige?: number;
  // Note: `damage` was already declared below for structure/combat actions.
  damage?: number;
}

export interface ActionTarget {
  foundBase(x: number, y: number): ActionResult;
  placeStructure(kind: BuildableKind, x: number, y: number, config?: TurretConfig, trapType?: TrapKind, springSides?: number): ActionResult;
  placeDefense(defenseType: DefenseType, x: number, y: number): ActionResult;
  placeTerrain(terrain: EngineeredTerrain, x: number, y: number): ActionResult;
  removeTerrain(x: number, y: number): boolean;
  upgradeTurret(id: number, stat: UpgradeStat): ActionResult;
  upgradeDefense(id: number, stat: DefenseUpgradeStat): ActionResult;
  upgradeWall(id: number): ActionResult;
  upgradeRoadway(id: number): ActionResult;
  upgradeTeleporter(id: number): ActionResult;
  upgradeMiner(id: number): ActionResult;
  prestigeMiner(id: number): ActionResult;
  unlockResearchStage(stageId: string): { ok: boolean; reason?: string; cost?: number; name?: string };
  unlockFieldResearch(nodeId: string): { ok: boolean; reason?: string; cost?: number; points?: number; name?: string };
  unlockAmmoTrial(ammoId: string): { ok: boolean; reason?: string; cost?: number };
  upgradeMissileSilo(): ActionResult;
  upgradeSam(): ActionResult;
  launchMissileStrike(targetId: number, count: number): ActionResult;
  setTeleportReceiver(id: number, receiverId: number | null): ActionResult;
  setTeleportRule(id: number, enemyType: string, receiverId: number | null): ActionResult;
  setTurretAmmo(id: number, ammoId: string): ActionResult;
  setTurretPolicy(id: number, policy: Policy): boolean;
  mountWallWeapon(wallId: number, config: TurretConfig): ActionResult;
  unmountWallWeapon(wallId: number): ActionResult;
  sellStructure(id: number): ActionResult;
  repairStructure(id: number): ActionResult;
  repairBase(): ActionResult;
  exploreFurther(): ActionResult;
  buildAircraft(): ActionResult;
  startWave(): ActionResult;
  setFocus(enemyId: number, mode: Exclude<TargetingMode, 'autonomous'>, componentId: string | null): boolean;
  clearFocus(): void;
}

/** Applies a player action to the given simulation. Used by local play and by the server authority. */
export function applyAction(target: ActionTarget, action: PlayerAction): ActionResult {
  switch (action.type) {
    case 'foundBase':
      return target.foundBase(action.x, action.y);
    case 'placeStructure':
      return target.placeStructure(action.kind, action.x, action.y, action.config, action.trapType, action.springSides);
    case 'placeDefense':
      return target.placeDefense(action.defenseType, action.x, action.y);
    case 'placeTerrain':
      return target.placeTerrain(action.terrain, action.x, action.y);
    case 'removeTerrain':
      return target.removeTerrain(action.x, action.y) ? { ok: true } : { ok: false, reason: 'No engineered terrain here' };
    case 'upgradeTurret':
      return target.upgradeTurret(action.id, action.stat);
    case 'upgradeDefense':
      return target.upgradeDefense(action.id, action.stat);
    case 'upgradeWall':
      return target.upgradeWall(action.id);
    case 'upgradeRoadway':
      return target.upgradeRoadway(action.id);
    case 'upgradeTeleporter':
      return target.upgradeTeleporter(action.id);
    case 'upgradeMiner':
      return target.upgradeMiner(action.id);
    case 'prestigeMiner':
      return target.prestigeMiner(action.id);
    case 'unlockResearch': {
      const res = target.unlockResearchStage(action.stageId);
      return { ...res, ...(res.ok ? { stageId: action.stageId } : {}) };
    }
    case 'unlockFieldResearch': {
      const res = target.unlockFieldResearch(action.nodeId);
      return { ...res, ...(res.ok ? { nodeId: action.nodeId } : {}) };
    }
    case 'unlockAmmoTrial': {
      const res = target.unlockAmmoTrial(action.ammoId);
      return { ...res, ...(res.ok ? { ammoId: action.ammoId } : {}) };
    }
    case 'upgradeMissileSilo':
      return target.upgradeMissileSilo();
    case 'upgradeSam':
      return target.upgradeSam();
    case 'launchMissileStrike':
      return target.launchMissileStrike(action.targetId, action.count);
    case 'setTeleportReceiver':
      return target.setTeleportReceiver(action.id, action.receiverId);
    case 'setTeleportRule':
      return target.setTeleportRule(action.id, action.enemyType, action.receiverId);
    case 'setTurretAmmo':
      return target.setTurretAmmo(action.id, action.ammoId);
    case 'setTurretPolicy':
      return { ok: target.setTurretPolicy(action.id, action.policy) };
    case 'mountWallWeapon':
      return target.mountWallWeapon(action.wallId, action.config);
    case 'unmountWallWeapon':
      return target.unmountWallWeapon(action.wallId);
    case 'sellStructure':
      return target.sellStructure(action.id);
    case 'repairStructure':
      return target.repairStructure(action.id);
    case 'repairBase':
      return target.repairBase();
    case 'exploreFurther':
      return target.exploreFurther();
    case 'buildAircraft':
      return target.buildAircraft();
    case 'startWave':
      return target.startWave();
    case 'setFocus':
      return { ok: target.setFocus(action.enemyId, action.mode, action.componentId) };
    case 'clearFocus':
      target.clearFocus();
      return { ok: true };
    default:
      return { ok: false, reason: 'Unknown action' };
  }
}

// ---------------------------------------------------------------------------
// Network boundary validation (never trust raw client messages)
// ---------------------------------------------------------------------------

const BUILDABLE_KINDS: readonly BuildableKind[] = ['wall', 'turret', 'airbase', 'runway', 'teleporter', 'receiver', 'miner', 'trap', 'roadway'];
const POLICIES: readonly Policy[] = ['closest', 'strongest', 'weakest', 'fastest', 'siege_first'];
const FOCUS_MODES = ['priority', 'exclusive'] as const;
const MAX_STRING = 160;
const MAX_COORD = 100_000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asInt(v: unknown, min = -Number.MAX_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const n = Math.floor(v);
  if (n < min || n > max) return null;
  return n;
}

function asString(v: unknown, max = MAX_STRING): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || s.length > max) return null;
  return s;
}

function sanitizeCoord(v: unknown): number | null {
  return asInt(v, -MAX_COORD, MAX_COORD);
}

function sanitizeId(v: unknown): number | null {
  return asInt(v, 0, Number.MAX_SAFE_INTEGER);
}

function sanitizeConfig(v: unknown): TurretConfig | null {
  if (!isRecord(v)) return null;
  const frameId = asString(v.frameId) as FrameId | null;
  const weaponId = asString(v.weaponId) as WeaponId | null;
  const modifierId = asString(v.modifierId) as ModifierId | null;
  const policy = v.policy;
  if (!frameId || !weaponId || !modifierId) return null;
  if (typeof policy !== 'string' || !POLICIES.includes(policy as Policy)) return null;
  const out: TurretConfig = {
    frameId,
    weaponId,
    modifierId,
    policy: policy as Policy,
  };
  if (v.ammoId !== undefined) {
    const ammoId = asString(v.ammoId, 80);
    if (!ammoId) return null;
    out.ammoId = ammoId;
  }
  return out;
}

/**
 * Normalises an untrusted value into a known PlayerAction, or null when it is
 * malformed. Only the exact fields of each action survive validation.
 */
export function sanitizeAction(raw: unknown): PlayerAction | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') return null;
  const t = raw.type;
  if (t === 'foundBase') {
    const x = sanitizeCoord(raw.x);
    const y = sanitizeCoord(raw.y);
    return x === null || y === null ? null : { type: 'foundBase', x, y };
  }
  if (t === 'placeStructure') {
    const kind = raw.kind;
    const x = sanitizeCoord(raw.x);
    const y = sanitizeCoord(raw.y);
    if (typeof kind !== 'string' || !BUILDABLE_KINDS.includes(kind as BuildableKind) || x === null || y === null) return null;
    const out: PlayerAction = { type: 'placeStructure', kind: kind as BuildableKind, x, y };
    if (raw.config !== undefined) {
      const config = sanitizeConfig(raw.config);
      if (!config) return null;
      out.config = config;
    }
    if (raw.trapType !== undefined) {
      const trapType = asString(raw.trapType, 60);
      if (!trapType) return null;
      out.trapType = trapType as TrapKind;
    }
    if (raw.springSides !== undefined) {
      const sides = asInt(raw.springSides, 1, 15);
      if (sides === null) return null;
      out.springSides = sides;
    }
    return out;
  }
  if (t === 'placeDefense') {
    const defenseType = raw.defenseType;
    const x = sanitizeCoord(raw.x);
    const y = sanitizeCoord(raw.y);
    if (typeof defenseType !== 'string' || !DEFENSE_ORDER.includes(defenseType as DefenseType) || x === null || y === null) return null;
    return { type: 'placeDefense', defenseType: defenseType as DefenseType, x, y };
  }
  if (t === 'placeTerrain') {
    const terrain = raw.terrain;
    const x = sanitizeCoord(raw.x);
    const y = sanitizeCoord(raw.y);
    if (typeof terrain !== 'string' || !(terrain in TERRAIN_DEFS) || x === null || y === null) return null;
    return { type: 'placeTerrain', terrain: terrain as EngineeredTerrain, x, y };
  }
  if (t === 'removeTerrain') {
    const x = sanitizeCoord(raw.x);
    const y = sanitizeCoord(raw.y);
    return x === null || y === null ? null : { type: 'removeTerrain', x, y };
  }
  if (t === 'upgradeTurret') {
    const id = sanitizeId(raw.id);
    const stat = raw.stat;
    if (id === null || typeof stat !== 'string' || !UPGRADE_ORDER.includes(stat as UpgradeStat)) return null;
    return { type: 'upgradeTurret', id, stat: stat as UpgradeStat };
  }
  if (t === 'upgradeDefense') {
    const id = sanitizeId(raw.id);
    const stat = raw.stat;
    if (id === null || typeof stat !== 'string' || !['damage', 'range', 'frequency', 'efficiency'].includes(stat)) return null;
    return { type: 'upgradeDefense', id, stat: stat as DefenseUpgradeStat };
  }
  if (t === 'upgradeWall' || t === 'upgradeRoadway' || t === 'upgradeTeleporter' || t === 'upgradeMiner' || t === 'sellStructure' || t === 'repairStructure') {
    const id = sanitizeId(raw.id);
    return id === null ? null : ({ type: t, id } as PlayerAction);
  }
  if (t === 'setTeleportReceiver') {
    const id = sanitizeId(raw.id);
    let receiverId: number | null = null;
    if (raw.receiverId !== null && raw.receiverId !== undefined) {
      receiverId = sanitizeId(raw.receiverId);
      if (receiverId === null) return null;
    }
    return id === null ? null : { type: 'setTeleportReceiver', id, receiverId };
  }
  if (t === 'setTeleportRule') {
    const id = sanitizeId(raw.id);
    const enemyType = asString(raw.enemyType, 80);
    let receiverId: number | null = null;
    if (raw.receiverId !== null && raw.receiverId !== undefined) {
      receiverId = sanitizeId(raw.receiverId);
      if (receiverId === null) return null;
    }
    return id === null || !enemyType ? null : { type: 'setTeleportRule', id, enemyType, receiverId };
  }
  if (t === 'setTurretAmmo') {
    const id = sanitizeId(raw.id);
    const ammoId = asString(raw.ammoId, 80);
    return id === null || !ammoId ? null : { type: 'setTurretAmmo', id, ammoId };
  }
  if (t === 'setTurretPolicy') {
    const id = sanitizeId(raw.id);
    const policy = raw.policy;
    if (id === null || typeof policy !== 'string' || !POLICIES.includes(policy as Policy)) return null;
    return { type: 'setTurretPolicy', id, policy: policy as Policy };
  }
  if (t === 'mountWallWeapon') {
    const wallId = sanitizeId(raw.wallId);
    const config = sanitizeConfig(raw.config);
    return wallId === null || !config ? null : { type: 'mountWallWeapon', wallId, config };
  }
  if (t === 'unmountWallWeapon') {
    const wallId = sanitizeId(raw.wallId);
    return wallId === null ? null : { type: 'unmountWallWeapon', wallId };
  }
  if (t === 'prestigeMiner') {
    const id = sanitizeId(raw.id);
    return id === null ? null : { type: 'prestigeMiner', id };
  }
  if (t === 'unlockResearch') {
    // Research stage ids are namespaced content ids such as `core:unlock-ammo-cryo_rounds`
    // or mod ids with multiple colon-separated segments; underscores are valid.
    const stageId = asString(raw.stageId, 160);
    if (!stageId || !/^[a-z0-9_-]+(?::[a-z0-9_-]+)+$/i.test(stageId)) return null;
    return { type: 'unlockResearch', stageId };
  }
  if (t === 'unlockFieldResearch') {
    const nodeId = asString(raw.nodeId, 120);
    if (!nodeId || !/^[a-z0-9-]+$/i.test(nodeId)) return null;
    return { type: 'unlockFieldResearch', nodeId };
  }
  if (t === 'unlockAmmoTrial') {
    const ammoId = asString(raw.ammoId, 80);
    if (!ammoId || !/^[a-z0-9_-]+$/i.test(ammoId)) return null;
    return { type: 'unlockAmmoTrial', ammoId };
  }
  if (t === 'upgradeMissileSilo' || t === 'upgradeSam') {
    return { type: t };
  }
  if (t === 'launchMissileStrike') {
    const targetId = sanitizeId(raw.targetId);
    const count = asInt(raw.count, 1, 64);
    return targetId === null || count === null ? null : { type: 'launchMissileStrike', targetId, count };
  }
  if (t === 'repairBase' || t === 'exploreFurther' || t === 'buildAircraft' || t === 'startWave' || t === 'clearFocus') {
    return { type: t };
  }
  if (t === 'setFocus') {
    const enemyId = sanitizeId(raw.enemyId);
    const mode = raw.mode;
    if (enemyId === null || typeof mode !== 'string' || !FOCUS_MODES.includes(mode as (typeof FOCUS_MODES)[number])) return null;
    let componentId: string | null = null;
    if (raw.componentId !== null && raw.componentId !== undefined) {
      if (typeof raw.componentId !== 'string' || raw.componentId.length > MAX_STRING) return null;
      componentId = raw.componentId;
    }
    return { type: 'setFocus', enemyId, mode: mode as (typeof FOCUS_MODES)[number], componentId };
  }
  return null;
}
