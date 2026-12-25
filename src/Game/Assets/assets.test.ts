import { describe, expect, it } from 'vitest';
import { validateAsset, sanitizeSvg, detectAssetFormat, mimeForFormat } from './AssetValidator';
import { AssetCache } from './AssetCache';
import { AssetResolver } from './AssetResolver';
import { assetChecksum, verifyAssetIntegrity } from './AssetIntegrity';
import { MemoryStore } from '../Storage/PersistentStore';
import { ContentDiagnostics } from '../Content/ContentDiagnostics';
import { utf8Encode } from '../Security/Bytes';

/** Minimal structurally valid PNG (signature + IHDR + IEND) for validation tests. */
export function makePng(width = 64, height = 64): Uint8Array {
  const ihdr = new Uint8Array(25);
  const view = new DataView(ihdr.buffer);
  ihdr.set([0x49, 0x48, 0x44, 0x52], 4); // IHDR
  view.setUint32(8, width, false);
  view.setUint32(12, height, false);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 6; // colour type RGBA
  const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, iend]);
}

/** Minimal JPEG with SOI, SOF0 (dimensions) and EOI markers. */
export function makeJpeg(width = 32, height = 24): Uint8Array {
  const sof = new Uint8Array(19);
  sof.set([0xff, 0xc0, 0x00, 0x11, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 0x03, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return concat([new Uint8Array([0xff, 0xd8]), sof, new Uint8Array([0xff, 0xd9])]);
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

const svg = (inner: string): Uint8Array =>
  utf8Encode(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">${inner}</svg>`);

describe('asset validation', () => {
  it('accepts valid PNG and JPEG images and reads their dimensions', async () => {
    const png = await validateAsset(makePng(64, 48), { pathHint: 'icon.png' });
    expect(png.ok).toBe(true);
    expect(png.format).toBe('png');
    expect(png.width).toBe(64);
    expect(png.height).toBe(48);
    const jpeg = await validateAsset(makeJpeg(320, 200), { pathHint: 'preview.jpg' });
    expect(jpeg.ok).toBe(true);
    expect(jpeg.format).toBe('jpeg');
    expect(jpeg.width).toBe(320);
    expect(jpeg.height).toBe(200);
    expect(mimeForFormat('jpeg')).toBe('image/jpeg');
  });

  it('rejects truncated, oversized and wrong-dimension images with diagnostics', async () => {
    const truncated = await validateAsset(makePng().slice(0, 20));
    expect(truncated.ok).toBe(false);
    expect(truncated.issues[0].code).toBe('invalid_image');

    const huge = await validateAsset(makePng(8192, 8192));
    expect(huge.ok).toBe(false);
    expect(huge.issues.some((i) => i.code === 'dimension_out_of_range')).toBe(true);

    const tooBig = await validateAsset(makePng(), { maxBytes: 10 });
    expect(tooBig.ok).toBe(false);
    expect(tooBig.issues[0].code).toBe('too_large');

    const junk = await validateAsset(utf8Encode('not an image'), { pathHint: 'bad.png' });
    expect(junk.ok).toBe(false);
    expect(junk.issues[0].code).toBe('unsupported_format');

    const mismatch = await validateAsset(makePng(), { pathHint: 'icon.svg' });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.issues.some((i) => i.code === 'format_mismatch')).toBe(true);
  });

  it('validates SVG and rejects executable markup', async () => {
    const good = await validateAsset(svg('<circle cx="64" cy="64" r="40" fill="#9ff"/>'), { pathHint: 'icon.svg' });
    expect(good.ok).toBe(true);
    expect(good.format).toBe('svg');
    expect(good.width).toBe(128);

    for (const bad of [
      '<script>alert(1)</script>',
      '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>',
      '<a href="javascript:alert(1)">x</a>',
      '<animate attributeName="href" to="javascript:alert(1)"/>',
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>',
    ]) {
      const result = await validateAsset(svg(bad), { pathHint: 'bad.svg' });
      expect(result.ok, bad).toBe(false);
      expect(result.issues.some((i) => i.code === 'svg_forbidden' || i.code === 'invalid_image')).toBe(true);
    }
  });

  it('sanitises SVG event handlers, style blocks and external references', async () => {
    const dirty = svg('<style>@import url(https://evil.example/a.css)</style><rect width="10" height="10" onload="alert(1)" style="fill:url(https://evil.example/x)" fill="url(#g)"/><image href="https://evil.example/x.png"/>');
    const result = await validateAsset(dirty, { pathHint: 'dirty.svg' });
    expect(result.ok).toBe(true);
    expect(result.sanitized).toBe(true);
    const cleaned = new TextDecoder().decode(result.bytes!);
    expect(cleaned).not.toMatch(/onload|style>|@import|evil\.example/i);
    expect(cleaned).toContain('<rect');
    expect(cleaned).toContain('url(#g)');
  });

  it('checks SVG size limits', async () => {
    const big = svg(`<desc>${'a'.repeat(500)}</desc>`);
    const result = await validateAsset(big, { maxSvgBytes: 256 });
    expect(result.ok).toBe(false);
    expect(result.issues[0].code).toBe('too_large');
  });

  it('detects format from magic bytes', () => {
    expect(detectAssetFormat(makePng())).toBe('png');
    expect(detectAssetFormat(makeJpeg())).toBe('jpeg');
    expect(detectAssetFormat(svg(''))).toBe('svg');
    expect(detectAssetFormat(utf8Encode('hello'))).toBeNull();
    const sanitized = sanitizeSvg('<svg width="10" height="10"><rect/></svg>');
    expect(sanitized.ok).toBe(true);
  });

  it('verifies expected checksums during validation', async () => {
    const png = makePng();
    const sha = await assetChecksum(png);
    expect((await validateAsset(png, { expectedSha256: sha })).ok).toBe(true);
    expect((await verifyAssetIntegrity(png, sha)).ok).toBe(true);
    const tampered = await validateAsset(makePng(65, 64), { expectedSha256: sha });
    expect(tampered.ok).toBe(false);
    expect(tampered.issues.some((i) => i.code === 'checksum_mismatch')).toBe(true);
  });
});

describe('browser-native asset cache and resolver', () => {
  it('deduplicates identical content and evicts oldest entries under a byte cap', async () => {
    const cache = new AssetCache(new MemoryStore(), { maxBytes: 300 });
    const bytes = makePng(32, 32);
    const sha = await assetChecksum(bytes);
    const record = { sha256: sha, format: 'png' as const, mime: 'image/png', size: bytes.length, bytes, cachedAt: 1 };
    const first = await cache.put(record);
    expect(first.ok).toBe(true);
    expect(first.duplicate).toBe(false);
    const second = await cache.put(record);
    expect(second.ok).toBe(true);
    expect(second.duplicate).toBe(true);
    expect((await cache.usage()).count).toBe(1);

    // Add a different large asset that forces eviction of the first.
    const bytes2 = makePng(64, 64);
    const sha2 = await assetChecksum(bytes2);
    const big = new Uint8Array(280);
    big.set(bytes2);
    big[10] = 0x55; // different content
    const shaBig = await assetChecksum(big);
    const put = await cache.put({ sha256: shaBig, format: 'png', mime: 'image/png', size: big.length, bytes: big, cachedAt: 2 });
    expect(put.ok).toBe(true);
    expect(shaBig).not.toBe(sha2);
    expect(await cache.has(sha)).toBe(false);
    expect(await cache.has(shaBig)).toBe(true);
    await cache.delete(shaBig);
    expect(await cache.get(shaBig)).toBeUndefined();
  });

  it('resolves entity assets and recovers after the cache is cleared', async () => {
    const diagnostics = new ContentDiagnostics();
    const cache = new AssetCache(new MemoryStore());
    const resolver = new AssetResolver(cache, diagnostics);
    const png = makePng(16, 16);
    const added = await resolver.addAsset('community:frost', 'Assets/Icons/frost.png', png, { modId: 'community:frost' });
    expect(added.ok).toBe(true);
    expect(added.sha256).toBe(await assetChecksum(png));
    const bound = await resolver.resolve('community:frost', 'Assets/Icons/frost.png');
    expect(bound?.format).toBe('png');
    expect(bound?.size).toBe(png.length);

    // Identical bytes shared by another mod are deduplicated in the cache.
    const other = await resolver.addAsset('community:ice', 'Assets/ice.png', png, { modId: 'community:ice' });
    expect(other.ok).toBe(true);
    expect(other.duplicate).toBe(true);

    // Cache eviction/clear: resolution reports a missing asset and recovery restores it.
    await cache.clear();
    expect(await resolver.resolve('community:frost', 'Assets/Icons/frost.png')).toBeUndefined();
    expect(diagnostics.warnings().some((d) => d.code === 'missing_asset')).toBe(true);
    const recovered = await resolver.recover('community:frost', [{ path: 'Assets/Icons/frost.png', bytes: png, sha256: added.sha256 }]);
    expect(recovered.restored).toBe(1);
    expect((await resolver.resolve('community:frost', 'Assets/Icons/frost.png'))?.sha256).toBe(added.sha256);
    expect(resolver.isShaReferenced(added.sha256!)).toBe(true);
    expect(resolver.unbindOwner('community:frost')).toEqual([]);
    expect(resolver.isShaReferenced(added.sha256!)).toBe(true);
    expect(resolver.unbindOwner('community:ice')).toEqual([added.sha256]);
  });

  it('reports invalid assets without throwing', async () => {
    const diagnostics = new ContentDiagnostics();
    const resolver = new AssetResolver(new AssetCache(new MemoryStore()), diagnostics);
    const bad = await resolver.addAsset('community:x', 'Assets/bad.svg', svg('<script>alert(1)</script>'), { modId: 'community:x' });
    expect(bad.ok).toBe(false);
    expect(diagnostics.errors().some((d) => d.code === 'asset_invalid' || d.code === 'unsupported_asset')).toBe(true);
    const big = await resolver.addAsset('community:x', 'Assets/big.png', new Uint8Array(2 * 1024 * 1024 + 1), { modId: 'community:x' });
    expect(big.ok).toBe(false);
    expect(diagnostics.errors().some((d) => d.code === 'asset_too_large')).toBe(true);
  });
});
