import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';

const root = process.cwd();

function pngCorners(path: string): number[] {
  const image = PNG.sync.read(readFileSync(path));
  const alpha = (x: number, y: number): number => image.data[(y * image.width + x) * 4 + 3]!;
  return [alpha(0, 0), alpha(image.width - 1, 0), alpha(0, image.height - 1), alpha(image.width - 1, image.height - 1)];
}

describe('desktop app icon transparency', () => {
  it('has alpha 0 at all four corners of every master and generated PNG', () => {
    const files = [
      'assets/al-dafter-logo.png',
      'src/renderer/assets/al-dafter-logo.png',
      'src/renderer/public/icons/al-dafter.png',
      'build/icon.png',
      ...[16, 24, 32, 48, 64, 128, 256, 512, 1024].map((size) => `build/icons/${size}x${size}.png`),
    ];
    for (const file of files) expect(pngCorners(join(root, file)), file).toEqual([0, 0, 0, 0]);
  });

  it('has alpha 0 at all four corners of every 32-bit ICO frame', () => {
    const buffer = readFileSync(join(root, 'build/icon.ico'));
    const frames = buffer.readUInt16LE(4);
    expect(frames).toBeGreaterThanOrEqual(7);
    for (let index = 0; index < frames; index += 1) {
      const entry = 6 + index * 16;
      const width = buffer[entry] === 0 ? 256 : buffer[entry]!;
      const height = buffer[entry + 1] === 0 ? 256 : buffer[entry + 1]!;
      const offset = buffer.readUInt32LE(entry + 12);
      expect(buffer.readUInt16LE(offset + 14), `frame ${index} bit depth`).toBe(32);
      const dibHeight = buffer.readInt32LE(offset + 8);
      const alpha = (x: number, y: number): number => buffer[offset + 40 + ((dibHeight / 2 - 1 - y) * width + x) * 4 + 3]!;
      expect([alpha(0, 0), alpha(width - 1, 0), alpha(0, height - 1), alpha(width - 1, height - 1)], `frame ${width}x${height}`).toEqual([0, 0, 0, 0]);
    }
  });
});
