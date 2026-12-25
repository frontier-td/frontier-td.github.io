// Browser-native asset cache. Assets are content-addressed by SHA-256 (so
// identical bytes are stored once), persisted in IndexedDB with a memory
// fallback, and mirrored into the Cache API when available. The cache survives
// removal of the originating mod only while another mod still references the
// same content hash.

import { createDefaultStore, isQuotaExceeded, type PersistentStore } from '../Storage/PersistentStore';
import { mimeForFormat, type AssetFormat } from './AssetValidator';

export interface CachedAsset {
  sha256: string;
  format: AssetFormat;
  mime: string;
  width?: number;
  height?: number;
  size: number;
  bytes: Uint8Array;
  cachedAt: number;
}

export interface AssetCachePutResult {
  ok: boolean;
  duplicate: boolean;
  sha256: string;
  error?: string;
  quotaExceeded?: boolean;
  evicted?: number;
}

export interface AssetCacheOptions {
  /** Soft cap on total cached asset bytes. Oversized new assets evict the oldest entries. */
  maxBytes?: number;
}

const CACHE_API_NAME = 'frontier-assets-v1';

export class AssetCache {
  private readonly store: PersistentStore;
  private readonly memory = new Map<string, CachedAsset>();
  private readonly maxBytes: number;
  private loaded: Promise<void> | null = null;
  private evictedCount = 0;

