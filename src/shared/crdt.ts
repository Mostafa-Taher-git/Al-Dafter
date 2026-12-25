import * as Y from 'yjs';
import {
  ALLOWED_RINGTONE_MIME, ASSET_CHUNK_BASE64_MAX, MAX_AUTO_SYNC_SIZE, MAX_CUSTOM_RINGTONES,
  MAX_RINGTONE_SIZE, MAX_SYNC_CHUNKS,
} from './asset-limits.js';
import { CALENDAR_COLOR_IDS, DEFAULT_RINGTONE_ID } from './calendar.js';
import { isBlockedEmoji } from './emoji-filter.js';
import { sanitizeContent } from './content.js';
import { dedupeSidebarGroups, normalizeSectionPasswordLock } from './section-lock.js';
import type {
  BlockRecord, CalendarAttachment, CalendarEventEntry, CoverAlbumEntry, CustomEmojiEntry,
  CustomRingtoneEntry, DatabaseColumn, DatabaseRecord, DatabaseRowRecord, HomeSettings,
  HomeWidgetConfig, PageComment, PageRecord, SidebarGroup, SyncedWorkspaceSettings,
  WorkspaceAsset, WorkspaceSnapshot,
} from './types.js';
import { normalizePageLayout } from './types.js';

type YMap = Y.Map<unknown>;

const ASSET_CHUNK_LIMIT = MAX_SYNC_CHUNKS;
const ASSET_SIZE_LIMIT = MAX_AUTO_SYNC_SIZE;
const HOME_WIDGET_TYPES = new Set<HomeWidgetConfig['type']>(['recent', 'tasks', 'quickNote', 'favorites']);

const BLOCK_KINDS = new Set([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'table',
  'image', 'audio', 'embed', 'toc', 'equation', 'whiteboard', 'bulleted', 'numbered', 'checklist', 'quote', 'callout',
  'code', 'divider', 'video', 'bookmark', 'file', 'syncedBlock', 'columnList', 'breadcrumb', 'page',
  'textTable', 'htmlEmbed', 'mermaid', 'tabs',
]);

export function emptyWorkspaceSnapshot(): WorkspaceSnapshot {
  return { pages: [], blocks: [], databases: [], databaseRows: [], comments: [], assets: [] };
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function number(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function boolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeHomeSettings(value: unknown): HomeSettings | undefined {
  if (!record(value) || typeof value.greeting !== 'string' || typeof value.quickNote !== 'string' || !Array.isArray(value.widgets)) return undefined;
  const ids = new Set<string>();
  const widgets = value.widgets.flatMap((item): HomeWidgetConfig[] => {
    if (!record(item) || typeof item.id !== 'string' || !item.id || ids.has(item.id)) return [];
    if (typeof item.type !== 'string' || !HOME_WIDGET_TYPES.has(item.type as HomeWidgetConfig['type']) || typeof item.enabled !== 'boolean') return [];
    ids.add(item.id);
    return [{ id: item.id.slice(0, 120), type: item.type as HomeWidgetConfig['type'], enabled: item.enabled }];
  }).slice(0, 32);
  const icon = typeof value.icon === 'string' && value.icon.trim() ? value.icon.slice(0, 120) : undefined;
  return { greeting: value.greeting.slice(0, 300), quickNote: value.quickNote.slice(0, 100_000), widgets, ...(icon ? { icon } : {}) };
}

function isSafeCustomEmojiIcon(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 512 || isBlockedEmoji(trimmed)) return false;
  if (/^asset:[a-f0-9]{64}$/i.test(trimmed)) return true;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return true;
  if (/^icon:[a-z0-9-]+(?::[a-z0-9#()-]+)?$/i.test(trimmed)) return true;
  if (/^(javascript|vbscript|data|file):/i.test(trimmed)) return false;
  return trimmed.length <= 32;
}

export function normalizeWorkspaceSettings(value: unknown): SyncedWorkspaceSettings | undefined {
  if (!record(value)) return undefined;
  const output: SyncedWorkspaceSettings = {};
  if (typeof value.workspaceName === 'string') output.workspaceName = value.workspaceName.slice(0, 120);
  if (typeof value.workspaceIcon === 'string') output.workspaceIcon = value.workspaceIcon.slice(0, 512);
  if (typeof value.profileName === 'string') output.profileName = value.profileName.slice(0, 120);
  if (typeof value.profileAvatar === 'string') output.profileAvatar = value.profileAvatar.slice(0, 512);
  if (typeof value.landingPageId === 'string') {
    const trimmed = value.landingPageId.trim().slice(0, 120);
    output.landingPageId = trimmed || null;
  } else if (value.landingPageId === null) {
    output.landingPageId = null;
  }
  if (Array.isArray(value.sidebarGroups)) {
    const seen = new Set<string>();
    const groups: SidebarGroup[] = [];
    for (const item of value.sidebarGroups) {
      if (!record(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
      if (typeof item.name !== 'string') continue;
      seen.add(item.id);
      const pageIds = Array.isArray(item.pageIds)
        ? Array.from(new Set(item.pageIds.filter((pid): pid is string => typeof pid === 'string' && pid.length > 0))).slice(0, 10_000)
        : [];
      const passwordLock = normalizeSectionPasswordLock(item.passwordLock);
      groups.push({ id: item.id.slice(0, 120), name: item.name.slice(0, 120), pageIds, ...(passwordLock ? { passwordLock } : {}) });
      if (groups.length >= 100) break;
    }
    output.sidebarGroups = dedupeSidebarGroups(groups);
  }
  if (Array.isArray(value.sidebarTabs)) {
    output.sidebarTabs = Array.from(new Set(value.sidebarTabs.filter((tab): tab is string => typeof tab === 'string' && tab.length > 0))).slice(0, 32);
  }
  if (typeof value.sidebarSectionsCollapsedOnStartup === 'boolean') {
    output.sidebarSectionsCollapsedOnStartup = value.sidebarSectionsCollapsedOnStartup;
  }
  if (typeof value.defaultRingtoneId === 'string' && value.defaultRingtoneId.trim()) {
    output.defaultRingtoneId = value.defaultRingtoneId.trim().slice(0, 120);
  }
  return Object.keys(output).length > 0 ? output : undefined;
}

function normalizeCommentReactions(value: unknown): PageComment['reactions'] {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const output: NonNullable<PageComment['reactions']> = [];
  for (const item of value) {
    if (!record(item) || typeof item.emoji !== 'string' || !item.emoji.trim() || isBlockedEmoji(item.emoji)) continue;
    const users = Array.isArray(item.users)
      ? Array.from(new Set(item.users.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.slice(0, 120)))).slice(0, 100)
      : [];
    if (users.length === 0) continue;
    output.push({ emoji: item.emoji.trim().slice(0, 512), users });
    if (output.length >= 100) break;
  }
  return output.length > 0 ? output : undefined;
}

function normalizeCommentAnchor(value: unknown): PageComment['anchor'] {
  if (!record(value)) return undefined;
  if (typeof value.blockId !== 'string' || !value.blockId || typeof value.text !== 'string' || !value.text) return undefined;
  return { blockId: value.blockId.slice(0, 120), text: value.text.slice(0, 500) };
}

/** Safe reusable cover reference: a local asset hash or an http(s) URL only. */
export function isSafeCoverReference(value: string): boolean {
  return /^(asset:[a-f0-9]{64}|https?:\/\/)/i.test(value.trim());
}

export function normalizeCoverAlbumList(value: unknown): CoverAlbumEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const output: CoverAlbumEntry[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const cover = typeof item.cover === 'string' ? item.cover.trim() : '';
    if (!cover || cover.length > 4096 || !isSafeCoverReference(cover)) continue;
    const key = cover.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 120) : '';
    output.push({
      id: typeof item.id === 'string' && item.id ? item.id.slice(0, 120) : 'cover-' + (output.length + 1),
      name: name || 'Cover',
      cover,
      source: item.source === 'upload' ? 'upload' : 'link',
      addedAt: typeof item.addedAt === 'number' && Number.isFinite(item.addedAt) ? item.addedAt : 0,
    });
    if (output.length >= 2000) break;
  }
  return output;
}

export function normalizeCustomEmojiList(value: unknown): CustomEmojiEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const output: CustomEmojiEntry[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const rawName = typeof item.name === 'string' ? item.name.trim().slice(0, 40) : '';
    const rawIcon = typeof item.icon === 'string' ? item.icon.trim() : '';
    if (!rawName || !isSafeCustomEmojiIcon(rawIcon)) continue;
    const key = rawName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push({
      name: rawName,
      icon: rawIcon,
      addedAt: typeof item.addedAt === 'number' && Number.isFinite(item.addedAt) ? item.addedAt : 0,
    });
    if (output.length >= 500) break;
  }
  return output;
}

const ASSET_REF_RE = /^asset:[a-f0-9]{64}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function normalizeCustomRingtoneList(value: unknown): CustomRingtoneEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const output: CustomRingtoneEntry[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const asset = typeof item.asset === 'string' ? item.asset.trim() : '';
    if (!ASSET_REF_RE.test(asset)) continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 120) : `ring-${output.length + 1}`;
    if (seen.has(id) || seen.has(asset.toLowerCase())) continue;
    const mime = typeof item.mime === 'string' ? item.mime.trim().toLowerCase() : '';
    if (!mime || (!ALLOWED_RINGTONE_MIME.has(mime) && !mime.startsWith('audio/'))) continue;
    const size = typeof item.size === 'number' && Number.isFinite(item.size) ? Math.floor(item.size) : 0;
    if (size <= 0 || size > MAX_RINGTONE_SIZE) continue;
    seen.add(id);
    seen.add(asset.toLowerCase());
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 80) : '';
    const durationSec = typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec >= 0 && item.durationSec <= 600
      ? Math.round(item.durationSec * 10) / 10
      : undefined;
    output.push({
      id,
      name: name || 'Custom ringtone',
      asset,
      mime: mime.slice(0, 80),
      size,
      ...(durationSec !== undefined ? { durationSec } : {}),
      addedAt: typeof item.addedAt === 'number' && Number.isFinite(item.addedAt) ? item.addedAt : 0,
    });
    if (output.length >= MAX_CUSTOM_RINGTONES) break;
  }
  return output;
}

