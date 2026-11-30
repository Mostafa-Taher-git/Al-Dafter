import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp, CalendarDays, Check, ChevronDown, Columns3, FileText, Filter, GalleryHorizontal, List,
  MoreHorizontal, Plus, Search, Table2, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import {
  aggregateRows, dateRange, evaluateFilterGroup, filterGroupFromRules, flattenFilterRules,
  groupDatabaseRows, normalizeFilterGroup, normalizeSorts, sortDatabaseRows,
} from '../../shared/database-query.js';
import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseDetail, DatabaseFilterGroup,
  DatabaseFilterOperator, DatabaseFilterRule, DatabaseRowRecord, DatabaseRowTemplate,
  DatabaseSort, DatabaseViewType,
} from '../../shared/types.js';
import { AssetImage } from '../assets';
import { PageIcon } from './PageIcon';

interface Props {
  databaseId: string;
  embedded?: boolean;
  onError: (message: string) => void;
  onChanged: () => Promise<void>;
  onOpenPage?: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center') => void;
}

type FilterOperator = DatabaseFilterOperator;

interface SavedDatabaseView {
  id: string;
  name: string;
  type: DatabaseViewType;
  config: Record<string, unknown>;
  filters?: DatabaseFilterRule[];
  filterGroup?: DatabaseFilterGroup;
  sorts?: DatabaseSort[];
}

const VIEW_ICONS: Record<DatabaseViewType, React.ReactNode> = {
  table: <Table2 size={14} />,
  board: <Columns3 size={14} />,
  gallery: <GalleryHorizontal size={14} />,
  list: <List size={14} />,
  calendar: <CalendarDays size={14} />,
  timeline: <CalendarDays size={14} />,
};

const PROPERTY_TYPES: DatabaseColumn['type'][] = [
  'text', 'number', 'select', 'multiSelect', 'status', 'date', 'person', 'filesMedia', 'checkbox',
  'url', 'phone', 'email', 'relation', 'rollup', 'formula', 'button', 'id', 'place',
  'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy',
];

const PROPERTY_TYPE_LABELS: Record<DatabaseColumn['type'], string> = {
  text: 'Text', number: 'Number', select: 'Select', multiSelect: 'Multi-select', status: 'Status', date: 'Date',
  person: 'Person', filesMedia: 'Files & media', checkbox: 'Checkbox', url: 'URL', phone: 'Phone', email: 'Email',
  relation: 'Relation', rollup: 'Rollup', formula: 'Formula', button: 'Button', id: 'ID', place: 'Place',
  createdTime: 'Created time', lastEditedTime: 'Last edited time', createdBy: 'Created by', lastEditedBy: 'Last edited by',
};

const READ_ONLY_PROPERTY_TYPES = new Set<DatabaseColumn['type']>(['rollup', 'formula', 'button', 'id', 'createdTime', 'lastEditedTime', 'createdBy', 'lastEditedBy']);

function columnWidth(column: DatabaseColumn): number {
  return Math.max(120, column.width ?? (column.type === 'checkbox' ? 120 : column.type === 'date' ? 160 : column.type === 'status' || column.type === 'select' ? 200 : column.id === 'title' ? 280 : 200));
}

function readOnlyCellValue(column: DatabaseColumn, row: DatabaseRowRecord): string {
  if (column.type === 'id') return row.id;
  if (column.type === 'createdTime') return new Date(row.createdAt).toLocaleString();
  if (column.type === 'lastEditedTime') return new Date(row.updatedAt).toLocaleString();
  if (column.type === 'createdBy' || column.type === 'lastEditedBy') return 'You';
  if (column.type === 'formula') return column.options?.[0] ?? '—';
  if (column.type === 'button') return 'Button';
  return '—';
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function calendarDays(month: Date, showWeekends: boolean): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const days = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
  return showWeekends ? days : days.filter((day) => day.getDay() !== 0 && day.getDay() !== 6);
}

