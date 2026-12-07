import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, Check, ChevronDown, ChevronRight, Columns3, Copy, CornerDownRight, FileText, Filter, Link2, List,
  Download, Lock, Maximize2, MoreHorizontal, PanelRightOpen, Plus, Search, SlidersHorizontal, Smile, Trash2, X,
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
import { NotionPopover } from './RadixUI';
import { downloadFile, safeFileName } from './Overlays';
import { DatabaseCell } from './database-cells';
import { FilterGroupEditor, FragmentRows, PropertyEditor } from './database-filters';
import { CALC_LABELS, COLUMN_TYPE_ICONS, FILTER_OPERATOR_LABELS, READ_ONLY_PROPERTY_TYPES, VIEW_ICONS, buildViewCsv, calendarDays, columnWidth, dateKey, evaluateConditionalColors, filterOperators, normalizeViews, readOnlyCellValue, statusClass, type ConditionalColorRule } from './database-shared';
import { TEXT_BACKGROUNDS, currentThemeHex } from './text-colors';
import {
  CARD_VIEWS, descendantIds, normalizeDependencyEdges, normalizeDependencySettings,
  normalizeSubitemLinks, normalizeSubitemSettings, planDependencyShift, pruneSubitemState,
  subitemDisplayFor, transformSubitemRows,
  type DependencyEdge, type DependencySettings, type SubitemDisplay, type SubitemFilterMode,
  type SubitemRowMeta, type SubitemSettings,
} from './subitems';
import { weekStartsOnMonday } from '../settings-snapshot';
import type { SavedDatabaseView } from './database-shared';
import { NotionSelect } from './NotionSelect';

interface Props {
  databaseId: string;
  embedded?: boolean;
  onError: (message: string) => void;
  onChanged: () => Promise<void>;
  onOpenPage?: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center', nav?: string[]) => void;
  onCustomizeLayout?: () => void;
  layoutConfig?: { mode: 'list' | 'pinned' | 'hidden'; properties: Array<{ id: string; mode?: 'list' | 'pinned' | 'hidden'; visibility: 'always' | 'hideWhenEmpty' | 'alwaysHide'; pinned?: boolean; order: number }>; propertyIcons?: boolean; templates?: boolean };
}

