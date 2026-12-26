import { useCallback, useEffect, useRef, useState } from 'react';
import type { GameRules, SaveGame } from '../../sim/types';
import { AudioFx } from '../../engine/audio/audio';
import { deleteSaveFromDb, loadGameFromDb } from '../../engine/save/db';
import { MainMenu } from '../MainMenu/MainMenu';
import { GameScreen } from '../GameScreen/GameScreen';
import { useSettings } from '../../settings';
import type { NetworkOptions } from '../../multiplayer/protocol';

type Screen =
  | { kind: 'menu' }
  | { kind: 'game'; key: number; rules: GameRules; save: SaveGame | null; network?: NetworkOptions };

export default function App() {
  const audioRef = useRef<AudioFx | null>(null);
  if (!audioRef.current) {
    const a = new AudioFx();
    try {
      a.enabled = localStorage.getItem('frontier-muted') !== '1';
    } catch {
      // storage may be unavailable; audio defaults to on
    }
    audioRef.current = a;
  }
  const audio = audioRef.current;
  const settings = useSettings();

  // Keep the audio layer, motion preference and document chrome in sync with central settings.
  useEffect(() => {
    audio.enabled = settings.sound;
  }, [audio, settings.sound]);
  useEffect(() => {
    document.documentElement.dataset.motion = settings.reducedMotion ? 'reduce' : 'full';
  }, [settings.reducedMotion]);

  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [save, setSave] = useState<SaveGame | null>(null);
  const [saveLoading, setSaveLoading] = useState(true);
  const keyRef = useRef(1);

  const refreshSave = useCallback(async () => {
    setSaveLoading(true);
    const s = await loadGameFromDb();
    setSave(s);
    setSaveLoading(false);
  }, []);

  useEffect(() => {
    if (screen.kind === 'menu') void refreshSave();
  }, [screen.kind, refreshSave]);

  const deploy = useCallback(
    (rules: GameRules) => {
      audio.unlock();
      setScreen({ kind: 'game', key: keyRef.current++, rules, save: null });
    },
    [audio],
  );

  const connectMultiplayer = useCallback(
    (rules: GameRules, network: NetworkOptions) => {
      audio.unlock();
      setScreen({ kind: 'game', key: keyRef.current++, rules, save: null, network });
    },
    [audio],
  );

  const continueGame = useCallback(
    (s: SaveGame) => {
      audio.unlock();
      setScreen({ kind: 'game', key: keyRef.current++, rules: s.rules, save: s });
    },
    [audio],
  );

  const discardSave = useCallback(async () => {
    await deleteSaveFromDb();
    setSave(null);
  }, []);

  const handleExit = useCallback(() => {
    setScreen({ kind: 'menu' });
  }, []);

  const handleRestart = useCallback((rules: GameRules, seed: number) => {
    const next: GameRules = { ...rules, seed: seed >>> 0 };
    setScreen((prev) => ({
      kind: 'game',
      key: prev.kind === 'game' ? Math.max(keyRef.current++, prev.key + 1) : keyRef.current++,
      rules: next,
      save: null,
    }));
  }, []);

  if (screen.kind === 'menu') {
    return (
      <MainMenu
        save={save}
        saveLoading={saveLoading}
        onDeploy={deploy}
        onConnectMultiplayer={connectMultiplayer}
        onContinue={continueGame}
        onDiscardSave={discardSave}
      />
    );
  }

  return (
    <GameScreen
      key={screen.key}
      rules={screen.rules}
      save={screen.save}
      network={screen.network}
      audio={audio}
      onExit={handleExit}
      onRestart={handleRestart}
    />
  );
}
