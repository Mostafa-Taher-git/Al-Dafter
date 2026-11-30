import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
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
});

describe('Android IndexedDB storage adapter', () => {
  it('creates a timestamped IndexedDB backup before an update', async () => {
    const { prepareLocalApi } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();
    await api.pages.create({ title: 'Backup page', icon: '' });
    const backup = await api.backup();
    expect(backup.createdAt).toBeGreaterThan(0);
    expect(backup.path).toContain('IndexedDB backup');
    const count = await new Promise<number>((resolve, reject) => {
      const request = indexedDB.open('al-dafter-local-v1', 3);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('backups', 'readonly');
        const countRequest = transaction.objectStore('backups').count();
        countRequest.onsuccess = () => { db.close(); resolve(countRequest.result); };
        countRequest.onerror = () => { db.close(); reject(countRequest.error); };
      };
    });
    expect(count).toBe(1);
  });

  it('persists chunked assets across a fresh runtime startup', async () => {
    const { prepareLocalApi } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();
    const bytes = new TextEncoder().encode('indexeddb asset bytes');
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    const base64 = btoa(binary);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const id = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
    await api.assets.putChunk({ id, mime: 'text/plain', size: bytes.length, index: 0, chunk: base64 });
    await new Promise((resolve) => setTimeout(resolve, 80));
    await expect(api.assets.resolve(id)).resolves.toBe(`data:text/plain;base64,${base64}`);
    vi.resetModules();
    const reopened = await (await import('../src/renderer/local-api.js')).prepareLocalApi();
    await expect(reopened.assets.resolve(id)).resolves.toBe(`data:text/plain;base64,${base64}`);
    expect((await reopened.p2p.snapshot()).assets).toHaveLength(1);
  });

  it('persists pages, blocks, and CRDT state across a fresh runtime startup', async () => {
    const { prepareLocalApi } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();
    const page = await api.pages.create({ title: 'Offline mobile page', icon: 'file-text' });
    await api.blocks.insert(page.page.id, [{ kind: 'paragraph', content: '<p>Saved without a server</p>' }]);
    const block = (await api.pages.get(page.page.id)).blocks[0]!;
    await api.blocks.update(block.id, { content: '<p>Edited offline</p>', data: { indent: 2 }, expectedRevision: block.revision });
    await api.p2p.saveState('abcdefghijklmnopqrstuv', 'c3ludw==');
    await new Promise((resolve) => setTimeout(resolve, 80));

    vi.resetModules();
    const reopenedModule = await import('../src/renderer/local-api.js');
    const reopened = await reopenedModule.prepareLocalApi();
    const detail = await reopened.pages.get(page.page.id);
    expect(detail.page.title).toBe('Offline mobile page');
    expect(detail.blocks[0]?.content).toContain('Edited offline');
    expect(detail.blocks[0]?.data.indent).toBe(2);
    await expect(reopened.p2p.loadState('abcdefghijklmnopqrstuv')).resolves.toBe('c3ludw==');
    expect((await reopened.p2p.snapshot()).pages).toHaveLength(1);
  });
});
