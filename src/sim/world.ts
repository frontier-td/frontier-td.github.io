import type { BiomeId, Coord, Deposit, Obstacle, ObstacleKind, ResourceType, SerializedWorld, TerrainKind, WorldGenConfig } from './types';
import { RNG } from '../engine/math/rng';
import { coreRegistry } from '../Game/Content/coreContent';
import { localId } from '../Game/Content/ContentIdentifier';
import { sanitizeWorldGen } from './worldGen';

// ---------------------------------------------------------------------------
// Chunked, effectively limitless square-grid world
// ---------------------------------------------------------------------------

export const CHUNK_SIZE = 32;
export const CHUNK_SHIFT = 5;
export const CHUNK_MASK = CHUNK_SIZE - 1;
export const CHUNK_CELLS = CHUNK_SIZE * CHUNK_SIZE;

export const BASE_W = 4;
export const BASE_H = 4;

/** Deployment / starting area constants. */
export const CLEARING_RADIUS = 8;
export const DEPLOY_ZONE_RADIUS = 9;
/** Starting revealed square: cells from -DEPLOY_REVEAL_RADIUS to +DEPLOY_REVEAL_RADIUS. */
export const DEPLOY_REVEAL_RADIUS = 15;
/** The base may be founded anywhere in the starting bounds, inset by 2 cells for spawning. */
export const DEPLOY_INSET = 2;
export const DEPLOY_ANCHOR_MIN = -DEPLOY_REVEAL_RADIUS + DEPLOY_INSET;
export const DEPLOY_ANCHOR_MAX_X = DEPLOY_REVEAL_RADIUS - DEPLOY_INSET - (BASE_W - 1);
export const DEPLOY_ANCHOR_MAX_Y = DEPLOY_REVEAL_RADIUS - DEPLOY_INSET - (BASE_H - 1);
export const INITIAL_EXPLORE_RADIUS = 20;
export const EXPLORE_STEP = 6;
/** First survey ring cost in credits; each further ring grows by EXPLORE_COST_GROWTH. */
export const EXPLORE_BASE_COST = 120;
export const EXPLORE_COST_GROWTH = 1.6;
export const WORLD_PAN_LIMIT = 2000;

/** Purchase price of the next survey ring when the player has already bought `tier` rings. */
export function exploreCostForTier(tier: number): number {
  const t = Math.max(0, Math.floor(Number.isFinite(tier) ? tier : 0));
  const raw = EXPLORE_BASE_COST * Math.pow(EXPLORE_COST_GROWTH, t);
  return Number.isFinite(raw) ? Math.min(Number.MAX_SAFE_INTEGER, Math.round(raw)) : Number.MAX_SAFE_INTEGER;
}

// Biome names come from the Terrain domain definitions in src/Game/Content/core/Terrain.
export const BIOME_NAMES: Record<BiomeId, string> = (() => {
  const out: Record<number, string> = {};
  for (const biome of coreRegistry.terrain.biomes()) out[Number(biome.index)] = biome.name;
  return out as Record<BiomeId, string>;
})();

export const BIOME_ORDER: BiomeId[] = [0, 1, 2, 3, 4, 5, 6];

export interface ResourceInfo {
  name: string;
  color: number;
  css: string;
}

// Resource definitions are data-driven (Resources domain). Legacy bare core ids
// resolve through the registry; the facade keeps the existing lookup API.
export const RESOURCE_INFO: Record<ResourceType, ResourceInfo> = new Proxy({} as Record<ResourceType, ResourceInfo>, {
  get(_t, prop) {
    if (typeof prop !== 'string') return undefined;
    const def = coreRegistry.resources.get(prop);
    return def ? { name: def.name, color: Number(def.color), css: String(def.css) } : undefined;
  },
  has(_t, prop) {
    return typeof prop === 'string' && coreRegistry.resources.has(prop);
  },
  ownKeys() {
    return coreRegistry.resources.ordered().map((def) => localId(def.id));
  },
  getOwnPropertyDescriptor(_t, prop) {
    if (typeof prop !== 'string') return undefined;
    const def = coreRegistry.resources.get(prop);
    if (!def) return undefined;
    return { enumerable: true, configurable: true, value: { name: def.name, color: Number(def.color), css: String(def.css) } };
  },
});

