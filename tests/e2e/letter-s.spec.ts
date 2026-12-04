import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter S — Synced blocks UI flow (convert → Copy reference →
// edit the original → every instance updates). Statuses for the other 34
// S features are in AZ_AUDIT Letter S.

test('synced blocks copy a reference and propagate edits to instances', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Sync test' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Sync test' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Sync test');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor[contenteditable="true"]');
    await page.locator('.block-editor[contenteditable="true"]').press('Enter');
    await expect(page.locator('.block-editor')).toHaveCount(2);

    // Convert block 2 into a synced block via the slash menu.
    const original = page.locator('.block-editor[contenteditable="true"]').nth(1);
    await original.fill('/synced');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Synced block', exact: true }).click();
    await expect(page.locator('.page-block.block-syncedBlock')).toHaveCount(1);
    await page.keyboard.type('Original synced text');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sync test');
      if (!current) return '';
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.find((block) => block.kind === 'syncedBlock')?.content ?? '';
    })).toContain('Original synced text');

    // Copy a reference from the original (block menu).
    await page.locator('.block-editor[contenteditable="true"]').nth(1).press('Control+/');
    const blockMenu = page.locator('.block-menu').last();
    await expect(blockMenu).toBeVisible();
    await blockMenu.getByRole('menuitem', { name: 'Copy reference', exact: true }).click();
    await expect(page.locator('.page-block.block-syncedBlock')).toHaveCount(2);

    // Edit the original — the vault must propagate to the instance.
    // (Use click + select-all + type: fill()'s clear-then-set can persist an
    // intermediate empty save against a stale block revision.)
    const originalEditor = page.locator('.block-editor[contenteditable="true"]').nth(1);
    await originalEditor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Updated original text');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sync test');
      if (!current) return [];
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.filter((block) => block.kind === 'syncedBlock').map((block) => block.content);
    })).toEqual(['Updated original text', 'Updated original text']);

    // Both instances render the updated text after a reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'Sync test' }).click();
    await expect(page.locator('.page-block.block-syncedBlock')).toHaveCount(2);
    await expect(page.locator('.page-block.block-syncedBlock').nth(0)).toContainText('Updated original text');
    await expect(page.locator('.page-block.block-syncedBlock').nth(1)).toContainText('Updated original text');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
