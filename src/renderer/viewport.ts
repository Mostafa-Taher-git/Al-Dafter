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
 * Different mobile runtimes resize differently when the soft keyboard opens:
 * - Android (`adjustResize` + `MainActivity` IME padding) shrinks `window.innerHeight`
 *   AND `visualViewport.height` together so `position: fixed; bottom: 0` already sits
 *   directly on top of the keyboard (`keyboardInset === 0`).
 * - iOS / non-resizing webviews keep `window.innerHeight` at full screen while only
 *   `visualViewport.height` shrinks, so `position: fixed` bars must lift by
 *   `keyboardInset = innerHeight - visualHeight - visualOffsetTop`.
 *
 * Exposes CSS custom properties:
 *   --vvh        visible viewport height (px)
 *   --vv-top     visible viewport offset from the layout viewport top
 *   --kb-inset   layout-viewport keyboard overlap NOT covered by adjustResize (for `position: fixed; bottom`)
 *   --kb-height  total detected keyboard height (px), including adjustResize shrink
 * and toggles `html.is-ime-open` once the keyboard is clearly open.
 */

export interface ImeMetrics {
  /** Uncovered keyboard height relative to layout viewport (`window.innerHeight`); use for `position: fixed; bottom`. */
  keyboardInset: number;
  /** Total detected soft-keyboard height (px), including Android `adjustResize` shrink. */
  keyboardHeight: number;
  visibleHeight: number;
  visibleTop: number;
  keyboardOpen: boolean;
}

export interface NativeImeState {
  open: boolean;
  height: number;
}

export const IME_OPEN_THRESHOLD = 120;

export function computeImeMetrics(
  innerHeight: number,
  visualHeight: number,
  visualOffsetTop = 0,
  threshold = IME_OPEN_THRESHOLD,
  baselineHeight?: number,
  nativeIme?: NativeImeState | null,
): ImeMetrics {
  const layoutHeight = Number.isFinite(innerHeight) ? Math.max(0, innerHeight) : 0;
  const visibleHeight = Number.isFinite(visualHeight) ? Math.max(0, Math.min(layoutHeight || visualHeight, visualHeight)) : layoutHeight;
  const visibleTop = Number.isFinite(visualOffsetTop) ? Math.max(0, visualOffsetTop) : 0;
  const layoutInset = Math.max(0, layoutHeight - visibleHeight - visibleTop);
  const restHeight = baselineHeight !== undefined && Number.isFinite(baselineHeight) ? Math.max(layoutHeight, baselineHeight) : layoutHeight;
  const baselineInset = Math.max(0, restHeight - visibleHeight - visibleTop);
  const nativeHeight = nativeIme?.open && Number.isFinite(nativeIme.height) ? Math.max(0, nativeIme.height) : 0;
  const keyboardHeight = Math.max(layoutInset, baselineInset, nativeHeight);
  // NEVER double-subtract Android adjustResize: fixed elements already sit at `innerHeight`.
  const keyboardInset = layoutInset;
  const keyboardOpen = Boolean(nativeIme?.open) || keyboardHeight > threshold;
  return { keyboardInset, keyboardHeight, visibleHeight, visibleTop, keyboardOpen };
}

export function applyViewportMetrics(root: HTMLElement, metrics: ImeMetrics): void {
  root.style.setProperty('--vvh', `${Math.round(metrics.visibleHeight)}px`);
  root.style.setProperty('--vv-top', `${Math.round(metrics.visibleTop)}px`);
  root.style.setProperty('--kb-inset', `${Math.round(metrics.keyboardInset)}px`);
  root.style.setProperty('--kb-height', `${Math.round(metrics.keyboardHeight)}px`);
  root.classList.toggle('is-ime-open', metrics.keyboardOpen);
}

let currentImeOpen = false;
const imeListeners = new Set<(open: boolean) => void>();

function notifyImeOpen(open: boolean): void {
  if (currentImeOpen === open) return;
  currentImeOpen = open;
  for (const listener of imeListeners) listener(open);
}

/** Subscribe to the single-source soft-keyboard open state (Android native + visualViewport + baseline). */
export function subscribeImeOpen(listener: (open: boolean) => void): () => void {
  imeListeners.add(listener);
  listener(currentImeOpen);
  return () => { imeListeners.delete(listener); };
}

let caretScrollTimer: number | null = null;

function keepFocusedEditableInView(): void {
  if (!isMobilePlatform()) return;
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return;
  const editable = active.closest('.bn-block-outer, .editor-title, textarea, input');
  if (!(editable instanceof HTMLElement) || !editable.closest('.main-scroll')) return;
  if (caretScrollTimer !== null) window.clearTimeout(caretScrollTimer);
  window.requestAnimationFrame(() => {
    caretScrollTimer = window.setTimeout(() => {
      caretScrollTimer = null;
      try {
        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0 && active.isContentEditable) {
          const rect = selection.getRangeAt(0).getBoundingClientRect();
          const targetNode = selection.anchorNode instanceof Element
            ? selection.anchorNode
            : selection.anchorNode?.parentElement;
          const blockEl = targetNode?.closest('.bn-block-outer') ?? editable;
          const toolbarHeight = 56;
          const visibleBottom = (window.visualViewport?.height ?? window.innerHeight) - toolbarHeight;
          if (rect.height > 0 && (rect.bottom > visibleBottom || rect.top < 56)) {
            blockEl.scrollIntoView({ block: 'nearest', behavior: 'auto' });
            return;
          }
        }
        editable.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      } catch { /* scroll best-effort */ }
    }, 80);
  });
}

/** Subscribe to visualViewport, layout resize, and Android native IME bridge; returns a cleanup function. */
export function installVisualViewportTracking(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const viewport = window.visualViewport;
  const root = document.documentElement;
  let lastWidth = Math.round(viewport?.width ?? window.innerWidth);
  let baselineHeight = Math.max(window.innerHeight, viewport?.height ?? window.innerHeight);
  let nativeIme: NativeImeState | null = null;
  let wasOpen = false;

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
    const metrics = computeImeMetrics(
      window.innerHeight,
      visualHeight,
      visualTop,
      IME_OPEN_THRESHOLD,
      baselineHeight,
      nativeIme,
    );
    applyViewportMetrics(root, metrics);
    notifyImeOpen(metrics.keyboardOpen);
    if (metrics.keyboardOpen && !wasOpen) keepFocusedEditableInView();
    wasOpen = metrics.keyboardOpen;
  };
  const onOrientationChange = (): void => {
    lastWidth = -1;
    update();
  };
  const win = window as unknown as {
    __alDafterSetNativeIme?: (open: boolean, heightCssPx: number) => void;
  };
  win.__alDafterSetNativeIme = (open: boolean, heightCssPx: number): void => {
    nativeIme = {
      open: Boolean(open),
      height: Number.isFinite(heightCssPx) ? Math.max(0, heightCssPx) : 0,
    };
    update();
  };
  update();
  viewport?.addEventListener('resize', update);
  viewport?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', onOrientationChange);
  return () => {
    delete win.__alDafterSetNativeIme;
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
