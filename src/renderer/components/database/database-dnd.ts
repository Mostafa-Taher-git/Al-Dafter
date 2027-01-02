import type { CellValue, DatabaseColumn, DatabaseRowRecord } from '../../../shared/types.js';

/**
 * Pure, DOM-free helpers behind the database engine (TanStack Table + dnd-kit).
 *
 * Board grouping is strictly property-based: columns come from the configured
 * property's options plus values that actually exist in rows (plus the empty
 * bucket only when it is relevant). A row belongs to exactly one column and is
 * never duplicated.
 */

/** Ungrouped boards keep a single synthetic column. */
export const BOARD_ALL_COLUMN = '__all__';

/** dnd-kit id for a board column droppable (`col:<raw value>`). */
export function boardColumnDroppableId(key: string): string {
  return `col:${key}`;
}

/** Inverse of {@link boardColumnDroppableId}; `null` for card ids. */
export function parseBoardColumnDroppableId(id: string | number): string | null {
  const text = String(id);
  return text.startsWith('col:') ? text.slice(4) : null;
}

export function isBoardColumnDroppableId(id: string | number): boolean {
  return parseBoardColumnDroppableId(id) !== null;
}

/** Raw grouping value of a row (`''` when the property is empty). */
export function cellGroupKey(row: DatabaseRowRecord, columnId: string): string {
  const value = row.cells[columnId];
  return value === null || value === undefined ? '' : String(value);
}

export function boardColumnLabel(key: string, groupColumn: DatabaseColumn | undefined): string {
  if (key === BOARD_ALL_COLUMN) return 'Items';
  if (key === '') return `No ${groupColumn?.name ?? 'value'}`;
  return key;
}

export interface BoardColumnGroup {
  /** Raw property value; `''` is the empty bucket, `__all__` the ungrouped board. */
  key: string;
  label: string;
  rowIds: string[];
  count: number;
}

export type GroupSortMode = 'manual' | 'asc' | 'desc';

export function normalizeGroupSort(value: unknown): GroupSortMode {
  return value === 'asc' || value === 'desc' ? value : 'manual';
}

/**
 * Applies `Group` panel sort (`manual` / `asc` / `desc`) and optional
 * `hideEmpty` filtering to board columns without mutating the source array.
 */
export function applyBoardGroupOptions<T extends { key: string; label: string; count: number }>(
  columns: readonly T[],
  options: { sort?: GroupSortMode; hideEmpty?: boolean } = {},
): T[] {
  let result = columns.slice();
  if (options.sort === 'asc' || options.sort === 'desc') {
    const dir = options.sort === 'asc' ? 1 : -1;
    result.sort((a, b) => {
      // Keep the empty bucket grouped cleanly at the end in descending, start in ascending?
      // Match Notion: sort alphabetically by display label (numeric + case-insensitive).
      return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) * dir;
    });
  }
  if (options.hideEmpty) {
    result = result.filter((col) => col.key === BOARD_ALL_COLUMN || col.count > 0);
  }
  return result;
}

/**
 * Strict property-based board grouping.
 *
 * - No group property → one `Items` column holding every row.
 * - Configured options are always present, in order, even when empty (count 0).
 * - Values present in rows but missing from the options are appended once.
 * - The empty bucket appears only when an option is `''` or a row is empty.
 */
export function buildBoardColumns(
  rows: DatabaseRowRecord[],
  groupColumn: DatabaseColumn | undefined,
  optionOrder?: string[],
): BoardColumnGroup[] {
  if (!groupColumn) {
    return [{ key: BOARD_ALL_COLUMN, label: 'Items', rowIds: rows.map((row) => row.id), count: rows.length }];
  }
  const options = Array.isArray(optionOrder) ? optionOrder : groupColumn.options ?? [];
  const buckets = new Map<string, string[]>();
  for (const option of options) {
    if (!buckets.has(option)) buckets.set(option, []);
  }
  for (const row of rows) {
    const key = cellGroupKey(row, groupColumn.id);
    const list = buckets.get(key) ?? [];
    list.push(row.id);
    buckets.set(key, list);
  }
  // The empty bucket is only meaningful when configured or populated.
  if (buckets.has('') && buckets.get('')!.length === 0 && !options.includes('')) {
    buckets.delete('');
  }
  const keys = Array.from(buckets.keys());
  if (keys.length === 0) keys.push('');
  return keys.map((key) => {
    const rowIds = buckets.get(key) ?? [];
    return { key, label: boardColumnLabel(key, groupColumn), rowIds, count: rowIds.length };
  });
}

/** Rows per board column, resolved from the grouping model above. */
export function boardRowsByColumn(
  rows: DatabaseRowRecord[],
  groupColumn: DatabaseColumn | undefined,
  optionOrder?: string[],
): Map<string, DatabaseRowRecord[]> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  return new Map(buildBoardColumns(rows, groupColumn, optionOrder).map((column) => [
    column.key,
    column.rowIds.map((id) => byId.get(id)).filter((row): row is DatabaseRowRecord => Boolean(row)),
  ]));
}

/**
 * Status argument + extra cells for a row created from a board column.
 * Never writes a fake column id: the real grouping property receives the value.
 */
export function groupAssignmentFor(
  groupColumn: DatabaseColumn | undefined,
  value: string,
): [string | undefined, Record<string, CellValue> | undefined] {
  if (!groupColumn) return [undefined, undefined];
  return [groupColumn.id === 'status' ? value : undefined, { [groupColumn.id]: value }];
}

