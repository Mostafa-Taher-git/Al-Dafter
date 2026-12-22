import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  extractPsdEmbeddedThumbnail,
  extractXdPreview,
  extractXmpThumbnail,
  MAX_PSD_FULL_DECODE_BYTES,
} from '../src/shared/adobe-parsers.js';

/** Minimal valid JPEG marker payload (SOI + APP0 + EOI). */
const MINI_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);

/** Builds a synthetic 10,000x10,000 PSD header + 8BIM Resource 1036 JPEG thumbnail without allocating real canvas pixels. */
function makeHugePsdWithEmbeddedThumb(): Uint8Array {
  const thumbBlockDataLen = 28 + MINI_JPEG.byteLength;
  const resourceBlockLen = 4 + 2 + 2 + 4 + thumbBlockDataLen + (thumbBlockDataLen % 2);
  const total = 26 + 4 + 4 + resourceBlockLen;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  // 8BPS header: version 1, 4 channels, 10000x10000, 8-bit, RGB (3)
  buf.set([0x38, 0x42, 0x50, 0x53], 0);
  view.setUint16(4, 1, false);
  view.setUint16(12, 4, false);
  view.setUint32(14, 10000, false); // height
  view.setUint32(18, 10000, false); // width
  view.setUint16(22, 8, false);
  view.setUint16(24, 3, false);
  // Color mode data length = 0
  view.setUint32(26, 0, false);
  // Image resources length
  view.setUint32(30, resourceBlockLen, false);
  let off = 34;
  // 8BIM resource ID 1036
  buf.set([0x38, 0x42, 0x49, 0x4d], off);
  view.setUint16(off + 4, 1036, false);
  buf[off + 6] = 0; // empty Pascal name (2 bytes padded)
  buf[off + 7] = 0;
  view.setUint32(off + 8, thumbBlockDataLen, false);
  off += 12;
  // 28-byte thumbnail header: format = 1 (kJpegRGB)
  view.setUint32(off, 1, false);
  buf.set(MINI_JPEG, off + 28);
  return buf;
}

describe('Phase 3 Adobe Creative Parsers & RAM Safety Guards', () => {
  it('extracts embedded 8BIM-1036 JPEG thumbnail from a 10000x10000 PSD in O(1) RAM and flags RAM ceiling', () => {
    const psdBytes = makeHugePsdWithEmbeddedThumb();
    const { header, thumbnail } = extractPsdEmbeddedThumbnail(psdBytes);
    expect(header).not.toBeNull();
    expect(header!.width).toBe(10000);
    expect(header!.height).toBe(10000);
    expect(header!.estimatedRgbaBytes).toBeGreaterThan(MAX_PSD_FULL_DECODE_BYTES);
    expect(thumbnail).not.toBeNull();
    expect(thumbnail!.source).toBe('8bim-1036');
    expect(thumbnail!.mime).toBe('image/jpeg');
    expect(Array.from(thumbnail!.bytes)).toEqual(Array.from(MINI_JPEG));
  });

  it('extracts embedded XMP JPEG thumbnail from InDesign / EPS metadata streams', () => {
    const b64 = Buffer.from(MINI_JPEG).toString('base64');
    // Pad payload to >=32 base64 chars cleanly using a slightly longer valid JPEG comment
    const paddedJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xfe, 0x00, 0x20, ...new Array(30).fill(0x41), 0xff, 0xd9]);
    const xmpB64 = Buffer.from(paddedJpeg).toString('base64');
    const inddStub = Buffer.concat([
      Buffer.from([0x06, 0x06, 0xed, 0xf5, 0xd8, 0x1d, 0x46, 0xe5]),
      Buffer.from(`<x:xmpmeta><rdf:RDF><xmpGImg:image>${xmpB64.slice(0, 12)}&#xA;${xmpB64.slice(12)}</xmpGImg:image></rdf:RDF></x:xmpmeta>`, 'ascii'),
    ]);
    void b64;
    const thumb = extractXmpThumbnail(inddStub);
    expect(thumb).not.toBeNull();
    expect(thumb!.source).toBe('xmp');
    expect(Array.from(thumb!.bytes)).toEqual(Array.from(paddedJpeg));
  });

  it('extracts preview PNG and artboard manifest from an Adobe XD archive', () => {
    const miniPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const manifest = JSON.stringify({
      children: [{
        name: 'artwork',
        children: [
          { name: 'pasteboard' },
          { name: 'Home Screen', 'uxdesign#bounds': { width: 1440, height: 900 } },
          { name: 'Mobile Checkout', 'uxdesign#bounds': { width: 390, height: 844 } },
        ],
      }],
    });
    const xdBytes = zipSync({
      'preview.png': miniPng,
      manifest: strToU8(manifest),
    });
    const parsed = extractXdPreview(xdBytes);
    expect(parsed.preview?.mime).toBe('image/png');
    expect(parsed.artboards).toEqual([
      { name: 'Home Screen', width: 1440, height: 900 },
      { name: 'Mobile Checkout', width: 390, height: 844 },
    ]);
    expect(() => extractXdPreview(new Uint8Array([1, 2, 3, 4]))).toThrow(/Adobe XD/i);
  });
});
