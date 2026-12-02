import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('opens Notion-style settings and pairs an encrypted sync room', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const secondDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-p2p-'));
  let app: ElectronApplication | undefined;
  let secondApp: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.waitForSelector('.settings-modal');
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await expect(page.locator('#workspace-name')).toHaveValue('My workspace');
    await page.screenshot({ path: '.impeccable/review/settings-general.png', fullPage: true });
    await page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Peer-to-peer sync', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Create private room', exact: true }).click();
    await expect(page.getByAltText('AL-Dafter private sync pairing QR code')).toBeVisible();
    const pairingCode = (await page.locator('.pairing-details code').last().textContent()) ?? '';
    expect(pairingCode).toMatch(/^ADP2P1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
    await page.screenshot({ path: '.impeccable/review/settings-sync.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '.impeccable/review/settings-sync-mobile.png', fullPage: true });
    await expect.poll(() => page.evaluate(async () => {
      const settings = await window.alDafter.settings.get<{ p2pRoomId?: string; p2pEncryptionKey?: string }>('app-settings', {});
      return Boolean(settings.p2pRoomId && settings.p2pEncryptionKey);
    })).toBe(true);

    const second = await launch(secondDir);
    secondApp = second.app;
    await openSettings(second.page);
    await second.page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await second.page.locator('#p2p-pairing-code').fill(pairingCode);
    await second.page.getByRole('button', { name: 'Pair securely', exact: true }).click();
    await expect(second.page.getByAltText('AL-Dafter private sync pairing QR code')).toBeVisible();
    await expect(second.page.locator('.pairing-details')).toContainText(pairingCode.slice(0, pairingCode.indexOf('.', 8)));
    await secondApp.close();
    secondApp = undefined;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'General', exact: true }).click();
    const phoneSettings = Vault.open(dataDir);
    phoneSettings.mergeSetting('app-settings', { workspaceName: 'Phone workspace' }, { workspaceName: 'My workspace', theme: 'dark' });
    phoneSettings.close();
    await expect(page.locator('#workspace-name')).toHaveValue('Phone workspace');
    await page.locator('#workspace-name').fill('Desktop workspace');
    await page.locator('#workspace-name').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get<{ workspaceName: string }>('app-settings', { workspaceName: '' })).workspaceName))
      .toBe('Desktop workspace');
    const otherSettings = Vault.open(dataDir);
    otherSettings.mergeSetting('app-settings', { theme: 'light' }, { workspaceName: 'My workspace', theme: 'dark' });
    otherSettings.close();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('#workspace-name')).toHaveValue('Desktop workspace');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.locator('.settings-modal')).toHaveCount(0);
  } finally {
    await secondApp?.close();
    await app?.close();
    removeTestDir(dataDir);
    removeTestDir(secondDir);
  }
});

test('syncs pages between two Electron peers over encrypted WebRTC', async () => {
  test.setTimeout(90_000);
  const firstDir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-first-'));
  const secondDir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-second-'));
  let firstApp: ElectronApplication | undefined;
  let secondApp: ElectronApplication | undefined;
  try {
    const first = await launch(firstDir);
    firstApp = first.app;
    await first.page.evaluate(async () => {
      const page = await window.alDafter.pages.create({ title: 'P2P source page', icon: 'file-text' });
      await window.alDafter.blocks.insert(page.page.id, [{ kind: 'paragraph', content: '<p>Encrypted peer content</p>' }]);
    });
    await openSettings(first.page);
    await first.page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await first.page.getByRole('button', { name: 'Create private room', exact: true }).click();
    const pairingCode = (await first.page.locator('.pairing-details code').last().textContent()) ?? '';
    await first.page.getByRole('button', { name: 'Close settings', exact: true }).click();

    const second = await launch(secondDir);
    secondApp = second.app;
    await openSettings(second.page);
    await second.page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await second.page.locator('#p2p-pairing-code').fill(pairingCode);
    await second.page.getByRole('button', { name: 'Pair securely', exact: true }).click();
    await second.page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await expect(second.page.locator('.page-tree-row').filter({ hasText: 'P2P source page' })).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => second.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const page = pages.find((item) => item.title === 'P2P source page');
      if (!page) return '';
      const detail = await window.alDafter.pages.get(page.id);
      return detail.blocks[0]?.content ?? '';
    }), { timeout: 45_000 }).toContain('Encrypted peer content');

    await second.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const page = pages.find((item) => item.title === 'P2P source page');
      if (page) await window.alDafter.pages.update(page.id, { title: 'P2P edited page', expectedRevision: page.revision });
    });
    await expect(first.page.locator('.page-tree-row').filter({ hasText: 'P2P edited page' })).toBeVisible({ timeout: 45_000 });
  } finally {
    await secondApp?.close();
    await firstApp?.close();
    removeTestDir(firstDir);
    removeTestDir(secondDir);
  }
});

test('retries a failed live workspace refresh instead of freezing stale data', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_PAGE_LIST_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?refresh-failure-test'));
    const external = Vault.open(dataDir);
    external.createPage({ title: 'Appears after refresh retry', icon: '📄' });
    external.close();
    await expect(page.locator('.page-tree-row').filter({ hasText: 'Appears after refresh retry' })).toBeVisible({ timeout: 12000 });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
