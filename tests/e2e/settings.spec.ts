import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

test('opens every Settings section and keeps mobile navigation accessible', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await expect(page.getByRole('button', { name: 'Account', exact: true })).toHaveCount(0);
    for (const section of ['Profile & local', 'Preferences', 'Notifications', 'General', 'Sidebar', 'Import', 'AL-Dafter MCP', 'Sync & devices', 'Updates']) {
      await page.getByRole('button', { name: section, exact: true }).click();
      await expect(page.locator('.settings-content-header h2')).toHaveText(section);
    }
    // Bug D: no invented `Emoji` Connections tab.
    await expect(page.getByRole('button', { name: 'Emoji', exact: true })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    const navigation = page.getByRole('complementary', { name: 'Settings navigation' });
    await expect(navigation).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Open settings navigation' }).click();
    await expect(navigation).not.toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toBeFocused();
    await page.getByRole('button', { name: 'Open settings navigation' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.settings-modal')).toBeVisible();
    await expect(navigation).toHaveAttribute('inert', '');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('imports CSV identifiers without losing leading zeros or large integers', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'precise.csv', mimeType: 'text/csv',
      buffer: Buffer.from('code,amount\n00123,9007199254740993\n', 'utf8'),
    });
    await expect(page.locator('.toast.notice')).toContainText('Import finished');
    const imported = await page.evaluate(async () => {
      const databases = await window.alDafter.databases.list();
      const database = databases.find((item) => item.name === 'precise')!;
      const detail = await window.alDafter.databases.get(database.id);
      return detail.rows[0]?.cells;
    });
    expect(imported?.title).toBe('00123');
    expect(imported?.['column-2']).toBe('9007199254740993');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('imports HTML files as pages (A→Z Letter H — HTML import)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'letter-h.html', mimeType: 'text/html',
      buffer: Buffer.from('<html><head><title>HTML import page</title></head><body><h1>Section one</h1><p>Imported paragraph.</p></body></html>', 'utf8'),
    });
    await expect(page.locator('.toast.notice')).toContainText('Import finished');
    const imported = await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const page = pages.find((item) => item.title === 'HTML import page' || item.title.includes('letter-h'));
      if (!page) return null;
      const detail = await window.alDafter.pages.get(page.id);
      return { title: page.title, blocks: detail.blocks.map((block) => block.content).join(' | ') };
    });
    expect(imported?.title).toBe('HTML import page');
    expect(imported?.blocks).toContain('Section one');
    expect(imported?.blocks).toContain('Imported paragraph');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('restores a failed profile draft and allows a successful retry', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_SETTINGS_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?settings-failure-test'));
    await openSettings(page);
    await page.getByRole('button', { name: 'Profile & local', exact: true }).click();
    const name = page.locator('#local-profile-name');
    await name.fill('Failed name');
    await name.press('Enter');
    await expect(page.locator('.toast.error')).toContainText('Temporary settings save failure');
    await expect(name).toHaveValue('Local user');
    await name.fill('Retry name');
    await name.press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get<{ profileName: string }>('app-settings', { profileName: '' })).profileName)).toBe('Retry name');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('retries settings polling after a local save overlaps an external commit', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_SETTINGS_MERGE_DELAY_MS: '1500' });
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await page.clock.install();
    await page.evaluate(() => history.replaceState(null, '', '?settings-race-test'));
    await page.locator('#workspace-name').fill('Local workspace');
    await page.locator('#workspace-name').press('Enter');
    await page.waitForTimeout(100);
    await page.clock.fastForward(2000);
    const external = Vault.open(dataDir);
    external.mergeSetting('app-settings', { profileName: 'External profile' }, { profileName: 'Local user' });
    external.close();
    await page.waitForTimeout(1600);
    await page.clock.fastForward(2000);
    await expect(page.locator('.settings-nav-profile strong')).toHaveText('External profile');
    await expect(page.locator('#workspace-name')).toHaveValue('Local workspace');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('removed invented Emoji Connections tab in Settings (Bug D)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_SETTINGS_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?settings-failure-test'));
    await openSettings(page);
    // No invented `Emoji` tab in CONNECTIONS; Connections holds only real integrations.
    await expect(page.getByRole('button', { name: 'Emoji', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sync & devices', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'AL-Dafter MCP', exact: true })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 imports formatted pages atomically and exposes HTML and PDF export', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.import({
        title: 'Imported formatted page',
        icon: '📝',
        blocks: [
          { kind: 'heading2', content: '<p>Imported heading</p>' },
          { kind: 'paragraph', content: '<p><strong>Bold</strong> and <em>italic</em></p>' },
          { kind: 'equation', data: { expression: 'x^2' } },
        ],
      });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Imported formatted page' }).locator('.tree-page-link').click();
    await expect(page.locator('h2.bn-inline-content')).toContainText('Imported heading');
    await expect(page.locator('p.bn-inline-content strong')).toHaveText('Bold');
    await expect(page.locator('.equation-preview .katex')).toBeVisible();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    await expect(page.getByRole('button', { name: /HTML/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /PDF/ })).toBeVisible();
    await page.evaluate(() => {
      const exports: string[] = [];
      Object.defineProperty(window, '__phase2Exports', { value: exports });
      const createObjectURL = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (blob: Blob): string => {
        void blob.text().then((text) => exports.push(text));
        return createObjectURL(blob);
      };
    });
    await page.getByRole('button', { name: /HTML/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __phase2Exports: string[] }).__phase2Exports.length)).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __phase2Exports: string[] }).__phase2Exports.at(-1))).toContain('<!doctype html>');
    await page.getByRole('button', { name: /Markdown/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __phase2Exports: string[] }).__phase2Exports.length)).toBeGreaterThan(1);
    expect(await page.evaluate(() => (window as unknown as { __phase2Exports: string[] }).__phase2Exports.at(-1))).toContain('# Imported formatted page');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 imports Markdown formatting lists and equations through Settings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'phase2-import.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from('# Imported title\n\n**Bold** and *italic*\n\n- First\n- Second\n\n- [x] Done\n\n$$\nx^2\n$$'),
    });
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      return pages.some((item) => item.title === 'phase2-import');
    })).toBe(true);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'phase2-import' }).locator('.tree-page-link').click();
    await expect(page.locator('h1.bn-inline-content')).toContainText('Imported title');
    await expect(page.locator('p.bn-inline-content strong')).toHaveText('Bold');
    await expect(page.locator("[data-content-type='bulletListItem']")).toHaveCount(2);
    await expect(page.locator("[data-content-type='checkListItem']")).toHaveCount(1);
    await expect(page.locator('.equation-preview .katex')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
