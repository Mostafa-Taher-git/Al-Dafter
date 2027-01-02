import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, Eye, EyeOff, LayoutGrid, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import type { CellValue, DatabaseColumn, DatabaseRowRecord } from '../../../shared/types.js';
import { AssetImage } from '../../assets';
import { PageIcon } from '../PageIcon';
import { WorkspacePopover, WorkspaceTooltip } from '../RadixUI';
import type { SavedDatabaseView } from '../database-shared';
import type { SubitemSettings } from '../subitems';
import { subitemDisplayFor } from '../subitems';
import {
  BOARD_ALL_COLUMN, BOARD_COLOR_NAMES, applyBoardGroupOptions, boardColumnDroppableId, boardRowsByColumn, buildBoardColumns, groupAssignmentFor,
  normalizeBoardColor, normalizeColumnColors, normalizeGroupSort, normalizeHiddenGroups, parseBoardColumnDroppableId, reorderCardIds,
  resolveColumnColor, splitHiddenBoardColumns,
} from './database-dnd';
import type { BoardColorName, GroupSortMode } from './database-dnd';
import { endPageDrag, hasPageDrag, readPageDrag, type PageDragPayload } from '../../page-drag';

export interface BoardCardPill {
  id: string;
  label: string;
  tone: string;
}

export interface DatabaseBoardViewProps {
  rows: DatabaseRowRecord[];
  groupColumn?: DatabaseColumn;
  optionOrder?: string[];
  groupSort?: GroupSortMode;
  hideEmptyGroups?: boolean;
  viewType: SavedDatabaseView['type'];
  titleColumn?: DatabaseColumn;
  subitems: SubitemSettings;
  childrenByParentRows: Map<string, DatabaseRowRecord[]>;
  conditionalRowColors: Map<string, string>;
  cardActions: (row: DatabaseRowRecord, options?: { isEditing?: boolean; onStartEdit?: () => void }) => React.ReactElement;
  cardPropertyPills: (row: DatabaseRowRecord, limit?: number) => BoardCardPill[];
  openRow: (row: DatabaseRowRecord) => void;
  activePeekPageId?: string | null;
  onCardContextMenu: (row: DatabaseRowRecord, element: HTMLElement) => void;
  onAddRow: (status?: string, extraCells?: Record<string, CellValue>, position?: 'top' | 'bottom') => Promise<DatabaseRowRecord | null>;
  onRenameRow: (row: DatabaseRowRecord, title: string) => Promise<boolean>;
  onMoveRow: (row: DatabaseRowRecord, columnId: string, value: string) => Promise<boolean>;
  onReorderCards: (nextOrder: string[]) => void;
  /** Externally requested card inline edit (e.g. from card `•••` → Rename). */
  editingRowId?: string | null;
  onEditingRowIdChange?: (rowId: string | null) => void;
  /** Per-column color overrides persisted in `viewConfig.columnColors`. */
  columnColors?: Record<string, string>;
  /** `viewConfig.colorColumns !== false` tints columns with their palette. */
  colorColumns?: boolean;
  /** Group keys hidden from this board (`viewConfig.hiddenGroups`). */
  hiddenGroups?: string[];
  /** `viewConfig.hideBoardCount` hides the per-column count badge. */
  hideBoardCount?: boolean;
  showPageIcon?: boolean;
  cardPreview?: string;
  cardSize?: string;
  onUpdateConfig: (patch: Record<string, unknown>) => void;
  onEditGroups: () => void;
  onCreateGroup: (value: string) => Promise<boolean>;
  onDeleteGroup: (key: string) => Promise<void>;
  onDropPage?: (payload: PageDragPayload, extraCells?: Record<string, CellValue>) => void;
}

interface DragCardData {
  rowId: string;
  columnKey: string;
}

function cardColumnKey(over: DragEndEvent['over'] | DragOverEvent['over']): string | null {
  if (!over) return null;
  const data = over.data.current as Partial<DragCardData> | undefined;
  if (data?.columnKey !== undefined) return data.columnKey;
  return parseBoardColumnDroppableId(over.id);
}

