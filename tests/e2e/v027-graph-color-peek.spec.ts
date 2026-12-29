import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir, collectPageErrors, seedSprint5Database } from './helpers.js';
import type { ElectronApplication } from './helpers.js';
import { Vault } from '../../src/shared/data/vault.js';

test.describe('v0.27.0 Graph Monograms & Click, Color Reset Persistence, Peek Overhaul & Topbar Cleanup', () => {
  test('Graph View renders 1-3 letter section monograms and real pointer clicks open pages (drags do not)', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v27-graph-'));
    let app: ElectronApplication | undefined;
    try {
      const vault = Vault.open(dataDir);
      const flutterPage = vault.createPage({ title: 'Flutter' }).page;
      const collPage = vault.createPage({ title: 'Reading List' }).page;
      const projectPage = vault.createPage({ title: 'Personal App' }).page;
      const longPage = vault.createPage({ title: 'Extra Note' }).page;
      vault.setSetting('app-settings', {
        sidebarGroups: [
          { id: 'sec-work', name: 'Work', pageIds: [flutterPage.id] },
          { id: 'sec-coll', name: 'My Collections', pageIds: [collPage.id] },
          { id: 'sec-mpp', name: 'My Personal Project', pageIds: [projectPage.id] },
          { id: 'sec-long', name: 'Alpha Beta Gamma Delta', pageIds: [longPage.id] },
        ],
      });
      vault.close();

      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);

      await page.getByRole('button', { name: 'Graph', exact: true }).click();
      await expect(page.locator('.graph-canvas')).toBeVisible();

      // Section hubs show crisp 1-3 letter initials instead of file icons.
      await expect(page.locator('.graph-node-section[aria-label="Section Work"] .graph-section-monogram')).toHaveText('W');
      await expect(page.locator('.graph-node-section[aria-label="Section My Collections"] .graph-section-monogram')).toHaveText('MC');
      await expect(page.locator('.graph-node-section[aria-label="Section My Personal Project"] .graph-section-monogram')).toHaveText('MPP');
      await expect(page.locator('.graph-node-section[aria-label="Section Alpha Beta Gamma Delta"] .graph-section-monogram')).toHaveText('ABG');
      await expect(page.locator('.graph-node-section foreignObject')).toHaveCount(0);

      // Dragging a page node (>5px) moves it without opening the page.
      const flutterNode = page.locator(`.graph-node[data-node-id="${flutterPage.id}"]`);
      await expect(flutterNode).toBeVisible();
      const box = await flutterNode.boundingBox();
      expect(box).toBeTruthy();
      const cx = box!.x + box!.width / 2;
      const cy = box!.y + box!.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 40, cy + 25, { steps: 5 });
      await page.mouse.up();
      await expect(page.locator('.graph-canvas')).toBeVisible();

      // Real pointer click on a page node opens that page directly.
      const afterDragBox = await flutterNode.boundingBox();
      expect(afterDragBox).toBeTruthy();
      await page.mouse.click(afterDragBox!.x + afterDragBox!.width / 2, afterDragBox!.y + afterDragBox!.height / 2);
      await expect(page.locator('.editor-title')).toHaveValue('Flutter');
      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('Resetting block and inline text/background colors to Default persists across page switch and reload', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v27-color-'));
    let app: ElectronApplication | undefined;
    try {
      const vault = Vault.open(dataDir);
      const colorPage = vault.createPage({ title: 'Color Reset Page' }).page;
      const otherPage = vault.createPage({ title: 'Other Page' }).page;
      vault.insertBlocks(colorPage.id, [
        { kind: 'paragraph', content: '<p>Block color sample</p>', data: { textColor: 'red', backgroundColor: 'yellow', color: 'yellow' } },
        { kind: 'paragraph', content: '<p><span style="color:red"><span style="background-color:yellow">Inline color sample</span></span></p>' },
      ]);
      vault.close();

      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);

      await page.locator('.tree-page-link', { hasText: 'Color Reset Page' }).click();
      await expect(page.locator('.editor-title')).toHaveValue('Color Reset Page');

      // 1) Reset block-level textColor + backgroundColor to Default via the grip Color menu.
      const firstBlock = page.locator('.bn-block-outer').first();
      await expect(firstBlock.locator('.bn-block-content')).toHaveAttribute('data-text-color', 'red');
      await expect(firstBlock.locator('.bn-block-content')).toHaveAttribute('data-background-color', 'yellow');

      await firstBlock.hover();
      await page.locator('[data-test="dragHandle"]').click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).hover();
      const colorMenu = page.locator('.ws-color-submenu');
      await expect(colorMenu).toBeVisible();
      await colorMenu.getByRole('menuitem', { name: 'Default text', exact: true }).click();

      await firstBlock.hover();
      await page.locator('[data-test="dragHandle"]').click();
      await page.getByRole('menuitem', { name: 'Color', exact: true }).hover();
      await expect(colorMenu).toBeVisible();
      await colorMenu.getByRole('menuitem', { name: 'Default background', exact: true }).last().click();

      await expect(firstBlock.locator('.bn-block-content')).not.toHaveAttribute('data-text-color', 'red');
      await expect(firstBlock.locator('.bn-block-content')).not.toHaveAttribute('data-background-color', 'yellow');

      // 2) Reset inline textColor + backgroundColor to Default via the formatting toolbar.
      const secondText = page.locator('.bn-block-outer').nth(1).locator('.bn-inline-content');
      await secondText.click({ clickCount: 3 });
      await page.locator('[data-test="colors"]').click();
      await page.getByRole('menuitem', { name: /Auto/ }).first().click();
      await secondText.click({ clickCount: 3 });
      await page.locator('[data-test="colors"]').click();
      await page.getByRole('menuitem', { name: /Auto/ }).last().click();

      // Switch to another page immediately and come back, then full reload.
      await page.locator('.tree-page-link', { hasText: 'Other Page' }).click();
      await expect(page.locator('.editor-title')).toHaveValue('Other Page');
      await page.locator('.tree-page-link', { hasText: 'Color Reset Page' }).click();
      await expect(page.locator('.editor-title')).toHaveValue('Color Reset Page');

      const verifyPersisted = async (): Promise<void> => {
        const blocks = await page.evaluate(async (id) => (await window.alDafter.pages.get(id)).blocks, colorPage.id);
        expect(blocks[0]?.data.textColor).toBeUndefined();
        expect(blocks[0]?.data.backgroundColor).toBeUndefined();
        expect(blocks[0]?.data.color).toBeUndefined();
        expect(blocks[1]?.content).not.toContain('color:red');
        expect(blocks[1]?.content).not.toContain('background-color:yellow');
        await expect(page.locator('.bn-block-outer').first().locator('.bn-block-content')).not.toHaveAttribute('data-text-color', 'red');
        await expect(page.locator('.bn-block-outer').first().locator('.bn-block-content')).not.toHaveAttribute('data-background-color', 'yellow');
      };

      await verifyPersisted();
      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.locator('.tree-page-link', { hasText: 'Color Reset Page' }).click();
      await expect(page.locator('.editor-title')).toHaveValue('Color Reset Page');
      await verifyPersisted();
      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('Peek chrome overhaul: no Graph icon on pages, auto-collapse sidebar, hover-revealed tools, sibling nav & clean Add-to', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v27-peek-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);
      await page.setViewportSize({ width: 1280, height: 800 });

      // Core hub views keep topbar Graph button; regular pages omit it.
      await expect(page.locator('.topbar-page-row').getByRole('button', { name: 'Open graph view' })).toBeVisible();
      await seedSprint5Database(page);
      await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).locator('.tree-page-link').click();
      await expect(page.locator('.editor-title')).toHaveValue('Ideas');
      await expect(page.locator('.topbar-page-row').getByRole('button', { name: 'Open graph view' })).toHaveCount(0);

      // Open database and click first row -> Side Peek auto-collapses sidebar, hides "Add to", highlights active row.
      await page.locator('.database-row').filter({ hasText: 'Sprint 5 DB' }).click();
      await expect(page.locator('.data-table')).toBeVisible();
      await page.locator('.data-table .title-cell').first().click({ position: { x: 10, y: 18 } });

      const side = page.getByRole('region', { name: 'Side Peek' });
      await expect(side).toBeVisible();
      await expect(page.locator('.app-shell')).toHaveClass(/sidebar-collapsed/);
      await expect(side.locator('.peek-parent-wrap')).toHaveCount(0);
      await expect(side.locator('.peek-share-btn')).toHaveText('Share');
      await expect(side.locator('.peek-share-btn svg')).toHaveCount(0);

      // Active row highlighted in the table, and hover tools are hidden at rest then revealed on header hover.
      const firstRow = page.locator('.data-table tbody tr[data-row-id]').first();
      const secondRow = page.locator('.data-table tbody tr[data-row-id]').nth(1);
      await expect(firstRow).toHaveClass(/is-peek-active/);
      await page.mouse.move(10, 10);
      await expect(side.locator('.peek-header-hover-tools')).toHaveCSS('opacity', '0');

      await side.locator('.peek-header').hover();
      await expect(side.locator('.peek-header-hover-tools')).toHaveCSS('opacity', '1');
      await expect(side.getByRole('button', { name: 'Previous page', exact: true })).toBeDisabled();
      await expect(side.getByRole('button', { name: 'Next page', exact: true })).toBeEnabled();

      // Clicking Next page moves to the second database row & shifts the blue row highlight.
      const firstTitle = await side.locator('.editor-title').inputValue();
      await side.getByRole('button', { name: 'Next page', exact: true }).click();
      await expect(side.locator('.editor-title')).not.toHaveValue(firstTitle);
      await expect(secondRow).toHaveClass(/is-peek-active/);
      await expect(firstRow).not.toHaveClass(/is-peek-active/);

      // Previous page returns to the first row.
      await side.locator('.peek-header').hover();
      await side.getByRole('button', { name: 'Previous page', exact: true }).click();
      await expect(side.locator('.editor-title')).toHaveValue(firstTitle);
      await expect(firstRow).toHaveClass(/is-peek-active/);

      // User can manually reopen the sidebar while Side Peek is open.
      await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
      await expect(page.locator('.app-shell')).not.toHaveClass(/sidebar-collapsed/);

      // Close Side Peek via the » Close button.
      await side.getByRole('button', { name: 'Close peek', exact: true }).click();
      await expect(side).toHaveCount(0);

      // Creating a new subpage opens Center Peek WITH "Add to" showing the clean "Pages" picker.
      await page.locator('.page-tree-row').filter({ hasText: 'Ideas' }).hover();
      await page.getByRole('button', { name: 'Add a page inside Ideas', exact: true }).click();
      const center = page.getByRole('dialog', { name: 'Center Peek' });
      await expect(center).toBeVisible();
      await expect(center.locator('.peek-parent-trigger')).toBeVisible();
      await center.locator('.peek-parent-trigger').click();
      const addToCard = page.locator('.peek-parent-menu');
      await expect(addToCard).toBeVisible();
      await expect(addToCard.locator('.peek-parent-section-label')).toHaveText('Pages');
      await expect(addToCard.getByPlaceholder('Search page to add to…')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(addToCard).toHaveCount(0);
      await expect(center).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(center).toHaveCount(0);

      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('Right-click Display-as pills fit cleanly inside context menu & Fullscreen PDF Exit/Download buttons are clickable (no drag hijack)', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v27-ctx-pdf-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);
      await page.setViewportSize({ width: 1280, height: 800 });

      // 1) Right-click on a pasted URL / link -> Display as pills fit 100% inside .editor-context-menu.
      const pageId = await page.evaluate(async () => {
        const created = await window.alDafter.pages.create({ title: 'Context & PDF Test' });
        await window.alDafter.blocks.insert(created.page.id, [
          { kind: 'paragraph', content: '<p><a href="https://example.com/profile">https://example.com/profile</a></p>' },
        ]);
        return created.page.id;
      });
      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();
      await expect(page.locator('.editor-title')).toHaveValue('Context & PDF Test');

      const link = page.locator('.bn-editor a[href="https://example.com/profile"]').first();
      await expect(link).toBeVisible();
      await link.click({ button: 'right' });
      const ctxMenu = page.locator('.editor-context-menu');
      await expect(ctxMenu).toBeVisible();
      const bounds = await ctxMenu.evaluate((el) => {
        const menuRect = el.getBoundingClientRect();
        const pills = Array.from(el.querySelectorAll<HTMLElement>('.editor-context-display-pills button')).map((btn) => {
          const r = btn.getBoundingClientRect();
          return { text: btn.textContent?.trim(), left: r.left, right: r.right, width: r.width };
        });
        return { menuLeft: menuRect.left, menuRight: menuRect.right, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, pills };
      });
      expect(bounds.pills.length).toBe(4);
      expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.clientWidth + 1);
      for (const pill of bounds.pills) {
        expect(pill.left, `${pill.text} left`).toBeGreaterThanOrEqual(bounds.menuLeft - 1);
        expect(pill.right, `${pill.text} right`).toBeLessThanOrEqual(bounds.menuRight + 1);
      }
      await page.keyboard.press('Escape');
      await expect(ctxMenu).toHaveCount(0);

      // 2) Upload a minimal PDF, open Fullscreen, verify header/backdrop has no-drag, Download fires cleanly, and Exit full screen closes modal.
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
      await page.evaluate(async (b64) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const hash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        await window.alDafter.assets.putChunk({ id: hash, mime: 'application/pdf', size: bytes.byteLength, index: 0, chunk: b64 });
        const detail = await window.alDafter.pages.get(location.hash.replace(/^#page=/, '') || (await window.alDafter.pages.list(false)).find((p) => p.title === 'Context & PDF Test')!.id);
        await window.alDafter.blocks.insert(detail.page.id, [
          { kind: 'file', content: '', data: { url: `asset:${hash}`, name: 'Sample-Plan.pdf', fileMime: 'application/pdf', fileSize: bytes.byteLength, displayMode: 'inline' } },
        ]);
      }, pdfBytes.toString('base64'));
      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.locator(`.page-tree-row[data-page-id="${pageId}"] .tree-page-link`).click();

      const fullBtn = page.locator('.doc-file-inline').getByRole('button', { name: 'Open full screen' });
      await expect(fullBtn).toBeVisible();
      await fullBtn.click();

      const modal = page.locator('.doc-fullscreen-backdrop');
      await expect(modal).toBeVisible();
      const dragState = await modal.evaluate((el) => {
        const exitBtn = Array.from(el.querySelectorAll<HTMLElement>('button')).find((b) => /Exit full screen/i.test(b.textContent ?? '') || /Exit full screen/i.test(b.getAttribute('aria-label') ?? '')) ?? null;
        const header = el.querySelector<HTMLElement>('.doc-fullscreen-header');
        const tabRow = document.querySelector<HTMLElement>('.topbar-tab-row');
        const appRegion = (node: HTMLElement | null) => node ? getComputedStyle(node).getPropertyValue('-webkit-app-region').trim() : '';
        return {
          backdrop: appRegion(el as HTMLElement),
          header: appRegion(header),
          exitBtn: appRegion(exitBtn),
          tabRow: appRegion(tabRow),
        };
      });
      expect(dragState.backdrop).toBe('no-drag');
      expect(dragState.header).toBe('no-drag');
      expect(dragState.exitBtn).toBe('no-drag');
      expect(dragState.tabRow).toBe('no-drag');

      // Capture Electron's will-download inside temp dataDir (never pollutes user Downloads)
      // and confirm the file finishes with exact expected bytes.
      const downloadOut = join(dataDir, 'captured-sample.pdf');
      await app.evaluate(({ session }, targetFile) => {
        (globalThis as Record<string, unknown>).__v27Download = null;
        session.defaultSession.prependOnceListener('will-download', (_event, item) => {
          item.setSavePath(targetFile);
          item.once('done', (_doneEv, state) => {
            (globalThis as Record<string, unknown>).__v27Download = {
              filename: item.getFilename(),
              state,
              receivedBytes: item.getReceivedBytes(),
            };
          });
        });
      }, downloadOut);

      const downloadBtn = modal.getByRole('button', { name: 'Download', exact: true });
      await downloadBtn.click();
      await expect.poll(async () => app!.evaluate(() => (globalThis as Record<string, unknown>).__v27Download), { timeout: 10000 })
        .toEqual({ filename: 'Sample-Plan.pdf', state: 'completed', receivedBytes: pdfBytes.byteLength });
      await expect(modal.locator('.doc-file-notice')).toContainText('Downloaded "Sample-Plan.pdf"');

      await modal.getByRole('button', { name: 'Exit full screen', exact: true }).click();
      await expect(modal).toHaveCount(0);
      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });
});
