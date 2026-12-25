import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  DndContext, PointerSensor, closestCenter, useSensor, useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS as DndCss } from '@dnd-kit/utilities';
import {
  flexRender, getCoreRowModel, useReactTable,
} from '@tanstack/react-table';
import type { CellContext, ColumnDef, ColumnOrderState, ColumnSizingState, HeaderContext, RowSelectionState, VisibilityState } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, Copy, MoreHorizontal, PanelRightOpen, Plus, Trash2 } from 'lucide-react';
import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseDetail, DatabaseRowRecord,
} from '../../../shared/types.js';
import { aggregateRows } from '../../../shared/database-query.js';
import { DatabaseCell } from '../database-cells';
import { PageIcon } from '../PageIcon';
import { NotionPopover } from '../RadixUI';
import { NotionSelect } from '../NotionSelect';
import { useMobilePlatform } from '../../viewport';
import {
  CALC_LABELS, COLUMN_TYPE_ICONS, READ_ONLY_PROPERTY_TYPES, columnWidth, readOnlyCellValue,
} from '../database-shared';
import type { SavedDatabaseView } from '../database-shared';
import type { SubitemRowMeta, SubitemSettings } from '../subitems';
import { subitemDisplayFor } from '../subitems';
import type { DatabaseRowGroup, LayoutPropertyRule } from './database-types';

const SELECT_COLUMN_ID = '__select';
const TRAILING_COLUMN_ID = '__trailing';

/**
 * Stable component types for TanStack cells/headers. `flexRender` treats any
 * function as a component type, so an inline `cell: () => ...` would remount the
 * whole cell subtree (losing drafts) whenever column defs are rebuilt. These
 * module-level components read the live renderers from the table `meta`.
 */
interface TableEngineMeta {
  renderCell: (row: DatabaseRowRecord, columnId: string) => React.ReactNode;
  renderHeader: (columnId: string) => React.ReactNode;
}

function noopCell(): null {
  return null;
}

function EngineHeader({ column, table }: HeaderContext<DatabaseRowRecord, unknown>): React.ReactElement {
  const meta = table.options.meta as TableEngineMeta | undefined;
  return <>{meta?.renderHeader(column.id) ?? null}</>;
}

function EngineCell({ row, column, table }: CellContext<DatabaseRowRecord, unknown>): React.ReactElement {
  const meta = table.options.meta as TableEngineMeta | undefined;
  return <>{meta?.renderCell(row.original, column.id) ?? null}</>;
}

export interface BulkEditState {
  column: DatabaseColumn | null;
  propertyId: string;
  value: string;
  onPropertyChange: (columnId: string) => void;
  onValueChange: (value: string) => void;
  onApply: () => void;
  onClear: () => void;
  onDeleteSelected: () => void;
  onDuplicateSelected: () => void;
}

/** Small type glyph shown on a bulk-edit property chip. */
function bulkPropertyGlyph(type: string): string {
  switch (type) {
    case 'number': return '#';
    case 'select': case 'status': return '⊙';
    case 'multiSelect': return '☰';
    case 'date': case 'createdTime': case 'lastEditedTime': return '📅';
    case 'checkbox': return '☑';
    case 'url': return '🔗';
    case 'email': return '✉';
    case 'person': case 'createdBy': case 'lastEditedBy': return '👤';
    case 'filesMedia': return '▣';
    case 'formula': return 'ƒ';
    case 'relation': return '↔';
    case 'rollup': return 'Σ';
    default: return 'Aa';
  }
}

