// ModManager: inspection, acknowledged installation, updates, removal, modpack
// installation and launch-time hydration. Registration and asset caching are
// transactional: a failed install/update restores the previous working state.

import type { ContentDiagnostic, ContentDiagnostics } from '../Content/ContentDiagnostics';
import type { ContentDomain, EntityRecord } from '../Content/domainTypes';
import { coreRegistry } from '../Content/coreContent';
import { CORE_LOAD_ORDER, domainFromPath, loadContentFiles, type RawContentFile } from '../Content/ContentLoader';
import { collectReferences, type ContentRegistry } from '../Content/ContentRegistry';
import { AssetCache } from '../Assets/AssetCache';
import { AssetResolver } from '../Assets/AssetResolver';
import { computeContentFingerprint, type ResolvedModIdentity } from '../Security/IntegrityVerifier';
import { utf8Decode } from '../Security/Bytes';
import { createDefaultStore, type PersistentStore } from '../Storage/PersistentStore';
import {
  inspectFileMap,
  inspectModSource,
  inspectModpackSource,
  type InspectionDeps,
  type ModInspectionOutcome,
  type ModpackInspectionOutcome,
} from './ModLoader';
import { GAME_VERSION, type ModManifest } from './ModManifest';
import { findDependents, isGameVersionCompatible, resolveDependencies, satisfiesRange } from './ModDependencyResolver';
import { createDefaultProviderRegistry, type FetchLike, type ModProviderRegistry } from './ModProvider';
import { type InstalledHistoryEntry, type InspectionIssue, type ModInspection, type ModpackInspection } from './ModInspection';
import { hasErrors } from './ModInspection';
import { ModRegistryStore, type InstalledModpackRecord, type InstalledModRecord } from './ModRegistry';

export interface ModManagerOptions {
  registry?: ContentRegistry;
  assetResolver?: AssetResolver;
  store?: PersistentStore;
  providers?: ModProviderRegistry;
  gameVersion?: string;
  fetchImpl?: FetchLike;
  now?: () => number;
  /** Injected by the app to check whether a local save references content being removed. */
  saveReferenceChecker?: (info: { modId: string; entityIds: string[] }) => Promise<boolean> | boolean;
}

export interface ModOperationResult {
  ok: boolean;
  modId?: string;
  fingerprint?: string;
  installedCount?: number;
  updatedCount?: number;
  removedEntities?: number;
  blocked?: boolean;
  blockers?: string[];
  issues: InspectionIssue[];
  diagnostics: ContentDiagnostic[];
}

export interface InitializeResult {
  hydrated: number;
  failed: number;
}

function makeIssue(severity: InspectionIssue['severity'], code: InspectionIssue['code'], message: string, modId?: string): InspectionIssue {
  return { severity, code, message, modId };
}

