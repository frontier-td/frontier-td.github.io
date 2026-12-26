import { useSyncExternalStore } from 'react';

// ---------------------------------------------------------------------------
// FRONTIER — central graphics, performance and interface settings
//
// Every value here maps to a real effect in the renderer, simulation, audio
// layer or interface. Unsupported platform options (for example VSync, which
// browsers own) are deliberately not exposed as toggles.
// ---------------------------------------------------------------------------

export const SETTINGS_STORAGE_KEY = 'frontier-settings-v1';

export type SettingsPreset = 'low' | 'balanced' | 'high' | 'custom';
export type AppliedPreset = Exclude<SettingsPreset, 'custom'>;
export type RenderScale = 100 | 90 | 75 | 50;
export type QualityTier = 'low' | 'medium' | 'high';
export type ShadowTier = 'off' | 'low' | 'medium' | 'high';
export type EffectsTier = 'off' | 'low' | 'medium' | 'high';
export type EnvironmentTier = 'off' | 'low' | 'high';
export type EnemyDetailTier = 'low' | 'medium' | 'high';
export type FrameRateLimit = 30 | 60 | 120 | 0;

export const RENDER_SCALE_OPTIONS: readonly RenderScale[] = [100, 90, 75, 50];
export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high'];
export const SHADOW_TIERS: readonly ShadowTier[] = ['off', 'low', 'medium', 'high'];
export const EFFECTS_TIERS: readonly EffectsTier[] = ['off', 'low', 'medium', 'high'];
export const ENVIRONMENT_TIERS: readonly EnvironmentTier[] = ['off', 'low', 'high'];
export const ENEMY_DETAIL_TIERS: readonly EnemyDetailTier[] = ['low', 'medium', 'high'];
export const FRAME_RATE_OPTIONS: readonly FrameRateLimit[] = [30, 60, 120, 0];
/** 0 means Unlimited (engine default). */
export const MAX_ACTIVE_ENEMY_OPTIONS: readonly number[] = [50, 100, 200, 300, 0];

export interface RenderSettings {
  preset: SettingsPreset;
  /** Internal rendering resolution as a percentage of the capped device pixel ratio. */
  renderScale: RenderScale;
  /** Texture filtering / mipmap quality. */
  textureQuality: QualityTier;
  /** Ground contact shadows under structures and enemies. */
  shadowQuality: ShadowTier;
  /** Explosion, impact and shot particle density. */
  effectsQuality: EffectsTier;
  /** Ground shader animation, deposit glow and ambient pulses. */
  environmentEffects: EnvironmentTier;
  /** Enemy visual update cadence and extra per-enemy detail. */
  enemyDetail: EnemyDetailTier;
  /** Animated lobby / menu background atmosphere. */
  backgroundEffects: boolean;
  /** 0 means Unlimited. Browsers still cap at the display refresh rate. */
  frameRateLimit: FrameRateLimit;
  /** 0 means Unlimited. Applied with deferred spawning so no enemy is deleted and waves still complete. */
  maxActiveEnemies: number;
}

export interface GameSettings extends RenderSettings {
  sound: boolean;
  damageNumbers: boolean;
  tutorialTips: boolean;
  reducedMotion: boolean;
  /** Camera shake on explosions, boss kills and heavy impacts. */
  screenShake: boolean;
}

export type PresetRenderSettings = Omit<RenderSettings, 'preset'>;

export const PRESET_RENDER: Record<AppliedPreset, PresetRenderSettings> = {
  low: {
    renderScale: 75,
    textureQuality: 'low',
    shadowQuality: 'off',
    effectsQuality: 'low',
    environmentEffects: 'low',
    enemyDetail: 'low',
    backgroundEffects: false,
    frameRateLimit: 60,
    maxActiveEnemies: 100,
  },
  balanced: {
    renderScale: 100,
    textureQuality: 'medium',
    shadowQuality: 'medium',
    effectsQuality: 'medium',
    environmentEffects: 'high',
    enemyDetail: 'medium',
    backgroundEffects: true,
    frameRateLimit: 0,
    maxActiveEnemies: 300,
  },
  high: {
    renderScale: 100,
    textureQuality: 'high',
    shadowQuality: 'high',
    effectsQuality: 'high',
    environmentEffects: 'high',
    enemyDetail: 'high',
    backgroundEffects: true,
    frameRateLimit: 0,
    maxActiveEnemies: 0,
  },
};