export const RESOURCE_ORDER: ResourceType[] = coreRegistry.resources.ordered().map((def) => localId(def.id));
coreRegistry.subscribe(() => {
  RESOURCE_ORDER.length = 0;
  RESOURCE_ORDER.push(...coreRegistry.resources.ordered().map((def) => localId(def.id)));
});

// ---------------------------------------------------------------------------
// Deterministic noise helpers
// ---------------------------------------------------------------------------

export function hashU32(a: number, b: number, c = 0, d = 0): number {
  let h = 0x9e3779b9 ^ Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h ^= Math.imul(c | 0, 0x9e3779b1) ^ Math.imul(d | 0, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hash01(x: number, y: number, seed = 0): number {
  return hashU32(x, y, seed) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Smooth value noise in [0, 1]. */
export function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const a = hash01(x0, y0, seed);
  const b = hash01(x0 + 1, y0, seed);
  const c = hash01(x0, y0 + 1, seed);
  const d = hash01(x0 + 1, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function chunkCoord(v: number): number {
  return v >> CHUNK_SHIFT;
}

export function localCoord(v: number): number {
  return v & CHUNK_MASK;
}

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

/** Attachment neighbourhood for engineered terrain: orthogonally or diagonally adjacent. */
export const TERRAIN_ATTACH_DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Generated terrain hazard type: volcanic pools are lava sources, swamp deep pools are water sources. */
export function naturalHazardTypeFor(biome: BiomeId, terrain: TerrainKind): 'lava' | 'water' | null {
  if (terrain !== 2) return null;
  if (biome === 5) return 'lava';
  if (biome === 6) return 'water';
  return null;
}

export function inClearing(x: number, y: number): boolean {
  return Math.max(Math.abs(x), Math.abs(y)) <= CLEARING_RADIUS;
}

// ---------------------------------------------------------------------------
// Biomes
// ---------------------------------------------------------------------------

const REGION_SIZE = 52;

function regionBiome(seed: number, rx: number, ry: number): BiomeId {
  if (rx === 0 && ry === 0) return 0; // origin region is always temperate grassland
  return (hashU32(rx, ry, seed ^ 0x9e3779b9) % 7) as BiomeId;
}

/** Coherent Voronoi biome regions with warped, natural-looking borders. */
export function biomeAt(seed: number, x: number, y: number): BiomeId {
  const wx = x + 0.5;
  const wy = y + 0.5;
  if (Math.max(Math.abs(wx), Math.abs(wy)) <= CLEARING_RADIUS + 1) return 0;
  const warpX = (valueNoise(wx * 0.035, wy * 0.035, seed ^ 0x51a7) - 0.5) * 16;
  const warpY = (valueNoise(wy * 0.035 + 31.7, wx * 0.035 - 12.3, seed ^ 0x91b3) - 0.5) * 16;
  const px = wx + warpX;
  const py = wy + warpY;
  const rx = Math.floor(px / REGION_SIZE);
  const ry = Math.floor(py / REGION_SIZE);
  let best = Infinity;
  let biome: BiomeId = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const crx = rx + ox;
      const cry = ry + oy;
      const jx = (hash01(crx, cry, seed ^ 0x1111) - 0.5) * REGION_SIZE * 0.72;
      const jy = (hash01(crx, cry, seed ^ 0x2222) - 0.5) * REGION_SIZE * 0.72;
      const fx = (crx + 0.5) * REGION_SIZE + jx;
      const fy = (cry + 0.5) * REGION_SIZE + jy;
      const d = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      if (d < best) {
        best = d;
        biome = regionBiome(seed, crx, cry);
      }
    }
  }
  return biome;
}

/** Natural hazard probability threshold: rate 1 keeps base behaviour, 0 removes hazards, higher rates spawn more. */
function hazardThreshold(base: number, hazardRate: number): number {
  if (hazardRate === 1) return base;
  return Math.max(0.05, Math.min(1, 1 - (1 - base) * hazardRate));
}

function terrainFor(seed: number, x: number, y: number, biome: BiomeId, hazardRate = 1): TerrainKind {
  if (inClearing(x, y)) return 0;
  const n = valueNoise((x + 0.5) * 0.085 + biome * 17.3, (y + 0.5) * 0.085 - biome * 9.1, seed ^ 0x77aa);
  if (biome === 5) {
    const lava = valueNoise((x + 0.5) * 0.1 + 91.2, (y + 0.5) * 0.1 - 44.4, seed ^ 0x5151);
    if (lava > hazardThreshold(0.79, hazardRate)) return 2;
    return n > 0.6 ? 1 : 0;
  }
  if (biome === 6) {
    const pool = valueNoise((x + 0.5) * 0.095 - 77.7, (y + 0.5) * 0.095 + 13.3, seed ^ 0x6161);
    if (pool > hazardThreshold(0.81, hazardRate)) return 2;
    return n > 0.5 ? 1 : 0;
  }
  switch (biome) {
    case 0:
      return n > 0.72 ? 1 : 0;
    case 1:
      return n > 0.56 ? 1 : 0;
    case 2:
      return n > 0.6 ? 1 : 0;
    case 3:
      return n > 0.63 ? 1 : 0;
    case 4:
      return n > 0.5 ? 1 : 0;
    default:
      return 0;
  }
}

// ---------------------------------------------------------------------------
// Resources, obstacles and starter deposits
// ---------------------------------------------------------------------------

const BIOME_RESOURCES: Record<BiomeId, ResourceType[]> = {
  0: ['iron', 'copper', 'fuel', 'energy_crystal'],
  1: ['copper', 'fuel', 'rare_earth', 'tungsten'],
  2: ['energy_crystal', 'titanium', 'rare_earth', 'copper'],
  3: ['titanium', 'rare_earth', 'quantum', 'tungsten'],
  4: ['iron', 'tungsten', 'titanium', 'rare_earth'],
  5: ['fuel', 'tungsten', 'quantum', 'advanced_alloy'],
  6: ['energy_crystal', 'fuel', 'quantum', 'copper'],
};

const OBSTACLE_KIND_BY_BIOME: Record<BiomeId, ObstacleKind> = {
  0: 'rock',
  1: 'rock',
  2: 'ice',
  3: 'crater_rock',
  4: 'rock',
  5: 'obsidian',
  6: 'vegetation',
};

const OBSTACLE_NAMES: Record<ObstacleKind, [string, string]> = {
  rock: ['Boulder', 'Rock Formation'],
  ice: ['Ice Chunk', 'Ice Shelf'],
  crater_rock: ['Crater Outcrop', 'Lunar Formation'],
  obsidian: ['Obsidian Shard', 'Obsidian Spire'],
  vegetation: ['Dense Thicket', 'Tangled Grove'],
};

const OBSTACLE_DENSITY: Record<BiomeId, [number, number]> = {
  0: [2, 3],
  1: [2, 3],
  2: [2, 4],
  3: [2, 4],
  4: [4, 6],
  5: [3, 4],
  6: [3, 5],
};

const DESTRUCTIBLE_CHANCE: Record<BiomeId, number> = {
  0: 0.34,
  1: 0.3,
  2: 0.62,
  3: 0.32,
  4: 0.24,
  5: 0.22,
  6: 0.78,
};

interface StarterDepositDef {
  deposit: Deposit;
}

const STARTER_SPECS: { ox: number; oy: number; resource: ResourceType; shape: Coord[] }[] = [
  { ox: 10, oy: 4, resource: 'iron', shape: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] },
  { ox: -11, oy: 6, resource: 'copper', shape: [{ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }] },
  { ox: 5, oy: -12, resource: 'energy_crystal', shape: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: -1 }] },
  { ox: -12, oy: -8, resource: 'tungsten', shape: [{ x: 0, y: 0 }, { x: -1, y: 1 }] },
];

