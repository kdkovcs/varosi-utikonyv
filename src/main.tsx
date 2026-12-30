import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/literata';
import { createRoot } from 'react-dom/client';
import App from './App';
import { init } from './store';
import './styles.css';

createRoot(document.getElementById('root')!).render(<App />);
void init();
if ('serviceWorker' in navigator && import.meta.env.PROD) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
