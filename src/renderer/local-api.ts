import {
  ASSET_CHUNK_BASE64_MAX, ASSET_CHUNK_BYTES, MAX_ATTACHMENT_CHUNKS, MAX_ATTACHMENT_SIZE, MAX_AUTO_SYNC_SIZE,
} from '../shared/asset-limits.js';
import { sanitizeContent } from '../shared/content.js';
import { isBlockedEmoji, sanitizeIconValue } from '../shared/emoji-filter.js';
import { fallbackLinkPreview } from '../shared/link-preview.js';
import packageJson from '../../package.json';
import { emptyWorkspaceSnapshot, normalizeWorkspaceSettings, normalizeWorkspaceSnapshot } from '../shared/crdt.js';
import type { ALDafterApi } from '../shared/api.js';
import type {
  AgentAccessConfig, BackupResult, BacklinkRecord, BlockMoveOptions, BlockRecord,
  CellValue, DatabaseColumn, DatabaseDetail, DatabaseRecord, DatabaseRowRecord, DatabaseViewType,
  HomeSettings, NewBlockInput, PageComment, PageDetail, PageImportInput, PagePatch, PageRecord,
  SearchResult, UpdateStatus, VaultStatus, WorkspaceAsset, WorkspaceSnapshot,
} from '../shared/types.js';
import { defaultPageLayout } from '../shared/types.js';

const DB_NAME = 'al-dafter-local-v1';
const BACKUP_KEY = 'al-dafter-local-backup-v1';
type StoreName = 'pages' | 'blocks' | 'databases' | 'databaseRows' | 'comments' | 'settings' | 'meta' | 'syncDocs' | 'backups' | 'assets' | 'assetMeta' | 'assetChunks';

interface BinaryAssetMeta {
  id: string;
  mime: string;
  size: number;
  chunkCount: number;
}

interface BinaryAssetChunkRow {
  key: string;
  assetId: string;
  index: number;
  data: Uint8Array;
}

interface LocalState {
  snapshot: WorkspaceSnapshot;
  settings: Record<string, unknown>;
  meta: Record<string, unknown>;
  syncDocs: Record<string, string>;
  changeVersion: number;
}

let state: LocalState = { snapshot: emptyWorkspaceSnapshot(), settings: {}, meta: {}, syncDocs: {}, changeVersion: 1 };
let database: IDBDatabase | null = null;
let readyPromise: Promise<void> | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let syncWriteSeq = 0;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function now(): number { return Date.now(); }

function id(): string { return crypto.randomUUID(); }

function decodedChunk(chunk: string): Uint8Array<ArrayBuffer> {
  const binary = atob(chunk);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function completeAssetBytes(asset: WorkspaceAsset): Uint8Array<ArrayBuffer> | null {
  if (asset.size === 0) return asset.chunks.length <= 1 && asset.chunks.every((chunk) => chunk === '') ? new Uint8Array() : null;
  if (asset.chunks.some((chunk) => !chunk)) return null;
  const parts = asset.chunks.map(decodedChunk);
  const size = parts.reduce((total, part) => total + part.byteLength, 0);
  if (size !== asset.size) return null;
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.byteLength;
  }
  return bytes;
}

function isCompleteAsset(asset: WorkspaceAsset): boolean {
  return completeAssetBytes(asset) !== null;
}

async function assertAssetHash(asset: WorkspaceAsset): Promise<void> {
  const bytes = completeAssetBytes(asset);
  if (!bytes) {
    const size = asset.chunks.reduce((total, chunk) => total + (chunk ? decodedChunk(chunk).byteLength : 0), 0);
    if (size > asset.size) throw new Error('The asset chunks are invalid.');
    return;
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
  if (hash !== asset.id) throw new Error('The asset checksum does not match its content.');
}

function settingsWithSnapshotFields(
  settings: Record<string, unknown>,
  home: HomeSettings | undefined,
  customEmoji: WorkspaceSnapshot['customEmoji'],
  coverAlbum: WorkspaceSnapshot['coverAlbum'],
  customRingtones: WorkspaceSnapshot['customRingtones'],
  calendarEvents: WorkspaceSnapshot['calendarEvents'],
  workspaceSettings: WorkspaceSnapshot['workspaceSettings'],
): Record<string, unknown> {
  const current = settings['app-settings'];
  const base = current && typeof current === 'object' && !Array.isArray(current) ? current as Record<string, unknown> : {};
  return {
    ...settings,
    'app-settings': {
      ...base,
      ...(workspaceSettings ?? {}),
      ...(home ? { home } : {}),
      ...(customEmoji !== undefined ? { customEmoji } : {}),
      ...(coverAlbum !== undefined ? { coverAlbum } : {}),
      ...(customRingtones !== undefined ? { customRingtones } : {}),
      ...(calendarEvents !== undefined ? { calendarEvents } : {}),
    },
  };
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

function bytesToBase64Local(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let index = 0; index < bytes.byteLength; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(binary);
}

async function assertBinaryHash(idValue: string, size: number, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength !== size) throw new Error('The asset chunks are invalid.');
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const hash = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
  if (hash !== idValue) throw new Error('The asset checksum does not match its content.');
}

async function openDatabase(): Promise<IDBDatabase> {
  if (database) return database;
  const opened = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 4);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['pages', 'blocks', 'databases', 'databaseRows', 'comments'] as StoreName[]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
      }
      for (const name of ['settings', 'meta', 'syncDocs'] as StoreName[]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assetMeta')) db.createObjectStore('assetMeta', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('assetChunks')) {
        const chunkStore = db.createObjectStore('assetChunks', { keyPath: 'key' });
        chunkStore.createIndex('byAsset', 'assetId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
  });
  database = opened;
  return opened;
}

async function readAll<T>(storeName: StoreName): Promise<T[]> {
  const db = await openDatabase();
  const transaction = db.transaction(storeName, 'readonly');
  return requestResult(transaction.objectStore(storeName).getAll() as IDBRequest<T[]>);
}

function settingsRows(): Array<{ key: string; value: unknown }> {
  return Object.entries(state.settings).map(([key, value]) => ({ key, value }));
}

function metaRows(): Array<{ key: string; value: unknown }> {
  const rows: Array<{ key: string; value: unknown }> = Object.entries(state.meta)
    .filter(([key]) => (
      key !== 'workspaceHome'
      && key !== 'workspaceCustomEmoji'
      && key !== 'workspaceCoverAlbum'
      && key !== 'workspaceCustomRingtones'
      && key !== 'workspaceCalendarEvents'
      && key !== 'workspaceSettings'
    ))
    .map(([key, value]) => ({ key, value }));
  if (state.snapshot.home) rows.push({ key: 'workspaceHome', value: state.snapshot.home });
  if (state.snapshot.customEmoji !== undefined) rows.push({ key: 'workspaceCustomEmoji', value: state.snapshot.customEmoji });
  if (state.snapshot.coverAlbum !== undefined) rows.push({ key: 'workspaceCoverAlbum', value: state.snapshot.coverAlbum });
  if (state.snapshot.customRingtones !== undefined) rows.push({ key: 'workspaceCustomRingtones', value: state.snapshot.customRingtones });
  if (state.snapshot.calendarEvents !== undefined) rows.push({ key: 'workspaceCalendarEvents', value: state.snapshot.calendarEvents });
  if (state.snapshot.workspaceSettings) rows.push({ key: 'workspaceSettings', value: state.snapshot.workspaceSettings });
  return rows;
}

