import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter F — three implemented gaps:
//  1. Find in page (help/search#search-in-a-page): cmd/ctrl+F window.
//  2. Freeze columns (help/views-filters-and-sorts#freeze-column): column
//     menu → Freeze up to column / Unfreeze column.
//  3. Feed view (help/feeds): stacked cards + Property visibility.

test('opens find in page with cmd/ctrl+F and cycles matches', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.locator('.bn-inline-content').first().fill('needle in a haystack, another needle here');

    await page.keyboard.press('Control+f');
    const find = page.getByRole('search', { name: 'Find in page' });
    await expect(find).toBeVisible();
    await find.getByLabel('Find in page').fill('needle');
    await expect(find.locator('.find-count')).toHaveText('1/2');
    await find.getByRole('button', { name: 'Next match' }).click();
    await expect(find.locator('.find-count')).toHaveText('2/2');
    await find.getByRole('button', { name: 'Previous match' }).click();
    await expect(find.locator('.find-count')).toHaveText('1/2');

    // Escape closes the window.
    await find.getByLabel('Find in page').press('Escape');
    await expect(find).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('freezes table columns up to a chosen column and unfreezes them', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Freeze DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 200 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'date', name: 'Due', type: 'date' },
          { id: 'notes', name: 'Notes', type: 'text', width: 260 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'First', status: 'Todo' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Freeze DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Freeze up to the Status column (prefix: Name + Status).
    await page.locator('.data-table th .database-property', { hasText: 'Status' }).click();
    const propMenu = page.getByRole('menu', { name: 'Status property menu' });
    await expect(propMenu).toBeVisible();
    await propMenu.getByRole('menuitem', { name: 'Freeze', exact: true }).click();
    await expect(propMenu).toHaveCount(0);

    const nameHeader = page.locator('.data-table thead th', { hasText: 'Name' }).first();
    const statusHeader = page.locator('.data-table thead th', { hasText: 'Status' }).first();
    const notesHeader = page.locator('.data-table thead th', { hasText: 'Notes' }).first();
    await expect(nameHeader).toHaveClass(/is-frozen/);
    await expect(statusHeader).toHaveClass(/is-frozen/);
    await expect(notesHeader).not.toHaveClass(/is-frozen/);
    await expect.poll(() => nameHeader.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
    // Frozen prefix starts at the left edge; the second frozen column offsets by
    // the first column's width.
    const left = await statusHeader.evaluate((el) => getComputedStyle(el).left);
    expect(Number.parseFloat(left)).toBeGreaterThan(0);

    // Unfreeze via the (now frozen) Status column menu.
    await page.locator('.data-table th .database-property', { hasText: 'Status' }).click();
    await page.getByRole('menu', { name: 'Status property menu' }).getByRole('menuitem', { name: 'Unfreeze column', exact: true }).click();
    await expect(nameHeader).not.toHaveClass(/is-frozen/);
    await expect(statusHeader).not.toHaveClass(/is-frozen/);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('adds a feed view with stacked cards and property visibility', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Feed DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'notes', name: 'Notes', type: 'text', width: 240 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Update one', status: 'Todo', notes: 'First post body' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Update two', status: 'Done', notes: 'Second post body' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Feed DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Add view → Feed.
    await page.getByRole('button', { name: 'Add view' }).click();
    await page.getByRole('button', { name: 'Add feed view' }).click();
    await expect(page.locator('.feed-view')).toBeVisible();
    await expect(page.locator('.feed-card')).toHaveCount(2);
    const first = page.locator('.feed-card').first();
    await expect(first).toContainText('Update one');
    await expect(first.locator('.feed-card-property-name', { hasText: 'Notes' })).toBeVisible();
    await expect(first.locator('.database-input').first()).toHaveValue('First post body');

    // View settings → Property visibility: hide Notes.
    await page.getByRole('button', { name: 'View settings' }).click();
    const settings = page.getByRole('dialog', { name: 'View settings' });
    await expect(settings.locator('.color-popover-heading', { hasText: 'Property visibility' })).toBeVisible();
    await settings.getByLabel('Show property Notes').uncheck();
    await page.keyboard.press('Escape');
    await expect(first.locator('.feed-card-property-name', { hasText: 'Notes' })).toHaveCount(0);
    await expect(first.locator('.feed-card-property-name', { hasText: 'Status' })).toHaveCount(1);
    await expect(first).toContainText('Update one');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
