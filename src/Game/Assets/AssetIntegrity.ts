// Asset integrity helpers: content-addressed checksums and integrity checks.
// A matching checksum proves the bytes match an expected hash; it does not
// establish who produced them.

import { checksumsEqual, formatChecksum, normalizeHexChecksum, sha256Hex } from '../Security/HashVerifier';

export { checksumsEqual, formatChecksum, normalizeHexChecksum };

/** SHA-256 of asset bytes as `sha256:<hex>`. */
export async function assetChecksum(data: Uint8Array): Promise<string> {
  return formatChecksum(await sha256Hex(data));
}

export interface AssetIntegrityResult {
  ok: boolean;
  actual: string;
  expected: string | null;
}

/** Verifies asset bytes against an expected checksum (integrity only, not trust). */
export async function verifyAssetIntegrity(data: Uint8Array, expected: string): Promise<AssetIntegrityResult> {
  const actual = await assetChecksum(data);
  const expectedHex = normalizeHexChecksum(expected);
  return {
    ok: expectedHex !== null && checksumsEqual(actual, expectedHex),
    actual,
    expected: expectedHex ? formatChecksum(expectedHex) : null,
  };
}

/** Content-addressed dedupe key for an asset. */
export function assetDedupeKey(sha256: string): string {
  return normalizeHexChecksum(sha256) ?? sha256;
}
