// Runtime schema validation for every entity domain. External JSON is untrusted:
// these parsers never trust TypeScript types at runtime, reject unknown shapes
// early and produce path-addressed diagnostics.

import { isValidContentId, namespaceAllowedForOrigin } from './ContentIdentifier';
import type { ContentOrigin } from './ContentOrigin';
import { DOMAIN_KINDS, type ContentDomain, type EntityDef } from './domainTypes';

export interface SchemaIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: SchemaIssue[];
  /** Sanitised definition with `origin` removed and `assets` normalised; null when invalid. */
  value: EntityDef | null;
  /** True when the raw JSON attempted to declare its own origin (ignored). */
  declaredOriginIgnored: boolean;
}

class Validator {
  readonly issues: SchemaIssue[] = [];

  fail(path: string, message: string): void {
    this.issues.push({ path, message });
  }

  isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  string(obj: Record<string, unknown>, key: string, opts: { optional?: boolean; minLength?: number; maxLength?: number; enum?: readonly string[] } = {}): string | undefined {
    const v = obj[key];
    if (v === undefined) {
      if (!opts.optional) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof v !== 'string') {
      this.fail(key, 'must be a string');
      return undefined;
    }
    if (opts.minLength !== undefined && v.length < opts.minLength) this.fail(key, `must be at least ${opts.minLength} character(s)`);
    if (opts.maxLength !== undefined && v.length > opts.maxLength) this.fail(key, `must be at most ${opts.maxLength} character(s)`);
    if (opts.enum && !opts.enum.includes(v)) this.fail(key, `must be one of: ${opts.enum.join(', ')}`);
    return v;
  }

  number(obj: Record<string, unknown>, key: string, opts: { optional?: boolean; min?: number; max?: number; integer?: boolean } = {}): number | undefined {
    const v = obj[key];
    if (v === undefined) {
      if (!opts.optional) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      this.fail(key, 'must be a finite number');
      return undefined;
    }
    if (opts.min !== undefined && v < opts.min) this.fail(key, `must be >= ${opts.min}`);
    if (opts.max !== undefined && v > opts.max) this.fail(key, `must be <= ${opts.max}`);
    if (opts.integer && !Number.isInteger(v)) this.fail(key, 'must be an integer');
    return v;
  }

  boolean(obj: Record<string, unknown>, key: string, opts: { optional?: boolean } = {}): boolean | undefined {
    const v = obj[key];
    if (v === undefined) {
      if (!opts.optional) this.fail(key, 'is required');
      return undefined;
    }
    if (typeof v !== 'boolean') {
      this.fail(key, 'must be a boolean');
      return undefined;
    }
    return v;
  }

  stringArray(obj: Record<string, unknown>, key: string, opts: { optional?: boolean; maxItems?: number } = {}): void {
    const v = obj[key];
    if (v === undefined) {
      if (!opts.optional) this.fail(key, 'is required');
      return;
    }
    if (!Array.isArray(v)) {
      this.fail(key, 'must be an array of strings');
      return;
    }
    if (opts.maxItems !== undefined && v.length > opts.maxItems) this.fail(key, `must have at most ${opts.maxItems} items`);
    v.forEach((item, i) => {
      if (typeof item !== 'string' || item.length === 0) this.fail(`${key}[${i}]`, 'must be a non-empty string');
    });
  }

  idRef(obj: Record<string, unknown>, key: string, opts: { optional?: boolean } = {}): void {
    const v = obj[key];
    if (v === undefined) {
      if (!opts.optional) this.fail(key, 'is required');
      return;
    }
    if (!isValidContentId(v)) this.fail(key, 'must be a namespaced content id (e.g. core:autocannon)');
  }

