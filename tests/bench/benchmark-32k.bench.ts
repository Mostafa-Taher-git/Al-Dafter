import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect, tmpdir, launch, Vault } from '../e2e/helpers.js';
import type { ElectronApplication, Page } from '../e2e/helpers.js';

/**
 * Permanent 32,000-page benchmark (96,000 blocks). Seeded in an isolated
 * %TEMP% vault with synthetic data only; run through `npm run bench:32k`,
 * which prints the table, enforces thresholds and deletes the vault
 * afterwards. Companion to the 16,000-page benchmark (benchmark-16k.bench.ts).
 */

export const BENCH_DIR = join(process.env.TEMP ?? tmpdir(), 'al-dafter-bench-32k');
const DATA_DIR = join(BENCH_DIR, 'vault');
const TARGET_PAGES = 32000;
const TARGET_BLOCKS = 96000;
const BLOCK_PAGES = 4800;
const BLOCKS_PER_PAGE = 20;
const ARABIC = ['مشروع', 'ملاحظات', 'تقرير', 'اجتماع', 'فكرة', 'مهمة', 'خطة', 'مرجع'];

function seedVault(): void {
  if (existsSync(join(DATA_DIR, 'al-dafter-notion.sqlite'))) return;
  mkdirSync(DATA_DIR, { recursive: true });
  const vault = Vault.open(DATA_DIR);
  try {
    for (let index = 0; index < 20; index += 1) {
      const database = vault.createDatabase({ name: `Bench database ${index + 1}`, pageId: null, viewType: index % 3 === 0 ? 'board' : 'table' });
      for (let row = 0; row < (index === 0 ? 1000 : 5); row += 1) {
        vault.addDatabaseRow(database.id, { title: `Row ${row + 1}`, status: row % 2 ? 'Done' : 'Todo' });
      }
    }
    const existing = vault.listPages(true).length;
    const need = Math.max(0, TARGET_PAGES - existing);
    const levels: string[][] = [[], [], [], [], []];
    for (let index = 0; index < need; index += 1) {
      const depth = index < 80 ? 0 : index < 2480 ? 1 : index < 8880 ? 2 : index < 20880 ? 3 : 4;
      const pool = depth === 0 ? [] : levels[depth - 1]!;
      const parentId = pool.length > 0 ? pool[index % pool.length]! : null;
      const title = index % 5 === 0 ? `${ARABIC[index % ARABIC.length]} ${index + 1}` : `Bench page ${index + 1}`;
      const created = vault.createPage({ title, parentId, icon: index % 7 === 0 ? '📄' : index % 3 === 0 ? '📘' : '' });
      levels[depth]!.push(created.page.id);
      if (index % 37 === 0) vault.updatePage(created.page.id, { favorite: true });
    }
    const pages = vault.listPages(false).slice(-BLOCK_PAGES);
    const linkTarget = pages[0]?.id ?? '';
    let inserted = 0;
    for (const page of pages) {
      const blocks = Array.from({ length: BLOCKS_PER_PAGE }, (_, index): Parameters<typeof vault.insertBlocks>[1][number] => {
        switch (index % 10) {
          case 0: return { kind: 'heading2', content: `<h2>${page.title} heading</h2>` };
          case 1: return { kind: 'paragraph', content: `<p>Body with a <a href="#page=${linkTarget}" data-page-id="${linkTarget}">page link</a> and a [[${page.title}]].</p>` };
          case 2: return { kind: 'callout', content: '<p>Callout body</p>', data: { icon: '💡', color: 'yellow' } };
          case 3: return { kind: 'checklist', content: '<p>Checklist item</p>', checked: index % 20 === 3 };
          case 4: return { kind: 'bulleted', content: '<p>Bulleted item</p>' };
          case 5: return { kind: 'numbered', content: '<p>Numbered item</p>' };
          case 6: return { kind: 'quote', content: '<p>Quoted reference</p>' };
          case 7: return { kind: 'table', data: { rows: [['Name', 'Value'], ['Alpha', '1'], ['Beta', '2']] } };
          case 8: return { kind: 'paragraph', content: `<p>Paragraph ${index} with <strong>bold</strong> and <em>italic</em>.</p>` };
          default: return { kind: 'paragraph', content: `<p>Filler paragraph ${index} for ${page.title}.</p>` };
        }
      });
      vault.insertBlocks(page.id, blocks);
      inserted += blocks.length;
    }
    if (inserted < TARGET_BLOCKS) {
      for (const page of vault.listPages(false).slice(-300)) {
        vault.insertBlocks(page.id, Array.from({ length: Math.ceil((TARGET_BLOCKS - inserted) / 300) }, () => ({ kind: 'paragraph', content: '<p>Extra block.</p>' })));
      }
    }
  } finally {
    vault.close();
  }
}

async function timed<T>(run: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const start = Date.now();
  const value = await run();
  return { ms: Date.now() - start, value };
}

