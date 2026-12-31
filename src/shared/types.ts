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
  | 'page'
  | 'textTable'
  | 'htmlEmbed'
  | 'mermaid'
  | 'tabs';

export type PageFontStyle = 'default' | 'serif' | 'mono';

export type PropertyDisplayMode = 'list' | 'pinned' | 'hidden';
export type PropertyVisibility = 'always' | 'hideWhenEmpty' | 'alwaysHide';

export interface PagePropertyLayout {
  id: string;
  mode?: PropertyDisplayMode;
  visibility: PropertyVisibility;
  pinned?: boolean;
  order: number;
}

/** Per-page layout controls, mirrored into a database's viewConfig for all rows. */
export interface PageLayout {
  showIcon: boolean;
  showCover: boolean;
  showDescription: boolean;
  discussions: 'expanded' | 'minimal' | 'off';
  backlinks: 'popover' | 'expanded' | 'off';
  subpages: 'list' | 'off';
  propertiesMode: PropertyDisplayMode;
  properties: PagePropertyLayout[];
  /** Dedicated Layout Editor settings. */
  structure: 'simple' | 'tabbed';
  inlineComments: boolean;
  /** Notion-style 3-way control; mirrors inlineComments (off => false). */
  inlineCommentsMode?: 'default' | 'minimal' | 'off';
  propertyIcons: boolean;
  databaseTemplates: boolean;
  /** Ordered wireframe sections shown in the layout editor canvas. */
  sections: Array<'heading' | 'properties' | 'discussions' | 'content'>;
  /** Sections moved into the side panel (Notion "Add to panel"). */
  panelSections: Array<'properties' | 'discussions'>;
}

export function defaultPageLayout(): PageLayout {
  return {
    showIcon: true, showCover: true, showDescription: true,
    discussions: 'expanded', backlinks: 'popover', subpages: 'list',
    propertiesMode: 'list', properties: [],
    structure: 'simple', inlineComments: true, inlineCommentsMode: 'default', propertyIcons: true, databaseTemplates: true,
    sections: ['heading', 'properties', 'discussions', 'content'],
    panelSections: [],
  };
}

export function normalizePageLayout(value: unknown): PageLayout {
  const base = defaultPageLayout();
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return base;
  const source = value as Record<string, unknown>;
  const oneOf = <T extends string>(input: unknown, options: readonly T[], fallback: T): T =>
    typeof input === 'string' && (options as readonly string[]).includes(input) ? input as T : fallback;
  const properties = Array.isArray(source.properties) ? source.properties.flatMap((item, index) => {
    if (typeof item !== 'object' || item === null) return [];
    const property = item as Record<string, unknown>;
    if (typeof property.id !== 'string' || !property.id) return [];
    return [{
      id: property.id,
      mode: oneOf(property.mode, ['list', 'pinned', 'hidden'] as const, 'list'),
      visibility: oneOf(property.visibility, ['always', 'hideWhenEmpty', 'alwaysHide'] as const, 'always'),
      pinned: property.pinned === true,
      order: typeof property.order === 'number' && Number.isFinite(property.order) ? property.order : index,
    }];
  }) : [];
  return {
    showIcon: source.showIcon === undefined ? true : source.showIcon === true,
    showCover: source.showCover === undefined ? true : source.showCover === true,
    showDescription: source.showDescription === undefined ? true : source.showDescription === true,
    discussions: oneOf(source.discussions, ['expanded', 'minimal', 'off'] as const, base.discussions),
    backlinks: oneOf(source.backlinks, ['popover', 'expanded', 'off'] as const, base.backlinks),
    subpages: oneOf(source.subpages, ['list', 'off'] as const, base.subpages),
    propertiesMode: oneOf(source.propertiesMode, ['list', 'pinned', 'hidden'] as const, base.propertiesMode),
    properties,
    structure: oneOf(source.structure, ['simple', 'tabbed'] as const, base.structure),
    inlineComments: source.inlineComments === undefined ? base.inlineComments : source.inlineComments === true,
    inlineCommentsMode: oneOf(source.inlineCommentsMode, ['default', 'minimal', 'off'] as const, source.inlineComments === false ? 'off' : 'default'),
    propertyIcons: source.propertyIcons === undefined ? base.propertyIcons : source.propertyIcons === true,
    databaseTemplates: source.databaseTemplates === undefined ? base.databaseTemplates : source.databaseTemplates === true,
    sections: Array.isArray(source.sections)
      ? source.sections.filter((item): item is PageLayout['sections'][number] =>
        item === 'heading' || item === 'properties' || item === 'discussions' || item === 'content')
      : base.sections,
    panelSections: Array.isArray(source.panelSections)
      ? Array.from(new Set(source.panelSections.filter((item): item is PageLayout['panelSections'][number] =>
        item === 'properties' || item === 'discussions')))
      : base.panelSections,
  };
}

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
  /** Customize layout settings, persisted per page (and mirrored in database viewConfig). */
  layout: PageLayout;
  revision: number;
  createdAt: number;
  updatedAt: number;
  trashedAt: number | null;
  hiddenInTree: boolean;
}

