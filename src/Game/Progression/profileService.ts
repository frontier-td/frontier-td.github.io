import { PROGRESSION_CONFIG } from './progressionConfig';
import {
  applyExperienceReward,
  applyResearchGrant,
  applyResearchPurchase,
  createInitialRecord,
  normalizeProgressionRecord,
  publicPlayerInfo,
} from './progressionState';
import type {
  AwardResult,
  ExperienceReward,
  LevelUpNotice,
  PlayerProfile,
  ProgressionRecord,
  PublicPlayerInfo,
  UnlockResult,
} from './types';

// ---------------------------------------------------------------------------
// Persistent profile service (IndexedDB primary, localStorage fallback)
// ---------------------------------------------------------------------------

export const PROFILE_DB_NAME = 'frontier-profile';
export const PROFILE_DB_VERSION = 2;
export const PROFILE_STORE = 'profile';
export const PROFILE_KEY = 'current';
export const PROFILE_FALLBACK_KEY = 'frontier-profile-v1';

interface StorageAdapter {
  load(): Promise<unknown | null>;
  save(record: ProgressionRecord): Promise<void>;
}

function openProfileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(PROFILE_DB_NAME, PROFILE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PROFILE_STORE)) db.createObjectStore(PROFILE_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Could not open profile database'));
  });
}

const idbAdapter: StorageAdapter = {
  async load() {
    const db = await openProfileDb();
    try {
      return await new Promise<unknown>((resolve, reject) => {
        const tx = db.transaction(PROFILE_STORE, 'readonly');
        const req = tx.objectStore(PROFILE_STORE).get(PROFILE_KEY);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error ?? new Error('Profile load failed'));
      });
    } finally {
      db.close();
    }
  },
  async save(record) {
    const db = await openProfileDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PROFILE_STORE, 'readwrite');
        tx.objectStore(PROFILE_STORE).put(record, PROFILE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Profile save failed'));
        tx.onabort = () => reject(tx.error ?? new Error('Profile save aborted'));
      });
    } finally {
      db.close();
    }
  },
};

