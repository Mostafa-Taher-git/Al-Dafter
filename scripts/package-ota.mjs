import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { buildManifest } from './build-ota.mjs';

const ROOT = fileURLToPath(new URL('../out/renderer/', import.meta.url));
const OUTPUT = fileURLToPath(new URL('../release-artifacts/', import.meta.url));
const REPOSITORY = 'Mostafa-Taher-git/Al-Dafter';
const RAW_OTA_BASE = `https://raw.githubusercontent.com/${REPOSITORY}/ota`;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let value = 0xffffffff;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

export function createZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path.replace(/^\/+/, ''), 'utf8');
    const data = Buffer.from(file.data);
    if (name.length === 0 || name.length > 0xffff || data.length > 0xffffffff) throw new Error('OTA bundle entry is too large.');
    const compressed = deflateRawSync(data);
    const checksum = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export function verifyRemoteManifest(manifest) {
  if (!manifest || manifest.schema !== 2 || typeof manifest.version !== 'string' || !manifest.version) return false;
  if (typeof manifest.entry !== 'string' || !manifest.entry.startsWith('/') || !Array.isArray(manifest.assets) || manifest.assets.length === 0) return false;
  if (!manifest.bundle || typeof manifest.bundle.url !== 'string' || !manifest.bundle.url.startsWith('https://')) return false;
  if (typeof manifest.bundle.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.bundle.sha256)) return false;
  if (!Number.isSafeInteger(manifest.bundle.size) || manifest.bundle.size <= 0) return false;
  const paths = new Set();
  for (const asset of manifest.assets) {
    if (!asset || typeof asset.path !== 'string' || !asset.path.startsWith('/') || asset.path.includes('..') || paths.has(asset.path)) return false;
    if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) return false;
    if (!Number.isSafeInteger(asset.size) || asset.size < 0) return false;
    paths.add(asset.path);
  }
  return paths.has(manifest.entry);
}

export async function packageOta() {
  const manifest = await buildManifest();
  const files = await Promise.all(manifest.assets.map(async (asset) => ({
    path: asset.path,
    data: await readFile(join(ROOT, asset.path.slice(1))),
  })));
  const bundle = createZip(files);
  const remoteManifest = {
    schema: 2,
    version: manifest.version,
    createdAt: manifest.createdAt,
    entry: manifest.entry,
    bundle: {
      url: `${RAW_OTA_BASE}/ota/v${manifest.version}/web-bundle.zip`,
      sha256: createHash('sha256').update(bundle).digest('hex'),
      size: bundle.length,
    },
    assets: manifest.assets,
  };
  if (!verifyRemoteManifest(remoteManifest)) throw new Error('The generated remote OTA manifest is invalid.');
  await mkdir(OUTPUT, { recursive: true });
  await writeFile(join(OUTPUT, 'web-bundle.zip'), bundle);
  await writeFile(join(OUTPUT, 'ota-manifest.json'), `${JSON.stringify(remoteManifest, null, 2)}\n`);
  const checksums = [
    `${remoteManifest.bundle.sha256}  ./web-bundle.zip`,
    `${createHash('sha256').update(JSON.stringify(remoteManifest, null, 2) + '\n').digest('hex')}  ./ota-manifest.json`,
  ].join('\n') + '\n';
  await writeFile(join(OUTPUT, 'SHA256SUMS'), checksums);
  console.log(`Packaged OTA bundle ${manifest.version}: ${files.length} assets, ${bundle.length} bytes.`);
}

if (process.argv[1] && new URL(`file://${process.argv[1].replaceAll('\\', '/')}`).href === import.meta.url) {
  await packageOta();
}
