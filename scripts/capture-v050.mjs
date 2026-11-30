/* eslint-disable no-console */
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const OUT = process.env.V050_SHOT_DIR ?? join(tmpdir(), 'v050-shots');
mkdirSync(OUT, { recursive: true });
delete process.env.ELECTRON_RUN_AS_NODE;
const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-v050-'));
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir } });
const page = await app.firstWindow();
await page.waitForLoadState('domcontentloaded');
await page.locator('.app-shell').waitFor({ state: 'visible' });

async function shot(name) { await page.screenshot({ path: join(OUT, `${name}.png`) }); }

for (const size of [{ name: '1280', width: 1280, height: 800 }, { name: '1440', width: 1440, height: 900 }]) {
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.waitForTimeout(300);

  // Home + sidebar top
  await page.getByRole('button', { name: 'Home', exact: true }).first().click();
  await page.waitForTimeout(300);
  await shot(`home-${size.name}`);

  // New blank page
  await page.getByRole('button', { name: 'New page', exact: true }).first().click();
  await page.waitForTimeout(700);
  const title = page.locator('.editor-title');
  if (await title.count()) { await title.fill('Untitled'); await title.press('Tab'); }
  await page.waitForTimeout(500);
  await shot(`new-page-${size.name}`);

  // Comments + block row
  await page.locator('.editor-title').hover();
  await page.getByRole('button', { name: 'Add comment', exact: true }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  const composer = page.getByLabel('Add a comment');
  if (await composer.count()) { await composer.fill('Layout check comment'); await composer.press('Control+Enter'); }
  await page.waitForTimeout(500);
  await shot(`comments-${size.name}`);

  // Page with cover + icon + hover actions
  const ids = await page.evaluate(async () => {
    const p = await window.alDafter.pages.create({ title: 'Cover and comments', icon: '🎨' });
    await window.alDafter.pages.update(p.page.id, { cover: '/covers/graphic-design.jpg' });
    await window.alDafter.blocks.insert(p.page.id, [{ kind: 'paragraph', content: '<p>Body text below the header.</p>' }]);
    await window.alDafter.comments.add(p.page.id, 'A comment above the blocks.');
    return { id: p.page.id };
  });
  await page.reload(); await page.waitForTimeout(400);
  await page.locator('button[title="Cover and comments"]').first().click();
  await page.waitForTimeout(700);
  await page.locator('.editor-title').hover();
  await page.locator('.editor-header').hover();
  await page.waitForTimeout(500);
  await shot(`cover-actions-${size.name}`);

  // Emoji picker with recent
  await page.evaluate(() => localStorage.setItem('al-dafter-recent-icons', JSON.stringify(['asset:c94be03d2058d2fc131f02c5a1234567890', '🚀', '🎨'])));
  await page.getByRole('button', { name: 'Change page icon' }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  await shot(`emoji-${size.name}`);
  await page.keyboard.press('Escape');

  // Database table + add view + board
  const dbIds = await page.evaluate(async () => {
    const dbPage = await window.alDafter.pages.create({ title: 'All tasks QA', icon: '✅' });
    const db = await window.alDafter.databases.create({
      name: 'All tasks QA', pageId: dbPage.page.id,
      columns: [
        { id: 'title', name: 'Task', type: 'text', width: 280 },
        { id: 'status', name: 'Status', type: 'status', width: 200, options: ['Not started', 'In progress', 'Done'] },
        { id: 'due', name: 'Due', type: 'date', width: 180 },
        { id: 'done', name: 'Done', type: 'checkbox', width: 120 },
      ],
    });
    for (const [task, status, due] of [['Manipulation', 'In progress', '2026-11-30'], ['Number of logos', 'In progress', ''], ['Retouch', 'Done', '2026-12-04'], ['Total of Design', 'Not started', '']]) {
      await window.alDafter.databaseRows.add(db.id, { title: task, status, due, done: status === 'Done' });
    }
    return { pageId: dbPage.page.id };
  });
  await page.reload(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'All tasks QA', exact: true }).first().click();
  await page.waitForTimeout(600);
  await shot(`database-${size.name}`);
  await page.getByRole('button', { name: 'Add view' }).click().catch(() => undefined);
  await page.waitForTimeout(300);
  await shot(`add-view-${size.name}`);
  await page.getByRole('button', { name: 'Add board view' }).click().catch(() => undefined);
  await page.waitForTimeout(700);
  await shot(`board-${size.name}`);

  // Meetings
  await page.getByRole('button', { name: 'Meetings', exact: true }).click().catch(() => undefined);
  await page.waitForTimeout(500);
  await shot(`meetings-${size.name}`);

  // Reset to home for next size
  await page.getByRole('button', { name: 'Home', exact: true }).first().click().catch(() => undefined);
  await page.waitForTimeout(200);
}

await app.close();
console.log(`v0.5 screenshots -> ${OUT}`);
