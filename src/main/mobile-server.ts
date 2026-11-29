import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import selfsigned from 'selfsigned';
import QRCode from 'qrcode';
import { Vault, VaultError } from '../shared/data/vault.js';
import { sanitizeContent } from '../shared/content.js';
import type { CellValue, MobileAccessStatus, PairSyncDeviceResult, SyncDevice, SyncMode } from '../shared/types.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function lanAddress(): string {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(value));
}

async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 1_000_000) throw new HttpError(413, 'Request body is too large.');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Request body must be a JSON object.');
  }
  return value as Record<string, unknown>;
}

class HttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

interface DeviceScope {
  pageIds: Set<string> | null;
  databaseIds: Set<string> | null;
}

function deviceScope(vault: Vault, device: SyncDevice): DeviceScope {
  if (device.mode === 'full') return { pageIds: null, databaseIds: null };
  const children = new Map<string, string[]>();
  for (const page of vault.listPages(true)) {
    if (!page.parentId) continue;
    const siblings = children.get(page.parentId) ?? [];
    siblings.push(page.id);
    children.set(page.parentId, siblings);
  }
  const pageIds = new Set(device.pageIds);
  const queue = [...device.pageIds];
  for (let index = 0; index < queue.length; index += 1) {
    for (const child of children.get(queue[index]!) ?? []) {
      if (pageIds.has(child)) continue;
      pageIds.add(child);
      queue.push(child);
    }
  }
  const databaseIds = new Set(vault.listDatabases()
    .filter((database) => database.pageId !== null && pageIds.has(database.pageId))
    .map((database) => database.id));
  return { pageIds, databaseIds };
}

function requirePageScope(scope: DeviceScope, pageId: string): void {
  if (scope.pageIds && !scope.pageIds.has(pageId)) {
    throw new HttpError(403, 'This page is outside the device sync scope.');
  }
}

function requireDatabaseScope(scope: DeviceScope, databaseId: string): void {
  if (scope.databaseIds && !scope.databaseIds.has(databaseId)) {
    throw new HttpError(403, 'This database is outside the device sync scope.');
  }
}

function requireDatabaseRowScope(vault: Vault, scope: DeviceScope, id: string): void {
  const row = vault.getDatabaseRow(id);
  requireDatabaseScope(scope, row.databaseId);
  if (row.pageId === null) throw new HttpError(403, 'This database row is outside the device sync scope.');
  requirePageScope(scope, row.pageId);
}

function requireCommentScope(vault: Vault, scope: DeviceScope, id: string): void {
  requirePageScope(scope, vault.getComment(id).pageId);
}

function requireBlockScope(vault: Vault, scope: DeviceScope, id: string): void {
  requirePageScope(scope, vault.getBlock(id).pageId);
}

function scopedStatus(vault: Vault, observer: Vault, scope: DeviceScope) {
  const status = observer.status();
  if (!scope.pageIds) return status;
  const pages = vault.listPages(false).filter((page) => scope.pageIds!.has(page.id));
  return {
    ...status,
    pageCount: pages.length,
    blockCount: pages.reduce((count, page) => count + vault.listBlocks(page.id).length, 0),
  };
}

export class MobileServer {
  private server: ReturnType<typeof createServer> | null = null;
  private pairingToken = randomBytes(24).toString('hex');
  private pairingExpiresAt = 0;
  private address = '';
  private port = 0;
  private url = '';
  private qrDataUrl = '';
  private enabled = false;
  private observerVault: Vault | null = null;
  private readonly authAttempts = new Map<string, { count: number; resetAt: number }>();
  private readonly presenceWrites = new Map<string, number>();

  constructor(
    private readonly dataDir: string,
    private readonly rendererRoot: string,
  ) {}

  status(): MobileAccessStatus {
    return { enabled: this.enabled, url: this.url, qrDataUrl: this.qrDataUrl, pairingExpiresAt: this.pairingExpiresAt || null };
  }

