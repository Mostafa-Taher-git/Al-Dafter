import { Peer, type DataConnection } from 'peerjs';
import {
  randomPeerToken,
  splitSyncFrames,
  SyncFrameReassembler,
  toUint8Array,
  waitForChannelDrain,
  type SyncPeerTransport,
} from './p2p-framing.js';

function alphanumeric(value: string): string {
  return Array.from(value).map((character) => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

export interface PeerJsRoomOptions {
  roomId: string;
  iceServers?: RTCIceServer[];
  onPeerConnected: (peerId: string) => void;
  onPeerDisconnected: (peerId: string) => void;
  onMessage: (peerId: string, payload: Uint8Array) => void;
  onError: (message: string) => void;
}

const CLIENT_CONNECT_TIMEOUT_MS = 6_000;
const MESH_CONTROL_MAGIC_0 = 0xAD;
const MESH_CONTROL_MAGIC_1 = 0x03;

function encodeMeshRoster(peerIds: string[]): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(peerIds));
  const out = new Uint8Array(2 + json.byteLength);
  out[0] = MESH_CONTROL_MAGIC_0;
  out[1] = MESH_CONTROL_MAGIC_1;
  out.set(json, 2);
  return out;
}

function decodeMeshRoster(bytes: Uint8Array): string[] | null {
  if (bytes.byteLength < 4 || bytes[0] !== MESH_CONTROL_MAGIC_0 || bytes[1] !== MESH_CONTROL_MAGIC_1) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes.subarray(2)));
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 128).slice(0, 32);
  } catch {
    return null;
  }
}

/**
 * PeerJS mesh-capable fallback transport implementing the exact same framed
 * binary peer interface as `WebRtcRoomTransport` (16 KB chunking + backpressure).
 *
 * Host discovery + direct client-to-client mesh:
 * - One peer claims `ad<roomHex>host` and relays encrypted packets immediately.
 * - Whenever multiple clients join, the host also broadcasts opaque room-scoped
 *   PeerJS client IDs so clients establish direct PeerJS DataChannels with each
 *   other — Desktop and Laptop sync directly even if Mobile sleeps or closes.
 */
export class PeerJsRoomTransport implements SyncPeerTransport {
  private peer: Peer | null = null;
  private readonly connections = new Map<string, DataConnection>();
  private readonly sendQueues = new WeakMap<DataConnection, Promise<void>>();
  private readonly reassemblers = new WeakMap<DataConnection, SyncFrameReassembler>();
  private readonly recentPayloads = new Map<string, number>();
  private hostConnection: DataConnection | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private isHost = false;
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly hostId: string;
  private readonly roomPrefix: string;
  private readonly clientId: string;

  constructor(private readonly options: PeerJsRoomOptions) {
    this.roomPrefix = `ad${alphanumeric(options.roomId)}`;
    this.hostId = `${this.roomPrefix}host`;
    this.clientId = `${this.roomPrefix}${randomPeerToken(12)}`;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.claimHost();
  }

  peerCount(): number {
    let count = 0;
    for (const conn of this.connections.values()) {
      if (conn.open) count += 1;
    }
    return count;
  }

  closePeer(peerId: string): void {
    const conn = this.connections.get(peerId);
    if (!conn) return;
    this.connections.delete(peerId);
    if (this.hostConnection === conn) {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.hostConnection = null;
    }
    try { conn.close(); } catch { /* ignore */ }
    this.options.onPeerDisconnected(peerId);
  }

  sendToPeer(peerId: string, payload: Uint8Array): void {
    if (this.stopped) return;
    const conn = this.connections.get(peerId);
    if (conn?.open) this.sendPayload(conn, payload);
  }

  broadcast(payload: Uint8Array): void {
    if (this.stopped) return;
    for (const conn of this.connections.values()) {
      if (conn.open) this.sendPayload(conn, payload);
    }
  }

  private peerOptions(): { debug: number; config?: { iceServers: RTCIceServer[] } } {
    return this.options.iceServers && this.options.iceServers.length > 0
      ? { debug: 0, config: { iceServers: this.options.iceServers } }
      : { debug: 0 };
  }

