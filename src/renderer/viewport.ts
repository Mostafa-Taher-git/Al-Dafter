import { useEffect, useState } from 'react';

/**
 * Soft-keyboard (IME) viewport tracking.
 *
 * Android WebView keeps `100vh`/`100dvh` at the pre-keyboard size while the
 * visual viewport shrinks. Fixed sheets must size against the *visible*
 * viewport instead, so this exposes it as CSS custom properties:
 *   --vvh       visible viewport height (px)
 *   --vv-top    visible viewport offset from the layout viewport top
 *   --kb-inset  keyboard height not covered by the layout viewport
 * and toggles `html.is-ime-open` once the keyboard is clearly open.
 */

export interface ImeMetrics {
  keyboardInset: number;
  visibleHeight: number;
  visibleTop: number;
  keyboardOpen: boolean;
}

export const IME_OPEN_THRESHOLD = 120;

export function computeImeMetrics(
  innerHeight: number,
  visualHeight: number,
  visualOffsetTop = 0,
  threshold = IME_OPEN_THRESHOLD,
  baselineHeight?: number,
): ImeMetrics {
  const layoutHeight = Number.isFinite(innerHeight) ? Math.max(0, innerHeight) : 0;
  const visibleHeight = Number.isFinite(visualHeight) ? Math.max(0, Math.min(layoutHeight || visualHeight, visualHeight)) : layoutHeight;
  const visibleTop = Number.isFinite(visualOffsetTop) ? Math.max(0, visualOffsetTop) : 0;
  const layoutInset = Math.max(0, layoutHeight - visibleHeight - visibleTop);
  const restHeight = baselineHeight !== undefined && Number.isFinite(baselineHeight) ? Math.max(layoutHeight, baselineHeight) : layoutHeight;
  const baselineInset = Math.max(0, restHeight - visibleHeight - visibleTop);
  const keyboardInset = Math.max(layoutInset, baselineInset);
  return { keyboardInset, visibleHeight, visibleTop, keyboardOpen: keyboardInset > threshold };
}

export function applyViewportMetrics(root: HTMLElement, metrics: ImeMetrics): void {
  root.style.setProperty('--vvh', `${Math.round(metrics.visibleHeight)}px`);
  root.style.setProperty('--vv-top', `${Math.round(metrics.visibleTop)}px`);
  root.style.setProperty('--kb-inset', `${Math.round(metrics.keyboardInset)}px`);
  root.classList.toggle('is-ime-open', metrics.keyboardOpen);
}

/** Subscribe to visualViewport and layout resize changes; returns a cleanup function. */
export function installVisualViewportTracking(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const viewport = window.visualViewport;
  const root = document.documentElement;
  let lastWidth = Math.round(viewport?.width ?? window.innerWidth);
  let baselineHeight = Math.max(window.innerHeight, viewport?.height ?? window.innerHeight);

  const update = (): void => {
    const currentWidth = Math.round(viewport?.width ?? window.innerWidth);
    const visualHeight = viewport?.height ?? window.innerHeight;
    const visualTop = viewport?.offsetTop ?? 0;
    if (Math.abs(currentWidth - lastWidth) > 2) {
      lastWidth = currentWidth;
      baselineHeight = Math.max(window.innerHeight, visualHeight);
    } else if (Math.max(window.innerHeight, visualHeight) > baselineHeight) {
      baselineHeight = Math.max(window.innerHeight, visualHeight);
    }
    applyViewportMetrics(root, computeImeMetrics(window.innerHeight, visualHeight, visualTop, IME_OPEN_THRESHOLD, baselineHeight));
  };
  const onOrientationChange = (): void => {
    lastWidth = -1;
    update();
  };
  update();
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', onOrientationChange);
  return () => {
    viewport?.removeEventListener('resize', update);
    viewport?.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    window.removeEventListener('orientationchange', onOrientationChange);
  };
}

/**
 * Text inputs should only steal focus (and summon the keyboard) on desktop
 * pointer devices. Touch and narrow viewports keep the picker grid visible.
 */
export function shouldAutoFocusInput(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth <= 760) return false;
  return !window.matchMedia || window.matchMedia('(pointer: fine)').matches;
}

/** Reactive `<= 760px` flag shared by the mobile-only surfaces. */
export function useMobileViewport(): boolean {
  const [mobile, setMobile] = useState<boolean>(() => typeof window !== 'undefined' && window.innerWidth <= 760);
  useEffect(() => {
    const update = (): void => setMobile(window.innerWidth <= 760);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return mobile;
}
