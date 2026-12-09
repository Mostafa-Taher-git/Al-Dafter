import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

/** Minimal stored-entry ZIP writer for synthetic Notion exports. */
function storedZip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const names = Object.keys(files);
  for (const name of names) {
    const nameBytes = Buffer.from(name, 'utf8');
    const value = files[name]!;
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
    const local = Buffer.alloc(30 + nameBytes.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);
    data.copy(local, 30 + nameBytes.length);
    locals.push(local);
    const directory = Buffer.alloc(46 + nameBytes.length);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(nameBytes.length, 28);
    directory.writeUInt32LE(offset, 42);
    nameBytes.copy(directory, 46);
    central.push(directory);
    offset += local.length;
  }
  const centralSize = central.reduce((total, part) => total + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, eocd]);
}

/** Dispatch a real HTML5 drag sequence (sidebar/editor handlers read the shared payload). */
async function dragPageTo(page: Page, sourceSelector: string, targetSelector: string, y: 'top' | 'center' | 'bottom' = 'center'): Promise<void> {
  await page.evaluate(({ sourceSelector, targetSelector, y }) => {
    const source = document.querySelector<HTMLElement>(sourceSelector);
    const target = document.querySelector<HTMLElement>(targetSelector);
    if (!source || !target) throw new Error(`Missing drag source or target: ${sourceSelector} -> ${targetSelector}`);
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
    const rect = target.getBoundingClientRect();
    const clientY = y === 'bottom' ? rect.bottom - 1 : y === 'top' ? rect.top + Math.min(4, rect.height * 0.15) : rect.top + rect.height / 2;
    const clientX = rect.left + Math.min(rect.width / 2, 120);
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
    source.dispatchEvent(new DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer }));
  }, { sourceSelector, targetSelector, y });
}

