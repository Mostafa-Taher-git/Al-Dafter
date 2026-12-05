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
    await cover.getByRole('tab', { name: 'Unsplash', exact: true }).click();
    await expect(cover.getByText('Curated · Space & nature')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    const icons = page.getByRole('dialog', { name: 'Choose page icon' });
    for (const tab of ['Emojis', 'Icons', 'Upload']) {
      await expect(icons.getByRole('tab', { name: tab, exact: true })).toBeVisible();
    }
    await expect(icons.getByLabel('Skin tone')).toBeVisible();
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

    const peek = page.getByRole('region', { name: 'Center Peek' });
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

test('Customize layout persists page settings and database schema rules', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-ui-layout-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { pageId, databaseId } = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Layout DB', pageId: null, viewType: 'table',
        columns: [{ id: 'title', name: 'Name', type: 'text' }, { id: 'status', name: 'Status', type: 'status' }],
      });
      const created = await window.alDafter.pages.create({ title: 'Layout target', icon: '🧭' });
      await window.alDafter.pages.update(created.page.id, { cover: '#fdecc8', coverPosition: 'center 50%' });
      return { pageId: created.page.id, databaseId: database.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Layout target');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Customize layout', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Customize layout' });
    await panel.getByRole('switch', { name: 'Full width' }).click();
    await panel.getByRole('switch', { name: 'Icon' }).click();
    await panel.getByRole('combobox', { name: 'Display' }).selectOption('pinned');
    await page.keyboard.press('Escape');

    const pageState = await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return { fullWidth: detail.page.fullWidth, showIcon: detail.page.layout.showIcon, mode: detail.page.layout.propertiesMode };
    }, pageId);
    expect(pageState.fullWidth).toBe(true);
    expect(pageState.showIcon).toBe(false);
    expect(pageState.mode).toBe('pinned');

    // Database schema rules live in viewConfig so all rows inherit them.
    await page.evaluate(async ({ id, db }) => {
      await window.alDafter.databases.setView(db, 'table', { layout: { propertiesMode: 'pinned', properties: [] } });
      return id;
    }, { id: pageId, db: databaseId });
    const mode = await page.evaluate(async (db) => {
      const detail = await window.alDafter.databases.get(db);
      return (detail.database.viewConfig as { layout?: { propertiesMode?: string } }).layout?.propertiesMode;
    }, databaseId);
    expect(mode).toBe('pinned');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
