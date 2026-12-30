import { useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { WorkspaceMoveToContent } from './WorkspaceMoveToPopover';

export interface WorkspacePagePickerProps {
  id?: string;
  value: string | null;
  pages: PageRecord[];
  onChange: (pageId: string | null) => void;
  /** Label shown on the trigger when no page is selected (e.g. "Home" or "Choose a page…"). */
  emptyLabel?: string;
  /** Optional icon shown on the trigger when no page is selected. */
  emptyIcon?: ReactNode;
  /** Show a top selectable option in the tree that maps to `null` (e.g. "Home" or "None"). */
  allowClear?: boolean;
  /** Label of the top `null` option inside the tree card. */
  clearLabel?: string;
  /** Icon of the top `null` option inside the tree card. */
  clearIcon?: ReactNode;
  /** Search input placeholder inside the popover. */
  placeholder?: string;
  /** Accessible label for the trigger and dialog popover. */
  ariaLabel: string;
  className?: string;
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
  isPageLocked?: (pageId: string) => boolean;
}

/**
 * Compact, searchable, collapsible hierarchical page picker for Settings and panels.
 * Reuses AL-Dafter's standard collapsed "Pages" tree card (`WorkspaceMoveToContent`)
 * and dismisses cleanly on outside click or Escape without closing parent dialogs.
 */
export function WorkspacePagePicker({
  id,
  value,
  pages,
  onChange,
  emptyLabel = 'Choose a page…',
  emptyIcon,
  allowClear = false,
  clearLabel,
  clearIcon,
  placeholder = 'Search pages…',
  ariaLabel,
  className,
  align = 'end',
  disabled = false,
  isPageLocked,
}: WorkspacePagePickerProps): ReactElement {
  const [open, setOpen] = useState(false);

  const selectedPage = useMemo(() => {
    if (!value) return null;
    const found = pages.find((page) => page.id === value && !page.trashedAt);
    if (!found || isPageLocked?.(found.id)) return null;
    return found;
  }, [value, pages, isPageLocked]);

  const triggerLabel = selectedPage ? (selectedPage.title || 'Untitled') : emptyLabel;

  const trigger = (
    <button
      id={id}
      type="button"
      className={`ws-select-trigger ws-page-picker-trigger${!selectedPage && !allowClear ? ' is-placeholder' : ''} ${className ?? ''}`.trim()}
      aria-label={ariaLabel}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={triggerLabel}
      disabled={disabled}
    >
      <span className="ws-page-picker-value">
        {selectedPage ? (
          <PageIcon name={selectedPage.icon || 'file-text'} size={14} />
        ) : (
          emptyIcon ?? null
        )}
        <span className="ws-page-picker-label" dir="auto">{triggerLabel}</span>
      </span>
      <ChevronDown size={13} className="ws-select-chevron" aria-hidden="true" />
    </button>
  );

  return (
    <WorkspacePopover
      open={open}
      onOpenChange={setOpen}
      trigger={trigger}
      className="ws-move-popover ws-page-picker-popover"
      role="dialog"
      ariaLabel={ariaLabel}
      side="bottom"
      align={align}
      sideOffset={4}
      mobileSheet
      onEscapeKeyDown={(event) => {
        // Keep Escape scoped to the picker; never close the parent Settings dialog.
        event.stopPropagation();
      }}
    >
      <WorkspaceMoveToContent
        pages={pages}
        currentParentId={selectedPage ? selectedPage.id : (allowClear ? null : undefined)}
        allowRoot={allowClear}
        rootLabel={clearLabel ?? emptyLabel}
        rootIcon={clearIcon ?? emptyIcon ?? <X size={14} className="ws-move-root-icon" aria-hidden="true" />}
        currentTagLabel="Selected"
        listAriaLabel={ariaLabel}
        isPageLocked={isPageLocked}
        placeholder={placeholder}
        searchAriaLabel={`Search ${ariaLabel}`}
        onSelect={(targetPageId) => {
          onChange(targetPageId);
          setOpen(false);
        }}
      />
    </WorkspacePopover>
  );
}
