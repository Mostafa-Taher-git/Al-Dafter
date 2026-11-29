import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../out/renderer/', import.meta.url));
const PACKAGE = new URL('../package.json', import.meta.url);

function safeAssetPath(path) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('..') && !path.includes('\\') && !path.includes('\0');
}

export function verifyManifest(manifest) {
  if (!manifest || manifest.schema !== 1 || typeof manifest.version !== 'string' || !manifest.version) return false;
  if (!safeAssetPath(manifest.entry) || !Array.isArray(manifest.assets) || manifest.assets.length === 0) return false;
  const paths = new Set();
  for (const asset of manifest.assets) {
    if (!asset || !safeAssetPath(asset.path) || paths.has(asset.path)) return false;
    if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) return false;
    if (!Number.isSafeInteger(asset.size) || asset.size < 0) return false;
    paths.add(asset.path);
  }
  return paths.has(manifest.entry);
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'ota') continue;
      files.push(...await collectFiles(full));
    } else if (entry.isFile() && !entry.name.endsWith('.map')) {
      files.push(full);
    }
  }
  return files;
}

export async function buildManifest(root = ROOT, packagePath = PACKAGE) {
  const manifestPackage = JSON.parse(await readFile(packagePath, 'utf8'));
  const files = await collectFiles(root);
  const assets = await Promise.all(files.map(async (file) => {
    const data = await readFile(file);
    const path = `/${relative(root, file).replaceAll('\\', '/')}`;
    return { path, sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  }));
  assets.sort((first, second) => first.path === '/index.html' ? -1 : second.path === '/index.html' ? 1 : first.path.localeCompare(second.path));
  const manifest = {
    schema: 1,
    version: manifestPackage.version,
    createdAt: new Date().toISOString(),
    entry: '/index.html',
    assets,
  };
  if (!verifyManifest(manifest)) throw new Error('The generated OTA manifest is invalid.');
  return manifest;
}

export async function writeOtaManifest() {
  const manifest = await buildManifest();
  const output = join(ROOT, 'ota', 'manifest.json');
  await mkdir(join(ROOT, 'ota'), { recursive: true });
  await writeFile(output, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Built OTA manifest for ${manifest.version} with ${manifest.assets.length} verified assets.`);
}

if (process.argv[1] && new URL(`file://${process.argv[1].replaceAll('\\', '/')}`).href === import.meta.url) {
  await writeOtaManifest();
}
