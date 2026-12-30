import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { launch, removeTestDir } from './helpers';

test('Settings -> Home customizes Recently visited, Favorites, Quick notes archive, and My tasks sources', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v027-home-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.waitForSelector('.app-shell');

    // Seed pages (with a checklist) and a task database.
    const seeded = await page.evaluate(async () => {
      const checklistPage = await window.alDafter.pages.create({ title: 'Checklist Hub', icon: '✅' });
      await window.alDafter.blocks.insert(checklistPage.page.id, [
        { kind: 'checklist', content: 'Review architecture doc', checked: false },
        { kind: 'checklist', content: 'Already finished item', checked: true },
      ]);
      const archiveTarget = await window.alDafter.pages.create({ title: 'Daily Scratch Archive', icon: '🗂️' });
      await window.alDafter.pages.update(checklistPage.page.id, { favorite: true });
      await window.alDafter.pages.update(archiveTarget.page.id, { favorite: true });
      const db = await window.alDafter.databases.create({
        name: 'Sprint Tracker',
        icon: '📋',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        ],
        rows: [
          { title: 'Ship v0.27 release', status: 'In progress' },
          { title: 'Old shipped task', status: 'Done' },
        ],
      });
      return { checklistPageId: checklistPage.page.id, archiveTargetId: archiveTarget.page.id, dbId: db.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // Navigate to Home.
    await page.locator('.sidebar-nav').getByRole('button', { name: 'Home' }).click();
    await expect(page.locator('.home-view-live')).toBeVisible();

    // Default "All tasks" includes both database task AND page checklist task (open only).
    const tasksWidget = page.locator('[data-home-widget="tasks"]');
    await expect(tasksWidget).toContainText('Ship v0.27 release');
    await expect(tasksWidget).toContainText('Review architecture doc');
    await expect(tasksWidget).not.toContainText('Already finished item');

    // Open Home settings directly from Customize popover -> Home settings…
    await page.locator('.home-quick-actions').getByRole('button', { name: /Customize/ }).click();
    await page.locator('.home-customize-panel').getByRole('button', { name: /Home settings/ }).click();
    await expect(page.locator('.settings-modal')).toBeVisible();
    await expect(page.locator('#settings-dialog-title')).toHaveText('Home');

    // Switch Recently visited display to List and Favorites display to Compact.
    const recentSection = page.locator('[data-home-settings-section="recent"]');
    await recentSection.getByRole('combobox', { name: 'Recently visited display style' }).click();
    await page.getByRole('option', { name: 'List', exact: true }).click();

    const favSection = page.locator('[data-home-settings-section="favorites"]');
    await favSection.getByRole('combobox', { name: 'Favorites display style' }).click();
    await page.getByRole('option', { name: 'Compact', exact: true }).click();

    // Configure Quick notes destination to Specific page ("Daily Scratch Archive").
    const qnSection = page.locator('[data-home-settings-section="quickNote"]');
    await qnSection.getByRole('combobox', { name: 'Quick notes auto-archive after' }).click();
    await page.getByRole('option', { name: '24 hours', exact: true }).click();
    await qnSection.getByRole('combobox', { name: 'Quick notes archive destination' }).click();
    await page.getByRole('option', { name: 'Specific page', exact: true }).click();
    await qnSection.getByRole('button', { name: 'Quick notes target page' }).click();
    await page.locator('.ws-page-picker-popover').getByRole('menuitem', { name: /Daily Scratch Archive/ }).click();

    // Configure My tasks: Page checklists only + Grouped by source + Show completed ON + Max 20 tasks.
    const tasksSection = page.locator('[data-home-settings-section="tasks"]');
    await tasksSection.getByRole('combobox', { name: 'My tasks source' }).click();
    await page.getByRole('option', { name: 'Page checklists only', exact: true }).click();
    await tasksSection.getByRole('combobox', { name: 'My tasks display style' }).click();
    await page.getByRole('option', { name: 'Grouped by source', exact: true }).click();
    await tasksSection.getByRole('switch', { name: 'Show completed tasks on Home' }).click();
    await tasksSection.getByRole('combobox', { name: 'My tasks max items' }).click();
    await page.getByRole('option', { name: '20 tasks', exact: true }).click();

    // Close Settings and verify live Home reflection.
    await page.getByRole('button', { name: 'Close settings' }).click();
    await expect(page.locator('[data-home-widget="recent"] .home-pages-list')).toBeVisible();
    await expect(page.locator('[data-home-widget="favorites"] .home-pages-compact')).toBeVisible();
    await expect(tasksWidget.locator('.home-task-groups')).toBeVisible();
    await expect(tasksWidget).toContainText('Review architecture doc');
    await expect(tasksWidget).toContainText('Already finished item');
    await expect(tasksWidget).not.toContainText('Ship v0.27 release');

    // Checking a page checklist task on Home persists to SQLite.
    await tasksWidget.getByRole('button', { name: 'Complete Review architecture doc' }).click();
    await expect.poll(() => page.evaluate(async (pageId) => {
      const blocks = await window.alDafter.blocks.listByKind('checklist', { pageId });
      return blocks.find((b) => b.content.includes('Review architecture doc'))?.checked === true;
    }, seeded.checklistPageId)).toBe(true);

    // Quick notes: type a note and archive it to "Daily Scratch Archive".
    const qnInput = page.getByRole('textbox', { name: 'Home quick notes' });
    await qnInput.fill('- [ ] Pack charger\nCall designer at 4pm');
    await expect(page.locator('.home-quick-note-meta')).toContainText('Auto-archives after 24h');
    await page.locator('.home-quick-note-archive-btn').click();
    await expect(qnInput).toHaveValue('', { timeout: 10000 });

    const archivedBlocks = await page.evaluate(async (targetId) => {
      const detail = await window.alDafter.pages.get(targetId);
      return detail.blocks.map((b) => ({ kind: b.kind, content: b.content }));
    }, seeded.archiveTargetId);
    expect(archivedBlocks.some((b) => b.kind === 'checklist' && b.content.includes('Pack charger'))).toBe(true);
    expect(archivedBlocks.some((b) => b.kind === 'paragraph' && b.content.includes('Call designer at 4pm'))).toBe(true);

    // Verify all settings survive reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-nav').getByRole('button', { name: 'Home' }).click();
    await expect(page.locator('[data-home-widget="recent"] .home-pages-list')).toBeVisible();
    await expect(page.locator('[data-home-widget="favorites"] .home-pages-compact')).toBeVisible();
    await expect(page.locator('[data-home-widget="tasks"] .home-task-groups')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Editor link toolbar uses Open in browser (never Open in new tab) and direct link click opens external URL', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v027-links-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.waitForSelector('.app-shell');

    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Links Verification' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'paragraph', content: '<a href="https://example.org/docs">Example Docs</a>' },
      ]);
      return created.page.id;
    });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, pageId);
    await expect(page.locator('.editor-title')).toHaveValue('Links Verification', { timeout: 10000 });

    const link = page.locator('.bn-editor a[href="https://example.org/docs"]').first();
    await expect(link).toBeVisible();

    // Hovering opens BlockNote's link toolbar with "Open in browser" and zero "Open in new tab".
    await link.hover();
    const linkToolbar = page.locator('.bn-link-toolbar');
    await expect(linkToolbar).toBeVisible({ timeout: 5000 });
    await expect(linkToolbar.getByRole('button', { name: 'Open in browser' })).toBeVisible();
    await expect(linkToolbar.getByRole('button', { name: 'Open in new tab' })).toHaveCount(0);

    // Intercept window.alDafter.openExternal in renderer or verify shell.openExternal via main stub.
    const openedUrls: string[] = [];
    await app.evaluate(({ shell }) => {
      (globalThis as Record<string, unknown>).__v027OpenedUrls = [] as string[];
      shell.openExternal = async (url: string) => {
        ((globalThis as Record<string, unknown>).__v027OpenedUrls as string[]).push(url);
      };
    });

    // Click "Open in browser" in the toolbar.
    await linkToolbar.getByRole('button', { name: 'Open in browser' }).click();
    await expect.poll(async () => app!.evaluate(() => ((globalThis as Record<string, unknown>).__v027OpenedUrls as string[]).length)).toBe(1);

    // Direct left-click on the link inside the editor also opens in browser.
    await link.click();
    await expect.poll(async () => app!.evaluate(() => ((globalThis as Record<string, unknown>).__v027OpenedUrls as string[]).length)).toBe(2);
    const urls = await app.evaluate(() => (globalThis as Record<string, unknown>).__v027OpenedUrls as string[]);
    openedUrls.push(...urls);
    expect(openedUrls).toEqual(['https://example.org/docs', 'https://example.org/docs']);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
