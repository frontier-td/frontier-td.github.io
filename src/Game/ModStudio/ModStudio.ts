// Mod Studio core: visual draft model, editors for towers, enemies and research
// trees, asset importing and conversion into standard mod JSON definitions.
// Everything produced here is exported as a normal mod package and installed
// through ModLoader with trusted `custom` origin.

import { validateAsset, type AssetFormat } from '../Assets/AssetValidator';
import { isValidContentId, parseContentId, isValidLocalName } from '../Content/ContentIdentifier';
import { DOMAIN_LABELS, type ContentDomain } from '../Content/domainTypes';
import { validateEntityDefinition } from '../Content/schemas';
import { computeManifestChecksum } from '../Security/IntegrityVerifier';
import { formatChecksum, sha256Hex } from '../Security/HashVerifier';
import { utf8Encode, utf8Decode } from '../Security/Bytes';
import { GAME_VERSION, isValidSemver, parseModManifest, type ModManifest } from '../Mods/ModManifest';
import { encodeModPackage, packageFilename, serializeModPackage, type ExportedModPackage } from './ModExporter';

export type StudioAssetRole = 'icon' | 'texture' | 'preview' | 'other';

export interface StudioAsset {
  path: string;
  name: string;
  role: StudioAssetRole;
  bytes: Uint8Array;
  format: AssetFormat;
  width?: number;
  height?: number;
  size: number;
  sha256: string;
  sanitized: boolean;
}

export interface StudioManifestDraft {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  license: string;
  gameVersion: string;
  repository: string;
}

export interface TowerDraft {
  id: string;
  name: string;
  description: string;
  iconAsset: string;
  textureAsset: string;
  damage: number;
  range: number;
  fireRate: number;
  cost: number;
  targeting: string;
  projectileRef: string;
  family: string;
  color: string;
  armorPen: number;
  canHitAir: boolean;
  requiresLos: boolean;
  abilities: string;
  upgradePath: string;
  researchRef: string;
}

export interface EnemyDraft {
  id: string;
  name: string;
  description: string;
  role: string;
  iconAsset: string;
  textureAsset: string;
  hp: number;
  speed: number;
  armor: number;
  reward: number;
  baseDamage: number;
  attackInterval: number;
  attackRange: number;
  size: number;
  threat: number;
  air: boolean;
  saboteur: boolean;
  wallDamage: number;
}

export interface ResearchTechDraft {
  id: string;
  name: string;
  description: string;
  maxLevel: number;
  stat: string;
  perLevel: number;
  effectLabel: string;
  tier: number;
  prerequisites: string;
  weaponRefs: string;
}

export interface ResearchTreeNodeDraft {
  techId: string;
  prerequisites: string[];
  cost: number;
  x: number;
  y: number;
}

export interface ResearchTreeDraft {
  id: string;
  name: string;
  description: string;
  nodes: ResearchTreeNodeDraft[];
}

export interface ResearchEffectDraft {
  type: string;
  domain: string;
  target: string;
  value: number;
  unit: 'percent' | 'flat' | 'multiplier';
}

export interface ResearchStageDraft {
  id: string;
  name: string;
  description: string;
  /** Built-in icon key or selected asset path. */
  icon: string;
  iconAsset: string;
  category: string;
  cost: number;
  prerequisites: string[];
  effects: ResearchEffectDraft[];
  preferredDirection: number;
  preferredBranch: string;
  priority: number;
}

export interface ModDraft {
  manifest: StudioManifestDraft;
  towers: TowerDraft[];
  enemies: EnemyDraft[];
  researchTechs: ResearchTechDraft[];
  researchTrees: ResearchTreeDraft[];
  researchStages: ResearchStageDraft[];
  assets: Record<string, StudioAsset>;
}

export interface StudioIssue {
  severity: 'error' | 'warning';
  message: string;
  field?: string;
}

