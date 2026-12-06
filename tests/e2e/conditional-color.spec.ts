import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter C — "Conditional color" (help/database-properties#conditional-color):
// View settings → New color setting → property + rule + page background color,
// Apply to = Row or Property (table only).

const RED_DARK = 'rgb(73, 49, 44)'; // measured palette red/bgDark #49312c (Batch 7)
const BLUE_DARK = 'rgb(36, 57, 74)'; // measured palette blue/bgDark #24394a

test('colors rows and property cells by conditional rules', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Color DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
      });
      const alpha = await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo' });
      const beta = await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done' });
      return { alpha: alpha.id, beta: beta.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Color DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    const row = (id: string) => page.locator(`.data-table tbody tr[data-row-id="${id}"]`);
    const betaRow = row(ids.beta);
    const alphaRow = row(ids.alpha);

    // View settings → Conditional color → New color setting (row rule).
    await page.getByRole('button', { name: 'View settings' }).click();
    await expect(page.getByRole('dialog', { name: 'View settings' })).toBeVisible();
    await page.getByRole('button', { name: 'New color setting' }).click();
    await selectOption(page.getByLabel('Color by property 1'), 'status');
    await selectOption(page.getByLabel('Color rule 1'), 'is');
    await page.getByLabel('Color rule value 1').fill('Done');
    await page.getByRole('group', { name: 'Page background color 1' }).getByRole('button', { name: 'red' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'View settings' })).toHaveCount(0);

    await expect.poll(() => betaRow.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(RED_DARK);
    await expect.poll(() => alphaRow.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(RED_DARK);

    // Apply to Property (table only): tint just the Status cell.
    await page.getByRole('button', { name: 'View settings' }).click();
    await selectOption(page.getByLabel('Apply to 1'), 'property');
    await page.getByRole('group', { name: 'Page background color 1' }).getByRole('button', { name: 'blue' }).click();
    await page.keyboard.press('Escape');

    await expect.poll(() => betaRow.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(BLUE_DARK);
    await expect.poll(() => betaRow.locator('td[data-column-id="status"]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(BLUE_DARK);

    // The rule persists on the view (reload keeps it).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Color DB' }).click();
    await expect.poll(() => row(ids.beta).locator('td[data-column-id="status"]').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(BLUE_DARK);

    // Delete the setting → no tint left.
    await page.getByRole('button', { name: 'View settings' }).click();
    await page.getByRole('button', { name: 'Delete color setting' }).click();
    await expect(page.getByRole('button', { name: 'New color setting' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => row(ids.beta).locator('td[data-column-id="status"]').evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(BLUE_DARK);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
