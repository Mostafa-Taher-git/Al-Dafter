import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseFilterGroup, DatabaseFilterOperator,
  DatabaseFilterRule, DatabaseRowRecord, DatabaseSort,
} from './types.js';
import { formatPropertyNumber } from './property-format.js';

const OPERATORS = new Set<DatabaseFilterOperator>([
  'is', 'isNot', 'contains', 'doesNotContain', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty',
  'before', 'after', 'onOrBefore', 'onOrAfter', 'greaterThan', 'lessThan', 'greaterOrEqual', 'lessOrEqual',
]);

export function normalizeFilterGroup(value: unknown, fallbackId = 'root', depth = 0): DatabaseFilterGroup {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const rules = Array.isArray(source.rules) ? source.rules.flatMap((item, index) => normalizeFilterRule(item, `${fallbackId}-rule-${index}`)).slice(0, 100) : [];
  const groups = depth < 3 && Array.isArray(source.groups)
    ? source.groups.flatMap((item, index) => [normalizeFilterGroup(item, `${fallbackId}-group-${index}`, depth + 1)]).slice(0, 20)
    : [];
  return {
    id: typeof source.id === 'string' && source.id ? source.id.slice(0, 100) : fallbackId,
    mode: source.mode === 'or' ? 'or' : 'and',
    rules,
    groups,
  };
}

export function normalizeFilterRule(value: unknown, fallbackId: string): DatabaseFilterRule[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const rule = value as Record<string, unknown>;
  if (typeof rule.columnId !== 'string' || !rule.columnId) return [];
  if (typeof rule.operator !== 'string' || !OPERATORS.has(rule.operator as DatabaseFilterOperator)) return [];
  return [{
    id: typeof rule.id === 'string' && rule.id ? rule.id.slice(0, 100) : fallbackId,
    columnId: rule.columnId.slice(0, 200),
    operator: rule.operator as DatabaseFilterOperator,
    value: typeof rule.value === 'string' ? rule.value.slice(0, 2000) : '',
  }];
}

export function filterGroupFromRules(rules: DatabaseFilterRule[]): DatabaseFilterGroup {
  return normalizeFilterGroup({ id: 'root', mode: 'and', rules, groups: [] });
}

export function flattenFilterRules(group: DatabaseFilterGroup): DatabaseFilterRule[] {
  return [...group.rules, ...group.groups.flatMap(flattenFilterRules)];
}

export function evaluateFilterGroup(rows: DatabaseRowRecord[], columns: DatabaseColumn[], group: DatabaseFilterGroup): DatabaseRowRecord[] {
  const columnMap = new Map(columns.map((column) => [column.id, column]));
  const evaluateNode = (row: DatabaseRowRecord, node: DatabaseFilterGroup): boolean => {
    if (node.rules.length === 0 && node.groups.length === 0) return true;
    const results = [
      ...node.rules.map((rule) => evaluateRule(row, columnMap.get(rule.columnId), rule)),
      ...node.groups.map((child) => evaluateNode(row, child)),
    ];
    return node.mode === 'or' ? results.some(Boolean) : results.every(Boolean);
  };
  return rows.filter((row) => evaluateNode(row, group));
}

function evaluateRule(row: DatabaseRowRecord, column: DatabaseColumn | undefined, rule: DatabaseFilterRule): boolean {
  const raw = row.cells[rule.columnId];
  const value = cellText(raw);
  const expected = rule.value.trim();
  const normalized = value.toLocaleLowerCase();
  const target = expected.toLocaleLowerCase();
  const empty = isEmptyCell(raw);
  switch (rule.operator) {
    case 'isEmpty': return empty;
    case 'isNotEmpty': return !empty;
    case 'contains': return normalized.includes(target);
    case 'doesNotContain': return !normalized.includes(target);
    case 'startsWith': return normalized.startsWith(target);
    case 'endsWith': return normalized.endsWith(target);
    case 'isNot': return !matchesEquals(raw, column, normalized, target);
    case 'is': return matchesEquals(raw, column, normalized, target);
    case 'before': {
      const cmp = compareDates(raw, expected);
      return cmp !== null && cmp < 0;
    }
    case 'after': {
      const cmp = compareDates(raw, expected);
      return cmp !== null && cmp > 0;
    }
    case 'onOrBefore': {
      const cmp = compareDates(raw, expected);
      return cmp !== null && cmp <= 0;
    }
    case 'onOrAfter': {
      const cmp = compareDates(raw, expected);
      return cmp !== null && cmp >= 0;
    }
    case 'greaterThan': {
      const cmp = compareNumbers(raw, expected);
      return cmp !== null && cmp > 0;
    }
    case 'lessThan': {
      const cmp = compareNumbers(raw, expected);
      return cmp !== null && cmp < 0;
    }
    case 'greaterOrEqual': {
      const cmp = compareNumbers(raw, expected);
      return cmp !== null && cmp >= 0;
    }
    case 'lessOrEqual': {
      const cmp = compareNumbers(raw, expected);
      return cmp !== null && cmp <= 0;
    }
    default: return true;
  }
}

