import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter I — help/images-files-and-media (crop / mask / alt text /
// download), help/updates-and-notifications#inbox (sidebar inbox), and
// help/comments-mentions-and-reminders (comments anchored to a selection).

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

// Ensure 'Anchor demo' is the open page WITH its paragraph. The session
// restore after reload can race the tree click and leave the default blank
// page selected (selectLine then sees an empty selection and the format
// toolbar never appears). Activate the page before reloading so the restore
// reopens it, and re-click until content is actually on screen.
async function openAnchorDemo(page: import('@playwright/test').Page): Promise<void> {
  await expect(async () => {
    const state = await page.evaluate(() => ({
      title: (document.querySelector('.editor-title') as HTMLTextAreaElement | null)?.value ?? '',
      text: document.querySelector('.bn-inline-content')?.textContent ?? '',
    }));
    if (state.title !== 'Anchor demo' || !state.text.includes('Anchored sentence')) {
      await page.locator('.page-tree-row').filter({ hasText: 'Anchor demo' }).click();
    }
    expect(state.title).toBe('Anchor demo');
    expect(state.text).toContain('Anchored sentence');
  }).toPass({ timeout: 15000 });
}


test('the sidebar Inbox collects page-update toasts with All/Unread filters, Mark all as read, and Achieved all', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;

    // A page to duplicate — duplication raises the 'Page duplicated.' toast.
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Inbox source', icon: '' });
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Inbox source' }).hover();
    await page
      .getByRole('button', { name: 'Delete, duplicate, and more for Inbox source' })
      .click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(page.locator('.toast.notice')).toContainText('Page duplicated.');

    // The toast is mirrored into the inbox (silently) — item + unread badge + clean bulk actions (no Archive).
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    const inbox = page.getByRole('dialog', { name: 'Inbox' });
    const item = page.getByTestId('inbox-item').filter({ hasText: 'Page duplicated.' });
    await expect(item).toBeVisible();
    await expect(page.locator('.inbox-unread-count')).toHaveText('1');
    await expect(inbox.getByRole('button', { name: 'Mark all as read' })).toBeVisible();
    await expect(inbox.getByRole('button', { name: 'Achieved all' })).toBeVisible();
    await expect(inbox.getByRole('button', { name: /Archive/i })).toHaveCount(0);

    // Mark all as read marks the notification read and drains the unread badge.
    await inbox.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(item).toHaveClass(/is-read/);
    await expect(page.locator('.inbox-unread-count')).toHaveCount(0);

    // Filters: only All and Unread only remain (no Archived, no Unread and read).
    await selectOption(page.getByLabel('Inbox filter'), 'unread');
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
    await expect(page.locator('.inbox-empty')).toContainText('No unread notifications.');
    await selectOption(page.getByLabel('Inbox filter'), 'all');
    await expect(item).toBeVisible();

    // Achieved all cleans the entire inbox and persists across reload.
    await inbox.getByRole('button', { name: 'Achieved all' }).click();
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
    await expect(page.locator('.inbox-empty')).toContainText("You're all caught up.");

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
  } finally {
    if (app) await app.close().catch(() => undefined);
    removeTestDir(dataDir);
  }
});

