import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall, ArrowDownWideNarrow, ArrowLeft, ArrowUpRight, Check, ChevronDown, Copy, Download, FileJson,
  FilePlus2, FileText, Filter, Globe2, HardDrive, HelpCircle, ListFilter, PanelRight,
  Plus, Search, Star, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import { pageToHtml, pageToMarkdown } from '../page-format';
export { pageToMarkdown } from '../page-format';
import type { BlockRecord, DatabaseDetail, DatabaseRecord, PageDetail, PageRecord, SearchResult, SidebarGroup } from '../../shared/types.js';
import { PageCoverSurface, PageIcon } from './PageIcon';
import { ProfileAvatar } from './ProfileAvatar';
import { WorkspaceDialog, WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { sanitizeContent } from '../../shared/content.js';
import { pageInParent } from '../workspace-helpers.js';
import { getLockedSectionForDatabase, getLockedSectionForPage, isSectionUnlocked } from '../../shared/section-lock.js';

export function downloadFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function safeFileName(title: string): string {
  return (title.trim() || 'Untitled').replace(/[<>:"/\\|?*]/g, '-').slice(0, 80);
}

export function SearchDialog({
  workspaceName, pages, groups, databases, unlockedSections, onClose, onOpenPage, onOpenDatabase,
}: {
  workspaceName: string;
  pages: PageRecord[];
  groups: SidebarGroup[];
  databases: DatabaseRecord[];
  unlockedSections?: ReadonlyMap<string, number>;
  onClose: () => void;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
}): React.ReactElement {
  const unlockedMap = unlockedSections ?? new Map<string, number>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [titleOnly, setTitleOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [dateFilter, setDateFilter] = useState<'any' | 'today' | 'week' | 'month'>('any');
  const [kindFilter, setKindFilter] = useState<'all' | 'pages' | 'databases'>('all');
  const [inFilter, setInFilter] = useState('');
  const [previewOpen, setPreviewOpen] = useState(true);
  const [filterBarOpen, setFilterBarOpen] = useState(true);
  const [sortMode, setSortMode] = useState<'best' | 'lastEdited' | 'created'>('best');
  const [filterOpen, setFilterOpen] = useState(false);
  const [inOpen, setInOpen] = useState(false);
  const [preview, setPreview] = useState<PageDetail | null>(null);
  const [databasePreview, setDatabasePreview] = useState<DatabaseDetail | null>(null);
  const previewCache = useRef(new Map<string, PageDetail>());
  const inputRef = useRef<HTMLInputElement>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api.search(query, 50)
        .then((rows) => { if (!cancelled) setResults(rows); })
        .catch(() => { if (!cancelled) setResults([]); })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, titleOnly, favoritesOnly, dateFilter, kindFilter, inFilter]);

  const pageById = useMemo(() => new Map(pages.map((page) => [page.id, page])), [pages]);
  const groupOf = (page: PageRecord): SidebarGroup | undefined => {
    let root = page;
    const seen = new Set<string>();
    while (root.parentId && !seen.has(root.id)) {
      seen.add(root.id);
      const parent = pageById.get(root.parentId);
      if (!parent) break;
      root = parent;
    }
    return groups.find((group) => group.pageIds.includes(root.id));
  };
  const parentPath = (page: PageRecord): string => {
    const chain: string[] = [];
    let current = page.parentId ? pageById.get(page.parentId) : undefined;
    const seen = new Set<string>();
    while (current && !seen.has(current.id) && chain.length < 6) {
      seen.add(current.id);
      chain.unshift(current.title || 'Untitled');
      current = current.parentId ? pageById.get(current.parentId) : undefined;
    }
    return chain.join(' / ');
  };

  interface SearchEntry { key: string; kind: 'page' | 'database'; title: string; icon: string; updatedAt: number; createdAt: number; snippet: string; page?: PageRecord; database?: DatabaseRecord }
  const deferredQuery = useDeferredValue(query);
  const entries = useMemo<SearchEntry[]>(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const thresholds = { today: startOfToday.getTime(), week: startOfToday.getTime() - 6 * 86400000, month: startOfToday.getTime() - 29 * 86400000 };
    const pageEntries: SearchEntry[] = results
      .filter((result) => {
        const page = result.page;
        // Zero-leak guarantee: pages inside any password-locked section are completely
        // hidden from Search (recents, titles, snippets, filters) until unlocked.
        if (getLockedSectionForPage(page.id, pages, groups, unlockedMap)) return false;
        if (titleOnly && needle && !(page.title || 'Untitled').toLowerCase().includes(needle)) return false;
        if (favoritesOnly && !page.favorite) return false;
        if (dateFilter !== 'any' && page.updatedAt < thresholds[dateFilter]) return false;
        if (kindFilter === 'databases') return false;
        if (inFilter.startsWith('page:') && !pageInParent(page, inFilter.slice(5), pages) && page.id !== inFilter.slice(5)) return false;
        if (inFilter.startsWith('group:')) {
          const group = groups.find((item) => item.id === inFilter.slice(6));
          if (group && groupOf(page)?.id !== group.id) return false;
        }
        return true;
      })
      .map((result) => ({
        key: `page:${result.page.id}`, kind: 'page' as const, title: result.page.title || 'Untitled', icon: result.page.icon || 'file-text',
        updatedAt: result.page.updatedAt, createdAt: result.page.createdAt,
        snippet: result.snippet,
        page: result.page,
      }));
    const databaseEntries: SearchEntry[] = kindFilter === 'pages' || favoritesOnly ? [] : databases
      .filter((database) => {
        if (getLockedSectionForDatabase(database, pages, groups, unlockedMap)) return false;
        if (!needle) return true;
        return database.name.toLowerCase().includes(needle) || (database.description ?? '').toLowerCase().includes(needle);
      })
      .filter((database) => dateFilter === 'any' || database.updatedAt >= thresholds[dateFilter])
      .filter((database) => {
        if (!inFilter) return true;
        const host = database.pageId ? pageById.get(database.pageId) : undefined;
        if (!host) return false;
        if (inFilter.startsWith('page:')) return pageInParent(host, inFilter.slice(5), pages) || host.id === inFilter.slice(5);
        if (inFilter.startsWith('group:')) {
          const group = groups.find((item) => item.id === inFilter.slice(6));
          return !group || groupOf(host)?.id === group.id;
        }
        return true;
      })
      .map((database) => ({
        key: `database:${database.id}`, kind: 'database' as const, title: database.name || 'Untitled database', icon: database.icon || 'table-2',
        updatedAt: database.updatedAt, createdAt: database.createdAt,
        snippet: database.description,
        database,
      }));
    const all = [...pageEntries, ...databaseEntries];
    if (sortMode === 'lastEdited') all.sort((left, right) => right.updatedAt - left.updatedAt);
    else if (sortMode === 'created') all.sort((left, right) => right.createdAt - left.createdAt);
    return all;
  }, [databases, dateFilter, deferredQuery, favoritesOnly, groupOf, groups, inFilter, kindFilter, pageById, pages, results, sortMode, titleOnly, unlockedMap]);

  const recencyGroups = useMemo(() => {
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const today = startOfToday.getTime();
    const labels = ['Today', 'Yesterday', 'Last 7 days', 'Older'] as const;
    const buckets: SearchEntry[][] = [[], [], [], []];
    for (const entry of entries) {
      const stamp = entry.updatedAt;
      const index = stamp >= today ? 0 : stamp >= today - 86400000 ? 1 : stamp >= today - 6 * 86400000 ? 2 : 3;
      buckets[index]!.push(entry);
    }
    return labels.map((label, index) => ({ label, rows: buckets[index]! })).filter((group) => group.rows.length > 0);
  }, [entries]);
  const flatEntries = useMemo(() => recencyGroups.flatMap((group) => group.rows), [recencyGroups]);

  useEffect(() => {
    setSelectedKey((current) => current && flatEntries.some((entry) => entry.key === current) ? current : flatEntries[0]?.key ?? null);
  }, [flatEntries]);

  const selectedEntry = flatEntries.find((entry) => entry.key === selectedKey) ?? null;
  const selectedLockedSection = selectedEntry?.kind === 'page' && selectedEntry.page
    ? getLockedSectionForPage(selectedEntry.page.id, pages, groups, unlockedMap)
    : selectedEntry?.kind === 'database' && selectedEntry.database
      ? getLockedSectionForDatabase(selectedEntry.database, pages, groups, unlockedMap)
      : null;

  useEffect(() => {
    const id = selectedEntry?.kind === 'page' ? selectedEntry.page?.id : undefined;
    if (!id || selectedLockedSection) { setPreview(null); return; }
    const cached = previewCache.current.get(id);
    if (cached) { setPreview(cached); return; }
    let cancelled = false;
    void api.pages.get(id).then((detail) => {
      if (previewCache.current.size >= 24) {
        const oldest = previewCache.current.keys().next().value;
        if (oldest) previewCache.current.delete(oldest);
      }
      previewCache.current.set(id, detail);
      if (!cancelled) setPreview(detail);
    }).catch(() => { if (!cancelled) setPreview(null); });
    return () => { cancelled = true; };
  }, [selectedEntry?.kind, selectedEntry?.page?.id, selectedLockedSection]);

  useEffect(() => {
    const databaseId = selectedEntry?.kind === 'database' ? selectedEntry.database?.id : undefined;
    if (!databaseId || selectedLockedSection) { setDatabasePreview(null); return; }
    let cancelled = false;
    void api.databases.get(databaseId).then((detail) => { if (!cancelled) setDatabasePreview(detail); }).catch(() => { if (!cancelled) setDatabasePreview(null); });
    return () => { cancelled = true; };
  }, [selectedEntry?.database?.id, selectedEntry?.kind, selectedLockedSection]);

  const open = (entry: SearchEntry | null = selectedEntry): void => {
    if (!entry) return;
    if (entry.kind === 'database' && entry.database) onOpenDatabase(entry.database.id);
    else if (entry.page) onOpenPage(entry.page.id);
    onClose();
  };
  const copyLink = (entry: SearchEntry | null = selectedEntry): void => {
    if (!entry) return;
    const link = `${window.location.href.split('#')[0]}#${entry.kind}=${encodeURIComponent(entry.kind === 'page' ? entry.page?.id ?? '' : entry.database?.id ?? '')}`;
    void navigator.clipboard.writeText(link).catch(() => undefined);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        // A nested Radix popover owns its own Escape first.
        if (inOpen || filterOpen || event.defaultPrevented) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const index = flatEntries.findIndex((entry) => entry.key === selectedKey);
        const next = index + (event.key === 'ArrowDown' ? 1 : -1);
        const entry = flatEntries[(next + flatEntries.length) % Math.max(1, flatEntries.length)];
        if (entry) setSelectedKey(entry.key);
        return;
      }
      if (event.key === 'Enter') { event.preventDefault(); open(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'l') { event.preventDefault(); copyLink(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const sectionName = (entry: SearchEntry): string => entry.page ? groupOf(entry.page)?.name ?? 'Private' : 'Databases';
  const sortLabel = sortMode === 'best' ? 'Best match' : sortMode === 'lastEdited' ? 'Last edited' : 'Created';

  const unlockedGroups = useMemo(
    () => groups.filter((group) => !group.passwordLock || isSectionUnlocked(group, unlockedMap)),
    [groups, unlockedMap],
  );
  const previewToggleLabel = previewOpen ? 'Hide highlight pane' : 'Show highlight pane';

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      className={`search-dialog${previewOpen ? '' : ' is-compact'}`}
      overlayClassName="modal-backdrop search-backdrop"
      ariaLabel="Search workspace"
      title="Search workspace"
      initialFocusRef={inputRef}
    >
      <div className="search-mobile-header" aria-hidden="true">Search</div>
      <div className="search-input-wrap">
        <Search size={19} />
        <input
          ref={inputRef}
          id="workspace-search-input"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={`Search in ${workspaceName || 'workspace'}...`}
          aria-label="Search pages"
          aria-autocomplete="list"
          aria-controls="workspace-search-results"
          aria-activedescendant={selectedKey ? `workspace-search-result-${selectedKey.replace(/[^a-zA-Z0-9_-]/g, '-')}` : undefined}
        />
        <WorkspaceTooltip label={previewToggleLabel} side="bottom">
          <button
            type="button"
            className={`search-toggle search-toggle-preview ${previewOpen ? 'is-active' : ''}`}
            aria-label={previewToggleLabel}
            aria-pressed={previewOpen}
            onClick={() => setPreviewOpen((value) => !value)}
          >
            <PanelRight size={16} />
          </button>
        </WorkspaceTooltip>
        <WorkspaceTooltip label={filterBarOpen ? 'Hide filters' : 'Show filters'} side="bottom">
          <button
            type="button"
            className={`search-toggle search-toggle-filters ${filterBarOpen ? 'is-active' : ''}`}
            aria-label="Toggle filters"
            aria-pressed={filterBarOpen}
            onClick={() => setFilterBarOpen((value) => !value)}
          >
            <ListFilter size={16} />
          </button>
        </WorkspaceTooltip>
        <button type="button" className="icon-button small" onClick={onClose} aria-label="Close search"><X size={16} /></button>
      </div>
      {filterBarOpen && (
        <div className="search-filterbar">
          <button type="button" className={titleOnly ? 'is-active' : ''} onClick={() => setTitleOnly((value) => !value)}><ALargeSmall size={13} />Title only</button>
          <WorkspacePopover
            open={inOpen} onOpenChange={setInOpen} className="search-filter-popover" role="menu" ariaLabel="Filter by location"
            trigger={<button type="button" className={inFilter ? 'is-active' : ''} aria-expanded={inOpen}>In <ChevronDown size={12} /></button>}
          >
            <button type="button" role="menuitem" onClick={() => { setInFilter(''); setInOpen(false); }}>All locations</button>
            {unlockedGroups.map((group) => <button type="button" role="menuitem" key={group.id} onClick={() => { setInFilter(`group:${group.id}`); setInOpen(false); }}>{group.name}</button>)}
            <div className="search-filter-heading">Pages</div>
            {pages.filter((page) => !page.trashedAt && !page.hiddenInTree && !getLockedSectionForPage(page.id, pages, groups, unlockedMap)).slice(0, 20).map((page) => (
              <button type="button" role="menuitem" key={page.id} onClick={() => { setInFilter(`page:${page.id}`); setInOpen(false); }}><PageIcon name={page.icon} size={13} />{page.title || 'Untitled'}</button>
            ))}
          </WorkspacePopover>
          <WorkspacePopover
            open={filterOpen} onOpenChange={setFilterOpen} className="search-filter-popover" role="menu" ariaLabel="More filters"
            trigger={<button type="button" className={dateFilter !== 'any' || kindFilter !== 'all' || favoritesOnly ? 'is-active' : ''} aria-expanded={filterOpen}><Plus size={13} />Filter</button>}
          >
            <div className="search-filter-heading">Date edited</div>
            {(['any', 'today', 'week', 'month'] as const).map((value) => (
              <button type="button" role="menuitem" key={value} className={dateFilter === value ? 'is-active' : ''} onClick={() => { setDateFilter(value); setFilterOpen(false); }}>{value === 'any' ? 'Any time' : value === 'today' ? 'Today' : value === 'week' ? 'Past week' : 'Past month'}</button>
            ))}
            <div className="search-filter-heading">Kind</div>
            {(['all', 'pages', 'databases'] as const).map((value) => (
              <button type="button" role="menuitem" key={value} className={kindFilter === value ? 'is-active' : ''} onClick={() => { setKindFilter(value); setFilterOpen(false); }}>{value === 'all' ? 'All' : value === 'pages' ? 'Pages' : 'Databases'}</button>
            ))}
            <button type="button" role="menuitemcheckbox" aria-checked={favoritesOnly} className={favoritesOnly ? 'is-active' : ''} onClick={() => setFavoritesOnly((value) => !value)}><Star size={13} />Favorites only</button>
          </WorkspacePopover>
        </div>
      )}
      <div className={`search-content ${previewOpen ? '' : 'is-compact'}`}>
        <div className="search-results" id="workspace-search-results" role="listbox" aria-label="Search results">
          {loading && <p className="search-hint">Searching…</p>}
          {!loading && flatEntries.length === 0 && <div className="search-hint"><Search size={23} /><strong>No results found</strong><span>Try a different title or keyword.</span></div>}
          {!loading && recencyGroups.map((group) => (
            <section className="search-group" key={group.label}>
              <h3>{group.label}</h3>
              {group.rows.map((entry) => {
                const path = entry.page ? parentPath(entry.page) : '';
                return (
                  <button
                    type="button" key={entry.key}
                    id={`workspace-search-result-${entry.key.replace(/[^a-zA-Z0-9_-]/g, '-')}`}
                    className={selectedKey === entry.key ? 'is-selected' : ''}
                    role="option"
                    aria-selected={selectedKey === entry.key}
                    onMouseMove={(event) => {
                      const previous = lastPointerRef.current;
                      if (previous && previous.x === event.clientX && previous.y === event.clientY) return;
                      lastPointerRef.current = { x: event.clientX, y: event.clientY };
                      if (selectedKey !== entry.key) setSelectedKey(entry.key);
                    }}
                    onClick={() => open(entry)}
                  >
                    <PageIcon name={entry.icon} size={18} />
                    <span>
                      <strong dir="auto">{entry.title}</strong>
                      <small dir="auto">{entry.snippet || (path ? `${sectionName(entry)} / ${path}` : sectionName(entry))}</small>
                    </span>
                    <ArrowUpRight size={14} />
                  </button>
                );
              })}
            </section>
          ))}
        </div>
        {previewOpen && (
          <aside className="search-preview" aria-label="Highlight preview">
            {selectedEntry && selectedLockedSection ? (
              <div className="search-preview-locked">
                <LockIcon />
                <strong dir="auto">{selectedEntry.title}</strong>
                <span>Locked in {selectedLockedSection.name}. Enter the section password to view or open.</span>
                <button type="button" className="secondary-button small" onClick={() => open()}>Unlock &amp; open</button>
              </div>
            ) : selectedEntry?.kind === 'page' && preview ? (
              <div className="search-preview-card">
                <div className="search-preview-float">
                  <WorkspaceTooltip label="Copy link" side="bottom">
                    <button type="button" aria-label="Copy link from preview" onClick={() => copyLink()}><LinkIcon /></button>
                  </WorkspaceTooltip>
                  <WorkspaceTooltip label="Open page" side="bottom">
                    <button type="button" aria-label="Open from preview" onClick={() => open()}><ArrowUpRight size={13} /></button>
                  </WorkspaceTooltip>
                </div>
                {preview.page.cover && (
                  <div className="search-preview-cover">
                    <PageCoverSurface cover={preview.page.cover} coverPosition={preview.page.coverPosition} />
                  </div>
                )}
                <div className={`search-preview-body${preview.page.cover ? ' has-cover' : ''}`}>
                  <span className="search-preview-icon"><PageIcon name={preview.page.icon || 'file-text'} size={34} /></span>
                  <div className="search-preview-crumb"><span>{sectionName(selectedEntry)}</span>{parentPath(preview.page) && <><span>/</span><span>{parentPath(preview.page)}</span></>}</div>
                  <h2 dir="auto">{preview.page.title || 'Untitled'}</h2>
                  <MiniBlocks detail={preview} />
                </div>
              </div>
            ) : selectedEntry?.kind === 'database' && databasePreview ? (
              <div className="search-preview-card">
                <div className="search-preview-float">
                  <WorkspaceTooltip label="Copy link" side="bottom">
                    <button type="button" aria-label="Copy link from preview" onClick={() => copyLink()}><LinkIcon /></button>
                  </WorkspaceTooltip>
                  <WorkspaceTooltip label="Open database" side="bottom">
                    <button type="button" aria-label="Open from preview" onClick={() => open()}><ArrowUpRight size={13} /></button>
                  </WorkspaceTooltip>
                </div>
                <div className="search-preview-body">
                  <span className="search-preview-icon"><PageIcon name={databasePreview.database.icon || 'table-2'} size={34} /></span>
                  <div className="search-preview-crumb"><span>Databases</span></div>
                  <h2 dir="auto">{databasePreview.database.name || 'Untitled database'}</h2>
                  {databasePreview.database.description && <p className="search-preview-description" dir="auto">{databasePreview.database.description}</p>}
                  <div className="mini-table" aria-hidden="true">
                    <div className="mini-table-head">{databasePreview.database.columns.slice(0, 4).map((column) => <span key={column.id}>{column.name}</span>)}</div>
                    {Array.from({ length: Math.min(4, Math.max(1, databasePreview.rows.length)) }, (_, index) => (
                      <div className="mini-table-row" key={index}>{databasePreview.database.columns.slice(0, 4).map((column) => <span key={column.id} />)}</div>
                    ))}
                  </div>
                </div>
              </div>
            ) : <div className="search-preview-empty">Select a page to preview it.</div>}
          </aside>
        )}
      </div>
      <footer className="search-footer">
        <span><kbd>Ctrl</kbd><kbd>↵</kbd> Open in new tab</span>
        <span><kbd>Ctrl</kbd><kbd>L</kbd> Copy link</span>
        <span><kbd>↵</kbd> Open</span>
        <span><kbd>Esc</kbd> Close</span>
        <span className="search-footer-spacer" />
        <button type="button" className="search-sort-toggle" onClick={() => setSortMode((mode) => mode === 'best' ? 'lastEdited' : mode === 'lastEdited' ? 'created' : 'best')}><ArrowDownWideNarrow size={12} />{sortLabel}</button>
      </footer>
    </WorkspaceDialog>
  );
}

function LinkIcon(): React.ReactElement {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;
}

function LockIcon(): React.ReactElement {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
}

/** Crisp miniature of the page's real blocks for the search preview. */
function MiniBlocks({ detail }: { detail: PageDetail }): React.ReactElement {
  const visible = detail.blocks.filter((block) => block.content || ['divider', 'table'].includes(block.kind)).slice(0, 14);
  return (
    <div className="search-preview-blocks">
      {visible.map((block) => {
        const html = block.content ? sanitizeContent(block.content) : '';
        if (block.kind.startsWith('heading')) {
          return <div key={block.id} className={`mini-heading mini-heading-${block.kind.slice(-1)}`} dangerouslySetInnerHTML={{ __html: html }} />;
        }
        if (block.kind === 'divider') return <hr key={block.id} />;
        if (block.kind === 'callout') {
          return <div key={block.id} className="mini-callout"><span aria-hidden="true">{String(block.data.icon ?? '💡')}</span><div dangerouslySetInnerHTML={{ __html: html }} /></div>;
        }
        if (block.kind === 'checklist') {
          return <div key={block.id} className="mini-todo"><span aria-hidden="true">{block.checked ? '☑' : '☐'}</span><div dangerouslySetInnerHTML={{ __html: html }} /></div>;
        }
        if (block.kind === 'bulleted' || block.kind === 'numbered') {
          return <div key={block.id} className="mini-list"><span aria-hidden="true">{block.kind === 'bulleted' ? '•' : '1.'}</span><div dangerouslySetInnerHTML={{ __html: html }} /></div>;
        }
        if (block.kind === 'quote') return <blockquote key={block.id} dangerouslySetInnerHTML={{ __html: html }} />;
        if (block.kind === 'table') {
          const rows = Array.isArray(block.data.rows) ? block.data.rows as unknown[][] : [];
          return (
            <div key={block.id} className="mini-table" aria-hidden="true">
              {(rows.length ? rows : [['', ''], ['', '']]).slice(0, 4).map((row, index) => (
                <div key={index} className={index === 0 ? 'mini-table-head' : 'mini-table-row'}>
                  {(Array.isArray(row) ? row : []).slice(0, 5).map((cell, cellIndex) => <span key={cellIndex}>{String(cell ?? '')}</span>)}
                </div>
              ))}
            </div>
          );
        }
        return <p key={block.id} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
      {visible.length === 0 && <p className="search-preview-muted">This page is empty.</p>}
    </div>
  );
}

export function ShareDialog({
  detail, onClose, onError, onNotice,
}: {
  detail: PageDetail | null;
  onClose: () => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const copyText = async (): Promise<void> => {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(pageToMarkdown(detail));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onError('Could not copy the page. Try exporting it instead.');
    }
  };

  const backup = async (): Promise<void> => {
    setBackingUp(true);
    try {
      const result = await api.backup();
      await api.showBackup(result.path);
      onNotice('Local backup created.');
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setBackingUp(false);
    }
  };

  const exportPdf = async (): Promise<void> => {
    if (!detail) return;
    setExportingPdf(true);
    try {
      const path = await api.printPdf(pageToHtml(detail), safeFileName(detail.page.title));
      if (path) onNotice(`PDF exported to ${path}`);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <WorkspaceDialog
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      className="share-dialog"
      ariaLabel="Local export and help"
      title="Share & export"
    >
        <header className="share-header">
          <div><span className="share-symbol"><ArrowUpRight size={21} /></span><div><h2>Share & export</h2><p>Your work stays on this device.</p></div></div>
          <button type="button" className="icon-button small" onClick={onClose} aria-label="Close export dialog"><X size={17} /></button>
        </header>
        {detail && (
          <>
            <div className="share-page-summary"><PageIcon name={detail.page.icon} size={22} /><div><strong dir="auto">{detail.page.title}</strong><span>{detail.blocks.length} blocks · Private page</span></div></div>
            <div className="export-options">
              <button type="button" onClick={() => { downloadFile(`${safeFileName(detail.page.title)}.md`, pageToMarkdown(detail), 'text/markdown'); onNotice('Markdown file exported.'); }}><FileText size={21} /><span><strong>Markdown</strong><small>Clean, portable text</small></span><Download size={15} /></button>
              <button type="button" onClick={() => { downloadFile(`${safeFileName(detail.page.title)}.html`, pageToHtml(detail), 'text/html'); onNotice('HTML file exported.'); }}><Globe2 size={21} /><span><strong>HTML</strong><small>Formatted standalone page</small></span><Download size={15} /></button>
              <button type="button" onClick={() => void exportPdf()} disabled={exportingPdf}><FileText size={21} /><span><strong>{exportingPdf ? 'Exporting…' : 'PDF'}</strong><small>Print-ready page</small></span><Download size={15} /></button>
              <button type="button" onClick={() => { downloadFile(`${safeFileName(detail.page.title)}.json`, JSON.stringify(detail, null, 2), 'application/json'); onNotice('JSON file exported.'); }}><FileJson size={21} /><span><strong>JSON</strong><small>Complete page data</small></span><Download size={15} /></button>
              <button type="button" onClick={() => void copyText()}>{copied ? <Check size={21} /> : <Copy size={21} />}<span><strong>{copied ? 'Copied' : 'Copy text'}</strong><small>Paste into another app</small></span></button>
              <button type="button" onClick={() => void backup()} disabled={backingUp}><HardDrive size={21} /><span><strong>{backingUp ? 'Backing up…' : 'Back up vault'}</strong><small>Create a local snapshot</small></span><Download size={15} /></button>
            </div>
          </>
        )}
        <section className="local-share-note"><LockIcon /><p><strong>Local-first sharing</strong>There is no cloud account. Export a file or copy a page link to open it in this workspace.</p></section>
        <section className="share-help">
          <h3><HelpCircle size={16} />Quick help</h3>
          <div><span>New page</span><kbd>Ctrl N</kbd></div>
          <div><span>Search</span><kbd>Ctrl K</kbd></div>
          <div><span>Toggle sidebar</span><kbd>Ctrl \</kbd></div>
          <div><span>Block commands</span><kbd>/</kbd></div>
          <div><span>Bold · Italic · Underline</span><span><kbd>Ctrl B</kbd><kbd>Ctrl I</kbd><kbd>Ctrl U</kbd></span></div>
        </section>
    </WorkspaceDialog>
  );
}

export function PageListView({
  kind, pages, isPageLocked, onOpenPage, onRestore, onDelete, onEmptyTrash, onClose,
}: {
  kind: 'favorites' | 'trash';
  isPageLocked?: (pageId: string) => boolean;
  pages: PageRecord[];
  onOpenPage: (id: string) => void;
  onRestore: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onEmptyTrash: () => Promise<number>;
  onClose: () => void;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PageRecord[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PageDetail | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const roots = useMemo(() => {
    const visible = pages.filter((page) => !isPageLocked?.(page.id));
    if (kind !== 'trash') return visible;
    const trashedIds = new Set(visible.map((page) => page.id));
    return visible.filter((page) => !page.parentId || !trashedIds.has(page.parentId));
  }, [isPageLocked, kind, pages]);
  const rows = searchResults ?? roots;

  useEffect(() => {
    if (kind !== 'trash') { setSearchResults(null); return; }
    if (!query.trim()) { setSearchResults(null); return; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void api.search(query, 50, true).then((results) => {
        if (!cancelled) setSearchResults(results.map((result) => result.page).filter((page) => !isPageLocked?.(page.id)));
      }).catch(() => { if (!cancelled) setSearchResults([]); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [isPageLocked, kind, query, pages]);

  useEffect(() => {
    setSelectedId((current) => current && rows.some((page) => page.id === current) ? current : rows[0]?.id ?? null);
  }, [rows]);

  useEffect(() => {
    if (kind !== 'trash' || !selectedId) { setPreview(null); return; }
    let cancelled = false;
    void api.pages.get(selectedId, true).then((detail) => { if (!cancelled) setPreview(detail); })
      .catch(() => { if (!cancelled) setPreview(null); });
    return () => { cancelled = true; };
  }, [kind, selectedId]);

  if (kind === 'favorites') {
    return (
      <section className="list-view" aria-label="Favorite pages">
        <header className="view-header"><span className="view-large-icon">⭐</span><h1>Favorites</h1><p>Pages you want to keep close.</p></header>
        {pages.length === 0 ? (
          <div className="empty-state"><span className="empty-state-icon"><Star size={27} /></span><h2>No favorites yet</h2><p>Use the star in the top bar to add a page.</p></div>
        ) : (
          <div className="page-list">{pages.map((page) => (
            <div key={page.id} className="page-list-row"><button type="button" className="page-list-open" onClick={() => onOpenPage(page.id)}><PageIcon name={page.icon} size={20} /><span dir="auto">{page.title || 'Untitled'}</span><small>{new Date(page.updatedAt).toLocaleDateString()}</small></button></div>
          ))}</div>
        )}
        <button type="button" className="link-button back-link" onClick={onClose}><ArrowLeft size={14} />Back</button>
      </section>
    );
  }

  return (
    <section className="list-view trash-view">
      <header className="view-header"><span className="view-large-icon">🗑️</span><h1>Trash</h1><p>Deleted pages can be restored with their subpages.</p></header>
      <div className="trash-toolbar">
        <label className="trash-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages in Trash" aria-label="Search pages in Trash" />{query && <button type="button" aria-label="Clear Trash search" onClick={() => setQuery('')}><X size={14} /></button>}</label>
        <button type="button" className="secondary-button" disabled={roots.length === 0} onClick={() => confirmEmpty ? void onEmptyTrash().then(() => setConfirmEmpty(false)) : setConfirmEmpty(true)}>{confirmEmpty ? 'Confirm empty Trash' : 'Empty Trash'}</button>
      </div>
      {rows.length === 0 ? (
        <div className="empty-state"><span className="empty-state-icon"><Trash2 size={27} /></span><h2>{query ? 'No matching pages' : 'Trash is empty'}</h2><p>{query ? 'Try a different title or keyword.' : 'Pages you delete will appear here.'}</p></div>
      ) : (
        <div className="trash-layout">
          <div className="trash-list" role="listbox" aria-label="Trashed pages">
            {rows.map((page) => (
              <div key={page.id} className={`trash-row ${selectedId === page.id ? 'is-selected' : ''}`} role="option" aria-selected={selectedId === page.id} onMouseEnter={() => setSelectedId(page.id)} onClick={() => setSelectedId(page.id)}>
                <PageIcon name={page.icon} size={20} /><span dir="auto">{page.title || 'Untitled'}</span>
                <button type="button" className="secondary-button" onClick={(event) => { event.stopPropagation(); void onRestore(page.id); }}>Restore</button>
                <button type="button" className="danger-button" onClick={(event) => { event.stopPropagation(); if (confirmId === page.id) void onDelete(page.id).then(() => setConfirmId(null)); else setConfirmId(page.id); }}>{confirmId === page.id ? 'Confirm' : 'Delete'}</button>
              </div>
            ))}
          </div>
          <aside className="trash-preview" aria-label="Trashed page preview">
            {preview ? (
              <>
                <div className="trash-preview-banner">This page is in Trash. Restore it to edit.</div>
                <div className="trash-preview-body"><PageIcon name={preview.page.icon} size={42} /><h2 dir="auto">{preview.page.title || 'Untitled'}</h2><p>Deleted {new Date(preview.page.trashedAt ?? preview.page.updatedAt).toLocaleString()}</p></div>
                <div className="trash-preview-content">{preview.blocks.map((block) => (
                  <div key={block.id} className={`trash-preview-block block-${block.kind}`}>
                    {block.content ? <div dangerouslySetInnerHTML={{ __html: block.content }} /> : <span>{String(block.data.expression ?? block.data.title ?? block.data.url ?? block.data.name ?? '')}</span>}
                  </div>
                ))}</div>
              </>
            ) : <div className="empty-state">Select a page to preview it.</div>}
          </aside>
        </div>
      )}
      <footer className="trash-footer">Once a page has been in Trash for 30 days, it can be permanently deleted.</footer>
      <button type="button" className="link-button back-link" onClick={onClose}><ArrowLeft size={14} />Back</button>
    </section>
  );
}
