import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import {
  AlignLeft, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Calendar, Check, ChevronDown, ChevronsLeft, ChevronsRight, CircleChevronDown, CircleDot,
  Copy, DollarSign, Eye, Filter, GripVertical, Hash, Link, List, MoreHorizontal,
  Pencil, Percent, Plus, Search, Sigma, Smile, SortAsc, SquareCheck, Table2, Trash2, X,
} from 'lucide-react';
import { WorkspaceSelect } from '../WorkspaceSelect';
import { PageIcon } from '../PageIcon';
import { IconPicker } from '../IconPicker';
import { WorkspacePopover, WorkspaceTooltip } from '../RadixUI';
import { WorkspaceRenamePopover } from '../WorkspaceRenamePopover';
import { useEditorUI } from './editor-context';
import { PropertyMenu, type PropertyCalculateChoice, type PropertyTypeChoice, type UnifiedPropertyColumn } from '../database/PropertyMenu';
import { PropertyIconGlyph } from '../database/PropertyIconPicker';
import {
  computeProgressPercent,
  formatPropertyDate,
  optionColorCssVar,
  resolveOptionToneClass,
  sortColumnOptions,
} from '../../../shared/property-format.js';
import { useMobilePlatform } from '../../viewport';
import {
  EX_COLUMN_TYPES,
  aggregateEvaluatedColumn,
  colIndexToLetter,
  createBlankSheet,
  createWorkbookEvaluator,
  formatCellCoord,
  formatEvaluatedCell,
  formatSheetRefPrefix,
  getActiveSheet,
  isFormulaValue,
  nextExId,
  normalizeExCellInput,
  parseExTableData,
  parseNumeric,
  type EvaluatedCell,
  type ExTableAggregate,
  type ExTableColumn,
  type ExTableColumnType,
  type ExTableData,
  type ExTableRow,
  type ExTableSheet,
} from './ex-table-engine';

/**
 * EX Table — offline-first, multi-sheet Excel-style table block stored inside
 * the block's `data` JSON (SQLite blocks.data_json + Yjs). Supports formulas,
 * cross-sheet references, typed columns, Status pills, AutoSum, sorting,
 * filtering, column visibility, and bulk row editing without creating pages.
 *
 * Note: The persisted BlockKind / BlockNote schema key remains `'textTable'`
 * for backwards compatibility with existing local vaults and cross-version P2P sync.
 */

export {
  parseExTableData,
  type ExTableAggregate,
  type ExTableColumn,
  type ExTableColumnType,
  type ExTableData,
  type ExTableRow,
  type ExTableSheet,
};

function columnTypeIcon(type: ExTableColumnType): React.ReactNode {
  switch (type) {
    case 'number': return <Hash size={14} />;
    case 'currency': return <DollarSign size={14} />;
    case 'percent': return <Percent size={14} />;
    case 'status': return <CircleDot size={14} />;
    case 'select': return <CircleChevronDown size={14} />;
    case 'multiSelect': return <List size={14} />;
    case 'checkbox': return <SquareCheck size={14} />;
    case 'date': return <Calendar size={14} />;
    case 'url': return <Link size={14} />;
    default: return <AlignLeft size={14} />;
  }
}

const EX_PROPERTY_TYPE_CHOICES: readonly PropertyTypeChoice[] = EX_COLUMN_TYPES.map((item) => ({
  type: item.value,
  label: item.label,
  icon: columnTypeIcon(item.value),
}));

const EX_CALCULATE_CHOICES: readonly PropertyCalculateChoice[] = [
  { value: 'count', label: 'Count' },
  { value: 'sum', label: 'Sum' },
  { value: 'average', label: 'Average' },
  { value: 'min', label: 'Min' },
  { value: 'max', label: 'Max' },
];

/** Shifts simple same-row formula references (e.g. `=C4*D4` -> `=C5*D5`) when adding a row. */
function shiftRowFormula(formula: string, fromRowNum: number, toRowNum: number): string {
  if (!formula.trim().startsWith('=')) return '';
  // Skip range formulas (like =SUM(E2:E4)) or cross-sheet formulas
  if (formula.includes(':') || formula.includes('!')) return '';
  const pattern = new RegExp(`(\\$?[A-Za-z]+)\\b${fromRowNum}\\b`, 'g');
  let matched = false;
  const shifted = formula.replace(pattern, (_full, colPart: string) => {
    matched = true;
    return `${colPart}${toRowNum}`;
  });
  return matched ? shifted : '';
}

/** Rewrites cross-sheet references when a sheet is renamed so linked formulas stay valid. */
function rewriteSheetReferences(sheets: ExTableSheet[], oldName: string, newName: string): ExTableSheet[] {
  const trimmedOld = oldName.trim();
  const trimmedNew = newName.trim();
  if (!trimmedOld || !trimmedNew || trimmedOld.toLowerCase() === trimmedNew.toLowerCase()) return sheets;
  const escaped = trimmedOld.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedQuoted = trimmedOld.replace(/'/g, "''").replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const replacement = formatSheetRefPrefix(trimmedNew);
  const quotedPattern = new RegExp(`'${escapedQuoted}'!`, 'gi');
  const unquotedPattern = new RegExp(`(?<![\\p{L}\\p{N}_'])${escaped}!`, 'giu');
  return sheets.map((sheet) => ({
    ...sheet,
    rows: sheet.rows.map((row) => {
      let changed = false;
      const nextCells: Record<string, string> = {};
      for (const [k, v] of Object.entries(row.cells)) {
        if (typeof v === 'string' && v.trim().startsWith('=')) {
          const updated = v.replace(quotedPattern, replacement).replace(unquotedPattern, replacement);
          if (updated !== v) changed = true;
          nextCells[k] = updated;
        } else {
          nextCells[k] = v;
        }
      }
      return changed ? { ...row, cells: nextCells } : row;
    }),
  }));
}

function ExOptionCell({
  column, value, onChange, onAddOption, onKeyDown, onSelectCell, inputRef,
}: {
  column: ExTableColumn;
  value: string;
  onChange: (value: string) => void;
  onAddOption: (option: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  onSelectCell: () => void;
  inputRef: (element: HTMLElement | null) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [newOption, setNewOption] = useState('');
  const isMulti = column.type === 'multiSelect';
  const isStatus = column.type === 'status';
  const values = isMulti
    ? value.split(',').map((item) => item.trim()).filter(Boolean)
    : value ? [value] : [];
  const options = sortColumnOptions(
    Array.from(new Set([...(column.options ?? []), ...values])),
    column.optionSort,
  );

  const choose = (option: string): void => {
    if (!isMulti) {
      onChange(option);
      setOpen(false);
      return;
    }
    const next = values.includes(option)
      ? values.filter((item) => item !== option)
      : [...values, option];
    onChange(next.join(', '));
  };

  const createOption = (): void => {
    const trimmed = newOption.trim();
    if (!trimmed) return;
    if (!(column.options ?? []).includes(trimmed)) onAddOption(trimmed);
    choose(trimmed);
    setNewOption('');
    if (!isMulti) setOpen(false);
  };

  return (
    <WorkspacePopover
      open={open}
      onOpenChange={(next) => { setOpen(next); if (next) onSelectCell(); }}
      className="status-select-popover"
      role="listbox"
      ariaLabel={`${column.name} options`}
      side="bottom"
      align="start"
      mobileSheet
      trigger={
        <button
          type="button"
          ref={inputRef as (element: HTMLButtonElement | null) => void}
          className="text-table-pill-cell"
          onClick={onSelectCell}
          onFocus={onSelectCell}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setOpen((curr) => !curr);
              return;
            }
            onKeyDown(event);
          }}
          aria-label={`${column.name} cell`}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          {values.length === 0 ? (
            <span className="text-table-pill-empty">—</span>
          ) : (
            values.map((item, index) => (
              <span
                key={`${item}-${index}`}
                className={`status-pill text-table-pill ${resolveOptionToneClass(item, column.optionColors)} ${isStatus ? 'has-status-dot' : ''}`}
              >
                {isStatus && <span className="status-dot" aria-hidden="true" />}
                {item}
              </span>
            ))
          )}
          <ChevronDown size={11} className="ex-pill-chevron" aria-hidden="true" />
        </button>
      }
    >
      {!isMulti && (
        <button type="button" role="option" aria-selected={value === ''} className="status-select-option" onClick={() => choose('')}>
          <span>—</span>
        </button>
      )}
      {options.map((option) => {
        const selected = values.includes(option);
        return (
          <button
            type="button"
            role="option"
            key={option}
            aria-selected={selected}
            className="status-select-option"
            onClick={() => choose(option)}
          >
            <span className={`status-pill ${resolveOptionToneClass(option, column.optionColors)} ${isStatus ? 'has-status-dot' : ''}`}>
              {isStatus && <span className="status-dot" aria-hidden="true" />}
              {option}
            </span>
            {selected && <Check size={13} />}
          </button>
        );
      })}
      <span className="status-select-create">
        <input
          value={newOption}
          onChange={(event) => setNewOption(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); createOption(); } }}
          placeholder="Type a new option…"
          aria-label={`Create ${column.name} option`}
        />
        {newOption.trim() && (
          <button type="button" onClick={createOption} aria-label="Add option">
            <Plus size={13} />
          </button>
        )}
      </span>
    </WorkspacePopover>
  );
}

function ExCellInput({
  column, rawValue, evaluated, onChange, onAddOption, onKeyDown, onSelectCell, inputRef,
}: {
  column: ExTableColumn;
  rawValue: string;
  evaluated: EvaluatedCell;
  onChange: (value: string) => void;
  onAddOption: (option: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  onSelectCell: () => void;
  inputRef: (element: HTMLElement | null) => void;
}): React.ReactElement {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(rawValue);
  const wasFormulaOnFocusRef = useRef(false);

  useEffect(() => {
    if (!focused) setDraft(rawValue);
  }, [focused, rawValue]);

  if (column.type === 'checkbox') {
    return (
      <input
        ref={inputRef as (element: HTMLInputElement | null) => void}
        type="checkbox"
        className="text-table-check"
        checked={rawValue === 'true'}
        onFocus={onSelectCell}
        onChange={(event) => { onSelectCell(); onChange(String(event.target.checked)); }}
        onKeyDown={onKeyDown}
        aria-label={`${column.name} checkbox`}
      />
    );
  }

  if (column.type === 'status' || column.type === 'select' || column.type === 'multiSelect') {
    return (
      <ExOptionCell
        column={column}
        value={rawValue}
        onChange={onChange}
        onAddOption={onAddOption}
        onKeyDown={onKeyDown}
        onSelectCell={onSelectCell}
        inputRef={inputRef}
      />
    );
  }

  const isNumericType = column.type === 'number' || column.type === 'currency' || column.type === 'percent';
  const isNumericResult = isNumericType || typeof evaluated.value === 'number';
  const formatOpts = { numberFormat: column.numberFormat, decimalPlaces: column.decimalPlaces };
  const formattedVal = formatEvaluatedCell(evaluated, column.type, formatOpts);
  const numericVal = typeof evaluated.value === 'number' ? evaluated.value : parseNumeric(String(evaluated.value ?? ''));
  const showVisualProgress = isNumericType
    && !focused
    && !evaluated.error
    && rawValue.trim() !== ''
    && numericVal !== null
    && (column.showAs === 'bar' || column.showAs === 'ring');

  if (showVisualProgress && numericVal !== null) {
    const pct = computeProgressPercent(numericVal, column.barDivideBy ?? 100);
    const fill = optionColorCssVar(column.barColor ?? 'green');
    const showNum = column.barShowNumber !== false;
    const radius = 6.5;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - pct / 100);
    return (
      <button
        type="button"
        ref={inputRef as (element: HTMLButtonElement | null) => void}
        className={`database-number-visual ex-number-visual is-${column.showAs}`}
        aria-label={`${column.name} cell`}
        title={evaluated.isFormula ? `${rawValue} → ${formattedVal}` : formattedVal}
        onClick={() => { setFocused(true); onSelectCell(); }}
        onFocus={onSelectCell}
        onKeyDown={onKeyDown}
      >
        {showNum && <span className="database-number-visual-label" dir="ltr">{formattedVal}</span>}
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

  const displayValue = focused
    ? draft
    : evaluated.isFormula || isNumericType
      ? (rawValue.trim() === '' ? '' : formattedVal)
      : column.type === 'date' && rawValue.trim() && column.dateFormat
        ? (formatPropertyDate(rawValue, column.dateFormat) || rawValue)
        : rawValue;

  const commitNormalizedDraft = (): void => {
    const normalized = normalizeExCellInput(draft, {
      fromFormulaBar: false,
      wasFormula: wasFormulaOnFocusRef.current || evaluated.isFormula,
      isNumericCol: isNumericType,
    });
    if (normalized !== draft) setDraft(normalized);
    if (normalized !== rawValue) onChange(normalized);
  };

  return (
    <input
      ref={inputRef as (element: HTMLInputElement | null) => void}
      dir={(evaluated.isFormula || draft.trim().startsWith('=')) && focused ? 'ltr' : isNumericResult ? 'ltr' : 'auto'}
      autoFocus={focused && (column.showAs === 'bar' || column.showAs === 'ring')}
      className={`text-table-input${isNumericResult ? ' is-number' : ''}${evaluated.isFormula ? ' is-formula' : ''}${evaluated.error ? ' is-error' : ''}`}
      type={column.type === 'date' && !evaluated.isFormula && (focused || !column.dateFormat) ? 'date' : column.type === 'url' && !evaluated.isFormula ? 'url' : 'text'}
      value={displayValue}
      title={evaluated.isFormula ? `${rawValue} → ${formattedVal}` : undefined}
      placeholder={column.type === 'url' ? 'https://…' : ''}
      onFocus={() => {
        wasFormulaOnFocusRef.current = evaluated.isFormula || isFormulaValue(rawValue);
        setDraft(rawValue);
        setFocused(true);
        onSelectCell();
      }}
      onBlur={() => {
        commitNormalizedDraft();
        setFocused(false);
      }}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        onChange(next);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commitNormalizedDraft();
        onKeyDown(event);
      }}
      aria-label={`${column.name} cell`}
    />
  );
}