  private broadcastMeshRoster(): void {
    if (!this.isHost || this.stopped) return;
    const activeIds: string[] = [];
    for (const conn of this.connections.values()) {
      if (conn.open && conn.peer.startsWith(this.roomPrefix)) activeIds.push(conn.peer);
    }
    if (activeIds.length < 2) return;
    const frame = encodeMeshRoster(activeIds);
    for (const conn of this.connections.values()) {
      if (conn.open) this.sendPayload(conn, frame);
    }
  }

  private connectDirectMeshPeer(remotePeerId: string): void {
    if (this.stopped || this.isHost || !this.peer || this.peer.destroyed) return;
    if (!remotePeerId.startsWith(this.roomPrefix) || remotePeerId === this.clientId || remotePeerId === this.hostId) return;
    const peerKey = `pjs:${remotePeerId}`;
    if (this.connections.has(peerKey)) return;
    // Deterministic initiator tie-break so two clients never open duplicate cross-connections.
    if (this.clientId >= remotePeerId) return;
    try {
      const connection = this.peer.connect(remotePeerId, { reliable: true, serialization: 'binary' });
      this.attachConnection(connection);
    } catch { /* ignore */ }
  }

  private claimHost(): void {
    if (this.stopped) return;
    const peer = new Peer(this.hostId, this.peerOptions());
    this.peer = peer;
    peer.on('open', () => {
      if (this.stopped || this.peer !== peer) return;
      this.isHost = true;
    });
    peer.on('connection', (connection) => this.attachConnection(connection));
    peer.on('error', (error) => {
      if (this.stopped || this.peer !== peer) return;
      const unavailable = error.type === 'unavailable-id';
      peer.destroy();
      if (this.peer === peer) this.peer = null;
      if (unavailable) this.connectAsClient();
      else this.scheduleRetry();
    });
    peer.on('disconnected', () => {
      if (this.stopped || this.peer !== peer) return;
      if (this.isHost) {
        try { peer.reconnect(); } catch { this.scheduleRetry(); }
      }
    });
  }

  private connectAsClient(): void {
    if (this.stopped) return;
    this.isHost = false;
    const peer = new Peer(this.clientId, this.peerOptions());
    this.peer = peer;
    // Accept direct client-to-client mesh connections from other room peers!
    peer.on('connection', (connection) => {
      if (this.stopped || this.peer !== peer) return;
      if (!connection.peer.startsWith(this.roomPrefix)) {
        try { connection.close(); } catch { /* ignore */ }
        return;
      }
      this.attachConnection(connection);
    });
    peer.on('open', () => {
      if (this.stopped || this.peer !== peer) return;
      const connection = peer.connect(this.hostId, { reliable: true, serialization: 'binary' });
      this.hostConnection = connection;
      this.attachConnection(connection);
      if (this.connectTimer) clearTimeout(this.connectTimer);
      this.connectTimer = setTimeout(() => {
        this.connectTimer = null;
        if (this.stopped || this.hostConnection !== connection || connection.open) return;
        try { connection.close(); } catch { /* ignore */ }
        // Only trigger full host re-election if we don't have live direct peers, or re-attempt host claim cleanly.
        this.scheduleRetry();
      }, CLIENT_CONNECT_TIMEOUT_MS);
    });
    peer.on('error', (error) => {
      if (this.stopped || this.peer !== peer) return;
      // A dead/unreachable peer-unavailable error on host means host left — re-elect immediately!
      if (error.type === 'peer-unavailable') {
        if (this.peerCount() === 0) this.scheduleRetry();
        return;
      }
      peer.destroy();
      if (this.peer === peer) this.peer = null;
      this.scheduleRetry();
    });
    peer.on('disconnected', () => {
      if (this.stopped || this.peer !== peer) return;
      try { peer.reconnect(); } catch { this.scheduleRetry(); }
    });
  }

