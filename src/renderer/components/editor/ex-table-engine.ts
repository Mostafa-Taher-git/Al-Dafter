/**
 * Pure, offline-first, CSP-safe multi-sheet Excel formula & workbook engine
 * for AL-Dafter's EX Table block (stored in `textTable` block JSON).
 *
 * Security: uses a strict recursive-descent parser — never `eval` or `new Function`.
 * Compatibility: seamlessly migrates legacy v1 single-sheet `TextTableData` JSON.
 */

import type {
  DatabaseDateFormat,
  DatabaseNumberFormat,
  DatabaseNumberShowAs,
  DatabaseOptionSort,
  OptionColor,
} from '../../../shared/types.js';
import {
  VALID_DATE_FORMATS,
  VALID_NUMBER_FORMATS,
  VALID_OPTION_COLORS,
  formatPropertyNumber,
} from '../../../shared/property-format.js';
import { sanitizeIconValue } from '../../../shared/emoji-filter.js';

export type ExTableColumnType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percent'
  | 'status'
  | 'select'
  | 'multiSelect'
  | 'checkbox'
  | 'date'
  | 'url';

export type ExTableAggregate = 'count' | 'sum' | 'average' | 'min' | 'max';

export interface ExTableColumn {
  id: string;
  name: string;
  type: ExTableColumnType;
  icon?: string;
  description?: string;
  width?: number;
  options?: string[];
  optionColors?: Record<string, OptionColor>;
  optionSort?: DatabaseOptionSort;
  numberFormat?: DatabaseNumberFormat;
  decimalPlaces?: number;
  showAs?: DatabaseNumberShowAs;
  barColor?: OptionColor;
  barDivideBy?: number;
  barShowNumber?: boolean;
  dateFormat?: DatabaseDateFormat;
  wrap?: boolean;
}

export interface ExTableRow {
  id: string;
  cells: Record<string, string>;
}

export interface ExTableSheet {
  id: string;
  name: string;
  icon?: string;
  columns: ExTableColumn[];
  rows: ExTableRow[];
  hidden?: string[];
  frozenUpTo?: string;
  sort?: { columnId: string; desc: boolean } | null;
  filter?: { columnId: string; value: string } | null;
  aggregate?: Record<string, ExTableAggregate>;
}

export interface ExTableData {
  version: 2;
  /** Row numbering base for cell coordinates and formulas (`1` = first data row is `1` / `A1`). */
  rowBase?: 1;
  name: string;
  icon?: string;
  hideTitle: boolean;
  toolbarMinimized?: boolean;
  activeSheetId: string;
  sheets: ExTableSheet[];
}

export type ExCellError = '#CIRC!' | '#DIV/0!' | '#REF!' | '#NAME?' | '#VALUE!' | '#ERR';

export interface EvaluatedCell {
  raw: string;
  value: number | string | boolean;
  error?: ExCellError;
  isFormula: boolean;
}

export const EX_COLUMN_TYPES: Array<{ value: ExTableColumnType; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'number', label: 'Number' },
  { value: 'currency', label: 'Currency' },
  { value: 'percent', label: 'Percent' },
  { value: 'status', label: 'Status' },
  { value: 'select', label: 'Select' },
  { value: 'multiSelect', label: 'Multi-select' },
  { value: 'checkbox', label: 'Checkbox' },
  { value: 'date', label: 'Date' },
  { value: 'url', label: 'URL' },
];

const VALID_COLUMN_TYPES = new Set<string>(EX_COLUMN_TYPES.map((item) => item.value));
const VALID_AGGREGATES = new Set<string>(['count', 'sum', 'average', 'min', 'max']);

let idCounter = 0;
export function nextExId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function createDefaultExTableData(): ExTableData {
  return {
    version: 2,
    rowBase: 1,
    name: 'EX Table',
    hideTitle: false,
    activeSheetId: 'sheet-1',
    sheets: [
      {
        id: 'sheet-1',
        name: 'Sheet 1',
        columns: [
          { id: 'col-name', name: 'Name', type: 'text', width: 200 },
          { id: 'col-status', name: 'Status', type: 'status', width: 136, options: ['Not started', 'In progress', 'Done'] },
          { id: 'col-qty', name: 'Qty', type: 'number', width: 96 },
          { id: 'col-price', name: 'Unit Price', type: 'currency', width: 128 },
          { id: 'col-total', name: 'Total', type: 'currency', width: 124 },
          { id: 'col-done', name: 'Done', type: 'checkbox', width: 102 },
        ],
        rows: [
          { id: 'row-1', cells: { 'col-name': 'Draft the spec', 'col-status': 'In progress', 'col-qty': '4', 'col-price': '120', 'col-total': '=C1*D1', 'col-done': 'false' } },
          { id: 'row-2', cells: { 'col-name': 'Review with the team', 'col-status': 'Not started', 'col-qty': '2', 'col-price': '150', 'col-total': '=C2*D2', 'col-done': 'false' } },
          { id: 'row-3', cells: { 'col-name': 'Ship the release', 'col-status': 'Done', 'col-qty': '5', 'col-price': '200', 'col-total': '=C3*D3', 'col-done': 'true' } },
        ],
        hidden: [],
        sort: null,
        filter: null,
        aggregate: { 'col-total': 'sum' },
      },
      {
        id: 'sheet-2',
        name: 'Summary',
        columns: [
          { id: 'sum-metric', name: 'Metric', type: 'text', width: 210 },
          { id: 'sum-value', name: 'Value', type: 'currency', width: 140 },
          { id: 'sum-notes', name: 'Notes', type: 'text', width: 220 },
        ],
        rows: [
          { id: 'srow-1', cells: { 'sum-metric': 'Grand Total', 'sum-value': "=SUM('Sheet 1'!E1:E3)", 'sum-notes': 'Cross-sheet sum from Sheet 1' } },
          { id: 'srow-2', cells: { 'sum-metric': 'Average Line', 'sum-value': "=AVERAGE('Sheet 1'!E1:E3)", 'sum-notes': 'Mean line total on Sheet 1' } },
          { id: 'srow-3', cells: { 'sum-metric': 'Done Total', 'sum-value': '=SUMIF(\'Sheet 1\'!B1:B3, "Done", \'Sheet 1\'!E1:E3)', 'sum-notes': 'Completed rows only' } },
        ],
        hidden: [],
        sort: null,
        filter: null,
        aggregate: {},
      },
    ],
  };
}

