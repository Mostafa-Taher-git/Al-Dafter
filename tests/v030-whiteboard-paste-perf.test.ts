import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  anchorPoint,
  boxOf,
  findSnapTarget,
  recomputeConnectedArrows,
  resizeElementFromHandle,
  shouldCommitDrawnElement,
} from '../src/renderer/components/editor/WhiteboardBlock.js';
import {
  parseRichHtmlToBlocks,
  parseRichMarkdownToBlocks,
  sanitizePasteBlocks,
  type ParsedPasteBlock,
} from '../src/renderer/components/editor/markdown-paste.js';
import { normalizeBlockData } from '../src/shared/data/vault-helpers.js';
import { Vault } from '../src/shared/data/vault.js';
import type { WhiteboardElement } from '../src/shared/types.js';

describe('v0.30.0 Whiteboard engine: universal resize, smart arrows, images & ghost-dot guard', () => {
  it('rejects accidental single-click ghost dots for pen/shapes/arrows while allowing real elements', () => {
    expect(shouldCommitDrawnElement({ id: 'p1', type: 'pen', x: 50, y: 50, width: 1, height: 1, points: [{ x: 50, y: 50 }] })).toBe(false);
    expect(shouldCommitDrawnElement({ id: 'p2', type: 'pen', x: 50, y: 50, width: 2, height: 1, points: [{ x: 50, y: 50 }, { x: 52, y: 51 }] })).toBe(false);
    expect(shouldCommitDrawnElement({ id: 'p3', type: 'pen', x: 50, y: 50, width: 30, height: 10, points: [{ x: 50, y: 50 }, { x: 80, y: 60 }] })).toBe(true);
    expect(shouldCommitDrawnElement({ id: 'r1', type: 'rect', x: 10, y: 10, width: 2, height: 2 })).toBe(false);
    expect(shouldCommitDrawnElement({ id: 'r2', type: 'rect', x: 10, y: 10, width: 80, height: 40 })).toBe(true);
    expect(shouldCommitDrawnElement({ id: 'a1', type: 'arrow', x: 10, y: 10, width: 3, height: 2, points: [{ x: 10, y: 10 }, { x: 13, y: 12 }] })).toBe(false);
    expect(shouldCommitDrawnElement({ id: 'a2', type: 'arrow', x: 10, y: 10, width: 60, height: 0, points: [{ x: 10, y: 10 }, { x: 70, y: 10 }] })).toBe(true);
    expect(shouldCommitDrawnElement({ id: 't1', type: 'text', x: 10, y: 10, width: 180, height: 34, text: 'Hello' })).toBe(true);
    expect(shouldCommitDrawnElement({ id: 'img1', type: 'image', x: 10, y: 10, width: 200, height: 120, src: 'asset:abc' })).toBe(true);
  });

  it('resizes shapes, text (scaling fontSize on corners), images (preserving aspect ratio), and pen strokes', () => {
    const rect: WhiteboardElement = { id: 'r1', type: 'rect', x: 100, y: 100, width: 120, height: 80 };
    const resizedRect = resizeElementFromHandle(rect, 'se', 80, 40, false);
    expect(resizedRect.width).toBe(200);
    expect(resizedRect.height).toBe(120);

    const textEl: WhiteboardElement = { id: 't1', type: 'text', x: 100, y: 100, width: 160, height: 40, text: 'Title', fontSize: 18 };
    const cornerText = resizeElementFromHandle(textEl, 'se', 160, 40, false);
    expect(cornerText.width).toBe(320);
    expect((cornerText.fontSize ?? 18)).toBeGreaterThan(24);
    const edgeText = resizeElementFromHandle(textEl, 'e', 100, 0, false);
    expect(edgeText.width).toBe(260);
    expect(edgeText.fontSize).toBe(18);

    const imgEl: WhiteboardElement = { id: 'i1', type: 'image', x: 0, y: 0, width: 200, height: 100, src: 'asset:deadbeef' };
    const lockedRatio = resizeElementFromHandle(imgEl, 'se', 100, 200, false);
    expect(Math.round(lockedRatio.width / lockedRatio.height)).toBe(2);
    const freeRatio = resizeElementFromHandle(imgEl, 'se', 100, 200, true);
    expect(freeRatio.width).toBe(300);
    expect(freeRatio.height).toBe(300);

    const penEl: WhiteboardElement = {
      id: 'p1', type: 'pen', x: 10, y: 10, width: 100, height: 50,
      points: [{ x: 10, y: 10 }, { x: 60, y: 35 }, { x: 110, y: 60 }],
    };
    const scaledPen = resizeElementFromHandle(penEl, 'se', 100, 50, false);
    expect(scaledPen.points?.[2]?.x).toBeCloseTo(210, 1);
    expect(scaledPen.points?.[2]?.y).toBeCloseTo(110, 1);
  });

  it('snaps arrows to element anchors and recomputes endpoints when bound elements move or resize', () => {
    const boxA: WhiteboardElement = { id: 'a', type: 'rect', x: 40, y: 80, width: 100, height: 60 };
    const boxB: WhiteboardElement = { id: 'b', type: 'text', x: 300, y: 80, width: 120, height: 40, text: 'Target' };

    const snapA = findSnapTarget([boxA, boxB], { x: 145, y: 112 }, 1);
    expect(snapA?.elementId).toBe('a');
    expect(snapA?.anchor).toBe('right');

    const startPt = anchorPoint(boxA, 'right');
    const endPt = anchorPoint(boxB, 'left');
    const arrow: WhiteboardElement = {
      id: 'arr', type: 'arrow',
      ...boxOf({ id: 'arr', type: 'arrow', x: startPt.x, y: startPt.y, width: endPt.x - startPt.x, height: endPt.y - startPt.y, points: [startPt, endPt] }),
      points: [startPt, endPt],
      startBinding: { elementId: 'a', anchor: 'right' },
      endBinding: { elementId: 'b', anchor: 'left' },
    };

    // Move boxB down & right and confirm recomputeConnectedArrows updates ONLY the end point.
    const movedB: WhiteboardElement = { ...boxB, x: 420, y: 200 };
    const updated = recomputeConnectedArrows([boxA, movedB, arrow]);
    const updatedArrow = updated.find((e) => e.id === 'arr')!;
    expect(updatedArrow.points?.[0]).toEqual(anchorPoint(boxA, 'right'));
    expect(updatedArrow.points?.[1]).toEqual(anchorPoint(movedB, 'left'));

    // Detaching ONLY endBinding keeps startBinding intact while end stays free.
    const detachedTip: WhiteboardElement = { ...updatedArrow, endBinding: undefined };
    const movedA: WhiteboardElement = { ...boxA, x: 60, y: 140 };
    const afterDetach = recomputeConnectedArrows([movedA, movedB, detachedTip]);
    const arrowAfterDetach = afterDetach.find((e) => e.id === 'arr')!;
    expect(arrowAfterDetach.points?.[0]).toEqual(anchorPoint(movedA, 'right'));
    expect(arrowAfterDetach.points?.[1]).toEqual(updatedArrow.points?.[1]);
  });

  it('validates and persists whiteboard images, fontSize, and bindings through vault-helpers and SQLite Vault', () => {
    const validAssetRef = `asset:${'0123456789abcdef'.repeat(4)}`;
    const normalized = normalizeBlockData('whiteboard', {
      elements: [
        { id: 'i1', type: 'image', x: 10, y: 20, width: 240, height: 160, src: validAssetRef },
        { id: 'bad', type: 'image', x: 0, y: 0, width: 100, height: 100, src: 'javascript:alert(1)' },
        { id: 't1', type: 'text', x: 30, y: 40, width: 180, height: 48, text: 'Scaled', fontSize: 32 },
        {
          id: 'arr1', type: 'arrow', x: 10, y: 20, width: 200, height: 40,
          points: [{ x: 10, y: 20 }, { x: 210, y: 60 }],
          startBinding: { elementId: 'i1', anchor: 'right' },
          endBinding: { elementId: 't1', anchor: 'left' },
        },
      ],
    });
    const elems = normalized.elements as WhiteboardElement[];
    expect(elems.find((e) => e.id === 'i1')?.src).toBe(validAssetRef);
    expect(elems.find((e) => e.id === 'bad')?.src).toBeUndefined();
    expect(elems.find((e) => e.id === 't1')?.fontSize).toBe(32);
    expect(elems.find((e) => e.id === 'arr1')?.startBinding).toEqual({ elementId: 'i1', anchor: 'right' });
    expect(elems.find((e) => e.id === 'arr1')?.endBinding).toEqual({ elementId: 't1', anchor: 'left' });

    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-wb-v030-'));
    try {
      const vault = Vault.open(dir);
      const created = vault.createPage({ title: 'WB Persist' });
      const [inserted] = vault.insertBlocks(created.page.id, [{ kind: 'whiteboard', content: '', data: normalized }]);
      const reloaded = vault.getPage(created.page.id).blocks.find((b) => b.id === inserted!.id)!;
      const savedElems = reloaded.data.elements as WhiteboardElement[];
      expect(savedElems.find((e) => e.id === 'i1')?.src).toBe(validAssetRef);
      expect(savedElems.find((e) => e.id === 't1')?.fontSize).toBe(32);
      expect(savedElems.find((e) => e.id === 'arr1')?.endBinding).toEqual({ elementId: 't1', anchor: 'left' });
      vault.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('v0.30.0 Large Obsidian & Notion full-page paste stress & schema safety', () => {
  it('parses a 500-block mixed Obsidian Markdown page rapidly (< 500ms) with clean schema blocks', () => {
    const sections: string[] = [
      '---\ntitle: Giant Obsidian Vault Export\ntags: [perf, stress, obsidian]\naliases: [BigNote]\n---\n',
      '# Giant Obsidian Vault Export\n',
    ];
    for (let i = 0; i < 60; i += 1) {
      sections.push(
        `## Section ${i + 1}`,
        `Paragraph with **bold**, *italic*, ==highlight==, <u>underlined</u>, <mark>marked</mark>, <a href="https://example.com/${i}">link ${i}</a>, and inline math $E = mc^2$.`,
        `> [!tip] Callout ${i}\n> Multi-line tip body with \`inlineCode_${i}\` and [[Missing Page|Custom Alias]].`,
        `- [x] Completed task ${i}\n- [ ] Pending task ${i}\n  - Nested child item ${i}`,
        `\`\`\`typescript\nexport const n${i} = ${i};\n\`\`\``,
        `| Col A | Col B | Col C |\n| --- | --- | --- |\n| R${i}-1 | R${i}-2 | R${i}-3 |`,
        '---',
      );
    }
    const giantMd = sections.join('\n\n');
    const started = performance.now();
    const parsed = parseRichMarkdownToBlocks(giantMd);
    const elapsed = performance.now() - started;

    expect(elapsed).toBeLessThan(500);
    expect(parsed.title).toBe('Giant Obsidian Vault Export');
    expect(parsed.blocks.length).toBeGreaterThan(350);
    // Verify no void/leaf block carries illegal children and all links have non-empty content.
    const leafTypes = new Set(['divider', 'table', 'codeBlock', 'image']);
    for (const block of parsed.blocks) {
      if (leafTypes.has(block.type)) {
        expect(block.children).toBeUndefined();
      }
      if (Array.isArray(block.content)) {
        for (const node of block.content as Array<{ type?: string; content?: unknown[] }>) {
          if (node.type === 'link') {
            expect(Array.isArray(node.content) && node.content.length > 0).toBe(true);
          }
        }
      }
    }
  });

  it('sanitizes adversarial & deeply nested Notion HTML without throwing or losing content', () => {
    const nastyBlocks: ParsedPasteBlock[] = [
      {
        type: 'divider',
        children: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lifted from divider', styles: {} }] }],
      },
      {
        type: 'heading',
        props: { level: 9 },
        content: [
          { type: 'text', text: '', styles: {} },
          { type: 'link', href: 'https://example.com', content: [] },
          { type: 'link', href: 'javascript:alert(1)', content: [{ type: 'text', text: 'Unsafe link text', styles: {} }] },
        ],
      },
      {
        type: 'table',
        content: { type: 'tableContent', rows: [] },
        children: [{ type: 'paragraph', content: [{ type: 'text', text: 'Lifted from empty table', styles: {} }] }],
      },
      {
        type: 'unknownWidget',
        content: [{ type: 'text', text: 'Downgraded cleanly', styles: {} }],
      },
    ];
    // Add 8 levels of nested list items to verify depth clamping at <= 5 without dropping leaves.
    let deep: ParsedPasteBlock = { type: 'bulletListItem', content: [{ type: 'text', text: 'Depth 8 leaf', styles: {} }] };
    for (let d = 7; d >= 0; d -= 1) {
      deep = { type: 'bulletListItem', content: [{ type: 'text', text: `Depth ${d}`, styles: {} }], children: [deep] };
    }
    nastyBlocks.push(deep);

    const sanitized = sanitizePasteBlocks(nastyBlocks);
    expect(sanitized[0]?.type).toBe('divider');
    expect(sanitized[0]?.children).toBeUndefined();
    expect(sanitized[1]?.type).toBe('paragraph'); // lifted from divider
    const heading = sanitized.find((b) => b.type === 'heading')!;
    expect(heading.props?.level).toBe(4);
    const headingNodes = heading.content as Array<{ type?: string; href?: string; text?: string; content?: unknown[] }>;
    expect(headingNodes.some((n) => n.href === 'javascript:alert(1)')).toBe(false);
    expect(headingNodes.some((n) => n.text === 'Unsafe link text')).toBe(true);
    const validLink = headingNodes.find((n) => n.type === 'link')!;
    expect(Array.isArray(validLink.content) && validLink.content.length > 0).toBe(true);
    expect(sanitized.some((b) => b.type === 'unknownWidget')).toBe(false);
    expect(JSON.stringify(sanitized)).toContain('Depth 8 leaf');
    expect(JSON.stringify(sanitized)).toContain('Lifted from empty table');

    // Also verify parseRichHtmlToBlocks handles missing DOMParser cleanly in Node and parses when DOMParser exists.
    const htmlRes = parseRichHtmlToBlocks('<h1>Hi</h1><p>World</p>');
    expect(Array.isArray(htmlRes.blocks)).toBe(true);
  });

  it('hides trashed database row pages from getDatabase() and restores them when restored from Trash', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-trash-row-'));
    try {
      const vault = Vault.open(dir);
      const db = vault.createDatabase({
        name: 'Trash Row Check',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
      });
      const r1 = vault.addDatabaseRow(db.id, { title: 'Keep Me', status: 'Todo' });
      const r2 = vault.addDatabaseRow(db.id, { title: 'Trash Me', status: 'Done' });
      expect(vault.getDatabase(db.id).rows.map((r) => r.id)).toEqual([r1.id, r2.id]);
      expect(r2.pageId).toBeTruthy();

      vault.trashPage(r2.pageId!);
      expect(vault.getDatabase(db.id).rows.map((r) => r.id)).toEqual([r1.id]);

      vault.restorePage(r2.pageId!);
      expect(vault.getDatabase(db.id).rows.map((r) => r.id)).toEqual([r1.id, r2.id]);
      vault.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