export interface StudioEntityFile {
  domain: ContentDomain;
  kind: string;
  id: string;
  path: string;
  def: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Draft constructors
// ---------------------------------------------------------------------------

function slug(value: string): string {
  const out = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return out.length > 0 ? out.slice(0, 48) : 'item';
}

export function studioEntityId(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('custom:')) return `custom:${slug(trimmed.slice(7))}`;
  if (trimmed.startsWith('community:')) return `community:${slug(trimmed.slice(10))}`;
  if (trimmed.startsWith('core:')) return `custom:${slug(trimmed.slice(5))}`;
  return `custom:${slug(trimmed)}`;
}

export function studioModId(value: string): string {
  const trimmed = value.trim().toLowerCase();
  if (trimmed.startsWith('custom:') || trimmed.startsWith('community:')) return `${trimmed.split(':')[0]}:${slug(trimmed.split(':').slice(1).join(':'))}`;
  return `custom:${slug(trimmed.replace(/^core:/, ''))}`;
}

export function createEmptyModDraft(): ModDraft {
  return {
    manifest: {
      id: 'custom:my-mod',
      name: 'My Mod',
      version: '1.0.0',
      author: 'Local Creator',
      description: 'Created with the FRONTIER Mod Studio.',
      license: '',
      gameVersion: GAME_VERSION,
      repository: '',
    },
    towers: [],
    enemies: [],
    researchTechs: [],
    researchTrees: [],
    researchStages: [],
    assets: {},
  };
}

export function createTowerDraft(index = 1): TowerDraft {
  return {
    id: `custom:custom-tower-${index}`,
    name: `Custom Tower ${index}`,
    description: 'A tower designed in the Mod Studio.',
    iconAsset: '',
    textureAsset: '',
    damage: 12,
    range: 6,
    fireRate: 2.5,
    cost: 100,
    targeting: 'closest',
    projectileRef: 'core:bolt',
    family: 'kinetic',
    color: '#ffd166',
    armorPen: 0.1,
    canHitAir: true,
    requiresLos: true,
    abilities: '',
    upgradePath: '',
    researchRef: '',
  };
}

export function createEnemyDraft(index = 1): EnemyDraft {
  return {
    id: `custom:custom-enemy-${index}`,
    name: `Custom Enemy ${index}`,
    description: 'An enemy designed in the Mod Studio.',
    role: 'Custom Unit',
    iconAsset: '',
    textureAsset: '',
    hp: 80,
    speed: 1.5,
    armor: 0.1,
    reward: 20,
    baseDamage: 10,
    attackInterval: 1.2,
    attackRange: 1.4,
    size: 0.8,
    threat: 2,
    air: false,
    saboteur: false,
    wallDamage: 0,
  };
}

export function createResearchTechDraft(index = 1): ResearchTechDraft {
  return {
    id: `custom:custom-tech-${index}`,
    name: `Custom Tech ${index}`,
    description: 'A research technology designed in the Mod Studio.',
    maxLevel: 3,
    stat: 'damage',
    perLevel: 0.1,
    effectLabel: '+10% damage per level',
    tier: 1,
    prerequisites: '',
    weaponRefs: '',
  };
}

export function createResearchTreeDraft(index = 1): ResearchTreeDraft {
  return {
    id: `custom:custom-tree-${index}`,
    name: `Custom Research Tree ${index}`,
    description: 'A research tree designed in the Mod Studio.',
    nodes: [],
  };
}

export function createResearchStageDraft(index = 1): ResearchStageDraft {
  return {
    id: `custom:custom-research-${index}`,
    name: `Custom Research ${index}`,
    description: 'A persistent research stage designed in the Mod Studio.',
    icon: 'flask',
    iconAsset: '',
    category: 'general',
    cost: 1,
    prerequisites: [],
    effects: [{ type: 'damage', domain: 'towers', target: '', value: 5, unit: 'percent' }],
    preferredDirection: 0,
    preferredBranch: '',
    priority: 0,
  };
}

