import { describe, expect, it } from 'vitest';
import {
  descendantIds, formatDateKey, normalizeDependencyEdges, normalizeDependencySettings,
  normalizeSubitemLinks, normalizeSubitemSettings, parseDateKey, planDependencyShift,
  pruneSubitemState, shiftDateString, subitemDisplayFor, transformSubitemRows,
} from '../src/renderer/components/subitems';
import type { DatabaseRowRecord } from '../src/shared/types';

const row = (id: string, position: number, title: string): DatabaseRowRecord => ({
  id, databaseId: 'db', pageId: null, cells: { title }, cover: null, icon: null,
  position, revision: 1, createdAt: 1, updatedAt: 1,
});

describe('sub-item settings normalization', () => {
  it('defaults to disabled with per-view display fallbacks', () => {
    const settings = normalizeSubitemSettings(undefined);
    expect(settings.enabled).toBe(false);
    expect(subitemDisplayFor(settings, 'table')).toBe('nested');
    expect(subitemDisplayFor(settings, 'board')).toBe('card');
    expect(subitemDisplayFor(settings, 'timeline')).toBe('nested');
  });

  it('keeps only known display/filter/shift values', () => {
    const settings = normalizeSubitemSettings({ enabled: true, display: { table: 'flattened', board: 'nope' }, filterMode: 'subitems', nestOn: 'parent', showNestingToggle: true });
    expect(settings.enabled).toBe(true);
    expect(subitemDisplayFor(settings, 'table')).toBe('flattened');
    expect(subitemDisplayFor(settings, 'board')).toBe('card');
    expect(settings.filterMode).toBe('subitems');
    expect(settings.nestOn).toBe('parent');
    expect(settings.showNestingToggle).toBe(true);

    const deps = normalizeDependencySettings({ enabled: true, shiftMode: 'maintain', avoidWeekends: true });
    expect(deps).toEqual({ enabled: true, shiftMode: 'maintain', avoidWeekends: true });
    expect(normalizeDependencySettings({ shiftMode: 'bogus' }).shiftMode).toBe('overlap');
  });

  it('drops self-links, duplicates and malformed dependency edges', () => {
    expect(normalizeSubitemLinks({ a: 'b', b: 'b', c: '' })).toEqual({ a: 'b' });
    const edges = normalizeDependencyEdges([
      { blocker: 'x', blocked: 'y' }, { blocker: 'x', blocked: 'y' },
      { blocker: 'z', blocked: 'z' }, { blocker: 1, blocked: 'y' }, 'nope',
    ]);
    expect(edges).toEqual([{ blocker: 'x', blocked: 'y' }]);
  });
});

describe('transformSubitemRows', () => {
  const rows = [row('p1', 0, 'Parent'), row('c1', 1, 'Child'), row('p2', 2, 'Other'), row('c2', 3, 'Child 2')];
  const links = { c1: 'p1', c2: 'p1' };
  const enabled = normalizeSubitemSettings({ enabled: true });
  const off = normalizeSubitemSettings({});

  it('orders children after their parents with depth metadata', () => {
    const { rows: ordered, meta } = transformSubitemRows(rows, links, enabled, 'table', { filtersActive: false, collapsed: new Set() });
    expect(ordered.map((item) => item.id)).toEqual(['p1', 'c1', 'c2', 'p2']);
    expect(meta.get('c1')).toMatchObject({ depth: 1, parentId: 'p1', childIds: [] });
    expect(meta.get('p1')).toMatchObject({ depth: 0, parentId: null, childIds: ['c1', 'c2'], hasChildren: true });
    expect(meta.get('p2')).toMatchObject({ depth: 0, parentId: null });
  });

  it('hides descendants of collapsed parents', () => {
    const { rows: ordered } = transformSubitemRows(rows, links, enabled, 'table', { filtersActive: false, collapsed: new Set(['p1']) });
    expect(ordered.map((item) => item.id)).toEqual(['p1', 'p2']);
  });

  it('applies Parents only and Sub-items only filter options', () => {
    const parents = transformSubitemRows(rows, links, enabled, 'table', { filtersActive: true, collapsed: new Set() });
    expect(parents.rows.map((item) => item.id)).toEqual(['p1', 'p2']);
    expect(parents.meta.get('p1')?.childIds).toEqual(['c1', 'c2']);

    // Sub-items only: every visible row is a sub-item; parents are outside the
    // set, so rows stay in position order at depth 0.
    const only = transformSubitemRows(rows, { ...links, ...{ p2: 'p1' } }, normalizeSubitemSettings({ enabled: true, filterMode: 'subitems' }), 'table', { filtersActive: true, collapsed: new Set() });
    expect(only.rows.map((item) => item.id)).toEqual(['c1', 'p2', 'c2']);
    expect(only.meta.get('c1')).toMatchObject({ depth: 0, parentId: null });
  });

  it('keeps card displays off the main list (children render on the parent card)', () => {
    const { rows: ordered } = transformSubitemRows(rows, links, enabled, 'board', { filtersActive: false, collapsed: new Set() });
    expect(ordered.map((item) => item.id)).toEqual(['p1', 'p2']);
  });

  it('leaves the list untouched when sub-items are disabled', () => {
    const { rows: ordered, meta } = transformSubitemRows(rows, links, off, 'table', { filtersActive: true, collapsed: new Set() });
    expect(ordered.map((item) => item.id)).toEqual(['p1', 'c1', 'p2', 'c2']);
    expect(meta.get('c1')?.depth).toBe(0);
  });
});

