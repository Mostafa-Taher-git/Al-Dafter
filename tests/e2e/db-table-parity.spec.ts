import { test, expect, mkdtempSync, tmpdir, join, launch, collectPageErrors, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openPageById(page: Page, id: string): Promise<void> {
  await page.locator(`.page-tree-row[data-page-id="${id}"] .tree-page-link`).first().click();
}

test('Notion 1:1 Database, Table, EX Table & Unified Menu Parity (left-anchored menus, blue highlight, Rename popover, Move To tree, Property Menu + Bar/Ring + Row Gutter)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-db-table-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const seeded = await page.evaluate(async () => {
      const host = await window.alDafter.pages.create({ title: 'Simple budget' });
      const folder = await window.alDafter.pages.create({ title: 'Archive Folder' });
      await window.alDafter.pages.create({ title: 'Nested Subpage', parentId: folder.page.id });
      await window.alDafter.blocks.insert(host.page.id, [
        { kind: 'paragraph', content: '<p>Monthly budget: $2,000</p>' },
        { kind: 'textTable', data: { table: '{}' } },
      ]);
      const db = await window.alDafter.databases.create({
        name: 'Expenses',
        pageId: host.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Expense', type: 'text', width: 220 },
          { id: 'amount', name: 'Amount', type: 'number', width: 150, format: 'usd' },
          { id: 'category', name: 'Category', type: 'select', width: 150, options: ['Car', 'Food', 'Home', 'Money'], optionColors: { Car: 'brown', Food: 'red', Home: 'yellow', Money: 'green' } },
          { id: 'date', name: 'Date', type: 'date', width: 160, dateFormat: 'full' },
        ],
      });
      await window.alDafter.databaseRows.add(db.id, { title: 'Car', amount: 0, category: 'Car', date: '2024-01-01' }, { icon: '🚗' });
      await window.alDafter.databaseRows.add(db.id, { title: 'Home', amount: -1000000, category: 'Home', date: '2025-03-24' }, { icon: '🏠' });
      await window.alDafter.databaseRows.add(db.id, { title: 'Bonus', amount: 30000, category: 'Money', date: '2025-06-25' }, { icon: '💰' });
      return { hostId: host.page.id, folderId: folder.page.id, dbId: db.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, seeded.hostId);

    const dbView = page.locator('.database-view').first();
    await dbView.scrollIntoViewIfNeeded();
    await expect(dbView).toBeVisible();

    // 1) Formatted currency numbers (-$1,000,000.00 / $30,000.00) & full Notion Date (January 1, 2024)
    await expect(dbView.locator('input[aria-label="Amount"]').nth(1)).toHaveValue('-$1,000,000.00');
    await expect(dbView.locator('input[aria-label="Amount"]').nth(2)).toHaveValue('$30,000.00');
    await expect(dbView.locator('.database-date-trigger').first()).toContainText('January 1, 2024');

    // 2) Embedded Database grip menu: anchors LEFT of dots, highlights DB blue, has blue '>' chevrons, opens distinct Rename popover, and hierarchical Move to tree
    const dbGrip = dbView.locator('.database-embedded-grip');
    await dbView.locator('.database-embedded-title').hover();
    await expect(dbGrip).toBeVisible();
    const dbGripRect = (await dbGrip.boundingBox())!;
    await dbGrip.click();
    const dbMenu = page.locator('.database-title-menu');
    await expect(dbMenu).toBeVisible();
    await expect(dbView).toHaveClass(/is-menu-selected/);
    const dbMenuRect = (await dbMenu.boundingBox())!;
    expect(dbMenuRect.x + dbMenuRect.width).toBeLessThanOrEqual(dbGripRect.x + 8);

    // Blue chevron check on Duplicate
    const chevronColor = await dbMenu.locator('svg.menu-chevron').first().evaluate((el) => getComputedStyle(el).color);
    expect(chevronColor).toBe('rgb(35, 131, 226)');

    // Move to does NOT open on hover; clicking closes the DB menu and opens standalone collapsed Pages card
    await dbMenu.getByRole('menuitem', { name: /Move to/ }).hover();
    await page.waitForTimeout(150);
    await expect(page.locator('.ws-move-popover')).toHaveCount(0);
    await dbMenu.getByRole('menuitem', { name: /Move to/ }).click();
    await expect(dbMenu).toHaveCount(0);
    const moveCard = page.locator('.ws-move-popover .ws-move-card');
    await expect(moveCard).toBeVisible();
    await expect(moveCard.getByPlaceholder('Move page to...')).toBeVisible();
    await expect(moveCard.locator('.ws-move-section-label')).toHaveText('Pages');
    await expect(moveCard.getByText('Nested Subpage', { exact: true })).toHaveCount(0);
    await moveCard.getByRole('button', { name: 'Expand Archive Folder' }).click();
    await expect(moveCard.getByText('Nested Subpage', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.ws-move-popover')).toHaveCount(0);

    // Reopen DB grip menu and test distinct floating Rename popover (icon button + input)
    await dbView.locator('.database-embedded-title').hover();
    await dbGrip.click();
    await expect(dbMenu).toBeVisible();
    await dbMenu.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const renamePopover = page.locator('.ws-rename-popover');
    await expect(renamePopover).toBeVisible();
    await expect(renamePopover.locator('.ws-rename-icon-btn')).toBeVisible();
    await renamePopover.locator('.ws-rename-input').fill('Monthly Expenses');
    await renamePopover.locator('.ws-rename-input').press('Enter');
    await expect(renamePopover).toHaveCount(0);
    await expect(dbView.locator('.database-section-title')).toHaveText('Monthly Expenses');

    // 3) Column Header Property Menu on Category (Select): zero AI/permissions, blue chevrons, Edit property -> Sort + Options + 10 colors, Property Icon Picker
    await dbView.locator('.data-table th .database-property', { hasText: 'Category' }).click();
    const catMenu = page.getByRole('menu', { name: 'Category property menu' });
    await expect(catMenu).toBeVisible();
    await expect(catMenu.getByText(/AI Autofill|Generate with AI|Property access/i)).toHaveCount(0);
    const propChevronColor = await catMenu.locator('svg.prop-menu-chevron').first().evaluate((el) => getComputedStyle(el).color);
    expect(propChevronColor).toBe('rgb(35, 131, 226)');

    // Property Icon Picker opens from header icon button
    await catMenu.getByRole('button', { name: 'Change property icon' }).click();
    const propIconPicker = page.getByRole('dialog', { name: 'Choose property icon' });
    await expect(propIconPicker).toBeVisible();
    await propIconPicker.getByRole('gridcell', { name: 'Tag', exact: true }).click();
    await expect(propIconPicker).toHaveCount(0);

    // Edit property -> Select options & Sort dropdown
    await catMenu.getByRole('menuitem', { name: 'Edit property' }).click();
    const catEdit = page.getByRole('dialog', { name: 'Edit Category property' });
    await expect(catEdit).toBeVisible();
    await expect(catEdit.getByText(/Generate with AI/i)).toHaveCount(0);
    await catEdit.getByRole('button', { name: /Sort/ }).click();
    await expect(catEdit.getByRole('menuitemradio', { name: 'Alphabetical', exact: true })).toBeVisible();
    await catEdit.getByRole('menuitemradio', { name: 'Alphabetical', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // 4) Column Header Property Menu on Amount (Number): Edit property -> Number / Bar / Ring visual cards + Calculate SUM
    await dbView.locator('.data-table th .database-property', { hasText: 'Amount' }).click();
    const amountMenu = page.getByRole('menu', { name: 'Amount property menu' });
    await amountMenu.getByRole('menuitem', { name: 'Calculate' }).click();
    await page.getByRole('menu', { name: 'Calculate column' }).getByRole('menuitemradio', { name: 'Sum', exact: true }).click();
    await expect(dbView.locator('.aggregation-value').first()).toHaveText('-$970,000.00');

    // Switch Amount display to Bar -> renders live .database-number-bar-track inside cells
    await dbView.locator('.data-table th .database-property', { hasText: 'Amount' }).click();
    await page.getByRole('menu', { name: 'Amount property menu' }).getByRole('menuitem', { name: 'Edit property' }).click();
    const amtEdit = page.getByRole('dialog', { name: 'Edit Amount property' });
    await amtEdit.getByRole('radio', { name: 'Bar', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(dbView.locator('.database-number-visual.is-bar').first()).toBeVisible();

    // 5) Table Row Hover Gutter (+, grip handle, checkbox) & Row Page Menu anchored left of grip with blue row highlight
    const firstRow = dbView.locator('.data-table tbody tr[data-row-id]').first();
    await firstRow.hover();
    const rowGrip = firstRow.locator('.table-row-grip-btn');
    await expect(rowGrip).toBeVisible();
    const rowGripRect = (await rowGrip.boundingBox())!;
    await rowGrip.click();
    const rowMenu = page.locator('.ws-row-menu');
    await expect(rowMenu).toBeVisible();
    await expect(firstRow).toHaveClass(/is-menu-selected/);
    const rowMenuRect = (await rowMenu.boundingBox())!;
    expect(rowMenuRect.x + rowMenuRect.width).toBeLessThanOrEqual(rowGripRect.x + 8);
    await expect(rowMenu.getByRole('menuitem', { name: /Edit property/ })).toBeVisible();
    await expect(rowMenu.getByRole('menuitem', { name: /Open in/ })).toBeVisible();
    await expect(rowMenu.getByRole('menuitem', { name: /Move to$/ })).toBeVisible();
    await page.keyboard.press('Escape');

    // 6) EX Table shares the EXACT same Notion Column Property Menu (Edit property, Change type, Freeze, Wrap, Insert left/right) & Row Gutter
    const exBlock = page.locator('.ex-table-block').first();
    await exBlock.scrollIntoViewIfNeeded();
    await exBlock.locator('.text-table-head-name', { hasText: 'Total' }).click();
    const exColMenu = page.getByRole('menu', { name: 'Total property menu' });
    await expect(exColMenu).toBeVisible();
    await expect(exColMenu.getByRole('menuitem', { name: 'Edit property' })).toBeVisible();
    await expect(exColMenu.getByRole('menuitem', { name: 'Change type' })).toBeVisible();
    await expect(exColMenu.getByRole('menuitem', { name: 'Insert left' })).toBeVisible();
    await expect(exColMenu.getByRole('menuitemcheckbox', { name: 'Wrap content' })).toBeVisible();
    await exColMenu.getByRole('menuitem', { name: 'Edit property' }).click();
    const exEditFlyout = page.getByRole('dialog', { name: 'Edit Total property' });
    await expect(exEditFlyout.getByRole('radio', { name: 'Ring', exact: true })).toBeVisible();
    await exEditFlyout.getByRole('radio', { name: 'Ring', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(exBlock.locator('.ex-number-visual.is-ring').first()).toBeVisible();

    // EX Table row menu has zero Move up / Move down buttons (vertical drag-and-drop instead)
    const exFirstRow = exBlock.locator('tbody tr').first();
    await exFirstRow.hover();
    await exFirstRow.locator('.table-row-grip-btn').click();
    const exRowMenu = page.locator('.text-table-row-menu');
    await expect(exRowMenu).toBeVisible();
    await expect(exRowMenu.getByText(/Move up|Move down/i)).toHaveCount(0);
    await expect(exRowMenu.getByRole('menuitem', { name: 'Insert row below', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // 10. EX Table toolbar-menu Rename opens distinct floating Rename popover with clickable icon button
    await exBlock.getByRole('button', { name: 'EX table menu' }).click();
    await page.getByRole('menu', { name: 'EX table menu' }).getByRole('menuitem', { name: 'Rename' }).click();
    const exRenameDialog = page.getByRole('dialog', { name: 'Rename EX table' });
    await expect(exRenameDialog).toBeVisible();
    await expect(exRenameDialog.getByRole('button', { name: 'Change icon' })).toBeVisible();
    await exRenameDialog.locator('.ws-rename-input').fill('Budget Sheet Q4');
    await page.keyboard.press('Enter');
    await expect(exRenameDialog).toHaveCount(0);
    await expect(exBlock.locator('.text-table-name')).toHaveText('Budget Sheet Q4');

    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
