import type {
  CellValue, DatabaseAggregation, DatabaseColumn, DatabaseFilterGroup, DatabaseFilterOperator,
  DatabaseFilterRule, DatabaseRowRecord, DatabaseSort,
} from './types.js';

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
  const empty = raw === null || raw === undefined || value.trim() === '';
  switch (rule.operator) {
    case 'isEmpty': return empty;
    case 'isNotEmpty': return !empty;
    case 'contains': return normalized.includes(target);
    case 'doesNotContain': return !normalized.includes(target);
    case 'startsWith': return normalized.startsWith(target);
    case 'endsWith': return normalized.endsWith(target);
    case 'isNot': return normalized !== target;
    case 'is': return column?.type === 'checkbox' ? String(Boolean(raw)) === target : normalized === target;
    case 'before': return compareDates(raw, expected) < 0;
    case 'after': return compareDates(raw, expected) > 0;
    case 'onOrBefore': return compareDates(raw, expected) <= 0;
    case 'onOrAfter': return compareDates(raw, expected) >= 0;
    case 'greaterThan': return compareNumbers(raw, expected) > 0;
    case 'lessThan': return compareNumbers(raw, expected) < 0;
    case 'greaterOrEqual': return compareNumbers(raw, expected) >= 0;
    case 'lessOrEqual': return compareNumbers(raw, expected) <= 0;
    default: return true;
  }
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
      const firstEmpty = firstValue === null || firstValue === undefined || firstValue === '';
      const secondEmpty = secondValue === null || secondValue === undefined || secondValue === '';
      if (firstEmpty !== secondEmpty) return firstEmpty ? 1 : -1;
      const result = compareValues(firstValue, secondValue, column);
      if (result !== 0) return sort.direction === 'desc' ? -result : result;
    }
    return 0;
  });
}

function compareValues(first: CellValue | undefined, second: CellValue | undefined, column?: DatabaseColumn): number {
  const firstEmpty = first === null || first === undefined || first === '';
  const secondEmpty = second === null || second === undefined || second === '';
  if (firstEmpty && secondEmpty) return 0;
  if (firstEmpty) return 1;
  if (secondEmpty) return -1;
  if (column?.type === 'number') return Number(first) - Number(second);
  if (column?.type === 'checkbox') return Number(Boolean(first)) - Number(Boolean(second));
  if (column?.type === 'date') {
    const firstTime = parseDateStart(first);
    const secondTime = parseDateStart(second);
    if (firstTime !== null && secondTime !== null) return firstTime - secondTime;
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

export function groupDatabaseRows(rows: DatabaseRowRecord[], column: DatabaseColumn | undefined, optionOrder?: string[]): DatabaseRowGroup[] {
  if (!column) return [{ key: '', label: 'Ungrouped', rows }];
  const groups = new Map<string, DatabaseRowRecord[]>();
  for (const row of rows) {
    const value = cellText(row.cells[column.id]).trim();
    const key = value || '__empty__';
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const keys = Array.from(groups.keys());
  const ordered = optionOrder
    ? [...optionOrder.filter((key) => groups.has(key)), ...keys.filter((key) => !optionOrder.includes(key))]
    : keys;
  return ordered.map((key) => ({ key, label: key === '__empty__' ? 'No value' : key, rows: groups.get(key) ?? [] }));
}

export function aggregateRows(rows: DatabaseRowRecord[], column: DatabaseColumn, aggregation: DatabaseAggregation): string {
  const values = rows.map((row) => row.cells[column.id])
    .filter((value): value is CellValue => value !== null && value !== undefined && value !== '');
  const count = rows.length;
  const formatPercent = (part: number): string => `${count === 0 ? 0 : Math.round(part / count * 100)}%`;
  switch (aggregation) {
    case 'countAll': return String(count);
    case 'countValues': return String(values.length);
    case 'countUnique': return String(new Set(values.map(cellText)).size);
    case 'countEmpty': return String(count - values.length);
    case 'countNotEmpty': return String(values.length);
    case 'percentEmpty': return formatPercent(count - values.length);
    case 'percentNotEmpty': return formatPercent(values.length);
    case 'earliest': return formatDateBound(values, true);
    case 'latest': return formatDateBound(values, false);
    case 'dateRange': {
      const dates = values.map(parseDateStart).filter((value): value is number => value !== null);
      if (dates.length === 0) return '—';
      return `${Math.max(1, Math.round((Math.max(...dates) - Math.min(...dates)) / 86_400_000))} days`;
    }
    case 'sum': return formatNumber(values.reduce<number>((total, value) => total + Number(value ?? 0), 0));
    case 'average': return values.length ? formatNumber(values.reduce<number>((total, value) => total + Number(value ?? 0), 0) / values.length) : '—';
    case 'median': {
      if (values.length === 0) return '—';
      const sorted = values.map(Number).sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return formatNumber(sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
    }
    case 'min': return values.length ? formatNumber(Math.min(...values.map(Number))) : '—';
    case 'max': return values.length ? formatNumber(Math.max(...values.map(Number))) : '—';
    case 'range': return values.length ? formatNumber(Math.max(...values.map(Number)) - Math.min(...values.map(Number))) : '—';
    default: return '—';
  }
}

export function dateRange(value: CellValue | undefined): { start: number; end: number } | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parts = value.split(',').map((part) => parseDateStart(part.trim())).filter((part): part is number => part !== null);
  if (parts.length === 0) return null;
  return { start: Math.min(...parts), end: Math.max(...parts) };
}

function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function compareNumbers(first: CellValue | undefined, second: string): number {
  const left = Number(first);
  const right = Number(second);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return 0;
  return left - right;
}

function compareDates(first: CellValue | undefined, second: string): number {
  const left = parseDateStart(first);
  const right = parseDateStart(second);
  if (left === null || right === null) return 0;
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
  if (dates.length === 0) return '—';
  const value = earliest ? Math.min(...dates) : Math.max(...dates);
  return new Date(value).toLocaleDateString();
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : '—';
}
