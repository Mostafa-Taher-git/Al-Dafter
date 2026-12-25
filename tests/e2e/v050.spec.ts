import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { selectOption } from './helpers.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function removeTestDir(dir: string): void {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* best effort */ }
}

async function launch(dataDir: string): Promise<{ app: ElectronApplication; page: Page }> {
  const { _electron: electron } = await import('@playwright/test');
  const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ELECTRON_RUN_AS_NODE: undefined } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });
  return { app, page };
}

test('sidebar top: logo, inbox, compose, search pill, Home|Graph|Meetings row', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('.sidebar-app-logo')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Inbox' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New page' }).first()).toBeVisible();
    const search = page.locator('.sidebar-search');
    await expect(search).toContainText('Search');
    await expect(search).not.toContainText('or ask');
    await expect(search).toContainText('Ctrl K');
    const nav = page.locator('.sidebar-nav');
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    const boxes = await nav.locator('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(4);
    expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x);
    expect(boxes[2]!.x).toBeGreaterThan(boxes[1]!.x);
    expect(boxes[3]!.x).toBeGreaterThan(boxes[2]!.x);
    expect(Math.abs(boxes[0]!.y - boxes[1]!.y)).toBeLessThan(2);
    // Icon-only until hover: the hovered/active label expands, and a shortcut tooltip appears.
    const meetings = nav.getByRole('button', { name: 'Meetings', exact: true });
    await meetings.hover();
    await expect(meetings).toContainText('Meetings');
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toContainText('Meetings');
    await expect(tooltip).toContainText('Alt+3');
    // Radix portals the tooltip to document.body via its popper wrapper.
    await expect(page.locator('body [data-radix-popper-content-wrapper]').first()).toBeVisible();
    await page.keyboard.press('Alt+3');
    await expect(page.locator('.meetings-view')).toBeVisible();
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('new page: first block sits right below H1 and title Enter focuses it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'New page' }).first().click();
    await page.waitForTimeout(500);
    const title = page.locator('.editor-title');
    await title.fill('Untitled');
    const geometry = await page.evaluate(() => {
      const titleBox = document.querySelector('.editor-title')!.getBoundingClientRect();
      const block = document.querySelector('.bn-block-outer')!.getBoundingClientRect();
      return { titleBottom: titleBox.bottom, blockTop: block.top };
    });
    expect(geometry.blockTop - geometry.titleBottom).toBeLessThanOrEqual(40);
    expect(geometry.blockTop - geometry.titleBottom).toBeGreaterThanOrEqual(0);
    // Wheel-scrolling directly over the page title must never internally scroll or clip its glyphs.
    await title.fill('Programing');
    const titleBox = await title.boundingBox();
    expect(titleBox).not.toBeNull();
    await page.mouse.move(titleBox!.x + 80, titleBox!.y + titleBox!.height / 2);
    await page.mouse.wheel(0, 240);
    await page.waitForTimeout(100);
    const afterDown = await title.evaluate((el) => ({
      scrollTop: el.scrollTop,
      overflowY: getComputedStyle(el).overflowY,
    }));
    expect(['hidden', 'clip']).toContain(afterDown.overflowY);
    expect(afterDown.scrollTop).toBe(0);
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(100);
    const afterUp = await title.evaluate((el) => el.scrollTop);
    expect(afterUp).toBe(0);
    await title.focus();
    await title.press('Enter');
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.bn-editor')))).toBe(true);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('comments and editor blocks never overlap; cover hover actions clear the page icon', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const id = await page.evaluate(async () => {
      const p = await window.alDafter.pages.create({ title: 'Layout QA', icon: '🎨' });
      await window.alDafter.pages.update(p.page.id, { cover: '/covers/graphic-design.jpg' });
      await window.alDafter.blocks.insert(p.page.id, [{ kind: 'paragraph', content: '<p>Body</p>' }]);
      await window.alDafter.comments.add(p.page.id, 'Comment above blocks');
      return p.page.id;
    });
    await page.reload(); await page.waitForTimeout(400);
    await page.locator('button[title="Layout QA"]').first().click();
    await page.waitForTimeout(600);
    await page.locator('.editor-title').hover();
    await page.locator('.editor-header').hover();
    await page.waitForTimeout(300);
    const cover = await page.evaluate(() => {
      const actions = document.querySelector('.page-header-actions')!.getBoundingClientRect();
      const title = document.querySelector('.editor-title')!.getBoundingClientRect();
      const comments = document.querySelector('.page-comments')!.getBoundingClientRect();
      const blocks = document.querySelector('.page-blocks')!.getBoundingClientRect();
      return { actionsBottom: actions.bottom, titleTop: title.top, commentsBottom: comments.bottom, blocksTop: blocks.top };
    });
    // UI upgrade: the hover row is a dedicated flow row above the title, never over it.
    expect(cover.actionsBottom).toBeLessThanOrEqual(cover.titleTop + 1);
    expect(cover.commentsBottom).toBeLessThanOrEqual(cover.blocksTop);
    expect(cover.blocksTop - cover.commentsBottom).toBeGreaterThanOrEqual(8);
    expect(id).toBeTruthy();
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('recent emojis reject asset refs and the picker never overflows horizontally', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => localStorage.setItem('al-dafter-recent-icons', JSON.stringify(['asset:c94be03d2058d2fc131f02c5a123', 'icon:star:blue', '🚀'])));
    await page.getByRole('button', { name: 'New page' }).first().click();
    await page.waitForTimeout(400);
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.waitForTimeout(300);
    const picker = page.locator('.icon-picker');
    await expect(picker).toBeVisible();
    await expect(picker).not.toContainText('asset:');
    await expect(picker).not.toContainText('icon:star');
    const overflow = await picker.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  } finally { await app?.close(); removeTestDir(dataDir); }
});


