// Persistent player progression and research domain types.

export interface PlayerAchievement {
  id: string;
  completedAt: number;
  rewardProcessedAt?: number;
}

export interface PlayerProfile {
  version: 2;
  id: string;
  username: string;
  level: number;
  /** Experience accumulated toward the next level. */
  experience: number;
  experienceToNextLevel: number;
  totalExperienceEarned: number;
  researchPoints: number;
  totalResearchPointsEarned: number;
  totalResearchPointsSpent: number;
  /** Direct research-point rewards (challenges, research labs), separate from level-up points. */
  bonusResearchPointsEarned: number;
  achievements: PlayerAchievement[];
  unlockedResearch: string[];
  createdAt: number;
  lastPlayedAt: number;
}

export interface ResearchTransaction {
  id: string;
  type: 'earned' | 'spent';
  amount: number;
  source: string;
  timestamp: number;
  researchId?: string;
  level?: number;
}

export interface ExperienceReward {
  source: string;
  amount: number;
  reason: string;
  idempotencyKey?: string;
  matchId?: string;
  metadata?: Record<string, unknown>;
}

export interface LevelUpNotice {
  id: string;
  kind: 'level-up';
  fromLevel: number;
  toLevel: number;
  researchPoints: number;
  createdAt: number;
}

export interface ProgressionRecord {
  version: 2;
  profile: PlayerProfile;
  transactions: ResearchTransaction[];
  processedRewardIds: string[];
  achievementsClaimed: string[];
}

export interface AwardResult {
  ok: boolean;
  duplicate?: boolean;
  reason?: string;
  awarded?: number;
  levelsGained?: number;
  researchPointsEarned?: number;
  notice?: LevelUpNotice;
}

export interface UnlockResult {
  ok: boolean;
  reason?: string;
  transaction?: ResearchTransaction;
  profile?: PlayerProfile;
}

export interface PublicPlayerInfo {
  id: string;
  username: string;
  level: number;
  experience: number;
  experienceToNextLevel: number;
  totalExperienceEarned: number;
  availableResearchPoints: number;
  totalResearchPointsEarned: number;
  unlockedResearch: string[];
}