  constructor(store: PersistentStore = createDefaultStore('frontier-assets', 'assets'), options: AssetCacheOptions = {}) {
    this.store = store;
    this.maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loaded) {
      this.loaded = (async () => {
        try {
          const keys = await this.store.keys();
          for (const key of keys) {
            const asset = await this.store.get<CachedAsset>(key);
            if (asset && typeof asset.sha256 === 'string' && asset.bytes instanceof Uint8Array) this.memory.set(asset.sha256, restoreBytes(asset));
          }
        } catch {
          // Corrupt or unavailable cache: start empty; callers recover from installed packages.
        }
      })();
    }
    return this.loaded;
  }

  async usage(): Promise<{ count: number; bytes: number }> {
    await this.ensureLoaded();
    let bytes = 0;
    for (const a of this.memory.values()) bytes += a.size;
    return { count: this.memory.size, bytes };
  }

  async has(sha256: string): Promise<boolean> {
    await this.ensureLoaded();
    if (this.memory.has(sha256)) return true;
    const stored = await this.safeStoreGet(sha256);
    if (stored) {
      const restored = restoreBytes(stored);
      this.memory.set(sha256, restored);
      return true;
    }
    return false;
  }

  async get(sha256: string): Promise<CachedAsset | undefined> {
    await this.ensureLoaded();
    const hit = this.memory.get(sha256);
    if (hit) return hit;
    const stored = await this.safeStoreGet(sha256);
    if (!stored) return undefined;
    const restored = restoreBytes(stored);
    this.memory.set(sha256, restored);
    return restored;
  }

  /** Stores validated asset bytes. Duplicate content is detected by checksum. */
  async put(asset: CachedAsset): Promise<AssetCachePutResult> {
    await this.ensureLoaded();
    if (this.memory.has(asset.sha256)) return { ok: true, duplicate: true, sha256: asset.sha256 };
    try {
      await this.ensureCapacity(asset.size);
      await this.store.set(asset.sha256, asset);
      this.memory.set(asset.sha256, asset);
      await this.mirrorToCacheApi(asset);
      return { ok: true, duplicate: false, sha256: asset.sha256, evicted: this.evictedCount };
    } catch (err) {
      if (isQuotaExceeded(err)) {
        // Browser quota was hit despite our soft cap: evict the oldest quarter and retry once.
        const evicted = await this.evictOldest(Math.max(1, Math.floor(this.memory.size / 4)));
        try {
          await this.store.set(asset.sha256, asset);
          this.memory.set(asset.sha256, asset);
          await this.mirrorToCacheApi(asset);
          return { ok: true, duplicate: false, sha256: asset.sha256, evicted: evicted + this.evictedCount };
        } catch {
          return { ok: false, duplicate: false, sha256: asset.sha256, error: 'Browser storage quota exceeded', quotaExceeded: true };
        }
      }
      return { ok: false, duplicate: false, sha256: asset.sha256, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private async ensureCapacity(incoming: number): Promise<void> {
    let total = 0;
    for (const a of this.memory.values()) total += a.size;
    if (total + incoming <= this.maxBytes) return;
    const sorted = Array.from(this.memory.values()).sort((a, b) => a.cachedAt - b.cachedAt);
    for (const old of sorted) {
      if (total + incoming <= this.maxBytes) break;
      this.memory.delete(old.sha256);
      await this.safeStoreDelete(old.sha256);
      await this.removeFromCacheApi(old.sha256);
      total -= old.size;
      this.evictedCount++;
    }
  }

  private async evictOldest(count: number): Promise<number> {
    const sorted = Array.from(this.memory.values()).sort((a, b) => a.cachedAt - b.cachedAt);
    let evicted = 0;
    for (const old of sorted.slice(0, count)) {
      this.memory.delete(old.sha256);
      await this.safeStoreDelete(old.sha256);
      await this.removeFromCacheApi(old.sha256);
      evicted++;
    }
    this.evictedCount += evicted;
    return evicted;
  }

  async delete(sha256: string): Promise<void> {
    await this.ensureLoaded();
    this.memory.delete(sha256);
    await this.safeStoreDelete(sha256);
    await this.removeFromCacheApi(sha256);
  }

  async clear(): Promise<void> {
    await this.ensureLoaded();
    this.memory.clear();
    try {
      await this.store.clear();
    } catch {
      // ignore: memory already cleared
    }
    await this.clearCacheApi();
  }

  async keys(): Promise<string[]> {
    await this.ensureLoaded();
    return Array.from(this.memory.keys());
  }

  /** Creates an object URL for preview/rendering; returns null when URL.createObjectURL is unavailable. */
  async toObjectUrl(sha256: string): Promise<string | null> {
    const asset = await this.get(sha256);
    if (!asset) return null;
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') return null;
    return URL.createObjectURL(new Blob([asset.bytes as unknown as BlobPart], { type: asset.mime || mimeForFormat(asset.format) }));
  }

  private async safeStoreGet(sha256: string): Promise<CachedAsset | undefined> {
    try {
      return await this.store.get<CachedAsset>(sha256);
    } catch {
      return undefined;
    }
  }

  private async safeStoreDelete(sha256: string): Promise<void> {
    try {
      await this.store.delete(sha256);
    } catch {
      // ignore
    }
  }

  private cacheApiAvailable(): boolean {
    return typeof caches !== 'undefined' && typeof Response !== 'undefined';
  }

  private async mirrorToCacheApi(asset: CachedAsset): Promise<void> {
    if (!this.cacheApiAvailable()) return;
    try {
      const cache = await caches.open(CACHE_API_NAME);
      await cache.put(new Request(`/__frontier_assets__/${asset.sha256}`), new Response(asset.bytes as unknown as BodyInit, { headers: { 'Content-Type': asset.mime } }));
    } catch {
      // Cache API is best-effort; IndexedDB remains the source of truth.
    }
  }

  private async removeFromCacheApi(sha256: string): Promise<void> {
    if (!this.cacheApiAvailable()) return;
    try {
      const cache = await caches.open(CACHE_API_NAME);
      await cache.delete(`/__frontier_assets__/${sha256}`);
    } catch {
      // ignore
    }
  }

  private async clearCacheApi(): Promise<void> {
    if (!this.cacheApiAvailable()) return;
    try {
      await caches.delete(CACHE_API_NAME);
    } catch {
      // ignore
    }
  }
}

function restoreBytes(asset: CachedAsset): CachedAsset {
  if (asset.bytes instanceof Uint8Array) return asset;
  const raw = asset.bytes as unknown;
  if (raw instanceof ArrayBuffer) return { ...asset, bytes: new Uint8Array(raw) };
  if (Array.isArray(raw)) return { ...asset, bytes: Uint8Array.from(raw as number[]) };
  return { ...asset, bytes: new Uint8Array() };
}
