import type { P2PRoomCredentials } from './types.js';

const PREFIX = 'ADP2P1';

function base64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function generateP2PRoom(): P2PRoomCredentials {
  const roomBytes = crypto.getRandomValues(new Uint8Array(16));
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  return { roomId: base64Url(roomBytes), encryptionKey: base64Url(keyBytes) };
}

export function credentialsToPairingCode(credentials: P2PRoomCredentials): string {
  if (!validRoomId(credentials.roomId) || !validEncryptionKey(credentials.encryptionKey)) {
    throw new Error('The sync room credentials are invalid.');
  }
  return `${PREFIX}.${credentials.roomId}.${credentials.encryptionKey}`;
}

export function pairingCodeToCredentials(value: string): P2PRoomCredentials {
  const [prefix, roomId, encryptionKey, extra] = value.trim().split('.');
  if (prefix !== PREFIX || extra !== undefined || !validRoomId(roomId) || !validEncryptionKey(encryptionKey)) {
    throw new Error('Enter a valid AL-Dafter pairing code or QR image.');
  }
  return { roomId: roomId!, encryptionKey: encryptionKey! };
}

export function p2pRoomName(roomId: string): string {
  if (!validRoomId(roomId)) throw new Error('The sync room ID is invalid.');
  return `al-dafter-${roomId}`;
}

function validRoomId(value: string | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{22}$/.test(value);
}

function validEncryptionKey(value: string | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}
