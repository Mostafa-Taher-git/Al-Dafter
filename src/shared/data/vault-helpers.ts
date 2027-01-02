import { createHash } from 'node:crypto';
import { ASSET_CHUNK_BASE64_MAX, MAX_ATTACHMENT_CHUNKS, MAX_ATTACHMENT_SIZE } from '../asset-limits.js';
import { htmlToPlainText, normalizeSearch, sanitizeContent } from '../content.js';
import { sanitizeIconValue } from '../emoji-filter.js';
import { VALID_DATE_FORMATS, VALID_NUMBER_FORMATS, VALID_OPTION_COLORS } from '../property-format.js';
import type {
  BlockKind,
  BlockMoveOptions,
  BlockRecord,
  BacklinkRecord,
  CellValue,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseDetail,
  DatabaseRecord,
  DatabaseRowRecord,
  DatabaseViewType,
  HomeSettings,
  NewBlockInput,
  PageComment,
  PageDetail,
  PageImportInput,
  PagePatch,
  PageRecord,
  SearchResult,
  VaultStatus,
  WorkspaceAsset,
  WorkspaceSnapshot,
} from '../types.js';
import { normalizePageLayout } from '../types.js';
import { normalizeWorkspaceSnapshot } from '../crdt.js';

export const SCHEMA_VERSION = 13;

export const BLOCK_KINDS = new Set<BlockKind>([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'table',
  'image', 'audio', 'embed', 'toc', 'equation', 'whiteboard', 'bulleted', 'numbered',
  'checklist', 'quote', 'callout', 'code', 'divider', 'video', 'bookmark', 'file', 'syncedBlock', 'columnList', 'breadcrumb', 'page',
  'textTable', 'htmlEmbed', 'mermaid', 'tabs',
]);
export const DATABASE_VIEW_TYPES = new Set<DatabaseViewType>(['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed']);
export const DATABASE_COLUMN_TYPES = new Set<DatabaseColumnType>([
  'text', 'status', 'date', 'number', 'checkbox', 'select', 'multiSelect', 'person', 'phone', 'url', 'email',
  'filesMedia', 'relation', 'rollup', 'formula', 'button', 'id', 'place', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
]);

export function completeAssetBytes(asset: WorkspaceAsset): Buffer | null {
  if (!Array.isArray(asset.chunks) || asset.chunks.length > MAX_ATTACHMENT_CHUNKS || asset.chunks.some((chunk) => typeof chunk !== 'string' || chunk.length > ASSET_CHUNK_BASE64_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk))) return null;
  if (asset.size === 0) return asset.chunks.every((chunk) => chunk === '') ? Buffer.alloc(0) : null;
  if (asset.chunks.some((chunk) => !chunk)) return null;
  const parts = asset.chunks.map((chunk) => Buffer.from(chunk, 'base64'));
  const size = parts.reduce((total, part) => total + part.byteLength, 0);
  return size === asset.size ? Buffer.concat(parts) : null;
}

export function isCompleteAsset(asset: WorkspaceAsset): boolean {
  return completeAssetBytes(asset) !== null;
}

export function assertBinaryAssetHash(id: string, size: number, bytes: Buffer): void {
  if (bytes.byteLength !== size) throw new VaultError('validation', 'The asset chunks are invalid.');
  if (createHash('sha256').update(bytes).digest('hex') !== id) {
    throw new VaultError('validation', 'The asset checksum does not match its content.');
  }
}

export function assertAssetHash(asset: WorkspaceAsset): void {
  const bytes = completeAssetBytes(asset);
  if (!bytes) {
    const size = asset.chunks.reduce((total, chunk) => total + (chunk ? Buffer.from(chunk, 'base64').byteLength : 0), 0);
    if (size > asset.size) throw new VaultError('validation', 'The asset chunks are invalid.');
    return;
  }
  if (createHash('sha256').update(bytes).digest('hex') !== asset.id) throw new VaultError('validation', 'The asset checksum does not match its content.');
}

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

export interface AssetRow {
  id: string;
  mime: string;
  size: number;
  chunks_json: string;
  created_at: number;
}

export interface PageRow {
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
  page_discussions: number;
  show_backlinks: number;
  layout_json?: string | null;
  revision: number;
  created_at: number;
  updated_at: number;
  trashed_at: number | null;
  hidden_in_tree: number;
}