const BOARD_COLOR_LABELS: Record<BoardColorName, string> = {
  default: 'Default', gray: 'Gray', brown: 'Brown', orange: 'Orange', yellow: 'Yellow',
  green: 'Green', blue: 'Blue', purple: 'Purple', pink: 'Pink', red: 'Red',
};

function isDefaultUntitled(raw: string): boolean {
  const trimmed = raw.trim();
  return !trimmed || trimmed === 'Untitled';
}

function BoardCardPreview({
  row, title, pills, color,
}: {
  row: DatabaseRowRecord;
  title: string;
  pills: BoardCardPill[];
  color?: string;
}): React.ReactElement {
  const placeholder = isDefaultUntitled(title);
  return (
    <article className="board-card board-card-overlay" data-row-id={row.id} style={color ? { backgroundColor: color } : undefined}>
      <div className="board-card-title">
        <PageIcon name={row.icon ?? '📄'} size={17} />
        <span className={`board-card-title-text${placeholder ? ' is-placeholder' : ''}`} dir="auto">
          {placeholder ? 'New page' : title}
        </span>
      </div>
      {pills.map((pill) => (
        <div className="board-card-pill-row" key={pill.id}>
          <span className={`board-card-pill${pill.tone ? ` database-status ${pill.tone}` : ''}`}>{pill.label}</span>
        </div>
      ))}
    </article>
  );
}

function BoardCardInlineEditor({
  initialTitle,
  onCommit,
  onCancel,
}: {
  initialTitle: string;
  onCommit: (nextTitle: string) => void;
  onCancel: () => void;
}): React.ReactElement {
  const [draft, setDraft] = useState(() => (isDefaultUntitled(initialTitle) ? '' : initialTitle));
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const commit = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit(draft.trim());
  };

  const cancel = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCancel();
  };

  return (
    <input
      ref={inputRef}
      type="text"
      className="board-card-inline-input"
      value={draft}
      placeholder="Type a name..."
      aria-label="Card title"
      dir="auto"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.stopPropagation();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    />
  );
}

function SortableBoardCard({
  row, columnKey, children, color, isPeekActive, isEditing, onClick, onContextMenu,
}: {
  row: DatabaseRowRecord;
  columnKey: string;
  children: React.ReactNode;
  color?: string;
  isPeekActive?: boolean;
  isEditing?: boolean;
  onClick: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
}): React.ReactElement {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    data: { rowId: row.id, columnKey } satisfies DragCardData,
  });
  const handlePointerDown = (event: React.PointerEvent<HTMLElement>): void => {
    if (isEditing) return;
    const target = event.target as HTMLElement | null;
    if (!target || !event.currentTarget.contains(target)) return;
    if (target.closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    listeners?.onPointerDown?.(event);
  };
  return (
    <article
      ref={setNodeRef}
      className={`board-card${isDragging ? ' is-dragging' : ''}${isPeekActive ? ' is-peek-active' : ''}${isEditing ? ' is-editing' : ''}`}
      data-row-id={row.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ...(color ? { backgroundColor: color } : {}),
      }}
      {...(isEditing ? {} : attributes)}
      {...(isEditing ? {} : listeners)}
      onPointerDown={handlePointerDown}
      onClick={(event) => {
        if (isEditing) return;
        const target = event.target as HTMLElement | null;
        if (!target || !event.currentTarget.contains(target)) return;
        if (target.closest('input, select, button')) return;
        onClick();
      }}
      onContextMenu={onContextMenu}
    >
      {children}
    </article>
  );
}

