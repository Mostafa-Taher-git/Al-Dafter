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
    await page.waitForSelector('.block-editor[contenteditable="true"]');
    await page.locator('.block-editor[contenteditable="true"]').press('Enter');
    await expect(page.locator('.block-editor')).toHaveCount(2);
    const block = page.locator('.block-editor[contenteditable="true"]').nth(1);
    await block.fill('/embed');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Web embed', exact: true }).click();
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
