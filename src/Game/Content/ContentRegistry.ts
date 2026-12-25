// The single registration pipeline shared by core repository content, community
// mods and Mod Studio custom content. Origins are stamped here from the trusted
// loader context; duplicate ids are rejected; references are validated after
// insertion and a failed batch is rolled back atomically.

import { ContentDiagnostics } from './ContentDiagnostics';
import { canonicalId, localId } from './ContentIdentifier';
import type { ContentOrigin } from './ContentOrigin';
import {
  type ContentDomain,
  type ContentLifecycleListener,
  type EntityDef,
  type EntityRecord,
  type EntityRegistrationContext,
} from './domainTypes';
import { CONTENT_DOMAINS, DOMAIN_LABELS } from './domainTypes';
import { createDomainManagers, type DomainManagers, type EntityManager } from './EntityManager';
import { validateEntityDefinition } from './schemas';

export interface ReferenceEdge {
  field: string;
  targetDomain: ContentDomain;
  id: string;
}

export interface RegisterBatchEntry {
  raw: unknown;
  file?: string;
}

export interface RegisterBatchResult {
  registered: EntityRecord[];
  failed: number;
}

export interface RegistrySnapshot {
  records: EntityRecord[];
}

/** Extracts cross-domain references from a validated definition. */
export function collectReferences(domain: ContentDomain, def: EntityDef): ReferenceEdge[] {
  const edges: ReferenceEdge[] = [];
  const pushId = (field: string, targetDomain: ContentDomain, value: unknown): void => {
    if (typeof value === 'string' && value.length > 0) edges.push({ field, targetDomain, id: value });
  };
  const pushList = (field: string, targetDomain: ContentDomain, value: unknown): void => {
    if (!Array.isArray(value)) return;
    value.forEach((v, i) => pushId(`${field}[${i}]`, targetDomain, v));
  };
  if (domain === 'towers') {
    if (def.kind === 'weapon') {
      pushId('innateModifier', 'towers', def.innateModifier);
      pushId('projectileRef', 'projectiles', def.projectileRef);
      pushList('abilityRefs', 'abilities', def.abilityRefs);
      pushId('researchRef', 'research', def.researchRef);
    } else if (def.kind === 'modifier') {
      pushList('abilityRefs', 'abilities', def.abilityRefs);
    }
  } else if (domain === 'traps') {
    pushList('abilityRefs', 'abilities', def.abilityRefs);
  } else if (domain === 'research') {
    if (def.kind === 'tech') {
      pushList('prerequisites', 'research', def.prerequisites);
      pushList('weaponRefs', 'towers', def.weaponRefs);
    } else if (def.kind === 'stage') {
      pushList('prerequisites', 'research', def.prerequisites);
    } else if (def.kind === 'tree' && Array.isArray(def.nodes)) {
      def.nodes.forEach((node, i) => {
        if (typeof node !== 'object' || node === null) return;
        const n = node as Record<string, unknown>;
        pushId(`nodes[${i}].techRef`, 'research', n.techRef);
        pushList(`nodes[${i}].prerequisites`, 'research', n.prerequisites);
      });
    }
  } else if (domain === 'abilities') {
    pushList('effectRefs', 'effects', def.effectRefs);
  }
  return edges;
}

export class ContentRegistry {
  readonly diagnostics: ContentDiagnostics;
  readonly managers: DomainManagers;
  private readonly globalIndex = new Map<string, EntityRecord>();
  private readonly listeners = new Set<ContentLifecycleListener>();
  private readonly unsubscribers: Array<() => void> = [];

  constructor(diagnostics = new ContentDiagnostics(), managers: DomainManagers = createDomainManagers()) {
    this.diagnostics = diagnostics;
    this.managers = managers;
    for (const domain of CONTENT_DOMAINS) {
      this.unsubscribers.push(
        this.managerOf(domain).subscribe((event) => {
          for (const fn of this.listeners) fn(event);
        }),
      );
    }
  }

  managerOf(domain: ContentDomain): EntityManager {
    return this.managers[domain] as unknown as EntityManager;
  }

  domainOf(manager: EntityManager): ContentDomain {
    return manager.domain;
  }

