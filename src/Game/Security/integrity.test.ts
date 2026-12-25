import { describe, expect, it } from 'vitest';
import { canonicalJson, withoutFields, CanonicalJsonError } from './ManifestCanonicalizer';
import { checksumsEqual, formatChecksum, normalizeHexChecksum, sha256Fallback, sha256Hex, verifySha256 } from './HashVerifier';
import { computeContentFingerprint, computeManifestChecksum, verifyFileChecksum, verifyManifestChecksum } from './IntegrityVerifier';

describe('manifest canonicalisation', () => {
  it('sorts object keys deterministically and preserves array order', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalJson({ z: [3, 1, 2], a: { y: true, x: null } })).toBe('{"a":{"x":null,"y":true},"z":[3,1,2]}');
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('normalises -0, omits undefined properties and rejects non-finite numbers', () => {
    expect(canonicalJson({ a: -0, b: undefined, c: 1.5 })).toBe('{"a":0,"c":1.5}');
    expect(canonicalJson([undefined, 1])).toBe('[null,1]');
    expect(() => canonicalJson({ a: Number.NaN })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ a: Infinity })).toThrow(CanonicalJsonError);
    expect(() => canonicalJson({ a: 1n })).toThrow(CanonicalJsonError);
  });

  it('orders keys by Unicode code point including astral characters', () => {
    const out = canonicalJson({ '\u{1F600}': 1, z: 2, 'é': 3, a: 4 });
    expect(out.indexOf('"a"')).toBeLessThan(out.indexOf('"z"'));
    expect(out.indexOf('"z"')).toBeLessThan(out.indexOf('"é"'));
    expect(out.indexOf('"é"')).toBeLessThan(out.indexOf('\u{1F600}'));
  });
});

describe('SHA-256 hashing', () => {
  it('matches known SHA-256 test vectors and the pure-JS fallback', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
    // Pure-JS fallback must produce identical digests for multi-block input.
    const fallbackHex = Array.from(sha256Fallback(new TextEncoder().encode('abc')))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    expect(fallbackHex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('normalises, formats and compares checksums safely', async () => {
    const hex = await sha256Hex('payload');
    expect(normalizeHexChecksum(hex.toUpperCase())).toBe(hex);
    expect(normalizeHexChecksum(`sha256:${hex}`)).toBe(hex);
    expect(normalizeHexChecksum('not-a-checksum')).toBeNull();
    expect(formatChecksum(hex)).toBe(`sha256:${hex}`);
    expect(checksumsEqual(`sha256:${hex}`, hex)).toBe(true);
    expect(checksumsEqual(hex, '0'.repeat(64))).toBe(false);
    const verified = await verifySha256('payload', `sha256:${hex}`);
    expect(verified.ok).toBe(true);
  });
});

describe('integrity verification', () => {
  it('computes and verifies a modpack checksum excluding the checksum field itself', async () => {
    const manifest = {
      id: 'community:frozen-kingdom',
      name: 'Frozen Kingdom',
      version: '1.0.0',
      mods: [{ id: 'community:frost-towers', source: 'https://example.com/m.json', checksum: `sha256:${'a'.repeat(64)}` }],
    };
    const checksum = await computeManifestChecksum(manifest);
    const withChecksum = { ...manifest, checksum };
    expect(await computeManifestChecksum(withChecksum)).toBe(checksum);
    expect((await verifyManifestChecksum(withChecksum)).ok).toBe(true);

    const tampered = { ...withChecksum, version: '1.0.1' };
    const check = await verifyManifestChecksum(tampered);
    expect(check.ok).toBe(false);
    expect(check.expected).toBe(checksum);
    expect(check.actual).not.toBe(checksum);

    // Field order in the source object does not change the checksum.
    const reordered = { checksum, mods: manifest.mods, version: manifest.version, name: manifest.name, id: manifest.id };
    expect(await computeManifestChecksum(reordered)).toBe(checksum);
  });

  it('verifies file checksums and detects a single flipped byte', async () => {
    const data = new TextEncoder().encode('frost tower definition');
    const sha = formatChecksum(await sha256Hex(data));
    expect((await verifyFileChecksum(data, sha)).ok).toBe(true);
    const changed = new Uint8Array(data);
    changed[0] ^= 1;
    expect((await verifyFileChecksum(changed, sha)).ok).toBe(false);
  });

  it('produces reproducible content fingerprints independent of mod/file order', async () => {
    const a = { id: 'community:a', version: '1.0.0', manifestChecksum: formatChecksum('1'.repeat(64)), files: [{ path: 'b.json', sha256: '2'.repeat(64) }, { path: 'a.png', sha256: '3'.repeat(64) }] };
    const b = { id: 'community:b', version: '2.0.0', manifestChecksum: formatChecksum('4'.repeat(64)), files: [{ path: 'c.json', sha256: '5'.repeat(64) }] };
    const fp1 = await computeContentFingerprint({ gameVersion: '1.0.0', mods: [a, b] });
    const fp2 = await computeContentFingerprint({
      gameVersion: '1.0.0',
      mods: [
        { ...b },
        { ...a, files: [...a.files].reverse() },
      ],
    });
    expect(fp1).toBe(fp2);
    expect(fp1).toMatch(/^sha256:[0-9a-f]{64}$/);

    const changedVersion = await computeContentFingerprint({ gameVersion: '1.0.0', mods: [{ ...a, version: '1.0.1' }, b] });
    const changedAsset = await computeContentFingerprint({ gameVersion: '1.0.0', mods: [{ ...a, files: [{ path: 'b.json', sha256: '2'.repeat(64) }, { path: 'a.png', sha256: '9'.repeat(64) }] }, b] });
    expect(changedVersion).not.toBe(fp1);
    expect(changedAsset).not.toBe(fp1);
    expect(withoutFields({ a: 1, checksum: 'x' }, ['checksum'])).toEqual({ a: 1 });
  });
});
