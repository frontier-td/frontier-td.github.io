import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CHALLENGES,
  SEASONS,
  buildChallengeRules,
  challengeById,
  challengesForSeason,
  currentSeason,
  getChallengeSnapshot,
  getChallengesRevision,
  recordChallengeRun,
  resetChallengeStoreForTests,
  seasonDaysLeft,
  seasonIsActive,
  subscribeChallenges,
  type ChallengeRunSummary,
} from './challenges';
import { createInitialRecord } from './Game/Progression/progressionState';
import { getPlayerProfile, replaceProgressionForTests } from './Game/Progression/profileService';

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  clear(): void {
    this.data.clear();
  }
}

const NOW = Date.parse('2026-12-26T12:00:00Z');
let storage: MemoryStorage;

function run(over: Partial<ChallengeRunSummary> = {}): ChallengeRunSummary {
  return {
    status: 'playing',
    wave: 1,
    wavesCleared: 0,
    totalWaves: 10,
    enemyScaling: 1,
    presetId: 'test',
    baseHealth: 2000,
    baseMaxHealth: 2000,
    baseDamageTaken: 0,
    credits: 0,
    peakCombatTowers: 1,
    turretsBuilt: 1,
    defensesBuilt: 0,
    wallMountsBuilt: 0,
    ammoUsed: ['standard'],
    killsByCategory: {},
    ...over,
  };
}

beforeEach(() => {
  storage = new MemoryStorage();
  (globalThis as unknown as { localStorage: MemoryStorage }).localStorage = storage;
  resetChallengeStoreForTests();
  replaceProgressionForTests(createInitialRecord(1000));
});

afterEach(() => {
  delete (globalThis as unknown as { localStorage?: MemoryStorage }).localStorage;
});

