import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { clampZoom, zoomPercent } from '../zoom';

interface UseWorkspaceZoomOptions {
  loading: boolean;
  zoomFactor: number | undefined;
  onPersistZoom: (zoomFactor: number) => void;
}

/**
 * Manages Notion/Obsidian-style workspace zoom (Ctrl+= / Ctrl+- / Ctrl+0 and
 * Ctrl+Wheel), restoring the persisted zoom factor exactly once after vault
 * settings load so a late settings save can never overwrite a newer keypress.
 */
export function useWorkspaceZoom({ loading, zoomFactor, onPersistZoom }: UseWorkspaceZoomOptions): {
  zoomIndicator: string | null;
  persistZoom: (factor: number) => void;
} {
  const [zoomIndicator, setZoomIndicator] = useState<string | null>(null);
  const zoomIndicatorTimerRef = useRef<number | null>(null);
  const zoomRestoredRef = useRef(false);

  const showZoomIndicator = useCallback((factor: number): void => {
    setZoomIndicator(zoomPercent(factor));
    if (zoomIndicatorTimerRef.current) window.clearTimeout(zoomIndicatorTimerRef.current);
    zoomIndicatorTimerRef.current = window.setTimeout(() => setZoomIndicator(null), 1200);
  }, []);

  const persistZoom = useCallback((factor: number): void => {
    const next = clampZoom(factor);
    showZoomIndicator(next);
    onPersistZoom(next);
  }, [onPersistZoom, showZoomIndicator]);

  useEffect(() => {
    if (zoomRestoredRef.current || loading) return;
    zoomRestoredRef.current = true;
    api.zoom.set(zoomFactor ?? 1);
  }, [loading, zoomFactor]);

  useEffect(() => () => {
    if (zoomIndicatorTimerRef.current) window.clearTimeout(zoomIndicatorTimerRef.current);
  }, []);

  useEffect(() => {
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      persistZoom(event.deltaY < 0 ? api.zoom.in() : api.zoom.out());
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [persistZoom]);

  return { zoomIndicator, persistZoom };
}