function dedupeIssues(issues: InspectionIssue[]): InspectionIssue[] {
  const seen = new Set<string>();
  const out: InspectionIssue[] = [];
  for (const i of issues) {
    const key = `${i.severity}|${i.code}|${i.modId ?? ''}|${i.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(i);
  }
  return out;
}

function manifestOverlaps(manifest: ModManifest, otherId: string, otherVersion: string): boolean {
  if (manifest.incompatibilities.some((i) => i.id === otherId && (!i.version || satisfiesRange(otherVersion, i.version)))) return true;
  return false;
}

export class ModManager {
  readonly registry: ContentRegistry;
  readonly diagnostics: ContentDiagnostics;
  readonly assetResolver: AssetResolver;
  readonly store: ModRegistryStore;
  readonly providers: ModProviderRegistry;
  readonly gameVersion: string;
  private readonly now: () => number;
  private readonly saveReferenceChecker?: ModManagerOptions['saveReferenceChecker'];
  private initialized = false;

  constructor(options: ModManagerOptions = {}) {
    this.registry = options.registry ?? coreRegistry;
    this.diagnostics = this.registry.diagnostics;
    this.assetResolver = options.assetResolver ?? new AssetResolver(new AssetCache(), this.diagnostics);
    this.providers = options.providers ?? createDefaultProviderRegistry({ fetchImpl: options.fetchImpl });
    this.store = new ModRegistryStore(options.store ?? createDefaultStore('frontier-mods', 'mods'));
    this.gameVersion = options.gameVersion ?? GAME_VERSION;
    this.now = options.now ?? (() => Date.now());
    this.saveReferenceChecker = options.saveReferenceChecker;
  }

  private inspectionDeps(): InspectionDeps {
    return { registry: this.registry, providers: this.providers, gameVersion: this.gameVersion };
  }

  // -------------------------------------------------------------------------
  // Hydration (offline startup from cached package bytes)
  // -------------------------------------------------------------------------

  /** Loads installed mod records and registers their cached content through the shared pipeline. */
  async initialize(): Promise<InitializeResult> {
    if (this.initialized) return { hydrated: 0, failed: 0 };
    this.initialized = true;
    await this.store.load();
    const records = this.store.listMods();
    const byId = new Map(records.map((r) => [r.manifest.id, r]));
    const resolution = resolveDependencies(
      records.map((r) => r.manifest),
      records.map((r) => r.manifest.id),
    );
    for (const issue of resolution.issues) {
      if (issue.code === 'missing_dependency' || issue.code === 'version_incompatible') {
        this.diagnostics.warn(issue.code, `${issue.message} (installed content may be incomplete)`, { modId: issue.modId });
      }
    }
    const orderedIds = [...resolution.order, ...records.map((r) => r.manifest.id).filter((id) => !resolution.order.includes(id))];
    let hydrated = 0;
    let failed = 0;
    for (const id of orderedIds) {
      const record = byId.get(id);
      if (!record) continue;
      const ok = await this.hydrateRecord(record);
      if (ok) hydrated++;
      else failed++;
    }
    return { hydrated, failed };
  }

  private async hydrateRecord(record: InstalledModRecord): Promise<boolean> {
    const modId = record.manifest.id;
    if (this.registry.snapshotSource(modId).length > 0) return true;
    // Restore assets into the browser cache from retained package bytes (recovers after eviction).
    for (const asset of record.assets) {
      const bytes = record.packageFiles[asset.path];
      if (!bytes) {
        this.diagnostics.warn('missing_asset', `Cached package for "${record.manifest.name}" is missing asset "${asset.path}"; reinstall or repair the mod to restore it`, {
          modId,
          file: asset.path,
          origin: record.origin,
        });
        continue;
      }
      const result = await this.assetResolver.addAsset(modId, asset.path, bytes, { expectedSha256: asset.sha256, modId });
      if (!result.ok) {
        this.diagnostics.warn('missing_asset', `Asset "${asset.path}" from "${record.manifest.name}" could not be restored to the asset cache`, {
          modId,
          file: asset.path,
          origin: record.origin,
        });
      }
    }
    const rawFiles: RawContentFile[] = [];
    for (const [path, bytes] of Object.entries(record.packageFiles)) {
      if (!domainFromPath(path) || !path.toLowerCase().endsWith('.json')) continue;
      rawFiles.push({ path, content: undefined, text: utf8Decode(bytes) });
    }
    if (rawFiles.length === 0) return true;
    const result = loadContentFiles(this.registry, rawFiles, { origin: record.origin, sourceId: modId, modId }, CORE_LOAD_ORDER);
    if (result.failed > 0) {
      this.diagnostics.error('registration_failed', `Installed mod "${record.manifest.name}" failed to register ${result.failed} definition(s) on launch; its content was skipped`, {
        modId,
        origin: record.origin,
      });
      this.registry.removeSource(modId);
      return false;
    }
    return true;
  }

  // -------------------------------------------------------------------------
  // Inspection
  // -------------------------------------------------------------------------

  async inspectMod(sourceUrl: string): Promise<ModInspectionOutcome> {
    const outcome = await inspectModSource(this.inspectionDeps(), sourceUrl, { origin: 'community' });
    if (!outcome.ok) return outcome;
    return { ok: true, inspection: this.augmentModInspection(outcome.inspection, false) };
  }

  async inspectModpack(sourceUrl: string, options: { includeOptional?: boolean } = {}): Promise<ModpackInspectionOutcome> {
    const outcome = await inspectModpackSource(this.inspectionDeps(), sourceUrl, options);
    if (!outcome.ok) return outcome;
    const inspection = this.augmentModpackInspection(outcome.inspection);
    return { ok: true, inspection };
  }

  /** Inspects a set of in-memory package files (Mod Studio export or local import). */
  async inspectLocalFiles(files: Map<string, Uint8Array>, meta: { sourceUrl?: string; displaySource?: string } = {}): Promise<ModInspectionOutcome> {
    const outcome = await inspectFileMap(this.inspectionDeps(), files, {
      sourceUrl: meta.sourceUrl ?? 'studio://local-draft',
      providerId: 'local',
      displaySource: meta.displaySource ?? 'Local package',
      origin: 'custom',
    });
    if (!outcome.ok) return outcome;
    const inspection = { ...outcome.inspection, sourceUrl: meta.sourceUrl ?? `studio://${outcome.inspection.manifest.id}`, displaySource: meta.displaySource ?? 'Local Mod Studio package' };
    return { ok: true, inspection: this.augmentModInspection(inspection, false) };
  }

  private augmentModInspection(inspection: ModInspection, allowExisting: boolean): ModInspection {
    const issues = [...inspection.issues];
    const manifest = inspection.manifest;
    const installed = this.store.installedManifests;
    const existing = this.store.getMod(manifest.id);
    if (existing && !allowExisting) {
      issues.push(makeIssue('error', 'duplicate_id', `"${manifest.name}" is already installed (v${existing.manifest.version}). Remove it or use Update instead.`, manifest.id));
    }
    const others = installed.filter((m) => m.id !== manifest.id);
    if (allowExisting) {
      // Ensure every installed mod's dependency constraints remain satisfied with the new version.
      const res = resolveDependencies([...others, manifest], [...others.map((m) => m.id), manifest.id]);
      for (const di of res.issues) {
        if (di.code === 'missing_dependency') continue; // unrelated missing deps are reported at their own install time
        issues.push(makeIssue(di.severity === 'error' ? 'error' : 'warning', di.code, di.message, di.modId ?? manifest.id));
      }
    } else {
      const res = resolveDependencies([...installed, manifest], [manifest.id]);
      for (const di of res.issues) issues.push(makeIssue(di.severity === 'error' ? 'error' : 'warning', di.code, di.message, di.modId ?? manifest.id));
    }
    // Incompatibilities in both directions against every installed mod.
    for (const other of others) {
      if (manifestOverlaps(manifest, other.id, other.version)) {
        issues.push(makeIssue('error', 'mod_conflict', `"${manifest.name}" is incompatible with installed mod "${other.name}" (${other.id})`, manifest.id));
      }
      if (manifestOverlaps(other, manifest.id, manifest.version)) {
        issues.push(makeIssue('error', 'mod_conflict', `Installed mod "${other.name}" is incompatible with "${manifest.name}"`, other.id));
      }
    }
    const deduped = dedupeIssues(issues);
    return { ...inspection, issues: deduped, canInstall: !hasErrors(deduped) };
  }

  private augmentModpackInspection(inspection: ModpackInspection): ModpackInspection {
    const issues = [...inspection.issues];
    const existingPack = this.store.getPack(inspection.pack.id);
    if (existingPack) {
      issues.push(makeIssue('error', 'duplicate_id', `Modpack "${inspection.pack.name}" is already installed. Remove it before installing again.`, inspection.pack.id));
    }
    const packModIds = new Set(inspection.mods.map((m) => m.manifest.id));
    const installed = this.store.installedManifests;
    for (const mod of inspection.mods) {
      for (const other of installed) {
        if (packModIds.has(other.id)) continue;
        if (manifestOverlaps(mod.manifest, other.id, other.version) || manifestOverlaps(other, mod.manifest.id, mod.manifest.version)) {
          issues.push(
            makeIssue(
              mod.optional ? 'warning' : 'error',
              'mod_conflict',
              `Pack mod "${mod.manifest.name}" conflicts with installed mod "${other.name}" (${other.id})`,
              mod.manifest.id,
            ),
          );
        }
      }
    }
    const deduped = dedupeIssues(issues);
    return { ...inspection, issues: deduped, canInstall: !hasErrors(deduped) };
  }

  // -------------------------------------------------------------------------
  // Install / update / remove
  // -------------------------------------------------------------------------

  private requireSecurityAck(acknowledged: boolean, id: string, issues: InspectionIssue[]): boolean {
    if (acknowledged) return true;
    const message = 'Installation requires explicit acknowledgement of the community content security notice';
    issues.push(makeIssue('error', 'security_ack', message, id));
    this.diagnostics.error('security_ack', message, { modId: id });
    return false;
  }

  async install(inspection: ModInspection, options: { acknowledgeSecurity: boolean }): Promise<ModOperationResult> {
    const modId = inspection.manifest.id;
    const issues: InspectionIssue[] = [];
    if (!this.requireSecurityAck(options.acknowledgeSecurity === true, modId, issues)) {
      return this.fail(modId, issues);
    }
    if (this.store.getMod(modId)) {
      issues.push(makeIssue('error', 'duplicate_id', `"${inspection.manifest.name}" is already installed`, modId));
      return this.fail(modId, issues);
    }
    const fresh = this.augmentModInspection(inspection, false);
    if (!fresh.canInstall) return this.fail(modId, fresh.issues.filter((i) => i.severity === 'error'));
    return this.commitMods([fresh], {});
  }

  async update(modId: string): Promise<ModOperationResult> {
    const record = this.store.getMod(modId);
    if (!record) return this.fail(modId, [makeIssue('error', 'schema', `Mod "${modId}" is not installed`, modId)]);
    if (record.origin === 'custom') {
      return this.fail(modId, [makeIssue('error', 'schema', `Local Mod Studio content is updated by re-exporting and installing it from the Mod Studio`, modId)]);
    }
    const outcome = await inspectModSource(this.inspectionDeps(), record.sourceUrl, { origin: 'community', excludeSources: [modId] });
    if (!outcome.ok) return this.fail(modId, outcome.issues);
    if (outcome.inspection.manifest.id !== modId) {
      return this.fail(modId, [makeIssue('error', 'schema', `Source now provides "${outcome.inspection.manifest.id}" instead of "${modId}"`, modId)]);
    }
    const fresh = this.augmentModInspection(outcome.inspection, true);
    if (!fresh.canInstall) return this.fail(modId, fresh.issues.filter((i) => i.severity === 'error'));
    return this.commitMods([fresh], { actionOverride: 'update' });
  }

  async installPack(inspection: ModpackInspection, options: { acknowledgeSecurity: boolean; includeOptional?: boolean }): Promise<ModOperationResult> {
    const packId = inspection.pack.id;
    const issues: InspectionIssue[] = [];
    if (!this.requireSecurityAck(options.acknowledgeSecurity === true, packId, issues)) return this.fail(packId, issues);
    if (this.store.getPack(packId)) {
      return this.fail(packId, [makeIssue('error', 'duplicate_id', `Modpack "${inspection.pack.name}" is already installed`, packId)]);
    }
    if (!inspection.canInstall) return this.fail(packId, inspection.issues.filter((i) => i.severity === 'error'));
    const includeOptional = options.includeOptional === true;
    const selected = inspection.mods.filter((m) => !m.optional || includeOptional);
    if (selected.length === 0) return this.fail(packId, [makeIssue('error', 'schema', 'Modpack contains no installable mods', packId)]);
    for (const m of selected) {
      if (!m.canInstall) {
        for (const i of m.issues.filter((x) => x.severity === 'error')) issues.push({ ...i, modId: m.manifest.id });
      }
    }
    const roots = selected.map((m) => m.manifest.id);
    const resolution = resolveDependencies(selected.map((m) => m.manifest), roots);
    for (const di of resolution.issues) issues.push(makeIssue(di.severity === 'error' ? 'error' : 'warning', di.code, di.message, di.modId));
    if (issues.some((i) => i.severity === 'error')) return this.fail(packId, issues);

    const packRecord: InstalledModpackRecord = {
      pack: inspection.pack,
      sourceUrl: inspection.sourceUrl,
      providerId: inspection.providerId,
      displaySource: inspection.displaySource,
      installedAt: this.now(),
      checksum: inspection.packChecksum,
      fingerprint: inspection.fingerprint,
      modIds: selected.map((m) => m.manifest.id),
      integrity: inspection.checksumValid ? 'verified' : 'unverified',
    };
    const result = await this.commitMods(selected, { packRecord });
    if (result.ok) {
      await this.appendHistorySafe({
        id: packId,
        version: inspection.pack.version,
        action: 'install',
        at: this.now(),
        source: inspection.sourceUrl,
        providerId: inspection.providerId,
        fingerprint: inspection.fingerprint,
        manifestChecksum: inspection.packChecksum,
        integrity: 'verified',
        files: [],
        scripts: [],
        assets: [],
      });
      return { ...result, modId: packId, fingerprint: inspection.fingerprint };
    }
    return result;
  }

  async remove(modId: string, options: { force?: boolean } = {}): Promise<ModOperationResult> {
    const record = this.store.getMod(modId);
    if (!record) return this.fail(modId, [makeIssue('error', 'schema', `Mod "${modId}" is not installed`, modId)]);
    const blockers: string[] = [];
    for (const other of this.store.listMods()) {
      if (other.manifest.id === modId) continue;
      const deps = findDependents(modId, [other.manifest]);
      if (deps.length > 0) blockers.push(`Mod "${other.manifest.name}" depends on "${record.manifest.name}"`);
    }
    const referencingPacks = this.store.listPacks().filter((p) => p.modIds.includes(modId));
    for (const pack of referencingPacks) blockers.push(`Modpack "${pack.pack.name}" references "${record.manifest.name}"`);
    const removedRecords = this.registry.snapshotSource(modId);
    const removedIds = new Set(removedRecords.map((r) => r.id));
    for (const rec of this.registry.allRecords()) {
      if (rec.sourceId === modId) continue;
      for (const edge of collectReferences(rec.domain, rec.def)) {
        if (removedIds.has(edge.id)) {
          blockers.push(`Entity "${rec.id}" references "${edge.id}" from "${record.manifest.name}"`);
          break;
        }
      }
    }
    if (this.saveReferenceChecker) {
      try {
        if (await this.saveReferenceChecker({ modId, entityIds: Array.from(removedIds) })) {
          blockers.push('A saved game references content from this mod');
        }
      } catch {
        // Save-reference detection is advisory; never block removal because a save could not be read.
      }
    }
    if (blockers.length > 0 && !options.force) {
      const message = `Removing "${record.manifest.name}" would invalidate dependent content: ${blockers.join('; ')}`;
      this.diagnostics.warn('removal_blocked', message, { modId });
      return {
        ok: false,
        modId,
        blocked: true,
        blockers,
        issues: [makeIssue('error', 'removal_blocked', message, modId)],
        diagnostics: this.diagnostics.forSource(modId),
      };
    }
    this.registry.removeSource(modId);
    const orphanShas = this.assetResolver.unbindOwner(modId);
    for (const sha of orphanShas) {
      if (!this.assetResolver.isShaReferenced(sha)) await this.assetResolver.getCache().delete(sha);
    }
    for (const pack of referencingPacks) await this.store.savePack({ ...pack, broken: true });
    await this.store.deleteMod(modId);
    this.diagnostics.clearSource(modId);
    await this.appendHistorySafe({
      id: modId,
      version: record.manifest.version,
      action: 'remove',
      at: this.now(),
      source: record.sourceUrl,
      providerId: record.providerId,
      fingerprint: record.fingerprint,
      manifestChecksum: record.manifestChecksum,
      integrity: record.integrity,
      files: record.files.map((f) => ({ path: f.path, sha256: f.sha256, size: f.size, role: f.role })),
      scripts: record.scripts.map((s) => ({ path: s.path, sha256: s.sha256, permissions: s.permissions })),
      assets: record.assets.map((a) => ({ path: a.path, sha256: a.sha256, format: a.format ?? 'png', size: a.size })),
    });
    return { ok: true, modId, removedEntities: removedRecords.length, issues: [], diagnostics: this.diagnostics.forSource(modId) };
  }

  async removePack(packId: string): Promise<{ ok: boolean; issues: InspectionIssue[] }> {
    const pack = this.store.getPack(packId);
    if (!pack) return { ok: false, issues: [makeIssue('error', 'schema', `Modpack "${packId}" is not installed`, packId)] };
    await this.store.deletePack(packId);
    await this.appendHistorySafe({
      id: packId,
      version: pack.pack.version,
      action: 'remove',
      at: this.now(),
      source: pack.sourceUrl,
      providerId: pack.providerId,
      fingerprint: pack.fingerprint,
      manifestChecksum: pack.checksum,
      integrity: pack.integrity,
      files: [],
      scripts: [],
      assets: [],
    });
    return { ok: true, issues: [] };
  }

  // -------------------------------------------------------------------------
  // Transactional commit
  // -------------------------------------------------------------------------

  private async commitMods(
    mods: ModInspection[],
    options: { packRecord?: InstalledModpackRecord; actionOverride?: 'update' },
  ): Promise<ModOperationResult> {
    const now = this.now();
    interface Staged {
      insp: ModInspection;
      modId: string;
      existed: boolean;
      oldRecord?: InstalledModRecord;
      oldRecords: EntityRecord[];
      newRecord?: InstalledModRecord;
      touched: boolean;
    }
    const staged: Staged[] = mods.map((insp) => {
      const id = insp.manifest.id;
      return {
        insp,
        modId: id,
        existed: this.store.getMod(id) !== undefined,
        oldRecord: this.store.getMod(id),
        oldRecords: this.registry.snapshotSource(id),
        touched: false,
      };
    });
    const failureIssues: InspectionIssue[] = [];

    const rollback = async (restoreStorage: string[]): Promise<void> => {
      // Restore storage entries that were already overwritten.
      for (const id of restoreStorage) {
        const st = staged.find((s) => s.modId === id);
        if (!st) continue;
        try {
          if (st.oldRecord) await this.store.saveMod(st.oldRecord);
          else await this.store.deleteMod(id);
        } catch {
          // best effort
        }
      }
      if (options.packRecord) {
        try {
          await this.store.deletePack(options.packRecord.pack.id);
        } catch {
          // best effort
        }
      }
      for (const st of staged) {
        if (!st.touched) continue;
        this.registry.removeSource(st.modId);
        if (st.oldRecords.length > 0) this.registry.restoreRecords(st.oldRecords);
        this.assetResolver.unbindOwner(st.modId);
        if (st.oldRecord) this.restoreAssetRefs(st.oldRecord);
      }
    };

    for (const st of staged) {
      const { insp, modId } = st;
      st.touched = true;
      // Remove previous registration/refs for this source (update case).
      if (this.registry.snapshotSource(modId).length > 0) this.registry.removeSource(modId);
      this.assetResolver.unbindOwner(modId);

      let failed = false;
      // 1. Assets (validated in inspection, stored content-addressed).
      for (const asset of insp.assets) {
        if (!asset.valid) continue;
        const file = insp.files.find((f) => f.path === asset.path && f.role === 'asset');
        if (!file?.bytes) {
          failureIssues.push(makeIssue('error', 'missing_asset', `Asset "${asset.path}" has no downloaded bytes`, modId));
          failed = true;
          break;
        }
        const stored = await this.assetResolver.addAsset(modId, asset.path, file.bytes, { expectedSha256: asset.sha256, modId });
        if (!stored.ok) {
          failureIssues.push(makeIssue('error', 'asset_invalid', `Asset "${asset.path}" could not be cached: ${stored.issues.map((i) => i.message).join('; ')}`, modId));
          failed = true;
          break;
        }
      }
      if (failed) break;

      // 2. Entity definitions through the shared ContentLoader/Registry pipeline.
      const rawFiles: RawContentFile[] = [];
      for (const f of insp.files) {
        if (f.role !== 'entity' || !f.bytes) continue;
        rawFiles.push({ path: f.path, content: undefined, text: utf8Decode(f.bytes) });
      }
      if (rawFiles.length > 0) {
        const result = loadContentFiles(this.registry, rawFiles, { origin: insp.origin, sourceId: modId, modId }, CORE_LOAD_ORDER);
        if (result.failed > 0) {
          failureIssues.push(makeIssue('error', 'registration_failed', `Content from "${insp.manifest.name}" failed validation or collided with existing content; nothing was installed`, modId));
          failed = true;
          break;
        }
      }
      if (failed) break;

      // 3. Build the persistent record.
      const packageFiles: Record<string, Uint8Array> = {};
      for (const f of insp.files) if (f.bytes) packageFiles[f.path] = f.bytes;
      for (const s of insp.scripts) if (s.bytes) packageFiles[s.path] = s.bytes;
      const existing = this.store.getMod(modId);
      const record: InstalledModRecord = {
        manifest: insp.manifest,
        sourceUrl: insp.sourceUrl,
        providerId: insp.providerId,
        displaySource: insp.displaySource,
        origin: insp.origin,
        installedAt: existing?.installedAt ?? now,
        updatedAt: now,
        manifestChecksum: insp.manifestChecksum,
        fingerprint: insp.fingerprint,
        integrity: insp.manifestChecksumValid && insp.pinValid !== false ? 'verified' : 'unverified',
        files: insp.files.map((f) => ({
          path: f.path,
          sha256: f.sha256,
          size: f.size,
          role: f.role,
          format: insp.assets.find((a) => a.path === f.path)?.format ?? undefined,
          width: insp.assets.find((a) => a.path === f.path)?.width,
          height: insp.assets.find((a) => a.path === f.path)?.height,
        })),
        scripts: insp.scripts.map((s) => ({ path: s.path, sha256: s.sha256, size: s.size, permissions: s.permissions, name: s.name })),
        entities: insp.entities.filter((e) => e.valid).map((e) => ({ id: e.id, domain: e.domain as ContentDomain, kind: e.kind, name: e.name, file: e.file })),
        assets: insp.assets.map((a) => ({ path: a.path, sha256: a.sha256, size: a.size, format: a.format })),
        packageFiles,
      };
      st.newRecord = record;
    }

    if (failureIssues.length > 0) {
      await rollback([]);
      const registryErrors = this.diagnostics.errors().slice(-8);
      return { ok: false, issues: dedupeIssues([...failureIssues, ...registryErrors.map((d) => makeIssue('error', d.code, d.message, d.modId))]), diagnostics: registryErrors };
    }

    // 4. Persist all new records and the modpack record. Roll back on failure.
    const savedIds: string[] = [];
    try {
      for (const st of staged) {
        await this.store.saveMod(st.newRecord!);
        savedIds.push(st.modId);
      }
      if (options.packRecord) await this.store.savePack(options.packRecord);
    } catch (err) {
      for (const id of savedIds) {
        const st = staged.find((s) => s.modId === id)!;
        try {
          if (st.oldRecord) await this.store.saveMod(st.oldRecord);
          else await this.store.deleteMod(id);
        } catch {
          // best effort
        }
      }
      await rollback(savedIds);
      const message = `Could not persist installed content (${err instanceof Error ? err.message : String(err)}). Existing content was restored.`;
      this.diagnostics.error('storage_error', message, { modId: staged[0]?.modId });
      return { ok: false, issues: [makeIssue('error', 'storage_error', message, staged[0]?.modId)], diagnostics: this.diagnostics.errors().slice(-8) };
    }

    // 5. History.
    for (const st of staged) {
      const rec = st.newRecord!;
      const action = options.actionOverride === 'update' || st.existed ? 'update' : 'install';
      await this.appendHistorySafe({
        id: st.modId,
        version: st.insp.manifest.version,
        action,
        at: now,
        source: st.insp.sourceUrl,
        providerId: st.insp.providerId,
        fingerprint: st.insp.fingerprint,
        manifestChecksum: st.insp.manifestChecksum,
        integrity: rec.integrity,
        files: rec.files.map((f) => ({ path: f.path, sha256: f.sha256, size: f.size, role: f.role })),
        scripts: rec.scripts.map((s) => ({ path: s.path, sha256: s.sha256, permissions: s.permissions })),
        assets: rec.assets.map((a) => ({ path: a.path, sha256: a.sha256, format: a.format ?? 'png', size: a.size })),
      });
    }

    const updatedCount = staged.filter((s) => s.existed).length;
    const fingerprint = staged.length === 1 ? staged[0].insp.fingerprint : options.packRecord?.fingerprint ?? (await this.getContentFingerprint());
    return {
      ok: true,
      modId: staged[0]?.modId,
      fingerprint,
      installedCount: staged.length - updatedCount,
      updatedCount,
      issues: [],
      diagnostics: this.diagnostics.errors().filter((d) => staged.some((s) => s.modId === d.modId)),
    };
  }

  private restoreAssetRefs(record: InstalledModRecord): void {
    for (const asset of record.assets) {
      const bytes = record.packageFiles[asset.path];
      if (bytes) {
        // Re-validate/add asynchronously is not needed for the binding; cache bytes if missing.
        this.assetResolver.bind(record.manifest.id, asset.path, asset.sha256);
        void bytes;
      } else {
        this.assetResolver.bind(record.manifest.id, asset.path, asset.sha256);
      }
    }
  }

  private async appendHistorySafe(entry: InstalledHistoryEntry): Promise<void> {
    try {
      await this.store.appendHistory(entry);
    } catch (err) {
      this.diagnostics.warn('storage_error', `Installation history could not be saved: ${err instanceof Error ? err.message : String(err)}`, { modId: entry.id });
    }
  }

  private fail(modId: string, issues: InspectionIssue[]): ModOperationResult {
    return { ok: false, modId, issues: dedupeIssues(issues), diagnostics: this.diagnostics.forSource(modId) };
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  listInstalled(): InstalledModRecord[] {
    return this.store.listMods();
  }

  listInstalledPacks(): InstalledModpackRecord[] {
    return this.store.listPacks();
  }

  listHistory(): InstalledHistoryEntry[] {
    return this.store.getHistory();
  }

  getMod(modId: string): InstalledModRecord | undefined {
    return this.store.getMod(modId);
  }

  getPack(packId: string): InstalledModpackRecord | undefined {
    return this.store.getPack(packId);
  }

  /** Deterministic fingerprint of all locally installed mods and modpacks. */
  async getContentFingerprint(): Promise<string> {
    const mods: ResolvedModIdentity[] = this.store.listMods().map((r) => ({
      id: r.manifest.id,
      version: r.manifest.version,
      manifestChecksum: r.manifestChecksum,
      files: [
        ...r.files.map((f) => ({ path: f.path, sha256: f.sha256 })),
        ...r.scripts.map((s) => ({ path: s.path, sha256: s.sha256 })),
      ],
    }));
    for (const pack of this.store.listPacks()) {
      mods.push({ id: `modpack:${pack.pack.id}`, version: pack.pack.version, manifestChecksum: pack.checksum, files: [] });
    }
    return computeContentFingerprint({ gameVersion: this.gameVersion, mods });
  }

  getDiagnostics(): readonly ContentDiagnostic[] {
    return this.diagnostics.all();
  }
}

export { isGameVersionCompatible };
