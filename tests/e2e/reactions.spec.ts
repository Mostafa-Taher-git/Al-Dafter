import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, openFirstPage, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter E — Emoji reactions (help/comments-mentions-and-reminders#reactions):
// comment reactions (hover → 🙂 → emoji) and inline reactions (select text → 🙂 → emoji).

async function selectLine(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('.bn-inline-content');
    if (!editor) throw new Error('no editor');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

test('toggles emoji reactions on a comment and persists them', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openFirstPage(page);
    await page.locator('.editor-title').press('Enter');
    await page.getByRole('button', { name: 'Add comment', exact: true }).click();
    await page.getByLabel('Add a comment', { exact: true }).fill('Nice work');
    await page.getByRole('button', { name: 'Send comment', exact: true }).click();
    const root = page.locator('.page-comment:not(.is-reply)').filter({ hasText: 'Nice work' }).first();
    await expect(root).toBeVisible();

    await root.hover();
    await root.getByRole('button', { name: 'Add reaction' }).click();
    await page.getByRole('menu', { name: 'Add comment reaction' }).getByRole('menuitem', { name: 'React with 👍' }).click();
    const chip = root.getByRole('button', { name: 'Reaction 👍, 1 reaction' });
    await expect(chip).toBeVisible();

    // Toggle off removes the chip…
    await chip.click();
    await expect(root.getByRole('button', { name: /Reaction 👍/ })).toHaveCount(0);

    // …and re-adding persists across a reload.
    await root.hover();
    await root.getByRole('button', { name: 'Add reaction' }).click();
    await page.getByRole('menu', { name: 'Add comment reaction' }).getByRole('menuitem', { name: 'React with 👍' }).click();
    await expect(root.getByRole('button', { name: 'Reaction 👍, 1 reaction' })).toBeVisible();

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openFirstPage(page);
    const after = page.locator('.page-comment:not(.is-reply)').filter({ hasText: 'Nice work' }).first();
    await expect(after.getByRole('button', { name: 'Reaction 👍, 1 reaction' })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

