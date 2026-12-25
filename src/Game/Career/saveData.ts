// Versioned, offline save export/import. Profile-wide data (profile, tutorial,
// career, challenges), device settings and world-specific match state are kept
// in separate top-level fields so future migrations can evolve them safely.

import type { GameRules, SaveGame } from '../../sim/types';
import { getSettings, sanitizeSettings, updateSettings, type GameSettings } from '../../settings';
import type { PlayerProfile, ProgressionRecord } from '../Progression/types';
import { PROFILE_VERSION, normalizeProgressionRecord } from '../Progression/progressionState';
import { getProgressionRecord, replaceProgressionRecord } from '../Progression/profileService';
import { deleteSaveFromDb, migrateSave, saveGameToDb } from '../../save/db';
import { getCareerEngine, replaceCareerFromImport } from './careerService';
import { normalizeCareerState } from './state';
import type { CareerState } from './types';

export const SAVE_FORMAT = 'frontier-save';
export const SAVE_FORMAT_VERSION = 1;

export interface FrontierSaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  exportedAt: number;
  /** Profile-wide persistent progression. */
  profile: ProgressionRecord;
  /** Career colony, tutorial, challenges and base state. */
  career: CareerState;
  /** Device preferences. */
  settings: GameSettings;
  /** World-specific suspended match, if any. */
  match: SaveGame | null;
  checksum?: string;
}

export interface SaveImportResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  save?: FrontierSaveFile;
  migratedFrom?: number;
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeSaveChecksum(data: Omit<FrontierSaveFile, 'checksum' | 'exportedAt'>): string {
  return fnv1a(JSON.stringify({ profile: data.profile, career: data.career, settings: data.settings, match: data.match }));
}

export interface SaveExportExtras {
  match?: SaveGame | null;
  now?: number;
}

export function buildSaveExport(extras: SaveExportExtras = {}): FrontierSaveFile {
  const base: Omit<FrontierSaveFile, 'checksum'> = {
    format: SAVE_FORMAT,
    version: SAVE_FORMAT_VERSION,
    exportedAt: extras.now ?? Date.now(),
    profile: JSON.parse(JSON.stringify(getProgressionRecord())) as ProgressionRecord,
    career: getCareerEngine().exportState(),
    settings: { ...getSettings() },
    match: extras.match ? (JSON.parse(JSON.stringify(extras.match)) as SaveGame) : null,
  };
  return { ...base, checksum: computeSaveChecksum(base) };
}

