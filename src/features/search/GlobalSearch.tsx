import { api, errorMessage } from '@/lib/api';
import { formatDate, typeLabel } from '@/lib/format';
import { BookmarkIcon, CloseIcon, SearchIcon } from '@/lib/icons';
import type { SearchHit } from '@/lib/types';
import { useEffect, useRef, useState } from 'react';

const FACETS = [
  { id: '', label: 'All' }, { id: 'note', label: 'Notes' }, { id: 'task', label: 'Tasks' },
  { id: 'project', label: 'Projects' }, { id: 'resource', label: 'Resources' },
  { id: 'bookmark', label: 'Research' },
] as const;

interface GlobalSearchProps {
  onClose: () => void;
  onOpenObject: (id: string) => void;
  onPeek?: (id: string) => void;
}

export function GlobalSearch({ onClose, onOpenObject, onPeek }: GlobalSearchProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [facet, setFacet] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void api.search.query(query, facet || null, 50)
        .then((rows) => { if (!cancelled) { setHits(rows); setActive(0); setError(null); } })
        .catch((cause) => { if (!cancelled) setError(errorMessage(cause)); })
        .finally(() => { if (!cancelled) setBusy(false); });
    }, 140);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, facet]);

  const open = (id: string): void => { onOpenObject(id); onClose(); };
  const toggle = (id: string): void => setSelected((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const bulk = async (kind: 'archive' | 'trash' | 'tag'): Promise<void> => {
    if (selected.size === 0) { setNotice('Select results first.'); return; }
    if (kind === 'trash' && !window.confirm(`Move ${selected.size} object(s) to Trash?`)) return;
    try {
      for (const id of selected) {
        if (kind === 'archive') await api.objects.archive(id);
        if (kind === 'trash') await api.objects.trash(id);
        if (kind === 'tag') {
          const tag = (await api.tags.list()).find((t) => t.name === 'search-batch')
            ?? await api.tags.create('search-batch', '#C99738', null);
          await api.tags.attachObject(id, tag.id);
        }
      }
      setNotice(`${selected.size} object(s) updated.`);
      setSelected(new Set());
      setHits(await api.search.query(query, facet || null, 50));
    } catch (cause) { setError(errorMessage(cause)); }
  };

  const saveSearch = async (): Promise<void> => {
    const name = window.prompt('Saved search name', query.trim() || 'All objects');
    if (!name) return;
    try {
      await api.system.setSetting(`saved_search_${name}`, JSON.stringify({ query, facet }));
      setNotice(`Saved search “${name}”.`);
    } catch (cause) { setError(errorMessage(cause)); }
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setActive((n) => Math.min(n + 1, hits.length - 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((n) => Math.max(n - 1, 0)); }
    else if (event.key === 'Enter' && hits[active] && selected.size === 0) { event.preventDefault(); open(hits[active].object.id); }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="search-modal" role="dialog" aria-modal="true" aria-label="Advanced search center"
        onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="search-input-row">
          <SearchIcon size={20} />
          <input ref={inputRef} className="search-input" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes, tasks, files…" dir="auto" aria-label="Search query" />
          <button type="button" className="button" onClick={() => void saveSearch()} title="Save this search">
            <BookmarkIcon size={14} /> Save search
          </button>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close search"><CloseIcon /></button>
        </div>

        <div className="search-facets" role="tablist">
          {FACETS.map((f) => (
            <button key={f.id} type="button" role="tab" aria-selected={facet === f.id}
              className={facet === f.id ? 'filter-tab is-active' : 'filter-tab'} onClick={() => setFacet(f.id)}>
              {f.label}
            </button>
          ))}
        </div>

        {(error || notice) && <div className={error ? 'search-error' : 'search-notice'}>{error ?? notice}</div>}

        <div className="search-bulk">
          <span className="muted small">{selected.size} selected</span>
          <button type="button" className="button" disabled={!selected.size} onClick={() => void bulk('tag')}>Add tag</button>
          <button type="button" className="button" disabled={!selected.size} onClick={() => void bulk('archive')}>Archive</button>
          <button type="button" className="button danger" disabled={!selected.size} onClick={() => void bulk('trash')}>Move to Trash</button>
        </div>

        <div className="search-results" role="listbox">
          {busy && <div className="search-hint">Searching local index…</div>}
          {!busy && hits.length === 0 && <div className="search-hint">{query.trim() ? 'No matches found.' : 'Type to search all of your objects.'}</div>}
          {hits.map((hit, index) => (
            <div key={hit.object.id} className={index === active ? 'search-result is-active' : 'search-result'} role="option" aria-selected={index === active}
              onMouseEnter={() => setActive(index)}>
              <input type="checkbox" checked={selected.has(hit.object.id)} onChange={() => toggle(hit.object.id)} aria-label="Select result" />
              <button type="button" className="search-result-open" onClick={() => open(hit.object.id)}>
                <span className={`type-badge type-${hit.object.typeName}`}>{typeLabel(hit.object.typeName)}</span>
                <span className="search-result-main">
                  <span className="search-result-title" dir="auto">{hit.object.title || 'Untitled'}</span>
                  <span className="search-result-snippet" dir="auto">{hit.snippet}</span>
                </span>
                <span className="search-result-meta">{hit.homeSpaceName ?? '—'} · {formatDate(hit.object.updatedAt)}</span>
              </button>
              <button type="button" className="link-button" onClick={() => { onPeek?.(hit.object.id); }}>Side peek</button>
            </div>
          ))}
        </div>
        <div className="search-footer"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>↵</kbd> open</span><span><kbd>esc</kbd> close</span></div>
      </div>
    </div>
  );
}
