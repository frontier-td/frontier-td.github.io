import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('FRONTIER: #root element is missing');
createRoot(rootEl).render(<App />);

// PWA: register the offline shell only in production builds (GitHub Pages or any static host).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service workers are a progressive enhancement; the game runs fine without one.
    });
  });
}
