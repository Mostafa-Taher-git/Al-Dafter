import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  computeProgressPercent,
  formatPropertyDate,
  formatPropertyNumber,
  normalizeNumberFormat,
  resolveOptionToneClass,
  sortColumnOptions,
} from '../src/shared/property-format.js';
import { aggregateRows } from '../src/shared/database-query.js';
import { Vault } from '../src/shared/data/vault.js';
import type { DatabaseColumn, DatabaseRowRecord } from '../src/shared/types.js';
import {
  createWorkbookEvaluator,
  formatEvaluatedCell,
  parseExTableData,
} from '../src/renderer/components/editor/ex-table-engine.js';

describe('Notion property formatting & helpers', () => {
  it('formats currencies with leading negative sign and commas like Notion', () => {
    expect(formatPropertyNumber(0, { format: 'usd' })).toBe('$0.00');
    expect(formatPropertyNumber(-1_000_000, { format: 'usd' })).toBe('-$1,000,000.00');
    expect(formatPropertyNumber(-3500, { format: 'usd' })).toBe('-$3,500.00');
    expect(formatPropertyNumber(30000, { format: 'usd' })).toBe('$30,000.00');
    expect(formatPropertyNumber(1234.5, { format: 'currency' })).toBe('$1,234.50');
    expect(formatPropertyNumber(250, { format: 'egp' })).toBe('EGP 250.00');
    expect(formatPropertyNumber(500, { format: 'sar', decimalPlaces: 0 })).toBe('SAR 500');
    expect(formatPropertyNumber(42.5, { format: 'percent' })).toBe('42.5%');
    expect(formatPropertyNumber(1234567.89, { format: 'numberWithCommas', decimalPlaces: 1 })).toBe('1,234,567.9');
    expect(normalizeNumberFormat('currency')).toBe('usd');
  });

  it('computes clamped progress percentages for Bar & Ring visualizations', () => {
    expect(computeProgressPercent(50, 100)).toBe(50);
    expect(computeProgressPercent(150, 100)).toBe(100);
    expect(computeProgressPercent(-20, 100)).toBe(0);
    expect(computeProgressPercent(25, 50)).toBe(50);
  });

  it('formats dates across Notion full, mdy, dmy, ymd formats', () => {
    expect(formatPropertyDate('2024-01-01', 'full')).toBe('January 1, 2024');
    expect(formatPropertyDate('2025-03-24', 'mdy')).toBe('03/24/2025');
    expect(formatPropertyDate('2025-03-24', 'dmy')).toBe('24/03/2025');
    expect(formatPropertyDate('2025-03-24', 'ymd')).toBe('2025/03/24');
    expect(formatPropertyDate('', 'full')).toBe('');
  });

  it('honors custom option colors and option sort orders', () => {
    expect(resolveOptionToneClass('Car', { Car: 'brown' })).toContain('status-tone-brown');
    expect(resolveOptionToneClass('fun', { fun: 'purple' })).toContain('status-tone-purple');
    expect(sortColumnOptions(['Money', 'Car', 'Food'], 'asc')).toEqual(['Car', 'Food', 'Money']);
    expect(sortColumnOptions(['Money', 'Car', 'Food'], 'desc')).toEqual(['Money', 'Food', 'Car']);
    expect(sortColumnOptions(['Money', 'Car', 'Food'], 'manual')).toEqual(['Money', 'Car', 'Food']);
  });

  it('formats numeric column aggregations with column currency/decimals', () => {
    const col: DatabaseColumn = { id: 'amount', name: 'Amount', type: 'number', format: 'usd' };
    const rows: DatabaseRowRecord[] = [
      { id: 'r1', databaseId: 'db', pageId: null, cells: { amount: -1_000_000 }, cover: null, icon: null, position: 0, revision: 1, createdAt: 1, updatedAt: 1 },
      { id: 'r2', databaseId: 'db', pageId: null, cells: { amount: 30_000 }, cover: null, icon: null, position: 1, revision: 1, createdAt: 1, updatedAt: 1 },
      { id: 'r3', databaseId: 'db', pageId: null, cells: { amount: -4040 }, cover: null, icon: null, position: 2, revision: 1, createdAt: 1, updatedAt: 1 },
    ];
    expect(aggregateRows(rows, col, 'sum')).toBe('-$974,040.00');
  });
});

