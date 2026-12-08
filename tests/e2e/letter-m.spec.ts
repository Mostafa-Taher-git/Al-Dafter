import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter M — Map embeds (Google Maps) and Miro embeds
// (the rest of M is documented in AZ_AUDIT Letter M).

async function openEmbedBlock(page: import('@playwright/test').Page): Promise<import('@playwright/test').Locator> {
  await page.evaluate(async () => {
    await window.alDafter.pages.create({ title: 'Letter M page' });
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.page-tree-row').filter({ hasText: 'Letter M page' }).click();
  await expect(page.locator('.editor-title')).toHaveValue('Letter M page');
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
  return page.getByRole('textbox', { name: 'Web embed URL' });
}

test('embeds Google Maps links as a maps.google.com iframe', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const input = await openEmbedBlock(page);
    await input.fill('https://www.google.com/maps/search/?api=1&query=Cairo');
    await expect(page.locator('iframe.embed-iframe[src*="maps.google.com/maps?q=Cairo"]')).toBeVisible();
    // Place URLs work too.
    await input.fill('https://www.google.com/maps/place/Cairo+Governorate');
    await expect(page.locator('iframe.embed-iframe[src*="maps.google.com/maps?q=Cairo"]')).toBeVisible();
    // Non-map URLs fall back to the generic preview.
    await input.fill('https://example.com/docs');
    await expect(page.locator('iframe.embed-iframe')).toHaveCount(0);
    await expect(page.getByText('Web embed preview')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('embeds Miro board links as a miro.com live-embed iframe', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const input = await openEmbedBlock(page);
    await input.fill('https://miro.com/app/board/uXjVItestBoard42/');
    await expect(page.locator('iframe.embed-iframe[src="https://miro.com/app/live-embed/uXjVItestBoard42"]')).toBeVisible();
    await input.fill('https://example.org/other');
    await expect(page.locator('iframe.embed-iframe')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
