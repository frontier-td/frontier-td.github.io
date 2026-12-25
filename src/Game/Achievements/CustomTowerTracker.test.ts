import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievementStatuses, applyLifetimeBatch, createEmptyLifetimeStats, normalizeLifetimeStats, type LifetimeBatch, type LifetimeStats } from '../../achievements';
import { ContentDiagnostics } from '../Content/ContentDiagnostics';
import { ContentRegistry } from '../Content/ContentRegistry';
import { CustomTowerTracker, towerOrigin } from './CustomTowerTracker';

function makeRegistry(): ContentRegistry {
  const diagnostics = new ContentDiagnostics();
  const registry = new ContentRegistry(diagnostics);
  const ctx = { origin: 'custom' as const, sourceId: 'custom:my-mod', modId: 'custom:my-mod' };
  const weapon = (id: string, name: string, family: string) => ({
    id,
    kind: 'weapon',
    name,
    family,
    techBand: 'Test · Band I',
    cost: 100,
    damage: 10,
    fireRate: 2,
    range: 6,
    projectileSpeed: 20,
    splash: 0,
    armorPen: 0.1,
    critChance: 0,
    critMult: 1.5,
    canHitAir: true,
    requiresLos: true,
    homing: false,
    color: '#ffffff',
    assets: {},
  });
  registry.register('towers', weapon('custom:frost-tower', 'Frost Tower', 'cryo'), ctx);
  registry.register('towers', weapon('custom:ember-tower', 'Ember Tower', 'flame'), ctx);
  registry.register('towers', weapon('custom:third-tower', 'Third Tower', 'kinetic'), ctx);
  registry.register('towers', weapon('community:shared-tower', 'Shared Tower', 'kinetic'), {
    origin: 'community',
    sourceId: 'community:shared',
    modId: 'community:shared',
  });
  registry.register('towers', weapon('core:autocannon', 'Autocannon', 'kinetic'), { origin: 'core', sourceId: 'core' });
  return registry;
}

function makeTracker(): { tracker: CustomTowerTracker; registry: ContentRegistry; stats: LifetimeStats; batches: LifetimeBatch[]; flush: () => void } {
  const registry = makeRegistry();
  const stats = createEmptyLifetimeStats();
  const batches: LifetimeBatch[] = [];
  const tracker = new CustomTowerTracker(registry, (batch) => {
    batches.push(batch);
    applyLifetimeBatch(stats, batch);
  });
  return { tracker, registry, stats, batches, flush: () => undefined };
}

function unlocked(stats: LifetimeStats, id: string): boolean {
  return achievementStatuses(stats).find((a) => a.id === id)?.unlocked ?? false;
}

