import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, X } from 'lucide-react';
import type { DatabaseColumn, DatabaseFilterGroup, DatabaseFilterRule } from '../../shared/types.js';
import {
  FILTER_OPERATOR_LABELS, PROPERTY_TYPES, PROPERTY_TYPE_LABELS, READ_ONLY_PROPERTY_TYPES,
  columnWidth, filterOperators,
} from './database-shared';
import { ConfirmDialog } from './ConfirmDialog';
import type { FilterOperator } from './database-shared';
import { NotionSelect } from './NotionSelect';

export function PropertyEditor({
  draft, onChange, onSave, onDelete, onClose, position, canDelete, databaseName, freeze, visibility,
}: {
  draft: DatabaseColumn;
  onChange: (column: DatabaseColumn) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
  position: { left: number; top: number };
  canDelete: boolean;
  databaseName?: string;
  /** A→Z "Freeze columns" (help/views-filters-and-sorts#freeze-column) — table only. */
  freeze?: { frozen: boolean; onFreeze: () => void; onUnfreeze: () => void };
  /** A→Z "Property visibility" — hide this property in the current table view. */
  visibility?: { hidden: boolean; onToggle: () => void };
}): React.ReactElement {
  const [optionDraft, setOptionDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = editorRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const left = Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - rect.width - 12));
    const top = Math.min(Math.max(12, rect.top), Math.max(12, window.innerHeight - rect.height - 12));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
  }, []);
  const options = draft.options ?? [];
  const supportsOptions = draft.type === 'status' || draft.type === 'select' || draft.type === 'multiSelect';
  const addOption = (): void => {
    const value = optionDraft.trim();
    if (!value || options.includes(value)) return;
    onChange({ ...draft, options: [...options, value] });
    setOptionDraft('');
  };
  return createPortal(
    <>
    <div ref={editorRef} className="property-editor" role="dialog" aria-label="Property settings" style={position}>
      <div className="property-editor-title">{draft.id ? 'Edit property' : 'New property'}</div>
      <label>Name<input autoFocus value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} aria-label="Property name" /></label>
      <label>Type<NotionSelect value={draft.type} onChange={(event) => {
        const type = event.target.value as DatabaseColumn['type'];
        onChange({ ...draft, type, format: type === 'number' ? (draft.format ?? 'number') : undefined, ...(type === 'status' || type === 'select' || type === 'multiSelect' ? { options: options.length > 0 ? options : ['Option 1'] } : { options: undefined }) });
      }} aria-label="Property type">
        {PROPERTY_TYPES.map((type) => <option key={type} value={type}>{PROPERTY_TYPE_LABELS[type]}</option>)}
      </NotionSelect></label>
      {draft.type === 'number' && (
        <label>Format<NotionSelect value={draft.format ?? 'number'} onChange={(event) => onChange({ ...draft, format: event.target.value as NonNullable<DatabaseColumn['format']> })} aria-label="Number format">
          <option value="number">Number</option>
          <option value="percent">Percent</option>
          <option value="currency">Currency (USD)</option>
        </NotionSelect></label>
      )}
      {draft.id && draft.id !== 'title' && (
        <label>Default value<input value={draft.default === undefined || draft.default === null ? '' : String(draft.default)} placeholder="None" aria-label="Default value" onChange={(event) => {
          const raw = event.target.value;
          const parsed = raw === '' ? undefined : draft.type === 'number' && Number.isFinite(Number(raw)) ? Number(raw) : raw;
          onChange({ ...draft, default: parsed });
        }} /></label>
      )}
      {supportsOptions && (
        <div className="property-options">
          <span>Options</span>
          <div className="property-option-list">
            {options.map((option) => <div key={option} className="property-option"><span>{option}</span><button type="button" aria-label={`Remove ${option}`} onClick={() => onChange({ ...draft, options: options.filter((item) => item !== option) })}><X size={12} /></button></div>)}
          </div>
          <div className="property-option-add"><input value={optionDraft} onChange={(event) => setOptionDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addOption(); } }} placeholder="Type a new option…" aria-label="New option name" /><button type="button" onClick={addOption} aria-label="Add option"><Plus size={13} /></button></div>
        </div>
      )}
      {!READ_ONLY_PROPERTY_TYPES.has(draft.type) && <label>Width<input type="number" min={80} max={600} value={draft.width ?? columnWidth(draft)} onChange={(event) => onChange({ ...draft, width: Math.max(80, Math.min(600, Number(event.target.value) || 80)) })} aria-label="Property width" /></label>}
      {visibility && (
        <div className="property-freeze-actions">
          <button type="button" onClick={visibility.onToggle} aria-label={visibility.hidden ? 'Show property in this view' : 'Hide property in this view'}>
            {visibility.hidden ? 'Show property in this view' : 'Hide property in this view'}
          </button>
        </div>
      )}
      {freeze && draft.id ? (
        <div className="property-freeze-actions">
          {freeze.frozen
            ? <button type="button" onClick={freeze.onUnfreeze}>Unfreeze column</button>
            : <button type="button" onClick={freeze.onFreeze}>Freeze up to column</button>}
        </div>
      ) : null}
      <div className="property-editor-actions">
        {canDelete && <button type="button" className="danger-menu-item" onClick={() => setConfirmDelete(true)}>Delete property</button>}
        <button type="button" className="primary-button" disabled={!draft.name.trim()} onClick={onSave}>Save</button>
      </div>
      <button type="button" className="property-editor-close" aria-label="Close property settings" onClick={onClose}><X size={14} /></button>
    </div>
    {confirmDelete && (
      <ConfirmDialog
        title={`Delete this property for everyone on ${databaseName?.trim() || 'this database'}?`}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => { setConfirmDelete(false); onDelete(); }}
      />
    )}
    </>,
    document.body,
  );
}

