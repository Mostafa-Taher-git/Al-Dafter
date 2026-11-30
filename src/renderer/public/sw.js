const CONTROL_CACHE = 'al-dafter-ota-control-v1';
const CACHE_PREFIX = 'al-dafter-ota-v1-';
const ACTIVE_KEY = 'active';
const PREVIOUS_KEY = 'previous';
const STAGED_KEY = 'staged';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const REMOTE_MANIFEST_URL = 'https://api.github.com/repos/Mostafa-Taher-git/Al-Dafter/contents/ota-manifest.json?ref=ota';
const TRUSTED_RELEASE_HOSTS = new Set(['raw.githubusercontent.com']);
let updatePromise = null;
let checkQueued = false;

function validPath(path) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('..') && !path.includes('\\') && !path.includes('\0');
}

function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    if (TRUSTED_RELEASE_HOSTS.has(url.hostname)) return true;
    return (self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1') && url.hostname === self.location.hostname;
  } catch {
    return false;
  }
}

function validManifest(manifest) {
  if (!manifest || (manifest.schema !== 1 && manifest.schema !== 2) || typeof manifest.version !== 'string' || !manifest.version) return false;
  if (!validPath(manifest.entry) || !Array.isArray(manifest.assets) || manifest.assets.length === 0) return false;
  const paths = new Set();
  for (const asset of manifest.assets) {
    if (!asset || !validPath(asset.path) || paths.has(asset.path)) return false;
    if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) return false;
    if (!Number.isSafeInteger(asset.size) || asset.size < 0) return false;
    paths.add(asset.path);
  }
  if (!paths.has(manifest.entry)) return false;
  if (manifest.schema === 1) return true;
  if (!manifest.bundle || !validHttpsUrl(manifest.bundle.url)) return false;
  if (typeof manifest.bundle.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(manifest.bundle.sha256)) return false;
  return Number.isSafeInteger(manifest.bundle.size) && manifest.bundle.size > 0;
}

async function readControl(key) {
  const cache = await caches.open(CONTROL_CACHE);
  const response = await cache.match(key);
  if (!response) return null;
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function writeControl(key, value) {
  const cache = await caches.open(CONTROL_CACHE);
  await cache.put(key, new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
}

async function deleteControl(key) {
  const cache = await caches.open(CONTROL_CACHE);
  await cache.delete(key);
}

async function activeState() {
  return readControl(ACTIVE_KEY);
}

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function unpackBundle(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (buffer.byteLength < 22) throw new Error('The OTA bundle is not a valid ZIP archive.');
  let endOffset = -1;
  for (let offset = buffer.byteLength - 22; offset >= Math.max(0, buffer.byteLength - 65_557); offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) { endOffset = offset; break; }
  }
  if (endOffset < 0) throw new Error('The OTA bundle ZIP directory is missing.');
  const count = view.getUint16(endOffset + 10, true);
  let offset = view.getUint32(endOffset + 16, true);
  const files = new Map();
  const decoder = new TextDecoder();
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > buffer.byteLength || view.getUint32(offset, true) !== 0x02014b50) throw new Error('The OTA bundle ZIP directory is invalid.');
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const nameStart = offset + 46;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    const path = `/${name.replace(/^\/+/, '')}`;
    if (!validPath(path) || name.endsWith('/')) {
      offset = nameStart + nameLength + extraLength + commentLength;
      continue;
    }
    if (localOffset + 30 > buffer.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('The OTA bundle contains an invalid ZIP entry.');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + compressedSize > buffer.byteLength) throw new Error('The OTA bundle contains a truncated ZIP entry.');
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = new Uint8Array(compressed);
    else if (method === 8) data = await inflateRaw(compressed);
    else throw new Error(`The OTA bundle uses unsupported ZIP compression method ${method}.`);
    if (data.byteLength !== uncompressedSize) throw new Error(`The OTA bundle entry size is invalid: ${path}`);
    if (files.has(path)) throw new Error(`The OTA bundle contains a duplicate entry: ${path}`);
    files.set(path, data);
    offset = nameStart + nameLength + extraLength + commentLength;
  }
  return files;
}