export function createBlankSheet(index: number): ExTableSheet {
  const colA = nextExId('col');
  const colB = nextExId('col');
  const colC = nextExId('col');
  const colD = nextExId('col');
  return {
    id: nextExId('sheet'),
    name: `Sheet ${index}`,
    columns: [
      { id: colA, name: 'Item', type: 'text', width: 200 },
      { id: colB, name: 'Qty', type: 'number', width: 96 },
      { id: colC, name: 'Price', type: 'currency', width: 120 },
      { id: colD, name: 'Total', type: 'currency', width: 130 },
    ],
    rows: [
      { id: nextExId('row'), cells: { [colA]: '', [colB]: '1', [colC]: '0', [colD]: '=B1*C1' } },
    ],
    hidden: [],
    sort: null,
    filter: null,
    aggregate: { [colD]: 'sum' },
  };
}

function sanitizeSheet(raw: Partial<ExTableSheet>, fallbackId: string, fallbackName: string): ExTableSheet | null {
  const columns = Array.isArray(raw.columns)
    ? raw.columns
        .filter((col): col is ExTableColumn => Boolean(col) && typeof col.id === 'string' && typeof col.name === 'string')
        .map((col) => {
          const safeIcon = typeof col.icon === 'string' ? sanitizeIconValue(col.icon.trim()).slice(0, 80) : '';
          const description = typeof col.description === 'string' && col.description.trim() ? col.description.trim().slice(0, 500) : undefined;
          let optionColors: Record<string, OptionColor> | undefined;
          if (col.optionColors && typeof col.optionColors === 'object' && !Array.isArray(col.optionColors)) {
            const cleaned: Record<string, OptionColor> = {};
            for (const [k, v] of Object.entries(col.optionColors).slice(0, 60)) {
              if (typeof k === 'string' && k.trim() && typeof v === 'string' && VALID_OPTION_COLORS.has(v)) {
                cleaned[k.trim().slice(0, 100)] = v as OptionColor;
              }
            }
            if (Object.keys(cleaned).length > 0) optionColors = cleaned;
          }
          const optionSort = col.optionSort === 'manual' || col.optionSort === 'asc' || col.optionSort === 'desc' ? col.optionSort : undefined;
          const numberFormat = typeof col.numberFormat === 'string' && VALID_NUMBER_FORMATS.has(col.numberFormat) ? col.numberFormat as DatabaseNumberFormat : undefined;
          const decimalPlaces = typeof col.decimalPlaces === 'number' && Number.isInteger(col.decimalPlaces) && col.decimalPlaces >= 0 && col.decimalPlaces <= 4 ? col.decimalPlaces : undefined;
          const showAs = col.showAs === 'number' || col.showAs === 'bar' || col.showAs === 'ring' ? col.showAs : undefined;
          const barColor = typeof col.barColor === 'string' && VALID_OPTION_COLORS.has(col.barColor) ? col.barColor as OptionColor : undefined;
          const barDivideBy = typeof col.barDivideBy === 'number' && Number.isFinite(col.barDivideBy) && col.barDivideBy > 0 ? Math.min(1_000_000_000, col.barDivideBy) : undefined;
          const barShowNumber = typeof col.barShowNumber === 'boolean' ? col.barShowNumber : undefined;
          const dateFormat = typeof col.dateFormat === 'string' && VALID_DATE_FORMATS.has(col.dateFormat) ? col.dateFormat as DatabaseDateFormat : undefined;
          const wrap = typeof col.wrap === 'boolean' ? col.wrap : undefined;
          return {
            id: col.id,
            name: col.name,
            type: (VALID_COLUMN_TYPES.has(col.type) ? col.type : 'text') as ExTableColumnType,
            ...(safeIcon ? { icon: safeIcon } : {}),
            ...(description ? { description } : {}),
            ...(typeof col.width === 'number' && Number.isFinite(col.width) ? { width: Math.max(70, Math.min(640, col.width)) } : {}),
            ...(Array.isArray(col.options) ? { options: col.options.filter((opt): opt is string => typeof opt === 'string') } : {}),
            ...(optionColors ? { optionColors } : {}),
            ...(optionSort ? { optionSort } : {}),
            ...(numberFormat ? { numberFormat } : {}),
            ...(decimalPlaces !== undefined ? { decimalPlaces } : {}),
            ...(showAs ? { showAs } : {}),
            ...(barColor ? { barColor } : {}),
            ...(barDivideBy !== undefined ? { barDivideBy } : {}),
            ...(barShowNumber !== undefined ? { barShowNumber } : {}),
            ...(dateFormat ? { dateFormat } : {}),
            ...(wrap !== undefined ? { wrap } : {}),
          };
        })
    : [];
  if (columns.length === 0) return null;
  const rows: ExTableRow[] = Array.isArray(raw.rows)
    ? raw.rows
        .filter((row): row is ExTableRow => Boolean(row) && typeof row.id === 'string')
        .map((row) => ({
          id: row.id,
          cells: row.cells && typeof row.cells === 'object'
            ? Object.fromEntries(Object.entries(row.cells).map(([k, v]) => [k, v == null ? '' : String(v)]))
            : {},
        }))
    : [];
  const aggregate: Record<string, ExTableAggregate> = {};
  if (raw.aggregate && typeof raw.aggregate === 'object') {
    for (const [key, val] of Object.entries(raw.aggregate)) {
      if (typeof val === 'string' && VALID_AGGREGATES.has(val)) aggregate[key] = val as ExTableAggregate;
    }
  }
  const sheetIcon = typeof raw.icon === 'string' ? sanitizeIconValue(raw.icon.trim()).slice(0, 80) : '';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : fallbackId,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : fallbackName,
    ...(sheetIcon ? { icon: sheetIcon } : {}),
    columns,
    rows,
    hidden: Array.isArray(raw.hidden) ? raw.hidden.filter((id): id is string => typeof id === 'string') : [],
    ...(typeof raw.frozenUpTo === 'string' && columns.some((c) => c.id === raw.frozenUpTo) ? { frozenUpTo: raw.frozenUpTo } : {}),
    sort: raw.sort && typeof raw.sort === 'object' && typeof raw.sort.columnId === 'string'
      ? { columnId: raw.sort.columnId, desc: Boolean(raw.sort.desc) }
      : null,
    filter: raw.filter && typeof raw.filter === 'object' && typeof raw.filter.columnId === 'string'
      ? { columnId: raw.filter.columnId, value: typeof raw.filter.value === 'string' ? raw.filter.value : '' }
      : null,
    aggregate,
  };
}