  assets(obj: Record<string, unknown>): void {
    const v = obj.assets;
    if (v === undefined) return;
    if (!this.isRecord(v)) {
      this.fail('assets', 'must be an object mapping asset roles to relative paths');
      return;
    }
    for (const [role, path] of Object.entries(v)) {
      if (!/^[a-zA-Z0-9_-]{1,32}$/.test(role)) {
        this.fail(`assets.${role}`, 'asset role must be a short identifier');
        continue;
      }
      if (typeof path !== 'string' || path.length === 0 || path.length > 200) {
        this.fail(`assets.${role}`, 'asset path must be a non-empty string up to 200 characters');
        continue;
      }
      if (path.includes('\\') || path.startsWith('/') || path.includes('..') || /^[a-z][a-z0-9+.-]*:/i.test(path)) {
        this.fail(`assets.${role}`, 'asset path must be a relative path inside the package');
      }
    }
  }
}

const PROPERTY_NAME = /^[a-z][a-zA-Z0-9_-]*$/;

function validateTowers(v: Validator, raw: Record<string, unknown>, kind: string): void {
  if (kind === 'weapon') {
    v.string(raw, 'family', { enum: ['kinetic', 'laser', 'plasma', 'flame', 'cryo', 'saw', 'wind', 'explosive', 'ray', 'storm', 'custom'] });
    v.string(raw, 'techBand', { maxLength: 80 });
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'damage', { min: 0, max: 1000000 });
    v.number(raw, 'fireRate', { min: 0, max: 1000 });
    v.number(raw, 'range', { min: 0, max: 100 });
    v.number(raw, 'projectileSpeed', { min: 0, max: 1000 });
    v.number(raw, 'splash', { min: 0, max: 50 });
    v.number(raw, 'armorPen', { min: 0, max: 1 });
    v.number(raw, 'critChance', { min: 0, max: 1 });
    v.number(raw, 'critMult', { min: 0, max: 100 });
    v.boolean(raw, 'canHitAir');
    v.boolean(raw, 'requiresLos');
    v.boolean(raw, 'homing');
    v.string(raw, 'color', { maxLength: 32 });
    v.string(raw, 'innateModifier', { optional: true });
    if (raw.innateModifier !== undefined && !isValidContentId(raw.innateModifier)) v.fail('innateModifier', 'must be a namespaced modifier id');
    v.boolean(raw, 'airSpecialist', { optional: true });
    if (raw.projectileRef !== undefined) v.idRef(raw, 'projectileRef', { optional: true });
    v.stringArray(raw, 'abilityRefs', { optional: true, maxItems: 32 });
    if (raw.researchRef !== undefined) v.idRef(raw, 'researchRef', { optional: true });
    v.stringArray(raw, 'upgradePath', { optional: true, maxItems: 8 });
  } else if (kind === 'frame') {
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'hp', { min: 1, max: 1000000 });
    v.number(raw, 'damageMult', { min: 0.05, max: 10 });
    v.number(raw, 'rateMult', { min: 0.05, max: 10 });
    v.number(raw, 'rangeMult', { min: 0.05, max: 10 });
    v.number(raw, 'turnRate', { min: 0.1, max: 100 });
  } else if (kind === 'modifier') {
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'damageMult', { min: 0.05, max: 10 });
    v.number(raw, 'burnDps', { min: 0, max: 10000 });
    v.number(raw, 'burnDuration', { min: 0, max: 120 });
    v.number(raw, 'slowFactor', { min: 0, max: 1 });
    v.number(raw, 'slowDuration', { min: 0, max: 120 });
    v.stringArray(raw, 'abilityRefs', { optional: true, maxItems: 16 });
  }
}

