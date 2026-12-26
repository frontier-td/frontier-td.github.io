import { describe, expect, it } from 'vitest';
import { ChunkedWorld } from './world';
import { Simulation } from './simulation';
import { buildRules, normalizeRules } from './rules';
import {
  DEFAULT_WORLD_GEN,
  WORLD_BIOMES,
  WORLD_GEN_LIMITS,
  biomeName,
  expectedDepositsPerChunk,
  sanitizeWorldGen,
  worldGenEqual,
  worldGenFeatureLabels,
  worldGenFor,
  worldGenIsDefault,
} from './worldGen';
import {
  WORLD_SEED_PRESETS,
  matchWorldSeedPreset,
  worldGenSummary,
  worldSeedPreset,
  worldSeedPresetFeatures,
} from './worldPresets';
import { buildArcadeRules, buildLocalPlayRules, buildMultiplayerRules, DEFAULT_LOBBY_STATE, localPlayWorldGen, type LobbyState } from '../lobby';
import { applyLobbySettingsInput, createLobbySettings, rulesForLobby } from '../multiplayer/protocol';
import { GUIDE_BY_ID } from '../ui/common/guide';
import type { GameRules } from './types';

function rules(over: Partial<GameRules> = {}): GameRules {
  return {
    presetId: 'world-test',
    presetName: 'World Test',
    startingCredits: 1000,
    baseHealth: 2000,
    totalWaves: 10,
    aircraftEnabled: false,
    enemyScaling: 1,
    seed: 104729,
    ...over,
  };
}

function scanWorld(seed: number, worldGen?: Partial<typeof DEFAULT_WORLD_GEN>, radius = 2) {
  const world = new ChunkedWorld(seed, undefined, worldGen);
  let hazards = 0;
  let rough = 0;
  const biomes = new Set<number>();
  for (let cy = -radius; cy <= radius; cy++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const chunk = world.getChunk(cx, cy);
      for (let i = 0; i < chunk.terrain.length; i++) {
        biomes.add(chunk.biome[i]);
        if (chunk.terrain[i] === 2) hazards++;
        else if (chunk.terrain[i] === 1) rough++;
      }
    }
  }
  const all = [...world.deposits.values()];
  return {
    world,
    hazards,
    rough,
    biomes,
    randomDeposits: all.filter((d) => !d.starter).length,
    starterDeposits: all.filter((d) => d.starter).length,
    obstacles: world.obstacles.size,
  };
}