export interface CrossColumnDropPayload {
  rowId: string;
  columnId: string;
  value: string;
  expectedRevision: number;
}

/**
 * Payload for moving a card to another board column: writes the target column's
 * raw value into the grouping property. Returns `null` when nothing changes.
 */
export function computeCrossColumnDrop(
  row: DatabaseRowRecord,
  columnId: string,
  targetKey: string,
  expectedRevision: number = row.revision,
): CrossColumnDropPayload | null {
  if (cellGroupKey(row, columnId) === targetKey) return null;
  return { rowId: row.id, columnId, value: targetKey, expectedRevision };
}

/** Immutable array move used for card and column ordering. */
export function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = items.slice();
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved as T);
  return next;
}

/**
 * New full card order after dropping `activeId` over `overId`. The returned
 * array is persisted as `config.cardOrder` for the active view.
 */
export function reorderCardIds(order: readonly string[], activeId: string, overId: string): string[] {
  const from = order.indexOf(activeId);
  const to = order.indexOf(overId);
  if (from === -1 || to === -1) return order.slice();
  return arrayMove(order, from, to);
}

/**
 * Applies a persisted `cardOrder` to rows. Unknown rows (newly created ones)
 * keep their relative position after the known ids instead of disappearing.
 */
export function applyCardOrder(rows: DatabaseRowRecord[], cardOrder: readonly string[]): DatabaseRowRecord[] {
  if (cardOrder.length === 0) return rows;
  const rank = new Map(cardOrder.map((id, index) => [id, index]));
  return rows
    .map((row, index) => ({ row, rank: rank.has(row.id) ? rank.get(row.id)! : cardOrder.length + index }))
    .sort((left, right) => left.rank - right.rank)
    .map((entry) => entry.row);
}

/** Reordered table column ids after a header drag. */
export function reorderColumnIds(ids: readonly string[], activeId: string, overId: string): string[] {
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  if (from === -1 || to === -1) return ids.slice();
  return arrayMove(ids, from, to);
}

/** Reordered database columns after a table header drag (persisted to SQLite + Yjs). */
export function reorderDatabaseColumns(columns: DatabaseColumn[], activeId: string, overId: string): DatabaseColumn[] {
  const ids = columns.map((column) => column.id);
  const next = reorderColumnIds(ids, activeId, overId);
  const byId = new Map(columns.map((column) => [column.id, column]));
  return next.map((id) => byId.get(id)!).filter(Boolean);
}

/** Column key that owns a card, used while resolving dnd-kit `over` targets. */
export function columnKeyForCard(
  overId: string,
  columnRowIds: Map<string, string[]>,
): string | null {
  for (const [key, ids] of columnRowIds) {
    if (ids.includes(overId)) return key;
  }
  return null;
}

/** Notion's 10 board colors (Default first), used by the column `•••` → Colors menu. */
export const BOARD_COLOR_NAMES = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
export type BoardColorName = typeof BOARD_COLOR_NAMES[number];

/** Unknown/missing values fall back to Default instead of leaking into class names. */
export function normalizeBoardColor(value: unknown): BoardColorName {
  return typeof value === 'string' && (BOARD_COLOR_NAMES as readonly string[]).includes(value)
    ? value as BoardColorName
    : 'default';
}

/**
 * `viewConfig.columnColors` is a `Record<groupKey, color>` persisted to SQLite +
 * Yjs. Default entries and invalid colors are dropped so the stored map stays
 * minimal and stable across reloads.
 */
export function normalizeColumnColors(value: unknown): Record<string, BoardColorName> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([key, color]) => Boolean(key) && normalizeBoardColor(color) !== 'default')
    .map(([key, color]) => [key, normalizeBoardColor(color)] as const);
  return Object.fromEntries(entries);
}

/** Effective color of one board column (`Default` when coloring is off). */
export function resolveColumnColor(
  columnColors: Record<string, BoardColorName> | undefined,
  key: string,
  colorColumns = true,
): BoardColorName {
  if (!colorColumns || !key) return 'default';
  return normalizeBoardColor(columnColors?.[key]);
}

/** `viewConfig.hiddenGroups` is an ordered, de-duplicated list of group keys. */
export function normalizeHiddenGroups(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter((item): item is string => typeof item === 'string')));
}

/** Splits board columns into rendered and hidden groups (hidden chip at the end). */
export function splitHiddenBoardColumns<T extends { key: string }>(
  columns: T[],
  hiddenGroups: readonly string[],
): { visible: T[]; hidden: T[] } {
  const hiddenKeys = new Set(hiddenGroups);
  return {
    visible: columns.filter((column) => !hiddenKeys.has(column.key)),
    hidden: columns.filter((column) => hiddenKeys.has(column.key)),
  };
}

/**
 * `+ New group` appends the option to the grouping property once. Existing
 * options and their order are preserved.
 */
export function appendGroupOption(columns: DatabaseColumn[], columnId: string, option: string): DatabaseColumn[] {
  const value = option.trim();
  if (!value) return columns;
  let changed = false;
  const next = columns.map((column) => {
    if (column.id !== columnId) return column;
    const options = column.options ?? [];
    if (options.includes(value)) return column;
    changed = true;
    return { ...column, options: [...options, value] };
  });
  return changed ? next : columns;
}
