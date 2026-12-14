import './polyfills';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import 'katex/dist/katex.min.css';
import App from './App';
import { NotionTooltipProvider } from './components/RadixUI';
import { prepareRuntimeApi } from './api';
import { applyRuntimePlatform, installVisualViewportTracking } from './viewport';
import { registerPwa } from './pwa';

applyRuntimePlatform();

const container = document.getElementById('root');
if (!container) throw new Error('AL-Dafter root element is missing.');

const root = createRoot(container);

async function bootstrap(): Promise<void> {
  await prepareRuntimeApi();
  installVisualViewportTracking();
  if (!Capacitor.isNativePlatform()) registerPwa();
  root.render(<StrictMode><NotionTooltipProvider><App /></NotionTooltipProvider></StrictMode>);
}

void bootstrap().catch((error) => {
  console.error('AL-Dafter failed to start.', error);
  root.render(<main className="native-connect-screen"><p className="native-connect-error" role="alert">AL-Dafter could not start local storage.</p></main>);
});
