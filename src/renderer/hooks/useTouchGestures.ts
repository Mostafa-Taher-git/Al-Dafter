import { useEffect, useRef } from 'react';

export interface TouchGestureOptions {
  /** Element receiving touch gestures (pinch, double-tap, 2D pan, horizontal swipe). */
  ref: React.RefObject<HTMLElement | null>;
  enabled?: boolean;
  /** Current numeric zoom factor (1 = fit / default). */
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  /** Called during pinch or double-tap zoom changes. */
  onZoomChange?: (nextZoom: number) => void;
  /** Optional 2D pan handler when zoomed (`zoom > 1.02`). Receives delta `(dx, dy)`. */
  onPanDelta?: (dx: number, dy: number) => void;
  /** Optional double-tap toggle (defaults to toggling `1` <-> `2`). */
  onDoubleTap?: () => void;
  /** Axis-locked horizontal swipe when NOT zoomed (`zoom <= 1.05`). */
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
}

function touchDistance(a: Touch, b: Touch): number {
  const dx = a.clientX - b.clientX;
  const dy = a.clientY - b.clientY;
  return Math.hypot(dx, dy);
}

/**
 * Native-grade multi-touch gesture hook for mobile document readers, artwork viewers,
 * and canvases:
 * - 2-finger pinch-to-zoom (prevents browser shell scaling)
 * - Double-tap zoom toggle (ignores interactive controls)
 * - Smooth 1-finger 2D pan while zoomed
 * - Axis-locked horizontal swipe (PDF pages / PPTX slides) when unzoomed
 */
export function useTouchGestures(options: TouchGestureOptions): void {
  const optsRef = useRef(options);
  optsRef.current = options;

  useEffect(() => {
    const el = optsRef.current.ref.current;
    if (!el || optsRef.current.enabled === false) return;

    let pinchStartDist = 0;
    let pinchStartZoom = 1;
    let panLastX = 0;
    let panLastY = 0;
    let isPanning = false;
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let swipeTracking = false;
    let hadMultiTouch = false;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    const isInteractive = (target: EventTarget | null): boolean => {
      const node = target as HTMLElement | null;
      return Boolean(node?.closest?.('button, input, textarea, select, a, [role="button"]'));
    };

    const onTouchStart = (event: TouchEvent): void => {
      const { zoom, onZoomChange, onPanDelta, onSwipeLeft, onSwipeRight } = optsRef.current;
      if (event.touches.length === 2 && onZoomChange) {
        hadMultiTouch = true;
        swipeTracking = false;
        isPanning = false;
        pinchStartDist = touchDistance(event.touches[0]!, event.touches[1]!);
        pinchStartZoom = zoom;
        return;
      }
      if (event.touches.length === 1 && !isInteractive(event.target)) {
        hadMultiTouch = false;
        const t = event.touches[0]!;
        if (zoom > 1.04 && onPanDelta) {
          isPanning = true;
          panLastX = t.clientX;
          panLastY = t.clientY;
          swipeTracking = false;
        } else if (onSwipeLeft || onSwipeRight) {
          swipeTracking = true;
          swipeStartX = t.clientX;
          swipeStartY = t.clientY;
          swipeStartTime = Date.now();
        }
      }
    };

    const onTouchMove = (event: TouchEvent): void => {
      const { onZoomChange, onPanDelta, minZoom = 0.5, maxZoom = 4 } = optsRef.current;
      if (event.touches.length === 2 && onZoomChange && pinchStartDist > 8) {
        event.preventDefault();
        const dist = touchDistance(event.touches[0]!, event.touches[1]!);
        const raw = pinchStartZoom * (dist / pinchStartDist);
        const clamped = Math.max(minZoom, Math.min(maxZoom, +raw.toFixed(2)));
        onZoomChange(clamped);
        return;
      }
      if (event.touches.length === 1 && isPanning && onPanDelta) {
        event.preventDefault();
        const t = event.touches[0]!;
        const dx = t.clientX - panLastX;
        const dy = t.clientY - panLastY;
        panLastX = t.clientX;
        panLastY = t.clientY;
        onPanDelta(dx, dy);
      }
    };

    const onTouchEnd = (event: TouchEvent): void => {
      const { zoom, onZoomChange, onDoubleTap, onSwipeLeft, onSwipeRight } = optsRef.current;
      if (event.touches.length < 2) pinchStartDist = 0;
      if (event.touches.length > 0) return;

      const changed = event.changedTouches[0];
      if (!changed) {
        isPanning = false;
        swipeTracking = false;
        return;
      }

      if (swipeTracking && !hadMultiTouch && !isPanning) {
        const dx = changed.clientX - swipeStartX;
        const dy = changed.clientY - swipeStartY;
        const elapsed = Date.now() - swipeStartTime;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX >= 56 && absX > absY * 1.45 && elapsed < 650) {
          swipeTracking = false;
          if (dx < 0) onSwipeLeft?.();
          else onSwipeRight?.();
          return;
        }
      }

      // Double-tap zoom (only when it wasn't a drag/pinch and not on a button/input).
      if (!hadMultiTouch && !isInteractive(event.target)) {
        const now = Date.now();
        const tapDist = Math.hypot(changed.clientX - lastTapX, changed.clientY - lastTapY);
        const movedFromStart = swipeTracking
          ? Math.hypot(changed.clientX - swipeStartX, changed.clientY - swipeStartY)
          : 0;
        if (movedFromStart < 14 && now - lastTapTime < 310 && tapDist < 36) {
          lastTapTime = 0;
          if (onDoubleTap) onDoubleTap();
          else if (onZoomChange) onZoomChange(zoom > 1.15 ? 1 : 2);
        } else if (movedFromStart < 14) {
          lastTapTime = now;
          lastTapX = changed.clientX;
          lastTapY = changed.clientY;
        }
      }

      isPanning = false;
      swipeTracking = false;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [options.ref, options.enabled]);
}
