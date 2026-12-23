import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applySnapshotToDoc, normalizeWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { normalizePageLayout } from '../src/shared/types.js';
import type { BlockRecord, DatabaseRecord, PageRecord, WorkspaceSnapshot } from '../src/shared/types.js';

function page(id: string, title: string): PageRecord {
  return {
    id, title, icon: '', cover: null, coverPosition: null, parentId: null, position: 0, favorite: false,
    fontStyle: 'default', smallText: false, fullWidth: false, locked: false, pageDiscussions: true,
    showBacklinks: true, layout: normalizePageLayout(undefined), revision: 1, createdAt: 0, updatedAt: 0,
    trashedAt: null, hiddenInTree: false,
  };
}
function block(id: string, kind: BlockRecord['kind'], extra: Partial<BlockRecord> = {}): BlockRecord {
  return { id, pageId: 'page-1', kind, content: '', checked: false, data: {}, position: 0, revision: 1, createdAt: 0, updatedAt: 0, ...extra };
}
function database(extra: Partial<DatabaseRecord> = {}): DatabaseRecord {
  return {
    id: 'db-1', name: 'Tasks', description: '', icon: '', pageId: null, viewType: 'table', viewConfig: {},
    position: 0, columns: [{ id: 'title', name: 'Title', type: 'text' }], createdAt: 0, updatedAt: 0, ...extra,
  };
}
function snapshot(): WorkspaceSnapshot {
  return normalizeWorkspaceSnapshot({
    pages: [page('page-1', 'Audit page')],
    blocks: [
      block('embed-1', 'embed', { data: { url: 'https://example.com/article', width: 640, caption: 'Read this', align: 'center' } }),
      block('num-1', 'numbered', { position: 1, content: '<p>Item one</p>', data: { listFormat: 'letters' } }),
    ],
    databases: [database()],
    databaseRows: [],
    comments: [],
    settings: { version: 1 },
    assets: [],
    assetChunks: [],
  });
}
function syncDocs(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
}

describe('lead audit: sync round-trip for embed, listFormat and database rebind', () => {
  it('preserves generic embed data and numbered listFormat on the receiving peer', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, snapshot());
    syncDocs(docA, docB);
    const received = snapshotFromDoc(docB);
    const embed = received.blocks.find((item) => item.id === 'embed-1');
    expect(embed?.kind).toBe('embed');
    expect(embed?.data).toMatchObject({ url: 'https://example.com/article', width: 640, caption: 'Read this', align: 'center' });
    const numbered = received.blocks.find((item) => item.id === 'num-1');
    expect(numbered?.data.listFormat).toBe('letters');
    expect(received.databases.find((item) => item.id === 'db-1')?.pageId).toBeNull();
  });

  it('round-trips Text Table name/hideTitle through CRDT sync', () => {
    const tableJson = JSON.stringify({
      name: 'Budget',
      hideTitle: true,
      columns: [{ id: 'a', name: 'Item', type: 'text' }],
      rows: [{ id: 'r1', cells: { a: 'Rent' } }],
    });
    const withTable = normalizeWorkspaceSnapshot({
      pages: [page('page-1', 'Audit page')],
      blocks: [block('tt-1', 'textTable', { data: { table: tableJson } })],
      databases: [],
      databaseRows: [],
      comments: [],
      settings: { version: 1 },
      assets: [],
      assetChunks: [],
    });
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, withTable);
    syncDocs(docA, docB);
    const received = snapshotFromDoc(docB).blocks.find((item) => item.id === 'tt-1');
    expect(received?.kind).toBe('textTable');
    const parsed = JSON.parse(String(received?.data.table ?? '{}')) as { name?: string; hideTitle?: boolean };
    expect(parsed.name).toBe('Budget');
    expect(parsed.hideTitle).toBe(true);
  });

  it('propagates Turn-into-page database rebinding to the other peer', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, snapshot());
    syncDocs(docA, docB);

    // Peer B turns the standalone database into a page: new page + rebind.
    const rebound = snapshotFromDoc(docB);
    rebound.pages = [...rebound.pages, page('page-db', 'Tasks')];
    rebound.databases = rebound.databases.map((item) => item.id === 'db-1' ? { ...item, pageId: 'page-db' } : item);
    applySnapshotToDoc(docB, normalizeWorkspaceSnapshot(rebound));
    syncDocs(docA, docB);

    const received = snapshotFromDoc(docA);
    expect(received.databases.find((item) => item.id === 'db-1')?.pageId).toBe('page-db');
    expect(received.pages.some((item) => item.id === 'page-db' && item.title === 'Tasks')).toBe(true);
  });

  it('merges a caption-only embed edit without losing width/align', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, snapshot());
    syncDocs(docA, docB);

    const edited = snapshotFromDoc(docB);
    edited.blocks = edited.blocks.map((item) => item.id === 'embed-1'
      ? { ...item, data: { ...item.data, caption: 'Updated caption' } }
      : item);
    applySnapshotToDoc(docB, normalizeWorkspaceSnapshot(edited));
    syncDocs(docA, docB);

    const merged = snapshotFromDoc(docA).blocks.find((item) => item.id === 'embed-1');
    expect(merged?.data).toMatchObject({ url: 'https://example.com/article', width: 640, align: 'center' });
    expect(['Read this', 'Updated caption']).toContain(String(merged?.data.caption ?? ''));
  });

  it('syncs landingPageId (both custom page and reset to Home/null) across peers', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const withLanding = normalizeWorkspaceSnapshot({
      ...snapshot(),
      workspaceSettings: { workspaceName: 'My workspace', landingPageId: 'page-1' },
    });
    applySnapshotToDoc(docA, withLanding);
    syncDocs(docA, docB);
    expect(snapshotFromDoc(docB).workspaceSettings?.landingPageId).toBe('page-1');

    // Reset back to Home (null) on peer B and verify peer A converges to null.
    const backToHome = normalizeWorkspaceSnapshot({
      ...snapshotFromDoc(docB),
      workspaceSettings: { workspaceName: 'My workspace', landingPageId: null },
    });
    applySnapshotToDoc(docB, backToHome);
    syncDocs(docA, docB);
    expect(snapshotFromDoc(docA).workspaceSettings?.landingPageId).toBeNull();
  });

  it('syncs sidebarSectionsCollapsedOnStartup (true and false) across peers', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const collapsed = normalizeWorkspaceSnapshot({
      ...snapshot(),
      workspaceSettings: { workspaceName: 'My workspace', sidebarSectionsCollapsedOnStartup: true },
    });
    applySnapshotToDoc(docA, collapsed);
    syncDocs(docA, docB);
    expect(snapshotFromDoc(docB).workspaceSettings?.sidebarSectionsCollapsedOnStartup).toBe(true);

    const expanded = normalizeWorkspaceSnapshot({
      ...snapshotFromDoc(docB),
      workspaceSettings: { workspaceName: 'My workspace', sidebarSectionsCollapsedOnStartup: false },
    });
    applySnapshotToDoc(docB, expanded);
    syncDocs(docA, docB);
    expect(snapshotFromDoc(docA).workspaceSettings?.sidebarSectionsCollapsedOnStartup).toBe(false);
  });
});
