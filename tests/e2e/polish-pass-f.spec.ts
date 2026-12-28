import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, openSettings, removeTestDir, storedZip, selectOption } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openPageById(page: Page, id: string): Promise<void> {
  await page.locator(`.page-tree-row[data-page-id="${id}"] .tree-page-link`).first().click();
}

test('slash menu shows canonical Notion names, a hover preview card and the offline exclusions', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-f-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/');
    const menu = page.locator('.notion-slash-menu');
    await expect(menu).toBeVisible();
    for (const name of ['Text', 'Heading 1', 'Toggle list', 'Page', 'Web bookmark', 'Block equation', 'Embed', 'EX Table', 'Toggle heading 1']) {
      await expect(menu.getByRole('option', { name, exact: true }).first()).toBeVisible();
    }
    for (const group of ['Basic blocks', 'Media', 'Database', 'Advanced blocks', 'Inline', 'Embeds']) {
      await expect(menu.locator('.notion-slash-group').filter({ hasText: group }).first()).toBeVisible();
    }
    await expect(menu.getByText(/Ask AI|AI block|Notetaker|Beta|Google Drive|Slack|Jira|Brew/i)).toHaveCount(0);
    await expect(menu.locator('.notion-slash-footer')).toContainText('Close menu');
    await expect(menu.locator('.notion-slash-footer kbd')).toHaveText('esc');
    const preview = page.locator('.notion-slash-preview');
    await expect(preview).toBeVisible();
    await expect(preview.locator('strong')).toHaveText('Text');
    await menu.getByRole('option', { name: 'Table', exact: true }).first().hover();
    await expect(preview.locator('strong')).toHaveText('Table');
    await expect(preview.locator('.slash-preview-table')).toBeVisible();
    await menu.getByRole('option', { name: 'EX Table', exact: true }).first().hover();
    await expect(preview.locator('strong')).toHaveText('EX Table');
    await expect(preview.locator('.slash-preview-table')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('blocks round-trip: toggle headings, collapse, colors, real columns, callout, rich table, inline date/equation, HTML, Mermaid and Tabs', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-f-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Parity page' });
      const seeded = await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'toggleHeading2', content: '<p>Toggle heading</p>', data: { collapsed: false, headingLevel: 2 } },
        { kind: 'paragraph', content: '<p>Hidden child</p>', data: { indent: 1 } },
        { kind: 'paragraph', content: '<p>Colored text</p>', data: { textColor: 'red', backgroundColor: 'blue' } },
        { kind: 'callout', content: '<p>Callout body</p>', data: { icon: '💡', color: 'yellow' } },
        { kind: 'columnList', data: { columns: [{ id: 'column-1', width: 50 }, { id: 'column-2', width: 50 }] } },
        { kind: 'htmlEmbed', data: { html: '<p id="hello">Hello local HTML</p>', preview: true } },
        { kind: 'mermaid', data: { code: 'graph TD\n A[Start] --> B[Finish]', preview: true } },
        { kind: 'tabs', data: { labels: JSON.stringify(['One', 'Two']), contents: JSON.stringify(['First tab body', 'Second tab body']), active: 0 } },
        { kind: 'paragraph', content: '<p>Inline <span class="notion-inline-date" data-date="2026-05-29" data-label="Launch">Launch</span> and <span class="inline-equation" data-equation="x^2">x²</span></p>' },
        { kind: 'table', data: { tableJson: JSON.stringify({ type: 'tableContent', rows: [
          { cells: [{ type: 'tableCell', content: [{ type: 'text', text: 'Bold cell', styles: { bold: true } }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }] },
          { cells: [{ type: 'tableCell', content: [{ type: 'text', text: 'Edit me', styles: {} }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }] },
        ] }) } },
      ]);
      const columnList = seeded.find((block) => block.kind === 'columnList')!;
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'paragraph', content: '<p>Left column</p>', data: { columnListId: columnList.id, columnId: 'column-1' } },
        { kind: 'paragraph', content: '<p>Right column</p>', data: { columnListId: columnList.id, columnId: 'column-2' } },
      ]);
      return { page: created.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, ids.page);

    await expect(page.locator('.toggle-heading-2')).toBeVisible();
    await expect(page.locator('[data-text-color="red"]').first()).toBeVisible();
    await expect(page.locator('[data-background-color="blue"]').first()).toBeVisible();
    await expect(page.locator('.html-block-frame')).toBeVisible();
    await expect(page.locator('svg.mermaid-diagram')).toBeVisible();
    await expect(page.locator('.tabs-block')).toBeVisible();
    await expect(page.locator('.inline-date-chip')).toContainText('Launch');
    await expect(page.locator('.inline-equation')).toHaveAttribute('data-equation', 'x^2');

    const columns = await page.evaluate(() => {
      const box = (text: string) => [...document.querySelectorAll('.column-list-frame .bn-block-content')].find((element) => element.textContent?.includes(text))?.getBoundingClientRect().toJSON();
      return { left: box('Left column'), right: box('Right column'), display: getComputedStyle(document.querySelector('.column-list-frame')!).display };
    });
    expect(columns.display).toBe('grid');
    expect(columns.left!.x).toBeLessThan(columns.right!.x);
    expect(Math.abs(columns.left!.y - columns.right!.y)).toBeLessThan(4);

    // Callout icon + color controls persist.
    await page.locator('.callout-icon').first().click();
    const calloutPicker = page.locator('.callout-picker');
    await expect(calloutPicker).toBeVisible();
    await calloutPicker.locator('.callout-picker-emoji button').filter({ hasText: '🔥' }).click();
    await page.locator('.callout-icon').first().click();
    await page.locator('.callout-picker .callout-swatch-blue').click();
    await expect(page.locator('.callout-block.callout-blue')).toHaveCount(1);

    // Rich table: edit the plain cell, keep the bold cell.
    const editCell = page.locator('td p').filter({ hasText: 'Edit me' }).first();
    await editCell.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'table' && JSON.stringify(block.data).includes('Edit me edited'));
    }, ids.page), { timeout: 15000 }).toBe(true);

    // Toggle collapse hides children and survives a reload.
    await page.locator('.toggle-arrow').first().click();
    await expect(page.getByText('Hidden child')).toBeHidden();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'toggleHeading2' && block.data.collapsed === true);
    }, ids.page), { timeout: 15000 }).toBe(true);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, ids.page);
    await expect(page.getByText('Hidden child')).toBeHidden();
    await expect(page.locator('.callout-block.callout-blue')).toHaveCount(1);
    await expect(page.locator('.callout-icon').first()).toHaveText('🔥');
    await expect(page.locator('td').filter({ hasText: 'Bold cell' }).locator('strong').first()).toBeVisible();
    await expect(page.locator('td').filter({ hasText: 'Edit me edited' }).first()).toBeVisible();

    // Tabs switch and persist their per-tab content.
    await page.locator('.tabs-block-tab button').filter({ hasText: 'Two' }).click();
    await expect(page.locator('.tabs-block-content')).toContainText('Second tab body');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Text Table: typed columns, Excel-like editing, Calculate Sum, persistence and zero pages', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-f-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Text table page' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    const pagesBefore = await page.evaluate(async () => (await window.alDafter.pages.list(true)).length);

    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/ex table');
    await page.locator('.notion-slash-item').filter({ hasText: 'EX Table' }).first().click();
    const table = page.locator('.text-table-block');
    await expect(table).toBeVisible();

    await table.getByLabel('Name cell').first().fill('Alpha row');
    await table.getByRole('button', { name: 'Add column' }).click();
    // Column creation portals to <body> using the unified Notion New Property picker (Pass P + v0.21.0).
    const columnMenu = page.locator('.notion-prop-add-popover');
    await expect(columnMenu).toBeVisible();
    await columnMenu.getByLabel('Property name').fill('Score');
    await columnMenu.getByRole('button', { name: 'Number', exact: true }).click();
    await expect(table.getByRole('button', { name: 'Edit Score' })).toBeVisible();
    const scoreCells = table.getByLabel('Score cell');
    await scoreCells.nth(0).fill('10');
    await scoreCells.nth(1).fill('20');
    await selectOption(table.getByLabel('Calculate Score'), 'sum');
    const scoreCalcCell = table.locator('tfoot td', { has: page.getByLabel('Calculate Score') }).locator('.text-table-calc-value');
    await expect(scoreCalcCell).toHaveText('30');

    // Tab moves horizontally between cells.
    // Automation can leave a popper open over the table; dismiss it before the Tab check.
    await page.keyboard.press('Escape');
    await table.getByLabel('Name cell').first().click();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label'))).toBe('Status cell');

    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'textTable' && JSON.stringify(block.data).includes('Alpha row') && JSON.stringify(block.data).includes('Score'));
    }, pageId), { timeout: 15000 }).toBe(true);
    expect(await page.evaluate(async () => (await window.alDafter.pages.list(true)).length)).toBe(pagesBefore);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    const reopened = page.locator('.text-table-block');
    await expect(reopened.getByLabel('Name cell').first()).toHaveValue('Alpha row');
    await expect(reopened.getByLabel('Score cell').first()).toHaveValue('10');
    await expect(reopened.getByLabel('Score cell').nth(1)).toHaveValue('20');
    await expect(reopened.locator('tfoot td', { has: page.getByLabel('Calculate Score') }).locator('.text-table-calc-value')).toHaveText('30');

    // Row multi-select pill: duplicate then delete, persisted, still zero pages.
    const rowChecks = reopened.locator('tbody .text-table-select input');
    await rowChecks.nth(0).check();
    await rowChecks.nth(1).check();
    const rowPill = page.locator('.text-table-selection-pill');
    await expect(rowPill).toContainText('2 selected');
    await rowPill.getByRole('button', { name: 'Duplicate selected rows' }).click();
    await expect(reopened.locator('tbody tr')).toHaveCount(5);
    await rowChecks.nth(0).check();
    await rowChecks.nth(1).check();
    await page.locator('.text-table-selection-pill').getByRole('button', { name: 'Delete selected rows' }).click();
    await expect(reopened.locator('tbody tr')).toHaveCount(3);
    await page.waitForTimeout(900);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    await expect(page.locator('.text-table-block tbody tr')).toHaveCount(3);
    expect(await page.evaluate(async () => (await window.alDafter.pages.list(true)).length)).toBe(pagesBefore);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Import is extension-based and a synthetic .docx imports headings, bold text, lists and tables', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-f-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Docx Heading</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold paragraph</w:t></w:r><w:r><w:t xml:space="preserve"> plain tail</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bullet item</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cell B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  </w:body>