  get towers(): DomainManagers['towers'] {
    return this.managers.towers;
  }
  get enemies(): DomainManagers['enemies'] {
    return this.managers.enemies;
  }
  get walls(): DomainManagers['walls'] {
    return this.managers.walls;
  }
  get research(): DomainManagers['research'] {
    return this.managers.research;
  }
  get resources(): DomainManagers['resources'] {
    return this.managers.resources;
  }
  get vehicles(): DomainManagers['vehicles'] {
    return this.managers.vehicles;
  }
  get traps(): DomainManagers['traps'] {
    return this.managers.traps;
  }
  get placeables(): DomainManagers['placeables'] {
    return this.managers.placeables;
  }
  get projectiles(): DomainManagers['projectiles'] {
    return this.managers.projectiles;
  }
  get terrain(): DomainManagers['terrain'] {
    return this.managers.terrain;
  }
  get environment(): DomainManagers['environment'] {
    return this.managers.environment;
  }
  get abilities(): DomainManagers['abilities'] {
    return this.managers.abilities;
  }
  get effects(): DomainManagers['effects'] {
    return this.managers.effects;
  }

  /** All records across all domains. */
  allRecords(): EntityRecord[] {
    return Array.from(this.globalIndex.values());
  }

  recordsIn(domain: ContentDomain): EntityRecord[] {
    return this.managerOf(domain).allRecords();
  }

  totalCount(): number {
    return this.globalIndex.size;
  }

  countByOrigin(): Record<ContentOrigin, number> {
    const counts: Record<ContentOrigin, number> = { core: 0, community: 0, custom: 0 };
    for (const record of this.globalIndex.values()) counts[record.origin]++;
    return counts;
  }

  /** Resolves an entity anywhere in the registry by canonical id or legacy core alias. */
  resolve(idOrAlias: string): EntityRecord | undefined {
    return this.globalIndex.get(idOrAlias) ?? this.globalIndex.get(canonicalId(idOrAlias));
  }

  resolveIn(domain: ContentDomain, idOrAlias: string): EntityRecord | undefined {
    return this.managerOf(domain).getRecord(idOrAlias);
  }

  /** Resolves a reference that may use a bare core id (legacy definitions) or a canonical id. */
  private resolveReference(targetDomain: ContentDomain, id: string): EntityRecord | undefined {
    const exact = this.managerOf(targetDomain).getRecord(id);
    if (exact) return exact;
    if (!id.includes(':')) return this.managerOf(targetDomain).getRecord(`core:${id}`);
    return undefined;
  }

  /**
   * Validates and registers one definition. Returns the record, or null when
   * validation, identifier or uniqueness checks fail. Never overwrites.
   */
  register(domain: ContentDomain, raw: unknown, ctx: EntityRegistrationContext): EntityRecord | null {
    const result = validateEntityDefinition(domain, raw, ctx.origin);
    const rawId = typeof (raw as { id?: unknown } | null)?.id === 'string' ? (raw as { id: string }).id : undefined;
    const ctxBase = { domain, origin: ctx.origin, modId: ctx.modId, file: ctx.file, entityId: rawId };
    if (!result.ok || !result.value) {
      for (const issue of result.issues) {
        this.diagnostics.error('schema', `${issue.path}: ${issue.message}`, ctxBase);
      }
      return null;
    }
    if (result.declaredOriginIgnored) {
      this.diagnostics.warn('origin_spoof', `Declared origin ignored; origin "${ctx.origin}" assigned by loader`, {
        ...ctxBase,
        entityId: result.value.id,
      });
    }
    const def = result.value;
    const existing = this.globalIndex.get(def.id);
    if (existing) {
      this.diagnostics.error(
        'duplicate_id',
        `Duplicate identifier "${def.id}" — already registered by ${existing.origin} content (${existing.sourceId}); registration rejected`,
        { ...ctxBase, entityId: def.id, detail: { existingOrigin: existing.origin, existingSource: existing.sourceId } },
      );
      return null;
    }
    const record: EntityRecord = Object.freeze({
      id: def.id,
      domain,
      kind: def.kind,
      origin: ctx.origin,
      sourceId: ctx.sourceId,
      file: ctx.file,
      modId: ctx.modId,
      def: def as Readonly<EntityDef>,
      assets: Object.freeze({ ...(def.assets ?? {}) }),
    });
    // Insert the unfrozen record into the manager (manager freezes its own copy).
    this.managerOf(domain)._insert(record as EntityRecord<EntityDef>);
    this.globalIndex.set(record.id, this.managerOf(domain).getRecordExact(record.id)!);
    return this.globalIndex.get(record.id)!;
  }

