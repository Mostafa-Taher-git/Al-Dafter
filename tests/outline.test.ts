import { describe, expect, it } from 'vitest';
import { activeHeadingAt, collectOutlineHeadings, type OutlineDocumentBlock } from '../src/renderer/components/editor/outline.js';

const heading = (id: string, level: number, text: string, children: OutlineDocumentBlock[] = []): OutlineDocumentBlock => ({
  id, type: 'heading', props: { level }, content: [{ type: 'text', text }], children,
});

describe('page outline rail', () => {
  it('collects H1–H4 in reading order and skips empty or non-heading blocks', () => {
    const blocks: OutlineDocumentBlock[] = [
      heading('h1', 1, 'Overview'),
      { id: 'p1', type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
      heading('h2', 2, 'Details'),
      heading('empty', 3, '   '),
      heading('h3', 3, 'Nested', [heading('h4', 4, 'Deep child')]),
    ];
    expect(collectOutlineHeadings(blocks)).toEqual([
      { id: 'h1', level: 1, text: 'Overview' },
      { id: 'h2', level: 2, text: 'Details' },
      { id: 'h3', level: 3, text: 'Nested' },
      { id: 'h4', level: 4, text: 'Deep child' },
    ]);
  });

  it('clamps out-of-range heading levels to 1–4', () => {
    expect(collectOutlineHeadings([heading('over', 9, 'Big'), heading('under', 0, 'Small')])).toEqual([
      { id: 'over', level: 4, text: 'Big' },
      { id: 'under', level: 1, text: 'Small' },
    ]);
  });

  it('tracks the last heading above the reading line', () => {
    const headings = [
      { id: 'a', level: 1, text: 'A' },
      { id: 'b', level: 2, text: 'B' },
      { id: 'c', level: 2, text: 'C' },
    ];
    const positions = new Map([['a', -400], ['b', 80], ['c', 500]]);
    expect(activeHeadingAt(headings, positions, 160)).toBe('b');
    expect(activeHeadingAt(headings, new Map([['a', -900], ['b', -100], ['c', 60]]), 160)).toBe('c');
    // Before any heading reaches the line the first one stays active.
    expect(activeHeadingAt(headings, new Map([['a', 400], ['b', 600], ['c', 800]]), 160)).toBe('a');
  });
});
