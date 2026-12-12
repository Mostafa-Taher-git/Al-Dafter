import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

const LABELS = ['Database', 'Meeting notes', 'Project plan', 'Weekly review', 'Import', 'Whiteboard', 'Form'];

test('get-started shows seven circular icons with tooltips and windows overflow at narrow widths', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-m-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'New page' }).first().click();
    const bar = page.locator('.get-started');
    await expect(bar).toBeVisible();
    for (const label of LABELS) {
      await expect(bar.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    await expect(bar.getByRole('button', { name: 'More get started options', exact: true })).toHaveCount(0);
    await expect(bar.getByText('Templates')).toHaveCount(0);
    // Circular geometry.
    const circle = await bar.getByRole('button', { name: 'Database', exact: true }).evaluate((element) => {
      const style = getComputedStyle(element);
      return { radius: style.borderRadius, width: element.getBoundingClientRect().width };
    });
    expect(circle.radius).toBe('50%');
    expect(circle.width).toBeGreaterThanOrEqual(30);
    // Hover tooltip.
    await bar.getByRole('button', { name: 'Database', exact: true }).hover();
    await expect(page.locator('.notion-tooltip')).toContainText('Database');

    // Narrow viewport: the overflow circle appears and every item stays reachable.
    await page.setViewportSize({ width: 320, height: 720 });
    const overflow = bar.getByRole('button', { name: 'More get started options', exact: true });
    await expect(overflow).toBeVisible();
    const inlineLabels = (await bar.locator('.get-started-circle').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? '')))
      .filter((label) => label && label !== 'More get started options');
    expect(inlineLabels.length).toBeLessThan(7);
    await overflow.click();
    const menu = page.getByRole('menu', { name: 'More get started options' });
    await expect(menu).toBeVisible();
    const overflowLabels = await menu.getByRole('menuitem').evaluateAll((items) => items.map((item) => item.textContent?.trim() ?? ''));
    const reachable = new Set([...inlineLabels, ...overflowLabels]);
    for (const label of LABELS) expect(reachable.has(label), `${label} reachable`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
