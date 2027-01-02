import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { CellValue, DatabaseColumn, DatabaseDetail, DatabaseRecord, DatabaseRowRecord } from '../../../shared/types.js';
import { api } from '../../api';
import { DatabaseCell } from '../database-cells';
import { COLUMN_TYPE_ICONS, READ_ONLY_PROPERTY_TYPES, readOnlyCellValue } from '../database-shared';
import { WorkspacePopover } from '../RadixUI';
import { WorkspaceSelect } from '../WorkspaceSelect';
import { PropertyIconGlyph } from './PropertyIconPicker';

type PropertyColumnType = DatabaseColumn['type'];

const ADDABLE_PROPERTY_TYPES: Array<{ value: PropertyColumnType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'select', label: 'Select' },
  { value: 'multiSelect', label: 'Multi-select' },
  { value: 'status', label: 'Status' },
  { value: 'date', label: 'Date' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'url', label: 'URL' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'createdTime', label: 'Created time' },
  { value: 'lastEditedTime', label: 'Last edited time' },
];

function propertyGlyph(column: DatabaseColumn): React.ReactNode {
  const custom = PropertyIconGlyph({ icon: column.icon, size: 14 });
  if (custom) return custom;
  return COLUMN_TYPE_ICONS[column.type] ?? COLUMN_TYPE_ICONS.text;
}

export interface DatabaseRowPropertiesProps {
  pageId: string;
  parentPageId: string | null;
  hiddenInTree: boolean;
  locked: boolean;
  profileName?: string;
  databases: DatabaseRecord[];
  preferredDatabaseId?: string;
  onDatabaseChanged?: () => Promise<void>;
  onError: (message: string) => void;
}

/**
 * Notion-style database property rows rendered directly below a database item's
 * title inside Side Peek, Center Peek, or Full Page, with live bi-directional
 * sync back to all mounted DatabaseView instances.
 */
