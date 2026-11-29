export type BlockKind =
  | 'paragraph'
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'heading4'
  | 'toggle'
  | 'toggleHeading1'
  | 'toggleHeading2'
  | 'toggleHeading3'
  | 'toggleHeading4'
  | 'table'
  | 'image'
  | 'audio'
  | 'embed'
  | 'toc'
  | 'equation'
  | 'whiteboard'
  | 'bulleted'
  | 'numbered'
  | 'checklist'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'video'
  | 'bookmark'
  | 'file'
  | 'columnList';

export type PageFontStyle = 'default' | 'serif' | 'mono';

export interface PageRecord {
  id: string;
  title: string;
  icon: string;
  cover: string | null;
  coverPosition: string | null;
  parentId: string | null;
  position: number;
  favorite: boolean;
  fontStyle: PageFontStyle;
  smallText: boolean;
  fullWidth: boolean;
  locked: boolean;
  revision: number;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  hiddenInTree: boolean;
}

export interface WhiteboardElement {
  id: string;
  type: 'pen' | 'rect' | 'ellipse' | 'arrow' | 'text' | 'sticky';
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<{ x: number; y: number }>;
  text?: string;
  color?: string;
}

export interface WhiteboardData {
  elements: WhiteboardElement[];
}

export interface BlockRecord {
  id: string;
  pageId: string;
  kind: BlockKind;
  content: string;
  checked: boolean;
  data: Record<string, unknown>;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface PageDetail {
  page: PageRecord;
  blocks: BlockRecord[];
  children: PageRecord[];
}

export interface NewBlockInput {
  kind: BlockKind;
  content?: string;
  checked?: boolean;
  data?: Record<string, unknown>;
  afterId?: string | null;
}

export interface BlockMoveOptions {
  beforeId?: string | null;
  data?: Record<string, unknown>;
  expectedRevision?: number;
}

export interface PagePatch {
  title?: string;
  icon?: string;
  cover?: string | null;
  coverPosition?: string | null;
  favorite?: boolean;
  fontStyle?: PageFontStyle;
  smallText?: boolean;
  fullWidth?: boolean;
  locked?: boolean;
  expectedRevision?: number;
}

export type CellValue = string | number | boolean | null;

export type DatabaseViewType = 'table' | 'board' | 'gallery' | 'list' | 'calendar';

export type DatabaseColumnType =
  | 'text' | 'status' | 'date' | 'number' | 'checkbox'
  | 'select' | 'multiSelect' | 'person' | 'phone' | 'url' | 'email'
  | 'filesMedia' | 'relation' | 'rollup' | 'formula' | 'button' | 'id' | 'place'
  | 'createdTime' | 'lastEditedTime' | 'createdBy' | 'lastEditedBy';

export interface DatabaseColumn {
  id: string;
  name: string;
  type: DatabaseColumnType;
  options?: string[];
  width?: number;
}

export interface DatabaseRecord {
  id: string;
  name: string;
  description: string;
  icon: string;
  pageId: string | null;
  viewType: DatabaseViewType;
  viewConfig: Record<string, unknown>;
  position: number;
  columns: DatabaseColumn[];
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseRowRecord {
  id: string;
  databaseId: string;
  pageId: string | null;
  cells: Record<string, CellValue>;
  cover: string | null;
  icon: string | null;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface PageComment {
  id: string;
  pageId: string;
  parentId: string | null;
  content: string;
  resolved: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DatabaseDetail {
  database: DatabaseRecord;
  rows: DatabaseRowRecord[];
}

export interface SearchResult {
  page: PageRecord;
  snippet: string;
}

export interface VaultStatus {
  app: 'AL-Dafter';
  schemaVersion: number;
  dataDir: string;
  pageCount: number;
  blockCount: number;
  changeVersion: number;
}

export interface AgentAccessConfig {
  mode: 'source' | 'packaged';
  command: string;
  args: string[];
  env: Record<string, string>;
  configPath: string;
}

export interface SidebarGroup {
  id: string;
  name: string;
  pageIds: string[];
}

export interface AppSettings {
  language: 'ar' | 'en';
  theme: 'light' | 'dark';
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  profileName: string;
  workspaceName: string;
  workspaceIcon: string;
  landingPageId: string | null;
  sidebarTabs: string[];
  sidebarGroups: SidebarGroup[];
  customEmoji: Array<{ name: string; icon: string; addedAt: number }>;
  notificationsEnabled: boolean;
}

export type SyncMode = 'full' | 'selected';

export interface SyncDevice {
  id: string;
  name: string;
  platform: string;
  mode: SyncMode;
  pageIds: string[];
  createdAt: number;
  lastSeenAt: number;
  revokedAt: number | null;
}

export interface PairSyncDeviceResult {
  device: SyncDevice;
  token: string;
}

export interface MobileAccessStatus {
  enabled: boolean;
  url: string;
  qrDataUrl: string;
  pairingExpiresAt: number | null;
}

export interface BackupResult {
  path: string;
  createdAt: number;
}

export interface UpdateStatus {
  supported: boolean;
  currentVersion: string;
  checking: boolean;
  downloading: boolean;
  progress: number;
  available: boolean;
  version: string | null;
  downloaded: boolean;
  error: string | null;
}
