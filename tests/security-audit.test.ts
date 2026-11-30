import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function runAudit(cwd: string) {
  return spawnSync(process.execPath, [join(process.cwd(), 'scripts', 'security-audit.mjs')], { cwd, encoding: 'utf8' });
}

describe('zero-leak audit', () => {
  it('passes clean tracked files and rejects token-shaped content without printing it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-security-'));
    dirs.push(dir);
    spawnSync('git', ['init', '--quiet'], { cwd: dir });
    writeFileSync(join(dir, 'safe.txt'), 'public documentation\n');
    spawnSync('git', ['add', 'safe.txt'], { cwd: dir });
    expect(runAudit(dir).status).toBe(0);
    const token = `ghp_${'A'.repeat(36)}`;
    writeFileSync(join(dir, 'secret.txt'), `token = ${token}\n`);
    spawnSync('git', ['add', 'secret.txt'], { cwd: dir });
    const result = runAudit(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('GitHub token');
    expect(result.stderr).not.toContain(token);
  });

  it('rejects Android secret assignments and non-Windows user paths without printing them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'al-dafter-security-'));
    dirs.push(dir);
    spawnSync('git', ['init', '--quiet'], { cwd: dir });
    writeFileSync(join(dir, 'safe.txt'), 'public documentation\n');
    spawnSync('git', ['add', 'safe.txt'], { cwd: dir });
    expect(runAudit(dir).status).toBe(0);
    const password = ['super', 'secret'].join('-');
    writeFileSync(join(dir, 'secret.txt'), `ANDROID_KEYSTORE_PASSWORD=${password}\n`);
    spawnSync('git', ['add', 'secret.txt'], { cwd: dir });
    const result = runAudit(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Android secret assignment');
    expect(result.stderr).not.toContain(password);
    const userPath = ['/home', 'alice', 'private', 'notes.txt'].join('/');
    writeFileSync(join(dir, 'secret.txt'), `path=${userPath}\n`);
    const pathResult = runAudit(dir);
    expect(pathResult.status).toBe(1);
    expect(pathResult.stderr).toContain('local user path');
    expect(pathResult.stderr).not.toContain(userPath);
  });
});
