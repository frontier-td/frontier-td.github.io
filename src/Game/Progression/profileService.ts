import { PROGRESSION_CONFIG } from './progressionConfig';
import {
  applyExperienceReward,
  applyResearchPurchase,
  createInitialRecord,
  makeProgressionId,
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

export interface ResearchPointGrant {
  amount: number;
  source: string;
  reason: string;
  idempotencyKey?: string;
}

export interface ResearchPointGrantResult {
  ok: boolean;
  duplicate?: boolean;
  reason?: string;
  awarded?: number;
}

/**
 * Grants direct research points from non-level sources (challenges, research
 * labs). Idempotent through the same processed-reward ledger as experience and
 * persisted with the profile; never grants XP.
 */
export function grantResearchPoints(grant: ResearchPointGrant, now = Date.now()): ResearchPointGrantResult {
  if (!grant || typeof grant !== 'object') return { ok: false, reason: 'Grant must be an object' };
  const source = typeof grant.source === 'string' ? grant.source.trim().slice(0, 120) : '';
  const reason = typeof grant.reason === 'string' ? grant.reason.trim().slice(0, 240) : '';
  const amount = grant.amount;
  if (!source) return { ok: false, reason: 'Research point source is required' };
  if (!reason) return { ok: false, reason: 'Research point reason is required' };
  if (typeof amount !== 'number' || !Number.isFinite(amount) || !Number.isInteger(amount) || amount <= 0) {
    return { ok: false, reason: 'Research point amount must be a positive whole number' };
  }
  if (amount > 1000) return { ok: false, reason: 'Research point grant exceeds the single-award limit' };
  const key = typeof grant.idempotencyKey === 'string' && grant.idempotencyKey.trim().length > 0 ? grant.idempotencyKey.trim().slice(0, 200) : '';
  if (key && currentRecord.processedRewardIds.includes(key)) return { ok: false, duplicate: true, reason: 'Research point grant already processed' };
  const next = snapshotRecord(currentRecord);
  next.profile.bonusResearchPointsEarned += amount;
  next.profile.researchPoints += amount;
  next.profile.totalResearchPointsEarned += amount;
  next.profile.lastPlayedAt = now;
  next.transactions.unshift({
    id: makeProgressionId('rp', now),
    type: 'earned',
    amount,
    source,
    timestamp: now,
  });
  if (next.transactions.length > PROGRESSION_CONFIG.limits.maxTransactions) next.transactions.length = PROGRESSION_CONFIG.limits.maxTransactions;
  if (key) next.processedRewardIds.push(key);
  if (next.processedRewardIds.length > PROGRESSION_CONFIG.limits.maxProcessedRewards) {
    next.processedRewardIds.splice(0, next.processedRewardIds.length - PROGRESSION_CONFIG.limits.maxProcessedRewards);
  }
  commitRecord(next);
  return { ok: true, awarded: amount };
}

/** Renames the local offline profile. Always available without a network connection. */
export function renamePlayerProfile(username: string, now = Date.now()): { ok: boolean; reason?: string; username?: string } {
  const clean = typeof username === 'string' ? username.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) : '';
  if (clean.length < 2) return { ok: false, reason: 'Profile name must be at least 2 characters' };
  const next = snapshotRecord(currentRecord);
  next.profile.username = clean;
  next.profile.lastPlayedAt = now;
  commitRecord(next);
  return { ok: true, username: clean };
}

/**
 * Replaces the in-memory profile with a validated imported record and queues
 * persistence. Used only by save import after explicit user confirmation.
 */
export function replaceProgressionRecord(record: ProgressionRecord): void {
  const normalized = normalizeProgressionRecord(record, Date.now());
  initialized = true;
  initPromise = Promise.resolve(normalized.profile);
  currentRecord = normalized;
  notices = [];
  queuePersist(normalized);
  emit();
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

/** Test helper: replaces in-memory state without touching persistent storage. */
export function replaceProgressionForTests(record: ProgressionRecord, nextNotices: LevelUpNotice[] = []): void {
  currentRecord = normalizeProgressionRecord(snapshotRecord(record), Date.now());
  notices = nextNotices;
  initialized = true;
  emit();
}