function normalizeCalendarAttachments(value: unknown): CalendarAttachment[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const seen = new Set<string>();
  const output: CalendarAttachment[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const asset = typeof item.asset === 'string' ? item.asset.trim() : '';
    if (!ASSET_REF_RE.test(asset) || seen.has(asset.toLowerCase())) continue;
    seen.add(asset.toLowerCase());
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 120) : `att-${output.length + 1}`;
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 160) : 'Attachment';
    const mime = typeof item.mime === 'string' && item.mime.trim() ? item.mime.trim().slice(0, 120) : 'application/octet-stream';
    const size = typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0 ? Math.floor(item.size) : 0;
    output.push({ id, name, asset, mime, size });
    if (output.length >= 20) break;
  }
  return output.length > 0 ? output : undefined;
}

export function normalizeCalendarEventList(value: unknown): CalendarEventEntry[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const output: CalendarEventEntry[] = [];
  for (const item of value) {
    if (!record(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 120) : '';
    if (!id || seen.has(id)) continue;
    const startDate = typeof item.startDate === 'string' ? item.startDate.trim() : '';
    if (!ISO_DATE_RE.test(startDate)) continue;
    seen.add(id);
    const kind = item.kind === 'reminder' ? 'reminder' : 'event';
    const rawEndDate = typeof item.endDate === 'string' ? item.endDate.trim() : startDate;
    const endDate = ISO_DATE_RE.test(rawEndDate) && rawEndDate >= startDate ? rawEndDate : startDate;
    const allDay = kind === 'event' ? boolean(item.allDay) : false;
    const startTime = !allDay && typeof item.startTime === 'string' && TIME_HM_RE.test(item.startTime.trim())
      ? item.startTime.trim()
      : undefined;
    const endTime = kind === 'event' && !allDay && typeof item.endTime === 'string' && TIME_HM_RE.test(item.endTime.trim())
      ? item.endTime.trim()
      : undefined;
    const rawIcon = typeof item.icon === 'string' ? item.icon.trim() : '';
    const icon = rawIcon && isSafeCustomEmojiIcon(rawIcon) ? rawIcon : undefined;
    const color = typeof item.color === 'string' && CALENDAR_COLOR_IDS.has(item.color) ? item.color : 'blue';
    const rawVideo = typeof item.videoUrl === 'string' ? item.videoUrl.trim().slice(0, 1024) : '';
    const videoUrl = /^https?:\/\/\S+$/i.test(rawVideo) ? rawVideo : undefined;
    const alertMinutes = item.alertMinutes === null || item.alertMinutes === undefined
      ? null
      : typeof item.alertMinutes === 'number' && Number.isFinite(item.alertMinutes) && item.alertMinutes >= 0 && item.alertMinutes <= 525_600
        ? Math.floor(item.alertMinutes)
        : null;
    const repeatUnit = item.repeatUnit === 'day' || item.repeatUnit === 'week' || item.repeatUnit === 'month' || item.repeatUnit === 'year'
      ? item.repeatUnit
      : 'none';
    const repeatInterval = typeof item.repeatInterval === 'number' && Number.isFinite(item.repeatInterval)
      ? Math.max(1, Math.min(365, Math.floor(item.repeatInterval)))
      : 1;
    const alertStyle = item.alertStyle === 'fullscreen_short' || item.alertStyle === 'fullscreen_long'
      ? item.alertStyle
      : 'notification';
    const ringtoneId = typeof item.ringtoneId === 'string' && item.ringtoneId.trim()
      ? item.ringtoneId.trim().slice(0, 120)
      : DEFAULT_RINGTONE_ID;
    const participants = Array.isArray(item.participants)
      ? Array.from(new Set(item.participants.filter((p): p is string => typeof p === 'string' && p.trim().length > 0).map((p) => p.trim().slice(0, 80)))).slice(0, 50)
      : undefined;
    const attachments = normalizeCalendarAttachments(item.attachments);
    const title = text(item.title).trim().slice(0, 240) || (kind === 'reminder' ? 'Untitled reminder' : 'Untitled event');
    const location = typeof item.location === 'string' && item.location.trim() ? item.location.trim().slice(0, 240) : undefined;
    const timezone = typeof item.timezone === 'string' && item.timezone.trim() ? item.timezone.trim().slice(0, 80) : undefined;
    const notes = typeof item.notes === 'string' && item.notes.trim() ? item.notes.slice(0, 20_000) : undefined;
    const linkedPageId = typeof item.linkedPageId === 'string' && item.linkedPageId.trim() ? item.linkedPageId.trim().slice(0, 120) : null;
    output.push({
      id,
      kind,
      title,
      ...(icon ? { icon } : {}),
      color,
      allDay,
      startDate,
      ...(startTime ? { startTime } : {}),
      endDate,
      ...(endTime ? { endTime } : {}),
      ...(timezone ? { timezone } : {}),
      ...(location ? { location } : {}),
      ...(videoUrl ? { videoUrl } : {}),
      alertMinutes,
      repeatUnit,
      repeatInterval,
      alertStyle,
      ringtoneId,
      ...(notes ? { notes } : {}),
      ...(linkedPageId ? { linkedPageId } : {}),
      ...(participants && participants.length > 0 ? { participants } : {}),
      ...(attachments ? { attachments } : {}),
      ...(kind === 'reminder' && boolean(item.completed) ? { completed: true } : {}),
      createdAt: number(item.createdAt),
      updatedAt: number(item.updatedAt),
    });
    if (output.length >= 2000) break;
  }
  return output;
}

export function normalizeWorkspaceSnapshot(value: unknown): WorkspaceSnapshot {
  const source = record(value) ? value : {};
  const pages = Array.isArray(source.pages) ? source.pages.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id) return [];
    return [{
      id: item.id, title: text(item.title), icon: text(item.icon), cover: typeof item.cover === 'string' ? item.cover : null,
      coverPosition: typeof item.coverPosition === 'string' ? item.coverPosition : null,
      parentId: typeof item.parentId === 'string' ? item.parentId : null, position: number(item.position),
      favorite: boolean(item.favorite), fontStyle: item.fontStyle === 'serif' || item.fontStyle === 'mono' ? item.fontStyle : 'default',
      smallText: boolean(item.smallText), fullWidth: boolean(item.fullWidth), locked: boolean(item.locked),
      pageDiscussions: item.pageDiscussions === undefined || item.pageDiscussions === null ? true : boolean(item.pageDiscussions),
      showBacklinks: item.showBacklinks === undefined || item.showBacklinks === null ? true : boolean(item.showBacklinks),
      layout: normalizePageLayout(item.layout),
      revision: number(item.revision, 1), createdAt: number(item.createdAt), updatedAt: number(item.updatedAt),
      trashedAt: typeof item.trashedAt === 'number' ? item.trashedAt : null, hiddenInTree: boolean(item.hiddenInTree),
    } satisfies PageRecord];
  }).slice(0, 100_000) : [];
  const pageIds = new Set(pages.map((page) => page.id));
  const blocks = Array.isArray(source.blocks) ? source.blocks.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id || typeof item.pageId !== 'string' || !pageIds.has(item.pageId)) return [];
    if (typeof item.kind !== 'string' || !BLOCK_KINDS.has(item.kind)) return [];
    return [{
      id: item.id, pageId: item.pageId, kind: item.kind as BlockRecord['kind'], content: sanitizeContent(text(item.content)), checked: boolean(item.checked),
      data: record(item.data) ? item.data : {}, position: number(item.position), revision: number(item.revision, 1),
      createdAt: number(item.createdAt), updatedAt: number(item.updatedAt),
    } satisfies BlockRecord];
  }).slice(0, 1_000_000) : [];
  const databases = Array.isArray(source.databases) ? source.databases.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id) return [];
    const columns = Array.isArray(item.columns) ? item.columns.flatMap((column) => {
      if (!record(column) || typeof column.id !== 'string' || typeof column.name !== 'string' || typeof column.type !== 'string') return [];
      return [{ ...column, id: column.id, name: column.name, type: column.type } as unknown as DatabaseColumn];
    }) : [];
    // A database bound to a page that no longer exists is an orphan left by an
    // older browser/mobile page-delete path. Drop it instead of nulling its
    // pageId, which used to surface it in the sidebar as an undeletable
    // "Untitled database". Genuinely standalone databases (CSV/Notion imports)
    // carry pageId null and are preserved.
    const pageId = typeof item.pageId === 'string' && item.pageId ? item.pageId : null;
    if (pageId && !pageIds.has(pageId)) return [];
    return [{
      id: item.id, name: text(item.name), description: text(item.description), icon: text(item.icon),
      pageId,
      viewType: item.viewType === 'board' || item.viewType === 'gallery' || item.viewType === 'list' || item.viewType === 'calendar' || item.viewType === 'timeline' || item.viewType === 'feed' ? item.viewType : 'table',
      viewConfig: record(item.viewConfig) ? item.viewConfig : {}, position: number(item.position), columns,
      createdAt: number(item.createdAt), updatedAt: number(item.updatedAt),
    } satisfies DatabaseRecord];
  }).slice(0, 100_000) : [];
  const databaseIds = new Set(databases.map((database) => database.id));
  const databaseRows = Array.isArray(source.databaseRows) ? source.databaseRows.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id || typeof item.databaseId !== 'string' || !databaseIds.has(item.databaseId)) return [];
    return [{
      id: item.id, databaseId: item.databaseId, pageId: typeof item.pageId === 'string' && pageIds.has(item.pageId) ? item.pageId : null,
      cells: record(item.cells) ? item.cells as DatabaseRowRecord['cells'] : {}, cover: typeof item.cover === 'string' ? item.cover : null,
      icon: typeof item.icon === 'string' ? item.icon : null, position: number(item.position), revision: number(item.revision, 1),
      createdAt: number(item.createdAt), updatedAt: number(item.updatedAt),
    } satisfies DatabaseRowRecord];
  }).slice(0, 1_000_000) : [];
  const comments = Array.isArray(source.comments) ? source.comments.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !item.id || typeof item.pageId !== 'string' || !pageIds.has(item.pageId)) return [];
    const reactions = normalizeCommentReactions(item.reactions);
    const anchor = normalizeCommentAnchor(item.anchor);
    return [{
      id: item.id, pageId: item.pageId, parentId: typeof item.parentId === 'string' ? item.parentId : null,
      content: sanitizeContent(text(item.content)), resolved: boolean(item.resolved),
      ...(reactions ? { reactions } : {}),
      ...(anchor ? { anchor } : {}),
      createdAt: number(item.createdAt), updatedAt: number(item.updatedAt),
    } satisfies PageComment];
  }).slice(0, 1_000_000) : [];
  const assets = Array.isArray(source.assets) ? source.assets.flatMap((item) => {
    if (!record(item) || typeof item.id !== 'string' || !/^[a-f0-9]{64}$/.test(item.id)) return [];
    if (typeof item.mime !== 'string' || !Number.isSafeInteger(item.size) || Number(item.size) < 0 || Number(item.size) > ASSET_SIZE_LIMIT) return [];
    if (!Array.isArray(item.chunks) || item.chunks.length > ASSET_CHUNK_LIMIT) return [];
    if (item.size === 0) {
      if (item.chunks.some((chunk) => chunk !== '')) return [];
      return [{ id: item.id, mime: item.mime.slice(0, 120), size: 0, chunks: item.chunks.length ? [''] : [] } satisfies WorkspaceAsset];
    }
    if (item.chunks.length === 0 || item.chunks.some((chunk) => typeof chunk !== 'string' || chunk.length > ASSET_CHUNK_BASE64_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk))) return [];
    return [{
      id: item.id,
      mime: item.mime.slice(0, 120),
      size: Number(item.size),
      chunks: (item.chunks as string[]).slice(0, ASSET_CHUNK_LIMIT),
    } satisfies WorkspaceAsset];
  }).slice(0, 100_000) : [];
  const home = normalizeHomeSettings(source.home);
  const customEmoji = normalizeCustomEmojiList(source.customEmoji);
  const coverAlbum = normalizeCoverAlbumList(source.coverAlbum);
  const customRingtones = normalizeCustomRingtoneList(source.customRingtones);
  const calendarEvents = normalizeCalendarEventList(source.calendarEvents);
  const workspaceSettings = normalizeWorkspaceSettings(source.workspaceSettings);
  return {
    pages, blocks, databases, databaseRows, comments, assets,
    ...(home ? { home } : {}),
    ...(customEmoji !== undefined ? { customEmoji } : {}),
    ...(coverAlbum !== undefined ? { coverAlbum } : {}),
    ...(customRingtones !== undefined ? { customRingtones } : {}),
    ...(calendarEvents !== undefined ? { calendarEvents } : {}),
    ...(workspaceSettings ? { workspaceSettings } : {}),
  };
}

