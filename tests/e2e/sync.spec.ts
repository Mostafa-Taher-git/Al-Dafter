import { test, expect, mkdtempSync, tmpdir, join, Vault, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';
import { startLocalSignalingServer } from './local-signaling.js';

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
    await page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Peer-to-peer sync', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Create private room', exact: true }).click();
    await expect(page.getByAltText('AL-Dafter private sync pairing QR code')).toBeVisible();
    const pairingCode = (await page.locator('.pairing-details code').last().textContent()) ?? '';
    expect(pairingCode).toMatch(/^ADP2P1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/);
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

test('syncs large multi-page workspaces over encrypted WebRTC using a local signaling server, without duplicating starter pages, and catches up after reconnect', async () => {
  test.setTimeout(120_000);
  const signaling = await startLocalSignalingServer();
  const firstDir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-first-'));
  const secondDir = mkdtempSync(join(tmpdir(), 'al-dafter-p2p-second-'));
  let firstApp: ElectronApplication | undefined;
  let secondApp: ElectronApplication | undefined;
  try {
    const first = await launch(firstDir);
    firstApp = first.app;
    const starterCount = await first.page.evaluate(async () => (await window.alDafter.pages.list(false)).filter((p) => !p.hiddenInTree).length);

    // Seed 40 additional pages (~300 KB total payload > WebRTC 256 KB SCTP cap) + target page.
    await first.page.evaluate(async (sigUrl: string) => {
      await window.alDafter.settings.merge('app-settings', { p2pSignalingUrls: [sigUrl] }, {});
      const page = await window.alDafter.pages.create({ title: 'P2P source page', icon: 'file-text' });
      await window.alDafter.blocks.insert(page.page.id, [{ kind: 'paragraph', content: '<p>Encrypted peer content</p>' }]);
      for (let i = 0; i < 40; i += 1) {
        const extra = await window.alDafter.pages.create({ title: `Large Sync Batch ${i}`, icon: '📄' });
        await window.alDafter.blocks.insert(extra.page.id, [{
          kind: 'paragraph',
          content: `<p>${`Batch ${i} payload chunk `.repeat(320)}</p>`,
        }]);
      }
    }, signaling.url);
    await openSettings(first.page);
    await first.page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await first.page.getByRole('button', { name: 'Create private room', exact: true }).click();
    const pairingCode = (await first.page.locator('.pairing-details code').last().textContent()) ?? '';
    await first.page.getByRole('button', { name: 'Close settings', exact: true }).click();

    const second = await launch(secondDir);
    secondApp = second.app;
    await second.page.evaluate(async (sigUrl: string) => {
      await window.alDafter.settings.merge('app-settings', { p2pSignalingUrls: [sigUrl] }, {});
    }, signaling.url);
    await openSettings(second.page);
    await second.page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await second.page.locator('#p2p-pairing-code').fill(pairingCode);
    await second.page.getByRole('button', { name: 'Pair securely', exact: true }).click();
    await second.page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // 1) Initial large-workspace sync (> 300 KB) converges cleanly with ZERO duplicate starter pages.
    await expect.poll(() => second.page.evaluate(async () => {
      const pages = (await window.alDafter.pages.list(false)).filter((p) => !p.hiddenInTree);
      return {
        count: pages.length,
        hasSource: pages.some((p) => p.title === 'P2P source page'),
        hasBatch39: pages.some((p) => p.title === 'Large Sync Batch 39'),
      };
    }), { timeout: 60_000 }).toEqual({
      count: starterCount + 41,
      hasSource: true,
      hasBatch39: true,
    });

    await expect.poll(() => second.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const page = pages.find((item) => item.title === 'P2P source page');
      if (!page) return '';
      const detail = await window.alDafter.pages.get(page.id);
      return detail.blocks[0]?.content ?? '';
    }), { timeout: 30_000 }).toContain('Encrypted peer content');

    // 2) Live edit on Peer B propagates back to Peer A.
    await second.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const page = pages.find((item) => item.title === 'P2P source page');
      if (page) await window.alDafter.pages.update(page.id, { title: 'P2P edited page', expectedRevision: page.revision });
    });
    await expect.poll(() => first.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      return pages.some((item) => item.title === 'P2P edited page');
    }), { timeout: 30_000 }).toBe(true);

    // 3) Peer B closes -> Peer A creates a new page -> Peer B reopens and catches up cleanly!
    await secondApp.close();
    secondApp = undefined;

    await first.page.evaluate(async () => {
      const offlinePage = await window.alDafter.pages.create({ title: 'After Reconnect Page', icon: '🔁' });
      await window.alDafter.blocks.insert(offlinePage.page.id, [{ kind: 'paragraph', content: '<p>Arrived after reconnect</p>' }]);
    });

    const secondReopened = await launch(secondDir);
    secondApp = secondReopened.app;
    await expect.poll(() => secondReopened.page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const found = pages.find((item) => item.title === 'After Reconnect Page');
      if (!found) return '';
      const detail = await window.alDafter.pages.get(found.id);
      return detail.blocks[0]?.content ?? '';
    }), { timeout: 45_000 }).toContain('Arrived after reconnect');
  } finally {
    await secondApp?.close();
    await firstApp?.close();
    await signaling.close();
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