/**
 * Losslessly shifts legacy pre-v0.31 2-based EX Table cell references (e.g. `=C2*D2`,
 * `=SUM('Sheet 1'!E2:E4)`, `=$C$5`) down by 1 row to 1-based (`=C1*D1`,
 * `=SUM('Sheet 1'!E1:E3)`, `=$C$4`) without altering string literals, quoted/unquoted
 * sheet names, or function identifiers.
 */
export function migrateLegacyTwoBasedFormula(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('=')) return raw;
  const leadLen = raw.indexOf('=');
  const prefix = raw.slice(0, leadLen + 1);
  const expr = raw.slice(leadLen + 1);
  let out = prefix;
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i]!;
    // Single-quoted sheet name: 'Sheet 2'!
    if (ch === "'") {
      const start = i;
      i += 1;
      while (i < len) {
        if (expr[i] === "'" && expr[i + 1] === "'") { i += 2; continue; }
        if (expr[i] === "'") { i += 1; break; }
        i += 1;
      }
      if (expr[i] === '!') i += 1;
      out += expr.slice(start, i);
      continue;
    }
    // Double-quoted string literal: "E2"
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < len) {
        if (expr[i] === '"' && expr[i + 1] === '"') { i += 2; continue; }
        if (expr[i] === '"') { i += 1; break; }
        i += 1;
      }
      out += expr.slice(start, i);
      continue;
    }
    // Identifier / cell reference / unquoted sheet reference
    if (/[$A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[$A-Za-z0-9_]/.test(expr[i]!)) i += 1;
      const ident = expr.slice(start, i);
      // Unquoted sheet prefix (e.g. Sheet2!) or function call (e.g. LOG10(): keep untouched)
      let look = i;
      while (look < len && /\s/.test(expr[look]!)) look += 1;
      if (expr[i] === '!' || expr[look] === '(') {
        out += ident;
        continue;
      }
      const match = /^(\$?[A-Za-z]+)(\$?)([0-9]+)$/.exec(ident);
      if (match) {
        const colLetters = match[1]!.replace(/\$/g, '');
        const rowNum = Number.parseInt(match[3]!, 10);
        if (letterToColIndex(colLetters) >= 0 && Number.isFinite(rowNum) && rowNum >= 2) {
          out += `${match[1]!}${match[2]!}${rowNum - 1}`;
          continue;
        }
      }
      out += ident;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function formulaHasRowOneRef(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('=')) return false;
  const expr = raw.slice(raw.indexOf('=') + 1);
  let i = 0;
  const len = expr.length;
  while (i < len) {
    const ch = expr[i]!;
    if (ch === "'") {
      i += 1;
      while (i < len) {
        if (expr[i] === "'" && expr[i + 1] === "'") { i += 2; continue; }
        if (expr[i] === "'") { i += 1; break; }
        i += 1;
      }
      if (expr[i] === '!') i += 1;
      continue;
    }
    if (ch === '"') {
      i += 1;
      while (i < len) {
        if (expr[i] === '"' && expr[i + 1] === '"') { i += 2; continue; }
        if (expr[i] === '"') { i += 1; break; }
        i += 1;
      }
      continue;
    }
    if (/[$A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[$A-Za-z0-9_]/.test(expr[i]!)) i += 1;
      const ident = expr.slice(start, i);
      let look = i;
      while (look < len && /\s/.test(expr[look]!)) look += 1;
      if (expr[i] === '!' || expr[look] === '(') continue;
      const match = /^(\$?[A-Za-z]+)(\$?)([0-9]+)$/.exec(ident);
      if (match) {
        const colLetters = match[1]!.replace(/\$/g, '');
        const rowNum = Number.parseInt(match[3]!, 10);
        if (letterToColIndex(colLetters) >= 0 && rowNum === 1) return true;
      }
      continue;
    }
    i += 1;
  }
  return false;
}

function migrateLegacySheetsToOneBased(sheets: ExTableSheet[]): ExTableSheet[] {
  // Valid pre-v0.31 2-based workbooks never reference Row 1 (it returned #REF!).
  // If any formula already references Row 1 (e.g. a new MCP payload omitting rowBase),
  // treat the workbook as already 1-based and skip shifting.
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      for (const value of Object.values(row.cells)) {
        if (typeof value === 'string' && formulaHasRowOneRef(value)) return sheets;
      }
    }
  }
  return sheets.map((sheet) => ({
    ...sheet,
    rows: sheet.rows.map((row) => {
      let changed = false;
      const nextCells: Record<string, string> = {};
      for (const [k, v] of Object.entries(row.cells)) {
        if (typeof v === 'string' && v.trim().startsWith('=')) {
          const migrated = migrateLegacyTwoBasedFormula(v);
          if (migrated !== v) changed = true;
          nextCells[k] = migrated;
        } else {
          nextCells[k] = v;
        }
      }
      return changed ? { ...row, cells: nextCells } : row;
    }),
  }));
}

/**
 * Parses both v2 multi-sheet `ExTableData` and legacy v1 single-sheet `TextTableData`.
 * Automatically upgrades pre-v0.31 2-based workbooks (`rowBase !== 1`) to 1-based rows.
 */
