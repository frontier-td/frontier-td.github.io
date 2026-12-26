import { beforeEach, describe, expect, it } from 'vitest';
import { coreRegistry } from '../Content/coreContent';
import type { ResearchStageDef } from '../Content/domainTypes';
import { computeTurretStats, emptyUpgrades, turretCost } from '../../sim/content';
import { researchPointsEarnedForLevels, researchPointsForLevel, xpForLevel, PROGRESSION_CONFIG } from './progressionConfig';
import {
  applyExperienceReward,
  applyResearchPurchase,
  createInitialRecord,
  normalizeProgressionRecord,
  publicPlayerInfo,
} from './progressionState';
import {
  awardAchievement,
  awardExperience,
  getPlayerProfile,
  replaceProgressionForTests,
} from './profileService';
import { analyzeResearchStages, researchManager } from './ResearchService';
import { generateResearchLayout, HUB_ID, type LayoutStageInput } from './researchLayout';
import { resolveModifiersForStages, getTowerResearchModifiers } from './researchEffects';
import { baselineProgressionAchievements, syncProgressionAchievements } from './achievementsBridge';
import { createEmptyLifetimeStats } from '../../achievements';

beforeEach(() => {
  replaceProgressionForTests(createInitialRecord(1000));
});

describe('player progression', () => {
  it('starts new players at level 0 with zero XP and research points', () => {
    const p = getPlayerProfile();
    expect(p.username).toBe('DemoPlayer');
    expect(p.level).toBe(0);
    expect(p.experience).toBe(0);
    expect(p.totalExperienceEarned).toBe(0);
    expect(p.researchPoints).toBe(0);
    expect(p.totalResearchPointsEarned).toBe(0);
    expect(p.totalResearchPointsSpent).toBe(0);
    expect(p.unlockedResearch).toEqual([]);
    expect(p.experienceToNextLevel).toBe(150);
    expect(publicPlayerInfo(p)).toMatchObject({ level: 0, availableResearchPoints: 0, experienceToNextLevel: 150 });
  });

  it('uses the slow quadratic XP curve (150 + 85 × L + 18 × L²)', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((l) => xpForLevel(l))).toEqual([150, 253, 392, 567, 778, 1025, 2373]);
    const custom = { ...PROGRESSION_CONFIG, curve: { ...PROGRESSION_CONFIG.curve, baseXp: 20, perLevelXp: 10, minXp: 10 } };
    const { result } = applyExperienceReward(createInitialRecord(1), { source: 'test', amount: 25, reason: 'custom curve' }, 2, custom);
    expect(result.ok).toBe(true);
    expect(result.levelsGained).toBe(1);
  });

  it('takes far longer to level than the old curve so one match cannot yield dozens of levels', () => {
    // A strong single match (e.g. 20 waves + boss kills + victory) stays in the low single digits.
    const record = createInitialRecord(1);
    const typicalMatchXp = 500;
    const { record: next } = applyExperienceReward(record, { source: 'match', amount: typicalMatchXp, reason: 'Match reward', idempotencyKey: 'match-typical' }, 2);
    expect(next.profile.level).toBe(2);
    // Reaching level 10 now needs over 10,000 XP.
    let cumulative = 0;
    for (let l = 0; l < 10; l++) cumulative += xpForLevel(l);
    expect(cumulative).toBe(10455);
  });

  it('processes multiple level-ups individually with one research point each (430 XP from L0 → level 2, 27 XP, 2 RP)', () => {
    const record = createInitialRecord(1);
    const { record: next, result, notice } = applyExperienceReward(record, { source: 'match', amount: 430, reason: 'Match reward', idempotencyKey: 'match-1' }, 2);
    expect(result.ok).toBe(true);
    expect(next.profile.level).toBe(2);
    expect(next.profile.experience).toBe(27);
    expect(next.profile.experienceToNextLevel).toBe(392);
    expect(next.profile.researchPoints).toBe(2);
    expect(next.profile.totalResearchPointsEarned).toBe(2);
    expect(next.profile.totalExperienceEarned).toBe(430);
    const earned = next.transactions.filter((t) => t.type === 'earned');
    expect(earned).toHaveLength(2);
    expect(earned.map((t) => t.level).sort()).toEqual([1, 2]);
    expect(notice).toMatchObject({ fromLevel: 0, toLevel: 2, researchPoints: 2 });
    // Experience and points are never split across separate transactions.
    expect(next.transactions.length).toBe(2);
  });

  it('grants +2 bonus research points on top of the normal point at every 10th level', () => {
    expect(researchPointsForLevel(1)).toBe(1);
    expect(researchPointsForLevel(9)).toBe(1);
    expect(researchPointsForLevel(10)).toBe(3);
    expect(researchPointsForLevel(20)).toBe(3);
    expect(researchPointsEarnedForLevels(9)).toBe(9);
    expect(researchPointsEarnedForLevels(10)).toBe(12);
    expect(researchPointsEarnedForLevels(20)).toBe(24);
    let cumulative = 0;
    for (let l = 0; l < 10; l++) cumulative += xpForLevel(l);
    let next = createInitialRecord(1);
    let remaining = cumulative;
    let chunk = 0;
    while (remaining > 0) {
      const amount = Math.min(PROGRESSION_CONFIG.rewards.maxSingleReward, remaining);
      next = applyExperienceReward(next, { source: 'match', amount, reason: 'Reach level 10', idempotencyKey: `milestone-10-${chunk++}` }, 2 + chunk).record;
      remaining -= amount;
    }
    expect(next.profile.level).toBe(10);
    expect(next.profile.experience).toBe(0);
    expect(next.profile.researchPoints).toBe(12);
    expect(next.profile.totalResearchPointsEarned).toBe(12);
    expect(next.profile.totalExperienceEarned).toBe(cumulative);
    // Level 10's earned transaction carries the bonus amount (3 instead of 1).
    const levelTen = next.transactions.find((t) => t.type === 'earned' && t.level === 10);
    expect(levelTen).toBeDefined();
    expect(levelTen?.amount).toBe(3);
  });

  it('rejects invalid, negative, oversized and duplicate rewards', () => {
    expect(awardExperience({ source: 'x', amount: -10, reason: 'bad' }).ok).toBe(false);
    expect(awardExperience({ source: 'x', amount: 0, reason: 'bad' }).ok).toBe(false);
    expect(awardExperience({ source: 'x', amount: 1.5, reason: 'bad' }).ok).toBe(false);
    expect(awardExperience({ source: 'x', amount: PROGRESSION_CONFIG.rewards.maxSingleReward + 1, reason: 'too big' }).ok).toBe(false);
    expect(awardExperience({ source: '', amount: 10, reason: 'missing source' }).ok).toBe(false);
    const first = awardExperience({ source: 'wave', amount: 40, reason: 'Wave 1', idempotencyKey: 'wave-1' });
    expect(first.ok).toBe(true);
    const duplicate = awardExperience({ source: 'wave', amount: 40, reason: 'Wave 1', idempotencyKey: 'wave-1' });
    expect(duplicate.ok).toBe(false);
    expect(duplicate.duplicate).toBe(true);
    expect(getPlayerProfile().totalExperienceEarned).toBe(40);
  });

  it('awards achievement XP once and prevents duplicate claims', () => {
    const first = awardAchievement('first-blood', 10);
    expect(first.ok).toBe(true);
    expect(first.awarded).toBe(PROGRESSION_CONFIG.achievementXp['first-blood']);
    const second = awardAchievement('first-blood', 11);
    expect(second.ok).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(getPlayerProfile().achievements.find((a) => a.id === 'first-blood')?.rewardProcessedAt).toBe(10);
    expect(getPlayerProfile().totalExperienceEarned).toBe(PROGRESSION_CONFIG.achievementXp['first-blood']);
    expect(getPlayerProfile().level).toBe(0);
  });

  it('migrates legacy/malformed profiles without inventing progression and repairs v2 from earned XP', () => {
    const legacy = normalizeProgressionRecord({ version: 1, profile: { level: 7, experience: 820, totalExperienceEarned: 5000, researchPoints: 6, unlockedResearch: ['core:tower-foundry'] } }, 50);
    expect(legacy.profile.level).toBe(0);
    expect(legacy.profile.experience).toBe(0);
    expect(legacy.profile.experienceToNextLevel).toBe(150);
    expect(legacy.profile.researchPoints).toBe(0);
    expect(legacy.profile.totalExperienceEarned).toBe(0);
    expect(legacy.profile.unlockedResearch).toEqual([]);
    const malformed = normalizeProgressionRecord({ version: 0, profile: { level: 'oops', experience: -50, researchPoints: '3' } }, 50);
    expect(malformed.profile.level).toBe(0);
    expect(malformed.profile.experience).toBe(0);
    expect(malformed.profile.researchPoints).toBe(0);
    // A v2 profile with a mismatched stored level is rebuilt from its earned XP only.
    const repaired = normalizeProgressionRecord({ version: 2, profile: { level: 7, experience: 820, totalExperienceEarned: 350, researchPoints: 99, totalResearchPointsSpent: 0 } }, 60);
    expect(repaired.profile.level).toBe(1);
    expect(repaired.profile.experience).toBe(200);
    expect(repaired.profile.researchPoints).toBe(1);
    expect(repaired.profile.totalResearchPointsEarned).toBe(1);
    // No level/XP is invented from a bare level value with no earned XP.
    const invented = normalizeProgressionRecord({ version: 2, profile: { level: 7, experience: 500, researchPoints: 6, totalExperienceEarned: 0 } }, 60);
    expect(invented.profile.level).toBe(0);
    expect(invented.profile.researchPoints).toBe(0);
    expect(invented.profile.experience).toBe(0);
  });
});

