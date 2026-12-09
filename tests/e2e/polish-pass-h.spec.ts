import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, seedSprint5Database, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function peekHeaderChecks(page: Page): Promise<void> {
  const peek = page.getByRole('region', { name: 'Side Peek' });
  await expect(peek).toBeVisible();
  const header = await peek.locator('.peek-header').boundingBox();
  expect(header).toBeTruthy();
  expect(header!.height).toBeLessThanOrEqual(46);
  for (const label of ['Side peek', 'Center peek', 'Close peek']) {
    const button = peek.getByRole('button', { name: label, exact: true });
    const box = await button.boundingBox();
    expect(box, label).toBeTruthy();
    expect(box!.height, `${label} height`).toBeLessThanOrEqual(30);
    expect(box!.y + box!.height, `${label} fits in the header`).toBeLessThanOrEqual(header!.y + header!.height + 1);
  }
  const headerButtons = await peek.locator('.peek-header button').evaluateAll((buttons) => buttons.map((button) => {
    const rect = button.getBoundingClientRect();
    return { label: button.getAttribute('aria-label') ?? button.textContent ?? '', height: rect.height, bottom: rect.bottom };
  }));
  for (const button of headerButtons) {
    expect(button.height, `${button.label} stays one line`).toBeLessThanOrEqual(30);
    expect(button.bottom, `${button.label} stays inside`).toBeLessThanOrEqual(header!.y + header!.height + 1);
  }
}

test('Side Peek header stays a single compact line at 1280 and 900', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-h-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSprint5Database(page);
    await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    await peekHeaderChecks(page);
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(250);
    await peekHeaderChecks(page);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('light theme keeps slash, paste and Text Table surfaces opaque', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-h-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = collectPageErrors(page);
    await page.evaluate(async () => { await window.alDafter.settings.merge('app-settings', { theme: 'light' }, { theme: 'dark' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/');
    const menu = page.locator('.notion-slash-menu');
    await expect(menu).toBeVisible();
    for (const surface of [menu, page.locator('.notion-slash-preview-card')]) {
      const background = await surface.evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(background).not.toBe('rgba(0, 0, 0, 0)');
      expect(background).not.toBe('transparent');
    }
    await page.keyboard.press('Escape');
    await page.locator('.bn-inline-content').first().fill('');

    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), 'https://youtu.be/xL4y2KyrXj0');
    await page.keyboard.press('Control+v');
    const pasteMenu = page.locator('.paste-as-menu');
    await expect(pasteMenu).toBeVisible();
    const pasteBackground = await pasteMenu.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(pasteBackground).not.toBe('rgba(0, 0, 0, 0)');
    await page.keyboard.press('Escape');
    await page.locator('.bn-inline-content').last().fill('');

    await page.keyboard.type('/text table');
    await page.locator('.notion-slash-item').filter({ hasText: 'Text Table' }).first().click();
    const table = page.locator('.text-table-block');
    await expect(table).toBeVisible();
    const tableBackground = await table.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(tableBackground).not.toBe('rgba(0, 0, 0, 0)');
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
