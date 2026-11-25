import { describe, expect, it } from 'vitest';
import type { DatabaseRow } from './types';
import { buildCalendarMonth, formatCellValue, groupRowsByField } from './views';

function row(id: string, title: string, typeName: string, props: Record<string, unknown>): DatabaseRow {
  return {
    object: {
      id,
      typeName,
      title,
      content: '',
      createdAt: Date.UTC(2026, 10, 1),
      updatedAt: Date.UTC(2026, 10, 2),
      archivedAt: null,
      deletedAt: null,
    },
    tags: [],
    properties: props,
    rollups: {},
    formulas: {},
  };
}

describe('database view helpers', () => {
  it('groups rows by select property and falls back to Uncategorized', () => {
    const rows = [
      row('1', 'A', 'task', { status: 'todo' }),
      row('2', 'B', 'task', { status: 'done' }),
      row('3', 'C', 'task', {}),
    ];
    const groups = groupRowsByField(rows, 'status');
    expect(groups.map((g) => g.label)).toEqual(['todo', 'done', 'Uncategorized']);
    expect(groups[0].rows).toHaveLength(1);
  });

  it('places rows into calendar month days by date property', () => {
    const rows = [
      row('1', 'Launch', 'project', { due: '2026-11-15' }),
      row('2', 'Review', 'task', { due: '2026-11-15' }),
    ];
    const days = buildCalendarMonth(2026, 10, rows, 'due');
    expect(days).toHaveLength(30);
    expect(days[14].iso).toBe('2026-11-15');
    expect(days[14].rows.map((r) => r.object.title)).toEqual(['Launch', 'Review']);
  });

  it('formats date ranges and booleans cleanly', () => {
    expect(formatCellValue({ start: '2026-11-01', end: '2026-11-05' })).toBe(
      '2026-11-01 → 2026-11-05',
    );
    expect(formatCellValue(true)).toBe('Yes');
    expect(formatCellValue(null)).toBe('—');
  });
});