export function DatabaseBoardView(props: DatabaseBoardViewProps): React.ReactElement {
  const {
    rows, groupColumn, optionOrder, groupSort, hideEmptyGroups = false, viewType, titleColumn, subitems, childrenByParentRows, conditionalRowColors,
    cardActions, cardPropertyPills, openRow, activePeekPageId, onCardContextMenu, onAddRow, onRenameRow, onMoveRow, onReorderCards,
    editingRowId, onEditingRowIdChange,
    columnColors, colorColumns = true, hiddenGroups, hideBoardCount = false, showPageIcon = true, cardPreview, cardSize,
    onUpdateConfig, onEditGroups, onCreateGroup, onDeleteGroup, onDropPage,
  } = props;

  const [activeId, setActiveId] = useState<string | null>(null);
  const [overColumnKey, setOverColumnKey] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const [internalEditingId, setInternalEditingId] = useState<string | null>(null);
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const [columnMenuAnchor, setColumnMenuAnchor] = useState<HTMLElement | null>(null);
  const [hiddenGroupsAnchor, setHiddenGroupsAnchor] = useState<HTMLElement | null>(null);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupDraft, setNewGroupDraft] = useState('');
  const [newGroupSaving, setNewGroupSaving] = useState(false);
  const pendingRef = useRef(0);

  const activeEditingCardId = editingRowId !== undefined ? editingRowId : internalEditingId;
  const setEditingCardId = (next: string | null): void => {
    setInternalEditingId(next);
    onEditingRowIdChange?.(next);
  };

  const normalizedColors = useMemo(() => normalizeColumnColors(columnColors), [columnColors]);
  const hiddenGroupKeys = useMemo(() => normalizeHiddenGroups(hiddenGroups), [hiddenGroups]);
  const resolvedGroupSort = normalizeGroupSort(groupSort);

  const effectiveRows = useMemo(() => {
    if (!groupColumn || Object.keys(optimistic).length === 0) return rows;
    return rows.map((row) => optimistic[row.id] !== undefined
      ? { ...row, cells: { ...row.cells, [groupColumn.id]: optimistic[row.id]! } }
      : row);
  }, [rows, optimistic, groupColumn]);

  const rawBoardColumns = useMemo(
    () => buildBoardColumns(effectiveRows, groupColumn, optionOrder),
    [effectiveRows, groupColumn, optionOrder],
  );
  const orderedBoardColumns = useMemo(
    () => applyBoardGroupOptions(rawBoardColumns, { sort: resolvedGroupSort, hideEmpty: hideEmptyGroups }),
    [rawBoardColumns, resolvedGroupSort, hideEmptyGroups],
  );
  const { visible: boardColumns, hidden: hiddenColumnGroups } = useMemo(
    () => splitHiddenBoardColumns(orderedBoardColumns, hiddenGroupKeys),
    [orderedBoardColumns, hiddenGroupKeys],
  );
  const rowsByColumn = useMemo(
    () => boardRowsByColumn(effectiveRows, groupColumn, optionOrder),
    [effectiveRows, groupColumn, optionOrder],
  );
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const activeRow = activeId ? rowsById.get(activeId) : undefined;
  const canCreateGroup = Boolean(groupColumn && ['select', 'status', 'multiSelect'].includes(groupColumn.type));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragStart = (event: DragStartEvent): void => {
    setActiveId(String(event.active.id));
    setOverColumnKey(((event.active.data.current as Partial<DragCardData> | undefined)?.columnKey) ?? null);
  };
  const handleDragOver = (event: DragOverEvent): void => setOverColumnKey(cardColumnKey(event.over));
  const handleDragCancel = (): void => { setActiveId(null); setOverColumnKey(null); };

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    setActiveId(null);
    setOverColumnKey(null);
    if (!over) return;
    const activeData = active.data.current as Partial<DragCardData> | undefined;
    const activeRowId = activeData?.rowId ?? String(active.id);
    const fromColumn = activeData?.columnKey ?? '';
    const targetColumn = cardColumnKey(over);
    const row = rowsById.get(activeRowId);
    if (!row || !groupColumn || targetColumn === null) return;

    if (targetColumn !== fromColumn) {
      const token = ++pendingRef.current;
      setOptimistic((current) => ({ ...current, [activeRowId]: targetColumn }));
      void onMoveRow(row, groupColumn.id, targetColumn).finally(() => {
        if (token !== pendingRef.current) return;
        setOptimistic((current) => {
          const next = { ...current };
          delete next[activeRowId];
          return next;
        });
      });
      return;
    }

    const overId = String(over.id);
    if (overId === activeRowId || overId === boardColumnDroppableId(fromColumn)) return;
    const columnRowIds = (rowsByColumn.get(fromColumn) ?? []).map((item) => item.id);
    if (!columnRowIds.includes(overId)) return;
    const currentOrder = effectiveRows.map((item) => item.id);
    const nextOrder = reorderCardIds(currentOrder, activeRowId, overId);
    if (nextOrder.join('\u0000') !== currentOrder.join('\u0000')) onReorderCards(nextOrder);
  };

  const setColumnColor = (key: string, color: BoardColorName): void => {
    const next = { ...normalizedColors };
    if (color === 'default') delete next[key]; else next[key] = color;
    onUpdateConfig({ columnColors: Object.keys(next).length > 0 ? next : undefined });
  };

  const handleAddCard = async (
    status: string | undefined,
    extraCells: Record<string, CellValue> | undefined,
    position: 'top' | 'bottom',
  ): Promise<void> => {
    const created = await onAddRow(status, extraCells, position);
    if (created) {
      setEditingCardId(created.id);
    }
  };

  const commitNewGroup = async (): Promise<void> => {
    const value = newGroupDraft.trim();
    if (!value || newGroupSaving) return;
    setNewGroupSaving(true);
    try {
      const created = await onCreateGroup(value);
      if (created) {
        setNewGroupDraft('');
        setNewGroupOpen(false);
      }
    } finally {
      setNewGroupSaving(false);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className={`board-scroll${cardSize ? ` board-card-size-${cardSize}` : ''}`}>
        <div className="board-view">
          {boardColumns.map((column) => {
            const columnRows = rowsByColumn.get(column.key) ?? [];
            const label = column.key === BOARD_ALL_COLUMN ? 'Items' : column.key || `No ${groupColumn?.name ?? 'value'}`;
            const [status, extraCells] = groupAssignmentFor(groupColumn, column.key);
            const color = column.key === '' ? 'default' : resolveColumnColor(normalizedColors, column.key, colorColumns);
            return (
              <BoardColumn
                key={column.key}
                columnKey={column.key}
                isEmptyGroup={column.key === ''}
                label={label}
                count={column.count}
                color={color}
                highlighted={overColumnKey === column.key && activeId !== null}
                columnRows={columnRows}
                titleColumn={titleColumn}
                subitems={subitems}
                viewType={viewType}
                childrenByParentRows={childrenByParentRows}
                conditionalRowColors={conditionalRowColors}
                editingCardId={activeEditingCardId}
                onStartEditCard={(rowId) => setEditingCardId(rowId)}
                onCommitCardTitle={(row, nextTitle) => {
                  setEditingCardId(null);
                  const current = String(row.cells[titleColumn?.id ?? 'title'] ?? '');
                  const resolved = nextTitle || 'Untitled';
                  if (resolved !== current) void onRenameRow(row, resolved);
                }}
                onCancelEditCard={() => setEditingCardId(null)}
                cardActions={cardActions}
                cardPropertyPills={cardPropertyPills}
                openRow={openRow}
                activePeekPageId={activePeekPageId}
                onCardContextMenu={onCardContextMenu}
                onAddRowTop={() => void handleAddCard(status, extraCells, 'top')}
                onAddRowBottom={() => void handleAddCard(status, extraCells, 'bottom')}
                menuOpen={columnMenu === column.key}
                menuAnchor={columnMenuAnchor}
                onMenuOpenChange={(open) => { if (!open) setColumnMenu(null); }}
                onOpenMenu={(element) => {
                  setColumnMenuAnchor(element);
                  setColumnMenu((current) => current === column.key ? null : column.key);
                }}
                onEditGroups={() => { setColumnMenu(null); onEditGroups(); }}
                hideCount={hideBoardCount}
                onToggleCount={() => { onUpdateConfig({ hideBoardCount: !hideBoardCount }); setColumnMenu(null); }}
                onHideGroup={() => { onUpdateConfig({ hiddenGroups: [...hiddenGroupKeys, column.key] }); setColumnMenu(null); }}
                canDeleteGroup={Boolean(groupColumn) && column.key !== BOARD_ALL_COLUMN}
                onDeleteGroup={() => { setColumnMenu(null); void onDeleteGroup(column.key); }}
                columnColor={color}
                onSetColor={(next) => setColumnColor(column.key, next)}
                showPageIcon={showPageIcon}
                cardPreview={cardPreview}
                onDropPage={onDropPage ? (payload) => {
                  const cells: Record<string, CellValue> = { ...(extraCells ?? {}) };
                  if (status !== undefined && groupColumn) cells[groupColumn.id] = status;
                  else if (groupColumn && column.key !== BOARD_ALL_COLUMN) cells[groupColumn.id] = column.key;
                  onDropPage(payload, Object.keys(cells).length > 0 ? cells : undefined);
                } : undefined}
              />
            );
          })}
          {canCreateGroup && (
            <div className="board-new-group">
              <button
                type="button"
                className={`board-new-group-trigger${newGroupOpen ? ' is-open' : ''}`}
                onClick={() => setNewGroupOpen((open) => !open)}
              >
                <Plus size={14} /><span>New group</span>
              </button>
              {newGroupOpen && (
                <div className="board-new-group-editor">
                  <input
                    autoFocus
                    value={newGroupDraft}
                    placeholder="New group"
                    aria-label="New group name"
                    onChange={(event) => setNewGroupDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') { event.preventDefault(); void commitNewGroup(); }
                      if (event.key === 'Escape') { event.preventDefault(); setNewGroupOpen(false); setNewGroupDraft(''); }
                    }}
                  />
                  <button
                    type="button"
                    className="board-new-group-done"
                    disabled={!newGroupDraft.trim() || newGroupSaving}
                    onClick={() => void commitNewGroup()}
                  >
                    Done ↵
                  </button>
                </div>
              )}
            </div>
          )}
          {hiddenColumnGroups.length > 0 && (
            <div className="board-hidden-groups">
              <button
                type="button"
                className="board-hidden-groups-trigger"
                aria-label={`Hidden groups (${hiddenColumnGroups.length})`}
                onClick={(event) => setHiddenGroupsAnchor((current) => current ? null : event.currentTarget)}
              ><Eye size={13} /><span>Hidden groups ({hiddenColumnGroups.length})</span></button>
              {hiddenGroupsAnchor && (
                <WorkspacePopover
                  open
                  onOpenChange={(open) => { if (!open) setHiddenGroupsAnchor(null); }}
                  anchor={hiddenGroupsAnchor}
                  className="database-popover hidden-groups-popover"
                  role="menu"
                  ariaLabel="Hidden groups"
                  side="bottom"
                  align="end"
                >
                  {hiddenColumnGroups.map((column) => (
                    <button
                      key={column.key}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onUpdateConfig({ hiddenGroups: hiddenGroupKeys.filter((key) => key !== column.key) });
                        setHiddenGroupsAnchor(null);
                      }}
                    >
                      <span className={`board-color-swatch board-color-${normalizeBoardColor(normalizedColors[column.key])}`} aria-hidden="true" />
                      {column.key || `No ${groupColumn?.name ?? 'value'}`}
                      <Eye size={13} className="hidden-group-show" />
                    </button>
                  ))}
                </WorkspacePopover>
              )}
            </div>
          )}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {activeRow ? (
          <BoardCardPreview
            row={activeRow}
            title={String(activeRow.cells[titleColumn?.id ?? 'title'] ?? 'Untitled')}
            pills={cardPropertyPills(activeRow, 3)}
            color={conditionalRowColors.get(activeRow.id)}
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function BoardColumn({
  columnKey, isEmptyGroup, label, count, color, highlighted, columnRows, titleColumn, subitems, viewType, childrenByParentRows,
  conditionalRowColors, editingCardId, onStartEditCard, onCommitCardTitle, onCancelEditCard, cardActions, cardPropertyPills,
  openRow, activePeekPageId, onCardContextMenu, onAddRowTop, onAddRowBottom,
  menuOpen, menuAnchor, onMenuOpenChange, onOpenMenu, onEditGroups, hideCount, onToggleCount,
  onHideGroup, canDeleteGroup, onDeleteGroup, columnColor, onSetColor, showPageIcon, cardPreview, onDropPage,
}: {
  columnKey: string;
  isEmptyGroup: boolean;
  label: string;
  count: number;
  color: BoardColorName;
  highlighted: boolean;
  columnRows: DatabaseRowRecord[];
  titleColumn?: DatabaseColumn;
  subitems: SubitemSettings;
  viewType: SavedDatabaseView['type'];
  childrenByParentRows: Map<string, DatabaseRowRecord[]>;
  conditionalRowColors: Map<string, string>;
  editingCardId: string | null;
  onStartEditCard: (rowId: string) => void;
  onCommitCardTitle: (row: DatabaseRowRecord, nextTitle: string) => void;
  onCancelEditCard: () => void;
  cardActions: (row: DatabaseRowRecord, options?: { isEditing?: boolean; onStartEdit?: () => void }) => React.ReactElement;
  cardPropertyPills: (row: DatabaseRowRecord, limit?: number) => BoardCardPill[];
  openRow: (row: DatabaseRowRecord) => void;
  activePeekPageId?: string | null;
  onCardContextMenu: (row: DatabaseRowRecord, element: HTMLElement) => void;
  onAddRowTop: () => void;
  onAddRowBottom: () => void;
  menuOpen: boolean;
  menuAnchor: HTMLElement | null;
  onMenuOpenChange: (open: boolean) => void;
  onOpenMenu: (element: HTMLElement) => void;
  onEditGroups: () => void;
  hideCount: boolean;
  onToggleCount: () => void;
  onHideGroup: () => void;
  canDeleteGroup: boolean;
  onDeleteGroup: () => void;
  columnColor: BoardColorName;
  onSetColor: (color: BoardColorName) => void;
  showPageIcon: boolean;
  cardPreview?: string;
  onDropPage?: (payload: PageDragPayload) => void;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({
    id: boardColumnDroppableId(columnKey),
    data: { columnKey },
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pageOver, setPageOver] = useState(false);
  return (
    <section
      ref={setNodeRef}
      className={`board-column board-color-${columnColor}${isOver || highlighted || pageOver ? ' is-drop-target' : ''}`}
      aria-label={label}
      data-color={columnColor}
      onDragOverCapture={(event) => {
        if (!onDropPage || !hasPageDrag(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        if (!pageOver) setPageOver(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setPageOver(false);
      }}
      onDropCapture={(event) => {
        if (!onDropPage || !hasPageDrag(event)) return;
        const payload = readPageDrag(event);
        setPageOver(false);
        if (!payload) return;
        event.preventDefault();
        event.stopPropagation();
        endPageDrag();
        onDropPage(payload);
      }}
    >
      <header className={`board-column-header${menuOpen ? ' is-menu-open' : ''}`}>
        <span className={`board-column-pill board-color-${color}${isEmptyGroup ? ' is-empty-group' : ''}`}>
          <strong dir="auto">{label}</strong>
        </span>
        {!hideCount && <span className="board-count">{count}</span>}
        <div className="board-column-header-actions">
          <WorkspaceTooltip label="Column options" side="top" disabled={menuOpen}>
            <button
              type="button"
              className="icon-button small board-column-menu-btn"
              aria-label={`${columnKey} options`}
              aria-expanded={menuOpen}
              onClick={(event) => onOpenMenu(event.currentTarget)}
            >
              <MoreHorizontal size={14} />
            </button>
          </WorkspaceTooltip>
          <WorkspaceTooltip label="New page" side="top">
            <button
              type="button"
              className="icon-button small board-column-add-btn"
              onClick={onAddRowTop}
              aria-label={`Add to ${label}`}
            >
              <Plus size={14} />
            </button>
          </WorkspaceTooltip>
        </div>
        {menuOpen && menuAnchor && (
          <WorkspacePopover
            open
            onOpenChange={(open) => { if (!open) setConfirmDelete(false); onMenuOpenChange(open); }}
            anchor={menuAnchor}
            className="database-popover column-popover"
            side="bottom"
            align="start"
            mobileSheet
          >
            <button type="button" onClick={onEditGroups}><LayoutGrid size={14} />Edit groups</button>
            <button type="button" onClick={onToggleCount}>{hideCount ? <Eye size={14} /> : <EyeOff size={14} />}{hideCount ? 'Show aggregation' : 'Hide aggregation'}</button>
            <button type="button" onClick={onHideGroup}><EyeOff size={14} />Hide group</button>
            {confirmDelete ? (
              <div className="column-delete-confirm" role="alertdialog" aria-label="Delete group">
                <span>Delete {count} page{count === 1 ? '' : 's'}?</span>
                <div>
                  <button type="button" className="danger-menu-item" onClick={() => { setConfirmDelete(false); onDeleteGroup(); }}><Trash2 size={13} />Delete</button>
                  <button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" className="danger-menu-item" disabled={!canDeleteGroup} onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} />Move to Trash
              </button>
            )}
            <div className="menu-separator" />
            <div className="column-color-heading">Colors</div>
            <div className="column-color-list" role="group" aria-label="Column color">
              {BOARD_COLOR_NAMES.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`column-color-option${columnColor === name ? ' is-active' : ''}`}
                  aria-label={BOARD_COLOR_LABELS[name]}
                  aria-pressed={columnColor === name}
                  onClick={() => onSetColor(name)}
                >
                  <span className={`board-color-swatch board-color-${name}`} aria-hidden="true" />
                  <span>{BOARD_COLOR_LABELS[name]}</span>
                  {columnColor === name && <Check size={13} />}
                </button>
              ))}
            </div>
          </WorkspacePopover>
        )}
      </header>
      <SortableContext items={columnRows.map((row) => row.id)} strategy={verticalListSortingStrategy}>
        <div className="board-cards">
          {columnRows.map((row) => {
            const rawTitle = String(titleColumn ? row.cells[titleColumn.id] ?? '' : '');
            const isPlaceholder = isDefaultUntitled(rawTitle);
            const isEditing = editingCardId === row.id;
            return (
              <SortableBoardCard
                row={row}
                columnKey={columnKey}
                key={row.id}
                color={conditionalRowColors.get(row.id)}
                isPeekActive={Boolean(activePeekPageId && row.pageId === activePeekPageId)}
                isEditing={isEditing}
                onClick={() => openRow(row)}
                onContextMenu={(event) => { event.preventDefault(); onCardContextMenu(row, event.currentTarget); }}
              >
                {cardPreview === 'cover' && row.cover ? <div className="board-card-cover"><AssetImage reference={row.cover} alt="" loading="lazy" /></div> : null}
                <div className="board-card-title">
                  {showPageIcon && (isEditing || !isPlaceholder || (row.icon && row.icon !== '📄')) && (
                    <PageIcon name={row.icon ?? '📄'} size={17} />
                  )}
                  {isEditing ? (
                    <BoardCardInlineEditor
                      initialTitle={rawTitle}
                      onCommit={(nextTitle) => onCommitCardTitle(row, nextTitle)}
                      onCancel={onCancelEditCard}
                    />
                  ) : (
                    <span className={`board-card-title-text${isPlaceholder ? ' is-placeholder' : ''}`} dir="auto">
                      {isPlaceholder ? 'New page' : rawTitle}
                    </span>
                  )}
                </div>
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
                {cardActions(row, { isEditing, onStartEdit: () => onStartEditCard(row.id) })}
              </SortableBoardCard>
            );
          })}
          <button type="button" className="board-new-page" onClick={onAddRowBottom}><Plus size={14} /><span>New page</span></button>
        </div>
      </SortableContext>
    </section>
  );
}
