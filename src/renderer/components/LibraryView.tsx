import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, Check, ChevronDown, ChevronRight,
  Eye, Filter, Hash, ListFilter, MoreHorizontal, Plus, Search, SortAsc, Star, Trash2, X,
} from 'lucide-react';
import type { DatabaseRecord, PageRecord, SidebarGroup } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';
import { pageMatchesGroup, relativeEditedLabel, resolveSectionName, visibleLibraryRows } from '../workspace-helpers.js';
export interface LibraryViewProps {
  pages: PageRecord[];
  databases: DatabaseRecord[];
  groups: SidebarGroup[];
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onCreatePage: () => void;
  onTrashPages: (ids: string[]) => Promise<void>;
  onToggleFavorite: (id: string) => Promise<void>;
  onMoveToSection: (ids: string[], groupId: string) => Promise<void>;
  onNotice: (message: string) => void;
}

type LibraryTab = 'all' | 'favorites' | 'meetings' | 'databases' | `group:${string}`;
type SortKey = 'edited-desc' | 'edited-asc' | 'title-asc' | 'title-desc' | 'created-desc';

interface LibraryRow {
  key: string;
  kind: 'page' | 'database';
  title: string;
  icon: string;
  depth: number;
  page?: PageRecord;
  database?: DatabaseRecord;
}

const MEETING_TITLE = /meeting|stand-?up|sync|1:1|retro/i;

function isMeetingPage(page: PageRecord, pages: PageRecord[]): boolean {
  if (MEETING_TITLE.test(page.title)) return true;
  let current = page;
  const seen = new Set<string>();
  while (current.parentId && !seen.has(current.id)) {
    seen.add(current.id);
    const parent = pages.find((item) => item.id === current.parentId);
    if (!parent) break;
    if (/^meetings?$/i.test(parent.title.trim())) return true;
    current = parent;
  }
  return false;
}

/**
 * Notion-style Library table: filter tabs, select-all bulk actions, sort and
 * view options. Deliberately NO drag-and-drop (owner ruling) and no cloud,
 * Skills or AI tabs.
 */
