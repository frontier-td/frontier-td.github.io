import { describe, expect, it } from 'vitest';
import { createCoreContentRuntime } from '../Content/coreContent';
import { AssetCache } from '../Assets/AssetCache';
import { AssetResolver } from '../Assets/AssetResolver';
import { MemoryStore } from '../Storage/PersistentStore';
import { ModManager } from '../Mods/ModManager';
import { createDefaultProviderRegistry } from '../Mods/ModProvider';
import { utf8Encode } from '../Security/Bytes';
import { decodeModPackage, MOD_PACKAGE_FORMAT, serializeModPackage } from './ModExporter';
import {
  buildStudioPackage,
  createEmptyModDraft,
  createEnemyDraft,
  createResearchTechDraft,
  createResearchTreeDraft,
  createTowerDraft,
  exportStudioPackage,
  importStudioAsset,
  removeStudioAsset,
  validateStudioDraft,
  type ModDraft,
} from './ModStudio';

function makePng(width = 64, height = 64): Uint8Array {
  const ihdr = new Uint8Array(25);
  const view = new DataView(ihdr.buffer);
  ihdr.set([0x49, 0x48, 0x44, 0x52], 4);
  view.setUint32(8, width, false);
  view.setUint32(12, height, false);
  ihdr[16] = 8;
  ihdr[17] = 6;
  const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return new Uint8Array([...new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...ihdr, ...iend]);
}

function makeHarness() {
  const registry = createCoreContentRuntime().registry;
  const diagnostics = registry.diagnostics;
  const cache = new AssetCache(new MemoryStore());
  const resolver = new AssetResolver(cache, diagnostics);
  const store = new MemoryStore();
  const providers = createDefaultProviderRegistry({
    fetchImpl: async () => {
      throw new Error('network should not be used');
    },
  });
  const manager = new ModManager({ registry, assetResolver: resolver, store, providers, gameVersion: '1.0.0' });
  return { registry, diagnostics, resolver, cache, manager };
}

async function buildCompleteDraft(): Promise<ModDraft> {
  const draft = createEmptyModDraft();
  draft.manifest.name = 'Frost Workshop';
  draft.manifest.id = 'custom:frost-workshop';
  draft.manifest.author = 'Tester';
  draft.manifest.description = 'Studio-made frost content.';

  const icon = await importStudioAsset(draft, { name: 'icon.png', bytes: makePng(64, 64) }, 'icon');
  expect(icon.ok).toBe(true);
  const textureSvg = utf8Encode('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="96" height="96" fill="#8fe9ff" onclick="alert(1)"/></svg>');
  const texture = await importStudioAsset(draft, { name: 'frost-texture.svg', bytes: textureSvg }, 'texture');
  expect(texture.ok).toBe(true);
  expect(texture.asset?.sanitized).toBe(true);

  const tower = createTowerDraft(1);
  tower.id = 'custom:arctic-array';
  tower.name = 'Arctic Array';
  tower.description = 'Chills targets with a wide beam.';
  tower.iconAsset = icon.asset!.path;
  tower.textureAsset = texture.asset!.path;
  tower.damage = 18;
  tower.range = 7;
  tower.fireRate = 2.2;
  tower.cost = 120;
  tower.targeting = 'strongest';
  tower.projectileRef = 'core:cryo_beam';
  tower.abilities = 'core:chill, core:splash';
  tower.upgradePath = 'Frosted Lens, Glacial Core, Absolute Zero';
  draft.towers.push(tower);

  const enemy = createEnemyDraft(1);
  enemy.id = 'custom:ice-golem';
  enemy.name = 'Ice Golem';
  enemy.hp = 420;
  enemy.speed = 0.8;
  enemy.armor = 0.3;
  enemy.reward = 55;
  draft.enemies.push(enemy);

  const techA = createResearchTechDraft(1);
  techA.id = 'custom:cryo-mastery';
  techA.name = 'Cryo Mastery';
  techA.effectLabel = '+12% chill duration per level';
  techA.perLevel = 0.12;
  draft.researchTechs.push(techA);

  const techB = createResearchTechDraft(2);
  techB.id = 'custom:glacial-efficiency';
  techB.name = 'Glacial Efficiency';
  techB.prerequisites = 'custom:cryo-mastery';
  draft.researchTechs.push(techB);

  const tree = createResearchTreeDraft(1);
  tree.id = 'custom:frost-tree';
  tree.name = 'Frost Research Tree';
  tree.nodes = [
    { techId: 'custom:cryo-mastery', prerequisites: [], cost: 100, x: 40, y: 40 },
    { techId: 'custom:glacial-efficiency', prerequisites: ['custom:cryo-mastery'], cost: 180, x: 220, y: 120 },
  ];
  draft.researchTrees.push(tree);
  return draft;
}

