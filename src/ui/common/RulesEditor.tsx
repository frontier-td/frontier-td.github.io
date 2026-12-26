import { useEffect, useRef, useState } from 'react';
import type { WorldGenConfig } from '../../sim/types';
import { CUSTOM_LIMITS, makeSeed, sanitizeDraft, type RulesDraft } from '../../sim/rules';
import {
  WORLD_BIOMES,
  WORLD_GEN_LIMITS,
  sanitizeWorldGen,
} from '../../sim/worldGen';
import {
  WORLD_SEED_PRESETS,
  matchWorldSeedPreset,
  worldSeedPresetFeatures,
  type WorldSeedPreset,
} from '../../sim/worldPresets';
import { IconCheck, IconRefresh } from './icons';

function textFromDraft(draft: RulesDraft): Record<keyof Omit<RulesDraft, 'aircraftEnabled'>, string> {
  return {
    startingCredits: String(draft.startingCredits),
    baseHealth: String(draft.baseHealth),
    totalWaves: String(draft.totalWaves),
    enemyScaling: String(draft.enemyScaling),
  };
}

function numberOr(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : fallback;
}

function draftFromText(values: Record<keyof Omit<RulesDraft, 'aircraftEnabled'>, string>, aircraftEnabled: boolean, fallback: RulesDraft): RulesDraft {
  return sanitizeDraft({
    startingCredits: numberOr(values.startingCredits, fallback.startingCredits),
    baseHealth: numberOr(values.baseHealth, fallback.baseHealth),
    totalWaves: numberOr(values.totalWaves, fallback.totalWaves),
    aircraftEnabled,
    enemyScaling: numberOr(values.enemyScaling, fallback.enemyScaling),
  });
}

function seedFromText(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(4294967295, Math.trunc(n))) >>> 0;
}

interface RulesDraftFieldsProps {
  draft: RulesDraft;
  onChange: (next: RulesDraft) => void;
  disabled?: boolean;
}

/**
 * Shared specific-rule editor used by both Local Play setup and the multiplayer
 * Match settings sheet. Mount with a `key` tied to the selected preset so the
 * internal text buffers reset when a preset is applied.
 */
