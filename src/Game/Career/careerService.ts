// App-wide persistent Career service. Owns the singleton CareerEngine, persists
// its state to local storage (offline-safe) and bridges research-point rewards
// into the central progression profile.

import { useMemo, useSyncExternalStore } from 'react';
import { getPlayerProfile, grantResearchPoints, subscribeProgression } from '../Progression/profileService';
import { CareerEngine } from './engine';
import { createInitialCareerState, normalizeCareerState } from './state';
import type { CareerEvent, CareerState } from './types';

export const CAREER_STORAGE_KEY = 'frontier-career-v1';

let engine: CareerEngine | null = null;
let revision = 0;
let lastSavedAt = 0;
const listeners = new Set<() => void>();

function readStored(): unknown | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CAREER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeStored(): void {
  if (!engine || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(engine.state));
    lastSavedAt = Date.now();
  } catch (err) {
    console.warn('[FRONTIER] Career save failed', err);
  }
}

function emitChange(): void {
  revision++;
  for (const listener of listeners) {
    try {
      listener();
    } catch (err) {
      console.warn('[FRONTIER] Career subscriber failed', err);
    }
  }
}

function handleEngineChange(): void {
  writeStored();
  emitChange();
}

/** Loads the persistent Career state. Safe to call repeatedly; never grants progression. */
export function initializeCareer(): CareerState {
  if (engine) return engine.state;
  const stored = readStored();
  engine = new CareerEngine({
    state: stored ? normalizeCareerState(stored, Date.now()) : undefined,
    getUnlockedResearch: () => getPlayerProfile().unlockedResearch,
    awardResearchPoints: (grant) => grantResearchPoints(grant),
    onChange: handleEngineChange,
  });
  // Future research unlocks can change bonuses, enabled floors and weapon availability.
  subscribeProgression(() => emitChange());
  if (!stored) writeStored();
  return engine.state;
}

export function getCareerEngine(): CareerEngine {
  if (!engine) initializeCareer();
  return engine as CareerEngine;
}

export function getCareerState(): CareerState {
  return getCareerEngine().state;
}

export function getCareerRevision(): number {
  return revision;
}

export function subscribeCareer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** React binding for the Career service. */
export function useCareer(): { state: CareerState; engine: CareerEngine; revision: number } {
  const rev = useSyncExternalStore(subscribeCareer, getCareerRevision, getCareerRevision);
  const current = useMemo(() => ({ state: getCareerState(), engine: getCareerEngine(), revision: rev }), [rev]);
  return current;
}

/** Flushes any pending state write; call before exporting or leaving the page. */
export function flushCareerPersistence(): void {
  writeStored();
}

/** Replaces the Career state from a validated, explicitly confirmed import. */
export function replaceCareerFromImport(raw: unknown, now = Date.now()): void {
  const eng = getCareerEngine();
  eng.replaceState(raw, now);
  writeStored();
  emitChange();
}

/** Returns recent Career events? External consumers subscribe to the engine directly. */
export type CareerEventListener = (event: CareerEvent) => void;

export function subscribeCareerEvents(listener: CareerEventListener): () => void {
  return getCareerEngine().subscribe(listener);
}

export function getLastCareerSaveAt(): number {
  return lastSavedAt;
}

/** Abandons a failed (or unwanted) colony by replacing Career state with a fresh level-0 colony. Profile progression is untouched. */
export function resetCareerForFreshStart(now = Date.now()): void {
  const eng = getCareerEngine();
  const fresh = createInitialCareerState(now, (now ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  eng.replaceState(fresh, now);
  writeStored();
  emitChange();
}

/** Test helper: tear down the singleton so tests start from a clean state. */
export function resetCareerServiceForTests(state?: CareerState): void {
  engine = null;
  revision = 0;
  if (typeof window !== 'undefined') {
    try {
      if (state) window.localStorage.setItem(CAREER_STORAGE_KEY, JSON.stringify(state));
      else window.localStorage.removeItem(CAREER_STORAGE_KEY);
    } catch {
      // Storage unavailable in some test environments.
    }
  }
  if (state) engine = new CareerEngine({ state, getUnlockedResearch: () => getPlayerProfile().unlockedResearch, awardResearchPoints: (g) => grantResearchPoints(g), onChange: handleEngineChange });
  emitChange();
}
