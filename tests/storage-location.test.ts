import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getDataDir,
  getDatabasePath,
  getStorageConfigPath,
  isSameOrChildPath,
  readCustomDataDir,
  validateCustomDataDir,
  writeCustomDataDir,
} from '../src/shared/data/paths.js';
import { Vault } from '../src/shared/data/vault.js';
import {
  STABLE_APPIMAGE_FILENAME,
  buildLinuxDesktopEntry,
  relocateAppImageFile,
  syncLinuxDesktopEntry,
} from '../src/main/linux-appimage.js';

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

describe('Desktop custom storage location paths & validation', () => {
  it('persists, reads, and resets customDataDir cleanly inside storage-location.json', () => {
    const fakeDefault = makeTempDir('al-dafter-default-');
    const customDriveDir = makeTempDir('al-dafter-custom-');

    expect(readCustomDataDir(fakeDefault)).toBeNull();

    writeCustomDataDir(customDriveDir, fakeDefault);
    expect(existsSync(getStorageConfigPath(fakeDefault))).toBe(true);
    expect(readCustomDataDir(fakeDefault)).toBe(resolve(customDriveDir));

    writeCustomDataDir(null, fakeDefault);
    expect(existsSync(getStorageConfigPath(fakeDefault))).toBe(false);
    expect(readCustomDataDir(fakeDefault)).toBeNull();
  });

  it('ignores malformed or root-path storage-location.json safely', () => {
    const fakeDefault = makeTempDir('al-dafter-badcfg-');
    const cfgPath = getStorageConfigPath(fakeDefault);

    writeFileSync(cfgPath, '{ invalid json', 'utf8');
    expect(readCustomDataDir(fakeDefault)).toBeNull();

    const root = parse(resolve(fakeDefault)).root;
    writeFileSync(cfgPath, JSON.stringify({ customDataDir: root }), 'utf8');
    expect(readCustomDataDir(fakeDefault)).toBeNull();

    writeFileSync(cfgPath, JSON.stringify({ customDataDir: 'relative/path' }), 'utf8');
    expect(readCustomDataDir(fakeDefault)).toBeNull();
  });

  it('keeps AL_DAFTER_DATA_DIR env override at highest priority', () => {
    const envDir = makeTempDir('al-dafter-env-');
    const prev = process.env.AL_DAFTER_DATA_DIR;
    process.env.AL_DAFTER_DATA_DIR = envDir;
    try {
      expect(getDataDir()).toBe(resolve(envDir));
    } finally {
      if (prev === undefined) delete process.env.AL_DAFTER_DATA_DIR;
      else process.env.AL_DAFTER_DATA_DIR = prev;
    }
  });

  it('enforces safety boundaries in validateCustomDataDir', () => {
    const base = makeTempDir('al-dafter-val-');
    const currentData = join(base, 'current-data');
    const installDir = join(base, 'app-install');
    const validTarget = join(base, 'other-drive-data');
    const root = parse(resolve(base)).root;

    // Rejects filesystem root
    expect(validateCustomDataDir(root, { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);

    // Rejects installation directory and its children (prevents update wipe!)
    expect(validateCustomDataDir(installDir, { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);
    expect(validateCustomDataDir(join(installDir, 'data'), { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);

    // Rejects same, child, or parent of current data dir
    expect(validateCustomDataDir(currentData, { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);
    expect(validateCustomDataDir(join(currentData, 'nested'), { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);
    expect(validateCustomDataDir(base, { currentDataDir: currentData, installDirs: [installDir] }).ok).toBe(false);

    // Rejects relative paths and null bytes
    expect(validateCustomDataDir('relative/folder', { currentDataDir: currentData }).ok).toBe(false);
    expect(validateCustomDataDir(`${validTarget}\0bad`, { currentDataDir: currentData }).ok).toBe(false);

    // Accepts a clean sibling/other-drive folder
    const ok = validateCustomDataDir(validTarget, { currentDataDir: currentData, installDirs: [installDir] });
    expect(ok).toEqual({ ok: true, resolved: resolve(validTarget) });

    // Case-insensitive helper handles mixed-casing paths across OSes
    expect(isSameOrChildPath(join(base, 'APPS', 'AL-Dafter'), join(base, 'apps', 'al-dafter', 'sub'), true)).toBe(true);
    expect(isSameOrChildPath(join(base, 'APPS', 'AL-Dafter'), join(base, 'AL-Dafter-Data'), true)).toBe(false);
  });

  it('Vault.backupTo creates a clean WAL-free SQLite copy on another directory that passes validation', () => {
    const srcDir = makeTempDir('al-dafter-vault-src-');
    const dstDir = makeTempDir('al-dafter-vault-dst-');
    const vault = Vault.open(srcDir);
    try {
      const created = vault.createPage({ title: 'Cross-Drive Vault Note' });
      vault.insertBlocks(created.page.id, [{ kind: 'paragraph', content: '<p>Stored on custom drive</p>' }]);

      const targetDb = getDatabasePath(dstDir);
      vault.backupTo(targetDb);
      Vault.validateBackupFile(targetDb);
    } finally {
      vault.close();
    }

    const reopened = Vault.open(dstDir);
    try {
      expect(reopened.integrityCheck()).toBe('ok');
      const pages = reopened.listPages(false);
      expect(pages.some((p) => p.title === 'Cross-Drive Vault Note')).toBe(true);
    } finally {
      reopened.close();
    }
  });
});

describe('Linux AppImage custom-drive relocation & desktop entry helper', () => {
  it('generates a valid freedesktop .desktop entry with quoted Exec path', () => {
    const entry = buildLinuxDesktopEntry('/mnt/my drive/AL-Dafter/AL-Dafter.AppImage', '/home/user/.local/share/icons/al-dafter.png');
    expect(entry).toContain('[Desktop Entry]');
    expect(entry).toContain('Exec="/mnt/my drive/AL-Dafter/AL-Dafter.AppImage" %U');
    expect(entry).toContain('TryExec=/mnt/my drive/AL-Dafter/AL-Dafter.AppImage');
    expect(entry).toContain('StartupWMClass=AL-Dafter');
  });

  it('copies an AppImage to a custom folder with stable filename and updates desktop launcher', () => {
    const srcDir = makeTempDir('al-dafter-appimg-src-');
    const dstDir = makeTempDir('al-dafter-appimg-dst-');
    const fakeHome = makeTempDir('al-dafter-linux-home-');
    const dataDir = makeTempDir('al-dafter-linux-data-');

    const srcFile = join(srcDir, 'AL-Dafter-0.22.0.AppImage');
    const payload = Buffer.from('FAKE-APPIMAGE-BINARY-PAYLOAD-0123456789');
    writeFileSync(srcFile, payload);
    const fakeIcon = join(srcDir, 'icon.png');
    writeFileSync(fakeIcon, Buffer.from([137, 80, 78, 71]));

    // Rejects installing into the workspace data folder
    expect(() => relocateAppImageFile(srcFile, dataDir, { forbiddenDataDir: dataDir })).toThrow(/separate from your workspace data/i);

    const movedPath = relocateAppImageFile(srcFile, dstDir, { forbiddenDataDir: dataDir });
    expect(movedPath).toBe(join(resolve(dstDir), STABLE_APPIMAGE_FILENAME));
    expect(readFileSync(movedPath).equals(payload)).toBe(true);

    const desktopPath = syncLinuxDesktopEntry(movedPath, { iconSourcePath: fakeIcon, homeDir: fakeHome });
    expect(desktopPath).toBeTruthy();
    expect(existsSync(desktopPath!)).toBe(true);
    const content = readFileSync(desktopPath!, 'utf8');
    expect(content).toContain(`Exec="${movedPath.replace(/\\/g, '\\\\')}" %U`);
    expect(content).toContain(`TryExec=${movedPath}`);
    expect(existsSync(join(fakeHome, '.local', 'share', 'icons', 'hicolor', '256x256', 'apps', 'al-dafter.png'))).toBe(true);
  });
});
