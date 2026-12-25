import { createRoot } from 'react-dom/client';
import App from './App';
import { initializeModSystem } from './Game/bootstrap';
import { initializeProgression } from './Game/Progression/profileService';
import { baselineProgressionAchievements } from './Game/Progression/achievementsBridge';
import { initializeCareer } from './Game/Career/careerService';
import './styles.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('FRONTIER: #root element is missing');
const root = createRoot(rootEl);

async function start(): Promise<void> {
  // Register cached installed mods through the shared content managers before
  // the first screen renders. Core content is already loaded; any failure here
  // is reported and the game continues with core content only.
  try {
    const { hydrated, failed, manager } = await initializeModSystem();
    if (failed > 0) console.warn(`[FRONTIER] ${failed} installed mod(s) could not be fully restored on launch.`);
    if (hydrated > 0 && import.meta.env.DEV) console.info(`[FRONTIER] Hydrated ${hydrated} installed mod(s) from local storage.`);
    const errors = manager.diagnostics.errors();
    if (errors.length > 0 && import.meta.env.DEV) console.warn('[FRONTIER] Content diagnostics:', errors);
  } catch (err) {
    console.error('[FRONTIER] Mod system failed to initialise; continuing with core content only', err);
  }
  try {
    await initializeProgression();
    // Never grant startup XP: mark historical achievements as seen only.
    baselineProgressionAchievements();
    // Load the offline Career colony (tutorial flags, challenges, base, economy). Never grants progress.
    initializeCareer();
  } catch (err) {
    console.error('[FRONTIER] Player profile failed to load; using a safe local profile', err);
  }
  root.render(<App />);
}

void start();

// PWA: register the offline shell only in production builds (GitHub Pages or any static host).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service workers are a progressive enhancement; the game runs fine without one.
    });
  });
}
