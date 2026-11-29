import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-smoke-'));
const app = await electron.launch({
  args: ['.'],
  cwd: process.cwd(),
  env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir },
});
app.process().stderr?.on('data', (chunk) => process.stderr.write(`[electron] ${chunk}`));
app.process().stdout?.on('data', (chunk) => process.stdout.write(`[electron] ${chunk}`));

try {
  const page = await app.firstWindow();
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForSelector('.app-shell', { timeout: 15000 });
  await page.waitForSelector('.editor-page', { timeout: 15000 });
  await page.waitForSelector('.page-tree-row');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: 'test-results/al-dafter-1440.png', fullPage: true });

  await page.locator('.page-tree-row').filter({ hasText: 'Notes & drafts' }).locator('.tree-page-link').click();
  await page.waitForSelector('.board-view');
  await page.screenshot({ path: 'test-results/al-dafter-board.png', fullPage: true });

  await page.locator('.page-tree-row').filter({ hasText: 'Studue Web' }).locator('.tree-page-link').click();
  await page.waitForSelector('.gallery-view');
  await page.screenshot({ path: 'test-results/al-dafter-gallery.png', fullPage: true });

  await page.locator('.page-tree-row').filter({ hasText: 'New page' }).locator('.tree-page-link').click();
  await page.waitForSelector('.editor-page.is-blank');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: 'test-results/al-dafter-390.png', fullPage: true });

  console.log(JSON.stringify({
    title: await page.title(),
    direction: await page.locator('html').getAttribute('dir'),
    pages: await page.locator('.page-tree-row').count(),
    errors,
  }, null, 2));
} finally {
  await app.close();
  rmSync(dataDir, { recursive: true, force: true });
}