export function RulesDraftFields({ draft, onChange, disabled = false }: RulesDraftFieldsProps) {
  const [values, setValues] = useState(() => textFromDraft(draft));
  const [aircraft, setAircraft] = useState(draft.aircraftEnabled);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const limits = CUSTOM_LIMITS;

  // Keep local text buffers in sync when rules are changed externally (preset cards,
  // seed-preset aircraft toggles, format switches) without clobbering raw typing.
  useEffect(() => {
    const local = draftFromText(values, aircraft, draft);
    if (
      local.startingCredits !== draft.startingCredits
      || local.baseHealth !== draft.baseHealth
      || local.totalWaves !== draft.totalWaves
      || local.enemyScaling !== draft.enemyScaling
      || local.aircraftEnabled !== draft.aircraftEnabled
    ) {
      setValues(textFromDraft(draft));
      setAircraft(draft.aircraftEnabled);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.startingCredits, draft.baseHealth, draft.totalWaves, draft.enemyScaling, draft.aircraftEnabled]);

  const commit = (nextValues: typeof values, nextAircraft: boolean): void => {
    setValues(nextValues);
    setAircraft(nextAircraft);
    onChange(draftFromText(nextValues, nextAircraft, draftRef.current));
  };

  const normalize = (): void => {
    const clean = draftFromText(values, aircraft, draftRef.current);
    setValues(textFromDraft(clean));
    setAircraft(clean.aircraftEnabled);
    onChange(clean);
  };

  const field = (
    key: keyof typeof values,
    label: string,
    limit: { min: number; max: number; step: number },
    suffix?: string,
  ) => (
    <label className="re-field">
      <span>{label}{suffix ? <em>{suffix}</em> : null}</span>
      <input
        type="number"
        inputMode={limit.step < 1 ? 'decimal' : 'numeric'}
        min={limit.min}
        max={limit.max}
        step={limit.step}
        value={values[key]}
        disabled={disabled}
        onChange={(event) => commit({ ...values, [key]: event.target.value }, aircraft)}
        onBlur={normalize}
      />
    </label>
  );

  return (
    <div className="re-grid">
      {field('startingCredits', 'Starting credits', limits.startingCredits)}
      {field('baseHealth', 'Base health', limits.baseHealth)}
      {field('totalWaves', 'Total waves', { ...limits.totalWaves, min: 0 }, ' (0 = endless)')}
      {field('enemyScaling', 'Enemy scaling', limits.enemyScaling)}
      <label className="re-toggle re-field-wide">
        <input
          type="checkbox"
          checked={aircraft}
          disabled={disabled}
          onChange={(event) => commit(values, event.target.checked)}
        />
        <span>
          <b>Aircraft operations</b>
          <em>Enables the Airbase, interceptors and enemy bombers. Runways and jets do not need this rule, but still require research.</em>
        </span>
      </label>
    </div>
  );
}

interface SeedFieldProps {
  seed: number;
  onChange: (seed: number) => void;
  disabled?: boolean;
}

/** Shared world-generation seed input with a Randomize action. */
export function SeedField({ seed, onChange, disabled = false }: SeedFieldProps) {
  const [text, setText] = useState(() => String(seed));

  // Sync when a seed preset or external update changes the seed prop.
  useEffect(() => {
    if (seedFromText(text, seed) !== (seed >>> 0)) setText(String(seed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed]);

  const commit = (raw: string): void => {
    setText(raw);
    const trimmed = raw.trim();
    if (trimmed === '') return;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return;
    onChange(Math.max(0, Math.min(4294967295, Math.trunc(n))) >>> 0);
  };

  const normalize = (): void => {
    const clean = seedFromText(text, seed);
    setText(String(clean));
    onChange(clean);
  };

  const randomize = (): void => {
    const next = makeSeed();
    setText(String(next));
    onChange(next);
  };

  return (
    <div className="re-seed-row">
      <label className="re-field re-seed-field">
        <span>Generation seed</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={4294967295}
          step={1}
          value={text}
          disabled={disabled}
          onChange={(event) => commit(event.target.value)}
          onBlur={normalize}
        />
      </label>
      <button type="button" className="btn ghost small re-randomize" onClick={randomize} disabled={disabled} title="Generate a new random seed">
        <IconRefresh size={14} aria-hidden="true" />
        Randomize
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// World generation feature controls: preset seeds + configurable spawn rates
// ---------------------------------------------------------------------------

export interface WorldPresetPickerProps {
  seed: number;
  worldGen: WorldGenConfig;
  /** When known, presets that toggle aircraft operations only match when this agrees. */
  aircraftEnabled?: boolean;
  onApply: (preset: WorldSeedPreset) => void;
  disabled?: boolean;
}

/** List of curated seed presets grouped/labelled by the features they enable. */
export function WorldPresetPicker({ seed, worldGen, aircraftEnabled, onApply, disabled = false }: WorldPresetPickerProps) {
  const active = matchWorldSeedPreset(seed, worldGen, aircraftEnabled);
  return (
    <div className="re-world-presets">
      <div className="re-world-presets-head">
        <span>Preset seeds by feature</span>
        <em>{active ? `Active preset: ${active.name}` : 'Custom seed / custom rates'}</em>
      </div>
      <div className="re-preset-grid" role="listbox" aria-label="Preset world seeds">
        {WORLD_SEED_PRESETS.map((preset) => {
          const selected = active?.id === preset.id;
          const features = worldSeedPresetFeatures(preset);
          return (
            <button
              key={preset.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={`re-preset-card ${selected ? 'selected' : ''}`}
              disabled={disabled}
              title={preset.description}
              onClick={() => onApply(preset)}
            >
              <span className="re-preset-top">
                <b>{preset.name}</b>
                {selected && <IconCheck size={13} aria-hidden="true" />}
                <em>#{preset.seed}</em>
              </span>
              <span className="re-preset-tag">{preset.tagline}</span>
              <span className="re-preset-tags">
                {preset.tags.map((tag) => <i key={tag}>{tag}</i>)}
              </span>
              <span className="re-preset-features">{features.join(' · ')}</span>
            </button>
          );
        })}
      </div>
      <p className="re-world-preset-note">
        {active
          ? `${active.description} Selecting a preset applies its seed and enables its listed features; every rate below stays editable afterwards.`
          : 'Custom world: pick a preset above to apply its seed and features, or fine-tune the seed and spawn rates below. Presets work identically offline and in multiplayer lobbies.'}
      </p>
    </div>
  );
}

const WORLD_GEN_FIELDS: ReadonlyArray<{
  key: 'depositRate' | 'obstacleRate' | 'hazardRate' | 'starterDeposits';
  label: string;
  help: string;
  format: (value: number) => string;
}> = [
  { key: 'depositRate', label: 'Resource deposits', help: 'Random minable formations per chunk', format: (v) => `×${v.toFixed(1)}` },
  { key: 'obstacleRate', label: 'Natural formations', help: 'Boulders, ice shelves, thickets', format: (v) => `×${v.toFixed(1)}` },
  { key: 'hazardRate', label: 'Lava & swamp pools', help: 'Natural hazard sources', format: (v) => `×${v.toFixed(1)}` },
  { key: 'starterDeposits', label: 'Starter deposits', help: 'Fixed deposits near the base', format: (v) => String(Math.round(v)) },
];

export interface WorldGenFieldsProps {
  worldGen: WorldGenConfig;
  onChange: (next: WorldGenConfig) => void;
  disabled?: boolean;
}

/** Slider controls for configurable world-generation spawn rates. */
export function WorldGenFields({ worldGen, onChange, disabled = false }: WorldGenFieldsProps) {
  const clean = sanitizeWorldGen(worldGen);
  return (
    <div className="re-worldgen-grid" role="group" aria-label="World generation spawn rates">
      <label className="re-worldgen-field re-worldgen-biome">
        <span className="re-worldgen-copy">
          <b>World biome</b>
          <em>Mixed procedural regions, or one biome everywhere</em>
        </span>
        <select
          value={clean.biome === undefined ? '' : String(clean.biome)}
          disabled={disabled}
          aria-label="World biome"
          onChange={(event) => {
            const raw = event.target.value;
            onChange(sanitizeWorldGen({ ...clean, biome: raw === '' ? undefined : (Number(raw) as NonNullable<WorldGenConfig['biome']>) }));
          }}
        >
          <option value="">Mixed biomes</option>
          {WORLD_BIOMES.map((biome) => (
            <option key={biome.id} value={biome.id}>
              {biome.name}{biome.hazard ? (biome.hazard === 'lava' ? ' · lava' : ' · deep pools') : ''}
            </option>
          ))}
        </select>
      </label>
      {WORLD_GEN_FIELDS.map((field) => {
        const limit = WORLD_GEN_LIMITS[field.key];
        const value = clean[field.key];
        return (
          <label className="re-worldgen-field" key={field.key}>
            <span className="re-worldgen-copy">
              <b>{field.label}</b>
              <em>{field.help}</em>
            </span>
            <input
              type="range"
              min={limit.min}
              max={limit.max}
              step={limit.step}
              value={value}
              disabled={disabled}
              aria-label={field.label}
              aria-valuetext={`${field.label} ${field.format(value)}`}
              onChange={(event) => onChange(sanitizeWorldGen({ ...clean, [field.key]: Number(event.target.value) }))}
            />
            <output>{field.format(value)}</output>
          </label>
        );
      })}
    </div>
  );
}