function syncRows(): Array<{ key: string; value: string }> {
  return Object.entries(state.syncDocs).map(([key, value]) => ({ key, value }));
}

async function persist(): Promise<void> {
  const db = await openDatabase();
  const snapshot = state.snapshot;
  const entries: Array<[StoreName, unknown[]]> = [
    ['pages', snapshot.pages], ['blocks', snapshot.blocks], ['databases', snapshot.databases],
    ['databaseRows', snapshot.databaseRows], ['comments', snapshot.comments],
    ['settings', settingsRows()], ['meta', metaRows()], ['syncDocs', syncRows()], ['assets', snapshot.assets ?? []],
  ];
  const transaction = db.transaction(entries.map(([name]) => name), 'readwrite');
  for (const [name, values] of entries) {
    const store = transaction.objectStore(name);
    store.clear();
    for (const value of values) store.put(value);
  }
  try {
    await transactionDone(transaction);
  } catch (err) {
    if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'QuotaExceededError') {
      throw new Error('Device storage is full. Free up storage space or delete large attachments and try again.');
    }
    throw err;
  }
}

function writeBackup(): void {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify({ ...state, snapshot: { ...state.snapshot, assets: [] } }));
  } catch {
    // IndexedDB remains the primary durable store.
  }
}

function schedulePersist(): void {
  state.changeVersion += 1;
  state.meta.changeVersion = state.changeVersion;
  writeBackup();
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persist().catch(() => undefined);
  }, 40);
}

export async function initializeLocalApi(): Promise<void> {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const db = await openDatabase();
    const [pages, blocks, databases, databaseRows, comments, settingsRows, metaRows, syncRows, assets] = await Promise.all([
      readAll<PageRecord>('pages'), readAll<BlockRecord>('blocks'), readAll<DatabaseRecord>('databases'),
      readAll<DatabaseRowRecord>('databaseRows'), readAll<PageComment>('comments'), readAll<{ key: string; value: unknown }>('settings'),
      readAll<{ key: string; value: unknown }>('meta'), readAll<{ key: string; value: string }>('syncDocs'), readAll<WorkspaceAsset>('assets'),
    ]);
    const persisted: LocalState = {
      snapshot: normalizeWorkspaceSnapshot({ pages, blocks, databases, databaseRows, comments, assets }),
      settings: Object.fromEntries(settingsRows.map((row) => [row.key, row.value])),
      meta: Object.fromEntries(metaRows.map((row) => [row.key, row.value])),
      syncDocs: Object.fromEntries(syncRows.map((row) => [row.key, row.value])),
      changeVersion: Number(metaRows.find((row) => row.key === 'changeVersion')?.value ?? 1),
    };
    let backup: LocalState | null = null;
    try {
      const raw = localStorage.getItem(BACKUP_KEY);
      if (raw) backup = JSON.parse(raw) as LocalState;
    } catch {
      backup = null;
    }
    state = backup && Number(backup.changeVersion ?? 0) > persisted.changeVersion ? backup : persisted;
    state.snapshot = normalizeWorkspaceSnapshot(state.snapshot);
    const appSettings = state.settings['app-settings'];
    const settingsHome = appSettings && typeof appSettings === 'object' && !Array.isArray(appSettings)
      ? (appSettings as Record<string, unknown>).home
      : undefined;
    const settingsCustomEmoji = appSettings && typeof appSettings === 'object' && !Array.isArray(appSettings)
      ? (appSettings as Record<string, unknown>).customEmoji
      : undefined;
    const settingsCoverAlbum = appSettings && typeof appSettings === 'object' && !Array.isArray(appSettings)
      ? (appSettings as Record<string, unknown>).coverAlbum
      : undefined;
    const settingsCustomRingtones = appSettings && typeof appSettings === 'object' && !Array.isArray(appSettings)
      ? (appSettings as Record<string, unknown>).customRingtones
      : undefined;
    const settingsCalendarEvents = appSettings && typeof appSettings === 'object' && !Array.isArray(appSettings)
      ? (appSettings as Record<string, unknown>).calendarEvents
      : undefined;
    const settingsWorkspace = normalizeWorkspaceSettings(appSettings);
    const storedSnapshotMeta = normalizeWorkspaceSnapshot({
      ...emptyWorkspaceSnapshot(),
      home: settingsHome ?? state.meta.workspaceHome,
      customEmoji: settingsCustomEmoji ?? state.meta.workspaceCustomEmoji,
      coverAlbum: settingsCoverAlbum ?? state.meta.workspaceCoverAlbum,
      customRingtones: settingsCustomRingtones ?? state.meta.workspaceCustomRingtones,
      calendarEvents: settingsCalendarEvents ?? state.meta.workspaceCalendarEvents,
      workspaceSettings: settingsWorkspace ?? state.meta.workspaceSettings,
    });
    if (storedSnapshotMeta.home) state.snapshot.home = storedSnapshotMeta.home;
    if (storedSnapshotMeta.customEmoji !== undefined) state.snapshot.customEmoji = storedSnapshotMeta.customEmoji;
    if (storedSnapshotMeta.coverAlbum !== undefined) state.snapshot.coverAlbum = storedSnapshotMeta.coverAlbum;
    if (storedSnapshotMeta.customRingtones !== undefined) state.snapshot.customRingtones = storedSnapshotMeta.customRingtones;
    if (storedSnapshotMeta.calendarEvents !== undefined) state.snapshot.calendarEvents = storedSnapshotMeta.calendarEvents;
    if (storedSnapshotMeta.workspaceSettings) state.snapshot.workspaceSettings = storedSnapshotMeta.workspaceSettings;
    if (persisted.snapshot.assets?.length) state.snapshot.assets = persisted.snapshot.assets;
    else state.snapshot.assets = state.snapshot.assets ?? [];
    if (state.changeVersion > persisted.changeVersion) await persist();
    void db;
  })();
  return readyPromise;
}

function mutate<T>(operation: (draft: LocalState) => T, bumpSync = true): Promise<T> {
  const run = mutationQueue.then(async () => {
    await initializeLocalApi();
    const draft = clone(state);
    const result = await operation(draft);
    draft.snapshot = normalizeWorkspaceSnapshot(draft.snapshot);
    state = draft;
    if (bumpSync) syncWriteSeq += 1;
    schedulePersist();
    return result;
  });
  mutationQueue = run.catch(() => undefined);
  return run;
}

