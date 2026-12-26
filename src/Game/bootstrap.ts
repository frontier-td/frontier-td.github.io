// Application composition root for the modding system. The ModManager uses the
// singleton core registry, so installed mods are registered into the same
// managers the game's facade reads from.

import { coreRegistry } from './Content/coreContent';
import { ModManager } from './Mods/ModManager';
import { saveReferencesIds } from './Mods/SaveReferences';
import { loadGameFromDb } from '../engine/save/db';

let managerInstance: ModManager | null = null;

export function getModManager(): ModManager {
  if (!managerInstance) {
    managerInstance = new ModManager({
      registry: coreRegistry,
      saveReferenceChecker: async ({ entityIds }) => {
        try {
          const save = await loadGameFromDb();
          return save ? saveReferencesIds(save, entityIds) : false;
        } catch {
          return false;
        }
      },
    });
  }
  return managerInstance;
}

export interface ModSystemInitResult {
  manager: ModManager;
  hydrated: number;
  failed: number;
}

/**
 * Loads installed mods from browser storage and registers their cached content.
 * Never lets a failed mod prevent core content or the game from starting.
 */
export async function initializeModSystem(): Promise<ModSystemInitResult> {
  const manager = getModManager();
  let hydrated = 0;
  let failed = 0;
  try {
    const result = await manager.initialize();
    hydrated = result.hydrated;
    failed = result.failed;
  } catch (err) {
    manager.diagnostics.error('registration_failed', `Installed mods could not be loaded on launch: ${err instanceof Error ? err.message : String(err)}`);
    failed = 1;
  }
  return { manager, hydrated, failed };
}

export function resetModManagerForTests(): void {
  managerInstance = null;
}
