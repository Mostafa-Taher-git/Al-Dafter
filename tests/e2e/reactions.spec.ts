import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter E — Emoji reactions (help/comments-mentions-and-reminders#reactions):
// comment reactions (hover → 🙂 → emoji) and inline reactions (select text → 🙂 → emoji).

async function selectLine(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('.block-editor[contenteditable="true"]');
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
    const after = page.locator('.page-comment:not(.is-reply)').filter({ hasText: 'Nice work' }).first();
    await expect(after.getByRole('button', { name: 'Reaction 👍, 1 reaction' })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('adds inline reactions from the selection menu and persists them', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('React to this line');
    await selectLine(page);

    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole('button', { name: 'Add reaction' }).click();
    await page.getByRole('menu', { name: 'Add inline reaction' }).getByRole('menuitem', { name: 'React with 🎉' }).click();

    const chip = page.locator('.inline-reactions .reaction-chip[aria-label="Inline reaction 🎉"]');
    await page.reload();
    await page.waitForSelector('.app-shell');
    const afterReload = page.locator('.inline-reactions .reaction-chip[aria-label="Inline reaction 🎉"]');
    await expect(afterReload).toBeVisible();

    // Clicking the chip toggles the reaction off.
    await afterReload.click();
    await expect(page.locator('.inline-reactions .reaction-chip[aria-label="Inline reaction 🎉"]')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