test('database + opens the Add a new view grid and adds a live board view', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      const dbPage = await window.alDafter.pages.create({ title: 'DB QA', icon: '✅' });
      const db = await window.alDafter.databases.create({
        name: 'DB QA', pageId: dbPage.page.id,
        columns: [
          { id: 'title', name: 'Task', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        ],
      });
      await window.alDafter.databaseRows.add(db.id, { title: 'One', status: 'Not started' });
    });
    await page.reload(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'DB QA', exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Add view' }).click();
    const menu = page.locator('.view-menu');
    await expect(menu).toBeVisible();
    for (const label of ['Table', 'Board', 'Gallery', 'List', 'Calendar', 'Timeline']) {
      await expect(menu.getByRole('button', { name: `Add ${label.toLowerCase()} view` })).toBeVisible();
    }
    await page.getByRole('button', { name: 'Add board view' }).click();
    await page.waitForTimeout(600);
    await expect(page.getByRole('tab', { name: 'Board' })).toBeVisible();
    await expect(page.locator('.board-view')).toBeVisible();
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('table aesthetic: no outer border, subtle calculate footer, split New button', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      const dbPage = await window.alDafter.pages.create({ title: 'Table QA', icon: '✅' });
      const db = await window.alDafter.databases.create({
        name: 'Table QA', pageId: dbPage.page.id,
        columns: [{ id: 'title', name: 'Task', type: 'text' }, { id: 'status', name: 'Status', type: 'status', options: ['Done'] }],
      });
      await window.alDafter.databaseRows.add(db.id, { title: 'Row', status: 'Done' });
    });
    await page.reload(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Table QA', exact: true }).first().click();
    await page.waitForTimeout(500);
    expect(await page.locator('.table-scroll').evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px');
    await expect(page.locator('.data-table tfoot')).toBeVisible();
    const footer = await page.locator('.data-table tfoot td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(footer === 'rgba(0, 0, 0, 0)' || footer === 'transparent').toBe(true);
    await expect(page.locator('.new-button')).toBeVisible();
    await expect(page.locator('.new-button-caret')).toBeVisible();
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Meetings hub renders a calendar and creates an offline meeting note', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Meetings', exact: true }).click();
    await expect(page.locator('.meetings-view')).toBeVisible();
    await expect(page.locator('.meetings-calendar')).toBeVisible();
    await expect(page.locator('.meetings-days button')).toHaveCount(42);
    await page.getByRole('button', { name: 'New event' }).click();
    await expect(page.locator('.calendar-composer-dialog')).toBeVisible();
    await page.getByLabel('Event title').fill('Sprint Planning Meeting');
    await page.locator('.cal-pill-save').click();
    await expect(page.locator('.calendar-composer-dialog')).toHaveCount(0);
    await expect(page.locator('.meetings-agenda')).toContainText('Sprint Planning Meeting');
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('responsive: no root horizontal overflow at 1440, 1024 and 720 widths', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    for (const width of [1440, 1024, 720, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(1);
    }
  } finally { await app?.close(); removeTestDir(dataDir); }
});


