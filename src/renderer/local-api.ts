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
  AgentAccessConfig, AssetSummary, BackupEntry, BackupResult, BacklinkRecord, BlockMoveOptions, BlockRecord,
  CellValue, DatabaseColumn, DatabaseDetail, DatabaseRecord, DatabaseRowRecord, DatabaseViewType,
  HomeSettings, NewBlockInput, PageComment, PageDetail, PageImportInput, PagePatch, PageRecord,
  SearchResult, UpdateStatus, VaultStatus, WorkspaceAsset, WorkspaceSnapshot,
} from '../shared/types.js';
import { defaultPageLayout } from '../shared/types.js';

const DB_NAME = 'al-dafter-local-v1';
const LEGACY_BACKUP_KEY = 'al-dafter-local-backup-v1';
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

interface PendingDelta {
  fullStores: Set<StoreName>;
  puts: Map<StoreName, Map<string, unknown>>;
  deletes: Map<StoreName, Set<string>>;
}

function emptyDelta(): PendingDelta {
  return { fullStores: new Set(), puts: new Map(), deletes: new Map() };
}

let state: LocalState = { snapshot: emptyWorkspaceSnapshot(), settings: {}, meta: {}, syncDocs: {}, changeVersion: 1 };
let pendingDelta: PendingDelta = emptyDelta();
let database: IDBDatabase | null = null;
let readyPromise: Promise<void> | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistChain: Promise<void> = Promise.resolve();
let syncWriteSeq = 0;

// Fast O(1) lookup indices kept in sync with state.snapshot for 20,000+ block workspaces.
let pageById = new Map<string, PageRecord>();
let blockById = new Map<string, BlockRecord>();
let blocksByPage = new Map<string, BlockRecord[]>();

function rebuildIndices(): void {
  pageById = new Map();
  for (const page of state.snapshot.pages) pageById.set(page.id, page);
  blockById = new Map();
  blocksByPage = new Map();
  for (const block of state.snapshot.blocks) {
    blockById.set(block.id, block);
    let list = blocksByPage.get(block.pageId);
    if (!list) { list = []; blocksByPage.set(block.pageId, list); }
    list.push(block);
  }
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function now(): number { return Date.now(); }

function id(): string { return crypto.randomUUID(); }

function markPut(store: StoreName, key: string, value: unknown): void {
  if (pendingDelta.fullStores.has(store)) return;
  pendingDelta.deletes.get(store)?.delete(key);
  let storeMap = pendingDelta.puts.get(store);
  if (!storeMap) { storeMap = new Map(); pendingDelta.puts.set(store, storeMap); }
  storeMap.set(key, clone(value));
}

function markDelete(store: StoreName, key: string): void {
  if (pendingDelta.fullStores.has(store)) return;
  pendingDelta.puts.get(store)?.delete(key);
  let storeSet = pendingDelta.deletes.get(store);
  if (!storeSet) { storeSet = new Set(); pendingDelta.deletes.set(store, storeSet); }
  storeSet.add(key);
}

function markFullStore(...stores: StoreName[]): void {
  for (const store of stores) {
    pendingDelta.fullStores.add(store);
    pendingDelta.puts.delete(store);
    pendingDelta.deletes.delete(store);
  }
}

function hasPendingDelta(delta: PendingDelta): boolean {
  return delta.fullStores.size > 0 || delta.puts.size > 0 || delta.deletes.size > 0;
}

function mergeDeltaBack(failed: PendingDelta): void {
  for (const store of failed.fullStores) markFullStore(store);
  for (const [store, map] of failed.puts) {
    if (pendingDelta.fullStores.has(store)) continue;
    for (const [key, value] of map) {
      if (!pendingDelta.puts.get(store)?.has(key) && !pendingDelta.deletes.get(store)?.has(key)) {
        markPut(store, key, value);
      }
    }
  }
  for (const [store, set] of failed.deletes) {
    if (pendingDelta.fullStores.has(store)) continue;
    for (const key of set) {
      if (!pendingDelta.puts.get(store)?.has(key)) markDelete(store, key);
    }
  }
}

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

function fullRowsForStore(store: StoreName): unknown[] {
  switch (store) {
    case 'pages': return state.snapshot.pages;
    case 'blocks': return state.snapshot.blocks;
    case 'databases': return state.snapshot.databases;
    case 'databaseRows': return state.snapshot.databaseRows;
    case 'comments': return state.snapshot.comments;
    case 'settings': return settingsRows();
    case 'meta': return metaRows();
    case 'syncDocs': return syncRows();
    case 'assets': return state.snapshot.assets ?? [];
    default: return [];
  }
}

/** Flush ONLY dirty/changed records into IndexedDB (O(changed) instead of rewriting all 20,000 blocks). */
async function flushPersistNow(): Promise<void> {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const run = persistChain.then(async () => {
    if (!hasPendingDelta(pendingDelta)) return;
    const delta = pendingDelta;
    pendingDelta = emptyDelta();
    const storeSet = new Set<StoreName>([
      ...delta.fullStores,
      ...delta.puts.keys(),
      ...delta.deletes.keys(),
    ]);
    if (storeSet.size === 0) return;
    const db = await openDatabase();
    const storeNames = Array.from(storeSet);
    const transaction = db.transaction(storeNames, 'readwrite');
    for (const name of storeNames) {
      const store = transaction.objectStore(name);
      if (delta.fullStores.has(name)) {
        store.clear();
        for (const value of fullRowsForStore(name)) store.put(value);
      } else {
        const deletes = delta.deletes.get(name);
        if (deletes) {
          for (const key of deletes) store.delete(key);
        }
        const puts = delta.puts.get(name);
        if (puts) {
          for (const value of puts.values()) store.put(value);
        }
      }
    }
    try {
      await transactionDone(transaction);
    } catch (err) {
      mergeDeltaBack(delta);
      if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'QuotaExceededError') {
        throw new Error('Device storage is full. Free up storage space or delete large attachments and try again.');
      }
      throw err;
    }
  });
  persistChain = run.catch(() => undefined);
  return run;
}

async function persistAllStores(): Promise<void> {
  markFullStore('pages', 'blocks', 'databases', 'databaseRows', 'comments', 'settings', 'meta', 'syncDocs', 'assets');
  await flushPersistNow();
}

function schedulePersist(): void {
  state.changeVersion += 1;
  state.meta.changeVersion = state.changeVersion;
  markPut('meta', 'changeVersion', { key: 'changeVersion', value: state.changeVersion });
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushPersistNow().catch(() => undefined);
  }, 40);
}

