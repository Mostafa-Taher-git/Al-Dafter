import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = '.parity/ref/tokens';
mkdirSync(out, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
await page.bringToFront();
await page.waitForTimeout(600);
const version = (await ctx.browser().version?.()) ?? '7.44.1';
for (const theme of ['dark', 'light']) {
  await page.evaluate((t) => {
    document.documentElement.classList.remove('notion-light-theme', 'notion-dark-theme');
    document.documentElement.classList.add(t === 'light' ? 'notion-light-theme' : 'notion-dark-theme');
  }, theme);
  await page.waitForTimeout(500);
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const bs = getComputedStyle(document.body);
    const vars = {};
    for (const sheet of document.styleSheets) {
      try { for (const rule of sheet.cssRules) {
        if (rule.cssText?.includes('--') && (rule.selectorText === ':root' || rule.selectorText === 'body')) {
          for (const p of rule.style) if (p.startsWith('--')) vars[p] = rule.style.getPropertyValue(p).trim();
        }
      } } catch { /* cross-origin sheet */ }
    }
    for (const prop of cs) if (prop.startsWith('--')) vars[prop] = cs.getPropertyValue(prop).trim();
    const sample = document.querySelector('h1[contenteditable="true"], .notion-page-content') ?? document.body;
    const sampleStyle = getComputedStyle(sample);
    const pick = (s) => ({
      fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight,
      lineHeight: s.lineHeight, color: s.color, backgroundColor: s.backgroundColor,
      borderRadius: s.borderRadius, boxShadow: s.boxShadow,
    });
    return { variables: vars, root: pick(cs), body: pick(bs), sample: pick(sampleStyle), scrollbar: { width: cs.scrollbarWidth || bs.scrollbarWidth } };
  });
  writeFileSync(`${out}/notion-${theme}.json`, JSON.stringify({ theme, notionVersion: version, capturedAt: new Date().toISOString(), ...tokens }, null, 1));
  console.log('tokens', theme, Object.keys(tokens.variables).length);
}
process.exit(0);