export const exTableSpec = createReactBlockSpec(
  {
    // Storage/wire discriminator stays 'textTable' for vault & cross-version P2P compatibility.
    type: 'textTable',
    content: 'none',
    propSchema: {
      data: { default: '{}' },
    },
  },
  {
    render: ({ block, editor }) => {
      const [data, setData] = useState<ExTableData>(() => parseExTableData(String(block.props.data ?? '{}')));
      const dataRef = useRef(data);
      dataRef.current = data;

      const isMobile = useMobilePlatform();
      const ui = useEditorUI();
      const blockRootRef = useRef<HTMLDivElement>(null);
      const [search, setSearch] = useState('');
      const [searchOpen, setSearchOpen] = useState(false);
      const [formulaMenuOpen, setFormulaMenuOpen] = useState(false);
      const [filterOpen, setFilterOpen] = useState(false);
      const [sortOpen, setSortOpen] = useState(false);
      const [viewOpen, setViewOpen] = useState(false);
      const [columnMenu, setColumnMenu] = useState<{ mode: 'edit' | 'add'; columnId: string | null; anchor: HTMLElement } | null>(null);
      const [rowMenu, setRowMenu] = useState<string | null>(null);
      const [rowMenuAnchor, setRowMenuAnchor] = useState<HTMLElement | null>(null);
      const [dragRowId, setDragRowId] = useState<string | null>(null);
      const [dropTarget, setDropTarget] = useState<{ rowId: string; place: 'before' | 'after' } | null>(null);
      const [tableMenuOpen, setTableMenuOpen] = useState(false);
      const [titleEditing, setTitleEditing] = useState(false);
      const [titleDraft, setTitleDraft] = useState('');
      const [renamePopoverOpen, setRenamePopoverOpen] = useState(false);
      const [titleIconPickerOpen, setTitleIconPickerOpen] = useState(false);
      const pendingRenameRef = useRef(false);
      const pendingSheetIconRef = useRef(false);
      const titleGroupRef = useRef<HTMLDivElement>(null);
      const [sheetMenuId, setSheetMenuId] = useState<string | null>(null);
      const [sheetMenuAnchor, setSheetMenuAnchor] = useState<HTMLElement | null>(null);
      const [sheetIconTarget, setSheetIconTarget] = useState<{ sheetId: string; anchor: HTMLElement } | null>(null);
      const [sheetRenameId, setSheetRenameId] = useState<string | null>(null);
      const [sheetRenameDraft, setSheetRenameDraft] = useState('');
      const [dragSheetId, setDragSheetId] = useState<string | null>(null);
      const [sheetDropTarget, setSheetDropTarget] = useState<{ sheetId: string; place: 'before' | 'after' } | null>(null);
      const [activeCell, setActiveCell] = useState<{ rowId: string; columnId: string } | null>(null);
      const [formulaBarDraft, setFormulaBarDraft] = useState('');
      const [formulaBarFocused, setFormulaBarFocused] = useState(false);
      const formulaTargetRef = useRef<{ rowId: string; columnId: string; wasFormula: boolean; isNumericCol: boolean } | null>(null);
      const [bulkColumnId, setBulkColumnId] = useState('');
      const [bulkValue, setBulkValue] = useState('');
      const [selectedRows, setSelectedRows] = useState<Set<string>>(() => new Set());
      const selectAllRef = useRef<HTMLInputElement>(null);
      const cellRefs = useRef(new Map<string, HTMLElement>());
      const resizeRef = useRef<{ columnId: string; startX: number; startWidth: number } | null>(null);

      useEffect(() => {
        const parsed = parseExTableData(String(block.props.data ?? '{}'));
        if (JSON.stringify(parsed) !== JSON.stringify(dataRef.current)) setData(parsed);
      }, [block.props.data]);

      const commit = useCallback((next: ExTableData) => {
        dataRef.current = next;
        setData(next);
        editor.updateBlock(block.id, { props: { data: JSON.stringify(next) } } as never);
      }, [block.id, editor]);

      const sheet = useMemo(() => getActiveSheet(data), [data]);

      const updateActiveSheet = useCallback((updater: (current: ExTableSheet) => ExTableSheet) => {
        const current = dataRef.current;
        const active = getActiveSheet(current);
        const nextSheet = updater(active);
        commit({
          ...current,
          sheets: current.sheets.map((item) => item.id === active.id ? nextSheet : item),
        });
      }, [commit]);

      const evaluator = useMemo(() => createWorkbookEvaluator(data), [data]);
      const columnById = useMemo(() => new Map(sheet.columns.map((column) => [column.id, column])), [sheet.columns]);
      const colIndexById = useMemo(() => new Map(sheet.columns.map((column, idx) => [column.id, idx])), [sheet.columns]);
      const rowIndexById = useMemo(() => new Map(sheet.rows.map((row, idx) => [row.id, idx])), [sheet.rows]);

      const visibleColumns = useMemo(
        () => sheet.columns.filter((column) => !(sheet.hidden ?? []).includes(column.id)),
        [sheet.columns, sheet.hidden],
      );

      const rows = useMemo(() => {
        let result = sheet.rows.slice();
        if (sheet.filter && sheet.filter.value.trim()) {
          const needle = sheet.filter.value.trim().toLowerCase();
          result = result.filter((row) => {
            const evalRes = evaluator.getCellByIds(sheet.id, row.id, sheet.filter!.columnId);
            const raw = (row.cells[sheet.filter!.columnId] ?? '').toLowerCase();
            const val = String(evalRes.value ?? '').toLowerCase();
            return raw.includes(needle) || val.includes(needle);
          });
        }
        if (search.trim()) {
          const needle = search.trim().toLowerCase();
          result = result.filter((row) => sheet.columns.some((column) => {
            const raw = (row.cells[column.id] ?? '').toLowerCase();
            const val = String(evaluator.getCellByIds(sheet.id, row.id, column.id).value ?? '').toLowerCase();
            return raw.includes(needle) || val.includes(needle);
          }));
        }
        if (sheet.sort) {
          const { columnId, desc } = sheet.sort;
          const column = columnById.get(columnId);
          result.sort((left, right) => {
            const aEval = evaluator.getCellByIds(sheet.id, left.id, columnId);
            const bEval = evaluator.getCellByIds(sheet.id, right.id, columnId);
            if (column?.type === 'number' || column?.type === 'currency' || column?.type === 'percent' || column?.type === 'checkbox') {
              const aNum = typeof aEval.value === 'number' ? aEval.value : (parseNumeric(String(aEval.value)) ?? 0);
              const bNum = typeof bEval.value === 'number' ? bEval.value : (parseNumeric(String(bEval.value)) ?? 0);
              return aNum - bNum;
            }
            return String(aEval.value ?? '').localeCompare(String(bEval.value ?? ''));
          });
          if (desc) result.reverse();
        }
        return result;
      }, [columnById, evaluator, search, sheet.columns, sheet.filter, sheet.id, sheet.rows, sheet.sort]);

      // Keep activeCell strictly null until the user clicks or focuses a cell so
      // opening a page never leaves A1 pre-highlighted; clear if the active row/column is removed.
      const resolvedActiveCell = useMemo(() => {
        if (activeCell && rowIndexById.has(activeCell.rowId) && colIndexById.has(activeCell.columnId)) {
          return activeCell;
        }
        return null;
      }, [activeCell, colIndexById, rowIndexById]);

      useEffect(() => {
        if (!activeCell) return;
        const onPointerDown = (event: PointerEvent): void => {
          const target = event.target as HTMLElement | null;
          if (!target) return;
          if (blockRootRef.current?.contains(target)) return;
          if (target.closest('.status-select-popover, .ws-popover-content, .ws-block-menu, .text-table-popover, .icon-picker')) return;
          setActiveCell(null);
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
      }, [activeCell]);

      const activeCoord = useMemo(() => {
        if (!resolvedActiveCell) return '—';
        const rIdx = rowIndexById.get(resolvedActiveCell.rowId);
        const cIdx = colIndexById.get(resolvedActiveCell.columnId);
        if (rIdx === undefined || cIdx === undefined) return '—';
        return formatCellCoord(rIdx, cIdx);
      }, [colIndexById, resolvedActiveCell, rowIndexById]);

      const activeRawValue = useMemo(() => {
        if (!resolvedActiveCell) return '';
        const row = sheet.rows.find((item) => item.id === resolvedActiveCell.rowId);
        return row?.cells[resolvedActiveCell.columnId] ?? '';
      }, [resolvedActiveCell, sheet.rows]);

      useEffect(() => {
        if (!formulaBarFocused) setFormulaBarDraft(activeRawValue);
      }, [activeRawValue, formulaBarFocused]);

      // Live active-column numeric stats for formula bar summary
      const activeColumnStats = useMemo(() => {
        if (!resolvedActiveCell) return null;
        const col = columnById.get(resolvedActiveCell.columnId);
        if (!col) return null;
        const nums: number[] = [];
        for (const row of rows) {
          const ev = evaluator.getCellByIds(sheet.id, row.id, col.id);
          if (!ev.error && typeof ev.value === 'number' && Number.isFinite(ev.value)) nums.push(ev.value);
        }
        if (nums.length === 0) return null;
        const sum = nums.reduce((acc, v) => acc + v, 0);
        const avg = sum / nums.length;
        return {
          sum: formatEvaluatedCell({ raw: String(sum), value: sum, isFormula: false }, col.type),
          avg: formatEvaluatedCell({ raw: String(avg), value: avg, isFormula: false }, col.type),
        };
      }, [columnById, evaluator, resolvedActiveCell, rows, sheet.id]);

      const updateCell = (rowId: string, columnId: string, value: string): void => {
        updateActiveSheet((current) => ({
          ...current,
          rows: current.rows.map((row) => row.id === rowId ? { ...row, cells: { ...row.cells, [columnId]: value } } : row),
        }));
      };

      const addRowWithFocus = (focusColumnId?: string): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        const prevRow = currentSheet.rows[currentSheet.rows.length - 1];
        const prevRowNum = currentSheet.rows.length;
        const newRowNum = currentSheet.rows.length + 1;
        const initialCells: Record<string, string> = {};
        for (const col of currentSheet.columns) {
          const prevVal = prevRow?.cells[col.id] ?? '';
          if (prevRow && prevRowNum >= 1 && isFormulaValue(prevVal)) {
            const shifted = shiftRowFormula(prevVal, prevRowNum, newRowNum);
            if (shifted) { initialCells[col.id] = shifted; continue; }
          }
          if (col.type === 'checkbox') initialCells[col.id] = 'false';
          else if (col.type === 'status' && col.options?.[0]) initialCells[col.id] = col.options[0];
        }
        const row: ExTableRow = { id: nextExId('row'), cells: initialCells };
        updateActiveSheet((current) => ({ ...current, rows: [...current.rows, row] }));
        const targetColId = focusColumnId ?? visibleColumns[0]?.id ?? currentSheet.columns[0]?.id;
        if (targetColId) {
          setActiveCell({ rowId: row.id, columnId: targetColId });
          window.requestAnimationFrame(() => cellRefs.current.get(`${row.id}:${targetColId}`)?.focus());
        }
      };

      const addRow = (): void => addRowWithFocus();

      const insertColumnRelative = (refId: string, side: 'left' | 'right'): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        const index = currentSheet.columns.findIndex((c) => c.id === refId);
        const column: ExTableColumn = {
          id: nextExId('col'),
          name: `Column ${currentSheet.columns.length + 1}`,
          type: 'text',
          width: 150,
        };
        updateActiveSheet((current) => {
          const next = current.columns.slice();
          const insertIdx = index < 0 ? next.length : side === 'left' ? index : index + 1;
          next.splice(insertIdx, 0, column);
          return { ...current, columns: next };
        });
        setColumnMenu(null);
      };

      const duplicateColumn = (columnId: string): void => {
        updateActiveSheet((current) => {
          const index = current.columns.findIndex((c) => c.id === columnId);
          if (index < 0) return current;
          const source = current.columns[index]!;
          const copyId = nextExId('col');
          const copyCol: ExTableColumn = { ...structuredClone(source), id: copyId, name: `${source.name} copy` };
          const nextCols = current.columns.slice();
          nextCols.splice(index + 1, 0, copyCol);
          const nextRows = current.rows.map((row) => ({
            ...row,
            cells: { ...row.cells, [copyId]: row.cells[columnId] ?? '' },
          }));
          return { ...current, columns: nextCols, rows: nextRows };
        });
        setColumnMenu(null);
      };

      const renameExOptionInRows = (columnId: string, oldName: string, newName: string): void => {
        updateActiveSheet((current) => {
          const col = current.columns.find((c) => c.id === columnId);
          if (!col) return current;
          return {
            ...current,
            rows: current.rows.map((row) => {
              const raw = row.cells[columnId] ?? '';
              if (!raw) return row;
              if (col.type === 'multiSelect') {
                const parts = raw.split(',').map((item) => item.trim());
                if (!parts.includes(oldName)) return row;
                return { ...row, cells: { ...row.cells, [columnId]: parts.map((item) => (item === oldName ? newName : item)).join(', ') } };
              }
              if (raw !== oldName) return row;
              return { ...row, cells: { ...row.cells, [columnId]: newName } };
            }),
          };
        });
      };

      const insertRowAt = (refRowId: string, place: 'above' | 'below'): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        const initialCells: Record<string, string> = {};
        for (const col of currentSheet.columns) {
          if (col.type === 'checkbox') initialCells[col.id] = 'false';
          else if (col.type === 'status' && col.options?.[0]) initialCells[col.id] = col.options[0];
        }
        const row: ExTableRow = { id: nextExId('row'), cells: initialCells };
        updateActiveSheet((current) => {
          const idx = current.rows.findIndex((item) => item.id === refRowId);
          const nextRows = current.rows.slice();
          const insertIdx = idx < 0 ? nextRows.length : place === 'above' ? idx : idx + 1;
          nextRows.splice(insertIdx, 0, row);
          return { ...current, rows: nextRows };
        });
        const firstColId = visibleColumns[0]?.id ?? currentSheet.columns[0]?.id;
        if (firstColId) {
          setActiveCell({ rowId: row.id, columnId: firstColId });
          window.requestAnimationFrame(() => cellRefs.current.get(`${row.id}:${firstColId}`)?.focus());
        }
      };

      const reorderExRows = (fromRowId: string, toRowId: string, place: 'before' | 'after'): void => {
        if (fromRowId === toRowId) return;
        updateActiveSheet((current) => {
          const fromIdx = current.rows.findIndex((r) => r.id === fromRowId);
          if (fromIdx < 0) return current;
          const nextRows = current.rows.slice();
          const [moved] = nextRows.splice(fromIdx, 1);
          const targetIdx = nextRows.findIndex((r) => r.id === toRowId);
          if (targetIdx < 0) return current;
          nextRows.splice(place === 'before' ? targetIdx : targetIdx + 1, 0, moved!);
          return { ...current, rows: nextRows };
        });
      };

      const clearRowValues = (rowId: string): void => {
        updateActiveSheet((current) => ({
          ...current,
          rows: current.rows.map((row) => (row.id === rowId ? { ...row, cells: {} } : row)),
        }));
      };

      const handleGridPaste = (event: React.ClipboardEvent<HTMLElement>, startRowIndex: number, startColIndex: number): void => {
        const text = event.clipboardData?.getData('text/plain') ?? '';
        if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
        const grid = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n$/, '').split('\n').map((line) => line.split('\t'));
        if (grid.length <= 1 && (grid[0]?.length ?? 0) <= 1) return;
        event.preventDefault();
        event.stopPropagation();
        const targetRowIds = rows.map((r) => r.id);
        const targetCols = visibleColumns;
        updateActiveSheet((current) => {
          const nextRows = current.rows.map((r) => ({ ...r, cells: { ...r.cells } }));
          const rowIndexMap = new Map(nextRows.map((r, i) => [r.id, i]));
          for (let rOff = 0; rOff < grid.length; rOff += 1) {
            const pastedLine = grid[rOff]!;
            let targetIdx: number;
            const existingRowId = targetRowIds[startRowIndex + rOff];
            if (existingRowId !== undefined && rowIndexMap.has(existingRowId)) {
              targetIdx = rowIndexMap.get(existingRowId)!;
            } else {
              const appended: ExTableRow = { id: nextExId('row'), cells: {} };
              nextRows.push(appended);
              targetIdx = nextRows.length - 1;
            }
            for (let cOff = 0; cOff < pastedLine.length; cOff += 1) {
              const col = targetCols[startColIndex + cOff];
              if (!col) break;
              const rawCell = pastedLine[cOff] ?? '';
              const matchedOpt = (col.type === 'status' || col.type === 'select') && col.options?.length
                ? col.options.find((opt) => opt.toLowerCase() === rawCell.trim().toLowerCase())
                : undefined;
              nextRows[targetIdx]!.cells[col.id] = matchedOpt ?? rawCell;
            }
          }
          return { ...current, rows: nextRows };
        });
      };

      const activeColumn = resolvedActiveCell ? columnById.get(resolvedActiveCell.columnId) ?? null : null;
      const isActiveColNumeric = Boolean(
        activeColumn && (activeColumn.type === 'number' || activeColumn.type === 'currency' || activeColumn.type === 'percent'),
      );
      const isFormulaBarExpression = isFormulaValue(formulaBarDraft);

      const commitFormulaBar = (nextDraft = formulaBarDraft): void => {
        const target = formulaTargetRef.current ?? (resolvedActiveCell ? {
          rowId: resolvedActiveCell.rowId,
          columnId: resolvedActiveCell.columnId,
          wasFormula: isFormulaValue(activeRawValue),
          isNumericCol: isActiveColNumeric,
        } : null);
        if (!target) return;
        const normalized = normalizeExCellInput(nextDraft, {
          fromFormulaBar: true,
          wasFormula: target.wasFormula,
          isNumericCol: target.isNumericCol,
        });
        setFormulaBarDraft(normalized);
        const currentSheet = getActiveSheet(dataRef.current);
        const existingVal = currentSheet.rows.find((item) => item.id === target.rowId)?.cells[target.columnId] ?? '';
        if (normalized !== existingVal) {
          updateCell(target.rowId, target.columnId, normalized);
        }
      };

      const insertQuickFormula = (fnName: 'SUM' | 'AVERAGE' | 'MIN' | 'MAX' | 'COUNT' | 'IF'): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        if (currentSheet.columns.length === 0) return;
        const isNumericColumn = (col: ExTableColumn | undefined): boolean => Boolean(
          col && (col.type === 'currency' || col.type === 'number' || col.type === 'percent'),
        );
        const activeCol = resolvedActiveCell ? currentSheet.columns.find((c) => c.id === resolvedActiveCell.columnId) : undefined;
        const activeRowIdx = resolvedActiveCell ? currentSheet.rows.findIndex((r) => r.id === resolvedActiveCell.rowId) : -1;
        const activeRaw = activeRowIdx >= 0 && activeCol ? (currentSheet.rows[activeRowIdx]!.cells[activeCol.id] ?? '').trim() : '';
        const isOverwriteSafe = activeRowIdx >= 1 && (activeRaw === '' || /^=(SUM|AVERAGE|MIN|MAX|COUNT|IF)\(/i.test(activeRaw));

        if (isOverwriteSafe && activeCol) {
          const colIdx = currentSheet.columns.findIndex((c) => c.id === activeCol.id);
          const colLetter = colIndexToLetter(colIdx);
          const endExcelRow = activeRowIdx; // strictly above active row (1-based row activeRowIdx + 1) -> never #CIRC!
          const formula = fnName === 'IF'
            ? `=IF(${colLetter}1>0, "Yes", "No")`
            : `=${fnName}(${colLetter}1:${colLetter}${Math.max(1, endExcelRow)})`;
          setFormulaBarDraft(formula);
          updateCell(currentSheet.rows[activeRowIdx]!.id, activeCol.id, formula);
          return;
        }

        // Occupied cell: smartly append a summary row at the bottom instead of clobbering existing data/formulas.
        const fallbackNumeric = [...currentSheet.columns].reverse().find((c) => isNumericColumn(c));
        const targetColId = (isNumericColumn(activeCol) ? activeCol!.id : undefined)
          ?? fallbackNumeric?.id
          ?? activeCol?.id
          ?? currentSheet.columns[0]!.id;
        const targetColIdx = currentSheet.columns.findIndex((c) => c.id === targetColId);
        if (targetColIdx < 0 || currentSheet.rows.length === 0) return;
        const colLetter = colIndexToLetter(targetColIdx);
        const lastDataExcelRow = currentSheet.rows.length;
        const formula = fnName === 'IF'
          ? `=IF(${colLetter}1>0, "Yes", "No")`
          : `=${fnName}(${colLetter}1:${colLetter}${lastDataExcelRow})`;
        const firstTextCol = currentSheet.columns.find((c) => c.type === 'text');
        const label = fnName === 'SUM' ? 'Total' : fnName === 'AVERAGE' ? 'Average' : fnName === 'MIN' ? 'Min' : fnName === 'MAX' ? 'Max' : fnName === 'COUNT' ? 'Count' : 'Formula';
        const newRow: ExTableRow = {
          id: nextExId('row'),
          cells: {
            ...(firstTextCol && firstTextCol.id !== targetColId ? { [firstTextCol.id]: label } : {}),
            [targetColId]: formula,
          },
        };
        updateActiveSheet((current) => ({ ...current, rows: [...current.rows, newRow] }));
        setActiveCell({ rowId: newRow.id, columnId: targetColId });
        setFormulaBarDraft(formula);
      };

      const createColumnWithSpec = (name: string, type: ExTableColumnType): void => {
        const column: ExTableColumn = {
          id: nextExId('col'),
          name: name.trim() || `Column ${getActiveSheet(dataRef.current).columns.length + 1}`,
          type,
          width: 150,
          ...(type === 'status' ? { options: ['Not started', 'In progress', 'Done'] } : type === 'select' || type === 'multiSelect' ? { options: ['Option 1', 'Option 2'] } : {}),
          ...(type === 'currency' ? { numberFormat: 'usd' } : type === 'percent' ? { numberFormat: 'percent' } : {}),
        };
        updateActiveSheet((current) => ({ ...current, columns: [...current.columns, column] }));
      };

      const addColumn = (anchorEl?: HTMLElement): void => {
        if (anchorEl) {
          setColumnMenu({ mode: 'add', columnId: null, anchor: anchorEl });
          return;
        }
        const currentSheet = getActiveSheet(dataRef.current);
        const column: ExTableColumn = {
          id: nextExId('col'),
          name: `Column ${currentSheet.columns.length + 1}`,
          type: 'text',
          width: 150,
        };
        updateActiveSheet((current) => ({ ...current, columns: [...current.columns, column] }));
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
          const anchor = document.querySelector<HTMLElement>(`[data-text-table-column="${CSS.escape(column.id)}"]`);
          if (anchor) setColumnMenu({ mode: 'edit', columnId: column.id, anchor });
        }));
      };

      const addSheet = (): void => {
        const current = dataRef.current;
        let idx = current.sheets.length + 1;
        while (current.sheets.some((s) => s.name.toLowerCase() === `sheet ${idx}`)) idx += 1;
        const created = createBlankSheet(idx);
        setSelectedRows(new Set());
        setBulkColumnId('');
        setBulkValue('');
        setActiveCell(null);
        commit({
          ...current,
          activeSheetId: created.id,
          sheets: [...current.sheets, created],
        });
      };

      const switchSheet = (sheetId: string): void => {
        if (sheetId === dataRef.current.activeSheetId) return;
        setSelectedRows(new Set());
        setBulkColumnId('');
        setBulkValue('');
        setActiveCell(null);
        setColumnMenu(null);
        setRowMenu(null);
        commit({ ...dataRef.current, activeSheetId: sheetId });
      };

      const duplicateSheet = (sheetId: string): void => {
        const current = dataRef.current;
        const source = current.sheets.find((s) => s.id === sheetId);
        if (!source) return;
        const copy: ExTableSheet = {
          ...structuredClone(source),
          id: nextExId('sheet'),
          name: `${source.name} copy`,
          rows: source.rows.map((r) => ({ id: nextExId('row'), cells: { ...r.cells } })),
        };
        commit({
          ...current,
          activeSheetId: copy.id,
          sheets: [...current.sheets, copy],
        });
        setSheetMenuId(null);
      };

      const deleteSheet = (sheetId: string): void => {
        const current = dataRef.current;
        if (current.sheets.length <= 1) return;
        const idx = current.sheets.findIndex((s) => s.id === sheetId);
        const remaining = current.sheets.filter((s) => s.id !== sheetId);
        const nextActive = current.activeSheetId === sheetId
          ? remaining[Math.max(0, idx - 1)]!.id
          : current.activeSheetId;
        setSelectedRows(new Set());
        setActiveCell(null);
        setSheetMenuId(null);
        commit({ ...current, activeSheetId: nextActive, sheets: remaining });
      };

      const reorderSheets = (fromSheetId: string, toSheetId: string, place: 'before' | 'after'): void => {
        if (fromSheetId === toSheetId) return;
        const current = dataRef.current;
        const fromIdx = current.sheets.findIndex((s) => s.id === fromSheetId);
        if (fromIdx < 0) return;
        const nextSheets = current.sheets.slice();
        const [moved] = nextSheets.splice(fromIdx, 1);
        const targetIdx = nextSheets.findIndex((s) => s.id === toSheetId);
        if (targetIdx < 0 || !moved) return;
        nextSheets.splice(place === 'before' ? targetIdx : targetIdx + 1, 0, moved);
        commit({ ...current, sheets: nextSheets });
      };

      const moveSheetBy = (sheetId: string, delta: -1 | 1): void => {
        const current = dataRef.current;
        const idx = current.sheets.findIndex((s) => s.id === sheetId);
        const nextIdx = idx + delta;
        if (idx < 0 || nextIdx < 0 || nextIdx >= current.sheets.length) return;
        const nextSheets = current.sheets.slice();
        const [moved] = nextSheets.splice(idx, 1);
        if (!moved) return;
        nextSheets.splice(nextIdx, 0, moved);
        commit({ ...current, sheets: nextSheets });
        setSheetMenuId(null);
      };

      const commitSheetRename = (sheetId: string): void => {
        const trimmed = sheetRenameDraft.trim();
        setSheetRenameId(null);
        const current = dataRef.current;
        const target = current.sheets.find((s) => s.id === sheetId);
        if (!trimmed || !target || trimmed === target.name) return;
        const updatedSheets = rewriteSheetReferences(
          current.sheets.map((s) => s.id === sheetId ? { ...s, name: trimmed } : s),
          target.name,
          trimmed,
        );
        commit({ ...current, sheets: updatedSheets });
      };

      const commitTitle = (): void => {
        const name = titleDraft.trim() || 'EX Table';
        setTitleEditing(false);
        if (name !== dataRef.current.name || dataRef.current.hideTitle) {
          commit({ ...dataRef.current, name, hideTitle: false });
        }
      };

      const startTitleRename = (): void => {
        setTitleDraft(dataRef.current.name || 'EX Table');
        if (dataRef.current.hideTitle) commit({ ...dataRef.current, hideTitle: false });
        setTitleEditing(true);
      };

      const openRenamePopover = (defer = false): void => {
        if (dataRef.current.hideTitle) commit({ ...dataRef.current, hideTitle: false });
        if (defer) {
          pendingRenameRef.current = true;
          window.requestAnimationFrame(() => {
            setRenamePopoverOpen(true);
          });
        } else {
          setRenamePopoverOpen(true);
        }
      };

      useEffect(() => {
        const onRename = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId === block.id) openRenamePopover();
        };
        const onEditIcon = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId === block.id) {
            if (dataRef.current.hideTitle) commit({ ...dataRef.current, hideTitle: false });
            window.requestAnimationFrame(() => setTitleIconPickerOpen(true));
          }
        };
        document.addEventListener('al-dafter:ex-table-rename', onRename);
        document.addEventListener('al-dafter:ex-table-edit-icon', onEditIcon);
        return () => {
          document.removeEventListener('al-dafter:ex-table-rename', onRename);
          document.removeEventListener('al-dafter:ex-table-edit-icon', onEditIcon);
        };
      }, [block.id, commit]);

      const applyBulkEdit = (): void => {
        const column = sheet.columns.find((item) => item.id === bulkColumnId);
        if (!column || selectedRows.size === 0) return;
        updateActiveSheet((current) => ({
          ...current,
          rows: current.rows.map((row) => selectedRows.has(row.id)
            ? { ...row, cells: { ...row.cells, [column.id]: bulkValue } }
            : row),
        }));
        setBulkColumnId('');
        setBulkValue('');
      };

      const updateColumn = (id: string, patch: Partial<ExTableColumn>): void => {
        updateActiveSheet((current) => ({
          ...current,
          columns: current.columns.map((column) => {
            if (column.id !== id) return column;
            const next = { ...column, ...patch };
            if ((next.type === 'status' || next.type === 'select' || next.type === 'multiSelect') && (!next.options || next.options.length === 0)) {
              next.options = next.type === 'status' ? ['Not started', 'In progress', 'Done'] : ['Option 1', 'Option 2'];
            }
            return next;
          }),
        }));
      };

      const addColumnOption = (columnId: string, option: string): void => {
        updateActiveSheet((current) => ({
          ...current,
          columns: current.columns.map((column) => column.id === columnId
            ? { ...column, options: Array.from(new Set([...(column.options ?? []), option])) }
            : column),
        }));
      };

      const deleteColumn = (id: string): void => {
        updateActiveSheet((current) => ({
          ...current,
          columns: current.columns.filter((column) => column.id !== id),
          frozenUpTo: current.frozenUpTo === id ? undefined : current.frozenUpTo,
          rows: current.rows.map((row) => {
            const cells = { ...row.cells };
            delete cells[id];
            return { ...row, cells };
          }),
        }));
        setColumnMenu(null);
      };

      const duplicateRow = (id: string): void => {
        updateActiveSheet((current) => {
          const index = current.rows.findIndex((row) => row.id === id);
          if (index < 0) return current;
          const source = current.rows[index]!;
          const copy: ExTableRow = { id: nextExId('row'), cells: { ...source.cells } };
          const rowsNext = current.rows.slice();
          rowsNext.splice(index + 1, 0, copy);
          return { ...current, rows: rowsNext };
        });
      };

      const deleteRow = (id: string): void => {
        updateActiveSheet((current) => ({ ...current, rows: current.rows.filter((row) => row.id !== id) }));
        setSelectedRows((curr) => {
          if (!curr.has(id)) return curr;
          const next = new Set(curr);
          next.delete(id);
          return next;
        });
      };

      const toggleRowSelected = (id: string): void => setSelectedRows((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
      const allRowsSelected = rows.length > 0 && rows.every((row) => selectedRows.has(row.id));
      const someRowsSelected = selectedRows.size > 0 && !allRowsSelected;
      useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = someRowsSelected; }, [someRowsSelected]);
      const toggleAllRows = (): void => setSelectedRows((current) => current.size >= rows.length ? new Set() : new Set(rows.map((row) => row.id)));
      const deleteSelectedRows = (): void => {
        updateActiveSheet((current) => ({ ...current, rows: current.rows.filter((row) => !selectedRows.has(row.id)) }));
        setSelectedRows(new Set());
        setBulkColumnId('');
        setBulkValue('');
      };
      const duplicateSelectedRows = (): void => {
        updateActiveSheet((current) => {
          const copies = current.rows
            .filter((row) => selectedRows.has(row.id))
            .map((row) => ({ id: nextExId('row'), cells: { ...row.cells } }));
          return { ...current, rows: [...current.rows, ...copies] };
        });
        setSelectedRows(new Set());
        setBulkColumnId('');
        setBulkValue('');
      };

      const focusCell = (rowIndex: number, columnIndex: number): void => {
        const row = rows[rowIndex];
        const column = visibleColumns[columnIndex];
        if (!row || !column) return;
        setActiveCell({ rowId: row.id, columnId: column.id });
        const element = cellRefs.current.get(`${row.id}:${column.id}`);
        element?.focus();
        if (element instanceof HTMLInputElement && element.type !== 'checkbox') element.select();
      };

      const onCellKeyDown = (event: React.KeyboardEvent<HTMLElement>, rowIndex: number, columnIndex: number): void => {
        const key = event.key;
        if (key === 'Escape') { event.preventDefault(); (event.target as HTMLElement).blur(); return; }
        if (key === 'Tab') {
          event.preventDefault();
          const next = columnIndex + (event.shiftKey ? -1 : 1);
          if (next < 0) focusCell(rowIndex - 1, visibleColumns.length - 1);
          else if (next >= visibleColumns.length) focusCell(rowIndex + 1, 0);
          else focusCell(rowIndex, next);
          return;
        }
        if (key === 'Enter') {
          event.preventDefault();
          if (rowIndex + 1 < rows.length) {
            focusCell(rowIndex + 1, columnIndex);
          } else if (!hasActiveFilters) {
            addRowWithFocus(visibleColumns[columnIndex]?.id);
          }
          return;
        }
        if (key === 'ArrowDown') { event.preventDefault(); focusCell(rowIndex + 1, columnIndex); return; }
        if (key === 'ArrowUp') { event.preventDefault(); focusCell(rowIndex - 1, columnIndex); return; }
        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          const target = event.target;
          const isRtl = document.documentElement.dir === 'rtl';
          const delta = (key === 'ArrowRight' ? 1 : -1) * (isRtl ? -1 : 1);
          if (target instanceof HTMLInputElement && target.type !== 'checkbox') {
            const atStart = target.selectionStart === 0 && target.selectionEnd === 0;
            const atEnd = target.selectionStart === target.value.length && target.selectionEnd === target.value.length;
            if ((key === 'ArrowLeft' && atStart) || (key === 'ArrowRight' && atEnd)) {
              event.preventDefault();
              focusCell(rowIndex, columnIndex + delta);
            }
          } else {
            event.preventDefault();
            focusCell(rowIndex, columnIndex + delta);
          }
        }
      };

      const startResize = (event: React.PointerEvent<HTMLSpanElement>, column: ExTableColumn): void => {
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = { columnId: column.id, startX: event.clientX, startWidth: column.width ?? 150 };
        const move = (moveEvent: PointerEvent): void => {
          const resize = resizeRef.current;
          if (!resize) return;
          const delta = (moveEvent.clientX - resize.startX) * (document.documentElement.dir === 'rtl' ? -1 : 1);
          const width = Math.max(80, Math.min(640, resize.startWidth + delta));
          setData((current) => {
            const active = getActiveSheet(current);
            return {
              ...current,
              sheets: current.sheets.map((item) => item.id === active.id
                ? { ...item, columns: item.columns.map((c) => c.id === resize.columnId ? { ...c, width } : c) }
                : item),
            };
          });
        };
        const finish = (): void => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', finish);
          resizeRef.current = null;
          commit(dataRef.current);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', finish);
      };

      const menuColumn = columnMenu?.columnId ? columnById.get(columnMenu.columnId) ?? null : null;
      const allHidden = visibleColumns.length === 0;
      const hasActiveFilters = Boolean(search.trim() || (sheet.filter && sheet.filter.value.trim()));
      const selectColWidth = isMobile ? 30 : 60;
      const frozenIndex = sheet.frozenUpTo ? visibleColumns.findIndex((col) => col.id === sheet.frozenUpTo) : -1;
      const frozenIds = new Set(frozenIndex >= 0 ? visibleColumns.slice(0, frozenIndex + 1).map((col) => col.id) : []);
      const frozenLeft = new Map<string, number>();
      {
        let offset = 0;
        for (const col of visibleColumns) {
          if (!frozenIds.has(col.id)) break;
          frozenLeft.set(col.id, offset);
          offset += col.width ?? 150;
        }
      }
      const tableWidth = selectColWidth + 36 + visibleColumns.reduce((sum, column) => sum + (column.width ?? 150), 0) + 30 + (isMobile ? 34 : 18);

      const toolbarMinimized = data.toolbarMinimized === true;
      const toggleToolbarMinimized = (): void => {
        const nextMinimized = !toolbarMinimized;
        if (nextMinimized) {
          setSearchOpen(false);
          setFormulaMenuOpen(false);
          setFilterOpen(false);
          setSortOpen(false);
        }
        commit({
          ...dataRef.current,
          toolbarMinimized: nextMinimized || undefined,
        });
      };

      return (
        <div
          ref={blockRootRef}
          className="text-table-block ex-table-block"
          data-block-id={block.id}
          contentEditable={false}
          onMouseDown={(event) => {
            // Isolate clicks inside EX Table chrome from ProseMirror so non-input
            // clicks (headers, row numbers, padding) never trigger NodeSelection
            // that swallows subsequent typing or overwrites the block.
            event.stopPropagation();
          }}
          onTouchStart={(event) => {
            if ((event.target as HTMLElement | null)?.closest('input, button, select, textarea, a, label')) event.stopPropagation();
          }}
          onKeyDown={(event) => {
            // Let global modifier shortcuts (Ctrl+K workspace search, Ctrl+Z/Y, Ctrl+P/T/N, etc.)
            // bubble to window/document; isolate plain editing/navigation keys from BlockNote.
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            event.stopPropagation();
          }}
        >
          {/* Single Consolidated EX Table Toolbar: Title + Compact Inline Formula Bar + Actions */}
          <div className={`text-table-toolbar ex-table-toolbar${toolbarMinimized ? ' is-minimized' : ''}`}>
            <div ref={titleGroupRef} className="ex-table-title-group">
              {!data.hideTitle && data.icon && (
                <button
                  type="button"
                  className="ex-table-icon-btn"
                  aria-label="Change EX table icon"
                  title="Change icon"
                  onClick={() => setTitleIconPickerOpen(true)}
                >
                  <PageIcon name={data.icon} size={18} />
                </button>
              )}
              {!data.hideTitle && (titleEditing ? (
                <input
                  className="text-table-name-input"
                  autoFocus
                  value={titleDraft}
                  dir="auto"
                  aria-label="EX table title"
                  placeholder="EX Table"
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                    if (event.key === 'Escape') { event.preventDefault(); setTitleEditing(false); }
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="text-table-name"
                  aria-label="Rename EX table"
                  title="Click to rename"
                  onClick={startTitleRename}
                >
                  {data.name || 'EX Table'}
                </button>
              ))}
              <WorkspacePopover
                open={tableMenuOpen}
                onOpenChange={setTableMenuOpen}
                onCloseAutoFocus={(event) => {
                  if (pendingRenameRef.current) {
                    event.preventDefault();
                    pendingRenameRef.current = false;
                  }
                }}
                className="ws-block-menu text-table-popover text-table-menu-popover"
                role="menu"
                ariaLabel="EX table menu"
                align="start"
                mobileSheet
                trigger={
                  <button
                    type="button"
                    className="text-table-tool text-table-menu-button"
                    aria-label="EX table menu"
                    aria-expanded={tableMenuOpen}
                  >
                    <MoreHorizontal size={15} />
                  </button>
                }
              >
                <div className="ws-block-menu-type">EX Table</div>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { pendingRenameRef.current = true; setTableMenuOpen(false); openRenamePopover(true); }}><span className="ws-block-menu-glyph"><Pencil size={13} /></span><span>Rename</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { pendingRenameRef.current = true; setTableMenuOpen(false); if (dataRef.current.hideTitle) commit({ ...dataRef.current, hideTitle: false }); window.requestAnimationFrame(() => setTitleIconPickerOpen(true)); }}><span className="ws-block-menu-glyph"><Smile size={13} /></span><span>Edit icon</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); addRow(); }}><span className="ws-block-menu-glyph"><Plus size={13} /></span><span>Add row</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); addColumn(); }}><span className="ws-block-menu-glyph"><Plus size={13} /></span><span>Add column</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); addSheet(); }}><span className="ws-block-menu-glyph"><Table2 size={13} /></span><span>Add sheet</span></button>
                <div className="prop-menu-divider" />
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); setSearch(''); updateActiveSheet((s) => ({ ...s, filter: null, sort: null })); }}><span className="ws-block-menu-glyph"><X size={13} /></span><span>Clear filters &amp; sort</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); updateActiveSheet((s) => ({ ...s, columns: s.columns.map((column) => ({ ...column, width: undefined })) })); }}><span className="ws-block-menu-glyph"><SortAsc size={13} /></span><span>Reset column widths</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { setTableMenuOpen(false); commit({ ...dataRef.current, hideTitle: !dataRef.current.hideTitle }); }}><span className="ws-block-menu-glyph"><Eye size={13} /></span><span>{data.hideTitle ? 'Show title' : 'Hide title'}</span></button>
                <div className="prop-menu-divider" />
                <button type="button" role="menuitem" className="ws-block-menu-item danger-menu-item text-table-danger" onClick={() => { setTableMenuOpen(false); editor.removeBlocks([block.id]); }}><span className="ws-block-menu-glyph"><Trash2 size={13} /></span><span>Delete</span></button>
              </WorkspacePopover>
              <WorkspaceRenamePopover
                open={renamePopoverOpen}
                onOpenChange={setRenamePopoverOpen}
                anchor={titleGroupRef.current ?? undefined}
                value={data.name || 'EX Table'}
                icon={data.icon || 'table-2'}
                placeholder="EX Table"
                ariaLabel="Rename EX table"
                onCommit={(nextName) => commit({ ...dataRef.current, name: nextName, hideTitle: false })}
                onSelectIcon={(nextIcon) => commit({ ...dataRef.current, icon: nextIcon, hideTitle: false })}
                onRemoveIcon={() => commit({ ...dataRef.current, icon: undefined })}
              />
              {titleIconPickerOpen && (
                <IconPicker
                  value={data.icon ?? ''}
                  anchor={titleGroupRef.current}
                  ariaLabel="Choose EX table icon"
                  onSelect={(nextIcon) => commit({ ...dataRef.current, icon: nextIcon, hideTitle: false })}
                  onRemove={() => commit({ ...dataRef.current, icon: undefined })}
                  onClose={() => setTitleIconPickerOpen(false)}
                  onError={ui.onError}
                />
              )}
            </div>

            {!toolbarMinimized && (
              <div className="ex-toolbar-formula">
                <span
                  className="ex-cell-coord"
                  title={activeColumn ? `${formatSheetRefPrefix(sheet.name)}${activeCoord} · ${activeColumn.name}` : `${formatSheetRefPrefix(sheet.name)}${activeCoord}`}
                >
                  {activeCoord}
                </span>
                <span className={`ex-fx-label${isFormulaBarExpression ? ' is-formula-active' : ''}`} aria-hidden="true">fx</span>
                <input
                  type="text"
                  dir={isFormulaBarExpression || isActiveColNumeric ? 'ltr' : 'auto'}
                  className={`ex-formula-input${isFormulaBarExpression ? ' is-formula-active' : ''}`}
                  aria-label="Formula bar"
                  placeholder={isActiveColNumeric || isFormulaBarExpression ? '=B1*C1' : 'Value or =formula'}
                  disabled={rows.length === 0 || visibleColumns.length === 0}
                  value={formulaBarDraft}
                  onFocus={() => {
                    let targetCell = resolvedActiveCell;
                    if (!targetCell && rows[0] && visibleColumns[0]) {
                      targetCell = { rowId: rows[0].id, columnId: visibleColumns[0].id };
                      setActiveCell(targetCell);
                    }
                    if (targetCell) {
                      const col = columnById.get(targetCell.columnId);
                      const rawVal = sheet.rows.find((item) => item.id === targetCell!.rowId)?.cells[targetCell.columnId] ?? '';
                      formulaTargetRef.current = {
                        rowId: targetCell.rowId,
                        columnId: targetCell.columnId,
                        wasFormula: isFormulaValue(rawVal),
                        isNumericCol: Boolean(col && (col.type === 'number' || col.type === 'currency' || col.type === 'percent')),
                      };
                      setFormulaBarDraft(rawVal);
                    }
                    setFormulaBarFocused(true);
                  }}
                  onChange={(event) => setFormulaBarDraft(event.target.value)}
                  onBlur={() => {
                    setFormulaBarFocused(false);
                    commitFormulaBar();
                    formulaTargetRef.current = null;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && resolvedActiveCell) {
                      event.preventDefault();
                      commitFormulaBar();
                      formulaTargetRef.current = null;
                      setFormulaBarFocused(false);
                      event.currentTarget.blur();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      formulaTargetRef.current = null;
                      setFormulaBarDraft(activeRawValue);
                      setFormulaBarFocused(false);
                      event.currentTarget.blur();
                    }
                  }}
                />
              </div>
            )}

            <div className={`ex-table-actions${searchOpen ? ' is-search-open' : ''}${toolbarMinimized ? ' is-minimized' : ''}`}>
              <WorkspaceTooltip label={toolbarMinimized ? 'Expand' : 'Minimize'} side="top">
                <button
                  type="button"
                  className={`text-table-tool ex-minimize-btn${toolbarMinimized ? ' is-minimized' : ''}`}
                  aria-label={toolbarMinimized ? 'Expand EX table toolbar' : 'Minimize EX table toolbar'}
                  aria-expanded={!toolbarMinimized}
                  onClick={toggleToolbarMinimized}
                >
                  {toolbarMinimized ? <ChevronsLeft size={14} /> : <ChevronsRight size={14} />}
                </button>
              </WorkspaceTooltip>
              {!toolbarMinimized && (
                <>
                  <WorkspacePopover
                    open={formulaMenuOpen}
                    onOpenChange={setFormulaMenuOpen}
                    className="ws-block-menu ex-formula-menu"
                    role="menu"
                    ariaLabel="Insert formula"
                    align="end"
                    mobileSheet
                    trigger={
                      <button
                        type="button"
                        className={`text-table-tool ex-autosum-btn${formulaMenuOpen ? ' is-active' : ''}`}
                        aria-label="Formulas"
                        aria-haspopup="menu"
                        aria-expanded={formulaMenuOpen}
                        title="Insert formula (SUM, AVG, MIN, MAX, COUNT)"
                      >
                        <Sigma size={14} />
                        <ChevronDown size={10} className="ex-sigma-caret" aria-hidden="true" />
                      </button>
                    }
                  >
                    <div className="ws-block-menu-type">Formulas</div>
                    {([
                      { fn: 'SUM', tag: 'SUM', label: 'Sum' },
                      { fn: 'AVERAGE', tag: 'AVG', label: 'Average' },
                      { fn: 'MIN', tag: 'MIN', label: 'Minimum' },
                      { fn: 'MAX', tag: 'MAX', label: 'Maximum' },
                      { fn: 'COUNT', tag: 'COUNT', label: 'Count' },
                    ] as const).map((entry) => (
                      <button
                        key={entry.fn}
                        type="button"
                        role="menuitem"
                        className="ws-block-menu-item ex-formula-menu-item"
                        disabled={rows.length === 0}
                        onClick={() => {
                          setFormulaMenuOpen(false);
                          insertQuickFormula(entry.fn);
                        }}
                      >
                        <span className="ex-formula-menu-tag">{entry.tag}</span>
                        <span className="ex-formula-menu-desc">{entry.label}</span>
                      </button>
                    ))}
                  </WorkspacePopover>
                  {searchOpen ? (
                    <span className="text-table-search ex-table-search">
                      <Search size={13} />
                      <input
                        autoFocus
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            event.preventDefault();
                            event.stopPropagation();
                            setSearch('');
                            setSearchOpen(false);
                          }
                        }}
                        placeholder="Search"
                        aria-label="Search EX table"
                      />
                      <button type="button" aria-label="Close EX table search" onClick={() => { setSearch(''); setSearchOpen(false); }}>
                        <X size={12} />
                      </button>
                    </span>
                  ) : (
                    <button type="button" className="text-table-tool" aria-label="Search EX table" title="Search" onClick={() => setSearchOpen(true)}>
                      <Search size={14} />
                    </button>
                  )}
                  <WorkspacePopover
                    open={filterOpen}
                    onOpenChange={setFilterOpen}
                    className="text-table-popover"
                    role="dialog"
                    ariaLabel="Filter EX table"
                    align="end"
                    trigger={
                      <button type="button" className={`text-table-tool ${sheet.filter ? 'is-active' : ''}`} aria-label="Filter EX table" title="Filter">
                        <Filter size={14} />
                      </button>
                    }
                  >
                    <strong>Filter</strong>
                    <WorkspaceSelect
                      aria-label="Filter column"
                      value={sheet.filter?.columnId ?? ''}
                      onChange={(event) => updateActiveSheet((current) => ({
                        ...current,
                        filter: event.target.value ? { columnId: event.target.value, value: current.filter?.value ?? '' } : null,
                      }))}
                    >
                      <option value="">No filter</option>
                      {sheet.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                    </WorkspaceSelect>
                    {sheet.filter && (
                      <input
                        className="text-table-popover-input"
                        value={sheet.filter.value}
                        onChange={(event) => updateActiveSheet((current) => ({
                          ...current,
                          filter: current.filter ? { ...current.filter, value: event.target.value } : null,
                        }))}
                        placeholder="Contains…"
                        aria-label="Filter value"
                      />
                    )}
                  </WorkspacePopover>
                  <WorkspacePopover
                    open={sortOpen}
                    onOpenChange={setSortOpen}
                    className="text-table-popover"
                    role="dialog"
                    ariaLabel="Sort EX table"
                    align="end"
                    trigger={
                      <button type="button" className={`text-table-tool ${sheet.sort ? 'is-active' : ''}`} aria-label="Sort EX table" title="Sort">
                        <SortAsc size={14} />
                      </button>
                    }
                  >
                    <strong>Sort</strong>
                    <WorkspaceSelect
                      aria-label="Sort column"
                      value={sheet.sort?.columnId ?? ''}
                      onChange={(event) => updateActiveSheet((current) => ({
                        ...current,
                        sort: event.target.value ? { columnId: event.target.value, desc: current.sort?.desc ?? false } : null,
                      }))}
                    >
                      <option value="">No sort</option>
                      {sheet.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                    </WorkspaceSelect>
                    {sheet.sort && (
                      <button
                        type="button"
                        className="text-table-sort-direction"
                        onClick={() => updateActiveSheet((current) => ({
                          ...current,
                          sort: current.sort ? { ...current.sort, desc: !current.sort.desc } : null,
                        }))}
                      >
                        {sheet.sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />}
                        {sheet.sort.desc ? 'Descending' : 'Ascending'}
                      </button>
                    )}
                  </WorkspacePopover>
                </>
              )}
              <WorkspacePopover
                open={viewOpen}
                onOpenChange={setViewOpen}
                className="text-table-popover"
                role="dialog"
                ariaLabel="Column visibility"
                align="end"
                trigger={
                  <button type="button" className="text-table-tool" aria-label="Column visibility" title="Show or hide columns">
                    <Eye size={14} />
                  </button>
                }
              >
                <strong>Columns</strong>
                {sheet.columns.map((column) => (
                  <label key={column.id} className="text-table-visibility">
                    <input
                      type="checkbox"
                      checked={!(sheet.hidden ?? []).includes(column.id)}
                      onChange={() => {
                        updateActiveSheet((current) => {
                          const hidden = new Set(current.hidden ?? []);
                          if (hidden.has(column.id)) hidden.delete(column.id); else hidden.add(column.id);
                          return { ...current, hidden: [...hidden] };
                        });
                      }}
                    />
                    {column.name}
                  </label>
                ))}
              </WorkspacePopover>
              {!toolbarMinimized && (
                <button type="button" className="ex-table-new-btn" onClick={addRow} aria-label="New EX table row">
                  <Plus size={13} /><span>New</span>
                </button>
              )}
            </div>
          </div>

          {/* Spreadsheet Grid */}
          <div className="text-table-scroll">
            <table className="text-table ex-table" style={{ width: tableWidth }}>
              <colgroup>
                <col style={{ width: selectColWidth }} />
                <col style={{ width: 38 }} />
                {visibleColumns.map((column) => <col key={column.id} style={{ width: column.width ?? 150 }} />)}
                <col style={{ width: 30 }} />
                <col style={isMobile ? { width: 34 } : undefined} />
              </colgroup>
              <thead>
                <tr>
                  <th className="text-table-select-head">
                    <div className="table-select-head-inner">
                      <input ref={selectAllRef} type="checkbox" aria-label="Select all rows" checked={allRowsSelected} onChange={toggleAllRows} />
                    </div>
                  </th>
                  <th className="ex-row-num-head" aria-label="Row number">#</th>
                  {visibleColumns.map((column) => {
                    const origColIdx = colIndexById.get(column.id) ?? 0;
                    const letter = colIndexToLetter(origColIdx);
                    const sorted = sheet.sort?.columnId === column.id;
                    const isActiveCol = resolvedActiveCell?.columnId === column.id;
                    const isFrozen = frozenIds.has(column.id);
                    const iconNode = PropertyIconGlyph({ icon: column.icon, size: 14 }) ?? columnTypeIcon(column.type);
                    return (
                      <th
                        key={column.id}
                        className={[isActiveCol ? 'is-active-col' : '', isFrozen ? 'is-frozen' : ''].filter(Boolean).join(' ') || undefined}
                        style={isFrozen ? { left: frozenLeft.get(column.id) ?? 0 } : undefined}
                      >
                        <div className="text-table-head">
                          <button
                            type="button"
                            className="text-table-head-name"
                            data-text-table-column={column.id}
                            aria-label={`Edit ${column.name}`}
                            aria-expanded={columnMenu?.mode === 'edit' && columnMenu.columnId === column.id}
                            onClick={(event) => {
                              const btn = event.currentTarget;
                              setColumnMenu((curr) => (curr?.mode === 'edit' && curr.columnId === column.id
                                ? null
                                : { mode: 'edit', columnId: column.id, anchor: btn }));
                            }}
                            title={column.description ? `${column.name}: ${column.description}` : `Column ${letter} · Edit ${column.name}`}
                          >
                            <span className="ex-col-letter" aria-hidden="true">{letter}</span>
                            <span className="text-table-type-glyph" aria-hidden="true">{iconNode}</span>
                            <span className="ex-col-label">{column.name}</span>
                            {sorted && <span className="ex-sort-arrow" aria-hidden="true">{sheet.sort?.desc ? '↓' : '↑'}</span>}
                          </button>
                          <span className="text-table-resize" onPointerDown={(event) => startResize(event, column)} aria-hidden="true" />
                        </div>
                      </th>
                    );
                  })}
                  <th className="text-table-add-column">
                    <button type="button" aria-label="Add column" title="Add column" onClick={(event) => addColumn(event.currentTarget)}>
                      <Plus size={14} />
                    </button>
                  </th>
                  <th className="text-table-row-actions-head" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => {
                  const origRowIdx = rowIndexById.get(row.id) ?? rowIndex;
                  const excelRowNum = origRowIdx + 1;
                  const isMenuOpenHere = rowMenu === row.id;
                  const isDropBefore = dropTarget?.rowId === row.id && dropTarget.place === 'before';
                  const isDropAfter = dropTarget?.rowId === row.id && dropTarget.place === 'after';
                  return (
                    <tr
                      key={row.id}
                      className={[
                        selectedRows.has(row.id) ? 'is-selected-row' : '',
                        resolvedActiveCell?.rowId === row.id ? 'is-active-row' : '',
                        isMenuOpenHere ? 'is-menu-selected' : '',
                        dragRowId === row.id ? 'is-row-dragging' : '',
                        isDropBefore ? 'is-drag-over-before' : '',
                        isDropAfter ? 'is-drag-over-after' : '',
                      ].filter(Boolean).join(' ') || undefined}
                      onDragOver={(event) => {
                        if (!dragRowId || dragRowId === row.id) return;
                        event.preventDefault();
                        const rect = event.currentTarget.getBoundingClientRect();
                        const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                        setDropTarget((curr) => (curr?.rowId === row.id && curr.place === place ? curr : { rowId: row.id, place }));
                      }}
                      onDrop={(event) => {
                        if (!dragRowId || dragRowId === row.id) return;
                        event.preventDefault();
                        const place = dropTarget?.rowId === row.id ? dropTarget.place : 'after';
                        const fromId = dragRowId;
                        setDragRowId(null);
                        setDropTarget(null);
                        reorderExRows(fromId, row.id, place);
                      }}
                    >
                      <td className="text-table-select">
                        <div className="table-row-gutter">
                          {!isMobile && (
                            <>
                              <WorkspaceTooltip label="Add row below" side="bottom">
                                <button
                                  type="button"
                                  className="table-row-gutter-btn table-row-add-btn"
                                  aria-label={`Add row below row ${rowIndex + 1}`}
                                  onClick={() => insertRowAt(row.id, 'below')}
                                >
                                  <Plus size={12} />
                                </button>
                              </WorkspaceTooltip>
                              <WorkspaceTooltip label="Drag to move · Click to open menu" side="bottom" disabled={isMenuOpenHere}>
                                <button
                                  type="button"
                                  className="table-row-gutter-btn table-row-grip-btn"
                                  aria-label={`Row actions for row ${rowIndex + 1}`}
                                  aria-expanded={isMenuOpenHere}
                                  draggable
                                  onDragStart={(event) => {
                                    setDragRowId(row.id);
                                    event.dataTransfer.effectAllowed = 'move';
                                    event.dataTransfer.setData('text/plain', row.id);
                                  }}
                                  onDragEnd={() => {
                                    setDragRowId(null);
                                    setDropTarget(null);
                                  }}
                                  onClick={(event) => {
                                    const btn = event.currentTarget;
                                    if (rowMenu === row.id) { setRowMenu(null); setRowMenuAnchor(null); }
                                    else { setRowMenuAnchor(btn); setRowMenu(row.id); }
                                  }}
                                >
                                  <GripVertical size={12} />
                                </button>
                              </WorkspaceTooltip>
                            </>
                          )}
                          <input
                            type="checkbox"
                            aria-label={`Select row ${rowIndex + 1}`}
                            checked={selectedRows.has(row.id)}
                            onChange={() => toggleRowSelected(row.id)}
                          />
                        </div>
                      </td>
                      <td className={`ex-row-num${resolvedActiveCell?.rowId === row.id ? ' is-active-row' : ''}`} aria-hidden="true">{excelRowNum}</td>
                      {visibleColumns.map((column, columnIndex) => {
                        const isSelected = resolvedActiveCell?.rowId === row.id && resolvedActiveCell?.columnId === column.id;
                        const evaluated = evaluator.getCellByIds(sheet.id, row.id, column.id);
                        const isFrozen = frozenIds.has(column.id);
                        return (
                          <td
                            key={column.id}
                            className={[
                              'ex-cell',
                              isSelected ? 'is-active-cell' : '',
                              evaluated.error ? 'has-formula-error' : '',
                              column.wrap ? 'is-wrapped' : '',
                              isFrozen ? 'is-frozen' : '',
                            ].filter(Boolean).join(' ')}
                            style={isFrozen ? { left: frozenLeft.get(column.id) ?? 0 } : undefined}
                            onClick={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                            onPaste={(event) => handleGridPaste(event, rowIndex, columnIndex)}
                          >
                            <ExCellInput
                              column={column}
                              rawValue={row.cells[column.id] ?? ''}
                              evaluated={evaluated}
                              inputRef={(element) => {
                                if (element) cellRefs.current.set(`${row.id}:${column.id}`, element);
                                else cellRefs.current.delete(`${row.id}:${column.id}`);
                              }}
                              onSelectCell={() => setActiveCell({ rowId: row.id, columnId: column.id })}
                              onChange={(value) => updateCell(row.id, column.id, value)}
                              onAddOption={(option) => addColumnOption(column.id, option)}
                              onKeyDown={(event) => onCellKeyDown(event, rowIndex, columnIndex)}
                            />
                          </td>
                        );
                      })}
                      <td className="text-table-add-column" />
                      <td className="text-table-row-actions">
                        {isMobile && (
                          <button
                            type="button"
                            aria-label="Row actions"
                            aria-expanded={isMenuOpenHere}
                            onClick={(event) => {
                              if (rowMenu === row.id) { setRowMenu(null); setRowMenuAnchor(null); }
                              else { setRowMenuAnchor(event.currentTarget); setRowMenu(row.id); }
                            }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {visibleColumns.length > 0 && (
                <tfoot>
                  <tr>
                    <td className="text-table-select" aria-hidden="true" />
                    <td className="ex-row-num ex-total-sigma" aria-hidden="true">Σ</td>
                    {visibleColumns.map((column) => (
                      <td key={column.id}>
                        <div className="text-table-calc-cell">
                          <WorkspaceSelect
                            aria-label={`Calculate ${column.name}`}
                            className="text-table-calc-select"
                            value={sheet.aggregate?.[column.id] ?? ''}
                            onChange={(event) => {
                              updateActiveSheet((current) => {
                                const aggregate = { ...(current.aggregate ?? {}) };
                                if (event.target.value) aggregate[column.id] = event.target.value as ExTableAggregate;
                                else delete aggregate[column.id];
                                return { ...current, aggregate };
                              });
                            }}
                          >
                            <option value="">Calculate</option>
                            <option value="count">Count</option>
                            <option value="sum">Sum</option>
                            <option value="average">Average</option>
                            <option value="min">Min</option>
                            <option value="max">Max</option>
                          </WorkspaceSelect>
                          {sheet.aggregate?.[column.id] && (
                            <span className="text-table-calc-value" dir="ltr">
                              {aggregateEvaluatedColumn(sheet, rows, column, sheet.aggregate[column.id]!, evaluator)}
                            </span>
                          )}
                        </div>
                      </td>
                    ))}
                    <td className="text-table-add-column" aria-hidden="true" />
                    <td className="text-table-row-actions" aria-hidden="true" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          <div className="ex-bottom-bar">
            <div className="ex-sheet-tabs" role="tablist" aria-label="EX Table sheets">
              {data.sheets.map((item) => {
                const isActive = item.id === sheet.id;
                if (sheetRenameId === item.id) {
                  return (
                    <input
                      key={item.id}
                      className="ex-sheet-tab-input"
                      autoFocus
                      dir="auto"
                      aria-label="Sheet name"
                      value={sheetRenameDraft}
                      onChange={(event) => setSheetRenameDraft(event.target.value)}
                      onBlur={() => commitSheetRename(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') { event.preventDefault(); commitSheetRename(item.id); }
                        if (event.key === 'Escape') { event.preventDefault(); setSheetRenameId(null); }
                      }}
                    />
                  );
                }
                const isSheetDragging = dragSheetId === item.id;
                const isSheetDropBefore = sheetDropTarget?.sheetId === item.id && sheetDropTarget.place === 'before';
                const isSheetDropAfter = sheetDropTarget?.sheetId === item.id && sheetDropTarget.place === 'after';
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    data-sheet-id={item.id}
                    draggable={data.sheets.length > 1}
                    className={`ex-sheet-tab${isActive ? ' is-active' : ''}${isSheetDragging ? ' is-sheet-dragging' : ''}${isSheetDropBefore ? ' is-sheet-drop-before' : ''}${isSheetDropAfter ? ' is-sheet-drop-after' : ''}`}
                    onDragStart={(event) => {
                      if (data.sheets.length <= 1) return;
                      event.stopPropagation();
                      setSheetMenuId(null);
                      setDragSheetId(item.id);
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('application/x-al-dafter-ex-sheet', item.id);
                      event.dataTransfer.setData('text/plain', item.id);
                    }}
                    onDragOver={(event) => {
                      const sourceId = dragSheetId || event.dataTransfer.getData('application/x-al-dafter-ex-sheet');
                      if (!sourceId || sourceId === item.id) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.dataTransfer.dropEffect = 'move';
                      const rect = event.currentTarget.getBoundingClientRect();
                      const isRtl = document.documentElement.dir === 'rtl';
                      const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
                      const before = isRtl ? ratio > 0.5 : ratio < 0.5;
                      const place: 'before' | 'after' = before ? 'before' : 'after';
                      setSheetDropTarget((prev) => (prev?.sheetId === item.id && prev.place === place ? prev : { sheetId: item.id, place }));
                    }}
                    onDragLeave={(event) => {
                      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                      setSheetDropTarget((prev) => (prev?.sheetId === item.id ? null : prev));
                    }}
                    onDrop={(event) => {
                      const sourceId = dragSheetId || event.dataTransfer.getData('application/x-al-dafter-ex-sheet');
                      if (!sourceId || sourceId === item.id) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      const isRtl = document.documentElement.dir === 'rtl';
                      const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0.5;
                      const place: 'before' | 'after' = sheetDropTarget?.sheetId === item.id
                        ? sheetDropTarget.place
                        : ((isRtl ? ratio > 0.5 : ratio < 0.5) ? 'before' : 'after');
                      reorderSheets(sourceId, item.id, place);
                      setDragSheetId(null);
                      setSheetDropTarget(null);
                    }}
                    onDragEnd={(event) => {
                      event.stopPropagation();
                      setDragSheetId(null);
                      setSheetDropTarget(null);
                    }}
                    onClick={(event) => {
                      if (isActive) {
                        setSheetMenuAnchor(event.currentTarget);
                        setSheetMenuId((curr) => curr === item.id ? null : item.id);
                      } else {
                        switchSheet(item.id);
                      }
                    }}
                    onDoubleClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setSheetMenuId(null);
                      setSheetRenameDraft(item.name);
                      setSheetRenameId(item.id);
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      setSheetMenuAnchor(event.currentTarget);
                      setSheetMenuId(item.id);
                    }}
                    title={isActive
                      ? `${item.name} (click for sheet options, double-click to rename${data.sheets.length > 1 ? ', drag to reorder' : ''})`
                      : `Switch to ${item.name} (double-click to rename${data.sheets.length > 1 ? ', drag to reorder' : ''})`}
                  >
                    <PageIcon name={item.icon || 'table-2'} size={13} />
                    <span dir="auto">{item.name}</span>
                  </button>
                );
              })}
              <button type="button" className="ex-sheet-add" aria-label="Add sheet" title="Add sheet" onClick={addSheet}>
                <Plus size={13} />
              </button>
              {sheetMenuId && sheetMenuAnchor && (() => {
                const target = data.sheets.find((s) => s.id === sheetMenuId);
                if (!target) return null;
                return (
                  <WorkspacePopover
                    open
                    onOpenChange={(open) => { if (!open) setSheetMenuId(null); }}
                    onCloseAutoFocus={(event) => {
                      if (pendingSheetIconRef.current) {
                        event.preventDefault();
                        pendingSheetIconRef.current = false;
                      }
                    }}
                    anchor={sheetMenuAnchor}
                    className="text-table-popover text-table-menu-popover ex-sheet-menu"
                    role="menu"
                    ariaLabel="Sheet options"
                    side="top"
                    align="start"
                    mobileSheet
                  >
                    <button type="button" role="menuitem" onClick={() => { setSheetMenuId(null); setSheetRenameDraft(target.name); setSheetRenameId(target.id); }}>
                      <Pencil size={13} />Rename sheet
                    </button>
                    <button type="button" role="menuitem" onClick={() => { const anchor = sheetMenuAnchor; pendingSheetIconRef.current = true; setSheetMenuId(null); if (anchor) window.requestAnimationFrame(() => setSheetIconTarget({ sheetId: target.id, anchor })); }}>
                      <Smile size={13} />Change icon
                    </button>
                    <button type="button" role="menuitem" onClick={() => duplicateSheet(target.id)}>
                      <Copy size={13} />Duplicate sheet
                    </button>
                    {data.sheets.length > 1 && (() => {
                      const idx = data.sheets.findIndex((s) => s.id === target.id);
                      return (
                        <>
                          <button type="button" role="menuitem" disabled={idx <= 0} onClick={() => moveSheetBy(target.id, -1)}>
                            <ArrowLeft size={13} />Move left
                          </button>
                          <button type="button" role="menuitem" disabled={idx < 0 || idx >= data.sheets.length - 1} onClick={() => moveSheetBy(target.id, 1)}>
                            <ArrowRight size={13} />Move right
                          </button>
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      role="menuitem"
                      className="danger-menu-item text-table-danger"
                      disabled={data.sheets.length <= 1}
                      onClick={() => deleteSheet(target.id)}
                    >
                      <Trash2 size={13} />Delete sheet
                    </button>
                  </WorkspacePopover>
                );
              })()}
              {sheetIconTarget && (() => {
                const targetSheet = data.sheets.find((s) => s.id === sheetIconTarget.sheetId);
                if (!targetSheet) return null;
                return (
                  <IconPicker
                    value={targetSheet.icon ?? ''}
                    anchor={sheetIconTarget.anchor}
                    ariaLabel={`Choose icon for ${targetSheet.name}`}
                    onSelect={(nextIcon) => {
                      const current = dataRef.current;
                      commit({
                        ...current,
                        sheets: current.sheets.map((s) => (s.id === targetSheet.id ? { ...s, icon: nextIcon } : s)),
                      });
                    }}
                    onRemove={() => {
                      const current = dataRef.current;
                      commit({
                        ...current,
                        sheets: current.sheets.map((s) => {
                          if (s.id !== targetSheet.id) return s;
                          const next = { ...s };
                          delete next.icon;
                          return next;
                        }),
                      });
                    }}
                    onClose={() => setSheetIconTarget(null)}
                    onError={ui.onError}
                  />
                );
              })()}
            </div>
            <button type="button" className="text-table-add-row ex-inline-add-row" onClick={addRow}><Plus size={13} />New row</button>
            <div className="ex-formula-stats">
              <span>{rows.length} row{rows.length === 1 ? '' : 's'}</span>
              {activeColumnStats && (
                <>
                  <span>Sum <strong>{activeColumnStats.sum}</strong></span>
                  <span>Avg <strong>{activeColumnStats.avg}</strong></span>
                </>
              )}
            </div>
          </div>
          {allHidden && <p className="text-table-empty">Every column is hidden. Re-enable one from the Columns menu.</p>}
          {rows.length === 0 && !allHidden && hasActiveFilters && <p className="text-table-empty">No rows match the current filter.</p>}
          {selectedRows.size > 0 && (
            <div className="database-selection-pill text-table-selection-pill" role="toolbar" aria-label="Bulk edit selected rows">
              <strong className="bulk-edit-count">{selectedRows.size} selected</strong>
              <span className="bulk-pill-divider" aria-hidden="true" />
              <div className="bulk-property-chips" role="group" aria-label="Edit a property">
                {visibleColumns.map((column) => (
                  <button
                    type="button"
                    key={column.id}
                    className={`bulk-property-chip${bulkColumnId === column.id ? ' is-armed' : ''}`}
                    aria-label={`Edit ${column.name}`}
                    aria-pressed={bulkColumnId === column.id}
                    onClick={() => {
                      const nextDefault = column.type === 'checkbox' ? 'false' : '';
                      setBulkColumnId(column.id);
                      setBulkValue((current) => bulkColumnId === column.id ? current : nextDefault);
                    }}
                  >
                    <span className="bulk-chip-icon" aria-hidden="true">{PropertyIconGlyph({ icon: column.icon, size: 13 }) ?? columnTypeIcon(column.type)}</span>
                    {column.name}
                  </button>
                ))}
              </div>
              <span className="bulk-pill-divider" aria-hidden="true" />
              {bulkColumnId && (() => {
                const bulkColumn = columnById.get(bulkColumnId);
                return (
                  <>
                    {bulkColumn?.type === 'checkbox' ? (
                      <WorkspaceSelect aria-label="Bulk edit value" value={bulkValue || 'false'} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="true">Checked</option>
                        <option value="false">Unchecked</option>
                      </WorkspaceSelect>
                    ) : (bulkColumn?.type === 'status' || bulkColumn?.type === 'select') && (bulkColumn.options?.length ?? 0) > 0 ? (
                      <WorkspaceSelect aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="">Empty</option>
                        {(bulkColumn.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                      </WorkspaceSelect>
                    ) : (
                      <input
                        type={bulkColumn?.type === 'date' ? 'date' : 'text'}
                        aria-label="Bulk edit value"
                        placeholder="New value"
                        value={bulkValue}
                        onChange={(event) => setBulkValue(event.target.value)}
                        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyBulkEdit(); } }}
                      />
                    )}
                    <button type="button" className="bulk-edit-apply text-table-bulk-apply" onClick={applyBulkEdit}>Apply</button>
                  </>
                );
              })()}
              <button type="button" className="bulk-pill-icon" aria-label="Delete selected rows" onClick={deleteSelectedRows}><Trash2 size={14} /></button>
              <button type="button" className="bulk-pill-icon" aria-label="Duplicate selected rows" onClick={duplicateSelectedRows}><Copy size={14} /></button>
              <button type="button" className="bulk-pill-icon" aria-label="Clear row selection" onClick={() => setSelectedRows(new Set())}>×</button>
            </div>
          )}

          {/* Shared Notion Column Property Menu for EX Table */}
          {columnMenu && (() => {
            if (columnMenu.mode === 'edit' && !menuColumn) return null;
            const unifiedCol: UnifiedPropertyColumn = menuColumn
              ? {
                  id: menuColumn.id,
                  name: menuColumn.name,
                  type: menuColumn.type,
                  icon: menuColumn.icon,
                  description: menuColumn.description,
                  options: menuColumn.options,
                  optionColors: menuColumn.optionColors,
                  optionSort: menuColumn.optionSort,
                  width: menuColumn.width,
                  format: menuColumn.numberFormat ?? (menuColumn.type === 'currency' ? 'usd' : menuColumn.type === 'percent' ? 'percent' : undefined),
                  decimalPlaces: menuColumn.decimalPlaces,
                  showAs: menuColumn.showAs,
                  barColor: menuColumn.barColor,
                  barDivideBy: menuColumn.barDivideBy,
                  barShowNumber: menuColumn.barShowNumber,
                  dateFormat: menuColumn.dateFormat,
                  wrap: menuColumn.wrap,
                }
              : { id: '', name: '', type: 'text', width: 150 };
            const sortDir = menuColumn && sheet.sort?.columnId === menuColumn.id
              ? (sheet.sort.desc ? 'desc' : 'asc')
              : null;
            return (
              <PropertyMenu
                open
                onOpenChange={(open) => { if (!open) setColumnMenu(null); }}
                anchor={columnMenu.anchor}
                mode={columnMenu.mode}
                column={unifiedCol}
                availableTypes={EX_PROPERTY_TYPE_CHOICES}
                sortDirection={sortDir}
                currentCalculation={menuColumn ? (sheet.aggregate?.[menuColumn.id] ?? '') : ''}
                calculateOptions={EX_CALCULATE_CHOICES}
                isFrozen={Boolean(menuColumn && frozenIds.has(menuColumn.id))}
                isHidden={Boolean(menuColumn && (sheet.hidden ?? []).includes(menuColumn.id))}
                canDelete={sheet.columns.length > 1}
                containerName={data.name || 'EX Table'}
                confirmDelete={false}
                onCreateColumn={(name, type) => createColumnWithSpec(name, type as ExTableColumnType)}
                onPatch={(patch) => {
                  if (!menuColumn) return;
                  const exPatch: Partial<ExTableColumn> = {};
                  if (patch.name !== undefined) exPatch.name = patch.name;
                  if (patch.type !== undefined) exPatch.type = patch.type as ExTableColumnType;
                  if ('icon' in patch) exPatch.icon = patch.icon;
                  if ('description' in patch) exPatch.description = patch.description;
                  if (patch.options !== undefined) exPatch.options = patch.options;
                  if ('optionColors' in patch) exPatch.optionColors = patch.optionColors;
                  if ('optionSort' in patch) exPatch.optionSort = patch.optionSort;
                  if (patch.width !== undefined) exPatch.width = patch.width;
                  if ('format' in patch) exPatch.numberFormat = patch.format;
                  if ('decimalPlaces' in patch) exPatch.decimalPlaces = patch.decimalPlaces;
                  if ('showAs' in patch) exPatch.showAs = patch.showAs;
                  if ('barColor' in patch) exPatch.barColor = patch.barColor;
                  if ('barDivideBy' in patch) exPatch.barDivideBy = patch.barDivideBy;
                  if ('barShowNumber' in patch) exPatch.barShowNumber = patch.barShowNumber;
                  if ('dateFormat' in patch) exPatch.dateFormat = patch.dateFormat;
                  if ('wrap' in patch) exPatch.wrap = patch.wrap;
                  updateColumn(menuColumn.id, exPatch);
                }}
                onRenameOption={(oldName, newName) => {
                  if (menuColumn) renameExOptionInRows(menuColumn.id, oldName, newName);
                }}
                onFilter={menuColumn ? () => {
                  updateActiveSheet((curr) => ({ ...curr, filter: { columnId: menuColumn.id, value: curr.filter?.columnId === menuColumn.id ? curr.filter.value : '' } }));
                  setFilterOpen(true);
                } : undefined}
                onSort={menuColumn ? (direction) => {
                  updateActiveSheet((curr) => ({
                    ...curr,
                    sort: direction ? { columnId: menuColumn.id, desc: direction === 'desc' } : null,
                  }));
                } : undefined}
                onCalculate={menuColumn ? (value) => {
                  updateActiveSheet((curr) => {
                    const aggregate = { ...(curr.aggregate ?? {}) };
                    if (value) aggregate[menuColumn.id] = value as ExTableAggregate;
                    else delete aggregate[menuColumn.id];
                    return { ...curr, aggregate };
                  });
                } : undefined}
                onToggleFreeze={menuColumn ? () => {
                  updateActiveSheet((curr) => ({
                    ...curr,
                    frozenUpTo: frozenIds.has(menuColumn.id) ? undefined : menuColumn.id,
                  }));
                } : undefined}
                onToggleHide={menuColumn ? () => {
                  updateActiveSheet((curr) => {
                    const hidden = new Set(curr.hidden ?? []);
                    if (hidden.has(menuColumn.id)) hidden.delete(menuColumn.id);
                    else hidden.add(menuColumn.id);
                    return { ...curr, hidden: [...hidden] };
                  });
                } : undefined}
                onInsertLeft={menuColumn ? () => insertColumnRelative(menuColumn.id, 'left') : undefined}
                onInsertRight={menuColumn ? () => insertColumnRelative(menuColumn.id, 'right') : undefined}
                onDuplicate={menuColumn ? () => duplicateColumn(menuColumn.id) : undefined}
                onDelete={menuColumn ? () => deleteColumn(menuColumn.id) : undefined}
              />
            );
          })()}

          {/* Unified EX Table Row Menu (left of grip handle, zero Move up/down clutter) */}
          {rowMenu && rowMenuAnchor && (() => {
            const origIdx = rowIndexById.get(rowMenu);
            const rowNumLabel = origIdx !== undefined ? `Row ${origIdx + 1}` : 'Row';
            const anchorRect = rowMenuAnchor.getBoundingClientRect();
            const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
            const rowMenuSide = isRtl
              ? (window.innerWidth - anchorRect.right >= 240 ? 'right' as const : 'left' as const)
              : (anchorRect.left >= 240 ? 'left' as const : 'right' as const);
            return (
              <WorkspacePopover
                open
                onOpenChange={(open) => { if (!open) { setRowMenu(null); setRowMenuAnchor(null); } }}
                anchor={rowMenuAnchor}
                className="ws-block-menu text-table-row-menu"
                role="menu"
                ariaLabel="Row actions"
                side={rowMenuSide}
                align="start"
                sideOffset={6}
                mobileSheet
              >
                <div className="ws-block-menu-type">{rowNumLabel}</div>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { insertRowAt(rowMenu, 'above'); setRowMenu(null); setRowMenuAnchor(null); }}><span className="ws-block-menu-glyph"><Plus size={13} /></span><span>Insert row above</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { insertRowAt(rowMenu, 'below'); setRowMenu(null); setRowMenuAnchor(null); }}><span className="ws-block-menu-glyph"><Plus size={13} /></span><span>Insert row below</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { duplicateRow(rowMenu); setRowMenu(null); setRowMenuAnchor(null); }}><span className="ws-block-menu-glyph"><Copy size={13} /></span><span>Duplicate row</span></button>
                <button type="button" role="menuitem" className="ws-block-menu-item" onClick={() => { clearRowValues(rowMenu); setRowMenu(null); setRowMenuAnchor(null); }}><span className="ws-block-menu-glyph"><X size={13} /></span><span>Clear row values</span></button>
                <div className="prop-menu-divider" />
                <button type="button" role="menuitem" className="ws-block-menu-item danger-menu-item text-table-danger" onClick={() => { deleteRow(rowMenu); setRowMenu(null); setRowMenuAnchor(null); }}><span className="ws-block-menu-glyph"><Trash2 size={13} /></span><span>Delete row</span></button>
              </WorkspacePopover>
            );
          })()}
        </div>
      );
    },
  },
)();
