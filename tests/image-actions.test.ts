import { describe, expect, it } from 'vitest';
import { inferMediaFilename } from '../src/renderer/components/editor/image-actions.js';

describe('inferMediaFilename', () => {
  it('preserves explicit filenames with extensions and appends MIME extension when missing', () => {
    expect(inferMediaFilename('asset:abc123', 'screenshot.png', 'image/png')).toBe('screenshot.png');
    expect(inferMediaFilename('asset:abc123', 'diagram', 'image/webp')).toBe('diagram.webp');
    expect(inferMediaFilename('asset:abc123', 'unsafe:name*?.jpg', 'image/jpeg')).toBe('unsafe-name-.jpg');
  });

  it('falls back cleanly for asset:, data:, and URL sources', () => {
    expect(inferMediaFilename('asset:deadbeef', '', 'image/png')).toBe('image.png');
    expect(inferMediaFilename('data:image/webp;base64,AAAA', '', 'image/webp')).toBe('image.webp');
    expect(inferMediaFilename('https://example.com/media/banner.jpg?v=1', '', 'image/jpeg')).toBe('banner.jpg');
    expect(inferMediaFilename('asset:clip1', '', 'video/mp4', 'video')).toBe('video.mp4');
  });
});
