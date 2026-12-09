import { useEffect, useMemo, useRef, useState } from 'react';
import type { BlockNoteEditor } from '@blocknote/core';
import { activeHeadingAt, collectOutlineHeadings, type OutlineDocumentBlock } from './outline.js';

/**
 * Notion's floating right-edge page outline: one tick per heading (width by
 * depth), the active heading highlighted while scrolling, and a hover popover
 * that lists every heading and jumps to it.
 */

const MIN_EDITOR_WIDTH = 820;

export function PageOutlineRail({ editor }: { editor: BlockNoteEditor<any, any, any> }): React.ReactElement | null {
  const [docBlocks, setDocBlocks] = useState(() => editor.document as OutlineDocumentBlock[]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [wideEnough, setWideEnough] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 960);
  const [edgeOffset, setEdgeOffset] = useState(18);
  const railRef = useRef<HTMLDivElement>(null);

  useEffect(() => editor.onChange(() => setDocBlocks(editor.document as never)), [editor]);

  const headings = useMemo(() => collectOutlineHeadings(docBlocks), [docBlocks]);

  // Pin to the far right edge of .editor-page (outside the centered text column)
  // so the ticks never overlap right-aligned Arabic/RTL text or long LTR lines.
  // Hide on narrow viewports and inside peeks.
  useEffect(() => {
    const scrollHost = railRef.current?.closest<HTMLElement>('.editor-page') ?? railRef.current?.parentElement;
    if (!scrollHost) return;
    const measure = (): void => {
      const inPeek = Boolean(railRef.current?.closest('.peek-pane, .peek-modal, [role="dialog"]'));
      const rect = scrollHost.getBoundingClientRect();
      setWideEnough(!inPeek && window.innerWidth >= 960 && rect.width >= MIN_EDITOR_WIDTH);
      const isRtl = document.documentElement.dir === 'rtl';
      const offset = isRtl ? rect.left + 16 : window.innerWidth - rect.right + 16;
      setEdgeOffset(Math.max(16, Math.round(offset)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scrollHost);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  // Track scroll position of every scroll container (main pane, peek content).
  useEffect(() => {
    if (headings.length === 0 || !wideEnough) return;
    const update = (): void => {
      const positions = new Map<string, number>();
      for (const heading of headings) {
        const element = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(heading.id)}"]`);
        if (element) positions.set(heading.id, element.getBoundingClientRect().top);
      }
      setActiveId(activeHeadingAt(headings, positions));
    };
    update();
    document.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => { document.removeEventListener('scroll', update, true); window.removeEventListener('resize', update); };
  }, [headings, wideEnough]);

  // Reset hover state when the page changes.
  useEffect(() => { setOpen(false); }, [editor]);

  // The rail stays mounted (just hidden) so the ResizeObserver always has a
  // host to measure; otherwise a narrow peek could never grow back.
  const visible = headings.length > 0 && wideEnough;

  const jump = (id: string): void => {
    const element = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    element.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true });
    setActiveId(id);
    setOpen(false);
  };

  const isRtlUi = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  return (
    <div
      ref={railRef}
      className={`page-outline-rail${visible ? '' : ' is-hidden'}`}
      style={isRtlUi ? { left: `${edgeOffset}px`, right: 'auto' } : { right: `${edgeOffset}px`, left: 'auto' }}
      data-testid="page-outline-rail"
      aria-hidden={visible ? undefined : true}
    >
      <div
        className="page-outline-anchor"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <div className="page-outline-ticks" role="navigation" aria-label="Page outline">
          {visible && headings.map((heading) => (
            <button
              key={heading.id}
              type="button"
              className={`page-outline-tick level-${heading.level}${activeId === heading.id ? ' is-active' : ''}`}
              aria-label={`Jump to ${heading.text}`}
              aria-current={activeId === heading.id ? 'location' : undefined}
              onClick={() => jump(heading.id)}
            />
          ))}
        </div>
        {visible && open && (
          <div className="page-outline-popover" role="menu" aria-label="Page headings">
            <div className="page-outline-popover-title">On this page</div>
            {headings.map((heading) => (
              <button
                key={heading.id}
                type="button"
                role="menuitem"
                dir="auto"
                className={`page-outline-heading level-${heading.level}${activeId === heading.id ? ' is-active' : ''}`}
                onClick={() => jump(heading.id)}
              >
                {heading.text}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
