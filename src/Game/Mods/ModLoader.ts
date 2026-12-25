// Pre-install inspection for mods and modpacks. Nothing is registered here:
// every manifest, file, entity definition, asset and script is parsed,
// verified and validated in isolation (using a sandbox ContentRegistry seeded
// with the current content) so incomplete or malicious packages are reported
// before the user accepts installation.

import type { ContentDiagnostics } from '../Content/ContentDiagnostics';
import type { ContentDomain, EntityRegistrationContext } from '../Content/domainTypes';
import { CONTENT_DOMAINS } from '../Content/domainTypes';
import { collectReferences, ContentRegistry } from '../Content/ContentRegistry';
import { CORE_LOAD_ORDER, domainFromPath, loadContentFiles } from '../Content/ContentLoader';
import { validateEntityDefinition } from '../Content/schemas';
import { validateAsset, type AssetIssue } from '../Assets/AssetValidator';
import { computeContentFingerprint, type ResolvedModIdentity } from '../Security/IntegrityVerifier';
import { formatChecksum, normalizeHexChecksum, sha256Hex } from '../Security/HashVerifier';
import { computeManifestChecksum } from '../Security/IntegrityVerifier';
import { utf8Decode } from '../Security/Bytes';
import { isGameVersionCompatible, resolveDependencies, satisfiesRange, type DependencyIssue } from './ModDependencyResolver';
import type { ModFileRef, ModManifest, ModScriptRef, ScriptPermission } from './ModManifest';
import { parseModManifest } from './ModManifest';
import { parseModpackManifest, verifyModpackChecksum, type ModpackModRef } from './Modpack';
import { ModFetchError, type ModProviderRegistry, type ResolvedSource } from './ModProvider';
import type {
  ChecksumStatus,
  FileRole,
  InspectedAsset,
  InspectedEntity,
  InspectedFile,
  InspectedScript,
  InspectionIssue,
  ModInspection,
  ModpackInspection,
} from './ModInspection';
import { collectScriptPermissions, hasErrors } from './ModInspection';
import { GAME_VERSION } from './ModManifest';
import { isValidRange } from './ModDependencyResolver';

export interface InspectionDeps {
  registry: ContentRegistry;
  providers: ModProviderRegistry;
  gameVersion?: string;
}

export type ModInspectionOutcome =
  | { ok: true; inspection: ModInspection }
  | { ok: false; sourceUrl: string; issues: InspectionIssue[] };

export type ModpackInspectionOutcome =
  | { ok: true; inspection: ModpackInspection }
  | { ok: false; sourceUrl: string; issues: InspectionIssue[] };

export type ExpectedPin = { id: string; version?: string; checksum?: string };

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/{2,}/g, '/');
}

function issue(severity: InspectionIssue['severity'], code: InspectionIssue['code'], message: string, extra: Partial<InspectionIssue> = {}): InspectionIssue {
  return { severity, code, message, ...extra };
}

function issueFromError(err: unknown, code: InspectionIssue['code'], extra: Partial<InspectionIssue> = {}): InspectionIssue {
  if (err instanceof ModFetchError) {
    const friendly =
      err.kind === 'timeout'
        ? `Download timed out: ${err.message}`
        : err.kind === 'network'
          ? `${err.message} (check the URL and whether the host allows cross-origin requests)`
          : err.message;
    return issue('error', code, friendly, { ...extra, file: extra.file });
  }
  return issue('error', code, err instanceof Error ? err.message : String(err), extra);
}