function equal(first: unknown, second: unknown): boolean {
  if (first === second) return true;
  if (first === null || second === null || typeof first !== 'object' || typeof second !== 'object') return false;
  return JSON.stringify(first) === JSON.stringify(second);
}

function setFields(target: YMap, values: Record<string, unknown>, excluded: string[] = []): void {
  for (const [key, value] of Object.entries(values)) {
    if (excluded.includes(key) || value === undefined) continue;
    if (!target.has(key) || !equal(target.get(key), value)) target.set(key, value);
  }
}

function ensureMap(parent: YMap, key: string): YMap {
  const current = parent.get(key);
  if (current instanceof Y.Map) return current as YMap;
  const next = new Y.Map<unknown>();
  parent.set(key, next);
  return next;
}

function ensureText(parent: YMap, key: string): Y.Text {
  const current = parent.get(key);
  if (current instanceof Y.Text) return current;
  const next = new Y.Text();
  parent.set(key, next);
  return next;
}

function updateText(target: Y.Text, next: string): void {
  const previous = target.toString();
  if (previous === next) return;
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < previous.length - prefix && suffix < next.length - prefix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix += 1;
  target.delete(prefix, previous.length - prefix - suffix);
  target.insert(prefix, next.slice(prefix, next.length - suffix));
}

