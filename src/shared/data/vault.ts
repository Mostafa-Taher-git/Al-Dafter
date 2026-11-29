import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { htmlToPlainText, normalizeSearch, sanitizeContent } from '../content.js';
import type {
  BlockKind,
  BlockMoveOptions,
  BlockRecord,
  CellValue,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseDetail,
  DatabaseRecord,
  DatabaseRowRecord,
  DatabaseViewType,
  NewBlockInput,
  PageComment,
  PageDetail,
  PagePatch,
  PageRecord,
  SearchResult,
  SyncDevice,
  SyncMode,
  PairSyncDeviceResult,
  VaultStatus,
} from '../types.js';
import { getDataDir, getDatabasePath } from './paths.js';
import { seedReferenceWorkspace } from './seed.js';

export const SCHEMA_VERSION = 6;
const BLOCK_KINDS = new Set<BlockKind>([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'table',
  'image', 'audio', 'embed', 'toc', 'equation', 'whiteboard', 'bulleted', 'numbered',
  'checklist', 'quote', 'callout', 'code', 'divider', 'video', 'bookmark', 'file', 'columnList',
]);
const DATABASE_VIEW_TYPES = new Set<DatabaseViewType>(['table', 'board', 'gallery', 'list', 'calendar']);
const DATABASE_COLUMN_TYPES = new Set<DatabaseColumnType>([
  'text', 'status', 'date', 'number', 'checkbox', 'select', 'multiSelect', 'person', 'phone', 'url', 'email',
  'filesMedia', 'relation', 'rollup', 'formula', 'button', 'id', 'place', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
]);

export interface DatabaseRowAppearance {
  cover?: string | null;
  icon?: string | null;
}

export class VaultError extends Error {
  constructor(
    public readonly code: 'not_found' | 'validation' | 'conflict',
    message: string,
  ) {
    super(message);
    this.name = 'VaultError';
  }
}

interface PageRow {
  id: string;
  title: string;
  title_search: string;
  icon: string;
  cover: string | null;
  cover_position: string | null;
  parent_id: string | null;
  position: number;
  favorite: number;
  font_style: string;
  small_text: number;
  full_width: number;
  locked: number;
  revision: number;
  created_at: number;
  updated_at: number;
  trashed_at: number | null;
  hidden_in_tree: number;
}

interface BlockRow {
  id: string;
  page_id: string;
  kind: BlockKind;
  content: string;
  content_text: string;
  content_search: string;
  checked: number;
  data_json: string;
  position: number;
  revision: number;
  created_at: number;
  updated_at: number;
}

interface DatabaseRow {
  id: string;
  name: string;
  description: string;
  icon: string;
  page_id: string | null;
  view_type: DatabaseViewType;
  view_config_json: string;
  position: number;
  columns_json: string;
  created_at: number;
  updated_at: number;
}

interface DataRow {
  id: string;
  database_id: string;
  page_id: string | null;
  cells_json: string;
  cover: string | null;
  icon: string | null;
  position: number;
  revision: number;
  created_at: number;
  updated_at: number;
}

interface CommentRow {
  id: string;
  page_id: string;
  parent_id: string | null;
  content: string;
  resolved: number;
  created_at: number;
  updated_at: number;
}

interface SyncDeviceRow {
  id: string;
  name: string;
  platform: string;
  token_hash: string;
  mode: SyncMode;
  page_ids_json: string;
  created_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

function mapPage(row: PageRow): PageRecord {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    cover: row.cover,
    coverPosition: row.cover_position,
    parentId: row.parent_id,
    position: row.position,
    favorite: row.favorite === 1,
    fontStyle: row.font_style === 'serif' || row.font_style === 'mono' ? row.font_style : 'default',
    smallText: row.small_text === 1,
    fullWidth: row.full_width === 1,
    locked: row.locked === 1,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at,
    hiddenInTree: row.hidden_in_tree === 1,
  };
}