export async function initializeLocalApi(): Promise<void> {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    const db = await openDatabase();
    const [pages, blocks, databases, databaseRows, comments, settingsList, metaList, syncList, assets] = await Promise.all([
      readAll<PageRecord>('pages'), readAll<BlockRecord>('blocks'), readAll<DatabaseRecord>('databases'),
      readAll<DatabaseRowRecord>('databaseRows'), readAll<PageComment>('comments'), readAll<{ key: string; value: unknown }>('settings'),
      readAll<{ key: string; value: unknown }>('meta'), readAll<{ key: string; value: string }>('syncDocs'), readAll<WorkspaceAsset>('assets'),
    ]);
    const persisted: LocalState = {
      snapshot: normalizeWorkspaceSnapshot({ pages, blocks, databases, databaseRows, comments, assets }),
      settings: Object.fromEntries(settingsList.map((row) => [row.key, row.value])),
      meta: Object.fromEntries(metaList.map((row) => [row.key, row.value])),
      syncDocs: Object.fromEntries(syncList.map((row) => [row.key, row.value])),
      changeVersion: Number(metaList.find((row) => row.key === 'changeVersion')?.value ?? 1),
    };
    // One-time safe migration from legacy v0.19 localStorage full-workspace backup, then clear it
    // so large workspaces never hit browser localStorage quota or stall typing.
    let legacyBackup: LocalState | null = null;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LEGACY_BACKUP_KEY) : null;
      if (raw) {
        legacyBackup = JSON.parse(raw) as LocalState;
      }
    } catch {
      legacyBackup = null;
    }
    const migratedFromLegacy = Boolean(legacyBackup && Number(legacyBackup.changeVersion ?? 0) > persisted.changeVersion);
    state = migratedFromLegacy ? legacyBackup! : persisted;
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
    rebuildIndices();
    if (migratedFromLegacy) await persistAllStores();
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(LEGACY_BACKUP_KEY) !== null) {
        localStorage.removeItem(LEGACY_BACKUP_KEY);
      }
    } catch { /* ignore */ }
    void db;
  })();
  return readyPromise;
}

/** O(1) incremental mutation runner: mutates in-place without cloning or re-normalizing 20,000 untouched blocks. */
function mutateFast<T>(operation: () => T | Promise<T>, bumpSync = true): Promise<T> {
  const run = mutationQueue.then(async () => {
    await initializeLocalApi();
    const result = await operation();
    if (bumpSync) syncWriteSeq += 1;
    schedulePersist();
    return result;
  });
  mutationQueue = run.catch(() => undefined);
  return run;
}

/** Bulk mutation runner for whole-workspace operations (P2P apply, cascading deletes, backup restore). */
function mutateFull<T>(operation: (draft: LocalState) => T | Promise<T>, storesToRewrite: StoreName[], bumpSync = true): Promise<T> {
  const run = mutationQueue.then(async () => {
    await initializeLocalApi();
    const draft = clone(state);
    const result = await operation(draft);
    draft.snapshot = normalizeWorkspaceSnapshot(draft.snapshot);
    state = draft;
    rebuildIndices();
    markFullStore(...storesToRewrite);
    if (bumpSync) syncWriteSeq += 1;
    schedulePersist();
    return result;
  });
  mutationQueue = run.catch(() => undefined);
  return run;
}

function pageOrThrow(pageId: string): PageRecord {
  const page = pageById.get(pageId);
  if (!page) throw new Error('Page not found.');
  return page;
}

function assertEditable(pageId: string): void {
  if (pageOrThrow(pageId).locked) throw new Error('This page is locked. Unlock it before editing.');
}

function descendantsOf(pages: PageRecord[], pageId: string): string[] {
  const ids = new Set<string>([pageId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const page of pages) {
      if (page.parentId && ids.has(page.parentId) && !ids.has(page.id)) { ids.add(page.id); changed = true; }
    }
  }
  return Array.from(ids);
}

function removeRowPagesInside(draft: LocalState, rowPageIds: Array<string | null>): void {
  const ids = new Set<string>();
  for (const pageId of rowPageIds) {
    if (!pageId) continue;
    for (const desc of descendantsOf(draft.snapshot.pages, pageId)) ids.add(desc);
  }
  if (ids.size === 0) return;
  draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
  draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
  draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
}

function nextPosition(items: Array<{ position: number }>): number {
  let max = -1;
  for (const item of items) if (item.position > max) max = item.position;
  return max + 1;
}

function pageDetailCurrent(pageId: string, includeTrashed = false): PageDetail {
  const page = pageOrThrow(pageId);
  if (page.trashedAt !== null && !includeTrashed) throw new Error('Page not found.');
  const blocks = (blocksByPage.get(pageId) ?? []).slice().sort((a, b) => a.position - b.position);
  const children = state.snapshot.pages.filter((item) => item.parentId === pageId && item.trashedAt === null && !item.hiddenInTree);
  return { page, blocks, children };
}

function createPageFast(input: { title: string; icon?: string; parentId?: string | null; cover?: string | null; coverPosition?: string | null }): PageRecord {
  const timestamp = now();
  const parentId = input.parentId ?? null;
  const page: PageRecord = {
    id: id(), title: input.title.trim(), icon: input.icon === undefined ? 'file-text' : sanitizeIconValue(input.icon), cover: input.cover ?? null,
    coverPosition: input.coverPosition ?? null, parentId,
    position: nextPosition(state.snapshot.pages.filter((item) => item.parentId === parentId)),
    favorite: false, fontStyle: 'default', smallText: false, fullWidth: false, locked: false, pageDiscussions: true, showBacklinks: true,
    layout: defaultPageLayout(), revision: 1,
    createdAt: timestamp, updatedAt: timestamp, trashedAt: null, hiddenInTree: false,
  };
  state.snapshot.pages.push(page);
  pageById.set(page.id, page);
  markPut('pages', page.id, page);
  return page;
}

