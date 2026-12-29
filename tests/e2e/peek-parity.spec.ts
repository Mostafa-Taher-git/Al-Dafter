import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, openSettings, removeTestDir, seedSprint5Database } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// Batch 3 — modals & peeks. Evidence: docs/parity/specs/peeks-modals.md
// REFERENCE = /reference-era benchmark measurements (side 50% + 12px resizer, center
// 975x649 r12 backdrop rgba(15,15,15,.8), Quick Find 1006x700 r20, settings
// min(82vh,720px)). Confirm dialog geometry/colour = PROVISIONAL (B3-1).

test('side peek opens over the open page — both editors stay mounted (substrate fix)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.page-tree-row').filter({ hasText: 'Notes & drafts' }).locator('.tree-page-link').click();
    await expect(page.locator('.board-column')).toHaveCount(4);

    await page.locator('.board-card').first().click({ position: { x: 8, y: 8 } });
    const peek = page.locator('.page-peek.side-peek');
    await expect(peek).toBeVisible();
    await expect(peek).toHaveAttribute('aria-label', 'Side Peek');

    // page + peek coexist: main keeps the page, peek holds the card
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Notes & drafts');
    await expect(peek.locator('.editor-title')).toHaveValue('Game ideas backlog');

    // shell + geometry (REFERENCE): Side Peek auto-collapses the sidebar for breathing room,
    // splits the workspace body 50/50 with a 12px resizer, and lets the user reopen the sidebar anytime.
    await expect(page.locator('.app-shell')).toHaveClass(/has-side-peek/);
    await expect(page.locator('.app-shell')).toHaveClass(/sidebar-collapsed/);
    const tabRowBox = await page.locator('.topbar-tab-row').boundingBox();
    const peekHeaderBox = await peek.locator('.peek-header').boundingBox();
    expect(peekHeaderBox?.y ?? 0).toBeGreaterThanOrEqual((tabRowBox?.y ?? 0) + (tabRowBox?.height ?? 0) - 1);
    const bodyBox = await page.locator('.workspace-body').boundingBox();
    const peekBox = await peek.boundingBox();
    expect(peekBox?.width).toBeCloseTo((bodyBox?.width ?? 0) / 2, 0);
    expect((await page.locator('.peek-resizer').boundingBox())?.width).toBeCloseTo(12, 0);

    // peek edits never touch the main editor
    await peek.locator('.editor-title').fill('Renamed in peek');
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Notes & drafts');

    await page.keyboard.press('Escape');
    await expect(peek).toBeHidden();
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Notes & drafts');
    await expect(page.locator('.app-shell')).not.toHaveClass(/sidebar-collapsed/);
    await expect(page.locator('.sidebar')).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('center peek geometry over the page (REFERENCE) with edit isolation', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('.page-tree-row').filter({ hasText: 'Studue Web' }).locator('.tree-page-link').click();
    await expect(page.locator('.gallery-card')).toHaveCount(3);
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Studue Web');

    await page.locator('.gallery-card').first().click({ position: { x: 160, y: 16 } });
    const center = page.locator('.center-peek');
    await expect(center).toBeVisible();
    const box = await center.boundingBox();
    expect(box?.width).toBeCloseTo(975, 0);
    expect(box?.height).toBeCloseTo(649, 0);
    expect(await center.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('12px');
    expect(await page.locator('.center-peek-backdrop').evaluate((el) => getComputedStyle(el).backgroundColor))
      .toBe('rgba(15, 15, 15, 0.8)');

    // page behind stays live
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Studue Web');
    await center.locator('.editor-title').fill('Calculus I edited');
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Studue Web');

    await page.keyboard.press('Escape');
    await expect(center).toBeHidden();
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Studue Web');
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Center Peek and Side Peek header actions work: cover, icon, comment, customize layout', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Peek cover DB', pageId: null, viewType: 'gallery',
        columns: [{ id: 'title', name: 'Name', type: 'text', width: 280 }],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Coverless row' }, { icon: '📄' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Peek cover DB' }).click();
    await expect(page.locator('.gallery-card')).toHaveCount(1);
    await page.locator('.gallery-card').first().click({ position: { x: 160, y: 16 } });

    // ── Center Peek ────────────────────────────────────────────────────────
    const center = page.locator('.center-peek');
    await expect(center).toBeVisible();
    await expect(center.getByRole('button', { name: 'Add cover', exact: true })).toBeVisible();
    await center.getByRole('button', { name: 'Add cover', exact: true }).click();
    const coverMenu = page.locator('.cover-menu');
    await expect(coverMenu).toBeVisible();
    await coverMenu.getByRole('tab', { name: 'Gallery', exact: true }).click();
    await coverMenu.locator('.cover-grid button').first().click();
    await expect(center.locator('.page-cover-image')).toBeVisible();

    // Switch the same preview to Side Peek via the hover-revealed peek-mode menu and change the cover from there.
    await center.locator('.peek-header').hover();
    await center.getByRole('button', { name: 'Switch peek mode', exact: true }).click();
    await page.getByRole('menuitemradio', { name: 'Side peek', exact: true }).click();
    const side = page.locator('.page-peek.side-peek');
    await expect(side).toBeVisible();
    await side.locator('.page-cover').hover();
    await side.locator('.cover-actions button').filter({ hasText: 'Change' }).click();
    await expect(coverMenu).toBeVisible();
    await coverMenu.getByRole('tab', { name: 'Album', exact: true }).click();
    await coverMenu.locator('.cover-grid button').first().click();
    await expect(side.locator('.page-cover-image')).toBeVisible();

    // Icon, comment and layout editor from the peek header.
    await side.getByRole('button', { name: 'Change page icon' }).click();
    const iconPicker = page.getByRole('dialog', { name: 'Choose page icon' });
    await expect(iconPicker).toBeVisible();
    await iconPicker.getByRole('tab', { name: 'Icons', exact: true }).click();
    await iconPicker.getByLabel('Filter icons').fill('rocket');
    await iconPicker.getByRole('gridcell', { name: 'Rocket', exact: true }).click();
    await expect(iconPicker).toBeHidden();
    await side.getByRole('button', { name: 'Add comment', exact: true }).click();
    await expect(side.locator('.page-comments')).toBeVisible();
    await side.getByRole('button', { name: 'More peek page actions' }).click();
    await page.getByRole('menuitem', { name: 'Customize layout' }).click();
    const layout = page.locator('.layout-editor');
    await expect(layout).toBeVisible();
    await layout.getByRole('button', { name: /Cancel/ }).click();
    await expect(layout).toBeHidden();

    // The changed cover persisted: reopening the card shows it again.
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
    await page.locator('.gallery-card').first().click({ position: { x: 160, y: 16 } });
    await expect(page.locator('.center-peek .page-cover-image')).toBeVisible();
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('Delete property shows the confirm dialog (copy per walkthrough; geometry PROVISIONAL)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedSprint5Database(page);
    await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    const headersBefore = await page.locator('.data-table th').count();
    await page.locator('.data-table th .database-property').filter({ hasText: 'Status' }).click();
    const propMenu = page.getByRole('menu', { name: 'Status property menu' });
    await expect(propMenu).toBeVisible();
    await propMenu.getByRole('menuitem', { name: 'Delete property', exact: true }).click();

    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText('Delete "Status" from Sprint 5 DB?');
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(confirm.getByRole('button', { name: 'Delete' })).toBeVisible();

    // Cancel keeps the property
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await expect(page.locator('.data-table th')).toHaveCount(headersBefore);

    // Delete removes it (mutation is async - assert with retry). The property
    // menu stays open behind the confirm dialog after Cancel.
    await expect(propMenu.getByRole('menuitem', { name: 'Delete property', exact: true })).toBeVisible();
    await propMenu.getByRole('menuitem', { name: 'Delete property', exact: true }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('alertdialog')).toBeHidden();
    await expect(page.locator('.data-table th')).toHaveCount(headersBefore - 1);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
  test(`settings shell height min(82vh,720px) at ${viewport.width}x${viewport.height}`, async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      await page.setViewportSize(viewport);
      await openSettings(page);
      const modal = page.locator('.settings-modal');
      await expect(modal).toBeVisible();
      const expected = Math.min(Math.round(viewport.height * 0.82), 720);
      expect((await modal.boundingBox())?.height).toBeCloseTo(expected, 0);
    } finally {
      await app?.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
}

test('Escape closes the peek menus before the peek itself', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedSprint5Database(page);
    await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
    await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });
    const peek = page.getByRole('region', { name: 'Side Peek' });
    await expect(peek).toBeVisible();
    await peek.locator('.peek-header').hover();
    await peek.getByRole('button', { name: 'Switch peek mode', exact: true }).click();
    await expect(page.locator('.peek-mode-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.peek-mode-menu')).toHaveCount(0);
    await expect(peek).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(peek).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

