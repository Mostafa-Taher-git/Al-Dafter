import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  decodeXmlEntities,
  docxToEditableBlocks,
  inferSheetDatabaseSchema,
  parseDocxDocument,
  parsePptxDocument,
  parseSpreadsheetDocument,
  safeUnzipOoxml,
} from '../src/shared/office-parsers.js';

function makeDocx(): Uint8Array {
  return zipSync({
    'docProps/core.xml': strToU8('<?xml version="1.0"?><cp:coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Architecture Spec</dc:title></cp:coreProperties>'),
    'word/numbering.xml': strToU8('<?xml version="1.0"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num></w:numbering>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Project Overview</w:t></w:r></w:p>
          <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Offline-first</w:t></w:r><w:r><w:t> workspace spec.</w:t></w:r></w:p>
          <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Zero cloud dependencies</w:t></w:r></w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>Metric</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Target</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>Latency</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>16ms</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
        </w:body>
      </w:document>`),
  });
}

function makeXlsx(): Uint8Array {
  return zipSync({
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>
          <sheet name="Budget" sheetId="1" r:id="rId1"/>
          <sheet name="Summary" sheetId="2" r:id="rId2"/>
        </sheets>
      </workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
      </Relationships>`),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0"?>
      <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <si><t>Task</t></si>
        <si><t>Amount</t></si>
        <si><t>Due</t></si>
        <si><t>Done</t></si>
        <si><t>Status</t></si>
        <si><t>Design UI</t></si>
        <si><t>Ship APK</t></si>
        <si><t>Audit</t></si>
        <si><t>Open</t></si>
        <si><t>Closed</t></si>
      </sst>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <cellXfs count="2">
          <xf numFmtId="0"/>
          <xf numFmtId="14"/>
        </cellXfs>
      </styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1">
            <c r="A1" t="s"><v>0</v></c>
            <c r="B1" t="s"><v>1</v></c>
            <c r="C1" t="s"><v>2</v></c>
            <c r="D1" t="s"><v>3</v></c>
            <c r="E1" t="s"><v>4</v></c>
          </row>
          <row r="2">
            <c r="A2" t="s"><v>5</v></c>
            <c r="B2"><v>1200</v></c>
            <c r="C2" s="1"><v>45658</v></c>
            <c r="D2" t="b"><v>1</v></c>
            <c r="E2" t="s"><v>8</v></c>
          </row>
          <row r="3">
            <c r="A3" t="s"><v>6</v></c>
            <c r="B3"><f>B2*2</f><v>2400</v></c>
            <c r="C3" s="1"><v>45689</v></c>
            <c r="D3" t="b"><v>0</v></c>
            <c r="E3" t="s"><v>9</v></c>
          </row>
          <row r="4">
            <c r="A4" t="s"><v>7</v></c>
            <c r="B4"><v>500</v></c>
            <c r="C4" s="1"><v>45717</v></c>
            <c r="D4" t="b"><v>1</v></c>
            <c r="E4" t="s"><v>8</v></c>
          </row>
        </sheetData>
      </worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(`<?xml version="1.0"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1"><c r="A1" t="inlineStr"><is><t>Total</t></is></c><c r="B1"><v>4100</v></c></row>
        </sheetData>
      </worksheet>`),
  });
}

function makePptx(): Uint8Array {
  return zipSync({
    'ppt/presentation.xml': strToU8(`<?xml version="1.0"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst>
          <p:sldId id="256" r:id="rId1"/>
          <p:sldId id="257" r:id="rId2"/>
        </p:sldIdLst>
        <p:sldSz cx="9144000" cy="5143500"/>
      </p:presentation>`),
    'ppt/_rels/presentation.xml.rels': strToU8(`<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Target="slides/slide1.xml"/>
        <Relationship Id="rId2" Target="slides/slide2.xml"/>
      </Relationships>`),
    'ppt/slides/slide1.xml': strToU8(`<?xml version="1.0"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Q4 Roadmap</a:t></a:r></a:p></p:txBody></p:sp>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="subTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Local-first milestones</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`),
    'ppt/slides/_rels/slide1.xml.rels': strToU8(`<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`),
    'ppt/notesSlides/notesSlide1.xml': strToU8(`<?xml version="1.0"?>
      <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Highlight zero-cloud security guarantee.</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:notes>`),
    'ppt/slides/slide2.xml': strToU8(`<?xml version="1.0"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Mobile Sync</a:t></a:r></a:p></p:txBody></p:sp>
          <p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>AES-256-GCM P2P envelopes</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`),
  });
}

