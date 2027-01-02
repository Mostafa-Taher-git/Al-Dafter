import { useMemo } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Eye, EyeOff, GripVertical, X } from 'lucide-react';
import type { DatabaseColumn } from '../../../shared/types.js';
import { WorkspaceSelect } from '../WorkspaceSelect';
import {
  BOARD_ALL_COLUMN,
  arrayMove,
  normalizeColumnColors,
  resolveColumnColor,
  type BoardColorName,
  type BoardColumnGroup,
  type GroupSortMode,
} from './database-dnd';

export interface DatabaseGroupPanelProps {
  columns: DatabaseColumn[];
  groupColumn?: DatabaseColumn;
  groupBy?: string;
  groupSort: GroupSortMode;
  hideEmptyGroups: boolean;
  colorColumns: boolean;
  isBoardView: boolean;
  groups: BoardColumnGroup[];
  hiddenGroups: readonly string[];
  columnColors?: Record<string, string>;
  onSelectGroupBy: (columnId: string) => void;
  onChangeGroupSort: (sort: GroupSortMode) => void;
  onToggleHideEmpty: (next: boolean) => void;
  onToggleColorColumns: (next: boolean) => void;
  onToggleGroupHidden: (groupKey: string, hidden: boolean) => void;
  onHideAllGroups: () => void;
  onShowAllGroups: () => void;
  onReorderGroups: (nextOrder: string[]) => void;
  onRemoveGrouping: () => void;
  onClose: () => void;
}

const EMPTY_BUCKET_SENTINEL = '__ws_empty_group__';
const toSortableId = (key: string): string => (key === '' ? EMPTY_BUCKET_SENTINEL : `grp:${key}`);
const fromSortableId = (id: string): string => (id === EMPTY_BUCKET_SENTINEL ? '' : id.startsWith('grp:') ? id.slice(4) : id);

function GroupToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="view-settings-toggle group-panel-toggle"
      onClick={() => onChange(!checked)}
    >
      <span>{label}</span>
      <span className="view-settings-switch" aria-hidden="true" />
    </button>
  );
}