export function parseExTableData(raw: string): ExTableData {
  try {
    const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
    const needsOneBasedMigration = parsed.rowBase !== 1;
    if (Array.isArray(parsed.sheets) && parsed.sheets.length > 0) {
      const rawSheets = parsed.sheets
        .map((entry, idx) => sanitizeSheet((entry ?? {}) as Partial<ExTableSheet>, `sheet-${idx + 1}`, `Sheet ${idx + 1}`))
        .filter((sheet): sheet is ExTableSheet => sheet !== null);
      if (rawSheets.length > 0) {
        const sheets = needsOneBasedMigration ? migrateLegacySheetsToOneBased(rawSheets) : rawSheets;
        const activeSheetId = typeof parsed.activeSheetId === 'string' && sheets.some((s) => s.id === parsed.activeSheetId)
          ? parsed.activeSheetId
          : sheets[0]!.id;
        const icon = typeof parsed.icon === 'string' ? sanitizeIconValue(parsed.icon.trim()).slice(0, 80) : '';
        return {
          version: 2,
          rowBase: 1,
          name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'EX Table',
          ...(icon ? { icon } : {}),
          hideTitle: parsed.hideTitle === true,
          ...(parsed.toolbarMinimized === true ? { toolbarMinimized: true } : {}),
          activeSheetId,
          sheets,
        };
      }
    }
    // Legacy v1 single-sheet migration
    const legacy = sanitizeSheet(parsed as Partial<ExTableSheet>, 'sheet-1', 'Sheet 1');
    if (legacy) {
      const migratedSheets = needsOneBasedMigration ? migrateLegacySheetsToOneBased([legacy]) : [legacy];
      const icon = typeof parsed.icon === 'string' ? sanitizeIconValue(parsed.icon.trim()).slice(0, 80) : '';
      return {
        version: 2,
        rowBase: 1,
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'EX Table',
        ...(icon ? { icon } : {}),
        hideTitle: parsed.hideTitle === true,
        activeSheetId: migratedSheets[0]!.id,
        sheets: migratedSheets,
      };
    }
    return createDefaultExTableData();
  } catch {
    return createDefaultExTableData();
  }
}

export function getActiveSheet(data: ExTableData): ExTableSheet {
  return data.sheets.find((sheet) => sheet.id === data.activeSheetId) ?? data.sheets[0]!;
}

/** 0 -> "A", 25 -> "Z", 26 -> "AA" */
export function colIndexToLetter(index: number): string {
  let n = index;
  let result = '';
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

/** "A" -> 0, "Z" -> 25, "AA" -> 26 */
export function letterToColIndex(letters: string): number {
  const upper = letters.toUpperCase();
  let result = 0;
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (code < 65 || code > 90) return -1;
    result = result * 26 + (code - 64);
  }
  return result - 1;
}

/** 1-based data row coordinate where the first data row is Row 1 (`A1`, `B1`, ...). */
export function parseCellCoord(coord: string): { rowIdx: number; colIdx: number } | null {
  const cleaned = coord.trim().replace(/\$/g, '');
  const match = /^([A-Za-z]+)([0-9]+)$/.exec(cleaned);
  if (!match) return null;
  const colIdx = letterToColIndex(match[1]!);
  const rowNum = Number.parseInt(match[2]!, 10);
  if (colIdx < 0 || !Number.isFinite(rowNum) || rowNum < 1) return null;
  return { colIdx, rowIdx: rowNum - 1 };
}

export function formatCellCoord(rowIdx: number, colIdx: number): string {
  return `${colIndexToLetter(colIdx)}${rowIdx + 1}`;
}

export function isFormulaValue(raw: string): boolean {
  return raw.trim().startsWith('=');
}

export function parseNumeric(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/[$,%\s,]/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function formatSheetRefPrefix(sheetName: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(sheetName)) return `${sheetName}!`;
  return `'${sheetName.replace(/'/g, "''")}'!`;
}

// ─── Formula Tokenizer & Recursive-Descent Parser (CSP-safe, zero eval) ──────

type Token =
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'sheet'; value: string } // sheet name before `!`
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'colon' }
  | { type: 'eof' };

class FormulaError extends Error {
  readonly code: ExCellError;
  constructor(code: ExCellError) {
    super(code);
    this.code = code;
  }
}

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = expr.length;
  while (i < len) {
    const ch = expr[i]!;
    if (/\s/.test(ch)) { i += 1; continue; }

    // Single-quoted sheet reference: 'Sheet 1'!
    if (ch === "'") {
      let name = '';
      i += 1;
      let closed = false;
      while (i < len) {
        if (expr[i] === "'" && expr[i + 1] === "'") {
          name += "'";
          i += 2;
        } else if (expr[i] === "'") {
          closed = true;
          i += 1;
          break;
        } else {
          name += expr[i]!;
          i += 1;
        }
      }
      if (!closed || expr[i] !== '!') throw new FormulaError('#ERR');
      i += 1; // consume '!'
      tokens.push({ type: 'sheet', value: name });
      continue;
    }

    // Double-quoted string literal
    if (ch === '"') {
      let text = '';
      i += 1;
      let closed = false;
      while (i < len) {
        if (expr[i] === '"' && expr[i + 1] === '"') {
          text += '"';
          i += 2;
        } else if (expr[i] === '"') {
          closed = true;
          i += 1;
          break;
        } else {
          text += expr[i]!;
          i += 1;
        }
      }
      if (!closed) throw new FormulaError('#ERR');
      tokens.push({ type: 'string', value: text });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < len && /[0-9]/.test(expr[i + 1]!))) {
      let numStr = '';
      while (i < len && /[0-9.]/.test(expr[i]!)) { numStr += expr[i]!; i += 1; }
      const val = Number(numStr);
      if (!Number.isFinite(val)) throw new FormulaError('#ERR');
      tokens.push({ type: 'number', value: val });
      continue;
    }

    // Two-char comparison operators
    const two = expr.slice(i, i + 2);
    if (two === '<>' || two === '!=' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }

    // Single-char operators & punctuation
    if ('+-*/^&=<>'.includes(ch)) { tokens.push({ type: 'op', value: ch }); i += 1; continue; }
    if (ch === '(') { tokens.push({ type: 'lparen' }); i += 1; continue; }
    if (ch === ')') { tokens.push({ type: 'rparen' }); i += 1; continue; }
    if (ch === ',') { tokens.push({ type: 'comma' }); i += 1; continue; }
    if (ch === ':') { tokens.push({ type: 'colon' }); i += 1; continue; }

    // Identifiers, cell coords ($A$2), or unquoted sheet names (Sheet2!)
    if (/[\p{L}$_]/u.test(ch)) {
      let ident = '';
      while (i < len && /[\p{L}\p{N}$_.]/u.test(expr[i]!)) { ident += expr[i]!; i += 1; }
      if (expr[i] === '!') {
        i += 1;
        tokens.push({ type: 'sheet', value: ident });
      } else {
        tokens.push({ type: 'ident', value: ident });
      }
      continue;
    }

    throw new FormulaError('#ERR');
  }
  tokens.push({ type: 'eof' });
  return tokens;
}