describe('seasonal challenges', () => {
  it('defines the active season with eight unique, rewarding challenges', () => {
    const season = currentSeason(NOW);
    expect(season.id).toBe('season-01');
    expect(season.name).toBe('Iron Horizon');
    expect(seasonIsActive(season, NOW)).toBe(true);
    expect(seasonDaysLeft(season, NOW)).toBeGreaterThan(0);
    expect(seasonDaysLeft(season, Date.parse(season.endsAt) + 1000)).toBe(0);
    expect(SEASONS.length).toBeGreaterThanOrEqual(1);

    const list = challengesForSeason(season.id);
    expect(list).toHaveLength(8);
    expect(new Set(list.map((c) => c.id)).size).toBe(8);
    expect(CHALLENGES).toHaveLength(list.length);
    for (const c of list) {
      expect(c.target).toBeGreaterThan(0);
      expect(c.rewardXp).toBeGreaterThan(0);
      expect(c.brief.length).toBeGreaterThan(10);
      expect(c.hint.length).toBeGreaterThan(10);
    }
    // After the season window closes it is no longer active.
    const ended = Date.parse(season.endsAt) + 24 * 60 * 60 * 1000;
    expect(seasonIsActive(season, ended)).toBe(false);
  });

  it('builds curated rulesets for challenge attempts', () => {
    const def = challengeById('lone-sentry')!;
    const rules = buildChallengeRules(def, 99);
    expect(rules.presetId).toBe('challenge-lone-sentry');
    expect(rules.presetName).toContain('Lone Sentry');
    expect(rules.seed).toBe(99);
    expect(rules.totalWaves).toBe(def.draft.totalWaves);
    expect(rules.startingCredits).toBe(def.draft.startingCredits);
    expect(rules.enemyScaling).toBeCloseTo(def.draft.enemyScaling, 6);
    const veteran = challengeById('veteran-command')!;
    const vetRules = buildChallengeRules(veteran, 7);
    expect(vetRules.enemyScaling).toBeGreaterThanOrEqual(1.15);
    expect(vetRules.totalWaves).toBe(20);
  });

  it('evaluates every challenge from a run summary', () => {
    // Lone Sentry: 8 waves cleared while never fielding more than one combat tower.
    const lone = challengeById('lone-sentry')!;
    expect(lone.evaluate(run({ wavesCleared: 8, peakCombatTowers: 1 }))).toEqual({ value: 8, complete: true });
    expect(lone.evaluate(run({ wavesCleared: 8, peakCombatTowers: 2 })).complete).toBe(false);
    expect(lone.evaluate(run({ wavesCleared: 7, peakCombatTowers: 1 }))).toEqual({ value: 7, complete: false });

    // Untouchable: victory on a 10-wave run with zero base damage taken.
    const clean = challengeById('untouchable')!;
    expect(clean.evaluate(run({ status: 'victory', wavesCleared: 10, totalWaves: 10, baseDamageTaken: 0 }))).toEqual({ value: 1, complete: true });
    expect(clean.evaluate(run({ status: 'victory', wavesCleared: 10, totalWaves: 10, baseDamageTaken: 0.5 })).complete).toBe(false);
    expect(clean.evaluate(run({ status: 'defeat', wavesCleared: 10, totalWaves: 10, baseDamageTaken: 0 })).complete).toBe(false);
    expect(clean.evaluate(run({ status: 'victory', wavesCleared: 5, totalWaves: 5, baseDamageTaken: 0 })).complete).toBe(false);

    // Category kill challenges.
    const cases: Array<[string, string, number]> = [
      ['terrain-tactician', 'hazard', 20],
      ['live-wire', 'shock', 30],
      ['cold-steel', 'blade', 15],
      ['gravity-grave', 'void', 12],
    ];
    for (const [id, category, target] of cases) {
      const def = challengeById(id)!;
      expect(def.evaluate(run({ killsByCategory: { [category]: target } }))).toEqual({ value: target, complete: true });
      const partial = def.evaluate(run({ killsByCategory: { [category]: target - 1 } }));
      expect(partial.value).toBe(target - 1);
      expect(partial.complete).toBe(false);
      // Unrelated kills never count.
      expect(def.evaluate(run({ killsByCategory: { other: 99 } })).value).toBe(0);
    }

    // Ammo Scholar: four distinct equipped ammo types, but only completed by winning a 10+ wave run.
    const ammo = challengeById('ammo-scholar')!;
    const fourAmmo = ['standard', 'tracer', 'armor_piercing', 'high_explosive'];
    expect(ammo.evaluate(run({ status: 'victory', wavesCleared: 10, totalWaves: 10, ammoUsed: fourAmmo }))).toEqual({ value: 4, complete: true });
    expect(ammo.evaluate(run({ status: 'victory', wavesCleared: 10, totalWaves: 10, ammoUsed: fourAmmo.slice(0, 3) })).complete).toBe(false);
    expect(ammo.evaluate(run({ status: 'victory', wavesCleared: 5, totalWaves: 5, ammoUsed: fourAmmo })).complete).toBe(false);
    expect(ammo.evaluate(run({ status: 'playing', wavesCleared: 9, totalWaves: 10, ammoUsed: fourAmmo })).complete).toBe(false);

    // Veteran Command: victory on a 10+ wave run with Veteran-level scaling.
    const veteran = challengeById('veteran-command')!;
    expect(veteran.evaluate(run({ status: 'victory', totalWaves: 20, wavesCleared: 20, enemyScaling: 1.15 }))).toEqual({ value: 1, complete: true });
    expect(veteran.evaluate(run({ status: 'victory', totalWaves: 15, wavesCleared: 15, enemyScaling: 1.0 })).complete).toBe(false);
    expect(veteran.evaluate(run({ status: 'victory', totalWaves: 5, wavesCleared: 5, enemyScaling: 1.15 })).complete).toBe(false);
  });

  it('records best progress per season, awards XP once and persists across reloads', () => {
    let revision = getChallengesRevision();
    const unsubscribe = subscribeChallenges(() => {
      revision++;
    });
    try {
      // Partial progress is stored as a best-ever value and never regresses.
      let notices = recordChallengeRun(run({ killsByCategory: { hazard: 5 } }), NOW);
      expect(notices).toHaveLength(0);
      let snap = getChallengeSnapshot(NOW);
      expect(snap.challenges.find((c) => c.id === 'terrain-tactician')!.value).toBe(5);
      recordChallengeRun(run({ killsByCategory: { hazard: 2 } }), NOW + 1000);
      expect(getChallengeSnapshot(NOW).challenges.find((c) => c.id === 'terrain-tactician')!.value).toBe(5);

      // Completing a challenge awards its XP once and notifies subscribers.
      const beforeXp = getPlayerProfile().totalExperienceEarned;
      const revBefore = revision;
      notices = recordChallengeRun(run({ killsByCategory: { hazard: 20 } }), NOW + 2000);
      expect(notices).toHaveLength(1);
      expect(notices[0].challenge.id).toBe('terrain-tactician');
      expect(notices[0].awardedXp).toBe(challengeById('terrain-tactician')!.rewardXp);
      expect(getPlayerProfile().totalExperienceEarned).toBe(beforeXp + notices[0].awardedXp);
      expect(revision).toBeGreaterThan(revBefore);
      snap = getChallengeSnapshot(NOW);
      expect(snap.completedCount).toBe(1);
      expect(snap.xpEarned).toBe(challengeById('terrain-tactician')!.rewardXp);
      const done = snap.challenges.find((c) => c.id === 'terrain-tactician')!;
      expect(done.completed).toBe(true);
      expect(done.completedAt).toBe(NOW + 2000);
      expect(done.value).toBe(done.target);

      // Re-recording and double-completion attempts never award again.
      const afterXp = getPlayerProfile().totalExperienceEarned;
      notices = recordChallengeRun(run({ killsByCategory: { hazard: 50 } }), NOW + 3000);
      expect(notices).toHaveLength(0);
      expect(getPlayerProfile().totalExperienceEarned).toBe(afterXp);
      expect(getChallengeSnapshot(NOW).challenges.find((c) => c.id === 'terrain-tactician')!.completedAt).toBe(NOW + 2000);

      // A second challenge joins the same season total.
      notices = recordChallengeRun(run({ status: 'victory', wavesCleared: 10, totalWaves: 10, killsByCategory: { shock: 30 } }), NOW + 4000);
      // A one-tower, zero-damage victory also satisfies Lone Sentry.
      expect(notices.map((n) => n.challenge.id)).toEqual(expect.arrayContaining(['untouchable', 'live-wire', 'lone-sentry']));

      // Progress survives a cache reload from localStorage.
      resetChallengeStoreForTests();
      const reloaded = getChallengeSnapshot(NOW + 5000);
      expect(reloaded.challenges.find((c) => c.id === 'terrain-tactician')!.completed).toBe(true);
      expect(reloaded.challenges.find((c) => c.id === 'live-wire')!.completed).toBe(true);
      expect(reloaded.completedCount).toBe(4);
    } finally {
      unsubscribe();
    }
  });

  it('keeps progress separate per season id', () => {
    recordChallengeRun(run({ killsByCategory: { blade: 15 } }), NOW);
    const raw = JSON.parse(storage.getItem('frontier-challenges-v1') || '{}');
    expect(raw.seasons['season-01'].entries['cold-steel'].completedAt).toBe(NOW);
    // Unknown or legacy seasons never leak into the current season view.
    expect(getChallengeSnapshot(NOW).challenges.find((c) => c.id === 'cold-steel')!.completed).toBe(true);
  });
});
