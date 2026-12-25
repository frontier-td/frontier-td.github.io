// JSON modpack manifest: a complete, reproducible collection of community mods
// referenced by external resource URL and pinned by version + checksum. The
// modpack's own checksum is SHA-256 over the canonical JSON with `checksum`
// excluded.

import { isValidContentId } from '../Content/ContentIdentifier';
import { computeManifestChecksum, verifyManifestChecksum, type IntegrityResult } from '../Security/IntegrityVerifier';
import { normalizeHexChecksum } from '../Security/HashVerifier';
import type { ModDependency, ModManifest } from './ModManifest';
import { isValidRange } from './ModDependencyResolver';
import { isValidSemver as isSemver } from './ModManifest';

export interface ModpackModRef {
  id: string;
  version?: string;
  source: string;
  /** Required SHA-256 of the referenced mod's canonical manifest. */
  checksum: string;
  optional?: boolean;
}

export interface ModpackManifest {
  format: 'frontier-modpack';
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  gameVersion: string;
  description?: string;
  author?: string;
  mods: ModpackModRef[];
  optionalMods: ModpackModRef[];
  dependencies: ModDependency[];
  incompatibilities: ModDependency[];
  checksum?: string;
}

export interface ModpackParseResult {
  ok: boolean;
  manifest: ModpackManifest | null;
  issues: string[];
}

const MAX_MODS = 100;
const MAX_PACK_BYTES = 512 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseModRefList(raw: unknown, field: string, issues: string[], optionalDefault: boolean): ModpackModRef[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${field}: must be an array`);
    return [];
  }
  if (raw.length > MAX_MODS) issues.push(`${field}: too many mods (max ${MAX_MODS})`);
  const out: ModpackModRef[] = [];
  const seenIds = new Set<string>();
  raw.slice(0, MAX_MODS).forEach((entry, i) => {
    if (!isRecord(entry)) {
      issues.push(`${field}[${i}]: must be an object`);
      return;
    }
    const id = entry.id;
    if (typeof id !== 'string' || !isValidContentId(id) || id.startsWith('core:')) {
      issues.push(`${field}[${i}].id: must be a namespaced community/custom mod id`);
    } else if (seenIds.has(id)) {
      issues.push(`${field}[${i}].id: duplicate mod reference "${id}"`);
    } else {
      seenIds.add(id);
    }
    let source = '';
    if (typeof entry.source !== 'string') {
      issues.push(`${field}[${i}].source: must be an HTTP(S) URL`);
    } else {
      try {
        const u = new URL(entry.source);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') issues.push(`${field}[${i}].source: must use http(s)`);
        else source = entry.source;
      } catch {
        issues.push(`${field}[${i}].source: invalid URL`);
      }
    }
    let checksum = '';
    const hex = normalizeHexChecksum(entry.checksum);
    if (!hex) issues.push(`${field}[${i}].checksum: a sha256 checksum is required to pin the mod version`);
    else checksum = `sha256:${hex}`;
    let version: string | undefined;
    if (entry.version !== undefined) {
      if (typeof entry.version !== 'string' || (!isSemver(entry.version) && !isValidRange(entry.version))) {
        issues.push(`${field}[${i}].version: must be a semantic version or range`);
      } else version = entry.version;
    }
    let optional = optionalDefault;
    if (entry.optional !== undefined) {
      if (typeof entry.optional !== 'boolean') issues.push(`${field}[${i}].optional: must be a boolean`);
      else optional = entry.optional;
    }
    if (typeof id === 'string' && isSafeSourceLike(source)) {
      out.push({ id, source, checksum, ...(version ? { version } : {}), ...(optional ? { optional: true } : {}) });
    }
  });
  return out;
}

function isSafeSourceLike(source: string): boolean {
  return /^https?:\/\//i.test(source);
}

function parsePackDeps(raw: unknown, field: string, issues: string[]): ModDependency[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${field}: must be an array`);
    return [];
  }
  const out: ModDependency[] = [];
  raw.slice(0, MAX_MODS).forEach((entry, i) => {
    if (typeof entry === 'string' && isValidContentId(entry)) out.push({ id: entry });
    else if (isRecord(entry) && typeof entry.id === 'string' && isValidContentId(entry.id)) {
      const dep: ModDependency = { id: entry.id };
      if (typeof entry.version === 'string') dep.version = entry.version;
      out.push(dep);
    } else issues.push(`${field}[${i}]: must be a mod id or { id, version }`);
  });
  return out;
}

