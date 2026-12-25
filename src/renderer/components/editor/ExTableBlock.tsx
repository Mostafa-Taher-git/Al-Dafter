import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import {
  ArrowDown, ArrowUp, Check, ChevronDown, Copy, Eye, Filter, MoreHorizontal,
  Pencil, Plus, Search, Sigma, SortAsc, Table2, Trash2, X,
} from 'lucide-react';
import { NotionSelect } from '../NotionSelect';
import { NotionPopover } from '../RadixUI';
import { statusClass } from '../database-shared';
import { shouldAutoFocusInput } from '../../viewport';
import {
  EX_COLUMN_TYPES,
  aggregateEvaluatedColumn,
  buildAutoSumFormula,
  colIndexToLetter,
  createBlankSheet,
  createWorkbookEvaluator,
  formatCellCoord,
  formatEvaluatedCell,
  formatSheetRefPrefix,
  getActiveSheet,
  isFormulaValue,
  nextExId,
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

const PILL_COLORS = ['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
function pillColor(value: string): string {
  let hash = 0;
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return PILL_COLORS[hash % PILL_COLORS.length] ?? 'gray';
}

function columnTypeGlyph(type: ExTableColumnType): string {
  switch (type) {
    case 'number': return '#';
    case 'currency': return '$';
    case 'percent': return '%';
    case 'status': return '⊙';
    case 'select': return '▾';
    case 'multiSelect': return '≡';
    case 'checkbox': return '☑';
    case 'date': return '📅';
    case 'url': return '🔗';
    default: return 'Aa';
  }
}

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
  const options = Array.from(new Set([...(column.options ?? []), ...values]));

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
    <NotionPopover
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
                className={isStatus
                  ? `database-status ex-status-pill ${statusClass(item)}`
                  : `text-table-pill pill-${pillColor(item)}`}
              >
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
            <span className={isStatus
              ? `status-pill ${statusClass(option)}`
              : `text-table-pill pill-${pillColor(option)}`}
            >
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
    </NotionPopover>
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
  const displayValue = focused
    ? rawValue
    : evaluated.isFormula || isNumericType
      ? (rawValue.trim() === '' ? '' : formatEvaluatedCell(evaluated, column.type))
      : rawValue;

  return (
    <input
      ref={inputRef as (element: HTMLInputElement | null) => void}
      dir={evaluated.isFormula && focused ? 'ltr' : 'auto'}
      className={`text-table-input${isNumericResult ? ' is-number' : ''}${evaluated.isFormula ? ' is-formula' : ''}${evaluated.error ? ' is-error' : ''}`}
      type={column.type === 'date' && !evaluated.isFormula ? 'date' : column.type === 'url' && !evaluated.isFormula ? 'url' : 'text'}
      value={displayValue}
      title={evaluated.isFormula ? `${rawValue} → ${formatEvaluatedCell(evaluated, column.type)}` : undefined}
      placeholder={column.type === 'url' ? 'https://…' : ''}
      onFocus={() => { setFocused(true); onSelectCell(); }}
      onBlur={() => setFocused(false)}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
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

      const [search, setSearch] = useState('');
      const [searchOpen, setSearchOpen] = useState(false);
      const [filterOpen, setFilterOpen] = useState(false);
      const [sortOpen, setSortOpen] = useState(false);
      const [viewOpen, setViewOpen] = useState(false);
      const [columnMenu, setColumnMenu] = useState<string | null>(null);
      const [columnMenuAnchor, setColumnMenuAnchor] = useState<HTMLElement | null>(null);
      const [rowMenu, setRowMenu] = useState<string | null>(null);
      const [rowMenuAnchor, setRowMenuAnchor] = useState<HTMLElement | null>(null);
      const [tableMenuOpen, setTableMenuOpen] = useState(false);
      const [titleEditing, setTitleEditing] = useState(false);
      const [titleDraft, setTitleDraft] = useState('');
      const [sheetMenuId, setSheetMenuId] = useState<string | null>(null);
      const [sheetMenuAnchor, setSheetMenuAnchor] = useState<HTMLElement | null>(null);
      const [sheetRenameId, setSheetRenameId] = useState<string | null>(null);
      const [sheetRenameDraft, setSheetRenameDraft] = useState('');
      const [activeCell, setActiveCell] = useState<{ rowId: string; columnId: string } | null>(null);
      const [formulaBarDraft, setFormulaBarDraft] = useState('');
      const [formulaBarFocused, setFormulaBarFocused] = useState(false);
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

      // Keep activeCell valid when switching sheets or deleting rows/columns
      const resolvedActiveCell = useMemo(() => {
        if (activeCell && rowIndexById.has(activeCell.rowId) && colIndexById.has(activeCell.columnId)) {
          return activeCell;
        }
        const firstRow = rows[0] ?? sheet.rows[0];
        const firstCol = visibleColumns[0] ?? sheet.columns[0];
        return firstRow && firstCol ? { rowId: firstRow.id, columnId: firstCol.id } : null;
      }, [activeCell, colIndexById, rowIndexById, rows, sheet.columns, sheet.rows, visibleColumns]);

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
        const prevRowNum = currentSheet.rows.length + 1;
        const newRowNum = currentSheet.rows.length + 2;
        const initialCells: Record<string, string> = {};
        for (const col of currentSheet.columns) {
          const prevVal = prevRow?.cells[col.id] ?? '';
          if (prevRow && isFormulaValue(prevVal)) {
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

      const insertColumnAfter = (afterId: string): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        const index = currentSheet.columns.findIndex((c) => c.id === afterId);
        const column: ExTableColumn = {
          id: nextExId('col'),
          name: `Column ${currentSheet.columns.length + 1}`,
          type: 'text',
          width: 150,
        };
        updateActiveSheet((current) => {
          const next = current.columns.slice();
          next.splice(index >= 0 ? index + 1 : next.length, 0, column);
          return { ...current, columns: next };
        });
        setColumnMenu(null);
        setColumnMenuAnchor(null);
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
          const endExcelRow = activeRowIdx + 1; // strictly above active row (Excel row activeRowIdx + 2) -> never #CIRC!
          const formula = fnName === 'IF'
            ? `=IF(${colLetter}2>0, "Yes", "No")`
            : `=${fnName}(${colLetter}2:${colLetter}${Math.max(2, endExcelRow)})`;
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
        const lastDataExcelRow = currentSheet.rows.length + 1;
        const formula = fnName === 'IF'
          ? `=IF(${colLetter}2>0, "Yes", "No")`
          : `=${fnName}(${colLetter}2:${colLetter}${lastDataExcelRow})`;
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

      const insertAutoSum = (): void => {
        const currentSheet = getActiveSheet(dataRef.current);
        if (currentSheet.columns.length === 0) return;
        const isNumericColumn = (col: ExTableColumn | undefined): boolean => Boolean(
          col && (col.type === 'currency' || col.type === 'number' || col.type === 'percent'),
        );
        const activeCol = resolvedActiveCell ? currentSheet.columns.find((c) => c.id === resolvedActiveCell.columnId) : undefined;
        const fallbackNumericCol = [...currentSheet.columns].reverse().find((c) => isNumericColumn(c));
        const targetColId = (isNumericColumn(activeCol) ? activeCol!.id : undefined)
          ?? fallbackNumericCol?.id
          ?? resolvedActiveCell?.columnId
          ?? currentSheet.columns[0]!.id;
        const targetColIdx = currentSheet.columns.findIndex((c) => c.id === targetColId);
        if (targetColIdx < 0) return;

        // If the selected cell is already in the target column on row >= 2 and empty (or already a SUM),
        // put AutoSum right in it; otherwise append a clean Total row at the bottom with =SUM(col2:colN).
        const selectedRowIdx = resolvedActiveCell && resolvedActiveCell.columnId === targetColId
          ? currentSheet.rows.findIndex((r) => r.id === resolvedActiveCell.rowId)
          : -1;
        const selectedRaw = selectedRowIdx >= 0 ? (currentSheet.rows[selectedRowIdx]!.cells[targetColId] ?? '').trim() : '';
        if (selectedRowIdx >= 1 && (selectedRaw === '' || /^=SUM\(/i.test(selectedRaw))) {
          const formula = buildAutoSumFormula(targetColIdx, selectedRowIdx);
          if (formula) updateCell(currentSheet.rows[selectedRowIdx]!.id, targetColId, formula);
          return;
        }
        if (currentSheet.rows.length === 0) return;
        const formula = buildAutoSumFormula(targetColIdx, currentSheet.rows.length);
        if (!formula) return;
        const firstTextCol = currentSheet.columns.find((c) => c.type === 'text');
        const newRow: ExTableRow = {
          id: nextExId('row'),
          cells: {
            ...(firstTextCol && firstTextCol.id !== targetColId ? { [firstTextCol.id]: 'Total' } : {}),
            [targetColId]: formula,
          },
        };
        updateActiveSheet((current) => ({ ...current, rows: [...current.rows, newRow] }));
        setActiveCell({ rowId: newRow.id, columnId: targetColId });
      };

      const addColumn = (): void => {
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
          setColumnMenuAnchor(anchor);
          setColumnMenu(column.id);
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

      useEffect(() => {
        const onRename = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId === block.id) startTitleRename();
        };
        document.addEventListener('al-dafter:ex-table-rename', onRename);
        return () => document.removeEventListener('al-dafter:ex-table-rename', onRename);
      }, [block.id]);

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
          rows: current.rows.map((row) => {
            const cells = { ...row.cells };
            delete cells[id];
            return { ...row, cells };
          }),
        }));
        setColumnMenu(null);
        setColumnMenuAnchor(null);
      };

      const moveRow = (id: string, direction: -1 | 1): void => {
        updateActiveSheet((current) => {
          const index = current.rows.findIndex((row) => row.id === id);
          const target = index + direction;
          if (index < 0 || target < 0 || target >= current.rows.length) return current;
          const rowsNext = current.rows.slice();
          const [row] = rowsNext.splice(index, 1);
          rowsNext.splice(target, 0, row!);
          return { ...current, rows: rowsNext };
        });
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

      const menuColumn = columnMenu ? columnById.get(columnMenu) ?? null : null;
      const allHidden = visibleColumns.length === 0;
      const hasActiveFilters = Boolean(search.trim() || (sheet.filter && sheet.filter.value.trim()));
      const tableWidth = 30 + 36 + visibleColumns.reduce((sum, column) => sum + (column.width ?? 150), 0) + 30 + 29;

      return (
        <div
          className="text-table-block ex-table-block"
          data-block-id={block.id}
          onMouseDown={(event) => {
            if ((event.target as HTMLElement | null)?.closest('input, button, select, textarea, a, label')) event.stopPropagation();
          }}
          onTouchStart={(event) => {
            if ((event.target as HTMLElement | null)?.closest('input, button, select, textarea, a, label')) event.stopPropagation();
          }}
        >
          {/* Row 1: Title + Table menu + Multi-Sheet tabs + Established Radix toolbar */}
          <div className="text-table-toolbar ex-table-toolbar">
            <div className="ex-table-title-group">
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
              <NotionPopover
                open={tableMenuOpen}
                onOpenChange={setTableMenuOpen}
                className="text-table-popover text-table-menu-popover"
                role="menu"
                ariaLabel="EX table menu"
                align="start"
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
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); startTitleRename(); }}>Rename</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); addRow(); }}>Add row</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); addColumn(); }}>Add column</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); addSheet(); }}>Add sheet</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); setSearch(''); updateActiveSheet((s) => ({ ...s, filter: null, sort: null })); }}>Clear filters &amp; sort</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); updateActiveSheet((s) => ({ ...s, columns: s.columns.map((column) => ({ id: column.id, name: column.name, type: column.type, options: column.options })) })); }}>Reset column widths</button>
                <button type="button" role="menuitem" className="danger-menu-item text-table-danger" onClick={() => { setTableMenuOpen(false); editor.removeBlocks([block.id]); }}><Trash2 size={13} />Delete</button>
                <button type="button" role="menuitem" onClick={() => { setTableMenuOpen(false); commit({ ...dataRef.current, hideTitle: !dataRef.current.hideTitle }); }}>{data.hideTitle ? 'Show title' : 'Hide title'}</button>
              </NotionPopover>
            </div>

            <span className="text-table-spacer" />

            <div className="ex-table-actions">
              <button
                type="button"
                className="text-table-tool ex-autosum-btn"
                aria-label="AutoSum"
                title="Insert =SUM() formula"
                onClick={insertAutoSum}
              >
                <Sigma size={14} />
              </button>
              {searchOpen ? (
                <span className="text-table-search">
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
                    placeholder="Search cells or formulas"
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
              <NotionPopover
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
                <NotionSelect
                  aria-label="Filter column"
                  value={sheet.filter?.columnId ?? ''}
                  onChange={(event) => updateActiveSheet((current) => ({
                    ...current,
                    filter: event.target.value ? { columnId: event.target.value, value: current.filter?.value ?? '' } : null,
                  }))}
                >
                  <option value="">No filter</option>
                  {sheet.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                </NotionSelect>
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
              </NotionPopover>
              <NotionPopover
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
                <NotionSelect
                  aria-label="Sort column"
                  value={sheet.sort?.columnId ?? ''}
                  onChange={(event) => updateActiveSheet((current) => ({
                    ...current,
                    sort: event.target.value ? { columnId: event.target.value, desc: current.sort?.desc ?? false } : null,
                  }))}
                >
                  <option value="">No sort</option>
                  {sheet.columns.map((column) => <option key={column.id} value={column.id}>{column.name}</option>)}
                </NotionSelect>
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
              </NotionPopover>
              <NotionPopover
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
              </NotionPopover>
              <button type="button" className="ex-table-new-btn" onClick={addRow} aria-label="New EX table row">
                <Plus size={13} /><span>New</span>
              </button>
            </div>
          </div>

          {/* Row 2: Excel Formula Bar (fx) + Live Selection Stats */}
          <div className="ex-formula-bar">
            <span className="ex-cell-coord" title={`${formatSheetRefPrefix(sheet.name)}${activeCoord}`}>{activeCoord}</span>
            <span className="ex-fx-label" aria-hidden="true">fx</span>
            <input
              type="text"
              dir="ltr"
              className="ex-formula-input"
              aria-label="Formula bar"
              placeholder="=C2*D2, =SUM(E2:E4), =SUM('Sheet 1'!E2:E4)"
              disabled={!resolvedActiveCell}
              value={formulaBarDraft}
              onFocus={() => setFormulaBarFocused(true)}
              onChange={(event) => setFormulaBarDraft(event.target.value)}
              onBlur={() => {
                setFormulaBarFocused(false);
                if (resolvedActiveCell && formulaBarDraft !== activeRawValue) {
                  updateCell(resolvedActiveCell.rowId, resolvedActiveCell.columnId, formulaBarDraft);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && resolvedActiveCell) {
                  event.preventDefault();
                  updateCell(resolvedActiveCell.rowId, resolvedActiveCell.columnId, formulaBarDraft);
                  event.currentTarget.blur();
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setFormulaBarDraft(activeRawValue);
                  event.currentTarget.blur();
                }
              }}
            />
            <div className="ex-quick-fns" aria-label="Quick formulas">
              {(['SUM', 'AVERAGE', 'MIN', 'MAX', 'COUNT'] as const).map((fn) => (
                <button
                  key={fn}
                  type="button"
                  className="ex-fn-chip"
                  title={`Insert =${fn}(...) into ${activeCoord}`}
                  disabled={!resolvedActiveCell}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => insertQuickFormula(fn)}
                >
                  {fn === 'AVERAGE' ? 'AVG' : fn}
                </button>
              ))}
            </div>
          </div>

          {/* Spreadsheet Grid */}
          <div className="text-table-scroll">
            <table className="text-table ex-table" style={{ width: tableWidth }}>
              <colgroup>
                <col style={{ width: 30 }} />
                <col style={{ width: 36 }} />
                {visibleColumns.map((column) => <col key={column.id} style={{ width: column.width ?? 150 }} />)}
                <col style={{ width: 30 }} />
                <col style={{ width: 29 }} />
              </colgroup>
              <thead>
                <tr>
                  <th className="text-table-select-head">
                    <input ref={selectAllRef} type="checkbox" aria-label="Select all rows" checked={allRowsSelected} onChange={toggleAllRows} />
                  </th>
                  <th className="ex-row-num-head" aria-label="Row number">#</th>
                  {visibleColumns.map((column) => {
                    const origColIdx = colIndexById.get(column.id) ?? 0;
                    const letter = colIndexToLetter(origColIdx);
                    const sorted = sheet.sort?.columnId === column.id;
                    const isActiveCol = resolvedActiveCell?.columnId === column.id;
                    return (
                      <th key={column.id} className={isActiveCol ? 'is-active-col' : undefined}>
                        <div className="text-table-head">
                          <button
                            type="button"
                            className="text-table-head-name"
                            data-text-table-column={column.id}
                            aria-label={`Edit ${column.name}`}
                            aria-expanded={columnMenu === column.id}
                            onClick={(event) => {
                              if (columnMenu === column.id) { setColumnMenu(null); setColumnMenuAnchor(null); }
                              else { setColumnMenuAnchor(event.currentTarget); setColumnMenu(column.id); }
                            }}
                            title={`Column ${letter} · Edit ${column.name}`}
                          >
                            <span className="ex-col-letter" aria-hidden="true">{letter}</span>
                            <span className="text-table-type-glyph" aria-hidden="true">{columnTypeGlyph(column.type)}</span>
                            <span className="ex-col-label">{column.name}</span>
                            {sorted && <span className="ex-sort-arrow" aria-hidden="true">{sheet.sort?.desc ? '↓' : '↑'}</span>}
                          </button>
                          {columnMenu === column.id && menuColumn && (
                            <NotionPopover
                              open
                              onOpenChange={(open) => { if (!open) { setColumnMenu(null); setColumnMenuAnchor(null); } }}
                              anchor={columnMenuAnchor ?? undefined}
                              className="text-table-column-menu"
                              role="dialog"
                              ariaLabel={`${column.name} settings`}
                              side="bottom"
                              align="start"
                              onOpenAutoFocus={(event) => { if (!shouldAutoFocusInput()) event.preventDefault(); }}
                            >
                              <input
                                value={menuColumn.name}
                                aria-label="Column name"
                                onChange={(event) => updateColumn(menuColumn.id, { name: event.target.value })}
                              />
                              <NotionSelect
                                aria-label="Column type"
                                value={menuColumn.type}
                                onChange={(event) => updateColumn(menuColumn.id, { type: event.target.value as ExTableColumnType })}
                              >
                                {EX_COLUMN_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                              </NotionSelect>
                              {(menuColumn.type === 'status' || menuColumn.type === 'select' || menuColumn.type === 'multiSelect') && (
                                <input
                                  value={(menuColumn.options ?? []).join(', ')}
                                  placeholder="Options, comma separated"
                                  aria-label="Column options"
                                  onChange={(event) => updateColumn(menuColumn.id, {
                                    options: event.target.value.split(',').map((option) => option.trim()).filter(Boolean),
                                  })}
                                />
                              )}
                              <div className="ex-col-menu-quick">
                                <button
                                  type="button"
                                  className="text-table-sort-direction"
                                  onClick={() => { updateActiveSheet((s) => ({ ...s, sort: { columnId: menuColumn.id, desc: false } })); setColumnMenu(null); }}
                                >
                                  <ArrowUp size={12} />Sort ascending
                                </button>
                                <button
                                  type="button"
                                  className="text-table-sort-direction"
                                  onClick={() => { updateActiveSheet((s) => ({ ...s, sort: { columnId: menuColumn.id, desc: true } })); setColumnMenu(null); }}
                                >
                                  <ArrowDown size={12} />Sort descending
                                </button>
                                <button
                                  type="button"
                                  className="text-table-sort-direction"
                                  onClick={() => insertColumnAfter(menuColumn.id)}
                                >
                                  <Plus size={12} />Insert column right
                                </button>
                              </div>
                              <button
                                type="button"
                                className="danger-menu-item text-table-danger"
                                disabled={sheet.columns.length <= 1}
                                onClick={() => deleteColumn(menuColumn.id)}
                              >
                                <Trash2 size={13} />Delete column
                              </button>
                            </NotionPopover>
                          )}
                          <span className="text-table-resize" onPointerDown={(event) => startResize(event, column)} aria-hidden="true" />
                        </div>
                      </th>
                    );
                  })}
                  <th className="text-table-add-column">
                    <button type="button" aria-label="Add column" title="Add column" onClick={addColumn}>
                      <Plus size={14} />
                    </button>
                  </th>
                  <th className="text-table-row-actions-head" aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => {
                  const origRowIdx = rowIndexById.get(row.id) ?? rowIndex;
                  const excelRowNum = origRowIdx + 2;
                  return (
                    <tr
                      key={row.id}
                      className={`${selectedRows.has(row.id) ? 'is-selected-row ' : ''}${resolvedActiveCell?.rowId === row.id ? 'is-active-row' : ''}`.trim() || undefined}
                    >
                      <td className="text-table-select">
                        <input
                          type="checkbox"
                          aria-label={`Select row ${rowIndex + 1}`}
                          checked={selectedRows.has(row.id)}
                          onChange={() => toggleRowSelected(row.id)}
                        />
                      </td>
                      <td className={`ex-row-num${resolvedActiveCell?.rowId === row.id ? ' is-active-row' : ''}`} aria-hidden="true">{excelRowNum}</td>
                      {visibleColumns.map((column, columnIndex) => {
                        const isSelected = resolvedActiveCell?.rowId === row.id && resolvedActiveCell?.columnId === column.id;
                        const evaluated = evaluator.getCellByIds(sheet.id, row.id, column.id);
                        return (
                          <td
                            key={column.id}
                            className={`ex-cell${isSelected ? ' is-active-cell' : ''}${evaluated.error ? ' has-formula-error' : ''}`}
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
                        <button
                          type="button"
                          aria-label="Row actions"
                          aria-expanded={rowMenu === row.id}
                          onClick={(event) => {
                            if (rowMenu === row.id) { setRowMenu(null); setRowMenuAnchor(null); }
                            else { setRowMenuAnchor(event.currentTarget); setRowMenu(row.id); }
                          }}
                        >
                          <MoreHorizontal size={14} />
                        </button>
                        {rowMenu === row.id && (
                          <NotionPopover
                            open
                            onOpenChange={(open) => { if (!open) { setRowMenu(null); setRowMenuAnchor(null); } }}
                            anchor={rowMenuAnchor ?? undefined}
                            className="text-table-row-menu"
                            role="menu"
                            ariaLabel="Row actions"
                            side="bottom"
                            align="end"
                          >
                            <button type="button" role="menuitem" onClick={() => { duplicateRow(row.id); setRowMenu(null); setRowMenuAnchor(null); }}>Duplicate row</button>
                            <button type="button" role="menuitem" onClick={() => { moveRow(row.id, -1); setRowMenu(null); setRowMenuAnchor(null); }}><ArrowUp size={12} />Move up</button>
                            <button type="button" role="menuitem" onClick={() => { moveRow(row.id, 1); setRowMenu(null); setRowMenuAnchor(null); }}><ArrowDown size={12} />Move down</button>
                            <button type="button" role="menuitem" className="danger-menu-item text-table-danger" onClick={() => { deleteRow(row.id); setRowMenu(null); setRowMenuAnchor(null); }}><Trash2 size={12} />Delete row</button>
                          </NotionPopover>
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
                          <NotionSelect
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
                          </NotionSelect>
                          {sheet.aggregate?.[column.id] && (
                            <span className="text-table-calc-value">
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
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`ex-sheet-tab${isActive ? ' is-active' : ''}`}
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
                    title={isActive ? `${item.name} (click for sheet options, double-click to rename)` : `Switch to ${item.name} (double-click to rename)`}
                  >
                    <Table2 size={12} aria-hidden="true" />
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
                  <NotionPopover
                    open
                    onOpenChange={(open) => { if (!open) setSheetMenuId(null); }}
                    anchor={sheetMenuAnchor}
                    className="text-table-popover text-table-menu-popover ex-sheet-menu"
                    role="menu"
                    ariaLabel="Sheet options"
                    side="top"
                    align="start"
                  >
                    <button type="button" role="menuitem" onClick={() => { setSheetMenuId(null); setSheetRenameDraft(target.name); setSheetRenameId(target.id); }}>
                      <Pencil size={13} />Rename sheet
                    </button>
                    <button type="button" role="menuitem" onClick={() => duplicateSheet(target.id)}>
                      <Copy size={13} />Duplicate sheet
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="danger-menu-item text-table-danger"
                      disabled={data.sheets.length <= 1}
                      onClick={() => deleteSheet(target.id)}
                    >
                      <Trash2 size={13} />Delete sheet
                    </button>
                  </NotionPopover>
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
                    <span className="bulk-chip-icon" aria-hidden="true">{columnTypeGlyph(column.type)}</span>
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
                      <NotionSelect aria-label="Bulk edit value" value={bulkValue || 'false'} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="true">Checked</option>
                        <option value="false">Unchecked</option>
                      </NotionSelect>
                    ) : (bulkColumn?.type === 'status' || bulkColumn?.type === 'select') && (bulkColumn.options?.length ?? 0) > 0 ? (
                      <NotionSelect aria-label="Bulk edit value" value={bulkValue} onChange={(event) => setBulkValue(event.target.value)}>
                        <option value="">Empty</option>
                        {(bulkColumn.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}
                      </NotionSelect>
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
        </div>
      );
    },
  },
)();
