import { Capacitor } from '@capacitor/core';
import * as Y from 'yjs';
import { PeerJsRoomTransport } from './peerjs-transport.js';
import { WebRtcRoomTransport } from './webrtc-transport.js';
import { randomPeerToken, type SyncPeerTransport } from './p2p-framing.js';
import { applySnapshotToDoc, normalizeWorkspaceSettings, snapshotFromDoc } from '../shared/crdt.js';
import { decryptP2PPacket, deriveP2PRoomKey, encryptP2PPacket } from '../shared/p2p-crypto.js';
import { p2pRoomName } from '../shared/p2p.js';
import type { AppSettings, P2PDeviceKind, P2PIceServerConfig, P2PPeerDevice, P2PRoomCredentials, P2PSyncStatus, WorkspaceSnapshot } from '../shared/types.js';
import type { ALDafterApi } from '../shared/api.js';
import { isMobilePlatform } from './viewport.js';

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

export const DEFAULT_SIGNALING_SERVERS = ['wss://y-webrtc-eu.fly.dev'];
export const DEFAULT_STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:global.stun.twilio.com:3478'];

const MSG_HELLO_SV = 0x01;
const MSG_DELTA = 0x02;
const MSG_PEER_INFO = 0x03;
const MSG_PING = 0x04;
const MSG_PONG = 0x05;
const DEFAULT_CONNECTED_DEBOUNCE_MS = 1_500;
const DEFAULT_OFFLINE_DEBOUNCE_MS = 6_000;
const TYPING_QUIET_WINDOW_MS = 1_400;
const HIDDEN_POLL_INTERVAL_MS = 15_000;
const HIDDEN_HEARTBEAT_INTERVAL_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const PEER_STALE_TIMEOUT_MS = 26_000;
const PEER_TAG_RE = /^[a-z0-9]{8,32}$/i;

const ALLOWED_PEER_KINDS = new Set<P2PDeviceKind>(['desktop', 'mobile', 'web']);
const ALLOWED_PEER_PLATFORMS = new Set([
  'Windows', 'Linux', 'macOS', 'Desktop',
  'Android', 'iOS', 'Mobile',
  'Web browser', 'Browser',
]);

/**
 * Coarse local device category shared ONLY inside AES-256-GCM encrypted P2P
 * DataChannels (never in plaintext signaling; zero hostnames, IPs, or device IDs).
 */
export function detectLocalDeviceInfo(): { kind: P2PDeviceKind; platform: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const hasDesktopBridge = typeof window !== 'undefined' && Boolean((window as { alDafter?: unknown }).alDafter);
  let isNativeMobile = false;
  try { isNativeMobile = Capacitor.isNativePlatform(); } catch { isNativeMobile = false; }

  if (isNativeMobile || (!hasDesktopBridge && isMobilePlatform())) {
    if (/android/i.test(ua)) return { kind: 'mobile', platform: 'Android' };
    if (/iphone|ipad|ipod|ios/i.test(ua)) return { kind: 'mobile', platform: 'iOS' };
    return { kind: 'mobile', platform: 'Mobile' };
  }
  if (hasDesktopBridge) {
    if (/win/i.test(ua)) return { kind: 'desktop', platform: 'Windows' };
    if (/mac/i.test(ua)) return { kind: 'desktop', platform: 'macOS' };
    if (/linux|x11/i.test(ua)) return { kind: 'desktop', platform: 'Linux' };
    return { kind: 'desktop', platform: 'Desktop' };
  }
  return { kind: 'web', platform: 'Web browser' };
}

export interface PeerDeviceMeta {
  kind: P2PDeviceKind;
  platform: string;
  /** Optional anonymous per-session random token (never hardware ID/IP/hostname) for multi-transport deduplication. */
  tag?: string;
}

export function encodePeerInfoPayload(info: PeerDeviceMeta): Uint8Array {
  const kind: P2PDeviceKind = ALLOWED_PEER_KINDS.has(info.kind) ? info.kind : 'unknown';
  const platform = ALLOWED_PEER_PLATFORMS.has(info.platform) ? info.platform : 'Paired device';
  const tag = typeof info.tag === 'string' && PEER_TAG_RE.test(info.tag) ? info.tag : undefined;
  return new TextEncoder().encode(JSON.stringify(tag ? { kind, platform, tag } : { kind, platform }));
}

