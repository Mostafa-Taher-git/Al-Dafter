import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { launch, openSettings, removeTestDir } from './helpers';

test('v0.28.0: marquee scroll selection, inline subpage drop into database, link text color, and EX Table sheet drag reorder', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v028-core-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.waitForSelector('.app-shell');

    // Seed three test pages: long marquee page, subpage + embedded DB page, and EX Table + Link color page.
    const seeded = await page.evaluate(async () => {
      const marqueePage = await window.alDafter.pages.create({ title: 'Marquee Long Page' });
      const blocks = Array.from({ length: 40 }, (_, i) => ({
        kind: 'paragraph' as const,
        content: `<p>Marquee line ${String(i + 1).padStart(2, '0')} — scroll retention verification</p>`,
      }));
      await window.alDafter.blocks.insert(marqueePage.page.id, blocks);

      const hostPage = await window.alDafter.pages.create({ title: 'Inline Drop Host' });
      const childPage = await window.alDafter.pages.create({
        title: 'Dropped Subpage Alpha',
        parentId: hostPage.page.id,
        icon: '🚀',
      });
      await window.alDafter.blocks.insert(hostPage.page.id, [
        { kind: 'page', content: '', data: { pageId: childPage.page.id } },
      ]);
      const db = await window.alDafter.databases.create({
        name: 'Drop Target Table',
        pageId: hostPage.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Todo', 'Done'] },
        ],
      });

      const richPage = await window.alDafter.pages.create({ title: 'Links & Sheets Page' });
      const exPayload = JSON.stringify({
        name: 'Consoles Table',
        activeSheetId: 'sh-ps',
        sheets: [
          {
            id: 'sh-ps',
            name: 'PS',
            columns: [
              { id: 'c-name', name: 'Name', type: 'text' },
              { id: 'c-num', name: 'Numbers', type: 'number' },
            ],
            rows: [
              { id: 'r1', cells: { 'c-name': 'ps 2', 'c-num': '2' } },
              { id: 'r2', cells: { 'c-name': 'ps 4', 'c-num': '1' } },
            ],
          },
          {
            id: 'sh-xbox',
            name: 'Xbox',
            columns: [
              { id: 'c-name', name: 'Name', type: 'text' },
              { id: 'c-num', name: 'Numbers', type: 'number' },
            ],
            rows: [
              { id: 'r3', cells: { 'c-name': 'Total PS', 'c-num': '=SUM(PS!B2:B3)' } },
            ],
          },
        ],
      });
      await window.alDafter.blocks.insert(richPage.page.id, [
        { kind: 'paragraph', content: '<p>Check <a href="https://example.org/course">Colored Course Link</a> now</p>' },
        { kind: 'textTable', content: '', data: { table: exPayload } },
      ]);

      return {
        marqueePageId: marqueePage.page.id,
        hostPageId: hostPage.page.id,
        childPageId: childPage.page.id,
        dbId: db.id,
        richPageId: richPage.page.id,
      };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // --- 1) Marquee selection scrolling down keeps top blocks selected ---
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.marqueePageId);
    await expect(page.locator('.editor-title')).toHaveValue('Marquee Long Page');
    await expect(page.locator('.bn-block-outer').first()).toBeVisible();

    const scroller = page.locator('.main-scroll');
    const scrollerBox = await scroller.boundingBox();
    const firstBlockBox = await page.locator('.bn-block-outer').first().boundingBox();
    expect(scrollerBox).toBeTruthy();
    expect(firstBlockBox).toBeTruthy();

    // Start marquee in the left empty gutter beside block 1, then drag down while scrolling the container.
    const startX = Math.max(scrollerBox!.x + 10, firstBlockBox!.x - 24);
    const startY = firstBlockBox!.y + 6;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(firstBlockBox!.x + 180, scrollerBox!.y + scrollerBox!.height - 16, { steps: 10 });
    // Scroll container further down while holding pointer down — top blocks MUST remain selected.
    await scroller.evaluate((el) => { el.scrollTop = 650; });
    await page.mouse.move(firstBlockBox!.x + 220, scrollerBox!.y + scrollerBox!.height - 60, { steps: 6 });
    await page.mouse.up();

    const selectedInfo = await page.evaluate(() => {
      const blocks = Array.from(document.querySelectorAll<HTMLElement>('.bn-block-outer[data-id]'));
      const raw = document.querySelector<HTMLElement>('.blocknote-workspace')?.getAttribute('data-marquee-ids') ?? '';
      const selectedSet = new Set(raw ? raw.split(',') : []);
      const firstBlockId = blocks[0]?.getAttribute('data-id') ?? '';
      const firstSelected = Boolean(firstBlockId && selectedSet.has(firstBlockId));
      const totalSelected = selectedSet.size;
      return {
        firstSelected,
        totalSelected,
        totalBlocks: blocks.length,
        firstBlockText: blocks[0]?.textContent?.trim() ?? '',
        firstBlockId,
        scrollTop: document.querySelector('.main-scroll')?.scrollTop ?? 0,
      };
    });
    expect(selectedInfo.scrollTop).toBeGreaterThan(200);
    expect(selectedInfo, JSON.stringify(selectedInfo)).toMatchObject({ firstSelected: true });
    expect(selectedInfo.totalSelected).toBeGreaterThanOrEqual(15);

    // Pressing Delete removes ALL marquee-selected blocks (including line 01 scrolled above the viewport!).
    await page.keyboard.press('Delete');
    await expect(page.locator('.bn-block-outer')).not.toContainText(['Marquee line 01']);

    // --- 2) Dragging an inline subpage directly into an embedded Database Table works cleanly ---
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.hostPageId);
    await expect(page.locator('.editor-title')).toHaveValue('Inline Drop Host');
    const inlineCard = page.locator('.inline-page-block').filter({ hasText: 'Dropped Subpage Alpha' }).first();
    await expect(inlineCard).toBeVisible();
    const dbZone = page.locator('.database-view').first();
    await expect(dbZone).toBeVisible();

    await inlineCard.dragTo(dbZone);

    // Inline block disappears immediately and appears as a real row in the embedded table.
    await expect(page.locator('.inline-page-block').filter({ hasText: 'Dropped Subpage Alpha' })).toHaveCount(0, { timeout: 10000 });
    await expect(dbZone.locator('input[value="Dropped Subpage Alpha"]')).toBeVisible({ timeout: 10000 });

    // Survives reload with zero regressions.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.hostPageId);
    await expect(page.locator('.database-view input[value="Dropped Subpage Alpha"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.inline-page-block').filter({ hasText: 'Dropped Subpage Alpha' })).toHaveCount(0);

    // --- 3) Link text color change updates computed color (rest + hover), persists reload, and resets to Auto cleanly ---
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.richPageId);
    await expect(page.locator('.editor-title')).toHaveValue('Links & Sheets Page');
    const linkEl = page.locator('.bn-editor a[href="https://example.org/course"]').first();
    await expect(linkEl).toBeVisible();
    // Park pointer away from the link so step 2's dragTo cursor never leaves linkEl in :hover state.
    await page.mouse.move(4, 4);
    const beforeColor = await linkEl.evaluate((el) => getComputedStyle(el).color);

    const selectLinkText = async (): Promise<void> => {
      await linkEl.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        document.dispatchEvent(new Event('selectionchange'));
      });
    };

    const readLinkColor = (): Promise<string> => page.evaluate(() => {
      const a = document.querySelector<HTMLElement>('.bn-editor a[href="https://example.org/course"]');
      if (!a) return '';
      const span = a.querySelector<HTMLElement>('[data-style-type="textColor"]');
      return getComputedStyle(span ?? a).color;
    });

    await selectLinkText();
    const colorTrigger = page.locator('.bn-formatting-toolbar [aria-label*="Color"], .bn-formatting-toolbar [data-test="colors"]').first();
    await expect(colorTrigger).toBeVisible({ timeout: 5000 });
    await colorTrigger.click();
    await page.getByRole('menuitem', { name: /Red/i }).first().click();

    const afterRedColor = await readLinkColor();
    expect(afterRedColor).not.toBe(beforeColor);

    // Inline Red on link persists across reload.
    await page.evaluate(() => { document.dispatchEvent(new Event('al-dafter:flush-blocks')); });
    await page.waitForTimeout(350);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.richPageId);
    await expect(linkEl).toBeVisible();
    expect(await readLinkColor()).toBe(afterRedColor);

    // Resetting inline link color back to Auto restores the original link color and persists across reload!
    await selectLinkText();
    await expect(colorTrigger).toBeVisible({ timeout: 5000 });
    await colorTrigger.click();
    await page.getByRole('menuitem', { name: /Auto/i }).first().click();
    await page.mouse.move(4, 4);
    await expect.poll(readLinkColor).toBe(beforeColor);
    await page.evaluate(() => { document.dispatchEvent(new Event('al-dafter:flush-blocks')); });
    await page.waitForTimeout(350);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.richPageId);
    await expect(linkEl).toBeVisible();
    await page.mouse.move(4, 4);
    expect(await readLinkColor()).toBe(beforeColor);

    // --- 4) EX Table sheet tab drag-and-drop reorder persists and preserves cross-sheet formulas ---
    const psTab = page.locator('.ex-sheet-tab[data-sheet-id="sh-ps"]');
    const xboxTab = page.locator('.ex-sheet-tab[data-sheet-id="sh-xbox"]');
    await expect(psTab).toBeVisible();
    await expect(xboxTab).toBeVisible();

    const getSheetOrder = () => page.locator('.ex-sheet-tab').evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ''));
    expect(await getSheetOrder()).toEqual(['PS', 'Xbox']);

    // Drag Xbox before PS (drop on left quarter of PS tab).
    const psBox = await psTab.boundingBox();
    expect(psBox).toBeTruthy();
    await xboxTab.dragTo(psTab, { targetPosition: { x: 4, y: Math.round(psBox!.height / 2) } });
    await expect.poll(getSheetOrder).toEqual(['Xbox', 'PS']);

    // Cross-sheet formula on Xbox (=SUM(PS!B2:B3)) must still compute 3!
    await xboxTab.click();
    await expect(page.locator('.ex-table input[value="3"]').first()).toBeVisible();

    // Order persists across reload.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.richPageId);
    await expect.poll(getSheetOrder).toEqual(['Xbox', 'PS']);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('v0.28.0: trash previous-tab & landing-page fallback, Settings page tree picker, dropdown outside-click dismiss, MCP toggle, and Album/Tray polish', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v028-nav-settings-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.waitForSelector('.app-shell');

    // Seed parent + nested child + two regular pages + a cover album entry.
    const seeded = await page.evaluate(async () => {
      const parent = await window.alDafter.pages.create({ title: 'Parent Folder', icon: '📁' });
      const nested = await window.alDafter.pages.create({ title: 'Nested Spec Note', parentId: parent.page.id, icon: '📝' });
      const pageA = await window.alDafter.pages.create({ title: 'Tab Alpha' });
      const pageB = await window.alDafter.pages.create({ title: 'Tab Beta To Trash' });
      const pageUnused = await window.alDafter.pages.create({ title: 'Unopened Distraction Page' });
      return { parentId: parent.page.id, nestedId: nested.page.id, pageAId: pageA.page.id, pageBId: pageB.page.id, pageUnusedId: pageUnused.page.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // --- 1) Trash active page returns to immediately previous open tab, then Landing Page (Home) when no tabs left ---
    await page.locator(`.page-tree-row[data-page-id="${seeded.pageAId}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Tab Alpha');
    await page.locator(`.page-tree-row[data-page-id="${seeded.pageBId}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Tab Beta To Trash');
    // Tabs are now [Home, Tab Alpha, Tab Beta To Trash].
    await expect(page.locator('.workspace-tab')).toHaveCount(3);
    // Close Home tab so only [Tab Alpha, Tab Beta To Trash] remain open.
    await page.getByRole('button', { name: 'Close Home tab', exact: true }).click();
    await expect(page.locator('.workspace-tab')).toHaveCount(2);

    // Move Tab Beta to Trash via page menu -> MUST land on previous open tab ("Tab Alpha"), NOT "Unopened Distraction Page"!
    await page.locator('.topbar-page-row').getByRole('button', { name: 'Page actions' }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(page.locator('.editor-title')).toHaveValue('Tab Alpha', { timeout: 8000 });

    // Now trash the ONLY remaining open tab ("Tab Alpha") -> MUST land on Home (the configured Landing Page), never an arbitrary page!
    await page.locator('.topbar-page-row').getByRole('button', { name: 'Page actions' }).click();
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await expect(page.locator('.home-view')).toBeVisible({ timeout: 8000 });

    // Open Trash via sidebar Quick actions -> click Back -> MUST return to Home (Landing Page), NOT an arbitrary page!
    await page.getByRole('button', { name: 'Quick actions', exact: true }).click();
    await page.getByRole('menuitem', { name: /Trash/ }).click();
    await expect(page.locator('.list-view')).toBeVisible();
    await page.locator('.list-view').getByRole('button', { name: 'Back' }).click();
    await expect(page.locator('.home-view')).toBeVisible({ timeout: 8000 });

    // --- 2) Cover Picker Album tab has ZERO remove X button ---
    const samplePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nKsAAAAASUVORK5CYII=', 'base64');
    await page.locator(`.page-tree-row[data-page-id="${seeded.parentId}"] .tree-page-link`).click();
    await expect(page.locator('.editor-title')).toHaveValue('Parent Folder');
    await page.locator('.editor-header').hover();
    await page.getByRole('button', { name: 'Add cover', exact: true }).click();
    const coverPop = page.getByRole('dialog', { name: 'Page cover' });
    await expect(coverPop).toBeVisible();
    await coverPop.getByRole('tab', { name: 'Upload', exact: true }).click();
    await page.getByLabel('Upload cover image').setInputFiles({ name: 'album-test.png', mimeType: 'image/png', buffer: samplePng });
    await expect(page.locator('.page-cover-image')).toBeVisible();
    await page.locator('.page-cover').hover();
    await page.locator('.cover-actions button').filter({ hasText: 'Change' }).click();
    await coverPop.getByRole('tab', { name: 'Album', exact: true }).click();
    await expect(coverPop.locator('.cover-album-item')).toHaveCount(1);
    await expect(coverPop.locator('.cover-album-remove')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // --- 3) Settings: Minimize to tray spacing, hierarchical collapsible Page Picker, outside-click dismiss, and MCP toggle ---
    await openSettings(page);
    await page.getByRole('button', { name: 'General', exact: true }).click();

    // Check Minimize to tray button sits cleanly below the "Launch on system startup" row without overlapping its border.
    const trayBtn = page.getByRole('button', { name: 'Minimize to tray', exact: true });
    await expect(trayBtn).toBeVisible();
    const trayMetrics = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Minimize to tray');
      const prevRow = btn?.parentElement?.previousElementSibling;
      if (!btn || !prevRow) return null;
      const bRect = btn.getBoundingClientRect();
      const rRect = prevRow.getBoundingClientRect();
      return { gap: Math.round(bRect.top - rRect.bottom) };
    });
    expect(trayMetrics?.gap).toBeGreaterThanOrEqual(8);

    // Test Landing Page hierarchical collapsible tree picker + outside-click dismiss without closing Settings!
    const landingTrigger = page.locator('#landing-page');
    await landingTrigger.click();
    const picker = page.locator('.ws-page-picker-popover');
    await expect(picker).toBeVisible();
    // Collapsed by default: "Parent Folder" visible, "Nested Spec Note" hidden until caret expanded!
    await expect(picker.getByRole('menuitem', { name: 'Parent Folder' })).toBeVisible();
    await expect(picker.getByRole('menuitem', { name: 'Nested Spec Note' })).toHaveCount(0);

    // Click empty space inside Settings (outside the picker) -> picker closes, Settings stays OPEN!
    await page.locator('.settings-content-header h2').click({ force: true });
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.settings-modal')).toBeVisible();

    // Re-open, expand Parent Folder caret -> Nested Spec Note appears; press Escape -> closes ONLY picker!
    await landingTrigger.click();
    await expect(picker).toBeVisible();
    await picker.getByRole('button', { name: 'Expand Parent Folder' }).click();
    await expect(picker.getByRole('menuitem', { name: 'Nested Spec Note' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.settings-modal')).toBeVisible();

    // Test WorkspaceSelect inside Settings -> Home dismisses cleanly on outside click WITHOUT closing Settings!
    await page.getByRole('button', { name: 'Home', exact: true }).click();
    const recentStyleSelect = page.getByRole('combobox', { name: 'Recently visited display style' });
    await recentStyleSelect.click();
    await expect(page.locator('.ws-select-menu')).toBeVisible();
    // Click empty space inside Settings content area -> select menu closes, Settings stays open!
    const headerBox = await page.locator('.settings-content-header').boundingBox();
    expect(headerBox).toBeTruthy();
    await page.mouse.click(headerBox!.x + 12, headerBox!.y + 12);
    await expect(page.locator('.ws-select-menu')).toHaveCount(0);
    await expect(page.locator('.settings-modal')).toBeVisible();

    // Test Settings -> AL-Dafter MCP: Allow local MCP access toggle exists, persists, and zero Supported clients grid!
    await page.getByRole('button', { name: 'AL-Dafter MCP', exact: true }).click();
    await expect(page.locator('.mcp-client-grid')).toHaveCount(0);
    await expect(page.locator('.settings-modal')).not.toContainText('Supported clients');
    const mcpToggle = page.getByRole('switch', { name: 'Allow local MCP access' });
    await expect(mcpToggle).toBeVisible();
    await expect(mcpToggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.protocol-badge')).toContainText('Active');
    await mcpToggle.click();
    await expect(mcpToggle).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('.protocol-badge')).toContainText('Paused');
    const persistedMcp = await page.evaluate(async () => {
      const s = await window.alDafter.settings.get<Record<string, unknown>>('app-settings', {});
      return s.mcpEnabled;
    });
    expect(persistedMcp).toBe(false);
    // Turn back on cleanly.
    await mcpToggle.click();
    await expect(mcpToggle).toHaveAttribute('aria-checked', 'true');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
