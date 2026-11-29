import type {
  AgentAccessConfig,
  AppSettings,
  BackupResult,
  BlockKind,
  BlockMoveOptions,
  BlockRecord,
  CellValue,
  DatabaseColumn,
  DatabaseDetail,
  DatabaseRecord,
  DatabaseRowRecord,
  NewBlockInput,
  PageDetail,
  PagePatch,
  PageRecord,
  PageComment,
  SearchResult,
  SyncDevice,
  SyncMode,
  MobileAccessStatus,
  UpdateStatus,
  VaultStatus,
} from './types.js';

export interface ALDafterApi {
  status(): Promise<VaultStatus>;
  changeVersion(): Promise<number>;
  integrity(): Promise<string>;
  backup(): Promise<BackupResult>;
  showBackup(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  pages: {
    list(includeTrashed?: boolean): Promise<PageRecord[]>;
    get(id: string): Promise<PageDetail>;
    create(input: { title: string; icon?: string; parentId?: string | null; cover?: string | null; coverPosition?: string | null }): Promise<PageDetail>;
    update(id: string, patch: PagePatch): Promise<PageRecord>;
    move(id: string, parentId: string | null): Promise<PageRecord>;
    trash(id: string): Promise<void>;
    restore(id: string): Promise<PageRecord>;
  };
  blocks: {
    get(id: string): Promise<BlockRecord>;
    flush(pending: Array<{ id: string; content: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number; reconcile?: { content: string; kind: BlockKind; checked: boolean; data?: Record<string, unknown> } }>): { ok: boolean; error?: string; revisions?: Record<string, number> };
    insert(pageId: string, blocks: NewBlockInput[]): Promise<BlockRecord[]>;
    update(id: string, patch: { content?: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number }): Promise<BlockRecord>;
    move(id: string, afterId: string | null, options?: BlockMoveOptions): Promise<void>;
    delete(id: string): Promise<void>;
  };
  search(query: string, limit?: number): Promise<SearchResult[]>;
  databases: {
    list(): Promise<DatabaseRecord[]>;
    get(id: string): Promise<DatabaseDetail>;
    create(input: { name: string; description?: string; icon?: string; columns?: DatabaseColumn[]; pageId?: string | null; viewType?: import('./types.js').DatabaseViewType; viewConfig?: Record<string, unknown>; rows?: Array<Record<string, CellValue>> }): Promise<DatabaseRecord>;
    setView(id: string, viewType: import('./types.js').DatabaseViewType, viewConfig?: Record<string, unknown>): Promise<DatabaseRecord>;
    updateColumns(id: string, columns: DatabaseColumn[], expectedUpdatedAt?: number): Promise<DatabaseRecord>;
  };
  databaseRows: {
    add(databaseId: string, cells?: Record<string, CellValue>, appearance?: { cover?: string | null; icon?: string | null }): Promise<DatabaseRowRecord>;
    update(id: string, cells: Record<string, CellValue>, expectedRevision?: number, appearance?: { cover?: string | null; icon?: string | null }): Promise<DatabaseRowRecord>;
    delete(id: string): Promise<void>;
  };
  comments: {
    list(pageId: string): Promise<PageComment[]>;
    add(pageId: string, content: string, parentId?: string | null): Promise<PageComment>;
    update(id: string, content: string): Promise<PageComment>;
    resolve(id: string, resolved: boolean): Promise<PageComment>;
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
  };
  sync: {
    status(): Promise<MobileAccessStatus>;
    setEnabled(enabled: boolean): Promise<MobileAccessStatus>;
    regeneratePairing(): Promise<MobileAccessStatus>;
    listDevices(): Promise<SyncDevice[]>;
    updateDevice(id: string, patch: { name?: string; mode?: SyncMode; pageIds?: string[] }): Promise<SyncDevice>;
    revokeDevice(id: string): Promise<void>;
  };
  mobileStatus(): Promise<MobileAccessStatus>;
  setMobileEnabled(enabled: boolean): Promise<MobileAccessStatus>;
}
