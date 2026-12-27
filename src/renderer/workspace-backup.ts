import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import packageJson from '../../package.json';
import { ASSET_CHUNK_BYTES } from '../shared/asset-limits.js';
import { normalizeWorkspaceSnapshot } from '../shared/crdt.js';
import type { ALDafterApi } from '../shared/api.js';
import type { AssetSummary, WorkspaceSnapshot } from '../shared/types.js';
import { api as defaultApi } from './api';

export const WORKSPACE_BACKUP_FORMAT = 'al-dafter-workspace-backup';
export const WORKSPACE_BACKUP_VERSION = 1;
const MAX_BACKUP_ZIP_UNCOMPRESSED = 512 * 1024 * 1024;

export interface WorkspaceBackupManifest {
  format: typeof WORKSPACE_BACKUP_FORMAT;
  version: typeof WORKSPACE_BACKUP_VERSION;
  appVersion: string;
  exportedAt: number;
  pageCount: number;
  blockCount: number;
  databaseCount: number;
  assetCount: number;
  assets: AssetSummary[];
}

export interface WorkspaceBackupExportResult {
  bytes: Uint8Array;
  blob: Blob;
  filename: string;
  pageCount: number;
  databaseCount: number;
  assetCount: number;
  totalBytes: number;
}

export interface WorkspaceBackupRestoreResult {
  safetyBackupPath: string;
  pages: number;
  databases: number;
  assets: number;
}

/** Sensitive or device-specific pairing/network settings that should never leak in portable exports. */
const DEVICE_SECRET_SETTING_KEYS = new Set([
  'p2pRoomId',
  'p2pEncryptionKey',
  'p2pSignalingUrls',
  'p2pIceServers',
  'keepInBackground',
  'launchAtLogin',
]);

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function stripDeviceSecrets(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!DEVICE_SECRET_SETTING_KEYS.has(key)) clean[key] = value;
  }
  return clean;
}

/**
 * Export the entire workspace (pages, blocks, databases, rows, comments, calendar,
 * ringtones, settings without pairing secrets, and ALL binary assets including > 16 MB files)
 * into a single portable `.zip` archive.
 */
export async function exportFullWorkspaceBackup(
  options: { onProgress?: (label: string) => void; targetApi?: ALDafterApi } = {},
): Promise<WorkspaceBackupExportResult> {
  const client = options.targetApi ?? defaultApi;
  options.onProgress?.('Collecting workspace data…');
  const rawSnapshot = await client.p2p.snapshot();
  // Store binary assets once under assets/<sha256> instead of duplicating as Base64 JSON.
  const snapshotWithoutBase64Assets: WorkspaceSnapshot = { ...rawSnapshot, assets: [] };
  const rawSettings = await client.settings.get<Record<string, unknown>>('app-settings', {});
  const safeSettings = stripDeviceSecrets(rawSettings);

  const assetList = await client.backups.listAssetIds();
  const archive: Zippable = {};
  const includedAssets: AssetSummary[] = [];

  for (let i = 0; i < assetList.length; i += 1) {
    const entry = assetList[i]!;
    options.onProgress?.(`Packing attachment ${i + 1}/${assetList.length}…`);
    const binary = await client.assets.getBytes(entry.id).catch(() => null);
    if (!binary || binary.bytes.byteLength !== entry.size) continue;
    includedAssets.push({ id: entry.id, mime: binary.mime, size: binary.size });
    // Store already-compressed binary payloads at level 0 for speed and minimal memory churn.
    archive[`assets/${entry.id}`] = [binary.bytes, { level: 0 }];
  }

  const manifest: WorkspaceBackupManifest = {
    format: WORKSPACE_BACKUP_FORMAT,
    version: WORKSPACE_BACKUP_VERSION,
    appVersion: packageJson.version,
    exportedAt: Date.now(),
    pageCount: snapshotWithoutBase64Assets.pages.filter((page) => page.trashedAt === null).length,
    blockCount: snapshotWithoutBase64Assets.blocks.length,
    databaseCount: snapshotWithoutBase64Assets.databases.length,
    assetCount: includedAssets.length,
    assets: includedAssets,
  };

  archive['manifest.json'] = [strToU8(JSON.stringify(manifest, null, 2)), { level: 6 }];
  archive['workspace.json'] = [strToU8(JSON.stringify({
    snapshot: snapshotWithoutBase64Assets,
    settings: safeSettings,
  })), { level: 6 }];

  options.onProgress?.('Building archive…');
  const bytes = zipSync(archive);
  const blobCopy = new Uint8Array(bytes.byteLength);
  blobCopy.set(bytes);
  const blob = new Blob([blobCopy], { type: 'application/zip' });
  const dateStamp = new Date(manifest.exportedAt).toISOString().slice(0, 10);
  return {
    bytes,
    blob,
    filename: `al-dafter-backup-${dateStamp}.zip`,
    pageCount: manifest.pageCount,
    databaseCount: manifest.databaseCount,
    assetCount: includedAssets.length,
    totalBytes: bytes.byteLength,
  };
}

/**
 * Validate and restore a portable `.zip` workspace backup.
 * Always creates a pre-restore safety backup BEFORE touching the live vault,
 * verifies SHA-256 checksums for every asset, and preserves current device P2P pairing credentials.
 */
