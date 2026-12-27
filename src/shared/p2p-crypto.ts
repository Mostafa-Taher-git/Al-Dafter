export interface EncryptedUpdate {
  id: string;
  iv: string;
  data: string;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function deriveP2PRoomKey(encryptionKey: string, roomId: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(encryptionKey), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({
    name: 'PBKDF2', salt: new TextEncoder().encode(roomId), iterations: 100_000, hash: 'SHA-256',
  }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptP2PUpdate(update: Uint8Array, key: CryptoKey): Promise<EncryptedUpdate> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Uint8Array.from(update));
  return { id: crypto.randomUUID(), iv: toBase64(iv), data: toBase64(new Uint8Array(ciphertext)) };
}

export async function decryptP2PUpdate(envelope: EncryptedUpdate, key: CryptoKey): Promise<Uint8Array> {
  if (!envelope || typeof envelope.id !== 'string' || typeof envelope.iv !== 'string' || typeof envelope.data !== 'string') {
    throw new Error('The encrypted sync envelope is invalid.');
  }
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(envelope.iv) }, key, fromBase64(envelope.data));
  return new Uint8Array(plaintext);
}

const PACKET_VERSION = 0xE1;
const PACKET_IV_BYTES = 12;

/** Binary AES-256-GCM packet encryption (no Base64/JSON overhead) for chunked P2P streams. */
export async function encryptP2PPacket(plaintext: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(PACKET_IV_BYTES));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Uint8Array.from(plaintext)));
  const packet = new Uint8Array(1 + PACKET_IV_BYTES + ciphertext.byteLength);
  packet[0] = PACKET_VERSION;
  packet.set(iv, 1);
  packet.set(ciphertext, 1 + PACKET_IV_BYTES);
  return packet;
}

/** Decrypt a binary AES-256-GCM packet; throws if version/length/auth tag is invalid. */
export async function decryptP2PPacket(packet: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  if (!(packet instanceof Uint8Array) || packet.byteLength < 1 + PACKET_IV_BYTES + 16 || packet[0] !== PACKET_VERSION) {
    throw new Error('The encrypted sync packet is invalid.');
  }
  const iv = packet.slice(1, 1 + PACKET_IV_BYTES);
  const ciphertext = packet.slice(1 + PACKET_IV_BYTES);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return new Uint8Array(plaintext);
}
