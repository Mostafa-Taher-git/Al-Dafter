import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall, ChevronDown, CornerDownLeft, Database as DatabaseIcon, FileText, Filter, Link2, Lock, PanelRight,
  Plus, Search, Star, X,
} from 'lucide-react';
import { api } from '../api';
import type { DatabaseRecord, PageDetail, PageRecord, SidebarGroup } from '../../shared/types.js';
import { sanitizeContent } from '../../shared/content.js';
import { getLockedSectionForDatabase, getLockedSectionForPage, isSectionUnlocked } from '../../shared/section-lock.js';
import { PageCoverSurface, PageIcon } from './PageIcon';
import { WorkspaceDialog, WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { pageAncestors, pageMatchesGroup, pageInParent, recencyBucket } from '../workspace-helpers.js';

export interface NewTabDialogProps {
  pages: PageRecord[];
  databases: DatabaseRecord[];
  groups: SidebarGroup[];
  unlockedSections?: ReadonlyMap<string, number>;
  onClose: () => void;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onCreatePage: () => void;
  onCopyLink: (id: string) => void;
  onError?: (message: string) => void;
}

interface SwitcherItem {
  key: string;
  kind: 'new' | 'page' | 'database';
  id?: string;
  title: string;
  icon: string;
  updatedAt: number;
  parentPath: string;
  page?: PageRecord;
  database?: DatabaseRecord;
}

type InFilter = { type: 'section' | 'page'; id: string } | null;
type TypeFilter = 'all' | 'favorites' | 'pages' | 'databases';

const NEW_PAGE_KEY = 'new-page';

function parentPathOf(page: PageRecord, pages: PageRecord[]): string {
  const ancestors = pageAncestors(page, pages).slice(0, -1).map((item) => item.title || 'Untitled');
  return ancestors.length > 0 ? ancestors.join(' / ') : 'Workspace';
}

/**
 * Notion's split "Open in new tab…" switcher: fuzzy page list on the left,
 * live page preview on the right. Offline only — no AI, chat or cloud users.
 */
export function NewTabDialog({
  pages, databases, groups, unlockedSections, onClose, onOpenPage, onOpenDatabase, onCreatePage, onCopyLink, onError,
}: NewTabDialogProps): React.ReactElement {
  const unlockedMap = unlockedSections ?? new Map<string, number>();
  const [query, setQuery] = useState('');
  const [titleOnly, setTitleOnly] = useState(false);
  const [inFilter, setInFilter] = useState<InFilter>(null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [selectedKey, setSelectedKey] = useState<string>(NEW_PAGE_KEY);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [inOpen, setInOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [preview, setPreview] = useState<PageDetail | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const previewCache = useRef(new Map<string, PageDetail>());
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const selectOnPointerMove = useCallback((key: string, event: React.MouseEvent): void => {
    const previous = lastPointerRef.current;
    if (previous && previous.x === event.clientX && previous.y === event.clientY) return;
    lastPointerRef.current = { x: event.clientX, y: event.clientY };
    setSelectedKey((current) => (current === key ? current : key));
  }, []);

  const deferredQuery = useDeferredValue(query);
  const needle = deferredQuery.trim().toLowerCase();

  const pageMatches = useCallback((page: PageRecord): boolean => {
    // Zero-leak guarantee: never show pages inside a locked section until unlocked.
    if (getLockedSectionForPage(page.id, pages, groups, unlockedMap)) return false;
    if (needle) {
      const inTitle = (page.title || 'Untitled').toLowerCase().includes(needle);
      const inPath = !titleOnly && pageAncestors(page, pages).some((ancestor) => (ancestor.title || 'Untitled').toLowerCase().includes(needle));
      if (!inTitle && !inPath) return false;
    }
    if (typeFilter === 'favorites' && !page.favorite) return false;
    if (typeFilter === 'databases') return false;
    if (inFilter?.type === 'section') {
      const group = groups.find((item) => item.id === inFilter.id || item.name === inFilter.id);
      if (group && !pageMatchesGroup(page, pages, group, groups)) return false;
    }
    if (inFilter?.type === 'page' && !pageInParent(page, inFilter.id, pages)) return false;
    return true;
  }, [groups, inFilter, needle, pages, titleOnly, typeFilter, unlockedMap]);

  const databaseItems = useMemo<SwitcherItem[]>(() => {
    if (typeFilter === 'pages' || typeFilter === 'favorites') return [];
    return databases
      .filter((database) => {
        if (getLockedSectionForDatabase(database, pages, groups, unlockedMap)) return false;
        return !needle || database.name.toLowerCase().includes(needle);
      })
      .map((database) => ({
        key: `database:${database.id}`,
        kind: 'database' as const,
        id: database.id,
        title: database.name || 'Untitled database',
        icon: database.icon || 'table-2',
        updatedAt: database.updatedAt,
        parentPath: database.pageId ? 'Page database' : 'Workspace',
        database,
      }));
  }, [databases, groups, needle, pages, typeFilter, unlockedMap]);

  // One O(N·depth) pass instead of pageAncestors per page (O(N²) at 16k).
  const pathById = useMemo(() => {
    const byId = new Map(pages.map((page) => [page.id, page]));
    const cache = new Map<string, string>();
    const resolve = (page: PageRecord, seen: Set<string>): string => {
      const cached = cache.get(page.id);
      if (cached !== undefined) return cached;
      if (!page.parentId || seen.has(page.id)) { cache.set(page.id, ''); return ''; }
      seen.add(page.id);
      const parent = byId.get(page.parentId);
      const result = parent ? [resolve(parent, seen), parent.title || 'Untitled'].filter(Boolean).join(' / ') : '';
      cache.set(page.id, result);
      return result;
    };
    for (const page of pages) resolve(page, new Set());
    return cache;
  }, [pages]);

  const pageItems = useMemo<SwitcherItem[]>(() => pages
    .filter((page) => !page.trashedAt && pageMatches(page))
    .map((page) => {
      const lockedSection = getLockedSectionForPage(page.id, pages, groups, unlockedMap);
      return {
        key: `page:${page.id}`,
        kind: 'page' as const,
        id: page.id,
        title: page.title || 'Untitled',
        icon: lockedSection ? 'lock' : (page.icon || 'file-text'),
        updatedAt: page.updatedAt,
        parentPath: lockedSection ? `Locked in ${lockedSection.name}` : (pathById.get(page.id) ?? ''),
        page,
      };
    }), [groups, pageMatches, pages, pathById, unlockedMap]);

  const showNewPage = !needle || 'new page'.includes(needle);
  const recents = useMemo(() => [...pageItems, ...databaseItems].sort((left, right) => right.updatedAt - left.updatedAt), [databaseItems, pageItems]);
  const groupsList = useMemo(() => {
    const order: Array<'Today' | 'Yesterday' | 'Older'> = ['Today', 'Yesterday', 'Older'];
    const buckets = new Map<string, SwitcherItem[]>();
    for (const item of recents) {
      const bucket = recencyBucket(item.updatedAt);
      buckets.set(bucket, [...(buckets.get(bucket) ?? []), item]);
    }
    return order.flatMap((label) => {
      const rows = buckets.get(label) ?? [];
      if (rows.length === 0) return [];
      // Window each recency group: a 1,600-page workspace must not mount all rows.
      const limit = groupLimits[label] ?? 50;
      return [{ label, rows: rows.slice(0, limit), total: rows.length }];
    });
  }, [groupLimits, recents]);
  const flatItems = useMemo<SwitcherItem[]>(() => [
    ...(showNewPage ? [{ key: NEW_PAGE_KEY, kind: 'new' as const, title: 'New page', icon: 'plus', updatedAt: Date.now(), parentPath: 'Create a new page' }] : []),
    ...groupsList.flatMap((group) => group.rows),
  ], [groupsList, showNewPage]);

  useEffect(() => {
    setSelectedKey((current) => flatItems.some((item) => item.key === current) ? current : flatItems[0]?.key ?? NEW_PAGE_KEY);
  }, [flatItems]);

  const selected = flatItems.find((item) => item.key === selectedKey) ?? null;
  const selectedLockedSection = selected?.kind === 'page' && selected.id
    ? getLockedSectionForPage(selected.id, pages, groups, unlockedMap)
    : selected?.kind === 'database' && selected.database
      ? getLockedSectionForDatabase(selected.database, pages, groups, unlockedMap)
      : null;

  useEffect(() => {
    const id = selected?.kind === 'page' ? selected.id : undefined;
    if (!id || !previewOpen || selectedLockedSection) { setPreview(null); setPreviewLoading(false); return; }
    const cached = previewCache.current.get(id);
    if (cached) { setPreview(cached); return; }
    let cancelled = false;
    setPreview(null);
    setPreviewLoading(true);
    void api.pages.get(id)
      .then((detail) => {
        if (previewCache.current.size >= 24) {
          const oldest = previewCache.current.keys().next().value;
          if (oldest) previewCache.current.delete(oldest);
        }
        previewCache.current.set(id, detail);
        if (!cancelled) setPreview(detail);
      })
      .catch((error) => { if (!cancelled) onError?.(error instanceof Error ? error.message : String(error)); })
      .finally(() => { if (!cancelled) setPreviewLoading(false); });
    return () => { cancelled = true; };
  }, [onError, previewOpen, selected?.id, selected?.kind, selectedLockedSection]);

  const activate = useCallback((item: SwitcherItem | null): void => {
    if (!item) return;
    if (item.kind === 'new') { onCreatePage(); return; }
    if (item.kind === 'database' && item.id) { onOpenDatabase(item.id); return; }
    if (item.id) onOpenPage(item.id);
  }, [onCreatePage, onOpenDatabase, onOpenPage]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const index = flatItems.findIndex((item) => item.key === selectedKey);
        const next = index + (event.key === 'ArrowDown' ? 1 : -1);
        const item = flatItems[(next + flatItems.length) % Math.max(1, flatItems.length)];
        if (item) setSelectedKey(item.key);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        activate(flatItems.find((item) => item.key === selectedKey) ?? null);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') {
        event.preventDefault();
        if (selected?.id) onCopyLink(selected.id);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activate, flatItems, onClose, onCopyLink, selected?.id, selectedKey]);

  useEffect(() => {
    resultsRef.current?.querySelector<HTMLElement>('.is-selected')?.scrollIntoView({ block: 'nearest' });
  }, [selectedKey]);

  const inLabel = inFilter
    ? inFilter.type === 'section'
      ? groups.find((group) => group.id === inFilter.id || group.name === inFilter.id)?.name ?? 'Section'
      : pages.find((page) => page.id === inFilter.id)?.title || 'Page'
    : 'All';

  const previewBody = (() => {
    if (!previewOpen) return null;
    if (selected && selectedLockedSection) {
      return (
        <div className="new-tab-preview-card is-locked" aria-label="Locked page preview">
          <div className="search-preview-locked">
            <Lock size={22} />
            <strong dir="auto">{selected.title}</strong>
            <span>Locked in {selectedLockedSection.name}. Enter the section password to open.</span>
            <button type="button" className="secondary-button small" onClick={() => activate(selected)}>Unlock &amp; open</button>
          </div>
        </div>
      );
    }
    if (selected?.kind === 'new') {
      return (
        <div className="new-tab-preview-card is-new" aria-label="New page preview">
          <div className="new-tab-preview-top"><span className="new-tab-preview-icon">＋</span><span className="new-tab-preview-path">Workspace / Create new page</span></div>
          <strong className="new-tab-preview-title">Create a new page</strong>
          <span className="new-tab-preview-subtitle">Create a new page in this local workspace</span>
          <div className="new-tab-wireframe" aria-hidden="true"><span /><span /><span /><span /></div>
        </div>
      );
    }
    if (selected?.kind === 'database') {
      const database = selected.database;
      if (!database) return null;
      return (
        <div className="new-tab-preview-card" aria-label="Database preview">
          <div className="new-tab-preview-top"><PageIcon name={database.icon} size={26} /><span className="new-tab-preview-path">Workspace / Database</span></div>
          <strong className="new-tab-preview-title" dir="auto">{database.name}</strong>
          <span className="new-tab-preview-subtitle" dir="auto">{database.description || `${database.columns.length} properties · ${database.viewType} view`}</span>
          <div className="new-tab-database-preview" aria-hidden="true">
            <div className="new-tab-database-row is-head">{database.columns.slice(0, 3).map((column) => <span key={column.id}>{column.name}</span>)}</div>
            {[0, 1, 2].map((row) => <div className="new-tab-database-row" key={row}>{database.columns.slice(0, 3).map((column) => <span key={column.id} />)}</div>)}
          </div>
        </div>
      );
    }
    if (selected?.kind === 'page') {
      if (previewLoading) return <div className="new-tab-preview-empty">Loading preview…</div>;
      if (!preview) return <div className="new-tab-preview-empty">Select a page to preview it.</div>;
      const blocks = preview.blocks.filter((block) => block.content || block.kind === 'divider').slice(0, 10);
      return (
        <div className="new-tab-preview-card" aria-label="Page preview">
          {preview.page.cover && <div className="new-tab-preview-cover"><PageCoverSurface cover={preview.page.cover} coverPosition={preview.page.coverPosition} /></div>}
          <div className="new-tab-preview-top"><PageIcon name={preview.page.icon || 'file-text'} size={30} /><span className="new-tab-preview-path" dir="auto">{parentPathOf(preview.page, pages)}</span></div>
          <strong className="new-tab-preview-title" dir="auto">{preview.page.title || 'Untitled'}</strong>
          <div className="new-tab-preview-blocks" dir="auto">
            {blocks.length === 0 && <span className="new-tab-preview-subtitle">This page is empty.</span>}
            {blocks.map((block) => (
              <div key={block.id} className={`new-tab-preview-line kind-${block.kind}`}>
                {block.kind === 'checklist' && <span className="new-tab-check" aria-hidden="true">{block.checked ? '☑' : '☐'}</span>}
                {block.kind === 'callout' && <span aria-hidden="true"><PageIcon name={String(block.data.icon ?? '💡')} size={14} /></span>}
                {block.kind === 'divider'
                  ? <hr />
                  : <span dangerouslySetInnerHTML={{ __html: sanitizeContent(block.content) }} />}
              </div>
            ))}
          </div>
          <div className="new-tab-preview-float">
            {selected.id && <button type="button" aria-label="Copy link" title="Copy link" onClick={() => onCopyLink(selected.id!)}><Link2 size={14} /></button>}
            {selected.id && <button type="button" aria-label="Open in new tab" title="Open in new tab" onClick={() => onOpenPage(selected.id!)}><PanelRight size={14} /></button>}
          </div>
        </div>
      );
    }
    return <div className="new-tab-preview-empty">Select a page to preview it.</div>;
  })();

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      className={`new-tab-dialog${previewOpen ? '' : ' is-compact'}`}
      ariaLabel="Open in new tab"
      title="Open in new tab"
      initialFocusRef={inputRef}
    >
      <div className="new-tab-header">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Open in new tab..."
          aria-label="Open in new tab"
          role="combobox"
          aria-expanded="true"
          aria-controls="new-tab-results"
          aria-activedescendant={`new-tab-item-${selectedKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
        />
        <WorkspaceTooltip label={previewOpen ? 'Hide highlight pane' : 'Show highlight pane'} side="bottom">
          <button type="button" className={`new-tab-icon new-tab-icon-preview ${previewOpen ? 'is-active' : ''}`} onClick={() => setPreviewOpen((open) => !open)} aria-label={previewOpen ? 'Hide highlight pane' : 'Show highlight pane'} aria-pressed={previewOpen}><PanelRight size={16} /></button>
        </WorkspaceTooltip>
        <button type="button" className="new-tab-icon" onClick={onClose} aria-label="Close new tab switcher" title="Close"><X size={17} /></button>
      </div>

      <div className="new-tab-filterbar">
        <button type="button" className={`new-tab-filter ${titleOnly ? 'is-active' : ''}`} onClick={() => setTitleOnly((value) => !value)} aria-pressed={titleOnly}><ALargeSmall size={14} />Title only</button>
        <WorkspacePopover
          open={inOpen}
          onOpenChange={setInOpen}
          className="new-tab-filter-popover"
          role="menu"
          ariaLabel="Filter by location"
          trigger={<button type="button" className={`new-tab-filter ${inFilter ? 'is-active' : ''}`} aria-expanded={inOpen}>In <ChevronDown size={12} /></button>}
        >
          <button type="button" role="menuitem" onClick={() => { setInFilter(null); setInOpen(false); }}>All locations</button>
          {groups.filter((group) => !group.passwordLock || isSectionUnlocked(group, unlockedMap)).map((group) => (
            <button type="button" role="menuitem" key={group.id} onClick={() => { setInFilter({ type: 'section', id: group.id }); setInOpen(false); }}>{group.name}</button>
          ))}
          <div className="new-tab-filter-heading">Pages</div>
          {pages.filter((page) => !page.trashedAt && !page.hiddenInTree && !getLockedSectionForPage(page.id, pages, groups, unlockedMap)).slice(0, 20).map((page) => (
            <button type="button" role="menuitem" key={page.id} onClick={() => { setInFilter({ type: 'page', id: page.id }); setInOpen(false); }}><PageIcon name={page.icon} size={14} />{page.title || 'Untitled'}</button>
          ))}
        </WorkspacePopover>
        <WorkspacePopover
          open={filterOpen}
          onOpenChange={setFilterOpen}
          className="new-tab-filter-popover"
          role="menu"
          ariaLabel="Filter results"
          trigger={<button type="button" className={`new-tab-filter ${typeFilter !== 'all' ? 'is-active' : ''}`} aria-expanded={filterOpen}><Plus size={13} />Filter</button>}
        >
          {(['all', 'favorites', 'pages', 'databases'] as TypeFilter[]).map((type) => (
            <button type="button" role="menuitem" key={type} className={typeFilter === type ? 'is-active' : ''} onClick={() => { setTypeFilter(type); setFilterOpen(false); }}>
              {type === 'favorites' ? <Star size={14} /> : type === 'databases' ? <DatabaseIcon size={14} /> : type === 'pages' ? <FileText size={14} /> : <Filter size={14} />}
              {type === 'all' ? 'Everything' : type === 'favorites' ? 'Favorites' : type === 'pages' ? 'Pages' : 'Databases'}
            </button>
          ))}
        </WorkspacePopover>
        <span className="new-tab-filter-summary">{inLabel === 'All' ? '' : `In ${inLabel}`}</span>
      </div>

      <div className={`new-tab-body ${previewOpen ? 'has-preview' : ''}`}>
        <div className="new-tab-results" id="new-tab-results" role="listbox" aria-label="Pages and databases" ref={resultsRef}>
          {showNewPage && (
            <button
              type="button"
              id="new-tab-item-new-page"
              className={`new-tab-item new-tab-new ${selectedKey === NEW_PAGE_KEY ? 'is-selected' : ''}`}
              role="option"
              aria-selected={selectedKey === NEW_PAGE_KEY}
              onMouseMove={(event) => selectOnPointerMove(NEW_PAGE_KEY, event)}
              onClick={() => activate(flatItems.find((item) => item.key === NEW_PAGE_KEY) ?? null)}
            >
              <span className="new-tab-item-icon"><Plus size={15} /></span>
              <span className="new-tab-item-title">New page</span>
              <span className="new-tab-enter"><CornerDownLeft size={13} /></span>
            </button>
          )}
          {groupsList.map((group) => (
            <section className="new-tab-group" key={group.label}>
              <h3>{group.label}</h3>
              {group.rows.map((item) => (
                <button
                  type="button"
                  key={item.key}
                  id={`new-tab-item-${item.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                  className={`new-tab-item ${selectedKey === item.key ? 'is-selected' : ''}`}
                  role="option"
                  aria-selected={selectedKey === item.key}
                  onMouseMove={(event) => selectOnPointerMove(item.key, event)}
                  onClick={() => activate(item)}
                >
                  <span className="new-tab-item-icon"><PageIcon name={item.icon} size={16} /></span>
                  <span className="new-tab-item-title" dir="auto">{item.title}</span>
                  {item.parentPath ? <span className="new-tab-item-path" dir="auto">— {item.parentPath}</span> : null}
                </button>
              ))}
              {group.total > group.rows.length && (
                <button
                  type="button"
                  className="new-tab-more"
                  onClick={() => setGroupLimits((current) => ({ ...current, [group.label]: (current[group.label] ?? 50) + 50 }))}
                >
                  Show more ({group.total - group.rows.length})
                </button>
              )}
            </section>
          ))}
          {flatItems.length === 0 && <div className="new-tab-empty">No pages match your search.</div>}
        </div>
        {previewOpen && <aside className="new-tab-preview" aria-label="Preview">{previewBody}</aside>}
      </div>

      <footer className="new-tab-footer">
        <span><kbd>↵</kbd> Open in new tab</span>
        <span><kbd>Ctrl</kbd><kbd>L</kbd> Copy link</span>
        <span><kbd>Ctrl</kbd><kbd>K</kbd> Search</span>
        <span><kbd>Esc</kbd> Close</span>
      </footer>
    </WorkspaceDialog>
  );
}
