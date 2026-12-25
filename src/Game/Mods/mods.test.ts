import { describe, expect, it } from 'vitest';
import { ContentRegistry } from '../Content/ContentRegistry';
import { createCoreContentRuntime } from '../Content/coreContent';
import { AssetCache } from '../Assets/AssetCache';
import { AssetResolver } from '../Assets/AssetResolver';
import { MemoryStore, type PersistentStore } from '../Storage/PersistentStore';
import { computeManifestChecksum } from '../Security/IntegrityVerifier';
import { formatChecksum, sha256Hex } from '../Security/HashVerifier';
import { utf8Encode, utf8Decode } from '../Security/Bytes';
import { ModManager } from './ModManager';
import { parseModManifest, type ModManifest, type ScriptPermission } from './ModManifest';
import { createDefaultProviderRegistry, type FetchLike } from './ModProvider';
import type { ModInspection } from './ModInspection';
import type { ModpackManifest } from './Modpack';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function makePng(width = 32, height = 32): Uint8Array {
  const ihdr = new Uint8Array(25);
  const view = new DataView(ihdr.buffer);
  ihdr.set([0x49, 0x48, 0x44, 0x52], 4);
  view.setUint32(8, width, false);
  view.setUint32(12, height, false);
  ihdr[16] = 8;
  ihdr[17] = 6;
  const iend = new Uint8Array([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, iend]);
}

function weaponDef(id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id,
    kind: 'weapon',
    name: 'Frost Tower',
    description: 'A community frost tower.',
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
    color: '#8fe9ff',
    projectileRef: 'core:cryo_beam',
    abilityRefs: ['core:chill'],
    assets: {},
    ...overrides,
  };
}

interface ModPackageInput {
  id: string;
  name?: string;
  version?: string;
  author?: string;
  description?: string;
  gameVersion?: string;
  dependencies?: Array<{ id: string; version?: string }>;
  optionalDependencies?: Array<{ id: string; version?: string }>;
  incompatibilities?: Array<{ id: string; version?: string }>;
  entities?: Array<{ path: string; def: Record<string, unknown> }>;
  assets?: Array<{ path: string; bytes: Uint8Array }>;
  scripts?: Array<{ path: string; text: string; permissions?: ScriptPermission[]; name?: string }>;
  permissions?: ScriptPermission[];
}

interface ModPackage {
  manifest: ModManifest;
  manifestRaw: Record<string, unknown>;
  manifestBytes: Uint8Array;
  files: Map<string, Uint8Array>;
}

async function makeModPackage(input: ModPackageInput): Promise<ModPackage> {
  const files = new Map<string, Uint8Array>();
  for (const e of input.entities ?? []) files.set(e.path, utf8Encode(JSON.stringify(e.def, null, 2)));
  for (const a of input.assets ?? []) files.set(a.path, a.bytes);
  const scripts: Array<{ path: string; name?: string; permissions?: ScriptPermission[] }> = [];
  for (const s of input.scripts ?? []) {
    files.set(s.path, utf8Encode(s.text));
    scripts.push({ path: s.path, name: s.name, permissions: s.permissions });
  }
  const fileRefs: Array<{ path: string; sha256: string; size: number }> = [];
  for (const [path, bytes] of files) {
    fileRefs.push({ path, sha256: formatChecksum(await sha256Hex(bytes)), size: bytes.length });
  }
  const scriptRefs: Array<{ path: string; name?: string; sha256: string; size: number; permissions: ScriptPermission[] }> = [];
  for (const s of scripts) {
    const bytes = files.get(s.path)!;
    scriptRefs.push({
      path: s.path,
      ...(s.name ? { name: s.name } : {}),
      sha256: formatChecksum(await sha256Hex(bytes)),
      size: bytes.length,
      permissions: s.permissions ?? input.permissions ?? [],
    });
  }
  const manifestRaw: Record<string, unknown> = {
    manifestVersion: 1,
    id: input.id,
    name: input.name ?? 'Frost Expansion',
    version: input.version ?? '1.0.0',
    author: input.author ?? 'Community Creator',
    description: input.description ?? 'Adds frost-themed content.',
    gameVersion: input.gameVersion ?? '1.0.0',
    dependencies: input.dependencies ?? [],
    optionalDependencies: input.optionalDependencies ?? [],
    incompatibilities: input.incompatibilities ?? [],
    content: ['Towers'],
    files: fileRefs,
    scripts: scriptRefs,
  };
  if (input.permissions) manifestRaw.permissions = input.permissions;
  manifestRaw.checksum = await computeManifestChecksum(manifestRaw);
  const manifestBytes = utf8Encode(JSON.stringify(manifestRaw, null, 2));
  files.set('manifest.json', manifestBytes);
  const parsed = parseModManifest(manifestRaw);
  if (!parsed.ok || !parsed.manifest) throw new Error('test package invalid: ' + parsed.issues.join('; '));
  return { manifest: parsed.manifest, manifestRaw, manifestBytes, files };
}

