import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { Vault } from '../src/shared/data/vault.js';
import {
  buildQuickNoteArchiveBlocks,
  DEFAULT_HOME_SETTINGS,
  isQuickNoteArchiveDue,
  normalizeHomeSettings,
  quickNoteArchiveIntervalMs,
  resolveHomePreferences,
} from '../src/shared/home-settings.js';
import { applySnapshotToDoc, emptyWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { extractInternalPageId, normalizeExternalLinkUrl } from '../src/renderer/components/editor/EditorLinkToolbar.js';

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('Home settings normalization, CRDT sync, and Quick notes archival', () => {
  it('resolves sane defaults and normalizes extended Home preferences cleanly', () => {
    const defaults = resolveHomePreferences(undefined);
    expect(defaults.recent).toEqual({ display: 'cards', sort: 'recent', limit: 8, showCovers: true });
    expect(defaults.favorites).toEqual({ display: 'cards', sort: 'manual', limit: 8, showCovers: true });
    expect(defaults.quickNotes).toEqual({
      archiveAfter: 'off',
      destinationMode: 'auto',
      targetPageId: null,
      autoArchivePageId: null,
    });
    expect(defaults.tasks).toEqual({
      source: 'all',
      sourcePageId: null,
      sourceDatabaseId: null,
      display: 'list',
      sort: 'recent',
      showCompleted: false,
      limit: 8,
    });

    const normalized = normalizeHomeSettings({
      ...DEFAULT_HOME_SETTINGS,
      quickNote: 'Draft idea',
      quickNoteUpdatedAt: 1_700_000_000_000,
      recent: { display: 'list', sort: 'title', limit: 99, showCovers: false },
      favorites: { display: 'compact', sort: 'updated', limit: 0, showCovers: false },
      quickNotes: { archiveAfter: '7d', destinationMode: 'page', targetPageId: 'page-123' },
      tasks: { source: 'page', sourcePageId: 'page-456', display: 'grouped', sort: 'source', showCompleted: true, limit: 25 },
    });
    expect(normalized?.recent).toEqual({ display: 'list', sort: 'title', limit: 32, showCovers: false });
    expect(normalized?.favorites).toEqual({ display: 'compact', sort: 'updated', limit: 0, showCovers: false });
    expect(normalized?.quickNotes).toEqual({ archiveAfter: '7d', destinationMode: 'page', targetPageId: 'page-123' });
    expect(normalized?.tasks).toEqual({
      source: 'page',
      sourcePageId: 'page-456',
      display: 'grouped',
      sort: 'source',
      showCompleted: true,
      limit: 25,
    });
  });

  it('round-trips extended Home preferences cleanly through Yjs CRDT snapshots', () => {
    const doc = new Y.Doc();
    const snapshot = {
      ...emptyWorkspaceSnapshot(),
      home: {
        ...DEFAULT_HOME_SETTINGS,
        quickNote: 'Sync me',
        quickNoteUpdatedAt: 1_750_000_000_000,
        recent: { display: 'compact' as const, sort: 'updated' as const, limit: 12, showCovers: false },
        favorites: { display: 'list' as const, sort: 'title' as const, limit: 6, showCovers: true },
        quickNotes: {
          archiveAfter: '3d' as const,
          destinationMode: 'page' as const,
          targetPageId: 'target-1',
          autoArchivePageId: null,
        },
        tasks: {
          source: 'checklists' as const,
          display: 'grouped' as const,
          sort: 'title' as const,
          showCompleted: true,
          limit: 20,
        },
      },
    };
    applySnapshotToDoc(doc, snapshot);
    const decoded = snapshotFromDoc(doc);
    expect(decoded.home?.quickNote).toBe('Sync me');
    expect(decoded.home?.quickNoteUpdatedAt).toBe(1_750_000_000_000);
    expect(decoded.home?.recent).toEqual(snapshot.home.recent);
    expect(decoded.home?.favorites).toEqual(snapshot.home.favorites);
    expect(decoded.home?.quickNotes).toEqual(snapshot.home.quickNotes);
    expect(decoded.home?.tasks).toEqual(snapshot.home.tasks);
  });

  it('detects when Quick notes auto-archive is due and builds structured blocks', () => {
    const now = 1_800_000_000_000;
    const oneDay = quickNoteArchiveIntervalMs('24h')!;
    expect(oneDay).toBe(86_400_000);
    expect(isQuickNoteArchiveDue({
      ...DEFAULT_HOME_SETTINGS,
      quickNote: 'Remember milk',
      quickNoteUpdatedAt: now - oneDay + 1000,
      quickNotes: { archiveAfter: '24h' },
    }, now)).toBe(false);
    expect(isQuickNoteArchiveDue({
      ...DEFAULT_HOME_SETTINGS,
      quickNote: 'Remember milk',
      quickNoteUpdatedAt: now - oneDay,
      quickNotes: { archiveAfter: '24h' },
    }, now)).toBe(true);
    expect(isQuickNoteArchiveDue({
      ...DEFAULT_HOME_SETTINGS,
      quickNote: '   ',
      quickNoteUpdatedAt: now - oneDay * 10,
      quickNotes: { archiveAfter: '24h' },
    }, now)).toBe(false);

    const blocks = buildQuickNoteArchiveBlocks('- [ ] Buy coffee\n- [x] Ship v0.27\n- Note bullet\nPlain <tag> line', now, true);
    expect(blocks[0]?.kind).toBe('divider');
    expect(blocks[1]?.kind).toBe('heading3');
    expect(blocks[2]).toMatchObject({ kind: 'checklist', checked: false, content: 'Buy coffee' });
    expect(blocks[3]).toMatchObject({ kind: 'checklist', checked: true, content: 'Ship v0.27' });
    expect(blocks[4]).toMatchObject({ kind: 'bulleted', content: 'Note bullet' });
    expect(blocks[5]).toMatchObject({ kind: 'paragraph', content: 'Plain &lt;tag&gt; line' });
  });

  it('lists checklist blocks by kind quickly and excludes trashed pages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-home-vault-'));
    tempDirs.push(dir);
    const vault = new Vault(dir);
    try {
      const pageA = vault.createPage({ title: 'Active Tasks' });
      const pageB = vault.createPage({ title: 'Trashed Tasks' });
      vault.insertBlocks(pageA.page.id, [
        { kind: 'checklist', content: 'Open item A', checked: false },
        { kind: 'paragraph', content: 'Not a checklist' },
        { kind: 'checklist', content: 'Done item A', checked: true },
      ]);
      vault.insertBlocks(pageB.page.id, [
        { kind: 'checklist', content: 'Trashed item B', checked: false },
      ]);
      vault.trashPage(pageB.page.id);

      const allChecklists = vault.listBlocksByKind('checklist');
      expect(allChecklists.map((b) => b.content)).toEqual(expect.arrayContaining(['Open item A', 'Done item A']));
      expect(allChecklists.some((b) => b.content === 'Trashed item B')).toBe(false);

      const onlyPageA = vault.listBlocksByKind('checklist', { pageId: pageA.page.id });
      expect(onlyPageA).toHaveLength(2);
    } finally {
      vault.close();
    }
  });

  it('normalizes safe external URLs and extracts internal page links while blocking dangerous schemes', () => {
    expect(normalizeExternalLinkUrl('https://example.com/docs?q=1')).toBe('https://example.com/docs?q=1');
    expect(normalizeExternalLinkUrl('http://localhost:3000')).toBe('http://localhost:3000/');
    expect(normalizeExternalLinkUrl('mailto:hello@example.com')).toBe('mailto:hello@example.com');
    expect(normalizeExternalLinkUrl('example.com/path')).toBe('https://example.com/path');
    expect(normalizeExternalLinkUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeExternalLinkUrl('file:///etc/passwd')).toBeNull();
    expect(normalizeExternalLinkUrl('data:text/html,hi')).toBeNull();
    expect(extractInternalPageId('#page=abc-123')).toBe('abc-123');
    expect(extractInternalPageId('https://example.com/#page=abc-123')).toBeNull();
  });
});