function statusClass(value: CellValue): string {
  return `status-${String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/** Bug E: `Nov 30, 2026` formatting; blank when unset (never `mm/dd/yyyy`). */
export function formatCellDate(value: CellValue): string {
  if (value === null || value === undefined || value === '') return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  const date = match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Notion-style option picker: clean pill badge (no native `<select>` arrows) + popover + option creation. */
function StatusSelect({
  column, draft, disabled, statusSaveFailed, compact, onFocus, onBlur, onChoose, onAddOption,
}: {
  column: DatabaseColumn; draft: string; disabled: boolean; statusSaveFailed: boolean; compact: boolean;
  onFocus: () => void; onBlur: () => void; onChoose: (value: string) => void; onAddOption?: (value: string) => Promise<void> | void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [newOption, setNewOption] = useState('');
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const options = column.options ?? [];

  const place = (): void => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 240;
    const height = Math.min(320, 64 + options.length * 30);
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const top = rect.bottom + 4 + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : rect.bottom + 4;
    setPosition({ left, top });
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', place);
    return () => { document.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('resize', place); };
  }, [open]);

  const addOption = async (): Promise<void> => {
    const value = newOption.trim();
    if (!value) return;
    if (!options.includes(value)) await onAddOption?.(value);
    onChoose(value);
    setNewOption('');
    setOpen(false);
  };

  return (
    <span ref={rootRef} className="status-select-wrap">
      <button
        ref={triggerRef}
        type="button"
        className={`database-status status-select-trigger ${statusClass(draft)} ${compact ? 'is-compact' : ''} ${statusSaveFailed ? 'has-save-error' : ''}`}
        aria-label={column.name}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        title={statusSaveFailed ? 'Status could not be saved. Leave this field to retry.' : undefined}
        aria-invalid={statusSaveFailed}
        onFocus={onFocus}
        onBlur={onBlur}
        onClick={() => { if (!open) place(); setOpen((value) => !value); }}
      ><span className="status-pill-label">{draft || '—'}</span><ChevronDown size={12} aria-hidden="true" /></button>
      {open && createPortal(
        <span ref={popoverRef} className="status-select-popover" role="listbox" aria-label={`${column.name} options`} style={{ left: position.left, top: position.top }}>
          <button type="button" role="option" aria-selected={draft === ''} className="status-select-option" onClick={() => { onChoose(''); setOpen(false); }}>—</button>
          {options.map((option) => (
            <button type="button" role="option" key={option} aria-selected={draft === option} className="status-select-option" onClick={() => { onChoose(option); setOpen(false); }}>
              <span className={`status-pill ${statusClass(option)}`}>{option}</span>{draft === option && <Check size={13} />}
            </button>
          ))}
          <span className="status-select-create">
            <input
              value={newOption}
              onChange={(event) => setNewOption(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void addOption(); } }}
              placeholder="Type a new option…"
              aria-label="Create new option"
            />
            {newOption.trim() && <button type="button" onClick={() => void addOption()} aria-label="Add option"><Plus size={13} /></button>}
          </span>
        </span>,
        document.body,
      )}
    </span>
  );
}

/** Clean date cell + Notion calendar popover; blank when unset. */
function DateCell({ value, onSave }: { value: CellValue; onSave: (value: string) => void }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  });
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const current = formatCellDate(value);
  const selectedMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  const selectedKey = selectedMatch ? `${selectedMatch[1]}-${selectedMatch[2]}-${selectedMatch[3]}` : '';

  const place = (): void => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = 252;
    const height = 330;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const top = rect.bottom + 4 + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 4) : rect.bottom + 4;
    setPosition({ left, top });
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popoverRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', place);
    return () => { document.removeEventListener('pointerdown', onPointerDown); window.removeEventListener('resize', place); };
  }, [open]);

  return (
    <span ref={rootRef} className="date-cell-wrap">
      <button ref={triggerRef} type="button" className={`database-date-trigger ${current ? '' : 'is-empty'}`} aria-label="Date" aria-haspopup="dialog" aria-expanded={open} onClick={() => { if (!open) place(); setOpen((value) => !value); }}>
        {current ? <span className="database-date-value">{current}</span> : <span className="database-date-empty" aria-hidden="true" />}
      </button>
      {open && createPortal(
        <span ref={popoverRef} className="date-cell-popover" role="dialog" aria-label="Pick a date" style={{ left: position.left, top: position.top }}>
          <span className="date-cell-popover-header">
            <button type="button" aria-label="Previous month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ChevronDown size={14} style={{ transform: 'rotate(90deg)' }} /></button>
            <strong>{month.toLocaleDateString('en-US', { year: 'numeric', month: 'long' })}</strong>
            <button type="button" aria-label="Next month" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ChevronDown size={14} style={{ transform: 'rotate(-90deg)' }} /></button>
          </span>
          <span className="date-cell-grid" role="grid">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((day) => <span key={day} className="date-cell-weekday">{day}</span>)}
            {calendarDays(month, true).map((day) => {
              const key = dateKey(day);
              return <button type="button" key={key} className={`date-cell-day ${day.getMonth() !== month.getMonth() ? 'is-outside' : ''} ${key === selectedKey ? 'is-selected' : ''} ${key === dateKey(new Date()) ? 'is-today' : ''}`} onClick={() => { onSave(key); setOpen(false); }}>{day.getDate()}</button>;
            })}
          </span>
          <span className="date-cell-popover-footer">
            <button type="button" onClick={() => { onSave(dateKey(new Date())); setOpen(false); }}>Today</button>
            <button type="button" onClick={() => { onSave(''); setOpen(false); }}>Clear</button>
          </span>
        </span>,
        document.body,
      )}
    </span>
  );
}

function DatabaseCell({
  column, value, revision, onSave, compact = false, readOnlyValue, onAddOption,
}: {
  column: DatabaseColumn;
  value: CellValue;
  revision: number;
  onSave: (value: CellValue, expectedRevision: number) => Promise<boolean>;
  compact?: boolean;
  readOnlyValue?: string;
  onAddOption?: (columnId: string, value: string) => Promise<void> | void;
}): React.ReactElement {
  const [draft, setDraft] = useState(String(value ?? ''));
  const draftRef = useRef(draft);
  const latestRevisionRef = useRef(revision);
  const baseRevisionRef = useRef(revision);
  const dirtyRef = useRef(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusSaveFailed, setStatusSaveFailed] = useState(false);
  const statusSavingRef = useRef(false);
  const statusSaveFailedRef = useRef(false);
  const statusFocusedRef = useRef(false);
  const statusRetriedRef = useRef(false);
  draftRef.current = draft;
  latestRevisionRef.current = revision;

  useEffect(() => {
    const serverValue = String(value ?? '');
    if (dirtyRef.current) {
      if (serverValue === draftRef.current) {
        dirtyRef.current = false;
        baseRevisionRef.current = revision;
        setDraft(serverValue);
      }
      return;
    }
    baseRevisionRef.current = revision;
    setDraft(serverValue);
  }, [revision, value]);

  const saveStatus = async (next: string, expectedRevision: number, retry = false): Promise<boolean> => {
    if (statusSavingRef.current) return false;
    statusSavingRef.current = true;
    setStatusSaving(true);
    try {
      let revision = expectedRevision;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        statusSaveFailedRef.current = false;
        setStatusSaveFailed(false);
        const saved = await onSave(next, revision);
        if (saved) return true;
        baseRevisionRef.current = latestRevisionRef.current;
        statusSaveFailedRef.current = true;
        setStatusSaveFailed(true);
        if (retry || statusFocusedRef.current || attempt === 1) return false;
        revision = latestRevisionRef.current;
      }
      return false;
    } finally {
      statusSavingRef.current = false;
      setStatusSaving(false);
    }
  };

  if (column.type === 'checkbox') {
    return (
      <button
        type="button" className={`database-checkbox ${value ? 'is-checked' : ''}`}
        role="checkbox" aria-checked={Boolean(value)} aria-label={column.name}
        onClick={() => void onSave(!value, revision)}
      >{value && <Check size={12} />}</button>
    );
  }
  if (column.type === 'status' || column.type === 'select') {
    return (
      <StatusSelect
        column={column}
        draft={draft}
        disabled={statusSaving}
        statusSaveFailed={statusSaveFailed}
        compact={compact}
        onFocus={() => {
          statusFocusedRef.current = true;
          if (statusSaveFailedRef.current) statusRetriedRef.current = false;
        }}
        onBlur={() => {
          statusFocusedRef.current = false;
          if (statusSaveFailedRef.current && !statusRetriedRef.current) {
            statusRetriedRef.current = true;
            void saveStatus(draftRef.current, latestRevisionRef.current, true);
          }
        }}
        onChoose={(next) => {
          if (!dirtyRef.current) baseRevisionRef.current = revision;
          dirtyRef.current = true;
          statusRetriedRef.current = false;
          draftRef.current = next;
          setDraft(next);
          void saveStatus(next, baseRevisionRef.current);
        }}
        onAddOption={onAddOption ? (value) => onAddOption(column.id, value) : undefined}
      />
    );
  }
  if (column.type === 'date') {
    return <DateCell value={value} onSave={(next) => { if (!dirtyRef.current) baseRevisionRef.current = revision; dirtyRef.current = true; draftRef.current = next; setDraft(next); void onSave(next, baseRevisionRef.current); }} />;
  }
  if (READ_ONLY_PROPERTY_TYPES.has(column.type)) {
    return <span className={`database-readonly ${compact ? 'is-compact' : ''}`} title={readOnlyValue}>{readOnlyValue ?? '—'}</span>;
  }
  return (
    <input
      className={`database-input ${compact ? 'is-compact' : ''}`}
      type={column.type === 'number' ? 'number' : column.type === 'email' ? 'email' : column.type === 'url' ? 'url' : 'text'}
      value={draft}
      onChange={(event) => {
        if (!dirtyRef.current) baseRevisionRef.current = revision;
        dirtyRef.current = true;
        draftRef.current = event.target.value;
        setDraft(event.target.value);
      }}
      onBlur={() => {
        if (!dirtyRef.current) return;
        if (draftRef.current === String(value ?? '')) {
          dirtyRef.current = false;
          baseRevisionRef.current = revision;
          return;
        }
        const next = column.type === 'number' && draftRef.current !== '' ? Number(draftRef.current) : draftRef.current;
        const nextDraft = String(next);
        draftRef.current = nextDraft;
        setDraft(nextDraft);
        void onSave(next, baseRevisionRef.current).then((saved) => {
          if (!saved) baseRevisionRef.current = latestRevisionRef.current;
        });
      }}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      dir="auto" aria-label={column.name}
    />
  );
}

function PropertyEditor({
  draft, onChange, onSave, onDelete, onClose, position, canDelete,
}: {
  draft: DatabaseColumn;
  onChange: (column: DatabaseColumn) => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
  position: { left: number; top: number };
  canDelete: boolean;
}): React.ReactElement {
  const [optionDraft, setOptionDraft] = useState('');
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
    <div ref={editorRef} className="property-editor" role="dialog" aria-label="Property settings" style={position}>
      <div className="property-editor-title">{draft.id ? 'Edit property' : 'New property'}</div>
      <label>Name<input autoFocus value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} aria-label="Property name" /></label>
      <label>Type<select value={draft.type} onChange={(event) => {
        const type = event.target.value as DatabaseColumn['type'];
        onChange({ ...draft, type, ...(type === 'status' || type === 'select' || type === 'multiSelect' ? { options: options.length > 0 ? options : ['Option 1'] } : { options: undefined }) });
      }} aria-label="Property type">
        {PROPERTY_TYPES.map((type) => <option key={type} value={type}>{PROPERTY_TYPE_LABELS[type]}</option>)}
      </select></label>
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
      <div className="property-editor-actions">
        {canDelete && <button type="button" className="danger-menu-item" onClick={onDelete}>Delete property</button>}
        <button type="button" className="primary-button" disabled={!draft.name.trim()} onClick={onSave}>Save</button>
      </div>
      <button type="button" className="property-editor-close" aria-label="Close property settings" onClick={onClose}><X size={14} /></button>
    </div>,
    document.body,
  );
}

function viewLabel(database: DatabaseDetail['database'], type: DatabaseViewType): string {
  if (database.name === 'Notes & drafts') return 'Important notes';
  if (database.name === 'Studue Web') return 'All courses';
  if (database.name === 'Graphic Design') return 'All tasks';
  return type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : type === 'timeline' ? 'Timeline' : 'Table';
}

function normalizeFilters(value: unknown): DatabaseFilterRule[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== 'object') return [];
    const rule = item as Partial<DatabaseFilterRule>;
    if (typeof rule.columnId !== 'string' || !rule.columnId) return [];
    if (!rule.operator || !['is', 'isNot', 'contains', 'doesNotContain', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty', 'before', 'after', 'onOrBefore', 'onOrAfter', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual'].includes(String(rule.operator))) return [];
    return [{
      id: typeof rule.id === 'string' && rule.id ? rule.id : `filter-${index}`,
      columnId: rule.columnId,
      operator: rule.operator as FilterOperator,
      value: typeof rule.value === 'string' ? rule.value : '',
    }];
  });
}

function normalizeSavedConfig(database: DatabaseDetail['database'], type: DatabaseViewType, value: unknown): Record<string, unknown> {
  const config = value && typeof value === 'object' && !Array.isArray(value) ? { ...value as Record<string, unknown> } : {};
  if (type === 'board') {
    const statusOptions = database.columns.find((column) => column.id === 'status')?.options ?? ['Not started', 'In progress', 'Done'];
    if (typeof config.groupBy !== 'string' || !database.columns.some((column) => column.id === config.groupBy)) config.groupBy = 'status';
    const groupColumn = database.columns.find((column) => column.id === config.groupBy);
    const columns = Array.isArray(config.boardColumns)
      ? config.boardColumns.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map((item) => item.trim()).slice(0, 50)
      : [];
    config.boardColumns = columns.length > 0 ? columns : groupColumn?.options ?? statusOptions;
  }
  if (type === 'gallery') {
    if (typeof config.cover !== 'string') delete config.cover;
    if (!['small', 'medium', 'large'].includes(String(config.cardSize))) delete config.cardSize;
    if (typeof config.cardPreview !== 'string') delete config.cardPreview;
  }
  if (type === 'calendar' || type === 'timeline') {
    if (typeof config.dateColumnId !== 'string') delete config.dateColumnId;
    if (typeof config.endDateColumnId !== 'string') delete config.endDateColumnId;
    if (typeof config.showWeekends !== 'boolean') delete config.showWeekends;
    if (typeof config.showTable !== 'boolean') delete config.showTable;
    if (!['side', 'center', 'full'].includes(String(config.peekMode))) delete config.peekMode;
  }
  if (config.aggregations !== undefined && (!config.aggregations || typeof config.aggregations !== 'object' || Array.isArray(config.aggregations))) delete config.aggregations;
  if (config.template !== undefined) {
    const template = config.template as Partial<DatabaseRowTemplate>;
    if (typeof template.name !== 'string' || !template.cells || typeof template.cells !== 'object' || Array.isArray(template.cells)) delete config.template;
  }
  return config;
}

function normalizeViews(database: DatabaseDetail['database']): SavedDatabaseView[] {
  const stored = database.viewConfig as { views?: unknown; activeViewId?: unknown };
  const baseConfig = { ...database.viewConfig };
  delete baseConfig.views;
  delete baseConfig.activeViewId;
  if (Array.isArray(stored.views)) {
    const views = stored.views.flatMap((item, index) => {
      if (!item || typeof item !== 'object') return [];
      const value = item as Partial<SavedDatabaseView>;
      if (!['table', 'board', 'gallery', 'list', 'calendar', 'timeline'].includes(String(value.type))) return [];
      const type = value.type as DatabaseViewType;
      const filters = normalizeFilters(value.filters);
      const filterGroup = normalizeFilterGroup(value.filterGroup ?? { id: 'root', mode: 'and', rules: filters, groups: [] });
      return [{
        id: typeof value.id === 'string' && value.id ? value.id : `view-${index}`,
        name: typeof value.name === 'string' && value.name.trim() ? value.name : viewLabel(database, type),
        type,
        config: normalizeSavedConfig(database, type, value.config),
        filters: flattenFilterRules(filterGroup),
        filterGroup,
        sorts: normalizeSorts(value.sorts),
      }];
    });
    if (views.length > 0) return views;
  }
  return [{ id: 'default', name: viewLabel(database, database.viewType), type: database.viewType, config: normalizeSavedConfig(database, database.viewType, baseConfig) }];
}

function filterOperators(column: DatabaseColumn | undefined): FilterOperator[] {
  if (column?.type === 'text' || column?.type === 'url' || column?.type === 'email' || column?.type === 'phone') {
    return ['contains', 'doesNotContain', 'is', 'isNot', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty'];
  }
  if (column?.type === 'number') return ['is', 'isNot', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual', 'isEmpty', 'isNotEmpty'];
  if (column?.type === 'date' || column?.type === 'createdTime' || column?.type === 'lastEditedTime') {
    return ['is', 'isNot', 'before', 'after', 'onOrBefore', 'onOrAfter', 'isEmpty', 'isNotEmpty'];
  }
  return ['is', 'isNot', 'isEmpty', 'isNotEmpty'];
}

const FILTER_OPERATOR_LABELS: Record<FilterOperator, string> = {
  is: 'Is', isNot: 'Is not', contains: 'Contains', doesNotContain: 'Does not contain',
  startsWith: 'Starts with', endsWith: 'Ends with', isEmpty: 'Is empty', isNotEmpty: 'Is not empty',
  before: 'Before', after: 'After', onOrBefore: 'On or before', onOrAfter: 'On or after',
  greaterThan: 'Greater than', lessThan: 'Less than', greaterOrEqual: 'Greater or equal', lessOrEqual: 'Less or equal',
};

function FilterGroupEditor({ group, columns, onChange, depth = 0 }: {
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
        <select aria-label="Filter group logic" value={group.mode} onChange={(event) => onChange({ ...group, mode: event.target.value === 'or' ? 'or' : 'and' })}>
          <option value="and">AND</option><option value="or">OR</option>
        </select>
        <button type="button" onClick={() => onChange({ ...group, rules: [...group.rules, { id: `filter-${crypto.randomUUID()}`, columnId: columns[0]?.id ?? 'title', operator: columns[0]?.type === 'text' ? 'contains' : 'is', value: '' }] })}><Plus size={13} />Add filter</button>
        {depth < 3 && <button type="button" onClick={() => onChange({ ...group, groups: [...group.groups, { id: `group-${crypto.randomUUID()}`, mode: 'or', rules: [], groups: [] }] })}><Plus size={13} />Add group</button>}
      </div>
      {group.rules.map((rule) => {
        const column = columns.find((item) => item.id === rule.columnId);
        const operators = filterOperators(column);
        return (
          <div className="filter-rule" key={rule.id}>
            <select aria-label="Filter property" value={rule.columnId} onChange={(event) => {
              const nextColumn = columns.find((item) => item.id === event.target.value);
              updateRule(rule.id, { columnId: event.target.value, operator: nextColumn?.type === 'text' ? 'contains' : 'is', value: '' });
            }}>
              {columns.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select aria-label="Filter operator" value={rule.operator} onChange={(event) => updateRule(rule.id, { operator: event.target.value as FilterOperator })}>
              {operators.map((operator) => <option key={operator} value={operator}>{FILTER_OPERATOR_LABELS[operator]}</option>)}
            </select>
            {!['isEmpty', 'isNotEmpty'].includes(rule.operator) && (
              column?.type === 'status' || column?.type === 'select' || column?.type === 'multiSelect' ? (
                <select aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option>
                  {(column.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : column?.type === 'checkbox' ? (
                <select aria-label="Filter value" value={rule.value} onChange={(event) => updateRule(rule.id, { value: event.target.value })}>
                  <option value="">Select</option><option value="true">Checked</option><option value="false">Unchecked</option>
                </select>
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

function FragmentRows({ groupLabel, columnCount, children }: {
  groupLabel: string;
  columnCount: number;
  children: React.ReactNode;
}): React.ReactElement {
  return <>{groupLabel && <tr className="table-group-row"><td colSpan={columnCount}>{groupLabel}</td></tr>}{children}</>;
}

export function DatabaseView({ databaseId, embedded = false, onError, onChanged, onOpenPage, onOpenPeek }: Props): React.ReactElement {
  const [detail, setDetail] = useState<DatabaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [views, setViews] = useState<SavedDatabaseView[]>([]);
  const [activeViewId, setActiveViewId] = useState('');
  const [toolbarPopover, setToolbarPopover] = useState<'view' | 'filter' | 'sort' | 'group' | 'search' | 'more' | null>(null);
  const viewMenu = toolbarPopover === 'view';
  const filterOpen = toolbarPopover === 'filter';
  const sortOpen = toolbarPopover === 'sort';
  const groupOpen = toolbarPopover === 'group';
  const searchOpen = toolbarPopover === 'search';
  const moreOpen = toolbarPopover === 'more';
  const [query, setQuery] = useState('');
  const [hideCompleted, setHideCompleted] = useState(false);
  const [sortDescending, setSortDescending] = useState(false);
  const [timelineAnchor, setTimelineAnchor] = useState(() => new Date());
  const [draggedRowId, setDraggedRowId] = useState<string | null>(null);
  const [columnMenu, setColumnMenu] = useState<string | null>(null);
  const [propertyDraft, setPropertyDraft] = useState<DatabaseColumn | null>(null);
  const [propertyPosition, setPropertyPosition] = useState({ left: 0, top: 0 });
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [activeCell, setActiveCell] = useState<{ rowId: string; columnId: string } | null>(null);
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
      ...active.config,
      views: nextViews,
      activeViewId: active.id,
    }).catch(() => undefined);
  }, [databaseId]);

  useEffect(() => {
    if (!propertyDraft) return;
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') setPropertyDraft(null); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [propertyDraft]);

  const addRow = async (status?: string, extraCells?: Record<string, CellValue>): Promise<void> => {
    if (!detail) return;
    const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
    const statusColumn = detail.database.columns.find((column) => column.id === 'status');
    const template = viewsRef.current.find((view) => view.id === activeViewIdRef.current)?.config.template as DatabaseRowTemplate | undefined;
    try {
      await api.databaseRows.add(databaseId, {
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

  const saveCell = async (row: DatabaseRowRecord, columnId: string, value: CellValue, expectedRevision: number): Promise<boolean> => {
    try {
      const latestDetail = await api.databases.get(databaseId);
      const latestRow = latestDetail.rows.find((item) => item.id === row.id);
      if (!latestRow) throw new Error('This database row no longer exists.');
      const revision = latestRow.revision === expectedRevision ? latestRow.revision : expectedRevision;
      await api.databaseRows.update(latestRow.id, { ...latestRow.cells, [columnId]: value }, revision);
      await load(true);
      await onChanged();
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
      await load(true).catch(() => undefined);
      return false;
    }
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
      await api.databaseRows.delete(rowId);
      await load(true);
      await onChanged();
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
        await api.databases.setView(databaseId, active.type, {
          ...active.config,
          views: nextViews,
          activeViewId: nextActiveId,
        });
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
    const config = type === 'board'
      ? { groupBy: 'status', boardColumns: workingDatabase.columns.find((column) => column.id === 'status')?.options ?? ['Not started', 'In progress', 'Done'] }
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

  const updateFilters = (nextFilters: DatabaseFilterRule[]): void => {
    updateFilterGroup(filterGroupFromRules(nextFilters));
  };

  const updateFilterGroup = (nextGroup: DatabaseFilterGroup): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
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
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, sorts: nextSorts } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

  const updateConfig = (patch: Record<string, unknown>): void => {
    const viewId = activeViewIdRef.current;
    if (!viewId) return;
    const nextViews = viewsRef.current.map((view) => view.id === viewId ? { ...view, config: { ...view.config, ...patch } } : view);
    viewsRef.current = nextViews;
    setViews(nextViews);
    void persistViews(nextViews, viewId);
  };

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
    return sortDatabaseRows(evaluateFilterGroup(filtered, detail.database.columns, filterGroup), detail.database.columns, sorts);
  }, [activeViewId, detail, hideCompleted, query, sortDescending, views]);

  if (loading && !detail) return <div className="view-loading">Loading database…</div>;
  if (!detail) return <div className="empty-state"><h2>Database not found</h2><p>This view may have been removed.</p></div>;

  const database = detail.database;
  const activeView = views.find((item) => item.id === activeViewId) ?? views[0];
  const viewType = activeView?.type ?? database.viewType;
  const activeFilterGroup = activeView?.filterGroup ?? filterGroupFromRules(activeView?.filters ?? []);
  const activeSorts = activeView?.sorts ?? [];
  const titleColumn = database.columns.find((column) => column.id === 'title') ?? database.columns[0];
  const statusColumn = database.columns.find((column) => column.id === 'status');
  const completedColumn = database.columns.find((column) => column.id === 'done');
  const config = (activeView?.config ?? database.viewConfig) as {
    groupBy?: string; boardColumns?: string[]; cover?: string; cardSize?: string; cardPreview?: string;
    dateColumnId?: string; endDateColumnId?: string; showWeekends?: boolean; peekMode?: string; showTable?: boolean;
    aggregations?: Record<string, DatabaseAggregation>; template?: DatabaseRowTemplate;
  };
  const groupColumn = database.columns.find((column) => column.id === config.groupBy)
    ?? database.columns.find((column) => column.id === 'status');
  const boardColumns = Array.isArray(config.boardColumns) && config.boardColumns.every((item) => typeof item === 'string')
    ? config.boardColumns
    : groupColumn?.options ?? [];
  const groupedByStatus = Boolean(groupColumn);
  const calendarDateColumn = database.columns.find((column) => column.id === config.dateColumnId && column.type === 'date')
    ?? database.columns.find((column) => column.type === 'date');
  const showWeekends = config.showWeekends !== false;
  const visibleCalendarDays = calendarDays(calendarMonth, showWeekends);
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

  const openRow = (row: DatabaseRowRecord): void => {
    if (!row.pageId) return;
    if (config.peekMode === 'full') onOpenPage?.(row.pageId);
    else if (onOpenPeek) onOpenPeek(row.pageId, config.peekMode === 'center' ? 'center' : 'side');
    else onOpenPage?.(row.pageId);
  };

  const renderRowActions = (row: DatabaseRowRecord): React.ReactElement => (
    <button type="button" className="row-delete" onClick={() => void removeRow(row.id)} aria-label={`Delete ${String(titleColumn ? row.cells[titleColumn.id] ?? 'row' : 'row')}`} title="Delete row"><Trash2 size={13} /></button>
  );

  const renderTitle = (row: DatabaseRowRecord, card = false): React.ReactElement => titleColumn ? (
    <DatabaseCell column={titleColumn} value={row.cells[titleColumn.id] ?? ''} revision={row.revision} compact={card} onSave={(value, expectedRevision) => saveCell(row, titleColumn.id, value, expectedRevision)} />
  ) : <span>Untitled</span>;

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

  return (
    <section className={`database-view ${embedded ? 'is-embedded' : ''}`} aria-label={database.name}>
      {!embedded && (
        <header className="database-header">
          <div className="database-title-icon"><PageIcon name={database.icon} size={34} /></div>
          <div><h1 dir="auto">{database.name}</h1>{database.description && <p dir="auto">{database.description}</p>}</div>
        </header>
      )}
      {embedded && database.name === 'Studue Web' && <h2 className="database-section-title">Courses</h2>}

      <div className="database-toolbar">
        <div className="view-tabs">
          <div className="view-tabs-scroll" role="tablist" aria-label="Database views">
            {views.map((view) => (
              <button
                type="button" key={view.id}
                className={`view-tab ${view.id === activeViewId ? 'is-active' : ''}`}
                role="tab" aria-selected={view.id === activeViewId}
                onClick={() => void switchView(view.id)}
              >
                {VIEW_ICONS[view.type]}<span>{view.name}</span>
              </button>
            ))}
          </div>
          <div className="view-add-wrap">
            <button type="button" className="view-add-button" onClick={() => setToolbarPopover((current) => current === 'view' ? null : 'view')} aria-label="Add view" title="Add view" aria-expanded={viewMenu}><Plus size={15} /></button>
            {viewMenu && (
              <div className="database-popover view-menu" role="dialog" aria-label="Add a new view">
                <div className="popover-title">Add a new view</div>
                <div className="view-menu-grid">
                  {(['table', 'board', 'gallery', 'list', 'calendar', 'timeline'] as DatabaseViewType[]).map((type) => (
                    <button type="button" key={type} className="view-menu-item" onClick={() => void addView(type)} aria-label={`Add ${type} view`}>
                      <span className="view-menu-icon">{VIEW_ICONS[type]}</span>
                      <span>{type === 'table' ? 'Table' : type === 'board' ? 'Board' : type === 'gallery' ? 'Gallery' : type === 'list' ? 'List' : type === 'calendar' ? 'Calendar' : 'Timeline'}</span>
                    </button>
                  ))}
                </div>
                <div className="menu-separator" />
                <button type="button" className="view-menu-secondary" disabled title="Local single-source database"><Plus size={14} />New data source</button>
              </div>
            )}
          </div>
        </div>
        <div className="database-actions">
          {searchOpen && (
            <div className="database-search"><Search size={13} /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search rows" aria-label="Search rows" /><button type="button" onClick={() => { setToolbarPopover(null); setQuery(''); }} aria-label="Close search"><X size={13} /></button></div>
          )}
          <button type="button" className={`icon-button small ${hideCompleted || activeViewFilters.length > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'filter' ? null : 'filter')} title="Filter" aria-label="Filter rows" aria-expanded={filterOpen}><Filter size={15} /></button>
          <button type="button" className={`icon-button small ${(activeView?.sorts?.length ?? 0) > 0 ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'sort' ? null : 'sort')} title="Sort rows" aria-label="Sort rows" aria-expanded={sortOpen}><ArrowDownUp size={15} /></button>
          <button type="button" className={`icon-button small ${config.groupBy ? 'is-active' : ''}`} onClick={() => setToolbarPopover((current) => current === 'group' ? null : 'group')} title="Group rows" aria-label="Group rows" aria-expanded={groupOpen}><Columns3 size={15} /></button>
          <button type="button" className="icon-button small" onClick={() => setToolbarPopover((current) => current === 'search' ? null : 'search')} title="Search" aria-label="Search rows"><Search size={15} /></button>
          <button type="button" className="icon-button small database-more" title="More" aria-label="More database actions" onClick={() => setToolbarPopover((current) => current === 'more' ? null : 'more')}><MoreHorizontal size={16} /></button>
          <div className="new-button-group">
            <button type="button" className="new-button" onClick={() => void addRow(boardColumns[0])}><Plus size={14} /><span>New</span></button>
            <button type="button" className="new-button-caret" onClick={() => void addRow(boardColumns[0])} aria-label="New row" title="New row"><ChevronDown size={13} /></button>
          </div>
          {moreOpen && (
            <div className="database-popover more-popover">
              <button type="button" onClick={() => { setHideCompleted((value) => !value); setToolbarPopover(null); }}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); setToolbarPopover(null); }}><X size={14} />Clear filters</button>
              <div className="menu-separator" />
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
            </div>
          )}
          {filterOpen && (
            <div className="database-popover filter-popover">
              <div className="popover-title">Filter</div>
              <button type="button" onClick={() => setHideCompleted((value) => !value)}><span className={`filter-checkbox ${hideCompleted ? 'is-checked' : ''}`}>{hideCompleted && <Check size={11} />}</span>Hide completed</button>
              <FilterGroupEditor group={activeFilterGroup} columns={database.columns} onChange={updateFilterGroup} />
              <div className="menu-separator" />
              <button type="button" onClick={() => { setHideCompleted(false); setQuery(''); updateFilters([]); }}><X size={14} />Clear filters</button>
            </div>
          )}
          {sortOpen && (
            <div className="database-popover sort-popover">
              <div className="popover-title">Sort</div>
              {activeSorts.map((sort) => (
                <div className="sort-rule" key={sort.id}>
                  <select aria-label="Sort property" value={sort.columnId} onChange={(event) => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, columnId: event.target.value } : item))}>
                    {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                  </select>
                  <button type="button" onClick={() => updateSorts(activeSorts.map((item) => item.id === sort.id ? { ...item, direction: item.direction === 'asc' ? 'desc' : 'asc' } : item))}>{sort.direction === 'asc' ? 'Ascending' : 'Descending'}</button>
                  <button type="button" className="filter-remove" aria-label="Remove sort" onClick={() => updateSorts(activeSorts.filter((item) => item.id !== sort.id))}><X size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => updateSorts([...activeSorts, { id: `sort-${crypto.randomUUID()}`, columnId: titleColumn?.id ?? database.columns[0]?.id ?? 'title', direction: 'asc' }])}><Plus size={14} />Add sort</button>
            </div>
          )}
          {groupOpen && (
            <div className="database-popover group-popover">
              <div className="popover-title">Group</div>
              <select aria-label="Group property" value={config.groupBy ?? ''} onChange={(event) => {
                const column = database.columns.find((item) => item.id === event.target.value);
                updateConfig({ groupBy: event.target.value || undefined, boardColumns: column?.options ?? [] });
              }}>
                <option value="">None</option>
                {database.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              {config.groupBy && <button type="button" onClick={() => updateConfig({ groupBy: undefined, boardColumns: [] })}><X size={14} />Remove grouping</button>}
            </div>
          )}
        </div>
      </div>

      {viewType === 'board' && (
        <div className="board-scroll">
          <div className="board-view">
            {boardColumns.map((column, columnIndex) => {
              const columnRows = rows.filter((row) => !groupedByStatus || String(row.cells[groupColumn!.id] ?? '') === column);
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
                    <strong dir="auto">{column}</strong>
                    <span className="board-count">{columnRows.length}</span>
                    <button type="button" className="icon-button small" onClick={() => void addRow(column)} aria-label={`Add to ${column}`} title={`Add to ${column}`}><Plus size={14} /></button>
                    <button type="button" className="icon-button small" title="Column options" aria-label={`${column} options`} onClick={() => { setToolbarPopover(null); setColumnMenu(columnMenu === column ? null : column); }}><MoreHorizontal size={14} /></button>
                    {columnMenu === column && (
                      <div className="database-popover column-popover">
                        <button type="button" onClick={() => { void addRow(column); setColumnMenu(null); }}><Plus size={14} />Add card</button>
                        <button type="button" onClick={() => { setSortDescending((value) => !value); setColumnMenu(null); }}><ArrowDownUp size={14} />Sort by name</button>
                      </div>
                    )}
                  </header>
                  <div className="board-cards">
                    {columnRows.map((row) => (
                      <article
                        className="board-card"
                        key={row.id}
                        draggable
                        onDragStart={() => setDraggedRowId(row.id)}
                        onDragEnd={() => setDraggedRowId(null)}
                        onClick={(event) => {
                          if ((event.target as HTMLElement).closest('input, select, button')) return;
                          if (row.pageId) openRow(row);
                        }}
                      >
                        <div className="board-card-title"><PageIcon name={row.icon ?? '📄'} size={17} />{renderTitle(row, true)}</div>
                        {completedColumn && config.cardPreview !== 'none' && <div className="board-card-property"><DatabaseCell column={completedColumn} value={row.cells[completedColumn.id] ?? false} revision={row.revision} compact onSave={(value, expectedRevision) => saveCell(row, completedColumn.id, value, expectedRevision)} /></div>}
                        {renderRowActions(row)}
                      </article>
                    ))}
                    <button type="button" className="board-new-page" onClick={() => void addRow(column)}><Plus size={14} /><span>New page</span></button>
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
            const status = database.columns.find((column) => column.id === 'status');
            const secondary = database.columns.find((column) => column.id !== 'title' && column.id !== 'done' && column.id !== 'status');
            const propertyColumns = [status, secondary].filter((column): column is DatabaseColumn => Boolean(column)).slice(0, 2);
            return (
              <article
                className="gallery-card"
                key={row.id}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest('input, select, button')) return;
                  if (row.pageId) openRow(row);
                }}
              >
                {row.cover ? <div className="gallery-cover"><AssetImage reference={row.cover} alt="" loading="lazy" /></div> : <button type="button" className="gallery-cover is-empty" onClick={() => void addRow()} aria-label="Add gallery item"><Plus size={22} /></button>}
                <div className="gallery-card-body">
                  <div className="gallery-card-title"><PageIcon name={row.icon ?? '📄'} size={17} />{renderTitle(row, true)}</div>
                  <div className="gallery-properties">
                    {database.columns.some((column) => column.id === 'year') && <span className="gallery-badge">{String(row.cells.year ?? '')}</span>}
                    {database.columns.some((column) => column.id === 'term') && <span className="gallery-badge">{String(row.cells.term ?? '')}</span>}
                    {!database.columns.some((column) => column.id === 'year') && propertyColumns.map((column) => <DatabaseCell key={column.id} column={column} value={row.cells[column.id] ?? ''} revision={row.revision} compact onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} />)}
                  </div>
                </div>
                {renderRowActions(row)}
              </article>
            );
          })}
          <button type="button" className="gallery-new-card" onClick={() => void addRow()}><div /><span><Plus size={16} />New page</span></button>
        </div>
      )}

      {viewType === 'list' && (
        <div className="list-view">
          {rows.map((row) => (
            <div className="list-row" key={row.id} onClick={(event) => {
              if ((event.target as HTMLElement).closest('input, select, button')) return;
              openRow(row);
            }}>
              <div className="list-row-title"><PageIcon name={row.icon ?? '📄'} size={22} />{renderTitle(row)}</div>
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
            {(showWeekends ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']).map((day) => <span key={day}>{day}</span>)}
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
                    <button type="button" className="calendar-event" key={row.id} onClick={() => openRow(row)}>
                      <PageIcon name={row.icon ?? '📄'} size={14} /><span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span>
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
              <select aria-label="Timeline start date" value={timelineDateColumn?.id ?? ''} onChange={(event) => updateConfig({ dateColumnId: event.target.value })}>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
              <select aria-label="Timeline end date" value={timelineEndColumn?.id ?? ''} onChange={(event) => updateConfig({ endDateColumnId: event.target.value || undefined })}>
                <option value="">Same as start</option>
                {database.columns.filter((column) => column.type === 'date').map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
              </select>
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
                  <div className="timeline-row" key={row.id}>
                    <button type="button" className="timeline-row-title" onClick={() => openRow(row)}><PageIcon name={row.icon ?? '📄'} size={15} /><span>{titleColumn ? String(row.cells[titleColumn.id] ?? 'Untitled') : 'Untitled'}</span></button>
                    <div className="timeline-track" style={{ width: timelineDays.length * 40 }}>
                      {timelineTodayIndex >= 0 && <span className="timeline-today" style={{ left: timelineTodayIndex * 40 }} />}
                      {range && <button type="button" className="timeline-bar" style={{ left: startIndex * 40, width: (endIndex - startIndex + 1) * 40 }} onClick={() => openRow(row)}>{titleColumn ? String(row.cells[titleColumn.id] ?? '') : ''}</button>}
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
          <table className="data-table" style={{ width: database.columns.reduce((sum, column) => sum + (columnWidths[column.id] ?? columnWidth(column)), 0) + 40 }}>
            <colgroup>{database.columns.map((column) => <col key={column.id} style={{ width: columnWidths[column.id] ?? columnWidth(column) }} />)}<col style={{ width: 40 }} /></colgroup>
            <thead><tr>
              {database.columns.map((column) => (
                <th key={column.id} style={{ width: columnWidths[column.id] ?? columnWidth(column) }}>
                  <button type="button" className="database-property" onClick={(event) => openPropertyEditor(column, event.currentTarget)}>{column.name}</button>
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
                <FragmentRows key={group.key} groupLabel={group.label} columnCount={database.columns.length + 1}>
                  {group.rows.map((row) => (
                    <tr
                      key={row.id}
                      data-row-id={row.id}
                      onClick={(event) => {
                        if ((event.target as HTMLElement).closest('input, select, button')) return;
                        openRow(row);
                      }}
                    >
                      {database.columns.map((column, columnIndex) => (
                        <td
                          key={column.id}
                          data-column-id={column.id}
                          className={column.id === 'title' ? 'title-cell' : ''}
                          tabIndex={(!activeCell && row === rows[0] && columnIndex === 0) || (activeCell?.rowId === row.id && activeCell.columnId === column.id) ? 0 : -1}
                          onFocus={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                          onKeyDown={(event) => handleGridKeyDown(event, row, columnIndex)}
                        >
                          {column.id === titleColumn?.id && <PageIcon name={row.icon ?? '📄'} size={16} />}
                          <DatabaseCell column={column} value={row.cells[column.id] ?? ''} revision={row.revision} readOnlyValue={READ_ONLY_PROPERTY_TYPES.has(column.type) ? readOnlyCellValue(column, row) : undefined} onSave={(value, expectedRevision) => saveCell(row, column.id, value, expectedRevision)} onAddOption={(columnId, value) => mutateColumns((columns) => columns.map((item) => item.id === columnId ? { ...item, options: [...(item.options ?? []), value] } : item)).then(() => undefined)} />
                        </td>
                      ))}
                      <td>{renderRowActions(row)}</td>
                    </tr>
                  ))}
                </FragmentRows>
              ))}
              <tr className="table-new-row"><td colSpan={database.columns.length + 1}><button type="button" onClick={() => void addRow()}><Plus size={14} />New page</button></td></tr>
            </tbody>
            <tfoot>
              <tr>
                {database.columns.map((column) => {
                  const aggregation = config.aggregations?.[column.id];
                  return (
                    <td key={column.id}>
                      <select aria-label={`Aggregate ${column.name}`} value={aggregation ?? ''} onChange={(event) => updateConfig({ aggregations: { ...(config.aggregations ?? {}), [column.id]: event.target.value || undefined } })}>
                        <option value="">Calculate</option>
                        {(['countAll', 'countValues', 'countUnique', 'countEmpty', 'countNotEmpty', 'percentEmpty', 'percentNotEmpty', 'earliest', 'latest', 'dateRange', 'sum', 'average', 'median', 'min', 'max', 'range'] as DatabaseAggregation[]).map((type) => <option key={type} value={type}>{type.replace(/([A-Z])/g, ' $1')}</option>)}
                      </select>
                      {aggregation && <span className="aggregation-value">{aggregateRows(rows, column, aggregation)}</span>}
                    </td>
                  );
                })}
                <td />
              </tr>
            </tfoot>
          </table>
          {rows.length === 0 && <div className="table-empty-message">No rows match the current filters.</div>}
        </div>
      )}
      {propertyDraft && (
        <PropertyEditor
          draft={propertyDraft} onChange={setPropertyDraft} position={propertyPosition}
          canDelete={Boolean(propertyDraft.id) && database.columns.length > 1}
          onSave={() => void commitProperty()} onDelete={() => void deleteProperty()} onClose={() => setPropertyDraft(null)}
        />
      )}
    </section>
  );
}
