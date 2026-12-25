// Small browser-native persistence abstraction used by the asset cache, the mod
// registry and install history. IndexedDB is the persistent backend with an
// in-memory fallback so the rest of the system stays testable and never crashes
// when storage is unavailable or evicted.

export class StorageError extends Error {
  readonly quotaExceeded: boolean;
  constructor(message: string, quotaExceeded = false) {
    super(message);
    this.name = 'StorageError';
    this.quotaExceeded = quotaExceeded;
  }
}

export interface PersistentStore {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

/** In-memory store. Used in tests, as a fallback and for ephemeral sessions. */
export class MemoryStore implements PersistentStore {
  private readonly map = new Map<string, unknown>();

  async get<T = unknown>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined;
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    // Structured clone mirrors IndexedDB semantics so callers cannot mutate stored values.
    this.map.set(key, typeof structuredClone === 'function' ? structuredClone(value) : value);
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }

  async keys(): Promise<string[]> {
    return Array.from(this.map.keys());
  }

  async clear(): Promise<void> {
    this.map.clear();
  }
}

export class IndexedDbStore implements PersistentStore {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly dbName: string;
  private readonly storeName: string;
  private readonly fallback = new MemoryStore();
  private unavailableReason: string | null = null;

  constructor(dbName: string, storeName: string) {
    this.dbName = dbName;
    this.storeName = storeName;
  }

  /** True when IndexedDB could not be opened and the memory fallback is in use. */
  get isFallback(): boolean {
    return this.unavailableReason !== null;
  }

  get fallbackReason(): string | null {
    return this.unavailableReason;
  }

  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      this.unavailableReason = 'IndexedDB is not available in this environment';
      return Promise.reject(new StorageError(this.unavailableReason));
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        let req: IDBOpenDBRequest;
        try {
          req = indexedDB.open(this.dbName, 1);
        } catch (err) {
          reject(err);
          return;
        }
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error(`Could not open ${this.dbName}`));
        req.onblocked = () => reject(new Error(`Opening ${this.dbName} was blocked`));
      }).catch((err) => {
        this.unavailableReason = err instanceof Error ? err.message : String(err);
        this.dbPromise = null;
        throw new StorageError(this.unavailableReason);
      });
    }
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    try {
      const db = await this.open();
      return await new Promise<T>((resolve, reject) => {
        let result: T | undefined;
        const tx = db.transaction(this.storeName, mode);
        const req = action(tx.objectStore(this.storeName));
        req.onsuccess = () => {
          result = req.result;
        };
        tx.oncomplete = () => resolve(result as T);
        tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
        tx.onerror = () => reject(tx.error ?? new Error('Transaction failed'));
      });
    } catch (err) {
      if (isQuotaError(err)) throw new StorageError('Browser storage quota exceeded', true);
      throw err instanceof StorageError ? err : new StorageError(err instanceof Error ? err.message : String(err));
    }
  }

  async get<T = unknown>(key: string): Promise<T | undefined> {
    try {
      return await this.run<T | undefined>('readonly', (store) => store.get(key));
    } catch {
      return undefined;
    }
  }

  async set<T = unknown>(key: string, value: T): Promise<void> {
    try {
      await this.run('readwrite', (store) => store.put(value, key));
    } catch (err) {
      if (err instanceof StorageError && err.quotaExceeded) throw err;
      // Unavailable IndexedDB: keep an in-memory copy so the session still works.
      await this.fallback.set(key, value);
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.run('readwrite', (store) => store.delete(key));
    } catch {
      await this.fallback.delete(key);
    }
  }

  async keys(): Promise<string[]> {
    try {
      const keys = await this.run<IDBValidKey[]>('readonly', (store) => store.getAllKeys());
      return keys.map(String);
    } catch {
      return this.fallback.keys();
    }
  }

  async clear(): Promise<void> {
    try {
      await this.run('readwrite', (store) => store.clear());
      await this.fallback.clear();
    } catch {
      await this.fallback.clear();
    }
  }
}

/** Chooses IndexedDB when present, otherwise a memory store. */
export function createDefaultStore(dbName: string, storeName: string): PersistentStore {
  if (typeof indexedDB !== 'undefined') return new IndexedDbStore(dbName, storeName);
  return new MemoryStore();
}

export function isQuotaExceeded(err: unknown): boolean {
  return err instanceof StorageError ? err.quotaExceeded : isQuotaError(err);
}
