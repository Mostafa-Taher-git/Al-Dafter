import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// Page-chrome upgrade: transparent resizable whiteboard, taller cover + exact
// gallery/icon tabs, non-overlapping header row, Add inside page Center Peek,
// and the Customize layout panel. Local-first only — no AI/auth/cloud.

async function openPageByTitle(page: import('@playwright/test').Page, title: string): Promise<void> {
  await page.locator('.page-tree-row').filter({ hasText: title }).locator('.tree-page-link').click();
  await expect(page.locator('.editor-title')).toHaveValue(title);
}

test('header actions flow above the title and the cover is taller', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-header-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const id = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Header target' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Header target');
    await page.locator('.editor-header').hover();

    const actions = await page.locator('.page-header-actions').boundingBox();
    const title = await page.locator('.editor-title').boundingBox();
    expect(actions).not.toBeNull();
    expect(title).not.toBeNull();
    expect(actions!.y + actions!.height).toBeLessThanOrEqual(title!.y + 1);
    await expect(page.locator('.page-header-actions')).toContainText('Customize layout');

    await page.evaluate(async (pageId) => { await window.alDafter.pages.update(pageId, { cover: '#d3e5ef', coverPosition: 'center 50%' }); }, id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Header target');
    const cover = await page.locator('.page-cover').boundingBox();
    expect(cover!.height).toBeGreaterThanOrEqual(280);
    await page.locator('.editor-header').hover();
    const coverActions = await page.locator('.page-header-actions').boundingBox();
    const coverTitle = await page.locator('.editor-title').boundingBox();
    expect(coverActions!.y + coverActions!.height).toBeLessThanOrEqual(coverTitle!.y + 1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('cover gallery has four tabs and icon picker has Emojis / Icons / Upload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-pickers-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Picker target', icon: '' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Picker target');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    const cover = page.getByRole('dialog', { name: 'Page cover' });
    for (const tab of ['Gallery', 'Upload', 'Link', 'Unsplash']) {
      await expect(cover.getByRole('tab', { name: tab, exact: true })).toBeVisible();
    }
    await expect(cover.getByText('Texturelabs')).toHaveCount(0);
    await expect(cover.getByText('Color & Gradient', { exact: true })).toBeVisible();
    await cover.getByRole('tab', { name: 'Unsplash', exact: true }).click();
    await expect(cover.getByText('Curated · Space & nature')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    const icons = page.getByRole('dialog', { name: 'Choose page icon' });
    for (const tab of ['Emojis', 'Icons', 'Upload']) {
      await expect(icons.getByRole('tab', { name: tab, exact: true })).toBeVisible();
    }
    await icons.getByRole('button', { name: 'Select skin tone' }).click();
    // The skin-tone menu is a nested Radix popover portaled to <body>, outside the picker dialog.
    const skinTones = page.getByRole('group', { name: 'Select skin tone' });
    await expect(skinTones.locator('button')).toHaveCount(6);
    await skinTones.getByRole('button', { name: 'Medium', exact: true }).click();
    await icons.getByRole('tab', { name: 'Icons', exact: true }).click();
    await expect(icons.getByLabel('Icon color')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('whiteboard is transparent, resizable and persists its frame', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-board-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pageId = await page.evaluate(async () => {
      const created = (await window.alDafter.pages.create({ title: 'Board target' })).page;
      await window.alDafter.blocks.insert(created.id, [{ kind: 'whiteboard', data: { elements: [] } }]);
      return created.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Board target');

    const board = page.locator('.whiteboard');
    await expect(board).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.whiteboard-canvas')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.whiteboard-resize-handle')).toHaveCount(3);
    for (const tool of ['Select', 'Pan', 'Pen', 'Rectangle', 'Ellipse', 'Arrow', 'Text', 'Sticky', 'Eraser']) {
      await expect(page.getByRole('button', { name: tool, exact: true })).toBeVisible();
    }
    const toolbar = page.locator('.whiteboard-toolbar');
    await expect(toolbar.getByRole('button', { name: 'Undo', exact: true })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Redo', exact: true })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Blue color', exact: true })).toBeVisible();

    await page.locator('.whiteboard-resize-corner').scrollIntoViewIfNeeded();
    const handle = await page.locator('.whiteboard-resize-corner').boundingBox();
    expect(handle).not.toBeNull();
    await page.mouse.move(handle!.x + 6, handle!.y + 6);
    await page.mouse.down();
    await page.mouse.move(handle!.x + 106, handle!.y + 86, { steps: 6 });
    await page.mouse.up();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const block = detail.blocks.find((item) => item.kind === 'whiteboard');
      return typeof block?.data.height === 'number' ? block.data.height : 0;
    }, pageId)).toBeGreaterThan(550);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Add inside page opens Center Peek with offline get-started bar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-peek-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Parent page' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Parent page');
    await page.getByRole('button', { name: 'Add a page inside Parent page' }).click();

    const peek = page.getByRole('dialog', { name: 'Center Peek' });
    await expect(peek).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Expand to full page' })).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Add to parent page' })).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Copy local page link' })).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Add to Favorites' })).toBeVisible();
    await expect(peek.getByRole('button', { name: 'More peek page actions' })).toBeVisible();
    await expect(peek.getByRole('button', { name: 'Side peek' })).toBeVisible();
    await expect(peek.locator('.get-started')).toContainText('Database');
    await expect(peek.locator('.get-started')).toContainText('Templates');
    await expect(peek.locator('.get-started')).toContainText('Import');
    await expect(peek.getByText('Ask AI', { exact: true })).toHaveCount(0);
    await expect(peek.getByText('Start transcribing', { exact: true })).toHaveCount(0);
    await expect(peek.getByRole('button', { name: 'Close peek' })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('full-page Layout Editor persists structure and options', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-layout-editor-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Layout editor target' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Layout editor target');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Customize layout', exact: true }).click();

    const editor = page.getByRole('dialog', { name: 'Layout editor' });
    await expect(editor).toBeVisible();
    await expect(editor.getByText('Page settings')).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Simple' })).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Tabbed' })).toBeVisible();
    await expect(editor.locator('.layout-section')).toHaveCount(4);
    await expect(editor.getByRole('button', { name: 'Add module' })).toBeVisible();
    await editor.getByRole('button', { name: 'Tabbed' }).click();
    await editor.getByLabel('Full width').check();
    await editor.getByRole('checkbox', { name: 'Page discussions' }).uncheck();
    await editor.getByRole('button', { name: /Apply to all pages/ }).click();
    await expect(editor).toHaveCount(0);

    const state = await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return {
        fullWidth: detail.page.fullWidth,
        discussions: detail.page.pageDiscussions,
        structure: detail.page.layout.structure,
      };
    }, pageId);
    expect(state.fullWidth).toBe(true);
    expect(state.discussions).toBe(false);
    expect(state.structure).toBe('tabbed');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('modal backdrops sit above the sidebar and block resize', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-modal-layer-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Layer target' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Layer target');
    const widthBefore = await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width);
    await page.getByRole('button', { name: 'More page actions' }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const layers = await page.evaluate(() => {
      const backdrop = document.querySelector('.modal-backdrop') as HTMLElement | null;
      const resizer = document.querySelector('.sidebar-resizer') as HTMLElement | null;
      const footer = document.querySelector('.sidebar-footer') as HTMLElement | null;
      return {
        backdrop: Number(getComputedStyle(backdrop!).zIndex),
        resizer: Number(getComputedStyle(resizer!).zIndex),
        footer: Number(getComputedStyle(footer!).zIndex),
        resizerPointer: getComputedStyle(resizer!).pointerEvents,
        footerPointer: getComputedStyle(footer!).pointerEvents,
      };
    });
    expect(layers.backdrop).toBeGreaterThan(layers.resizer);
    expect(layers.backdrop).toBeGreaterThan(layers.footer);
    expect(layers.resizerPointer).toBe('none');
    expect(layers.footerPointer).toBe('none');
    const geometry = await page.evaluate(() => {
      const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect();
      const footer = document.querySelector('.sidebar-footer')!.getBoundingClientRect();
      const resizer = document.querySelector('.sidebar-resizer') as HTMLElement;
      return { contained: footer.left >= sidebar.left && footer.right <= sidebar.right, resizerBg: getComputedStyle(resizer).backgroundColor };
    });
    expect(geometry.contained).toBe(true);
    expect(geometry.resizerBg).toBe('rgba(0, 0, 0, 0)');
    expect(await page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(widthBefore);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('clearing a new page saves cleanly and restores get started with', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-empty-save-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pageId = await page.evaluate(async () => {
      const created = (await window.alDafter.pages.create({ title: 'Empty save target' })).page;
      await window.alDafter.blocks.insert(created.id, [{ kind: 'paragraph', content: '' }]);
      return created.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Empty save target');
    const editor = page.locator('.block-editor').first();
    await editor.click();
    await page.keyboard.type('temporary text');
    await page.waitForTimeout(400);
    await expect(page.locator('.get-started')).toHaveCount(0);
    await editor.fill('');
    await expect(page.locator('.get-started')).toBeVisible();
    await page.waitForTimeout(1200);
    await expect(page.getByText(/Could not save this edit/)).toHaveCount(0);
    const saved = await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.every((block) => !block.content.replace(/<[^>]*>/g, '').trim());
    }, pageId);
    expect(saved).toBe(true);
    const bar = await page.locator('.get-started').boundingBox();
    expect(bar!.y + bar!.height).toBeGreaterThan(500);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('no visible native selects remain in the workspace UI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-selects-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Select audit' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Select audit');
    await expect(page.locator('select')).toHaveCount(0);
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await expect(page.locator('.settings-modal select')).toHaveCount(0);
    await page.getByRole('button', { name: 'Preferences', exact: false }).first().click().catch(() => undefined);
    await expect(page.locator('.settings-modal select')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('empty comment bar dismisses with Escape and returns to hover button', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-comments-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Comment target' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Comment target');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add comment', exact: true }).click();
    const composer = page.locator('.page-comments-composer');
    await expect(composer).toBeVisible();
    await expect(composer.getByRole('button', { name: 'Dismiss empty comment' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-comments')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
