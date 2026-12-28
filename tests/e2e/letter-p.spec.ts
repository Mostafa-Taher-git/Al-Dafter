import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter P — Property defaults (new rows prefilled) and
// Property visibility (hide a property in the current table view).
// The rest of P is documented in AZ_AUDIT Letter P.

async function openFormatsDb(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Defaults DB',
      pageId: null,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 200 },
        { id: 'status', name: 'Status', type: 'select', options: ['Todo', 'Done'] },
        { id: 'priority', name: 'Priority', type: 'text', width: 140 },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Existing row' }, { icon: '📄' });
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.database-row', { hasText: 'Defaults DB' }).click();
  await expect(page.locator('.data-table')).toBeVisible();
}

test('prefills new rows with property defaults', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFormatsDb(page);
    // Set a default on the Priority property via Edit property flyout.
    await page.locator('.data-table th .database-property').filter({ hasText: 'Priority' }).click();
    await page.getByRole('menu', { name: 'Priority property menu' }).getByRole('menuitem', { name: 'Edit property' }).click();
    const editFlyout = page.getByRole('dialog', { name: 'Edit Priority property' });
    await editFlyout.getByLabel('Default value').fill('High');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // New row inherits the default.
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect.poll(async () => page.locator('tr[data-row-id]').count()).toBe(2);
    const newCell = page.locator('tr[data-row-id]').last().locator('input[aria-label="Priority"]');
    await expect(newCell).toHaveValue('High');
    // Editing the default and creating another row picks up the new value.
    await page.locator('.data-table th .database-property').filter({ hasText: 'Priority' }).click();
    await page.getByRole('menu', { name: 'Priority property menu' }).getByRole('menuitem', { name: 'Edit property' }).click();
    await page.getByRole('dialog', { name: 'Edit Priority property' }).getByLabel('Default value').fill('Low');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect.poll(async () => page.locator('tr[data-row-id]').count()).toBe(3);
    await expect(page.locator('tr[data-row-id]').last().locator('input[aria-label="Priority"]')).toHaveValue('Low');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('hides a property in the current view and shows it again from View settings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFormatsDb(page);
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Priority' })).toBeVisible();
    // Hide it from the property menu.
    await page.locator('.data-table th .database-property').filter({ hasText: 'Priority' }).click();
    await page.getByRole('menu', { name: 'Priority property menu' }).getByRole('menuitem', { name: 'Hide', exact: true }).click();
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Priority' })).toHaveCount(0);
    await expect(page.locator('tr[data-row-id] input[aria-label="Priority"]')).toHaveCount(0);
    // Unhide from View settings.
    await page.getByRole('button', { name: 'View settings' }).click();
    const settings = page.getByRole('dialog', { name: 'View settings' });
    await expect(settings.getByText('Hidden properties')).toBeVisible();
    await settings.getByRole('button', { name: 'Priority' }).click();
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Priority' })).toBeVisible();
    await expect(page.locator('tr[data-row-id] input[aria-label="Priority"]').first()).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
