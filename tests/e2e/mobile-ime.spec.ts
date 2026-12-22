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
    await page.setViewportSize({ width: 390, height: 844 });
    // Strict landing-page policy starts on Home; open a page to test IconPicker & editor under IME.
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.locator('.tree-page-link').first().click();
    await expect(page.locator('.editor-page')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 380 });
    await expect.poll(async () => page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }))).toEqual({ w: 390, h: 380 });

    const expectFitsAboveKeyboard = async (selector: string): Promise<void> => {
      await expect(async () => {
        const box = await page.locator(selector).first().boundingBox();
        expect(box, selector).toBeTruthy();
        expect(box!.y, `${selector} top`).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height, `${selector} bottom`).toBeLessThanOrEqual(380);
      }).toPass({ timeout: 5000 });
    };

    const expectScrollableResults = async (selector: string): Promise<void> => {
      await expect(page.locator(selector)).toBeVisible();
      await expect(async () => {
        const box = await page.locator(selector).boundingBox();
        expect(box, selector).toBeTruthy();
        expect(box!.width, `${selector} full width`).toBeGreaterThanOrEqual(300);
        expect(box!.height, `${selector} visible height`).toBeGreaterThanOrEqual(100);
      }).toPass({ timeout: 5000 });
    };

    // Search while typing.
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search workspace' })).toBeVisible();
    const searchInput = page.getByRole('textbox', { name: 'Search pages' });
    await searchInput.fill('0ok');
    await expect(searchInput).toHaveValue('0ok');
    await expectFitsAboveKeyboard('.search-dialog');
    await expectScrollableResults('.search-results');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Search workspace' })).toHaveCount(0);

    // New Tab while typing.
    await page.keyboard.press('Control+t');
    await expect(page.getByRole('dialog', { name: 'Open in new tab' })).toBeVisible();
    const newTabInput = page.getByPlaceholder('Open in new tab...');
    await newTabInput.fill('0ok');
    await expect(newTabInput).toHaveValue('0ok');
    await expectFitsAboveKeyboard('.new-tab-dialog');
    await expectScrollableResults('.new-tab-results');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Open in new tab' })).toHaveCount(0);

    // Icon picker must not summon the keyboard and must stay fully visible.
    const iconTrigger = page.locator('.page-icon-button').first();
    if (await iconTrigger.count()) await iconTrigger.click();
    else {
      await page.locator('.editor-header').hover();
      await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    }
    const picker = page.locator('.icon-picker');
    await expect(picker).toBeVisible();
    await expectFitsAboveKeyboard('.icon-picker');
    await expect(page.locator('.icon-picker-grid').first()).toBeVisible();
    await expect(page.locator('.icon-picker-bottom-bar')).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).not.toBe('Filter icons');
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);

    // BlockNote formatting toolbar never shows for a collapsed cursor on mobile.
    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await expect(page.locator('.bn-editor')).toBeFocused();
    await expect(page.locator('.bn-formatting-toolbar')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile IME composition and reload preserve composed Arabic text without data loss', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-ime-compose-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    const targetLink = page.locator('.tree-page-link').first();
    const targetTitle = (await targetLink.textContent())?.trim() || 'New page';
    await targetLink.click();

    const editor = page.locator('.bn-editor').first();
    await expect(editor).toBeVisible();
    await page.locator('.bn-inline-content').first().click();
    await expect(editor).toBeFocused();

    // Simulate mobile soft-keyboard IME composition (compositionstart -> insertText -> compositionend)
    // followed by a blur, verifying persistence across a full reload.
    const composedText = 'ملاحظة اختبار عربية IME';
    await page.evaluate((text) => {
      const target = document.querySelector('.bn-editor');
      if (!target) throw new Error('Missing .bn-editor');
      target.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
      document.execCommand('insertText', false, text);
      target.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: text }));
      (target as HTMLElement).blur();
    }, composedText);

    await expect(page.locator('.bn-editor')).toContainText(composedText);
    // Allow debounced save to settle, then reload and re-open the page to confirm persistence.
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.locator('.tree-page-link').filter({ hasText: targetTitle }).first().click();
    await expect(page.locator('.bn-editor')).toContainText(composedText, { timeout: 10000 });
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
