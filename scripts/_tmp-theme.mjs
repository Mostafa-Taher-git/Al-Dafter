import { chromium } from '@playwright/test';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
await page.bringToFront(); await page.waitForTimeout(500);
const d = await page.evaluate(() => {
  const el = document.querySelector('.notion-light-theme, .notion-dark-theme, [class*="theme"]');
  if (!el) return { error: 'no theme element' };
  const cs = getComputedStyle(el);
  const vars = {};
  for (const p of cs) if (p.startsWith('--')) vars[p] = cs.getPropertyValue(p).trim();
  return { cls: String(el.className).slice(0, 120), color: cs.color, bg: cs.backgroundColor, font: cs.fontFamily, vars };
});
console.log(JSON.stringify(d, null, 1).slice(0, 3000));
process.exit(0);