function validateEnemy(v: Validator, raw: Record<string, unknown>): void {
  v.string(raw, 'role', { maxLength: 80 });
  v.number(raw, 'hp', { min: 1, max: 100000000 });
  v.number(raw, 'speed', { min: 0.01, max: 100 });
  v.number(raw, 'armor', { min: 0, max: 1 });
  v.number(raw, 'reward', { min: 0, max: 10000000 });
  v.number(raw, 'baseDamage', { min: 0, max: 1000000 });
  v.number(raw, 'attackInterval', { min: 0.01, max: 600 });
  v.number(raw, 'attackRange', { min: 0, max: 100 });
  v.number(raw, 'size', { min: 0.1, max: 20 });
  v.boolean(raw, 'air');
  v.boolean(raw, 'saboteur');
  v.number(raw, 'threat', { min: 0, max: 100 });
  v.string(raw, 'ability', { optional: true, maxLength: 600 });
  v.string(raw, 'vulnerabilities', { optional: true, maxLength: 600 });
  v.number(raw, 'wallDamage', { min: 0, max: 1000000 });
  v.number(raw, 'wallInterval', { min: 0.01, max: 600 });
  v.number(raw, 'bombDamage', { min: 0, max: 1000000 });
  v.number(raw, 'bombInterval', { min: 0.01, max: 600 });
  v.number(raw, 'bombRadius', { min: 0, max: 100 });
  if (raw.movement !== undefined) {
    if (!v.isRecord(raw.movement)) v.fail('movement', 'must be an object');
    else {
      const m = raw.movement;
      v.string(m, 'cls', { enum: ['light', 'heavy', 'siege', 'swarm', 'engineer', 'air', 'boss'] });
      v.number(m, 'congestion', { min: 0, max: 10 });
      v.number(m, 'evaluatePeriod', { min: 0.05, max: 600 });
      v.number(m, 'jitter', { min: 0, max: 10 });
      v.boolean(m, 'obstacleBreaker');
    }
  }
  if (raw.boss !== undefined) {
    if (!v.isRecord(raw.boss)) v.fail('boss', 'must be an object');
    else {
      const b = raw.boss;
      v.string(b, 'name', { maxLength: 80 });
      v.string(b, 'title', { optional: true, maxLength: 80 });
      if (!Array.isArray(b.components) || b.components.length === 0 || b.components.length > 16) {
        v.fail('boss.components', 'must be a non-empty array of up to 16 components');
      } else {
        b.components.forEach((c, i) => {
          if (!v.isRecord(c)) {
            v.fail(`boss.components[${i}]`, 'must be an object');
            return;
          }
          v.string(c, 'id', { minLength: 1, maxLength: 32 });
          v.string(c, 'name', { maxLength: 80 });
          v.number(c, 'ox', { min: -10, max: 10 });
          v.number(c, 'oy', { min: -10, max: 10 });
          v.number(c, 'radius', { min: 0.05, max: 10 });
          v.number(c, 'hp', { min: 1, max: 100000000 });
          v.string(c, 'effect', { enum: ['engine', 'shield', 'cannon', 'core'] });
          v.string(c, 'effectLabel', { maxLength: 300 });
          v.string(c, 'description', { optional: true, maxLength: 600 });
        });
      }
    }
  }
  if (raw.spawn !== undefined) {
    if (!v.isRecord(raw.spawn)) v.fail('spawn', 'must be an object');
    else {
      v.number(raw.spawn, 'minWave', { optional: true, min: 1, max: 1000, integer: true });
      v.number(raw.spawn, 'maxCount', { optional: true, min: 1, max: 100, integer: true });
      v.number(raw.spawn, 'gap', { optional: true, min: 0.05, max: 60 });
    }
  }
}

function validateWalls(v: Validator, raw: Record<string, unknown>, kind: string): void {
  if (kind === 'wall') {
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'hp', { min: 1, max: 10000000 });
  } else if (kind === 'airbase') {
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'hp', { min: 1, max: 10000000 });
    v.number(raw, 'w', { min: 1, max: 10, integer: true });
    v.number(raw, 'h', { min: 1, max: 10, integer: true });
    v.number(raw, 'aircraftCapacity', { optional: true, min: 0, max: 20, integer: true });
    v.number(raw, 'aircraftCost', { optional: true, min: 0, max: 1000000 });
    v.number(raw, 'aircraftUpkeep', { optional: true, min: 0, max: 100000 });
  }
}

