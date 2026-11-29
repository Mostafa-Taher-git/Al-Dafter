import * as Y from 'yjs';
import { WebrtcProvider } from 'y-webrtc';
import { PeerJsRoomTransport } from './peerjs-transport.js';
import { applySnapshotToDoc, snapshotFromDoc } from '../shared/crdt.js';
import { deriveP2PRoomKey, decryptP2PUpdate, encryptP2PUpdate, type EncryptedUpdate } from '../shared/p2p-crypto.js';
import { p2pRoomName } from '../shared/p2p.js';
import type { P2PRoomCredentials, P2PSyncStatus, WorkspaceSnapshot } from '../shared/types.js';
import type { ALDafterApi } from '../shared/api.js';

export interface P2PSyncStore {
  loadState(roomId: string): Promise<Uint8Array | null>;
  saveState(roomId: string, state: Uint8Array): Promise<void>;
  snapshot(): Promise<WorkspaceSnapshot>;
  apply(snapshot: WorkspaceSnapshot): Promise<void>;
  isInitialized(): Promise<boolean>;
  markInitialized(): Promise<void>;
}

const SIGNALING_SERVERS = ['wss://signaling.yjs.dev', 'wss://y-webrtc-eu.fly.dev'];
const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'];

function isEnvelope(value: unknown): value is EncryptedUpdate {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && typeof (value as EncryptedUpdate).id === 'string'
    && typeof (value as EncryptedUpdate).iv === 'string'
    && typeof (value as EncryptedUpdate).data === 'string';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export function createApiP2PStore(api: ALDafterApi): P2PSyncStore {
  return {
    loadState: async (roomId) => {
      const value = await api.p2p.loadState(roomId);
      return value ? base64ToBytes(value) : null;
    },
    saveState: async (roomId, state) => api.p2p.saveState(roomId, bytesToBase64(state)),
    snapshot: () => api.p2p.snapshot(),
    apply: (snapshot) => api.p2p.apply(snapshot),
    isInitialized: () => api.p2p.isInitialized(),
    markInitialized: () => api.p2p.markInitialized(),
  };
}

export class P2PSyncEngine {
  private doc = new Y.Doc();
  private wire = new Y.Doc();
  private envelopes: Y.Array<unknown> | null = null;
  private provider: WebrtcProvider | null = null;
  private peerJs: PeerJsRoomTransport | null = null;
  private peerJsTimer: ReturnType<typeof setTimeout> | null = null;
  private yWebrtcPeers = 0;
  private peerJsPeers = 0;
  private roomKey: CryptoKey | null = null;
  private credentials: P2PRoomCredentials | null = null;
  private readonly seen = new Set<string>();
  private readonly listeners = new Set<(status: P2PSyncStatus) => void>();
  private readonly store: P2PSyncStore;
  private status: P2PSyncStatus = { state: 'offline', peers: 0, lastSyncedAt: null, message: null };
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private materializeTimer: ReturnType<typeof setTimeout> | null = null;
  private applyingRemote = false;
  private processingEnvelopes = Promise.resolve();
  private disposed = false;

  constructor(store: P2PSyncStore) {
    this.store = store;
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener('online', this.handleOnline);
  }

  getStatus(): P2PSyncStatus {
    return { ...this.status };
  }

  subscribe(listener: (status: P2PSyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  async configure(credentials: P2PRoomCredentials | null): Promise<void> {
    if (this.disposed) return;
    if (!credentials) {
      this.stopProvider();
      this.credentials = null;
      this.roomKey = null;
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }
    if (this.credentials?.roomId === credentials.roomId && this.credentials.encryptionKey === credentials.encryptionKey && this.provider) return;
    this.stopProvider();
    this.credentials = credentials;
    this.roomKey = await deriveP2PRoomKey(credentials.encryptionKey, credentials.roomId);
    if (this.disposed || this.credentials !== credentials) return;

    const persisted = await this.store.loadState(credentials.roomId);
    if (persisted) Y.applyUpdate(this.doc, persisted, 'persisted');
    const local = await this.store.snapshot();
    const initialized = await this.store.isInitialized();
    if (!initialized && local.pages.length === 0 && snapshotFromDoc(this.doc).pages.length > 0) {
      await this.store.apply(snapshotFromDoc(this.doc));
    }
    applySnapshotToDoc(this.doc, local);
    await this.store.markInitialized();

    this.attachDocUpdateHandler();
    this.attachWireObserver();
    this.startProvider();
    this.pollTimer = setInterval(() => void this.pollLocal(), 1000);
    window.dispatchEvent(new CustomEvent('al-dafter:p2p-status', { detail: this.getStatus() }));
  }

  private attachDocUpdateHandler(): void {
    this.doc.off('update', this.handleDocUpdate);
    this.doc.on('update', this.handleDocUpdate);
  }

  private readonly handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === 'remote' || origin === 'persisted' || !this.credentials || !this.roomKey) return;
    this.schedulePersist();
    void this.publishUpdate(update);
  };

  private readonly handleWireChange = (): void => this.processWireEnvelopes();

  private attachWireObserver(): void {
    this.envelopes = this.wire.getArray<unknown>('envelopes');
    this.envelopes.observeDeep(this.handleWireChange);
    this.processWireEnvelopes();
  }

  private processWireEnvelopes(): void {
    const key = this.roomKey;
    if (!this.envelopes || !key) return;
    const pending = this.envelopes.toArray().filter((item): item is EncryptedUpdate => isEnvelope(item) && !this.seen.has(item.id));
    if (pending.length === 0) return;
    this.processingEnvelopes = this.processingEnvelopes.then(async () => {
      for (const envelope of pending) {
        if (this.seen.has(envelope.id)) continue;
        this.seen.add(envelope.id);
        try {
          const update = await decryptP2PUpdate(envelope, key);
          this.applyingRemote = true;
          Y.applyUpdate(this.doc, update, 'remote');
          this.setStatus({ state: 'syncing', message: null });
          this.scheduleMaterialize();
        } catch {
          this.setStatus({ state: 'error', message: 'A peer sent an update that could not be decrypted.' });
        } finally {
          this.applyingRemote = false;
        }
      }
    });
  }

  private async publishUpdate(update: Uint8Array): Promise<void> {
    if (!this.roomKey || !this.envelopes) return;
    const envelope = await encryptP2PUpdate(update, this.roomKey);
    this.seen.add(envelope.id);
    this.envelopes.push([envelope]);
  }

  private async publishSnapshot(): Promise<void> {
    if (!this.roomKey || !this.credentials) return;
    await this.publishUpdate(Y.encodeStateAsUpdate(this.doc));
    this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
  }

  private startProvider(): void {
    if (!this.credentials || this.provider) return;
    const provider = new WebrtcProvider(p2pRoomName(this.credentials.roomId), this.wire, {
      password: this.credentials.encryptionKey,
      signaling: SIGNALING_SERVERS,
      maxConns: 40,
      peerOpts: { config: { iceServers: STUN_SERVERS.map((urls) => ({ urls })) } },
    });
    this.provider = provider;
    provider.on('status', ({ connected }) => {
      if (connected) {
        this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', message: null });
        void this.publishSnapshot();
      } else {
        this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', message: null });
      }
    });
    provider.on('synced', ({ synced }) => {
      if (synced && this.status.peers > 0) this.setStatus({ state: 'synced', lastSyncedAt: Date.now(), message: null });
    });
    provider.on('peers', ({ added, removed, webrtcPeers, bcPeers }) => {
      this.yWebrtcPeers = new Set([...webrtcPeers, ...bcPeers]).size;
      const peers = Math.max(this.yWebrtcPeers, this.peerJsPeers);
      if (peers > 0 && this.peerJsTimer) {
        clearTimeout(this.peerJsTimer);
        this.peerJsTimer = null;
      }
      this.setStatus({ state: peers > 0 ? 'synced' : navigator.onLine ? 'waiting' : 'offline', peers, lastSyncedAt: peers > 0 ? this.status.lastSyncedAt ?? Date.now() : this.status.lastSyncedAt, message: null });
      if (added.length > 0) void this.publishSnapshot();
      if (removed.length > 0 && peers === 0) this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', peers: 0, message: null });
    });
    this.peerJsTimer = setTimeout(() => this.startPeerJsFallback(), 5000);
  }

  private startPeerJsFallback(): void {
    this.peerJsTimer = null;
    if (!this.credentials || this.peerJs || this.yWebrtcPeers > 0 || this.disposed) return;
    this.peerJs = new PeerJsRoomTransport({
      roomId: this.credentials.roomId,
      doc: this.wire,
      onPeers: (peers) => {
        this.peerJsPeers = peers;
        this.setStatus({ state: peers > 0 ? 'synced' : navigator.onLine ? 'waiting' : 'offline', peers: Math.max(peers, this.yWebrtcPeers), message: null });
      },
      onError: (message) => this.setStatus({ state: 'error', message }),
    });
    this.peerJs.start();
  }

  private stopProvider(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    if (this.materializeTimer) clearTimeout(this.materializeTimer);
    if (this.peerJsTimer) clearTimeout(this.peerJsTimer);
    this.peerJsTimer = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.yWebrtcPeers = 0;
    this.peerJsPeers = 0;
    this.pollTimer = null;
    this.persistTimer = null;
    this.materializeTimer = null;
    this.provider?.destroy();
    this.provider = null;
    this.doc.off('update', this.handleDocUpdate);
    this.envelopes?.unobserveDeep(this.handleWireChange);
    this.envelopes = null;
  }

  private schedulePersist(): void {
    if (!this.credentials || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const roomId = this.credentials!.roomId;
      void this.store.saveState(roomId, Y.encodeStateAsUpdate(this.doc)).catch(() => undefined);
    }, 300);
  }

  private scheduleMaterialize(): void {
    if (this.materializeTimer) return;
    this.materializeTimer = setTimeout(() => {
      this.materializeTimer = null;
      void this.materializeRemote();
    }, 120);
  }

  private async materializeRemote(): Promise<void> {
    if (this.applyingRemote || !this.credentials) return;
    try {
      await this.store.apply(snapshotFromDoc(this.doc));
      await this.store.saveState(this.credentials.roomId, Y.encodeStateAsUpdate(this.doc));
      this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
      window.dispatchEvent(new Event('al-dafter:p2p-synced'));
    } catch (error) {
      this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  private async pollLocal(): Promise<void> {
    if (this.applyingRemote || !this.credentials || document.visibilityState === 'hidden') return;
    try {
      const snapshot = await this.store.snapshot();
      if (!this.applyingRemote) applySnapshotToDoc(this.doc, snapshot);
    } catch (error) {
      this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  async forceSync(): Promise<void> {
    if (!this.credentials) return;
    await this.pollLocal();
    this.setStatus({ state: 'syncing', message: null });
    await this.publishSnapshot();
  }

  reconnect(): void {
    if (!this.credentials) return;
    this.provider?.destroy();
    this.provider = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.yWebrtcPeers = 0;
    this.peerJsPeers = 0;
    this.startProvider();
    this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', peers: 0, message: null });
  }

  private readonly handleOffline = (): void => this.setStatus({ state: 'offline', message: null });

  private readonly handleOnline = (): void => {
    if (!navigator.onLine) return;
    if (this.provider) this.reconnect();
    else this.setStatus({ state: this.credentials ? 'waiting' : 'offline', message: null });
  };

  private setStatus(patch: Partial<P2PSyncStatus>): void {
    this.status = { ...this.status, ...patch };
    const detail = this.getStatus();
    for (const listener of this.listeners) listener(detail);
    window.dispatchEvent(new CustomEvent('al-dafter:p2p-status', { detail }));
  }

  dispose(): void {
    this.disposed = true;
    this.stopProvider();
    this.doc.destroy();
    this.wire.destroy();
    this.listeners.clear();
    window.removeEventListener('offline', this.handleOffline);
    window.removeEventListener('online', this.handleOnline);
  }
}
