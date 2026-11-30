import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';

const packagePath = new URL('../package.json', import.meta.url);
const manifest = JSON.parse(readFileSync(packagePath, 'utf8'));
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(manifest.version);
if (!match) throw new Error(`Release version must be stable semver, received ${manifest.version}.`);
const version = manifest.version;
writeFileSync(packagePath, `${JSON.stringify(manifest, null, 2)}\n`);
const serviceWorkerPath = new URL('../src/renderer/public/sw.js', import.meta.url);
const serviceWorker = readFileSync(serviceWorkerPath, 'utf8').replace(/const CACHE = '[^']+';/, `const CACHE = 'al-dafter-shell-${version}';`);
writeFileSync(serviceWorkerPath, serviceWorker);
const androidGradlePath = new URL('../android/app/build.gradle', import.meta.url);
const versionCode = Number(match[1]) * 1_000_000 + Number(match[2]) * 1_000 + Number(match[3]);
const androidGradle = readFileSync(androidGradlePath, 'utf8')
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
writeFileSync(androidGradlePath, androidGradle);
if (process.platform === 'win32') {
  execFileSync('cmd.exe', ['/d', '/s', '/c', `npm version ${version} --no-git-tag-version --allow-same-version --ignore-scripts`], { stdio: 'inherit' });
} else {
  execFileSync('npm', ['version', version, '--no-git-tag-version', '--allow-same-version', '--ignore-scripts'], { stdio: 'inherit' });
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`);
let publish = 'true';
let otaOnly = 'false';
if (process.env.GITHUB_ACTIONS === 'true') {
  const commitMessage = execFileSync('git', ['log', '-1', '--pretty=%B'], { encoding: 'utf8' });
  otaOnly = /\[ota-only\]/i.test(commitMessage) ? 'true' : 'false';
  try {
    execFileSync('git', ['ls-remote', '--exit-code', '--tags', 'origin', `refs/tags/v${version}`], { stdio: 'ignore' });
    publish = 'false';
  } catch {
    publish = 'true';
  }
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `publish=${publish}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `ota_only=${otaOnly}\n`);
console.log(`Prepared release version ${version}`);
