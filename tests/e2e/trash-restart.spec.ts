import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('a trashed page survives a cold restart, shows in Trash and deletes forever', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-trash-restart-'));
  let app: ElectronApplication | undefined;
  try {
    let launched = await launch(dataDir);
    app = launched.app;
    let page: Page = launched.page;
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Restart trash target' })).page.id);
    await page.evaluate(async (id) => { await window.alDafter.pages.trash(id); }, pageId);
    await app.close();
    app = undefined;

    // Cold restart: the Trash view must still list the trashed page.
    launched = await launch(dataDir);
    app = launched.app;
    page = launched.page;
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await expect(page.locator('.trash-view')).toBeVisible();
    const row = page.locator('.trash-row').filter({ hasText: 'Restart trash target' });
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: 'Delete', exact: true }).click();
    await row.getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.locator('.trash-row').filter({ hasText: 'Restart trash target' })).toHaveCount(0);
    expect(await page.evaluate(async () => (await window.alDafter.pages.list(true)).some((item) => item.title === 'Restart trash target'))).toBe(false);
    await expect(page.locator('.page-tree-row').filter({ hasText: 'Restart trash target' })).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
