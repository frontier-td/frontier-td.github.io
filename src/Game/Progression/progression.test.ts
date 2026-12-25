import { beforeEach, describe, expect, it } from 'vitest';
import { coreRegistry } from '../Content/coreContent';
import type { ResearchStageDef } from '../Content/domainTypes';
import { computeTurretStats, emptyUpgrades, turretCost } from '../../sim/content';
import { xpForLevel, PROGRESSION_CONFIG } from './progressionConfig';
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

beforeEach(() => {
  replaceProgressionForTests(createInitialRecord(1000));
});

describe('player progression', () => {
  it('starts new players at level 1 with zero XP and research points', () => {
    const p = getPlayerProfile();
    expect(p.username).toBe('DemoPlayer');
    expect(p.level).toBe(1);
    expect(p.experience).toBe(0);
    expect(p.researchPoints).toBe(0);
    expect(p.experienceToNextLevel).toBe(100);
    expect(publicPlayerInfo(p)).toMatchObject({ level: 1, availableResearchPoints: 0, experienceToNextLevel: 100 });
  });

  it('uses the configurable XP curve (100 + 50 × (L−1))', () => {
    expect([1, 2, 3, 4, 5, 10].map((l) => xpForLevel(l))).toEqual([100, 150, 200, 250, 300, 550]);
    const custom = { ...PROGRESSION_CONFIG, curve: { ...PROGRESSION_CONFIG.curve, baseXp: 20, perLevelXp: 10 } };
    const { result } = applyExperienceReward(createInitialRecord(1), { source: 'test', amount: 25, reason: 'custom curve' }, 2, custom);
    expect(result.ok).toBe(true);
    expect(result.levelsGained).toBe(1);
  });

  it('processes multiple level-ups individually with one research point each (350 XP → level 3, 100 XP, 2 RP)', () => {
    const record = createInitialRecord(1);
    const { record: next, result, notice } = applyExperienceReward(record, { source: 'match', amount: 350, reason: 'Match reward', idempotencyKey: 'match-1' }, 2);
    expect(result.ok).toBe(true);
    expect(next.profile.level).toBe(3);
    expect(next.profile.experience).toBe(100);
    expect(next.profile.experienceToNextLevel).toBe(200);
    expect(next.profile.researchPoints).toBe(2);
    expect(next.profile.totalResearchPointsEarned).toBe(2);
    expect(next.profile.totalExperienceEarned).toBe(350);
    const earned = next.transactions.filter((t) => t.type === 'earned');
    expect(earned).toHaveLength(2);
    expect(earned.map((t) => t.level).sort()).toEqual([2, 3]);
    expect(notice).toMatchObject({ fromLevel: 1, toLevel: 3, researchPoints: 2 });
    // Experience and points are never split across separate transactions.
    expect(next.transactions.length).toBe(2);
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
    expect(getPlayerProfile().level).toBeGreaterThanOrEqual(1);
  });

  it('migrates malformed/outdated profiles and repairs interrupted level accounting', () => {
    const initial = normalizeProgressionRecord({ version: 0, profile: { level: 'oops', experience: -50, researchPoints: '3' } }, 50);
    expect(initial.profile.level).toBe(1);
    expect(initial.profile.experience).toBe(0);
    expect(initial.profile.experienceToNextLevel).toBe(100);
    expect(initial.profile.researchPoints).toBe(0);
    // A level recorded without its awarded point is repaired against total XP.
    const repaired = normalizeProgressionRecord({ version: 1, profile: { level: 1, experience: 0, totalExperienceEarned: 350, researchPoints: 0, totalResearchPointsEarned: 0 } }, 60);
    expect(repaired.profile.level).toBe(3);
    expect(repaired.profile.experience).toBe(100);
    expect(repaired.profile.researchPoints).toBe(2);
    expect(repaired.profile.totalResearchPointsEarned).toBe(2);
  });
});

describe('research points and unlocks', () => {
  it('deducts points only on successful unlock and records a spent transaction', () => {
    const record = createInitialRecord(1);
    const after = applyExperienceReward(record, { source: 'test', amount: 350, reason: 'test' }, 2).record;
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

    const funded = applyExperienceReward(record, { source: 'test', amount: 350, reason: 'test' }, 2).record;
    const ok = applyResearchPurchase(funded, { id: 'core:tower-foundry', cost: 1, prerequisites: [] }, 3).record;
    const again = applyResearchPurchase(ok, { id: 'core:tower-foundry', cost: 1, prerequisites: [] }, 4);
    expect(again.result.ok).toBe(false);
    expect(again.record.profile.researchPoints).toBe(ok.profile.researchPoints);
  });

  it('unlocks via the central service, applies effects and awards research-unlock XP', () => {
    awardExperience({ source: 'test', amount: 300, reason: 'fund research' }); // level 3, 2 RP
    expect(getPlayerProfile().level).toBe(3);
    expect(getPlayerProfile().researchPoints).toBe(2);
    const beforeCost = turretCost({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    const beforeDamage = computeTurretStats({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, emptyUpgrades()).damage;
    expect(researchManager.unlock('core:field-command').ok).toBe(true);
    expect(researchManager.unlock('core:tower-foundry').ok).toBe(true);
    expect(researchManager.unlock('core:precision-tools').ok).toBe(true);
    // Unlock costs: field-command 0, tower-foundry 0, precision-tools 1 -> 1 point remains.
    expect(getPlayerProfile().researchPoints).toBe(1);
    const afterCost = turretCost({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' });
    const afterDamage = computeTurretStats({ frameId: 'sentry', weaponId: 'autocannon', modifierId: 'none', policy: 'closest' }, emptyUpgrades()).damage;
    expect(afterCost).toBeLessThan(beforeCost);
    expect(afterDamage).toBeGreaterThan(beforeDamage);
    const mods = getTowerResearchModifiers('core:autocannon');
    expect(mods.damageMult).toBeCloseTo(1.05, 5);
    expect(mods.rangeMult).toBeCloseTo(1.08, 5);
    const info = publicPlayerInfo(getPlayerProfile());
    expect(info.unlockedResearch).toContain('core:precision-tools');
    expect(info.totalResearchPointsEarned).toBe(2);
  });

  it('validates unlocks through the manager and exposes state', () => {
    awardExperience({ source: 'test', amount: 100, reason: 'level up' }); // 1 RP
    expect(researchManager.getStageState('core:precision-tools').state).toBe('locked');
    expect(researchManager.unlock('core:precision-tools').ok).toBe(false); // locked
    expect(researchManager.unlock('core:tower-foundry').ok).toBe(true); // free root
    expect(researchManager.getStageState('core:precision-tools').state).toBe('available');
    expect(researchManager.unlock('core:precision-tools').ok).toBe(true);
    expect(researchManager.getStageState('core:tower-foundry').state).toBe('unlocked');
    expect(researchManager.unlock('core:precision-tools').ok).toBe(false);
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
    for (const cat of ['Towers', 'Walls', 'Traps', 'Resources', 'Vehicles', 'Terrain', 'Environmental Systems', 'Abilities', 'General']) {
      expect(categories.has(cat)).toBe(true);
    }
    const graph = analyzeResearchStages(stages);
    expect(graph.cycleIds.size).toBe(0);
    expect(graph.unavailable.size).toBe(0);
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
