// Mod manifest schema: metadata, dependency declarations, content inventory,
// script inventory and permissions. Manifests are external input and are parsed
// defensively; an `origin` field is never honoured.

import { isValidContentId, parseContentId } from '../Content/ContentIdentifier';
import { normalizeHexChecksum } from '../Security/HashVerifier';

export const GAME_VERSION = '1.0.0';
export const MOD_MANIFEST_VERSION = 1;

export const SCRIPT_PERMISSIONS = ['events', 'state.read', 'combat', 'resources', 'research', 'spawning', 'enemy-control'] as const;
export type ScriptPermission = (typeof SCRIPT_PERMISSIONS)[number];

export const PERMISSION_DESCRIPTIONS: Record<ScriptPermission, string> = {
  events: 'Receive game lifecycle events (tower placed, wave start, enemy killed, match ended).',
  'state.read': 'Read read-only snapshots of credits, wave, enemies and towers.',
  combat: 'Apply controlled combat effects (damage enemies, slow or burn).',
  resources: 'Add or remove credits through the game economy.',
  research: 'Unlock or query research technologies.',
  spawning: 'Request enemy spawns from the registered enemy roster.',
  'enemy-control': 'Apply status effects or commands to existing enemies.',
};

export interface ModDependency {
  id: string;
  version?: string;
  optional?: boolean;
}

export interface ModFileRef {
  /** Relative path inside the package, e.g. `Towers/frost-tower.json` or `Assets/Icons/frost.png`. */
  path: string;
  sha256?: string;
  size?: number;
}

export interface ModScriptRef {
  path: string;
  sha256?: string;
  size?: number;
  name?: string;
  permissions: ScriptPermission[];
}

export interface ModManifest {
  manifestVersion: number;
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  gameVersion: string;
  license?: string;
  source?: string;
  homepage?: string;
  repository?: string;
  release?: string;
  dependencies: ModDependency[];
  optionalDependencies: ModDependency[];
  incompatibilities: ModDependency[];
  content: string[];
  files: ModFileRef[];
  scripts: ModScriptRef[];
  /** SHA-256 over the canonical manifest with this field excluded. */
  checksum?: string;
  [key: string]: unknown;
}

export interface ManifestParseResult {
  ok: boolean;
  manifest: ModManifest | null;
  issues: string[];
}

const MAX_MANIFEST_BYTES = 512 * 1024;
const MAX_FILES = 1000;
const MAX_SCRIPTS = 64;
const SAFE_PATH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;

export const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function isValidSemver(value: unknown): value is string {
  return typeof value === 'string' && SEMVER_PATTERN.test(value) && value.length <= 64;
}

export function isSafeRelativePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > 200) return false;
  if (path.includes('\\') || path.startsWith('/') || path.includes('//')) return false;
  if (!SAFE_PATH.test(path)) return false;
  const parts = path.split('/');
  return parts.every((p) => p !== '.' && p !== '..' && p.length > 0);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDependencies(raw: unknown, field: string, issues: string[]): ModDependency[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${field}: must be an array`);
    return [];
  }
  if (raw.length > 50) issues.push(`${field}: too many entries (max 50)`);
  const out: ModDependency[] = [];
  raw.slice(0, 50).forEach((entry, i) => {
    if (typeof entry === 'string') {
      if (!isValidContentId(entry)) issues.push(`${field}[${i}]: invalid mod id`);
      else out.push({ id: entry });
      return;
    }
    if (!isRecord(entry)) {
      issues.push(`${field}[${i}]: must be a mod id string or object`);
      return;
    }
    const id = entry.id;
    if (typeof id !== 'string' || !isValidContentId(id)) {
      issues.push(`${field}[${i}].id: must be a namespaced mod id`);
      return;
    }
    const dep: ModDependency = { id };
    if (entry.version !== undefined) {
      if (typeof entry.version !== 'string' || entry.version.length > 64) issues.push(`${field}[${i}].version: must be a version range string`);
      else dep.version = entry.version;
    }
    if (entry.optional !== undefined) {
      if (typeof entry.optional !== 'boolean') issues.push(`${field}[${i}].optional: must be a boolean`);
      else dep.optional = entry.optional;
    }
    out.push(dep);
  });
  return out;
}

function parseFileRefs(raw: unknown, field: string, issues: string[]): ModFileRef[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${field}: must be an array of { path, sha256 }`);
    return [];
  }
  if (raw.length > MAX_FILES) issues.push(`${field}: too many files (max ${MAX_FILES})`);
  const seen = new Set<string>();
  const out: ModFileRef[] = [];
  raw.slice(0, MAX_FILES).forEach((entry, i) => {
    if (!isRecord(entry)) {
      issues.push(`${field}[${i}]: must be an object`);
      return;
    }
    if (!isSafeRelativePath(entry.path)) {
      issues.push(`${field}[${i}].path: must be a safe relative path inside the package`);
      return;
    }
    const path = entry.path.toLowerCase();
    if (seen.has(path)) {
      issues.push(`${field}[${i}].path: duplicate path "${entry.path}"`);
      return;
    }
    seen.add(path);
    const ref: ModFileRef = { path: entry.path };
    if (entry.sha256 !== undefined) {
      const hex = normalizeHexChecksum(entry.sha256);
      if (!hex) issues.push(`${field}[${i}].sha256: must be a sha256 checksum`);
      else ref.sha256 = `sha256:${hex}`;
    }
    if (entry.size !== undefined) {
      if (typeof entry.size !== 'number' || !Number.isInteger(entry.size) || entry.size < 0 || entry.size > 64 * 1024 * 1024) {
        issues.push(`${field}[${i}].size: must be a non-negative integer up to 64 MiB`);
      } else ref.size = entry.size;
    }
    out.push(ref);
  });
  return out;
}

