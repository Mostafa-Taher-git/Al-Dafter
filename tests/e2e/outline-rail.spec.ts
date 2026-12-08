import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// Fix 6 — Notion's floating right-edge page outline: tick bars per heading
// (width by depth), a hover popover that lists every heading, click-to-scroll,
// and auto-hide for empty pages and narrow viewports.

test('page outline rail renders heading ticks, popover and jumps to a heading', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(async () => {
      const detail = await window.alDafter.pages.create({ title: 'Outline page' });
      const filler = Array.from({ length: 40 }, (_, index) => ({ kind: 'paragraph' as const, content: `<p>Filler ${index}</p>` }));
      await window.alDafter.blocks.insert(detail.page.id, [
        { kind: 'heading1', content: '<p>Overview</p>' },
        { kind: 'paragraph', content: '<p>Intro body</p>' },
        { kind: 'heading2', content: '<p>Details</p>' },
        ...filler,
        { kind: 'heading3', content: '<p>Deep dive</p>' },
      ]);
      await window.alDafter.pages.create({ title: 'No headings page' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Outline page' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Outline page');

    const rail = page.locator('[data-testid="page-outline-rail"]');
    await expect(rail).not.toHaveClass(/is-hidden/);
    await expect(rail.locator('.page-outline-tick')).toHaveCount(3);
    await expect(rail.locator('.page-outline-tick').first()).toBeVisible();
    // Bar width encodes heading depth.
    await expect(rail.locator('.page-outline-tick.level-1')).toHaveCSS('width', '16px');
    await expect(rail.locator('.page-outline-tick.level-2')).toHaveCSS('width', '12px');
    await expect(rail.locator('.page-outline-tick.level-3')).toHaveCSS('width', '9px');

    // Hovering the ticks reveals the floating heading popover right beside the ticks (not behind the sidebar).
    await rail.locator('.page-outline-tick').first().hover();
    const popover = page.getByRole('menu', { name: 'Page headings' });
    await expect(popover).toBeVisible();
    await expect(popover.getByRole('menuitem')).toHaveCount(3);
    const ticksBox = await rail.locator('.page-outline-ticks').boundingBox();
    const popoverBox = await popover.boundingBox();
    expect(ticksBox).not.toBeNull();
    expect(popoverBox).not.toBeNull();
    expect(popoverBox!.x).toBeGreaterThan(300);
    expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(ticksBox!.x + 2);
    expect(ticksBox!.x - (popoverBox!.x + popoverBox!.width)).toBeLessThanOrEqual(24);

    // Clicking a heading scrolls to it and keeps the rail pinned in the viewport.
    await popover.getByRole('menuitem', { name: 'Deep dive' }).click();
    const deep = page.locator('.bn-block-outer[data-id]', { hasText: 'Deep dive' });
    await expect(deep).toBeInViewport();
    // The rail is sticky: its ticks stay pinned in the viewport after scrolling.
    await expect(rail.locator('.page-outline-tick').first()).toBeInViewport();

    // Auto-hides on a narrow viewport (< 960px).
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(rail).toHaveClass(/is-hidden/);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(rail).not.toHaveClass(/is-hidden/);

    // Auto-hides on a page with no headings.
    await page.locator('.page-tree-row').filter({ hasText: 'No headings page' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('No headings page');
    await expect(rail).toHaveClass(/is-hidden/);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
