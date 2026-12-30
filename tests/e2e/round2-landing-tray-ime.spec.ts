import { test, expect, mkdtempSync, tmpdir, join, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

test('Desktop strict Landing Page startup (Home default, custom page, reset to Home) and Background Tray settings', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-round2-desktop-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // 1) Cold launch defaults strictly to Home (never an arbitrary user page).
    await expect(page.locator('.home-view')).toBeVisible();

    // Create a custom page and reload: MUST still open Home, NOT the newly created page.
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Focus Dashboard');
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Focus Dashboard' }).first()).toBeVisible();

    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.home-view')).toBeVisible();

    // 2) Configure Landing page = Focus Dashboard in Settings -> General, reload, verify Focus Dashboard opens.
    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();
    const landingPicker = page.locator('#landing-page');
    await landingPicker.click();
    const landingPopover = page.locator('.ws-page-picker-popover');
    await expect(landingPopover).toBeVisible();
    await landingPopover.getByRole('menuitem', { name: 'Focus Dashboard' }).click();
    await expect(landingPicker).toContainText('Focus Dashboard');

    // 3) Verify Desktop Background & startup controls exist and persist cleanly.
    const keepBgToggle = page.getByRole('switch', { name: 'Keep running in background' });
    await expect(keepBgToggle).toBeVisible();
    await expect(keepBgToggle).toHaveAttribute('aria-checked', 'true');
    const initialDesktop = await page.evaluate(() => window.alDafter.desktop?.getSettings());
    expect(initialDesktop?.keepInBackground).toBe(true);
    await keepBgToggle.click();
    await expect(keepBgToggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => window.alDafter.desktop?.getSettings().then((s) => s.keepInBackground))).toBe(false);
    // Toggle back on so default background sync stays active.
    await keepBgToggle.click();
    await expect(keepBgToggle).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.editor-title')).toHaveValue('Focus Dashboard');

    // 4) Reset Landing page back to Home ("") and reload -> opens Home again.
    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();
    await page.locator('#landing-page').click();
    await page.locator('.ws-page-picker-popover').getByRole('menuitem', { name: 'Home' }).click();
    await expect(page.locator('#landing-page')).toContainText('Home');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.home-view')).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Desktop Quit and window close flush a still-focused pending page title edit without data loss', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-round2-title-flush-'));
  let app: ElectronApplication | undefined;
  try {
    // 1) Quit path (same as Tray -> Quit AL-Dafter / desktop.quit()):
    const first = await launch(dataDir);
    app = first.app;
    await first.page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(first.page.locator('.editor-title')).toHaveValue('');
    await first.page.locator('.editor-title').fill('Quit Base Title');
    await first.page.locator('.editor-title').press('Enter');
    const pageId = await first.page.evaluate(async () => {
      const list = await window.alDafter.pages.list(false);
      return list.find((p) => p.title === 'Quit Base Title')?.id ?? '';
    });
    expect(pageId).toBeTruthy();

    // Edit the title WITHOUT pressing Enter or blurring, then call desktop.quit() immediately!
    await first.page.locator('.editor-title').click();
    await first.page.locator('.editor-title').fill('Quit Flushed Title Marker');
    const exitPromise = first.app.waitForEvent('close');
    await first.page.evaluate(() => { void window.alDafter.desktop?.quit(); });
    await exitPromise;
    app = undefined;

    // 2) Reopen and verify SQLite persisted the still-focused title edit; then test window close with keepInBackground=false.
    const second = await launch(dataDir);
    app = second.app;
    const afterQuitTitle = await second.page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.title, pageId);
    expect(afterQuitTitle).toBe('Quit Flushed Title Marker');

    await second.page.evaluate(() => window.alDafter.desktop?.setKeepInBackground(false));
    await second.page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).first().click();
    await expect(second.page.locator('.editor-title')).toHaveValue('Quit Flushed Title Marker');
    await second.page.locator('.editor-title').click();
    await second.page.locator('.editor-title').fill('Close Flushed Title Marker');
    await second.app.close();
    app = undefined;

    const third = await launch(dataDir);
    app = third.app;
    const afterCloseTitle = await third.page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.title, pageId);
    expect(afterCloseTitle).toBe('Close Flushed Title Marker');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Mobile strict Landing Page startup and Android adjustResize IME keeps editor toolbar flush above keyboard', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-round2-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 390, height: 844 });

    // 1) Mobile opens strictly on Home landing page by default (not an arbitrary user page).
    await expect(page.locator('.home-view')).toBeVisible();
    await expect(page.locator('[data-testid="mobile-top-pills"]')).toBeVisible();

    // Seed a custom page, reload -> Mobile MUST still open Home, NOT the seeded page.
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Mobile Writing Note', parentId: null });
      const target = created.page ?? created;
      await window.alDafter.blocks.insert(target.id, [{ kind: 'paragraph', content: 'Testing real Android keyboard alignment.' }]);
      return target.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.home-view')).toBeVisible();

    // Open the page via sidebar drawer & test Android adjustResize IME (window.innerHeight shrinks 844 -> 504).
    await page.locator('.mobile-sidebar-logo').first().click();
    await page.locator('.tree-page-link').filter({ hasText: 'Mobile Writing Note' }).first().click();
    await page.locator('.bn-inline-content').first().click();
    await expect(page.locator('.mobile-editor-toolbar')).toBeVisible();

    // Simulate Android adjustResize + MainActivity native IME bridge (innerHeight=504, vv.height=504, native IME 340dp).
    await page.setViewportSize({ width: 390, height: 504 });
    await page.evaluate(() => {
      (window as unknown as { __alDafterSetNativeIme?: (open: boolean, h: number) => void }).__alDafterSetNativeIme?.(true, 340);
    });
    await expect(page.locator('html')).toHaveClass(/is-ime-open/);
    const androidIme = await page.evaluate(() => ({
      kbInset: getComputedStyle(document.documentElement).getPropertyValue('--kb-inset').trim(),
      kbHeight: getComputedStyle(document.documentElement).getPropertyValue('--kb-height').trim(),
    }));
    expect(androidIme.kbInset).toBe('0px');
    expect(Number.parseInt(androidIme.kbHeight, 10)).toBeGreaterThanOrEqual(300);

    // Toolbar MUST sit flush at the bottom of the resized 504px viewport (NOT pushed up 340px to the top!).
    const androidToolbar = await page.locator('.mobile-editor-toolbar').boundingBox();
    expect(androidToolbar).not.toBeNull();
    expect(androidToolbar!.y + androidToolbar!.height).toBeGreaterThanOrEqual(498);
    expect(androidToolbar!.y + androidToolbar!.height).toBeLessThanOrEqual(506);
    expect(androidToolbar!.y).toBeGreaterThan(400);

    // Restore full height & close IME, then set custom landing page and verify Mobile opens it on reload.
    await page.evaluate(() => {
      (window as unknown as { __alDafterSetNativeIme?: (open: boolean, h: number) => void }).__alDafterSetNativeIme?.(false, 0);
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async (id) => {
      await window.alDafter.settings.merge('app-settings', { landingPageId: id }, {});
    }, pageId);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.editor-title')).toHaveValue('Mobile Writing Note');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