function updateStringArray(target: Y.Array<string>, next: string[]): void {
  const previous = target.toArray();
  if (equal(previous, next)) return;
  let prefix = 0;
  while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < previous.length - prefix && suffix < next.length - prefix && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix += 1;
  target.delete(prefix, previous.length - prefix - suffix);
  if (prefix < next.length - suffix) target.insert(prefix, next.slice(prefix, next.length - suffix));
}

function entityMap(doc: Y.Doc, key: string): YMap {
  const current = doc.getMap<YMap>(key);
  return current as unknown as YMap;
}

function removeMissing(target: YMap, ids: Set<string>): void {
  for (const key of Array.from(target.keys())) if (!ids.has(key)) target.delete(key);
}

export function applySnapshotToDoc(doc: Y.Doc, input: WorkspaceSnapshot): void {
  const snapshot = normalizeWorkspaceSnapshot(input);
  doc.transact(() => {
    const pages = entityMap(doc, 'pages');
    removeMissing(pages, new Set(snapshot.pages.map((page) => page.id)));
    for (const page of snapshot.pages) {
      const target = ensureMap(pages, page.id);
      const { title: _title, ...fields } = page;
      setFields(target, fields as unknown as Record<string, unknown>);
      updateText(ensureText(target, 'title'), page.title);
    }

    const blocks = entityMap(doc, 'blocks');
    removeMissing(blocks, new Set(snapshot.blocks.map((block) => block.id)));
    for (const block of snapshot.blocks) {
      const target = ensureMap(blocks, block.id);
      const { content: _content, data, ...fields } = block;
      setFields(target, fields as unknown as Record<string, unknown>);
      updateText(ensureText(target, 'content'), block.content);
      const dataMap = ensureMap(target, 'data');
      for (const key of Array.from(dataMap.keys())) if (!(key in data)) dataMap.delete(key);
      for (const [key, value] of Object.entries(data)) if (!dataMap.has(key) || !equal(dataMap.get(key), value)) dataMap.set(key, value);
    }

    const databases = entityMap(doc, 'databases');
    removeMissing(databases, new Set(snapshot.databases.map((database) => database.id)));
    for (const database of snapshot.databases) {
      const target = ensureMap(databases, database.id);
      const { columns, ...fields } = database;
      setFields(target, fields as unknown as Record<string, unknown>);
      const columnMap = ensureMap(target, 'columns');
      removeMissing(columnMap, new Set(columns.map((column) => column.id)));
      for (const column of columns) setFields(ensureMap(columnMap, column.id), column as unknown as Record<string, unknown>);
      let order = target.get('columnOrder');
      if (!(order instanceof Y.Array)) {
        order = new Y.Array<string>();
        target.set('columnOrder', order);
      }
      updateStringArray(order as Y.Array<string>, columns.map((column) => column.id));
    }

    const rows = entityMap(doc, 'databaseRows');
    removeMissing(rows, new Set(snapshot.databaseRows.map((row) => row.id)));
    for (const row of snapshot.databaseRows) {
      const target = ensureMap(rows, row.id);
      const { cells, ...fields } = row;
      setFields(target, fields as unknown as Record<string, unknown>);
      const cellMap = ensureMap(target, 'cells');
      for (const key of Array.from(cellMap.keys())) if (!(key in cells)) cellMap.delete(key);
      for (const [key, value] of Object.entries(cells)) if (!cellMap.has(key) || !equal(cellMap.get(key), value)) cellMap.set(key, value);
    }

    const comments = entityMap(doc, 'comments');
    removeMissing(comments, new Set(snapshot.comments.map((comment) => comment.id)));
    for (const comment of snapshot.comments) {
      const target = ensureMap(comments, comment.id);
      setFields(target, comment as unknown as Record<string, unknown>);
      if (!comment.reactions && target.has('reactions')) target.delete('reactions');
      if (!comment.anchor && target.has('anchor')) target.delete('anchor');
    }

    const assets = entityMap(doc, 'assets');
    const activeAssetIds = new Set((snapshot.assets ?? []).map((asset) => asset.id));
    removeMissing(assets, activeAssetIds);
    // Chunk payloads live in a ROOT-level map keyed by `<assetId>:<index>`.
    // Two peers uploading the same asset concurrently would otherwise each
    // create the same nested `chunks` Y.Map and one whole subtree would lose;
    // root-level types always merge, so distinct chunks are never discarded.
    const chunkStore = doc.getMap<unknown>('assetChunks') as unknown as YMap;
    for (const asset of snapshot.assets ?? []) {
      const target = ensureMap(assets, asset.id);
      setFields(target, { mime: asset.mime, size: asset.size });
      asset.chunks.forEach((chunk, index) => {
        if (!chunk) return;
        const key = `${asset.id}:${index}`;
        if (!chunkStore.has(key) || chunkStore.get(key) !== chunk) chunkStore.set(key, chunk);
      });
    }
    // Garbage-collect chunks belonging to deleted assets so the CRDT doc never leaks orphaned binaries.
    // Keep all chunks of active assets so a peer with a partial upload never deletes chunks uploaded by another peer.
    for (const key of Array.from(chunkStore.keys())) {
      const sep = key.lastIndexOf(':');
      const ownerId = sep > 0 ? key.slice(0, sep) : key;
      if (!activeAssetIds.has(ownerId)) chunkStore.delete(key);
    }

    if (snapshot.home) {
      const home = doc.getMap<unknown>('home') as unknown as YMap;
      updateText(ensureText(home, 'greeting'), snapshot.home.greeting);
      updateText(ensureText(home, 'quickNote'), snapshot.home.quickNote);
      // The icon is a single choice, so last-write-wins on the home map field
      // (a Y.Text would merge two concurrently picked emoji into nonsense).
      if (snapshot.home.icon !== undefined && home.get('icon') !== snapshot.home.icon) home.set('icon', snapshot.home.icon);
      const widgets = ensureMap(home, 'widgets');
      removeMissing(widgets, new Set(snapshot.home.widgets.map((widget) => widget.id)));
      for (const widget of snapshot.home.widgets) setFields(ensureMap(widgets, widget.id), widget as unknown as Record<string, unknown>);
      let order = home.get('widgetOrder');
      if (!(order instanceof Y.Array)) {
        order = new Y.Array<string>();
        home.set('widgetOrder', order);
      }
      updateStringArray(order as Y.Array<string>, snapshot.home.widgets.map((widget) => widget.id));
    }

    if (snapshot.customEmoji !== undefined) {
      const emojiMap = entityMap(doc, 'customEmoji');
      const keys = new Set<string>();
      for (const entry of snapshot.customEmoji) {
        const key = entry.name.toLowerCase();
        keys.add(key);
        setFields(ensureMap(emojiMap, key), { name: entry.name, icon: entry.icon, addedAt: entry.addedAt });
      }
      removeMissing(emojiMap, keys);
      const meta = doc.getMap<unknown>('meta');
      if (meta.get('hasCustomEmoji') !== true) meta.set('hasCustomEmoji', true);
    }

    if (snapshot.coverAlbum !== undefined) {
      const albumMap = entityMap(doc, 'coverAlbum');
      const keys = new Set<string>();
      for (const entry of snapshot.coverAlbum) {
        keys.add(entry.id);
        setFields(ensureMap(albumMap, entry.id), { name: entry.name, cover: entry.cover, source: entry.source, addedAt: entry.addedAt });
      }
      removeMissing(albumMap, keys);
      const meta = doc.getMap<unknown>('meta');
      if (meta.get('hasCoverAlbum') !== true) meta.set('hasCoverAlbum', true);
    }

    if (snapshot.customRingtones !== undefined) {
      const ringMap = entityMap(doc, 'customRingtones');
      const keys = new Set<string>();
      for (const entry of snapshot.customRingtones) {
        keys.add(entry.id);
        setFields(ensureMap(ringMap, entry.id), entry as unknown as Record<string, unknown>);
      }
      removeMissing(ringMap, keys);
      const meta = doc.getMap<unknown>('meta');
      if (meta.get('hasCustomRingtones') !== true) meta.set('hasCustomRingtones', true);
    }

    if (snapshot.calendarEvents !== undefined) {
      const calMap = entityMap(doc, 'calendarEvents');
      const keys = new Set<string>();
      for (const entry of snapshot.calendarEvents) {
        keys.add(entry.id);
        const target = ensureMap(calMap, entry.id);
        const raw = entry as unknown as Record<string, unknown>;
        for (const existingKey of Array.from(target.keys())) {
          if (!(existingKey in raw) || raw[existingKey] === undefined) target.delete(existingKey);
        }
        setFields(target, raw);
      }
      removeMissing(calMap, keys);
      const meta = doc.getMap<unknown>('meta');
      if (meta.get('hasCalendarEvents') !== true) meta.set('hasCalendarEvents', true);
    }

    if (snapshot.workspaceSettings) {
      const wsMap = doc.getMap<unknown>('workspaceSettings') as unknown as YMap;
      const { sidebarGroups, ...restSettings } = snapshot.workspaceSettings;
      setFields(wsMap, restSettings as unknown as Record<string, unknown>);
      if (sidebarGroups !== undefined) {
        // Store sections, page memberships, and section password locks in flat top-level
        // Y.Maps (not nested Y.Maps or one LWW wsMap key) so a newly-pairing device with
        // a default unlocked "Private" section can NEVER overwrite an existing peer's
        // custom sections or password locks, regardless of Yjs clientID ordering.
        const groupsMap = doc.getMap<unknown>('sidebarGroups') as unknown as YMap;
        const groupPagesMap = doc.getMap<unknown>('sidebarGroupPages') as unknown as YMap;
        const locksMap = doc.getMap<unknown>('sectionLocks') as unknown as YMap;
        const meta = doc.getMap<unknown>('meta');
        const hadGroups = meta.get('hasSidebarGroups') === true;
        const nextIds = new Set(sidebarGroups.map((group) => group.id));
        if (hadGroups) {
          for (const id of Array.from(groupsMap.keys())) {
            if (!nextIds.has(id)) {
              groupsMap.delete(id);
              if (locksMap.has(id)) locksMap.delete(id);
              const prefix = `${id}::`;
              for (const key of Array.from(groupPagesMap.keys())) {
                if (key.startsWith(prefix)) groupPagesMap.delete(key);
              }
            }
          }
        }
        sidebarGroups.forEach((group, index) => {
          const existed = groupsMap.has(group.id);
          const nextMeta = { id: group.id, name: group.name, order: index };
          if (!equal(groupsMap.get(group.id), nextMeta)) groupsMap.set(group.id, nextMeta);
          const prefix = `${group.id}::`;
          const nextPageKeys = new Set(group.pageIds.map((pid) => `${prefix}${pid}`));
          if (existed) {
            for (const key of Array.from(groupPagesMap.keys())) {
              if (key.startsWith(prefix) && !nextPageKeys.has(key)) groupPagesMap.delete(key);
            }
          }
          for (const key of nextPageKeys) {
            if (groupPagesMap.get(key) !== true) groupPagesMap.set(key, true);
          }
          if (group.passwordLock) {
            if (!equal(locksMap.get(group.id), group.passwordLock)) locksMap.set(group.id, group.passwordLock);
          } else if (existed && locksMap.has(group.id)) {
            locksMap.delete(group.id);
          }
        });
        if (!hadGroups) meta.set('hasSidebarGroups', true);
      }
    }
  }, 'local-snapshot');
}

