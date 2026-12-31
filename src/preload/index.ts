import { contextBridge, ipcRenderer, webFrame } from 'electron';
import type { ALDafterApi } from '../shared/api.js';
import type { P2PSyncStatus, UpdateStatus } from '../shared/types.js';

const api: ALDafterApi = {
  status: () => ipcRenderer.invoke('vault:status'),
  changeVersion: () => ipcRenderer.invoke('vault:change-version'),
  integrity: () => ipcRenderer.invoke('vault:integrity'),
  backup: () => ipcRenderer.invoke('vault:backup'),
  showBackup: (path) => ipcRenderer.invoke('vault:show-backup', path),
  backups: {
    list: () => ipcRenderer.invoke('backups:list'),
    restore: (idOrPath) => ipcRenderer.invoke('backups:restore', idOrPath),
    restoreSqliteFile: () => ipcRenderer.invoke('backups:restore-sqlite-file'),
    listAssetIds: () => ipcRenderer.invoke('backups:list-asset-ids'),
  },
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  linkPreview: (url) => ipcRenderer.invoke('link:preview', url),
  windowChrome: {
    overlay: process.platform === 'win32' || process.platform === 'linux',
    setTheme: (theme) => ipcRenderer.send('window:set-titlebar-theme', theme),
    onFullscreenChange: (listener) => {
      const handler = (_event: unknown, full: boolean): void => listener(Boolean(full));
      ipcRenderer.on('window:fullscreen-changed', handler);
      return () => { ipcRenderer.removeListener('window:fullscreen-changed', handler); };
    },
  },
  lifecycle: {
    onBeforeClose: (listener) => {
      const handler = (): void => listener();
      ipcRenderer.on('app:flush-before-close', handler);
      return () => { ipcRenderer.removeListener('app:flush-before-close', handler); };
    },
    ackBeforeClose: () => ipcRenderer.send('app:flush-before-close-ack'),
  },
  desktop: {
    getSettings: () => ipcRenderer.invoke('desktop:get-settings'),
    setKeepInBackground: (enabled) => ipcRenderer.invoke('desktop:set-keep-in-background', Boolean(enabled)),
    setLaunchAtLogin: (enabled) => ipcRenderer.invoke('desktop:set-launch-at-login', Boolean(enabled)),
    reportSyncStatus: (status: P2PSyncStatus) => ipcRenderer.send('desktop:report-sync-status', status),
    hideToTray: () => ipcRenderer.invoke('desktop:hide-to-tray'),
    quit: () => ipcRenderer.invoke('desktop:quit'),
    editAction: (action) => ipcRenderer.invoke('desktop:edit-action', action),
    copyImage: (pngBytes) => ipcRenderer.invoke('desktop:copy-image', pngBytes),
    showNotification: (input) => ipcRenderer.invoke('desktop:show-notification', input),
    onNotificationClick: (listener) => {
      const handler = (_event: unknown, eventId?: string): void => listener(typeof eventId === 'string' ? eventId : undefined);
      ipcRenderer.on('desktop:notification-clicked', handler);
      return () => { ipcRenderer.removeListener('desktop:notification-clicked', handler); };
    },
    pickImportFolder: () => ipcRenderer.invoke('import:pick-folder'),
    getStorageInfo: () => ipcRenderer.invoke('desktop:get-storage-info'),
    openDataDir: () => ipcRenderer.invoke('desktop:open-data-dir'),
    openInstallDir: () => ipcRenderer.invoke('desktop:open-install-dir'),
    chooseAndMoveDataDir: () => ipcRenderer.invoke('desktop:choose-move-data-dir'),
    resetDataDirToDefault: () => ipcRenderer.invoke('desktop:reset-data-dir'),
    relocateLinuxAppImage: () => ipcRenderer.invoke('desktop:relocate-linux-appimage'),
    onSystemResume: (listener) => {
      const handler = (): void => listener();
      ipcRenderer.on('app:system-resume', handler);
      return () => { ipcRenderer.removeListener('app:system-resume', handler); };
    },
    onSettingsChanged: (listener) => {
      const handler = (_event: unknown, patch: { keepInBackground?: boolean; launchAtLogin?: boolean }): void => listener(patch);
      ipcRenderer.on('desktop:settings-changed', handler);
      return () => { ipcRenderer.removeListener('desktop:settings-changed', handler); };
    },
  },
  zoom: (() => {
    let factor = 1;
    const clamp = (value: number): number => Math.max(0.6, Math.min(2, Math.round(value * 10) / 10));
    const apply = (next: number): number => { factor = clamp(next); webFrame.setZoomFactor(factor); return factor; };
    return {
      in: (): number => apply(factor + 0.1),
      out: (): number => apply(factor - 0.1),
      reset: (): number => apply(1),
      set: (value: number): number => apply(value),
      factor: (): number => factor,
      // Legacy alias kept for older callers: the worked example is now a factor.
      level: (): number => factor,
    };
  })(),
  pages: {
    list: (includeTrashed = false) => ipcRenderer.invoke('pages:list', includeTrashed),
    get: (id, includeTrashed = false) => ipcRenderer.invoke('pages:get', { id, includeTrashed }),
    create: (input) => ipcRenderer.invoke('pages:create', input),
    import: (input) => ipcRenderer.invoke('pages:import', input),
    update: (id, patch) => ipcRenderer.invoke('pages:update', { id, patch }),
    move: (id, parentId, position) => ipcRenderer.invoke('pages:move', { id, parentId, position }),
    trash: (id) => ipcRenderer.invoke('pages:trash', id),
    restore: (id) => ipcRenderer.invoke('pages:restore', id),
    delete: (id) => ipcRenderer.invoke('pages:delete', id),
    emptyTrash: () => ipcRenderer.invoke('pages:empty-trash'),
  },
  blocks: {
    get: (id) => ipcRenderer.invoke('blocks:get', id),
    listByKind: (kind, options) => ipcRenderer.invoke('blocks:list-by-kind', { kind, options }),
    flush: (pending) => ipcRenderer.sendSync('blocks:flush', pending),
    insert: (pageId, blocks) => ipcRenderer.invoke('blocks:insert', { pageId, blocks }),
    update: (id, patch) => ipcRenderer.invoke('blocks:update', { id, patch }),
    move: (id, afterId, options) => ipcRenderer.invoke('blocks:move', { id, afterId, options }),
    delete: (id) => ipcRenderer.invoke('blocks:delete', id),
  },
  search: (query, limit, includeTrashed = false) => ipcRenderer.invoke('search:query', { query, limit, includeTrashed }),
  backlinks: (pageId) => ipcRenderer.invoke('backlinks:list', pageId),
  graphLinks: () => ipcRenderer.invoke('graph:links'),
  printPdf: (html, fileName) => ipcRenderer.invoke('export:print-pdf', { html, fileName }),
  databases: {
    list: () => ipcRenderer.invoke('databases:list'),
    get: (id) => ipcRenderer.invoke('databases:get', id),
    create: (input) => ipcRenderer.invoke('databases:create', input),
    setView: (id, viewType, viewConfig) => ipcRenderer.invoke('databases:set-view', { id, viewType, viewConfig }),
    update: (id, patch) => ipcRenderer.invoke('databases:update', { id, patch }),
    updateColumns: (id, columns, expectedUpdatedAt) => ipcRenderer.invoke('databases:update-columns', { id, columns, expectedUpdatedAt }),
    delete: (id) => ipcRenderer.invoke('databases:delete', id),
  },
  databaseRows: {
    add: (databaseId, cells, appearance) => ipcRenderer.invoke('databaseRows:add', { databaseId, cells, appearance }),
    attachPage: (databaseId, pageId, cells) => ipcRenderer.invoke('databaseRows:attach-page', { databaseId, pageId, cells }),
    update: (id, cells, expectedRevision, appearance) => ipcRenderer.invoke('databaseRows:update', { id, cells, expectedRevision, appearance }),
    reorder: (databaseId, orderedRowIds) => ipcRenderer.invoke('databaseRows:reorder', { databaseId, orderedRowIds }),
    delete: (id) => ipcRenderer.invoke('databaseRows:delete', id),
  },
  comments: {
    list: (pageId) => ipcRenderer.invoke('comments:list', pageId),
    add: (pageId, content, parentId = null, anchor = null) => ipcRenderer.invoke('comments:add', { pageId, content, parentId, anchor }),
    update: (id, content) => ipcRenderer.invoke('comments:update', { id, content }),
    resolve: (id, resolved) => ipcRenderer.invoke('comments:resolve', { id, resolved }),
    delete: (id) => ipcRenderer.invoke('comments:delete', id),
    toggleReaction: (commentId, emoji, user) => ipcRenderer.invoke('comments:toggle-reaction', { commentId, emoji, user }),
  },
  settings: {
    get: (key, fallback) => ipcRenderer.invoke('settings:get', { key, fallback }),
    set: (key, value) => ipcRenderer.invoke('settings:set', { key, value }),
    merge: (key, patch, fallback) => ipcRenderer.invoke('settings:merge', { key, patch, fallback }),
  },
  agentConfig: () => ipcRenderer.invoke('agent:config'),
  updates: {
    status: () => ipcRenderer.invoke('updates:status'),
    check: () => ipcRenderer.invoke('updates:check'),
    download: () => ipcRenderer.invoke('updates:download'),
    install: () => ipcRenderer.invoke('updates:install'),
    onStatus: (listener) => {
      const handler = (_event: unknown, status: UpdateStatus) => listener(status);
      ipcRenderer.on('updates:status', handler);
      return () => ipcRenderer.removeListener('updates:status', handler);
    },
    onFlushRequest: (listener) => {
      const handler = (): void => listener();
      ipcRenderer.on('updates:flush-request', handler);
      return () => ipcRenderer.removeListener('updates:flush-request', handler);
    },
    ackFlushRequest: (error) => ipcRenderer.send('updates:flush-ack', { error }),
  },
  assets: {
    putChunk: (input) => ipcRenderer.invoke('assets:put-chunk', input),
    get: (id) => ipcRenderer.invoke('assets:get', id),
    getBytes: (id) => ipcRenderer.invoke('assets:get-bytes', id),
    resolve: (id) => ipcRenderer.invoke('assets:resolve', id),
    openInApp: (id, filename) => ipcRenderer.invoke('assets:open-in-app', { id, filename }),
    pickLocalFile: () => ipcRenderer.invoke('assets:pick-local-file'),
    readLocalFile: (localPath) => ipcRenderer.invoke('assets:read-local-file', localPath),
    openLocalFile: (localPath) => ipcRenderer.invoke('assets:open-local-file', localPath),
    delete: (id) => ipcRenderer.invoke('assets:delete', id),
  },
  p2p: {
    loadState: (roomId) => ipcRenderer.invoke('p2p:load-state', roomId),
    saveState: (roomId, state) => ipcRenderer.invoke('p2p:save-state', { roomId, state }),
    snapshot: () => ipcRenderer.invoke('p2p:snapshot'),
    apply: (snapshot) => ipcRenderer.invoke('p2p:apply', snapshot),
    isInitialized: (roomId) => ipcRenderer.invoke('p2p:is-initialized', roomId),
    markInitialized: (roomId) => ipcRenderer.invoke('p2p:mark-initialized', roomId),
    changeToken: () => ipcRenderer.invoke('p2p:change-token'),
  },
};

contextBridge.exposeInMainWorld('alDafter', api);
