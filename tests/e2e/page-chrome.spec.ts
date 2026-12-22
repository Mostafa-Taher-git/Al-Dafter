import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, openFirstPage } from './helpers.js';

// Batch 5 — page chrome parity. Evidence: notion.com/help/customize-and-style-your-content
// + comments-mentions help (TEXT, captured 2026-12-03 under .parity/site/help-customize,
// .parity/site/help-comments):
//   ••• → Appearance & layout includes "Page discussions" on/off; Customize page has
//   "Show backlinks" on/off; ctrl+shift+M adds a comment to the selection.

function removeTestDir(dataDir: string): void {
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}

async function openAppearance(page: import('@playwright/test').Page): Promise<void> {
  await page.getByRole('button', { name: 'More page actions', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
}

test('Appearance & layout toggles page discussions and show-backlinks, persisted', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched.page ? launched : launched;
    const ids = await page.evaluate(async () => {
      const target = await window.alDafter.pages.create({ title: 'Chrome target', icon: '🧭' });
      const source = await window.alDafter.pages.create({ title: 'Chrome source', icon: '🔗' });
      await window.alDafter.blocks.insert(source.page.id, [
        { kind: 'paragraph', content: `<p><a href="#page=${target.page.id}" data-page-id="${target.page.id}">Chrome target</a></p>` },
      ]);
      await window.alDafter.comments.add(target.page.id, 'Thread for chrome QA');
      return { target: target.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Chrome target' }).locator('.tree-page-link').click();
    await expect(page.getByRole('button', { name: '1 backlink', exact: true })).toBeVisible();
    await expect(page.locator('.page-comments')).toBeVisible();

    // Page discussions off → comments section gone; backlinks off → chip gone
    await openAppearance(page);
    const appearance = page.getByRole('dialog', { name: 'Appearance and layout' });
    await appearance.getByRole('switch', { name: 'Page discussions' }).click();
    await appearance.getByRole('switch', { name: 'Show backlinks' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-comments')).toHaveCount(0);
    await expect(page.locator('.backlinks-wrap')).toHaveCount(0);

    // Persisted across reload (page fields, TEXT: per-page settings)
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Chrome target' }).locator('.tree-page-link').click();
    await expect(page.locator('.page-comments')).toHaveCount(0);
    await expect(page.locator('.backlinks-wrap')).toHaveCount(0);

    // Toggle back on → both return
    await openAppearance(page);
    const appearance2 = page.getByRole('dialog', { name: 'Appearance and layout' });
    await appearance2.getByRole('switch', { name: 'Page discussions' }).click();
    await appearance2.getByRole('switch', { name: 'Show backlinks' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-comments')).toBeVisible();
    await expect(page.getByRole('button', { name: '1 backlink', exact: true })).toBeVisible();
    expect(ids.target).toBeTruthy();
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});

test('topbar Comments always opens the composer, even with discussions off or an embedded database', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.evaluate(async () => {
      const plain = await window.alDafter.pages.create({ title: 'No discussions page' });
      await window.alDafter.pages.update(plain.page.id, { pageDiscussions: false });
      const hosted = await window.alDafter.pages.create({ title: 'Database host page' });
      await window.alDafter.databases.create({
        name: 'Hosted database',
        pageId: hosted.page.id,
        viewType: 'table',
        columns: [{ id: 'title', name: 'Name', type: 'text' }],
      });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    await page.locator('.page-tree-row').filter({ hasText: 'No discussions page' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('No discussions page');
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Discussions' })).toContainText("You're all caught up");
    await page.getByRole('dialog', { name: 'Discussions' }).getByRole('button', { name: 'See all', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Discussions' })).toBeVisible();
    await page.getByRole('button', { name: 'Close panel', exact: true }).click();

    await page.locator('.page-tree-row').filter({ hasText: 'Database host page' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Database host page');
    await expect(page.locator('.database-view')).toBeVisible();
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Discussions' })).toBeVisible();
    await page.keyboard.press('Escape');
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});

test('ctrl+shift+M focuses the page comment composer (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.press('Control+Shift+M');
    await expect(page.locator('.page-comments-composer textarea')).toBeFocused();

    // Hidden discussions → shortcut is inert (composer absent)
    await openAppearance(page);
    await page.getByRole('dialog', { name: 'Appearance and layout' })
      .getByRole('switch', { name: 'Page discussions' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-comments')).toHaveCount(0);
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.press('Control+Shift+M');
    await expect(page.locator('.page-comments')).toHaveCount(0);
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});

test('comment ••• menu opens, composer closes even with existing comments, and dismissed empty composer never reappears across page switches', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-comments-fix-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.evaluate(async () => {
      const a = await window.alDafter.pages.create({ title: 'Comments Page A', icon: '' });
      await window.alDafter.pages.create({ title: 'Comments Page B', icon: '' });
      await window.alDafter.comments.add(a.page.id, 'Existing comment thread');
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // 1) Page A already has a comment: thread is visible, composer starts closed, and ••• opens Edit/Resolve/Delete.
    await page.locator('.page-tree-row').filter({ hasText: 'Comments Page A' }).locator('.tree-page-link').click();
    const thread = page.locator('.page-comment').filter({ hasText: 'Existing comment thread' }).first();
    await expect(thread).toBeVisible();
    await expect(page.locator('.page-comments-composer')).toHaveCount(0);

    await thread.hover();
    await thread.getByRole('button', { name: 'Comment actions', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Comment actions' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Edit' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Resolve' })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // 2) Topbar Comments icon ALWAYS opens the Discussions popover, Resolve clears the badge & shows "You're all caught up",
    //    and "See all" opens the right-hand Discussions sidebar with Type/Status filters and Reopen/Resolve!
    await page.getByRole('button', { name: 'Comments, 1', exact: true }).click();
    const popA = page.getByRole('dialog', { name: 'Discussions' });
    await expect(popA).toContainText('Existing comment thread');
    await popA.getByRole('button', { name: 'See all', exact: true }).click();
    const panel = page.getByRole('complementary', { name: 'Discussions' });
    await expect(panel).toBeVisible();
    const card = panel.locator('.discussion-card').filter({ hasText: 'Existing comment thread' }).first();
    await card.hover();
    await card.getByRole('button', { name: 'Resolve discussion', exact: true }).click();

    // Resolving immediately clears the blue badge on the topbar Comments icon!
    await expect(page.getByRole('button', { name: 'Comments', exact: true })).toBeVisible();
    await expect(page.locator('.comments-count')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Close panel', exact: true }).click();
    await expect(panel).toHaveCount(0);

    // Clicking the Comments icon again now shows the empty caught-up Discussions popover with See all.
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Discussions' })).toContainText("You're all caught up");
    await page.keyboard.press('Escape');

    // 3) Inline Add comment on Page A exposes a close (×) button that hides the composer while keeping the thread.
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add comment', exact: true }).click();
    const composerA = page.locator('.page-comments-composer');
    await expect(composerA).toBeVisible();
    await composerA.getByRole('button', { name: 'Close comment composer' }).click();
    await expect(page.locator('.page-comments-composer')).toHaveCount(0);
    await expect(thread).toBeVisible();

    // 4) Page B has 0 comments: open inline Add comment, dismiss with ×, switch to A and back to B -> stays dismissed!
    await page.locator('.page-tree-row').filter({ hasText: 'Comments Page B' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Comments Page B');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add comment', exact: true }).click();
    await expect(page.locator('.page-comments-composer')).toBeVisible();
    await page.locator('.page-comments-composer').getByRole('button', { name: 'Dismiss empty comment' }).click();
    await expect(page.locator('.page-comments')).toHaveCount(0);

    await page.locator('.page-tree-row').filter({ hasText: 'Comments Page A' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Comments Page A');
    await page.locator('.page-tree-row').filter({ hasText: 'Comments Page B' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Comments Page B');
    await page.waitForTimeout(300);
    await expect(page.locator('.page-comments')).toHaveCount(0);
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});