const localAdapter: StorageAdapter = {
  async load() {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem(PROFILE_FALLBACK_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  async save(record) {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(PROFILE_FALLBACK_KEY, JSON.stringify(record));
  },
};

let useFallbackStorage = false;
let storageProbed = false;

async function loadStoredRecord(): Promise<unknown | null> {
  if (!storageProbed) {
    try {
      if (typeof indexedDB !== 'undefined') {
        const stored = await idbAdapter.load();
        storageProbed = true;
        if (stored !== null) return stored;
        // Recover a profile previously saved through the localStorage fallback.
        try {
          return await localAdapter.load();
        } catch {
          return null;
        }
      }
    } catch {
      // Fall through to localStorage when IndexedDB is blocked or unavailable.
    }
    storageProbed = true;
    useFallbackStorage = true;
  }
  if (useFallbackStorage) {
    try {
      return await localAdapter.load();
    } catch {
      return null;
    }
  }
  return null;
}

let currentRecord: ProgressionRecord = createInitialRecord();
let notices: LevelUpNotice[] = [];
let initialized = false;
let initPromise: Promise<PlayerProfile> | null = null;
let writeChain: Promise<void> = Promise.resolve();
let persistenceError: string | null = null;
let revision = 0;
const listeners = new Set<() => void>();

function snapshotRecord(record: ProgressionRecord): ProgressionRecord {
  return {
    version: record.version,
    profile: {
      ...record.profile,
      achievements: record.profile.achievements.map((a) => ({ ...a })),
      unlockedResearch: [...record.profile.unlockedResearch],
    },
    transactions: record.transactions.map((t) => ({ ...t })),
    processedRewardIds: [...record.processedRewardIds],
    achievementsClaimed: [...record.achievementsClaimed],
  };
}

function emit(): void {
  revision++;
  for (const listener of listeners) listener();
}

function queuePersist(record: ProgressionRecord): void {
  const snapshot = snapshotRecord(record);
  writeChain = writeChain
    .catch(() => undefined)
    .then(async () => {
      if (!useFallbackStorage) {
        try {
          await idbAdapter.save(snapshot);
          persistenceError = null;
          return;
        } catch (err) {
          persistenceError = err instanceof Error ? err.message : String(err);
          useFallbackStorage = true;
        }
      }
      try {
        await localAdapter.save(snapshot);
        persistenceError = null;
      } catch (err) {
        persistenceError = err instanceof Error ? err.message : String(err);
      }
    });
}

function commitRecord(next: ProgressionRecord, notice?: LevelUpNotice): void {
  currentRecord = next;
  if (notice) {
    notices = [...notices, notice].slice(-PROGRESSION_CONFIG.limits.maxNotices);
  }
  queuePersist(next);
  emit();
}

/** Loads and migrates the persistent profile. Safe to call repeatedly. */
export function initializeProgression(): Promise<PlayerProfile> {
  if (initialized) return Promise.resolve(currentRecord.profile);
  if (initPromise) return initPromise;
  initPromise = (async () => {
    let raw: unknown = null;
    try {
      raw = await loadStoredRecord();
    } catch {
      raw = null;
    }
    currentRecord = normalizeProgressionRecord(raw, Date.now());
    initialized = true;
    // Normalising an older/malformed record writes the repaired schema once.
    if (raw === null) queuePersist(currentRecord);
    else if ((raw as { version?: unknown })?.version !== 2) queuePersist(currentRecord);
    emit();
    return currentRecord.profile;
  })();
  return initPromise;
}

export function isProgressionInitialized(): boolean {
  return initialized;
}

export async function flushProgressionPersistence(): Promise<void> {
  await writeChain.catch(() => undefined);
}

export function getProgressionRecord(): ProgressionRecord {
  return currentRecord;
}

export function getPlayerProfile(): PlayerProfile {
  return currentRecord.profile;
}

export function getPublicPlayerInfo(): PublicPlayerInfo {
  return publicPlayerInfo(currentRecord.profile);
}

export function getProgressionRevision(): number {
  return revision;
}

export function getProgressionNotices(): readonly LevelUpNotice[] {
  return notices;
}

export function getPersistenceError(): string | null {
  return persistenceError;
}

export interface ProgressionSnapshot {
  profile: PlayerProfile;
  notices: LevelUpNotice[];
  transactions: ProgressionRecord['transactions'];
  revision: number;
}

export function getProgressionSnapshot(): ProgressionSnapshot {
  return {
    profile: currentRecord.profile,
    notices,
    transactions: currentRecord.transactions,
    revision,
  };
}

export function subscribeProgression(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dismissProgressionNotice(id: string): void {
  const next = notices.filter((n) => n.id !== id);
  if (next.length === notices.length) return;
  notices = next;
  emit();
}

/**
 * Central experience entry point. All gameplay, achievement and future reward
 * sources must pass through here. Invalid and duplicate rewards are rejected.
 */
export function awardExperience(reward: ExperienceReward, now = Date.now()): AwardResult {
  const { record, result, notice } = applyExperienceReward(currentRecord, reward, now, PROGRESSION_CONFIG);
  if (!result.ok) return result;
  commitRecord(record, notice);
  return result;
}

/**
 * Records achievement completion and grants its configured experience once.
 * Completion and reward processing are idempotent and persisted together.
 */
export function awardAchievement(achievementId: string, now = Date.now()): AwardResult {
  if (!achievementId || typeof achievementId !== 'string') return { ok: false, reason: 'Achievement id is required' };
  if (currentRecord.achievementsClaimed.includes(achievementId)) {
    return { ok: false, duplicate: true, reason: 'Achievement reward already processed' };
  }
  const base = snapshotRecord(currentRecord);
  const existing = base.profile.achievements.find((a) => a.id === achievementId);
  if (!existing) base.profile.achievements.push({ id: achievementId, completedAt: now });
  base.achievementsClaimed.push(achievementId);
  const xp = PROGRESSION_CONFIG.achievementXp[achievementId] ?? 0;
  let finalRecord = base;
  let result: AwardResult = { ok: true, awarded: 0, levelsGained: 0, researchPointsEarned: 0 };
  let notice: LevelUpNotice | undefined;
  if (xp > 0) {
    const applied = applyExperienceReward(
      base,
      {
        source: 'achievement',
        amount: xp,
        reason: `Achievement: ${achievementId}`,
        idempotencyKey: `achievement:${achievementId}`,
      },
      now,
      PROGRESSION_CONFIG,
    );
    if (applied.result.ok) {
      finalRecord = applied.record;
      result = applied.result;
      notice = applied.notice;
    }
  }
  finalRecord.profile.achievements = finalRecord.profile.achievements.map((a) =>
    a.id === achievementId ? { ...a, rewardProcessedAt: now } : a,
  );
  commitRecord(finalRecord, notice);
  return result;
}

/** Spends research points atomically through the central profile service. */
export function unlockResearchWithProfile(
  stage: { id: string; cost: number; prerequisites: readonly string[] },
  source = 'research',
  now = Date.now(),
): UnlockResult {
  const purchased = applyResearchPurchase(currentRecord, stage, now, source);
  if (!purchased.result.ok) return purchased.result;
  let finalRecord = purchased.record;
  let notice: LevelUpNotice | undefined;
  const xp = PROGRESSION_CONFIG.rewards.researchUnlock;
  if (xp > 0) {
    const applied = applyExperienceReward(
      finalRecord,
      {
        source: 'research',
        amount: xp,
        reason: `Research unlocked: ${stage.id}`,
        idempotencyKey: `research-unlock:${stage.id}`,
      },
      now,
      PROGRESSION_CONFIG,
    );
    if (applied.result.ok) {
      finalRecord = applied.record;
      notice = applied.notice;
    }
  }
  commitRecord(finalRecord, notice);
  return { ...purchased.result, profile: finalRecord.profile };
}

/**
 * Records a research stage already paid for with in-match credits (or granted
 * by a trusted gameplay flow). Does not deduct research points; awards the same
 * one-time research XP as a research-point purchase and persists immediately.
 */
export function grantResearchWithProfile(
  stage: { id: string; cost: number; prerequisites: readonly string[] },
  source = 'battle',
  now = Date.now(),
): UnlockResult {
  const granted = applyResearchGrant(currentRecord, stage, now);
  if (!granted.result.ok) return granted.result;
  let finalRecord = granted.record;
  let notice: LevelUpNotice | undefined;
  const xp = PROGRESSION_CONFIG.rewards.researchUnlock;
  if (xp > 0) {
    const applied = applyExperienceReward(
      finalRecord,
      {
        source,
        amount: xp,
        reason: `Research unlocked: ${stage.id}`,
        idempotencyKey: `research-unlock:${stage.id}`,
      },
      now,
      PROGRESSION_CONFIG,
    );
    if (applied.result.ok) {
      finalRecord = applied.record;
      notice = applied.notice;
    }
  }
  commitRecord(finalRecord, notice);
  return { ...granted.result, profile: finalRecord.profile };
}

/** Marks already-unlocked legacy lifetime achievements as seen without awarding XP. */
export function markAchievementsBaseline(ids: readonly string[], now = Date.now()): number {
  if (ids.length === 0) return 0;
  const base = snapshotRecord(currentRecord);
  let added = 0;
  for (const id of ids) {
    if (!id || base.achievementsClaimed.includes(id)) continue;
    base.achievementsClaimed.push(id);
    const existing = base.profile.achievements.find((a) => a.id === id);
    if (!existing) base.profile.achievements.push({ id, completedAt: now, rewardProcessedAt: now });
    else if (existing.rewardProcessedAt === undefined) existing.rewardProcessedAt = now;
    added++;
  }
  if (added > 0) commitRecord(base);
  return added;
}

/** Resets the persistent profile to a clean level-0 record and persists the reset. */
export function resetProgression(now = Date.now()): PlayerProfile {
  currentRecord = createInitialRecord(now);
  notices = [];
  persistenceError = null;
  initPromise = Promise.resolve(currentRecord.profile);
  initialized = true;
  queuePersist(currentRecord);
  emit();
  return currentRecord.profile;
}

/** Test helper: replaces in-memory state without touching persistent storage. */
export function replaceProgressionForTests(record: ProgressionRecord, nextNotices: LevelUpNotice[] = []): void {
  currentRecord = normalizeProgressionRecord(snapshotRecord(record), Date.now());
  notices = nextNotices;
  initialized = true;
  emit();
}