  async regeneratePairing(): Promise<MobileAccessStatus> {
    if (!this.enabled) throw new HttpError(400, 'Enable sync before generating a pairing link.');
    this.pairingToken = randomBytes(24).toString('hex');
    this.pairingExpiresAt = Date.now() + 10 * 60_000;
    this.url = `https://${this.address}:${this.port}/#pair=${this.pairingToken}`;
    this.qrDataUrl = await QRCode.toDataURL(this.url, { margin: 1, width: 320 });
    return this.status();
  }

  listDevices(): SyncDevice[] {
    return this.withVault((vault) => vault.listSyncDevices());
  }

  updateDevice(id: string, patch: { name?: string; mode?: SyncMode; pageIds?: string[] }): SyncDevice {
    return this.withVault((vault) => vault.updateSyncDevice(id, patch));
  }

  revokeDevice(id: string): void {
    this.withVault((vault) => vault.revokeSyncDevice(id));
  }

  private withVault<T>(operation: (vault: Vault) => T): T {
    const vault = Vault.open(this.dataDir);
    try {
      return operation(vault);
    } finally {
      vault.close();
    }
  }

  async setEnabled(enabled: boolean): Promise<MobileAccessStatus> {
    if (enabled === this.enabled) return this.status();
    if (!enabled) {
      await this.stop();
      return this.status();
    }

    const address = lanAddress();
    const notAfterDate = new Date();
    notAfterDate.setFullYear(notAfterDate.getFullYear() + 1);
    const pems = await selfsigned.generate([{ name: 'commonName', value: address }], {
      algorithm: 'sha256',
      keySize: 2048,
      notAfterDate,
      extensions: [
        { name: 'subjectAltName', altNames: [{ type: 7, ip: address }, { type: 2, value: 'localhost' }] },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
      ],
    });
    const root = resolve(process.env.AL_DAFTER_RENDERER_DIR ?? this.rendererRoot);
    const server = createServer({ key: pems.private, cert: pems.cert }, (request, response) => {
      void this.handle(request, response, root, address).catch((error) => {
        const status = error instanceof HttpError
          ? error.status
          : error instanceof VaultError
            ? error.code === 'not_found' ? 404 : error.code === 'conflict' ? 409 : 400
            : error instanceof SyntaxError ? 400 : 500;
        const message = status === 500 ? 'Internal server error.' : error instanceof Error ? error.message : 'Request failed.';
        json(response, status, { error: message });
      });
    });

    const configuredPort = Number(process.env.AL_DAFTER_SYNC_PORT ?? 4765);
    if (!Number.isInteger(configuredPort) || configuredPort < 1 || configuredPort > 65535) {
      throw new HttpError(400, 'AL_DAFTER_SYNC_PORT must be a valid TCP port.');
    }
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject);
      server.listen(configuredPort, '0.0.0.0', () => resolveListen());
    });
    const port = (server.address() as { port: number }).port;
    this.server = server;
    this.address = address;
    this.port = port;
    this.observerVault = Vault.open(this.dataDir);
    this.enabled = true;
    this.pairingToken = randomBytes(24).toString('hex');
    this.pairingExpiresAt = Date.now() + 10 * 60_000;
    this.url = `https://${address}:${port}/#pair=${this.pairingToken}`;
    this.qrDataUrl = await QRCode.toDataURL(this.url, { margin: 1, width: 320 });
    return this.status();
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.enabled = false;
    this.url = '';
    this.qrDataUrl = '';
    this.pairingToken = randomBytes(24).toString('hex');
    this.pairingExpiresAt = 0;
    this.address = '';
    this.port = 0;
    this.authAttempts.clear();
    this.presenceWrites.clear();
    this.observerVault?.close();
    this.observerVault = null;
    if (!server) return;
    await new Promise<void>((resolveStop) => server.close(() => resolveStop()));
  }

  private touchPresence(deviceId: string): void {
    const now = Date.now();
    const previous = this.presenceWrites.get(deviceId);
    if (previous !== undefined && now - previous < 60_000) return;
    this.observerVault?.touchSyncDevice(deviceId, now);
    this.presenceWrites.set(deviceId, now);
  }

  private bearerToken(request: IncomingMessage): string {
    const header = request.headers.authorization ?? '';
    return header.startsWith('Bearer ') ? header.slice(7) : '';
  }

  private authenticate(request: IncomingMessage): SyncDevice | null {
    return this.observerVault?.findByToken(this.bearerToken(request)) ?? null;
  }

  private validPairingToken(value: unknown): boolean {
    if (Date.now() > this.pairingExpiresAt || typeof value !== 'string') return false;
    const supplied = Buffer.from(value);
    const expected = Buffer.from(this.pairingToken);
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  private async pairDevice(payload: Record<string, unknown>): Promise<PairSyncDeviceResult> {
    if (!this.validPairingToken(payload.pairingToken)) throw new HttpError(401, 'Invalid or expired pairing token.');
    const result = this.withVault((vault) => vault.createSyncDevice({
      name: payload.name as string,
      platform: payload.platform as string,
    }));
    this.pairingToken = randomBytes(24).toString('hex');
    this.pairingExpiresAt = Date.now() + 10 * 60_000;
    this.url = `https://${this.address}:${this.port}/#pair=${this.pairingToken}`;
    this.qrDataUrl = await QRCode.toDataURL(this.url, { margin: 1, width: 320 });
    return result;
  }

  private rateLimited(request: IncomingMessage): boolean {
    const key = request.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    const current = this.authAttempts.get(key);
    if (!current || current.resetAt < now) {
      this.authAttempts.set(key, { count: 1, resetAt: now + 60_000 });
      return false;
    }
    current.count += 1;
    return current.count > 30;
  }

  private validHost(request: IncomingMessage, address: string): boolean {
    const host = (request.headers.host ?? '').split(':')[0];
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === address;
  }

  private async handle(request: IncomingMessage, response: ServerResponse, root: string, address: string): Promise<void> {
    if (!this.validHost(request, address)) {
      json(response, 403, { error: 'Untrusted host.' });
      return;
    }
    const origin = request.headers.origin;
    if (origin && origin !== `https://${request.headers.host}`) {
      json(response, 403, { error: 'Untrusted origin.' });
      return;
    }

    const url = new URL(request.url ?? '/', `https://${request.headers.host}`);
    if (url.pathname === '/api/health') {
      json(response, 200, { app: 'AL-Dafter', ok: true });
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      await this.serveStatic(url.pathname, root, response);
      return;
    }
    const method = request.method ?? 'GET';
    const path = url.pathname;
    if (path === '/api/devices/pair') {
      if (method !== 'POST') throw new HttpError(405, 'Use POST to pair a device.');
      if (this.rateLimited(request)) throw new HttpError(429, 'Too many pairing attempts. Try again in a minute.');
      const result = await this.pairDevice(await body(request));
      this.authAttempts.delete(request.socket.remoteAddress ?? 'unknown');
      json(response, 200, result);
      return;
    }

    const device = this.authenticate(request);
    if (!device) {
      if (this.rateLimited(request)) {
        json(response, 429, { error: 'Too many authentication attempts. Try again in a minute.' });
      } else {
        json(response, 401, { error: 'Pair this device from AL-Dafter settings.' });
      }
      return;
    }
    this.authAttempts.delete(request.socket.remoteAddress ?? 'unknown');

    const vault = Vault.open(this.dataDir);
    try {
      const current = vault.findByToken(this.bearerToken(request));
      if (!current) throw new HttpError(401, 'This paired device has been revoked.');
      this.touchPresence(current.id);
      const payload = method === 'GET' ? {} : await body(request);

      if (path === '/api/devices' || path.startsWith('/api/devices/')) {
        if (current.mode !== 'full') throw new HttpError(403, 'Full sync is required to manage paired devices.');
        if (path === '/api/devices' && method === 'GET') {
          json(response, 200, vault.listSyncDevices()); return;
        }
        if (path.startsWith('/api/devices/') && method === 'PATCH') {
          const id = path.slice('/api/devices/'.length);
          json(response, 200, vault.updateSyncDevice(id, payload as { name?: string; mode?: SyncMode; pageIds?: string[] })); return;
        }
        if (path.startsWith('/api/devices/') && method === 'DELETE') {
          vault.revokeSyncDevice(path.slice('/api/devices/'.length)); json(response, 200, { ok: true }); return;
        }
      }
      const scope = deviceScope(vault, current);
      if (path === '/api/status' && method === 'GET') {
        json(response, 200, scopedStatus(vault, this.observerVault ?? vault, scope)); return;
      }
      if (path === '/api/integrity' && method === 'GET') {
        json(response, 200, { integrity: vault.integrityCheck() }); return;
      }
      if (path === '/api/pages' && method === 'GET') {
        const pages = vault.listPages(url.searchParams.get('trash') === '1');
        json(response, 200, scope.pageIds ? pages.filter((page) => scope.pageIds!.has(page.id)) : pages); return;
      }
      if (path === '/api/pages' && method === 'POST') {
        if (scope.pageIds) {
          if (typeof payload.parentId !== 'string' || !payload.parentId) {
            throw new HttpError(403, 'Selected devices can only create pages inside their sync scope.');
          }
          requirePageScope(scope, payload.parentId);
        }
        json(response, 200, vault.createPage(payload as Parameters<Vault['createPage']>[0])); return;
      }
      if (path.startsWith('/api/pages/') && method === 'GET') {
        const id = path.slice('/api/pages/'.length);
        requirePageScope(scope, id);
        const detail = vault.getPage(id);
        if (scope.pageIds) detail.children = detail.children.filter((page) => scope.pageIds!.has(page.id));
        json(response, 200, detail); return;
      }
      if (path.startsWith('/api/pages/') && method === 'PATCH') {
        const id = path.slice('/api/pages/'.length);
        requirePageScope(scope, id);
        json(response, 200, vault.updatePage(id, payload as Parameters<Vault['updatePage']>[1])); return;
      }
      if (path.startsWith('/api/pages/') && path.endsWith('/move') && method === 'POST') {
        const id = path.slice('/api/pages/'.length, -'/move'.length);
        const parentId = String(payload.parentId ?? '') || null;
        requirePageScope(scope, id);
        if (scope.pageIds && parentId === null) throw new HttpError(403, 'Selected devices cannot move pages outside their sync scope.');
        if (parentId !== null) requirePageScope(scope, parentId);
        json(response, 200, vault.movePage(id, parentId)); return;
      }
      if (path.startsWith('/api/pages/') && path.endsWith('/trash') && method === 'POST') {
        const id = path.slice('/api/pages/'.length, -'/trash'.length);
        requirePageScope(scope, id);
        vault.trashPage(id); json(response, 200, { ok: true }); return;
      }
      if (path.startsWith('/api/pages/') && path.endsWith('/restore') && method === 'POST') {
        const id = path.slice('/api/pages/'.length, -'/restore'.length);
        requirePageScope(scope, id);
        json(response, 200, vault.restorePage(id)); return;
      }
      if (path === '/api/blocks' && method === 'POST') {
        const pageId = String(payload.pageId ?? '');
        requirePageScope(scope, pageId);
        json(response, 200, vault.insertBlocks(pageId, payload.blocks as Parameters<Vault['insertBlocks']>[1])); return;
      }
      if (path.startsWith('/api/blocks/') && method === 'GET') {
        const id = path.slice('/api/blocks/'.length);
        requireBlockScope(vault, scope, id);
        json(response, 200, vault.getBlock(id)); return;
      }
      if (path.startsWith('/api/blocks/') && method === 'PATCH') {
        const id = path.slice('/api/blocks/'.length);
        requireBlockScope(vault, scope, id);
        let updated;
        try {
          updated = vault.updateBlock(id, payload as Parameters<Vault['updateBlock']>[1]);
        } catch (error) {
          const reconcile = payload.reconcile as { content: string; kind: string; checked: boolean; data?: Record<string, unknown> } | undefined;
          if (!reconcile || typeof reconcile.content !== 'string' || typeof reconcile.kind !== 'string' || typeof reconcile.checked !== 'boolean') throw error;
          const block = vault.getBlock(id);
          const sameContent = block.content === sanitizeContent(reconcile.content);
          const sameKind = block.kind === reconcile.kind;
          const sameChecked = block.checked === Boolean(reconcile.checked);
          const sameData = JSON.stringify(block.data) === JSON.stringify(reconcile.data ?? {});
          if (!sameContent || !sameKind || !sameChecked || !sameData) throw error;
          updated = vault.updateBlock(id, { ...(payload as Parameters<Vault['updateBlock']>[1]), expectedRevision: block.revision });
        }
        json(response, 200, updated); return;
      }
      if (path.startsWith('/api/blocks/') && path.endsWith('/move') && method === 'POST') {
        const id = path.slice('/api/blocks/'.length, -'/move'.length);
        requireBlockScope(vault, scope, id);
        vault.moveBlock(id, String(payload.afterId ?? '') || null, payload.options as Parameters<Vault['moveBlock']>[2]); json(response, 200, { ok: true }); return;
      }
      if (path.startsWith('/api/blocks/') && method === 'DELETE') {
        const id = path.slice('/api/blocks/'.length);
        requireBlockScope(vault, scope, id);
        vault.deleteBlock(id); json(response, 200, { ok: true }); return;
      }
      if (path === '/api/search' && method === 'GET') {
        const numericLimit = Number(url.searchParams.get('limit') ?? 20);
        const limit = Math.min(Math.max(Number.isFinite(numericLimit) ? Math.trunc(numericLimit) : 20, 1), 100);
        const results = vault.search(url.searchParams.get('q') ?? '', limit, scope.pageIds);
        json(response, 200, results); return;
      }
      if (path === '/api/databases' && method === 'GET') {
        const databases = vault.listDatabases();
        json(response, 200, scope.pageIds
          ? databases.filter((database) => database.pageId !== null && scope.pageIds!.has(database.pageId))
          : databases); return;
      }
      if (path === '/api/databases' && method === 'POST') {
        if (scope.pageIds) {
          if (typeof payload.pageId !== 'string' || !payload.pageId) {
            throw new HttpError(403, 'Selected devices can only create databases inside their sync scope.');
          }
          requirePageScope(scope, payload.pageId);
        }
        json(response, 200, vault.createDatabase(payload as Parameters<Vault['createDatabase']>[0])); return;
      }
      if (path.startsWith('/api/databases/') && path.endsWith('/view') && method === 'PATCH') {
        const id = path.slice('/api/databases/'.length, -'/view'.length);
        requireDatabaseScope(scope, id);
        json(response, 200, vault.setDatabaseView(id, payload.viewType as Parameters<Vault['setDatabaseView']>[1], payload.viewConfig as Record<string, unknown> | undefined)); return;
      }
      if (path.startsWith('/api/databases/') && path.endsWith('/columns') && method === 'PATCH') {
        const id = path.slice('/api/databases/'.length, -'/columns'.length);
        requireDatabaseScope(scope, id);
        json(response, 200, vault.updateDatabaseColumns(id, payload.columns as Parameters<Vault['updateDatabaseColumns']>[1], payload.expectedUpdatedAt as number | undefined)); return;
      }
      if (path.startsWith('/api/databases/') && method === 'GET') {
        const id = path.slice('/api/databases/'.length);
        requireDatabaseScope(scope, id);
        const detail = vault.getDatabase(id);
        if (scope.pageIds) {
          detail.rows = detail.rows.filter((row) => row.pageId !== null && scope.pageIds!.has(row.pageId));
        }
        json(response, 200, detail); return;
      }
      if (path === '/api/database-rows' && method === 'POST') {
        const databaseId = String(payload.databaseId ?? '');
        requireDatabaseScope(scope, databaseId);
        json(response, 200, vault.addDatabaseRow(databaseId, payload.cells as Record<string, CellValue>, payload.appearance as Parameters<Vault['addDatabaseRow']>[2])); return;
      }
      if (path.startsWith('/api/database-rows/') && method === 'PATCH') {
        const id = path.slice('/api/database-rows/'.length);
        requireDatabaseRowScope(vault, scope, id);
        json(response, 200, vault.updateDatabaseRow(id, payload.cells as Record<string, CellValue>, payload.expectedRevision as number | undefined, payload.appearance as Parameters<Vault['addDatabaseRow']>[2])); return;
      }
      if (path.startsWith('/api/database-rows/') && method === 'DELETE') {
        const id = path.slice('/api/database-rows/'.length);
        requireDatabaseRowScope(vault, scope, id);
        vault.deleteDatabaseRow(id); json(response, 200, { ok: true }); return;
      }
      if (path === '/api/comments' && method === 'GET') {
        const pageId = url.searchParams.get('pageId') ?? '';
        requirePageScope(scope, pageId);
        json(response, 200, vault.listComments(pageId)); return;
      }
      if (path === '/api/comments' && method === 'POST') {
        const pageId = String(payload.pageId ?? '');
        requirePageScope(scope, pageId);
        json(response, 200, vault.addComment(pageId, String(payload.content ?? ''), typeof payload.parentId === 'string' ? payload.parentId : null)); return;
      }
      if (path.startsWith('/api/comments/') && method === 'PATCH') {
        const id = path.slice('/api/comments/'.length);
        requireCommentScope(vault, scope, id);
        json(response, 200, typeof payload.resolved === 'boolean'
          ? vault.setCommentResolved(id, payload.resolved)
          : vault.updateComment(id, String(payload.content ?? ''))); return;
      }
      if (path.startsWith('/api/comments/') && method === 'DELETE') {
        const id = path.slice('/api/comments/'.length);
        requireCommentScope(vault, scope, id);
        vault.deleteComment(id); json(response, 200, { ok: true }); return;
      }
      if (path.startsWith('/api/settings/') && method === 'GET') {
        json(response, 200, vault.getSetting(path.slice('/api/settings/'.length), null)); return;
      }
      if (path.startsWith('/api/settings/') && method === 'PUT') {
        if (scope.pageIds) throw new HttpError(403, 'Full sync is required to change workspace settings.');
        vault.setSetting(path.slice('/api/settings/'.length), payload.value); json(response, 200, { ok: true }); return;
      }
      if (path.startsWith('/api/settings/') && method === 'PATCH') {
        if (scope.pageIds) throw new HttpError(403, 'Full sync is required to change workspace settings.');
        const settings = vault.mergeSetting(path.slice('/api/settings/'.length), payload.patch as Record<string, unknown>, {});
        json(response, 200, settings); return;
      }
      if (path === '/api/backup' && method === 'POST') {
        if (scope.pageIds) throw new HttpError(403, 'Full sync is required to create a workspace backup.');
        json(response, 200, { path: vault.backup(), createdAt: Date.now() }); return;
      }
      json(response, 404, { error: 'Unknown API route.' });
    } finally {
      vault.close();
    }
  }

  private async serveStatic(pathname: string, root: string, response: ServerResponse): Promise<void> {
    const requested = pathname === '/' ? '/index.html' : pathname;
    const file = resolve(root, `.${normalize(requested)}`);
    if (file !== root && !file.startsWith(`${root}${sep}`)) {
      json(response, 403, { error: 'Invalid path.' });
      return;
    }
    try {
      const data = await readFile(file);
      const noCache = pathname === '/' || pathname === '/index.html' || pathname === '/manifest.webmanifest' || pathname === '/sw.js';
      response.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': noCache ? 'no-cache' : 'public, max-age=31536000, immutable',
        ...(extname(file) === '.html' ? { 'X-Frame-Options': 'DENY' } : {}),
      });
      response.end(data);
    } catch {
      if (extname(requested)) {
        json(response, 404, { error: 'Asset not found.' });
        return;
      }
      try {
        const fallback = await readFile(join(root, 'index.html'));
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY' });
        response.end(fallback);
      } catch {
        json(response, 503, { error: 'Renderer build is missing. Run npm run build.' });
      }
    }
  }
}
