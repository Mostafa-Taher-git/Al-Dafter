import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter N — Number format options (percent / currency display
// on number columns). The rest of N is documented in AZ_AUDIT Letter N.

test('formats number columns as percent and currency', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Formats DB',
        pageId: null,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 200 },
          { id: 'amount', name: 'Amount', type: 'number', width: 140 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Invoice', amount: 1234.5 }, { icon: '🧾' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row', { hasText: 'Formats DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();
    const cell = page.locator('tr[data-row-id] input[aria-label="Amount"]');
    await expect(cell).toHaveValue('1234.5');

    // Percent format
    await page.locator('.data-table th .database-property').filter({ hasText: 'Amount' }).click();
    const editor = page.getByRole('dialog', { name: 'Property settings' });
    await selectOption(editor.getByLabel('Number format'), 'percent');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(cell).toHaveValue('1234.5%');

    // Currency format
    await page.locator('.data-table th .database-property').filter({ hasText: 'Amount' }).click();
    await selectOption(page.getByRole('dialog', { name: 'Property settings' }).getByLabel('Number format'), 'currency');
    await page.getByRole('dialog', { name: 'Property settings' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(cell).toHaveValue('$1,234.5');

    // Focusing the cell reveals the raw number for editing.
    await cell.click();
    await expect(cell).toHaveValue('1234.5');
    await page.keyboard.press('Escape');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
