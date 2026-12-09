import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, seedSprint5Database, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// Batch 1 table parity geometry, measured from the public Notion reference
// (`.parity/ref/notion/recipes2-measured.json`, recipes-themes-measured.json) at
// 1440x900 and 1280x800. Every expected value carries its evidence type in REVIEW.md.

const CHIP_DARK = 'rgba(255, 255, 243, 0.082)';
const CHIP_LIGHT = 'rgba(42, 28, 0, 0.07)';

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
  test(`table view parity geometry at ${viewport.width}x${viewport.height}`, async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      await page.setViewportSize(viewport);
      await seedSprint5Database(page);
      const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
      await databaseRow.click();
      await expect(page.locator('.data-table')).toBeVisible();

      // --- header (DOM) ---
      const header = page.locator('.data-table th:has(.database-property)').first();
      expect(await header.evaluate((el) => getComputedStyle(el).height)).toBe('36px');
      expect(await header.evaluate((el) => getComputedStyle(el).borderBottomColor)).toBe(CHIP_DARK);
      expect(await header.evaluate((el) => getComputedStyle(el).borderBottomWidth)).toBe('1px');
      expect(await header.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('400');
      expect(await header.evaluate((el) => getComputedStyle(el).cursor)).toBe('text');
      expect(await header.evaluate((el) => getComputedStyle(el).borderRightWidth)).toBe('0px');
      const iconBox = await header.locator('.database-property-icon svg').boundingBox();
      expect(iconBox?.width).toBeCloseTo(18, 0);
      expect(iconBox?.height).toBeCloseTo(18, 0);
      await expect(header.getByRole('button', { name: 'Name', exact: true })).toBeVisible();

      // header hover fill = --hover token (rgba(255,255,255,0.0549); Chrome serializes 0.055) (DOM)
      await header.hover();
      await expect.poll(() => header.locator('.database-property').evaluate((el) => getComputedStyle(el).backgroundColor))
        .toContain('0.055');

      // --- rows/cells (DOM + PIXEL reference) ---
      const firstRow = page.locator('.data-table tbody tr[data-row-id]').first();
      expect((await firstRow.boundingBox())?.height).toBeCloseTo(38, 0);
      const firstCell = firstRow.locator('td.title-cell');
      expect(await firstCell.evaluate((el) => getComputedStyle(el).height)).toBe('38px');
      expect(await firstCell.evaluate((el) => getComputedStyle(el).borderRightColor)).toBe(CHIP_DARK);
      expect(await firstCell.evaluate((el) => getComputedStyle(el).borderBottomColor)).toBe(CHIP_DARK);
      expect(await firstCell.evaluate((el) => getComputedStyle(el).fontSize)).toBe('16px');
      expect(await firstCell.evaluate((el) => getComputedStyle(el).paddingLeft)).toBe('10px');

      // row hover: no fill (DOM, PUBLIC-PAGE PROVISIONAL)
      await firstRow.hover();
      expect(await firstRow.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');

      // --- OPEN pill on title-cell hover (DOM + PIXEL reference) ---
      const titleCell = page.locator('.data-table tbody tr[data-row-id] .title-cell').first();
      await titleCell.hover();
      const openPill = titleCell.locator('.row-quick-open');
      await expect(openPill).toBeVisible();
      await expect(openPill).toHaveAttribute('aria-label', 'Open in side peek');
      const pillBox = await openPill.boundingBox();
      const cellBox = await titleCell.boundingBox();
      expect(pillBox?.width).toBeCloseTo(69.3, 1);
      expect(pillBox?.height).toBeCloseTo(24, 0);
      expect(((cellBox?.x ?? 0) + (cellBox?.width ?? 0)) - ((pillBox?.x ?? 0) + (pillBox?.width ?? 0))).toBeCloseTo(5, 0);
      expect(await openPill.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(32, 32, 32)');
      expect(await openPill.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('6px');
      const face = openPill.locator('.row-quick-face');
      expect(await face.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(38, 38, 38)');
      expect(await face.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('4px');
      expect(await face.evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');
      expect(await face.evaluate((el) => getComputedStyle(el).textTransform)).toBe('uppercase');
      await expect(face).toHaveText(/open/i);
      const faceBox = await face.boundingBox();
      expect(faceBox?.width).toBeCloseTo(65.3, 1);
      expect(faceBox?.height).toBeCloseTo(20, 0);

      // OPEN pill opens the side peek (force side regardless of view config)
      await openPill.click();
      const sidePeek = page.getByRole('region', { name: 'Side Peek' });
      await expect(sidePeek).toBeVisible();
      await expect(sidePeek.locator('.editor-title')).toHaveValue('Alpha');
      await sidePeek.getByRole('button', { name: 'Close peek', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Side Peek' })).toHaveCount(0);

      // --- number column: right align + copy button ---
      await page.getByRole('button', { name: 'Add property', exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Property settings' });
      await editor.getByLabel('Property name').fill('Score');
      await selectOption(editor.getByLabel('Property type'), 'number');
      await editor.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.locator('.data-table th').getByRole('button', { name: 'Score', exact: true })).toBeVisible();

      const numberCell = page.locator('.data-table td.col-number').first();
      expect(await numberCell.evaluate((el) => getComputedStyle(el).paddingRight)).toBe('10px');
      expect(await numberCell.locator('.database-input').evaluate((el) => getComputedStyle(el).textAlign)).toBe('right');
      expect(await numberCell.locator('.database-input').evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');

      await numberCell.hover();
      const copyBtn = numberCell.locator('.row-quick-copy');
      await expect(copyBtn).toBeVisible();
      await expect(copyBtn).toHaveAttribute('aria-label', 'Copy to Clipboard');
      const copyBox = await copyBtn.boundingBox();
      const numCellBox = await numberCell.boundingBox();
      expect(copyBox?.width).toBeCloseTo(28, 0);
      expect(copyBox?.height).toBeCloseTo(24, 0);
      expect((copyBox?.x ?? 0) - (numCellBox?.x ?? 0)).toBeCloseTo(4, 0);
      expect(await copyBtn.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(32, 32, 32)');
      await copyBtn.click();
      await expect(page.locator('.main-pane .database-view')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Side Peek' })).toHaveCount(0);

      // --- footer Calculate (DOM + PIXEL reference) ---
      const footerCell = page.locator('.data-table tfoot td.footer-calc').first();
      expect(await footerCell.evaluate((el) => getComputedStyle(el).height)).toBe('36px');
      expect(await footerCell.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px');
      const aggregate = page.getByLabel('Aggregate Score', { exact: true });
      await selectOption(aggregate, 'sum');
      const scoreFooter = page.locator('.data-table tfoot td').filter({ has: aggregate });
      const label = scoreFooter.locator('.calc-label');
      await expect(label).toBeVisible();
      expect(await label.evaluate((el) => getComputedStyle(el).fontSize)).toBe('10px');
      expect(await label.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('500');
      expect(await label.evaluate((el) => getComputedStyle(el).letterSpacing)).toBe('1px');
      expect(await label.evaluate((el) => getComputedStyle(el).textTransform)).toBe('uppercase');
      expect(await label.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(125, 122, 117)');
      expect(await label.locator('.calc-value').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(173, 169, 163)');
      const labelBox = await label.boundingBox();
      const footBox = await scoreFooter.boundingBox();
      expect(((footBox?.x ?? 0) + (footBox?.width ?? 0)) - ((labelBox?.x ?? 0) + (labelBox?.width ?? 0))).toBeCloseTo(11, 0);

      // keystroke: ArrowDown opens the Radix menu, ArrowDown highlights "Count all", Enter commits
      const statusAggregate = page.getByLabel('Aggregate Status', { exact: true });
      await statusAggregate.focus();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('listbox')).toBeVisible();
      await page.keyboard.press('ArrowDown');
      // Wait for the highlight before committing: the menu mounts asynchronously.
      await expect(page.locator('.notion-select-option[data-value="countAll"]')).toHaveAttribute('data-highlighted', '');
      await page.keyboard.press('Enter');
      await expect(page.locator('.data-table tfoot td.footer-calc').nth(1).locator('.calc-label')).toBeVisible();
      await expect(page.locator('.data-table tfoot td.footer-calc').nth(1).locator('.calc-label')).toHaveText(/^Count/i);

      // empty footer cells show no label (reference: 5 labels for 7 columns)
      await expect(footerCell.locator('.calc-label')).toHaveCount(0);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });
}

test('table view parity geometry in light theme', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedSprint5Database(page);
    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', { theme: 'light' }, { theme: 'dark' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
    await databaseRow.click();
    await expect(page.locator('.data-table')).toBeVisible();

    const firstCell = page.locator('.data-table tbody tr[data-row-id] td.title-cell').first();
    expect(await firstCell.evaluate((el) => getComputedStyle(el).borderRightColor)).toBe(CHIP_LIGHT);

    const titleCell = page.locator('.data-table tbody tr[data-row-id] .title-cell').first();
    await titleCell.hover();
    const openPill = titleCell.locator('.row-quick-open');
    await expect(openPill).toBeVisible();
    expect(await openPill.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 255, 255)');

    await page.locator('.data-table th:has(.database-property)').first().hover();
    await expect.poll(() => page.locator('.data-table th:has(.database-property)').first().locator('.database-property').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toContain('0.05');

    await selectOption(page.getByLabel('Aggregate Status', { exact: true }), 'countAll');
    const label = page.locator('.data-table tfoot td.footer-calc').nth(1).locator('.calc-label');
    await expect(label).toBeVisible();
    expect(await label.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(161, 158, 153)');
    expect(await label.locator('.calc-value').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(125, 122, 117)');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
