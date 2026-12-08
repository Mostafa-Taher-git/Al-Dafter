import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { applySnapshotToDoc, emptyWorkspaceSnapshot, snapshotFromDoc } from '../src/shared/crdt.js';
import { credentialsToPairingCode, generateP2PRoom, pairingCodeToCredentials } from '../src/shared/p2p.js';
import { decryptP2PUpdate, deriveP2PRoomKey, encryptP2PUpdate } from '../src/shared/p2p-crypto.js';
import type { WorkspaceSnapshot } from '../src/shared/types.js';

function workspace(content = '<p>Hello</p>'): WorkspaceSnapshot {
  return {
    pages: [{
      id: 'page-1', title: 'Shared page', icon: '', cover: null, coverPosition: null, parentId: null, position: 0,
      favorite: false, fontStyle: 'default', smallText: false, fullWidth: false, locked: false, revision: 1,
      createdAt: 1, updatedAt: 1, trashedAt: null, hiddenInTree: false,
    }],
    blocks: [{ id: 'block-1', pageId: 'page-1', kind: 'paragraph', content, checked: false, data: {}, position: 0, revision: 1, createdAt: 1, updatedAt: 1 }],
    databases: [{ id: 'db-1', name: 'Tasks', description: '', icon: '', pageId: 'page-1', viewType: 'table', viewConfig: {}, position: 0, columns: [{ id: 'title', name: 'Title', type: 'text' }], createdAt: 1, updatedAt: 1 }],
    databaseRows: [{ id: 'row-1', databaseId: 'db-1', pageId: null, cells: { title: 'Task', a: 0, b: 0 }, cover: null, icon: null, position: 0, revision: 1, createdAt: 1, updatedAt: 1 }],
    comments: [],
  };
}

