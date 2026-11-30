import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const root = process.cwd();
const args = new Set(process.argv.slice(2));
const forbiddenPath = /(^|\/)(userData|backups|\.al-dafter|storage|cache|\.cache|private-media|uploads)(\/|$)|\.(?:sqlite3?-[^/]+|sqlite3?|db-[^/]+|db|jks|keystore|p12|pfx|pem|key|env|har|log|apk|aab|exe|appimage|deb|zip|7z|rar)$|(^|\/)(google-services\.json|agent-config\.local\.json)$|(^|\/)\.env(?:\.|$)/i;
const forbiddenContent = [
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
  ['P2P pairing payload', /ADP2P1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/],
  ['Android secret assignment', /ANDROID_KEYSTORE_BASE64\s*[:=]\s*[A-Za-z0-9+/]{80,}={0,2}/],
  ['local user path', /[A-Z]:\\Users\\[^\\\s"']+/i],
];
const textExtensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.yml', '.yaml', '.md', '.txt', '.html', '.css', '.xml', '.gradle', '.properties', '.gitignore', '']);
const binaryExtensions = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.pdf']);
const findings = [];

function report(path, reason) {
  findings.push(`${path}: ${reason}`);
}

function scanBuffer(path, buffer) {
  if (buffer.subarray(0, 16).toString('utf8') === 'SQLite format 3\u0000') report(path, 'SQLite database magic bytes');
  const text = buffer.toString('utf8');
  for (const [reason, pattern] of forbiddenContent) {
    if (pattern.test(text)) report(path, reason);
  }
}

function scanFile(path) {
  const display = relative(root, path).replaceAll('\\', '/');
  if (forbiddenPath.test(display)) report(display, 'forbidden filename or directory');
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return;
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
    const compressed = buffer.subarray(start, start + compressedSize);
    const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : Buffer.alloc(0);
    entries.push({ name, data });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function scanArchive(path) {
  const display = relative(root, path).replaceAll('\\', '/');
  const buffer = readFileSync(path);
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    scanBuffer(display, buffer);
    return;
  }
  for (const entry of zipEntries(buffer)) {
    const entryPath = `${display}!${entry.name}`;
    if (forbiddenPath.test(entry.name) || /(^|\/)(\.env(?:\.|$)|google-services\.json|agent-config\.local\.json)$/i.test(entry.name)) report(entryPath, 'forbidden archived filename');
    scanBuffer(entryPath, entry.data);
  }
}

function walk(path) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) walk(join(path, entry));
  } else {
    if (/\.(?:zip|apk|aab|asar)$/i.test(path)) scanArchive(path);
    else if (/\.(?:exe|appimage|deb)$/i.test(path)) {
      const display = relative(root, path).replaceAll('\\', '/');
      if (statSync(path).size <= 64 * 1024 * 1024) scanBuffer(display, readFileSync(path));
    } else scanFile(path);
  }
}

const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\u0000').filter(Boolean);
for (const file of tracked) scanFile(join(root, file));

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
    if (size > 64 * 1024 * 1024) continue;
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
