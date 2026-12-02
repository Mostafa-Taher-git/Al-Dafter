import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const cases = [
  { name: 'heading1-space', keys: ['#', ' '] },
  { name: 'heading2-space', keys: ['#', '#', ' '] },
  { name: 'heading3-space', keys: ['#', '#', '#', ' '] },
  { name: 'bulleted-space', keys: ['-', ' '] },
  { name: 'star-bullet-space', keys: ['*', ' '] },
  { name: 'plus-bullet-space', keys: ['+', ' '] },
  { name: 'numbered-space', keys: ['1', '.', ' '] },
  { name: 'todo-space', keys: ['[', ']', ' '] },
  { name: 'quote-space', keys: ['>', ' '] },
  { name: 'divider-space', keys: ['-', '-', '-', ' '] },
  { name: 'code-backticks', keys: ['`', '`', '`', ' '] },
  { name: 'quote-double', keys: ['"', ' '] },
];
mkdirSync('.parity/ref/behaviour', { recursive: true });
const target = process.argv[2] ?? 'aldafter';
const result = { target, cases: [] };
if (target === 'aldafter') {
  const { _electron: electron } = await import('@playwright/test');
  delete process.env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ args: ['out/main/index.js'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: `C:/Users/Sultan/AppData/Local/Temp/al-dafter-behaviour-${Date.now()}` } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });
  for (const c of cases) {
    try {
      await page.getByRole('button', { name: 'New page' }).first().click();
      await page.waitForTimeout(300);
      await page.locator('.editor-title').press('Enter');
      await page.waitForTimeout(500);
      for (const k of c.keys) await page.keyboard.press(k === ' ' ? 'Space' : k);
      await page.waitForTimeout(200);
      const html = await page.locator('.page-block').first().innerHTML();
      result.cases.push({ name: c.name, html: html.slice(0, 600) });
    } catch (e) { result.cases.push({ name: c.name, error: e.message.slice(0, 120) }); }
  }
  await app.close();
} else {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
  const ctx = browser.contexts()[0];
  const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
  await page.bringToFront();
  for (const c of cases) {
    try {
      await page.getByRole('button', { name: 'New page' }).first().click();
      await page.waitForTimeout(900);
      const title = page.locator('h1[contenteditable="true"]').first();
      await title.click();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      for (const k of c.keys) await page.keyboard.press(k === ' ' ? 'Space' : k);
      await page.waitForTimeout(200);
      const html = await page.locator('.notion-page-content [data-block-id]').first().innerHTML();
      result.cases.push({ name: c.name, html: html.slice(0, 600) });
    } catch (e) { result.cases.push({ name: c.name, error: e.message.slice(0, 120) }); }
  }
}
writeFileSync(`.parity/ref/behaviour/${target}.json`, JSON.stringify(result, null, 1));
console.log('behaviour cases', result.cases?.length ?? 0, target);
