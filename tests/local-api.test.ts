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

  it('sanitizes renderer flushes and remote snapshots before storing HTML', async () => {
    const { prepareLocalApi } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();
    const page = await api.pages.create({ title: 'Sanitization page', icon: '' });
    const [block] = await api.blocks.insert(page.page.id, [{ kind: 'paragraph', content: '<p>Initial</p>' }]);
    const flushResult = api.blocks.flush([{ id: block!.id, content: '<p>Flushed</p><script>alert(1)</script><img src="https://example.com/beacon.png">' }]);
    expect(flushResult.ok).toBe(true);
    expect((await api.pages.get(page.page.id)).blocks[0]!.content).toBe('<p>Flushed</p>');

    const snapshot = await api.p2p.snapshot();
    snapshot.blocks[0]!.content = '<p>Remote</p><iframe src="https://example.com"></iframe>';
    await api.p2p.apply(snapshot);
    expect((await api.pages.get(page.page.id)).blocks[0]!.content).toBe('<p>Remote</p>');
  });

  it('syncs Home settings and verifies asset hashes including zero-byte assets', async () => {
    const { prepareLocalApi } = await import('../src/renderer/local-api.js');
    const api = await prepareLocalApi();
    const home = {
      greeting: 'Welcome back, {name}',
      quickNote: 'Offline note',
      icon: '🚀',
      widgets: [{ id: 'recent', type: 'recent' as const, enabled: true }],
    };
    const snapshot = await api.p2p.snapshot();
    snapshot.home = home;
    await api.p2p.apply(snapshot);
    expect(await api.settings.get('app-settings', {})).toMatchObject({ home });
    expect((await api.p2p.snapshot()).home).toEqual(home);

    const emptyId = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array())))
      .map((value) => value.toString(16).padStart(2, '0')).join('');
    await api.assets.putChunk({ id: emptyId, mime: 'text/plain', size: 0, index: 0, chunk: '' });
    await expect(api.assets.resolve(emptyId)).resolves.toBe('data:text/plain;base64,');

    const wrongId = 'b'.repeat(64);
    await api.assets.putChunk({ id: wrongId, mime: 'text/plain', size: 1, index: 0, chunk: btoa('x') });
    await expect(api.assets.resolve(wrongId)).rejects.toThrow(/checksum/);
    const invalidSnapshot = await api.p2p.snapshot();
    await expect(api.p2p.apply(invalidSnapshot)).rejects.toThrow(/checksum/);
  });

  it('tracks P2P persistence for update flushing without emitting local mutation events', async () => {
    const runtime = await import('../src/renderer/api.js');
    const { localApi } = await import('../src/renderer/local-api.js');
    runtime.setRuntimeApi(localApi);
    let mutations = 0;
    const onMutation = (): void => { mutations += 1; };
    window.addEventListener('al-dafter:local-mutation', onMutation);
    try {
      await runtime.api.p2p.saveState('abcdefghijklmnopqrstuv', 'c3ludw==');
      expect(mutations).toBe(0);
      await runtime.api.settings.set('test-setting', true);
      expect(mutations).toBe(1);
    } finally {
      window.removeEventListener('al-dafter:local-mutation', onMutation);
    }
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
