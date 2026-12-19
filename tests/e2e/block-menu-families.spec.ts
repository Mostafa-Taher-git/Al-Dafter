import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    if (message.text().includes('Permissions policy violation: compute-pressure')) return;
    errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

interface SeededIds {
  pageId: string;
  childId: string;
  bulleted: string;
  heading2: string;
  paragraph: string;
  embedYt: string;
  embedWeb: string;
  file: string;
  audio: string;
  pageBlock: string;
}

async function seedFamilies(page: Page): Promise<SeededIds> {
  const ids = await page.evaluate(async () => {
    const probeDetail = await window.alDafter.pages.create({ title: 'Families QA', parentId: null });
    const probe = probeDetail.page ?? probeDetail;
    const childDetail = await window.alDafter.pages.create({ title: 'Families child', parentId: probe.id });
    const child = childDetail.page ?? childDetail;
    const insert = async (kind: string, content: string, data: Record<string, unknown>): Promise<string> => {
      const [row] = await window.alDafter.blocks.insert(probe.id, [{ kind: kind as never, content, data }]);
      return row.id;
    };
    return {
      pageId: probe.id,
      childId: child.id,
      bulleted: await insert('bulleted', 'Bullet one', {}),
      heading2: await insert('heading2', 'Heading two', {}),
      paragraph: await insert('paragraph', 'Caret paragraph', {}),
      embedYt: await insert('embed', '', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
      embedWeb: await insert('embed', '', { url: 'https://example.com/article' }),
      file: await insert('file', '', { url: 'https://example.com/report.pdf', name: 'report.pdf' }),
      audio: await insert('audio', '', { url: 'https://example.com/clip.mp3', name: 'clip.mp3' }),
      pageBlock: await insert('page', '', { pageId: child.id }),
    };
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  const row = page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Families QA' }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator('.blocknote-workspace')).toBeVisible();
  return ids;
}

async function openBlockMenu(page: Page, blockId: string): Promise<void> {
  const outer = page.locator(`.bn-block-outer[data-id="${blockId}"]`).first();
  await expect(outer).toBeAttached();
  await outer.scrollIntoViewIfNeeded();
  // Hover near the top-left edge so media/embed blocks with iframes still
  // expose BlockNote's gutter (a center hover lands inside the iframe).
  await outer.hover({ position: { x: 30, y: 8 } }).catch(async () => { await outer.hover(); });
  const handle = page.locator('.bn-side-menu [data-test="dragHandle"]').first();
  await expect(handle).toBeVisible();
  await handle.click();
  await expect(page.locator('.notion-block-menu')).toBeVisible();
}

async function menuLabels(page: Page): Promise<string[]> {
  return page.locator('.notion-block-menu').getByRole('menuitem').evaluateAll((items) => items.map((item) => (item.textContent || '').trim().replace(/\s+/g, ' ')));
}

test('block grip menu matches the owner-transcribed Notion families', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-families-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    // The web embed now really frames example.com; serve it locally (200) so
    // the zero-console-error assertion stays deterministic.
    await page.route(/^https:\/\/example\.com\//, (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><html><body>Web embed stub</body></html>' }),
    );
    await page.waitForSelector('.app-shell');
    const ids = await seedFamilies(page);

    // Bulleted list: standard set + List format; Heading 2: no extras.
    await openBlockMenu(page, ids.bulleted);
    let labels = await menuLabels(page);
    expect(labels.join('|')).toContain('List format');
    expect(labels.join('|')).toContain('Turn into');
    expect(labels.join('|')).toContain('Color');
    await page.keyboard.press('Escape');

    await openBlockMenu(page, ids.heading2);
    labels = await menuLabels(page);
    expect(labels.join('|')).toContain('Turn into');
    expect(labels.join('|')).toContain('Color');
    expect(labels.join('|')).not.toContain('List format');
    await page.keyboard.press('Escape');

    // Embed (YouTube): Align family, never Full screen.
    await openBlockMenu(page, ids.embedYt);
    labels = await menuLabels(page);
    const yt = labels.join('|');
    expect(yt).toContain('Align');
    expect(yt).not.toContain('Full screen');
    expect(yt).toContain('Copy link to original');
    expect(yt).not.toContain('Turn into');
    expect(yt).not.toContain('Color');
    await page.keyboard.press('Escape');

    // Embed (web): Full screen family, never Align.
    await openBlockMenu(page, ids.embedWeb);
    labels = await menuLabels(page);
    const web = labels.join('|');
    expect(web).toContain('Full screen');
    expect(web).not.toContain('Align');
    expect(web).not.toContain('Turn into');
    expect(web).not.toContain('Color');
    await page.keyboard.press('Escape');

    // File (PDF): Color (background only), Replace, Download, Caption, Open in browser, Rename,
    // then the standard items - no Full screen, no Turn into, no copy-original.
    await openBlockMenu(page, ids.file);
    await expect(page.locator('.notion-block-menu input')).toHaveCount(0);
    labels = await menuLabels(page);
    const file = labels.join('|');
    expect(file).toContain('Color');
    expect(file).not.toContain('Turn into');
    expect(file).not.toContain('Full screen');
    expect(file).not.toContain('Copy link to original');
    const index = (label: string): number => labels.findIndex((item) => item.includes(label));
    expect(index('Replace')).toBeLessThan(index('Download'));
    expect(index('Download')).toBeLessThan(index('Caption'));
    expect(index('Caption')).toBeLessThan(index('Open in browser'));
    expect(index('Open in browser')).toBeLessThan(index('Rename'));
    expect(index('Rename')).toBeLessThan(index('Copy link to block'));
    // Media blocks only support background color (never Text color).
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Color/ }).hover();
    const fileColorMenu = page.locator('.notion-color-submenu');
    await expect(fileColorMenu).toBeVisible();
    await expect(fileColorMenu.getByText('Background color', { exact: true })).toBeVisible();
    await expect(fileColorMenu.getByText('Text color', { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Audio block: omits unsupported Align and nonsensical Full screen.
    await openBlockMenu(page, ids.audio);
    labels = await menuLabels(page);
    const audio = labels.join('|');
    expect(audio).toContain('Replace');
    expect(audio).toContain('Caption');
    expect(audio).not.toContain('Turn into');
    expect(audio).not.toContain('Align');
    expect(audio).not.toContain('Full screen');
    await page.keyboard.press('Escape');

    // Page block: the linked-page family, in Notion order (never offers Turn into or unsupported Color).
    await openBlockMenu(page, ids.pageBlock);
    labels = await menuLabels(page);
    const pageBlock = labels.join('|');
    for (const item of ['Edit icon', 'Add to Favorites', 'Rename', 'Open in new tab', 'Open in side peek', 'Copy link', 'Duplicate', 'Move to', 'Move to Trash']) {
      expect(pageBlock).toContain(item);
    }
    expect(pageBlock).not.toContain('Turn into');
    expect(pageBlock).not.toContain('Color');
    expect(pageBlock).not.toContain('Copy link to block');
    expect(index('Edit icon')).toBeLessThan(index('Add to Favorites'));
    expect(index('Rename')).toBeLessThan(index('Open in new tab'));
    expect(index('Open in side peek')).toBeLessThan(index('Copy link'));
    expect(index('Copy link')).toBeLessThan(index('Duplicate'));
    expect(index('Move to')).toBeLessThan(index('Move to Trash'));

    // Add to Favorites acts on the linked page.
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Add to Favorites/ }).click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.favorite, ids.childId)).toBe(true);
    await openBlockMenu(page, ids.pageBlock);
    await expect(page.locator('.notion-block-menu').getByRole('menuitem', { name: /Remove from Favorites/ })).toBeVisible();

    // Rename rewrites the linked page title and the inline block label.
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: 'Rename' }).click();
    const renameInput = page.locator('.notion-page-rename-popover input');
    await expect(renameInput).toBeVisible();
    await renameInput.fill('Families renamed');
    await renameInput.press('Enter');
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.title, ids.childId)).toBe('Families renamed');
    await expect(page.locator(`.bn-block-outer[data-id="${ids.pageBlock}"] .inline-page-title`)).toHaveText('Families renamed');

    // Duplicate copies the LINKED page and inserts a new page block, without
    // navigating away from the page being edited.
    await openBlockMenu(page, ids.pageBlock);
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      return pages.filter((item) => item.title === 'Families renamed copy').length;
    })).toBe(1);
    await expect(page.locator('.blocknote-workspace').getByText('Families renamed copy', { exact: false })).toBeVisible();
    await expect(page.locator('.editor-title')).toHaveValue('Families QA');

    // Move to Trash trashes the linked page and removes the block.
    await openBlockMenu(page, ids.pageBlock);
    await page.locator('.notion-block-menu').getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id, true).catch(() => null);
      return detail?.page?.trashedAt ?? null;
    }, ids.childId)).not.toBeNull();
    await expect(page.locator(`.bn-block-outer[data-id="${ids.pageBlock}"]`)).toHaveCount(0);

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('no active-block marker bar is rendered beside the caret block (owner removed it)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-activebar-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.waitForSelector('.app-shell');

    const ids = await page.evaluate(async () => {
      const detail = await window.alDafter.pages.create({ title: 'Bar QA', parentId: null });
      const probe = detail.page ?? detail;
      const [a] = await window.alDafter.blocks.insert(probe.id, [{ kind: 'paragraph' as never, content: 'First bar paragraph', data: {} }]);
      const [b] = await window.alDafter.blocks.insert(probe.id, [{ kind: 'paragraph' as never, content: 'Second bar paragraph', data: {} }]);
      return { pageId: probe.id, first: a.id, second: b.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    const row = page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Bar QA' }).first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.locator('.blocknote-workspace')).toBeVisible();

    await page.locator(`.bn-block-outer[data-id="${ids.second}"]`).click();
    const barOf = (id: string): Promise<{ width: string; position: string; left: string } | null> => page.evaluate((blockId) => {
      const outer = document.querySelector(`.bn-block-outer[data-id="${blockId}"]`);
      const inner = outer?.querySelector(':scope > .bn-block');
      if (!inner) return null;
      const cs = getComputedStyle(inner, '::before');
      return { width: cs.width, position: cs.position, left: cs.left };
    }, id);

    // The blue caret-block bar was removed by owner ruling (desktop + mobile):
    // no marker style element and no 3px absolute ::before on any block.
    await expect.poll(() => page.evaluate(() => Boolean(document.getElementById('al-active-block-style')))).toBe(false);
    expect((await barOf(ids.second))?.width ?? '3px').not.toBe('3px');
    expect((await barOf(ids.first))?.width ?? '3px').not.toBe('3px');

    await page.locator('.editor-title').click();
    await expect.poll(() => page.evaluate(() => Boolean(document.getElementById('al-active-block-style')))).toBe(false);
    expect((await barOf(ids.second))?.width ?? '3px').not.toBe('3px');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('selecting a non-text custom block (inlinePage) never displays an empty formatting toolbar box', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-empty-toolbar-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.waitForSelector('.app-shell');

    await page.evaluate(async () => {
      const parent = await window.alDafter.pages.create({ title: 'Inline Page Host', icon: '' });
      const child = await window.alDafter.pages.create({ title: 'Nested Update', icon: '', parentId: parent.page.id });
      await window.alDafter.blocks.insert(parent.page.id, [
        { kind: 'paragraph' as never, content: '<p>Select this word</p>', data: {} },
        { kind: 'page' as never, content: '', data: { pageId: child.page.id } },
        { kind: 'heading2' as never, content: '<p>Section below</p>', data: {} },
        { kind: 'paragraph' as never, content: '<p>Extra content far below the inline page link.</p>', data: {} },
      ]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Inline Page Host' }).first().click();
    await expect(page.locator('.inline-page-block')).toBeVisible();

    // Hovering the inlinePage link must anchor its hover card directly below the link (never at the bottom of the editor).
    await page.locator('.inline-page-block').first().hover();
    const hoverCard = page.locator('.inline-page-hover-card').first();
    await expect(hoverCard).toBeVisible();
    const linkRect = await page.locator('.inline-page-block').first().boundingBox();
    const cardRect = await hoverCard.boundingBox();
    expect(linkRect).not.toBeNull();
    expect(cardRect).not.toBeNull();
    expect(Math.abs(cardRect!.y - (linkRect!.y + linkRect!.height))).toBeLessThanOrEqual(12);
    expect(Math.abs(cardRect!.x - linkRect!.x)).toBeLessThanOrEqual(8);

    // Select the inlinePage custom block to trigger ProseMirror NodeSelection.
    const box = await page.locator('.bn-block-content[data-content-type="inlinePage"]').boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width - 10, box!.y + box!.height / 2);
    await expect(page.locator('.ProseMirror-selectednode')).toBeVisible();

    // The empty .bn-formatting-toolbar must stay hidden (zero visible box).
    const toolbarVisible = await page.evaluate(() => {
      const tb = document.querySelector<HTMLElement>('.bn-formatting-toolbar');
      if (!tb) return false;
      const rect = tb.getBoundingClientRect();
      return rect.width > 0 || rect.height > 0;
    });
    expect(toolbarVisible).toBe(false);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('slim formatting toolbar has zero scrollbars, working alignment + overflow menus, and responsive overflow', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-toolbar-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.waitForSelector('.app-shell');

    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Formatting Toolbar Proof', icon: '' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'heading1' as never, content: '<p>Heading Toolbar Check</p>', data: {} },
        { kind: 'paragraph' as never, content: '<p>Sample selectable sentence for toolbar</p>', data: {} },
      ]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    const row = page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Formatting Toolbar Proof' }).first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.locator('.blocknote-workspace')).toBeVisible();

    // Select the heading text to open the floating formatting toolbar.
    const heading = page.locator('.blocknote-workspace .bn-block-content[data-content-type="heading"] .bn-inline-content').first();
    await heading.click({ clickCount: 3 });

    const toolbar = page.locator('.bn-formatting-toolbar');
    await expect(toolbar).toBeVisible({ timeout: 5000 });

    // Slim height, vertical dividers, ZERO horizontal or vertical scrollbars!
    const metrics = await toolbar.evaluate((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        height: rect.height,
        width: rect.width,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        separators: el.querySelectorAll('.bn-toolbar-sep').length,
      };
    });
    expect(metrics.height).toBeLessThanOrEqual(42);
    expect(metrics.overflowX).toBe('visible');
    expect(metrics.overflowY).toBe('visible');
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.clientHeight + 2);
    expect(metrics.separators).toBeGreaterThanOrEqual(3);

    // Alignment dropdown replaces 3 separate buttons and actually centers the heading — and persists across reload!
    await toolbar.locator('[data-test="alignMenu"]').click();
    const alignMenu = page.locator('.bn-formatting-align-menu');
    await expect(alignMenu).toBeVisible({ timeout: 3000 });
    await alignMenu.getByText('Align center').click();
    await expect.poll(async () => page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.blocknote-workspace .bn-block-content[data-content-type="heading"]');
      const block = content?.closest<HTMLElement>('.bn-block');
      return {
        contentAttr: content?.getAttribute('data-text-alignment'),
        blockAttr: block?.getAttribute('data-text-alignment'),
        textAlign: content ? getComputedStyle(content).textAlign : null,
      };
    }), { timeout: 5000 }).toMatchObject({ textAlign: 'center' });

    // Flush blocks, reload Electron page, and assert textAlignment persisted in SQLite!
    await page.evaluate(() => document.dispatchEvent(new Event('al-dafter:flush-blocks')));
    await page.waitForTimeout(450);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Formatting Toolbar Proof' }).first().click();
    await expect(page.locator('.blocknote-workspace')).toBeVisible();
    await expect.poll(async () => page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.blocknote-workspace .bn-block-content[data-content-type="heading"]');
      return content ? getComputedStyle(content).textAlign : null;
    }), { timeout: 5000 }).toBe('center');

    const headingAfterReload = page.locator('.blocknote-workspace .bn-block-content[data-content-type="heading"] .bn-inline-content').first();
    // Bold + ⋮ More formatting -> Clear formatting actually works.
    await headingAfterReload.click({ clickCount: 3 });
    await expect(toolbar).toBeVisible({ timeout: 5000 });
    await toolbar.locator('[data-test="bold"]').click();
    await expect(headingAfterReload.locator('strong')).toHaveCount(1);

    await toolbar.locator('[data-test="formattingMore"]').click();
    const moreMenu = page.locator('.bn-formatting-more-menu');
    await expect(moreMenu).toBeVisible({ timeout: 3000 });
    await expect(moreMenu.getByText('Indent')).toBeVisible();
    await expect(moreMenu.getByText('Outdent')).toBeVisible();
    await moreMenu.getByText('Clear formatting').click();
    await expect(headingAfterReload.locator('strong')).toHaveCount(0);

    // Narrow editor pane (~420px wide with sidebar open): items that don't fit move cleanly under the ⋮ overflow dropdown, still zero scrollbars!
    await page.setViewportSize({ width: 680, height: 800 });
    await page.waitForTimeout(200);
    await headingAfterReload.click({ clickCount: 3 });
    await expect(toolbar).toBeVisible({ timeout: 5000 });
    await expect(toolbar.locator('[data-test="alignMenu"]')).toHaveCount(0);
    const narrowMetrics = await toolbar.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return { width: rect.width, height: rect.height, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    });
    expect(narrowMetrics.width).toBeLessThanOrEqual(420);
    expect(narrowMetrics.height).toBeLessThanOrEqual(42);
    expect(narrowMetrics.scrollWidth).toBeLessThanOrEqual(narrowMetrics.clientWidth + 2);

    await toolbar.locator('[data-test="formattingMore"]').click();
    await expect(moreMenu).toBeVisible({ timeout: 3000 });
    await expect(moreMenu.getByText('Strikethrough')).toBeVisible();
    await expect(moreMenu.getByText('Inline code')).toBeVisible();
    await expect(moreMenu.getByText('Align left')).toBeVisible();
    await moreMenu.getByText('Align left').click();
    await expect.poll(async () => page.evaluate(() => {
      const content = document.querySelector<HTMLElement>('.blocknote-workspace .bn-block-content[data-content-type="heading"]');
      return content ? getComputedStyle(content).textAlign : null;
    }), { timeout: 5000 }).not.toBe('center');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