type EvalScalar = number | string | boolean;
interface EvalRange {
  kind: 'range';
  values: EvalScalar[];
}
type EvalArg = EvalScalar | EvalRange;

function isRange(value: EvalArg): value is EvalRange {
  return typeof value === 'object' && value !== null && value.kind === 'range';
}

function toNumber(value: EvalScalar): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  const parsed = parseNumeric(value);
  if (parsed === null) {
    if (value.trim() === '') return 0;
    throw new FormulaError('#VALUE!');
  }
  return parsed;
}

function toBool(value: EvalScalar): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const lower = value.trim().toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false' || lower === '') return false;
  return true;
}

function matchesCriteria(cellVal: EvalScalar, criteria: EvalScalar): boolean {
  if (typeof criteria === 'string') {
    const trimmed = criteria.trim();
    const cmp = /^(<=|>=|<>|!=|<|>|=)(.*)$/.exec(trimmed);
    if (cmp) {
      const op = cmp[1]!;
      const rhsRaw = cmp[2]!.trim();
      const rhsNum = parseNumeric(rhsRaw);
      const lhsNum = typeof cellVal === 'number' ? cellVal : parseNumeric(String(cellVal));
      if (rhsNum !== null && lhsNum !== null) {
        if (op === '=') return lhsNum === rhsNum;
        if (op === '<>' || op === '!=') return lhsNum !== rhsNum;
        if (op === '<') return lhsNum < rhsNum;
        if (op === '<=') return lhsNum <= rhsNum;
        if (op === '>') return lhsNum > rhsNum;
        if (op === '>=') return lhsNum >= rhsNum;
      }
      const lStr = String(cellVal).trim().toLowerCase();
      const rStr = rhsRaw.toLowerCase();
      if (op === '=') return lStr === rStr;
      if (op === '<>' || op === '!=') return lStr !== rStr;
      return false;
    }
    return String(cellVal).trim().toLowerCase() === trimmed.toLowerCase();
  }
  if (typeof criteria === 'number') {
    const num = typeof cellVal === 'number' ? cellVal : parseNumeric(String(cellVal));
    return num !== null && num === criteria;
  }
  return toBool(cellVal) === criteria;
}

function flattenNumbers(args: EvalArg[]): number[] {
  const nums: number[] = [];
  for (const arg of args) {
    if (isRange(arg)) {
      for (const item of arg.values) {
        if (typeof item === 'number' && Number.isFinite(item)) nums.push(item);
        else if (typeof item === 'string') {
          const parsed = parseNumeric(item);
          if (parsed !== null) nums.push(parsed);
        }
      }
    } else if (typeof arg === 'number' && Number.isFinite(arg)) {
      nums.push(arg);
    } else if (typeof arg === 'boolean') {
      nums.push(arg ? 1 : 0);
    } else if (typeof arg === 'string') {
      const parsed = parseNumeric(arg);
      if (parsed !== null) nums.push(parsed);
    }
  }
  return nums;
}

function flattenScalars(args: EvalArg[]): EvalScalar[] {
  const out: EvalScalar[] = [];
  for (const arg of args) {
    if (isRange(arg)) out.push(...arg.values);
    else out.push(arg);
  }
  return out;
}

function callFunction(name: string, args: EvalArg[]): EvalScalar {
  const fn = name.toUpperCase();
  switch (fn) {
    case 'SUM':
      return flattenNumbers(args).reduce((acc, v) => acc + v, 0);
    case 'AVERAGE':
    case 'AVG': {
      const nums = flattenNumbers(args);
      if (nums.length === 0) throw new FormulaError('#DIV/0!');
      return nums.reduce((acc, v) => acc + v, 0) / nums.length;
    }
    case 'MIN': {
      const nums = flattenNumbers(args);
      return nums.length === 0 ? 0 : Math.min(...nums);
    }
    case 'MAX': {
      const nums = flattenNumbers(args);
      return nums.length === 0 ? 0 : Math.max(...nums);
    }
    case 'COUNT':
      return flattenNumbers(args).length;
    case 'COUNTA':
      return flattenScalars(args).filter((v) => String(v).trim() !== '').length;
    case 'COUNTIF': {
      if (args.length < 2) throw new FormulaError('#ERR');
      const rangeVals = isRange(args[0]!) ? args[0]!.values : [args[0]!];
      const crit = isRange(args[1]!) ? (args[1]!.values[0] ?? '') : args[1]!;
      return rangeVals.filter((v) => matchesCriteria(v, crit)).length;
    }
    case 'SUMIF': {
      if (args.length < 2) throw new FormulaError('#ERR');
      const rangeVals = isRange(args[0]!) ? args[0]!.values : [args[0]!];
      const crit = isRange(args[1]!) ? (args[1]!.values[0] ?? '') : args[1]!;
      const sumVals = args.length >= 3
        ? (isRange(args[2]!) ? args[2]!.values : [args[2]!])
        : rangeVals;
      let total = 0;
      for (let i = 0; i < rangeVals.length; i += 1) {
        if (!matchesCriteria(rangeVals[i]!, crit)) continue;
        const target = sumVals[i];
        if (typeof target === 'number' && Number.isFinite(target)) total += target;
        else if (typeof target === 'string') {
          const parsed = parseNumeric(target);
          if (parsed !== null) total += parsed;
        }
      }
      return total;
    }
    case 'IF': {
      if (args.length < 2) throw new FormulaError('#ERR');
      const cond = isRange(args[0]!) ? (args[0]!.values[0] ?? false) : args[0]!;
      const branch = toBool(cond) ? args[1]! : (args[2] ?? false);
      return isRange(branch) ? (branch.values[0] ?? '') : branch;
    }
    case 'ROUND': {
      if (args.length < 1) throw new FormulaError('#ERR');
      const val = toNumber(isRange(args[0]!) ? (args[0]!.values[0] ?? 0) : args[0]!);
      const digits = args.length >= 2 ? Math.trunc(toNumber(isRange(args[1]!) ? (args[1]!.values[0] ?? 0) : args[1]!)) : 0;
      const factor = 10 ** Math.max(-6, Math.min(10, digits));
      return Math.round(val * factor) / factor;
    }
    case 'ABS': {
      if (args.length < 1) throw new FormulaError('#ERR');
      return Math.abs(toNumber(isRange(args[0]!) ? (args[0]!.values[0] ?? 0) : args[0]!));
    }
    case 'FLOOR': {
      if (args.length < 1) throw new FormulaError('#ERR');
      return Math.floor(toNumber(isRange(args[0]!) ? (args[0]!.values[0] ?? 0) : args[0]!));
    }
    case 'CEIL':
    case 'CEILING': {
      if (args.length < 1) throw new FormulaError('#ERR');
      return Math.ceil(toNumber(isRange(args[0]!) ? (args[0]!.values[0] ?? 0) : args[0]!));
    }
    case 'CONCAT':
    case 'CONCATENATE':
      return flattenScalars(args).map((v) => String(v)).join('');
    case 'LEN': {
      if (args.length < 1) throw new FormulaError('#ERR');
      const v = isRange(args[0]!) ? (args[0]!.values[0] ?? '') : args[0]!;
      return String(v).length;
    }
    case 'UPPER': {
      if (args.length < 1) throw new FormulaError('#ERR');
      const v = isRange(args[0]!) ? (args[0]!.values[0] ?? '') : args[0]!;
      return String(v).toUpperCase();
    }
    case 'LOWER': {
      if (args.length < 1) throw new FormulaError('#ERR');
      const v = isRange(args[0]!) ? (args[0]!.values[0] ?? '') : args[0]!;
      return String(v).toLowerCase();
    }
    case 'AND':
      return flattenScalars(args).every(toBool);
    case 'OR':
      return flattenScalars(args).some(toBool);
    case 'NOT': {
      if (args.length < 1) throw new FormulaError('#ERR');
      const v = isRange(args[0]!) ? (args[0]!.values[0] ?? false) : args[0]!;
      return !toBool(v);
    }
    default:
      throw new FormulaError('#NAME?');
  }
}

