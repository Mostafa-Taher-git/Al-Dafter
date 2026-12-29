import {
  randomPeerToken,
  splitSyncFrames,
  SyncFrameReassembler,
  toUint8Array,
  waitForChannelDrain,
  type SyncPeerTransport,
} from './p2p-framing.js';

export interface WebRtcRoomTransportOptions {
  roomTopic: string;
  signalingUrls: string[];
  iceServers: RTCIceServer[];
  onPeerConnected: (peerId: string) => void;
  onPeerDisconnected: (peerId: string) => void;
  onMessage: (peerId: string, payload: Uint8Array) => void;
  onSignalingStatus?: (connected: boolean) => void;
  onError: (message: string) => void;
}

interface SignalPayload {
  kind: 'announce' | 'offer' | 'answer' | 'ice';
  from: string;
  to?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

interface PeerEntry {
  peerId: string;
  pc: RTCPeerConnection;
  channel: RTCDataChannel | null;
  reassembler: SyncFrameReassembler;
  sendQueue: Promise<void>;
  connected: boolean;
  pendingIce: RTCIceCandidateInit[];
  makingOffer: boolean;
}

const SIGNALING_PING_MS = 25_000;
const SIGNALING_RECONNECT_BASE_MS = 1_500;
const SIGNALING_RECONNECT_MAX_MS = 20_000;

/**
 * Direct WebRTC DataChannel mesh using the standard y-webrtc WebSocket
 * signaling protocol (`subscribe` / `publish` / `ping`) plus same-origin
 * `BroadcastChannel`, with 16 KB chunked framing and backpressure.
 *
 * Unlike y-webrtc's built-in unchunked syncStep2, this transport sends ONLY
 * explicitly framed encrypted packets (state vectors & incremental diffs) and
 * never accumulates full snapshots inside a wire Y.Doc.
 */
export class WebRtcRoomTransport implements SyncPeerTransport {
  private readonly localPeerId = `p-${randomPeerToken(10)}`;
  private readonly peers = new Map<string, PeerEntry>();
  private readonly sockets = new Map<string, WebSocket>();
  private readonly reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly reconnectAttempts = new Map<string, number>();
  private readonly openSignalingUrls = new Set<string>();
  private readonly bcPeers = new Set<string>();
  private readonly bcReassemblers = new Map<string, SyncFrameReassembler>();
  private bc: BroadcastChannel | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = true;

  constructor(private readonly options: WebRtcRoomTransportOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.startBroadcastChannel();
    for (const url of this.options.signalingUrls) {
      this.connectSignaling(url);
    }
    this.pingTimer = setInterval(() => {
      for (const ws of this.sockets.values()) {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch { /* ignore */ }
        }
      }
    }, SIGNALING_PING_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    for (const timer of this.reconnectTimers.values()) clearTimeout(timer);
    this.reconnectTimers.clear();
    this.reconnectAttempts.clear();
    for (const ws of this.sockets.values()) {
      try { ws.close(); } catch { /* ignore */ }
    }
    this.sockets.clear();
    this.openSignalingUrls.clear();
    if (this.bc) {
      try { this.bc.postMessage({ type: 'bc-bye', from: this.localPeerId }); } catch { /* ignore */ }
      try { this.bc.close(); } catch { /* ignore */ }
      this.bc = null;
    }
    for (const peerId of Array.from(this.bcPeers)) {
      this.bcPeers.delete(peerId);
      this.bcReassemblers.delete(peerId);
      this.options.onPeerDisconnected(peerId);
    }
    for (const entry of Array.from(this.peers.values())) {
      this.closePeer(entry.peerId, false);
    }
    this.peers.clear();
  }

  peerCount(): number {
    let count = this.bcPeers.size;
    for (const entry of this.peers.values()) {
      if (entry.connected && !this.bcPeers.has(entry.peerId)) count += 1;
    }
    return count;
  }

  closePeer(remoteId: string, notify = true): void {
    if (this.bcPeers.has(remoteId)) {
      this.bcPeers.delete(remoteId);
      this.bcReassemblers.delete(remoteId);
      if (notify) this.options.onPeerDisconnected(remoteId);
      return;
    }
    const entry = this.peers.get(remoteId);
    if (!entry) return;
    this.peers.delete(remoteId);
    const wasConnected = entry.connected;
    entry.connected = false;
    entry.reassembler.clear();
    try { entry.channel?.close(); } catch { /* ignore */ }
    try { entry.pc.close(); } catch { /* ignore */ }
    if (notify && wasConnected) this.options.onPeerDisconnected(remoteId);
  }

