import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowUpRight, Check, ChevronDown, Copy, Download, FileJson,
  FilePlus2, FileText, Filter, HardDrive, HelpCircle, Home, ListFilter,
  Plus, Search, Star, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import type { BlockRecord, PageDetail, PageRecord, SearchResult } from '../../shared/types.js';
import { coverUrl, PageIcon } from './PageIcon';

function stripHtml(html: string): string {
  return new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() ?? '';
}

export function pageToMarkdown(detail: PageDetail): string {
  const lines = [`# ${detail.page.title}`, ''];
  for (const block of detail.blocks) {
    const text = stripHtml(block.content);
    if (block.kind === 'divider') lines.push('---', '');
    else if (block.kind === 'heading1') lines.push(`# ${text}`, '');
    else if (block.kind === 'heading2') lines.push(`## ${text}`, '');
    else if (block.kind === 'heading3') lines.push(`### ${text}`, '');
    else if (block.kind === 'bulleted') lines.push(`- ${text}`);
    else if (block.kind === 'numbered') lines.push(`1. ${text}`);
    else if (block.kind === 'checklist') lines.push(`- [${block.checked ? 'x' : ' '}] ${text}`);
    else if (block.kind === 'quote') lines.push(`> ${text}`, '');
    else if (block.kind === 'code') lines.push('```', text, '```', '');
    else if (block.kind === 'callout') lines.push(`> 💡 ${text}`, '');
    else if (text) {
      const document = new DOMParser().parseFromString(block.content, 'text/html');
      const link = document.querySelector('a')?.getAttribute('href');
      lines.push(block.kind === 'bookmark' || block.kind === 'video' || block.kind === 'file'
        ? `[${text}](${link ?? ''})` : text, '');
    }
  }
  if (detail.children.length) {
    lines.push('## Subpages', '');
    for (const child of detail.children) lines.push(`- ${child.title}`);
  }
  return lines.join('\n').trim();
}

function downloadFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileName(title: string): string {
  return (title.trim() || 'Untitled').replace(/[<>:"/\\|?*]/g, '-').slice(0, 80);
}

export function SearchDialog({
  profileName, onClose, onOpenPage,
}: {
  profileName: string;
  onClose: () => void;
  onOpenPage: (id: string) => void;
}): React.ReactElement {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [titleOnly, setTitleOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void api.search(query, 30)
        .then((rows) => {
          if (cancelled) return;
          const filtered = rows.filter((row) => (!titleOnly || row.page.title.toLowerCase().includes(query.toLowerCase())) && (!favoritesOnly || row.page.favorite));
          setResults(filtered);
          setSelectedId((current) => current && filtered.some((row) => row.page.id === current) ? current : filtered[0]?.page.id ?? null);
        })
        .catch(() => { if (!cancelled) { setResults([]); setSelectedId(null); } })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, titleOnly, favoritesOnly]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedId((current) => {
          const index = results.findIndex((result) => result.page.id === current);
          const next = index + (event.key === 'ArrowDown' ? 1 : -1);
          return results[(next + results.length) % results.length]?.page.id ?? null;
        });
      }
      if (event.key === 'Enter' && selectedId) {
        event.preventDefault(); onOpenPage(selectedId); onClose();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose, onOpenPage, results, selectedId]);

  const selected = results.find((result) => result.page.id === selectedId) ?? null;
  const today = useMemo(() => new Date().toDateString(), []);
  const groups = useMemo(() => {
    const recent: SearchResult[] = [];
    const earlier: SearchResult[] = [];
    for (const result of results) {
      (new Date(result.page.updatedAt).toDateString() === today ? recent : earlier).push(result);
    }
    return [{ label: 'Today', rows: recent }, { label: 'Previous 30 days', rows: earlier }];
  }, [results, today]);

  return (
    <div className="modal-backdrop search-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="search-dialog" role="dialog" aria-modal="true" aria-label="Search workspace">
        <div className="search-input-wrap">
          <Search size={19} />
          <input
            ref={inputRef}
            id="workspace-search-input"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search pages…"
            aria-label="Search pages"
            aria-autocomplete="list"
            aria-controls="workspace-search-results"
            aria-activedescendant={selectedId ? `workspace-search-result-${selectedId}` : undefined}
          />
          <button type="button" className="icon-button small" onClick={onClose} aria-label="Close search"><X size={16} /></button>
        </div>
        <div className="search-filterbar">
          <button type="button" className={titleOnly ? 'is-active' : ''} onClick={() => setTitleOnly((value) => !value)}>Title only</button>
          <span className="search-filter-static">Created by <strong>{profileName}</strong></span>
          <span className="search-filter-static">In <strong>Private</strong></span>
          <div className="search-filter-wrap">
            <button type="button" className={favoritesOnly ? 'is-active' : ''} onClick={() => setFilterOpen((open) => !open)}><Plus size={13} />Filter</button>
            {filterOpen && (
              <div className="search-filter-popover">
                <button type="button" onClick={() => { setFavoritesOnly((value) => !value); setFilterOpen(false); }}><Star size={14} />{favoritesOnly ? 'Show all pages' : 'Favorites only'}</button>
              </div>
            )}
          </div>
        </div>
        <div className="search-content">
          <div className="search-results" id="workspace-search-results" role="listbox" aria-label="Search results">
            {loading && <p className="search-hint">Searching…</p>}
            {!loading && results.length === 0 && <div className="search-hint"><Search size={23} /><strong>No results found</strong><span>Try a different title or keyword.</span></div>}
            {!loading && groups.map((group) => group.rows.length > 0 && (
              <section className="search-group" key={group.label}>
                <h3>{group.label}</h3>
                {group.rows.map((result) => (
                  <button
                    type="button" key={result.page.id} id={`workspace-search-result-${result.page.id}`}
                    className={selectedId === result.page.id ? 'is-selected' : ''}
                    role="option"
                    aria-selected={selectedId === result.page.id}
                    onMouseEnter={() => setSelectedId(result.page.id)} onClick={() => { onOpenPage(result.page.id); onClose(); }}
                  >
                    <PageIcon name={result.page.icon} size={18} />
                    <span><strong dir="auto">{result.page.title}</strong><small dir="auto">{result.snippet}</small></span>
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </section>
            ))}
          </div>
          <aside className="search-preview">
            {selected ? (
              <>
                {selected.page.cover && <div className="search-preview-cover"><img src={coverUrl(selected.page.cover)} alt="" /></div>}
                <div className="search-preview-body">
                  <PageIcon name={selected.page.icon} size={42} />
                  <h2 dir="auto">{selected.page.title}</h2>
                  <div className="preview-meta"><span className="profile-avatar tiny">{profileName.charAt(0).toUpperCase()}</span><span dir="auto">{profileName}</span><span>·</span><span>{new Date(selected.page.updatedAt).toLocaleDateString()}</span></div>
                  <p dir="auto">{selected.snippet}</p>
                  <span className="preview-private"><LockIcon />Private</span>
                </div>
              </>
            ) : <div className="search-preview-empty">Select a page to preview it.</div>}
          </aside>
        </div>
        <footer className="search-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> to navigate</span>
          <span><kbd>↵</kbd> to open</span>
          <span><kbd>Esc</kbd> to close</span>
          <span className="search-footer-spacer" />
          <span><kbd>Ctrl</kbd><kbd>K</kbd> Command search</span>
        </footer>
      </div>
    </div>
  );
}

function LockIcon(): React.ReactElement {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>;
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

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="share-dialog" role="dialog" aria-modal="true" aria-label="Local export and help">
        <header className="share-header">
          <div><span className="share-symbol"><ArrowUpRight size={21} /></span><div><h2>Share & export</h2><p>Your work stays on this device.</p></div></div>
          <button type="button" className="icon-button small" onClick={onClose} aria-label="Close export dialog"><X size={17} /></button>
        </header>
        {detail && (
          <>
            <div className="share-page-summary"><PageIcon name={detail.page.icon} size={22} /><div><strong dir="auto">{detail.page.title}</strong><span>{detail.blocks.length} blocks · Private page</span></div></div>
            <div className="export-options">
              <button type="button" onClick={() => { downloadFile(`${safeFileName(detail.page.title)}.md`, pageToMarkdown(detail), 'text/markdown'); onNotice('Markdown file exported.'); }}><FileText size={21} /><span><strong>Markdown</strong><small>Clean, portable text</small></span><Download size={15} /></button>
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
      </div>
    </div>
  );
}

export function PageListView({
  kind, pages, onOpenPage, onRestore, onClose,
}: {
  kind: 'favorites' | 'trash';
  pages: PageRecord[];
  onOpenPage: (id: string) => void;
  onRestore: (id: string) => Promise<void>;
  onClose: () => void;
}): React.ReactElement {
  const title = kind === 'favorites' ? 'Favorites' : 'Trash';
  const description = kind === 'favorites' ? 'Pages you want to keep close.' : 'Deleted pages can be restored with their subpages.';
  return (
    <section className="list-view">
      <header className="view-header"><span className="view-large-icon">{kind === 'favorites' ? '⭐' : '🗑️'}</span><h1>{title}</h1><p>{description}</p></header>
      {pages.length === 0 ? (
        <div className="empty-state"><span className="empty-state-icon">{kind === 'favorites' ? <Star size={27} /> : <Trash2 size={27} />}</span><h2>{kind === 'favorites' ? 'No favorites yet' : 'Trash is empty'}</h2><p>{kind === 'favorites' ? 'Use the star in the top bar to add a page.' : 'Pages you delete will appear here.'}</p></div>
      ) : (
        <div className="page-list">
          {pages.map((page) => (
            <div key={page.id} className="page-list-row">
              <button type="button" className="page-list-open" onClick={() => kind === 'favorites' ? onOpenPage(page.id) : undefined} disabled={kind === 'trash'}>
                <PageIcon name={page.icon} size={20} /><span dir="auto">{page.title || 'Untitled'}</span><small>{new Date(page.updatedAt).toLocaleDateString()}</small>
              </button>
              {kind === 'trash' && <button type="button" className="secondary-button" onClick={() => void onRestore(page.id)}>Restore</button>}
            </div>
          ))}
        </div>
      )}
      <button type="button" className="link-button back-link" onClick={onClose}><ArrowLeft size={14} />Back</button>
    </section>
  );
}

export function HomeView({
  pages, profileName, onOpenPage, onNewPage, onSearch,
}: {
  pages: PageRecord[];
  profileName: string;
  onOpenPage: (id: string) => void;
  onNewPage: () => void;
  onSearch: () => void;
}): React.ReactElement {
  const recent = useMemo(() => pages.slice().sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 8), [pages]);
  return (
    <section className="home-view">
      <header className="home-header"><span className="home-greeting-icon">👋</span><h1>Welcome back, <span dir="auto">{profileName}</span></h1><p>Pick up where you left off, or start with a blank page.</p></header>
      <div className="home-quick-actions">
        <button type="button" onClick={onNewPage}><span><FilePlus2 size={20} /></span><strong>New page</strong><small>Capture a fresh idea</small></button>
        <button type="button" onClick={onSearch}><span><Search size={20} /></span><strong>Search</strong><small>Find anything in your workspace</small></button>
      </div>
      <div className="home-section-heading"><h2>Recently visited</h2><button type="button" onClick={onSearch}>View all<ArrowUpRight size={13} /></button></div>
      {recent.length === 0 ? (
        <div className="empty-state"><Home size={28} /><h2>Your workspace is ready</h2><p>Create your first page to get started.</p><button type="button" className="primary-button" onClick={onNewPage}><Plus size={15} />New page</button></div>
      ) : (
        <div className="recent-pages-grid">
          {recent.map((page) => (
            <button type="button" className="recent-page-card" key={page.id} onClick={() => onOpenPage(page.id)}>
              {page.cover ? <div className="recent-page-cover"><img src={coverUrl(page.cover)} alt="" /></div> : <div className="recent-page-icon"><PageIcon name={page.icon} size={28} /></div>}
              <div><strong dir="auto">{page.title || 'Untitled'}</strong><span>{new Date(page.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
