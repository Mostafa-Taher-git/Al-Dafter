import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Lock, Search } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { NotionPopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';

export interface NotionMoveToContentProps {
  pages: PageRecord[];
  /** Page IDs that cannot be selected as destinations (e.g., the item itself and its descendants). */
  excludeIds?: ReadonlySet<string>;
  /** Optional current parent/host page id to mark or deprioritize. */
  currentParentId?: string | null;
  /** Whether to show a "Private (Top level)" root destination option. */
  allowRoot?: boolean;
  /** Optional lock check for showing the lock badge beside locked-section pages. */
  isPageLocked?: (pageId: string) => boolean;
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
 * Reusable inner content of Notion's hierarchical "Move page to..." card.
 * Shows search input, "Suggested" header, expandable nested subpage tree,
 * page icons, and lock badges — with zero "Move up / down / top / bottom" clutter.
 */
export function NotionMoveToContent({
  pages,
  excludeIds,
  currentParentId,
  allowRoot = false,
  isPageLocked,
  placeholder = 'Move page to...',
  searchAriaLabel,
  onSelect,
}: NotionMoveToContentProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const visiblePages = useMemo(
    () => pages.filter((p) => !p.trashedAt && !p.hiddenInTree && !excludeIds?.has(p.id)),
    [pages, excludeIds],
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
        .filter((page) => (page.title || 'Untitled').toLowerCase().includes(trimmedQuery))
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
        out.push({ page, depth, hasChildren: kids.length > 0 });
        if (kids.length > 0 && expanded.has(page.id) && depth < 6) {
          walk(page.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    return out;
  }, [trimmedQuery, visiblePages, childrenByParent, expanded]);

  const totalItems = (allowRoot && !trimmedQuery ? 1 : 0) + entries.length;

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
      if (allowRoot && !trimmedQuery && activeIndex === 0) {
        onSelect(null);
        return;
      }
      const entryIdx = allowRoot && !trimmedQuery ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry) onSelect(entry.page.id);
    } else if (event.key === 'ArrowRight' && !trimmedQuery) {
      const entryIdx = allowRoot ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry?.hasChildren && !expanded.has(entry.page.id)) {
        event.preventDefault();
        toggleExpand(entry.page.id);
      }
    } else if (event.key === 'ArrowLeft' && !trimmedQuery) {
      const entryIdx = allowRoot ? activeIndex - 1 : activeIndex;
      const entry = entries[entryIdx];
      if (entry && expanded.has(entry.page.id)) {
        event.preventDefault();
        toggleExpand(entry.page.id);
      }
    }
  };

  const rootOffset = allowRoot && !trimmedQuery ? 1 : 0;

  return (
    <div className="notion-move-card" onKeyDown={handleKeyDown}>
      <div className="notion-move-search-wrap">
        <Search size={14} className="notion-move-search-icon" aria-hidden="true" />
        <input
          ref={inputRef}
          className="notion-move-search-input"
          dir="auto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={searchAriaLabel ?? placeholder}
        />
      </div>
      <div className="notion-move-section-label">{trimmedQuery ? 'Results' : 'Suggested'}</div>
      <div className="notion-move-tree" role="listbox" aria-label="Move destinations">
        {allowRoot && !trimmedQuery && (
          <div
            className={`notion-move-row${activeIndex === 0 ? ' is-highlighted' : ''}`}
            onMouseEnter={() => setActiveIndex(0)}
          >
            <span className="notion-move-caret-spacer" aria-hidden="true" />
            <button
              type="button"
              role="menuitem"
              className="notion-move-row-btn"
              onClick={() => onSelect(null)}
            >
              <FolderOpen size={15} className="notion-move-root-icon" aria-hidden="true" />
              <span className="notion-move-row-title">Private pages</span>
              {currentParentId === null && <span className="notion-move-current-tag">Current</span>}
            </button>
          </div>
        )}
        {entries.map((entry, idx) => {
          const itemIndex = idx + rootOffset;
          const isExpanded = expanded.has(entry.page.id);
          const locked = Boolean(isPageLocked?.(entry.page.id));
          return (
            <div
              key={entry.page.id}
              className={`notion-move-row${activeIndex === itemIndex ? ' is-highlighted' : ''}`}
              style={{ paddingInlineStart: `${6 + entry.depth * 16}px` }}
              onMouseEnter={() => setActiveIndex(itemIndex)}
            >
              {entry.hasChildren && !trimmedQuery ? (
                <button
                  type="button"
                  className="notion-move-caret"
                  aria-label={isExpanded ? `Collapse ${entry.page.title || 'Untitled'}` : `Expand ${entry.page.title || 'Untitled'}`}
                  aria-expanded={isExpanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleExpand(entry.page.id);
                  }}
                >
                  {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              ) : (
                <span className="notion-move-caret-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                role="menuitem"
                className="notion-move-row-btn"
                onClick={() => onSelect(entry.page.id)}
              >
                <PageIcon name={entry.page.icon || 'file-text'} size={15} />
                <span className="notion-move-row-text">
                  <span className="notion-move-row-title" dir="auto">{entry.page.title || 'Untitled'}</span>
                  {entry.parentPath && <span className="notion-move-row-path" dir="auto">{entry.parentPath}</span>}
                </span>
                {locked && <Lock size={12} className="notion-move-lock-icon" aria-label="Locked" />}
                {currentParentId === entry.page.id && <span className="notion-move-current-tag">Current</span>}
              </button>
            </div>
          );
        })}
        {entries.length === 0 && !(allowRoot && !trimmedQuery) && (
          <div className="notion-move-empty">No matching pages.</div>
        )}
      </div>
    </div>
  );
}

export interface NotionMoveToPopoverProps extends NotionMoveToContentProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  ariaLabel?: string;
}

export function NotionMoveToPopover({
  open,
  onOpenChange,
  anchor,
  side = 'bottom',
  align = 'start',
  ariaLabel = 'Move to',
  ...contentProps
}: NotionMoveToPopoverProps): React.ReactElement {
  return (
    <NotionPopover
      open={open}
      onOpenChange={onOpenChange}
      anchor={anchor ?? undefined}
      className="notion-move-popover"
      role="dialog"
      ariaLabel={ariaLabel}
      side={side}
      align={align}
      mobileSheet
    >
      <NotionMoveToContent {...contentProps} />
    </NotionPopover>
  );
}