  sendToPeer(peerId: string, payload: Uint8Array): void {
    if (this.stopped) return;
    if (this.bc && this.bcPeers.has(peerId)) {
      try {
        for (const frame of splitSyncFrames(payload)) {
          this.bc.postMessage({ type: 'bc-data', from: this.localPeerId, to: peerId, frame });
        }
      } catch { /* ignore */ }
      return;
    }
    const entry = this.peers.get(peerId);
    if (!entry || !entry.connected || !entry.channel || entry.channel.readyState !== 'open') return;
    this.enqueueChannelPayload(entry, payload);
  }

  broadcast(payload: Uint8Array): void {
    if (this.stopped) return;
    const sent = new Set<string>();
    if (this.bc && this.bcPeers.size > 0) {
      try {
        const frames = splitSyncFrames(payload);
        for (const peerId of this.bcPeers) {
          sent.add(peerId);
          for (const frame of frames) {
            this.bc.postMessage({ type: 'bc-data', from: this.localPeerId, to: peerId, frame });
          }
        }
      } catch { /* ignore */ }
    }
    for (const entry of this.peers.values()) {
      if (sent.has(entry.peerId) || !entry.connected || !entry.channel || entry.channel.readyState !== 'open') continue;
      this.enqueueChannelPayload(entry, payload);
    }
  }

  private enqueueChannelPayload(entry: PeerEntry, payload: Uint8Array): void {
    let frames: Uint8Array[];
    try {
      frames = splitSyncFrames(payload);
    } catch (error) {
      this.options.onError(error instanceof Error ? error.message : String(error));
      return;
    }
    entry.sendQueue = entry.sendQueue.then(async () => {
      for (const frame of frames) {
        if (this.stopped || !entry.channel || entry.channel.readyState !== 'open') break;
        await waitForChannelDrain(entry.channel);
        if (this.stopped || !entry.channel || entry.channel.readyState !== 'open') break;
        try {
          entry.channel.send(frame as Uint8Array<ArrayBuffer>);
        } catch {
          break;
        }
      }
    });
  }

