import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('external vault edits refresh the open GUI and mobile has no overflow', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const vault = Vault.open(dataDir);
    const created = vault.createPage({ title: 'صفحة من وكيل خارجي' });
    vault.insertBlocks(created.page.id, [{ kind: 'paragraph', content: '<p>تمت الإضافة من عملية أخرى.</p>' }]);
    vault.close();

    await expect(page.locator('.page-tree-row').filter({ hasText: 'صفحة من وكيل خارجي' })).toBeVisible();
    await page.locator('.page-tree-row').filter({ hasText: 'صفحة من وكيل خارجي' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('صفحة من وكيل خارجي');
    await expect(page.locator('.bn-inline-content').first()).toContainText('تمت الإضافة من عملية أخرى.');
    const external = Vault.open(dataDir);
    const current = external.getPage(created.page.id).page;
    external.updatePage(created.page.id, { title: 'Renamed external page', expectedRevision: current.revision });
    external.close();
    await expect(page.locator('.editor-title')).toHaveValue('Renamed external page');
    await expect(page.getByRole('tab', { name: /Renamed external page/ })).toHaveAttribute('aria-selected', 'true');
    const trashed = Vault.open(dataDir);
    trashed.trashPage(created.page.id);
    trashed.close();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await expect(page.getByRole('tab', { name: /Renamed external page/ })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const sizes = await page.evaluate(() => ({ width: innerWidth, scroll: document.body.scrollWidth }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.width);
    await expect(page.locator('.page-header-actions')).not.toContainText('Customize layout');
    await page.locator('[aria-label="More page actions"]').last().click();
    const sheet = page.getByRole('menu', { name: 'Page actions' });
    await expect(sheet).toBeVisible();
    const box = await sheet.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.y + box!.height).toBeLessThanOrEqual(844);
    await expect(sheet.getByRole('menuitem', { name: 'Customize layout' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await page.screenshot({ path: 'test-results/e2e-mobile.png', fullPage: true });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