export function cloneDraft(draft: ModDraft): ModDraft {
  return {
    manifest: { ...draft.manifest },
    towers: draft.towers.map((t) => ({ ...t })),
    enemies: draft.enemies.map((e) => ({ ...e })),
    researchTechs: draft.researchTechs.map((t) => ({ ...t })),
    researchTrees: draft.researchTrees.map((t) => ({ ...t, nodes: t.nodes.map((n) => ({ ...n, prerequisites: [...n.prerequisites] })) })),
    researchStages: draft.researchStages.map((stage) => ({
      ...stage,
      prerequisites: [...stage.prerequisites],
      effects: stage.effects.map((e) => ({ ...e })),
    })),
    assets: { ...draft.assets },
  };
}

// ---------------------------------------------------------------------------
// Asset import
// ---------------------------------------------------------------------------

export interface StudioAssetResult {
  ok: boolean;
  asset?: StudioAsset;
  issues: string[];
  warnings: string[];
}

function sanitizeAssetFilename(name: string, format: AssetFormat): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? 'asset';
  const withoutExt = base.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 48) || 'asset';
  const ext = format === 'jpeg' ? '.jpg' : `.${format}`;
  return `${cleaned}${ext}`;
}

export async function importStudioAsset(draft: ModDraft, input: { name: string; bytes: Uint8Array }, role: StudioAssetRole = 'icon'): Promise<StudioAssetResult> {
  const validation = await validateAsset(input.bytes, { pathHint: input.name });
  if (!validation.ok || !validation.bytes || !validation.format || !validation.sha256) {
    return { ok: false, issues: validation.issues.map((i) => i.message), warnings: validation.warnings };
  }
  const folder = role === 'texture' ? 'Textures' : role === 'preview' ? 'Previews' : 'Icons';
  const filename = sanitizeAssetFilename(input.name, validation.format);
  let path = `Assets/${folder}/${filename}`;
  let suffix = 2;
  while (draft.assets[path] && draft.assets[path].sha256 !== validation.sha256) {
    const dot = filename.lastIndexOf('.');
    path = `Assets/${folder}/${filename.slice(0, dot)}-${suffix++}${filename.slice(dot)}`;
  }
  const asset: StudioAsset = {
    path,
    name: input.name,
    role,
    bytes: validation.bytes,
    format: validation.format,
    width: validation.width,
    height: validation.height,
    size: validation.bytes.byteLength,
    sha256: validation.sha256,
    sanitized: validation.sanitized,
  };
  draft.assets[path] = asset;
  return { ok: true, asset, issues: [], warnings: validation.warnings };
}

/** Removes an asset and clears entity references that pointed at it. */
export function removeStudioAsset(draft: ModDraft, path: string): void {
  delete draft.assets[path];
  for (const t of draft.towers) {
    if (t.iconAsset === path) t.iconAsset = '';
    if (t.textureAsset === path) t.textureAsset = '';
  }
  for (const e of draft.enemies) {
    if (e.iconAsset === path) e.iconAsset = '';
    if (e.textureAsset === path) e.textureAsset = '';
  }
  for (const stage of draft.researchStages) {
    if (stage.iconAsset === path) stage.iconAsset = '';
  }
}

// ---------------------------------------------------------------------------
// Conversion to standard entity definitions
// ---------------------------------------------------------------------------

function splitList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function assetsFor(iconAsset: string, textureAsset: string): Record<string, string> {
  const assets: Record<string, string> = {};
  if (iconAsset) assets.icon = iconAsset;
  if (textureAsset) assets.texture = textureAsset;
  return assets;
}