// ---------------------------------------------------------------------------
// Chunk data
// ---------------------------------------------------------------------------

export class Chunk {
  readonly cx: number;
  readonly cy: number;
  readonly key: string;
  readonly biome: Uint8Array;
  readonly terrain: Uint8Array;
  readonly variant: Uint8Array;
  readonly obstacleCells: Map<number, string>;
  readonly depositCells: Map<number, string>;
  version = 1;

  constructor(cx: number, cy: number) {
    this.cx = cx;
    this.cy = cy;
    this.key = `${cx},${cy}`;
    this.biome = new Uint8Array(CHUNK_CELLS);
    this.terrain = new Uint8Array(CHUNK_CELLS);
    this.variant = new Uint8Array(CHUNK_CELLS);
    this.obstacleCells = new Map();
    this.depositCells = new Map();
  }
}

function blobCells(rng: RNG, target: number, maxW = 4, maxH = 3): Coord[] {
  const cells: Coord[] = [{ x: 0, y: 0 }];
  const seen = new Set<string>(['0,0']);
  let guard = 0;
  let minX = 0;
  let maxX = 0;
  let minY = 0;
  let maxY = 0;
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (cells.length < target && guard++ < 80) {
    const base = cells[rng.int(0, cells.length)];
    const [dx, dy] = dirs[rng.int(0, 4)];
    const nx = base.x + dx;
    const ny = base.y + dy;
    const nMinX = Math.min(minX, nx);
    const nMaxX = Math.max(maxX, nx);
    const nMinY = Math.min(minY, ny);
    const nMaxY = Math.max(maxY, ny);
    if (nMaxX - nMinX + 1 > maxW || nMaxY - nMinY + 1 > maxH) continue;
    const key = `${nx},${ny}`;
    if (seen.has(key)) continue;
    seen.add(key);
    cells.push({ x: nx, y: ny });
    minX = nMinX;
    maxX = nMaxX;
    minY = nMinY;
    maxY = nMaxY;
  }
  return cells;
}

