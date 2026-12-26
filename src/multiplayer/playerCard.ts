// Local player card: combines the persistent progression profile, lifelong service stats
// and locally saved card preferences (username, avatar image/preset, accent, tagline).

import { achievementStatuses, loadLifetimeStats } from '../achievements';
import { getPlayerProfile } from '../Game/Progression/profileService';
import {
  LOBBY_LIMITS,
  createDefaultPlayerCard,
  sanitizePlayerCard,
  type PlayerCardInfo,
  type PlayerCardStats,
} from './protocol';

export const PLAYER_CARD_STORAGE_KEY = 'frontier-player-card-v1';

export interface PlayerCardPrefs {
  username: string;
  avatar: string;
  accent: string;
  tagline: string;
}

const DEFAULT_ACCENT = '#879d55';

function storage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // unavailable
  }
  return null;
}

function cleanPrefs(raw: unknown): Partial<PlayerCardPrefs> {
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: Partial<PlayerCardPrefs> = {};
  if (typeof r.username === 'string') out.username = r.username.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LOBBY_LIMITS.usernameMax);
  if (typeof r.avatar === 'string') out.avatar = r.avatar;
  if (typeof r.accent === 'string') out.accent = r.accent;
  if (typeof r.tagline === 'string') out.tagline = r.tagline.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LOBBY_LIMITS.taglineMax);
  return out;
}

export function loadPlayerCardPrefs(): Partial<PlayerCardPrefs> {
  const store = storage();
  if (!store) return {};
  try {
    const raw = store.getItem(PLAYER_CARD_STORAGE_KEY);
    return raw ? cleanPrefs(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** Current stats snapshot sent with the player card. Self-reported by the client (see Multiplayer.md). */
export function getLocalCardStats(): PlayerCardStats {
  const profile = getPlayerProfile();
  const lifetime = loadLifetimeStats();
  const unlocked = achievementStatuses(lifetime).filter((a) => a.unlocked).length;
  return {
    level: profile.level,
    experience: profile.experience,
    experienceToNextLevel: profile.experienceToNextLevel,
    totalExperienceEarned: profile.totalExperienceEarned,
    researchPoints: profile.researchPoints,
    wavesCleared: lifetime.wavesCleared,
    maxWave: lifetime.maxWave,
    totalKills: lifetime.totalKills,
    bossKills: lifetime.bossKills,
    victories: lifetime.victories,
    defeats: lifetime.defeats,
    playTimeSec: Math.round(lifetime.playTimeSec),
    achievements: unlocked,
    unlockedResearch: [...profile.unlockedResearch],
  };
}

/** Builds the local player card from saved preferences plus fresh profile/lifetime stats. */
export function getLocalPlayerCard(overrides?: Partial<PlayerCardPrefs>): PlayerCardInfo {
  const prefs = { ...loadPlayerCardPrefs(), ...(overrides ?? {}) };
  let profileName = 'DemoPlayer';
  try {
    profileName = getPlayerProfile().username || profileName;
  } catch {
    // profile may not be initialized yet — fall back to default name
  }
  const fallback = sanitizePlayerCard(createDefaultPlayerCard(prefs.username || profileName), prefs.username || profileName);
  const mergedPrefs: PlayerCardPrefs = {
    username: prefs.username || profileName,
    avatar: prefs.avatar ?? 'default',
    accent: prefs.accent ?? DEFAULT_ACCENT,
    tagline: prefs.tagline ?? '',
  };
  const card = sanitizePlayerCard(
    { username: mergedPrefs.username, avatar: mergedPrefs.avatar, accent: mergedPrefs.accent, tagline: mergedPrefs.tagline, stats: getLocalCardStats() },
    fallback.username,
  );
  return card;
}

/** Saves sanitized card preferences and returns the refreshed card with current stats. */
export function savePlayerCardPrefs(patch: Partial<PlayerCardPrefs>): PlayerCardInfo {
  const current = getLocalPlayerCard();
  const merged = cleanPrefs({ username: patch.username ?? current.username, avatar: patch.avatar ?? current.avatar, accent: patch.accent ?? current.accent, tagline: patch.tagline ?? current.tagline });
  const card = sanitizePlayerCard(
    {
      username: merged.username || current.username,
      avatar: merged.avatar ?? current.avatar,
      accent: merged.accent ?? current.accent,
      tagline: merged.tagline ?? current.tagline,
      stats: getLocalCardStats(),
    },
    current.username,
  );
  const store = storage();
  if (store) {
    try {
      const prefs: PlayerCardPrefs = { username: card.username, avatar: card.avatar, accent: card.accent, tagline: card.tagline };
      store.setItem(PLAYER_CARD_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // storage full/unavailable — the card still applies for this lobby
    }
  }
  return card;
}

/** Reads an uploaded image into a small square JPEG data URL suitable for the lobby card. */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file (PNG, JPEG or WebP).');
  if (file.size > 5 * 1024 * 1024) throw new Error('Image is too large — use one under 5 MB.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read that image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode that image.'));
    image.src = dataUrl;
  });
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Image editing is unavailable in this browser.');
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
  for (const quality of [0.82, 0.7, 0.58, 0.45]) {
    const out = canvas.toDataURL('image/jpeg', quality);
    if (out.length <= LOBBY_LIMITS.avatarDataUrlMax) return out;
  }
  throw new Error('Image is too complex to use as a card thumbnail.');
}
