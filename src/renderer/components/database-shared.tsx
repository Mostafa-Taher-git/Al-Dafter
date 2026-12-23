import {
  ArrowUpRight, CalendarDays, CaseSensitive, Circle, CircleDot, Clock, Columns3, GalleryHorizontal,
  Hash, Link, List, Newspaper, Mail, MapPin, MousePointer, Paperclip, Phone, Sigma, SquareCheck, Table2, User,
} from 'lucide-react';
import { evaluateFilterGroup, flattenFilterRules, normalizeFilterGroup, normalizeSorts } from '../../shared/database-query.js';
import type {
  CellValue, DatabaseColumn, DatabaseDetail, DatabaseFilterGroup, DatabaseFilterOperator,
  DatabaseFilterRule, DatabaseRowRecord, DatabaseRowTemplate, DatabaseSort, DatabaseViewType,
} from '../../shared/types.js';
import { TEXT_BACKGROUNDS, currentThemeHex } from './text-colors.js';
import { normalizeColumnColors, normalizeHiddenGroups } from './database/database-dnd.js';

export type FilterOperator = DatabaseFilterOperator;

export interface SavedDatabaseView {
  id: string;
  name: string;
  type: DatabaseViewType;
  config: Record<string, unknown>;
  filters?: DatabaseFilterRule[];
  filterGroup?: DatabaseFilterGroup;
  sorts?: DatabaseSort[];
  locked?: boolean;
}