function validateResearch(v: Validator, raw: Record<string, unknown>, kind: string): void {
  if (kind === 'tech') {
    v.number(raw, 'maxLevel', { min: 1, max: 100, integer: true });
    if (!v.isRecord(raw.effect)) v.fail('effect', 'must be an object with stat, perLevel and label');
    else {
      v.string(raw.effect, 'stat', { maxLength: 40 });
      v.number(raw.effect, 'perLevel', { min: -1000, max: 1000 });
      v.string(raw.effect, 'label', { maxLength: 200 });
    }
    v.stringArray(raw, 'weaponRefs', { optional: true, maxItems: 64 });
    v.stringArray(raw, 'prerequisites', { optional: true, maxItems: 16 });
    v.number(raw, 'tier', { optional: true, min: 0, max: 20, integer: true });
  } else if (kind === 'stage') {
    v.string(raw, 'icon', { minLength: 1, maxLength: 200 });
    v.string(raw, 'category', { minLength: 1, maxLength: 60 });
    v.number(raw, 'cost', { min: 0, max: 1000, integer: true });
    v.stringArray(raw, 'prerequisites', { optional: true, maxItems: 32 });
    if (!Array.isArray(raw.effects)) {
      v.fail('effects', 'must be an array (may be empty)');
    } else if (raw.effects.length > 16) {
      v.fail('effects', 'must have at most 16 entries');
    } else {
      raw.effects.forEach((effect, i) => {
        if (!v.isRecord(effect)) {
          v.fail(`effects[${i}]`, 'must be an object');
          return;
        }
        v.string(effect, 'type', {
          enum: ['damage', 'range', 'fireRate', 'cost', 'hp', 'armorPen', 'splash', 'projectileSpeed', 'burn', 'slow', 'movement', 'yield', 'capacity', 'ability', 'extractionSpeed', 'extractionYield', 'carryCapacity', 'travelSpeed', 'automation', 'productionSpeed', 'materialEfficiency', 'productionCapacity', 'powerGeneration', 'powerStorage', 'powerEfficiency', 'storageCapacity', 'waterEfficiency', 'salvageYield', 'sellBonus', 'importDiscount', 'operatingCost', 'constructionSpeed', 'floorEfficiency', 'researchSpeed', 'weaponUnlock'],
        });
        v.string(effect, 'domain', {
          enum: ['towers', 'walls', 'traps', 'weapons', 'projectiles', 'resources', 'vehicles', 'terrain', 'environment', 'abilities', 'general', 'colony', 'extraction', 'logistics', 'industry', 'energy', 'defence', 'water', 'salvage', 'finance'],
        });
        v.string(effect, 'target', { optional: true, maxLength: 120 });
        v.number(effect, 'value', { min: -1000, max: 1000 });
        v.string(effect, 'unit', { optional: true, enum: ['percent', 'flat', 'multiplier'] });
      });
    }
    if (raw.positionHint !== undefined) {
      if (!v.isRecord(raw.positionHint)) v.fail('positionHint', 'must be an object');
      else {
        v.number(raw.positionHint, 'preferredDirection', { optional: true, min: -7, max: 7 });
        v.string(raw.positionHint, 'preferredBranch', { optional: true, maxLength: 60 });
        v.number(raw.positionHint, 'priority', { optional: true, min: -1000, max: 1000 });
      }
    }
  } else if (kind === 'tree') {
    if (!Array.isArray(raw.nodes) || raw.nodes.length === 0 || raw.nodes.length > 200) {
      v.fail('nodes', 'must be a non-empty array of research nodes (max 200)');
    } else {
      raw.nodes.forEach((n, i) => {
        if (!v.isRecord(n)) {
          v.fail(`nodes[${i}]`, 'must be an object');
          return;
        }
        v.idRef(n, 'techRef');
        v.stringArray(n, 'prerequisites', { optional: true, maxItems: 32 });
        v.number(n, 'cost', { optional: true, min: 0, max: 1000000 });
      });
    }
  }
}

