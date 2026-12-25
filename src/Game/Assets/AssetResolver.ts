// Resolves entity asset declarations (`assets: { icon, texture, preview }`) to
// validated, cached bytes and object URLs. Assets belong to their owning source
// (a mod id or `core`); identical content is deduplicated by SHA-256.

import type { ContentDiagnostics } from '../Content/ContentDiagnostics';
import type { EntityRecord } from '../Content/domainTypes';
import type { CachedAsset } from './AssetCache';
import { AssetCache } from './AssetCache';
import { mimeForFormat, validateAsset, type AssetFormat, type AssetIssue, type AssetValidationOptions } from './AssetValidator';

export interface ResolvedAsset {
  owner: string;
  path: string;
  sha256: string;
  format: AssetFormat;
  mime: string;
  width?: number;
  height?: number;
  size: number;
  bytes: Uint8Array;
  objectUrl?: string;
}

export interface AddAssetResult {
  ok: boolean;
  asset?: ResolvedAsset;
  sha256?: string;
  duplicate?: boolean;
  issues: AssetIssue[];
  warnings: string[];
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/{2,}/g, '/');
}

export class AssetResolver {
  private readonly cache: AssetCache;
  private readonly diagnostics?: ContentDiagnostics;
  /** owner::path -> sha256 */
  private readonly refs = new Map<string, string>();

  constructor(cache: AssetCache = new AssetCache(), diagnostics?: ContentDiagnostics) {
    this.cache = cache;
    this.diagnostics = diagnostics;
  }

  private static refKey(owner: string, path: string): string {
    return `${owner}::${normalizePath(path)}`;
  }

  getCache(): AssetCache {
    return this.cache;
  }

  /** Records a cached asset reference without re-validating (used when hydrating installed mods). */
  bind(owner: string, path: string, sha256: string): void {
    this.refs.set(AssetResolver.refKey(owner, path), sha256);
  }

  unbindOwner(owner: string): string[] {
    const removed: string[] = [];
    const prefix = `${owner}::`;
    for (const key of Array.from(this.refs.keys())) {
      if (key.startsWith(prefix)) {
        const sha = this.refs.get(key);
        this.refs.delete(key);
        if (sha && !Array.from(this.refs.values()).includes(sha)) removed.push(sha);
      }
    }
    return removed;
  }

  boundAssets(owner: string): Array<{ path: string; sha256: string }> {
    const prefix = `${owner}::`;
    return Array.from(this.refs.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, sha256]) => ({ path: key.slice(prefix.length), sha256 }));
  }

  /** Every SHA-256 currently referenced by at least one owner asset binding. */
  boundShas(): string[] {
    return Array.from(new Set(this.refs.values()));
  }

  /** True when any owner still binds the given asset checksum. */
  isShaReferenced(sha256: string): boolean {
    for (const value of this.refs.values()) if (value === sha256) return true;
    return false;
  }

  /**
   * Validates raw bytes, stores them in the cache and binds the asset to the
   * owner/path. Issues are reported to the content diagnostics collector.
   */
  async addAsset(
    owner: string,
    path: string,
    data: Uint8Array,
    options: AssetValidationOptions & { modId?: string } = {},
  ): Promise<AddAssetResult> {
    const normPath = normalizePath(path);
    const result = await validateAsset(data, { ...options, pathHint: options.pathHint ?? normPath });
    const context = {
      modId: options.modId ?? (owner !== 'core' ? owner : undefined),
      file: normPath,
      origin: owner === 'core' ? ('core' as const) : options.modId ? ('community' as const) : ('custom' as const),
    };
    if (!result.ok || !result.bytes || !result.format || !result.sha256) {
      for (const issue of result.issues) {
        const code = issue.code === 'too_large' ? 'asset_too_large' : issue.code === 'unsupported_format' || issue.code === 'format_mismatch' ? 'unsupported_asset' : issue.code === 'checksum_mismatch' ? 'checksum_mismatch' : 'asset_invalid';
        this.diagnostics?.error(code, `${path}: ${issue.message}`, context);
      }
      return { ok: false, issues: result.issues, warnings: result.warnings };
    }
    const mime = mimeForFormat(result.format);
    const asset: CachedAsset = {
      sha256: result.sha256,
      format: result.format,
      mime,
      width: result.width,
      height: result.height,
      size: result.bytes.byteLength,
      bytes: result.bytes,
      cachedAt: Date.now(),
    };
    const put = await this.cache.put(asset);
    if (!put.ok) {
      const issue: AssetIssue = { code: put.quotaExceeded ? 'too_large' : 'invalid_image', message: put.error ?? 'Could not store asset in browser cache' };
      this.diagnostics?.error(put.quotaExceeded ? 'storage_error' : 'asset_invalid', `${path}: ${issue.message}`, context);
      return { ok: false, issues: [...result.issues, issue], warnings: result.warnings };
    }
    this.refs.set(AssetResolver.refKey(owner, normPath), result.sha256);
    const resolved: ResolvedAsset = {
      owner,
      path: normPath,
      sha256: result.sha256,
      format: result.format,
      mime,
      width: result.width,
      height: result.height,
      size: result.bytes.byteLength,
      bytes: result.bytes,
      objectUrl: (await this.cache.toObjectUrl(result.sha256)) ?? undefined,
    };
    return { ok: true, asset: resolved, sha256: result.sha256, duplicate: put.duplicate, issues: [], warnings: result.warnings };
  }

  async resolve(owner: string, path: string): Promise<ResolvedAsset | undefined> {
    const normPath = normalizePath(path);
    const sha = this.refs.get(AssetResolver.refKey(owner, normPath));
    if (!sha) return undefined;
    const cached = await this.cache.get(sha);
    if (!cached) {
      this.diagnostics?.warn('missing_asset', `Asset "${normPath}" is referenced but missing from the local cache; reinstall or repair the content to restore it`, {
        modId: owner !== 'core' ? owner : undefined,
        file: normPath,
      });
      return undefined;
    }
    return {
      owner,
      path: normPath,
      sha256: cached.sha256,
      format: cached.format,
      mime: cached.mime,
      width: cached.width,
      height: cached.height,
      size: cached.size,
      bytes: cached.bytes,
      objectUrl: (await this.cache.toObjectUrl(cached.sha256)) ?? undefined,
    };
  }

  async resolveEntityAsset(record: EntityRecord, role: string): Promise<ResolvedAsset | undefined> {
    const path = record.assets[role];
    if (!path) return undefined;
    return this.resolve(record.sourceId, path);
  }

  async resolveEntityAssets(record: EntityRecord): Promise<Record<string, ResolvedAsset>> {
    const out: Record<string, ResolvedAsset> = {};
    for (const role of Object.keys(record.assets)) {
      const asset = await this.resolve(record.sourceId, record.assets[role]);
      if (asset) out[role] = asset;
    }
    return out;
  }

  /**
   * Recovers assets after browser storage was evicted or cleared, using the
   * cached package bytes recorded for each installed source.
   */
  async recover(owner: string, assets: Array<{ path: string; bytes: Uint8Array; sha256?: string }>): Promise<{ restored: number; failed: number }> {
    let restored = 0;
    let failed = 0;
    for (const entry of assets) {
      const result = await this.addAsset(owner, entry.path, entry.bytes, { expectedSha256: entry.sha256 });
      if (result.ok) restored++;
      else failed++;
    }
    return { restored, failed };
  }
}