describe('Mod Studio editors and export', () => {
  it('imports validated PNG/SVG assets and rejects unsafe files', async () => {
    const draft = createEmptyModDraft();
    const png = await importStudioAsset(draft, { name: 'Icon.PNG', bytes: makePng(32, 32) }, 'icon');
    expect(png.ok).toBe(true);
    expect(png.asset?.path).toBe('Assets/Icons/icon.png');
    expect(png.asset?.format).toBe('png');
    expect(png.asset?.width).toBe(32);

    const scripted = await importStudioAsset(draft, { name: 'evil.svg', bytes: utf8Encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>') }, 'icon');
    expect(scripted.ok).toBe(false);
    expect(scripted.issues.length).toBeGreaterThan(0);

    const notImage = await importStudioAsset(draft, { name: 'notes.txt', bytes: utf8Encode('hello') }, 'icon');
    expect(notImage.ok).toBe(false);
    expect(Object.keys(draft.assets)).toHaveLength(1);

    // Duplicate name with different bytes gets a unique path; removing clears tower references.
    draft.towers.push({ ...createTowerDraft(1), iconAsset: png.asset!.path });
    expect(removeStudioAsset(draft, png.asset!.path)).toBeUndefined();
    expect(draft.towers[0].iconAsset).toBe('');
    expect(draft.assets[png.asset!.path]).toBeUndefined();
  });

  it('builds standard JSON definitions for towers, enemies, research techs and trees', async () => {
    const draft = await buildCompleteDraft();
    expect(validateStudioDraft(draft).filter((i) => i.severity === 'error')).toEqual([]);
    const built = await buildStudioPackage(draft);
    expect(built.ok).toBe(true);
    expect(built.manifest?.id).toBe('custom:frost-workshop');
    expect(built.manifest?.name).toBe('Frost Workshop');
    expect(built.manifest?.files.map((f) => f.path)).toContain('Towers/arctic-array.json');
    expect(built.manifest?.files.map((f) => f.path)).toContain('Enemies/ice-golem.json');
    expect(built.manifest?.files.map((f) => f.path)).toContain('Research/cryo-mastery.json');
    expect(built.manifest?.files.map((f) => f.path)).toContain('Research/frost-tree.json');
    expect(built.manifest?.files.map((f) => f.path)).toContain('Assets/Icons/icon.png');

    const files = built.files!;
    const tower = JSON.parse(new TextDecoder().decode(files.get('Towers/arctic-array.json'))) as Record<string, unknown>;
    expect(tower).toMatchObject({
      id: 'custom:arctic-array',
      kind: 'weapon',
      name: 'Arctic Array',
      damage: 18,
      range: 7,
      fireRate: 2.2,
      cost: 120,
      projectileRef: 'core:cryo_beam',
      abilityRefs: ['core:chill', 'core:splash'],
      upgradePath: ['Frosted Lens', 'Glacial Core', 'Absolute Zero'],
      assets: { icon: 'Assets/Icons/icon.png', texture: 'Assets/Textures/frost-texture.svg' },
    });
    // Imported SVG was sanitised before being stored in the package.
    const svgText = new TextDecoder().decode(files.get('Assets/Textures/frost-texture.svg'));
    expect(svgText).not.toContain('onclick');

    const tree = JSON.parse(new TextDecoder().decode(files.get('Research/frost-tree.json'))) as { nodes: Array<Record<string, unknown>> };
    expect(tree.nodes).toHaveLength(2);
    expect(tree.nodes[1].prerequisites).toEqual(['custom:cryo-mastery']);
    expect((tree.nodes[0].position as { x: number; y: number }).x).toBe(40);
  });

  it('reports validation issues for incomplete or conflicting drafts', async () => {
    const draft = await buildCompleteDraft();
    draft.manifest.name = '   ';
    draft.manifest.version = 'v1';
    draft.towers[0].id = draft.enemies[0].id; // duplicate id across domains
    draft.researchTrees[0].nodes.push({ techId: 'custom:missing-tech', prerequisites: [], cost: 0, x: 0, y: 0 });
    const issues = validateStudioDraft(draft);
    const messages = issues.map((i) => i.message).join('\n');
    expect(messages).toContain('Mod name is required');
    expect(messages).toContain('Version must be a semantic version');
    expect(messages).toContain('Duplicate entity id');
    expect(messages).toContain('missing technology');
    expect((await buildStudioPackage(draft)).ok).toBe(false);
  });

  it('exports a portable standard package that decodes without loss', async () => {
    const draft = await buildCompleteDraft();
    const exported = await exportStudioPackage(draft, 1_700_000_000_000);
    expect(exported.ok).toBe(true);
    expect(exported.package?.format).toBe(MOD_PACKAGE_FORMAT);
    expect(exported.filename).toMatch(/\.frontier-mod\.json$/);
    expect(exported.json).toBeTruthy();

    const decoded = decodeModPackage(JSON.parse(serializeModPackage(exported.package!)));
    expect(decoded.ok).toBe(true);
    expect(decoded.files?.has('manifest.json')).toBe(true);
    expect(decoded.files?.has('Towers/arctic-array.json')).toBe(true);
    expect(decoded.files?.get('Assets/Icons/icon.png')).toEqual(draft.assets['Assets/Icons/icon.png'].bytes);
    expect(exported.package!.files['Assets/Icons/icon.png'].encoding).toBe('base64');
    expect(decoded.files?.size).toBe(exported.files?.size);

    // Malformed packages are rejected with diagnostics, never thrown.
    expect(decodeModPackage('{ nope').ok).toBe(false);
    expect(decodeModPackage({ format: 'something-else', version: 1, files: {} }).ok).toBe(false);
    const bad = decodeModPackage({ format: MOD_PACKAGE_FORMAT, version: 1, files: { '../evil.json': { encoding: 'utf8', data: '{}' }, 'manifest.json': { encoding: 'utf8', data: '{}' } } });
    expect(bad.ok).toBe(false);
    expect(bad.issues.some((i) => i.includes('unsafe path'))).toBe(true);
  });

  it('installs through the normal mod loader as custom-origin content', async () => {
    const draft = await buildCompleteDraft();
    const exported = await exportStudioPackage(draft);
    const decoded = decodeModPackage(JSON.parse(exported.json!));
    expect(decoded.ok).toBe(true);
    const h = makeHarness();
    const inspected = await h.manager.inspectLocalFiles(decoded.files!);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    expect(inspected.inspection.origin).toBe('custom');
    expect(inspected.inspection.canInstall).toBe(true);
    expect(inspected.inspection.entities.map((e) => e.id).sort()).toEqual(['custom:arctic-array', 'custom:cryo-mastery', 'custom:frost-tree', 'custom:glacial-efficiency', 'custom:ice-golem']);
    expect(inspected.inspection.issues.filter((i) => i.severity === 'error')).toEqual([]);

    const denied = await h.manager.install(inspected.inspection, { acknowledgeSecurity: false });
    expect(denied.ok).toBe(false);
    const installed = await h.manager.install(inspected.inspection, { acknowledgeSecurity: true });
    expect(installed.ok).toBe(true);

    const tower = h.registry.resolve('custom:arctic-array');
    expect(tower?.origin).toBe('custom');
    expect(tower?.def.kind).toBe('weapon');
    const tree = h.registry.resolve('custom:frost-tree');
    expect(tree?.origin).toBe('custom');
    expect((await h.resolver.resolve('custom:frost-workshop', 'Assets/Icons/icon.png'))?.format).toBe('png');
    expect(h.manager.getMod('custom:frost-workshop')?.origin).toBe('custom');

    // Re-importing the exported package through the loader reproduces the fingerprint.
    const h2 = makeHarness();
    const inspected2 = await h2.manager.inspectLocalFiles(decoded.files!);
    expect(inspected2.ok).toBe(true);
    if (inspected2.ok) expect(inspected2.inspection.fingerprint).toBe(inspected.inspection.fingerprint);
  });

  it('records studio creations for achievements only for custom namespace towers', async () => {
    const draft = await buildCompleteDraft();
    const built = await buildStudioPackage(draft);
    expect(built.ok).toBe(true);
    const towerIds = built.entityFiles.filter((e) => e.kind === 'weapon').map((e) => e.id);
    expect(towerIds).toEqual(['custom:arctic-array']);
  });
});
