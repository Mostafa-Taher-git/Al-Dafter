import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

/**
 * Phase 3 database engine: TanStack Table + @tanstack/react-virtual +
 * dnd-kit board/column interactions, verified live in Electron with zero
 * console/page errors and zero UI error banners.
 */

async function seedTableDatabase(page: Page): Promise<{ databaseId: string; rowIds: Record<string, string> }> {
  const seeded = await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Engine table DB',
      pageId: null,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 280 },
        { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Doing', 'Done'] },
        { id: 'score', name: 'Score', type: 'number', width: 120 },
      ],
    });
    const rowIds: Record<string, string> = {};
    for (let index = 0; index < 130; index += 1) {
      const created = await window.alDafter.databaseRows.add(database.id, {
        title: `Row ${index}`,
        status: ['Todo', 'Doing', 'Done'][index % 3],
        score: index,
      });
      rowIds[`Row ${index}`] = created.id;
    }
    return { databaseId: database.id, rowIds };
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.database-row').filter({ hasText: 'Engine table DB' }).click();
  await expect(page.locator('.data-table')).toBeVisible();
  return seeded;
}

async function seedBoardDatabase(page: Page): Promise<{ databaseId: string; ids: Record<string, string> }> {
  const seeded = await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Engine board DB',
      pageId: null,
      viewType: 'board',
      viewConfig: { groupBy: 'status', boardColumns: ['Todo', 'Doing', 'Done'] },
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 220 },
        { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Doing', 'Done'] },
        { id: 'done', name: 'Done', type: 'checkbox' },
      ],
    });
    const ids: Record<string, string> = {};
    for (const [title, status] of [['Alpha', 'Todo'], ['Bravo', 'Todo'], ['Charlie', 'Doing'], ['Delta', 'Todo']] as const) {
      const created = await window.alDafter.databaseRows.add(database.id, { title, status, done: false });
      ids[title] = created.id;
    }
    return { databaseId: database.id, ids };
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.database-row').filter({ hasText: 'Engine board DB' }).click();
  await expect(page.locator('.board-column')).toHaveCount(3);
  return seeded;
}

async function openDatabaseRow(page: Page, name: string): Promise<void> {
  await page.locator('.database-row').filter({ hasText: name }).click();
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 15 });
  await page.mouse.up();
}

