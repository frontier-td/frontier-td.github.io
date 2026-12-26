import { useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import {
  ENEMY_DETAIL_TIERS,
  ENVIRONMENT_TIERS,
  EFFECTS_TIERS,
  FRAME_RATE_OPTIONS,
  MAX_ACTIVE_ENEMY_OPTIONS,
  PRESET_META,
  QUALITY_TIERS,
  RENDER_SCALE_OPTIONS,
  SETTINGS_DEFAULTS,
  SHADOW_TIERS,
  enemyLimitLabel,
  frameRateLabel,
  recommendPreset,
  readDeviceProfile,
  restoreDefaultSettings,
  selectPreset,
  settingsEqual,
  updateSettings,
  useSettings,
  type AppliedPreset,
  type EnemyDetailTier,
  type EnvironmentTier,
  type EffectsTier,
  type FrameRateLimit,
  type QualityTier,
  type RenderScale,
  type SettingsPatch,
  type ShadowTier,
} from '../../settings';
import { resetAllLocalData, resetProgressAndStats } from '../../localData';
import { IconBolt, IconCheck, IconDisplay, IconGauge, IconRefresh, IconSettings, IconSoundOn, IconTrash } from '../common/icons';

type CategoryId = 'graphics' | 'performance' | 'audio' | 'interface' | 'data';

const CATEGORIES: ReadonlyArray<{ id: CategoryId; label: string; blurb: string; icon: typeof IconDisplay }> = [
  { id: 'graphics', label: 'Graphics', blurb: 'Visual quality and rendering detail.', icon: IconDisplay },
  { id: 'performance', label: 'Performance', blurb: 'Frame rate, effects and enemy limits.', icon: IconGauge },
  { id: 'audio', label: 'Audio', blurb: 'Sound cues and interface feedback.', icon: IconSoundOn },
  { id: 'interface', label: 'Interface', blurb: 'HUD feedback, onboarding and motion.', icon: IconSettings },
  { id: 'data', label: 'Local data', blurb: 'Reset progress, statistics and saved browser data.', icon: IconTrash },
];

const CATEGORY_ORDER: CategoryId[] = ['graphics', 'performance', 'audio', 'interface', 'data'];

function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; title?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="set-seg" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.title}
            className={`set-seg-btn ${selected ? 'selected' : ''}`}
            onClick={() => onChange(option.value)}
          >
            {selected && <IconCheck size={12} aria-hidden="true" />}
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`set-switch ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span aria-hidden="true" />
    </button>
  );
}

function SettingRow({ title, description, hint, children }: { title: string; description: string; hint?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-copy">
        <h3 className="set-row-title">
          {title}
          {hint && (
            <span className="set-tip" title={hint} role="img" aria-label={hint}>
              ?
            </span>
          )}
        </h3>
        <p>{description}</p>
      </div>
      <div className="set-control">{children}</div>
    </div>
  );
}

export function SettingsScreen() {
  const settings = useSettings();
  const [category, setCategory] = useState<CategoryId>('graphics');
  const [confirmReset, setConfirmReset] = useState(false);
  const [dataConfirm, setDataConfirm] = useState<'stats' | 'all' | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const [dataMessage, setDataMessage] = useState<string | null>(null);
  const tabRefs = useRef<Record<CategoryId, HTMLButtonElement | null>>({ graphics: null, performance: null, audio: null, interface: null, data: null });

  const profile = useMemo(() => readDeviceProfile(), []);
  const recommended = useMemo(() => recommendPreset(profile), [profile]);
  const dirty = !settingsEqual(settings, SETTINGS_DEFAULTS);
  const isCustom = settings.preset === 'custom';
  const activeCategory = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const patch = (next: SettingsPatch): void => {
    updateSettings(next);
    setConfirmReset(false);
  };

  const onCategoryKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const index = CATEGORY_ORDER.indexOf(category);
    let nextIndex = index;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') nextIndex = (index + 1) % CATEGORY_ORDER.length;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') nextIndex = (index - 1 + CATEGORY_ORDER.length) % CATEGORY_ORDER.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = CATEGORY_ORDER.length - 1;
    else return;
    event.preventDefault();
    const next = CATEGORY_ORDER[nextIndex];
    setCategory(next);
    tabRefs.current[next]?.focus();
  };

  const activePreset = settings.preset === 'custom' ? null : settings.preset;
  const presetSummary = activePreset
    ? PRESET_META[activePreset].summary
    : 'Custom profile — individual settings are active. Choose Low, Balanced or High to start again from a preset.';
  const presetName = activePreset ? PRESET_META[activePreset].name : 'Custom';
  const recommendationText =
    profile.cores !== null || profile.memory !== null
      ? `Based on browser hints (${profile.cores ?? 'unknown'} CPU threads${profile.memory !== null ? `, about ${profile.memory} GB memory` : ''}).`
      : 'Based on the device pointer type and browser hints.';
  const showPresetBar = category === 'graphics' || category === 'performance';

  return (
    <section className="scr scr-settings" aria-labelledby="settings-title">
      <header className="scr-head">
        <div>
          <p className="overline">System</p>
          <h1 id="settings-title">Settings</h1>
          <p className="scr-lead">Tune how FRONTIER looks and performs. Changes apply immediately and are saved in this browser.</p>
        </div>
        <div className="set-status" role="status">
          <span className="set-status-dot" aria-hidden="true" />
          <span>
            Active profile <b>{presetName}</b>
          </span>
        </div>
      </header>

      <div className="set-layout">
        <div className="set-side">
          <div className="set-cats" role="tablist" aria-label="Settings categories" aria-orientation="vertical" onKeyDown={onCategoryKeyDown}>
            {CATEGORIES.map((c) => {
              const active = c.id === category;
              return (
                <button
                  key={c.id}
                  ref={(el) => {
                    tabRefs.current[c.id] = el;
                  }}
                  id={`set-tab-${c.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`set-panel-${c.id}`}
                  tabIndex={active ? 0 : -1}
                  className={`set-cat ${active ? 'selected' : ''}`}
                  onClick={() => setCategory(c.id)}
                >
                  <c.icon size={18} />
                  <span>
                    <b>{c.label}</b>
                    <em>{c.blurb}</em>
                  </span>
                </button>
              );
            })}
          </div>

          <div className={`set-device ${settings.preset === recommended ? 'matches' : ''}`}>
            <p className="overline">Device check</p>
            <h2>
              Suggested: <span>{PRESET_META[recommended].name}</span>
            </h2>
            <p>
              {recommendationText} This is only a suggestion and is never applied automatically.
            </p>
            {settings.preset === recommended ? (
              <span className="set-device-current">
                <IconCheck size={14} aria-hidden="true" /> This profile is active
              </span>
            ) : (
              <button type="button" className="btn secondary small" onClick={() => selectPreset(recommended)}>
                Use {PRESET_META[recommended].name}
              </button>
            )}
          </div>
        </div>

        <div className="set-content">
          {showPresetBar && (
            <section className="set-preset-card" aria-labelledby="set-preset-title">
              <div className="set-preset-head">
                <div>
                  <p className="overline">Performance profile</p>
                  <h2 id="set-preset-title">Choose a starting point</h2>
                  <p>{presetSummary}</p>
                </div>
              </div>
              <div className="set-preset-options" role="radiogroup" aria-label="Performance preset">
                {(['low', 'balanced', 'high'] as AppliedPreset[]).map((id) => {
                  const selected = settings.preset === id;
                  const meta = PRESET_META[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      title={meta.summary}
                      className={`set-preset ${selected ? 'selected' : ''}`}
                      onClick={() => selectPreset(id)}
                    >
                      <span className="set-preset-check" aria-hidden="true">
                        {selected && <IconCheck size={13} />}
                      </span>
                      <span>
                        <b>{meta.name}</b>
                        <em>{id === 'low' ? 'Older and integrated GPUs' : id === 'balanced' ? 'Most systems' : 'Capable GPUs'}</em>
                      </span>
                    </button>
                  );
                })}
                <div className={`set-preset is-custom ${isCustom ? 'selected' : ''}`} aria-live="polite">
                  <span className="set-preset-check" aria-hidden="true">
                    {isCustom && <IconCheck size={13} />}
                  </span>
                  <span>
                    <b>Custom</b>
                    <em>{isCustom ? 'Individual settings active' : 'Set automatically when you change a setting'}</em>
                  </span>
                </div>
              </div>
            </section>
          )}

          <div
            className="set-panel"
            id={`set-panel-${category}`}
            role="tabpanel"
            aria-labelledby={`set-tab-${category}`}
            key={category}
          >
            <div className="set-panel-head">
              <h2>{activeCategory.label}</h2>
              <p>{activeCategory.blurb}</p>
            </div>

            {category === 'graphics' && (
              <>
                <SettingRow
                  title="Rendering resolution"
                  description="Renders the battlefield at a percentage of the display resolution, then scales it to fit. Lower values reduce GPU workload; they may look softer."
                  hint="This does not change your browser zoom or display resolution."
                >
                  <Segmented<RenderScale>
                    label="Rendering resolution"
                    value={settings.renderScale}
                    options={RENDER_SCALE_OPTIONS.map((v) => ({ value: v, label: `${v}%` }))}
                    onChange={(renderScale) => patch({ renderScale })}
                  />
                </SettingRow>
                <SettingRow
                  title="Texture quality"
                  description="Controls texture filtering and sharpness. Low skips mipmaps, Medium uses standard filtering and High adds anisotropic filtering for angled views."
                  hint="Applies to procedural and mod-supplied game textures."
                >
                  <Segmented<QualityTier>
                    label="Texture quality"
                    value={settings.textureQuality}
                    options={QUALITY_TIERS.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))}
                    onChange={(textureQuality) => patch({ textureQuality })}
                  />
                </SettingRow>
                <SettingRow
                  title="Shadow quality"
                  description="Contact shadows under structures and units. Low draws structures and bosses only, Medium adds all enemies and High adds aircraft."
                  hint="Shadows are purely visual and never affect targeting or collision."
                >
                  <Segmented<ShadowTier>
                    label="Shadow quality"
                    value={settings.shadowQuality}
                    options={SHADOW_TIERS.map((v) => ({ value: v, label: v === 'off' ? 'Off' : v[0].toUpperCase() + v.slice(1) }))}
                    onChange={(shadowQuality) => patch({ shadowQuality })}
                  />
                </SettingRow>
                <SettingRow
                  title="Environmental effects"
                  description="Ground shimmer, hazard pulses and deposit glow animation. Low slows the animation; Off freezes it into a still battlefield."
                  hint="Weather-like ambient motion in the battlefield renderer."
                >
                  <Segmented<EnvironmentTier>
                    label="Environmental effects"
                    value={settings.environmentEffects}
                    options={ENVIRONMENT_TIERS.map((v) => ({ value: v, label: v === 'off' ? 'Off' : v[0].toUpperCase() + v.slice(1) }))}
                    onChange={(environmentEffects) => patch({ environmentEffects })}
                  />
                </SettingRow>
                <p className="set-note">
                  Anti-aliasing and VSync are managed by the browser and graphics driver in this build, so they are not exposed as toggles here. Frame pacing is available under Performance.
                </p>
              </>
            )}

            {category === 'performance' && (
              <>
                <SettingRow
                  title="Maximum active enemies"
                  description="Caps how many wave enemies are active at once. Extra enemies wait in the wave queue until room opens. Nothing is deleted, and a wave still ends only after every queued enemy is resolved."
                  hint="Deferred spawning keeps large waves playable on slower machines."
                >
                  <select
                    className="set-select"
                    aria-label="Maximum active enemies"
                    value={settings.maxActiveEnemies}
                    onChange={(e) => patch({ maxActiveEnemies: Number(e.target.value) })}
                  >
                    {MAX_ACTIVE_ENEMY_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v === 0 ? 'Unlimited (engine default)' : enemyLimitLabel(v)}
                      </option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow
                  title="Frame rate limit"
                  description="Caps how often the battlefield redraws. Your display refresh rate is still the upper limit, and simulation speed stays the same at every setting."
                  hint="Unlimited follows the browser's animation frame cadence."
                >
                  <select
                    className="set-select"
                    aria-label="Frame rate limit"
                    value={settings.frameRateLimit}
                    onChange={(e) => patch({ frameRateLimit: Number(e.target.value) as FrameRateLimit })}
                  >
                    {FRAME_RATE_OPTIONS.map((v) => (
                      <option key={v} value={v}>
                        {v === 0 ? 'Unlimited' : frameRateLabel(v)}
                      </option>
                    ))}
                  </select>
                </SettingRow>
                <SettingRow
                  title="Effects and particles"
                  description="Explosion, impact and shot particles, plus shockwave rings. Projectiles and status feedback stay visible even when particles are off."
                  hint="Lower settings reduce additive overdraw during heavy fights."
                >
                  <Segmented<EffectsTier>
                    label="Effects and particles"
                    value={settings.effectsQuality}
                    options={EFFECTS_TIERS.map((v) => ({ value: v, label: v === 'off' ? 'Off' : v[0].toUpperCase() + v.slice(1) }))}
                    onChange={(effectsQuality) => patch({ effectsQuality })}
                  />
                </SettingRow>
                <SettingRow
                  title="Enemy rendering"
                  description="Low updates enemy visuals every other frame and keeps burn and shield effects steady. Medium updates every frame with simplified status animation. High adds full animated detail. Enemy behaviour and damage are unchanged."
                  hint="Visual update frequency only — the simulation always runs at full speed."
                >
                  <Segmented<EnemyDetailTier>
                    label="Enemy rendering"
                    value={settings.enemyDetail}
                    options={ENEMY_DETAIL_TIERS.map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))}
                    onChange={(enemyDetail) => patch({ enemyDetail })}
                  />
                </SettingRow>
                <SettingRow
                  title="Background animation"
                  description="Animated lobby atmosphere and ambient background motion. Turn it off to use still background artwork on lower-performance systems."
                  hint="Does not affect gameplay or the battlefield renderer."
                >
                  <Toggle label="Background animation" checked={settings.backgroundEffects} onChange={(backgroundEffects) => patch({ backgroundEffects })} />
                </SettingRow>
                <p className="set-note">Performance changes take effect during your next deployment or immediately if a match is already running.</p>
              </>
            )}

            {category === 'audio' && (
              <>
                <SettingRow
                  title="Sound"
                  description="Weapon fire, impacts, alarms and interface cues. All game audio is synthesised in your browser — no audio files are downloaded."
                  hint="Audio only starts after your first interaction with the page."
                >
                  <Toggle label="Sound" checked={settings.sound} onChange={(sound) => patch({ sound })} />
                </SettingRow>
                <p className="set-note">Music and separate volume channels are not part of this build, so they are not shown as controls.</p>
              </>
            )}

            {category === 'interface' && (
              <>
                <SettingRow
                  title="Screen shake"
                  description="Camera shake from heavy impacts, explosions and boss kills. Turn off for a steadier view; reduced-motion mode also disables it."
                  hint="Shake is purely visual — it never changes aiming or simulation results."
                >
                  <Toggle label="Screen shake" checked={settings.screenShake} onChange={(screenShake) => patch({ screenShake })} />
                </SettingRow>
                <SettingRow
                  title="Damage numbers"
                  description="Floating numbers over enemies hit by your turrets. Turning this off reduces DOM updates during large fights without hiding health bars."
                  hint="Combat reports and tower telemetry are unaffected."
                >
                  <Toggle label="Damage numbers" checked={settings.damageNumbers} onChange={(damageNumbers) => patch({ damageNumbers })} />
                </SettingRow>
                <SettingRow
                  title="Tutorial tips"
                  description="Short contextual hints for new players. Completed tips stay remembered on this device."
                  hint="You can turn tips back on at any time."
                >
                  <Toggle label="Tutorial tips" checked={settings.tutorialTips} onChange={(tutorialTips) => patch({ tutorialTips })} />
                </SettingRow>
                <SettingRow
                  title="Reduce interface motion"
                  description="Shortens transitions, stops lobby atmosphere movement and removes decorative motion across the interface. Your system reduced-motion preference is always respected."
                  hint="Useful for motion sensitivity or for keeping the interface still."
                >
                  <Toggle label="Reduce interface motion" checked={settings.reducedMotion} onChange={(reducedMotion) => patch({ reducedMotion })} />
                </SettingRow>
                <p className="set-note">Keyboard focus outlines are always shown, and selection never relies on colour alone.</p>
              </>
            )}

            {category === 'data' && (
              <>
                <div className="set-data-card">
                  <div className="set-data-head">
                    <span className="set-data-icon" aria-hidden="true"><IconRefresh size={18} /></span>
                    <div>
                      <h3>Reset progress &amp; statistics</h3>
                      <p>
                        Clears your profile level, XP, research points and <b>all researched unlocks</b>, achievements, lifetime service record, challenge progress,
                        the saved campaign run, tutorial tips and the autoplay preference. Graphics, audio and interface settings, card preferences, installed mods and
                        the server address are kept. Useful for testing research progression from a fresh start.
                      </p>
                    </div>
                  </div>
                  {dataConfirm === 'stats' ? (
                    <div className="set-reset-confirm" role="group" aria-label="Confirm reset progress and statistics">
                      <button
                        type="button"
                        className="btn primary small"
                        disabled={dataBusy}
                        onClick={() => {
                          setDataBusy(true);
                          void resetProgressAndStats()
                            .then(() => {
                              setDataConfirm(null);
                              setDataMessage('Progress and statistics reset. Research, unlocks, achievements and saved run are clean.');
                            })
                            .catch((err) => {
                              setDataMessage(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
                            })
                            .finally(() => setDataBusy(false));
                        }}
                      >
                        {dataBusy ? 'Resetting…' : 'Confirm reset progress'}
                      </button>
                      <button type="button" className="btn ghost small" disabled={dataBusy} onClick={() => setDataConfirm(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn secondary small" onClick={() => { setDataMessage(null); setDataConfirm('stats'); }}>
                      <IconRefresh size={14} aria-hidden="true" /> Reset progress &amp; stats
                    </button>
                  )}
                </div>

                <div className="set-data-card danger">
                  <div className="set-data-head">
                    <span className="set-data-icon" aria-hidden="true"><IconTrash size={18} /></span>
                    <div>
                      <h3>Factory reset local data</h3>
                      <p>
                        Erases <b>everything</b> FRONTIER stores in this browser: profile and research, achievements, service record, challenges, saved campaign,
                        settings, tutorial/UI preferences, player card and server address, installed mods and cached assets. The page reloads into a clean install.
                        This cannot be undone.
                      </p>
                    </div>
                  </div>
                  {dataConfirm === 'all' ? (
                    <div className="set-reset-confirm" role="group" aria-label="Confirm factory reset local data">
                      <button
                        type="button"
                        className="btn danger small"
                        disabled={dataBusy}
                        onClick={() => {
                          setDataBusy(true);
                          void resetAllLocalData()
                            .then(() => {
                              setDataMessage('All local data cleared. Reloading a clean install…');
                              if (typeof window !== 'undefined') window.setTimeout(() => window.location.reload(), 250);
                            })
                            .catch((err) => {
                              setDataMessage(`Reset failed: ${err instanceof Error ? err.message : String(err)}`);
                              setDataBusy(false);
                            });
                        }}
                      >
                        {dataBusy ? 'Clearing local data…' : 'Confirm factory reset'}
                      </button>
                      <button type="button" className="btn ghost small" disabled={dataBusy} onClick={() => setDataConfirm(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button type="button" className="btn danger small" onClick={() => { setDataMessage(null); setDataConfirm('all'); }}>
                      <IconTrash size={14} aria-hidden="true" /> Factory reset local data
                    </button>
                  )}
                </div>
                {dataMessage && (
                  <p className="set-note set-data-message" role="status">{dataMessage}</p>
                )}
              </>
            )}
          </div>

          <div className="set-reset">
            <div>
              <h2>Restore defaults</h2>
              <p>
                Return every graphics, performance, audio and interface option to the <b>Balanced</b> defaults. Saves, installed mods and your service record are not
                affected.
              </p>
            </div>
            {confirmReset ? (
              <div className="set-reset-confirm" role="group" aria-label="Confirm restore defaults">
                <button
                  type="button"
                  className="btn primary small"
                  onClick={() => {
                    restoreDefaultSettings();
                    setConfirmReset(false);
                  }}
                >
                  Confirm restore
                </button>
                <button type="button" className="btn ghost small" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn secondary small"
                disabled={!dirty}
                title={dirty ? 'Restore Balanced defaults' : 'Balanced defaults are already active'}
                onClick={() => setConfirmReset(true)}
              >
                <IconBolt size={14} aria-hidden="true" /> Restore defaults
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
