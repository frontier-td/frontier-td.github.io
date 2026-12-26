import type { SaveGame } from '../../sim/types';

const DB_NAME = 'frontier-td';
const DB_VERSION = 1;
const STORE = 'saves';
const KEY = 'current';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open the save database'));
  });
}

export async function saveGameToDb(save: SaveGame): Promise<boolean> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(save, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Save transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('Save transaction aborted'));
    });
    db.close();
    return true;
  } catch (err) {
    console.warn('[FRONTIER] Save failed:', err);
    return false;
  }
}

export async function loadGameFromDb(): Promise<SaveGame | null> {
  try {
    const db = await openDb();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Load request failed'));
    });
    db.close();
    return migrateSave(raw);
  } catch (err) {
    console.warn('[FRONTIER] Load failed:', err);
    return null;
  }
}

export async function deleteSaveFromDb(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Delete transaction failed'));
    });
    db.close();
  } catch (err) {
    console.warn('[FRONTIER] Could not clear save:', err);
  }
}

/**
 * Versioned save migration entry point. Version 2 is the current chunked-world
 * schema. Version 1 saves (fixed 64×64 world, no chunk data) are incompatible
 * with the limitless world model and are rejected cleanly.
 */
export function migrateSave(raw: unknown): SaveGame | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<SaveGame> & { version?: number };
  if (data.version !== 2) return null;
  if (!data.rules || typeof data.rules !== 'object') return null;
  if (!data.sim || typeof data.sim !== 'object') return null;
  if (data.sim.version !== 2) return null;
  if (!data.sim.world || typeof data.sim.world !== 'object') return null;
  if (typeof data.sim.world.seed !== 'number') return null;
  if (!Array.isArray(data.sim.structures) || !Array.isArray(data.sim.enemies)) return null;
  return data as SaveGame;
}