export function FilterGroupEditor({ group, columns, onChange, depth = 0 }: {
  group: DatabaseFilterGroup;
  columns: DatabaseColumn[];
  onChange: (group: DatabaseFilterGroup) => void;
  depth?: number;
}): React.ReactElement {
  const updateRule = (id: string, patch: Partial<DatabaseFilterRule>): void => {
    onChange({ ...group, rules: group.rules.map((rule) => rule.id === id ? { ...rule, ...patch } : rule) });
  };
  return (
    <div className={`filter-group depth-${depth}`}>
      <div className="filter-group-header">
        <NotionSelect aria-label="Filter group logic" value={group.mode} onChange={(event) => onChange({ ...group, mode: event.target.value === 'or' ? 'or' : 'and' })}>
          <option value="and">AND</option><option value="or">OR</option>
        </NotionSelect>
        <button type="button" onClick={() => onChange({ ...group, rules: [...group.rules, { id: `filter-${crypto.randomUUID()}`, columnId: columns[0]?.id ?? 'title', operator: columns[0]?.type === 'text' ? 'contains' : 'is', value: '' }] })}><Plus size={13} />Add filter</button>
        {depth < 3 && <button type="button" onClick={() => onChange({ ...group, groups: [...group.groups, { id: `group-${crypto.randomUUID()}`, mode: 'or', rules: [], groups: [] }] })}><Plus size={13} />Add group</button>}
      </div>
      {group.rules.map((rule) => {
        const column = columns.find((item) => item.id === rule.columnId);
        const operators = filterOperators(column);
        return (
          <div className="filter-rule" key={rule.id}>
            <NotionSelect aria-label="Filter property" value={rule.columnId} onChange={(event) => {
              const nextColumn = columns.find((item) => item.id === event.target.value);
              updateRule(rule.id, { columnId: event.target.value, operator: nextColumn?.type === 'text' ? 'contains' : 'is', value: '' });
            }}>
              {columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </NotionSelect>
            <NotionSelect aria-label="Filter operator" value={rule.operator} onChange={(event) => updateRule(rule.id, { operator: event.target.value as FilterOperator })}>
              {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
            </NotionSelect>
            {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
              column?.type === 'status' || column?.type === 'select' || column?.type === 'multiSelect' ? (
                <NotionSelect aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option>
                  {(column.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </NotionSelect>
              ) : column?.type === 'checkbox' ? (
                <NotionSelect aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option><option value="true">Checked</option><option value="false">Unchecked</option>
                </NotionSelect>
              ) : (
                <input aria-label="Filter value" type={column?.type === 'date' ? 'date' : column?.type === 'number' ? 'number' : 'text'} value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })} placeholder="Value" />
              )
            )}
            <button type="button" className="filter-remove" aria-label="Remove filter" onClick={() => onChange({ ...group, rules: group.rules.filter((item) => item.id !== rule.id) })}><X size={13} /></button>
          </div>
        );
      })}
      {group.groups.map((child) => (
        <FilterGroupEditor key={child.id} group={child} columns={columns} depth={depth + 1}
          onChange={(next) => onChange({ ...group, groups: group.groups.map((item) => item.id === child.id ? next : item) })} />
      ))}
    </div>
  );
}

export function FragmentRows({ groupLabel, columnCount, children }: {
  groupLabel: string;
  columnCount: number;
  children: React.ReactNode;
}): React.ReactElement {
  return <>{groupLabel && <tr className="table-group-row"><td colSpan={columnCount}>{groupLabel}</td></tr>}{children}</>;
}
