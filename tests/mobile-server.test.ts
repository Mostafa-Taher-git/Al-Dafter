import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { request, type IncomingHttpHeaders } from 'node:http';
import { Agent } from 'node:https';
import { connect as tlsConnect } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { MobileServer } from '../src/main/mobile-server.js';
import { Vault } from '../src/shared/data/vault.js';
import type { MobileAccessStatus, PairSyncDeviceResult } from '../src/shared/types.js';

const dirs: string[] = [];
const servers: MobileServer[] = [];
const vaults: Vault[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-'));
  dirs.push(dir);
  return dir;
}

function openVault(dir: string): Vault {
  const vault = Vault.open(dir);
  vaults.push(vault);
  return vault;
}

async function startServer(dir: string): Promise<{ server: MobileServer; status: MobileAccessStatus }> {
  const server = new MobileServer(dir, join(process.cwd(), 'src', 'renderer', 'public'));
  servers.push(server);
  return { server, status: await server.setEnabled(true) };
}

function baseUrl(status: MobileAccessStatus): URL {
  const url = new URL(status.url);
  url.hash = '';
  return url;
}

function pairingToken(status: MobileAccessStatus): string {
  return new URLSearchParams(status.url.split('#')[1]).get('pair')!;
}

function authorization(token: string): IncomingHttpHeaders {
  return { Authorization: `Bearer ${token}` };
}

async function pair(status: MobileAccessStatus, name = 'Phone', platform = 'web'): Promise<PairSyncDeviceResult> {
  const response = await call(new URL('/api/devices/pair', baseUrl(status)), {}, 'POST', {
    pairingToken: pairingToken(status), name, platform,
  });
  expect(response.status).toBe(200);
  return response.body as PairSyncDeviceResult;
}

function certificate(url: URL): Promise<{ subjectaltname?: string }> {
  return new Promise((resolve, reject) => {
    const socket = tlsConnect({ host: url.hostname, port: Number(url.port), rejectUnauthorized: false }, () => {
      const cert = socket.getPeerCertificate();
      socket.end();
      resolve(cert);
    });
    socket.on('error', reject);
  });
}

function call(
  url: URL,
  headers: IncomingHttpHeaders = {},
  method = 'GET',
  payload?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method,
      headers: { ...headers, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      agent: new Agent({ rejectUnauthorized: false }),
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      response.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: response.statusCode ?? 0, body: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    req.end(payload ? JSON.stringify(payload) : undefined);
  });
}

afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
  for (const vault of vaults.splice(0)) vault.close();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('MobileServer', () => {
  it('pairs a device, keeps PWA assets, and uses only the device token for data', async () => {
    const dir = tempDir();
    const vault = openVault(dir);
    const { server, status } = await startServer(dir);
    const base = baseUrl(status);

    expect(status.enabled).toBe(true);
    expect(status).not.toHaveProperty('pairingCode');
    expect(status.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(status.url).toContain(`#pair=${pairingToken(status)}`);
    expect((await call(new URL('/api/health', base))).status).toBe(200);
    const manifest = await call(new URL('/manifest.webmanifest', base));
    expect(manifest.status).toBe(200);
    expect(manifest.body.name).toBe('AL-Dafter');
    expect((await call(new URL('/api/status', base))).status).toBe(401);
    expect((await call(new URL('/api/status', base), authorization(pairingToken(status)))).status).toBe(401);
    expect((await call(new URL('/api/devices/pair', base), {}, 'POST', [])).status).toBe(400);
    const cert = await certificate(base);
    expect(cert.subjectaltname).toContain(`IP Address:${base.hostname}`);

    const paired = await pair(status, 'My phone', 'ios');
    expect(pairingToken(server.status())).not.toBe(pairingToken(status));
    const reused = await call(new URL('/api/devices/pair', base), {}, 'POST', {
      pairingToken: pairingToken(status), name: 'Reused QR', platform: 'web',
    });
    expect(reused.status).toBe(401);
    expect(paired.device).toMatchObject({ name: 'My phone', platform: 'ios', mode: 'full', pageIds: [] });
    expect(paired.token).not.toBe(pairingToken(status));
    const db = new DatabaseSync(join(dir, 'al-dafter-notion.sqlite'));
    try {
      expect(db.prepare('SELECT token_hash FROM devices WHERE id = ?').get(paired.device.id))
        .toEqual({ token_hash: createHash('sha256').update(paired.token).digest('hex') });
    } finally {
      db.close();
    }

    const headers = authorization(paired.token);
    const authorized = await call(new URL('/api/status', base), headers);
    expect(authorized.status).toBe(200);
    expect(authorized.body.app).toBe('AL-Dafter');
    expect(authorized.body.pageCount).toBeGreaterThan(0);
    expect((await call(new URL('/api/settings/app-settings', base), headers, 'PATCH', { patch: { workspaceName: 'Phone workspace' } })).status).toBe(200);
    expect((await call(new URL('/api/settings/app-settings', base), headers, 'PATCH', { patch: { theme: 'light' } })).status).toBe(200);
    expect(vault.getSetting('app-settings', {})).toMatchObject({ workspaceName: 'Phone workspace', theme: 'light' });
    const idleVersion = vault.status().changeVersion;
    await call(new URL('/api/status', base), headers);
    await call(new URL('/api/pages', base), headers);
    expect(vault.status().changeVersion).toBe(idleVersion);
    const before = vault.status().changeVersion;
    const created = await call(new URL('/api/pages', base), headers, 'POST', { title: 'Mobile page', icon: '📄' });
    expect(created.status).toBe(200);
    expect(vault.listPages(false).some((page) => page.title === 'Mobile page')).toBe(true);
    expect(vault.status().changeVersion).toBeGreaterThan(before);
    const rootComment = await call(new URL('/api/comments', base), headers, 'POST', { pageId: created.body.page.id, content: 'Root' });
    expect(rootComment.status).toBe(200);
    const reply = await call(new URL('/api/comments', base), headers, 'POST', { pageId: created.body.page.id, content: 'Reply', parentId: rootComment.body.id });
    expect(reply.status).toBe(200);
    expect(reply.body.parentId).toBe(rootComment.body.id);
    expect((await call(new URL(`/api/comments/${rootComment.body.id}`, base), headers, 'PATCH', { resolved: true })).body.resolved).toBe(true);

    const mobileBefore = (await call(new URL('/api/status', base), headers)).body.changeVersion;
    expect((await call(new URL('/api/status', base), headers)).body.changeVersion).toBe(mobileBefore);
    vault.createPage({ title: 'Desktop page', icon: '🖥️' });
    await expect.poll(async () => (await call(new URL('/api/status', base), headers)).body.changeVersion)
      .toBeGreaterThan(mobileBefore);
  });

  it('persists device tokens across restarts while rotating the pairing secret', async () => {
    const dir = tempDir();
    const first = await startServer(dir);
    const original = await pair(first.status, 'Persistent phone');
    const originalSecret = pairingToken(first.status);
    await first.server.stop();

    const restarted = await startServer(dir);
    expect(new URL(restarted.status.url).port).toBe(new URL(first.status.url).port);
    expect(pairingToken(restarted.status)).not.toBe(originalSecret);
    const oldSecret = await call(new URL('/api/devices/pair', baseUrl(restarted.status)), {}, 'POST', {
      pairingToken: originalSecret, name: 'Old QR', platform: 'web',
    });
    expect(oldSecret.status).toBe(401);
    expect((await call(new URL('/api/status', baseUrl(restarted.status)), authorization(original.token))).status).toBe(200);
    const second = await pair(restarted.status, 'Second phone');
    expect(second.device.id).not.toBe(original.device.id);
  });

  it('lists, updates, and revokes devices while rejecting revoked tokens', async () => {
    const dir = tempDir();
    const vault = openVault(dir);
    const { server, status } = await startServer(dir);
    const base = baseUrl(status);
    const admin = await pair(status, 'Admin phone');
    const limited = await pair(server.status(), 'Limited phone');
    const headers = authorization(admin.token);

    const listed = await call(new URL('/api/devices', base), headers);
    expect(listed.status).toBe(200);
    expect(listed.body.map((device: any) => device.id)).toEqual(expect.arrayContaining([admin.device.id, limited.device.id]));
    expect(listed.body[0]).not.toHaveProperty('token');
    expect(listed.body[0]).not.toHaveProperty('token_hash');
    const root = vault.createPage({ title: 'Shared root' });
    const updated = await call(new URL(`/api/devices/${limited.device.id}`, base), headers, 'PATCH', {
      name: 'Renamed phone', mode: 'selected', pageIds: [root.page.id],
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ name: 'Renamed phone', mode: 'selected', pageIds: [root.page.id] });

    const revoked = await call(new URL(`/api/devices/${limited.device.id}`, base), headers, 'DELETE');
    expect(revoked.status).toBe(200);
    expect((await call(new URL('/api/status', base), authorization(limited.token))).status).toBe(401);
    expect(vault.listSyncDevices().find((device) => device.id === limited.device.id)?.revokedAt).toEqual(expect.any(Number));
  });

  it('limits pages, descendants, related data, status counts, and writes to selected pages', async () => {
    const dir = tempDir();
    const vault = openVault(dir);
    const root = vault.createPage({ title: 'Selected root' });
    const child = vault.createPage({ title: 'Selected child', parentId: root.page.id });
    const grandchild = vault.createPage({ title: 'Selected grandchild', parentId: child.page.id });
    const other = vault.createPage({ title: 'Outside page' });
    const rootBlock = vault.insertBlocks(root.page.id, [{ kind: 'paragraph', content: '<p>insideuniqueterm</p>' }])[0]!;
    vault.insertBlocks(child.page.id, [{ kind: 'paragraph', content: '<p>child content</p>' }]);
    const otherBlock = vault.insertBlocks(other.page.id, [{ kind: 'paragraph', content: '<p>outsideuniqueterm</p>' }])[0]!;
    for (let index = 0; index < 25; index += 1) vault.createPage({ title: `Outside uniqueterm ${index}` });
    const rootDatabase = vault.createDatabase({ name: 'Inside database', pageId: root.page.id });
    const rootRow = vault.addDatabaseRow(rootDatabase.id, { title: 'Inside row' });
    const otherDatabase = vault.createDatabase({ name: 'Outside database', pageId: other.page.id });
    const otherRow = vault.addDatabaseRow(otherDatabase.id, { title: 'Outside row' });
    const rootComment = vault.addComment(root.page.id, 'Inside comment');
    const otherComment = vault.addComment(other.page.id, 'Outside comment');

    const { status } = await startServer(dir);
    const base = baseUrl(status);
    const paired = await pair(status, 'Selected phone');
    vault.updateSyncDevice(paired.device.id, { mode: 'selected', pageIds: [root.page.id] });
    const headers = authorization(paired.token);
    const selectedIds = [root.page.id, child.page.id, grandchild.page.id, rootRow.pageId!];

    const pages = await call(new URL('/api/pages', base), headers);
    expect(pages.status).toBe(200);
    expect(pages.body.filter((page: any) => selectedIds.includes(page.id)).map((page: any) => page.id).sort())
      .toEqual([...selectedIds].sort());
    expect(pages.body.some((page: any) => page.id === other.page.id)).toBe(false);
    expect((await call(new URL(`/api/pages/${other.page.id}`, base), headers)).status).toBe(403);
    const detail = await call(new URL(`/api/pages/${child.page.id}`, base), headers);
    expect(detail.body.children.map((page: any) => page.id)).toContain(grandchild.page.id);

    const search = await call(new URL('/api/search?q=uniqueterm&limit=1', base), headers);
    expect(search.body.map((result: any) => result.page.id)).toEqual([root.page.id]);
    const settingsWrite = await call(new URL('/api/settings/app-settings', base), headers, 'PUT', { value: { workspaceName: 'Blocked' } });
    expect(settingsWrite.status).toBe(403);
    const settingsPatch = await call(new URL('/api/settings/app-settings', base), headers, 'PATCH', { patch: { workspaceName: 'Blocked' } });
    expect(settingsPatch.status).toBe(403);
    const databases = await call(new URL('/api/databases', base), headers);
    expect(databases.body.map((database: any) => database.id)).toEqual([rootDatabase.id]);
    expect((await call(new URL(`/api/databases/${otherDatabase.id}`, base), headers)).status).toBe(403);
    const database = await call(new URL(`/api/databases/${rootDatabase.id}`, base), headers);
    expect(database.body.rows.map((row: any) => row.id)).toEqual([rootRow.id]);
    expect((await call(new URL(`/api/comments?pageId=${root.page.id}`, base), headers)).body.map((comment: any) => comment.id))
      .toEqual([rootComment.id]);
    expect((await call(new URL(`/api/comments?pageId=${other.page.id}`, base), headers)).status).toBe(403);

    const scopedStatus = (await call(new URL('/api/status', base), headers)).body;
    expect(scopedStatus.pageCount).toBe(selectedIds.length);
    expect(scopedStatus.blockCount).toBe(2);

    const created = await call(new URL('/api/pages', base), headers, 'POST', { title: 'New descendant', parentId: child.page.id });
    expect(created.status).toBe(200);
    expect((await call(new URL('/api/pages', base), headers)).body.some((page: any) => page.id === created.body.page.id)).toBe(true);
    expect((await call(new URL('/api/pages', base), headers, 'POST', { title: 'Outside write' })).status).toBe(403);
    expect((await call(new URL(`/api/pages/${other.page.id}`, base), headers, 'PATCH', { title: 'Denied' })).status).toBe(403);
    expect((await call(new URL(`/api/pages/${other.page.id}/move`, base), headers, 'POST', { parentId: root.page.id })).status).toBe(403);
    expect((await call(new URL(`/api/pages/${child.page.id}/move`, base), headers, 'POST', { parentId: null })).status).toBe(403);
    expect((await call(new URL(`/api/pages/${other.page.id}/trash`, base), headers, 'POST')).status).toBe(403);
    expect((await call(new URL(`/api/pages/${other.page.id}/restore`, base), headers, 'POST')).status).toBe(403);

    expect((await call(new URL('/api/blocks', base), headers, 'POST', { pageId: other.page.id, blocks: [] })).status).toBe(403);
    expect((await call(new URL(`/api/blocks/${otherBlock.id}`, base), headers)).status).toBe(403);
    expect((await call(new URL(`/api/blocks/${otherBlock.id}`, base), headers, 'PATCH', { content: '<p>Denied</p>' })).status).toBe(403);
    expect((await call(new URL(`/api/blocks/${otherBlock.id}/move`, base), headers, 'POST', { afterId: null })).status).toBe(403);
    expect((await call(new URL(`/api/blocks/${otherBlock.id}`, base), headers, 'DELETE')).status).toBe(403);
    expect((await call(new URL(`/api/blocks/${rootBlock.id}`, base), headers, 'PATCH', { content: '<p>Allowed</p>' })).status).toBe(200);

    expect((await call(new URL('/api/databases', base), headers, 'POST', { name: 'Denied', pageId: other.page.id })).status).toBe(403);
    expect((await call(new URL('/api/databases', base), headers, 'POST', { name: 'Denied root database' })).status).toBe(403);
    expect((await call(new URL(`/api/databases/${otherDatabase.id}/view`, base), headers, 'PATCH', { viewType: 'board' })).status).toBe(403);
    expect((await call(new URL('/api/database-rows', base), headers, 'POST', { databaseId: otherDatabase.id })).status).toBe(403);
    expect((await call(new URL(`/api/database-rows/${otherRow.id}`, base), headers, 'PATCH', { cells: {} })).status).toBe(403);
    expect((await call(new URL(`/api/database-rows/${otherRow.id}`, base), headers, 'DELETE')).status).toBe(403);

    expect((await call(new URL('/api/comments', base), headers, 'POST', { pageId: other.page.id, content: 'Denied' })).status).toBe(403);
    expect((await call(new URL(`/api/comments/${otherComment.id}`, base), headers, 'PATCH', { content: 'Denied' })).status).toBe(403);
    expect((await call(new URL(`/api/comments/${otherComment.id}`, base), headers, 'DELETE')).status).toBe(403);

    expect((await call(new URL(`/api/pages/${child.page.id}/trash`, base), headers, 'POST')).status).toBe(200);
    const trashed = await call(new URL('/api/pages?trash=1', base), headers);
    expect(trashed.body.some((page: any) => page.id === child.page.id)).toBe(true);
    expect(trashed.body.some((page: any) => page.id === grandchild.page.id)).toBe(true);
    expect(trashed.body.some((page: any) => page.id === other.page.id)).toBe(false);
    expect((await call(new URL(`/api/pages/${child.page.id}/restore`, base), headers, 'POST')).status).toBe(200);
  });

  it('rate-limits invalid pairing attempts', async () => {
    const dir = tempDir();
    const { status } = await startServer(dir);
    const url = new URL('/api/devices/pair', baseUrl(status));
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await call(url, {}, 'POST', { pairingToken: 'invalid', name: 'Phone', platform: 'web' });
      expect(response.status).toBe(401);
    }
    expect((await call(url, {}, 'POST', { pairingToken: 'invalid', name: 'Phone', platform: 'web' })).status).toBe(429);
  });
});