export function towerDraftToDef(t: TowerDraft): Record<string, unknown> {
  const def: Record<string, unknown> = {
    id: studioEntityId(t.id),
    kind: 'weapon',
    name: t.name.trim(),
    description: t.description,
    family: t.family,
    techBand: 'Custom · Mod Studio',
    cost: Number(t.cost),
    damage: Number(t.damage),
    fireRate: Number(t.fireRate),
    range: Number(t.range),
    projectileSpeed: t.projectileRef ? 18 : 0,
    splash: 0,
    armorPen: Number(t.armorPen),
    critChance: 0.05,
    critMult: 1.5,
    canHitAir: Boolean(t.canHitAir),
    requiresLos: Boolean(t.requiresLos),
    homing: t.family === 'kinetic' || t.family === 'plasma',
    color: t.color || '#ffd166',
    defaultPolicy: t.targeting,
    assets: assetsFor(t.iconAsset, t.textureAsset),
  };
  if (t.projectileRef.trim()) def.projectileRef = t.projectileRef.includes(':') ? t.projectileRef.trim() : `core:${t.projectileRef.trim()}`;
  const abilities = splitList(t.abilities).map((a) => (a.includes(':') ? a : `core:${a}`));
  if (abilities.length > 0) def.abilityRefs = abilities;
  const upgrades = splitList(t.upgradePath);
  if (upgrades.length > 0) def.upgradePath = upgrades;
  if (t.researchRef.trim()) def.researchRef = t.researchRef.includes(':') ? t.researchRef.trim() : `core:${t.researchRef.trim()}`;
  return def;
}

export function enemyDraftToDef(e: EnemyDraft): Record<string, unknown> {
  return {
    id: studioEntityId(e.id),
    kind: 'enemy',
    name: e.name.trim(),
    description: e.description,
    role: e.role,
    hp: Number(e.hp),
    speed: Number(e.speed),
    armor: Number(e.armor),
    reward: Number(e.reward),
    baseDamage: Number(e.baseDamage),
    attackInterval: Number(e.attackInterval),
    attackRange: Number(e.attackRange),
    size: Number(e.size),
    air: Boolean(e.air),
    saboteur: Boolean(e.saboteur),
    threat: Number(e.threat),
    wallDamage: Number(e.wallDamage),
    wallInterval: 1,
    bombDamage: 0,
    bombInterval: 1,
    bombRadius: 0,
    movement: { cls: e.air ? 'air' : 'light', congestion: 0.8, evaluatePeriod: 1.6, jitter: 0.15, obstacleBreaker: false },
    assets: assetsFor(e.iconAsset, e.textureAsset),
  };
}

export function researchTechDraftToDef(t: ResearchTechDraft): Record<string, unknown> {
  const def: Record<string, unknown> = {
    id: studioEntityId(t.id),
    kind: 'tech',
    name: t.name.trim(),
    description: t.description,
    maxLevel: Number(t.maxLevel),
    effect: { stat: t.stat, perLevel: Number(t.perLevel), label: t.effectLabel },
    tier: Number(t.tier),
    assets: {},
  };
  const prereqs = splitList(t.prerequisites).map((p) => (p.includes(':') ? p : `core:${p}`));
  if (prereqs.length > 0) def.prerequisites = prereqs;
  const weapons = splitList(t.weaponRefs).map((w) => (w.includes(':') ? w : `core:${w}`));
  if (weapons.length > 0) def.weaponRefs = weapons;
  return def;
}

export function researchTreeDraftToDef(tree: ResearchTreeDraft): Record<string, unknown> {
  return {
    id: studioEntityId(tree.id),
    kind: 'tree',
    name: tree.name.trim(),
    description: tree.description,
    nodes: tree.nodes.map((n) => ({
      techRef: n.techId.includes(':') ? n.techId : `core:${n.techId}`,
      ...(n.prerequisites.length > 0 ? { prerequisites: n.prerequisites.map((p) => (p.includes(':') ? p : `core:${p}`)) } : {}),
      cost: Number(n.cost) || 0,
      position: { x: Number(n.x) || 0, y: Number(n.y) || 0 },
    })),
    assets: {},
  };
}

