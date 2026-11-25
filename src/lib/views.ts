// Phase 3 — Pure database view projection helpers (Kanban grouping, Calendar grid, Timeline spans).

import type { DatabaseRow } from './types';

export interface KanbanGroup {
  key: string;
  label: string;
  rows: DatabaseRow[];
}

export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.start === 'string' && typeof obj.end === 'string') {
      return `${obj.start} → ${obj.end}`;
    }
    if (typeof obj.error === 'string') return `Error: ${obj.error}`;
    return JSON.stringify(obj);
  }
  return String(value);
}

export function groupRowsByField(rows: DatabaseRow[], field: string | null | undefined): KanbanGroup[] {
  const key = field || 'typeName';
  const buckets = new Map<string, DatabaseRow[]>();
  for (const row of rows) {
    let raw: unknown;
    if (key === 'typeName') raw = row.object.typeName;
    else if (key.startsWith('rollup:')) raw = row.rollups[key.slice(7)];
    else if (key.startsWith('prop:')) raw = row.properties[key.slice(5)];
    else raw = row.properties[key] ?? row.rollups[key];

    const label =
      raw === null || raw === undefined || String(raw).trim() === ''
        ? 'Uncategorized'
        : formatCellValue(raw);
    const list = buckets.get(label) ?? [];
    list.push(row);
    buckets.set(label, list);
  }
  return Array.from(buckets.entries()).map(([label, items]) => ({
    key: label,
    label,
    rows: items,
  }));
}

export function extractDateRange(
  row: DatabaseRow,
  dateField: string | null | undefined,
  endDateField?: string | null,
): { start: string; end: string } | null {
  const pickDate = (field: string | null | undefined): string | null => {
    if (!field) return null;
    if (field === 'createdAt') return new Date(row.object.createdAt).toISOString().slice(0, 10);
    if (field === 'updatedAt') return new Date(row.object.updatedAt).toISOString().slice(0, 10);
    const k = field.startsWith('prop:') ? field.slice(5) : field;
    const val = row.properties[k];
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val)) {
      return val.slice(0, 10);
    }
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (typeof obj.start === 'string') return obj.start.slice(0, 10);
    }
    return null;
  };

  const first = dateField
    ? pickDate(dateField)
    : Object.values(row.properties)
        .map((v) => {
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
          if (v && typeof v === 'object' && typeof (v as Record<string, unknown>).start === 'string') {
            return String((v as Record<string, unknown>).start).slice(0, 10);
          }
          return null;
        })
        .find((d): d is string => d !== null) ??
      new Date(row.object.updatedAt).toISOString().slice(0, 10);

  if (!first) return null;

  let end = first;
  if (endDateField) {
    end = pickDate(endDateField) ?? first;
  } else if (dateField) {
    const k = dateField.startsWith('prop:') ? dateField.slice(5) : dateField;
    const val = row.properties[k];
    if (val && typeof val === 'object' && typeof (val as Record<string, unknown>).end === 'string') {
      end = String((val as Record<string, unknown>).end).slice(0, 10);
    }
  }
  return end < first ? { start: first, end: first } : { start: first, end };
}

export interface CalendarDay {
  iso: string;
  day: number;
  rows: DatabaseRow[];
}

export function buildCalendarMonth(
  year: number,
  monthZeroBased: number,
  rows: DatabaseRow[],
  dateField?: string | null,
): CalendarDay[] {
  const daysInMonth = new Date(Date.UTC(year, monthZeroBased + 1, 0)).getUTCDate();
  const byDate = new Map<string, DatabaseRow[]>();
  for (const row of rows) {
    const range = extractDateRange(row, dateField);
    if (!range) continue;
    const list = byDate.get(range.start) ?? [];
    list.push(row);
    byDate.set(range.start, list);
  }
  const mm = String(monthZeroBased + 1).padStart(2, '0');
  const out: CalendarDay[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dd = String(d).padStart(2, '0');
    const iso = `${year}-${mm}-${dd}`;
    out.push({ iso, day: d, rows: byDate.get(iso) ?? [] });
  }
  return out;
}
