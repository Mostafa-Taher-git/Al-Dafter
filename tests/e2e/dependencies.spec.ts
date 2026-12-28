import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, selectOption } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep — Sub-items & dependencies (notion.com/help/sub-items-and-dependencies):
// More settings → Sub-items (turn on, display/filter options, advanced, turn off) and
// More settings → Dependencies (date shifting modes, avoid weekends, add dependency).

test('turns sub-items on, nests children, and turns them off again', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Subitem DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 240 },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
      });
      const parent = await window.alDafter.databaseRows.add(database.id, { title: 'Parent task', status: 'Todo' });
      const other = await window.alDafter.databaseRows.add(database.id, { title: 'Other task', status: 'Todo' });
      return { db: database.id, parent: parent.id, other: other.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Subitem DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    const row = (id: string) => page.locator(`.data-table tbody tr[data-row-id="${id}"]`);

    // More → Sub-items → Turn on sub-items.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Sub-items', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Sub-items' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Turn on sub-items' }).click();
    await expect(dialog.getByLabel('Display options')).toBeVisible();
    await expect(dialog.getByLabel('Display options')).toHaveText('Nested in toggle');
    await expect(dialog.getByLabel('Filter options')).toHaveText('Parents only');
    await expect(dialog.getByRole('button', { name: 'Advanced settings' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Add a sub-item from the parent row's action.
    await row(ids.parent).getByRole('button', { name: 'Add sub-item to Parent task' }).click();
    const child = page.locator(`.data-table tbody tr[data-parent-id="${ids.parent}"]`);
    await expect(child).toHaveCount(1);
    await expect(child).toHaveClass(/is-subitem/);
    const childId = await child.getAttribute('data-row-id');
    expect(childId).toBeTruthy();
    // Children render directly after their parent (nested ordering; the default
    // title sort still places other roots around them).
    const order = await page.locator('.data-table tbody tr[data-row-id]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-row-id')));
    const parentIndex = order.indexOf(ids.parent);
    expect(parentIndex).toBeGreaterThanOrEqual(0);
    expect(order[parentIndex + 1]).toBe(childId);

    // Collapse/expand via the nesting toggle.
    await row(ids.parent).getByRole('button', { name: 'Hide sub-items of Parent task' }).click();
    await expect(child).toHaveCount(0);
    await row(ids.parent).getByRole('button', { name: 'Show sub-items of Parent task' }).click();
    await expect(child).toHaveCount(1);

    // Advanced settings → Show nesting toggle on title moves the toggle into the title cell.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Sub-items', exact: true }).click();
    await dialog.getByRole('button', { name: 'Advanced settings' }).click();
    const titleToggleCheck = dialog.getByLabel('Show nesting toggle on title');
    await titleToggleCheck.click();
    await expect(titleToggleCheck).toBeChecked();
    await expect(dialog.getByRole('radio', { name: 'Sub-item' })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(row(ids.parent).locator('.title-cell .title-nest-toggle')).toBeVisible();

    // Turn off → rows behave as normal items again.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Sub-items', exact: true }).click();
    await dialog.getByRole('button', { name: 'Turn off sub-items' }).click();
    await expect(dialog.getByRole('button', { name: 'Turn on sub-items' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.data-table tbody tr.is-subitem')).toHaveCount(0);
    await expect(page.locator('.data-table tbody tr[data-parent-id]')).toHaveCount(0);
    await expect(row(ids.parent)).toBeVisible();
    await expect(row(ids.other)).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('applies sub-item filter options with a parent count badge', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Filter DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 240 },
          { id: 'done', name: 'Done', type: 'checkbox' },
        ],
      });
      const parent = await window.alDafter.databaseRows.add(database.id, { title: 'Headline', done: false });
      const other = await window.alDafter.databaseRows.add(database.id, { title: 'Loose end', done: false });
      return { db: database.id, parent: parent.id, other: other.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Filter DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();
    const row = (id: string) => page.locator(`.data-table tbody tr[data-row-id="${id}"]`);

    // Enable sub-items and add one child.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Sub-items', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Sub-items' });
    await dialog.getByRole('button', { name: 'Turn on sub-items' }).click();
    await page.keyboard.press('Escape');
    await row(ids.parent).getByRole('button', { name: 'Add sub-item to Headline' }).click();
    const child = page.locator(`.data-table tbody tr[data-parent-id="${ids.parent}"]`);
    await expect(child).toHaveCount(1);
    const childId = await child.getAttribute('data-row-id');
    expect(childId).toBeTruthy();

    // Activate a filter (Hide completed) → Parents only is the default filter
    // option: children hide and parents show their sub-item count.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Hide completed' }).click();
    await expect(child).toHaveCount(0);
    await expect(row(ids.parent).getByLabel('1 sub-items')).toBeVisible();

    // Parents and sub-items → the child is visible again (no badge).
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Sub-items', exact: true }).click();
    await selectOption(dialog.getByLabel('Filter options'), 'both');
    await expect(child).toHaveCount(1);
    await expect(row(ids.parent).getByLabel('1 sub-items')).toHaveCount(0);

    // Sub-items only → only the child row remains (rendered as a plain row:
    // its parent is outside the visible set, so it carries no parent marker).
    await selectOption(dialog.getByLabel('Filter options'), 'subitems');
    await expect(child).toHaveCount(0);
    await expect(row(childId!)).toBeVisible();
    await expect(row(ids.parent)).toHaveCount(0);
    await expect(row(ids.other)).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('adds dependencies and shifts dates per the configured mode', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Dependency DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'date', name: 'Due', type: 'date' },
        ],
      });
      const blocker = await window.alDafter.databaseRows.add(database.id, { title: 'Design', date: '2026-12-01' });
      const blocked = await window.alDafter.databaseRows.add(database.id, { title: 'Build', date: '2026-12-03' });
      return { db: database.id, blocker: blocker.id, blocked: blocked.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Dependency DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();
    const row = (id: string) => page.locator(`.data-table tbody tr[data-row-id="${id}"]`);
    const dateValue = (id: string) => row(id).locator('.database-date-value');

    // More → Dependencies → shift mode + avoid weekends → Turn on dependencies.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Dependencies', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Dependencies' });
    await expect(dialog).toBeVisible();
    const maintainRadio = dialog.getByRole('radio', { name: 'Shift & maintain time between items' });
    await maintainRadio.click();
    await expect(maintainRadio).toBeChecked();
    const weekendCheck = dialog.getByLabel('Avoid weekends');
    await weekendCheck.click();
    await expect(weekendCheck).toBeChecked();
    await dialog.getByRole('button', { name: 'Turn on dependencies' }).click();
    await expect(dialog.getByRole('button', { name: 'Turn off dependencies' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Add the dependency from the blocked row: Build is blocked by Design.
    await row(ids.blocked).getByRole('button', { name: 'Add dependency for Build' }).click();
    const picker = page.getByRole('dialog', { name: 'Add dependency' });
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Block on Design' }).click();
    await expect(picker).toHaveCount(0);
    await expect(row(ids.blocked).locator('.row-dependency-count')).toHaveText('1');

    // maintain + avoidWeekends: Design 2026-12-01 → 2026-12-10 (+9) moves Build
    // 2026-12-03 → 2026-12-12 (Saturday) → rolls to Monday 2026-12-14.
    await dateValue(ids.blocker).click();
    await page.locator('.date-cell-day:not(.is-outside)', { hasText: /^10$/ }).click();
    await expect(dateValue(ids.blocked)).toHaveText('December 14, 2026');

    // Do not automatically shift → later edits leave Build alone.
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Dependencies', exact: true }).click();
    const neverRadio = dialog.getByRole('radio', { name: 'Do not automatically shift' });
    await neverRadio.click();
    await expect(neverRadio).toBeChecked();
    await page.keyboard.press('Escape');
    await dateValue(ids.blocker).click();
    await page.locator('.date-cell-day:not(.is-outside)', { hasText: /^20$/ }).click();
    await expect(dateValue(ids.blocked)).toHaveText('December 14, 2026');

    // Shift only when dates overlap (no weekend guard): Design → 2026-12-25
    // pulls Build (Dec 14) forward to Dec 25…
    await page.getByRole('button', { name: 'More database actions', exact: true }).click();
    await page.getByRole('button', { name: 'Dependencies', exact: true }).click();
    const overlapRadio = dialog.getByRole('radio', { name: 'Shift only when dates overlap' });
    await overlapRadio.click();
    await expect(overlapRadio).toBeChecked();
    await page.keyboard.press('Escape');
    await dateValue(ids.blocker).click();
    await page.locator('.date-cell-day:not(.is-outside)', { hasText: /^25$/ }).click();
    await expect(dateValue(ids.blocked)).toHaveText('December 25, 2026');

    // …and moving Design back before Build (Dec 10 < Dec 25) causes no shift.
    await dateValue(ids.blocker).click();
    await page.locator('.date-cell-day:not(.is-outside)', { hasText: /^10$/ }).click();
    await expect(dateValue(ids.blocked)).toHaveText('December 25, 2026');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
