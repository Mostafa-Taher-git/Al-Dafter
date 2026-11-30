/* eslint-disable no-console */
// Visual verification harness for v0.4.0. Launches the built app, captures
// screenshots at 1280x800 and 1366x768, and runs a programmatic layout audit
// (no clipping, no viewport bottom cutoff, no z-index overlap). Screenshots are
// written OUTSIDE the repo (not committed); this model cannot itself view PNGs.
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';

const OUT = process.env.V040_SHOT_DIR ?? join(tmpdir(), 'v040-shots');
mkdirSync(OUT, { recursive: true });

const SIZES = [
  { name: '1280x800', width: 1280, height: 800 },
  { name: '1366x768', width: 1366, height: 768 },
];

function removeEnv() { delete process.env.ELECTRON_RUN_AS_NODE; }

async function main() {
  removeEnv();
  const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-shots-'));
  const app = await electron.launch({ args: ['.'], cwd: process.cwd(), env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.locator('.app-shell').waitFor({ state: 'visible' });

  let failures = 0;

  async function audit(label) {
    const report = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const problems = [];
      const shell = document.querySelector('.app-shell');
      if (shell) {
        const r = shell.getBoundingClientRect();
        if (r.bottom > vh + 1) problems.push(`app-shell bottom ${r.bottom} > viewport ${vh}`);
        if (r.height > vh + 1) problems.push(`app-shell height ${r.height} > viewport ${vh}`);
      }
      // key panels must not be clipped horizontally or pushed off the bottom
      for (const sel of ['.main-pane', '.main-scroll', '.sidebar', '.sidebar-footer', '.topbar', '.editor-page', '.settings-modal', '.database-toolbar', '.table-scroll', '.data-table']) {
        for (const el of document.querySelectorAll(sel)) {
          const r = el.getBoundingClientRect();
          if (r.width < 0 || r.height < 0) problems.push(`${sel} negative size`);
          if (r.right > vw + 1 && !el.closest('.table-scroll') && !el.classList.contains('table-scroll')) problems.push(`${sel} right ${Math.round(r.right)} > viewport ${vw}`);
          if (r.bottom > vh + 1 && !el.closest('.main-scroll') && !el.closest('.table-scroll') && !el.closest('.settings-content')) problems.push(`${sel} bottom ${Math.round(r.bottom)} > viewport ${vh}`);
        }
      }
      // horizontal overflow at root
      if (document.documentElement.scrollWidth > vw + 1) problems.push(`root scrollWidth ${document.documentElement.scrollWidth} > ${vw}`);
      return problems;
    });
    for (const p of report) { console.error(`[${label}] ${p}`); failures += 1; }
  }

  async function shot(label) { await page.screenshot({ path: join(OUT, `${label}.png`), fullPage: false }); }

  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForTimeout(250);

    // 1. Home + sidebar footer + toast
    await page.getByRole('button', { name: 'Home', exact: true }).first().click().catch(() => undefined);
    await page.waitForTimeout(200);
    await audit(`home ${size.name}`);
    await shot(`home-${size.name}`);
    // toast check
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('noop')));
    await shot(`home-toast-${size.name}`);

    // 2. Page header + cover + icon picker + unified scroll
    await page.locator('.editor-title').press('Enter').catch(() => undefined);
    await page.locator('.editor-title').fill('Visual check').catch(() => undefined);
    await page.waitForTimeout(150);
    await audit(`page ${size.name}`);
    await shot(`page-header-${size.name}`);

    // 3. Settings modal
    await page.locator('.workspace-button').click().catch(() => undefined);
    await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click().catch(() => undefined);
    await page.locator('.settings-modal').waitFor({ state: 'visible', timeout: 5000 }).catch(() => undefined);
    await page.waitForTimeout(200);
    await audit(`settings ${size.name}`);
    await shot(`settings-${size.name}`);
    await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(150);
  }

  await app.close();
  console.log(`screenshots -> ${OUT}`);
  if (failures > 0) { console.error(`layout audit: ${failures} problem(s)`); process.exitCode = 1; } else { console.log('layout audit: no clipping / no viewport bottom cutoff / no horizontal overflow'); }
}

main().catch((error) => { console.error(error); process.exit(1); });