function SortableGroupItem({
  group,
  hidden,
  color,
  onToggleHidden,
}: {
  group: BoardColumnGroup;
  hidden: boolean;
  color: BoardColorName;
  onToggleHidden: () => void;
}): React.ReactElement {
  const sortableId = toSortableId(group.key);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: sortableId });
  const isEmptyBucket = group.key === '';
  return (
    <div
      ref={setNodeRef}
      className={`group-panel-item${hidden ? ' is-hidden' : ''}${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      data-group-key={group.key}
    >
      <button
        type="button"
        className="group-panel-drag"
        aria-label={`Reorder group ${group.label}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={13} />
      </button>
      <div className="group-panel-label-wrap">
        {isEmptyBucket ? (
          <span className="group-panel-empty-label" dir="auto">{group.label}</span>
        ) : (
          <span className={`board-column-pill board-color-${color}`}>
            <strong dir="auto">{group.label}</strong>
          </span>
        )}
        <span className="group-panel-count">{group.count}</span>
      </div>
      <button
        type="button"
        className="group-panel-eye"
        aria-label={hidden ? `Show group ${group.label}` : `Hide group ${group.label}`}
        title={hidden ? 'Show group' : 'Hide group'}
        onClick={onToggleHidden}
      >
        {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
    </div>
  );
}

/**
 * Full Notion-grade `Group` panel: Group by, Sort, Hide empty groups,
 * Color columns, Hide all / Show all, and drag-reorderable per-group visibility.
 */
export function DatabaseGroupPanel({
  columns,
  groupColumn,
  groupBy,
  groupSort,
  hideEmptyGroups,
  colorColumns,
  isBoardView,
  groups,
  hiddenGroups,
  columnColors,
  onSelectGroupBy,
  onChangeGroupSort,
  onToggleHideEmpty,
  onToggleColorColumns,
  onToggleGroupHidden,
  onHideAllGroups,
  onShowAllGroups,
  onReorderGroups,
  onRemoveGrouping,
  onClose,
}: DatabaseGroupPanelProps): React.ReactElement {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const normalizedColors = useMemo(() => normalizeColumnColors(columnColors), [columnColors]);
  const hiddenSet = useMemo(() => new Set(hiddenGroups), [hiddenGroups]);
  const managedGroups = useMemo(
    () => groups.filter((group) => group.key !== BOARD_ALL_COLUMN),
    [groups],
  );
  const sortableIds = useMemo(() => managedGroups.map((group) => toSortableId(group.key)), [managedGroups]);
  const allHidden = managedGroups.length > 0 && managedGroups.every((group) => hiddenSet.has(group.key));

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromKey = fromSortableId(String(active.id));
    const toKey = fromSortableId(String(over.id));
    const keys = managedGroups.map((group) => group.key);
    const fromIdx = keys.indexOf(fromKey);
    const toIdx = keys.indexOf(toKey);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    onReorderGroups(arrayMove(keys, fromIdx, toIdx));
  };

  return (
    <div className="group-panel">
      <div className="group-panel-header">
        <strong>Group</strong>
        <button
          type="button"
          className="icon-button small"
          aria-label="Close group panel"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>

      <div className="group-panel-rows">
        <label className="group-panel-row">
          <span>Group by</span>
          <WorkspaceSelect
            aria-label="Group property"
            value={groupBy ?? ''}
            onChange={(event) => onSelectGroupBy(event.target.value)}
          >
            <option value="">None</option>
            {columns.map((column) => (
              <option key={column.id} value={column.id}>{column.name}</option>
            ))}
          </WorkspaceSelect>
        </label>

        {groupColumn && (
          <label className="group-panel-row">
            <span>Sort</span>
            <WorkspaceSelect
              aria-label="Group sort"
              value={groupSort}
              onChange={(event) => onChangeGroupSort(event.target.value as GroupSortMode)}
            >
              <option value="manual">Manual</option>
              <option value="asc">Alphabetical</option>
              <option value="desc">Reverse alphabetical</option>
            </WorkspaceSelect>
          </label>
        )}
      </div>

      {groupColumn && (
        <>
          <div className="group-panel-toggles">
            <GroupToggleRow
              label="Hide empty groups"
              checked={hideEmptyGroups}
              onChange={onToggleHideEmpty}
            />
            {isBoardView && (
              <GroupToggleRow
                label="Color columns"
                checked={colorColumns}
                onChange={onToggleColorColumns}
              />
            )}
          </div>

          <div className="menu-separator" />

          <div className="group-panel-section-head">
            <span>Groups</span>
            {managedGroups.length > 0 && (
              <button
                type="button"
                className="group-panel-bulk-link"
                onClick={() => { if (allHidden) onShowAllGroups(); else onHideAllGroups(); }}
              >
                {allHidden ? 'Show all' : 'Hide all'}
              </button>
            )}
          </div>

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
              <div className="group-panel-list" role="list" aria-label="Groups">
                {managedGroups.map((group) => {
                  const color = group.key === '' ? 'default' : resolveColumnColor(normalizedColors, group.key, colorColumns);
                  const hidden = hiddenSet.has(group.key);
                  return (
                    <SortableGroupItem
                      key={toSortableId(group.key)}
                      group={group}
                      hidden={hidden}
                      color={color}
                      onToggleHidden={() => onToggleGroupHidden(group.key, !hidden)}
                    />
                  );
                })}
                {managedGroups.length === 0 && (
                  <div className="group-panel-empty">No groups yet.</div>
                )}
              </div>
            </SortableContext>
          </DndContext>

          <div className="menu-separator" />
          <button type="button" className="group-panel-remove" onClick={onRemoveGrouping}>
            <X size={13} />
            <span>Remove grouping</span>
          </button>
        </>
      )}
    </div>
  );
}
