import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { CellValue, DatabaseColumn } from '../../shared/types.js';
import { READ_ONLY_PROPERTY_TYPES, calendarDays, dateKey, formatCellDate, statusClass , formatNumberCell } from './database-shared';
import { weekStartsOnMonday } from '../settings-snapshot';
import { NotionSelect } from './NotionSelect';

/** Notion-style option picker: clean pill badge (no native select arrows) + popover + option creation. */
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
            {(weekStartsOnMonday() ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']).map((day) => <span key={day} className="date-cell-weekday">{day}</span>)}
            {calendarDays(month, true, weekStartsOnMonday()).map((day) => {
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

export function DatabaseCell({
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
  const [numberFocused, setNumberFocused] = useState(false);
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
  // A→Z Number format options: formatted display (percent/currency) when idle,
  // raw numeric editing while focused.
  const numberFormat = column.type === 'number' ? column.format : undefined;
  const showFormatted = !!numberFormat && numberFormat !== 'number' && !numberFocused && !dirtyRef.current;
  return (
    <input
      className={`database-input ${compact ? 'is-compact' : ''}`}
      type={column.type === 'number' && !showFormatted ? 'number' : column.type === 'email' ? 'email' : column.type === 'url' ? 'url' : 'text'}
      value={showFormatted ? formatNumberCell(value, numberFormat) : draft}
      onFocus={() => { if (column.type === 'number') setNumberFocused(true); }}
      onChange={(event) => {
        if (!dirtyRef.current) baseRevisionRef.current = revision;
        dirtyRef.current = true;
        draftRef.current = event.target.value;
        setDraft(event.target.value);
      }}
      onBlur={() => {
        setNumberFocused(false);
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