  /** Validates cross-domain references for one record and reports missing targets. */
  validateReferences(record: EntityRecord, emit: boolean): boolean {
    let ok = true;
    for (const edge of collectReferences(record.domain, record.def)) {
      const target = this.resolveReference(edge.targetDomain, edge.id);
      if (!target) {
        ok = false;
        if (emit) {
          this.diagnostics.error('invalid_reference', `${edge.field} references missing ${DOMAIN_LABELS[edge.targetDomain]} entity "${edge.id}"`, {
            domain: record.domain,
            entityId: record.id,
            origin: record.origin,
            modId: record.modId,
            file: record.file,
            detail: { field: edge.field, targetDomain: edge.targetDomain, targetId: edge.id },
          });
        }
      }
    }
    return ok;
  }

  /**
   * Registers a batch for one domain atomically. Entries that fail schema or
   * duplicate checks are skipped; if any registered record has a broken
   * cross-reference, the whole batch is rolled back and reported.
   */
  registerBatch(domain: ContentDomain, entries: RegisterBatchEntry[], ctx: EntityRegistrationContext): RegisterBatchResult {
    const beforeIds = new Set(this.globalIndex.keys());
    const registered: EntityRecord[] = [];
    let failed = 0;
    for (const entry of entries) {
      const record = this.register(domain, entry.raw, { ...ctx, file: entry.file ?? ctx.file });
      if (record) registered.push(record);
      else failed++;
    }
    const broken: EntityRecord[] = [];
    const softMissing: Array<{ record: EntityRecord; edges: ReferenceEdge[] }> = [];
    for (const record of registered) {
      const missing = collectReferences(record.domain, record.def).filter((edge) => !this.resolveReference(edge.targetDomain, edge.id));
      if (missing.length === 0) continue;
      // A research stage whose only broken references are research prerequisites stays
      // registered: the ResearchManager marks it unavailable with a reason instead of
      // silently dropping the dependency or failing unrelated content in the batch.
      const onlySoft =
        record.domain === 'research' &&
        record.kind === 'stage' &&
        missing.every((edge) => edge.targetDomain === 'research' && edge.field.startsWith('prerequisites'));
      if (onlySoft) softMissing.push({ record, edges: missing });
      else broken.push(record);
    }
    if (broken.length > 0) {
      // Remove everything added during this batch, then report the reference failures.
      for (const record of registered) this.removeById(record.id);
      for (const record of broken) this.validateReferences(record, true);
      for (const id of Array.from(this.globalIndex.keys())) {
        if (!beforeIds.has(id)) this.removeById(id);
      }
      return { registered: [], failed: failed + registered.length };
    }
    for (const { record, edges } of softMissing) {
      for (const edge of edges) {
        this.diagnostics.warn(
          'missing_dependency',
          `${edge.field} references "${edge.id}" which is not installed; the research stage will be unavailable until that prerequisite is present`,
          { domain: record.domain, entityId: record.id, origin: record.origin, modId: record.modId, file: record.file, detail: { field: edge.field, targetDomain: edge.targetDomain, targetId: edge.id } },
        );
      }
    }
    return { registered, failed };
  }

  private removeById(id: string): EntityRecord | undefined {
    const record = this.globalIndex.get(id);
    if (!record) return undefined;
    this.globalIndex.delete(id);
    return this.managerOf(record.domain)._remove(id);
  }

  /** Removes every entity owned by a source (e.g. a removed mod). Returns removed records. */
  removeSource(sourceId: string): EntityRecord[] {
    const removed: EntityRecord[] = [];
    for (const domain of CONTENT_DOMAINS) {
      const records = this.managerOf(domain)._removeSource(sourceId);
      for (const record of records) {
        if (this.globalIndex.get(record.id)?.sourceId === sourceId) {
          this.globalIndex.delete(record.id);
          removed.push(record);
        }
      }
    }
    return removed;
  }

  /** Re-inserts previously removed records (transaction rollback / failed-update restore). */
  restoreRecords(records: EntityRecord[]): void {
    for (const record of records) {
      if (this.globalIndex.has(record.id)) continue;
      this.managerOf(record.domain)._restore(record as EntityRecord<EntityDef>);
      this.globalIndex.set(record.id, this.managerOf(record.domain).getRecordExact(record.id)!);
    }
  }

  snapshotSource(sourceId: string): EntityRecord[] {
    return this.allRecords().filter((r) => r.sourceId === sourceId);
  }

  subscribe(fn: ContentLifecycleListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Deterministic description of registered content for fingerprinting. */
  contentInventory(): Array<{ id: string; kind: string; origin: ContentOrigin; source: string }> {
    return this.allRecords()
      .map((r) => ({ id: r.id, kind: r.kind, origin: r.origin, source: r.sourceId }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Full snapshot used by tests/transaction helpers. */
  snapshot(): RegistrySnapshot {
    return { records: [...this.allRecords()] };
  }

  localName(id: string): string {
    return localId(id);
  }
}
