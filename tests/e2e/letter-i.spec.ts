import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter I — help/images-files-and-media (crop / mask / alt text /
// download), help/updates-and-notifications#inbox (sidebar inbox), and
// help/comments-mentions-and-reminders (comments anchored to a selection).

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

// Ensure 'Anchor demo' is the open page WITH its paragraph. The session
// restore after reload can race the tree click and leave the default blank
// page selected (selectLine then sees an empty selection and the format
// toolbar never appears). Activate the page before reloading so the restore
// reopens it, and re-click until content is actually on screen.
async function openAnchorDemo(page: import('@playwright/test').Page): Promise<void> {
  await expect(async () => {
    const state = await page.evaluate(() => ({
      title: (document.querySelector('.editor-title') as HTMLTextAreaElement | null)?.value ?? '',
      text: document.querySelector('.block-editor')?.textContent ?? '',
    }));
    if (state.title !== 'Anchor demo' || !state.text.includes('Anchored sentence')) {
      await page.locator('.page-tree-row').filter({ hasText: 'Anchor demo' }).click();
    }
    expect(state.title).toBe('Anchor demo');
    expect(state.text).toContain('Anchored sentence');
  }).toPass({ timeout: 15000 });
}

test('crop, alt text, and circle mask persist on an image block', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;

    // Build a 200×100 two-tone PNG in the renderer and drop it on a new page.
    const dataUrl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 100;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 200, 100);
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(100, 0, 100, 100);
      return canvas.toDataURL('image/png');
    });
    await page.evaluate(async (url) => {
      const created = await window.alDafter.pages.create({ title: 'Crop lab', icon: '' });
      await window.alDafter.blocks.insert(created.page.id, [{ kind: 'image', content: '', data: { url } }]);
    }, dataUrl);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Crop lab' }).click();

    const img = page.locator('.image-block img');
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBe(200);

    // Alt text: ••• menu → Alt text → type → Enter.
    await page.locator('.image-block').hover();
    await page.getByRole('button', { name: 'More image actions' }).click();
    await page.getByRole('menuitem', { name: 'Alt text' }).click();
    const altInput = page.getByLabel('Image alt text');
    await altInput.fill('Red and blue test image');
    await altInput.press('Enter');
    await expect(img).toHaveAttribute('alt', 'Red and blue test image');
    await expect(page.getByTestId('image-alt-badge')).toBeVisible();

    // Mask: ••• menu → shapes row → Circle.
    await page.locator('.image-block').hover();
    await page.getByRole('button', { name: 'More image actions' }).click();
    await page.getByRole('menuitem', { name: 'Mask circle' }).click();
    await expect(img).toHaveAttribute('data-mask', 'circle');
    await expect(img).toHaveAttribute('style', /clip-path/);

    // Crop: ••• menu → Crop image → drag a centre rect → Save.
    await page.locator('.image-block').hover();
    await page.getByRole('button', { name: 'More image actions' }).click();
    await page.getByRole('menuitem', { name: 'Crop image' }).click();
    const stage = page.getByTestId('image-crop-stage');
    await expect(stage).toBeVisible();
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.75, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.image-crop-rect')).toBeVisible();
    await page.getByRole('button', { name: 'Save crop' }).click();

    // Cropped 50% of 200px wide → naturalWidth 100, stored as an asset ref.
    await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBe(100);
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const pages = await window.alDafter.pages.list(false);
          const summary = pages.find((p) => p.title === 'Crop lab');
          if (!summary) return null;
          const detail = await window.alDafter.pages.get(summary.id);
          const image = detail.blocks.find((b) => b.kind === 'image');
          if (!image) return null;
          return {
            alt: image.data.alt,
            mask: image.data.mask,
            urlPrefix: String(image.data.url ?? '').slice(0, 6),
          };
        }),
      )
      .toEqual({ alt: 'Red and blue test image', mask: 'circle', urlPrefix: 'asset:' });

    // Reload → everything survives the round trip.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Crop lab' }).click();
    await expect(img).toHaveAttribute('alt', 'Red and blue test image');
    await expect(img).toHaveAttribute('data-mask', 'circle');
    await expect(img).toHaveAttribute('style', /clip-path/);
    await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBe(100);
    await expect(page.getByTestId('image-alt-badge')).toBeVisible();
  } finally {
    if (app) await app.close().catch(() => undefined);
    removeTestDir(dataDir);
  }
});