/** Display formatting for number columns (Notion: Currency / percent / progress display). */
export function formatNumberCell(value: unknown, format?: 'number' | 'percent' | 'currency'): string {
  if (value === null || value === undefined || value === '') return '';
  const numeric = Number(value);
  if (Number.isNaN(numeric)) return String(value);
  if (format === 'percent') return `${numeric}%`;
  if (format === 'currency') return `$${numeric.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  return String(value);
}

export const VIEW_ICONS: Record<DatabaseViewType, React.ReactNode> = {
  table: <Table2 size={14} />,
  board: <Columns3 size={14} />,
  gallery: <GalleryHorizontal size={14} />,
  list: <List size={14} />,
  calendar: <CalendarDays size={14} />,
  timeline: <CalendarDays size={14} />,
  feed: <Newspaper size={14} />,
};

export const PROPERTY_TYPES: DatabaseColumn['type'][] = [
  'text', 'number', 'select', 'multiSelect', 'status', 'date', 'person', 'filesMedia', 'checkbox',
  'url', 'phone', 'email', 'relation', 'rollup', 'formula', 'button', 'id', 'place',
  'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
];

export const PROPERTY_TYPE_LABELS: Record<DatabaseColumn['type'], string> = {
  text: 'Text', number: 'Number', select: 'Select', multiSelect: 'Multi-select', status: 'Status', date: 'Date',
  person: 'Person', filesMedia: 'Files & media', checkbox: 'Checkbox', url: 'URL', phone: 'Phone', email: 'Email',
  relation: 'Relation', rollup: 'Rollup', formula: 'Formula', button: 'Button', id: 'ID', place: 'Place',
  createdTime: 'Created time', lastEditedTime: 'Last edited time', createdBy: 'Created by', lastEditedBy: 'Last edited by',
};

export const READ_ONLY_PROPERTY_TYPES = new Set<DatabaseColumn['type']>(['rollup', 'formula', 'button', 'id', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy']);

export function columnWidth(column: DatabaseColumn): number {
  // Reference (DOM): number columns are 100 px wide, everything else min 120 px.
  return Math.max(column.type === 'number' ? 100 : 120, column.width ?? (column.type === 'checkbox' ? 120 : column.type === 'date' ? 160 : column.type === 'status' || column.type === 'select' ? 200 : column.id === 'title' ? 280 : 200));
}

export function readOnlyCellValue(column: DatabaseColumn, row: DatabaseRowRecord): string {
  if (column.type === 'id') return row.id;
  if (column.type === 'createdTime') return new Date(row.createdAt).toLocaleString();
  if (column.type === 'lastEditedTime') return new Date(row.updatedAt).toLocaleString();
  if (column.type === 'createdBy' || column.type === 'lastEditedBy') return 'You';
  if (column.type === 'formula') return column.options?.[0] ?? '—';
  if (column.type === 'button') return 'Button';
  return '—';
}

/** A→Z "Database export to CSV" (help/export-your-content): current view rows → CSV text. */
export function buildViewCsv(columns: DatabaseColumn[], rows: DatabaseRowRecord[]): string {
  const escape = (value: unknown): string => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [columns.map((column) => escape(column.name)).join(',')];
  for (const row of rows) lines.push(columns.map((column) => escape(row.cells[column.id])).join(','));
  return lines.join('\n');
}

export function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function calendarDays(month: Date, showWeekends: boolean, startOnMonday = false): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  // Offset back to the first day of the containing week (Sunday or Monday start).
  const weekdayIndex = startOnMonday ? (first.getDay() + 6) % 7 : first.getDay();
  start.setDate(1 - weekdayIndex);
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
  return showWeekends ? days : days.filter((day) => day.getDay() !== 0 && day.getDay() !== 6);
}

const STATUS_FALLBACK_TONES = ['blue', 'purple', 'orange', 'green', 'pink', 'yellow', 'red', 'gray'] as const;

export function statusClass(value: CellValue): string {
  const raw = String(value ?? '').trim();
  if (!raw) return 'status-empty';
  const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let tone = '';
  if (['not-started', 'todo', 'to-do', 'backlog', 'open', 'draft', 'archived'].includes(slug)) tone = 'status-tone-gray';
  else if (['in-progress', 'doing', 'active', 'working', 'started'].includes(slug)) tone = 'status-tone-blue';
  else if (['done', 'completed', 'complete', 'paid', 'shipped', 'published', 'approved'].includes(slug)) tone = 'status-tone-green';
  else if (['review', 'pending', 'waiting', 'on-hold', 'paused'].includes(slug)) tone = 'status-tone-yellow';
  else if (['blocked', 'overdue', 'urgent', 'cancelled', 'canceled', 'failed', 'error'].includes(slug)) tone = 'status-tone-red';
  else {
    let hash = 0;
    for (const ch of raw) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    tone = `status-tone-${STATUS_FALLBACK_TONES[hash % STATUS_FALLBACK_TONES.length] ?? 'gray'}`;
  }
  return slug ? `status-${slug} ${tone}` : tone;
}

/** Bug E: `Nov 30, 2026` formatting; blank when unset (never `mm/dd/yyyy`). */
export function formatCellDate(value: CellValue): string {
  if (value === null || value === undefined || value === '') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function viewLabel(database: DatabaseDetail['database'], type: DatabaseViewType): string {
  if (database.name === 'Notes & drafts') return 'Important notes';
  if (database.name === 'Courses') return 'All courses';
  if (database.name === 'Graphic Design') return 'All tasks';
  return type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : type === 'feed' ? 'Feed' : 'Table';
}

export function normalizeFilters(value: unknown): DatabaseFilterRule[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== 'object') return [];
    const rule = item as Partial<DatabaseFilterRule>;
    if (typeof rule.columnId !== 'string' || !rule.columnId) return [];
    if (!rule.operator || !['is', 'isNot', 'contains', 'doesNotContain', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty', 'before', 'after', 'onOrBefore', 'onOrAfter', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual'].includes(String(rule.operator))) return [];
    return [{
      id: typeof rule.id === 'string' && rule.id ? rule.id : `filter-${index}`,
      columnId: rule.columnId,
      operator: rule.operator as FilterOperator,
      value: typeof rule.value === 'string' ? rule.value : '',
    }];
  });
}

export function normalizeSavedConfig(database: DatabaseDetail['database'], type: DatabaseViewType, value: unknown): Record<string, unknown> {
  const config = value && typeof value === 'object' && !Array.isArray(value) ? { ...value as Record<string, unknown> } : {};
  if (type === 'board') {
    const fallbackGroup = database.columns.find((column) => column.type === 'status')?.id
      ?? database.columns.find((column) => column.type === 'select')?.id
      ?? database.columns[0]?.id;
    if (typeof config.groupBy !== 'string' || !database.columns.some((column) => column.id === config.groupBy)) {
      if (fallbackGroup) config.groupBy = fallbackGroup; else delete config.groupBy;
    }
    const groupColumn = database.columns.find((column) => column.id === config.groupBy);
    const columns = Array.isArray(config.boardColumns)
      ? config.boardColumns.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim()).slice(0, 50)
      : [];
    config.boardColumns = columns.length > 0 ? columns : groupColumn?.options ?? [];
    const columnColors = normalizeColumnColors(config.columnColors);
    if (Object.keys(columnColors).length > 0) config.columnColors = columnColors; else delete config.columnColors;
    const hiddenGroups = normalizeHiddenGroups(config.hiddenGroups).slice(0, 50);
    if (hiddenGroups.length > 0) config.hiddenGroups = hiddenGroups; else delete config.hiddenGroups;
    if (config.hideBoardCount !== true) delete config.hideBoardCount;
    if (!['small', 'medium', 'large'].includes(String(config.cardSize))) delete config.cardSize;
    if (!['cover', 'none'].includes(String(config.cardPreview))) delete config.cardPreview;
  }
  if (type === 'gallery') {
    if (typeof config.cover !== 'string') delete config.cover;
    if (!['small', 'medium', 'large'].includes(String(config.cardSize))) delete config.cardSize;
    if (!['cover', 'none'].includes(String(config.cardPreview))) delete config.cardPreview;
  }
  for (const key of ['colorColumns', 'showPageIcon', 'wrapContent'] as const) {
    if (config[key] !== undefined && typeof config[key] !== 'boolean') delete config[key];
  }
  if (type === 'calendar' || type === 'timeline') {
    if (typeof config.dateColumnId !== 'string') delete config.dateColumnId;
    if (typeof config.endDateColumnId !== 'string') delete config.endDateColumnId;
    if (typeof config.showWeekends !== 'boolean') delete config.showWeekends;
    if (typeof config.showTable !== 'boolean') delete config.showTable;
    if (!['side', 'center', 'full'].includes(String(config.peekMode))) delete config.peekMode;
  }
  if (config.hiddenColumns !== undefined) {
    if (!Array.isArray(config.hiddenColumns)) delete config.hiddenColumns;
    else {
      const ids = config.hiddenColumns.filter((id): id is string => typeof id === 'string' && database.columns.some((column) => column.id === id)).slice(0, 50);
      if (ids.length > 0) config.hiddenColumns = ids; else delete config.hiddenColumns;
    }
  }
  if (config.aggregations !== undefined && (!config.aggregations || typeof config.aggregations !== 'object' || Array.isArray(config.aggregations))) delete config.aggregations;
  if (config.template !== undefined) {
    const template = config.template as Partial<DatabaseRowTemplate>;
    if (typeof template.name !== 'string' || !template.cells || typeof template.cells !== 'object' || Array.isArray(template.cells)) delete config.template;
  }
  return config;
}

export function normalizeViews(database: DatabaseDetail['database']): SavedDatabaseView[] {
  const stored = database.viewConfig as { views?: unknown; activeViewId?: unknown };
  const baseConfig = { ...database.viewConfig };
  delete baseConfig.views;
  delete baseConfig.activeViewId;
  if (Array.isArray(stored.views)) {
    const views = stored.views.flatMap((item, index) => {
      if (!item || typeof item !== 'object') return [];
      const value = item as Partial<SavedDatabaseView>;
      if (!['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed'].includes(String(value.type))) return [];
      const type = value.type as DatabaseViewType;
      const filters = normalizeFilters(value.filters);
      const filterGroup = normalizeFilterGroup(value.filterGroup ?? { id: 'root', mode: 'and', rules: filters, groups: [] });
      return [{
        id: typeof value.id === 'string' && value.id ? value.id : `view-${index}`,
        name: typeof value.name === 'string' && value.name.trim() ? value.name : viewLabel(database, type),
        type,
        config: normalizeSavedConfig(database, type, value.config),
        filters: flattenFilterRules(filterGroup),
        filterGroup,
        sorts: normalizeSorts(value.sorts),
        locked: value.locked === true,
      }];
    });
    if (views.length > 0) return views;
  }
  const fallbackFilters = normalizeFilters(baseConfig.filters);
  const fallbackFilterGroup = normalizeFilterGroup(baseConfig.filterGroup ?? { id: 'root', mode: 'and', rules: fallbackFilters, groups: [] });
  const fallbackSorts = normalizeSorts(baseConfig.sorts);
  delete baseConfig.filters;
  delete baseConfig.filterGroup;
  delete baseConfig.sorts;
  return [{
    id: 'default',
    name: viewLabel(database, database.viewType),
    type: database.viewType,
    config: normalizeSavedConfig(database, database.viewType, baseConfig),
    filters: flattenFilterRules(fallbackFilterGroup),
    filterGroup: fallbackFilterGroup,
    sorts: fallbackSorts,
  }];
}

export function filterOperators(column: DatabaseColumn | undefined): FilterOperator[] {
  if (column?.type === 'text' || column?.type === 'url' || column?.type === 'email' || column?.type === 'phone') {
    return ['contains', 'doesNotContain', 'is', 'isNot', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty'];
  }
  if (column?.type === 'number') return ['is', 'isNot', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual', 'isEmpty', 'isNotEmpty'];
  if (column?.type === 'date' || column?.type === 'createdTime' || column?.type === 'lastEditedTime') {
    return ['is', 'isNot', 'before', 'after', 'onOrBefore', 'onOrAfter', 'isEmpty', 'isNotEmpty'];
  }
  return ['is', 'isNot', 'isEmpty', 'isNotEmpty'];
}

export const FILTER_OPERATOR_LABELS: Record<FilterOperator, string> = {
  is: 'Is', isNot: 'Is not', contains: 'Contains', doesNotContain: 'Does not contain',
  startsWith: 'Starts with', endsWith: 'Ends with', isEmpty: 'Is empty', isNotEmpty: 'Is not empty',
  before: 'Before', after: 'After', onOrBefore: 'On or before', onOrAfter: 'On or after',
  greaterThan: 'Greater than', lessThan: 'Less than', greaterOrEqual: 'Greater or equal', lessOrEqual: 'Less or equal',
};

/**
 * A→Z "Conditional color" (help/database-properties#conditional-color): view-level
 * rules that tint a page background (row) or a single table property cell by a
 * property rule. Colors are the measured Notion background palette (Batch 7).
 * Operators reuse the Notion-parity filter operator set.
 */
export interface ConditionalColorRule {
  id: string;
  columnId: string;
  operator: FilterOperator;
  value: string;
  /** TEXT_BACKGROUNDS name (gray…red). */
  color: string;
  /** 'row' = page background everywhere; 'property' = one table cell (table view only). */
  apply: 'row' | 'property';
}

export function conditionalColorHex(name: string): string | undefined {
  const color = TEXT_BACKGROUNDS.find((item) => item.name === name);
  return color ? currentThemeHex(color) : undefined;
}

export function evaluateConditionalColors(
  rows: DatabaseRowRecord[],
  columns: DatabaseColumn[],
  rules: ConditionalColorRule[],
): { rowColors: Map<string, string>; cellColors: Map<string, string> } {
  const rowColors = new Map<string, string>();
  const cellColors = new Map<string, string>();
  if (rules.length === 0) return { rowColors, cellColors };
  for (const row of rows) {
    for (const rule of rules) {
      const group: DatabaseFilterGroup = { id: `color-${rule.id}`, mode: 'and', rules: [{ id: rule.id, columnId: rule.columnId, operator: rule.operator, value: rule.value }], groups: [] };
      if (evaluateFilterGroup([row], columns, group).length === 0) continue;
      const hex = conditionalColorHex(rule.color);
      if (!hex) continue;
      // First matching rule wins for a given target (top-down, like Notion's list order).
      if (rule.apply === 'property') {
        const key = `${row.id}:${rule.columnId}`;
        if (!cellColors.has(key)) cellColors.set(key, hex);
      } else if (!rowColors.has(row.id)) {
        rowColors.set(row.id, hex);
      }
    }
  }
  return { rowColors, cellColors };
}

/** Header type icons. Verified against reference capture: text→Aa, multiSelect→list, number→Σ, relation→↗;
 *  other glyphs follow Notion convention and are flagged as pending /reference in REVIEW.md. */
export const COLUMN_TYPE_ICONS: Record<DatabaseColumn['type'], React.ReactNode> = {
  text: <CaseSensitive size={18} />,
  number: <Sigma size={18} />,
  select: <Circle size={18} />,
  multiSelect: <List size={18} />,
  status: <CircleDot size={18} />,
  date: <CalendarDays size={18} />,
  person: <User size={18} />,
  filesMedia: <Paperclip size={18} />,
  checkbox: <SquareCheck size={18} />,
  url: <Link size={18} />,
  phone: <Phone size={18} />,
  email: <Mail size={18} />,
  relation: <ArrowUpRight size={18} />,
  rollup: <Sigma size={18} />,
  formula: <Sigma size={18} />,
  button: <MousePointer size={18} />,
  id: <Hash size={18} />,
  place: <MapPin size={18} />,
  createdTime: <Clock size={18} />,
  lastEditedTime: <Clock size={18} />,
  createdBy: <User size={18} />,
  lastEditedBy: <User size={18} />,
};

/** Footer Calculate labels (help-sourced order/behaviour; visible text uppercased by CSS).
 *  Observed in reference: countAll→COUNT, sum→SUM. Other labels pending /reference (REVIEW.md). */
export const CALC_LABELS: Record<string, string> = {
  countAll: 'Count', countValues: 'Count', countUnique: 'Unique', countEmpty: 'Empty',
  countNotEmpty: 'Not empty', percentEmpty: 'Empty %', percentNotEmpty: 'Not empty %',
  earliest: 'Earliest', latest: 'Latest', dateRange: 'Date range',
  sum: 'Sum', average: 'Average', median: 'Median', min: 'Min', max: 'Max', range: 'Range',
};
