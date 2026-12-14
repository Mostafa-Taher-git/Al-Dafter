import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().includes('compute-pressure')) return;
    errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

async function openLayoutEditor(page: Page): Promise<ReturnType<Page['getByRole']>> {
  const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Layout mobile probe', parentId: null })).page.id);
  await page.reload();
  await page.waitForSelector('.app-shell');
  if (await page.locator('html').getAttribute('data-mobile') === 'true'
    && await page.locator('.sidebar.is-mobile-open').count() === 0) {
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
  }
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).first().click();
  await expect(page.locator('.editor-title')).toHaveValue('Layout mobile probe');
  await page.locator('[aria-label="More page actions"]').last().click();
  await page.getByRole('menuitem', { name: 'Customize layout' }).click();
  const editor = page.getByRole('dialog', { name: 'Layout editor' });
  await expect(editor).toBeVisible();
  return editor;
}

async function expectTopbarNoOverlap(page: Page, width: number): Promise<void> {
  const editor = page.getByRole('dialog', { name: 'Layout editor' });
  const rects = {
    cancel: await editor.locator('button').filter({ hasText: 'Cancel' }).first().boundingBox(),
    apply: await editor.locator('.layout-apply').boundingBox(),
    title: await editor.locator('.layout-editor-title-stack').boundingBox(),
    preview: await editor.locator('.layout-preview-trigger').boundingBox(),
  };
  for (const [name, box] of Object.entries(rects)) expect(box, name).toBeTruthy();
  const overlaps = (a: NonNullable<typeof rects.cancel>, b: NonNullable<typeof rects.cancel>): boolean =>
    a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
  expect(overlaps(rects.cancel!, rects.title!), 'Cancel must not overlap the title stack').toBe(false);
  expect(overlaps(rects.apply!, rects.title!), 'Apply must not overlap the title stack').toBe(false);
  expect(overlaps(rects.cancel!, rects.apply!), 'Cancel must not overlap Apply').toBe(false);
  expect(rects.apply!.x + rects.apply!.width).toBeLessThanOrEqual(width + 1);
  expect(rects.preview!.x).toBeGreaterThanOrEqual(0);
  expect(rects.preview!.x + rects.preview!.width).toBeLessThanOrEqual(width + 1);
  // The panel collapse toggle is hidden in the stacked narrow layout.
  await expect(editor.locator('.layout-panel-collapse')).toBeHidden();
}

test('Customize layout topbar does not overlap at mobile width', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-layout-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await openLayoutEditor(page);
    await expectTopbarNoOverlap(page, 390);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Customize layout topbar does not overlap at narrow desktop width', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-layout-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 420, height: 800 });
    await openLayoutEditor(page);
    await expectTopbarNoOverlap(page, 420);
    await page.keyboard.press('Escape');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
