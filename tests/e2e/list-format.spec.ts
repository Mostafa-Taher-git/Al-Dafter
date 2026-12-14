import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

const marker = (page: import('./helpers.js').Page, index: number): Promise<string> => page.locator('.bn-block-content[data-content-type="bulletListItem"]').nth(index)
  .evaluate((element) => getComputedStyle(element, '::before').content);

test('splitting a reformatted list item keeps the run style and renumbers it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-list-split-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'List split page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'numbered', content: '<p>One</p>', data: { listFormat: 'letters' } },
        { kind: 'numbered', content: '<p>Two</p>', data: { listFormat: 'letters' } },
        { kind: 'numbered', content: '<p>Three</p>', data: { listFormat: 'letters' } },
        { kind: 'bulleted', content: '<p>Disc one</p>', data: { listFormat: 'circle' } },
        { kind: 'bulleted', content: '<p>Disc two</p>', data: { listFormat: 'circle' } },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();

    const numberedMarkers = (): Promise<string[]> => page.locator('.bn-block-content[data-content-type="numberedListItem"]')
      .evaluateAll((elements) => elements.map((element) => getComputedStyle(element, '::before').content));
    await expect.poll(numberedMarkers).toEqual(['"a."', '"b."', '"c."']);

    // Enter at the start of the first item inserts a sibling with no listFormat.
    await page.locator('.bn-block-content[data-content-type="numberedListItem"] .bn-inline-content').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.locator('.bn-block-content[data-content-type="numberedListItem"]')).toHaveCount(4);
    await expect.poll(numberedMarkers, { timeout: 8000 }).toEqual(['"a."', '"b."', '"c."', '"d."']);

    // Split siblings carry no stored format; the marker must survive a reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect.poll(numberedMarkers, { timeout: 15000 }).toEqual(['"a."', '"b."', '"c."', '"d."']);

    // The same inheritance holds for bullets.
    const bulletMarkers = (): Promise<string[]> => page.locator('.bn-block-content[data-content-type="bulletListItem"]')
      .evaluateAll((elements) => elements.map((element) => getComputedStyle(element, '::before').content));
    await expect.poll(bulletMarkers).toEqual(['"◦"', '"◦"']);
    await page.locator('.bn-block-content[data-content-type="bulletListItem"] .bn-inline-content').first().click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.locator('.bn-block-content[data-content-type="bulletListItem"]')).toHaveCount(3);
    await expect.poll(bulletMarkers, { timeout: 8000 }).toEqual(['"◦"', '"◦"', '"◦"']);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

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

test('turning a list item into the other list kind drops the old format', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-list-kind-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'List kind page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'bulleted', content: '<p>Circle one</p>', data: { listFormat: 'circle' } },
        { kind: 'numbered', content: '<p>Letter one</p>', data: { listFormat: 'letters' } },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.bn-block-content[data-content-type="bulletListItem"]')).toHaveCount(1);

    const turnInto = async (blockIndex: number, label: string): Promise<void> => {
      await page.locator('.bn-block-outer').nth(blockIndex).hover({ position: { x: 4, y: 8 } });
      await page.locator('.bn-side-menu .bn-button').last().click();
      await expect(page.locator('.notion-block-menu')).toBeVisible();
      await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Turn into/ }).hover();
      await page.getByRole('menuitem', { name: new RegExp(`^${label}`) }).first().click();
      await expect(page.locator('.notion-block-menu')).toHaveCount(0);
    };
    const storedFormats = (): Promise<Array<{ kind: string; listFormat: unknown }>> => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.map((block) => ({ kind: block.kind, listFormat: block.data.listFormat }));
    }, pageId);
    const numberedMarker = (): Promise<string> => page.locator('.bn-block-content[data-content-type="numberedListItem"]')
      .first().evaluate((element) => getComputedStyle(element, '::before').content);
    const bulletMarker = (): Promise<string> => page.locator('.bn-block-content[data-content-type="bulletListItem"]')
      .first().evaluate((element) => getComputedStyle(element, '::before').content);

    // Bulleted (circle) -> Numbered: decimal marker, no stale format in the vault.
    await turnInto(0, 'Numbered list');
    await expect.poll(numberedMarker, { timeout: 10000 }).toBe('"1."');
    await expect.poll(async () => (await storedFormats()).some((b) => b.kind === 'numbered'), { timeout: 10000 }).toBe(true);
    await expect.poll(async () => (await storedFormats()).some((b) => b.listFormat === 'circle'), { timeout: 10000 }).toBe(false);

    // Numbered (letters) -> Bulleted: default disc, no stale format in the vault.
    await turnInto(1, 'Bulleted list');
    await expect.poll(bulletMarker, { timeout: 10000 }).toBe('"•"');
    await expect.poll(async () => (await storedFormats()).some((b) => b.listFormat === 'letters'), { timeout: 10000 }).toBe(false);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
