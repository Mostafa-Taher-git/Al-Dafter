import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface GalleryCategory { category: string; slug: string; items: Array<{ name: string; value: string; width: number; height: number }> }
interface GalleryManifest { totalImages: number; categories: GalleryCategory[] }

const manifest = JSON.parse(readFileSync(join('docs', 'qa', 'notion-cover-gallery-manifest.json'), 'utf8')) as GalleryManifest;
const publicDir = join('src', 'renderer', 'public');

describe('authentic Notion cover gallery', () => {
  it('contains all 47 extracted covers grouped in Notion sections', () => {
    const items = manifest.categories.flatMap((category) => category.items);
    expect(items).toHaveLength(47);
    expect(manifest.totalImages).toBe(47);
    expect(manifest.categories.map((category) => category.category)).toEqual([
      'Color & Gradient', 'James Webb Telescope', 'NASA Archive', 'Artemis II',
      'The MET Museum', 'Rijksmuseum', 'Japanese Prints', 'Hudson River School',
    ]);
  });

  it('bundles every referenced image locally (offline)', () => {
    for (const item of manifest.categories.flatMap((category) => category.items)) {
      expect(item.value.startsWith('/covers/notion-gallery/')).toBe(true);
      expect(existsSync(join(publicDir, item.value)), item.value).toBe(true);
      expect(item.width).toBeGreaterThan(0);
      expect(item.height).toBeGreaterThan(0);
    }
  });
});
