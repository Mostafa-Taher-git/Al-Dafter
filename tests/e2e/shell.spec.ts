import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openFirstPage, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('makes the page canvas seamless without an Add block button or editing outline', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await expect(page.getByRole('button', { name: 'Add a block', exact: true })).toHaveCount(0);
    const body = page.locator('.editor-page');
    await body.click({ position: { x: 100, y: 400 } });
    await page.keyboard.type('Typed from the page canvas');
    await expect(page.locator('.bn-editor')).toContainText('Typed from the page canvas');
    const before = await page.locator('.bn-block-outer[data-id]').count();
    await page.keyboard.press('Enter');
    await expect(page.locator('.bn-block-outer[data-id]')).toHaveCount(before + 1);
    await page.keyboard.type('Enter created the next block');
    await expect(page.locator('.bn-editor')).toContainText('Enter created the next block');
    expect(await page.locator('.bn-editor').evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none');
    await expect(page.getByRole('button', { name: 'Add a block', exact: true })).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('opens multiple pages in tabs and reopens the sidebar from the top-bar logo', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page).toHaveTitle('AL-Dafter');
    await expect(page.locator('.workspace-tab')).toHaveCount(1);
    await openFirstPage(page);
    await expect(page.locator('.workspace-tab')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /View all|Show less/ })).toHaveCount(0);
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.workspace-tab')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
    const ideasTab = page.getByRole('tab', { name: /Ideas/ });
    await ideasTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'New tab', exact: true }).click();
    const switcher = page.getByRole('dialog', { name: 'Open in new tab' });
    await expect(switcher).toBeVisible();
    await expect(page.getByPlaceholder('Open in new tab...')).toBeFocused();
    const newPageOption = switcher.locator('#new-tab-item-new-page');
    await expect(newPageOption).toBeVisible();
    await expect(newPageOption).toContainText('New page');
    await expect(newPageOption).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    await expect(page.locator('.workspace-tab')).toHaveCount(4);
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').press('Enter');
    const draft = page.locator('.bn-inline-content').first();
    await draft.fill('Draft survives tab switching');
    await ideasTab.click();
    await page.locator('.workspace-tab-select').filter({ hasText: 'Untitled' }).click();
    await expect(draft).toContainText('Draft survives tab switching');
    await page.getByRole('button', { name: 'Close Untitled tab', exact: true }).click();
    await expect(page.locator('.workspace-tab')).toHaveCount(3);
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');

    const databaseVault = Vault.open(dataDir);
    databaseVault.createDatabase({ name: 'Standalone tabs', pageId: null });
    databaseVault.close();
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Standalone tabs' });
    await expect(databaseRow).toBeVisible();
    await databaseRow.click();
    await expect(page.locator('.database-view')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Standalone tabs/ })).toHaveAttribute('aria-selected', 'true');
    await ideasTab.click();
    await page.getByRole('button', { name: 'Close Ideas tab', exact: true }).click();
    await expect(page.locator('.database-view')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Standalone tabs/ })).toHaveAttribute('aria-selected', 'true');

    await page.locator('.workspace-button').click();
    await expect(page.getByRole('menu', { name: 'Notebook menu' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Notebook settings', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Customize sidebar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Notebook menu' })).toHaveCount(0);
    await expect(page.locator('.sidebar')).toBeVisible();
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Customize sidebar', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Sidebar');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps Home live editable and customizable without account or AI UI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('.home-view-live')).toBeVisible();
    await expect(page.getByRole('button', { name: /Sign In|Sign Up|Log Out/ })).toHaveCount(0);
    const greeting = page.getByRole('textbox', { name: 'Home greeting' });
    // The greeting is a seamless heading, never a bordered resizable box.
    await expect(greeting).toHaveCSS('resize', 'none');
    await expect(greeting).toHaveCSS('border-top-width', '0px');
    await greeting.fill('Hello from Home');
    await greeting.press('Tab');
    // The Home emoji is a real IconPicker, persisted through HomeSettings.
    await page.getByRole('button', { name: 'Change home icon' }).click();
    const homeIconPicker = page.getByRole('dialog', { name: 'Choose page icon' });
    await expect(homeIconPicker).toBeVisible();
    await homeIconPicker.getByRole('tab', { name: 'Icons', exact: true }).click();
    await homeIconPicker.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    await expect(homeIconPicker).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get('app-settings', {} as { home?: { icon?: string } })).home?.icon)).toBe('icon:rocket:default');
    const note = page.getByRole('textbox', { name: 'Home quick notes' });
    await note.fill('A persistent scratchpad thought.');
    await page.getByRole('button', { name: 'Customize', exact: false }).click();
    const recentToggle = page.getByRole('checkbox', { name: 'Recently visited' });
    await recentToggle.click();
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Home greeting' })).toHaveValue('Hello from Home');
    await expect(page.getByRole('textbox', { name: 'Home quick notes' })).toHaveValue('A persistent scratchpad thought.');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get('app-settings', {} as { home?: { icon?: string } })).home?.icon)).toBe('icon:rocket:default');
    await expect(page.locator('[data-home-widget="recent"]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Customize', exact: false }).click();
    await recentToggle.click();
    await expect(page.locator('[data-home-widget="recent"]')).toBeVisible();
    await page.getByRole('button', { name: 'Move My tasks up' }).click();
    await expect(page.locator('[data-home-widget="tasks"]')).toBeVisible();
    await page.getByRole('button', { name: 'Close Home customization' }).click();

    const openBefore = await page.locator('.home-task-row').count();
    expect(openBefore).toBeGreaterThan(0);
    await page.locator('.home-task-check').first().click();
    await expect.poll(() => page.locator('.home-task-row').count()).toBe(openBefore - 1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('matches Notion footer geometry, truncation, themes, and offline popovers', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1151, height: 793 });
    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', {
        theme: 'light', sidebarWidth: 270,
        workspaceName: 'A very long offline notebook name that must truncate cleanly',
      }, { theme: 'light', sidebarWidth: 270 });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    const footer = page.locator('.sidebar-footer');
    const workspaceButton = page.locator('.workspace-button');
    const helpButton = page.getByRole('button', { name: 'Help and shortcuts', exact: true });
    const quickButton = page.getByRole('button', { name: 'Quick actions', exact: true });
    await expect(footer).toHaveCSS('height', '44px');
    await expect(footer).toHaveCSS('padding', '0px 8px');
    await expect(footer).toHaveCSS('column-gap', '2px');
    await expect(footer).toHaveCSS('border-top-width', '1px');
    await page.mouse.move(700, 400);
    await page.waitForTimeout(100);
    await page.mouse.move(700, 400);
    await page.waitForTimeout(100);
    await expect(footer).toHaveCSS('border-top-color', 'rgb(240, 239, 237)');
    await expect(page.locator('.workspace-button-title')).toHaveCSS('color', 'rgb(95, 94, 89)');
    await expect(helpButton).toHaveCSS('color', 'rgb(125, 122, 117)');
    await expect(helpButton).toHaveCSS('width', '28px');
    await expect(quickButton).toHaveCSS('width', '28px');

    const narrow = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.workspace-button-title')!;
      const workspace = document.querySelector<HTMLElement>('.workspace-button')!.getBoundingClientRect();
      const help = document.querySelector<HTMLElement>('[aria-label="Help and shortcuts"]')!.getBoundingClientRect();
      const quick = document.querySelector<HTMLElement>('[aria-label="Quick actions"]')!.getBoundingClientRect();
      const style = getComputedStyle(title);
      return {
        titleWidth: title.clientWidth, titleScrollWidth: title.scrollWidth,
        whiteSpace: style.whiteSpace, textOverflow: style.textOverflow,
        workspaceRight: workspace.right, helpLeft: help.left, helpRight: help.right, quickLeft: quick.left,
      };
    });
    expect(narrow.titleScrollWidth).toBeGreaterThan(narrow.titleWidth);
    expect(narrow.whiteSpace).toBe('nowrap');
    expect(narrow.textOverflow).toBe('ellipsis');
    expect(narrow.workspaceRight).toBeLessThanOrEqual(narrow.helpLeft);
    expect(narrow.helpRight).toBeLessThanOrEqual(narrow.quickLeft);

    await workspaceButton.click();
    const notebookMenu = page.getByRole('menu', { name: 'Notebook menu' });
    await expect(notebookMenu).toBeVisible();
    await expect(notebookMenu.getByRole('menuitem', { name: 'Notebook settings', exact: true })).toBeFocused();
    await expect(notebookMenu.getByRole('menuitem', { name: 'Updates', exact: true })).toHaveCount(0);
    await expect(notebookMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const notebookBox = await notebookMenu.boundingBox();
    const workspaceBox = await workspaceButton.boundingBox();
    expect(notebookBox?.width).toBe(284);
    expect((notebookBox?.y ?? 0) + (notebookBox?.height ?? 0)).toBeLessThanOrEqual(workspaceBox?.y ?? 0);
    await page.keyboard.press('Escape');
    await expect(workspaceButton).toBeFocused();

    await helpButton.click();
    const helpMenu = page.getByRole('menu', { name: 'Help and shortcuts' });
    await expect(helpMenu).toBeVisible();
    await expect(helpMenu.locator('.sidebar-shortcut-list')).toHaveCount(0);
    await expect(helpMenu.locator('.sidebar-update-status')).toContainText('AL-Dafter');
    await expect(helpMenu.getByRole('menuitem', { name: 'Check for updates', exact: true })).toBeVisible();
    await expect(helpMenu.getByRole('menuitem', { name: 'Help & shortcuts', exact: true })).toBeVisible();
    await expect(helpMenu.getByRole('menuitem', { name: 'Update settings', exact: true })).toBeVisible();
    await expect(helpMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const helpMenuBox = await helpMenu.boundingBox();
    const helpBox = await helpButton.boundingBox();
    expect(helpMenuBox?.width).toBe(260);
    expect((helpMenuBox?.y ?? 0) + (helpMenuBox?.height ?? 0)).toBeLessThanOrEqual(helpBox?.y ?? 0);
    await helpMenu.getByRole('menuitem', { name: 'Help & shortcuts', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Help & shortcuts');
    await expect(page.locator('.settings-shortcut-list')).toHaveCount(4);
    await expect(page.getByRole('button', { name: 'Report an issue', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await quickButton.click();
    const quickMenu = page.getByRole('menu', { name: 'Quick actions' });
    await expect(quickMenu).toBeVisible();
    for (const label of ['Templates', 'Import', 'Export', 'Trash']) {
      await expect(quickMenu.getByRole('menuitem', { name: label, exact: true })).toBeVisible();
    }
    await expect(quickMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const quickMenuBox = await quickMenu.boundingBox();
    const quickBox = await quickButton.boundingBox();
    expect(quickMenuBox?.width).toBe(240);
    expect((quickMenuBox?.y ?? 0) + (quickMenuBox?.height ?? 0)).toBeLessThanOrEqual(quickBox?.y ?? 0);

    await quickMenu.getByRole('menuitem', { name: 'Templates', exact: true }).click();
    await expect(quickMenu.getByText('Create from template', { exact: true })).toBeVisible();
    await quickMenu.getByRole('menuitem', { name: /Meeting notes/ }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Meeting notes');
    await expect(page.locator('h2.bn-inline-content').filter({ hasText: 'Agenda' })).toBeVisible();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Import');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Local export and help' })).toBeVisible();
    await page.getByRole('button', { name: 'Close export dialog', exact: true }).click();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await expect(page.locator('.trash-view')).toBeVisible();

    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', {
        theme: 'dark', sidebarWidth: 430, workspaceName: 'AL-Dafter Notebook',
      }, { theme: 'dark', sidebarWidth: 430 });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.sidebar')).toHaveCSS('width', '430px');
    await expect(footer).toHaveCSS('height', '44px');
    await expect(footer).toHaveCSS('border-top-color', 'rgb(44, 44, 43)');
    await expect(page.locator('.workspace-button-title')).toHaveCSS('color', 'rgb(188, 186, 182)');
    await expect(helpButton).toHaveCSS('color', 'rgb(173, 169, 163)');
    expect(await page.locator('.workspace-button-title').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    // Mobile footer segment on the mobile runtime (same vault/settings).
    await app.close();
    const launchedMobile = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launchedMobile.app;
    const mobilePage = launchedMobile.page;
    await mobilePage.setViewportSize({ width: 390, height: 844 });
    await mobilePage.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(mobilePage.locator('.sidebar')).toBeVisible();
    const mobileQuickButton = mobilePage.getByRole('button', { name: 'Quick actions', exact: true });
    await expect(mobileQuickButton).toHaveCSS('width', '44px');
    await expect(mobilePage.locator('.sidebar-footer')).toHaveCSS('height', '44px');
    await mobileQuickButton.click();
    const mobileQuickMenu = mobilePage.getByRole('menu', { name: 'Quick actions' });
    const mobileMenuBox = await mobileQuickMenu.boundingBox();
    expect(mobileMenuBox?.x).toBeGreaterThanOrEqual(0);
    expect((mobileMenuBox?.x ?? 0) + (mobileMenuBox?.width ?? 0)).toBeLessThanOrEqual(390);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('matches Notion shell geometry, sidebar peek, page actions, and Quick Find', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1151, height: 793 });
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(270);
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(270);
    await expect(page.locator('.sidebar-resizer')).toHaveCSS('width', '8px');
    // The hit target itself never paints: only ::after draws the 1px hairline.
    await page.locator('.sidebar-resizer').hover();
    await expect(page.locator('.sidebar-resizer')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const hairline = await page.locator('.sidebar-resizer').evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      return { width: style.width, background: style.backgroundColor };
    });
    expect(hairline.width).toBe('1px');
    expect(hairline.background).not.toBe('rgba(0, 0, 0, 0)');

    await page.locator('.sidebar-resizer').focus();
    for (let index = 0; index < 10; index += 1) await page.locator('.sidebar-resizer').press('ArrowRight');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    await page.locator('.sidebar-resizer').press('ArrowLeft');
    await page.locator('.sidebar-resizer').press('ArrowRight');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    let resizerBox = await page.locator('.sidebar-resizer').boundingBox();
    await page.mouse.move(resizerBox!.x + 6, 300);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    resizerBox = await page.locator('.sidebar-resizer').boundingBox();
    await page.mouse.move(resizerBox!.x + 6, 300);
    await page.mouse.down();
    await page.mouse.move(resizerBox!.x + 156, 300, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => Math.abs(el.getBoundingClientRect().width - 430) <= 1)).toBe(true);

    await page.keyboard.press('Control+\\');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(0);
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(0);
    // Collapsed sidebar: the resizer must be unmounted so no stray draggable line cuts the page.
    await expect(page.locator('.sidebar-resizer')).toHaveCount(0);
    const sidebarToggle = page.getByRole('button', { name: 'Open sidebar', exact: true });
    await expect(sidebarToggle).toBeVisible();
    await expect(sidebarToggle).toHaveCSS('width', '32px');
    await expect(sidebarToggle).toHaveCSS('height', '32px');
    await expect(page.locator('.topbar-brand')).toHaveCount(0);
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '1');
    await sidebarToggle.hover();
    // Logo-only collapsed trigger: no extra sidebar-toggle / inbox / compose icons.
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '1');
    await expect(sidebarToggle.locator('svg')).toHaveCount(0);
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toBeVisible();
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toHaveCSS('position', 'fixed');
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toHaveCSS('width', '270px');
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(0);
    await page.mouse.move(900, 500);
    await expect(page.locator('.sidebar.is-peeking')).toHaveCount(0);
    await sidebarToggle.click();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => Math.abs(el.getBoundingClientRect().width - 430) <= 1)).toBe(true);
    await expect(sidebarToggle).toHaveCount(0);
    await expect(page.locator('.sidebar-header img')).toHaveCount(1);

    await page.keyboard.press('Control+Shift+L');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await page.mouse.move(900, 500);
    await expect(sidebarToggle).toBeVisible();
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '1');
    await sidebarToggle.click();
    await expect(page.locator('.sidebar')).toBeVisible();

    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await page.getByRole('button', { name: 'Add to Favorites', exact: true }).click();
    await expect(page.locator('.sidebar-favorites-section')).toContainText('Ideas');
    await page.getByRole('button', { name: 'Remove from Favorites', exact: true }).click();
    await expect(page.locator('.sidebar-favorites-section')).toHaveCount(0);

    const ideasRow = page.locator('.page-tree-row').filter({ hasText: 'Ideas' });
    await ideasRow.hover();
    await ideasRow.getByRole('button', { name: 'Delete, duplicate, and more for Ideas', exact: true }).click();
    const pageMenu = page.getByRole('menu', { name: 'Ideas actions' });
    await expect(pageMenu.getByRole('menuitem', { name: 'Duplicate', exact: true })).toBeVisible();
    await expect(pageMenu.getByRole('menuitem', { name: 'Add to Favorites', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(pageMenu.getByRole('menuitem', { name: 'Copy link', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    await expect(search).toBeVisible();
    await expect.poll(() => search.evaluate((el) => el.getBoundingClientRect().width)).toBe(1006);
    await expect(search).toHaveCSS('border-radius', '20px');
    await search.getByRole('textbox', { name: 'Search pages' }).fill('sample');
    await expect(page.getByRole('option').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toHaveAttribute('aria-activedescendant', /workspace-search-result-/);
    await page.keyboard.press('Escape');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('recovers from a failed page-tab open and allows retry', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_PAGE_OPEN_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.evaluate(() => history.replaceState(null, '', '?open-failure-test'));
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.home-view')).toBeVisible();
    await expect(page.locator('.toast.error')).toContainText('Temporary page open failure');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    const ideasTab = page.getByRole('tab', { name: /Ideas/ });
    await expect(ideasTab).toBeVisible();
    await ideasTab.click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('records initial Home in history before the first page is created', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const seed = Vault.open(dataDir);
    seed.close();
    const database = new DatabaseSync(join(dataDir, 'al-dafter-notion.sqlite'));
    database.exec('PRAGMA foreign_keys = OFF; DELETE FROM blocks; DELETE FROM comments; DELETE FROM database_rows; DELETE FROM databases; DELETE FROM pages; DELETE FROM app_meta;');
    database.close();
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('.home-view')).toBeVisible();
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps history consistent when a delayed back navigation overlaps a new page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_PAGE_GET_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.evaluate(() => history.replaceState(null, '', '?dirty-refresh-test'));
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await page.locator('.page-tree-row').filter({ hasText: 'Work' }).locator('.tree-page-link').first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Work');
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Work');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('uploads a workspace image and manages multiple sidebar sections', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await openSettings(page);
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64');
    await page.getByLabel('Upload workspace image').setInputFiles({ name: 'workspace.png', mimeType: 'image/png', buffer: image });
    await expect(page.locator('.workspace-icon-preview img')).toHaveAttribute('src', /^(?:blob:|data:image\/)/);
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    await expect(page.locator('#new-sidebar-group')).toHaveCount(0);
    await page.getByRole('button', { name: 'Sections', exact: true }).click();
    await page.locator('#new-sidebar-group').fill('Research');
    await page.getByRole('button', { name: 'Add section', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Section name Research' })).toBeVisible();
    const privateCard = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Private' }) });
    const research = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Research' }) });
    // Ideas is already inside Private, so it is hidden from Research until removed from Private.
    await expect(research.locator('label').filter({ hasText: 'Ideas' })).toHaveCount(0);
    await privateCard.getByText('Ideas', { exact: true }).click();
    await research.getByText('Ideas', { exact: true }).click();
    await expect(research.locator('label').filter({ hasText: 'Ideas' }).locator('input[type="checkbox"]')).toBeChecked();
    await expect(privateCard.locator('label').filter({ hasText: 'Ideas' })).toHaveCount(0);
    await page.locator('#new-sidebar-group').fill('Work');
    await page.getByRole('button', { name: 'Add section', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Section name Work' })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Research pages' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Work pages' })).toBeVisible();
    await expect(page.locator('.workspace-button-icon img')).toHaveAttribute('src', /^(?:blob:|data:image\/)/);
    await expect(page.getByRole('button', { name: 'Comments', exact: true })).toHaveCount(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps the editor visible across native-size breakpoints and sidebar states', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    // Desktop runtime at every width: the sidebar stays inline (270px) and
    // the editor remains visible beside it, even at 480px.
    for (const width of [500, 760, 761, 1067, 1440, 480]) {
      await page.setViewportSize({ width, height: 720 });
      await expect.poll(() => page.evaluate(() => {
        const main = document.querySelector('.main-pane')!.getBoundingClientRect();
        return main.width >= innerWidth - 301
          && main.left >= 269
          && main.right <= innerWidth + 1
          && document.body.scrollWidth <= innerWidth;
      })).toBe(true);
      await expect(page.locator('.editor-page')).toBeVisible();
    }

    await page.setViewportSize({ width: 500, height: 720 });
    await expect(page.locator('.sidebar')).toHaveCSS('position', 'relative');
    await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
    await page.setViewportSize({ width: 1067, height: 720 });
    await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
    await expect(page.locator('.sidebar')).toHaveCSS('position', 'relative');
    await expect.poll(() => page.evaluate(() => {
      const main = document.querySelector('.main-pane')!.getBoundingClientRect();
      return main.left === 270 && main.right <= innerWidth + 1;
    })).toBe(true);
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeHidden();

    // Mobile runtime: the sidebar is a drawer with backdrop and inert state.
    await app.close();
    const launchedMobile = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launchedMobile.app;
    const mobilePage = launchedMobile.page;
    await mobilePage.setViewportSize({ width: 500, height: 720 });
    await expect(mobilePage.locator('.sidebar')).toHaveAttribute('inert', '');
    await mobilePage.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(mobilePage.locator('.sidebar.is-mobile-open')).toBeVisible();
    await expect(mobilePage.locator('.sidebar.is-mobile-open')).not.toHaveAttribute('inert', '');
    await expect(mobilePage.locator('.sidebar-backdrop')).toBeVisible();
    await mobilePage.keyboard.press('Escape');
    await expect(mobilePage.locator('.sidebar-backdrop')).toHaveCount(0);
    await expect(mobilePage.locator('.sidebar')).toHaveAttribute('inert', '');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('page content width is fluid and the Full width switch expands and persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'New page' }).first().click();
    await page.waitForTimeout(600);
    await page.locator('.editor-title').fill('Fluid width check');
    await page.locator('.editor-title').press('Enter');
    await page.waitForTimeout(400);
    const widths: number[] = [];
    for (const width of [1440, 1280, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(300);
      widths.push(await page.locator('.page-blocks').evaluate((el) => el.getBoundingClientRect().width));
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    }
    expect(widths[1]).toBeGreaterThan(widths[2]);
    expect(Math.abs(widths[0] - widths[1])).toBeLessThanOrEqual(2);

    await page.setViewportSize({ width: 1440, height: 900 });
    const standard = await page.locator('.page-blocks').evaluate((el) => el.getBoundingClientRect().width);
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByText('Appearance & layout', { exact: true }).click();
    const fullWidth = page.getByRole('switch', { name: /Full width/i });
    await expect(fullWidth).toBeVisible();
    await fullWidth.click();
    await page.waitForTimeout(400);
    const expanded = await page.locator('.page-blocks').evaluate((el) => el.getBoundingClientRect().width);
    expect(expanded).toBeGreaterThan(standard);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.tree-page-link', { hasText: 'Fluid width check' }).first().click();
    await page.waitForTimeout(600);
    const persisted = await page.locator('.page-blocks').evaluate((el) => el.getBoundingClientRect().width);
    expect(persisted).toBeGreaterThan(standard);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
