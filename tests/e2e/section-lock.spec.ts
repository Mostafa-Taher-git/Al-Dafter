import { test, expect, mkdtempSync, tmpdir, join, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

test('dedicated Sections tab & password-locked section blocks opening from every entry point until unlocked', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-seclock-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.waitForSelector('.app-shell');

    // Seed an open page (with an inline page block linking to Secret Dossier),
    // a favorited secret parent page, a nested subpage, and a secret hosted database with a task row.
    await page.evaluate(async () => {
      const secretParent = await window.alDafter.pages.create({ title: 'Secret Dossier', icon: '🔐' });
      await window.alDafter.pages.update(secretParent.page.id, { favorite: true });
      await window.alDafter.blocks.insert(secretParent.page.id, [{ kind: 'paragraph' as never, content: '<p>TOP_SECRET_MARKER_ALPHA</p>', data: {} }]);

      const secretChild = await window.alDafter.pages.create({ title: 'Secret Subnote', icon: '📄', parentId: secretParent.page.id });
      await window.alDafter.blocks.insert(secretChild.page.id, [{ kind: 'paragraph' as never, content: '<p>TOP_SECRET_SUBPAGE_BETA</p>', data: {} }]);

      const secretDb = await window.alDafter.databases.create({
        name: 'Secret Tracker',
        description: 'SECRET_DB_DESCRIPTION_OMEGA',
        pageId: secretParent.page.id,
      });
      await window.alDafter.databaseRows.add(secretDb.id, { title: 'SECRET_TASK_ROW_GAMMA', status: 'In progress' });

      const openDoc = await window.alDafter.pages.create({ title: 'Public Landing', icon: '📘' });
      await window.alDafter.blocks.insert(openDoc.page.id, [
        { kind: 'paragraph' as never, content: '<p>Public visible content</p>', data: {} },
        { kind: 'page' as never, content: '', data: { pageId: secretParent.page.id } },
      ]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // 1. Open Settings: Sections must NOT be in Sidebar; it must have its own dedicated Sections tab.
    await openSettings(page);
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    await expect(page.locator('#new-sidebar-group')).toHaveCount(0);

    await page.getByRole('button', { name: 'Sections', exact: true }).click();
    await page.locator('#new-sidebar-group').fill('Vault');
    await page.getByRole('button', { name: 'Add section', exact: true }).click();
    const privateCard = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Private' }) });
    const vaultCard = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Vault' }) });
    await expect(vaultCard).toBeVisible();

    // Single-section exclusivity: unassigned pages appear in unlocked sections; once assigned to Vault,
    // Secret Dossier disappears completely from Private (and every other section card), never leaking its title!
    await vaultCard.getByText('Secret Dossier', { exact: true }).click();
    await expect(vaultCard.locator('label').filter({ hasText: 'Secret Dossier' }).locator('input[type="checkbox"]')).toBeChecked();
    await expect(privateCard.locator('label').filter({ hasText: 'Secret Dossier' })).toHaveCount(0);

    // Unchecking a page removes it from its section so it returns as unassigned in other sections; re-check into Vault.
    await vaultCard.getByText('Secret Dossier', { exact: true }).click();
    await expect(privateCard.locator('label').filter({ hasText: 'Secret Dossier' })).toHaveCount(1);
    await expect(privateCard.locator('label').filter({ hasText: 'Secret Dossier' })).toContainText('Unassigned');
    await vaultCard.getByText('Secret Dossier', { exact: true }).click();
    await expect(vaultCard.locator('label').filter({ hasText: 'Secret Dossier' }).locator('input[type="checkbox"]')).toBeChecked();
    await expect(privateCard.locator('label').filter({ hasText: 'Secret Dossier' })).toHaveCount(0);

    // 2. Lock the Vault section with a password + hint.
    await vaultCard.getByRole('button', { name: 'Set password' }).click();
    const lockDialog = page.locator('.section-lock-dialog');
    await expect(lockDialog).toBeVisible();
    await lockDialog.getByLabel('Password', { exact: true }).fill('vault-9999');
    await lockDialog.getByLabel('Confirm password', { exact: true }).fill('vault-9999');
    await lockDialog.getByLabel('Password hint').fill('Four nines');
    await lockDialog.getByRole('button', { name: 'Lock section' }).click();
    await expect(lockDialog).toHaveCount(0);

    // Locked card hides page checkboxes AND other sections (like Private) still do NOT leak Secret Dossier!
    await expect(vaultCard.locator('.section-locked-body')).toBeVisible();
    await expect(vaultCard.locator('input[type="checkbox"]')).toHaveCount(0);
    await expect(privateCard).not.toContainText('Secret Dossier');

    // 2b. Settings -> Sidebar: no presets (All tabs/Notion/Focused), no Trash/Private pages,
    // side-by-side modern Preview, and Locked pages toggle hides password-locked sections in both Preview and Sidebar.
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    await expect(page.getByRole('button', { name: 'All tabs', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Notion', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Focused', exact: true })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Show Trash in sidebar' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Show Private pages in sidebar' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Show Pages in sidebar' })).toBeChecked();
    const lockedToggle = page.getByRole('switch', { name: 'Show Locked pages in sidebar' });
    await expect(lockedToggle).toBeChecked();

    // Preview sits side-by-side next to the controls on desktop width.
    const controlsBox = (await page.locator('.sidebar-settings-controls').boundingBox())!;
    const previewBox = (await page.locator('.sidebar-preview-shell').boundingBox())!;
    expect(previewBox.x).toBeGreaterThanOrEqual(controlsBox.x + controlsBox.width - 2);
    expect(Math.abs(previewBox.y - controlsBox.y)).toBeLessThan(24);
    await expect(page.locator('.sidebar-preview')).toContainText('Vault');

    // Toggle Locked pages OFF -> hides Vault in both Preview and real Sidebar while keeping Private visible.
    await lockedToggle.click();
    await expect(lockedToggle).not.toBeChecked();
    await expect(page.locator('.sidebar-preview')).not.toContainText('Vault');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Vault pages' })).toBeHidden();
    await expect(page.getByRole('region', { name: 'Private pages' })).toBeVisible();

    // Toggle Locked pages back ON -> Vault returns in Sidebar.
    await openSettings(page);
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    await page.getByRole('switch', { name: 'Show Locked pages in sidebar' }).click();
    await expect(page.locator('.sidebar-preview')).toContainText('Vault');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // 3. Sidebar hides locked pages behind a "Locked · Enter password" row AND hides them from Favorites (P1-1)!
    const vaultRegion = page.getByRole('region', { name: 'Vault pages' });
    await expect(vaultRegion).toBeVisible();
    await expect(vaultRegion.locator('.sidebar-locked-row')).toBeVisible();
    await expect(vaultRegion.getByText('Secret Dossier')).toHaveCount(0);
    await expect(page.locator('.sidebar-favorites-section').getByText('Secret Dossier')).toHaveCount(0);

    // 4. Home view hides locked pages, locked favorites, and locked database tasks (P0-3 / P1-2)!
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    await expect(page.locator('.home-view')).not.toContainText('Secret Dossier');
    await expect(page.locator('.home-view')).not.toContainText('SECRET_TASK_ROW_GAMMA');
    await expect(page.locator('.home-view')).not.toContainText('Secret Tracker');

    // 5. Graph view hides locked pages (P2-1)!
    await page.getByRole('button', { name: 'Graph', exact: true }).click();
    await expect(page.locator('.graph-view')).toBeVisible();
    await expect(page.locator('.graph-view')).not.toContainText('Secret Dossier');

    // 6. Search (Ctrl+K) MUST completely hide locked pages & databases everywhere (empty query, body query, title query, and In filter)!
    await page.keyboard.press('Control+k');
    const searchInput = page.locator('#workspace-search-input');
    await expect(searchInput).toBeVisible();
    await page.waitForTimeout(250);
    await expect(page.locator('.search-dialog')).not.toContainText('Secret Dossier');
    await expect(page.locator('.search-dialog')).not.toContainText('Secret Subnote');
    await expect(page.locator('.search-dialog')).not.toContainText('Secret Tracker');

    await searchInput.fill('TOP_SECRET_MARKER_ALPHA');
    await page.waitForTimeout(300);
    await expect(page.locator('.search-results')).not.toContainText('Secret Dossier');

    await searchInput.fill('Secret Tracker');
    await page.waitForTimeout(300);
    await expect(page.locator('.search-dialog')).not.toContainText('Secret Tracker');
    await expect(page.locator('.search-dialog')).not.toContainText('SECRET_DB_DESCRIPTION_OMEGA');
    await expect(page.locator('.search-dialog')).not.toContainText('SECRET_TASK_ROW_GAMMA');

    await searchInput.fill('Secret Subnote');
    await page.waitForTimeout(300);
    await expect(page.locator('.search-dialog')).not.toContainText('Secret Subnote');
    await expect(page.locator('.search-dialog')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');
    await page.keyboard.press('Escape');

    // Unlocking Vault from the Sidebar rejects wrong password, then unlocks and reveals Secret Subnote!
    await vaultRegion.locator('.sidebar-locked-row').click();
    const unlockDialog = page.locator('.section-lock-dialog');
    await expect(unlockDialog).toBeVisible();
    await expect(unlockDialog).toContainText('Hint: Four nines');
    await unlockDialog.getByLabel('Section password').fill('wrong-pass');
    await unlockDialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlockDialog.getByRole('alert')).toContainText(/Incorrect password/i);
    await expect(page.locator('body')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');

    // Correct password unlocks the section, making Secret Subnote findable in Search & openable!
    await unlockDialog.getByLabel('Section password').fill('vault-9999');
    await unlockDialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlockDialog).toHaveCount(0);
    await page.keyboard.press('Control+k');
    await page.locator('#workspace-search-input').fill('Secret Subnote');
    await expect(page.locator('.search-results')).toContainText('Secret Subnote', { timeout: 5000 });
    await page.locator('.search-results button').filter({ hasText: 'Secret Subnote' }).first().click();
    await expect(page.locator('.blocknote-workspace')).toContainText('TOP_SECRET_SUBPAGE_BETA', { timeout: 5000 });

    // 7. Clicking "Lock Vault" immediately re-locks, hides the page, AND removes its stale tab from the tab strip (P2-3)!
    await vaultRegion.getByRole('button', { name: 'Lock Vault' }).click();
    await expect(vaultRegion.locator('.sidebar-locked-row')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');
    await expect(page.locator('.workspace-tab-list')).not.toContainText('Secret Subnote');

    // 8. New Tab switcher (Ctrl+T) completely hides locked pages & locked databases in BOTH unfiltered Recents AND title queries!
    await page.keyboard.press('Control+t');
    const newTabInput = page.getByRole('combobox', { name: 'Open in new tab' });
    await expect(newTabInput).toBeVisible();
    await expect(page.locator('.new-tab-results')).not.toContainText('Secret Dossier');
    await expect(page.locator('.new-tab-results')).not.toContainText('Secret Subnote');
    await expect(page.locator('.new-tab-results')).not.toContainText('Secret Tracker');
    await newTabInput.fill('SECRET_TASK_ROW_GAMMA');
    await page.waitForTimeout(200);
    await expect(page.locator('.new-tab-results')).not.toContainText('SECRET_TASK_ROW_GAMMA');
    await newTabInput.fill('Secret Dossier');
    await page.waitForTimeout(200);
    await expect(page.locator('.new-tab-results')).not.toContainText('Secret Dossier');
    await expect(page.locator('.new-tab-dialog')).not.toContainText('TOP_SECRET_MARKER_ALPHA');
    await page.keyboard.press('Escape');

    // 8b. Hash-only navigation to a locked page (#page=<id> without reload) prompts SectionUnlockDialog with zero leak (P3-5)!
    const secretParentId = await page.evaluate(async () => {
      const all = await window.alDafter.pages.list();
      return all.find((p) => p.title === 'Secret Dossier')?.id ?? null;
    });
    expect(secretParentId).toBeTruthy();
    await page.evaluate((id) => { window.location.hash = `page=${id}`; }, secretParentId);
    await expect(page.locator('.section-lock-dialog')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('body')).not.toContainText('TOP_SECRET_MARKER_ALPHA');
    await page.keyboard.press('Escape');
    await expect(page.locator('.section-lock-dialog')).toHaveCount(0);

    // 9. Inline page block to locked Secret Dossier on Public Landing: not draggable, grip menu prompts instead of mutating (P0-1)!
    // Also verify Topbar ••• -> Move to (MovePageDialog) hides locked pages completely (zero title/caret leak)!
    await page.locator('.tree-page-link').filter({ hasText: 'Public Landing' }).first().click();
    await page.locator('[aria-label="More page actions"]').last().click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const moveDialog = page.locator('.move-page-dialog');
    await expect(moveDialog).toBeVisible();
    await expect(moveDialog).not.toContainText('Secret Dossier');
    await expect(moveDialog).not.toContainText('Secret Subnote');
    await page.keyboard.press('Escape');
    await expect(moveDialog).toHaveCount(0);
    const inlineLink = page.locator('.inline-page-block').filter({ hasText: 'Secret Dossier' }).first();
    await expect(inlineLink).toBeVisible();
    await expect(inlineLink).toHaveAttribute('draggable', 'false');
    await inlineLink.hover();
    const grip = page.locator('.bn-side-menu [data-test="dragHandle"]').first();
    await expect(grip).toBeVisible({ timeout: 5000 });
    await grip.click();
    const blockMenu = page.locator('.ws-block-menu');
    await expect(blockMenu).toBeVisible({ timeout: 5000 });
    await blockMenu.getByRole('menuitem', { name: /Rename/i }).click();
    await expect(page.locator('.section-lock-dialog')).toBeVisible({ timeout: 5000 });
    await page.keyboard.press('Escape');

    // 10. IconPicker a11y: every child inside role="tablist" has role="tab" (P2-4)!
    await page.getByRole('button', { name: 'Change page icon' }).click();
    const picker = page.locator('.icon-picker');
    await expect(picker).toBeVisible({ timeout: 5000 });
    const badTabChildren = await picker.evaluate((el) => {
      const lists = Array.from(el.querySelectorAll('[role="tablist"]'));
      return lists.flatMap((list) => Array.from(list.children).filter((child) => child.getAttribute('role') !== 'tab').map((child) => child.outerHTML));
    });
    expect(badTabChildren).toEqual([]);
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
