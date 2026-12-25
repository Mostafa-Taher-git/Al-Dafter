import { describe, expect, it } from 'vitest';
import type { DatabaseColumn } from '../src/shared/types.js';
import { csvRowToCells, looksLikeCsvHeader, parseCsvRows, resolveCsvMergePlan } from '../src/renderer/components/database/database-csv.js';

const COLUMNS: DatabaseColumn[] = [
  { id: 'title', name: 'Name', type: 'text' },
  { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
  { id: 'amount', name: 'Amount', type: 'number' },
  { id: 'tags', name: 'Tags', type: 'multiSelect', options: ['Urgent'] },
];

describe('database CSV merge helpers', () => {
  it('strips UTF-8 BOM and maps headers by name or id while skipping the header row', () => {
    const parsed = parseCsvRows('\uFEFFTitle,Status,Amount\r\nGamma,Done,7\r\nDelta,In progress,12.5\r\n');
    const plan = resolveCsvMergePlan(parsed, COLUMNS);
    expect(plan.dataRows).toHaveLength(2);
    expect(csvRowToCells(plan.dataRows[0]!, plan.columnByIndex)).toEqual({ title: 'Gamma', status: 'Done', amount: 7 });
    expect(csvRowToCells(plan.dataRows[1]!, plan.columnByIndex)).toEqual({ title: 'Delta', status: 'In progress', amount: 12.5 });
  });

  it('skips unrecognized Arabic/foreign header rows instead of importing them as data', () => {
    const parsed = parseCsvRows('الاسم,الوصف,فارغ\n"صف واحد, مع فاصلة",مرحبا,\n');
    expect(looksLikeCsvHeader(parsed[0]!)).toBe(true);
    const plan = resolveCsvMergePlan(parsed, COLUMNS);
    expect(plan.dataRows).toHaveLength(1);
    expect(csvRowToCells(plan.dataRows[0]!, plan.columnByIndex)).toEqual({
      title: 'صف واحد, مع فاصلة',
      status: 'مرحبا',
    });
  });

  it('preserves headerless single-row and numeric multi-row CSV inputs as data', () => {
    const single = parseCsvRows('Alpha,Done,42\n');
    expect(resolveCsvMergePlan(single, COLUMNS).dataRows).toHaveLength(1);

    const numeric = parseCsvRows('Alpha,123,456\nBeta,789,101\n');
    expect(looksLikeCsvHeader(numeric[0]!)).toBe(false);
    expect(resolveCsvMergePlan(numeric, COLUMNS).dataRows).toHaveLength(2);
  });
});
