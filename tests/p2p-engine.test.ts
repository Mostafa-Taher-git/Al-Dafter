import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const mock = vi.hoisted(() => ({
  rooms: new Map<string, Set<any>>(),
  providers: [] as any[],
  webrtcOnline: true,
  peerJsInstances: [] as any[],
}));

vi.mock('y-webrtc', () => {
  class MockWebrtcProvider {
    private handlers = new Map<string, Array<(value: any) => void>>();
    private updateHandler = (_update: Uint8Array, _origin: unknown): void => {};

    constructor(private room: string, private doc: Y.Doc) {
      mock.providers.push(this);
      const peers = mock.rooms.get(room) ?? new Set();
      const existing = Array.from(peers);
      peers.add(this);
      mock.rooms.set(room, peers);
      doc.on('update', this.updateHandler);
      if (mock.webrtcOnline) {
        queueMicrotask(() => {
          for (const peer of existing) Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(peer.doc), 'mock-transport');
          const all = Array.from(peers);
          for (const peer of all) {
            const others = all.filter((candidate) => candidate !== peer).map((_, index) => `peer-${index}`);
            peer.emit('peers', { added: others, removed: [], webrtcPeers: others, bcPeers: [] });
          }
          this.emit('status', { connected: true });
        });
      }
    }

    on(event: string, handler: (value: any) => void): this {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
      return this;
    }

    broadcastState(): void {
      for (const peer of mock.rooms.get(this.room) ?? []) {
        if (peer !== this) Y.applyUpdate(peer.doc, Y.encodeStateAsUpdate(this.doc), 'mock-transport');
      }
    }

    destroy(): void {
      this.doc.off('update', this.updateHandler);
      mock.providers = mock.providers.filter((provider) => provider !== this);
      const peers = mock.rooms.get(this.room);
      peers?.delete(this);
      if (peers?.size === 0) mock.rooms.delete(this.room);
      this.handlers.clear();
    }

    emit(event: string, value: unknown): void {
      for (const handler of this.handlers.get(event) ?? []) handler(value);
    }
  }
  return { WebrtcProvider: MockWebrtcProvider };
});

vi.mock('../src/renderer/peerjs-transport.js', () => ({
  PeerJsRoomTransport: class {
    constructor(public options: { roomId: string; doc: Y.Doc; onPeers: (peers: number) => void; onError: (message: string) => void }) {
      mock.peerJsInstances.push(this);
    }
    start(): void {
      const peers = mock.peerJsInstances.filter((item) => item.options.roomId === this.options.roomId);
      if (peers.length > 1) {
        for (const peer of peers) peer.options.onPeers(peers.length - 1);
      }
    }
    stop(): void {
      mock.peerJsInstances = mock.peerJsInstances.filter((item) => item !== this);
    }
  },
}));

import { P2PSyncEngine, type P2PSyncStore } from '../src/renderer/p2p-sync.js';
import { applySnapshotToDoc } from '../src/shared/crdt.js';
import { generateP2PRoom } from '../src/shared/p2p.js';
import * as p2pCrypto from '../src/shared/p2p-crypto.js';
import type { WorkspaceSnapshot } from '../src/shared/types.js';

class MemoryStore implements P2PSyncStore {
  onApply: (() => void) | null = null;
  constructor(public state: WorkspaceSnapshot, private persisted: Uint8Array | null = null, private initialized = true) {}
  async loadState(): Promise<Uint8Array | null> { return this.persisted; }
  async saveState(): Promise<void> {}
  async snapshot(): Promise<WorkspaceSnapshot> { return structuredClone(this.state); }
  async apply(snapshot: WorkspaceSnapshot): Promise<void> {
    this.state = structuredClone(snapshot);
    this.onApply?.();
  }
  async isInitialized(_roomId: string): Promise<boolean> { return this.initialized; }
  async markInitialized(_roomId: string): Promise<void> { this.initialized = true; }
}

