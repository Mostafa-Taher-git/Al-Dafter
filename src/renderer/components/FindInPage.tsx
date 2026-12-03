import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';

// A→Z "Find in page" (help/search#search-in-a-page): open the page and use
// cmd/ctrl + F; type a query into the window that appears. Matches are painted
// with the CSS Custom Highlight API (no DOM mutation) and the current match is
// scrolled into view.

const FIND_HIGHLIGHT = 'al-dafter-find';
const FIND_CURRENT = 'al-dafter-find-current';

interface HighlightHost {
  highlights?: Map<string, unknown>;
}
interface HighlightCtor {
  new (...ranges: Range[]): unknown;
}

function clearHighlights(): void {
  const host = CSS as unknown as HighlightHost;
  host.highlights?.delete(FIND_HIGHLIGHT);
  host.highlights?.delete(FIND_CURRENT);
}

function paintHighlights(ranges: Range[], current: number): void {
  const host = CSS as unknown as HighlightHost;
  const ctor = (window as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (!host.highlights || !ctor) return;
  host.highlights.set(FIND_HIGHLIGHT, new ctor(...ranges));
  if (ranges[current]) host.highlights.set(FIND_CURRENT, new ctor(ranges[current]));
}

function collectMatches(root: HTMLElement, query: string): Range[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const element = node.parentElement;
      if (!element) return NodeFilter.FILTER_REJECT;
      if (element.closest('.find-bar, .format-toolbar, .date-cell-popover, .database-popover, script, style, [role="dialog"]')) {
        return NodeFilter.FILTER_REJECT;
      }
      const text = node.nodeValue ?? '';
      return text.toLowerCase().includes(needle) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  let node = walker.nextNode();
  while (node) {
    const text = node.nodeValue ?? '';
    const lower = text.toLowerCase();
    let from = lower.indexOf(needle);
    while (from >= 0) {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + query.length);
      ranges.push(range);
      from = lower.indexOf(needle, from + needle.length);
    }
    node = walker.nextNode();
  }
  return ranges;
}

function scrollRangeIntoView(range: Range): void {
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
  if (rect.top >= 96 && rect.bottom <= window.innerHeight - 16) return;
  range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function FindInPageBar({ rootSelector = '.editor-page' }: { rootSelector?: string }): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const rangesRef = useRef<Range[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // cmd/ctrl + F opens the find window (only when the page is on screen).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.shiftKey || event.altKey || event.key.toLowerCase() !== 'f') return;
      if (!document.querySelector(rootSelector)) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [rootSelector]);

  // (Re)collect matches whenever the window or query changes.
  useEffect(() => {
    if (!open) {
      rangesRef.current = [];
      clearHighlights();
      setCount(0);
      setIndex(0);
      return;
    }
    const root = document.querySelector<HTMLElement>(rootSelector);
    if (!root) return;
    const ranges = collectMatches(root, query);
    rangesRef.current = ranges;
    setCount(ranges.length);
    setIndex(0);
    if (ranges.length > 0) {
      paintHighlights(ranges, 0);
      scrollRangeIntoView(ranges[0]!);
    } else {
      clearHighlights();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, rootSelector]);

  useEffect(() => {
    if (open) inputRef.current?.select();
  }, [open]);

  const close = (): void => {
    setOpen(false);
    setQuery('');
    clearHighlights();
  };

  const step = (delta: number): void => {
    const total = rangesRef.current.length;
    if (total === 0) return;
    const next = ((index + delta) % total + total) % total;
    setIndex(next);
    paintHighlights(rangesRef.current, next);
    scrollRangeIntoView(rangesRef.current[next]!);
  };

  if (!open) return null;
  return (
    <div className="find-bar" role="search" aria-label="Find in page">
      <input
        ref={inputRef}
        aria-label="Find in page"
        placeholder="Find in page…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); close(); }
          else if (event.key === 'Enter') { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
        }}
      />
      <span className="find-count" aria-live="polite">{query ? `${count > 0 ? index + 1 : 0}/${count}` : ''}</span>
      <button type="button" aria-label="Previous match" disabled={count === 0} onClick={() => step(-1)}><ChevronUp size={14} /></button>
      <button type="button" aria-label="Next match" disabled={count === 0} onClick={() => step(1)}><ChevronDown size={14} /></button>
      <button type="button" aria-label="Close find" onClick={close}><X size={14} /></button>
    </div>
  );
}