export const PRESET_META: Record<AppliedPreset, { name: string; summary: string }> = {
  low: {
    name: 'Low',
    summary: 'Older systems and integrated graphics. Reduced resolution, no contact shadows, lighter effects and a conservative enemy limit.',
  },
  balanced: {
    name: 'Balanced',
    summary: 'A sensible default for most systems. Full resolution, moderate shadows and effects, and a generous enemy limit.',
  },
  high: {
    name: 'High',
    summary: 'For capable GPUs and high-refresh displays. Full detail, effects and shadows with no enemy limit.',
  },
};

export const SETTINGS_DEFAULTS: GameSettings = {
  ...PRESET_RENDER.balanced,
  preset: 'balanced',
  sound: true,
  damageNumbers: true,
  tutorialTips: true,
  reducedMotion: false,
  screenShake: true,
};

type RenderValueKey = Exclude<keyof RenderSettings, 'preset'>;
const RENDER_KEYS: readonly RenderValueKey[] = [
  'renderScale',
  'textureQuality',
  'shadowQuality',
  'effectsQuality',
  'environmentEffects',
  'enemyDetail',
  'backgroundEffects',
  'frameRateLimit',
  'maxActiveEnemies',
];

export type SettingsPatch = Partial<Omit<GameSettings, 'preset'>> & { preset?: SettingsPreset };

/** Applies a preset profile while keeping audio/interface preferences untouched. */
export function applyPreset(current: GameSettings, preset: AppliedPreset): GameSettings {
  return { ...current, ...PRESET_RENDER[preset], preset };
}

/** Whether the render values still match the preset they claim to be. */
export function matchesPreset(settings: RenderSettings, preset: AppliedPreset): boolean {
  const profile = PRESET_RENDER[preset];
  return RENDER_KEYS.every((key) => settings[key] === profile[key]);
}

/**
 * Pure settings reducer. Selecting a preset copies its profile; editing any
 * individual render setting automatically flips the selected preset to Custom.
 */
export function applySettingsPatch(current: GameSettings, patch: SettingsPatch): GameSettings {
  if (patch.preset && patch.preset !== 'custom') {
    const rest: SettingsPatch = { ...patch };
    delete rest.preset;
    const next = applyPreset(current, patch.preset);
    // Allow an explicit preset + preference (for example sound) in one patch.
    return { ...next, ...rest };
  }

  const next: GameSettings = { ...current, ...patch };
  const touchesRender = RENDER_KEYS.some((key) => key in patch);
  if (patch.preset === 'custom') {
    next.preset = 'custom';
  } else if (touchesRender) {
    const active = current.preset;
    next.preset = active !== 'custom' && matchesPreset(next, active) ? active : 'custom';
  }
  return next;
}

export function settingsEqual(a: GameSettings, b: GameSettings): boolean {
  return (Object.keys(SETTINGS_DEFAULTS) as (keyof GameSettings)[]).every((key) => a[key] === b[key]);
}

// ---------------------------------------------------------------------------
// Loading / sanitising / persistence
// ---------------------------------------------------------------------------

function oneOf<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export interface LegacyPreference {
  muted?: boolean;
  damageNumbersOff?: boolean;
  tutorialDisabled?: boolean;
}