function pageFromMap(id: string, value: YMap): PageRecord | null {
  const title = value.get('title');
  return {
    id, title: title instanceof Y.Text ? title.toString() : text(title), icon: text(value.get('icon')),
    cover: typeof value.get('cover') === 'string' ? value.get('cover') as string : null,
    coverPosition: typeof value.get('coverPosition') === 'string' ? value.get('coverPosition') as string : null,
    parentId: typeof value.get('parentId') === 'string' ? value.get('parentId') as string : null,
    position: number(value.get('position')), favorite: boolean(value.get('favorite')),
    fontStyle: value.get('fontStyle') === 'serif' || value.get('fontStyle') === 'mono' ? value.get('fontStyle') as PageRecord['fontStyle'] : 'default',
    smallText: boolean(value.get('smallText')), fullWidth: boolean(value.get('fullWidth')), locked: boolean(value.get('locked')),
    pageDiscussions: value.has('pageDiscussions') ? boolean(value.get('pageDiscussions')) : true,
    showBacklinks: value.has('showBacklinks') ? boolean(value.get('showBacklinks')) : true,
    layout: normalizePageLayout(value.get('layout')),
    revision: number(value.get('revision'), 1), createdAt: number(value.get('createdAt')), updatedAt: number(value.get('updatedAt')),
    trashedAt: typeof value.get('trashedAt') === 'number' ? value.get('trashedAt') as number : null,
    hiddenInTree: boolean(value.get('hiddenInTree')),
  };
}