export function parseModpackManifest(raw: unknown): ModpackParseResult {
  const issues: string[] = [];
  if (!isRecord(raw)) return { ok: false, manifest: null, issues: ['modpack: must be a JSON object'] };
  if (raw.format !== undefined && raw.format !== 'frontier-modpack') issues.push('format: expected "frontier-modpack"');
  if (raw.schemaVersion !== undefined && raw.schemaVersion !== 1) issues.push('schemaVersion: unsupported version (expected 1)');
  if (typeof raw.id !== 'string' || !isValidContentId(raw.id) || raw.id.startsWith('core:')) issues.push('id: must be a namespaced community/custom modpack id');
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0 || raw.name.length > 120) issues.push('name: must be a non-empty string up to 120 characters');
  if (!isSemver(raw.version)) issues.push('version: must be a semantic version');
  if (!isSemver(raw.gameVersion)) issues.push('gameVersion: must be a semantic version');
  if (raw.description !== undefined && (typeof raw.description !== 'string' || raw.description.length > 2000)) issues.push('description: must be a string up to 2000 characters');
  if (raw.author !== undefined && (typeof raw.author !== 'string' || raw.author.length > 120)) issues.push('author: must be a string up to 120 characters');
  const mods = parseModRefList(raw.mods, 'mods', issues, false);
  if (mods.length === 0 && issues.every((i) => !i.startsWith('mods'))) issues.push('mods: a modpack must reference at least one mod');
  const optionalMods = parseModRefList(raw.optionalMods, 'optionalMods', issues, true);
  const dependencies = parsePackDeps(raw.dependencies, 'dependencies', issues);
  const incompatibilities = parsePackDeps(raw.incompatibilities, 'incompatibilities', issues);
  let checksum: string | undefined;
  if (raw.checksum !== undefined) {
    const hex = normalizeHexChecksum(raw.checksum);
    if (!hex) issues.push('checksum: must be a sha256 checksum');
    else checksum = `sha256:${hex}`;
  }
  if (issues.length > 0) return { ok: false, manifest: null, issues };
  const manifest: ModpackManifest = {
    format: 'frontier-modpack',
    schemaVersion: 1,
    id: raw.id as string,
    name: raw.name as string,
    version: raw.version as string,
    gameVersion: raw.gameVersion as string,
    mods,
    optionalMods,
    dependencies,
    incompatibilities,
    ...(typeof raw.description === 'string' ? { description: raw.description } : {}),
    ...(typeof raw.author === 'string' ? { author: raw.author } : {}),
    ...(checksum ? { checksum } : {}),
  };
  return { ok: true, manifest, issues: [] };
}

/** Canonical checksum of a modpack manifest (excluding its own `checksum` field). */
export async function computeModpackChecksum(manifest: ModpackManifest | Record<string, unknown>): Promise<string> {
  return computeManifestChecksum(manifest as unknown as Record<string, unknown>, 'checksum');
}

export async function verifyModpackChecksum(manifest: ModpackManifest | Record<string, unknown>): Promise<IntegrityResult> {
  return verifyManifestChecksum(manifest as unknown as Record<string, unknown>, 'checksum');
}

export interface ResolvedModpackIdentity {
  packChecksum: string;
  mods: ModManifest[];
}

export { MAX_PACK_BYTES };
