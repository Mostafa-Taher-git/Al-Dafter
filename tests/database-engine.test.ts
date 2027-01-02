import { describe, expect, test } from 'vitest';
import type { DatabaseColumn, DatabaseRowRecord } from '../src/shared/types.js';
import {
  BOARD_ALL_COLUMN, appendGroupOption, applyBoardGroupOptions, applyCardOrder, arrayMove, boardColumnDroppableId, boardColumnLabel, boardRowsByColumn,
  buildBoardColumns, cellGroupKey, columnKeyForCard, computeCrossColumnDrop, groupAssignmentFor,
  isBoardColumnDroppableId, normalizeBoardColor, normalizeColumnColors, normalizeGroupSort, normalizeHiddenGroups, parseBoardColumnDroppableId,
  reorderCardIds, reorderColumnIds, reorderDatabaseColumns, resolveColumnColor, splitHiddenBoardColumns,
} from '../src/renderer/components/database/database-dnd.js';

function row(id: string, cells: Record<string, string | number | boolean | null>, revision = 1): DatabaseRowRecord {
  return {
    id, databaseId: 'db', pageId: `page-${id}`, cells, cover: null, icon: null,
    position: 0, revision, createdAt: 0, updatedAt: 0,
  };
}

const statusColumn: DatabaseColumn = { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Doing', 'Done'] };

describe('board grouping truth', () => {
  test('ungrouped boards keep one Items column with every row', () => {
    const rows = [row('a', {}), row('b', {})];
    expect(buildBoardColumns(rows, undefined)).toEqual([
      { key: BOARD_ALL_COLUMN, label: 'Items', rowIds: ['a', 'b'], count: 2 },
    ]);
  });

  test('columns derive from real options plus present values, never fake columns', () => {
    const rows = [
      row('a', { status: 'Todo' }),
      row('b', { status: 'Doing' }),
      row('c', { status: 'Todo' }),
      row('d', { status: 'Archived' }),
    ];
    const columns = buildBoardColumns(rows, statusColumn);
    expect(columns.map((column) => column.key)).toEqual(['Todo', 'Doing', 'Done', 'Archived']);
    expect(columns.map((column) => column.count)).toEqual([2, 1, 0, 1]);
    expect(columns.map((column) => column.key)).not.toContain('Not started');
    expect(columns.map((column) => column.key)).not.toContain('In progress');
  });

  test('every row belongs to exactly one column (zero duplication)', () => {
    const rows = [
      row('a', { status: 'Todo' }), row('b', { status: 'Done' }), row('c', {}), row('d', { status: 'Todo' }),
    ];
    const columns = buildBoardColumns(rows, statusColumn);
    const ids = columns.flatMap((column) => column.rowIds);
    expect(ids.slice().sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(columns.find((column) => column.key === '')?.rowIds).toEqual(['c']);
  });

  test('the empty bucket only appears when relevant', () => {
    const withoutEmpty = buildBoardColumns([row('a', { status: 'Todo' })], statusColumn);
    expect(withoutEmpty.map((column) => column.key)).toEqual(['Todo', 'Doing', 'Done']);

    const withEmptyOption = buildBoardColumns([row('a', { status: 'Todo' })], { ...statusColumn, options: [...statusColumn.options!, ''] });
    expect(withEmptyOption.map((column) => column.key)).toEqual(['Todo', 'Doing', 'Done', '']);

    const withEmptyRow = buildBoardColumns([row('a', {})], statusColumn);
    expect(withEmptyRow.find((column) => column.key === '')).toMatchObject({ key: '', label: 'No Status', count: 1 });
  });

  test('an unconfigured property with no rows keeps one empty column', () => {
    expect(buildBoardColumns([], { id: 'tag', name: 'Tag', type: 'select' })).toEqual([
      { key: '', label: 'No Tag', rowIds: [], count: 0 },
    ]);
  });

  test('boardRowsByColumn resolves rows in column order', () => {
    const rows = [row('a', { status: 'Todo' }), row('b', { status: 'Done' }), row('c', { status: 'Todo' })];
    const grouped = boardRowsByColumn(rows, statusColumn);
    expect(grouped.get('Todo')?.map((item) => item.id)).toEqual(['a', 'c']);
    expect(grouped.get('Doing')).toEqual([]);
    expect(grouped.get('Done')?.map((item) => item.id)).toEqual(['b']);
  });

  test('labels are human readable and never invent a value', () => {
    expect(boardColumnLabel('', statusColumn)).toBe('No Status');
    expect(boardColumnLabel(BOARD_ALL_COLUMN, undefined)).toBe('Items');
    expect(boardColumnLabel('Todo', statusColumn)).toBe('Todo');
  });

  test('cellGroupKey treats null and undefined as empty', () => {
    expect(cellGroupKey(row('a', { status: null }), 'status')).toBe('');
    expect(cellGroupKey(row('a', {}), 'status')).toBe('');
    expect(cellGroupKey(row('a', { status: 'Done' }), 'status')).toBe('Done');
  });
});

describe('cross-column drop payload', () => {
  test('writes the target column value into the grouping property', () => {
    const source = row('a', { status: 'Todo' }, 7);
    expect(computeCrossColumnDrop(source, 'status', 'Done')).toEqual({
      rowId: 'a', columnId: 'status', value: 'Done', expectedRevision: 7,
    });
  });

  test('returns null when the card already belongs to the target column', () => {
    expect(computeCrossColumnDrop(row('a', { status: 'Done' }), 'status', 'Done')).toBeNull();
  });

  test('clearing a property is a valid drop payload', () => {
    expect(computeCrossColumnDrop(row('a', { status: 'Done' }), 'status', '')).toMatchObject({ value: '' });
  });

  test('new rows created from a column receive the real property value', () => {
    expect(groupAssignmentFor(statusColumn, 'Doing')).toEqual(['Doing', { status: 'Doing' }]);
    expect(groupAssignmentFor({ ...statusColumn, id: 'priority' }, 'High')).toEqual([undefined, { priority: 'High' }]);
    expect(groupAssignmentFor(undefined, 'Anything')).toEqual([undefined, undefined]);
  });
});

describe('card ordering', () => {
  test('arrayMove is immutable and bounds-safe', () => {
    const source = ['a', 'b', 'c'];
    expect(arrayMove(source, 2, 0)).toEqual(['c', 'a', 'b']);
    expect(source).toEqual(['a', 'b', 'c']);
    expect(arrayMove(source, -1, 0)).toEqual(['a', 'b', 'c']);
    expect(arrayMove(source, 0, 9)).toEqual(['a', 'b', 'c']);
  });

  test('reorderCardIds moves the active card onto the over index', () => {
    expect(reorderCardIds(['a', 'b', 'c', 'd'], 'd', 'a')).toEqual(['d', 'a', 'b', 'c']);
    expect(reorderCardIds(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
    expect(reorderCardIds(['a', 'b'], 'missing', 'a')).toEqual(['a', 'b']);
  });

  test('applyCardOrder respects persisted order and keeps new rows', () => {
    const rows = [row('a', {}), row('b', {}), row('c', {}), row('new', {})];
    expect(applyCardOrder(rows, ['c', 'a', 'b']).map((item) => item.id)).toEqual(['c', 'a', 'b', 'new']);
    expect(applyCardOrder(rows, []).map((item) => item.id)).toEqual(['a', 'b', 'c', 'new']);
    // Unknown ids in the stored order are ignored, not rendered.
    expect(applyCardOrder(rows, ['gone', 'b']).map((item) => item.id)).toEqual(['b', 'a', 'c', 'new']);
  });

  test('columnKeyForCard resolves the owning column', () => {
    const columnRowIds = new Map([['Todo', ['a', 'b']], ['Done', ['c']]]);
    expect(columnKeyForCard('b', columnRowIds)).toBe('Todo');
    expect(columnKeyForCard('c', columnRowIds)).toBe('Done');
    expect(columnKeyForCard('missing', columnRowIds)).toBeNull();
  });
});

describe('table column ordering', () => {
  const columns: DatabaseColumn[] = [
    { id: 'title', name: 'Name', type: 'text' },
    { id: 'status', name: 'Status', type: 'status', options: ['Todo'] },
    { id: 'score', name: 'Score', type: 'number' },
  ];

  test('reorderColumnIds moves headers horizontally', () => {
    expect(reorderColumnIds(['title', 'status', 'score'], 'score', 'title')).toEqual(['score', 'title', 'status']);
    expect(reorderColumnIds(['title', 'status'], 'title', 'missing')).toEqual(['title', 'status']);
  });

  test('reorderDatabaseColumns returns real column objects in the new order', () => {
    const next = reorderDatabaseColumns(columns, 'status', 'title');
    expect(next.map((column) => column.id)).toEqual(['status', 'title', 'score']);
    expect(next[1]).toBe(columns[0]);
  });
});

describe('dnd id helpers', () => {
  test('board column droppable ids round-trip', () => {
    expect(boardColumnDroppableId('Todo')).toBe('col:Todo');
    expect(parseBoardColumnDroppableId('col:Todo')).toBe('Todo');
    expect(parseBoardColumnDroppableId('row-123')).toBeNull();
    expect(isBoardColumnDroppableId('col:')).toBe(true);
    expect(isBoardColumnDroppableId('row-123')).toBe(false);
  });
});

describe('board colors, hidden groups and new group options', () => {
  test('normalizes the 10 Notion colors and drops defaults/invalid values', () => {
    expect(normalizeBoardColor('blue')).toBe('blue');
    expect(normalizeBoardColor('neon')).toBe('default');
    expect(normalizeBoardColor(undefined)).toBe('default');
    expect(normalizeColumnColors({ Todo: 'brown', Done: 'purple', Bad: 'neon', Empty: 'default' })).toEqual({ Todo: 'brown', Done: 'purple' });
    expect(normalizeColumnColors(null)).toEqual({});
    expect(normalizeColumnColors(['brown'])).toEqual({});
  });

  test('resolves per-column color and honors the Color columns toggle', () => {
    const colors = normalizeColumnColors({ Todo: 'brown' });
    expect(resolveColumnColor(colors, 'Todo')).toBe('brown');
    expect(resolveColumnColor(colors, 'Done')).toBe('default');
    expect(resolveColumnColor(colors, 'Todo', false)).toBe('default');
    expect(resolveColumnColor(colors, '')).toBe('default');
  });

  test('hidden groups de-duplicate and split columns without losing order', () => {
    const rows = [row('a', { status: 'Todo' }), row('b', { status: 'Done' })];
    const columns = buildBoardColumns(rows, statusColumn);
    expect(normalizeHiddenGroups(['Done', 'Done', 3, 'Todo'])).toEqual(['Done', 'Todo']);
    expect(normalizeHiddenGroups('Done')).toEqual([]);
    const split = splitHiddenBoardColumns(columns, ['Done']);
    expect(split.visible.map((column) => column.key)).toEqual(['Todo', 'Doing']);
    expect(split.hidden.map((column) => column.key)).toEqual(['Done']);
  });

  test('+ New group appends the option once and preserves existing order', () => {
    const columns: DatabaseColumn[] = [{ id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] }];
    expect(appendGroupOption(columns, 'status', 'Doing')[0]!.options).toEqual(['Todo', 'Done', 'Doing']);
    expect(appendGroupOption(columns, 'status', 'Todo')[0]!.options).toEqual(['Todo', 'Done']);
    expect(appendGroupOption(columns, 'status', '   ')[0]!.options).toEqual(['Todo', 'Done']);
    expect(appendGroupOption(columns, 'missing', 'X')).toBe(columns);
    // Persisted view config round-trips the new option order.
    expect(normalizeColumnColors({ Doing: 'green' })).toEqual({ Doing: 'green' });
  });

  test('group sort and hideEmptyGroups transform board columns cleanly', () => {
    const rows = [row('a', { status: 'Todo' }), row('b', { status: 'Done' })];
    const columns = buildBoardColumns(rows, statusColumn); // Todo(1), Doing(0), Done(1)
    expect(normalizeGroupSort('asc')).toBe('asc');
    expect(normalizeGroupSort('desc')).toBe('desc');
    expect(normalizeGroupSort('unknown')).toBe('manual');

    expect(applyBoardGroupOptions(columns, { sort: 'asc' }).map((c) => c.key)).toEqual(['Doing', 'Done', 'Todo']);
    expect(applyBoardGroupOptions(columns, { sort: 'desc' }).map((c) => c.key)).toEqual(['Todo', 'Done', 'Doing']);
    expect(applyBoardGroupOptions(columns, { hideEmpty: true }).map((c) => c.key)).toEqual(['Todo', 'Done']);
    expect(applyBoardGroupOptions(columns, { sort: 'asc', hideEmpty: true }).map((c) => c.key)).toEqual(['Done', 'Todo']);
  });
});