function normalizeBlob(cells: Coord[]): Coord[] {
  const minX = Math.min(...cells.map((c) => c.x));
  const minY = Math.min(...cells.map((c) => c.y));
  return cells.map((c) => ({ x: c.x - minX, y: c.y - minY }));
}

export interface DamageObstacleResult {
  hit: boolean;
  destroyed: boolean;
  applied: number;
  remaining: number;
}

// ---------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------

export class ChunkedWorld {
  readonly seed: number;
  /** Sanitised world-generation feature rates used for every generated chunk. */
  readonly worldGen: WorldGenConfig;
  readonly chunks = new Map<string, Chunk>();
  readonly obstacles = new Map<string, Obstacle>();
  readonly deposits = new Map<string, Deposit>();
  /** Obstacle id -> modified remaining hp (0 means destroyed). */
  readonly obstacleMods = new Map<string, number>();

  baseX: number | null = null;
  baseY: number | null = null;
  exploreCenterX = 0;
  exploreCenterY = 0;
  exploreRadius = DEPLOY_REVEAL_RADIUS;
  exploreTier = 0;
  deploying = true;
  /** Bumped whenever obstacle occupancy changes. */
  worldVersion = 1;

  private readonly obstacleOrigin = new Map<string, string>(); // obstacle id -> chunk key
  private readonly starterDeposits: StarterDepositDef[] = [];
  private readonly starterCellToDeposit = new Map<string, { id: string; starterIndex: number }>();

  constructor(seed: number, snapshot?: SerializedWorld, worldGen?: Partial<WorldGenConfig>) {
    this.seed = seed >>> 0;
    this.worldGen = sanitizeWorldGen(worldGen);
    // Build the fixed starter deposit layout near the deployment zone (configurable 0–4 deposits).
    STARTER_SPECS.slice(0, this.worldGen.starterDeposits).forEach((spec, index) => {
      const cells = spec.shape.map((c) => ({ x: c.x + spec.ox, y: c.y + spec.oy }));
      const deposit: Deposit = {
        id: `starter-${index}`,
        resource: spec.resource,
        biome: this.worldGen.biome ?? 0,
        name: RESOURCE_INFO[spec.resource].name,
        cells,
        quantity: 1200 + index * 450,
        starter: true,
      };
      this.starterDeposits.push({ deposit });
      for (const c of cells) this.starterCellToDeposit.set(cellKey(c.x, c.y), { id: deposit.id, starterIndex: index });
    });

    if (snapshot) {
      this.baseX = snapshot.baseX;
      this.baseY = snapshot.baseY;
      this.exploreCenterX = snapshot.exploreCenterX;
      this.exploreCenterY = snapshot.exploreCenterY;
      this.exploreRadius = snapshot.exploreRadius;
      this.exploreTier = snapshot.exploreTier ?? 0;
      this.deploying = snapshot.baseX === null;
      for (const [id, hp] of Object.entries(snapshot.obstacleMods ?? {})) this.obstacleMods.set(id, hp);
    }
  }

  // -------------------------------------------------------------------------
  // Chunk access
  // -------------------------------------------------------------------------

  getChunk(cx: number, cy: number): Chunk {
    const key = `${cx},${cy}`;
    const existing = this.chunks.get(key);
    if (existing) return existing;
    const chunk = this.generateChunk(cx, cy);
    this.chunks.set(key, chunk);
    return chunk;
  }

  chunkAtCell(x: number, y: number): Chunk {
    return this.getChunk(chunkCoord(x), chunkCoord(y));
  }