export async function restoreFullWorkspaceBackup(
  input: File | Uint8Array,
  options: { onProgress?: (label: string) => void; targetApi?: ALDafterApi } = {},
): Promise<WorkspaceBackupRestoreResult> {
  const client = options.targetApi ?? defaultApi;
  options.onProgress?.('Reading backup archive…');
  const rawBytes = input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
  let extractedTotal = 0;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(rawBytes, {
      filter(file) {
        if (file.name.includes('..') || file.name.startsWith('/') || file.name.includes('\\')) return false;
        extractedTotal += file.originalSize;
        if (extractedTotal > MAX_BACKUP_ZIP_UNCOMPRESSED) {
          throw new Error('This backup archive exceeds the 512 MB safety limit.');
        }
        return true;
      },
    });
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : 'Could not read the backup ZIP archive.');
  }

  const manifestBytes = entries['manifest.json'];
  const workspaceBytes = entries['workspace.json'];
  if (!manifestBytes || !workspaceBytes) {
    throw new Error('This ZIP file is not an AL-Dafter workspace backup (missing manifest.json or workspace.json).');
  }

  let manifest: WorkspaceBackupManifest;
  let payload: { snapshot?: unknown; settings?: unknown };
  try {
    manifest = JSON.parse(strFromU8(manifestBytes)) as WorkspaceBackupManifest;
    payload = JSON.parse(strFromU8(workspaceBytes)) as { snapshot?: unknown; settings?: unknown };
  } catch {
    throw new Error('The workspace backup contains unreadable JSON.');
  }
  if (manifest.format !== WORKSPACE_BACKUP_FORMAT || manifest.version !== WORKSPACE_BACKUP_VERSION) {
    throw new Error('Unsupported AL-Dafter backup format or version.');
  }
  const normalizedSnapshot = normalizeWorkspaceSnapshot(payload.snapshot);
  const manifestAssets = Array.isArray(manifest.assets) ? manifest.assets : [];

  // Validate every bundled binary asset BEFORE touching the live workspace.
  const verifiedAssets: Array<{ id: string; mime: string; size: number; bytes: Uint8Array }> = [];
  for (let i = 0; i < manifestAssets.length; i += 1) {
    const meta = manifestAssets[i]!;
    if (!/^[a-f0-9]{64}$/.test(meta.id)) throw new Error('Backup contains an invalid asset identifier.');
    const assetBytes = entries[`assets/${meta.id}`];
    if (!assetBytes) throw new Error(`Backup is missing asset ${meta.id.slice(0, 8)}….`);
    if (assetBytes.byteLength !== meta.size) throw new Error(`Asset ${meta.id.slice(0, 8)}… size mismatch.`);
    options.onProgress?.(`Verifying attachment ${i + 1}/${manifestAssets.length}…`);
    const actualHash = await sha256Hex(assetBytes);
    if (actualHash !== meta.id) throw new Error(`Asset ${meta.id.slice(0, 8)}… checksum verification failed.`);
    verifiedAssets.push({ id: meta.id, mime: meta.mime, size: meta.size, bytes: assetBytes });
  }

  // Mandatory pre-restore safety backup before modifying the workspace.
  options.onProgress?.('Creating safety backup of current workspace…');
  const safety = await client.backup();

  // Preserve current device's local pairing & tray preferences across restore.
  const currentSettings = await client.settings.get<Record<string, unknown>>('app-settings', {});
  const preservedDeviceFields: Record<string, unknown> = {};
  for (const key of DEVICE_SECRET_SETTING_KEYS) {
    if (key in currentSettings) preservedDeviceFields[key] = currentSettings[key];
  }

  options.onProgress?.('Restoring pages and databases…');
  await client.p2p.apply({ ...normalizedSnapshot, assets: [] });

  if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
    const restoredSettings = stripDeviceSecrets(payload.settings as Record<string, unknown>);
    await client.settings.set('app-settings', {
      ...restoredSettings,
      ...preservedDeviceFields,
    });
  }

  for (let i = 0; i < verifiedAssets.length; i += 1) {
    const asset = verifiedAssets[i]!;
    options.onProgress?.(`Restoring attachment ${i + 1}/${verifiedAssets.length}…`);
    if (asset.size === 0) {
      await client.assets.putChunk({ id: asset.id, mime: asset.mime, size: 0, index: 0, chunk: new Uint8Array(0) });
      continue;
    }
    let chunkIndex = 0;
    for (let offset = 0; offset < asset.bytes.byteLength; offset += ASSET_CHUNK_BYTES) {
      const slice = asset.bytes.subarray(offset, Math.min(asset.bytes.byteLength, offset + ASSET_CHUNK_BYTES));
      await client.assets.putChunk({
        id: asset.id,
        mime: asset.mime,
        size: asset.size,
        index: chunkIndex,
        chunk: slice,
      });
      chunkIndex += 1;
    }
  }

  return {
    safetyBackupPath: safety.path,
    pages: normalizedSnapshot.pages.filter((page) => page.trashedAt === null).length,
    databases: normalizedSnapshot.databases.length,
    assets: verifiedAssets.length,
  };
}
