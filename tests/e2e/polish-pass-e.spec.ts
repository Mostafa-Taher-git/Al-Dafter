import { test, expect, mkdtempSync, tmpdir, join, launch, openFirstPage, removeTestDir, Vault, seedSprint5Database } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

function overlayRect(viewportWidth: number): { x: number; y: number; width: number; height: number } {
  return { x: viewportWidth - 144, y: 0, width: 144, height: 40 };
}

function overlaps(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
): boolean {
  return left.x < right.x + right.width && left.x + left.width > right.x
    && left.y < right.y + right.height && left.y + left.height > right.y;
}

test('Side Peek starts below Row 1 and never collides with the titlebar overlay zone', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSprint5Database(page);
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
    await databaseRow.click();
    await expect(page.locator('.database-view')).toBeVisible();
    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    const peek = page.getByRole('region', { name: 'Side Peek' });
    await expect(peek).toBeVisible();

    const tabRow = await page.locator('.topbar-tab-row').boundingBox();
    const peekHeader = await peek.locator('.peek-header').boundingBox();
    const peekBox = await peek.boundingBox();
    expect(tabRow).toBeTruthy();
    expect(peekHeader).toBeTruthy();
    expect(peekBox).toBeTruthy();
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    expect(peekHeader!.y).toBeGreaterThanOrEqual(tabRow!.y + tabRow!.height - 1);
    expect(overlaps(peekBox!, overlayRect(viewportWidth))).toBe(false);
    expect(await page.locator('.topbar-tab-row').evaluate((element) => getComputedStyle(element).paddingRight)).toBe('144px');
    // Side Peek auto-collapses the desktop sidebar for clean breathing room,
    // and manually reopening it lets all three panes coexist cleanly without overlay collision.
    if (viewportWidth >= 1100) {
      await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
      await page.locator('.topbar-sidebar-toggle').click();
      await expect(page.locator('.sidebar')).toBeVisible();
      const reopenedPeekBox = await peek.boundingBox();
      expect(reopenedPeekBox).toBeTruthy();
      expect(overlaps(reopenedPeekBox!, overlayRect(viewportWidth))).toBe(false);
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Layout Editor actions stay clear of the titlebar overlay zone', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFirstPage(page);
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const topbar = page.locator('.layout-editor-topbar');
    await expect(topbar).toBeVisible();
    expect(await topbar.evaluate((element) => getComputedStyle(element).paddingRight)).toBe('16px');
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    const overlay = overlayRect(viewportWidth);
    for (const name of [/Cancel/, /Apply to this page only/]) {
      const box = await page.getByRole('button', { name }).first().boundingBox();
      expect(box).toBeTruthy();
      expect(overlaps(box!, overlay)).toBe(false);
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('fullscreen toggles is-fullscreen and releases the overlay reservation', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const padding = (): Promise<string> => page.locator('.topbar-tab-row').evaluate((element) => getComputedStyle(element).paddingRight);
    expect(await padding()).toBe('144px');
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setFullScreen(true); });
    const nativeFullscreen = await expect
      .poll(() => page.evaluate(() => document.documentElement.classList.contains('is-fullscreen')), { timeout: 3000 })
      .toBe(true)
      .then(() => true)
      .catch(() => false);
    if (nativeFullscreen) {
      expect(await padding()).not.toBe('144px');
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setFullScreen(false); });
      await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('is-fullscreen'))).toBe(false);
      expect(await padding()).toBe('144px');
    } else {
      // Bare Xvfb (no EWMH window manager on Linux CI) ignores OS fullscreen requests;
      // verify the exact main -> preload -> renderer fullscreen IPC & CSS release path.
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.webContents.send('window:fullscreen-changed', true); });
      await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('is-fullscreen'))).toBe(true);
      expect(await padding()).not.toBe('144px');
      await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.webContents.send('window:fullscreen-changed', false); });
      await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('is-fullscreen'))).toBe(false);
      expect(await padding()).toBe('144px');
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('1920x1080 fullscreen scaling: full-width header, fluid database and Side Peek coexistence', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1920, height: 1080 });
    const fullPageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Wide full-width page' });
      await window.alDafter.pages.update(created.page.id, { fullWidth: true });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'heading2', content: '<p>Wide heading</p>' },
        { kind: 'paragraph', content: '<p>Wide body paragraph.</p>' },
      ]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${fullPageId}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Wide full-width page');
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    const headerWidth = await page.locator('.editor-header').evaluate((element) => element.getBoundingClientRect().width);
    const bodyWidth = await page.locator('.editor-body').evaluate((element) => element.getBoundingClientRect().width);
    expect(Math.abs(headerWidth - bodyWidth)).toBeLessThanOrEqual(2);
    expect(headerWidth).toBeGreaterThan(viewportWidth >= 1800 ? 1400 : Math.floor(viewportWidth * 0.65));

    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Wide database', pageId: null, viewType: 'table',
        columns: [{ id: 'title', name: 'Name', type: 'text' }, { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] }],
        rows: Array.from({ length: 12 }, (_, index) => ({ title: `Wide row ${index + 1}`, status: index % 2 ? 'Done' : 'Todo' })),
      });
      void database;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Wide database' }).first().click();
    await expect(page.locator('.database-view')).toBeVisible();
    const databaseWidth = await page.locator('.database-view').evaluate((element) => element.getBoundingClientRect().width);
    expect(databaseWidth).toBeGreaterThan(viewportWidth >= 1800 ? 1200 : Math.floor(viewportWidth * 0.6));

    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    const peek = page.getByRole('region', { name: 'Side Peek' });
    await expect(peek).toBeVisible();
    if (viewportWidth >= 1100) {
      await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
      await page.locator('.topbar-sidebar-toggle').click();
      await expect(page.locator('.sidebar')).toBeVisible();
      const widths = await page.evaluate(() => ({
        sidebar: document.querySelector('.sidebar')!.getBoundingClientRect().width,
        main: document.querySelector('.main-pane')!.getBoundingClientRect().width,
        peek: document.querySelector('.page-peek.side-peek')!.getBoundingClientRect().width,
      }));
      expect(widths.sidebar).toBeGreaterThan(200);
      expect(widths.main).toBeGreaterThan(viewportWidth >= 1800 ? 500 : 300);
      expect(widths.peek).toBeGreaterThan(viewportWidth >= 1800 ? 500 : 300);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('1,500-page workspace stays bounded and responsive', async () => {
  test.setTimeout(180000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-e-stress-'));
  let app: ElectronApplication | undefined;
  try {
    const vault = Vault.open(dataDir);
    try {
      const existing = vault.listPages(false).length;
      const need = Math.max(0, 1500 - existing);
      const roots: string[] = [];
      for (let index = 0; index < Math.min(60, need); index += 1) roots.push(vault.createPage({ title: `Stress project ${index + 1}` }).page.id);
      for (let index = 0; index < need - roots.length; index += 1) {
        vault.createPage({ title: `Stress note ${index + 1}`, parentId: roots[index % roots.length] ?? null });
      }
      const heavy = vault.listPages(false).slice(-75);
      for (const item of heavy) {
        vault.insertBlocks(item.id, Array.from({ length: 20 }, (_, k) => ({ kind: 'paragraph', content: `<p>${item.title} body ${k + 1}</p>` })));
      }
    } finally {
      vault.close();
    }
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);

    const sidebarRows = await page.locator('.sidebar-tree .page-tree-row').count();
    expect(sidebarRows).toBeLessThan(200);

    const library = await page.evaluate(async () => {
      const start = performance.now();
      return { start, nav: [...document.querySelectorAll('.sidebar-nav button')].map((button) => button.getAttribute('aria-label')) };
    });
    expect(library.nav).toContain('Library');
    const perfBudgetMs = process.env.CI ? 20000 : 5000;
    const libraryStart = Date.now();
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    await page.waitForSelector('.library-view');
    expect(Date.now() - libraryStart).toBeLessThan(perfBudgetMs);
    await page.waitForTimeout(250);
    const libraryRows = await page.locator('.library-view .library-row').count();
    expect(libraryRows).toBeGreaterThan(0);
    expect(libraryRows).toBeLessThan(120);

    const newTabStart = Date.now();
    await page.keyboard.press('Control+t');
    await page.waitForSelector('.new-tab-dialog');
    expect(Date.now() - newTabStart).toBeLessThan(perfBudgetMs);
    await page.waitForTimeout(150);
    expect(await page.locator('.new-tab-dialog .new-tab-item').count()).toBeLessThan(200);
    await page.keyboard.press('Escape');

    const firstRoot = await page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.parentId)?.id ?? null);
    if (firstRoot) {
      const switchStart = Date.now();
      await page.locator(`.page-tree-row[data-page-id="${firstRoot}"] .tree-page-link`).first().click();
      await page.locator('.bn-editor').first().waitFor({ timeout: 30000 });
      expect(Date.now() - switchStart).toBeLessThan(perfBudgetMs);
      // 16k-safe bounds: the sidebar stays a small windowed tree.
      expect(await page.locator('.sidebar-tree *').count()).toBeLessThan(600);
      // Breadcrumb "N more" paginates instead of mounting every sibling.
      await page.locator('.breadcrumb-segment').first().click();
      await expect(page.locator('.breadcrumb-menu-popover')).toBeVisible();
      for (let index = 0; index < 3; index += 1) {
        const more = page.locator('.breadcrumb-menu-more').first();
        if (await more.count() === 0) break;
        await more.click();
        await page.waitForTimeout(80);
      }
      expect(await page.locator('.breadcrumb-menu-item').count()).toBeLessThanOrEqual(120);
      await page.keyboard.press('Escape');
      // The graph is capped at 400 rendered nodes.
      await page.getByRole('button', { name: 'Graph', exact: true }).click();
      await page.waitForSelector('.graph-view');
      await page.waitForTimeout(900);
      expect(await page.locator('.graph-node').count()).toBeLessThanOrEqual(400);
    }
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