  private startBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const bc = new BroadcastChannel(`al-dafter-sync:${this.options.roomTopic}`);
      this.bc = bc;
      bc.onmessage = (event: MessageEvent) => {
        if (this.stopped) return;
        const msg = event.data as { type?: string; from?: string; to?: string; frame?: unknown } | null;
        if (!msg || typeof msg.from !== 'string' || msg.from === this.localPeerId) return;
        if (msg.type === 'bc-hello') {
          const isNew = !this.bcPeers.has(msg.from);
          this.bcPeers.add(msg.from);
          bc.postMessage({ type: 'bc-hello-ack', from: this.localPeerId, to: msg.from });
          if (isNew) this.options.onPeerConnected(msg.from);
          return;
        }
        if (msg.type === 'bc-hello-ack' && msg.to === this.localPeerId) {
          if (!this.bcPeers.has(msg.from)) {
            this.bcPeers.add(msg.from);
            this.options.onPeerConnected(msg.from);
          }
          return;
        }
        if (msg.type === 'bc-bye') {
          if (this.bcPeers.delete(msg.from)) {
            this.bcReassemblers.delete(msg.from);
            this.options.onPeerDisconnected(msg.from);
          }
          return;
        }
        if (msg.type === 'bc-data' && (!msg.to || msg.to === this.localPeerId)) {
          if (!this.bcPeers.has(msg.from)) {
            this.bcPeers.add(msg.from);
            this.options.onPeerConnected(msg.from);
          }
          void toUint8Array(msg.frame).then((bytes) => {
            if (this.stopped || !bytes) return;
            let reassembler = this.bcReassemblers.get(msg.from!);
            if (!reassembler) {
              reassembler = new SyncFrameReassembler();
              this.bcReassemblers.set(msg.from!, reassembler);
            }
            const assembled = reassembler.push(bytes);
            if (assembled) this.options.onMessage(msg.from!, assembled);
          });
        }
      };
      bc.postMessage({ type: 'bc-hello', from: this.localPeerId });
    } catch {
      this.bc = null;
    }
  }

  private connectSignaling(url: string): void {
    if (this.stopped || typeof WebSocket === 'undefined') return;
    const existing = this.sockets.get(url);
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.scheduleSignalingReconnect(url);
      return;
    }
    this.sockets.set(url, ws);
    ws.addEventListener('open', () => {
      if (this.stopped || this.sockets.get(url) !== ws) {
        try { ws.close(); } catch { /* ignore */ }
        return;
      }
      this.reconnectAttempts.set(url, 0);
      this.openSignalingUrls.add(url);
      this.options.onSignalingStatus?.(true);
      try {
        ws.send(JSON.stringify({ type: 'subscribe', topics: [this.options.roomTopic] }));
        this.publishSignal({ kind: 'announce', from: this.localPeerId }, ws);
      } catch { /* ignore */ }
    });
    ws.addEventListener('message', (event) => {
      if (this.stopped || typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as { type?: string; topic?: string; data?: SignalPayload };
        if (parsed.type === 'publish' && parsed.topic === this.options.roomTopic && parsed.data) {
          void this.handleSignal(parsed.data);
        }
      } catch { /* ignore malformed signaling JSON */ }
    });
    const onDown = (): void => {
      if (this.sockets.get(url) === ws) this.sockets.delete(url);
      this.openSignalingUrls.delete(url);
      if (this.openSignalingUrls.size === 0) this.options.onSignalingStatus?.(false);
      if (!this.stopped) this.scheduleSignalingReconnect(url);
    };
    ws.addEventListener('close', onDown);
    ws.addEventListener('error', onDown);
  }

  private scheduleSignalingReconnect(url: string): void {
    if (this.stopped || this.reconnectTimers.has(url)) return;
    const attempt = (this.reconnectAttempts.get(url) ?? 0) + 1;
    this.reconnectAttempts.set(url, attempt);
    const delay = Math.min(SIGNALING_RECONNECT_MAX_MS, SIGNALING_RECONNECT_BASE_MS * Math.pow(1.6, Math.min(attempt - 1, 6)));
    const timer = setTimeout(() => {
      this.reconnectTimers.delete(url);
      if (!this.stopped && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        this.connectSignaling(url);
      }
    }, delay);
    this.reconnectTimers.set(url, timer);
  }

  private publishSignal(data: SignalPayload, singleSocket?: WebSocket): void {
    const wire = JSON.stringify({ type: 'publish', topic: this.options.roomTopic, data });
    if (singleSocket) {
      if (singleSocket.readyState === WebSocket.OPEN) {
        try { singleSocket.send(wire); } catch { /* ignore */ }
      }
      return;
    }
    for (const ws of this.sockets.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        try { ws.send(wire); } catch { /* ignore */ }
      }
    }
  }

  private async handleSignal(signal: SignalPayload): Promise<void> {
    if (this.stopped || !signal || typeof signal.from !== 'string' || signal.from === this.localPeerId) return;
    if (signal.to && signal.to !== this.localPeerId) return;
    if (this.bcPeers.has(signal.from)) return; // Already connected directly over BroadcastChannel

    const remoteId = signal.from;
    const isInitiator = this.localPeerId > remoteId;

    if (signal.kind === 'announce') {
      const existing = this.peers.get(remoteId);
      if (existing && (existing.pc.connectionState === 'failed' || existing.pc.connectionState === 'closed' || existing.pc.connectionState === 'disconnected')) {
        this.closePeer(remoteId, true);
      }
      if (isInitiator) {
        await this.initiateOffer(remoteId);
      } else if (!this.peers.has(remoteId)) {
        // Reply with our announce so the initiator knows we are present too.
        this.publishSignal({ kind: 'announce', from: this.localPeerId, to: remoteId });
      }
      return;
    }

    if (signal.kind === 'offer' && signal.sdp) {
      let entry = this.peers.get(remoteId);
      if (entry && (entry.pc.signalingState !== 'stable' || entry.makingOffer)) {
        if (isInitiator) return; // Glare: higher peerId keeps its offer.
        this.closePeer(remoteId, false);
        entry = undefined;
      }
      if (!entry) entry = this.createPeerEntry(remoteId);
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        await this.flushPendingIce(entry);
        const answer = await entry.pc.createAnswer();
        if (this.stopped || this.peers.get(remoteId) !== entry) return;
        await entry.pc.setLocalDescription(answer);
        this.publishSignal({ kind: 'answer', from: this.localPeerId, to: remoteId, sdp: entry.pc.localDescription?.toJSON() ?? answer });
      } catch {
        this.closePeer(remoteId, true);
      }
      return;
    }

    if (signal.kind === 'answer' && signal.sdp) {
      const entry = this.peers.get(remoteId);
      if (!entry || entry.pc.signalingState !== 'have-local-offer') return;
      try {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        await this.flushPendingIce(entry);
      } catch {
        this.closePeer(remoteId, true);
      }
      return;
    }

    if (signal.kind === 'ice' && signal.candidate) {
      const entry = this.peers.get(remoteId);
      if (!entry) return;
      if (entry.pc.remoteDescription) {
        try { await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate)); } catch { /* ignore late ICE */ }
      } else if (entry.pendingIce.length < 64) {
        entry.pendingIce.push(signal.candidate);
      }
    }
  }

  private async initiateOffer(remoteId: string): Promise<void> {
    const existing = this.peers.get(remoteId);
    if (existing && (existing.connected || existing.makingOffer || existing.pc.connectionState === 'connecting')) return;
    if (existing) this.closePeer(remoteId, false);
    const entry = this.createPeerEntry(remoteId);
    entry.makingOffer = true;
    try {
      const channel = entry.pc.createDataChannel('al-dafter-sync', { ordered: true });
      this.attachChannel(entry, channel);
      const offer = await entry.pc.createOffer();
      if (this.stopped || this.peers.get(remoteId) !== entry) return;
      await entry.pc.setLocalDescription(offer);
      this.publishSignal({ kind: 'offer', from: this.localPeerId, to: remoteId, sdp: entry.pc.localDescription?.toJSON() ?? offer });
    } catch {
      this.closePeer(remoteId, true);
    } finally {
      entry.makingOffer = false;
    }
  }

  private createPeerEntry(remoteId: string): PeerEntry {
    const pc = new RTCPeerConnection({
      iceServers: this.options.iceServers,
    });
    const entry: PeerEntry = {
      peerId: remoteId,
      pc,
      channel: null,
      reassembler: new SyncFrameReassembler(),
      sendQueue: Promise.resolve(),
      connected: false,
      pendingIce: [],
      makingOffer: false,
    };
    this.peers.set(remoteId, entry);

    pc.onicecandidate = (event) => {
      if (this.stopped || !event.candidate) return;
      this.publishSignal({ kind: 'ice', from: this.localPeerId, to: remoteId, candidate: event.candidate.toJSON() });
    };
    pc.ondatachannel = (event) => {
      if (this.stopped || this.peers.get(remoteId) !== entry) return;
      this.attachChannel(entry, event.channel);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(remoteId) !== entry) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.closePeer(remoteId, true);
      }
    };
    return entry;
  }

  private attachChannel(entry: PeerEntry, channel: RTCDataChannel): void {
    entry.channel = channel;
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      if (this.stopped || this.peers.get(entry.peerId) !== entry || entry.connected) return;
      entry.connected = true;
      this.options.onPeerConnected(entry.peerId);
    };
    channel.onmessage = (event) => {
      if (this.stopped || this.peers.get(entry.peerId) !== entry) return;
      void toUint8Array(event.data).then((bytes) => {
        if (this.stopped || !bytes || this.peers.get(entry.peerId) !== entry) return;
        const assembled = entry.reassembler.push(bytes);
        if (assembled) this.options.onMessage(entry.peerId, assembled);
      });
    };
    channel.onclose = () => {
      if (this.peers.get(entry.peerId) === entry) this.closePeer(entry.peerId, true);
    };
    channel.onerror = () => {
      if (this.peers.get(entry.peerId) === entry) this.closePeer(entry.peerId, true);
    };
  }

  private async flushPendingIce(entry: PeerEntry): Promise<void> {
    const queued = entry.pendingIce.splice(0);
    for (const candidate of queued) {
      try { await entry.pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch { /* ignore */ }
    }
  }
}