test('table engine virtualizes 120+ rows, keeps sticky headers, resize, bulk edit and column reorder', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-engine-table-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    const { databaseId, rowIds } = await seedTableDatabase(page);

    // @tanstack/react-virtual windows the DOM for large tables.
    await expect(page.locator('.table-scroll')).toHaveClass(/is-virtualized/);
    const rendered = await page.locator('.data-table tbody tr[data-row-id]').count();
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(120);

    // Sticky header inside the bounded scroll container.
    expect(await page.locator('.data-table thead th').first().evaluate((element) => getComputedStyle(element).position)).toBe('sticky');
    expect(await page.locator('.data-table thead th').first().evaluate((element) => getComputedStyle(element).top)).toBe('0px');

    // Scrolling reveals the bottom rows instead of mounting all 130.
    await page.locator('.table-scroll').evaluate((element) => {
      element.scrollTop = element.scrollHeight;
      element.dispatchEvent(new Event('scroll'));
    });
    await expect(page.locator(`.data-table tbody tr[data-row-id="${rowIds['Row 129']}"]`)).toBeVisible();
    const afterScroll = await page.locator('.data-table tbody tr[data-row-id]').count();
    expect(afterScroll).toBeLessThan(120);
    await page.locator('.table-scroll').evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll'));
    });
    await expect(page.locator(`.data-table tbody tr[data-row-id="${rowIds['Row 0']}"]`)).toBeVisible();

    // Column resize persists through SQLite + Yjs.
    const nameResizer = page.getByRole('separator', { name: 'Resize Name', exact: true });
    await nameResizer.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.database.columns.find((column) => column.id === 'title')?.width;
    }, databaseId)).toBeGreaterThan(280);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Engine table DB');
    await expect(page.locator('.data-table')).toBeVisible();
    expect((await page.locator('.data-table th').nth(1).boundingBox())?.width).toBeGreaterThan(280);

    // Bulk select through the TanStack row model (all 130 rows, virtualized DOM).
    const selectAll = page.getByRole('checkbox', { name: 'Select all rows' });
    await selectAll.check();
    await expect(page.locator('.bulk-edit-count')).toHaveText('130 selected');
    await selectAll.uncheck();
    await expect(page.locator('.bulk-edit-bar')).toHaveCount(0);

    // Per-row selection + bulk edit of one property.
    const rowBoxes = page.locator('.data-table tbody tr[data-row-id] .table-select-cell input');
    const selectedIds: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const checkbox = rowBoxes.nth(index);
      selectedIds.push((await checkbox.locator('xpath=ancestor::tr').getAttribute('data-row-id'))!);
      await checkbox.check();
    }
    await expect(page.locator('.bulk-edit-count')).toHaveText('3 selected');
    await page.getByRole('button', { name: 'Edit Status', exact: true }).click();
    await page.getByLabel('Bulk edit value').click();
    await page.locator('.ws-select-option[data-value="Done"]').click();
    await page.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(page.locator('.bulk-edit-bar')).toHaveCount(0);
    await expect.poll(() => page.evaluate(async ({ id, rowIds }) => {
      const detail = await window.alDafter.databases.get(id);
      return rowIds.map((rowId) => detail.rows.find((row) => row.id === rowId)?.cells.status);
    }, { id: databaseId, rowIds: selectedIds })).toEqual(['Done', 'Done', 'Done']);

    // Column drag-to-reorder persists to SQLite + Yjs and survives reload.
    const statusHeader = page.locator('.data-table th').filter({ has: page.getByRole('button', { name: 'Status', exact: true }) });
    const nameHeader = page.locator('.data-table th').filter({ has: page.getByRole('button', { name: 'Name', exact: true }) });
    const statusBox = await statusHeader.boundingBox();
    const nameBox = await nameHeader.boundingBox();
    await drag(page, { x: statusBox!.x + statusBox!.width / 2, y: statusBox!.y + statusBox!.height / 2 }, { x: nameBox!.x + nameBox!.width / 2, y: nameBox!.y + nameBox!.height / 2 });
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.database.columns.map((column) => column.id);
    }, databaseId)).toEqual(['status', 'title', 'score']);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Engine table DB');
    await expect(page.locator('.data-table')).toBeVisible();
    expect(await page.locator('.data-table th .database-property-name').allTextContents()).toEqual(['Status', 'Name', 'Score']);

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('board engine groups by the real property and persists dnd-kit cross-column and within-column drops', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-engine-board-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    const { databaseId, ids } = await seedBoardDatabase(page);

    // Strict property-based grouping: real options only, zero fake columns, zero duplication.
    const headers = page.locator('.board-column-header strong');
    expect(await headers.allTextContents()).toEqual(['Todo', 'Doing', 'Done']);
    expect(await headers.allTextContents()).not.toContain('Not started');
    expect(await headers.allTextContents()).not.toContain('In progress');
    const counts = page.locator('.board-count');
    expect(await counts.allTextContents()).toEqual(['3', '1', '0']);
    const cardIds = await page.locator('.board-card').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-row-id')));
    expect(cardIds).toHaveLength(4);
    expect(new Set(cardIds).size).toBe(4);

    // Unchecked checkbox never renders as `false`, and no hardcoded card metadata leaks.
    for (const text of await page.locator('.board-card').allTextContents()) expect(text).not.toContain('false');

    // Within-column reorder: Delta above Alpha, persisted as config.cardOrder.
    const deltaBox = await page.locator(`.board-card[data-row-id="${ids.Delta}"]`).boundingBox();
    const alphaBox = await page.locator(`.board-card[data-row-id="${ids.Alpha}"]`).boundingBox();
    await drag(page, { x: deltaBox!.x + 5, y: deltaBox!.y + 5 }, { x: alphaBox!.x + 5, y: alphaBox!.y + 5 });
    await expect.poll(() => page.locator('.board-column').first().locator('.board-card').evaluateAll((cards) => cards.map((card) => card.querySelector<HTMLInputElement>('input')?.value ?? card.querySelector('.board-card-title-text')?.textContent ?? card.textContent))).toEqual(['Delta', 'Alpha', 'Bravo']);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { cardOrder?: string[] } }> | undefined;
      return views?.[0]?.config?.cardOrder?.slice(0, 3) ?? [];
    }, databaseId)).toEqual([ids.Delta, ids.Alpha, ids.Bravo]);

    // Cross-column drag: Alpha moves Todo → Done, counts update immediately and persist.
    const alphaCard = page.locator(`.board-card[data-row-id="${ids.Alpha}"]`);
    const doneColumn = page.locator('.board-column').filter({ has: page.locator('.board-column-header strong', { hasText: 'Done' }) });
    const alphaBox2 = await alphaCard.boundingBox();
    const doneBox = await doneColumn.boundingBox();
    await drag(page, { x: alphaBox2!.x + 5, y: alphaBox2!.y + 5 }, { x: doneBox!.x + doneBox!.width / 2, y: doneBox!.y + 40 });
    await expect.poll(() => page.locator('.board-count').allTextContents()).toEqual(['2', '1', '1']);
    await expect.poll(() => page.evaluate(async ({ id, rowId }) => {
      const detail = await window.alDafter.databases.get(id);
      return detail.rows.find((row) => row.id === rowId)?.cells.status;
    }, { id: databaseId, rowId: ids.Alpha })).toBe('Done');

    // Both orders survive a full reload (view config is persisted, not local state).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Engine board DB');
    await expect(page.locator('.board-column')).toHaveCount(3);
    expect(await page.locator('.board-count').allTextContents()).toEqual(['2', '1', '1']);
    expect(await page.locator('.board-column').first().locator('.board-card').evaluateAll((cards) => cards.map((card) => card.querySelector<HTMLInputElement>('input')?.value ?? card.querySelector('.board-card-title-text')?.textContent ?? card.textContent))).toEqual(['Delta', 'Bravo']);
    await expect(page.locator(`.board-column`).filter({ has: page.locator('.board-column-header strong', { hasText: 'Done' }) }).locator(`.board-card[data-row-id="${ids.Alpha}"]`)).toHaveCount(1);

    // Click vs drag safety: a plain card click still opens the row page.
    await page.locator('.board-card').first().click({ position: { x: 5, y: 5 } });
    await expect(page.locator('.page-peek.side-peek')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-peek')).toHaveCount(0);

    // Right-click still opens the Radix card menu.
    await page.locator('.board-card').first().click({ button: 'right' });
    await expect(page.getByRole('menu', { name: 'Card actions' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Card actions' })).toHaveCount(0);

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('board column colors and inline + New group persist to view config', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-engine-board-colors-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    const { databaseId } = await seedBoardDatabase(page);

    // Column ••• → Colors → Brown tints the column and persists in viewConfig.columnColors.
    await page.getByRole('button', { name: 'Todo options' }).click();
    const columnMenu = page.locator('.column-popover');
    await expect(columnMenu).toBeVisible();
    await expect(columnMenu.getByText('Colors', { exact: true })).toBeVisible();
    await expect(columnMenu.getByRole('button', { name: 'Default' })).toHaveAttribute('aria-pressed', 'true');
    await columnMenu.getByRole('button', { name: 'Brown' }).click();
    const todoColumn = page.locator('.board-column').filter({ has: page.locator('.board-column-header strong', { hasText: 'Todo' }) });
    await expect(todoColumn).toHaveAttribute('data-color', 'brown');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { columnColors?: Record<string, string> } }> | undefined;
      return views?.[0]?.config?.columnColors;
    }, databaseId)).toEqual({ Todo: 'brown' });
    // The header pill badge replaces the old square dot.
    await expect(todoColumn.locator('.board-column-pill strong')).toHaveText('Todo');
    await expect(todoColumn.locator('.board-status-dot')).toHaveCount(0);

    // + New group: inline input with Done ↵ appends the option and the column.
    await page.getByRole('button', { name: 'New group' }).click();
    const newGroupInput = page.getByLabel('New group name');
    await newGroupInput.fill('Review');
    await page.getByRole('button', { name: 'Done ↵' }).click();
    await expect(page.locator('.board-column-header strong').filter({ hasText: 'Review' })).toBeVisible();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const status = detail.database.columns.find((column) => column.id === 'status');
      const views = detail.database.viewConfig.views as Array<{ config?: { boardColumns?: string[] } }> | undefined;
      return { options: status?.options, boardColumns: views?.[0]?.config?.boardColumns };
    }, databaseId)).toEqual({ options: ['Todo', 'Doing', 'Done', 'Review'], boardColumns: ['Todo', 'Doing', 'Done', 'Review'] });

    // Both survive a full reload (SQLite + Yjs, not local state).
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Engine board DB');
    await expect(page.locator('.board-column')).toHaveCount(4);
    await expect(page.locator('.board-column').filter({ has: page.locator('.board-column-header strong', { hasText: 'Todo' }) })).toHaveAttribute('data-color', 'brown');
    await expect(page.locator('.board-column-header strong').filter({ hasText: 'Review' })).toBeVisible();

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('table hides dropdown chevrons at rest, keeps empty Calculate quiet and persists property visibility', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-engine-table-polish-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    const databaseId = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Polish table DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 240 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'score', name: 'Score', type: 'number', width: 120 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo', score: 4 });
      await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done', score: 8 });
      return database.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Polish table DB');
    await expect(page.locator('.data-table')).toBeVisible();

    // Status pills render without a permanent ▾ at rest; hover reveals it.
    const statusTrigger = page.locator('.data-table tbody .status-select-trigger').first();
    expect(await statusTrigger.locator('svg').evaluate((element) => getComputedStyle(element).opacity)).toBe('0');
    await statusTrigger.hover();
    await expect.poll(() => statusTrigger.locator('svg').evaluate((element) => getComputedStyle(element).opacity)).toBe('0.65');

    // Empty Calculate footers are whisper-quiet at rest and reveal on hover.
    const footerCell = page.locator('.data-table tfoot td.footer-calc').first();
    const footerTrigger = footerCell.locator('.ws-select-trigger');
    expect(await footerTrigger.evaluate((element) => getComputedStyle(element).opacity)).toBe('0');
    await footerCell.hover();
    await expect.poll(() => footerTrigger.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');

    // Row selection checkboxes stay in the DOM (opacity 0 at rest, 1 on hover/selected).
    const rowCheckbox = page.locator('.data-table tbody tr[data-row-id] .table-select-cell input').first();
    expect(await rowCheckbox.evaluate((element) => getComputedStyle(element).opacity)).toBe('0');
    await rowCheckbox.check();
    expect(await rowCheckbox.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
    await rowCheckbox.uncheck();

    // Table ••• next to + opens the Property visibility panel; hiding persists across reload.
    await page.getByRole('button', { name: 'Show or hide properties' }).click();
    const settings = page.getByRole('dialog', { name: 'View settings' });
    await expect(settings.getByPlaceholder('Search for a property...')).toBeVisible();
    await expect(settings.getByText('Shown in table')).toBeVisible();
    await settings.getByRole('button', { name: 'Hide Score' }).click();
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Score' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.databases.get(id);
      const views = detail.database.viewConfig.views as Array<{ config?: { hiddenColumns?: string[] } }> | undefined;
      return views?.[0]?.config?.hiddenColumns;
    }, databaseId)).toEqual(['score']);
    await page.keyboard.press('Escape');

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Polish table DB');
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Score' })).toHaveCount(0);

    // Show it again from View settings → Property visibility.
    await page.getByRole('button', { name: 'View settings' }).click();
    await page.getByRole('dialog', { name: 'View settings' }).getByRole('button', { name: 'Show or hide properties' }).click();
    await page.getByRole('dialog', { name: 'View settings' }).getByRole('button', { name: 'Show Score' }).click();
    await expect(page.locator('.data-table th .database-property').filter({ hasText: 'Score' })).toBeVisible();

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('inline database title, hide title and view tab menu stay Notion-parity', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-engine-title-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectPageErrors(page);
    const { databaseId } = await seedTableDatabase(page);

    // Click-to-edit h1 title persists through databases.update.
    const title = page.locator('.database-view h1').first();
    await title.click();
    const titleInput = page.getByRole('textbox', { name: 'Database title' });
    await expect(titleInput).toBeVisible();
    await titleInput.fill('Renamed engine DB');
    await titleInput.press('Enter');
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.databases.get(id)).database.name, databaseId)).toBe('Renamed engine DB');
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Renamed engine DB');
    await expect(page.locator('.database-view h1')).toHaveText('Renamed engine DB');

    // Title menu: Hide title is honored and restorable, across reloads.
    await page.getByRole('button', { name: 'Database title menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Hide title', exact: true }).click();
    await expect(page.locator('.database-view h1')).toHaveCount(0);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openDatabaseRow(page, 'Renamed engine DB');
    await expect(page.locator('.database-view h1')).toHaveCount(0);
    await page.getByRole('button', { name: 'Database title menu', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Show title', exact: true }).click();
    await expect(page.locator('.database-view h1')).toHaveText('Renamed engine DB');

    // View tab menu (right-click) keeps every Radix action.
    const tab = page.locator('.database-view .view-tab').first();
    await tab.click({ button: 'right' });
    const viewMenu = page.getByRole('menu', { name: /view actions$/ });
    await expect(viewMenu).toBeVisible();
    for (const name of ['Rename', 'Display as', 'Lock view', 'Duplicate view', 'Copy link to view', 'Delete view']) {
      await expect(viewMenu.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(viewMenu).toHaveCount(0);

    await expect(page.locator('.toast.error')).toHaveCount(0);
    expect(errors.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
