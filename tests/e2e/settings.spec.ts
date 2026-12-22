import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openFirstPage, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database } from './helpers.js';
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
    for (const section of ['Profile & local', 'Preferences', 'Notifications', 'Help & shortcuts', 'General', 'Sidebar', 'Import', 'Emoji', 'Album', 'AL-Dafter MCP', 'Sync & devices', 'Updates']) {
      await page.getByRole('button', { name: section, exact: true }).click();
      await expect(page.locator('.settings-content-header h2')).toHaveText(section);
    }
    // Mobile navigation segment runs on the mobile runtime (same vault).
    await app.close();
    const launchedMobile = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launchedMobile.app;
    const mobilePage = launchedMobile.page;
    await mobilePage.setViewportSize({ width: 390, height: 844 });
    await mobilePage.locator('[aria-label="Open sidebar"]:visible').first().click();
    await openSettings(mobilePage);
    const navigation = mobilePage.getByRole('complementary', { name: 'Settings navigation' });
    await expect(navigation).toHaveAttribute('inert', '');
    await mobilePage.getByRole('button', { name: 'Open settings navigation' }).click();
    await expect(navigation).not.toHaveAttribute('inert', '');
    await mobilePage.getByRole('button', { name: 'General', exact: true }).click();
    await expect(mobilePage.locator('.settings-content-header h2')).toBeFocused();
    await mobilePage.getByRole('button', { name: 'Open settings navigation' }).click();
    await mobilePage.keyboard.press('Escape');
    await expect(mobilePage.locator('.settings-modal')).toBeVisible();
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

