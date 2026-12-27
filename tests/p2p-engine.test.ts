import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { splitSyncFrames, SyncFrameReassembler } from '../src/renderer/p2p-framing.js';

const WEBRTC_HARD_SCTP_LIMIT = 256 * 1024;

const mock = vi.hoisted(() => ({
  webrtcRooms: new Map<string, Set<any>>(),
  webrtcInstances: [] as any[],
  webrtcOnline: true,
  peerJsRooms: new Map<string, Set<any>>(),
  peerJsInstances: [] as any[],
  maxWireFrameSeen: 0,
  totalFramesSent: 0,
}));

vi.mock('../src/renderer/webrtc-transport.js', () => {
  let seq = 0;
  class MockWebRtcRoomTransport {
    public readonly peerId = `webrtc-${++seq}`;
    public readonly peers = new Map<string, MockWebRtcRoomTransport>();
    public readonly reassemblers = new Map<string, SyncFrameReassembler>();
    public started = false;

    constructor(public readonly options: {
      roomTopic: string;
      signalingUrls: string[];
      iceServers: RTCIceServer[];
      onPeerConnected: (peerId: string) => void;
      onPeerDisconnected: (peerId: string) => void;
      onMessage: (peerId: string, payload: Uint8Array) => void;
      onSignalingStatus?: (connected: boolean) => void;
      onError: (message: string) => void;
    }) {
      mock.webrtcInstances.push(this);
    }

    start(): void {
      if (this.started) return;
      this.started = true;
      const room = mock.webrtcRooms.get(this.options.roomTopic) ?? new Set();
      const existing = Array.from(room) as MockWebRtcRoomTransport[];
      room.add(this);
      mock.webrtcRooms.set(this.options.roomTopic, room);
      if (mock.webrtcOnline) {
        queueMicrotask(() => {
          if (!this.started) return;
          this.options.onSignalingStatus?.(true);
          for (const peer of existing) {
            if (!peer.started) continue;
            this.peers.set(peer.peerId, peer);
            peer.peers.set(this.peerId, this);
            this.options.onPeerConnected(peer.peerId);
            peer.options.onPeerConnected(this.peerId);
          }
        });
      }
    }

    peerCount(): number { return this.peers.size; }

    private deliver(target: MockWebRtcRoomTransport, payload: Uint8Array): void {
      const frames = splitSyncFrames(payload);
      for (const frame of frames) {
        mock.totalFramesSent += 1;
        if (frame.byteLength > mock.maxWireFrameSeen) mock.maxWireFrameSeen = frame.byteLength;
        // Enforce Chromium's real 256 KB WebRTC SCTP DataChannel message limit!
        if (frame.byteLength >= WEBRTC_HARD_SCTP_LIMIT) {
          throw new Error(`WebRTC DataChannel frame exceeded 256 KB SCTP limit (${frame.byteLength} bytes)`);
        }
        queueMicrotask(() => {
          if (!target.started) return;
          let reassembler = target.reassemblers.get(this.peerId);
          if (!reassembler) {
            reassembler = new SyncFrameReassembler();
            target.reassemblers.set(this.peerId, reassembler);
          }
          const assembled = reassembler.push(frame);
          if (assembled) target.options.onMessage(this.peerId, assembled);
        });
      }
    }

    sendToPeer(peerId: string, payload: Uint8Array): void {
      const target = this.peers.get(peerId);
      if (target?.started) this.deliver(target, payload);
    }

    broadcast(payload: Uint8Array): void {
      for (const target of this.peers.values()) {
        if (target.started) this.deliver(target, payload);
      }
    }

    stop(): void {
      this.started = false;
      mock.webrtcInstances = mock.webrtcInstances.filter((item) => item !== this);
      const room = mock.webrtcRooms.get(this.options.roomTopic);
      room?.delete(this);
      if (room?.size === 0) mock.webrtcRooms.delete(this.options.roomTopic);
      for (const [remoteId, remote] of Array.from(this.peers)) {
        this.peers.delete(remoteId);
        remote.peers.delete(this.peerId);
        remote.reassemblers.delete(this.peerId);
        remote.options.onPeerDisconnected(this.peerId);
      }
      this.reassemblers.clear();
    }
  }
  return { WebRtcRoomTransport: MockWebRtcRoomTransport };
});

