import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const mock = vi.hoisted(() => ({ rooms: new Map<string, Set<any>>(), providers: [] as any[] }));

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
    start(): void {}
    stop(): void {}
  },
}));

import { P2PSyncEngine, type P2PSyncStore } from '../src/renderer/p2p-sync.js';
import { applySnapshotToDoc } from '../src/shared/crdt.js';
import { generateP2PRoom } from '../src/shared/p2p.js';
import type { WorkspaceSnapshot } from '../src/shared/types.js';

class MemoryStore implements P2PSyncStore {
  constructor(public state: WorkspaceSnapshot, private persisted: Uint8Array | null = null, private initialized = true) {}
  async loadState(): Promise<Uint8Array | null> { return this.persisted; }
  async saveState(): Promise<void> {}
  async snapshot(): Promise<WorkspaceSnapshot> { return structuredClone(this.state); }
  async apply(snapshot: WorkspaceSnapshot): Promise<void> { this.state = structuredClone(snapshot); }
  async isInitialized(): Promise<boolean> { return this.initialized; }
  async markInitialized(): Promise<void> { this.initialized = true; }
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
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { visibilityState: 'visible' } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
});

afterEach(() => {
  mock.rooms.clear();
  mock.providers = [];
});

describe('P2P sync engine', () => {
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
      await first.forceSync();
      for (const provider of mock.providers) provider.broadcastState();
      await vi.waitFor(() => expect(secondStore.state.blocks[0]?.content).toContain('A'), { timeout: 5000 });

      const secondEdit = structuredClone(secondStore.state);
      secondEdit.blocks[0]!.content = secondEdit.blocks[0]!.content.replace('</p>', ' B</p>');
      await secondStore.apply(secondEdit);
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
});
