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

    // Seed an open page, a secret parent page, and a nested subpage under the secret page.
    await page.evaluate(async () => {
      const openDoc = await window.alDafter.pages.create({ title: 'Public Landing', icon: '📘' });
      await window.alDafter.blocks.insert(openDoc.page.id, [{ kind: 'paragraph' as never, content: '<p>Public visible content</p>', data: {} }]);

      const secretParent = await window.alDafter.pages.create({ title: 'Secret Dossier', icon: '🔐' });
      await window.alDafter.blocks.insert(secretParent.page.id, [{ kind: 'paragraph' as never, content: '<p>TOP_SECRET_MARKER_ALPHA</p>', data: {} }]);

      const secretChild = await window.alDafter.pages.create({ title: 'Secret Subnote', icon: '📄', parentId: secretParent.page.id });
      await window.alDafter.blocks.insert(secretChild.page.id, [{ kind: 'paragraph' as never, content: '<p>TOP_SECRET_SUBPAGE_BETA</p>', data: {} }]);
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
    const vaultCard = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Vault' }) });
    await expect(vaultCard).toBeVisible();
    await vaultCard.getByText('Secret Dossier', { exact: true }).click();

    // 2. Lock the Vault section with a password + hint.
    await vaultCard.getByRole('button', { name: 'Set password' }).click();
    const lockDialog = page.locator('.section-lock-dialog');
    await expect(lockDialog).toBeVisible();
    await lockDialog.getByLabel('Password', { exact: true }).fill('vault-9999');
    await lockDialog.getByLabel('Confirm password', { exact: true }).fill('vault-9999');
    await lockDialog.getByLabel('Password hint').fill('Four nines');
    await lockDialog.getByRole('button', { name: 'Lock section' }).click();
    await expect(lockDialog).toHaveCount(0);

    // Locked card hides page checkboxes so nobody can uncheck pages to bypass the lock.
    await expect(vaultCard.locator('.section-locked-body')).toBeVisible();
    await expect(vaultCard.locator('input[type="checkbox"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // 3. Sidebar hides locked pages behind a "Locked · Enter password" row.
    const vaultRegion = page.getByRole('region', { name: 'Vault pages' });
    await expect(vaultRegion).toBeVisible();
    await expect(vaultRegion.locator('.sidebar-locked-row')).toBeVisible();
    await expect(vaultRegion.getByText('Secret Dossier')).toHaveCount(0);

    // 4. Search (Ctrl+K) MUST redact the snippet & preview and prompt for password on open!
    await page.keyboard.press('Control+k');
    const searchInput = page.locator('#workspace-search-input');
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Secret Subnote');
    await expect(page.locator('.search-preview-locked')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.search-dialog')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');
    await page.locator('.search-preview-locked').getByRole('button', { name: 'Unlock & open' }).click();

    // Unlock prompt appears; wrong password is rejected and page stays closed!
    const unlockDialog = page.locator('.section-lock-dialog');
    await expect(unlockDialog).toBeVisible();
    await expect(unlockDialog).toContainText('Hint: Four nines');
    await unlockDialog.getByLabel('Section password').fill('wrong-pass');
    await unlockDialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlockDialog.getByRole('alert')).toContainText(/Incorrect password/i);
    await expect(page.locator('.blocknote-workspace')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');

    // Correct password unlocks the section AND immediately opens the nested subpage!
    await unlockDialog.getByLabel('Section password').fill('vault-9999');
    await unlockDialog.getByRole('button', { name: 'Unlock', exact: true }).click();
    await expect(unlockDialog).toHaveCount(0);
    await expect(page.locator('.blocknote-workspace')).toContainText('TOP_SECRET_SUBPAGE_BETA', { timeout: 5000 });

    // 5. Clicking "Lock Vault" in the sidebar immediately re-locks and hides the open secret page!
    await vaultRegion.getByRole('button', { name: 'Lock Vault' }).click();
    await expect(vaultRegion.locator('.sidebar-locked-row')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('TOP_SECRET_SUBPAGE_BETA');

    // 6. New Tab switcher (Ctrl+T) also refuses to preview locked pages!
    await page.keyboard.press('Control+t');
    const newTabInput = page.getByRole('combobox', { name: 'Open in new tab' });
    await expect(newTabInput).toBeVisible();
    await newTabInput.fill('Secret Dossier');
    await page.locator('.new-tab-item').filter({ hasText: 'Secret Dossier' }).first().hover();
    await expect(page.locator('.new-tab-preview-card.is-locked')).toBeVisible({ timeout: 5000 });
    await expect(page.locator('.new-tab-dialog')).not.toContainText('TOP_SECRET_MARKER_ALPHA');
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
