import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import * as Tooltip from '@radix-ui/react-tooltip';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isMobilePlatform } from '../viewport';
import type { CSSProperties, KeyboardEvent, MouseEvent as ReactMouseEvent, ReactElement, ReactNode, Ref, RefObject, TouchEvent as ReactTouchEvent } from 'react';

/**
 * Shared Radix UI shells. Everything is portaled to document.body, collision-aware and
 * themed through --menu-bg / --menu-shadow, with one explicit z-index scale.
 */
export const Z_INDEX = {
  sidebar: 90,
  modal: 300,
  layoutEditor: 310,
  alertDialog: 400,
  menu: 500,
  tooltip: 650,
  toast: 700,
} as const;

export function WorkspaceTooltipProvider({ children }: { children: ReactNode }): ReactElement {
  return <Tooltip.Provider delayDuration={300}>{children}</Tooltip.Provider>;
}

export function WorkspaceTooltip({ label, shortcut, children, side = 'bottom', disabled = false }: {
  label: string;
  shortcut?: string;
  children: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
}): ReactElement {
  return (
    <Tooltip.Root open={disabled ? false : undefined}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="ws-tooltip" side={side} sideOffset={6} collisionPadding={8}>
          <span>{label}</span>
          {shortcut && <kbd>{shortcut}</kbd>}
          <Tooltip.Arrow className="ws-tooltip-arrow" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export interface WorkspaceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
  overlayClassName?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  /** Accessible title; rendered visually hidden unless titleClassName is given. */
  title: string;
  titleClassName?: string;
  description?: string;
  contentStyle?: CSSProperties;
  initialFocusRef?: RefObject<HTMLElement | null>;
  onEscapeKeyDown?: (event: KeyboardEvent<HTMLDivElement> | globalThis.KeyboardEvent) => void;
}

/**
 * DOM host of the nearest modal dialog. Nested popovers portal into it so they
 * stay inside the dialog's focus scope (otherwise Radix pulls focus back and
 * the popover closes the moment it opens).
 */
const ModalLayerContext = createContext<HTMLElement | null>(null);

export function useModalLayer(): HTMLElement | null {
  return useContext(ModalLayerContext);
}

export function WorkspaceDialog({
  open, onOpenChange, children, className, overlayClassName, ariaLabel, ariaLabelledBy,
  title, titleClassName = 'visually-hidden', description, contentStyle, initialFocusRef, onEscapeKeyDown,
}: WorkspaceDialogProps): ReactElement {
  const [contentElement, setContentElement] = useState<HTMLDivElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClassName ?? 'modal-backdrop'} />
        <Dialog.Content
          ref={setContentElement}
          className={className}
          style={contentStyle}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onEscapeKeyDown={onEscapeKeyDown as ((event: globalThis.KeyboardEvent) => void) | undefined}
          onOpenAutoFocus={(event) => {
            if (!initialFocusRef?.current) return;
            event.preventDefault();
            initialFocusRef.current.focus();
          }}
        >
          <Dialog.Title className={titleClassName}>{title}</Dialog.Title>
          {description ? <Dialog.Description className="visually-hidden">{description}</Dialog.Description> : null}
          <ModalLayerContext.Provider value={contentElement}>{children}</ModalLayerContext.Provider>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface WorkspaceAlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children?: ReactNode;
  className?: string;
  overlayClassName?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel?: () => void;
  confirmClassName?: string;
}

