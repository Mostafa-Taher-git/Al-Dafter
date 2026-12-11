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

export function computeImeMetrics(innerHeight: number, visualHeight: number, visualOffsetTop = 0, threshold = IME_OPEN_THRESHOLD): ImeMetrics {
  const layoutHeight = Number.isFinite(innerHeight) ? Math.max(0, innerHeight) : 0;
  const visibleHeight = Number.isFinite(visualHeight) ? Math.max(0, Math.min(layoutHeight || visualHeight, visualHeight)) : layoutHeight;
  const visibleTop = Number.isFinite(visualOffsetTop) ? Math.max(0, visualOffsetTop) : 0;
  const keyboardInset = Math.max(0, layoutHeight - visibleHeight - visibleTop);
  return { keyboardInset, visibleHeight, visibleTop, keyboardOpen: keyboardInset > threshold };
}

export function applyViewportMetrics(root: HTMLElement, metrics: ImeMetrics): void {
  root.style.setProperty('--vvh', `${Math.round(metrics.visibleHeight)}px`);
  root.style.setProperty('--vv-top', `${Math.round(metrics.visibleTop)}px`);
  root.style.setProperty('--kb-inset', `${Math.round(metrics.keyboardInset)}px`);
  root.classList.toggle('is-ime-open', metrics.keyboardOpen);
}

/** Subscribe to visualViewport changes; returns a cleanup function. */
export function installVisualViewportTracking(): () => void {
  const viewport = typeof window === 'undefined' ? null : window.visualViewport;
  if (!viewport) return () => undefined;
  const root = document.documentElement;
  const update = (): void => {
    applyViewportMetrics(root, computeImeMetrics(window.innerHeight, viewport.height, viewport.offsetTop));
  };
  update();
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  window.addEventListener('orientationchange', update);
  return () => {
    viewport.removeEventListener('resize', update);
    viewport.removeEventListener('scroll', update);
    window.removeEventListener('orientationchange', update);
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
