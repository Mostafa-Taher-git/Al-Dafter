import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openFirstPage, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database, selectOption } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('creates, edits, and persists an Arabic page without login or AI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);

    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('مسودة الفكرة');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.bn-inline-content');

    const firstBlock = page.locator('.bn-inline-content').first();
    await firstBlock.click();
    await page.keyboard.type('هذه فكرة عربية محفوظة محليًا.');
    await page.keyboard.press('Enter');
    await expect(page.locator('.bn-inline-content').nth(1)).toBeVisible();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => item.title === 'مسودة الفكرة');
      if (!target) return '';
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks.map((block) => block.content).join('');
    })).toContain('هذه فكرة عربية محفوظة محليًا.');

    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.page-tree-row').filter({ hasText: 'مسودة الفكرة' }).locator('.tree-page-link').click();
    await expect(reopened.page.locator('.editor-title')).toHaveValue('مسودة الفكرة');
    await expect(reopened.page.locator('.bn-inline-content').first()).toContainText('هذه فكرة عربية محفوظة محليًا.');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


test('matches Notion page icons, covers, title focus, typography, and lock behavior', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1151, height: 793 });
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Sprint 2 Audit');

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByLabel('Filter icons').fill('rocket');
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    await expect.poll(() => page.locator('.editor-icon-wrap').evaluate((el) => el.getBoundingClientRect().width)).toBe(78);
    const iconWithoutCover = await page.locator('.editor-icon-wrap').boundingBox();
    const titleWithoutCover = await page.locator('.editor-title').boundingBox();
    expect((titleWithoutCover?.y ?? 0) - ((iconWithoutCover?.y ?? 0) + (iconWithoutCover?.height ?? 0))).toBeGreaterThanOrEqual(39);
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add icon', exact: true })).toBeAttached();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload custom icon').setInputFiles({
      name: 'custom-icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.editor-icon-wrap img')).toBeVisible();
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await page.locator('.cover-grid button').first().click();
    await expect.poll(() => page.locator('.page-cover').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(200);
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    const coverBoxForIcon = await page.locator('.page-cover').boundingBox();
    const iconWithCover = await page.locator('.editor-icon-wrap').boundingBox();
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeGreaterThanOrEqual(38);
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeLessThanOrEqual(40);
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Reposition', exact: true }).click();
    const coverBox = await page.locator('.page-cover-image').boundingBox();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 80);
    await page.mouse.down();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 150, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current?.coverPosition;
    })).not.toBe('center 50%');

    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload cover image').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await expect.poll(() => page.locator('.page-cover-image').evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(/(?:blob:|data:image\/)/);
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.page-cover')).toHaveCount(0);

    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('Body sample');
    await block.fill('');
    await page.locator('.editor-title').click();
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.bn-editor')).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.editor-title')).toBeFocused();
    await expect(page.locator('.bn-editor')).not.toContainText('Body sample');

    await page.locator('.editor-title').press('Enter');
    await page.locator('.bn-inline-content').first().fill('Body sample');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    const appearance = page.getByRole('dialog', { name: 'Appearance and layout' });
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('.bn-inline-content').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('17px');
    await expect.poll(() => page.locator('.bn-inline-content').first().evaluate((el) => getComputedStyle(el).lineHeight)).toBe('27.2px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('button', { name: /Mono/ }).click();
    await expect.poll(() => page.locator('.bn-inline-content').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('15px');
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('switch', { name: 'Small text' }).click();
    await appearance.getByRole('switch', { name: 'Full width' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor-page')).toHaveClass(/small-text/);
    await expect(page.locator('.editor-page')).toHaveClass(/full-width/);
    await expect.poll(() => page.locator('.bn-inline-content').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');
    await expect.poll(() => page.locator('.editor-title').evaluate((el) => getComputedStyle(el).fontSize)).toBe('32px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('.locked-title')).toHaveText('Sprint 2 Audit');
    await expect(page.locator('.bn-editor')).toContainText('Body sample');
    await expect(page.locator('.bn-editor')).toHaveAttribute('contenteditable', 'false');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Appearance & layout', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('input.editor-title')).toBeEditable();

    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current ? { fontStyle: current.fontStyle, smallText: current.smallText, fullWidth: current.fullWidth, locked: current.locked } : null;
    })).toEqual({ fontStyle: 'serif', smallText: true, fullWidth: true, locked: false });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('types normally with slash blocks and persists the block kind', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.click();
    await page.keyboard.type('/heading');
    const menu = page.locator('.notion-slash-menu');
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1280);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(800);
    await menu.locator('.notion-slash-item').filter({ hasText: 'Heading 1' }).first().click();
    await expect(page.locator('h1.bn-inline-content')).toHaveCount(1);
    await page.keyboard.type('Typed normally');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks[0]?.kind + ':' + detail.blocks[0]?.content;
    })).toContain('heading1:<p>Typed normally</p>');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});







