import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Lock, Search } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';

export interface WorkspaceMoveToContentProps {
  pages: PageRecord[];
  /** Page IDs that cannot be selected as destinations (e.g., the item itself and its descendants). */
  excludeIds?: ReadonlySet<string>;
  /** Optional current parent/host page id to mark or deprioritize. */
  currentParentId?: string | null;
  /** Whether to show a top-level root/default destination option (selecting passes `null`). */
  allowRoot?: boolean;
  /** Custom label for the root/default option (defaults to "Private pages"). */
  rootLabel?: string;
  /** Optional custom icon for the root/default option. */
  rootIcon?: ReactNode;
  /** Optional label for the current/selected badge (defaults to "Current"). */
  currentTagLabel?: string;
  /** Optional accessible label for the tree listbox. */
  listAriaLabel?: string;
  /** Optional lock check for showing the lock badge & guarding locked-section pages. */
  isPageLocked?: (pageId: string) => boolean;
  /** Optional password unlock gate invoked before expanding or moving into a locked-section page. */
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
  /** Search input placeholder. */
  placeholder?: string;
  /** Optional custom aria-label for the search input (defaults to placeholder). */
  searchAriaLabel?: string;
  /** Called when the user selects a destination (`null` = Private/Top level). */
  onSelect: (targetPageId: string | null) => void;
}

interface TreeEntry {
  page: PageRecord;
  depth: number;
  hasChildren: boolean;
  parentPath?: string;
}

/**
 * Reusable inner content of AL-Dafter's hierarchical "Move page to..." card.
 * Shows search input, collapsed-by-default "Pages" tree with expandable carets,
 * page icons, and password-locked section guards.
 */
