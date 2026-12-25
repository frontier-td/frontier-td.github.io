// Isolated entity managers. Each domain owns its own registry of records and
// lifecycle listeners; managers never read one another's storage. Cross-domain
// relationships are resolved by ContentRegistry through canonical identifiers.

import { canonicalId } from './ContentIdentifier';
import type {
  ContentDomain,
  ContentLifecycleEvent,
  ContentLifecycleListener,
  EntityDef,
  EntityRecord,
  EntityRegistrationContext,
  EnemyEntityDef,
  ResearchStageDef,
  ResearchTechDef,
  ResearchTreeDef,
  TowerFrameDef,
  TowerModifierDef,
  TowerWeaponDef,
  TrapEntityDef,
} from './domainTypes';
import { DOMAIN_DIRECTORIES, DOMAIN_LABELS } from './domainTypes';
import { freezeEntity } from './schemas';

export class EntityManager<T extends EntityDef = EntityDef> {
  readonly domain: ContentDomain;
  private readonly records = new Map<string, EntityRecord<T>>();
  private readonly listeners = new Set<ContentLifecycleListener>();

  constructor(domain: ContentDomain) {
    this.domain = domain;
  }

  get label(): string {
    return DOMAIN_LABELS[this.domain];
  }

  get directory(): string {
    return DOMAIN_DIRECTORIES[this.domain];
  }

  get size(): number {
    return this.records.size;
  }

  has(idOrAlias: string): boolean {
    return this.getRecord(idOrAlias) !== undefined;
  }

  /** Looks up by canonical id, or by a legacy bare core alias. Never crosses domains. */
  get(idOrAlias: string): T | undefined {
    return this.getRecord(idOrAlias)?.def;
  }

  getRecord(idOrAlias: string): EntityRecord<T> | undefined {
    return this.records.get(idOrAlias) ?? this.records.get(canonicalId(idOrAlias));
  }

  getRecordExact(id: string): EntityRecord<T> | undefined {
    return this.records.get(id);
  }

  all(): T[] {
    return Array.from(this.records.values(), (r) => r.def);
  }

  allRecords(): EntityRecord<T>[] {
    return Array.from(this.records.values());
  }

  ids(): string[] {
    return Array.from(this.records.keys());
  }

  byKind(kind: string): T[] {
    return this.allRecords()
      .filter((r) => r.kind === kind)
      .map((r) => r.def);
  }

  recordsOfKind(kind: string): EntityRecord<T>[] {
    return this.allRecords().filter((r) => r.kind === kind);
  }

  /** Internal registration used by ContentRegistry after validation and origin stamping. */
  _insert(record: EntityRecord<T>): void {
    const frozen: EntityRecord<T> = Object.freeze({
      ...record,
      def: freezeEntity(record.def),
      assets: Object.freeze({ ...record.assets }),
    });
    this.records.set(frozen.id, frozen);
    this.emit({ type: 'registered', record: frozen as EntityRecord });
  }

  _remove(id: string): EntityRecord<T> | undefined {
    const record = this.records.get(id);
    if (!record) return undefined;
    this.records.delete(id);
    this.emit({ type: 'removed', record: record as EntityRecord });
    return record;
  }

  /** Removes every record owned by a source (mod id or 'core'). Returns removed records. */
  _removeSource(sourceId: string): EntityRecord<T>[] {
    const removed: EntityRecord<T>[] = [];
    for (const record of Array.from(this.records.values())) {
      if (record.sourceId === sourceId) {
        this.records.delete(record.id);
        removed.push(record);
        this.emit({ type: 'removed', record: record as EntityRecord });
      }
    }
    return removed;
  }

  _restore(record: EntityRecord<T>): void {
    this.records.set(record.id, record);
    this.emit({ type: 'registered', record: record as EntityRecord });
  }

  _clear(): void {
    const all = Array.from(this.records.values());
    this.records.clear();
    for (const record of all) this.emit({ type: 'removed', record: record as EntityRecord });
  }

  subscribe(fn: ContentLifecycleListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(event: ContentLifecycleEvent): void {
    for (const fn of this.listeners) fn(event);
  }
}

export class TowerManager extends EntityManager<EntityDef> {
  constructor() {
    super('towers');
  }

  weapons(): TowerWeaponDef[] {
    return this.byKind('weapon') as TowerWeaponDef[];
  }

  frames(): TowerFrameDef[] {
    return this.byKind('frame') as TowerFrameDef[];
  }

  modifiers(): TowerModifierDef[] {
    return this.byKind('modifier') as TowerModifierDef[];
  }

  getWeapon(id: string): TowerWeaponDef | undefined {
    const def = this.get(id);
    return def?.kind === 'weapon' ? (def as TowerWeaponDef) : undefined;
  }

  getFrame(id: string): TowerFrameDef | undefined {
    const def = this.get(id);
    return def?.kind === 'frame' ? (def as TowerFrameDef) : undefined;
  }

  getModifier(id: string): TowerModifierDef | undefined {
    const def = this.get(id);
    return def?.kind === 'modifier' ? (def as TowerModifierDef) : undefined;
  }
}

export class EnemyManager extends EntityManager<EntityDef> {
  constructor() {
    super('enemies');
  }

