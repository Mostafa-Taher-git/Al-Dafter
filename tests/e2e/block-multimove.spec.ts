import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

interface Seeded {
  pageId: string;
  ids: Record<'A' | 'B' | 'C' | 'D' | 'E', string>;
}

async function seedFiveBlocks(page: Page, title: string): Promise<Seeded> {
  return page.evaluate(async (name) => {
    const detail = await window.alDafter.pages.create({ title: name, parentId: null });
    const created = detail.page ?? detail;
    const ids = {} as Record<'A' | 'B' | 'C' | 'D' | 'E', string>;
    for (const letter of ['A', 'B', 'C', 'D', 'E'] as const) {
      const [row] = await window.alDafter.blocks.insert(created.id, [{ kind: 'paragraph', content: `Block ${letter}`, data: {} }]);
      ids[letter] = row.id;
    }
    return { pageId: created.id, ids };
  }, title);
}

async function openPage(page: Page, pageId: string): Promise<void> {
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
  await expect(page.locator('.blocknote-workspace')).toBeVisible();
  await expect(page.locator('.bn-block-outer').first()).toBeVisible();
}

async function storedOrder(page: Page, pageId: string): Promise<string[]> {
  return page.evaluate(async (id) => {
    const detail = await window.alDafter.pages.get(id);
    return detail.blocks.map((block) => (block.content ?? '').replace(/<[^>]*>/g, '').trim().replace(/^Block\s+/, ''));
  }, pageId);
}

async function domOrder(page: Page): Promise<string[]> {
  return page.locator('.bn-block-outer').evaluateAll((elements) => elements
    .map((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/^Block\s+/, '')));
}

async function openGripMenu(page: Page, blockIndex: number): Promise<void> {
  await page.locator('.bn-block-outer').nth(blockIndex).hover({ position: { x: 4, y: 8 } });
  await page.locator('.bn-side-menu .bn-button').last().click();
  await expect(page.locator('.notion-block-menu')).toBeVisible();
}

async function pickMoveTo(page: Page, action: 'Top' | 'Up' | 'Down' | 'Bottom'): Promise<void> {
  await page.locator('.notion-block-menu').getByRole('menuitem', { name: /Move to/ }).hover();
  const submenu = page.locator('.notion-move-submenu');
  await expect(submenu).toBeVisible();
  await submenu.getByRole('menuitem', { name: new RegExp(`^${action}$`) }).click();
  await expect(page.locator('.notion-block-menu')).toHaveCount(0);
}

/** Selects a contiguous run of blocks and moves it with the grip menu. */
async function moveRange(page: Page, pageId: string, firstIndex: number, lastIndex: number, action: 'Top' | 'Up' | 'Down' | 'Bottom'): Promise<void> {
  await page.locator('.bn-inline-content').nth(firstIndex).click();
  await page.keyboard.down('Shift');
  await page.locator('.bn-inline-content').nth(lastIndex).click();
  await page.keyboard.up('Shift');
  await openGripMenu(page, firstIndex);
  await pickMoveTo(page, action);
  await expect.poll(() => storedOrder(page, pageId)).not.toEqual(['A', 'B', 'C', 'D', 'E']);
}

async function moveSingle(page: Page, pageId: string, blockIndex: number, action: 'Top' | 'Bottom'): Promise<void> {
  await page.locator('.bn-inline-content').nth(blockIndex).click();
  await openGripMenu(page, blockIndex);
  await pickMoveTo(page, action);
}

test('multi-block Move to Top keeps the selection order and persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const seeded = await seedFiveBlocks(page, 'Move top');
    await openPage(page, seeded.pageId);

    await moveRange(page, seeded.pageId, 1, 3, 'Top');
    await expect.poll(() => storedOrder(page, seeded.pageId)).toEqual(['B', 'C', 'D', 'A', 'E']);

    // Reload proves the persisted positions, not just the mounted document.
    await openPage(page, seeded.pageId);
    await expect.poll(() => domOrder(page)).toEqual(['B', 'C', 'D', 'A', 'E']);
    expect(await storedOrder(page, seeded.pageId)).toEqual(['B', 'C', 'D', 'A', 'E']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('multi-block Move to Bottom keeps the selection order and persists', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const seeded = await seedFiveBlocks(page, 'Move bottom');
    await openPage(page, seeded.pageId);

    await moveRange(page, seeded.pageId, 1, 3, 'Bottom');
    await expect.poll(() => storedOrder(page, seeded.pageId)).toEqual(['A', 'E', 'B', 'C', 'D']);

    await openPage(page, seeded.pageId);
    await expect.poll(() => domOrder(page)).toEqual(['A', 'E', 'B', 'C', 'D']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('multi-block Move up and Move down shift the run by one slot', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const up = await seedFiveBlocks(page, 'Move up');
    const down = await seedFiveBlocks(page, 'Move down');

    await openPage(page, up.pageId);
    await moveRange(page, up.pageId, 1, 3, 'Up');
    await expect.poll(() => storedOrder(page, up.pageId)).toEqual(['B', 'C', 'D', 'A', 'E']);

    await openPage(page, down.pageId);
    await moveRange(page, down.pageId, 1, 3, 'Down');
    await expect.poll(() => storedOrder(page, down.pageId)).toEqual(['A', 'E', 'B', 'C', 'D']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('single-block Move to Top and Bottom anchor on the first and last block', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const seeded = await seedFiveBlocks(page, 'Move single');
    await openPage(page, seeded.pageId);

    // E to the top, then A to the bottom of the new order (E A B C D).
    await moveSingle(page, seeded.pageId, 4, 'Top');
    await expect.poll(() => storedOrder(page, seeded.pageId)).toEqual(['E', 'A', 'B', 'C', 'D']);

    await moveSingle(page, seeded.pageId, 1, 'Bottom');
    await expect.poll(() => storedOrder(page, seeded.pageId)).toEqual(['E', 'B', 'C', 'D', 'A']);

    await openPage(page, seeded.pageId);
    await expect.poll(() => domOrder(page)).toEqual(['E', 'B', 'C', 'D', 'A']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
