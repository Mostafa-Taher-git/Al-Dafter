import { describe, expect, it } from 'vitest';
import { parseMermaid } from '../src/renderer/components/editor/extra-blocks.js';
import { parseTextTableData } from '../src/renderer/components/editor/TextTableBlock.js';
import { toListLetters, toListRoman } from '../src/renderer/components/editor/block-transforms.js';
import { CODE_BLOCK_LANGUAGE_LIST, codeLanguageLabel, normalizeCodeLanguage } from '../src/renderer/components/editor/code-block.js';

describe('Mermaid lite parser', () => {
  it('parses a top-down flowchart with node labels', () => {
    const graph = parseMermaid('graph TD\n A[Idea] --> B[Draft]\n B --> C{Review}');
    expect(graph?.direction).toBe('TD');
    expect(graph?.nodes.map((node) => node.label)).toEqual(['Idea', 'Draft', 'Review']);
    expect(graph?.nodes.find((node) => node.id === 'C')?.shape).toBe('diamond');
    expect(graph?.edges).toHaveLength(2);
    expect(graph?.layers[0]).toEqual(['A']);
    expect(graph?.layers[1]).toEqual(['B']);
    expect(graph?.layers[2]).toEqual(['C']);
  });

  it('parses left-to-right graphs and edges with labels', () => {
    const graph = parseMermaid('graph LR\n A -->|yes| B\n B --- C');
    expect(graph?.direction).toBe('LR');
    expect(graph?.edges[0]?.label).toBe('yes');
    expect(graph?.layers.map((layer) => layer.join(','))).toEqual(['A', 'B', 'C']);
  });

  it('returns null for unsupported diagram types', () => {
    expect(parseMermaid('sequenceDiagram\n A->>B: hello')).toBeNull();
    expect(parseMermaid('')).toBeNull();
  });
});

describe('EX Table data', () => {
  it('falls back to the default multi-sheet Excel-like EX Table', () => {
    const table = parseTextTableData('{}');
    expect(table.version).toBe(2);
    expect(table.name).toBe('EX Table');
    expect(table.sheets).toHaveLength(2);
    expect(table.sheets[0]?.columns.map((column) => column.name)).toEqual(['Name', 'Status', 'Qty', 'Unit Price', 'Total', 'Done']);
    expect(table.sheets[0]?.rows).toHaveLength(3);
    expect(table.sheets[0]?.rows[0]?.cells['col-status']).toBe('In progress');
    expect(table.sheets[1]?.name).toBe('Summary');
  });

  it('migrates legacy v1 Text Table payloads with typed columns, rows and view state', () => {
    const table = parseTextTableData(JSON.stringify({
      columns: [{ id: 'a', name: 'Amount', type: 'number' }, { id: 'b', name: 'Paid', type: 'checkbox' }],
      rows: [{ id: 'r1', cells: { a: '12.5', b: 'true' } }],
      sort: { columnId: 'a', desc: true },
      aggregate: { a: 'sum' },
      hidden: ['b'],
    }));
    const sheet = table.sheets[0]!;
    expect(sheet.columns[0]?.type).toBe('number');
    expect(sheet.rows[0]?.cells.a).toBe('12.5');
    expect(sheet.sort).toEqual({ columnId: 'a', desc: true });
    expect(sheet.aggregate?.a).toBe('sum');
    expect(sheet.hidden).toEqual(['b']);
  });

  it('preserves a custom name and hideTitle through parse', () => {
    const table = parseTextTableData(JSON.stringify({
      name: 'Budget',
      hideTitle: true,
      columns: [{ id: 'a', name: 'Item', type: 'text' }],
      rows: [{ id: 'r1', cells: { a: 'Rent' } }],
    }));
    expect(table.name).toBe('Budget');
    expect(table.hideTitle).toBe(true);
  });

  it('defaults the name to EX Table and hideTitle to false', () => {
    const table = parseTextTableData(JSON.stringify({
      columns: [{ id: 'a', name: 'Item', type: 'text' }],
      rows: [],
    }));
    expect(table.name).toBe('EX Table');
    expect(table.hideTitle).toBe(false);
    expect(parseTextTableData('{}').name).toBe('EX Table');
  });

  it('normalizes a blank name back to EX Table', () => {
    const table = parseTextTableData(JSON.stringify({
      name: '   ',
      columns: [{ id: 'a', name: 'Item', type: 'text' }],
      rows: [],
    }));
    expect(table.name).toBe('EX Table');
  });

  it('normalizes unknown column types and survives malformed JSON', () => {
    expect(parseTextTableData('not json').sheets[0]?.columns).toHaveLength(6);
    const table = parseTextTableData(JSON.stringify({ columns: [{ id: 'a', name: 'A', type: 'wat' }], rows: [] }));
    expect(table.sheets[0]?.columns[0]?.type).toBe('text');
  });
});

describe('numbered list labels', () => {
  it('renders lowercase letters and roman numerals with rollover', () => {
    expect(toListLetters(1)).toBe('a');
    expect(toListLetters(26)).toBe('z');
    expect(toListLetters(27)).toBe('aa');
    expect(toListRoman(1)).toBe('i');
    expect(toListRoman(4)).toBe('iv');
    expect(toListRoman(9)).toBe('ix');
    expect(toListRoman(14)).toBe('xiv');
  });
});

describe('code block languages', () => {
  it('normalizes aliases and resolves display labels', () => {
    expect(normalizeCodeLanguage('')).toBe('text');
    expect(normalizeCodeLanguage('js')).toBe('javascript');
    expect(normalizeCodeLanguage('TSX')).toBe('typescript');
    expect(normalizeCodeLanguage('py')).toBe('python');
    expect(normalizeCodeLanguage('sh')).toBe('bash');
    expect(codeLanguageLabel('text')).toBe('Plain text');
    expect(codeLanguageLabel('ts')).toBe('TypeScript');
    expect(codeLanguageLabel('python')).toBe('Python');
    expect(codeLanguageLabel('customlang')).toBe('Customlang');
    expect(CODE_BLOCK_LANGUAGE_LIST.length).toBeGreaterThanOrEqual(20);
  });
});

