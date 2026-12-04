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
  | 'syncedBlock'
  | 'columnList'
  | 'breadcrumb'
  | 'page';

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
  /** Page discussions (comments) visible — help: Appearance & layout toggle. */
  pageDiscussions: boolean;
  /** Backlinks chip visible — help: Customize page "Show backlinks". */
  showBacklinks: boolean;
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
  pageDiscussions?: boolean;
  showBacklinks?: boolean;
  expectedRevision?: number;
}

export type CellValue = string | number | boolean | null;

export type DatabaseViewType = 'table' | 'board' | 'gallery' | 'list' | 'calendar' | 'timeline' | 'feed';

export type DatabaseFilterOperator =
  | 'is' | 'isNot' | 'contains' | 'doesNotContain' | 'startsWith' | 'endsWith'
  | 'isEmpty' | 'isNotEmpty' | 'before' | 'after' | 'onOrBefore' | 'onOrAfter'
  | 'greaterThan' | 'lessThan' | 'greaterOrEqual' | 'lessOrEqual';

export interface DatabaseFilterRule {
  id: string;
  columnId: string;
  operator: DatabaseFilterOperator;
  value: string;
}

export interface DatabaseFilterGroup {
  id: string;
  mode: 'and' | 'or';
  rules: DatabaseFilterRule[];
  groups: DatabaseFilterGroup[];
}

export interface DatabaseSort {
  id: string;
  columnId: string;
  direction: 'asc' | 'desc';
}

export type DatabaseAggregation =
  | 'countAll' | 'countValues' | 'countUnique' | 'countEmpty' | 'countNotEmpty'
  | 'percentEmpty' | 'percentNotEmpty' | 'earliest' | 'latest' | 'dateRange'
  | 'sum' | 'average' | 'median' | 'min' | 'max' | 'range';

export interface DatabaseRowTemplate {
  name: string;
  cells: Record<string, CellValue>;
}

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
  /** A→Z Number format options (help/database-properties): number / percent / currency display. */
  format?: 'number' | 'percent' | 'currency';
  /** A→Z Property defaults — value prefilled when a new row is created. */
  default?: CellValue;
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
  /** A→Z emoji reactions (help/comments-mentions-and-reminders#reactions). */
  reactions?: Array<{ emoji: string; users: string[] }>;
  /** A→Z inline comments (help/comments-mentions-and-reminders): selection anchor. */
  anchor?: { blockId: string; text: string };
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

export interface BacklinkRecord {
  page: PageRecord;
  blockId: string;
  snippet: string;
}

export interface PageImportInput {
  title: string;
  icon?: string;
  parentId?: string | null;
  blocks: NewBlockInput[];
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

export type HomeWidgetType = 'recent' | 'tasks' | 'quickNote' | 'favorites';

export interface HomeWidgetConfig {
  id: string;
  type: HomeWidgetType;
  enabled: boolean;
}

export interface HomeSettings {
  greeting: string;
  quickNote: string;
  widgets: HomeWidgetConfig[];
}

/** A→Z Inbox (help/updates-and-notifications#inbox): a persisted local notification. */
export interface InboxItem {
  id: string;
  text: string;
  kind: 'notice' | 'error';
  read: boolean;
  archived: boolean;
  createdAt: number;
}

export interface AppSettings {
  language: 'ar' | 'en';
  theme: 'light' | 'dark' | 'system';
  /** A→Z "Start week on Monday" (help/account-settings#start-your-calendar-week-on-monday). */
  weekStartsOnMonday?: boolean;
  /** A→Z profile photo (help/account-settings#change-your-profile-photo) — local asset reference. */
  profileAvatar?: string;
  /** A→Z Developer Mode (help/turn-on-developer-mode…) — local ID tools setting. */
  developerMode?: boolean;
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
  /** A→Z Inbox feed: local notices persisted for the sidebar Inbox popover. */
  inboxItems?: InboxItem[];
  home?: HomeSettings;
  p2pRoomId?: string;
  p2pEncryptionKey?: string;
}

export interface WorkspaceAsset {
  id: string;
  mime: string;
  size: number;
  chunks: string[];
}

export interface WorkspaceSnapshot {
  pages: PageRecord[];
  blocks: BlockRecord[];
  databases: DatabaseRecord[];
  databaseRows: DatabaseRowRecord[];
  comments: PageComment[];
  assets?: WorkspaceAsset[];
  home?: HomeSettings;
}

export interface P2PRoomCredentials {
  roomId: string;
  encryptionKey: string;
}

export type P2PSyncState = 'offline' | 'waiting' | 'syncing' | 'synced' | 'error';

export interface P2PSyncStatus {
  state: P2PSyncState;
  peers: number;
  lastSyncedAt: number | null;
  message: string | null;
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