function workspace(content = '<p>Hello</p>'): WorkspaceSnapshot {
  return {
    pages: [{ id: 'page-1', title: 'Shared page', icon: '', cover: null, coverPosition: null, parentId: null, position: 0, favorite: false, fontStyle: 'default', smallText: false, fullWidth: false, locked: false, revision: 1, createdAt: 1, updatedAt: 1, trashedAt: null, hiddenInTree: false }],
    blocks: [{ id: 'block-1', pageId: 'page-1', kind: 'paragraph', content, checked: false, data: {}, position: 0, revision: 1, createdAt: 1, updatedAt: 1 }],
    databases: [], databaseRows: [], comments: [],
  };
}

beforeEach(() => {
  mock.rooms.clear();
  mock.providers = [];
  mock.webrtcOnline = true;
  mock.peerJsInstances = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { visibilityState: 'visible' } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
});

afterEach(() => {
  mock.rooms.clear();
  mock.providers = [];
  mock.webrtcOnline = true;
  mock.peerJsInstances = [];
});

describe('P2P sync engine', () => {
  it('restores an existing room instead of deleting it with the current workspace', async () => {
    const room = generateP2PRoom();
    const target = workspace('<p>Target room content</p>');
    target.pages[0]!.title = 'Target room page';
    const targetDoc = new Y.Doc();
    applySnapshotToDoc(targetDoc, target);
    const persisted = Y.encodeStateAsUpdate(targetDoc);
    targetDoc.destroy();
    const store = new MemoryStore(workspace('<p>Current room content</p>'), persisted, false);
    const engine = new P2PSyncEngine(store);
    try {
      await engine.configure(room);
      expect(store.state.pages[0]?.title).toBe('Target room page');
      expect(store.state.blocks[0]?.content).toContain('Target room content');
      expect(store.state.blocks[0]?.content).not.toContain('Current room content');
    } finally {
      engine.dispose();
    }
  });

  it('preserves local mutations that finish while a remote update is being decrypted', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    const baselineVector = Y.encodeStateVector(baseline);
    baseline.destroy();
    const store = new MemoryStore(workspace(), persisted);
    let materializations = 0;
    store.onApply = () => {
      materializations += 1;
      if (materializations > 2) return;
      const next = structuredClone(store.state);
      next.blocks[0]!.content = `<p>Local content ${materializations}</p>`;
      store.state = next;
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
    };
    const engine = new P2PSyncEngine(store);
    let releaseDecryption!: () => void;
    let decryptionStarted!: () => void;
    const gate = new Promise<void>((resolve) => { releaseDecryption = resolve; });
    const started = new Promise<void>((resolve) => { decryptionStarted = resolve; });
    const decrypt = p2pCrypto.decryptP2PUpdate;
    const spy = vi.spyOn(p2pCrypto, 'decryptP2PUpdate').mockImplementationOnce(async (...args) => {
      decryptionStarted();
      await gate;
      return decrypt(...args);
    });
    try {
      await engine.configure(room);
      const remote = new Y.Doc();
      Y.applyUpdate(remote, persisted);
      const remoteSnapshot = workspace();
      remoteSnapshot.pages[0]!.title = 'Remote title';
      applySnapshotToDoc(remote, remoteSnapshot);
      const key = await p2pCrypto.deriveP2PRoomKey(room.encryptionKey, room.roomId);
      const envelope = await p2pCrypto.encryptP2PUpdate(Y.encodeStateAsUpdate(remote, baselineVector), key);
      remote.destroy();
      mock.providers[0]!.doc.getArray('envelopes').push([envelope]);
      await started;
      const local = structuredClone(store.state);
      local.blocks[0]!.content = '<p>Local content</p>';
      await store.apply(local);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      releaseDecryption();
      await vi.waitFor(() => {
        expect(store.state.pages[0]?.title).toBe('Remote title');
        expect(store.state.blocks[0]?.content).toBe('<p>Local content 2</p>');
      }, { timeout: 5000 });
    } finally {
      releaseDecryption();
      spy.mockRestore();
      engine.dispose();
    }
  });

  it('does not let an older in-flight local poll delete newly received remote pages', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    const baselineVector = Y.encodeStateVector(baseline);
    baseline.destroy();
    const store = new MemoryStore(workspace(), persisted);
    const engine = new P2PSyncEngine(store);
    let releaseSnapshot!: () => void;
    let snapshotStarted!: () => void;
    const gate = new Promise<void>((resolve) => { releaseSnapshot = resolve; });
    const started = new Promise<void>((resolve) => { snapshotStarted = resolve; });
    const originalSnapshot = store.snapshot.bind(store);
    let delayed = false;
    try {
      await engine.configure(room);
      store.snapshot = async () => {
        if (!delayed) {
          delayed = true;
          snapshotStarted();
          await gate;
        }
        return originalSnapshot();
      };
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await started;

      const remote = new Y.Doc();
      Y.applyUpdate(remote, persisted);
      const remoteSnapshot = workspace();
      remoteSnapshot.pages.push({
        ...remoteSnapshot.pages[0]!, id: 'page-2', title: 'Remote page', parentId: null,
      });
      applySnapshotToDoc(remote, remoteSnapshot);
      const key = await p2pCrypto.deriveP2PRoomKey(room.encryptionKey, room.roomId);
      const envelope = await p2pCrypto.encryptP2PUpdate(Y.encodeStateAsUpdate(remote, baselineVector), key);
      remote.destroy();
      mock.providers[0]!.doc.getArray('envelopes').push([envelope]);
      releaseSnapshot();
      await vi.waitFor(() => {
        expect(store.state.pages.some((page) => page.id === 'page-2')).toBe(true);
      }, { timeout: 5000 });
    } finally {
      releaseSnapshot();
      engine.dispose();
    }
  });

  it('merges two offline peers through encrypted envelopes and isolates a wrong-key room', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();
    const firstStore = new MemoryStore(workspace(), persisted);
    const secondStore = new MemoryStore(workspace(), persisted);
    const wrongStore = new MemoryStore(workspace(), persisted);
    const first = new P2PSyncEngine(firstStore);
    const second = new P2PSyncEngine(secondStore);
    const wrong = new P2PSyncEngine(wrongStore);
    try {
      await Promise.all([first.configure(room), second.configure(room)]);
      await vi.waitFor(() => expect(second.getStatus().peers).toBe(1), { timeout: 5000 });

      const firstEdit = workspace('<p>Hello A</p>');
      await firstStore.apply(firstEdit);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await first.forceSync();
      for (const provider of mock.providers) provider.broadcastState();
      await vi.waitFor(() => expect(secondStore.state.blocks[0]?.content).toContain('A'), { timeout: 5000 });

      const secondEdit = structuredClone(secondStore.state);
      secondEdit.blocks[0]!.content = secondEdit.blocks[0]!.content.replace('</p>', ' B</p>');
      await secondStore.apply(secondEdit);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await second.forceSync();
      for (const provider of mock.providers) provider.broadcastState();
      await vi.waitFor(() => {
        expect(firstStore.state.blocks[0]?.content).toContain('A');
        expect(firstStore.state.blocks[0]?.content).toContain('B');
        expect(secondStore.state.blocks[0]?.content).toContain('A');
        expect(secondStore.state.blocks[0]?.content).toContain('B');
        expect(firstStore.state).toEqual(secondStore.state);
      }, { timeout: 5000 });

      const wrongRoom = generateP2PRoom();
      await wrong.configure({ roomId: room.roomId, encryptionKey: wrongRoom.encryptionKey });
      await vi.waitFor(() => expect(wrong.getStatus().state).toBe('error'), { timeout: 5000 });
      expect(wrongStore.state.blocks[0]?.content).toBe('<p>Hello</p>');
    } finally {
      first.dispose();
      second.dispose();
      wrong.dispose();
    }
  });

  it('chunks large encrypted updates (e.g. cover images > 32 KB) and reassembles them identically on peers', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();
    const firstStore = new MemoryStore(workspace(), persisted);
    const secondStore = new MemoryStore(workspace(), persisted);
    const first = new P2PSyncEngine(firstStore);
    const second = new P2PSyncEngine(secondStore);
    try {
      await Promise.all([first.configure(room), second.configure(room)]);
      await vi.waitFor(() => expect(second.getStatus().peers).toBe(1), { timeout: 5000 });

      // Simulate a ~72 KB multi-chunk cover image asset that exceeds MAX_ENVELOPE_BYTES (32 KB)
      const largeBytes = new Uint8Array(72_000);
      for (let i = 0; i < largeBytes.length; i += 1) largeBytes[i] = (i * 31) & 0xff;
      const digest = await crypto.subtle.digest('SHA-256', largeBytes);
      const assetId = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      const toB64 = (slice: Uint8Array): string => {
        let bin = '';
        for (let i = 0; i < slice.length; i += 1) bin += String.fromCharCode(slice[i]!);
        return btoa(bin);
      };
      const chunks = [
        toB64(largeBytes.subarray(0, 24_576)),
        toB64(largeBytes.subarray(24_576, 49_152)),
        toB64(largeBytes.subarray(49_152)),
      ];
      const next = structuredClone(firstStore.state);
      next.pages[0]!.cover = `asset:${assetId}`;
      next.assets = [{ id: assetId, mime: 'image/webp', size: largeBytes.byteLength, chunks }];
      await firstStore.apply(next);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await first.forceSync();
      for (const provider of mock.providers) provider.broadcastState();

      await vi.waitFor(() => {
        expect(secondStore.state.pages[0]?.cover).toBe(`asset:${assetId}`);
        expect(secondStore.state.assets?.[0]?.chunks).toEqual(chunks);
      }, { timeout: 5000 });
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it('skips full snapshots on idle ticks when changeToken is unchanged and wakes up on external token changes', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();

    let token = '1:0';
    let snapshotCalls = 0;
    let tokenCalls = 0;
    const firstStore = new MemoryStore(workspace(), persisted);
    const originalSnapshot = firstStore.snapshot.bind(firstStore);
    firstStore.snapshot = async () => {
      snapshotCalls += 1;
      return originalSnapshot();
    };
    firstStore.changeToken = async () => {
      tokenCalls += 1;
      return token;
    };

    const secondStore = new MemoryStore(workspace(), persisted);
    const first = new P2PSyncEngine(firstStore);
    const second = new P2PSyncEngine(secondStore);
    try {
      await Promise.all([first.configure(room), second.configure(room)]);
      await vi.waitFor(() => expect(second.getStatus().peers).toBe(1), { timeout: 5000 });

      const callsAfterInit = snapshotCalls;
      const tokensAfterInit = tokenCalls;
      // Wait past one 1000ms idle poll tick — token is checked, but snapshot must NOT run.
      await new Promise((resolve) => setTimeout(resolve, 1250));
      expect(tokenCalls).toBeGreaterThan(tokensAfterInit);
      expect(snapshotCalls).toBe(callsAfterInit);

      // Simulate an external MCP write (PRAGMA data_version bumps without local-mutation event).
      firstStore.state.pages[0]!.title = 'External MCP edit';
      token = '2:0';
      await vi.waitFor(() => {
        expect(snapshotCalls).toBe(callsAfterInit + 1);
      }, { timeout: 2500 });
      await vi.waitFor(() => {
        for (const provider of mock.providers) provider.broadcastState();
        expect(secondStore.state.pages[0]?.title).toBe('External MCP edit');
      }, { timeout: 5000 });
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it('coalesces a burst of local-mutation events into a single debounced snapshot', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();

    let token = '1:0';
    let snapshotCalls = 0;
    const store = new MemoryStore(workspace(), persisted);
    const originalSnapshot = store.snapshot.bind(store);
    store.snapshot = async () => {
      snapshotCalls += 1;
      return originalSnapshot();
    };
    store.changeToken = async () => token;

    const engine = new P2PSyncEngine(store);
    try {
      await engine.configure(room);
      const callsAfterInit = snapshotCalls;
      for (let i = 1; i <= 10; i += 1) {
        store.state.blocks[0]!.content = `<p>Burst ${i}</p>`;
        token = `1:${i}`;
        window.dispatchEvent(new Event('al-dafter:local-mutation'));
      }
      await vi.waitFor(() => {
        expect(snapshotCalls).toBe(callsAfterInit + 1);
      }, { timeout: 1500 });
      // Wait another 250ms to confirm no extra trailing snapshots fire.
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(snapshotCalls).toBe(callsAfterInit + 1);
    } finally {
      engine.dispose();
    }
  });

  it('publishes existing local state including locked sidebar sections when PeerJS fallback connects without y-webrtc signaling', async () => {
    mock.webrtcOnline = false;
    const room = generateP2PRoom();
    const lock = {
      salt: 'a'.repeat(32),
      hash: 'b'.repeat(64),
      iterations: 100_000,
      updatedAt: 1_750_000_000_000,
    };
    const desktopState = workspace('<p>Desktop secret</p>');
    desktopState.workspaceSettings = {
      sidebarGroups: [{ id: 'private', name: 'Private', pageIds: ['page-1'], passwordLock: lock }],
    };
    const mobileState = workspace('<p>Desktop secret</p>');
    mobileState.workspaceSettings = {
      sidebarGroups: [{ id: 'private', name: 'Private', pageIds: ['page-1'] }],
    };

    const desktopStore = new MemoryStore(desktopState);
    const mobileStore = new MemoryStore(mobileState);
    const desktop = new P2PSyncEngine(desktopStore);
    const mobile = new P2PSyncEngine(mobileStore);
    try {
      await Promise.all([desktop.configure(room), mobile.configure(room)]);
      // Trigger the 2s PeerJS fallback on both peers when y-webrtc signaling is unreachable.
      await vi.waitFor(() => {
        expect(mock.peerJsInstances.length).toBe(2);
      }, { timeout: 4000 });
      // Relay wire updates between the two PeerJS transport docs.
      await vi.waitFor(() => {
        const [a, b] = mock.peerJsInstances;
        Y.applyUpdate(b.options.doc, Y.encodeStateAsUpdate(a.options.doc), 'peerjs');
        Y.applyUpdate(a.options.doc, Y.encodeStateAsUpdate(b.options.doc), 'peerjs');
        expect(mobileStore.state.workspaceSettings?.sidebarGroups?.[0]?.passwordLock).toEqual(lock);
      }, { timeout: 4000 });
    } finally {
      desktop.dispose();
      mobile.dispose();
    }
  });

  it('skips WebRTC/PeerJS transport startup while offline and reconnects cleanly when back online', async () => {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
    const room = generateP2PRoom();
    const store = new MemoryStore(workspace('<p>Offline note</p>'));
    const engine = new P2PSyncEngine(store);
    try {
      await engine.configure(room);
      expect(engine.getStatus().state).toBe('offline');
      expect(mock.providers).toHaveLength(0);
      expect(mock.peerJsInstances).toHaveLength(0);

      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => {
        expect(mock.providers).toHaveLength(1);
      }, { timeout: 2000 });

      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
      window.dispatchEvent(new Event('offline'));
      expect(mock.providers).toHaveLength(0);
      expect(engine.getStatus().state).toBe('offline');
    } finally {
      engine.dispose();
    }
  });
});