export function WorkspaceMoveToContent({
  pages,
  excludeIds,
  currentParentId,
  allowRoot = false,
  rootLabel = 'Private pages',
  rootIcon,
  currentTagLabel = 'Current',
  listAriaLabel = 'Move destinations',
  isPageLocked,
  onRequireUnlockPage,
  placeholder = 'Move page to...',
  searchAriaLabel,
  onSelect,
}: WorkspaceMoveToContentProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const visiblePages = useMemo(
    () => pages.filter((p) => !p.trashedAt && !p.hiddenInTree && !excludeIds?.has(p.id) && !isPageLocked?.(p.id)),
    [pages, excludeIds, isPageLocked],
  );

  const byId = useMemo(() => new Map(visiblePages.map((p) => [p.id, p])), [visiblePages]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const page of visiblePages) {
      const parentKey = page.parentId && byId.has(page.parentId) ? page.parentId : null;
      const list = map.get(parentKey) ?? [];
      list.push(page);
      map.set(parentKey, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position || b.updatedAt - a.updatedAt);
    }
    return map;
  }, [visiblePages, byId]);

  const pathFor = (page: PageRecord): string => {
    const parts: string[] = [];
    let curr = page.parentId ? byId.get(page.parentId) : undefined;
    const seen = new Set<string>([page.id]);
    while (curr && !seen.has(curr.id) && parts.length < 4) {
      seen.add(curr.id);
      parts.unshift(curr.title || 'Untitled');
      curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    }
    return parts.join(' / ');
  };

  const trimmedQuery = query.trim().toLowerCase();

  const entries = useMemo<TreeEntry[]>(() => {
    if (trimmedQuery) {
      return visiblePages
        .filter((page) => {
          // Never reveal nested subpages inside a password-locked section in search results until unlocked.
          if (page.parentId && isPageLocked?.(page.id)) return false;
          return (page.title || 'Untitled').toLowerCase().includes(trimmedQuery);
        })
        .slice(0, 60)
        .map((page) => ({
          page,
          depth: 0,
          hasChildren: (childrenByParent.get(page.id)?.length ?? 0) > 0,
          parentPath: pathFor(page),
        }));
    }
    const out: TreeEntry[] = [];
    const walk = (parentId: string | null, depth: number): void => {
      const list = childrenByParent.get(parentId) ?? [];
      for (const page of list) {
        if (out.length >= 120) return;
        const kids = childrenByParent.get(page.id) ?? [];
        const locked = Boolean(isPageLocked?.(page.id));
        out.push({ page, depth, hasChildren: kids.length > 0 });
        // Locked pages stay compressed until unlocked so subpages never leak without the password.
        if (kids.length > 0 && !locked && expanded.has(page.id) && depth < 6) {
          walk(page.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    return out;
  }, [trimmedQuery, visiblePages, childrenByParent, expanded, isPageLocked]);

  const showRootRow = allowRoot && (!trimmedQuery || rootLabel.toLowerCase().includes(trimmedQuery));
  const totalItems = (showRootRow ? 1 : 0) + entries.length;

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, entries.length]);

  useEffect(() => {
    if (!shouldAutoFocusInput()) return;
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 20);
    return () => window.clearTimeout(timer);
  }, []);

  const toggleExpand = (id: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const requestToggleExpand = (pageId: string): void => {
    if (isPageLocked?.(pageId)) {
      if (onRequireUnlockPage?.(pageId, () => toggleExpand(pageId), 'Enter the section password to view subpages inside this locked section.')) {
        return;
      }
      // Fail closed when locked and no unlock callback is wired.
      return;
    }
    toggleExpand(pageId);
  };

  const requestSelect = (targetPageId: string | null): void => {
    if (targetPageId && isPageLocked?.(targetPageId)) {
      if (onRequireUnlockPage?.(targetPageId, () => onSelect(targetPageId), 'Enter the section password before moving items into this page.')) {
        return;
      }
      // Fail closed when locked and no unlock callback is wired.
      return;
    }
    onSelect(targetPageId);
  };

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (totalItems === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((idx) => (idx + 1) % totalItems);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((idx) => (idx - 1 + totalItems) % totalItems);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (showRootRow && activeIndex === 0) {
        requestSelect(null);
        return;
      }
      const entryIdx = showRootRow ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry) requestSelect(entry.page.id);
    } else if (event.key === 'ArrowRight' && !trimmedQuery) {
      const entryIdx = showRootRow ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry?.hasChildren && !expanded.has(entry.page.id)) {
        event.preventDefault();
        requestToggleExpand(entry.page.id);
      }
    } else if (event.key === 'ArrowLeft' && !trimmedQuery) {
      const entryIdx = showRootRow ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry && expanded.has(entry.page.id)) {
        event.preventDefault();
        toggleExpand(entry.page.id);
      }
    }
  };

  const rootOffset = showRootRow ? 1 : 0;

  return (
    <div className="ws-move-card" onKeyDown={handleKeyDown}>
      <div className="ws-move-search-wrap">
        <Search size={14} className="ws-move-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          className="ws-move-search-input"
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={searchAriaLabel ?? placeholder}
        />
      </div>
      <div className="ws-move-section-label">{trimmedQuery ? 'Results' : 'Pages'}</div>
      <div className="ws-move-tree" role="listbox" aria-label={listAriaLabel}>
        {showRootRow && (
          <div
            className={`ws-move-row${activeIndex === 0 ? ' is-highlighted' : ''}`}
            onMouseEnter={() => setActiveIndex(0)}
          >
            <span className="ws-move-caret-spacer" aria-hidden="true" />
            <button
              type="button"
              role="menuitem"
              className="ws-move-row-btn"
              onClick={() => requestSelect(null)}
            >
              {rootIcon ?? <FolderOpen size={15} className="ws-move-root-icon" aria-hidden="true" />}
              <span className="ws-move-row-title">{rootLabel}</span>
              {currentParentId === null && <span className="ws-move-current-tag">{currentTagLabel}</span>}
            </button>
          </div>
        )}
        {entries.map((entry, idx) => {
          const itemIndex = idx + rootOffset;
          const locked = Boolean(isPageLocked?.(entry.page.id));
          const isExpanded = !locked && expanded.has(entry.page.id);
          return (
            <div
              key={entry.page.id}
              className={`ws-move-row${activeIndex === itemIndex ? ' is-highlighted' : ''}${locked ? ' is-locked' : ''}`}
              style={{ paddingInlineStart: `${6 + entry.depth * 16}px` }}
              onMouseEnter={() => setActiveIndex(itemIndex)}
            >
              {entry.hasChildren && !trimmedQuery ? (
                <button
                  type="button"
                  className="ws-move-caret"
                  aria-label={isExpanded ? `Collapse ${entry.page.title || 'Untitled'}` : `Expand ${entry.page.title || 'Untitled'}`}
                  aria-expanded={isExpanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    requestToggleExpand(entry.page.id);
                  }}
                >
                  {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              ) : (
                <span className="ws-move-caret-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                role="menuitem"
                className="ws-move-row-btn"
                title={locked ? 'Unlock section password to move here' : undefined}
                onClick={() => requestSelect(entry.page.id)}
              >
                <PageIcon name={entry.page.icon || 'file-text'} size={15} />
                <span className="ws-move-row-text">
                  <span className="ws-move-row-title" dir="auto">{entry.page.title || 'Untitled'}</span>
                  {entry.parentPath && <span className="ws-move-row-path" dir="auto">{entry.parentPath}</span>}
                </span>
                {locked && <Lock size={12} className="ws-move-lock-icon" aria-label="Locked" />}
                {currentParentId === entry.page.id && <span className="ws-move-current-tag">{currentTagLabel}</span>}
              </button>
            </div>
          );
        })}
        {entries.length === 0 && !showRootRow && (
          <div className="ws-move-empty">No matching pages.</div>
        )}
      </div>
    </div>
  );
}

export interface WorkspaceMoveToPopoverProps extends WorkspaceMoveToContentProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  ariaLabel?: string;
}

export function WorkspaceMoveToPopover({
  open,
  onOpenChange,
  anchor,
  side = 'bottom',
  align = 'start',
  ariaLabel = 'Move to',
  ...contentProps
}: WorkspaceMoveToPopoverProps): React.ReactElement {
  return (
    <WorkspacePopover
      open={open}
      onOpenChange={onOpenChange}
      anchor={anchor ?? undefined}
      className="ws-move-popover"
      role="dialog"
      ariaLabel={ariaLabel}
      side={side}
      align={align}
      mobileSheet
    >
      <WorkspaceMoveToContent {...contentProps} />
    </WorkspacePopover>
  );
}
