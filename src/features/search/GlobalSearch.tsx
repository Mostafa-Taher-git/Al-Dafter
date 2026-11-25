import { api, errorMessage } from '@/lib/api';
import { formatDate, typeLabel } from '@/lib/format';
import { CloseIcon, SearchIcon } from '@/lib/icons';
import type { SearchHit } from '@/lib/types';
import { useEffect, useRef, useState } from 'react';

interface GlobalSearchProps {
  onClose: () => void;
  onOpenObject: (id: string) => void;
}

export function GlobalSearch({ onClose, onOpenObject }: GlobalSearchProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      void api.search
        .query(query, null, 40)
        .then((rows) => {
          if (!cancelled) {
            setHits(rows);
            setActive(0);
            setError(null);
          }
        })
        .catch((cause) => {
          if (!cancelled) setError(errorMessage(cause));
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const open = (id: string): void => {
    onOpenObject(id);
    onClose();
  };

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((n) => Math.min(n + 1, hits.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((n) => Math.max(n - 1, 0));
    } else if (event.key === 'Enter' && hits[active]) {
      event.preventDefault();
      open(hits[active].object.id);
    }
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div
        className="search-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Search everything"
        onMouseDown={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div className="search-input-row">
          <SearchIcon size={20} />
          <input
            ref={inputRef}
            className="search-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search notes, tasks, projects…"
            dir="auto"
            aria-label="Search query"
          />
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close search">
            <CloseIcon />
          </button>
        </div>
        {error && <div className="search-error">{error}</div>}
        <div className="search-results" role="listbox">
          {busy && <div className="search-hint">Searching…</div>}
          {!busy && hits.length === 0 && (
            <div className="search-hint">
              {query.trim() ? 'No matches found.' : 'Type to search all of your objects.'}
            </div>
          )}
          {hits.map((hit, index) => (
            <button
              key={hit.object.id}
              type="button"
              role="option"
              aria-selected={index === active}
              className={index === active ? 'search-result is-active' : 'search-result'}
              onMouseEnter={() => setActive(index)}
              onClick={() => open(hit.object.id)}
            >
              <span className={`type-badge type-${hit.object.typeName}`}>
                {typeLabel(hit.object.typeName)}
              </span>
              <span className="search-result-main">
                <span className="search-result-title" dir="auto">
                  {hit.object.title || 'Untitled'}
                </span>
                <span className="search-result-snippet" dir="auto">
                  {hit.snippet}
                </span>
              </span>
              <span className="search-result-meta">
                {hit.homeSpaceName ?? '—'} · {formatDate(hit.object.updatedAt)}
              </span>
            </button>
          ))}
        </div>
        <div className="search-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