export interface BlockRow {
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

export interface DatabaseRow {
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

export interface DataRow {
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

export interface CommentRow {
  id: string;
  page_id: string;
  parent_id: string | null;
  content: string;
  resolved: number;
  reactions?: string | null;
  /** A→Z inline comments: JSON { blockId, text } anchoring the comment to a selection. */
  anchor_json?: string | null;
  created_at: number;
  updated_at: number;
}

const EMPTY_LAYOUT = normalizePageLayout(undefined);

function parseLayout(value: string | null | undefined): PageRecord['layout'] {
  // Most pages keep the default '{}' layout: clone the shared default instead
  // of re-running normalization for every row (16k pages adds up).
  if (!value || value === '{}') {
    return { ...EMPTY_LAYOUT, properties: [...EMPTY_LAYOUT.properties], sections: [...EMPTY_LAYOUT.sections], panelSections: [...EMPTY_LAYOUT.panelSections] };
  }
  try {
    return normalizePageLayout(JSON.parse(value));
  } catch {
    return { ...EMPTY_LAYOUT, properties: [...EMPTY_LAYOUT.properties], sections: [...EMPTY_LAYOUT.sections], panelSections: [...EMPTY_LAYOUT.panelSections] };
  }
}

export function mapPage(row: PageRow): PageRecord {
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
    pageDiscussions: row.page_discussions !== 0,
    showBacklinks: row.show_backlinks !== 0,
    layout: parseLayout(row.layout_json),
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at,
    hiddenInTree: row.hidden_in_tree === 1,
  };
}

export function mapBlock(row: BlockRow): BlockRecord {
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

export function mapDatabase(row: DatabaseRow): DatabaseRecord {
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

export function mapDataRow(row: DataRow): DatabaseRowRecord {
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

export function mapComment(row: CommentRow): PageComment {
  let reactions: PageComment['reactions'];
  if (row.reactions) {
    try {
      const parsed: unknown = JSON.parse(row.reactions);
      if (Array.isArray(parsed)) reactions = parsed as PageComment['reactions'];
    } catch { /* corrupt JSON → no reactions */ }
  }
  let anchor: PageComment['anchor'];
  if (row.anchor_json) {
    try {
      const parsed: unknown = JSON.parse(row.anchor_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const candidate = parsed as { blockId?: unknown; text?: unknown };
        if (typeof candidate.blockId === 'string' && candidate.blockId && typeof candidate.text === 'string' && candidate.text) {
          anchor = { blockId: candidate.blockId, text: candidate.text };
        }
      }
    } catch { /* corrupt JSON → no anchor */ }
  }
  return {
    id: row.id,
    pageId: row.page_id,
    parentId: row.parent_id,
    content: row.content,
    resolved: row.resolved === 1,
    ...(reactions && reactions.length > 0 ? { reactions } : {}),
    ...(anchor ? { anchor } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

export function jsonObject(value: string | null | undefined): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export function normalizeBlockData(kind: BlockKind, value: unknown, strict = true): Record<string, unknown> {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const result: Record<string, unknown> = {};
  if (typeof source.color === 'string' && /^[a-z]{1,20}$/.test(source.color) && (kind === 'callout' || source.color !== 'default')) result.color = source.color;
  if (typeof source.textColor === 'string' && /^[a-z]{1,20}$/.test(source.textColor) && source.textColor !== 'default') result.textColor = source.textColor;
  if (typeof source.backgroundColor === 'string' && /^[a-z]{1,20}$/.test(source.backgroundColor) && source.backgroundColor !== 'default') result.backgroundColor = source.backgroundColor;
  if (source.textAlignment === 'center' || source.textAlignment === 'right' || source.textAlignment === 'justify') {
    result.textAlignment = source.textAlignment;
  }
  if (source.textDirection === 'ltr' || source.textDirection === 'rtl') {
    result.textDirection = source.textDirection;
  }
  if (Array.isArray(source.reactions)) {
    const reactions = source.reactions
      .filter((item): item is { emoji: string; users: string[] } => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
        && typeof (item as { emoji?: unknown }).emoji === 'string' && Array.isArray((item as { users?: unknown }).users))
      .map((item) => ({
        emoji: item.emoji.slice(0, 16),
        users: item.users.filter((name): name is string => typeof name === 'string').map((name) => name.slice(0, 80)),
      }))
      .filter((item) => item.users.length > 0);
    if (reactions.length > 0) result.reactions = reactions;
  }
  if (Number.isInteger(source.indent) && Number(source.indent) >= 0 && Number(source.indent) <= 5) result.indent = Number(source.indent);
  if (typeof source.columnListId === 'string' && source.columnListId) result.columnListId = source.columnListId.slice(0, 200);
  if (typeof source.columnId === 'string' && source.columnId) result.columnId = source.columnId.slice(0, 200);
  if (typeof source.syncSourceId === 'string' && source.syncSourceId) result.syncSourceId = source.syncSourceId.slice(0, 200);
  if (typeof source.syncOriginal === 'boolean') result.syncOriginal = source.syncOriginal;
  if (kind === 'quote' && (source.size === 'default' || source.size === 'large')) result.size = source.size;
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
  // listFormat is family-scoped: bullet glyphs never apply to numbered items
  // (and vice versa), so a stale format surviving a Turn into kind change is
  // normalized away instead of rendering the wrong marker family.
  if ((kind === 'bulleted' || kind === 'numbered' || kind === 'checklist') && typeof source.listFormat === 'string') {
    const bulletFormats = ['disc', 'circle', 'square', 'plain'];
    const numberFormats = ['numbers', 'letters', 'roman', 'decimal', 'lower-alpha', 'upper-alpha', 'lower-roman', 'upper-roman'];
    const allowed = kind === 'numbered' ? numberFormats : bulletFormats;
    if (allowed.includes(source.listFormat)) result.listFormat = source.listFormat;
  }
  if (kind === 'numbered' && Number.isInteger(source.start) && Number(source.start) > 1 && Number(source.start) <= 100_000) {
    result.start = Number(source.start);
  }
  if (typeof source.language === 'string') result.language = source.language.slice(0, 40);
  if (typeof source.wrap === 'boolean') result.wrap = source.wrap;
  if (kind === 'callout' && typeof source.icon === 'string') result.icon = source.icon.slice(0, 20);
  if (kind === 'page' && typeof source.pageId === 'string' && source.pageId) result.pageId = source.pageId.slice(0, 200);
  if (['image', 'embed', 'video', 'audio'].includes(kind) && (source.align === 'left' || source.align === 'center' || source.align === 'right')) result.align = source.align;
  if (kind === 'image' && typeof source.width === 'number' && Number.isFinite(source.width) && source.width > 0) result.width = Math.max(25, Math.min(4000, Math.round(source.width)));
  if (kind === 'embed' && typeof source.width === 'number' && Number.isFinite(source.width)) result.width = Math.max(160, Math.min(4000, source.width));
  // A→Z image editing (help/images-files-and-media): alt text + mask survive normalize.
  if (kind === 'image' && typeof source.alt === 'string') result.alt = source.alt.slice(0, 1000);
  if (kind === 'image' && (source.mask === 'circle' || source.mask === 'rounded' || source.mask === 'none')) result.mask = source.mask;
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
        const validType = type === 'pen' || type === 'rect' || type === 'ellipse' || type === 'line' || type === 'arrow' || type === 'text' || type === 'sticky' || type === 'image';
        const validNumbers = [element.x, element.y, element.width, element.height].every((number) => typeof number === 'number' && Number.isFinite(number));
        if (!validType || !validNumbers || typeof element.id !== 'string' || !element.id) {
          if (strict) throw new VaultError('validation', 'Whiteboard element shape is invalid.');
          continue;
        }
        const points = Array.isArray(element.points)
          ? element.points.slice(0, 2000).filter((point): point is { x: number; y: number } => Boolean(point && typeof point === 'object' && Number.isFinite((point as { x?: unknown }).x) && Number.isFinite((point as { y?: unknown }).y)))
          : undefined;
        const normalizeBinding = (raw: unknown): { elementId: string; anchor: 'top' | 'right' | 'bottom' | 'left' | 'center' } | undefined => {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
          const b = raw as { elementId?: unknown; anchor?: unknown };
          if (typeof b.elementId !== 'string' || !b.elementId) return undefined;
          const anchor = b.anchor === 'top' || b.anchor === 'right' || b.anchor === 'bottom' || b.anchor === 'left' || b.anchor === 'center'
            ? b.anchor
            : 'center';
          return { elementId: b.elementId.slice(0, 200), anchor };
        };
        const startBinding = (type === 'arrow' || type === 'line') ? normalizeBinding(element.startBinding) : undefined;
        const endBinding = (type === 'arrow' || type === 'line') ? normalizeBinding(element.endBinding) : undefined;
        const rawSrc = typeof element.src === 'string' ? element.src.trim() : '';
        const safeSrc = type === 'image' && rawSrc && /^(https?:\/\/|data:image\/|asset:[a-f0-9]{64}|\/)/i.test(rawSrc)
          ? rawSrc.slice(0, rawSrc.startsWith('asset:') ? 128 : 4 * 1024 * 1024)
          : undefined;
        const fontSize = typeof element.fontSize === 'number' && Number.isFinite(element.fontSize)
          ? Math.max(10, Math.min(120, Math.round(element.fontSize)))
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
          ...(fontSize ? { fontSize } : {}),
          ...(safeSrc ? { src: safeSrc } : {}),
          ...(startBinding ? { startBinding } : {}),
          ...(endBinding ? { endBinding } : {}),
        });
      }
      result.elements = elements;
      if (kind === 'whiteboard') {
        if (typeof source.width === 'number' && Number.isFinite(source.width)) result.width = Math.max(320, Math.min(4800, source.width));
        if (typeof source.height === 'number' && Number.isFinite(source.height)) result.height = Math.max(240, Math.min(3200, source.height));
      }
    }
  }
  if ((source.rows !== undefined && kind !== 'textTable') || kind === 'table') {
    if (source.rows !== undefined && !Array.isArray(source.rows)) {
      if (strict) throw new VaultError('validation', 'Table rows must be an array.');
    } else {
      const rows = (source.rows ?? []).slice(0, 1000).map((row) => Array.isArray(row) ? row.slice(0, 50).map((cell) => String(cell ?? '').slice(0, 10_000)) : []);
      result.rows = rows.length > 0 ? rows : [['']];
    }
  }
  if (source.url !== undefined || source.caption !== undefined || ['image', 'audio', 'embed', 'video', 'bookmark', 'file'].includes(kind)) {
    if (source.url !== undefined && typeof source.url !== 'string') { if (strict) throw new VaultError('validation', 'Media URL must be text.'); }
    if (source.caption !== undefined && typeof source.caption !== 'string') { if (strict) throw new VaultError('validation', 'Media caption must be text.'); }
    const rawUrl = typeof source.url === 'string' ? source.url : '';
    if (rawUrl && !/^(https?:\/\/|data:(?:image|audio|video)\/|asset:[a-f0-9]{64}|\/)/i.test(rawUrl)) {
      if (strict) throw new VaultError('validation', 'Media URL must use http, https, an uploaded asset, or a local path.');
    }
    const isAudioPayload = rawUrl.startsWith('data:audio/');
    const maxUrlLength = rawUrl.startsWith('asset:') ? 128 : kind === 'audio' || isAudioPayload ? 12 * 1024 * 1024 : kind === 'embed' ? 2048 : 4 * 1024 * 1024;
    result.url = rawUrl.slice(0, maxUrlLength);
    result.caption = typeof source.caption === 'string' ? source.caption.slice(0, 2000) : '';
    if (typeof source.name === 'string' && source.name) result.name = source.name.slice(0, 500);
  }
  if (['bookmark', 'file'].includes(kind)) {
    for (const key of ['title', 'description', 'image', 'name', 'mime'] as const) {
      if (typeof source[key] === 'string') result[key] = (source[key] as string).slice(0, key === 'description' ? 4000 : 2000);
    }
    if (typeof source.fileData === 'string') {
      if (source.fileData && !/^data:[^;]+;base64,/i.test(source.fileData) && !/^asset:[a-f0-9]{64}$/i.test(source.fileData)) {
        if (strict) throw new VaultError('validation', 'File payload must be a base64 data URL or local asset reference.');
      }
      result.fileData = source.fileData.slice(0, source.fileData.startsWith('asset:') ? 128 : 1_500_000);
    }
    if (typeof source.size === 'number' && Number.isFinite(source.size)) result.size = Math.max(0, Math.min(MAX_ATTACHMENT_SIZE, source.size));
    if (kind === 'file') {
      if (source.displayMode === 'compact' || source.displayMode === 'card' || source.displayMode === 'inline') {
        result.displayMode = source.displayMode;
      }
      if (typeof source.height === 'number' && Number.isFinite(source.height)) {
        result.height = Math.max(240, Math.min(1200, Math.round(source.height)));
      }
      if (typeof source.lastPage === 'number' && Number.isFinite(source.lastPage)) {
        result.lastPage = Math.max(1, Math.min(100_000, Math.round(source.lastPage)));
      }
      if (typeof source.fileSize === 'number' && Number.isFinite(source.fileSize)) {
        const sizeCap = typeof source.localPath === 'string' && source.localPath ? 100 * 1024 * 1024 * 1024 : MAX_ATTACHMENT_SIZE;
        result.fileSize = Math.max(0, Math.min(sizeCap, Math.round(source.fileSize)));
      }
      if (typeof source.fileMime === 'string' && source.fileMime) {
        result.fileMime = source.fileMime.slice(0, 200);
      }
      if (typeof source.previewAssetId === 'string' && /^asset:[a-f0-9]{64}$/i.test(source.previewAssetId)) {
        result.previewAssetId = source.previewAssetId;
      }
      if (typeof source.metaJson === 'string' && source.metaJson) {
        result.metaJson = source.metaJson.slice(0, 64_000);
      }
      if (typeof source.localPath === 'string' && source.localPath) {
        result.localPath = source.localPath.slice(0, 1024);
      }
    }
  }
  if (source.expression !== undefined || kind === 'equation') {
    if (source.expression !== undefined && typeof source.expression !== 'string') { if (strict) throw new VaultError('validation', 'Equation must be text.'); }
    result.expression = typeof source.expression === 'string' ? source.expression.slice(0, 2000) : '';
  }
  if (kind === 'table' && typeof source.tableJson === 'string') result.tableJson = source.tableJson.slice(0, 5_000_000);
  if (kind === 'textTable') {
    if (typeof source.table === 'string') {
      result.table = source.table.slice(0, 5_000_000);
    } else if (source.table && typeof source.table === 'object' && !Array.isArray(source.table)) {
      result.table = JSON.stringify(source.table).slice(0, 5_000_000);
    } else if (
      Array.isArray(source.sheets) ||
      Array.isArray(source.columns) ||
      Array.isArray(source.rows) ||
      typeof source.name === 'string'
    ) {
      const payload: Record<string, unknown> = {};
      for (const key of ['version', 'rowBase', 'name', 'icon', 'hideTitle', 'toolbarMinimized', 'activeSheetId', 'sheets', 'columns', 'rows', 'sort', 'filter', 'aggregate', 'hidden', 'frozenUpTo'] as const) {
        if (source[key] !== undefined) payload[key] = source[key];
      }
      result.table = JSON.stringify(payload).slice(0, 5_000_000);
    }
  }
  if (kind === 'htmlEmbed') {
    if (typeof source.html === 'string') result.html = source.html.slice(0, 2_000_000);
    if (typeof source.preview === 'boolean') result.preview = source.preview;
  }
  if (kind === 'mermaid') {
    if (typeof source.code === 'string') result.code = source.code.slice(0, 200_000);
    if (typeof source.preview === 'boolean') result.preview = source.preview;
  }
  if (kind === 'tabs') {
    if (typeof source.labels === 'string') result.labels = source.labels.slice(0, 20_000);
    if (typeof source.contents === 'string') result.contents = source.contents.slice(0, 5_000_000);
    if (Number.isInteger(source.active)) result.active = Math.max(0, Math.min(200, Number(source.active)));
  }
  return result;
}

export function defaultColumnWidth(type: DatabaseColumnType): number {
  if (type === 'checkbox') return 80;
  if (type === 'date' || type === 'createdTime' || type === 'lastEditedTime') return 160;
  if (type === 'status' || type === 'select' || type === 'multiSelect') return 200;
  if (type === 'number') return 120;
  return 280;
}

export function normalizeDatabaseColumns(value: unknown, strict = true): DatabaseColumn[] {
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
    const rawIcon = typeof column.icon === 'string' ? sanitizeIconValue(column.icon.trim()).slice(0, 80) : '';
    const description = typeof column.description === 'string' && column.description.trim()
      ? column.description.trim().slice(0, 500)
      : undefined;
    let optionColors: Record<string, NonNullable<DatabaseColumn['barColor']>> | undefined;
    if (column.optionColors && typeof column.optionColors === 'object' && !Array.isArray(column.optionColors)) {
      const cleaned: Record<string, NonNullable<DatabaseColumn['barColor']>> = {};
      for (const [k, v] of Object.entries(column.optionColors).slice(0, 60)) {
        if (typeof k === 'string' && k.trim() && typeof v === 'string' && VALID_OPTION_COLORS.has(v)) {
          cleaned[k.trim().slice(0, 100)] = v as NonNullable<DatabaseColumn['barColor']>;
        }
      }
      if (Object.keys(cleaned).length > 0) optionColors = cleaned;
    }
    const optionSort = column.optionSort === 'manual' || column.optionSort === 'asc' || column.optionSort === 'desc'
      ? column.optionSort
      : undefined;
    const format = typeof column.format === 'string' && VALID_NUMBER_FORMATS.has(column.format)
      ? (column.format as DatabaseColumn['format'])
      : undefined;
    const decimalPlaces = typeof column.decimalPlaces === 'number' && Number.isInteger(column.decimalPlaces)
      && column.decimalPlaces >= 0 && column.decimalPlaces <= 4
      ? column.decimalPlaces
      : undefined;
    const showAs = column.showAs === 'number' || column.showAs === 'bar' || column.showAs === 'ring'
      ? column.showAs
      : undefined;
    const barColor = typeof column.barColor === 'string' && VALID_OPTION_COLORS.has(column.barColor)
      ? (column.barColor as DatabaseColumn['barColor'])
      : undefined;
    const barDivideBy = typeof column.barDivideBy === 'number' && Number.isFinite(column.barDivideBy) && column.barDivideBy > 0
      ? Math.min(1_000_000_000, column.barDivideBy)
      : undefined;
    const barShowNumber = typeof column.barShowNumber === 'boolean' ? column.barShowNumber : undefined;
    const dateFormat = typeof column.dateFormat === 'string' && VALID_DATE_FORMATS.has(column.dateFormat)
      ? (column.dateFormat as DatabaseColumn['dateFormat'])
      : undefined;
    const timeFormat = column.timeFormat === '12h' || column.timeFormat === '24h' ? column.timeFormat : undefined;
    const wrap = typeof column.wrap === 'boolean' ? column.wrap : undefined;
    const fallback = column.default;
    const fallbackValue = typeof fallback === 'string' ? fallback.slice(0, 500) : typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : typeof fallback === 'boolean' ? fallback : undefined;
    columns.push({
      id: column.id.slice(0, 200),
      name: column.name.trim().slice(0, 200),
      type: column.type,
      ...(rawIcon ? { icon: rawIcon } : {}),
      ...(description ? { description } : {}),
      ...(options ? { options } : {}),
      ...(optionColors ? { optionColors } : {}),
      ...(optionSort ? { optionSort } : {}),
      ...(format ? { format } : {}),
      ...(decimalPlaces !== undefined ? { decimalPlaces } : {}),
      ...(showAs ? { showAs } : {}),
      ...(barColor ? { barColor } : {}),
      ...(barDivideBy !== undefined ? { barDivideBy } : {}),
      ...(barShowNumber !== undefined ? { barShowNumber } : {}),
      ...(dateFormat ? { dateFormat } : {}),
      ...(timeFormat ? { timeFormat } : {}),
      ...(wrap !== undefined ? { wrap } : {}),
      ...(fallbackValue !== undefined ? { default: fallbackValue } : {}),
      width: typeof column.width === 'number' && Number.isFinite(column.width)
        ? Math.max(80, Math.min(600, column.width))
        : defaultColumnWidth(column.type),
    });
  }
  return columns;
}

export function normalizeDatabaseCells(columns: DatabaseColumn[], value: Record<string, CellValue>): Record<string, CellValue> {
  const cells: Record<string, CellValue> = {};
  for (const column of columns) {
    const cell = value[column.id];
    if (cell !== undefined) cells[column.id] = cell;
  }
  return cells;
}

export function reconcileDatabaseOptions(columns: DatabaseColumn[], value: Record<string, CellValue>): Record<string, CellValue> {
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

export function rowTitle(columns: DatabaseColumn[], cells: Record<string, CellValue>): string {
  const column = columns.find((item) => item.id === 'title') ?? columns[0];
  return String((column ? cells[column.id] : undefined) ?? 'Untitled').slice(0, 500);
}

export function normalizeViewConfig(viewType: DatabaseViewType, value: Record<string, unknown>): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new VaultError('validation', 'Database view configuration must be an object.');
  }
  const config = { ...value };
  if (viewType === 'board') {
    const columns = config.boardColumns;
    if (columns !== undefined && (!Array.isArray(columns) || columns.some((column) => typeof column !== 'string' || !column.trim()))) {
      throw new VaultError('validation', 'boardColumns must be an array of non-empty strings.');
    }
    // Preserve the property the user grouped by; only a missing value defaults to status.
    config.groupBy = typeof config.groupBy === 'string' && config.groupBy.trim() ? config.groupBy.trim() : 'status';
    config.boardColumns = Array.isArray(columns) ? columns.map((column) => String(column).trim()).slice(0, 50) : [];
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

export function commentContent(value: string): string {
  const content = value.trim();
  if (!content) throw new VaultError('validation', 'A comment cannot be empty.');
  if (content.length > 10_000) throw new VaultError('validation', 'A comment must be 10,000 characters or fewer.');
  return content;
}

export function asRow<T>(value: unknown): T {
  return value as T;
}

export function readAppMeta(db: { prepare(sql: string): { get(key: string): unknown } }, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key);
  return row ? asRow<{ value: string }>(row).value : null;
}

export function writeAppMeta(
  db: { prepare(sql: string): { run(key: string, value: string): unknown } },
  key: string,
  value: string,
): void {
  const normalizedKey = key.trim();
  if (!normalizedKey) throw new VaultError('validation', 'An app metadata key cannot be empty.');
  db.prepare(
    `INSERT INTO app_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(normalizedKey, value);
}

export function readVaultStatus(
  db: { prepare(sql: string): { get(...args: unknown[]): unknown; all(...args: unknown[]): unknown[] } },
  dataDir: string,
): VaultStatus {
  const pages = asRow<{ count: number }>(db.prepare('SELECT COUNT(*) AS count FROM pages WHERE trashed_at IS NULL').get());
  const blocks = asRow<{ count: number }>(db.prepare('SELECT COUNT(*) AS count FROM blocks').get());
  const version = asRow<{ user_version: number }>(db.prepare('PRAGMA user_version').get());
  const change = asRow<{ data_version: number }>(db.prepare('PRAGMA data_version').get());
  return {
    app: 'AL-Dafter',
    schemaVersion: version.user_version,
    dataDir,
    pageCount: pages.count,
    blockCount: blocks.count,
    changeVersion: change.data_version,
  };
}

export function readSetting<T>(db: { prepare(sql: string): { get(key: string): unknown } }, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try {
    return JSON.parse(asRow<{ value: string }>(row).value) as T;
  } catch {
    return fallback;
  }
}

export function writeSetting<T>(db: { prepare(sql: string): { run(key: string, value: string, updatedAt: number): unknown } }, key: string, value: T): void {
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), Date.now());
}

export function mergeSettingValues<T>(
  host: {
    db: { prepare(sql: string): { get(key: string): unknown; run(key: string, value: string, updatedAt: number): unknown } };
    transaction: <R>(operation: () => R) => R;
  },
  key: string,
  patch: Partial<T>,
  fallback: T,
): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new VaultError('validation', 'Settings patch must be an object.');
  }
  return host.transaction(() => {
    const current = readSetting<unknown>(host.db, key, undefined);
    const base = current && typeof current === 'object' && !Array.isArray(current)
      ? current as Record<string, unknown>
      : fallback && typeof fallback === 'object' && !Array.isArray(fallback)
        ? fallback as Record<string, unknown>
        : {};
    const merged = { ...base, ...patch } as T;
    writeSetting(host.db, key, merged);
    return merged;
  });
}
