import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

async function openBlankPage(page: Page): Promise<void> {
  const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Platform probe', parentId: null })).page.id);
  await page.reload();
  await page.waitForSelector('.app-shell');
  if (await page.locator('html').getAttribute('data-mobile') === 'true'
    && await page.locator('.sidebar.is-mobile-open').count() === 0) {
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
  }
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).first().click();
  await expect(page.locator('.bn-inline-content').first()).toBeVisible();
}

test('desktop runtime: narrow windows keep desktop behaviour', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-platform-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);

    for (const width of [420, 600]) {
      await page.setViewportSize({ width, height: 800 });
      await expect(page.locator('html')).toHaveAttribute('data-platform', 'desktop');
      await expect(page.locator('html')).toHaveAttribute('data-mobile', 'false');
      // No mobile chrome at any desktop width.
      await expect(page.locator('.mobile-top-pills')).toHaveCount(0);
      await expect(page.locator('.mobile-editor-toolbar')).toBeHidden();
      await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
      // The sidebar stays inline instead of becoming a drawer.
      const sidebarBox = await page.locator('.sidebar').boundingBox();
      expect(sidebarBox?.width ?? 0).toBeGreaterThan(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }

    await openBlankPage(page);
    await page.locator('.bn-inline-content').first().click();
    // Desktop placeholder advertises the slash menu.
    const placeholder = await page.locator('.bn-block-content[data-content-type="paragraph"]').first()
      .evaluate((element) => getComputedStyle(element, '::after').content);
    expect(placeholder).toContain('/');

    // The slash menu works at narrow desktop widths.
    await page.keyboard.type('/');
    await expect(page.locator('.notion-slash-menu')).toBeVisible();
    await page.keyboard.press('Escape');

    // Caret stays inside the viewport while typing.
    await page.keyboard.type('Narrow desktop text');
    const caret = await page.evaluate(() => {
      const selection = window.getSelection();
      const rect = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).getBoundingClientRect() : null;
      return rect ? { x: rect.x, y: rect.y, width: rect.width } : null;
    });
    expect(caret).toBeTruthy();
    expect(caret!.x).toBeGreaterThanOrEqual(0);
    expect(caret!.x).toBeLessThanOrEqual(600);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile runtime: hub pills, literal slash and the mobile toolbar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-platform-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });

    await expect(page.locator('html')).toHaveAttribute('data-platform', 'mobile');
    await expect(page.locator('html')).toHaveAttribute('data-mobile', 'true');
    // Hub pills appear on the Home hub view.
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator('.sidebar-nav').getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('.mobile-top-pills')).toBeVisible();

    await openBlankPage(page);
    await page.locator('.bn-inline-content').first().click();
    // On mobile '/' types literally; the suggestion menu is not mounted.
    await page.keyboard.type('/');
    await page.waitForTimeout(400);
    await expect(page.locator('.notion-slash-menu')).toHaveCount(0);
    await expect(page.locator('.bn-inline-content').filter({ hasText: '/' }).first()).toBeVisible();
    // The above-keyboard mobile toolbar is present while editing.
    await expect(page.locator('.mobile-editor-toolbar')).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
