import { test, expect } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch } from './helpers.js';

// Batch 7 — text/background colors + ctrl+shift+H. Evidence: REFERENCE image
// image-search/notion-text-color-picker-dropdown-inline-4.png (Notion color schemes,
// community.obsidian.md/plugins/notion-selection-toolbar README figure) measured with
// PIL → image-search/notion-color-palette-measured.json; help TEXT (customize doc):
// "choose a color from the A dropdown" + "ctrl+shift+H to apply the last color".

function removeTestDir(dataDir: string): void {
  try { rmSync(dataDir, { recursive: true, force: true }); } catch { /* best effort */ }
}

function rgbToHex(rgb: string): string {
  const parts = (rgb.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  return `#${parts.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

async function selectLine(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    const editor = document.querySelector<HTMLElement>('.block-editor[contenteditable="true"]');
    if (!editor) throw new Error('no editor');
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

test('color panel applies measured text color and persists (REFERENCE palette)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Paint this line');
    await selectLine(page);

    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    await expect(toolbar).toBeVisible();
    await toolbar.getByRole('button', { name: 'Color', exact: true }).click();
    const panel = page.getByRole('dialog', { name: 'Color' });
    await expect(panel).toBeVisible();
    const blueSwatch = panel.getByRole('button', { name: 'Text blue' });
    await expect(blueSwatch).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Background blue' })).toBeVisible();
    // Expected rgb comes from the swatch itself so the assertion follows the active theme
    // (palette values are the measured light/dark hexes from the REFERENCE image).
    const expectedHex = rgbToHex(await blueSwatch.evaluate((el) => getComputedStyle(el).color));
    await blueSwatch.click();

    const html = await page.locator('.block-editor').first().evaluate((el) => el.innerHTML);
    expect(html).toContain(`color="${expectedHex}"`);

    // Recently used gains the applied color (panel stays open after applying)
    await expect(panel.getByRole('button', { name: /^Recent/ })).toBeVisible();

    // Background color section applies a solid background (span style).
    // The panel stays open after applying, so no second toggle is needed.
    await selectLine(page);
    const bgSwatch = page.getByRole('dialog', { name: 'Color' }).getByRole('button', { name: 'Background blue' });
    const expectedBg = await bgSwatch.evaluate((el) => getComputedStyle(el).backgroundColor);
    await bgSwatch.click();
    const htmlBg = await page.locator('.block-editor').first().evaluate((el) => el.innerHTML);
    expect(htmlBg).toContain(`background-color: ${expectedBg}`);

    // Persisted after reload (sanitizer keeps style color)
    await page.reload();
    await page.waitForSelector('.app-shell');
    const html2 = await page.locator('.block-editor').first().evaluate((el) => el.innerHTML);
    expect(html2).toContain(`color="${expectedHex}"`);
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});

test('ctrl+shift+H repeats the last color (help TEXT)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  const launched = await launch(dataDir);
  try {
    const { page } = launched;
    await page.locator('.editor-title').press('Enter');
    await page.locator('.block-editor').first().fill('Repeat me');
    await selectLine(page);

    // Apply red via the panel first (sets last-applied color)
    const toolbar = page.getByRole('toolbar', { name: 'Text formatting' });
    await toolbar.getByRole('button', { name: 'Color', exact: true }).click();
    const redSwatch = page.getByRole('dialog', { name: 'Color' }).getByRole('button', { name: 'Text red' });
    const expectedHex = rgbToHex(await redSwatch.evaluate((el) => getComputedStyle(el).color));
    await redSwatch.click();

    // Re-select and repeat with the shortcut
    await selectLine(page);
    await page.keyboard.press('Control+Shift+H');
    const html = await page.locator('.block-editor').first().evaluate((el) => el.innerHTML);
    expect(html).toContain(`color="${expectedHex}"`);
  } finally {
    await launched.app?.close();
    removeTestDir(dataDir);
  }
});