/** Sanitises untrusted JSON into a complete settings object. */
export function sanitizeSettings(raw: unknown, legacy: LegacyPreference = {}): GameSettings {
  const base: GameSettings = {
    ...SETTINGS_DEFAULTS,
    sound: legacy.muted === undefined ? SETTINGS_DEFAULTS.sound : !legacy.muted,
    damageNumbers: legacy.damageNumbersOff === undefined ? SETTINGS_DEFAULTS.damageNumbers : !legacy.damageNumbersOff,
    tutorialTips: legacy.tutorialDisabled === undefined ? SETTINGS_DEFAULTS.tutorialTips : !legacy.tutorialDisabled,
  };
  if (!raw || typeof raw !== 'object') return base;
  const input = raw as Partial<Record<keyof GameSettings, unknown>>;
  const preset = oneOf<SettingsPreset>(input.preset, ['low', 'balanced', 'high', 'custom'], base.preset);
  const sanitized: GameSettings = {
    preset,
    renderScale: oneOf(input.renderScale, RENDER_SCALE_OPTIONS, base.renderScale),
    textureQuality: oneOf(input.textureQuality, QUALITY_TIERS, base.textureQuality),
    shadowQuality: oneOf(input.shadowQuality, SHADOW_TIERS, base.shadowQuality),
    effectsQuality: oneOf(input.effectsQuality, EFFECTS_TIERS, base.effectsQuality),
    environmentEffects: oneOf(input.environmentEffects, ENVIRONMENT_TIERS, base.environmentEffects),
    enemyDetail: oneOf(input.enemyDetail, ENEMY_DETAIL_TIERS, base.enemyDetail),
    backgroundEffects: boolOr(input.backgroundEffects, base.backgroundEffects),
    frameRateLimit: oneOf(input.frameRateLimit, FRAME_RATE_OPTIONS, base.frameRateLimit),
    maxActiveEnemies: oneOf(input.maxActiveEnemies, MAX_ACTIVE_ENEMY_OPTIONS, base.maxActiveEnemies),
    sound: boolOr(input.sound, base.sound),
    damageNumbers: boolOr(input.damageNumbers, base.damageNumbers),
    tutorialTips: boolOr(input.tutorialTips, base.tutorialTips),
    reducedMotion: boolOr(input.reducedMotion, base.reducedMotion),
    screenShake: boolOr(input.screenShake, base.screenShake),
  };
  // A stored preset must agree with its profile; otherwise it is customised.
  if (sanitized.preset !== 'custom' && !matchesPreset(sanitized, sanitized.preset)) sanitized.preset = 'custom';
  return sanitized;
}

function storageGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private or embedded contexts.
  }
}

export function loadSettings(): GameSettings {
  const legacy: LegacyPreference = {
    muted: storageGet('frontier-muted') === '1',
    damageNumbersOff: storageGet('frontier-damage-numbers') === '0',
  };
  const tutorialRaw = storageGet('frontier-tutorial-v1');
  if (tutorialRaw) {
    try {
      const parsed = JSON.parse(tutorialRaw) as { disabled?: unknown };
      if (parsed.disabled === true) legacy.tutorialDisabled = true;
    } catch {
      // Ignore a corrupt tutorial store.
    }
  }
  let raw: unknown = null;
  const stored = storageGet(SETTINGS_STORAGE_KEY);
  if (stored) {
    try {
      raw = JSON.parse(stored);
    } catch {
      raw = null;
    }
  }
  return sanitizeSettings(raw, legacy);
}

let currentSettings: GameSettings = loadSettings();
const listeners = new Set<() => void>();

export function getSettings(): GameSettings {
  return currentSettings;
}

export function subscribeSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function commit(next: GameSettings): void {
  currentSettings = next;
  storageSet(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  for (const listener of listeners) listener();
}

export function updateSettings(patch: SettingsPatch): GameSettings {
  const next = applySettingsPatch(currentSettings, patch);
  if (!settingsEqual(next, currentSettings)) commit(next);
  return currentSettings;
}

export function selectPreset(preset: AppliedPreset): GameSettings {
  return updateSettings({ preset });
}

export function restoreDefaultSettings(): GameSettings {
  const next: GameSettings = { ...SETTINGS_DEFAULTS };
  commit(next);
  return currentSettings;
}

/** Test-only hook: replaces in-memory state without touching browser storage. */
export function replaceSettingsForTests(next: GameSettings): void {
  currentSettings = { ...next };
  for (const listener of listeners) listener();
}

export function useSettings(): GameSettings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings);
}

