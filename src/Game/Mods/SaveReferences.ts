// Detects whether a saved game references content from a mod before removal.

import type { SaveGame } from '../../sim/types';
import { canonicalId } from '../Content/ContentIdentifier';

/** Collects canonical ids of entities referenced by a save's structures, enemies and spawn queue. */
export function saveReferencedEntityIds(save: SaveGame): Set<string> {
  const ids = new Set<string>();
  const add = (value: string | undefined | null): void => {
    if (typeof value === 'string' && value.length > 0) ids.add(canonicalId(value));
  };
  for (const s of save.sim.structures ?? []) {
    if (s.kind === 'turret') {
      add(s.config.weaponId);
      add(s.config.frameId);
      add(s.config.modifierId);
    } else if (s.kind === 'roadway') {
      add(s.trapType ?? 'roadway');
    }
  }
  for (const e of save.sim.enemies ?? []) add(e.type);
  for (const e of save.sim.spawnQueue ?? []) add(e.type);
  return ids;
}

/** True when any of the given entity ids (bare or namespaced) is referenced by the save. */
export function saveReferencesIds(save: SaveGame, entityIds: Iterable<string>): boolean {
  const referenced = saveReferencedEntityIds(save);
  for (const id of entityIds) {
    if (referenced.has(canonicalId(id)) || referenced.has(id)) return true;
  }
  return false;
}