test('the sidebar Inbox collects page-update toasts with filters and archive', async () => {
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

    // The toast is mirrored into the inbox (silently) — item + unread badge.
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    const item = page.getByTestId('inbox-item').filter({ hasText: 'Page duplicated.' });
    await expect(item).toBeVisible();
    await expect(page.locator('.inbox-unread-count')).toHaveText('1');

    // Opening the item marks it read → badge drains.
    await item.locator('.inbox-item-open').click();
    await expect(item).toHaveClass(/is-read/);
    await expect(page.locator('.inbox-unread-count')).toHaveCount(0);

    // Filters: unread (now empty) and archived (not yet archived) show their
    // empty states; the read item lives under Unread and read.
    await selectOption(page.getByLabel('Inbox filter'), 'unread');
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
    await expect(page.locator('.inbox-empty')).toContainText('No unread notifications.');
    await selectOption(page.getByLabel('Inbox filter'), 'archived');
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
    await expect(page.locator('.inbox-empty')).toContainText('No archived notifications.');
    await selectOption(page.getByLabel('Inbox filter'), 'unread-read');
    await expect(item).toBeVisible();

    // Archive it → leaves the default view, appears under Archived with Restore.
    await item.hover();
    await item.getByRole('button', { name: 'Archive notification' }).click();
    await expect(page.getByTestId('inbox-item')).toHaveCount(0);
    await selectOption(page.getByLabel('Inbox filter'), 'archived');
    await expect(item).toBeVisible();
    await expect(item.getByRole('button', { name: 'Restore notification' })).toBeVisible();

    // Reload → archived state persisted in settings.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Inbox', exact: true }).click();
    await selectOption(page.getByLabel('Inbox filter'), 'archived');
    await expect(page.getByTestId('inbox-item').filter({ hasText: 'Page duplicated.' })).toBeVisible();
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

    // Select the line → format toolbar → Comment captures the anchor.
    // Retry: any scroll (settling scrollIntoView from opening the page)
    // hides the toolbar via Editor's capture-phase scroll listener.
    try {
      await expect(async () => {
        await openAnchorDemo(page);
        await selectLine(page);
        await page
          .getByRole('toolbar', { name: 'Text formatting' })
          .getByRole('button', { name: 'Comment', exact: true })
          .click({ timeout: 1500 });
      }).toPass({ timeout: 20000 });
    } catch (error) {
      const diag = await page.evaluate(() => {
        const toolbar = document.querySelector('.format-toolbar');
        const buttons = toolbar ? Array.from(toolbar.querySelectorAll('button')).map((b) => (b.textContent || '').trim()) : [];
        const rect = toolbar?.getBoundingClientRect();
        const sel = window.getSelection();
        const topEl = rect ? document.elementFromPoint(rect.left + 40, rect.top + 10) : null;
        return {
          toolbarPresent: Boolean(toolbar),
          buttons,
          rect: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null,
          topElement: topEl ? `${topEl.tagName}.${String(topEl.className).slice(0, 60)}` : null,
          selection: sel ? `${sel.rangeCount}:${sel.toString().slice(0, 60)}` : 'none',
          title: document.querySelector('.editor-title')?.textContent,
        };
      });
      console.log('COMMENT-DIAG', JSON.stringify(diag));
      throw error;
    }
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
        const editor = document.querySelector('.block-editor[contenteditable="true"]');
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

    // Templates → Meeting notes drops a heading2 block and hides get-started.
    await page.getByRole('button', { name: 'New page' }).first().click();
    const started = page.locator('.get-started');
    await expect(started).toBeVisible();
    await started.getByRole('button', { name: 'Templates' }).click();
    await page.locator('.template-menu button').filter({ hasText: 'Meeting notes' }).click();
    await expect(page.locator('.block-heading2').filter({ hasText: 'Meeting notes' })).toBeVisible();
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