test('duplicates and moves pages and opens comments from the top bar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Move me' });
      await window.alDafter.blocks.insert(created.page.id, [{ kind: 'paragraph', content: '<p>Content copied with the page</p>' }]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Move me' }).locator('.tree-page-link').first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Move me');
    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Move me');
      if (!current) throw new Error('Source page missing');
      await window.alDafter.blocks.insert(current.id, Array.from({ length: 200 }, (_, index) => ({ kind: 'paragraph', content: `<p>Bulk block ${index + 1}</p>` })));
    });

    await expect(page.getByLabel('Add a comment', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    const discussionsPopover = page.getByRole('dialog', { name: 'Discussions' });
    await expect(discussionsPopover).toContainText("You're all caught up");
    await discussionsPopover.getByRole('button', { name: 'See all', exact: true }).click();
    const discussionsSidebar = page.getByRole('complementary', { name: 'Discussions' });
    await expect(discussionsSidebar).toBeVisible();
    await discussionsSidebar.getByLabel('Add a discussion comment', { exact: true }).fill('A local comment');
    await discussionsSidebar.getByRole('button', { name: 'Send discussion comment', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Comments, 1', exact: true })).toBeVisible();
    await discussionsSidebar.getByRole('button', { name: 'Close panel', exact: true }).click();
    await expect(discussionsSidebar).toHaveCount(0);

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const actions = page.getByRole('menu', { name: 'Page actions' });
    await expect(page.getByLabel('Search page actions', { exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: /^Copy link/ })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: 'Copy page contents', exact: true })).toBeFocused();
    await actions.getByRole('menuitem', { name: 'Copy page contents', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Content copied with the page');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Move me copy');
    await expect(page.locator('.bn-inline-content').first()).toContainText('Content copied with the page');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      return copy ? (await window.alDafter.pages.get(copy.id)).blocks.length : 0;
    })).toBe(201);

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const moveDialog = page.getByRole('dialog', { name: 'Move to' });
    await expect(moveDialog).toBeVisible();
    await moveDialog.getByRole('option', { name: /Ideas/ }).click();
    await moveDialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(copy && destination && copy.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('serializes a pending title save before moving a page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_PAGE_DELAY_MS: '2000' });
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.editor-title').fill('Pending title before move');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move to' });
    await dialog.getByRole('option', { name: /Ideas/ }).click();
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More page actions', exact: true })).toBeFocused();
    await expect(page.locator('.editor-title')).toHaveValue('Pending title before move');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const moved = pages.find((item) => item.title === 'Pending title before move');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(moved && destination && moved.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps a local block edit when a delayed remote refresh completes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, {
      AL_DAFTER_TEST_PAGE_GET_DELAY_MS: '1200',
      AL_DAFTER_TEST_BLOCK_DELAY_MS: '1500',
    });
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await expect(block).toBeVisible();
    await page.clock.install();
    await page.evaluate(() => history.replaceState(null, '', '?dirty-refresh-test'));
    const external = Vault.open(dataDir);
    const current = external.listPages(false).find((item) => !item.hiddenInTree)!;
    external.updatePage(current.id, { title: 'Remote refresh title', expectedRevision: current.revision });
    external.close();
    await page.clock.fastForward(2000);
    await block.fill('Local edit during delayed refresh');
    await page.waitForTimeout(1500);
    // The late refresh may land, but it must never discard the local draft:
    // the editor flushes pending work before the detail is replaced.
    await expect(block).toContainText('Local edit during delayed refresh');
    expect(await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => !item.hiddenInTree);
      if (!current) return '';
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.map((item) => item.content).join('');
    })).toContain('Local edit during delayed refresh');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});



test('Phase 2 shows canonical backlinks and a searchable read-only Trash preview', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const target = await window.alDafter.pages.create({ title: 'Lifecycle target', icon: '🎯' });
      const source = await window.alDafter.pages.create({ title: 'Lifecycle source', icon: '🔗' });
      await window.alDafter.blocks.insert(source.page.id, [{ kind: 'paragraph', content: `<p><a href=\"#page=${target.page.id}\" data-page-id=\"${target.page.id}\">Lifecycle target</a></p>` }]);
      await window.alDafter.blocks.insert(target.page.id, [{ kind: 'paragraph', content: '<p>Trashed preview content</p>' }]);
      return { target: target.page.id, source: source.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Lifecycle target' }).locator('.tree-page-link').click();
    await expect(page.getByRole('button', { name: '1 backlink', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '1 backlink', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Backlinks' })).toContainText('Lifecycle source');
    await page.keyboard.press('Escape');
    await page.evaluate(async (id) => { await window.alDafter.pages.trash(id); }, ids.target);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search pages in Trash' }).fill('Lifecycle target');
    await expect(page.locator('.trash-row')).toContainText('Lifecycle target');
    await expect(page.locator('.trash-preview')).toContainText('Trashed preview content');
    await expect(page.locator('.trash-preview')).toContainText('This page is in Trash');
    await page.locator('.trash-row').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('.trash-row')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
