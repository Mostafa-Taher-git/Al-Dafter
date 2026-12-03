import type { DatabaseRowRecord, DatabaseViewType } from '../../shared/types.js';

// A→Z parity — Sub-items & dependencies (notion.com/help/sub-items-and-dependencies).
// Pure helpers: nesting/filter ordering, delete cascade pruning, dependency date shifts.

export type SubitemDisplay = 'nested' | 'flattened' | 'card';
export type SubitemFilterMode = 'parents' | 'both' | 'subitems';
export type DependencyShiftMode = 'overlap' | 'maintain' | 'never';

export interface SubitemSettings {
  enabled: boolean;
  display: Partial<Record<DatabaseViewType, SubitemDisplay>>;
  filterMode: SubitemFilterMode;
  /** Advanced → Property: which item type is nested in the table (label parity). */
  nestOn: 'subitem' | 'parent';
  showNestingToggle: boolean;
}

export interface DependencySettings {
  enabled: boolean;
  shiftMode: DependencyShiftMode;
  avoidWeekends: boolean;
}

export interface DependencyEdge {
  blocker: string;
  blocked: string;
}

/** childRowId → parentRowId */
export type SubitemLinks = Record<string, string>;

export interface SubitemRowMeta {
  depth: number;
  parentId: string | null;
  /** All linked child row ids (for "N sub-items" badges). */
  childIds: string[];
  hasChildren: boolean;
}

export const CARD_VIEWS: ReadonlySet<DatabaseViewType> = new Set<DatabaseViewType>(['board', 'calendar', 'gallery']);
const DISPLAY_VALUES: ReadonlySet<string> = new Set(['nested', 'flattened', 'card']);
const FILTER_MODES: ReadonlySet<string> = new Set(['parents', 'both', 'subitems']);
const SHIFT_MODES: ReadonlySet<string> = new Set(['overlap', 'maintain', 'never']);

export function defaultSubitemDisplay(viewType: DatabaseViewType): SubitemDisplay {
  return CARD_VIEWS.has(viewType) ? 'card' : 'nested';
}

export function subitemDisplayFor(settings: SubitemSettings, viewType: DatabaseViewType): SubitemDisplay {
  const stored = settings.display[viewType];
  return stored && DISPLAY_VALUES.has(stored) ? stored : defaultSubitemDisplay(viewType);
}

export function normalizeSubitemSettings(value: unknown): SubitemSettings {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const display: Partial<Record<DatabaseViewType, SubitemDisplay>> = {};
  const rawDisplay = source.display && typeof source.display === 'object' && !Array.isArray(source.display) ? source.display as Record<string, unknown> : {};
  for (const viewType of ['table', 'board', 'gallery', 'list', 'calendar', 'timeline'] as DatabaseViewType[]) {
    const stored = rawDisplay[viewType];
    if (typeof stored === 'string' && DISPLAY_VALUES.has(stored)) display[viewType] = stored as SubitemDisplay;
  }
  return {
    enabled: source.enabled === true,
    display,
    filterMode: typeof source.filterMode === 'string' && FILTER_MODES.has(source.filterMode) ? source.filterMode as SubitemFilterMode : 'parents',
    nestOn: source.nestOn === 'parent' ? 'parent' : 'subitem',
    showNestingToggle: source.showNestingToggle === true,
  };
}

export function normalizeSubitemLinks(value: unknown): SubitemLinks {
  const links: SubitemLinks = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return links;
  for (const [childId, parentId] of Object.entries(value as Record<string, unknown>)) {
    if (typeof parentId === 'string' && parentId && childId && childId !== parentId) links[childId] = parentId;
  }
  return links;
}

export function normalizeDependencySettings(value: unknown): DependencySettings {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return {
    enabled: source.enabled === true,
    // Help lists "Shift only when dates overlap" first — used as the default.
    shiftMode: typeof source.shiftMode === 'string' && SHIFT_MODES.has(source.shiftMode) ? source.shiftMode as DependencyShiftMode : 'overlap',
    avoidWeekends: source.avoidWeekends === true,
  };
}

