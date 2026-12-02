import { _electron as electron } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { config, ensureDir, runScenario, scenarioName } from './lib.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const out = '.parity/out';
ensureDir(out);
const dataDir = process.env.AL_DAFTER_DATA_DIR || 'C:/Users/Sultan/AppData/Local/Temp/al-dafter-parity';
const app = await electron.launch({ args: ['out/main/index.js'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir } });
const page = await app.firstWindow();
await page.waitForLoadState('domcontentloaded');
await page.locator('.app-shell').waitFor({ state: 'visible' });
await page.evaluate(async () => { await window.alDafter.settings.merge('app-settings', { theme: 'light' }, {}); });
await page.reload();
await page.locator('.app-shell').waitFor({ state: 'visible' });
const adapter = {
  selectors: { '[aria-label="Hide sidebar"]': '[aria-label="Hide sidebar"]', '[aria-label="Pin sidebar open"]': '[aria-label="Pin sidebar open"]' },
  async newPage(p) { await p.getByRole('button', { name: 'New page' }).first().click(); await p.waitForTimeout(600); },
  async setTitle(p, text) { await p.locator('.editor-title').fill(text); },
  async collapseSidebar(p) { await p.locator('[aria-label="Hide sidebar"]').click(); },
  async hoverPeek(p) { await p.mouse.move(4, 300); },
  async hoverTableRow(p) { const row = p.locator('tbody tr[data-row-id]').first(); if (await row.count()) await row.hover({ force: true }); },
};
const manifest = [];
for (const viewport of config.viewports) {
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.waitForTimeout(400);
  for (const scenario of config.scenarios) {
    try {
      await page.reload();
      await page.locator('.app-shell').waitFor({ state: 'visible' });
      const collapsed = await page.evaluate(() => Boolean(document.querySelector('.sidebar')?.classList.contains('is-collapsed')));
      if (collapsed) {
        const pin = page.locator('[aria-label="Pin sidebar open"]');
        if (await pin.count()) await pin.click({ force: true });
        else await page.keyboard.press('Control+Backslash');
      }
      await page.waitForTimeout(700);
      await runScenario(page, scenario, adapter);
      const name = scenarioName(scenario, viewport);
      await page.screenshot({ path: `${out}/${name}.png` });
      manifest.push({ name, viewport: viewport.name, scenario: scenario.name, source: 'aldafter' });
      console.log('captured', name);
    } catch (error) {
      console.log('FAILED', scenario.name, error.message.slice(0, 100));
      manifest.push({ name: scenario.name, viewport: viewport.name, error: error.message.slice(0, 120) });
    }
  }
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 1));
await app.close();
process.exit(0);
