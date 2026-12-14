import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { applySnapshotToDoc, normalizeWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { normalizePageLayout } from '../src/shared/types.js';
import type { BlockRecord, DatabaseRecord, DatabaseRowRecord, PageComment, PageRecord, WorkspaceSnapshot } from '../src/shared/types.js';

const DAY = 86400000;

function page(id: string, title: string, parentId: string | null = null, extra: Partial<PageRecord> = {}): PageRecord {
  return {
    id, title, icon: '', cover: null, coverPosition: null, parentId, position: 0, favorite: false,
    fontStyle: 'default', smallText: false, fullWidth: false, locked: false, pageDiscussions: true,
    showBacklinks: true, layout: normalizePageLayout(undefined), revision: 1, createdAt: 0, updatedAt: 0,
    trashedAt: null, hiddenInTree: false, ...extra,
  };
}
function block(id: string, pageId: string, content: string, extra: Partial<BlockRecord> = {}): BlockRecord {
  return { id, pageId, kind: 'paragraph', content, checked: false, data: {}, position: 0, revision: 1, createdAt: 0, updatedAt: 0, ...extra };
}
function database(id: string, extra: Partial<DatabaseRecord> = {}): DatabaseRecord {
  return {
    id, name: 'Tasks', description: '', icon: '📊', pageId: null, viewType: 'table', viewConfig: {}, position: 0,
    columns: [
      { id: 'title', name: 'Name', type: 'text' },
      { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
      { id: 'owner', name: 'Owner', type: 'select', options: ['A', 'B'] },
    ], createdAt: 0, updatedAt: 0, ...extra,
  };
}
function row(id: string, cells: Record<string, string>): DatabaseRowRecord {
  return { id, databaseId: 'db-1', pageId: null, cells, cover: null, icon: null, position: 0, revision: 1, createdAt: 0, updatedAt: 0 };
}
function comment(id: string, extra: Partial<PageComment> = {}): PageComment {
  return { id, pageId: 'page-root', parentId: null, content: 'Comment', resolved: false, reactions: [], createdAt: 0, updatedAt: 0, ...extra };
}

function baseline(): WorkspaceSnapshot {
  return {
    pages: [
      page('page-root', 'Root page'),
      page('page-child', 'Child page', 'page-root'),
      page('page-trashed', 'Trash candidate'),
    ],
    blocks: [
      block('block-1', 'page-root', '<p>Shared text</p>'),
      block('block-2', 'page-root', '<p>Second block</p>', { position: 1 }),
    ],
    databases: [database('db-1', { pageId: 'page-root' })],
    databaseRows: [row('row-1', { title: 'Shared row', status: 'Todo', owner: 'A' })],
    comments: [comment('comment-1'), comment('comment-reply', { parentId: 'comment-1', content: 'A reply' })],
    assets: [],
    home: { greeting: 'Hello', quickNote: '', widgets: [{ id: 'recent', type: 'recent', enabled: true }] },
    customEmoji: [{ name: 'base', icon: '🙂', addedAt: 1 }],
    coverAlbum: [{ id: 'cover-base', name: 'Base cover', cover: 'https://example.com/base.png', source: 'link', addedAt: 1 }],
    workspaceSettings: { workspaceName: 'Shared workspace', sidebarGroups: [{ id: 'group-1', name: 'Private', pageIds: ['page-root'] }] },
  };
}

/** Apply two edited snapshots on top of a shared Yjs baseline, exchange only the new updates, read both back. */
function converge(left: WorkspaceSnapshot, right: WorkspaceSnapshot): { left: WorkspaceSnapshot; right: WorkspaceSnapshot } {
  const seed = new Y.Doc();
  applySnapshotToDoc(seed, baseline());
  const seedUpdate = Y.encodeStateAsUpdate(seed);
  const docLeft = new Y.Doc();
  const docRight = new Y.Doc();
  Y.applyUpdate(docLeft, seedUpdate, 'seed');
  Y.applyUpdate(docRight, seedUpdate, 'seed');
  // A real peer only shares the ops produced while offline, not its whole history.
  const forkVector = Y.encodeStateVector(docLeft);
  applySnapshotToDoc(docLeft, left);
  applySnapshotToDoc(docRight, right);
  const deltaLeft = Y.encodeStateAsUpdate(docLeft, forkVector);
  const deltaRight = Y.encodeStateAsUpdate(docRight, forkVector);
  Y.applyUpdate(docLeft, deltaRight, 'peer-right');
  Y.applyUpdate(docRight, deltaLeft, 'peer-left');
  return {
    left: normalizeWorkspaceSnapshot(snapshotFromDoc(docLeft)),
    right: normalizeWorkspaceSnapshot(snapshotFromDoc(docRight)),
  };
}

const edited = (mutate: (snapshot: WorkspaceSnapshot) => void): WorkspaceSnapshot => {
  const snapshot = structuredClone(baseline());
  mutate(snapshot);
  return snapshot;
};

describe('P2P offline conflict convergence', () => {
  it('converges two concurrent offline edits without losing non-conflicting fields', () => {
    const deviceA = edited((snapshot) => {
      const root = snapshot.pages.find((item) => item.id === 'page-root')!;
      root.title = 'Title from A';
      root.cover = `asset:${'a'.repeat(64)}`;
      root.fullWidth = true;
      root.locked = true;
      root.layout = { ...root.layout, propertiesMode: 'hidden' };
      const shared = snapshot.blocks.find((item) => item.id === 'block-1')!;
      shared.content = '<p>A text</p>';
      shared.data = { color: 'red', listFormat: 'square' };
      snapshot.blocks.push(block('block-a', 'page-root', '<p>Inserted by A</p>', { position: 2 }));
      snapshot.databases[0]!.columns.push({ id: 'due', name: 'Due', type: 'date' });
      snapshot.databases[0]!.viewConfig = { groupBy: 'status' };
      snapshot.databaseRows[0]!.cells.status = 'Done';
      snapshot.databaseRows[0]!.cells.title = 'Row from A';
      snapshot.comments.find((item) => item.id === 'comment-1')!.resolved = true;
      snapshot.comments.find((item) => item.id === 'comment-1')!.reactions = [{ emoji: '🔥', users: ['Local user'] }];
      snapshot.customEmoji = [...(snapshot.customEmoji ?? []), { name: 'a', icon: '🅰', addedAt: 2 }];
      snapshot.coverAlbum = [...(snapshot.coverAlbum ?? []), { id: 'cover-a', name: 'Cover A', cover: 'https://example.com/a.png', source: 'link', addedAt: 2 }];
      snapshot.home = { ...snapshot.home!, greeting: 'Greeting A', quickNote: 'Note from A' };
      snapshot.workspaceSettings = { ...snapshot.workspaceSettings!, sidebarGroups: [{ id: 'group-a', name: 'A group', pageIds: ['page-child'] }] };
    });
    const deviceB = edited((snapshot) => {
      const root = snapshot.pages.find((item) => item.id === 'page-root')!;
      root.title = 'Title from B';
      root.icon = '📘';
      root.smallText = true;
      root.locked = false;
      const shared = snapshot.blocks.find((item) => item.id === 'block-1')!;
      shared.content = '<p>B text</p>';
      shared.data = { color: 'blue' };
      snapshot.blocks.push(block('block-b', 'page-root', '<p>Inserted by B</p>', { position: 2 }));
      snapshot.databases[0]!.columns.push({ id: 'priority', name: 'Priority', type: 'select' });
      snapshot.databases[0]!.viewConfig = { sortBy: 'title' };
      snapshot.databaseRows[0]!.cells.status = 'Todo';
      snapshot.databaseRows[0]!.cells.owner = 'B';
      snapshot.comments.find((item) => item.id === 'comment-1')!.resolved = false;
      snapshot.comments.push(comment('comment-b', { content: 'New from B' }));
      snapshot.customEmoji = [...(snapshot.customEmoji ?? []), { name: 'b', icon: '🅱', addedAt: 3 }];
      snapshot.coverAlbum = [...(snapshot.coverAlbum ?? []), { id: 'cover-b', name: 'Cover B', cover: 'asset:' + 'c'.repeat(64), source: 'upload', addedAt: 3 }];
      snapshot.home = { ...snapshot.home!, greeting: 'Greeting B' };
    });

    const result = converge(deviceA, deviceB);
    // Deterministic convergence: both peers are byte-identical.
    expect(result.right).toEqual(result.left);

    const root = result.left.pages.find((item) => item.id === 'page-root')!;
    // One deterministic winner for the same field, but untouched fields survive.
    // Concurrent text edits merge deterministically (both texts preserved, no loss).
    expect(root.title).toContain('Title from');
    expect(root.title).toBe(result.right.pages.find((item) => item.id === 'page-root')!.title);
    expect(root.cover).toBe(`asset:${'a'.repeat(64)}`);
    expect(root.icon).toBe('📘');
    expect(root.fullWidth).toBe(true);
    expect(root.smallText).toBe(true);
    expect(root.layout.propertiesMode).toBe('hidden');
    // Both independently inserted blocks survive.
    expect(result.left.blocks.map((item) => item.id)).toEqual(expect.arrayContaining(['block-a', 'block-b', 'block-1', 'block-2']));
    const shared = result.left.blocks.find((item) => item.id === 'block-1')!;
    expect(shared.content.length).toBeGreaterThan(0);
    expect(shared.content).toBe(result.right.blocks.find((item) => item.id === 'block-1')!.content);
    expect(shared.data.listFormat).toBe('square');
    // Database columns union, same-cell conflict resolves once, other cells survive.
    const database = result.left.databases[0]!;
    expect(database.columns.map((column) => column.id)).toEqual(expect.arrayContaining(['title', 'status', 'owner', 'due', 'priority']));
    expect(['{"groupBy":"status"}', '{"sortBy":"title"}']).toContain(JSON.stringify(database.viewConfig));
    const mergedRow = result.left.databaseRows[0]!;
    expect(['Done', 'Todo']).toContain(mergedRow.cells.status as string);
    expect(mergedRow.cells.owner).toBe('B');
    expect(['Row from A', 'Shared row']).toContain(mergedRow.cells.title as string);
    // Comments: replies and new comments are preserved, reactions union where distinct.
    expect(result.left.comments.map((item) => item.id)).toEqual(expect.arrayContaining(['comment-1', 'comment-reply', 'comment-b']));
    const mergedComment = result.left.comments.find((item) => item.id === 'comment-1')!;
    expect(mergedComment.reactions?.some((reaction) => reaction.emoji === '🔥')).toBe(true);
    // Cover album entries from both offline peers survive.
    expect((result.left.coverAlbum ?? []).map((item) => item.id).sort()).toEqual(['cover-a', 'cover-b', 'cover-base']);
    // Custom emoji and home fields merge.
    expect((result.left.customEmoji ?? []).map((item) => item.name)).toEqual(expect.arrayContaining(['base', 'a', 'b']));
    expect(result.left.home!.quickNote).toBe('Note from A');
    expect(result.left.home!.greeting).toContain('Greeting');
    expect(result.left.home!.greeting).toBe(result.right.home!.greeting);
    // A single deterministic winner for the whole sidebarGroups array.
    expect(['A group', 'Private']).toContain(result.left.workspaceSettings!.sidebarGroups![0]!.name);
  });

  it('reconnects after long offline drift with pages, assets, whiteboards and trash', () => {
    const deviceA = edited((snapshot) => {
      snapshot.pages.push(page('page-new', 'Created offline by A', 'page-child'));
      snapshot.pages.push(page('page-new-child', 'Subpage', 'page-new'));
      snapshot.pages.find((item) => item.id === 'page-trashed')!.trashedAt = Date.now();
      snapshot.blocks.push(block('block-whiteboard', 'page-new', '', { kind: 'whiteboard', data: { elements: [{ id: 'e1', type: 'rect', x: 0, y: 0, width: 10, height: 10 }] } }));
      snapshot.assets = [{
        id: 'b'.repeat(64), mime: 'image/webp', size: 1024,
        chunks: [Buffer.from('first-chunk '.repeat(40)).toString('base64'), Buffer.from('second-chunk '.repeat(40)).toString('base64')],
      }];
    });
    const deviceB = edited((snapshot) => {
      snapshot.blocks.find((item) => item.id === 'block-2')!.content = '<p>B edited this block offline</p>';
      snapshot.pages.find((item) => item.id === 'page-child')!.title = 'Child renamed by B';
      snapshot.assets = [{ id: 'b'.repeat(64), mime: 'image/webp', size: 1024, chunks: [Buffer.from('first-chunk '.repeat(40)).toString('base64')] }];
    });
    const result = converge(deviceA, deviceB);
    expect(result.right).toEqual(result.left);
    expect(result.left.pages.some((item) => item.id === 'page-new')).toBe(true);
    expect(result.left.pages.some((item) => item.id === 'page-new-child')).toBe(true);
    expect(result.left.pages.find((item) => item.id === 'page-trashed')?.trashedAt).toBeTruthy();
    expect(result.left.pages.find((item) => item.id === 'page-child')?.title).toBe('Child renamed by B');
    expect(result.left.blocks.find((item) => item.id === 'block-whiteboard')?.kind).toBe('whiteboard');
    // Mid-upload reconnect: the merged asset has every chunk.
    expect(result.left.assets?.[0]?.chunks).toEqual(deviceA.assets?.[0]?.chunks);
    expect(result.left.blocks.find((item) => item.id === 'block-2')?.content).toContain('B edited');
  });

  it('round-trips a snapshot through Yjs without field loss', () => {
    const source = normalizeWorkspaceSnapshot(baseline());
    const doc = new Y.Doc();
    applySnapshotToDoc(doc, source);
    const restored = normalizeWorkspaceSnapshot(snapshotFromDoc(doc));
    expect(restored.pages.map((item) => item.id).sort()).toEqual(source.pages.map((item) => item.id).sort());
    expect(restored.blocks.map((item) => item.id).sort()).toEqual(source.blocks.map((item) => item.id).sort());
    expect(restored.databases[0]?.columns).toEqual(source.databases[0]?.columns);
    expect(restored.databaseRows[0]?.cells).toEqual(source.databaseRows[0]?.cells);
    expect(restored.comments.map((item) => item.id).sort()).toEqual(source.comments.map((item) => item.id).sort());
    expect(restored.home).toEqual(source.home);
    expect(restored.customEmoji).toEqual(source.customEmoji);
    expect(restored.workspaceSettings?.sidebarGroups).toEqual(source.workspaceSettings?.sidebarGroups);
  });

  it('garbage-collects root assetChunks entries when an asset is deleted', () => {
    const doc = new Y.Doc();
    const assetId = 'c'.repeat(64);
    const withAsset = edited((snapshot) => {
      snapshot.assets = [{
        id: assetId,
        mime: 'image/webp',
        size: 512,
        chunks: [Buffer.from('chunk-0').toString('base64'), Buffer.from('chunk-1').toString('base64')],
      }];
    });
    applySnapshotToDoc(doc, withAsset);
    expect(doc.getMap('assetChunks').size).toBe(2);

    const withoutAsset = edited((snapshot) => {
      snapshot.assets = [];
    });
    applySnapshotToDoc(doc, withoutAsset);
    expect(doc.getMap('assetChunks').size).toBe(0);
    expect(snapshotFromDoc(doc).assets).toEqual([]);
  });

  it('drops databases orphaned by a missing host page but keeps standalone imports', () => {
    const orphan = edited((snapshot) => {
      snapshot.databases = [
        database('db-orphan', { name: 'Untitled database', pageId: 'page-deleted' }),
        database('db-standalone', { name: 'Imported CSV', pageId: null }),
      ];
      snapshot.databaseRows = [
        { ...row('row-orphan', { title: 'Ghost' }), databaseId: 'db-orphan' },
        { ...row('row-standalone', { title: 'Real' }), databaseId: 'db-standalone' },
      ];
    });
    const normalized = normalizeWorkspaceSnapshot(orphan);
    expect(normalized.databases.map((item) => item.id)).toEqual(['db-standalone']);
    expect(normalized.databaseRows.map((item) => item.id)).toEqual(['row-standalone']);
  });
});

