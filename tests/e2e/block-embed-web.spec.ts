import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

const WEB_URL = 'https://example.com/article';

async function stubWebFrames(page: Page): Promise<void> {
  await page.route(/^https:\/\/example\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><head><title>Example Domain</title></head><body>Generic web page</body></html>' }),
  );
}

async function openFreshPage(page: Page): Promise<string> {
  const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Web pastes page' })).page.id);
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
  await expect(page.locator('.bn-inline-content').first()).toBeVisible();
  return pageId;
}

async function pasteUrl(app: ElectronApplication, page: Page, url: string): Promise<void> {
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), url);
  await page.locator('.bn-inline-content').last().click();
  await page.keyboard.press('Control+v');
  await expect(page.locator('.paste-as-menu')).toBeVisible();
}

async function reopen(page: Page, pageId: string): Promise<void> {
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
}

test('Paste as Embed iframes any web page and persists it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-embed-web-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubWebFrames(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);

    await pasteUrl(app, page, WEB_URL);
    const menu = page.locator('.paste-as-menu');
    // A plain web page offers Embed, never the video-only label.
    await expect(menu.getByRole('option', { name: /^Embed\b/ })).toBeVisible();
    await expect(menu.getByRole('option', { name: /Embed video/ })).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');

    await expect(page.locator('iframe.embed-iframe[src="https://example.com/article"]')).toBeVisible();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.find((block) => block.kind === 'embed')?.data.url ?? '';
    }, pageId), { timeout: 15000 }).toBe(WEB_URL);

    await reopen(page, pageId);
    await expect(page.locator('iframe.embed-iframe[src="https://example.com/article"]')).toBeVisible();
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('stored generic embed block renders an iframe after reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-embed-web-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubWebFrames(page);
    const errors = collectPageErrors(page);
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Stored embed page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'embed', data: { url: 'https://example.com/stored' } },
        { kind: 'bookmark', data: { url: 'https://example.com/article', title: 'Example Domain', description: '', image: '' } },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();

    await expect(page.locator('iframe.embed-iframe[src="https://example.com/stored"]')).toBeVisible();
    await expect(page.locator('.bookmark-card')).toBeVisible();
    await expect(page.getByLabel('Bookmark title')).toHaveValue('Example Domain');
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Paste as Mention resolves a generic web page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-embed-web-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubWebFrames(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);

    await pasteUrl(app, page, WEB_URL);
    await page.keyboard.press('Enter');
    const chip = page.locator('.web-mention-token').first();
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('example.com');
    await chip.hover();
    await expect(page.locator('.web-mention-hover-card')).toBeVisible();
    await expect(page.locator('.web-mention-hover-card')).toContainText('example.com/article');
    await page.mouse.move(900, 200);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.content.includes('web-mention-token'));
    }, pageId), { timeout: 15000 }).toBe(true);

    await reopen(page, pageId);
    await expect(page.locator('.web-mention-token').first()).toBeVisible();
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Paste as Bookmark resolves a generic web page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-embed-web-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubWebFrames(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);

    await pasteUrl(app, page, WEB_URL);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.bookmark-card')).toBeVisible();
    await expect(page.locator('.bookmark-card')).toContainText('example.com/article');
    // Online the title comes from the page itself; offline it falls back to the host.
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const bookmark = detail.blocks.find((block) => block.kind === 'bookmark');
      return bookmark ? String(bookmark.data.title ?? '') : '';
    }, pageId), { timeout: 15000 }).toMatch(/Example Domain|example\.com/);

    await reopen(page, pageId);
    await expect(page.locator('.bookmark-card')).toBeVisible();
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
