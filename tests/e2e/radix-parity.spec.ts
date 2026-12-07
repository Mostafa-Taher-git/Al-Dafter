import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

/** Open a page from the sidebar tree by its exact title. */
async function openPageByTitle(page: Page, title: string): Promise<void> {
  await page.locator('.page-tree-row').filter({ hasText: title }).locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-title')).toHaveValue(title);
}

/** The Radix popper wrapper is portaled straight into <body>. */
function portaled(page: Page, selector: string) {
  return page.locator(`body > [data-radix-popper-content-wrapper] ${selector}`);
}

test('shell family: tooltip, Inbox, footer menus and topbar ••• are real Radix portals', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-radix-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);

    // Sidebar nav Tooltip.
    const graph = page.locator('.sidebar-nav').getByRole('button', { name: 'Graph', exact: true });
    await graph.hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toContainText('Graph');
    await expect(portaled(page, '.notion-tooltip')).toBeVisible();
    await page.mouse.move(700, 500);

    // Inbox popover.
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    const inbox = page.getByRole('dialog', { name: 'Inbox' });
    await expect(inbox).toBeVisible();
    await expect(portaled(page, '.inbox-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inbox).toHaveCount(0);

    // Footer workspace menu.
    await page.locator('.workspace-button').click();
    const workspaceMenu = page.getByRole('menu', { name: 'Notebook menu' });
    await expect(workspaceMenu).toBeVisible();
    await expect(portaled(page, '.workspace-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(workspaceMenu).toHaveCount(0);

    // Footer quick actions.
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    const quickMenu = page.getByRole('menu', { name: 'Quick actions' });
    await expect(quickMenu).toBeVisible();
    await expect(portaled(page, '.quick-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(quickMenu).toHaveCount(0);

    // Topbar ••• page actions.
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toBeVisible();
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const pageActions = page.getByRole('menu', { name: 'Page actions' });
    await expect(pageActions).toBeVisible();
    await expect(portaled(page, '.more-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(pageActions).toHaveCount(0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('database family: toolbar popover, status picker and board card menu portal cleanly', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-radix-db-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Radix database' });
      const database = await window.alDafter.databases.create({
        name: 'Radix database',
        pageId: created.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Task', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Doing', 'Done'] },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'First task', status: 'Todo' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Second task', status: 'Doing' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageByTitle(page, 'Radix database');

    // Toolbar popover.
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    const addView = page.getByRole('dialog', { name: 'Add a new view' });
    await expect(addView).toBeVisible();
    await expect(portaled(page, '.view-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(addView).toHaveCount(0);

    // Status cell picker.
    await page.locator('.status-select-trigger').first().click();
    const statusPicker = page.getByRole('listbox', { name: 'Status options' });
    await expect(statusPicker).toBeVisible();
    await expect(portaled(page, '.status-select-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(statusPicker).toHaveCount(0);

    // Board card menu.
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Add board view', exact: true }).click();
    const card = page.locator('.board-card').first();
    await expect(card).toBeVisible();
    await card.hover();
    await card.locator('.board-card-more').click();
    const cardMenu = page.getByRole('menu', { name: 'Card actions' });
    await expect(cardMenu).toBeVisible();
    await expect(portaled(page, '.board-card-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cardMenu).toHaveCount(0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('editor family: cover, icon and block menus portal, flip on collision and close on Escape', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-radix-editor-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.getByRole('button', { name: 'New page' }).first().click();
    await expect(page.locator('.editor-title')).toBeVisible();

    // Cover picker.
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    const coverMenu = page.getByRole('dialog', { name: 'Page cover' });
    await expect(coverMenu).toBeVisible();
    await expect(portaled(page, '.cover-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(coverMenu).toHaveCount(0);

    // Icon picker.
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    const iconPicker = page.getByRole('dialog', { name: 'Choose page icon' });
    await expect(iconPicker).toBeVisible();
    await expect(portaled(page, '.icon-picker')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(iconPicker).toHaveCount(0);

    // Block action menu with its Turn into submenu.
    const firstBlock = page.locator('.page-block').first();
    await firstBlock.hover();
    await firstBlock.locator('.block-handle').evaluate((element) => (element as HTMLButtonElement).click());
    const blockMenu = page.locator('.block-action-menu');
    await expect(blockMenu).toBeVisible();
    await expect(portaled(page, '.block-action-menu')).toBeVisible();
    await blockMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    await expect(blockMenu.getByRole('menu', { name: 'Turn into' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.block-action-menu')).toHaveCount(0);

    // Collision flipping: with the sidebar collapsed the handle sits at the far
    // left edge, so the menu's requested left side cannot fit and flips right.
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    const flippedBlock = page.locator('.page-block').first();
    await flippedBlock.hover();
    await flippedBlock.locator('.block-handle').evaluate((element) => (element as HTMLButtonElement).click());
    const flippedMenu = page.locator('.block-action-menu');
    await expect(flippedMenu).toBeVisible();
    await expect(flippedMenu).toHaveAttribute('data-side', 'right');
    await page.keyboard.press('Escape');
    await expect(page.locator('.block-action-menu')).toHaveCount(0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('modal family: Settings and Center Peek portal above the sidebar and dismiss cleanly', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-radix-modal-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.evaluate(async () => { await window.alDafter.pages.create({ title: 'Peek parent' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // SettingsView: a Radix Dialog portaled over the sidebar.
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    const settings = page.locator('.settings-modal');
    await expect(settings).toBeVisible();
    await expect(page.locator('body > .settings-backdrop')).toHaveCount(1);
    await expect(page.locator('body > .settings-modal')).toHaveCount(1);
    const layering = await page.evaluate(() => {
      const backdrop = document.querySelector<HTMLElement>('.settings-backdrop')!;
      const sidebarZ = getComputedStyle(document.documentElement).getPropertyValue('--z-sidebar').trim();
      return {
        backdrop: Number.parseInt(getComputedStyle(backdrop).zIndex, 10),
        sidebar: Number.parseInt(sidebarZ, 10),
      };
    });
    expect(layering.backdrop).toBeGreaterThan(layering.sidebar);
    await page.keyboard.press('Escape');
    await expect(settings).toHaveCount(0);

    // Center Peek: a Radix Dialog from the "Add inside page" flow.
    await openPageByTitle(page, 'Peek parent');
    await page.getByRole('button', { name: 'Add a page inside Peek parent' }).click();
    const peek = page.getByRole('dialog', { name: 'Center Peek' });
    await expect(peek).toBeVisible();
    await expect(page.locator('body > .center-peek')).toHaveCount(1);
    await peek.getByRole('button', { name: 'Close peek' }).click();
    await expect(peek).toHaveCount(0);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
