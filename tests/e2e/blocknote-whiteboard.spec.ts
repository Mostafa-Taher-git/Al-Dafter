import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir, collectPageErrors, DatabaseSync } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openPageByTitle(page: Page, title: string): Promise<void> {
  await page.locator('.page-tree-row').filter({ hasText: title }).locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-title')).toHaveValue(title);
}

async function blockRows(page: Page, pageTitle: string): Promise<Array<{ id: string; kind: string; content: string; data: Record<string, unknown> }>> {
  return page.evaluate(async (title) => {
    const pages = await window.alDafter.pages.list(false);
    const target = pages.find((item) => item.title === title);
    if (!target) return [];
    const detail = await window.alDafter.pages.get(target.id);
    return detail.blocks.map((block) => ({ id: block.id, kind: block.kind, content: block.content, data: block.data }));
  }, pageTitle);
}

test('BlockNote edits persist, the slash menu has no AI items, and mentions/page links feed backlinks', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-blocknote-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await openFirstPage(page);

    await page.locator('.editor-title').fill('BlockNote core');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await page.keyboard.type('Hello from BlockNote');
    await expect.poll(async () => (await blockRows(page, 'BlockNote core'))[0]?.content ?? '')
      .toContain('Hello from BlockNote');

    // Emptying the document brings back the bottom-centered get-started bar.
    await firstBlock.fill('');
    await expect(page.locator('.get-started')).toBeVisible();

    // Slash menu: all AL-Dafter block types, and no AI item anywhere.
    await firstBlock.click();
    await page.keyboard.type('/');
    const slashMenu = page.locator('.notion-slash-menu');
    await expect(slashMenu).toBeVisible();
    // The imported BlockNote stylesheet + Notion overrides give the menu a real
    // card surface, a bounded scroll area, and one label per group.
    const menuSurface = await slashMenu.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor, maxHeight: style.maxHeight, overflowY: style.overflowY };
    });
    expect(menuSurface.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(menuSurface.background).not.toBe('transparent');
    expect(menuSurface.maxHeight).not.toBe('none');
    expect(menuSurface.overflowY).toMatch(/auto|scroll/);
    const groupLabels = (await slashMenu.locator('.notion-slash-group').allTextContents()).map((label) => label.trim()).filter(Boolean);
    expect(groupLabels.length).toBeGreaterThan(0);
    expect(new Set(groupLabels).size).toBe(groupLabels.length);
    const slashTitles = await slashMenu.locator('.notion-slash-title').allTextContents();
    expect(slashTitles).toContain('Whiteboard');
    expect(slashTitles).toContain('Callout');
    expect(slashTitles).toContain('Block equation');
    expect(slashTitles.filter((title) => /\bAI\b|Ask AI|Improve writing|Summarize|Continue writing|Translate/i.test(title))).toEqual([]);
    await page.keyboard.press('Escape');

    // The gutter +/⋮⋮ controls are quiet icon buttons at rest, never gray slabs.
    await firstBlock.hover();
    const sideMenuButton = page.locator('.bn-side-menu button:visible').first();
    await expect(sideMenuButton).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(sideMenuButton).toHaveCSS('width', '24px');

    // The get-started bar inserts real blocks into the blank page and the
    // BlockNote document mirrors them.
    await firstBlock.fill('');
    await expect(page.locator('.get-started')).toBeVisible();
    await page.locator('.get-started').getByRole('button', { name: 'Whiteboard', exact: true }).click();
    await expect(page.locator('.whiteboard')).toBeVisible();

    // Pages for @ mention and [[ page link.
    const targets = await page.evaluate(async () => {
      const mention = await window.alDafter.pages.create({ title: 'Mention target' });
      const link = await window.alDafter.pages.create({ title: 'Link target' });
      return { mention: mention.page.id, link: link.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'BlockNote core');

    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.type('@Mention');
    await page.locator('.bn-suggestion-menu-item').filter({ hasText: 'Mention target' }).first().click();
    await page.keyboard.type(' [[Link');
    await page.locator('.bn-suggestion-menu-item').filter({ hasText: 'Link target' }).first().click();

    await expect.poll(async () => page.evaluate(async (ids) => {
      const mentionLinks = await window.alDafter.backlinks(ids.mention);
      const pageLinks = await window.alDafter.backlinks(ids.link);
      return { mention: mentionLinks.length, link: pageLinks.length };
    }, targets)).toEqual({ mention: 1, link: 1 });

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('heading typography keeps the authentic Notion scale', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-headings-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await openFirstPage(page);

    await page.locator('.editor-title').fill('Heading scale');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    const first = page.locator('.bn-inline-content').first();
    await first.click();
    await page.keyboard.type('# One');
    await page.keyboard.press('Enter');
    await page.keyboard.type('## Two');
    await page.keyboard.press('Enter');
    await page.keyboard.type('### Three');

    const sizes = await page.evaluate(() => {
      const headings = [...document.querySelectorAll<HTMLElement>("[data-content-type='heading'] .bn-inline-content")];
      return headings.map((element) => ({
        tag: element.tagName,
        fontSize: Number.parseFloat(getComputedStyle(element).fontSize),
        lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
        weight: getComputedStyle(element).fontWeight,
      }));
    });
    expect(sizes.length).toBe(3);
    const h1 = sizes[0]!;
    expect(h1.tag).toBe('H1');
    expect(h1.fontSize).toBeGreaterThanOrEqual(28);
    expect(h1.fontSize).toBeCloseTo(30, 0);
    expect(h1.lineHeight).toBeGreaterThan(h1.fontSize);
    expect(Number(h1.weight)).toBeGreaterThanOrEqual(600);
    expect(sizes[1]!.fontSize).toBeCloseTo(24, 0);
    expect(sizes[2]!.fontSize).toBeCloseTo(20, 0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('synced block copies propagate edits to the source and refresh sibling copies', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-synced-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await openFirstPage(page);

    await page.locator('.editor-title').fill('Synced page');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/synced');
    await page.keyboard.press('Enter');
    await expect(page.locator('.synced-block')).toBeVisible();
    await page.keyboard.type('shared text');
    await expect.poll(async () => (await blockRows(page, 'Synced page')).find((block) => block.kind === 'syncedBlock')?.content ?? '')
      .toContain('shared text');
    const source = (await blockRows(page, 'Synced page')).find((block) => block.kind === 'syncedBlock');
    expect(source?.id).toBeTruthy();
    expect(String(source?.data.syncSourceId || source?.id)).toBe(source?.id);

    // A copy that points back at the source, exactly like a duplicated block.
    await page.evaluate(async (sourceId) => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => item.title === 'Synced page');
      if (!target) throw new Error('page missing');
      const detail = await window.alDafter.pages.get(target.id);
      const original = detail.blocks.find((block) => block.id === sourceId);
      await window.alDafter.blocks.insert(target.id, [{ kind: 'syncedBlock', content: original?.content ?? '<p>shared text</p>', data: { syncSourceId: sourceId, syncOriginal: false } }]);
    }, source!.id);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Synced page');
    await expect(page.locator('.synced-block')).toHaveCount(2);

    const copy = page.locator('.synced-block').nth(1);
    await expect(copy.locator('.synced-block-badge')).toContainText('Synced copy');
    await copy.locator('.synced-block-content').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited');

    // The storage layer propagates the copy edit back to the source...
    await expect.poll(async () => (await blockRows(page, 'Synced page')).find((block) => block.id === source!.id)?.content ?? '')
      .toContain('edited');
    // ...and the mounted source block refreshes through the page-detail merge.
    await expect.poll(async () => page.locator('.synced-block').first().innerText())
      .toContain('edited');

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('external block updates merge into an open, idle BlockNote document', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-external-merge-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await openFirstPage(page);

    await page.locator('.editor-title').fill('Live merge');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('first draft');
    await expect.poll(async () => (await blockRows(page, 'Live merge'))[0]?.content ?? '').toContain('first draft');
    const blockId = (await blockRows(page, 'Live merge'))[0]!.id;
    // Probe: a remount would lose this attribute, an in-place merge keeps it.
    await page.locator('.bn-editor').evaluate((element) => element.setAttribute('data-merge-probe', 'kept'));

    // Another process (P2P materialisation / MCP) writes the block on its own
    // SQLite connection. The page row is untouched, so this can only reach the
    // open editor through the sync event and the detail merge.
    const external = new DatabaseSync(join(dataDir, 'al-dafter-notion.sqlite'));
    try {
      external.prepare('UPDATE blocks SET content = ?, content_text = ?, content_search = ?, revision = revision + 1, updated_at = ? WHERE id = ?')
        .run('<p>remote merge update</p>', 'remote merge update', 'remote merge update', Date.now(), blockId);
    } finally {
      external.close();
    }
    await page.evaluate(() => window.dispatchEvent(new Event('al-dafter:p2p-synced')));

    // No reload and no page switch: the open editor reconciles the incoming detail.
    await expect.poll(async () => page.locator('.bn-inline-content').first().innerText(), { timeout: 15000 })
      .toContain('remote merge update');
    expect(await page.locator('.bn-editor[data-merge-probe="kept"]').count()).toBe(1);

    // The merged document is the new baseline: no write-back may resurrect the draft.
    await page.waitForTimeout(1500);
    expect((await blockRows(page, 'Live merge'))[0]!.content).toContain('remote merge update');

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('native transparent whiteboard draws, resizes and restores across reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-whiteboard-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await openFirstPage(page);

    await page.locator('.editor-title').fill('Whiteboard page');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/whiteboard');
    await page.keyboard.press('Enter');
    const board = page.locator('.whiteboard');
    await expect(board).toBeVisible();
    await page.keyboard.press('Escape');
    await board.locator('.whiteboard-svg').click({ position: { x: 20, y: 20 } });

    // Transparent canvas: no opaque background is painted on the frame.
    const background = await board.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(['rgba(0, 0, 0, 0)', 'transparent']).toContain(background);

    await page.getByRole('button', { name: 'Pen', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pen', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const canvas = page.locator('.whiteboard-svg');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    if (!box) throw new Error('Whiteboard canvas has no box');
    // Start below the top floating toolbar (which can wrap to two rows on narrower viewports).
    const startY = box.y + Math.max(130, Math.round(box.height * 0.45));
    await page.mouse.move(box.x + 80, startY);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.move(box.x + 180, startY + 60, { steps: 12 });
    await page.waitForTimeout(60);
    await page.mouse.move(box.x + 240, startY + 30, { steps: 12 });
    await page.waitForTimeout(60);
    await page.mouse.up();
    await expect(page.locator('.whiteboard-element')).toHaveCount(1);

    // Freely resize the frame from the corner handle.
    const handle = page.locator('.whiteboard-resize-corner');
    await handle.scrollIntoViewIfNeeded();
    const handleBox = await handle.boundingBox();
    expect(handleBox).toBeTruthy();
    if (!handleBox) throw new Error('Whiteboard resize handle has no box');
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 140, handleBox.y + 90, { steps: 6 });
    await page.mouse.up();

    await expect.poll(async () => {
      const block = (await blockRows(page, 'Whiteboard page')).find((item) => item.kind === 'whiteboard');
      const elements = Array.isArray(block?.data.elements) ? block.data.elements : [];
      return { elements: elements.length, width: Number(block?.data.width ?? 0), height: Number(block?.data.height ?? 0) };
    }).toMatchObject({ elements: 1 });
    const stored = (await blockRows(page, 'Whiteboard page')).find((item) => item.kind === 'whiteboard');
    expect(Number(stored?.data.width)).toBeGreaterThan(320);
    expect(Number(stored?.data.height)).toBeGreaterThan(240);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Whiteboard page');
    await expect(page.locator('.whiteboard')).toBeVisible();
    await expect(page.locator('.whiteboard-element')).toHaveCount(1);
    const width = await page.locator('.whiteboard').evaluate((element) => Number.parseFloat((element as HTMLElement).style.width || '0'));
    expect(width).toBeGreaterThan(320);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

