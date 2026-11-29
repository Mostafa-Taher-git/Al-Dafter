import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, FolderOpen, Search, X } from 'lucide-react';
import type { PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';

interface Props {
  page: PageRecord;
  pages: PageRecord[];
  onClose: () => void;
  onMove: (parentId: string | null) => Promise<void>;
  onError: (message: string) => void;
}

function pageDepth(page: PageRecord, byId: Map<string, PageRecord>): number {
  let depth = 0;
  let current = page;
  const visited = new Set<string>();
  while (current.parentId && !visited.has(current.id)) {
    visited.add(current.id);
    const parent = byId.get(current.parentId);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return depth;
}

export function MovePageDialog({ page, pages, onClose, onMove, onError }: Props): React.ReactElement {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(page.parentId);
  const [moving, setMoving] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(pages.map((item) => [item.id, item])), [pages]);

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

  const choices = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return pages
      .filter((item) => !excluded.has(item.id))
      .filter((item) => !normalized || item.title.toLowerCase().includes(normalized))
      .sort((first, second) => pageDepth(first, byId) - pageDepth(second, byId)
        || first.position - second.position
        || first.title.localeCompare(second.title));
  }, [byId, excluded, pages, query]);

  useEffect(() => {
    searchRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const move = async (): Promise<void> => {
    if (moving || selected === page.parentId) return;
    setMoving(true);
    try {
      await onMove(selected);
      onClose();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setMoving(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !moving) onClose(); }}>
      <div ref={dialogRef} className="move-page-dialog" role="dialog" aria-modal="true" aria-labelledby="move-page-title">
        <header className="move-page-header">
          <div><h2 id="move-page-title">Move to</h2><p>Choose where this page should live.</p></div>
          <button type="button" className="icon-button small" onClick={onClose} aria-label="Close move dialog" disabled={moving}><X size={17} /></button>
        </header>
        <div className="move-page-search"><Search size={15} /><input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages" aria-label="Search move destinations" /></div>
        <div className="move-page-current"><PageIcon name={page.icon} size={17} /><span dir="auto">{page.title || 'Untitled'}</span></div>
        <div className="move-page-list" role="listbox" aria-label="Page destinations">
          <button type="button" role="option" aria-selected={selected === null} className={selected === null ? 'is-selected' : ''} onClick={() => setSelected(null)}>
            <FolderOpen size={17} /><span>Private</span>{selected === null && <span className="move-selected-mark">Current</span>}
          </button>
          {choices.map((item) => (
            <button
              type="button" role="option" key={item.id} aria-selected={selected === item.id}
              className={selected === item.id ? 'is-selected' : ''}
              style={{ paddingInlineStart: 10 + pageDepth(item, byId) * 18 }}
              onClick={() => setSelected(item.id)}
            >
              <ChevronRight size={12} className="move-page-chevron" />
              <PageIcon name={item.icon} size={17} />
              <span dir="auto">{item.title || 'Untitled'}</span>
              {item.id === page.parentId && <small>Current</small>}
            </button>
          ))}
          {choices.length === 0 && query.trim() && <p className="move-page-empty">No matching pages.</p>}
        </div>
        <footer className="move-page-footer">
          <span>{selected === null ? 'Private' : choices.find((item) => item.id === selected)?.title || 'Selected page'}</span>
          <div><button type="button" className="secondary-button" onClick={onClose} disabled={moving}>Cancel</button><button type="button" className="primary-button" onClick={() => void move()} disabled={moving || selected === page.parentId}>{moving ? 'Moving…' : 'Move'}</button></div>
        </footer>
      </div>
    </div>
  );
}