describe('startup progression safety', () => {
  it('baselines historical achievements without XP and only rewards new completions', () => {
    const legacyStats = createEmptyLifetimeStats();
    legacyStats.totalKills = 5;
    legacyStats.killsByType.scout = 5;
    const baselined = baselineProgressionAchievements(legacyStats, 100);
    expect(baselined).toBe(1); // First Blood was already complete before progression existed.
    expect(getPlayerProfile().level).toBe(0);
    expect(getPlayerProfile().totalExperienceEarned).toBe(0);
    expect(getPlayerProfile().researchPoints).toBe(0);
    expect(getPlayerProfile().achievements.map((a) => a.id)).toEqual(['first-blood']);
    // Running sync again never backfills XP for the historical achievement.
    expect(syncProgressionAchievements(legacyStats, 200)).toBe(0);
    expect(getPlayerProfile().totalExperienceEarned).toBe(0);
    // A genuinely new completion is rewarded exactly once.
    legacyStats.totalKills = 100;
    expect(syncProgressionAchievements(legacyStats, 300)).toBe(1); // Pest Control
    expect(getPlayerProfile().totalExperienceEarned).toBeGreaterThan(0);
    expect(syncProgressionAchievements(legacyStats, 400)).toBe(0);
  });
});

describe('research points and unlocks', () => {
  it('deducts points only on successful unlock and records a spent transaction', () => {
    const record = createInitialRecord(1);
    const after = applyExperienceReward(record, { source: 'test', amount: 403, reason: 'test' }, 2).record;
    expect(after.profile.level).toBe(2);
    expect(after.profile.researchPoints).toBe(2);
    const free = applyResearchPurchase(after, { id: 'core:tower-foundry', cost: 0, prerequisites: [] }, 3);
    expect(free.result.ok).toBe(true);
    expect(free.record.profile.unlockedResearch).toContain('core:tower-foundry');
    expect(free.record.profile.researchPoints).toBe(2);
    const paid = applyResearchPurchase(free.record, { id: 'core:precision-tools', cost: 1, prerequisites: ['core:tower-foundry'] }, 4);
    expect(paid.result.ok).toBe(true);
    expect(paid.record.profile.researchPoints).toBe(1);
    expect(paid.record.profile.totalResearchPointsSpent).toBe(1);
    expect(paid.record.transactions[0]).toMatchObject({ type: 'spent', amount: 1, researchId: 'core:precision-tools' });
  });

  it('never deducts points when prerequisites are missing, already unlocked, or points are insufficient', () => {
    const record = createInitialRecord(1);
    const locked = applyResearchPurchase(record, { id: 'core:precision-tools', cost: 1, prerequisites: ['core:tower-foundry'] }, 2);
    expect(locked.result.ok).toBe(false);
    expect(locked.record.profile.researchPoints).toBe(0);
    const insufficient = applyResearchPurchase(record, { id: 'core:tower-foundry', cost: 1, prerequisites: [] }, 2);
    expect(insufficient.result.ok).toBe(false);
    expect(insufficient.record.profile.researchPoints).toBe(0);

    const funded = applyExperienceReward(record, { source: 'test', amount: 403, reason: 'test' }, 2).record;
    const ok = applyResearchPurchase(funded, { id: 'core:tower-foundry', cost: 1, prerequisites: [] }, 3).record;
    const again = applyResearchPurchase(ok, { id: 'core:tower-foundry', cost: 1, prerequisites: [] }, 4);
    expect(again.result.ok).toBe(false);
    expect(again.record.profile.researchPoints).toBe(ok.profile.researchPoints);
  });

  it('unlocks via the central service with profile RP, applies effects and does not award unlock XP', () => {
    awardExperience({ source: 'test', amount: 3165, reason: 'fund research' }); // level 6, 6 RP
    expect(getPlayerProfile().level).toBe(6);
    expect(getPlayerProfile().researchPoints).toBe(6);
    const beforeCost = turretCost({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    const beforeDamage = computeTurretStats({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, emptyUpgrades()).damage;
    expect(researchManager.unlock('core:field-command').ok).toBe(true);
    expect(researchManager.unlock('core:tower-foundry').ok).toBe(true);
    expect(researchManager.unlock('core:precision-tools').ok).toBe(true);
    // Unlock costs: field-command 2, tower-foundry 2, precision-tools 2 -> 0 points remain.
    expect(getPlayerProfile().researchPoints).toBe(0);
    expect(getPlayerProfile().totalExperienceEarned).toBe(3165); // research no longer feeds XP
    const afterCost = turretCost({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    const afterDamage = computeTurretStats({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, emptyUpgrades()).damage;
    expect(afterCost).toBeLessThan(beforeCost);
    expect(afterDamage).toBeGreaterThan(beforeDamage);
    const mods = getTowerResearchModifiers('core:autocannon');
    expect(mods.damageMult).toBeCloseTo(1.05, 5);
    expect(mods.rangeMult).toBeCloseTo(1.08, 5);
    const info = publicPlayerInfo(getPlayerProfile());
    expect(info.unlockedResearch).toContain('core:precision-tools');
    expect(info.totalResearchPointsEarned).toBe(6);
  });

  it('validates unlocks through the manager and exposes state', () => {
    awardExperience({ source: 'test', amount: 1362, reason: 'four levels' }); // level 4, 4 RP
    expect(getPlayerProfile().researchPoints).toBe(4);
    expect(researchManager.getStageState('core:precision-tools').state).toBe('locked');
    expect(researchManager.unlock('core:precision-tools').ok).toBe(false); // locked
    expect(researchManager.unlock('core:tower-foundry').ok).toBe(true); // root, costs 2
    expect(getPlayerProfile().researchPoints).toBe(2);
    expect(researchManager.getStageState('core:precision-tools').state).toBe('available');
    expect(researchManager.unlock('core:precision-tools').ok).toBe(true); // costs 2
    expect(researchManager.getStageState('core:tower-foundry').state).toBe('unlocked');
    expect(getPlayerProfile().researchPoints).toBe(0);
    expect(researchManager.unlock('core:precision-tools').ok).toBe(false); // duplicate
  });
});

describe('research content and procedural layout', () => {
  it('registers core research stages with icons and valid prerequisites', () => {
    const stages = coreRegistry.research.stages();
    expect(stages.length).toBeGreaterThanOrEqual(20);
    for (const stage of stages) {
      expect(stage.icon.length).toBeGreaterThan(0);
      for (const pre of stage.prerequisites ?? []) expect(coreRegistry.research.getStage(pre)).toBeDefined();
    }
    const categories = new Set(stages.map((s) => s.category));
    for (const cat of ['Towers', 'Ammunition', 'Defences', 'Traps', 'Vehicles', 'Resources', 'Logistics', 'Upgrades']) {
      expect(categories.has(cat)).toBe(true);
    }
    const graph = analyzeResearchStages(stages);
    expect(graph.cycleIds.size).toBe(0);
    expect(graph.unavailable.size).toBe(0);
    // Every research node costs more than 1 RP (no free or 1-point stages).
    for (const stage of stages) expect(stage.cost, stage.id).toBeGreaterThanOrEqual(2);
    // Autocannon is base-unlocked and no longer has a research stage.
    expect(stages.some((s) => s.id === 'core:unlock-autocannon')).toBe(false);
    expect(researchManager.getStage('core:unlock-autocannon')).toBeUndefined();
  });

  it('rejects circular and missing prerequisites in graph analysis', () => {
    const mk = (id: string, prerequisites: string[]): ResearchStageDef => ({
      id,
      kind: 'stage',
      name: id,
      icon: 'flask',
      category: 'general',
      cost: 1,
      prerequisites,
      effects: [],
      assets: {},
    });
    const graph = analyzeResearchStages([mk('core:a', ['core:b']), mk('core:b', ['core:a']), mk('core:c', ['core:missing'])]);
    expect(graph.cycleIds.has('core:a')).toBe(true);
    expect(graph.cycleIds.has('core:b')).toBe(true);
    expect(graph.unavailable.get('core:c')).toMatch(/Missing prerequisite/);
    expect(graph.unavailable.get('core:a')).toMatch(/Circular/);
  });

  it('generates a deterministic radial tree with non-overlapping nodes, hub edges and category regions', () => {
    const coreInputs: LayoutStageInput[] = coreRegistry.research.allRecords()
      .filter((r) => r.kind === 'stage')
      .map((r) => {
        const def = r.def as unknown as ResearchStageDef;
        return { id: r.id, category: def.category, origin: r.origin, modId: r.modId, sourceId: r.sourceId, prerequisites: def.prerequisites, positionHint: def.positionHint };
      });
    const a = generateResearchLayout(coreInputs);
    const b = generateResearchLayout([...coreInputs].reverse());
    expect(a.nodes.map((n) => [n.id, n.x, n.y])).toEqual(b.nodes.map((n) => [n.id, n.x, n.y]));
    expect(a.edges.some((e) => e.from === HUB_ID)).toBe(true);
    expect(a.groups.filter((g) => g.origin === 'core').length).toBeGreaterThanOrEqual(8);
    // No overlapping node centers.
    for (let i = 0; i < a.nodes.length; i++) {
      for (let j = i + 1; j < a.nodes.length; j++) {
        expect(Math.hypot(a.nodes[i].x - a.nodes[j].x, a.nodes[i].y - a.nodes[j].y)).toBeGreaterThan(60);
      }
    }
    // Every core node has an edge chain connected to the hub.
    for (const node of a.nodes) {
      expect(a.edges.some((e) => e.to === node.id)).toBe(true);
    }
  });

  it('spreads root paths evenly around the hub in all directions to leave room for future growth', () => {
    const coreInputs: LayoutStageInput[] = coreRegistry.research.allRecords()
      .filter((r) => r.kind === 'stage')
      .map((r) => {
        const def = r.def as unknown as ResearchStageDef;
        return { id: r.id, category: def.category, origin: r.origin, modId: r.modId, sourceId: r.sourceId, prerequisites: def.prerequisites };
      });
    const layout = generateResearchLayout(coreInputs);
    const roots = layout.nodes.filter((n) => n.depth === 0).sort((a, b) => a.angle - b.angle);
    expect(roots.length).toBeGreaterThanOrEqual(12);
    // Every root occupies an equal angular slice around the full circle.
    const expectedGap = (Math.PI * 2) / roots.length;
    const gaps: number[] = [];
    for (let i = 0; i < roots.length; i++) {
      const next = i === roots.length - 1 ? roots[0].angle + Math.PI * 2 : roots[i + 1].angle;
      gaps.push(next - roots[i].angle);
    }
    for (const gap of gaps) expect(gap).toBeCloseTo(expectedGap, 2);
    // Roots sit on the same inner ring and all four quadrants are populated.
    const radii = new Set(roots.map((n) => n.radius));
    expect(radii.size).toBe(1);
    const quadrants = new Set(roots.map((n) => `${n.x >= 0 ? 'e' : 'w'}${n.y >= 0 ? 's' : 'n'}`));
    expect(quadrants.size).toBe(4);
    // Every node is still reachable from the hub and collisions are resolved.
    for (const node of layout.nodes) expect(layout.edges.some((e) => e.to === node.id)).toBe(true);
  });

  it('adapts to mods, gives each mod a distinct region and leaves the core layout stable', () => {
    const coreInputs: LayoutStageInput[] = coreRegistry.research.allRecords()
      .filter((r) => r.kind === 'stage')
      .map((r) => {
        const def = r.def as unknown as ResearchStageDef;
        return { id: r.id, category: def.category, origin: r.origin, modId: r.modId, sourceId: r.sourceId, prerequisites: def.prerequisites };
      });
    const base = generateResearchLayout(coreInputs);
    const modA: LayoutStageInput[] = [
      { id: 'community:mod-a:crystal-1', category: 'towers', origin: 'community', modId: 'community:mod-a', prerequisites: [], positionHint: { preferredDirection: 0.4 } },
      { id: 'community:mod-a:crystal-2', category: 'towers', origin: 'community', modId: 'community:mod-a', prerequisites: ['community:mod-a:crystal-1'] },
      { id: 'community:mod-a:crystal-3', category: 'towers', origin: 'community', modId: 'community:mod-a', prerequisites: ['core:ballistics-lab', 'community:mod-a:crystal-2'] },
    ];
    const modB: LayoutStageInput[] = [
      { id: 'community:mod-b:root', category: 'walls', origin: 'community', modId: 'community:mod-b', prerequisites: [] },
    ];
    const withMods = generateResearchLayout([...coreInputs, ...modA, ...modB]);
    const regions = new Map<string, Set<number>>();
    for (const n of withMods.nodes) {
      if (n.origin === 'core') continue;
      const set = regions.get(n.groupKey!) ?? new Set<number>();
      set.add(Math.sign(n.x) + Math.sign(n.y) * 2);
      regions.set(n.groupKey!, set);
    }
    expect(withMods.groups.some((g) => g.key === 'mod:community:mod-a')).toBe(true);
    expect(withMods.groups.some((g) => g.key === 'mod:community:mod-b')).toBe(true);
    const cross = withMods.edges.find((e) => e.from === 'core:ballistics-lab' && e.to === 'community:mod-a:crystal-3');
    expect(cross?.crossGroup).toBe(true);
    // No mod research node may overlap any other node.
    for (const modNode of withMods.nodes.filter((n) => n.origin !== 'core')) {
      for (const other of withMods.nodes) {
        if (other.id === modNode.id) continue;
        expect(Math.hypot(modNode.x - other.x, modNode.y - other.y)).toBeGreaterThan(60);
      }
    }
    // Core stages remain present and deterministic.
    expect(withMods.nodes.filter((n) => n.origin === 'core').length).toBe(base.nodes.length);
  });

  it('lays out hundreds of core and mod stages without overlaps and keeps the space generous', () => {
    const inputs: LayoutStageInput[] = [];
    const categories = ['towers', 'walls', 'traps', 'weapons', 'resources', 'terrain'];
    for (let m = 0; m < 4; m++) {
      for (let b = 0; b < 6; b++) {
        for (let d = 0; d < 15; d++) {
          const id = `${m === 0 ? 'core' : `community:mod-${m}`}:${categories[b]}-${d}`;
          const prev = d === 0 ? undefined : `${m === 0 ? 'core' : `community:mod-${m}`}:${categories[b]}-${d - 1}`;
          inputs.push({
            id,
            category: categories[b],
            origin: m === 0 ? 'core' : 'community',
            modId: m === 0 ? undefined : `community:mod-${m}`,
            prerequisites: prev ? [prev] : [],
          });
        }
      }
    }
    const started = Date.now();
    const layout = generateResearchLayout(inputs);
    const elapsed = Date.now() - started;
    expect(layout.nodes).toHaveLength(360);
    expect(elapsed).toBeLessThan(1500);
    // Nodes never stack on top of one another.
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        const a = layout.nodes[i];
        const b = layout.nodes[j];
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(70);
      }
    }
    // Chain depth expands outward with generous ring spacing (no compact grid).
    const depth3 = layout.nodes.filter((n) => n.id.endsWith('-3'));
    expect(Math.min(...depth3.map((n) => n.radius))).toBeGreaterThan(700);
  });

  it('stacks declarative modifiers deterministically by domain and validates supported effects on core stages', () => {
    const mk = (id: string, effects: ResearchStageDef['effects']): ResearchStageDef => ({
      id,
      kind: 'stage',
      name: id,
      icon: 'flask',
      category: 'towers',
      cost: 1,
      effects,
      assets: {},
    });
    const stages = [
      mk('core:a', [{ type: 'damage', domain: 'towers', value: 10, unit: 'percent' }]),
      mk('core:b', [{ type: 'damage', domain: 'towers', value: 5, unit: 'percent' }, { type: 'damage', domain: 'towers', target: 'core:specific', value: 20, unit: 'percent' }]),
    ];
    const all = resolveModifiersForStages(stages, ['core:a', 'core:b'], { domain: 'towers' });
    expect(all.reduce((sum, m) => sum + m.value, 0)).toBe(15);
    const specific = resolveModifiersForStages(stages, ['core:a', 'core:b'], { domain: 'towers', targetId: 'core:specific' });
    expect(specific).toHaveLength(3);
    expect(specific.reduce((sum, m) => sum + m.value, 0)).toBe(35);
    // Core stages only use supported declarative effect types/domains.
    for (const stage of coreRegistry.research.stages()) {
      for (const effect of stage.effects) {
        expect(['towers', 'walls', 'traps', 'weapons', 'projectiles', 'resources', 'vehicles', 'terrain', 'environment', 'abilities', 'general']).toContain(effect.domain);
        expect(effect.value).toBeGreaterThanOrEqual(-1000);
        expect(effect.value).toBeLessThanOrEqual(1000);
      }
    }
  });

  it('exposes read-only public player info without internal storage', () => {
    const p = getPlayerProfile();
    const info = publicPlayerInfo(p);
    expect(Object.keys(info).sort()).toEqual(
      ['availableResearchPoints', 'experience', 'experienceToNextLevel', 'id', 'level', 'totalExperienceEarned', 'totalResearchPointsEarned', 'unlockedResearch', 'username'].sort(),
    );
    (info.unlockedResearch as string[]).push('core:tampered');
    expect(p.unlockedResearch).not.toContain('core:tampered');
  });
});