function pageOrThrow(draft: LocalState, pageId: string): PageRecord {
  const page = draft.snapshot.pages.find((item) => item.id === pageId);
  if (!page) throw new Error('Page not found.');
  return page;
}

function assertEditable(draft: LocalState, pageId: string): void {
  if (pageOrThrow(draft, pageId).locked) throw new Error('This page is locked. Unlock it before editing.');
}

function descendants(draft: LocalState, pageId: string): string[] {
  const ids = new Set<string>([pageId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const page of draft.snapshot.pages) {
      if (page.parentId && ids.has(page.parentId) && !ids.has(page.id)) { ids.add(page.id); changed = true; }
    }
  }
  return Array.from(ids);
}

/**
 * Remove pages (with their blocks/comments and any nested pages) that belong
 * to database rows. Rows created on desktop/synced peers own a hidden page;
 * deleting the database or row must not leave those pages orphaned behind.
 */
function removeRowPagesInside(draft: LocalState, rowPageIds: Array<string | null>): void {
  const ids = new Set<string>();
  for (const pageId of rowPageIds) {
    if (!pageId) continue;
    for (const id of descendants(draft, pageId)) ids.add(id);
  }
  if (ids.size === 0) return;
  draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
  draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
  draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
}

function nextPosition(items: Array<{ position: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.position), -1) + 1;
}

function pageDetail(draft: LocalState, pageId: string, includeTrashed = false): PageDetail {
  const page = pageOrThrow(draft, pageId);
  if (page.trashedAt !== null && !includeTrashed) throw new Error('Page not found.');
  return {
    page,
    blocks: draft.snapshot.blocks.filter((block) => block.pageId === pageId).sort((a, b) => a.position - b.position),
    children: draft.snapshot.pages.filter((item) => item.parentId === pageId && item.trashedAt === null && !item.hiddenInTree),
  };
}

function createPageInside(draft: LocalState, input: { title: string; icon?: string; parentId?: string | null; cover?: string | null; coverPosition?: string | null }): PageRecord {
  const timestamp = now();
  const page: PageRecord = {
    id: id(), title: input.title.trim(), icon: input.icon === undefined ? 'file-text' : sanitizeIconValue(input.icon), cover: input.cover ?? null,
    coverPosition: input.coverPosition ?? null, parentId: input.parentId ?? null,
    position: nextPosition(draft.snapshot.pages.filter((item) => item.parentId === (input.parentId ?? null))),
    favorite: false, fontStyle: 'default', smallText: false, fullWidth: false, locked: false, pageDiscussions: true, showBacklinks: true,
    layout: defaultPageLayout(), revision: 1,
    createdAt: timestamp, updatedAt: timestamp, trashedAt: null, hiddenInTree: false,
  };
  draft.snapshot.pages.push(page);
  return page;
}

function insertBlocksInside(draft: LocalState, pageId: string, inputs: NewBlockInput[]): BlockRecord[] {
  assertEditable(draft, pageId);
  const timestamp = now();
  let previousId: string | null = null;
  const created = inputs.map((rawInput) => {
    const input = rawInput.afterId === '__prev__' ? { ...rawInput, afterId: previousId } : rawInput;
    const siblings = draft.snapshot.blocks.filter((block) => block.pageId === pageId);
    let position: number;
    if (input.afterId) {
      const after = siblings.find((candidate) => candidate.id === input.afterId);
      if (!after) throw new Error('The block to insert after was not found.');
      position = after.position + 1;
      for (const sibling of siblings) {
        if (sibling.position >= position) sibling.position += 1;
      }
    } else {
      position = siblings.reduce((max, block) => Math.max(max, block.position), -1) + 1;
    }
    const block: BlockRecord = {
      id: id(), pageId, kind: input.kind, content: sanitizeContent(input.content ?? ''), checked: Boolean(input.checked),
      data: input.data ?? {}, position, revision: 1, createdAt: timestamp, updatedAt: timestamp,
    };
    draft.snapshot.blocks.push(block);
    previousId = block.id;
    return block;
  });
  const page = pageOrThrow(draft, pageId);
  page.updatedAt = timestamp;
  page.revision += 1;
  return created;
}

function databaseDetail(draft: LocalState, databaseId: string): DatabaseDetail {
  const database = draft.snapshot.databases.find((item) => item.id === databaseId);
  if (!database) throw new Error('Database not found.');
  return { database, rows: draft.snapshot.databaseRows.filter((row) => row.databaseId === databaseId).sort((a, b) => a.position - b.position) };
}

function snippetFor(draft: LocalState, pageId: string): string {
  return draft.snapshot.blocks.filter((block) => block.pageId === pageId).map((block) => block.content.replace(/<[^>]+>/g, ' ')).join(' ').trim().slice(0, 180);
}

async function readBinaryAsset(assetId: string): Promise<{ mime: string; size: number; bytes: Uint8Array } | null> {
  const db = await openDatabase();
  const tx = db.transaction(['assetMeta', 'assetChunks'], 'readonly');
  const meta = await requestResult<BinaryAssetMeta | undefined>(tx.objectStore('assetMeta').get(assetId));
  if (meta) {
    if (meta.size === 0) {
      const empty = new Uint8Array(0);
      await assertBinaryHash(assetId, 0, empty);
      return { mime: meta.mime, size: 0, bytes: empty };
    }
    const index = tx.objectStore('assetChunks').index('byAsset');
    const rows = await requestResult<BinaryAssetChunkRow[]>(index.getAll(assetId));
    rows.sort((a, b) => a.index - b.index);
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i]!.index !== i) throw new Error('The asset is still transferring.');
    }
    const total = rows.reduce((sum, row) => sum + row.data.byteLength, 0);
    if (total < meta.size) throw new Error('The asset is still transferring.');
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const row of rows) {
      const view = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
      bytes.set(view, offset);
      offset += view.byteLength;
    }
    await assertBinaryHash(assetId, meta.size, bytes);
    return { mime: meta.mime, size: meta.size, bytes };
  }
  const legacy = state.snapshot.assets?.find((item) => item.id === assetId);
  if (!legacy) return null;
  await assertAssetHash(legacy);
  const bytes = completeAssetBytes(legacy);
  if (!bytes) throw new Error('The asset is still transferring.');
  return { mime: legacy.mime, size: legacy.size, bytes };
}