function LibraryViewBase({
  pages, databases, groups, onOpenPage, onOpenDatabase, onCreatePage, onTrashPages, onToggleFavorite, onMoveToSection, onNotice,
}: LibraryViewProps): React.ReactElement {
  const [activeTab, setActiveTab] = useState<LibraryTab>('all');
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [sortKey, setSortKey] = useState<SortKey>('edited-desc');
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [filterSection, setFilterSection] = useState('');
  const [filterFavorites, setFilterFavorites] = useState(false);
  const [filterHasSubpages, setFilterHasSubpages] = useState(false);
  const [bulkSectionOpen, setBulkSectionOpen] = useState(false);
  const [showSection, setShowSection] = useState(true);
  const [showEdited, setShowEdited] = useState(true);
  const [showCreated, setShowCreated] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);

  const pageById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const childrenByParent = useMemo(() => {
    const map = new Map<string | null, PageRecord[]>();
    for (const page of pages) {
      if (page.trashedAt) continue;
      const bucket = map.get(page.parentId);
      if (bucket) bucket.push(page); else map.set(page.parentId, [page]);
    }
    return map;
  }, [pages]);
  const hasChildren = (id: string): boolean => (childrenByParent.get(id)?.length ?? 0) > 0;

  useEffect(() => { if (searchOpen && shouldAutoFocusInput()) searchRef.current?.focus(); }, [searchOpen]);

  const tabs = useMemo(() => [
    { id: 'all' as LibraryTab, label: 'All' },
    { id: 'favorites' as LibraryTab, label: 'Favorites' },
    ...groups.map((group) => ({ id: `group:${group.id}` as LibraryTab, label: group.name })),
    { id: 'meetings' as LibraryTab, label: 'Meetings' },
    { id: 'databases' as LibraryTab, label: 'Databases' },
  ], [groups]);

  const matchesFilters = (page: PageRecord): boolean => {
    const needle = query.trim().toLowerCase();
    if (needle && !(page.title || 'Untitled').toLowerCase().includes(needle)) return false;
    if (filterFavorites && !page.favorite) return false;
    if (filterHasSubpages && !hasChildren(page.id)) return false;
    if (filterSection) {
      const group = groups.find((item) => item.id === filterSection);
      if (group && !pageMatchesGroup(page, pages, group, groups)) return false;
    }
    return true;
  };

  const rows = useMemo<LibraryRow[]>(() => {
    if (activeTab === 'databases') {
      return databases
        .filter((database) => !query.trim() || database.name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((database) => ({ key: `database:${database.id}`, kind: 'database' as const, title: database.name || 'Untitled database', icon: database.icon || 'table-2', depth: 0, database }));
    }
    const base = pages.filter((page) => {
      if (!matchesFilters(page)) return false;
      if (activeTab === 'favorites') return page.favorite;
      if (activeTab === 'meetings') return isMeetingPage(page, pages);
      if (activeTab.startsWith('group:')) {
        const group = groups.find((item) => item.id === activeTab.slice('group:'.length));
        return !group || pageMatchesGroup(page, pages, group, groups);
      }
      return true;
    });
    // Precompute sort keys once (plain comparisons, no localeCompare per pair).
    const keyed = base.map((page) => ({ page, title: page.title.toLowerCase(), updatedAt: page.updatedAt, createdAt: page.createdAt }));
    keyed.sort((left, right) => {
      if (sortKey === 'title-asc') return left.title < right.title ? -1 : left.title > right.title ? 1 : 0;
      if (sortKey === 'title-desc') return left.title < right.title ? 1 : left.title > right.title ? -1 : 0;
      if (sortKey === 'edited-asc') return left.updatedAt - right.updatedAt;
      if (sortKey === 'created-desc') return right.createdAt - left.createdAt;
      return right.updatedAt - left.updatedAt;
    });
    // Sorting before the tree walk keeps every sibling group ordered while
    // children stay nested under their expanded parent.
    const baseSorted = keyed.map((item) => item.page);
    const tree = activeTab === 'all'
      ? visibleLibraryRows(baseSorted, expanded)
      : baseSorted.map((page) => ({ page, depth: 0 }));
    return tree.map(({ page, depth }) => ({ key: `page:${page.id}`, kind: 'page' as const, title: page.title || 'Untitled', icon: page.icon || 'file-text', depth, page }));
  }, [activeTab, databases, expanded, filterFavorites, filterHasSubpages, filterSection, groups, pages, query, sortKey]);

  const selectableRows = rows.filter((row) => row.kind === 'page' && row.page);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => 33,
    overscan: 12,
  });
  const selectedVisible = selectableRows.filter((row) => selectedIds.has(row.page!.id));
  const allSelected = selectableRows.length > 0 && selectedVisible.length === selectableRows.length;
  const someSelected = selectedVisible.length > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const toggleSelected = (id: string): void => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleAll = (): void => {
    setSelectedIds((current) => {
      if (allSelected) return new Set();
      const next = new Set(current);
      for (const row of selectableRows) if (row.page) next.add(row.page.id);
      return next;
    });
  };

  const selectedList = [...selectedIds];
  const clearSelection = (): void => setSelectedIds(new Set());
  const trashSelected = async (): Promise<void> => {
    const ids = selectedList.filter((id) => pages.some((page) => page.id === id));
    if (ids.length === 0) return;
    await onTrashPages(ids);
    clearSelection();
    onNotice(`${ids.length} page${ids.length === 1 ? '' : 's'} moved to Trash.`);
  };

  const toggleExpanded = (id: string): void => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const sourceLabel = (page: PageRecord): { icon: string; label: string } => {
    if (page.parentId) {
      const parent = page.parentId ? pageById.get(page.parentId) : undefined;
      if (parent) return { icon: parent.icon || 'file-text', label: parent.title || 'Untitled' };
    }
    const section = resolveSectionName(page, pages, groups);
    return section ? { icon: 'folder', label: section } : { icon: '', label: '—' };
  };

  const applyFavorite = (value: boolean): void => {
    const ids = selectedList.filter((id) => pageById.get(id)?.favorite !== value);
    void Promise.all(ids.map((id) => onToggleFavorite(id)));
    setBulkOpen(false);
  };

  return (
    <section className="library-view" aria-label="Library">
      <header className="library-header">
        <h1>Library</h1>
        <button type="button" className="primary-button library-new-page" onClick={onCreatePage}><Plus size={15} />New page</button>
      </header>

      <div className="library-tabs-row">
        <div className="library-tabs" role="tablist" aria-label="Library filters">
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab.id}
              role="tab"
              aria-selected={activeTab === tab.id}
              className={activeTab === tab.id ? 'is-active' : ''}
              onClick={() => { setActiveTab(tab.id); clearSelection(); }}
            >{tab.label}</button>
          ))}
        </div>
        <div className="library-controls">
          <WorkspacePopover
            open={filterOpen}
            onOpenChange={setFilterOpen}
            className="library-popover"
            role="dialog"
            ariaLabel="Filter library"
            align="end"
            trigger={<button type="button" className={`library-control ${filterSection || filterFavorites || filterHasSubpages ? 'is-active' : ''}`} aria-label="Filter" title="Filter" aria-expanded={filterOpen}><Filter size={15} /></button>}
          >
            <strong className="library-popover-title">Filter</strong>
            <div className="library-popover-group">
              <span>Section</span>
              <button type="button" className={!filterSection ? 'is-active' : ''} onClick={() => setFilterSection('')}>All sections</button>
              {groups.map((group) => (
                <button type="button" key={group.id} className={filterSection === group.id ? 'is-active' : ''} onClick={() => setFilterSection(group.id)}>{group.name}</button>
              ))}
            </div>
            <button type="button" className={`library-popover-check ${filterFavorites ? 'is-on' : ''}`} onClick={() => setFilterFavorites((value) => !value)}><span className="library-check-box">{filterFavorites && <Check size={11} />}</span>Favorites only</button>
            <button type="button" className={`library-popover-check ${filterHasSubpages ? 'is-on' : ''}`} onClick={() => setFilterHasSubpages((value) => !value)}><span className="library-check-box">{filterHasSubpages && <Check size={11} />}</span>Has subpages</button>
          </WorkspacePopover>
          <WorkspacePopover
            open={sortOpen}
            onOpenChange={setSortOpen}
            className="library-popover"
            role="menu"
            ariaLabel="Sort library"
            align="end"
            trigger={<button type="button" className="library-control" aria-label="Sort" title="Sort" aria-expanded={sortOpen}><SortAsc size={15} /></button>}
          >
            <strong className="library-popover-title">Sort</strong>
            {([
              ['edited-desc', 'Last edited', ArrowDownWideNarrow],
              ['edited-asc', 'Last edited', ArrowUpNarrowWide],
              ['title-asc', 'Title A–Z', ArrowDownWideNarrow],
              ['title-desc', 'Title Z–A', ArrowUpNarrowWide],
              ['created-desc', 'Created newest', ArrowDownWideNarrow],
            ] as Array<[SortKey, string, typeof SortAsc]>).map(([key, label, Icon]) => (
              <button type="button" role="menuitem" key={key} className={sortKey === key ? 'is-active' : ''} onClick={() => { setSortKey(key); setSortOpen(false); }}>
                <Icon size={14} />{label}{key.endsWith('asc') ? ' ↑' : key.endsWith('desc') ? ' ↓' : ''}{sortKey === key && <Check size={12} />}
              </button>
            ))}
          </WorkspacePopover>
          <button type="button" className={`library-control ${searchOpen ? 'is-active' : ''}`} aria-label="Search" title="Search" onClick={() => setSearchOpen((open) => !open)}><Search size={15} /></button>
          {searchOpen && (
            <span className="library-search">
              <Search size={13} />
              <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages" aria-label="Search library" />
              <button type="button" aria-label="Clear library search" onClick={() => { setQuery(''); setSearchOpen(false); }}><X size={12} /></button>
            </span>
          )}
          <WorkspacePopover
            open={viewOpen}
            onOpenChange={setViewOpen}
            className="library-popover"
            role="menu"
            ariaLabel="View options"
            align="end"
            trigger={<button type="button" className="library-control" aria-label="View options" title="View options" aria-expanded={viewOpen}><Eye size={15} /></button>}
          >
            <strong className="library-popover-title">View options</strong>
            {([
              ['Section', showSection, setShowSection],
              ['Last edited', showEdited, setShowEdited],
              ['Created', showCreated, setShowCreated],
            ] as Array<[string, boolean, (updater: (value: boolean) => boolean) => void]>).map(([label, checked, setter]) => (
              <button type="button" role="menuitemcheckbox" aria-checked={checked} key={label} className={`library-popover-check ${checked ? 'is-on' : ''}`} onClick={() => setter((value) => !value)}>
                <span className="library-check-box">{checked && <Check size={11} />}</span>{label}
              </button>
            ))}
          </WorkspacePopover>
        </div>
      </div>

      {selectedIds.size > 0 && (
        <div className="library-bulk-bar" role="toolbar" aria-label="Selected pages actions">
          <span className="library-bulk-count">{selectedIds.size} selected</span>
          <span className="library-bulk-separator" aria-hidden="true" />
          <button type="button" className="library-bulk-trash" onClick={() => void trashSelected()}><Trash2 size={14} />Trash</button>
          <span className="library-bulk-separator" aria-hidden="true" />
          <WorkspacePopover
            open={bulkOpen}
            onOpenChange={setBulkOpen}
            className="library-popover"
            role="menu"
            ariaLabel="Bulk actions"
            align="start"
            trigger={<button type="button" aria-label="More bulk actions" aria-expanded={bulkOpen}><MoreHorizontal size={15} /></button>}
          >
            <button type="button" role="menuitem" onClick={() => applyFavorite(true)}><Star size={14} />Add to favorites</button>
            <button type="button" role="menuitem" onClick={() => applyFavorite(false)}><Star size={14} />Remove from favorites</button>
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={bulkSectionOpen} onClick={() => setBulkSectionOpen((open) => !open)}><ListFilter size={14} />Move to section…</button>
            {bulkSectionOpen && (
              <div className="library-bulk-sections" role="group" aria-label="Move selected pages to a section">
                {groups.length === 0 && <span className="library-popover-note">No sidebar sections yet.</span>}
                {groups.map((group) => (
                  <button type="button" key={group.id} onClick={() => { void onMoveToSection(selectedList, group.id); setBulkOpen(false); setBulkSectionOpen(false); clearSelection(); }}>{group.name}</button>
                ))}
              </div>
            )}
            <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { void trashSelected(); setBulkOpen(false); }}><Trash2 size={14} />Trash</button>
            <button type="button" role="menuitem" onClick={() => { clearSelection(); setBulkOpen(false); }}>Clear selection</button>
          </WorkspacePopover>
        </div>
      )}

      <div className={`library-table ${selectedIds.size > 0 ? 'has-selection' : ''}`} role="table" aria-label="Library pages">
        <div className="library-table-head" role="row">
          <span className="library-cell library-check" role="columnheader">
            <input
              ref={selectAllRef}
              type="checkbox"
              aria-label="Select all pages"
              checked={allSelected}
              onChange={toggleAll}
            />
          </span>
          <span className="library-cell library-name" role="columnheader">Page name</span>
          {showSection && <span className="library-cell library-source" role="columnheader">Section</span>}
          {showEdited && <span className="library-cell library-edited" role="columnheader">Last edited time</span>}
          {showCreated && <span className="library-cell library-created" role="columnheader">Created</span>}
        </div>
        {rows.length === 0 && (
          <div className="library-empty">
            <Hash size={22} />
            <strong>{query.trim() ? 'No pages match' : activeTab === 'databases' ? 'No databases yet' : 'No pages yet'}</strong>
            <span>{query.trim() ? 'Try a different search.' : 'Create a page to get started.'}</span>
          </div>
        )}
        <div className="library-table-scroll" ref={tableScrollRef}>
          <div className="library-table-body" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const row = rows[virtualRow.index]!;
          const page = row.page;
          const pageHasChildren = page ? hasChildren(page.id) : false;
          const isExpanded = page ? expanded.has(page.id) : false;
          const source = page ? sourceLabel(page) : { icon: row.icon, label: 'Workspace' };
          return (
            <div
              className={`library-row ${selectedIds.has(row.key.replace(/^page:/, '')) ? 'is-selected' : ''}`}
              role="row"
              key={row.key}
              data-row-id={row.key}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: `${virtualRow.size}px`, transform: `translateY(${virtualRow.start}px)` }}
            >
              <span className="library-cell library-check" role="cell">
                {page && <input type="checkbox" aria-label={`Select ${row.title}`} checked={selectedIds.has(page.id)} onChange={() => toggleSelected(page.id)} />}
              </span>
              <span className="library-cell library-name" role="cell" style={{ paddingInlineStart: 6 + row.depth * 18 }}>
                {page && pageHasChildren ? (
                  <button type="button" className="library-expand" aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${row.title}`} aria-expanded={isExpanded} onClick={() => toggleExpanded(page.id)}>
                    {isExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                ) : <span className="library-expand-spacer" aria-hidden="true" />}
                <PageIcon name={row.icon} size={17} />
                <button type="button" className="library-open-title" dir="auto" onClick={() => (row.kind === 'database' ? onOpenDatabase(row.database!.id) : onOpenPage(page!.id))}>{row.title}</button>
                <button type="button" className="library-open-button" aria-label={`Open ${row.title}`} onClick={() => (row.kind === 'database' ? onOpenDatabase(row.database!.id) : onOpenPage(page!.id))}>◫ OPEN</button>
              </span>
              {showSection && (
                <span className="library-cell library-source" role="cell">
                  <PageIcon name={source.icon} size={14} /><span dir="auto">{source.label}</span>
                </span>
              )}
              {showEdited && <span className="library-cell library-edited" role="cell">{relativeEditedLabel(page?.updatedAt ?? row.database?.updatedAt ?? 0)}</span>}
              {showCreated && <span className="library-cell library-created" role="cell">{page?.createdAt ? relativeEditedLabel(page.createdAt) : ''}</span>}
            </div>
          );
        })}
          </div>
        </div>
      </div>
    </section>
  );
}

export const LibraryView = memo(LibraryViewBase);