test('Arabic RTL mirrors the shell and keeps the layout overflow-free', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    const direction = page.getByRole('combobox', { name: 'Interface direction' });
    await expect(direction).toBeVisible();
    await selectOption(direction, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const sidebarBox = await page.locator('.sidebar').boundingBox();
    const mainBox = await page.locator('.main-pane').boundingBox();
    expect(sidebarBox && mainBox && sidebarBox.x > mainBox.x).toBe(true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await selectOption(direction, 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    const ltrSidebar = await page.locator('.sidebar').boundingBox();
    const ltrMain = await page.locator('.main-pane').boundingBox();
    expect(ltrSidebar && ltrMain && ltrSidebar.x < ltrMain.x).toBe(true);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('collapsed sidebar peek: Inbox and New page buttons stay clickable and unclipped', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-e2e-peek-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('[aria-label="Hide sidebar"]').click();
    await expect(page.locator('.sidebar')).toHaveClass(/is-collapsed/);
    // Explicitly open the peek: the collapsed trigger is logo-only now, so the
    // test must hover the peek edge instead of relying on stale pointer position.
    await page.locator('.sidebar-peek-edge').hover();
    // The collapsed aside keeps width 0 (content is fixed-position while
    // peeking), so assert the peek class rather than the aside's box.
    await expect(page.locator('.sidebar.is-peeking')).toHaveCount(1);
    const inbox = page.getByRole('button', { name: 'Inbox' });
    const create = page.getByRole('button', { name: 'New page' }).first();
    for (const button of [inbox, create]) {
      await expect(button).toBeVisible();
      const box = await button.boundingBox();
      expect(box && box.width > 0 && box.x >= 0 && box.y >= 0).toBe(true);
    }
    await inbox.click();
    const popover = page.locator('.inbox-popover');
    await expect(popover).toBeVisible();
    const box = await popover.boundingBox();
    expect(box && box.x >= 0 && box.y >= 0 && box.width > 100 && box.height > 50).toBe(true);
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();
    const before = await page.locator('.tree-page-link').count();
    await create.click();
    await page.waitForTimeout(500);
    expect(await page.locator('.tree-page-link').count()).toBeGreaterThan(before);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Library is a protected core view with Home, Graph and Meetings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-e2e-library-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const nav = page.locator('.sidebar-nav');
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    await nav.getByRole('button', { name: 'Library', exact: true }).click();
    await page.waitForTimeout(500);
    await expect(page.locator('.library-view[aria-label="Library"]')).toBeVisible();
    // Core views are not page records, so no page menu can trash them.
    const pageTitles = await page.evaluate(async () => (await window.alDafter.pages.list(true)).map((p) => p.title));
    for (const label of ['Home', 'Graph', 'Library', 'Meetings']) {
      expect(pageTitles).not.toContain(label);
    }
    expect(await page.getByRole('button', { name: /Move to Trash|Delete page/i })).toHaveCount(0);
    // Responsive: all four views stay visible in one row at a narrow desktop width.
    await page.setViewportSize({ width: 1024, height: 800 });
    const boxes = await nav.locator('button').evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
    expect(boxes).toHaveLength(4);
    for (const box of boxes) expect(box.x >= 0 && box.width > 0).toBe(true);
  } finally { await app?.close(); removeTestDir(dataDir); }
});
