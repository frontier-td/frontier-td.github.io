import { useRef, useState } from 'react';
import { CUSTOM_LIMITS, makeSeed, sanitizeDraft, type RulesDraft } from '../../sim/rules';
import { IconRefresh } from './icons';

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
