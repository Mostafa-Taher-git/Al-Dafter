import { test, expect, mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, Vault, launch, openSettings, removeTestDir, silentWavDataUrl, seedSprint5Database, selectOption } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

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
    // Batch 3: board cards open Side Peek over the page — both editors stay mounted
    // (main keeps the page, peek holds the card). Scope the assertion to the peek.
    await expect(page.locator('.page-peek.side-peek .editor-title')).toHaveValue('Game ideas backlog');
    await expect(page.locator('.main-pane .editor-title')).toHaveValue('Notes & drafts');
    await page.keyboard.press('Escape');
    await expect(page.locator('.page-peek')).toBeHidden();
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
    await selectOption(page.getByLabel('Filter property', { exact: true }), 'status');
    await selectOption(page.getByLabel('Filter value', { exact: true }), 'Done');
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

    await selectOption(page.getByLabel('Aggregate Score', { exact: true }), 'sum');
    await expect(page.locator('.aggregation-value')).toHaveText('10');

    const firstCell = page.locator('.data-table tbody tr[data-row-id] td.title-cell').first();
    await firstCell.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.data-table tbody tr[data-row-id] td[data-column-id="status"]').first()).toBeFocused();

    await page.getByRole('button', { name: 'Sort rows', exact: true }).click();
    await page.getByRole('button', { name: 'Add sort', exact: true }).click();
    await selectOption(page.getByLabel('Sort property', { exact: true }), 'score');
    await page.getByRole('button', { name: 'Ascending', exact: true }).click();
    await expect(page.locator('.data-table tbody tr[data-row-id] .title-cell input').first()).toHaveValue('Beta');

    await page.getByRole('button', { name: 'Group rows', exact: true }).click();
    await selectOption(page.getByLabel('Group property', { exact: true }), 'status');
    await expect(page.locator('.table-group-row')).toHaveCount(2);

    await page.getByRole('button', { name: 'Filter rows', exact: true }).click();
    const root = page.locator('.filter-group.depth-0');
    await root.getByRole('button', { name: 'Add filter', exact: true }).click();
    await selectOption(root.getByLabel('Filter property', { exact: true }), 'status');
    await selectOption(root.getByLabel('Filter value', { exact: true }), 'Done');
    await root.getByRole('button', { name: 'Add group', exact: true }).click();
    const nested = page.locator('.filter-group.depth-1');
    await nested.getByRole('button', { name: 'Add filter', exact: true }).click();
    await selectOption(nested.getByLabel('Filter property', { exact: true }), 'score');
    await selectOption(nested.getByLabel('Filter operator', { exact: true }), 'greaterThan');
    await nested.getByLabel('Filter value', { exact: true }).fill('5');
    await nested.getByRole('button', { name: 'Add filter', exact: true }).click();
    await selectOption(nested.getByLabel('Filter property', { exact: true }).last(), 'title');
    await nested.getByLabel('Filter value', { exact: true }).last().fill('Gamma');
    await expect(page.locator('.data-table tbody tr[data-row-id]')).toHaveCount(2);

    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await page.getByRole('button', { name: 'Add view', exact: true }).click();
    await page.getByRole('button', { name: 'Add timeline view' }).click();
    await expect(page.locator('.timeline-view')).toBeVisible();
    await expect(page.locator('.timeline-bar')).toHaveCount(2);
    await expect(page.getByLabel('Timeline start date', { exact: true })).toHaveText('Date');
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
    await selectOption(editor.getByLabel('Property type'), 'select');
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
