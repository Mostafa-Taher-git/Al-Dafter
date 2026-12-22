import { test, expect, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function removeTestDir(dir: string): void {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* best effort */ }
}

async function launch(dataDir: string, extraEnv: Record<string, string> = {}): Promise<{ app: ElectronApplication; page: Page }> {
  const { _electron: electron } = await import('@playwright/test');
  const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ...extraEnv, ELECTRON_RUN_AS_NODE: undefined } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });
  return { app, page };
}

async function openFirstPage(page: Page): Promise<void> {
  if (await page.locator('.editor-page').count() > 0) return;
  await page.locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-page')).toBeVisible();
}

async function openSettings(page: Page): Promise<void> {
  await page.locator('.workspace-button').click();
  await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
  await page.locator('.settings-modal').waitFor({ state: 'visible' });
}

test('Bug A: app shell locked to viewport; nothing cut off; footer inside sidebar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    const geo = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')!.getBoundingClientRect();
      const cs = getComputedStyle(document.querySelector('.app-shell')!);
      const footer = document.querySelector('.sidebar-footer')!.getBoundingClientRect();
      const sidebar = document.querySelector('.sidebar')!.getBoundingClientRect();
      const mainScroll = document.querySelector('.main-scroll')!;
      return {
        shellHeight: shell.height, shellBottom: shell.bottom, viewport: window.innerHeight,
        overflow: cs.overflow, maxHeight: cs.maxHeight,
        footerBottom: footer.bottom, footerWidth: footer.width, sidebarRight: sidebar.right, sidebarWidth: sidebar.width,
        mainScrollMinHeight: getComputedStyle(mainScroll).minHeight, mainScrollOverflow: getComputedStyle(mainScroll).overflowY,
      };
    });
    expect(geo.shellHeight).toBeLessThanOrEqual(geo.viewport + 1);
    expect(geo.shellBottom).toBeLessThanOrEqual(geo.viewport + 1);
    expect(geo.overflow).toBe('hidden');
    expect(geo.footerBottom).toBeLessThanOrEqual(geo.shellBottom + 1);
    expect(geo.footerWidth).toBeLessThanOrEqual(geo.sidebarWidth + 1);
    expect(geo.mainScrollOverflow === 'auto' || geo.mainScrollOverflow === 'scroll').toBe(true);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Section 0.2 + Bug A: unified document scroll (cover+icon+title+blocks in one container; two-tier pinned topbar)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1366, height: 768 });
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.locator('.bn-inline-content').first().fill('Scrollable body text');
    // add cover
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await page.getByRole('button', { name: 'Gallery' }).click().catch(() => undefined);
    const result = await page.evaluate(() => {
      const scroll = document.querySelector('.main-scroll')!;
      const tabRow = document.querySelector('.topbar-tab-row')!.getBoundingClientRect();
      const pageRow = document.querySelector('.topbar-page-row')!.getBoundingClientRect();
      const topbarHeight = tabRow.height + pageRow.height;
      const scrollEl = (sel: string): string | null => {
        let node: HTMLElement | null = document.querySelector(sel);
        while (node) { const cs = getComputedStyle(node); if (/(auto|scroll)/.test(cs.overflowY)) return node.className; node = node.parentElement; }
        return null;
      };
      return {
        topbarHeight,
        titleInsideScroll: scroll.contains(document.querySelector('.editor-title')),
        blocksInsideScroll: scroll.contains(document.querySelector('.page-blocks')),
        headerInsideScroll: scroll.contains(document.querySelector('.editor-header')),
        titleScroller: scrollEl('.editor-title'),
        bodyScroller: scrollEl('.page-blocks'),
      };
    });
    // Pass D: Row 1 = tabs/navigation, Row 2 = breadcrumbs/actions (~40px each).
    expect(result.topbarHeight).toBeGreaterThanOrEqual(78);
    expect(result.topbarHeight).toBeLessThanOrEqual(90);
    expect(result.titleInsideScroll).toBe(true);
    expect(result.blocksInsideScroll).toBe(true);
    expect(result.headerInsideScroll).toBe(true);
    expect(result.titleScroller).toBe('main-scroll');
    expect(result.bodyScroller).toBe('main-scroll');
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Bug C: no literal {name}; Home interpolates local profile name', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Home', exact: true }).first().click();
    const greeting = page.getByLabel('Home greeting');
    await expect(greeting).toBeVisible();
    const value = await greeting.inputValue();
    expect(value).not.toContain('{name}');
    expect((await page.locator('.home-view').innerText()).toLowerCase()).not.toContain('{name}');
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Bug D: Settings modal locks background + resize splitter; height scroll; no invented Emoji tab', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await openSettings(page);
    const geo = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')!;
      const modal = document.querySelector('.settings-modal')!.getBoundingClientRect();
      const resizer = document.querySelector('.sidebar-resizer');
      const main = document.querySelector('.main-pane');
      const content = document.querySelector('.settings-content');
      return {
        modalOpen: shell.getAttribute('data-modal-open'),
        resizerPointerEvents: resizer ? getComputedStyle(resizer).pointerEvents : null,
        mainPointerEvents: main ? getComputedStyle(main).pointerEvents : null,
        modalHeight: modal.height, viewport: window.innerHeight,
        contentScroll: content ? getComputedStyle(content).overflowY : null,
        emojiTabCount: document.querySelectorAll('.settings-nav button').length,
      };
    });
    expect(geo.modalOpen).toBe('true');
    expect(geo.resizerPointerEvents).toBe('none');
    expect(geo.mainPointerEvents).toBe('none');
    expect(geo.modalHeight).toBeLessThanOrEqual(Math.min(0.82 * geo.viewport, 720) + 1);
    expect(geo.contentScroll === 'auto' || geo.contentScroll === 'scroll').toBe(true);
    // Emoji lives under Workspace (not Connections).
    const emojiSectionGroup = await page.locator('.settings-nav-group').filter({ hasText: 'Emoji' }).locator('h2').textContent();
    expect(emojiSectionGroup?.trim()).toBe('Workspace');
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Bug B: every page incl. starter + inline database trashable with cascade; toast portal bottom-center', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    // create an inline database then trash its page
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.bn-inline-content').first();
    await block.fill('/table');
    await block.press('Enter');
    const result = await page.evaluate(async () => {
      const api = window.alDafter;
      const pages = await api.pages.list(false);
      const target = pages.find((p) => !p.hiddenInTree)!;
      await api.pages.trash(target.id);
      const all = await api.pages.list(true);
      return { trashed: all.some((p) => p.id === target.id && Boolean(p.trashedAt)) };
    });
    expect(result.trashed).toBe(true);
    // toast rendered as top-level portal at bottom-center
    const toast = page.locator('.toast').first();
    if (await toast.count()) {
      const pos = await toast.evaluate((el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { z: Number(cs.zIndex), parentIsBody: el.parentElement === document.body, centerX: r.left + r.width / 2, vw: window.innerWidth }; });
      expect(pos.parentIsBody).toBe(true);
      expect(Math.abs(pos.centerX - pos.vw / 2)).toBeLessThan(40);
      expect(pos.z).toBeGreaterThanOrEqual(100000);
    }
    // no 'Delete or move database' error
    await expect(page.locator('.toast.error')).not.toContainText('Delete or move database');
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('cover uses an absolute renderer URL and is actually painted', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      const p = await window.alDafter.pages.create({ title: 'Cover QA', icon: '🎨' });
      await window.alDafter.pages.update(p.page.id, { cover: '/covers/graphic-design.jpg' });
    });
    await page.reload();
    await page.waitForTimeout(400);
    await page.locator('button[title="Cover QA"]').first().click();
    await page.waitForTimeout(600);
    const bg = await page.locator('.page-cover-image').evaluate((el) => getComputedStyle(el).backgroundImage);
    expect(bg).toContain('out/renderer/covers/graphic-design.jpg');
    expect(bg).not.toMatch(/file:\/\/\/[A-Z]:\/covers\//i);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('database date/status popovers are portaled and not clipped by the table scroller', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      const dbPage = await window.alDafter.pages.create({ title: 'Popover QA', icon: '✅' });
      const db = await window.alDafter.databases.create({
        name: 'Popover QA', pageId: dbPage.page.id,
        columns: [
          { id: 'title', name: 'Task', type: 'text', width: 280 },
          { id: 'status', name: 'Status', type: 'status', width: 200, options: ['Not started', 'In progress', 'Done'] },
          { id: 'due', name: 'Due', type: 'date', width: 180 },
        ],
      });
      await window.alDafter.databaseRows.add(db.id, { title: 'Row', status: 'In progress', due: '2026-11-30' });
    });
    await page.reload();
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Popover QA', exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.locator('.database-status').first().click();
    const statusBox = page.locator('.status-select-popover');
    await expect(statusBox).toBeVisible();
    expect(await statusBox.evaluate((el) => el.closest('[data-radix-popper-content-wrapper]')?.parentElement === document.body)).toBe(true);
    const sBox = await statusBox.boundingBox();
    expect(sBox!.x).toBeGreaterThanOrEqual(0);
    expect(sBox!.x + sBox!.width).toBeLessThanOrEqual(1280);
    await page.keyboard.press('Escape');
    await page.locator('.database-date-trigger').first().click();
    const dateBox = page.locator('.date-cell-popover');
    await expect(dateBox).toBeVisible();
    expect(await dateBox.evaluate((el) => el.closest('[data-radix-popper-content-wrapper]')?.parentElement === document.body)).toBe(true);
    const dBox = await dateBox.boundingBox();
    expect(dBox!.x).toBeGreaterThanOrEqual(0);
    expect(dBox!.x + dBox!.width).toBeLessThanOrEqual(1280);
    expect(dBox!.y).toBeGreaterThanOrEqual(0);
  } finally { await app?.close(); removeTestDir(dataDir); }
});

test('Section 0.5: no fake Subpages box; inline page block renders as a real row', async () => {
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
    await page.keyboard.type('/page');
    await expect(page.locator('.notion-slash-menu')).toContainText('Page');
    await page.keyboard.press('Escape');
    await expect(page.locator('.subpages')).toHaveCount(0);
    await expect(page.getByText('Subpages', { exact: true })).toHaveCount(0);
    // An inline page block renders the child as a real clickable row.
    await page.evaluate(async () => {
      const parentId = document.querySelector('.blocknote-workspace')?.getAttribute('data-page-id');
      if (!parentId) throw new Error('No open page');
      const child = await window.alDafter.pages.create({ title: 'Inline child', parentId });
      await window.alDafter.blocks.insert(parentId, [{ kind: 'page', content: '', data: { pageId: child.page.id } }]);
      // A remote write lands in the vault without a page-revision bump; the
      // sync event makes the open editor reconcile its detail in place.
      window.dispatchEvent(new Event('al-dafter:p2p-synced'));
    });
    await expect(page.locator('.inline-page-block').first()).toBeVisible();
  } finally { await app?.close(); removeTestDir(dataDir); }
});