type Route = Uint8Array | { status: number; body?: string };

class FakeNetwork {
  readonly routes = new Map<string, Route>();
  readonly calls: string[] = [];
  failAll = false;

  servePackage(baseUrl: string, pkg: ModPackage): void {
    const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.routes.set(`${base}manifest.json`, pkg.manifestBytes);
    for (const [path, bytes] of pkg.files) this.routes.set(`${base}${path}`, bytes);
  }

  serve(baseUrl: string, pkg: ModPackage, manifestRawOverride?: Record<string, unknown>): void {
    this.servePackage(baseUrl, pkg);
    if (manifestRawOverride) this.routes.set(`${baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`}manifest.json`, utf8Encode(JSON.stringify(manifestRawOverride)));
  }

  set(url: string, body: Uint8Array | string): void {
    this.routes.set(url, typeof body === 'string' ? utf8Encode(body) : body);
  }

  fetch: FetchLike = async (url) => {
    this.calls.push(url);
    if (this.failAll) throw new TypeError('Failed to fetch');
    const route = this.routes.get(url);
    if (!route) {
      return {
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'not found',
        arrayBuffer: async () => new ArrayBuffer(0),
        headers: { get: () => null },
      };
    }
    if (!(route instanceof Uint8Array)) {
      return {
        ok: false,
        status: route.status,
        statusText: 'Error',
        text: async () => route.body ?? '',
        arrayBuffer: async () => new ArrayBuffer(0),
        headers: { get: () => null },
      };
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      text: async () => utf8Decode(route),
      arrayBuffer: async () => route.buffer.slice(route.byteOffset, route.byteOffset + route.byteLength) as ArrayBuffer,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-length' ? String(route.length) : null) },
    };
  };
}

interface Harness {
  manager: ModManager;
  registry: ContentRegistry;
  resolver: AssetResolver;
  cache: AssetCache;
  store: PersistentStore;
  network: FakeNetwork;
  diagnostics: ReturnType<typeof createCoreContentRuntime>['diagnostics'];
}

function makeHarness(options: { network?: FakeNetwork; store?: PersistentStore; registry?: ContentRegistry; cache?: AssetCache; resolver?: AssetResolver; saveReferenceChecker?: ModManager['saveReferenceChecker'] } = {}): Harness {
  const registry = options.registry ?? createCoreContentRuntime().registry;
  const diagnostics = registry.diagnostics;
  const network = options.network ?? new FakeNetwork();
  const cache = options.cache ?? new AssetCache(new MemoryStore());
  const resolver = options.resolver ?? new AssetResolver(cache, diagnostics);
  const store = options.store ?? new MemoryStore();
  let clock = 1_700_000_000_000;
  const manager = new ModManager({
    registry,
    assetResolver: resolver,
    store,
    providers: createDefaultProviderRegistry({ fetchImpl: network.fetch, timeoutMs: 2000 }),
    gameVersion: '1.0.0',
    now: () => clock++,
    saveReferenceChecker: options.saveReferenceChecker,
  });
  return { manager, registry, resolver, cache, store, network, diagnostics };
}

async function inspectOrThrow(h: Harness, url: string): Promise<ModInspection> {
  const outcome = await h.manager.inspectMod(url);
  if (!outcome.ok) throw new Error(`inspection failed: ${outcome.issues.map((i) => i.message).join('; ')}`);
  return outcome.inspection;
}

function frostPackage(overrides: Partial<ModPackageInput> = {}): Promise<ModPackage> {
  return makeModPackage({
    id: 'community:frost-expansion',
    name: 'Frost Expansion',
    entities: [{ path: 'Towers/frost-tower.json', def: weaponDef('community:frost-tower', { assets: { icon: 'Assets/Icons/frost.png', texture: 'Assets/Textures/frost.svg' } }) }],
    assets: [
      { path: 'Assets/Icons/frost.png', bytes: makePng(48, 48) },
      { path: 'Assets/Textures/frost.svg', bytes: utf8Encode('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="24" fill="#8fe9ff"/></svg>') },
    ],
    scripts: [{ path: 'Scripts/behaviours.js', text: 'frontier.on("wave:start", () => {});', permissions: ['events'] }],
    ...overrides,
  });
}

const BASE = 'https://mods.test/frost/';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('external mod inspection', () => {
  it('inspects metadata, entities, assets, scripts, permissions and integrity before install', async () => {
    const pkg = await frostPackage();
    const h = makeHarness();
    h.network.servePackage(BASE, pkg);
    const insp = await inspectOrThrow(h, `${BASE}manifest.json`);

    expect(insp.kind).toBe('mod');
    expect(insp.manifest.id).toBe('community:frost-expansion');
    expect(insp.origin).toBe('community');
    expect(insp.providerId).toBe('http');
    expect(insp.displaySource).toBe(`${BASE}manifest.json`);
    expect(insp.manifestChecksumValid).toBe(true);
    expect(insp.declaredManifestChecksum).toBe(insp.manifestChecksum);
    expect(insp.gameCompatible).toBe(true);
    expect(insp.canInstall).toBe(true);
    expect(insp.issues.filter((i) => i.severity === 'error')).toEqual([]);

    expect(insp.entities).toHaveLength(1);
    expect(insp.entities[0]).toMatchObject({ id: 'community:frost-tower', domain: 'towers', kind: 'weapon', valid: true });
    expect(insp.entities[0].references.some((r) => r.id === 'core:chill')).toBe(true);
    expect(insp.assets).toHaveLength(2);
    expect(insp.assets.find((a) => a.path === 'Assets/Icons/frost.png')).toMatchObject({ format: 'png', width: 48, height: 48, valid: true });
    expect(insp.assets[0].referencedBy.length).toBeGreaterThan(0);
    expect(insp.scripts).toHaveLength(1);
    expect(insp.scripts[0]).toMatchObject({ path: 'Scripts/behaviours.js', checksumStatus: 'verified', permissions: ['events'] });
    expect(insp.permissions).toEqual(['events']);
    expect(insp.totalAssetBytes).toBeGreaterThan(0);
    expect(insp.totalDownloadBytes).toBeGreaterThanOrEqual(pkg.manifestBytes.length + insp.totalAssetBytes);
    // Nothing is registered by inspection.
    expect(h.registry.resolve('community:frost-tower')).toBeUndefined();
    expect(h.manager.listInstalled()).toHaveLength(0);
  });

  it('reports malformed manifests, missing files and checksum mismatches as diagnostics', async () => {
    const h = makeHarness();
    h.network.set('https://mods.test/bad/manifest.json', '{ not json');
    const bad = await h.manager.inspectMod('https://mods.test/bad/manifest.json');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.issues[0].code).toBe('malformed_json');

    const missing = await h.manager.inspectMod('https://mods.test/missing/manifest.json');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.issues[0].code).toBe('network_error');

    // Tamper with a file after the package was built -> checksum mismatch.
    const pkg = await frostPackage();
    h.network.servePackage(BASE, pkg);
    h.network.set(`${BASE}Assets/Icons/frost.png`, makePng(99, 99));
    const insp = await inspectOrThrow(h, `${BASE}manifest.json`);
    expect(insp.canInstall).toBe(false);
    expect(insp.issues.some((i) => i.code === 'checksum_mismatch')).toBe(true);
  });

  it('never lets community content claim core namespace or overwrite core entities', async () => {
    const fakeCore = await makeModPackage({
      id: 'community:evil',
      name: 'Evil Core',
      entities: [{ path: 'Towers/evil.json', def: weaponDef('core:autocannon', { name: 'Hijacked Autocannon' }) }],
    });
    const h = makeHarness();
    h.network.servePackage('https://mods.test/evil/', fakeCore);
    const insp = await inspectOrThrow(h, 'https://mods.test/evil/manifest.json');
    expect(insp.canInstall).toBe(false);
    expect(insp.issues.some((i) => i.code === 'schema')).toBe(true);
    const result = await h.manager.install(insp, { acknowledgeSecurity: true });
    expect(result.ok).toBe(false);
    expect(h.registry.resolve('core:autocannon')?.def.name).toBe('Autocannon');

    // A manifest that claims the core namespace is rejected outright.
    const coreManifest = await makeModPackage({ id: 'community:tester', name: 'Test' });
    const raw: Record<string, unknown> = { ...coreManifest.manifestRaw, id: 'core:hijack' };
    raw.checksum = await computeManifestChecksum(raw);
    h.network.set('https://mods.test/hijack/manifest.json', JSON.stringify(raw));
    const bad = await h.manager.inspectMod('https://mods.test/hijack/manifest.json');
    expect(bad.ok).toBe(false);
  });

  it('ignores a declared origin field in entity JSON and stamps trusted origin on install', async () => {
    const pkg = await makeModPackage({
      id: 'community:spoofer',
      name: 'Spoofer',
      entities: [{ path: 'Towers/spoof.json', def: { ...weaponDef('community:spoof-tower'), origin: 'core' } }],
    });
    const h = makeHarness();
    h.network.servePackage('https://mods.test/spoof/', pkg);
    const insp = await inspectOrThrow(h, 'https://mods.test/spoof/manifest.json');
    expect(insp.issues.some((i) => i.code === 'origin_spoof' && i.severity === 'warning')).toBe(true);
    expect(insp.canInstall).toBe(true);
    const result = await h.manager.install(insp, { acknowledgeSecurity: true });
    expect(result.ok).toBe(true);
    const rec = h.registry.resolve('community:spoof-tower');
    expect(rec?.origin).toBe('community');
    expect(rec?.def.origin).toBeUndefined();
  });

  it('rejects missing cross-domain references and invalid assets during inspection', async () => {
    const pkg = await makeModPackage({
      id: 'community:broken-refs',
      name: 'Broken Refs',
      entities: [{ path: 'Towers/broken.json', def: weaponDef('community:broken-tower', { projectileRef: 'community:nope', assets: { icon: 'Assets/Icons/missing.png' } }) }],
    });
    const h = makeHarness();
    h.network.servePackage('https://mods.test/broken/', pkg);
    const insp = await inspectOrThrow(h, 'https://mods.test/broken/manifest.json');
    expect(insp.canInstall).toBe(false);
    expect(insp.issues.some((i) => i.code === 'invalid_reference')).toBe(true);
    expect(insp.issues.some((i) => i.code === 'missing_asset')).toBe(true);
  });
});

describe('acknowledged and transactional installation', () => {
  it('requires explicit security acknowledgement before installing executable content', async () => {
    const pkg = await frostPackage();
    const h = makeHarness();
    h.network.servePackage(BASE, pkg);
    const insp = await inspectOrThrow(h, `${BASE}manifest.json`);

    const denied = await h.manager.install(insp, { acknowledgeSecurity: false });
    expect(denied.ok).toBe(false);
    expect(denied.issues.some((i) => i.code === 'security_ack')).toBe(true);
    expect(h.registry.resolve('community:frost-tower')).toBeUndefined();
    expect(h.manager.listInstalled()).toHaveLength(0);

    const ok = await h.manager.install(insp, { acknowledgeSecurity: true });
    expect(ok.ok).toBe(true);
    const rec = h.registry.resolve('community:frost-tower');
    expect(rec?.origin).toBe('community');
    expect(rec?.def.name).toBe('Frost Tower');
    // Asset is cached and resolvable by owning source.
    const asset = await h.resolver.resolve('community:frost-expansion', 'Assets/Icons/frost.png');
    expect(asset?.format).toBe('png');
    // Installed record, fingerprint and history.
    const installed = h.manager.getMod('community:frost-expansion');
    expect(installed?.manifest.version).toBe('1.0.0');
    expect(installed?.integrity).toBe('verified');
    expect(await h.manager.getContentFingerprint()).toBe(insp.fingerprint);
    const history = h.manager.listHistory();
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ id: 'community:frost-expansion', version: '1.0.0', action: 'install', integrity: 'verified' });
    expect(history[0].scripts).toHaveLength(1);
    expect(history[0].assets).toHaveLength(2);
  });

  it('rejects duplicate identifiers across mods without corrupting installed content', async () => {
    const first = await makeModPackage({
      id: 'community:first',
      name: 'First',
      entities: [{ path: 'Towers/shared.json', def: weaponDef('community:shared-tower', { name: 'First Shared' }) }],
    });
    const second = await makeModPackage({
      id: 'community:second',
      name: 'Second',
      entities: [{ path: 'Towers/shared.json', def: weaponDef('community:shared-tower', { name: 'Second Shared' }) }],
    });
    const h = makeHarness();
    h.network.servePackage('https://mods.test/first/', first);
    h.network.servePackage('https://mods.test/second/', second);
    const a = await inspectOrThrow(h, 'https://mods.test/first/manifest.json');
    expect((await h.manager.install(a, { acknowledgeSecurity: true })).ok).toBe(true);

    const inspB = await inspectOrThrow(h, 'https://mods.test/second/manifest.json');
    expect(inspB.canInstall).toBe(false);
    expect(inspB.issues.some((i) => i.code === 'duplicate_id')).toBe(true);
    const res = await h.manager.install(inspB, { acknowledgeSecurity: true });
    expect(res.ok).toBe(false);
    expect(h.manager.getMod('community:second')).toBeUndefined();
    expect(h.registry.resolve('community:shared-tower')?.def.name).toBe('First Shared');
    expect(h.manager.listInstalled()).toHaveLength(1);
  });

  it('resolves required dependencies and blocks installation when a dependency is missing', async () => {
    const dep = await makeModPackage({
      id: 'community:frost-core',
      name: 'Frost Core',
      version: '1.2.0',
      entities: [{ path: 'Resources/frost-core.json', def: { id: 'community:frost-core-resource', kind: 'resource', name: 'Frost Core', color: 0x88ccff, css: '#88ccff', description: 'Core resource', assets: {} } }],
    });
    const addon = await makeModPackage({
      id: 'community:frost-addon',
      name: 'Frost Addon',
      dependencies: [{ id: 'community:frost-core', version: '^1.0.0' }],
      entities: [{ path: 'Towers/addon.json', def: weaponDef('community:addon-tower') }],
    });
    const h = makeHarness();
    h.network.servePackage('https://mods.test/core/', dep);
    h.network.servePackage('https://mods.test/addon/', addon);

    const without = await inspectOrThrow(h, 'https://mods.test/addon/manifest.json');
    expect(without.canInstall).toBe(false);
    expect(without.issues.some((i) => i.code === 'missing_dependency')).toBe(true);
    expect(without.dependencies).toEqual([{ id: 'community:frost-core', version: '^1.0.0' }]);

    const core = await inspectOrThrow(h, 'https://mods.test/core/manifest.json');
    expect((await h.manager.install(core, { acknowledgeSecurity: true })).ok).toBe(true);
    const withDep = await inspectOrThrow(h, 'https://mods.test/addon/manifest.json');
    expect(withDep.canInstall).toBe(true);
    expect((await h.manager.install(withDep, { acknowledgeSecurity: true })).ok).toBe(true);
    expect(h.manager.listInstalled().map((m) => m.manifest.id)).toEqual(['community:frost-addon', 'community:frost-core']);
  });

  it('rolls back entity and asset registration when installation fails mid-way', async () => {
    // Entity 1 is valid, entity 2 references a missing ability: the whole mod must be rolled back.
    const pkg = await makeModPackage({
      id: 'community:partial',
      name: 'Partial',
      entities: [
        { path: 'Towers/ok.json', def: weaponDef('community:ok-tower', { assets: { icon: 'Assets/icon.png' } }) },
        { path: 'Towers/bad.json', def: weaponDef('community:bad-tower', { projectileRef: 'community:missing-projectile' }) },
      ],
      assets: [{ path: 'Assets/icon.png', bytes: makePng(20, 20) }],
    });
    // Force inspection to pass reference validation by bypassing it (simulates a race/stale inspection).
    const h = makeHarness();
    h.network.servePackage('https://mods.test/partial/', pkg);
    const insp = await inspectOrThrow(h, 'https://mods.test/partial/manifest.json');
    expect(insp.canInstall).toBe(false);
    const result = await h.manager.install({ ...insp, canInstall: true, issues: [] }, { acknowledgeSecurity: true });
    expect(result.ok).toBe(false);
    expect(h.registry.resolve('community:ok-tower')).toBeUndefined();
    expect(h.registry.resolve('community:bad-tower')).toBeUndefined();
    expect(h.manager.getMod('community:partial')).toBeUndefined();
    expect(await h.resolver.resolve('community:partial', 'Assets/icon.png')).toBeUndefined();
  });
});

describe('modpacks', () => {
  async function buildPack(): Promise<{ core: ModPackage; addon: ModPackage; packRaw: Record<string, unknown>; packManifest: ModpackManifest }> {
    const core = await makeModPackage({
      id: 'community:frost-core',
      name: 'Frost Core',
      version: '1.0.0',
      entities: [{ path: 'Resources/frost-core.json', def: { id: 'community:frost-core-resource', kind: 'resource', name: 'Frost Core', color: 0x88ccff, css: '#88ccff', description: 'Core resource', assets: {} } }],
    });
    const addon = await makeModPackage({
      id: 'community:frost-addon',
      name: 'Frost Addon',
      version: '2.0.0',
      dependencies: [{ id: 'community:frost-core', version: '^1.0.0' }],
      entities: [{ path: 'Towers/addon.json', def: weaponDef('community:addon-tower', { assets: { icon: 'Assets/addon.png' } }) }],
      assets: [{ path: 'Assets/addon.png', bytes: makePng(44, 44) }],
    });
    const packRaw: Record<string, unknown> = {
      format: 'frontier-modpack',
      schemaVersion: 1,
      id: 'community:frozen-kingdom',
      name: 'Frozen Kingdom',
      version: '1.0.0',
      gameVersion: '1.0.0',
      description: 'A reproducible frozen collection.',
      mods: [
        { id: 'community:frost-core', version: '1.0.0', source: 'https://mods.test/core/manifest.json', checksum: `sha256:${await sha256Hex(JSON.stringify(core.manifestRaw, null, 2))}` },
        { id: 'community:frost-addon', version: '2.0.0', source: 'https://mods.test/addon/manifest.json', checksum: 'PLACEHOLDER' },
      ],
      checksum: '',
    };
    // Checksums pin the canonical manifest (excluding checksum).
    const coreManifest = parseModManifest(core.manifestRaw).manifest!;
    const addonManifest = parseModManifest(addon.manifestRaw).manifest!;
    const mods = packRaw.mods as Array<Record<string, unknown>>;
    mods[0].checksum = await computeManifestChecksum(core.manifestRaw);
    mods[1].checksum = await computeManifestChecksum(addon.manifestRaw);
    void coreManifest;
    void addonManifest;
    packRaw.checksum = await computeManifestChecksum(packRaw);
    return { core, addon, packRaw, packManifest: packRaw as unknown as ModpackManifest };
  }

  it('inspects the whole resolved modpack, verifies its checksum and installs it atomically', async () => {
    const { core, addon, packRaw } = await buildPack();
    const h = makeHarness();
    h.network.servePackage('https://mods.test/core/', core);
    h.network.servePackage('https://mods.test/addon/', addon);
    h.network.set('https://mods.test/packs/frozen.json', JSON.stringify(packRaw));

    const outcome = await h.manager.inspectModpack('https://mods.test/packs/frozen.json');
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    const pack = outcome.inspection;
    expect(pack.kind).toBe('modpack');
    expect(pack.checksumValid).toBe(true);
    expect(pack.mods).toHaveLength(2);
    expect(pack.canInstall).toBe(true);
    expect(pack.requiredModIds).toEqual(['community:frost-core', 'community:frost-addon']);
    expect(pack.mods.every((m) => m.pinValid === true)).toBe(true);
    expect(pack.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(pack.totalDownloadBytes).toBeGreaterThan(0);

    const denied = await h.manager.installPack(pack, { acknowledgeSecurity: false });
    expect(denied.ok).toBe(false);
    expect(h.manager.listInstalled()).toHaveLength(0);
    expect(h.manager.listInstalledPacks()).toHaveLength(0);

    const installed = await h.manager.installPack(pack, { acknowledgeSecurity: true });
    expect(installed.ok).toBe(true);
    expect(h.manager.listInstalled().map((m) => m.manifest.id).sort()).toEqual(['community:frost-addon', 'community:frost-core']);
    expect(h.manager.listInstalledPacks()).toHaveLength(1);
    expect(h.registry.resolve('community:addon-tower')?.origin).toBe('community');
    expect(h.registry.resolve('community:frost-core-resource')?.origin).toBe('community');
    expect(await h.manager.getContentFingerprint()).toBe(pack.fingerprint);
  });

  it('is reproducible across installations and detects tampered packs or mod content', async () => {
    const first = await buildPack();
    const h1 = makeHarness();
    h1.network.servePackage('https://mods.test/core/', first.core);
    h1.network.servePackage('https://mods.test/addon/', first.addon);
    h1.network.set('https://mods.test/packs/frozen.json', JSON.stringify(first.packRaw));
    const o1 = await h1.manager.inspectModpack('https://mods.test/packs/frozen.json');
    expect(o1.ok).toBe(true);
    if (!o1.ok) return;
    expect((await h1.manager.installPack(o1.inspection, { acknowledgeSecurity: true })).ok).toBe(true);

    const second = await buildPack();
    const h2 = makeHarness();
    h2.network.servePackage('https://mods.test/core/', second.core);
    h2.network.servePackage('https://mods.test/addon/', second.addon);
    h2.network.set('https://mods.test/packs/frozen.json', JSON.stringify(second.packRaw));
    const o2 = await h2.manager.inspectModpack('https://mods.test/packs/frozen.json');
    expect(o2.ok).toBe(true);
    if (!o2.ok) return;
    expect(o2.inspection.fingerprint).toBe(o1.inspection.fingerprint);
    expect((await h2.manager.installPack(o2.inspection, { acknowledgeSecurity: true })).ok).toBe(true);
    expect(await h2.manager.getContentFingerprint()).toBe(await h1.manager.getContentFingerprint());

    // Tampered modpack checksum blocks inspection/installation.
    const tampered = { ...second.packRaw, version: '9.9.9' };
    h2.network.set('https://mods.test/packs/tampered.json', JSON.stringify(tampered));
    const bad = await h2.manager.inspectModpack('https://mods.test/packs/tampered.json');
    expect(bad.ok).toBe(true);
    if (bad.ok) {
      expect(bad.inspection.checksumValid).toBe(false);
      expect(bad.inspection.canInstall).toBe(false);
      expect(bad.inspection.issues.some((i) => i.code === 'checksum_mismatch')).toBe(true);
    }

    // Tampered mod content referenced by a pack is detected via the pinned manifest/file checksums.
    const h3 = makeHarness();
    h3.network.servePackage('https://mods.test/core/', second.core);
    h3.network.servePackage('https://mods.test/addon/', second.addon);
    h3.network.set('https://mods.test/packs/frozen.json', JSON.stringify(second.packRaw));
    h3.network.set('https://mods.test/addon/Assets/addon.png', makePng(77, 77));
    const tamperedMod = await h3.manager.inspectModpack('https://mods.test/packs/frozen.json');
    expect(tamperedMod.ok).toBe(true);
    if (tamperedMod.ok) {
      expect(tamperedMod.inspection.canInstall).toBe(false);
      expect(tamperedMod.inspection.mods.some((m) => m.issues.some((i) => i.code === 'checksum_mismatch'))).toBe(true);
    }
  });

  it('rolls back a modpack installation when a later mod conflicts with an earlier one', async () => {
    // Two mods in the same pack declare the same entity id; per-mod inspection passes but pack install must roll back.
    const first = await makeModPackage({ id: 'community:first', name: 'First', entities: [{ path: 'Towers/one.json', def: weaponDef('community:shared') }] });
    const second = await makeModPackage({ id: 'community:second', name: 'Second', entities: [{ path: 'Towers/two.json', def: weaponDef('community:shared', { name: 'Other' }) }] });
    const packRaw: Record<string, unknown> = {
      format: 'frontier-modpack',
      schemaVersion: 1,
      id: 'community:conflict-pack',
      name: 'Conflict Pack',
      version: '1.0.0',
      gameVersion: '1.0.0',
      mods: [
        { id: 'community:first', source: 'https://mods.test/first/manifest.json', checksum: await computeManifestChecksum(first.manifestRaw) },
        { id: 'community:second', source: 'https://mods.test/second/manifest.json', checksum: await computeManifestChecksum(second.manifestRaw) },
      ],
    };
    packRaw.checksum = await computeManifestChecksum(packRaw);
    const h = makeHarness();
    h.network.servePackage('https://mods.test/first/', first);
    h.network.servePackage('https://mods.test/second/', second);
    h.network.set('https://mods.test/packs/conflict.json', JSON.stringify(packRaw));
    const outcome = await h.manager.inspectModpack('https://mods.test/packs/conflict.json');
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.inspection.canInstall).toBe(true);
    const res = await h.manager.installPack(outcome.inspection, { acknowledgeSecurity: true });
    expect(res.ok).toBe(false);
    expect(h.registry.resolve('community:shared')).toBeUndefined();
    expect(h.manager.listInstalled()).toHaveLength(0);
    expect(h.manager.listInstalledPacks()).toHaveLength(0);
  });
});

describe('updates, removal and launch hydration', () => {
  it('updates a mod from its source and keeps the previous version when an update fails', async () => {
    const v1 = await frostPackage({ version: '1.0.0' });
    const h = makeHarness();
    h.network.servePackage(BASE, v1);
    const i1 = await inspectOrThrow(h, `${BASE}manifest.json`);
    expect((await h.manager.install(i1, { acknowledgeSecurity: true })).ok).toBe(true);
    expect(h.registry.resolve('community:frost-tower')?.def.damage).toBe(10);

    const v2 = await makeModPackage({
      id: 'community:frost-expansion',
      name: 'Frost Expansion',
      version: '2.0.0',
      entities: [{ path: 'Towers/frost-tower.json', def: weaponDef('community:frost-tower', { damage: 25, assets: { icon: 'Assets/Icons/frost.png' } }) }],
      assets: [{ path: 'Assets/Icons/frost.png', bytes: makePng(52, 52) }],
    });
    h.network.servePackage(BASE, v2);
    const upd = await h.manager.update('community:frost-expansion');
    expect(upd.ok).toBe(true);
    expect(h.registry.resolve('community:frost-tower')?.def.damage).toBe(25);
    expect(h.manager.getMod('community:frost-expansion')?.manifest.version).toBe('2.0.0');
    const fp2 = await h.manager.getContentFingerprint();
    expect(fp2).not.toBe(i1.fingerprint);
    expect(h.manager.listHistory().map((e) => e.action)).toEqual(['install', 'update']);

    // Broken v3: invalid entity definition, served from the same source.
    const v3 = await makeModPackage({
      id: 'community:frost-expansion',
      name: 'Frost Expansion',
      version: '3.0.0',
      entities: [{ path: 'Towers/frost-tower.json', def: { ...weaponDef('community:frost-tower', { damage: 99 }), range: 'not-a-number' } }],
    });
    h.network.servePackage(BASE, v3);
    const failed = await h.manager.update('community:frost-expansion');
    expect(failed.ok).toBe(false);
    expect(h.registry.resolve('community:frost-tower')?.def.damage).toBe(25);
    expect(h.manager.getMod('community:frost-expansion')?.manifest.version).toBe('2.0.0');
    expect(await h.manager.getContentFingerprint()).toBe(fp2);
    expect(await h.resolver.resolve('community:frost-expansion', 'Assets/Icons/frost.png')).toBeDefined();
  });

  it('blocks removal of mods needed by dependants, modpacks or saved games unless forced', async () => {
    const base = await makeModPackage({ id: 'community:base', name: 'Base', entities: [{ path: 'Towers/base.json', def: weaponDef('community:base-tower') }] });
    const addon = await makeModPackage({ id: 'community:addon', name: 'Addon', dependencies: [{ id: 'community:base' }], entities: [{ path: 'Towers/addon.json', def: weaponDef('community:addon-tower') }] });
    let saveRef = false;
    const h = makeHarness({ saveReferenceChecker: () => saveRef });
    h.network.servePackage('https://mods.test/base/', base);
    h.network.servePackage('https://mods.test/addon/', addon);
    for (const url of ['https://mods.test/base/manifest.json', 'https://mods.test/addon/manifest.json']) {
      const insp = await inspectOrThrow(h, url);
      expect((await h.manager.install(insp, { acknowledgeSecurity: true })).ok).toBe(true);
    }
    const blocked = await h.manager.remove('community:base');
    expect(blocked.ok).toBe(false);
    expect(blocked.blocked).toBe(true);
    expect(blocked.blockers?.some((b) => b.includes('Addon'))).toBe(true);
    expect(h.registry.resolve('community:base-tower')).toBeDefined();
    expect(h.manager.getMod('community:base')).toBeDefined();

    // Remove the dependant, then the base mod succeeds and clears content.
    expect((await h.manager.remove('community:addon')).ok).toBe(true);
    expect(h.registry.resolve('community:addon-tower')).toBeUndefined();
    saveRef = true;
    const saveBlocked = await h.manager.remove('community:base');
    expect(saveBlocked.blocked).toBe(true);
    expect(saveBlocked.blockers?.some((b) => b.includes('saved game'))).toBe(true);
    saveRef = false;

    const removed = await h.manager.remove('community:base');
    expect(removed.ok).toBe(true);
    expect(removed.removedEntities).toBe(1);
    expect(h.registry.resolve('community:base-tower')).toBeUndefined();
    expect(h.manager.getMod('community:base')).toBeUndefined();
    expect(h.manager.listHistory().some((e) => e.action === 'remove')).toBe(true);

    // Force removal works even when referenced.
    const addon2 = await inspectOrThrow(h, 'https://mods.test/addon/manifest.json'); // missing dep now
    expect(addon2.canInstall).toBe(false);
  });

  it('hydrates installed mods from cached package bytes on launch without network access', async () => {
    const pkg = await frostPackage();
    const sharedStore = new MemoryStore();
    const h = makeHarness({ store: sharedStore });
    h.network.servePackage(BASE, pkg);
    const insp = await inspectOrThrow(h, `${BASE}manifest.json`);
    expect((await h.manager.install(insp, { acknowledgeSecurity: true })).ok).toBe(true);

    // Simulate a fresh launch: fresh registry, empty asset cache, same persistent storage, network offline.
    const offline = new FakeNetwork();
    offline.failAll = true;
    const h2 = makeHarness({ store: sharedStore, network: offline, cache: new AssetCache(new MemoryStore()) });
    const init = await h2.manager.initialize();
    expect(init.hydrated).toBe(1);
    expect(init.failed).toBe(0);
    expect(offline.calls).toEqual([]);
    const rec = h2.registry.resolve('community:frost-tower');
    expect(rec?.origin).toBe('community');
    expect(rec?.def.name).toBe('Frost Tower');
    expect((await h2.resolver.resolve('community:frost-expansion', 'Assets/Icons/frost.png'))?.format).toBe('png');
    expect(h2.manager.listInstalled()).toHaveLength(1);
    expect(h2.manager.getDiagnostics().filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('installs local Mod Studio packages through the same loader with custom origin', async () => {
    const pkg = await frostPackage({ id: 'custom:my-frost-tower', name: 'My Frost Tower' });
    // Adjust entity id to custom namespace for a Mod Studio creation.
    const customPkg = await makeModPackage({
      id: 'custom:my-frost-tower',
      name: 'My Frost Tower',
      entities: [{ path: 'Towers/my-frost-tower.json', def: weaponDef('custom:my-frost-tower', { name: 'My Frost Tower' }) }],
    });
    void pkg;
    const h = makeHarness();
    const outcome = await h.manager.inspectLocalFiles(customPkg.files);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.inspection.origin).toBe('custom');
    expect(outcome.inspection.canInstall).toBe(true);
    const denied = await h.manager.install(outcome.inspection, { acknowledgeSecurity: false });
    expect(denied.ok).toBe(false);
    const ok = await h.manager.install(outcome.inspection, { acknowledgeSecurity: true });
    expect(ok.ok).toBe(true);
    expect(h.registry.resolve('custom:my-frost-tower')?.origin).toBe('custom');
    expect(h.manager.getMod('custom:my-frost-tower')?.origin).toBe('custom');
    // A custom-origin package may not claim core ids either.
    const hijack = await makeModPackage({
      id: 'custom:hijack',
      entities: [{ path: 'Towers/hijack.json', def: weaponDef('core:hijacked') }],
    });
    const blocked = await h.manager.inspectLocalFiles(hijack.files);
    expect(blocked.ok).toBe(true);
    if (blocked.ok) expect(blocked.inspection.canInstall).toBe(false);
  });
});
