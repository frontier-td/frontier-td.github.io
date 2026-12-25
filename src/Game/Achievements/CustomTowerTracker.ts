// Bridges tower lifecycle events to the existing lifelong achievement
// infrastructure. Entity origin is resolved from the ContentRegistry, so the
// achievement layer never couples to individual entity managers.
//
// Distinctions enforced here:
//  - `created` only fires for Mod Studio creations (origin `custom`); installing
//    or re-registering a community mod never counts as creating a tower.
//  - Repeating an event for the same tower id is de-duplicated by the lifetime
//    batch merging (unique id lists), while kill counts accumulate normally.

import { recordLifetime, type LifetimeBatch } from '../../achievements';
import type { ContentOrigin } from '../Content/ContentOrigin';
import { coreRegistry } from '../Content/coreContent';
import type { ContentRegistry } from '../Content/ContentRegistry';

export type TowerLifecycleAction = 'created' | 'placed' | 'upgraded' | 'kill' | 'match-completed';

export interface TowerLifecycleEvent {
  action: TowerLifecycleAction;
  /** Tower weapon entity id (core alias, or namespaced community/custom id). */
  towerId: string;
  /** Optional trusted origin; resolved from the registry when omitted. */
  origin?: ContentOrigin;
  /** Kill count for `kill` events (defaults to 1). */
  count?: number;
}

/** Resolves the trusted origin of a tower weapon through the shared registry. */
export function towerOrigin(registry: ContentRegistry, towerId: string): ContentOrigin | null {
  if (!towerId) return null;
  const record = registry.resolveIn('towers', towerId);
  if (!record || record.kind !== 'weapon') return null;
  return record.origin;
}

export class CustomTowerTracker {
  private readonly registry: ContentRegistry;
  private readonly record: (batch: LifetimeBatch) => unknown;

  constructor(registry: ContentRegistry = coreRegistry, record: (batch: LifetimeBatch) => unknown = recordLifetime) {
    this.registry = registry;
    this.record = record;
  }

  /**
   * Maps a gameplay/studio lifecycle event to a lifetime batch. Returns the
   * batch that was recorded, or null when the event does not apply (for example
   * a core tower, or a creation event for installed community content).
   */
  handle(event: TowerLifecycleEvent): LifetimeBatch | null {
    const origin = event.origin ?? towerOrigin(this.registry, event.towerId);
    if (!origin) return null;
    const batch: LifetimeBatch = {};
    switch (event.action) {
      case 'created':
        if (origin !== 'custom') return null;
        batch.customTowersCreated = [event.towerId];
        break;
      case 'placed':
        if (origin === 'custom') batch.customTowersPlaced = [event.towerId];
        else if (origin === 'community') batch.communityTowersUsed = [event.towerId];
        else return null;
        break;
      case 'upgraded':
        if (origin !== 'custom') return null;
        batch.customTowersUpgraded = [event.towerId];
        break;
      case 'kill': {
        if (origin !== 'custom') return null;
        const count = Math.max(1, Math.floor(event.count ?? 1));
        batch.customTowerKills = count;
        break;
      }
      case 'match-completed':
        if (origin !== 'custom') return null;
        batch.customTowerMatchesCompleted = [event.towerId];
        break;
      default:
        return null;
    }
    this.record(batch);
    return batch;
  }

  /** Records that the player created new custom tower definitions in the Mod Studio. */
  recordStudioCreations(towerIds: string[]): void {
    const customIds = Array.from(new Set(towerIds.filter((id) => towerOrigin(this.registry, id) === 'custom' || id.startsWith('custom:'))));
    if (customIds.length === 0) return;
    // Studio entities can be recorded as created before they are installed: the
    // `custom:` namespace is minted only by the local Mod Studio.
    this.record({ customTowersCreated: customIds });
  }

  /** Subscribes to registry lifecycle events for diagnostics/telemetry without counting installs as creations. */
  observeRegistrations(onRegistered: (info: { id: string; origin: ContentOrigin; domain: string }) => void): () => void {
    return this.registry.subscribe((event) => {
      if (event.type === 'registered' && event.record.domain === 'towers' && event.record.kind === 'weapon') {
        onRegistered({ id: event.record.id, origin: event.record.origin, domain: event.record.domain });
      }
    });
  }
}

export const customTowerTracker = new CustomTowerTracker();
