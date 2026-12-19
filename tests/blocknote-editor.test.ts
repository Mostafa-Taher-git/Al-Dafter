import { describe, expect, it } from 'vitest';
import type { BlockKind, BlockRecord } from '../src/shared/types.js';
import {
  blockNoteToBlockRecords,
  blocksToBlockNote,
  recordSignature,
} from '../src/renderer/components/editor/blocknote-persistence.js';

function makeBlock(kind: BlockKind, content = '', data: Record<string, unknown> = {}, checked = false, position = 0): BlockRecord {
  return {
    id: `block-${position}-${kind}`,
    pageId: 'page-1',
    kind,
    content,
    checked,
    data,
    position,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

function roundTrip(blocks: BlockRecord[]): ReturnType<typeof blockNoteToBlockRecords> {
  return blockNoteToBlockRecords(blocksToBlockNote(blocks) as never, 'page-1');
}

describe('BlockNote ↔ BlockRecord persistence', () => {
  it('round-trips headings and paragraphs with bold, italic and links', () => {
    const records = roundTrip([
      makeBlock('heading2', '<p>Hello <strong>bold</strong> and <em>italic</em></p>', {}, false, 0),
      makeBlock('paragraph', '<p>Visit <a href="https://example.com">example</a></p>', {}, false, 1),
    ]);
    expect(records[0]).toMatchObject({ kind: 'heading2' });
    expect(records[0]!.content).toContain('<strong>bold</strong>');
    expect(records[0]!.content).toContain('<em>italic</em>');
    expect(records[1]!.content).toContain('href="https://example.com"');
  });

  it('round-trips bulleted, numbered and checklist items with nesting', () => {
    const records = roundTrip([
      makeBlock('bulleted', '<p>First</p>', {}, false, 0),
      makeBlock('bulleted', '<p>Nested</p>', { indent: 1 }, false, 1),
      makeBlock('numbered', '<p>One</p>', {}, false, 2),
      makeBlock('checklist', '<p>Done</p>', {}, true, 3),
    ]);
    expect(records.map((record) => record.kind)).toEqual(['bulleted', 'bulleted', 'numbered', 'checklist']);
    expect(records[1]!.data?.indent).toBe(1);
    expect(records[3]!.checked).toBe(true);
  });

  it('round-trips callouts, toggles and code blocks with their props', () => {
    const records = roundTrip([
      makeBlock('callout', '<p>Note</p>', { icon: '🔥', color: 'red' }, false, 0),
      makeBlock('toggle', '<p>Header</p>', { collapsed: true }, false, 1),
      makeBlock('code', '<p>const x = 1;</p>', { language: 'javascript' }, false, 2),
      makeBlock('code', '', { language: 'text' }, false, 3),
    ]);
    expect(records[0]).toMatchObject({ kind: 'callout', data: { icon: '🔥', color: 'red' } });
    expect(records[1]).toMatchObject({ kind: 'toggle', data: { collapsed: true } });
    expect(records[2]).toMatchObject({ kind: 'code', data: { language: 'javascript' } });
    expect(records[3]).toMatchObject({ kind: 'code', content: '', data: { language: 'text' } });
  });

  it('round-trips equations and tables', () => {
    const records = roundTrip([
      makeBlock('equation', '', { expression: 'a^2 + b^2 = c^2' }, false, 0),
      makeBlock('table', '', { rows: [['Name', 'Value'], ['alpha', '1']] }, false, 1),
    ]);
    expect(records[0]).toMatchObject({ kind: 'equation', data: { expression: 'a^2 + b^2 = c^2' } });
    expect(records[1]!.kind).toBe('table');
    expect(records[1]!.data?.rows).toEqual([['Name', 'Value'], ['alpha', '1']]);
  });

  it('round-trips whiteboard strokes, shapes, frame size and viewport', () => {
    const data = {
      elements: [
        { id: 'pen-1', type: 'pen', x: 0, y: 0, width: 10, height: 10, points: [{ x: 0, y: 0 }, { x: 10, y: 10 }], color: '#2563eb' },
        { id: 'rect-1', type: 'rect', x: 20, y: 20, width: 60, height: 40, color: '#d9730d' },
        { id: 'arrow-1', type: 'line', x: 0, y: 0, width: 30, height: 10, points: [{ x: 0, y: 0 }, { x: 30, y: 10 }] },
      ],
      width: 720,
      height: 480,
      viewport: { x: 12, y: -8, scale: 1.25 },
    };
    const records = roundTrip([makeBlock('whiteboard', '', data, false, 0)]);
    expect(records[0]!.kind).toBe('whiteboard');
    expect(records[0]!.data?.width).toBe(720);
    expect(records[0]!.data?.height).toBe(480);
    expect(records[0]!.data?.viewport).toEqual({ x: 12, y: -8, scale: 1.25 });
    const elements = records[0]!.data?.elements as typeof data.elements;
    expect(elements.map((element) => element.type)).toEqual(['pen', 'rect', 'line']);
    expect(elements[0]!.points).toEqual([{ x: 0, y: 0 }, { x: 10, y: 10 }]);
  });

  it('preserves @ mentions and [[ page links for backlinks', () => {
    const records = roundTrip([
      makeBlock('paragraph', '<p><a href="#page=page-a" data-page-id="page-a" class="notion-page-mention-token">📄 Alpha</a></p>', {}, false, 0),
      makeBlock('paragraph', '<p><a href="#page=page-b" data-page-id="page-b" class="notion-page-mention-token is-page-link">Beta</a></p>', {}, false, 1),
    ]);
    expect(records[0]!.content).toContain('data-page-id="page-a"');
    expect(records[0]!.content).toContain('href="#page=page-a"');
    expect(records[0]!.content).toContain('📄 Alpha');
    expect(records[1]!.content).toContain('data-page-id="page-b"');
    expect(records[1]!.content).toContain('is-page-link');
  });

  it('sanitizes stored HTML: scripts dropped, unsafe hrefs stripped', () => {
    const records = roundTrip([
      makeBlock('paragraph', '<p>Safe <strong>markup</strong></p><script>bad()</script>', {}, false, 0),
      makeBlock('paragraph', '<p><a href="javascript:alert(1)">click</a></p>', {}, false, 1),
    ]);
    expect(records[0]!.content).not.toContain('<script');
    expect(records[0]!.content).not.toContain('bad()');
    expect(records[0]!.content).toContain('<strong>markup</strong>');
    expect(records[1]!.content).not.toContain('javascript:');
  });

  it('keeps database rows and column lists as structured records', () => {
    const records = roundTrip([
      makeBlock('page', '', { pageId: 'child-page' }, false, 0),
      makeBlock('columnList', '', { columns: [{ id: 'column-1', width: 50 }, { id: 'column-2', width: 50 }] }, false, 1),
      makeBlock('paragraph', '<p>Left</p>', { columnListId: 'block-1-columnList', columnId: 'column-1' }, false, 2),
      makeBlock('paragraph', '<p>Right</p>', { columnListId: 'block-1-columnList', columnId: 'column-2' }, false, 3),
    ]);
    expect(records[0]).toMatchObject({ kind: 'page', data: { pageId: 'child-page' } });
    const columnParent = records.find((record) => record.kind === 'columnList');
    expect(columnParent).toBeTruthy();
    const columnChildren = records.filter((record) => record.data?.columnListId);
    expect(columnChildren.length).toBe(2);
    expect(new Set(columnChildren.map((record) => record.data?.columnId)).size).toBe(2);
  });

  it('produces stable signatures for unchanged content', () => {
    const records = roundTrip([makeBlock('paragraph', '<p>Same</p>')]);
    expect(recordSignature(records[0]!)).toBe(recordSignature(roundTrip([makeBlock('paragraph', '<p>Same</p>')])[0]!));
    expect(recordSignature(records[0]!)).not.toBe(recordSignature(roundTrip([makeBlock('paragraph', '<p>Different</p>')])[0]!));
  });
});