export function exportSaveJson(extras: SaveExportExtras = {}): string {
  return JSON.stringify(buildSaveExport(extras), null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Validates a save file string/object without modifying live state. */
export function validateSaveImport(input: unknown): SaveImportResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let data: unknown = input;
  if (typeof input === 'string') {
    if (input.trim().length === 0) return { ok: false, errors: ['Save file is empty.'], warnings };
    try {
      data = JSON.parse(input);
    } catch (err) {
      return { ok: false, errors: [`Save file is not valid JSON: ${err instanceof Error ? err.message : String(err)}`], warnings };
    }
  }
  if (!isRecord(data)) return { ok: false, errors: ['Save file must contain a JSON object.'], warnings };
  if (data.format !== SAVE_FORMAT) {
    return { ok: false, errors: ['Unrecognised save format. Expected a FRONTIER save export.'], warnings };
  }
  const version = data.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { ok: false, errors: ['Save file is missing a valid format version.'], warnings };
  }
  if (version > SAVE_FORMAT_VERSION) {
    return { ok: false, errors: [`Save version ${version} was created by a newer build and cannot be imported here.`], warnings };
  }
  let migratedFrom: number | undefined;
  if (version < SAVE_FORMAT_VERSION) migratedFrom = version;

  const checksum = data.checksum;
  if (checksum !== undefined) {
    if (typeof checksum !== 'string') errors.push('Save checksum is malformed.');
    else {
      const expected = computeSaveChecksum({
        format: SAVE_FORMAT,
        version: data.version as number,
        profile: data.profile as ProgressionRecord,
        career: data.career as CareerState,
        settings: data.settings as GameSettings,
        match: (data.match ?? null) as SaveGame | null,
      });
      if (expected !== checksum) errors.push('Save file failed its integrity checksum — the file may be corrupted or modified.');
    }
  } else warnings.push('Save file has no checksum; integrity was only structurally validated.');

  // Profile
  let profile: ProgressionRecord | null = null;
  if (!isRecord(data.profile)) errors.push('Save file is missing player profile data.');
  else {
    const rawProfile = data.profile;
    if (rawProfile.version !== PROFILE_VERSION) {
      errors.push(`Profile schema version ${String(rawProfile.version)} is not supported by this build.`);
    } else if (!isRecord(rawProfile.profile) || typeof rawProfile.profile.username !== 'string') {
      errors.push('Player profile data is malformed.');
    } else {
      const normalized = normalizeProgressionRecord(rawProfile, Date.now());
      if (!Array.isArray(rawProfile.transactions) || !Array.isArray(rawProfile.processedRewardIds)) {
        warnings.push('Profile transactions were missing or malformed and have been repaired.');
      }
      profile = normalized;
    }
  }

  // Career (colony, tutorial, challenges)
  let career: CareerState | null = null;
  if (!isRecord(data.career)) errors.push('Save file is missing Career/colony data.');
  else if (data.career.version !== 1) errors.push(`Career schema version ${String(data.career.version)} is not supported by this build.`);
  else {
    const rawCareer = data.career;
    if (!Array.isArray(rawCareer.columns) || !isRecord(rawCareer.base) || !isRecord(rawCareer.tutorial)) {
      errors.push('Career data is corrupted (base, columns or tutorial state is missing).');
    } else {
      const normalizedCareer = normalizeCareerState(rawCareer, Date.now());
      career = normalizedCareer;
      const completed = Object.keys(normalizedCareer.challenges.completed).length;
      if (completed > 0) warnings.push(`${completed} completed challenge${completed === 1 ? '' : 's'} will be restored (rewards already granted are kept).`);
    }
  }

  // Settings
  const settings = sanitizeSettings(data.settings ?? {});

  // Match save
  let match: SaveGame | null = null;
  if (data.match !== null && data.match !== undefined) {
    const migrated = migrateSave(data.match);
    if (!migrated) errors.push('Embedded world save is corrupted or from an incompatible version.');
    else match = migrated;
  }

  if (errors.length > 0 || !profile || !career) {
    return { ok: false, errors: errors.length > 0 ? errors : ['Save data is incomplete.'], warnings, migratedFrom };
  }
  return {
    ok: true,
    errors: [],
    warnings,
    migratedFrom,
    save: {
      format: SAVE_FORMAT,
      version: SAVE_FORMAT_VERSION,
      exportedAt: typeof data.exportedAt === 'number' && Number.isFinite(data.exportedAt) ? data.exportedAt : Date.now(),
      profile,
      career,
      settings,
      match,
      checksum: typeof checksum === 'string' ? checksum : undefined,
    },
  };
}

/**
 * Applies a previously validated save. Call only after explicit confirmation:
 * this replaces the local profile, Career state, settings and suspended match.
 */
export async function applyImportedSave(result: SaveImportResult): Promise<{ ok: boolean; reason?: string }> {
  if (!result.ok || !result.save) return { ok: false, reason: 'Save has not been validated' };
  const save = result.save;
  replaceProgressionRecord(save.profile);
  replaceCareerFromImport(save.career);
  const sanitized = sanitizeSettings(save.settings);
  updateSettings(sanitized);
  if (save.match) await saveGameToDb(save.match);
  else await deleteSaveFromDb();
  return { ok: true };
}

export function profileSummary(profile: ProgressionRecord): { username: string; level: number; researchPoints: number } {
  const p: PlayerProfile = profile.profile;
  return { username: p.username, level: p.level, researchPoints: p.researchPoints };
}

export function careerTutorialCompleted(state: CareerState): boolean {
  return state.tutorial.completed;
}

// Re-exported for callers validating world-only saves through one module.
export { migrateSave };
export type { SaveGame, GameRules };