function insertBlocksFast(pageId: string, inputs: NewBlockInput[]): BlockRecord[] {
  assertEditable(pageId);
  const page = pageOrThrow(pageId);
  const siblings = blocksByPage.get(pageId) ?? [];
  // Validate all afterId references upfront before mutating state.
  for (const rawInput of inputs) {
    if (rawInput.afterId && rawInput.afterId !== '__prev__' && !siblings.some((candidate) => candidate.id === rawInput.afterId)) {
      throw new Error('The block to insert after was not found.');
    }
  }
  const timestamp = now();
  let previousId: string | null = null;
  const dirtyBlocks = new Set<BlockRecord>();
  const created = inputs.map((rawInput) => {
    const input = rawInput.afterId === '__prev__' ? { ...rawInput, afterId: previousId } : rawInput;
    let position: number;
    if (input.afterId) {
      const after = siblings.find((candidate) => candidate.id === input.afterId);
      if (!after) throw new Error('The block to insert after was not found.');
      position = after.position + 1;
      for (const sibling of siblings) {
        if (sibling.position >= position) {
          sibling.position += 1;
          dirtyBlocks.add(sibling);
        }
      }
    } else {
      position = nextPosition(siblings);
    }
    const block: BlockRecord = {
      id: id(), pageId, kind: input.kind, content: sanitizeContent(input.content ?? ''), checked: Boolean(input.checked),
      data: input.data ? clone(input.data) : {}, position, revision: 1, createdAt: timestamp, updatedAt: timestamp,
    };
    state.snapshot.blocks.push(block);
    blockById.set(block.id, block);
    siblings.push(block);
    blocksByPage.set(pageId, siblings);
    dirtyBlocks.add(block);
    previousId = block.id;
    return block;
  });
  for (const dirty of dirtyBlocks) markPut('blocks', dirty.id, dirty);
  page.updatedAt = timestamp;
  page.revision += 1;
  markPut('pages', page.id, page);
  return created;
}

function databaseDetailCurrent(databaseId: string): DatabaseDetail {
  const databaseRecord = state.snapshot.databases.find((item) => item.id === databaseId);
  if (!databaseRecord) throw new Error('Database not found.');
  const rows = state.snapshot.databaseRows
    .filter((row) => {
      if (row.databaseId !== databaseId) return false;
      if (!row.pageId) return true;
      const linked = pageById.get(row.pageId);
      return !linked || linked.trashedAt === null;
    })
    .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  return { database: databaseRecord, rows };
}

