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
  await page.waitForSelector('.block-editor[contenteditable="true"]');
  return pageId;
}

async function selectLine(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('.block-editor[contenteditable="true"]');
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
    expect(await page.evaluate(() => window.alDafter.zoom.level())).toBe(0);
    await page.keyboard.press('Control+=');
    expect(await page.evaluate(() => window.alDafter.zoom.level())).toBe(0.5);
    await page.keyboard.press('Control+=');
    expect(await page.evaluate(() => window.alDafter.zoom.level())).toBe(1);
    await page.keyboard.press('Control+-');
    expect(await page.evaluate(() => window.alDafter.zoom.level())).toBe(0.5);
    await page.keyboard.press('Control+Shift+0');
    // ctrl+shift+0 is a block-kind shortcut (text) — zoom must be unchanged by it.
    expect(await page.evaluate(() => window.alDafter.zoom.level())).toBe(0.5);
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

test('opens the block menu with ctrl+/ and duplicates the block with ctrl+D', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type('Duplicate me');
    const before = await page.locator('.page-block[data-block-id]').count();
    await page.keyboard.press('Control+/');
    const search = page.locator('.block-menu-search input');
    await expect(search).toBeVisible();
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    await editor.click();
    await page.keyboard.press('Control+d');
    await expect(async () => {
      expect(await page.locator('.page-block[data-block-id]').count()).toBe(before + 1);
    }).toPass({ timeout: 10000 });
    await expect(page.locator('.block-editor', { hasText: 'Duplicate me' })).toHaveCount(2);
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
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type('/');
    await page.keyboard.type('To-do');
    await page.getByRole('menuitem', { name: 'To-do list', exact: true }).click();
    const box = page.locator('.checklist-box');
    await expect(box).toBeVisible();
    await page.keyboard.type('Ship Letter K');
    await expect(box).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Control+Enter');
    await expect(box).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+Enter');
    await expect(box).toHaveAttribute('aria-pressed', 'false');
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
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    let toggleCount = 0;
    for (const label of ['Toggle one', 'Toggle two']) {
      await page.keyboard.type('/');
      await page.keyboard.type('Toggle');
      await page.getByRole('menuitem', { name: 'Toggle heading 1', exact: true }).click();
      await expect(async () => {
        expect(await page.locator('.toggle-arrow').count()).toBeGreaterThan(toggleCount);
      }).toPass({ timeout: 10000 });
      toggleCount = await page.locator('.toggle-arrow').count();
      await page.keyboard.type(label);
      // Enter creates the next block asynchronously — wait for it before typing
      // or characters race into the previous block.
      const blocksBeforeFirstEnter = await page.locator('.block-editor[contenteditable="true"]').count();
      await page.keyboard.press('Enter');
      await expect(page.locator('.block-editor[contenteditable="true"]')).toHaveCount(blocksBeforeFirstEnter + 1);
      await page.keyboard.type('Body text');
      const blocksBeforeSecondEnter = await page.locator('.block-editor[contenteditable="true"]').count();
      await page.keyboard.press('Enter');
      await expect(page.locator('.block-editor[contenteditable="true"]')).toHaveCount(blocksBeforeSecondEnter + 1);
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
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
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

test('opens an image full-screen with space and closes with escape', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pageId = await openLetterKPage(page);
    const dataUrl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 60; canvas.height = 40;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#2266cc';
      ctx.fillRect(0, 0, 60, 40);
      return canvas.toDataURL('image/png');
    });
    await page.evaluate(async ({ pageId, dataUrl }) => {
      await window.alDafter.blocks.insert(pageId, [{ kind: 'image', content: '', data: { url: dataUrl, alt: 'Lightbox test' } }]);
    }, { pageId, dataUrl });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Letter K page' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Letter K page');
    const imageBlock = page.locator('.page-block.block-image');
    await expect(imageBlock).toBeVisible();
    await imageBlock.click();
    await expect(imageBlock).toBeFocused();
    await page.keyboard.press('Space');
    const lightbox = page.getByRole('dialog', { name: 'Full-screen preview' });
    await expect(lightbox).toBeVisible();
    await expect(lightbox.locator('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(lightbox).toHaveCount(0);
    // ctrl+enter does the same for images.
    await imageBlock.press('Control+Enter');
    await expect(lightbox).toBeVisible();
    await page.getByRole('button', { name: 'Close full-screen' }).click();
    await expect(lightbox).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('shift+click selects a block range and alt+shift+click toggles blocks', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type('Alpha one');
    await page.keyboard.press('Enter');
    await expect(page.locator('.block-editor[contenteditable="true"]')).toHaveCount(2);
    await page.keyboard.type('Beta two');
    await page.keyboard.press('Enter');
    await expect(page.locator('.block-editor[contenteditable="true"]')).toHaveCount(3);
    await page.keyboard.type('Gamma three');
    const editors = page.locator('.block-editor[contenteditable="true"]');
    await expect(editors).toHaveCount(3);
    const selectionText = (): Promise<string> => page.evaluate(() => {
      const selection = window.getSelection();
      if (!selection) return '';
      const parts: string[] = [];
      for (let index = 0; index < selection.rangeCount; index += 1) parts.push(selection.getRangeAt(index).toString());
      return parts.join('|');
    });
    // Plain shift+click: caret block → clicked block spans all three.
    await editors.nth(0).click();
    await editors.nth(2).click({ modifiers: ['Shift'] });
    let selected = await selectionText();
    expect(selected).toContain('Alpha one');
    expect(selected).toContain('Beta two');
    expect(selected).toContain('Gamma three');
    // alt+shift+click removes the clicked block from the selection.
    await editors.nth(2).click({ modifiers: ['Alt', 'Shift'] });
    selected = await selectionText();
    expect(selected).toContain('Alpha one');
    expect(selected).toContain('Beta two');
    expect(selected).not.toContain('Gamma three');
    // Toggling it back on restores the block.
    await editors.nth(2).click({ modifiers: ['Alt', 'Shift'] });
    selected = await selectionText();
    expect(selected).toContain('Gamma three');
    // Toggling the first block off leaves only Beta + Gamma.
    await editors.nth(0).click({ modifiers: ['Alt', 'Shift'] });
    selected = await selectionText();
    expect(selected).not.toContain('Alpha one');
    expect(selected).toContain('Beta two');
    expect(selected).toContain('Gamma three');
    // Backspace deletes the selected blocks, not just the text.
    await page.keyboard.press('Backspace');
    await expect(async () => {
      const text = await page.locator('.page-blocks').innerText();
      expect(text).not.toContain('Beta two');
      expect(text).not.toContain('Gamma three');
      expect(text).toContain('Alpha one');
    }).toPass({ timeout: 10000 });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('opens the page menu with + at the start of a line', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type('+');
    const menu = page.getByRole('listbox', { name: 'Mention a page' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('option').first()).toContainText('Add new sub-page');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('slash menu offers /turn kinds and /color swatches', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openLetterKPage(page);
    const editor = page.locator('.block-editor[contenteditable="true"]').first();
    await editor.click();
    await page.keyboard.type('/turn');
    const turnMenu = page.getByRole('menu', { name: 'Turn into' });
    await expect(turnMenu).toBeVisible();
    await expect(turnMenu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(page.locator('.block-editor[contenteditable="true"]')).toHaveCount(2);
    await page.keyboard.type('/color');
    const colorMenu = page.getByRole('menu', { name: 'Color' });
    await expect(colorMenu).toBeVisible();
    await expect(colorMenu.getByRole('menuitemradio', { name: 'blue block color' })).toBeVisible();
    await page.keyboard.press('Escape');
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
