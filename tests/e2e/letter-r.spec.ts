import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter R — Recent pages (sidebar MRU list, persisted).
// The rest of R is documented in AZ_AUDIT Letter R.

test('lists recently opened pages in the sidebar and keeps them after reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Recent Alpha' });
      await window.alDafter.pages.create({ title: 'Recent Beta' });
      await window.alDafter.pages.create({ title: 'Recent Gamma' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    // Open Alpha, then Beta — Beta should be first (MRU).
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Recent Alpha' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Recent Alpha');
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Recent Beta' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Recent Beta');
    const recents = page.locator('section[aria-label="Recent pages"]');
    await expect(recents).toBeVisible();
    const rows = recents.locator('.recents-row');
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    await expect(rows.nth(0)).toContainText('Recent Beta');
    await expect(rows.nth(1)).toContainText('Recent Alpha');
    // Recents persist across reload (localStorage MRU).
    await page.reload();
    await page.waitForSelector('.app-shell');
    const afterReload = page.locator('section[aria-label="Recent pages"] .recents-row');
    await expect(page.locator('section[aria-label="Recent pages"]')).toBeVisible();
    await expect(afterReload.filter({ hasText: 'Recent Beta' })).toHaveCount(1);
    await expect(afterReload.filter({ hasText: 'Recent Alpha' })).toHaveCount(1);
    // Clicking a recent opens that page.
    await afterReload.filter({ hasText: 'Recent Alpha' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Recent Alpha');
    // Opening Gamma moves it to the front.
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Recent Gamma' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Recent Gamma');
    await expect(page.locator('section[aria-label="Recent pages"] .recents-row').nth(0)).toContainText('Recent Gamma');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
