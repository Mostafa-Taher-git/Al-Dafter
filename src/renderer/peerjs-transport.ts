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

export class PeerJsRoomTransport {
  private peer: Peer | null = null;
  private readonly connections = new Set<DataConnection>();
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
        try { this.hostConnection.send(update); } catch { /* The close event schedules reconnection. */ }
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
        connection.send(Y.encodeStateAsUpdate(this.options.doc));
      } catch {
        this.options.onError('The peer connection could not receive the current sync state.');
      }
    });
    connection.on('data', (data) => {
      if (this.stopped) return;
      try {
        const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data instanceof Uint8Array ? data : null;
        if (!bytes) return;
        Y.applyUpdate(this.options.doc, bytes, 'peerjs');
        if (this.isHost) this.broadcast(bytes, connection);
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

  private broadcast(update: Uint8Array, exclude?: DataConnection): void {
    for (const connection of this.connections) {
      if (connection === exclude || !connection.open) continue;
      try { connection.send(update); } catch { /* A closed peer is removed by its close event. */ }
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
    this.hostConnection = null;
    this.peer?.destroy();
    this.peer = null;
    this.isHost = false;
    this.options.onPeers(0);
  }
}
