// Shapes returned by pre-install inspection. The Mod Manager renders these
// before anything is registered, so users can see exactly what a mod or
// modpack would introduce.

import type { ContentDomain } from '../Content/domainTypes';
import type { AssetFormat } from '../Assets/AssetValidator';
import type { DiagnosticCode } from '../Content/ContentDiagnostics';
import type { ModDependency, ModFileRef, ModManifest, ModScriptRef, ScriptPermission } from './ModManifest';
import type { ModpackManifest } from './Modpack';

export interface InspectionIssue {
  severity: 'error' | 'warning' | 'info';
  code: DiagnosticCode | 'malformed_json' | 'size_mismatch';
  message: string;
  modId?: string;
  file?: string;
}

export type FileRole = 'entity' | 'asset' | 'script' | 'other';
export type ChecksumStatus = 'verified' | 'mismatch' | 'unverified' | 'missing';

export interface InspectedFile {
  path: string;
  role: FileRole;
  size: number;
  /** SHA-256 of the bytes actually received (or sanitised asset bytes). */
  sha256: string;
  /** SHA-256 declared by the manifest/package pin, when provided. */
  expectedSha256?: string;
  checksumStatus: ChecksumStatus;
  bytes?: Uint8Array;
}

export interface InspectedAsset {
  path: string;
  size: number;
  sha256: string;
  format: AssetFormat | null;
  width?: number;
  height?: number;
  valid: boolean;
  sanitized: boolean;
  /** Entity ids (or `<entityId>#<role>`) that reference this asset. */
  referencedBy: string[];
  issues: string[];
}

export interface InspectedScript {
  path: string;
  name?: string;
  size: number;
  sha256: string;
  expectedSha256?: string;
  checksumStatus: ChecksumStatus;
  permissions: ScriptPermission[];
  bytes?: Uint8Array;
  text?: string;
}

export interface InspectedEntity {
  domain: ContentDomain;
  id: string;
  kind: string;
  name: string;
  description?: string;
  file: string;
  valid: boolean;
  issues: string[];
  /** Namespaced references to other content domains. */
  references: Array<{ field: string; targetDomain: ContentDomain; id: string }>;
}

export interface ModInspection {
  kind: 'mod';
  /** Trusted origin that would be stamped on install. */
  origin: 'community' | 'custom';
  sourceUrl: string;
  providerId: string;
  displaySource: string;
  manifestUrl?: string;
  manifest: ModManifest;
  manifestChecksum: string;
  declaredManifestChecksum: string | null;
  manifestChecksumValid: boolean;
  gameCompatible: boolean;
  gameVersion: string;
  files: InspectedFile[];
  entities: InspectedEntity[];
  assets: InspectedAsset[];
  scripts: InspectedScript[];
  dependencies: ModDependency[];
  optionalDependencies: ModDependency[];
  incompatibilities: ModDependency[];
  permissions: ScriptPermission[];
  totalDownloadBytes: number;
  totalAssetBytes: number;
  issues: InspectionIssue[];
  fingerprint: string;
  canInstall: boolean;
  /** Set for mods referenced by a modpack. */
  optional?: boolean;
  pinnedChecksum?: string;
  pinValid?: boolean;
}

export interface ModpackInspection {
  kind: 'modpack';
  sourceUrl: string;
  providerId: string;
  displaySource: string;
  pack: ModpackManifest;
  packChecksum: string;
  declaredChecksum: string | null;
  checksumValid: boolean;
  gameCompatible: boolean;
  gameVersion: string;
  /** Inspected mods referenced by the pack (required and optional). */
  mods: ModInspection[];
  requiredModIds: string[];
  optionalModIds: string[];
  totalDownloadBytes: number;
  totalAssetBytes: number;
  issues: InspectionIssue[];
  fingerprint: string;
  canInstall: boolean;
}

export type AnyInspection = ModInspection | ModpackInspection;

export const SECURITY_NOTICE = {
  version: 1,
  title: 'Community content security notice',
  paragraphs: [
    'Community mods are created by third parties, not by the FRONTIER developers.',
    'Not all mods are trustworthy. Community content can contain scripts with malicious or undesirable behaviour, misleading text or content you did not expect.',
    'Asset and manifest checksums verify that downloaded files match the expected hashes. They do not prove that the content is safe, and they do not identify or vouch for the publisher.',
    'You are responsible for choosing which community content to install. Only install mods from sources you trust.',
  ],
  acknowledgement:
    'I understand that community mods are third-party content, that checksums do not guarantee safety, and that I install them at my own risk.',
} as const;

export function hasErrors(issues: InspectionIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}

export function collectInspectionAssets(files: ModFileRef[]): ModFileRef[] {
  return files.filter((f) => /\.(png|jpe?g|svg)$/i.test(f.path));
}

export function collectScriptPermissions(scripts: ModScriptRef[]): ScriptPermission[] {
  const set = new Set<ScriptPermission>();
  for (const s of scripts) for (const p of s.permissions) set.add(p);
  return Array.from(set);
}

export interface InstalledHistoryEntry {
  id: string;
  version: string;
  action: 'install' | 'update' | 'remove';
  at: number;
  source: string;
  providerId: string;
  fingerprint: string;
  manifestChecksum: string | null;
  integrity: 'verified' | 'unverified' | 'failed';
  files: Array<{ path: string; sha256: string; size: number; role: FileRole }>;
  scripts: Array<{ path: string; sha256: string; permissions: ScriptPermission[] }>;
  assets: Array<{ path: string; sha256: string; format: AssetFormat; size: number }>;
}