describe('custom tower achievement tracking', () => {
  it('distinguishes creating a custom tower from installing community content', () => {
    const { tracker, registry, stats, batches } = makeTracker();
    expect(towerOrigin(registry, 'custom:frost-tower')).toBe('custom');
    expect(towerOrigin(registry, 'community:shared-tower')).toBe('community');
    expect(towerOrigin(registry, 'autocannon')).toBe('core');

    // Installing a community tower never counts as creating one.
    expect(tracker.handle({ action: 'created', towerId: 'community:shared-tower' })).toBeNull();
    expect(tracker.handle({ action: 'placed', towerId: 'community:shared-tower' })).toEqual({ communityTowersUsed: ['community:shared-tower'] });
    expect(unlocked(stats, 'first-custom-tower')).toBe(false);
    expect(unlocked(stats, 'custom-tower-placed')).toBe(false);
    expect(unlocked(stats, 'community-defender')).toBe(false);

    tracker.recordStudioCreations(['custom:frost-tower']);
    expect(batches[batches.length - 1]).toEqual({ customTowersCreated: ['custom:frost-tower'] });
    expect(stats.customTowersCreatedIds).toEqual(['custom:frost-tower']);
    expect(unlocked(stats, 'first-custom-tower')).toBe(true);
    expect(unlocked(stats, 'tower-architect')).toBe(false);
  });

  it('de-duplicates repeated registration/reload style events and counts unique towers', () => {
    const { tracker, stats } = makeTracker();
    tracker.recordStudioCreations(['custom:frost-tower']);
    tracker.recordStudioCreations(['custom:frost-tower']);
    tracker.handle({ action: 'created', towerId: 'custom:frost-tower' });
    expect(stats.customTowersCreatedIds).toEqual(['custom:frost-tower']);

    // Two more unique towers unlock Tower Architect; repeats do not.
    tracker.recordStudioCreations(['custom:ember-tower', 'custom:third-tower']);
    expect(stats.customTowersCreatedIds).toHaveLength(3);
    expect(unlocked(stats, 'tower-architect')).toBe(true);
    tracker.recordStudioCreations(['custom:frost-tower', 'custom:ember-tower']);
    expect(stats.customTowersCreatedIds).toHaveLength(3);
  });

  it('tracks placement, upgrades, kills and completed matches for custom towers', () => {
    const { tracker, stats } = makeTracker();
    expect(tracker.handle({ action: 'placed', towerId: 'custom:frost-tower' })).toEqual({ customTowersPlaced: ['custom:frost-tower'] });
    expect(tracker.handle({ action: 'placed', towerId: 'custom:frost-tower' })).toEqual({ customTowersPlaced: ['custom:frost-tower'] });
    expect(stats.customTowersPlacedIds).toEqual(['custom:frost-tower']);
    expect(unlocked(stats, 'custom-tower-placed')).toBe(true);

    // Core towers do not count towards custom or community achievements.
    expect(tracker.handle({ action: 'upgraded', towerId: 'core:autocannon' })).toBeNull();
    expect(tracker.handle({ action: 'kill', towerId: 'core:autocannon' })).toBeNull();
    expect(tracker.handle({ action: 'placed', towerId: 'core:autocannon' })).toBeNull();

    tracker.handle({ action: 'upgraded', towerId: 'custom:frost-tower' });
    expect(unlocked(stats, 'custom-tower-upgraded')).toBe(true);
    tracker.handle({ action: 'kill', towerId: 'custom:frost-tower' });
    tracker.handle({ action: 'kill', towerId: 'custom:frost-tower', count: 4 });
    expect(stats.customTowerKills).toBe(5);
    expect(unlocked(stats, 'custom-tower-kill')).toBe(true);

    tracker.handle({ action: 'match-completed', towerId: 'custom:frost-tower' });
    tracker.handle({ action: 'match-completed', towerId: 'custom:frost-tower' });
    expect(stats.customTowersMatchedIds).toEqual(['custom:frost-tower']);
    expect(unlocked(stats, 'custom-tower-match')).toBe(true);

    // Three different community towers unlock Community Defender.
    for (const id of ['community:shared-tower', 'community:ice-tower', 'community:storm-tower']) {
      tracker.handle({ action: 'placed', towerId: id, origin: 'community' });
    }
    expect(stats.communityTowersUsedIds).toHaveLength(3);
    expect(unlocked(stats, 'community-defender')).toBe(true);
  });

  it('normalises persisted custom tower fields and keeps achievement ids unique', () => {
    const normalized = normalizeLifetimeStats({
      customTowersCreatedIds: ['custom:a', 'custom:a', 42, '', 'x'.repeat(500)],
      customTowersPlacedIds: 'not-an-array',
      customTowerKills: -3,
      communityTowersUsedIds: ['community:b'],
    });
    expect(normalized.customTowersCreatedIds).toEqual(['custom:a', 'x'.repeat(160)]);
    expect(normalized.customTowersPlacedIds).toEqual([]);
    expect(normalized.customTowerKills).toBe(0);
    expect(normalized.communityTowersUsedIds).toEqual(['community:b']);

    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['first-custom-tower', 'custom-tower-placed', 'custom-tower-upgraded', 'custom-tower-kill', 'custom-tower-match', 'tower-architect', 'community-defender']) {
      expect(ids).toContain(id);
    }
  });

  it('observes registry lifecycle events without treating registration as creation', () => {
    const { tracker, stats } = makeTracker();
    const seen: Array<{ id: string; origin: string }> = [];
    const off = tracker.observeRegistrations((info) => seen.push({ id: info.id, origin: info.origin }));
    off();
    expect(seen).toEqual([]);
    expect(stats.customTowersCreatedIds).toEqual([]);
  });
});