test('32,000-page benchmark', async () => {
  test.setTimeout(900000);
  seedVault();
  const dbTimings = (() => {
    const vault = Vault.open(DATA_DIR);
    try {
      const pages = vault.listPages(false);
      const sample = pages[Math.floor(pages.length / 2)]!;
      const time = (run: () => unknown): number => { const start = performance.now(); run(); return Math.round((performance.now() - start) * 10) / 10; };
      return {
        pageCount: pages.length,
        listPagesMs: time(() => vault.listPages(false)),
        getPageMs: time(() => vault.getPage(sample.id)),
        searchMs: time(() => vault.search('bench', 50)),
        searchArabicMs: time(() => vault.search('مشروع', 50)),
        backlinksMs: time(() => vault.backlinks(sample.id)),
        databasesMs: time(() => vault.listDatabases()),
        graphLinksMs: time(() => vault.graphLinks()),
        integrity: vault.integrityCheck(),
      };
    } finally {
      vault.close();
    }
  })();

  let app: ElectronApplication | undefined;
  try {
    const startedAt = Date.now();
    const launched = await launch(DATA_DIR);
    app = launched.app;
    const page: Page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    const startupMs = Date.now() - startedAt;
    await page.waitForTimeout(800);

    const firstRoot = await page.evaluate(async () => (await window.alDafter.pages.list(false)).find((item) => !item.parentId)?.id ?? null);
    const sidebarRowCount = await page.locator('.sidebar-tree .page-tree-row').count();
    const sidebarElementCount = await page.locator('.sidebar-tree *').count();

    let pageSwitchMs = 0;
    if (firstRoot) {
      const target = page.locator(`.page-tree-row[data-page-id="${firstRoot}"] .tree-page-link`);
      if (await target.count()) pageSwitchMs = (await timed(async () => { await target.first().click(); await page.locator('.bn-editor').first().waitFor({ timeout: 120000 }); })).ms;
    }

    const typingMs = (await timed(async () => {
      await page.locator('.bn-inline-content').first().click();
      await page.keyboard.type('Benchmark typing latency check', { delay: 0 });
      await page.waitForTimeout(150);
    })).ms;

    const library = await timed(async () => {
      await page.getByRole('button', { name: 'Library', exact: true }).click();
      await page.waitForSelector('.library-view', { timeout: 120000 });
      await page.waitForTimeout(300);
    });
    const libraryRowCount = await page.locator('.library-view .library-row').count();
    const librarySelectAllMs = (await timed(async () => {
      await page.locator('.library-view').getByRole('checkbox', { name: 'Select all pages' }).check();
      await expect(page.locator('.library-bulk-bar')).toBeVisible();
    })).ms;
    const libraryFilterMs = (await timed(async () => {
      await page.locator('.library-view').getByRole('tab', { name: 'Favorites', exact: true }).click();
      await page.waitForTimeout(150);
    })).ms;
    await page.locator('.library-view').getByRole('tab', { name: 'All', exact: true }).click();

    const search = await timed(async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.search-dialog', { timeout: 120000 });
    });
    const searchTypingMs = (await timed(async () => {
      await page.getByRole('textbox', { name: 'Search pages' }).fill('bench');
      await page.waitForTimeout(250);
    })).ms;
    await page.keyboard.press('Escape');

    const newTab = await timed(async () => {
      await page.keyboard.press('Control+t');
      await page.waitForSelector('.new-tab-dialog', { timeout: 120000 });
      await page.waitForTimeout(200);
    });
    const newTabItemCount = await page.locator('.new-tab-dialog .new-tab-item').count();
    const newTabTypingMs = (await timed(async () => {
      await page.getByPlaceholder('Open in new tab...').fill('bench');
      await page.waitForTimeout(250);
    })).ms;
    await page.keyboard.press('Escape');

    if (firstRoot) {
      await page.locator(`.page-tree-row[data-page-id="${firstRoot}"] .tree-page-link`).first().click();
      await page.locator('.breadcrumb-segment').first().waitFor({ timeout: 60000 });
    }
    const breadcrumbOpenMs = (await timed(async () => {
      await page.locator('.breadcrumb-segment').first().click();
      await page.waitForSelector('.breadcrumb-menu-popover', { timeout: 60000 });
    })).ms;
    const breadcrumbMoreMs = (await timed(async () => {
      for (let index = 0; index < 3; index += 1) {
        const more = page.locator('.breadcrumb-menu-more').first();
        if (await more.count() === 0) break;
        await more.click();
        await page.waitForTimeout(100);
      }
    })).ms;
    const breadcrumbItemCount = await page.locator('.breadcrumb-menu-item').count();
    await page.keyboard.press('Escape');

    const graph = await timed(async () => {
      await page.getByRole('button', { name: 'Graph', exact: true }).click();
      await page.waitForSelector('.graph-view', { timeout: 120000 });
      await page.waitForTimeout(500);
    });
    const graphNodeCount = await page.locator('.graph-node').count();

    const memory = await page.evaluate(() => ({
      heap: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0,
      elements: document.getElementsByTagName('*').length,
    }));
    const processWorkingSetBytes = await app.evaluate(({ app: electronApp }) => electronApp.getAppMetrics().reduce((total, metric) => total + metric.memory.workingSetSize, 0) * 1024);

    const report = {
      capturedAt: new Date().toISOString(),
      startupMs,
      sidebarRowCount,
      sidebarElementCount,
      pageSwitchMs,
      typingMs,
      libraryOpenMs: library.ms,
      libraryRowCount,
      librarySelectAllMs,
      libraryFilterMs,
      searchOpenMs: search.ms,
      searchTypingMs,
      newTabOpenMs: newTab.ms,
      newTabItemCount,
      newTabTypingMs,
      breadcrumbOpenMs,
      breadcrumbMoreMs,
      breadcrumbItemCount,
      graphOpenMs: graph.ms,
      graphNodeCount,
      rendererHeapBytes: memory.heap,
      rendererDomElements: memory.elements,
      processWorkingSetBytes,
      dbTimings,
    };
    mkdirSync(BENCH_DIR, { recursive: true });
    writeFileSync(join(BENCH_DIR, 'report.json'), JSON.stringify(report, null, 2));
    console.log('BENCH_32K_REPORT', JSON.stringify(report));
    expect(sidebarElementCount).toBeGreaterThan(0);
  } finally {
    await app?.close();
  }
});