describe('Phase 2 Offline Microsoft Office Parsers & Security Guards', () => {
  it('parses .docx headings, formatted runs, lists, tables, and converts to editable AL-Dafter blocks', () => {
    const doc = parseDocxDocument(makeDocx(), 'spec.docx');
    expect(doc.title).toBe('Architecture Spec');
    expect(doc.tableCount).toBe(1);
    expect(doc.elements[0]?.type).toBe('heading');
    expect(doc.elements[2]?.type).toBe('listItem');

    const blocks = docxToEditableBlocks(doc);
    expect(blocks.map((b) => b.kind)).toEqual(['heading1', 'paragraph', 'bulleted', 'table']);
    expect(blocks[1]?.content).toContain('<strong>Offline-first</strong>');
  });

  it('parses multi-sheet .xlsx workbooks with sharedStrings, dates, formulas, and infers typed DB schemas', () => {
    const wb = parseSpreadsheetDocument(makeXlsx(), 'budget.xlsx');
    expect(wb.sheets.map((s) => s.name)).toEqual(['Budget', 'Summary']);
    expect(wb.sheets[0]?.rows[1]).toEqual(['Design UI', '1200', '2025-01-01', 'TRUE', 'Open']);
    expect(wb.sheets[0]?.rows[2]?.[1]).toBe('2400'); // cached formula value
    expect(wb.sheets[1]?.rows[0]).toEqual(['Total', '4100']);

    const schema = inferSheetDatabaseSchema(wb.sheets[0]!);
    expect(schema.columns.map((c) => c.type)).toEqual(['text', 'number', 'date', 'checkbox', 'select']);
    expect(schema.rows).toHaveLength(3);
    expect(schema.rows[0]?.amount).toBe(1200);
    expect(schema.rows[0]?.done).toBe(true);
  });

  it('parses UTF-8 Arabic CSV with quoted commas cleanly', () => {
    const csv = strToU8('\uFEFF"الاسم","القسم","العدد"\n"أحمد, علي","الهندسة",42\n');
    const wb = parseSpreadsheetDocument(csv, 'team.csv');
    expect(wb.sheets[0]?.rows[1]).toEqual(['أحمد, علي', 'الهندسة', '42']);
  });

  it('parses .pptx slide decks in sldIdLst order with aspect ratio and speaker notes', () => {
    const deck = parsePptxDocument(makePptx());
    expect(deck.slides).toHaveLength(2);
    expect(deck.aspectRatio).toBeCloseTo(16 / 9, 2);
    expect(deck.slides[0]?.title).toBe('Q4 Roadmap');
    expect(deck.slides[0]?.notes).toBe('Highlight zero-cloud security guarantee.');
    expect(deck.slides[1]?.title).toBe('Mobile Sync');
    expect(deck.slides[1]?.paragraphs[0]?.text).toBe('AES-256-GCM P2P envelopes');
  });

  it('rejects path-traversal and oversized ZIP-bomb OOXML archives safely', () => {
    const traversalZip = zipSync({ '../evil.xml': strToU8('<x/>') });
    expect(() => safeUnzipOoxml(traversalZip)).toThrow(/unsafe file path/i);

    // 70 MiB of zeros compresses into a few KB — ZIP bomb guard must reject before inflating!
    const huge = new Uint8Array(70 * 1024 * 1024);
    const bombZip = zipSync({ 'xl/worksheets/sheet1.xml': huge }, { level: 9 });
    expect(bombZip.byteLength).toBeLessThan(512 * 1024);
    expect(() => safeUnzipOoxml(bombZip)).toThrow(/safety limit/i);
  });

  it('guards out-of-range XML numeric entities, rejects non-ZIP .xlsx, and reports DB row truncation', () => {
    expect(decodeXmlEntities('ok &#x110000; &#99999999; &#x41;')).toBe('ok \uFFFD \uFFFD A');
    expect(() => parseSpreadsheetDocument(strToU8('not,a,zip,workbook'), 'broken.xlsx')).toThrow(/not a valid Excel/i);

    const rows = [['Name', 'Value'], ...Array.from({ length: 505 }, (_, i) => [`Row ${i + 1}`, String(i + 1)])];
    const schema = inferSheetDatabaseSchema({ name: 'Big', rows, totalRows: 506, totalCols: 2, truncated: false }, 500);
    expect(schema.rows).toHaveLength(500);
    expect(schema.totalDataRows).toBe(505);
    expect(schema.truncatedRows).toBe(5);
  });
});
