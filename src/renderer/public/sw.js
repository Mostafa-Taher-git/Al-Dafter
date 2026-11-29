const CONTROL_CACHE = 'al-dafter-ota-control-v1';
const CACHE_PREFIX = 'al-dafter-ota-v1-';
const ACTIVE_KEY = 'active';
const PREVIOUS_KEY = 'previous';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
let updatePromise = null;

function validManifest(manifest) {
  if (!manifest || manifest.schema !== 1 || typeof manifest.version !== 'string' || !manifest.version) return false;
  if (!validPath(manifest.entry) || !Array.isArray(manifest.assets) || manifest.assets.length === 0) return false;
  const paths = new Set();
  for (const asset of manifest.assets) {
    if (!asset || !validPath(asset.path) || paths.has(asset.path)) return false;
    if (typeof asset.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(asset.sha256)) return false;
    if (!Number.isSafeInteger(asset.size) || asset.size < 0) return false;
    paths.add(asset.path);
  }
  return paths.has(manifest.entry);
}

function validPath(path) {
  return typeof path === 'string' && path.startsWith('/') && !path.includes('..') && !path.includes('\\') && !path.includes('\0');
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

async function activeState() {
  return readControl(ACTIVE_KEY);
}

async function sha256(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function installVersion(manifest) {
  if (!validManifest(manifest)) throw new Error('The OTA manifest is invalid.');
  const current = await activeState();
  if (current?.version === manifest.version) return current;
  const safeVersion = manifest.version.replace(/[^a-zA-Z0-9._-]/g, '-');
  const cacheName = `${CACHE_PREFIX}${safeVersion}-${crypto.randomUUID()}`;
  const cache = await caches.open(cacheName);
  try {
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
    await cache.put('/ota/manifest.json', new Response(JSON.stringify(manifest), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    const next = { version: manifest.version, cacheName, manifest };
    const control = await caches.open(CONTROL_CACHE);
    if (current) await control.put(PREVIOUS_KEY, new Response(JSON.stringify(current), { headers: { 'Content-Type': 'application/json' } }));
    await control.put(ACTIVE_KEY, new Response(JSON.stringify(next), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    return next;
  } catch (error) {
    await caches.delete(cacheName);
    throw error;
  }
}

async function notifyClients(type, detail = {}) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const client of clients) client.postMessage({ type, ...detail });
}

async function fetchManifest() {
  const response = await fetch('/ota/manifest.json', { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) throw new Error('The OTA manifest is not available.');
  const manifest = await response.json();
  if (!validManifest(manifest)) throw new Error('The OTA manifest is invalid.');
  return manifest;
}

async function checkForUpdate() {
  if (updatePromise) return updatePromise;
  updatePromise = (async () => {
    const manifest = await fetchManifest();
    const current = await activeState();
    if (current?.version === manifest.version) return { updated: false, version: current.version };
    const installed = await installVersion(manifest);
    await notifyClients('AL_DAFTER_OTA_READY', { version: installed.version });
    return { updated: true, version: installed.version };
  })().catch((error) => {
    void notifyClients('AL_DAFTER_OTA_ERROR', { message: error instanceof Error ? error.message : String(error) });
    throw error;
  }).finally(() => {
    updatePromise = null;
  });
  return updatePromise;
}

async function initialize() {
  const current = await activeState();
  if (current) return current;
  const manifest = await fetchManifest();
  return installVersion(manifest);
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
  const keep = new Set([CONTROL_CACHE, current?.cacheName, previous?.cacheName].filter(Boolean));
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
  if (event.data?.type === 'AL_DAFTER_OTA_ROLLBACK') void rollback().catch(() => undefined);
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'al-dafter-ota-check') event.waitUntil(checkForUpdate().catch(() => undefined));
});

setInterval(() => void checkForUpdate().catch(() => undefined), CHECK_INTERVAL_MS);
