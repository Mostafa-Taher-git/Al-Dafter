import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`console.error: ${message.text()}`); });
  return errors;
}

interface Seeded {
  sourceId: string;
  targetId: string;
  nestedParentId: string;
  nestedChildId: string;
}

async function seedPages(page: Page, prefix: string): Promise<Seeded> {
  return page.evaluate(async (label) => {
    const source = (await window.alDafter.pages.create({ title: `${label} Source`, parentId: null })).page;
    const target = (await window.alDafter.pages.create({ title: `${label} Target`, parentId: null })).page;
    const nestedParent = (await window.alDafter.pages.create({ title: `${label} Folder`, parentId: null })).page;
    const nestedChild = (await window.alDafter.pages.create({ title: `${label} Nested`, parentId: nestedParent.id })).page;
    for (const letter of ['A', 'B', 'C', 'D', 'E'] as const) {
      await window.alDafter.blocks.insert(source.id, [{ kind: 'paragraph', content: `Block ${letter}`, data: {} }]);
    }
    return { sourceId: source.id, targetId: target.id, nestedParentId: nestedParent.id, nestedChildId: nestedChild.id };
  }, prefix);
}

async function openPage(page: Page, pageId: string): Promise<void> {
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
  await expect(page.locator('.blocknote-workspace')).toBeVisible();
  await expect(page.locator('.bn-block-outer').first()).toBeVisible();
}

async function storedTexts(page: Page, pageId: string): Promise<string[]> {
  return page.evaluate(async (id) => {
    const detail = await window.alDafter.pages.get(id);
    return detail.blocks
      .map((block) => (block.content ?? '').replace(/<[^>]*>/g, '').trim())
      .filter(Boolean);
  }, pageId);
}

async function openGripMenu(page: Page, blockIndex: number): Promise<void> {
  await page.locator('.bn-block-outer').nth(blockIndex).hover({ position: { x: 4, y: 8 } });
  await page.locator('.bn-side-menu .bn-button').last().click();
  await expect(page.locator('.ws-block-menu')).toBeVisible();
}

test('multi-block Move to transfers selected blocks in order to another page via hierarchical picker (and removes legacy Up/Down/Top/Bottom)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const seeded = await seedPages(page, 'MultiMove');
    await openPage(page, seeded.sourceId);

    // Select contiguous blocks B, C, D and open Move to
    await page.locator('.bn-inline-content').nth(1).click();
    await page.keyboard.down('Shift');
    await page.locator('.bn-inline-content').nth(3).click();
    await page.keyboard.up('Shift');
    await openGripMenu(page, 1);

    await page.locator('.ws-block-menu').getByRole('menuitem', { name: /Move to/ }).click();
    await expect(page.locator('.ws-block-menu')).toHaveCount(0);
    const moveMenu = page.locator('.ws-move-popover');
    await expect(moveMenu).toBeVisible();

    // Legacy within-page Top/Up/Down/Bottom items are permanently gone (drag-and-drop handles within-page reorder).
    await expect(moveMenu.getByText('Within this page')).toHaveCount(0);
    await expect(moveMenu.getByRole('menuitem', { name: /^Top$|^Bottom$|^Up$|^Down$/ })).toHaveCount(0);

    // Search and move selected blocks to Target page
    await moveMenu.locator('.ws-move-search-input').fill('MultiMove Target');
    await moveMenu.getByRole('menuitem', { name: /MultiMove Target/ }).click();
    await expect(moveMenu).toHaveCount(0);

    // Moved blocks vanish immediately from the live mounted editor DOM without navigating away.
    await expect(page.locator('.bn-inline-content', { hasText: 'Block B' })).toHaveCount(0);
    await expect(page.locator('.bn-inline-content', { hasText: 'Block C' })).toHaveCount(0);
    await expect(page.locator('.bn-inline-content', { hasText: 'Block D' })).toHaveCount(0);
    await expect(page.locator('.bn-inline-content', { hasText: 'Block A' })).toBeVisible();
    await expect(page.locator('.bn-inline-content', { hasText: 'Block E' })).toBeVisible();

    await expect.poll(() => storedTexts(page, seeded.sourceId)).toEqual(['Block A', 'Block E']);
    await expect.poll(() => storedTexts(page, seeded.targetId)).toEqual(['Block B', 'Block C', 'Block D']);

    // Reload proves persistence on both source and destination pages.
    await openPage(page, seeded.targetId);
    expect(await storedTexts(page, seeded.targetId)).toEqual(['Block B', 'Block C', 'Block D']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('single-block Move to expands nested folder tree and moves block to nested subpage', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-multimove-nested-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');
    const seeded = await seedPages(page, 'NestedMove');
    await openPage(page, seeded.sourceId);

    await page.locator('.bn-inline-content').nth(4).click();
    await openGripMenu(page, 4);
    await page.locator('.ws-block-menu').getByRole('menuitem', { name: /Move to/ }).click();
    const moveMenu = page.locator('.ws-move-popover');
    await expect(moveMenu).toBeVisible();

    // Tree starts collapsed (Nested child hidden until parent caret is clicked).
    await expect(moveMenu.getByRole('menuitem', { name: /NestedMove Nested/ })).toHaveCount(0);
    await moveMenu.getByRole('button', { name: 'Expand NestedMove Folder' }).click();
    await moveMenu.getByRole('menuitem', { name: /NestedMove Nested/ }).click();
    await expect(moveMenu).toHaveCount(0);

    // Single moved block disappears immediately from the live DOM without page navigation.
    await expect(page.locator('.bn-inline-content', { hasText: 'Block E' })).toHaveCount(0);
    await expect.poll(() => storedTexts(page, seeded.sourceId)).toEqual(['Block A', 'Block B', 'Block C', 'Block D']);
    await expect.poll(() => storedTexts(page, seeded.nestedChildId)).toEqual(['Block E']);
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
