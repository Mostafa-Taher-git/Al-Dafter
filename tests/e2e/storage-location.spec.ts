import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

test('Desktop Settings -> General exposes Storage & installation location on Desktop and hides it on Mobile', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-storage-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('.app-shell');

    // Verify preload API returns accurate DesktopStorageInfo
    const info = await page.evaluate(async () => window.alDafter.desktop?.getStorageInfo?.());
    expect(info).toBeTruthy();
    expect(info!.dataDir).toBe(dataDir);
    expect(info!.envOverride).toBe(true);
    expect(info!.installDir.length).toBeGreaterThan(0);
    expect(info!.databaseSizeBytes).toBeGreaterThan(0);

    // Open Settings -> General
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    const settingsModal = page.locator('.settings-modal');
    await expect(settingsModal).toBeVisible();
    await settingsModal.locator('.settings-nav').getByRole('button', { name: 'General', exact: true }).click();

    // Storage & installation card renders cleanly on Desktop
    const card = settingsModal.locator('.storage-location-card');
    await expect(card).toBeVisible();
    await expect(card.getByText('Workspace data folder')).toBeVisible();
    await expect(card.getByText('App installation folder')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Open folder' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Move to another drive…' })).toBeDisabled(); // env override in E2E
    await expect(card.getByRole('button', { name: 'Open install folder' })).toBeVisible();

    // Zero horizontal overflow at 1280 and 480
    for (const width of [1280, 480]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }

    // Mobile runtime does NOT show desktop drive/installation picker
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { window.localStorage.setItem('al-dafter:platform-override', 'mobile'); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Open sidebar' }).click();
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    const mobileSettings = page.locator('.settings-modal');
    await expect(mobileSettings).toBeVisible();
    await mobileSettings.getByRole('button', { name: 'Open settings navigation' }).click();
    await mobileSettings.locator('.settings-nav').getByRole('button', { name: 'General', exact: true }).click();
    await expect(mobileSettings.locator('.storage-location-card')).toHaveCount(0);

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