export function decodePeerInfoPayload(bytes: Uint8Array): PeerDeviceMeta | null {
  if (bytes.byteLength === 0 || bytes.byteLength > 256) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as { kind?: unknown; platform?: unknown; tag?: unknown };
    if (typeof parsed?.kind !== 'string' || !ALLOWED_PEER_KINDS.has(parsed.kind as P2PDeviceKind)) return null;
    const kind = parsed.kind as P2PDeviceKind;
    const platform = typeof parsed.platform === 'string' && ALLOWED_PEER_PLATFORMS.has(parsed.platform)
      ? parsed.platform
      : (kind === 'desktop' ? 'Desktop' : kind === 'mobile' ? 'Mobile' : 'Web browser');
    const tag = typeof parsed.tag === 'string' && PEER_TAG_RE.test(parsed.tag) ? parsed.tag : undefined;
    return tag ? { kind, platform, tag } : { kind, platform };
  } catch {
    return null;
  }
}

export function validateSignalingUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'wss:') return parsed.href;
    // Allow plain ws:// strictly for local loopback or private LAN testing/self-hosted LAN signaling.
    if (parsed.protocol === 'ws:') {
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (
        host === 'localhost'
        || host === '127.0.0.1'
        || host === '::1'
        || host.startsWith('192.168.')
        || host.startsWith('10.')
      ) {
        return parsed.href;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function validateIceServer(entry: P2PIceServerConfig): RTCIceServer | null {
  const urls = typeof entry?.urls === 'string' ? entry.urls.trim() : '';
  if (!urls || !/^(stuns?|turns?):[^\s]+$/i.test(urls)) return null;
  const result: RTCIceServer = { urls };
  if (typeof entry.username === 'string' && entry.username.trim()) result.username = entry.username.trim();
  if (typeof entry.credential === 'string' && entry.credential.trim()) result.credential = entry.credential.trim();
  return result;
}

function resolveSignalingUrls(custom?: string[]): string[] {
  if (!Array.isArray(custom) || custom.length === 0) return [...DEFAULT_SIGNALING_SERVERS];
  const valid = custom.map(validateSignalingUrl).filter((item): item is string => Boolean(item));
  return valid.length > 0 ? Array.from(new Set(valid)) : [...DEFAULT_SIGNALING_SERVERS];
}

function resolveIceServers(custom?: P2PIceServerConfig[]): RTCIceServer[] {
  const base = DEFAULT_STUN_SERVERS.map((urls): RTCIceServer => ({ urls }));
  if (!Array.isArray(custom) || custom.length === 0) return base;
  const valid = custom.map(validateIceServer).filter((item): item is RTCIceServer => Boolean(item));
  return valid.length > 0 ? [...valid, ...base] : base;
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

function encodeTypedPayload(type: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + body.byteLength);
  out[0] = type;
  out.set(body, 1);
  return out;
}

function isNonEmptyYjsUpdate(update: Uint8Array): boolean {
  // An empty Yjs update encodes as 2 zero bytes ([0, 0]).
  return update.byteLength > 2;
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

export interface P2PSyncEngineOptions {
  allowBackgroundReconnect?: boolean;
  /** Override idle debounce delay while connected (defaults to 900ms to prevent typing lag). */
  localDebounceMs?: number;
  /** Override idle debounce delay when no peers are online (defaults to 5000ms). */
  offlineDebounceMs?: number;
}

export class P2PSyncEngine {
  private doc = new Y.Doc();
  private webrtc: SyncPeerTransport | null = null;
  private peerJs: SyncPeerTransport | null = null;
  private peerJsTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly localDeviceTag = randomPeerToken(8);
  private readonly webrtcPeers = new Set<string>();
  private readonly peerJsPeers = new Set<string>();
  private readonly greetedPeers = new Set<string>();
  private readonly peerInfoById = new Map<string, PeerDeviceMeta>();
  /** Tracks remote devices announced via encrypted MSG_PEER_INFO (including relayed peers) keyed by anonymous session tag. */
  private readonly relayedDevicesByTag = new Map<string, { kind: P2PDeviceKind; platform: string; viaPeerId: string; lastSeen: number }>();
  private readonly peerLastSeen = new Map<string, number>();
  private roomKey: CryptoKey | null = null;
  private credentials: P2PRoomCredentials | null = null;
  private configSignature = '';
  private readonly listeners = new Set<(status: P2PSyncStatus) => void>();
  private readonly store: P2PSyncStore;
  private status: P2PSyncStatus = { state: 'offline', peers: 0, lastSyncedAt: null, message: null, peerDevices: [] };
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private localDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private applyingRemote = false;
  private localSyncQueued = false;
  private localDirty = false;
  private lastSyncedToken: string | null = null;
  private localMutationVersion = 0;
  private processingIncoming = Promise.resolve();
  private localPollQueue = Promise.resolve();
  private disposed = false;
  private decryptionError = false;
  private lastTypingActivityAt = 0;
  private lastHiddenPollAt = 0;
  private lastHiddenHeartbeatAt = 0;
  private readonly allowBackgroundReconnect: boolean;
  private readonly localDebounceMs: number;
  private readonly offlineDebounceMs: number;

  constructor(store: P2PSyncStore, options?: P2PSyncEngineOptions) {
    this.store = store;
    this.allowBackgroundReconnect = Boolean(options?.allowBackgroundReconnect);
    this.localDebounceMs = options?.localDebounceMs ?? DEFAULT_CONNECTED_DEBOUNCE_MS;
    this.offlineDebounceMs = options?.offlineDebounceMs ?? DEFAULT_OFFLINE_DEBOUNCE_MS;
    window.addEventListener('offline', this.handleOffline);
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('al-dafter:local-mutation', this.handleLocalMutation);
    window.addEventListener('al-dafter:typing-activity', this.handleTypingActivity);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  getStatus(): P2PSyncStatus {
    return { ...this.status, peerDevices: this.status.peerDevices ? [...this.status.peerDevices] : [] };
  }

  subscribe(listener: (status: P2PSyncStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => this.listeners.delete(listener);
  }

  private totalPeers(): number {
    return this.buildPeerDevices().length;
  }

  private buildPeerDevices(): P2PPeerDevice[] {
    const order: Record<P2PDeviceKind, number> = { desktop: 0, mobile: 1, web: 2, unknown: 3 };
    const ids = Array.from(new Set([...this.webrtcPeers, ...this.peerJsPeers]));
    const byKey = new Map<string, P2PPeerDevice>();
    for (const peerId of ids) {
      const info = this.peerInfoById.get(peerId);
      const dedupKey = info?.tag ? `tag:${info.tag}` : `peer:${peerId}`;
      const existing = byKey.get(dedupKey);
      // Prefer direct WebRTC peer entry or known metadata when the same device is connected on both transports.
      if (!existing || (existing.kind === 'unknown' && info && info.kind !== 'unknown')) {
        byKey.set(dedupKey, {
          peerId: info?.tag ?? peerId,
          kind: info?.kind ?? 'unknown',
          platform: info?.platform ?? 'Paired device',
        });
      }
    }
    const now = Date.now();
    for (const [tag, relayed] of this.relayedDevicesByTag) {
      if (tag === this.localDeviceTag) continue;
      if (now - relayed.lastSeen > PEER_STALE_TIMEOUT_MS * 2) continue;
      if (!this.webrtcPeers.has(relayed.viaPeerId) && !this.peerJsPeers.has(relayed.viaPeerId)) continue;
      const dedupKey = `tag:${tag}`;
      if (!byKey.has(dedupKey)) {
        byKey.set(dedupKey, { peerId: tag, kind: relayed.kind, platform: relayed.platform });
      }
    }
    return Array.from(byKey.values())
      .sort((a, b) => (order[a.kind] - order[b.kind]) || a.platform.localeCompare(b.platform) || a.peerId.localeCompare(b.peerId));
  }

  private transportForPeer(peerId: string): SyncPeerTransport | null {
    if (this.webrtcPeers.has(peerId) && this.webrtc) return this.webrtc;
    if (this.peerJsPeers.has(peerId) && this.peerJs) return this.peerJs;
    return null;
  }

  private activeTransports(): SyncPeerTransport[] {
    const out: SyncPeerTransport[] = [];
    if (this.webrtc && this.webrtcPeers.size > 0) out.push(this.webrtc);
    if (this.peerJs && this.peerJsPeers.size > 0) out.push(this.peerJs);
    return out;
  }

  async configure(credentials: P2PRoomCredentials | null): Promise<void> {
    if (this.disposed) return;
    if (!credentials) {
      if (this.credentials) {
        this.stopTransports();
        await this.processingIncoming;
        await this.pollLocal(false);
        await this.persistNow();
      }
      this.credentials = null;
      this.configSignature = '';
      this.decryptionError = false;
      this.roomKey = null;
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }

    const nextSig = JSON.stringify({
      roomId: credentials.roomId,
      encryptionKey: credentials.encryptionKey,
      signalingUrls: resolveSignalingUrls(credentials.signalingUrls),
      iceServers: resolveIceServers(credentials.iceServers),
    });
    if (this.configSignature === nextSig && this.webrtc) return;

    if (this.credentials) {
      this.stopTransports();
      await this.processingIncoming;
      await this.pollLocal(false);
      await this.persistNow();
    }
    this.stopTransports();
    this.doc.destroy();
    this.doc = new Y.Doc();
    this.webrtcPeers.clear();
    this.peerJsPeers.clear();
    this.greetedPeers.clear();
    this.peerInfoById.clear();
    this.relayedDevicesByTag.clear();
    this.peerLastSeen.clear();
    this.processingIncoming = Promise.resolve();
    this.localPollQueue = Promise.resolve();
    this.localSyncQueued = false;
    this.localDirty = false;
    this.lastSyncedToken = null;
    this.credentials = credentials;
    this.configSignature = nextSig;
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
    this.startTransports();
    // Idle external-write poller (e.g. local MCP writes): skips work while typing debounce is active,
    // during active keystrokes, or when changeToken is unchanged, and sleeps at 15s cadence when hidden.
    this.pollTimer = setInterval(() => {
      if (this.localDebounceTimer) return;
      const now = Date.now();
      const quietWindow = Math.min(TYPING_QUIET_WINDOW_MS, this.localDebounceMs);
      if (now - this.lastTypingActivityAt < quietWindow) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (now - this.lastHiddenPollAt < HIDDEN_POLL_INTERVAL_MS) return;
        this.lastHiddenPollAt = now;
      }
      void this.pollLocal(false);
    }, 1000);
    // Encrypted liveness heartbeat: detects silent/backgrounded mobile sockets
    // promptly so stale half-open connections never accumulate as phantom duplicates.
    // When hidden with zero connected peers, sleep at 30s cadence to save CPU/battery
    // while keeping WebRTC signaling alive so mobile wakes Desktop immediately.
    this.heartbeatTimer = setInterval(() => {
      if (this.disposed || !this.credentials || !this.roomKey) return;
      const now = Date.now();
      const allPeers = Array.from(new Set([...this.webrtcPeers, ...this.peerJsPeers]));
      if (allPeers.length === 0 && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        if (now - this.lastHiddenHeartbeatAt < HIDDEN_HEARTBEAT_INTERVAL_MS) return;
        this.lastHiddenHeartbeatAt = now;
      }
      for (const peerId of allPeers) {
        const lastSeen = this.peerLastSeen.get(peerId) ?? now;
        if (now - lastSeen > PEER_STALE_TIMEOUT_MS) {
          this.evictPeer(peerId);
          continue;
        }
        void this.sendPingToPeer(peerId);
      }
      // Re-announce our encrypted device metadata periodically so relayed peers stay fresh.
      if (allPeers.length > 0) void this.broadcastPeerInfo();
      let prunedRelayed = false;
      for (const [tag, entry] of Array.from(this.relayedDevicesByTag)) {
        if (now - entry.lastSeen > PEER_STALE_TIMEOUT_MS * 2) {
          this.relayedDevicesByTag.delete(tag);
          prunedRelayed = true;
        }
      }
      if (prunedRelayed) this.setStatus({ peers: this.totalPeers() });
    }, HEARTBEAT_INTERVAL_MS);
    // Background tray resilience: if a paired desktop instance sits hidden with
    // zero peers for a long stretch and a public signaling socket silently drops,
    // periodically heal the signaling connection so mobile edits arrive immediately.
    this.keepaliveTimer = setInterval(() => {
      if (this.disposed || !this.credentials || !navigator.onLine) return;
      if (!this.allowBackgroundReconnect && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (this.totalPeers() === 0 && this.webrtc) {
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
    if (this.totalPeers() > 0 && isNonEmptyYjsUpdate(update)) {
      void this.broadcastDelta(update);
    }
  };

  private async sendHelloToPeer(peerId: string): Promise<void> {
    const key = this.roomKey;
    const transport = this.transportForPeer(peerId);
    if (!key || !transport || this.disposed) return;
    const sv = Y.encodeStateVector(this.doc);
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_HELLO_SV, sv), key);
    if (this.disposed || this.roomKey !== key) return;
    this.greetedPeers.add(peerId);
    transport.sendToPeer(peerId, packet);
    void this.sendPeerInfoToPeer(peerId);
  }

  private async sendPeerInfoToPeer(peerId: string): Promise<void> {
    const key = this.roomKey;
    const transport = this.transportForPeer(peerId);
    if (!key || !transport || this.disposed) return;
    const infoBytes = encodePeerInfoPayload({ ...detectLocalDeviceInfo(), tag: this.localDeviceTag });
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_PEER_INFO, infoBytes), key);
    if (this.disposed || this.roomKey !== key) return;
    transport.sendToPeer(peerId, packet);
  }

  private async broadcastPeerInfo(): Promise<void> {
    const key = this.roomKey;
    const transports = this.activeTransports();
    if (!key || transports.length === 0 || this.disposed) return;
    const infoBytes = encodePeerInfoPayload({ ...detectLocalDeviceInfo(), tag: this.localDeviceTag });
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_PEER_INFO, infoBytes), key);
    if (this.disposed || this.roomKey !== key) return;
    for (const transport of transports) transport.broadcast(packet);
  }

  private async sendPingToPeer(peerId: string): Promise<void> {
    const key = this.roomKey;
    const transport = this.transportForPeer(peerId);
    if (!key || !transport || this.disposed) return;
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_PING, new Uint8Array(0)), key);
    if (this.disposed || this.roomKey !== key) return;
    transport.sendToPeer(peerId, packet);
  }

  private async sendPongToPeer(peerId: string): Promise<void> {
    const key = this.roomKey;
    const transport = this.transportForPeer(peerId);
    if (!key || !transport || this.disposed) return;
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_PONG, new Uint8Array(0)), key);
    if (this.disposed || this.roomKey !== key) return;
    transport.sendToPeer(peerId, packet);
  }

  private evictPeer(peerId: string): void {
    const wasWebrtc = this.webrtcPeers.has(peerId);
    const wasPeerJs = this.peerJsPeers.has(peerId);
    if (wasWebrtc) this.webrtc?.closePeer?.(peerId);
    if (wasPeerJs) this.peerJs?.closePeer?.(peerId);
    if (this.webrtcPeers.has(peerId)) this.handlePeerLeft('webrtc', peerId);
    if (this.peerJsPeers.has(peerId)) this.handlePeerLeft('peerjs', peerId);
  }

  private evictSupersededConnections(currentPeerId: string, tag: string): void {
    const inWebrtc = this.webrtcPeers.has(currentPeerId);
    const inPeerJs = this.peerJsPeers.has(currentPeerId);
    for (const [otherId, meta] of Array.from(this.peerInfoById)) {
      if (otherId === currentPeerId || meta.tag !== tag) continue;
      // Only close an older socket on the SAME transport (e.g. a phone reconnected with a fresh clientId).
      if ((inWebrtc && this.webrtcPeers.has(otherId)) || (inPeerJs && this.peerJsPeers.has(otherId))) {
        this.evictPeer(otherId);
      }
    }
  }

  private async sendDeltaToPeer(peerId: string, update: Uint8Array): Promise<void> {
    const key = this.roomKey;
    const transport = this.transportForPeer(peerId);
    if (!key || !transport || this.disposed || !isNonEmptyYjsUpdate(update)) return;
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_DELTA, update), key);
    if (this.disposed || this.roomKey !== key) return;
    transport.sendToPeer(peerId, packet);
  }

  private async broadcastDelta(update: Uint8Array): Promise<void> {
    const key = this.roomKey;
    const transports = this.activeTransports();
    if (!key || transports.length === 0 || this.disposed || !isNonEmptyYjsUpdate(update)) return;
    const packet = await encryptP2PPacket(encodeTypedPayload(MSG_DELTA, update), key);
    if (this.disposed || this.roomKey !== key) return;
    for (const transport of transports) transport.broadcast(packet);
    this.setStatus({ state: this.totalPeers() > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
  }

  private handleIncomingPacket(peerId: string, packet: Uint8Array): void {
    const key = this.roomKey;
    const credentials = this.credentials;
    if (!key || !credentials || this.disposed) return;
    this.peerLastSeen.set(peerId, Date.now());

    this.processingIncoming = this.processingIncoming.then(async () => {
      if (this.disposed || this.credentials !== credentials || this.roomKey !== key) return;
      await this.localPollQueue;
      if (this.disposed || this.credentials !== credentials || this.roomKey !== key) return;

      let plaintext: Uint8Array;
      try {
        plaintext = await decryptP2PPacket(packet, key);
      } catch {
        this.decryptionError = true;
        this.setStatus({ state: 'error', message: 'A peer sent an update that could not be decrypted.' });
        return;
      }
      if (this.disposed || this.credentials !== credentials || plaintext.byteLength === 0) return;

      const msgType = plaintext[0];
      const body = plaintext.subarray(1);

      if (msgType === MSG_PING) {
        void this.sendPongToPeer(peerId);
        return;
      }
      if (msgType === MSG_PONG) {
        return;
      }
      if (msgType === MSG_PEER_INFO) {
        const info = decodePeerInfoPayload(body);
        if (info) {
          // Ignore our own peer info if relayed back by a host.
          if (info.tag && info.tag === this.localDeviceTag) return;
          const existing = this.peerInfoById.get(peerId);
          // If this transport peerId already belongs to a DIFFERENT tag (e.g. a PeerJS host relaying
          // another client's MSG_PEER_INFO), record the relayed device separately instead of overwriting the host!
          if (existing?.tag && info.tag && existing.tag !== info.tag) {
            this.relayedDevicesByTag.set(info.tag, {
              kind: info.kind,
              platform: info.platform,
              viaPeerId: peerId,
              lastSeen: Date.now(),
            });
          } else {
            this.peerInfoById.set(peerId, info);
            if (info.tag) {
              this.relayedDevicesByTag.delete(info.tag);
              this.evictSupersededConnections(peerId, info.tag);
            }
          }
          this.setStatus({ peers: this.totalPeers() });
        }
        return;
      }

      // Capture pre-remote baseline and mutation version BEFORE awaiting async work so
      // any local mutation that completes during sync is rebased cleanly against pre-remote state.
      this.applyingRemote = true;
      const mutationVersion = this.localMutationVersion;
      let localBaseline: Y.Doc | null = null;
      let baselineVector: Uint8Array = new Uint8Array();
      let shouldRebase = false;
      try {
        await this.pollLocalInternal(false);
        if (this.credentials !== credentials || this.disposed) return;
        localBaseline = new Y.Doc();
        Y.applyUpdate(localBaseline, Y.encodeStateAsUpdate(this.doc));
        baselineVector = Y.encodeStateVector(this.doc);

        if (msgType === MSG_HELLO_SV) {
          let diff: Uint8Array;
          try {
            diff = Y.encodeStateAsUpdate(this.doc, body);
          } catch {
            this.setStatus({ state: 'error', message: 'A peer sent an invalid sync state vector.' });
            return;
          }
          if (isNonEmptyYjsUpdate(diff)) {
            this.setStatus({ state: 'syncing', message: null });
            await this.sendDeltaToPeer(peerId, diff);
          }
          if (!this.greetedPeers.has(peerId)) {
            await this.sendHelloToPeer(peerId);
          }
          this.setStatus({ state: this.totalPeers() > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
          return;
        }

        if (msgType === MSG_DELTA) {
          let applied = false;
          this.setStatus({ state: 'syncing', message: null });
          if (isNonEmptyYjsUpdate(body)) {
            Y.applyUpdate(this.doc, body, 'remote');
            applied = true;
          }
          if (this.localMutationVersion === mutationVersion) {
            if (applied) await this.materializeRemoteInternal();
          } else {
            this.localSyncQueued = true;
            shouldRebase = true;
          }
        }
      } catch (error) {
        this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      } finally {
        this.applyingRemote = false;
        if (!shouldRebase || this.disposed || this.credentials !== credentials) {
          localBaseline?.destroy();
          localBaseline = null;
        }
      }
      if (this.localSyncQueued && localBaseline) {
        await this.flushQueuedLocal(localBaseline, baselineVector);
      } else {
        localBaseline?.destroy();
        if (this.localSyncQueued && !this.disposed && this.credentials === credentials) {
          this.localSyncQueued = false;
          void this.pollLocal(false);
        }
      }
    }).catch((error: unknown) => {
      if (!this.disposed && this.credentials === credentials) {
        this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      }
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

  private handlePeerJoined(source: 'webrtc' | 'peerjs', peerId: string): void {
    if (this.disposed) return;
    if (source === 'webrtc') {
      this.webrtcPeers.add(peerId);
      if (this.peerJsTimer) {
        clearTimeout(this.peerJsTimer);
        this.peerJsTimer = null;
      }
    } else {
      this.peerJsPeers.add(peerId);
    }
    this.peerLastSeen.set(peerId, Date.now());
    this.greetedPeers.delete(peerId);
    const peers = this.totalPeers();
    this.setStatus({
      state: 'syncing',
      peers,
      lastSyncedAt: this.status.lastSyncedAt ?? Date.now(),
      message: null,
    });
    // Flush any edits made while offline, then initiate 1-RTT State-Vector diff handshake.
    void this.pollLocal(false).then(() => this.sendHelloToPeer(peerId));
  }

  private handlePeerLeft(source: 'webrtc' | 'peerjs', peerId: string): void {
    if (source === 'webrtc') this.webrtcPeers.delete(peerId);
    else this.peerJsPeers.delete(peerId);
    this.greetedPeers.delete(peerId);
    if (!this.webrtcPeers.has(peerId) && !this.peerJsPeers.has(peerId)) {
      this.peerInfoById.delete(peerId);
      this.peerLastSeen.delete(peerId);
      for (const [tag, entry] of Array.from(this.relayedDevicesByTag)) {
        if (entry.viaPeerId === peerId) this.relayedDevicesByTag.delete(tag);
      }
    }
    const peers = this.totalPeers();
    this.setStatus({
      state: peers > 0 ? 'synced' : navigator.onLine ? 'waiting' : 'offline',
      peers,
      message: null,
    });
    if (peers === 0 && !this.peerJs && !this.peerJsTimer && this.shouldUsePeerJsFallback()) {
      this.peerJsTimer = setTimeout(() => this.startPeerJsFallback(), 2500);
    }
  }

  private shouldUsePeerJsFallback(): boolean {
    if (!this.credentials) return false;
    // When the user explicitly configures a custom/local signaling URL (e.g. LAN or local test),
    // stay on their configured signaling server instead of dialing PeerJS's public cloud broker.
    return !this.credentials.signalingUrls || this.credentials.signalingUrls.length === 0;
  }

  private startTransports(): void {
    if (!this.credentials || this.webrtc) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }
    const signalingUrls = resolveSignalingUrls(this.credentials.signalingUrls);
    const iceServers = resolveIceServers(this.credentials.iceServers);
    const transport = new WebRtcRoomTransport({
      roomTopic: p2pRoomName(this.credentials.roomId),
      signalingUrls,
      iceServers,
      onPeerConnected: (peerId) => this.handlePeerJoined('webrtc', peerId),
      onPeerDisconnected: (peerId) => this.handlePeerLeft('webrtc', peerId),
      onMessage: (peerId, payload) => this.handleIncomingPacket(peerId, payload),
      onSignalingStatus: (connected) => {
        if (this.disposed) return;
        const peers = this.totalPeers();
        this.setStatus({
          state: peers > 0 ? 'synced' : connected || navigator.onLine ? 'waiting' : 'offline',
          peers,
          message: null,
        });
      },
      onError: (message) => this.setStatus({ state: 'error', message }),
    });
    this.webrtc = transport;
    transport.start();
    this.setStatus({ state: 'waiting', peers: this.totalPeers(), message: null });
    if (this.shouldUsePeerJsFallback()) {
      this.peerJsTimer = setTimeout(() => this.startPeerJsFallback(), 2500);
    }
  }

  private startPeerJsFallback(): void {
    this.peerJsTimer = null;
    if (!this.credentials || this.peerJs || this.webrtcPeers.size > 0 || this.disposed) return;
    const iceServers = resolveIceServers(this.credentials.iceServers);
    this.peerJs = new PeerJsRoomTransport({
      roomId: this.credentials.roomId,
      iceServers,
      onPeerConnected: (peerId) => this.handlePeerJoined('peerjs', peerId),
      onPeerDisconnected: (peerId) => this.handlePeerLeft('peerjs', peerId),
      onMessage: (peerId, payload) => this.handleIncomingPacket(peerId, payload),
      onError: (message) => this.setStatus({ state: 'error', message }),
    });
    this.peerJs.start();
  }

  private stopTransports(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.keepaliveTimer) clearInterval(this.keepaliveTimer);
    if (this.persistTimer) clearTimeout(this.persistTimer);
    if (this.localDebounceTimer) clearTimeout(this.localDebounceTimer);
    if (this.peerJsTimer) clearTimeout(this.peerJsTimer);
    this.localDebounceTimer = null;
    this.peerJsTimer = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.webrtc?.stop();
    this.webrtc = null;
    this.webrtcPeers.clear();
    this.peerJsPeers.clear();
    this.greetedPeers.clear();
    this.peerInfoById.clear();
    this.relayedDevicesByTag.clear();
    this.peerLastSeen.clear();
    this.pollTimer = null;
    this.heartbeatTimer = null;
    this.keepaliveTimer = null;
    this.persistTimer = null;
    this.doc.off('update', this.handleDocUpdate);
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
      if (!this.credentials) return;
      const roomId = this.credentials.roomId;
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
      this.setStatus({ state: this.totalPeers() > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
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
      if (!this.disposed && this.credentials === credentials) {
        this.setStatus({ state: 'error', message: error instanceof Error ? error.message : String(error) });
      }
    });
    this.localPollQueue = run;
    return run;
  }

  private readonly handleTypingActivity = (): void => {
    this.lastTypingActivityAt = Date.now();
    // Push back any pending debounced vault snapshot while the user is actively typing
    // so full-vault CRDT encoding never contends with keystrokes or Backspace.
    if (this.localDebounceTimer && this.credentials && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
      clearTimeout(this.localDebounceTimer);
      const delay = this.totalPeers() > 0 ? this.localDebounceMs : this.offlineDebounceMs;
      this.localDebounceTimer = setTimeout(() => {
        this.localDebounceTimer = null;
        void this.pollLocal(false);
      }, delay);
    }
  };

  private readonly handleLocalMutation = (): void => {
    this.localMutationVersion += 1;
    this.localDirty = true;
    if (this.applyingRemote) {
      this.localSyncQueued = true;
      return;
    }
    if (!this.credentials) return;
    if (this.localDebounceTimer) clearTimeout(this.localDebounceTimer);
    // Avoid blocking the UI thread while actively typing: wait for a pause before snapshotting,
    // and defer even longer when no peers are connected (flushed immediately on peer connect or close).
    const delay = this.totalPeers() > 0 ? this.localDebounceMs : this.offlineDebounceMs;
    this.localDebounceTimer = setTimeout(() => {
      this.localDebounceTimer = null;
      void this.pollLocal(false);
    }, delay);
  };

  /** Immediately flush any pending debounced local edits into the Yjs doc and persist to storage. */
  async flushLocalNow(): Promise<void> {
    if (!this.credentials || this.disposed) return;
    await this.processingIncoming;
    await this.pollLocal(false);
    await this.persistNow();
  }

  async forceSync(): Promise<void> {
    if (!this.credentials) return;
    await this.processingIncoming;
    await this.pollLocal(true);
    this.setStatus({ state: 'syncing', message: null });
    const peerIds = Array.from(new Set([...this.webrtcPeers, ...this.peerJsPeers]));
    for (const peerId of peerIds) {
      this.greetedPeers.delete(peerId);
      await this.sendHelloToPeer(peerId);
    }
    await this.persistNow();
    this.setStatus({ state: peerIds.length > 0 ? 'synced' : 'waiting', lastSyncedAt: Date.now(), message: null });
  }

  reconnect(): void {
    if (!this.credentials) return;
    this.decryptionError = false;
    this.webrtc?.stop();
    this.webrtc = null;
    this.peerJs?.stop();
    this.peerJs = null;
    if (this.peerJsTimer) {
      clearTimeout(this.peerJsTimer);
      this.peerJsTimer = null;
    }
    this.webrtcPeers.clear();
    this.peerJsPeers.clear();
    this.greetedPeers.clear();
    this.peerInfoById.clear();
    this.relayedDevicesByTag.clear();
    this.peerLastSeen.clear();
    this.startTransports();
    this.setStatus({ state: navigator.onLine ? 'waiting' : 'offline', peers: 0, message: null });
  }

  private readonly handleOffline = (): void => {
    if (this.peerJsTimer) {
      clearTimeout(this.peerJsTimer);
      this.peerJsTimer = null;
    }
    this.webrtc?.stop();
    this.webrtc = null;
    this.peerJs?.stop();
    this.peerJs = null;
    this.webrtcPeers.clear();
    this.peerJsPeers.clear();
    this.greetedPeers.clear();
    this.peerInfoById.clear();
    this.relayedDevicesByTag.clear();
    this.peerLastSeen.clear();
    this.setStatus({ state: 'offline', peers: 0, message: null });
  };

  private readonly handleOnline = (): void => {
    if (!navigator.onLine) return;
    if (!this.credentials) {
      this.setStatus({ state: 'offline', peers: 0, message: null });
      return;
    }
    if (this.webrtc) this.reconnect();
    else {
      this.startTransports();
      this.setStatus({ state: 'waiting', peers: 0, message: null });
    }
  };

  handleSystemResume(): void {
    if (this.disposed || !this.credentials || !navigator.onLine) return;
    if (this.totalPeers() > 0) {
      void this.forceSync();
    } else if (this.webrtc) {
      this.reconnect();
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed || !this.credentials) return;
    if (document.visibilityState === 'hidden') {
      // Flush debounced local edits immediately when backgrounding so no edits are lost.
      void this.flushLocalNow();
      return;
    }
    if (document.visibilityState === 'visible') {
      this.handleSystemResume();
    }
  };

  private setStatus(patch: Partial<P2PSyncStatus>): void {
    if (this.decryptionError && patch.state !== 'error') return;
    this.status = { ...this.status, ...patch, peerDevices: this.buildPeerDevices() };
    const detail = this.getStatus();
    for (const listener of this.listeners) listener(detail);
    window.dispatchEvent(new CustomEvent('al-dafter:p2p-status', { detail }));
  }

  dispose(): void {
    this.disposed = true;
    this.stopTransports();
    this.doc.destroy();
    this.listeners.clear();
    window.removeEventListener('offline', this.handleOffline);
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('al-dafter:local-mutation', this.handleLocalMutation);
    window.removeEventListener('al-dafter:typing-activity', this.handleTypingActivity);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }
}
