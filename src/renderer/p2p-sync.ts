import * as Y from 'yjs';
import { WebrtcProvider } from 'y-webrtc';
import { PeerJsRoomTransport } from './peerjs-transport.js';
import { applySnapshotToDoc, normalizeWorkspaceSettings, snapshotFromDoc } from '../shared/crdt.js';
import { deriveP2PRoomKey, decryptP2PUpdate, encryptP2PUpdate, type EncryptedUpdate } from '../shared/p2p-crypto.js';
import { p2pRoomName } from '../shared/p2p.js';
import type { AppSettings, P2PRoomCredentials, P2PSyncStatus, WorkspaceSnapshot } from '../shared/types.js';
import type { ALDafterApi } from '../shared/api.js';

export interface P2PSyncStore {
  loadState(roomId: string): Promise<Uint8Array | null>;
  saveState(roomId: string, state: Uint8Array): Promise<void>;
  snapshot(): Promise<WorkspaceSnapshot>;
  apply(snapshot: WorkspaceSnapshot): Promise<void>;
  isInitialized(roomId: string): Promise<boolean>;
  markInitialized(roomId: string): Promise<void>;
  /** Optional O(1) change token (PRAGMA data_version + write counter) so idle timer ticks skip full snapshots. */
  changeToken?(): Promise<string>;
}

const SIGNALING_SERVERS = ['wss://y-webrtc-eu.fly.dev'];
const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'];
const MAX_ENVELOPE_BYTES = 32_768;
const MAX_BATCH_PARTS = 2048;

interface ChunkedEncryptedUpdate extends EncryptedUpdate {
  batchId?: string;
  partIndex?: number;
  partCount?: number;
}