test('imports a 350+ block Notion ZIP page without a VaultError', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-d-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const body = Array.from({ length: 360 }, (_, index) => `Paragraph ${index}`).join('\n\n');
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'Large Notion Export.zip',
      mimeType: 'application/zip',
      buffer: storedZip({
        'Big imported page-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.md': body,
        'Data.csv': 'Name,Price\nWidget,"$1,234.50"\n',
      }),
    });
    await expect(page.locator('.toast.notice')).toContainText('Import finished');
    await expect(page.locator('.toast.error')).toHaveCount(0);
    const result = await page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      const big = pages.find((item) => item.title === 'Big imported page');
      if (!big) return null;
      const detail = await window.alDafter.pages.get(big.id);
      const databases = await window.alDafter.databases.list();
      const csv = databases.find((item) => item.name === 'Data');
      const csvDetail = csv ? await window.alDafter.databases.get(csv.id) : null;
      return {
        count: detail.blocks.length,
        first: detail.blocks[0]?.content ?? '',
        last: detail.blocks.at(-1)?.content ?? '',
        price: csvDetail?.rows[0]?.cells ?? null,
        csvNames: databases.map((item) => item.name),
      };
    });
    expect(result?.count).toBe(360);
    expect(result?.first).toContain('Paragraph 0');
    expect(result?.last).toContain('Paragraph 359');
    expect(result?.csvNames).toContain('Data');
    expect(result?.price).toMatchObject({ 'column-2': 1234.5 });
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Library is a Notion table with filter tabs, select-all bulk actions and no drag and drop', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-d-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const favorite = await window.alDafter.pages.create({ title: 'Library favorite' });
      await window.alDafter.pages.update(favorite.page.id, { favorite: true });
      await window.alDafter.pages.create({ title: 'Library alpha' });
      await window.alDafter.pages.create({ title: 'Library beta' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Library', exact: true }).click();
    const view = page.locator('.library-view');
    await expect(view.getByRole('heading', { name: 'Library' })).toBeVisible();
    await expect(view.locator('.library-header').getByText('📚')).toHaveCount(0);
    await expect(view.locator('.library-header .view-large-icon')).toHaveCount(0);
    for (const tab of ['All', 'Favorites', 'Private', 'Databases']) {
      await expect(view.getByRole('tab', { name: tab, exact: true })).toBeVisible();
    }
    for (const absent of ['Shared', 'Skills']) {
      await expect(view.getByRole('tab', { name: absent, exact: true })).toHaveCount(0);
    }
    await view.getByRole('tab', { name: 'Favorites', exact: true }).click();
    await expect(view.locator('.library-row')).toHaveCount(1);
    await expect(view.locator('.library-row')).toContainText('Library favorite');
    await view.getByRole('tab', { name: 'All', exact: true }).click();

    const selectAll = view.getByRole('checkbox', { name: 'Select all pages' });
    await selectAll.check();
    await expect(view.locator('.library-bulk-bar')).toContainText('selected');
    await view.getByRole('button', { name: 'More bulk actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Clear selection', exact: true }).click();
    await expect(view.locator('.library-bulk-bar')).toHaveCount(0);

    for (const title of ['Library alpha', 'Library beta']) {
      const row = view.locator('.library-row').filter({ hasText: title });
      await row.hover();
      await view.getByRole('checkbox', { name: `Select ${title}` }).check();
    }
    await expect(view.locator('.library-bulk-bar')).toContainText('2 selected');
    await view.locator('.library-bulk-bar').getByRole('button', { name: 'Trash', exact: true }).click();
    await expect(page.locator('.toast.notice')).toContainText('moved to Trash');
    const remaining = await page.evaluate(async () => (await window.alDafter.pages.list(false)).map((item) => item.title));
    expect(remaining).not.toContain('Library alpha');
    expect(remaining).not.toContain('Library beta');
    await expect(view.locator('.library-row[draggable="true"]')).toHaveCount(0);
    await expect(view.locator('.library-row .tree-actions')).toHaveCount(0);
    await expect(view.locator('.library-row [draggable="true"]')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('drags a Sidebar page into the editor and an inline subpage back into the Sidebar', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-d-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const host = await window.alDafter.pages.create({ title: 'Drop host' });
      const guest = await window.alDafter.pages.create({ title: 'Drop guest' });
      const inline = await window.alDafter.pages.create({ title: 'Inline child', parentId: host.page.id });
      await window.alDafter.blocks.insert(host.page.id, [
        { kind: 'paragraph', content: '<p>Anchor paragraph</p>' },
        { kind: 'page', data: { pageId: inline.page.id } },
      ]);
      return { host: host.page.id, guest: guest.page.id, inline: inline.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${ids.host}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Drop host');

    // Sidebar -> editor: page becomes a child and a real inline page block appears.
    await dragPageTo(page, `.page-tree-row[data-page-id="${ids.guest}"]`, '.bn-block-outer[data-id]', 'bottom');
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.parentId, ids.guest)).toBe(ids.host);
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.kind === 'page' && block.data.pageId);
    }, ids.host)).toBe(true);

    // Editor inline subpage -> Sidebar section: relocates the page and removes the old block.
    const inlineBlock = page.locator(`.inline-page-block[data-page-id="${ids.inline}"]`);
    await expect(inlineBlock).toBeVisible();
    await inlineBlock.hover();
    const previewCard = page.locator('.inline-page-hover-card');
    await expect(previewCard).toBeVisible();
    await expect(previewCard).toContainText('Inline child');
    await dragPageTo(page, `.inline-page-block[data-page-id="${ids.inline}"]`, '.sidebar-section-heading', 'center');
    await expect.poll(() => page.evaluate(async (id) => (await window.alDafter.pages.get(id)).page.parentId, ids.inline)).toBe(null);
    await expect.poll(() => page.evaluate(async ({ host, inline }) => {
      const detail = await window.alDafter.pages.get(host);
      return detail.blocks.filter((block) => block.kind === 'page' && block.data.pageId === inline).length;
    }, { host: ids.host, inline: ids.inline })).toBe(0);

    // Sidebar reorder: before/after drops write a real position.
    const order = await page.evaluate(async () => {
      const first = await window.alDafter.pages.create({ title: 'Order A' });
      const second = await window.alDafter.pages.create({ title: 'Order B' });
      return { first: first.page.id, second: second.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await dragPageTo(page, `.page-tree-row[data-page-id="${order.second}"]`, `.page-tree-row[data-page-id="${order.first}"]`, 'top');
    await expect.poll(() => page.evaluate(async ({ first, second }) => {
      const pages = await window.alDafter.pages.list(false);
      return (pages.find((item) => item.id === second)?.position ?? 99) < (pages.find((item) => item.id === first)?.position ?? -1);
    }, order)).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('renders the two-tier topbar with a static section label and nested breadcrumb hierarchy', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-d-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const ids = await page.evaluate(async () => {
      const parent = await window.alDafter.pages.create({ title: 'Crumb parent' });
      const child = await window.alDafter.pages.create({ title: 'Crumb child', parentId: parent.page.id });
      const grand = await window.alDafter.pages.create({ title: 'Crumb grand', parentId: child.page.id });
      const loose = await window.alDafter.pages.create({ title: 'Ungrouped page' });
      const current = await window.alDafter.settings.get<{ sidebarGroups?: Array<{ id: string; name: string; pageIds: string[] }> }>('app-settings', {});
      const groups = current.sidebarGroups ?? [{ id: 'private', name: 'Private', pageIds: [] }];
      const nextGroups = groups.map((group) => group.id === 'private'
        ? { ...group, pageIds: [...group.pageIds, parent.page.id] }
        : group);
      await window.alDafter.settings.merge('app-settings', { sidebarGroups: nextGroups }, {});
      return { parent: parent.page.id, child: child.page.id, grand: grand.page.id, loose: loose.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // Ungrouped pages not assigned to any sidebar section show NO section label.
    await page.locator(`.page-tree-row[data-page-id="${ids.loose}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Ungrouped page');
    await expect(page.locator('.topbar-section-label')).toHaveCount(0);

    // Pages inside a real sidebar section show that section's static label (not a button).
    await page.locator(`.page-tree-row[data-page-id="${ids.parent}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Crumb parent');

    const tabRow = page.locator('.topbar-tab-row');
    const pageRow = page.locator('.topbar-page-row');
    await expect(tabRow).toBeVisible();
    await expect(pageRow).toBeVisible();
    await expect(tabRow.getByRole('tablist')).toBeVisible();
    await expect(tabRow.getByRole('button', { name: 'New tab', exact: true })).toBeVisible();
    for (const name of ['Go back', 'Go forward', 'Undo', 'Redo']) {
      await expect(tabRow.getByRole('button', { name, exact: true })).toBeVisible();
    }

    const label = page.locator('.topbar-section-label');
    await expect(label).toHaveText('Private');
    expect(await label.evaluate((element) => element.tagName)).toBe('SPAN');
    await expect(page.locator('.private-badge')).toHaveCount(0);
    await expect(page.locator('.private-popover')).toHaveCount(0);
    await expect(page.locator('.topbar').getByRole('button', { name: /Private/ })).toHaveCount(0);

    await page.locator('.breadcrumb-segment.is-current').click();
    const menu = page.locator('.breadcrumb-menu-popover');
    await expect(menu).toBeVisible();
    await expect(menu.locator('.breadcrumb-menu-section')).toHaveText('Private');
    const parentItem = menu.locator('.breadcrumb-menu-item').filter({ hasText: 'Crumb parent' }).first();
    // Icon stays flush-left inside the menu row (never centered).
    const itemBox = await parentItem.boundingBox();
    const titleBox = await parentItem.locator('.breadcrumb-menu-title').boundingBox();
    expect(itemBox && titleBox && (titleBox.x - itemBox.x)).toBeLessThan(40);
    await parentItem.hover();
    const submenu = page.locator(`.breadcrumb-submenu[data-parent-page-id="${ids.parent}"]`);
    await expect(submenu).toBeVisible();
    await expect(submenu).toContainText('Crumb child');
    const childItem = submenu.locator('.breadcrumb-menu-item').filter({ hasText: 'Crumb child' }).first();
    await childItem.hover();
    await expect(page.locator(`.breadcrumb-submenu[data-parent-page-id="${ids.child}"]`)).toContainText('Crumb grand');
    await page.keyboard.press('Escape');

    await page.keyboard.press('Control+\\');
    const toggle = page.getByRole('button', { name: 'Open sidebar', exact: true });
    await expect(toggle).toBeVisible();
    await expect(toggle.locator('img')).toHaveCount(1);
    await expect(toggle.locator('svg')).toHaveCount(0);
    await expect(page.locator('.topbar-tab-row .sidebar-header-button')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('opens the split New Tab switcher with a live preview from + and Ctrl+T', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-pass-d-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const target = await window.alDafter.pages.create({ title: 'Switcher target' });
      await window.alDafter.blocks.insert(target.page.id, [{ kind: 'paragraph', content: '<p>Live preview body line</p>' }]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');

    await page.keyboard.press('Control+t');
    const dialog = page.getByRole('dialog', { name: 'Open in new tab' });
    await expect(dialog).toBeVisible();
    const input = page.getByPlaceholder('Open in new tab...');
    await expect(input).toBeFocused();
    await expect(dialog.getByRole('option', { name: 'New page', exact: true })).toBeVisible();
    await expect(dialog.getByText(/New chat|Ask AI|Notion AI/)).toHaveCount(0);
    await expect(dialog.locator('.new-tab-preview')).toContainText('Create a new page');

    await input.fill('Switcher target');
    const item = dialog.locator('.new-tab-item').filter({ hasText: 'Switcher target' });
    await item.hover();
    await expect(dialog.locator('.new-tab-preview')).toContainText('Switcher target');
    await expect(dialog.locator('.new-tab-preview')).toContainText('Live preview body line');
    const tabsBefore = await page.locator('.workspace-tab').count();
    await item.click();
    await expect(page.locator('.workspace-tab')).toHaveCount(tabsBefore + 1);
    await expect(page.locator('.editor-title')).toHaveValue('Switcher target');

    await page.locator('.workspace-tab-add').click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
