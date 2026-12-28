import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeAssetReference, normalizeBundledCoverPath } from '../src/renderer/assets.js';

interface GalleryCategory { category: string; slug: string; items: Array<{ name: string; value: string; width: number; height: number }> }
interface GalleryManifest { totalImages: number; categories: GalleryCategory[] }

const manifest = JSON.parse(readFileSync(join('docs', 'qa', 'cover-gallery-manifest.json'), 'utf8')) as GalleryManifest;
const publicDir = join('src', 'renderer', 'public');

describe('bundled cover gallery', () => {
  it('contains all 47 extracted covers grouped in curated sections', () => {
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
      expect(item.value.startsWith('/covers/gallery/')).toBe(true);
      expect(existsSync(join(publicDir, item.value)), item.value).toBe(true);
      expect(item.width).toBeGreaterThan(0);
      expect(item.height).toBeGreaterThan(0);
    }
  });

  it('remaps legacy pre-v0.23.0 cover URLs seamlessly to existing bundled files', () => {
    const legacyGallery = normalizeBundledCoverPath('/covers/notion-gallery/gradients-01.jpg');
    expect(legacyGallery).toBe('/covers/gallery/gradients-01.jpg');
    expect(existsSync(join(publicDir, legacyGallery))).toBe(true);
    expect(normalizeAssetReference('/covers/notion-gallery/gradients-01.jpg')).toContain('/covers/gallery/gradients-01.jpg');

    const legacySpace = normalizeBundledCoverPath('/covers/notion/space-1.jpg');
    expect(legacySpace).toBe('/covers/space/space-1.jpg');
    expect(existsSync(join(publicDir, legacySpace))).toBe(true);
    expect(normalizeAssetReference('/covers/notion/space-1.jpg')).toContain('/covers/space/space-1.jpg');
  });

  it('starts Color & Gradient with gradients and keeps broken space images out of Unsplash', () => {
    const chrome = readFileSync(join('src', 'renderer', 'components', 'page-chrome.tsx'), 'utf8');
    const editor = readFileSync(join('src', 'renderer', 'components', 'Editor.tsx'), 'utf8');
    // Solid Black→Green swatches were removed from the Gallery tab.
    expect(chrome).not.toContain('COVER_SOLIDS');
    expect(editor).not.toContain('COVER_SOLIDS');
    // The Unsplash tab no longer repeats the James Webb / NASA block that
    // rendered broken <img> tags; those covers live in Gallery.
    expect(chrome).not.toContain('COVER_UNSPLASH');
    expect(editor).not.toContain('COVER_UNSPLASH');
    // Every cover thumbnail goes through coverUrl() (never a raw value).
    expect(editor).not.toContain('src={cover.value}');
  });
});
