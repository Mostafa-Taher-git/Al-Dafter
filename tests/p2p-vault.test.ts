import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import { applySnapshotToDoc, snapshotFromDoc } from '../src/shared/crdt.js';
import { Vault } from '../src/shared/data/vault.js';

const dirs: string[] = [];
const vaults: Vault[] = [];

function open(): Vault {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-vault-'));
  dirs.push(dir);
  const vault = Vault.open(dir);
  vaults.push(vault);
  return vault;
}

afterEach(() => {
  for (const vault of vaults.splice(0)) vault.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('P2P SQLite bridge', () => {
  it('persists encrypted-room CRDT state and materializes a workspace snapshot without ID loss', () => {
    const source = open();
    const page = source.createPage({ title: 'Synced page', icon: 'file-text' }).page;
    source.insertBlocks(page.id, [{ kind: 'paragraph', content: '<p>Synced content</p>' }]);
    const database = source.createDatabase({ name: 'Synced DB', pageId: page.id, columns: [{ id: 'title', name: 'Title', type: 'text' }] });
    source.addDatabaseRow(database.id, { title: 'Synced row' });
    source.addComment(page.id, '<p>Synced comment</p>', null);
    const snapshot = source.getWorkspaceSnapshot();

    const target = open();
    target.applyWorkspaceSnapshot(snapshot);
    expect(target.getWorkspaceSnapshot()).toEqual(snapshot);
    expect(target.getPage(page.id).blocks[0]?.content).toBe('<p>Synced content</p>');
    expect(target.getDatabase(database.id).rows[0]?.cells.title).toBe('Synced row');

    const state = new Uint8Array([1, 2, 3, 4, 5]);
    target.setSyncState('abcdefghijklmnopqrstuv', state);
    expect(target.getSyncState('abcdefghijklmnopqrstuv')).toEqual(state);
    expect(target.isP2PInitialized('abcdefghijklmnopqrstuv')).toBe(false);
    target.markP2PInitialized('abcdefghijklmnopqrstuv');
    expect(target.isP2PInitialized('abcdefghijklmnopqrstuv')).toBe(true);
    expect(target.status().schemaVersion).toBe(12);
  });

  it('materializes Home customization into local settings through the workspace snapshot', () => {
    const source = open();
    const home = {
      greeting: 'Welcome back, {name}',
      quickNote: 'Synced note',
      widgets: [
        { id: 'recent', type: 'recent' as const, enabled: true },
        { id: 'tasks', type: 'tasks' as const, enabled: false },
      ],
    };
    source.mergeSetting('app-settings', { theme: 'dark', home }, { theme: 'light' });
    const target = open();
    target.applyWorkspaceSnapshot(source.getWorkspaceSnapshot());
    expect(target.getSetting('app-settings', {})).toMatchObject({ home });
    expect(target.getWorkspaceSnapshot().home).toEqual(home);
  });

  it('syncs uploaded custom emojis and their binary assets across devices through Yjs CRDT', () => {
    const source = open();
    const bytes = Buffer.from('fake-webp-custom-emoji-payload', 'utf8');
    const assetId = createHash('sha256').update(bytes).digest('hex');
    source.putAssetChunk({ id: assetId, mime: 'image/webp', size: bytes.length, index: 0, chunk: bytes.toString('base64') });
    const customEmoji = [{ name: 'playstation', icon: `asset:${assetId}`, addedAt: 1_750_000_000_000 }];
    source.mergeSetting('app-settings', { customEmoji }, {});

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, source.getWorkspaceSnapshot());
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    const target = open();
    target.applyWorkspaceSnapshot(snapshotFromDoc(docB));
    expect(target.getSetting<{ customEmoji?: unknown }>('app-settings', {}).customEmoji).toEqual(customEmoji);
    expect(target.resolveAsset(assetId)).toBe(`data:image/webp;base64,${bytes.toString('base64')}`);

    // Deleting the last custom emoji syncs the empty list cleanly to paired peers.
    source.mergeSetting('app-settings', { customEmoji: [] }, {});
    applySnapshotToDoc(docA, source.getWorkspaceSnapshot());
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
    target.applyWorkspaceSnapshot(snapshotFromDoc(docB));
    expect(target.getSetting<{ customEmoji?: unknown }>('app-settings', {}).customEmoji).toEqual([]);
  });

  it('syncs every workspace detail across devices through Yjs CRDT: pages, multi-chunk covers, emojis, blocks, databases+columns, comments+reactions+anchors, and sidebar groups', () => {
    const source = open();

    // Multi-chunk cover image (> 24 KB so it spans 2 chunks)
    const coverBytes = Buffer.alloc(36_000, 0xab);
    const coverAssetId = createHash('sha256').update(coverBytes).digest('hex');
    const chunk0 = coverBytes.subarray(0, 24_576).toString('base64');
    const chunk1 = coverBytes.subarray(24_576).toString('base64');
    // Partial upload must NOT be exported in snapshot or fail assertAssetHash
    source.putAssetChunk({ id: coverAssetId, mime: 'image/webp', size: coverBytes.length, index: 0, chunk: chunk0 });
    expect(source.getWorkspaceSnapshot().assets?.some((a) => a.id === coverAssetId)).toBe(false);
    // Complete the multi-chunk upload
    source.putAssetChunk({ id: coverAssetId, mime: 'image/webp', size: coverBytes.length, index: 1, chunk: chunk1 });
    expect(source.getWorkspaceSnapshot().assets?.some((a) => a.id === coverAssetId)).toBe(true);

    // Custom emoji + profile avatar assets
    const emojiBytes = Buffer.from('custom-emoji-binary', 'utf8');
    const emojiAssetId = createHash('sha256').update(emojiBytes).digest('hex');
    source.putAssetChunk({ id: emojiAssetId, mime: 'image/webp', size: emojiBytes.length, index: 0, chunk: emojiBytes.toString('base64') });

    // Page with cover, icon, fullWidth, layout, blocks, database + columns + rows, comment + anchor + reactions
    const page = source.createPage({ title: 'Master Synced Page', icon: `asset:${emojiAssetId}` }).page;
    source.updatePage(page.id, {
      cover: `asset:${coverAssetId}`,
      coverPosition: 'center 25%',
      favorite: true,
      fullWidth: true,
      smallText: true,
      fontStyle: 'serif',
    });
    const inserted = source.insertBlocks(page.id, [
      { kind: 'heading1', content: '<h1>Synced Heading</h1>' },
      { kind: 'paragraph', content: '<p>Synced paragraph with highlighted anchor</p>' },
      { kind: 'image', content: '', data: { url: `asset:${coverAssetId}`, caption: 'Cover preview' } },
      { kind: 'whiteboard', content: '', data: { elements: [{ id: 'el-1', type: 'rect', x: 10, y: 20, width: 100, height: 60, color: '#2383e2' }], width: 640, height: 360 } },
    ]);
    const db = source.createDatabase({
      name: 'Synced Projects',
      pageId: page.id,
      columns: [
        { id: 'title', name: 'Project', type: 'text' },
        { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Doing', 'Done'] },
        { id: 'budget', name: 'Budget', type: 'number', format: 'currency' },
      ],
    });
    source.addDatabaseRow(db.id, { title: 'Mobile Release', status: 'Doing', budget: 500 });
    const comment = source.addComment(page.id, '<p>Looks great!</p>', null, { blockId: inserted[1]!.id, text: 'highlighted anchor' });
    source.toggleCommentReaction(comment.id, `asset:${emojiAssetId}`, 'Mostafa');

    const sidebarGroups = [{
      id: 'work',
      name: 'Work',
      pageIds: [page.id],
      passwordLock: { salt: '1'.repeat(32), hash: '2'.repeat(64), iterations: 100_000, hint: 'work pin', updatedAt: 1_750_000_000_000 },
    }];
    const customEmoji = [{ name: 'spark', icon: `asset:${emojiAssetId}`, addedAt: 1_750_000_000_000 }];
    const coverAlbum = [{ id: 'album-1', name: 'Hero cover', cover: `asset:${coverAssetId}`, source: 'upload' as const, addedAt: 1_750_000_000_000 }];
    source.mergeSetting('app-settings', {
      workspaceName: 'Mostafa Workspace',
      workspaceIcon: '🚀',
      profileName: 'Mostafa',
      profileAvatar: `asset:${emojiAssetId}`,
      sidebarGroups,
      customEmoji,
      coverAlbum,
    }, {});

    // Sync through Yjs CRDT
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    applySnapshotToDoc(docA, source.getWorkspaceSnapshot());
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    const target = open();
    target.applyWorkspaceSnapshot(snapshotFromDoc(docB));

    // Verify page details + cover + icon + blocks
    const syncedPage = target.getPage(page.id);
    expect(syncedPage.page.title).toBe('Master Synced Page');
    expect(syncedPage.page.icon).toBe(`asset:${emojiAssetId}`);
    expect(syncedPage.page.cover).toBe(`asset:${coverAssetId}`);
    expect(syncedPage.page.coverPosition).toBe('center 25%');
    expect(syncedPage.page.fullWidth).toBe(true);
    expect(syncedPage.page.fontStyle).toBe('serif');
    expect(syncedPage.blocks).toHaveLength(4);
    expect(syncedPage.blocks[2]?.data).toMatchObject({ url: `asset:${coverAssetId}`, caption: 'Cover preview' });
    expect(syncedPage.blocks[3]?.kind).toBe('whiteboard');

    // Verify multi-chunk cover asset resolves identically
    expect(target.resolveAsset(coverAssetId)).toBe(`data:image/webp;base64,${coverBytes.toString('base64')}`);

    // Verify database columns + options + rows survived Yjs CRDT!
    const syncedDb = target.getDatabase(db.id);
    expect(syncedDb.database.name).toBe('Synced Projects');
    expect(syncedDb.database.columns).toHaveLength(3);
    expect(syncedDb.database.columns[1]?.options).toEqual(['Todo', 'Doing', 'Done']);
    expect(syncedDb.database.columns[2]?.format).toBe('currency');
    expect(syncedDb.rows[0]?.cells).toMatchObject({ title: 'Mobile Release', status: 'Doing', budget: 500 });

    // Verify comment + inline anchor + custom emoji reaction
    const syncedComments = target.listComments(page.id);
    expect(syncedComments).toHaveLength(1);
    expect(syncedComments[0]?.anchor).toEqual({ blockId: inserted[1]!.id, text: 'highlighted anchor' });
    expect(syncedComments[0]?.reactions).toEqual([{ emoji: `asset:${emojiAssetId}`, users: ['Mostafa'] }]);

    // Verify workspace settings + sidebarGroups (with passwordLock) + customEmoji + coverAlbum
    const syncedSettings = target.getSetting<Record<string, unknown>>('app-settings', {});
    expect(syncedSettings).toMatchObject({
      workspaceName: 'Mostafa Workspace',
      workspaceIcon: '🚀',
      profileName: 'Mostafa',
      profileAvatar: `asset:${emojiAssetId}`,
      sidebarGroups,
      customEmoji,
      coverAlbum,
    });
  });
});
