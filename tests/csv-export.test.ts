import { describe, expect, it } from 'vitest';
import { buildViewCsv } from '../src/renderer/components/database-shared';
import type { DatabaseColumn, DatabaseRowRecord } from '../src/shared/types';

// A→Z Letter D — Database export to CSV (help/export-your-content).
describe('buildViewCsv', () => {
  const columns = [
    { id: 'title', name: 'Name', type: 'text' },
    { id: 'status', name: 'Status', type: 'status' },
    { id: 'score', name: 'Score', type: 'number' },
  ] as DatabaseColumn[];
  const row = (cells: Record<string, unknown>, id: string): DatabaseRowRecord =>
    ({ id, databaseId: 'db', pageId: null, cells, cover: null, icon: null, position: 0, revision: 1, createdAt: 0, updatedAt: 0 }) as DatabaseRowRecord;

  it('writes a header row and one line per row', () => {
    const csv = buildViewCsv(columns, [
      row({ title: 'Alpha', status: 'Todo', score: 1 }, 'r1'),
      row({ title: 'Beta', status: 'Done', score: 2 }, 'r2'),
    ]);
    expect(csv.split('\n')).toEqual([
      'Name,Status,Score',
      'Alpha,Todo,1',
      'Beta,Done,2',
    ]);
  });

  it('quotes commas, quotes, and newlines (RFC-style escaping)', () => {
    const csv = buildViewCsv(columns, [
      row({ title: 'He said "hi", twice', status: 'Todo', score: null }, 'r1'),
      row({ title: 'Line1\nLine2', status: '', score: '' }, 'r2'),
    ]);
    expect(csv.split('\n')[1]).toBe('"He said ""hi"", twice",Todo,');
    expect(csv).toContain('"Line1\nLine2",,');
  });

  it('renders empty cells for missing values', () => {
    const csv = buildViewCsv(columns, [row({ title: 'Only' }, 'r1')]);
    expect(csv.split('\n')[1]).toBe('Only,,');
  });
});