// ---------------------------------------------------------------------------
// Lightweight device recommendation (never applied automatically)
// ---------------------------------------------------------------------------

export interface DeviceProfile {
  cores: number | null;
  memory: number | null;
  coarsePointer: boolean;
  reducedMotion: boolean;
  devicePixelRatio: number;
}

export function readDeviceProfile(): DeviceProfile {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
  const mm = (query: string): boolean => {
    try {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
      return false;
    }
  };
  return {
    cores: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    memory: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
    coarsePointer: mm('(pointer: coarse)'),
    reducedMotion: mm('(prefers-reduced-motion: reduce)'),
    devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  };
}

/** Pure recommendation from cheap browser hints. No benchmark is run. */
export function recommendPreset(profile: DeviceProfile): AppliedPreset {
  const cores = profile.cores ?? 4;
  const memory = profile.memory ?? 4;
  if (profile.coarsePointer || cores <= 4 || memory <= 4) return 'low';
  if (cores >= 8 && memory >= 8 && !profile.reducedMotion) return 'high';
  return 'balanced';
}

// ---------------------------------------------------------------------------
// Derived profiles used by the renderer and UI labels
// ---------------------------------------------------------------------------

export interface RenderProfile {
  renderScale: number;
  particleDensity: number;
  shadowLevel: number;
  effectsEnabled: boolean;
  environmentLevel: number;
  enemySyncModulo: number;
  textureAnisotropy: number;
  backgroundEffects: boolean;
}

/** Numeric profile consumed by rendering code, kept independent from UI labels. */
export function renderProfile(settings: GameSettings): RenderProfile {
  const particleDensity: Record<EffectsTier, number> = { off: 0, low: 0.35, medium: 0.65, high: 1 };
  const shadowLevel: Record<ShadowTier, number> = { off: 0, low: 1, medium: 2, high: 3 };
  const environmentLevel: Record<EnvironmentTier, number> = { off: 0, low: 0.5, high: 1 };
  const enemySyncModulo: Record<EnemyDetailTier, number> = { low: 2, medium: 1, high: 1 };
  const textureAnisotropy: Record<QualityTier, number> = { low: 1, medium: 1, high: 4 };
  return {
    renderScale: settings.renderScale / 100,
    particleDensity: particleDensity[settings.effectsQuality],
    shadowLevel: shadowLevel[settings.shadowQuality],
    effectsEnabled: settings.effectsQuality !== 'off',
    environmentLevel: environmentLevel[settings.environmentEffects],
    enemySyncModulo: enemySyncModulo[settings.enemyDetail],
    textureAnisotropy: textureAnisotropy[settings.textureQuality],
    backgroundEffects: settings.backgroundEffects,
  };
}

export interface FrameGate {
  allow: boolean;
  nextFrameAt: number;
}

/**
 * Frame limiter shared by the game loop. Schedules against an absolute target
 * time rather than a fixed gap, so limits such as 60 FPS stay close to target on
 * 120 Hz and 144 Hz displays instead of snapping to a lower divisor.
 * `nextFrameAt` is a performance.now() timestamp; 0 means unscheduled.
 */
export function nextFrameSchedule(now: number, nextFrameAt: number, limit: FrameRateLimit): FrameGate {
  if (limit === 0) return { allow: true, nextFrameAt: 0 };
  const interval = 1000 / limit;
  if (nextFrameAt === 0) return { allow: true, nextFrameAt: now + interval };
  // 1 ms tolerance absorbs rAF timestamp rounding on high-refresh displays.
  if (now + 1 < nextFrameAt) return { allow: false, nextFrameAt };
  const next = now - nextFrameAt > interval ? now + interval : nextFrameAt + interval;
  return { allow: true, nextFrameAt: next };
}

export function frameRateLabel(limit: FrameRateLimit): string {
  return limit === 0 ? 'Unlimited' : `${limit} FPS`;
}

export function enemyLimitLabel(limit: number): string {
  return limit === 0 ? 'Unlimited' : String(limit);
}
