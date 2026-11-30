import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildManifest, verifyManifest } from '../scripts/build-ota.mjs';
import { createZip, verifyRemoteManifest } from '../scripts/package-ota.mjs';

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

  it('builds a remote ZIP manifest and rejects non-HTTPS or malformed bundle metadata', async () => {
    const root = mkdtempSync(join(tmpdir(), 'al-dafter-ota-remote-'));
    dirs.push(root);
    writeFileSync(join(root, 'index.html'), '<html>AL-Dafter</html>');
    const packagePath = join(root, 'package.json');
    writeFileSync(packagePath, JSON.stringify({ version: '0.2.1' }));
    const manifest = await buildManifest(root, packagePath);
    const bundle = createZip([{ path: '/index.html', data: readFileSync(join(root, 'index.html')) }]);
    const remote = {
      schema: 2,
      version: manifest.version,
      createdAt: manifest.createdAt,
      entry: manifest.entry,
      bundle: { url: 'https://github.com/example/app/releases/download/v0.2.1/web-bundle.zip', sha256: createHash('sha256').update(bundle).digest('hex'), size: bundle.length },
      assets: manifest.assets,
    };
    expect(verifyRemoteManifest(remote)).toBe(true);
    expect(verifyRemoteManifest({ ...remote, bundle: { ...remote.bundle, url: 'http://github.com/web-bundle.zip' } })).toBe(false);
    expect(verifyRemoteManifest({ ...remote, bundle: { ...remote.bundle, sha256: 'bad' } })).toBe(false);
    expect(verifyRemoteManifest({ ...remote, assets: [] })).toBe(false);
  });
});