function parseScripts(raw: unknown, rawPermissions: unknown, issues: string[]): ModScriptRef[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push('scripts: must be an array of script references');
    return [];
  }
  if (raw.length > MAX_SCRIPTS) issues.push(`scripts: too many scripts (max ${MAX_SCRIPTS})`);
  const globalPermissions = parsePermissions(rawPermissions, 'permissions', issues);
  const seen = new Set<string>();
  const out: ModScriptRef[] = [];
  raw.slice(0, MAX_SCRIPTS).forEach((entry, i) => {
    if (typeof entry === 'string') {
      if (!isSafeRelativePath(entry)) {
        issues.push(`scripts[${i}]: must be a safe relative path`);
        return;
      }
      if (seen.has(entry)) {
        issues.push(`scripts[${i}]: duplicate script path`);
        return;
      }
      seen.add(entry);
      out.push({ path: entry, permissions: globalPermissions });
      return;
    }
    if (!isRecord(entry)) {
      issues.push(`scripts[${i}]: must be a path string or object`);
      return;
    }
    if (!isSafeRelativePath(entry.path)) {
      issues.push(`scripts[${i}].path: must be a safe relative path`);
      return;
    }
    if (seen.has(entry.path)) {
      issues.push(`scripts[${i}].path: duplicate script path`);
      return;
    }
    seen.add(entry.path);
    const ref: ModScriptRef = { path: entry.path, permissions: entry.permissions !== undefined ? parsePermissions(entry.permissions, `scripts[${i}].permissions`, issues) : globalPermissions };
    if (entry.sha256 !== undefined) {
      const hex = normalizeHexChecksum(entry.sha256);
      if (!hex) issues.push(`scripts[${i}].sha256: must be a sha256 checksum`);
      else ref.sha256 = `sha256:${hex}`;
    }
    if (typeof entry.name === 'string' && entry.name.length <= 80) ref.name = entry.name;
    if (entry.size !== undefined) {
      if (typeof entry.size !== 'number' || !Number.isInteger(entry.size) || entry.size < 0 || entry.size > 2 * 1024 * 1024) {
        issues.push(`scripts[${i}].size: must be 0-2 MiB`);
      } else ref.size = entry.size;
    }
    out.push(ref);
  });
  return out;
}

function parsePermissions(raw: unknown, field: string, issues: string[]): ScriptPermission[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push(`${field}: must be an array of permission names`);
    return [];
  }
  const out: ScriptPermission[] = [];
  raw.forEach((p, i) => {
    if (typeof p !== 'string' || !(SCRIPT_PERMISSIONS as readonly string[]).includes(p)) {
      issues.push(`${field}[${i}]: unknown permission ${JSON.stringify(p)}`);
      return;
    }
    if (!out.includes(p as ScriptPermission)) out.push(p as ScriptPermission);
  });
  return out;
}

function optionalString(raw: Record<string, unknown>, key: string, max: number, issues: string[]): string | undefined {
  const v = raw[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > max) {
    issues.push(`${key}: must be a string up to ${max} characters`);
    return undefined;
  }
  return v;
}

