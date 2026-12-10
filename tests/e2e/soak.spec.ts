import { mkdtempSync, tmpdir, join, launch, removeTestDir, Vault } from './helpers.js';
import { test, expect } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

async function collectGarbage(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('HeapProfiler.collectGarbage');
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}
async function heapBytes(page: Page): Promise<number> {
  await collectGarbage(page);
  return page.evaluate(() => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0);
}
async function domElements(page: Page): Promise<number> {
  return page.evaluate(() => document.getElementsByTagName('*').length);
}

test('soak: 20 open/close cycles keep DOM and JS heap bounded', async () => {
  test.setTimeout(240000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-soak-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });
    const ids = await page.evaluate(async () => {
      const first = await window.alDafter.pages.create({ title: 'Soak page A' });
      const second = await window.alDafter.pages.create({ title: 'Soak page B' });
      return { a: first.page.id, b: second.page.id };
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    const openPage = async (id: string): Promise<void> => {
      await page.locator(`.page-tree-row[data-page-id="${id}"] .tree-page-link`).first().click();
      await page.locator('.bn-editor').first().waitFor();
    };
    await openPage(ids.a);
    const search = page.getByRole('dialog', { name: 'Search workspace' });
    const newTab = page.getByRole('dialog', { name: 'Open in new tab' });
    for (let index = 0; index < 3; index += 1) {
      await page.keyboard.press('Control+k'); await expect(search).toBeVisible(); await page.keyboard.press('Escape');
      await page.keyboard.press('Control+t'); await expect(newTab).toBeVisible(); await page.keyboard.press('Escape');
      await openPage(index % 2 === 0 ? ids.b : ids.a);
    }
    const warmHeap = await heapBytes(page);
    const warmDom = await domElements(page);
    for (let index = 0; index < 20; index += 1) {
      await page.keyboard.press('Control+k'); await expect(search).toBeVisible(); await page.keyboard.press('Escape');
      await expect(search).toHaveCount(0);
      await page.keyboard.press('Control+t'); await expect(newTab).toBeVisible(); await page.keyboard.press('Escape');
      await expect(newTab).toHaveCount(0);
      if (index % 5 === 0) {
        await page.locator('.workspace-button').click();
        await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
        await expect(page.locator('.settings-modal')).toBeVisible();
        await page.getByRole('button', { name: 'Close settings', exact: true }).click();
        await expect(page.locator('.settings-modal')).toHaveCount(0);
      }
      if (index % 5 === 2) {
        await page.locator('[aria-label="More page actions"]').last().click();
        await page.getByRole('menuitem', { name: 'Customize layout' }).click();
        await expect(page.getByRole('dialog', { name: 'Layout editor' })).toBeVisible();
        await page.getByRole('button', { name: /Cancel/ }).click();
        await expect(page.getByRole('dialog', { name: 'Layout editor' })).toHaveCount(0);
      }
      await openPage(index % 2 === 0 ? ids.a : ids.b);
    }
    const finalHeap = await heapBytes(page);
    const finalDom = await domElements(page);
    // No unbounded growth: allow bounded heap churn (after GC) and a small DOM delta.
    expect(finalHeap - warmHeap).toBeLessThan((process.env.CI ? 60 : 40) * 1024 * 1024);
    expect(finalDom).toBeLessThanOrEqual(warmDom + 400);
    expect(finalDom).toBeLessThan(5000);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('scale: 1,000-row database stays virtualized and a 500-block page edits cleanly', async () => {
  test.setTimeout(300000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-scale-'));
  let app: ElectronApplication | undefined;
  try {
    const vault = Vault.open(dataDir);
    let databaseId = '';
    let largePageId = '';
    try {
      databaseId = vault.createDatabase({ name: 'Thousand rows', pageId: null, viewType: 'table' }).id;
      for (let index = 0; index < 1000; index += 1) vault.addDatabaseRow(databaseId, { title: `Row ${index + 1}`, status: index % 2 ? 'Done' : 'Todo' });
      const large = vault.createPage({ title: 'Five hundred blocks' });
      largePageId = large.page.id;
      const largeBlocks = Array.from({ length: 500 }, (_, index) => ({ kind: (index % 10 === 0 ? 'heading2' : 'paragraph') as 'heading2' | 'paragraph', content: `<p>Large block ${index + 1}</p>` }));
      for (let offset = 0; offset < largeBlocks.length; offset += 150) vault.insertBlocks(largePageId, largeBlocks.slice(offset, offset + 150));
      expect(vault.integrityCheck()).toBe('ok');
    } finally {
      vault.close();
    }
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });

    const rowStart = Date.now();
    await page.locator('.database-row').filter({ hasText: 'Thousand rows' }).click();
    await expect(page.locator('.data-table')).toBeVisible({ timeout: 60000 });
    expect(Date.now() - rowStart).toBeLessThan(process.env.CI ? 25000 : 6000);
    await page.waitForTimeout(400);
    const renderedRows = await page.locator('.data-table tbody tr').count();
    expect(renderedRows).toBeGreaterThan(0);
    expect(renderedRows).toBeLessThan(80);
    // Scroll to the end: the virtualizer keeps the DOM bounded.
    await page.locator('.data-table-scroll, .main-scroll').first().evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await page.waitForTimeout(400);
    expect(await page.locator('.data-table tbody tr').count()).toBeLessThan(80);

    const openStart = Date.now();
    await page.locator(`.page-tree-row[data-page-id="${largePageId}"] .tree-page-link`).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('Five hundred blocks', { timeout: 60000 });
    expect(Date.now() - openStart).toBeLessThan(process.env.CI ? 35000 : 8000);
    const lastBlock = page.locator('.bn-inline-content').last();
    await lastBlock.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' edited at scale');
    await expect.poll(() => page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      return detail.blocks.some((block) => block.content.includes('edited at scale'));
    }, largePageId), { timeout: process.env.CI ? 35000 : 20000 }).toBe(true);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('robustness, security and viewport matrix', async () => {
  test.setTimeout(240000);
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-robust-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 900 });

    // XSS vectors are sanitized on write and render.
    const pageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'Sanitize check' })).page.id);
    await page.evaluate(async (id) => {
      await window.alDafter.blocks.insert(id, [{ kind: 'paragraph', content: '<p>safe</p><script>window.__xss = true</script><img src=x onerror="window.__xss=true"><a href="javascript:alert(1)">bad</a>' }]);
    }, pageId);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
    await expect(page.locator('.bn-editor').getByText('safe').first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: boolean }).__xss ?? false)).toBe(false);
    expect(await page.locator('.bn-editor script').count()).toBe(0);
    expect(await page.locator('.bn-editor a[href^="javascript:"]').count()).toBe(0);

    // HTML embeds run sandboxed without same-origin access.
    await page.locator('.bn-inline-content').last().click();
    await page.keyboard.type('/html');
    await page.locator('.notion-slash-item').filter({ hasText: 'HTML' }).first().click();
    const frame = page.locator('.html-block-frame');
    await expect(frame).toBeVisible();
    expect(await frame.getAttribute('sandbox')).toBe('allow-scripts');

    // Corrupt ZIP and malformed DOCX fail cleanly, and the app keeps running.
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByLabel('Choose files to import').setInputFiles({ name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('not a zip at all') });
    await expect(page.locator('.toast.error')).toContainText(/zip|archive|invalid|failed/i, { timeout: 20000 });
    await page.getByLabel('Choose files to import').setInputFiles({
      name: 'malformed.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('PK not really a docx', 'utf8'),
    });
    await expect(page.locator('.toast.error')).toContainText(/docx|zip|archive|invalid|failed/i, { timeout: 20000 });
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();
    await expect(page.locator('.app-shell')).toBeVisible();

    // Viewport matrix + zoom extremes stay overflow-free and alive.
    for (const [width, height] of [[390, 844], [1280, 900], [1920, 1080], [2560, 1440]] as const) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${width}x${height}`).toBeLessThanOrEqual(1);
      await expect(page.locator('.app-shell')).toBeVisible();
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const factor of [0.6, 2]) {
      await page.evaluate((value) => window.alDafter.zoom.set(value), factor);
      await page.waitForTimeout(200);
      await expect(page.locator('.app-shell')).toBeVisible();
    }
    await page.evaluate(() => window.alDafter.zoom.reset());

    // Light theme renders the shell cleanly.
    await page.evaluate(async () => { await window.alDafter.settings.merge('app-settings', { theme: 'light' }, { theme: 'dark' }); });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('.sidebar')).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