function validateResources(v: Validator, raw: Record<string, unknown>): void {
  v.number(raw, 'color', { min: 0, max: 0xffffff, integer: true });
  v.string(raw, 'css', { maxLength: 32 });
  v.string(raw, 'description', { optional: true, maxLength: 600 });
  v.number(raw, 'tier', { optional: true, min: 0, max: 10, integer: true });
}

function validateVehicles(v: Validator, raw: Record<string, unknown>, kind: string): void {
  if (kind === 'aircraft') {
    v.number(raw, 'speed', { min: 0.01, max: 1000 });
    v.number(raw, 'cost', { min: 0, max: 1000000 });
    v.number(raw, 'capacity', { optional: true, min: 0, max: 20, integer: true });
    v.number(raw, 'upkeep', { optional: true, min: 0, max: 100000 });
  } else {
    v.number(raw, 'speed', { min: 0.01, max: 1000 });
  }
}

function validateTraps(v: Validator, raw: Record<string, unknown>): void {
  v.number(raw, 'cost', { min: 0, max: 1000000 });
  v.number(raw, 'hp', { min: 1, max: 10000000 });
  v.string(raw, 'short', { maxLength: 300 });
  v.stringArray(raw, 'tags', { maxItems: 12 });
  v.string(raw, 'behaviour', { optional: true, maxLength: 60 });
  v.boolean(raw, 'upgradeable', { optional: true });
  v.stringArray(raw, 'abilityRefs', { optional: true, maxItems: 16 });
}

function validatePlaceables(v: Validator, raw: Record<string, unknown>): void {
  if (raw.footprint !== undefined) {
    if (!v.isRecord(raw.footprint)) v.fail('footprint', 'must be an object with w and h');
    else {
      v.number(raw.footprint, 'w', { min: 1, max: 10, integer: true });
      v.number(raw.footprint, 'h', { min: 1, max: 10, integer: true });
    }
  }
  v.number(raw, 'cost', { optional: true, min: 0, max: 1000000 });
  v.number(raw, 'hp', { optional: true, min: 1, max: 10000000 });
  v.boolean(raw, 'blocksConstruction', { optional: true });
}

function validateProjectiles(v: Validator, raw: Record<string, unknown>): void {
  v.string(raw, 'visual', { enum: ['bolt', 'beam', 'blade', 'shell', 'rocket', 'glob', 'ray', 'arc', 'cyclone', 'flame'] });
  v.string(raw, 'color', { optional: true, maxLength: 32 });
  v.number(raw, 'speed', { optional: true, min: 0, max: 1000 });
  v.number(raw, 'radius', { optional: true, min: 0, max: 50 });
}

function validateTerrain(v: Validator, raw: Record<string, unknown>, kind: string): void {
  if (kind === 'biome') {
    v.number(raw, 'index', { min: 0, max: 32, integer: true });
    v.string(raw, 'roughLabel', { optional: true, maxLength: 80 });
    v.string(raw, 'hazardLabel', { optional: true, maxLength: 80 });
  } else {
    v.boolean(raw, 'buildable');
    v.boolean(raw, 'passable');
    v.number(raw, 'cost', { optional: true, min: 0, max: 100 });
  }
}

function validateEnvironment(v: Validator, raw: Record<string, unknown>): void {
  v.boolean(raw, 'destructible');
  v.number(raw, 'hp', { min: 0, max: 10000000 });
  v.number(raw, 'armour', { min: 0, max: 1 });
  v.string(raw, 'description', { optional: true, maxLength: 600 });
}

function validateAbilities(v: Validator, raw: Record<string, unknown>): void {
  v.string(raw, 'category', { enum: ['damage', 'control', 'utility', 'defence'] });
  if (raw.parameters !== undefined && !v.isRecord(raw.parameters)) v.fail('parameters', 'must be an object');
  v.stringArray(raw, 'effectRefs', { optional: true, maxItems: 8 });
}

function validateEffects(v: Validator, raw: Record<string, unknown>): void {
  v.string(raw, 'visual', { maxLength: 60 });
  v.number(raw, 'duration', { optional: true, min: 0, max: 120 });
  v.string(raw, 'color', { optional: true, maxLength: 32 });
}