function matchesEquals(raw: CellValue | undefined, column: DatabaseColumn | undefined, normalized: string, target: string): boolean {
  if (column?.type === 'checkbox') return String(Boolean(raw)) === target;
  return normalized === target;
}

export function isEmptyCell(value: CellValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  return false;
}

export function normalizeSorts(value: unknown): DatabaseSort[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const sort = item as Record<string, unknown>;
    if (typeof sort.columnId !== 'string' || !sort.columnId) return [];
    return [{
      id: typeof sort.id === 'string' && sort.id ? sort.id : `sort-${index}`,
      columnId: sort.columnId,
      direction: sort.direction === 'desc' ? 'desc' as const : 'asc' as const,
    }];
  }).slice(0, 20);
}

export function sortDatabaseRows(rows: DatabaseRowRecord[], columns: DatabaseColumn[], sorts: DatabaseSort[]): DatabaseRowRecord[] {
  const columnMap = new Map(columns.map((column) => [column.id, column]));
  return rows.slice().sort((first, second) => {
    for (const sort of sorts) {
      const column = columnMap.get(sort.columnId);
      const firstValue = first.cells[sort.columnId];
      const secondValue = second.cells[sort.columnId];
      const firstEmpty = isEmptyCell(firstValue);
      const secondEmpty = isEmptyCell(secondValue);
      if (firstEmpty !== secondEmpty) return firstEmpty ? 1 : -1;
      if (firstEmpty && secondEmpty) continue;
      const result = compareValues(firstValue, secondValue, column);
      if (result !== 0) return sort.direction === 'desc' ? -result : result;
    }
    return 0;
  });
}

function compareValues(first: CellValue | undefined, second: CellValue | undefined, column?: DatabaseColumn): number {
  const firstEmpty = isEmptyCell(first);
  const secondEmpty = isEmptyCell(second);
  if (firstEmpty && secondEmpty) return 0;
  if (firstEmpty) return 1;
  if (secondEmpty) return -1;
  if (column?.type === 'number') {
    const firstNum = parseFiniteNumber(first);
    const secondNum = parseFiniteNumber(second);
    if (firstNum !== null && secondNum !== null) return firstNum - secondNum;
    if (firstNum !== null) return -1;
    if (secondNum !== null) return 1;
  }
  if (column?.type === 'checkbox') return Number(Boolean(first)) - Number(Boolean(second));
  if (column?.type === 'date') {
    const firstTime = parseDateStart(first);
    const secondTime = parseDateStart(second);
    if (firstTime !== null && secondTime !== null) return firstTime - secondTime;
    if (firstTime !== null) return -1;
    if (secondTime !== null) return 1;
  }
  if ((column?.type === 'select' || column?.type === 'status' || column?.type === 'multiSelect') && column.options) {
    const firstIndex = column.options.indexOf(String(first));
    const secondIndex = column.options.indexOf(String(second));
    if (firstIndex >= 0 && secondIndex >= 0) return firstIndex - secondIndex;
  }
  return cellText(first).localeCompare(cellText(second), undefined, { numeric: true, sensitivity: 'base' });
}

export interface DatabaseRowGroup {
  key: string;
  label: string;
  rows: DatabaseRowRecord[];
}

export const EMPTY_GROUP_KEY = '\u0000__empty__';

export function groupDatabaseRows(rows: DatabaseRowRecord[], column: DatabaseColumn | undefined, optionOrder?: string[]): DatabaseRowGroup[] {
  if (!column) return [{ key: '', label: 'Ungrouped', rows }];
  const groups = new Map<string, DatabaseRowRecord[]>();
  const emptyRows: DatabaseRowRecord[] = [];
  for (const row of rows) {
    const raw = row.cells[column.id];
    if (isEmptyCell(raw)) {
      emptyRows.push(row);
      continue;
    }
    const value = cellText(raw).trim();
    const list = groups.get(value) ?? [];
    list.push(row);
    groups.set(value, list);
  }
  const keys = Array.from(groups.keys());
  const ordered = optionOrder
    ? [...optionOrder.filter((key) => groups.has(key)), ...keys.filter((key) => !optionOrder.includes(key))]
    : keys;
  const result: DatabaseRowGroup[] = ordered.map((key) => ({ key, label: key, rows: groups.get(key) ?? [] }));
  if (emptyRows.length > 0) {
    let emptyKey = EMPTY_GROUP_KEY;
    while (groups.has(emptyKey)) emptyKey += '_';
    result.push({ key: emptyKey, label: 'No value', rows: emptyRows });
  }
  return result;
}

