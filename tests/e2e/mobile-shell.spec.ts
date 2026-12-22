import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, Vault } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openFirstPage(page: Page): Promise<void> {
  if (await page.locator('.sidebar.is-mobile-open').count() === 0) {
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
  }
  await page.locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-page')).toBeVisible();
}

async function openHome(page: Page): Promise<void> {
  if (await page.locator('.center-peek-backdrop').count() > 0) {
    await page.locator('.center-peek-backdrop').click({ position: { x: 4, y: 4 } });
    await expect(page.locator('.page-peek.center-peek')).toHaveCount(0);
  }
  if (await page.locator('.sidebar.is-mobile-open').count() === 0) {
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
  }
  await page.locator('.sidebar-nav').getByRole('button', { name: 'Home', exact: true }).click();
  await expect(page.locator('.mobile-top-pills')).toBeVisible();
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

test('mobile shell: top pills, workspace menu, home hub tree and bottom bar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const errors = collectErrors(page);

    // The floating mobile bottom action bar was removed entirely.
    await expect(page.locator('[data-testid="mobile-bottom-bar"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Quick switcher', exact: true })).toHaveCount(0);
    // Cold boot starts on Home; open a page to check BlockNote editor controls.
    await openFirstPage(page);
    // The BlockNote side menu (+ / drag handle) is desktop-only; the mobile
    // editor toolbar's Insert block and Block actions remain.
    await page.locator('.bn-inline-content').first().click();
    await expect(page.locator('.bn-side-menu')).toBeHidden();
    await expect(page.locator('[data-testid="mobile-editor-toolbar"]').getByRole('button', { name: 'Insert block', exact: true })).toBeVisible();
    await expect(page.locator('[data-testid="mobile-editor-toolbar"]').getByRole('button', { name: 'Block actions', exact: true })).toBeVisible();
    expect(await page.getByText(/Ask AI|Notetaker|Upgrade plan|Switch workspace|Members/i).count()).toBe(0);

    await openHome(page);
    const pills = page.locator('.mobile-top-pills');
    for (const label of ['Home', 'Graph', 'Library', 'Meetings', 'Inbox']) {
      await expect(pills.getByRole('button', { name: new RegExp(`^${label}`) }).first()).toBeVisible();
    }
    await expect(page.locator('.workspace-column[data-mobile-hub="true"] .topbar-tab-row')).toBeHidden();

    // Mobile chrome is the logo-only sidebar toggle: no workspace avatar menu, no PanelLeft buttons.
    await expect(page.getByRole('button', { name: 'Workspace menu', exact: true })).toHaveCount(0);
    await expect(page.locator('.mobile-workspace-avatar')).toHaveCount(0);
    await pills.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sidebar.is-mobile-open')).toHaveCount(0);

    // Signature AL-Dafter HomeView stays preserved on mobile (greeting, icon, quick actions, widgets).
    const home = page.locator('.home-view');
    await expect(home).toBeVisible();
    await expect(home.locator('.home-greeting-input')).toBeVisible();
    await expect(home.locator('.home-greeting-icon')).toBeVisible();
    await expect(home.locator('.home-widgets')).toBeVisible();

    // Pill navigation opens Graph/Library/Meetings with the same shell.
    for (const label of ['Graph', 'Library', 'Meetings']) {
      await pills.getByRole('button', { name: new RegExp(`^${label}`) }).first().click();
      await expect(pills).toBeVisible();
      await expect(page.locator('.mobile-top-pills .mobile-pill.is-active')).toHaveText(label);
    }
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile page header is one 48px row and the editor toolbar edits blocks without losing focus', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    const errors = collectErrors(page);
    await openFirstPage(page);

    const row = page.locator('.topbar-page-row');
    await expect(row).toBeVisible();
    expect((await row.boundingBox())?.height ?? 0).toBeLessThanOrEqual(50);
    for (const label of ['Go back', 'Open sidebar', 'More page actions']) {
      await expect(page.getByRole('button', { name: label, exact: true }).first()).toBeVisible();
    }
    await expect(page.locator('.mobile-tab-count')).toBeVisible();
    await expect(page.locator('.topbar-tab-row')).toBeHidden();

    // The ••• sheet still opens the page actions.
    await page.getByRole('button', { name: 'More page actions', exact: true }).last().click();
    const sheet = page.getByRole('menu', { name: 'Page actions' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('menuitem', { name: 'Customize layout' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Mobile editor toolbar appears when the editor is focused.
    const block = page.locator('.bn-inline-content').first();
    await block.click();
    const toolbar = page.locator('[data-testid="mobile-editor-toolbar"]');
    await expect(toolbar).toBeVisible();
    await page.keyboard.type('hello mobile');
    await page.keyboard.press('Control+a');
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect(page.locator('.bn-inline-content strong').first()).toBeVisible();
    await toolbar.getByRole('button', { name: 'Cycle heading', exact: true }).click();
    await expect(page.locator('h1.bn-inline-content')).toHaveCount(1);
    await toolbar.getByRole('button', { name: 'Toggle to-do', exact: true }).click();
    await expect(page.locator('[data-content-type="checkListItem"]').first()).toBeVisible();

    // Block actions sheet: duplicate, move, delete, comment, footer.
    const blocksBefore = await page.locator('.bn-block-outer').count();
    await toolbar.getByRole('button', { name: 'Block actions', exact: true }).click();
    const actions = page.getByRole('dialog', { name: 'Block actions' });
    await expect(actions).toBeVisible();
    await expect(actions).toContainText('Last edited');
    await expect(actions.getByText(/Ask AI|AI block|Notetaker/i)).toHaveCount(0);
    await actions.getByRole('button', { name: 'Duplicate', exact: true }).click();
    await expect.poll(() => page.locator('.bn-block-outer').count()).toBeGreaterThan(blocksBefore);
    const afterDuplicate = await page.locator('.bn-block-outer').count();
    await page.locator('.bn-inline-content').first().click();
    await toolbar.getByRole('button', { name: 'Block actions', exact: true }).click();
    await page.getByRole('dialog', { name: 'Block actions' }).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect.poll(() => page.locator('.bn-block-outer').count()).toBe(afterDuplicate - 1);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile search docks its input at the bottom and filters results', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await openFirstPage(page);
    // The bottom bar is gone: open Search with the keyboard shortcut.
    await page.locator('.editor-title').click();
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    await expect(search).toBeVisible();
    await expect(page.locator('.search-mobile-header')).toBeVisible();
    const inputBox = await page.locator('.search-input-wrap').boundingBox();
    const resultsBox = await page.locator('.search-results').boundingBox();
    expect(inputBox!.y).toBeGreaterThan(resultsBox!.y);
    await page.getByRole('textbox', { name: 'Search pages' }).fill('page');
    await page.waitForTimeout(350);
    await expect(page.locator('.search-results')).toBeVisible();
    expect(await page.locator('.search-results [role="option"]').count()).toBeGreaterThan(0);

    // IME-shrunk viewport stays inside 380px with a usable results list.
    await page.setViewportSize({ width: 390, height: 380 });
    await page.waitForTimeout(300);
    const dialogBox = await search.boundingBox();
    expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(381);
    const compactResults = await page.locator('.search-results').boundingBox();
    expect(compactResults!.width).toBeGreaterThanOrEqual(300);
    expect(compactResults!.height).toBeGreaterThanOrEqual(100);
    await page.keyboard.press('Escape');
    await expect(search).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile board moves a card between groups from the card menu', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const vault = Vault.open(dataDir);
    let databaseId = '';
    try {
      databaseId = vault.createDatabase({
        name: 'Mobile board', pageId: null, viewType: 'board',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
        viewConfig: { groupBy: 'status' },
      }).id;
      vault.addDatabaseRow(databaseId, { title: 'Card A', status: 'Todo' });
      vault.addDatabaseRow(databaseId, { title: 'Card B', status: 'Done' });
    } finally { vault.close(); }
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.locator('.database-row').filter({ hasText: 'Mobile board' }).first().click();
    await expect(page.locator('.board-column')).toHaveCount(2);
    await page.getByRole('button', { name: 'More actions for Card A', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Card actions' });
    await expect(menu).toBeVisible();
    await expect(menu.getByText('Move to group…', { exact: true })).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Done', exact: true }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.rows.find((row) => row.cells.title === 'Card A')?.cells.status;
    }, databaseId), { timeout: 15000 }).toBe('Done');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile landscape, light theme and Arabic RTL stay overflow-free', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await openFirstPage(page);
    await expect(page.locator('.topbar-page-row')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
    for (const [width, height] of [[390, 844], [390, 380], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}x${height}`).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async () => { await window.alDafter.settings.merge('app-settings', { theme: 'light', language: 'ar' }, { theme: 'dark', language: 'en' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await openHome(page);
    await expect(page.locator('.mobile-top-pills')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});


test('mobile slash stays literal while @ still opens its menu', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await openFirstPage(page);
    const block = page.locator('.bn-inline-content').first();
    await block.click();
    const placeholder = await block.evaluate((element) => {
      const content = element.closest('.bn-block-content') ?? element;
      return getComputedStyle(content, '::after').content;
    });
    expect(placeholder).not.toContain('/');
    expect(placeholder).toContain('Enter text');
    await page.keyboard.type('/');
    await expect(page.locator('.notion-slash-menu')).toHaveCount(0);
    await expect(block).toContainText('/');
    await block.fill('');
    await page.keyboard.type('@');
    await expect(page.locator('.bn-suggestion-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.bn-suggestion-menu')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('resizing across the 760px breakpoint never loses page content', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    // Desktop runtime resized narrow: platform stays desktop, content survives.
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Resize preservation' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    const openTarget = async (): Promise<void> => {
      await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).first().click();
      await expect(page.locator('.editor-title')).toHaveValue('Resize preservation');
    };
    await openTarget();
    const vaultText = (): Promise<string> => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).blocks.map((block) => block.content).join(' '), pageId);

    // Desktop -> mobile.
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Resize preservation test');
    await expect.poll(vaultText).toContain('Resize preservation test');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    await expect(page.locator('.bn-inline-content').filter({ hasText: 'Resize preservation test' })).toHaveCount(1);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openTarget();
    await expect(page.locator('.bn-inline-content').filter({ hasText: 'Resize preservation test' })).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(700);
    await expect(page.locator('.bn-inline-content').filter({ hasText: 'Resize preservation test' })).toHaveCount(1);

    // Mobile -> desktop.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    const lastBlock = page.locator('.bn-inline-content').last();
    await lastBlock.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Mobile typed text');
    await expect.poll(vaultText).toContain('Mobile typed text');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(700);
    await expect(page.locator('.bn-inline-content').filter({ hasText: 'Mobile typed text' })).toHaveCount(1);
    expect(await vaultText()).toContain('Resize preservation test');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('standalone database menu stays inside the viewport at 390 and 1280', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-shell-'));
  let app: ElectronApplication | undefined;
  try {
    const vault = Vault.open(dataDir);
    try { vault.createDatabase({ name: 'Standalone edge DB', pageId: null }); } finally { vault.close(); }
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(250);
      const row = page.locator('.standalone-database-row').filter({ hasText: 'Standalone edge DB' }).first();
      await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      await row.hover();
      await row.getByRole('button', { name: 'Standalone edge DB actions', exact: true }).click();
      const menu = page.getByRole('menu', { name: 'Standalone edge DB actions' });
      await expect(menu).toBeVisible();
      await page.waitForTimeout(150);
      const box = await menu.boundingBox();
      expect(box, `${width} menu box`).toBeTruthy();
      expect(box!.x, `${width} left`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${width} right`).toBeLessThanOrEqual(width);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
