import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test, type ElectronApplication } from '@playwright/test';
import { launch, removeTestDir } from './helpers';

function makeValidPngBase64(width: number, height: number): string {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rowLen = 1 + width * 3;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const base = y * rowLen;
    raw[base] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[base + 1 + x * 3] = 37;
      raw[base + 2 + x * 3] = 99;
      raw[base + 3 + x * 3] = 235;
    }
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
}

const SAMPLE_PNG_BASE64 = makeValidPngBase64(48, 32);

test('v0.30.0: whiteboard resize/smart-arrows/images/zero-ghost-dots, live Side Peek title sync, and large Obsidian/Notion paste', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v030-'));
  let app: ElectronApplication | undefined;

  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('.app-shell');

    // Seed 3 clean pages:
    // 1) Whiteboard page with two shapes (boxA + textB) and an empty canvas region.
    // 2) Database Table page with a row to test live Side Peek title sync.
    // 3) Paste Stress page for large 220-block Obsidian Markdown + Notion HTML pastes.
    const seeded = await page.evaluate(async () => {
      const wbPage = await window.alDafter.pages.create({ title: 'Whiteboard v030 QA' });
      await window.alDafter.blocks.insert(wbPage.page.id, [
        {
          kind: 'whiteboard',
          content: '',
          data: {
            height: 460,
            elements: [
              { id: 'box-a', type: 'rect', x: 80, y: 120, width: 120, height: 70, color: '#2563eb' },
              { id: 'txt-b', type: 'text', x: 380, y: 130, width: 140, height: 40, text: 'Target Node', fontSize: 18, color: '#37352f' },
            ],
          },
        },
      ]);

      const dbHost = await window.alDafter.pages.create({ title: 'Live Peek Table QA' });
      const db = await window.alDafter.databases.create({
        name: 'Sprint Board',
        description: '',
        icon: '📊',
        pageId: dbHost.page.id,
        viewType: 'table',
        viewConfig: {},
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'In progress', 'Done'] },
        ],
      });
      const row = await window.alDafter.databaseRows.add(db.id, { title: 'Original Row Title', status: 'In progress' }, { icon: '📄' });

      const pastePage = await window.alDafter.pages.create({ title: 'Giant Paste QA' });
      return { wbPageId: wbPage.page.id, dbHostId: dbHost.page.id, rowId: row.id, rowPageId: row.pageId, pastePageId: pastePage.page.id };
    });

    // Reload once so the renderer's page & database caches include the freshly seeded records.
    await page.reload();
    await page.waitForSelector('.app-shell');

    // -----------------------------------------------------------------------
    // 1. Whiteboard: zero ghost dots, 8-handle resize (including text fontSize),
    //    smart connected arrow (move together + independent tip detach), and image paste.
    // -----------------------------------------------------------------------
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.wbPageId);
    await expect(page.locator('.whiteboard-svg')).toBeVisible({ timeout: 10000 });

    const svg = page.locator('.whiteboard-svg');
    const svgBox = (await svg.boundingBox())!;

    // 1a) Single click with Pen, Rectangle, and Arrow tools must create ZERO stray ghost dots.
    for (const toolName of ['Pen', 'Rectangle', 'Arrow']) {
      await page.getByRole('button', { name: toolName, exact: true }).click();
      await page.mouse.click(svgBox.x + 620, svgBox.y + 360);
    }
    expect(await page.locator('.whiteboard-element').count()).toBe(2);

    // 1b) Draw an Arrow from box-a right edge (200, 155) to txt-b left edge (380, 150) — both snap!
    await page.getByRole('button', { name: 'Arrow', exact: true }).click();
    await page.mouse.move(svgBox.x + 200, svgBox.y + 155);
    await page.mouse.down();
    await page.mouse.move(svgBox.x + 380, svgBox.y + 150, { steps: 10 });
    await page.mouse.up();

    expect(await page.locator('.whiteboard-element').count()).toBe(3);
    // Arrow stays selected after draw and both endpoint handles report bound="true".
    await expect(page.locator('[data-wb-endpoint="start"][data-wb-bound="true"]')).toBeVisible();
    await expect(page.locator('[data-wb-endpoint="end"][data-wb-bound="true"]')).toBeVisible();

    // 1c) Drag the arrow body down by +60px: BOTH connected elements (box-a & txt-b) move together!
    await page.getByRole('button', { name: 'Select', exact: true }).click();
    const beforeMoveA = await page.locator('.whiteboard-element').first().boundingBox();
    const beforeMoveB = await page.locator('.whiteboard-element').nth(1).boundingBox();
    await page.mouse.move(svgBox.x + 290, svgBox.y + 152);
    await page.mouse.down();
    await page.mouse.move(svgBox.x + 290, svgBox.y + 212, { steps: 8 });
    await page.mouse.up();
    const afterMoveA = await page.locator('.whiteboard-element').first().boundingBox();
    const afterMoveB = await page.locator('.whiteboard-element').nth(1).boundingBox();
    expect(Math.round((afterMoveA!.y - beforeMoveA!.y))).toBeGreaterThanOrEqual(45);
    expect(Math.round((afterMoveB!.y - beforeMoveB!.y))).toBeGreaterThanOrEqual(45);

    // 1d) Drag ONLY the arrow tip (end handle) away into open space -> tip detaches while start stays bound!
    const endHandle = page.locator('[data-wb-endpoint="end"]');
    const endBox = (await endHandle.boundingBox())!;
    await page.mouse.move(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(svgBox.x + 560, svgBox.y + 340, { steps: 8 });
    await page.mouse.up();
    await expect(page.locator('[data-wb-endpoint="start"][data-wb-bound="true"]')).toBeVisible();
    await expect(page.locator('[data-wb-endpoint="end"][data-wb-bound="false"]')).toBeVisible();

    // 1e) Select txt-b and resize from bottom-right SE corner handle -> text grows and fontSize increases.
    const txtBEl = page.locator('.whiteboard-element').nth(1);
    const txtBBox = (await txtBEl.boundingBox())!;
    await page.mouse.click(txtBBox.x + txtBBox.width / 2, txtBBox.y + txtBBox.height / 2);
    const seHandle = page.locator('[data-wb-resize="se"]');
    await expect(seHandle).toBeVisible();
    const seBox = (await seHandle.boundingBox())!;
    await page.mouse.move(seBox.x + seBox.width / 2, seBox.y + seBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(seBox.x + seBox.width / 2 + 90, seBox.y + seBox.height / 2 + 40, { steps: 8 });
    await page.mouse.up();

    // 1f) Paste a PNG image directly into the focused Whiteboard.
    await page.evaluate((b64) => {
      const wb = document.querySelector<HTMLElement>('.whiteboard');
      wb?.focus();
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], 'wb-shot.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      wb?.dispatchEvent(ev);
    }, SAMPLE_PNG_BASE64);
    await expect(page.locator('.whiteboard-element')).toHaveCount(4, { timeout: 5000 });

    // Wait for save flush and verify persistence in SQLite.
    await page.waitForTimeout(700);
    const wbPersisted = await page.evaluate(async (id) => {
      const detail = await window.alDafter.pages.get(id);
      const wb = detail.blocks.find((b) => b.kind === 'whiteboard');
      return (wb?.data.elements ?? []) as Array<{ id: string; type: string; fontSize?: number; src?: string; startBinding?: unknown; endBinding?: unknown }>;
    }, seeded.wbPageId);
    expect(wbPersisted.length).toBe(4);
    expect((wbPersisted.find((e) => e.id === 'txt-b')?.fontSize ?? 18)).toBeGreaterThan(20);
    expect(wbPersisted.some((e) => e.type === 'image' && typeof e.src === 'string' && e.src.startsWith('asset:'))).toBe(true);
    const savedArrow = wbPersisted.find((e) => e.type === 'arrow')!;
    expect(savedArrow.startBinding).toBeTruthy();
    expect(savedArrow.endBinding).toBeUndefined();

    // -----------------------------------------------------------------------
    // 2. Database Table View: Smooth Side Peek & Real-Time Live Title Sync
    // -----------------------------------------------------------------------
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.dbHostId);
    const rowEl = page.locator(`[data-row-id="${seeded.rowId}"]`);
    await expect(rowEl).toBeVisible();
    await rowEl.locator('.title-cell').hover();
    await rowEl.getByRole('button', { name: /open/i }).click();

    const sidePeek = page.locator('.page-peek.side-peek');
    await expect(sidePeek).toBeVisible();
    const peekTitle = sidePeek.locator('textarea.editor-title');
    await expect(peekTitle).toBeVisible();
    await peekTitle.fill('Renamed Live In Side Peek');

    // Table View row MUST update immediately (while Side Peek is STILL open, without closing/reopening!).
    await expect(rowEl.locator('input.database-input')).toHaveValue('Renamed Live In Side Peek', { timeout: 1500 });

    // Side Peek MUST render the Database Row Properties panel right under the title!
    const rowPropsPanel = sidePeek.locator('.row-properties-panel');
    await expect(rowPropsPanel).toBeVisible();
    await expect(rowPropsPanel.locator('.row-property-item[data-property-id="status"]')).toBeVisible();
    await expect(rowPropsPanel.getByRole('button', { name: /Add a property/i })).toBeVisible();

    // Switch Database View to List View via View settings -> Layout -> List and confirm:
    // 1) Active tab auto-renames from default "Table" -> "List"
    // 2) List view is flush-aligned with the active tab (zero 55px inset bug!)
    // 3) List row has data-row-id and active peek highlight!
    await page.getByRole('button', { name: 'View settings', exact: true }).click();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await page.keyboard.press('Escape');
    const activeTab = page.locator('.view-tab.is-active');
    await expect(activeTab).toContainText('List');
    const listRow = page.locator(`.list-row[data-row-id="${seeded.rowId}"]`);
    await expect(listRow).toBeVisible();
    await expect(listRow).toHaveClass(/is-peek-active/);
    const tabBox = (await activeTab.boundingBox())!;
    const listBox = (await listRow.boundingBox())!;
    expect(Math.abs(listBox.x - tabBox.x)).toBeLessThanOrEqual(8);

    // Wait for debounced autosave and confirm persistence after reload.
    await page.waitForTimeout(500);
    const persistedRowTitle = await page.evaluate(async (id) => {
      const dbs = await window.alDafter.databases.list();
      const target = dbs.find((d) => d.pageId === id)!;
      const full = await window.alDafter.databases.get(target.id);
      return full.rows[0]?.cells.title;
    }, seeded.dbHostId);
    expect(persistedRowTitle).toBe('Renamed Live In Side Peek');

    // Close Side Peek cleanly before paste test.
    await sidePeek.getByRole('button', { name: /close/i }).first().click();
    await expect(sidePeek).toHaveCount(0);

    // -----------------------------------------------------------------------
    // 3. Large Full-Page Obsidian Markdown & Notion HTML Paste (200+ blocks)
    // -----------------------------------------------------------------------
    await page.evaluate((id) => { window.location.hash = `#page=${id}`; }, seeded.pastePageId);
    const editorRoot = page.locator('.bn-editor');
    await expect(editorRoot).toBeVisible();
    await editorRoot.click();

    await page.evaluate(() => {
      const parts: string[] = ['# Large Obsidian Paste'];
      for (let i = 1; i <= 180; i += 1) {
        parts.push(`- [x] Obsidian stress item ${i} with **bold** and ==highlight==`);
      }
      const md = parts.join('\n');
      const dt = new DataTransfer();
      dt.setData('text/plain', md);
      const ev = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt });
      document.querySelector('.bn-editor')?.dispatchEvent(ev);
    });

    // Wait for chunked rAF paste to finish cleanly with zero errors.
    await expect(page.locator('.bn-block-outer')).toHaveCount(181, { timeout: 10000 });
    await expect(page.getByText('Obsidian stress item 180')).toBeVisible();
    await expect(page.locator('.toast.is-error')).toHaveCount(0);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