test('Workspace Emoji settings and IconPicker Custom section share synced uploaded emojis everywhere', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
      'base64',
    );

    // 1. Settings → Workspace → Emoji (no multi-user "Added by" or "Limit to workspace owners")
    await openSettings(page);
    await page.getByRole('button', { name: 'Emoji', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Emoji');
    await expect(page.getByText('Added by')).toHaveCount(0);
    await expect(page.getByText(/workspace owners/i)).toHaveCount(0);
    await expect(page.locator('.emoji-count')).toHaveText('0 emojis');

    await page.getByRole('button', { name: 'Add emoji', exact: true }).click();
    await page.getByLabel('Choose custom emoji image').setInputFiles({
      name: 'icons8-playstation-94.png',
      mimeType: 'image/png',
      buffer: pngBytes,
    });
    await expect(page.locator('#workspace-emoji-name')).toHaveValue('icons8-playstation-94');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.emoji-count')).toHaveText('1 emoji');
    await expect(page.locator('.emoji-table tbody tr')).toHaveCount(1);
    await expect(page.locator('.emoji-table')).toContainText('icons8-playstation-94');

    // Rename via ••• menu
    await page.getByRole('button', { name: 'More actions for icons8-playstation-94' }).click();
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const renameInput = page.getByLabel('Rename icons8-playstation-94');
    await renameInput.fill('playstation');
    await renameInput.press('Enter');
    await expect(page.locator('.emoji-table')).toContainText('playstation');

    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await openFirstPage(page);

    // 2. IconPicker Custom section shows uploaded emoji + circular + uploader
    await page.locator('.editor-header').hover();
    const addIconBtn = page.getByRole('button', { name: 'Add icon', exact: true });
    if (await addIconBtn.count() > 0) await addIconBtn.click();
    else await page.getByRole('button', { name: 'Change page icon' }).click();
    const picker = page.getByRole('dialog', { name: 'Choose page icon' });
    await expect(picker).toBeVisible();
    await expect(picker.locator('.icon-picker-custom-section')).toBeVisible();
    await expect(picker.locator('.icon-picker-custom-add')).toBeVisible();
    await picker.locator('.icon-picker-custom-section').getByRole('gridcell', { name: 'playstation', exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.page-icon-button img')).toBeVisible();

    // 3. Uploading from IconPicker's + button saves to workspace Custom emojis too
    await page.getByRole('button', { name: 'Change page icon' }).click();
    await page.locator('.icon-picker-custom-add').click();
    await page.getByLabel('Upload custom emoji image').setInputFiles({
      name: 'xbox-logo.png',
      mimeType: 'image/png',
      buffer: pngBytes,
    });
    await expect(page.getByLabel('Custom emoji name')).toHaveValue('xbox-logo');
    await page.getByRole('dialog', { name: 'Choose page icon' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Choose page icon' })).toHaveCount(0);

    // 4. Callout block picker lists and renders custom emojis
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/callout');
    await page.locator('.notion-slash-item').filter({ hasText: 'Callout' }).first().click();
    await page.locator('.callout-icon').first().click();
    await page.locator('.callout-picker-custom').getByRole('button', { name: 'playstation', exact: true }).click();
    await expect(page.locator('.callout-icon img').first()).toBeVisible();

    // 5. P2P snapshot includes both customEmoji entries and their asset binary
    const synced = await page.evaluate(async () => {
      const snap = await window.alDafter.p2p.snapshot();
      return {
        names: (snap.customEmoji ?? []).map((item) => item.name).sort(),
        assetCount: (snap.assets ?? []).length,
      };
    });
    expect(synced.names).toEqual(['playstation', 'xbox-logo']);
    expect(synced.assetCount).toBeGreaterThanOrEqual(1);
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


test('cover album records uploads and links, reuses them, renames, deletes and syncs in the snapshot', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64');
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Album source' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Album source');

    // Upload a cover from the picker: it is saved in the album.
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    const cover = page.getByRole('dialog', { name: 'Page cover' });
    await cover.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload cover image').setInputFiles({ name: 'sunset.png', mimeType: 'image/png', buffer: image });
    await expect(page.locator('.page-cover-image')).toBeVisible();
    await page.locator('.page-cover').hover();
    await page.locator('.cover-actions button').filter({ hasText: 'Change' }).click();
    await cover.getByRole('tab', { name: 'Album', exact: true }).click();
    await expect(cover.locator('.cover-album-item')).toHaveCount(1);

    // The Album panel in Settings shows it.
    await page.keyboard.press('Escape');
    await openSettings(page);
    await page.getByRole('button', { name: 'Album', exact: true }).click();
    await expect(page.locator('.workspace-album-panel')).toContainText('1 cover');
    const firstCard = page.locator('.album-panel-card').first();
    await expect(firstCard).toBeVisible();
    // Rename through the ••• menu.
    await firstCard.getByRole('button', { name: /More actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
    const renameInput = page.getByLabel(/Cover name/);
    await renameInput.fill('Sunset cover');
    await renameInput.press('Enter');
    await expect(page.locator('.album-panel-card').first()).toContainText('Sunset cover');
    // The album is persisted in workspace settings (merged into the P2P snapshot by the sync engine; see p2p-conflicts.test.ts).
    expect(await page.evaluate(async () => ((await window.alDafter.settings.get('app-settings', {} as { coverAlbum?: unknown[] })).coverAlbum?.length ?? 0))).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // A linked cover is saved too.
    await page.locator('.page-cover').hover();
    await page.locator('.cover-actions button').filter({ hasText: 'Change' }).click();
    await cover.getByRole('tab', { name: 'Link', exact: true }).click();
    await cover.getByLabel('Cover image link').fill('https://images.example.com/linked-cover.png');
    await cover.getByRole('button', { name: 'Apply', exact: true }).click();
    await page.locator('.page-cover').hover();
    await page.locator('.cover-actions button').filter({ hasText: 'Change' }).click();
    await cover.getByRole('tab', { name: 'Album', exact: true }).click();
    await expect(cover.locator('.cover-album-item')).toHaveCount(2);

    // Reuse a saved cover on another page.
    const secondId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Album target' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${secondId}"] .tree-page-link`).click();
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await cover.getByRole('tab', { name: 'Album', exact: true }).click();
    await cover.locator('.cover-album-item button').first().click();
    await expect(page.locator('.page-cover-image')).toBeVisible();

    // Deleting from the album panel works.
    await openSettings(page);
    await page.getByRole('button', { name: 'Album', exact: true }).click();
    const before = await page.locator('.album-panel-card').count();
    await page.locator('.album-panel-card').first().getByRole('button', { name: /More actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect.poll(() => page.locator('.album-panel-card').count()).toBe(before - 1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

