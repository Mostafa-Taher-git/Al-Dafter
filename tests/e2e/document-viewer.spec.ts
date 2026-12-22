import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

/** Builds a valid, minimal 2-page PDF 1.4 buffer with real selectable Helvetica text. */
function makeTwoPagePdf(): Buffer {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n',
    '5 0 obj\n<< /Length 55 >>\nstream\nBT /F1 24 Tf 72 700 Td (Page One Alpha Document) Tj ET\nendstream\nendobj\n',
    '6 0 obj\n<< /Length 55 >>\nstream\nBT /F1 24 Tf 72 700 Td (Page Two Omega Findings) Tj ET\nendstream\nendobj\n',
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefStart = Buffer.byteLength(body, 'ascii');
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    body += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body, 'ascii');
}

test('Unified Pro File block renders multi-page PDF offline with Text Layer, search, 3 display modes, and Fullscreen', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-docviewer-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForSelector('.app-shell');

    // Create a clean page and insert a File/PDF block via slash menu.
    await page.getByRole('button', { name: 'New page', exact: true }).first().click();
    await expect(page.locator('.editor-title')).toHaveValue('');
    await page.locator('.editor-title').fill('PDF Reader Verification');
    await page.locator('.editor-title').press('Enter');
    await expect(page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'PDF Reader Verification' }).first()).toBeVisible();
    await page.keyboard.type('/pdf');
    await page.locator('.notion-slash-item').filter({ hasText: 'PDF' }).first().click();

    const emptyDrop = page.locator('.doc-file-empty');
    await expect(emptyDrop).toBeVisible();

    // Upload our real 2-page PDF.
    await emptyDrop.getByLabel('Choose document or file').setInputFiles({
      name: 'Research-Guide.pdf',
      mimeType: 'application/pdf',
      buffer: makeTwoPagePdf(),
    });

    // Desktop defaults to Inline View for PDFs, rendering canvas + selectable text layer + "2 pages".
    const docBlock = page.locator('.doc-file-block');
    await expect(docBlock).toHaveClass(/is-inline/);
    await expect(docBlock.locator('.doc-format-badge')).toHaveText('PDF');
    await expect(docBlock).toContainText('Research-Guide.pdf');
    await expect(docBlock).toContainText('2 pages', { timeout: 10000 });
    await expect(docBlock.locator('.pdf-text-layer')).toContainText('Page One Alpha Document', { timeout: 10000 });

    // Navigate to Page 2 and verify text layer updates.
    await docBlock.getByRole('button', { name: 'Next page' }).click();
    await expect(docBlock.locator('.pdf-text-layer')).toContainText('Page Two Omega Findings', { timeout: 10000 });

    // Phase 4: Save a note/bookmark on Page 2, send quote to page, and verify deep-link jump from Page 1 -> Page 2!
    await docBlock.getByRole('button', { name: 'Toggle notes and highlights' }).click();
    await docBlock.getByLabel('PDF highlight note').fill('Key Omega finding on page 2');
    await docBlock.getByRole('button', { name: /Save on page 2/i }).click();
    await expect(docBlock.locator('.pdf-note-card')).toContainText('Key Omega finding on page 2');
    await docBlock.getByRole('button', { name: 'Send quote to page' }).first().click();
    const quoteLink = page.locator('.bn-block-content[data-content-type="quote"] a').first();
    await expect(page.locator('.bn-block-content[data-content-type="quote"]')).toContainText('Research-Guide.pdf · p. 2');
    const deepHash = await quoteLink.getAttribute('href');
    expect(deepHash).toMatch(/#page=.+&block=.+&pdfPage=2/);
    await docBlock.getByRole('button', { name: 'Copy link to page 2' }).first().click();
    await docBlock.getByRole('button', { name: 'Previous page' }).click();
    await expect(docBlock.locator('.pdf-text-layer')).toContainText('Page One Alpha Document', { timeout: 10000 });
    // P1 #3: Clicking the inserted "Quote to page" link inside Electron directly jumps back to Page 2!
    await quoteLink.click();
    await expect(docBlock.locator('.pdf-text-layer')).toContainText('Page Two Omega Findings', { timeout: 10000 });
    await docBlock.getByRole('button', { name: 'Close notes panel' }).click();

    // Switch Display as -> Card -> Compact -> Inline View.
    await docBlock.getByRole('button', { name: 'Change display mode' }).click();
    await page.getByRole('menuitemradio', { name: /Card/ }).click();
    await expect(docBlock).toHaveClass(/is-card/);

    await docBlock.getByRole('button', { name: 'Change display mode' }).click();
    await page.getByRole('menuitemradio', { name: /Compact/ }).click();
    await expect(docBlock).toHaveClass(/is-compact/);

    // P1 #4 + P2: Open Fullscreen from Compact mode, verify inert `.app-shell` + focus inside modal,
    // Escape closes PDF search first without closing Fullscreen, and 2nd Escape closes Fullscreen cleanly!
    const openFsBtn = docBlock.getByRole('button', { name: 'Open full screen' });
    await openFsBtn.click();
    const modal = page.locator('.doc-fullscreen-modal');
    await expect(modal).toBeVisible();
    await expect(page.locator('.app-shell')).toHaveAttribute('inert', '');
    const focusInModal = await page.evaluate(() => Boolean(document.activeElement?.closest('.doc-fullscreen-modal')));
    expect(focusInModal).toBe(true);
    await modal.getByRole('button', { name: 'Search inside PDF' }).click();
    await modal.getByLabel('Find in PDF').fill('Alpha');
    await expect(modal.locator('.pdf-text-layer')).toContainText('Page One Alpha Document', { timeout: 10000 });
    await modal.getByRole('button', { name: 'Toggle page thumbnails' }).click();
    await expect(modal.locator('.pdf-thumb-item')).toHaveCount(2);
    // 1st Escape inside search input closes ONLY search; modal stays open!
    await modal.getByLabel('Find in PDF').focus();
    await page.keyboard.press('Escape');
    await expect(modal.locator('.doc-pdf-searchbar')).toHaveCount(0);
    await expect(modal).toBeVisible();
    // 2nd Escape closes Fullscreen, removes inert from `.app-shell`, and restores focus!
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    await expect(page.locator('.app-shell')).not.toHaveAttribute('inert', '');

    // Reload and verify Compact display mode & persisted attachment survive cold reload.
    await page.waitForTimeout(400);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar-row, .sidebar-page-row, .tree-page-link').filter({ hasText: 'PDF Reader Verification' }).first().click();
    await expect(page.locator('.doc-file-block')).toHaveClass(/is-compact/);
    await expect(page.locator('.doc-file-block')).toContainText('Research-Guide.pdf');
    await expect(page.locator('.doc-file-block')).toContainText('2 pages');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
