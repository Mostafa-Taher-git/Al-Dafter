import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import selfsigned from 'selfsigned';
import { createZip } from '../../scripts/package-ota.mjs';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

async function startStaticServer(root: string): Promise<{ server: ReturnType<typeof createServer>; url: string }> {
  const pems = await selfsigned.generate([{ name: 'commonName', value: 'localhost' }], {
    extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }],
  });
  const server = createServer({ key: pems.private, cert: pems.cert }, (request, response) => {
    void (async () => {
      const pathname = new URL(request.url ?? '/', 'https://localhost').pathname;
      const file = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (file !== root && !file.startsWith(`${root}${sep}`)) { response.writeHead(403); response.end(); return; }
      try {
        const data = await readFile(file);
        response.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
        response.end(data);
      } catch {
        response.writeHead(404); response.end();
      }
    })();
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Test HTTPS server did not start.');
  return { server, url: `https://localhost:${address.port}/` };
}

async function writeBundle(root: string, version: string): Promise<void> {
  writeFileSync(join(root, 'index.html'), `<!doctype html><html><body><h1 id="version">${version}</h1><script src="/app.js"></script></body></html>`);
  writeFileSync(join(root, 'app.js'), `document.body.dataset.version = ${JSON.stringify(version)}; if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');`);
  const assets = ['/index.html', '/app.js', '/sw.js'].map((path) => {
    const data = readFileSync(join(root, path.slice(1)));
    return { path, sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  });
  const manifest = { schema: 1, version, createdAt: new Date().toISOString(), entry: '/index.html', assets };
  mkdirSync(join(root, 'ota'), { recursive: true });
  writeFileSync(join(root, 'ota', 'manifest.json'), JSON.stringify(manifest));
}

async function writeRemoteBundle(root: string, version: string, baseUrl: string): Promise<void> {
  writeFileSync(join(root, 'index.html'), `<!doctype html><html><body><h1 id="version">${version}</h1><script src="/app.js"></script></body></html>`);
  writeFileSync(join(root, 'app.js'), `document.body.dataset.version = ${JSON.stringify(version)}; if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');`);
  const paths = ['/index.html', '/app.js', '/sw.js'];
  const assets = paths.map((path) => {
    const data = readFileSync(join(root, path.slice(1)));
    return { path, sha256: createHash('sha256').update(data).digest('hex'), size: data.length };
  });
  const bundle = createZip(paths.map((path) => ({ path, data: readFileSync(join(root, path.slice(1))) })));
  writeFileSync(join(root, 'web-bundle.zip'), bundle);
  const manifest = {
    schema: 2,
    version,
    createdAt: new Date().toISOString(),
    entry: '/index.html',
    bundle: { url: `${baseUrl}web-bundle.zip`, sha256: createHash('sha256').update(bundle).digest('hex'), size: bundle.length },
    assets,
  };
  mkdirSync(join(root, 'ota'), { recursive: true });
  writeFileSync(join(root, 'ota', 'manifest.json'), JSON.stringify(manifest));
}

test('web OTA verifies SHA-256 before activation and rolls back to the previous bundle', async () => {
  test.setTimeout(45_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-ota-e2e-'));
  const rendererRoot = mkdtempSync(join(tmpdir(), 'al-dafter-ota-shell-'));
  const { server, url } = await startStaticServer(rendererRoot);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    copyFileSync(join(process.cwd(), 'src', 'renderer', 'public', 'sw.js'), join(rendererRoot, 'sw.js'));
    await writeBundle(rendererRoot, 'v1');
    browser = await chromium.launch({ headless: true, args: ['--ignore-certificate-errors'] });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'allow' });
    const page = await context.newPage();
    await page.goto(url);
    await expect(page.locator('#version')).toHaveText('v1');
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    await writeBundle(rendererRoot, 'v2');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('OTA ready message timed out.')), 15_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'AL_DAFTER_OTA_READY') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_CHECK' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v1');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('OTA apply message timed out.')), 10_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'AL_DAFTER_OTA_APPLIED') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_APPLY' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v2');

    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('OTA rollback message timed out.')), 10_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'AL_DAFTER_OTA_ROLLED_BACK') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_ROLLBACK' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v1');

    await page.evaluate(() => {
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_ROLLBACK' }));
    });
    await page.waitForTimeout(200);
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v1');

    await writeBundle(rendererRoot, 'v3');
    const manifestPath = join(rendererRoot, 'ota', 'manifest.json');
    const tampered = JSON.parse(readFileSync(manifestPath, 'utf8'));
    tampered.assets.find((asset: { path: string }) => asset.path === '/app.js').sha256 = '0'.repeat(64);
    writeFileSync(manifestPath, JSON.stringify(tampered));
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('OTA checksum error message timed out.')), 10_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'AL_DAFTER_OTA_ERROR') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_CHECK' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v1');
  } finally {
    await browser?.close();
    await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(rendererRoot, { recursive: true, force: true });
  }
});

test('web OTA installs a checksummed GitHub-style ZIP bundle only after apply', async () => {
  test.setTimeout(45_000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-ota-zip-'));
  const rendererRoot = mkdtempSync(join(tmpdir(), 'al-dafter-ota-zip-shell-'));
  const { server, url } = await startStaticServer(rendererRoot);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    copyFileSync(join(process.cwd(), 'src', 'renderer', 'public', 'sw.js'), join(rendererRoot, 'sw.js'));
    await writeBundle(rendererRoot, 'v1');
    browser = await chromium.launch({ headless: true, args: ['--ignore-certificate-errors'] });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'allow' });
    const page = await context.newPage();
    await page.goto(url);
    await expect(page.locator('#version')).toHaveText('v1');
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    await writeRemoteBundle(rendererRoot, 'v2', url);
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('ZIP OTA ready message timed out.')), 15_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type === 'AL_DAFTER_OTA_ERROR') {
          window.clearTimeout(timer);
          reject(new Error(String(event.data.message ?? 'ZIP OTA failed.')));
          return;
        }
        if (event.data?.type !== 'AL_DAFTER_OTA_READY') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_CHECK' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v1');
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('ZIP OTA apply message timed out.')), 10_000);
      navigator.serviceWorker.addEventListener('message', (event) => {
        if (event.data?.type !== 'AL_DAFTER_OTA_APPLIED') return;
        window.clearTimeout(timer);
        resolve();
      });
      void navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: 'AL_DAFTER_OTA_APPLY' }));
    }));
    await page.reload();
    await expect(page.locator('#version')).toHaveText('v2');
  } finally {
    await browser?.close();
    await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(rendererRoot, { recursive: true, force: true });
  }
});

test('web app boots and persists locally without a backend', async () => {
  const { server, url } = await startStaticServer(join(process.cwd(), 'out', 'renderer'));
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: true, args: ['--ignore-certificate-errors'] });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'allow' });
    const page = await context.newPage();
    const apiRequests: string[] = [];
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
    });
    await page.goto(url);
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-header-button[aria-label="New page"]').click();
    await page.locator('.editor-title').fill('Browser local page');
    await page.locator('.editor-title').press('Enter');
    await page.locator('.bn-inline-content').first().fill('Browser persisted content');
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Browser local page' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Browser local page');
    await expect(page.locator('.bn-inline-content').first()).toContainText('Browser persisted content');
    expect(apiRequests).toEqual([]);
  } finally {
    await browser?.close();
    await new Promise<void>((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
  }
});