describe('configurable world-generation rates', () => {
  it('sanitises, clamps and compares world generation settings', () => {
    expect(sanitizeWorldGen(undefined)).toEqual(DEFAULT_WORLD_GEN);
    expect(sanitizeWorldGen(null)).toEqual(DEFAULT_WORLD_GEN);
    expect(worldGenFor({})).toEqual(DEFAULT_WORLD_GEN);
    expect(worldGenFor({ worldGen: { depositRate: 0 } })).toEqual({ ...DEFAULT_WORLD_GEN, depositRate: 0 });
    expect(sanitizeWorldGen({ depositRate: 99, obstacleRate: -5, hazardRate: 9, starterDeposits: 99 })).toEqual({
      depositRate: WORLD_GEN_LIMITS.depositRate.max,
      obstacleRate: WORLD_GEN_LIMITS.obstacleRate.min,
      hazardRate: WORLD_GEN_LIMITS.hazardRate.max,
      starterDeposits: WORLD_GEN_LIMITS.starterDeposits.max,
    });
    // Snap to declared steps.
    expect(sanitizeWorldGen({ depositRate: 1.26, obstacleRate: 0.74, hazardRate: 1.04, starterDeposits: 2.6 })).toEqual({
      depositRate: 1.3,
      obstacleRate: 0.7,
      hazardRate: 1,
      starterDeposits: 3,
    });
    expect(worldGenEqual({ depositRate: 1 }, DEFAULT_WORLD_GEN)).toBe(true);
    expect(worldGenEqual({ depositRate: 2 }, DEFAULT_WORLD_GEN)).toBe(false);
    expect(worldGenIsDefault(undefined)).toBe(true);
    expect(worldGenIsDefault({ hazardRate: 1.5 })).toBe(false);
    // Optional fixed biome: retained when valid, omitted when missing/invalid, compared for equality.
    expect(sanitizeWorldGen({ depositRate: 1.5, biome: 5 })).toEqual({ ...DEFAULT_WORLD_GEN, depositRate: 1.5, biome: 5 });
    expect(sanitizeWorldGen({ biome: 9 as unknown as 5 }).biome).toBeUndefined();
    expect(sanitizeWorldGen({ biome: 'volcanic' as unknown as 5 }).biome).toBeUndefined();
    expect(worldGenEqual({ biome: 5 }, { biome: 5 })).toBe(true);
    expect(worldGenEqual({ biome: 5 }, { biome: 6 })).toBe(false);
    expect(worldGenEqual({ biome: 5 }, DEFAULT_WORLD_GEN)).toBe(false);
    expect(worldGenIsDefault({ biome: 5 })).toBe(false);
    expect(worldGenFeatureLabels({ biome: 5 }).join(' | ')).toMatch(/Volcanic biome everywhere/);
    expect(worldGenSummary({ ...DEFAULT_WORLD_GEN, biome: 5 })).toMatch(/Volcanic biome/);
    expect(biomeName(5)).toBe('Volcanic');
    expect(biomeName(undefined)).toBeNull();
    expect(WORLD_BIOMES.map((b) => b.id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(expectedDepositsPerChunk({ depositRate: 2 })).toBeCloseTo(1.48, 2);
    expect(worldGenFeatureLabels(DEFAULT_WORLD_GEN).join(' | ')).toMatch(/Resource deposits ×1\.0.*4 starter deposits/);
    expect(worldGenFeatureLabels({ depositRate: 0, obstacleRate: 0, hazardRate: 0, starterDeposits: 0 }).join(' | ')).toMatch(/No random resource deposits.*No natural formations.*No lava or swamp pools.*No starter deposits/);
  });

  it('changes deposit, starter, obstacle and hazard spawn rates deterministically while keeping seed reproducibility', () => {
    // Same seed + same config is deterministic.
    const a = scanWorld(104729, DEFAULT_WORLD_GEN);
    const b = scanWorld(104729, DEFAULT_WORLD_GEN);
    expect(a.randomDeposits).toBe(b.randomDeposits);
    expect(a.obstacles).toBe(b.obstacles);
    expect(a.hazards).toBe(b.hazards);

    // Resource deposit spawn rate: 0 = no random deposits, higher rate = more formations.
    const noDeposits = scanWorld(104729, { depositRate: 0, starterDeposits: 0 });
    expect(noDeposits.randomDeposits).toBe(0);
    expect(noDeposits.starterDeposits).toBe(0);
    const lowDeposits = scanWorld(104729, { depositRate: 0.5 });
    const normalDeposits = scanWorld(104729, { depositRate: 1 });
    const richDeposits = scanWorld(104729, { depositRate: 3 });
    expect(lowDeposits.randomDeposits).toBeLessThanOrEqual(normalDeposits.randomDeposits);
    expect(richDeposits.randomDeposits).toBeGreaterThan(normalDeposits.randomDeposits);
    expect(richDeposits.randomDeposits).toBeGreaterThan(lowDeposits.randomDeposits + 10);
    // Starter deposits are configurable independently (0–4).
    expect(scanWorld(424242, { starterDeposits: 0 }).starterDeposits).toBe(0);
    expect(scanWorld(424242, { starterDeposits: 2 }).starterDeposits).toBe(2);
    expect(scanWorld(424242, { starterDeposits: 4 }).starterDeposits).toBe(4);

    // Obstacle formations: 0 removes them; higher rate adds formations.
    const noObstacles = scanWorld(777777, { obstacleRate: 0 });
    expect(noObstacles.obstacles).toBe(0);
    const normalObstacles = scanWorld(777777, { obstacleRate: 1 });
    const denseObstacles = scanWorld(777777, { obstacleRate: 2 });
    expect(normalObstacles.obstacles).toBeGreaterThan(0);
    expect(denseObstacles.obstacles).toBeGreaterThan(normalObstacles.obstacles);

    // Natural hazard pools (lava/water): 0 removes them; a high rate spawns far more.
    const noHazards = scanWorld(271828, { hazardRate: 0 });
    expect(noHazards.hazards).toBe(0);
    const normalHazards = scanWorld(271828, { hazardRate: 1 });
    const manyHazards = scanWorld(271828, { hazardRate: 2.2 });
    expect(normalHazards.hazards).toBeGreaterThan(0);
    expect(manyHazards.hazards).toBeGreaterThan(normalHazards.hazards * 2);

    // A fixed biome overrides the procedural mix everywhere, including near the origin (no sneak grassland).
    const mixed = scanWorld(271828, DEFAULT_WORLD_GEN);
    expect(mixed.biomes.size).toBeGreaterThan(1);
    const volcanic = scanWorld(271828, { ...DEFAULT_WORLD_GEN, hazardRate: 2.2, biome: 5 });
    expect([...volcanic.biomes]).toEqual([5]);
    expect(volcanic.world.biomeAt(0, 0)).toBe(5);
    expect(volcanic.hazards).toBeGreaterThan(0);
    const swamp = scanWorld(314159, { ...DEFAULT_WORLD_GEN, hazardRate: 2, biome: 6 });
    expect([...swamp.biomes]).toEqual([6]);
    expect(swamp.hazards).toBeGreaterThan(0);
    const grassland = scanWorld(271828, { ...DEFAULT_WORLD_GEN, biome: 0 });
    expect([...grassland.biomes]).toEqual([0]);
    expect(grassland.hazards).toBe(0);
  });

  it('carries worldGen through GameRules, saves, local rules and multiplayer lobby settings', () => {
    const custom = { depositRate: 2.4, obstacleRate: 0.6, hazardRate: 1.7, starterDeposits: 2, biome: 5 as const };
    const built = buildRules('custom', 'Custom', { startingCredits: 900, baseHealth: 2200, totalWaves: 10, aircraftEnabled: false, enemyScaling: 1 }, 424242, custom);
    expect(built.worldGen).toEqual(custom);
    expect(normalizeRules({ ...built, worldGen: { depositRate: 99 } as typeof custom }).worldGen).toEqual({ ...DEFAULT_WORLD_GEN, depositRate: 3 });
    expect(normalizeRules({ ...built, worldGen: undefined }).worldGen).toEqual(DEFAULT_WORLD_GEN);
    // Legacy rules without worldGen get defaults.
    const legacy = rules();
    expect(worldGenFor(legacy)).toEqual(DEFAULT_WORLD_GEN);

    // Simulation generates its world from rules.worldGen and keeps it through save/load.
    const sim = new Simulation({ ...built, totalWaves: 0 });
    expect(sim.world.worldGen).toEqual(custom);
    const restored = Simulation.fromSerialized(JSON.parse(JSON.stringify(sim.serialize())));
    expect(restored.world.worldGen).toEqual(custom);
    expect(restored.world.seed).toBe(424242);

    // Local Play state stores preset/custom world rates separately from rules and applies them.
    const state: LobbyState = { ...DEFAULT_LOBBY_STATE, localSeed: 104729, localWorldGen: custom, localRules: { startingCredits: 900, baseHealth: 2000, totalWaves: 10, aircraftEnabled: true, enemyScaling: 1 } };
    expect(localPlayWorldGen(state)).toEqual(custom);
    const localRules = buildLocalPlayRules(state);
    expect(localRules.seed).toBe(104729);
    expect(localRules.worldGen).toEqual(custom);
    expect(localRules.aircraftEnabled).toBe(true);
    // Arcade defaults keep default rates.
    expect(buildArcadeRules('quick-survival', 123).worldGen).toEqual(DEFAULT_WORLD_GEN);

    // Multiplayer: host settings patch carries seed + worldGen; rules for the room keep both.
    const base = createLobbySettings('room-1', normalizeRules(undefined), { maxPlayers: 4 });
    const patched = applyLobbySettingsInput(base, {
      rules: { seed: 271828, aircraftEnabled: true, worldGen: { depositRate: 3, obstacleRate: 0.4, hazardRate: 2.2, starterDeposits: 4 } },
    });
    expect(patched.rules.seed).toBe(271828);
    expect(patched.rules.aircraftEnabled).toBe(true);
    expect(patched.rules.worldGen).toEqual({ depositRate: 3, obstacleRate: 0.4, hazardRate: 2.2, starterDeposits: 4 });
    const finalRules = rulesForLobby(patched);
    expect(finalRules.worldGen).toEqual(patched.rules.worldGen);
    expect(finalRules.seed).toBe(271828);
    // buildMultiplayerRules accepts world config directly too.
    const multi = buildMultiplayerRules('pvp', 314159, { ...DEFAULT_WORLD_GEN, depositRate: 2.2 });
    expect(multi.seed).toBe(314159);
    expect(multi.worldGen?.depositRate).toBe(2.2);
  });
});

describe('preset world seeds', () => {
  it('offers a feature-labelled list of unique seeds that enable their features when chosen', () => {
    expect(WORLD_SEED_PRESETS.length).toBeGreaterThanOrEqual(6);
    const ids = new Set(WORLD_SEED_PRESETS.map((p) => p.id));
    const seeds = new Set(WORLD_SEED_PRESETS.map((p) => p.seed >>> 0));
    expect(ids.size).toBe(WORLD_SEED_PRESETS.length);
    expect(seeds.size).toBe(WORLD_SEED_PRESETS.length);
    expect(worldSeedPreset('mineral-rush')?.name).toBe('Mineral Rush');
    expect(worldSeedPreset('missing')).toBeUndefined();
    for (const preset of WORLD_SEED_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.tagline.length).toBeGreaterThan(0);
      expect(preset.description.length).toBeGreaterThan(0);
      expect(preset.tags.length).toBeGreaterThan(0);
      expect(preset.seed).toBeGreaterThan(0);
      expect(preset.seed).toBeLessThan(0xffffffff);
      const features = worldSeedPresetFeatures(preset);
      expect(features.length).toBeGreaterThanOrEqual(4);
      if (preset.aircraftEnabled === true) expect(features[0]).toMatch(/Aircraft operations enabled/i);
      expect(matchWorldSeedPreset(preset.seed, preset.worldGen, preset.aircraftEnabled ?? false)?.id).toBe(preset.id);
    }
    // Feature-specific presets really carry those rates/features.
    const rush = worldSeedPreset('mineral-rush')!;
    expect(rush.worldGen.depositRate).toBeGreaterThan(2);
    expect(rush.worldGen.starterDeposits).toBe(4);
    const volcanic = worldSeedPreset('volcanic-forge')!;
    expect(volcanic.worldGen.hazardRate).toBeGreaterThan(2);
    expect(volcanic.worldGen.biome).toBe(5);
    expect(worldSeedPresetFeatures(volcanic)).toContain('Volcanic biome everywhere');
    expect(worldSeedPreset('swamp-trove')!.worldGen.biome).toBe(6);
    expect(worldSeedPreset('scorched-earth')!.worldGen.biome).toBe(5);
    // Non-biome presets keep mixed procedural biomes.
    expect(worldSeedPreset('standard-frontier')!.worldGen.biome).toBeUndefined();
    expect(worldSeedPreset('mineral-rush')!.worldGen.biome).toBeUndefined();
    const skyfall = worldSeedPreset('skyfall-basin')!;
    expect(skyfall.aircraftEnabled).toBe(true);
    expect(worldSeedPresetFeatures(skyfall)).toContain('Aircraft operations enabled');
    const barren = worldSeedPreset('barren-frontier')!;
    expect(barren.worldGen.depositRate).toBeLessThan(1);
    // Matching requires the seed, rates and aircraft feature to agree.
    expect(matchWorldSeedPreset(skyfall.seed, skyfall.worldGen, false)).toBeUndefined();
    expect(matchWorldSeedPreset(skyfall.seed, { ...skyfall.worldGen, depositRate: 1 }, true)).toBeUndefined();
    expect(matchWorldSeedPreset(123, DEFAULT_WORLD_GEN, false)).toBeUndefined();
    expect(worldGenSummary(rush.worldGen)).toMatch(/Deposits ×3\.0.*Formations ×0\.4.*Hazards ×0\.8.*4 starter/);
    // The Field Guide documents preset seeds and configurable spawn rates.
    expect(GUIDE_BY_ID['world-gen']).toBeDefined();
    expect(GUIDE_BY_ID['world-gen'].how.join(' ')).toMatch(/offline.*online|Local Play.*pre-game lobby/i);
  });

  it('generates measurably different feature profiles for each preset seed', () => {
    const stats = Object.fromEntries(WORLD_SEED_PRESETS.map((p) => [p.id, scanWorld(p.seed, p.worldGen)]));
    // Mineral Rush should out-produce Barren Frontier in random deposits and starter deposits.
    expect(stats['mineral-rush'].randomDeposits).toBeGreaterThan(stats['barren-frontier'].randomDeposits + 10);
    expect(stats['mineral-rush'].starterDeposits).toBe(4);
    expect(stats['barren-frontier'].starterDeposits).toBe(2);
    // Fortress Basin and Mineral Rush show obstacle density extremes.
    expect(stats['fortress-basin'].obstacles).toBeGreaterThan(stats['mineral-rush'].obstacles * 2);
    // Volcanic Forge is genuinely Volcanic everywhere — never grassland — with vastly more lava pools.
    expect([...stats['volcanic-forge'].biomes]).toEqual([5]);
    expect(stats['volcanic-forge'].hazards).toBeGreaterThan(stats['skyfall-basin'].hazards * 5);
    expect(stats['volcanic-forge'].hazards).toBeGreaterThan(stats['barren-frontier'].hazards * 5);
    // Swamp Trove and Scorched Earth deliver their named biomes too.
    expect([...stats['swamp-trove'].biomes]).toEqual([6]);
    expect([...stats['scorched-earth'].biomes]).toEqual([5]);
    expect(stats['scorched-earth'].hazards).toBeGreaterThan(stats['skyfall-basin'].hazards * 5);
    // Mixed presets still generate multiple biomes around the spawn region.
    expect(stats['standard-frontier'].biomes.size).toBeGreaterThan(1);
    // Different seeds actually generate different terrain/biome layouts.
    const a = scanWorld(424242, DEFAULT_WORLD_GEN);
    const b = scanWorld(104729, DEFAULT_WORLD_GEN);
    expect(a.hazards).not.toBe(b.hazards);
    expect(a.obstacles).not.toBe(b.obstacles);
  });
});