function dedupeIssues(issues: InspectionIssue[]): InspectionIssue[] {
  const seen = new Set<string>();
  const out: InspectionIssue[] = [];
  for (const i of issues) {
    const key = `${i.severity}|${i.code}|${i.modId ?? ''}|${i.file ?? ''}|${i.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(i);
  }
  return out;
}

function checksumStatus(actual: string, expected: string | undefined, hasDeclared: boolean): ChecksumStatus {
  if (!hasDeclared || !expected) return 'missing';
  return actual === expected ? 'verified' : 'mismatch';
}

/** Creates a sandbox registry seeded with everything currently registered. */
function createSandbox(base: ContentRegistry, excludeSources: string[] = []): { registry: ContentRegistry; diagnostics: ContentDiagnostics } {
  const diagnostics = new (base.diagnostics.constructor as new () => ContentDiagnostics)();
  const sandbox = new ContentRegistry(diagnostics);
  for (const record of base.allRecords()) {
    if (excludeSources.includes(record.sourceId)) continue;
    sandbox.register(record.domain, record.def, {
      origin: record.origin,
      sourceId: record.sourceId,
      modId: record.modId,
      file: record.file,
    });
  }
  return { registry: sandbox, diagnostics };
}

interface FetchedFile {
  path: string;
  bytes: Uint8Array;
  role: FileRole;
  ref?: ModFileRef;
  scriptRef?: ModScriptRef;
}

export interface BuildInspectionParams {
  sourceUrl: string;
  providerId: string;
  displaySource: string;
  manifestUrl?: string;
  manifestRaw: unknown;
  manifestBytesCount: number;
  fetched: FetchedFile[];
  initialIssues: InspectionIssue[];
  origin: 'community' | 'custom';
  optional?: boolean;
  expectedPin?: ExpectedPin;
  /** Sources whose already-registered records are being replaced by this inspection (updates). */
  excludeSources?: string[];
}

/**
 * Core inspection builder shared by remote mod sources, modpacks, local Mod
 * Studio packages and tests. It validates every element and computes the
 * deterministic content fingerprint without touching the live registry.
 */
export async function buildModInspection(deps: InspectionDeps, params: BuildInspectionParams): Promise<ModInspectionOutcome> {
  const gameVersion = deps.gameVersion ?? GAME_VERSION;
  const issues: InspectionIssue[] = [...params.initialIssues];
  const parsed = parseModManifest(params.manifestRaw);
  if (!parsed.ok || !parsed.manifest) {
    for (const m of parsed.issues) issues.push(issue('error', 'schema', m));
    return { ok: false, sourceUrl: params.sourceUrl, issues: dedupeIssues(issues) };
  }
  const manifest = parsed.manifest;
  const modId = manifest.id;
  const rawRecord = params.manifestRaw as Record<string, unknown>;

  // --- Manifest integrity -------------------------------------------------
  const actualManifestHex = normalizeHexChecksum(await computeManifestChecksum(rawRecord, 'checksum'));
  const manifestChecksum = actualManifestHex ? formatChecksum(actualManifestHex) : `sha256:${await sha256Hex('')}`;
  const declaredHex = normalizeHexChecksum(rawRecord.checksum);
  const declaredManifestChecksum = declaredHex ? formatChecksum(declaredHex) : null;
  let manifestChecksumValid = false;
  if (declaredManifestChecksum === null) {
    issues.push(issue('error', 'checksum_missing', 'Manifest has no checksum field; it must be present so versions can be pinned and verified', { modId }));
  } else if (declaredManifestChecksum !== manifestChecksum) {
    issues.push(
      issue('error', 'checksum_mismatch', `Manifest checksum mismatch (expected ${declaredManifestChecksum}, got ${manifestChecksum})`, { modId, file: 'manifest.json' }),
    );
  } else {
    manifestChecksumValid = true;
  }

  // --- Pinning (modpacks) --------------------------------------------------
  let pinValid: boolean | undefined;
  if (params.expectedPin) {
    const pin = params.expectedPin;
    let ok = true;
    if (pin.id !== manifest.id) {
      ok = false;
      issues.push(issue('error', 'schema', `Modpack references "${pin.id}" but the manifest declares "${manifest.id}"`, { modId }));
    }
    if (pin.version && !satisfiesRange(manifest.version, pin.version)) {
      ok = false;
      issues.push(issue('error', 'version_incompatible', `Modpack pins version "${pin.version}" but the manifest is ${manifest.version}`, { modId }));
    }
    if (pin.checksum) {
      const pinHex = normalizeHexChecksum(pin.checksum);
      if (!pinHex || pinHex !== actualManifestHex) {
        ok = false;
        issues.push(issue('error', 'checksum_mismatch', `Modpack pins manifest checksum ${pin.checksum} but the manifest checksum is ${manifestChecksum}`, { modId }));
      }
    }
    pinValid = ok;
  }

  // --- Game compatibility ---------------------------------------------------
  const gameCompatible = isGameVersionCompatible(manifest.gameVersion, gameVersion);
  if (!gameCompatible) {
    issues.push(issue('error', 'version_incompatible', `Mod requires game version ${manifest.gameVersion}; this game is ${gameVersion}`, { modId }));
  }

  // --- Files, entities, assets, scripts ------------------------------------
  const scriptPaths = new Set(manifest.scripts.map((s) => normalizePath(s.path)));
  const fileRefsByPath = new Map<string, ModFileRef>();
  for (const ref of manifest.files) fileRefsByPath.set(normalizePath(ref.path), ref);
  const scriptRefsByPath = new Map<string, ModScriptRef>();
  for (const ref of manifest.scripts) scriptRefsByPath.set(normalizePath(ref.path), ref);

  const inspectedFiles: InspectedFile[] = [];
  const inspectedScripts: InspectedScript[] = [];
  const assetMap = new Map<string, InspectedAsset>();
  const inspectedEntities: InspectedEntity[] = [];
  const rawEntityEntries = new Map<ContentDomain, Array<{ raw: unknown; file: string }>>();
  const entityAssetRefs: Array<{ entityId: string; role: string; path: string }> = [];
  let totalDownloadBytes = params.manifestBytesCount;
  let totalAssetBytes = 0;

  // Unfold fetched files by path.
  const fetchedByPath = new Map<string, FetchedFile>();
  for (const f of params.fetched) {
    const p = normalizePath(f.path);
    const existing = fetchedByPath.get(p);
    if (existing) {
      issues.push(issue('error', 'duplicate_id', `Duplicate file entry "${f.path}" in package`, { modId, file: f.path }));
      continue;
    }
    fetchedByPath.set(p, f);
  }

  // Scripts first (so the same path listed in files is not fetched twice).
  for (const scriptRef of manifest.scripts) {
    const p = normalizePath(scriptRef.path);
    const fetched = fetchedByPath.get(p);
    if (!fetched) continue; // fetch failure was already recorded by the caller
    const bytes = fetched.bytes;
    totalDownloadBytes += bytes.length;
    const actual = formatChecksum(await sha256Hex(bytes));
    const expected = scriptRef.sha256;
    const status = checksumStatus(actual, expected, expected !== undefined);
    if (expected === undefined) {
      issues.push(issue('error', 'checksum_missing', `Script "${p}" has no sha256 checksum in the manifest`, { modId, file: p }));
    } else if (status === 'mismatch') {
      issues.push(issue('error', 'checksum_mismatch', `Script "${p}" checksum mismatch (expected ${expected}, got ${actual})`, { modId, file: p }));
    }
    if (bytes.length > 2 * 1024 * 1024) {
      issues.push(issue('error', 'script_load', `Script "${p}" exceeds the 2 MiB script size limit`, { modId, file: p }));
    }
    let text: string | undefined;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      issues.push(issue('error', 'script_load', `Script "${p}" is not valid UTF-8 text`, { modId, file: p }));
    }
    inspectedScripts.push({
      path: p,
      name: scriptRef.name,
      size: bytes.length,
      sha256: actual,
      expectedSha256: expected,
      checksumStatus: status,
      permissions: scriptRef.permissions,
      bytes,
      text,
    });
  }

  // Entity JSON files: parse and validate each definition.
  const entityDomainByPath = new Map<string, ContentDomain>();
  for (const [p, fetched] of fetchedByPath) {
    if (scriptPaths.has(p)) continue;
    const mapped = domainFromPath(p);
    if (mapped && p.toLowerCase().endsWith('.json')) {
      entityDomainByPath.set(p, mapped.domain);
    }
    const ref = fetched.ref;
    const expected = ref?.sha256;
    const actual = formatChecksum(await sha256Hex(fetched.bytes));
    let bytes = fetched.bytes;
    let sha = actual;
    const status = checksumStatus(actual, expected, expected !== undefined);
    if (expected === undefined) {
      issues.push(issue('error', 'checksum_missing', `File "${p}" has no sha256 checksum in the manifest`, { modId, file: p }));
    } else if (status === 'mismatch') {
      issues.push(issue('error', 'checksum_mismatch', `File "${p}" checksum mismatch (expected ${expected}, got ${actual})`, { modId, file: p }));
    }
    if (ref?.size !== undefined && ref.size !== fetched.bytes.length) {
      issues.push(issue('error', 'size_mismatch', `File "${p}" is ${fetched.bytes.length} bytes but the manifest declares ${ref.size}`, { modId, file: p }));
    }

    const role: FileRole = entityDomainByPath.has(p) ? 'entity' : fetched.role;
    totalDownloadBytes += fetched.bytes.length;
    if (role === 'asset') {
      const validation = await validateAsset(fetched.bytes, { pathHint: p });
      totalAssetBytes += fetched.bytes.length;
      if (!validation.ok || !validation.bytes || !validation.sha256) {
        for (const ai of validation.issues) {
          issues.push(assetIssueToInspection(ai, p, modId));
        }
      } else {
        if (validation.sanitized) {
          bytes = validation.bytes;
          sha = validation.sha256;
        }
      }
      const asset: InspectedAsset = {
        path: p,
        size: (validation.ok && validation.bytes ? validation.bytes.length : fetched.bytes.length),
        sha256: validation.sha256 ?? actual,
        format: validation.format,
        width: validation.width,
        height: validation.height,
        valid: validation.ok,
        sanitized: validation.sanitized,
        referencedBy: [],
        issues: validation.issues.map((i) => i.message),
      };
      inspectedFiles.push({ path: p, role: 'asset', size: asset.size, sha256: asset.sha256, expectedSha256: expected, checksumStatus: status, bytes });
      // Temporarily stash asset record on a side map.
      assetMap.set(p, asset);
      continue;
    }
    inspectedFiles.push({ path: p, role, size: bytes.length, sha256: sha, expectedSha256: expected, checksumStatus: status, bytes });

    if (role === 'entity') {
      const domain = entityDomainByPath.get(p)!;
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(utf8Decode(fetched.bytes));
      } catch (err) {
        issues.push(issue('error', 'invalid_json', `Invalid JSON in ${p}: ${err instanceof Error ? err.message : String(err)}`, { modId, file: p }));
        continue;
      }
      const entries = Array.isArray(parsedJson)
        ? parsedJson
        : parsedJson && typeof parsedJson === 'object' && Array.isArray((parsedJson as { entities?: unknown }).entities) && (parsedJson as { id?: unknown }).id === undefined
          ? (parsedJson as { entities: unknown[] }).entities
          : [parsedJson];
      for (const raw of entries) {
        const rawId = raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? (raw as { id: string }).id : undefined;
        const validation = validateEntityDefinition(domain, raw, params.origin);
        const valid = validation.ok && validation.value !== null;
        const entityIssues: string[] = validation.issues.map((i) => `${i.path}: ${i.message}`);
        if (validation.declaredOriginIgnored) {
          issues.push(issue('warning', 'origin_spoof', `Declared origin in ${p} was ignored; origin "${params.origin}" is assigned by the loader`, { modId, file: p }));
        }
        if (valid && validation.value) {
          const refs = collectReferences(domain, validation.value);
          inspectedEntities.push({
            domain,
            id: validation.value.id,
            kind: validation.value.kind,
            name: validation.value.name,
            description: validation.value.description,
            file: p,
            valid: true,
            issues: [],
            references: refs,
          });
          const list = rawEntityEntries.get(domain) ?? [];
          list.push({ raw: validation.value, file: p });
          rawEntityEntries.set(domain, list);
          const assets = validation.value.assets ?? {};
          for (const [assetRole, assetPath] of Object.entries(assets)) {
            entityAssetRefs.push({ entityId: validation.value.id, role: assetRole, path: normalizePath(assetPath) });
          }
        } else {
          for (const i of validation.issues) issues.push(issue('error', 'schema', `${p}${rawId ? ` (${rawId})` : ''}: ${i.path}: ${i.message}`, { modId, file: p }));
          inspectedEntities.push({
            domain,
            id: rawId ?? '(missing id)',
            kind: raw && typeof raw === 'object' && typeof (raw as { kind?: unknown }).kind === 'string' ? String((raw as { kind: string }).kind) : 'unknown',
            name: raw && typeof raw === 'object' && typeof (raw as { name?: unknown }).name === 'string' ? String((raw as { name: string }).name) : '(invalid definition)',
            file: p,
            valid: false,
            issues: entityIssues,
            references: [],
          });
        }
      }
    }
  }

  // --- Asset declarations and references -----------------------------------
  for (const ref of entityAssetRefs) {
    const asset = assetMap.get(ref.path);
    if (!asset) {
      issues.push(
        issue('error', 'missing_asset', `${ref.entityId} declares "${ref.role}" asset "${ref.path}" but no such file was supplied`, {
          modId,
          file: ref.path,
        }),
      );
      continue;
    }
    if (!asset.referencedBy.includes(`${ref.entityId}#${ref.role}`)) asset.referencedBy.push(`${ref.entityId}#${ref.role}`);
  }
  const assets = Array.from(assetMap.values());

  // --- Declared-but-missing files ------------------------------------------
  for (const ref of manifest.files) {
    const p = normalizePath(ref.path);
    if (scriptPaths.has(p)) continue;
    if (!fetchedByPath.has(p)) {
      const role: FileRole = classifyDeclaredRole(p);
      issues.push(
        issue('error', role === 'asset' ? 'missing_asset' : 'network_error', `Declared file "${p}" could not be loaded`, { modId, file: p }),
      );
    }
  }

  // --- Duplicate identifiers, collisions and references (sandbox registry) --
  const sandbox = createSandbox(deps.registry, params.excludeSources);
  const regCtx: EntityRegistrationContext = { origin: params.origin, sourceId: modId, modId };
  for (const domain of CORE_LOAD_ORDER) {
    const entries = rawEntityEntries.get(domain);
    if (!entries || entries.length === 0) continue;
    sandbox.registry.registerBatch(domain, entries, regCtx);
  }
  const sandboxErrors = sandbox.diagnostics.errors();
  for (const d of sandboxErrors) {
    issues.push(issue('error', d.code, d.message, { modId, file: d.file }));
    if (d.entityId) {
      const entity = inspectedEntities.find((e) => e.id === d.entityId && e.valid);
      if (entity) {
        entity.valid = false;
        entity.issues.push(d.message);
      }
    }
  }

  // Dependency declarations: cycles/malformed ranges are validated with the mod set during installation.
  for (const dep of [...manifest.dependencies, ...manifest.optionalDependencies]) {
    if (dep.version && !isValidRange(dep.version)) {
      issues.push(issue('error', 'schema', `Dependency "${dep.id}" has an invalid version range "${dep.version}"`, { modId }));
    }
  }

  // --- Fingerprint ----------------------------------------------------------
  const allHashes: Array<{ path: string; sha256: string }> = [
    ...inspectedFiles.map((f) => ({ path: f.path, sha256: f.sha256 })),
    ...inspectedScripts.map((s) => ({ path: s.path, sha256: s.sha256 })),
  ];
  const identity: ResolvedModIdentity = {
    id: manifest.id,
    version: manifest.version,
    manifestChecksum,
    files: allHashes,
  };
  const fingerprint = await computeContentFingerprint({ gameVersion, mods: [identity] });

  const permissions: ScriptPermission[] = collectScriptPermissions(manifest.scripts);
  const deduped = dedupeIssues(issues);

  const inspection: ModInspection = {
    kind: 'mod',
    origin: params.origin,
    sourceUrl: params.sourceUrl,
    providerId: params.providerId,
    displaySource: params.displaySource,
    manifestUrl: params.manifestUrl,
    manifest,
    manifestChecksum,
    declaredManifestChecksum,
    manifestChecksumValid,
    gameCompatible,
    gameVersion,
    files: inspectedFiles,
    entities: inspectedEntities,
    assets,
    scripts: inspectedScripts,
    dependencies: manifest.dependencies,
    optionalDependencies: manifest.optionalDependencies,
    incompatibilities: manifest.incompatibilities,
    permissions,
    totalDownloadBytes,
    totalAssetBytes,
    issues: deduped,
    fingerprint,
    canInstall: !hasErrors(deduped),
    optional: params.optional,
    pinnedChecksum: params.expectedPin?.checksum,
    pinValid,
  };
  return { ok: true, inspection };
}