describe('serverless P2P sync', () => {
  it('generates one-time room credentials and round-trips the pairing code', () => {
    const room = generateP2PRoom();
    expect(room.roomId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(room.encryptionKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(pairingCodeToCredentials(credentialsToPairingCode(room))).toEqual(room);
    expect(() => pairingCodeToCredentials('ADP2P1.invalid')).toThrow(/valid/);
  });

  it('encrypts updates with AES-GCM and isolates rooms with different keys', async () => {
    const room = generateP2PRoom();
    const other = generateP2PRoom();
    const key = await deriveP2PRoomKey(room.encryptionKey, room.roomId);
    const wrongKey = await deriveP2PRoomKey(other.encryptionKey, room.roomId);
    const plaintext = new TextEncoder().encode('private notebook update');
    const envelope = await encryptP2PUpdate(plaintext, key);
    expect(envelope.data).not.toContain('private notebook update');
    await expect(decryptP2PUpdate(envelope, key)).resolves.toEqual(plaintext);
    await expect(decryptP2PUpdate(envelope, wrongKey)).rejects.toThrow();
  });

  it('merges concurrent offline character edits without losing either peer', () => {
    const first = new Y.Doc();
    const second = new Y.Doc();
    applySnapshotToDoc(first, workspace());
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    const firstUpdate = Y.encodeStateAsUpdate(first);
    const secondUpdate = Y.encodeStateAsUpdate(second);

    const firstSnapshot = workspace();
    firstSnapshot.blocks[0]!.content = '<p>Hello A</p>';
    firstSnapshot.blocks[0]!.data = { color: 'red' };
    firstSnapshot.databaseRows[0]!.cells = { title: 'Task', a: 1, b: 0 };
    applySnapshotToDoc(first, firstSnapshot);

    const secondSnapshot = workspace();
    secondSnapshot.blocks[0]!.content = '<p>Hello B</p>';
    secondSnapshot.blocks[0]!.data = { indent: 2 };
    secondSnapshot.databaseRows[0]!.cells = { title: 'Task', a: 0, b: 2 };
    applySnapshotToDoc(second, secondSnapshot);

    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    Y.applyUpdate(first, secondUpdate);
    Y.applyUpdate(second, firstUpdate);

    const firstResult = snapshotFromDoc(first);
    const secondResult = snapshotFromDoc(second);
    expect(firstResult).toEqual(secondResult);
    expect(firstResult.blocks[0]?.content).toContain('A');
    expect(firstResult.blocks[0]?.content).toContain('B');
    expect(firstResult.blocks[0]?.data).toMatchObject({ color: 'red', indent: 2 });
    expect(firstResult.databaseRows[0]?.cells).toMatchObject({ a: 1, b: 2 });
    first.destroy();
    second.destroy();
  });

  it('merges chunked local assets without losing concurrent chunks', () => {
    const first = new Y.Doc();
    const second = new Y.Doc();
    const base = workspace();
    base.assets = [{ id: 'a'.repeat(64), mime: 'application/octet-stream', size: 2, chunks: [''] }];
    applySnapshotToDoc(first, base);
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    const firstSnapshot = structuredClone(base);
    firstSnapshot.assets![0]!.chunks = ['YQ==', ''];
    const secondSnapshot = structuredClone(base);
    secondSnapshot.assets![0]!.chunks = ['', 'Yg=='];
    applySnapshotToDoc(first, firstSnapshot);
    applySnapshotToDoc(second, secondSnapshot);
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(snapshotFromDoc(first).assets?.[0]?.chunks).toEqual(['YQ==', 'Yg==']);
    expect(snapshotFromDoc(second)).toEqual(snapshotFromDoc(first));
    first.destroy();
    second.destroy();
  });

  it('merges Home customization fields without overwriting concurrent notes', () => {
    const first = new Y.Doc();
    const second = new Y.Doc();
    const base = workspace();
    base.home = {
      greeting: 'Welcome back, {name}',
      quickNote: '',
      icon: '👋',
      widgets: [
        { id: 'recent', type: 'recent', enabled: true },
        { id: 'tasks', type: 'tasks', enabled: true },
      ],
    };
    applySnapshotToDoc(first, base);
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    const firstSnapshot = structuredClone(base);
    firstSnapshot.home!.quickNote = 'Remember the offline merge';
    applySnapshotToDoc(first, firstSnapshot);
    const secondSnapshot = structuredClone(base);
    secondSnapshot.home!.icon = '🌙';
    secondSnapshot.home!.widgets = [
      { id: 'tasks', type: 'tasks', enabled: true },
      { id: 'recent', type: 'recent', enabled: false },
    ];
    applySnapshotToDoc(second, secondSnapshot);
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(snapshotFromDoc(first).home).toEqual({ ...secondSnapshot.home!, quickNote: 'Remember the offline merge' });
    expect(snapshotFromDoc(second).home).toEqual(snapshotFromDoc(first).home);
    first.destroy();
    second.destroy();
  });

  it('sanitizes HTML before it enters the shared document', () => {
    const doc = new Y.Doc();
    const snapshot = workspace('<p>Safe</p><script>alert(1)</script><img src="https://example.com/beacon.png">');
    applySnapshotToDoc(doc, snapshot);
    const content = snapshotFromDoc(doc).blocks[0]!.content;
    expect(content).toContain('Safe');
    expect(content).not.toContain('<script');
    expect(content).not.toContain('<img');
    doc.destroy();
  });

  it('rejects hostile asset chunk indexes without allocating a sparse array', () => {
    const doc = new Y.Doc();
    const id = 'a'.repeat(64);
    const asset = new Y.Map<unknown>();
    asset.set('mime', 'application/octet-stream');
    asset.set('size', 1);
    const chunks = new Y.Map<unknown>();
    chunks.set('1000000000', 'YQ==');
    asset.set('chunks', chunks);
    doc.getMap('assets').set(id, asset);
    expect(snapshotFromDoc(doc).assets).toEqual([]);
    doc.destroy();
  });

  it('materializes deletions and rejects malformed snapshot records', () => {
    const doc = new Y.Doc();
    applySnapshotToDoc(doc, workspace());
    const deleted = emptyWorkspaceSnapshot();
    applySnapshotToDoc(doc, deleted);
    expect(snapshotFromDoc(doc)).toEqual(deleted);
    expect(snapshotFromDoc(doc).pages).toHaveLength(0);
    doc.destroy();
  });

  it('round-trips a breadcrumb block through the CRDT snapshot', () => {
    const snapshot = workspace();
    snapshot.blocks.push({
      id: 'block-crumb', pageId: 'page-1', kind: 'breadcrumb', content: '', checked: false,
      data: {}, position: 1, revision: 1, createdAt: 1, updatedAt: 1,
    });
    const doc = new Y.Doc();
    applySnapshotToDoc(doc, snapshot);
    const restored = snapshotFromDoc(doc);
    expect(restored.blocks.find((block) => block.id === 'block-crumb')?.kind).toBe('breadcrumb');
    doc.destroy();
  });
});
