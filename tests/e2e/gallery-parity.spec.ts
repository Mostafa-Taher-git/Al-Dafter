import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// Batch 2 gallery parity geometry. Evidence + tags: docs/parity/specs/gallery-view.md
// REFERENCE = /reference-era measured values (empty/new card 321x40, r10, pad 9/14/8,
// ring rgba(255,255,235,.1), gallery opens center peek). Everything else is PROVISIONAL
// or MISSING (see MISSING_REFERENCES.md B2-1).

const LINE_LIGHT = 'rgb(240, 239, 237)';

async function seedFullPageGallery(page: Awaited<ReturnType<typeof launch>>['page']): Promise<void> {
  await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Gallery Parity DB',
      pageId: null,
      viewType: 'gallery',
      columns: [
        { id: 'title', name: 'Name', type: 'text' },
        { id: 'year', name: 'Year', type: 'text' },
        { id: 'term', name: 'Term', type: 'status', options: ['Fall', 'Spring'] },
      ],
    });
    const calculus = await window.alDafter.databaseRows.add(database.id, { title: 'Calculus I', year: '2023', term: 'Fall' }, { icon: '📐' });
    await window.alDafter.databaseRows.add(database.id, { title: 'Creative Writing', year: '2023', term: 'Spring' }, { icon: '✍️' });
    if (calculus.pageId) {
      await window.alDafter.blocks.insert(calculus.pageId, [
        { kind: 'heading2', content: '<p>Limits</p>' },
        { kind: 'paragraph', content: '<p>Approach a value from both sides.</p>' },
      ]);
    }
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  await page.locator('.database-row').filter({ hasText: 'Gallery Parity DB' }).click();
  await expect(page.locator('.gallery-card')).toHaveCount(2);
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
  test(`gallery view parity geometry at ${viewport.width}x${viewport.height}`, async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
    let app: ElectronApplication | undefined;
    try {
      const launched = await launch(dataDir);
      app = launched.app;
      const page = launched.page;
      await page.setViewportSize(viewport);
      await seedFullPageGallery(page);

      const card = page.locator('.gallery-card').first();
      const box = await card.boundingBox();
      // REFERENCE: 321px card track (auto-fill minmax(0, 321px))
      expect(box?.width).toBeCloseTo(321, 0);
      expect(await card.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('10px');
      // Notion card surface: 1px hairline + a soft elevation shadow.
      expect(await card.evaluate((el) => getComputedStyle(el).borderColor)).toBe('rgb(44, 44, 43)');
      expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('rgba(0, 0, 0, 0.12)');

      // column count = as many 321px auto-fill tracks as the container fits
      const viewWidth = await page.locator('.gallery-view').evaluate((el) => el.getBoundingClientRect().width);
      const expectedTracks = Math.max(1, Math.floor((viewWidth + 16) / (321 + 16)));
      const tracks = (await page.locator('.gallery-view').evaluate((el) => getComputedStyle(el).gridTemplateColumns)).split(' ').filter(Boolean);
      expect(tracks.length).toBe(expectedTracks);
      expect(tracks.every((track) => track === '321px')).toBe(true);

      // Notion gallery preview: tall upper canvas with the page body snippet.
      const preview = card.locator('.gallery-preview');
      await expect(preview).toBeVisible();
      const previewHeight = (await preview.boundingBox())?.height ?? 0;
      expect(previewHeight).toBeGreaterThanOrEqual(156);
      expect(previewHeight).toBeLessThanOrEqual(176);
      await expect.poll(() => card.locator('.gallery-preview-line').count()).toBeGreaterThan(0);
      await expect(card.locator('.gallery-preview-content')).toContainText('Limits');
      // Hover pill lives inside the preview, above the footer.
      const previewBox = await preview.boundingBox();
      const pillBox = await card.locator('.board-card-actions').boundingBox();
      expect(pillBox!.y).toBeGreaterThanOrEqual(previewBox!.y);
      expect(pillBox!.y + pillBox!.height).toBeLessThanOrEqual(previewBox!.y + previewBox!.height);

      // Full-height ghost new-page card matches its siblings.
      const slot = page.locator('.gallery-new-card');
      const slotBox = await slot.boundingBox();
      // The ghost card is full-height when it shares a row with cards and keeps
      // the tall preview height when it wraps onto its own row.
      if (Math.abs((slotBox?.y ?? 0) - (box?.y ?? 0)) < 1) {
        expect(slotBox?.height).toBeGreaterThanOrEqual((box?.height ?? 0) - 1);
      } else {
        expect(slotBox?.height).toBeGreaterThanOrEqual(156);
      }
      expect(await slot.evaluate((el) => getComputedStyle(el).borderRadius)).toBe('10px');
      expect(await slot.evaluate((el) => getComputedStyle(el).borderStyle)).toBe('solid');
      expect(await slot.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
      await expect(slot).toContainText('New page');

      // HELP+VISION: card title display-only, props stacked read-only (pill for status,
      // plain row for text), no editors on the card; no cover-less plus placeholder
      await expect(card.locator('.gallery-card-title-text')).toHaveText('Calculus I');
      expect(await card.locator('input, textarea, [contenteditable="true"]').count()).toBe(0);
      expect(await card.locator('.gallery-cover.is-empty').count()).toBe(0);
      await expect(card.locator('.gallery-badge')).toHaveText('Fall');
      await expect(card.locator('.gallery-prop')).toHaveText('2023');
      const propsLayout = await card.locator('.gallery-properties').evaluate((el) => getComputedStyle(el).flexDirection);
      expect(propsLayout).toBe('column');

      // REFERENCE: gallery card opens CENTER peek by default
      await card.click({ position: { x: 160, y: 16 } });
      await expect(page.locator('.center-peek')).toBeVisible();
      await expect(page.locator('.center-peek-backdrop')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('.center-peek')).toBeHidden();
    } finally {
      await app?.close();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
}

test('gallery card light theme hairline (PROVISIONAL light ring value)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedFullPageGallery(page);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    const card = page.locator('.gallery-card').first();
    expect(await card.evaluate((el) => getComputedStyle(el).borderColor)).toBe(LINE_LIGHT);
    expect(await card.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('rgba(0, 0, 0, 0.12)');
    const slot = page.locator('.gallery-new-card');
    expect(await slot.evaluate((el) => getComputedStyle(el).borderColor)).toBe(LINE_LIGHT);
    expect(await slot.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
    expect((await slot.boundingBox())?.height).toBeGreaterThanOrEqual(156);
  } finally {
    await app?.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});
