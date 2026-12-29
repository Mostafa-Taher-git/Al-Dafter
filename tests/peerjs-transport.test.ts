import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ peers: new Map<string, any>() }));

vi.mock('peerjs', () => {
  class MockDataConnection {
    open = false;
    counterpart!: MockDataConnection;
    private handlers = new Map<string, Array<(value?: unknown) => void>>();
    constructor(readonly peer: string) {}
    on(event: string, handler: (value?: unknown) => void): this {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
      return this;
    }
    emit(event: string, value?: unknown): void {
      for (const handler of this.handlers.get(event) ?? []) handler(value);
    }
    send(data: unknown): void { this.counterpart.emit('data', data); }
    close(): void { if (this.open) { this.open = false; this.emit('close'); } }
  }

  class MockPeer {
    private handlers = new Map<string, Array<(value?: unknown) => void>>();
    private connections = new Set<any>();
    constructor(readonly id: string) {
      queueMicrotask(() => {
        if (mock.peers.has(id)) this.emit('error', { type: 'unavailable-id' });
        else {
          mock.peers.set(id, this);
          this.emit('open');
        }
      });
    }
    on(event: string, handler: (value?: unknown) => void): this {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
      return this;
    }
    emit(event: string, value?: unknown): void {
      for (const handler of this.handlers.get(event) ?? []) handler(value);
    }
    connect(remoteId: string): MockDataConnection {
      const remote = mock.peers.get(remoteId);
      const outgoing = new MockDataConnection(remoteId);
      const incoming = new MockDataConnection(this.id);
      outgoing.counterpart = incoming;
      incoming.counterpart = outgoing;
      queueMicrotask(() => {
        incoming.open = true;
        outgoing.open = true;
        remote.receive(incoming);
        this.receive(outgoing);
        incoming.emit('open');
        outgoing.emit('open');
      });
      return outgoing;
    }
    receive(connection: MockDataConnection): void {
      this.connections.add(connection);
      connection.on('close', () => this.connections.delete(connection));
      this.emit('connection', connection);
    }
    destroy(): void {
      if (mock.peers.get(this.id) === this) mock.peers.delete(this.id);
      for (const connection of this.connections) connection.close();
      this.connections.clear();
    }
  }
  return { Peer: MockPeer };
});

import { PeerJsRoomTransport } from '../src/renderer/peerjs-transport.js';

beforeEach(() => mock.peers.clear());
afterEach(() => mock.peers.clear());

describe('PeerJS room transport', () => {
  it('relays multi-chunk binary payloads through the host without echoing them back to the sender', async () => {
    const roomId = 'room-relay-test';
    const errors: string[] = [];
    const hostConnected = new Set<string>();
    const firstConnected = new Set<string>();
    const secondConnected = new Set<string>();
    const hostMessages: Uint8Array[] = [];
    const firstMessages: Uint8Array[] = [];
    const secondMessages: Uint8Array[] = [];

    const host = new PeerJsRoomTransport({
      roomId,
      onPeerConnected: (peerId) => hostConnected.add(peerId),
      onPeerDisconnected: (peerId) => hostConnected.delete(peerId),
      onMessage: (_peerId, payload) => hostMessages.push(payload),
      onError: (message) => errors.push(message),
    });
    const first = new PeerJsRoomTransport({
      roomId,
      onPeerConnected: (peerId) => firstConnected.add(peerId),
      onPeerDisconnected: (peerId) => firstConnected.delete(peerId),
      onMessage: (_peerId, payload) => firstMessages.push(payload),
      onError: (message) => errors.push(message),
    });
    const second = new PeerJsRoomTransport({
      roomId,
      onPeerConnected: (peerId) => secondConnected.add(peerId),
      onPeerDisconnected: (peerId) => secondConnected.delete(peerId),
      onMessage: (_peerId, payload) => secondMessages.push(payload),
      onError: (message) => errors.push(message),
    });

    try {
      host.start();
      first.start();
      second.start();
      await vi.waitFor(() => {
        expect(mock.peers.size).toBe(3);
        expect(hostConnected.size).toBe(2);
        // Full-mesh discovery connects clients directly to each other as well as to the host.
        expect(firstConnected.size).toBe(2);
        expect(secondConnected.size).toBe(2);
      });

      // Multi-chunk (> 40 KB) binary payload from first client -> host + second client (deduplicated to 1 delivery), NOT echoed back to first!
      const largePayload = new Uint8Array(48_000);
      for (let i = 0; i < largePayload.length; i += 1) largePayload[i] = i & 0xff;
      first.broadcast(largePayload);

      await vi.waitFor(() => {
        expect(hostMessages).toHaveLength(1);
        expect(secondMessages).toHaveLength(1);
      });
      expect(hostMessages[0]).toEqual(largePayload);
      expect(secondMessages[0]).toEqual(largePayload);
      expect(firstMessages).toHaveLength(0);

      // Host broadcast reaches both clients.
      const hostPayload = new Uint8Array([1, 2, 3, 4, 5]);
      host.broadcast(hostPayload);
      await vi.waitFor(() => {
        expect(firstMessages).toHaveLength(1);
        expect(secondMessages).toHaveLength(2);
      });
      expect(firstMessages[0]).toEqual(hostPayload);
      expect(secondMessages[1]).toEqual(hostPayload);

      // Even after the host leaves (e.g. phone closes), Desktop & Laptop keep syncing directly over their mesh link!
      host.stop();
      const directPayload = new Uint8Array([9, 8, 7, 6]);
      first.broadcast(directPayload);
      await vi.waitFor(() => {
        expect(secondMessages).toHaveLength(3);
      });
      expect(secondMessages[2]).toEqual(directPayload);
      expect(errors).toEqual([]);
    } finally {
      host.stop();
      first.stop();
      second.stop();
    }
  });
});
