import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronRight, ChevronsLeft, ChevronsRight, Columns3, Copy, CornerDownRight, Eye, EyeOff, FileText, Filter, GripVertical, Link2, List,
  Download, Lock, LockOpen, Maximize2, MoreHorizontal, PanelRightOpen, Pencil, Plus, Search, SlidersHorizontal, Smile, Star, Trash2, Upload, X,
} from 'lucide-react';
import { api } from '../api';
import {
  dateRange, evaluateFilterGroup, filterGroupFromRules, flattenFilterRules, groupDatabaseRows, sortDatabaseRows,
} from '../../shared/database-query.js';
import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseDetail, DatabaseFilterGroup,
  DatabaseFilterRule, DatabaseRowRecord, DatabaseRowTemplate, DatabaseSort, DatabaseViewType, PageRecord,
} from '../../shared/types.js';
import { AssetImage } from '../assets';
import { IconPicker } from './IconPicker';
import { PageIcon } from './PageIcon';
import { shouldAutoFocusInput, useMobilePlatform } from '../viewport';
import { WorkspaceAlertDialog, WorkspacePopover, WorkspaceTooltip } from './RadixUI';
import { useSubmenuIntent } from './submenu-intent';
import { downloadFile, safeFileName } from './Overlays';
import { DatabaseCell } from './database-cells';
import { FilterGroupEditor } from './database-filters';
import { COLUMN_TYPE_ICONS, PROPERTY_TYPES, PROPERTY_TYPE_LABELS, READ_ONLY_PROPERTY_TYPES, VIEW_ICONS, buildViewCsv, calendarDays, columnWidth, dateKey, evaluateConditionalColors, normalizeViews, readOnlyCellValue, statusClass, type ConditionalColorRule } from './database-shared';
import { PropertyMenu, type PropertyCalculateChoice, type PropertyTypeChoice, type UnifiedPropertyColumn } from './database/PropertyMenu';
import { WorkspaceMoveToPopover } from './WorkspaceMoveToPopover';
import { WorkspaceRenamePopover } from './WorkspaceRenamePopover';
import {
  CARD_VIEWS, descendantIds, normalizeDependencyEdges, normalizeDependencySettings,
  normalizeSubitemLinks, normalizeSubitemSettings, planDependencyShift, pruneSubitemState,
  subitemDisplayFor, transformSubitemRows,
  type DependencyEdge, type DependencySettings, type SubitemDisplay, type SubitemFilterMode,
  type SubitemRowMeta, type SubitemSettings,
} from './subitems';
import { weekStartsOnMonday } from '../settings-snapshot';
import type { SavedDatabaseView } from './database-shared';
import { WorkspaceSelect } from './WorkspaceSelect';
import { DatabaseTableView } from './database/DatabaseTableView';
import { DatabaseBoardView } from './database/DatabaseBoardView';
import { DatabaseGroupPanel } from './database/DatabaseGroupPanel';
import { ViewSettingsPanel } from './database/ViewSettingsPanel';
import {
  applyBoardGroupOptions, applyCardOrder, buildBoardColumns, groupAssignmentFor,
  normalizeGroupSort, normalizeHiddenGroups, reorderDatabaseColumns, type GroupSortMode,
} from './database/database-dnd';
import { csvRowToCells, parseCsvRows, resolveCsvMergePlan } from './database/database-csv';
import { galleryPreviewLines, type GalleryPreviewLine } from './database/gallery-preview';
import { endPageDrag, hasPageDrag, readPageDrag, type PageDragPayload } from '../page-drag';

interface Props {
  databaseId: string;
  embedded?: boolean;
  onError: (message: string) => void;
  onChanged: () => Promise<void>;
  onOpenPage?: (id: string) => void;
  onOpenDatabase?: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center', nav?: string[], databaseId?: string) => void;
  activePeekPageId?: string | null;
  profileName?: string;
  onCustomizeLayout?: () => void;
  /** Embedded only: insert/focus a paragraph below the database in the host page editor. */
  onAddBlockBelow?: () => void | Promise<void>;
  isPageLocked?: (pageId: string) => boolean;
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
  layoutConfig?: { mode: 'list' | 'pinned' | 'hidden'; properties: Array<{ id: string; mode?: 'list' | 'pinned' | 'hidden'; visibility: 'always' | 'hideWhenEmpty' | 'alwaysHide'; pinned?: boolean; order: number }>; propertyIcons?: boolean; templates?: boolean };
}

