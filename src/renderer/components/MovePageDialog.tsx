import { useEffect, useMemo, useRef, useState } from 'react';
import { WorkspaceDialog } from './RadixUI';
import { ChevronDown, ChevronRight, FolderOpen, Lock, Search, X } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { shouldAutoFocusInput } from '../viewport';

interface Props {
  page: PageRecord;
  pages: PageRecord[];
  isPageLocked?: (pageId: string) => boolean;
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
  onClose: () => void;
  onMove: (parentId: string | null) => Promise<void>;
  onError: (message: string) => void;
}

interface TreeEntry {
  page: PageRecord;
  depth: number;
  hasChildren: boolean;
}

export function MovePageDialog({ page, pages, isPageLocked, onRequireUnlockPage, onClose, onMove, onError }: Props): React.ReactElement {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(page.parentId);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [moving, setMoving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const excluded = useMemo(() => {
    const ids = new Set<string>([page.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of pages) {
        if (item.parentId && ids.has(item.parentId) && !ids.has(item.id)) {
          ids.add(item.id);
          changed = true;
        }
      }
    }
    return ids;
  }, [page.id, pages]);

  const visiblePages = useMemo(
    () => pages.filter((item) => !item.trashedAt && !item.hiddenInTree && !excluded.has(item.id) && !isPageLocked?.(item.id)),
    [excluded, isPageLocked, pages],
  );
  const byId = useMemo(() => new Map(visiblePages.map((item) => [item.id, item])), [visiblePages]);

  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const item of visiblePages) {
      const parentKey = item.parentId && byId.has(item.parentId) ? item.parentId : null;
      const list = map.get(parentKey) ?? [];
      list.push(item);
      map.set(parentKey, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
    }
    return map;
  }, [byId, visiblePages]);

  const normalized = query.trim().toLowerCase();

  const entries = useMemo<TreeEntry[]>(() => {
    if (normalized) {
      return visiblePages
        .filter((item) => {
          if (item.parentId && isPageLocked?.(item.id)) return false;
          return (item.title || 'Untitled').toLowerCase().includes(normalized);
        })
        .map((item) => ({
          page: item,
          depth: 0,
          hasChildren: (childrenByParent.get(item.id)?.length ?? 0) > 0,
        }));
    }
    const out: TreeEntry[] = [];
    const walk = (parentId: string | null, depth: number): void => {
      const list = childrenByParent.get(parentId) ?? [];
      for (const item of list) {
        const kids = childrenByParent.get(item.id) ?? [];
        const locked = Boolean(isPageLocked?.(item.id));
        out.push({ page: item, depth, hasChildren: kids.length > 0 });
        if (kids.length > 0 && !locked && expanded.has(item.id) && depth < 6) {
          walk(item.id, depth + 1);
        }
      }
    };
    walk(null, 0);
    return out;
  }, [childrenByParent, expanded, isPageLocked, normalized, visiblePages]);

  useEffect(() => {
    if (shouldAutoFocusInput()) searchRef.current?.focus();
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
      return;
    }
    toggleExpand(pageId);
  };

  const performMove = async (targetParentId: string | null): Promise<void> => {
    setMoving(true);
    try {
      await onMove(targetParentId);
      onClose();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setMoving(false);
    }
  };

  const move = async (): Promise<void> => {
    if (moving || selected === page.parentId) return;
    if (selected && isPageLocked?.(selected)) {
      if (onRequireUnlockPage?.(selected, () => { void performMove(selected); }, 'Enter the section password before moving a page into this locked section.')) {
        return;
      }
      return;
    }
    await performMove(selected);
  };

  const selectedPage = selected ? byId.get(selected) : null;

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open && !moving) onClose(); }}
      className="move-page-dialog"
      title="Move to"
      ariaLabelledBy="move-page-title"
      initialFocusRef={shouldAutoFocusInput() ? searchRef : undefined}
    >
      <header className="move-page-header">
        <div><h2 id="move-page-title">Move to</h2><p dir="auto">Choose where this page should live.</p></div>
        <button type="button" className="icon-button small" onClick={onClose} aria-label="Close move dialog" disabled={moving}><X size={17} /></button>
      </header>
      <div className="move-page-search"><Search size={15} /><input ref={searchRef} dir="auto" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Move page to..." aria-label="Search move destinations" /></div>
      <div className="move-page-current"><PageIcon name={page.icon} size={17} /><span dir="auto">{page.title || 'Untitled'}</span></div>
      <div className="move-page-list" role="listbox" aria-label="Page destinations">
        {!normalized && (
          <button type="button" role="option" aria-selected={selected === null} className={selected === null ? 'is-selected' : ''} onClick={() => setSelected(null)}>
            <span className="ws-move-caret-spacer" aria-hidden="true" />
            <FolderOpen size={17} /><span>Private pages</span>{selected === null && <span className="move-selected-mark">Current</span>}
          </button>
        )}
        {entries.map((entry) => {
          const item = entry.page;
          const locked = Boolean(isPageLocked?.(item.id));
          const isExpanded = !locked && expanded.has(item.id);
          return (
            <div
              key={item.id}
              className={`ws-move-row move-page-tree-row${selected === item.id ? ' is-selected' : ''}`}
              style={{ paddingInlineStart: `${6 + entry.depth * 18}px` }}
            >
              {entry.hasChildren && !normalized ? (
                <button
                  type="button"
                  className="ws-move-caret"
                  aria-label={isExpanded ? `Collapse ${item.title || 'Untitled'}` : `Expand ${item.title || 'Untitled'}`}
                  aria-expanded={isExpanded}
                  onClick={(event) => {
                    event.stopPropagation();
                    requestToggleExpand(item.id);
                  }}
                >
                  {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </button>
              ) : (
                <span className="ws-move-caret-spacer" aria-hidden="true" />
              )}
              <button
                type="button"
                role="option"
                aria-selected={selected === item.id}
                className={`ws-move-row-btn${selected === item.id ? ' is-selected' : ''}`}
                title={locked ? 'Unlock section password to move here' : undefined}
                onClick={() => setSelected(item.id)}
              >
                <PageIcon name={item.icon || 'file-text'} size={17} />
                <span className="ws-move-row-title" dir="auto">{item.title || 'Untitled'}</span>
                {locked && <Lock size={12} className="ws-move-lock-icon" aria-label="Locked" />}
                {item.id === page.parentId && <small>Current</small>}
              </button>
            </div>
          );
        })}
        {entries.length === 0 && normalized && <p className="move-page-empty">No matching pages.</p>}
      </div>
      <footer className="move-page-footer">
        <span dir="auto">{selected === null ? 'Private pages' : selectedPage?.title || 'Selected page'}</span>
        <div><button type="button" className="secondary-button" onClick={onClose} disabled={moving}>Cancel</button><button type="button" className="primary-button" onClick={() => void move()} disabled={moving || selected === page.parentId}>{moving ? 'Moving…' : 'Move'}</button></div>
      </footer>
    </WorkspaceDialog>
  );
}
