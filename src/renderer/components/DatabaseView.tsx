import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, Check, ChevronDown, Columns3, Copy, FileText, Filter, List,
  Download, MoreHorizontal, PanelRightOpen, Plus, Search, SlidersHorizontal, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import {
  aggregateRows, dateRange, evaluateFilterGroup, filterGroupFromRules, flattenFilterRules,
  groupDatabaseRows, sortDatabaseRows,
} from '../../shared/database-query.js';
import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseDetail, DatabaseFilterGroup,
  DatabaseFilterRule, DatabaseRowRecord, DatabaseRowTemplate, DatabaseSort, DatabaseViewType,
} from '../../shared/types.js';
import { AssetImage } from '../assets';
import { PageIcon } from './PageIcon';
import { downloadFile, safeFileName } from './Overlays';
import { DatabaseCell } from './database-cells';
import { FilterGroupEditor, FragmentRows, PropertyEditor } from './database-filters';
import { CALC_LABELS, COLUMN_TYPE_ICONS, FILTER_OPERATOR_LABELS, READ_ONLY_PROPERTY_TYPES, VIEW_ICONS, buildViewCsv, calendarDays, columnWidth, dateKey, evaluateConditionalColors, filterOperators, normalizeViews, readOnlyCellValue, type ConditionalColorRule } from './database-shared';
import { TEXT_BACKGROUNDS, currentThemeHex } from './text-colors';
import { weekStartsOnMonday } from '../settings-snapshot';
import type { SavedDatabaseView } from './database-shared';

interface Props {
  databaseId: string;
  embedded?: boolean;
  onError: (message: string) => void;
  onChanged: () => Promise<void>;
  onOpenPage?: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center') => void;
}

