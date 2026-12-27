import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlockRecord, PageRecord } from '../src/shared/types.js';
import { defaultPageLayout } from '../src/shared/types.js';

let localStoreMap = new Map<string, string>();

beforeEach(() => {
  vi.resetModules();
  localStoreMap = new Map<string, string>();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: new IDBFactory() });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => localStoreMap.get(key) ?? null,
      setItem: (key: string, value: string) => localStoreMap.set(key, value),
      removeItem: (key: string) => localStoreMap.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: new EventTarget() });
});

describe('Incremental IndexedDB scaling at 20,000 blocks', () => {
  it('saves single-block edits in O(1) without full localStorage dumps or full-store rewrites', async () => {
    const { prepareLocalApi, flushLocalIndexedDb } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();

    // Seed 20,000 unique blocks across 200 pages directly via p2p.apply.
    const pages: PageRecord[] = [];
    const blocks: BlockRecord[] = [];
    const ts = Date.now();
    for (let p = 0; p < 200; p += 1) {
      const pageId = `scale-page-${p}`;
      pages.push({
        id: pageId, title: `Scale Page ${p}`, icon: '📄', cover: null, coverPosition: null,
        parentId: null, position: p, favorite: false, fontStyle: 'default', smallText: false,
        fullWidth: false, locked: false, pageDiscussions: true, showBacklinks: true,
        layout: defaultPageLayout(), revision: 1, createdAt: ts, updatedAt: ts, trashedAt: null, hiddenInTree: false,
      });
      for (let b = 0; b < 100; b += 1) {
        blocks.push({
          id: `scale-blk-${p}-${b}`,
          pageId,
          kind: 'paragraph',
          content: `<p>Block ${p}-${b} text payload</p>`,
          checked: false,
          data: {},
          position: b,
          revision: 1,
          createdAt: ts,
          updatedAt: ts,
        });
      }
    }
    await api.p2p.apply({ pages, blocks, databases: [], databaseRows: [], comments: [], assets: [] });
    await flushLocalIndexedDb();

    // Verify localStorage is NOT holding a multi-megabyte full workspace copy.
    expect(localStoreMap.has('al-dafter-local-backup-v1')).toBe(false);

    // Measure 10 consecutive single-block edits + incremental IndexedDB flush at 20,000 blocks.
    const targetId = 'scale-blk-150-42';
    let rev = 1;
    const start = performance.now();
    for (let i = 0; i < 10; i += 1) {
      const updated = await api.blocks.update(targetId, { content: `<p>Incremental edit #${i}</p>`, expectedRevision: rev });
      rev = updated.revision;
      await flushLocalIndexedDb();
    }
    const elapsedMs = performance.now() - start;
    const avgPerSaveMs = elapsedMs / 10;
    // Previously 675ms+ per save at 20k blocks; incremental O(1) puts must average well under 60ms even on fake-indexeddb!
    expect(avgPerSaveMs).toBeLessThan(60);

    // Reopen fresh IndexedDB instance and verify the edited block and all 20,000 blocks survived intact.
    vi.resetModules();
    const reopened = await (await import('../src/renderer/local-api.js')).prepareLocalApi();
    const status = await reopened.status();
    expect(status.pageCount).toBe(200);
    expect(status.blockCount).toBe(20_000);
    const blk = await reopened.blocks.get(targetId);
    expect(blk.content).toBe('<p>Incremental edit #9</p>');
  }, 60_000);
});