export function DatabaseView({ databaseId, embedded = false, onError, onChanged, onOpenPage, onOpenDatabase, onOpenPeek, activePeekPageId, profileName, onAddBlockBelow, isPageLocked, onRequireUnlockPage, layoutConfig }: Props): React.ReactElement {
  const isMobile = useMobilePlatform();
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
  const [cardMenuRowId, setCardMenuRowId] = useState<string | null>(null);
  const [editingCardRowId, setEditingCardRowId] = useState<string | null>(null);
  const [inlineCardDraft, setInlineCardDraft] = useState('');
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [renamePopoverOpen, setRenamePopoverOpen] = useState(false);
  const [titleMenuOpen, setTitleMenuOpen] = useState(false);
  const [duplicateMenuOpen, setDuplicateMenuOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [trashConfirmOpen, setTrashConfirmOpen] = useState(false);
  const [hostPageState, setHostPageState] = useState<{ favorite: boolean; locked: boolean } | null>(null);
  const [moveTargets, setMoveTargets] = useState<PageRecord[]>([]);
  const titleMenuButtonRef = useRef<HTMLButtonElement>(null);
  const titleBlockRef = useRef<HTMLDivElement>(null);
  const [titleMenuAnchorEl, setTitleMenuAnchorEl] = useState<HTMLElement | null>(null);
  const gutterGripRef = useRef<HTMLButtonElement>(null);
  const duplicateMenuButtonRef = useRef<HTMLButtonElement>(null);
  const pendingMoveRef = useRef(false);
  const duplicateFlyoutRef = useRef<HTMLDivElement | null>(null);
  const viewDisplaySubmenuRef = useRef<HTMLDivElement | null>(null);
  const csvMergeInputRef = useRef<HTMLInputElement>(null);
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
  const [pageDropActive, setPageDropActive] = useState(false);
  const [viewDisplayOpen, setViewDisplayOpen] = useState(false);
  const [cardMenuAnchor, setCardMenuAnchor] = useState<HTMLElement | null>(null);
  const [dependencyMenuAnchor, setDependencyMenuAnchor] = useState<HTMLElement | null>(null);
  const [viewRenameId, setViewRenameId] = useState<string | null>(null);
  const [viewNameDraft, setViewNameDraft] = useState('');
  const [propertyMenuState, setPropertyMenuState] = useState<{ mode: 'edit' | 'add'; columnId: string | null; anchor: HTMLElement } | null>(null);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [viewSettingsPanel, setViewSettingsPanel] = useState<'main' | 'properties'>('main');
  const [viewSettingsAnchor, setViewSettingsAnchor] = useState<HTMLElement | null>(null);
  // A→Z "Bulk edit multiple rows" (help/tables#bulk-edit-multiple-rows): select
  // rows with checkboxes, then edit one property across the whole selection.
  const [bulkSelected, setBulkSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkPropertyId, setBulkPropertyId] = useState('');
  const [bulkValue, setBulkValue] = useState('');
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const requestRef = useRef(0);
  const versionRef = useRef(-1);
  const viewTabsRef = useRef<HTMLDivElement>(null);
  const timelineScrollRef = useRef<HTMLDivElement>(null);
  const timelineScrollToTodayTickRef = useRef(0);
  const [timelineScrollTick, setTimelineScrollTick] = useState(0);
  const viewsRef = useRef<SavedDatabaseView[]>([]);
  const activeViewIdRef = useRef('');
  useEffect(() => {
    const activeTab = viewTabsRef.current?.querySelector<HTMLElement>('.view-tab.is-active');
    activeTab?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeViewId, views.length]);
  const filterSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const databaseMutationRef = useRef<Promise<unknown>>(Promise.resolve());
  const viewMutationSeqRef = useRef(0);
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
        const preferred = activeViewIdRef.current;
        if (nextViews.some((item) => item.id === preferred)) return preferred;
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

  const activeViewTypeForEffects = views.find((item) => item.id === activeViewId)?.type ?? detail?.database.viewType;
  useEffect(() => {
    if (activeViewTypeForEffects !== 'timeline') return;
    const frame = window.requestAnimationFrame(() => {
      const scroller = timelineScrollRef.current;
      if (!scroller) return;
      const todayEl = scroller.querySelector<HTMLElement>('.timeline-today');
      if (!todayEl) return;
      const todayLeft = Number.parseFloat(todayEl.style.left || '0');
      const offset = Math.max(0, Math.round(todayLeft - Math.min(120, scroller.clientWidth * 0.25)));
      scroller.scrollLeft = offset;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeViewTypeForEffects, timelineScrollTick, databaseId]);

  useEffect(() => {
    const onLiveTitle = (event: Event): void => {
      const payload = (event as CustomEvent<{ pageId?: string; title?: string; icon?: string }>).detail;
      if (!payload?.pageId) return;
      setDetail((current) => {
        if (!current) return current;
        if (!current.rows.some((row) => row.pageId === payload.pageId)) return current;
        const titleCol = current.database.columns.find((column) => column.id === 'title') ?? current.database.columns[0];
        return {
          ...current,
          rows: current.rows.map((row) => {
            if (row.pageId !== payload.pageId) return row;
            return {
              ...row,
              ...(payload.icon !== undefined ? { icon: payload.icon || null } : {}),
              ...(titleCol && payload.title !== undefined
                ? { cells: { ...row.cells, [titleCol.id]: payload.title } }
                : {}),
            };
          }),
        };
      });
    };
    const onPageUpdated = (event: Event): void => {
      const payload = (event as CustomEvent<{ pageId?: string; page?: { title?: string; icon?: string; cover?: string | null } }>).detail;
      if (!payload?.pageId) return;
      let matched = false;
      setDetail((current) => {
        if (!current) return current;
        if (!current.rows.some((row) => row.pageId === payload.pageId)) return current;
        matched = true;
        const titleCol = current.database.columns.find((column) => column.id === 'title') ?? current.database.columns[0];
        const nextPage = payload.page;
        if (!nextPage) return current;
        return {
          ...current,
          rows: current.rows.map((row) => {
            if (row.pageId !== payload.pageId) return row;
            return {
              ...row,
              ...(nextPage.icon !== undefined ? { icon: nextPage.icon || null } : {}),
              ...(nextPage.cover !== undefined ? { cover: nextPage.cover } : {}),
              ...(titleCol && nextPage.title !== undefined
                ? { cells: { ...row.cells, [titleCol.id]: nextPage.title || 'Untitled' } }
                : {}),
            };
          }),
        };
      });
      if (matched) void load(true);
    };
    const onDbUpdated = (event: Event): void => {
      const payload = (event as CustomEvent<{ databaseId?: string }>).detail;
      if (payload?.databaseId === databaseId) void load(true);
    };
    const onPagesRemoved = (event: Event): void => {
      const ids = (event as CustomEvent<{ pageIds?: string[] }>).detail?.pageIds;
      if (!Array.isArray(ids) || ids.length === 0) return;
      const removed = new Set(ids);
      let affected = false;
      setDetail((current) => {
        if (!current) return current;
        if (!current.rows.some((row) => row.pageId && removed.has(row.pageId))) return current;
        affected = true;
        return { ...current, rows: current.rows.filter((row) => !row.pageId || !removed.has(row.pageId)) };
      });
      if (affected) void load(true);
    };
    window.addEventListener('al-dafter:page-title-live', onLiveTitle);
    window.addEventListener('al-dafter:page-updated', onPageUpdated);
    window.addEventListener('al-dafter:database-updated', onDbUpdated);
    window.addEventListener('al-dafter:pages-removed', onPagesRemoved);
    return () => {
      window.removeEventListener('al-dafter:page-title-live', onLiveTitle);
      window.removeEventListener('al-dafter:page-updated', onPageUpdated);
      window.removeEventListener('al-dafter:database-updated', onDbUpdated);
      window.removeEventListener('al-dafter:pages-removed', onPagesRemoved);
    };
  }, [databaseId, load]);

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

  const addRow = async (
    status?: string,
    extraCells?: Record<string, CellValue>,
    position: 'top' | 'bottom' = 'bottom',
  ): Promise<DatabaseRowRecord | null> => {
    if (!detail) return null;
    const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const statusColumn = detail.database.columns.find((column) => column.id === 'status');
    const activeForAdd = viewsRef.current.find((view) => view.id === activeViewIdRef.current);
    const template = activeForAdd?.config.template as DatabaseRowTemplate | undefined;
    try {
      const propertyDefaults = Object.fromEntries(
        detail.database.columns
          .filter((column) => column.default !== undefined && column.default !== null && column.default !== '')
          .map((column) => [column.id, column.default as CellValue]),
      );
      const created = await api.databaseRows.add(databaseId, {
        ...propertyDefaults,
        ...(template?.cells ?? {}),
        ...extraCells,
        ...(titleColumn ? { [titleColumn.id]: extraCells?.[titleColumn.id] ?? template?.cells[titleColumn.id] ?? 'Untitled' } : {}),
        ...(statusColumn && status ? { [statusColumn.id]: status } : {}),
      }, { icon: '📄' });
      if (position === 'top') {
        const currentIds = rows.map((row) => row.id).filter((id) => id !== created.id);
        const existingOrder = Array.isArray(activeForAdd?.config.cardOrder)
          ? (activeForAdd.config.cardOrder as unknown[]).filter((id): id is string => typeof id === 'string' && id !== created.id)
          : currentIds;
        const nextOrder = [created.id, ...existingOrder, ...currentIds.filter((id) => !existingOrder.includes(id))];
        await api.databaseRows.reorder(databaseId, nextOrder).catch(() => undefined);
        if (!activeViewLocked()) updateConfig({ cardOrder: nextOrder });
      }
      await load(true);
      await onChanged();
      return created;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      return null;
    }
  };

  const attachingDropRef = useRef(false);
  const attachDroppedPage = async (payload: PageDragPayload, extraCells?: Record<string, CellValue>): Promise<void> => {
    if (!detail || attachingDropRef.current) return;
    if (payload.pageId === detail.database.pageId) return;
    if (onRequireUnlockPage?.(
      payload.pageId,
      () => { void attachDroppedPage(payload, extraCells); },
      'Enter the section password before moving this page into a database.',
    )) {
      return;
    }
    attachingDropRef.current = true;
    try {
      await api.databaseRows.attachPage(databaseId, payload.pageId, extraCells);
      if (payload.source === 'editor') {
        const removeDetail = {
          blockId: payload.sourceBlockId,
          pageId: payload.pageId,
          sourcePageId: payload.sourcePageId,
          handled: false,
        };
        document.dispatchEvent(new CustomEvent('al-dafter:remove-editor-block', { detail: removeDetail }));
        // If no live editor handled and flushed the removal (e.g. dragged from another view),
        // clean up the stored inline page block directly by id or matching pageId.
        if (!removeDetail.handled && payload.sourcePageId) {
          try {
            const sourcePage = await api.pages.get(payload.sourcePageId);
            const stale = sourcePage.blocks.filter((b) => b.kind === 'page'
              && (b.id === payload.sourceBlockId || b.data.pageId === payload.pageId));
            for (const item of stale) {
              await api.blocks.delete(item.id).catch(() => undefined);
            }
          } catch { /* source page no longer available */ }
        }
      }
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      attachingDropRef.current = false;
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
      window.dispatchEvent(new CustomEvent('al-dafter:database-updated', { detail: { databaseId } }));
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      await load(true).catch(() => undefined);
      return false;
    }
  };

  // Bulk edit (A→Z): helpers for row selection + applying one property to many rows.
  const setBulkProperty = (columnId: string): void => {
    setBulkPropertyId(columnId);
    const column = database.columns.find((item) => item.id === columnId);
    setBulkValue(column?.type === 'checkbox' ? 'false' : '');
  };
  const deleteBulkSelected = async (): Promise<void> => {
    const ids = [...bulkSelected];
    if (ids.length === 0) return;
    const removedPageIds = (detail?.rows ?? [])
      .filter((row) => ids.includes(row.id) && row.pageId)
      .map((row) => row.pageId!);
    if (removedPageIds.length > 0) {
      window.dispatchEvent(new CustomEvent('al-dafter:pages-removed', { detail: { pageIds: removedPageIds } }));
    }
    setBulkSelected(new Set());
    setBulkPropertyId('');
    setBulkValue('');
    try {
      for (const id of ids) await api.databaseRows.delete(id);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      return;
    }
    await load(true);
    await onChanged();
  };
  const duplicateBulkSelected = async (): Promise<void> => {
    const ids = new Set(bulkSelected);
    if (ids.size === 0) return;
    setBulkSelected(new Set());
    try {
      const latest = await api.databases.get(databaseId);
      for (const row of latest.rows.filter((item) => ids.has(item.id))) {
        await api.databaseRows.add(databaseId, row.cells, { icon: row.icon, cover: row.cover });
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      return;
    }
    await load(true);
    await onChanged();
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
    const defaultLayoutNames: Record<DatabaseViewType, string> = {
      table: 'Table', board: 'Board', gallery: 'Gallery', list: 'List', calendar: 'Calendar', timeline: 'Timeline', feed: 'Feed',
    };
    const defaultNameSet = new Set(Object.values(defaultLayoutNames));
    let workingDatabase = detail?.database;
    if ((patch.type === 'calendar' || patch.type === 'timeline') && workingDatabase && !workingDatabase.columns.some((column) => column.type === 'date')) {
      const saved = await mutateColumns((columns) => [...columns, { id: 'date', name: 'Date', type: 'date', width: 160 }]);
      if (saved) workingDatabase = (await api.databases.get(databaseId)).database;
    }
    const nextViews = viewsRef.current.map((view) => {
      if (view.id !== viewId) return view;
      const merged: SavedDatabaseView = { ...view, ...patch };
      if (patch.type && patch.type !== view.type) {
        if (!patch.name && defaultNameSet.has(view.name)) {
          merged.name = defaultLayoutNames[patch.type];
        }
        if (patch.type === 'board' && !merged.config.groupBy && workingDatabase) {
          const groupCandidate = workingDatabase.columns.find((column) => column.type === 'status')
            ?? workingDatabase.columns.find((column) => column.type === 'select' || column.type === 'multiSelect');
          if (groupCandidate) {
            merged.config = { ...merged.config, groupBy: groupCandidate.id, boardColumns: groupCandidate.options ?? [] };
          }
        }
        if ((patch.type === 'calendar' || patch.type === 'timeline') && !merged.config.dateColumnId && workingDatabase) {
          const dateCol = workingDatabase.columns.find((column) => column.type === 'date');
          if (dateCol) merged.config = { ...merged.config, dateColumnId: dateCol.id };
        }
      }
      return merged;
    });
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
        await load(true);
        await onChanged();
        window.dispatchEvent(new CustomEvent('al-dafter:database-updated', { detail: { databaseId } }));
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
    setPropertyMenuState({
      mode: column ? 'edit' : 'add',
      columnId: column ? column.id : null,
      anchor: element,
    });
  };

  const createColumnFromPicker = async (name: string, type: string): Promise<void> => {
    const colType = type as DatabaseColumn['type'];
    const id = `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const newCol: DatabaseColumn = {
      id,
      name: name.trim() || PROPERTY_TYPE_LABELS[colType] || 'Property',
      type: colType,
      width: columnWidth({ id, name, type: colType }),
      ...(colType === 'status' ? { options: ['Not started', 'In progress', 'Done'] } : colType === 'select' || colType === 'multiSelect' ? { options: ['Option 1', 'Option 2'] } : {}),
    };
    await mutateColumns((columns) => [...columns, newCol]);
  };

  const insertColumnRelative = async (refColumnId: string, side: 'left' | 'right'): Promise<void> => {
    const id = `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const created: DatabaseColumn = { id, name: 'Property', type: 'text', width: 180 };
    await mutateColumns((columns) => {
      const idx = columns.findIndex((c) => c.id === refColumnId);
      const next = columns.slice();
      const insertIdx = idx < 0 ? next.length : side === 'left' ? idx : idx + 1;
      next.splice(insertIdx, 0, created);
      return next;
    });
  };

  const duplicateColumn = async (columnId: string): Promise<void> => {
    const latest = await api.databases.get(databaseId);
    const source = latest.database.columns.find((c) => c.id === columnId);
    if (!source) return;
    const copyId = `prop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const copyCol: DatabaseColumn = {
      ...structuredClone(source),
      id: copyId,
      name: `${source.name} copy`,
    };
    const saved = await mutateColumns((columns) => {
      const idx = columns.findIndex((c) => c.id === columnId);
      const next = columns.slice();
      next.splice(idx >= 0 ? idx + 1 : next.length, 0, copyCol);
      return next;
    });
    if (!saved) return;
    // Copy cell values from the source column into the duplicated column.
    const refreshed = await api.databases.get(databaseId);
    for (const row of refreshed.rows) {
      const srcVal = row.cells[columnId];
      if (srcVal !== undefined && srcVal !== null && srcVal !== '') {
        await api.databaseRows.update(row.id, { ...row.cells, [copyId]: srcVal }, row.revision).catch(() => undefined);
      }
    }
    await load(true);
    await onChanged();
  };

  const renameColumnOptionInRows = async (columnId: string, oldName: string, newName: string): Promise<void> => {
    try {
      const latest = await api.databases.get(databaseId);
      const col = latest.database.columns.find((c) => c.id === columnId);
      if (!col) return;
      for (const row of latest.rows) {
        const val = row.cells[columnId];
        if (typeof val !== 'string' || !val) continue;
        let nextVal = val;
        if (col.type === 'multiSelect') {
          const parts = val.split(',').map((item) => item.trim());
          if (!parts.includes(oldName)) continue;
          nextVal = parts.map((item) => (item === oldName ? newName : item)).join(', ');
        } else {
          if (val !== oldName) continue;
          nextVal = newName;
        }
        await api.databaseRows.update(row.id, { ...row.cells, [columnId]: nextVal }, row.revision).catch(() => undefined);
      }
      await load(true);
      await onChanged();
    } catch { /* non-fatal */ }
  };

  const deleteColumnById = async (columnId: string): Promise<void> => {
    if (!detail || detail.database.columns.length <= 1) return;
    await mutateColumns((columns) => (columns.length <= 1 ? columns : columns.filter((column) => column.id !== columnId)));
    setPropertyMenuState(null);
  };

  const reorderTableRows = async (activeRowId: string, targetRowId: string, place: 'before' | 'after'): Promise<void> => {
    if (!detail || activeRowId === targetRowId) return;
    const ids = rows.map((item) => item.id);
    const fromIdx = ids.indexOf(activeRowId);
    const toIdx = ids.indexOf(targetRowId);
    if (fromIdx < 0 || toIdx < 0) return;
    const nextIds = ids.slice();
    const [moved] = nextIds.splice(fromIdx, 1);
    const adjustedTarget = nextIds.indexOf(targetRowId);
    const insertIdx = place === 'before' ? adjustedTarget : adjustedTarget + 1;
    nextIds.splice(insertIdx, 0, moved!);
    try {
      await api.databaseRows.reorder(databaseId, nextIds);
      if (Array.isArray(activeView?.config.cardOrder) && activeView.config.cardOrder.length > 0) {
        updateConfig({ cardOrder: nextIds });
      }
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const addRowAfter = async (afterRowId: string): Promise<void> => {
    if (!detail) return;
    const titleCol = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const template = viewsRef.current.find((view) => view.id === activeViewIdRef.current)?.config.template as DatabaseRowTemplate | undefined;
    try {
      const propertyDefaults = Object.fromEntries(
        detail.database.columns
          .filter((column) => column.default !== undefined && column.default !== null && column.default !== '')
          .map((column) => [column.id, column.default as CellValue]),
      );
      const created = await api.databaseRows.add(databaseId, {
        ...propertyDefaults,
        ...(template?.cells ?? {}),
        ...(titleCol ? { [titleCol.id]: template?.cells[titleCol.id] ?? 'Untitled' } : {}),
      }, { icon: '📄' });
      const currentIds = detail.rows.map((r) => r.id);
      const idx = currentIds.indexOf(afterRowId);
      const nextIds = currentIds.slice();
      nextIds.splice(idx >= 0 ? idx + 1 : nextIds.length, 0, created.id);
      await api.databaseRows.reorder(databaseId, nextIds);
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const updateRowIcon = async (row: DatabaseRowRecord, icon: string): Promise<void> => {
    try {
      const latestDetail = await api.databases.get(databaseId);
      const latestRow = latestDetail.rows.find((item) => item.id === row.id);
      if (!latestRow) return;
      await api.databaseRows.update(latestRow.id, latestRow.cells, latestRow.revision, { icon: icon || null });
      await load(true);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const removeRow = async (rowId: string): Promise<void> => {
    try {
      // Deleting a parent deletes its sub-items too (help: "all of the sub-items
      // will be deleted as well"), then links/edges are pruned.
      const descendants = descendantIds(subitemLinks, rowId);
      const removed = new Set([rowId, ...descendants]);
      const removedPageIds = (detail?.rows ?? [])
        .filter((row) => removed.has(row.id) && row.pageId)
        .map((row) => row.pageId!);
      if (removedPageIds.length > 0) {
        window.dispatchEvent(new CustomEvent('al-dafter:pages-removed', { detail: { pageIds: removedPageIds } }));
      }
      for (const id of descendants) await api.databaseRows.delete(id);
      await api.databaseRows.delete(rowId);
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
    const seq = ++viewMutationSeqRef.current;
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
        if (seq !== viewMutationSeqRef.current) return;
        await load(true);
        if (seq === viewMutationSeqRef.current) {
          activeViewIdRef.current = nextActiveId;
          setActiveViewId(nextActiveId);
        }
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
    const baseName = type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : type === 'feed' ? 'Feed' : 'Table';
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

  // Property visibility: hide/show columns of the active view and reorder them.
  const setHiddenColumns = (ids: string[]): void => updateConfig({ hiddenColumns: ids.length > 0 ? ids : undefined });
  const toggleHiddenColumn = (columnId: string, hidden: boolean): void => {
    const current = new Set(Array.isArray(activeView?.config.hiddenColumns)
      ? (activeView.config.hiddenColumns as unknown[]).filter((id): id is string => typeof id === 'string')
      : []);
    if (hidden) current.add(columnId); else current.delete(columnId);
    setHiddenColumns([...current]);
  };

  const openViewSettings = (panel: 'main' | 'properties' = 'main', anchor?: HTMLElement | null): void => {
    setViewSettingsPanel(panel);
    setViewSettingsAnchor(anchor ?? null);
    setToolbarPopover('color');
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
    const activeViewTypeForSort = active?.type ?? detail.database.viewType;
    const sorts = active?.sorts?.length
      ? active.sorts
      : activeViewTypeForSort === 'table'
        ? (sortDescending && titleColumn ? [{ id: 'default-title', columnId: titleColumn.id, direction: 'desc' as const }] : [])
        : titleColumn
          ? [{ id: 'default-title', columnId: titleColumn.id, direction: sortDescending ? 'desc' as const : 'asc' as const }]
          : [];
    const filtered = detail.rows
      .filter((row) => !hideCompleted || !completedColumn || !row.cells[completedColumn.id])
      .filter((row) => !normalized || detail.database.columns.some((column) => String(row.cells[column.id] ?? '').toLowerCase().includes(normalized)));
    const evaluated = evaluateFilterGroup(filtered, detail.database.columns, filterGroup);
    const sorted = sorts.length > 0 ? sortDatabaseRows(evaluated, detail.database.columns, sorts) : evaluated;
    // Board card order (dnd-kit) applies only when the view has no explicit sort.
    const cardOrder = !active?.sorts?.length && Array.isArray(active?.config.cardOrder)
      ? (active.config.cardOrder as unknown[]).filter((id): id is string => typeof id === 'string')
      : [];
    const ordered = cardOrder.length > 0 ? applyCardOrder(sorted, cardOrder) : sorted;
    // Sub-items (help/sub-items-and-dependencies): filter options + card display
    // exclusion + parent→sub-item ordering.
    const activeViewType = views.find((view) => view.id === activeViewId)?.type ?? detail.database.viewType;
    return transformSubitemRows(ordered, subitemLinks, subitems, activeViewType, {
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

  // Gallery content previews: load each row page's first blocks once, cache by page id.
  const [galleryPreviews, setGalleryPreviews] = useState<Record<string, GalleryPreviewLine[]>>({});
  const galleryPreviewLoadedRef = useRef(new Set<string>());
  const galleryPreviewInFlightRef = useRef(new Set<string>());
  const galleryPreviewKey = rows.map((row) => row.pageId ?? '').join('|');
  const galleryPreviewMode = String((((views.find((view) => view.id === activeViewId)?.config ?? detail?.database.viewConfig) ?? {}) as Record<string, unknown>).cardPreview ?? 'cover');
  useEffect(() => {
    if (!detail || galleryPreviewMode === 'none') return;
    const pending = rows.filter((row) => row.pageId && !galleryPreviewLoadedRef.current.has(row.pageId) && !galleryPreviewInFlightRef.current.has(row.pageId)).slice(0, 40);
    if (pending.length === 0) return;
    for (const row of pending) galleryPreviewInFlightRef.current.add(row.pageId!);
    void (async () => {
      for (const row of pending) {
        const pageId = row.pageId!;
        try {
          const pageDetail = await api.pages.get(pageId);
          const lines = galleryPreviewLines(pageDetail.blocks);
          galleryPreviewLoadedRef.current.add(pageId);
          setGalleryPreviews((current) => ({ ...current, [pageId]: lines }));
        } catch {
          // A card whose page vanished keeps the empty preview; the row itself still works.
        } finally {
          galleryPreviewInFlightRef.current.delete(pageId);
        }
      }
    })();
  }, [detail, galleryPreviewKey, galleryPreviewMode, rows]);

  const openMoveDialog = (): void => {
    pendingMoveRef.current = true;
    setTitleMenuOpen(false);
    setDuplicateMenuOpen(false);
    if (detail?.database.pageId) {
      void api.pages.list(false)
        .then((pages) => setMoveTargets(pages.filter((page) => !page.trashedAt && page.id !== detail.database.pageId && !isPageLocked?.(page.id))))
        .catch(() => setMoveTargets([]));
    }
    window.requestAnimationFrame(() => setMoveMenuOpen(true));
  };
  const titleFlyoutIntent = useSubmenuIntent<'duplicate'>({
    activeId: duplicateMenuOpen ? 'duplicate' : null,
    getSubmenuElement: () => (duplicateMenuOpen ? duplicateFlyoutRef.current : null),
    onOpen: () => {
      setDuplicateMenuOpen(true);
    },
    onClose: () => {
      setDuplicateMenuOpen(false);
    },
  });
  const viewDisplayIntent = useSubmenuIntent<'display'>({
    activeId: viewDisplayOpen ? 'display' : null,
    getSubmenuElement: () => viewDisplaySubmenuRef.current,
    onOpen: () => setViewDisplayOpen(true),
    onClose: () => setViewDisplayOpen(false),
  });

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
    /** Board column color overrides keyed by group value. */
    columnColors?: Record<string, string>;
    /** Board groups hidden from the board (unhide chip at the right end). */
    hiddenGroups?: string[];
    /** Group ordering mode from the Group panel (`manual` | `asc` | `desc`). */
    groupSort?: GroupSortMode;
    /** Hide zero-row groups across Board and grouped views. */
    hideEmptyGroups?: boolean;
    /** Board aggregation badge visibility. */
    hideBoardCount?: boolean;
    /** Toggles from the View settings panel. */
    colorColumns?: boolean;
    showPageIcon?: boolean;
    wrapContent?: boolean;
    toolbarMinimized?: boolean;
  };
  const toolbarMinimized = config.toolbarMinimized === true;
  const toggleToolbarMinimized = (): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextMinimized = !toolbarMinimized;
    if (nextMinimized) {
      setToolbarPopover(null);
      setNewMenuOpen(false);
    }
    const nextViews = viewsRef.current.map((view) => view.id === viewId
      ? { ...view, config: { ...view.config, toolbarMinimized: nextMinimized || undefined } }
      : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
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
  const boardColumns = groupColumn
    ? buildBoardColumns(rows, groupColumn, config.boardColumns).map((column) => column.key)
    : ['__all__'];
  const groupedByStatus = Boolean(groupColumn);
  /** Status/extra cells for a row created into a board column (never writes a fake column id). */
  const groupAssignment = (value: string): [string | undefined, Record<string, CellValue> | undefined] =>
    groupedByStatus ? groupAssignmentFor(groupColumn, value) : [undefined, undefined];

  /** `+ New group`: add the option to the grouping property, then show the column. */
  const createBoardGroup = async (value: string): Promise<boolean> => {
    const trimmed = value.trim();
    if (!trimmed || !groupColumn || !detail) return false;
    if (!(groupColumn.options ?? []).includes(trimmed)) {
      const saved = await mutateColumns((columns) => columns.map((column) => column.id === groupColumn.id
        ? { ...column, options: [...(column.options ?? []), trimmed] }
        : column));
      if (!saved) return false;
    }
    const current = Array.isArray(config.boardColumns)
      ? config.boardColumns.filter((entry): entry is string => typeof entry === 'string')
      : groupColumn.options ?? [];
    updateConfig({ boardColumns: [...new Set([...current, trimmed])] });
    return true;
  };

  /** Group `•••` → Delete group option (rows in the group are permanently deleted). */
  const deleteBoardGroup = async (key: string): Promise<void> => {
    if (!groupColumn) return;
    const groupRows = rows.filter((row) => String(row.cells[groupColumn.id] ?? '') === key);
    try {
      for (const row of groupRows) await api.databaseRows.delete(row.id);
      if ((groupColumn.options ?? []).includes(key)) {
        await mutateColumns((columns) => columns.map((column) => column.id === groupColumn.id
          ? { ...column, options: (column.options ?? []).filter((option) => option !== key) }
          : column));
      }
      const patch: Record<string, unknown> = {};
      const current = Array.isArray(config.boardColumns)
        ? config.boardColumns.filter((entry): entry is string => typeof entry === 'string')
        : [];
      if (current.includes(key)) patch.boardColumns = current.filter((entry) => entry !== key);
      const hidden = Array.isArray(config.hiddenGroups)
        ? config.hiddenGroups.filter((entry): entry is string => typeof entry === 'string' && entry !== key)
        : [];
      if (hidden.length !== (Array.isArray(config.hiddenGroups) ? config.hiddenGroups.length : 0)) patch.hiddenGroups = hidden;
      if (Object.keys(patch).length > 0) updateConfig(patch);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };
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
    else if (onOpenPeek) onOpenPeek(row.pageId, mode, navFor(row), detail?.database.id ?? databaseId);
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
          <WorkspacePopover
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
          </WorkspacePopover>
        ) : null}
      </>
    );
  };

  const renderTitle = (row: DatabaseRowRecord, card = false): React.ReactElement => titleColumn ? (
    <DatabaseCell column={titleColumn} value={row.cells[titleColumn.id] ?? ''} revision={row.revision} compact={card} onSave={(value, expectedRevision) => saveCell(row, titleColumn.id, value, expectedRevision)} />
  ) : <span>Untitled</span>;

  const isDefaultUntitled = (raw: string): boolean => {
    const trimmed = raw.trim();
    return !trimmed || trimmed === 'Untitled';
  };
  const startInlineRowEdit = (row: DatabaseRowRecord): void => {
    const raw = String(titleColumn ? row.cells[titleColumn.id] ?? '' : '');
    setInlineCardDraft(isDefaultUntitled(raw) ? '' : raw);
    setEditingCardRowId(row.id);
  };
  const commitInlineRowEdit = (row: DatabaseRowRecord, nextDraft: string): void => {
    setEditingCardRowId(null);
    if (!titleColumn) return;
    const current = String(row.cells[titleColumn.id] ?? '');
    const resolved = nextDraft.trim() || 'Untitled';
    if (resolved !== current) void saveCell(row, titleColumn.id, resolved, row.revision);
  };
  const formatFeedTime = (timestamp: number): string => {
    const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
    if (diffSec < 60) return 'Edited just now';
    if (diffSec < 3600) return `Edited ${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `Edited ${Math.floor(diffSec / 3600)}h ago`;
    return new Date(timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  /** Shared Board/Gallery/List/Feed hover pill and context menu. */
  const cardActions = (
    row: DatabaseRowRecord,
    options?: { isEditing?: boolean; onStartEdit?: () => void; hideEdit?: boolean },
  ): React.ReactElement => {
    const title = String(row.cells[titleColumn?.id ?? 'title'] ?? 'row');
    const isEditingHere = Boolean(options?.isEditing);
    const isMenuHere = cardMenuRowId === row.id;
    return (
      <div className={`board-card-actions${isEditingHere ? ' is-editing' : ''}${options?.hideEdit ? ' is-single' : ''}`} onPointerDown={(event) => event.stopPropagation()}>
        {!options?.hideEdit && (
          isEditingHere ? (
            <WorkspaceTooltip label="Open in side peek" side="top">
              <button
                type="button"
                className="row-action board-card-edit"
                aria-label="Open in side peek"
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => { event.stopPropagation(); setEditingCardRowId(null); openRow(row); }}
              ><PanelRightOpen size={13} /></button>
            </WorkspaceTooltip>
          ) : (
            <WorkspaceTooltip label="Edit" side="top">
              <button
                type="button"
                className="row-action board-card-edit"
                aria-label="Edit card title"
                onClick={(event) => {
                  event.stopPropagation();
                  if (options?.onStartEdit) options.onStartEdit();
                  else startInlineRowEdit(row);
                }}
              ><Pencil size={13} /></button>
            </WorkspaceTooltip>
          )
        )}
        <WorkspaceTooltip label="Rename, delete, move to and more..." side="top" disabled={isMenuHere}>
          <button
            type="button"
            className="row-action board-card-more"
            aria-label={`More actions for ${title}`}
            aria-expanded={isMenuHere}
            onMouseDown={isEditingHere ? (event) => event.preventDefault() : undefined}
            onClick={(event) => {
              event.stopPropagation();
              setCardMenuAnchor(event.currentTarget);
              setCardMenuRowId((current) => current === row.id ? null : row.id);
            }}
          ><MoreHorizontal size={13} /></button>
        </WorkspaceTooltip>
        {isMenuHere && cardMenuAnchor && (
          <WorkspacePopover
            open
            onOpenChange={(open) => { if (!open) setCardMenuRowId(null); }}
            anchor={cardMenuAnchor}
            className="database-popover board-card-menu"
            role="menu"
            ariaLabel="Card actions"
            side="bottom"
            mobileSheet
            align="end"
          >
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); openRow(row); }}><Maximize2 size={14} />Open page</button>
            {onOpenPeek && row.pageId && (
              <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); onOpenPeek(row.pageId!, 'side', navFor(row), detail?.database.id ?? databaseId); }}><PanelRightOpen size={14} />Open in side peek</button>
            )}
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); startInlineRowEdit(row); }}><Pencil size={14} />Rename</button>
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); void duplicateRow(row); }}><Copy size={14} />Duplicate</button>
            {(() => {
              const targetGroupCol = database.columns.find((column) => column.id === config.groupBy)
                ?? database.columns.find((column) => column.type === 'status' || column.type === 'select');
              if (!targetGroupCol) return null;
              const optionsList = Array.from(new Set([
                ...(targetGroupCol.options ?? []),
                ...(detail?.rows ?? []).map((item) => String(item.cells[targetGroupCol.id] ?? '')).filter(Boolean),
              ]));
              if (optionsList.length === 0) return null;
              return (
                <div className="board-card-move" role="group" aria-label="Move to group">
                  <span>Move to group…</span>
                  {optionsList.map((option) => (
                    <button
                      type="button" role="menuitem" key={option}
                      className={String(row.cells[targetGroupCol.id] ?? '') === option ? 'is-active' : ''}
                      onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); void saveCell(row, targetGroupCol.id, option, row.revision); }}
                    >{option}</button>
                  ))}
                </div>
              );
            })()}
            <button type="button" role="menuitem" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); void navigator.clipboard.writeText(row.pageId ? `#page=${row.pageId}` : `#row=${row.id}`).catch(() => onError('Could not copy the link.')); }}><Link2 size={14} />Copy link</button>
            <button type="button" role="menuitem" className="danger-menu-item" onClick={(event) => { event.stopPropagation(); setCardMenuRowId(null); void removeRow(row.id); }}><Trash2 size={14} />{viewType === 'board' || viewType === 'gallery' ? 'Delete card' : 'Delete'}</button>
          </WorkspacePopover>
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
      const tone = column.type === 'status' || column.type === 'select' || column.type === 'multiSelect' ? statusClass(value, column.optionColors) : '';
      pills.push({ id: column.id, label, tone });
      if (pills.length >= limit) break;
    }
    return pills;
  };

  const resolvedGroupSort = normalizeGroupSort(config.groupSort);
  const resolvedHiddenGroups = normalizeHiddenGroups(config.hiddenGroups);
  const resolvedHideEmptyGroups = config.hideEmptyGroups === true;
  const allGroupsForPanel = groupColumn
    ? applyBoardGroupOptions(buildBoardColumns(rows, groupColumn, config.boardColumns), { sort: resolvedGroupSort, hideEmpty: false })
    : [];
  const tableGroups = (() => {
    if (!config.groupBy || !groupColumn) return [{ key: '', label: '', rows }];
    const base = groupDatabaseRows(rows, groupColumn, config.boardColumns);
    const hiddenSet = new Set(resolvedHiddenGroups);
    const mapped = base.filter((group) => {
      const normalizedKey = group.label === 'No value' && group.key.startsWith('\u0000') ? '' : group.key;
      return !hiddenSet.has(normalizedKey);
    });
    if (resolvedGroupSort === 'asc' || resolvedGroupSort === 'desc') {
      const dir = resolvedGroupSort === 'asc' ? 1 : -1;
      mapped.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }) * dir);
    }
    return mapped;
  })();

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

  // --- Database title menu actions -------------------------------------------
  const closeTitleMenu = (): void => { setTitleMenuOpen(false); setDuplicateMenuOpen(false); setMoveMenuOpen(false); };
  const handleTitleMenuOpen = (next: boolean): void => {
    setTitleMenuOpen(next);
    if (!next) { setDuplicateMenuOpen(false); setMoveMenuOpen(false); return; }
    setDuplicateMenuOpen(false);
    setMoveMenuOpen(false);
    if (detail?.database.pageId) {
      void api.pages.get(detail.database.pageId)
        .then((hostDetail) => setHostPageState({ favorite: hostDetail.page.favorite, locked: hostDetail.page.locked }))
        .catch(() => setHostPageState(null));
    } else {
      setHostPageState(null);
    }
  };
  const runTitleMenuAction = (action: () => Promise<void>): void => {
    closeTitleMenu();
    void action().catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const refreshHostPageState = async (): Promise<void> => {
    if (!detail?.database.pageId) return;
    const hostDetail = await api.pages.get(detail.database.pageId);
    setHostPageState({ favorite: hostDetail.page.favorite, locked: hostDetail.page.locked });
  };
  const toggleHostFavorite = (): void => runTitleMenuAction(async () => {
    if (!detail?.database.pageId) return;
    await api.pages.update(detail.database.pageId, { favorite: !hostPageState?.favorite });
    await refreshHostPageState();
    await onChanged();
  });
  const toggleHostLock = (): void => runTitleMenuAction(async () => {
    if (!detail?.database.pageId) return;
    await api.pages.update(detail.database.pageId, { locked: !hostPageState?.locked });
    await refreshHostPageState();
    await onChanged();
  });
  const turnDatabaseIntoPage = (): void => runTitleMenuAction(async () => {
    if (!detail) return;
    const created = await api.pages.create({ title: detail.database.name || 'Untitled database', parentId: null });
    const page = created.page ?? created;
    await api.databases.update(detail.database.id, { pageId: page.id });
    await onChanged();
    onOpenPage?.(page.id);
  });
  const duplicateDatabase = (withRows: boolean): void => runTitleMenuAction(async () => {
    if (!detail) return;
    await api.databases.create({
      name: `${detail.database.name || 'Untitled database'} (copy)`,
      description: detail.database.description,
      icon: detail.database.icon,
      columns: detail.database.columns,
      viewType: detail.database.viewType,
      viewConfig: detail.database.viewConfig,
      rows: withRows ? detail.rows.map((row) => row.cells) : [],
    });
    await onChanged();
  });
  const moveHostPageTo = (parentId: string | null): void => {
    const sourcePageId = detail?.database.pageId;
    if (!sourcePageId) return;
    if (onRequireUnlockPage?.(sourcePageId, () => moveHostPageTo(parentId), 'Enter the section password before moving this database.')) {
      setMoveMenuOpen(false);
      return;
    }
    if (parentId && onRequireUnlockPage?.(parentId, () => moveHostPageTo(parentId), 'Enter the section password before moving items into this page.')) {
      setMoveMenuOpen(false);
      return;
    }
    runTitleMenuAction(async () => {
      await api.pages.move(sourcePageId, parentId, null);
      await onChanged();
    });
  };
  const trashDatabase = (): void => runTitleMenuAction(async () => {
    if (!detail) return;
    await api.databases.delete(detail.database.id);
    await onChanged();
  });
  const copyDatabaseLink = (): void => {
    closeTitleMenu();
    const target = detail?.database.pageId ? `#page=${detail.database.pageId}` : `#database=${databaseId}`;
    void navigator.clipboard.writeText(`${window.location.href.split('#')[0]}${target}`).catch(() => undefined);
  };
  const saveTitleFromPopover = async (nextName: string): Promise<void> => {
    if (!detail) return;
    const next = nextName.trim() || 'Untitled database';
    if (next === detail.database.name) return;
    try {
      const updated = await api.databases.update(detail.database.id, { name: next, expectedUpdatedAt: detail.database.updatedAt });
      setDetail((current) => current ? { ...current, database: updated } : current);
      await onChanged();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };
  const startTitleRename = (): void => {
    closeTitleMenu();
    if (config.hideTitle) updateConfig({ hideTitle: false });
    setRenamePopoverOpen(true);
  };
  const mergeCsvFile = async (file: File): Promise<void> => {
    if (!detail) return;
    try {
      const parsed = parseCsvRows(await file.text());
      if (parsed.length === 0) { onError('That CSV file has no rows to merge.'); return; }
      const { columnByIndex, dataRows } = resolveCsvMergePlan(parsed, detail.database.columns);
      for (const values of dataRows) {
        await api.databaseRows.add(detail.database.id, csvRowToCells(values, columnByIndex));
      }
      await load(true);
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
          onScroll={(event) => { if (event.currentTarget.scrollTop !== 0) event.currentTarget.scrollTop = 0; }}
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
  const activeViewForMenu = views.find((view) => view.id === activeViewId);
  const viewTypeLabels: Record<string, string> = { table: 'Table', board: 'Board', gallery: 'Gallery', list: 'List', calendar: 'Calendar', timeline: 'Timeline', feed: 'Feed' };
  const activeViewLabel = activeViewForMenu?.name || viewTypeLabels[activeViewForMenu?.type ?? database.viewType] || 'Table';
  const titleMenuFromGutter = titleMenuAnchorEl === gutterGripRef.current;
  const isCompactTitleMenu = embedded && !titleMenuFromGutter;
  const titleMenuSide = (() => {
    if (!titleMenuFromGutter || !titleMenuAnchorEl) return 'bottom' as const;
    const rect = titleMenuAnchorEl.getBoundingClientRect();
    const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
    if (isRtl) return window.innerWidth - rect.right >= 265 ? 'right' as const : 'left' as const;
    return rect.left >= 260 ? 'left' as const : 'right' as const;
  })();
  const openIconPickerFromTitleMenu = (): void => {
    pendingMoveRef.current = true;
    closeTitleMenu();
    window.requestAnimationFrame(() => setIconMenuOpen(true));
  };
  const titleMenu = (
    <div className="database-title-menu-wrap">
      <button
        ref={titleMenuButtonRef}
        type="button"
        className="database-title-menu-button"
        aria-label="Database title menu"
        aria-expanded={titleMenuOpen && titleMenuAnchorEl !== gutterGripRef.current}
        onClick={(event) => {
          const anchor = event.currentTarget;
          if (titleMenuOpen && titleMenuAnchorEl === anchor) handleTitleMenuOpen(false);
          else { setTitleMenuAnchorEl(anchor); handleTitleMenuOpen(true); }
        }}
      ><MoreHorizontal size={16} /></button>
      <WorkspacePopover
        open={titleMenuOpen}
        onOpenChange={handleTitleMenuOpen}
        className={`ws-block-menu database-popover database-title-menu${isCompactTitleMenu ? ' is-compact-title-menu' : ''}`}
        role="menu"
        ariaLabel="Database title menu"
        anchor={titleMenuAnchorEl ?? titleMenuButtonRef.current ?? undefined}
        side={titleMenuSide}
        align="start"
        sideOffset={6}
        mobileSheet
        onMouseMove={isCompactTitleMenu ? undefined : titleFlyoutIntent.onMenuMouseMove}
        onMouseLeave={isCompactTitleMenu ? undefined : titleFlyoutIntent.onMenuMouseLeave}
        onCloseAutoFocus={(event) => {
          if (pendingMoveRef.current) {
            event.preventDefault();
            pendingMoveRef.current = false;
          }
        }}
        onPointerDownOutside={(event) => {
          const target = event.target as HTMLElement | null;
          if (target?.closest('.database-title-flyout')) event.preventDefault();
        }}
        onFocusOutside={(event) => { if (duplicateMenuOpen) event.preventDefault(); }}
      >
        {isCompactTitleMenu ? (
          <>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); if (onOpenDatabase) onOpenDatabase(database.id); else if (database.pageId && onOpenPage) onOpenPage(database.pageId); }}><span className="ws-block-menu-glyph"><ArrowUpRight size={14} /></span><span>View database</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={startTitleRename}><span className="ws-block-menu-glyph"><Pencil size={14} /></span><span>Edit title</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={openIconPickerFromTitleMenu}><span className="ws-block-menu-glyph"><Smile size={14} /></span><span>Edit icon</span></button>
            <div className="prop-menu-divider" />
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); void updateConfig({ hideTitle: !config.hideTitle }); }}><span className="ws-block-menu-glyph">{config.hideTitle ? <Eye size={14} /> : <EyeOff size={14} />}</span><span>{config.hideTitle ? 'Show title' : 'Hide title'}</span></button>
          </>
        ) : (
          <>
            <div className="ws-block-menu-type database-title-menu-type">Database · {activeViewLabel}</div>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={turnDatabaseIntoPage}><span className="ws-block-menu-glyph"><FileText size={14} /></span><span>Turn into page</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={openIconPickerFromTitleMenu}><span className="ws-block-menu-glyph"><Smile size={14} /></span><span>Edit icon</span></button>
            {database.pageId && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={toggleHostFavorite}><span className="ws-block-menu-glyph"><Star size={14} /></span><span>{hostPageState?.favorite ? 'Remove from Favorites' : 'Add to Favorites'}</span></button>}
            {database.pageId && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={toggleHostLock}><span className="ws-block-menu-glyph">{hostPageState?.locked ? <LockOpen size={14} /> : <Lock size={14} />}</span><span>{hostPageState?.locked ? 'Unlock' : 'Lock'}</span></button>}
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={startTitleRename}><span className="ws-block-menu-glyph"><Pencil size={14} /></span><span>Rename</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); csvMergeInputRef.current?.click(); }}><span className="ws-block-menu-glyph"><Upload size={14} /></span><span>Merge with CSV</span></button>
            <div className="prop-menu-divider" />
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); if (onOpenDatabase) onOpenDatabase(database.id); else if (database.pageId && onOpenPage) onOpenPage(database.pageId); }}><span className="ws-block-menu-glyph"><Maximize2 size={14} /></span><span>View database</span></button>
            {database.pageId && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); if (onOpenPage) onOpenPage(database.pageId!); }}><span className="ws-block-menu-glyph"><FileText size={14} /></span><span>Open as page</span></button>}
            {onOpenDatabase && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); onOpenDatabase(database.id); }}><span className="ws-block-menu-glyph"><Plus size={14} /></span><span>Open in new tab</span></button>}
            {database.pageId && onOpenPeek && <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); onOpenPeek(database.pageId!, 'side'); }}><span className="ws-block-menu-glyph"><PanelRightOpen size={14} /></span><span>Open in side peek</span></button>}
            <div className="prop-menu-divider" />
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={copyDatabaseLink}><span className="ws-block-menu-glyph"><Link2 size={14} /></span><span>Copy link</span></button>
            <button
              ref={duplicateMenuButtonRef}
              type="button"
              role="menuitem"
              className="ws-block-menu-item"
              data-submenu-trigger="duplicate"
              aria-expanded={duplicateMenuOpen}
              onMouseEnter={isMobile ? undefined : (event) => titleFlyoutIntent.handleTriggerEnter('duplicate', event)}
              onClick={(event) => {
                if (isMobile) {
                  setMoveMenuOpen(false);
                  setDuplicateMenuOpen((open) => !open);
                } else {
                  titleFlyoutIntent.openImmediately('duplicate', event.currentTarget);
                }
              }}
            >
              <span className="ws-block-menu-glyph"><Copy size={14} /></span><span>Duplicate</span>{isMobile && duplicateMenuOpen ? <ChevronDown size={13} className="menu-chevron" /> : <ChevronRight size={13} className="menu-chevron" />}
            </button>
            {isMobile && duplicateMenuOpen && (
              <div className="database-title-inline-submenu" role="group" aria-label="Duplicate database">
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => duplicateDatabase(true)}><span className="ws-block-menu-glyph"><Copy size={14} /></span><span>Duplicate with rows</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => duplicateDatabase(false)}><span className="ws-block-menu-glyph"><Copy size={14} /></span><span>Duplicate structure only</span></button>
              </div>
            )}
            {database.pageId && (
              <button
                type="button"
                role="menuitem"
                className="ws-block-menu-item"
                onClick={openMoveDialog}
              >
                <span className="ws-block-menu-glyph"><CornerDownRight size={14} /></span><span>Move to</span>
              </button>
            )}
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={startTitleRename}><span className="ws-block-menu-glyph"><FileText size={14} /></span><span>Edit title</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item danger-menu-item is-danger" onClick={() => { closeTitleMenu(); setTrashConfirmOpen(true); }}><span className="ws-block-menu-glyph"><Trash2 size={14} /></span><span>Delete</span></button>
            <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { closeTitleMenu(); void updateConfig({ hideTitle: !config.hideTitle }); }}><span className="ws-block-menu-glyph"><Columns3 size={14} /></span><span>{config.hideTitle ? 'Show title' : 'Hide title'}</span></button>
            <div className="ws-block-menu-footer database-title-menu-footer">
              <span className="ws-block-menu-footer-label">Last edited</span>
              <span className="ws-block-menu-footer-meta">{profileName || 'Local user'} · {new Date(database.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          </>
        )}
      </WorkspacePopover>
      {!isMobile && (
        <WorkspacePopover
          open={duplicateMenuOpen}
          onOpenChange={(next) => setDuplicateMenuOpen(next)}
          contentRef={duplicateFlyoutRef}
          className="ws-block-flyout database-popover database-title-flyout"
          role="menu"
          ariaLabel="Duplicate database"
          anchor={duplicateMenuButtonRef.current ?? undefined}
          side="right"
          align="start"
          onMouseEnter={titleFlyoutIntent.onSubmenuMouseEnter}
          onMouseLeave={titleFlyoutIntent.onSubmenuMouseLeave}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onFocusOutside={(event) => event.preventDefault()}
        >
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => duplicateDatabase(true)}><span className="ws-block-menu-glyph"><Copy size={14} /></span><span>Duplicate with rows</span></button>
          <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => duplicateDatabase(false)}><span className="ws-block-menu-glyph"><Copy size={14} /></span><span>Duplicate structure only</span></button>
        </WorkspacePopover>
      )}
      <WorkspaceMoveToPopover
        open={moveMenuOpen}
        onOpenChange={(next) => setMoveMenuOpen(next)}
        anchor={titleBlockRef.current ?? titleMenuButtonRef.current ?? undefined}
        side="bottom"
        align="start"
        ariaLabel="Move database page to"
        pages={moveTargets}
        excludeIds={database.pageId ? new Set([database.pageId]) : undefined}
        allowRoot
        isPageLocked={isPageLocked}
        onRequireUnlockPage={onRequireUnlockPage}
        placeholder="Move page to..."
        onSelect={(targetId) => moveHostPageTo(targetId)}
      />
      <WorkspaceRenamePopover
        open={renamePopoverOpen}
        onOpenChange={setRenamePopoverOpen}
        anchor={titleBlockRef.current ?? titleMenuButtonRef.current ?? undefined}
        value={database.name}
        icon={database.icon || 'table-2'}
        placeholder="Untitled database"
        ariaLabel="Rename database"
        onCommit={(nextName) => void saveTitleFromPopover(nextName)}
        onSelectIcon={(icon) => void saveDatabaseIcon(icon)}
        onRemoveIcon={() => void saveDatabaseIcon('')}
        onError={onError}
      />
      <input
        ref={csvMergeInputRef}
        type="file"
        accept=".csv,text/csv"
        aria-label="Merge CSV file"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void mergeCsvFile(file);
        }}
      />
      <WorkspaceAlertDialog
        open={trashConfirmOpen}
        onOpenChange={setTrashConfirmOpen}
        title={`Delete ${database.name || 'Untitled database'}?`}
        confirmLabel="Delete"
        confirmClassName="confirm-dialog-confirm is-danger"
        onConfirm={() => { setTrashConfirmOpen(false); trashDatabase(); }}
      >
        <p className="confirm-dialog-text">The database and its rows will be permanently deleted.</p>
      </WorkspaceAlertDialog>
      {iconMenuOpen && (
        <IconPicker
          ariaLabel="Choose database icon"
          value={database.icon || ''}
          anchor={titleMenuAnchorEl ?? titleMenuButtonRef.current ?? undefined}
          onSelect={(icon) => void saveDatabaseIcon(icon)}
          onRemove={() => void saveDatabaseIcon('')}
          onClose={() => setIconMenuOpen(false)}
          onError={onError}
        />
      )}
    </div>
  );

  return (
    <section
      className={`database-view ${embedded ? 'is-embedded' : ''} ${(titleMenuOpen && !isCompactTitleMenu) || moveMenuOpen ? 'is-menu-selected' : ''} ${pageDropActive ? 'is-page-drop-target' : ''} ${layoutConfig?.mode === 'pinned' ? 'properties-pinned' : ''}${config.wrapContent ? ' wrap-content' : ''}`}
      aria-label={database.name}
      onDragOverCapture={(event) => {
        if (!hasPageDrag(event)) return;
        // Let Board columns handle column-specific status assignment in their own capture handler.
        if ((event.target as HTMLElement | null)?.closest('.board-column')) return;
        const payload = readPageDrag(event);
        if (payload?.pageId === database.pageId) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        if (!pageDropActive) setPageDropActive(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setPageDropActive(false);
      }}
      onDropCapture={(event) => {
        if (!hasPageDrag(event)) return;
        if ((event.target as HTMLElement | null)?.closest('.board-column')) return;
        const payload = readPageDrag(event);
        setPageDropActive(false);
        if (!payload || payload.pageId === database.pageId) return;
        event.preventDefault();
        event.stopPropagation();
        endPageDrag();
        void attachDroppedPage(payload);
      }}
    >
      {embedded ? (
        <div className="database-embedded-title">
          <div className="database-embedded-gutter">
            <WorkspaceTooltip label="Click to add below" side="bottom">
              <button
                type="button"
                className="database-embedded-gutter-button"
                aria-label="Add block below database"
                onClick={() => { void onAddBlockBelow?.(); }}
              ><Plus size={16} /></button>
            </WorkspaceTooltip>
            <WorkspaceTooltip label="Drag to move, click to open menu" side="bottom" disabled={titleMenuOpen}>
              <button
                ref={gutterGripRef}
                type="button"
                className="database-embedded-gutter-button database-embedded-grip"
                aria-label="Database block actions"
                aria-expanded={titleMenuOpen && titleMenuAnchorEl === gutterGripRef.current}
                onClick={(event) => {
                  const anchor = event.currentTarget;
                  if (titleMenuOpen && titleMenuAnchorEl === anchor) handleTitleMenuOpen(false);
                  else { setTitleMenuAnchorEl(anchor); handleTitleMenuOpen(true); }
                }}
              ><span className="database-embedded-grip-icon" aria-hidden="true" /></button>
            </WorkspaceTooltip>
          </div>
          <div ref={titleBlockRef} className="database-title-block database-embedded-title-block">
            {!config.hideTitle && database.icon && database.icon !== 'table-2' && (
              <button type="button" className="database-embedded-icon-btn" aria-label="Change database icon" onClick={(event) => { setTitleMenuAnchorEl(event.currentTarget); setIconMenuOpen(true); }}>
                <PageIcon name={database.icon} size={20} />
              </button>
            )}
            {titleField(true)}
          </div>
          {titleMenu}
        </div>
      ) : (
        <header className="database-header">
          <div className="database-title-icon"><PageIcon name={database.icon} size={34} /></div>
          <div ref={titleBlockRef} className="database-title-block">
            {titleField(false)}
            {database.description && <p dir="auto">{database.description}</p>}
          </div>
          {titleMenu}
        </header>
      )}

      <div className="database-toolbar">
        <div className="view-tabs">
          <div ref={viewTabsRef} className="view-tabs-scroll" role="tablist" aria-label="Database views">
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
            <WorkspacePopover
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
            </WorkspacePopover>
          </div>
          {viewMenuFor && (() => {
            const view = views.find((item) => item.id === viewMenuFor);
            if (!view) return null;
            const types: DatabaseViewType[] = ['table', 'board', 'gallery', 'list', 'calendar', 'timeline', 'feed'];
            return (
              <WorkspacePopover
                open
                onOpenChange={(open) => { if (!open) { setViewMenuFor(null); setViewDisplayOpen(false); } }}
                anchor={viewMenuAnchor ?? undefined}
                className="database-popover view-tab-menu"
                role="menu"
                ariaLabel={`${view.name} view actions`}
                side="bottom"
                align="start"
                onMouseMove={viewDisplayIntent.onMenuMouseMove}
                onMouseLeave={viewDisplayIntent.onMenuMouseLeave}
              >
                <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); setViewNameDraft(view.name); setViewRenameId(view.id); }}><FileText size={14} />Rename</button>
                <button type="button" role="menuitem" data-submenu-trigger="display" aria-haspopup="menu" aria-expanded={viewDisplayOpen} onMouseEnter={(event) => viewDisplayIntent.handleTriggerEnter('display', event)} onClick={(event) => viewDisplayIntent.openImmediately('display', event.currentTarget)}><Columns3 size={14} />Display as<ChevronRight size={13} className="view-tab-menu-chevron" /></button>
                {viewDisplayOpen && (
                  <div ref={viewDisplaySubmenuRef} className="view-tab-submenu" role="menu" aria-label="Display as" onMouseEnter={viewDisplayIntent.onSubmenuMouseEnter} onMouseLeave={viewDisplayIntent.onSubmenuMouseLeave}>
                    {types.map((type) => (
                      <button key={type} type="button" role="menuitemradio" aria-checked={view.type === type} className={view.type === type ? 'is-selected' : ''} onClick={() => void updateView(view.id, { type })}>
                        {VIEW_ICONS[type]}<span>{type === 'table' ? 'Table' : type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : 'Feed'}</span>{view.type === type && <Check size={12} />}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); void switchView(view.id).then(() => openViewSettings('main')); }}><SlidersHorizontal size={14} />Edit view</button>
                <button type="button" role="menuitem" onClick={() => void updateView(view.id, { locked: !view.locked })}><Lock size={14} />{view.locked ? 'Unlock view' : 'Lock view'}</button>
                <button type="button" role="menuitem" onClick={() => void duplicateView(view.id)}><Copy size={14} />Duplicate view</button>
                <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); void navigator.clipboard.writeText(`#db=${databaseId}&view=${view.id}`).catch(() => onError('Could not copy the view link.')); }}><Link2 size={14} />Copy link to view</button>
                {database.pageId && onOpenPage && <button type="button" role="menuitem" onClick={() => { setViewMenuFor(null); onOpenPage(database.pageId!); }}><Maximize2 size={14} />Open as full page</button>}
                <button type="button" role="menuitem" className="danger-menu-item" disabled={views.length <= 1} onClick={() => void deleteView(view.id)}><Trash2 size={14} />Delete view</button>
              </WorkspacePopover>
            );
          })()}
        </div>
        <div className={`database-actions${toolbarMinimized ? ' is-minimized' : ''}`}>
          {toolbarMinimized ? (
            <>
              <WorkspaceTooltip label="Expand" side="top">
                <button
                  type="button"
                  className="icon-button small database-minimize-btn is-minimized"
                  onClick={toggleToolbarMinimized}
                  aria-label="Expand toolbar"
                  aria-expanded={false}
                >
                  <ChevronsLeft size={15} />
                </button>
              </WorkspaceTooltip>
              <button
                ref={colorButtonRef}
                type="button"
                className={`icon-button small ${conditionalColors.length > 0 ? 'is-active' : ''}`}
                onClick={() => { if (colorOpen) setToolbarPopover(null); else openViewSettings('main'); }}
                title="View settings"
                aria-label="View settings"
                aria-expanded={colorOpen}
              >
                <SlidersHorizontal size={15} />
              </button>
            </>
          ) : (
            <>
              {searchOpen && (
                <div className="database-search"><Search size={13} /><input autoFocus={shouldAutoFocusInput()} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setToolbarPopover(null); } }} placeholder="Search rows" aria-label="Search rows" /><button type="button" onClick={() => { setToolbarPopover(null); setQuery(''); }} aria-label="Close search"><X size={13} /></button></div>
              )}
              <WorkspaceTooltip label="Minimize" side="top">
                <button
                  type="button"
                  className="icon-button small database-minimize-btn"
                  onClick={toggleToolbarMinimized}
                  aria-label="Minimize toolbar"
                  aria-expanded={true}
                >
                  <ChevronsRight size={15} />
                </button>
              </WorkspaceTooltip>
              <button ref={filterButtonRef} type="button" className={`icon-button small ${hideCompleted || activeViewFilters.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'filter' ? null : 'filter')} title="Filter" aria-label="Filter rows" aria-expanded={filterOpen}><Filter size={15} /></button>
              <button ref={sortButtonRef} type="button" className={`icon-button small ${(activeView?.sorts?.length ?? 0) > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'sort' ? null : 'sort')} title="Sort rows" aria-label="Sort rows" aria-expanded={sortOpen}><ArrowDownUp size={15} /></button>
              <button ref={groupButtonRef} type="button" className={`icon-button small ${config.groupBy ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'group' ? null : 'group')} title="Group rows" aria-label="Group rows" aria-expanded={groupOpen}><Columns3 size={15} /></button>
              <button type="button" className={`icon-button small ${searchOpen || query ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'search' ? null : 'search')} title="Search" aria-label="Search rows" aria-expanded={searchOpen}><Search size={15} /></button>
              {!isMobile && embedded && (onOpenDatabase || (database.pageId && onOpenPage)) && (
                <button
                  type="button"
                  className="icon-button small database-expand-full-btn"
                  onClick={() => {
                    if (database.pageId && onOpenPage) onOpenPage(database.pageId);
                    else onOpenDatabase?.(database.id);
                  }}
                  title="Open as full page"
                  aria-label="Open database as full page"
                >
                  <Maximize2 size={14} />
                </button>
              )}
              <button ref={colorButtonRef} type="button" className={`icon-button small ${conditionalColors.length > 0 ? 'is-active' : ''}`} onClick={() => { if (colorOpen) setToolbarPopover(null); else openViewSettings('main'); }} title="View settings" aria-label="View settings" aria-expanded={colorOpen}><SlidersHorizontal size={15} /></button>
              <button ref={moreButtonRef} type="button" className="icon-button small database-more" title="More" aria-label="More database actions" onClick={() => setToolbarPopover((current) => current === 'more' ? null : 'more')}><MoreHorizontal size={16} /></button>
              <div className="new-button-group">
                <button type="button" className="new-button" onClick={() => void addRow(...newRowAssignment())}><Plus size={14} /><span>New</span></button>
                <button ref={newCaretRef} type="button" className="new-button-caret" onClick={() => setNewMenuOpen((open) => !open)} aria-label="New page options" title="New page options" aria-haspopup="menu" aria-expanded={newMenuOpen}><ChevronDown size={13} /></button>
                <WorkspacePopover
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
                            <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { updateConfig({ template: undefined }); setNewMenuOpen(false); }}><X size={14} />Delete template</button>
                          </>
                        )}
                      </>
                    )}
                </WorkspacePopover>
              </div>
            </>
          )}
          <WorkspacePopover
            open={moreOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'more' : null)}
            anchor={moreButtonRef.current ?? undefined}
            className="database-popover more-popover"
            side="bottom"
            align="end"
            mobileSheet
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
                      <button type="button" className="danger-menu-item" onClick={() => { updateConfig({ template: undefined }); setToolbarPopover(null); }}><X size={14} />Delete row template</button>
                    </>
                  )}
                </>
              )}
          </WorkspacePopover>

          <WorkspacePopover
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
                    <WorkspaceSelect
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
                    </WorkspaceSelect>
                  </label>
                  <label className="popover-field">
                    <span>Filter options</span>
                    <WorkspaceSelect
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
                    </WorkspaceSelect>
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
          </WorkspacePopover>

          <WorkspacePopover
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
          </WorkspacePopover>
          <WorkspacePopover
            open={colorOpen}
            onOpenChange={(open) => { setToolbarPopover(open ? 'color' : null); if (!open) setViewSettingsAnchor(null); }}
            anchor={viewSettingsAnchor ?? colorButtonRef.current ?? undefined}
            className="database-popover color-popover view-settings-popover"
            role="dialog"
            ariaLabel="View settings"
            side="bottom"
            mobileSheet
            align="end"
            onOpenAutoFocus={(event) => { event.preventDefault(); }}
          >
            <ViewSettingsPanel
              view={activeView ?? { id: activeViewId, name: 'Table', type: viewType, config: {} }}
              database={database}
              hiddenColumnIds={hiddenColumnIds}
              orderedColumns={tableColumns}
              conditionalColors={conditionalColors}
              feedVisibleColumns={feedVisibleColumns}
              initialPanel={viewSettingsPanel}
              onClose={() => setToolbarPopover(null)}
              onRenameView={(name) => { if (activeView) void updateView(activeView.id, { name }); }}
              onUpdateView={(patch) => { if (activeView) void updateView(activeView.id, patch); }}
              onUpdateConfig={updateConfig}
              onUpdateConditionalColors={updateConditionalColors}
              onAddConditionalColor={addConditionalColor}
              onToggleHiddenColumn={toggleHiddenColumn}
              onHideAllColumns={() => setHiddenColumns(database.columns.filter((column) => column.id !== titleColumn?.id).map((column) => column.id))}
              onShowAllColumns={() => setHiddenColumns([])}
              onReorderColumns={(activeId, overId) => { void mutateColumns((columns) => reorderDatabaseColumns(columns, activeId, overId)); }}
            />
          </WorkspacePopover>
          <WorkspacePopover
            open={filterOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'filter' : null)}
            anchor={filterButtonRef.current ?? undefined}
            className="database-popover filter-popover"
            side="bottom"
            align="end"
            mobileSheet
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
          </WorkspacePopover>
          <WorkspacePopover
            open={sortOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'sort' : null)}
            anchor={sortButtonRef.current ?? undefined}
            className="database-popover sort-popover"
            side="bottom"
            align="end"
            mobileSheet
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
                  <WorkspaceSelect aria-label="Sort property" value={sort.columnId} onChange={(event) => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, columnId: event.target.value } : item))}>
                    {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                  </WorkspaceSelect>
                  <button type="button" onClick={() => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, direction: item.direction === 'asc' ? 'desc' : 'asc' } : item))}>{sort.direction === 'asc' ? 'Ascending' : 'Descending'}</button>
                  <button type="button" className="filter-remove" aria-label="Remove sort" onClick={() => updateSorts(activeSorts.filter((item) => item.id !== sort.id))}><X size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => updateSorts([...activeSorts, { id: `sort-${crypto.randomUUID()}`, columnId: titleColumn?.id ?? database.columns[0]?.id ?? 'title', direction: 'asc' }])}><Plus size={14} />Add sort</button>
                </>
              )}
          </WorkspacePopover>
          <WorkspacePopover
            open={groupOpen}
            onOpenChange={(open) => setToolbarPopover(open ? 'group' : null)}
            anchor={groupButtonRef.current ?? undefined}
            className="database-popover group-popover"
            role="dialog"
            ariaLabel="Group"
            side="bottom"
            align="end"
            mobileSheet
            onOpenAutoFocus={(event) => event.preventDefault()}
          >
            <DatabaseGroupPanel
              columns={database.columns}
              groupColumn={groupColumn}
              groupBy={config.groupBy}
              groupSort={resolvedGroupSort}
              hideEmptyGroups={resolvedHideEmptyGroups}
              colorColumns={config.colorColumns !== false}
              isBoardView={viewType === 'board'}
              groups={allGroupsForPanel}
              hiddenGroups={resolvedHiddenGroups}
              columnColors={config.columnColors}
              onSelectGroupBy={(columnId) => {
                const column = database.columns.find((item) => item.id === columnId);
                updateConfig({
                  groupBy: columnId || undefined,
                  boardColumns: column?.options ?? [],
                  hiddenGroups: undefined,
                });
              }}
              onChangeGroupSort={(nextSort) => updateConfig({ groupSort: nextSort === 'manual' ? undefined : nextSort })}
              onToggleHideEmpty={(next) => updateConfig({ hideEmptyGroups: next || undefined })}
              onToggleColorColumns={(next) => updateConfig({ colorColumns: next })}
              onToggleGroupHidden={(groupKey, hide) => {
                const next = new Set(resolvedHiddenGroups);
                if (hide) next.add(groupKey);
                else next.delete(groupKey);
                updateConfig({ hiddenGroups: next.size > 0 ? [...next] : undefined });
              }}
              onHideAllGroups={() => updateConfig({ hiddenGroups: allGroupsForPanel.map((group) => group.key) })}
              onShowAllGroups={() => updateConfig({ hiddenGroups: undefined })}
              onReorderGroups={(nextOrder) => updateConfig({ boardColumns: nextOrder, groupSort: undefined })}
              onRemoveGrouping={() => updateConfig({ groupBy: undefined, boardColumns: [], hiddenGroups: undefined, hideEmptyGroups: undefined, groupSort: undefined })}
              onClose={() => setToolbarPopover(null)}
            />
          </WorkspacePopover>
        </div>
      </div>

      {viewType === 'board' && (
        <DatabaseBoardView
          rows={rows}
          groupColumn={groupColumn}
          optionOrder={config.boardColumns}
          groupSort={resolvedGroupSort}
          hideEmptyGroups={resolvedHideEmptyGroups}
          viewType={viewType}
          titleColumn={titleColumn}
          subitems={subitems}
          childrenByParentRows={childrenByParentRows}
          conditionalRowColors={conditionalRowColors}
          cardActions={cardActions}
          cardPropertyPills={cardPropertyPills}
          openRow={openRow}
          activePeekPageId={activePeekPageId}
          onCardContextMenu={(row, element) => { setCardMenuAnchor(element); setCardMenuRowId(row.id); }}
          onAddRow={addRow}
          onRenameRow={(row, nextTitle) => titleColumn ? saveCell(row, titleColumn.id, nextTitle, row.revision) : Promise.resolve(false)}
          onMoveRow={(row, columnId, value) => saveCell(row, columnId, value, row.revision)}
          onReorderCards={(nextOrder) => updateConfig({ cardOrder: nextOrder })}
          editingRowId={editingCardRowId}
          onEditingRowIdChange={setEditingCardRowId}
          columnColors={config.columnColors}
          colorColumns={config.colorColumns !== false}
          hiddenGroups={config.hiddenGroups}
          hideBoardCount={config.hideBoardCount === true}
          showPageIcon={config.showPageIcon !== false}
          cardPreview={config.cardPreview}
          cardSize={config.cardSize}
          onUpdateConfig={updateConfig}
          onEditGroups={() => setToolbarPopover('group')}
          onCreateGroup={(value) => createBoardGroup(value)}
          onDeleteGroup={(key) => deleteBoardGroup(key)}
          onDropPage={(payload, extraCells) => {
            setPageDropActive(false);
            void attachDroppedPage(payload, extraCells);
          }}
        />
      )}

      {viewType === 'gallery' && (
        <div className="gallery-groups-wrap">
          {tableGroups.map((group) => (
            <div key={group.key || '__all'} className="gallery-group-section">
              {group.label && (
                <div className="db-view-group-header">
                  <strong>{group.label}</strong>
                  <span className="db-view-group-count">{group.rows.length}</span>
                </div>
              )}
              <div className={`gallery-view${config.cardSize ? ` gallery-size-${config.cardSize}` : ''}${config.cardPreview === 'none' ? ' no-preview' : ''}`}>
                {group.rows.map((row) => {
                  const pillTypes = new Set(['status', 'select', 'multiSelect']);
                  const showPreview = config.cardPreview !== 'none';
                  const coverPreview = showPreview && config.cardPreview !== 'content' && Boolean(row.cover);
                  const previewLines = row.pageId ? galleryPreviews[row.pageId] ?? [] : [];
                  const isPeekActive = Boolean(activePeekPageId && row.pageId === activePeekPageId);
                  const rawTitle = titleColumn ? String(row.cells[titleColumn.id] ?? '') : '';
                  const isPlaceholder = isDefaultUntitled(rawTitle);
                  const isEditingCard = editingCardRowId === row.id;
                  return (
                    <article
                      className={`gallery-card${isPeekActive ? ' is-peek-active' : ''}${isEditingCard ? ' is-editing' : ''}`}
                      data-row-id={row.id}
                      key={row.id}
                      onClick={(event) => {
                        if (isEditingCard) return;
                        if ((event.target as HTMLElement).closest('input, select, button')) return;
                        if (row.pageId) openRow(row);
                      }}
                      onContextMenu={(event) => { event.preventDefault(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId(row.id); }}
                    >
                      {showPreview && (
                        <div className="gallery-preview">
                          {coverPreview ? (
                            <AssetImage reference={row.cover!} alt="" loading="lazy" />
                          ) : (
                            <div className="gallery-preview-content" dir="auto" data-preview-lines={previewLines.length}>
                              {previewLines.length > 0 ? previewLines.map((line, index) => (
                                <div key={`${line.kind}-${index}`} className={`gallery-preview-line is-${line.kind}`}>{line.text}</div>
                              )) : (
                                <div className="gallery-preview-empty" aria-hidden="true" />
                              )}
                            </div>
                          )}
                          {cardActions(row, { isEditing: isEditingCard, onStartEdit: () => startInlineRowEdit(row) })}
                        </div>
                      )}
                      <div className="gallery-card-body">
                        <div className="gallery-card-title">
                          {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={17} />}
                          {isEditingCard ? (
                            <input
                              autoFocus
                              type="text"
                              className="board-card-inline-input"
                              value={inlineCardDraft}
                              placeholder="Type a name..."
                              aria-label="Card title"
                              dir="auto"
                              onClick={(event) => event.stopPropagation()}
                              onChange={(event) => setInlineCardDraft(event.target.value)}
                              onBlur={() => commitInlineRowEdit(row, inlineCardDraft)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') { event.preventDefault(); commitInlineRowEdit(row, inlineCardDraft); }
                                if (event.key === 'Escape') { event.preventDefault(); setEditingCardRowId(null); }
                              }}
                            />
                          ) : (
                            <span className={`gallery-card-title-text${isPlaceholder ? ' is-placeholder' : ''}`} dir="auto">
                              {isPlaceholder ? 'New page' : rawTitle}
                            </span>
                          )}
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
                      {!showPreview && cardActions(row, { isEditing: isEditingCard, onStartEdit: () => startInlineRowEdit(row) })}
                    </article>
                  );
                })}
                <button
                  type="button"
                  className="gallery-new-card"
                  onClick={() => void addRow(undefined, group.key && groupColumn ? { [groupColumn.id]: group.key } : undefined)}
                ><Plus size={14} /><span>New page</span></button>
              </div>
            </div>
          ))}
        </div>
      )}

      {viewType === 'feed' && (
        <div className="feed-view">
          {rows.map((row) => {
            const previewLines = row.pageId ? galleryPreviews[row.pageId] ?? [] : [];
            const isPeekActive = Boolean(activePeekPageId && row.pageId === activePeekPageId);
            const rawTitle = titleColumn ? String(row.cells[titleColumn.id] ?? '') : '';
            const isPlaceholder = isDefaultUntitled(rawTitle);
            const isEditingCard = editingCardRowId === row.id;
            return (
              <article
                key={row.id}
                className={`feed-card${isPeekActive ? ' is-peek-active' : ''}${isEditingCard ? ' is-editing' : ''}`}
                data-row-id={row.id}
                style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                onClick={(event) => {
                  if (isEditingCard) return;
                  if ((event.target as HTMLElement).closest('input, select, button')) return;
                  openRow(row);
                }}
                onContextMenu={(event) => { event.preventDefault(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId(row.id); }}
              >
                <div className="feed-card-header">
                  {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={22} />}
                  <div className="feed-card-head-text">
                    {isEditingCard ? (
                      <input
                        autoFocus
                        type="text"
                        className="board-card-inline-input"
                        value={inlineCardDraft}
                        placeholder="Type a name..."
                        aria-label="Card title"
                        dir="auto"
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setInlineCardDraft(event.target.value)}
                        onBlur={() => commitInlineRowEdit(row, inlineCardDraft)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') { event.preventDefault(); commitInlineRowEdit(row, inlineCardDraft); }
                          if (event.key === 'Escape') { event.preventDefault(); setEditingCardRowId(null); }
                        }}
                      />
                    ) : (
                      <span className={`feed-card-title${isPlaceholder ? ' is-placeholder' : ''}`} dir="auto">
                        {isPlaceholder ? 'New page' : rawTitle}
                      </span>
                    )}
                    <span className="feed-card-meta">
                      <span>{profileName || 'Local user'}</span>
                      <span aria-hidden="true">·</span>
                      <time>{formatFeedTime(row.updatedAt)}</time>
                    </span>
                  </div>
                  {cardActions(row, { isEditing: isEditingCard, onStartEdit: () => startInlineRowEdit(row) })}
                </div>
                {previewLines.length > 0 && (
                  <div className="feed-card-snippet" dir="auto">
                    {previewLines.slice(0, 3).map((line, index) => (
                      <div key={`${line.kind}-${index}`} className={`feed-snippet-line is-${line.kind}`}>{line.text}</div>
                    ))}
                  </div>
                )}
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
            );
          })}
          <button type="button" className="feed-new-card" onClick={() => void addRow()}><Plus size={14} /><span>New page</span></button>
        </div>
      )}

      {viewType === 'list' && (() => {
        const listVisibleColumns = tableColumns.filter((column) => column.id !== titleColumn?.id && !hiddenColumnIds.has(column.id)).slice(0, 4);
        const renderListRow = (row: DatabaseRowRecord): React.ReactElement => {
          const isPeekActive = Boolean(activePeekPageId && row.pageId === activePeekPageId);
          const rawTitle = titleColumn ? String(row.cells[titleColumn.id] ?? '') : '';
          const isPlaceholder = isDefaultUntitled(rawTitle);
          const isEditingRow = editingCardRowId === row.id;
          return (
            <div
              className={`list-row${subitemMeta.get(row.id)?.depth ? ' is-subitem' : ''}${isPeekActive ? ' is-peek-active' : ''}${isEditingRow ? ' is-editing' : ''}`}
              key={row.id}
              data-row-id={row.id}
              data-parent-id={subitemMeta.get(row.id)?.parentId ?? undefined}
              style={{
                ...(conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : {}),
                ...(subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (subitemMeta.get(row.id)?.depth ?? 0) > 0
                  ? { paddingInlineStart: `${12 + (subitemMeta.get(row.id)?.depth ?? 0) * 22}px` }
                  : {}),
              }}
              onClick={(event) => {
                if (isEditingRow) return;
                if ((event.target as HTMLElement).closest('input, select, button')) return;
                openRow(row);
              }}
              onContextMenu={(event) => { event.preventDefault(); setCardMenuAnchor(event.currentTarget); setCardMenuRowId(row.id); }}
            >
              <div className="list-row-title">
                {subitems.enabled && subitems.showNestingToggle && subitemDisplayFor(subitems, viewType) === 'nested' && subitemMeta.get(row.id)?.hasChildren ? (
                  <button
                    type="button"
                    className={`row-action row-nest-toggle title-nest-toggle ${collapsedSubitems.has(row.id) ? 'is-collapsed' : ''}`}
                    aria-label={`${collapsedSubitems.has(row.id) ? 'Show' : 'Hide'} sub-items of ${String(row.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
                    onClick={(event) => { event.stopPropagation(); toggleSubitemCollapse(row.id); }}
                  ><ChevronDown size={13} /></button>
                ) : null}
                {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={17} />}
                {isEditingRow ? (
                  <input
                    autoFocus
                    type="text"
                    className="board-card-inline-input list-row-inline-input"
                    value={inlineCardDraft}
                    placeholder="Type a name..."
                    aria-label="Row title"
                    dir="auto"
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => setInlineCardDraft(event.target.value)}
                    onBlur={() => commitInlineRowEdit(row, inlineCardDraft)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); commitInlineRowEdit(row, inlineCardDraft); }
                      if (event.key === 'Escape') { event.preventDefault(); setEditingCardRowId(null); }
                    }}
                  />
                ) : (
                  <span
                    className={`list-row-title-text${isPlaceholder ? ' is-placeholder' : ''}`}
                    dir="auto"
                    onDoubleClick={(event) => { event.stopPropagation(); startInlineRowEdit(row); }}
                  >
                    {isPlaceholder ? 'New page' : rawTitle}
                  </span>
                )}
                {showSubitemCount && (subitemMeta.get(row.id)?.childIds.length ?? 0) > 0 ? (
                  <span className="subitem-count" aria-label={`${subitemMeta.get(row.id)!.childIds.length} sub-items`}>{subitemMeta.get(row.id)!.childIds.length}</span>
                ) : null}
              </div>
              <div className="list-row-properties">
                {listVisibleColumns.map((column) => {
                  const val = row.cells[column.id];
                  const hasVal = val !== null && val !== undefined && val !== '' && !(column.type === 'checkbox' && val !== true);
                  if (!hasVal && !READ_ONLY_PROPERTY_TYPES.has(column.type)) return null;
                  return (
                    <DatabaseCell key={column.id} column={column} value={val ?? ''} revision={row.revision} compact readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} />
                  );
                })}
              </div>
              <div className="list-row-trailing-actions">
                {subitems.enabled ? (
                  <button
                    type="button"
                    className="row-action row-add-subitem"
                    aria-label={`Add sub-item to ${rawTitle || 'row'}`}
                    title="Add sub-item"
                    onClick={(event) => { event.stopPropagation(); void addSubItem(row); }}
                  ><CornerDownRight size={13} /></button>
                ) : null}
                {cardActions(row, { isEditing: isEditingRow, onStartEdit: () => startInlineRowEdit(row), hideEdit: true })}
              </div>
            </div>
          );
        };
        return (
          <div className="list-view">
            {tableGroups.map((group) => (
              <div key={group.key || '__all'} className="list-group-section">
                {group.label && (
                  <div className="db-view-group-header">
                    <strong>{group.label}</strong>
                    <span className="db-view-group-count">{group.rows.length}</span>
                  </div>
                )}
                {group.rows.map(renderListRow)}
                {group.label && (
                  <button
                    type="button"
                    className="list-new-page"
                    onClick={() => void addRow(undefined, group.key && groupColumn ? { [groupColumn.id]: group.key } : undefined)}
                  ><Plus size={14} />New page</button>
                )}
              </div>
            ))}
            {!(config.groupBy && groupColumn) && (
              <button type="button" className="list-new-page" onClick={() => void addRow()}><Plus size={14} />New page</button>
            )}
          </div>
        );
      })()}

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
                  <div className="calendar-cell-top">
                    <span className="calendar-day-number">{day.getDate()}</span>
                    {calendarDateColumn && (
                      <button
                        type="button"
                        className="calendar-cell-add"
                        aria-label={`Add item on ${key}`}
                        title="Add an item"
                        onClick={(event) => { event.stopPropagation(); void addRow(undefined, { [calendarDateColumn.id]: key }); }}
                      ><Plus size={12} /></button>
                    )}
                  </div>
                  {dayRows.map((row) => {
                    const isPeekActive = Boolean(activePeekPageId && row.pageId === activePeekPageId);
                    return (
                      <button
                        type="button"
                        className={`calendar-event${isPeekActive ? ' is-peek-active' : ''}`}
                        data-row-id={row.id}
                        key={row.id}
                        style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                        onClick={() => openRow(row)}
                      >
                        {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={14} />}
                        <span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span>
                        {subitems.enabled && subitemDisplayFor(subitems, viewType) === 'card' && (subitemMeta.get(row.id)?.childIds.length ?? 0) > 0 ? (
                          <span className="calendar-subitem-count" aria-label={`${subitemMeta.get(row.id)!.childIds.length} sub-items`}>+{subitemMeta.get(row.id)!.childIds.length}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {undatedRows.length > 0 && (
            <div className="calendar-undated">
              <strong>No date ({undatedRows.length})</strong>
              {undatedRows.map((row) => (
                <button type="button" data-row-id={row.id} key={row.id} onClick={() => openRow(row)}>
                  {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={13} />}
                  <span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {viewType === 'timeline' && (() => {
        const showTimelineTable = config.showTable !== false;
        return (
          <div className={`timeline-view${showTimelineTable ? '' : ' is-table-hidden'}`}>
            <div className="timeline-toolbar">
              <div>
                <button type="button" aria-label="Previous timeline month" onClick={() => setTimelineAnchor((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))}>‹</button>
                <button type="button" onClick={() => { setTimelineAnchor(new Date()); timelineScrollToTodayTickRef.current += 1; setTimelineScrollTick(timelineScrollToTodayTickRef.current); }}>Today</button>
                <button type="button" aria-label="Next timeline month" onClick={() => setTimelineAnchor((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))}>›</button>
                <strong>Month</strong>
              </div>
              <div>
                <WorkspaceSelect aria-label="Timeline start date" value={timelineDateColumn?.id ?? ''} onChange={(event) => updateConfig({ dateColumnId: event.target.value })}>
                  {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                </WorkspaceSelect>
                <WorkspaceSelect aria-label="Timeline end date" value={timelineEndColumn?.id ?? ''} onChange={(event) => updateConfig({ endDateColumnId: event.target.value || undefined })}>
                  <option value="">Same as start</option>
                  {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                </WorkspaceSelect>
                <button type="button" className={showTimelineTable ? 'is-active' : ''} onClick={() => updateConfig({ showTable: !showTimelineTable })}>Show table</button>
              </div>
            </div>
            <div className="timeline-scroll" ref={timelineScrollRef}>
              <div className="timeline-inner" style={{ width: (showTimelineTable ? 200 : 0) + timelineDays.length * 40 }}>
                <div className="timeline-header">
                  {showTimelineTable && <div className="timeline-corner">Name</div>}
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
                  const isPeekActive = Boolean(activePeekPageId && row.pageId === activePeekPageId);
                  return (
                    <div className={`timeline-row${subitemMeta.get(row.id)?.depth ? ' is-subitem' : ''}${isPeekActive ? ' is-peek-active' : ''}`} key={row.id} data-row-id={row.id} data-parent-id={subitemMeta.get(row.id)?.parentId ?? undefined}>
                      {showTimelineTable && (
                        <button
                          type="button" className="timeline-row-title"
                          style={subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (subitemMeta.get(row.id)?.depth ?? 0) > 0
                            ? { paddingInlineStart: `${10 + (subitemMeta.get(row.id)?.depth ?? 0) * 18}px` }
                            : undefined}
                          onClick={() => openRow(row)}
                        >{config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={15} />}<span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span></button>
                      )}
                      <div className="timeline-track" style={{ width: timelineDays.length * 40 }}>
                        {timelineTodayIndex >= 0 && <span className="timeline-today" style={{ left: timelineTodayIndex * 40 }} />}
                        {range && (() => {
                          const barTitle = titleColumn ? String(row.cells[titleColumn.id] ?? '') : '';
                          return (
                            <button
                              type="button"
                              className={`timeline-bar${isPeekActive ? ' is-peek-active' : ''}`}
                              title={barTitle || 'New page'}
                              style={{ left: startIndex * 40, width: Math.max(76, (endIndex - startIndex + 1) * 40), ...(conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : {}) }}
                              onClick={() => openRow(row)}
                            >
                              {config.showPageIcon !== false && <PageIcon name={row.icon ?? '📄'} size={13} />}
                              <span>{isDefaultUntitled(barTitle) ? 'New page' : barTitle}</span>
                            </button>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <button type="button" className="list-new-page timeline-new-page" onClick={() => void addRow(undefined, timelineDateColumn ? { [timelineDateColumn.id]: dateKey(new Date()) } : undefined)}><Plus size={14} />New page</button>
            {rows.some((row) => !timelineDateColumn || !row.cells[timelineDateColumn.id]) && (
              <div className="timeline-undated"><strong>No date</strong>{rows.filter((row) => !timelineDateColumn || !row.cells[timelineDateColumn.id]).map((row) => <button type="button" data-row-id={row.id} key={row.id} onClick={() => openRow(row)}>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</button>)}</div>
            )}
          </div>
        );
      })()}

      {viewType === 'table' && (
        <DatabaseTableView
          database={database}
          rows={rows}
          hasActiveFilters={Boolean(query.trim() || hideCompleted || activeViewFilters.length > 0)}
          tableColumns={tableColumns}
          columnWidths={columnWidths}
          onColumnWidthsChange={setColumnWidths}
          hiddenColumnIds={hiddenColumnIds}
          showPropertyIcons={layoutConfig?.propertyIcons !== false}
          showPageIcon={config.showPageIcon !== false}
          frozenIds={frozenIds}
          frozenLeft={frozenLeft}
          activeSorts={activeSorts}
          layoutRules={layoutRules}
          subitemMeta={subitemMeta}
          subitems={subitems}
          viewType={viewType}
          collapsedSubitems={collapsedSubitems}
          conditionalRowColors={conditionalRowColors}
          conditionalCellColors={conditionalCellColors}
          tableGroups={tableGroups}
          aggregations={config.aggregations}
          bulkSelected={bulkSelected}
          onBulkSelectedChange={setBulkSelected}
          bulkEdit={{
            column: bulkColumn,
            propertyId: bulkPropertyId,
            value: bulkValue,
            onPropertyChange: setBulkProperty,
            onValueChange: setBulkValue,
            onApply: () => void applyBulkEdit(),
            onClear: () => { setBulkSelected(new Set()); setBulkPropertyId(''); setBulkValue(''); },
            onDeleteSelected: () => void deleteBulkSelected(),
            onDuplicateSelected: () => void duplicateBulkSelected(),
          }}
          titleColumn={titleColumn}
          profileName={profileName}
          showSubitemCount={showSubitemCount}
          onToggleSubitemCollapse={toggleSubitemCollapse}
          onOpenRow={openRow}
          onOpenPeek={(pageId, mode, nav) => { if (onOpenPeek) onOpenPeek(pageId, mode, nav, detail?.database.id ?? databaseId); else onOpenPage?.(pageId); }}
          activePeekPageId={activePeekPageId}
          onOpenPage={(pageId) => onOpenPage?.(pageId)}
          navFor={navFor}
          onSaveCell={saveCell}
          onAddOption={(columnId, next) => mutateColumns((columns) => columns.map((item) => item.id === columnId ? { ...item, options: [...(item.options ?? []), next] } : item)).then(() => undefined)}
          onResizeColumn={(columnId, width) => mutateColumns((columns) => columns.map((column) => column.id === columnId ? { ...column, width } : column)).then(() => undefined)}
          onReorderColumns={(activeId, overId) => mutateColumns((columns) => reorderDatabaseColumns(columns, activeId, overId)).then(() => undefined)}
          onReorderRows={reorderTableRows}
          onAddRowAfter={addRowAfter}
          onDuplicateRow={duplicateRow}
          onDeleteRow={removeRow}
          onUpdateRowIcon={updateRowIcon}
          onMovedRow={async () => { await load(true); await onChanged(); }}
          isPageLocked={isPageLocked}
          onRequireUnlockPage={onRequireUnlockPage}
          onError={onError}
          onOpenPropertyEditor={openPropertyEditor}
          onOpenPropertyVisibility={(element) => openViewSettings('properties', element)}
          renderRowActions={renderRowActions}
          onAddRow={() => void addRow()}
          onUpdateConfig={updateConfig}
        />
      )}
      {propertyMenuState && (() => {
        const activeCol = propertyMenuState.columnId
          ? database.columns.find((col) => col.id === propertyMenuState.columnId) ?? null
          : null;
        if (propertyMenuState.mode === 'edit' && !activeCol) return null;
        const dbTypeChoices: PropertyTypeChoice[] = PROPERTY_TYPES
          .filter((type) => type !== 'createdBy' && type !== 'lastEditedBy' && type !== 'button' && type !== 'place')
          .map((type) => ({
            type,
            label: PROPERTY_TYPE_LABELS[type],
            icon: COLUMN_TYPE_ICONS[type],
          }));
        const colForMenu: UnifiedPropertyColumn = activeCol
          ? { ...activeCol, isTitle: activeCol.id === titleColumn?.id }
          : { id: '', name: '', type: 'text', width: 200 };
        const calcChoices: PropertyCalculateChoice[] = activeCol?.type === 'number'
          ? [
              { value: 'sum', label: 'Sum' },
              { value: 'average', label: 'Average' },
              { value: 'median', label: 'Median' },
              { value: 'min', label: 'Min' },
              { value: 'max', label: 'Max' },
              { value: 'range', label: 'Range' },
              { value: 'countAll', label: 'Count all' },
              { value: 'countValues', label: 'Count values' },
              { value: 'countUnique', label: 'Count unique' },
              { value: 'countEmpty', label: 'Count empty' },
              { value: 'countNotEmpty', label: 'Count not empty' },
              { value: 'percentEmpty', label: 'Percent empty' },
              { value: 'percentNotEmpty', label: 'Percent not empty' },
            ]
          : activeCol?.type === 'date'
            ? [
                { value: 'earliest', label: 'Earliest date' },
                { value: 'latest', label: 'Latest date' },
                { value: 'dateRange', label: 'Date range' },
                { value: 'countAll', label: 'Count all' },
                { value: 'countValues', label: 'Count values' },
                { value: 'countEmpty', label: 'Count empty' },
                { value: 'countNotEmpty', label: 'Count not empty' },
              ]
            : [
                { value: 'countAll', label: 'Count all' },
                { value: 'countValues', label: 'Count values' },
                { value: 'countUnique', label: 'Count unique' },
                { value: 'countEmpty', label: 'Count empty' },
                { value: 'countNotEmpty', label: 'Count not empty' },
                { value: 'percentEmpty', label: 'Percent empty' },
                { value: 'percentNotEmpty', label: 'Percent not empty' },
              ];
        const colSort = activeCol ? (activeSorts.find((s) => s.columnId === activeCol.id)?.direction ?? null) : null;
        return (
          <PropertyMenu
            open
            onOpenChange={(open) => { if (!open) setPropertyMenuState(null); }}
            anchor={propertyMenuState.anchor}
            mode={propertyMenuState.mode}
            column={colForMenu}
            availableTypes={dbTypeChoices}
            sortDirection={colSort}
            isGrouped={Boolean(activeCol && config.groupBy === activeCol.id)}
            currentCalculation={activeCol ? (config.aggregations?.[activeCol.id] ?? '') : ''}
            calculateOptions={calcChoices}
            isFrozen={Boolean(activeCol && frozenIds.has(activeCol.id))}
            isHidden={Boolean(activeCol && hiddenColumnIds.has(activeCol.id))}
            canDelete={Boolean(activeCol && activeCol.id !== titleColumn?.id && database.columns.length > 1)}
            containerName={database.name}
            supportsDefaultValue
            confirmDelete
            onCreateColumn={(name, type) => void createColumnFromPicker(name, type)}
            onPatch={(patch) => {
              if (!activeCol) return;
              void mutateColumns((columns) => columns.map((col) => {
                if (col.id !== activeCol.id) return col;
                const merged: DatabaseColumn = { ...col, ...patch, type: (patch.type ?? col.type) as DatabaseColumn['type'] };
                return merged;
              }));
            }}
            onRenameOption={(oldName, newName) => {
              if (activeCol) void renameColumnOptionInRows(activeCol.id, oldName, newName);
            }}
            onFilter={activeCol ? () => {
              const existing = activeFilterGroup.rules.some((rule) => rule.columnId === activeCol.id);
              if (!existing) {
                updateFilterGroup({
                  ...activeFilterGroup,
                  rules: [
                    ...activeFilterGroup.rules,
                    { id: `filter-${crypto.randomUUID()}`, columnId: activeCol.id, operator: activeCol.type === 'text' ? 'contains' : 'is', value: '' },
                  ],
                });
              }
              setToolbarPopover('filter');
            } : undefined}
            onSort={activeCol ? (direction) => {
              if (!direction) {
                updateSorts(activeSorts.filter((s) => s.columnId !== activeCol.id));
              } else {
                const others = activeSorts.filter((s) => s.columnId !== activeCol.id);
                updateSorts([{ id: `sort-${crypto.randomUUID()}`, columnId: activeCol.id, direction }, ...others]);
              }
            } : undefined}
            onGroup={activeCol ? () => {
              if (config.groupBy === activeCol.id) {
                updateConfig({ groupBy: undefined, boardColumns: [] });
              } else {
                updateConfig({ groupBy: activeCol.id, boardColumns: activeCol.options ?? [] });
              }
            } : undefined}
            onCalculate={activeCol ? (value) => {
              const nextAggs = { ...(config.aggregations ?? {}) };
              if (value) nextAggs[activeCol.id] = value as DatabaseAggregation;
              else delete nextAggs[activeCol.id];
              updateConfig({ aggregations: nextAggs });
            } : undefined}
            onToggleFreeze={activeCol && viewType === 'table' ? () => {
              updateConfig({ frozenUpTo: frozenIds.has(activeCol.id) ? undefined : activeCol.id });
            } : undefined}
            onToggleHide={activeCol && viewType === 'table' ? () => {
              const next = new Set(hiddenColumnIds);
              if (!next.delete(activeCol.id)) next.add(activeCol.id);
              updateConfig({ hiddenColumns: next.size > 0 ? [...next] : undefined });
            } : undefined}
            onInsertLeft={activeCol ? () => void insertColumnRelative(activeCol.id, 'left') : undefined}
            onInsertRight={activeCol ? () => void insertColumnRelative(activeCol.id, 'right') : undefined}
            onDuplicate={activeCol ? () => void duplicateColumn(activeCol.id) : undefined}
            onDelete={activeCol ? () => void deleteColumnById(activeCol.id) : undefined}
          />
        );
      })()}
    </section>
  );
}
