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
