import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

const VIDEO_URL = 'https://youtu.be/xL4y2KyrXj0';
const ONE_PX_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
);

/** Keep third-party embed/thumbnail fetches deterministic offline and on CI IPs. */
async function stubExternalMedia(page: Page): Promise<void> {
  await page.route(/^https:\/\/(www\.)?youtube\.com\/embed\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>YouTube embed stub</body></html>' }),
  );
  await page.route(/^https:\/\/i\.ytimg\.com\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: ONE_PX_PNG }),
  );
  await page.route(/^https:\/\/www\.example\.(com|org|net)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: ONE_PX_PNG }),
  );
}

async function openFreshPage(page: Page): Promise<string> {
  const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Paste as page' })).page.id);
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
  await expect(page.locator('.bn-inline-content').first()).toBeVisible();
  return pageId;
}

async function pasteUrl(app: ElectronApplication, page: Page, url: string, pageId?: string): Promise<void> {
  await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), url);
  if (await page.locator('.bn-inline-content').count() === 0 && pageId) {
    await page.locator('.bn-editor').first().waitFor({ timeout: 20000 });
    await page.evaluate(async (id) => { await window.alDafter.blocks.insert(id, [{ kind: 'paragraph', content: '' }]); }, pageId);
    await expect(page.locator('.bn-inline-content').last()).toBeVisible({ timeout: 20000 });
  }
  await page.locator('.bn-inline-content').last().click();
  await page.keyboard.press('Control+v');
  await expect(page.locator('.paste-as-menu')).toBeVisible();
}

async function reopen(page: Page, pageId: string): Promise<void> {
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
}

