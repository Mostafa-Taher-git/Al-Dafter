import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

async function openHandleMenu(page: Page, blockIndex = 0): Promise<void> {
  const block = page.locator('.bn-inline-content').nth(blockIndex);
  await expect(block).toBeVisible();
  await block.scrollIntoViewIfNeeded();
  await block.hover({ position: { x: 20, y: 10 } });
  const handle = page.locator('.bn-side-menu button').filter({ has: page.locator('[data-test="dragHandle"]') }).first();
  await expect(handle).toBeVisible();
  await handle.click();
  await expect(page.locator('.bn-drag-handle-menu')).toBeVisible();
}

test('block handle menu opens with the full Notion action set and runs every action', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Handle menu block');
    await page.waitForTimeout(400);

    await openHandleMenu(page);
    const menu = page.locator('.bn-drag-handle-menu');
    for (const label of ['Turn into', 'Color', 'Copy link to block', 'Duplicate', 'Move to', 'Delete', 'Comment']) {
      await expect(menu.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(menu.locator('.ws-block-menu-footer')).toContainText('Last edited');

    // Block grip menu omits the redundant Search actions box.
    await expect(menu.locator('.ws-block-menu-search, input')).toHaveCount(0);

    // Text and background colors apply and survive a reload.
    await menu.getByText('Color', { exact: true }).hover();
    const colorMenu = page.locator('.ws-color-submenu');
    await expect(colorMenu).toBeVisible();
    await colorMenu.getByRole('menuitem', { name: 'Red text', exact: true }).click();
    await openHandleMenu(page);
    await menu.getByText('Color', { exact: true }).hover();
    await colorMenu.getByRole('menuitem', { name: 'Blue background', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const detail = await window.alDafter.pages.get(pages.find((item) => !item.hiddenInTree)!.id);
      return detail.blocks[0]?.data;
    })).toMatchObject({ textColor: 'red', backgroundColor: 'blue' });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const detail = await window.alDafter.pages.get(pages.find((item) => !item.hiddenInTree)!.id);
      return detail.blocks[0]?.data;
    })).toMatchObject({ textColor: 'red', backgroundColor: 'blue' });

    // Move to opens a standalone click-to-open Move page to... card (never on hover, collapsed tree, no Top/Up/Down/Bottom clutter).
    await openHandleMenu(page);
    await menu.getByText('Move to', { exact: true }).hover();
    await page.waitForTimeout(160);
    await expect(page.locator('.ws-move-popover')).toHaveCount(0);
    await menu.getByText('Move to', { exact: true }).click();
    await expect(menu).toHaveCount(0);
    const moveCard = page.locator('.ws-move-popover');
    await expect(moveCard).toBeVisible();
    await expect(moveCard.getByPlaceholder('Move page to...')).toBeVisible();
    await expect(moveCard.locator('.ws-move-section-label')).toHaveText('Pages');
    await expect(moveCard.getByText('Within this page', { exact: true })).toHaveCount(0);
    await expect(moveCard.getByRole('menuitem', { name: 'Up', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(moveCard).toHaveCount(0);
    await expect(page.locator('.toast.error')).toHaveCount(0);

    // Turn into -> Heading 1.
    await openHandleMenu(page);
    await menu.getByText('Turn into', { exact: true }).hover();
    const submenu = page.locator('.bn-drag-handle-submenu');
    await expect(submenu).toBeVisible();
    // Every Turn into row shares an aligned checkmark slot (Page must not shift right).
    const alignOffset = await submenu.getByRole('menuitem').evaluateAll((items) => {
      const labelSpan = (label: string) => items
        .map((item) => item.querySelectorAll('span')[1])
        .find((span) => span?.textContent?.trim() === label);
      const textSpan = labelSpan('Text');
      const headingSpan = labelSpan('Heading 1');
      const pageSpan = labelSpan('Page');
      if (!textSpan || !headingSpan || !pageSpan) return 99;
      return Math.max(
        Math.abs(textSpan.getBoundingClientRect().left - pageSpan.getBoundingClientRect().left),
        Math.abs(headingSpan.getBoundingClientRect().left - pageSpan.getBoundingClientRect().left),
      );
    });
    expect(alignOffset).toBeLessThanOrEqual(1);
    await submenu.getByText('Heading 1', { exact: true }).click();
    await expect(page.locator('h1.bn-inline-content')).toHaveCount(1);

    // Turn into -> Block equation preserves the block's text instead of wiping it blank.
    await page.locator('h1.bn-inline-content').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('E = mc^2');
    await openHandleMenu(page, 1);
    await menu.getByText('Turn into', { exact: true }).hover();
    await expect(submenu).toBeVisible();
    await submenu.getByRole('menuitem', { name: 'Block equation', exact: true }).click();
    await expect(page.locator('.equation-block .katex').first()).toBeVisible();
    await expect(page.locator('.equation-block').first()).toContainText('mc');
    // Remove the equation block so the rest of the test inspects block 0 cleanly.
    await page.locator('.equation-block').first().hover({ position: { x: 10, y: 10 } });
    await page.locator('.bn-side-menu button').filter({ has: page.locator('[data-test="dragHandle"]') }).first().click();
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /Delete/ }).click();

    // Duplicate then Delete.
    const before = await page.locator('.bn-block-outer').count();
    await openHandleMenu(page);
    await menu.getByText('Duplicate', { exact: true }).click();
    await expect.poll(() => page.locator('.bn-block-outer').count()).toBeGreaterThan(before);
    const afterDuplicate = await page.locator('.bn-block-outer').count();
    await openHandleMenu(page);
    await menu.getByText('Delete', { exact: true }).click();
    await expect.poll(() => page.locator('.bn-block-outer').count()).toBe(afterDuplicate - 1);

    // Copy link writes #block=<id>.
    await openHandleMenu(page);
    await menu.getByText('Copy link to block', { exact: true }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText()), { timeout: 10000 }).toMatch(/#block=[0-9a-f-]{36}/);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('grip menu anchors to the handle rect, flyouts sit beside items, footer stacks and the gutter aligns', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Anchoring and flyout probe block');
    await page.waitForTimeout(300);

    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      await page.locator('.bn-inline-content').first().hover({ position: { x: 20, y: 10 } });
      const grip = page.locator('.bn-side-menu .bn-button').last();
      await expect(grip).toBeVisible();
      const gripRect = (await grip.boundingBox())!;
      await grip.click();
      const menu = page.locator('.ws-block-menu');
      await expect(menu).toBeVisible();
      await page.waitForTimeout(180);
      const menuRect = (await menu.boundingBox())!;
      // Notion placement: opens cleanly to the LEFT of the grip dots at desktop widths.
      expect(menuRect.x + menuRect.width, `menu left of grip at ${width}`).toBeLessThanOrEqual(gripRect.x + 8);
      expect(menuRect.x, `menu stays inside viewport at ${width}`).toBeGreaterThanOrEqual(0);
      expect(Math.abs(menuRect.y - gripRect.y), `menu aligned with grip at ${width}`).toBeLessThanOrEqual(10);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }

    // Flyouts open beside the parent item without resizing the parent menu.
    await page.locator('.bn-inline-content').first().hover();
    await page.locator('.bn-side-menu .bn-button').last().click();
    const menu = page.locator('.ws-block-menu');
    await expect(menu).toBeVisible();
    const heightBefore = (await menu.boundingBox())!.height;
    const turnItem = menu.getByRole('menuitem', { name: /Turn into/ });
    const itemRect = (await turnItem.boundingBox())!;
    await turnItem.hover();
    const flyout = page.locator('.bn-drag-handle-submenu').first();
    await expect(flyout).toBeVisible();
    await page.waitForTimeout(150);
    const flyoutRect = (await flyout.boundingBox())!;
    expect(flyoutRect.x).toBeGreaterThanOrEqual(itemRect.x + itemRect.width - 4);
    expect(Math.abs(flyoutRect.y - itemRect.y)).toBeLessThanOrEqual(6);
    const heightAfter = (await menu.boundingBox())!.height;
    expect(Math.abs(heightAfter - heightBefore)).toBeLessThanOrEqual(2);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // Footer is three stacked lines, not one crammed line.
    await page.locator('.bn-inline-content').first().hover();
    await page.locator('.bn-side-menu .bn-button').last().click();
    const footerLines = await page.locator('.ws-block-menu-footer > span').evaluateAll((spans) => spans.map((span) => span.getBoundingClientRect().toJSON()));
    expect(footerLines.length).toBeGreaterThanOrEqual(3);
    for (let index = 1; index < footerLines.length; index += 1) {
      expect(footerLines[index]!.y).toBeGreaterThan(footerLines[index - 1]!.y);
    }
    await page.keyboard.press('Escape');

    // Gutter: + and grip share one 24px box, centers equal, for paragraph and heading.
    for (const heading of [false, true]) {
      if (heading) {
        await page.locator('.bn-inline-content').first().click();
        await page.keyboard.press('Control+a');
        await page.locator('.bn-side-menu .bn-button').last().click();
        await page.locator('.ws-block-menu').getByRole('menuitem', { name: /Turn into/ }).hover();
        await page.locator('.bn-drag-handle-submenu').getByRole('menuitem', { name: 'Heading 1', exact: true }).click();
        await expect(page.locator('h1.bn-inline-content')).toHaveCount(1);
        await page.keyboard.press('Escape');
      }
      await page.locator('.bn-inline-content').first().hover();
      const buttons = page.locator('.bn-side-menu .bn-button');
      await expect.poll(async () => {
        const plus = await buttons.first().boundingBox();
        const handle = await buttons.last().boundingBox();
        if (!plus || !handle) return 99;
        return Math.max(
          Math.abs(plus.height - handle.height),
          Math.abs((plus.y + plus.height / 2) - (handle.y + handle.height / 2)),
        );
      }, { timeout: 5000 }).toBeLessThanOrEqual(1);
    }
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('target block highlights while open and callout Edit icon persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Highlight probe');
    await page.waitForTimeout(300);

    await openHandleMenu(page);
    const targetBlock = page.locator('.bn-block-outer').first().locator('.bn-block').first();
    const background = await targetBlock.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');
    await page.keyboard.press('Escape');
    await expect.poll(() => targetBlock.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)');

    // Collapsed sidebar: the menu still anchors to the grip without clipping off-screen.
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
    await page.locator('.bn-inline-content').first().hover();
    const gripCollapsed = (await page.locator('.bn-side-menu .bn-button').last().boundingBox())!;
    await page.locator('.bn-side-menu .bn-button').last().click();
    const menuCollapsed = (await page.locator('.ws-block-menu').boundingBox())!;
    expect(menuCollapsed.x).toBeGreaterThanOrEqual(0);
    expect(Math.abs(menuCollapsed.y - gripCollapsed.y)).toBeLessThanOrEqual(10);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.waitForTimeout(200);

    // Callout Edit icon: pick a new emoji and a color, persisted in block props.
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/callout');
    await page.locator('.ws-slash-item').filter({ hasText: 'Callout' }).first().click();
    const callout = page.locator('.callout-block').first();
    await expect(callout).toBeVisible();
    await callout.locator('.callout-icon').hover();
    await page.locator('.bn-side-menu .bn-button').last().click();
    const menu = page.locator('.ws-block-menu');
    await expect(menu).toBeVisible();
    await expect(menu.locator('.ws-block-menu-type')).toHaveText('Callout');
    await menu.getByRole('menuitem', { name: /Edit icon/ }).click();
    const iconFlyout = page.locator('.ws-callout-flyout');
    await expect(iconFlyout).toBeVisible();
    await iconFlyout.getByRole('menuitem', { name: '🔥' }).click();
    await expect(callout.locator('.callout-icon')).toHaveText('🔥');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const detail = await window.alDafter.pages.get(pages.find((item) => !item.hiddenInTree)!.id);
      return detail.blocks.find((block) => block.kind === 'callout')?.data.icon;
    })).toBe('🔥');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Turn into: Heading 4, Page and 2 columns round-trip', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await page.keyboard.type('FU2 block text');
    await page.waitForTimeout(300);

    const turnInto = async (label: string, index = 0): Promise<void> => {
      await openHandleMenu(page, index);
      const menu = page.locator('.ws-block-menu');
      await menu.getByRole('menuitem', { name: /Turn into/ }).click();
      const flyout = page.locator('.bn-drag-handle-submenu').first();
      await expect(flyout).toBeVisible();
      await flyout.getByRole('menuitem', { name: label, exact: true }).click();
      await page.waitForTimeout(700);
    };

    // Notion order inside the flyout: Page/Page in after Heading 4, 2 columns before Divider.
    await openHandleMenu(page);
    await page.locator('.ws-block-menu').getByRole('menuitem', { name: /Turn into/ }).click();
    const orderFlyout = page.locator('.bn-drag-handle-submenu').first();
    await expect(orderFlyout).toBeVisible();
    const labels = await orderFlyout.getByRole('menuitem').evaluateAll((items) => items.map((item) => item.textContent?.trim() ?? ''));
    const indexOf = (label: string): number => labels.findIndex((text) => text === label);
    expect(indexOf('Heading 4')).toBeLessThan(indexOf('Page'));
    expect(indexOf('Page')).toBeLessThan(indexOf('Page in'));
    expect(indexOf('Page in')).toBeLessThan(indexOf('Bulleted list'));
    expect(indexOf('Toggle heading 4')).toBeLessThan(indexOf('2 columns'));
    expect(indexOf('2 columns')).toBeLessThan(indexOf('Divider'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.ws-block-menu')).toHaveCount(0);

    // Heading 4 persists across a reload.
    await turnInto('Heading 4');
    await expect(page.locator('h4.bn-inline-content')).toHaveCount(1);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await expect(page.locator('h4.bn-inline-content').first()).toHaveText('FU2 block text');

    // 2 columns keeps the content in column 1 and round-trips.
    await page.locator('h4.bn-inline-content').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Two column source');
    await page.waitForTimeout(300);
    await turnInto('2 columns', await page.locator('.bn-inline-content').count() - 1);
    const frame = page.locator('.column-list-frame').first();
    await expect(frame).toBeVisible();
    expect(await frame.evaluate((element) => getComputedStyle(element).display)).toBe('grid');
    await expect(frame).toContainText('Two column source');
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    await expect(page.locator('.column-list-frame').first()).toContainText('Two column source');
    expect(await page.locator('.column-list-frame').first().evaluate((element) => getComputedStyle(element).display)).toBe('grid');

    // Page creates a real child page + inline page block.
    await page.locator('.bn-inline-content').last().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('FU2 page title');
    await page.waitForTimeout(300);
    await turnInto('Page', await page.locator('.bn-inline-content').count() - 1);
    await expect(page.locator('.inline-page-block').first()).toBeVisible();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(true);
      return pages.some((item) => item.title === 'FU2 page title');
    })).toBe(true);

  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Turn into > Page in creates the page under the chosen parent', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const parentId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'FU2 parent target' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await page.keyboard.type('FU2 page in title');
    await page.waitForTimeout(300);

    await openHandleMenu(page);
    const menu = page.locator('.ws-block-menu');
    await menu.getByRole('menuitem', { name: /Turn into/ }).click();
    const turnFlyout = page.locator('.bn-drag-handle-submenu').first();
    await expect(turnFlyout).toBeVisible();
    const pageInItem = turnFlyout.getByRole('menuitem', { name: 'Page in', exact: true });
    await pageInItem.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const itemRect = (await pageInItem.boundingBox())!;
    const turnRect = (await turnFlyout.evaluate((element) => element.closest('[data-radix-popper-content-wrapper]')?.getBoundingClientRect().toJSON())) as DOMRect;
    await pageInItem.click();
    const pageInFlyout = page.locator('.ws-pagein-flyout');
    await expect(pageInFlyout).toBeVisible();
    await page.waitForTimeout(250);
    const pickerRect = (await pageInFlyout.evaluate((element) => element.closest('[data-radix-popper-content-wrapper]')?.getBoundingClientRect().toJSON())) as DOMRect;
    // All three layers stay visible simultaneously.
    await expect(page.getByRole('menu', { name: 'Block actions' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Turn into' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Page in' })).toBeVisible();
    // Picker sits just outside the Turn flyout, top aligned with its item.
    expect(Math.abs(pickerRect.y - itemRect.y), 'picker top aligned').toBeLessThanOrEqual(10);
    const gap = pickerRect.x - turnRect.right;
    expect(gap, 'picker gap from Turn flyout').toBeGreaterThanOrEqual(0);
    expect(gap, 'picker gap from Turn flyout').toBeLessThanOrEqual(12);
    await pageInFlyout.getByLabel('Search parent pages').fill('FU2 parent target');
    await pageInFlyout.getByRole('menuitem', { name: /FU2 parent target/ }).click();
    await expect.poll(() => page.evaluate(async (parent) => {
      const pages = await window.alDafter.pages.list(true);
      return pages.find((item) => item.title === 'FU2 page in title')?.parentId === parent;
    }, parentId), { timeout: 15000 }).toBe(true);
    await expect(page.locator('.inline-page-block').first()).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


