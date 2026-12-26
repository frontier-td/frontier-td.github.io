import { describe, expect, it } from 'vitest';
import { resetAllLocalData, resetProgressAndStats, AUXILIARY_STORAGE_KEYS } from './localData';
import { awardExperience, getPlayerProfile, replaceProgressionForTests } from './Game/Progression/profileService';
import { createInitialRecord } from './Game/Progression/progressionState';
import { researchManager } from './Game/Progression/ResearchService';
import { resetProgression } from './Game/Progression/profileService';
import { getSettings, restoreDefaultSettings, settingsEqual, SETTINGS_DEFAULTS, updateSettings } from './settings';

describe('local data management', () => {
  it('resetProgressAndStats clears level, XP, research points, unlocks and achievements', async () => {
    resetProgression();
    replaceProgressionForTests(createInitialRecord(1_700_000_000_000));
    awardExperience({ source: 'test', amount: 700, reason: 'Level up for reset test' });
    expect(getPlayerProfile().level).toBeGreaterThan(0);
    expect(researchManager.grantUnlocked('core:unlock-miner').ok).toBe(true);
    expect(getPlayerProfile().unlockedResearch).toContain('core:unlock-miner');
    expect(AUXILIARY_STORAGE_KEYS).toContain('frontier-tutorial-v1');

    await resetProgressAndStats();

    const profile = getPlayerProfile();
    expect(profile.level).toBe(0);
    expect(profile.experience).toBe(0);
    expect(profile.totalExperienceEarned).toBe(0);
    expect(profile.researchPoints).toBe(0);
    expect(profile.totalResearchPointsEarned).toBe(0);
    expect(profile.totalResearchPointsSpent).toBe(0);
    expect(profile.unlockedResearch).toEqual([]);
    expect(profile.achievements).toEqual([]);
    // Research is locked again after the reset; base Autocannon stays unlocked.
    expect(researchManager.getUnlockedFeatureSet().has('structure:miner')).toBe(false);
    expect(researchManager.getUnlockedFeatureSet().has('weapon:autocannon')).toBe(true);
    expect(researchManager.getStageState('core:unlock-miner').state).toBe('available');
  });

  it('factory reset wipes progress, unlocks and settings back to clean defaults', async () => {
    resetProgression();
    replaceProgressionForTests(createInitialRecord(1_700_000_000_000));
    awardExperience({ source: 'test', amount: 700, reason: 'Level up for factory reset test' });
    expect(researchManager.grantUnlocked('core:unlock-miner').ok).toBe(true);
    updateSettings({ sound: false, renderScale: 50, damageNumbers: false });

    await resetAllLocalData();

    const profile = getPlayerProfile();
    expect(profile.level).toBe(0);
    expect(profile.unlockedResearch).toEqual([]);
    expect(profile.achievements).toEqual([]);
    expect(researchManager.getUnlockedFeatureSet().has('structure:miner')).toBe(false);
    expect(settingsEqual(getSettings(), SETTINGS_DEFAULTS)).toBe(true);
    // Cleanup for following tests.
    restoreDefaultSettings();
  });
});
