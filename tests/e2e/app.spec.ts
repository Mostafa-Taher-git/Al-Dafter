import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { _electron as electron, chromium, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { Vault } from '../../src/shared/data/vault.js';

async function launch(
  dataDir: string,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.'],
    cwd: process.cwd(),
    env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ...extraEnv },
  });
  const page = await app.firstWindow();
  await page.waitForSelector('.app-shell');
  return { app, page };
}

function silentWavDataUrl(): string {
  const wav = Buffer.alloc(46);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2, 40);
  return `data:audio/wav;base64,${wav.toString('base64')}`;
}

async function seedSprint5Database(page: Page): Promise<string> {
  const databaseId = await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Sprint 5 DB',
      pageId: null,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 280 },
        { id: 'status', name: 'Status', type: 'status', options: ['High', 'Low'] },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'High' }, { icon: '📄' });
    await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Low' }, { icon: '📄' });
    return database.id;
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  return databaseId;
}

test('creates, edits, and persists an Arabic page without login or AI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);

    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('Untitled');
    await page.locator('.editor-title').fill('مسودة الفكرة');
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');

    const firstBlock = page.locator('.block-editor').first();
    await firstBlock.fill('هذه فكرة عربية محفوظة محليًا.');
    await firstBlock.press('Enter');
    await expect(page.locator('.page-block')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => item.title === 'مسودة الفكرة');
      if (!target) return '';
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks.map((block) => block.content).join('');
    })).toContain('هذه فكرة عربية محفوظة محليًا.');

    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.page-tree-row').filter({ hasText: 'مسودة الفكرة' }).locator('.tree-page-link').click();
    await expect(reopened.page.locator('.editor-title')).toHaveValue('مسودة الفكرة');
    await expect(reopened.page.locator('.block-editor').first()).toContainText('هذه فكرة عربية محفوظة محليًا.');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('makes the page canvas seamless without an Add block button or editing outline', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.getByRole('button', { name: 'Add a block', exact: true })).toHaveCount(0);
    const body = page.locator('.editor-page');
    await body.click({ position: { x: 100, y: 400 } });
    const first = page.locator('.block-editor').first();
    await expect(first).toBeFocused();
    await first.fill('Typed from the page canvas');
    await first.press('Enter');
    const second = page.locator('.block-editor').nth(1);
    await expect(second).toBeFocused();
    await second.fill('Enter created the next block');
    await body.click({ position: { x: 100, y: 650 } });
    const third = page.locator('.block-editor').nth(2);
    await expect(third).toBeFocused();
    expect(await third.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('none');
    await expect(page.getByRole('button', { name: 'Add a block', exact: true })).toHaveCount(0);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('opens multiple pages in tabs and reopens the sidebar from the top-bar logo', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page).toHaveTitle('AL-Dafter');
    await expect(page.locator('.workspace-tab')).toHaveCount(2);
    await expect(page.getByRole('button', { name: /View all|Show less/ })).toHaveCount(0);
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.workspace-tab')).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
    const ideasTab = page.getByRole('tab', { name: /Ideas/ });
    await ideasTab.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'New tab', exact: true }).click();
    await expect(page.locator('.workspace-tab')).toHaveCount(4);
    await expect(page.locator('.editor-title')).toHaveValue('Untitled');
    await page.locator('.editor-title').press('Enter');
    const draft = page.locator('.block-editor').first();
    await draft.fill('Draft survives tab switching');
    await ideasTab.click();
    await page.locator('.workspace-tab-select').filter({ hasText: 'Untitled' }).click();
    await expect(draft).toContainText('Draft survives tab switching');
    await page.getByRole('button', { name: 'Close Untitled tab', exact: true }).click();
    await expect(page.locator('.workspace-tab')).toHaveCount(3);
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');

    const databaseVault = Vault.open(dataDir);
    databaseVault.createDatabase({ name: 'Standalone tabs', pageId: null });
    databaseVault.close();
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Standalone tabs' });
    await expect(databaseRow).toBeVisible();
    await databaseRow.click();
    await expect(page.locator('.database-view')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Standalone tabs/ })).toHaveAttribute('aria-selected', 'true');
    await ideasTab.click();
    await page.getByRole('button', { name: 'Close Ideas tab', exact: true }).click();
    await expect(page.locator('.database-view')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Standalone tabs/ })).toHaveAttribute('aria-selected', 'true');

    await page.locator('.profile-button').click();
    await expect(page.getByRole('menu', { name: 'Workspace menu' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Settings', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Customize sidebar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Workspace menu' })).toHaveCount(0);
    await expect(page.locator('.sidebar')).toBeVisible();
    await page.locator('.profile-button').click();
    await page.getByRole('menuitem', { name: 'Customize sidebar', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Sidebar');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('matches Notion shell geometry, sidebar peek, page actions, and Quick Find', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1151, height: 793 });
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(270);
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(270);
    await expect(page.locator('.sidebar-resizer')).toHaveCSS('width', '12px');

    await page.locator('.sidebar-resizer').focus();
    for (let index = 0; index < 10; index += 1) await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    const resizerBox = await page.locator('.sidebar-resizer').boundingBox();
    await page.mouse.move(resizerBox!.x + 6, 300);
    await page.mouse.down();
    await page.mouse.move(resizerBox!.x + 156, 300, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(430);

    await page.keyboard.press('Control+\\');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(0);
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(0);
    await page.getByRole('button', { name: 'Lock sidebar open', exact: true }).hover();
    await expect.poll(() => page.locator('.sidebar-content').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await page.getByRole('button', { name: 'Lock sidebar open', exact: true }).click();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(430);

    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await page.getByRole('button', { name: 'Add to Favorites', exact: true }).click();
    await expect(page.locator('.sidebar-favorites-section')).toContainText('Ideas');
    await page.getByRole('button', { name: 'Remove from Favorites', exact: true }).click();
    await expect(page.locator('.sidebar-favorites-section')).toHaveCount(0);

    const ideasRow = page.locator('.page-tree-row').filter({ hasText: 'Ideas' });
    await ideasRow.hover();
    await ideasRow.getByRole('button', { name: 'Delete, duplicate, and more for Ideas', exact: true }).click();
    const pageMenu = page.getByRole('menu', { name: 'Ideas actions' });
    await expect(pageMenu.getByRole('menuitem', { name: 'Duplicate', exact: true })).toBeVisible();
    await expect(pageMenu.getByRole('menuitem', { name: 'Add to Favorites', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(pageMenu.getByRole('menuitem', { name: 'Copy link', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    await expect(search).toBeVisible();
    await expect.poll(() => search.evaluate((el) => el.getBoundingClientRect().width)).toBe(1006);
    await expect(search).toHaveCSS('border-radius', '20px');
    await search.getByRole('textbox', { name: 'Search pages' }).fill('quick');
    await expect(page.getByRole('option').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toHaveAttribute('aria-activedescendant', /workspace-search-result-/);
    await page.keyboard.press('Escape');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('matches Notion page icons, covers, title focus, typography, and lock behavior', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1151, height: 793 });
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('Untitled');
    await page.locator('.editor-title').fill('Sprint 2 Audit');

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByLabel('Filter icons').fill('rocket');
    await page.getByRole('button', { name: 'Use Rocket icon', exact: true }).click();
    await expect.poll(() => page.locator('.editor-icon-wrap').evaluate((el) => el.getBoundingClientRect().width)).toBe(78);
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add icon', exact: true })).toBeAttached();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await page.locator('.cover-grid button').first().click();
    await expect.poll(() => page.locator('.page-cover').evaluate((el) => el.getBoundingClientRect().height)).toBe(237.890625);
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Reposition', exact: true }).click();
    const coverBox = await page.locator('.page-cover-image').boundingBox();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 80);
    await page.mouse.down();
    await page.mouse.move(coverBox!.x + 400, coverBox!.y + 150, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current?.coverPosition;
    })).not.toBe('center 50%');

    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload cover image').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await expect.poll(() => page.locator('.page-cover-image').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('data:image/png');
    await page.locator('.page-cover').hover();
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.page-cover')).toHaveCount(0);

    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('Body sample');
    await block.fill('');
    await page.locator('.editor-title').click();
    await page.locator('.editor-title').press('Enter');
    await expect(block).toBeFocused();
    await page.keyboard.press('Home');
    await page.keyboard.press('Backspace');
    await expect(page.locator('.editor-title')).toBeFocused();
    await expect(page.locator('.page-block')).toHaveCount(0);

    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Body sample');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    const appearance = page.getByRole('dialog', { name: 'Appearance and layout' });
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('17px');
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).lineHeight)).toBe('27.2px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('button', { name: /Mono/ }).click();
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('15px');
    await appearance.getByRole('button', { name: /Serif/ }).click();
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Appearance & layout', exact: true }).click();
    await appearance.getByRole('switch', { name: 'Small text' }).click();
    await appearance.getByRole('switch', { name: 'Full width' }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.editor-page')).toHaveClass(/small-text/);
    await expect(page.locator('.editor-page')).toHaveClass(/full-width/);
    await expect.poll(() => page.locator('.block-editor').first().evaluate((el) => getComputedStyle(el).fontSize)).toBe('14px');
    await expect.poll(() => page.locator('.editor-title').evaluate((el) => getComputedStyle(el).fontSize)).toBe('32px');

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('.locked-title')).toHaveText('Sprint 2 Audit');
    await expect(page.locator('.block-editor-static')).toHaveText('Body sample');
    await expect(page.locator('main [role="textbox"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: 'Appearance & layout', exact: true })).toBeDisabled();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('input.editor-title')).toBeEditable();

    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Sprint 2 Audit');
      return current ? { fontStyle: current.fontStyle, smallText: current.smallText, fullWidth: current.fullWidth, locked: current.locked } : null;
    })).toEqual({ fontStyle: 'serif', smallText: true, fullWidth: true, locked: false });
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('recovers from a failed page-tab open and allows retry', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_PAGE_OPEN_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?open-failure-test'));
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.home-view')).toBeVisible();
    await expect(page.locator('.toast.error')).toContainText('Temporary page open failure');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    const ideasTab = page.getByRole('tab', { name: /Ideas/ });
    await expect(ideasTab).toBeVisible();
    await ideasTab.click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('records initial Home in history before the first page is created', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const seed = Vault.open(dataDir);
    seed.close();
    const database = new DatabaseSync(join(dataDir, 'al-dafter-notion.sqlite'));
    database.exec('PRAGMA foreign_keys = OFF; DELETE FROM blocks; DELETE FROM comments; DELETE FROM database_rows; DELETE FROM databases; DELETE FROM pages; DELETE FROM app_meta;');
    database.close();
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await expect(page.locator('.home-view')).toBeVisible();
    await page.keyboard.press('Control+n');
    await expect(page.locator('.editor-title')).toHaveValue('Untitled');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Untitled');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('keeps history consistent when a delayed back navigation overlaps a new page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_PAGE_GET_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?dirty-refresh-test'));
    await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await page.locator('.page-tree-row').filter({ hasText: 'Work' }).locator('.tree-page-link').first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Work');
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Work');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('uploads a workspace image and manages multiple sidebar sections', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64');
    await page.getByLabel('Upload workspace image').setInputFiles({ name: 'workspace.png', mimeType: 'image/png', buffer: image });
    await expect(page.locator('.workspace-icon-preview img')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await page.getByRole('button', { name: 'Sidebar', exact: true }).click();
    await page.locator('#new-sidebar-group').fill('Research');
    await page.getByRole('button', { name: 'Add section', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Section name Research' })).toBeVisible();
    const research = page.locator('.sidebar-group-setting').filter({ has: page.getByRole('textbox', { name: 'Section name Research' }) });
    await research.getByText('Ideas', { exact: true }).click();
    await page.locator('#new-sidebar-group').fill('Work');
    await page.getByRole('button', { name: 'Add section', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Section name Work' })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Research pages' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Work pages' })).toBeVisible();
    await expect(page.locator('.profile-workspace-image')).toHaveAttribute('src', /^data:image\/png;base64,/);
    await expect(page.getByRole('button', { name: 'Comments', exact: true })).toHaveCount(1);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('types normally with slash blocks and opens linked pages from the graph', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/heading');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1280);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(800);
    await block.press('Enter');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);
    await block.fill('Typed normally');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks[0]?.kind + ':' + detail.blocks[0]?.content;
    })).toContain('heading1:Typed normally');
    await block.press('Enter');
    const linkedBlock = page.locator('.block-editor').nth(1);
    await linkedBlock.fill('/Ideas');
    await expect(page.locator('.block-menu.is-slash')).toBeVisible();
    await linkedBlock.press('Enter');
    await expect(linkedBlock.locator('a')).toHaveAttribute('href', /#page=/);
    await page.locator('.sidebar-nav').getByRole('button', { name: 'Graph', exact: true }).click();
    await expect(page.locator('.graph-summary')).toContainText('1 link');
    await page.getByRole('button', { name: 'Open page Ideas', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Ideas');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('matches Notion block shortcuts, typography, toggles, and code controls', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await expect(block).toHaveAttribute('data-placeholder', 'Press / to insert blocks');
    await block.fill('/'); await block.press('Enter');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-paragraph/);

    await block.fill('#'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').first()).toHaveClass(/block-heading1/);
    await expect.poll(() => block.evaluate((el) => getComputedStyle(el).fontSize)).toBe('30px');
    await block.fill('Heading one'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('##'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(1)).toHaveClass(/block-heading2/);
    await expect.poll(() => block.evaluate((el) => getComputedStyle(el).lineHeight)).toBe('31.2px');
    await block.press('Enter');

    block = page.locator('.block-editor').nth(2);
    await block.fill('-'); await page.keyboard.press('Space');
    await block.fill('Bullet one'); await block.press('Enter');
    block = page.locator('.block-editor').nth(3);
    await block.fill('Bullet two'); await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.find((item) => item.content.includes('Bullet two'))?.data.indent;
    })).toBe(1);
    await block.fill(''); await block.press('Enter');
    await expect(page.locator('.page-block').nth(3)).toHaveClass(/block-paragraph/);

    block = page.locator('.block-editor').nth(3);
    await block.fill('>'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(3)).toHaveClass(/block-quote/);
    await expect.poll(() => page.locator('.page-block').nth(3).evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe('3px');
    await block.press('Enter');

    block = page.locator('.block-editor').nth(4);
    await block.fill('# >'); await page.keyboard.press('Space');
    await expect(page.locator('.page-block').nth(4)).toHaveClass(/block-toggleHeading1/);
    await block.fill('Toggle heading'); await block.press('Enter');
    const nested = page.locator('.block-editor').nth(5);
    await nested.fill('Nested content');
    await page.locator('.page-block').nth(4).getByRole('button', { name: 'Collapse Toggle heading 1' }).click();
    await expect(nested).toBeHidden();
    await page.locator('.page-block').nth(4).getByRole('button', { name: 'Expand Toggle heading 1' }).click();
    await expect(nested).toBeVisible();

    await page.locator('.editor-title').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    block = page.locator('.block-editor').last();
    await block.fill('/code'); await block.press('Enter');
    const codeBlock = page.locator('.code-block');
    await expect(codeBlock).toBeVisible();
    const codeEditor = codeBlock.locator('.code-editor');
    await codeEditor.fill('const value = 1;');
    await codeBlock.getByLabel('Code language').selectOption('JavaScript');
    await codeBlock.getByRole('button', { name: 'Wrap code' }).click();
    await codeEditor.click(); await page.keyboard.press('Tab');
    await expect.poll(() => codeEditor.evaluate((el) => el.innerHTML.includes('  ') || el.innerHTML.includes('&nbsp;'))).toBe(true);
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(codeEditor).not.toBeFocused();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const code = detail.blocks.find((item) => item.kind === 'code');
      return code ? { language: code.data.language, wrap: code.data.wrap, content: code.content } : null;
    })).toMatchObject({ language: 'JavaScript', wrap: true, content: 'const value = 1;' });
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('creates a board database from the slash command menu', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/board');
    await expect(page.locator('.block-menu.is-slash').getByRole('menuitem', { name: 'Board view', exact: true })).toBeVisible();
    await block.press('Enter');
    await expect(page.locator('.board-column')).toHaveCount(3);
    await expect(page.locator('.database-view')).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('creates, edits, resizes, and persists Notion-style columns', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/columns');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu.getByRole('menuitem', { name: '3 columns', exact: true })).toBeVisible();
    await menu.getByRole('menuitem', { name: '3 columns', exact: true }).click();
    await expect(page.locator('.column-list')).toBeVisible();
    await expect(page.locator('.block-column')).toHaveCount(3);
    const initialListBox = await page.locator('.column-list').boundingBox();
    const initialColumnBox = await page.locator('.block-column').first().boundingBox();
    const initialResizerBox = await page.getByRole('separator', { name: 'Resize columns' }).first().boundingBox();
    expect(initialListBox?.width).toBe(674);
    expect(initialColumnBox?.width).toBeCloseTo((674 - 46 * 2) / 3, 3);
    expect(initialResizerBox?.width).toBe(46);
    const firstColumn = page.locator('.block-column').first();
    await firstColumn.locator('.block-editor').fill('First column');
    await firstColumn.locator('.block-editor').press('Enter');
    await expect(firstColumn.locator('.block-editor')).toHaveCount(2);
    await expect(page.locator('.page-blocks > .block-paragraph')).toHaveCount(0);

    await page.getByRole('button', { name: 'Add column', exact: true }).click();
    await expect(page.locator('.block-column')).toHaveCount(4);
    const resizer = page.getByRole('separator', { name: 'Resize columns' }).first();
    await resizer.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const list = detail.blocks.find((item) => item.kind === 'columnList');
      return Array.isArray(list?.data.columns) ? list.data.columns.map((column) => Number((column as { width: unknown }).width)) : [];
    })).not.toEqual([25, 25, 25, 25]);

    const secondColumn = page.locator('.block-column').nth(1);
    await secondColumn.hover();
    await secondColumn.getByRole('button', { name: 'Delete column 2', exact: true }).click();
    await expect(page.locator('.block-column')).toHaveCount(3);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return {
        columns: detail.blocks.find((item) => item.kind === 'columnList')?.data.columns,
        first: detail.blocks.some((item) => item.content.includes('First column') && item.data.columnListId),
      };
    })).toMatchObject({ first: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const mobileColumns = await page.locator('.block-column').evaluateAll((columns) => columns.slice(0, 2).map((column) => column.getBoundingClientRect().x));
    expect(Math.abs(mobileColumns[0]! - mobileColumns[1]!)).toBeLessThan(1);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();
    await expect(page.locator('.column-add')).toHaveCount(0);
    await expect(page.getByRole('separator', { name: 'Resize columns' })).toHaveCount(0);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Lock page', exact: true }).click();

    const firstColumnBlock = page.locator('.block-column').first().locator('.page-block').first();
    await firstColumnBlock.hover();
    await firstColumnBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await firstColumnBlock.getByRole('menuitem', { name: 'Move to column', exact: true }).click();
    await firstColumnBlock.getByRole('menuitem', { name: 'Column 2', exact: true }).click();
    await expect(page.locator('.block-column').nth(1).locator('.block-editor').filter({ hasText: 'First column' })).toHaveCount(1);

    const list = page.locator('.block-columnList');
    await list.hover();
    await list.locator(':scope > .block-tools > .block-handle').click();
    await list.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.locator('.column-list')).toHaveCount(0);
    await expect(page.locator('.page-blocks > .block-paragraph').filter({ hasText: 'First column' })).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('moves blocks across columns and creates a column from a far-edge drop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/columns');
    await page.locator('.block-menu.is-slash').getByRole('menuitem', { name: '2 columns', exact: true }).click();
    await expect(page.locator('.block-column')).toHaveCount(2);
    const left = page.locator('.block-column').nth(0);
    const right = page.locator('.block-column').nth(1);
    await left.locator('.block-editor').fill('Left');
    await right.locator('.block-editor').fill('Right');
    await page.locator('.editor-page').click({ position: { x: 80, y: 600 } });
    const outside = page.locator('.page-blocks > .block-paragraph').last();
    await outside.locator('.block-editor').fill('Outside');
    await right.hover();
    const rightHandle = right.getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    await expect(rightHandle.locator('..')).toHaveCSS('opacity', '1');
    const leftBlockBox = await left.locator('.page-block').boundingBox();
    expect(leftBlockBox).not.toBeNull();
    const rightHandleBox = await rightHandle.boundingBox();
    expect(rightHandleBox).not.toBeNull();
    await page.mouse.move(rightHandleBox!.x + rightHandleBox!.width / 2, rightHandleBox!.y + rightHandleBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(leftBlockBox!.x + 80, leftBlockBox!.y + leftBlockBox!.height - 2, { steps: 10 });
    await page.mouse.up();
    await expect(left.locator('.block-editor')).toHaveCount(2);
    await expect(right.locator('.block-editor')).toHaveCount(0);

    await outside.hover();
    const outsideHandle = outside.getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    const listBox = await page.locator('.column-list').boundingBox();
    expect(listBox).not.toBeNull();
    await outsideHandle.dragTo(page.locator('.column-list'), { targetPosition: { x: listBox!.width - 2, y: 20 } });
    await expect(page.locator('.block-column')).toHaveCount(3);
    await expect(page.locator('.page-blocks > .block-paragraph').filter({ hasText: 'Outside' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const moved = detail.blocks.find((item) => item.content.includes('Outside'));
      const rightBlock = detail.blocks.find((item) => item.content.includes('Right'));
      return { outsideColumn: moved?.data.columnId, rightColumn: rightBlock?.data.columnId, columns: detail.blocks.find((item) => item.kind === 'columnList')?.data.columns };
    })).toMatchObject({ outsideColumn: expect.any(String), rightColumn: expect.any(String) });
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('creates persistent whiteboards, extra blocks, and threaded page comments', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/whiteboard');
    await expect(page.locator('.block-menu.is-slash')).toBeVisible();
    await block.press('Enter');
    const whiteboardBlock = page.locator('.block-whiteboard');
    await expect(whiteboardBlock).toBeVisible();
    await whiteboardBlock.hover();
    await whiteboardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await expect(whiteboardBlock.getByRole('menuitem', { name: 'Text', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(whiteboardBlock.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Rectangle', exact: true }).click();
    const canvas = await page.locator('.whiteboard-canvas').boundingBox();
    expect(canvas).not.toBeNull();
    await page.mouse.move(canvas!.x + 80, canvas!.y + 80);
    await page.mouse.down();
    await page.mouse.move(canvas!.x + 220, canvas!.y + 180, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('.whiteboard-element')).toHaveCount(1);
    await page.locator('.whiteboard-svg').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.locator('.whiteboard-element')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const board = detail.blocks.find((item) => item.kind === 'whiteboard');
      return Array.isArray(board?.data.elements) ? board.data.elements.length : 0;
    })).toBe(2);
    await page.evaluate(async (audioUrl) => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      await window.alDafter.blocks.insert(current.id, [
        { kind: 'heading4', content: '<p>Fourth heading</p>' },
        { kind: 'table', data: { rows: [['A', 'B'], ['C', 'D']] } },
        { kind: 'image', data: { url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', caption: 'Pixel' } },
        { kind: 'audio', data: { url: audioUrl, caption: 'Audio caption' } },
        { kind: 'embed', data: { url: 'https://example.com' } },
        { kind: 'toc' },
        { kind: 'equation', data: { expression: 'E = mc²' } },
        { kind: 'toggle', content: '<p>Toggle heading</p>', data: { collapsed: false } },
        { kind: 'paragraph', content: '<p>Nested text</p>', data: { indent: 1 } },
      ]);
    }, silentWavDataUrl());
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    const restored = reopened.page;
    await expect(restored.locator('.whiteboard-element')).toHaveCount(2);
    await expect(restored.locator('.block-heading4')).toBeVisible();
    await expect(restored.locator('.simple-table-block')).toBeVisible();
    await expect(restored.locator('.image-block img')).toBeVisible();
    await expect(restored.locator('.audio-block')).toBeVisible();
    await expect(restored.getByLabel('Audio caption', { exact: true })).toHaveValue('Audio caption');
    await expect.poll(() => restored.locator('.audio-block audio').evaluate((element) => (element as HTMLAudioElement).error?.code ?? 0)).toBe(0);
    await expect.poll(() => restored.locator('.audio-block audio').evaluate((element) => (element as HTMLAudioElement).readyState)).toBeGreaterThanOrEqual(1);
    await expect(restored.locator('.embed-block-preview')).toBeVisible();
    await expect(restored.locator('.toc-block')).toBeVisible();
    await expect(restored.locator('.equation-block')).toBeVisible();
    await expect(restored.locator('.block-toggle')).toBeVisible();
    const boardId = await restored.locator('.block-whiteboard').getAttribute('data-block-id');
    const boardBlock = restored.locator(`[data-block-id="${boardId}"]`);
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await boardBlock.getByRole('menuitem', { name: 'Text', exact: true }).click();
    await expect(boardBlock).toHaveClass(/block-paragraph/);
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await boardBlock.getByRole('menuitem', { name: 'Whiteboard', exact: true }).click();
    await expect(boardBlock.locator('.whiteboard-element')).toHaveCount(2);
    await restored.getByLabel('Equation expression', { exact: true }).fill('x = y + 1');
    await expect(restored.getByLabel('Equation expression', { exact: true })).toHaveValue('x = y + 1');
    await restored.getByLabel('Image caption', { exact: true }).fill('Local caption');
    await restored.locator('.image-block').hover();
    await restored.getByRole('button', { name: 'Align image right', exact: true }).click();
    await restored.getByRole('button', { name: 'Image size small', exact: true }).click();
    await expect(restored.locator('.image-block > img')).toHaveAttribute('style', /width: 50%/);
    await expect(restored.locator('.image-block')).toHaveClass(/align-right/);
    await expect.poll(() => restored.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      const image = detail.blocks.find((item) => item.kind === 'image');
      return image ? { caption: image.data.caption, align: image.data.align, width: image.data.width } : null;
    })).toEqual({ caption: 'Local caption', align: 'right', width: 50 });
    await restored.getByLabel('Web embed URL', { exact: true }).fill('https://example.org');
    await expect(restored.getByLabel('Web embed URL', { exact: true })).toHaveValue('https://example.org');
    await restored.getByRole('button', { name: 'Add comment', exact: true }).click();
    await restored.getByLabel('Add a comment', { exact: true }).fill('Root comment');
    await restored.getByRole('button', { name: 'Send comment', exact: true }).click();
    const root = restored.locator('.page-comment:not(.is-reply)').filter({ hasText: 'Root comment' }).first();
    await root.hover();
    await root.locator(':scope > .page-comment-body > .page-comment-actions').getByRole('button', { name: 'Comment actions', exact: true }).click();
    await root.getByRole('button', { name: 'Reply', exact: true }).click();
    await restored.getByLabel('Write a reply', { exact: true }).fill('Thread reply');
    await restored.getByRole('button', { name: 'Send reply', exact: true }).click();
    await expect(restored.getByText('Thread reply', { exact: true })).toBeVisible();
    await root.hover();
    await root.locator(':scope > .page-comment-body > .page-comment-actions').getByRole('button', { name: 'Comment actions', exact: true }).click();
    await root.getByRole('button', { name: 'Resolve', exact: true }).click();
    await expect(root.locator('.comment-resolved')).toBeVisible();
    await app.close();
    app = undefined;
    const commented = await launch(dataDir);
    app = commented.app;
    await expect(commented.page.getByText('Root comment', { exact: true })).toBeVisible();
    await expect(commented.page.getByText('Thread reply', { exact: true })).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('uses Notion-style block handles for duplicate, add-below, and keyboard dismissal', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const firstBlock = page.locator('.page-block').first();
    await firstBlock.locator('.block-editor').fill('Duplicate this block');
    await page.locator('.editor-title').click();
    await expect(firstBlock).toBeVisible();
    await firstBlock.hover();
    await firstBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await expect(firstBlock.getByRole('menu', { name: 'Block types' })).toBeVisible();
    await expect(firstBlock.getByRole('menuitem', { name: 'Text', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(firstBlock.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeFocused();
    await firstBlock.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.page-block')).toHaveCount(2);
    await expect(page.locator('.block-editor').filter({ hasText: 'Duplicate this block' })).toHaveCount(2);

    const duplicate = page.locator('.page-block').nth(1);
    await duplicate.hover();
    const addBelow = duplicate.getByRole('button', { name: 'Click to add below. Alt-click to add a block above', exact: true });
    const handle = duplicate.getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    const addBox = await addBelow.boundingBox();
    const handleBox = await handle.boundingBox();
    expect(addBox?.width).toBe(24);
    expect(handleBox?.width).toBe(18);
    expect(await addBelow.evaluate((el) => getComputedStyle(el).height)).toBe('24px');
    expect(await handle.evaluate((el) => getComputedStyle(el).height)).toBe('24px');
    expect(Math.abs((addBox?.y ?? 0) - (handleBox?.y ?? 0))).toBeLessThanOrEqual(1);
    await addBelow.click();
    await expect(page.locator('.page-block')).toHaveCount(3);
    await expect(page.locator('.block-editor').nth(2)).toBeFocused();

    await page.locator('.page-block').first().hover();
    await page.locator('.page-block').first().getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-block').first().getByRole('menu', { name: 'Block types' })).toHaveCount(0);
    await expect(page.locator('.page-block').first().getByRole('button', { name: 'Drag to move, click to open menu', exact: true })).toBeFocused();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.filter((block) => block.content.includes('Duplicate this block')).length;
    })).toBe(2);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('reorders blocks with Notion keyboard shortcuts and drag-and-drop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await block.fill('Alpha'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('Beta'); await block.press('Enter');
    block = page.locator('.block-editor').nth(2);
    await block.fill('Gamma');
    const topLevel = page.locator('.page-blocks > .page-block');
    await expect(topLevel).toHaveCount(3);
    await topLevel.nth(0).locator('.block-editor').press('Control+Shift+ArrowDown');
    await expect.poll(() => topLevel.locator('.block-editor').allTextContents()).toEqual(['Beta', 'Alpha', 'Gamma']);
    const targetBox = await topLevel.nth(2).boundingBox();
    expect(targetBox).not.toBeNull();
    await topLevel.nth(0).hover();
    const dragHandle = topLevel.nth(0).getByRole('button', { name: 'Drag to move, click to open menu', exact: true });
    await expect(dragHandle.locator('..')).toHaveCSS('opacity', '1');
    const handleBox = await dragHandle.boundingBox();
    expect(handleBox).not.toBeNull();
    await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetBox!.x + 100, targetBox!.y + targetBox!.height - 2, { steps: 8 });
    await expect(topLevel.nth(2)).toHaveClass(/is-drop-after/);
    await page.mouse.up();
    await expect.poll(() => topLevel.locator('.block-editor').allTextContents()).toEqual(['Alpha', 'Gamma', 'Beta']);
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.map((item) => item.content.replace(/<[^>]+>/g, ''));
    })).toEqual(['Alpha', 'Gamma', 'Beta']);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('formats, duplicates, transforms, and deletes a multi-block selection', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    let block = page.locator('.block-editor').first();
    await block.fill('Alpha'); await block.press('Enter');
    block = page.locator('.block-editor').nth(1);
    await block.fill('Beta'); await block.press('Enter');
    block = page.locator('.block-editor').nth(2);
    await block.fill('Gamma');
    const topLevel = page.locator('.page-blocks > .page-block');
    const selectBlocks = async (start: number, end: number): Promise<void> => {
      await page.evaluate(({ start, end }) => {
        const editors = Array.from(document.querySelectorAll<HTMLElement>('.page-blocks > .page-block > .block-editor'));
        const range = document.createRange();
        range.setStart(editors[start]!, 0);
        range.setEnd(editors[end]!, editors[end]!.childNodes.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }, { start, end });
    };
    await selectBlocks(0, 1);
    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    await expect(toolbar).toBeVisible();
    const toolbarBox = await toolbar.boundingBox();
    const panelBox = await toolbar.locator('.format-toolbar-panel').boundingBox();
    expect(toolbarBox?.width).toBe(224);
    expect(toolbarBox?.height).toBe(187);
    expect(panelBox?.width).toBe(192);
    expect(panelBox?.height).toBe(155);
    await toolbar.getByRole('button', { name: 'Bold', exact: true }).click();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.slice(0, 2).map((item) => /<(b|strong)>/.test(item.content));
    })).toEqual([true, true]);
    await expect(toolbar).toHaveAttribute('data-selected-count', '2');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('Alpha');
    await page.keyboard.press('Control+Shift+S');
    await page.keyboard.press('Control+E');
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.slice(0, 2).map((item) => item.content.includes('<code>') && /(line-through|<s>|<strike>|<del>)/.test(item.content));
    })).toEqual([true, true]);

    await toolbar.getByRole('button', { name: 'Duplicate selection', exact: true }).click();
    await expect(topLevel).toHaveCount(5);
    expect(await topLevel.locator('.block-editor').allTextContents()).toEqual(['Alpha', 'Alpha', 'Beta', 'Beta', 'Gamma']);
    await selectBlocks(0, 1);
    await toolbar.getByRole('button', { name: /Normal Text|Text/ }).click();
    await toolbar.getByRole('menuitem', { name: 'Heading 1', exact: true }).click();
    await expect(topLevel.nth(0)).toHaveClass(/block-heading1/);
    await expect(topLevel.nth(1)).toHaveClass(/block-heading1/);
    await selectBlocks(0, 1);
    await toolbar.getByRole('button', { name: 'Delete selection', exact: true }).click();
    await expect(topLevel).toHaveCount(3);
    expect(await topLevel.locator('.block-editor').allTextContents()).toEqual(['Beta', 'Beta', 'Gamma']);
    await page.evaluate(() => {
      const editor = document.querySelectorAll<HTMLElement>('.page-blocks > .page-block > .block-editor')[2]!;
      const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      if (!text) throw new Error('Text node missing');
      const range = document.createRange();
      range.setStart(text, 1);
      range.setEnd(text, 4);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await toolbar.getByRole('button', { name: 'Inline code', exact: true }).click();
    const gamma = topLevel.nth(2).locator('.block-editor');
    expect(await gamma.textContent()).toBe('Gamma');
    expect(await gamma.innerHTML()).toContain('<code>amm</code>');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('creates and links a child page from the slash command menu', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await block.fill('/page');
    const menu = page.locator('.block-menu.is-slash');
    await expect(menu.getByRole('menuitem', { name: 'Page', exact: true })).toBeVisible();
    await block.press('Enter');
    await expect(block.locator('a')).toHaveAttribute('href', /^#page=/);
    await expect(block).toContainText('Untitled');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const parent = pages.find((item) => !item.hiddenInTree);
      return pages.some((item) => item.parentId === parent?.id && item.title === 'Untitled');
    })).toBe(true);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('duplicates and moves pages and opens comments from the top bar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    await page.locator('.editor-title').fill('Move me');
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Content copied with the page');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).some((item) => item.title === 'Move me'))).toBe(true);
    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const current = pages.find((item) => item.title === 'Move me');
      if (!current) throw new Error('Source page missing');
      await window.alDafter.blocks.insert(current.id, Array.from({ length: 200 }, (_, index) => ({ kind: 'paragraph', content: `<p>Bulk block ${index + 1}</p>` })));
    });

    await expect(page.getByLabel('Add a comment', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Comments', exact: true }).click();
    await expect(page.getByLabel('Add a comment', { exact: true })).toBeFocused();
    await page.getByLabel('Add a comment', { exact: true }).fill('A local comment');
    await page.getByRole('button', { name: 'Send comment', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Comments, 1', exact: true })).toBeVisible();

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const actions = page.getByRole('menu', { name: 'Page actions' });
    await expect(actions.getByRole('menuitem', { name: 'Copy local link', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: 'Copy page contents', exact: true })).toBeFocused();
    await actions.getByRole('menuitem', { name: 'Copy page contents', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Content copied with the page');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Move me copy');
    await expect(page.locator('.block-editor').first()).toContainText('Content copied with the page');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      return copy ? (await window.alDafter.pages.get(copy.id)).blocks.length : 0;
    })).toBe(201);

    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const moveDialog = page.getByRole('dialog', { name: 'Move to' });
    await expect(moveDialog).toBeVisible();
    await moveDialog.getByRole('option', { name: /Ideas/ }).click();
    await moveDialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const copy = pages.find((item) => item.title === 'Move me copy');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(copy && destination && copy.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('serializes a pending title save before moving a page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_PAGE_DELAY_MS: '2000' });
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').fill('Pending title before move');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move to' });
    await dialog.getByRole('option', { name: /Ideas/ }).click();
    await dialog.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'More page actions', exact: true })).toBeFocused();
    await expect(page.locator('.editor-title')).toHaveValue('Pending title before move');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const moved = pages.find((item) => item.title === 'Pending title before move');
      const destination = pages.find((item) => item.title === 'Ideas');
      return Boolean(moved && destination && moved.parentId === destination.id);
    })).toBe(true);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('serializes delayed autosaves and queues title/favorite mutations', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, {
      AL_DAFTER_TEST_BLOCK_DELAY_MS: '2000',
      AL_DAFTER_TEST_PAGE_DELAY_MS: '2000',
    });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.fill('النسخة الأولى');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('النسخة الثانية');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('النسخة الثانية');

    await page.locator('.editor-title').fill('عنوان بعد السباق');
    await page.getByRole('button', { name: 'Add to Favorites', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Remove from Favorites', exact: true })).toHaveClass(/is-favorite/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان بعد السباق');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);

    await block.fill('النسخة الثالثة');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await page.locator('.editor-title').fill('عنوان ثابت أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان ثابت أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)?.title))
      .toBe('عنوان ثابت أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);

    await page.locator('.editor-title').fill('عنوان قديم أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await page.locator('.editor-title').fill('عنوان أحدث أثناء الحفظ');
    await expect(page.locator('.save-state')).not.toHaveClass(/is-saving/);
    await expect(page.locator('.editor-title')).toHaveValue('عنوان أحدث أثناء الحفظ');
    await page.locator('.editor-title').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)?.title))
      .toBe('عنوان أحدث أثناء الحفظ');
    const errors = await page.locator('.toast.error').allTextContents();
    expect(errors.join(' ')).not.toMatch(/changed in another window/);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('retries a transient block save without losing the draft', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_BLOCK_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    await page.locator('.block-editor').first().fill('Draft survives a transient failure');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Draft survives a transient failure');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('keeps a successful save when page refresh fails once', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_PAGE_GET_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    await page.locator('.block-editor').first().fill('Saved before refresh failed');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Saved before refresh failed');
    await expect(page.locator('.toast.error')).toHaveCount(0);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('web-style background flush invalidates an older in-flight save', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.fill('Older in-flight draft');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Newer flushed draft');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await block.fill('Third current draft');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Third current draft');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('background flush keeps the authoritative revision after a delayed response', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.fill('Committed older draft');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Flushed newer draft');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await block.fill('Current third draft');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const target = pages.find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(target.id);
      return detail.blocks[0]?.content ?? '';
    })).toContain('Current third draft');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('dismissal flush reconciles a committed in-flight save', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.fill('Committed before dismissal');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Latest draft at dismissal');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.block-editor');
    await expect(reopened.page.locator('.block-editor').first()).toContainText('Latest draft at dismissal');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('dismissal flush reconciles sanitized in-flight markup', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.evaluate((element) => {
      element.innerHTML = '<p>Safe <strong>markup</strong></p><script>bad()</script>';
      element.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('Newer after sanitized markup');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.block-editor');
    await expect(reopened.page.locator('.block-editor').first()).toContainText('Newer after sanitized markup');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('dismissal flush preserves an empty latest draft', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS: '1000' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?async-save-test'));
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    const block = page.locator('.block-editor').first();
    await block.fill('Committed text');
    await expect(page.locator('.save-state')).toHaveClass(/is-saving/);
    await block.fill('');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await app.close();
    app = undefined;
    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.block-editor');
    await expect(reopened.page.locator('.block-editor').first()).toHaveText('');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('flushes the latest block edit when the app closes immediately', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    await launched.page.locator('.editor-title').press('Enter');
    await launched.page.waitForSelector('.block-editor');
    await launched.page.locator('.block-editor').first().fill('آخر كلمة قبل الإغلاق');
    await app.close();
    app = undefined;

    const reopened = await launch(dataDir);
    app = reopened.app;
    await reopened.page.locator('.editor-title').press('Enter');
    await reopened.page.waitForSelector('.block-editor');
    await expect(reopened.page.locator('.block-editor').first()).toContainText('آخر كلمة قبل الإغلاق');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('preserves a dirty database cell across remote refreshes and reports revision conflicts', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const seed = Vault.open(dataDir);
    const database = seed.listDatabases().find((item) => item.name === 'Graphic Design')!;
    const row = seed.getDatabase(database.id).rows[0]!;
    seed.close();

    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.locator('.page-tree-row').filter({ hasText: 'Graphic Design' }).locator('.tree-page-link').click();
    const taskInputs = page.locator('.database-input[aria-label="Task"]');
    await expect(taskInputs.first()).toBeVisible();
    const taskIndex = await taskInputs.evaluateAll((inputs, title) => inputs.findIndex((input) => (input as HTMLInputElement).value === title), String(row.cells.title));
    expect(taskIndex).toBeGreaterThanOrEqual(0);
    const task = taskInputs.nth(taskIndex);
    await expect(task).toHaveValue(String(row.cells.title));
    await task.fill('Desktop draft');

    const remote = Vault.open(dataDir);
    remote.updateDatabaseRow(row.id, { ...row.cells, title: 'Remote title', status: 'Done' }, row.revision);
    remote.close();

    await expect.poll(() => taskInputs.evaluateAll((inputs) => inputs.findIndex((input) => (input as HTMLInputElement).value === 'Desktop draft'))).toBeGreaterThanOrEqual(0);
    const draftIndex = await taskInputs.evaluateAll((inputs) => inputs.findIndex((input) => (input as HTMLInputElement).value === 'Desktop draft'));
    const draftInput = taskInputs.nth(draftIndex);
    await expect(draftInput.locator('xpath=ancestor::tr').locator('.database-status')).toHaveValue('Done');
    await expect(draftInput).toHaveValue('Desktop draft');
    await page.locator('.editor-title').click();
    await expect(page.locator('.toast.error')).toContainText('changed in another window');
    const afterConflict = Vault.open(dataDir);
    expect(afterConflict.getDatabaseRow(row.id).cells.title).toBe('Remote title');
    expect(afterConflict.getDatabaseRow(row.id).cells.status).toBe('Done');
    afterConflict.close();

    await draftInput.click();
    await page.locator('.editor-title').click();
    await expect.poll(async () => {
      const check = Vault.open(dataDir);
      try { return check.getDatabaseRow(row.id).cells.title; } finally { check.close(); }
    }).toBe('Desktop draft');
    const afterMerge = Vault.open(dataDir);
    expect(afterMerge.getDatabaseRow(row.id).cells.status).toBe('Done');
    afterMerge.close();

    const updatedTaskIndex = await taskInputs.evaluateAll((inputs) => inputs.findIndex((input) => (input as HTMLInputElement).value === 'Desktop draft'));
    expect(updatedTaskIndex).toBeGreaterThanOrEqual(0);
    const status = taskInputs.nth(updatedTaskIndex).locator('xpath=ancestor::tr').locator('.database-status');
    await expect(status).toHaveValue('Done');
    await page.evaluate(() => history.replaceState(null, '', '?row-failure-test'));
    await status.focus();
    await status.selectOption('Ideas');
    await expect(status).toBeEnabled();
    await page.locator('.editor-title').click();
    await expect.poll(async () => {
      const check = Vault.open(dataDir);
      try { return check.getDatabaseRow(row.id).cells.status; } finally { check.close(); }
    }).toBe('Ideas');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('does not replace a dirty editor when a delayed remote refresh completes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, {
      AL_DAFTER_TEST_PAGE_GET_DELAY_MS: '1200',
      AL_DAFTER_TEST_BLOCK_DELAY_MS: '1500',
    });
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    const block = page.locator('.block-editor').first();
    await expect(block).toBeVisible();
    await page.clock.install();
    await page.evaluate(() => history.replaceState(null, '', '?dirty-refresh-test'));
    const external = Vault.open(dataDir);
    const current = external.listPages(false).find((item) => !item.hiddenInTree)!;
    external.updatePage(current.id, { title: 'Remote refresh title', expectedRevision: current.revision });
    external.close();
    await page.clock.fastForward(2000);
    await block.fill('Local edit during delayed refresh');
    await page.waitForTimeout(1500);
    await expect(block).toContainText('Local edit during delayed refresh');
    await expect(page.locator('.editor-title')).toHaveValue('New page');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('retries settings polling after a local save overlaps an external commit', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_SETTINGS_MERGE_DELAY_MS: '1500' });
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await page.clock.install();
    await page.evaluate(() => history.replaceState(null, '', '?settings-race-test'));
    await page.locator('#workspace-name').fill('Local workspace');
    await page.locator('#workspace-name').press('Enter');
    await page.waitForTimeout(100);
    await page.clock.fastForward(2000);
    const external = Vault.open(dataDir);
    external.mergeSetting('app-settings', { profileName: 'External profile' }, { profileName: 'Mostafa Taher' });
    external.close();
    await page.waitForTimeout(1600);
    await page.clock.fastForward(2000);
    await expect(page.locator('.settings-nav-profile strong')).toHaveText('External profile');
    await expect(page.locator('#workspace-name')).toHaveValue('Local workspace');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('keeps emoji input after a failed settings save and confirms the retry', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_TEST_FAIL_SETTINGS_ONCE: '1' });
    app = launched.app;
    const page = launched.page;
    await page.evaluate(() => history.replaceState(null, '', '?settings-failure-test'));
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Emoji', exact: true }).click();
    await page.locator('#custom-emoji-name').fill('ship');
    await page.locator('#custom-emoji-value').fill('AD');
    await page.getByRole('button', { name: 'Add emoji', exact: true }).click();
    await expect(page.locator('.toast.error')).toContainText('Temporary settings save failure');
    await expect(page.locator('#custom-emoji-name')).toHaveValue('ship');
    await expect(page.locator('#custom-emoji-value')).toHaveValue('AD');
    await page.getByRole('button', { name: 'Add emoji', exact: true }).click();
    await expect(page.locator('#custom-emoji-name')).toHaveValue('');
    await expect(page.locator('#custom-emoji-value')).toHaveValue('');
    await expect(page.locator('.emoji-table')).toContainText('ship');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('opens Notion-style settings and enables paired device sync', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.waitForSelector('.settings-modal');
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await expect(page.locator('#workspace-name')).toHaveValue('Mostafa Taher');
    await page.screenshot({ path: '.impeccable/review/settings-general.png', fullPage: true });
    await page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
    await page.getByRole('switch', { name: 'Enable local sync' }).click();
    await expect(page.getByAltText('QR code to pair a device')).toBeVisible();
    await page.screenshot({ path: '.impeccable/review/settings-sync.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: '.impeccable/review/settings-sync-mobile.png', fullPage: true });
    const sync = await page.evaluate(() => window.alDafter.sync.status());
    expect(sync.enabled).toBe(true);
    const browser = await chromium.launch({
      headless: true,
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    });
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const mobilePage = await context.newPage();
    await mobilePage.goto(sync.url);
    await mobilePage.waitForSelector('.editor-page');
    await mobilePage.screenshot({ path: '.impeccable/review/mobile-web.png', fullPage: true });
    await expect.poll(() => page.evaluate(() => window.alDafter.sync.listDevices().then((devices) => devices.length)))
      .toBeGreaterThan(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('button', { name: 'General', exact: true }).click();
    const phoneSettings = Vault.open(dataDir);
    phoneSettings.mergeSetting('app-settings', { workspaceName: 'Phone workspace' }, { workspaceName: 'Mostafa Taher', theme: 'dark' });
    phoneSettings.close();
    await expect(page.locator('#workspace-name')).toHaveValue('Phone workspace');
    await page.locator('#workspace-name').fill('Desktop workspace');
    await page.locator('#workspace-name').press('Enter');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.settings.get<{ workspaceName: string }>('app-settings', { workspaceName: '' })).workspaceName))
      .toBe('Desktop workspace');
    const otherSettings = Vault.open(dataDir);
    otherSettings.mergeSetting('app-settings', { theme: 'light' }, { workspaceName: 'Mostafa Taher', theme: 'dark' });
    otherSettings.close();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('#workspace-name')).toHaveValue('Desktop workspace');
    await browser.close();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.locator('.settings-modal')).toHaveCount(0);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('renders the reference board and gallery databases', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.page-tree-row').filter({ hasText: 'Notes & drafts' }).locator('.tree-page-link').click();
    await expect(page.locator('.board-column')).toHaveCount(4);
    await expect(page.locator('.board-card')).toHaveCount(5);
    await page.locator('.board-card').first().click({ position: { x: 8, y: 8 } });
    await expect(page.locator('.editor-title')).toHaveValue('Game ideas backlog');
    await page.locator('.page-tree-row').filter({ hasText: 'Notes & drafts' }).locator('.tree-page-link').click();
    await expect(page.locator('.database-view').getByRole('tab')).toHaveCount(1);
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Table view', exact: true }).click();
    await expect(page.locator('.data-table')).toBeVisible();
    await expect(page.locator('.database-view').getByRole('tab')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const parent = pages.find((item) => item.title === 'Notes & drafts');
      const databases = await window.alDafter.databases.list();
      const database = databases.find((item) => item.pageId === parent?.id);
      const detail = database ? await window.alDafter.databases.get(database.id) : null;
      return Array.isArray(detail?.database.viewConfig.views) ? detail.database.viewConfig.views.length : 0;
    })).toBe(2);
    await page.locator('.database-view').getByRole('tab', { name: 'Important notes', exact: true }).click();
    await expect(page.locator('.board-column')).toHaveCount(4);
    await page.locator('.page-tree-row').filter({ hasText: 'Studue Web' }).locator('.tree-page-link').click();
    await expect(page.locator('.gallery-card')).toHaveCount(3);
    await expect(page.getByText('Ask AI', { exact: true })).toHaveCount(0);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('sanitizes malformed saved-view configuration before rendering', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const seeded = await launch(dataDir);
    app = seeded.app;
    await seeded.page.evaluate(async () => {
      const database = (await window.alDafter.databases.list()).find((item) => item.name === 'Graphic Design');
      if (!database) throw new Error('Graphic Design database missing');
      await window.alDafter.databases.setView(database.id, 'board', {
        activeViewId: 'malformed',
        views: [{ id: 'malformed', name: 'Malformed board', type: 'board', config: { boardColumns: 'not-an-array' } }],
      });
    });
    await app.close();
    app = undefined;

    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.page-tree-row').filter({ hasText: 'Graphic Design' }).locator('.tree-page-link').click();
    await expect(page.locator('.board-column')).toHaveCount(3);
    await expect(page.locator('.database-view').getByRole('tab', { name: 'Malformed board', exact: true })).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('persists property filters independently for each database view', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.page-tree-row').filter({ hasText: 'Graphic Design' }).locator('.tree-page-link').click();
    await expect(page.locator('.data-table tbody tr:not(.table-new-row)')).toHaveCount(4);
    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter', exact: true }).click();
    await page.getByLabel('Filter property', { exact: true }).selectOption('status');
    await page.getByLabel('Filter value', { exact: true }).selectOption('Done');
    await expect(page.locator('.data-table tbody tr:not(.table-new-row)')).toHaveCount(1);
    await expect(page.locator('.database-input[aria-label="Task"]')).toHaveValue('Retouch');

    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Board view', exact: true }).click();
    await expect(page.locator('.board-column')).toHaveCount(3);
    await page.locator('.database-view').getByRole('tab', { name: 'All tasks', exact: true }).click();
    await expect(page.locator('.data-table tbody tr:not(.table-new-row)')).toHaveCount(1);
    await expect.poll(() => page.evaluate(async () => {
      const databases = await window.alDafter.databases.list();
      const database = databases.find((item) => item.name === 'Graphic Design');
      const detail = database ? await window.alDafter.databases.get(database.id) : null;
      const views = detail?.database.viewConfig.views as Array<{ filters?: unknown[] }> | undefined;
      return views?.[0]?.filters?.length ?? 0;
    })).toBe(1);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('edits database property types and resizes columns with theme-aware styles', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const databaseId = await seedSprint5Database(page);
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
    await expect(databaseRow).toBeVisible();
    await databaseRow.click();
    await expect(page.locator('.data-table')).toBeVisible();
    expect(await page.locator('.data-table th').first().evaluate((element) => getComputedStyle(element).height)).toBe('36px');
    expect((await page.getByRole('separator', { name: 'Resize Name', exact: true }).boundingBox())?.width).toBe(5);
    await page.getByRole('button', { name: 'Add property', exact: true }).click();
    const editor = page.getByRole('dialog', { name: 'Property settings' });
    await editor.getByLabel('Property name').fill('Priority');
    await editor.getByLabel('Property type').selectOption('select');
    await editor.getByLabel('New option name').fill('High');
    await editor.getByRole('button', { name: 'Add option', exact: true }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.data-table th').getByRole('button', { name: 'Priority', exact: true })).toBeVisible();
    const priorityCell = page.locator('.data-table tbody tr').first().locator('select[aria-label="Priority"]');
    await priorityCell.selectOption('High');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const priority = detail.database.columns.find((column) => column.name === 'Priority');
      return priority ? detail.rows[0]?.cells[priority.id] : undefined;
    }, databaseId)).toBe('High');

    const nameResizer = page.getByRole('separator', { name: 'Resize Name', exact: true });
    await nameResizer.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.database.columns.find((column) => column.id === 'title')?.width;
    }, databaseId)).toBeGreaterThan(280);

    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', { theme: 'light' }, { theme: 'dark' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();
    expect(await page.locator('.data-table th').first().evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(255, 255, 255)');
    await page.setViewportSize({ width: 390, height: 390 });
    await page.getByRole('button', { name: 'Add property', exact: true }).click();
    const lightEditor = page.getByRole('dialog', { name: 'Property settings' });
    const editorBox = await lightEditor.boundingBox();
    expect(editorBox?.x).toBeGreaterThanOrEqual(0);
    expect(editorBox?.y).toBeGreaterThanOrEqual(0);
    expect((editorBox?.x ?? 0) + (editorBox?.width ?? 0)).toBeLessThanOrEqual(390);
    expect((editorBox?.y ?? 0) + (editorBox?.height ?? 0)).toBeLessThanOrEqual(390);
    expect(await lightEditor.locator('label').first().evaluate((element) => getComputedStyle(element).color)).toBe('rgb(111, 108, 103)');
    await lightEditor.getByRole('button', { name: 'Close property settings', exact: true }).click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', { theme: 'dark' }, { theme: 'light' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('creates List and Calendar views with automatic Date properties', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const databaseId = await seedSprint5Database(page);
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
    await expect(databaseRow).toBeVisible();
    await databaseRow.click();
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await expect(page.locator('.list-view')).toBeVisible();
    await expect(page.locator('.list-row')).toHaveCount(2);
    expect((await page.locator('.list-row').first().boundingBox())?.height).toBe(30);
    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter', exact: true }).click();
    await page.getByLabel('Filter value').fill('A');
    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Calendar view', exact: true }).click();
    await expect(page.locator('.calendar-view')).toBeVisible();
    await expect(page.locator('.calendar-cell')).toHaveCount(42);
    expect((await page.locator('.calendar-cell').first().boundingBox())?.height).toBe(124);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.database.columns.some((column) => column.type === 'date');
    }, databaseId)).toBe(true);
    await page.locator('.calendar-cell:not(.is-outside)').first().click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.rows.some((row) => Boolean(row.cells.date));
    }, databaseId)).toBe(true);
    await page.getByRole('button', { name: 'Show weekends', exact: true }).click();
    await expect(page.locator('.calendar-cell')).toHaveCount(30);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await page.locator('.calendar-cell').first().boundingBox())?.height).toBe(104);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('opens database rows in editable Side Peek, Center Peek, and Full Page', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await seedSprint5Database(page);
    const databaseRow = page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' });
    await expect(databaseRow).toBeVisible();
    await databaseRow.click();
    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    const sidePeek = page.getByRole('region', { name: 'Side Peek' });
    await expect(sidePeek).toBeVisible();
    await expect(sidePeek.locator('.editor-title')).toHaveValue('Alpha');
    await expect(page.locator('.main-pane .database-view')).toBeVisible();
    const sideBox = await sidePeek.boundingBox();
    expect((sideBox?.width ?? 0) / 1280).toBeCloseTo(0.5, 1);
    await sidePeek.locator('.editor-page').click({ position: { x: 100, y: 500 } });
    await sidePeek.locator('.block-editor').first().fill('Edited inside Side Peek');
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(true);
      const alpha = pages.find((item) => item.title === 'Alpha');
      if (!alpha) return '';
      const detail = await window.alDafter.pages.get(alpha.id);
      return detail.blocks.map((block) => block.content).join('');
    })).toContain('Edited inside Side Peek');
    await page.setViewportSize({ width: 900, height: 800 });
    await sidePeek.locator('.editor-page').click({ position: { x: 100, y: 600 } });
    const narrowPeekBox = await sidePeek.boundingBox();
    const focusedBlockBox = await sidePeek.locator('.block-editor').last().boundingBox();
    expect((focusedBlockBox?.x ?? 0) + (focusedBlockBox?.width ?? 0)).toBeLessThanOrEqual((narrowPeekBox?.x ?? 0) + (narrowPeekBox?.width ?? 0) + 1);
    await page.setViewportSize({ width: 1280, height: 800 });
    await sidePeek.getByRole('button', { name: 'Center peek', exact: true }).click();
    const centerPeek = page.getByRole('region', { name: 'Center Peek' });
    await expect(centerPeek).toBeVisible();
    const centerBox = await centerPeek.boundingBox();
    expect(centerBox?.width).toBe(975);
    expect(centerBox?.height).toBe(649);
    await centerPeek.getByRole('button', { name: 'Open in full page', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Alpha');
    await expect(page.locator('.page-peek')).toHaveCount(0);
    await page.locator('.workspace-tab').filter({ hasText: 'Sprint 5 DB' }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    const mobilePeek = page.getByRole('region', { name: 'Side Peek' });
    await expect(mobilePeek).toBeVisible();
    expect((await mobilePeek.boundingBox())?.width).toBe(390);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await mobilePeek.locator('.editor-title').fill('Alpha Mobile');
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-peek')).toHaveCount(0);
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(true);
      return pages.some((item) => item.title === 'Alpha Mobile');
    })).toBe(true);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('trashing a parent closes an open child editor', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const vault = Vault.open(dataDir);
    const parent = vault.createPage({ title: 'Parent page', icon: '📁' });
    vault.createPage({ title: 'Child page', icon: '📄', parentId: parent.page.id });
    vault.close();
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.page-tree-row').filter({ hasText: 'Child page' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('Child page');
    const parentRow = page.locator('.page-tree-row').filter({ hasText: 'Parent page' });
    await parentRow.hover();
    await parentRow.getByRole('button', { name: 'Delete, duplicate, and more for Parent page', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash', exact: true }).click();
    await expect(page.locator('.editor-title')).not.toHaveValue('Child page');
    await expect(page.locator('.editor-title')).toHaveValue('New page');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('external trash closes a dirty page editor without resurrecting it', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.locator('.editor-title').press('Enter');
    await page.waitForSelector('.block-editor');
    await page.locator('.block-editor').first().fill('Unsaved draft before external trash');
    const external = Vault.open(dataDir);
    const current = external.listPages(false).find((item) => !item.hiddenInTree)!;
    external.trashPage(current.id);
    external.close();
    await expect(page.locator('.editor-title')).not.toHaveValue('New page');
    await expect.poll(() => page.evaluate(async (id) => {
      const pages = await window.alDafter.pages.list(false);
      return pages.some((item) => item.id === id);
    }, current.id)).toBe(false);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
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
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('keeps the editor visible across native-size breakpoints and sidebar states', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    for (const width of [500, 760, 761, 1067, 1440, 480]) {
      await page.setViewportSize({ width, height: 720 });
      await expect.poll(() => page.evaluate(() => {
        const main = document.querySelector('.main-pane')!.getBoundingClientRect();
        return main.width >= innerWidth - (innerWidth > 760 ? 300 : 1)
          && main.left >= 0
          && main.right <= innerWidth + 1
          && document.body.scrollWidth <= innerWidth;
      })).toBe(true);
      await expect(page.locator('.editor-page')).toBeVisible();
    }

    await page.setViewportSize({ width: 500, height: 720 });
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
    await expect(page.locator('.sidebar-backdrop')).toBeVisible();
    await page.setViewportSize({ width: 1067, height: 720 });
    await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
    await expect(page.locator('.sidebar')).toHaveCSS('position', 'relative');
    await expect.poll(() => page.evaluate(() => {
      const main = document.querySelector('.main-pane')!.getBoundingClientRect();
      return main.left === 270 && main.right <= innerWidth + 1;
    })).toBe(true);
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.setViewportSize({ width: 500, height: 720 });
    await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
    await expect(page.locator('.sidebar.is-mobile-open')).not.toHaveAttribute('inert', '');
    await expect(page.locator('.sidebar-backdrop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
    await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Toggle sidebar', exact: true }).click();
    await page.screenshot({ path: 'test-results/resize-regression.png', fullPage: true });
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('external vault edits refresh the open GUI and mobile has no overflow', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const vault = Vault.open(dataDir);
    const created = vault.createPage({ title: 'صفحة من وكيل خارجي' });
    vault.insertBlocks(created.page.id, [{ kind: 'paragraph', content: '<p>تمت الإضافة من عملية أخرى.</p>' }]);
    vault.close();

    await expect(page.locator('.page-tree-row').filter({ hasText: 'صفحة من وكيل خارجي' })).toBeVisible();
    await page.locator('.page-tree-row').filter({ hasText: 'صفحة من وكيل خارجي' }).locator('.tree-page-link').click();
    await expect(page.locator('.editor-title')).toHaveValue('صفحة من وكيل خارجي');
    await expect(page.locator('.block-editor').first()).toContainText('تمت الإضافة من عملية أخرى.');
    const external = Vault.open(dataDir);
    const current = external.getPage(created.page.id).page;
    external.updatePage(created.page.id, { title: 'Renamed external page', expectedRevision: current.revision });
    external.close();
    await expect(page.locator('.editor-title')).toHaveValue('Renamed external page');
    await expect(page.getByRole('tab', { name: /Renamed external page/ })).toHaveAttribute('aria-selected', 'true');
    const trashed = Vault.open(dataDir);
    trashed.trashPage(created.page.id);
    trashed.close();
    await expect(page.locator('.editor-title')).toHaveValue('New page');
    await expect(page.getByRole('tab', { name: /Renamed external page/ })).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    const sizes = await page.evaluate(() => ({ width: innerWidth, scroll: document.body.scrollWidth }));
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.width);
    await page.screenshot({ path: 'test-results/e2e-mobile.png', fullPage: true });
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
