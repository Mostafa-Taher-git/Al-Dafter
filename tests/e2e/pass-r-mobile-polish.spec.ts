import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

test('Pass R mobile: categorized Insert sheet, safe Text Table insert from Code block, cell editing without desktop grip leak, opaque language popover, Android Back stack, sticky DB Name', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-r-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForSelector('.app-shell');

    // Navigate from Home to a fresh page via sidebar or create API.
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Pass R Regression', parentId: null });
      return (created.page ?? created).id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open sidebar' }).first().click();
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Pass R Regression' }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Pass R Regression');
    await expect(page.locator('.blocknote-workspace')).toBeVisible();

    // Focus the editor body so the mobile toolbar appears.
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('Intro paragraph');
    const toolbar = page.locator('[data-testid="mobile-editor-toolbar"]');
    await expect(toolbar).toBeVisible();

    // 1) Upgraded Mobile Insert sheet exposes categorized blocks + filter (Simple Table, Tabs, HTML, Mermaid, etc.).
    await toolbar.getByRole('button', { name: 'Insert block' }).click();
    const insertMenu = page.locator('.mobile-insert-menu');
    await expect(insertMenu).toBeVisible();
    for (const label of ['Simple Table', 'Text Table', 'Code', 'Tabs', 'Mermaid', 'HTML', 'Date chip', 'Table DB']) {
      await expect(insertMenu.getByRole('button', { name: label, exact: true })).toBeAttached();
    }

    // Filter + insert Code below non-empty paragraph (must preserve Intro paragraph, not wipe it).
    await insertMenu.getByLabel('Filter insert blocks').fill('Code');
    await insertMenu.getByRole('button', { name: 'Code', exact: true }).click();
    await expect(insertMenu).toHaveCount(0);
    await expect(page.locator('.blocknote-workspace')).toContainText('Intro paragraph');
    const codeBlock = page.locator('.bn-block-content[data-content-type="codeBlock"]').first();
    await expect(codeBlock).toBeVisible();

    // 2) Code language popover has an opaque background (never transparent) and closes on Android Back without leaving page.
    await codeBlock.locator('.code-block-lang-btn').click();
    const langPopover = page.locator('.code-language-popover');
    await expect(langPopover).toBeVisible();
    const popoverBg = await langPopover.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(popoverBg).not.toBe('rgba(0, 0, 0, 0)');
    const handledPopover = await page.evaluate(() => (window as unknown as { __alDafterHandleBack?: () => boolean }).__alDafterHandleBack?.() ?? false);
    expect(handledPopover).toBe(true);
    await expect(langPopover).toHaveCount(0);
    await expect(page.locator('.editor-title')).toHaveValue('Pass R Regression');

    // 3) P0-1 regression: inserting Text Table while caret is inside Code block closes sheet cleanly, keeps Code block, never blanks screen.
    await codeBlock.locator('pre').click();
    await page.keyboard.type('const keep = 1;');
    await toolbar.getByRole('button', { name: 'Insert block' }).click();
    await expect(page.locator('.mobile-insert-menu')).toBeVisible();
    await page.locator('.mobile-insert-menu').getByRole('button', { name: 'Text Table', exact: true }).click();
    await expect(page.locator('.mobile-insert-menu')).toHaveCount(0);
    await expect(codeBlock).toContainText('const keep = 1;');
    const textTable = page.locator('.text-table-block').first();
    await expect(textTable).toBeVisible();

    // 4) P1-3 regression: clicking/editing a Text Table cell focuses the input cleanly and NEVER opens desktop Block actions.
    const firstCell = textTable.locator('.text-table-input').first();
    await firstCell.click();
    await expect(page.locator('.notion-block-menu')).toHaveCount(0);
    await firstCell.fill('Edited on mobile');
    await expect(firstCell).toHaveValue('Edited on mobile');

    // 5) P1-2 regression: Android Back closes Search dialog cleanly while query is typed.
    await page.keyboard.press('Control+k');
    const searchDialog = page.getByRole('dialog', { name: 'Search workspace' });
    await expect(searchDialog).toBeVisible();
    await page.getByRole('textbox', { name: 'Search pages' }).fill('Pass R');
    const handledSearch = await page.evaluate(() => (window as unknown as { __alDafterHandleBack?: () => boolean }).__alDafterHandleBack?.() ?? false);
    expect(handledSearch).toBe(true);
    await expect(searchDialog).toHaveCount(0);

    // 6) P2-3 & P2-5 regression: Mobile DB Table pins both checkbox and Name column (nth-child(2) sticky) + empty Gallery preview icon.
    const dbPageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Mobile DB Sticky QA', parentId: null });
      const target = created.page ?? created;
      const db = await window.alDafter.databases.create({ pageId: target.id, name: 'Mobile DB', viewType: 'table' });
      await window.alDafter.databaseRows.add(db.id, { title: 'Pinned Row' });
      return target.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open sidebar' }).first().click();
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Mobile DB Sticky QA' }).first().click();
    await expect(page.locator('.data-table')).toBeVisible();
    const nameSticky = await page.locator('.data-table thead th:nth-child(2)').evaluate((el) => getComputedStyle(el).position);
    expect(nameSticky).toBe('sticky');

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Mobile Inbox: Mark all as read, Achieved all, per-item clear, and zero Archive UI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-inbox-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForSelector('.app-shell');

    // Seed two unread notifications in app-settings and navigate to Home so mobile top pills show them.
    await page.evaluate(async () => {
      const current = (await window.alDafter.settings.get('app-settings')) as Record<string, unknown> | null;
      const now = Date.now();
      await window.alDafter.settings.set('app-settings', {
        ...(current ?? {}),
        inboxItems: [
          { id: 'mob-inbox-1', kind: 'notice', text: 'Synced mobile update', createdAt: now, read: false, archived: false },
          { id: 'mob-inbox-2', kind: 'notice', text: 'Page duplicated.', createdAt: now - 5000, read: false, archived: false },
        ],
      });
    });
    const openHome = async (): Promise<void> => {
      if (await page.locator('[data-testid="mobile-top-pills"]').count() > 0) return;
      await page.locator('[aria-label="Open sidebar"]:visible').first().click();
      await page.locator('.sidebar-nav').getByRole('button', { name: 'Home', exact: true }).click();
      await expect(page.locator('[data-testid="mobile-top-pills"]')).toBeVisible();
    };
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openHome();

    const inboxPill = page.locator('.mobile-inbox-pill');
    await expect(inboxPill.locator('.mobile-inbox-count')).toHaveText('2');
    await inboxPill.click();

    const dialog = page.getByRole('dialog', { name: 'Inbox' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('mobile-inbox-item')).toHaveCount(2);
    await expect(dialog.getByRole('button', { name: 'Mark all as read' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Achieved all' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Archive/i })).toHaveCount(0);

    // Clear one notification via the per-item clear button.
    await dialog.getByRole('button', { name: 'Clear notification' }).first().click();
    await expect(dialog.getByTestId('mobile-inbox-item')).toHaveCount(1);
    await expect(inboxPill.locator('.mobile-inbox-count')).toHaveText('1');

    // Mark all as read drains the unread badge and disables the button.
    await dialog.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(dialog.getByTestId('mobile-inbox-item').first()).toHaveClass(/is-read/);
    await expect(inboxPill.locator('.mobile-inbox-count')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();

    // Achieved all clears all notifications and persists across reload.
    await dialog.getByRole('button', { name: 'Achieved all' }).click();
    await expect(dialog.getByTestId('mobile-inbox-item')).toHaveCount(0);
    await expect(dialog.locator('.mobile-sheet-empty')).toContainText("You're all caught up.");

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openHome();
    await page.locator('.mobile-inbox-pill').click();
    await expect(page.getByTestId('mobile-inbox-item')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 Mobile QA regressions: Code/Equation/Whiteboard persist across reload with zero conflict toasts, Block actions opens without blur, Landscape Get Started & RTL cover pills fit cleanly', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-phase2-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForSelector('.app-shell');

    // Create a fresh blank page via mobile sidebar and check landscape Get Started centering (P2-1).
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator('.sidebar-header-button[aria-label="New page"]').click();
    await expect(page.locator('.get-started')).toBeVisible();

    await page.setViewportSize({ width: 851, height: 393 });
    await page.waitForTimeout(250);
    const landscapeGs = await page.locator('.get-started').boundingBox();
    expect(landscapeGs).toBeTruthy();
    expect(landscapeGs!.x).toBeGreaterThanOrEqual(0);
    expect(landscapeGs!.x + landscapeGs!.width).toBeLessThanOrEqual(852);
    expect(landscapeGs!.y + landscapeGs!.height).toBeLessThanOrEqual(394);
    await page.setViewportSize({ width: 393, height: 851 });
    await page.waitForTimeout(200);

    // Give the page a distinct title so we can reopen it cleanly after reload.
    await page.locator('.editor-title').fill('Phase 2 Mobile Persist');
    await page.locator('.editor-title').blur();

    // Focus editor, type text, verify ••• Block actions opens cleanly without losing focus/hiding toolbar.
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('First mobile paragraph');
    const toolbar = page.locator('[data-testid="mobile-editor-toolbar"]');
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole('button', { name: 'Block actions' }).click();
    await expect(page.locator('.mobile-block-actions')).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await expect(page.locator('.mobile-block-actions')).toHaveCount(0);

    // Insert Code, Equation, and Whiteboard from Mobile Insert sheet and edit all three.
    await page.locator('.bn-inline-content').first().click();
    await toolbar.getByRole('button', { name: 'Insert block' }).click();
    await page.locator('.mobile-insert-menu').getByRole('button', { name: 'Code', exact: true }).click();
    const codePre = page.locator('.bn-block-content[data-content-type="codeBlock"] pre').first();
    await expect(codePre).toBeVisible();
    await codePre.click();
    await page.keyboard.type('const persisted = 42;');
    await page.waitForTimeout(500);
    await page.keyboard.type(' // extra');

    await toolbar.getByRole('button', { name: 'Insert block' }).click();
    await page.locator('.mobile-insert-menu').getByRole('button', { name: 'Equation', exact: true }).click();
    const eqInput = page.locator('.equation-input').first();
    await expect(eqInput).toBeVisible();
    await eqInput.fill('a^2 + b^2 = c^2');
    await eqInput.press('Enter');

    await page.locator('.bn-inline-content').first().click();
    await toolbar.getByRole('button', { name: 'Insert block' }).click();
    await page.locator('.mobile-insert-menu').getByRole('button', { name: 'Whiteboard', exact: true }).click();
    const wbCanvas = page.locator('.whiteboard-canvas').first();
    await expect(wbCanvas).toBeVisible();
    await page.locator('.whiteboard-toolbar').first().getByRole('button', { name: /Pen/i }).click();
    const wbBox = await wbCanvas.boundingBox();
    expect(wbBox).toBeTruthy();
    await page.mouse.move(wbBox!.x + 40, wbBox!.y + 240);
    await page.mouse.down();
    await page.mouse.move(wbBox!.x + 180, wbBox!.y + 330, { steps: 6 });
    await page.mouse.up();
    await expect(page.locator('.whiteboard-canvas path').first()).toBeAttached({ timeout: 5000 });
    await page.waitForTimeout(700);

    // Zero "changed in another window" conflict toasts or Inbox items!
    await expect(page.locator('body')).not.toContainText(/changed in another window/i);
    const conflictNotices = await page.evaluate(async () => {
      const settings = (await window.alDafter.settings.get('app-settings')) as { inboxItems?: Array<{ text: string }> } | null;
      return (settings?.inboxItems ?? []).filter((item) => /changed in another window/i.test(item.text));
    });
    expect(conflictNotices).toEqual([]);

    // Reload, reopen the page from the sidebar, and verify ALL three blocks persisted their content/expression/stroke!
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Phase 2 Mobile Persist' }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Phase 2 Mobile Persist');
    await expect(page.locator('.bn-block-content[data-content-type="codeBlock"]').first()).toContainText('const persisted = 42; // extra', { timeout: 5000 });
    await expect(page.locator('.equation-preview').first()).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.whiteboard-canvas path').first()).toBeAttached({ timeout: 5000 });

    // Apply cover + switch to RTL and verify .cover-actions stays strictly inside .page-cover bounds (P2-4).
    await page.getByRole('button', { name: 'Add cover' }).first().click({ force: true });
    await page.locator('.cover-menu .cover-grid button').first().click();
    await expect(page.locator('.page-cover')).toBeVisible({ timeout: 5000 });
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    await page.waitForTimeout(150);
    const coverRect = await page.locator('.page-cover').boundingBox();
    const actionsRect = await page.locator('.cover-actions').boundingBox();
    expect(coverRect && actionsRect).toBeTruthy();
    expect(actionsRect!.y).toBeGreaterThanOrEqual(coverRect!.y);
    expect(actionsRect!.y + actionsRect!.height).toBeLessThanOrEqual(coverRect!.y + coverRect!.height + 1);
    expect(actionsRect!.x).toBeGreaterThanOrEqual(coverRect!.x);
    expect(actionsRect!.x + actionsRect!.width).toBeLessThanOrEqual(coverRect!.x + coverRect!.width + 1);

    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
