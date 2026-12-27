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

const CLIENT_CONNECT_TIMEOUT_MS = 12_000;

/**
 * PeerJS fallback transport implementing the exact same framed binary peer
 * interface as `WebRtcRoomTransport` (16 KB chunking + backpressure).
 */
export class PeerJsRoomTransport implements SyncPeerTransport {
  private peer: Peer | null = null;
  private readonly connections = new Map<string, DataConnection>();
  private readonly sendQueues = new WeakMap<DataConnection, Promise<void>>();
  private readonly reassemblers = new WeakMap<DataConnection, SyncFrameReassembler>();
  private hostConnection: DataConnection | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private isHost = false;
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly hostId: string;
  private readonly clientId: string;

  constructor(private readonly options: PeerJsRoomOptions) {
    this.hostId = `ad${alphanumeric(options.roomId)}host`;
    this.clientId = `ad${alphanumeric(options.roomId)}${randomPeerToken(12)}`;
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
      if (this.isHost) this.scheduleRetry();
    });
  }

  private connectAsClient(): void {
    if (this.stopped) return;
    this.isHost = false;
    const peer = new Peer(this.clientId, this.peerOptions());
    this.peer = peer;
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
        this.scheduleRetry();
      }, CLIENT_CONNECT_TIMEOUT_MS);
    });
    peer.on('error', () => {
      if (this.stopped || this.peer !== peer) return;
      peer.destroy();
      if (this.peer === peer) this.peer = null;
      this.scheduleRetry();
    });
    peer.on('disconnected', () => {
      if (this.stopped || this.peer !== peer) return;
      this.scheduleRetry();
    });
  }

  private attachConnection(connection: DataConnection): void {
    const peerKey = `pjs:${connection.peer}`;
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
    });
    connection.on('data', (data) => {
      if (this.stopped) return;
      void toUint8Array(data).then((bytes) => {
        if (this.stopped || !bytes) return;
        const payload = reassembler.push(bytes);
        if (!payload) return;
        this.options.onMessage(peerKey, payload);
        // Star topology relay: host forwards encrypted packets to other connected clients.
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
        if (!this.isHost) this.scheduleRetry();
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
