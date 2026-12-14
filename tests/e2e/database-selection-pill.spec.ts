import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

async function seedAndOpen(page: import('./helpers.js').Page): Promise<void> {
  const seeded = await page.evaluate(async () => {
    const hostDetail = await window.alDafter.pages.create({ title: 'Pill host page', parentId: null });
    const host = hostDetail.page ?? hostDetail;
    const database = await window.alDafter.databases.create({
      name: 'Pill DB',
      pageId: host.id,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Title', type: 'text', width: 220 },
        { id: 'status', name: 'Status', type: 'select', options: ['Open', 'Done'] },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Open' });
    await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done' });
    return host.id;
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  if ((page.viewportSize()?.width ?? 1280) <= 760) {
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.waitForTimeout(400);
  }
  await page.locator(`.page-tree-row[data-page-id="${seeded}"] .tree-page-link`).click();
  await expect(page.locator('.database-embedded-title h2')).toHaveText('Pill DB');
  await expect(page.locator('.data-table tbody tr').first()).toBeVisible();
}

async function expectPillAboveTable(page: import('./helpers.js').Page): Promise<void> {
  const pill = page.locator('.database-selection-pill');
  await expect(pill).toBeVisible();
  await expect(pill).toContainText('1 selected');
  const pillBox = await pill.boundingBox();
  const scrollerBox = await page.locator('.table-scroll').first().boundingBox();
  const tableBox = await page.locator('.data-table').first().boundingBox();
  expect(pillBox, 'pill box').toBeTruthy();
  expect(scrollerBox, 'scroller box').toBeTruthy();
  expect(tableBox, 'table box').toBeTruthy();
  // The pill's bottom edge sits at or above the table's top edge (+4px slack),
  // so the pinned header can never slide over it.
  expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(tableBox!.y + 4);
  expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(scrollerBox!.y + 4);
  const pillZ = await pill.evaluate((element) => getComputedStyle(element).zIndex);
  expect(Number(pillZ)).toBeGreaterThan(2);
}

test('database selection pill floats above the table at desktop width', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pill-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 950 });
    await seedAndOpen(page);

    // Hover reveals the first row checkbox; click it to select the row.
    const row = page.locator('.data-table tbody tr').first();
    await row.hover();
    await row.locator('.table-select-cell input[type="checkbox"]').click();
    await expectPillAboveTable(page);

    // Clearing the selection via the pill's own menu removes it.
    await page.getByRole('button', { name: 'More bulk actions' }).click();
    await page.getByRole('menuitem', { name: /Clear selection/ }).click();
    await expect(page.locator('.database-selection-pill')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database selection pill floats above the table at mobile width', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pill-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await seedAndOpen(page);

    const checkbox = page.locator('.data-table tbody tr').first().locator('.table-select-cell input[type="checkbox"]');
    await checkbox.evaluate((element) => (element as HTMLInputElement).click());
    await expectPillAboveTable(page);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
