import { describe, expect, it } from 'vitest';
import {
  EMPTY_GROUP_KEY, aggregateRows, evaluateFilterGroup, filterGroupFromRules,
  groupDatabaseRows, isEmptyCell, normalizeFilterGroup, sortDatabaseRows,
} from '../src/shared/database-query.js';
import type { DatabaseColumn, DatabaseDetail, DatabaseRowRecord } from '../src/shared/types.js';
import { normalizeViews } from '../src/renderer/components/database-shared.js';

const columns: DatabaseColumn[] = [
  { id: 'title', name: 'Name', type: 'text' },
  { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
  { id: 'score', name: 'Score', type: 'number' },
  { id: 'date', name: 'Date', type: 'date' },
  { id: 'done', name: 'Done', type: 'checkbox' },
];

const makeRow = (id: string, cells: DatabaseRowRecord['cells'], position = 0): DatabaseRowRecord => ({
  id,
  databaseId: 'db',
  pageId: `p-${id}`,
  cells,
  cover: null,
  icon: null,
  position,
  revision: 1,
  createdAt: position + 1,
  updatedAt: position + 1,
});

const rows: DatabaseRowRecord[] = [
  makeRow('1', { title: 'Alpha', status: 'Todo', score: 2, date: '2026-11-01,2026-11-03', done: false }, 0),
  makeRow('2', { title: 'Beta', status: 'Done', score: 8, date: '2026-11-04', done: true }, 1),
  makeRow('3', { title: 'Gamma', status: 'Done', score: null, date: '', done: null }, 2),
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

  it('excludes null, blank, and non-numeric cells from numeric ordering filters while preserving 0', () => {
    const numRows = [
      makeRow('neg', { score: -5 }),
      makeRow('zero', { score: 0 }),
      makeRow('zeroStr', { score: '0' }),
      makeRow('pos', { score: 10 }),
      makeRow('nullVal', { score: null }),
      makeRow('undefVal', {}),
      makeRow('blankVal', { score: '' }),
      makeRow('wsVal', { score: '   ' }),
      makeRow('badStr', { score: 'abc' }),
      makeRow('boolVal', { score: false }),
    ];
    const filter = (operator: 'greaterThan' | 'lessThan' | 'greaterOrEqual' | 'lessOrEqual', value: string) =>
      evaluateFilterGroup(numRows, columns, filterGroupFromRules([{ id: 'r', columnId: 'score', operator, value }]))
        .map((row) => row.id);

    expect(filter('greaterThan', '-1')).toEqual(['zero', 'zeroStr', 'pos']);
    expect(filter('lessThan', '1')).toEqual(['neg', 'zero', 'zeroStr']);
    expect(filter('greaterOrEqual', '0')).toEqual(['zero', 'zeroStr', 'pos']);
    expect(filter('lessOrEqual', '0')).toEqual(['neg', 'zero', 'zeroStr']);
    expect(filter('greaterOrEqual', 'not-a-number')).toEqual([]);
  });

  it('excludes null, blank, and invalid dates from date ordering filters while keeping isEmpty working', () => {
    const dateRows = [
      makeRow('early', { date: '2026-01-01' }),
      makeRow('exact', { date: '2026-06-15' }),
      makeRow('late', { date: '2026-12-31' }),
      makeRow('nullDate', { date: null }),
      makeRow('emptyDate', { date: '' }),
      makeRow('wsDate', { date: '   ' }),
      makeRow('invalidDate', { date: 'not-a-date' }),
    ];
    const filter = (operator: 'before' | 'after' | 'onOrBefore' | 'onOrAfter' | 'isEmpty', value: string) =>
      evaluateFilterGroup(dateRows, columns, filterGroupFromRules([{ id: 'r', columnId: 'date', operator, value }]))
        .map((row) => row.id);

    expect(filter('before', '2026-06-15')).toEqual(['early']);
    expect(filter('after', '2026-06-15')).toEqual(['late']);
    expect(filter('onOrBefore', '2026-06-15')).toEqual(['early', 'exact']);
    expect(filter('onOrAfter', '2026-06-15')).toEqual(['exact', 'late']);
    expect(filter('onOrBefore', 'invalid-target')).toEqual([]);
    expect(filter('isEmpty', '')).toEqual(['nullDate', 'emptyDate', 'wsDate']);
  });

  it('keeps checkbox is and isNot filters as strict complements for true, false, null, and undefined', () => {
    const checkRows = [
      makeRow('checked', { done: true }),
      makeRow('unchecked', { done: false }),
      makeRow('nullCheck', { done: null }),
      makeRow('missingCheck', {}),
    ];
    const run = (operator: 'is' | 'isNot', value: string) =>
      evaluateFilterGroup(checkRows, columns, filterGroupFromRules([{ id: 'r', columnId: 'done', operator, value }]))
        .map((row) => row.id);

    expect(run('is', 'true')).toEqual(['checked']);
    expect(run('isNot', 'true')).toEqual(['unchecked', 'nullCheck', 'missingCheck']);
    expect(run('is', 'false')).toEqual(['unchecked', 'nullCheck', 'missingCheck']);
    expect(run('isNot', 'false')).toEqual(['checked']);
  });

  it('does not collide literal empty sentinel values with missing values in groupDatabaseRows', () => {
    const groupRows = [
      makeRow('litSentinel', { status: '__empty__' }),
      makeRow('litEmpty', { status: 'empty' }),
      makeRow('nullRow', { status: null }),
      makeRow('wsRow', { status: '   ' }),
    ];
    const grouped = groupDatabaseRows(groupRows, columns[1]);
    expect(grouped).toHaveLength(3);
    const sentinelGroup = grouped.find((group) => group.label === '__empty__');
    const emptyWordGroup = grouped.find((group) => group.label === 'empty');
    const noValueGroup = grouped.find((group) => group.label === 'No value');
    expect(sentinelGroup?.rows.map((r) => r.id)).toEqual(['litSentinel']);
    expect(emptyWordGroup?.rows.map((r) => r.id)).toEqual(['litEmpty']);
    expect(noValueGroup?.key).toBe(EMPTY_GROUP_KEY);
    expect(noValueGroup?.rows.map((r) => r.id)).toEqual(['nullRow', 'wsRow']);
  });

  it('treats whitespace-only strings consistently as empty across filter, sort, and aggregations while keeping 0 and false non-empty', () => {
    expect(isEmptyCell(null)).toBe(true);
    expect(isEmptyCell(undefined)).toBe(true);
    expect(isEmptyCell('')).toBe(true);
    expect(isEmptyCell('   \t\n ')).toBe(true);
    expect(isEmptyCell(0)).toBe(false);
    expect(isEmptyCell(false)).toBe(false);

    const textRows = [
      makeRow('ws', { title: '   ' }),
      makeRow('b', { title: 'Beta' }),
      makeRow('a', { title: 'Alpha' }),
      makeRow('empty', { title: '' }),
    ];
    expect(evaluateFilterGroup(textRows, columns, filterGroupFromRules([{ id: 'r', columnId: 'title', operator: 'isEmpty', value: '' }])).map((r) => r.id)).toEqual(['ws', 'empty']);
    expect(aggregateRows(textRows, columns[0], 'countEmpty')).toBe('2');
    expect(aggregateRows(textRows, columns[0], 'countNotEmpty')).toBe('2');
    expect(aggregateRows(textRows, columns[0], 'countValues')).toBe('2');
    expect(aggregateRows(textRows, columns[0], 'percentEmpty')).toBe('50%');

    const sortedAsc = sortDatabaseRows(textRows, columns, [{ id: 's', columnId: 'title', direction: 'asc' }]);
    const sortedDesc = sortDatabaseRows(textRows, columns, [{ id: 's', columnId: 'title', direction: 'desc' }]);
    expect(sortedAsc.slice(0, 2).map((r) => r.id)).toEqual(['a', 'b']);
    expect(sortedDesc.slice(0, 2).map((r) => r.id)).toEqual(['b', 'a']);
  });

  it('formats singular and plural dateRange aggregations cleanly', () => {
    const singleDate = [makeRow('d1', { date: '2026-11-01' })];
    const oneDaySpan = [makeRow('d1', { date: '2026-11-01' }), makeRow('d2', { date: '2026-11-02' })];
    const multiDaySpan = [makeRow('d1', { date: '2026-11-01' }), makeRow('d2', { date: '2026-11-05' })];
    const noDates = [makeRow('d1', { date: '' }), makeRow('d2', { date: '   ' })];

    expect(aggregateRows(singleDate, columns[3], 'dateRange')).toBe('1 day');
    expect(aggregateRows(oneDaySpan, columns[3], 'dateRange')).toBe('1 day');
    expect(aggregateRows(multiDaySpan, columns[3], 'dateRange')).toBe('4 days');
    expect(aggregateRows(noDates, columns[3], 'dateRange')).toBe('—');
  });

  it('handles 200,000-row numeric and date aggregations without call-stack overflow', () => {
    const total = 200_000;
    const hugeRows: DatabaseRowRecord[] = new Array(total);
    for (let i = 0; i < total; i += 1) {
      hugeRows[i] = makeRow(
        String(i),
        { score: i === 0 ? -42 : i === total - 1 ? 999_999 : i % 100, date: i === 0 ? '2026-01-01' : '2026-01-11' },
        i,
      );
    }
    expect(aggregateRows(hugeRows, columns[2], 'min')).toBe('-42');
    expect(aggregateRows(hugeRows, columns[2], 'max')).toBe('999999');
    expect(aggregateRows(hugeRows, columns[2], 'range')).toBe('1000041');
    expect(aggregateRows(hugeRows, columns[3], 'dateRange')).toBe('10 days');
    expect(aggregateRows(hugeRows, columns[3], 'earliest')).not.toBe('—');
    expect(aggregateRows(hugeRows, columns[3], 'latest')).not.toBe('—');
  });

  it('preserves top-level filterGroup, filters, and sorts in normalizeViews when views[] is absent', () => {
    const baseDb = (viewConfig: Record<string, unknown>): DatabaseDetail => ({
      id: 'db-1',
      name: 'Tasks',
      description: '',
      icon: null,
      pageId: null,
      viewType: 'table',
      viewConfig,
      schema: columns,
      rows,
      revision: 1,
      createdAt: 1,
      updatedAt: 1,
    });

    const fromGroup = normalizeViews(baseDb({
      filterGroup: {
        id: 'root',
        mode: 'and',
        rules: [{ id: 'f1', columnId: 'status', operator: 'is', value: 'Done' }],
        groups: [],
      },
      sorts: [{ id: 's1', columnId: 'score', direction: 'desc' }],
    }));
    expect(fromGroup).toHaveLength(1);
    expect(fromGroup[0]?.filterGroup?.rules).toHaveLength(1);
    expect(fromGroup[0]?.filterGroup?.rules[0]?.value).toBe('Done');
    expect(fromGroup[0]?.filters).toHaveLength(1);
    expect(fromGroup[0]?.sorts).toEqual([{ id: 's1', columnId: 'score', direction: 'desc' }]);
    expect(fromGroup[0]?.config.filterGroup).toBeUndefined();
    expect(fromGroup[0]?.config.sorts).toBeUndefined();

    const fromLegacyFilters = normalizeViews(baseDb({
      filters: [{ id: 'f2', columnId: 'title', operator: 'contains', value: 'Beta' }],
    }));
    expect(fromLegacyFilters[0]?.filters).toHaveLength(1);
    expect(fromLegacyFilters[0]?.filterGroup?.rules[0]?.value).toBe('Beta');
  });
});
