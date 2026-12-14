import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

/**
 * Permanent 32,000-page benchmark runner (96,000 blocks).
 * Seeds an isolated %TEMP% vault (synthetic data only), measures SQLite and
 * live Electron timings, enforces thresholds and always cleans up.
 * Thresholds are the 16k limits scaled for the doubled corpus (sidebar cap
 * unchanged: the tree is bounded by design at any size).
 */

const root = fileURLToPath(new URL('..', import.meta.url));
const benchDir = join(process.env.TEMP ?? tmpdir(), 'al-dafter-bench-32k');
const reportPath = join(benchDir, 'report.json');
const cli = join(root, 'node_modules', '@playwright', 'test', 'cli.js');

const thresholds = [
  ['startupMs', 'Startup to interactive', 30000],
  ['sidebarElementCount', 'Sidebar DOM nodes', 620],
  ['pageSwitchMs', 'Page switch', 4000],
  ['typingMs', 'Typing 30 chars', 20000],
  ['libraryOpenMs', 'Library open', 8000],
  ['searchOpenMs', 'Search open', 4000],
  ['newTabOpenMs', 'New Tab open', 8000],
  ['graphOpenMs', 'Graph open', 15000],
  ['dbTimings.listPagesMs', 'SQLite listPages', 1200],
  ['dbTimings.searchMs', 'SQLite search', 200],
  ['dbTimings.backlinksMs', 'SQLite backlinks', 2000],
  ['dbTimings.graphLinksMs', 'SQLite graphLinks', 1200],
];

const read = (object, path) => path.split('.').reduce((value, key) => (value && typeof value === 'object' ? value[key] : undefined), object);

let exitCode = 0;
try {
  rmSync(reportPath, { force: true });
  const run = spawnSync(process.execPath, [cli, 'test', '--config', 'tests/bench/playwright.config.ts', 'benchmark-32k.bench.ts'], {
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
    console.log('\n32,000-page benchmark (32k pages / 96k blocks)');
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
