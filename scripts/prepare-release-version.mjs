import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const packagePath = new URL('../package.json', import.meta.url);
const manifest = JSON.parse(readFileSync(packagePath, 'utf8'));
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version);
if (!match) throw new Error(`Release version must be stable semver, received ${manifest.version}.`);
const runNumber = Number(process.env.GITHUB_RUN_NUMBER ?? 0);
const patch = Math.max(Number(match[3]) + 1, Number.isFinite(runNumber) ? runNumber : 0);
const version = `${match[1]}.${match[2]}.${patch}`;
manifest.version = version;
writeFileSync(packagePath, `${JSON.stringify(manifest, null, 2)}\n`);
const serviceWorkerPath = new URL('../src/renderer/public/sw.js', import.meta.url);
const serviceWorker = readFileSync(serviceWorkerPath, 'utf8').replace(/const CACHE = '[^']+';/, `const CACHE = 'al-dafter-shell-${version}';`);
writeFileSync(serviceWorkerPath, serviceWorker);
if (process.platform === 'win32') {
  execFileSync('cmd.exe', ['/d', '/s', '/c', `npm version ${version} --no-git-tag-version --allow-same-version --ignore-scripts`], { stdio: 'inherit' });
} else {
  execFileSync('npm', ['version', version, '--no-git-tag-version', '--allow-same-version', '--ignore-scripts'], { stdio: 'inherit' });
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
console.log(`Prepared release version ${version}`);