function classifyDeclaredRole(path: string): FileRole {
  if (/\.(png|jpe?g|svg)$/i.test(path) || /^Assets\//i.test(path)) return 'asset';
  if (domainFromPath(path) && path.toLowerCase().endsWith('.json')) return 'entity';
  return 'other';
}

function assetIssueToInspection(ai: AssetIssue, path: string, modId: string): InspectionIssue {
  const code: InspectionIssue['code'] =
    ai.code === 'too_large'
      ? 'asset_too_large'
      : ai.code === 'unsupported_format' || ai.code === 'format_mismatch'
        ? 'unsupported_asset'
        : ai.code === 'checksum_mismatch'
          ? 'checksum_mismatch'
          : 'asset_invalid';
  return issue('error', code, `${path}: ${ai.message}`, { modId, file: path });
}

function roleForScript(manifest: ModManifest, path: string): boolean {
  return manifest.scripts.some((s) => normalizePath(s.path) === path);
}

/** Fetches a mod from a provider source and inspects it without registering anything. */
export async function inspectModSource(
  deps: InspectionDeps,
  sourceUrl: string,
  options: { optional?: boolean; expectedPin?: ExpectedPin; origin?: 'community' | 'custom'; excludeSources?: string[] } = {},
): Promise<ModInspectionOutcome> {
  const origin = options.origin ?? 'community';
  let source: ResolvedSource;
  try {
    source = await deps.providers.resolve(sourceUrl);
  } catch (err) {
    return { ok: false, sourceUrl, issues: [issueFromError(err, 'invalid_url')] };
  }
  return inspectResolvedSource(deps, source, options, origin);
}

async function inspectResolvedSource(
  deps: InspectionDeps,
  source: ResolvedSource,
  options: { optional?: boolean; expectedPin?: ExpectedPin; excludeSources?: string[] },
  origin: 'community' | 'custom',
): Promise<ModInspectionOutcome> {
  const initialIssues: InspectionIssue[] = [];
  let manifestBytes: Uint8Array;
  try {
    manifestBytes = await source.fetchManifest();
  } catch (err) {
    return { ok: false, sourceUrl: source.sourceUrl, issues: [issueFromError(err, 'network_error', { file: 'manifest.json' })] };
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(utf8Decode(manifestBytes));
  } catch (err) {
    return {
      ok: false,
      sourceUrl: source.sourceUrl,
      issues: [issue('error', 'malformed_json', `manifest.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`, { file: 'manifest.json' })],
    };
  }
  const parsed = parseModManifest(manifestRaw);
  if (!parsed.ok || !parsed.manifest) {
    return {
      ok: false,
      sourceUrl: source.sourceUrl,
      issues: dedupeIssues(parsed.issues.map((m) => issue('error', 'schema', m, { file: 'manifest.json' }))),
    };
  }
  const manifest = parsed.manifest;
  const scriptPaths = new Set(manifest.scripts.map((s) => normalizePath(s.path)));
  const scriptRefs = new Map(manifest.scripts.map((s) => [normalizePath(s.path), s]));
  const fileRefs = new Map(manifest.files.map((f) => [normalizePath(f.path), f]));
  const paths = new Set<string>([...fileRefs.keys(), ...scriptPaths]);

  const fetched: FetchedFile[] = [];
  for (const path of paths) {
    try {
      const bytes = await source.fetchFile(path);
      const scriptRef = scriptRefs.get(path);
      const fileRef = fileRefs.get(path);
      const role: FileRole = scriptRef ? 'script' : classifyDeclaredRoleForManifest(manifest, path, fileRef);
      fetched.push({ path, bytes, role, ref: scriptRef ? undefined : fileRef, scriptRef });
    } catch (err) {
      const role = scriptPaths.has(path) ? 'script' : classifyDeclaredRole(path);
      const code: InspectionIssue['code'] = role === 'asset' ? 'missing_asset' : 'network_error';
      initialIssues.push(issueFromError(err, code, { modId: manifest.id, file: path }));
    }
  }

  return buildModInspection(deps, {
    sourceUrl: source.sourceUrl,
    providerId: source.providerId,
    displaySource: source.displaySource,
    manifestUrl: source.manifestUrl,
    manifestRaw,
    manifestBytesCount: manifestBytes.length,
    fetched,
    initialIssues,
    origin,
    optional: options.optional,
    expectedPin: options.expectedPin,
    excludeSources: options.excludeSources,
  });
}

function classifyDeclaredRoleForManifest(manifest: ModManifest, path: string, ref: ModFileRef | undefined): FileRole {
  if (roleForScript(manifest, path)) return 'script';
  const mapped = domainFromPath(path);
  if (mapped && path.toLowerCase().endsWith('.json')) return 'entity';
  if (ref && (/\.(png|jpe?g|svg)$/i.test(path) || /^Assets\//i.test(path))) return 'asset';
  if (/\.(png|jpe?g|svg)$/i.test(path) || /^Assets\//i.test(path)) return 'asset';
  return mapped ? 'entity' : 'other';
}

/**
 * Inspects an in-memory package file map (used by Mod Studio imports and by
 * tests). The map must include `manifest.json`; all other files are treated as
 * package content and verified against the manifest inventory.
 */
export async function inspectFileMap(
  deps: InspectionDeps,
  files: Map<string, Uint8Array>,
  meta: { sourceUrl: string; providerId: string; displaySource: string; origin: 'community' | 'custom'; optional?: boolean; expectedPin?: ExpectedPin },
): Promise<ModInspectionOutcome> {
  const normalized = new Map<string, Uint8Array>();
  for (const [p, bytes] of files) {
    const np = normalizePath(p);
    if (normalized.has(np)) {
      return { ok: false, sourceUrl: meta.sourceUrl, issues: [issue('error', 'schema', `Duplicate file "${np}" in package`)] };
    }
    normalized.set(np, bytes);
  }
  const manifestBytes = normalized.get('manifest.json');
  if (!manifestBytes) {
    return { ok: false, sourceUrl: meta.sourceUrl, issues: [issue('error', 'invalid_package', 'Package is missing manifest.json', { file: 'manifest.json' })] };
  }
  let manifestRaw: unknown;
  try {
    manifestRaw = JSON.parse(utf8Decode(manifestBytes));
  } catch (err) {
    return { ok: false, sourceUrl: meta.sourceUrl, issues: [issue('error', 'malformed_json', `manifest.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`, { file: 'manifest.json' })] };
  }
  const parsed = parseModManifest(manifestRaw);
  if (!parsed.ok || !parsed.manifest) {
    return { ok: false, sourceUrl: meta.sourceUrl, issues: parsed.issues.map((m) => issue('error', 'schema', m, { file: 'manifest.json' })) };
  }
  const manifest = parsed.manifest;
  const scriptRefs = new Map(manifest.scripts.map((s) => [normalizePath(s.path), s]));
  const fileRefs = new Map(manifest.files.map((f) => [normalizePath(f.path), f]));
  const fetched: FetchedFile[] = [];
  const initialIssues: InspectionIssue[] = [];
  for (const [path, bytes] of normalized) {
    if (path === 'manifest.json') continue;
    const scriptRef = scriptRefs.get(path);
    const fileRef = fileRefs.get(path);
    if (!scriptRef && !fileRef) {
      initialIssues.push(issue('warning', 'schema', `File "${path}" is present in the package but not declared in the manifest`, { modId: manifest.id, file: path }));
      continue;
    }
    fetched.push({
      path,
      bytes,
      role: scriptRef ? 'script' : classifyDeclaredRoleForManifest(manifest, path, fileRef),
      ref: scriptRef ? undefined : fileRef,
      scriptRef,
    });
  }
  return buildModInspection(deps, {
    sourceUrl: meta.sourceUrl,
    providerId: meta.providerId,
    displaySource: meta.displaySource,
    manifestRaw,
    manifestBytesCount: manifestBytes.length,
    fetched,
    initialIssues,
    origin: meta.origin,
    optional: meta.optional,
    expectedPin: meta.expectedPin,
  });
}

// ---------------------------------------------------------------------------
// Modpack inspection
// ---------------------------------------------------------------------------

export async function inspectModpackSource(
  deps: InspectionDeps,
  sourceUrl: string,
  options: { includeOptional?: boolean } = {},
): Promise<ModpackInspectionOutcome> {
  const gameVersion = deps.gameVersion ?? GAME_VERSION;
  let source: ResolvedSource;
  try {
    source = await deps.providers.resolve(sourceUrl);
  } catch (err) {
    return { ok: false, sourceUrl, issues: [issueFromError(err, 'invalid_url')] };
  }
  let packBytes: Uint8Array;
  try {
    packBytes = await source.fetchManifest();
  } catch (err) {
    return { ok: false, sourceUrl, issues: [issueFromError(err, 'network_error', { file: 'modpack.json' })] };
  }
  let packRaw: unknown;
  try {
    packRaw = JSON.parse(utf8Decode(packBytes));
  } catch (err) {
    return {
      ok: false,
      sourceUrl,
      issues: [issue('error', 'malformed_json', `Modpack is not valid JSON: ${err instanceof Error ? err.message : String(err)}`, { file: 'modpack.json' })],
    };
  }
  const parsed = parseModpackManifest(packRaw);
  if (!parsed.ok || !parsed.manifest) {
    return { ok: false, sourceUrl, issues: dedupeIssues(parsed.issues.map((m) => issue('error', 'schema', m, { file: 'modpack.json' }))) };
  }
  const pack = parsed.manifest;
  const issues: InspectionIssue[] = [];
  const checksum = await verifyModpackChecksum(packRaw as Record<string, unknown>);
  if (checksum.expected === null) {
    issues.push(issue('error', 'checksum_missing', 'Modpack has no checksum field', { file: 'modpack.json' }));
  } else if (!checksum.ok) {
    issues.push(issue('error', 'checksum_mismatch', `Modpack checksum mismatch (expected ${checksum.expected}, got ${checksum.actual})`, { file: 'modpack.json' }));
  }
  const gameCompatible = isGameVersionCompatible(pack.gameVersion, gameVersion);
  if (!gameCompatible) {
    issues.push(issue('error', 'version_incompatible', `Modpack requires game version ${pack.gameVersion}; this game is ${gameVersion}`, { file: 'modpack.json' }));
  }

  // Inspect every referenced mod, pinned to the pack's version/checksum.
  const mods: ModInspection[] = [];
  const refs: Array<{ ref: ModpackModRef; optional: boolean }> = [
    ...pack.mods.map((ref) => ({ ref, optional: false })),
    ...pack.optionalMods.map((ref) => ({ ref, optional: true })),
  ];
  for (const { ref, optional } of refs) {
    const outcome = await inspectModSource(deps, ref.source, {
      optional,
      origin: 'community',
      expectedPin: { id: ref.id, version: ref.version, checksum: ref.checksum },
      excludeSources: [ref.id],
    });
    if (!outcome.ok) {
      issues.push(
        ...outcome.issues.map((i) => ({
          ...i,
          modId: i.modId ?? ref.id,
          message: `Mod "${ref.id}": ${i.message}`,
          // Errors in optional mods do not block installing the required set.
          severity: optional && i.severity === 'error' ? ('warning' as const) : i.severity,
        })),
      );
      continue;
    }
    const inspection = outcome.inspection;
    mods.push(inspection);
    for (const i of inspection.issues) {
      if (optional && i.severity === 'error') {
        issues.push({ ...i, severity: 'warning' });
      } else {
        issues.push(i);
      }
    }
  }

  // Dependency resolution among the pack's mods (required set first, then optional if requested).
  const includeOptional = options.includeOptional ?? false;
  const requiredIds = pack.mods.map((m) => m.id);
  const depIssues: DependencyIssue[] = [];
  const packModsRequired = mods.filter((m) => !m.optional);
  const depRes = resolveDependencies(packModsRequired.map((m) => m.manifest), requiredIds);
  depIssues.push(...depRes.issues);
  if (includeOptional) {
    const withOpt = [...packModsRequired, ...mods.filter((m) => m.optional)].map((m) => m.manifest);
    const optRes = resolveDependencies(withOpt, [...requiredIds, ...pack.optionalMods.map((m) => m.id)]);
    depIssues.push(...optRes.issues.filter((i) => !depRes.issues.some((d) => d.message === i.message)));
  }
  for (const di of depIssues) {
    issues.push(issue(di.severity === 'error' ? 'error' : 'warning', di.code, di.message, { modId: di.modId }));
  }
  // Pack-level incompatibilities against included mods.
  for (const inc of pack.incompatibilities) {
    const found = mods.find((m) => m.manifest.id === inc.id);
    if (found && (!inc.version || satisfiesRange(found.manifest.version, inc.version))) {
      issues.push(issue('error', 'mod_conflict', `Modpack declares "${inc.id}" incompatible: ${found.manifest.name} is included`, { modId: inc.id }));
    }
  }
  // Pack-level dependencies must be present in the pack.
  for (const dep of pack.dependencies) {
    if (!mods.some((m) => m.manifest.id === dep.id)) {
      issues.push(issue('error', 'missing_dependency', `Modpack requires "${dep.id}" but does not reference it`, { modId: dep.id }));
    }
  }

  // Deterministic resolved fingerprint: pack identity + each mod's manifest + file hashes.
  const modIdentities: ResolvedModIdentity[] = mods.map((m) => ({
    id: m.manifest.id,
    version: m.manifest.version,
    manifestChecksum: m.manifestChecksum,
    files: [
      ...m.files.map((f) => ({ path: f.path, sha256: f.sha256 })),
      ...m.scripts.map((s) => ({ path: s.path, sha256: s.sha256 })),
    ],
  }));
  const packIdentity: ResolvedModIdentity = {
    id: `modpack:${pack.id}`,
    version: pack.version,
    manifestChecksum: checksum.actual,
    files: [],
  };
  const fingerprint = await computeContentFingerprint({ gameVersion, mods: [...modIdentities, packIdentity] });
  const deduped = dedupeIssues(issues);
  const totalDownloadBytes = packBytes.length + mods.reduce((sum, m) => sum + m.totalDownloadBytes, 0);
  const totalAssetBytes = mods.reduce((sum, m) => sum + m.totalAssetBytes, 0);

  const inspection: ModpackInspection = {
    kind: 'modpack',
    sourceUrl,
    providerId: source.providerId,
    displaySource: source.displaySource,
    pack,
    packChecksum: checksum.actual,
    declaredChecksum: checksum.expected,
    checksumValid: checksum.ok,
    gameCompatible,
    gameVersion,
    mods,
    requiredModIds: requiredIds,
    optionalModIds: pack.optionalMods.map((m) => m.id),
    totalDownloadBytes,
    totalAssetBytes,
    issues: deduped,
    fingerprint,
    canInstall: !hasErrors(deduped),
  };
  return { ok: true, inspection };
}

// Re-exported for tests and UI helpers.
export { CONTENT_DOMAINS, CORE_LOAD_ORDER, loadContentFiles };