  private generateChunk(cx: number, cy: number): Chunk {
    const chunk = new Chunk(cx, cy);
    const ox = cx * CHUNK_SIZE;
    const oy = cy * CHUNK_SIZE;
    const seed = this.seed;
    const rng = new RNG(hashU32(cx, cy, seed ^ 0x51f15e) || 1);

    // 1. Base biome / terrain raster.
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = ox + lx;
        const y = oy + ly;
        const i = ly * CHUNK_SIZE + lx;
        const biome = this.biomeAtCell(x, y);
        chunk.biome[i] = biome;
        let terrain = terrainFor(seed, x, y, biome, this.worldGen.hazardRate);
        // Keep a guaranteed clear pocket around the origin for base deployment.
        if (inClearing(x, y)) terrain = 0;
        chunk.terrain[i] = terrain;
        chunk.variant[i] = hashU32(x, y, seed ^ 0x3c3c) & 3;
      }
    }

    const reserved = new Set<number>();

    // 2. Starter deposits that overlap this chunk.
    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const x = ox + lx;
        const y = oy + ly;
        const starter = this.starterCellToDeposit.get(cellKey(x, y));
        if (!starter) continue;
        const def = this.starterDeposits[starter.starterIndex];
        if (!def) continue;
        if (!this.deposits.has(def.deposit.id)) this.deposits.set(def.deposit.id, def.deposit);
        const i = ly * CHUNK_SIZE + lx;
        chunk.depositCells.set(i, def.deposit.id);
        chunk.terrain[i] = 0;
        reserved.add(i);
      }
    }

    const cellFree = (x: number, y: number, allowRough: boolean): boolean => {
      if (x < ox || x >= ox + CHUNK_SIZE || y < oy || y >= oy + CHUNK_SIZE) return false;
      if (inClearing(x, y)) return false;
      const i = (y & CHUNK_MASK) * CHUNK_SIZE + (x & CHUNK_MASK);
      if (reserved.has(i)) return false;
      const t = chunk.terrain[i];
      if (t === 2) return false;
      if (!allowRough && t === 1) return false;
      return true;
    };

    // 3. Random resource deposit formations (multi-cell, colour-coded in renderer).
    // The default rate keeps the original two-roll distribution; other rates scale the
    // expected formations per chunk (~0.7424 × depositRate) with whole guaranteed drops.
    const depositRate = this.worldGen.depositRate;
    let depositCount = 0;
    if (depositRate === 1) {
      depositCount = rng.chance(0.58) ? 1 + (rng.chance(0.28) ? 1 : 0) : 0;
    } else if (depositRate > 0) {
      const expected = 0.7424 * depositRate;
      const guaranteed = Math.floor(expected);
      depositCount = guaranteed + (rng.chance(expected - guaranteed) ? 1 : 0);
    }
    for (let d = 0; d < depositCount; d++) {
      const maxX = ox + CHUNK_SIZE - 4;
      const maxY = oy + CHUNK_SIZE - 3;
      const ax = rng.int(ox + 1, maxX + 1);
      const ay = rng.int(oy + 1, maxY + 1);
      const target = rng.int(2, 5);
      const shape = blobCells(rng, target).map((c) => ({ x: c.x + ax, y: c.y + ay }));
      if (shape.some((c) => !cellFree(c.x, c.y, false))) continue;
      const biome = this.biomeAtCell(ax, ay);
      const pool = BIOME_RESOURCES[biome];
      const resource = pool[rng.int(0, pool.length)];
      const id = `${cx}:${cy}:dep:${d}`;
      const deposit: Deposit = {
        id,
        resource,
        biome,
        name: RESOURCE_INFO[resource].name,
        cells: shape,
        quantity: 320 + shape.length * 180 + Math.floor(rng.next() * 260),
        starter: false,
      };
      for (const c of shape) {
        const i = localCoord(c.y) * CHUNK_SIZE + localCoord(c.x);
        chunk.depositCells.set(i, id);
        chunk.terrain[i] = 0;
        reserved.add(i);
      }
      this.deposits.set(id, deposit);
    }

    // 4. Natural obstacle formations (multi-cell, irregular blobs inside this chunk).
    const baseDensity = OBSTACLE_DENSITY[this.biomeAtCell(ox + 16, oy + 16)];
    const obstacleRate = this.worldGen.obstacleRate;
    let obstacleCount: number;
    if (obstacleRate === 1) {
      obstacleCount = rng.int(baseDensity[0], baseDensity[1] + 1);
    } else if (obstacleRate <= 0) {
      obstacleCount = 0;
    } else {
      const scaledMin = Math.floor(baseDensity[0] * obstacleRate);
      const scaledMax = Math.max(scaledMin, Math.round(baseDensity[1] * obstacleRate));
      if (scaledMax <= scaledMin) {
        const extraChance = Math.max(0, Math.min(1, baseDensity[1] * obstacleRate - scaledMin));
        obstacleCount = scaledMin + (rng.chance(extraChance) ? 1 : 0);
      } else {
        obstacleCount = rng.int(scaledMin, scaledMax + 1);
      }
    }
    for (let k = 0; k < obstacleCount; k++) {
      const target = k === 0 ? rng.int(4, 9) : rng.int(1, 8);
      const maxW = target >= 6 ? 4 : 3;
      const maxH = target >= 6 ? 4 : 3;
      const shape0 = normalizeBlob(blobCells(rng, target, maxW, maxH));
      const w = Math.max(...shape0.map((c) => c.x)) + 1;
      const h = Math.max(...shape0.map((c) => c.y)) + 1;
      const ax = rng.int(ox, ox + CHUNK_SIZE - w + 1);
      const ay = rng.int(oy, oy + CHUNK_SIZE - h + 1);
      const shape = shape0.map((c) => ({ x: c.x + ax, y: c.y + ay }));
      if (shape.some((c) => !cellFree(c.x, c.y, true))) continue;
      const biome = biomeAt(seed, ax, ay);
      const id = `${cx}:${cy}:obs:${k}`;
      const kind = OBSTACLE_KIND_BY_BIOME[biome];
      const destructible = rng.chance(DESTRUCTIBLE_CHANCE[biome] * (shape.length >= 6 ? 0.55 : 1));
      const maxHp = Math.round((70 + shape.length * 42) * (biome === 4 ? 1.25 : 1));
      const mod = this.obstacleMods.get(id);
      if (mod !== undefined && mod <= 0) continue; // destroyed in a previous session
      const hp = mod !== undefined ? Math.max(1, Math.min(maxHp, mod)) : maxHp;
      const names = OBSTACLE_NAMES[kind];
      const obstacle: Obstacle = {
        id,
        kind,
        biome,
        name: shape.length === 1 ? names[0] : `${names[1]} (${shape.length} cells)`,
        cells: shape,
        destructible,
        hp,
        maxHp,
        armour: destructible ? (biome === 4 ? 0.35 : 0.2) : 0,
      };
      this.obstacles.set(id, obstacle);
      this.obstacleOrigin.set(id, chunk.key);
      for (const c of shape) {
        const i = localCoord(c.y) * CHUNK_SIZE + localCoord(c.x);
        chunk.obstacleCells.set(i, id);
        reserved.add(i);
      }
    }
    return chunk;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  revealRadius(): number {
    return this.deploying ? DEPLOY_REVEAL_RADIUS : this.exploreRadius;
  }

  isExplored(x: number, y: number): boolean {
    const r = this.deploying ? DEPLOY_REVEAL_RADIUS : this.exploreRadius;
    const cx = this.deploying ? 0 : this.exploreCenterX;
    const cy = this.deploying ? 0 : this.exploreCenterY;
    return Math.abs(x - cx) <= r && Math.abs(y - cy) <= r;
  }

  discoveredDeposit(x: number, y: number): Deposit | null {
    if (!this.isExplored(x, y)) return null;
    const chunk = this.chunkAtCell(x, y);
    const id = chunk.depositCells.get(localCoord(y) * CHUNK_SIZE + localCoord(x));
    return id ? this.deposits.get(id) ?? null : null;
  }

  /** Biome at a world cell: the configured fixed biome, or the procedural Voronoi region. */
  private biomeAtCell(x: number, y: number): BiomeId {
    const forced = this.worldGen.biome;
    if (forced !== undefined) return forced;
    return biomeAt(this.seed, x, y);
  }

  biomeAt(x: number, y: number): BiomeId {
    const chunk = this.chunkAtCell(x, y);
    return chunk.biome[localCoord(y) * CHUNK_SIZE + localCoord(x)] as BiomeId;
  }

  terrainAt(x: number, y: number): TerrainKind {
    const chunk = this.chunkAtCell(x, y);
    return chunk.terrain[localCoord(y) * CHUNK_SIZE + localCoord(x)] as TerrainKind;
  }

  /** Natural hazard type at a cell (volcanic pool = lava source, swamp deep pool = water source). */
  naturalHazardAt(x: number, y: number): 'lava' | 'water' | null {
    const chunk = this.chunkAtCell(x, y);
    const i = localCoord(y) * CHUNK_SIZE + localCoord(x);
    return naturalHazardTypeFor(chunk.biome[i] as BiomeId, chunk.terrain[i] as TerrainKind);
  }

  variantAt(x: number, y: number): number {
    const chunk = this.chunkAtCell(x, y);
    return chunk.variant[localCoord(y) * CHUNK_SIZE + localCoord(x)];
  }

  obstacleAt(x: number, y: number): Obstacle | null {
    const chunk = this.chunkAtCell(x, y);
    const id = chunk.obstacleCells.get(localCoord(y) * CHUNK_SIZE + localCoord(x));
    return id ? this.obstacles.get(id) ?? null : null;
  }

  depositAt(x: number, y: number): Deposit | null {
    const chunk = this.chunkAtCell(x, y);
    const id = chunk.depositCells.get(localCoord(y) * CHUNK_SIZE + localCoord(x));
    return id ? this.deposits.get(id) ?? null : null;
  }

  /** Natural passability ignoring player structures. */
  isPassableTerrain(x: number, y: number): boolean {
    const chunk = this.chunkAtCell(x, y);
    const i = localCoord(y) * CHUNK_SIZE + localCoord(x);
    if (chunk.terrain[i] === 2) return false;
    if (chunk.obstacleCells.has(i)) return false;
    if (chunk.depositCells.has(i)) return false;
    return true;
  }

  isSightBlocked(x: number, y: number): boolean {
    const chunk = this.chunkAtCell(x, y);
    const i = localCoord(y) * CHUNK_SIZE + localCoord(x);
    return chunk.obstacleCells.has(i) || chunk.depositCells.has(i);
  }

  /** Cells inside the explored area that directly border unexplored territory. */
  isBoundaryCell(x: number, y: number): boolean {
    if (!this.isExplored(x, y)) return false;
    return !this.isExplored(x + 1, y) || !this.isExplored(x - 1, y) || !this.isExplored(x, y + 1) || !this.isExplored(x, y - 1);
  }

  /** All deposits with at least one cell within Chebyshev distance `range` of (x, y). */
  depositsNear(x: number, y: number, range: number): Deposit[] {
    const out: Deposit[] = [];
    const minCx = chunkCoord(x - range - 4);
    const maxCx = chunkCoord(x + range + 4);
    const minCy = chunkCoord(y - range - 4);
    const maxCy = chunkCoord(y + range + 4);
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) this.getChunk(cx, cy);
    }
    for (const dep of this.deposits.values()) {
      if (dep.cells.some((c) => Math.max(Math.abs(c.x - x), Math.abs(c.y - y)) <= range)) out.push(dep);
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Exploration & base
  // -------------------------------------------------------------------------

  foundBase(ax: number, ay: number): void {
    this.baseX = ax;
    this.baseY = ay;
    this.exploreCenterX = Math.floor(ax + BASE_W / 2);
    this.exploreCenterY = Math.floor(ay + BASE_H / 2);
    this.exploreRadius = INITIAL_EXPLORE_RADIUS;
    this.deploying = false;
  }

  /** Purchased exploration step: reveals more of the world in every direction. */
  exploreOnce(): void {
    this.exploreRadius += EXPLORE_STEP;
    this.exploreTier++;
  }

  /**
   * Clears obstacles/deposits/hazards inside an inclusive rectangle. Used to carve
   * guaranteed base pockets and enemy spawn lanes for divided multiplayer modes.
   */
  carveRect(x0: number, y0: number, x1: number, y1: number): void {
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    const obstacleIds = new Set<string>();
    const depositIds = new Set<string>();
    const c0x = chunkCoord(minX);
    const c1x = chunkCoord(maxX);
    const c0y = chunkCoord(minY);
    const c1y = chunkCoord(maxY);
    for (let cy = c0y; cy <= c1y; cy++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        const chunk = this.getChunk(cx, cy);
        const startX = Math.max(minX, cx * CHUNK_SIZE);
        const endX = Math.min(maxX, cx * CHUNK_SIZE + CHUNK_SIZE - 1);
        const startY = Math.max(minY, cy * CHUNK_SIZE);
        const endY = Math.min(maxY, cy * CHUNK_SIZE + CHUNK_SIZE - 1);
        let changed = false;
        for (let y = startY; y <= endY; y++) {
          for (let x = startX; x <= endX; x++) {
            const i = localCoord(y) * CHUNK_SIZE + localCoord(x);
            const obsId = chunk.obstacleCells.get(i);
            if (obsId) {
              obstacleIds.add(obsId);
              chunk.obstacleCells.delete(i);
              changed = true;
            }
            const depId = chunk.depositCells.get(i);
            if (depId) {
              depositIds.add(depId);
              chunk.depositCells.delete(i);
              changed = true;
            }
            if (chunk.terrain[i] !== 0) {
              chunk.terrain[i] = 0;
              changed = true;
            }
          }
        }
        if (changed) {
          chunk.version++;
          this.worldVersion++;
        }
      }
    }
    // Remove formations that touched the carved area so props/pathing never see partial cells.
    for (const id of obstacleIds) {
      const obs = this.obstacles.get(id);
      if (obs) {
        for (const c of obs.cells) {
          const chunk = this.chunkAtCell(c.x, c.y);
          const i = localCoord(c.y) * CHUNK_SIZE + localCoord(c.x);
          if (chunk.obstacleCells.get(i) === id) {
            chunk.obstacleCells.delete(i);
            chunk.version++;
          }
        }
        this.obstacles.delete(id);
      }
    }
    for (const id of depositIds) {
      const dep = this.deposits.get(id);
      if (dep) {
        for (const c of dep.cells) {
          const chunk = this.chunkAtCell(c.x, c.y);
          const i = localCoord(c.y) * CHUNK_SIZE + localCoord(c.x);
          if (chunk.depositCells.get(i) === id) {
            chunk.depositCells.delete(i);
            chunk.version++;
          }
        }
        this.deposits.delete(id);
      }
    }
    this.worldVersion++;
  }


  exploreSpan(): number {
    return (this.deploying ? DEPLOY_REVEAL_RADIUS : this.exploreRadius) * 2 + 1;
  }

  // -------------------------------------------------------------------------
  // Obstacles
  // -------------------------------------------------------------------------

  damageObstacle(id: string, amount: number, armorPen = 0): DamageObstacleResult {
    const obs = this.obstacles.get(id);
    if (!obs || !obs.destructible) return { hit: false, destroyed: false, applied: 0, remaining: 0 };
    const applied = Math.max(1, amount * (1 - Math.max(0, obs.armour - armorPen)));
    obs.hp -= applied;
    if (obs.hp <= 0) {
      obs.hp = 0;
      this.destroyObstacle(obs);
      return { hit: true, destroyed: true, applied, remaining: 0 };
    }
    this.obstacleMods.set(id, obs.hp);
    return { hit: true, destroyed: false, applied, remaining: obs.hp };
  }

  private destroyObstacle(obs: Obstacle): void {
    this.obstacles.delete(obs.id);
    this.obstacleMods.set(obs.id, 0);
    const originKey = this.obstacleOrigin.get(obs.id);
    for (const c of obs.cells) {
      const chunk = this.chunkAtCell(c.x, c.y);
      const i = localCoord(c.y) * CHUNK_SIZE + localCoord(c.x);
      if (chunk.obstacleCells.get(i) === obs.id) {
        chunk.obstacleCells.delete(i);
        chunk.terrain[i] = 0; // cleared ground is released for movement and construction
        chunk.version++;
      }
    }
    if (originKey) this.worldVersion++;
    else this.worldVersion++;
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  serialize(): SerializedWorld {
    const mods: Record<string, number> = {};
    for (const [id, hp] of this.obstacleMods) mods[id] = Math.round(hp * 100) / 100;
    // Persist partial damage for loaded destructible obstacles too.
    for (const obs of this.obstacles.values()) {
      if (obs.destructible && obs.hp < obs.maxHp && mods[obs.id] === undefined) mods[obs.id] = Math.round(obs.hp * 100) / 100;
    }
    return {
      seed: this.seed,
      baseX: this.baseX,
      baseY: this.baseY,
      exploreCenterX: this.exploreCenterX,
      exploreCenterY: this.exploreCenterY,
      exploreRadius: this.exploreRadius,
      exploreTier: this.exploreTier,
      obstacleMods: mods,
    };
  }
}

/** Convenience helper used by tests and UI. */
export function biomeLabel(id: BiomeId): string {
  return BIOME_NAMES[id];
}