test('comments anchor to a selection with a painted highlight and survive reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;

    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Anchor demo', icon: '' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'paragraph', content: '<p>Anchored sentence about quarterly planning.</p>' },
      ]);
      return created.page.id;
    });
    // Reload first: the raw pages.create API does not push a live tree
    // update, so the row only exists after a reload. openAnchorDemo then
    // guards against the session restore racing our tree click and leaving
    // the default blank page open (empty selection → no format toolbar).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openAnchorDemo(page);

    // Select the line then Ctrl+Shift+M captures the anchor (the keyboard
    // equivalent of the comment action, still supported by the page shell).
    await openAnchorDemo(page);
    await selectLine(page);
    await page.keyboard.press('Control+Shift+M');
    await expect(page.getByTestId('comment-anchor-chip')).toContainText(
      'Anchored sentence about quarterly planning.',
    );

    await page.getByPlaceholder('Add a comment').fill('Please review this line.');
    await page.getByRole('button', { name: 'Send comment' }).click();
    const thread = page.locator('.page-comment').filter({ hasText: 'Please review this line.' });
    await expect(thread).toBeVisible();
    await expect(thread.locator('.comment-anchor-quote')).toContainText(
      'Anchored sentence about quarterly planning.',
    );

    // The anchor range is painted with the comment highlight.
    await expect
      .poll(() =>
        page.evaluate(() => Boolean((CSS as any).highlights?.get('al-dafter-comment'))),
      )
      .toBe(true);

    // Clicking the highlighted text flashes the thread (jump-to-comment).
    // Retry the click: a smooth scroll from opening the composer can still be
    // settling when the first click lands, missing the text node.
    await expect(async () => {
      const textPoint = await page.evaluate(() => {
        const editor = document.querySelector('.bn-inline-content');
        if (!editor) return null;
        const range = document.createRange();
        range.selectNodeContents(editor);
        const rect = range.getBoundingClientRect();
        return { x: rect.x + 30, y: rect.y + rect.height / 2 };
      });
      expect(textPoint).not.toBeNull();
      await page.mouse.click(textPoint!.x, textPoint!.y);
      await expect(thread).toHaveClass(/is-flashing/, { timeout: 1500 });
    }).toPass({ timeout: 15000 });

    // Ctrl+Shift+M on a fresh selection re-anchors; the chip can be cleared.
    await selectLine(page);
    await page.keyboard.press('Control+Shift+M');
    await expect(page.getByTestId('comment-anchor-chip')).toContainText(
      'Anchored sentence about quarterly planning.',
    );
    await page.getByRole('button', { name: 'Clear comment anchor' }).click();
    await expect(page.getByTestId('comment-anchor-chip')).toHaveCount(0);

    // Reload → thread + anchor quote + painted highlight all come back.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openAnchorDemo(page);
    const reloaded = page.locator('.page-comment').filter({ hasText: 'Please review this line.' });
    await expect(reloaded).toBeVisible();
    await expect(reloaded.locator('.comment-anchor-quote')).toContainText(
      'Anchored sentence about quarterly planning.',
    );
    await expect
      .poll(() =>
        page.evaluate(() => Boolean((CSS as any).highlights?.get('al-dafter-comment'))),
      )
      .toBe(true);
  } finally {
    if (app) await app.close().catch(() => undefined);
    removeTestDir(dataDir);
  }
});

test('get-started shortcuts insert a template and create an embedded database', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;

    // Meeting notes drops a heading2 block directly (no Templates dropdown) and hides get-started.
    await page.getByRole('button', { name: 'New page' }).first().click();
    const started = page.locator('.get-started');
    await expect(started).toBeVisible();
    await started.getByRole('button', { name: 'Meeting notes', exact: true }).click();
    await expect(page.locator('h2.bn-inline-content').filter({ hasText: 'Meeting notes' })).toBeVisible();
    await expect(started).toHaveCount(0);

    // Database → creates a database bound to the page → embedded view.
    await page.getByRole('button', { name: 'New page' }).first().click();
    await expect(started).toBeVisible();
    await started.getByRole('button', { name: 'Database' }).click();
    await expect(page.locator('.database-view.is-embedded')).toBeVisible();
    await expect(started).toHaveCount(0);
  } finally {
    if (app) await app.close().catch(() => undefined);
    removeTestDir(dataDir);
  }
});

test('opening and flushing an empty locked page never triggers blocks:insert VaultError in toast or Inbox', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;

    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Locked Empty Page', icon: '' });
      await window.alDafter.pages.update(created.page.id, { locked: true });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    await page.locator('.page-tree-row').filter({ hasText: 'Locked Empty Page' }).click();
    await expect(page.locator('.locked-title')).toHaveText('Locked Empty Page');

    // Trigger both flush events while the empty locked page is mounted.
    await page.evaluate(() => {
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      document.dispatchEvent(new Event('al-dafter:flush-editors'));
    });
    await page.waitForTimeout(500);

    await expect(page.locator('.toast.error')).toHaveCount(0);
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);

    // Unlocking the page allows editing and persists cleanly.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Page actions' }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('textarea.editor-title')).toHaveValue('Locked Empty Page');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Unlocked note');
    await page.waitForTimeout(500);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Locked Empty Page' }).click();
    await expect(page.locator('.blocknote-workspace')).toContainText('Unlocked note');
  } finally {
    if (app) await app.close().catch(() => undefined);
    removeTestDir(dataDir);
  }
});