function blockFromMap(id: string, value: YMap): BlockRecord | null {
  const content = value.get('content');
  const data = value.get('data');
  const kind = value.get('kind');
  if (typeof kind !== 'string' || !BLOCK_KINDS.has(kind)) return null;
  return {
    id, pageId: text(value.get('pageId')), kind: kind as BlockRecord['kind'],
    content: content instanceof Y.Text ? content.toString() : text(content), checked: boolean(value.get('checked')),
    data: data instanceof Y.Map ? Object.fromEntries((data as YMap).entries()) as Record<string, unknown> : {},
    position: number(value.get('position')), revision: number(value.get('revision'), 1),
    createdAt: number(value.get('createdAt')), updatedAt: number(value.get('updatedAt')),
  };
}

function databaseFromMap(id: string, value: YMap): DatabaseRecord | null {
  const columnsValue = value.get('columns');
  const orderValue = value.get('columnOrder');
  const columns = columnsValue instanceof Y.Map ? columnsValue as YMap : null;
  const order = orderValue instanceof Y.Array ? orderValue.toArray().filter((item): item is string => typeof item === 'string') : columns ? Array.from(columns.keys()) : [];
  return {
    id, name: text(value.get('name')), description: text(value.get('description')), icon: text(value.get('icon')),
    pageId: typeof value.get('pageId') === 'string' ? value.get('pageId') as string : null,
    viewType: value.get('viewType') === 'board' || value.get('viewType') === 'gallery' || value.get('viewType') === 'list' || value.get('viewType') === 'calendar' || value.get('viewType') === 'timeline' || value.get('viewType') === 'feed' ? value.get('viewType') as DatabaseRecord['viewType'] : 'table',
    viewConfig: record(value.get('viewConfig')) ? value.get('viewConfig') as Record<string, unknown> : {}, position: number(value.get('position')),
    columns: order.flatMap((columnId) => {
      const raw = columns?.get(columnId);
      const column = raw instanceof Y.Map ? Object.fromEntries((raw as YMap).entries()) : raw;
      return record(column) ? [column as unknown as DatabaseColumn] : [];
    }), createdAt: number(value.get('createdAt')), updatedAt: number(value.get('updatedAt')),
  };
}

