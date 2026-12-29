import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

interface Seeded {
  pageId: string;
  databaseId: string;
  targetPageId: string;
}

async function seedEmbeddedDatabase(page: Page): Promise<Seeded> {
  const seeded = await page.evaluate(async () => {
    const hostDetail = await window.alDafter.pages.create({ title: 'Host page', parentId: null });
    const host = hostDetail.page ?? hostDetail;
    const targetDetail = await window.alDafter.pages.create({ title: 'Move target root', parentId: null });
    const target = targetDetail.page ?? targetDetail;
    const database = await window.alDafter.databases.create({
      name: 'FU1C DB',
      pageId: host.id,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Title', type: 'text', width: 220 },
        { id: 'status', name: 'Status', type: 'select', options: ['Open', 'Done'] },
        { id: 'amount', name: 'Amount', type: 'number' },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Open', amount: 3 });
    return { pageId: host.id, databaseId: database.id, targetPageId: target.id };
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${seeded.pageId}"] .tree-page-link`).click();
  await expect(page.locator('.database-embedded-title h2')).toHaveText('FU1C DB');
  return seeded;
}

async function openTitleMenu(page: Page): Promise<void> {
  const grip = page.locator('.database-embedded-grip').first();
  await page.locator('.database-embedded-title').first().hover();
  await grip.click();
  await expect(page.getByRole('menu', { name: 'Database title menu' })).toBeVisible();
}

async function openCompactTitleMenu(page: Page): Promise<void> {
  await page.locator('.database-title-menu-button').click();
  await expect(page.getByRole('menu', { name: 'Database title menu' })).toBeVisible();
}

function titleMenu(page: Page) {
  return page.getByRole('menu', { name: 'Database title menu' });
}

test('database title menu: Notion structure, search, favorite/lock, duplicate, merge CSV, copy link', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-fu1c-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 950 });
    const seeded = await seedEmbeddedDatabase(page);

    // Inline ••• title button opens the compact 4-item title menu WITHOUT blue-selecting the entire database.
    await openCompactTitleMenu(page);
    const compactMenu = titleMenu(page);
    await expect(page.locator('.database-view')).not.toHaveClass(/is-menu-selected/);
    const compactLabels = await compactMenu.getByRole('menuitem').evaluateAll((items) => items.map((item) => (item.textContent ?? '').trim()));
    expect(compactLabels).toEqual(['View database', 'Edit title', 'Edit icon', 'Hide title']);
    await expect(compactMenu.getByRole('menuitem', { name: /Edit layout/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(compactMenu).toHaveCount(0);

    // Left ⋮⋮ block grip opens the full database block menu WITH blue target highlight.
    await openTitleMenu(page);
    const menu = titleMenu(page);
    await expect(page.locator('.database-view')).toHaveClass(/is-menu-selected/);
    await expect(menu).toContainText('Database ·');
    // Clean menu: no Search actions input, no Edit layout, no shortcut badges.
    await expect(menu.locator('input')).toHaveCount(0);
    await expect(menu.locator('kbd')).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: /Edit layout/ })).toHaveCount(0);
    for (const label of ['Turn into page', 'Edit icon', 'Add to Favorites', 'Lock', 'Rename', 'Merge with CSV', 'View database', 'Open as page', 'Open in new tab', 'Open in side peek', 'Copy link', 'Duplicate', 'Move to', 'Edit title', 'Delete', 'Hide title']) {
      await expect(menu.getByRole('menuitem', { name: new RegExp(`^${label}$`) }).first(), label).toBeVisible();
    }
    await expect(menu).toContainText('Last edited');
    await expect(menu).toContainText('Local user');

    // Hide title sits directly beneath Delete and above the Last edited footer.
    const menuLabels = await menu.getByRole('menuitem').evaluateAll((items) => items.map((item) => (item.textContent ?? '').trim()));
    expect(menuLabels.indexOf('Hide title')).toBe(menuLabels.indexOf('Delete') + 1);

    // Favorite toggles the host page and flips the label.
    await menu.getByRole('menuitem', { name: /Add to Favorites/ }).click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.favorite, seeded.pageId), { timeout: 15000 }).toBe(true);
    await openTitleMenu(page);
    await expect(titleMenu(page).getByRole('menuitem', { name: /Remove from Favorites/ })).toBeVisible();
    await titleMenu(page).getByRole('menuitem', { name: /Remove from Favorites/ }).click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.favorite, seeded.pageId), { timeout: 15000 }).toBe(false);

    // Lock toggles the host page lock.
    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: /^Lock$/ }).click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.locked, seeded.pageId), { timeout: 15000 }).toBe(true);
    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: /^Unlock$/ }).click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.locked, seeded.pageId), { timeout: 15000 }).toBe(false);

    // Copy link writes the host page link.
    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: /^Copy link$/ }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 15000 }).toContain(`#page=${seeded.pageId}`);

    // Duplicate flyout copies the database with its rows.
    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: /Duplicate/ }).click();
    await page.getByRole('menuitem', { name: /Duplicate with rows/ }).click();
    await expect.poll(async () => {
      const list = await page.evaluate(async () => window.alDafter.databases.list());
      return list.some((item) => item.name === 'FU1C DB (copy)');
    }, { timeout: 15000 }).toBe(true);
    const copyRowCount = await page.evaluate(async (name) => {
      const list = await window.alDafter.databases.list();
      const copy = list.find((item) => item.name === name);
      if (!copy) return -1;
      const detail = await window.alDafter.databases.get(copy.id);
      return detail.rows.length;
    }, 'FU1C DB (copy)');
    expect(copyRowCount).toBe(1);

    // Merge with CSV appends typed rows matched by header names.
    await page.locator('input[aria-label="Merge CSV file"]').setInputFiles({
      name: 'merge.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Title,Status,Amount\nGamma,Done,7\nDelta,Open,2\n', 'utf8'),
    });
    await expect.poll(async () => {
      const detail = await page.evaluate(async (id) => window.alDafter.databases.get(id), seeded.databaseId);
      const gamma = detail.rows.find((row) => row.cells.title === 'Gamma');
      return gamma ? [gamma.cells.status, gamma.cells.amount] : null;
    }, { timeout: 15000 }).toEqual(['Done', 7]);
    await expect.poll(async () => {
      const detail = await page.evaluate(async (id) => window.alDafter.databases.get(id), seeded.databaseId);
      return detail.rows.some((row) => row.cells.title === 'Delta');
    }, { timeout: 15000 }).toBe(true);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database title menu: Turn into page rebinds the database to a fresh page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-fu1c-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 950 });
    const seeded = await seedEmbeddedDatabase(page);

    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: /Turn into page/ }).click();

    await expect.poll(async () => {
      const detail = await page.evaluate(async (id) => window.alDafter.databases.get(id), seeded.databaseId);
      return detail.database.pageId && detail.database.pageId !== seeded.pageId ? detail.database.pageId : '';
    }, { timeout: 15000 }).not.toBe('');
    const newPageId = await page.evaluate(async (id) => (await window.alDafter.databases.get(id)).database.pageId, seeded.databaseId);
    expect(newPageId).toBeTruthy();
    const newPage = await page.evaluate(async (id) => (await window.alDafter.pages.get(id!)).page, newPageId);
    expect(newPage.title).toBe('FU1C DB');
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database title menu: Move to reparents the host page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-fu1c-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 950 });
    const seeded = await seedEmbeddedDatabase(page);

    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const targetItem = page.getByRole('menuitem', { name: /Move target root/ });
    await targetItem.evaluate((element) => element.scrollIntoView({ block: 'nearest' }));
    await targetItem.click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.parentId, seeded.pageId), { timeout: 15000 }).toBe(seeded.targetPageId);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database title menu: Delete confirms then permanently deletes the database', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-fu1c-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 950 });
    const seeded = await seedEmbeddedDatabase(page);

    await openTitleMenu(page);
    await titleMenu(page).getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Delete FU1C DB?');
    await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(async () => {
      const list = await page.evaluate(async () => window.alDafter.databases.list());
      return list.some((item) => item.id === seeded.databaseId);
    }, { timeout: 15000 }).toBe(false);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${seeded.pageId}"] .tree-page-link`).click();
    await expect(page.locator('.database-view')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