describe('Vault column metadata persistence & vertical row reordering', () => {
  it('persists rich column metadata and reorders database rows atomically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-prop-meta-'));
    const vault = new Vault(dir);
    try {
      const db = vault.createDatabase({
        name: 'Expenses',
        columns: [
          { id: 'title', name: 'Expense', type: 'text' },
          {
            id: 'amount',
            name: 'Amount',
            type: 'number',
            icon: 'prop:dollar',
            description: 'Monthly expense total',
            format: 'usd',
            decimalPlaces: 2,
            showAs: 'bar',
            barColor: 'blue',
            barDivideBy: 1000,
            barShowNumber: true,
            wrap: true,
          },
          {
            id: 'category',
            name: 'Category',
            type: 'select',
            options: ['Car', 'Food', 'Home'],
            optionColors: { Car: 'brown', Food: 'red', Home: 'yellow' },
            optionSort: 'asc',
          },
          {
            id: 'date',
            name: 'Date',
            type: 'date',
            dateFormat: 'full',
            timeFormat: '24h',
          },
        ],
      });
      const r1 = vault.addDatabaseRow(db.id, { title: 'Row 1', amount: 100 });
      const r2 = vault.addDatabaseRow(db.id, { title: 'Row 2', amount: 200 });
      const r3 = vault.addDatabaseRow(db.id, { title: 'Row 3', amount: 300 });

      vault.reorderDatabaseRows(db.id, [r3.id, r1.id, r2.id]);
      const loaded = vault.getDatabase(db.id);
      expect(loaded.rows.map((r) => r.id)).toEqual([r3.id, r1.id, r2.id]);

      const amountCol = loaded.database.columns.find((c) => c.id === 'amount');
      expect(amountCol).toMatchObject({
        icon: 'prop:dollar',
        description: 'Monthly expense total',
        format: 'usd',
        decimalPlaces: 2,
        showAs: 'bar',
        barColor: 'blue',
        barDivideBy: 1000,
        barShowNumber: true,
        wrap: true,
      });
      const catCol = loaded.database.columns.find((c) => c.id === 'category');
      expect(catCol?.optionColors).toEqual({ Car: 'brown', Food: 'red', Home: 'yellow' });
      expect(catCol?.optionSort).toBe('asc');
    } finally {
      vault.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('EX Table extended property metadata & formatting', () => {
  it('sanitizes and preserves icon, optionColors, numberFormat, showAs, wrap, and frozenUpTo', () => {
    const raw = JSON.stringify({
      version: 2,
      name: 'Budget',
      hideTitle: false,
      activeSheetId: 's1',
      sheets: [{
        id: 's1',
        name: 'Sheet 1',
        frozenUpTo: 'c1',
        columns: [
          { id: 'c1', name: 'Expense', type: 'text', icon: 'prop:wallet', description: 'Line item', wrap: true },
          { id: 'c2', name: 'Amount', type: 'currency', numberFormat: 'usd', decimalPlaces: 2, showAs: 'ring', barColor: 'green', barDivideBy: 500 },
          { id: 'c3', name: 'Category', type: 'select', options: ['Car', 'Money'], optionColors: { Car: 'brown', Money: 'green' }, optionSort: 'asc' },
        ],
        rows: [{ id: 'r1', cells: { c1: 'Fuel', c2: '-45.5', c3: 'Car' } }],
      }],
    });
    const parsed = parseExTableData(raw);
    const sheet = parsed.sheets[0]!;
    expect(sheet.frozenUpTo).toBe('c1');
    expect(sheet.columns[0]).toMatchObject({ icon: 'prop:wallet', description: 'Line item', wrap: true });
    expect(sheet.columns[1]).toMatchObject({ numberFormat: 'usd', decimalPlaces: 2, showAs: 'ring', barColor: 'green', barDivideBy: 500 });
    expect(sheet.columns[2]).toMatchObject({ optionColors: { Car: 'brown', Money: 'green' }, optionSort: 'asc' });

    const evaluator = createWorkbookEvaluator(parsed);
    const cell = evaluator.getCellByIds('s1', 'r1', 'c2');
    expect(formatEvaluatedCell(cell, 'currency', { numberFormat: 'usd', decimalPlaces: 2 })).toBe('-$45.50');
  });
});
