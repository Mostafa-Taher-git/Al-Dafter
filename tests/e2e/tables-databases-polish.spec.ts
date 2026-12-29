import { test, expect, mkdtempSync, tmpdir, join, launch, collectPageErrors, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function openPageById(page: Page, id: string): Promise<void> {
  await page.locator(`.page-tree-row[data-page-id="${id}"] .tree-page-link`).first().click();
}

const TEXT_TABLE_JSON = JSON.stringify({
  name: 'Text Table',
  hideTitle: false,
  columns: [
    { id: 'col-name', name: 'Name', type: 'text', width: 220 },
    { id: 'col-status', name: 'Status', type: 'select', width: 150, options: ['Todo', 'Doing', 'Done'] },
    { id: 'col-done', name: 'Done', type: 'checkbox', width: 90 },
  ],
  rows: [
    { id: 'row-1', cells: { 'col-name': 'Alpha', 'col-status': 'Todo', 'col-done': 'true' } },
    { id: 'row-2', cells: { 'col-name': 'Beta', 'col-status': 'Doing', 'col-done': 'false' } },
    { id: 'row-3', cells: { 'col-name': 'Gamma', 'col-status': 'Todo', 'col-done': 'false' } },
  ],
});

async function seedTextTablePage(page: Page): Promise<string> {
  const pageId = await page.evaluate(async (tableJson) => {
    const created = await window.alDafter.pages.create({ title: 'Polish text table' });
    await window.alDafter.blocks.insert(created.page.id, [{ kind: 'textTable', data: { table: tableJson } }]);
    return created.page.id;
  }, TEXT_TABLE_JSON);
  await page.reload();
  await page.waitForSelector('.app-shell');
  await openPageById(page, pageId);
  await expect(page.locator('.text-table-block')).toBeVisible();
  return pageId;
}

test('Text Table: rename persists, menu hides title, footer aligns, no blue ring, centered checkboxes, bulk chip applies', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageId = await seedTextTablePage(page);
    const table = page.locator('.text-table-block');

    // Inline rename + persistence.
    await table.getByRole('button', { name: 'Rename EX table' }).click();
    const titleInput = table.getByLabel('EX table title');
    await expect(titleInput).toBeVisible();
    await titleInput.fill('Budget');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const block = detail.blocks.find((item) => item.kind === 'textTable');
      const parsed = JSON.parse(String(block?.data.table ?? '{}')) as { name?: string };
      return parsed.name === 'Budget';
    }, pageId), { timeout: 15000 }).toBe(true);
    await expect(table.locator('.text-table-name')).toHaveText('Budget');

    // ••• menu: Hide title then Show title.
    await table.getByRole('button', { name: 'EX table menu' }).click();
    const menu = page.locator('.text-table-menu-popover');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: 'Hide title' }).click();
    await expect(table.locator('.text-table-name')).toHaveCount(0);
    await table.getByRole('button', { name: 'EX table menu' }).click();
    await page.locator('.text-table-menu-popover').getByRole('menuitem', { name: 'Show title' }).click();
    await expect(table.locator('.text-table-name')).toHaveText('Budget');

    // <tfoot> Calculate cells align 1:1 with <thead> cells (never shifted into the checkbox column).
    const alignment = await table.evaluate((root) => {
      const head = [...root.querySelectorAll('thead tr th')].map((cell) => cell.getBoundingClientRect());
      const foot = [...root.querySelectorAll('tfoot tr td')].map((cell) => cell.getBoundingClientRect());
      return { head: head.map((r) => ({ left: r.left, right: r.right, width: r.width })), foot: foot.map((r) => ({ left: r.left, right: r.right, width: r.width })) };
    });
    expect(alignment.foot).toHaveLength(alignment.head.length);
    for (let index = 0; index < alignment.head.length; index += 1) {
      expect(Math.abs(alignment.foot[index]!.left - alignment.head[index]!.left)).toBeLessThan(3);
      expect(Math.abs(alignment.foot[index]!.right - alignment.head[index]!.right)).toBeLessThan(3);
    }

    // No dead space past the + column: add + row-actions columns stay narrow.
    const tailWidths = await table.evaluate((root) => ({
      add: root.querySelector('thead .text-table-add-column')?.getBoundingClientRect().width ?? -1,
      actionsHead: root.querySelector('thead .text-table-row-actions-head')?.getBoundingClientRect().width ?? -1,
    }));
    expect(tailWidths.add).toBeLessThan(40);
    expect(tailWidths.actionsHead).toBeLessThan(40);

    // Selecting the block never draws BlockNote's blue ring on the Text Table.
    await table.getByLabel('Name cell').first().click();
    const ring = await table.evaluate((root) => {
      const content = root.closest('.bn-block-content');
      const targets = [root, content?.firstElementChild].filter(Boolean) as Element[];
      return targets.map((target) => {
        const style = getComputedStyle(target as Element, '::after');
        return { boxShadow: style.boxShadow, background: style.backgroundColor };
      });
    });
    for (const entry of ring) {
      expect(entry.boxShadow).not.toContain('100, 160, 255');
      expect(entry.boxShadow).not.toContain('100,160,255');
    }

    // Checkboxes are vertically centered in their cells.
    const centered = await table.evaluate((root) => {
      const cell = root.querySelector('td:has(> .text-table-check)');
      const box = cell?.querySelector('.text-table-check');
      if (!cell || !box) return null;
      const cellRect = cell.getBoundingClientRect();
      const boxRect = box.getBoundingClientRect();
      return Math.abs((boxRect.top + boxRect.height / 2) - (cellRect.top + cellRect.height / 2));
    });
    expect(centered).not.toBeNull();
    expect(centered!).toBeLessThan(7);

    // Bulk chip arms bulk edit (WorkspaceSelect for select columns) and Apply updates only the selected rows.
    await table.locator('tbody .text-table-select input').nth(0).check();
    await table.locator('tbody .text-table-select input').nth(2).check();
    const pill = page.locator('.text-table-selection-pill');
    await expect(pill).toContainText('2 selected');
    await pill.getByRole('button', { name: 'Edit Status' }).click();
    await selectOption(pill.getByLabel('Bulk edit value'), 'Done');
    await pill.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const block = detail.blocks.find((item) => item.kind === 'textTable');
      const parsed = JSON.parse(String(block?.data.table ?? '{}')) as {
        rows?: Array<{ id: string; cells: Record<string, string> }>;
        sheets?: Array<{ rows?: Array<{ id: string; cells: Record<string, string> }> }>;
      };
      const rows = parsed.sheets?.[0]?.rows ?? parsed.rows ?? [];
      return rows.map((row) => row.cells['col-status']);
    }, pageId), { timeout: 15000 }).toEqual(['Done', 'Doing', 'Done']);

    // Rename survives reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    await expect(page.locator('.text-table-block .text-table-name')).toHaveText('Budget');
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('embedded database gutter opens the title menu and adds a block below on desktop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Host page' });
      await window.alDafter.blocks.insert(created.page.id, [{ kind: 'paragraph', content: '<p>Before database</p>' }]);
      await window.alDafter.databases.create({
        name: 'Embedded DB', pageId: created.page.id, viewType: 'table',
        columns: [{ id: 'title', name: 'Name', type: 'text', width: 220 }],
      });
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    await expect(page.locator('.database-embedded-title')).toBeVisible();

    const titleRow = page.locator('.database-embedded-title');
    // Gutter floats in the left page margin so the embedded database title stays flush with the toolbar.
    const flushOffset = await page.evaluate(() => {
      const heading = document.querySelector('.database-embedded-title h2')?.getBoundingClientRect();
      const toolbar = document.querySelector('.database-toolbar')?.getBoundingClientRect();
      if (!heading || !toolbar) return 999;
      return Math.abs(heading.left - toolbar.left);
    });
    expect(flushOffset).toBeLessThan(6);
    await titleRow.hover();
    const addBelow = page.getByRole('button', { name: 'Add block below database' });
    const grip = page.getByRole('button', { name: 'Database block actions' });
    await expect(addBelow).toBeVisible();
    await expect(grip).toBeVisible();

    // Grip opens the full database title menu anchored to the grip.
    await grip.click();
    const menu = page.locator('.database-title-menu');
    await expect(menu).toBeVisible();
    await expect(menu).toContainText('Database ·');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);

    // The inline ••• button opens the compact title-only menu without selecting the full database.
    await titleRow.locator('.database-title-menu-button').click();
    await expect(page.locator('.database-title-menu.is-compact-title-menu')).toBeVisible();
    await expect(page.locator('.database-view')).not.toHaveClass(/is-menu-selected/);
    await page.keyboard.press('Escape');

    // + inserts a paragraph in the host editor and focuses it.
    const before = await page.evaluate(async (id) => (await window.alDafter.pages.get(id)).blocks.length, pageId);
    await addBelow.click();
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).blocks.length, pageId), { timeout: 15000 }).toBeGreaterThan(before);
    await expect.poll(() => page.evaluate(() => {
      const active = document.activeElement;
      return Boolean(active?.closest('.bn-editor'));
    }), { timeout: 15000 }).toBe(true);
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('simple BlockNote table is themed (never raw #ddd) and persists across reload', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Simple table page' });
      await window.alDafter.blocks.insert(created.page.id, [{
        kind: 'table',
        data: {
          tableJson: JSON.stringify({
            type: 'tableContent',
            rows: [
              { cells: [{ type: 'tableCell', content: [{ type: 'text', text: 'Head A', styles: {} }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }, { type: 'tableCell', content: [{ type: 'text', text: 'Head B', styles: {} }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }] },
              { cells: [{ type: 'tableCell', content: [{ type: 'text', text: 'Cell one', styles: {} }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }, { type: 'tableCell', content: [{ type: 'text', text: 'Cell two', styles: {} }], props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' } }] },
            ],
          }),
        },
      }]);
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    const cell = page.locator('[data-content-type="table"] td').filter({ hasText: 'Cell one' }).first();
    await expect(cell).toBeVisible();

    const readBorder = (): Promise<string> => cell.evaluate((element) => getComputedStyle(element).borderTopColor);
    const darkBorder = await readBorder();
    expect(darkBorder).not.toBe('rgb(221, 221, 221)');
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    const lightBorder = await readBorder();
    expect(lightBorder).not.toBe('rgb(221, 221, 221)');
    await page.evaluate(() => { delete document.documentElement.dataset.theme; });

    await page.reload();
    await page.waitForSelector('.app-shell');
    await openPageById(page, pageId);
    await expect(page.locator('[data-content-type="table"] td').filter({ hasText: 'Cell two' })).toBeVisible();
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('all seven database views render cleanly on desktop with zero page errors', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'All views DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
          { id: 'date', name: 'Date', type: 'date', width: 160 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'Todo', date: '2026-11-01' }, { icon: '📄' });
      await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Done', date: '2026-11-02' }, { icon: '📄' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'All views DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    const addView = async (label: string): Promise<void> => {
      await page.getByRole('button', { name: 'Add view', exact: true }).click();
      await page.getByRole('button', { name: label }).click();
    };
    await addView('Add board view');
    await expect(page.locator('.board-column').first()).toBeVisible();
    await addView('Add gallery view');
    await expect(page.locator('.gallery-card').first()).toBeVisible();
    await addView('Add list view');
    await expect(page.locator('.list-row').first()).toBeVisible();
    await addView('Add feed view');
    await expect(page.locator('.feed-card').first()).toBeVisible();
    await addView('Add calendar view');
    await expect(page.locator('.calendar-view')).toBeVisible();
    await addView('Add timeline view');
    await expect(page.locator('.timeline-view')).toBeVisible();
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('mobile runtime hides the embedded gutter and enlarges tap targets; narrow desktop keeps desktop metrics', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir, { AL_DAFTER_PLATFORM: 'mobile' });
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('html')).toHaveAttribute('data-mobile', 'true');
    const pageId = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Mobile host' });
      await window.alDafter.blocks.insert(created.page.id, [{ kind: 'textTable', data: { table: JSON.stringify({ columns: [{ id: 'a', name: 'Name', type: 'text', width: 180 }], rows: [{ id: 'r1', cells: { a: 'One' } }] }) } }]);
      await window.alDafter.databases.create({ name: 'Mobile DB', pageId: created.page.id, viewType: 'table', columns: [{ id: 'title', name: 'Name', type: 'text', width: 200 }] });
      return created.page.id;
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('[aria-label="Open sidebar"]:visible').first().click();
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).first().click();
    await expect(page.locator('.database-embedded-title')).toBeVisible();
    await expect(page.locator('.database-embedded-gutter')).toBeHidden();
    const toolHeight = await page.locator('.text-table-tool').first().evaluate((element) => element.getBoundingClientRect().height);
    expect(toolHeight).toBeGreaterThanOrEqual(34);
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('narrow desktop (420px) keeps desktop table metrics with no mobile gutter suppression', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-p-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const collected = collectPageErrors(page);
    await page.setViewportSize({ width: 420, height: 800 });
    await expect(page.locator('html')).toHaveAttribute('data-mobile', 'false');
    await seedTextTablePage(page);
    const toolHeight = await page.locator('.text-table-tool').first().evaluate((element) => element.getBoundingClientRect().height);
    // Desktop keeps its compact 26px toolbar buttons even at 420px wide.
    expect(toolHeight).toBeLessThan(34);
    expect(collected.errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
