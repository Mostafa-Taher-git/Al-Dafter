import { Peer, type DataConnection } from 'peerjs';
import * as Y from 'yjs';

function alphanumeric(value: string): string {
  return Array.from(value).map((character) => character.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12))).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface PeerJsRoomOptions {
  roomId: string;
  doc: Y.Doc;
  onPeers: (peers: number) => void;
  onError: (message: string) => void;
}

const MAX_FRAME_BYTES = 32_768;
const FRAME_MAGIC_0 = 0xAD;
const FRAME_MAGIC_1 = 0x01;
const FRAME_HEADER_BYTES = 14;

function splitFrames(payload: Uint8Array): Uint8Array[] {
  if (payload.byteLength <= MAX_FRAME_BYTES) return [payload];
  const transferId = crypto.getRandomValues(new Uint8Array(8));
  const partCount = Math.ceil(payload.byteLength / MAX_FRAME_BYTES);
  const frames: Uint8Array[] = [];
  for (let partIndex = 0; partIndex < partCount; partIndex += 1) {
    const start = partIndex * MAX_FRAME_BYTES;
    const slice = payload.subarray(start, Math.min(payload.byteLength, start + MAX_FRAME_BYTES));
    const frame = new Uint8Array(FRAME_HEADER_BYTES + slice.byteLength);
    frame[0] = FRAME_MAGIC_0;
    frame[1] = FRAME_MAGIC_1;
    frame.set(transferId, 2);
    frame[10] = (partIndex >> 8) & 0xff;
    frame[11] = partIndex & 0xff;
    frame[12] = (partCount >> 8) & 0xff;
    frame[13] = partCount & 0xff;
    frame.set(slice, FRAME_HEADER_BYTES);
    frames.push(frame);
  }
  return frames;
}

export class PeerJsRoomTransport {
  private peer: Peer | null = null;
  private readonly connections = new Set<DataConnection>();
  private readonly incomingFrames = new Map<string, { partCount: number; parts: Map<number, Uint8Array> }>();
  private hostConnection: DataConnection | null = null;
  private isHost = false;
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly hostId: string;
  private readonly clientId: string;
  private readonly updateHandler: (update: Uint8Array, origin: unknown) => void;

  constructor(private readonly options: PeerJsRoomOptions) {
    this.hostId = `ad${alphanumeric(options.roomId)}host`;
    this.clientId = `ad${alphanumeric(options.roomId)}${randomId()}`;
    this.updateHandler = (update, origin) => {
      if (origin === 'peerjs') return;
      if (this.isHost) this.broadcast(update);
      else if (this.hostConnection?.open) {
        this.sendPayload(this.hostConnection, update);
      }
    };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.options.doc.on('update', this.updateHandler);
    this.claimHost();
  }

  private claimHost(): void {
    if (this.stopped) return;
    const peer = new Peer(this.hostId, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      if (this.stopped || this.peer !== peer) return;
      this.isHost = true;
      this.options.onPeers(this.connections.size);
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
    const peer = new Peer(this.clientId, { debug: 0 });
    this.peer = peer;
    peer.on('open', () => {
      if (this.stopped || this.peer !== peer) return;
      const connection = peer.connect(this.hostId, { reliable: true, serialization: 'binary' });
      this.attachConnection(connection);
      this.hostConnection = connection;
    });
    peer.on('error', (error) => {
      if (this.stopped || this.peer !== peer) return;
      if (error.type === 'peer-unavailable') {
        peer.destroy();
        if (this.peer === peer) this.peer = null;
        this.scheduleRetry();
      }
    });
    peer.on('disconnected', () => {
      if (this.stopped || this.peer !== peer) return;
      this.scheduleRetry();
    });
  }

  private attachConnection(connection: DataConnection): void {
    this.connections.add(connection);
    connection.on('open', () => {
      if (this.stopped) return;
      this.options.onPeers(this.isHost ? this.connections.size : 1);
      try {
        this.sendPayload(connection, Y.encodeStateAsUpdate(this.options.doc));
      } catch {
        this.options.onError('The peer connection could not receive the current sync state.');
      }
    });
    connection.on('data', (data) => {
      if (this.stopped) return;
      try {
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data instanceof Uint8Array ? data : null;
        if (!bytes) return;
        const payload = this.reassembleFrame(bytes);
        if (!payload) return;
        Y.applyUpdate(this.options.doc, payload, 'peerjs');
        if (this.isHost) this.broadcast(payload, connection);
      } catch {
        this.options.onError('A peer sent an invalid encrypted sync envelope.');
      }
    });
    connection.on('close', () => {
      this.connections.delete(connection);
      if (this.hostConnection === connection) {
        this.hostConnection = null;
        if (!this.isHost) this.scheduleRetry();
      }
      this.options.onPeers(this.isHost ? this.connections.size : 0);
    });
    connection.on('error', () => {
      this.connections.delete(connection);
      this.options.onPeers(this.isHost ? this.connections.size : 0);
    });
  }

  private sendPayload(connection: DataConnection, payload: Uint8Array): void {
    for (const frame of splitFrames(payload)) {
      try { connection.send(frame); } catch { /* A closed peer is removed by its close event. */ break; }
    }
  }

  private reassembleFrame(bytes: Uint8Array): Uint8Array | null {
    if (bytes.byteLength < FRAME_HEADER_BYTES || bytes[0] !== FRAME_MAGIC_0 || bytes[1] !== FRAME_MAGIC_1) {
      return bytes;
    }
    const transferId = Array.from(bytes.subarray(2, 10)).map((b) => b.toString(16).padStart(2, '0')).join('');
    const partIndex = (bytes[10]! << 8) | bytes[11]!;
    const partCount = (bytes[12]! << 8) | bytes[13]!;
    if (partCount < 1 || partCount > 2048 || partIndex >= partCount) return null;
    const slice = bytes.subarray(FRAME_HEADER_BYTES);
    let entry = this.incomingFrames.get(transferId);
    if (!entry || entry.partCount !== partCount) {
      entry = { partCount, parts: new Map() };
      this.incomingFrames.set(transferId, entry);
    }
    entry.parts.set(partIndex, slice);
    if (entry.parts.size < partCount) return null;
    this.incomingFrames.delete(transferId);
    let total = 0;
    const ordered: Uint8Array[] = [];
    for (let index = 0; index < partCount; index += 1) {
      const part = entry.parts.get(index);
      if (!part) return null;
      ordered.push(part);
      total += part.byteLength;
    }
    const assembled = new Uint8Array(total);
    let offset = 0;
    for (const part of ordered) {
      assembled.set(part, offset);
      offset += part.byteLength;
    }
    return assembled;
  }

  private broadcast(update: Uint8Array, exclude?: DataConnection): void {
    for (const connection of this.connections) {
      if (connection === exclude || !connection.open) continue;
      this.sendPayload(connection, update);
    }
  }

  private scheduleRetry(): void {
    if (this.stopped || this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.peer?.destroy();
      this.peer = null;
      this.connections.clear();
      this.hostConnection = null;
      this.options.onPeers(0);
      this.claimHost();
    }, 1500 + Math.floor(Math.random() * 1500));
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.options.doc.off('update', this.updateHandler);
    for (const connection of this.connections) connection.close();
    this.connections.clear();
    this.incomingFrames.clear();
    this.hostConnection = null;
    this.peer?.destroy();
    this.peer = null;
    this.isHost = false;
    this.options.onPeers(0);
  }
}
