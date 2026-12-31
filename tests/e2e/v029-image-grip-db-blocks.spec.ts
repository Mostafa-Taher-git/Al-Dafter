import { mkdtempSync, readFileSync, unlinkSync } from 'node:fs';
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const rowLen = 1 + width * 3;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    const base = y * rowLen;
    raw[base] = 0;
    for (let x = 0; x < width; x += 1) {
      raw[base + 1 + x * 3] = 35;
      raw[base + 2 + x * 3] = 131;
      raw[base + 3 + x * 3] = 226;
    }
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}

const SAMPLE_PNG_BASE64 = makeValidPngBase64(40, 24);

test('v0.29.0: image copy/download/toolbar/8-direction resize, grip-handle subpage drop into DB, and DB host block preservation', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v029-'));
  let app: ElectronApplication | undefined;
  const downloadedPaths: string[] = [];

  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForSelector('.app-shell');

    // Seed:
    // 1) Image test page with a real stored asset:<sha256> PNG image.
    // 2) Grip-drag host page with an inline subpage + embedded Database Table.
    // 3) Pre-existing notes page where we will create a Database via slash menu (/table view).
    const seeded = await page.evaluate(async (pngB64) => {
      const bin = atob(pngB64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const id = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
      await window.alDafter.assets.putChunk({ id, mime: 'image/png', size: bytes.byteLength, index: 0, chunk: bytes });
      const assetRef = `asset:${id}`;

      const imagePage = await window.alDafter.pages.create({ title: 'Image Overhaul QA' });
      await window.alDafter.blocks.insert(imagePage.page.id, [
        { kind: 'paragraph', content: '<p>Text above image should stay unobstructed</p>' },
        { kind: 'image', content: '', data: { url: assetRef, name: 'sample-shot.png', width: 320 } },
      ]);

      const gripHost = await window.alDafter.pages.create({ title: 'Grip Drop Host' });
      const gripChild = await window.alDafter.pages.create({
        title: 'Grip Dragged Subpage',
        parentId: gripHost.page.id,
        icon: '🧩',
      });
      await window.alDafter.blocks.insert(gripHost.page.id, [
        { kind: 'page', content: '', data: { pageId: gripChild.page.id } },
      ]);
      const gripDb = await window.alDafter.databases.create({
        name: 'Grip Drop Table',
        pageId: gripHost.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'status', name: 'Status', type: 'status', options: ['Not started', 'Done'] },
        ],
      });

      const dbPreservePage = await window.alDafter.pages.create({ title: 'DB Block Preservation' });
      await window.alDafter.blocks.insert(dbPreservePage.page.id, [
        { kind: 'paragraph', content: '<p>First user block above database</p>' },
        { kind: 'paragraph', content: '<p>Second user block above database</p>' },
        { kind: 'paragraph', content: '<p></p>' },
      ]);

      return {
        imagePageId: imagePage.page.id,
        gripHostId: gripHost.page.id,
        gripChildId: gripChild.page.id,
        gripDbId: gripDb.id,
        dbPreservePageId: dbPreservePage.page.id,
      };
    }, SAMPLE_PNG_BASE64);

    await page.reload();
    await page.waitForSelector('.app-shell');

    // ─── 1. Image Block: Toolbar, Copy (inside + OS clipboard), Download, Context Menu, 8-Direction Resize ───
    await page.locator('.tree-page-link', { hasText: 'Image Overhaul QA' }).click();
    const frame = page.locator('.image-block-frame').first();
    await expect(frame).toBeVisible();
    await expect(frame.locator('img')).toBeVisible();

    // Verify stored pixel width 320px was NOT clamped to 100px!
    const initialBox = await frame.boundingBox();
    expect(initialBox).not.toBeNull();
    expect(Math.round(initialBox!.width)).toBeGreaterThanOrEqual(300);
    expect(Math.round(initialBox!.width)).toBeLessThanOrEqual(340);

    // Hovering an unselected image must NOT show the selection toolbar (select-only, like text).
    await frame.hover();
    await expect(page.getByRole('toolbar', { name: 'Image actions' })).toHaveCount(0);

    // Click image to select it -> reveals the clean floating selection toolbar above the image!
    await frame.click();
    const toolbar = page.getByRole('toolbar', { name: 'Image actions' });
    await expect(toolbar).toBeVisible();
    // Verify the toolbar stays cleanly above the image and clamped inside the editor pane (never clipping into sidebar).
    const toolbarPos = await page.evaluate(() => {
      const tb = document.querySelector('[role="toolbar"][aria-label="Image actions"]')?.getBoundingClientRect();
      const fr = document.querySelector('.image-block-frame')?.getBoundingClientRect();
      const main = document.querySelector('.main-pane')?.getBoundingClientRect();
      if (!tb || !fr || !main) return null;
      return { tbLeft: tb.left, tbRight: tb.right, tbBottom: tb.bottom, frTop: fr.top, mainLeft: main.left, mainRight: main.right };
    });
    expect(toolbarPos).not.toBeNull();
    expect(toolbarPos!.tbLeft).toBeGreaterThanOrEqual(toolbarPos!.mainLeft);
    expect(toolbarPos!.tbRight).toBeLessThanOrEqual(toolbarPos!.mainRight);
    expect(toolbarPos!.tbBottom).toBeLessThanOrEqual(toolbarPos!.frTop);
    await expect(toolbar.getByRole('button', { name: 'Copy image' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Download image' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Full screen' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Align image' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Edit caption' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Replace image' })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Delete image' })).toBeVisible();
    // Ensure BlockNote's redundant formatting toolbar did NOT pop up over the text above.
    await expect(page.locator('.bn-formatting-toolbar')).toHaveCount(0);

    // Verify all 8 resize handles (4 corners + 4 edges) exist.
    for (const dir of ['nw', 'ne', 'sw', 'se', 'w', 'e', 'n', 's']) {
      await expect(frame.locator(`.image-resize-handle.is-${dir}`)).toBeAttached();
    }

    // Copy image via toolbar button and verify real PNG written to OS clipboard!
    await toolbar.getByRole('button', { name: 'Copy image' }).click();
    await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'Image copied' }).first()).toBeVisible({ timeout: 8000 });
    const clipboardHasPng = await app.evaluate(async ({ clipboard }) => {
      const legacy = clipboard as unknown as { readImage?: () => { isEmpty: () => boolean; getSize: () => { width: number; height: number } } };
      if (typeof legacy.readImage === 'function') {
        const img = legacy.readImage();
        return !img.isEmpty() && img.getSize().width === 40 && img.getSize().height === 24;
      }
      const items = await clipboard.read();
      return items.some((item) => item.types.includes('image/png'));
    });
    expect(clipboardHasPng).toBe(true);

    // Right-click image → context menu shows enabled Copy image & Download image!
    await frame.locator('img').click({ button: 'right' });
    const ctxMenu = page.locator('.editor-context-menu');
    await expect(ctxMenu).toBeVisible();
    await expect(ctxMenu.getByRole('menuitem', { name: 'Copy image' })).toBeEnabled();
    await expect(ctxMenu.getByRole('menuitem', { name: 'Download image' })).toBeEnabled();

    // Download image via context menu and verify Electron will-download lands real PNG bytes!
    await app.evaluate(({ session }) => {
      const state: { filename?: string; savePath?: string; state?: string; received?: number } = {};
      (globalThis as unknown as { __v029LastDownload?: typeof state }).__v029LastDownload = state;
      session.defaultSession.once('will-download', (_event, item) => {
        state.filename = item.getFilename();
        item.once('done', (_doneEvent, doneState) => {
          state.state = doneState;
          state.savePath = item.getSavePath();
          state.received = item.getReceivedBytes();
        });
      });
    });
    await ctxMenu.getByRole('menuitem', { name: 'Download image' }).click();
    await expect(page.locator('.toast, [role="status"]').filter({ hasText: 'Downloaded' }).first()).toBeVisible({ timeout: 8000 });

    const dlInfo = await expect.poll(async () => app!.evaluate(() => {
      const s = (globalThis as unknown as { __v029LastDownload?: { filename?: string; savePath?: string; state?: string; received?: number } }).__v029LastDownload;
      return s?.state ? s : null;
    }), { timeout: 10000 }).not.toBeNull().then(() => app!.evaluate(() => (globalThis as unknown as { __v029LastDownload: { filename: string; savePath: string; state: string; received: number } }).__v029LastDownload));

    if (dlInfo.savePath) downloadedPaths.push(dlInfo.savePath);
    expect(dlInfo.state).toBe('completed');
    expect(dlInfo.filename).toBe('sample-shot.png');
    expect(dlInfo.savePath).toBeTruthy();
    const buf = readFileSync(dlInfo.savePath);
    expect(buf.byteLength).toBeGreaterThan(50);
    // PNG magic bytes: 89 50 4E 47
    expect(buf[0]).toBe(0x89);
    expect(buf[1]).toBe(0x50);
    expect(buf[2]).toBe(0x4e);
    expect(buf[3]).toBe(0x47);

    // Corner resize (bottom-right SE handle) -> widen image from ~320px to ~480px and verify persistence across reload!
    await frame.click();
    const seHandle = frame.locator('.image-resize-handle.is-se');
    const seBox = await seHandle.boundingBox();
    expect(seBox).not.toBeNull();
    await page.mouse.move(seBox!.x + seBox!.width / 2, seBox!.y + seBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(seBox!.x + seBox!.width / 2 + 160, seBox!.y + seBox!.height / 2 + 96, { steps: 10 });
    await page.mouse.up();

    const resizedBox = await frame.boundingBox();
    expect(resizedBox).not.toBeNull();
    expect(Math.round(resizedBox!.width)).toBeGreaterThanOrEqual(450);

    // Wait for persistence flush and reload to confirm resized pixel width survives!
    await expect.poll(async () => page.evaluate(async (pid) => {
      const detail = await window.alDafter.pages.get(pid);
      const imgBlock = detail.blocks.find((b) => b.kind === 'image');
      return Number(imgBlock?.data?.width ?? 0);
    }, seeded.imagePageId), { timeout: 10000 }).toBeGreaterThanOrEqual(450);

    // ─── 2. Drag Inline Subpage via ⋮⋮ Block Grip Handle into Embedded Database ───
    await page.locator('.tree-page-link', { hasText: 'Grip Drop Host' }).click();
    const inlineCard = page.locator('.inline-page-block', { hasText: 'Grip Dragged Subpage' });
    await expect(inlineCard).toBeVisible();
    await expect(page.locator('.database-view.is-embedded')).toBeVisible();

    // Hover the inline subpage to expose BlockNote's ⋮⋮ side-menu grip handle, then drag it onto the embedded database!
    const dbZone = page.locator('.database-view.is-embedded').first();
    await inlineCard.hover();
    const grip = page.locator('[data-test="dragHandle"]').first();
    await expect(grip).toBeVisible();
    await grip.dragTo(dbZone);

    // Subpage must appear as a database row AND its inline block must vanish cleanly.
    await expect(dbZone.locator('input[value="Grip Dragged Subpage"]')).toBeVisible({ timeout: 10000 });
    await expect(inlineCard).toHaveCount(0, { timeout: 10000 });

    // Confirm persistence in SQLite.
    const gripDbDetail = await page.evaluate((dbId) => window.alDafter.databases.get(dbId), seeded.gripDbId);
    expect(gripDbDetail.rows.some((r) => r.pageId === seeded.gripChildId)).toBe(true);

    // ─── 3. Creating a Database on a Page Preserves User Blocks Above It ───
    await page.locator('.tree-page-link', { hasText: 'DB Block Preservation' }).click();
    await expect(page.locator('.bn-editor')).toContainText('First user block above database');
    await expect(page.locator('.bn-editor')).toContainText('Second user block above database');

    // Click the third (empty) paragraph, type `/table`, and select "Table view".
    const lastPara = page.locator('.bn-editor .bn-block-outer').last();
    await lastPara.click();
    await page.keyboard.type('/table');
    const slashItem = page.getByRole('option', { name: 'Table view' });
    await expect(slashItem).toBeVisible({ timeout: 8000 });
    await slashItem.click();

    // Embedded database mounts AND both pre-existing user blocks stay 100% visible!
    await expect(page.locator('.database-view.is-embedded')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.bn-editor')).toContainText('First user block above database');
    await expect(page.locator('.bn-editor')).toContainText('Second user block above database');

    // Reload and confirm BOTH the embedded database and BOTH user blocks still render!
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.tree-page-link', { hasText: 'DB Block Preservation' }).click();
    await expect(page.locator('.database-view.is-embedded')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.bn-editor')).toContainText('First user block above database');
    await expect(page.locator('.bn-editor')).toContainText('Second user block above database');
  } finally {
    await app?.close();
    for (const p of downloadedPaths) {
      try { unlinkSync(p); } catch { /* ignore */ }
    }
    removeTestDir(dataDir);
  }
});