</w:document>`;
    const numberingXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
</w:numbering>`;
    const docx = storedZip({
      '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      'word/document.xml': documentXml,
      'word/numbering.xml': numberingXml,
      'word/_rels/document.xml.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    });

    await openSettings(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByText('Not available yet', { exact: false })).toHaveCount(0);
    for (const extension of ['.md / .txt', '.html', '.csv / .tsv', '.docx', '.zip']) {
      await expect(page.getByText(extension, { exact: true }).first()).toBeVisible();
    }
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'Report.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: docx,
    });
    await expect(page.locator('.toast.notice')).toContainText('Import finished');
    const imported = await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const found = pages.find((item) => item.title === 'Report');
      if (!found) return null;
      const detail = await window.alDafter.pages.get(found.id);
      return detail.blocks.map((block) => ({ kind: block.kind, content: block.content, data: block.data }));
    });
    expect(imported).toBeTruthy();
    expect(imported!.some((block) => block.kind === 'heading1' && block.content.includes('Docx Heading'))).toBe(true);
    expect(imported!.some((block) => block.content.includes('<strong>') && block.content.includes('Bold paragraph'))).toBe(true);
    expect(imported!.some((block) => block.kind === 'bulleted' && block.content.includes('Bullet item'))).toBe(true);
    expect(imported!.some((block) => block.kind === 'table' && JSON.stringify(block.data).includes('Cell A'))).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


