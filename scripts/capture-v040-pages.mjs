/* eslint-disable no-console */
// Scenario screenshots for visual QA. Writes outside the repo.
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const OUT = process.env.V040_SHOT_DIR ?? join(tmpdir(), 'v040-shots');
mkdirSync(OUT, { recursive: true });

async function launch(extraEnv = {}) {
  delete process.env.ELECTRON_RUN_AS_NODE;
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-shots2-'));
  const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ...extraEnv } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });
  return { app, page, dataDir };
}

async function main() {
  const { app, page } = await launch();
  await page.setViewportSize({ width: 1280, height: 800 });

  // Create a rich scratch page through the local API.
  const ids = await page.evaluate(async () => {
    const api = window.alDafter;
    const parent = await api.pages.create({ title: 'Design system', icon: '🎨' });
    await api.pages.update(parent.page.id, { cover: '/covers/graphic-design.jpg', coverPosition: 'center 50%' });
    const child = await api.pages.create({ title: 'Foundations', icon: '📐', parentId: parent.page.id });
    await api.blocks.insert(parent.page.id, [
      { kind: 'heading2', content: '<p>Overview</p>' },
      { kind: 'paragraph', content: '<p>This page verifies the Notion-style page header, unified scroll and inline subpages.</p>' },
      { kind: 'page', data: { pageId: child.page.id } },
      { kind: 'checklist', content: '<p>Cover + icon geometry</p>', checked: true },
      { kind: 'callout', content: '<p>Tokens are stored locally.</p>', data: { icon: '💡' } },
    ]);
    await api.blocks.insert(child.page.id, [{ kind: 'paragraph', content: '<p>Foundations content for the hover preview.</p>' }]);
    const longBlocks = Array.from({ length: 18 }, (_, index) => ({ kind: 'paragraph', content: `<p>Scroll verification paragraph ${index + 1}: cover, icon, title and blocks move as one sheet.</p>` }));
    await api.blocks.insert(parent.page.id, longBlocks);
    const dbPage = await api.pages.create({ title: 'All tasks', icon: '✅' });
    const db = await api.databases.create({
      name: 'All tasks', pageId: dbPage.page.id,
      columns: [
        { id: 'title', name: 'Task', type: 'text', width: 280 },
        { id: 'status', name: 'Status', type: 'status', width: 200, options: ['Not started', 'In progress', 'Done'] },
        { id: 'due', name: 'Due', type: 'date', width: 180 },
        { id: 'done', name: 'Done', type: 'checkbox', width: 120 },
      ],
    });
    await api.databaseRows.add(db.id, { title: 'Manipulation', status: 'In progress', due: '2026-11-30', done: false });
    await api.databaseRows.add(db.id, { title: 'Number of logos', status: 'In progress', due: '', done: false });
    await api.databaseRows.add(db.id, { title: 'Retouch', status: 'Done', due: '2026-12-04', done: true });
    await api.databaseRows.add(db.id, { title: 'Total of Design', status: 'Not started', due: '', done: false });
    return { parent: parent.page.id, child: child.page.id, dbPage: dbPage.page.id };
  });
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });

  const openPage = async (id) => {
    await page.evaluate(async (pageId) => {
      window.location.hash = `#page=${pageId}`;
    }, id);
    await page.waitForTimeout(600);
  };

  // Page header with cover + icon.
  await page.locator(`button[title="Design system"]`).first().click().catch(async () => {
    await page.evaluate(async (id) => { window.location.hash = `#page=${id}`; }, ids.parent);
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, 'p1-page-cover-1280.png') });
  await page.locator('.main-scroll').evaluate((el) => { el.scrollTop = 240; });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, 'p2-page-scrolled-1280.png') });
  await page.locator('.main-scroll').evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(200);

  // Icon picker.
  await page.getByRole('button', { name: 'Change page icon' }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'p3-icon-picker-1280.png') });
  await page.getByRole('tab', { name: 'Custom', exact: true }).click().catch(() => undefined);
  await page.waitForTimeout(200);
  await page.screenshot({ path: join(OUT, 'p4-icon-picker-custom-1280.png') });
  await page.keyboard.press('Escape').catch(() => undefined);

  // Cover gallery.
  await page.locator('.page-cover').hover().catch(() => undefined);
  await page.getByRole('button', { name: 'Change', exact: true }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(OUT, 'p5-cover-gallery-1280.png') });
  await page.keyboard.press('Escape').catch(() => undefined);

  // More page actions.
  await page.getByRole('button', { name: 'More page actions' }).click().catch(() => undefined);
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, 'p6-page-menu-1280.png') });
  await page.keyboard.press('Escape').catch(() => undefined);

  // Inline subpage hover preview.
  await page.locator('.inline-page-block').first().hover().catch(() => undefined);
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, 'p7-page-preview-1280.png') });

  // Database page + cells.
  await page.getByRole('button', { name: 'All tasks', exact: true }).first().click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(OUT, 'p8-database-table-1280.png') });
  await page.locator('.data-table tbody tr').first().locator('.database-status').first().click().catch(() => undefined);
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, 'p9-database-status-1280.png') });
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.locator('.data-table tbody tr').first().locator('.database-date-trigger').first().click().catch(() => undefined);
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(OUT, 'p10-database-date-1280.png') });

  await app.close();

  // Toast: failed settings save lands bottom-center above everything.
  const second = await launch({ AL_DAFTER_TEST_FAIL_SETTINGS_ONCE: '1' });
  await second.page.setViewportSize({ width: 1280, height: 800 });
  await second.page.evaluate(() => history.replaceState(null, '', '?settings-failure-test'));
  await second.page.locator('.workspace-button').click();
  await second.page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
  await second.page.locator('.settings-modal').waitFor({ state: 'visible' });
  await second.page.getByRole('button', { name: 'Profile & local', exact: true }).click();
  await second.page.getByLabel('Preferred name').fill('Mostafa Taher');
  await second.page.getByLabel('Preferred name').press('Tab');
  await second.page.waitForTimeout(700);
  await second.page.screenshot({ path: join(OUT, 'p11-toast-1280.png') });
  await second.app.close();

  console.log(`scenario screenshots -> ${OUT}`);
}

main().catch((error) => { console.error(error); process.exit(1); });
