import type { ALDafterApi } from '../shared/api.js';
import type {
  AgentAccessConfig, AppSettings, BackupResult, BlockKind, BlockRecord, CellValue,
  DatabaseColumn, DatabaseDetail, DatabaseRecord, DatabaseRowRecord, MobileAccessStatus,
  NewBlockInput, PageComment, PageDetail, PagePatch, PageRecord, SearchResult, SyncDevice,
  UpdateStatus, VaultStatus,
} from '../shared/types.js';

const TOKEN_KEY = 'al-dafter-device-token';
let deviceToken = localStorage.getItem(TOKEN_KEY) ?? '';

function takePairingToken(): string {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const pairingToken = fragment.get('pair');
  if (!pairingToken) return '';
  fragment.delete('pair');
  const remaining = fragment.toString();
  window.history.replaceState(null, '', window.location.pathname + window.location.search + (remaining ? `#${remaining}` : ''));
  return pairingToken;
}

const pairingToken = takePairingToken();
const pairingReady: Promise<void> = pairingToken
  ? (async () => {
    const response = await fetch('/api/devices/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairingToken,
        name: `Web on ${navigator.platform || 'this device'}`,
        platform: navigator.platform || 'Web browser',
      }),
      cache: 'no-store',
    });
    const value = await response.json().catch(() => ({})) as { deviceToken?: string; token?: string; error?: string };
    if (!response.ok) throw new Error(value.error ?? `Pairing failed (${response.status}).`);
    const nextToken = value.deviceToken ?? value.token;
    if (!nextToken) throw new Error('Pairing did not return a device token.');
    deviceToken = nextToken;
    localStorage.setItem(TOKEN_KEY, nextToken);
  })()
  : Promise.resolve();
void pairingReady.catch(() => undefined);

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  await pairingReady;
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json');
  if (deviceToken) headers.set('Authorization', `Bearer ${deviceToken}`);
  const response = await fetch(path, { ...init, headers, cache: 'no-store' });
  const value = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(value.error ?? `Request failed (${response.status}).`);
  return value;
}

function post<T>(path: string, value: unknown = {}): Promise<T> {
  return request<T>(path, { method: 'POST', body: JSON.stringify(value) });
}

function patch<T>(path: string, value: unknown): Promise<T> {
  return request<T>(path, { method: 'PATCH', body: JSON.stringify(value) });
}

function remove(path: string): Promise<void> {
  return request<void>(path, { method: 'DELETE' });
}

