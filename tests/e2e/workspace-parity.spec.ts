import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

/** Open a page from the sidebar tree by its exact title. */
async function openPageByTitle(page: Page, title: string): Promise<void> {
  await page.locator('.page-tree-row').filter({ hasText: title }).locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-title')).toHaveValue(title);
}

/** Create a page plus a database on it through the real API, then reload the window. */
async function seedDatabasePage(page: Page, viewType: 'board' | 'table' = 'board'): Promise<{ pageId: string; databaseId: string }> {
  const ids = await page.evaluate(async (type) => {
    const created = await window.alDafter.pages.create({ title: 'Courses page', icon: '🎓' });
    const database = await window.alDafter.databases.create({
      name: 'Courses',
      pageId: created.page.id,
      viewType: type,
      viewConfig: type === 'board' ? { groupBy: 'term', boardColumns: ['Fall', 'Spring'] } : {},
      columns: [
        { id: 'title', name: 'Course', type: 'text', width: 240 },
        { id: 'year', name: 'Year', type: 'select', options: ['2023', '2024'] },
        { id: 'term', name: 'Term', type: 'select', options: ['Fall', 'Spring'] },
        { id: 'tuition', name: 'Tuition', type: 'number' },
        { id: 'done', name: 'Done', type: 'checkbox' },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Calculus I', year: '2023', term: 'Fall', tuition: 400 });
    await window.alDafter.databaseRows.add(database.id, { title: 'Writing', year: '2023', term: 'Fall', tuition: 300 });
    await window.alDafter.databaseRows.add(database.id, { title: 'Programming', year: '2024', term: 'Spring', tuition: 500 });
    return { pageId: created.page.id, databaseId: database.id };
  }, viewType);
  await page.reload();
  await page.waitForSelector('.app-shell');
  return ids;
}

test('database title edits inline and persists across reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { databaseId } = await seedDatabasePage(page);
    await openPageByTitle(page, 'Courses page');

    const title = page.locator('.database-embedded-title h2');
    await expect(title).toHaveText('Courses');
    await title.click();
    const input = page.getByLabel('Database title', { exact: true });
    await expect(input).toBeFocused();
    await input.fill('Courses 2026');
    await input.press('Enter');
    await expect(page.locator('.database-embedded-title h2')).toHaveText('Courses 2026');

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Courses page');
    await expect(page.locator('.database-embedded-title h2')).toHaveText('Courses 2026');
    expect(await page.evaluate(async (id) => (await window.alDafter.databases.get(id)).database.name, databaseId)).toBe('Courses 2026');

    // The inline title ••• menu is compact (View database, Edit title, Edit icon, Hide title — no Edit layout or Delete).
    await page.locator('.database-title-menu-button').click();
    const titleMenu = page.getByRole('menu', { name: 'Database title menu' });
    for (const item of ['View database', 'Edit title', 'Edit icon', 'Hide title']) {
      await expect(titleMenu.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
    }
    await expect(titleMenu.getByRole('menuitem', { name: 'Edit layout', exact: true })).toHaveCount(0);
    await expect(page.locator('.database-view')).not.toHaveClass(/is-menu-selected/);
    await titleMenu.getByRole('menuitem', { name: 'Edit icon', exact: true }).click();
    const iconDialog = page.getByRole('dialog', { name: 'Choose database icon' });
    await expect(iconDialog).toBeVisible();
    await iconDialog.getByLabel('Filter icons').fill('graduation');
    await iconDialog.getByRole('gridcell', { name: /🎓/ }).first().click();
    await expect.poll(() => page.evaluate(async (id) => ((await window.alDafter.databases.get(id)).database.icon ?? '').replace(/\uFE0F/g, ''), databaseId)).toBe('🎓');
    await page.locator('.database-title-menu-button').click();
    const hideTitleItem = page.getByRole('menuitem', { name: 'Hide title', exact: true });
    await hideTitleItem.evaluate((element) => element.scrollIntoView({ block: 'nearest' }));
    await hideTitleItem.click();
    await expect(page.locator('.database-embedded-title h2')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('board groups strictly by the real property and never repeats a card', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { databaseId } = await seedDatabasePage(page);
    await openPageByTitle(page, 'Courses page');

    const columns = page.locator('.board-column');
    await expect(columns).toHaveCount(2);
    await expect(columns.nth(0)).toContainText('Fall');
    await expect(columns.nth(1)).toContainText('Spring');
    await expect(columns.nth(0).locator('.board-card')).toHaveCount(2);
    await expect(columns.nth(1).locator('.board-card')).toHaveCount(1);
    await expect(columns.nth(0).locator('.board-count')).toHaveText('2');
    await expect(columns.nth(1).locator('.board-count')).toHaveText('1');

    // No card may be rendered twice anywhere in the board.
    const ids = await page.locator('.board-card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-row-id')));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(3);
    // No unrequested checkbox control is rendered under cards.
    await expect(page.locator('.board-card .database-checkbox')).toHaveCount(0);

    // Column + New page creates a row pre-assigned to that column's value.
    await columns.nth(1).getByRole('button', { name: /^Add to Spring/ }).click();
    await expect(columns.nth(1).locator('.board-card')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const row = detail.rows.find((item) => String(item.cells.title ?? '').startsWith('Untitled'));
      return row ? row.cells.term : null;
    }, databaseId)).toBe('Spring');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('board card right-click menu duplicates a card through SQLite', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { databaseId } = await seedDatabasePage(page);
    await openPageByTitle(page, 'Courses page');

    const firstCard = page.locator('.board-card').first();
    await firstCard.click({ button: 'right' });
    const menu = page.getByRole('menu', { name: 'Card actions' });
    await expect(menu).toBeVisible();
    for (const item of ['Open page', 'Duplicate', 'Copy link', 'Delete card']) {
      await expect(menu.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
    }
    await menu.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.board-card')).toHaveCount(4);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.rows.filter((row) => String(row.cells.title ?? '').endsWith(' copy')).length;
    }, databaseId)).toBe(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Customize layout loads real properties; Cancel discards and Apply persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { pageId } = await seedDatabasePage(page, 'table');
    await openPageByTitle(page, 'Courses page');
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const editor = page.getByRole('dialog', { name: 'Layout editor' });
    await expect(editor).toBeVisible();

    const propertyText = await editor.locator('.layout-property-line').allTextContents();
    expect(propertyText.join('\n')).toContain('Course');
    expect(propertyText.join('\n')).toContain('Tuition');
    expect(propertyText.join('\n')).toContain('Term');
    for (const fake of ['Assign', 'Link', 'Media', 'Deadline', 'Publication Date']) {
      expect(propertyText.join('\n')).not.toContain(fake);
    }
    // Radix Select replaces the native dropdown entirely.
    expect(await editor.locator('select').count()).toBe(0);
    await expect(editor.getByRole('combobox').first()).toBeVisible();

    // Cancel reverts the draft.
    await editor.getByLabel('Full width').check();
    await editor.getByRole('button', { name: '× Cancel', exact: true }).click();
    await expect(editor).toHaveCount(0);
    expect(await page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.fullWidth, pageId)).toBe(false);

    // Apply persists.
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const second = page.getByRole('dialog', { name: 'Layout editor' });
    await second.getByLabel('Full width').check();
    await second.getByLabel('Property icons').uncheck();
    await second.getByLabel('Database templates').uncheck();
    await second.getByRole('button', { name: /Apply to this page only/ }).click();
    await expect(second).toHaveCount(0);
    expect(await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return { fullWidth: detail.page.fullWidth, icons: detail.page.layout.propertyIcons, templates: detail.page.layout.databaseTemplates };
    }, pageId)).toEqual({ fullWidth: true, icons: false, templates: false });

    // Property icons toggle is real: table headers drop their type glyphs.
    await expect(page.locator('.database-property-icon')).toHaveCount(0);
    // Database templates toggle is real: the row-template menu items disappear.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save first row as template', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('cover gallery thumbnails load offline and an applied cover persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Cover target' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Cover target');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    const menu = page.getByRole('dialog', { name: 'Page cover' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('tab', { name: 'Gallery', exact: true })).toHaveAttribute('aria-selected', 'true');
    for (const heading of ['Color & Gradient', 'James Webb Telescope', 'NASA Archive', 'Artemis II', 'The MET Museum', 'Rijksmuseum', 'Japanese Prints', 'Hudson River School']) {
      await expect(menu.locator('.cover-gallery-heading').filter({ hasText: heading })).toBeVisible();
    }
    const images = menu.locator('.cover-grid img');
    await expect(images.first()).toBeVisible();
    const loaded = await images.evaluateAll((items) => items.map((item) => (item as HTMLImageElement).complete && (item as HTMLImageElement).naturalWidth > 0));
    expect(loaded.length).toBe(47);
    expect(loaded.every(Boolean)).toBe(true);

    await images.first().click();
    await expect(page.locator('.page-cover')).toBeVisible();
    // Owner-locked rule: the cover banner is 40vh on desktop, clamped 320-380px.
    const coverHeight = await page.locator('.page-cover').evaluate((element) => element.getBoundingClientRect().height);
    const viewport = page.viewportSize()!;
    const expectedHeight = Math.min(380, Math.max(320, viewport.height * 0.4));
    expect(Math.abs(coverHeight - expectedHeight)).toBeLessThanOrEqual(1);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Cover target');
    await expect(page.locator('.page-cover-image')).toBeVisible();
    expect(await page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.cover, pageId)).toContain('/covers/');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('view tab menu renames, changes display, duplicates and deletes views', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await seedDatabasePage(page);
    await openPageByTitle(page, 'Courses page');

    const tabs = page.locator('.view-tabs-scroll .view-tab');
    await expect(tabs).toHaveCount(1);
    const firstName = (await tabs.first().textContent())?.trim() ?? '';
    await tabs.first().click();
    const menu = page.getByRole('menu', { name: `${firstName} view actions` });
    await expect(menu).toBeVisible();
    for (const item of ['Rename', 'Display as', 'Lock view', 'Duplicate view', 'Copy link to view', 'Open as full page', 'Delete view']) {
      await expect(menu.getByRole('menuitem', { name: item, exact: true })).toBeVisible();
    }

    // Rename inline.
    await menu.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const input = page.getByLabel('View name', { exact: true });
    await expect(input).toBeFocused();
    await input.fill('Term board');
    await input.press('Enter');
    await expect(page.locator('.view-tabs-scroll .view-tab').first()).toContainText('Term board');

    // Display as → Table changes the real rendered view.
    await page.locator('.view-tabs-scroll .view-tab').first().click();
    await page.getByRole('menu', { name: 'Term board view actions' }).getByRole('menuitem', { name: 'Display as', exact: true }).click();
    await page.getByRole('menu', { name: 'Display as' }).getByRole('menuitemradio', { name: 'Table', exact: true }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Duplicate, then delete the copy; the last view cannot be deleted.
    await page.locator('.view-tabs-scroll .view-tab').first().click();
    await page.getByRole('menu', { name: 'Term board view actions' }).getByRole('menuitem', { name: 'Duplicate view', exact: true }).click();
    await expect(page.locator('.view-tabs-scroll .view-tab')).toHaveCount(2);
    const copy = page.locator('.view-tabs-scroll .view-tab').nth(1);
    await expect(copy).toContainText('Term board copy');
    await copy.click({ button: 'right' });
    await page.getByRole('menu', { name: 'Term board copy view actions' }).getByRole('menuitem', { name: 'Delete view', exact: true }).click();
    await expect(page.locator('.view-tabs-scroll .view-tab')).toHaveCount(1);
    await page.locator('.view-tabs-scroll .view-tab').first().click();
    await expect(page.getByRole('menu', { name: 'Term board view actions' }).getByRole('menuitem', { name: 'Delete view', exact: true })).toBeDisabled();
    await page.locator('.view-tabs-scroll .view-tab').first().click();
    await expect(page.getByRole('menu', { name: 'Term board view actions' })).toHaveCount(0);

    // Persisted across reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Courses page');
    await expect(page.locator('.view-tabs-scroll .view-tab').first()).toContainText('Term board');
    await expect(page.locator('.data-table')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Layout Editor inspector edits real properties and moves modules to the panel', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { pageId } = await seedDatabasePage(page, 'table');
    const { errors } = collectPageErrors(page);
    await openPageByTitle(page, 'Courses page');
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const editor = page.getByRole('dialog', { name: 'Layout editor' });
    await expect(editor).toBeVisible();

    // Preview auto-selects a real row, renders a human-readable label (no raw UUID),
    // and the property group shows that row's live values.
    const previewTrigger = editor.getByLabel('Preview page', { exact: true });
    await expect(previewTrigger).toContainText('Calculus I (row)');
    await expect(previewTrigger).not.toContainText('row:');
    await expect(editor.locator('.layout-property-line').filter({ hasText: 'Term' })).toContainText('Fall');
    await expect(editor.locator('.layout-property-line').filter({ hasText: 'Tuition' })).toContainText('400');

    // Escape inside an open dropdown closes only the dropdown, never the whole editor.
    await previewTrigger.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(editor).toBeVisible();

    // Clicking a canvas section opens its real inspector instead of doing nothing.
    await editor.locator('.layout-section').filter({ hasText: 'Property group' }).click();
    const inspector = editor.locator('.layout-settings');
    await expect(inspector).toContainText('Property group');
    await expect(inspector.locator('.layout-property-row')).toHaveCount(5);
    await selectOption(inspector.getByLabel('Visibility for Term'), 'hideWhenEmpty');
    await inspector.getByRole('button', { name: 'Pin Year', exact: true }).click();

    // One-click add to the side panel (does not just collapse the drop zone).
    await editor.getByRole('button', { name: '+ Add to panel', exact: true }).click();
    await page.getByRole('menu', { name: 'Add to side panel' }).getByRole('menuitem', { name: /Page discussions/ }).click();
    await expect(editor.locator('.layout-panel-item')).toContainText('Page discussions');
    // The section left the canvas.
    await expect(editor.locator('.layout-section').filter({ hasText: 'Page discussions' })).toHaveCount(0);

    // Structure + apply.
    await editor.getByRole('button', { name: '← Page settings', exact: true }).click();
    await editor.getByRole('button', { name: 'Tabbed', exact: true }).click();
    await editor.getByRole('button', { name: /Apply to this page only/ }).click();
    await expect(editor).toHaveCount(0);

    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const layout = detail.page.layout;
      return {
        term: layout.properties.find((entry) => entry.id === 'term')?.visibility,
        pinned: layout.properties.find((entry) => entry.id === 'year')?.pinned,
        panel: layout.panelSections,
        structure: layout.structure,
      };
    }, pageId)).toMatchObject({ term: 'hideWhenEmpty', pinned: true, panel: ['discussions'], structure: 'tabbed' });

    // The page honors the tabbed panel after reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Courses page');
    await expect(page.locator('.editor-panel.is-tabbed')).toBeVisible();
    await expect(page.locator('.editor-panel-tablist')).toContainText('Discussions');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database New caret menu and light-theme menus are real', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { databaseId } = await seedDatabasePage(page, 'table');
    const { errors } = collectPageErrors(page);
    await openPageByTitle(page, 'Courses page');

    const caret = page.getByRole('button', { name: 'New page options', exact: true });
    await caret.click();
    const menu = page.getByRole('menu', { name: 'New page options' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'New page', exact: true })).toBeVisible();
    await menu.getByRole('menuitem', { name: /Save first row as template/ }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { template?: { name?: string } } }> | undefined;
      return views?.find((view) => view.config?.template)?.config?.template?.name ?? '';
    }, databaseId)).toBe('Calculus I');
    // Escape closes the menu.
    await caret.click();
    await expect(menu.getByRole('menuitem', { name: /New from/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // Light theme: menus must be white, never the dark #252525 box.
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    await page.locator('.database-title-menu-button').click();
    const background = await page.getByRole('menu', { name: 'Database title menu' }).evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(background).toBe('rgb(255, 255, 255)');
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('pages delete cleanly while the four core views stay non-erasable', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Disposable page' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    const row = page.locator('.page-tree-row').filter({ hasText: 'Disposable page' });
    await row.hover();
    await row.getByRole('button', { name: 'Delete, duplicate, and more for Disposable page', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash', exact: true }).click();
    await expect(page.locator('.page-tree-row').filter({ hasText: 'Disposable page' })).toHaveCount(0);

    // Core views remain in the nav and are not page records.
    const nav = page.locator('.sidebar-nav');
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    const coreTitles = await page.evaluate(async () => (await window.alDafter.pages.list(true)).map((item) => item.title));
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) expect(coreTitles).not.toContain(label);

    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await expect(page.locator('.trash-view')).toBeVisible();
    await page.getByRole('button', { name: 'Empty Trash', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm empty Trash', exact: true }).click();
    await expect(page.locator('.trash-row')).toHaveCount(0);
    expect(await page.evaluate(async () => (await window.alDafter.pages.list(true)).some((item) => item.title === 'Disposable page'))).toBe(false);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Home, Graph, Library and Meetings stay overflow-free at mobile widths', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-parity-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const nav = page.locator('.sidebar-nav');
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      await nav.getByRole('button', { name: label, exact: true }).click();
      await page.waitForTimeout(400);
      for (const [width, height] of [[390, 844], [412, 915]] as const) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(350);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${label} at ${width}px`).toBeLessThanOrEqual(1);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(250);
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