function rowFromMap(id: string, value: YMap): DatabaseRowRecord {
  const cells = value.get('cells');
  return {
    id, databaseId: text(value.get('databaseId')), pageId: typeof value.get('pageId') === 'string' ? value.get('pageId') as string : null,
    cells: cells instanceof Y.Map ? Object.fromEntries(cells.entries()) as DatabaseRowRecord['cells'] : {},
    cover: typeof value.get('cover') === 'string' ? value.get('cover') as string : null,
    icon: typeof value.get('icon') === 'string' ? value.get('icon') as string : null,
    position: number(value.get('position')), revision: number(value.get('revision'), 1),
    createdAt: number(value.get('createdAt')), updatedAt: number(value.get('updatedAt')),
  };
}

function commentFromMap(id: string, value: YMap): PageComment {
  const reactions = normalizeCommentReactions(value.get('reactions'));
  const anchor = normalizeCommentAnchor(value.get('anchor'));
  return {
    id, pageId: text(value.get('pageId')), parentId: typeof value.get('parentId') === 'string' ? value.get('parentId') as string : null,
    content: text(value.get('content')), resolved: boolean(value.get('resolved')),
    ...(reactions ? { reactions } : {}),
    ...(anchor ? { anchor } : {}),
    createdAt: number(value.get('createdAt')), updatedAt: number(value.get('updatedAt')),
  };
}

function homeFromMap(value: YMap): HomeSettings | undefined {
  const greeting = value.get('greeting');
  const quickNote = value.get('quickNote');
  const widgets = value.get('widgets');
  const order = value.get('widgetOrder');
  if (!(greeting instanceof Y.Text) || !(quickNote instanceof Y.Text) || !(widgets instanceof Y.Map)) return undefined;
  const ids = order instanceof Y.Array
    ? order.toArray().filter((item): item is string => typeof item === 'string')
    : Array.from((widgets as YMap).keys());
  const result: HomeWidgetConfig[] = [];
  for (const id of ids) {
    const widget = (widgets as YMap).get(id);
    if (!(widget instanceof Y.Map)) continue;
    const type = widget.get('type');
    const enabled = widget.get('enabled');
    if (typeof type !== 'string' || !HOME_WIDGET_TYPES.has(type as HomeWidgetConfig['type']) || typeof enabled !== 'boolean') continue;
    result.push({ id, type: type as HomeWidgetConfig['type'], enabled });
  }
  return normalizeHomeSettings({
    greeting: greeting.toString(),
    quickNote: quickNote.toString(),
    widgets: result,
    icon: typeof value.get('icon') === 'string' ? value.get('icon') : undefined,
  });
}

function assetFromMap(doc: Y.Doc, id: string, value: YMap): WorkspaceAsset | null {
  const mime = value.get('mime');
  const size = value.get('size');
  if (typeof mime !== 'string' || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > ASSET_SIZE_LIMIT) return null;
  // Root-level chunk store merges across peers; fall back to the legacy nested map.
  const entries: Array<[string, unknown]> = [];
  for (const [key, chunk] of doc.getMap<unknown>('assetChunks').entries()) {
    if (typeof key === 'string' && key.startsWith(`${id}:`)) entries.push([key.slice(id.length + 1), chunk]);
  }
  if (entries.length === 0) {
    const legacy = value.get('chunks');
    if (legacy instanceof Y.Map) for (const [key, chunk] of (legacy as YMap).entries()) entries.push([String(key), chunk]);
  }
  if (entries.length > ASSET_CHUNK_LIMIT) return null;
  if (entries.some(([key, chunk]) => !/^(0|[1-9][0-9]*)$/.test(key) || Number(key) > ASSET_CHUNK_LIMIT - 1 || typeof chunk !== 'string' || chunk.length > ASSET_CHUNK_BASE64_MAX || !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk))) return null;
  const normalizedIndexes = new Set(entries.map(([key]) => Number(key)));
  if (normalizedIndexes.size !== entries.length) return null;
  if (size === 0) return entries.length === 0 ? { id, mime, size, chunks: [] } : null;
  const values: string[] = [];
  for (const [key, chunk] of entries.sort((first, second) => Number(first[0]) - Number(second[0]))) {
    const index = Number(key);
    while (values.length < index) values.push('');
    values[index] = chunk as string;
  }
  return { id, mime, size, chunks: values };
}