export function researchStageDraftToDef(stage: ResearchStageDraft): Record<string, unknown> {
  const effects = stage.effects
    .filter((e) => e.type && e.domain && Number.isFinite(Number(e.value)))
    .map((e) => ({
      type: e.type,
      domain: e.domain,
      value: Number(e.value),
      unit: e.unit,
      ...(e.target.trim() ? { target: e.target.trim().includes(':') ? e.target.trim() : `core:${e.target.trim()}` } : {}),
    }));
  const def: Record<string, unknown> = {
    id: studioEntityId(stage.id),
    kind: 'stage',
    name: stage.name.trim(),
    description: stage.description,
    icon: stage.iconAsset.trim() || stage.icon.trim() || 'flask',
    category: stage.category.trim() || 'general',
    cost: Math.max(0, Math.round(Number(stage.cost) || 0)),
    effects,
    positionHint: {
      ...(Number.isFinite(Number(stage.preferredDirection)) && Number(stage.preferredDirection) !== 0 ? { preferredDirection: Math.max(-1, Math.min(1, Number(stage.preferredDirection))) } : {}),
      ...(stage.preferredBranch.trim() ? { preferredBranch: stage.preferredBranch.trim() } : {}),
      ...(Number(stage.priority) !== 0 ? { priority: Number(stage.priority) } : {}),
    },
    assets: stage.iconAsset.trim() ? { icon: stage.iconAsset.trim() } : {},
  };
  if (stage.prerequisites.length > 0) def.prerequisites = stage.prerequisites.map((p) => (p.includes(':') ? p : `core:${p}`));
  return def;
}

/** Builds the standard entity files represented by the current draft. */
export function buildStudioEntities(draft: ModDraft): StudioEntityFile[] {
  const out: StudioEntityFile[] = [];
  const fileFor = (domain: ContentDomain, id: string) => {
    const local = parseContentId(studioEntityId(id))?.local ?? slug(id);
    return `${DOMAIN_DIRECTORIES_FOR(domain)}/${local}.json`;
  };
  for (const t of draft.towers) {
    const def = towerDraftToDef(t);
    out.push({ domain: 'towers', kind: 'weapon', id: String(def.id), path: fileFor('towers', t.id), def });
  }
  for (const e of draft.enemies) {
    const def = enemyDraftToDef(e);
    out.push({ domain: 'enemies', kind: 'enemy', id: String(def.id), path: fileFor('enemies', e.id), def });
  }
  for (const t of draft.researchTechs) {
    const def = researchTechDraftToDef(t);
    out.push({ domain: 'research', kind: 'tech', id: String(def.id), path: fileFor('research', t.id), def });
  }
  for (const tree of draft.researchTrees) {
    const def = researchTreeDraftToDef(tree);
    out.push({ domain: 'research', kind: 'tree', id: String(def.id), path: fileFor('research', tree.id), def });
  }
  for (const stage of draft.researchStages) {
    const def = researchStageDraftToDef(stage);
    out.push({ domain: 'research', kind: 'stage', id: String(def.id), path: fileFor('research', stage.id), def });
  }
  return out;
}

function DOMAIN_DIRECTORIES_FOR(domain: ContentDomain): string {
  switch (domain) {
    case 'towers':
      return 'Towers';
    case 'enemies':
      return 'Enemies';
    case 'research':
      return 'Research';
    default:
      return 'Content';
  }
}

// ---------------------------------------------------------------------------
// Validation and package building
// ---------------------------------------------------------------------------

