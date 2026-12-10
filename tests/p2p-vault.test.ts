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
});
