import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir, seedSprint5Database, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function peekHeaderChecks(page: Page): Promise<void> {
  const peek = page.getByRole('region', { name: 'Side Peek' });
  await expect(peek).toBeVisible();
  await peek.locator('.peek-header').hover();
  const header = await peek.locator('.peek-header').boundingBox();
  expect(header).toBeTruthy();
  expect(header!.height).toBeLessThanOrEqual(46);
  for (const label of ['Close peek', 'Open in full page', 'Switch peek mode', 'Share', 'More peek page actions']) {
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

test('audit fixes: callout contrast, single KaTeX tree, borderless toggle, select pills and import copy', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-h-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Audit fixes' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'callout', content: '<p>Readable callout</p>', data: { icon: '💡', color: 'yellow' } },
        { kind: 'equation', data: { expression: 'E = mc^2' } },
        { kind: 'toggle', content: '<p>Toggle body</p>', data: { collapsed: false } },
        { kind: 'textTable', data: { table: JSON.stringify({ columns: [{ id: 's', name: 'Status', type: 'select', options: ['Done'] }], rows: [{ id: 'r1', cells: { s: 'Done' } }] }) } },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.callout-block').first()).toBeVisible();

    const callout = page.locator('.callout-block').first();
    expect(await callout.evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgb(251, 243, 219)');
    expect(await page.locator('.bn-block-content[data-content-type="callout"]').first().evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    expect(await callout.evaluate((element) => getComputedStyle(element).color)).not.toBe('rgb(255, 255, 255)');

    const mathml = page.locator('.katex-mathml').first();
    await expect(mathml).toHaveCount(1);
    expect(await mathml.evaluate((element) => getComputedStyle(element).position)).toBe('absolute');
    expect(await mathml.evaluate((element) => getComputedStyle(element).width)).toBe('1px');
    await expect(page.getByLabel('Equation expression')).toHaveCount(0);
    await page.locator('.equation-preview').first().click();
    await expect(page.getByLabel('Equation expression')).toBeVisible();

    expect(await page.locator('.toggle-arrow').first().evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await expect(page.locator('.text-table-pill').first()).toHaveText('Done');
    expect(await page.locator('.text-table-pill').first().evaluate((element) => getComputedStyle(element).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');

    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByText('Rich documents as native blocks', { exact: true })).toBeVisible();
    await expect(page.getByText('Word document as native blocks', { exact: true })).toHaveCount(0);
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
    const onePxPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
      'base64',
    );
    await page.route(/^https:\/\/i\.ytimg\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: onePxPng }),
    );
    const errors = collectPageErrors(page);
    await page.evaluate(async () => { await window.alDafter.settings.merge('app-settings', { theme: 'light' }, { theme: 'dark' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await openFirstPage(page);

    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/');
    const menu = page.locator('.ws-slash-menu');
    await expect(menu).toBeVisible();
    for (const surface of [menu, page.locator('.ws-slash-preview-card')]) {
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
    await page.locator('.ws-slash-item').filter({ hasText: 'EX Table' }).first().click();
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
