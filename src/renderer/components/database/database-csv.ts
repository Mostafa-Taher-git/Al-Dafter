import type { CellValue, DatabaseColumn } from '../../../shared/types.js';

export function parseCsvRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index += 1; } else quoted = false;
      } else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += char;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((item) => item.some((cell) => cell.trim() !== ''));
}

export function looksLikeCsvHeader(row: string[]): boolean {
  const nonEmpty = row.map((cell) => cell.trim()).filter((cell) => cell.length > 0);
  if (nonEmpty.length === 0) return false;
  const seen = new Set<string>();
  for (const cell of nonEmpty) {
    if (cell.length > 40 || /[\r\n,]/.test(cell)) return false;
    if (/^-?\d+(?:[.,]\d+)?%?$/.test(cell)) return false;
    if (/^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(cell)) return false;
    if (/^https?:\/\//i.test(cell)) return false;
    if (/^(true|false|yes|no)$/i.test(cell)) return false;
    const key = cell.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function resolveCsvMergePlan(parsed: string[][], columns: DatabaseColumn[]): {
  columnByIndex: Array<DatabaseColumn | null>;
  dataRows: string[][];
} {
  if (parsed.length === 0) return { columnByIndex: [], dataRows: [] };
  const firstRow = parsed[0]!;
  const header = firstRow.map((cell) => cell.trim().toLowerCase());
  const matchColumn = (label: string): DatabaseColumn | null => {
    if (!label) return null;
    return columns.find((column) => column.name.trim().toLowerCase() === label)
      ?? columns.find((column) => column.id.trim().toLowerCase() === label)
      ?? null;
  };
  const matched = header.map((cell) => matchColumn(cell));
  const headerMatches = matched.filter(Boolean).length;
  if (headerMatches > 0) {
    return { columnByIndex: matched, dataRows: parsed.slice(1) };
  }
  const hasHeader = parsed.length >= 2 && looksLikeCsvHeader(firstRow);
  return {
    columnByIndex: firstRow.map((_, index) => columns[index] ?? null),
    dataRows: hasHeader ? parsed.slice(1) : parsed,
  };
}

export function csvRowToCells(values: string[], columnByIndex: Array<DatabaseColumn | null>): Record<string, CellValue> {
  const cells: Record<string, CellValue> = {};
  values.forEach((value, index) => {
    const column = columnByIndex[index];
    if (!column) return;
    const text = value.trim();
    if (column.type === 'number') {
      const num = Number(text.replace(/[^0-9.\-]/g, ''));
      if (text && Number.isFinite(num)) cells[column.id] = num;
    } else if (column.type === 'checkbox') {
      cells[column.id] = /^(true|yes|1|x|✓)$/i.test(text);
    } else if (column.type === 'multiSelect') {
      if (text) cells[column.id] = text.split(/\s*[;|]\s*/).filter(Boolean)[0] ?? text;
    } else if (text) {
      cells[column.id] = text;
    }
  });
  return cells;
}
