import {
  PROGRESSION_CONFIG,
  researchPointsEarnedForLevels,
  researchPointsForLevel,
  xpForLevel,
  type ProgressionConfig,
} from './progressionConfig';
import type {
  AwardResult,
  ExperienceReward,
  LevelUpNotice,
  PlayerAchievement,
  PlayerProfile,
  ProgressionRecord,
  PublicPlayerInfo,
  ResearchTransaction,
  UnlockResult,
} from './types';

export const PROFILE_VERSION = 2;
export const DEFAULT_PLAYER_USERNAME = 'DemoPlayer';
export const DEFAULT_PLAYER_ID = 'local-demoplayer';

let idCounter = 0;
export function makeProgressionId(prefix: string, now = Date.now()): string {
  idCounter = (idCounter + 1) % 1_000_000;
  return `${prefix}-${now.toString(36)}-${idCounter.toString(36)}`;
}

function nonNegInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function cleanString(value: unknown, fallback: string, max: number): string {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim().slice(0, max) : fallback;
}

function cleanIdList(value: unknown, maxItems: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (out.length >= maxItems) break;
    if (typeof raw !== 'string') continue;
    const id = raw.trim().slice(0, 160);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function createInitialProfile(now = Date.now()): PlayerProfile {
  return {
    version: PROFILE_VERSION,
    id: DEFAULT_PLAYER_ID,
    username: DEFAULT_PLAYER_USERNAME,
    level: 0,
    experience: 0,
    experienceToNextLevel: xpForLevel(0),
    totalExperienceEarned: 0,
    researchPoints: 0,
    totalResearchPointsEarned: 0,
    totalResearchPointsSpent: 0,
    achievements: [],
    unlockedResearch: [],
    createdAt: now,
    lastPlayedAt: now,
  };
}

export function createInitialRecord(now = Date.now()): ProgressionRecord {
  return {
    version: PROFILE_VERSION,
    profile: createInitialProfile(now),
    transactions: [],
    processedRewardIds: [],
    achievementsClaimed: [],
  };
}

function normalizeAchievements(raw: unknown): PlayerAchievement[] {
  if (!Array.isArray(raw)) return [];
  const out: PlayerAchievement[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim().slice(0, 120) : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const a: PlayerAchievement = { id, completedAt: nonNegInt(r.completedAt) };
    if (typeof r.rewardProcessedAt === 'number' && Number.isFinite(r.rewardProcessedAt)) a.rewardProcessedAt = Math.floor(r.rewardProcessedAt);
    out.push(a);
  }
  return out;
}

function normalizeTransactions(raw: unknown, config: ProgressionConfig): ResearchTransaction[] {
  if (!Array.isArray(raw)) return [];
  const out: ResearchTransaction[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (out.length >= config.limits.maxTransactions) break;
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.slice(0, 160) : '';
    const type = r.type === 'earned' || r.type === 'spent' ? r.type : null;
    const amount = typeof r.amount === 'number' && Number.isFinite(r.amount) && r.amount >= 0 ? Math.floor(r.amount) : null;
    if (!id || seen.has(id) || !type || amount === null) continue;
    seen.add(id);
    const tx: ResearchTransaction = {
      id,
      type,
      amount,
      source: cleanString(r.source, 'unknown', 120),
      timestamp: nonNegInt(r.timestamp),
    };
    if (typeof r.researchId === 'string' && r.researchId.length <= 160) tx.researchId = r.researchId;
    if (typeof r.level === 'number' && Number.isFinite(r.level) && r.level >= 1) tx.level = Math.floor(r.level);
    out.push(tx);
  }
  return out;
}

/**
 * Validates and migrates stored progression. Schema v1 was the initial
 * development schema whose startup backfill could invent progression, so v1
 * records migrate to a clean level-0 progression state. Schema v2 is validated
 * against its earned-experience total; malformed level/XP values never invent
 * progression.
 */
export function normalizeProgressionRecord(raw: unknown, now = Date.now(), config: ProgressionConfig = PROGRESSION_CONFIG): ProgressionRecord {
  const initial = createInitialRecord(now);
  if (!raw || typeof raw !== 'object') return initial;
  const r = raw as Record<string, unknown>;
  const version = typeof r.version === 'number' ? r.version : 0;
  // Legacy development schema (v0/v1): reset invalid progression rather than preserving it.
  if (version !== PROFILE_VERSION) return initial;
  const p = r.profile && typeof r.profile === 'object' ? (r.profile as Record<string, unknown>) : {};
  const totalExperienceEarned = nonNegInt(p.totalExperienceEarned, 0);
  // Derive level and current-level XP strictly from earned experience, and derive
  // research points from the levels achieved (1 per level + 2 bonus every 10th level).
  let level = 0;
  let experience = totalExperienceEarned;
  while (level < config.curve.maxLevel && experience >= xpForLevel(level, config)) {
    experience -= xpForLevel(level, config);
    level++;
  }
  if (level >= config.curve.maxLevel) experience = 0;
  const earnedPoints = researchPointsEarnedForLevels(level, config);
  const spent = Math.min(nonNegInt(p.totalResearchPointsSpent, 0), earnedPoints);
  const profile: PlayerProfile = {
    version: PROFILE_VERSION,
    id: cleanString(p.id, DEFAULT_PLAYER_ID, 120),
    username: cleanString(p.username, DEFAULT_PLAYER_USERNAME, 48),
    level,
    experience,
    experienceToNextLevel: xpForLevel(level, config),
    totalExperienceEarned,
    researchPoints: earnedPoints - spent,
    totalResearchPointsEarned: earnedPoints,
    totalResearchPointsSpent: spent,
    achievements: normalizeAchievements(p.achievements),
    unlockedResearch: cleanIdList(p.unlockedResearch, config.limits.maxUnlockedResearch),
    createdAt: nonNegInt(p.createdAt, now),
    lastPlayedAt: nonNegInt(p.lastPlayedAt, now),
  };
  return {
    version: PROFILE_VERSION,
    profile,
    transactions: normalizeTransactions(r.transactions, config),
    processedRewardIds: cleanIdList(r.processedRewardIds, config.limits.maxProcessedRewards),
    achievementsClaimed: cleanIdList(r.achievementsClaimed, 10000),
  };
}

export interface RewardValidation {
  ok: boolean;
  reason?: string;
  amount?: number;
  source?: string;
  reasonText?: string;
  key?: string;
}

export function validateExperienceReward(
  reward: unknown,
  record: ProgressionRecord,
  config: ProgressionConfig = PROGRESSION_CONFIG,
): RewardValidation {
  if (!reward || typeof reward !== 'object') return { ok: false, reason: 'Reward must be an object' };
  const r = reward as Partial<ExperienceReward>;
  const source = typeof r.source === 'string' ? r.source.trim().slice(0, 120) : '';
  const reasonText = typeof r.reason === 'string' ? r.reason.trim().slice(0, 240) : '';
  if (!source) return { ok: false, reason: 'Reward source is required' };
  if (!reasonText) return { ok: false, reason: 'Reward reason is required' };
  if (typeof r.amount !== 'number' || !Number.isFinite(r.amount) || !Number.isInteger(r.amount) || r.amount <= 0) {
    return { ok: false, reason: 'Reward amount must be a positive whole number' };
  }
  if (r.amount > config.rewards.maxSingleReward) return { ok: false, reason: `Reward exceeds the single-award limit (${config.rewards.maxSingleReward})` };
  let key: string | undefined;
  if (r.idempotencyKey !== undefined) {
    if (typeof r.idempotencyKey !== 'string' || r.idempotencyKey.trim().length === 0 || r.idempotencyKey.length > 200) {
      return { ok: false, reason: 'Reward idempotency key is invalid' };
    }
    key = r.idempotencyKey.trim();
    if (record.processedRewardIds.includes(key)) return { ok: false, duplicate: true, reason: 'Reward has already been processed' } as RewardValidation & { duplicate: boolean };
  }
  return { ok: true, amount: r.amount, source, reasonText, key };
}

/**
 * Pure reward application. Processes each level-up individually and records an
 * earned research-point transaction for every level gained.
 */
export function applyExperienceReward(
  record: ProgressionRecord,
  reward: ExperienceReward,
  now = Date.now(),
  config: ProgressionConfig = PROGRESSION_CONFIG,
): { record: ProgressionRecord; result: AwardResult; notice?: LevelUpNotice; transactionIds: string[] } {
  const validation = validateExperienceReward(reward, record, config) as RewardValidation & { duplicate?: boolean };
  if (!validation.ok || validation.amount === undefined) {
    return { record, result: { ok: false, duplicate: validation.duplicate, reason: validation.reason }, transactionIds: [] };
  }
  const next: ProgressionRecord = {
    ...record,
    profile: { ...record.profile, achievements: record.profile.achievements.map((a) => ({ ...a })), unlockedResearch: [...record.profile.unlockedResearch] },
    transactions: [...record.transactions],
    processedRewardIds: [...record.processedRewardIds],
    achievementsClaimed: [...record.achievementsClaimed],
  };
  const profile = next.profile;
  profile.experience += validation.amount;
  profile.totalExperienceEarned += validation.amount;
  profile.lastPlayedAt = now;

  let levelsGained = 0;
  let researchPointsGained = 0;
  const fromLevel = profile.level;
  const transactionIds: string[] = [];
  while (profile.level < config.curve.maxLevel) {
    const required = xpForLevel(profile.level, config);
    if (profile.experience < required) break;
    profile.experience -= required;
    profile.level += 1;
    // 1 research point per level, plus 2 bonus points whenever the new level is a multiple of 10.
    const gained = researchPointsForLevel(profile.level, config);
    profile.researchPoints += gained;
    profile.totalResearchPointsEarned += gained;
    researchPointsGained += gained;
    levelsGained += 1;
    const tx: ResearchTransaction = {
      id: makeProgressionId('rp', now),
      type: 'earned',
      amount: gained,
      source: 'level-up',
      timestamp: now,
      level: profile.level,
    };
    next.transactions.unshift(tx);
    transactionIds.push(tx.id);
  }
  if (profile.level >= config.curve.maxLevel) profile.experience = 0;
  profile.experienceToNextLevel = xpForLevel(profile.level, config);

  let notice: LevelUpNotice | undefined;
  if (levelsGained > 0) {
    notice = {
      id: makeProgressionId('levelup', now),
      kind: 'level-up',
      fromLevel,
      toLevel: profile.level,
      researchPoints: researchPointsGained,
      createdAt: now,
    };
  }
  if (validation.key) next.processedRewardIds.push(validation.key);
  if (next.transactions.length > config.limits.maxTransactions) next.transactions.length = config.limits.maxTransactions;
  if (next.processedRewardIds.length > config.limits.maxProcessedRewards) {
    next.processedRewardIds.splice(0, next.processedRewardIds.length - config.limits.maxProcessedRewards);
  }
  return {
    record: next,
    result: {
      ok: true,
      awarded: validation.amount,
      levelsGained,
      researchPointsEarned: researchPointsGained,
      notice,
    },
    notice,
    transactionIds,
  };
}

/** Pure research purchase. Never deducts points when any validation fails. */
export function applyResearchPurchase(
  record: ProgressionRecord,
  stage: { id: string; cost: number; prerequisites: readonly string[] },
  now = Date.now(),
  source = 'research',
): { record: ProgressionRecord; result: UnlockResult } {
  const profile = record.profile;
  if (!stage.id || !Number.isInteger(stage.cost) || stage.cost < 0) return { record, result: { ok: false, reason: 'Invalid research stage' } };
  if (profile.unlockedResearch.includes(stage.id)) return { record, result: { ok: false, reason: 'Research is already unlocked' } };
  const missing = stage.prerequisites.filter((p) => !profile.unlockedResearch.includes(p));
  if (missing.length > 0) return { record, result: { ok: false, reason: `Missing prerequisite${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` } };
  if (profile.researchPoints < stage.cost) return { record, result: { ok: false, reason: `Not enough research points (need ${stage.cost}, have ${profile.researchPoints})` } };
  const next: ProgressionRecord = {
    ...record,
    profile: { ...profile, unlockedResearch: [...profile.unlockedResearch, stage.id] },
    transactions: [...record.transactions],
  };
  let transaction: ResearchTransaction | undefined;
  if (stage.cost > 0) {
    next.profile.researchPoints -= stage.cost;
    next.profile.totalResearchPointsSpent += stage.cost;
    transaction = {
      id: makeProgressionId('rp', now),
      type: 'spent',
      amount: stage.cost,
      source,
      timestamp: now,
      researchId: stage.id,
    };
    next.transactions.unshift(transaction);
    if (next.transactions.length > PROGRESSION_CONFIG.limits.maxTransactions) next.transactions.length = PROGRESSION_CONFIG.limits.maxTransactions;
  }
  next.profile.lastPlayedAt = now;
  return { record: next, result: { ok: true, transaction, profile: next.profile } };
}

/**
 * Grants a research stage without spending research points. Used by in-battle
 * credit purchases (credits are deducted by the simulation) and mod scripts.
 * Prerequisites and duplicate checks are identical to a research-point purchase.
 */
export function applyResearchGrant(
  record: ProgressionRecord,
  stage: { id: string; prerequisites: readonly string[] },
  now = Date.now(),
): { record: ProgressionRecord; result: UnlockResult } {
  const profile = record.profile;
  if (!stage.id) return { record, result: { ok: false, reason: 'Invalid research stage' } };
  if (profile.unlockedResearch.includes(stage.id)) return { record, result: { ok: false, reason: 'Research is already unlocked' } };
  const missing = stage.prerequisites.filter((p) => !profile.unlockedResearch.includes(p));
  if (missing.length > 0) return { record, result: { ok: false, reason: `Missing prerequisite${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}` } };
  const next: ProgressionRecord = {
    ...record,
    profile: { ...profile, unlockedResearch: [...profile.unlockedResearch, stage.id], lastPlayedAt: now },
    transactions: [...record.transactions],
  };
  return { record: next, result: { ok: true, profile: next.profile } };
}

export function publicPlayerInfo(profile: PlayerProfile): PublicPlayerInfo {
  return {
    id: profile.id,
    username: profile.username,
    level: profile.level,
    experience: profile.experience,
    experienceToNextLevel: profile.experienceToNextLevel,
    totalExperienceEarned: profile.totalExperienceEarned,
    availableResearchPoints: profile.researchPoints,
    totalResearchPointsEarned: profile.totalResearchPointsEarned,
    unlockedResearch: [...profile.unlockedResearch],
  };
}
