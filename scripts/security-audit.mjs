import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readFileSync, readdirSync, readSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const root = process.cwd();
const args = new Set(process.argv.slice(2));
const MAX_INLINE_SCAN = 64 * 1024 * 1024;
const SCAN_CHUNK_SIZE = 8 * 1024 * 1024;
const SCAN_OVERLAP = 4096;
const forbiddenSensitivePath = /(^|\/)(userData|backups|\.al-dafter|storage|cache|\.cache|private-media|uploads|\.parity|\.workbuddy-ai)(\/|$)|\.(?:sqlite3?-[^/]+|sqlite3?|db-[^/]+|db|jks|keystore|p12|pfx|pem|key|env|har|log)$|(^|\/)(google-services\.json|agent-config\.local\.json)$|(^|\/)\.env(?:\.|$)/i;
const forbiddenArtifactPath = /\.(?:apk|aab|exe|appimage|deb|zip|7z|rar)$/i;
const forbiddenPath = new RegExp(`${forbiddenSensitivePath.source}|${forbiddenArtifactPath.source}`, 'i');
const forbiddenContent = [
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['P2P pairing payload', /ADP2P1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/],
  ['Android secret assignment', /(?:ANDROID_KEYSTORE_BASE64|ANDROID_KEYSTORE_PASSWORD|ANDROID_KEY_ALIAS|ANDROID_KEY_PASSWORD)\s*[:=]\s*["']?[A-Za-z0-9+/_.-]{6,}/],
  ['local user path', /(?:[A-Z]:\\Users\\[^\\\s"']+|(?<![A-Za-z0-9:])\/(?:Users|home)\/(?!(?:user|docker|runner|chromium-browser|pkgroot)(?:[^A-Za-z0-9._-]|$))[A-Za-z0-9._-]+)/i],
];
const textExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.md', '.txt', '.html', '.css', '.xml', '.gradle', '.properties', '.gitignore', '']);
const binaryExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.pdf']);
const findings = [];
const findingKeys = new Set();

function report(path, reason) {
  const key = `${path}: ${reason}`;
  if (findingKeys.has(key)) return;
  findingKeys.add(key);
  findings.push(key);
}

function scanBuffer(path, buffer) {
  if (buffer.subarray(0, 16).toString('utf8') === 'SQLite format 3\u0000') report(path, 'SQLite database magic bytes');
  const text = buffer.toString('utf8');
  for (const [reason, pattern] of forbiddenContent) {
    if (pattern.test(text)) report(path, reason);
  }
}

function scanLargeFile(path, display) {
  const descriptor = openSync(path, 'r');
  try {
    const first = Buffer.alloc(16);
    const firstBytes = readSync(descriptor, first, 0, first.length, 0);
    scanBuffer(display, first.subarray(0, firstBytes));
    const chunk = Buffer.alloc(SCAN_CHUNK_SIZE);
    let position = 0;
    let overlap = Buffer.alloc(0);
    while (position < statSync(path).size) {
      const bytesRead = readSync(descriptor, chunk, 0, chunk.length, position);
      if (bytesRead <= 0) break;
      const combined = overlap.length ? Buffer.concat([overlap, chunk.subarray(0, bytesRead)]) : chunk.subarray(0, bytesRead);
      scanBuffer(display, combined);
      overlap = combined.subarray(Math.max(0, combined.length - SCAN_OVERLAP));
      position += bytesRead;
    }
  } finally {
    closeSync(descriptor);
  }
}

function scanFile(path, repositoryFile = false) {
  const display = relative(root, path).replaceAll('\\', '/');
  const pathPattern = repositoryFile ? forbiddenPath : forbiddenSensitivePath;
  if (pathPattern.test(display)) report(display, 'forbidden filename or directory');
  const stat = statSync(path);
  if (!stat.isFile()) return;
  if (stat.size > MAX_INLINE_SCAN) {
    scanLargeFile(path, display);
    return;
  }
  const buffer = readFileSync(path);
  scanBuffer(display, buffer);
  const extension = extname(path).toLowerCase();
  if (!binaryExtensions.has(extension) && textExtensions.has(extension)) {
    const text = buffer.toString('utf8');
    for (const [reason, pattern] of forbiddenContent) if (pattern.test(text)) report(display, reason);
  }
}

function zipEntries(buffer) {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let end = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { end = offset; break; }
  }
  if (end < 0) return [];
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.length || view.getUint32(offset, true) !== 0x02014b50) throw new Error('Invalid ZIP central directory.');
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Invalid ZIP local header.');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    if (start > buffer.length || compressedSize > buffer.length - start) throw new Error('Invalid ZIP entry bounds.');
    const compressed = buffer.subarray(start, start + compressedSize);
    if (method !== 0 && method !== 8) throw new Error(`Unsupported ZIP compression method ${method}.`);
    const data = method === 0 ? compressed : inflateRawSync(compressed);
    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function scanArchive(path) {
  const display = relative(root, path).replaceAll('\\', '/');
  if (statSync(path).size > MAX_INLINE_SCAN && !['.zip', '.apk', '.aab'].includes(extname(path).toLowerCase())) {
    scanLargeFile(path, display);
    return;
  }
  const buffer = readFileSync(path);
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    scanBuffer(display, buffer);
    return;
  }
  for (const entry of zipEntries(buffer)) {
    const entryPath = `${display}!${entry.name}`;
    if (forbiddenSensitivePath.test(entry.name) || /(^|\/)(\.env(?:\.|$)|google-services\.json|agent-config\.local\.json)$/i.test(entry.name)) report(entryPath, 'forbidden archived filename');
    scanBuffer(entryPath, entry.data);
  }
}

function walk(path) {
  try {
    const stat = statSync(path);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path)) walk(join(path, entry));
    } else {
      if (/\.(?:zip|apk|aab|asar)$/i.test(path)) scanArchive(path);
      else scanFile(path);
    }
  } catch (error) {
    report(relative(root, path).replaceAll('\\', '/'), `audit failed closed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\u0000').filter(Boolean);
for (const file of tracked) scanFile(join(root, file), true);

if (args.has('--history')) {
  const objects = execFileSync('git', ['rev-list', '--objects', '--all'], { encoding: 'utf8' }).split('\n');
  const rows = objects.map((line) => {
    const split = line.indexOf(' ');
    return split < 0 ? null : { oid: line.slice(0, split), path: line.slice(split + 1) };
  }).filter(Boolean);
  const types = execFileSync('git', ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], {
    input: `${rows.map((row) => row.oid).join('\n')}\n`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  }).split('\n');
  const blobs = new Map();
  for (const line of types) {
    const [oid, type, size] = line.split(' ');
    if (type === 'blob') blobs.set(oid, Number(size));
  }
  for (const row of rows) {
    const size = blobs.get(row.oid);
    if (size === undefined) continue;
    if (forbiddenPath.test(row.path)) {
      report(`history:${row.path}`, 'forbidden historical path');
      continue;
    }
    if (size > MAX_INLINE_SCAN) {
      report(`history:${row.path}`, 'historical blob exceeds the inline scan limit');
      continue;
    }
    const buffer = execFileSync('git', ['cat-file', 'blob', row.oid], { maxBuffer: 64 * 1024 * 1024 });
    scanBuffer(`history:${row.path}`, buffer);
  }
}

for (const target of args) {
  if (target.startsWith('--')) continue;
  walk(join(root, target));
}

if (findings.length) {
  console.error(`Zero-leak audit failed with ${findings.length} finding(s):`);
  for (const finding of findings.slice(0, 100)) console.error(`- ${finding}`);
  process.exitCode = 1;
} else {
  console.log('Zero-leak audit passed: tracked files and requested artifacts contain no forbidden data patterns.');
}
