import { useMemo, useRef, useState } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCorners, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDownUp, MoreHorizontal, Plus } from 'lucide-react';
import type { CellValue, DatabaseColumn, DatabaseRowRecord } from '../../../shared/types.js';
import { PageIcon } from '../PageIcon';
import { NotionPopover } from '../RadixUI';
import type { SavedDatabaseView } from '../database-shared';
import type { SubitemSettings } from '../subitems';
import { subitemDisplayFor } from '../subitems';
import {
  BOARD_ALL_COLUMN, boardColumnDroppableId, boardRowsByColumn, buildBoardColumns, groupAssignmentFor,
  parseBoardColumnDroppableId, reorderCardIds,
} from './database-dnd';

export interface BoardCardPill {
  id: string;
  label: string;
  tone: string;
}

export interface DatabaseBoardViewProps {
  rows: DatabaseRowRecord[];
  groupColumn?: DatabaseColumn;
  optionOrder?: string[];
  viewType: SavedDatabaseView['type'];
  titleColumn?: DatabaseColumn;
  subitems: SubitemSettings;
  childrenByParentRows: Map<string, DatabaseRowRecord[]>;
  conditionalRowColors: Map<string, string>;
  renderTitle: (row: DatabaseRowRecord, card?: boolean) => React.ReactElement;
  cardActions: (row: DatabaseRowRecord) => React.ReactElement;
  cardPropertyPills: (row: DatabaseRowRecord, limit?: number) => BoardCardPill[];
  openRow: (row: DatabaseRowRecord) => void;
  onCardContextMenu: (row: DatabaseRowRecord, element: HTMLElement) => void;
  onAddRow: (status?: string, extraCells?: Record<string, CellValue>) => Promise<void>;
  onMoveRow: (row: DatabaseRowRecord, columnId: string, value: string) => Promise<boolean>;
  onReorderCards: (nextOrder: string[]) => void;
  onSortByName: () => void;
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

function BoardCardPreview({
  row, title, pills, color,
}: {
  row: DatabaseRowRecord;
  title: string;
  pills: BoardCardPill[];
  color?: string;
}): React.ReactElement {
  return (
    <article className="board-card board-card-overlay" data-row-id={row.id} style={color ? { backgroundColor: color } : undefined}>
      <div className="board-card-title"><PageIcon name={row.icon ?? '📄'} size={17} /><span className="board-card-title-text">{title}</span></div>
      {pills.map((pill) => (
        <div className="board-card-pill-row" key={pill.id}>
          <span className={`board-card-pill${pill.tone ? ` database-status ${pill.tone}` : ''}`}>{pill.label}</span>
        </div>
      ))}
    </article>
  );
}

function SortableBoardCard({
  row, columnKey, children, color, onClick, onContextMenu,
}: {
  row: DatabaseRowRecord;
  columnKey: string;
  children: React.ReactNode;
  color?: string;
  onClick: () => void;
  onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
}): React.ReactElement {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.id,
    data: { rowId: row.id, columnKey } satisfies DragCardData,
  });
  const handlePointerDown = (event: React.PointerEvent<HTMLElement>): void => {
    if ((event.target as HTMLElement).closest('input, textarea, select, button, a, [contenteditable="true"]')) return;
    listeners?.onPointerDown?.(event);
  };
  return (
    <article
      ref={setNodeRef}
      className={`board-card${isDragging ? ' is-dragging' : ''}`}
      data-row-id={row.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ...(color ? { backgroundColor: color } : {}),
      }}
      {...attributes}
      {...listeners}
      onPointerDown={handlePointerDown}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest('input, select, button')) return;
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
    rows, groupColumn, optionOrder, viewType, titleColumn, subitems, childrenByParentRows, conditionalRowColors,
    renderTitle, cardActions, cardPropertyPills, openRow, onCardContextMenu, onAddRow, onMoveRow, onReorderCards, onSortByName,
  } = props;

  const [activeId, setActiveId] = useState<string | null>(null);
  const [overColumnKey, setOverColumnKey] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, string>>({});
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const [columnMenuAnchor, setColumnMenuAnchor] = useState<HTMLElement | null>(null);
  const pendingRef = useRef(0);

  const effectiveRows = useMemo(() => {
    if (!groupColumn || Object.keys(optimistic).length === 0) return rows;
    return rows.map((row) => optimistic[row.id] !== undefined
      ? { ...row, cells: { ...row.cells, [groupColumn.id]: optimistic[row.id]! } }
      : row);
  }, [rows, optimistic, groupColumn]);

  const boardColumns = useMemo(
    () => buildBoardColumns(effectiveRows, groupColumn, optionOrder),
    [effectiveRows, groupColumn, optionOrder],
  );
  const rowsByColumn = useMemo(
    () => boardRowsByColumn(effectiveRows, groupColumn, optionOrder),
    [effectiveRows, groupColumn, optionOrder],
  );
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const activeRow = activeId ? rowsById.get(activeId) : undefined;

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

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="board-scroll">
        <div className="board-view">
          {boardColumns.map((column, columnIndex) => {
            const columnRows = rowsByColumn.get(column.key) ?? [];
            const label = column.key === BOARD_ALL_COLUMN ? 'Items' : column.key || `No ${groupColumn?.name ?? 'value'}`;
            const [status, extraCells] = groupAssignmentFor(groupColumn, column.key);
            return (
              <BoardColumn
                key={column.key}
                columnKey={column.key}
                label={label}
                count={column.count}
                colorIndex={columnIndex % 4}
                highlighted={overColumnKey === column.key && activeId !== null}
                columnRows={columnRows}
                titleColumn={titleColumn}
                subitems={subitems}
                viewType={viewType}
                childrenByParentRows={childrenByParentRows}
                conditionalRowColors={conditionalRowColors}
                renderTitle={renderTitle}
                cardActions={cardActions}
                cardPropertyPills={cardPropertyPills}
                openRow={openRow}
                onCardContextMenu={onCardContextMenu}
                onAddRow={() => void onAddRow(status, extraCells)}
                menuOpen={columnMenu === column.key}
                menuAnchor={columnMenuAnchor}
                onMenuOpenChange={(open) => { if (!open) setColumnMenu(null); }}
                onOpenMenu={(element) => {
                  setColumnMenuAnchor(element);
                  setColumnMenu((current) => current === column.key ? null : column.key);
                }}
                onSortByName={onSortByName}
              />
            );
          })}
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
  columnKey, label, count, colorIndex, highlighted, columnRows, titleColumn, subitems, viewType, childrenByParentRows,
  conditionalRowColors, renderTitle, cardActions, cardPropertyPills, openRow, onCardContextMenu, onAddRow,
  menuOpen, menuAnchor, onMenuOpenChange, onOpenMenu, onSortByName,
}: {
  columnKey: string;
  label: string;
  count: number;
  colorIndex: number;
  highlighted: boolean;
  columnRows: DatabaseRowRecord[];
  titleColumn?: DatabaseColumn;
  subitems: SubitemSettings;
  viewType: SavedDatabaseView['type'];
  childrenByParentRows: Map<string, DatabaseRowRecord[]>;
  conditionalRowColors: Map<string, string>;
  renderTitle: (row: DatabaseRowRecord, card?: boolean) => React.ReactElement;
  cardActions: (row: DatabaseRowRecord) => React.ReactElement;
  cardPropertyPills: (row: DatabaseRowRecord, limit?: number) => BoardCardPill[];
  openRow: (row: DatabaseRowRecord) => void;
  onCardContextMenu: (row: DatabaseRowRecord, element: HTMLElement) => void;
  onAddRow: () => void;
  menuOpen: boolean;
  menuAnchor: HTMLElement | null;
  onMenuOpenChange: (open: boolean) => void;
  onOpenMenu: (element: HTMLElement) => void;
  onSortByName: () => void;
}): React.ReactElement {
  const { setNodeRef, isOver } = useDroppable({
    id: boardColumnDroppableId(columnKey),
    data: { columnKey },
  });
  return (
    <section ref={setNodeRef} className={`board-column${isOver || highlighted ? ' is-drop-target' : ''}`} aria-label={label}>
      <header className="board-column-header">
        <span className={`board-status-dot color-${colorIndex}`} />
        <strong dir="auto">{label}</strong>
        <span className="board-count">{count}</span>
        <button type="button" className="icon-button small" onClick={onAddRow} aria-label={`Add to ${label}`} title={`Add to ${columnKey}`}><Plus size={14} /></button>
        <button type="button" className="icon-button small" title="Column options" aria-label={`${columnKey} options`} onClick={(event) => onOpenMenu(event.currentTarget)}><MoreHorizontal size={14} /></button>
        {menuOpen && menuAnchor && (
          <NotionPopover
            open
            onOpenChange={onMenuOpenChange}
            anchor={menuAnchor}
            className="database-popover column-popover"
            side="bottom"
            align="end"
          >
            <button type="button" onClick={onAddRow}><Plus size={14} />Add card</button>
            <button type="button" onClick={() => { onSortByName(); onMenuOpenChange(false); }}><ArrowDownUp size={14} />Sort by name</button>
          </NotionPopover>
        )}
      </header>
      <SortableContext items={columnRows.map((row) => row.id)} strategy={verticalListSortingStrategy}>
        <div className="board-cards">
          {columnRows.map((row) => (
            <SortableBoardCard
              row={row}
              columnKey={columnKey}
              key={row.id}
              color={conditionalRowColors.get(row.id)}
              onClick={() => openRow(row)}
              onContextMenu={(event) => { event.preventDefault(); onCardContextMenu(row, event.currentTarget); }}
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
            </SortableBoardCard>
          ))}
          <button type="button" className="board-new-page" onClick={onAddRow}><Plus size={14} /><span>New page</span></button>
        </div>
      </SortableContext>
    </section>
  );
}
