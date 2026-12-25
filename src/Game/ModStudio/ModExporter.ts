// Standard, installable Mod Studio package format. An exported package is a
// single JSON document containing the same `manifest.json`, domain JSON files
// and asset bytes a mod repository would contain, so it installs through the
// normal ModLoader pipeline (inspectFileMap -> ContentRegistry).

import { bytesToBase64, base64ToBytes, utf8Encode, utf8Decode } from '../Security/Bytes';
import { isSafeRelativePath, MOD_MANIFEST_VERSION } from '../Mods/ModManifest';

export const MOD_PACKAGE_FORMAT = 'frontier-mod-package';
export const MOD_PACKAGE_VERSION = 1;
export const MAX_PACKAGE_FILES = 500;
export const MAX_PACKAGE_FILE_BYTES = 20 * 1024 * 1024;

export interface ExportedFileEntry {
  encoding: 'utf8' | 'base64';
  data: string;
}

export interface ExportedModPackage {
  format: typeof MOD_PACKAGE_FORMAT;
  version: typeof MOD_PACKAGE_VERSION;
  exportedAt?: number;
  files: Record<string, ExportedFileEntry>;
}

const TEXT_EXTENSIONS = ['.json', '.js', '.mjs', '.md', '.txt', '.svg'];

function isTextPath(path: string): boolean {
  const lower = path.toLowerCase();
  return TEXT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Encodes a package file map as a portable JSON document. */
export function encodeModPackage(files: Map<string, Uint8Array> | Record<string, Uint8Array>, exportedAt?: number): ExportedModPackage {
  const out: Record<string, ExportedFileEntry> = {};
  const entries = files instanceof Map ? Array.from(files.entries()) : Object.entries(files);
  for (const [path, bytes] of entries) {
    if (isTextPath(path)) {
      out[path] = { encoding: 'utf8', data: utf8Decode(bytes) };
    } else {
      out[path] = { encoding: 'base64', data: bytesToBase64(bytes) };
    }
  }
  return {
    format: MOD_PACKAGE_FORMAT,
    version: MOD_PACKAGE_VERSION,
    ...(exportedAt !== undefined ? { exportedAt } : {}),
    files: out,
  };
}

export function serializeModPackage(pkg: ExportedModPackage): string {
  return JSON.stringify(pkg, null, 2);
}

export interface DecodePackageResult {
  ok: boolean;
  files: Map<string, Uint8Array> | null;
  issues: string[];
}

/** Decodes and validates an exported Mod Studio package. Never throws on malformed input. */
export function decodeModPackage(raw: unknown): DecodePackageResult {
  const issues: string[] = [];
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (err) {
      return { ok: false, files: null, issues: [`Package is not valid JSON: ${err instanceof Error ? err.message : String(err)}`] };
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, files: null, issues: ['Package must be a JSON object'] };
  const obj = raw as Record<string, unknown>;
  if (obj.format !== MOD_PACKAGE_FORMAT) issues.push(`format: expected "${MOD_PACKAGE_FORMAT}"`);
  if (obj.version !== MOD_PACKAGE_VERSION) issues.push(`version: unsupported package version (expected ${MOD_PACKAGE_VERSION})`);
  if (!obj.files || typeof obj.files !== 'object' || Array.isArray(obj.files)) {
    issues.push('files: must be an object mapping paths to encoded file entries');
    return { ok: false, files: null, issues };
  }
  const entries = Object.entries(obj.files as Record<string, unknown>);
  if (entries.length > MAX_PACKAGE_FILES) issues.push(`files: too many files (max ${MAX_PACKAGE_FILES})`);
  const files = new Map<string, Uint8Array>();
  for (const [path, entry] of entries.slice(0, MAX_PACKAGE_FILES)) {
    if (!isSafeRelativePath(path)) {
      issues.push(`files: unsafe path "${path}"`);
      continue;
    }
    if (!entry || typeof entry !== 'object') {
      issues.push(`files["${path}"]: must be { encoding, data }`);
      continue;
    }
    const e = entry as Record<string, unknown>;
    if (e.encoding !== 'utf8' && e.encoding !== 'base64') {
      issues.push(`files["${path}"]: encoding must be "utf8" or "base64"`);
      continue;
    }
    if (typeof e.data !== 'string') {
      issues.push(`files["${path}"]: data must be a string`);
      continue;
    }
    const bytes = e.encoding === 'utf8' ? utf8Encode(e.data) : base64ToBytes(e.data);
    if (!bytes) {
      issues.push(`files["${path}"]: invalid base64 data`);
      continue;
    }
    if (bytes.byteLength > MAX_PACKAGE_FILE_BYTES) {
      issues.push(`files["${path}"]: file exceeds ${MAX_PACKAGE_FILE_BYTES} bytes`);
      continue;
    }
    files.set(path, bytes);
  }
  if (!files.has('manifest.json')) issues.push('files: package is missing manifest.json');
  if (issues.length > 0) return { ok: false, files: null, issues };
  return { ok: true, files, issues: [] };
}

export function packageFilename(modId: string, version: string): string {
  const safe = modId.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `${safe || 'frontier-mod'}-${version.replace(/[^0-9a-z.+-]/gi, '') || '1.0.0'}.frontier-mod.json`;
}

export function packageFormatSummary(): { format: string; version: number; manifestVersion: number } {
  return { format: MOD_PACKAGE_FORMAT, version: MOD_PACKAGE_VERSION, manifestVersion: MOD_MANIFEST_VERSION };
}
