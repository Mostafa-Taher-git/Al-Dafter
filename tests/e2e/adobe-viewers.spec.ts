import { writePsdBuffer } from 'ag-psd';
import { strToU8, zipSync } from 'fflate';
import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

/** 1x1 red PNG for testing embedded Adobe XD preview extraction. */
const MINI_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function makeMultiLayerPsd(): Buffer {
  const width = 48;
  const height = 32;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = 49;
    rgba[i * 4 + 1] = 168;
    rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = 255;
  }
  return writePsdBuffer({
    width,
    height,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3,
    imageData: { width, height, data: rgba },
    children: [
      { name: 'Hero Title', opacity: 1, hidden: false },
      { name: 'Background Gradient', opacity: 0.85, hidden: true },
    ],
  });
}

function makeSampleXd(): Buffer {
  const manifest = JSON.stringify({
    children: [{
      name: 'artwork',
      children: [
        { name: 'Landing Page', 'uxdesign#bounds': { width: 1440, height: 900 } },
        { name: 'Pricing', 'uxdesign#bounds': { width: 1440, height: 720 } },
      ],
    }],
  });
  return Buffer.from(zipSync({
    'preview.png': MINI_PNG,
    manifest: strToU8(manifest),
  }));
}

test('Phase 3 Adobe viewers render multi-layer PSD (+ Layers inspector), Adobe XD (+ artboards), and missing Linked Local File Relink banner', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-adobe-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');

    // 1) Photoshop (.psd) Inline View + dimensions chip + Layers inspector
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('Adobe Creative QA');
    await page.locator('.editor-title').press('Enter');
    await page.keyboard.type('/file');
    await page.locator('.notion-slash-item').filter({ has: page.locator('.notion-slash-title', { hasText: /^File$/ }) }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'Poster-Master.psd',
      mimeType: 'image/vnd.adobe.photoshop',
      buffer: makeMultiLayerPsd(),
    });
    const psdBlock = page.locator('.doc-file-block[data-file-family="photoshop"]');
    await expect(psdBlock).toHaveClass(/is-inline/);
    await expect(psdBlock.locator('.doc-format-badge')).toHaveText('Ps');
    await expect(psdBlock).toContainText('48×32 RGB', { timeout: 10000 });
    await psdBlock.getByRole('button', { name: /Layers \(2\)/ }).click();
    await expect(psdBlock.locator('.psd-layers-panel')).toContainText('Hero Title');
    await expect(psdBlock.locator('.psd-layers-panel')).toContainText('Background Gradient');

    // 2) Adobe XD (.xd) Inline View + preview image + artboard list
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('XD Prototype QA');
    await page.locator('.editor-title').press('Enter');
    await page.keyboard.type('/file');
    await page.locator('.notion-slash-item').filter({ has: page.locator('.notion-slash-title', { hasText: /^File$/ }) }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'App-Flows.xd',
      mimeType: 'application/octet-stream',
      buffer: makeSampleXd(),
    });
    const xdBlock = page.locator('.doc-file-block[data-file-family="xd"]');
    await expect(xdBlock).toHaveClass(/is-inline/);
    await expect(xdBlock.locator('.doc-format-badge')).toHaveText('Xd');
    await expect(xdBlock.locator('.psd-layers-panel')).toContainText('Landing Page', { timeout: 10000 });
    await expect(xdBlock.locator('.psd-layers-panel')).toContainText('1440×900');

    // 3) Seed a missing Linked Local File (simulating another device / moved file) and verify Relink UX
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Linked Local QA', parentId: null });
      const targetPage = created.page ?? created;
      await window.alDafter.blocks.insert(targetPage.id, [{
        kind: 'file',
        content: '',
        data: {
          name: 'Big-Project.aep',
          localPath: 'D:\\NonExistent\\Big-Project.aep',
          fileSize: 250 * 1024 * 1024,
        },
      }]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'Linked Local QA' }).first().click();
    const linkedBlock = page.locator('.doc-file-block[data-file-family="aftereffects"]');
    await expect(linkedBlock).toContainText('Big-Project.aep');
    await expect(linkedBlock).toContainText('Linked on disk');
    await expect(linkedBlock.locator('.doc-linked-missing-banner')).toContainText('Linked on another device or moved on disk');
    await expect(linkedBlock.getByRole('button', { name: 'Relink file' })).toBeVisible();

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