export function validateStudioDraft(draft: ModDraft): StudioIssue[] {
  const issues: StudioIssue[] = [];
  const m = draft.manifest;
  if (!m.name.trim()) issues.push({ severity: 'error', message: 'Mod name is required', field: 'manifest.name' });
  const modId = studioModId(m.id);
  if (!isValidContentId(modId)) issues.push({ severity: 'error', message: 'Mod id must be a valid namespaced id such as custom:my-mod', field: 'manifest.id' });
  if (!isValidSemver(m.version)) issues.push({ severity: 'error', message: 'Version must be a semantic version such as 1.0.0', field: 'manifest.version' });
  if (!isValidSemver(m.gameVersion)) issues.push({ severity: 'error', message: 'Game version must be a semantic version', field: 'manifest.gameVersion' });

  const entities = buildStudioEntities(draft);
  const ids = new Set<string>();
  for (const entity of entities) {
    if (ids.has(entity.id)) issues.push({ severity: 'error', message: `Duplicate entity id "${entity.id}"`, field: entity.kind });
    ids.add(entity.id);
    const validation = validateEntityDefinition(entity.domain, entity.def, 'custom');
    for (const i of validation.issues) issues.push({ severity: 'error', message: `${entity.id}: ${i.path}: ${i.message}`, field: entity.id });
    const assets = (entity.def.assets ?? {}) as Record<string, string>;
    for (const [role, path] of Object.entries(assets)) {
      if (!draft.assets[path]) issues.push({ severity: 'error', message: `${entity.id}: ${role} asset "${path}" is not in the draft asset library`, field: entity.id });
    }
    // Reference checks against core ids and draft entities.
    const refs: Array<{ field: string; id: string }> = [];
    if (typeof entity.def.projectileRef === 'string') refs.push({ field: 'projectileRef', id: entity.def.projectileRef });
    if (Array.isArray(entity.def.abilityRefs)) for (const a of entity.def.abilityRefs as string[]) refs.push({ field: 'abilityRefs', id: a });
    if (entity.kind === 'tech' || entity.kind === 'stage') {
      for (const p of (entity.def.prerequisites as string[] | undefined) ?? []) if (!p.startsWith('core:')) refs.push({ field: 'prerequisites', id: p });
    }
    if (entity.kind === 'tree') {
      for (const n of entity.def.nodes as Array<{ techRef: string; prerequisites?: string[] }>) {
        if (!n.techRef.startsWith('core:')) refs.push({ field: 'nodes.techRef', id: n.techRef });
        for (const p of n.prerequisites ?? []) if (!p.startsWith('core:')) refs.push({ field: 'nodes.prerequisites', id: p });
      }
    }
    for (const ref of refs) {
      if (ref.id.startsWith('custom:') && !ids.has(ref.id)) {
        issues.push({ severity: 'error', message: `${entity.id}: ${ref.field} references "${ref.id}" which is not defined in this mod`, field: entity.id });
      } else if (ref.id.startsWith('community:') && !ids.has(ref.id)) {
        issues.push({ severity: 'warning', message: `${entity.id}: ${ref.field} references community content "${ref.id}" that must be installed separately`, field: entity.id });
      }
    }
  }
  // Research tree nodes should reference technologies defined in the draft (or core).
  for (const tree of draft.researchTrees) {
    const localTechs = new Set(draft.researchTechs.map((t) => studioEntityId(t.id)));
    for (const node of tree.nodes) {
      const techId = node.techId.includes(':') ? node.techId : `core:${node.techId}`;
      if (techId.startsWith('custom:') && !localTechs.has(techId)) {
        issues.push({ severity: 'error', message: `${tree.name}: research node references missing technology "${techId}"`, field: tree.id });
      }
    }
  }
  // Reject circular prerequisites between research stages declared in this mod.
  const stageMap = new Map(draft.researchStages.map((stage) => [studioEntityId(stage.id), stage]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const hasCycle = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    const stage = stageMap.get(id);
    if (!stage) return false;
    visiting.add(id);
    for (const prereq of stage.prerequisites) {
      const target = prereq.includes(':') ? prereq : `core:${prereq}`;
      if (target !== id && stageMap.has(target) && hasCycle(target)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  };
  for (const stage of draft.researchStages) {
    if (hasCycle(studioEntityId(stage.id))) {
      issues.push({ severity: 'error', message: `${stage.name || stage.id}: circular research prerequisites are not allowed`, field: studioEntityId(stage.id) });
    }
  }
  if (entities.length === 0 && Object.keys(draft.assets).length === 0) {
    issues.push({ severity: 'warning', message: 'This mod does not contain any entities or assets yet', field: 'content' });
  }
  return issues;
}

export interface StudioPackageResult {
  ok: boolean;
  files: Map<string, Uint8Array> | null;
  manifest: ModManifest | null;
  entityFiles: StudioEntityFile[];
  issues: StudioIssue[];
}

/** Builds the complete standard mod package (manifest + domain JSON + assets) for the draft. */
export async function buildStudioPackage(draft: ModDraft): Promise<StudioPackageResult> {
  const issues = validateStudioDraft(draft);
  const entityFiles = buildStudioEntities(draft);
  if (issues.some((i) => i.severity === 'error')) return { ok: false, files: null, manifest: null, entityFiles, issues };

  const files = new Map<string, Uint8Array>();
  const usedAssets = new Set<string>();
  for (const entity of entityFiles) {
    files.set(entity.path, utf8Encode(JSON.stringify(entity.def, null, 2)));
    const assets = (entity.def.assets ?? {}) as Record<string, string>;
    for (const path of Object.values(assets)) usedAssets.add(path);
  }
  for (const asset of Object.values(draft.assets)) {
    if (usedAssets.has(asset.path)) files.set(asset.path, asset.bytes);
  }

  const fileRefs: Array<{ path: string; sha256: string; size: number }> = [];
  for (const [path, bytes] of files) {
    fileRefs.push({ path, sha256: formatChecksum(await sha256Hex(bytes)), size: bytes.length });
  }
  const manifestRaw: Record<string, unknown> = {
    manifestVersion: 1,
    id: studioModId(draft.manifest.id),
    name: draft.manifest.name.trim(),
    version: draft.manifest.version.trim(),
    author: draft.manifest.author.trim() || 'Local Creator',
    description: draft.manifest.description.trim(),
    gameVersion: draft.manifest.gameVersion.trim() || GAME_VERSION,
    dependencies: [],
    optionalDependencies: [],
    incompatibilities: [],
    content: [...new Set(entityFiles.map((e) => DOMAIN_DIRECTORIES_FOR(e.domain)))],
    files: fileRefs,
    scripts: [],
  };
  if (draft.manifest.license.trim()) manifestRaw.license = draft.manifest.license.trim();
  if (draft.manifest.repository.trim()) manifestRaw.repository = draft.manifest.repository.trim();
  manifestRaw.checksum = await computeManifestChecksum(manifestRaw);
  const manifestBytes = utf8Encode(JSON.stringify(manifestRaw, null, 2));
  files.set('manifest.json', manifestBytes);

  const parsed = parseModManifest(manifestRaw);
  if (!parsed.ok || !parsed.manifest) {
    for (const m of parsed.issues) issues.push({ severity: 'error', message: m, field: 'manifest' });
    return { ok: false, files: null, manifest: null, entityFiles, issues };
  }
  return { ok: true, files, manifest: parsed.manifest, entityFiles, issues };
}

export interface StudioExportResult extends StudioPackageResult {
  package?: ExportedModPackage;
  json?: string;
  filename?: string;
}

/** Exports the draft as a standard `.frontier-mod.json` package ready for Mod Manager import. */
export async function exportStudioPackage(draft: ModDraft, exportedAt?: number): Promise<StudioExportResult> {
  const built = await buildStudioPackage(draft);
  if (!built.ok || !built.files || !built.manifest) return built;
  const pkg = encodeModPackage(built.files, exportedAt);
  return {
    ...built,
    package: pkg,
    json: serializeModPackage(pkg),
    filename: packageFilename(built.manifest.id, built.manifest.version),
  };
}

/** Quick check used by forms to keep generated entity ids valid and namespaced. */
export function studioEntityIdIsValid(value: string): boolean {
  const id = studioEntityId(value);
  const parsed = parseContentId(id);
  return parsed !== null && isValidLocalName(parsed.local);
}

export { DOMAIN_LABELS, utf8Decode };
