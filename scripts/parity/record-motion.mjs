import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
const out = '.parity/ref/motion';
mkdirSync(out, { recursive: true });
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
await page.bringToFront();
await page.waitForTimeout(500);
const selectors = ['.notion-topbar', '.notion-sidebar-container', '[role="dialog"]', '[role="menu"]', '[class*="peek"]', '[class*="popover"]', 'button'];
const data = await page.evaluate((sels) => sels.map((sel) => {
  const el = document.querySelector(sel);
  if (!el) return { selector: sel, missing: true };
  const cs = getComputedStyle(el);
  return {
    selector: sel,
    transitionDuration: cs.transitionDuration,
    transitionTimingFunction: cs.transitionTimingFunction,
    transitionDelay: cs.transitionDelay,
    animations: el.getAnimations().map((a) => ({ duration: a.effect?.getTiming().duration, easing: a.effect?.getTiming().easing, delay: a.effect?.getTiming().delay })),
  };
}), selectors);
writeFileSync(`${out}/notion-motion.json`, JSON.stringify({ capturedAt: new Date().toISOString(), elements: data }, null, 1));
console.log('motion records', data.filter((d) => !d.missing).length);
process.exit(0);
