import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';
import { deflateRawSync } from 'node:zlib';

// A→Z sweep, Letter Z — ZIP/universal importer: pages created from Markdown
// files inside an uploaded .zip (stored + deflate-raw entries supported).

function makeZip(files: Array<{ name: string; content: string }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const contentBuf = Buffer.from(file.content, 'utf8');
    const deflated = deflateRawSync(contentBuf);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt32LE(0, 14); // crc32 unchecked by the importer
    local.writeUInt32LE(deflated.length, 18);
    local.writeUInt32LE(contentBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, deflated);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0, 16);
    central.writeUInt32LE(deflated.length, 20);
    central.writeUInt32LE(contentBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + deflated.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

test('imports Markdown pages from an uploaded ZIP archive', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      await window.alDafter.pages.create({ title: 'Zip host' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    // Settings → Import
    await page.locator('.workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const zip = makeZip([
      { name: 'notes/alpha.md', content: '# Alpha heading\n\nAlpha body text from the zip.' },
      { name: 'beta.txt', content: 'Beta plain text from the zip.' },
      { name: 'skip/data.bin', content: 'ignored binary' },
    ]);
    await page.getByLabel('Choose files to import').setInputFiles({ name: 'workspace.zip', mimeType: 'application/zip', buffer: zip });
    await expect.poll(() => page.evaluate(async () => {
      const pages = await window.alDafter.pages.list(false);
      return pages.map((item) => item.title).sort();
    }), { timeout: 15000 }).toEqual(expect.arrayContaining(['alpha', 'beta', 'Zip host']));
    // Open the imported page (nested under its imported `notes` folder parent page) and verify its heading came through.
    await page.getByRole('button', { name: 'Close settings', exact: true }).click().catch(async () => { await page.keyboard.press('Escape'); });
    await page.keyboard.press('Escape');
    const expandNotes = page.getByRole('button', { name: 'Expand notes', exact: true });
    if (await expandNotes.count()) {
      await expandNotes.first().click();
    }
    await expect(page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'alpha' })).toBeVisible();
    await page.locator('.sidebar-tree .page-tree-row').filter({ hasText: 'alpha' }).locator('.tree-page-link').click();
    await expect(page.locator('h1.bn-inline-content')).toContainText('Alpha heading');
    await expect(page.locator('p.bn-inline-content').first()).toContainText('Alpha body text from the zip.');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
