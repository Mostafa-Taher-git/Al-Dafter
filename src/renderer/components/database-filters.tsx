import { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { DatabaseColumn, DatabaseFilterGroup, DatabaseFilterRule } from '../../shared/types.js';
import {
  COLUMN_TYPE_ICONS, FILTER_OPERATOR_LABELS, PROPERTY_TYPES, PROPERTY_TYPE_LABELS, READ_ONLY_PROPERTY_TYPES,
  columnWidth, filterOperators,
} from './database-shared';
import { ConfirmDialog } from './ConfirmDialog';
import type { FilterOperator } from './database-shared';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';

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
  const [typeQuery, setTypeQuery] = useState('');
  const anchor = {
    getBoundingClientRect: () => ({ x: position.left, y: position.top, top: position.top, left: position.left, right: position.left, bottom: position.top, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect,
  };
  const options = draft.options ?? [];
  const supportsOptions = draft.type === 'status' || draft.type === 'select' || draft.type === 'multiSelect';
  const isNew = !draft.id;
  // Notion's 2-column picker order (row-major): Text/Number, Select/Multi-select…
  const pickerTypes: DatabaseColumn['type'][] = [
    'text', 'number', 'select', 'multiSelect', 'status', 'date', 'checkbox', 'filesMedia',
    'phone', 'url', 'relation', 'email', 'formula', 'rollup', 'id', 'lastEditedTime', 'createdTime',
  ];
  const applyType = (type: DatabaseColumn['type']): void => {
    onChange({
      ...draft,
      type,
      format: type === 'number' ? (draft.format ?? 'number') : undefined,
      ...(type === 'status' || type === 'select' || type === 'multiSelect' ? { options: options.length > 0 ? options : ['Option 1'] } : { options: undefined }),
    });
  };
  const visiblePickerTypes = pickerTypes.filter((type) => !typeQuery.trim() || PROPERTY_TYPE_LABELS[type].toLowerCase().includes(typeQuery.trim().toLowerCase()));
  const addOption = (): void => {
    const value = optionDraft.trim();
    if (!value || options.includes(value)) return;
    onChange({ ...draft, options: [...options, value] });
    setOptionDraft('');
  };
  return (
    <WorkspacePopover
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      anchor={anchor}
      className="property-editor"
      role="dialog"
      ariaLabel="Property settings"
      side="bottom"
      align="start"
      mobileSheet
    >
      <div className="property-editor-header">
        <strong className="property-editor-title">{isNew ? 'New property' : 'Edit property'}</strong>
        <button type="button" className="icon-button small property-editor-close" aria-label="Close property settings" onClick={onClose}><X size={14} /></button>
      </div>
      {isNew && (
        <>
          <div className="property-picker-name">
            <span className="property-picker-name-icon" aria-hidden="true">{COLUMN_TYPE_ICONS[draft.type]}</span>
            <input
              autoFocus={shouldAutoFocusInput()}
              value={draft.name}
              placeholder="Type property name..."
              aria-label="Property name"
              onChange={(event) => onChange({ ...draft, name: event.target.value })}
            />
          </div>
          <div className="property-type-heading">Select type</div>
          <div className="property-type-search">
            <Search size={13} aria-hidden="true" />
            <input value={typeQuery} onChange={(event) => setTypeQuery(event.target.value)} placeholder="Search types" aria-label="Filter types" />
          </div>
          <div className="property-type-grid" role="group" aria-label="Type choices">
            {visiblePickerTypes.map((type) => (
              <button
                key={type}
                type="button"
                className={`property-type-item${draft.type === type ? ' is-active' : ''}`}
                aria-pressed={draft.type === type}
                onClick={() => applyType(type)}
              >
                {COLUMN_TYPE_ICONS[type]}<span>{PROPERTY_TYPE_LABELS[type]}</span>
              </button>
            ))}
          </div>
          <div className="menu-separator" />
        </>
      )}
      {!isNew && (
        <label>Name<input autoFocus={shouldAutoFocusInput()} value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} aria-label="Property name" /></label>
      )}
      <label>Type<WorkspaceSelect value={draft.type} onChange={(event) => applyType(event.target.value as DatabaseColumn['type'])} aria-label="Property type">
        {PROPERTY_TYPES.map((type) => <option key={type} value={type}>{PROPERTY_TYPE_LABELS[type]}</option>)}
      </WorkspaceSelect></label>
      {draft.type === 'number' && (
        <label>Format<WorkspaceSelect value={draft.format ?? 'number'} onChange={(event) => onChange({ ...draft, format: event.target.value as NonNullable<DatabaseColumn['format']> })} aria-label="Number format">
          <option value="number">Number</option>
          <option value="percent">Percent</option>
          <option value="currency">Currency (USD)</option>
        </WorkspaceSelect></label>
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
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete this property for everyone on ${databaseName?.trim() || 'this database'}?`}
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => { setConfirmDelete(false); onDelete(); }}
        />
      )}
    </WorkspacePopover>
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
        <WorkspaceSelect aria-label="Filter group logic" value={group.mode} onChange={(event) => onChange({ ...group, mode: event.target.value === 'or' ? 'or' : 'and' })}>
          <option value="and">AND</option><option value="or">OR</option>
        </WorkspaceSelect>
        <button type="button" onClick={() => onChange({ ...group, rules: [...group.rules, { id: `filter-${crypto.randomUUID()}`, columnId: columns[0]?.id ?? 'title', operator: columns[0]?.type === 'text' ? 'contains' : 'is', value: '' }] })}><Plus size={13} />Add filter</button>
        {depth < 3 && <button type="button" onClick={() => onChange({ ...group, groups: [...group.groups, { id: `group-${crypto.randomUUID()}`, mode: 'or', rules: [], groups: [] }] })}><Plus size={13} />Add group</button>}
      </div>
      {group.rules.map((rule) => {
        const column = columns.find((item) => item.id === rule.columnId);
        const operators = filterOperators(column);
        return (
          <div className="filter-rule" key={rule.id}>
            <WorkspaceSelect aria-label="Filter property" value={rule.columnId} onChange={(event) => {
              const nextColumn = columns.find((item) => item.id === event.target.value);
              updateRule(rule.id, { columnId: event.target.value, operator: nextColumn?.type === 'text' ? 'contains' : 'is', value: '' });
            }}>
              {columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </WorkspaceSelect>
            <WorkspaceSelect aria-label="Filter operator" value={rule.operator} onChange={(event) => updateRule(rule.id, { operator: event.target.value as FilterOperator })}>
              {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
            </WorkspaceSelect>
            {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
              column?.type === 'status' || column?.type === 'select' || column?.type === 'multiSelect' ? (
                <WorkspaceSelect aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option>
                  {(column.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </WorkspaceSelect>
              ) : column?.type === 'checkbox' ? (
                <WorkspaceSelect aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option><option value="true">Checked</option><option value="false">Unchecked</option>
                </WorkspaceSelect>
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
