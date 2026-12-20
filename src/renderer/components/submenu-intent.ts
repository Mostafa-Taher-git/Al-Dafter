import { useCallback, useEffect, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent } from 'react';

export interface Point {
  x: number;
  y: number;
}

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function pointInTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const d1 = cross(p, a, b);
  const d2 = cross(p, b, c);
  const d3 = cross(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/**
 * Safe-triangle (aim-cone) hover-intent check used by desktop menus (macOS, Notion, Radix).
 * Returns true when moving from `from` to `to` is heading toward `targetRect`, so brief
 * diagonal traversal across sibling rows doesn't prematurely slam an open submenu shut.
 */
export function isMovingTowardRect(from: Point, to: Point, targetRect: RectLike, pad = 12): boolean {
  if (
    to.x >= targetRect.left - 4 && to.x <= targetRect.right + 4
    && to.y >= targetRect.top - 4 && to.y <= targetRect.bottom + 4
  ) {
    return true;
  }
  const dx = to.x - from.x;
  // Submenu opens to the right of the parent menu (standard LTR).
  if (targetRect.left >= from.x - 4) {
    if (dx <= 1) return false;
    return pointInTriangle(
      to,
      from,
      { x: targetRect.left, y: targetRect.top - pad },
      { x: targetRect.left, y: targetRect.bottom + pad },
    );
  }
  // Submenu opens to the left of the parent menu (RTL or viewport-flipped).
  if (targetRect.right <= from.x + 4) {
    if (dx >= -1) return false;
    return pointInTriangle(
      to,
      from,
      { x: targetRect.right, y: targetRect.top - pad },
      { x: targetRect.right, y: targetRect.bottom + pad },
    );
  }
  return false;
}

export interface SubmenuIntentOptions<T extends string> {
  activeId: T | null;
  getSubmenuElement: () => HTMLElement | null;
  onOpen: (id: T, triggerEl: HTMLElement) => void;
  onClose: () => void;
  /** Fast close delay when hovering a non-submenu item and NOT aiming toward the submenu. */
  fastCloseMs?: number;
  /** Grace delay while moving diagonally toward the open submenu (fires if pointer stops). */
  aimGraceMs?: number;
  /** Delay before switching to a crossed submenu trigger while aiming toward the current one. */
  aimSwitchMs?: number;
  /** Grace delay when leaving the parent menu or submenu entirely. */
  leaveGraceMs?: number;
  /** Optional hook to keep an enclosing parent submenu open (for multi-level menus). */
  onKeepParentOpen?: () => void;
}

export interface SubmenuIntentHandlers<T extends string> {
  cancel: () => void;
  openImmediately: (id: T, triggerEl: HTMLElement) => void;
  handleTriggerEnter: (id: T, event: ReactMouseEvent<HTMLElement>) => void;
  onMenuMouseMove: (event: ReactMouseEvent<HTMLElement>) => void;
  onMenuMouseLeave: (event: ReactMouseEvent<HTMLElement>) => void;
  onSubmenuMouseEnter: () => void;
  onSubmenuMouseLeave: (event: ReactMouseEvent<HTMLElement>) => void;
}

type CloseMode = 'fast' | 'aim' | 'leave';

export function useSubmenuIntent<T extends string>({
  activeId,
  getSubmenuElement,
  onOpen,
  onClose,
  fastCloseMs = 45,
  aimGraceMs = 220,
  aimSwitchMs = 150,
  leaveGraceMs = 150,
  onKeepParentOpen,
}: SubmenuIntentOptions<T>): SubmenuIntentHandlers<T> {
  const activeIdRef = useRef<T | null>(activeId);
  activeIdRef.current = activeId;
  const getSubmenuRef = useRef(getSubmenuElement);
  getSubmenuRef.current = getSubmenuElement;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onKeepParentOpenRef = useRef(onKeepParentOpen);
  onKeepParentOpenRef.current = onKeepParentOpen;

  const prevPointRef = useRef<Point | null>(null);
  const closeTimerRef = useRef<{ id: number; mode: CloseMode } | null>(null);
  const switchTimerRef = useRef<{ id: number; targetId: T } | null>(null);

  const clearCloseTimer = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current.id);
      closeTimerRef.current = null;
    }
  }, []);

  const clearSwitchTimer = useCallback((): void => {
    if (switchTimerRef.current !== null) {
      window.clearTimeout(switchTimerRef.current.id);
      switchTimerRef.current = null;
    }
  }, []);

  const cancel = useCallback((): void => {
    clearCloseTimer();
    clearSwitchTimer();
    onKeepParentOpenRef.current?.();
  }, [clearCloseTimer, clearSwitchTimer]);

  const scheduleClose = useCallback((mode: CloseMode, delayMs: number): void => {
    clearSwitchTimer();
    // Never downgrade an already-pending fast close back to a slow timer,
    // and never keep resetting a running fast close on every mousemove pixel.
    if (closeTimerRef.current !== null) {
      if (mode === 'fast' && closeTimerRef.current.mode === 'fast') return;
      window.clearTimeout(closeTimerRef.current.id);
    }
    const id = window.setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, delayMs);
    closeTimerRef.current = { id, mode };
  }, [clearSwitchTimer]);

  const openImmediately = useCallback((id: T, triggerEl: HTMLElement): void => {
    cancel();
    onOpenRef.current(id, triggerEl);
  }, [cancel]);

  const isAimingAtSubmenu = useCallback((prev: Point | null, curr: Point): boolean => {
    if (!prev || !activeIdRef.current) return false;
    const rect = getSubmenuRef.current()?.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) return false;
    return isMovingTowardRect(prev, curr, rect);
  }, []);

  const activateTrigger = useCallback((id: T, triggerEl: HTMLElement, curr: Point, prev: Point | null): void => {
    onKeepParentOpenRef.current?.();
    const currentId = activeIdRef.current;
    if (currentId === id) {
      cancel();
      return;
    }
    if (!currentId || !isAimingAtSubmenu(prev, curr)) {
      cancel();
      onOpenRef.current(id, triggerEl);
      return;
    }
    clearCloseTimer();
    if (switchTimerRef.current?.targetId === id) return;
    clearSwitchTimer();
    const timerId = window.setTimeout(() => {
      switchTimerRef.current = null;
      onOpenRef.current(id, triggerEl);
    }, aimSwitchMs);
    switchTimerRef.current = { id: timerId, targetId: id };
  }, [aimSwitchMs, cancel, clearCloseTimer, clearSwitchTimer, isAimingAtSubmenu]);

  const handleTriggerEnter = useCallback((id: T, event: ReactMouseEvent<HTMLElement>): void => {
    const curr: Point = { x: event.clientX, y: event.clientY };
    const prev = prevPointRef.current;
    prevPointRef.current = curr;
    activateTrigger(id, event.currentTarget, curr, prev);
  }, [activateTrigger]);

  const onMenuMouseMove = useCallback((event: ReactMouseEvent<HTMLElement>): void => {
    const curr: Point = { x: event.clientX, y: event.clientY };
    const prev = prevPointRef.current;
    prevPointRef.current = curr;

    const target = event.target as HTMLElement | null;
    const submenuEl = getSubmenuRef.current();
    // Support inline child submenus (e.g. .view-tab-submenu inside .view-tab-menu).
    if (submenuEl && target && submenuEl.contains(target)) {
      cancel();
      return;
    }

    const triggerEl = target?.closest<HTMLElement>('[data-submenu-trigger]') ?? null;
    if (triggerEl) {
      const triggerId = triggerEl.dataset.submenuTrigger as T | undefined;
      if (triggerId) {
        activateTrigger(triggerId, triggerEl, curr, prev);
        return;
      }
    }

    // Hovering a non-submenu item (e.g. Delete, Comment, Copy link, Replace, footer).
    clearSwitchTimer();
    if (!activeIdRef.current) return;
    if (isAimingAtSubmenu(prev, curr)) {
      scheduleClose('aim', aimGraceMs);
    } else {
      scheduleClose('fast', fastCloseMs);
    }
  }, [activateTrigger, aimGraceMs, cancel, clearSwitchTimer, fastCloseMs, isAimingAtSubmenu, scheduleClose]);

  const hasFocusedSubmenuInput = useCallback((): boolean => {
    const submenuEl = getSubmenuRef.current();
    const active = document.activeElement;
    return Boolean(submenuEl && active instanceof HTMLElement && submenuEl.contains(active) && active.matches('input, textarea'));
  }, []);

  const onMenuMouseLeave = useCallback((event: ReactMouseEvent<HTMLElement>): void => {
    const related = event.relatedTarget as Node | null;
    const submenuEl = getSubmenuRef.current();
    if ((submenuEl && related && submenuEl.contains(related)) || hasFocusedSubmenuInput()) {
      cancel();
      return;
    }
    prevPointRef.current = null;
    if (!activeIdRef.current) return;
    scheduleClose('leave', leaveGraceMs);
  }, [cancel, hasFocusedSubmenuInput, leaveGraceMs, scheduleClose]);

  const onSubmenuMouseEnter = useCallback((): void => {
    cancel();
  }, [cancel]);

  const onSubmenuMouseLeave = useCallback((event: ReactMouseEvent<HTMLElement>): void => {
    prevPointRef.current = { x: event.clientX, y: event.clientY };
    if (!activeIdRef.current || hasFocusedSubmenuInput()) return;
    scheduleClose('leave', leaveGraceMs);
  }, [hasFocusedSubmenuInput, leaveGraceMs, scheduleClose]);

  useEffect(() => {
    if (!activeId) {
      clearCloseTimer();
      clearSwitchTimer();
    }
  }, [activeId, clearCloseTimer, clearSwitchTimer]);

  useEffect(() => () => {
    clearCloseTimer();
    clearSwitchTimer();
  }, [clearCloseTimer, clearSwitchTimer]);

  return {
    cancel,
    openImmediately,
    handleTriggerEnter,
    onMenuMouseMove,
    onMenuMouseLeave,
    onSubmenuMouseEnter,
    onSubmenuMouseLeave,
  };
}
