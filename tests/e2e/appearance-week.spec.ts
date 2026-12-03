import { test, expect, mkdtempSync, rmSync, tmpdir, join, launch, openSettings, removeTestDir } from './helpers.js';
import type { ElectronApplication } from './helpers.js';

// A→Z sweep, Letter A — Account settings (help/account-settings):
// appearance "Use system setting", "Start week on Monday", profile photo.

const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

async function firstPickerDayNumber(page: import('@playwright/test').Page): Promise<{ number: number; label: string }> {
  const label = (await page.locator('.date-cell-popover-header strong').textContent())?.trim() ?? '';
  const [monthName, yearText] = label.split(' ');
  const month = MONTH_NAMES.indexOf(monthName);
  const year = Number(yearText);
  expect(month, `parsed month from "${label}"`).toBeGreaterThanOrEqual(0);
  const number = Number((await page.locator('.date-cell-day').first().textContent())?.trim());
  expect(Number.isFinite(number)).toBe(true);
  return { number, label: `${year}-${month}` };
}

function expectedFirstCell(year: number, month: number, onMonday: boolean): number {
  const first = new Date(year, month, 1);
  const offset = onMonday ? (first.getDay() + 6) % 7 : first.getDay();
  return new Date(year, month, 1 - offset).getDate();
}

test('Appearance includes Use system setting and follows the OS color scheme', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    const systemButton = page.getByRole('button', { name: 'System', exact: true });
    await expect(systemButton).toHaveAttribute('aria-pressed', 'false');

    await page.emulateMedia({ colorScheme: 'dark' });
    await systemButton.click();
    await expect(systemButton).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');

    // Ctrl+Shift+L flips to an explicit theme even while following the system.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+L');
    await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark');
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Start week on Monday reorders the date picker week', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await page.evaluate(async () => {
      const database = await window.alDafter.databases.create({
        name: 'Week start DB', pageId: null, viewType: 'table',
        columns: [
          { id: 'title', name: 'Name', type: 'text', width: 220 },
          { id: 'date', name: 'Date', type: 'date', width: 180 },
        ],
      });
      await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', date: '' });
    });
    await page.reload();
    await page.waitForSelector('.app-shell');
    await page.locator('.database-row').filter({ hasText: 'Week start DB' }).click();
    await expect(page.locator('.data-table')).toBeVisible();

    // Baseline (default): Sunday-first picker.
    await page.locator('.database-date-trigger').first().click();
    await expect(page.locator('.date-cell-popover')).toBeVisible();
    await expect(page.locator('.date-cell-weekday').first()).toHaveText('Su');
    const sunday = await firstPickerDayNumber(page);
    const [sundayYear, sundayMonth] = sunday.label.split('-').map(Number);
    expect(sunday.number).toBe(expectedFirstCell(sundayYear, sundayMonth, false));
    await page.locator('.database-date-trigger').first().click();
    await expect(page.locator('.date-cell-popover')).toHaveCount(0);

    await openSettings(page);
    await page.getByRole('button', { name: 'Preferences', exact: true }).click();
    await page.getByRole('switch', { name: 'Start week on Monday' }).click();
    await expect(page.getByRole('switch', { name: 'Start week on Monday' })).toHaveAttribute('aria-checked', 'true');
    await page.getByRole('button', { name: 'Close settings' }).click();

    await page.locator('.database-date-trigger').first().click();
    await expect(page.locator('.date-cell-weekday').first()).toHaveText('Mo');
    await expect(page.locator('.date-cell-weekday').last()).toHaveText('Su');
    const monday = await firstPickerDayNumber(page);
    const [mondayYear, mondayMonth] = monday.label.split('-').map(Number);
    expect(monday.number).toBe(expectedFirstCell(mondayYear, mondayMonth, true));
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});

test('Profile photo can be set from Settings → Your profile', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-e2e-'));
  let app: ElectronApplication | undefined;
  try {
    const launched = await launch(dataDir);
    app = launched.app;
    const page = launched.page;
    await openSettings(page);
    await page.getByRole('button', { name: 'Profile & local', exact: true }).click();
    await expect(page.locator('.profile-settings-row .profile-avatar').first()).toBeVisible();
    await expect(page.locator('.profile-settings-row img.profile-avatar')).toHaveCount(0);

    await page.getByLabel('Choose profile photo').setInputFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: PIXEL_PNG });
    await expect(page.locator('.profile-settings-row img.profile-avatar')).toBeVisible();
    await expect(page.getByText('Profile photo updated.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change photo', exact: true })).toBeVisible();

    // The photo also shows in the settings navigation identity row.
    await expect(page.locator('.settings-nav-profile img.profile-avatar')).toBeVisible();

    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('.profile-settings-row img.profile-avatar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add photo', exact: true })).toBeVisible();
  } finally {
    await app?.close();
    removeTestDir(dataDir);
  }
});
