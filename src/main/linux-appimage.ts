import { chmodSync, copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, parse, resolve } from 'node:path';
import { isSameOrChildPath } from '../shared/data/paths.js';

export const STABLE_APPIMAGE_FILENAME = 'AL-Dafter.AppImage';

function escapeDesktopExecArg(value: string): string {
  // Desktop Entry Specification Exec quoting for paths with spaces/special chars.
  const escaped = value.replace(/([\\"`$])/g, '\\$1');
  return `"${escaped}"`;
}

/**
 * Generates a freedesktop.org `.desktop` launcher pointing to a Linux AppImage
 * installed on any user-chosen drive or mount.
 */
export function buildLinuxDesktopEntry(appImagePath: string, iconRef = 'al-dafter'): string {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=AL-Dafter',
    'Comment=Private, offline-first personal workspace',
    `Exec=${escapeDesktopExecArg(appImagePath)} %U`,
    `TryExec=${appImagePath}`,
    `Icon=${iconRef}`,
    'Terminal=false',
    'StartupNotify=true',
    'StartupWMClass=AL-Dafter',
    'Categories=Office;Utility;',
    '',
  ].join('\n');
}

/**
 * Installs or updates `~/.local/share/applications/al-dafter.desktop` (and optional icon)
 * so desktop menus & launchers always point to the AppImage's chosen drive/path.
 */
export function syncLinuxDesktopEntry(
  appImagePath: string,
  options?: { iconSourcePath?: string; homeDir?: string },
): string | null {
  if (!appImagePath || !isAbsolute(appImagePath) || appImagePath.includes('\0')) return null;
  const home = options?.homeDir ?? homedir();
  const xdgData = process.env.XDG_DATA_HOME?.trim();
  const dataRoot = options?.homeDir
    ? join(home, '.local', 'share')
    : (xdgData && isAbsolute(xdgData) ? xdgData : join(home, '.local', 'share'));

  let iconRef = 'al-dafter';
  if (options?.iconSourcePath && existsSync(options.iconSourcePath)) {
    try {
      const iconDir = join(dataRoot, 'icons', 'hicolor', '256x256', 'apps');
      mkdirSync(iconDir, { recursive: true });
      const destIcon = join(iconDir, 'al-dafter.png');
      copyFileSync(options.iconSourcePath, destIcon);
      iconRef = destIcon;
    } catch {
      iconRef = 'al-dafter';
    }
  }

  const appsDir = join(dataRoot, 'applications');
  mkdirSync(appsDir, { recursive: true });
  const desktopPath = join(appsDir, 'al-dafter.desktop');
  const tempPath = `${desktopPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tempPath, buildLinuxDesktopEntry(resolve(appImagePath), iconRef), { encoding: 'utf8', mode: 0o644 });
  renameSync(tempPath, desktopPath);
  return desktopPath;
}

/**
 * Copies the currently running Linux AppImage onto any user-chosen drive/folder
 * using the stable filename `AL-Dafter.AppImage` (without version digits) so
 * electron-updater's AppImageUpdater updates it in place on that exact same drive.
 */
export function relocateAppImageFile(
  sourceAppImagePath: string,
  targetDir: string,
  options?: { forbiddenDataDir?: string },
): string {
  if (!sourceAppImagePath || !isAbsolute(sourceAppImagePath) || !existsSync(sourceAppImagePath)) {
    throw new Error('The running AppImage file could not be located.');
  }
  const trimmed = targetDir.trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('Destination folder must be an absolute path.');
  }
  const resolvedDir = resolve(trimmed);
  if (resolvedDir === parse(resolvedDir).root) {
    throw new Error('Choose or create a folder (for example /mnt/data/AL-Dafter) rather than the filesystem root.');
  }
  if (options?.forbiddenDataDir && isSameOrChildPath(options.forbiddenDataDir, resolvedDir, false)) {
    throw new Error('Choose an installation folder separate from your workspace data folder.');
  }
  if (options?.forbiddenDataDir && isSameOrChildPath(resolvedDir, options.forbiddenDataDir, false)) {
    throw new Error('Choose an installation folder that does not contain your workspace data folder.');
  }

  const sourceResolved = resolve(sourceAppImagePath);
  const destination = join(resolvedDir, STABLE_APPIMAGE_FILENAME);
  if (sourceResolved === destination) {
    throw new Error('AL-Dafter is already installed at this location.');
  }

  mkdirSync(resolvedDir, { recursive: true });
  const tempPath = join(resolvedDir, `.${STABLE_APPIMAGE_FILENAME}.${process.pid}.${Date.now()}.tmp`);
  try {
    copyFileSync(sourceResolved, tempPath);
    try { chmodSync(tempPath, 0o755); } catch { /* non-POSIX filesystem fallback */ }
    const srcSize = statSync(sourceResolved).size;
    const dstSize = statSync(tempPath).size;
    if (srcSize <= 0 || srcSize !== dstSize) {
      throw new Error('Copied AppImage size verification failed.');
    }
    renameSync(tempPath, destination);
    try { chmodSync(destination, 0o755); } catch { /* non-POSIX filesystem fallback */ }
    return destination;
  } catch (error) {
    try { if (existsSync(tempPath)) rmSync(tempPath, { force: true }); } catch { /* ignore */ }
    throw error;
  }
}

export function getLinuxAppImageDir(appImageEnv = process.env.APPIMAGE): string | null {
  const raw = appImageEnv?.trim();
  if (!raw || !isAbsolute(raw) || raw.includes('\0')) return null;
  return dirname(resolve(raw));
}