  enemies(): EnemyEntityDef[] {
    return this.all() as EnemyEntityDef[];
  }

  getEnemy(id: string): EnemyEntityDef | undefined {
    return this.get(id) as EnemyEntityDef | undefined;
  }
}

export class WallManager extends EntityManager<EntityDef> {
  constructor() {
    super('walls');
  }

  walls(): EntityDef[] {
    return this.byKind('wall');
  }

  airbases(): EntityDef[] {
    return this.byKind('airbase');
  }

  getWall(id = 'core:wall'): EntityDef | undefined {
    const def = this.get(id);
    return def?.kind === 'wall' ? def : undefined;
  }

  getAirbase(id = 'core:airbase'): EntityDef | undefined {
    const def = this.get(id);
    return def?.kind === 'airbase' ? def : undefined;
  }
}

export class ResearchManager extends EntityManager<EntityDef> {
  constructor() {
    super('research');
  }

  techs(): ResearchTechDef[] {
    return this.byKind('tech') as ResearchTechDef[];
  }

  trees(): ResearchTreeDef[] {
    return this.byKind('tree') as ResearchTreeDef[];
  }

  getTech(id: string): ResearchTechDef | undefined {
    const def = this.get(id);
    return def?.kind === 'tech' ? (def as ResearchTechDef) : undefined;
  }

  getTree(id: string): ResearchTreeDef | undefined {
    const def = this.get(id);
    return def?.kind === 'tree' ? (def as ResearchTreeDef) : undefined;
  }

  stages(): ResearchStageDef[] {
    return this.byKind('stage') as ResearchStageDef[];
  }

  getStage(id: string): ResearchStageDef | undefined {
    const def = this.get(id);
    return def?.kind === 'stage' ? (def as ResearchStageDef) : undefined;
  }
}

export class ResourceManager extends EntityManager<EntityDef> {
  constructor() {
    super('resources');
  }

  resources(): EntityDef[] {
    return this.all();
  }

  /** Ordered by the resource's declared order index, then id. */
  ordered(): EntityDef[] {
    return [...this.all()].sort((a, b) => {
      const oa = typeof a.order === 'number' ? a.order : 1000;
      const ob = typeof b.order === 'number' ? b.order : 1000;
      return oa - ob || a.id.localeCompare(b.id);
    });
  }
}

export class VehicleManager extends EntityManager<EntityDef> {
  constructor() {
    super('vehicles');
  }

  aircraft(): EntityDef[] {
    return this.byKind('aircraft');
  }

  getAircraft(id = 'core:interceptor'): EntityDef | undefined {
    const def = this.get(id);
    return def?.kind === 'aircraft' ? def : undefined;
  }
}

export class TrapManager extends EntityManager<EntityDef> {
  constructor() {
    super('traps');
  }

  traps(): TrapEntityDef[] {
    return this.all() as TrapEntityDef[];
  }

  ordered(): TrapEntityDef[] {
    return [...this.traps()].sort((a, b) => {
      const oa = typeof a.order === 'number' ? a.order : 1000;
      const ob = typeof b.order === 'number' ? b.order : 1000;
      return oa - ob || a.id.localeCompare(b.id);
    });
  }
}

export class PlaceableManager extends EntityManager<EntityDef> {
  constructor() {
    super('placeables');
  }

  getBase(id = 'core:command-base'): EntityDef | undefined {
    const def = this.get(id);
    return def?.kind === 'base' ? def : undefined;
  }
}

export class ProjectileManager extends EntityManager<EntityDef> {
  constructor() {
    super('projectiles');
  }
}

export class TerrainManager extends EntityManager<EntityDef> {
  constructor() {
    super('terrain');
  }

  biomes(): EntityDef[] {
    return this.byKind('biome').sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0));
  }

  terrains(): EntityDef[] {
    return this.byKind('terrain');
  }
}

export class EnvironmentManager extends EntityManager<EntityDef> {
  constructor() {
    super('environment');
  }

  obstacles(): EntityDef[] {
    return this.byKind('obstacle');
  }
}

export class AbilityManager extends EntityManager<EntityDef> {
  constructor() {
    super('abilities');
  }
}

export class EffectManager extends EntityManager<EntityDef> {
  constructor() {
    super('effects');
  }
}

export interface DomainManagers {
  towers: TowerManager;
  enemies: EnemyManager;
  walls: WallManager;
  research: ResearchManager;
  resources: ResourceManager;
  vehicles: VehicleManager;
  traps: TrapManager;
  placeables: PlaceableManager;
  projectiles: ProjectileManager;
  terrain: TerrainManager;
  environment: EnvironmentManager;
  abilities: AbilityManager;
  effects: EffectManager;
}

export function createDomainManagers(): DomainManagers {
  return {
    towers: new TowerManager(),
    enemies: new EnemyManager(),
    walls: new WallManager(),
    research: new ResearchManager(),
    resources: new ResourceManager(),
    vehicles: new VehicleManager(),
    traps: new TrapManager(),
    placeables: new PlaceableManager(),
    projectiles: new ProjectileManager(),
    terrain: new TerrainManager(),
    environment: new EnvironmentManager(),
    abilities: new AbilityManager(),
    effects: new EffectManager(),
  };
}

export type RegisterContext = EntityRegistrationContext;
