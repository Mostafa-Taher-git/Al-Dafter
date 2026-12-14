import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

/**
 * The soft keyboard shrinks the visual viewport to roughly 390x380 on a
 * 390x844 phone. Playwright cannot shrink visualViewport alone, so these
 * tests run at the IME-shrunk size and assert every fixed surface fits above
 * the keyboard with its scrollable content still visible.
 */
test('IME-shrunk viewport keeps Search, New Tab and the IconPicker usable', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-ime-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 390, height: 380 });
    await page.waitForTimeout(300);

    const fits = async (selector: string): Promise<void> => {
      const box = await page.locator(selector).first().boundingBox();
      expect(box, selector).toBeTruthy();
      expect(box!.y, `${selector} top`).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height, `${selector} bottom`).toBeLessThanOrEqual(380);
    };

    // Search while typing.
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search workspace' })).toBeVisible();
    await page.getByRole('textbox', { name: 'Search pages' }).fill('0ok');
    await page.waitForTimeout(400);
    await fits('.search-dialog');
    await expect(page.locator('.search-results')).toBeVisible();
    const searchResultsBox = await page.locator('.search-results').boundingBox();
    expect(searchResultsBox!.width, 'search-results full width').toBeGreaterThanOrEqual(300);
    expect(searchResultsBox!.height, 'search-results visible height').toBeGreaterThanOrEqual(100);
    await page.keyboard.press('Escape');

    // New Tab while typing.
    await page.keyboard.press('Control+t');
    await expect(page.getByRole('dialog', { name: 'Open in new tab' })).toBeVisible();
    await page.getByPlaceholder('Open in new tab...').fill('0ok');
    await page.waitForTimeout(400);
    await fits('.new-tab-dialog');
    await expect(page.locator('.new-tab-results')).toBeVisible();
    const newTabResultsBox = await page.locator('.new-tab-results').boundingBox();
    expect(newTabResultsBox!.width, 'new-tab-results full width').toBeGreaterThanOrEqual(300);
    expect(newTabResultsBox!.height, 'new-tab-results visible height').toBeGreaterThanOrEqual(100);
    await page.keyboard.press('Escape');

    // Icon picker must not summon the keyboard and must stay fully visible.
    const iconTrigger = page.locator('.page-icon-button').first();
    if (await iconTrigger.count()) await iconTrigger.click();
    else {
      await page.locator('.editor-header').hover();
      await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    }
    const picker = page.locator('.icon-picker');
    await expect(picker).toBeVisible();
    await fits('.icon-picker');
    await expect(page.locator('.icon-picker-grid').first()).toBeVisible();
    await expect(page.locator('.icon-picker-bottom-bar')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).not.toBe('Filter icons');
    await page.keyboard.press('Escape');

    // BlockNote formatting toolbar never shows for a collapsed cursor on mobile.
    await page.locator('.bn-inline-content').first().click();
    await page.waitForTimeout(200);
    await expect(page.locator('.bn-formatting-toolbar')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
