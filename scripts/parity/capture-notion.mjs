import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { config, ensureDir, runScenario, scenarioName } from './lib.mjs';

const out = '.parity/ref';
ensureDir(out);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('app.notion.com')) ?? ctx.pages()[0];
await page.bringToFront();
const cdp = await ctx.newCDPSession(page);
const adapter = {
  selectors: { '[aria-label="Hide sidebar"]': '[aria-label="Hide sidebar"]', '[aria-label="Pin sidebar open"]': '[aria-label="Open sidebar"]' },
  async newPage(p) {
    const before = await p.evaluate(() => [...document.querySelectorAll('a[href*="/p/"]')].length);
    await p.getByRole('button', { name: 'New page' }).first().click();
    await p.waitForTimeout(700);
    const after = await p.evaluate(() => [...document.querySelectorAll('a[href*="/p/"]')].length);
    if (after === before) await p.goto('https://app.notion.com/new', { waitUntil: 'domcontentloaded' }).catch(() => {});
  },
  async setTitle(p, text) {
    const title = p.locator('h1[contenteditable="true"]').first();
    await title.click();
    await p.keyboard.type(text);
  },
  async collapseSidebar(p) { await p.keyboard.press('Control+Backslash'); },
  async hoverPeek(p) { await p.mouse.move(4, 300); },
  async hoverTableRow(p) {
    const row = p.locator('[class*="table-view-cell"], [role="row"]').first();
    if (await row.count()) await row.hover({ force: true });
  },
};
const manifest = [];
for (const viewport of config.viewports) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: viewport.width, height: viewport.height, deviceScaleFactor: 1, mobile: false });
  await page.waitForTimeout(500);
  for (const scenario of config.scenarios) {
    try {
      await page.goto('https://app.notion.com/library/private?spaceId=213fdf2ba8a447cc8fc027dcea28c74f', { waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(900);
      await runScenario(page, scenario, adapter);
      const name = scenarioName(scenario, viewport);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(`${out}/${name}.png`, Buffer.from(data, 'base64'));
      manifest.push({ name, viewport: viewport.name, scenario: scenario.name, source: 'notion' });
      console.log('captured', name);
    } catch (error) {
      console.log('FAILED', scenario.name, error.message.slice(0, 100));
      manifest.push({ name: scenario.name, viewport: viewport.name, error: error.message.slice(0, 120) });
    }
  }
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 1));
await cdp.send('Emulation.clearDeviceMetricsOverride');
process.exit(0);
