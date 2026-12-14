import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

/**
 * Runtime platform: behaviour (mobile chrome, editor toolbar, slash-menu
 * suppression, sidebar drawer, IME sheets) keys off this, never viewport
 * width. A narrow desktop window stays desktop; a phone stays mobile at any
 * orientation. Detection order: explicit test override, Capacitor native,
 * Electron preload bridge, then coarse-primary-pointer web (phones/tablets).
 */
export type RuntimePlatform = 'android' | 'ios' | 'desktop' | 'web' | 'mobile';

export interface RuntimePlatformInfo {
  platform: RuntimePlatform;
  isMobile: boolean;
}

const PLATFORM_OVERRIDE_KEY = 'al-dafter:platform-override';
let cachedPlatform: RuntimePlatformInfo | null = null;

export function detectRuntimePlatform(): RuntimePlatformInfo {
  if (cachedPlatform) return cachedPlatform;
  let info: RuntimePlatformInfo = { platform: 'web', isMobile: false };
  try {
    const override = typeof window !== 'undefined' ? window.localStorage.getItem(PLATFORM_OVERRIDE_KEY) : null;
    if (override === 'mobile' || override === 'android' || override === 'ios') {
      info = { platform: override, isMobile: true };
    } else if (override === 'desktop') {
      info = { platform: 'desktop', isMobile: false };
    } else if (override === 'web') {
      info = { platform: 'web', isMobile: false };
    } else if (Capacitor.isNativePlatform()) {
      info = { platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android', isMobile: true };
    } else if (typeof window !== 'undefined' && (window as unknown as { alDafter?: unknown }).alDafter) {
      info = { platform: 'desktop', isMobile: false };
    } else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) {
      info = { platform: 'mobile', isMobile: true };
    }
  } catch {
    info = { platform: 'web', isMobile: false };
  }
  cachedPlatform = info;
  return info;
}

export function isMobilePlatform(): boolean {
  return detectRuntimePlatform().isMobile;
}

/** Stamp `data-platform` / `data-mobile` on <html> before first paint. */
export function applyRuntimePlatform(root: HTMLElement = document.documentElement): RuntimePlatformInfo {
  const info = detectRuntimePlatform();
  root.dataset.platform = info.platform;
  root.dataset.mobile = info.isMobile ? 'true' : 'false';
  root.classList.toggle('is-mobile-platform', info.isMobile);
  return info;
}

/** Reactive mobile-platform flag. The platform cannot change at runtime. */
export function useMobilePlatform(): boolean {
  const [mobile] = useState<boolean>(() => (typeof window === 'undefined' ? false : detectRuntimePlatform().isMobile));
  useEffect(() => { applyRuntimePlatform(); }, []);
  return mobile;
}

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
  if (isMobilePlatform()) return false;
  return !window.matchMedia || window.matchMedia('(pointer: fine)').matches;
}

/** Legacy alias: mobile behaviour now comes from the runtime platform. */
export function useMobileViewport(): boolean {
  return useMobilePlatform();
}