function mapBlock(row: BlockRow): BlockRecord {
  return {
    id: row.id,
    pageId: row.page_id,
    kind: row.kind,
    content: row.content,
    checked: row.checked === 1,
    data: normalizeBlockData(row.kind, jsonObject(row.data_json), false),
    position: row.position,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDatabase(row: DatabaseRow): DatabaseRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    pageId: row.page_id,
    viewType: row.view_type,
    viewConfig: JSON.parse(row.view_config_json) as Record<string, unknown>,
    position: row.position,
    columns: normalizeDatabaseColumns(JSON.parse(row.columns_json), false),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDataRow(row: DataRow): DatabaseRowRecord {
  return {
    id: row.id,
    databaseId: row.database_id,
    pageId: row.page_id,
    cells: JSON.parse(row.cells_json) as Record<string, CellValue>,
    cover: row.cover,
    icon: row.icon,
    position: row.position,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapComment(row: CommentRow): PageComment {
  return {
    id: row.id,
    pageId: row.page_id,
    parentId: row.parent_id,
    content: row.content,
    resolved: row.resolved === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSyncDevice(row: SyncDeviceRow): SyncDevice {
  let pageIds: unknown = [];
  try {
    pageIds = JSON.parse(row.page_ids_json);
  } catch {
    pageIds = [];
  }
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    mode: row.mode,
    pageIds: Array.isArray(pageIds) ? pageIds.filter((id): id is string => typeof id === 'string') : [],
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
  };
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function jsonObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function normalizeBlockData(kind: BlockKind, value: unknown, strict = true): Record<string, unknown> {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const result: Record<string, unknown> = {};
  if (typeof source.color === 'string' && /^[a-z]{1,20}$/.test(source.color)) result.color = source.color;
  if (Number.isInteger(source.indent) && Number(source.indent) >= 0 && Number(source.indent) <= 5) result.indent = Number(source.indent);
  if (typeof source.columnListId === 'string' && source.columnListId) result.columnListId = source.columnListId.slice(0, 200);
  if (typeof source.columnId === 'string' && source.columnId) result.columnId = source.columnId.slice(0, 200);
  if (kind === 'columnList' || source.columns !== undefined) {
    if (source.columns !== undefined && !Array.isArray(source.columns)) {
      if (strict) throw new VaultError('validation', 'Column list columns must be an array.');
    } else {
      const sourceColumns = source.columns ?? [
        { id: 'column-1', width: 50 },
        { id: 'column-2', width: 50 },
      ];
      const columns: Array<{ id: string; width: number }> = [];
      for (const item of sourceColumns.slice(0, 5)) {
        if (!item || typeof item !== 'object' || Array.isArray(item) || typeof (item as { id?: unknown }).id !== 'string' || !(item as { id: string }).id) {
          if (strict) throw new VaultError('validation', 'Column shape is invalid.');
          continue;
        }
        const column = item as { id: string; width?: unknown };
        const fallbackWidth = 100 / Math.max(1, sourceColumns.length);
        columns.push({
          id: column.id.slice(0, 200),
          width: typeof column.width === 'number' && Number.isFinite(column.width)
            ? Math.max(5, Math.min(95, column.width))
            : fallbackWidth,
        });
      }
      result.columns = columns.length > 0 ? columns : [
        { id: 'column-1', width: 50 },
        { id: 'column-2', width: 50 },
      ];
    }
  }
  if (kind.startsWith('toggle') && typeof source.collapsed === 'boolean') result.collapsed = source.collapsed;
  if (typeof source.language === 'string') result.language = source.language.slice(0, 40);
  if (typeof source.wrap === 'boolean') result.wrap = source.wrap;
  if (kind === 'callout' && typeof source.icon === 'string') result.icon = source.icon.slice(0, 20);
  if (kind === 'image' && (source.align === 'left' || source.align === 'center' || source.align === 'right')) result.align = source.align;
  if (kind === 'image' && typeof source.width === 'number' && Number.isFinite(source.width)) result.width = Math.max(25, Math.min(100, source.width));
  if (source.elements !== undefined || kind === 'whiteboard') {
    if (source.elements !== undefined && !Array.isArray(source.elements)) {
      if (strict) throw new VaultError('validation', 'Whiteboard elements must be an array.');
    } else {
      const elements: Array<Record<string, unknown>> = [];
      for (const item of (source.elements ?? []).slice(0, 5000)) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          if (strict) throw new VaultError('validation', 'Each whiteboard element must be an object.');
          continue;
        }
        const element = item as Record<string, unknown>;
        const type = element.type;
        const validType = type === 'pen' || type === 'rect' || type === 'ellipse' || type === 'arrow' || type === 'text' || type === 'sticky';
        const validNumbers = [element.x, element.y, element.width, element.height].every((number) => typeof number === 'number' && Number.isFinite(number));
        if (!validType || !validNumbers || typeof element.id !== 'string' || !element.id) {
          if (strict) throw new VaultError('validation', 'Whiteboard element shape is invalid.');
          continue;
        }
        const points = Array.isArray(element.points)
          ? element.points.slice(0, 2000).filter((point): point is { x: number; y: number } => Boolean(point && typeof point === 'object' && Number.isFinite((point as { x?: unknown }).x) && Number.isFinite((point as { y?: unknown }).y)))
          : undefined;
        elements.push({
          id: element.id.slice(0, 200), type,
          x: Math.max(-100_000, Math.min(100_000, Number(element.x))),
          y: Math.max(-100_000, Math.min(100_000, Number(element.y))),
          width: Math.max(0, Math.min(12_000, Number(element.width))),
          height: Math.max(0, Math.min(12_000, Number(element.height))),
          ...(points ? { points } : {}),
          ...(typeof element.text === 'string' ? { text: element.text.slice(0, 20_000) } : {}),
          ...(typeof element.color === 'string' && /^#[\da-f]{6}$/i.test(element.color) ? { color: element.color } : {}),
        });
      }
      result.elements = elements;
    }
  }
  if (source.rows !== undefined || kind === 'table') {
    if (source.rows !== undefined && !Array.isArray(source.rows)) {
      if (strict) throw new VaultError('validation', 'Table rows must be an array.');
    } else {
      const rows = (source.rows ?? []).slice(0, 100).map((row) => Array.isArray(row) ? row.slice(0, 50).map((cell) => String(cell ?? '').slice(0, 10_000)) : []);
      result.rows = rows.length > 0 ? rows : [['']];
    }
  }
  if (source.url !== undefined || source.caption !== undefined || ['image', 'audio', 'embed'].includes(kind)) {
    if (source.url !== undefined && typeof source.url !== 'string') { if (strict) throw new VaultError('validation', 'Media URL must be text.'); }
    if (source.caption !== undefined && typeof source.caption !== 'string') { if (strict) throw new VaultError('validation', 'Media caption must be text.'); }
    const isAudioPayload = typeof source.url === 'string' && source.url.startsWith('data:audio/');
    const maxUrlLength = kind === 'audio' || isAudioPayload ? 12 * 1024 * 1024 : kind === 'embed' ? 2048 : 4 * 1024 * 1024;
    result.url = typeof source.url === 'string' ? source.url.slice(0, maxUrlLength) : '';
    result.caption = typeof source.caption === 'string' ? source.caption.slice(0, 2000) : '';
  }
  if (source.expression !== undefined || kind === 'equation') {
    if (source.expression !== undefined && typeof source.expression !== 'string') { if (strict) throw new VaultError('validation', 'Equation must be text.'); }
    result.expression = typeof source.expression === 'string' ? source.expression.slice(0, 2000) : '';
  }
  return result;
}

function defaultColumnWidth(type: DatabaseColumnType): number {
  if (type === 'checkbox') return 80;
  if (type === 'date' || type === 'createdTime' || type === 'lastEditedTime') return 160;
  if (type === 'status' || type === 'select' || type === 'multiSelect') return 200;
  if (type === 'number') return 120;
  return 280;
}

function normalizeDatabaseColumns(value: unknown, strict = true): DatabaseColumn[] {
  if (!Array.isArray(value)) {
    if (strict) throw new VaultError('validation', 'Database columns must be an array.');
    return [];
  }
  if (strict && value.length > 50) throw new VaultError('validation', 'Add no more than 50 database properties.');
  const columns: DatabaseColumn[] = [];
  const ids = new Set<string>();
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      if (strict) throw new VaultError('validation', 'Database column shape is invalid.');
      continue;
    }
    const column = item as Partial<DatabaseColumn>;
    if (typeof column.id !== 'string' || !column.id || typeof column.name !== 'string' || !column.name || !column.type || !DATABASE_COLUMN_TYPES.has(column.type)) {
      if (strict) throw new VaultError('validation', 'Database column id, name, and type are required.');
      continue;
    }
    if (ids.has(column.id)) {
      if (strict) throw new VaultError('validation', 'Database column ids must be unique.');
      continue;
    }
    ids.add(column.id);
    const options = Array.isArray(column.options)
      ? column.options.filter((option): option is string => typeof option === 'string' && Boolean(option.trim())).map((option) => option.trim().slice(0, 100)).slice(0, 50)
      : undefined;
    columns.push({
      id: column.id.slice(0, 200),
      name: column.name.trim().slice(0, 200),
      type: column.type,
      ...(options ? { options } : {}),
      width: typeof column.width === 'number' && Number.isFinite(column.width)
        ? Math.max(80, Math.min(600, column.width))
        : defaultColumnWidth(column.type),
    });
  }
  return columns;
}

function normalizeDatabaseCells(columns: DatabaseColumn[], value: Record<string, CellValue>): Record<string, CellValue> {
  const cells: Record<string, CellValue> = {};
  for (const column of columns) {
    const cell = value[column.id];
    if (cell !== undefined) cells[column.id] = cell;
  }
  return cells;
}

function reconcileDatabaseOptions(columns: DatabaseColumn[], value: Record<string, CellValue>): Record<string, CellValue> {
  const cells = normalizeDatabaseCells(columns, value);
  for (const column of columns) {
    const cell = cells[column.id];
    if ((column.type === 'status' || column.type === 'select') && typeof cell === 'string' && column.options && !column.options.includes(cell)) {
      cells[column.id] = '';
    } else if (column.type === 'multiSelect' && typeof cell === 'string' && column.options) {
      cells[column.id] = cell.split(',').map((item) => item.trim()).filter((item) => item && column.options?.includes(item)).join(',');
    }
  }
  return cells;
}

function rowTitle(columns: DatabaseColumn[], cells: Record<string, CellValue>): string {
  const column = columns.find((item) => item.id === 'title') ?? columns[0];
  return String((column ? cells[column.id] : undefined) ?? 'Untitled').slice(0, 500);
}

function normalizeViewConfig(viewType: DatabaseViewType, value: Record<string, unknown>): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new VaultError('validation', 'Database view configuration must be an object.');
  }
  const config = { ...value };
  if (viewType === 'board') {
    const columns = config.boardColumns;
    if (columns !== undefined && (!Array.isArray(columns) || columns.some((column) => typeof column !== 'string' || !column.trim()))) {
      throw new VaultError('validation', 'boardColumns must be an array of non-empty strings.');
    }
    config.groupBy = 'status';
    config.boardColumns = Array.isArray(columns) ? columns.map((column) => String(column).trim()).slice(0, 50) : ['Not started', 'In progress', 'Done'];
  }
  if (viewType === 'gallery') {
    if (config.cover !== undefined && typeof config.cover !== 'string') {
      throw new VaultError('validation', 'Gallery cover must be a string.');
    }
    config.cover = typeof config.cover === 'string' ? config.cover : 'cover';
  }
  if (viewType === 'calendar') {
    if (config.dateColumnId !== undefined && typeof config.dateColumnId !== 'string') {
      throw new VaultError('validation', 'Calendar dateColumnId must be text.');
    }
    config.showWeekends = config.showWeekends === undefined ? true : Boolean(config.showWeekends);
    if (config.peekMode !== undefined && !['side', 'center', 'full'].includes(String(config.peekMode))) {
      throw new VaultError('validation', 'Calendar peekMode is invalid.');
    }
  }
  return config;
}

function commentContent(value: string): string {
  const content = value.trim();
  if (!content) throw new VaultError('validation', 'A comment cannot be empty.');
  if (content.length > 10_000) throw new VaultError('validation', 'A comment must be 10,000 characters or fewer.');
  return content;
}

function syncTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function syncDeviceName(value: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new VaultError('validation', 'A device name is required.');
  const name = value.trim();
  if (name.length > 100) throw new VaultError('validation', 'A device name must be 100 characters or fewer.');
  return name;
}

function syncPageIds(value: string[]): string[] {
  if (!Array.isArray(value) || value.length > 1_000 || value.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new VaultError('validation', 'pageIds must be an array of non-empty page IDs.');
  }
  return [...new Set(value.map((id) => id.trim()))];
}

function asRow<T>(value: unknown): T {
  return value as T;
}

export class Vault {
  private readonly db: DatabaseSync;
  private readonly dataDir: string;
  private readonly databasePath: string;
  private closed = false;

  private constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.databasePath = getDatabasePath(dataDir);
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(this.databasePath);
    this.db.exec('PRAGMA foreign_keys = ON');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA synchronous = NORMAL');
    try {
      this.migrate();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  static open(dataDir = getDataDir()): Vault {
    return new Vault(dataDir);
  }

  get path(): string {
    return this.databasePath;
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private migrate(): void {
    const version = asRow<{ user_version: number }>(this.db.prepare('PRAGMA user_version').get());
    if (version.user_version === SCHEMA_VERSION) return;
    if (version.user_version > SCHEMA_VERSION) {
      throw new VaultError('validation', `This vault uses schema v${version.user_version}; AL-Dafter supports v${SCHEMA_VERSION}.`);
    }

    const migration = this.transaction(() => {
      const currentVersion = asRow<{ user_version: number }>(this.db.prepare('PRAGMA user_version').get()).user_version;
      if (currentVersion === SCHEMA_VERSION) return { fresh: false };
      if (currentVersion > SCHEMA_VERSION) {
        throw new VaultError('validation', `This vault uses schema v${currentVersion}; AL-Dafter supports v${SCHEMA_VERSION}.`);
      }

      this.db.exec(`
        CREATE TABLE IF NOT EXISTS pages (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          title_search TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT 'file-text',
          cover TEXT,
          cover_position TEXT,
          parent_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
          position INTEGER NOT NULL,
          favorite INTEGER NOT NULL DEFAULT 0,
          font_style TEXT NOT NULL DEFAULT 'default',
          small_text INTEGER NOT NULL DEFAULT 0,
          full_width INTEGER NOT NULL DEFAULT 0,
          locked INTEGER NOT NULL DEFAULT 0,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          trashed_at INTEGER,
          hidden_in_tree INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_pages_parent ON pages(parent_id, position);
        CREATE INDEX IF NOT EXISTS idx_pages_trash ON pages(trashed_at);

        CREATE TABLE IF NOT EXISTS blocks (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
          kind TEXT NOT NULL,
          content TEXT NOT NULL DEFAULT '',
          content_text TEXT NOT NULL DEFAULT '',
          content_search TEXT NOT NULL DEFAULT '',
          checked INTEGER NOT NULL DEFAULT 0,
          data_json TEXT NOT NULL DEFAULT '{}',
          position INTEGER NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_blocks_page ON blocks(page_id, position);

        CREATE TABLE IF NOT EXISTS databases (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          icon TEXT NOT NULL DEFAULT 'table-2',
          page_id TEXT,
          view_type TEXT NOT NULL DEFAULT 'table',
          view_config_json TEXT NOT NULL DEFAULT '{}',
          position INTEGER NOT NULL,
          columns_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS database_rows (
          id TEXT PRIMARY KEY,
          database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
          page_id TEXT REFERENCES pages(id) ON DELETE SET NULL,
          cells_json TEXT NOT NULL,
          cover TEXT,
          icon TEXT,
          position INTEGER NOT NULL,
          revision INTEGER NOT NULL DEFAULT 1,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_database_rows_order ON database_rows(database_id, position);

        CREATE TABLE IF NOT EXISTS comments (
          id TEXT PRIMARY KEY,
          page_id TEXT NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
          parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
          content TEXT NOT NULL,
          resolved INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_comments_page ON comments(page_id, created_at);

        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          platform TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          mode TEXT NOT NULL DEFAULT 'full' CHECK (mode IN ('full', 'selected')),
          page_ids_json TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          revoked_at INTEGER
        );
      `);

      this.addColumnIfMissing('pages', 'cover', 'TEXT');
      this.addColumnIfMissing('pages', 'cover_position', 'TEXT');
      this.addColumnIfMissing('pages', 'hidden_in_tree', 'INTEGER NOT NULL DEFAULT 0');
      this.addColumnIfMissing('pages', 'font_style', "TEXT NOT NULL DEFAULT 'default'");
      this.addColumnIfMissing('pages', 'small_text', 'INTEGER NOT NULL DEFAULT 0');
      this.addColumnIfMissing('pages', 'full_width', 'INTEGER NOT NULL DEFAULT 0');
      this.addColumnIfMissing('pages', 'locked', 'INTEGER NOT NULL DEFAULT 0');
      this.addColumnIfMissing('databases', 'page_id', 'TEXT');
      this.addColumnIfMissing('databases', 'view_type', "TEXT NOT NULL DEFAULT 'table'");
      this.addColumnIfMissing('databases', 'view_config_json', "TEXT NOT NULL DEFAULT '{}'");
      this.addColumnIfMissing('database_rows', 'cover', 'TEXT');
      this.addColumnIfMissing('database_rows', 'icon', 'TEXT');
      this.addColumnIfMissing('database_rows', 'page_id', 'TEXT');
      this.addColumnIfMissing('blocks', 'data_json', "TEXT NOT NULL DEFAULT '{}'");
      this.addColumnIfMissing('comments', 'parent_id', 'TEXT REFERENCES comments(id) ON DELETE CASCADE');
      this.addColumnIfMissing('comments', 'resolved', 'INTEGER NOT NULL DEFAULT 0');
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_databases_page ON databases(page_id)');
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_database_rows_page ON database_rows(page_id)');
      this.backfillRowPages();
      this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      return { fresh: currentVersion === 0 };
    });

    const count = asRow<{ count: number }>(this.db.prepare('SELECT COUNT(*) AS count FROM pages').get());
    if (migration.fresh && count.count === 0) seedReferenceWorkspace(this);
  }

  private addColumnIfMissing(
    table: 'pages' | 'databases' | 'database_rows' | 'blocks' | 'comments',
    column: string,
    definition: string,
  ): void {
    const columns = this.db.prepare(`PRAGMA table_info(${table})`).all();
    if (columns.some((item) => asRow<{ name: string }>(item).name === column)) return;
    this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  private backfillRowPages(): void {
    const rows = this.db.prepare(`
      SELECT dr.*, d.page_id AS database_page_id, d.columns_json AS database_columns_json
      FROM database_rows dr JOIN databases d ON d.id = dr.database_id
      WHERE dr.page_id IS NULL
    `).all();
    for (const value of rows) {
      const row = asRow<DataRow & { database_page_id: string | null; database_columns_json: string }>(value);
      const cells = JSON.parse(row.cells_json) as Record<string, CellValue>;
      const columns = JSON.parse(row.database_columns_json) as DatabaseColumn[];
      const title = rowTitle(columns, cells);
      const page = this.createPageInside({
        title,
        icon: row.icon ?? '📄',
        cover: row.cover,
        parentId: row.database_page_id,
        hiddenInTree: true,
      });
      this.db.prepare('UPDATE database_rows SET page_id = ? WHERE id = ?').run(page.id, row.id);
    }
  }

  private pageRow(id: string, includeTrashed = false): PageRow {
    const row = this.db.prepare(
      `SELECT * FROM pages WHERE id = ? ${includeTrashed ? '' : 'AND trashed_at IS NULL'}`,
    ).get(id);
    if (!row) throw new VaultError('not_found', `Page ${id} was not found.`);
    return asRow<PageRow>(row);
  }

  listPages(includeTrashed = false): PageRecord[] {
    const rows = this.db.prepare(
      `SELECT * FROM pages ${includeTrashed ? '' : 'WHERE trashed_at IS NULL'}
       ORDER BY position, title COLLATE NOCASE, created_at`,
    ).all();
    return rows.map((row) => mapPage(asRow<PageRow>(row)));
  }

  getPage(id: string): PageDetail {
    const page = mapPage(this.pageRow(id));
    const blocks = this.listBlocks(id);
    const children = this.db.prepare(
      'SELECT * FROM pages WHERE parent_id = ? AND trashed_at IS NULL AND hidden_in_tree = 0 ORDER BY position, title COLLATE NOCASE',
    ).all(id).map((row) => mapPage(asRow<PageRow>(row)));
    return { page, blocks, children };
  }

  private createPageInside(input: {
    title: string;
    icon?: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
    hiddenInTree?: boolean;
  }): PageRecord {
    const title = input.title.trim() || 'Untitled';
    if (title.length > 500) throw new VaultError('validation', 'Page title must be 500 characters or fewer.');
    const now = Date.now();
    const id = randomUUID();
    const icon = input.icon === undefined ? 'file-text' : input.icon.trim();
    const cover = optionalText(input.cover);
    const coverPosition = optionalText(input.coverPosition);
    if (input.parentId) this.pageRow(input.parentId);
    const position = asRow<{ next: number }>(this.db.prepare(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM pages WHERE parent_id IS ? AND trashed_at IS NULL',
    ).get(input.parentId ?? null)).next;
    this.db.prepare(
      `INSERT INTO pages
       (id, title, title_search, icon, cover, cover_position, parent_id, position, favorite, revision, created_at, updated_at, trashed_at, hidden_in_tree)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, NULL, ?)`,
    ).run(id, title, normalizeSearch(title), icon, cover, coverPosition, input.parentId ?? null, position, now, now, input.hiddenInTree ? 1 : 0);
    return mapPage(this.pageRow(id));
  }

  createPage(input: {
    title: string;
    icon?: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
  }): PageDetail {
    const page = this.transaction(() => this.createPageInside(input));
    return { page, blocks: [], children: [] };
  }

  updatePage(id: string, patch: PagePatch): PageRecord {
    return this.transaction(() => {
      const current = this.pageRow(id);
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This page changed in another window. Reload it before saving.');
      }
      const title = patch.title === undefined ? current.title : patch.title.trim() || 'Untitled';
      if (title.length > 500) throw new VaultError('validation', 'Page title must be 500 characters or fewer.');
      const icon = patch.icon === undefined ? current.icon : patch.icon.trim();
      const cover = patch.cover === undefined ? current.cover : optionalText(patch.cover);
      const coverPosition = patch.coverPosition === undefined ? current.cover_position : optionalText(patch.coverPosition);
      const favorite = patch.favorite ?? current.favorite;
      const fontStyle = patch.fontStyle ?? current.font_style;
      if (!['default', 'serif', 'mono'].includes(fontStyle)) throw new VaultError('validation', 'Unsupported page font style.');
      const smallText = patch.smallText ?? (current.small_text === 1);
      const fullWidth = patch.fullWidth ?? (current.full_width === 1);
      const locked = patch.locked ?? (current.locked === 1);
      const now = Date.now();
      const sql = patch.expectedRevision === undefined
        ? 'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, cover_position = ?, favorite = ?, font_style = ?, small_text = ?, full_width = ?, locked = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
        : 'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, cover_position = ?, favorite = ?, font_style = ?, small_text = ?, full_width = ?, locked = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?';
      const params = patch.expectedRevision === undefined
        ? [title, normalizeSearch(title), icon, cover, coverPosition, favorite ? 1 : 0, fontStyle, smallText ? 1 : 0, fullWidth ? 1 : 0, locked ? 1 : 0, now, id]
        : [title, normalizeSearch(title), icon, cover, coverPosition, favorite ? 1 : 0, fontStyle, smallText ? 1 : 0, fullWidth ? 1 : 0, locked ? 1 : 0, now, id, patch.expectedRevision];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This page changed in another window. Reload it before saving.');
      const linked = asRow<(DataRow & { database_columns_json: string }) | undefined>(this.db.prepare(`
        SELECT dr.*, d.columns_json AS database_columns_json
        FROM database_rows dr JOIN databases d ON d.id = dr.database_id
        WHERE dr.page_id = ?
      `).get(id));
      if (linked) {
        const cells = JSON.parse(linked.cells_json) as Record<string, CellValue>;
        const columns = JSON.parse(linked.database_columns_json) as DatabaseColumn[];
        const column = columns.find((item) => item.id === 'title') ?? columns[0];
        if (column) cells[column.id] = title;
        this.db.prepare(
          'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(JSON.stringify(cells), cover, icon, now, linked.id);
      }
      return mapPage(this.pageRow(id));
    });
  }

  movePage(id: string, parentId: string | null): PageRecord {
    return this.transaction(() => {
      this.pageRow(id);
      if (parentId) {
        const parent = this.pageRow(parentId);
        if (parent.id === id) throw new VaultError('validation', 'A page cannot contain itself.');
        let cursor: string | null = parent.id;
        const seen = new Set<string>();
        while (cursor) {
          if (cursor === id) throw new VaultError('validation', 'Moving the page here would create a cycle.');
          if (seen.has(cursor)) throw new VaultError('validation', 'The page tree contains a cycle.');
          seen.add(cursor);
          cursor = this.pageRow(cursor).parent_id;
        }
      }
      const now = Date.now();
      const position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM pages WHERE parent_id IS ? AND trashed_at IS NULL',
      ).get(parentId)).next;
      this.db.prepare(
        'UPDATE pages SET parent_id = ?, position = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
      ).run(parentId, position, now, id);
      return mapPage(this.pageRow(id));
    });
  }

  trashPage(id: string): void {
    this.pageRow(id);
    const now = Date.now();
    this.transaction(() => {
      const linked = this.db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?1
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
        )
        SELECT 1 FROM database_rows WHERE page_id IN (SELECT id FROM subtree) LIMIT 1
      `).get(id);
      if (linked) throw new VaultError('validation', 'Delete or move database rows before trashing this page tree.');
      this.db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?1
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
        )
        UPDATE pages
        SET trashed_at = ?2, revision = revision + 1, updated_at = ?3
        WHERE id IN (SELECT id FROM subtree) AND trashed_at IS NULL
      `).run(id, now, now);
    });
  }

  restorePage(id: string): PageRecord {
    const page = this.pageRow(id, true);
    if (page.trashed_at === null) throw new VaultError('validation', 'This page is not in Trash.');
    this.transaction(() => {
      this.db.prepare(`
        WITH RECURSIVE subtree(id) AS (
          SELECT ?1
          UNION ALL
          SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
        )
        UPDATE pages
        SET trashed_at = NULL, revision = revision + 1, updated_at = ?2
        WHERE id IN (SELECT id FROM subtree) AND trashed_at = ?3
      `).run(id, Date.now(), page.trashed_at);
    });
    return mapPage(this.pageRow(id));
  }

  listBlocks(pageId: string): BlockRecord[] {
    this.pageRow(pageId);
    return this.db.prepare('SELECT * FROM blocks WHERE page_id = ? ORDER BY position, created_at')
      .all(pageId).map((row) => mapBlock(asRow<BlockRow>(row)));
  }

  insertBlocks(pageId: string, inputs: NewBlockInput[]): BlockRecord[] {
    if (inputs.length > 200) throw new VaultError('validation', 'Add no more than 200 blocks at once.');
    return this.transaction(() => {
      this.pageRow(pageId);
      return inputs.map((input) => this.insertBlockInside(pageId, input));
    });
  }

  private insertBlockInside(pageId: string, input: NewBlockInput): BlockRecord {
    if (!BLOCK_KINDS.has(input.kind)) throw new VaultError('validation', `Unsupported block kind: ${input.kind}`);
    let position: number;
    if (input.afterId) {
      const after = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ? AND page_id = ?')
        .get(input.afterId, pageId));
      if (!after) throw new VaultError('not_found', 'The block to insert after was not found.');
      position = after.position + 1;
      this.db.prepare('UPDATE blocks SET position = position + 1 WHERE page_id = ? AND position >= ?')
        .run(pageId, position);
    } else {
      position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM blocks WHERE page_id = ?',
      ).get(pageId)).next;
    }
    const id = randomUUID();
    const now = Date.now();
    const content = sanitizeContent(input.content ?? '');
    const text = htmlToPlainText(content);
    if (input.data !== undefined && (!input.data || typeof input.data !== 'object' || Array.isArray(input.data))) {
      throw new VaultError('validation', 'Block data must be an object.');
    }
    const data = normalizeBlockData(input.kind, input.data ?? {});
    this.db.prepare(
      `INSERT INTO blocks
       (id, page_id, kind, content, content_text, content_search, checked, data_json, position, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, pageId, input.kind, content, text, normalizeSearch(text), input.checked ? 1 : 0, JSON.stringify(data), position, now, now);
    this.touchPage(pageId, now);
    return mapBlock(asRow<BlockRow>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id)));
  }

  getBlock(id: string): BlockRecord {
    const row = this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Block ${id} was not found.`);
    return mapBlock(asRow<BlockRow>(row));
  }

  updateBlock(
    id: string,
    patch: { content?: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number },
  ): BlockRecord {
    return this.transaction(() => {
      const current = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Block ${id} was not found.`);
      const pageState = asRow<{ trashed_at: number | null } | undefined>(this.db.prepare('SELECT trashed_at FROM pages WHERE id = ?').get(current.page_id));
      if (!pageState || pageState.trashed_at !== null) throw new VaultError('validation', 'This block belongs to a page in Trash.');
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This block changed in another window. Reload the page before saving.');
      }
      const kind = patch.kind ?? current.kind;
      if (!BLOCK_KINDS.has(kind)) throw new VaultError('validation', `Unsupported block kind: ${kind}`);
      const content = sanitizeContent(patch.content ?? current.content);
      const text = htmlToPlainText(content);
      const checked = patch.checked ?? current.checked === 1;
      if (patch.data !== undefined && (!patch.data || typeof patch.data !== 'object' || Array.isArray(patch.data))) {
        throw new VaultError('validation', 'Block data must be an object.');
      }
      const dataJson = JSON.stringify(normalizeBlockData(kind, patch.data ?? jsonObject(current.data_json)));
      const now = Date.now();
      const sql = patch.expectedRevision === undefined
        ? 'UPDATE blocks SET content = ?, content_text = ?, content_search = ?, kind = ?, checked = ?, data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
        : 'UPDATE blocks SET content = ?, content_text = ?, content_search = ?, kind = ?, checked = ?, data_json = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?';
      const params = patch.expectedRevision === undefined
        ? [content, text, normalizeSearch(text), kind, checked ? 1 : 0, dataJson, now, id]
        : [content, text, normalizeSearch(text), kind, checked ? 1 : 0, dataJson, now, id, patch.expectedRevision];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This block changed in another window. Reload the page before saving.');
      this.touchPage(current.page_id, now);
      return mapBlock(asRow<BlockRow>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id)));
    });
  }

  moveBlock(id: string, afterId: string | null, options: BlockMoveOptions = {}): void {
    this.transaction(() => {
      const block = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!block) throw new VaultError('not_found', `Block ${id} was not found.`);
      if (options.expectedRevision !== undefined && options.expectedRevision !== block.revision) {
        throw new VaultError('conflict', 'This block changed in another window. Reload the page before saving.');
      }
      if (afterId === id || options.beforeId === id) return;
      const blocks = this.listBlocks(block.page_id);
      const moving = blocks.find((item) => item.id === id);
      if (!moving) throw new VaultError('not_found', `Block ${id} was not found.`);
      const remaining = blocks.filter((item) => item.id !== id);
      let insertIndex: number;
      if (options.beforeId) {
        const beforeIndex = remaining.findIndex((item) => item.id === options.beforeId);
        if (beforeIndex < 0) throw new VaultError('not_found', 'The target block was not found.');
        insertIndex = beforeIndex;
      } else {
        const index = afterId ? remaining.findIndex((item) => item.id === afterId) : remaining.length - 1;
        if (afterId && index < 0) throw new VaultError('not_found', 'The target block was not found.');
        insertIndex = index + 1;
      }
      remaining.splice(insertIndex, 0, moving);
      const now = Date.now();
      const dataJson = options.data === undefined ? null : JSON.stringify(normalizeBlockData(moving.kind, options.data));
      const revision = options.data === undefined ? moving.revision : moving.revision + 1;
      const statement = this.db.prepare('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?');
      remaining.forEach((item, position) => statement.run(position, now, item.id));
      if (dataJson !== null) {
        this.db.prepare('UPDATE blocks SET data_json = ?, revision = ?, updated_at = ? WHERE id = ?')
          .run(dataJson, revision, now, id);
      }
      this.touchPage(block.page_id, now);
    });
  }

  deleteBlock(id: string): void {
    this.transaction(() => {
      const block = asRow<BlockRow | undefined>(this.db.prepare('SELECT * FROM blocks WHERE id = ?').get(id));
      if (!block) throw new VaultError('not_found', `Block ${id} was not found.`);
      const now = Date.now();
      this.db.prepare('DELETE FROM blocks WHERE id = ?').run(id);
      const statement = this.db.prepare('UPDATE blocks SET position = ?, updated_at = ? WHERE id = ?');
      this.listBlocks(block.page_id).forEach((item, position) => statement.run(position, now, item.id));
      this.touchPage(block.page_id, now);
    });
  }

  private touchPage(pageId: string, now: number): void {
    this.db.prepare('UPDATE pages SET revision = revision + 1, updated_at = ? WHERE id = ?').run(now, pageId);
  }

  search(query: string, limit = 20, allowedPageIds?: Set<string> | null): SearchResult[] {
    const normalized = normalizeSearch(query);
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const scopeIds = allowedPageIds ? [...allowedPageIds] : null;
    if (scopeIds && scopeIds.length === 0) return [];
    const scopeSql = scopeIds ? `AND p.id IN (${scopeIds.map(() => '?').join(',')})` : '';
    const scopeParams = scopeIds ?? [];
    if (!normalized) {
      return this.db.prepare(
        `SELECT * FROM pages WHERE trashed_at IS NULL ${scopeSql} ORDER BY updated_at DESC LIMIT ?`,
      ).all(...scopeParams, safeLimit).map((row) => {
        const page = mapPage(asRow<PageRow>(row));
        return { page, snippet: page.title };
      });
    }
    const term = `%${normalized}%`;
    const rows = this.db.prepare(`
      SELECT p.*, (
        SELECT b.content_text FROM blocks b
        WHERE b.page_id = p.id AND b.content_search LIKE ?
        ORDER BY b.position LIMIT 1
      ) AS snippet
      FROM pages p
      WHERE p.trashed_at IS NULL ${scopeSql} AND (
        p.title_search LIKE ? OR EXISTS (
          SELECT 1 FROM blocks b WHERE b.page_id = p.id AND b.content_search LIKE ?
        )
      )
      ORDER BY p.updated_at DESC LIMIT ?
    `).all(term, ...scopeParams, term, term, safeLimit);
    return rows.map((row) => {
      const pageRow = asRow<PageRow & { snippet: string | null }>(row);
      return { page: mapPage(pageRow), snippet: pageRow.snippet || pageRow.title };
    });
  }

  listDatabases(): DatabaseRecord[] {
    return this.db.prepare('SELECT * FROM databases ORDER BY position, name COLLATE NOCASE')
      .all().map((row) => mapDatabase(asRow<DatabaseRow>(row)));
  }

  getDatabase(id: string): DatabaseDetail {
    const row = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Database ${id} was not found.`);
    const rows = this.db.prepare('SELECT * FROM database_rows WHERE database_id = ? ORDER BY position, created_at')
      .all(id).map((item) => mapDataRow(asRow<DataRow>(item)));
    return { database: mapDatabase(asRow<DatabaseRow>(row)), rows };
  }

  getDatabaseRow(id: string): DatabaseRowRecord {
    const row = this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Database row ${id} was not found.`);
    return mapDataRow(asRow<DataRow>(row));
  }

  createDatabase(input: {
    name: string;
    description?: string;
    icon?: string;
    pageId?: string | null;
    viewType?: DatabaseViewType;
    viewConfig?: Record<string, unknown>;
    columns?: DatabaseColumn[];
    rows?: Array<Record<string, CellValue>>;
  }): DatabaseRecord {
    if (input.rows !== undefined && !Array.isArray(input.rows)) {
      throw new VaultError('validation', 'Database rows must be an array.');
    }
    for (const cells of input.rows ?? []) {
      if (!cells || typeof cells !== 'object' || Array.isArray(cells)) {
        throw new VaultError('validation', 'Each database row must be an object.');
      }
    }
    const name = input.name.trim() || 'Untitled database';
    const columns = input.columns?.length ? normalizeDatabaseColumns(input.columns) : [
      { id: 'title', name: 'Title', type: 'text' as const },
      { id: 'status', name: 'Status', type: 'status' as const, options: ['Not started', 'In progress', 'Done'] },
      { id: 'date', name: 'Date', type: 'date' as const },
    ];
    const viewType = input.viewType ?? 'table';
    if (!DATABASE_VIEW_TYPES.has(viewType)) throw new VaultError('validation', `Unsupported database view: ${viewType}`);
    const viewConfig = normalizeViewConfig(viewType, input.viewConfig ?? {});
    const now = Date.now();
    const id = randomUUID();
    return this.transaction(() => {
      if (input.pageId) this.pageRow(input.pageId);
      const position = asRow<{ next: number }>(this.db.prepare(
        'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM databases',
      ).get()).next;
      this.db.prepare(
        `INSERT INTO databases
         (id, name, description, icon, page_id, view_type, view_config_json, position, columns_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id, name, input.description?.trim() ?? '', input.icon || 'table-2', input.pageId ?? null,
        viewType, JSON.stringify(viewConfig), position, JSON.stringify(columns), now, now,
      );
      for (const cells of input.rows ?? []) this.createDatabaseRowInside(id, cells);
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  setDatabaseView(id: string, viewType: DatabaseViewType, viewConfig: Record<string, unknown> = {}): DatabaseRecord {
    if (!DATABASE_VIEW_TYPES.has(viewType)) throw new VaultError('validation', `Unsupported database view: ${viewType}`);
    const config = normalizeViewConfig(viewType, viewConfig);
    return this.transaction(() => {
      const current = asRow<DatabaseRow | undefined>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database ${id} was not found.`);
      const now = Math.max(Date.now(), current.updated_at + 1);
      const changed = this.db.prepare(
        'UPDATE databases SET view_type = ?, view_config_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?',
      ).run(viewType, JSON.stringify(config), now, id, current.updated_at).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  updateDatabaseColumns(id: string, input: DatabaseColumn[], expectedUpdatedAt?: number): DatabaseRecord {
    return this.transaction(() => {
      const current = asRow<DatabaseRow | undefined>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database ${id} was not found.`);
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== current.updated_at) {
        throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      }
      const columns = normalizeDatabaseColumns(input);
      if (columns.length === 0) throw new VaultError('validation', 'A database needs at least one property.');
      const now = Math.max(Date.now(), current.updated_at + 1);
      const sql = expectedUpdatedAt === undefined
        ? 'UPDATE databases SET columns_json = ?, updated_at = ? WHERE id = ?'
        : 'UPDATE databases SET columns_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?';
      const params = expectedUpdatedAt === undefined
        ? [JSON.stringify(columns), now, id]
        : [JSON.stringify(columns), now, id, expectedUpdatedAt];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This database changed in another window. Reload it before saving.');
      const rows = this.db.prepare('SELECT id, cells_json FROM database_rows WHERE database_id = ?').all(id);
      const statement = this.db.prepare('UPDATE database_rows SET cells_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?');
      for (const value of rows) {
        const row = asRow<{ id: string; cells_json: string }>(value);
        const cells = reconcileDatabaseOptions(columns, jsonObject(row.cells_json) as Record<string, CellValue>);
        statement.run(JSON.stringify(cells), now, row.id);
      }
      return mapDatabase(asRow<DatabaseRow>(this.db.prepare('SELECT * FROM databases WHERE id = ?').get(id)));
    });
  }

  private createDatabaseRowInside(
    databaseId: string,
    cells: Record<string, CellValue> = {},
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    const databaseRow = this.db.prepare('SELECT * FROM databases WHERE id = ?').get(databaseId);
    if (!databaseRow) throw new VaultError('not_found', `Database ${databaseId} was not found.`);
    const database = mapDatabase(asRow<DatabaseRow>(databaseRow));
    const now = Date.now();
    const id = randomUUID();
    const position = asRow<{ next: number }>(this.db.prepare(
      'SELECT COALESCE(MAX(position), -1) + 1 AS next FROM database_rows WHERE database_id = ?',
    ).get(databaseId)).next;
    const title = rowTitle(database.columns, cells);
    const normalizedCells = normalizeDatabaseCells(database.columns, cells);
    const page = this.createPageInside({
      title,
      icon: appearance.icon ?? '📄',
      cover: appearance.cover,
      parentId: database.pageId,
      hiddenInTree: true,
    });
    this.db.prepare(
      `INSERT INTO database_rows
       (id, database_id, page_id, cells_json, cover, icon, position, revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, databaseId, page.id, JSON.stringify(normalizedCells), optionalText(appearance.cover), optionalText(appearance.icon), position, now, now);
    return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id)));
  }

  addDatabaseRow(
    databaseId: string,
    cells: Record<string, CellValue> = {},
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    return this.transaction(() => this.createDatabaseRowInside(databaseId, cells, appearance));
  }

  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    expectedRevision?: number,
    appearance?: DatabaseRowAppearance,
  ): DatabaseRowRecord;
  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    appearance?: DatabaseRowAppearance,
  ): DatabaseRowRecord;
  updateDatabaseRow(
    id: string,
    cells: Record<string, CellValue>,
    expectedRevisionOrAppearance?: number | DatabaseRowAppearance,
    appearance: DatabaseRowAppearance = {},
  ): DatabaseRowRecord {
    const expectedRevision = typeof expectedRevisionOrAppearance === 'number' ? expectedRevisionOrAppearance : undefined;
    const rowAppearance = typeof expectedRevisionOrAppearance === 'object' ? expectedRevisionOrAppearance : appearance;
    return this.transaction(() => {
      const current = asRow<DataRow | undefined>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Database row ${id} was not found.`);
      if (expectedRevision !== undefined && expectedRevision !== current.revision) {
        throw new VaultError('conflict', 'This row changed in another window. Reload it before saving.');
      }
      const cover = rowAppearance.cover === undefined ? current.cover : optionalText(rowAppearance.cover);
      const icon = rowAppearance.icon === undefined ? current.icon : optionalText(rowAppearance.icon);
      const columns = this.getDatabase(current.database_id).database.columns;
      const nextCells = normalizeDatabaseCells(columns, cells);
      const now = Date.now();
      const sql = expectedRevision === undefined
        ? 'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ?'
        : 'UPDATE database_rows SET cells_json = ?, cover = ?, icon = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?';
      const params = expectedRevision === undefined
        ? [JSON.stringify(nextCells), cover, icon, now, id]
        : [JSON.stringify(nextCells), cover, icon, now, id, expectedRevision];
      const changed = this.db.prepare(sql).run(...params).changes;
      if (changed !== 1) throw new VaultError('conflict', 'This row changed in another window. Reload it before saving.');
      if (current.page_id) {
        const title = rowTitle(columns, nextCells);
        const column = columns.find((item) => item.id === 'title') ?? columns[0];
        if (column) nextCells[column.id] = title;
        this.db.prepare(
          'UPDATE pages SET title = ?, title_search = ?, icon = ?, cover = ?, revision = revision + 1, updated_at = ? WHERE id = ?',
        ).run(title, normalizeSearch(title), icon ?? current.icon ?? '📄', cover, now, current.page_id);
      }
      return mapDataRow(asRow<DataRow>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id)));
    });
  }

  deleteDatabaseRow(id: string): void {
    this.transaction(() => {
      const row = asRow<DataRow | undefined>(this.db.prepare('SELECT * FROM database_rows WHERE id = ?').get(id));
      if (!row) throw new VaultError('not_found', `Database row ${id} was not found.`);
      if (row.page_id) {
        const nestedRow = this.db.prepare(`
          WITH RECURSIVE subtree(id) AS (
            SELECT ?1
            UNION ALL
            SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          )
          SELECT 1 FROM database_rows WHERE page_id IN (SELECT id FROM subtree) AND id != ?2 LIMIT 1
        `).get(row.page_id, row.id);
        if (nestedRow) throw new VaultError('validation', 'Move linked database rows out of this page before deleting it.');
        const now = Date.now();
        this.db.prepare(`
          WITH RECURSIVE subtree(id) AS (
            SELECT ?1
            UNION ALL
            SELECT p.id FROM pages p JOIN subtree s ON p.parent_id = s.id
          )
          UPDATE pages SET trashed_at = ?2, updated_at = ?2
          WHERE id IN (SELECT id FROM subtree) AND trashed_at IS NULL
        `).run(row.page_id, now);
      }
      this.db.prepare('DELETE FROM database_rows WHERE id = ?').run(id);
    });
  }

  listComments(pageId: string): PageComment[] {
    this.pageRow(pageId);
    return this.db.prepare('SELECT * FROM comments WHERE page_id = ? ORDER BY created_at, rowid')
      .all(pageId).map((row) => mapComment(asRow<CommentRow>(row)));
  }

  addComment(pageId: string, content: string, parentId: string | null = null): PageComment {
    const normalized = commentContent(content);
    const now = Date.now();
    const id = randomUUID();
    return this.transaction(() => {
      this.pageRow(pageId);
      if (parentId) {
        const parent = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(parentId));
        if (!parent || parent.page_id !== pageId || parent.parent_id !== null) {
          throw new VaultError('validation', 'Replies must belong to a top-level comment on this page.');
        }
      }
      this.db.prepare('INSERT INTO comments (id, page_id, parent_id, content, resolved, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
        .run(id, pageId, parentId, normalized, now, now);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  getComment(id: string): PageComment {
    const row = this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Comment ${id} was not found.`);
    return mapComment(asRow<CommentRow>(row));
  }

  updateComment(id: string, content: string): PageComment {
    const normalized = commentContent(content);
    return this.transaction(() => {
      const current = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Comment ${id} was not found.`);
      const now = Date.now();
      this.db.prepare('UPDATE comments SET content = ?, updated_at = ? WHERE id = ?').run(normalized, now, id);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  setCommentResolved(id: string, resolved: boolean): PageComment {
    return this.transaction(() => {
      const current = asRow<CommentRow | undefined>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id));
      if (!current) throw new VaultError('not_found', `Comment ${id} was not found.`);
      if (current.parent_id !== null) throw new VaultError('validation', 'Only top-level comments can be resolved.');
      this.db.prepare('UPDATE comments SET resolved = ?, updated_at = ? WHERE id = ?').run(resolved ? 1 : 0, Date.now(), id);
      return mapComment(asRow<CommentRow>(this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id)));
    });
  }

  deleteComment(id: string): void {
    const result = this.db.prepare('DELETE FROM comments WHERE id = ?').run(id);
    if (result.changes !== 1) throw new VaultError('not_found', `Comment ${id} was not found.`);
  }

  private syncDeviceRow(id: string): SyncDeviceRow {
    const row = this.db.prepare('SELECT * FROM devices WHERE id = ?').get(id);
    if (!row) throw new VaultError('not_found', `Sync device ${id} was not found.`);
    return asRow<SyncDeviceRow>(row);
  }

  createSyncDevice(input: { name: string; platform: string }): PairSyncDeviceResult {
    const name = syncDeviceName(input.name);
    if (typeof input.platform !== 'string' || !input.platform.trim()) {
      throw new VaultError('validation', 'A device platform is required.');
    }
    const platform = input.platform.trim().slice(0, 50);
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const id = randomUUID();
    return this.transaction(() => {
      this.db.prepare(`
        INSERT INTO devices
        (id, name, platform, token_hash, mode, page_ids_json, created_at, last_seen_at, revoked_at)
        VALUES (?, ?, ?, ?, 'full', '[]', ?, ?, NULL)
      `).run(id, name, platform, syncTokenHash(token), now, now);
      return { device: mapSyncDevice(this.syncDeviceRow(id)), token };
    });
  }

  listSyncDevices(): SyncDevice[] {
    return this.db.prepare('SELECT * FROM devices ORDER BY created_at DESC, rowid DESC')
      .all().map((row) => mapSyncDevice(asRow<SyncDeviceRow>(row)));
  }

  updateSyncDevice(id: string, patch: { name?: string; mode?: SyncMode; pageIds?: string[] }): SyncDevice {
    return this.transaction(() => {
      const current = this.syncDeviceRow(id);
      if (current.revoked_at !== null) throw new VaultError('validation', 'A revoked device cannot be updated.');
      const name = patch.name === undefined ? current.name : syncDeviceName(patch.name);
      const mode = patch.mode ?? current.mode;
      if (mode !== 'full' && mode !== 'selected') throw new VaultError('validation', 'Unsupported sync mode.');
      const currentPageIds = mapSyncDevice(current).pageIds;
      const pageIds = mode === 'full' ? [] : patch.pageIds === undefined ? currentPageIds : syncPageIds(patch.pageIds);
      this.db.prepare('UPDATE devices SET name = ?, mode = ?, page_ids_json = ? WHERE id = ?')
        .run(name, mode, JSON.stringify(pageIds), id);
      return mapSyncDevice(this.syncDeviceRow(id));
    });
  }

  revokeSyncDevice(id: string): void {
    const current = this.syncDeviceRow(id);
    if (current.revoked_at !== null) return;
    this.db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(Date.now(), id);
  }

  findByToken(token: string): SyncDevice | null {
    if (typeof token !== 'string' || !token) return null;
    const row = this.db.prepare('SELECT * FROM devices WHERE token_hash = ? AND revoked_at IS NULL')
      .get(syncTokenHash(token));
    return row ? mapSyncDevice(asRow<SyncDeviceRow>(row)) : null;
  }

  touchSyncDevice(id: string, lastSeenAt = Date.now()): void {
    this.db.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(lastSeenAt, id);
  }

  getAppMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
    return row ? asRow<{ value: string }>(row).value : null;
  }

  setAppMeta(key: string, value: string): void {
    const normalizedKey = key.trim();
    if (!normalizedKey) throw new VaultError('validation', 'An app metadata key cannot be empty.');
    this.db.prepare(
      `INSERT INTO app_meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    ).run(normalizedKey, value);
  }

  getSetting<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(asRow<{ value: string }>(row).value) as T;
    } catch {
      return fallback;
    }
  }

  setSetting<T>(key: string, value: T): void {
    this.db.prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    ).run(key, JSON.stringify(value), Date.now());
  }

  mergeSetting<T>(key: string, patch: Partial<T>, fallback: T): T {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new VaultError('validation', 'Settings patch must be an object.');
    }
    return this.transaction(() => {
      const current = this.getSetting<unknown>(key, undefined);
      const base = current && typeof current === 'object' && !Array.isArray(current)
        ? current as Record<string, unknown>
        : fallback && typeof fallback === 'object' && !Array.isArray(fallback)
          ? fallback as Record<string, unknown>
          : {};
      const merged = { ...base, ...patch } as T;
      this.setSetting(key, merged);
      return merged;
    });
  }

  status(): VaultStatus {
    const pages = asRow<{ count: number }>(this.db.prepare('SELECT COUNT(*) AS count FROM pages WHERE trashed_at IS NULL').get());
    const blocks = asRow<{ count: number }>(this.db.prepare('SELECT COUNT(*) AS count FROM blocks').get());
    const version = asRow<{ user_version: number }>(this.db.prepare('PRAGMA user_version').get());
    const change = asRow<{ data_version: number }>(this.db.prepare('PRAGMA data_version').get());
    return {
      app: 'AL-Dafter',
      schemaVersion: version.user_version,
      dataDir: this.dataDir,
      pageCount: pages.count,
      blockCount: blocks.count,
      changeVersion: change.data_version,
    };
  }

  backup(): string {
    const dir = join(this.dataDir, 'backups');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
    const path = join(dir, `al-dafter-${stamp}-${randomUUID().slice(0, 8)}.sqlite`);
    this.db.exec(`VACUUM INTO '${path.replaceAll("'", "''")}'`);
    return path;
  }

  integrityCheck(): string {
    const row = asRow<{ integrity_check: string }>(this.db.prepare('PRAGMA integrity_check').get());
    return row.integrity_check;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }
}
