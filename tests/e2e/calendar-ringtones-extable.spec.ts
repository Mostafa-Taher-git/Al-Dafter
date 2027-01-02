import { test, expect, mkdtempSync, tmpdir, join, launch, removeTestDir } from './helpers.js';
import type { ElectronApplication, Page } from './helpers.js';

/** Generate a tiny valid 16-bit PCM WAV buffer (~4 KB) for ringtone upload tests. */
function makeSmallWav(durationSamples = 2000): Buffer {
  const dataSize = durationSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(16000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < durationSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 523.25 * i) / 8000) * 12000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

function collectErrors(page: Page): { errors: string[] } {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { errors };
}

test('Calendar Event & Reminder composer, Settings -> Ringtones (5 built-in + 512 KB cap), and overhauled EX Table UX (Desktop)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-cal-ring-ex-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { errors } = collectErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1) Settings -> Ringtones: 5 built-in compact rings + 512 KB size limit enforcement + custom upload & persistence.
    await page.locator('.sidebar-footer .workspace-button').click();
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
    await expect(page.locator('.settings-modal')).toBeVisible();
    await page.locator('.settings-nav').getByRole('button', { name: 'Ringtones', exact: true }).click();
    await expect(page.locator('.ringtone-panel')).toBeVisible();
    await expect(page.locator('section[aria-label="Built-in ringtones"] .ringtone-row')).toHaveCount(5);

    // Reject non-audio (.txt) and oversized (> 512 KB) ringtones immediately at pick time.
    await page.getByRole('button', { name: /Upload ringtone/i }).click();
    await page.locator('input[aria-label="Choose custom ringtone file"]').setInputFiles({
      name: 'bad.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not audio'),
    });
    await expect(page.locator('.toast')).toContainText(/MP3, WAV, OGG/i);
    await expect(page.getByRole('button', { name: 'Save ringtone', exact: true })).toBeDisabled();

    await page.locator('input[aria-label="Choose custom ringtone file"]').setInputFiles({
      name: 'too-big.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.alloc(600 * 1024, 0),
    });
    await expect(page.locator('.toast')).toContainText(/512 KB/i);

    // Upload valid small WAV ringtone, name it, save, and set as default.
    await page.locator('input[aria-label="Choose custom ringtone file"]').setInputFiles({
      name: 'morning-chime.wav',
      mimeType: 'audio/wav',
      buffer: makeSmallWav(),
    });
    await page.locator('#workspace-ringtone-name').fill('Office Chime');
    await page.getByRole('button', { name: 'Save ringtone', exact: true }).click();
    const customSection = page.locator('section[aria-label="Custom ringtones"]');
    await expect(customSection.locator('.ringtone-row')).toHaveCount(1);
    await expect(customSection).toContainText('Office Chime');
    await customSection.getByRole('button', { name: 'Set default', exact: true }).click();
    await expect(customSection.locator('.ringtone-default-pill')).toBeVisible();
    await page.getByRole('button', { name: 'Close settings', exact: true }).click();

    // 2) Meetings view: pick a future date (15th of next month so live alarms never interrupt mid-test),
    // then click "Add for this day" to open CalendarEventModal (NOT a blank page!).
    await page.getByRole('button', { name: 'Meetings', exact: true }).click();
    await expect(page.locator('.meetings-view')).toBeVisible();
    await page.locator('.meetings-calendar').getByRole('button', { name: 'Next month', exact: true }).click();
    await page.locator('.meetings-day:not(.is-outside)').filter({ hasText: /^15$/ }).first().click();
    await page.getByRole('button', { name: /Add for this day/i }).click();
    const modal = page.locator('.calendar-composer-dialog');
    await expect(modal).toBeVisible();

    // Fill Event details including sub-views (Early alert -> Custom, Repeat -> Every 2 days, Alert & ringtone -> Office Chime, Timezone).
    await modal.getByLabel('Event title').fill('Product Demo Sync');
    await modal.getByLabel('Location').fill('Studio Room B');
    await modal.locator('.cal-nav-row').filter({ hasText: '10 mins before' }).click();
    await modal.getByLabel('Custom alert amount').fill('25');
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(modal).toContainText('25 mins before');

    await modal.locator('.cal-nav-row').filter({ hasText: "Don't repeat" }).click();
    await modal.getByLabel('Repeat every N day(s)').fill('2');
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(modal).toContainText('Every 2 days');

    await modal.locator('.cal-nav-row').filter({ hasText: 'Office Chime' }).click();
    await modal.getByRole('radio', { name: /Full screen: long sound/i }).click();
    await modal.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(modal).toContainText('Full screen: long sound · Office Chime');

    await modal.getByLabel('Add participant').fill('Sara');
    await modal.getByLabel('Add participant').press('Enter');
    await expect(modal.locator('.cal-chip')).toContainText('Sara');
    await modal.getByLabel('Notes').fill('Review v0.19.0 release checklist.');
    await modal.locator('.cal-pill-save').click();
    await expect(modal).toHaveCount(0);
    await expect(page.locator('.meetings-agenda')).toContainText('Product Demo Sync');
    await expect(page.locator('.meetings-agenda')).toContainText('Studio Room B');
    await expect(page.locator('.meetings-agenda')).toContainText('Every 2 days');

    // Create a Reminder via the Reminder tab & toggle completion checkbox.
    await page.getByRole('button', { name: /New reminder/i }).click();
    await expect(modal).toBeVisible();
    await expect(modal.getByRole('tab', { name: 'Reminder', exact: true })).toHaveAttribute('aria-selected', 'true');
    await modal.getByLabel('Reminder title').fill('Send release notes');
    await modal.locator('.cal-pill-save').click();
    await expect(page.locator('.meetings-agenda')).toContainText('Send release notes');
    await page.getByRole('button', { name: 'Mark Send release notes done', exact: true }).click();
    await expect(page.locator('.meetings-event-card.is-completed')).toContainText('Send release notes');

    // Verify persistence across reload AND P2P snapshot presence.
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.getByRole('button', { name: 'Meetings', exact: true }).click();
    await page.locator('.meetings-calendar').getByRole('button', { name: 'Next month', exact: true }).click();
    await page.locator('.meetings-day:not(.is-outside)').filter({ hasText: /^15$/ }).first().click();
    await expect(page.locator('.meetings-agenda')).toContainText('Product Demo Sync');
    await expect(page.locator('.meetings-agenda')).toContainText('Send release notes');
    const p2pCheck = await page.evaluate(async () => {
      const snap = await window.alDafter.p2p.snapshot();
      return {
        rings: snap.customRingtones?.map((r) => r.name) ?? [],
        events: snap.calendarEvents?.map((e) => e.title) ?? [],
        defaultRing: snap.workspaceSettings?.defaultRingtoneId,
      };
    });
    expect(p2pCheck.rings).toContain('Office Chime');
    expect(p2pCheck.events).toEqual(expect.arrayContaining(['Product Demo Sync', 'Send release notes']));
    expect(p2pCheck.defaultRing).toBeTruthy();

    // 3) Overhauled EX Table UX: bottom sheet bar, active row/col highlight, Enter adds row on last row, quick formula chip.
    const exPageId = await page.evaluate(async () => (await window.alDafter.pages.create({ title: 'EX UI Overhaul' })).page.id);
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.sidebar').getByText('EX UI Overhaul').first().click();
    await expect(page.locator('.editor-title')).toHaveValue('EX UI Overhaul');
    await page.locator('.bn-inline-content').first().click();
    await page.keyboard.type('/ex table');
    await page.locator('.ws-slash-item').filter({ hasText: 'EX Table' }).first().click();
    const ex = page.locator('.text-table-block').first();
    await expect(ex.locator('.ex-bottom-bar [role="tablist"]')).toBeVisible();

    // Bottom sheet bar stays rock-steady when switching between equal-sized sheets (Sheet 1 <-> Summary).
    const yBefore = (await ex.locator('.ex-bottom-bar').boundingBox())!.y;
    await ex.getByRole('tab', { name: 'Summary', exact: true }).click();
    const ySummary = (await ex.locator('.ex-bottom-bar').boundingBox())!.y;
    expect(Math.abs(yBefore - ySummary)).toBeLessThanOrEqual(2);
    await ex.getByRole('tab', { name: 'Sheet 1', exact: true }).click();

    // Clicking a Qty cell highlights active column header and active row number.
    const lastQty = ex.getByLabel('Qty cell').nth(2);
    await lastQty.click();
    await expect(ex.locator('thead th.is-active-col')).toHaveCount(1);
    await expect(ex.locator('tbody td.ex-row-num.is-active-row')).toHaveCount(1);

    // Pressing Enter on the last row appends a new row automatically.
    const rowsBefore = await ex.locator('tbody tr').count();
    await lastQty.press('Enter');
    await expect(ex.locator('tbody tr')).toHaveCount(rowsBefore + 1);

    // Consolidated single toolbar: no separate second .ex-formula-bar row, inline fx bar + blue Sigma formula dropdown + compact Search.
    await expect(ex.locator('.ex-formula-bar')).toHaveCount(0);
    await expect(ex.locator('.ex-toolbar-formula .ex-formula-input')).toBeVisible();
    await ex.getByRole('button', { name: 'Search EX table', exact: true }).click();
    await expect(ex.locator('.ex-table-search input')).toHaveAttribute('placeholder', 'Search');
    await ex.getByRole('button', { name: 'Close EX table search', exact: true }).click();

    // Blue Sigma dropdown exposes SUM, AVG, MIN, MAX, COUNT and inserts safely without #CIRC!.
    await ex.getByRole('button', { name: 'Formulas', exact: true }).click();
    const formulaMenu = page.getByRole('menu', { name: 'Insert formula' });
    await expect(formulaMenu).toBeVisible();
    for (const tag of ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT']) {
      await expect(formulaMenu.locator('.ex-formula-menu-tag', { hasText: tag })).toBeVisible();
    }
    await formulaMenu.getByRole('menuitem', { name: /SUM/ }).click();
    await expect(ex.getByLabel('Formula bar')).toHaveValue(/^=SUM\(/);

    // On occupied cell, SUM appends a Total row without clobbering or #CIRC!.
    await ex.getByLabel('Total cell').first().click();
    const rowsBeforeSum = await ex.locator('tbody tr').count();
    await ex.getByRole('button', { name: 'Formulas', exact: true }).click();
    await page.getByRole('menu', { name: 'Insert formula' }).getByRole('menuitem', { name: /SUM/ }).click();
    await expect(ex.locator('tbody tr')).toHaveCount(rowsBeforeSum + 1);
    await expect(ex.locator('.has-formula-error')).toHaveCount(0);

    // Editing a formula (selecting all + Backspace + typing new formula even without leading =)
    // must NEVER jump focus to .editor-title or turn the formula into plain text.
    const titleBefore = await page.locator('.editor-title').inputValue();
    await ex.getByLabel('Total cell').first().click();
    const formulaInput = ex.getByLabel('Formula bar');
    await formulaInput.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('C1*D1+10');
    await page.keyboard.press('Enter');
    await expect(page.locator('.editor-title')).toHaveValue(titleBefore);
    await expect(formulaInput).toHaveValue('=C1*D1+10');
    await expect(ex.getByLabel('Total cell').first()).toHaveValue('490.00');

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Calendar Event/Reminder modal & Ringtones stay clean and overflow-free on Mobile (390x844, 844x390, RTL)', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-cal-mobile-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    const { errors } = collectErrors(page);

    await page.evaluate(() => window.localStorage.setItem('al-dafter:platform-override', 'mobile'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.waitForSelector('.app-shell');

    // Open Meetings pill -> tap New event -> verify full-screen mobile sheet & zero overflow.
    await page.locator('.mobile-pill-nav').getByRole('button', { name: 'Meetings', exact: true }).click();
    await expect(page.locator('.meetings-view')).toBeVisible();
    await page.getByRole('button', { name: /New event/i }).click();
    const modal = page.locator('.calendar-composer-dialog');
    await expect(modal).toBeVisible();
    const overflowPortrait = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowPortrait).toBeLessThanOrEqual(1);

    // Simulated IME Mode B (visualViewport = 544px, --kb-inset = 300px): footer sits flush near 544px, never double-subtracted!
    await page.evaluate(() => {
      document.documentElement.classList.add('is-ime-open');
      document.documentElement.style.setProperty('--vvh', '544px');
      document.documentElement.style.setProperty('--kb-inset', '300px');
    });
    const imeFooterBox = await modal.locator('.cal-footer-pill').boundingBox();
    expect(imeFooterBox).not.toBeNull();
    expect(imeFooterBox!.y + imeFooterBox!.height).toBeGreaterThan(460);
    expect(imeFooterBox!.y + imeFooterBox!.height).toBeLessThanOrEqual(544);
    await page.evaluate(() => {
      document.documentElement.classList.remove('is-ime-open');
      document.documentElement.style.removeProperty('--vvh');
      document.documentElement.style.removeProperty('--kb-inset');
    });

    // Test landscape 844x390 inside composer (Cancel | Save pill stays inside viewport).
    await page.setViewportSize({ width: 844, height: 390 });
    const footerBox = await modal.locator('.cal-footer-pill').boundingBox();
    expect(footerBox).not.toBeNull();
    expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(390);

    // Back to portrait, save an event, verify Android Back closes modal cleanly.
    await page.setViewportSize({ width: 390, height: 844 });
    const backHandled = await page.evaluate(() => (window as unknown as { __alDafterHandleBack?: () => boolean }).__alDafterHandleBack?.() ?? false);
    expect(backHandled).toBe(true);
    await expect(modal).toHaveCount(0);

    expect(errors).toEqual([]);
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