async function cacheRemoteBundle(cache, manifest) {
  const response = await fetch(manifest.bundle.url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('The OTA bundle could not be downloaded.');
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== manifest.bundle.size || await sha256(buffer) !== manifest.bundle.sha256) {
    throw new Error('The OTA bundle checksum does not match.');
  }
  const files = await unpackBundle(buffer);
  if (files.size !== manifest.assets.length) throw new Error('The OTA bundle contents do not match the manifest.');
  for (const asset of manifest.assets) {
    const data = files.get(asset.path);
    if (!data) throw new Error(`The OTA bundle is missing: ${asset.path}`);
    if (data.byteLength !== asset.size || await sha256(data) !== asset.sha256) {
      throw new Error(`OTA checksum mismatch: ${asset.path}`);
    }
    const extension = asset.path.slice(asset.path.lastIndexOf('.'));
    const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
    await cache.put(asset.path, new Response(data, { status: 200, headers: { 'Content-Type': contentTypes[extension] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' } }));
  }
}

async function cacheLocalAssets(cache, manifest) {
  for (const asset of manifest.assets) {
    const response = await fetch(asset.path, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) throw new Error(`OTA asset failed: ${asset.path}`);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength !== asset.size || await sha256(buffer) !== asset.sha256) {
      throw new Error(`OTA checksum mismatch: ${asset.path}`);
    }
    await cache.put(asset.path, new Response(buffer, {
      status: 200,
      headers: { 'Content-Type': response.headers.get('Content-Type') ?? 'application/octet-stream', 'Cache-Control': 'no-cache' },
    }));
  }
}

async function stageVersion(manifest) {
  if (!validManifest(manifest)) throw new Error('The OTA manifest is invalid.');
  const current = await activeState();
  if (current?.version === manifest.version) {
    await deleteControl(STAGED_KEY);
    return current;
  }
  const safeVersion = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '-');
  const cacheName = `${CACHE_PREFIX}${safeVersion}-${crypto.randomUUID()}`;
  const cache = await caches.open(cacheName);
  try {
    if (manifest.schema === 2) await cacheRemoteBundle(cache, manifest);
    else await cacheLocalAssets(cache, manifest);
    await cache.put('/ota/manifest.json', new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    const staged = { version: manifest.version, cacheName, manifest };
    await writeControl(STAGED_KEY, staged);
    return staged;
  } catch (error) {
    await caches.delete(cacheName);
    await deleteControl(STAGED_KEY);
    throw error;
  }
}

async function applyStagedVersion() {
  const staged = await readControl(STAGED_KEY);
  if (!staged) throw new Error('No verified OTA bundle is ready to apply.');
  const stagedCache = await caches.open(staged.cacheName);
  if (!await stagedCache.match(staged.manifest.entry)) throw new Error('The staged OTA bundle is no longer available.');
  const current = await activeState();
  if (current) await writeControl(PREVIOUS_KEY, current);
  await writeControl(ACTIVE_KEY, staged);
  await deleteControl(STAGED_KEY);
  await cleanupCaches();
  await notifyClients('AL_DAFTER_OTA_APPLIED', { version: staged.version });
  return staged;
}

async function notifyClients(type, detail = {}) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const client of clients) client.postMessage({ type, ...detail });
}

async function fetchManifest() {
  const localTestHost = self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1';
  const response = await fetch(localTestHost ? '/ota/manifest.json' : `${REMOTE_MANIFEST_URL}&t=${Date.now()}`, {
    cache: 'no-store',
    credentials: localTestHost ? 'same-origin' : 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('The OTA manifest is not available.');
  const payload = await response.json();
  let manifest = payload;
  if (!localTestHost) {
    if (payload?.encoding !== 'base64' || typeof payload.content !== 'string') throw new Error('The OTA manifest response is invalid.');
    const binary = atob(payload.content.replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  }
  if (!validManifest(manifest)) throw new Error('The OTA manifest is invalid.');
  return manifest;
}

async function checkForUpdate() {
  if (updatePromise) {
    checkQueued = true;
    return updatePromise;
  }
  updatePromise = (async () => {
    const manifest = await fetchManifest();
    const current = await activeState();
    if (current?.version === manifest.version) {
      await deleteControl(STAGED_KEY);
      return { updated: false, version: current.version };
    }
    const staged = await stageVersion(manifest);
    await notifyClients('AL_DAFTER_OTA_READY', { version: staged.version });
    return { updated: true, version: staged.version };
  })().catch((error) => {
    void notifyClients('AL_DAFTER_OTA_ERROR', { message: error instanceof Error ? error.message : String(error) });
    throw error;
  }).finally(() => {
    updatePromise = null;
    if (checkQueued) {
      checkQueued = false;
      void checkForUpdate().catch(() => undefined);
    }
  });
  return updatePromise;
}

async function initialize() {
  const current = await activeState();
  if (current) return current;
  const manifest = await fetchManifest();
  await stageVersion(manifest);
  return applyStagedVersion();
}

async function rollback() {
  const current = await activeState();
  const previous = await readControl(PREVIOUS_KEY);
  if (!previous || previous.cacheName === current?.cacheName) throw new Error('No previous OTA bundle is available.');
  const control = await caches.open(CONTROL_CACHE);
  await control.put(ACTIVE_KEY, new Response(JSON.stringify(previous), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
  await control.delete(PREVIOUS_KEY);
  if (current?.cacheName) await caches.delete(current.cacheName);
  await notifyClients('AL_DAFTER_OTA_ROLLED_BACK', { version: previous.version });
  return previous;
}

async function cleanupCaches() {
  const current = await activeState();
  const previous = await readControl(PREVIOUS_KEY);
  const staged = await readControl(STAGED_KEY);
  const keep = new Set([CONTROL_CACHE, current?.cacheName, previous?.cacheName, staged?.cacheName].filter(Boolean));
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && !keep.has(key)).map((key) => caches.delete(key)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(initialize().catch(() => undefined).finally(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await cleanupCaches();
    await self.clients.claim();
    await checkForUpdate().catch(() => undefined);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/ota/manifest.json') return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const current = await activeState();
      if (current) {
        const cache = await caches.open(current.cacheName);
        const cached = await cache.match('/index.html');
        if (cached) return cached;
      }
      return fetch(request);
    })());
    return;
  }
  event.respondWith((async () => {
    const current = await activeState();
    if (current) {
      const cache = await caches.open(current.cacheName);
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    const response = await fetch(request);
    if (response.ok && current) {
      const cache = await caches.open(current.cacheName);
      void cache.put(request, response.clone());
    }
    return response;
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'AL_DAFTER_OTA_CHECK') void checkForUpdate().catch(() => undefined);
  if (event.data?.type === 'AL_DAFTER_OTA_APPLY') void applyStagedVersion().catch(() => undefined);
  if (event.data?.type === 'AL_DAFTER_OTA_ROLLBACK') void rollback().catch(() => undefined);
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'al-dafter-ota-check') event.waitUntil(checkForUpdate().catch(() => undefined));
});

setInterval(() => void checkForUpdate().catch(() => undefined), CHECK_INTERVAL_MS);
