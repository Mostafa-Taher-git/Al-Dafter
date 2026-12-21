import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ALDafterApi } from '../src/shared/api.js';
import { Vault } from '../src/shared/data/vault.js';

const BLOCKED_EMOJI = '\u{1F1EE}\u{1F1F1}';
const BLOCKED_EMOJI_ALT = '\u{1F3F3}\uFE0F\u200D\u{1F308}';

type StorageContractApi = Pick<
  ALDafterApi,
  'pages' | 'blocks' | 'databases' | 'databaseRows' | 'comments' | 'settings' | 'assets' | 'p2p'
>;

interface Harness {
  api: StorageContractApi;
  cleanup: () => Promise<void> | void;
}

function createVaultHarness(): Harness {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-contract-'));
  const vault = Vault.open(dir);
  const api: StorageContractApi = {
    pages: {
      list: async (includeTrashed = false) => vault.listPages(includeTrashed),
      get: async (id, includeTrashed = false) => vault.getPage(id, includeTrashed),
      create: async (input) => vault.createPage(input),
      import: async (input) => vault.importPage(input),
      update: async (id, patch) => vault.updatePage(id, patch),
      move: async (id, parentId, position) => vault.movePage(id, parentId, position),
      trash: async (id) => vault.trashPage(id),
      restore: async (id) => vault.restorePage(id),
      delete: async (id) => vault.deletePage(id),
      emptyTrash: async () => vault.emptyTrash(),
    },
    blocks: {
      get: async (id) => vault.getBlock(id),
      flush: (pending) => {
        const revisions: Record<string, number> = {};
        for (const item of pending) {
          const updated = vault.updateBlock(item.id, item);
          revisions[updated.id] = updated.revision;
        }
        return { ok: true, revisions };
      },
      insert: async (pageId, blocks) => vault.insertBlocks(pageId, blocks),
      update: async (id, patch) => vault.updateBlock(id, patch),
      move: async (id, afterId, options) => vault.moveBlock(id, afterId, options),
      delete: async (id) => vault.deleteBlock(id),
    },
    databases: {
      list: async () => vault.listDatabases(),
      get: async (id) => vault.getDatabase(id),
      create: async (input) => vault.createDatabase(input),
      update: async (id, patch) => vault.updateDatabase(id, patch),
      setView: async (id, viewType, viewConfig) => vault.setDatabaseView(id, viewType, viewConfig),
      updateColumns: async (id, columns, expectedUpdatedAt) => vault.updateDatabaseColumns(id, columns, expectedUpdatedAt),
      delete: async (id) => vault.deleteDatabase(id),
    },
    databaseRows: {
      add: async (databaseId, cells, appearance) => vault.addDatabaseRow(databaseId, cells, appearance),
      update: async (id, cells, expectedRevision, appearance) => (
        expectedRevision === undefined
          ? vault.updateDatabaseRow(id, cells, appearance ?? {})
          : vault.updateDatabaseRow(id, cells, expectedRevision, appearance ?? {})
      ),
      delete: async (id) => vault.deleteDatabaseRow(id),
    },
    comments: {
      list: async (pageId) => vault.listComments(pageId),
      add: async (pageId, content, parentId = null, anchor = null) => vault.addComment(pageId, content, parentId, anchor),
      update: async (id, content) => vault.updateComment(id, content),
      resolve: async (id, resolved) => vault.setCommentResolved(id, resolved),
      delete: async (id) => vault.deleteComment(id),
      toggleReaction: async (id, emoji, user) => vault.toggleCommentReaction(id, emoji, user),
    },
    settings: {
      get: async (key, fallback) => vault.getSetting(key, fallback),
      set: async (key, value) => vault.setSetting(key, value),
      merge: async (key, patch, fallback) => vault.mergeSetting(key, patch, fallback),
    },
    assets: {
      putChunk: async (input) => vault.putAssetChunk(input),
      get: async (id) => vault.getAsset(id),
      getBytes: async (id) => vault.getAssetBinary(id),
      resolve: async (id) => vault.resolveAsset(id),
      delete: async (id) => vault.deleteAsset(id),
    },
    p2p: {
      loadState: async (roomId) => {
        const bytes = vault.getSyncState(roomId);
        return bytes ? Buffer.from(bytes).toString('base64') : null;
      },
      saveState: async (roomId, state) => vault.setSyncState(roomId, new Uint8Array(Buffer.from(state, 'base64'))),
      snapshot: async () => vault.getWorkspaceSnapshot(),
      apply: async (snapshot) => vault.applyWorkspaceSnapshot(snapshot),
      isInitialized: async (roomId) => vault.isP2PInitialized(roomId),
      markInitialized: async (roomId) => vault.markP2PInitialized(roomId),
      changeToken: async () => vault.getSyncToken(),
    },
  };
  return {
    api,
    cleanup: () => {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function createLocalApiHarness(): Promise<Harness> {
  vi.resetModules();
  const local = new Map<string, string>();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => local.get(key) ?? null,
      setItem: (key: string, value: string) => local.set(key, value),
      removeItem: (key: string) => local.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: new EventTarget() });
  const { prepareLocalApi } = await import('../src/renderer/local-api.js');
  const api = await prepareLocalApi();
  return { api, cleanup: () => undefined };
}

const BACKENDS: Array<{ name: string; create: () => Promise<Harness> | Harness }> = [
  { name: 'SQLite Vault (desktop)', create: () => createVaultHarness() },
  { name: 'IndexedDB local-api (mobile/web)', create: () => createLocalApiHarness() },
];

for (const backend of BACKENDS) {
  describe(`Storage parity contract — ${backend.name}`, () => {
    let harness: Harness | null = null;

    afterEach(async () => {
      if (harness) {
        await harness.cleanup();
        harness = null;
      }
    });

    async function setup(): Promise<StorageContractApi> {
      harness = await backend.create();
      return harness.api;
    }

    it('enforces page CRUD, revision conflicts, and permanent emoji filtering', async () => {
      const api = await setup();
      const blocked = BLOCKED_EMOJI;
      const created = await api.pages.create({ title: 'Contract Note', icon: blocked });
      expect(created.page.title).toBe('Contract Note');
      expect(created.page.icon).toBe('');

      const updated = await api.pages.update(created.page.id, {
        title: 'Updated Contract Note',
        icon: blocked,
        favorite: true,
        fullWidth: true,
        smallText: true,
        expectedRevision: created.page.revision,
      });
      expect(updated.title).toBe('Updated Contract Note');
      expect(updated.icon).toBe('');
      expect(updated.favorite).toBe(true);
      expect(updated.fullWidth).toBe(true);
      expect(updated.smallText).toBe(true);
      expect(updated.revision).toBe(created.page.revision + 1);

      await expect(
        api.pages.update(created.page.id, { title: 'Stale write', expectedRevision: created.page.revision }),
      ).rejects.toThrow();
    });

    it('blocks all edits on a locked page until unlocked', async () => {
      const api = await setup();
      const { page } = await api.pages.create({ title: 'Locked Page', icon: '🔒' });
      const [block] = await api.blocks.insert(page.id, [{ kind: 'paragraph', content: '<p>Initial</p>' }]);
      await api.pages.update(page.id, { locked: true });

      await expect(api.pages.update(page.id, { title: 'Nope' })).rejects.toThrow(/locked/i);
      await expect(api.blocks.insert(page.id, [{ kind: 'paragraph', content: '<p>Nope</p>' }])).rejects.toThrow(/locked/i);
      await expect(api.blocks.update(block!.id, { content: '<p>Nope</p>' })).rejects.toThrow(/locked/i);
      await expect(api.blocks.move(block!.id, null)).rejects.toThrow(/locked/i);
      await expect(api.blocks.delete(block!.id)).rejects.toThrow(/locked/i);

      await api.pages.update(page.id, { locked: false });
      const unlockedUpdate = await api.blocks.update(block!.id, { content: '<p>Editable again</p>' });
      expect(unlockedUpdate.content).toBe('<p>Editable again</p>');
    });

    it('moves pages, updates sibling order, and rejects cycle moves', async () => {
      const api = await setup();
      const rootA = (await api.pages.create({ title: 'Root A', icon: '' })).page;
      const rootB = (await api.pages.create({ title: 'Root B', icon: '' })).page;
      const child = (await api.pages.create({ title: 'Child', icon: '', parentId: rootA.id })).page;

      await expect(api.pages.move(rootA.id, rootA.id)).rejects.toThrow();
      await expect(api.pages.move(rootA.id, child.id)).rejects.toThrow();

      const moved = await api.pages.move(child.id, rootB.id, 0);
      expect(moved.parentId).toBe(rootB.id);
      const rootBDetail = await api.pages.get(rootB.id);
      expect(rootBDetail.children.map((item) => item.id)).toContain(child.id);
    });

    it('trashes/restores subtrees and cleans up owned databases on delete & emptyTrash', async () => {
      const api = await setup();
      const parent = (await api.pages.create({ title: 'Parent', icon: '' })).page;
      const child = (await api.pages.create({ title: 'Child', icon: '', parentId: parent.id })).page;
      const db = await api.databases.create({ name: 'Owned DB', pageId: parent.id });
      await api.databaseRows.add(db.id, { title: 'Row 1' });

      await api.pages.trash(parent.id);
      expect((await api.pages.list(false)).map((p) => p.id)).not.toContain(parent.id);
      expect((await api.pages.list(false)).map((p) => p.id)).not.toContain(child.id);
      expect((await api.pages.list(true)).map((p) => p.id)).toContain(parent.id);

      await api.pages.restore(parent.id);
      expect((await api.pages.list(false)).map((p) => p.id)).toContain(parent.id);
      expect((await api.pages.list(false)).map((p) => p.id)).toContain(child.id);

      await api.pages.trash(parent.id);
      const removed = await api.pages.emptyTrash();
      expect(removed).toBeGreaterThanOrEqual(1);
      expect((await api.pages.list(true)).some((p) => p.id === parent.id || p.id === child.id)).toBe(false);
      expect((await api.databases.list()).some((item) => item.id === db.id)).toBe(false);
    });

    it('sanitizes block HTML, enforces revision conflicts, and reorders blocks', async () => {
      const api = await setup();
      const { page } = await api.pages.create({ title: 'Blocks', icon: '' });
      const [first, second] = await api.blocks.insert(page.id, [
        { kind: 'paragraph', content: '<p>One</p><script>alert(1)</script>' },
        { kind: 'paragraph', content: '<p>Two</p>' },
      ]);
      expect(first!.content).toBe('<p>One</p>');

      const updated = await api.blocks.update(first!.id, {
        content: '<p>One edited</p><iframe src="https://evil.example"></iframe>',
        expectedRevision: first!.revision,
      });
      expect(updated.content).toBe('<p>One edited</p>');
      await expect(
        api.blocks.update(first!.id, { content: '<p>Stale</p>', expectedRevision: first!.revision }),
      ).rejects.toThrow();

      await api.blocks.move(first!.id, second!.id);
      const detail = await api.pages.get(page.id);
      expect(detail.blocks.map((b) => b.id)).toEqual([second!.id, first!.id]);

      // Pure reorder must NOT bump revision (prevents false "changed in another window" conflicts on mobile/web).
      const movedFirst = await api.blocks.get(first!.id);
      expect(movedFirst.revision).toBe(updated.revision);

      // Mid-page insert with afterId splices directly after the anchor, and move({ beforeId }) moves before target.
      const [insertedMid] = await api.blocks.insert(page.id, [{ kind: 'code', content: '', afterId: second!.id }]);
      expect((await api.pages.get(page.id)).blocks.map((b) => b.id)).toEqual([second!.id, insertedMid!.id, first!.id]);

      await api.blocks.move(first!.id, null, { beforeId: second!.id });
      expect((await api.pages.get(page.id)).blocks.map((b) => b.id)).toEqual([first!.id, second!.id, insertedMid!.id]);
      expect((await api.blocks.get(first!.id)).revision).toBe(updated.revision);

      // Moving WITH data DOES bump revision and enforces expectedRevision.
      await expect(
        api.blocks.move(first!.id, second!.id, { data: { indent: 1 }, expectedRevision: first!.revision }),
      ).rejects.toThrow();
      await api.blocks.move(first!.id, second!.id, { data: { indent: 1 }, expectedRevision: updated.revision });
      expect((await api.blocks.get(first!.id)).revision).toBe(updated.revision + 1);

      await api.blocks.delete(second!.id);
      expect((await api.pages.get(page.id)).blocks.map((b) => b.id)).toEqual([first!.id, insertedMid!.id]);
    });

    it('propagates synced-block updates across copies and promotes copies when root is deleted', async () => {
      const api = await setup();
      const pageA = (await api.pages.create({ title: 'Sync A', icon: '' })).page;
      const pageB = (await api.pages.create({ title: 'Sync B', icon: '' })).page;

      const [root] = await api.blocks.insert(pageA.id, [{
        kind: 'syncedBlock',
        content: '<p>Original synced text</p>',
        data: { syncOriginal: true, indent: 0 },
      }]);
      const [copy] = await api.blocks.insert(pageB.id, [{
        kind: 'syncedBlock',
        content: '<p>Original synced text</p>',
        data: { syncOriginal: false, syncSourceId: root!.id, indent: 2 },
      }]);

      // Edit the copy -> root updates too, while each block keeps its own indent & sync role.
      await api.blocks.update(copy!.id, { content: '<p>Edited via copy</p>' });
      const refreshedRoot = await api.blocks.get(root!.id);
      const refreshedCopy = await api.blocks.get(copy!.id);
      expect(refreshedRoot.content).toBe('<p>Edited via copy</p>');
      expect(refreshedCopy.content).toBe('<p>Edited via copy</p>');
      expect(refreshedCopy.data.syncSourceId).toBe(root!.id);
      expect(refreshedCopy.data.indent).toBe(2);
      expect(refreshedRoot.data.syncSourceId).toBeUndefined();

      // Locking pageA must reject editing the synced copy on pageB.
      await api.pages.update(pageA.id, { locked: true });
      await expect(api.blocks.update(copy!.id, { content: '<p>Blocked</p>' })).rejects.toThrow(/locked/i);
      await api.pages.update(pageA.id, { locked: false });

      // Deleting the root promotes the remaining copy to an independent original.
      await api.blocks.delete(root!.id);
      const promoted = await api.blocks.get(copy!.id);
      expect(promoted.data.syncOriginal).toBe(true);
      expect(promoted.data.syncSourceId).toBeUndefined();
    });

    it('enforces database & row CRUD, icon filtering, and viewConfig preservation', async () => {
      const api = await setup();
      const blocked = BLOCKED_EMOJI;
      const db = await api.databases.create({
        name: 'Tasks',
        icon: blocked,
        columns: [
          { id: 'title', name: 'Title', type: 'text' },
          { id: 'priority', name: 'Priority', type: 'select', options: ['Low', 'High'] },
        ],
      });
      expect(db.icon).not.toBe(blocked);

      const updatedDb = await api.databases.update(db.id, {
        name: 'Roadmap',
        icon: blocked,
        expectedUpdatedAt: db.updatedAt,
      });
      expect(updatedDb.name).toBe('Roadmap');
      expect(updatedDb.icon).toBe('');

      const boardDb = await api.databases.setView(db.id, 'board', { groupBy: 'priority' });
      expect(boardDb.viewType).toBe('board');
      expect(boardDb.viewConfig.groupBy).toBe('priority');

      const row = await api.databaseRows.add(db.id, { title: 'Ship v0.15', priority: 'High' }, { icon: blocked });
      expect(row.icon).toBeNull();
      const updatedRow = await api.databaseRows.update(row.id, { title: 'Shipped', priority: 'Low' }, row.revision, { icon: blocked });
      expect(updatedRow.cells.title).toBe('Shipped');
      expect(updatedRow.icon).toBeNull();
      await expect(api.databaseRows.update(row.id, { title: 'Stale' }, row.revision)).rejects.toThrow();

      await api.databases.delete(db.id);
      expect((await api.databases.list()).some((item) => item.id === db.id)).toBe(false);
    });

    it('enforces comments, replies, resolve guard, reaction filtering, and cascade delete', async () => {
      const api = await setup();
      const { page } = await api.pages.create({ title: 'Comments', icon: '' });
      await expect(api.comments.add(page.id, '   ')).rejects.toThrow();
      const parent = await api.comments.add(page.id, 'Top comment body');
      expect(parent.content).toBe('Top comment body');
      const reply = await api.comments.add(page.id, 'Reply body', parent.id);
      expect(reply.parentId).toBe(parent.id);

      const edited = await api.comments.update(parent.id, 'Edited top comment');
      expect(edited.content).toContain('Edited top comment');

      const resolved = await api.comments.resolve(parent.id, true);
      expect(resolved.resolved).toBe(true);
      await expect(api.comments.resolve(reply.id, true)).rejects.toThrow(/top-level/i);

      const reacted = await api.comments.toggleReaction(parent.id, '👍', 'Mostafa');
      expect(reacted.reactions).toEqual([{ emoji: '👍', users: ['Mostafa'] }]);
      const unreacted = await api.comments.toggleReaction(parent.id, '👍', 'Mostafa');
      expect(unreacted.reactions ?? []).toEqual([]);
      await expect(api.comments.toggleReaction(parent.id, BLOCKED_EMOJI_ALT, 'Mostafa')).rejects.toThrow();

      await api.comments.delete(parent.id);
      expect(await api.comments.list(page.id)).toEqual([]);
      await expect(api.comments.delete(parent.id)).rejects.toThrow();
    });

    it('persists settings, verifies chunked asset checksums, and tracks P2P changeToken accurately', async () => {
      const api = await setup();
      expect(api.p2p.changeToken).toBeTypeOf('function');

      const token0 = await api.p2p.changeToken!();
      expect(await api.p2p.changeToken!()).toBe(token0);

      // P2P bookkeeping must NOT bump the sync change token (prevents idle self-polling loops).
      await api.p2p.saveState('abcdefghijklmnopqrstuv', 'AQID');
      await api.p2p.markInitialized('abcdefghijklmnopqrstuv');
      expect(await api.p2p.changeToken!()).toBe(token0);

      // Real workspace writes MUST bump the sync change token.
      const { page } = await api.pages.create({ title: 'Token Page', icon: '' });
      const token1 = await api.p2p.changeToken!();
      expect(token1).not.toBe(token0);

      await api.settings.merge('app-settings', { workspaceName: 'Parity Workspace' }, {});
      const token2 = await api.p2p.changeToken!();
      expect(token2).not.toBe(token1);
      expect(await api.settings.get<{ workspaceName?: string }>('app-settings', {})).toMatchObject({ workspaceName: 'Parity Workspace' });

      // Chunked asset SHA-256 verification.
      const bytes = new TextEncoder().encode('dual-storage parity payload');
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const assetId = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      const b64 = Buffer.from(bytes).toString('base64');
      await api.assets.putChunk({ id: assetId, mime: 'text/plain', size: bytes.byteLength, index: 0, chunk: b64 });
      await expect(api.assets.resolve(assetId)).resolves.toBe(`data:text/plain;base64,${b64}`);

      const badId = 'a'.repeat(64);
      await api.assets.putChunk({ id: badId, mime: 'text/plain', size: 1, index: 0, chunk: btoa('x') });
      await expect(api.assets.resolve(badId)).rejects.toThrow(/checksum/i);
      await api.assets.delete(badId);

      // Snapshot -> apply round-trip preserves workspace state cleanly.
      const snapshot = await api.p2p.snapshot();
      expect(snapshot.pages.some((p) => p.id === page.id)).toBe(true);
      await api.p2p.apply(snapshot);
      expect((await api.pages.get(page.id)).page.title).toBe('Token Page');
    });
  });
}

describe('SQLite Vault sync-token external writer (MCP) & bulk snapshot integrity', () => {
  it('detects external SQLite connection writes via PRAGMA data_version without COUNT(*) scans', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-mcp-token-'));
    const desktopVault = Vault.open(dir);
    const mcpVault = Vault.open(dir);
    try {
      const initialVersion = desktopVault.getChangeVersion();
      const initialToken = desktopVault.getSyncToken();

      // Idle reads do not move either changeVersion or syncToken.
      expect(desktopVault.getChangeVersion()).toBe(initialVersion);
      expect(desktopVault.getSyncToken()).toBe(initialToken);

      // External connection write (MCP process) bumps PRAGMA data_version on desktopVault.
      const { page } = mcpVault.createPage({ title: 'Created by MCP', icon: '⚡' });
      mcpVault.insertBlocks(page.id, [
        { kind: 'heading1', content: '<p>MCP Heading</p>' },
        { kind: 'paragraph', content: '<p>MCP Body</p>' },
      ]);
      expect(desktopVault.getChangeVersion()).not.toBe(initialVersion);
      expect(desktopVault.getSyncToken()).not.toBe(initialToken);

      // Bulk snapshot preserves exact page/block/row ordering.
      const snap = desktopVault.getWorkspaceSnapshot();
      const pageBlocks = snap.blocks.filter((b) => b.pageId === page.id);
      expect(pageBlocks.map((b) => b.content)).toEqual(['<p>MCP Heading</p>', '<p>MCP Body</p>']);
    } finally {
      mcpVault.close();
      desktopVault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