export interface WorkbookEvaluator {
  getCell: (sheetId: string, rowIdx: number, colIdx: number) => EvaluatedCell;
  getCellByIds: (sheetId: string, rowId: string, colId: string) => EvaluatedCell;
}

/**
 * Evaluates a full multi-sheet EX Table workbook with memoization,
 * cross-sheet cell & range resolution, and circular dependency detection.
 */
export function createWorkbookEvaluator(workbook: ExTableData): WorkbookEvaluator {
  const sheetById = new Map<string, ExTableSheet>();
  const sheetByName = new Map<string, ExTableSheet>();
  for (const sheet of workbook.sheets) {
    sheetById.set(sheet.id, sheet);
    sheetByName.set(sheet.name.trim().toLowerCase(), sheet);
  }
  const cache = new Map<string, EvaluatedCell>();

  const resolveSheet = (nameOrNull: string | null, currentSheet: ExTableSheet): ExTableSheet => {
    if (nameOrNull === null) return currentSheet;
    const found = sheetByName.get(nameOrNull.trim().toLowerCase());
    if (!found) throw new FormulaError('#REF!');
    return found;
  };

  const evalCell = (sheet: ExTableSheet, rowIdx: number, colIdx: number, visited: Set<string>): EvaluatedCell => {
    const col = sheet.columns[colIdx];
    const row = sheet.rows[rowIdx];
    if (!col || !row) throw new FormulaError('#REF!');
    const cacheKey = `${sheet.id}:${rowIdx}:${colIdx}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const raw = String(row.cells[col.id] ?? '');
    const trimmed = raw.trim();
    if (!trimmed.startsWith('=')) {
      if (col.type === 'checkbox') {
        const res: EvaluatedCell = { raw, value: trimmed === 'true', isFormula: false };
        cache.set(cacheKey, res);
        return res;
      }
      if (col.type === 'number' || col.type === 'currency' || col.type === 'percent') {
        const parsed = parseNumeric(trimmed);
        const res: EvaluatedCell = { raw, value: parsed !== null ? parsed : raw, isFormula: false };
        cache.set(cacheKey, res);
        return res;
      }
      const res: EvaluatedCell = { raw, value: raw, isFormula: false };
      cache.set(cacheKey, res);
      return res;
    }

    if (visited.has(cacheKey)) {
      return { raw, value: '#CIRC!', error: '#CIRC!', isFormula: true };
    }
    const nextVisited = new Set(visited);
    nextVisited.add(cacheKey);

    try {
      const expr = trimmed.slice(1);
      if (!expr.trim()) {
        const res: EvaluatedCell = { raw, value: '', isFormula: true };
        cache.set(cacheKey, res);
        return res;
      }
      const tokens = tokenizeFormula(expr);
      let pos = 0;
      const peek = (): Token => tokens[pos] ?? { type: 'eof' };
      const consume = (): Token => {
        const tok = peek();
        if (pos < tokens.length) pos += 1;
        return tok;
      };

      const resolveRange = (targetSheet: ExTableSheet, startCoord: string, endCoord: string): EvalRange => {
        const start = parseCellCoord(startCoord);
        const end = parseCellCoord(endCoord);
        if (!start || !end) throw new FormulaError('#REF!');
        const rMin = Math.min(start.rowIdx, end.rowIdx);
        const rMax = Math.max(start.rowIdx, end.rowIdx);
        const cMin = Math.min(start.colIdx, end.colIdx);
        const cMax = Math.max(start.colIdx, end.colIdx);
        if (rMax >= targetSheet.rows.length || cMax >= targetSheet.columns.length) {
          throw new FormulaError('#REF!');
        }
        const values: EvalScalar[] = [];
        for (let r = rMin; r <= rMax; r += 1) {
          for (let c = cMin; c <= cMax; c += 1) {
            const cellRes = evalCell(targetSheet, r, c, nextVisited);
            if (cellRes.error) throw new FormulaError(cellRes.error);
            values.push(cellRes.value);
          }
        }
        return { kind: 'range', values };
      };

      const resolveSingleRef = (targetSheet: ExTableSheet, coord: string): EvalScalar => {
        const parsed = parseCellCoord(coord);
        if (!parsed) throw new FormulaError('#REF!');
        const cellRes = evalCell(targetSheet, parsed.rowIdx, parsed.colIdx, nextVisited);
        if (cellRes.error) throw new FormulaError(cellRes.error);
        return cellRes.value;
      };

      const expectScalar = (arg: EvalArg): EvalScalar => {
        if (isRange(arg)) throw new FormulaError('#VALUE!');
        return arg;
      };

      const parseComparison = (): EvalArg => {
        let left = parseConcat();
        while (peek().type === 'op' && ['=', '<>', '!=', '<', '<=', '>', '>='].includes((peek() as { type: 'op'; value: string }).value)) {
          const op = (consume() as { type: 'op'; value: string }).value;
          const right = parseConcat();
          const a = expectScalar(left);
          const b = expectScalar(right);
          const aNum = typeof a === 'number' ? a : parseNumeric(String(a));
          const bNum = typeof b === 'number' ? b : parseNumeric(String(b));
          if (aNum !== null && bNum !== null) {
            if (op === '=') left = aNum === bNum;
            else if (op === '<>' || op === '!=') left = aNum !== bNum;
            else if (op === '<') left = aNum < bNum;
            else if (op === '<=') left = aNum <= bNum;
            else if (op === '>') left = aNum > bNum;
            else left = aNum >= bNum;
          } else {
            const sa = String(a).toLowerCase();
            const sb = String(b).toLowerCase();
            if (op === '=') left = sa === sb;
            else if (op === '<>' || op === '!=') left = sa !== sb;
            else if (op === '<') left = sa < sb;
            else if (op === '<=') left = sa <= sb;
            else if (op === '>') left = sa > sb;
            else left = sa >= sb;
          }
        }
        return left;
      };

      const parseConcat = (): EvalArg => {
        let left = parseAddSub();
        while (peek().type === 'op' && (peek() as { type: 'op'; value: string }).value === '&') {
          consume();
          const right = parseAddSub();
          left = `${String(expectScalar(left))}${String(expectScalar(right))}`;
        }
        return left;
      };

      const parseAddSub = (): EvalArg => {
        let left = parseMulDiv();
        while (peek().type === 'op' && ((peek() as { type: 'op'; value: string }).value === '+' || (peek() as { type: 'op'; value: string }).value === '-')) {
          const op = (consume() as { type: 'op'; value: string }).value;
          const right = parseMulDiv();
          const a = toNumber(expectScalar(left));
          const b = toNumber(expectScalar(right));
          left = op === '+' ? a + b : a - b;
        }
        return left;
      };

      const parseMulDiv = (): EvalArg => {
        let left = parsePower();
        while (peek().type === 'op' && ((peek() as { type: 'op'; value: string }).value === '*' || (peek() as { type: 'op'; value: string }).value === '/')) {
          const op = (consume() as { type: 'op'; value: string }).value;
          const right = parsePower();
          const a = toNumber(expectScalar(left));
          const b = toNumber(expectScalar(right));
          if (op === '/') {
            if (b === 0) throw new FormulaError('#DIV/0!');
            left = a / b;
          } else {
            left = a * b;
          }
        }
        return left;
      };

      const parsePower = (): EvalArg => {
        let left = parseUnary();
        if (peek().type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
          consume();
          const right = parsePower();
          const result = toNumber(expectScalar(left)) ** toNumber(expectScalar(right));
          if (!Number.isFinite(result)) throw new FormulaError('#DIV/0!');
          left = result;
        }
        return left;
      };

      const parseUnary = (): EvalArg => {
        if (peek().type === 'op' && ((peek() as { type: 'op'; value: string }).value === '+' || (peek() as { type: 'op'; value: string }).value === '-')) {
          const op = (consume() as { type: 'op'; value: string }).value;
          const val = toNumber(expectScalar(parseUnary()));
          return op === '-' ? -val : val;
        }
        return parsePrimary();
      };

      const parsePrimary = (): EvalArg => {
        const tok = peek();
        if (tok.type === 'number') { consume(); return tok.value; }
        if (tok.type === 'string') { consume(); return tok.value; }
        if (tok.type === 'lparen') {
          consume();
          const val = parseComparison();
          if (peek().type !== 'rparen') throw new FormulaError('#ERR');
          consume();
          return val;
        }
        if (tok.type === 'sheet') {
          consume();
          const targetSheet = resolveSheet(tok.value, sheet);
          const next = peek();
          if (next.type !== 'ident') throw new FormulaError('#REF!');
          consume();
          if (peek().type === 'colon') {
            consume();
            // Optional repeated sheet prefix on range end: Sheet1!A2:Sheet1!A5
            if (peek().type === 'sheet') consume();
            const endTok = peek();
            if (endTok.type !== 'ident') throw new FormulaError('#REF!');
            consume();
            return resolveRange(targetSheet, next.value, endTok.value);
          }
          return resolveSingleRef(targetSheet, next.value);
        }
        if (tok.type === 'ident') {
          consume();
          const upper = tok.value.toUpperCase();
          if (peek().type === 'lparen') {
            consume();
            const args: EvalArg[] = [];
            if (peek().type !== 'rparen') {
              while (true) {
                args.push(parseComparison());
                if (peek().type === 'comma') { consume(); continue; }
                break;
              }
            }
            if (peek().type !== 'rparen') throw new FormulaError('#ERR');
            consume();
            return callFunction(upper, args);
          }
          if (upper === 'TRUE') return true;
          if (upper === 'FALSE') return false;
          if (peek().type === 'colon') {
            consume();
            const endTok = peek();
            if (endTok.type !== 'ident') throw new FormulaError('#REF!');
            consume();
            return resolveRange(sheet, tok.value, endTok.value);
          }
          if (parseCellCoord(tok.value)) {
            return resolveSingleRef(sheet, tok.value);
          }
          throw new FormulaError('#NAME?');
        }
        throw new FormulaError('#ERR');
      };

      const result = parseComparison();
      if (peek().type !== 'eof') throw new FormulaError('#ERR');
      const scalar = expectScalar(result);
      if (typeof scalar === 'number' && !Number.isFinite(scalar)) {
        throw new FormulaError('#DIV/0!');
      }
      const evaluated: EvaluatedCell = { raw, value: scalar, isFormula: true };
      cache.set(cacheKey, evaluated);
      return evaluated;
    } catch (err) {
      const code: ExCellError = err instanceof FormulaError ? err.code : '#ERR';
      const evaluated: EvaluatedCell = { raw, value: code, error: code, isFormula: true };
      cache.set(cacheKey, evaluated);
      return evaluated;
    }
  };

  return {
    getCell(sheetId: string, rowIdx: number, colIdx: number): EvaluatedCell {
      const sheet = sheetById.get(sheetId);
      if (!sheet) return { raw: '', value: '#REF!', error: '#REF!', isFormula: false };
      try {
        return evalCell(sheet, rowIdx, colIdx, new Set());
      } catch (err) {
        const code: ExCellError = err instanceof FormulaError ? err.code : '#ERR';
        return { raw: '', value: code, error: code, isFormula: false };
      }
    },
    getCellByIds(sheetId: string, rowId: string, colId: string): EvaluatedCell {
      const sheet = sheetById.get(sheetId);
      if (!sheet) return { raw: '', value: '', isFormula: false };
      const rowIdx = sheet.rows.findIndex((r) => r.id === rowId);
      const colIdx = sheet.columns.findIndex((c) => c.id === colId);
      if (rowIdx < 0 || colIdx < 0) return { raw: '', value: '', isFormula: false };
      return this.getCell(sheetId, rowIdx, colIdx);
    },
  };
}

export function formatEvaluatedCell(
  evaluated: EvaluatedCell,
  colType: ExTableColumnType,
  options?: { numberFormat?: DatabaseNumberFormat; decimalPlaces?: number },
): string {
  if (evaluated.error) return evaluated.error;
  const val = evaluated.value;
  if (typeof val === 'boolean') return val ? 'TRUE' : 'FALSE';
  if (typeof val === 'number') {
    if (options?.numberFormat) {
      return formatPropertyNumber(val, { format: options.numberFormat, decimalPlaces: options.decimalPlaces });
    }
    if (colType === 'currency') {
      const decimals = options?.decimalPlaces ?? 2;
      return val.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    if (colType === 'percent') {
      if (options?.decimalPlaces !== undefined) {
        return `${val.toLocaleString('en-US', { minimumFractionDigits: options.decimalPlaces, maximumFractionDigits: options.decimalPlaces })}%`;
      }
      return `${Number.isInteger(val) ? val : Math.round(val * 100) / 100}%`;
    }
    if (options?.decimalPlaces !== undefined) {
      return val.toLocaleString('en-US', { minimumFractionDigits: options.decimalPlaces, maximumFractionDigits: options.decimalPlaces });
    }
    return Number.isInteger(val)
      ? val.toLocaleString('en-US')
      : val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return String(val);
}

export function aggregateEvaluatedColumn(
  sheet: ExTableSheet,
  rows: ExTableRow[],
  column: ExTableColumn,
  type: ExTableAggregate,
  evaluator: WorkbookEvaluator,
): string {
  const evaluated = rows.map((row) => evaluator.getCellByIds(sheet.id, row.id, column.id));
  const nonEmpty = evaluated.filter((cell) => cell.raw.trim() !== '' && !cell.error);
  if (type === 'count') return String(nonEmpty.length);
  if (column.type === 'checkbox') {
    const checked = evaluated.filter((cell) => cell.value === true || cell.raw === 'true').length;
    if (type === 'average') return `${rows.length ? Math.round((checked / rows.length) * 100) : 0}%`;
    return String(checked);
  }
  const numbers: number[] = [];
  for (const cell of nonEmpty) {
    if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
      numbers.push(cell.value);
    } else if (typeof cell.value === 'string') {
      const parsed = parseNumeric(cell.value);
      if (parsed !== null) numbers.push(parsed);
    }
  }
  if (numbers.length === 0) return '';
  const sum = numbers.reduce((acc, v) => acc + v, 0);
  const formatNum = (n: number): string => formatEvaluatedCell(
    { raw: String(n), value: n, isFormula: false },
    column.type,
    { numberFormat: column.numberFormat, decimalPlaces: column.decimalPlaces },
  );
  if (type === 'sum') return formatNum(Math.round(sum * 100) / 100);
  if (type === 'average') return formatNum(Math.round((sum / numbers.length) * 100) / 100);
  if (type === 'min') return formatNum(Math.min(...numbers));
  if (type === 'max') return formatNum(Math.max(...numbers));
  return String(numbers.length);
}

export function buildAutoSumFormula(colIdx: number, targetRowIdx: number): string | null {
  if (targetRowIdx < 1) return null;
  const letter = colIndexToLetter(colIdx);
  return `=SUM(${letter}1:${letter}${targetRowIdx})`;
}

const KNOWN_FORMULA_FN_PREFIX = /^(SUM|AVERAGE|AVG|MIN|MAX|COUNT|COUNTA|COUNTIF|SUMIF|IF|ROUND|ABS|FLOOR|CEIL|CEILING|CONCAT|CONCATENATE|LEN|UPPER|LOWER|AND|OR|NOT)\s*\(/i;

/**
 * Normalizes edited EX Table cell / formula-bar input so accidental leading
 * whitespace before `=` or highlighting-over-`=` when editing an existing
 * formula / numeric cell still evaluates as a formula instead of plain text.
 * Plain names/labels (e.g. "PS5", "Xbox 360", "Mac pro 2013", "2026-12-28")
 * are never altered.
 */
export function normalizeExCellInput(
  raw: string,
  options?: { fromFormulaBar?: boolean; wasFormula?: boolean; isNumericCol?: boolean },
): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (trimmed.startsWith('=')) return trimmed;
  if (!options?.fromFormulaBar && !options?.wasFormula && !options?.isNumericCol) return raw;

  if (KNOWN_FORMULA_FN_PREFIX.test(trimmed)) {
    return `=${trimmed}`;
  }

  // Recognize unambiguous cell-reference math expressions (e.g. `B2*C2`, `C2+D2`,
  // `'Sheet 1'!E2*2`, `(B2+C2)/2`) without touching ordinary words/names or dates.
  try {
    const tokens = tokenizeFormula(trimmed).filter((token) => token.type !== 'eof');
    if (tokens.length < 3) return raw;
    let hasCellRef = false;
    let hasMathOp = false;
    for (const token of tokens) {
      if (token.type === 'ident') {
        if (!parseCellCoord(token.value)) return raw;
        hasCellRef = true;
      } else if (token.type === 'op') {
        if (['+', '-', '*', '/', '^'].includes(token.value)) hasMathOp = true;
      } else if (token.type === 'number' || token.type === 'sheet' || token.type === 'lparen' || token.type === 'rparen') {
        continue;
      } else {
        return raw;
      }
    }
    if (hasCellRef && hasMathOp) return `=${trimmed}`;
  } catch {
    return raw;
  }
  return raw;
}