export interface DatabaseTableViewProps {
  database: DatabaseDetail['database'];
  rows: DatabaseRowRecord[];
  hasActiveFilters?: boolean;
  /** Visible columns in layout order. */
  tableColumns: DatabaseColumn[];
  columnWidths: Record<string, number>;
  onColumnWidthsChange: Dispatch<SetStateAction<Record<string, number>>>;
  hiddenColumnIds: ReadonlySet<string>;
  showPropertyIcons: boolean;
  showPageIcon: boolean;
  frozenIds: ReadonlySet<string>;
  frozenLeft: ReadonlyMap<string, number>;
  layoutRules: Map<string, LayoutPropertyRule>;
  subitemMeta: Map<string, SubitemRowMeta>;
  subitems: SubitemSettings;
  viewType: SavedDatabaseView['type'];
  collapsedSubitems: ReadonlySet<string>;
  conditionalRowColors: Map<string, string>;
  conditionalCellColors: Map<string, string>;
  tableGroups: DatabaseRowGroup[];
  aggregations?: Record<string, DatabaseAggregation>;
  bulkSelected: ReadonlySet<string>;
  onBulkSelectedChange: (next: ReadonlySet<string>) => void;
  bulkEdit: BulkEditState;
  titleColumn?: DatabaseColumn;
  showSubitemCount: boolean;
  onToggleSubitemCollapse: (rowId: string) => void;
  onOpenRow: (row: DatabaseRowRecord) => void;
  onOpenPeek: (pageId: string, mode: 'side' | 'center', nav?: string[]) => void;
  onOpenPage: (pageId: string) => void;
  navFor: (row: DatabaseRowRecord) => string[] | undefined;
  onSaveCell: (row: DatabaseRowRecord, columnId: string, value: CellValue, revision: number) => Promise<boolean>;
  onAddOption: (columnId: string, option: string) => Promise<void>;
  onResizeColumn: (columnId: string, width: number) => Promise<void>;
  onReorderColumns: (activeId: string, overId: string) => Promise<void>;
  onOpenPropertyEditor: (column: DatabaseColumn | null, element: HTMLElement) => void;
  onOpenPropertyVisibility: (element: HTMLElement) => void;
  renderRowActions: (row: DatabaseRowRecord) => React.ReactElement;
  onAddRow: () => void;
  onUpdateConfig: (patch: Record<string, unknown>) => void;
}

function SortableHeader({
  column, size, frozen, frozenLeft, children, onResizeStart, onResizeMove, onResizeEnd, onResizeKey, onPropertyClick,
}: {
  column: DatabaseColumn;
  size: number;
  frozen: boolean;
  frozenLeft?: number;
  children: React.ReactNode;
  onResizeStart: (column: DatabaseColumn, event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeEnd: () => void;
  onResizeKey: (column: DatabaseColumn, delta: number) => void;
  onPropertyClick: (column: DatabaseColumn, element: HTMLElement) => void;
}): React.ReactElement {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column.id });
  return (
    <th
      ref={setNodeRef}
      className={`${frozen ? 'is-frozen' : ''} ${isDragging ? 'is-reordering' : ''}`.trim() || undefined}
      style={{
        width: size,
        transform: DndCss.Transform.toString(transform),
        transition,
        ...(frozen ? { left: frozenLeft ?? 0 } : {}),
      }}
      {...attributes}
      {...listeners}
    >
      <button type="button" className="database-property" onClick={(event) => onPropertyClick(column, event.currentTarget)}>
        {children}
      </button>
      <div
        className="column-resize-handle" role="separator" tabIndex={0} aria-label={`Resize ${column.name}`} aria-orientation="vertical"
        onPointerDown={(event) => { event.stopPropagation(); onResizeStart(column, event); }}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            onResizeKey(column, event.key === 'ArrowLeft' ? -10 : 10);
          }
        }}
      />
    </th>
  );
}

