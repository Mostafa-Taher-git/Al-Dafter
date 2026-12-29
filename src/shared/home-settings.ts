import type {
  HomeFavoriteSort,
  HomeFavoritesPreferences,
  HomePageDisplayStyle,
  HomeQuickNoteArchiveAfter,
  HomeQuickNoteDestination,
  HomeQuickNotesPreferences,
  HomeRecentPreferences,
  HomeRecentSort,
  HomeSettings,
  HomeTasksDisplayStyle,
  HomeTasksPreferences,
  HomeTasksSort,
  HomeTasksSource,
  HomeWidgetConfig,
  NewBlockInput,
} from './types.js';

const HOME_WIDGET_TYPES = new Set<HomeWidgetConfig['type']>(['recent', 'tasks', 'quickNote', 'favorites']);
const PAGE_DISPLAY_STYLES = new Set<HomePageDisplayStyle>(['cards', 'compact', 'list']);
const RECENT_SORTS = new Set<HomeRecentSort>(['recent', 'updated', 'title']);
const FAVORITE_SORTS = new Set<HomeFavoriteSort>(['manual', 'updated', 'title']);
const QUICK_NOTE_ARCHIVE_INTERVALS = new Set<HomeQuickNoteArchiveAfter>(['off', '24h', '3d', '7d', '30d']);
const QUICK_NOTE_DESTINATIONS = new Set<HomeQuickNoteDestination>(['auto', 'page']);
const TASK_SOURCES = new Set<HomeTasksSource>(['all', 'databases', 'checklists', 'page', 'database']);
const TASK_DISPLAY_STYLES = new Set<HomeTasksDisplayStyle>(['list', 'compact', 'grouped']);
const TASK_SORTS = new Set<HomeTasksSort>(['recent', 'title', 'source']);

export const QUICK_NOTE_ARCHIVE_MS: Record<Exclude<HomeQuickNoteArchiveAfter, 'off'>, number> = {
  '24h': 24 * 60 * 60 * 1000,
  '3d': 3 * 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
};

export const DEFAULT_HOME_SETTINGS: HomeSettings = {
  greeting: 'Welcome back, {name}',
  quickNote: '',
  icon: '👋',
  widgets: [
    { id: 'recent', type: 'recent', enabled: true },
    { id: 'tasks', type: 'tasks', enabled: true },
    { id: 'quick-note', type: 'quickNote', enabled: true },
    { id: 'favorites', type: 'favorites', enabled: true },
  ],
};

export interface ResolvedHomePreferences {
  recent: Required<HomeRecentPreferences>;
  favorites: Required<HomeFavoritesPreferences>;
  quickNotes: Required<HomeQuickNotesPreferences>;
  tasks: Required<HomeTasksPreferences>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 120);
  return trimmed || null;
}

function cleanInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export function normalizeHomeRecentPreferences(value: unknown): HomeRecentPreferences | undefined {
  if (!isPlainRecord(value)) return undefined;
  const out: HomeRecentPreferences = {};
  if (typeof value.display === 'string' && PAGE_DISPLAY_STYLES.has(value.display as HomePageDisplayStyle)) {
    out.display = value.display as HomePageDisplayStyle;
  }
  if (typeof value.sort === 'string' && RECENT_SORTS.has(value.sort as HomeRecentSort)) {
    out.sort = value.sort as HomeRecentSort;
  }
  const limit = cleanInt(value.limit, 1, 32);
  if (limit !== undefined) out.limit = limit;
  if (typeof value.showCovers === 'boolean') out.showCovers = value.showCovers;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeHomeFavoritesPreferences(value: unknown): HomeFavoritesPreferences | undefined {
  if (!isPlainRecord(value)) return undefined;
  const out: HomeFavoritesPreferences = {};
  if (typeof value.display === 'string' && PAGE_DISPLAY_STYLES.has(value.display as HomePageDisplayStyle)) {
    out.display = value.display as HomePageDisplayStyle;
  }
  if (typeof value.sort === 'string' && FAVORITE_SORTS.has(value.sort as HomeFavoriteSort)) {
    out.sort = value.sort as HomeFavoriteSort;
  }
  const limit = cleanInt(value.limit, 0, 50);
  if (limit !== undefined) out.limit = limit;
  if (typeof value.showCovers === 'boolean') out.showCovers = value.showCovers;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeHomeQuickNotesPreferences(value: unknown): HomeQuickNotesPreferences | undefined {
  if (!isPlainRecord(value)) return undefined;
  const out: HomeQuickNotesPreferences = {};
  if (typeof value.archiveAfter === 'string' && QUICK_NOTE_ARCHIVE_INTERVALS.has(value.archiveAfter as HomeQuickNoteArchiveAfter)) {
    out.archiveAfter = value.archiveAfter as HomeQuickNoteArchiveAfter;
  }
  if (typeof value.destinationMode === 'string' && QUICK_NOTE_DESTINATIONS.has(value.destinationMode as HomeQuickNoteDestination)) {
    out.destinationMode = value.destinationMode as HomeQuickNoteDestination;
  }
  if (value.targetPageId === null || typeof value.targetPageId === 'string') {
    out.targetPageId = cleanId(value.targetPageId);
  }
  if (value.autoArchivePageId === null || typeof value.autoArchivePageId === 'string') {
    out.autoArchivePageId = cleanId(value.autoArchivePageId);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeHomeTasksPreferences(value: unknown): HomeTasksPreferences | undefined {
  if (!isPlainRecord(value)) return undefined;
  const out: HomeTasksPreferences = {};
  if (typeof value.source === 'string' && TASK_SOURCES.has(value.source as HomeTasksSource)) {
    out.source = value.source as HomeTasksSource;
  }
  if (value.sourcePageId === null || typeof value.sourcePageId === 'string') {
    out.sourcePageId = cleanId(value.sourcePageId);
  }
  if (value.sourceDatabaseId === null || typeof value.sourceDatabaseId === 'string') {
    out.sourceDatabaseId = cleanId(value.sourceDatabaseId);
  }
  if (typeof value.display === 'string' && TASK_DISPLAY_STYLES.has(value.display as HomeTasksDisplayStyle)) {
    out.display = value.display as HomeTasksDisplayStyle;
  }
  if (typeof value.sort === 'string' && TASK_SORTS.has(value.sort as HomeTasksSort)) {
    out.sort = value.sort as HomeTasksSort;
  }
  if (typeof value.showCompleted === 'boolean') out.showCompleted = value.showCompleted;
  const limit = cleanInt(value.limit, 1, 100);
  if (limit !== undefined) out.limit = limit;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function normalizeHomeSettings(value: unknown): HomeSettings | undefined {
  if (!isPlainRecord(value) || typeof value.greeting !== 'string' || typeof value.quickNote !== 'string' || !Array.isArray(value.widgets)) {
    return undefined;
  }
  const ids = new Set<string>();
  const widgets = value.widgets.flatMap((item): HomeWidgetConfig[] => {
    if (!isPlainRecord(item) || typeof item.id !== 'string' || !item.id || ids.has(item.id)) return [];
    if (typeof item.type !== 'string' || !HOME_WIDGET_TYPES.has(item.type as HomeWidgetConfig['type']) || typeof item.enabled !== 'boolean') return [];
    ids.add(item.id);
    return [{ id: item.id.slice(0, 120), type: item.type as HomeWidgetConfig['type'], enabled: item.enabled }];
  }).slice(0, 32);
  const icon = typeof value.icon === 'string' && value.icon.trim() ? value.icon.slice(0, 120) : undefined;
  const quickNoteUpdatedAt = typeof value.quickNoteUpdatedAt === 'number' && Number.isFinite(value.quickNoteUpdatedAt) && value.quickNoteUpdatedAt > 0
    ? Math.floor(value.quickNoteUpdatedAt)
    : undefined;
  const recent = normalizeHomeRecentPreferences(value.recent);
  const favorites = normalizeHomeFavoritesPreferences(value.favorites);
  const quickNotes = normalizeHomeQuickNotesPreferences(value.quickNotes);
  const tasks = normalizeHomeTasksPreferences(value.tasks);
  return {
    greeting: value.greeting.slice(0, 300),
    quickNote: value.quickNote.slice(0, 100_000),
    ...(quickNoteUpdatedAt !== undefined ? { quickNoteUpdatedAt } : {}),
    widgets,
    ...(icon ? { icon } : {}),
    ...(recent ? { recent } : {}),
    ...(favorites ? { favorites } : {}),
    ...(quickNotes ? { quickNotes } : {}),
    ...(tasks ? { tasks } : {}),
  };
}

export function resolveHomePreferences(home?: HomeSettings | null): ResolvedHomePreferences {
  const recent = normalizeHomeRecentPreferences(home?.recent) ?? {};
  const favorites = normalizeHomeFavoritesPreferences(home?.favorites) ?? {};
  const quickNotes = normalizeHomeQuickNotesPreferences(home?.quickNotes) ?? {};
  const tasks = normalizeHomeTasksPreferences(home?.tasks) ?? {};
  return {
    recent: {
      display: recent.display ?? 'cards',
      sort: recent.sort ?? 'recent',
      limit: recent.limit ?? 8,
      showCovers: recent.showCovers ?? true,
    },
    favorites: {
      display: favorites.display ?? 'cards',
      sort: favorites.sort ?? 'manual',
      limit: favorites.limit ?? 8,
      showCovers: favorites.showCovers ?? true,
    },
    quickNotes: {
      archiveAfter: quickNotes.archiveAfter ?? 'off',
      destinationMode: quickNotes.destinationMode ?? 'auto',
      targetPageId: quickNotes.targetPageId ?? null,
      autoArchivePageId: quickNotes.autoArchivePageId ?? null,
    },
    tasks: {
      source: tasks.source ?? 'all',
      sourcePageId: tasks.sourcePageId ?? null,
      sourceDatabaseId: tasks.sourceDatabaseId ?? null,
      display: tasks.display ?? 'list',
      sort: tasks.sort ?? 'recent',
      showCompleted: tasks.showCompleted ?? false,
      limit: tasks.limit ?? 8,
    },
  };
}

export function quickNoteArchiveIntervalMs(after: HomeQuickNoteArchiveAfter): number | null {
  if (after === 'off') return null;
  return QUICK_NOTE_ARCHIVE_MS[after] ?? null;
}

export function isQuickNoteArchiveDue(home: HomeSettings | undefined, now = Date.now()): boolean {
  if (!home || !home.quickNote.trim()) return false;
  const prefs = resolveHomePreferences(home).quickNotes;
  const threshold = quickNoteArchiveIntervalMs(prefs.archiveAfter);
  if (threshold === null) return false;
  const updatedAt = home.quickNoteUpdatedAt;
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0) return false;
  return now - updatedAt >= threshold;
}

function escapeArchiveHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Convert a Quick notes draft into structured blocks with a timestamp heading. */
export function buildQuickNoteArchiveBlocks(note: string, now = Date.now(), addLeadingDivider = false): NewBlockInput[] {
  const trimmed = note.trim();
  if (!trimmed) return [];
  const blocks: NewBlockInput[] = [];
  if (addLeadingDivider) blocks.push({ kind: 'divider', content: '' });
  const stamp = new Date(now).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  blocks.push({ kind: 'heading3', content: escapeArchiveHtml(`Quick note — ${stamp}`) });
  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const todoMatch = line.match(/^(?:[-*+]\s+)?\[([ xX])\]\s+(.+)$/);
    if (todoMatch) {
      blocks.push({
        kind: 'checklist',
        checked: todoMatch[1]!.toLowerCase() === 'x',
        content: escapeArchiveHtml(todoMatch[2]!.trim()),
      });
      continue;
    }
    const bulletMatch = line.match(/^[-*+]\s+(.+)$/);
    if (bulletMatch) {
      blocks.push({ kind: 'bulleted', content: escapeArchiveHtml(bulletMatch[1]!.trim()) });
      continue;
    }
    blocks.push({ kind: 'paragraph', content: escapeArchiveHtml(line) });
  }
  return blocks;
}