export function normalizeDependencyEdges(value: unknown): DependencyEdge[] {
  if (!Array.isArray(value)) return [];
  const edges: DependencyEdge[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const { blocker, blocked } = item as { blocker?: unknown; blocked?: unknown };
    if (typeof blocker !== 'string' || !blocker || typeof blocked !== 'string' || !blocked || blocker === blocked) continue;
    const key = `${blocker}\u0000${blocked}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ blocker, blocked });
  }
  return edges;
}

/** Position-ordered child ids per parent, built from links (all linked children). */
export function childrenMapFromLinks(links: SubitemLinks): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const [childId, parentId] of Object.entries(links)) {
    const list = map.get(parentId) ?? [];
    list.push(childId);
    map.set(parentId, list);
  }
  return map;
}

export interface TransformOptions {
  filtersActive: boolean;
  collapsed: ReadonlySet<string>;
}

export interface SubitemTransform {
  rows: DatabaseRowRecord[];
  meta: Map<string, SubitemRowMeta>;
}

/**
 * Applies the Notion sub-item view rules to an already filtered+sorted row list:
 *  - filter options (Parents only / Parents and sub-items / Sub-items only) when filters are active;
 *  - card displays keep sub-items off the main board/calendar/gallery list (shown on the parent card);
 *  - nested/flattened displays order parents before their sub-items (depth-first).
 */
export function transformSubitemRows(
  rows: DatabaseRowRecord[],
  links: SubitemLinks,
  settings: SubitemSettings,
  viewType: DatabaseViewType,
  options: TransformOptions,
): SubitemTransform {
  const childrenByParent = childrenMapFromLinks(links);
  const childIdsOf = (rowId: string): string[] => childrenByParent.get(rowId) ?? [];
  const inSet = new Set(rows.map((row) => row.id));

  if (!settings.enabled) {
    // Turned off → sub-items behave as normal rows (links are kept for re-enable).
    const meta = new Map<string, SubitemRowMeta>();
    for (const row of rows) {
      meta.set(row.id, { depth: 0, parentId: null, childIds: childIdsOf(row.id), hasChildren: childIdsOf(row.id).length > 0 });
    }
    return { rows, meta };
  }

  // 1. Filter options (help: only Parents only is supported for board/calendar/gallery).
  let filtered = rows;
  if (options.filtersActive) {
    const mode = CARD_VIEWS.has(viewType) ? 'parents' : settings.filterMode;
    if (mode === 'parents') filtered = rows.filter((row) => !links[row.id]);
    else if (mode === 'subitems') filtered = rows.filter((row) => Boolean(links[row.id]));
  }
  const filteredSet = new Set(filtered.map((row) => row.id));

  // 2. Card displays: sub-items render on the parent card, not as separate cards.
  const display = subitemDisplayFor(settings, viewType);
  if (display === 'card') filtered = filtered.filter((row) => !links[row.id] || !filteredSet.has(links[row.id]!));

  // 3. Order parents before their sub-items (depth-first); collapsed parents hide descendants.
  const emitted = new Set<string>();
  const hiddenByCollapse = new Set<string>();
  const ordered: DatabaseRowRecord[] = [];
  const meta = new Map<string, SubitemRowMeta>();
  const rowById = new Map(filtered.map((item) => [item.id, item] as const));
  const hideDescendants = (rootId: string): void => {
    for (const childId of childIdsOf(rootId)) {
      if (!filteredSet.has(childId) || hiddenByCollapse.has(childId)) continue;
      hiddenByCollapse.add(childId);
      hideDescendants(childId);
    }
  };
  const visit = (row: DatabaseRowRecord, depth: number, parentId: string | null): void => {
    if (emitted.has(row.id)) return;
    emitted.add(row.id);
    const childIds = childIdsOf(row.id);
    meta.set(row.id, { depth, parentId, childIds, hasChildren: childIds.length > 0 });
    ordered.push(row);
    if (display === 'nested' && options.collapsed.has(row.id)) {
      hideDescendants(row.id);
      return;
    }
    for (const childId of childIds) {
      if (!filteredSet.has(childId)) continue;
      const child = rowById.get(childId);
      if (child) visit(child, depth + 1, row.id);
    }
  };
  for (const row of filtered) {
    const parentId = links[row.id];
    // Roots: unlinked rows, or rows whose parent is outside the visible set.
    if (!parentId || !filteredSet.has(parentId)) visit(row, 0, null);
  }
  // Safety net for cycles/orphan chains only — rows hidden by a collapsed
  // ancestor stay hidden.
  for (const row of filtered) {
    if (emitted.has(row.id) || hiddenByCollapse.has(row.id)) continue;
    visit(row, 0, links[row.id] && filteredSet.has(links[row.id]!) ? links[row.id]! : null);
  }

  return { rows: ordered, meta };
}

/** All descendant row ids of a root (BFS over links) — used by the delete cascade. */
export function descendantIds(links: SubitemLinks, rootId: string): string[] {
  const childrenByParent = childrenMapFromLinks(links);
  const out: string[] = [];
  const queue = [...(childrenByParent.get(rootId) ?? [])];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift()!;
    out.push(current);
    for (const childId of childrenByParent.get(current) ?? []) {
      if (seen.has(childId)) continue;
      seen.add(childId);
      queue.push(childId);
    }
  }
  return out;
}

/** Drop every link/edge that references the removed rows. */
export function pruneSubitemState(
  links: SubitemLinks,
  edges: DependencyEdge[],
  removedIds: ReadonlySet<string>,
): { links: SubitemLinks; edges: DependencyEdge[] } {
  const nextLinks: SubitemLinks = {};
  for (const [childId, parentId] of Object.entries(links)) {
    if (removedIds.has(childId) || removedIds.has(parentId)) continue;
    nextLinks[childId] = parentId;
  }
  const nextEdges = edges.filter((edge) => !removedIds.has(edge.blocker) && !removedIds.has(edge.blocked));
  return { links: nextLinks, edges: nextEdges };
}

// --- Dates (cells store 'YYYY-MM-DD'; tolerate full ISO strings) ---

export function parseDateKey(value: string | null | undefined): number | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return null;
  const day = Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000);
  return Number.isFinite(day) ? day : null;
}

export function formatDateKey(day: number): string {
  const date = new Date(day * 86_400_000);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${dayOfMonth}`;
}

/** Sat → Monday (+2), Sun → Monday (+1); weekdays unchanged. */
export function nextWeekday(day: number): number {
  const weekday = ((day + 4) % 7 + 7) % 7; // 1970-01-01 was Thursday → 0=Sunday
  if (weekday === 6) return day + 2;
  if (weekday === 0) return day + 1;
  return day;
}

export function shiftDateString(value: string, deltaDays: number, avoidWeekends: boolean): string {
  const day = parseDateKey(value);
  if (day === null) return value;
  const shifted = day + deltaDays;
  return formatDateKey(avoidWeekend(shifted, avoidWeekends));
}

export function avoidWeekend(day: number, avoidWeekends: boolean): number {
  return avoidWeekends ? nextWeekday(day) : day;
}

/**
 * Notion date-shifting modes (help/sub-items-and-dependencies#dependencies):
 *  - overlap: shift the dependent only when its date would overlap the blocker's new date (moves to the blocker's new start);
 *  - maintain: shift the dependent by the same delta the blocker moved;
 *  - never: no automatic shift.
 * Returns the dependent's new 'YYYY-MM-DD', or null when no shift applies.
 */
export function planDependencyShift(
  mode: DependencyShiftMode,
  blockerOld: string,
  blockerNew: string,
  dependentDate: string,
  avoidWeekends: boolean,
): string | null {
  if (mode === 'never') return null;
  const oldDay = parseDateKey(blockerOld);
  const newDay = parseDateKey(blockerNew);
  const depDay = parseDateKey(dependentDate);
  if (oldDay === null || newDay === null || depDay === null) return null;
  if (oldDay === newDay) return null;
  if (mode === 'maintain') {
    const shifted = depDay + (newDay - oldDay);
    const guarded = avoidWeekend(shifted, avoidWeekends);
    return guarded === depDay ? null : formatDateKey(guarded);
  }
  // overlap: only shift when the dependent now starts before the blocker's new date.
  if (depDay >= newDay) return null;
  const guarded = avoidWeekend(newDay, avoidWeekends);
  return guarded === depDay ? null : formatDateKey(guarded);
}