vi.mock('../src/renderer/peerjs-transport.js', () => {
  let seq = 0;
  class MockPeerJsRoomTransport {
    public readonly peerId = `pjs-${++seq}`;
    public readonly peers = new Map<string, MockPeerJsRoomTransport>();
    public started = false;

    constructor(public readonly options: {
      roomId: string;
      iceServers?: RTCIceServer[];
      onPeerConnected: (peerId: string) => void;
      onPeerDisconnected: (peerId: string) => void;
      onMessage: (peerId: string, payload: Uint8Array) => void;
      onError: (message: string) => void;
    }) {
      mock.peerJsInstances.push(this);
    }

    start(): void {
      if (this.started) return;
      this.started = true;
      const room = mock.peerJsRooms.get(this.options.roomId) ?? new Set();
      const existing = Array.from(room) as MockPeerJsRoomTransport[];
      room.add(this);
      mock.peerJsRooms.set(this.options.roomId, room);
      queueMicrotask(() => {
        if (!this.started) return;
        for (const peer of existing) {
          if (!peer.started) continue;
          this.peers.set(peer.peerId, peer);
          peer.peers.set(this.peerId, this);
          this.options.onPeerConnected(peer.peerId);
          peer.options.onPeerConnected(this.peerId);
        }
      });
    }

    peerCount(): number { return this.peers.size; }

    sendToPeer(peerId: string, payload: Uint8Array): void {
      const target = this.peers.get(peerId);
      if (target?.started) {
        queueMicrotask(() => { if (target.started) target.options.onMessage(this.peerId, payload); });
      }
    }

    broadcast(payload: Uint8Array): void {
      for (const target of this.peers.values()) {
        if (target.started) {
          queueMicrotask(() => { if (target.started) target.options.onMessage(this.peerId, payload); });
        }
      }
    }

    stop(): void {
      this.started = false;
      mock.peerJsInstances = mock.peerJsInstances.filter((item) => item !== this);
      const room = mock.peerJsRooms.get(this.options.roomId);
      room?.delete(this);
      if (room?.size === 0) mock.peerJsRooms.delete(this.options.roomId);
      for (const [remoteId, remote] of Array.from(this.peers)) {
        this.peers.delete(remoteId);
        remote.peers.delete(this.peerId);
        remote.options.onPeerDisconnected(this.peerId);
      }
    }
  }
  return { PeerJsRoomTransport: MockPeerJsRoomTransport };
});

import { P2PSyncEngine, validateIceServer, validateSignalingUrl, type P2PSyncStore } from '../src/renderer/p2p-sync.js';
import { applySnapshotToDoc } from '../src/shared/crdt.js';
import { generateP2PRoom } from '../src/shared/p2p.js';
import * as p2pCrypto from '../src/shared/p2p-crypto.js';
import type { WorkspaceSnapshot } from '../src/shared/types.js';

class MemoryStore implements P2PSyncStore {
  onApply: (() => void) | null = null;
  constructor(public state: WorkspaceSnapshot, private persisted: Uint8Array | null = null, private initialized = true) {}
  async loadState(): Promise<Uint8Array | null> { return this.persisted; }
  async saveState(_roomId: string, data: Uint8Array): Promise<void> { this.persisted = data; }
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
  mock.webrtcRooms.clear();
  mock.webrtcInstances = [];
  mock.webrtcOnline = true;
  mock.peerJsRooms.clear();
  mock.peerJsInstances = [];
  mock.maxWireFrameSeen = 0;
  mock.totalFramesSent = 0;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { visibilityState: 'visible' } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
});

afterEach(() => {
  mock.webrtcRooms.clear();
  mock.webrtcInstances = [];
  mock.webrtcOnline = true;
  mock.peerJsRooms.clear();
  mock.peerJsInstances = [];
});

