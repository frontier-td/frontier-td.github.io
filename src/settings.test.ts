import { describe, expect, it } from 'vitest';
import {
  PRESET_RENDER,
  SETTINGS_DEFAULTS,
  applyPreset,
  applySettingsPatch,
  matchesPreset,
  nextFrameSchedule,
  recommendPreset,
  renderProfile,
  sanitizeSettings,
  settingsEqual,
  type GameSettings,
} from './settings';

describe('settings state', () => {
  it('defaults to the Balanced profile with preferences enabled', () => {
    expect(SETTINGS_DEFAULTS.preset).toBe('balanced');
    expect(settingsEqual(sanitizeSettings(null), SETTINGS_DEFAULTS)).toBe(true);
    expect(SETTINGS_DEFAULTS.sound).toBe(true);
    expect(SETTINGS_DEFAULTS.backgroundEffects).toBe(true);
    expect(SETTINGS_DEFAULTS.reducedMotion).toBe(false);
    expect(SETTINGS_DEFAULTS.screenShake).toBe(true);
  });

  it('applies presets without overwriting audio or interface preferences', () => {
    const start: GameSettings = { ...SETTINGS_DEFAULTS, preset: 'custom', sound: false, damageNumbers: false, backgroundEffects: false };
    const low = applyPreset(start, 'low');
    expect(low.preset).toBe('low');
    expect(low.sound).toBe(false);
    expect(low.damageNumbers).toBe(false);
    expect(low.renderScale).toBe(PRESET_RENDER.low.renderScale);
    expect(low.shadowQuality).toBe('off');
    expect(low.backgroundEffects).toBe(false);
    expect(low.maxActiveEnemies).toBe(PRESET_RENDER.low.maxActiveEnemies);
  });

  it('switches to Custom when an individual rendering setting changes', () => {
    const custom = applySettingsPatch(SETTINGS_DEFAULTS, { maxActiveEnemies: 100 });
    expect(custom.preset).toBe('custom');
    expect(custom.maxActiveEnemies).toBe(100);

    // Changing only a preference keeps the active preset.
    const soundOnly = applySettingsPatch(SETTINGS_DEFAULTS, { sound: false });
    expect(soundOnly.preset).toBe('balanced');
    expect(soundOnly.sound).toBe(false);

    // Once customised, the profile stays Custom until a preset is chosen explicitly.
    const restored = applySettingsPatch(custom, { maxActiveEnemies: PRESET_RENDER.balanced.maxActiveEnemies });
    expect(restored.preset).toBe('custom');
    expect(applySettingsPatch(custom, { preset: 'balanced' }).preset).toBe('balanced');
    expect(matchesPreset(applySettingsPatch(custom, { preset: 'balanced' }), 'balanced')).toBe(true);
  });

  it('sanitises invalid stored data and flags mismatched presets as custom', () => {
    const sanitized = sanitizeSettings({
      preset: 'high',
      renderScale: 64,
      textureQuality: 'ultra',
      shadowQuality: 'off',
      effectsQuality: 'medium',
      environmentEffects: 'off',
      enemyDetail: 'low',
      backgroundEffects: 'yes',
      frameRateLimit: 144,
      maxActiveEnemies: 9999,
      sound: false,
      damageNumbers: 'nope',
      tutorialTips: false,
      reducedMotion: true,
      screenShake: false,
    });
    expect(sanitized.renderScale).toBe(100);
    expect(sanitized.textureQuality).toBe('medium');
    expect(sanitized.frameRateLimit).toBe(0);
    // Invalid enemy limits fall back to the Balanced default (300), not a made-up value.
    expect(sanitized.maxActiveEnemies).toBe(300);
    expect(sanitized.backgroundEffects).toBe(true);
    expect(sanitized.sound).toBe(false);
    expect(sanitized.damageNumbers).toBe(true);
    expect(sanitized.tutorialTips).toBe(false);
    expect(sanitized.reducedMotion).toBe(true);
    expect(sanitized.screenShake).toBe(false);
    // Values no longer match High, so the stored preset must not claim to be High.
    expect(sanitized.preset).toBe('custom');
  });

  it('migrates legacy sound/damage/tutorial preferences when no settings blob exists', () => {
    const migrated = sanitizeSettings(null, { muted: true, damageNumbersOff: true, tutorialDisabled: true });
    expect(migrated.sound).toBe(false);
    expect(migrated.damageNumbers).toBe(false);
    expect(migrated.tutorialTips).toBe(false);
    expect(migrated.preset).toBe('balanced');
  });

  it('maps settings to real numeric renderer profiles', () => {
    const low = renderProfile(applyPreset(SETTINGS_DEFAULTS, 'low'));
    expect(low.renderScale).toBe(0.75);
    expect(low.particleDensity).toBeGreaterThan(0);
    expect(low.shadowLevel).toBe(0);
    expect(low.environmentLevel).toBe(0.5);
    expect(low.enemySyncModulo).toBe(2);
    expect(low.backgroundEffects).toBe(false);

    const off = renderProfile({
      ...SETTINGS_DEFAULTS,
      effectsQuality: 'off',
      environmentEffects: 'off',
      enemyDetail: 'high',
      shadowQuality: 'high',
    });
    expect(off.effectsEnabled).toBe(false);
    expect(off.particleDensity).toBe(0);
    expect(off.environmentLevel).toBe(0);
    expect(off.enemySyncModulo).toBe(1);
    expect(off.shadowLevel).toBe(3);

    const high = renderProfile(applyPreset(SETTINGS_DEFAULTS, 'high'));
    expect(high.particleDensity).toBe(1);
    expect(high.environmentLevel).toBe(1);
    expect(high.textureAnisotropy).toBe(4);
  });

  it('recommends a preset from cheap device hints without benchmarking', () => {
    expect(recommendPreset({ cores: 4, memory: 4, coarsePointer: false, reducedMotion: false, devicePixelRatio: 1 })).toBe('low');
    expect(recommendPreset({ cores: 8, memory: 8, coarsePointer: true, reducedMotion: false, devicePixelRatio: 2 })).toBe('low');
    expect(recommendPreset({ cores: 6, memory: 8, coarsePointer: false, reducedMotion: false, devicePixelRatio: 1 })).toBe('balanced');
    expect(recommendPreset({ cores: 10, memory: 16, coarsePointer: false, reducedMotion: false, devicePixelRatio: 2 })).toBe('high');
    expect(recommendPreset({ cores: 10, memory: 16, coarsePointer: false, reducedMotion: true, devicePixelRatio: 1 })).toBe('balanced');
  });

  it('honours frame rate limits across common display refresh rates', () => {
    const simulate = (refreshHz: number, limit: 30 | 60 | 120 | 0): number => {
      let next = 0;
      let accepted = 0;
      // One second of display frames at a fixed refresh rate.
      for (let i = 0; i < refreshHz; i++) {
        const gate = nextFrameSchedule((i * 1000) / refreshHz, next, limit);
        next = gate.nextFrameAt;
        if (gate.allow) accepted++;
      }
      return accepted;
    };
    // Unlimited follows every display frame.
    expect(simulate(60, 0)).toBe(60);
    // 30 FPS on 60 Hz accepts every other frame.
    expect(simulate(60, 30)).toBe(30);
    // 60 FPS target stays close to 60 on 60, 120 and 144 Hz displays.
    expect(simulate(60, 60)).toBe(60);
    expect(simulate(120, 60)).toBeGreaterThanOrEqual(59);
    expect(simulate(144, 60)).toBeGreaterThanOrEqual(58);
    expect(simulate(144, 60)).toBeLessThanOrEqual(61);
    // 120 FPS on a 144 Hz display stays near 120 rather than dropping to a divisor.
    expect(simulate(144, 120)).toBeGreaterThanOrEqual(117);
  });
});
