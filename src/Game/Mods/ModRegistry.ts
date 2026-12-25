// Persistent records of installed mods, modpacks and installation history.
// Package bytes are retained alongside metadata so content can be re-registered
// on launch without contacting the original repository.

import type { ContentDomain } from '../Content/domainTypes';
import type { AssetFormat } from '../Assets/AssetValidator';
import { createDefaultStore, type PersistentStore } from '../Storage/PersistentStore';
import type { ModManifest, ScriptPermission } from './ModManifest';
import type { ModpackManifest } from './Modpack';
import type { InstalledHistoryEntry, FileRole } from './ModInspection';

export interface InstalledModRecord {
  manifest: ModManifest;
  sourceUrl: string;
  providerId: string;
  displaySource: string;
  origin: 'community' | 'custom';
  installedAt: number;
  updatedAt: number;
  manifestChecksum: string;
  fingerprint: string;
  integrity: 'verified' | 'unverified';
  files: Array<{ path: string; sha256: string; size: number; role: FileRole; format?: AssetFormat; width?: number; height?: number }>;
  scripts: Array<{ path: string; sha256: string; size: number; permissions: ScriptPermission[]; name?: string }>;
  entities: Array<{ id: string; domain: ContentDomain; kind: string; name: string; file: string }>;
  assets: Array<{ path: string; sha256: string; size: number; format: AssetFormat | null }>;
  /** Package bytes keyed by package-relative path (includes entity JSON, assets and scripts). */
  packageFiles: Record<string, Uint8Array>;
}

export interface InstalledModpackRecord {
  pack: ModpackManifest;
  sourceUrl: string;
  providerId: string;
  displaySource: string;
  installedAt: number;
  checksum: string;
  fingerprint: string;
  modIds: string[];
  integrity: 'verified' | 'unverified';
  /** Set when a referenced mod was force-removed or changed after installation. */
  broken?: boolean;
}

const MOD_PREFIX = 'mod:';
const PACK_PREFIX = 'pack:';
const HISTORY_KEY = 'history';
const MAX_HISTORY = 500;

export class ModRegistryStore {
  private readonly store: PersistentStore;
  private mods = new Map<string, InstalledModRecord>();
  private packs = new Map<string, InstalledModpackRecord>();
  private history: InstalledHistoryEntry[] = [];
  private loaded = false;

  constructor(store: PersistentStore = createDefaultStore('frontier-mods', 'mods')) {
    this.store = store;
  }

  /** Loads persisted records (idempotent). Corrupt entries are skipped. */
  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const keys = await this.store.keys();
      for (const key of keys) {
        try {
          if (key.startsWith(MOD_PREFIX)) {
            const rec = await this.store.get<InstalledModRecord>(key);
            if (rec && rec.manifest && typeof rec.manifest.id === 'string' && rec.packageFiles) this.mods.set(rec.manifest.id, rec);
          } else if (key.startsWith(PACK_PREFIX)) {
            const rec = await this.store.get<InstalledModpackRecord>(key);
            if (rec && rec.pack && typeof rec.pack.id === 'string') this.packs.set(rec.pack.id, rec);
          } else if (key === HISTORY_KEY) {
            const list = await this.store.get<InstalledHistoryEntry[]>(key);
            if (Array.isArray(list)) this.history = list.filter((e) => e && typeof e.id === 'string').slice(-MAX_HISTORY);
          }
        } catch {
          // Skip corrupt record; other content still loads.
        }
      }
    } catch {
      // Storage unavailable: start empty; the session still works.
    }
  }

  listMods(): InstalledModRecord[] {
    return Array.from(this.mods.values()).sort((a, b) => a.manifest.id.localeCompare(b.manifest.id));
  }

  getMod(id: string): InstalledModRecord | undefined {
    return this.mods.get(id);
  }

  get installedManifests(): ModManifest[] {
    return this.listMods().map((m) => m.manifest);
  }

  listPacks(): InstalledModpackRecord[] {
    return Array.from(this.packs.values()).sort((a, b) => a.pack.id.localeCompare(b.pack.id));
  }

  getPack(id: string): InstalledModpackRecord | undefined {
    return this.packs.get(id);
  }

  getHistory(): InstalledHistoryEntry[] {
    return [...this.history];
  }

  async saveMod(record: InstalledModRecord): Promise<void> {
    await this.store.set(`${MOD_PREFIX}${record.manifest.id}`, record);
    this.mods.set(record.manifest.id, record);
  }

  async deleteMod(id: string): Promise<void> {
    await this.store.delete(`${MOD_PREFIX}${id}`);
    this.mods.delete(id);
  }

  async savePack(record: InstalledModpackRecord): Promise<void> {
    await this.store.set(`${PACK_PREFIX}${record.pack.id}`, record);
    this.packs.set(record.pack.id, record);
  }

  async deletePack(id: string): Promise<void> {
    await this.store.delete(`${PACK_PREFIX}${id}`);
    this.packs.delete(id);
  }

  async appendHistory(entry: InstalledHistoryEntry): Promise<void> {
    this.history.push(entry);
    if (this.history.length > MAX_HISTORY) this.history = this.history.slice(-MAX_HISTORY);
    await this.store.set(HISTORY_KEY, this.history);
  }

  async clearAll(): Promise<void> {
    for (const id of Array.from(this.mods.keys())) await this.store.delete(`${MOD_PREFIX}${id}`);
    for (const id of Array.from(this.packs.keys())) await this.store.delete(`${PACK_PREFIX}${id}`);
    await this.store.delete(HISTORY_KEY);
    this.mods.clear();
    this.packs.clear();
    this.history = [];
  }
}
