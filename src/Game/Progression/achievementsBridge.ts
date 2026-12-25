// Bridges the existing lifetime achievement system into central progression.
// Achievements award their configured XP exactly once through awardAchievement.

import { achievementStatuses, loadLifetimeStats, type LifetimeStats } from '../../achievements';
import { awardAchievement, getProgressionRecord } from './profileService';

export function syncProgressionAchievements(stats: LifetimeStats = loadLifetimeStats(), now = Date.now()): number {
  const claimed = new Set(getProgressionRecord().achievementsClaimed);
  let processed = 0;
  for (const status of achievementStatuses(stats)) {
    if (!status.unlocked || claimed.has(status.id)) continue;
    awardAchievement(status.id, now);
    processed++;
  }
  return processed;
}
