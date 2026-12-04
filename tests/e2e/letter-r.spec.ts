import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter R — owner ruling (2026-12-04): the Recents list is removed
// from the sidebar. Recent-page tracking stays internal; navigation uses the page tree.

test('sidebar has no Recents section while all pages remain navigable', async () => {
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

    await expect(page.locator('section[aria-label="Recent pages"]')).toHaveCount(0);
    await expect(page.locator('.sidebar-recents')).toHaveCount(0);
    await expect(page.locator('.sidebar')).not.toContainText('Recents');

    for (const title of ['Recent Alpha', 'Recent Beta', 'Recent Gamma']) {
      await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: title }).click();
      await expect(page.locator('.editor-title')).toHaveValue(title);
    }
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('section[aria-label="Recent pages"]')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
