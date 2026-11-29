import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildManifest, verifyManifest } from '../scripts/build-ota.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('OTA web bundle manifest', () => {
  it('records SHA-256 and size for every shell asset and rejects malformed manifests', async () => {
    const root = mkdtempSync(join(tmpdir(), 'al-dafter-ota-'));
    dirs.push(root);
    mkdirSync(join(root, 'assets'));
    writeFileSync(join(root, 'index.html'), '<html>AL-Dafter</html>');
    writeFileSync(join(root, 'assets', 'app.js'), 'console.log("AL-Dafter")');
    const packagePath = join(root, 'package.json');
    writeFileSync(packagePath, JSON.stringify({ version: '0.2.0' }));

    const manifest = await buildManifest(root, packagePath);
    expect(verifyManifest(manifest)).toBe(true);
    expect(manifest.version).toBe('0.2.0');
    expect(manifest.entry).toBe('/index.html');
    expect(manifest.assets[0]?.path).toBe('/index.html');
    expect(manifest.assets.find((asset) => asset.path === '/assets/app.js')?.sha256)
      .toBe(createHash('sha256').update('console.log("AL-Dafter")').digest('hex'));

    expect(verifyManifest({ ...manifest, assets: [...manifest.assets, { path: '../secret', sha256: 'a'.repeat(64), size: 1 }] })).toBe(false);
    expect(verifyManifest({ ...manifest, assets: [{ path: '/index.html', sha256: 'bad', size: 1 }] })).toBe(false);
    expect(verifyManifest({ ...manifest, entry: '/missing.html' })).toBe(false);
  });
});
