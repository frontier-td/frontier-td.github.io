import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Snapshot } from '../../session';
import { getSettings, updateSettings } from '../../settings';

// Lightweight contextual onboarding. Progress is remembered locally; prompts are
// short, dismissible, non-blocking and never gate gameplay.

export type TutorialStepId =
  | 'build_turret'
  | 'place_wall'
  | 'start_wave'
  | 'first_kill'
  | 'upgrade_turret'
  | 'explore'
  | 'focus_target'
  | 'turret_workshop';

export type TutorialActionKind = 'open_build' | 'select_walls' | 'start_wave' | 'select_turret' | 'open_workshop';

export interface TutorialPrompt {
  id: TutorialStepId;
  title: string;
  body: string;
  actionLabel: string | null;
  action: TutorialActionKind | null;
}

interface TutorialStore {
  completed: TutorialStepId[];
  disabled: boolean;
}

const STORAGE_KEY = 'frontier-tutorial-v1';

const STEP_ORDER: TutorialStepId[] = [
  'build_turret',
  'place_wall',
  'start_wave',
  'first_kill',
  'upgrade_turret',
  'explore',
  'focus_target',
  'turret_workshop',
];

const STEP_COPY: Record<TutorialStepId, { title: string; body: string; actionLabel: string | null; action: TutorialActionKind | null }> = {
  build_turret: {
    title: 'Build your first turret',
    body: 'Open Build, choose a turret and move its ghost onto a clear cell near the base. Confirm to place it, or cancel any time.',
    actionLabel: 'Open Build',
    action: 'open_build',
  },
  place_wall: {
    title: 'Shape the route with a wall',
    body: 'Select Walls, then place the ghost wall along the grid to channel enemy movement — permanent builds must always leave a route to the base.',
    actionLabel: 'Select Walls',
    action: 'select_walls',
  },
  start_wave: {
    title: 'Start the first wave',
    body: 'When your defences are ready, launch the assault. Starting a wave is free — every destroyed enemy pays a bounty, and clearing the wave pays a bonus.',
    actionLabel: 'Start Wave',
    action: 'start_wave',
  },
  first_kill: {
    title: 'Hold the line',
    body: 'Turrets fire automatically at enemies in range. Watch the wave and make sure none reach the base.',
    actionLabel: null,
    action: null,
  },
  upgrade_turret: {
    title: 'Upgrade a turret',
    body: 'Select a placed turret to buy Damage, Fire Rate or Range upgrades with your credits.',
    actionLabel: 'Select a turret',
    action: 'select_turret',
  },
  explore: {
    title: 'Explore new territory',
    body: 'Open Build → Infrastructure and purchase Explore surroundings. Each survey ring costs credits (the price rises every ring) and reveals more of the world in every direction.',
    actionLabel: 'Open Build',
    action: 'open_build',
  },
  focus_target: {
    title: 'Focus Target',
    body: 'Select an enemy, then order every compatible turret to focus it. Priority fire prefers the target; exclusive focus waits for it.',
    actionLabel: null,
    action: null,
  },
  turret_workshop: {
    title: 'Try the Turret Workshop',
    body: 'For a specialised loadout, combine a chassis, weapon and payload in the advanced Turret Workshop.',
    actionLabel: 'Open Workshop',
    action: 'open_workshop',
  },
};

function load(): TutorialStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TutorialStore>;
      const completed = Array.isArray(parsed.completed) ? parsed.completed.filter((c): c is TutorialStepId => STEP_ORDER.includes(c as TutorialStepId)) : [];
      return { completed, disabled: !getSettings().tutorialTips };
    }
  } catch {
    // ignore storage errors and fall back to defaults
  }
  return { completed: [], disabled: !getSettings().tutorialTips };
}

function save(store: TutorialStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage errors
  }
}

