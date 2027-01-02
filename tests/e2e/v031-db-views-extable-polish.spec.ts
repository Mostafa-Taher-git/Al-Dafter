import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { collectPageErrors, launch, removeTestDir } from './helpers';

test('v0.31.0: EX Table 1-based rows & legacy migration, Board inline create/edit/menus, full Group panel, List/Feed polish & Side Peek Discussions', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v031-'));
  let app: ElectronApplication | undefined;

  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('.app-shell');

    const seeded = await page.evaluate(async () => {
      // 1) Page with a fresh default EX Table + a legacy 2-based EX Table workbook
      const exPage = await window.alDafter.pages.create({ title: 'EX 1-Based QA' });
      const legacyWorkbook = JSON.stringify({
        version: 2,
        name: 'Legacy Budget',
        hideTitle: false,
        activeSheetId: 'sheet-1',
        sheets: [
          {
            id: 'sheet-1',
            name: 'Sheet 1',
            columns: [
              { id: 'c1', name: 'Item', type: 'text', width: 180 },
              { id: 'c2', name: 'Qty', type: 'number', width: 90 },
              { id: 'c3', name: 'Price', type: 'currency', width: 110 },
              { id: 'c4', name: 'Total', type: 'currency', width: 110 },
            ],
            rows: [
              { id: 'r1', cells: { c1: 'Item A', c2: '4', c3: '120', c4: '=B2*C2' } },
              { id: 'r2', cells: { c1: 'Item B', c2: '2', c3: '150', c4: '=B3*C3' } },
            ],
            hidden: [],
            sort: null,
            filter: null,
            aggregate: { c4: 'sum' },
          },
          {
            id: 'sheet-2',
            name: 'Summary',
            columns: [
              { id: 'm', name: 'Metric', type: 'text', width: 180 },
              { id: 'v', name: 'Value', type: 'currency', width: 120 },
            ],
            rows: [
              { id: 's1', cells: { m: 'Grand', v: "=SUM('Sheet 1'!D2:D3)" } },
            ],
            hidden: [],
            sort: null,
            filter: null,
            aggregate: {},
          },
        ],
      });
      await window.alDafter.blocks.insert(exPage.page.id, [
        { kind: 'textTable', content: '' },
        { kind: 'textTable', content: '', data: { table: legacyWorkbook } },
      ]);

      // 2) Board Database page with Tags grouping + empty group + Date column
      const dbHost = await window.alDafter.pages.create({ title: 'Content Creator v031' });
      const db = await window.alDafter.databases.create({
        name: 'Content Creator',
        pageId: dbHost.page.id,
        viewType: 'board',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'tags', name: 'Tags', type: 'select', options: ['Video', 'Live', 'EmptyGroup'], width: 150 },
          { id: 'date', name: 'Date', type: 'date', width: 140 },
        ],
        viewConfig: { groupBy: 'tags', boardColumns: ['Video', 'Live', 'EmptyGroup'] },
        rows: [
          { title: 'YouTube', tags: 'Video', date: '' },
          { title: 'Twitch', tags: 'Live', date: '2026-04-15' },
        ],
      });
      return { exPageId: exPage.page.id, dbHostId: dbHost.page.id, databaseId: db.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // ── Part 1: EX Table 1-based numbering & lossless legacy migration ──
    await page.locator('.tree-page-link', { hasText: 'EX 1-Based QA' }).click();
    const tables = page.locator('.ex-table-block');
    await expect(tables).toHaveCount(2);

    const freshTable = tables.nth(0);
    await expect(freshTable.locator('tbody td.ex-row-num')).toHaveText(['1', '2', '3']);
    await expect(freshTable.getByLabel('Total cell').first()).toHaveValue('480.00');
    await freshTable.locator('.text-table-input').first().click();
    await expect(freshTable.locator('.ex-cell-coord')).toHaveText('A1');
    await freshTable.getByLabel('Total cell').first().click();
    await expect(freshTable.locator('.ex-cell-coord')).toHaveText('E1');
    await expect(freshTable.getByLabel('Formula bar')).toHaveValue('=C1*D1');

    // Legacy 2-based table auto-migrated losslessly to 1-based rows with identical totals!
    const legacyTable = tables.nth(1);
    await expect(legacyTable.locator('tbody td.ex-row-num')).toHaveText(['1', '2']);
    await expect(legacyTable.getByLabel('Total cell').first()).toHaveValue('480.00');
    await legacyTable.getByLabel('Total cell').first().click();
    await expect(legacyTable.getByLabel('Formula bar')).toHaveValue('=B1*C1');
    await legacyTable.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(legacyTable.getByLabel('Value cell').first()).toHaveValue('780.00');
    await legacyTable.getByLabel('Value cell').first().click();
    await expect(legacyTable.getByLabel('Formula bar')).toHaveValue("=SUM('Sheet 1'!D1:D2)");

    // ── Part 2: Board View 1:1 Polish, Column Menu, Inline Create/Edit & Group Panel ──
    await page.locator('.tree-page-link', { hasText: 'Content Creator v031' }).click();
    const videoCol = page.locator('.board-column').filter({ has: page.locator('.board-column-header strong', { hasText: 'Video' }) });
    await expect(videoCol).toBeVisible();

    // Header button order: ••• strictly BEFORE +
    await videoCol.hover();
    const menuBtnBox = (await videoCol.getByRole('button', { name: 'Video options' }).boundingBox())!;
    const addBtnBox = (await videoCol.getByRole('button', { name: 'Add to Video' }).boundingBox())!;
    expect(menuBtnBox.x).toBeLessThan(addBtnBox.x);

    // Column ••• menu: clean Notion item set & single-column Colors list
    await videoCol.getByRole('button', { name: 'Video options' }).click();
    const colPopover = page.locator('.column-popover');
    await expect(colPopover).toBeVisible();
    await expect(colPopover.getByRole('button', { name: 'Edit groups', exact: true })).toBeVisible();
    await expect(colPopover.getByRole('button', { name: 'Hide aggregation', exact: true })).toBeVisible();
    await expect(colPopover.getByRole('button', { name: 'Hide group', exact: true })).toBeVisible();
    await expect(colPopover.getByRole('button', { name: 'Move to Trash', exact: true })).toBeVisible();
    await expect(colPopover.getByRole('button', { name: 'Add card' })).toHaveCount(0);
    await expect(colPopover.locator('.column-color-list')).toBeVisible();
    await colPopover.getByRole('button', { name: 'Yellow', exact: true }).click();
    await expect(videoCol).toHaveAttribute('data-color', 'yellow');
    await page.keyboard.press('Escape');

    // Clicking column header + creates a card at TOP with immediate inline 'Type a name...' input
    await videoCol.getByRole('button', { name: 'Add to Video' }).click();
    const inlineInput = videoCol.locator('.board-card').first().locator('input.board-card-inline-input');
    await expect(inlineInput).toBeVisible();
    await expect(inlineInput).toBeFocused();
    await expect(inlineInput).toHaveAttribute('placeholder', 'Type a name...');
    // During inline edit, pill swaps to Open in side peek
    await expect(videoCol.locator('.board-card').first().getByRole('button', { name: 'Open in side peek' })).toBeVisible();
    await inlineInput.fill('Tik-Tok');
    await inlineInput.press('Enter');
    await expect(videoCol.locator('.board-card').first().locator('.board-card-title-text')).toHaveText('Tik-Tok');

    // Resting card click opens Side Peek directly, showing Empty placeholder + Discussions section
    await videoCol.locator('.board-card').filter({ hasText: 'YouTube' }).click();
    const sidePeek = page.locator('.page-peek.side-peek');
    await expect(sidePeek).toBeVisible();
    await expect(sidePeek.locator('.row-properties-panel')).toBeVisible();
    await expect(sidePeek.locator('.row-property-item[data-property-id="date"]')).toContainText('Empty');
    await expect(sidePeek.locator('.page-discussions-heading')).toHaveText('Discussions');
    await sidePeek.getByRole('button', { name: /Add a comment/i }).click();
    const commentBox = sidePeek.getByLabel('Add a comment');
    await expect(commentBox).toBeVisible();
    await commentBox.fill('Great video idea!');
    await sidePeek.getByRole('button', { name: 'Send comment' }).click();
    await expect(sidePeek.locator('.page-comment')).toContainText('Great video idea!');
    await page.keyboard.press('Escape');
    await expect(sidePeek).toHaveCount(0);

    // Full Group panel: Hide empty groups + Reverse alphabetical sort + eye toggle
    await page.getByRole('button', { name: 'Group rows', exact: true }).click();
    const groupDialog = page.getByRole('dialog', { name: 'Group' });
    await expect(groupDialog).toBeVisible();
    await expect(page.locator('.board-column')).toHaveCount(3);
    await groupDialog.getByRole('switch', { name: 'Hide empty groups' }).click();
    await expect(page.locator('.board-column')).toHaveCount(2); // EmptyGroup hidden!
    await groupDialog.getByRole('button', { name: 'Hide group Live' }).click();
    await expect(page.locator('.board-column')).toHaveCount(1);
    await groupDialog.getByRole('button', { name: 'Show group Live' }).click();
    await expect(page.locator('.board-column')).toHaveCount(2);
    await page.keyboard.press('Escape');

    // Switch to List View: clean ••• menu (zero raw .row-delete trash button), 30px height, untruncated pill
    await page.getByRole('button', { name: 'View settings', exact: true }).click();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await page.keyboard.press('Escape');
    const firstListRow = page.locator('.list-row').first();
    await expect(firstListRow).toBeVisible();
    expect((await firstListRow.boundingBox())?.height).toBe(30);
    await expect(firstListRow.locator('.row-delete')).toHaveCount(0);
    await expect(firstListRow.locator('.board-card-more')).toHaveCount(1);

    // Switch to Feed View: author + relative edited timestamp meta row visible
    await page.getByRole('button', { name: 'View settings', exact: true }).click();
    await page.getByRole('button', { name: 'Feed', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.feed-card .feed-card-meta').first()).toBeVisible();
    await expect(page.locator('.feed-card .row-delete')).toHaveCount(0);

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
