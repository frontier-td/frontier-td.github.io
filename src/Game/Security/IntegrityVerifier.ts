// Integrity verification for manifests, modpacks, assets and resolved content.
// All hashes are SHA-256 over deterministic canonical JSON or exact file bytes.

import { canonicalJson, withoutFields } from './ManifestCanonicalizer';
import { checksumsEqual, formatChecksum, normalizeHexChecksum, sha256Hex } from './HashVerifier';

export interface IntegrityResult {
  ok: boolean;
  expected: string | null;
  actual: string;
}

export interface FileHash {
  path: string;
  sha256: string;
}

export interface ResolvedModIdentity {
  id: string;
  version: string;
  manifestChecksum: string;
  files: FileHash[];
}

export interface ResolvedContentIdentity {
  gameVersion: string;
  mods: ResolvedModIdentity[];
}

/**
 * Checksum of a JSON manifest: SHA-256 over the canonical representation of the
 * document with the checksum field itself excluded.
 */
export async function computeManifestChecksum(manifest: Record<string, unknown>, field = 'checksum'): Promise<string> {
  const payload = withoutFields(manifest, [field]);
  return formatChecksum(await sha256Hex(canonicalJson(payload)));
}

export async function verifyManifestChecksum(manifest: Record<string, unknown>, field = 'checksum'): Promise<IntegrityResult> {
  const expectedRaw = manifest[field];
  const expected = normalizeHexChecksum(expectedRaw);
  const actual = await computeManifestChecksum(manifest, field);
  return {
    ok: expected !== null && checksumsEqual(actual, formatChecksum(expected)),
    expected: expected ? formatChecksum(expected) : null,
    actual,
  };
}

/** Verifies a file payload against an expected hash (hex or `sha256:<hex>`). */
export async function verifyFileChecksum(data: Uint8Array | string, expected: string): Promise<IntegrityResult> {
  const expectedHex = normalizeHexChecksum(expected);
  const actual = formatChecksum(await sha256Hex(data));
  return {
    ok: expectedHex !== null && checksumsEqual(actual, formatChecksum(expectedHex)),
    expected: expectedHex ? formatChecksum(expectedHex) : null,
    actual,
  };
}

export async function fileChecksum(data: Uint8Array | string): Promise<string> {
  return formatChecksum(await sha256Hex(data));
}

/**
 * Deterministic fingerprint of a resolved content collection: sorted mods,
 * each pinned by version, manifest checksum and sorted file hashes.
 */
export async function computeContentFingerprint(identity: ResolvedContentIdentity): Promise<string> {
  const normalized: ResolvedContentIdentity = {
    gameVersion: identity.gameVersion,
    mods: [...identity.mods]
      .map((mod) => ({
        id: mod.id,
        version: mod.version,
        manifestChecksum: formatChecksum(normalizeHexChecksum(mod.manifestChecksum) ?? mod.manifestChecksum.replace(/^sha256:/, '')),
        files: [...mod.files]
          .map((f) => ({ path: f.path, sha256: formatChecksum(normalizeHexChecksum(f.sha256) ?? f.sha256.replace(/^sha256:/, '')) }))
          .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
  return formatChecksum(await sha256Hex(canonicalJson(normalized)));
}

/** Fingerprint of local installed content (installed mods only), independent of order. */
export async function computeInstalledFingerprint(mods: ResolvedModIdentity[], gameVersion = 'unversioned'): Promise<string> {
  return computeContentFingerprint({ gameVersion, mods });
}
