import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const mock = vi.hoisted(() => ({ peers: new Map<string, any>() }));

vi.mock('peerjs', () => {
  class MockDataConnection {
    open = false;
    counterpart!: MockDataConnection;
    private handlers = new Map<string, Array<(value?: unknown) => void>>();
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
      const outgoing = new MockDataConnection();
      const incoming = new MockDataConnection();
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

function transport(roomId: string, doc: Y.Doc, onPeers: (peers: number) => void, onError: (message: string) => void): PeerJsRoomTransport {
  return new PeerJsRoomTransport({ roomId, doc, onPeers, onError });
}

beforeEach(() => mock.peers.clear());
afterEach(() => mock.peers.clear());

describe('PeerJS room transport', () => {
  it('relays client updates through the host without echoing them back', async () => {
    const roomId = 'room-relay-test';
    const hostDoc = new Y.Doc();
    const firstDoc = new Y.Doc();
    const secondDoc = new Y.Doc();
    const errors: string[] = [];
    let hostPeers = 0;
    let firstPeers = 0;
    let secondPeers = 0;
    const host = transport(roomId, hostDoc, (peers) => { hostPeers = peers; }, (message) => errors.push(message));
    const first = transport(roomId, firstDoc, (peers) => { firstPeers = peers; }, (message) => errors.push(message));
    const second = transport(roomId, secondDoc, (peers) => { secondPeers = peers; }, (message) => errors.push(message));
    try {
      host.start();
      first.start();
      second.start();
      await vi.waitFor(() => {
        expect(mock.peers.size).toBe(3);
        expect(hostPeers).toBe(2);
        expect(firstPeers).toBe(1);
        expect(secondPeers).toBe(1);
      });
      const hostText = hostDoc.getText('content');
      const firstText = firstDoc.getText('content');
      const secondText = secondDoc.getText('content');
      hostText.insert(0, 'host');
      firstText.insert(0, 'first');
      await vi.waitFor(() => {
        expect(hostText.toString()).toContain('host');
        expect(hostText.toString()).toContain('first');
        expect(firstText.toString()).toBe(hostText.toString());
        expect(secondText.toString()).toBe(hostText.toString());
      });
      const merged = hostText.toString();
      firstText.insert(firstText.length, '!');
      await vi.waitFor(() => {
        expect(hostText.toString()).toBe(`${merged}!`);
        expect(secondText.toString()).toBe(`${merged}!`);
      });
      expect(errors).toEqual([]);
    } finally {
      host.stop();
      first.stop();
      second.stop();
      hostDoc.destroy();
      firstDoc.destroy();
      secondDoc.destroy();
    }
  });
});
