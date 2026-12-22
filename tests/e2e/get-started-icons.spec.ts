import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

const LABELS = ['Database', 'Meeting notes', 'Project plan', 'Weekly review', 'Import', 'Whiteboard', 'Form'];

test('get-started shows seven circular icons with tooltips and windows overflow at narrow widths', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-m-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'New page' }).first().click();
    const bar = page.locator('.get-started');
    await expect(bar).toBeVisible();
    for (const label of LABELS) {
      await expect(bar.getByRole('button', { name: label, exact: true })).toBeVisible();
    }
    await expect(bar.getByRole('button', { name: 'More get started options', exact: true })).toHaveCount(0);
    await expect(bar.getByText('Templates')).toHaveCount(0);
    // Circular geometry.
    const circle = await bar.getByRole('button', { name: 'Database', exact: true }).evaluate((element) => {
      const style = getComputedStyle(element);
      return { radius: style.borderRadius, width: element.getBoundingClientRect().width };
    });
    expect(circle.radius).toBe('50%');
    expect(circle.width).toBeGreaterThanOrEqual(30);
    // Hover tooltip.
    await bar.getByRole('button', { name: 'Database', exact: true }).hover();
    await expect(page.locator('.notion-tooltip')).toContainText('Database');

    // Narrow viewport: the overflow circle appears and every item stays reachable.
    await page.setViewportSize({ width: 320, height: 720 });
    const overflow = bar.getByRole('button', { name: 'More get started options', exact: true });
    await expect(overflow).toBeVisible();
    const inlineLabels = (await bar.locator('.get-started-circle').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label') ?? '')))
      .filter((label) => label && label !== 'More get started options');
    expect(inlineLabels.length).toBeLessThan(7);
    await overflow.click();
    const menu = page.getByRole('menu', { name: 'More get started options' });
    await expect(menu).toBeVisible();
    const overflowLabels = await menu.getByRole('menuitem').evaluateAll((items) => items.map((item) => item.textContent?.trim() ?? ''));
    const reachable = new Set([...inlineLabels, ...overflowLabels]);
    for (const label of LABELS) expect(reachable.has(label), `${label} reachable`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile blank page: one placeholder without "/", get-started on-screen and mobile-created overflow', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-m-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);

    const placeholderState = async (): Promise<{ after: string; before: string }> => page.evaluate(() => {
      const content = document.querySelector('.bn-block-content')!;
      return { after: getComputedStyle(content, '::after').content, before: getComputedStyle(content, '::before').content };
    });
    const insideViewport = async (): Promise<boolean> => {
      const rect = await page.locator('.get-started').boundingBox();
      const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
      return Boolean(rect) && rect!.x >= 0 && rect!.x + rect!.width <= viewport.width && rect!.y >= 0 && rect!.y + rect!.height <= viewport.height;
    };

    // Fresh blank page created at 390 through the real sidebar drawer.
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator('.sidebar-header-button[aria-label="New page"]').click();
    await expect(page.locator('.sidebar.is-mobile-open')).toHaveCount(0);
    await expect(page.locator('.get-started')).toBeVisible();
    let state = await placeholderState();
    expect(state.after).toContain('Enter text…');
    expect(state.after).not.toContain('/');
    expect(state.before === 'none' || state.before === 'normal' || state.before === '""').toBe(true);
    expect(await insideViewport()).toBe(true);

    // Reloaded blank page keeps the bar inside the viewport (re-open from sidebar under strict Home landing).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator('.tree-page-link').filter({ hasText: 'Untitled' }).first().click();
    await expect(page.locator('.get-started')).toBeVisible();
    expect(await insideViewport()).toBe(true);
    state = await placeholderState();
    expect(state.after).not.toContain('/');

    // Mobile-created page resized to 320: overflow popover, all items reachable.
    await page.setViewportSize({ width: 320, height: 720 });
    const bar = page.locator('.get-started');
    const overflow = bar.getByRole('button', { name: 'More get started options', exact: true });
    await expect(overflow).toBeVisible();
    await overflow.click();
    await expect(page.getByRole('menu', { name: 'More get started options' })).toBeVisible();
    await page.keyboard.press('Escape');

    // Desktop-created editor resized down to 390 must re-render the mobile placeholder.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(250);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    state = await placeholderState();
    expect(state.after).toContain('Enter text…');
    expect(state.after).not.toContain('/');
    expect(await insideViewport()).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('desktop narrow/short viewports and 150% zoom keep popovers, get-started, dialogs, and sidebar inside viewport with zero OTS warnings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-desktop-matrix-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const consoleWarnings: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'warning' || msg.type() === 'error') consoleWarnings.push(msg.text());
    });
    await page.waitForSelector('.app-shell');

    // Fresh blank page at 480x800 and 640x480: get-started stays on-screen, cover/icon popovers fit viewport.
    await page.getByRole('button', { name: 'New page' }).first().click();
    for (const vp of [{ width: 480, height: 800 }, { width: 640, height: 480 }]) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      const gsBox = await page.locator('.get-started').boundingBox();
      expect(gsBox, `get-started visible at ${vp.width}x${vp.height}`).toBeTruthy();
      expect(gsBox!.y + gsBox!.height).toBeLessThanOrEqual(vp.height + 1);

      await page.getByRole('button', { name: 'Add cover' }).first().click({ force: true });
      const coverMenu = page.locator('.cover-menu');
      await expect(coverMenu).toBeVisible({ timeout: 5000 });
      const coverBox = await coverMenu.boundingBox();
      expect(coverBox).toBeTruthy();
      expect(coverBox!.y + coverBox!.height).toBeLessThanOrEqual(vp.height + 1);
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Add icon' }).first().click({ force: true });
      const iconPicker = page.locator('.icon-picker');
      await expect(iconPicker).toBeVisible({ timeout: 5000 });
      const iconBox = await iconPicker.boundingBox();
      expect(iconBox).toBeTruthy();
      expect(iconBox!.y + iconBox!.height).toBeLessThanOrEqual(vp.height + 1);
      await page.keyboard.press('Escape');
    }

    // 1280x720 at 150% zoom: Search and New Tab dialogs fit cleanly inside the zoomed viewport.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.alDafter.zoom?.set?.(1.5));
    await page.waitForTimeout(200);
    const zoomedHeight = await page.evaluate(() => window.innerHeight);

    await page.keyboard.press('Control+k');
    const searchDialog = page.locator('.search-dialog');
    await expect(searchDialog).toBeVisible({ timeout: 5000 });
    const searchRect = await searchDialog.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    });
    expect(searchRect.bottom).toBeLessThanOrEqual(zoomedHeight + 1);
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+t');
    const newTabDialog = page.locator('.new-tab-dialog');
    await expect(newTabDialog).toBeVisible({ timeout: 5000 });
    const newTabRect = await newTabDialog.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    });
    expect(newTabRect.bottom).toBeLessThanOrEqual(zoomedHeight + 1);
    await page.keyboard.press('Escape');

    await page.evaluate(() => window.alDafter.zoom?.reset?.());
    expect(consoleWarnings.filter((w) => /OTS|NotoColorEmoji/i.test(w))).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

