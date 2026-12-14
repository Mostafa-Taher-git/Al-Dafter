import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

const marker = (page: import('./helpers.js').Page, index: number): Promise<string> => page.locator('.bn-block-content[data-content-type="bulletListItem"]').nth(index)
  .evaluate((element) => getComputedStyle(element, '::before').content);

test('list format: per-block bullet markers, menu action, reload persistence and non-list isolation', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-list-format-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'List format page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'bulleted', content: '<p>Default bullet</p>' },
        { kind: 'bulleted', content: '<p>Circle bullet</p>', data: { listFormat: 'circle' } },
        { kind: 'paragraph', content: '<p>Plain paragraph</p>' },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.bn-block-content[data-content-type="bulletListItem"]')).toHaveCount(2);

    // Two sibling bullets render different markers simultaneously.
    const first = await marker(page, 0);
    const second = await marker(page, 1);
    expect(first).not.toBe(second);
    expect(second).toContain('◦');
    // Non-list blocks are unaffected.
    expect(await page.locator('.bn-block-content[data-content-type="paragraph"]').first().evaluate((element) => getComputedStyle(element, '::before').content)).not.toContain('◦');

    // Menu: List format -> Square on the first bullet.
    await page.locator('.bn-block-outer').first().hover({ position: { x: 4, y: 8 } });
    await page.locator('.bn-side-menu .bn-button').last().click();
    const menu = page.locator('.notion-block-menu');
    await expect(menu).toBeVisible();
    const item = menu.getByRole('menuitem', { name: /List format/ });
    await expect(item).toBeVisible();
    await item.click();
    const flyout = page.locator('.notion-listformat-flyout');
    await expect(flyout).toBeVisible();
    await flyout.getByRole('menuitem', { name: 'Square', exact: true }).click();
    // Instant restyle: the scoped rule is injected optimistically, before any reload.
    await expect.poll(() => marker(page, 0), { timeout: 8000 }).toContain('▪');

    // Persisted in the vault, then rendered from the injected rule after reload.
    const stored = (): Promise<string | undefined> => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.find((block) => block.kind === 'bulleted')?.data.listFormat as string | undefined;
    }, pageId);
    await expect.poll(stored, { timeout: 15000 }).toBe('square');
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect.poll(() => marker(page, 0), { timeout: 15000 }).toContain('▪');
    expect(await marker(page, 1)).toContain('◦');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