export function DatabaseView({ databaseId, embedded = false, onError, onChanged, onOpenPage, onOpenPeek, onCustomizeLayout, layoutConfig }: Props): React.ReactElement {
  const [detail, setDetail] = useState<DatabaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [views, setViews] = useState<SavedDatabaseView[]>([]);
  const [activeViewId, setActiveViewId] = useState('');
  const [toolbarPopover, setToolbarPopover] = useState<'view' | 'filter' | 'sort' | 'group' | 'search' | 'more' | 'color' | 'subitems' | 'dependencies' | null>(null);
  const viewMenu = toolbarPopover === 'view';
  const colorOpen = toolbarPopover === 'color';
  const filterOpen = toolbarPopover === 'filter';
  const sortOpen = toolbarPopover === 'sort';
  const groupOpen = toolbarPopover === 'group';
  const searchOpen = toolbarPopover === 'search';
  const moreOpen = toolbarPopover === 'more';
  const subitemsOpen = toolbarPopover === 'subitems';
  const dependenciesOpen = toolbarPopover === 'dependencies';
  // A→Z Sub-items & dependencies (help/sub-items-and-dependencies).
  const [collapsedSubitems, setCollapsedSubitems] = useState<ReadonlySet<string>>(() => new Set());
  const [subitemAdvancedOpen, setSubitemAdvancedOpen] = useState(false);
  const [dependencyMenuRowId, setDependencyMenuRowId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [sortDescending, setSortDescending] = useState(false);
  const [timelineAnchor, setTimelineAnchor] = useState(() => new Date());
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const [cardMenuRowId, setCardMenuRowId] = useState<string | null>(null);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const titleMenuButtonRef = useRef<HTMLButtonElement>(null);
  const newCaretRef = useRef<HTMLButtonElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const colorButtonRef = useRef<HTMLButtonElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const sortButtonRef = useRef<HTMLButtonElement>(null);
  const groupButtonRef = useRef<HTMLButtonElement>(null);
  const [iconMenuOpen, setIconMenuOpen] = useState(false);
  const [viewMenuFor, setViewMenuFor] = useState<string | null>(null);
  const [viewMenuAnchor, setViewMenuAnchor] = useState<HTMLElement | null>(null);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [viewDisplayOpen, setViewDisplayOpen] = useState(false);
  const [columnMenuAnchor, setColumnMenuAnchor] = useState<HTMLElement | null>(null);
  const [cardMenuAnchor, setCardMenuAnchor] = useState<HTMLElement | null>(null);
  const [dependencyMenuAnchor, setDependencyMenuAnchor] = useState<HTMLElement | null>(null);
  const [viewRenameId, setViewRenameId] = useState<string | null>(null);
  const [viewNameDraft, setViewNameDraft] = useState('');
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
  // Database-level config (top level of viewConfig: sub-items, dependencies…)
  // is preserved across view-config saves via topLevelViewConfig().
  const viewConfig = (detail?.database.viewConfig ?? {}) as Record<string, unknown>;
  const viewConfigRef = useRef<Record<string, unknown>>({});
  viewConfigRef.current = viewConfig;
  const topLevelViewConfig = (): Record<string, unknown> => {
    const base = { ...viewConfigRef.current };
    delete base.views;
    delete base.activeViewId;
    return base;
  };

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
    setDependencyMenuRowId(null);
    setCollapsedSubitems(new Set());
  }, [databaseId, activeViewId]);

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
      ...topLevelViewConfig(),
      ...active.config,
      views: nextViews,
      activeViewId: active.id,
    }).catch(() => undefined);
  }, [databaseId]);

  const addRow = async (status?: string, extraCells?: Record<string, CellValue>): Promise<void> => {
    if (!detail) return;
    const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const statusColumn = detail.database.columns.find((column) => column.id === 'status');
    const template = viewsRef.current.find((view) => view.id === activeViewIdRef.current)?.config.template as DatabaseRowTemplate | undefined;
    try {
      const propertyDefaults = Object.fromEntries(
        detail.database.columns
          .filter((column) => column.default !== undefined && column.default !== null && column.default !== '')
          .map((column) => [column.id, column.default as CellValue]),
      );
      await api.databaseRows.add(databaseId, {
        ...propertyDefaults,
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

  const duplicateRow = async (row: DatabaseRowRecord): Promise<void> => {
    try {
      const cells = { ...row.cells };
      if (titleColumn) cells[titleColumn.id] = `${String(cells[titleColumn.id] ?? 'Untitled')} copy`;
      await api.databaseRows.add(databaseId, cells, { cover: row.cover ?? undefined, icon: row.icon ?? undefined });
      setCardMenuRowId(null);
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const saveCell = async (row: DatabaseRowRecord, columnId: string, value: CellValue, expectedRevision: number): Promise<boolean> => {    try {
      const latestDetail = await api.databases.get(databaseId);
      const latestRow = latestDetail.rows.find((item) => item.id === row.id);
      if (!latestRow) throw new Error('This database row no longer exists.');
      const revision = latestRow.revision === expectedRevision ? latestRow.revision : expectedRevision;
      await api.databaseRows.update(latestRow.id, { ...latestRow.cells, [columnId]: value }, revision);
      // Dependency date shifting (help/sub-items-and-dependencies#dependencies).
      if (dependencies.enabled && dependencies.shiftMode !== 'never') {
        const editedColumn = latestDetail.database.columns.find((item) => item.id === columnId);
        const oldValue = latestRow.cells[columnId];
        const oldKey = typeof oldValue === 'string' ? oldValue : '';
        const newKey = typeof value === 'string' ? value : '';
        if (editedColumn?.type === 'date' && oldKey && newKey && oldKey !== newKey) {
          for (const edge of dependencyEdges.filter((item) => item.blocker === latestRow.id)) {
            const dependent = latestDetail.rows.find((item) => item.id === edge.blocked);
            if (!dependent) continue;
            const planned = planDependencyShift(dependencies.shiftMode, oldKey, newKey, String(dependent.cells[columnId] ?? ''), dependencies.avoidWeekends);
            if (planned && planned !== String(dependent.cells[columnId] ?? '')) {
              await api.databaseRows.update(dependent.id, { ...dependent.cells, [columnId]: planned }, dependent.revision);
            }
          }
        }
      }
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
  const duplicateView = async (viewId?: string): Promise<void> => {
    const sourceId = viewId ?? activeView?.id;
    if (!sourceId) return;
    await flushPendingFilters();
    const currentViews = viewsRef.current;
    const source = currentViews.find((item) => item.id === sourceId);
    if (!source) return;
    const copy = { ...source, id: `view-${crypto.randomUUID()}`, name: `${source.name} copy`, config: { ...source.config } };
    const nextViews = [...currentViews, copy];
    setViews(nextViews);
    viewsRef.current = nextViews;
    setToolbarPopover(null);
    setViewMenuFor(null);
    await persistViews(nextViews, copy.id);
  };

  /** Patch one saved view (active or not) and persist the view list. */
  const updateView = async (viewId: string, patch: Partial<SavedDatabaseView>): Promise<void> => {
    await flushPendingFilters();
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, ...patch } : view);
    setViews(nextViews);
    viewsRef.current = nextViews;
    setViewMenuFor(null);
    setViewDisplayOpen(false);
    await persistViews(nextViews, activeViewIdRef.current ?? viewId);
  };

  const deleteView = async (viewId: string): Promise<void> => {
    const currentViews = viewsRef.current;
    if (currentViews.length <= 1) { onError('A database needs at least one view.'); return; }
    await flushPendingFilters();
    const index = currentViews.findIndex((view) => view.id === viewId);
    const nextViews = currentViews.filter((view) => view.id !== viewId);
    const nextActive = (viewId === activeViewIdRef.current ? nextViews[Math.max(0, index - 1)]?.id : activeViewIdRef.current) ?? nextViews[0]!.id;
    setViews(nextViews);
    viewsRef.current = nextViews;
    setViewMenuFor(null);
    await persistViews(nextViews, nextActive);
  };

  const commitViewRename = async (viewId: string): Promise<void> => {
    const name = viewNameDraft.trim();
    setViewRenameId(null);
    const source = viewsRef.current.find((view) => view.id === viewId);
    if (!name || !source || name === source.name) return;
    await updateView(viewId, { name });
  };

  const openViewMenu = (view: SavedDatabaseView, element: HTMLElement): void => {
    if (viewMenuFor === view.id) { setViewMenuFor(null); setViewDisplayOpen(false); return; }
    setViewMenuAnchor(element);
    setViewMenuFor(view.id);
    setViewDisplayOpen(false);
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
      // Deleting a parent deletes its sub-items too (help: "all of the sub-items
      // will be deleted as well"), then links/edges are pruned.
      const descendants = descendantIds(subitemLinks, rowId);
      for (const id of descendants) await api.databaseRows.delete(id);
      await api.databaseRows.delete(rowId);
      const removed = new Set([rowId, ...descendants]);
      const pruned = pruneSubitemState(subitemLinks, dependencyEdges, removed);
      const changed = Object.keys(pruned.links).length !== Object.keys(subitemLinks).length || pruned.edges.length !== dependencyEdges.length;
      if (changed) await persistDatabaseSettings({ subitemLinks: pruned.links, dependencyEdges: pruned.edges });
      else {
        await load(true);
        await onChanged();
      }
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
        const payload = {
          ...topLevelViewConfig(),
          ...active.config,
          views: nextViews,
          activeViewId: nextActiveId,
        };
        viewConfigRef.current = payload;
        await api.databases.setView(databaseId, active.type, payload);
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
    // Group a new board by a real property that exists: status, then any select.
    const groupCandidate = workingDatabase.columns.find((column) => column.type === 'status')
      ?? workingDatabase.columns.find((column) => column.type === 'select' || column.type === 'multiSelect');
    const config = type === 'board'
      ? (groupCandidate ? { groupBy: groupCandidate.id, boardColumns: groupCandidate.options ?? [] } : {})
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

  const activeViewLocked = (): boolean => viewsRef.current.find((view) => view.id === activeViewIdRef.current)?.locked === true;

  const setActiveViewLocked = (locked: boolean): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, locked } : view);
    void persistViews(nextViews, viewId);
  };

  const updateFilters = (nextFilters: DatabaseFilterRule[]): void => {
    updateFilterGroup(filterGroupFromRules(nextFilters));
  };

  const updateFilterGroup = (nextGroup: DatabaseFilterGroup): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    if (activeViewLocked()) { onError('This view is locked.'); return; }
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
    if (activeViewLocked()) { onError('This view is locked.'); return; }
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, sorts: nextSorts } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

  // Database-level settings (sub-items, dependencies, their links/edges) live at
  // the top level of viewConfig and survive per-view config saves.
  const persistDatabaseSettings = async (patch: Record<string, unknown>): Promise<void> => {
    const active = viewsRef.current.find((view) => view.id === activeViewIdRef.current) ?? viewsRef.current[0];
    if (!active) return;
    await queueDatabaseMutation(async () => {
      try {
        const payload = {
          ...topLevelViewConfig(),
          ...patch,
          views: viewsRef.current,
          activeViewId: activeViewIdRef.current,
        };
        viewConfigRef.current = payload;
        await api.databases.setView(databaseId, active.type, payload);
        await load(true);
        await onChanged();
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
        await load(true).catch(() => undefined);
      }
    });
  };

  const updateConfig = (patch: Record<string, unknown>): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    if (activeViewLocked()) { onError('This view is locked.'); return; }
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, config: { ...view.config, ...patch } } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

  const subitems = useMemo(() => normalizeSubitemSettings(viewConfig.subitems), [detail]);
  const subitemLinks = useMemo(() => normalizeSubitemLinks(viewConfig.subitemLinks), [detail]);
  const dependencies = useMemo(() => normalizeDependencySettings(viewConfig.dependencies), [detail]);
  const dependencyEdges = useMemo(() => normalizeDependencyEdges(viewConfig.dependencyEdges), [detail]);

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
    const sorted = sortDatabaseRows(evaluateFilterGroup(filtered, detail.database.columns, filterGroup), detail.database.columns, sorts);
    // Sub-items (help/sub-items-and-dependencies): filter options + card display
    // exclusion + parent→sub-item ordering.
    const activeViewType = views.find((view) => view.id === activeViewId)?.type ?? detail.database.viewType;
    return transformSubitemRows(sorted, subitemLinks, subitems, activeViewType, {
      filtersActive: activeViewFilters.length > 0 || hideCompleted,
      collapsed: collapsedSubitems,
    }).rows;
  }, [activeViewId, detail, hideCompleted, query, sortDescending, views, subitemLinks, subitems, collapsedSubitems, activeViewFilters]);

  // Re-derives depth/child metadata for the (already ordered) rows above.
  const subitemMeta = useMemo(() => {
    if (!detail) return new Map<string, SubitemRowMeta>();
    const activeViewType = views.find((view) => view.id === activeViewId)?.type ?? detail.database.viewType;
    return transformSubitemRows(rows, subitemLinks, subitems, activeViewType, {
      filtersActive: activeViewFilters.length > 0 || hideCompleted,
      collapsed: collapsedSubitems,
    }).meta;
  }, [rows, subitemLinks, subitems, activeViewId, views, detail, collapsedSubitems, activeViewFilters, hideCompleted]);

  // All children per parent (position order) — card displays render them on the card.
  const childrenByParentRows = useMemo(() => {
    const map = new Map<string, DatabaseRowRecord[]>();
    if (!detail) return map;
    for (const row of detail.rows) {
      const parentId = subitemLinks[row.id];
      if (!parentId) continue;
      const list = map.get(parentId) ?? [];
      list.push(row);
      map.set(parentId, list);
    }
    return map;
  }, [detail, subitemLinks]);

  if (loading && !detail) return <div className="view-loading">Loading database…</div>;
  if (!detail) return <div className="empty-state"><h2>Database not found</h2><p>This view may have been removed.</p></div>;

  const database = detail.database;
  const bulkColumn = database.columns.find((column) => column.id === bulkPropertyId) ?? null;
  const activeView = views.find((item) => item.id === activeViewId) ?? views[0];
  // A→Z Property visibility (help/database-properties): columns hidden for this view.
  // Plain computation (no hook): this sits after the detail-loaded early return.
  const layoutRules = new Map((layoutConfig?.properties ?? []).map((item) => [item.id, item]));
  const hiddenColumnIds = new Set(
    Array.isArray(activeView?.config.hiddenColumns)
      ? activeView.config.hiddenColumns.filter((id): id is string => typeof id === 'string')
      : [],
  );
  for (const [id, rule] of layoutRules) {
    if (rule.visibility === 'alwaysHide' || (layoutConfig?.mode === 'hidden' && rule.mode !== 'pinned' && !rule.pinned)) hiddenColumnIds.add(id);
  }
  const tableColumns = database.columns
    .filter((column) => !hiddenColumnIds.has(column.id))
    .map((column) => ({ column, order: layoutRules.get(column.id)?.order ?? database.columns.indexOf(column) }))
    .sort((left, right) => left.order - right.order)
    .map((entry) => entry.column);
  const viewType = activeView?.type ?? database.viewType;
  const activeFilterGroup = activeView?.filterGroup ?? filterGroupFromRules(activeView?.filters ?? []);
  const activeSorts = activeView?.sorts ?? [];
  const titleColumn = database.columns.find((column) => column.id === 'title') ?? database.columns[0];
  const statusColumn = database.columns.find((column) => column.id === 'status');
  const completedColumn = database.columns.find((column) => column.id === 'done');
  const config = (activeView?.config ?? database.viewConfig) as {
    groupBy?: string; boardColumns?: string[]; cover?: string; cardSize?: string; cardPreview?: string; hideTitle?: boolean;
    dateColumnId?: string; endDateColumnId?: string; showWeekends?: boolean; peekMode?: string; showTable?: boolean;
    aggregations?: Record<string, DatabaseAggregation>; template?: DatabaseRowTemplate;
    conditionalColors?: ConditionalColorRule[];
    /** A→Z Freeze columns: last column id of the frozen prefix (table views). */
    frozenUpTo?: string;
    /** A→Z Feed view: property visibility (feed cards). */
    visibleColumns?: string[];
  };
  const conditionalColors = Array.isArray(config.conditionalColors) ? config.conditionalColors : [];
  // A→Z Freeze columns (help/views-filters-and-sorts#freeze-column): freeze the
  // contiguous prefix of columns up to and including the chosen column.
  const frozenUpToId = viewType === 'table' && typeof config.frozenUpTo === 'string' ? config.frozenUpTo : '';
  const frozenIndex = frozenUpToId ? database.columns.findIndex((column) => column.id === frozenUpToId) : -1;
  const frozenIds = new Set(frozenIndex >= 0 ? database.columns.slice(0, frozenIndex + 1).map((column) => column.id) : []);
  const frozenLeft = new Map<string, number>();
  {
    let offset = 0;
    for (const column of database.columns) {
      if (!frozenIds.has(column.id)) break;
      frozenLeft.set(column.id, offset);
      offset += columnWidths[column.id] ?? columnWidth(column);
    }
  }
  // A→Z Feed view: property visibility (default = all properties visible).
  const feedVisibleColumns = database.columns.filter((column) => column.id !== titleColumn?.id
    && (!Array.isArray(config.visibleColumns) || config.visibleColumns.includes(column.id)));
  const subitemFiltersActive = activeViewFilters.length > 0 || hideCompleted;
  const showSubitemCount = subitems.enabled && !CARD_VIEWS.has(viewType)
    && (activeView?.filterGroup ?? filterGroupFromRules(activeView?.filters ?? [])) !== undefined
    && subitemFiltersActive && subitems.filterMode === 'parents';
  const { rowColors: conditionalRowColors, cellColors: conditionalCellColors } = evaluateConditionalColors(rows, database.columns, conditionalColors);
  const updateConditionalColors = (next: ConditionalColorRule[]): void => updateConfig({ conditionalColors: next.length > 0 ? next : undefined });
  const addConditionalColor = (): void => updateConditionalColors([...conditionalColors, {
    id: `color-${crypto.randomUUID()}`,
    columnId: database.columns.find((column) => column.id !== 'title')?.id ?? database.columns[0]?.id ?? 'title',
    operator: 'is', value: '', color: 'red', apply: 'row',
  }]);
  // Board grouping must come from the real configured property — never invent
  // Not started/In progress/Done columns or repeat rows in every column.
  const groupColumn = config.groupBy ? database.columns.find((column) => column.id === config.groupBy) : undefined;
  const boardColumnValues = groupColumn
    ? Array.from(new Set([
      ...(groupColumn.options ?? []),
      ...rows.map((row) => String(row.cells[groupColumn.id] ?? '')),
    ]))
    : [];
  const boardColumns = groupColumn ? (boardColumnValues.length > 0 ? boardColumnValues : ['']) : ['__all__'];
  const groupedByStatus = Boolean(groupColumn);
  /** Status/extra cells for a row created into a board column (never writes a fake column id). */
  const groupAssignment = (value: string): [string | undefined, Record<string, CellValue> | undefined] =>
    groupedByStatus && groupColumn ? [groupColumn.id === 'status' ? value : undefined, { [groupColumn.id]: value }] : [undefined, undefined];
  // The main New button keeps Notion's behavior: pre-fill the first option of the
  // database's status/select property even when the current view is not a board.
  const defaultGroupColumn = database.columns.find((column) => column.id === 'status' && (column.type === 'status' || column.type === 'select'))
    ?? database.columns.find((column) => column.type === 'status')
    ?? database.columns.find((column) => column.type === 'select');
  const newRowAssignment = (): [string | undefined, Record<string, CellValue> | undefined] => {
    if (groupedByStatus) return groupAssignment(boardColumns[0] ?? '');
    const first = defaultGroupColumn?.options?.[0];
    return first !== undefined && defaultGroupColumn ? [defaultGroupColumn.id === 'status' ? first : undefined, { [defaultGroupColumn.id]: first }] : [undefined, undefined];
  };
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

  // A→Z Letter K — help/keyboard-shortcuts: ctrl(+shift)+K/J walks the peeked
  // database in view order. The rendered row order IS the view order, so read
  // sibling [data-row-id] elements from this view's DOM.
  const navFor = (row: DatabaseRowRecord): string[] | undefined => {
    const element = document.querySelector(`[data-row-id="${CSS.escape(row.id)}"]`);
    const container = element?.closest('.database-view') ?? null;
    const order = container
      ? Array.from(container.querySelectorAll('[data-row-id]')).map((node) => node.getAttribute('data-row-id')).filter((id): id is string => Boolean(id))
      : [];
    const byId = new Map((detail?.rows ?? []).map((item) => [item.id, item.pageId] as const));
    const navPageIds = order.map((id) => byId.get(id)).filter((id): id is string => Boolean(id));
    return navPageIds.length > 1 ? navPageIds : undefined;
  };
  const openRow = (row: DatabaseRowRecord): void => {
    if (!row.pageId) return;
    // Notion: gallery cards open in center peek by default; other views open side unless configured.
    const defaultMode = viewType === 'gallery' ? 'center' : 'side';
    const mode = config.peekMode === 'full' || config.peekMode === 'center' || config.peekMode === 'side' ? config.peekMode : defaultMode;
    if (mode === 'full') onOpenPage?.(row.pageId);
    else if (onOpenPeek) onOpenPeek(row.pageId, mode, navFor(row));
    else onOpenPage?.(row.pageId);
  };

  // A→Z Sub-items & dependencies — row-level actions and settings handlers.
  const updateSubitemSettings = (patch: Partial<SubitemSettings>): void => {
    void persistDatabaseSettings({ subitems: { ...subitems, ...patch } });
  };
  const updateDependencies = (patch: Partial<DependencySettings>): void => {
    void persistDatabaseSettings({ dependencies: { ...dependencies, ...patch } });
  };
  const toggleSubitemCollapse = (rowId: string): void => setCollapsedSubitems((current) => {
    const next = new Set(current);
    if (next.has(rowId)) next.delete(rowId); else next.add(rowId);
    return next;
  });
  const addSubItem = async (parentRow: DatabaseRowRecord): Promise<void> => {
    const titleColumnId = titleColumn?.id;
    try {
      const created = await api.databaseRows.add(databaseId, titleColumnId ? { [titleColumnId]: 'Untitled' } : {}, { icon: '📄' });
      await persistDatabaseSettings({ subitemLinks: { ...subitemLinks, [created.id]: parentRow.id } });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };
  const addDependencyEdge = (blockerId: string, blockedId: string): void => {
    void persistDatabaseSettings({ dependencyEdges: normalizeDependencyEdges([...dependencyEdges, { blocker: blockerId, blocked: blockedId }]) })
      .then(() => setDependencyMenuRowId(null));
  };
  const removeDependencyEdge = (blockerId: string, blockedId: string): void => {
    void persistDatabaseSettings({ dependencyEdges: dependencyEdges.filter((edge) => !(edge.blocker === blockerId && edge.blocked === blockedId)) });
  };

  const saveTitle = async (): Promise<void> => {
    if (!detail) return;
    const next = titleDraft.trim() || 'Untitled database';
    setTitleEditing(false);
    if (next === detail.database.name) return;
    try {
      const updated = await api.databases.update(detail.database.id, { name: next, expectedUpdatedAt: detail.database.updatedAt });
      setDetail((current) => current ? { ...current, database: updated } : current);
      await onChanged();
    } catch (error) {
      setTitleDraft(detail.database.name);
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const renderRowActions = (row: DatabaseRowRecord): React.ReactElement => {
    const title = String(titleColumn ? row.cells[titleColumn.id] ?? 'row' : 'row');
    const meta = subitemMeta.get(row.id);
    const blockers = dependencyEdges.filter((edge) => edge.blocked === row.id);
    const nestedDisplay = subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested';
    const showTitleToggle = nestedDisplay && subitems.showNestingToggle && Boolean(meta?.hasChildren);
    return (
      <>
        {nestedDisplay && !showTitleToggle && meta?.hasChildren ? (
          <button
            type="button"
            className={`row-action row-nest-toggle ${collapsedSubitems.has(row.id) ? 'is-collapsed' : ''}`}
            aria-label={`${collapsedSubitems.has(row.id) ? 'Show' : 'Hide'} sub-items of ${title}`}
            title={collapsedSubitems.has(row.id) ? 'Show sub-items' : 'Hide sub-items'}
            onClick={(event) => { event.stopPropagation(); toggleSubitemCollapse(row.id); }}
          ><ChevronDown size={13} /></button>
        ) : null}
        {subitems.enabled ? (
          <button type="button" className="row-action row-add-subitem" aria-label={`Add sub-item to ${title}`} title="Add sub-item"
            onClick={(event) => { event.stopPropagation(); void addSubItem(row); }}><CornerDownRight size={13} /></button>
        ) : null}
        {dependencies.enabled ? (
          <button
            type="button" className="row-action row-dependency"
            aria-label={`Add dependency for ${title}`} title="Add dependency"
            onClick={(event) => { event.stopPropagation(); setDependencyMenuAnchor(event.currentTarget); setDependencyMenuRowId((current) => current === row.id ? null : row.id); }}
          ><Link2 size={13} />{blockers.length > 0 ? <span className="row-dependency-count">{blockers.length}</span> : null}</button>
        ) : null}
        <button type="button" className="row-delete" onClick={() => void removeRow(row.id)} aria-label={`Delete ${title}`} title="Delete row"><Trash2 size={13} /></button>
        {dependencyMenuRowId === row.id && dependencyMenuAnchor ? (
          <NotionPopover
            open
            onOpenChange={(open) => { if (!open) setDependencyMenuRowId(null); }}
            anchor={dependencyMenuAnchor}
            className="database-popover row-popover dependency-popover"
            role="dialog"
            ariaLabel="Add dependency"
            side="bottom"
            align="end"
          >
            <div className="popover-title">Add dependency</div>
            {blockers.length > 0 ? (
              <div className="dependency-current">
                {blockers.map((edge) => {
                  const blocker = (detail?.rows ?? []).find((item) => item.id === edge.blocker);
                  const label = blocker ? String(blocker.cells[titleColumn?.id ?? 'title'] ?? 'Untitled') : 'Unknown task';
                  return (
                    <button key={edge.blocker} type="button" className="dependency-item" aria-label={`Remove dependency on ${label}`} onClick={() => removeDependencyEdge(edge.blocker, edge.blocked)}>
                      <span>{label}</span><X size={12} />
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div className="dependency-pick">
              <div className="dependency-hint">Pick a task that must finish first:</div>
              {(detail?.rows ?? []).filter((item) => item.id !== row.id && !blockers.some((edge) => edge.blocker === item.id)).map((other) => {
                const label = String(other.cells[titleColumn?.id ?? 'title'] ?? 'Untitled');
                return (
                  <button key={other.id} type="button" className="dependency-item" aria-label={`Block on ${label}`} onClick={() => addDependencyEdge(other.id, row.id)}>
                    <span>{label}</span>
                  </button>
                );
              })}
              {(detail?.rows ?? []).length <= 1 ? <div className="dependency-empty">Add another row first.</div> : null}
            </div>
          </NotionPopover>
        ) : null}
      </>
    );
  };

  const renderTitle = (row: DatabaseRowRecord, card = false): React.ReactElement => titleColumn ? (
    <DatabaseCell column={titleColumn} value={row.cells[titleColumn.id] ?? ''} revision={row.revision} compact={card} onSave={(value, expectedRevision) => saveCell(row, titleColumn.id, value, expectedRevision)} />
  ) : <span>Untitled</span>;

  /** Shared Board/Gallery card hover pill and right-click menu. */
  const cardActions = (row: DatabaseRowRecord): React.ReactElement => {
    const title = String(row.cells[titleColumn?.id ?? 'title'] ?? 'row');
    return (
      <div className="board-card-actions" onPointerDown={(event) => event.stopPropagation()}>
        {row.pageId && (
          <button type="button" className="row-action board-card-peek" aria-label={`Peek at ${title}`} title="Open in peek"
            onClick={(event) => { event.stopPropagation(); if (onOpenPeek) onOpenPeek(row.pageId!, 'side', navFor(row)); else openRow(row); }}><Maximize2 size={13} /></button>
        )}
        {renderRowActions(row)}
        <button type="button" className="row-action board-card-more" aria-label={`More actions for ${title}`} title="More actions"
          onClick={(event) => { event.stopPropagation(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId((current) => current === row.id ? null : row.id); }}><MoreHorizontal size={13} /></button>
        {cardMenuRowId === row.id && cardMenuAnchor && (
          <NotionPopover
            open
            onOpenChange={(open) => { if (!open) setCardMenuRowId(null); }}
            anchor={cardMenuAnchor}
            className="database-popover board-card-menu"
            role="menu"
            ariaLabel="Card actions"
            side="bottom"
            align="end"
          >
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); openRow(row); }}><Maximize2 size={14} />Open page</button>
            {onOpenPeek && row.pageId && (
              <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); onOpenPeek(row.pageId!, 'side', navFor(row)); }}><PanelRightOpen size={14} />Open in side peek</button>
            )}
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); void duplicateRow(row); }}><Copy size={14} />Duplicate</button>
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); void navigator.clipboard.writeText(row.pageId ? `#page=${row.pageId}` : `#row=${row.id}`).catch(() => onError('Could not copy the link.')); }}><Link2 size={14} />Copy link</button>
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); void removeRow(row.id); }}><Trash2 size={14} />Delete card</button>
          </NotionPopover>
        )}
      </div>
    );
  };

  /** Real, non-empty properties of a row for card previews (never fake or repeated values). */
  const cardPropertyPills = (row: DatabaseRowRecord, limit = 3): Array<{ id: string; label: string; tone: string }> => {
    const visibleIds = Array.isArray(config.visibleColumns) ? config.visibleColumns : null;
    const pills: Array<{ id: string; label: string; tone: string }> = [];
    for (const column of database.columns) {
      if (column.id === titleColumn?.id) continue;
      if (visibleIds && !visibleIds.includes(column.id)) continue;
      const value = row.cells[column.id];
      if (value === null || value === undefined || value === '') continue;
      // An unchecked checkbox is not a value; only show it when checked.
      if (column.type === 'checkbox' && value !== true) continue;
      const label = column.type === 'checkbox' ? '☑' : String(value);
      if (!label.trim()) continue;
      const tone = column.type === 'status' || column.type === 'select' || column.type === 'multiSelect' ? statusClass(value) : '';
      pills.push({ id: column.id, label, tone });
      if (pills.length >= limit) break;
    }
    return pills;
  };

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

  const beginTitleEdit = (): void => { setTitleDraft(database.name); setTitleEditing(true); };
  const saveDatabaseIcon = async (icon: string): Promise<void> => {
    if (!detail) return;
    try {
      const updated = await api.databases.update(detail.database.id, { icon, expectedUpdatedAt: detail.database.updatedAt });
      setDetail((current) => current ? { ...current, database: updated } : current);
      setIconMenuOpen(false);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };
  const titleField = (embeddedView: boolean): React.ReactElement | null => {
    if (config.hideTitle) return null;
    if (titleEditing) {
      return (
        <input className="database-title-input" autoFocus value={titleDraft} aria-label="Database title"
          onChange={(event) => setTitleDraft(event.target.value)}
          onBlur={() => void saveTitle()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
            if (event.key === 'Escape') { event.preventDefault(); setTitleEditing(false); setTitleDraft(database.name); }
          }} />
      );
    }
    return embeddedView
      ? <h2 dir="auto" className="database-section-title" title="Click to edit title" onClick={beginTitleEdit}>{database.name}</h2>
      : <h1 dir="auto" title="Click to edit title" onClick={beginTitleEdit}>{database.name}</h1>;
  };
  const titleMenu = (
    <div className="database-title-menu-wrap">
      <NotionPopover
        open={titleMenuOpen}
        onOpenChange={setTitleMenuOpen}
        className="database-popover database-title-menu"
        role="menu"
        ariaLabel="Database title menu"
        trigger={<button ref={titleMenuButtonRef} type="button" className="database-title-menu-button" aria-label="Database title menu" aria-expanded={titleMenuOpen}><MoreHorizontal size={16} /></button>}
      >
        <button type="button" role="menuitem" onClick={() => { setTitleMenuOpen(false); if (database.pageId && onOpenPage) onOpenPage(database.pageId); }}><Maximize2 size={14} />View database</button>
        <button type="button" role="menuitem" onClick={() => { setTitleMenuOpen(false); beginTitleEdit(); }}><FileText size={14} />Edit title</button>
        <button type="button" role="menuitem" onClick={() => { setTitleMenuOpen(false); setIconMenuOpen(true); }}><Smile size={14} />Edit icon</button>
        <button type="button" role="menuitem" onClick={() => { setTitleMenuOpen(false); onCustomizeLayout?.(); }}><SlidersHorizontal size={14} />Edit layout</button>
        <button type="button" role="menuitem" onClick={() => { setTitleMenuOpen(false); void updateConfig({ hideTitle: !config.hideTitle }); }}><Columns3 size={14} />{config.hideTitle ? 'Show title' : 'Hide title'}</button>
      </NotionPopover>
      <NotionPopover
        open={iconMenuOpen}
        onOpenChange={setIconMenuOpen}
        className="database-popover database-icon-popover"
        role="dialog"
        ariaLabel="Choose database icon"
        onFocusOutside={(event) => event.preventDefault()}
        anchor={titleMenuButtonRef.current ?? undefined}
      >
        <div className="popover-title">Icon</div>
        <div className="database-icon-grid">
          {['🗂️', '📄', '📊', '📋', '📅', '🎓', '💡', '📌', '✅', '🌐', '🧪', '💼'].map((name) => (
            <button key={name} type="button" className={database.icon === name ? 'is-active' : ''} aria-label={`Use icon ${name}`} onClick={() => void saveDatabaseIcon(name)}><PageIcon name={name} size={20} /></button>
          ))}
        </div>
        <button type="button" className="database-icon-remove" onClick={() => void saveDatabaseIcon('')}>Remove icon</button>
      </NotionPopover>
    </div>
  );

  return (
    <section className={`database-view ${embedded ? 'is-embedded' : ''} ${layoutConfig?.mode === 'pinned' ? 'properties-pinned' : ''}`} aria-label={database.name}>
      {embedded ? (
        <div className="database-embedded-title">
          <div className="database-title-block">{titleField(true)}</div>
          {titleMenu}
        </div>
      ) : (
        <header className="database-header">
          <div className="database-title-icon"><PageIcon name={database.icon} size={34} /></div>
          <div className="database-title-block">
            {titleField(false)}
            {database.description && <p dir="auto">{database.description}</p>}
          </div>
          {titleMenu}
        </header>
      )}

      <div className="database-toolbar">
        <div className="view-tabs">
          <div className="view-tabs-scroll" role="tablist" aria-label="Database views">
            {views.map((view) => (
              viewRenameId === view.id ? (
                <input
                  key={view.id} className="view-tab-input" autoFocus value={viewNameDraft} aria-label="View name"
                  onChange={(event) => setViewNameDraft(event.target.value)}
                  onBlur={() => void commitViewRename(view.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); void commitViewRename(view.id); }
                    else if (event.key === 'Escape') { event.preventDefault(); setViewRenameId(null); }
                  }}
                />
              ) : (
                <button
                  type="button" key={view.id}
                  className={`view-tab ${view.id === activeViewId ? 'is-active' : ''}`}
                  role="tab" aria-selected={view.id === activeViewId}
                  aria-haspopup="menu" aria-expanded={viewMenuFor === view.id}
                  onClick={(event) => {
                    if (view.id === activeViewIdRef.current) openViewMenu(view, event.currentTarget);
                    else void switchView(view.id);
                  }}
                  onContextMenu={(event) => { event.preventDefault(); openViewMenu(view, event.currentTarget); }}
                  title={view.locked ? `${view.name} (locked)` : view.name}
                >
                  {VIEW_ICONS[view.type]}<span>{view.name}</span>{view.locked && <Lock size={11} aria-label="Locked view" />}
                </button>
              )
            ))}
          </div>
          <div className="view-add-wrap">
            <NotionPopover
              open={viewMenu}
              onOpenChange={(open) => setToolbarPopover(open ? 'view' : null)}
              trigger={<button type="button" className="view-add-button" aria-label="Add view" title="Add view" aria-expanded={viewMenu}><Plus size={15} /></button>}
              className="database-popover view-menu"
              role="dialog"
              ariaLabel="Add a new view"
              side="bottom"
              align="start"
            >
                <div className="popover-title">Add a new view</div>
                <div className="view-menu-grid">
                  {(['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed'] as DatabaseViewType[]).map((type) => (
                    <button type="button" key={type} className="view-menu-item" onClick={() => void addView(type)} aria-label={`Add ${type} view`}>
                      <span className="view-menu-icon">{VIEW_ICONS[type]}</span>
                      <span>{type === 'table' ? 'Table' : type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : 'Feed'}</span>
                    </button>
                  ))}
                </div>
                <div className="menu-separator" />
                <button type="button" className="view-menu-secondary" onClick={() => void duplicateView()}><Copy size={14} />Duplicate current view</button>
                <button type="button" className="view-menu-secondary" aria-label={activeView?.locked ? 'Unlock current view' : 'Lock current view'} onClick={() => { setActiveViewLocked(!activeView?.locked); setToolbarPopover(null); }}><Lock size={14} />{activeView?.locked ? 'Unlock current view' : 'Lock current view'}</button>
            </NotionPopover>
          </div>
          {viewMenuFor && (() => {
            const view = views.find((item) => item.id === viewMenuFor);
            if (!view) return null;
            const types: DatabaseViewType[] = ['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed'];
            return (
              <NotionPopover
                open
                onOpenChange={(open) => { if (!open) { setViewMenuFor(null); setViewDisplayOpen(false); } }}
                anchor={viewMenuAnchor ?? undefined}
                className="database-popover view-tab-menu"
                role="menu"
                ariaLabel={`${view.name} view actions`}
                side="bottom"
                align="start"
              >
                <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); setViewNameDraft(view.name); setViewRenameId(view.id); }}><FileText size={14} />Rename</button>
                <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={viewDisplayOpen} onClick={() => setViewDisplayOpen((open) => !open)}><Columns3 size={14} />Display as<ChevronRight size={13} className="view-tab-menu-chevron" /></button>
                {viewDisplayOpen && (
                  <div className="view-tab-submenu" role="menu" aria-label="Display as">
                    {types.map((type) => (
                      <button key={type} type="button" role="menuitemradio" aria-checked={view.type === type} className={view.type === type ? 'is-selected' : ''} onClick={() => void updateView(view.id, { type })}>
                        {VIEW_ICONS[type]}<span>{type === 'table' ? 'Table' : type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : 'Feed'}</span>{view.type === type && <Check size={12} />}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" role="menuitem" onClick={() => void updateView(view.id, { locked: !view.locked })}><Lock size={14} />{view.locked ? 'Unlock view' : 'Lock view'}</button>
                <button type="button" role="menuitem" onClick={() => void duplicateView(view.id)}><Copy size={14} />Duplicate view</button>
                <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); void navigator.clipboard.writeText(`#db=${databaseId}&view=${view.id}`).catch(() => onError('Could not copy the view link.')); }}><Link2 size={14} />Copy link to view</button>
                {database.pageId && onOpenPage && <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); onOpenPage(database.pageId!); }}><Maximize2 size={14} />Open as full page</button>}
                <button type="button" role="menuitem" className="danger-menu-item" disabled={views.length <= 1} onClick={() => void deleteView(view.id)}><Trash2 size={14} />Delete view</button>
              </NotionPopover>
            );
          })()}
        </div>
        <div className="database-actions">
          {searchOpen && (
            <div className="database-search"><Search size={13} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setToolbarPopover(null); } }} placeholder="Search rows" aria-label="Search rows" /><button type="button" onClick={() => { setToolbarPopover(null); setQuery(''); }} aria-label="Close search"><X size={13} /></button></div>
          )}
          <button ref={colorButtonRef} type="button" className={`icon-button small ${conditionalColors.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'color' ? null : 'color')} title="View settings" aria-label="View settings" aria-expanded={colorOpen}><SlidersHorizontal size={15} /></button>
          <button ref={filterButtonRef} type="button" className={`icon-button small ${hideCompleted || activeViewFilters.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'filter' ? null : 'filter')} title="Filter" aria-label="Filter rows" aria-expanded={filterOpen}><Filter size={15} /></button>
          <button ref={sortButtonRef} type="button" className={`icon-button small ${(activeView?.sorts?.length ?? 0) > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'sort' ? null : 'sort')} title="Sort rows" aria-label="Sort rows" aria-expanded={sortOpen}><ArrowDownUp size={15} /></button>
          <button ref={groupButtonRef} type="button" className={`icon-button small ${config.groupBy ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'group' ? null : 'group')} title="Group rows" aria-label="Group rows" aria-expanded={groupOpen}><Columns3 size={15} /></button>
          <button type="button" className="icon-button small" onClick={() => setToolbarPopover((current) => current === 'search' ? null : 'search')} title="Search" aria-label="Search rows"><Search size={15} /></button>
          <button ref={moreButtonRef} type="button" className="icon-button small database-more" title="More" aria-label="More database actions" onClick={() => setToolbarPopover((current) => current === 'more' ? null : 'more')}><MoreHorizontal size={16} /></button>
          <div className="new-button-group">
            <button type="button" className="new-button" onClick={() => void addRow(...newRowAssignment())}><Plus size={14} /><span>New</span></button>
            <button ref={newCaretRef} type="button" className="new-button-caret" onClick={() => setNewMenuOpen((open) => !open)} aria-label="New page options" title="New page options" aria-haspopup="menu" aria-expanded={newMenuOpen}><ChevronDown size={13} /></button>
            <NotionPopover
              open={newMenuOpen}
              onOpenChange={setNewMenuOpen}
              anchor={newCaretRef.current ?? undefined}
              className="database-popover new-caret-menu"
              role="menu"
              ariaLabel="New page options"
            >
                <button type="button" role="menuitem" onClick={() => { setNewMenuOpen(false); void addRow(...newRowAssignment()); }}><Plus size={14} />New page</button>
                {layoutConfig?.templates !== false && (
                  <>
                    <button type="button" role="menuitem" disabled={rows.length === 0} onClick={() => {
                      const first = rows[0];
                      if (!first || !titleColumn) return;
                      updateConfig({ template: { name: String(first.cells[titleColumn.id] ?? 'Untitled'), cells: { ...first.cells } } });
                      setNewMenuOpen(false);
                    }}><FileText size={14} />Save first row as template</button>
                    {config.template && (
                      <>
                        <button type="button" role="menuitem" onClick={() => { setNewMenuOpen(false); void addRow(); }}><Plus size={14} />New from “{config.template.name}”</button>
                        <button type="button" role="menuitem" onClick={() => { updateConfig({ template: undefined }); setNewMenuOpen(false); }}><X size={14} />Delete template</button>
                      </>
                    )}
                  </>
                )}
            </NotionPopover>
          </div>
          <NotionPopover
            open={moreOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'more' : null)}
            anchor={moreButtonRef.current ?? undefined}
            className="database-popover more-popover"
            side="bottom"
            align="end"
          >
              <button type="button" onClick={() => { setHideCompleted((value) => !value); setToolbarPopover(null); }}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); setToolbarPopover(null); }}><X size={14} />Clear filters</button>
              <button type="button" onClick={exportViewCsv}><Download size={14} />Export view as CSV</button>
              <div className="menu-separator" />
              <button type="button" onClick={() => setToolbarPopover('subitems')}><CornerDownRight size={14} />Sub-items</button>
              <button type="button" onClick={() => setToolbarPopover('dependencies')}><Link2 size={14} />Dependencies</button>
              <div className="menu-separator" />
              {layoutConfig?.templates !== false && (
                <>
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
                </>
              )}
          </NotionPopover>

          <NotionPopover
            open={subitemsOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'subitems' : null)}
            anchor={moreButtonRef.current ?? undefined}
            className="database-popover subitems-popover"
            role="dialog"
            ariaLabel="Sub-items"
            side="bottom"
            align="end"
            onFocusOutside={(event) => event.preventDefault()}
          >
              <div className="popover-title">Sub-items</div>
              {!subitems.enabled ? (
                <>
                  <p className="popover-hint">Break tasks into smaller, distinct pieces of work. Sub-items are visible in all database views.</p>
                  <button type="button" className="popover-primary" onClick={() => updateSubitemSettings({ enabled: true })}>Turn on sub-items</button>
                </>
              ) : (
                <>
                  <label className="popover-field">
                    <span>Display options</span>
                    <NotionSelect
                      aria-label="Display options"
                      value={subitemDisplayFor(subitems, viewType)}
                      onChange={(event) => updateSubitemSettings({ display: { ...subitems.display, [viewType]: event.target.value as SubitemDisplay } })}
                    >
                      {CARD_VIEWS.has(viewType) ? (
                        <>
                          <option value="card">Card property</option>
                          <option value="flattened">Flattened list</option>
                        </>
                      ) : (
                        <>
                          <option value="nested">Nested in toggle</option>
                          <option value="flattened">Flattened list</option>
                        </>
                      )}
                    </NotionSelect>
                  </label>
                  <label className="popover-field">
                    <span>Filter options</span>
                    <NotionSelect
                      aria-label="Filter options"
                      value={CARD_VIEWS.has(viewType) ? 'parents' : subitems.filterMode}
                      disabled={CARD_VIEWS.has(viewType)}
                      onChange={(event) => updateSubitemSettings({ filterMode: event.target.value as SubitemFilterMode })}
                    >
                      <option value="parents">Parents only</option>
                      {!CARD_VIEWS.has(viewType) ? (
                        <>
                          <option value="both">Parents and sub-items</option>
                          <option value="subitems">Sub-items only</option>
                        </>
                      ) : null}
                    </NotionSelect>
                  </label>
                  <button type="button" className="popover-link" aria-expanded={subitemAdvancedOpen} onClick={() => setSubitemAdvancedOpen((open) => !open)}>Advanced settings</button>
                  {subitemAdvancedOpen ? (
                    <div className="popover-panel">
                      <fieldset className="popover-fieldset">
                        <legend>Property</legend>
                        <label><input type="radio" name="subitem-property" checked={subitems.nestOn === 'subitem'} onChange={() => updateSubitemSettings({ nestOn: 'subitem' })} /> Sub-item</label>
                        <label><input type="radio" name="subitem-property" checked={subitems.nestOn === 'parent'} onChange={() => updateSubitemSettings({ nestOn: 'parent' })} /> Parent item</label>
                      </fieldset>
                      <label className="popover-check"><input type="checkbox" checked={subitems.showNestingToggle} onChange={(event) => updateSubitemSettings({ showNestingToggle: event.target.checked })} /> Show nesting toggle on title</label>
                    </div>
                  ) : null}
                  <div className="menu-separator" />
                  <button
                    type="button" className="popover-danger"
                    onClick={() => { setCollapsedSubitems(new Set()); setSubitemAdvancedOpen(false); updateSubitemSettings({ enabled: false }); }}
                  >Turn off sub-items</button>
                </>
              )}
          </NotionPopover>

          <NotionPopover
            open={dependenciesOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'dependencies' : null)}
            anchor={moreButtonRef.current ?? undefined}
            className="database-popover dependencies-popover"
            role="dialog"
            ariaLabel="Dependencies"
            side="bottom"
            align="end"
            onFocusOutside={(event) => event.preventDefault()}
          >
              <div className="popover-title">Dependencies</div>
              <fieldset className="popover-fieldset">
                <legend>Automatic date shifting</legend>
                <label><input type="radio" name="dep-shift" checked={dependencies.shiftMode === 'overlap'} onChange={() => updateDependencies({ shiftMode: 'overlap' })} /> Shift only when dates overlap</label>
                <label><input type="radio" name="dep-shift" checked={dependencies.shiftMode === 'maintain'} onChange={() => updateDependencies({ shiftMode: 'maintain' })} /> Shift &amp; maintain time between items</label>
                <label><input type="radio" name="dep-shift" checked={dependencies.shiftMode === 'never'} onChange={() => updateDependencies({ shiftMode: 'never' })} /> Do not automatically shift</label>
              </fieldset>
              <label className="popover-check"><input type="checkbox" aria-label="Avoid weekends" checked={dependencies.avoidWeekends} onChange={(event) => updateDependencies({ avoidWeekends: event.target.checked })} /> Avoid weekends</label>
              <div className="menu-separator" />
              <button type="button" className="popover-primary" onClick={() => updateDependencies({ enabled: !dependencies.enabled })}>
                {dependencies.enabled ? 'Turn off dependencies' : 'Turn on dependencies'}
              </button>
          </NotionPopover>
          <NotionPopover
            open={colorOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'color' : null)}
            anchor={colorButtonRef.current ?? undefined}
            className="database-popover color-popover"
            role="dialog"
            ariaLabel="View settings"
            side="bottom"
            align="end"
          >
              <div className="popover-title">View settings</div>
              {tableColumns.length < database.columns.length && (
                <>
                  <div className="color-popover-heading">Hidden properties</div>
                  {database.columns.filter((column) => hiddenColumnIds.has(column.id)).map((column) => (
                    <button type="button" key={column.id} onClick={() => {
                      const next = new Set(hiddenColumnIds);
                      next.delete(column.id);
                      updateConfig({ hiddenColumns: next.size > 0 ? [...next] : undefined });
                    }}><span className="filter-checkbox is-checked"><Check size={11} /></span>{column.name}</button>
                  ))}
                </>
              )}
              <div className="color-popover-heading">Conditional color</div>
              {conditionalColors.map((rule, index) => {
                const column = database.columns.find((item) => item.id === rule.columnId);
                const operators = filterOperators(column);
                const patch = (changes: Partial<ConditionalColorRule>): void => updateConditionalColors(conditionalColors.map((item) => item.id === rule.id ? { ...item, ...changes } : item));
                return (
                  <div className="color-rule" key={rule.id}>
                    <NotionSelect aria-label={`Color by property ${index + 1}`} value={rule.columnId} onChange={(event) => {
                      const nextColumn = database.columns.find((item) => item.id === event.target.value);
                      const nextOperators = filterOperators(nextColumn);
                      patch({ columnId: event.target.value, operator: nextOperators.includes(rule.operator) ? rule.operator : nextOperators[0] ?? 'is' });
                    }}>
                      {database.columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </NotionSelect>
                    <NotionSelect aria-label={`Color rule ${index + 1}`} value={rule.operator} onChange={(event) => patch({ operator: event.target.value as ConditionalColorRule['operator'] })}>
                      {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
                    </NotionSelect>
                    {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
                      <input aria-label={`Color rule value ${index + 1}`} value={rule.value} placeholder="Value" onChange={(event) => patch({ value: event.target.value })} />
                    )}
                    <div className="color-swatches" role="group" aria-label={`Page background color ${index + 1}`}>
                      {TEXT_BACKGROUNDS.map((color) => (
                        <button key={color.name} type="button" className={`color-swatch ${rule.color === color.name ? 'is-active' : ''}`} aria-label={color.name} title={color.name} style={{ background: currentThemeHex(color) }} onClick={() => patch({ color: color.name })} />
                      ))}
                    </div>
                    {viewType === 'table' && (
                      <NotionSelect aria-label={`Apply to ${index + 1}`} value={rule.apply} onChange={(event) => patch({ apply: event.target.value as ConditionalColorRule['apply'] })}>
                        <option value="row">Row</option>
                        <option value="property">Property</option>
                      </NotionSelect>
                    )}
                    <button type="button" className="icon-button small" aria-label="Delete color setting" onClick={() => updateConditionalColors(conditionalColors.filter((item) => item.id !== rule.id))}><Trash2 size={13} /></button>
                  </div>
                );
              })}
              <button type="button" className="view-menu-secondary" onClick={addConditionalColor}><Plus size={14} />New color setting</button>
              {viewType === 'feed' ? (
                <>
                  <div className="menu-separator" />
                  <div className="color-popover-heading">Property visibility</div>
                  {database.columns.filter((column) => column.id !== titleColumn?.id).map((column) => (
                    <label key={column.id} className="popover-check">
                      <input
                        type="checkbox"
                        aria-label={`Show property ${column.name}`}
                        checked={feedVisibleColumns.some((item) => item.id === column.id)}
                        onChange={(event) => {
                          const visible = event.target.checked
                            ? [...(Array.isArray(config.visibleColumns) ? config.visibleColumns : database.columns.map((item) => item.id)), column.id]
                            : (Array.isArray(config.visibleColumns) ? config.visibleColumns : database.columns.map((item) => item.id)).filter((id) => id !== column.id);
                          updateConfig({ visibleColumns: visible });
                        }}
                      />
                      {column.name}
                    </label>
                  ))}
                </>
              ) : null}
          </NotionPopover>
          <NotionPopover
            open={filterOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'filter' : null)}
            anchor={filterButtonRef.current ?? undefined}
            className="database-popover filter-popover"
            side="bottom"
            align="end"
          >
              <div className="popover-title">Filter</div>
              {activeView?.locked ? (
                <>
                  <p className="view-locked-notice" role="status">This view is locked.</p>
                  <button type="button" onClick={() => setActiveViewLocked(false)}><Lock size={14} />Unlock view</button>
                </>
              ) : (
                <>
              <button type="button" onClick={() => setHideCompleted((value) => !value)}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <FilterGroupEditor group={activeFilterGroup} columns={database.columns} onChange={updateFilterGroup} />
              <div className="menu-separator" />
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); }}><X size={14} />Clear filters</button>
                </>
              )}
          </NotionPopover>
          <NotionPopover
            open={sortOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'sort' : null)}
            anchor={sortButtonRef.current ?? undefined}
            className="database-popover sort-popover"
            side="bottom"
            align="end"
          >
              <div className="popover-title">Sort</div>
              {activeView?.locked ? (
                <>
                  <p className="view-locked-notice" role="status">This view is locked.</p>
                  <button type="button" onClick={() => setActiveViewLocked(false)}><Lock size={14} />Unlock view</button>
                </>
              ) : (
                <>
              {activeSorts.map((sort) => (
                <div className="sort-rule" key={sort.id}>
                  <NotionSelect aria-label="Sort property" value={sort.columnId} onChange={(event) => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, columnId: event.target.value } : item))}>
                    {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                  </NotionSelect>
                  <button type="button" onClick={() => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, direction: item.direction === 'asc' ? 'desc' : 'asc' } : item))}>{sort.direction === 'asc' ? 'Ascending' : 'Descending'}</button>
                  <button type="button" className="filter-remove" aria-label="Remove sort" onClick={() => updateSorts(activeSorts.filter((item) => item.id !== sort.id))}><X size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => updateSorts([...activeSorts, { id: `sort-${crypto.randomUUID()}`, columnId: titleColumn?.id ?? database.columns[0]?.id ?? 'title', direction: 'asc' }])}><Plus size={14} />Add sort</button>
                </>
              )}
          </NotionPopover>
          <NotionPopover
            open={groupOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'group' : null)}
            anchor={groupButtonRef.current ?? undefined}
            className="database-popover group-popover"
            side="bottom"
            align="end"
          >
              <div className="popover-title">Group</div>
              <NotionSelect aria-label="Group property" value={config.groupBy ?? ''} onChange={(event) => {
                const column = database.columns.find((item) => item.id === event.target.value);
                updateConfig({ groupBy: event.target.value || undefined, boardColumns: column?.options ?? [] });
              }}>
                <option value="">None</option>
                {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
              {config.groupBy && <button type="button" onClick={() => updateConfig({ groupBy: undefined, boardColumns: [] })}><X size={14} />Remove grouping</button>}
          </NotionPopover>
        </div>
      </div>

      {viewType === 'board' && (
        <div className="board-scroll">
          <div className="board-view">
            {boardColumns.map((column, columnIndex) => {
              const columnRows = groupedByStatus && groupColumn
                ? rows.filter((row) => String(row.cells[groupColumn.id] ?? '') === column)
                : rows;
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
                    <strong dir="auto">{!groupedByStatus ? 'Items' : column || `No ${groupColumn?.name ?? 'value'}`}</strong>
                    <span className="board-count">{columnRows.length}</span>
                    <button type="button" className="icon-button small" onClick={() => void addRow(...groupAssignment(column))} aria-label={`Add to ${!groupedByStatus ? 'Items' : column || `No ${groupColumn?.name ?? 'value'}`}`} title={`Add to ${column}`}><Plus size={14} /></button>
                    <button type="button" className="icon-button small" title="Column options" aria-label={`${column} options`} onClick={(event) => { setToolbarPopover(null); setColumnMenuAnchor(event.currentTarget); setColumnMenu(columnMenu === column ? null : column); }}><MoreHorizontal size={14} /></button>
                    {columnMenu === column && columnMenuAnchor && (
                      <NotionPopover
                        open
                        onOpenChange={(open) => { if (!open) setColumnMenu(null); }}
                        anchor={columnMenuAnchor}
                        className="database-popover column-popover"
                        side="bottom"
                        align="end"
                      >
                        <button type="button" onClick={() => { void addRow(...groupAssignment(column)); setColumnMenu(null); }}><Plus size={14} />Add card</button>
                        <button type="button" onClick={() => { setSortDescending((value) => !value); setColumnMenu(null); }}><ArrowDownUp size={14} />Sort by name</button>
                      </NotionPopover>
                    )}
                  </header>
                  <div className="board-cards">
                    {columnRows.map((row) => (
                      <article
                        className="board-card"
                        data-row-id={row.id}
                        key={row.id}
                        style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                        draggable
                        onDragStart={() => setDraggedRowId(row.id)}
                        onDragEnd={() => setDraggedRowId(null)}
                        onClick={(event) => {
                          if ((event.target as HTMLElement).closest('input, select, button')) return;
                          if (row.pageId) openRow(row);
                        }}
                        onContextMenu={(event) => { event.preventDefault(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId(row.id); }}
                      >
                        <div className="board-card-title"><PageIcon name={row.icon ?? '📄'} size={17} />{renderTitle(row, true)}</div>
                        {cardPropertyPills(row).map((pill) => (
                          <div className="board-card-pill-row" key={pill.id}>
                            <span className={`board-card-pill${pill.tone ? ` database-status ${pill.tone}` : ''}`}>{pill.label}</span>
                          </div>
                        ))}
                        {subitems.enabled && subitemDisplayFor(subitems, viewType) === 'card' && (childrenByParentRows.get(row.id)?.length ?? 0) > 0 ? (
                          <div className="card-subitems" aria-label="Sub-items">
                            {childrenByParentRows.get(row.id)!.map((child) => (
                              <button
                                type="button" key={child.id} className="card-subitem"
                                aria-label={`Open sub-item ${String(child.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
                                onClick={(event) => { event.stopPropagation(); openRow(child); }}
                              ><PageIcon name={child.icon ?? '📄'} size={12} /><span>{String(child.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}</span></button>
                            ))}
                          </div>
                        ) : null}
                        {cardActions(row)}
                      </article>
                    ))}
                    <button type="button" className="board-new-page" onClick={() => void addRow(...groupAssignment(column))}><Plus size={14} /><span>New page</span></button>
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
            const pillTypes = new Set(['status', 'select', 'multiSelect']);
            return (
              <article
                className="gallery-card"
                data-row-id={row.id}
                key={row.id}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('input, select, button')) return;
                  if (row.pageId) openRow(row);
                }}
                onContextMenu={(event) => { event.preventDefault(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId(row.id); }}
              >
                {row.cover ? <div className="gallery-cover"><AssetImage reference={row.cover} alt="" loading="lazy" /></div> : null}
                <div className="gallery-card-body">
                  <div className="gallery-card-title">
                    <PageIcon name={row.icon ?? '📄'} size={17} />
                    <span className="gallery-card-title-text">{titleColumn ? String(row.cells[titleColumn.id] ?? '') : 'Untitled'}</span>
                  </div>
                  <div className="gallery-properties">
                    {cardPropertyPills(row, 4).map((pill) => (
                      pillTypes.has(database.columns.find((column) => column.id === pill.id)?.type ?? '')
                        ? <span key={pill.id} className={`gallery-badge${pill.tone ? ` database-status ${pill.tone}` : ''}`}>{pill.label}</span>
                        : <span key={pill.id} className="gallery-prop">{pill.label}</span>
                    ))}
                  </div>
                  {subitems.enabled && subitemDisplayFor(subitems, viewType) === 'card' && (childrenByParentRows.get(row.id)?.length ?? 0) > 0 ? (
                    <div className="card-subitems" aria-label="Sub-items">
                      {childrenByParentRows.get(row.id)!.map((child) => (
                        <button
                          type="button" key={child.id} className="card-subitem"
                          aria-label={`Open sub-item ${String(child.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
                          onClick={(event) => { event.stopPropagation(); openRow(child); }}
                        ><PageIcon name={child.icon ?? '📄'} size={12} /><span>{String(child.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}</span></button>
                      ))}
                    </div>
                  ) : null}
                </div>
                {cardActions(row)}
              </article>
            );
          })}
          <button type="button" className="gallery-new-card" onClick={() => void addRow()}><Plus size={14} /><span>New page</span></button>
        </div>
      )}

      {viewType === 'feed' && (
        <div className="feed-view">
          {rows.map((row) => (
            <article
              key={row.id}
              className="feed-card"
              data-row-id={row.id}
              style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest('input, select, button')) return;
                openRow(row);
              }}
            >
              <div className="feed-card-header">
                <PageIcon name={row.icon ?? '📄'} size={26} />
                <span className="feed-card-title">{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span>
                {renderRowActions(row)}
              </div>
              {feedVisibleColumns.length > 0 ? (
                <div className="feed-card-properties">
                  {feedVisibleColumns.map((column) => {
                    const value = String(row.cells[column.id] ?? '');
                    if (!value) return null;
                    return (
                      <span key={column.id} className="feed-card-property">
                        <span className="feed-card-property-name">{column.name}</span>
                        <DatabaseCell column={column} value={row.cells[column.id] ?? ''} revision={row.revision} compact readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} />
                      </span>
                    );
                  })}
                </div>
              ) : null}
            </article>
          ))}
          <button type="button" className="feed-new-card" onClick={() => void addRow()}><Plus size={14} /><span>New page</span></button>
        </div>
      )}

      {viewType === 'list' && (
        <div className="list-view">
          {rows.map((row) => (
            <div
              className={`list-row${subitemMeta.get(row.id)?.depth ? ' is-subitem' : ''}`}
              key={row.id}
              data-parent-id={subitemMeta.get(row.id)?.parentId ?? undefined}
              style={{
                ...(conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : {}),
                ...(subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (subitemMeta.get(row.id)?.depth ?? 0) > 0
                  ? { paddingLeft: `${12 + (subitemMeta.get(row.id)?.depth ?? 0) * 22}px` }
                  : {}),
              }}
              onClick={(event) => {
              if ((event.target as HTMLElement).closest('input, select, button')) return;
              openRow(row);
            }}>
              <div className="list-row-title">
                {subitems.enabled && subitems.showNestingToggle && subitemDisplayFor(subitems, viewType) === 'nested' && subitemMeta.get(row.id)?.hasChildren ? (
                  <button
                    type="button"
                    className={`row-action row-nest-toggle title-nest-toggle ${collapsedSubitems.has(row.id) ? 'is-collapsed' : ''}`}
                    aria-label={`${collapsedSubitems.has(row.id) ? 'Show' : 'Hide'} sub-items of ${String(row.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
                    onClick={(event) => { event.stopPropagation(); toggleSubitemCollapse(row.id); }}
                  ><ChevronDown size={13} /></button>
                ) : null}
                <PageIcon name={row.icon ?? '📄'} size={22} />{renderTitle(row)}
                {showSubitemCount && (subitemMeta.get(row.id)?.childIds.length ?? 0) > 0 ? (
                  <span className="subitem-count" aria-label={`${subitemMeta.get(row.id)!.childIds.length} sub-items`}>{subitemMeta.get(row.id)!.childIds.length}</span>
                ) : null}
              </div>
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
                      {subitems.enabled && subitemDisplayFor(subitems, viewType) === 'card' && (subitemMeta.get(row.id)?.childIds.length ?? 0) > 0 ? (
                        <span className="calendar-subitem-count" aria-label={`${subitemMeta.get(row.id)!.childIds.length} sub-items`}>+{subitemMeta.get(row.id)!.childIds.length}</span>
                      ) : null}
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
              <NotionSelect aria-label="Timeline start date" value={timelineDateColumn?.id ?? ''} onChange={(event) => updateConfig({ dateColumnId: event.target.value })}>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
              <NotionSelect aria-label="Timeline end date" value={timelineEndColumn?.id ?? ''} onChange={(event) => updateConfig({ endDateColumnId: event.target.value || undefined })}>
                <option value="">Same as start</option>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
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
                  <div className={`timeline-row${subitemMeta.get(row.id)?.depth ? ' is-subitem' : ''}`} key={row.id} data-parent-id={subitemMeta.get(row.id)?.parentId ?? undefined}>
                    <button
                      type="button" className="timeline-row-title"
                      style={subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (subitemMeta.get(row.id)?.depth ?? 0) > 0
                        ? { marginLeft: `${(subitemMeta.get(row.id)?.depth ?? 0) * 18}px` }
                        : undefined}
                      onClick={() => openRow(row)}
                    ><PageIcon name={row.icon ?? '📄'} size={15} /><span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span></button>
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
            <colgroup><col className="table-select-col" style={{ width: 28 }} />{tableColumns.map((column) => <col key={column.id} style={{ width: columnWidths[column.id] ?? columnWidth(column) }} />)}<col style={{ width: 40 }} /></colgroup>
            <thead><tr>
              <th className="table-select-cell">
                <input
                  type="checkbox" aria-label="Select all rows"
                  checked={rows.length > 0 && rows.every((row) => bulkSelected.has(row.id))}
                  ref={(element) => { if (element) element.indeterminate = rows.length > 0 && rows.some((row) => bulkSelected.has(row.id)) && !rows.every((row) => bulkSelected.has(row.id)); }}
                  onChange={toggleBulkAll}
                />
              </th>
              {tableColumns.map((column) => (
                <th
                  key={column.id}
                  className={frozenIds.has(column.id) ? 'is-frozen' : undefined}
                  style={{
                    width: columnWidths[column.id] ?? columnWidth(column),
                    ...(frozenLeft.has(column.id) ? { left: frozenLeft.get(column.id)! } : {}),
                  }}
                >
                  <button type="button" className="database-property" onClick={(event) => openPropertyEditor(column, event.currentTarget)}>
                    {layoutConfig?.propertyIcons !== false && <span className="database-property-icon" aria-hidden="true">{COLUMN_TYPE_ICONS[column.type] ?? COLUMN_TYPE_ICONS.text}</span>}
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
                      data-parent-id={subitemMeta.get(row.id)?.parentId ?? undefined}
                      className={`${bulkSelected.has(row.id) ? 'is-bulk-selected' : ''}${subitemMeta.get(row.id)?.depth ? ' is-subitem' : ''}`}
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
                      {tableColumns.map((column, columnIndex) => (
                        <td
                          key={column.id}
                          data-column-id={column.id}
                          className={`${column.id === 'title' ? 'title-cell' : `col-${column.type}`}${frozenIds.has(column.id) ? ' is-frozen' : ''}`}
                          style={{
                            ...(conditionalCellColors.get(`${row.id}:${column.id}`) ? { backgroundColor: conditionalCellColors.get(`${row.id}:${column.id}`) } : {}),
                            ...(column.id === titleColumn?.id && subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (subitemMeta.get(row.id)?.depth ?? 0) > 0
                              ? { paddingLeft: `${12 + (subitemMeta.get(row.id)?.depth ?? 0) * 22}px` }
                              : {}),
                            ...(frozenIds.has(column.id) ? {
                              left: frozenLeft.get(column.id)!,
                              backgroundColor: conditionalCellColors.get(`${row.id}:${column.id}`) ?? conditionalRowColors.get(row.id) ?? 'var(--bg)',
                            } : {}),
                          }}
                          tabIndex={(!activeCell && row === rows[0] && columnIndex === 0) || (activeCell?.rowId === row.id && activeCell.columnId === column.id) ? 0 : -1}
                          onFocus={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                          onKeyDown={(event) => handleGridKeyDown(event, row, columnIndex)}
                        >
                          {column.id === titleColumn?.id && subitems.enabled && subitems.showNestingToggle && subitemDisplayFor(subitems, viewType) === 'nested' && subitemMeta.get(row.id)?.hasChildren ? (
                            <button
                              type="button"
                              className={`row-action row-nest-toggle title-nest-toggle ${collapsedSubitems.has(row.id) ? 'is-collapsed' : ''}`}
                              aria-label={`${collapsedSubitems.has(row.id) ? 'Show' : 'Hide'} sub-items of ${String(row.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
                              onClick={(event) => { event.stopPropagation(); toggleSubitemCollapse(row.id); }}
                            ><ChevronDown size={13} /></button>
                          ) : null}
                          {column.id === titleColumn?.id && <PageIcon name={row.icon ?? '📄'} size={18} />}
                          {column.id === titleColumn?.id && showSubitemCount && (subitemMeta.get(row.id)?.childIds.length ?? 0) > 0 ? (
                            <span className="subitem-count" aria-label={`${subitemMeta.get(row.id)!.childIds.length} sub-items`}>{subitemMeta.get(row.id)!.childIds.length}</span>
                          ) : null}
                          {(() => {
                            const value = row.cells[column.id];
                            const hideWhenEmpty = layoutRules.get(column.id)?.visibility === 'hideWhenEmpty'
                              && (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0));
                            return hideWhenEmpty ? null : (
                              <DatabaseCell column={column} value={value ?? ''} revision={row.revision} readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(next, expectedRevision) => saveCell(row, column.id, next, expectedRevision)} onAddOption={(columnId, next) => mutateColumns((columns) => columns.map((item) => item.id === columnId ? { ...item, options: [...(item.options ?? []), next] } : item)).then(() => undefined)} />
                            );
                          })()}
                          {column.id === titleColumn?.id && row.pageId && (
                            <button
                              type="button" className="row-quick row-quick-open" aria-label="Open in side peek"
                              onClick={(event) => {
                                event.stopPropagation();
                                const pageId = row.pageId;
                                if (!pageId) return;
                                if (onOpenPeek) onOpenPeek(pageId, 'side', navFor(row));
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
                      <td className="row-actions-cell">{renderRowActions(row)}</td>
                    </tr>
                  ))}
                </FragmentRows>
              ))}
              <tr className="table-new-row"><td colSpan={database.columns.length + 2}><button type="button" onClick={() => void addRow()}><Plus size={14} />New page</button></td></tr>
            </tbody>
            <tfoot>
              <tr>
                <td className="footer-select" aria-hidden="true" />
                {tableColumns.map((column) => {
                  const aggregation = config.aggregations?.[column.id];
                  return (
                    <td className="footer-calc" key={column.id}>
                      {aggregation && (
                        <span className="calc-label" aria-hidden="true">{CALC_LABELS[aggregation] ?? aggregation}<span className="calc-value aggregation-value">{aggregateRows(rows, column, aggregation)}</span></span>
                      )}
                      <NotionSelect aria-label={`Aggregate ${column.name}`} value={aggregation ?? ''} onChange={(event) => updateConfig({ aggregations: { ...(config.aggregations ?? {}), [column.id]: event.target.value || undefined } })}>
                        <option value="">Calculate</option>
                        {(['countAll', 'countValues', 'countUnique', 'countEmpty', 'countNotEmpty', 'percentEmpty', 'percentNotEmpty', 'earliest', 'latest', 'dateRange', 'sum', 'average', 'median', 'min', 'max', 'range'] as DatabaseAggregation[]).map((type) => <option key={type} value={type}>{type.replace(/([A-Z])/g, ' $1')}</option>)}
                      </NotionSelect>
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
              <NotionSelect aria-label="Bulk edit property" value={bulkPropertyId} onChange={(event) => setBulkProperty(event.target.value)}>
                <option value="">Edit property…</option>
                {database.columns.filter((column) => !READ_ONLY_PROPERTY_TYPES.has(column.type)).map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </NotionSelect>
              {bulkColumn && (bulkColumn.type === 'select' || bulkColumn.type === 'status') ? (
                <NotionSelect aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
                  <option value="">Empty</option>
                  {(bulkColumn.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </NotionSelect>
              ) : bulkColumn?.type === 'checkbox' ? (
                <NotionSelect aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}><option value="true">Checked</option><option value="false">Unchecked</option></NotionSelect>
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
          visibility={propertyDraft.id && viewType === 'table' ? {
            hidden: hiddenColumnIds.has(propertyDraft.id),
            onToggle: () => {
              const next = new Set(hiddenColumnIds);
              if (!next.delete(propertyDraft.id)) next.add(propertyDraft.id);
              updateConfig({ hiddenColumns: next.size > 0 ? [...next] : undefined });
              setPropertyDraft(null);
            },
          } : undefined}
          freeze={viewType === 'table' && propertyDraft.id ? {
            frozen: frozenIds.has(propertyDraft.id),
            onFreeze: () => { updateConfig({ frozenUpTo: propertyDraft.id }); setPropertyDraft(null); },
            onUnfreeze: () => { updateConfig({ frozenUpTo: undefined }); setPropertyDraft(null); },
          } : undefined}
          onSave={() => void commitProperty()} onDelete={() => void deleteProperty()} onClose={() => setPropertyDraft(null)}
        />
      )}
    </section>
  );
}