export type WhiteboardAnchor = 'top' | 'right' | 'bottom' | 'left' | 'center';

export interface WhiteboardBinding {
  elementId: string;
  anchor: WhiteboardAnchor;
}

export interface WhiteboardElement {
  id: string;
  type: 'pen' | 'rect' | 'ellipse' | 'arrow' | 'line' | 'text' | 'sticky' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  points?: Array<{ x: number; y: number }>;
  text?: string;
  color?: string;
  /** Optional custom font size for text/sticky elements (scaled when resizing). */
  fontSize?: number;
  /** Image source (`asset:<sha256>`, `data:image/...`, or `https://...`) for `image` elements. */
  src?: string;
  /** Optional start/end connector bindings for `arrow` and `line` elements. */
  startBinding?: WhiteboardBinding;
  endBinding?: WhiteboardBinding;
}

export interface WhiteboardData {
  elements: WhiteboardElement[];
  /** Freely resized frame dimensions; absent means the legacy default size. */
  width?: number;
  height?: number;
  /** Persisted pan/zoom so a reopened board restores its viewport. */
  viewport?: { x: number; y: number; scale: number };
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
  layout?: PageLayout;
  /** Partial layout change applied to the freshest stored layout (UI panel). */
  layoutPatch?: Partial<PageLayout>;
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

export type OptionColor =
  | 'default' | 'gray' | 'brown' | 'orange' | 'yellow'
  | 'green' | 'blue' | 'purple' | 'pink' | 'red';

export type DatabaseNumberFormat =
  | 'number' | 'numberWithCommas' | 'percent' | 'currency'
  | 'usd' | 'eur' | 'gbp' | 'egp' | 'sar' | 'aed'
  | 'jpy' | 'cny' | 'inr' | 'cad' | 'aud' | 'chf' | 'brl' | 'krw';

export type DatabaseNumberShowAs = 'number' | 'bar' | 'ring';
export type DatabaseOptionSort = 'manual' | 'asc' | 'desc';
export type DatabaseDateFormat = 'full' | 'mdy' | 'dmy' | 'ymd' | 'relative';
export type DatabaseTimeFormat = '12h' | '24h';

export interface DatabaseColumn {
  id: string;
  name: string;
  type: DatabaseColumnType;
  /** Optional custom property icon (vector icon token or allowed emoji; absent = default type icon). */
  icon?: string;
  /** Optional property description shown in the column header tooltip & menu info bar. */
  description?: string;
  options?: string[];
  /** Explicit per-option Notion color assignments keyed by option label. */
  optionColors?: Record<string, OptionColor>;
  /** Option ordering inside Select / Multi-select / Status pickers. */
  optionSort?: DatabaseOptionSort;
  width?: number;
  /** Number display format (number / commas / percent / currencies). */
  format?: DatabaseNumberFormat;
  /** Optional explicit decimal places (0–4); absent = format default. */
  decimalPlaces?: number;
  /** Number visualization mode: plain Number, progress Bar, or circular Ring. */
  showAs?: DatabaseNumberShowAs;
  /** Fill color for Bar / Ring visualization. */
  barColor?: OptionColor;
  /** Denominator for Bar / Ring visualization (defaults to 100). */
  barDivideBy?: number;
  /** Whether to show the formatted numeric label alongside Bar / Ring (defaults to true). */
  barShowNumber?: boolean;
  /** Date display format (defaults to Notion 'full' e.g. January 1, 2026). */
  dateFormat?: DatabaseDateFormat;
  /** Time display format when timestamps are shown. */
  timeFormat?: DatabaseTimeFormat;
  /** Per-column text wrapping toggle (table view). */
  wrap?: boolean;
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

export interface DatabasePatch {
  name?: string;
  description?: string;
  icon?: string;
  /** Rebind to a host page (or detach with null) - "Turn into page". */
  pageId?: string | null;
  expectedUpdatedAt?: number;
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

/** Bounded payload for the graph view: hierarchy + only link-bearing block HTML. */
export interface GraphLinksPayload {
  pages: Array<{ id: string; parentId: string | null }>;
  links: Array<{ pageId: string; content: string }>;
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

export interface DesktopStorageInfo {
  platform: string;
  dataDir: string;
  defaultDataDir: string;
  isCustomDataDir: boolean;
  envOverride: boolean;
  installDir: string;
  appImagePath: string | null;
  canRelocateApp: boolean;
  databaseSizeBytes: number;
}

export interface DesktopStorageMoveResult {
  moved: boolean;
  targetDir?: string;
  safetyBackupPath?: string;
  restarted?: boolean;
}

export interface DesktopAppRelocateResult {
  relocated: boolean;
  targetPath?: string;
  desktopEntryPath?: string | null;
  restarted?: boolean;
}

export interface AgentAccessConfig {
  mode: 'source' | 'packaged';
  command: string;
  args: string[];
  env: Record<string, string>;
  configPath: string;
}

export interface SectionPasswordLock {
  /** Random 16-byte PBKDF2-SHA256 salt encoded as 32 lowercase hex characters. */
  salt: string;
  /** PBKDF2-SHA256 derived verifier hash encoded as 64 lowercase hex characters. */
  hash: string;
  /** PBKDF2 iteration count (minimum 100,000). */
  iterations: number;
  /** Optional non-sensitive reminder hint shown on the unlock prompt. */
  hint?: string;
  /** Epoch timestamp of the latest password change (re-locks other devices on sync). */
  updatedAt: number;
}

export interface SidebarGroup {
  id: string;
  name: string;
  pageIds: string[];
  /** Optional synced password lock protecting this section and every nested page inside it. */
  passwordLock?: SectionPasswordLock;
}

export type HomeWidgetType = 'recent' | 'tasks' | 'quickNote' | 'favorites';

export interface HomeWidgetConfig {
  id: string;
  type: HomeWidgetType;
  enabled: boolean;
}

export type HomePageDisplayStyle = 'cards' | 'compact' | 'list';
export type HomeRecentSort = 'recent' | 'updated' | 'title';
export type HomeFavoriteSort = 'manual' | 'updated' | 'title';
export type HomeQuickNoteArchiveAfter = 'off' | '24h' | '3d' | '7d' | '30d';
export type HomeQuickNoteDestination = 'auto' | 'page';
export type HomeTasksSource = 'all' | 'databases' | 'checklists' | 'page' | 'database';
export type HomeTasksDisplayStyle = 'list' | 'compact' | 'grouped';
export type HomeTasksSort = 'recent' | 'title' | 'source';

export interface HomeRecentPreferences {
  display?: HomePageDisplayStyle;
  sort?: HomeRecentSort;
  limit?: number;
  showCovers?: boolean;
}

export interface HomeFavoritesPreferences {
  display?: HomePageDisplayStyle;
  sort?: HomeFavoriteSort;
  limit?: number;
  showCovers?: boolean;
}

export interface HomeQuickNotesPreferences {
  archiveAfter?: HomeQuickNoteArchiveAfter;
  destinationMode?: HomeQuickNoteDestination;
  targetPageId?: string | null;
  autoArchivePageId?: string | null;
}

export interface HomeTasksPreferences {
  source?: HomeTasksSource;
  sourcePageId?: string | null;
  sourceDatabaseId?: string | null;
  display?: HomeTasksDisplayStyle;
  sort?: HomeTasksSort;
  showCompleted?: boolean;
  limit?: number;
}

export interface HomeSettings {
  greeting: string;
  quickNote: string;
  /** Epoch ms of the last edit to Quick notes (used by optional timed auto-archive). */
  quickNoteUpdatedAt?: number;
  widgets: HomeWidgetConfig[];
  /** Greeting emoji/icon, changeable like any page icon. Defaults to 👋. */
  icon?: string;
  recent?: HomeRecentPreferences;
  favorites?: HomeFavoritesPreferences;
  quickNotes?: HomeQuickNotesPreferences;
  tasks?: HomeTasksPreferences;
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

export interface CustomEmojiEntry {
  name: string;
  icon: string;
  addedAt: number;
}

/** A reusable cover saved in the workspace album (uploaded asset or http link). */
export interface CoverAlbumEntry {
  id: string;
  name: string;
  cover: string;
  source: 'upload' | 'link';
  addedAt: number;
}

/** A custom workspace alert ringtone uploaded locally (<= 512 KiB) and synced via P2P CRDT. */
export interface CustomRingtoneEntry {
  id: string;
  name: string;
  asset: string;
  mime: string;
  size: number;
  durationSec?: number;
  addedAt: number;
}

export type CalendarEntryKind = 'event' | 'reminder';
export type CalendarRepeatUnit = 'none' | 'day' | 'week' | 'month' | 'year';
export type CalendarAlertStyle = 'notification' | 'fullscreen_short' | 'fullscreen_long';

export interface CalendarAttachment {
  id: string;
  name: string;
  asset: string;
  mime: string;
  size: number;
}

/** Offline calendar event or reminder stored locally and synced over encrypted P2P. */
export interface CalendarEventEntry {
  id: string;
  kind: CalendarEntryKind;
  title: string;
  icon?: string;
  color: string;
  allDay: boolean;
  startDate: string;
  startTime?: string;
  endDate: string;
  endTime?: string;
  timezone?: string;
  location?: string;
  videoUrl?: string;
  alertMinutes: number | null;
  repeatUnit: CalendarRepeatUnit;
  repeatInterval: number;
  alertStyle: CalendarAlertStyle;
  ringtoneId: string;
  notes?: string;
  linkedPageId?: string | null;
  participants?: string[];
  attachments?: CalendarAttachment[];
  completed?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface GraphSettings {
  showSections: boolean;
  showLinks: boolean;
  showLabels: boolean;
  orphansOnly: boolean;
  physicsEnabled: boolean;
  linkDistance: number;
  repelStrength: number;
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
  /** App zoom factor (0.6–2.0, step 0.1), applied to the whole window. */
  zoomFactor?: number;
  profileName: string;
  workspaceName: string;
  workspaceIcon: string;
  landingPageId: string | null;
  sidebarTabs: string[];
  /** Show password-locked sections in the sidebar (defaults to true when unset). */
  sidebarShowLocked?: boolean;
  /** Start with all sidebar sections collapsed when AL-Dafter opens (defaults to false). */
  sidebarSectionsCollapsedOnStartup?: boolean;
  sidebarGroups: SidebarGroup[];
  customEmoji: CustomEmojiEntry[];
  coverAlbum: CoverAlbumEntry[];
  customRingtones?: CustomRingtoneEntry[];
  defaultRingtoneId?: string;
  calendarEvents?: CalendarEventEntry[];
  notificationsEnabled: boolean;
  /** A→Z Inbox feed: local notices persisted for the sidebar Inbox popover. */
  inboxItems?: InboxItem[];
  home?: HomeSettings;
  /** Persisted Graph View preferences (display toggles & physics parameters). */
  graphSettings?: GraphSettings;
  /** Desktop-only: closing the window hides to the system tray so P2P sync stays live (defaults to true). */
  keepInBackground?: boolean;
  /** Desktop-only: launch AL-Dafter automatically when the OS starts. */
  launchAtLogin?: boolean;
  /** Local-only toggle to pause or resume external stdio MCP access without changing client configs (defaults to true). */
  mcpEnabled?: boolean;
  p2pRoomId?: string;
  p2pEncryptionKey?: string;
  /** Local-device custom signaling WebSocket URLs (never stored in pairing codes). */
  p2pSignalingUrls?: string[];
  /** Local-device custom STUN/TURN servers for restrictive NATs (never stored in pairing codes). */
  p2pIceServers?: P2PIceServerConfig[];
}

export interface WorkspaceAsset {
  id: string;
  mime: string;
  size: number;
  chunks: string[];
}

export interface SyncedWorkspaceSettings {
  workspaceName?: string;
  workspaceIcon?: string;
  profileName?: string;
  profileAvatar?: string;
  landingPageId?: string | null;
  sidebarGroups?: SidebarGroup[];
  sidebarTabs?: string[];
  sidebarSectionsCollapsedOnStartup?: boolean;
  defaultRingtoneId?: string;
}

export interface WorkspaceSnapshot {
  pages: PageRecord[];
  blocks: BlockRecord[];
  databases: DatabaseRecord[];
  databaseRows: DatabaseRowRecord[];
  comments: PageComment[];
  assets?: WorkspaceAsset[];
  home?: HomeSettings;
  /** Persisted Graph View preferences (display toggles & physics parameters). */
  graphSettings?: GraphSettings;
  customEmoji?: CustomEmojiEntry[];
  coverAlbum?: CoverAlbumEntry[];
  customRingtones?: CustomRingtoneEntry[];
  calendarEvents?: CalendarEventEntry[];
  workspaceSettings?: SyncedWorkspaceSettings;
}

export interface P2PIceServerConfig {
  urls: string;
  username?: string;
  credential?: string;
}

export interface P2PRoomCredentials {
  roomId: string;
  encryptionKey: string;
  /** Optional local-device signaling WebSocket URLs (defaults to public signaling). */
  signalingUrls?: string[];
  /** Optional local-device STUN/TURN ICE server configuration. */
  iceServers?: P2PIceServerConfig[];
}

export type P2PSyncState = 'offline' | 'waiting' | 'syncing' | 'synced' | 'error';

export type P2PDeviceKind = 'desktop' | 'mobile' | 'web' | 'unknown';

export interface P2PPeerDevice {
  peerId: string;
  kind: P2PDeviceKind;
  platform: string;
}

export interface P2PSyncStatus {
  state: P2PSyncState;
  peers: number;
  lastSyncedAt: number | null;
  message: string | null;
  peerDevices?: P2PPeerDevice[];
}

export interface BackupResult {
  path: string;
  createdAt: number;
}

export interface BackupEntry {
  id: string;
  label: string;
  path: string;
  createdAt: number;
  size: number;
  kind: 'sqlite' | 'indexeddb';
  pageCount?: number;
  blockCount?: number;
}

export interface AssetSummary {
  id: string;
  mime: string;
  size: number;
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
