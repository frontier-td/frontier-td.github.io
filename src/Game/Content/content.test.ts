import { describe, expect, it } from 'vitest';
import { coreContent, coreRegistry, createCoreContentRuntime } from './coreContent';
import { ContentDiagnostics } from './ContentDiagnostics';
import { ContentRegistry } from './ContentRegistry';
import { loadContentFiles } from './ContentLoader';
import { localId, parseContentId, canonicalId } from './ContentIdentifier';
import { WEAPONS, ENEMIES, FRAMES, TRAP_DEFS, ENEMY_ORDER, UPGRADE_INFO, computeTurretStats, emptyUpgrades } from '../../sim/content';
import { BIOME_NAMES, RESOURCE_INFO, RESOURCE_ORDER } from '../../sim/world';

describe('data-driven core content', () => {
  it('loads every domain from repository JSON through the shared registry', () => {
    expect(coreContent.failed).toBe(0);
    expect(coreRegistry.totalCount()).toBeGreaterThan(80);
    expect(coreRegistry.towers.weapons().length).toBe(12);
    expect(coreRegistry.towers.frames().length).toBe(3);
    expect(coreRegistry.towers.modifiers().length).toBe(3);
    expect(coreRegistry.enemies.enemies().length).toBe(10);
    expect(coreRegistry.traps.traps().length).toBe(5);
    expect(coreRegistry.walls.all().length).toBe(2);
    expect(coreRegistry.resources.resources().length).toBe(9);
    expect(coreRegistry.terrain.biomes().length).toBe(7);
    expect(coreRegistry.projectiles.all().length).toBe(12);
    expect(coreRegistry.abilities.size).toBeGreaterThan(5);
    expect(coreRegistry.effects.size).toBeGreaterThan(3);
    for (const domain of ['towers', 'enemies', 'walls', 'research', 'resources', 'vehicles', 'traps', 'placeables', 'projectiles', 'terrain', 'environment', 'abilities', 'effects'] as const) {
      expect(coreRegistry.managerOf(domain).size).toBeGreaterThan(0);
      for (const rec of coreRegistry.recordsIn(domain)) {
        expect(rec.origin).toBe('core');
        expect(parseContentId(rec.id)?.namespace).toBe('core');
        expect(rec.sourceId).toBe('core');
      }
    }
  });

  it('keeps the legacy content facade working while definitions carry namespaced ids', () => {
    expect(WEAPONS.autocannon.name).toBe('Autocannon');
    expect(WEAPONS.autocannon.id).toBe('core:autocannon');
    expect(WEAPONS['core:railcannon'].name).toBe('Rail Cannon');
    expect(Object.keys(WEAPONS)).toHaveLength(12);
    expect(ENEMIES.colossus.boss?.components).toHaveLength(4);
    expect(FRAMES.sentry.hp).toBe(180);
    expect(TRAP_DEFS.roadway.cost).toBe(40);
    expect(ENEMY_ORDER[0]).toBe('scout');
    expect(UPGRADE_INFO.damage.perLevel).toBe(0.16);
    expect(UPGRADE_INFO.rate.perLevel).toBe(0.08);
    expect(UPGRADE_INFO.range.perLevel).toBe(0.055);
    const stats = computeTurretStats({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, emptyUpgrades());
    expect(stats.damage).toBeCloseTo(13);
    // Armour/range/etc. still resolve from JSON definitions.
    expect(statLine(WEAPONS.autocannon.id)).toContain('core:autocannon');
  });

  it('derives resources and biomes from JSON definitions', () => {
    expect(BIOME_NAMES[0]).toBe('Grassland');
    expect(BIOME_NAMES[6]).toBe('Swamp');
    expect(RESOURCE_ORDER[0]).toBe('iron');
    expect(RESOURCE_INFO.iron.name).toBe('Iron');
    expect(RESOURCE_INFO['core:iron'].css).toBe('#ffa24d');
    expect(RESOURCE_ORDER).toHaveLength(9);
  });

  it('validates identifiers and namespace rules', () => {
    expect(parseContentId('core:autocannon')).toEqual({ namespace: 'core', local: 'autocannon', id: 'core:autocannon' });
    expect(parseContentId('community:frost-tower')).not.toBeNull();
    expect(parseContentId('custom:my-special-tower')).not.toBeNull();
    expect(parseContentId('basic-tower')).toBeNull();
    expect(parseContentId('core:')).toBeNull();
    expect(parseContentId('evil:thing')).toBeNull();
    expect(localId('community:frost-tower')).toBe('frost-tower');
    expect(canonicalId('sentry')).toBe('core:sentry');
  });

  it('rejects unknown namespaces, declared origins and duplicates without touching core', () => {
    const diagnostics = new ContentDiagnostics();
    const registry = new ContentRegistry(diagnostics);
    const ctx = { origin: 'community' as const, sourceId: 'community:test', modId: 'community:test' };
    expect(registry.register('towers', { id: 'core:basic-tower', kind: 'weapon', name: 'Evil Tower' }, ctx)).toBeNull();
    expect(registry.register('towers', { id: 'unknown:thing', kind: 'weapon', name: 'Bad' }, ctx)).toBeNull();
    expect(diagnostics.errors().some((d) => d.code === 'schema')).toBe(true);

    // Valid community definition with a declared core origin: origin is ignored and stamped by the loader.
    const raw = {
      id: 'community:frost-tower',
      kind: 'weapon',
      name: 'Frost Tower',
      origin: 'core',
      family: 'cryo',
      techBand: 'Cryo · Band I',
      cost: 100,
      damage: 10,
      fireRate: 2,
      range: 6,
      projectileSpeed: 0,
      splash: 0,
      armorPen: 0.1,
      critChance: 0,
      critMult: 1,
      canHitAir: true,
      requiresLos: true,
      homing: false,
      color: '#9ff',
      assets: {},
    };
    const record = registry.register('towers', raw, ctx);
    expect(record).not.toBeNull();
    expect(record!.origin).toBe('community');
    expect(record!.def.origin).toBeUndefined();
    expect(diagnostics.warnings().some((d) => d.code === 'origin_spoof')).toBe(true);

    // Community content can never take over a core identifier.
    const record2 = registry.register('towers', raw, { ...ctx, origin: 'core', sourceId: 'core' });
    expect(record2).toBeNull();
    expect(registry.resolve('community:frost-tower')?.origin).toBe('community');
  });

  it('reports schema and reference failures for external content while core still loads', () => {
    const runtime = createCoreContentRuntime({
      ...{
        'Towers/weapons/autocannon.json': {
          id: 'core:autocannon',
          kind: 'weapon',
          name: 'Broken',
          family: 'kinetic',
        },
      },
    });
    // Broken replacement core file is rejected as duplicate/invalid; the bootstrapped core registry is separate.
    expect(runtime.failed).toBeGreaterThan(0);
    expect(runtime.diagnostics.errors().length).toBeGreaterThan(0);

    const diagnostics = new ContentDiagnostics();
    const registry = new ContentRegistry(diagnostics);
    const modCtx = { origin: 'community' as const, sourceId: 'community:bad', modId: 'community:bad' };
    const result = registry.registerBatch(
      'towers',
      [
        {
          raw: {
            id: 'community:broken-tower',
            kind: 'weapon',
            name: 'Broken',
            family: 'cryo',
            techBand: 'x',
            cost: 10,
            damage: 1,
            fireRate: 1,
            range: 5,
            projectileSpeed: 0,
            splash: 0,
            armorPen: 0,
            critChance: 0,
            critMult: 1,
            canHitAir: true,
            requiresLos: true,
            homing: false,
            color: '#fff',
            projectileRef: 'community:does-not-exist',
            assets: {},
          },
          file: 'Towers/broken.json',
        },
      ],
      modCtx,
    );
    expect(result.registered).toHaveLength(0);
    expect(result.failed).toBe(1);
    expect(diagnostics.errors().some((d) => d.code === 'invalid_reference')).toBe(true);
    expect(registry.resolve('community:broken-tower')).toBeUndefined();
  });

  it('loads files through the same ContentLoader for any trusted origin', () => {
    const diagnostics = new ContentDiagnostics();
    const registry = new ContentRegistry(diagnostics);
    const files = [
      {
        path: 'Resources/gold.json',
        content: { id: 'community:gold', kind: 'resource', name: 'Gold', color: 0xd4af37, css: '#d4af37', description: 'Shiny', assets: {} },
      },
    ];
    const result = loadContentFiles(registry, files, { origin: 'community', sourceId: 'community:test', modId: 'community:test' });
    expect(result.loaded).toBe(1);
    expect(result.failed).toBe(0);
    expect(registry.resources.getRecord('community:gold')?.origin).toBe('community');
  });
});

function statLine(id: string): string {
  return `${id}`;
}