test('core views keep their own icon in Row 1 tabs and Row 2 breadcrumbs', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const icons: Record<string, { tab: string; crumb: string }> = {};
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      await page.locator('.sidebar-nav').getByRole('button', { name: label, exact: true }).click();
      const tab = page.locator('.workspace-tab').filter({ hasText: label }).first();
      const crumb = page.locator('.topbar-page-row .breadcrumbs').first();
      icons[label] = {
        tab: (await tab.locator('svg').first().getAttribute('class')) ?? '',
        crumb: (await crumb.locator('svg').first().getAttribute('class')) ?? '',
      };
    }
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      expect(icons[label]!.tab, `${label} tab`).toBeTruthy();
      expect(icons[label]!.crumb, `${label} crumb`).toBeTruthy();
      expect(icons[label]!.tab, `${label} tab is generic`).not.toContain('file-text');
      expect(icons[label]!.crumb, `${label} crumb is generic`).not.toContain('file-text');
      expect(icons[label]!.tab, `${label} tab matches crumb`).toBe(icons[label]!.crumb);
    }
    const distinct = new Set(['Home', 'Graph', 'Library', 'Meetings'].map((label) => icons[label]!.tab));
    expect(distinct.size).toBe(4);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pasted URL: Mention chip with hover preview persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubExternalMedia(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);
    await pasteUrl(app, page, VIDEO_URL);
    const menu = page.locator('.paste-as-menu');
    for (const label of ['Mention', 'Embed video', 'Bookmark', 'URL']) {
      await expect(menu.getByRole('option', { name: new RegExp(label) })).toBeVisible();
    }
    await expect(menu.locator('.paste-as-preview')).toBeVisible();
    await expect(page.locator('.bn-link-toolbar')).toBeHidden();
    await page.keyboard.press('Enter');
    const chip = page.locator('.web-mention-token').first();
    await expect(chip).toBeVisible();
    await expect(page.locator('.web-mention-favicon.is-youtube').first()).toHaveCSS('background-color', 'rgb(255, 0, 51)');
    await chip.hover();
    await expect(page.locator('.web-mention-hover-card')).toBeVisible();
    const hoverImage = page.locator('.web-mention-hover-image').first();
    await expect(hoverImage).toBeVisible();
    expect(await expect.poll(() => hoverImage.evaluate((element) => element.tagName === 'IMG'
      ? (element as HTMLImageElement).naturalWidth > 0
      : element.classList.contains('is-fallback')), { timeout: 15000 }).toBe(true)).toBeUndefined();
    await page.mouse.move(900, 200);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.content.includes('web-mention-token') || block.content.includes('youtu.be'));
    }, pageId), { timeout: 15000 }).toBe(true);
    await reopen(page, pageId);
    await expect(page.locator('.web-mention-token').first()).toBeVisible();
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pasted URL: Embed video block is resizable, actionable and persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubExternalMedia(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);
    await pasteUrl(app, page, VIDEO_URL);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.embed-block iframe.embed-iframe')).toBeVisible();
    await expect(page.locator('.embed-block iframe.embed-iframe')).toHaveAttribute('src', /youtube\.com\/embed\/xL4y2KyrXj0\?rel=0&playsinline=1&origin=/);
    await expect(page.locator('.embed-block-input')).toHaveCount(0);
    await expect(page.locator('.embed-resize-handle')).toHaveCount(2);
    const embed = page.locator('.embed-block').first();
    await embed.hover();
    await expect(page.locator('.embed-hover-actions')).toBeVisible();
    await expect(page.locator('.embed-hover-actions')).toHaveCSS('opacity', '1');
    await page.evaluate(() => {
      const handle = document.querySelector<HTMLElement>('.embed-resize-handle.is-right');
      if (!handle) return '';
      const rect = handle.getBoundingClientRect();
      const y = rect.y + 60;
      handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: rect.x, clientY: y, pointerId: 7 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: rect.x - 140, clientY: y, pointerId: 7 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: rect.x - 140, clientY: y, pointerId: 7 }));
      return (document.querySelector('.embed-block') as HTMLElement).style.width;
    });
    // Wait for the width to reach the vault before reloading (async save debounce).
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return Number(detail.blocks.find((block) => block.kind === 'embed')?.data.width ?? 0);
    }, pageId), { timeout: 15000 }).toBeGreaterThan(240);
    await reopen(page, pageId);
    await expect(page.locator('.embed-block iframe.embed-iframe')).toBeVisible();
    const storedWidth = await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return Number(detail.blocks.find((block) => block.kind === 'embed')?.data.width ?? 0);
    }, pageId);
    expect(storedWidth).toBeGreaterThan(240);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pasted URL: Bookmark card and plain URL link', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubExternalMedia(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);
    await pasteUrl(app, page, 'https://www.example.com/article');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.bookmark-card')).toBeVisible();
    await expect(page.locator('.bookmark-card .bookmark-content')).toContainText('example.com');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'bookmark');
    }, pageId), { timeout: 15000 }).toBe(true);
    await reopen(page, pageId);
    await expect(page.locator('.bookmark-card')).toBeVisible();

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pasted URL: plain URL mode and Escape', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubExternalMedia(page);
    const errors = collectPageErrors(page);
    const pageId = await openFreshPage(page);
    // Plain URL mode keeps an underlined hyperlink.
    await pasteUrl(app, page, 'https://www.example.org/plain', pageId);
    for (let index = 0; index < 3; index += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.bn-inline-content a[href="https://www.example.org/plain"]').first()).toBeVisible();
    const plainLink = page.locator('.bn-inline-content a[href="https://www.example.org/plain"]').first();
    expect(await plainLink.evaluate((element) => getComputedStyle(element).textDecorationLine)).toBe('underline');

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pasted URL: Escape keeps the plain URL', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-g-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubExternalMedia(page);
    const errors = collectPageErrors(page);
    await openFreshPage(page);
    // Escape keeps the pasted URL as plain text.
    await pasteUrl(app, page, 'https://www.example.net/escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.paste-as-menu')).toHaveCount(0);
    await expect(page.locator('.bn-inline-content').filter({ hasText: 'https://www.example.net/escape' })).toHaveCount(1);


    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});



