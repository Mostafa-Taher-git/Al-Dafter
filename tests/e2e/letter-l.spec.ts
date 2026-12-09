import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, seedSprint5Database, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter L — Library (all-pages view), locked database views,
// and Loom embeds (Web embed renders share links as inline iframes).

async function openLetterLPage(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    await window.alDafter.pages.create({ title: 'Letter L page' });
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.page-tree-row').filter({ hasText: 'Letter L page' }).click();
  await expect(page.locator('.editor-title')).toHaveValue('Letter L page');
  await page.locator('.editor-title').press('Enter');
  await page.waitForSelector('.bn-inline-content');
  await page.locator('.bn-inline-content').first().click();
    await page.keyboard.press('Enter');
  await expect(page.locator('.bn-inline-content').nth(1)).toBeVisible();
}

test('opens the Library from the sidebar with search', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Alpha notes' });
      await window.alDafter.pages.create({ title: 'Beta report' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    const view = page.locator('section.library-view[aria-label="Library"]');
    await expect(view).toBeVisible();
    await expect(view.getByRole('heading', { name: 'Library' })).toBeVisible();
    const rows = view.locator('.library-row');
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    await view.getByRole('button', { name: 'Search', exact: true }).click();
    const search = view.getByLabel('Search library');
    await search.fill('Alpha');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('Alpha notes');
    await search.fill('zzz-no-such-page');
    await expect(view.getByText('No pages match')).toBeVisible();
    await search.fill('');
    await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(2);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('locks a database view so filter and sort are frozen until unlocked', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await seedSprint5Database(page);
    await page.locator('.database-row', { hasText: 'Sprint 5 DB' }).click();
    await expect(page.locator('.database-view')).toBeVisible();
    await page.getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('button', { name: 'Lock current view' }).click();
    // Locked view: filter popover shows the lock notice, not the controls.
    await page.getByRole('button', { name: 'Filter rows' }).click();
    await expect(page.getByText('This view is locked.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear filters' })).toBeHidden();
    // Sort popover is gated too.
    await page.getByRole('button', { name: 'Sort rows' }).click();
    await expect(page.getByText('This view is locked.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add sort' })).toBeHidden();
    // Unlock from the notice and the controls return.
    await page.getByRole('button', { name: 'Unlock view' }).click();
    await page.getByRole('button', { name: 'Filter rows' }).click();
    await expect(page.getByText('This view is locked.')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Clear filters' })).toBeVisible();
    // The view menu toggle reflects the unlocked state again.
    await page.getByRole('button', { name: 'Add view' }).click();
    await expect(page.getByRole('button', { name: 'Lock current view' })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('renders Loom share links as inline loom.com/embed iframes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterLPage(page);
    const block = page.locator('.bn-inline-content').nth(1);
    await block.click();
    await page.keyboard.type('/embed');
    const menu = page.locator('.bn-suggestion-menu');
    await expect(menu).toBeVisible();
    await menu.locator('.bn-suggestion-menu-item').filter({ hasText: 'Web embed' }).first().click();
    const input = page.getByRole('textbox', { name: 'Web embed URL' });
    await input.fill('https://www.loom.com/share/AbC123xyZ9');
    await expect(page.locator('iframe.embed-iframe[src="https://www.loom.com/embed/AbC123xyZ9"]')).toBeVisible();
    // Non-Loom links keep the generic preview (no Loom iframe).
    await input.fill('https://example.com/docs');
    await expect(page.locator('iframe.embed-iframe')).toHaveCount(0);
    await expect(page.getByText('Web embed preview')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
