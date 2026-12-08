import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, seedSprint5Database, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter K — help/keyboard-shortcuts: page shortcuts (ctrl+L,
// ctrl+shift+U), block shortcuts (ctrl+/, ctrl+D, ctrl+enter, ctrl+alt+T),
// link flow (ctrl+K over a selection), database peek navigation
// (ctrl+J / ctrl+K), zoom (ctrl+= / ctrl+-), media full-screen (space),
// mouse block selection (shift+click), and the + / [[ command menus.

async function openLetterKPage(page: import('@playwright/test').Page): Promise<string> {
  const pageId = await page.evaluate(async () => {
    const detail = await window.alDafter.pages.create({ title: 'Letter K page' });
    return detail.page.id;
  });
  // Raw pages.create never pushes a live tree update — reload first.
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.page-tree-row').filter({ hasText: 'Letter K page' }).click();
  await expect(page.locator('.editor-title')).toHaveValue('Letter K page');
  // A title-only page renders no block editor until Enter materializes block 1.
  await page.locator('.editor-title').press('Enter');
  await page.waitForSelector('.bn-inline-content');
  return pageId;
}

async function selectLine(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('.bn-inline-content');
    if (!editor) throw new Error('no editor');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

test('zooms the app with ctrl+= and ctrl+-', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1);
    await page.keyboard.press('Control+=');
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.1);
    await page.keyboard.press('Control+=');
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.2);
    await page.keyboard.press('Control+-');
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.1);
    await page.keyboard.press('Control+Shift+0');
    // ctrl+shift+0 is a block-kind shortcut (text) — zoom must be unchanged by it.
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.1);
    await page.keyboard.press('Control+0');
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1);
    await expect(page.locator('.zoom-indicator')).toHaveText('100%');

    // Ctrl+Wheel zooms the same factor and shows the indicator.
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    expect(await page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.1);
    await expect(page.locator('.zoom-indicator')).toHaveText('110%');

    // The factor persists in settings and is restored on the next launch.
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get('app-settings', {})).zoomFactor)).toBe(1.1);
    await app.close();
    app = undefined;
    const relaunched = await launch(dataDir);
    app = relaunched.app;
    await expect.poll(() => relaunched.page.evaluate(() => window.alDafter.zoom.factor())).toBe(1.1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('copies the local page URL with ctrl+L', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    await page.keyboard.press('Control+l');
    const toast = page.locator('.toast.notice');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('Local page link copied.');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('duplicates the block with ctrl+D', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    await page.keyboard.type('Duplicate me');
    const before = await page.locator('.bn-block-outer[data-id]').count();
    await page.keyboard.press('Control+d');
    await expect(async () => {
      expect(await page.locator('.bn-block-outer[data-id]').count()).toBe(before + 1);
    }).toPass({ timeout: 10000 });
    await expect(page.locator('.bn-inline-content', { hasText: 'Duplicate me' })).toHaveCount(2);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('checks and unchecks a to-do with ctrl+enter', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    await page.keyboard.type('/');
    await page.keyboard.type('check');
    await page.locator('.bn-suggestion-menu-item').filter({ hasText: 'Check List' }).first().click();
    const box = page.locator("[data-content-type='checkListItem'] input[type='checkbox']");
    await expect(box).toBeVisible();
    await page.keyboard.type('Ship Letter K');
    await expect(box).not.toBeChecked();
    await page.keyboard.press('Control+Enter');
    await expect(box).toBeChecked();
    await page.keyboard.press('Control+Enter');
    await expect(box).not.toBeChecked();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('expands and closes all toggles with ctrl+alt+T', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    let toggleCount = 0;
    for (const label of ['Toggle one', 'Toggle two']) {
      await page.keyboard.type('/');
      await page.keyboard.type('Toggle');
      await page.locator('.bn-suggestion-menu-item').filter({ hasText: 'Toggle' }).first().click();
      await expect(async () => {
        expect(await page.locator('.toggle-arrow').count()).toBeGreaterThan(toggleCount);
      }).toPass({ timeout: 10000 });
      toggleCount = await page.locator('.toggle-arrow').count();
      await page.keyboard.type(label);
      // Enter creates the next block asynchronously — wait for it before typing
      // or characters race into the previous block.
      const blocksBeforeFirstEnter = await page.locator('.bn-inline-content').count();
      await page.keyboard.press('Enter');
      await expect(page.locator('.bn-inline-content')).toHaveCount(blocksBeforeFirstEnter + 1);
      await page.keyboard.type('Body text');
      const blocksBeforeSecondEnter = await page.locator('.bn-inline-content').count();
      await page.keyboard.press('Enter');
      await expect(page.locator('.bn-inline-content')).toHaveCount(blocksBeforeSecondEnter + 1);
    }
    const arrows = page.locator('.toggle-arrow');
    expect(await arrows.count()).toBeGreaterThanOrEqual(2);
    await expect(async () => {
      const collapsed = await page.locator('.toggle-arrow[aria-expanded="false"]').count();
      expect(collapsed).toBe(0);
    }).toPass({ timeout: 10000 });
    await page.keyboard.press('Control+Alt+t');
    await expect(async () => {
      const total = await arrows.count();
      const collapsed = await page.locator('.toggle-arrow[aria-expanded="false"]').count();
      expect(collapsed).toBe(total);
    }).toPass({ timeout: 10000 });
    await page.keyboard.press('Control+Alt+t');
    await expect(async () => {
      expect(await page.locator('.toggle-arrow[aria-expanded="false"]').count()).toBe(0);
    }).toPass({ timeout: 10000 });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('ctrl+K opens the link dialog over a selection and search otherwise', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.bn-inline-content').first();
    await editor.click();
    await page.keyboard.type('Link this sentence');
    await selectLine(page);
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Add link' });
    await expect(dialog).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Search workspace' })).toHaveCount(0);
    const input = page.getByLabel('Page link URL');
    await input.fill('https://example.com/notion');
    await page.getByRole('button', { name: 'Apply link' }).click();
    await expect(page.locator('a[href="https://example.com/notion"]')).toHaveCount(1);
    // Collapsed selection → ctrl+K falls back to workspace search.
    await editor.click();
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search workspace' })).toBeVisible();
    await page.keyboard.press('Escape');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('ctrl+J and ctrl+K walk the database peek rows in view order', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await seedSprint5Database(page);
    await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
    const firstRow = page.locator('tr[data-row-id]').first();
    await expect(firstRow).toBeVisible();
    await firstRow.click();
    const peek = page.locator('.page-peek.side-peek');
    await expect(peek).toBeVisible();
    await expect(peek.locator('.editor-title')).toHaveValue('Alpha');
    await page.keyboard.press('Control+j');
    await expect(peek.locator('.editor-title')).toHaveValue('Beta');
    await page.keyboard.press('Control+j');
    // End of the row list — stays on Beta.
    await expect(peek.locator('.editor-title')).toHaveValue('Beta');
    await page.keyboard.press('Control+k');
    await expect(peek.locator('.editor-title')).toHaveValue('Alpha');
    await page.keyboard.press('Control+k');
    // Start of the row list — stays on Alpha.
    await expect(peek.locator('.editor-title')).toHaveValue('Alpha');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});





test('help popover lists the popular keyboard shortcuts', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Help and shortcuts', exact: true }).click();
    const helpMenu = page.getByRole('menu', { name: 'Help and shortcuts' });
    await expect(helpMenu).toBeVisible();
    await expect(helpMenu.getByText('Find in page')).toBeVisible();
    await expect(helpMenu.getByText('Copy page link')).toBeVisible();
    await expect(helpMenu.getByText('Back / forward')).toBeVisible();
    await expect(helpMenu.getByText('Dark or light mode')).toBeVisible();
    await expect(helpMenu.getByText('Comment')).toBeVisible();
    await expect(helpMenu.getByText('Duplicate block')).toBeVisible();
    await expect(helpMenu.getByText('Up one level')).toBeVisible();
    await expect(helpMenu.getByText('Search')).toBeVisible();
    await expect(helpMenu.getByText('Toggle sidebar')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
