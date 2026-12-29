/**
 * Shared binary framing, chunking, reassembly, and DataChannel backpressure
 * helpers for AL-Dafter's encrypted P2P transports (WebRTC & PeerJS).
 *
 * WebRTC SCTP data channels enforce a 256 KB max message size in Chromium.
 * Splitting every payload > 16 KB into 16 KB chunks with bufferedAmount
 * backpressure allows multi-megabyte initial syncs without message rejection.
 */

export const P2P_FRAME_MAX_BYTES = 16_384;
export const P2P_MAX_BUFFERED_AMOUNT = 256 * 1024;
export const P2P_MAX_TRANSFER_PARTS = 8192; // Up to ~128 MB per transfer
const FRAME_MAGIC_0 = 0xAD;
const FRAME_MAGIC_1 = 0x02;
const LEGACY_FRAME_MAGIC_1 = 0x01;
const FRAME_HEADER_BYTES = 14;
const STALE_TRANSFER_MS = 90_000;

export interface SyncPeerTransport {
  start(): void;
  stop(): void;
  sendToPeer(peerId: string, payload: Uint8Array): void;
  broadcast(payload: Uint8Array): void;
  peerCount(): number;
  /** Optional proactive eviction for half-open/superseded transport sockets. */
  closePeer?(peerId: string): void;
}

export async function toUint8Array(data: unknown): Promise<Uint8Array | null> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  return null;
}

export function splitSyncFrames(payload: Uint8Array, maxBytes = P2P_FRAME_MAX_BYTES): Uint8Array[] {
  if (payload.byteLength <= maxBytes) return [payload];
  const transferId = crypto.getRandomValues(new Uint8Array(8));
  const partCount = Math.ceil(payload.byteLength / maxBytes);
  if (partCount > P2P_MAX_TRANSFER_PARTS) {
    throw new Error('Encrypted sync transfer exceeds maximum supported size.');
  }
  const frames: Uint8Array[] = [];
  for (let partIndex = 0; partIndex < partCount; partIndex += 1) {
    const start = partIndex * maxBytes;
    const slice = payload.subarray(start, Math.min(payload.byteLength, start + maxBytes));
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

export class SyncFrameReassembler {
  private readonly incoming = new Map<string, { partCount: number; parts: Map<number, Uint8Array>; updatedAt: number }>();

  push(bytes: Uint8Array): Uint8Array | null {
    if (
      bytes.byteLength < FRAME_HEADER_BYTES
      || bytes[0] !== FRAME_MAGIC_0
      || (bytes[1] !== FRAME_MAGIC_1 && bytes[1] !== LEGACY_FRAME_MAGIC_1)
    ) {
      return bytes;
    }
    const now = Date.now();
    if (this.incoming.size > 16) {
      for (const [key, value] of this.incoming) {
        if (now - value.updatedAt > STALE_TRANSFER_MS) this.incoming.delete(key);
      }
    }
    let transferId = '';
    for (let i = 2; i < 10; i += 1) transferId += bytes[i]!.toString(16).padStart(2, '0');
    const partIndex = (bytes[10]! << 8) | bytes[11]!;
    const partCount = (bytes[12]! << 8) | bytes[13]!;
    if (partCount < 1 || partCount > P2P_MAX_TRANSFER_PARTS || partIndex >= partCount) return null;
    const slice = bytes.subarray(FRAME_HEADER_BYTES);
    let entry = this.incoming.get(transferId);
    if (!entry || entry.partCount !== partCount) {
      entry = { partCount, parts: new Map(), updatedAt: now };
      this.incoming.set(transferId, entry);
    }
    entry.updatedAt = now;
    entry.parts.set(partIndex, slice);
    if (entry.parts.size < partCount) return null;
    this.incoming.delete(transferId);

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

  clear(): void {
    this.incoming.clear();
  }
}

export async function waitForChannelDrain(channel: RTCDataChannel | undefined): Promise<void> {
  if (!channel || channel.readyState !== 'open' || channel.bufferedAmount <= P2P_MAX_BUFFERED_AMOUNT) return;
  await new Promise<void>((resolve) => {
    const timeout = setTimeout(resolve, 150);
    const onLow = (): void => {
      clearTimeout(timeout);
      channel.removeEventListener('bufferedamountlow', onLow);
      resolve();
    };
    try {
      channel.bufferedAmountLowThreshold = Math.floor(P2P_MAX_BUFFERED_AMOUNT / 2);
      channel.addEventListener('bufferedamountlow', onLow, { once: true });
    } catch {
      clearTimeout(timeout);
      setTimeout(resolve, 25);
    }
  });
}

export function randomPeerToken(byteLength = 12): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}