function validateDomainPayload(v: Validator, domain: ContentDomain, raw: Record<string, unknown>, kind: string): void {
  switch (domain) {
    case 'towers':
      validateTowers(v, raw, kind);
      break;
    case 'enemies':
      validateEnemy(v, raw);
      break;
    case 'walls':
      validateWalls(v, raw, kind);
      break;
    case 'research':
      validateResearch(v, raw, kind);
      break;
    case 'resources':
      validateResources(v, raw);
      break;
    case 'vehicles':
      validateVehicles(v, raw, kind);
      break;
    case 'traps':
      validateTraps(v, raw);
      break;
    case 'placeables':
      validatePlaceables(v, raw);
      break;
    case 'projectiles':
      validateProjectiles(v, raw);
      break;
    case 'terrain':
      validateTerrain(v, raw, kind);
      break;
    case 'environment':
      validateEnvironment(v, raw);
      break;
    case 'abilities':
      validateAbilities(v, raw);
      break;
    case 'effects':
      validateEffects(v, raw);
      break;
  }
}

/**
 * Validates an entity definition for a domain against the domain schema and
 * identifier rules. `origin` is the trusted origin assigned by the pipeline.
 */
export function validateEntityDefinition(domain: ContentDomain, raw: unknown, origin: ContentOrigin): ValidationResult {
  const v = new Validator();
  if (!v.isRecord(raw)) {
    v.fail('$', 'entity definition must be a JSON object');
    return { ok: false, issues: v.issues, value: null, declaredOriginIgnored: false };
  }
  const declaredOriginIgnored = raw.origin !== undefined;
  const id = raw.id;
  if (!isValidContentId(id)) {
    v.fail('id', 'must be a namespaced id such as core:autocannon or community:frost-tower');
  } else if (!namespaceAllowedForOrigin(id, origin)) {
    v.fail('id', `namespace "${id.split(':')[0]}" is not allowed for ${origin} content`);
  }
  const kind = typeof raw.kind === 'string' ? raw.kind : '';
  if (!kind) v.fail('kind', 'is required');
  else if (!DOMAIN_KINDS[domain].includes(kind)) v.fail('kind', `must be one of: ${DOMAIN_KINDS[domain].join(', ')}`);
  if (raw.name === undefined) v.fail('name', 'is required');
  else v.string(raw, 'name', { minLength: 1, maxLength: 120 });
  v.string(raw, 'description', { optional: true, maxLength: 2000 });
  if (raw.version !== undefined) v.string(raw, 'version', { maxLength: 40 });
  if (raw.tags !== undefined) v.stringArray(raw, 'tags', { optional: true, maxItems: 24 });
  for (const key of Object.keys(raw)) {
    if (!PROPERTY_NAME.test(key)) v.fail(key, 'property names must be camelCase identifiers');
  }
  v.assets(raw);
  validateDomainPayload(v, domain, raw, kind);
  if (v.issues.length > 0) return { ok: false, issues: v.issues, value: null, declaredOriginIgnored };

  // Strip any declared origin and clone the plain data so later mutation of the
  // source object cannot alter a registered definition.
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'origin') continue;
    clean[key] = key === 'assets' ? normalizeAssets(value) : value;
  }
  if (clean.assets === undefined) clean.assets = {};
  return { ok: true, issues: [], value: clean as EntityDef, declaredOriginIgnored };
}

export function normalizeAssets(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [role, path] of Object.entries(value as Record<string, unknown>)) {
    if (typeof path !== 'string') continue;
    const normalized = path.replace(/^\.\//, '').replace(/\/{2,}/g, '/');
    if (normalized.length === 0 || normalized.startsWith('/') || normalized.includes('..')) continue;
    out[role] = normalized;
  }
  return out;
}

/** Deep-freezes a registered definition so consumers cannot mutate shared content. */
export function freezeEntity<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) freezeEntity(child);
  }
  return value;
}
