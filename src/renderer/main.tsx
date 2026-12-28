import './polyfills';
import { Component, StrictMode } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource/noto-sans-arabic/400.css';
import '@fontsource/noto-sans-arabic/500.css';
import '@fontsource/noto-sans-arabic/600.css';
import '@fontsource/noto-sans-arabic/700.css';
import 'katex/dist/katex.min.css';
import App from './App';
import { WorkspaceTooltipProvider } from './components/RadixUI';
import { prepareRuntimeApi } from './api';
import { applyRuntimePlatform, installVisualViewportTracking } from './viewport';
import { registerPwa } from './pwa';

class WorkspaceErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('AL-Dafter render recovery:', error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="native-connect-screen">
          <div className="native-connect-card" role="alert">
            <h1>Something went wrong</h1>
            <p>Your local workspace data is safe. Reload to resume where you left off.</p>
            <button type="button" className="primary-button" onClick={() => { this.setState({ error: null }); window.location.reload(); }}>
              Reload workspace
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

applyRuntimePlatform();

const container = document.getElementById('root');
if (!container) throw new Error('AL-Dafter root element is missing.');

const root = createRoot(container);

async function bootstrap(): Promise<void> {
  await prepareRuntimeApi();
  installVisualViewportTracking();
  if (!Capacitor.isNativePlatform()) registerPwa();
  (globalThis as { __AL_DAFTER_MOUNTED__?: boolean }).__AL_DAFTER_MOUNTED__ = true;
  root.render(
    <StrictMode>
      <WorkspaceErrorBoundary>
        <WorkspaceTooltipProvider><App /></WorkspaceTooltipProvider>
      </WorkspaceErrorBoundary>
    </StrictMode>,
  );
}

void bootstrap().catch((error) => {
  console.error('AL-Dafter failed to start.', error);
  (globalThis as { __AL_DAFTER_MOUNTED__?: boolean }).__AL_DAFTER_MOUNTED__ = true;
  root.render(<main className="native-connect-screen"><p className="native-connect-error" role="alert">AL-Dafter could not start local storage.</p></main>);
});