async function listSyncedAssetsFromIdb(): Promise<WorkspaceAsset[]> {
  const db = await openDatabase();
  const tx = db.transaction(['assetMeta', 'assetChunks'], 'readonly');
  const metas = await requestResult<BinaryAssetMeta[]>(tx.objectStore('assetMeta').getAll());
  const byId = new Map<string, WorkspaceAsset>();
  for (const legacy of state.snapshot.assets ?? []) {
    if (legacy.size <= MAX_AUTO_SYNC_SIZE && isCompleteAsset(legacy)) byId.set(legacy.id, legacy);
  }
  const chunkIndex = tx.objectStore('assetChunks').index('byAsset');
  for (const meta of metas) {
    if (meta.size > MAX_AUTO_SYNC_SIZE) continue;
    if (meta.size === 0) {
      byId.set(meta.id, { id: meta.id, mime: meta.mime, size: 0, chunks: [''] });
      continue;
    }
    const rows = await requestResult<BinaryAssetChunkRow[]>(chunkIndex.getAll(meta.id));
    rows.sort((a, b) => a.index - b.index);
    let complete = rows.length > 0;
    let total = 0;
    const chunks: string[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      if (rows[i]!.index !== i) { complete = false; break; }
      const view = rows[i]!.data instanceof Uint8Array ? rows[i]!.data : new Uint8Array(rows[i]!.data);
      total += view.byteLength;
      chunks.push(bytesToBase64Local(view));
    }
    if (complete && total === meta.size) {
      byId.set(meta.id, { id: meta.id, mime: meta.mime, size: meta.size, chunks });
    }
  }
  return Array.from(byId.values());
}

async function writeSyncedAssetsToIdb(assets: WorkspaceAsset[]): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(['assetMeta', 'assetChunks'], 'readwrite');
  const metaStore = tx.objectStore('assetMeta');
  const chunkStore = tx.objectStore('assetChunks');
  const chunkIndex = chunkStore.index('byAsset');
  const existingMetas = await requestResult<BinaryAssetMeta[]>(metaStore.getAll());
  const syncedIds = new Set(assets.map((asset) => asset.id));

  for (const asset of assets) {
    metaStore.put({ id: asset.id, mime: asset.mime, size: asset.size, chunkCount: asset.chunks.length } satisfies BinaryAssetMeta);
    asset.chunks.forEach((chunk, index) => {
      const data = chunk ? decodedChunk(chunk) : new Uint8Array(0);
      chunkStore.put({ key: `${asset.id}:${index}`, assetId: asset.id, index, data } satisfies BinaryAssetChunkRow);
    });
  }
  for (const existing of existingMetas) {
    if (existing.size <= MAX_AUTO_SYNC_SIZE && !syncedIds.has(existing.id)) {
      metaStore.delete(existing.id);
      const keys = await requestResult<IDBValidKey[]>(chunkIndex.getAllKeys(existing.id));
      for (const key of keys) chunkStore.delete(key);
    }
  }
  await transactionDone(tx);
}