/** Parses and validates a mod manifest JSON object. */
export function parseModManifest(raw: unknown): ManifestParseResult {
  const issues: string[] = [];
  if (!isRecord(raw)) return { ok: false, manifest: null, issues: ['manifest: must be a JSON object'] };

  const id = raw.id;
  if (typeof id !== 'string' || !isValidContentId(id)) {
    issues.push('id: must be a namespaced mod id such as community:frost-expansion');
  } else if (id.startsWith('core:')) {
    issues.push('id: community/custom mods cannot use the "core:" namespace');
  }
  if (typeof raw.name !== 'string' || raw.name.trim().length === 0 || raw.name.length > 120) issues.push('name: must be a non-empty string up to 120 characters');
  if (!isValidSemver(raw.version)) issues.push('version: must be a semantic version such as 1.0.0');
  if (typeof raw.author !== 'string' || raw.author.trim().length === 0 || raw.author.length > 120) issues.push('author: must be a non-empty string up to 120 characters');
  if (typeof raw.description !== 'string' || raw.description.length > 2000) issues.push('description: must be a string up to 2000 characters');
  if (!isValidSemver(raw.gameVersion)) issues.push('gameVersion: must be a semantic version such as 1.0.0');

  if (raw.manifestVersion !== undefined && raw.manifestVersion !== MOD_MANIFEST_VERSION) {
    issues.push(`manifestVersion: unsupported version ${JSON.stringify(raw.manifestVersion)} (expected ${MOD_MANIFEST_VERSION})`);
  }

  const contentRaw = raw.content;
  let content: string[] = [];
  if (contentRaw !== undefined) {
    if (!Array.isArray(contentRaw) || contentRaw.some((c) => typeof c !== 'string' || c.length > 40)) issues.push('content: must be an array of domain names');
    else content = contentRaw.slice(0, 32) as string[];
  }

  const dependencies = parseDependencies(raw.dependencies, 'dependencies', issues);
  const optionalDependencies = parseDependencies(raw.optionalDependencies, 'optionalDependencies', issues);
  const incompatibilities = parseDependencies(raw.incompatibilities, 'incompatibilities', issues);
  const files = parseFileRefs(raw.files, 'files', issues);
  const scripts = parseScripts(raw.scripts, raw.permissions, issues);

  let checksum: string | undefined;
  if (raw.checksum !== undefined) {
    const hex = normalizeHexChecksum(raw.checksum);
    if (!hex) issues.push('checksum: must be a sha256 checksum');
    else checksum = `sha256:${hex}`;
  }

  const manifestFields: Record<string, unknown> = {};
  for (const key of ['manifestVersion', 'id', 'name', 'version', 'author', 'description', 'gameVersion', 'license', 'source', 'homepage', 'repository', 'release', 'content', 'dependencies', 'optionalDependencies', 'incompatibilities', 'files', 'scripts', 'checksum']) {
    if (key === 'license' || key === 'source' || key === 'homepage' || key === 'repository' || key === 'release') {
      const value = optionalString(raw, key, key === 'license' ? 120 : 500, issues);
      if (value !== undefined) manifestFields[key] = value;
    } else if (raw[key] !== undefined) {
      manifestFields[key] = raw[key];
    }
  }
  // Unknown properties are ignored rather than trusted; declared origin is explicitly discarded.

  if (issues.length > 0) return { ok: false, manifest: null, issues };
  const manifest: ModManifest = {
    manifestVersion: MOD_MANIFEST_VERSION,
    id: id as string,
    name: raw.name as string,
    version: raw.version as string,
    author: raw.author as string,
    description: raw.description as string,
    gameVersion: raw.gameVersion as string,
    dependencies,
    optionalDependencies,
    incompatibilities,
    content,
    files,
    scripts,
    ...(checksum ? { checksum } : {}),
    ...(typeof manifestFields.license === 'string' ? { license: manifestFields.license } : {}),
    ...(typeof manifestFields.source === 'string' ? { source: manifestFields.source } : {}),
    ...(typeof manifestFields.homepage === 'string' ? { homepage: manifestFields.homepage } : {}),
    ...(typeof manifestFields.repository === 'string' ? { repository: manifestFields.repository } : {}),
    ...(typeof manifestFields.release === 'string' ? { release: manifestFields.release } : {}),
  };
  return { ok: true, manifest, issues: [] };
}

/** Manifest origin namespace helpers. */
export function modNamespace(modId: string): 'community' | 'custom' | null {
  const parsed = parseContentId(modId);
  if (!parsed || parsed.namespace === 'core') return null;
  return parsed.namespace;
}

/** Total declared download bytes for a manifest's file + script inventory. */
export function manifestDeclaredBytes(manifest: ModManifest): number {
  let total = 0;
  for (const f of manifest.files) total += f.size ?? 0;
  for (const s of manifest.scripts) total += s.size ?? 0;
  return total;
}

export function manifestChecksumHeader(): string {
  return 'sha256';
}

export { MAX_MANIFEST_BYTES };