  /** Fingerprint received encrypted payload bytes to suppress redundant host-relay duplicates when direct mesh links are open. */
  private isDuplicatePayload(payload: Uint8Array): boolean {
    let h1 = 0x811c9dc5;
    let h2 = 0x9e3779b9;
    const len = payload.byteLength;
    const step = len > 4096 ? Math.floor(len / 512) : 1;
    for (let i = 0; i < len; i += step) {
      const b = payload[i]!;
      h1 = Math.imul(h1 ^ b, 0x01000193);
      h2 = Math.imul(h2 ^ ((b + i) & 0xff), 0x85ebca6b);
    }
    for (let i = Math.max(0, len - 16); i < len; i += 1) {
      const b = payload[i]!;
      h1 = Math.imul(h1 ^ b, 0x01000193);
      h2 = Math.imul(h2 ^ b, 0x27d4eb2d);
    }
    const key = `${len}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
    const now = Date.now();
    const seenAt = this.recentPayloads.get(key);
    if (seenAt !== undefined && now - seenAt < 5_000) return true;
    this.recentPayloads.set(key, now);
    if (this.recentPayloads.size > 128) {
      for (const [k, ts] of this.recentPayloads) {
        if (now - ts >= 5_000 || this.recentPayloads.size > 96) this.recentPayloads.delete(k);
        if (this.recentPayloads.size <= 96) break;
      }
    }
    return false;
  }

  private attachConnection(connection: DataConnection): void {
    const peerKey = `pjs:${connection.peer}`;
    const existing = this.connections.get(peerKey);
    if (existing && existing !== connection) {
      try { existing.close(); } catch { /* ignore */ }
    }
    this.connections.set(peerKey, connection);
    const reassembler = new SyncFrameReassembler();
    this.reassemblers.set(connection, reassembler);
    let wasOpen = false;

    connection.on('open', () => {
      if (this.stopped) return;
      wasOpen = true;
      if (this.hostConnection === connection && this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.options.onPeerConnected(peerKey);
      if (this.isHost) this.broadcastMeshRoster();
    });
    connection.on('data', (data) => {
      if (this.stopped) return;
      void toUint8Array(data).then((bytes) => {
        if (this.stopped || !bytes) return;
        const payload = reassembler.push(bytes);
        if (!payload) return;
        const meshPeers = decodeMeshRoster(payload);
        if (meshPeers) {
          for (const remotePeerId of meshPeers) this.connectDirectMeshPeer(remotePeerId);
          return;
        }
        if (this.isDuplicatePayload(payload)) return;
        this.options.onMessage(peerKey, payload);
        // Star topology relay: host forwards encrypted packets to other connected clients
        // so clients sync immediately even before direct mesh links finish opening.
        if (this.isHost) {
          for (const [otherKey, otherConn] of this.connections) {
            if (otherKey !== peerKey && otherConn.open) this.sendPayload(otherConn, payload);
          }
        }
      });
    });
    const onDown = (): void => {
      if (this.connections.get(peerKey) === connection) this.connections.delete(peerKey);
      reassembler.clear();
      if (this.hostConnection === connection) {
        if (this.connectTimer) {
          clearTimeout(this.connectTimer);
          this.connectTimer = null;
        }
        this.hostConnection = null;
        // If host disappeared (e.g. Mobile went to sleep), immediately re-elect a new host
        // when no direct mesh peers remain, or keep direct peers running while retrying host.
        if (!this.isHost && this.peerCount() === 0) this.scheduleRetry();
      }
      if (wasOpen) {
        wasOpen = false;
        this.options.onPeerDisconnected(peerKey);
      }
    };
    connection.on('close', onDown);
    connection.on('error', onDown);
  }

  private sendPayload(connection: DataConnection, payload: Uint8Array): void {
    let frames: Uint8Array[];
    try {
      frames = splitSyncFrames(payload);
    } catch (error) {
      this.options.onError(error instanceof Error ? error.message : String(error));
      return;
    }
    const previous = this.sendQueues.get(connection) ?? Promise.resolve();
    const next = previous.then(async () => {
      for (const frame of frames) {
        if (this.stopped || !connection.open) break;
        const channel = (connection as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
        await waitForChannelDrain(channel);
        if (this.stopped || !connection.open) break;
        try { connection.send(frame); } catch { break; }
      }
    });
    this.sendQueues.set(connection, next);
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.peer?.destroy();
      this.peer = null;
      for (const [key, conn] of Array.from(this.connections)) {
        try { conn.close(); } catch { /* ignore */ }
        this.connections.delete(key);
        this.options.onPeerDisconnected(key);
      }
      this.hostConnection = null;
      this.claimHost();
    }, 1500 + Math.floor(Math.random() * 1500));
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.retryTimer = null;
    this.connectTimer = null;
    for (const [key, conn] of Array.from(this.connections)) {
      try { conn.close(); } catch { /* ignore */ }
      this.connections.delete(key);
    }
    this.hostConnection = null;
    this.peer?.destroy();
    this.peer = null;
    this.isHost = false;
  }
}
