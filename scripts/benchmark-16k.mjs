import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

/**
 * Permanent 16,000-page benchmark runner.
 * Seeds an isolated %TEMP% vault (synthetic data only), measures SQLite and
 * live Electron timings, enforces thresholds and always cleans up.
 */

const root = fileURLToPath(new URL('..', import.meta.url));
const benchDir = join(process.env.TEMP ?? tmpdir(), 'al-dafter-bench-16k');
const reportPath = join(benchDir, 'report.json');
const cli = join(root, 'node_modules', '@playwright', 'test', 'cli.js');

const thresholds = [
  ['startupMs', 'Startup to interactive', 20000],
  ['sidebarElementCount', 'Sidebar DOM nodes', 620],
  ['pageSwitchMs', 'Page switch', 3000],
  ['typingMs', 'Typing 30 chars', 12000],
  ['libraryOpenMs', 'Library open', 4000],
  ['searchOpenMs', 'Search open', 3000],
  ['newTabOpenMs', 'New Tab open', 4000],
  ['graphOpenMs', 'Graph open', 10000],
  ['dbTimings.listPagesMs', 'SQLite listPages', 800],
  ['dbTimings.searchMs', 'SQLite search', 150],
  ['dbTimings.backlinksMs', 'SQLite backlinks', 1200],
  ['dbTimings.graphLinksMs', 'SQLite graphLinks', 800],
];

const read = (object, path) => path.split('.').reduce((value, key) => (value && typeof value === 'object' ? value[key] : undefined), object);

let exitCode = 0;
try {
  rmSync(reportPath, { force: true });
  const run = spawnSync(process.execPath, [cli, 'test', '--config', 'tests/bench/playwright.config.ts'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env },
  });
  if (run.status !== 0) {
    console.error('\nThe benchmark run did not complete cleanly.');
    exitCode = run.status ?? 1;
  }
  if (existsSync(reportPath)) {
    const report = JSON.parse(readFileSync(reportPath, 'utf8'));
    console.log('\n16,000-page benchmark (16k pages / 32k blocks)');
    console.log('-'.repeat(70));
    console.log(`${'Metric'.padEnd(30)}${'Actual'.padStart(12)}${'Limit'.padStart(13)}  Result`);
    let failures = 0;
    for (const [path, label, limit] of thresholds) {
      const actual = Number(read(report, path));
      const ok = Number.isFinite(actual) && actual <= limit;
      if (!ok) failures += 1;
      console.log(`${label.padEnd(30)}${String(Math.round(actual)).padStart(12)}${String(limit).padStart(13)}  ${ok ? 'PASS' : 'FAIL'}`);
    }
    console.log('-'.repeat(70));
    console.log(`Renderer heap ${Math.round(report.rendererHeapBytes / 1048576)} MB - DOM ${report.rendererDomElements} elements - process working set ${Math.round(report.processWorkingSetBytes / 1048576)} MB`);
    console.log(failures === 0 ? 'All performance thresholds passed.' : `${failures} performance threshold(s) failed.`);
    if (failures > 0) exitCode = 1;
  } else if (exitCode === 0) {
    console.error('No benchmark report was produced.');
    exitCode = 1;
  }
} finally {
  // Always remove the isolated benchmark vault, even on failure.
  rmSync(benchDir, { recursive: true, force: true });
}
process.exit(exitCode);
