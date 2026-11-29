import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

const APP_DIR_NAME = 'AL-Dafter';
const DATABASE_FILE = 'al-dafter-notion.sqlite';

export function getDataDir(): string {
  const override = process.env.AL_DAFTER_DATA_DIR?.trim();
  if (override) {
    if (!isAbsolute(override)) {
      throw new Error('AL_DAFTER_DATA_DIR must be an absolute path.');
    }
    return resolve(override);
  }

  if (process.platform === 'win32') {
    const base = process.env.APPDATA?.trim() || join(homedir(), 'AppData', 'Roaming');
    return join(base, APP_DIR_NAME);
  }

  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', APP_DIR_NAME);
  }

  const base = process.env.XDG_DATA_HOME?.trim() || join(homedir(), '.local', 'share');
  return join(base, APP_DIR_NAME);
}

export function getDatabasePath(dataDir = getDataDir()): string {
  return join(dataDir, DATABASE_FILE);
}

export function getBackupDir(): string {
  return join(getDataDir(), 'backups');
}