export function DatabaseView({ databaseId, embedded = false, onError, onChanged, onOpenPage, onOpenPeek }: Props): React.ReactElement {
  const [detail, setDetail] = useState<DatabaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [views, setViews] = useState<SavedDatabaseView[]>([]);
  const [activeViewId, setActiveViewId] = useState('');
  const [toolbarPopover, setToolbarPopover] = useState<'view' | 'filter' | 'sort' | 'group' | 'search' | 'more' | 'color' | null>(null);
  const viewMenu = toolbarPopover === 'view';
  const colorOpen = toolbarPopover === 'color';
  const filterOpen = toolbarPopover === 'filter';
  const sortOpen = toolbarPopover === 'sort';
  const groupOpen = toolbarPopover === 'group';
  const searchOpen = toolbarPopover === 'search';
  const moreOpen = toolbarPopover === 'more';
  const [query, setQuery] = useState('');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [sortDescending, setSortDescending] = useState(false);
  const [timelineAnchor, setTimelineAnchor] = useState(() => new Date());
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const [propertyDraft, setPropertyDraft] = useState<DatabaseColumn | null>(null);
  const [propertyPosition, setPropertyPosition] = useState({ left: 0, top: 0 });
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [activeCell, setActiveCell] = useState<{ rowId: string; columnId: string } | null>(null);
  // A→Z "Bulk edit multiple rows" (help/tables#bulk-edit-multiple-rows): select
  // rows with checkboxes, then edit one property across the whole selection.
  const [bulkSelected, setBulkSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkPropertyId, setBulkPropertyId] = useState('');
  const [bulkValue, setBulkValue] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const resizeRef = useRef<{ id: string; startX: number; startWidth: number; width: number } | null>(null);
  const requestRef = useRef(0);
  const versionRef = useRef(-1);
  const viewsRef = useRef<SavedDatabaseView[]>([]);
  const activeViewIdRef = useRef('');
  const filterSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const databaseMutationRef = useRef<Promise<unknown>>(Promise.resolve());
  viewsRef.current = views;
  activeViewIdRef.current = activeViewId;

  const queueDatabaseMutation = useCallback(<T,>(action: () => Promise<T>): Promise<T> => {
    const run = databaseMutationRef.current.then(action);
    databaseMutationRef.current = run.catch(() => undefined);
    return run;
  }, []);

  const load = useCallback(async (quiet = false): Promise<void> => {
    const request = ++requestRef.current;
    if (!quiet) setLoading(true);
    try {
      const next = await api.databases.get(databaseId);
      versionRef.current = await api.changeVersion();
      if (request !== requestRef.current) return;
      setDetail(next);
      setColumnWidths(Object.fromEntries(next.database.columns.map((column) => [column.id, columnWidth(column)])));
      const nextViews = normalizeViews(next.database);
      setViews(nextViews);
      setActiveViewId((current) => {
        if (nextViews.some((item) => item.id === current)) return current;
        const storedActive = next.database.viewConfig.activeViewId;
        return nextViews.some((item) => item.id === storedActive) ? String(storedActive) : nextViews[0]!.id;
      });
    } catch (error) {
      if (request === requestRef.current) onError(error instanceof Error ? error.message : String(error));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [databaseId, onError]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    setBulkSelected(new Set());
    setBulkPropertyId('');
    setBulkValue('');
  }, [databaseId, activeViewId]);

  // Toolbar popovers (view settings, filter, sort…) dismiss with Escape.
  useEffect(() => {
    if (!toolbarPopover) return;
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') setToolbarPopover(null); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toolbarPopover]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void api.changeVersion().then((version) => {
        if (version !== versionRef.current) void load(true);
      }).catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => () => {
    if (!filterSaveTimerRef.current) return;
    clearTimeout(filterSaveTimerRef.current);
    filterSaveTimerRef.current = null;
    const nextViews = viewsRef.current;
    const active = nextViews.find((view) => view.id === activeViewIdRef.current) ?? nextViews[0];
    if (!active) return;
    void api.databases.setView(databaseId, active.type, {
      ...active.config,
      views: nextViews,
      activeViewId: active.id,
    }).catch(() => undefined);
  }, [databaseId]);

  useEffect(() => {
    if (!propertyDraft) return;
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') setPropertyDraft(null); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [propertyDraft]);

  const addRow = async (status?: string, extraCells?: Record<string, CellValue>): Promise<void> => {
    if (!detail) return;
    const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const statusColumn = detail.database.columns.find((column) => column.id === 'status');
    const template = viewsRef.current.find((view) => view.id === activeViewIdRef.current)?.config.template as DatabaseRowTemplate | undefined;
    try {
      await api.databaseRows.add(databaseId, {
        ...(template?.cells ?? {}),
        ...extraCells,
        ...(titleColumn ? { [titleColumn.id]: extraCells?.[titleColumn.id] ?? template?.cells[titleColumn.id] ?? 'Untitled' } : {}),
        ...(statusColumn && status ? { [statusColumn.id]: status } : {}),
      }, { icon: '📄' });
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const saveCell = async (row: DatabaseRowRecord, columnId: string, value: CellValue, expectedRevision: number): Promise<boolean> => {
    try {
      const latestDetail = await api.databases.get(databaseId);
      const latestRow = latestDetail.rows.find((item) => item.id === row.id);
      if (!latestRow) throw new Error('This database row no longer exists.');
      const revision = latestRow.revision === expectedRevision ? latestRow.revision : expectedRevision;
      await api.databaseRows.update(latestRow.id, { ...latestRow.cells, [columnId]: value }, revision);
      await load(true);
      await onChanged();
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      await load(true).catch(() => undefined);
      return false;
    }
  };

  // Bulk edit (A→Z): helpers for row selection + applying one property to many rows.
  const toggleBulkRow = (rowId: string): void => setBulkSelected((current) => {
    const next = new Set(current);
    if (next.has(rowId)) next.delete(rowId); else next.add(rowId);
    return next;
  });
  const toggleBulkAll = (): void => setBulkSelected((current) => {
    const all = rows.length > 0 && rows.every((row) => current.has(row.id));
    return all ? new Set() : new Set(rows.map((row) => row.id));
  });
  const setBulkProperty = (columnId: string): void => {
    setBulkPropertyId(columnId);
    const column = database.columns.find((item) => item.id === columnId);
    setBulkValue(column?.type === 'checkbox' ? 'false' : '');
  };
  const applyBulkEdit = async (): Promise<void> => {
    if (!bulkColumn || bulkSelected.size === 0) return;
    const value: CellValue = bulkColumn.type === 'checkbox'
      ? bulkValue === 'true'
      : bulkColumn.type === 'number'
        ? (bulkValue === '' ? null : Number(bulkValue))
        : bulkValue;
    if (bulkColumn.type === 'number' && value !== null && Number.isNaN(Number(value))) { onError('Enter a number for this property.'); return; }
    let failures = 0;
    try {
      const latestDetail = await api.databases.get(databaseId);
      for (const row of latestDetail.rows) {
        if (!bulkSelected.has(row.id)) continue;
        try {
          await api.databaseRows.update(row.id, { ...row.cells, [bulkColumn.id]: value }, row.revision);
        } catch { failures += 1; }
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      return;
    }
    setBulkSelected(new Set());
    setBulkPropertyId('');
    setBulkValue('');
    await load(true);
    await onChanged();
    if (failures > 0) onError(`${failures} row(s) could not be updated — reload and try again.`);
  };

  // A→Z "Database export to CSV" (help/export-your-content#export-as-markdown-&-csv):
  // export the current view's rows and columns as a CSV file.
  const exportViewCsv = (): void => {
    downloadFile(`${safeFileName(database.name)}.csv`, buildViewCsv(database.columns, rows), 'text/csv');
    setToolbarPopover(null);
  };

  // A→Z "Duplicate view" (help/views-filters-and-sorts): copy a view with its settings.
  const duplicateView = async (): Promise<void> => {
    if (!activeView) return;
    await flushPendingFilters();
    const currentViews = viewsRef.current;
    const source = currentViews.find((item) => item.id === activeView.id) ?? activeView;
    const copy = { ...source, id: `view-${crypto.randomUUID()}`, name: `${source.name} copy`, config: { ...source.config } };
    const nextViews = [...currentViews, copy];
    setViews(nextViews);
    viewsRef.current = nextViews;
    setToolbarPopover(null);
    await persistViews(nextViews, copy.id);
  };

  const mutateColumns = async (updater: (columns: DatabaseColumn[]) => DatabaseColumn[]): Promise<boolean> => {
    return queueDatabaseMutation(async () => {
      try {
        const latest = await api.databases.get(databaseId);
        const columns = updater(latest.database.columns);
        await api.databases.updateColumns(databaseId, columns, latest.database.updatedAt);
        setPropertyDraft(null);
        await load(true);
        await onChanged();
        return true;
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
        await load(true).catch(() => undefined);
        return false;
      }
    });
  };

  const openPropertyEditor = (column: DatabaseColumn | null, element: HTMLElement): void => {
    setToolbarPopover(null);
    const rect = element.getBoundingClientRect();
    setPropertyPosition({ left: Math.min(Math.max(12, rect.left), window.innerWidth - 320), top: Math.min(Math.max(12, rect.bottom + 4), window.innerHeight - 430) });
    setPropertyDraft(column ? { ...column, options: column.options ? [...column.options] : undefined } : { id: '', name: 'New property', type: 'text', width: 200 });
  };

  const commitProperty = async (): Promise<void> => {
    if (!detail || !propertyDraft) return;
    const draft = { ...propertyDraft, name: propertyDraft.name.trim() };
    if (!draft.name) return;
    const id = draft.id || `prop-${Date.now().toString(36)}`;
    await mutateColumns((columns) => columns.some((column) => column.id === draft.id)
      ? columns.map((column) => column.id === draft.id ? { ...draft, id } : column)
      : [...columns, { ...draft, id }]);
  };

  const deleteProperty = async (): Promise<void> => {
    if (!detail || !propertyDraft || detail.database.columns.length <= 1) return;
    await mutateColumns((columns) => columns.length <= 1 ? columns : columns.filter((column) => column.id !== propertyDraft.id));
  };

  const startColumnResize = (column: DatabaseColumn, event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    resizeRef.current = { id: column.id, startX: event.clientX, startWidth: columnWidths[column.id] ?? columnWidth(column), width: columnWidths[column.id] ?? columnWidth(column) };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveColumnResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const resize = resizeRef.current;
    if (!resize) return;
    const width = Math.max(80, Math.min(600, resize.startWidth + event.clientX - resize.startX));
    resize.width = width;
    setColumnWidths((current) => ({ ...current, [resize.id]: width }));
  };
  const finishColumnResize = async (): Promise<void> => {
    const resize = resizeRef.current;
    resizeRef.current = null;
    if (!resize || !detail) return;
    const width = resize.width;
    if (!width || width === resize.startWidth) return;
    await mutateColumns((columns) => columns.map((column) => column.id === resize.id ? { ...column, width } : column));
  };

  const resizeColumnBy = async (column: DatabaseColumn, delta: number): Promise<void> => {
    if (!detail) return;
    const width = Math.max(80, Math.min(600, (columnWidths[column.id] ?? columnWidth(column)) + delta));
    setColumnWidths((current) => ({ ...current, [column.id]: width }));
    await mutateColumns((columns) => columns.map((item) => item.id === column.id ? { ...item, width } : item));
  };

  const removeRow = async (rowId: string): Promise<void> => {
    try {
      await api.databaseRows.delete(rowId);
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const persistViews = async (nextViews: SavedDatabaseView[], nextActiveId: string): Promise<void> => {
    const active = nextViews.find((item) => item.id === nextActiveId) ?? nextViews[0];
    if (!active) return;
    viewsRef.current = nextViews;
    activeViewIdRef.current = nextActiveId;
    setViews(nextViews);
    setActiveViewId(nextActiveId);
    await queueDatabaseMutation(async () => {
      try {
        await api.databases.setView(databaseId, active.type, {
          ...active.config,
          views: nextViews,
          activeViewId: nextActiveId,
        });
        await load(true);
        await onChanged();
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
        await load(true).catch(() => undefined);
      }
    });
  };

  const flushPendingFilters = async (): Promise<void> => {
    if (!filterSaveTimerRef.current) return;
    clearTimeout(filterSaveTimerRef.current);
    filterSaveTimerRef.current = null;
    await persistViews(viewsRef.current, activeViewIdRef.current);
  };

  const addView = async (type: DatabaseViewType): Promise<void> => {
    if (!detail) return;
    await flushPendingFilters();
    let workingDatabase = (await api.databases.get(databaseId)).database;
    if ((type === 'calendar' || type === 'timeline') && !workingDatabase.columns.some((column) => column.type === 'date')) {
      const saved = await mutateColumns((columns) => [...columns, { id: 'date', name: 'Date', type: 'date', width: 160 }]);
      if (!saved) return;
      workingDatabase = (await api.databases.get(databaseId)).database;
    }
    const currentViews = viewsRef.current;
    const count = currentViews.filter((item) => item.type === type).length + 1;
    const baseName = type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : 'Table';
    const config = type === 'board'
      ? { groupBy: 'status', boardColumns: workingDatabase.columns.find((column) => column.id === 'status')?.options ?? ['Not started', 'In progress', 'Done'] }
      : type === 'gallery' ? { cover: 'cover', cardSize: 'medium' }
        : type === 'calendar' ? { dateColumnId: workingDatabase.columns.find((column) => column.type === 'date')?.id ?? 'date', showWeekends: true, peekMode: 'side' }
          : type === 'timeline' ? { dateColumnId: workingDatabase.columns.find((column) => column.type === 'date')?.id ?? 'date', showTable: false, peekMode: 'side' } : {};
    const view: SavedDatabaseView = {
      id: `view-${Date.now().toString(36)}`,
      name: count === 1 ? baseName : `${baseName} ${count}`,
      type,
      config,
    };
    setToolbarPopover(null);
    await persistViews([...currentViews, view], view.id);
  };

  const switchView = async (id: string): Promise<void> => {
    setToolbarPopover(null);
    await flushPendingFilters();
    if (id === activeViewIdRef.current) return;
    await persistViews(viewsRef.current, id);
  };

  const updateFilters = (nextFilters: DatabaseFilterRule[]): void => {
    updateFilterGroup(filterGroupFromRules(nextFilters));
  };

  const updateFilterGroup = (nextGroup: DatabaseFilterGroup): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextViews = viewsRef.current.map((view) => view.id === viewId
      ? { ...view, filterGroup: nextGroup, filters: flattenFilterRules(nextGroup) }
      : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    if (filterSaveTimerRef.current) clearTimeout(filterSaveTimerRef.current);
    filterSaveTimerRef.current = setTimeout(() => {
      filterSaveTimerRef.current = null;
      void persistViews(nextViews, viewId);
    }, 250);
  };

  const updateSorts = (nextSorts: DatabaseSort[]): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, sorts: nextSorts } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

  const updateConfig = (patch: Record<string, unknown>): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, config: { ...view.config, ...patch } } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

  const activeViewFilters = useMemo(
    () => flattenFilterRules(views.find((view) => view.id === activeViewId)?.filterGroup
      ?? filterGroupFromRules(views.find((view) => view.id === activeViewId)?.filters ?? [])),
    [activeViewId, views],
  );

  const rows = useMemo(() => {
    if (!detail) return [];
    const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const completedColumn = detail.database.columns.find((column) => column.id === 'done');
    const normalized = query.trim().toLowerCase();
    const active = views.find((view) => view.id === activeViewId);
    const filterGroup = active?.filterGroup ?? filterGroupFromRules(active?.filters ?? []);
    const sorts = active?.sorts?.length
      ? active.sorts
      : titleColumn ? [{ id: 'default-title', columnId: titleColumn.id, direction: sortDescending ? 'desc' as const : 'asc' as const }] : [];
    const filtered = detail.rows
      .filter((row) => !hideCompleted || !completedColumn || !row.cells[completedColumn.id])
      .filter((row) => !normalized || detail.database.columns.some((column) => String(row.cells[column.id] ?? '').toLowerCase().includes(normalized)));
    return sortDatabaseRows(evaluateFilterGroup(filtered, detail.database.columns, filterGroup), detail.database.columns, sorts);
  }, [activeViewId, detail, hideCompleted, query, sortDescending, views]);

  if (loading && !detail) return <div className="view-loading">Loading database…</div>;
  if (!detail) return <div className="empty-state"><h2>Database not found</h2><p>This view may have been removed.</p></div>;

  const database = detail.database;
  const bulkColumn = database.columns.find((column) => column.id === bulkPropertyId) ?? null;
  const activeView = views.find((item) => item.id === activeViewId) ?? views[0];
  const viewType = activeView?.type ?? database.viewType;
  const activeFilterGroup = activeView?.filterGroup ?? filterGroupFromRules(activeView?.filters ?? []);
  const activeSorts = activeView?.sorts ?? [];
  const titleColumn = database.columns.find((column) => column.id === 'title') ?? database.columns[0];
  const statusColumn = database.columns.find((column) => column.id === 'status');
  const completedColumn = database.columns.find((column) => column.id === 'done');
  const config = (activeView?.config ?? database.viewConfig) as {
    groupBy?: string; boardColumns?: string[]; cover?: string; cardSize?: string; cardPreview?: string;
    dateColumnId?: string; endDateColumnId?: string; showWeekends?: boolean; peekMode?: string; showTable?: boolean;
    aggregations?: Record<string, DatabaseAggregation>; template?: DatabaseRowTemplate;
    conditionalColors?: ConditionalColorRule[];
  };
  const conditionalColors = Array.isArray(config.conditionalColors) ? config.conditionalColors : [];
  const { rowColors: conditionalRowColors, cellColors: conditionalCellColors } = evaluateConditionalColors(rows, database.columns, conditionalColors);
  const updateConditionalColors = (next: ConditionalColorRule[]): void => updateConfig({ conditionalColors: next.length > 0 ? next : undefined });
  const addConditionalColor = (): void => updateConditionalColors([...conditionalColors, {
    id: `color-${crypto.randomUUID()}`,
    columnId: database.columns.find((column) => column.id !== 'title')?.id ?? database.columns[0]?.id ?? 'title',
    operator: 'is', value: '', color: 'red', apply: 'row',
  }]);
  const groupColumn = database.columns.find((column) => column.id === config.groupBy)
    ?? database.columns.find((column) => column.id === 'status');
  const boardColumns = Array.isArray(config.boardColumns) && config.boardColumns.every((item) => typeof item === 'string')
    ? config.boardColumns
    : groupColumn?.options ?? [];
  const groupedByStatus = Boolean(groupColumn);
  const calendarDateColumn = database.columns.find((column) => column.id === config.dateColumnId && column.type === 'date')
    ?? database.columns.find((column) => column.type === 'date');
  const showWeekends = config.showWeekends !== false;
  const visibleCalendarDays = calendarDays(calendarMonth, showWeekends, weekStartsOnMonday());
  const calendarRowsByDate = new Map<string, DatabaseRowRecord[]>();
  for (const row of rows) {
    const value = calendarDateColumn ? String(row.cells[calendarDateColumn.id] ?? '') : '';
    if (!value) continue;
    const list = calendarRowsByDate.get(value) ?? [];
    list.push(row);
    calendarRowsByDate.set(value, list);
  }
  const undatedRows = calendarDateColumn ? rows.filter((row) => !row.cells[calendarDateColumn.id]) : rows;
  const timelineDateColumn = database.columns.find((column) => column.id === config.dateColumnId && column.type === 'date')
    ?? database.columns.find((column) => column.type === 'date');
  const timelineEndColumn = database.columns.find((column) => column.id === config.endDateColumnId && column.type === 'date');
  const timelineStart = new Date(timelineAnchor.getFullYear(), timelineAnchor.getMonth() - 4, 1, 12);
  const timelineEnd = new Date(timelineAnchor.getFullYear(), timelineAnchor.getMonth() + 5, 0, 12);
  const timelineDays = Array.from({ length: Math.round((timelineEnd.getTime() - timelineStart.getTime()) / 86_400_000) + 1 }, (_, index) => {
    const day = new Date(timelineStart);
    day.setDate(timelineStart.getDate() + index);
    return day;
  });
  const timelineMonthGroups: Array<{ label: string; days: number }> = [];
  for (const day of timelineDays) {
    const label = day.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const last = timelineMonthGroups.at(-1);
    if (last?.label === label) last.days += 1;
    else timelineMonthGroups.push({ label, days: 1 });
  }
  const timelineTodayIndex = timelineDays.findIndex((day) => dateKey(day) === dateKey(new Date()));

  const openRow = (row: DatabaseRowRecord): void => {
    if (!row.pageId) return;
    // Notion: gallery cards open in center peek by default; other views open side unless configured.
    const defaultMode = viewType === 'gallery' ? 'center' : 'side';
    const mode = config.peekMode === 'full' || config.peekMode === 'center' || config.peekMode === 'side' ? config.peekMode : defaultMode;
    if (mode === 'full') onOpenPage?.(row.pageId);
    else if (onOpenPeek) onOpenPeek(row.pageId, mode);
    else onOpenPage?.(row.pageId);
  };

  const renderRowActions = (row: DatabaseRowRecord): React.ReactElement => (
    <button type="button" className="row-delete" onClick={() => void removeRow(row.id)} aria-label={`Delete ${String(titleColumn ? row.cells[titleColumn.id] ?? 'row' : 'row')}`} title="Delete row"><Trash2 size={13} /></button>
  );

  const renderTitle = (row: DatabaseRowRecord, card = false): React.ReactElement => titleColumn ? (
    <DatabaseCell column={titleColumn} value={row.cells[titleColumn.id] ?? ''} revision={row.revision} compact={card} onSave={(value, expectedRevision) => saveCell(row, titleColumn.id, value, expectedRevision)} />
  ) : <span>Untitled</span>;

  const tableGroups = config.groupBy && groupColumn
    ? groupDatabaseRows(rows, groupColumn, config.boardColumns)
    : [{ key: '', label: '', rows }];

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLTableCellElement>, row: DatabaseRowRecord, columnIndex: number): void => {
    if (event.target !== event.currentTarget) return;
    const table = event.currentTarget.closest('table');
    if (!table) return;
    const rowElements = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr[data-row-id]'));
    const rowIndex = rowElements.indexOf(event.currentTarget.closest('tr')!);
    let nextRow = rowIndex;
    let nextColumn = columnIndex;
    if (event.key === 'ArrowUp') nextRow = Math.max(0, rowIndex - 1);
    else if (event.key === 'ArrowDown') nextRow = Math.min(rowElements.length - 1, rowIndex + 1);
    else if (event.key === 'ArrowLeft') nextColumn = Math.max(0, columnIndex - 1);
    else if (event.key === 'ArrowRight') nextColumn = Math.min(database.columns.length - 1, columnIndex + 1);
    else if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.querySelector<HTMLElement>('input,select,button')?.focus();
      return;
    } else return;
    event.preventDefault();
    const nextRowId = rowElements[nextRow]?.dataset.rowId;
    const nextColumnId = database.columns[nextColumn]?.id;
    if (!nextRowId || !nextColumnId) return;
    setActiveCell({ rowId: nextRowId, columnId: nextColumnId });
    const cell = table.querySelector<HTMLElement>(`tbody tr[data-row-id="${CSS.escape(nextRowId)}"] td[data-column-id="${CSS.escape(nextColumnId)}"]`);
    cell?.focus();
  };

  return (
    <section className={`database-view ${embedded ? 'is-embedded' : ''}`} aria-label={database.name}>
      {!embedded && (
        <header className="database-header">
          <div className="database-title-icon"><PageIcon name={database.icon} size={34} /></div>
          <div><h1 dir="auto">{database.name}</h1>{database.description && <p dir="auto">{database.description}</p>}</div>
        </header>
      )}
      {embedded && database.name === 'Studue Web' && <h2 className="database-section-title">Courses</h2>}

      <div className="database-toolbar">
        <div className="view-tabs">
          <div className="view-tabs-scroll" role="tablist" aria-label="Database views">
            {views.map((view) => (
              <button
                type="button" key={view.id}
                className={`view-tab ${view.id === activeViewId ? 'is-active' : ''}`}
                role="tab" aria-selected={view.id === activeViewId}
                onClick={() => void switchView(view.id)}
              >
                {VIEW_ICONS[view.type]}<span>{view.name}</span>
              </button>
            ))}
          </div>
          <div className="view-add-wrap">
            <button type="button" className="view-add-button" onClick={() => setToolbarPopover((current) => current === 'view' ? null : 'view')} aria-label="Add view" title="Add view" aria-expanded={viewMenu}><Plus size={15} /></button>
            {viewMenu && (
              <div className="database-popover view-menu" role="dialog" aria-label="Add a new view">
                <div className="popover-title">Add a new view</div>
                <div className="view-menu-grid">
                  {(['table', 'board', 'gallery', 'list', 'calendar', 'timeline'] as DatabaseViewType[]).map((type) => (
                    <button type="button" key={type} className="view-menu-item" onClick={() => void addView(type)} aria-label={`Add ${type} view`}>
                      <span className="view-menu-icon">{VIEW_ICONS[type]}</span>
                      <span>{type === 'table' ? 'Table' : type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : 'Timeline'}</span>
                    </button>
                  ))}
                </div>
                <div className="menu-separator" />
                <button type="button" className="view-menu-secondary" disabled title="Local single-source database"><Plus size={14} />New data source</button>
                <button type="button" className="view-menu-secondary" onClick={() => void duplicateView()}><Copy size={14} />Duplicate current view</button>
              </div>
            )}
          </div>
        </div>
        <div className="database-actions">
          {searchOpen && (
            <div className="database-search"><Search size={13} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search rows" aria-label="Search rows" /><button type="button" onClick={() => { setToolbarPopover(null); setQuery(''); }} aria-label="Close search"><X size={13} /></button></div>
          )}
          <button type="button" className={`icon-button small ${conditionalColors.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'color' ? null : 'color')} title="View settings" aria-label="View settings" aria-expanded={colorOpen}><SlidersHorizontal size={15} /></button>
          <button type="button" className={`icon-button small ${hideCompleted || activeViewFilters.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'filter' ? null : 'filter')} title="Filter" aria-label="Filter rows" aria-expanded={filterOpen}><Filter size={15} /></button>
          <button type="button" className={`icon-button small ${(activeView?.sorts?.length ?? 0) > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'sort' ? null : 'sort')} title="Sort rows" aria-label="Sort rows" aria-expanded={sortOpen}><ArrowDownUp size={15} /></button>
          <button type="button" className={`icon-button small ${config.groupBy ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'group' ? null : 'group')} title="Group rows" aria-label="Group rows" aria-expanded={groupOpen}><Columns3 size={15} /></button>
          <button type="button" className="icon-button small" onClick={() => setToolbarPopover((current) => current === 'search' ? null : 'search')} title="Search" aria-label="Search rows"><Search size={15} /></button>
          <button type="button" className="icon-button small database-more" title="More" aria-label="More database actions" onClick={() => setToolbarPopover((current) => current === 'more' ? null : 'more')}><MoreHorizontal size={16} /></button>
          <div className="new-button-group">
            <button type="button" className="new-button" onClick={() => void addRow(boardColumns[0])}><Plus size={14} /><span>New</span></button>
            <button type="button" className="new-button-caret" onClick={() => void addRow(boardColumns[0])} aria-label="New row" title="New row"><ChevronDown size={13} /></button>
          </div>
          {moreOpen && (
            <div className="database-popover more-popover">
              <button type="button" onClick={() => { setHideCompleted((value) => !value); setToolbarPopover(null); }}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); setToolbarPopover(null); }}><X size={14} />Clear filters</button>
              <button type="button" onClick={exportViewCsv}><Download size={14} />Export view as CSV</button>
              <div className="menu-separator" />
              <button type="button" disabled={rows.length === 0} onClick={() => {
                const first = rows[0];
                if (!first || !titleColumn) return;
                updateConfig({ template: { name: String(first.cells[titleColumn.id] ?? 'Untitled'), cells: { ...first.cells } } });
                setToolbarPopover(null);
              }}><FileText size={14} />Save first row as template</button>
              {config.template && (
                <>
                  <button type="button" onClick={() => { void addRow(); setToolbarPopover(null); }}><Plus size={14} />New from “{config.template.name}”</button>
                  <button type="button" onClick={() => { updateConfig({ template: undefined }); setToolbarPopover(null); }}><X size={14} />Delete row template</button>
                </>
              )}
            </div>
          )}
          {colorOpen && (
            <div className="database-popover color-popover" role="dialog" aria-label="View settings">
              <div className="popover-title">View settings</div>
              <div className="color-popover-heading">Conditional color</div>
              {conditionalColors.map((rule, index) => {
                const column = database.columns.find((item) => item.id === rule.columnId);
                const operators = filterOperators(column);
                const patch = (changes: Partial<ConditionalColorRule>): void => updateConditionalColors(conditionalColors.map((item) => item.id === rule.id ? { ...item, ...changes } : item));
                return (
                  <div className="color-rule" key={rule.id}>
                    <select aria-label={`Color by property ${index + 1}`} value={rule.columnId} onChange={(event) => {
                      const nextColumn = database.columns.find((item) => item.id === event.target.value);
                      const nextOperators = filterOperators(nextColumn);
                      patch({ columnId: event.target.value, operator: nextOperators.includes(rule.operator) ? rule.operator : nextOperators[0] ?? 'is' });
                    }}>
                      {database.columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                    <select aria-label={`Color rule ${index + 1}`} value={rule.operator} onChange={(event) => patch({ operator: event.target.value as ConditionalColorRule['operator'] })}>
                      {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
                    </select>
                    {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
                      <input aria-label={`Color rule value ${index + 1}`} value={rule.value} placeholder="Value" onChange={(event) => patch({ value: event.target.value })} />
                    )}
                    <div className="color-swatches" role="group" aria-label={`Page background color ${index + 1}`}>
                      {TEXT_BACKGROUNDS.map((color) => (
                        <button key={color.name} type="button" className={`color-swatch ${rule.color === color.name ? 'is-active' : ''}`} aria-label={color.name} title={color.name} style={{ background: currentThemeHex(color) }} onClick={() => patch({ color: color.name })} />
                      ))}
                    </div>
                    {viewType === 'table' && (
                      <select aria-label={`Apply to ${index + 1}`} value={rule.apply} onChange={(event) => patch({ apply: event.target.value as ConditionalColorRule['apply'] })}>
                        <option value="row">Row</option>
                        <option value="property">Property</option>
                      </select>
                    )}
                    <button type="button" className="icon-button small" aria-label="Delete color setting" onClick={() => updateConditionalColors(conditionalColors.filter((item) => item.id !== rule.id))}><Trash2 size={13} /></button>
                  </div>
                );
              })}
              <button type="button" className="view-menu-secondary" onClick={addConditionalColor}><Plus size={14} />New color setting</button>
            </div>
          )}
          {filterOpen && (
            <div className="database-popover filter-popover">
              <div className="popover-title">Filter</div>
              <button type="button" onClick={() => setHideCompleted((value) => !value)}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <FilterGroupEditor group={activeFilterGroup} columns={database.columns} onChange={updateFilterGroup} />
              <div className="menu-separator" />
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); }}><X size={14} />Clear filters</button>
            </div>
          )}
          {sortOpen && (
            <div className="database-popover sort-popover">
              <div className="popover-title">Sort</div>
              {activeSorts.map((sort) => (
                <div className="sort-rule" key={sort.id}>
                  <select aria-label="Sort property" value={sort.columnId} onChange={(event) => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, columnId: event.target.value } : item))}>
                    {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                  </select>
                  <button type="button" onClick={() => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, direction: item.direction === 'asc' ? 'desc' : 'asc' } : item))}>{sort.direction === 'asc' ? 'Ascending' : 'Descending'}</button>
                  <button type="button" className="filter-remove" aria-label="Remove sort" onClick={() => updateSorts(activeSorts.filter((item) => item.id !== sort.id))}><X size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => updateSorts([...activeSorts, { id: `sort-${crypto.randomUUID()}`, columnId: titleColumn?.id ?? database.columns[0]?.id ?? 'title', direction: 'asc' }])}><Plus size={14} />Add sort</button>
            </div>
          )}
          {groupOpen && (
            <div className="database-popover group-popover">
              <div className="popover-title">Group</div>
              <select aria-label="Group property" value={config.groupBy ?? ''} onChange={(event) => {
                const column = database.columns.find((item) => item.id === event.target.value);
                updateConfig({ groupBy: event.target.value || undefined, boardColumns: column?.options ?? [] });
              }}>
                <option value="">None</option>
                {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              {config.groupBy && <button type="button" onClick={() => updateConfig({ groupBy: undefined, boardColumns: [] })}><X size={14} />Remove grouping</button>}
            </div>
          )}
        </div>
      </div>

      {viewType === 'board' && (
        <div className="board-scroll">
          <div className="board-view">
            {boardColumns.map((column, columnIndex) => {
              const columnRows = rows.filter((row) => !groupedByStatus || String(row.cells[groupColumn!.id] ?? '') === column);
              const colorIndex = columnIndex % 4;
              return (
                <section
                  className="board-column"
                  key={column}
                  aria-label={column}
                  onDragOver={(event) => { if (groupedByStatus) event.preventDefault(); }}
                  onDrop={() => {
                    if (!groupedByStatus || !draggedRowId || !groupColumn) return;
                    const row = detail.rows.find((item) => item.id === draggedRowId);
                    if (row && row.cells[groupColumn.id] !== column) void saveCell(row, groupColumn.id, column, row.revision);
                    setDraggedRowId(null);
                  }}
                >
                  <header className="board-column-header">
                    <span className={`board-status-dot color-${colorIndex}`} />
                    <strong dir="auto">{column}</strong>
                    <span className="board-count">{columnRows.length}</span>
                    <button type="button" className="icon-button small" onClick={() => void addRow(column)} aria-label={`Add to ${column}`} title={`Add to ${column}`}><Plus size={14} /></button>
                    <button type="button" className="icon-button small" title="Column options" aria-label={`${column} options`} onClick={() => { setToolbarPopover(null); setColumnMenu(columnMenu === column ? null : column); }}><MoreHorizontal size={14} /></button>
                    {columnMenu === column && (
                      <div className="database-popover column-popover">
                        <button type="button" onClick={() => { void addRow(column); setColumnMenu(null); }}><Plus size={14} />Add card</button>
                        <button type="button" onClick={() => { setSortDescending((value) => !value); setColumnMenu(null); }}><ArrowDownUp size={14} />Sort by name</button>
                      </div>
                    )}
                  </header>
                  <div className="board-cards">
                    {columnRows.map((row) => (
                      <article
                        className="board-card"
                        key={row.id}
                        style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                        draggable
                        onDragStart={() => setDraggedRowId(row.id)}
                        onDragEnd={() => setDraggedRowId(null)}
                        onClick={(event) => {
                          if ((event.target as HTMLElement).closest('input, select, button')) return;
                          if (row.pageId) openRow(row);
                        }}
                      >
                        <div className="board-card-title"><PageIcon name={row.icon ?? '📄'} size={17} />{renderTitle(row, true)}</div>
                        {completedColumn && config.cardPreview !== 'none' && <div className="board-card-property"><DatabaseCell column={completedColumn} value={row.cells[completedColumn.id] ?? false} revision={row.revision} compact onSave={(value, expectedRevision) => saveCell(row, completedColumn.id, value, expectedRevision)} /></div>}
                        {renderRowActions(row)}
                      </article>
                    ))}
                    <button type="button" className="board-new-page" onClick={() => void addRow(column)}><Plus size={14} /><span>New page</span></button>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {viewType === 'gallery' && (
        <div className="gallery-view">
          {rows.map((row) => {
            const status = database.columns.find((column) => column.id === 'status');
            const secondary = database.columns.find((column) => column.id !== 'title' && column.id !== 'done' && column.id !== 'status');
            const propertyColumns = [status, secondary].filter((column): column is DatabaseColumn => Boolean(column)).slice(0, 2);
            const pillTypes = ['status', 'select', 'multiSelect'];
            const visibleProps = database.columns.some((column) => column.id === 'year')
              ? database.columns.filter((column) => column.id === 'year' || column.id === 'term')
              : propertyColumns;
            return (
              <article
                className="gallery-card"
                key={row.id}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('input, select, button')) return;
                  if (row.pageId) openRow(row);
                }}
              >
                {row.cover ? <div className="gallery-cover"><AssetImage reference={row.cover} alt="" loading="lazy" /></div> : null}
                <div className="gallery-card-body">
                  <div className="gallery-card-title">
                    <PageIcon name={row.icon ?? '📄'} size={17} />
                    <span className="gallery-card-title-text">{titleColumn ? String(row.cells[titleColumn.id] ?? '') : 'Untitled'}</span>
                  </div>
                  <div className="gallery-properties">
                    {visibleProps.map((column) => {
                      const value = String(row.cells[column.id] ?? '');
                      if (!value) return null;
                      return pillTypes.includes(column.type)
                        ? <span key={column.id} className="gallery-badge">{value}</span>
                        : <span key={column.id} className="gallery-prop">{value}</span>;
                    })}
                  </div>
                </div>
                {renderRowActions(row)}
              </article>
            );
          })}
          <button type="button" className="gallery-new-card" onClick={() => void addRow()}><Plus size={14} /><span>New page</span></button>
        </div>
      )}

      {viewType === 'list' && (
        <div className="list-view">
          {rows.map((row) => (
            <div className="list-row" key={row.id} style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined} onClick={(event) => {
              if ((event.target as HTMLElement).closest('input, select, button')) return;
              openRow(row);
            }}>
              <div className="list-row-title"><PageIcon name={row.icon ?? '📄'} size={22} />{renderTitle(row)}</div>
              <div className="list-row-properties">
                {database.columns.filter((column) => column.id !== titleColumn?.id).slice(0, 3).map((column) => (
                  <DatabaseCell key={column.id} column={column} value={row.cells[column.id] ?? ''} revision={row.revision} compact readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} />
                ))}
              </div>
              {renderRowActions(row)}
            </div>
          ))}
          <button type="button" className="list-new-page" onClick={() => void addRow()}><Plus size={14} />New page</button>
        </div>
      )}

      {viewType === 'calendar' && (
        <div className="calendar-view">
          <div className="calendar-toolbar">
            <strong>{calendarMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
            <div>
              <button type="button" aria-label="Previous month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
              <button type="button" onClick={() => setCalendarMonth(new Date())}>Today</button>
              <button type="button" aria-label="Next month" onClick={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
              <button type="button" className={showWeekends ? 'is-active' : ''} onClick={() => void persistViews(views.map((view) => view.id === activeViewId ? { ...view, config: { ...view.config, showWeekends: !showWeekends } } : view), activeViewId)}>Show weekends</button>
            </div>
          </div>
          <div className={`calendar-weekdays ${showWeekends ? '' : 'hide-weekends'}`}>
            {(showWeekends
              ? (weekStartsOnMonday() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'])
              : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']).map((day) => <span key={day}>{day}</span>)}
          </div>
          <div className={`calendar-grid ${showWeekends ? '' : 'hide-weekends'}`}>
            {visibleCalendarDays.map((day) => {
              const key = dateKey(day);
              const dayRows = calendarRowsByDate.get(key) ?? [];
              return (
                <div
                  className={`calendar-cell ${day.getMonth() !== calendarMonth.getMonth() ? 'is-outside' : ''} ${key === dateKey(new Date()) ? 'is-today' : ''}`}
                  key={key}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest('button, input, select') || !calendarDateColumn) return;
                    void addRow(undefined, { [calendarDateColumn.id]: key });
                  }}
                >
                  <span className="calendar-day-number">{day.getDate()}</span>
                  {dayRows.map((row) => (
                    <button type="button" className="calendar-event" key={row.id} style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined} onClick={() => openRow(row)}>
                      <PageIcon name={row.icon ?? '📄'} size={14} /><span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span>
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          {undatedRows.length > 0 && (
            <div className="calendar-undated">
              <strong>No date ({undatedRows.length})</strong>
              {undatedRows.map((row) => <button type="button" key={row.id} onClick={() => openRow(row)}>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</button>)}
            </div>
          )}
        </div>
      )}

      {viewType === 'timeline' && (
        <div className="timeline-view">
          <div className="timeline-toolbar">
            <div>
              <button type="button" aria-label="Previous timeline month" onClick={() => setTimelineAnchor((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))}>‹</button>
              <button type="button" onClick={() => setTimelineAnchor(new Date())}>Today</button>
              <button type="button" aria-label="Next timeline month" onClick={() => setTimelineAnchor((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))}>›</button>
              <strong>Month</strong>
            </div>
            <div>
              <select aria-label="Timeline start date" value={timelineDateColumn?.id ?? ''} onChange={(event) => updateConfig({ dateColumnId: event.target.value })}>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              <select aria-label="Timeline end date" value={timelineEndColumn?.id ?? ''} onChange={(event) => updateConfig({ endDateColumnId: event.target.value || undefined })}>
                <option value="">Same as start</option>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              <button type="button" className={config.showTable ? 'is-active' : ''} onClick={() => updateConfig({ showTable: !config.showTable })}>Show table</button>
            </div>
          </div>
          <div className="timeline-scroll">
            <div className="timeline-inner" style={{ width: 200 + timelineDays.length * 40 }}>
              <div className="timeline-header">
                <div className="timeline-corner">Name</div>
                <div className="timeline-month-row" style={{ width: timelineDays.length * 40 }}>
                  {timelineMonthGroups.map((month) => <div key={month.label} style={{ width: month.days * 40 }}>{month.label}</div>)}
                </div>
                <div className="timeline-day-row" style={{ width: timelineDays.length * 40 }}>
                  {timelineDays.map((day) => <span key={dateKey(day)} className={day.getDay() === 0 || day.getDay() === 6 ? 'is-weekend' : ''}>{day.getDate()}</span>)}
                </div>
              </div>
              {rows.map((row) => {
                const range = timelineDateColumn ? dateRange(row.cells[timelineDateColumn.id]) : null;
                const endRange = timelineEndColumn ? dateRange(row.cells[timelineEndColumn.id]) : null;
                const start = range?.start ?? timelineStart.getTime();
                const end = endRange?.end ?? range?.end ?? start;
                const startIndex = Math.max(0, Math.min(timelineDays.length - 1, Math.floor((start - timelineStart.getTime()) / 86_400_000)));
                const endIndex = Math.max(startIndex, Math.min(timelineDays.length - 1, Math.floor((end - timelineStart.getTime()) / 86_400_000)));
                return (
                  <div className="timeline-row" key={row.id}>
                    <button type="button" className="timeline-row-title" onClick={() => openRow(row)}><PageIcon name={row.icon ?? '📄'} size={15} /><span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span></button>
                    <div className="timeline-track" style={{ width: timelineDays.length * 40 }}>
                      {timelineTodayIndex >= 0 && <span className="timeline-today" style={{ left: timelineTodayIndex * 40 }} />}
                      {range && <button type="button" className="timeline-bar" style={{ left: startIndex * 40, width: (endIndex - startIndex + 1) * 40, ...(conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : {}) }} onClick={() => openRow(row)}>{titleColumn ? String(row.cells[titleColumn.id] ?? '') : ''}</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {rows.some((row) => !timelineDateColumn || !row.cells[timelineDateColumn.id]) && (
            <div className="timeline-undated"><strong>No date</strong>{rows.filter((row) => !timelineDateColumn || !row.cells[timelineDateColumn.id]).map((row) => <button type="button" key={row.id} onClick={() => openRow(row)}>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</button>)}</div>
          )}
        </div>
      )}

      {viewType === 'table' && (
        <div className="table-scroll">
          <table className="data-table" style={{ width: database.columns.reduce((sum, column) => sum + (columnWidths[column.id] ?? columnWidth(column)), 0) + 68 }}>
            <colgroup><col className="table-select-col" style={{ width: 28 }} />{database.columns.map((column) => <col key={column.id} style={{ width: columnWidths[column.id] ?? columnWidth(column) }} />)}<col style={{ width: 40 }} /></colgroup>
            <thead><tr>
              <th className="table-select-cell">
                <input
                  type="checkbox" aria-label="Select all rows"
                  checked={rows.length > 0 && rows.every((row) => bulkSelected.has(row.id))}
                  ref={(element) => { if (element) element.indeterminate = rows.length > 0 && rows.some((row) => bulkSelected.has(row.id)) && !rows.every((row) => bulkSelected.has(row.id)); }}
                  onChange={toggleBulkAll}
                />
              </th>
              {database.columns.map((column) => (
                <th key={column.id} style={{ width: columnWidths[column.id] ?? columnWidth(column) }}>
                  <button type="button" className="database-property" onClick={(event) => openPropertyEditor(column, event.currentTarget)}>
                    <span className="database-property-icon" aria-hidden="true">{COLUMN_TYPE_ICONS[column.type] ?? COLUMN_TYPE_ICONS.text}</span>
                    <span className="database-property-name">{column.name}</span>
                  </button>
                  <div
                    className="column-resize-handle" role="separator" tabIndex={0} aria-label={`Resize ${column.name}`} aria-orientation="vertical"
                    onPointerDown={(event) => startColumnResize(column, event)} onPointerMove={moveColumnResize}
                    onPointerUp={() => void finishColumnResize()} onPointerCancel={() => void finishColumnResize()}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        event.preventDefault(); void resizeColumnBy(column, event.key === 'ArrowLeft' ? -10 : 10);
                      }
                    }}
                  />
                </th>
              ))}
              <th className="add-property-cell"><button type="button" aria-label="Add property" title="Add property" onClick={(event) => openPropertyEditor(null, event.currentTarget)}><Plus size={14} /></button></th>
            </tr></thead>
            <tbody>
              {tableGroups.map((group) => (
                <FragmentRows key={group.key} groupLabel={group.label} columnCount={database.columns.length + 2}>
                  {group.rows.map((row) => (
                    <tr
                      key={row.id}
                      data-row-id={row.id}
                      className={bulkSelected.has(row.id) ? 'is-bulk-selected' : ''}
                      style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('input, select, button')) return;
                        openRow(row);
                      }}
                    >
                      <td className="table-select-cell" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="checkbox" aria-label={`Select row ${String(row.cells[titleColumn?.id ?? 'title'] ?? '').slice(0, 40) || 'Untitled'}`}
                          checked={bulkSelected.has(row.id)}
                          onChange={() => toggleBulkRow(row.id)}
                        />
                      </td>
                      {database.columns.map((column, columnIndex) => (
                        <td
                          key={column.id}
                          data-column-id={column.id}
                          className={column.id === 'title' ? 'title-cell' : `col-${column.type}`}
                          style={conditionalCellColors.get(`${row.id}:${column.id}`) ? { backgroundColor: conditionalCellColors.get(`${row.id}:${column.id}`) } : undefined}
                          tabIndex={(!activeCell && row === rows[0] && columnIndex === 0) || (activeCell?.rowId === row.id && activeCell.columnId === column.id) ? 0 : -1}
                          onFocus={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                          onKeyDown={(event) => handleGridKeyDown(event, row, columnIndex)}
                        >
                          {column.id === titleColumn?.id && <PageIcon name={row.icon ?? '📄'} size={18} />}
                          <DatabaseCell column={column} value={row.cells[column.id] ?? ''} revision={row.revision} readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} onAddOption={(columnId, value) => mutateColumns((columns) => columns.map((item) => item.id === columnId ? { ...item, options: [...(item.options ?? []), value] } : item)).then(() => undefined)} />
                          {column.id === titleColumn?.id && row.pageId && (
                            <button
                              type="button" className="row-quick row-quick-open" aria-label="Open in side peek"
                              onClick={(event) => {
                                event.stopPropagation();
                                const pageId = row.pageId;
                                if (!pageId) return;
                                if (onOpenPeek) onOpenPeek(pageId, 'side');
                                else onOpenPage?.(pageId);
                              }}
                            ><span className="row-quick-face"><span>Open</span><PanelRightOpen size={16} aria-hidden="true" /></span></button>
                          )}
                          {column.id !== titleColumn?.id && !['checkbox', 'status', 'select', 'date'].includes(column.type) && (
                            <button
                              type="button" className="row-quick row-quick-copy" aria-label="Copy to Clipboard"
                              onClick={(event) => {
                                event.stopPropagation();
                                void navigator.clipboard?.writeText(String(row.cells[column.id] ?? '')).catch(() => undefined);
                              }}
                            ><Copy size={16} aria-hidden="true" /></button>
                          )}
                        </td>
                      ))}
                      <td>{renderRowActions(row)}</td>
                    </tr>
                  ))}
                </FragmentRows>
              ))}
              <tr className="table-new-row"><td colSpan={database.columns.length + 2}><button type="button" onClick={() => void addRow()}><Plus size={14} />New page</button></td></tr>
            </tbody>
            <tfoot>
              <tr>
                <td className="footer-select" aria-hidden="true" />
                {database.columns.map((column) => {
                  const aggregation = config.aggregations?.[column.id];
                  return (
                    <td className="footer-calc" key={column.id}>
                      {aggregation && (
                        <span className="calc-label" aria-hidden="true">{CALC_LABELS[aggregation] ?? aggregation}<span className="calc-value aggregation-value">{aggregateRows(rows, column, aggregation)}</span></span>
                      )}
                      <select aria-label={`Aggregate ${column.name}`} value={aggregation ?? ''} onChange={(event) => updateConfig({ aggregations: { ...(config.aggregations ?? {}), [column.id]: event.target.value || undefined } })}>
                        <option value="">Calculate</option>
                        {(['countAll', 'countValues', 'countUnique', 'countEmpty', 'countNotEmpty', 'percentEmpty', 'percentNotEmpty', 'earliest', 'latest', 'dateRange', 'sum', 'average', 'median', 'min', 'max', 'range'] as DatabaseAggregation[]).map((type) => <option key={type} value={type}>{type.replace(/([A-Z])/g, ' $1')}</option>)}
                      </select>
                    </td>
                  );
                })}
                <td />
              </tr>
            </tfoot>
          </table>
          {bulkSelected.size > 0 && (
            <div className="bulk-edit-bar" role="toolbar" aria-label="Bulk edit selected rows">
              <strong className="bulk-edit-count">{bulkSelected.size} selected</strong>
              <select aria-label="Bulk edit property" value={bulkPropertyId} onChange={(event) => setBulkProperty(event.target.value)}>
                <option value="">Edit property…</option>
                {database.columns.filter((column) => !READ_ONLY_PROPERTY_TYPES.has(column.type)).map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              {bulkColumn && (bulkColumn.type === 'select' || bulkColumn.type === 'status') ? (
                <select aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
                  <option value="">Empty</option>
                  {(bulkColumn.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : bulkColumn?.type === 'checkbox' ? (
                <select aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}><option value="true">Checked</option><option value="false">Unchecked</option></select>
              ) : bulkColumn?.type === 'date' ? (
                <input type="date" aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)} />
              ) : bulkColumn ? (
                <input aria-label="Bulk edit value" placeholder="New value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)} />
              ) : null}
              <button type="button" className="bulk-edit-apply" disabled={!bulkColumn} onClick={() => void applyBulkEdit()}>Apply</button>
              <button type="button" className="text-button" onClick={() => { setBulkSelected(new Set()); setBulkPropertyId(''); setBulkValue(''); }}>Clear</button>
            </div>
          )}
          {rows.length === 0 && <div className="table-empty-message">No rows match the current filters.</div>}
        </div>
      )}
      {propertyDraft && (
        <PropertyEditor
          draft={propertyDraft} onChange={setPropertyDraft} position={propertyPosition}
          canDelete={Boolean(propertyDraft.id) && database.columns.length > 1}
          databaseName={database.name}
          onSave={() => void commitProperty()} onDelete={() => void deleteProperty()} onClose={() => setPropertyDraft(null)}
        />
      )}
    </section>
  );
}
