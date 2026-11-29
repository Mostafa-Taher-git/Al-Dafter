import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import App from './App';
import { registerPwa } from './pwa';

registerPwa();

const root = document.getElementById('root');
if (!root) throw new Error('AL-Dafter root element is missing.');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
