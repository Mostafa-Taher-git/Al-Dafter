import { createHash } from 'node:crypto';
import http from 'node:http';
import type { Duplex } from 'node:stream';

/**
 * Minimal zero-dependency RFC 6455 WebSocket server speaking the y-webrtc
 * signaling protocol (`subscribe`, `unsubscribe`, `publish`, `ping`) for
 * 100% offline, deterministic Playwright E2E P2P sync tests.
 */

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsTextFrame(text: string): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.byteLength;
  if (len < 126) {
    return Buffer.concat([Buffer.from([0x81, len]), payload]);
  }
  if (len < 65536) {
    const hdr = Buffer.alloc(4);
    hdr[0] = 0x81;
    hdr[1] = 126;
    hdr.writeUInt16BE(len, 2);
    return Buffer.concat([hdr, payload]);
  }
  const hdr = Buffer.alloc(10);
  hdr[0] = 0x81;
  hdr[1] = 127;
  hdr.writeBigUInt64BE(BigInt(len), 2);
  return Buffer.concat([hdr, payload]);
}

function encodeWsPongFrame(payload: Buffer): Buffer {
  const len = Math.min(125, payload.byteLength);
  return Buffer.concat([Buffer.from([0x8A, len]), payload.subarray(0, len)]);
}

interface ClientConn {
  socket: Duplex;
  topics: Set<string>;
  buffer: Buffer;
}

export interface LocalSignalingServer {
  url: string;
  close(): Promise<void>;
}

export async function startLocalSignalingServer(): Promise<LocalSignalingServer> {
  const topics = new Map<string, Set<ClientConn>>();
  const clients = new Set<ClientConn>();

  const removeClient = (client: ClientConn): void => {
    clients.delete(client);
    for (const topic of client.topics) {
      const set = topics.get(topic);
      set?.delete(client);
      if (set && set.size === 0) topics.delete(topic);
    }
    client.topics.clear();
  };

  const handleMessage = (client: ClientConn, raw: string): void => {
    let msg: { type?: string; topics?: string[]; topic?: string; data?: unknown };
    try {
      msg = JSON.parse(raw) as typeof msg;
    } catch {
      return;
    }
    if (msg.type === 'subscribe' && Array.isArray(msg.topics)) {
      for (const topic of msg.topics) {
        if (typeof topic !== 'string') continue;
        client.topics.add(topic);
        let set = topics.get(topic);
        if (!set) { set = new Set(); topics.set(topic, set); }
        set.add(client);
      }
      return;
    }
    if (msg.type === 'unsubscribe' && Array.isArray(msg.topics)) {
      for (const topic of msg.topics) {
        client.topics.delete(topic);
        topics.get(topic)?.delete(client);
      }
      return;
    }
    if (msg.type === 'publish' && typeof msg.topic === 'string') {
      const recipients = topics.get(msg.topic);
      if (!recipients) return;
      const frame = encodeWsTextFrame(JSON.stringify({ type: 'publish', topic: msg.topic, data: msg.data }));
      for (const peer of recipients) {
        if (peer === client) continue;
        try { peer.socket.write(frame); } catch { /* ignore */ }
      }
      return;
    }
    if (msg.type === 'ping') {
      try { client.socket.write(encodeWsTextFrame(JSON.stringify({ type: 'pong' }))); } catch { /* ignore */ }
    }
  };

  const consumeBuffer = (client: ClientConn): void => {
    while (client.buffer.byteLength >= 2) {
      const b0 = client.buffer[0]!;
      const b1 = client.buffer[1]!;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;
      if (payloadLen === 126) {
        if (client.buffer.byteLength < 4) return;
        payloadLen = client.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (client.buffer.byteLength < 10) return;
        payloadLen = Number(client.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (client.buffer.byteLength < offset + maskBytes + payloadLen) return;
      const mask = masked ? client.buffer.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(client.buffer.subarray(offset + maskBytes, offset + maskBytes + payloadLen));
      client.buffer = client.buffer.subarray(offset + maskBytes + payloadLen);
      if (mask) {
        for (let i = 0; i < payload.byteLength; i += 1) payload[i] = payload[i]! ^ mask[i % 4]!;
      }
      if (opcode === 0x8) {
        removeClient(client);
        try { client.socket.end(); } catch { /* ignore */ }
        return;
      }
      if (opcode === 0x9) {
        try { client.socket.write(encodeWsPongFrame(payload)); } catch { /* ignore */ }
        continue;
      }
      if (opcode === 0x1) {
        handleMessage(client, payload.toString('utf8'));
      }
    }
  };

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
  });

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
      socket.destroy();
      return;
    }
    const accept = createHash('sha1').update(`${key}${WS_MAGIC_GUID}`).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n'
      + 'Upgrade: websocket\r\n'
      + 'Connection: Upgrade\r\n'
      + `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const client: ClientConn = { socket, topics: new Set(), buffer: Buffer.alloc(0) };
    clients.add(client);
    socket.on('data', (chunk: Buffer) => {
      client.buffer = Buffer.concat([client.buffer, chunk]);
      consumeBuffer(client);
    });
    socket.on('close', () => removeClient(client));
    socket.on('error', () => removeClient(client));
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  return {
    url: `ws://127.0.0.1:${port}`,
    close: async () => {
      for (const client of Array.from(clients)) {
        removeClient(client);
        try { client.socket.destroy(); } catch { /* ignore */ }
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