test('embed per-type grip menu: caption, align, full screen and link actions', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-embed-menu-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Embed menu page' });
      await window.alDafter.blocks.insert(created.page.id, [{ kind: 'embed', data: { url: 'https://youtu.be/xL4y2KyrXj0' } }]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    const openEmbedMenu = async (): Promise<void> => {
      // Hover the block padding (the iframe would otherwise be the topmost element).
      await page.locator('.bn-block-outer').first().hover({ position: { x: 4, y: 8 } });
      const grip = page.locator('.bn-side-menu .bn-button').last();
      await expect(grip).toBeVisible();
      await grip.click();
      await expect(page.locator('.notion-block-menu')).toBeVisible();
    };
    const storedEmbed = (): Promise<Record<string, unknown> | undefined> => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.find((block) => block.kind === 'embed')?.data;
    }, pageId);

    await openEmbedMenu();
    const menu = page.locator('.notion-block-menu');
    // Video embeds get Align, not Full screen (web embeds get the reverse).
    for (const label of ['Replace', 'Caption', 'Align', 'Open in browser', 'Copy link to original', 'Copy link to block', 'Duplicate', 'Move to', 'Delete', 'Comment']) {
      await expect(menu.getByRole('menuitem', { name: new RegExp(label) }).first(), label).toBeVisible();
    }
    await expect(menu.getByText('Turn into', { exact: true })).toHaveCount(0);
    await expect(menu.getByText('Color', { exact: true })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: /Full screen/ })).toHaveCount(0);

    // Align center persists.
    await menu.getByRole('menuitem', { name: /Align/ }).click();
    const alignFlyout = page.locator('.notion-align-flyout');
    await expect(alignFlyout).toBeVisible();
    await alignFlyout.getByRole('menuitem', { name: 'Center', exact: true }).click();
    await expect.poll(async () => (await storedEmbed())?.align).toBe('center');

    // Caption persists across reload.
    await openEmbedMenu();
    await menu.getByRole('menuitem', { name: /Caption/ }).click();
    const caption = page.getByLabel('Embed caption');
    await caption.fill('A saved caption');
    await caption.press('Enter');
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.getByLabel('Embed caption')).toHaveValue('A saved caption');

    // Video embeds offer Align instead of Full screen (asserted above).

    // Copy link to original writes the embed URL (clipboard write is async).
    await openEmbedMenu();
    await menu.getByRole('menuitem', { name: /Copy link to original/ }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 10000 }).toContain('youtu.be/xL4y2KyrXj0');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


test('media per-type grip menu: file rename and caption persist', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-media-menu-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Media menu page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'file', data: { url: 'https://example.com/doc.pdf', name: 'doc.pdf', caption: '' } },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    const stored = (): Promise<Record<string, unknown> | undefined> => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.find((block) => block.kind === 'file')?.data;
    }, pageId);

    const fileRow = page.locator('.doc-file-block, .bn-file-block-content-wrapper, .bn-file-name-with-icon').first();
    await fileRow.hover({ force: true });
    const grip = page.locator('.bn-side-menu .bn-button').last();
    await expect(grip).toBeVisible();
    await grip.click();
    const menu = page.locator('.notion-block-menu');
    await expect(menu).toBeVisible();
    // Files carry no Copy-link-to-original item (embed blocks do).
    for (const label of ['Replace', 'Caption', 'Rename', 'Download', 'Copy link to block', 'Duplicate', 'Move to', 'Delete', 'Comment']) {
      await expect(menu.getByRole('menuitem', { name: new RegExp(label) }).first(), label).toBeVisible();
    }
    await expect(menu.getByText('Turn into', { exact: true })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: /Color/ }).first()).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /^Align/ })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: /Copy link to original/ })).toHaveCount(0);

    await menu.getByRole('menuitem', { name: /Rename/ }).click();
    const nameInput = page.getByLabel('Media name');
    await nameInput.fill('renamed.pdf');
    await nameInput.press('Enter');
    await expect.poll(async () => (await stored())?.name).toBe('renamed.pdf');

    await fileRow.hover({ force: true });
    await grip.click();
    await menu.getByRole('menuitem', { name: /Caption/ }).click();
    const captionInput = page.getByLabel('Media caption');
    await captionInput.fill('A file caption');
    await captionInput.press('Enter');
    await expect.poll(async () => (await stored())?.caption).toBe('A file caption');

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    // Rename -> caption on the same block -> reload keeps BOTH fields and the DOM name.
    expect((await stored())?.caption).toBe('A file caption');
    expect((await stored())?.name).toBe('renamed.pdf');
    await expect(page.locator('.doc-file-block, .bn-file-name, .bn-file-block-wrapper').filter({ hasText: 'renamed.pdf' }).first()).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


