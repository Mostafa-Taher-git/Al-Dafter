import { inspectFileSignature, type PsdHeaderInfo } from './file-signatures.js';
import { decodeUtf8, safeUnzipOoxml } from './office-parsers.js';

/** Hard ceiling for full RGBA pixel decoding in the browser (128 MiB ≈ 5700×5700 RGBA). */
export const MAX_PSD_FULL_DECODE_BYTES = 128 * 1024 * 1024;

export interface ExtractedPreviewImage {
  mime: string;
  bytes: Uint8Array;
  source: '8bim-1036' | '8bim-1033' | 'xmp' | 'xd-zip';
}

export interface ParsedXdSummary {
  preview: ExtractedPreviewImage | null;
  artboards: Array<{ name: string; width?: number; height?: number }>;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  if (offset + 4 > bytes.byteLength) return 0;
  return (((bytes[offset]! << 24) >>> 0)
    | (bytes[offset + 1]! << 16)
    | (bytes[offset + 2]! << 8)
    | bytes[offset + 3]!) >>> 0;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  if (offset + 2 > bytes.byteLength) return 0;
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

/**
 * Extracts Photoshop's embedded JPEG thumbnail from Image Resource Block
 * ID 1036 (Photoshop 5.0+) or 1033 (Photoshop 4.0) without decoding pixels.
 * Runs in O(1) RAM even on multi-hundred-megabyte 8000x8000 PSD/PSB files.
 */
export function extractPsdEmbeddedThumbnail(bytes: Uint8Array): {
  header: PsdHeaderInfo | null;
  thumbnail: ExtractedPreviewImage | null;
} {
  const sig = inspectFileSignature(bytes);
  const header = sig.psdHeader ?? null;
  if (!header || bytes.byteLength < 38) return { header, thumbnail: null };

  // Header is 26 bytes -> Color Mode Data length (4 bytes) + data -> Image Resources length (4 bytes) + blocks.
  let offset = 26;
  const colorModeLen = readUint32BE(bytes, offset);
  offset += 4 + colorModeLen;
  if (offset + 4 > bytes.byteLength) return { header, thumbnail: null };

  const resourcesLen = readUint32BE(bytes, offset);
  offset += 4;
  const resourcesEnd = Math.min(bytes.byteLength, offset + resourcesLen);

  while (offset + 12 <= resourcesEnd) {
    // Signature '8BIM' (0x3842494D)
    if (
      bytes[offset] !== 0x38
      || bytes[offset + 1] !== 0x42
      || bytes[offset + 2] !== 0x49
      || bytes[offset + 3] !== 0x4d
    ) {
      break;
    }
    const resourceId = readUint16BE(bytes, offset + 4);
    offset += 6;
    if (offset >= resourcesEnd) break;
    // Pascal string name, padded to even total length including length byte.
    const nameLen = bytes[offset]!;
    const paddedNameLen = (nameLen + 1) + ((nameLen + 1) % 2);
    offset += paddedNameLen;
    if (offset + 4 > resourcesEnd) break;
    const dataLen = readUint32BE(bytes, offset);
    offset += 4;
    if (offset + dataLen > resourcesEnd) break;

    // Thumbnail resource header is 28 bytes; format === 1 means JPEG (JFIF).
    if ((resourceId === 1036 || resourceId === 1033) && dataLen > 28) {
      const thumbFormat = readUint32BE(bytes, offset);
      if (thumbFormat === 1) {
        const jpegBytes = bytes.slice(offset + 28, offset + dataLen);
        if (jpegBytes.byteLength >= 4 && jpegBytes[0] === 0xff && jpegBytes[1] === 0xd8) {
          return {
            header,
            thumbnail: {
              mime: 'image/jpeg',
              bytes: jpegBytes,
              source: resourceId === 1036 ? '8bim-1036' : '8bim-1033',
            },
          };
        }
      }
    }

    offset += dataLen + (dataLen % 2);
  }

  return { header, thumbnail: null };
}

/**
 * Extracts an embedded Base64 JPEG preview from Adobe XMP metadata
 * (`<xmpGImg:image>...</xmpGImg:image>`) commonly present in .indd, .eps, .ai, and .psd files.
 */
export function extractXmpThumbnail(bytes: Uint8Array, maxScanBytes = 3 * 1024 * 1024): ExtractedPreviewImage | null {
  const slice = bytes.byteLength > maxScanBytes ? bytes.subarray(0, maxScanBytes) : bytes;
  // Latin1 preserves raw ASCII XML tags even inside binary containers.
  let text = '';
  const chunk = 65536;
  for (let i = 0; i < slice.byteLength; i += chunk) {
    const end = Math.min(slice.byteLength, i + chunk);
    let piece = '';
    for (let j = i; j < end; j += 1) piece += String.fromCharCode(slice[j]!);
    text += piece;
  }

  const match = /<(?:xmpGImg|xapGImg):image[^>]*>([\s\S]{32,2000000}?)<\/(?:xmpGImg|xapGImg):image>/i.exec(text);
  if (!match?.[1]) return null;
  const cleaned = match[1].replace(/&#xA;|&#10;|&#13;|\s+/gi, '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(cleaned)) return null;

  try {
    let decoded: Uint8Array;
    if (typeof Buffer !== 'undefined') {
      decoded = new Uint8Array(Buffer.from(cleaned, 'base64'));
    } else {
      const bin = atob(cleaned);
      decoded = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) decoded[i] = bin.charCodeAt(i);
    }
    if (decoded.byteLength >= 4 && decoded[0] === 0xff && decoded[1] === 0xd8) {
      return { mime: 'image/jpeg', bytes: decoded, source: 'xmp' };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Extracts preview thumbnail and artboard manifest from an Adobe XD (.xd) archive.
 */
export function extractXdPreview(bytes: Uint8Array): ParsedXdSummary {
  const files = safeUnzipOoxml(bytes, 'Adobe XD (.xd)');
  const previewBytes = files.get('preview.png') ?? files.get('thumbnail.png') ?? null;
  const preview: ExtractedPreviewImage | null = previewBytes
    ? { mime: 'image/png', bytes: previewBytes, source: 'xd-zip' }
    : null;

  const artboards: Array<{ name: string; width?: number; height?: number }> = [];
  const manifestEntry = files.get('manifest');
  if (manifestEntry) {
    try {
      const manifest = JSON.parse(decodeUtf8(manifestEntry)) as {
        children?: Array<{
          name?: string;
          children?: Array<{
            name?: string;
            'uxdesign#bounds'?: { width?: number; height?: number };
          }>;
        }>;
      };
      const artwork = manifest.children?.find((c) => c.name === 'artwork');
      for (const board of artwork?.children ?? []) {
        if (!board.name || board.name === 'pasteboard') continue;
        const bounds = board['uxdesign#bounds'];
        artboards.push({
          name: board.name,
          width: typeof bounds?.width === 'number' ? Math.round(bounds.width) : undefined,
          height: typeof bounds?.height === 'number' ? Math.round(bounds.height) : undefined,
        });
      }
    } catch { /* non-fatal manifest parse */ }
  }
  return { preview, artboards };
}
