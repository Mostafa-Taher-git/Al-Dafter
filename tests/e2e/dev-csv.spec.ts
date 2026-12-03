import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter D: Database export to CSV (help/export-your-content),
// Duplicate view (help/views-filters-and-sorts), Developer Mode
// (help/turn-on-developer-mode-to-use-developer-tools-in-notion).

test('exports the current database view as CSV', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'CSV DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'CSV DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    await page.getByRole('button', { name: 'More database actions' }).click();
    await page.getByRole('button', { name: 'Export view as CSV' }).click();
    // The popover closes after handing the CSV to the browser download path
    // (file content itself is covered by tests/csv-export.test.ts).
    await expect(page.getByRole('button', { name: 'Export view as CSV' })).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('duplicates the current view with its settings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'View DB', pageId: null, viewType: 'table',
        columns: [{ id: 'title', name: 'Name', type: 'text', width: 220 }],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'View DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    await expect(page.locator('.view-tab')).toHaveCount(1);
    await page.getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('button', { name: 'Duplicate current view' }).click();
    await expect(page.locator('.view-tab')).toHaveCount(2);
    await expect(page.locator('.view-tab.is-active')).toHaveText(/Table copy/);

    // The copy is a real persisted view (survives reload).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'View DB' }).click();
    await expect(page.locator('.view-tab')).toHaveCount(2);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Developer Mode shows the ID bar and copy-ID block action', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('.editor-title')).toBeVisible();
    await expect(page.locator('.dev-bar')).toHaveCount(0);

    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await page.getByRole('switch', { name: 'Turn on Developer Mode' }).click();
    await expect(page.getByRole('switch', { name: 'Turn on Developer Mode' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Close settings' }).click();

    const bar = page.locator('.dev-bar');
    await expect(bar).toBeVisible();
    const pageId = (await bar.locator('code').textContent())?.trim() ?? '';
    expect(pageId.length).toBeGreaterThan(10);
    await bar.getByRole('button', { name: 'Copy' }).click();
    await expect(page.getByText('Page ID copied.')).toBeVisible();

    // Block actions gain "Copy block ID".
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Dev block');
    await page.keyboard.press('Escape');
    const first = page.locator('.page-blocks > .page-block').first();
    await first.hover();
    await first.locator('.block-handle').evaluate((element) => (element as HTMLButtonElement).click());
    const menu = page.locator('.block-action-menu').first();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Copy block ID', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');

    // Turning it off hides the bar again (local per-device setting).
    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await page.getByRole('switch', { name: 'Turn on Developer Mode' }).click();
    await page.getByRole('button', { name: 'Close settings' }).click();
    await expect(page.locator('.dev-bar')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
