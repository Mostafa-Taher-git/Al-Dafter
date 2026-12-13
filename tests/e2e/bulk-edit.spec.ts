import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter B — "Bulk edit multiple rows" (help/tables#bulk-edit-multiple-rows):
// hover checkboxes select rows (header = select all), the menu that appears
// edits one property across the whole selection.

test('selects rows with checkboxes and bulk-edits one property', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const databaseId = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Bulk edit DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'score', name: 'Score', type: 'number', width: 120 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo', score: 1 });
      await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Todo', score: 2 });
      await window.alDafter.databaseRows.add(database.id, { title: 'Gamma', status: 'Todo', score: 3 });
      return database.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Bulk edit DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Select all rows from the header checkbox → menu bar appears.
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await expect(page.locator('.bulk-edit-bar')).toBeVisible();
    await expect(page.locator('.bulk-edit-count')).toHaveText('3 selected');

    // Edit the Status property across the selection (help: "edit any of your
    // database properties for your selected rows").
    await page.getByRole('button', { name: 'Edit Status', exact: true }).click();
    await selectOption(page.getByLabel('Bulk edit value'), 'Done');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.locator('.bulk-edit-bar')).toHaveCount(0);

    let rows = await page.evaluate(async (id) => (await window.alDafter.databases.get(id)).rows, databaseId);
    expect(rows.map((row) => row.cells.status)).toEqual(['Done', 'Done', 'Done']);

    // Single-row selection: only that row changes.
    await page.getByRole('checkbox', { name: 'Select row Beta' }).check();
    await expect(page.locator('.bulk-edit-count')).toHaveText('1 selected');
    await page.getByRole('button', { name: 'Edit Score', exact: true }).click();
    await page.getByLabel('Bulk edit value').fill('42');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.locator('.bulk-edit-bar')).toHaveCount(0);

    rows = await page.evaluate(async (id) => (await window.alDafter.databases.get(id)).rows, databaseId);
    const byTitle = Object.fromEntries(rows.map((row) => [row.cells.title, row.cells.score]));
    expect(byTitle).toEqual({ Alpha: 1, Beta: 42, Gamma: 3 });

    // Clearing the selection keeps values untouched.
    await page.getByRole('checkbox', { name: 'Select all rows' }).check();
    await page.getByRole('button', { name: 'More bulk actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Clear selection', exact: true }).click();
    await expect(page.locator('.bulk-edit-bar')).toHaveCount(0);
    rows = await page.evaluate(async (id) => (await window.alDafter.databases.get(id)).rows, databaseId);
    expect(rows.map((row) => row.cells.score)).toEqual([1, 42, 3]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
