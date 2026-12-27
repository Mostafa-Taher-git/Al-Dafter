import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Vault } from '../src/shared/data/vault.js';
import { localApi, prepareLocalApi } from '../src/renderer/local-api.js';
import { exportFullWorkspaceBackup, restoreFullWorkspaceBackup } from '../src/renderer/workspace-backup.js';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() { return map.size; },
    clear() { map.clear(); },
    getItem(key: string) { return map.get(key) ?? null; },
    key(index: number) { return Array.from(map.keys())[index] ?? null; },
    removeItem(key: string) { map.delete(key); },
    setItem(key: string, value: string) { map.set(key, String(value)); },
  };
}

describe('Workspace full backup, export & restore', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', { value: createMemoryStorage(), configurable: true });
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => true,
        open: () => null,
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: {
        visibilityState: 'visible',
        addEventListener: () => undefined,
        documentElement: { style: { zoom: '' } },
      },
      configurable: true,
    });
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exports portable ZIP without P2P secrets, includes binary assets, verifies hashes, and creates a safety backup before restore', async () => {
    await prepareLocalApi();
    const page = await localApi.pages.create({ title: 'Backup Master Note', icon: '📘' });
    await localApi.blocks.insert(page.page.id, [{ kind: 'paragraph', content: 'Critical offline data' }]);
    const assetBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6, 7, 8]);
    const assetHash = createHash('sha256').update(assetBytes).digest('hex');
    await localApi.assets.putChunk({
      id: assetHash,
      mime: 'image/png',
      size: assetBytes.byteLength,
      index: 0,
      chunk: assetBytes,
    });
    await localApi.settings.merge('app-settings', {
      workspaceName: 'My Private Vault',
      p2pRoomId: 'SecretRoomId1234567890',
      p2pEncryptionKey: 'super-secret-pairing-key',
      p2pSignalingUrls: ['wss://private.example/ws'],
    }, {});

    const exported = await exportFullWorkspaceBackup({ targetApi: localApi });
    expect(exported.filename).toMatch(/^al-dafter-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(exported.assetCount).toBeGreaterThanOrEqual(1);

    // Inspect ZIP directly: P2P secrets MUST NOT be exported.
    const zipContents = unzipSync(exported.bytes);
    const workspaceJson = JSON.parse(strFromU8(zipContents['workspace.json']!)) as {
      settings: Record<string, unknown>;
    };
    expect(workspaceJson.settings.workspaceName).toBe('My Private Vault');
    expect(workspaceJson.settings.p2pRoomId).toBeUndefined();
    expect(workspaceJson.settings.p2pEncryptionKey).toBeUndefined();
    expect(workspaceJson.settings.p2pSignalingUrls).toBeUndefined();
    expect(zipContents[`assets/${assetHash}`]).toEqual(assetBytes);

    // Mutate workspace after export (simulating accidental deletion) and pair with a new room.
    await localApi.pages.delete(page.page.id);
    await localApi.assets.delete(assetHash);
    await localApi.settings.merge('app-settings', {
      workspaceName: 'Corrupted Name',
      p2pRoomId: 'NewDeviceRoom123456789',
    }, {});
    const backupsBeforeRestore = await localApi.backups.list();

    // Tampered asset bytes MUST fail BEFORE touching live data.
    const tampered = { ...zipContents, [`assets/${assetHash}`]: new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]) };
    await expect(restoreFullWorkspaceBackup(zipSync(tampered), { targetApi: localApi })).rejects.toThrow(/checksum/i);
    expect((await localApi.settings.get<Record<string, unknown>>('app-settings', {})).workspaceName).toBe('Corrupted Name');

    // Valid restore creates a pre-restore safety backup, restores page + asset, and preserves current device pairing.
    const restored = await restoreFullWorkspaceBackup(exported.bytes, { targetApi: localApi });
    expect(restored.safetyBackupPath).toContain('IndexedDB backup');
    expect(restored.assets).toBeGreaterThanOrEqual(1);

    const backupsAfterRestore = await localApi.backups.list();
    expect(backupsAfterRestore.length).toBeGreaterThan(backupsBeforeRestore.length);

    const restoredPage = await localApi.pages.get(page.page.id);
    expect(restoredPage.page.title).toBe('Backup Master Note');
    expect(restoredPage.blocks.map((b) => b.content)).toContain('Critical offline data');
    const restoredAsset = await localApi.assets.getBytes(assetHash);
    expect(restoredAsset?.bytes).toEqual(assetBytes);

    const finalSettings = await localApi.settings.get<Record<string, unknown>>('app-settings', {});
    expect(finalSettings.workspaceName).toBe('My Private Vault');
    expect(finalSettings.p2pRoomId).toBe('NewDeviceRoom123456789');

    // Local IndexedDB snapshot restore also works cleanly.
    const safetyEntry = backupsAfterRestore[0]!;
    await localApi.backups.restore(safetyEntry.path);
    const rolledBackSettings = await localApi.settings.get<Record<string, unknown>>('app-settings', {});
    expect(rolledBackSettings.workspaceName).toBe('Corrupted Name');
  });

  it('lists and validates Desktop SQLite backups and rejects corrupt or unrelated files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-backup-test-'));
    tempDirs.push(dir);
    const vault = Vault.open(dir);
    try {
      const p = vault.createPage({ title: 'SQLite Backup Page' });
      const bin = Buffer.from([1, 2, 3, 4, 5, 6]);
      const hash = createHash('sha256').update(bin).digest('hex');
      vault.putAssetChunk({ id: hash, mime: 'application/octet-stream', size: bin.byteLength, index: 0, chunk: bin });
      expect(vault.listAssetMetadata().some((item) => item.id === hash)).toBe(true);

      const backupPath = vault.backup();
      const listed = vault.listBackups();
      expect(listed.length).toBe(1);
      expect(listed[0]!.path).toBe(backupPath);
      expect(listed[0]!.size).toBeGreaterThan(0);
      expect(listed[0]!.kind).toBe('sqlite');

      expect(() => Vault.validateBackupFile(backupPath)).not.toThrow();

      // Reject bogus file.
      const fakePath = join(dir, 'not-a-db.sqlite');
      writeFileSync(fakePath, 'hello not sqlite');
      expect(() => Vault.validateBackupFile(fakePath)).toThrow();
      expect(p.page.title).toBe('SQLite Backup Page');
    } finally {
      vault.close();
    }
  });

  it('rejects non-AL-Dafter ZIP archives cleanly', async () => {
    await prepareLocalApi();
    const randomZip = zipSync({ 'readme.txt': strToU8('not a backup') });
    await expect(restoreFullWorkspaceBackup(randomZip, { targetApi: localApi })).rejects.toThrow(/not an AL-Dafter workspace backup/i);
  });
});