const webApi: ALDafterApi = {
  status: () => request<VaultStatus>('/api/status'),
  changeVersion: async () => (await request<VaultStatus>('/api/status')).changeVersion,
  integrity: async () => (await request<{ integrity: string }>('/api/integrity')).integrity,
  backup: () => post<BackupResult>('/api/backup'),
  showBackup: async () => undefined,
  openExternal: async (url) => { window.open(url, '_blank', 'noopener,noreferrer'); },
  pages: {
    list: (includeTrashed = false) => request<PageRecord[]>(`/api/pages?trash=${includeTrashed ? '1' : '0'}`),
    get: (id) => request<PageDetail>(`/api/pages/${encodeURIComponent(id)}`),
    create: (input) => post<PageDetail>('/api/pages', input),
    update: (id, pagePatch: PagePatch) => patch<PageRecord>(`/api/pages/${encodeURIComponent(id)}`, pagePatch),
    move: (id, parentId) => post<PageRecord>(`/api/pages/${encodeURIComponent(id)}/move`, { parentId }),
    trash: (id) => post<void>(`/api/pages/${encodeURIComponent(id)}/trash`),
    restore: (id) => post<PageRecord>(`/api/pages/${encodeURIComponent(id)}/restore`),
  },
  blocks: {
    get: (id) => request<BlockRecord>(`/api/blocks/${encodeURIComponent(id)}`),
    flush: (pending) => {
      const revisions: Record<string, number> = {};
      for (const block of pending) {
        const xhr = new XMLHttpRequest();
        xhr.open('PATCH', `/api/blocks/${encodeURIComponent(block.id)}`, false);
        xhr.setRequestHeader('Content-Type', 'application/json');
        if (deviceToken) xhr.setRequestHeader('Authorization', `Bearer ${deviceToken}`);
        xhr.send(JSON.stringify({ content: block.content, kind: block.kind, checked: block.checked, data: block.data, expectedRevision: block.expectedRevision, reconcile: block.reconcile }));
        if (xhr.status < 200 || xhr.status >= 300) {
          return { ok: false, error: 'The latest mobile edit could not be saved.' };
        }
        const updated = JSON.parse(xhr.responseText) as { revision?: number };
        if (updated.revision) revisions[block.id] = updated.revision;
      }
      return { ok: true, revisions };
    },
    insert: (pageId, blocks: NewBlockInput[]) => post<BlockRecord[]>('/api/blocks', { pageId, blocks }),
    update: (id, blockPatch: { content?: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number }) => patch<BlockRecord>(`/api/blocks/${encodeURIComponent(id)}`, blockPatch),
    move: (id, afterId, options) => post<void>(`/api/blocks/${encodeURIComponent(id)}/move`, { afterId, options }),
    delete: (id) => remove(`/api/blocks/${encodeURIComponent(id)}`),
  },
  search: (query, limit = 20) => request<SearchResult[]>(`/api/search?q=${encodeURIComponent(query)}&limit=${limit}`),
  databases: {
    list: () => request<DatabaseRecord[]>('/api/databases'),
    get: (id) => request<DatabaseDetail>(`/api/databases/${encodeURIComponent(id)}`),
    create: (input: { name: string; description?: string; icon?: string; columns?: DatabaseColumn[]; pageId?: string | null; viewType?: import('../shared/types.js').DatabaseViewType; viewConfig?: Record<string, unknown>; rows?: Array<Record<string, CellValue>> }) => post<DatabaseRecord>('/api/databases', input),
    setView: (id, viewType, viewConfig = {}) => patch<DatabaseRecord>(`/api/databases/${encodeURIComponent(id)}/view`, { viewType, viewConfig }),
    updateColumns: (id, columns, expectedUpdatedAt) => patch<DatabaseRecord>(`/api/databases/${encodeURIComponent(id)}/columns`, { columns, expectedUpdatedAt }),
  },
  databaseRows: {
    add: (databaseId, cells = {}, appearance) => post<DatabaseRowRecord>('/api/database-rows', { databaseId, cells, appearance }),
    update: (id, cells, expectedRevision, appearance) => patch<DatabaseRowRecord>(`/api/database-rows/${encodeURIComponent(id)}`, { cells, expectedRevision, appearance }),
    delete: (id) => remove(`/api/database-rows/${encodeURIComponent(id)}`),
  },
  comments: {
    list: (pageId) => request<PageComment[]>(`/api/comments?pageId=${encodeURIComponent(pageId)}`),
    add: (pageId, content, parentId = null) => post<PageComment>('/api/comments', { pageId, content, parentId }),
    update: (id, content) => patch<PageComment>(`/api/comments/${encodeURIComponent(id)}`, { content }),
    resolve: (id, resolved) => patch<PageComment>(`/api/comments/${encodeURIComponent(id)}`, { resolved }),
    delete: (id) => remove(`/api/comments/${encodeURIComponent(id)}`),
  },
  settings: {
    get: async <T>(key: string, fallback: T): Promise<T> => {
      const value = await request<T | null>(`/api/settings/${encodeURIComponent(key)}`);
      return value ?? fallback;
    },
    set: async <T>(key: string, value: T): Promise<void> => {
      await request<void>(`/api/settings/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ value }) });
    },
    merge: async <T>(key: string, patch: Partial<T>, _fallback: T): Promise<T> => {
      return request<T>(`/api/settings/${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify({ patch }) });
    },
  },
  agentConfig: async (): Promise<AgentAccessConfig> => ({
    mode: 'source', command: '', args: [], env: {}, configPath: '',
  }),
  updates: {
    status: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: '', checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    check: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: '', checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    download: async (): Promise<UpdateStatus> => ({ supported: false, currentVersion: '', checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null }),
    install: async (): Promise<void> => undefined,
  },
  mobileStatus: async (): Promise<MobileAccessStatus> => ({
    enabled: true, url: window.location.origin, qrDataUrl: '', pairingExpiresAt: null,
  }),
  setMobileEnabled: async (): Promise<MobileAccessStatus> => ({
    enabled: true, url: window.location.origin, qrDataUrl: '', pairingExpiresAt: null,
  }),
  sync: {
    status: async (): Promise<MobileAccessStatus> => ({
      enabled: true, url: window.location.origin, qrDataUrl: '', pairingExpiresAt: null,
    }),
    setEnabled: async (): Promise<MobileAccessStatus> => {
      throw new Error('Sync is controlled by the desktop host.');
    },
    regeneratePairing: async (): Promise<MobileAccessStatus> => {
      throw new Error('Pairing links are managed by the desktop host.');
    },
    listDevices: () => request<SyncDevice[]>('/api/devices'),
    updateDevice: (id: string, patch: { name?: string; mode?: import('../shared/types.js').SyncMode; pageIds?: string[] }) => request<SyncDevice>(`/api/devices/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    revokeDevice: (id: string) => request<void>(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  },
};

export function getApi(): ALDafterApi {
  return window.alDafter ?? webApi;
}

export const api = getApi();
