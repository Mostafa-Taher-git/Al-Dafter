import type {
  AgentAccessConfig,
  AppSettings,
  AssetSummary,
  BackupEntry,
  BackupResult,
  BacklinkRecord,
  BlockKind,
  BlockMoveOptions,
  BlockRecord,
  CellValue,
  DatabaseColumn,
  DatabaseDetail,
  DatabaseRecord,
  DatabaseRowRecord,
  DesktopAppRelocateResult,
  DesktopStorageInfo,
  DesktopStorageMoveResult,
  NewBlockInput,
  PageDetail,
  PagePatch,
  PageImportInput,
  PageRecord,
  PageComment,
  P2PSyncStatus,
  SearchResult,
  UpdateStatus,
  VaultStatus,
  WorkspaceAsset,
  WorkspaceSnapshot,
} from './types.js';

export interface ALDafterApi {
  status(): Promise<VaultStatus>;
  changeVersion(): Promise<number>;
  integrity(): Promise<string>;
  backup(): Promise<BackupResult>;
  showBackup(path: string): Promise<void>;
  backups: {
    list(): Promise<BackupEntry[]>;
    restore(idOrPath: string): Promise<{ safetyBackupPath: string }>;
    restoreSqliteFile?(): Promise<{ safetyBackupPath: string; sourcePath: string } | null>;
    listAssetIds(): Promise<AssetSummary[]>;
  };
  openExternal(url: string): Promise<void>;
  /** Resolve link metadata for pasted URLs (SSRF-guarded, offline-graceful in main). */
  linkPreview(url: string): Promise<import('./link-preview.js').LinkPreview>;
  /** Desktop window chrome integration (hidden OS titlebar + native overlay controls). */
  windowChrome?: { overlay: boolean; setTheme(theme: 'dark' | 'light'): void; onFullscreenChange?(listener: (fullscreen: boolean) => void): () => void };
  /** Desktop close handshake: flush the editor before the window is allowed to close. */
  lifecycle?: { onBeforeClose(listener: () => void): () => void; ackBeforeClose(): void };
  /** Desktop-only system tray background mode & startup integration (absent on web/mobile). */
  desktop?: {
    getSettings(): Promise<{ keepInBackground: boolean; launchAtLogin: boolean; traySupported: boolean }>;
    setKeepInBackground(enabled: boolean): Promise<{ keepInBackground: boolean }>;
    setLaunchAtLogin(enabled: boolean): Promise<{ launchAtLogin: boolean }>;
    reportSyncStatus(status: P2PSyncStatus): void;
    hideToTray(): Promise<void>;
    quit(): Promise<void>;
    editAction(action: 'cut' | 'copy' | 'paste' | 'pastePlain' | 'selectAll'): Promise<void>;
    copyImage?(pngBytes: Uint8Array): Promise<boolean>;
    showNotification?(input: { title: string; body?: string; silent?: boolean; eventId?: string }): Promise<boolean>;
    onNotificationClick?(listener: (eventId?: string) => void): () => void;
    pickImportFolder?(): Promise<{ folderName: string; files: Array<{ path: string; data: Uint8Array }> } | null>;
    getStorageInfo?(): Promise<DesktopStorageInfo>;
    openDataDir?(): Promise<void>;
    openInstallDir?(): Promise<void>;
    chooseAndMoveDataDir?(): Promise<DesktopStorageMoveResult>;
    resetDataDirToDefault?(): Promise<DesktopStorageMoveResult>;
    relocateLinuxAppImage?(): Promise<DesktopAppRelocateResult>;
    onSystemResume(listener: () => void): () => void;
    onSettingsChanged(listener: (patch: { keepInBackground?: boolean; launchAtLogin?: boolean }) => void): () => void;
  };
  /** Letter K — help/keyboard-shortcuts: cmd/ctrl + / - / 0 zoom the app (0.6–2.0, step 0.1). */
  zoom: { in(): number; out(): number; reset(): number; set(factor: number): number; factor(): number; level(): number };
  pages: {
    list(includeTrashed?: boolean): Promise<PageRecord[]>;
    get(id: string, includeTrashed?: boolean): Promise<PageDetail>;
    create(input: { title: string; icon?: string; parentId?: string | null; cover?: string | null; coverPosition?: string | null }): Promise<PageDetail>;
    import(input: PageImportInput): Promise<PageDetail>;
    update(id: string, patch: PagePatch): Promise<PageRecord>;
    move(id: string, parentId: string | null, position?: number | null): Promise<PageRecord>;
    trash(id: string): Promise<void>;
    restore(id: string): Promise<PageRecord>;
    delete(id: string): Promise<void>;
    emptyTrash(): Promise<number>;
  };
  blocks: {
    get(id: string): Promise<BlockRecord>;
    listByKind(kind: BlockKind, options?: { pageId?: string; limit?: number }): Promise<BlockRecord[]>;
    flush(pending: Array<{ id: string; content: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number; reconcile?: { content: string; kind: BlockKind; checked: boolean; data?: Record<string, unknown> } }>): { ok: boolean; error?: string; revisions?: Record<string, number> };
    insert(pageId: string, blocks: NewBlockInput[]): Promise<BlockRecord[]>;
    update(id: string, patch: { content?: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number }): Promise<BlockRecord>;
    move(id: string, afterId: string | null, options?: BlockMoveOptions): Promise<void>;
    delete(id: string): Promise<void>;
  };
  search(query: string, limit?: number, includeTrashed?: boolean): Promise<SearchResult[]>;
  backlinks(pageId: string): Promise<BacklinkRecord[]>;
  /** Bounded graph payload: page hierarchy + only link-bearing block content. */
  graphLinks(): Promise<import('./types.js').GraphLinksPayload>;
  printPdf(html: string, fileName: string): Promise<string | null>;
  databases: {
    list(): Promise<DatabaseRecord[]>;
    get(id: string): Promise<DatabaseDetail>;
    create(input: { name: string; description?: string; icon?: string; columns?: DatabaseColumn[]; pageId?: string | null; viewType?: import('./types.js').DatabaseViewType; viewConfig?: Record<string, unknown>; rows?: Array<Record<string, CellValue>> }): Promise<DatabaseRecord>;
    setView(id: string, viewType: import('./types.js').DatabaseViewType, viewConfig?: Record<string, unknown>): Promise<DatabaseRecord>;
    update(id: string, patch: import('./types.js').DatabasePatch): Promise<DatabaseRecord>;
    updateColumns(id: string, columns: DatabaseColumn[], expectedUpdatedAt?: number): Promise<DatabaseRecord>;
    /** Delete a database and its rows. Hidden row pages are removed with it. */
    delete(id: string): Promise<void>;
  };
  databaseRows: {
    add(databaseId: string, cells?: Record<string, CellValue>, appearance?: { cover?: string | null; icon?: string | null }): Promise<DatabaseRowRecord>;
    attachPage(databaseId: string, pageId: string, cells?: Record<string, CellValue>): Promise<DatabaseRowRecord>;
    update(id: string, cells: Record<string, CellValue>, expectedRevision?: number, appearance?: { cover?: string | null; icon?: string | null }): Promise<DatabaseRowRecord>;
    reorder(databaseId: string, orderedRowIds: string[]): Promise<void>;
    delete(id: string): Promise<void>;
  };
  comments: {
    list(pageId: string): Promise<PageComment[]>;
    add(pageId: string, content: string, parentId?: string | null, anchor?: { blockId: string; text: string } | null): Promise<PageComment>;
    update(id: string, content: string): Promise<PageComment>;
    resolve(id: string, resolved: boolean): Promise<PageComment>;
    toggleReaction(commentId: string, emoji: string, user: string): Promise<PageComment>;
    delete(id: string): Promise<void>;
  };
  settings: {
    get<T>(key: string, fallback: T): Promise<T>;
    set<T>(key: string, value: T): Promise<void>;
    merge<T>(key: string, patch: Partial<T>, fallback: T): Promise<T>;
  };
  agentConfig(): Promise<AgentAccessConfig>;
  updates: {
    status(): Promise<UpdateStatus>;
    check(): Promise<UpdateStatus>;
    download(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(listener: (status: UpdateStatus) => void): () => void;
    onFlushRequest(listener: () => void): () => void;
    ackFlushRequest(error?: string): void;
  };
  assets: {
    putChunk(input: { id: string; mime: string; size: number; index: number; chunk: string | Uint8Array }): Promise<void>;
    get(id: string): Promise<WorkspaceAsset | null>;
    getBytes(id: string): Promise<{ mime: string; size: number; bytes: Uint8Array } | null>;
    resolve(id: string): Promise<string>;
    openInApp?(id: string, filename: string): Promise<{ path: string; readOnly: boolean }>;
    pickLocalFile?(): Promise<{ localPath: string; name: string; size: number; headBytes: Uint8Array } | null>;
    readLocalFile?(localPath: string): Promise<{ exists: boolean; size: number; bytes: Uint8Array; partial: boolean }>;
    openLocalFile?(localPath: string): Promise<{ path: string }>;
    delete(id: string): Promise<void>;
  };
  p2p: {
    loadState(roomId: string): Promise<string | null>;
    saveState(roomId: string, state: string): Promise<void>;
    snapshot(): Promise<WorkspaceSnapshot>;
    apply(snapshot: WorkspaceSnapshot): Promise<void>;
    isInitialized(roomId: string): Promise<boolean>;
    markInitialized(roomId: string): Promise<void>;
    changeToken?(): Promise<string>;
  };
}