describe('delete cascade + dependency shifts', () => {
  it('collects descendants and prunes links/edges for removed rows', () => {
    const links = { c1: 'p1', gc1: 'c1', c2: 'p2' };
    expect(descendantIds(links, 'p1').sort()).toEqual(['c1', 'gc1']);
    const pruned = pruneSubitemState(links, [{ blocker: 'p1', blocked: 'p2' }, { blocker: 'c2', blocked: 'p1' }], new Set(['p1', 'c1', 'gc1']));
    expect(pruned.links).toEqual({ c2: 'p2' });
    expect(pruned.edges).toEqual([{ blocker: 'c2', blocked: 'p1' }].filter((edge) => false)); // both edges touch p1 → removed
    expect(pruned.edges).toEqual([]);
  });

  it('parses and formats date keys', () => {
    expect(parseDateKey('2026-12-05')).toBe(Math.floor(Date.UTC(2026, 11, 5) / 86_400_000));
    expect(parseDateKey('2026-12-05T14:30:00.000Z')).toBe(Math.floor(Date.UTC(2026, 11, 5) / 86_400_000));
    expect(parseDateKey('not a date')).toBeNull();
    expect(formatDateKey(Math.floor(Date.UTC(2026, 11, 5) / 86_400_000))).toBe('2026-12-05');
    expect(shiftDateString('2026-12-05', 3, false)).toBe('2026-12-08');
  });

  it('rolls shifted dates off weekends when avoid weekends is on', () => {
    // 2026-12-05 is a Saturday; +0 with guard → Monday 2026-12-07.
    expect(shiftDateString('2026-12-05', 0, true)).toBe('2026-12-07');
    // 2026-12-06 is a Sunday → Monday 2026-12-07.
    expect(shiftDateString('2026-12-06', 0, true)).toBe('2026-12-07');
    // Weekday unchanged by the guard.
    expect(shiftDateString('2026-12-04', 0, true)).toBe('2026-12-04');
  });

  it('implements the three Notion date-shifting modes', () => {
    // maintain: blocker +7 → dependent +7.
    expect(planDependencyShift('maintain', '2026-12-01', '2026-12-08', '2026-12-03', false)).toBe('2026-12-10');
    // overlap: dependent starts before the blocker's new date → moves to it.
    expect(planDependencyShift('overlap', '2026-12-01', '2026-12-08', '2026-12-03', false)).toBe('2026-12-08');
    // overlap: dependent already after the new blocker date → no shift.
    expect(planDependencyShift('overlap', '2026-12-08', '2026-12-01', '2026-12-10', false)).toBeNull();
    // never: no shift even when dates change.
    expect(planDependencyShift('never', '2026-12-01', '2026-12-08', '2026-12-03', false)).toBeNull();
    // Same date → nothing changes.
    expect(planDependencyShift('maintain', '2026-12-01', '2026-12-01', '2026-12-03', false)).toBeNull();
    // Unparseable inputs are ignored.
    expect(planDependencyShift('maintain', '', '2026-12-08', '2026-12-03', false)).toBeNull();
    // avoidWeekends: maintain shift lands on Saturday → next Monday.
    expect(planDependencyShift('maintain', '2026-12-01', '2026-12-04', '2026-12-05', true)).toBe('2026-12-08');
  });
});