function snippetFor(pageId: string): string {
  const blocks = blocksByPage.get(pageId) ?? [];
  return blocks.map((block) => block.content.replace(/<[^>]+>/g, ' ')).join(' ').trim().slice(0, 180);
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

async function listSyncedAssetsFromIdb(includeOversized = false): Promise<WorkspaceAsset[]> {
  const db = await openDatabase();
  const tx = db.transaction(['assetMeta', 'assetChunks'], 'readonly');
  const metas = await requestResult<BinaryAssetMeta[]>(tx.objectStore('assetMeta').getAll());
  const byId = new Map<string, WorkspaceAsset>();
  for (const legacy of state.snapshot.assets ?? []) {
    if ((includeOversized || legacy.size <= MAX_AUTO_SYNC_SIZE) && isCompleteAsset(legacy)) byId.set(legacy.id, legacy);
  }
  const chunkIndex = tx.objectStore('assetChunks').index('byAsset');
  for (const meta of metas) {
    if (!includeOversized && meta.size > MAX_AUTO_SYNC_SIZE) continue;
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

export interface LocalBackupSummary {
  id: string;
  createdAt: number;
  pageCount: number;
  blockCount: number;
}

/** List automatic local backups stored inside IndexedDB (newest first). */
export async function listLocalIndexedDbBackups(): Promise<LocalBackupSummary[]> {
  await initializeLocalApi();
  const db = await openDatabase();
  const tx = db.transaction('backups', 'readonly');
  const all = await requestResult<Array<{ id: string; createdAt: number; state?: LocalState }>>(tx.objectStore('backups').getAll());
  return all
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((entry) => ({
      id: entry.id,
      createdAt: entry.createdAt,
      pageCount: entry.state?.snapshot?.pages?.filter((p) => p.trashedAt === null).length ?? 0,
      blockCount: entry.state?.snapshot?.blocks?.length ?? 0,
    }));
}

/** Restore an IndexedDB backup by ID after taking a safety pre-restore backup first. */
export async function restoreLocalIndexedDbBackup(backupId: string): Promise<{ safetyBackupPath: string }> {
  await initializeLocalApi();
  const db = await openDatabase();
  const tx = db.transaction('backups', 'readonly');
  const record = await requestResult<{ id: string; createdAt: number; state?: LocalState } | undefined>(tx.objectStore('backups').get(backupId));
  if (!record?.state?.snapshot) throw new Error('Backup not found or corrupted.');
  const safety = await localApi.backup();
  await mutateFull((draft) => {
    draft.snapshot = normalizeWorkspaceSnapshot(record.state!.snapshot);
    draft.settings = clone(record.state!.settings ?? {});
    draft.meta = { ...clone(record.state!.meta ?? {}), changeVersion: state.changeVersion + 1 };
    draft.syncDocs = clone(record.state!.syncDocs ?? {});
  }, ['pages', 'blocks', 'databases', 'databaseRows', 'comments', 'settings', 'meta', 'syncDocs', 'assets']);
  await flushPersistNow();
  return { safetyBackupPath: safety.path };
}

/** Export ALL local binary assets (including > 16 MB attachments) for full portable workspace backup. */
export async function listAllLocalAssetsForExport(): Promise<WorkspaceAsset[]> {
  await initializeLocalApi();
  return listSyncedAssetsFromIdb(true);
}

/** Flush any pending incremental IndexedDB writes immediately (called on pagehide / tests). */
export async function flushLocalIndexedDb(): Promise<void> {
  await mutationQueue;
  await flushPersistNow();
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
    await flushPersistNow();
    const db = await openDatabase();
    const createdAt = now();
    const backupId = `al-dafter-${new Date(createdAt).toISOString().replaceAll(':', '-')}-${crypto.randomUUID()}`;
    const transaction = db.transaction('backups', 'readwrite');
    const store = transaction.objectStore('backups');
    store.put({ id: backupId, createdAt, state: clone(state) });
    const existing = await requestResult(store.getAll() as IDBRequest<Array<{ id: string; createdAt: number }>>);
    for (const backup of existing.sort((first, second) => second.createdAt - first.createdAt).slice(10)) store.delete(backup.id);
    await transactionDone(transaction);
    return { path: `AL-Dafter IndexedDB backup ${backupId}`, createdAt };
  },
  showBackup: async () => undefined,
  backups: {
    list: async (): Promise<BackupEntry[]> => {
      const items = await listLocalIndexedDbBackups();
      return items.map((entry) => ({
        id: entry.id,
        label: entry.id,
        path: entry.id,
        createdAt: entry.createdAt,
        size: 0,
        kind: 'indexeddb',
        pageCount: entry.pageCount,
        blockCount: entry.blockCount,
      }));
    },
    restore: async (backupId: string) => restoreLocalIndexedDbBackup(backupId),
    listAssetIds: async (): Promise<AssetSummary[]> => {
      await initializeLocalApi();
      const db = await openDatabase();
      const tx = db.transaction('assetMeta', 'readonly');
      const metas = await requestResult<BinaryAssetMeta[]>(tx.objectStore('assetMeta').getAll());
      const byId = new Map<string, AssetSummary>();
      for (const legacy of state.snapshot.assets ?? []) {
        if (isCompleteAsset(legacy)) byId.set(legacy.id, { id: legacy.id, mime: legacy.mime, size: legacy.size });
      }
      for (const meta of metas) {
        byId.set(meta.id, { id: meta.id, mime: meta.mime, size: meta.size });
      }
      return Array.from(byId.values());
    },
  },
  openExternal: async (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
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
    get: async (pageId, includeTrashed = false) => { await initializeLocalApi(); return clone(pageDetailCurrent(pageId, includeTrashed)); },
    create: async (input) => mutateFast(() => {
      const created = createPageFast(input);
      return { page: clone(created), blocks: [], children: [] };
    }),
    import: async (input: PageImportInput) => mutateFast(() => {
      const page = createPageFast(input);
      insertBlocksFast(page.id, input.blocks);
      return clone(pageDetailCurrent(page.id));
    }),
    update: async (pageId, patch: PagePatch) => mutateFast(() => {
      const page = pageOrThrow(pageId);
      if (page.locked && patch.locked !== false) throw new Error('This page is locked. Unlock it before editing.');
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== page.revision) throw new Error('This page changed in another window. Reload it before saving.');
      const safePatch = patch.icon !== undefined ? { ...patch, icon: sanitizeIconValue(patch.icon) } : patch;
      Object.assign(page, safePatch, { expectedRevision: undefined, revision: page.revision + 1, updatedAt: now() });
      delete (page as PageRecord & { expectedRevision?: number }).expectedRevision;
      markPut('pages', page.id, page);
      // Mirror SQLite vault behavior: keep linked database rows in sync when a row's page title/icon/cover updates.
      if (safePatch.title !== undefined || safePatch.cover !== undefined || safePatch.icon !== undefined) {
        for (const row of state.snapshot.databaseRows) {
          if (row.pageId !== page.id) continue;
          const db = state.snapshot.databases.find((item) => item.id === row.databaseId);
          const titleCol = db?.columns.find((col) => col.id === 'title') ?? db?.columns[0];
          if (titleCol && safePatch.title !== undefined) {
            row.cells = { ...row.cells, [titleCol.id]: page.title || 'Untitled' };
          }
          if (safePatch.cover !== undefined) row.cover = page.cover ?? null;
          if (safePatch.icon !== undefined) row.icon = page.icon ? (sanitizeIconValue(page.icon) || null) : null;
          row.revision += 1;
          row.updatedAt = page.updatedAt;
          markPut('databaseRows', row.id, row);
        }
      }
      return clone(page);
    }),
    move: async (pageId, parentId, position) => mutateFast(() => {
      const page = pageOrThrow(pageId);
      if (parentId && (parentId === pageId || descendantsOf(state.snapshot.pages, pageId).includes(parentId))) {
        throw new Error('A page cannot be moved inside itself.');
      }
      const siblings = state.snapshot.pages.filter((item) => item.parentId === parentId && item.id !== pageId && !item.trashedAt).sort((a, b) => a.position - b.position);
      page.parentId = parentId;
      if (position === undefined || position === null) {
        page.position = nextPosition(state.snapshot.pages.filter((item) => item.parentId === parentId));
        markPut('pages', page.id, page);
      } else {
        const index = Math.max(0, Math.min(Math.trunc(position), siblings.length));
        siblings.splice(index, 0, page);
        siblings.forEach((item, siblingIndex) => {
          if (item.position !== siblingIndex || item === page) {
            item.position = siblingIndex;
            markPut('pages', item.id, item);
          }
        });
      }
      page.revision += 1;
      page.updatedAt = now();
      markPut('pages', page.id, page);
      return clone(page);
    }),
    trash: async (pageId) => mutateFast(() => {
      const timestamp = now();
      for (const descId of descendantsOf(state.snapshot.pages, pageId)) {
        const page = pageOrThrow(descId);
        page.trashedAt = timestamp;
        page.revision += 1;
        page.updatedAt = timestamp;
        markPut('pages', page.id, page);
      }
    }),
    restore: async (pageId) => mutateFast(() => {
      const timestamp = now();
      for (const descId of descendantsOf(state.snapshot.pages, pageId)) {
        const page = pageOrThrow(descId);
        page.trashedAt = null;
        page.revision += 1;
        page.updatedAt = timestamp;
        markPut('pages', page.id, page);
      }
      return clone(pageOrThrow(pageId));
    }),
    delete: async (pageId) => mutateFull((draft) => {
      const ids = new Set(descendantsOf(draft.snapshot.pages, pageId));
      const removedDatabaseIds = new Set(
        draft.snapshot.databases.filter((dbRec) => dbRec.pageId && ids.has(dbRec.pageId)).map((dbRec) => dbRec.id),
      );
      draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
      draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
      draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
      draft.snapshot.databases = draft.snapshot.databases.filter((dbRec) => !removedDatabaseIds.has(dbRec.id));
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter(
        (row) => !removedDatabaseIds.has(row.databaseId) && !(row.pageId && ids.has(row.pageId)),
      );
    }, ['pages', 'blocks', 'comments', 'databases', 'databaseRows']),
    emptyTrash: async () => mutateFull((draft) => {
      const ids = new Set(draft.snapshot.pages.filter((page) => page.trashedAt !== null).map((page) => page.id));
      const removedDatabaseIds = new Set(
        draft.snapshot.databases.filter((dbRec) => dbRec.pageId && ids.has(dbRec.pageId)).map((dbRec) => dbRec.id),
      );
      draft.snapshot.pages = draft.snapshot.pages.filter((page) => !ids.has(page.id));
      draft.snapshot.blocks = draft.snapshot.blocks.filter((block) => !ids.has(block.pageId));
      draft.snapshot.comments = draft.snapshot.comments.filter((comment) => !ids.has(comment.pageId));
      draft.snapshot.databases = draft.snapshot.databases.filter((dbRec) => !removedDatabaseIds.has(dbRec.id));
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter(
        (row) => !removedDatabaseIds.has(row.databaseId) && !(row.pageId && ids.has(row.pageId)),
      );
      return ids.size;
    }, ['pages', 'blocks', 'comments', 'databases', 'databaseRows']),
  },
  blocks: {
    get: async (blockId) => { await initializeLocalApi(); const block = blockById.get(blockId); if (!block) throw new Error('Block not found.'); return clone(block); },
    listByKind: async (kind, options) => {
      await initializeLocalApi();
      const limit = Math.max(1, Math.min(500, Math.floor(options?.limit ?? 200)));
      const activePageIds = new Set(
        state.snapshot.pages.filter((page) => page.trashedAt === null).map((page) => page.id),
      );
      const matches = state.snapshot.blocks.filter((block) => (
        block.kind === kind
        && activePageIds.has(block.pageId)
        && (!options?.pageId || block.pageId === options.pageId)
      ));
      if (options?.pageId) {
        matches.sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
      } else {
        matches.sort((a, b) => b.updatedAt - a.updatedAt || a.position - b.position);
      }
      return clone(matches.slice(0, limit));
    },
    flush: (pending) => {
      const revisions: Record<string, number> = {};
      const timestamp = now();
      for (const item of pending) {
        const block = blockById.get(item.id);
        if (!block) continue;
        assertEditable(block.pageId);
        Object.assign(block, item, { expectedRevision: undefined, reconcile: undefined, revision: block.revision + 1, updatedAt: timestamp });
        block.content = sanitizeContent(block.content);
        delete (block as BlockRecord & { expectedRevision?: number }).expectedRevision;
        delete (block as BlockRecord & { reconcile?: unknown }).reconcile;
        markPut('blocks', block.id, block);
        revisions[block.id] = block.revision;
      }
      if (Object.keys(revisions).length > 0) syncWriteSeq += 1;
      schedulePersist();
      return { ok: true, revisions };
    },
    insert: async (pageId, blocks) => mutateFast(() => clone(insertBlocksFast(pageId, blocks))),
    update: async (blockId, patch) => mutateFast(() => {
      const block = blockById.get(blockId);
      if (!block) throw new Error('Block not found.');
      assertEditable(block.pageId);
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== block.revision) {
        throw new Error('This block changed in another window. Reload it before saving.');
      }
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
        markPut('blocks', block.id, block);
        return clone(block);
      }
      const rootId = requestedSourceId ?? currentSourceId ?? block.id;
      const group = state.snapshot.blocks.filter((candidate) => (
        candidate.id === rootId
        || candidate.id === block.id
        || (typeof candidate.data?.syncSourceId === 'string' && candidate.data.syncSourceId === rootId)
      ));
      // Validate every member page before mutating any synced block.
      for (const member of group) {
        const page = pageOrThrow(member.pageId);
        if (page.trashedAt !== null) throw new Error('A synced block belongs to a page in Trash.');
        if (page.locked) throw new Error('A synced block belongs to a locked page.');
      }
      const rootData: Record<string, unknown> = { ...nextDataInput };
      delete rootData.syncSourceId;
      delete rootData.columnListId;
      delete rootData.columnId;
      delete rootData.indent;
      rootData.syncOriginal = true;
      const hasDataPatch = patch.data !== undefined;
      for (const member of group) {
        const isRoot = member.id === rootId;
        const isEditedMember = member.id === block.id;
        const placement = member.data ?? {};
        const placementSource = isEditedMember && hasDataPatch ? (patch.data ?? {}) : placement;
        member.kind = nextKind;
        member.content = sanitizedContent;
        member.checked = nextChecked;
        member.data = {
          ...rootData,
          ...(typeof placementSource.columnListId === 'string' && placementSource.columnListId ? { columnListId: placementSource.columnListId } : {}),
          ...(typeof placementSource.columnId === 'string' && placementSource.columnId ? { columnId: placementSource.columnId } : {}),
          ...(Number.isInteger(placementSource.indent) && Number(placementSource.indent) > 0 ? { indent: placementSource.indent } : {}),
          ...(isRoot ? { syncOriginal: true } : { syncOriginal: false, syncSourceId: rootId }),
        };
        member.revision += 1;
        member.updatedAt = timestamp;
        markPut('blocks', member.id, member);
      }
      return clone(block);
    }),
    move: async (blockId, afterId, options: BlockMoveOptions = {}) => mutateFast(() => {
      const block = blockById.get(blockId);
      if (!block) throw new Error('Block not found.');
      assertEditable(block.pageId);
      if (options.expectedRevision !== undefined && options.expectedRevision !== block.revision) {
        throw new Error('This block changed in another window. Reload it before saving.');
      }
      if (afterId === blockId || options.beforeId === blockId) return;
      const siblings = (blocksByPage.get(block.pageId) ?? []).slice().sort((a, b) => a.position - b.position);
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
      remaining.forEach((item, position) => {
        if (item.position !== position || item === block) {
          item.position = position;
          item.updatedAt = timestamp;
          markPut('blocks', item.id, item);
        }
      });
      if (options.data !== undefined) {
        block.data = clone(options.data);
        block.revision += 1;
        markPut('blocks', block.id, block);
      }
      blocksByPage.set(block.pageId, remaining);
    }),
    delete: async (blockId) => mutateFast(() => {
      const block = blockById.get(blockId);
      if (!block) return;
      assertEditable(block.pageId);
      const timestamp = now();
      for (const candidate of state.snapshot.blocks) {
        if (candidate.id !== blockId && candidate.data?.syncSourceId === blockId) {
          const nextData = { ...candidate.data };
          delete nextData.syncSourceId;
          nextData.syncOriginal = true;
          candidate.data = nextData;
          candidate.revision += 1;
          candidate.updatedAt = timestamp;
          markPut('blocks', candidate.id, candidate);
        }
      }
      state.snapshot.blocks = state.snapshot.blocks.filter((item) => item.id !== blockId);
      blockById.delete(blockId);
      const list = blocksByPage.get(block.pageId);
      if (list) blocksByPage.set(block.pageId, list.filter((item) => item.id !== blockId));
      markDelete('blocks', blockId);
    }),
  },
  search: async (query, limit = 20, includeTrashed = false) => {
    await initializeLocalApi();
    const term = query.trim().toLowerCase();
    return state.snapshot.pages.filter((page) => (includeTrashed || page.trashedAt === null) && (!term || page.title.toLowerCase().includes(term) || snippetFor(page.id).toLowerCase().includes(term)))
      .slice(0, limit).map((page) => ({ page: clone(page), snippet: snippetFor(page.id) })) satisfies SearchResult[];
  },
  backlinks: async (pageId): Promise<BacklinkRecord[]> => {
    await initializeLocalApi();
    const results: BacklinkRecord[] = [];
    for (const block of state.snapshot.blocks) {
      if (!block.content.includes(`#page=${pageId}`) && !block.content.includes(`data-page-id="${pageId}"`)) continue;
      const page = pageById.get(block.pageId);
      if (page) results.push({ page: clone(page), blockId: block.id, snippet: snippetFor(page.id) });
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
    get: async (databaseId) => { await initializeLocalApi(); return clone(databaseDetailCurrent(databaseId)); },
    create: async (input) => mutateFast(() => {
      const timestamp = now();
      const dbRec: DatabaseRecord = {
        id: id(), name: input.name || 'Untitled database', description: input.description ?? '', icon: sanitizeIconValue(input.icon ?? '') || 'table-2',
        pageId: input.pageId ?? null, viewType: input.viewType ?? 'table', viewConfig: input.viewConfig ? clone(input.viewConfig) : {}, position: nextPosition(state.snapshot.databases),
        columns: input.columns?.length ? clone(input.columns) : [{ id: 'title', name: 'Title', type: 'text' }], createdAt: timestamp, updatedAt: timestamp,
      };
      state.snapshot.databases.push(dbRec);
      markPut('databases', dbRec.id, dbRec);
      let rowPos = 0;
      for (const cells of input.rows ?? []) {
        const row: DatabaseRowRecord = { id: id(), databaseId: dbRec.id, pageId: null, cells: clone(cells), cover: null, icon: null, position: rowPos++, revision: 1, createdAt: timestamp, updatedAt: timestamp };
        state.snapshot.databaseRows.push(row);
        markPut('databaseRows', row.id, row);
      }
      return clone(dbRec);
    }),
    update: async (databaseId, patch) => mutateFast(() => {
      const dbRec = state.snapshot.databases.find((item) => item.id === databaseId);
      if (!dbRec) throw new Error('Database not found.');
      if (patch.expectedUpdatedAt !== undefined && patch.expectedUpdatedAt !== dbRec.updatedAt) throw new Error('This database changed in another window. Reload it before saving.');
      if (patch.pageId !== undefined && patch.pageId !== null && !state.snapshot.pages.some((page) => page.id === patch.pageId && !page.trashedAt)) {
        throw new Error('The target page was not found.');
      }
      if (patch.name !== undefined) dbRec.name = patch.name.trim() || 'Untitled database';
      if (patch.description !== undefined) dbRec.description = patch.description;
      if (patch.icon !== undefined) dbRec.icon = sanitizeIconValue(patch.icon);
      if (patch.pageId !== undefined) dbRec.pageId = patch.pageId;
      dbRec.updatedAt = now();
      markPut('databases', dbRec.id, dbRec);
      return clone(dbRec);
    }),
    setView: async (databaseId, viewType: DatabaseViewType, viewConfig = {}) => mutateFast(() => {
      const dbRec = state.snapshot.databases.find((item) => item.id === databaseId);
      if (!dbRec) throw new Error('Database not found.');
      dbRec.viewType = viewType;
      dbRec.viewConfig = clone(viewConfig);
      dbRec.updatedAt = now();
      markPut('databases', dbRec.id, dbRec);
      return clone(dbRec);
    }),
    updateColumns: async (databaseId, columns: DatabaseColumn[], expectedUpdatedAt?: number) => mutateFast(() => {
      const dbRec = state.snapshot.databases.find((item) => item.id === databaseId);
      if (!dbRec) throw new Error('Database not found.');
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== dbRec.updatedAt) throw new Error('This database changed in another window. Reload it before saving.');
      dbRec.columns = clone(columns);
      dbRec.updatedAt = now();
      markPut('databases', dbRec.id, dbRec);
      return clone(dbRec);
    }),
    delete: async (databaseId) => mutateFull((draft) => {
      const exists = draft.snapshot.databases.some((item) => item.id === databaseId);
      if (!exists) throw new Error('Database not found.');
      const rowPages = draft.snapshot.databaseRows.filter((row) => row.databaseId === databaseId).map((row) => row.pageId);
      removeRowPagesInside(draft, rowPages);
      draft.snapshot.databases = draft.snapshot.databases.filter((item) => item.id !== databaseId);
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter((row) => row.databaseId !== databaseId);
    }, ['pages', 'blocks', 'comments', 'databases', 'databaseRows']),
  },
  databaseRows: {
    add: async (databaseId, cells = {}, appearance) => mutateFast(() => {
      const timestamp = now();
      const safeIcon = appearance?.icon ? (sanitizeIconValue(appearance.icon) || null) : null;
      const row: DatabaseRowRecord = {
        id: id(), databaseId, pageId: null, cells: clone(cells), cover: appearance?.cover ?? null, icon: safeIcon,
        position: nextPosition(state.snapshot.databaseRows.filter((item) => item.databaseId === databaseId)), revision: 1, createdAt: timestamp, updatedAt: timestamp,
      };
      state.snapshot.databaseRows.push(row);
      markPut('databaseRows', row.id, row);
      return clone(row);
    }),
    attachPage: async (databaseId, pageId, cells = {}) => mutateFull((draft) => {
      const database = draft.snapshot.databases.find((item) => item.id === databaseId);
      if (!database) throw new Error('Database not found.');
      const page = draft.snapshot.pages.find((item) => item.id === pageId);
      if (!page) throw new Error('Page not found.');
      if (page.trashedAt !== null) throw new Error('Cannot attach a trashed page to a database.');
      if (database.pageId) {
        if (database.pageId === pageId) throw new Error('Cannot attach a database host page to itself.');
        let cursor: string | null = database.pageId;
        const visited = new Set<string>();
        while (cursor && !visited.has(cursor)) {
          visited.add(cursor);
          if (cursor === pageId) throw new Error('Cannot move a parent page into a database inside one of its subpages.');
          cursor = draft.snapshot.pages.find((p) => p.id === cursor)?.parentId ?? null;
        }
      }
      const timestamp = now();
      const existing = draft.snapshot.databaseRows.find((r) => r.databaseId === databaseId && r.pageId === pageId);
      if (existing) {
        existing.cells = clone({ ...existing.cells, ...cells });
        existing.revision += 1;
        existing.updatedAt = timestamp;
        return clone(existing);
      }
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter((r) => r.pageId !== pageId);
      page.parentId = database.pageId;
      page.hiddenInTree = true;
      page.revision += 1;
      page.updatedAt = timestamp;
      const titleCol = database.columns.find((col) => col.id === 'title') ?? database.columns[0];
      const mergedCells: Record<string, CellValue> = {
        ...clone(cells),
        ...(titleCol && cells[titleCol.id] === undefined ? { [titleCol.id]: page.title || 'Untitled' } : {}),
      };
      const row: DatabaseRowRecord = {
        id: id(),
        databaseId,
        pageId: page.id,
        cells: mergedCells,
        cover: page.cover ?? null,
        icon: page.icon ? (sanitizeIconValue(page.icon) || null) : null,
        position: nextPosition(draft.snapshot.databaseRows.filter((item) => item.databaseId === databaseId)),
        revision: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      draft.snapshot.databaseRows.push(row);
      return clone(row);
    }, ['pages', 'databaseRows']),
    update: async (rowId, cells, expectedRevision?: number, appearance?) => mutateFast(() => {
      const row = state.snapshot.databaseRows.find((item) => item.id === rowId);
      if (!row) throw new Error('Database row not found.');
      if (expectedRevision !== undefined && expectedRevision !== row.revision) throw new Error('This row changed in another window. Reload it before saving.');
      row.cells = clone(cells);
      if (appearance?.cover !== undefined) row.cover = appearance.cover;
      if (appearance?.icon !== undefined) row.icon = appearance.icon ? (sanitizeIconValue(appearance.icon) || null) : null;
      row.revision += 1;
      row.updatedAt = now();
      markPut('databaseRows', row.id, row);
      // Keep the row's linked page title/icon/cover aligned with table edits.
      if (row.pageId) {
        const linkedPage = state.snapshot.pages.find((item) => item.id === row.pageId);
        if (linkedPage && !linkedPage.locked) {
          const db = state.snapshot.databases.find((item) => item.id === row.databaseId);
          const titleCol = db?.columns.find((col) => col.id === 'title') ?? db?.columns[0];
          let pageChanged = false;
          if (titleCol && typeof row.cells[titleCol.id] === 'string') {
            const nextTitle = String(row.cells[titleCol.id] || 'Untitled');
            if (linkedPage.title !== nextTitle) { linkedPage.title = nextTitle; pageChanged = true; }
          }
          if (appearance?.cover !== undefined && linkedPage.cover !== appearance.cover) {
            linkedPage.cover = appearance.cover;
            pageChanged = true;
          }
          if (appearance?.icon !== undefined) {
            const nextIcon = appearance.icon ? sanitizeIconValue(appearance.icon) : '';
            if (linkedPage.icon !== nextIcon) { linkedPage.icon = nextIcon; pageChanged = true; }
          }
          if (pageChanged) {
            linkedPage.revision += 1;
            linkedPage.updatedAt = row.updatedAt;
            markPut('pages', linkedPage.id, linkedPage);
          }
        }
      }
      return clone(row);
    }),
    reorder: async (databaseId, orderedRowIds) => mutateFast(() => {
      const rows = state.snapshot.databaseRows
        .filter((item) => item.databaseId === databaseId)
        .sort((a, b) => a.position - b.position);
      const byId = new Map(rows.map((row) => [row.id, row]));
      const seen = new Set<string>();
      const finalRows: DatabaseRowRecord[] = [];
      for (const rowId of orderedRowIds) {
        const match = byId.get(rowId);
        if (match && !seen.has(rowId)) {
          seen.add(rowId);
          finalRows.push(match);
        }
      }
      for (const row of rows) {
        if (!seen.has(row.id)) finalRows.push(row);
      }
      const timestamp = now();
      finalRows.forEach((row, index) => {
        row.position = index;
        row.updatedAt = timestamp;
        markPut('databaseRows', row.id, row);
      });
    }),
    delete: async (rowId) => mutateFull((draft) => {
      const row = draft.snapshot.databaseRows.find((item) => item.id === rowId);
      if (row) removeRowPagesInside(draft, [row.pageId]);
      draft.snapshot.databaseRows = draft.snapshot.databaseRows.filter((item) => item.id !== rowId);
    }, ['pages', 'blocks', 'comments', 'databaseRows']),
  },
  comments: {
    list: async (pageId) => { await initializeLocalApi(); return clone(state.snapshot.comments.filter((comment) => comment.pageId === pageId)); },
    add: async (pageId, content, parentId = null, anchor = null) => mutateFast(() => {
      const normalized = sanitizeContent(content).trim();
      if (!normalized) throw new Error('A comment cannot be empty.');
      const timestamp = now();
      const comment: PageComment = { id: id(), pageId, parentId, content: normalized, resolved: false, createdAt: timestamp, updatedAt: timestamp, anchor: anchor && typeof anchor.blockId === 'string' && anchor.blockId && typeof anchor.text === 'string' && anchor.text ? { blockId: anchor.blockId.slice(0, 200), text: anchor.text.slice(0, 2000) } : undefined };
      state.snapshot.comments.push(comment);
      markPut('comments', comment.id, comment);
      return clone(comment);
    }),
    update: async (commentId, content) => mutateFast(() => {
      const comment = state.snapshot.comments.find((item) => item.id === commentId);
      if (!comment) throw new Error('Comment not found.');
      const normalized = sanitizeContent(content).trim();
      if (!normalized) throw new Error('A comment cannot be empty.');
      comment.content = normalized;
      comment.updatedAt = now();
      markPut('comments', comment.id, comment);
      return clone(comment);
    }),
    toggleReaction: async (commentId: string, emoji: string, user: string) => mutateFast(() => {
      if (isBlockedEmoji(emoji)) throw new Error('This emoji is not allowed.');
      const comment = state.snapshot.comments.find((item) => item.id === commentId);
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
      markPut('comments', comment.id, comment);
      return clone(comment);
    }),
    resolve: async (commentId, resolved) => mutateFast(() => {
      const comment = state.snapshot.comments.find((item) => item.id === commentId);
      if (!comment) throw new Error('Comment not found.');
      if (comment.parentId !== null) throw new Error('Only top-level comments can be resolved.');
      comment.resolved = resolved;
      comment.updatedAt = now();
      markPut('comments', comment.id, comment);
      return clone(comment);
    }),
    delete: async (commentId) => mutateFast(() => {
      const exists = state.snapshot.comments.some((comment) => comment.id === commentId);
      if (!exists) throw new Error('Comment not found.');
      const removed = state.snapshot.comments.filter((comment) => comment.id === commentId || comment.parentId === commentId);
      state.snapshot.comments = state.snapshot.comments.filter((comment) => comment.id !== commentId && comment.parentId !== commentId);
      for (const item of removed) markDelete('comments', item.id);
    }),
  },
  settings: {
    get: async <T,>(key: string, fallback: T): Promise<T> => { await initializeLocalApi(); return (key in state.settings ? state.settings[key] : fallback) as T; },
    set: async <T,>(key: string, value: T): Promise<void> => {
      await mutateFast(() => {
        state.settings[key] = clone(value);
        markPut('settings', key, { key, value: state.settings[key] });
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
          if (synced.home) { state.snapshot.home = synced.home; markPut('meta', 'workspaceHome', { key: 'workspaceHome', value: synced.home }); }
          if (synced.customEmoji !== undefined) { state.snapshot.customEmoji = synced.customEmoji; markPut('meta', 'workspaceCustomEmoji', { key: 'workspaceCustomEmoji', value: synced.customEmoji }); }
          if (synced.coverAlbum !== undefined) { state.snapshot.coverAlbum = synced.coverAlbum; markPut('meta', 'workspaceCoverAlbum', { key: 'workspaceCoverAlbum', value: synced.coverAlbum }); }
          if (synced.customRingtones !== undefined) { state.snapshot.customRingtones = synced.customRingtones; markPut('meta', 'workspaceCustomRingtones', { key: 'workspaceCustomRingtones', value: synced.customRingtones }); }
          if (synced.calendarEvents !== undefined) { state.snapshot.calendarEvents = synced.calendarEvents; markPut('meta', 'workspaceCalendarEvents', { key: 'workspaceCalendarEvents', value: synced.calendarEvents }); }
          if (synced.workspaceSettings) { state.snapshot.workspaceSettings = synced.workspaceSettings; markPut('meta', 'workspaceSettings', { key: 'workspaceSettings', value: synced.workspaceSettings }); }
        }
      });
    },
    merge: async <T,>(key: string, patch: Partial<T>, fallback: T): Promise<T> => mutateFast(() => {
      const current = (key in state.settings ? state.settings[key] : fallback) ?? {};
      const merged = { ...(typeof current === 'object' && !Array.isArray(current) ? current as Record<string, unknown> : {}), ...clone(patch) } as T;
      state.settings[key] = merged;
      markPut('settings', key, { key, value: merged });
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
        if (synced.home) { state.snapshot.home = synced.home; markPut('meta', 'workspaceHome', { key: 'workspaceHome', value: synced.home }); }
        else { delete state.snapshot.home; markDelete('meta', 'workspaceHome'); }
        if (synced.customEmoji !== undefined) { state.snapshot.customEmoji = synced.customEmoji; markPut('meta', 'workspaceCustomEmoji', { key: 'workspaceCustomEmoji', value: synced.customEmoji }); }
        if (synced.coverAlbum !== undefined) { state.snapshot.coverAlbum = synced.coverAlbum; markPut('meta', 'workspaceCoverAlbum', { key: 'workspaceCoverAlbum', value: synced.coverAlbum }); }
        if (synced.customRingtones !== undefined) { state.snapshot.customRingtones = synced.customRingtones; markPut('meta', 'workspaceCustomRingtones', { key: 'workspaceCustomRingtones', value: synced.customRingtones }); }
        if (synced.calendarEvents !== undefined) { state.snapshot.calendarEvents = synced.calendarEvents; markPut('meta', 'workspaceCalendarEvents', { key: 'workspaceCalendarEvents', value: synced.calendarEvents }); }
        if (synced.workspaceSettings) { state.snapshot.workspaceSettings = synced.workspaceSettings; markPut('meta', 'workspaceSettings', { key: 'workspaceSettings', value: synced.workspaceSettings }); }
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
      await mutateFast(() => {
        state.snapshot.assets = (state.snapshot.assets ?? []).filter((asset) => asset.id !== assetId);
        markDelete('assets', assetId);
      });
    },
  },
  p2p: {
    loadState: async (roomId) => { await initializeLocalApi(); return state.syncDocs[roomId] ?? null; },
    saveState: async (roomId, value) => {
      await mutateFast(() => {
        state.syncDocs[roomId] = value;
        markPut('syncDocs', roomId, { key: roomId, value });
      }, false);
    },
    snapshot: async () => {
      await initializeLocalApi();
      const snapshot = clone(state.snapshot);
      const workspaceSettings = normalizeWorkspaceSettings(state.settings['app-settings']) ?? snapshot.workspaceSettings;
      if (workspaceSettings) snapshot.workspaceSettings = workspaceSettings;
      snapshot.assets = await listSyncedAssetsFromIdb(false);
      return snapshot;
    },
    apply: async (snapshot) => {
      await mutateFull(async (draft) => {
        const normalized = normalizeWorkspaceSnapshot(snapshot);
        for (const asset of normalized.assets ?? []) await assertAssetHash(asset);
        await writeSyncedAssetsToIdb(normalized.assets ?? []);
        const prevPages = new Map(draft.snapshot.pages.map((p) => [p.id, p]));
        const prevBlocks = new Map(draft.snapshot.blocks.map((b) => [b.id, b]));
        const prevRows = new Map(draft.snapshot.databaseRows.map((r) => [r.id, r]));
        const mergedPages = normalized.pages.map((page) => {
          const prev = prevPages.get(page.id);
          if (!prev) return page;
          const changed = prev.title !== page.title || prev.icon !== page.icon || prev.cover !== page.cover
            || prev.coverPosition !== page.coverPosition || prev.favorite !== page.favorite
            || prev.locked !== page.locked || prev.trashedAt !== page.trashedAt
            || JSON.stringify(prev.layout) !== JSON.stringify(page.layout);
          const rev = Math.max(prev.revision, page.revision);
          return { ...page, revision: changed ? rev + 1 : rev, updatedAt: Math.max(prev.updatedAt, page.updatedAt) };
        });
        const mergedBlocks = normalized.blocks.map((block) => {
          const prev = prevBlocks.get(block.id);
          if (!prev) return block;
          const changed = prev.pageId !== block.pageId || prev.kind !== block.kind
            || prev.content !== block.content || prev.checked !== block.checked
            || JSON.stringify(prev.data) !== JSON.stringify(block.data);
          const rev = Math.max(prev.revision, block.revision);
          return { ...block, revision: changed ? rev + 1 : rev, updatedAt: Math.max(prev.updatedAt, block.updatedAt) };
        });
        const mergedRows = normalized.databaseRows.map((row) => {
          const prev = prevRows.get(row.id);
          if (!prev) return row;
          const changed = prev.cover !== row.cover || prev.icon !== row.icon
            || JSON.stringify(prev.cells) !== JSON.stringify(row.cells);
          const rev = Math.max(prev.revision, row.revision);
          return { ...row, revision: changed ? rev + 1 : rev, updatedAt: Math.max(prev.updatedAt, row.updatedAt) };
        });
        draft.snapshot = { ...normalized, pages: mergedPages, blocks: mergedBlocks, databaseRows: mergedRows, assets: [] };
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
      }, ['pages', 'blocks', 'databases', 'databaseRows', 'comments', 'settings', 'meta', 'assets']);
    },
    isInitialized: async (roomId) => { await initializeLocalApi(); return state.meta[`p2pInitialized:${roomId}`] === true; },
    markInitialized: async (roomId) => {
      await mutateFast(() => {
        state.meta[`p2pInitialized:${roomId}`] = true;
        markPut('meta', `p2pInitialized:${roomId}`, { key: `p2pInitialized:${roomId}`, value: true });
      }, false);
    },
    changeToken: async () => { await initializeLocalApi(); return String(syncWriteSeq); },
  },
};

export async function prepareLocalApi(): Promise<ALDafterApi> {
  await initializeLocalApi();
  const flush = (): void => { void flushPersistNow().catch(() => undefined); };
  window.addEventListener('beforeunload', flush);
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  return localApi;
}
