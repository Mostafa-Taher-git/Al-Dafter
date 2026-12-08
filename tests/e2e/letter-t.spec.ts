import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter T — Typeform embeds (survey iframes in Web embed).
// The rest of T is documented in AZ_AUDIT Letter T.

test('embeds Typeform survey links as an iframe', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Letter T page' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Letter T page' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Letter T page');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.press('Enter');
    await expect(page.locator('.bn-inline-content').nth(1)).toBeVisible();
    const block = page.locator('.bn-inline-content').nth(1);
    await block.click();
    await page.keyboard.type('/embed');
    const menu = page.locator('.bn-suggestion-menu');
    await expect(menu).toBeVisible();
    await menu.locator('.bn-suggestion-menu-item').filter({ hasText: 'Web embed' }).first().click();
    const input = page.getByRole('textbox', { name: 'Web embed URL' });
    await input.fill('https://form.typeform.com/to/AbC123xy');
    await expect(page.locator('iframe.embed-iframe[src="https://form.typeform.com/to/AbC123xy"]')).toBeVisible();
    // Non-Typeform URLs keep the generic preview.
    await input.fill('https://example.org/survey');
    await expect(page.locator('iframe.embed-iframe')).toHaveCount(0);
    await expect(page.getByText('Web embed preview')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