export function WorkspaceAlertDialog({
  open, onOpenChange, title, children, className, overlayClassName,
  confirmLabel = 'Delete', cancelLabel = 'Cancel', onConfirm, onCancel, confirmClassName,
}: WorkspaceAlertDialogProps): ReactElement {
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => { if (!next) onCancel?.(); onOpenChange(next); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={`confirm-dialog-backdrop ${overlayClassName ?? ''}`} />
        <AlertDialog.Content
          className={className ?? 'confirm-dialog'}
          aria-label={title}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <AlertDialog.Title className="confirm-dialog-text">{title}</AlertDialog.Title>
          {children}
          <div className="confirm-dialog-actions">
            <AlertDialog.Action className={confirmClassName ?? 'confirm-dialog-confirm'} onClick={onConfirm}>{confirmLabel}</AlertDialog.Action>
            <AlertDialog.Cancel className="secondary-button">{cancelLabel}</AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export interface WorkspacePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
  role?: string;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  trigger?: ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  contentStyle?: CSSProperties;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: globalThis.KeyboardEvent) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  onMouseEnter?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onMouseLeave?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onMouseMove?: (event: ReactMouseEvent<HTMLDivElement>) => void;
  onFocusOutside?: (event: Event) => void;
  onPointerDownOutside?: (event: Event) => void;
  contentRef?: Ref<HTMLDivElement>;
  /** Override the portal target; defaults to the nearest modal dialog when there is one. */
  portalContainer?: HTMLElement | null;
  /** Render as a true viewport-anchored bottom sheet on the mobile runtime. */
  mobileSheet?: boolean;
  /** Keep the requested side/alignment instead of shifting to stay in view.
   *  Used by anchored block-grip flyouts, whose top must stay aligned to the parent item. */
  avoidCollisions?: boolean;
  /** Override collision padding around viewport edges. */
  collisionPadding?: number | { top?: number; right?: number; bottom?: number; left?: number };
}

function useIsMobileViewport(enabled: boolean): boolean {
  // Bottom sheets follow the runtime platform, not the window width: a narrow
  // desktop window keeps anchored popovers.
  const [mobile] = useState<boolean>(() => enabled && isMobilePlatform());
  return enabled && mobile;
}

export function WorkspacePopover({
  open, onOpenChange, children, className, ariaLabel, role, anchor, trigger,
  side = 'bottom', align = 'start', sideOffset = 4, contentStyle, onOpenAutoFocus, onCloseAutoFocus, onEscapeKeyDown, onKeyDown, onMouseEnter, onMouseLeave, onMouseMove, onFocusOutside, onPointerDownOutside, contentRef, portalContainer, mobileSheet = false, avoidCollisions = true, collisionPadding,
}: WorkspacePopoverProps): ReactElement {
  const resolvedCollisionPadding = collisionPadding ?? (
    className && /\b(database-popover|property-editor|ws-prop-menu|ws-prop-flyout|ws-rename-popover|ws-move-popover|prop-icon-picker)\b/.test(className) && !isMobilePlatform()
      ? { top: 86, right: 10, bottom: 10, left: 10 }
      : 8
  );
  const virtualRef = anchor ? { current: anchor } : undefined;
  const modalHost = useContext(ModalLayerContext);
  const asSheet = useIsMobileViewport(mobileSheet);
  const [sheetElement, setSheetElement] = useState<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ y: number; time: number; dragging: boolean } | null>(null);
  const [dragY, setDragY] = useState(0);
  const assignContentRef = useCallback((node: HTMLDivElement | null): void => {
    if (!contentRef) return;
    if (typeof contentRef === 'function') contentRef(node);
    else (contentRef as { current: HTMLDivElement | null }).current = node;
  }, [contentRef]);

  if (asSheet) {
    const onSheetTouchStart = (event: ReactTouchEvent<HTMLDivElement>): void => {
      if (event.touches.length !== 1) return;
      const target = event.target as HTMLElement | null;
      const el = event.currentTarget;
      const inHandle = Boolean(target?.closest('.mobile-sheet-title, .mobile-sheet-grip, .mobile-sheet-handle'));
      // Allow drag-to-dismiss from the sheet handle/title, or when scrolled to the very top.
      const scrollable = target?.closest('.mobile-inbox-list, .mobile-insert-scroll, .settings-content') as HTMLElement | null;
      if (!inHandle && ((scrollable && scrollable.scrollTop > 2) || el.scrollTop > 2)) return;
      dragStartRef.current = { y: event.touches[0]!.clientY, time: Date.now(), dragging: false };
    };

    const onSheetTouchMove = (event: ReactTouchEvent<HTMLDivElement>): void => {
      const state = dragStartRef.current;
      if (!state || event.touches.length !== 1) return;
      const dy = event.touches[0]!.clientY - state.y;
      if (dy <= 0) {
        if (state.dragging) setDragY(0);
        return;
      }
      if (dy > 8) state.dragging = true;
      if (state.dragging) {
        setDragY(Math.min(360, dy));
      }
    };

    const onSheetTouchEnd = (): void => {
      const state = dragStartRef.current;
      dragStartRef.current = null;
      if (!state || !state.dragging) {
        setDragY(0);
        return;
      }
      const elapsed = Math.max(1, Date.now() - state.time);
      const velocity = dragY / elapsed;
      if (dragY > 84 || (dragY > 36 && velocity > 0.45)) {
        setDragY(0);
        onOpenChange(false);
      } else {
        setDragY(0);
      }
    };

    const mergedStyle: CSSProperties = {
      ...contentStyle,
      ...(dragY > 0 ? { transform: `translateY(${Math.round(dragY)}px)`, transition: 'none' } : { transition: 'transform 180ms cubic-bezier(.22, 1, .36, 1)' }),
    };

    return (
      <Dialog.Root open={open} onOpenChange={(next) => { setDragY(0); onOpenChange(next); }}>
        {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
        <Dialog.Portal container={portalContainer ?? modalHost ?? undefined}>
          <Dialog.Overlay
            className="mobile-sheet-backdrop"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                event.stopPropagation();
                setDragY(0);
                onOpenChange(false);
              }
            }}
          />
          <Dialog.Content
            ref={(node) => {
              setSheetElement(node);
              assignContentRef(node);
            }}
            className={`${className ?? ''} is-mobile-sheet`.trim()}
            role={role}
            aria-label={ariaLabel}
            aria-describedby={undefined}
            tabIndex={-1}
            style={mergedStyle}
            onOpenAutoFocus={onOpenAutoFocus ?? ((event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement | null)?.focus({ preventScroll: true });
            })}
            onCloseAutoFocus={onCloseAutoFocus}
            onEscapeKeyDown={onEscapeKeyDown}
            onKeyDown={onKeyDown}
            onTouchStart={onSheetTouchStart}
            onTouchMove={onSheetTouchMove}
            onTouchEnd={onSheetTouchEnd}
            onTouchCancel={() => { dragStartRef.current = null; setDragY(0); }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <Dialog.Title className="visually-hidden">{ariaLabel ?? 'Menu'}</Dialog.Title>
            <ModalLayerContext.Provider value={sheetElement}>{children}</ModalLayerContext.Provider>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <Popover.Trigger asChild>{trigger}</Popover.Trigger> : null}
      {anchor ? <Popover.Anchor virtualRef={virtualRef as never} /> : null}
      <Popover.Portal container={portalContainer ?? modalHost ?? undefined}>
        <Popover.Content
          ref={contentRef}
          className={className}
          role={role}
          aria-label={ariaLabel}
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={resolvedCollisionPadding}
          avoidCollisions={avoidCollisions}
          style={contentStyle}
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={onEscapeKeyDown}
          onKeyDown={onKeyDown}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
          onMouseMove={onMouseMove}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onFocusOutside={onFocusOutside}
          onPointerDownOutside={onPointerDownOutside}
        >
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export interface WorkspaceDropdownMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  trigger?: ReactElement;
  className?: string;
  ariaLabel?: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  contentStyle?: CSSProperties;
}

