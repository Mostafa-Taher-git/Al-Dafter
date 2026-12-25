import { strToU8, zipSync } from 'fflate';
import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

function makeTwoPagePdf(): Buffer {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >>\nendobj\n',
    '5 0 obj\n<< /Length 49 >>\nstream\nBT /F1 24 Tf 72 700 Td (Mobile Page One Alpha) Tj ET\nendstream\nendobj\n',
    '6 0 obj\n<< /Length 49 >>\nstream\nBT /F1 24 Tf 72 700 Td (Mobile Page Two Beta) Tj ET\nendstream\nendobj\n',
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

const MINI_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function makeSampleXd(): Buffer {
  const manifest = JSON.stringify({
    children: [{
      name: 'artwork',
      children: [
        { name: 'Mobile Home', 'uxdesign#bounds': { width: 390, height: 844 } },
      ],
    }],
  });
  return Buffer.from(zipSync({ 'preview.png': MINI_PNG, manifest: strToU8(manifest) }));
}

test('Mobile native shell works across landscape (844x390), tablet (768x1024), RTL drawer side, IME toolbar lift, and mobile PDF/XD viewers', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-native-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    // Switch runtime into explicit mobile platform, reload, and navigate to Home hub.
    await page.evaluate(() => window.localStorage.setItem('al-dafter:platform-override', 'mobile'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.waitForSelector('.app-shell');
    const backBtn = page.locator('.mobile-page-back');
    if (await backBtn.isVisible().catch(() => false)) {
      await backBtn.click();
    } else {
      await page.locator('.mobile-sidebar-logo').first().click();
      await page.getByRole('button', { name: 'Home', exact: true }).first().click();
    }

    // 1) Compact phone 360x740: zero horizontal overflow and Inbox icon pill fits cleanly.
    await page.setViewportSize({ width: 360, height: 740 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.locator('.mobile-inbox-pill')).toBeVisible();

    // 2) Landscape phone 844x390 & Tablet 768x1024: stay in mobile shell (sidebar is off-canvas drawer, NOT inline 270px).
    for (const vp of [{ width: 844, height: 390 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp);
      await expect(page.locator('.sidebar')).toHaveCSS('position', 'fixed');
      await expect(page.locator('.topbar-tab-row')).toBeHidden();
      await expect(page.locator('[data-testid="mobile-top-pills"]')).toBeVisible();
    }

    // 3) Create a page and verify MobileEditorToolbar lifts cleanly when --kb-inset is 300px, even in landscape!
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'Mobile Touch Page', parentId: null });
      const target = created.page ?? created;
      await window.alDafter.blocks.insert(target.id, [
        { kind: 'paragraph', content: 'Tap here to edit on mobile' },
      ]);
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.mobile-sidebar-logo').first().click();
    await page.locator('.tree-page-link').filter({ hasText: 'Mobile Touch Page' }).first().click();
    await page.locator('.bn-inline-content').first().click();
    await expect(page.locator('.mobile-editor-toolbar')).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--kb-inset', '300px');
      document.documentElement.classList.add('is-ime-open');
    });
    const toolbarRect = await page.locator('.mobile-editor-toolbar').boundingBox();
    expect(toolbarRect).not.toBeNull();
    expect(toolbarRect!.y + toolbarRect!.height).toBeLessThanOrEqual(546);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--kb-inset', '0px');
      document.documentElement.classList.remove('is-ime-open');
    });

    // 4) Arabic RTL: mobile sidebar drawer AND Settings nav drawer open anchored on the RIGHT edge, not the left.
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    await page.locator('.mobile-sidebar-logo').first().click();
    await expect(page.locator('.sidebar')).toHaveClass(/is-mobile-open/);
    await page.waitForTimeout(260);
    const rtlBox = await page.locator('.sidebar').boundingBox();
    expect(rtlBox).not.toBeNull();
    expect(rtlBox!.x + rtlBox!.width).toBeGreaterThanOrEqual(385);
    await page.locator('.workspace-button').first().click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await expect(page.locator('.settings-modal')).toBeVisible();
    await page.getByRole('button', { name: 'Open settings navigation' }).click();
    await page.waitForTimeout(260);
    const rtlSettingsNav = await page.locator('#settings-navigation').boundingBox();
    expect(rtlSettingsNav).not.toBeNull();
    expect(rtlSettingsNav!.x + rtlSettingsNav!.width).toBeGreaterThanOrEqual(385);
    expect(rtlSettingsNav!.x).toBeLessThan(390);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.locator('.settings-modal')).toHaveCount(0);
    await page.evaluate(() => { document.documentElement.dir = 'ltr'; });

    // 5) Mobile PDF Fullscreen: consolidated chrome (no duplicate zoom/prev-next in subbar), Notes drawer closes before Fullscreen on Escape, and Adobe XD Artboards starts closed on mobile.
    await page.locator('.bn-inline-content').first().click();
    await page.locator('.mobile-editor-tool[aria-label="Insert block"]').click();
    await page.locator('.mobile-insert-grid button').filter({ hasText: /^File$/ }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'Mobile-Spec.pdf',
      mimeType: 'application/pdf',
      buffer: makeTwoPagePdf(),
    });
    const pdfCard = page.locator('.doc-file-block[data-file-family="pdf"]');
    await expect(pdfCard).toHaveClass(/is-card/);
    await pdfCard.getByRole('button', { name: 'Open', exact: true }).click();
    const modal = page.locator('.doc-fullscreen-modal');
    await expect(modal).toBeVisible();
    // Single Prev/Next & Zoom controls (living in the bottom touch pill, NOT duplicated in subbar!)
    await expect(modal.locator('.doc-mobile-touch-pill')).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Next page' })).toHaveCount(1);
    await expect(modal.locator('.pdf-text-layer')).toContainText('Mobile Page One Alpha', { timeout: 10000 });
    await modal.getByRole('button', { name: 'Next page' }).click();
    await expect(modal.locator('.pdf-text-layer')).toContainText('Mobile Page Two Beta', { timeout: 10000 });
    // Notes drawer hides bottom pill and Escape closes Notes FIRST while keeping Fullscreen open!
    await modal.getByRole('button', { name: 'Toggle notes and highlights' }).click();
    await expect(modal.locator('.pdf-notes-panel')).toBeVisible();
    await expect(modal.locator('.doc-mobile-touch-pill')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(modal.locator('.pdf-notes-panel')).toHaveCount(0);
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);

    // 6) Adobe XD on mobile: Artboards panel starts CLOSED (never traps artwork!) and opens/closes cleanly.
    await page.locator('.bn-inline-content').first().click();
    await page.locator('.mobile-editor-tool[aria-label="Insert block"]').click();
    await page.locator('.mobile-insert-grid button').filter({ hasText: /^File$/ }).first().click();
    await page.locator('.doc-file-empty').getByLabel('Choose document or file').setInputFiles({
      name: 'App-UI.xd',
      mimeType: 'application/octet-stream',
      buffer: makeSampleXd(),
    });
    const xdCard = page.locator('.doc-file-block[data-file-family="xd"]');
    await expect(xdCard).toHaveClass(/is-card/);
    await xdCard.getByRole('button', { name: 'Open', exact: true }).click();
    const xdModal = page.locator('.doc-fullscreen-modal');
    await expect(xdModal).toBeVisible();
    await expect(xdModal.locator('.psd-layers-panel')).toHaveCount(0);
    await xdModal.getByRole('button', { name: /Artboards \(1\)/ }).click();
    await expect(xdModal.locator('.psd-layers-panel')).toContainText('Mobile Home');
    await xdModal.getByRole('button', { name: 'Close artboards panel' }).click();
    await expect(xdModal.locator('.psd-layers-panel')).toHaveCount(0);
    await page.keyboard.press('Escape');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Mobile deep QA fixes: landscape 844x390 bottom sheets, DateCell/PropertyEditor, Android Back stack, code-block swipe guard, BiDi breadcrumb', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-mobile-deep-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.evaluate(() => window.localStorage.setItem('al-dafter:platform-override', 'mobile'));
    await page.setViewportSize({ width: 360, height: 740 });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // Seed a mixed Arabic/English page with a code block and an embedded database with a Date column.
    const seeded = await page.evaluate(async () => {
      const created = await window.alDafter.pages.create({ title: 'BiDi & Code اختبار عربي طويل جداً' });
      await window.alDafter.blocks.insert(created.page.id, [
        { kind: 'code', content: 'const extremelyLongLineForHorizontalScrollCheck = "abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz";', data: { language: 'typescript' } },
      ]);
      const db = await window.alDafter.databases.create({
        name: 'Mobile Sheet DB',
        pageId: created.page.id,
        viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text' },
          { id: 'due', name: 'Due', type: 'date' },
        ],
        rows: [{ title: 'Task 1', due: '2026-12-23' }],
      });
      return { pageId: created.page.id, dbId: db.id };
    });

    await page.reload();
    await page.waitForSelector('.app-shell');

    // Open the seeded page via sidebar drawer.
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.locator('.sidebar').getByText('BiDi & Code').first().click();
    await expect(page.locator('.breadcrumb-segment')).toBeVisible();

    // 1) Mixed Arabic/English breadcrumb at 360px never overlaps .topbar-actions.
    const crumbCheck = await page.evaluate(() => {
      const seg = document.querySelector<HTMLElement>('.breadcrumb-segment');
      const actions = document.querySelector<HTMLElement>('.topbar-actions');
      if (!seg || !actions) return null;
      return {
        segRight: seg.getBoundingClientRect().right,
        actionsLeft: actions.getBoundingClientRect().left,
      };
    });
    expect(crumbCheck).not.toBeNull();
    expect(crumbCheck!.segRight).toBeLessThanOrEqual(crumbCheck!.actionsLeft + 1);

    // 2) Swiping right near left edge of <pre> code block must NOT open the mobile sidebar drawer.
    await page.evaluate(() => {
      const pre = document.querySelector('pre');
      if (!pre) throw new Error('Missing <pre>');
      const rect = pre.getBoundingClientRect();
      const y = Math.max(10, rect.top + 12);
      const makeTouch = (x: number) => new Touch({ identifier: 1, target: pre, clientX: x, clientY: y, pageX: x, pageY: y });
      pre.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [makeTouch(12)], changedTouches: [makeTouch(12)] }));
      pre.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [makeTouch(160)] }));
    });
    await expect(page.locator('.sidebar.is-mobile-open')).toHaveCount(0);

    // 3) Landscape 844x390: Page •••, DateCell, and PropertyEditor ALL render as in-viewport mobile sheets!
    await page.setViewportSize({ width: 844, height: 390 });
    await page.getByRole('button', { name: 'More page actions', exact: true }).click();
    const moreSheet = page.locator('.more-popover.is-mobile-sheet');
    await expect(moreSheet).toBeVisible();
    const moreBox = await moreSheet.boundingBox();
    expect(moreBox).not.toBeNull();
    expect(moreBox!.y).toBeGreaterThanOrEqual(0);
    expect(moreBox!.y + moreBox!.height).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');

    const dateTrigger = page.locator('.database-date-trigger').first();
    await dateTrigger.scrollIntoViewIfNeeded();
    await dateTrigger.click();
    const dateSheet = page.locator('.date-cell-popover.is-mobile-sheet');
    await expect(dateSheet).toBeVisible();
    const dateBox = await dateSheet.boundingBox();
    expect(dateBox).not.toBeNull();
    expect(dateBox!.y).toBeGreaterThanOrEqual(0);
    expect(dateBox!.y + dateBox!.height).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');

    await page.locator('.add-property-cell button[aria-label="Add property"]').click();
    const propSheet = page.locator('.property-editor.is-mobile-sheet');
    await expect(propSheet).toBeVisible();
    const propBox = await propSheet.boundingBox();
    expect(propBox).not.toBeNull();
    expect(propBox!.y).toBeGreaterThanOrEqual(0);
    expect(propBox!.y + propBox!.height).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');

    // 4) Android Back closes nested Section Lock dialog WITHOUT closing Settings.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
    await page.locator('.sidebar-footer .workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await expect(page.locator('.settings-modal')).toBeVisible();
    await page.getByRole('button', { name: 'Open settings navigation', exact: true }).click();
    await page.locator('.settings-nav').getByRole('button', { name: 'Sections', exact: true }).click();
    await page.locator('.settings-content').getByRole('button', { name: /Set password/i }).first().click();
    await expect(page.locator('.section-lock-dialog')).toBeVisible();

    const firstBack = await page.evaluate(() => (window as unknown as { __alDafterHandleBack?: () => boolean }).__alDafterHandleBack?.() ?? false);
    expect(firstBack).toBe(true);
    await expect(page.locator('.section-lock-dialog')).toHaveCount(0);
    await expect(page.locator('.settings-modal')).toBeVisible();

    const secondBack = await page.evaluate(() => (window as unknown as { __alDafterHandleBack?: () => boolean }).__alDafterHandleBack?.() ?? false);
    expect(secondBack).toBe(true);
    await expect(page.locator('.settings-modal')).toHaveCount(0);

    expect(seeded.dbId).toBeTruthy();
    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