export function aggregateRows(rows: DatabaseRowRecord[], column: DatabaseColumn, aggregation: DatabaseAggregation): string {
  const values = rows.map((row) => row.cells[column.id])
    .filter((value): value is CellValue => !isEmptyCell(value));
  const count = rows.length;
  const formatPercent = (part: number): string => `${count === 0 ? 0 : Math.round(part / count * 100)}%`;
  switch (aggregation) {
    case 'countAll': return String(count);
    case 'countValues': return String(values.length);
    case 'countUnique': return String(new Set(values.map((value) => cellText(value).trim())).size);
    case 'countEmpty': return String(count - values.length);
    case 'countNotEmpty': return String(values.length);
    case 'percentEmpty': return formatPercent(count - values.length);
    case 'percentNotEmpty': return formatPercent(values.length);
    case 'earliest': return formatDateBound(values, true);
    case 'latest': return formatDateBound(values, false);
    case 'dateRange': {
      const dates = values.map(parseDateStart).filter((value): value is number => value !== null);
      const bounds = numberBounds(dates);
      if (!bounds) return '—';
      const days = Math.max(1, Math.round((bounds.max - bounds.min) / 86_400_000));
      return `${days} ${days === 1 ? 'day' : 'days'}`;
    }
    case 'sum': {
      const numbers = extractFiniteNumbers(values);
      let total = 0;
      for (const value of numbers) total += value;
      return formatColumnNumber(total, column);
    }
    case 'average': {
      const numbers = extractFiniteNumbers(values);
      if (numbers.length === 0) return '—';
      let total = 0;
      for (const value of numbers) total += value;
      return formatColumnNumber(total / numbers.length, column);
    }
    case 'median': {
      const numbers = extractFiniteNumbers(values);
      if (numbers.length === 0) return '—';
      const sorted = numbers.slice().sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return formatColumnNumber(sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2, column);
    }
    case 'min': {
      const bounds = numberBounds(extractFiniteNumbers(values));
      return bounds ? formatColumnNumber(bounds.min, column) : '—';
    }
    case 'max': {
      const bounds = numberBounds(extractFiniteNumbers(values));
      return bounds ? formatColumnNumber(bounds.max, column) : '—';
    }
    case 'range': {
      const bounds = numberBounds(extractFiniteNumbers(values));
      return bounds ? formatColumnNumber(bounds.max - bounds.min, column) : '—';
    }
    default: return '—';
  }
}

export function dateRange(value: CellValue | undefined): { start: number; end: number } | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parts = value.split(',').map((part) => parseDateStart(part.trim())).filter((part): part is number => part !== null);
  const bounds = numberBounds(parts);
  if (!bounds) return null;
  return { start: bounds.min, end: bounds.max };
}

function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function parseFiniteNumber(value: CellValue | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function extractFiniteNumbers(values: CellValue[]): number[] {
  const result: number[] = [];
  for (const value of values) {
    const parsed = parseFiniteNumber(value);
    if (parsed !== null) result.push(parsed);
  }
  return result;
}

function numberBounds(values: number[]): { min: number; max: number } | null {
  if (values.length === 0) return null;
  let min = values[0]!;
  let max = values[0]!;
  for (let index = 1; index < values.length; index += 1) {
    const value = values[index]!;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return { min, max };
}

function compareNumbers(first: CellValue | undefined, second: string): number | null {
  const left = parseFiniteNumber(first);
  const right = parseFiniteNumber(second);
  if (left === null || right === null) return null;
  return left - right;
}

function compareDates(first: CellValue | undefined, second: string): number | null {
  const left = parseDateStart(first);
  const right = parseDateStart(second);
  if (left === null || right === null) return null;
  return left - right;
}

function parseDateStart(value: CellValue | undefined): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const first = value.split(',')[0]?.trim() ?? '';
  const date = new Date(first.length === 10 ? `${first}T12:00:00` : first);
  return Number.isNaN(date.getTime()) ? null : date.getTime();
}

function formatDateBound(values: CellValue[], earliest: boolean): string {
  const dates = values.map(parseDateStart).filter((value): value is number => value !== null);
  const bounds = numberBounds(dates);
  if (!bounds) return '—';
  const value = earliest ? bounds.min : bounds.max;
  return new Date(value).toLocaleDateString();
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '—';
}

function formatColumnNumber(value: number, column: DatabaseColumn): string {
  if (!Number.isFinite(value)) return '—';
  if (column.format && column.format !== 'number') {
    return formatPropertyNumber(value, { format: column.format, decimalPlaces: column.decimalPlaces });
  }
  if (column.decimalPlaces !== undefined) {
    return formatPropertyNumber(value, { format: 'number', decimalPlaces: column.decimalPlaces });
  }
  return formatNumber(value);
}
