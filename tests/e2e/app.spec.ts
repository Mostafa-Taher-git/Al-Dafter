import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Page } from '@playwright/test';
import { Vault } from '../../src/shared/data/vault.js';

function removeTestDir(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    try {
      rmSync(path, { recursive: true, force: true });
    } catch (retryError) {
      if ((retryError as NodeJS.ErrnoException).code !== 'EPERM') throw retryError;
      console.warn(`Windows retained the temporary Electron profile: ${path}`);
    }
  }
}

async function launch(
  dataDir: string,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.'],
    cwd: process.cwd(),
    env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ...extraEnv, ELECTRON_RUN_AS_NODE: undefined },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.app-shell');
  return { app, page };
}

async function openSettings(page: Page): Promise<void> {
  await page.locator('.workspace-button').click();
  await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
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
    await expect(page.locator('.editor-title')).toHaveValue('');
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    await expect(page.locator('.editor-title')).toHaveValue('');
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

    await page.locator('.workspace-button').click();
    await expect(page.getByRole('menu', { name: 'Notebook menu' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Notebook settings', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Customize sidebar', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Notebook menu' })).toHaveCount(0);
    await expect(page.locator('.sidebar')).toBeVisible();
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Customize sidebar', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Sidebar');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('keeps Home live editable and customizable without account or AI UI', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.locator('.home-view-live')).toBeVisible();
    await expect(page.getByRole('button', { name: /Sign In|Sign Up|Log Out/ })).toHaveCount(0);
    const greeting = page.getByRole('textbox', { name: 'Home greeting' });
    await greeting.fill('Hello from Home');
    await greeting.press('Tab');
    const note = page.getByRole('textbox', { name: 'Home quick notes' });
    await note.fill('A persistent scratchpad thought.');
    await page.getByRole('button', { name: 'Customize', exact: false }).click();
    const recentToggle = page.getByRole('checkbox', { name: 'Recently visited' });
    await recentToggle.click();
    await page.waitForTimeout(700);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Home greeting' })).toHaveValue('Hello from Home');
    await expect(page.getByRole('textbox', { name: 'Home quick notes' })).toHaveValue('A persistent scratchpad thought.');
    await expect(page.locator('[data-home-widget="recent"]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Customize', exact: false }).click();
    await recentToggle.click();
    await expect(page.locator('[data-home-widget="recent"]')).toBeVisible();
    await page.getByRole('button', { name: 'Move My tasks up' }).click();
    await expect(page.locator('[data-home-widget="tasks"]')).toBeVisible();
    await page.getByRole('button', { name: 'Close Home customization' }).click();

    const openBefore = await page.locator('.home-task-row').count();
    expect(openBefore).toBeGreaterThan(0);
    await page.locator('.home-task-check').first().click();
    await expect.poll(() => page.locator('.home-task-row').count()).toBe(openBefore - 1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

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

test('uploads local image and file block assets and keeps them after reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    await page.locator('.editor-title').fill('Uploaded assets');
    await page.locator('.editor-title').press('Tab');
    await expect.poll(() => page.evaluate(async () => (await window.alDafter.pages.list(false)).some((item) => item.title === 'Uploaded assets'))).toBe(true);
    await page.evaluate(async () => {
      const current = await window.alDafter.pages.list(false);
      const detail = await window.alDafter.pages.get(current.find((item) => item.title === 'Uploaded assets')!.id);
      await window.alDafter.blocks.insert(detail.page.id, [{ kind: 'image', content: '' }, { kind: 'file', content: '' }]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Uploaded assets' }).locator('.tree-page-link').click();
    await page.getByLabel('Upload block image').setInputFiles({
      name: 'local-image.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await expect(page.locator('.image-block img')).toHaveAttribute('src', /^data:image\//);
    await page.getByLabel('Upload file block').setInputFiles({
      name: 'local-note.txt', mimeType: 'text/plain', buffer: Buffer.from('local file contents'),
    });
    await expect(page.locator('.file-block a[download]')).toHaveAttribute('href', /^data:text\/plain;base64,/);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Uploaded assets' }).locator('.tree-page-link').click();
    await expect(page.locator('.image-block img')).toHaveAttribute('src', /^data:image\//);
    await expect(page.locator('.file-block a[download]')).toHaveAttribute('href', /^data:text\/plain;base64,/);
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

test('matches Notion footer geometry, truncation, themes, and offline popovers', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1151, height: 793 });
    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', {
        theme: 'light', sidebarWidth: 270,
        workspaceName: 'A very long offline notebook name that must truncate cleanly',
      }, { theme: 'light', sidebarWidth: 270 });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    const footer = page.locator('.sidebar-footer');
    const workspaceButton = page.locator('.workspace-button');
    const helpButton = page.getByRole('button', { name: 'Help and shortcuts', exact: true });
    const quickButton = page.getByRole('button', { name: 'Quick actions', exact: true });
    await expect(footer).toHaveCSS('height', '44px');
    await expect(footer).toHaveCSS('padding', '0px 8px');
    await expect(footer).toHaveCSS('column-gap', '2px');
    await expect(footer).toHaveCSS('border-top-width', '1px');
    await expect(footer).toHaveCSS('border-top-color', 'rgb(240, 239, 237)');
    await expect(page.locator('.workspace-button-title')).toHaveCSS('color', 'rgb(95, 94, 89)');
    await expect(helpButton).toHaveCSS('color', 'rgb(125, 122, 117)');
    await expect(helpButton).toHaveCSS('width', '28px');
    await expect(quickButton).toHaveCSS('width', '28px');

    const narrow = await page.evaluate(() => {
      const title = document.querySelector<HTMLElement>('.workspace-button-title')!;
      const workspace = document.querySelector<HTMLElement>('.workspace-button')!.getBoundingClientRect();
      const help = document.querySelector<HTMLElement>('[aria-label="Help and shortcuts"]')!.getBoundingClientRect();
      const quick = document.querySelector<HTMLElement>('[aria-label="Quick actions"]')!.getBoundingClientRect();
      const style = getComputedStyle(title);
      return {
        titleWidth: title.clientWidth, titleScrollWidth: title.scrollWidth,
        whiteSpace: style.whiteSpace, textOverflow: style.textOverflow,
        workspaceRight: workspace.right, helpLeft: help.left, helpRight: help.right, quickLeft: quick.left,
      };
    });
    expect(narrow.titleScrollWidth).toBeGreaterThan(narrow.titleWidth);
    expect(narrow.whiteSpace).toBe('nowrap');
    expect(narrow.textOverflow).toBe('ellipsis');
    expect(narrow.workspaceRight).toBeLessThanOrEqual(narrow.helpLeft);
    expect(narrow.helpRight).toBeLessThanOrEqual(narrow.quickLeft);

    await workspaceButton.click();
    const notebookMenu = page.getByRole('menu', { name: 'Notebook menu' });
    await expect(notebookMenu).toBeVisible();
    await expect(notebookMenu.getByRole('menuitem', { name: 'Notebook settings', exact: true })).toBeFocused();
    await expect(notebookMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const notebookBox = await notebookMenu.boundingBox();
    const workspaceBox = await workspaceButton.boundingBox();
    expect(notebookBox?.width).toBe(284);
    expect((notebookBox?.y ?? 0) + (notebookBox?.height ?? 0)).toBeLessThanOrEqual(workspaceBox?.y ?? 0);
    await page.keyboard.press('Escape');
    await expect(workspaceButton).toBeFocused();

    await helpButton.click();
    const helpMenu = page.getByRole('menu', { name: 'Help and shortcuts' });
    await expect(helpMenu).toBeVisible();
    await expect(helpMenu.getByText('Help & shortcuts', { exact: true })).toBeVisible();
    await expect(helpMenu.locator('.sidebar-update-status')).toContainText('AL-Dafter');
    await expect(helpMenu.getByRole('menuitem', { name: 'Check for updates', exact: true })).toBeVisible();
    await expect(helpMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const helpMenuBox = await helpMenu.boundingBox();
    const helpBox = await helpButton.boundingBox();
    expect(helpMenuBox?.width).toBe(260);
    expect((helpMenuBox?.y ?? 0) + (helpMenuBox?.height ?? 0)).toBeLessThanOrEqual(helpBox?.y ?? 0);
    await page.keyboard.press('Escape');

    await quickButton.click();
    const quickMenu = page.getByRole('menu', { name: 'Quick actions' });
    await expect(quickMenu).toBeVisible();
    for (const label of ['Templates', 'Import', 'Export', 'Trash']) {
      await expect(quickMenu.getByRole('menuitem', { name: label, exact: true })).toBeVisible();
    }
    await expect(quickMenu.getByText(/Sign in|Sign up|Log out|Add account|account switching|Notion AI/i)).toHaveCount(0);
    const quickMenuBox = await quickMenu.boundingBox();
    const quickBox = await quickButton.boundingBox();
    expect(quickMenuBox?.width).toBe(240);
    expect((quickMenuBox?.y ?? 0) + (quickMenuBox?.height ?? 0)).toBeLessThanOrEqual(quickBox?.y ?? 0);

    await quickMenu.getByRole('menuitem', { name: 'Templates', exact: true }).click();
    await expect(quickMenu.getByText('Create from template', { exact: true })).toBeVisible();
    await quickMenu.getByRole('menuitem', { name: /Meeting notes/ }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Meeting notes');
    await expect(page.locator('.page-block.block-heading2').filter({ hasText: 'Agenda' })).toBeVisible();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Import', exact: true }).click();
    await expect(page.locator('.settings-content-header h2')).toHaveText('Import');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Local export and help' })).toBeVisible();
    await page.getByRole('button', { name: 'Close export dialog', exact: true }).click();

    await quickButton.click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await expect(page.locator('.trash-view')).toBeVisible();

    await page.evaluate(async () => {
      await window.alDafter.settings.merge('app-settings', {
        theme: 'dark', sidebarWidth: 430, workspaceName: 'AL-Dafter Notebook',
      }, { theme: 'dark', sidebarWidth: 430 });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.sidebar')).toHaveCSS('width', '430px');
    await expect(footer).toHaveCSS('height', '44px');
    await expect(footer).toHaveCSS('border-top-color', 'rgb(44, 44, 43)');
    await expect(page.locator('.workspace-button-title')).toHaveCSS('color', 'rgb(188, 186, 182)');
    await expect(helpButton).toHaveCSS('color', 'rgb(173, 169, 163)');
    expect(await page.locator('.workspace-button-title').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(page.locator('.sidebar')).toBeVisible();
    await quickButton.click();
    const mobileMenuBox = await quickMenu.boundingBox();
    expect(mobileMenuBox?.x).toBeGreaterThanOrEqual(0);
    expect((mobileMenuBox?.x ?? 0) + (mobileMenuBox?.width ?? 0)).toBeLessThanOrEqual(390);
    await expect(quickButton).toHaveCSS('width', '44px');
    await expect(footer).toHaveCSS('height', '44px');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    for (let index = 0; index < 10; index += 1) await page.locator('.sidebar-resizer').press('ArrowRight');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    await page.locator('.sidebar-resizer').press('ArrowLeft');
    await page.locator('.sidebar-resizer').press('ArrowRight');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    let resizerBox = await page.locator('.sidebar-resizer').boundingBox();
    await page.mouse.move(resizerBox!.x + 6, 300);
    await page.mouse.down();
    await page.mouse.up();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(280);
    resizerBox = await page.locator('.sidebar-resizer').boundingBox();
    await page.mouse.move(resizerBox!.x + 6, 300);
    await page.mouse.down();
    await page.mouse.move(resizerBox!.x + 156, 300, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => Math.abs(el.getBoundingClientRect().width - 430) <= 1)).toBe(true);

    await page.keyboard.press('Control+\\');
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => el.getBoundingClientRect().width)).toBe(0);
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(0);
    const sidebarToggle = page.getByRole('button', { name: 'Open sidebar', exact: true });
    await expect(sidebarToggle).toBeVisible();
    await expect(sidebarToggle).toHaveCSS('width', '32px');
    await expect(sidebarToggle).toHaveCSS('height', '32px');
    await expect(page.locator('.topbar-brand')).toHaveCount(0);
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '1');
    await sidebarToggle.hover();
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '0');
    await expect(sidebarToggle.locator('svg')).toHaveCSS('opacity', '1');
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toBeVisible();
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toHaveCSS('position', 'fixed');
    await expect(page.locator('.sidebar.is-peeking .sidebar-content')).toHaveCSS('width', '270px');
    await expect.poll(() => page.locator('.main-pane').evaluate((el) => el.getBoundingClientRect().x)).toBe(0);
    await page.mouse.move(900, 500);
    await expect(page.locator('.sidebar.is-peeking')).toHaveCount(0);
    await sidebarToggle.click();
    await expect.poll(() => page.locator('.sidebar').evaluate((el) => Math.abs(el.getBoundingClientRect().width - 430) <= 1)).toBe(true);
    await expect(sidebarToggle).toHaveCount(0);
    await expect(page.locator('.sidebar-header img')).toHaveCount(1);

    await page.keyboard.press('Control+Shift+L');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
    await page.mouse.move(900, 500);
    await expect(sidebarToggle).toBeVisible();
    await expect(sidebarToggle.locator('img')).toHaveCSS('opacity', '1');
    await sidebarToggle.click();
    await expect(page.locator('.sidebar')).toBeVisible();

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
    await search.getByRole('textbox', { name: 'Search pages' }).fill('sample');
    await expect(page.getByRole('option').first()).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Search pages' })).toHaveAttribute('aria-activedescendant', /workspace-search-result-/);
    await page.keyboard.press('Escape');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Sprint 2 Audit');

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByLabel('Filter icons').fill('rocket');
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    await expect.poll(() => page.locator('.editor-icon-wrap').evaluate((el) => el.getBoundingClientRect().width)).toBe(78);
    const iconWithoutCover = await page.locator('.editor-icon-wrap').boundingBox();
    const titleWithoutCover = await page.locator('.editor-title').boundingBox();
    expect((titleWithoutCover?.y ?? 0) - ((iconWithoutCover?.y ?? 0) + (iconWithoutCover?.height ?? 0))).toBeGreaterThanOrEqual(39);
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add icon', exact: true })).toBeAttached();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Custom', exact: true }).click();
    await page.getByLabel('Upload custom icon').setInputFiles({
      name: 'custom-icon.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64'),
    });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.editor-icon-wrap img')).toBeVisible();
    await page.getByRole('button', { name: 'Change page icon', exact: true }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();

    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    await page.locator('.cover-grid button').first().click();
    await expect.poll(() => page.locator('.page-cover').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(200);
    await page.locator('.editor-title').hover();
    await page.getByRole('button', { name: 'Add icon', exact: true }).click();
    await page.getByRole('tab', { name: 'Icons', exact: true }).click();
    await page.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    const coverBoxForIcon = await page.locator('.page-cover').boundingBox();
    const iconWithCover = await page.locator('.editor-icon-wrap').boundingBox();
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeGreaterThanOrEqual(38);
    expect((coverBoxForIcon?.y ?? 0) + (coverBoxForIcon?.height ?? 0) - (iconWithCover?.y ?? 0)).toBeLessThanOrEqual(40);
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
    await expect.poll(() => page.locator('.page-cover-image').evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('data:image/');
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page.locator('.home-view')).toBeVisible();
    await page.getByRole('button', { name: 'Go forward', exact: true }).click();
    await expect(page.locator('.editor-title')).toHaveValue('');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
  }
});

test('uploads a workspace image and manages multiple sidebar sections', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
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
    await expect(page.locator('.workspace-button-icon img')).toHaveAttribute('src', /^data:image\//);
    await expect(page.getByRole('button', { name: 'Comments', exact: true })).toHaveCount(1);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    const initialListWidth = initialListBox?.width ?? 0;
    expect(initialListWidth).toBeGreaterThan(600);
    expect(initialColumnBox?.width).toBeCloseTo((initialListWidth - 46 * 2) / 3, 3);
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
    const blockMenu = page.locator('.block-action-menu');
    await expect(blockMenu).toBeVisible();
    await blockMenu.getByRole('menuitem', { name: 'Move to', exact: true }).click();
    await blockMenu.getByRole('menuitem', { name: 'Column 2', exact: true }).click();
    await expect(page.locator('.block-column').nth(1).locator('.block-editor').filter({ hasText: 'First column' })).toHaveCount(1);

    const list = page.locator('.block-columnList');
    await list.hover();
    await list.locator(':scope > .block-tools > .block-handle').click();
    await blockMenu.getByRole('menuitem', { name: 'Delete', exact: true }).click();
    await expect(page.locator('.column-list')).toHaveCount(0);
    await expect(page.locator('.page-blocks > .block-paragraph').filter({ hasText: 'First column' })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    const boardMenu = page.locator('.block-action-menu');
    await expect(boardMenu).toBeVisible();
    await expect(page.getByLabel('Search block actions', { exact: true })).toBeFocused();
    await boardMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    const turnMenu = boardMenu.getByRole('menu', { name: 'Turn into' });
    await expect(turnMenu.getByRole('menuitem', { name: 'Text', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(turnMenu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeFocused();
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
    const restoredMenu = restored.locator('.block-action-menu');
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await restoredMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    await restoredMenu.getByRole('menu', { name: 'Turn into' }).getByRole('menuitem', { name: 'Text', exact: true }).click();
    await expect(boardBlock).toHaveClass(/block-paragraph/);
    await boardBlock.hover();
    await boardBlock.getByRole('button', { name: 'Drag to move, click to open menu', exact: true }).click();
    await restoredMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    await restoredMenu.getByRole('menu', { name: 'Turn into' }).getByRole('menuitem', { name: 'Whiteboard', exact: true }).click();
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
    removeTestDir(dataDir);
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
    const handleMenu = page.locator('.block-action-menu');
    await expect(handleMenu).toBeVisible();
    await expect(page.getByLabel('Search block actions', { exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(handleMenu.getByRole('menuitem', { name: 'Turn into', exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(handleMenu.getByRole('menuitem', { name: 'Color', exact: true })).toBeFocused();
    await handleMenu.getByRole('menuitem', { name: 'Turn into', exact: true }).click();
    const turnMenu = handleMenu.getByRole('menu', { name: 'Turn into' });
    await expect(turnMenu.getByRole('menuitem', { name: 'Text', exact: true })).toBeVisible();
    await expect(turnMenu.getByRole('menuitem', { name: 'Heading 1', exact: true })).toBeVisible();
    await handleMenu.getByRole('menuitem', { name: 'Duplicate', exact: true }).click();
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
    await expect(page.locator('.block-action-menu')).toHaveCount(0);
    await expect(page.locator('.page-block').first().getByRole('button', { name: 'Drag to move, click to open menu', exact: true })).toBeFocused();
    await expect.poll(() => page.evaluate(async () => {
      const current = (await window.alDafter.pages.list(false)).find((item) => !item.hiddenInTree)!;
      const detail = await window.alDafter.pages.get(current.id);
      return detail.blocks.filter((block) => block.content.includes('Duplicate this block')).length;
    })).toBe(2);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
  }
});

test('creates an inline subpage block from the slash command menu (Section 0.5)', async () => {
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
    // Normal inline `page` block, drag-reorderable, not a fake Subpages box.
    const pageBlock = page.locator('.block-page').first();
    await expect(pageBlock).toBeVisible();
    await expect(pageBlock.locator('a.inline-page-block')).toHaveAttribute('href', /^#page=/);
    await expect(pageBlock).toContainText('Untitled');
    await expect(page.locator('.subpages')).toHaveCount(0);
    const childPageId = (await pageBlock.locator('a.inline-page-block').getAttribute('href'))!.replace('#page=', '');
    await expect.poll(() => page.evaluate(async (id) => {
      const pages = await window.alDafter.pages.list(false);
      const child = pages.find((item) => item.id === id);
      if (!child) return null;
      return { title: child.title, parentTitle: pages.find((item) => item.id === child.parentId)?.title ?? null };
    }, childPageId)).toMatchObject({ title: '', parentTitle: 'New page' });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    await expect(page.getByLabel('Search page actions', { exact: true })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: /^Copy link/ })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(actions.getByRole('menuitem', { name: 'Copy page contents', exact: true })).toBeFocused();
    await actions.getByRole('menuitem', { name: 'Copy page contents', exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain('Content copied with the page');
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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

    const rowLocator = page.locator(`tr[data-row-id="${row.id}"]`);
    const draftInput = rowLocator.locator('.database-input[aria-label="Task"]');
    const rowStatus = rowLocator.locator('.database-status');
    await expect(draftInput).toHaveValue('Desktop draft');
    await expect(rowStatus).toContainText('Done');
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

    const status = rowStatus;
    await expect(status).toContainText('Done');
    await page.evaluate(() => history.replaceState(null, '', '?row-failure-test'));
    await status.focus();
    await expect(status).toBeFocused();
    await status.click();
    await page.getByRole('option', { name: 'Ideas' }).click();
    await expect(page.locator('.toast.error')).toContainText('Temporary database row save failure');
    await page.locator('.editor-title').click();
    await expect.poll(async () => {
      const check = Vault.open(dataDir);
      try { return check.getDatabaseRow(row.id).cells.status; } finally { check.close(); }
    }).toBe('Ideas');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    await page.getByRole('button', { name: 'Add table view' }).click();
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    await page.getByRole('button', { name: 'Add board view' }).click();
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
    removeTestDir(dataDir);
  }
});

test('Phase 2 supports aggregations multi-sort grouping nested filters Timeline and grid keys', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const databaseId = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Phase 2 advanced DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'score', name: 'Score', type: 'number', width: 120 },
          { id: 'date', name: 'Date', type: 'date', width: 180 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo', score: 2, date: '2026-11-01,2026-11-03' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done', score: 8, date: '2026-11-04' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Gamma', status: 'Done', score: null, date: '' });
      return database.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Phase 2 advanced DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    await page.getByLabel('Aggregate Score', { exact: true }).selectOption('sum');
    await expect(page.locator('.aggregation-value')).toHaveText('10');

    const firstCell = page.locator('.data-table tbody tr[data-row-id] td').first();
    await firstCell.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.data-table tbody tr[data-row-id] td').nth(1)).toBeFocused();

    await page.getByRole('button', { name: 'Sort rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add sort', exact: true }).click();
    await page.getByLabel('Sort property', { exact: true }).selectOption('score');
    await page.getByRole('button', { name: 'Ascending', exact: true }).click();
    await expect(page.locator('.data-table tbody tr[data-row-id] .title-cell input').first()).toHaveValue('Beta');

    await page.getByRole('button', { name: 'Group rows', exact: true }).click();
    await page.getByLabel('Group property', { exact: true }).selectOption('status');
    await expect(page.locator('.table-group-row')).toHaveCount(2);

    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    const root = page.locator('.filter-group.depth-0');
    await root.getByRole('button', { name: 'Add filter', exact: true }).click();
    await root.getByLabel('Filter property', { exact: true }).selectOption('status');
    await root.getByLabel('Filter value', { exact: true }).selectOption('Done');
    await root.getByRole('button', { name: 'Add group', exact: true }).click();
    const nested = page.locator('.filter-group.depth-1');
    await nested.getByRole('button', { name: 'Add filter', exact: true }).click();
    await nested.getByLabel('Filter property', { exact: true }).selectOption('score');
    await nested.getByLabel('Filter operator', { exact: true }).selectOption('greaterThan');
    await nested.getByLabel('Filter value', { exact: true }).fill('5');
    await nested.getByRole('button', { name: 'Add filter', exact: true }).click();
    await nested.getByLabel('Filter property', { exact: true }).last().selectOption('title');
    await nested.getByLabel('Filter value', { exact: true }).last().fill('Gamma');
    await expect(page.locator('.data-table tbody tr[data-row-id]')).toHaveCount(2);

    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Add timeline view' }).click();
    await expect(page.locator('.timeline-view')).toBeVisible();
    await expect(page.locator('.timeline-bar')).toHaveCount(2);
    await expect(page.getByLabel('Timeline start date', { exact: true })).toHaveValue('date');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 saves, reuses, and deletes database row templates', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const databaseId = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Template DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'select', options: ['Todo', 'Done'] },
          { id: 'score', name: 'Score', type: 'number', width: 120 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Template row', status: 'Done', score: 7 });
      return database.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Template DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Save first row as template', exact: true }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { template?: { name?: string } } }> | undefined;
      return views?.find((view) => view.config?.template)?.config?.template?.name ?? '';
    }, databaseId)).toBe('Template row');

    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'New from “Template row”', exact: true }).click();
    await expect(page.locator('.data-table tbody tr[data-row-id]')).toHaveCount(2);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.rows[1]?.cells;
    }, databaseId)).toEqual({ title: 'Template row', status: 'Done', score: 7 });

    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Delete row template', exact: true }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { template?: unknown } }> | undefined;
      return views?.some((view) => view.config?.template) ?? false;
    }, databaseId)).toBe(false);

    await page.getByRole('button', { name: 'New', exact: true }).click();
    await expect(page.locator('.data-table tbody tr[data-row-id]')).toHaveCount(3);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return { status: detail.rows[2]?.cells.status ?? '', score: detail.rows[2]?.cells.score ?? null };
    }, databaseId)).toEqual({ status: 'Todo', score: null });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    const priorityCell = page.locator('.data-table tbody tr').first().locator('.database-status[aria-label="Priority"]');
    await priorityCell.click();
    await page.getByRole('option', { name: 'High', exact: true }).click();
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
    removeTestDir(dataDir);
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
    await page.getByRole('button', { name: 'Add list view' }).click();
    await expect(page.locator('.list-view')).toBeVisible();
    await expect(page.locator('.list-row')).toHaveCount(2);
    expect((await page.locator('.list-row').first().boundingBox())?.height).toBe(30);
    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add filter', exact: true }).click();
    await page.getByLabel('Filter value').fill('A');
    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Add calendar view' }).click();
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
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
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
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
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await expect(page.locator('.sidebar.is-mobile-open')).toBeVisible();
    await expect(page.locator('.sidebar.is-mobile-open')).not.toHaveAttribute('inert', '');
    await expect(page.locator('.sidebar-backdrop')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.sidebar-backdrop')).toHaveCount(0);
    await expect(page.locator('.sidebar')).toHaveAttribute('inert', '');
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
    await page.screenshot({ path: 'test-results/resize-regression.png', fullPage: true });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 renders inline math, KaTeX equations, bookmarks, and large quotes', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    const first = page.locator('.block-editor').first();
    await first.click();
    await first.pressSequentially('Inline $$x^2$$');
    await expect(page.locator('.inline-equation .katex')).toHaveCount(1);
    await first.press('Enter');
    const equation = page.locator('.block-editor').nth(1);
    await equation.fill('/equation');
    await equation.press('Enter');
    const expression = page.getByRole('textbox', { name: 'Equation expression', exact: true });
    await expect(expression).toBeVisible();
    await expression.fill('\\frac{a}{b}');
    await expect(page.locator('.equation-preview .katex')).toBeVisible();
    await expression.fill('\\invalid{');
    await expect(page.locator('.equation-error')).toContainText('Undefined control sequence');
    await expression.press('Tab');
    await page.waitForTimeout(700);

    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      let current: Awaited<ReturnType<typeof window.alDafter.pages.list>>[number] | undefined;
      for (const candidate of pages) {
        const candidateDetail = await window.alDafter.pages.get(candidate.id);
        if (candidateDetail.blocks.some((block) => block.content.includes('inline-equation'))) {
          current = candidate;
          break;
        }
      }
      if (!current) throw new Error('Phase 2 page missing');
      const detail = await window.alDafter.pages.get(current.id);
      const afterId = detail.blocks.at(-1)?.id ?? null;
      await window.alDafter.blocks.insert(current.id, [
        { kind: 'bookmark', afterId, data: { url: 'https://www.notion.com/help', title: 'Notion Help', description: 'Documentation' } },
      ]);
    });
    await page.locator('.page-tree-row').filter({ hasText: 'Untitled' }).locator('.tree-page-link').click();
    await expect(page.getByRole('textbox', { name: 'Bookmark title', exact: true })).toHaveValue('Notion Help');
    await expect(page.locator('.bookmark-card')).toContainText('https://www.notion.com/help');
    await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      let current: Awaited<ReturnType<typeof window.alDafter.pages.list>>[number] | undefined;
      for (const candidate of pages) {
        const candidateDetail = await window.alDafter.pages.get(candidate.id);
        if (candidateDetail.blocks.some((block) => block.content.includes('inline-equation'))) {
          current = candidate;
          break;
        }
      }
      if (!current) throw new Error('Phase 2 page missing');
      const detail = await window.alDafter.pages.get(current.id);
      await window.alDafter.blocks.insert(current.id, [{ kind: 'quote', content: '<p>Large quotation</p>', data: { size: 'large' }, afterId: detail.blocks.at(-1)?.id ?? null }]);
    });
    await page.locator('.page-tree-row').filter({ hasText: 'Untitled' }).locator('.tree-page-link').click();
    await expect(page.locator('.quote-large')).toContainText('Large quotation');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 inserts canonical page mentions and supports undo and redo', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.keyboard.press('Control+n');
    const first = page.locator('.block-editor').first();
    await first.click();
    await first.pressSequentially('@Ideas');
    await expect(page.getByRole('listbox', { name: 'Mention a page' })).toBeVisible();
    await page.getByRole('option', { name: /Ideas/ }).click();
    await expect(page.locator('.notion-page-mention-token')).toContainText('Ideas');
    await expect(page.locator('.notion-page-mention-token')).toHaveAttribute('data-page-id', /./);
    await page.waitForTimeout(700);
    await first.fill('Undo target');
    await page.waitForTimeout(700);
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      for (const candidate of pages) {
        const detail = await window.alDafter.pages.get(candidate.id);
        if (detail.blocks.some((block) => block.content.includes('notion-page-mention-token'))) {
          return detail.blocks.map((block) => block.content).join('');
        }
      }
      return '';
    })).not.toContain('Undo target');
    await expect(first).not.toContainText('Undo target');
    await page.keyboard.press('Control+Shift+z');
    await expect(first).toContainText('Undo target');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Phase 2 shows canonical backlinks and a searchable read-only Trash preview', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const target = await window.alDafter.pages.create({ title: 'Lifecycle target', icon: '🎯' });
      const source = await window.alDafter.pages.create({ title: 'Lifecycle source', icon: '🔗' });
      await window.alDafter.blocks.insert(source.page.id, [{ kind: 'paragraph', content: `<p><a href=\"#page=${target.page.id}\" data-page-id=\"${target.page.id}\">Lifecycle target</a></p>` }]);
      await window.alDafter.blocks.insert(target.page.id, [{ kind: 'paragraph', content: '<p>Trashed preview content</p>' }]);
      return { target: target.page.id, source: source.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.page-tree-row').filter({ hasText: 'Lifecycle target' }).locator('.tree-page-link').click();
    await expect(page.getByRole('button', { name: '1 backlink', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '1 backlink', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Backlinks' })).toContainText('Lifecycle source');
    await page.keyboard.press('Escape');
    await page.evaluate(async (id) => { await window.alDafter.pages.trash(id); }, ids.target);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search pages in Trash' }).fill('Lifecycle target');
    await expect(page.locator('.trash-row')).toContainText('Lifecycle target');
    await expect(page.locator('.trash-preview')).toContainText('Trashed preview content');
    await expect(page.locator('.trash-preview')).toContainText('This page is in Trash');
    await page.locator('.trash-row').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.locator('.trash-row')).toHaveCount(0);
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
    await expect(page.locator('.block-heading2')).toContainText('Imported heading');
    await expect(page.locator('.block-paragraph strong')).toHaveText('Bold');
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
    await expect(page.locator('.block-heading1')).toContainText('Imported title');
    await expect(page.locator('.block-paragraph strong')).toHaveText('Bold');
    await expect(page.locator('.block-bulleted')).toHaveCount(2);
    await expect(page.locator('.block-checklist')).toHaveCount(1);
    await expect(page.locator('.equation-preview .katex')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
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
    removeTestDir(dataDir);
  }
});