export function DatabaseTableView(props: DatabaseTableViewProps): React.ReactElement {
  const {
    database, rows, hasActiveFilters = false, tableColumns, columnWidths, onColumnWidthsChange, hiddenColumnIds, showPropertyIcons, showPageIcon, frozenIds, frozenLeft,
    layoutRules, subitemMeta, subitems, viewType, collapsedSubitems, conditionalRowColors, conditionalCellColors,
    tableGroups, aggregations, bulkSelected, onBulkSelectedChange, bulkEdit, titleColumn, showSubitemCount,
    onToggleSubitemCollapse, onOpenRow, onOpenPeek, onOpenPage, navFor, onSaveCell, onAddOption, onResizeColumn,
    onReorderColumns, onOpenPropertyEditor, onOpenPropertyVisibility, renderRowActions, onAddRow, onUpdateConfig,
  } = props;

  const [activeCell, setActiveCell] = useState<{ rowId: string; columnId: string } | null>(null);
  const resizeRef = useRef<{ id: string; startX: number; startWidth: number; width: number } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const columnById = useMemo(() => new Map(database.columns.map((column) => [column.id, column])), [database.columns]);

  const rowSelection = useMemo<RowSelectionState>(
    () => Object.fromEntries(Array.from(bulkSelected, (id) => [id, true])),
    [bulkSelected],
  );
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkMoreOpen, setBulkMoreOpen] = useState(false);
  // The selection pill floats immediately above the table (never under the
  // pinned header): its bottom tracks the scroller's top edge on scroll/resize.
  const [pillBottom, setPillBottom] = useState(18);
  const pillVisible = bulkSelected.size > 0;
  useEffect(() => {
    if (!pillVisible) return;
    const update = (): void => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const top = scroller.getBoundingClientRect().top;
      const next = Math.round(window.innerHeight - top + 6);
      setPillBottom(Math.min(Math.max(next, 12), Math.max(12, window.innerHeight - 120)));
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [pillVisible]);
  const columnVisibility = useMemo<VisibilityState>(
    () => Object.fromEntries(database.columns.map((column) => [column.id, !hiddenColumnIds.has(column.id)])),
    [database.columns, hiddenColumnIds],
  );
  const columnOrder = useMemo<ColumnOrderState>(() => [
    SELECT_COLUMN_ID,
    ...tableColumns.map((column) => column.id),
    ...database.columns.filter((column) => hiddenColumnIds.has(column.id)).map((column) => column.id),
    TRAILING_COLUMN_ID,
  ], [tableColumns, database.columns, hiddenColumnIds]);

  const handleColumnSizingChange = (updater: ColumnSizingState | ((previous: ColumnSizingState) => ColumnSizingState)): void => {
    onColumnWidthsChange((current) => {
      const next = typeof updater === 'function' ? updater(current) : updater;
      return { ...current, ...next };
    });
  };
  const handleRowSelectionChange = (updater: RowSelectionState | ((previous: RowSelectionState) => RowSelectionState)): void => {
    const next = typeof updater === 'function' ? updater(rowSelection) : updater;
    onBulkSelectedChange(new Set(Object.keys(next).filter((id) => next[id])));
  };
  const handleColumnVisibilityChange = (updater: VisibilityState | ((previous: VisibilityState) => VisibilityState)): void => {
    const next = typeof updater === 'function' ? updater(columnVisibility) : updater;
    const hidden = database.columns.filter((column) => next[column.id] === false).map((column) => column.id);
    onUpdateConfig({ hiddenColumns: hidden.length > 0 ? hidden : undefined });
  };

  // Cell content is rendered by the closures below (column-aware, sub-item aware).
  function renderCellContent(row: DatabaseRowRecord, column: DatabaseColumn): React.ReactNode {
    const meta = subitemMeta.get(row.id);
    const nested = subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested';
    const value = row.cells[column.id];
    const hideWhenEmpty = layoutRules.get(column.id)?.visibility === 'hideWhenEmpty'
      && (value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0));
    return (
      <>
        {column.id === titleColumn?.id && subitems.enabled && subitems.showNestingToggle && nested && meta?.hasChildren ? (
          <button
            type="button"
            className={`row-action row-nest-toggle title-nest-toggle ${collapsedSubitems.has(row.id) ? 'is-collapsed' : ''}`}
            aria-label={`${collapsedSubitems.has(row.id) ? 'Show' : 'Hide'} sub-items of ${String(row.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}`}
            onClick={(event) => { event.stopPropagation(); onToggleSubitemCollapse(row.id); }}
          ><ChevronDown size={13} /></button>
        ) : null}
        {column.id === titleColumn?.id && showPageIcon && <PageIcon name={row.icon ?? '📄'} size={18} />}
        {column.id === titleColumn?.id && showSubitemCount && (meta?.childIds.length ?? 0) > 0 ? (
          <span className="subitem-count" aria-label={`${meta!.childIds.length} sub-items`}>{meta!.childIds.length}</span>
        ) : null}
        {hideWhenEmpty ? null : (
          <DatabaseCell
            column={column}
            value={value ?? ''}
            revision={row.revision}
            readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined}
            onSave={(next, expectedRevision) => onSaveCell(row, column.id, next, expectedRevision)}
            onAddOption={(columnId, next) => onAddOption(columnId, next)}
          />
        )}
        {column.id === titleColumn?.id && row.pageId && (
          <button
            type="button" className="row-quick row-quick-open" aria-label="Open in side peek"
            onClick={(event) => {
              event.stopPropagation();
              const pageId = row.pageId;
              if (!pageId) return;
              onOpenPeek(pageId, 'side', navFor(row));
            }}
          ><span className="row-quick-face"><span>Open</span><PanelRightOpen size={16} aria-hidden="true" /></span></button>
        )}
        {column.id !== titleColumn?.id && !['checkbox', 'status', 'select', 'multiSelect', 'date'].includes(column.type) && (
          <button
            type="button" className="row-quick row-quick-copy" aria-label="Copy to Clipboard"
            onClick={(event) => {
              event.stopPropagation();
              void navigator.clipboard?.writeText(String(row.cells[column.id] ?? '')).catch(() => undefined);
            }}
          ><Copy size={16} aria-hidden="true" /></button>
        )}
      </>
    );
  }

  const isMobile = useMobilePlatform();
  const effectiveColumnWidth = (column: DatabaseColumn): number => {
    const raw = columnWidths[column.id] ?? columnWidth(column);
    return isMobile && column.id === titleColumn?.id ? Math.min(raw, 168) : raw;
  };
  const effectiveSizing = useMemo<ColumnSizingState>(() => {
    if (!isMobile || !titleColumn) return columnWidths;
    const raw = columnWidths[titleColumn.id] ?? columnWidth(titleColumn);
    if (raw <= 168) return columnWidths;
    return { ...columnWidths, [titleColumn.id]: 168 };
  }, [columnWidths, isMobile, titleColumn]);
  const columns = useMemo<ColumnDef<DatabaseRowRecord>[]>(() => {
    const defs: ColumnDef<DatabaseRowRecord>[] = [{
      id: SELECT_COLUMN_ID,
      size: 28,
      enableResizing: false,
      enableSorting: false,
      header: noopCell,
      cell: noopCell,
    }];
    for (const column of database.columns) {
      defs.push({
        id: column.id,
        accessorFn: (row) => row.cells[column.id],
        size: effectiveColumnWidth(column),
        header: EngineHeader,
        cell: EngineCell,
      });
    }
    defs.push({
      id: TRAILING_COLUMN_ID,
      size: 68,
      enableResizing: false,
      enableSorting: false,
      header: noopCell,
      cell: noopCell,
    });
    return defs;
  }, [database.columns, isMobile, titleColumn?.id]);

  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
    columnResizeMode: 'onChange',
    enableRowSelection: true,
    meta: {
      renderCell: (row: DatabaseRowRecord, columnId: string) => {
        const column = columnById.get(columnId);
        return column ? renderCellContent(row, column) : null;
      },
      renderHeader: (columnId: string) => {
        const column = columnById.get(columnId);
        if (!column) return null;
        return (
          <>
            {showPropertyIcons ? (
              <span className="database-property-icon" aria-hidden="true">{COLUMN_TYPE_ICONS[column.type] ?? COLUMN_TYPE_ICONS.text}</span>
            ) : null}
            <span className="database-property-name">{column.name}</span>
          </>
        );
      },
    } satisfies TableEngineMeta,
    state: {
      columnSizing: effectiveSizing,
      rowSelection,
      columnVisibility,
      columnOrder,
    },
    onColumnSizingChange: handleColumnSizingChange,
    onRowSelectionChange: handleRowSelectionChange,
    onColumnVisibilityChange: handleColumnVisibilityChange,
  });

  type FlatItem = { kind: 'group'; key: string; label: string } | { kind: 'row'; key: string; row: DatabaseRowRecord };
  const flatItems = useMemo<FlatItem[]>(() => tableGroups.flatMap((group) => [
    ...(group.label ? [{ kind: 'group' as const, key: `group:${group.key}`, label: group.label }] : []),
    ...group.rows.map((row) => ({ kind: 'row' as const, key: row.id, row })),
  ]), [tableGroups]);

  const isVirtualized = rows.length > 40;
  const virtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 36,
    overscan: 12,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0]!.start : 0;
  const paddingBottom = virtualItems.length > 0 ? virtualizer.getTotalSize() - virtualItems[virtualItems.length - 1]!.end : 0;
  const rowById = new Map(table.getRowModel().rows.map((row) => [row.id, row]));
  const columnCount = database.columns.length + 2;

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const handleColumnDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if ([SELECT_COLUMN_ID, TRAILING_COLUMN_ID].includes(activeId) || [SELECT_COLUMN_ID, TRAILING_COLUMN_ID].includes(overId)) return;
    void onReorderColumns(activeId, overId);
  };

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLTableCellElement>, columnIndex: number): void => {
    if (event.target !== event.currentTarget) return;
    const element = event.currentTarget;
    const rowElements = Array.from(element.closest('table')?.querySelectorAll<HTMLTableRowElement>('tbody tr[data-row-id]') ?? []);
    const rowIndex = rowElements.indexOf(element.closest('tr')!);
    let nextRow = rowIndex;
    let nextColumn = columnIndex;
    if (event.key === 'ArrowUp') nextRow = Math.max(0, rowIndex - 1);
    else if (event.key === 'ArrowDown') nextRow = Math.min(rowElements.length - 1, rowIndex + 1);
    else if (event.key === 'ArrowLeft') nextColumn = Math.max(0, columnIndex - 1);
    else if (event.key === 'ArrowRight') nextColumn = Math.min(database.columns.length - 1, columnIndex + 1);
    else if (event.key === 'Enter') {
      event.preventDefault();
      element.querySelector<HTMLElement>('input,select,button')?.focus();
      return;
    } else return;
    event.preventDefault();
    const nextRowId = rowElements[nextRow]?.dataset.rowId;
    const nextColumnId = database.columns[nextColumn]?.id;
    if (!nextRowId || !nextColumnId) return;
    setActiveCell({ rowId: nextRowId, columnId: nextColumnId });
    const cell = element.closest('table')?.querySelector<HTMLElement>(`tbody tr[data-row-id="${CSS.escape(nextRowId)}"] td[data-column-id="${CSS.escape(nextColumnId)}"]`);
    cell?.focus();
  };

  const startResize = (column: DatabaseColumn, event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const width = columnWidths[column.id] ?? columnWidth(column);
    resizeRef.current = { id: column.id, startX: event.clientX, startWidth: width, width };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveResize = (event: React.PointerEvent<HTMLDivElement>): void => {
    const resize = resizeRef.current;
    if (!resize) return;
    const width = Math.max(80, Math.min(600, resize.startWidth + event.clientX - resize.startX));
    resize.width = width;
    table.setColumnSizing((current) => ({ ...current, [resize.id]: width }));
  };
  const finishResize = (): void => {
    const resize = resizeRef.current;
    resizeRef.current = null;
    if (!resize || resize.width === resize.startWidth) return;
    void onResizeColumn(resize.id, resize.width);
  };
  const resizeBy = (column: DatabaseColumn, delta: number): void => {
    const width = Math.max(80, Math.min(600, (columnWidths[column.id] ?? columnWidth(column)) + delta));
    table.setColumnSizing((current) => ({ ...current, [column.id]: width }));
    void onResizeColumn(column.id, width);
  };

  const sortableColumnIds = tableColumns.map((column) => column.id);
  const tableWidth = tableColumns.reduce((sum, column) => sum + effectiveColumnWidth(column), 0) + 96;

  return (
    <div ref={scrollRef} className={`table-scroll${isVirtualized ? ' is-virtualized' : ''}`}>
      {bulkSelected.size > 0 && (
        <div className="bulk-edit-bar database-selection-pill" role="toolbar" aria-label="Bulk edit selected rows" style={isMobile ? undefined : { bottom: pillBottom }}>
          <strong className="bulk-edit-count">{bulkSelected.size} selected</strong>
          <span className="bulk-pill-divider" aria-hidden="true" />
          <div className="bulk-property-chips" role="group" aria-label="Edit a property">
            {database.columns.filter((column) => !READ_ONLY_PROPERTY_TYPES.has(column.type)).map((column) => (
              <button
                type="button" key={column.id}
                className={`bulk-property-chip${bulkEdit.propertyId === column.id ? ' is-armed' : ''}`}
                aria-label={`Edit ${column.name}`}
                aria-pressed={bulkEdit.propertyId === column.id}
                onClick={() => bulkEdit.onPropertyChange(column.id)}
              >
                <span className="bulk-chip-icon" aria-hidden="true">{bulkPropertyGlyph(column.type)}</span>{column.name}
              </button>
            ))}
          </div>
          <span className="bulk-pill-divider" aria-hidden="true" />
          {bulkEdit.column && (bulkEdit.column.type === 'select' || bulkEdit.column.type === 'status') ? (
            <NotionSelect aria-label="Bulk edit value" value={bulkEdit.value} onChange={(event) => bulkEdit.onValueChange(event.target.value)}>
              <option value="">Empty</option>
              {(bulkEdit.column.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
            </NotionSelect>
          ) : bulkEdit.column?.type === 'checkbox' ? (
            <NotionSelect aria-label="Bulk edit value" value={bulkEdit.value} onChange={(event) => bulkEdit.onValueChange(event.target.value)}><option value="true">Checked</option><option value="false">Unchecked</option></NotionSelect>
          ) : bulkEdit.column?.type === 'date' ? (
            <input type="date" aria-label="Bulk edit value" value={bulkEdit.value} onChange={(event) => bulkEdit.onValueChange(event.target.value)} />
          ) : bulkEdit.column ? (
            <input aria-label="Bulk edit value" placeholder="New value" value={bulkEdit.value} onChange={(event) => bulkEdit.onValueChange(event.target.value)} />
          ) : null}
          <button type="button" className="bulk-edit-apply" disabled={!bulkEdit.column} onClick={bulkEdit.onApply}>Apply</button>
          <span className="bulk-pill-divider" aria-hidden="true" />
          <button
            type="button"
            className={`bulk-pill-icon${bulkDeleteConfirm ? ' is-confirming' : ''}`}
            aria-label={bulkDeleteConfirm ? 'Confirm delete selected rows' : 'Delete selected rows'}
            title={bulkDeleteConfirm ? 'Confirm delete' : 'Delete'}
            onClick={() => { if (!bulkDeleteConfirm) { setBulkDeleteConfirm(true); return; } setBulkDeleteConfirm(false); bulkEdit.onDeleteSelected(); }}
          >
            <Trash2 size={14} />{bulkDeleteConfirm ? 'Confirm' : ''}
          </button>
          <NotionPopover
            open={bulkMoreOpen}
            onOpenChange={setBulkMoreOpen}
            className="database-popover bulk-pill-menu"
            role="menu"
            ariaLabel="More bulk actions"
            align="end"
            trigger={<button type="button" className="bulk-pill-icon" aria-label="More bulk actions">⋯</button>}
          >
            <button type="button" role="menuitem" onClick={() => { setBulkMoreOpen(false); bulkEdit.onDuplicateSelected(); }}>Duplicate selected rows</button>
            <button type="button" role="menuitem" onClick={() => { setBulkMoreOpen(false); bulkEdit.onClear(); }}>Clear selection</button>
          </NotionPopover>
        </div>
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleColumnDragEnd}>
        <table className="data-table" style={{ width: tableWidth }}>
          <colgroup>
            <col className="table-select-col" style={{ width: 28 }} />
            {tableColumns.map((column) => <col key={column.id} style={{ width: effectiveColumnWidth(column) }} />)}
            <col style={{ width: 68 }} />
          </colgroup>
          <thead><tr>
            <th className="table-select-cell">
              <input
                type="checkbox" aria-label="Select all rows"
                checked={table.getIsAllRowsSelected()}
                ref={(element) => { if (element) element.indeterminate = table.getIsSomeRowsSelected() && !table.getIsAllRowsSelected(); }}
                onChange={() => table.toggleAllRowsSelected()}
              />
            </th>
            <SortableContext items={sortableColumnIds} strategy={horizontalListSortingStrategy}>
              {table.getHeaderGroups()[0]?.headers.filter((header) => header.column.id !== SELECT_COLUMN_ID && header.column.id !== TRAILING_COLUMN_ID).map((header) => {
                const column = database.columns.find((item) => item.id === header.column.id);
                if (!column) return null;
                return (
                  <SortableHeader
                    key={column.id}
                    column={column}
                    size={header.getSize()}
                    frozen={frozenIds.has(column.id)}
                    frozenLeft={frozenLeft.get(column.id)}
                    onResizeStart={startResize}
                    onResizeMove={moveResize}
                    onResizeEnd={finishResize}
                    onResizeKey={resizeBy}
                    onPropertyClick={onOpenPropertyEditor}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </SortableHeader>
                );
              })}
            </SortableContext>
            <th className="add-property-cell">
              <div className="add-property-actions">
                <button type="button" aria-label="Add property" title="Add property" onClick={(event) => onOpenPropertyEditor(null, event.currentTarget)}><Plus size={14} /></button>
                <button type="button" className="property-visibility-trigger" aria-label="Show or hide properties" title="Show or hide properties" onClick={(event) => onOpenPropertyVisibility(event.currentTarget)}><MoreHorizontal size={14} /></button>
              </div>
            </th>
          </tr></thead>
          <tbody>
            {paddingTop > 0 && <tr className="table-virtual-spacer" aria-hidden="true"><td colSpan={columnCount} style={{ height: paddingTop }} /></tr>}
            {virtualItems.map((item) => {
              const entry = flatItems[item.index];
              if (!entry) return null;
              if (entry.kind === 'group') {
                return <tr className="table-group-row" key={entry.key}><td colSpan={columnCount}>{entry.label}</td></tr>;
              }
              const row = entry.row;
              const tanstackRow = rowById.get(row.id);
              if (!tanstackRow) return null;
              const meta = subitemMeta.get(row.id);
              let propertyIndex = -1;
              return (
                <tr
                  key={row.id}
                  data-row-id={row.id}
                  data-parent-id={meta?.parentId ?? undefined}
                  className={`${bulkSelected.has(row.id) ? 'is-bulk-selected' : ''}${meta?.depth ? ' is-subitem' : ''}`}
                  style={conditionalRowColors.get(row.id) ? { backgroundColor: conditionalRowColors.get(row.id) } : undefined}
                  onClick={(event) => {
                    if ((event.target as HTMLElement).closest('input, select, button')) return;
                    onOpenRow(row);
                  }}
                >
                  {tanstackRow.getVisibleCells().map((cell) => {
                    if (cell.column.id === SELECT_COLUMN_ID) {
                      return (
                        <td className="table-select-cell" key={cell.id} onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select row ${String(row.cells[titleColumn?.id ?? 'title'] ?? '').slice(0, 40) || 'Untitled'}`}
                            checked={tanstackRow.getIsSelected()}
                            onChange={() => tanstackRow.toggleSelected()}
                          />
                        </td>
                      );
                    }
                    if (cell.column.id === TRAILING_COLUMN_ID) {
                      return <td className="row-actions-cell" key={cell.id}>{renderRowActions(row)}</td>;
                    }
                    const column = database.columns.find((item) => item.id === cell.column.id);
                    if (!column) return null;
                    propertyIndex += 1;
                    const columnIndex = propertyIndex;
                    const frozen = frozenIds.has(column.id);
                    return (
                      <td
                        key={cell.id}
                        data-column-id={column.id}
                        className={`${column.id === 'title' ? 'title-cell' : `col-${column.type}`}${frozen ? ' is-frozen' : ''}`}
                        style={{
                          ...(conditionalCellColors.get(`${row.id}:${column.id}`) ? { backgroundColor: conditionalCellColors.get(`${row.id}:${column.id}`) } : {}),
                          ...(column.id === titleColumn?.id && subitems.enabled && subitemDisplayFor(subitems, viewType) === 'nested' && (meta?.depth ?? 0) > 0
                            ? { paddingLeft: `${12 + (meta?.depth ?? 0) * 22}px` }
                            : {}),
                          ...(frozen ? {
                            left: frozenLeft.get(column.id) ?? 0,
                            backgroundColor: conditionalCellColors.get(`${row.id}:${column.id}`) ?? conditionalRowColors.get(row.id) ?? 'var(--bg)',
                          } : {}),
                        }}
                        tabIndex={(!activeCell && row === rows[0] && columnIndex === 0) || (activeCell?.rowId === row.id && activeCell.columnId === column.id) ? 0 : -1}
                        onFocus={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                        onKeyDown={(event) => handleGridKeyDown(event, columnIndex)}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {paddingBottom > 0 && <tr className="table-virtual-spacer" aria-hidden="true"><td colSpan={columnCount} style={{ height: paddingBottom }} /></tr>}
            <tr className="table-new-row"><td colSpan={columnCount}><button type="button" onClick={onAddRow}><Plus size={14} />New page</button></td></tr>
          </tbody>
          <tfoot>
            <tr>
              <td className="footer-select" aria-hidden="true" />
              {tableColumns.map((column) => {
                const aggregation = aggregations?.[column.id];
                return (
                  <td className="footer-calc" key={column.id}>
                    {aggregation && (
                      <span className="calc-label" aria-hidden="true">{CALC_LABELS[aggregation] ?? aggregation}<span className="calc-value aggregation-value">{aggregateRows(rows, column, aggregation)}</span></span>
                    )}
                    <NotionSelect aria-label={`Aggregate ${column.name}`} value={aggregation ?? ''} onChange={(event) => onUpdateConfig({ aggregations: { ...(aggregations ?? {}), [column.id]: event.target.value || undefined } })}>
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
      </DndContext>
      {rows.length === 0 && hasActiveFilters && <div className="table-empty-message">No rows match the current filters.</div>}
    </div>
  );
}
