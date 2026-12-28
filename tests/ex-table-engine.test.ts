import { describe, expect, it } from 'vitest';
import {
  aggregateEvaluatedColumn,
  buildAutoSumFormula,
  colIndexToLetter,
  createDefaultExTableData,
  createWorkbookEvaluator,
  formatEvaluatedCell,
  letterToColIndex,
  normalizeExCellInput,
  parseCellCoord,
  parseExTableData,
  type ExTableData,
} from '../src/renderer/components/editor/ex-table-engine.js';

describe('EX Table multi-sheet formula engine', () => {
  it('converts column indices and Excel cell coordinates accurately', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(4)).toBe('E');
    expect(colIndexToLetter(25)).toBe('Z');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(letterToColIndex('A')).toBe(0);
    expect(letterToColIndex('AA')).toBe(26);
    expect(parseCellCoord('E2')).toEqual({ colIdx: 4, rowIdx: 0 });
    expect(parseCellCoord('$C$5')).toEqual({ colIdx: 2, rowIdx: 3 });
    expect(parseCellCoord('A1')).toBeNull(); // row 1 is header
  });

  it('migrates legacy v1 single-sheet TextTableData without losing columns, rows, or aggregates', () => {
    const legacy = JSON.stringify({
      name: 'Legacy Budget',
      hideTitle: false,
      columns: [
        { id: 'c1', name: 'Name', type: 'text', width: 200 },
        { id: 'c2', name: 'Hours', type: 'number', width: 100 },
      ],
      rows: [
        { id: 'r1', cells: { c1: 'Design', c2: '3' } },
        { id: 'r2', cells: { c1: 'Build', c2: '7' } },
      ],
      aggregate: { c2: 'sum' },
    });
    const parsed = parseExTableData(legacy);
    expect(parsed.version).toBe(2);
    expect(parsed.name).toBe('Legacy Budget');
    expect(parsed.sheets).toHaveLength(1);
    expect(parsed.sheets[0]!.columns).toHaveLength(2);
    expect(parsed.sheets[0]!.rows).toHaveLength(2);
    expect(parsed.sheets[0]!.aggregate?.c2).toBe('sum');
  });

  it('evaluates default workbook row formulas and cross-sheet Summary formulas', () => {
    const wb = createDefaultExTableData();
    const ev = createWorkbookEvaluator(wb);

    // Sheet 1: E2 = C2*D2 = 4*120 = 480; E3 = 2*150 = 300; E4 = 5*200 = 1000
    expect(ev.getCell('sheet-1', 0, 4).value).toBe(480);
    expect(ev.getCell('sheet-1', 1, 4).value).toBe(300);
    expect(ev.getCell('sheet-1', 2, 4).value).toBe(1000);

    // Sheet 2 (Summary): cross-sheet SUM, AVERAGE, SUMIF referencing 'Sheet 1'
    expect(ev.getCell('sheet-2', 0, 1).value).toBe(1780);
    expect(Math.round(Number(ev.getCell('sheet-2', 1, 1).value) * 100) / 100).toBe(593.33);
    expect(ev.getCell('sheet-2', 2, 1).value).toBe(1000);

    // Aggregate column uses evaluated formula values
    const sheet1 = wb.sheets[0]!;
    expect(aggregateEvaluatedColumn(sheet1, sheet1.rows, sheet1.columns[4]!, 'sum', ev)).toBe('1,780.00');
  });

  it('supports arithmetic, precedence, functions, IF, COUNTIF, Arabic sheet names, and formatting', () => {
    const wb: ExTableData = {
      version: 2,
      name: 'Bilingual Ledger',
      hideTitle: false,
      activeSheetId: 's1',
      sheets: [
        {
          id: 's1',
          name: 'المبيعات',
          columns: [
            { id: 'a', name: 'Item', type: 'text' },
            { id: 'b', name: 'Qty', type: 'number' },
            { id: 'c', name: 'Price', type: 'currency' },
            { id: 'd', name: 'Total', type: 'currency' },
          ],
          rows: [
            { id: 'r1', cells: { a: 'Laptop', b: '2', c: '500', d: '=(B2+1)*C2' } },
            { id: 'r2', cells: { a: 'Mouse', b: '4', c: '25', d: '=B3*C3' } },
          ],
        },
        {
          id: 's2',
          name: 'Report',
          columns: [
            { id: 'x', name: 'Formula', type: 'text' },
            { id: 'y', name: 'Result', type: 'number' },
          ],
          rows: [
            { id: 'sr1', cells: { x: 'Sum Arabic Sheet', y: "=SUM('المبيعات'!D2:D3)" } },
            { id: 'sr2', cells: { x: 'Min', y: "=MIN('المبيعات'!D2:D3)" } },
            { id: 'sr3', cells: { x: 'Max', y: "=MAX('المبيعات'!D2:D3)" } },
            { id: 'sr4', cells: { x: 'If High', y: '=IF(B2>1000, "High", "Low")' } },
            { id: 'sr5', cells: { x: 'Count GT 200', y: "=COUNTIF('المبيعات'!D2:D3, \">200\")" } },
            { id: 'sr6', cells: { x: 'Round', y: '=ROUND(10/3, 2)' } },
          ],
        },
      ],
    };
    const ev = createWorkbookEvaluator(wb);
    expect(ev.getCell('s1', 0, 3).value).toBe(1500);
    expect(ev.getCell('s1', 1, 3).value).toBe(100);
    expect(ev.getCell('s2', 0, 1).value).toBe(1600);
    expect(ev.getCell('s2', 1, 1).value).toBe(100);
    expect(ev.getCell('s2', 2, 1).value).toBe(1500);
    expect(ev.getCell('s2', 3, 1).value).toBe('High');
    expect(ev.getCell('s2', 4, 1).value).toBe(1);
    expect(ev.getCell('s2', 5, 1).value).toBe(3.33);
    expect(formatEvaluatedCell(ev.getCell('s1', 0, 3), 'currency')).toBe('1,500.00');
    expect(buildAutoSumFormula(4, 3)).toBe('=SUM(E2:E4)');
  });

  it('detects circular refs, division by zero, invalid refs, unknown functions, and syntax errors safely', () => {
    const wb: ExTableData = {
      version: 2,
      name: 'Errors',
      hideTitle: false,
      activeSheetId: 's1',
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          columns: [
            { id: 'a', name: 'A', type: 'number' },
            { id: 'b', name: 'B', type: 'number' },
          ],
          rows: [
            { id: 'r1', cells: { a: '=B2', b: '=A2' } },
            { id: 'r2', cells: { a: '=10/0', b: '=Missing!A2' } },
            { id: 'r3', cells: { a: '=FOOBAR(1)', b: '=1+*2' } },
            { id: 'r4', cells: { a: '=A99', b: '=AVERAGE(A5:A5)' } },
          ],
        },
      ],
    };
    const ev = createWorkbookEvaluator(wb);
    expect(ev.getCell('s1', 0, 0).error).toBe('#CIRC!');
    expect(ev.getCell('s1', 0, 1).error).toBe('#CIRC!');
    expect(ev.getCell('s1', 1, 0).error).toBe('#DIV/0!');
    expect(ev.getCell('s1', 1, 1).error).toBe('#REF!');
    expect(ev.getCell('s1', 2, 0).error).toBe('#NAME?');
    expect(ev.getCell('s1', 2, 1).error).toBe('#ERR');
    expect(ev.getCell('s1', 3, 0).error).toBe('#REF!');
  });

  it('normalizes edited formulas without turning plain names or dates into formulas', () => {
    expect(normalizeExCellInput('  =B2*C2', { fromFormulaBar: true })).toBe('=B2*C2');
    expect(normalizeExCellInput('B2*C2', { fromFormulaBar: true })).toBe('=B2*C2');
    expect(normalizeExCellInput('C2 + D2', { wasFormula: true })).toBe('=C2 + D2');
    expect(normalizeExCellInput('SUM(B2:B5)', { fromFormulaBar: true })).toBe('=SUM(B2:B5)');
    expect(normalizeExCellInput("average('Sheet 1'!E2:E4)", { isNumericCol: true })).toBe("=average('Sheet 1'!E2:E4)");
    expect(normalizeExCellInput("'Sheet 1'!E2*2", { fromFormulaBar: true })).toBe("='Sheet 1'!E2*2");

    expect(normalizeExCellInput('PS5', { fromFormulaBar: true })).toBe('PS5');
    expect(normalizeExCellInput('Xbox 360', { fromFormulaBar: true })).toBe('Xbox 360');
    expect(normalizeExCellInput('Mac pro 2013', { fromFormulaBar: true })).toBe('Mac pro 2013');
    expect(normalizeExCellInput('2026-12-28', { fromFormulaBar: true })).toBe('2026-12-28');
    expect(normalizeExCellInput('120', { isNumericCol: true })).toBe('120');
    expect(normalizeExCellInput('B2*C2', { fromFormulaBar: false, wasFormula: false, isNumericCol: false })).toBe('B2*C2');
  });
});
