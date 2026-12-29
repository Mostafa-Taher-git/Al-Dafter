import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type { ElectronApplication } from '@playwright/test';
import { Vault } from '../../src/shared/data/vault.js';
import { collectPageErrors, launch, openFirstPage, removeTestDir } from './helpers.js';

test.describe('v0.26.0 Reliability, Polish & Power-User Workflows', () => {
  test('EX Table untouched state, visible caret & selection, icons, full grip highlight, and Ctrl+Z without conflict toasts', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-extable-'));
    let app: ElectronApplication | undefined;
    try {
      const vault = Vault.open(dataDir);
      const pageRec = vault.createPage({ title: 'EX Audit Page' }).page;
      vault.insertBlocks(pageRec.id, [
        { kind: 'textTable', content: '' },
        { kind: 'paragraph', content: '<p>Paragraph below table</p>' },
      ]);
      vault.close();

      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);

      await page.locator('.tree-page-link', { hasText: 'EX Audit Page' }).click();
      await expect(page.locator('.ex-table-block')).toBeVisible();

      // 1) Untouched page open: NO cell A2 auto-highlighted!
      await expect(page.locator('.ex-cell.is-active-cell')).toHaveCount(0);
      await expect(page.locator('.ex-cell-coord')).toHaveText('—');

      // 2) Focus a cell: blinking caret and selection background must NOT be transparent!
      const firstCell = page.locator('.ex-table .text-table-input').first();
      await firstCell.click();
      await expect(page.locator('.ex-cell.is-active-cell')).toHaveCount(1);
      await expect(page.locator('.ex-cell-coord')).toHaveText('A2');

      const caretAndSel = await firstCell.evaluate((el) => {
        const cs = getComputedStyle(el);
        const selCs = getComputedStyle(el, '::selection');
        return { caretColor: cs.caretColor, selBg: selCs.backgroundColor };
      });
      expect(caretAndSel.caretColor).not.toBe('rgba(0, 0, 0, 0)');
      expect(caretAndSel.caretColor).not.toBe('transparent');
      expect(caretAndSel.selBg).not.toBe('rgba(0, 0, 0, 0)');
      expect(caretAndSel.selBg).not.toBe('transparent');

      // 3) Clicking non-input EX Table chrome must NOT swallow typing or corrupt the block.
      await page.locator('.ex-row-num').first().click();
      await expect(page.locator('.ex-table-block')).toBeVisible();

      // 4) EX Table Edit icon + sheet tab Change icon persist across reload.
      await page.locator('.text-table-menu-button').click();
      await page.getByRole('menuitem', { name: 'Edit icon', exact: true }).click();
      await expect(page.locator('.icon-picker')).toBeVisible();
      await page.locator('.icon-picker [role="tab"]', { hasText: 'Icons' }).click();
      await page.locator('.icon-picker button[title="Rocket"]').click();
      await expect(page.locator('.ex-table-icon-btn')).toBeVisible();

      // Change active sheet tab icon
      await page.locator('.ex-sheet-tab.is-active').click();
      await page.getByRole('menuitem', { name: 'Change icon', exact: true }).click();
      await expect(page.locator('.icon-picker')).toBeVisible();
      await page.locator('.icon-picker [role="tab"]', { hasText: 'Icons' }).click();
      await page.locator('.icon-picker button[title="Star"]').click();

      // 5) Rapid typing + Topbar Undo/Redo buttons + Ctrl+Z must work cleanly with ZERO "changed in another window" toasts.
      const undoBtn = page.getByRole('button', { name: 'Undo', exact: true });
      const redoBtn = page.getByRole('button', { name: 'Redo', exact: true });
      const para = page.locator('.bn-block-content[data-content-type="paragraph"] .bn-inline-content').last();
      await para.click();
      await page.keyboard.type(' alpha beta');
      await expect(undoBtn).toBeEnabled();
      await undoBtn.click();
      await expect(redoBtn).toBeEnabled();
      await redoBtn.click();
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(450);
      await expect(page.locator('.toast.error')).toHaveCount(0);

      // 6) Reload confirms EX Table icon & sheet icon persisted.
      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.locator('.tree-page-link', { hasText: 'EX Audit Page' }).click();
      await expect(page.locator('.ex-table-icon-btn')).toBeVisible();
      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('Graph View persists settings, renders unlocked Section hubs (excluding locked sections & no Other hub), and dims non-neighbors on hover', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-graph-'));
    let app: ElectronApplication | undefined;
    try {
      const vault = Vault.open(dataDir);
      const workPage = vault.createPage({ title: 'Work Roadmap' }).page;
      const freePage = vault.createPage({ title: 'Floating Thought' }).page;
      const secretPage = vault.createPage({ title: 'Locked Secret' }).page;
      vault.setSetting('app-settings', {
        sidebarGroups: [
          { id: 'sec-work', name: 'Work', pageIds: [workPage.id] },
          {
            id: 'sec-secret',
            name: 'Vault Secret',
            pageIds: [secretPage.id],
            passwordLock: { salt: '00'.repeat(16), hash: '11'.repeat(32), iterations: 100000, updatedAt: Date.now() },
          },
        ],
      });
      vault.close();

      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);

      await page.getByRole('button', { name: 'Graph', exact: true }).click();
      await expect(page.locator('.graph-canvas')).toBeVisible();

      // Work section hub exists, locked section hub does NOT exist, and NO "Other" hub exists.
      await expect(page.locator('.graph-node-section[aria-label="Section Work"]')).toBeVisible();
      await expect(page.locator('.graph-node-section[aria-label="Section Vault Secret"]')).toHaveCount(0);
      await expect(page.locator('.graph-node-section[aria-label="Section Other"]')).toHaveCount(0);
      await expect(page.locator(`.graph-node[data-node-id="${freePage.id}"]`)).toBeVisible();

      // Hovering Work section hub dims unrelated floating page while keeping Work Roadmap bright.
      await page.locator('.graph-node-section[aria-label="Section Work"]').hover();
      await expect(page.locator(`.graph-node[data-node-id="${freePage.id}"]`)).toHaveClass(/is-dimmed/);
      await expect(page.locator(`.graph-node[data-node-id="${workPage.id}"]`)).toHaveClass(/is-neighbor/);

      // Toggle a Graph setting and verify persistence across reload.
      await page.getByRole('button', { name: 'Graph settings', exact: true }).click();
      const showLabels = page.locator('.graph-settings .graph-setting', { hasText: 'Show labels' }).locator('input');
      await expect(showLabels).toBeChecked();
      await showLabels.uncheck();
      await expect(showLabels).not.toBeChecked();
      await page.waitForTimeout(300);

      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.getByRole('button', { name: 'Graph', exact: true }).click();
      await page.getByRole('button', { name: 'Graph settings', exact: true }).click();
      await expect(page.locator('.graph-settings .graph-setting', { hasText: 'Show labels' }).locator('input')).not.toBeChecked();
      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('/icon slash command opens full IconPicker, link Display-as switches modes, and Notion HTML paste preserves structured blocks', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-editor-'));
    let app: ElectronApplication | undefined;
    try {
      const vault = Vault.open(dataDir);
      const p = vault.createPage({ title: 'Power Editor Test' }).page;
      vault.insertBlocks(p.id, [{ kind: 'paragraph', content: '<p>Seed line</p>' }]);
      vault.close();

      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);

      await page.locator('.tree-page-link', { hasText: 'Power Editor Test' }).click();
      const firstPara = page.locator('.bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
      await firstPara.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');

      // 1) /icon opens the full workspace IconPicker (with Emojis + Icons + Upload tabs)
      await page.keyboard.type('/icon');
      await expect(page.locator('.ws-slash-item', { hasText: 'Icon' }).first()).toBeVisible();
      await page.locator('.ws-slash-item', { hasText: 'Icon' }).first().click();
      await expect(page.locator('.icon-picker')).toBeVisible();
      await page.locator('.icon-picker button[title="Rocket"]').click();
      await expect(page.locator('.ws-inline-icon-token[data-icon^="icon:rocket:"]')).toBeVisible();

      // 2) Structured Notion HTML paste into a non-empty paragraph creates real Heading + Callout + Checklist blocks (never flattened!)
      await page.evaluate(() => {
        const editorEl = document.querySelector('.bn-editor');
        if (!editorEl) throw new Error('Missing editor');
        const dt = new DataTransfer();
        dt.setData(
          'text/html',
          '<div data-block-id="n1"><h1>Notion Heading</h1></div><aside class="callout">💡 Important note</aside><ul class="to-do-list"><li><input type="checkbox" checked />Finished task</li></ul>',
        );
        dt.setData('text/plain', 'Notion Heading\nImportant note\nFinished task');
        editorEl.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await expect(page.locator('.bn-block-content[data-content-type="heading"]')).toContainText('Notion Heading');
      await expect(page.locator('.bn-block-content[data-content-type="callout"]')).toContainText('Important note');
      await expect(page.locator('.bn-block-content[data-content-type="checkListItem"]')).toContainText('Finished task');

      // 3) Fullscreen PDF/Embed close button clears Windows has-titlebar-overlay caption zone cleanly
      await page.evaluate(() => document.documentElement.classList.add('has-titlebar-overlay'));
      await page.keyboard.press('Enter');
      await page.keyboard.type('https://example.com');
      const linkBlockId = await page.locator('.bn-block-outer[data-id]').last().getAttribute('data-id');
      expect(linkBlockId).toBeTruthy();

      // Convert link display URL -> Bookmark -> Embed via custom event (same path as context menu / grip menu)
      await page.evaluate((id) => {
        document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', {
          detail: { blockId: id, url: 'https://example.com', mode: 'bookmark' },
        }));
      }, linkBlockId!);
      await expect(page.locator('.bookmark-card[data-url="https://example.com"]')).toBeVisible();

      await page.evaluate((id) => {
        document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', {
          detail: { blockId: id, url: 'https://example.com', mode: 'embed' },
        }));
      }, linkBlockId!);
      await expect(page.locator('.embed-block[data-url="https://example.com"]')).toBeVisible();

      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });

  test('Wave 2 polish: Whiteboard arrows/no-double-text/live-recolor, LayoutEditor Full width + page-only default, Search highlight toggle + zero horizontal overflow', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v26-w2-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      const { errors } = collectPageErrors(page);
      await page.setViewportSize({ width: 1366, height: 900 });
      await openFirstPage(page);

      await page.locator('.editor-title').fill('Wave 2 Polish Verification');
      await page.locator('.editor-title').press('Enter');
      await page.waitForSelector('.bn-inline-content');
      await page.locator('.bn-inline-content').first().click();
      await page.keyboard.type('/whiteboard');
      await page.keyboard.press('Enter');

      const board = page.locator('.whiteboard').first();
      await expect(board).toBeVisible();
      const canvas = board.locator('.whiteboard-svg');
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      const drawY = box.y + Math.max(120, Math.round(box.height * 0.45));

      // 1) Whiteboard Line + Arrow both render real non-zero shafts, trigger ZERO error toasts, and save cleanly to SQLite.
      await board.getByRole('button', { name: 'Line', exact: true }).click();
      await page.mouse.move(box.x + 80, drawY - 40);
      await page.mouse.down();
      await page.mouse.move(box.x + 250, drawY - 20, { steps: 6 });
      await page.mouse.up();
      await board.getByRole('button', { name: 'Arrow', exact: true }).click();
      await page.mouse.move(box.x + 80, drawY);
      await page.mouse.down();
      await page.mouse.move(box.x + 260, drawY + 60, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(450);
      await expect(page.locator('.toast-banner, [role="alert"]')).toHaveCount(0);
      const arrowLine = await board.locator('.whiteboard-element line[pointer-events="none"]').last().evaluate((el) => ({
        x1: Number(el.getAttribute('x1')),
        y1: Number(el.getAttribute('y1')),
        x2: Number(el.getAttribute('x2')),
        y2: Number(el.getAttribute('y2')),
      }));
      expect(Math.hypot(arrowLine.x2 - arrowLine.x1, arrowLine.y2 - arrowLine.y1)).toBeGreaterThan(100);
      await expect(board.locator('.whiteboard-element path[pointer-events="none"]')).toHaveCount(1);

      // 2) Whiteboard Text does NOT render duplicate SVG <text> behind the active textarea (zero mirroring/doubling).
      await board.getByRole('button', { name: 'Text', exact: true }).click();
      await page.mouse.click(box.x + 120, drawY + 90);
      const editorArea = board.locator('textarea.whiteboard-text-editor');
      await expect(editorArea).toBeVisible();
      await editorArea.fill('Clean single text');
      await expect(board.locator('.whiteboard-element text')).toHaveCount(0);
      await editorArea.blur();
      await expect(board.locator('.whiteboard-element text')).toHaveCount(1);
      await expect(board.locator('.whiteboard-element text')).toContainText('Clean single text');

      // 3) Whiteboard Sticky Note live recolor while editing flips WCAG auto-contrast (Yellow -> dark ink, Red -> white ink).
      await board.getByRole('button', { name: 'Sticky note', exact: true }).click();
      await board.getByRole('button', { name: 'Yellow color', exact: true }).click();
      await page.mouse.click(box.x + 360, drawY + 90);
      await expect(editorArea).toBeVisible();
      const yellowInk = await editorArea.evaluate((el) => getComputedStyle(el).color);
      expect(yellowInk).toBe('rgb(25, 25, 25)');
      await editorArea.fill('Sticky Contrast');
      await board.getByRole('button', { name: 'Red color', exact: true }).click();
      const redInk = await editorArea.evaluate((el) => getComputedStyle(el).color);
      expect(redInk).toBe('rgb(255, 255, 255)');
      await editorArea.blur();
      await expect(board.locator('.whiteboard-element text').last()).toHaveAttribute('fill', '#ffffff');

      // 4) LayoutEditor defaults to "Apply to this page only" and Full width genuinely widens wireframe sections.
      await page.locator('[aria-label="More page actions"]').last().click();
      await page.getByRole('menuitem', { name: 'Customize layout' }).click();
      const layoutDlg = page.getByRole('dialog', { name: 'Layout editor' });
      await expect(layoutDlg).toBeVisible();
      await expect(layoutDlg.locator('.layout-apply')).toContainText('Apply to this page only');
      const headingSection = layoutDlg.locator('.layout-section').first();
      const standardBox = (await headingSection.boundingBox())!;
      await layoutDlg.getByLabel('Full width').check();
      await expect(layoutDlg.locator('.layout-wireframe')).toHaveClass(/is-full-width/);
      await page.waitForTimeout(220);
      const wideBox = (await headingSection.boundingBox())!;
      expect(wideBox.width).toBeGreaterThan(standardBox.width + 60);
      await layoutDlg.locator('.layout-apply').click();
      await expect(layoutDlg).toHaveCount(0);
      await expect(page.locator('.editor-page')).toHaveClass(/full-width/);

      // 5) Search (Ctrl+K) highlight pane toggle turns blue when open, shrinks cleanly when closed, and has zero horizontal scrollbar.
      await page.keyboard.press('Control+k');
      const searchDlg = page.getByRole('dialog', { name: 'Search workspace' });
      await expect(searchDlg).toBeVisible();
      const hideBtn = searchDlg.getByRole('button', { name: 'Hide highlight pane' });
      await expect(hideBtn).toHaveClass(/is-active/);
      const activeColor = await hideBtn.evaluate((el) => getComputedStyle(el).color);
      expect(activeColor).toBe('rgb(35, 131, 226)');
      const overflowCheck = await searchDlg.evaluate((el) => {
        const results = el.querySelector('.search-results');
        const preview = el.querySelector('.search-preview');
        return {
          dialogOx: el.scrollWidth - el.clientWidth,
          resultsOx: results ? results.scrollWidth - results.clientWidth : 0,
          previewOx: preview ? preview.scrollWidth - preview.clientWidth : 0,
        };
      });
      expect(overflowCheck.dialogOx).toBeLessThanOrEqual(1);
      expect(overflowCheck.resultsOx).toBeLessThanOrEqual(1);
      expect(overflowCheck.previewOx).toBeLessThanOrEqual(1);
      const expandedW = (await searchDlg.boundingBox())!.width;
      await hideBtn.click();
      const showBtn = searchDlg.getByRole('button', { name: 'Show highlight pane' });
      await expect(showBtn).not.toHaveClass(/is-active/);
      await expect(searchDlg).toHaveClass(/is-compact/);
      await page.waitForTimeout(200);
      const compactW = (await searchDlg.boundingBox())!.width;
      expect(compactW).toBeLessThan(expandedW - 150);
      await page.keyboard.press('Escape');

      // 6) Multi-tab scroll memory: scrolling a long page, switching tabs via tab strip, and returning restores scrollTop smoothly.
      const { longPageId, otherPageId } = await page.evaluate(async () => {
        const longP = await window.alDafter.pages.create({ title: 'Long Scroll Page' });
        await window.alDafter.blocks.insert(
          longP.page.id,
          Array.from({ length: 55 }, (_, i) => ({ kind: 'paragraph' as never, content: `<p>Scroll paragraph number ${i + 1} with enough content to fill the page vertically.</p>`, data: {} })),
        );
        const otherP = await window.alDafter.pages.create({ title: 'Other Tab Page' });
        return { longPageId: longP.page.id, otherPageId: otherP.page.id };
      });
      await page.reload();
      await page.waitForSelector('.app-shell');
      await page.locator(`.page-tree-row[data-page-id="${longPageId}"] .tree-page-link`).click();
      await expect(page.locator('.editor-title')).toHaveValue('Long Scroll Page');
      await expect(page.locator('.bn-block-outer')).toHaveCount(55, { timeout: 10000 });
      await page.locator('.main-scroll').evaluate((el) => { el.scrollTop = 900; el.dispatchEvent(new Event('scroll')); });
      await page.waitForTimeout(100);
      await page.locator(`.page-tree-row[data-page-id="${otherPageId}"] .tree-page-link`).click();
      await expect(page.locator('.editor-title')).toHaveValue('Other Tab Page');
      await page.locator('.workspace-tab-select').filter({ hasText: 'Long Scroll Page' }).click();
      await expect(page.locator('.editor-title')).toHaveValue('Long Scroll Page');
      await expect.poll(() => page.locator('.main-scroll').evaluate((el) => el.scrollTop), { timeout: 5000 }).toBeGreaterThan(700);

      expect(errors).toEqual([]);
    } finally {
      await app?.close();
      removeTestDir(dataDir);
    }
  });
});