export function DatabaseRowProperties({
  pageId, parentPageId, hiddenInTree, locked, profileName, databases, preferredDatabaseId, onDatabaseChanged, onError,
}: DatabaseRowPropertiesProps): React.ReactElement | null {
  const [resolved, setResolved] = useState<{ detail: DatabaseDetail; row: DatabaseRowRecord } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<PropertyColumnType>('text');
  const [creating, setCreating] = useState(false);
  const addBtnRef = useRef<HTMLButtonElement>(null);
  const requestSeqRef = useRef(0);

  const loadRow = useCallback(async (): Promise<void> => {
    const seq = ++requestSeqRef.current;
    // Build candidate database ids in O(1) priority order:
    // 1) Explicit databaseId (e.g. opened from Side Peek / DatabaseView)
    // 2) Embedded database hosted on this row page's parentId
    // 3) Standalone databases (no host pageId) when the page is hiddenInTree
    const candidates: string[] = [];
    if (preferredDatabaseId) candidates.push(preferredDatabaseId);
    if (parentPageId) {
      for (const db of databases) {
        if (db.pageId === parentPageId && !candidates.includes(db.id)) candidates.push(db.id);
      }
    }
    if (hiddenInTree && candidates.length === 0) {
      for (const db of databases) {
        if (!db.pageId && !candidates.includes(db.id)) candidates.push(db.id);
      }
    }
    if (candidates.length === 0) {
      if (seq === requestSeqRef.current) setResolved(null);
      return;
    }
    for (const dbId of candidates) {
      try {
        const detail = await api.databases.get(dbId);
        if (seq !== requestSeqRef.current) return;
        const row = detail.rows.find((item) => item.pageId === pageId);
        if (row) {
          setResolved({ detail, row });
          return;
        }
      } catch {
        // Ignore deleted or inaccessible databases.
      }
    }
    if (seq === requestSeqRef.current) setResolved(null);
  }, [databases, hiddenInTree, pageId, parentPageId, preferredDatabaseId]);

  useEffect(() => {
    void loadRow();
  }, [loadRow]);

  useEffect(() => {
    const onDbUpdated = (event: Event): void => {
      const payload = (event as CustomEvent<{ databaseId?: string }>).detail;
      if (!payload?.databaseId) return;
      if (resolved && payload.databaseId !== resolved.detail.database.id && payload.databaseId !== preferredDatabaseId) return;
      void loadRow();
    };
    window.addEventListener('al-dafter:database-updated', onDbUpdated);
    return () => window.removeEventListener('al-dafter:database-updated', onDbUpdated);
  }, [loadRow, preferredDatabaseId, resolved]);

  if (!resolved) return null;
  const { detail, row } = resolved;
  const database = detail.database;
  const titleColumn = database.columns.find((col) => col.id === 'title') ?? database.columns[0];
  const propertyColumns = database.columns.filter((col) => col.id !== titleColumn?.id);

  const savePropertyCell = async (columnId: string, value: CellValue, expectedRevision: number): Promise<boolean> => {
    if (locked) return false;
    try {
      const latest = await api.databases.get(database.id);
      const latestRow = latest.rows.find((item) => item.id === row.id);
      if (!latestRow) return false;
      const rev = latestRow.revision === expectedRevision ? latestRow.revision : latestRow.revision;
      const updated = await api.databaseRows.update(latestRow.id, { ...latestRow.cells, [columnId]: value }, rev);
      setResolved((curr) => curr && curr.row.id === updated.id
        ? { ...curr, detail: { ...curr.detail, rows: curr.detail.rows.map((r) => r.id === updated.id ? updated : r) }, row: updated }
        : curr);
      window.dispatchEvent(new CustomEvent('al-dafter:database-updated', { detail: { databaseId: database.id } }));
      await onDatabaseChanged?.();
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      await loadRow();
      return false;
    }
  };

  const addOptionToColumn = async (columnId: string, option: string): Promise<void> => {
    const trimmed = option.trim();
    if (!trimmed || locked) return;
    try {
      const latest = await api.databases.get(database.id);
      const nextCols = latest.database.columns.map((col) => {
        if (col.id !== columnId) return col;
        const existing = col.options ?? [];
        if (existing.includes(trimmed)) return col;
        return { ...col, options: [...existing, trimmed] };
      });
      await api.databases.updateColumns(database.id, nextCols, latest.database.updatedAt);
      window.dispatchEvent(new CustomEvent('al-dafter:database-updated', { detail: { databaseId: database.id } }));
      await loadRow();
      await onDatabaseChanged?.();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const addProperty = async (): Promise<void> => {
    const name = newName.trim();
    if (!name || creating || locked) return;
    setCreating(true);
    try {
      const latest = await api.databases.get(database.id);
      const baseId = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'prop';
      let colId = baseId;
      let suffix = 2;
      while (latest.database.columns.some((c) => c.id === colId)) {
        colId = `${baseId}_${suffix++}`;
      }
      const nextColumn: DatabaseColumn = {
        id: colId,
        name,
        type: newType,
        ...(newType === 'status' ? { options: ['Not started', 'In progress', 'Done'] } : {}),
        ...(newType === 'select' || newType === 'multiSelect' ? { options: [] } : {}),
      };
      await api.databases.updateColumns(database.id, [...latest.database.columns, nextColumn], latest.database.updatedAt);
      setNewName('');
      setNewType('text');
      setAddOpen(false);
      window.dispatchEvent(new CustomEvent('al-dafter:database-updated', { detail: { databaseId: database.id } }));
      await loadRow();
      await onDatabaseChanged?.();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  };

  return (
    <section className="row-properties-panel" aria-label="Page properties">
      <div className="row-properties-list">
        {propertyColumns.map((column) => {
          const isReadOnly = locked || READ_ONLY_PROPERTY_TYPES.has(column.type);
          const readOnlyText = READ_ONLY_PROPERTY_TYPES.has(column.type)
            ? readOnlyCellValue(column, row)
            : locked
              ? String(row.cells[column.id] ?? '')
              : undefined;
          return (
            <div key={column.id} className="row-property-item" data-property-id={column.id}>
              <div className="row-property-label" title={column.name}>
                <span className="row-property-icon" aria-hidden="true">{propertyGlyph(column)}</span>
                <span className="row-property-name" dir="auto">{column.name}</span>
              </div>
              <div className="row-property-value">
                <DatabaseCell
                  column={column}
                  value={row.cells[column.id] ?? ''}
                  revision={row.revision}
                  compact
                  emptyPlaceholder="Empty"
                  readOnlyValue={isReadOnly ? (readOnlyText || 'Empty') : undefined}
                  onSave={(value, rev) => savePropertyCell(column.id, value, rev)}
                  onAddOption={addOptionToColumn}
                />
              </div>
            </div>
          );
        })}
      </div>
      {!locked && (
        <div className="row-properties-footer">
          <button
            ref={addBtnRef}
            type="button"
            className="row-property-add-btn"
            aria-expanded={addOpen}
            onClick={() => setAddOpen((open) => !open)}
          >
            <Plus size={14} aria-hidden="true" />
            <span>Add a property</span>
          </button>
          {addOpen && (
            <WorkspacePopover
              open
              onOpenChange={setAddOpen}
              anchor={addBtnRef.current ?? undefined}
              className="database-popover row-property-add-popover"
              role="dialog"
              ariaLabel="Add a property"
              side="bottom"
              align="start"
              mobileSheet
            >
              <div className="popover-title">New property</div>
              <div className="row-property-add-form">
                <input
                  autoFocus
                  value={newName}
                  placeholder="Property name"
                  aria-label="New property name"
                  onChange={(event) => setNewName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); void addProperty(); }
                    if (event.key === 'Escape') { event.preventDefault(); setAddOpen(false); }
                  }}
                />
                <WorkspaceSelect
                  aria-label="New property type"
                  value={newType}
                  onChange={(event) => setNewType(event.target.value as PropertyColumnType)}
                >
                  {ADDABLE_PROPERTY_TYPES.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </WorkspaceSelect>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!newName.trim() || creating}
                  onClick={() => void addProperty()}
                >
                  Add
                </button>
              </div>
            </WorkspacePopover>
          )}
        </div>
      )}
    </section>
  );
}
