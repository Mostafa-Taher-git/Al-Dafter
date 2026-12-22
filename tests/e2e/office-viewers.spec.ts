import { strToU8, zipSync } from 'fflate';
import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

function makeSampleDocx(): Buffer {
  return Buffer.from(zipSync({
    'docProps/core.xml': strToU8('<?xml version="1.0"?><cp:coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Quarterly Plan</dc:title></cp:coreProperties>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Executive Summary</w:t></w:r></w:p>
          <w:p><w:r><w:t>AL-Dafter renders Word files completely offline.</w:t></w:r></w:p>
        </w:body>
      </w:document>`),
  }));
}

function makeSampleXlsx(): Buffer {
  return Buffer.from(zipSync({
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?>
      <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <sheets>
          <sheet name="Expenses" sheetId="1" r:id="rId1"/>
          <sheet name="Notes" sheetId="2" r:id="rId2"/>
        </sheets>
      </workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
        <Relationship Id="rId2" Target="worksheets/sheet2.xml"/>
      </Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Cost</t></is></c></row>
          <row r="2"><c r="A2" t="inlineStr"><is><t>Monitor</t></is></c><c r="B2"><v>450</v></c></row>
          <row r="3"><c r="A3" t="inlineStr"><is><t>Keyboard</t></is></c><c r="B3"><v>120</v></c></row>
        </sheetData>
      </worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(`<?xml version="1.0"?>
      <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <sheetData>
          <row r="1"><c r="A1" t="inlineStr"><is><t>Second Sheet Marker</t></is></c></row>
        </sheetData>
      </worksheet>`),
  }));
}

function makeSamplePptx(): Buffer {
  return Buffer.from(zipSync({
    'ppt/presentation.xml': strToU8(`<?xml version="1.0"?>
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>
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
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Kickoff Deck</a:t></a:r></a:p></p:txBody></p:sp>
          <p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:txBody><a:p><a:r><a:t>Offline slide preview</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`),
    'ppt/slides/_rels/slide1.xml.rels': strToU8(`<?xml version="1.0"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`),
    'ppt/notesSlides/notesSlide1.xml': strToU8(`<?xml version="1.0"?>
      <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Mention local SQLite speed.</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:notes>`),
    'ppt/slides/slide2.xml': strToU8(`<?xml version="1.0"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Next Steps</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`),
  }));
}

test('Phase 2 Office viewers render DOCX, multi-sheet XLSX (+ Convert to Database), and PPTX (+ speaker notes) offline', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-office-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');

    // 1) Word (.docx) Inline View
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Office Suite QA');
    await page.locator('.editor-title').press('Enter');
    await page.keyboard.type('/file');
    await page.locator('.notion-slash-item').filter({ has: page.locator('.notion-slash-title', { hasText: /^File$/ }) }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'Quarterly-Plan.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: makeSampleDocx(),
    });
    const wordBlock = page.locator('.doc-file-block[data-file-family="word"]');
    await expect(wordBlock).toHaveClass(/is-inline/);
    await expect(wordBlock.locator('.doc-format-badge')).toHaveText('W');
    await expect(wordBlock.locator('.doc-word-paper')).toContainText('Executive Summary', { timeout: 10000 });
    await expect(wordBlock.locator('.doc-word-paper')).toContainText('AL-Dafter renders Word files completely offline.');

    // 2) PowerPoint (.pptx) Inline View + slide navigation + speaker notes
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Deck QA');
    await page.locator('.editor-title').press('Enter');
    await page.keyboard.type('/file');
    await page.locator('.notion-slash-item').filter({ has: page.locator('.notion-slash-title', { hasText: /^File$/ }) }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'Kickoff.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      buffer: makeSamplePptx(),
    });
    const pptBlock = page.locator('.doc-file-block[data-file-family="powerpoint"]');
    await expect(pptBlock).toHaveClass(/is-inline/);
    await expect(pptBlock.locator('.doc-ppt-slide')).toContainText('Kickoff Deck', { timeout: 10000 });
    await pptBlock.getByRole('button', { name: /Notes/ }).click();
    await expect(pptBlock.locator('.doc-ppt-notes')).toContainText('Mention local SQLite speed.');
    await pptBlock.getByRole('button', { name: 'Next slide' }).click();
    await expect(pptBlock.locator('.doc-ppt-slide')).toContainText('Next Steps');

    // 3) Excel (.xlsx) Inline View + multi-sheet tab switch + Convert to AL-Dafter Database!
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Spreadsheet QA');
    await page.locator('.editor-title').press('Enter');
    await page.keyboard.type('/file');
    await page.locator('.notion-slash-item').filter({ has: page.locator('.notion-slash-title', { hasText: /^File$/ }) }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'Budget.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: makeSampleXlsx(),
    });
    const sheetBlock = page.locator('.doc-file-block[data-file-family="excel"]');
    await expect(sheetBlock).toHaveClass(/is-inline/);
    await expect(sheetBlock.locator('.doc-sheet-grid')).toContainText('Monitor', { timeout: 10000 });
    await sheetBlock.getByRole('tab', { name: 'Notes' }).click();
    await expect(sheetBlock.locator('.doc-sheet-grid')).toContainText('Second Sheet Marker');
    await sheetBlock.getByRole('tab', { name: 'Expenses' }).click();
    await sheetBlock.getByRole('button', { name: /Convert to Database/ }).click();

    // Converted database opens on a new child page with real rows!
    await expect(page.locator('.database-view')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.database-view input[value="Monitor"]')).toBeVisible();
    await expect(page.locator('.database-view input[value="Keyboard"]')).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
