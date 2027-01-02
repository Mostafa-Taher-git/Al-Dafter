import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import type { CellValue, DatabaseColumn } from '../../shared/types.js';
import { READ_ONLY_PROPERTY_TYPES, calendarDays, dateKey, formatCellDate, statusClass, formatNumberCell } from './database-shared';
import { computeProgressPercent, optionColorCssVar, sortColumnOptions } from '../../shared/property-format.js';
import { weekStartsOnMonday } from '../settings-snapshot';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePopover } from './RadixUI';

/** Notion-style option picker: clean pill badge (no native select arrows) + popover + option creation. */
function StatusSelect({
  column, draft, disabled, statusSaveFailed, compact, emptyPlaceholder, onFocus, onBlur, onChoose, onAddOption,
}: {
  column: DatabaseColumn; draft: string; disabled: boolean; statusSaveFailed: boolean; compact: boolean; emptyPlaceholder?: string;
  onFocus: () => void; onBlur: () => void; onChoose: (value: string) => void; onAddOption?: (value: string) => Promise<void> | void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [newOption, setNewOption] = useState('');
  const isMulti = column.type === 'multiSelect';
  const isStatus = column.type === 'status';
  const selectedValues = isMulti
    ? draft.split(',').map((item) => item.trim()).filter(Boolean)
    : draft ? [draft] : [];
  const options = sortColumnOptions(
    Array.from(new Set([...(column.options ?? []), ...selectedValues])),
    column.optionSort,
  );

  const toggleValue = (option: string): void => {
    if (!isMulti) {
      onChoose(option);
      setOpen(false);
      return;
    }
    const next = selectedValues.includes(option)
      ? selectedValues.filter((item) => item !== option)
      : [...selectedValues, option];
    onChoose(next.join(', '));
  };

  const addOption = async (): Promise<void> => {
    const value = newOption.trim();
    if (!value) return;
    if (!options.includes(value)) await onAddOption?.(value);
    toggleValue(value);
    setNewOption('');
    if (!isMulti) setOpen(false);
  };

  return (
    <span className="status-select-wrap">
      <WorkspacePopover
        open={open}
        onOpenChange={setOpen}
        className="status-select-popover"
        role="listbox"
        ariaLabel={`${column.name} options`}
        side="bottom"
        align="start"
        mobileSheet
        trigger={
          isMulti ? (
            <button
              type="button"
              className={`database-multiselect-trigger ${compact ? 'is-compact' : ''} ${statusSaveFailed ? 'has-save-error' : ''}`}
              aria-label={column.name}
              aria-haspopup="listbox"
              disabled={disabled}
              title={statusSaveFailed ? 'Value could not be saved. Leave this field to retry.' : undefined}
              aria-invalid={statusSaveFailed}
              onFocus={onFocus}
              onBlur={onBlur}
            >
              {selectedValues.length === 0 ? (
                <span className="status-pill-empty">{emptyPlaceholder ?? '—'}</span>
              ) : (
                selectedValues.map((val, idx) => (
                  <span key={`${val}-${idx}`} className={`status-pill ${statusClass(val, column.optionColors)}`}>{val}</span>
                ))
              )}
              <ChevronDown size={12} className="status-trigger-chevron" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              className={`database-status status-select-trigger ${statusClass(draft, column.optionColors)} ${isStatus && draft ? 'has-status-dot' : ''} ${compact ? 'is-compact' : ''} ${statusSaveFailed ? 'has-save-error' : ''}`}
              aria-label={column.name}
              aria-haspopup="listbox"
              disabled={disabled}
              title={statusSaveFailed ? 'Status could not be saved. Leave this field to retry.' : undefined}
              aria-invalid={statusSaveFailed}
              onFocus={onFocus}
              onBlur={onBlur}
            >
              {isStatus && draft && <span className="status-dot" aria-hidden="true" />}
              <span className="status-pill-label">{draft || (emptyPlaceholder ?? '—')}</span>
              <ChevronDown size={12} className="status-trigger-chevron" aria-hidden="true" />
            </button>
          )
        }
      >
          {!isMulti && <button type="button" role="option" aria-selected={draft === ''} className="status-select-option" onClick={() => { onChoose(''); setOpen(false); }}>—</button>}
          {options.map((option) => {
            const isSelected = selectedValues.includes(option);
            return (
              <button type="button" role="option" key={option} aria-selected={isSelected} className="status-select-option" onClick={() => toggleValue(option)}>
                <span className={`status-pill ${statusClass(option, column.optionColors)} ${isStatus ? 'has-status-dot' : ''}`}>
                  {isStatus && <span className="status-dot" aria-hidden="true" />}
                  {option}
                </span>
                {isSelected && <Check size={13} />}
              </button>
            );
          })}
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
      </WorkspacePopover>
    </span>
  );
}

/** Clean date cell + calendar popover; blank when unset (or subtle Empty label in row properties). */
function DateCell({ column, value, emptyPlaceholder, onSave }: { column: DatabaseColumn; value: CellValue; emptyPlaceholder?: string; onSave: (value: string) => void }): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>(() => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  });
  const current = formatCellDate(value, column.dateFormat);
  const selectedMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  const selectedKey = selectedMatch ? `${selectedMatch[1]}-${selectedMatch[2]}-${selectedMatch[3]}` : '';

  return (
    <span className="date-cell-wrap">
      <WorkspacePopover
        open={open}
        onOpenChange={setOpen}
        className="date-cell-popover"
        role="dialog"
        ariaLabel="Pick a date"
        side="bottom"
        align="start"
        mobileSheet
        trigger={
          <button type="button" className={`database-date-trigger ${current ? '' : 'is-empty'}`} aria-label="Date" aria-haspopup="dialog">
            {current
              ? <span className="database-date-value">{current}</span>
              : emptyPlaceholder
                ? <span className="database-cell-empty-placeholder">{emptyPlaceholder}</span>
                : <span className="database-date-empty" aria-hidden="true" />}
          </button>
        }
      >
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
      </WorkspacePopover>
    </span>
  );
}

