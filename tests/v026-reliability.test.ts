import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Vault } from '../src/shared/data/vault.js';
import { normalizeBlockData } from '../src/shared/data/vault-helpers.js';
import { decodePeerInfoPayload, encodePeerInfoPayload } from '../src/renderer/p2p-sync.js';
import { createDefaultExTableData, parseExTableData } from '../src/renderer/components/editor/ex-table-engine.js';
import { shouldUseRichHtmlPaste } from '../src/renderer/components/editor/markdown-paste.js';
import { inlineFromHtml, inlineToHtml } from '../src/renderer/components/editor/blocknote-persistence.js';
import { createDefaultCalendarDraft } from '../src/shared/calendar.js';
import { readableTextColor } from '../src/renderer/components/editor/WhiteboardBlock.js';

describe('v0.26.0 Reliability & Polish unit invariants', () => {
  it('Vault.attachPageToDatabase preserves blocks & subpages, merges cells on re-attach, and blocks cycles', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-attach-'));
    const vault = Vault.open(dir);
    try {
      const host = vault.createPage({ title: 'DB Host' }).page;
      const db = vault.createDatabase({
        pageId: host.id,
        name: 'Tasks',
        viewType: 'board',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['To do', 'Doing', 'Done'] },
        ],
      });

      const existing = vault.createPage({ title: 'Migrated Project', icon: '🚀' }).page;
      vault.insertBlocks(existing.id, [{ kind: 'paragraph', content: '<p>Important body text</p>' }]);
      const subpage = vault.createPage({ title: 'Nested Spec', parentId: existing.id }).page;

      const attached = vault.attachPageToDatabase(db.id, existing.id, { status: 'Doing' });
      expect(attached.pageId).toBe(existing.id);
      expect(attached.cells.title).toBe('Migrated Project');
      expect(attached.cells.status).toBe('Doing');
      expect(attached.icon).toBe('🚀');

      // Blocks and child subpages remain completely intact.
      const detail = vault.getPage(existing.id);
      expect(detail.page.hiddenInTree).toBe(true);
      expect(detail.page.parentId).toBe(host.id);
      expect(detail.blocks.some((b) => b.content.includes('Important body text'))).toBe(true);
      const subDetail = vault.getPage(subpage.id);
      expect(subDetail.page.parentId).toBe(existing.id);

      // Dropping the same page onto another Board column updates cells without duplicating rows.
      const moved = vault.attachPageToDatabase(db.id, existing.id, { status: 'Done' });
      expect(moved.id).toBe(attached.id);
      expect(moved.cells.status).toBe('Done');
      expect(vault.getDatabase(db.id).rows.filter((r) => r.pageId === existing.id)).toHaveLength(1);

      // Attaching the database's own host page is rejected cleanly.
      expect(() => vault.attachPageToDatabase(db.id, host.id)).toThrow(/host page/i);

      // Attaching a trashed page is rejected cleanly.
      const trashed = vault.createPage({ title: 'Trashed' }).page;
      vault.trashPage(trashed.id);
      expect(() => vault.attachPageToDatabase(db.id, trashed.id)).toThrow(/trashed/i);
    } finally {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Vault.applyWorkspaceSnapshot strictly bumps block revision when remote small edit has equal revision', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-sync-rev-'));
    const vault = Vault.open(dir);
    try {
      const page = vault.createPage({ title: 'Sync Note' }).page;
      const [block] = vault.insertBlocks(page.id, [{ kind: 'paragraph', content: '<p>Line</p>' }]);
      const initialRev = block!.revision;
      const snap = vault.getWorkspaceSnapshot();

      // Simulate a remote peer editing a single character (`-`) at the exact same revision number.
      const editedSnap = {
        ...snap,
        blocks: snap.blocks.map((b) => (b.id === block!.id ? { ...b, content: '<p>Line -</p>', updatedAt: b.updatedAt + 50 } : b)),
      };
      vault.applyWorkspaceSnapshot(editedSnap);

      const after = vault.getPage(page.id).blocks.find((b) => b.id === block!.id);
      expect(after?.content).toBe('<p>Line -</p>');
      expect(after!.revision).toBeGreaterThan(initialRev);
    } finally {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('encodes and decodes anonymous ephemeral peer device tags cleanly while rejecting untrusted tags', () => {
    const encoded = encodePeerInfoPayload({ kind: 'mobile', platform: 'Android', tag: 'a1b2c3d4' });
    expect(decodePeerInfoPayload(encoded)).toEqual({ kind: 'mobile', platform: 'Android', tag: 'a1b2c3d4' });

    // Legacy payload without tag stays compatible.
    const legacy = encodePeerInfoPayload({ kind: 'desktop', platform: 'Windows' });
    expect(decodePeerInfoPayload(legacy)).toEqual({ kind: 'desktop', platform: 'Windows' });

    // Malformed / non-alphanumeric tags are stripped safely.
    const badTag = new TextEncoder().encode(JSON.stringify({ kind: 'desktop', platform: 'Linux', tag: '../../evil!' }));
    expect(decodePeerInfoPayload(badTag)).toEqual({ kind: 'desktop', platform: 'Linux' });
  });

  it('persists and sanitizes EX Table per-sheet icons', () => {
    const data = createDefaultExTableData();
    data.sheets[0]!.icon = 'rocket';
    data.sheets[1]!.icon = '📊';
    const reparsed = parseExTableData(JSON.stringify(data));
    expect(reparsed.sheets[0]!.icon).toBe('rocket');
    expect(reparsed.sheets[1]!.icon).toBe('📊');
  });

  it('round-trips inlineIcon chips cleanly through blocknote-persistence HTML serialization', () => {
    const html = inlineToHtml([
      { type: 'text', text: 'Prefix ', styles: {} },
      { type: 'inlineIcon', props: { icon: 'rocket' } },
      { type: 'text', text: ' suffix', styles: {} },
    ]);
    expect(html).toContain('ws-inline-icon');
    expect(html).toContain('data-icon="rocket"');
    const back = inlineFromHtml(html);
    expect(back).toEqual([
      { type: 'text', text: 'Prefix ', styles: {} },
      { type: 'inlineIcon', props: { icon: 'rocket' } },
      { type: 'text', text: ' suffix', styles: {} },
    ]);
  });

  it('detects Notion and rich multi-block HTML payloads cleanly for paste routing', () => {
    expect(shouldUseRichHtmlPaste('<div data-block-id="abc"><h1>Title</h1></div>')).toBe(true);
    expect(shouldUseRichHtmlPaste('<details><summary>Toggle</summary><p>Body</p></details>')).toBe(true);
    expect(shouldUseRichHtmlPaste('<aside class="callout">💡 Tip</aside>')).toBe(true);
    expect(shouldUseRichHtmlPaste('<span>just plain inline words</span>')).toBe(false);
  });

  it('defaults new Calendar reminders to continuous fullscreen_long alarm style', () => {
    const draft = createDefaultCalendarDraft('reminder', new Date(2026, 11, 29));
    expect(draft.alertStyle).toBe('fullscreen_long');
  });

  it('computes WCAG auto-contrast sticky note ink across dark, red, yellow, orange, and light backgrounds', () => {
    expect(readableTextColor('#37352f')).toBe('#ffffff');
    expect(readableTextColor('#d44c47')).toBe('#ffffff');
    expect(readableTextColor('#2563eb')).toBe('#ffffff');
    expect(readableTextColor('#448361')).toBe('#ffffff');
    expect(readableTextColor('#9065b0')).toBe('#ffffff');
    expect(readableTextColor('#c14c8a')).toBe('#ffffff');
    expect(readableTextColor('#cb912f')).toBe('#191919');
    expect(readableTextColor('#d9730d')).toBe('#191919');
    expect(readableTextColor('#fef08a')).toBe('#191919');
    expect(readableTextColor('#fff')).toBe('#191919');
  });

  it('strictly accepts all Whiteboard element types including line and arrow without throwing validation errors', () => {
    const normalized = normalizeBlockData('whiteboard', {
      elements: [
        { id: 'l1', type: 'line', x: 10, y: 20, width: 140, height: 12, points: [{ x: 10, y: 20 }, { x: 150, y: 32 }], color: '#2563eb' },
        { id: 'a1', type: 'arrow', x: 30, y: 40, width: 160, height: 50, points: [{ x: 30, y: 40 }, { x: 190, y: 90 }], color: '#d44c47' },
      ],
    }, true);
    const elements = normalized.elements as Array<{ id: string; type: string }>;
    expect(elements).toHaveLength(2);
    expect(elements.map((item) => item.type)).toEqual(['line', 'arrow']);
  });
});