describe('P2P sync engine (state-vector diff + 16 KB chunking)', () => {
  it('restores an existing room instead of deleting it with the current workspace', async () => {
    const room = generateP2PRoom();
    const target = workspace('<p>Target room content</p>');
    target.pages[0]!.title = 'Target room page';
    const targetDoc = new Y.Doc();
    applySnapshotToDoc(targetDoc, target);
    const persisted = Y.encodeStateAsUpdate(targetDoc);
    targetDoc.destroy();
    const store = new MemoryStore(workspace('<p>Current room content</p>'), persisted, false);
    const engine = new P2PSyncEngine(store, { localDebounceMs: 50, offlineDebounceMs: 50 });
    try {
      await engine.configure(room);
      expect(store.state.pages[0]?.title).toBe('Target room page');
      expect(store.state.blocks[0]?.content).toContain('Target room content');
      expect(store.state.blocks[0]?.content).not.toContain('Current room content');
    } finally {
      engine.dispose();
    }
  });

  it('syncs a > 320 KB 50-page workspace without exceeding WebRTC 256 KB SCTP frame limits and delivers edits after disconnect/reconnect', async () => {
    const room = generateP2PRoom();
    const big = workspace('<p>Seed</p>');
    for (let i = 0; i < 50; i += 1) {
      const pageId = `big-page-${i}`;
      big.pages.push({
        ...big.pages[0]!,
        id: pageId,
        title: `Large Sync Page ${i}`,
        position: i + 1,
      });
      // ~7 KB of unique text per page -> > 350 KB total Yjs payload!
      const uniqueChunk = `Page ${i} content `.repeat(450);
      big.blocks.push({
        ...big.blocks[0]!,
        id: `big-block-${i}`,
        pageId,
        content: `<p>${uniqueChunk}</p>`,
      });
    }

    const firstStore = new MemoryStore(big, null, true);
    const secondStore = new MemoryStore(workspace('<p>Seed</p>'), null, true);
    const first = new P2PSyncEngine(firstStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    const second = new P2PSyncEngine(secondStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    try {
      await first.configure(room);
      await second.configure(room);

      await vi.waitFor(() => {
        expect(secondStore.state.pages.length).toBe(51);
        expect(secondStore.state.blocks.some((b) => b.id === 'big-block-49')).toBe(true);
      }, { timeout: 8000 });

      // Every single wire frame must remain well below WebRTC's 256 KB SCTP cap.
      expect(mock.maxWireFrameSeen).toBeGreaterThan(0);
      expect(mock.maxWireFrameSeen).toBeLessThanOrEqual(16_384 + 14);

      // Simulate Peer B going offline (app closed), Peer A adding a new page, then Peer B reopening!
      second.dispose();
      const offlineAdded = structuredClone(firstStore.state);
      offlineAdded.pages.push({ ...offlineAdded.pages[0]!, id: 'after-disconnect', title: 'Created While Offline', position: 99 });
      offlineAdded.blocks.push({ ...offlineAdded.blocks[0]!, id: 'after-disconnect-blk', pageId: 'after-disconnect', content: '<p>Missed while closed</p>' });
      firstStore.state = offlineAdded;
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await first.flushLocalNow();

      const secondReopened = new P2PSyncEngine(secondStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
      try {
        await secondReopened.configure(room);
        await vi.waitFor(() => {
          expect(secondStore.state.pages.some((p) => p.id === 'after-disconnect' && p.title === 'Created While Offline')).toBe(true);
          expect(secondStore.state.blocks.some((b) => b.id === 'after-disconnect-blk' && b.content.includes('Missed while closed'))).toBe(true);
        }, { timeout: 6000 });
      } finally {
        secondReopened.dispose();
      }
    } finally {
      first.dispose();
      second.dispose();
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
    const engine = new P2PSyncEngine(store, { localDebounceMs: 50, offlineDebounceMs: 50 });
    let releaseDecryption!: () => void;
    let decryptionStarted!: () => void;
    const gate = new Promise<void>((resolve) => { releaseDecryption = resolve; });
    const started = new Promise<void>((resolve) => { decryptionStarted = resolve; });
    const decrypt = p2pCrypto.decryptP2PPacket;
    const spy = vi.spyOn(p2pCrypto, 'decryptP2PPacket').mockImplementationOnce(async (...args) => {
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
      const delta = Y.encodeStateAsUpdate(remote, baselineVector);
      remote.destroy();
      const plain = new Uint8Array(1 + delta.byteLength);
      plain[0] = 0x02;
      plain.set(delta, 1);
      const packet = await p2pCrypto.encryptP2PPacket(plain, key);
      mock.webrtcInstances[0]!.options.onMessage('remote-peer', packet);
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

  it('merges two peers over encrypted diffs and isolates a wrong-key peer', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();
    const firstStore = new MemoryStore(workspace(), persisted);
    const secondStore = new MemoryStore(workspace(), persisted);
    const wrongStore = new MemoryStore(workspace(), persisted);
    const first = new P2PSyncEngine(firstStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    const second = new P2PSyncEngine(secondStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    const wrong = new P2PSyncEngine(wrongStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    try {
      await Promise.all([first.configure(room), second.configure(room)]);
      await vi.waitFor(() => expect(second.getStatus().peers).toBe(1), { timeout: 5000 });

      const firstEdit = workspace('<p>Hello A</p>');
      await firstStore.apply(firstEdit);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await first.forceSync();
      await vi.waitFor(() => expect(secondStore.state.blocks[0]?.content).toContain('A'), { timeout: 5000 });

      const secondEdit = structuredClone(secondStore.state);
      secondEdit.blocks[0]!.content = secondEdit.blocks[0]!.content.replace('</p>', ' B</p>');
      await secondStore.apply(secondEdit);
      window.dispatchEvent(new Event('al-dafter:local-mutation'));
      await second.forceSync();
      await vi.waitFor(() => {
        expect(firstStore.state.blocks[0]?.content).toContain('A');
        expect(firstStore.state.blocks[0]?.content).toContain('B');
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

  it('chunks large encrypted assets (> 72 KB) and reassembles them identically on peers', async () => {
    const room = generateP2PRoom();
    const baseline = new Y.Doc();
    applySnapshotToDoc(baseline, workspace());
    const persisted = Y.encodeStateAsUpdate(baseline);
    baseline.destroy();
    const firstStore = new MemoryStore(workspace(), persisted);
    const secondStore = new MemoryStore(workspace(), persisted);
    const first = new P2PSyncEngine(firstStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    const second = new P2PSyncEngine(secondStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    try {
      await Promise.all([first.configure(room), second.configure(room)]);
      await vi.waitFor(() => expect(second.getStatus().peers).toBe(1), { timeout: 5000 });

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

      await vi.waitFor(() => {
        expect(secondStore.state.pages[0]?.cover).toBe(`asset:${assetId}`);
        expect(secondStore.state.assets?.[0]?.chunks).toEqual(chunks);
      }, { timeout: 5000 });
    } finally {
      first.dispose();
      second.dispose();
    }
  });

  it('defers full snapshots during active typing bursts and flushes immediately on flushLocalNow', async () => {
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

    // With no peers online and default offline debounce (5s), rapid typing fires ZERO mid-typing snapshots!
    const engine = new P2PSyncEngine(store, { localDebounceMs: 800, offlineDebounceMs: 5000 });
    try {
      await engine.configure(room);
      const callsAfterInit = snapshotCalls;
      for (let i = 1; i <= 25; i += 1) {
        store.state.blocks[0]!.content = `<p>Typing ${i}</p>`;
        token = `1:${i}`;
        window.dispatchEvent(new Event('al-dafter:local-mutation'));
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(snapshotCalls).toBe(callsAfterInit);

      // Explicit flush (e.g. window close / page hide) persists immediately!
      await engine.flushLocalNow();
      expect(snapshotCalls).toBe(callsAfterInit + 1);
    } finally {
      engine.dispose();
    }
  });

  it('publishes existing local state including locked sidebar sections when PeerJS fallback connects without direct WebRTC signaling', async () => {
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
    const desktop = new P2PSyncEngine(desktopStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    const mobile = new P2PSyncEngine(mobileStore, { localDebounceMs: 50, offlineDebounceMs: 50 });
    try {
      await Promise.all([desktop.configure(room), mobile.configure(room)]);
      await vi.waitFor(() => {
        expect(mock.peerJsInstances.length).toBe(2);
      }, { timeout: 4500 });
      await vi.waitFor(() => {
        expect(mobileStore.state.workspaceSettings?.sidebarGroups?.[0]?.passwordLock).toEqual(lock);
      }, { timeout: 4500 });
    } finally {
      desktop.dispose();
      mobile.dispose();
    }
  });

  it('skips transport startup while offline and validates configurable signaling/TURN URLs', async () => {
    expect(validateSignalingUrl('wss://signal.example.com')).toBe('wss://signal.example.com/');
    expect(validateSignalingUrl('ws://127.0.0.1:4444')).toBe('ws://127.0.0.1:4444/');
    expect(validateSignalingUrl('ws://public.example.com')).toBeNull();
    expect(validateIceServer({ urls: 'turn:relay.example.com:3478', username: 'u', credential: 'p' })).toEqual({
      urls: 'turn:relay.example.com:3478',
      username: 'u',
      credential: 'p',
    });
    expect(validateIceServer({ urls: 'https://invalid.example.com' })).toBeNull();

    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
    const room = generateP2PRoom();
    const store = new MemoryStore(workspace('<p>Offline note</p>'));
    const engine = new P2PSyncEngine(store);
    try {
      await engine.configure(room);
      expect(engine.getStatus().state).toBe('offline');
      expect(mock.webrtcInstances).toHaveLength(0);
      expect(mock.peerJsInstances).toHaveLength(0);

      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
      window.dispatchEvent(new Event('online'));
      await vi.waitFor(() => {
        expect(mock.webrtcInstances).toHaveLength(1);
      }, { timeout: 2000 });

      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
      window.dispatchEvent(new Event('offline'));
      expect(mock.webrtcInstances).toHaveLength(0);
      expect(engine.getStatus().state).toBe('offline');
    } finally {
      engine.dispose();
    }
  });
});
