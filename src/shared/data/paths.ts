import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, parse, relative, resolve } from 'node:path';

const APP_DIR_NAME = 'AL-Dafter';
const DATABASE_FILE = 'al-dafter.sqlite';
const LEGACY_DATABASE_FILE = 'al-dafter-notion.sqlite';
const STORAGE_CONFIG_FILE = 'storage-location.json';

function normalizeForCompare(target: string, caseInsensitive = process.platform === 'win32'): string {
  const resolved = resolve(target);
  return caseInsensitive ? resolved.toLowerCase() : resolved;
}

export function isSameOrChildPath(parentPath: string, candidatePath: string, caseInsensitive = process.platform === 'win32'): boolean {
  const parent = normalizeForCompare(parentPath, caseInsensitive);
  const candidate = normalizeForCompare(candidatePath, caseInsensitive);
  if (parent === candidate) return true;
  const rel = relative(parent, candidate);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

/** Standard OS user-data folder (without env or custom-drive overrides). */
export function getDefaultDataDir(): string {
  if (process.platform === 'win32') {
    const base = process.env.APPDATA?.trim() || join(homedir(), 'AppData', 'Roaming');
    return resolve(join(base, APP_DIR_NAME));
  }

  if (process.platform === 'darwin') {
    return resolve(join(homedir(), 'Library', 'Application Support', APP_DIR_NAME));
  }

  const base = process.env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
  return resolve(join(base, APP_DIR_NAME));
}

export function getStorageConfigPath(defaultDir = getDefaultDataDir()): string {
  return join(defaultDir, STORAGE_CONFIG_FILE);
}

/**
 * Reads the persisted custom Desktop storage directory pointer from
 * `storage-location.json` inside the default config directory.
 * Returns null if unset, invalid, or pointing to a drive/root that is unavailable.
 */
export function readCustomDataDir(defaultDir = getDefaultDataDir()): string | null {
  const configPath = getStorageConfigPath(defaultDir);
  if (!existsSync(configPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as { customDataDir?: unknown };
    if (typeof parsed?.customDataDir !== 'string') return null;
    const raw = parsed.customDataDir.trim();
    if (!raw || raw.includes('\0') || !isAbsolute(raw)) return null;
    const resolved = resolve(raw);
    const root = parse(resolved).root;
    if (resolved === root) return null;
    // Ensure the target drive / mount root is actually mounted before committing to it.
    if (root && !existsSync(root)) return null;
    return resolved;
  } catch {
    return null;
  }
}

/**
 * Atomically updates or clears `storage-location.json` inside the default config dir.
 * Pass `null` to reset back to the default OS location.
 */
export function writeCustomDataDir(targetDir: string | null, defaultDir = getDefaultDataDir()): void {
  const configPath = getStorageConfigPath(defaultDir);
  if (targetDir === null) {
    if (existsSync(configPath)) rmSync(configPath, { force: true });
    return;
  }
  const trimmed = targetDir.trim();
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('Custom data directory must be an absolute path.');
  }
  const resolved = resolve(trimmed);
  mkdirSync(defaultDir, { recursive: true, mode: 0o700 });
  const tempPath = `${configPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify({ customDataDir: resolved }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  renameSync(tempPath, configPath);
}

export type CustomDataDirValidation =
  | { ok: true; resolved: string }
  | { ok: false; error: string };

/**
 * Validates a user-selected custom workspace storage directory on Windows & Linux.
 * Enforces AL-Dafter's strict non-negotiable invariant: workspace data must NEVER
 * reside inside the app's installation directory (where updates/uninstalls wipe files)
 * or directly at a drive root.
 */
export function validateCustomDataDir(
  candidatePath: string,
  options: {
    currentDataDir: string;
    installDirs?: string[];
    caseInsensitive?: boolean;
  },
): CustomDataDirValidation {
  const caseInsensitive = options.caseInsensitive ?? process.platform === 'win32';
  if (typeof candidatePath !== 'string') {
    return { ok: false, error: 'Choose a valid destination folder.' };
  }
  const trimmed = candidatePath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, error: 'Destination path is invalid.' };
  }
  if (!isAbsolute(trimmed)) {
    return { ok: false, error: 'Destination path must be an absolute folder path.' };
  }
  const resolved = resolve(trimmed);
  const parsed = parse(resolved);
  if (resolved === parsed.root) {
    return {
      ok: false,
      error: 'Choose or create a dedicated folder (for example D:\\AL-Dafter-Data or /mnt/data/AL-Dafter-Data) rather than a drive root.',
    };
  }
  if (normalizeForCompare(resolved, caseInsensitive) === normalizeForCompare(options.currentDataDir, caseInsensitive)) {
    return { ok: false, error: 'AL-Dafter is already using this folder for workspace storage.' };
  }
  if (
    isSameOrChildPath(options.currentDataDir, resolved, caseInsensitive)
    || isSameOrChildPath(resolved, options.currentDataDir, caseInsensitive)
  ) {
    return { ok: false, error: 'Choose a folder outside your current workspace data folder (not a parent or subfolder of it).' };
  }
  for (const rawInstallDir of options.installDirs ?? []) {
    const installDir = rawInstallDir?.trim();
    if (!installDir || !isAbsolute(installDir)) continue;
    if (isSameOrChildPath(installDir, resolved, caseInsensitive)) {
      return {
        ok: false,
        error: 'Workspace data cannot be stored inside the AL-Dafter installation folder because app updates overwrite it. Choose a separate folder (for example T:\\AL-Dafter-Data).',
      };
    }
  }
  return { ok: true, resolved };
}

export function getDataDir(): string {
  const override = process.env.AL_DAFTER_DATA_DIR?.trim();
  if (override) {
    if (!isAbsolute(override)) {
      throw new Error('AL_DAFTER_DATA_DIR must be an absolute path.');
    }
    return resolve(override);
  }

  return readCustomDataDir() ?? getDefaultDataDir();
}

export function getDatabasePath(dataDir = getDataDir()): string {
  return join(dataDir, DATABASE_FILE);
}

/** Legacy pre-v0.23.0 database path migrated automatically on first open. */
export function getLegacyDatabasePath(dataDir = getDataDir()): string {
  return join(dataDir, LEGACY_DATABASE_FILE);
}

export function getBackupDir(): string {
  return join(getDataDir(), 'backups');
}