export function snapshotFromDoc(doc: Y.Doc): WorkspaceSnapshot {
  const snapshot: WorkspaceSnapshot = { pages: [], blocks: [], databases: [], databaseRows: [], comments: [], assets: [] };
  for (const [id, value] of entityMap(doc, 'pages').entries()) if (value instanceof Y.Map) {
    const page = pageFromMap(id, value as YMap);
    if (page) snapshot.pages.push(page);
  }
  for (const [id, value] of entityMap(doc, 'blocks').entries()) if (value instanceof Y.Map) {
    const block = blockFromMap(id, value as YMap);
    if (block) snapshot.blocks.push(block);
  }
  for (const [id, value] of entityMap(doc, 'databases').entries()) if (value instanceof Y.Map) {
    const database = databaseFromMap(id, value as YMap);
    if (database) snapshot.databases.push(database);
  }
  for (const [id, value] of entityMap(doc, 'databaseRows').entries()) if (value instanceof Y.Map) snapshot.databaseRows.push(rowFromMap(id, value as YMap));
  for (const [id, value] of entityMap(doc, 'comments').entries()) if (value instanceof Y.Map) snapshot.comments.push(commentFromMap(id, value as YMap));
  for (const [id, value] of entityMap(doc, 'assets').entries()) if (value instanceof Y.Map) {
    const asset = assetFromMap(doc, id, value as YMap);
    if (asset) snapshot.assets!.push(asset);
  }
  const home = homeFromMap(doc.getMap<unknown>('home') as unknown as YMap);
  if (home) snapshot.home = home;
  const emojiEntries: CustomEmojiEntry[] = [];
  for (const value of entityMap(doc, 'customEmoji').values()) {
    if (!(value instanceof Y.Map)) continue;
    const entry = value as YMap;
    const name = text(entry.get('name')).trim();
    const icon = text(entry.get('icon')).trim();
    if (name && isSafeCustomEmojiIcon(icon)) {
      emojiEntries.push({ name, icon, addedAt: number(entry.get('addedAt')) });
    }
  }
  const hasCustomEmoji = doc.getMap<unknown>('meta').get('hasCustomEmoji') === true;
  if (emojiEntries.length > 0 || hasCustomEmoji) {
    snapshot.customEmoji = emojiEntries.sort((left, right) => right.addedAt - left.addedAt);
  }
  const albumEntries: CoverAlbumEntry[] = [];
  for (const [id, value] of entityMap(doc, 'coverAlbum').entries()) {
    if (!(value instanceof Y.Map)) continue;
    const entry = value as YMap;
    const cover = text(entry.get('cover')).trim();
    if (!cover || !isSafeCoverReference(cover)) continue;
    const name = text(entry.get('name')).trim();
    albumEntries.push({ id, name: name || 'Cover', cover, source: entry.get('source') === 'upload' ? 'upload' : 'link', addedAt: number(entry.get('addedAt')) });
  }
  const hasCoverAlbum = doc.getMap<unknown>('meta').get('hasCoverAlbum') === true;
  if (albumEntries.length > 0 || hasCoverAlbum) {
    snapshot.coverAlbum = albumEntries.sort((left, right) => right.addedAt - left.addedAt || left.id.localeCompare(right.id));
  }
  const rawRingtones: unknown[] = [];
  for (const [id, value] of entityMap(doc, 'customRingtones').entries()) {
    if (!(value instanceof Y.Map)) continue;
    rawRingtones.push({ ...Object.fromEntries((value as YMap).entries()), id });
  }
  const ringEntries = normalizeCustomRingtoneList(rawRingtones) ?? [];
  const hasCustomRingtones = doc.getMap<unknown>('meta').get('hasCustomRingtones') === true;
  if (ringEntries.length > 0 || hasCustomRingtones) {
    snapshot.customRingtones = ringEntries.sort((left, right) => right.addedAt - left.addedAt || left.id.localeCompare(right.id));
  }
  const rawCalendar: unknown[] = [];
  for (const [id, value] of entityMap(doc, 'calendarEvents').entries()) {
    if (!(value instanceof Y.Map)) continue;
    rawCalendar.push({ ...Object.fromEntries((value as YMap).entries()), id });
  }
  const calEntries = normalizeCalendarEventList(rawCalendar) ?? [];
  const hasCalendarEvents = doc.getMap<unknown>('meta').get('hasCalendarEvents') === true;
  if (calEntries.length > 0 || hasCalendarEvents) {
    snapshot.calendarEvents = calEntries.sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
  }
  const wsMap = doc.getMap<unknown>('workspaceSettings') as unknown as YMap;
  const groupsMap = doc.getMap<unknown>('sidebarGroups') as unknown as YMap;
  const groupPagesMap = doc.getMap<unknown>('sidebarGroupPages') as unknown as YMap;
  const locksMap = doc.getMap<unknown>('sectionLocks') as unknown as YMap;
  const hasSidebarGroups = doc.getMap<unknown>('meta').get('hasSidebarGroups') === true;
  const rawWs: Record<string, unknown> = wsMap.size > 0 ? Object.fromEntries(wsMap.entries()) : {};
  if (groupsMap.size > 0 || hasSidebarGroups) {
    const pagesByGroup = new Map<string, string[]>();
    for (const [key, flag] of groupPagesMap.entries()) {
      if (flag !== true) continue;
      const sep = key.indexOf('::');
      if (sep <= 0) continue;
      const gid = key.slice(0, sep);
      const pid = key.slice(sep + 2);
      if (!pid) continue;
      const bucket = pagesByGroup.get(gid);
      if (bucket) bucket.push(pid); else pagesByGroup.set(gid, [pid]);
    }
    const entries: Array<{ order: number; group: SidebarGroup }> = [];
    for (const [id, value] of groupsMap.entries()) {
      let name = '';
      let order = 0;
      let legacyPageIds: string[] = [];
      let legacyLock: SidebarGroup['passwordLock'];
      if (value instanceof Y.Map) {
        const entry = value as YMap;
        name = text(entry.get('name')).trim();
        order = number(entry.get('order'), 0);
        const pageIdMap = entry.get('pageIds');
        legacyPageIds = pageIdMap instanceof Y.Map
          ? Array.from((pageIdMap as YMap).entries()).filter(([, flag]) => flag === true).map(([pid]) => String(pid))
          : Array.isArray(pageIdMap)
            ? pageIdMap.filter((pid): pid is string => typeof pid === 'string' && pid.length > 0)
            : [];
        legacyLock = normalizeSectionPasswordLock(entry.get('passwordLock'));
      } else if (record(value)) {
        name = text(value.name).trim();
        order = number(value.order, 0);
      }
      if (!name) continue;
      const flatPages = pagesByGroup.get(id) ?? [];
      const pageIds = Array.from(new Set([...flatPages, ...legacyPageIds])).sort();
      const passwordLock = normalizeSectionPasswordLock(locksMap.get(id)) ?? legacyLock;
      entries.push({
        order,
        group: { id, name, pageIds, ...(passwordLock ? { passwordLock } : {}) },
      });
    }
    rawWs.sidebarGroups = entries
      .sort((a, b) => a.order - b.order || a.group.id.localeCompare(b.group.id))
      .map((entry) => entry.group);
  }
  if (Object.keys(rawWs).length > 0) {
    const workspaceSettings = normalizeWorkspaceSettings(rawWs);
    if (workspaceSettings) snapshot.workspaceSettings = workspaceSettings;
  }
  // Y.Map iteration order is client-local; sort every entity list so two
  // converged peers serialize byte-identical snapshots.
  snapshot.pages.sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  snapshot.blocks.sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  snapshot.databases.sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  snapshot.databaseRows.sort((left, right) => left.position - right.position || left.id.localeCompare(right.id));
  snapshot.comments.sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
  snapshot.assets?.sort((left, right) => left.id.localeCompare(right.id));
  return normalizeWorkspaceSnapshot(snapshot);
}