function isEnvelope(value: unknown): value is ChunkedEncryptedUpdate {
  if (!Boolean(value) || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as ChunkedEncryptedUpdate;
  if (typeof candidate.id !== 'string' || typeof candidate.iv !== 'string' || typeof candidate.data !== 'string') return false;
  if (candidate.batchId !== undefined) {
    if (typeof candidate.batchId !== 'string' || !candidate.batchId) return false;
    if (!Number.isSafeInteger(candidate.partIndex) || !Number.isSafeInteger(candidate.partCount)) return false;
    if ((candidate.partCount ?? 0) < 1 || (candidate.partCount ?? 0) > MAX_BATCH_PARTS) return false;
    if ((candidate.partIndex ?? -1) < 0 || (candidate.partIndex ?? 0) >= (candidate.partCount ?? 0)) return false;
  }
  return true;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function randomBatchId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12))).map((byte) => byte.toString(16).padStart(2, '0')).join('');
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
    snapshot: async () => {
      const [snapshot, settings] = await Promise.all([
        api.p2p.snapshot(),
        api.settings.get<Partial<AppSettings>>('app-settings', {}),
      ]);
      const workspaceSettings = normalizeWorkspaceSettings(settings);
      return {
        ...snapshot,
        ...(settings.home ? { home: settings.home } : {}),
        ...(Array.isArray(settings.customEmoji) ? { customEmoji: settings.customEmoji } : {}),
        ...(Array.isArray(settings.coverAlbum) ? { coverAlbum: settings.coverAlbum } : {}),
        ...(Array.isArray(settings.customRingtones) ? { customRingtones: settings.customRingtones } : {}),
        ...(Array.isArray(settings.calendarEvents) ? { calendarEvents: settings.calendarEvents } : {}),
        ...(workspaceSettings ? { workspaceSettings } : {}),
      };
    },
    apply: (snapshot) => api.p2p.apply(snapshot),
    isInitialized: (roomId) => api.p2p.isInitialized(roomId),
    markInitialized: (roomId) => api.p2p.markInitialized(roomId),
    changeToken: async () => api.p2p.changeToken ? api.p2p.changeToken() : String(await api.changeVersion()),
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
  private readonly pendingBatches = new Map<string, { partCount: number; parts: Map<number, Uint8Array> }>();
  private lastPublishedStateKey: string | null = null;
  private readonly listeners = new Set<(status: P2PSyncStatus) => void>();
  private readonly store: P2PSyncStore;
  private status: P2PSyncStatus = { state: 'offline', peers: 0, lastSyncedAt: null, message: null };
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private localDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private applyingRemote = false;
  private localSyncQueued = false;
  private localDirty = false;
  private lastSyncedToken: string | null = null;
  private localMutationVersion = 0;
  private processingEnvelopes = Promise.resolve();
  private localPollQueue = Promise.resolve();
  private disposed = false;
  private decryptionError = false;
  private readonly allowBackgroundReconnect: boolean;

  constructor(store: P2PSyncStore, options?: { allowBackgroundReconnect?: boolean }) {
    this.store = store;
    this.allowBackgroundReconnect = Boolean(options?.allowBackgroundReconnect);
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('al-dafter:local-mutation', this.handleLocalMutation);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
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
      if (this.credentials) {
        this.stopProvider();
        await this.processingEnvelopes;
        await this.pollLocal();
        await this.persistNow();
      }
      this.credentials = null;
      this.decryptionError = false;
      this.roomKey = null;
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }
    if (this.credentials?.roomId === credentials.roomId && this.credentials.encryptionKey === credentials.encryptionKey && this.provider) return;
    if (this.credentials) {
      this.stopProvider();
      await this.processingEnvelopes;
      await this.pollLocal();
      await this.persistNow();
    }
    this.stopProvider();
    this.doc.destroy();
    this.wire.destroy();
    this.doc = new Y.Doc();
    this.wire = new Y.Doc();
    this.envelopes = null;
    this.seen.clear();
    this.pendingBatches.clear();
    this.lastPublishedStateKey = null;
    this.processingEnvelopes = Promise.resolve();
    this.localPollQueue = Promise.resolve();
    this.localSyncQueued = false;
    this.localDirty = false;
    this.lastSyncedToken = null;
    this.credentials = credentials;
    this.decryptionError = false;
    this.roomKey = await deriveP2PRoomKey(credentials.encryptionKey, credentials.roomId);
    if (this.disposed || this.credentials !== credentials) return;

    const persisted = await this.store.loadState(credentials.roomId);
    if (persisted) Y.applyUpdate(this.doc, persisted, 'persisted');
    const initialToken = this.store.changeToken ? await this.store.changeToken() : null;
    const local = await this.store.snapshot();
    const initialized = await this.store.isInitialized(credentials.roomId);
    if (!initialized) {
      const persistedSnapshot = snapshotFromDoc(this.doc);
      const hasPersistedWorkspace = persistedSnapshot.pages.length > 0 || persistedSnapshot.blocks.length > 0 || persistedSnapshot.databases.length > 0;
      if (hasPersistedWorkspace) await this.store.apply(persistedSnapshot);
      else applySnapshotToDoc(this.doc, local);
      await this.store.markInitialized(credentials.roomId);
      this.lastSyncedToken = this.store.changeToken ? await this.store.changeToken() : null;
    } else {
      applySnapshotToDoc(this.doc, local);
      this.lastSyncedToken = initialToken;
    }

    this.attachDocUpdateHandler();
    this.attachWireObserver();
    this.startProvider();
    this.pollTimer = setInterval(() => void this.pollLocal(false), 1000);
    // Background tray resilience: if a paired desktop instance sits hidden with
    // zero peers for a long stretch and a public signaling socket silently drops,
    // periodically heal the signaling connection so mobile edits arrive immediately.
    // On mobile/web background tabs, skip reconnect to avoid battery/radio churn.
    this.keepaliveTimer = setInterval(() => {
      if (this.disposed || !this.credentials || !navigator.onLine) return;
      if (!this.allowBackgroundReconnect && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (Math.max(this.yWebrtcPeers, this.peerJsPeers) === 0 && this.provider) {
        this.reconnect();
      }
    }, 60_000);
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
    const pending = this.envelopes.toArray().filter((item): item is ChunkedEncryptedUpdate => isEnvelope(item) && !this.seen.has(item.id));
    if (pending.length === 0) return;
    this.processingEnvelopes = this.processingEnvelopes.then(async () => {
      const credentials = this.credentials;
      if (this.disposed || !credentials) return;
      await this.localPollQueue;
      if (this.disposed || this.credentials !== credentials) return;
      this.applyingRemote = true;
      const mutationVersion = this.localMutationVersion;
      let decryptionFailed = false;
      let appliedRemoteUpdate = false;
      let localBaseline: Y.Doc | null = null;
      let baselineVector: Uint8Array = new Uint8Array();
      try {
        await this.pollLocalInternal();
        if (this.credentials !== credentials || this.disposed) return;
        localBaseline = new Y.Doc();
        Y.applyUpdate(localBaseline, Y.encodeStateAsUpdate(this.doc));
        baselineVector = Y.encodeStateVector(this.doc);
        for (const envelope of pending) {
          if (this.seen.has(envelope.id)) continue;
          this.seen.add(envelope.id);
          try {
            const decrypted = await decryptP2PUpdate(envelope, key);
            if (this.credentials !== credentials || this.disposed) return;
            if (envelope.batchId && typeof envelope.partIndex === 'number' && typeof envelope.partCount === 'number') {
              let batch = this.pendingBatches.get(envelope.batchId);
              if (!batch || batch.partCount !== envelope.partCount) {
                batch = { partCount: envelope.partCount, parts: new Map() };
                this.pendingBatches.set(envelope.batchId, batch);
              }
              batch.parts.set(envelope.partIndex, decrypted);
              if (batch.parts.size === batch.partCount) {
                const ordered: Uint8Array[] = [];
                for (let index = 0; index < batch.partCount; index += 1) {
                  const slice = batch.parts.get(index);
                  if (!slice) break;
                  ordered.push(slice);
                }
                if (ordered.length === batch.partCount) {
                  this.pendingBatches.delete(envelope.batchId);
                  Y.applyUpdate(this.doc, concatBytes(ordered), 'remote');
                  appliedRemoteUpdate = true;
                }
              }
              this.setStatus({ state: 'syncing', message: null });
            } else {
              Y.applyUpdate(this.doc, decrypted, 'remote');
              appliedRemoteUpdate = true;
              this.setStatus({ state: 'syncing', message: null });
            }
          } catch {
            decryptionFailed = true;
            this.decryptionError = true;
            this.setStatus({ state: 'error', message: 'A peer sent an update that could not be decrypted.' });
          }
        }
        if (this.localMutationVersion === mutationVersion) {
          if (!decryptionFailed && appliedRemoteUpdate) await this.materializeRemoteInternal();
        } else this.localSyncQueued = true;
      } finally {
        this.applyingRemote = false;
        if (this.disposed || this.credentials !== credentials) {
          localBaseline?.destroy();
          localBaseline = null;
        }
      }
      if (this.localSyncQueued && localBaseline) await this.flushQueuedLocal(localBaseline, baselineVector);
      else localBaseline?.destroy();
    }).catch((error: unknown) => {
      this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
    });
  }

  private async flushQueuedLocal(localBaseline: Y.Doc, baselineVector: Uint8Array): Promise<void> {
    const credentials = this.credentials;
    let baseline: Y.Doc | null = localBaseline;
    let vector = baselineVector;
    this.applyingRemote = true;
    try {
      while (this.localSyncQueued && !this.disposed && this.credentials === credentials) {
        const activeBaseline = baseline;
        if (!activeBaseline) break;
        this.localSyncQueued = false;
        const local = await this.store.snapshot();
        applySnapshotToDoc(activeBaseline, local);
        const update = Y.encodeStateAsUpdate(activeBaseline, vector);
        activeBaseline.destroy();
        baseline = null;
        if (this.disposed || this.credentials !== credentials) return;
        Y.applyUpdate(this.doc, update, 'local-snapshot');
        await this.materializeRemoteInternal();
        if (this.localSyncQueued && !this.disposed && this.credentials === credentials) {
          const next = new Y.Doc();
          Y.applyUpdate(next, Y.encodeStateAsUpdate(this.doc));
          baseline = next;
          vector = Y.encodeStateVector(this.doc);
        }
      }
    } finally {
      baseline?.destroy();
      this.applyingRemote = false;
    }
  }

  private async publishUpdate(update: Uint8Array): Promise<void> {
    const key = this.roomKey;
    const envelopes = this.envelopes;
    if (!key || !envelopes || this.disposed || update.byteLength === 0) return;
    if (update.byteLength <= MAX_ENVELOPE_BYTES) {
      const envelope = await encryptP2PUpdate(update, key);
      if (this.disposed || this.roomKey !== key || this.envelopes !== envelopes) return;
      this.seen.add(envelope.id);
      envelopes.push([envelope]);
      return;
    }
    const batchId = randomBatchId();
    const partCount = Math.ceil(update.byteLength / MAX_ENVELOPE_BYTES);
    const batch: ChunkedEncryptedUpdate[] = [];
    for (let partIndex = 0; partIndex < partCount; partIndex += 1) {
      const start = partIndex * MAX_ENVELOPE_BYTES;
      const slice = update.subarray(start, Math.min(update.byteLength, start + MAX_ENVELOPE_BYTES));
      const base = await encryptP2PUpdate(slice, key);
      if (this.disposed || this.roomKey !== key || this.envelopes !== envelopes) return;
      const envelope: ChunkedEncryptedUpdate = { ...base, batchId, partIndex, partCount };
      this.seen.add(envelope.id);
      batch.push(envelope);
    }
    this.wire.transact(() => {
      envelopes.push(batch);
    });
  }

  private async publishSnapshot(force = false): Promise<void> {
    if (!this.roomKey || !this.credentials) return;
    const stateKey = bytesToBase64(Y.encodeStateVector(this.doc));
    if (!force && this.lastPublishedStateKey === stateKey) {
      this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
      return;
    }
    this.lastPublishedStateKey = stateKey;
    await this.publishUpdate(Y.encodeStateAsUpdate(this.doc));
    this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
  }

  private startProvider(): void {
    if (!this.credentials || this.provider) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }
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
      if (added.length > 0) void this.pollLocal(false).then(() => this.publishSnapshot(true));
      if (removed.length > 0 && peers === 0) {
        this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', peers: 0, message: null });
        if (!this.peerJs && !this.peerJsTimer) this.peerJsTimer = setTimeout(() => this.startPeerJsFallback(), 2000);
      }
    });
    this.peerJsTimer = setTimeout(() => this.startPeerJsFallback(), 2000);
  }

  private startPeerJsFallback(): void {
    this.peerJsTimer = null;
    if (!this.credentials || this.peerJs || this.yWebrtcPeers > 0 || this.disposed) return;
    this.peerJs = new PeerJsRoomTransport({
      roomId: this.credentials.roomId,
      doc: this.wire,
      iceServers: STUN_SERVERS.map((urls) => ({ urls })),
      onPeers: (peers) => {
        const previous = this.peerJsPeers;
        this.peerJsPeers = peers;
        const total = Math.max(peers, this.yWebrtcPeers);
        this.setStatus({
          state: total > 0 ? 'synced' : navigator.onLine ? 'waiting' : 'offline',
          peers: total,
          lastSyncedAt: total > 0 ? this.status.lastSyncedAt ?? Date.now() : this.status.lastSyncedAt,
          message: null,
        });
        if (peers > previous) {
          void this.pollLocal(true).then(() => this.publishSnapshot(true));
        }
      },
      onError: (message) => this.setStatus({ state: 'error', message }),
    });
    this.peerJs.start();
  }

  private stopProvider(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    if (this.localDebounceTimer) clearTimeout(this.localDebounceTimer);
    if (this.peerJsTimer) clearTimeout(this.peerJsTimer);
    this.localDebounceTimer = null;
    this.peerJsTimer = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.yWebrtcPeers = 0;
    this.peerJsPeers = 0;
    this.pollTimer = null;
    this.keepaliveTimer = null;
    this.persistTimer = null;
    this.provider?.destroy();
    this.provider = null;
    this.doc.off('update', this.handleDocUpdate);
    this.envelopes?.unobserveDeep(this.handleWireChange);
    this.envelopes = null;
  }

  private async persistNow(): Promise<void> {
    if (!this.credentials) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    await this.store.saveState(this.credentials.roomId, Y.encodeStateAsUpdate(this.doc));
  }

  private schedulePersist(): void {
    if (!this.credentials || this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const roomId = this.credentials!.roomId;
      void this.store.saveState(roomId, Y.encodeStateAsUpdate(this.doc)).catch(() => undefined);
    }, 300);
  }

  private async materializeRemoteInternal(): Promise<void> {
    if (!this.credentials) return;
    try {
      const mutationBefore = this.localMutationVersion;
      await this.store.apply(snapshotFromDoc(this.doc));
      await this.store.saveState(this.credentials.roomId, Y.encodeStateAsUpdate(this.doc));
      if (this.store.changeToken && this.localMutationVersion === mutationBefore) {
        this.lastSyncedToken = await this.store.changeToken();
        this.localDirty = false;
      }
      this.setStatus({ state: this.status.peers > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
      window.dispatchEvent(new Event('al-dafter:p2p-synced'));
    } catch (error) {
      this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  private async pollLocalInternal(force = false): Promise<void> {
    const credentials = this.credentials;
    if (!credentials) return;
    let tokenBefore: string | null = null;
    if (this.store.changeToken) {
      tokenBefore = await this.store.changeToken();
      if (this.disposed || this.credentials !== credentials) return;
      if (!force && !this.localDirty && this.lastSyncedToken !== null && tokenBefore === this.lastSyncedToken) {
        return;
      }
    }
    const mutationBefore = this.localMutationVersion;
    this.localDirty = false;
    const snapshot = await this.store.snapshot();
    if (this.disposed || this.credentials !== credentials) return;
    applySnapshotToDoc(this.doc, snapshot);
    if (this.localMutationVersion === mutationBefore) {
      this.lastSyncedToken = tokenBefore;
    } else {
      this.localDirty = true;
    }
  }

  private pollLocal(force = true): Promise<void> {
    if (!this.credentials) return Promise.resolve();
    if (this.applyingRemote) return Promise.resolve();
    if (this.localDebounceTimer) {
      clearTimeout(this.localDebounceTimer);
      this.localDebounceTimer = null;
    }
    const credentials = this.credentials;
    const run = this.localPollQueue.then(async () => {
      if (this.disposed || this.credentials !== credentials) return;
      if (this.applyingRemote) return;
      await this.pollLocalInternal(force);
    }).catch((error: unknown) => {
      if (!this.disposed && this.credentials === credentials) this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
    });
    this.localPollQueue = run;
    return run;
  }

  private readonly handleLocalMutation = (): void => {
    this.localMutationVersion += 1;
    this.localDirty = true;
    if (this.applyingRemote) {
      this.localSyncQueued = true;
      return;
    }
    if (!this.credentials) return;
    if (this.localDebounceTimer) clearTimeout(this.localDebounceTimer);
    this.localDebounceTimer = setTimeout(() => {
      this.localDebounceTimer = null;
      void this.pollLocal(false);
    }, 150);
  };

  async forceSync(): Promise<void> {
    if (!this.credentials) return;
    await this.processingEnvelopes;
    await this.pollLocal();
    this.setStatus({ state: 'syncing', message: null });
    await this.publishSnapshot(true);
  }

  reconnect(): void {
    if (!this.credentials) return;
    this.decryptionError = false;
    this.provider?.destroy();
    this.provider = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.yWebrtcPeers = 0;
    this.peerJsPeers = 0;
    this.startProvider();
    this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', peers: 0, message: null });
  }

  private readonly handleOffline = (): void => {
    if (this.peerJsTimer) {
      clearTimeout(this.peerJsTimer);
      this.peerJsTimer = null;
    }
    this.provider?.destroy();
    this.provider = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.yWebrtcPeers = 0;
    this.peerJsPeers = 0;
    this.setStatus({ state: 'offline', peers: 0, message: null });
  };

  private readonly handleOnline = (): void => {
    if (!navigator.onLine) return;
    if (!this.credentials) {
      this.setStatus({ state: 'offline', message: null });
      return;
    }
    if (this.provider) this.reconnect();
    else {
      this.startProvider();
      this.setStatus({ state: 'waiting', message: null });
    }
  };

  handleSystemResume(): void {
    if (this.disposed || !this.credentials || !navigator.onLine) return;
    const activePeers = Math.max(this.yWebrtcPeers, this.peerJsPeers);
    if (activePeers > 0) {
      void this.pollLocal(false).then(() => this.publishSnapshot());
    } else if (this.provider) {
      this.reconnect();
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed || !this.credentials || document.visibilityState !== 'visible') return;
    this.handleSystemResume();
  };

  private setStatus(patch: Partial<P2PSyncStatus>): void {
    if (this.decryptionError && patch.state !== 'error') return;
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
    window.removeEventListener('al-dafter:local-mutation', this.handleLocalMutation);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }
}
