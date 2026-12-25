import { describe, expect, it } from 'vitest';
import { createCoreContentRuntime } from '../Content/coreContent';
import { validateEntityDefinition } from '../Content/schemas';
import { AssetCache } from '../Assets/AssetCache';
import { AssetResolver } from '../Assets/AssetResolver';
import { MemoryStore } from '../Storage/PersistentStore';
import { ModManager } from '../Mods/ModManager';
import { createDefaultProviderRegistry } from '../Mods/ModProvider';
import { decodeModPackage } from '../ModStudio/ModExporter';
import {
  createEmptyModDraft,
  createResearchStageDraft,
  exportStudioPackage,
  importStudioAsset,
  validateStudioDraft,
} from '../ModStudio/ModStudio';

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
  return { registry, diagnostics, manager };
}

describe('mod research stages', () => {
  it('validates mandatory icons and supported declarative effects', () => {
    const base = {
      id: 'community:test-stage',
      kind: 'stage',
      name: 'Test Stage',
      description: 'A stage',
      category: 'towers',
      cost: 1,
      effects: [{ type: 'damage', domain: 'towers', value: 5, unit: 'percent' }],
    };
    const missingIcon = validateEntityDefinition('research', base, 'community');
    expect(missingIcon.ok).toBe(false);
    expect(missingIcon.issues.some((i) => i.path === 'icon')).toBe(true);
    const badEffect = validateEntityDefinition('research', { ...base, icon: 'flask', effects: [{ type: 'hack', domain: 'towers', value: 5 }] }, 'community');
    expect(badEffect.ok).toBe(false);
    const valid = validateEntityDefinition('research', { ...base, icon: 'flask' }, 'community');
    expect(valid.ok).toBe(true);
    // A mod cannot declare core origin / namespace.
    expect(validateEntityDefinition('research', { ...base, id: 'core:hacked', icon: 'flask' }, 'community').ok).toBe(false);
    const spoof = validateEntityDefinition('research', { ...base, icon: 'flask', origin: 'core' }, 'community');
    expect(spoof.ok).toBe(true);
    expect(spoof.declaredOriginIgnored).toBe(true);
    expect(spoof.value && 'origin' in spoof.value).toBe(false);
  });

  it('detects circular prerequisites in Mod Studio drafts', () => {
    const draft = createEmptyModDraft();
    const a = createResearchStageDraft(1);
    a.id = 'custom:stage-a';
    a.prerequisites = ['custom:stage-b'];
    const b = createResearchStageDraft(2);
    b.id = 'custom:stage-b';
    b.prerequisites = ['custom:stage-a'];
    draft.researchStages.push(a, b);
    const issues = validateStudioDraft(draft);
    expect(issues.some((i) => i.severity === 'error' && /circular research prerequisites/i.test(i.message))).toBe(true);
  });

  it('exports a research stage with its icon and installs through the normal loader as custom research', async () => {
    const draft = createEmptyModDraft();
    draft.manifest.id = 'custom:research-lab';
    draft.manifest.name = 'Research Lab';
    const icon = await importStudioAsset(draft, { name: 'stage-icon.png', bytes: makePng(64, 64) }, 'icon');
    expect(icon.ok).toBe(true);
    const stage = createResearchStageDraft(1);
    stage.id = 'custom:crystal-logistics';
    stage.name = 'Crystal Logistics';
    stage.category = 'resources';
    stage.cost = 2;
    stage.iconAsset = icon.asset!.path;
    stage.prerequisites = ['core:field-refining'];
    stage.effects = [
      { type: 'yield', domain: 'resources', target: '', value: 12, unit: 'percent' },
      { type: 'damage', domain: 'towers', target: 'core:autocannon', value: 6, unit: 'percent' },
    ];
    stage.preferredDirection = 0.5;
    draft.researchStages.push(stage);
    expect(validateStudioDraft(draft).filter((i) => i.severity === 'error')).toEqual([]);

    const exported = await exportStudioPackage(draft);
    expect(exported.ok).toBe(true);
    expect(exported.manifest?.files.map((f) => f.path)).toContain('Research/crystal-logistics.json');
    expect(exported.manifest?.files.map((f) => f.path)).toContain('Assets/Icons/stage-icon.png');
    const decoded = decodeModPackage(JSON.parse(exported.json!));
    expect(decoded.ok).toBe(true);
    const h = makeHarness();
    const inspected = await h.manager.inspectLocalFiles(decoded.files!);
    expect(inspected.ok).toBe(true);
    if (!inspected.ok) return;
    expect(inspected.inspection.entities.map((e) => e.id)).toContain('custom:crystal-logistics');
    const installed = await h.manager.install(inspected.inspection, { acknowledgeSecurity: true });
    expect(installed.ok).toBe(true);
    const record = h.registry.research.getRecord('custom:crystal-logistics');
    expect(record?.origin).toBe('custom');
    expect(record?.kind).toBe('stage');
    expect(record?.def).toMatchObject({ icon: 'Assets/Icons/stage-icon.png', cost: 2, category: 'resources', prerequisites: ['core:field-refining'] });
    expect((await h.manager.assetResolver.resolve('custom:research-lab', 'Assets/Icons/stage-icon.png'))?.format).toBe('png');
  });
});
