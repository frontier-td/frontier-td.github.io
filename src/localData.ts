// Local data management: reset player statistics/progress or wipe every local
// FRONTIER store (profile, achievements, challenges, saves, settings, UI prefs,
// mod/asset caches). Used by Settings → Local data for development and support.

import { resetLifetimeStats } from './achievements';
import { resetChallengeProgress } from './challenges';
import { flushProgressionPersistence, resetProgression } from './Game/Progression/profileService';
import { deleteSaveFromDb } from './engine/save/db';
import { restoreDefaultSettings } from './settings';

/** Keys cleared by a progress/statistics reset (settings, card, mods and server address survive). */
export const AUXILIARY_STORAGE_KEYS = [
  'frontier-autoplay-v1',
  'frontier-tutorial-v1',
] as const;
/** Extra UI preferences wiped only by a factory reset. */
export const FACTORY_ONLY_STORAGE_KEYS = [
  'frontier-player-card-v1',
  'frontier-mp-server-v1',
  'frontier-server-admin-url-v1',
  'frontier-muted',
  'frontier-damage-numbers',
] as const;
const CACHE_DATABASES = ['frontier-mods', 'frontier-assets'] as const;

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function removeStorageKeys(predicate: (key: string) => boolean): string[] {
  const store = storage();
  if (!store) return [];
  const removed: string[] = [];
  try {
    for (const key of Object.keys(store)) {
      if (!predicate(key)) continue;
      store.removeItem(key);
      removed.push(key);
    }
  } catch {
    // Storage can be unavailable in private/embedded contexts.
  }
  return removed;
}

/** Clears tutorial/onboarding and transient UI preference keys that are not settings. */
export function clearAuxiliaryLocalData(): string[] {
  return removeStorageKeys((key) => (AUXILIARY_STORAGE_KEYS as readonly string[]).includes(key));
}

/**
 * Resets progression, research unlocks, achievements, lifetime stats, challenge
 * progress and the saved campaign run. Settings and mods are preserved.
 */
export async function resetProgressAndStats(): Promise<void> {
  if (typeof indexedDB !== 'undefined') await deleteSaveFromDb();
  resetProgression();
  resetLifetimeStats();
  resetChallengeProgress();
  clearAuxiliaryLocalData();
  await flushProgressionPersistence();
}

function deleteIndexedDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve();
        return;
      }
      const req = indexedDB.deleteDatabase(name);
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        resolve();
      };
      req.onsuccess = finish;
      req.onerror = finish;
      req.onblocked = finish;
      // Never leave Settings waiting on an open connection in another tab.
      setTimeout(finish, 1200);
    } catch {
      resolve();
    }
  });
}

/**
 * Wipes every FRONTIER local store: progress, stats, challenges, saved run,
 * settings, UI preferences, player card/server address and mod/asset caches.
 * Callers should reload the page afterwards so all in-memory stores reinitialise.
 */
export async function resetAllLocalData(): Promise<void> {
  if (typeof indexedDB !== 'undefined') await deleteSaveFromDb();
  // Remove every FRONTIER-prefixed localStorage key first (including old versions).
  removeStorageKeys((key) => key.startsWith('frontier-'));
  for (const db of CACHE_DATABASES) await deleteIndexedDb(db);
  // Recreate clean, persisted state for every in-memory store.
  resetProgression();
  resetLifetimeStats();
  resetChallengeProgress();
  restoreDefaultSettings();
  await flushProgressionPersistence();
}
