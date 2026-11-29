import { describe, expect, it } from 'vitest';
import { aggregateRows, evaluateFilterGroup, groupDatabaseRows, normalizeFilterGroup, sortDatabaseRows } from '../src/shared/database-query.js';
import type { DatabaseColumn, DatabaseRowRecord } from '../src/shared/types.js';

const columns: DatabaseColumn[] = [
  { id: 'title', name: 'Name', type: 'text' },
  { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
  { id: 'score', name: 'Score', type: 'number' },
  { id: 'date', name: 'Date', type: 'date' },
];

const rows: DatabaseRowRecord[] = [
  { id: '1', databaseId: 'db', pageId: 'p1', cells: { title: 'Alpha', status: 'Todo', score: 2, date: '2026-11-01,2026-11-03' }, cover: null, icon: null, position: 0, revision: 1, createdAt: 1, updatedAt: 1 },
  { id: '2', databaseId: 'db', pageId: 'p2', cells: { title: 'Beta', status: 'Done', score: 8, date: '2026-11-04' }, cover: null, icon: null, position: 1, revision: 1, createdAt: 2, updatedAt: 2 },
  { id: '3', databaseId: 'db', pageId: 'p3', cells: { title: 'Gamma', status: 'Done', score: null, date: '' }, cover: null, icon: null, position: 2, revision: 1, createdAt: 3, updatedAt: 3 },
];

describe('database query engine', () => {
  it('evaluates nested AND/OR groups up to three levels', () => {
    const group = normalizeFilterGroup({
      mode: 'and',
      rules: [{ id: 'r1', columnId: 'status', operator: 'is', value: 'Done' }],
      groups: [{ mode: 'or', rules: [{ id: 'r2', columnId: 'score', operator: 'greaterThan', value: '5' }, { id: 'r3', columnId: 'title', operator: 'contains', value: 'Gamma' }], groups: [] }],
    });
    expect(evaluateFilterGroup(rows, columns, group).map((row) => row.id)).toEqual(['2', '3']);
  });

  it('applies ordered multi-sort and generic grouping', () => {
    const sorted = sortDatabaseRows(rows, columns, [
      { id: 's1', columnId: 'status', direction: 'asc' },
      { id: 's2', columnId: 'score', direction: 'desc' },
    ]);
    expect(sorted.map((row) => row.id)).toEqual(['1', '2', '3']);
    expect(groupDatabaseRows(rows, columns[1], ['Done', 'Todo']).map((group) => group.key)).toEqual(['Done', 'Todo']);
  });

  it('calculates typed aggregations over filtered rows', () => {
    expect(aggregateRows(rows, columns[2], 'sum')).toBe('10');
    expect(aggregateRows(rows, columns[2], 'average')).toBe('5');
    expect(aggregateRows(rows, columns[2], 'countEmpty')).toBe('1');
    expect(aggregateRows(rows, columns[2], 'percentNotEmpty')).toBe('67%');
    expect(aggregateRows(rows, columns[3], 'dateRange')).toBe('3 days');
  });
});