function applicable(step: TutorialStepId, snap: Snapshot): boolean {
  if (snap.status !== 'playing') return false;
  switch (step) {
    case 'build_turret':
      return snap.turretCount === 0;
    case 'place_wall':
      return snap.turretCount > 0 && snap.wallCount === 0 && !snap.waveActive && snap.wave === 1 && snap.stats.wavesCleared === 0;
    case 'start_wave':
      return snap.turretCount > 0 && !snap.waveActive && snap.stats.wavesCleared === 0;
    case 'first_kill':
      return snap.waveActive && snap.stats.kills === 0;
    case 'upgrade_turret':
      return snap.stats.wavesCleared >= 1 && snap.upgradesBought === 0 && snap.turretCount > 0;
    case 'explore':
      return snap.stats.wavesCleared >= 2 && snap.exploration.tier === 0;
    case 'focus_target':
      return snap.stats.wavesCleared >= 1 && snap.waveActive && snap.enemiesAlive >= 2;
    case 'turret_workshop':
      return snap.stats.wavesCleared >= 1;
  }
}

function impliedCompletion(step: TutorialStepId, snap: Snapshot): boolean {
  switch (step) {
    case 'build_turret':
      return snap.turretCount > 0;
    case 'place_wall':
      // If the first wave has begun, don't nag about walls later.
      return snap.wallCount > 0 || snap.waveActive || snap.wave > 1 || snap.stats.wavesCleared > 0;
    case 'start_wave':
      return snap.waveActive || snap.wave > 1 || snap.stats.wavesCleared > 0;
    case 'first_kill':
      return snap.stats.kills > 0;
    case 'upgrade_turret':
      return snap.upgradesBought > 0;
    case 'explore':
      return snap.exploration.tier > 0;
    case 'focus_target':
      return snap.focus !== null;
    case 'turret_workshop':
      return snap.modal === 'tower';
  }
}

export interface TutorialApi {
  prompt: TutorialPrompt | null;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  dismiss: (id: TutorialStepId) => void;
  complete: (id: TutorialStepId) => void;
}

export function useTutorial(snap: Snapshot | null): TutorialApi {
  const [store, setStore] = useState<TutorialStore>(load);

  // Mark steps as learned as the player naturally performs them.
  useEffect(() => {
    if (!snap) return;
    setStore((prev) => {
      const done = new Set(prev.completed);
      for (const step of STEP_ORDER) {
        if (!done.has(step) && impliedCompletion(step, snap)) done.add(step);
      }
      if (done.size === prev.completed.length) return prev;
      const next: TutorialStore = { ...prev, completed: Array.from(done) };
      save(next);
      return next;
    });
  }, [
    snap?.turretCount,
    snap?.wallCount,
    snap?.waveActive,
    snap?.wave,
    snap?.upgradesBought,
    snap?.exploration.tier,
    snap?.focus,
    snap?.modal,
    snap?.stats.kills,
    snap?.stats.wavesCleared,
  ]);

  const complete = useCallback((id: TutorialStepId) => {
    setStore((prev) => {
      if (prev.completed.includes(id)) return prev;
      const next: TutorialStore = { ...prev, completed: [...prev.completed, id] };
      save(next);
      return next;
    });
  }, []);

  const dismiss = useCallback((id: TutorialStepId) => complete(id), [complete]);

  const setEnabled = useCallback((enabled: boolean) => {
    updateSettings({ tutorialTips: enabled });
    setStore((prev) => {
      const next: TutorialStore = { ...prev, disabled: !enabled };
      save(next);
      return next;
    });
  }, []);

  const prompt = useMemo<TutorialPrompt | null>(() => {
    if (!snap || store.disabled || snap.status !== 'playing') return null;
    if (snap.modal !== 'none') return null;
    for (const step of STEP_ORDER) {
      if (store.completed.includes(step)) continue;
      if (!applicable(step, snap)) continue;
      const copy = STEP_COPY[step];
      return { id: step, title: copy.title, body: copy.body, actionLabel: copy.actionLabel, action: copy.action };
    }
    return null;
  }, [snap, store]);

  return { prompt, enabled: !store.disabled, setEnabled, dismiss, complete };
}
