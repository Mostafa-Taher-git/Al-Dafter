import { useMemo, useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowLeft, Eye, EyeOff, GripVertical, X } from 'lucide-react';
import type { DatabaseColumn } from '../../../shared/types.js';
import { COLUMN_TYPE_ICONS } from '../database-shared';

export interface PropertyVisibilityPanelProps {
  columns: DatabaseColumn[];
  titleColumnId?: string;
  hiddenColumnIds: ReadonlySet<string>;
  /** Visible columns in their persisted layout order. */
  orderedColumns: DatabaseColumn[];
  onToggleColumn: (columnId: string, hidden: boolean) => void;
  onHideAll: () => void;
  onShowAll: () => void;
  onReorderColumns: (activeId: string, overId: string) => void;
  onBack: () => void;
  onClose?: () => void;
}

function PropertyRow({
  column, hidden, canHide, onToggle,
}: {
  column: DatabaseColumn;
  hidden: boolean;
  canHide: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <div className={`pv-row${hidden ? ' is-hidden' : ''}`}>
      <span className="pv-icon" aria-hidden="true">{COLUMN_TYPE_ICONS[column.type] ?? COLUMN_TYPE_ICONS.text}</span>
      <span className="pv-name">{column.name}</span>
      <button
        type="button"
        className="pv-eye"
        aria-label={hidden ? `Show ${column.name}` : `Hide ${column.name}`}
        title={canHide ? (hidden ? 'Show in view' : 'Hide in view') : 'This property cannot be hidden'}
        disabled={!canHide && !hidden}
        onClick={onToggle}
      >{hidden ? <EyeOff size={14} /> : <Eye size={14} />}</button>
    </div>
  );
}

function SortablePropertyRow(props: PropertyVisibilityPanelProps & { column: DatabaseColumn }): React.ReactElement {
  const { column, ...rest } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: column.id });
  return (
    <div
      ref={setNodeRef}
      className={`pv-sortable${isDragging ? ' is-dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
    >
      <button type="button" className="pv-drag" aria-label={`Reorder ${column.name}`} {...attributes} {...listeners}><GripVertical size={13} /></button>
      <PropertyRow column={column} hidden={false} canHide={column.id !== rest.titleColumnId} onToggle={() => rest.onToggleColumn(column.id, true)} />
    </div>
  );
}

/**
 * Notion `Show or hide properties` panel: search, shown/hidden sections with
 * bulk actions, eye toggles and dnd-kit row reordering persisted through
 * `mutateColumns(...)`.
 */
export function PropertyVisibilityPanel(props: PropertyVisibilityPanelProps): React.ReactElement {
  const { columns, hiddenColumnIds, orderedColumns, onToggleColumn, onHideAll, onShowAll, onReorderColumns, onBack, onClose } = props;
  const [query, setQuery] = useState('');
  const normalized = query.trim().toLowerCase();
  const matches = (column: DatabaseColumn): boolean => !normalized || column.name.toLowerCase().includes(normalized);
  const shown = orderedColumns.filter(matches);
  const hidden = columns.filter((column) => hiddenColumnIds.has(column.id) && matches(column));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const shownIds = useMemo(() => shown.map((column) => column.id), [shown]);

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    onReorderColumns(String(active.id), String(over.id));
  };

  return (
    <div className="property-visibility-panel">
      <div className="view-settings-subheader">
        <button type="button" className="icon-button small" aria-label="Back to view settings" onClick={onBack}><ArrowLeft size={15} /></button>
        <strong>Property visibility</strong>
        {onClose && <button type="button" className="icon-button small view-settings-close" aria-label="Close property visibility" onClick={onClose}><X size={14} /></button>}
      </div>
      <div className="pv-search">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search for a property..."
          aria-label="Search for a property"
        />
      </div>
      <div className="pv-section-head">
        <span>Shown in table</span>
        <button type="button" onClick={onHideAll}>Hide all</button>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={shownIds} strategy={verticalListSortingStrategy}>
          <div className="pv-list">
            {shown.map((column) => (
              <SortablePropertyRow
                key={column.id}
                {...props}
                column={column}
              />
            ))}
            {shown.length === 0 && <div className="pv-empty">No properties match.</div>}
          </div>
        </SortableContext>
      </DndContext>
      {hidden.length > 0 && (
        <>
          <div className="pv-section-head">
            <span>Hidden in table</span>
            <button type="button" onClick={onShowAll}>Show all</button>
          </div>
          <div className="pv-list">
            {hidden.map((column) => (
              <PropertyRow key={column.id} column={column} hidden canHide onToggle={() => onToggleColumn(column.id, false)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