function WorkspaceDropdownMenuRoot({ open, onOpenChange, children, trigger, className, ariaLabel, side = 'bottom', align = 'start', contentStyle }: WorkspaceDropdownMenuProps): ReactElement {
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger> : null}
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={className}
          aria-label={ariaLabel}
          side={side}
          align={align}
          sideOffset={4}
          collisionPadding={8}
          style={contentStyle}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export const WorkspaceDropdownMenu = Object.assign(WorkspaceDropdownMenuRoot, {
  Item: DropdownMenu.Item,
  Separator: DropdownMenu.Separator,
  Group: DropdownMenu.Group,
  Label: DropdownMenu.Label,
  Sub: DropdownMenu.Sub,
  SubTrigger: DropdownMenu.SubTrigger,
  SubContent: DropdownMenu.SubContent,
  Portal: DropdownMenu.Portal,
  Root: DropdownMenu.Root,
  Trigger: DropdownMenu.Trigger,
  Content: DropdownMenu.Content,
});

/** Roving focus for Popover-based menus (Radix Popover has no menu keyboard model of its own). */
export function useRovingMenuFocus(ref: RefObject<HTMLElement | null>): (event: KeyboardEvent<HTMLElement>) => void {
  return (event) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [role="menuitem"]:not([aria-disabled="true"])') ?? []);
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next = current;
    if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length;
    else if (event.key === 'ArrowUp') next = current <= 0 ? items.length - 1 : current - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    items[next]?.focus();
  };
}
