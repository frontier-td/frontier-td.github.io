import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('FRONTIER: #root element is missing');
createRoot(rootEl).render(<App />);