export const localApi: ALDafterApi = {
  status: async (): Promise<VaultStatus> => {
    await initializeLocalApi();
    return { app: 'AL-Dafter', schemaVersion: 9, dataDir: 'IndexedDB', pageCount: state.snapshot.pages.filter((page) => page.trashedAt === null).length, blockCount: state.snapshot.blocks.length, changeVersion: state.changeVersion };
  },
  changeVersion: async () => { await initializeLocalApi(); return state.changeVersion; },
  integrity: async () => {
    await initializeLocalApi();
    const bytes = new TextEncoder().encode(JSON.stringify(state.snapshot));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
  },
  backup: async (): Promise<BackupResult> => {
    await initializeLocalApi();
    await mutationQueue;
    await persist();
    const db = await openDatabase();
    const createdAt = now();
    const id = `al-dafter-${new Date(createdAt).toISOString().replaceAll(':', '-')}-${crypto.randomUUID()}`;
    const transaction = db.transaction('backups', 'readwrite');
    const store = transaction.objectStore('backups');
    store.put({ id, createdAt, state: clone(state) });
    const existing = await requestResult(store.getAll() as IDBRequest<Array<{ id: string; createdAt: number }>>);
    for (const backup of existing.sort((first, second) => second.createdAt - first.createdAt).slice(10)) store.delete(backup.id);
    await transactionDone(transaction);
    return { path: `AL-Dafter IndexedDB backup ${id}`, createdAt };
  },
  showBackup: async () => undefined,
  openExternal: async (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
  // Browser/mobile fallback: no server-side fetch exists, so return the clean
  // deterministic card metadata instead of attempting cross-origin requests.
  linkPreview: async (url) => fallbackLinkPreview(url),
  zoom: (() => {
    let factor = 1;
    const clamp = (value: number): number => Math.max(0.6, Math.min(2, Math.round(value * 10) / 10));
    const apply = (): number => {
      document.documentElement.style.zoom = factor === 1 ? '' : String(factor);
      return factor;
    };
    return {
      in: (): number => { factor = clamp(factor + 0.1); return apply(); },
      out: (): number => { factor = clamp(factor - 0.1); return apply(); },
      reset: (): number => { factor = 1; return apply(); },
      set: (value: number): number => { factor = clamp(value); return apply(); },
      factor: (): number => factor,
      level: (): number => factor,
    };
  })(),
  pages: {
    list: async (includeTrashed = false) => { await initializeLocalApi(); return clone(state.snapshot.pages.filter((page) => includeTrashed || page.trashedAt === null)); },
    get: async (pageId, includeTrashed = false) => { await initializeLocalApi(); return clone(pageDetail(state, pageId, includeTrashed)); },
    create: async (input) => mutate((draft) => ({ ...pageDetail(draft, createPageInside(draft, input).id), blocks: [], children: [] })),
    import: async (input: PageImportInput) => mutate((draft) => {
      const page = createPageInside(draft, input);
      insertBlocksInside(draft, page.id, input.blocks);
      return pageDetail(draft, page.id);
    }),
    update: async (pageId, patch: PagePatch) => mutate((draft) => {
      const page = pageOrThrow(draft, pageId);
      if (page.locked && patch.locked !== false) throw new Error('This page is locked. Unlock it before editing.');
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== page.revision) throw new Error('This page changed in another window. Reload it before saving.');
      const safePatch = patch.icon !== undefined ? { ...patch, icon: sanitizeIconValue(patch.icon) } : patch;
      Object.assign(page, safePatch, { expectedRevision: undefined, revision: page.revision + 1, updatedAt: now() });
      delete (page as PageRecord & { expectedRevision?: number }).expectedRevision;
      return clone(page);
    }),
    move: async (pageId, parentId, position) => mutate((draft) => {
      const page = pageOrThrow(draft, pageId);
      if (parentId && (parentId === pageId || descendants(draft, pageId).includes(parentId))) throw new Error('A page cannot be moved inside itself.');
      const siblings = draft.snapshot.pages.filter((item) => item.parentId === parentId && item.id !== pageId && !item.trashedAt).sort((a, b) => a.position - b.position);
      page.parentId = parentId;
      if (position === undefined || position === null) {
        page.position = nextPosition(draft.snapshot.pages.filter((item) => item.parentId === parentId));
      } else {
        const index = Math.max(0, Math.min(Math.trunc(position), siblings.length));
        siblings.splice(index, 0, page);
        siblings.forEach((item, siblingIndex) => { item.position = siblingIndex; });
      }
      page.revision += 1;
      page.updatedAt = now();
      return clone(page);
    }),
    trash: async (pageId) => mutate((draft) => {
      const timestamp = now();
      for (const id of descendants(draft, pageId)) {
        const page = pageOrThrow(draft, id);
        page.trashedAt = timestamp;
        page.revision += 1;
        page.updatedAt = timestamp;
      }
    }),
    restore: async (pageId) => mutate((draft) => {
      for (const id of descendants(draft, pageId)) {
        const page = pageOrThrow(draft, id);
        page.trashedAt = null;
        page.revision += 1;
        page.updatedAt = now();
      }
      return clone(pageOrThrow(draft, pageId));
    }),
    delete: async (pageId) => mutate((draft) => {
      const ids = new Set(descendants(draft, pageId));
      // Databases and database rows owned by a deleted page go with it. Nulling
      // database.pageId here used to leave an orphaned standalone database in
      // the sidebar that could not be removed.
      const removedDatabaseIds = new Set(
        draft.snapshot.databases.filter((database) => database.pageId && ids.has(database.pageId)).map((database) => database.id),
      );
      draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
      draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
      draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
      draft.snapshot.databases = draft.snapshot.databases.filter((database) => !removedDatabaseIds.has(database.id));
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter(
        (row) => !removedDatabaseIds.has(row.databaseId) && !(row.pageId && ids.has(row.pageId)),
      );
    }),
    emptyTrash: async () => mutate((draft) => {
      const ids = new Set(draft.snapshot.pages.filter((page) => page.trashedAt !== null).map((page) => page.id));
      const removedDatabaseIds = new Set(
        draft.snapshot.databases.filter((database) => database.pageId && ids.has(database.pageId)).map((database) => database.id),
      );
      draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
      draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
      draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
      draft.snapshot.databases = draft.snapshot.databases.filter((database) => !removedDatabaseIds.has(database.id));
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter(
        (row) => !removedDatabaseIds.has(row.databaseId) && !(row.pageId && ids.has(row.pageId)),
      );
      return ids.size;
    }),
  },
  blocks: {
    get: async (blockId) => { await initializeLocalApi(); const block = state.snapshot.blocks.find((item) => item.id === blockId); if (!block) throw new Error('Block not found.'); return clone(block); },
    flush: (pending) => {
      const revisions: Record<string, number> = {};
      for (const item of pending) {
        const block = state.snapshot.blocks.find((candidate) => candidate.id === item.id);
        if (!block) continue;
        assertEditable(state, block.pageId);
        Object.assign(block, item, { expectedRevision: undefined, reconcile: undefined, revision: block.revision + 1, updatedAt: now() });
        block.content = sanitizeContent(block.content);
        delete (block as BlockRecord & { expectedRevision?: number }).expectedRevision;
        delete (block as BlockRecord & { reconcile?: unknown }).reconcile;
        revisions[block.id] = block.revision;
      }
      if (Object.keys(revisions).length > 0) syncWriteSeq += 1;
      schedulePersist();
      return { ok: true, revisions };
    },
    insert: async (pageId, blocks) => mutate((draft) => clone(insertBlocksInside(draft, pageId, blocks))),
    update: async (blockId, patch) => mutate((draft) => {
      const block = draft.snapshot.blocks.find((item) => item.id === blockId);
      if (!block) throw new Error('Block not found.');
      assertEditable(draft, block.pageId);
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== block.revision) throw new Error('This block changed in another window. Reload it before saving.');
      const timestamp = now();
      const currentData = block.data ?? {};
      const nextDataInput = patch.data ?? currentData;
      const requestedSourceId = typeof nextDataInput.syncSourceId === 'string' && nextDataInput.syncSourceId ? nextDataInput.syncSourceId : null;
      const currentSourceId = typeof currentData.syncSourceId === 'string' && currentData.syncSourceId ? currentData.syncSourceId : null;
      const isSynced = (patch.kind ?? block.kind) === 'syncedBlock' || block.kind === 'syncedBlock' || Boolean(requestedSourceId || currentSourceId || currentData.syncOriginal || nextDataInput.syncOriginal);
      const sanitizedContent = patch.content !== undefined ? sanitizeContent(patch.content) : block.content;
      const nextKind = patch.kind ?? block.kind;
      const nextChecked = patch.checked ?? block.checked;
      if (!isSynced) {
        Object.assign(block, patch, { content: sanitizedContent, expectedRevision: undefined, revision: block.revision + 1, updatedAt: timestamp });
        delete (block as BlockRecord & { expectedRevision?: number }).expectedRevision;
        return clone(block);
      }
      const rootId = requestedSourceId ?? currentSourceId ?? block.id;
      const group = draft.snapshot.blocks.filter((candidate) => (
        candidate.id === rootId
        || candidate.id === block.id
        || (typeof candidate.data?.syncSourceId === 'string' && candidate.data.syncSourceId === rootId)
      ));
      const rootData: Record<string, unknown> = { ...nextDataInput };
      delete rootData.syncSourceId;
      delete rootData.columnListId;
      delete rootData.columnId;
      delete rootData.indent;
      rootData.syncOriginal = true;
      for (const member of group) {
        const page = pageOrThrow(draft, member.pageId);
        if (page.trashedAt !== null) throw new Error('A synced block belongs to a page in Trash.');
        if (page.locked) throw new Error('A synced block belongs to a locked page.');
        const isRoot = member.id === rootId;
        const placement = member.data ?? {};
        const requestedPlacement = isRoot ? (patch.data ?? {}) : {};
        member.kind = nextKind;
        member.content = sanitizedContent;
        member.checked = nextChecked;
        member.data = {
          ...rootData,
          ...(typeof requestedPlacement.columnListId === 'string' ? { columnListId: requestedPlacement.columnListId } : typeof placement.columnListId === 'string' ? { columnListId: placement.columnListId } : {}),
          ...(typeof requestedPlacement.columnId === 'string' ? { columnId: requestedPlacement.columnId } : typeof placement.columnId === 'string' ? { columnId: placement.columnId } : {}),
          ...(Number.isInteger(requestedPlacement.indent) ? { indent: requestedPlacement.indent } : Number.isInteger(placement.indent) ? { indent: placement.indent } : {}),
          ...(isRoot ? { syncOriginal: true } : { syncOriginal: false, syncSourceId: rootId }),
        };
        member.revision += 1;
        member.updatedAt = timestamp;
      }
      return clone(block);
    }),
    move: async (blockId, afterId, options: BlockMoveOptions = {}) => mutate((draft) => {
      const block = draft.snapshot.blocks.find((item) => item.id === blockId);
      if (!block) throw new Error('Block not found.');
      assertEditable(draft, block.pageId);
      if (options.expectedRevision !== undefined && options.expectedRevision !== block.revision) {
        throw new Error('This block changed in another window. Reload it before saving.');
      }
      if (afterId === blockId || options.beforeId === blockId) return;
      const siblings = draft.snapshot.blocks.filter((item) => item.pageId === block.pageId).sort((a, b) => a.position - b.position);
      const remaining = siblings.filter((item) => item.id !== blockId);
      let insertIndex: number;
      if (options.beforeId) {
        const beforeIndex = remaining.findIndex((item) => item.id === options.beforeId);
        if (beforeIndex < 0) throw new Error('The target block was not found.');
        insertIndex = beforeIndex;
      } else if (afterId) {
        const afterIndex = remaining.findIndex((item) => item.id === afterId);
        if (afterIndex < 0) throw new Error('The target block was not found.');
        insertIndex = afterIndex + 1;
      } else {
        insertIndex = remaining.length;
      }
      remaining.splice(insertIndex, 0, block);
      const timestamp = now();
      remaining.forEach((item, position) => { item.position = position; item.updatedAt = timestamp; });
      if (options.data !== undefined) {
        block.data = options.data;
        block.revision += 1;
      }
      block.updatedAt = timestamp;
    }),
    delete: async (blockId) => mutate((draft) => {
      const block = draft.snapshot.blocks.find((item) => item.id === blockId);
      if (!block) return;
      assertEditable(draft, block.pageId);
      const timestamp = now();
      for (const candidate of draft.snapshot.blocks) {
        if (candidate.id !== blockId && candidate.data?.syncSourceId === blockId) {
          const nextData = { ...candidate.data };
          delete nextData.syncSourceId;
          nextData.syncOriginal = true;
          candidate.data = nextData;
          candidate.revision += 1;
          candidate.updatedAt = timestamp;
        }
      }
      draft.snapshot.blocks = draft.snapshot.blocks.filter((item) => item.id !== blockId);
    }),
  },
  search: async (query, limit = 20, includeTrashed = false) => {
    await initializeLocalApi();
    const term = query.trim().toLowerCase();
    return state.snapshot.pages.filter((page) => (includeTrashed || page.trashedAt === null) && (!term || page.title.toLowerCase().includes(term) || snippetFor(state, page.id).toLowerCase().includes(term)))
      .slice(0, limit).map((page) => ({ page: clone(page), snippet: snippetFor(state, page.id) })) satisfies SearchResult[];
  },
  backlinks: async (pageId): Promise<BacklinkRecord[]> => {
    await initializeLocalApi();
    const results: BacklinkRecord[] = [];
    for (const block of state.snapshot.blocks) {
      if (!block.content.includes(`#page=${pageId}`) && !block.content.includes(`data-page-id="${pageId}"`)) continue;
      const page = state.snapshot.pages.find((item) => item.id === block.pageId);
      if (page) results.push({ page: clone(page), blockId: block.id, snippet: snippetFor(state, page.id) });
    }
    return results;
  },
  printPdf: async () => null,
  graphLinks: async () => {
    await initializeLocalApi();
    return {
      pages: state.snapshot.pages.filter((page) => page.trashedAt === null && !page.hiddenInTree).map((page) => ({ id: page.id, parentId: page.parentId })),
      links: state.snapshot.blocks
        .filter((block) => block.content.includes('#page=') || block.content.includes('data-page-id') || block.content.includes('[['))
        .map((block) => ({ pageId: block.pageId, content: block.content })),
    };
  },
  databases: {
    list: async () => { await initializeLocalApi(); return clone(state.snapshot.databases); },
    get: async (databaseId) => { await initializeLocalApi(); return clone(databaseDetail(state, databaseId)); },
    create: async (input) => mutate((draft) => {
      const timestamp = now();
      const database: DatabaseRecord = {
        id: id(), name: input.name || 'Untitled database', description: input.description ?? '', icon: sanitizeIconValue(input.icon ?? '') || 'table-2',
        pageId: input.pageId ?? null, viewType: input.viewType ?? 'table', viewConfig: input.viewConfig ?? {}, position: nextPosition(draft.snapshot.databases),
        columns: input.columns?.length ? input.columns : [{ id: 'title', name: 'Title', type: 'text' }], createdAt: timestamp, updatedAt: timestamp,
      };
      draft.snapshot.databases.push(database);
      for (const cells of input.rows ?? []) draft.snapshot.databaseRows.push({ id: id(), databaseId: database.id, pageId: null, cells, cover: null, icon: null, position: nextPosition(draft.snapshot.databaseRows.filter((row) => row.databaseId === database.id)), revision: 1, createdAt: timestamp, updatedAt: timestamp });
      return clone(database);
    }),
    update: async (databaseId, patch) => mutate((draft) => {
      const database = draft.snapshot.databases.find((item) => item.id === databaseId);
      if (!database) throw new Error('Database not found.');
      if (patch.expectedUpdatedAt !== undefined && patch.expectedUpdatedAt !== database.updatedAt) throw new Error('This database changed in another window. Reload it before saving.');
      if (patch.name !== undefined) database.name = patch.name.trim() || 'Untitled database';
      if (patch.description !== undefined) database.description = patch.description;
      if (patch.icon !== undefined) database.icon = sanitizeIconValue(patch.icon);
      if (patch.pageId !== undefined) {
        if (patch.pageId !== null && !draft.snapshot.pages.some((page) => page.id === patch.pageId && !page.trashedAt)) throw new Error('The target page was not found.');
        database.pageId = patch.pageId;
      }
      database.updatedAt = now();
      return clone(database);
    }),
    setView: async (databaseId, viewType: DatabaseViewType, viewConfig = {}) => mutate((draft) => {
      const database = draft.snapshot.databases.find((item) => item.id === databaseId);
      if (!database) throw new Error('Database not found.');
      database.viewType = viewType;
      database.viewConfig = viewConfig;
      database.updatedAt = now();
      return clone(database);
    }),
    updateColumns: async (databaseId, columns: DatabaseColumn[], expectedUpdatedAt?: number) => mutate((draft) => {
      const database = draft.snapshot.databases.find((item) => item.id === databaseId);
      if (!database) throw new Error('Database not found.');
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== database.updatedAt) throw new Error('This database changed in another window. Reload it before saving.');
      database.columns = columns;
      database.updatedAt = now();
      return clone(database);
    }),
    delete: async (databaseId) => mutate((draft) => {
      const exists = draft.snapshot.databases.some((item) => item.id === databaseId);
      if (!exists) throw new Error('Database not found.');
      const rowPages = draft.snapshot.databaseRows.filter((row) => row.databaseId === databaseId).map((row) => row.pageId);
      removeRowPagesInside(draft, rowPages);
      draft.snapshot.databases = draft.snapshot.databases.filter((item) => item.id !== databaseId);
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter((row) => row.databaseId !== databaseId);
    }),
  },
  databaseRows: {
    add: async (databaseId, cells = {}, appearance) => mutate((draft) => {
      const timestamp = now();
      const safeIcon = appearance?.icon ? (sanitizeIconValue(appearance.icon) || null) : null;
      const row: DatabaseRowRecord = { id: id(), databaseId, pageId: null, cells, cover: appearance?.cover ?? null, icon: safeIcon, position: nextPosition(draft.snapshot.databaseRows.filter((item) => item.databaseId === databaseId)), revision: 1, createdAt: timestamp, updatedAt: timestamp };
      draft.snapshot.databaseRows.push(row);
      return clone(row);
    }),
    update: async (rowId, cells, expectedRevision?: number, appearance?) => mutate((draft) => {
      const row = draft.snapshot.databaseRows.find((item) => item.id === rowId);
      if (!row) throw new Error('Database row not found.');
      if (expectedRevision !== undefined && expectedRevision !== row.revision) throw new Error('This row changed in another window. Reload it before saving.');
      row.cells = cells;
      if (appearance?.cover !== undefined) row.cover = appearance.cover;
      if (appearance?.icon !== undefined) row.icon = appearance.icon ? (sanitizeIconValue(appearance.icon) || null) : null;
      row.revision += 1;
      row.updatedAt = now();
      return clone(row);
    }),
    delete: async (rowId) => mutate((draft) => {
      const row = draft.snapshot.databaseRows.find((item) => item.id === rowId);
      if (row) removeRowPagesInside(draft, [row.pageId]);
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter((item) => item.id !== rowId);
    }),
  },
  comments: {
    list: async (pageId) => { await initializeLocalApi(); return clone(state.snapshot.comments.filter((comment) => comment.pageId === pageId)); },
    add: async (pageId, content, parentId = null, anchor = null) => mutate((draft) => {
      const normalized = sanitizeContent(content).trim();
      if (!normalized) throw new Error('A comment cannot be empty.');
      const timestamp = now();
      const comment: PageComment = { id: id(), pageId, parentId, content: normalized, resolved: false, createdAt: timestamp, updatedAt: timestamp, anchor: anchor && typeof anchor.blockId === 'string' && anchor.blockId && typeof anchor.text === 'string' && anchor.text ? { blockId: anchor.blockId.slice(0, 200), text: anchor.text.slice(0, 2000) } : undefined };
      draft.snapshot.comments.push(comment);
      return clone(comment);
    }),
    update: async (commentId, content) => mutate((draft) => {
      const comment = draft.snapshot.comments.find((item) => item.id === commentId);
      if (!comment) throw new Error('Comment not found.');
      const normalized = sanitizeContent(content).trim();
      if (!normalized) throw new Error('A comment cannot be empty.');
      comment.content = normalized;
      comment.updatedAt = now();
      return clone(comment);
    }),
    toggleReaction: async (commentId: string, emoji: string, user: string) => mutate((draft) => {
      if (isBlockedEmoji(emoji)) throw new Error('This emoji is not allowed.');
      const comment = draft.snapshot.comments.find((item) => item.id === commentId);
      if (!comment) throw new Error('Comment not found.');
      const existing = comment.reactions ?? [];
      const found = existing.find((item) => item.emoji === emoji);
      let reactions: NonNullable<PageComment['reactions']>;
      if (found) {
        const users = found.users.includes(user) ? found.users.filter((name) => name !== user) : [...found.users, user];
        reactions = users.length > 0
          ? existing.map((item) => item.emoji === emoji ? { ...item, users } : item)
          : existing.filter((item) => item.emoji !== emoji);
      } else {
        reactions = [...existing, { emoji, users: [user] }];
      }
      comment.reactions = reactions;
      comment.updatedAt = now();
      return clone(comment);
    }),
    resolve: async (commentId, resolved) => mutate((draft) => {
      const comment = draft.snapshot.comments.find((item) => item.id === commentId);
      if (!comment) throw new Error('Comment not found.');
      if (comment.parentId !== null) throw new Error('Only top-level comments can be resolved.');
      comment.resolved = resolved;
      comment.updatedAt = now();
      return clone(comment);
    }),
    delete: async (commentId) => mutate((draft) => {
      const exists = draft.snapshot.comments.some((comment) => comment.id === commentId);
      if (!exists) throw new Error('Comment not found.');
      draft.snapshot.comments = draft.snapshot.comments.filter((comment) => comment.id !== commentId && comment.parentId !== commentId);
    }),
  },
  settings: {
    get: async <T,>(key: string, fallback: T): Promise<T> => { await initializeLocalApi(); return (key in state.settings ? state.settings[key] : fallback) as T; },
    set: async <T,>(key: string, value: T): Promise<void> => { await mutate((draft) => {
      draft.settings[key] = value;
      if (key === 'app-settings' && value && typeof value === 'object' && !Array.isArray(value)) {
        const synced = normalizeWorkspaceSnapshot({
          ...emptyWorkspaceSnapshot(),
          home: (value as Record<string, unknown>).home,
          customEmoji: (value as Record<string, unknown>).customEmoji,
          coverAlbum: (value as Record<string, unknown>).coverAlbum,
          customRingtones: (value as Record<string, unknown>).customRingtones,
          calendarEvents: (value as Record<string, unknown>).calendarEvents,
          workspaceSettings: normalizeWorkspaceSettings(value),
        });
        if (synced.home) draft.snapshot.home = synced.home;
        if (synced.customEmoji !== undefined) draft.snapshot.customEmoji = synced.customEmoji;
        if (synced.coverAlbum !== undefined) draft.snapshot.coverAlbum = synced.coverAlbum;
        if (synced.customRingtones !== undefined) draft.snapshot.customRingtones = synced.customRingtones;
        if (synced.calendarEvents !== undefined) draft.snapshot.calendarEvents = synced.calendarEvents;
        if (synced.workspaceSettings) draft.snapshot.workspaceSettings = synced.workspaceSettings;
      }
    }); },
    merge: async <T,>(key: string, patch: Partial<T>, fallback: T): Promise<T> => mutate((draft) => {
      const current = (key in draft.settings ? draft.settings[key] : fallback) ?? {};
      const merged = { ...(typeof current === 'object' && !Array.isArray(current) ? current as Record<string, unknown> : {}), ...patch } as T;
      draft.settings[key] = merged;
      if (key === 'app-settings') {
        const synced = normalizeWorkspaceSnapshot({
          ...emptyWorkspaceSnapshot(),
          home: (merged as Record<string, unknown>).home,
          customEmoji: (merged as Record<string, unknown>).customEmoji,
          coverAlbum: (merged as Record<string, unknown>).coverAlbum,
          customRingtones: (merged as Record<string, unknown>).customRingtones,
          calendarEvents: (merged as Record<string, unknown>).calendarEvents,
          workspaceSettings: normalizeWorkspaceSettings(merged),
        });
        if (synced.home) draft.snapshot.home = synced.home;
        else delete draft.snapshot.home;
        if (synced.customEmoji !== undefined) draft.snapshot.customEmoji = synced.customEmoji;
        if (synced.coverAlbum !== undefined) draft.snapshot.coverAlbum = synced.coverAlbum;
        if (synced.customRingtones !== undefined) draft.snapshot.customRingtones = synced.customRingtones;
        if (synced.calendarEvents !== undefined) draft.snapshot.calendarEvents = synced.calendarEvents;
        if (synced.workspaceSettings) draft.snapshot.workspaceSettings = synced.workspaceSettings;
      }
      return clone(merged);
    }),
  },
  agentConfig: async (): Promise<AgentAccessConfig> => ({ mode: 'source', command: '', args: [], env: {}, configPath: '' }),
  updates: {
    status: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: packageJson.version, checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    check: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: packageJson.version, checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    download: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: packageJson.version, checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    install: async () => undefined,
    onStatus: () => () => undefined,
    onFlushRequest: () => () => undefined,
    ackFlushRequest: () => undefined,
  },
  assets: {
    putChunk: async (input) => {
      await initializeLocalApi();
      if (!/^[a-f0-9]{64}$/.test(input.id)) throw new Error('The asset ID is invalid.');
      if (!/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(input.mime)) throw new Error('The asset MIME type is invalid.');
      if (!Number.isSafeInteger(input.size) || input.size < 0 || input.size > MAX_ATTACHMENT_SIZE) {
        throw new Error(`Assets must be ${Math.round(MAX_ATTACHMENT_SIZE / (1024 * 1024))} MB or smaller.`);
      }
      if (!Number.isSafeInteger(input.index) || input.index < 0 || input.index >= MAX_ATTACHMENT_CHUNKS) {
        throw new Error('The asset chunk index is invalid.');
      }
      let data: Uint8Array;
      if (input.chunk instanceof Uint8Array) {
        if (input.chunk.byteLength > ASSET_CHUNK_BYTES || (input.chunk.byteLength === 0 && input.size !== 0)) {
          throw new Error('The asset chunk is invalid.');
        }
        data = input.chunk;
      } else if (typeof input.chunk === 'string') {
        if (input.chunk.length > ASSET_CHUNK_BASE64_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.chunk) || (!input.chunk && input.size !== 0)) {
          throw new Error('The asset chunk is invalid.');
        }
        data = input.chunk ? decodedChunk(input.chunk) : new Uint8Array(0);
      } else {
        throw new Error('The asset chunk is invalid.');
      }
      const db = await openDatabase();
      const tx = db.transaction(['assetMeta', 'assetChunks'], 'readwrite');
      const metaStore = tx.objectStore('assetMeta');
      const existing = await requestResult<BinaryAssetMeta | undefined>(metaStore.get(input.id));
      if (existing && (existing.mime !== input.mime || existing.size !== input.size)) {
        throw new Error('The asset metadata does not match the existing upload.');
      }
      const nextCount = Math.max(existing?.chunkCount ?? 0, input.index + 1);
      metaStore.put({ id: input.id, mime: input.mime, size: input.size, chunkCount: nextCount } satisfies BinaryAssetMeta);
      tx.objectStore('assetChunks').put({ key: `${input.id}:${input.index}`, assetId: input.id, index: input.index, data } satisfies BinaryAssetChunkRow);
      try {
        await transactionDone(tx);
      } catch (err) {
        if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'QuotaExceededError') {
          throw new Error('Device storage is full. Free up storage space or delete large attachments and try again.');
        }
        throw err;
      }
      if (input.size <= MAX_AUTO_SYNC_SIZE) syncWriteSeq += 1;
    },
    get: async (assetId) => {
      await initializeLocalApi();
      const binary = await readBinaryAsset(assetId).catch(() => null);
      if (!binary) return clone(state.snapshot.assets?.find((asset) => asset.id === assetId) ?? null);
      const chunks: string[] = [];
      if (binary.size === 0) chunks.push('');
      else {
        for (let offset = 0; offset < binary.bytes.byteLength; offset += ASSET_CHUNK_BYTES) {
          chunks.push(bytesToBase64Local(binary.bytes.subarray(offset, Math.min(binary.bytes.byteLength, offset + ASSET_CHUNK_BYTES))));
        }
      }
      return { id: assetId, mime: binary.mime, size: binary.size, chunks };
    },
    getBytes: async (assetId) => {
      await initializeLocalApi();
      return readBinaryAsset(assetId);
    },
    resolve: async (assetId) => {
      await initializeLocalApi();
      const binary = await readBinaryAsset(assetId);
      if (!binary) throw new Error('The asset is not available on this device yet.');
      if (binary.size === 0) return `data:${binary.mime};base64,`;
      return `data:${binary.mime};base64,${bytesToBase64Local(binary.bytes)}`;
    },
    delete: async (assetId) => {
      await initializeLocalApi();
      const db = await openDatabase();
      const tx = db.transaction(['assetMeta', 'assetChunks'], 'readwrite');
      tx.objectStore('assetMeta').delete(assetId);
      const keys = await requestResult<IDBValidKey[]>(tx.objectStore('assetChunks').index('byAsset').getAllKeys(assetId));
      for (const key of keys) tx.objectStore('assetChunks').delete(key);
      await transactionDone(tx);
      await mutate((draft) => { draft.snapshot.assets = (draft.snapshot.assets ?? []).filter((asset) => asset.id !== assetId); });
    },
  },
  p2p: {
    loadState: async (roomId) => { await initializeLocalApi(); return state.syncDocs[roomId] ?? null; },
    saveState: async (roomId, value) => { await mutate((draft) => { draft.syncDocs[roomId] = value; }, false); },
    snapshot: async () => {
      await initializeLocalApi();
      const snapshot = clone(state.snapshot);
      const workspaceSettings = normalizeWorkspaceSettings(state.settings['app-settings']) ?? snapshot.workspaceSettings;
      if (workspaceSettings) snapshot.workspaceSettings = workspaceSettings;
      snapshot.assets = await listSyncedAssetsFromIdb();
      return snapshot;
    },
    apply: async (snapshot) => { await mutate(async (draft) => {
      const normalized = normalizeWorkspaceSnapshot(snapshot);
      for (const asset of normalized.assets ?? []) await assertAssetHash(asset);
      await writeSyncedAssetsToIdb(normalized.assets ?? []);
      draft.snapshot = { ...normalized, assets: [] };
      if (
        normalized.home
        || normalized.customEmoji !== undefined
        || normalized.coverAlbum !== undefined
        || normalized.customRingtones !== undefined
        || normalized.calendarEvents !== undefined
        || normalized.workspaceSettings
      ) {
        draft.settings = settingsWithSnapshotFields(
          draft.settings,
          normalized.home,
          normalized.customEmoji,
          normalized.coverAlbum,
          normalized.customRingtones,
          normalized.calendarEvents,
          normalized.workspaceSettings,
        );
      }
    }); },
    isInitialized: async (roomId) => { await initializeLocalApi(); return state.meta[`p2pInitialized:${roomId}`] === true; },
    markInitialized: async (roomId) => { await mutate((draft) => { draft.meta[`p2pInitialized:${roomId}`] = true; }, false); },
    changeToken: async () => { await initializeLocalApi(); return String(syncWriteSeq); },
  },
};

export async function prepareLocalApi(): Promise<ALDafterApi> {
  await initializeLocalApi();
  window.addEventListener('beforeunload', writeBackup);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') writeBackup(); });
  return localApi;
}
