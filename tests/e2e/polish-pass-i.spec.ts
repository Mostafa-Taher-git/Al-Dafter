import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

test('Layout Editor sits below Row 1 with a centered header, live wireframe toggles and page-scoped add menu', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-i-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const errors = collectPageErrors(page);
    await openFirstPage(page);
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const editor = page.getByRole('dialog', { name: 'Layout editor' });
    await expect(editor).toBeVisible();

    const editorBox = await page.locator('.layout-editor').boundingBox();
    const tabRow = await page.locator('.topbar-tab-row').boundingBox();
    expect(editorBox!.y).toBeGreaterThanOrEqual((tabRow?.y ?? 0) + (tabRow?.height ?? 0) - 1);
    await expect(page.locator('.layout-editor-title-stack')).toBeVisible();

    const previewTrigger = editor.getByLabel('Preview page', { exact: true });
    await previewTrigger.click();
    await expect(page.getByRole('listbox', { name: 'Preview pages' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox', { name: 'Preview pages' })).toHaveCount(0);
    await expect(editor).toBeVisible();

    // Structure Tabbed renders the tab strip in the wireframe.
    await editor.getByRole('button', { name: 'Tabbed', exact: true }).click();
    await expect(editor.locator('.layout-wireframe-tabs')).toContainText('Content');

    // Page discussions hides/restores its wireframe box live.
    const discussionsBox = editor.locator('.layout-section').filter({ hasText: 'Page discussions' });
    await expect(discussionsBox.first()).toBeVisible();
    await editor.getByRole('checkbox', { name: 'Page discussions' }).uncheck();
    await expect(editor.locator('.layout-section').filter({ hasText: 'Page discussions' })).toHaveCount(0);
    await editor.getByRole('checkbox', { name: 'Page discussions' }).check();
    await expect(editor.locator('.layout-section').filter({ hasText: 'Page discussions' }).first()).toBeVisible();

    // Full width expands the wireframe live.
    const narrow = await editor.locator('.layout-wireframe').evaluate((element) => element.getBoundingClientRect().width);
    await editor.getByLabel('Full width').check();
    await expect(editor.locator('.layout-wireframe')).toHaveClass(/is-full-width/);
    const wide = await editor.locator('.layout-wireframe').evaluate((element) => element.getBoundingClientRect().width);
    expect(wide).toBeGreaterThan(narrow);

    // Add-to-page popover: searchable, property types, no Person.
    await editor.getByRole('button', { name: 'Add module' }).click();
    const addMenu = page.getByRole('menu', { name: 'Add a module' });
    await expect(addMenu).toBeVisible();
    await expect(addMenu.getByLabel('Search page items')).toBeVisible();
    await expect(addMenu.getByText('Person', { exact: false })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Add-to-panel is a subtle pill and its menu still works.
    await editor.getByRole('button', { name: '+ Add to panel', exact: true }).click();
    await expect(page.getByRole('menu', { name: 'Add to side panel' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Search has the Notion split preview, filter toggles and compact mode', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-i-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const errors = collectPageErrors(page);
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    await expect(search).toBeVisible();
    const input = search.getByRole('textbox', { name: 'Search pages' });
    await expect(input).toHaveAttribute('placeholder', /^Search in .+\.\.\.$/);
    await expect(page.getByText(/ask a question/i)).toHaveCount(0);
    await expect(search.locator('.search-filterbar')).toBeVisible();
    await expect(search.locator('.search-preview')).toBeVisible();

    const expandedBox = (await search.boundingBox())!;
    await search.getByRole('button', { name: 'Hide highlight pane' }).click();
    await expect(search.locator('.search-preview')).toHaveCount(0);
    await expect(search).toHaveClass(/is-compact/);
    const compactBox = (await search.boundingBox())!;
    expect(compactBox.width).toBeLessThan(expandedBox.width - 100);
    await search.getByRole('button', { name: 'Show highlight pane' }).click();
    await expect(search.locator('.search-preview')).toBeVisible();

    await search.getByRole('button', { name: 'Toggle filters' }).click();
    await expect(search.locator('.search-filterbar')).toHaveCount(0);
    await search.getByRole('button', { name: 'Toggle filters' }).click();
    await expect(search.locator('.search-filterbar')).toBeVisible();

    await search.getByRole('button', { name: /^In/ }).click();
    const inMenu = page.getByRole('menu', { name: 'Filter by location' });
    await expect(inMenu).toBeVisible();
    await expect(inMenu.getByText('Created by')).toHaveCount(0);
    await search.getByRole('button', { name: /^In/ }).click();
    await expect(inMenu).toHaveCount(0);
    await expect(search).toBeVisible();
    await search.getByRole('button', { name: /Filter/ }).click();
    const filterMenu = page.getByRole('menu', { name: 'More filters' });
    await expect(filterMenu).toBeVisible();
    await expect(filterMenu.getByText('Date edited')).toBeVisible();
    await expect(filterMenu.getByText('Kind')).toBeVisible();
    await expect(filterMenu.getByText('Person')).toHaveCount(0);
    await search.getByRole('button', { name: /Filter/ }).click();
    await expect(filterMenu).toHaveCount(0);

    await expect(search.locator('.search-preview-blocks, .search-preview .mini-table').first()).toBeVisible();
    await expect(search.locator('.search-footer')).toContainText('Copy link');
    await expect(search.locator('.search-sort-toggle')).toContainText('Best match');
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
