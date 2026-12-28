import { useEffect, useRef, useState } from 'react';
import { IconPicker } from './IconPicker';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';

export interface WorkspaceRenamePopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  value: string;
  icon?: string;
  placeholder?: string;
  ariaLabel?: string;
  onCommit: (nextName: string) => void;
  onSelectIcon?: (nextIcon: string) => void;
  onRemoveIcon?: () => void;
  onError?: (message: string) => void;
}

/**
 * Notion's distinct floating Rename popover triggered from a block/database/page menu:
 * compact rounded bar with clickable icon picker button + full-width selected text input.
 * Distinct from clicking the title text directly (which edits inline).
 */
export function WorkspaceRenamePopover({
  open,
  onOpenChange,
  anchor,
  value,
  icon,
  placeholder = 'Untitled',
  ariaLabel = 'Rename',
  onCommit,
  onSelectIcon,
  onRemoveIcon,
  onError,
}: WorkspaceRenamePopoverProps): React.ReactElement {
  const [draft, setDraft] = useState(value);
  const [iconOpen, setIconOpen] = useState(false);
  const iconButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const committedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setIconOpen(false);
      return;
    }
    committedRef.current = false;
    setDraft(value);
    const timer = window.setTimeout(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [open, value]);

  const finishCommit = (): void => {
    if (committedRef.current) return;
    committedRef.current = true;
    const trimmed = draft.trim();
    if (trimmed && trimmed !== value) {
      onCommit(trimmed);
    }
    onOpenChange(false);
  };

  return (
    <>
      <WorkspacePopover
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            if (!committedRef.current) finishCommit();
            setIconOpen(false);
          }
          onOpenChange(next);
        }}
        anchor={anchor ?? undefined}
        className="ws-rename-popover"
        role="dialog"
        ariaLabel={ariaLabel}
        side="bottom"
        align="start"
        sideOffset={6}
        mobileSheet
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (iconOpen || target?.closest('.icon-picker')) event.preventDefault();
        }}
        onFocusOutside={(event) => {
          if (iconOpen) event.preventDefault();
        }}
      >
        <div className="ws-rename-bar">
          {onSelectIcon && (
            <button
              ref={iconButtonRef}
              type="button"
              className="ws-rename-icon-btn"
              aria-label="Change icon"
              title="Change icon"
              onClick={() => setIconOpen((curr) => !curr)}
            >
              <PageIcon name={icon || 'table-2'} size={16} />
            </button>
          )}
          <input
            ref={inputRef}
            className="ws-rename-input"
            dir="auto"
            value={draft}
            placeholder={placeholder}
            aria-label={ariaLabel}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                finishCommit();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                committedRef.current = true;
                setDraft(value);
                onOpenChange(false);
              }
            }}
          />
        </div>
      </WorkspacePopover>
      {open && iconOpen && onSelectIcon && (
        <IconPicker
          ariaLabel="Choose icon"
          value={icon || ''}
          anchor={iconButtonRef.current ?? undefined}
          onSelect={(next) => {
            onSelectIcon(next);
            setIconOpen(false);
          }}
          onRemove={() => {
            onRemoveIcon?.();
            setIconOpen(false);
          }}
          onClose={() => setIconOpen(false)}
          onError={onError ?? (() => undefined)}
        />
      )}
    </>
  );
}