test('multi-block selection: header count, homogeneous gate, duplicate and delete all', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-handle-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Multi select page' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'paragraph', content: '<p>Alpha block</p>' },
        { kind: 'paragraph', content: '<p>Beta block</p>' },
        { kind: 'paragraph', content: '<p>Gamma block</p>' },
        { kind: 'heading2', content: '<h2>Heading block</h2>' },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    const selectRange = async (first: number, second: number): Promise<void> => {
      await page.locator('.bn-inline-content').nth(first).click();
      await page.keyboard.down('Shift');
      await page.locator('.bn-inline-content').nth(second).click();
      await page.keyboard.up('Shift');
    };
    const menu = page.locator('.ws-block-menu');
    const outerCount = (): Promise<number> => page.locator('.bn-block-outer').count();
    const openMenuOn = async (index: number): Promise<number> => {
      await page.locator('.bn-block-outer').nth(index).hover({ position: { x: 4, y: 8 } });
      await page.locator('.bn-side-menu .bn-button').last().click();
      await expect(menu).toBeVisible();
      const label = await menu.locator('.ws-block-menu-type').innerText();
      const count = Number(label.split(' ')[0]);
      expect(label).toMatch(/^\d+ blocks$/i);
      expect(count).toBeGreaterThan(1);
      return count;
    };

    // Mixed paragraph + heading: Turn into is hidden.
    await selectRange(1, 3);
    await openMenuOn(1);
    await expect(menu.getByRole('menuitem', { name: /Turn into/ })).toHaveCount(0);
    await expect(page.locator('style[data-handle-highlight]')).toHaveCount(1);
    await page.keyboard.press('Escape');

    // Duplicate all selected blocks.
    await selectRange(1, 2);
    const selectedForDuplicate = await openMenuOn(1);
    const beforeDuplicate = await outerCount();
    await menu.getByRole('menuitem', { name: /Duplicate all/ }).click();
    await expect.poll(outerCount).toBe(beforeDuplicate + selectedForDuplicate);

    // Delete all selected blocks.
    await selectRange(1, 2);
    const selectedForDelete = await openMenuOn(1);
    const beforeDelete = await outerCount();
    await menu.getByRole('menuitem', { name: /Delete all/ }).click();
    await expect.poll(outerCount).toBe(beforeDelete - selectedForDelete);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('hovering away from submenu triggers onto non-submenu items closes open flyouts cleanly while diagonal aim keeps them open', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-submenu-intent-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await page.keyboard.type('Submenu hover intent test');
    await page.waitForTimeout(250);

    await openHandleMenu(page, 0);
    const menu = page.locator('.ws-block-menu');
    await expect(menu).toBeVisible();

    // Opening the menu by click must not leave a stuck focus ring on the first item.
    const firstItemFocused = await menu.getByRole('menuitem').first().evaluate((el) => el === document.activeElement);
    expect(firstItemFocused).toBe(false);

    // Hover Color -> opens Color flyout; hover Delete -> closes Color flyout cleanly.
    await menu.getByRole('menuitem', { name: /Color/ }).hover();
    await expect(page.locator('.ws-color-submenu')).toBeVisible();
    await menu.getByRole('menuitem', { name: /Delete/ }).hover();
    await expect(page.locator('.ws-color-submenu')).toHaveCount(0);

    // Hover Move to must NOT open a flyout (Move to is click-to-open standalone card).
    await menu.getByRole('menuitem', { name: /Move to/ }).hover();
    await page.waitForTimeout(160);
    await expect(page.locator('.ws-move-popover')).toHaveCount(0);
    await expect(page.locator('.ws-move-submenu')).toHaveCount(0);

    // Hover Turn into -> Page in -> hover Heading 1 closes Page in while keeping Turn into open -> hover Duplicate closes Turn into.
    await menu.getByRole('menuitem', { name: /Turn into/ }).hover();
    const turnFlyout = page.locator('.bn-drag-handle-submenu').first();
    await expect(turnFlyout).toBeVisible();
    await turnFlyout.getByRole('menuitem', { name: 'Page in', exact: true }).hover();
    await expect(page.locator('.ws-pagein-flyout')).toBeVisible();
    await turnFlyout.getByRole('menuitem', { name: 'Heading 1', exact: true }).hover();
    await expect(page.locator('.ws-pagein-flyout')).toHaveCount(0);
    await expect(turnFlyout).toBeVisible();
    await menu.getByRole('menuitem', { name: /Duplicate/ }).hover();
    await expect(page.locator('.bn-drag-handle-submenu')).toHaveCount(0);

    // Diagonal movement from Color toward a lower swatch across sibling items keeps Color open.
    const colorTrigger = menu.getByRole('menuitem', { name: /Color/ });
    await colorTrigger.hover();
    const colorFlyout = page.locator('.ws-color-submenu');
    await expect(colorFlyout).toBeVisible();
    const triggerBox = (await colorTrigger.boundingBox())!;
    const greenRow = colorFlyout.getByRole('menuitem', { name: /Green background/ });
    const greenBox = (await greenRow.boundingBox())!;
    await page.mouse.move(triggerBox.x + triggerBox.width * 0.5, triggerBox.y + triggerBox.height * 0.5);
    await page.mouse.move(greenBox.x + 24, greenBox.y + greenBox.height * 0.5, { steps: 10 });
    await expect(colorFlyout).toBeVisible();
    await greenRow.click();
    await expect(page.locator('.ws-block-menu')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

