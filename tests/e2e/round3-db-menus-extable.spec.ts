import { test, expect, mkdtempSync, tmpdir, join, launch, collectPageErrors, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openPageById(page: Page, id: string): Promise<void> {
  await page.locator(`.page-tree-row[data-page-id="${id}"] .tree-page-link`).first().click();
}

test('Round 3 Part 2: gutter vertical alignment, clean shortcut-free menus, red-on-hover destructive items, and Help GitHub links', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3p2-menus-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const seeded = await page.evaluate(async () => {
      const host = await window.alDafter.pages.create({ title: 'R3 Menus & Gutter' });
      const child = await window.alDafter.pages.create({ title: 'R3 Linked Child', parentId: host.page.id });
      const inserted = await window.alDafter.blocks.insert(host.page.id, [
        { kind: 'heading1', content: '<p>Heading One Line</p>' },
        { kind: 'heading2', content: '<p>Heading Two Line</p>' },
        { kind: 'heading3', content: '<p>Heading Three Line</p>' },
        { kind: 'paragraph', content: '<p>Paragraph First Line</p>' },
        { kind: 'callout', content: '<p>Callout First Line</p>', data: { icon: '💡', color: 'blue' } },
        { kind: 'code', content: 'const aligned = true;', data: { language: 'javascript' } },
        { kind: 'textTable', data: { table: '{}' } },
        { kind: 'page', data: { pageId: child.page.id } },
      ]);
      const db = await window.alDafter.databases.create({
        name: 'R3 Clean DB',
        pageId: host.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 240 },
          { id: 'status', name: 'Status', type: 'status', width: 180, options: ['Not started', 'In progress', 'Done'] },
          { id: 'tags', name: 'Tags', type: 'multiSelect', width: 200, options: ['Frontend', 'Backend', 'Urgent'] },
          { id: 'notes', name: 'Notes', type: 'text', width: 260 },
          { id: 'owner', name: 'Owner', type: 'text', width: 240 },
          { id: 'budget', name: 'Budget', type: 'number', width: 200 },
        ],
      });
      return {
        pageId: host.page.id,
        childId: child.page.id,
        databaseId: db.id,
        blocks: Object.fromEntries(inserted.map((block) => [block.kind, block.id])),
      };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, seeded.pageId);
    await expect(page.locator('.blocknote-workspace')).toBeVisible();

    // 1) Block gutter (+ and grip) aligns vertically with the first text line across block types.
    for (const [kind, selector] of [
      ['heading1', 'h1.bn-inline-content'],
      ['heading2', 'h2.bn-inline-content'],
      ['heading3', 'h3.bn-inline-content'],
      ['paragraph', '.bn-block-content[data-content-type="paragraph"] .bn-inline-content'],
      ['callout', '.callout-block .bn-inline-content'],
      ['code', 'pre code'],
    ] as const) {
      const id = seeded.blocks[kind]!;
      const outer = page.locator(`.bn-block-outer[data-id="${id}"]`).first();
      await outer.scrollIntoViewIfNeeded();
      await outer.hover({ position: { x: 40, y: 12 } });
      await expect.poll(async () => {
        return page.evaluate(({ blockId, sel }) => {
          const handle = document.querySelector<HTMLElement>('.bn-side-menu [data-test="dragHandle"]')?.closest('button');
          const el = document.querySelector<HTMLElement>(`.bn-block-outer[data-id="${blockId}"] ${sel}`);
          if (!handle || !el) return 999;
          const hRect = handle.getBoundingClientRect();
          const range = document.createRange();
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          const textNode = walker.nextNode();
          let targetCenterY = el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
          if (textNode && (textNode.textContent?.trim().length ?? 0) > 0) {
            range.selectNodeContents(textNode);
            const firstRect = range.getClientRects()[0];
            if (firstRect && firstRect.height > 0) targetCenterY = firstRect.top + firstRect.height / 2;
          }
          return Math.abs((hRect.top + hRect.height / 2) - targetCenterY);
        }, { blockId: id, sel: selector });
      }, { timeout: 6000, message: `gutter alignment for ${kind}` }).toBeLessThanOrEqual(4);
    }

    // 2) Block grip menu has zero <kbd> shortcuts and Delete turns red on hover (never white).
    const paraOuter = page.locator(`.bn-block-outer[data-id="${seeded.blocks.paragraph}"]`).first();
    await paraOuter.hover({ position: { x: 40, y: 10 } });
    await page.locator('.bn-side-menu [data-test="dragHandle"]').first().click();
    const blockMenu = page.locator('.ws-block-menu');
    await expect(blockMenu).toBeVisible();
    await expect(blockMenu.locator('kbd, small, input')).toHaveCount(0);
    const blockDelete = blockMenu.getByRole('menuitem', { name: 'Delete', exact: true });
    await blockDelete.hover();
    const deleteHoverColor = await blockDelete.evaluate((el) => getComputedStyle(el).color);
    expect(deleteHoverColor).not.toBe('rgb(240, 239, 237)');
    expect(deleteHoverColor).toMatch(/^rgb\(2[1-4]\d,\s*[5-9]\d|rgb\(212,\s*76,\s*71\)|rgb\(225,\s*98,\s*89\)/);
    await page.keyboard.press('Escape');

    // 3) EX Table block grip menu obeys capability matrix: Rename + Delete, NO Turn into / Color, NO <kbd>.
    const exOuter = page.locator(`.bn-block-outer[data-id="${seeded.blocks.textTable}"]`).first();
    await exOuter.scrollIntoViewIfNeeded();
    await exOuter.hover({ position: { x: 24, y: 12 } });
    await page.locator('.bn-side-menu [data-test="dragHandle"]').first().click();
    await expect(blockMenu).toBeVisible();
    await expect(blockMenu.locator('kbd, small, input')).toHaveCount(0);
    await expect(blockMenu.getByRole('menuitem', { name: 'Rename', exact: true })).toBeVisible();
    await expect(blockMenu.getByRole('menuitem', { name: 'Delete', exact: true })).toBeVisible();
    await expect(blockMenu.getByRole('menuitem', { name: /Turn into/ })).toHaveCount(0);
    await expect(blockMenu.getByRole('menuitem', { name: /^Color/ })).toHaveCount(0);
    await page.keyboard.press('Escape');

    // 4) Topbar ••• menu & Sidebar page menu have zero <kbd>/<small> and zero Search actions box.
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const pageMenu = page.getByRole('menu', { name: 'Page actions' });
    await expect(pageMenu).toBeVisible();
    await expect(pageMenu.locator('kbd, small, input')).toHaveCount(0);
    const topbarTrash = pageMenu.getByRole('menuitem', { name: 'Move to Trash', exact: true });
    await topbarTrash.hover();
    const trashHoverColor = await topbarTrash.evaluate((el) => getComputedStyle(el).color);
    expect(trashHoverColor).toMatch(/^rgb\(2[1-4]\d,\s*[5-9]\d|rgb\(212,\s*76,\s*71\)|rgb\(225,\s*98,\s*89\)/);
    await page.keyboard.press('Escape');

    const treeRow = page.locator(`.page-tree-row[data-page-id="${seeded.pageId}"]`);
    await treeRow.hover();
    await treeRow.getByRole('button', { name: /Delete, duplicate, and more/ }).click();
    const sidebarMenu = page.locator('.sidebar-page-menu');
    await expect(sidebarMenu).toBeVisible();
    await expect(sidebarMenu.locator('kbd, small')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // 5) Embedded Database: clean gutter tooltip, zero misleading empty-filter text, sticky centered +/...,
    //    non-overlapping PropertyEditor X, PropertyVisibility X, full IconPicker, and tinted Status/Multi-select pills.
    const dbView = page.locator('.database-view').first();
    await dbView.scrollIntoViewIfNeeded();
    await expect(dbView).toBeVisible();
    // Brand-new 0-row DB with no active filters must NOT show "No rows match the current filters."
    await expect(dbView.getByText('No rows match the current filters.')).toHaveCount(0);

    // Embedded database gutter tooltip reads "Drag to move, click to open menu".
    const dbGrip = dbView.locator('.database-embedded-grip');
    await dbGrip.hover();
    await expect(page.getByRole('tooltip', { name: 'Drag to move, click to open menu' })).toBeVisible();

    // Wide table + / ... header cell stays pinned sticky at the visible right edge of .table-scroll at 1280x720.
    await page.setViewportSize({ width: 1280, height: 720 });
    const stickyMetrics = await dbView.evaluate((root) => {
      const scroller = root.querySelector<HTMLElement>('.table-scroll');
      const cell = root.querySelector<HTMLElement>('thead th.add-property-cell');
      if (!scroller || !cell) return null;
      const sr = scroller.getBoundingClientRect();
      const cr = cell.getBoundingClientRect();
      return {
        position: getComputedStyle(cell).position,
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        scrollerRight: Math.round(sr.right),
        cellRight: Math.round(cr.right),
        insideScroller: cr.left >= sr.left - 1 && cr.right <= sr.right + 2,
      };
    });
    expect(stickyMetrics?.position).toBe('sticky');
    expect(stickyMetrics!.scrollWidth).toBeGreaterThan(stickyMetrics!.clientWidth);
    expect(stickyMetrics?.insideScroller).toBe(true);

    // View settings popover at 720p must NEVER overlap the 80px two-tier topbar (top >= 80).
    await dbView.getByRole('button', { name: 'View settings', exact: true }).click();
    const vsPopover = page.getByRole('dialog', { name: 'View settings' });
    await expect(vsPopover).toBeVisible();
    const vsTop = await vsPopover.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    expect(vsTop).toBeGreaterThanOrEqual(80);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1440, height: 900 });

    // Open Add property popover: X button must not overlap the property name input.
    await dbView.getByRole('button', { name: 'Add property', exact: true }).click();
    const propEditor = page.getByRole('dialog', { name: 'Property settings' });
    await expect(propEditor).toBeVisible();
    const editorOverlap = await propEditor.evaluate((root) => {
      const closeBtn = root.querySelector<HTMLElement>('.property-editor-close')?.getBoundingClientRect();
      const inputBox = root.querySelector<HTMLElement>('.property-picker-name')?.getBoundingClientRect();
      if (!closeBtn || !inputBox) return true;
      return !(closeBtn.bottom <= inputBox.top + 1 || closeBtn.right <= inputBox.left || closeBtn.left >= inputBox.right);
    });
    expect(editorOverlap).toBe(false);
    await propEditor.getByRole('button', { name: 'Close property settings', exact: true }).click();

    // Property visibility popover has an X close button.
    await dbView.getByRole('button', { name: 'Show or hide properties', exact: true }).click();
    const propVis = page.getByRole('dialog', { name: 'View settings' });
    await expect(propVis).toBeVisible();
    await propVis.getByRole('button', { name: 'Close property visibility', exact: true }).click();
    await expect(propVis).toHaveCount(0);

    // Add a row, pick a Status option (tinted pill inside dropdown), and pick Multi-select pills.
    await dbView.getByRole('button', { name: 'New page', exact: true }).click();
    const statusBtn = dbView.locator('tbody .database-status').first();
    await expect(statusBtn).toBeVisible();
    await statusBtn.click();
    const statusPopover = page.getByRole('listbox', { name: 'Status options' });
    await expect(statusPopover).toBeVisible();
    const doneOption = statusPopover.locator('.status-pill.status-done');
    await expect(doneOption).toBeVisible();
    const doneBg = await doneOption.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(doneBg).not.toBe('rgba(0, 0, 0, 0)');
    await doneOption.click();
    await expect(statusBtn).toHaveText('Done');

    const tagsCell = dbView.locator('tbody .database-multiselect-trigger').first();
    await tagsCell.click();
    const tagsPopover = page.getByRole('listbox', { name: 'Tags options' });
    await expect(tagsPopover).toBeVisible();
    await tagsPopover.getByRole('option', { name: 'Frontend', exact: true }).click();
    await tagsPopover.getByRole('option', { name: 'Urgent', exact: true }).click();
    await page.keyboard.press('Escape');
    await expect(tagsCell.locator('.status-pill')).toHaveCount(2);

    // 6) Sidebar Help (?) popover includes Report an issue + Help & shortcuts includes shortcuts & GitHub buttons.
    await page.getByRole('button', { name: 'Help and shortcuts', exact: true }).click();
    const helpMenu = page.getByRole('menu', { name: 'Help and shortcuts' });
    await expect(helpMenu.getByRole('menuitem', { name: 'Report an issue', exact: true })).toBeVisible();
    await helpMenu.getByRole('menuitem', { name: 'Help & shortcuts', exact: true }).click();
    await expect(page.getByText('Formatting & EX Table', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Report an issue', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open GitHub', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Round 3 Part 2: EX Table multi-sheet formulas, cross-sheet live recalc, sheet rename rewriting, AutoSum, and reload persistence', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3p2-extable-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'EX Workbook QA' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    const pagesBefore = await page.evaluate(async () => (await window.alDafter.pages.list(true)).length);

    // Insert via /ex table slash command.
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/ex table');
    await page.locator('.ws-slash-item').filter({ hasText: 'EX Table' }).first().click();
    const ex = page.locator('.text-table-block').first();
    await expect(ex).toBeVisible();

    // Default workbook has 2 sheets: Sheet 1 and Summary.
    const sheetTabs = ex.getByRole('tablist', { name: 'EX Table sheets' });
    await expect(sheetTabs.getByRole('tab', { name: 'Sheet 1', exact: true })).toBeVisible();
    await expect(sheetTabs.getByRole('tab', { name: 'Summary', exact: true })).toBeVisible();

    // Formula =C2*D2 evaluates to 480.00 in Total column (row 1: Qty 4 * 120 = 480) and Sum = 1,780.00.
    await expect(ex.getByLabel('Total cell').first()).toHaveValue('480.00');
    await expect(ex.locator('tfoot .text-table-calc-value').first()).toHaveText('1,780.00');

    // Switch to Summary sheet and confirm cross-sheet formula =SUM('Sheet 1'!E2:E4) evaluates to 1,780.00.
    await sheetTabs.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(ex.getByLabel('Value cell').first()).toHaveValue('1,780.00');

    // Switch back to Sheet 1, edit Qty in row 1 from 4 -> 10, verify live recalc on both sheets.
    await sheetTabs.getByRole('tab', { name: 'Sheet 1', exact: true }).click();
    const qtyInput = ex.getByLabel('Qty cell').first();
    await qtyInput.fill('10');
    await qtyInput.press('Enter');
    await expect(ex.getByLabel('Total cell').first()).toHaveValue('1,200.00');
    await expect(ex.locator('tfoot .text-table-calc-value').first()).toHaveText('2,500.00');

    await sheetTabs.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(ex.getByLabel('Value cell').first()).toHaveValue('2,500.00');

    // Rename Sheet 1 -> Q1 Budget and verify Summary's cross-sheet formula rewrites cleanly without #REF!.
    await sheetTabs.getByRole('tab', { name: 'Sheet 1', exact: true }).dblclick();
    const sheetRename = sheetTabs.getByLabel('Sheet name');
    await expect(sheetRename).toBeVisible();
    await sheetRename.fill('Q1 Budget');
    await sheetRename.press('Enter');
    await expect(sheetTabs.getByRole('tab', { name: 'Q1 Budget', exact: true })).toBeVisible();

    await sheetTabs.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(ex.getByLabel('Value cell').first()).toHaveValue('2,500.00');
    await ex.getByLabel('Value cell').first().click();
    await expect(ex.getByLabel('Formula bar')).toHaveValue("=SUM('Q1 Budget'!E2:E4)");

    // Add a 3rd sheet via + Add sheet, add rows, and use AutoSum on the Qty column.
    await sheetTabs.getByRole('button', { name: 'Add sheet', exact: true }).click();
    await expect(sheetTabs.getByRole('tab', { name: 'Sheet 3', exact: true })).toBeVisible();
    await ex.getByRole('button', { name: 'New EX table row', exact: true }).click();
    await ex.getByRole('button', { name: 'New EX table row', exact: true }).click();
    const s3Qty = ex.getByLabel('Qty cell');
    await s3Qty.nth(0).fill('25');
    await s3Qty.nth(1).fill('75');
    await s3Qty.nth(2).click();
    await ex.getByRole('button', { name: 'Formulas', exact: true }).click();
    await page.getByRole('menu', { name: 'Insert formula' }).getByRole('menuitem', { name: /SUM/ }).click();
    await expect(s3Qty.nth(2)).toHaveValue('100');

    // Persist across reload and confirm ZERO extra pages were created.
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'textTable' && JSON.stringify(block.data).includes('Q1 Budget') && JSON.stringify(block.data).includes('Sheet 3'));
    }, pageId), { timeout: 15000 }).toBe(true);
    expect(await page.evaluate(async () => (await window.alDafter.pages.list(true)).length)).toBe(pagesBefore);

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    const reopened = page.locator('.text-table-block').first();
    await expect(reopened.getByRole('tab', { name: 'Q1 Budget', exact: true })).toBeVisible();
    await expect(reopened.getByRole('tab', { name: 'Summary', exact: true })).toBeVisible();
    await expect(reopened.getByRole('tab', { name: 'Sheet 3', exact: true })).toBeVisible();
    await reopened.getByRole('tab', { name: 'Summary', exact: true }).click();
    await expect(reopened.getByLabel('Value cell').first()).toHaveValue('2,500.00');
    await reopened.getByRole('tab', { name: 'Sheet 3', exact: true }).click();
    await expect(reopened.getByLabel('Qty cell').nth(2)).toHaveValue('100');

    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Round 3 Part 2: Collapse sections on startup in Settings -> Sidebar collapses all sections on launch and lets user expand freely', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-r3p2-collapse-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // Seed Favorites, Private, a custom Work section, and an unassigned Other page.
    const seeded = await page.evaluate(async () => {
      const fav = await window.alDafter.pages.create({ title: 'Fav Alpha' });
      await window.alDafter.pages.update(fav.page.id, { favorite: true });
      const workPage = await window.alDafter.pages.create({ title: 'Work Beta' });
      const otherPage = await window.alDafter.pages.create({ title: 'Loose Gamma' });
      const existing = await window.alDafter.settings.get<Record<string, unknown>>('app-settings', {});
      await window.alDafter.settings.set('app-settings', {
        ...existing,
        sidebarGroups: [
          { id: 'private', name: 'Private', pageIds: [fav.page.id] },
          { id: 'work', name: 'Work', pageIds: [workPage.page.id] },
        ],
      });
      return { favId: fav.page.id, workId: workPage.page.id, otherId: otherPage.page.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // Default (setting OFF): all sections start expanded.
    await expect(page.locator('.sidebar-group[aria-label="Private pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-group[aria-label="Work pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-favorites-section .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-other-pages .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-group[aria-label="Work pages"]').getByText('Work Beta')).toBeVisible();

    // Open Settings -> Sidebar and toggle "Collapse sections on startup" ON.
    await openSettings(page);
    await page.locator('.settings-nav').getByRole('button', { name: 'Sidebar', exact: true }).click();
    const toggle = page.getByRole('switch', { name: 'Collapse sections on startup', exact: true });
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.sidebar-preview .sidebar-preview-row').first()).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    // Live sidebar preview immediately collapses its section rows.
    await expect(page.locator('.sidebar-preview-section .sidebar-preview-row')).toHaveCount(1); // only Databases row remains
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // Verify P2P snapshot carries the setting.
    const syncedFlag = await page.evaluate(async () => (await window.alDafter.p2p.snapshot()).workspaceSettings?.sidebarSectionsCollapsedOnStartup);
    expect(syncedFlag).toBe(true);

    // Reload (simulating fresh app launch): ALL sidebar sections start collapsed.
    await page.reload();
    await page.waitForSelector('.app-shell');
    for (const label of ['Favorites pages', 'Private pages', 'Work pages', 'Other pages']) {
      await expect(page.locator(`.sidebar-group[aria-label="${label}"] .sidebar-group-toggle`)).toHaveAttribute('aria-expanded', 'false');
    }
    await expect(page.locator('.sidebar-group[aria-label="Work pages"]').getByText('Work Beta')).toHaveCount(0);
    await expect(page.locator('.sidebar-other-pages').getByText('Loose Gamma')).toHaveCount(0);

    // User can still expand any section freely during the session.
    await page.locator('.sidebar-group[aria-label="Work pages"] .sidebar-group-toggle').click();
    await expect(page.locator('.sidebar-group[aria-label="Work pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-group[aria-label="Work pages"]').getByText('Work Beta')).toBeVisible();
    // Other sections stay collapsed.
    await expect(page.locator('.sidebar-group[aria-label="Private pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'false');

    // Clicking "+" on a collapsed section auto-expands it so the new page is visible.
    await page.locator('.sidebar-group[aria-label="Private pages"]').hover();
    await page.locator('.sidebar-group[aria-label="Private pages"]').getByRole('button', { name: 'Add a page to Private', exact: true }).click();
    await expect(page.locator('.sidebar-group[aria-label="Private pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');

    // Turning the setting back OFF and reloading restores expanded-by-default startup.
    await openSettings(page);
    await page.locator('.settings-nav').getByRole('button', { name: 'Sidebar', exact: true }).click();
    await page.getByRole('switch', { name: 'Collapse sections on startup', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Collapse sections on startup', exact: true })).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('.sidebar-group[aria-label="Work pages"] .sidebar-group-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.sidebar-group[aria-label="Work pages"]').getByText('Work Beta')).toBeVisible();

    expect(seeded.workId).toBeTruthy();
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Deep QA fixes: frozen columns keep sticky +/... clickable at 480px and Arabic CSV merge skips header row', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-deep-db-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 480, height: 800 });

    const seeded = await page.evaluate(async () => {
      const db = await window.alDafter.databases.create({
        name: 'Frozen Narrow DB',
        pageId: null,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
          { id: 'col3', name: 'Priority', type: 'text' },
          { id: 'col4', name: 'Owner', type: 'text' },
          { id: 'col5', name: 'Notes', type: 'text' },
          { id: 'col6', name: 'Budget', type: 'number' },
        ],
        rows: [{ title: 'Alpha', status: 'In progress', col3: 'High', col4: 'Mostafa', col5: 'Detail', col6: 500 }],
      });
      const existingViews = Array.isArray((db.viewConfig as Record<string, unknown> | undefined)?.views)
        ? ((db.viewConfig as { views: Array<Record<string, unknown>> }).views).map((v) => ({
          ...v,
          config: { ...((v.config as Record<string, unknown>) ?? {}), frozenUpTo: 'status' },
        }))
        : [{ id: 'default-table', name: 'Table', type: 'table', config: { frozenUpTo: 'status' }, filters: [], sorts: [] }];
      await window.alDafter.databases.setView(db.id, 'table', {
        frozenUpTo: 'status',
        views: existingViews,
        activeViewId: String(existingViews[0]?.id ?? 'default-table'),
      });
      return { databaseId: db.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar').getByRole('button', { name: 'Frozen Narrow DB' }).first().click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Scroll right and confirm the pinned + / ... cell sits above frozen columns and is hit-testable.
    const hitCheck = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.table-scroll');
      if (scroller) scroller.scrollLeft = 240;
      const addBtn = document.querySelector<HTMLElement>('.add-property-cell button[aria-label="Add property"]');
      const addTh = document.querySelector<HTMLElement>('.add-property-cell');
      const frozenTh = document.querySelector<HTMLElement>('thead th.is-frozen');
      if (!addBtn || !addTh || !frozenTh) return null;
      const rect = addBtn.getBoundingClientRect();
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        addZ: Number(getComputedStyle(addTh).zIndex),
        frozenZ: Number(getComputedStyle(frozenTh).zIndex),
        hitButton: Boolean(topEl && (topEl === addBtn || addBtn.contains(topEl))),
      };
    });
    expect(hitCheck).not.toBeNull();
    expect(hitCheck!.addZ).toBeGreaterThan(hitCheck!.frozenZ);
    expect(hitCheck!.hitButton).toBe(true);

    // Merge an Arabic UTF-8 CSV into the English DB: header row must be skipped, quoted comma preserved.
    await page.locator('input[aria-label="Merge CSV file"]').setInputFiles({
      name: 'arabic.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('الاسم,الوصف,فارغ\n"صف واحد, مع فاصلة",مرحبا,\n', 'utf8'),
    });
    await expect.poll(async () => {
      const detail = await page.evaluate(async (id) => window.alDafter.databases.get(id), seeded.databaseId);
      return detail.rows.map((r) => String(r.cells.title ?? ''));
    }, { timeout: 15000 }).toEqual(['Alpha', 'صف واحد, مع فاصلة']);

    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