export function DatabaseCell({
  column, value, revision, onSave, compact = false, readOnlyValue, emptyPlaceholder, onAddOption,
}: {
  column: DatabaseColumn;
  value: CellValue;
  revision: number;
  onSave: (value: CellValue, expectedRevision: number) => Promise<boolean>;
  compact?: boolean;
  readOnlyValue?: string;
  emptyPlaceholder?: string;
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
  if (column.type === 'status' || column.type === 'select' || column.type === 'multiSelect') {
    return (
      <StatusSelect
        column={column}
        draft={draft}
        disabled={statusSaving}
        statusSaveFailed={statusSaveFailed}
        compact={compact}
        emptyPlaceholder={emptyPlaceholder}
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
    return <DateCell column={column} value={value} emptyPlaceholder={emptyPlaceholder} onSave={(next) => { if (!dirtyRef.current) baseRevisionRef.current = revision; dirtyRef.current = true; draftRef.current = next; setDraft(next); void onSave(next, baseRevisionRef.current); }} />;
  }
  if (READ_ONLY_PROPERTY_TYPES.has(column.type)) {
    return <span className={`database-readonly ${compact ? 'is-compact' : ''}`} title={readOnlyValue}>{readOnlyValue ?? '—'}</span>;
  }
  // Number formatting + Notion Bar/Ring progress visualization when idle.
  const numberFormat = column.type === 'number' ? column.format : undefined;
  const formattedNumber = column.type === 'number' ? formatNumberCell(value, numberFormat, column.decimalPlaces) : '';
  const hasNumericValue = column.type === 'number' && value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
  const showVisualProgress = hasNumericValue && (column.showAs === 'bar' || column.showAs === 'ring') && !numberFocused && !dirtyRef.current;

  if (showVisualProgress) {
    const pct = computeProgressPercent(value, column.barDivideBy ?? 100);
    const fill = optionColorCssVar(column.barColor ?? 'green');
    const showNum = column.barShowNumber !== false;
    const radius = 6.5;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - pct / 100);
    return (
      <button
        type="button"
        className={`database-number-visual is-${column.showAs}${compact ? ' is-compact' : ''}`}
        aria-label={`${column.name}: ${formattedNumber}`}
        onClick={(event) => {
          event.stopPropagation();
          setNumberFocused(true);
        }}
      >
        {showNum && <span className="database-number-visual-label" dir="ltr">{formattedNumber}</span>}
        {column.showAs === 'bar' ? (
          <span className="database-number-bar-track" aria-hidden="true">
            <span className="database-number-bar-fill" style={{ width: `${pct}%`, backgroundColor: fill }} />
          </span>
        ) : (
          <svg className="database-number-ring" viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
            <circle cx="9" cy="9" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2.2" />
            <circle
              cx="9"
              cy="9"
              r={radius}
              fill="none"
              stroke={fill}
              strokeWidth="2.2"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform="rotate(-90 9 9)"
            />
          </svg>
        )}
      </button>
    );
  }

  const showFormatted = column.type === 'number' && (Boolean(numberFormat && numberFormat !== 'number') || column.decimalPlaces !== undefined) && !numberFocused && !dirtyRef.current;
  return (
    <input
      className={`database-input ${compact ? 'is-compact' : ''}`}
      type={column.type === 'number' && !showFormatted ? 'number' : column.type === 'email' ? 'email' : column.type === 'url' ? 'url' : 'text'}
      autoFocus={column.type === 'number' && numberFocused && (column.showAs === 'bar' || column.showAs === 'ring')}
      value={showFormatted ? formattedNumber : draft}
      placeholder={emptyPlaceholder}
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
      dir={column.type === 'number' ? 'ltr' : 'auto'} aria-label={column.name}
    />
  );
}
