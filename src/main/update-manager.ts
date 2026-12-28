import { app, BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import electronUpdater from 'electron-updater';
import type { UpdateInfo } from 'electron-updater';
import type { UpdateStatus } from '../shared/types.js';
import { syncLinuxDesktopEntry } from './linux-appimage.js';

const { autoUpdater } = electronUpdater;

export class UpdateManager {
  private readonly status: UpdateStatus = {
    supported: false,
    currentVersion: app.getVersion(),
    checking: false,
    downloading: false,
    progress: 0,
    available: false,
    version: null,
    downloaded: false,
    error: null,
  };
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private intervalTimer: ReturnType<typeof setInterval> | null = null;
  private initialized = false;
  private installPromise: Promise<void> | null = null;

  constructor(private readonly backupBeforeInstall: () => string | Promise<string>) {
    this.status.supported = app.isPackaged && (process.platform === 'win32' || process.platform === 'linux');
  }

  initialize(): void {
    if (!this.status.supported || this.initialized) return;
    this.initialized = true;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.autoRunAppAfterInstall = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater.on('checking-for-update', () => {
      this.status.checking = true;
      this.status.error = null;
      this.emit();
    });
    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.status.checking = false;
      this.status.available = true;
      this.status.version = info.version;
      this.status.downloaded = false;
      this.status.progress = 0;
      this.emit();
    });
    autoUpdater.on('update-not-available', () => {
      this.status.checking = false;
      this.status.available = false;
      this.status.version = null;
      this.status.downloaded = false;
      this.status.progress = 0;
      this.emit();
    });
    autoUpdater.on('download-progress', (progress) => {
      this.status.downloading = true;
      this.status.progress = Math.round(progress.percent);
      this.emit();
    });
    autoUpdater.on('update-downloaded', () => {
      this.status.checking = false;
      this.status.downloading = false;
      this.status.downloaded = true;
      this.status.progress = 100;
      this.emit();
    });
    autoUpdater.on('error', (error) => {
      this.status.checking = false;
      this.status.downloading = false;
      this.status.error = error.message;
      this.emit();
    });
    if (process.platform === 'linux') {
      // Keep ~/.local/share/applications/al-dafter.desktop synced when a versioned
      // AppImage updates in place on a custom drive/mount.
      (autoUpdater as unknown as { on(event: string, listener: (newPath: string) => void): void })
        .on('appimage-filename-updated', (newPath: string) => {
          try {
            const iconCandidate = join(app.getAppPath(), 'assets', 'al-dafter-logo-transparent.png');
            syncLinuxDesktopEntry(newPath, {
              iconSourcePath: existsSync(iconCandidate) ? iconCandidate : undefined,
            });
          } catch { /* non-fatal launcher sync */ }
        });
    }
    this.startupTimer = setTimeout(() => void this.check(), 15_000);
    this.intervalTimer = setInterval(() => void this.check(), 6 * 60 * 60_000);
  }

  getStatus(): UpdateStatus {
    return { ...this.status };
  }

  async check(): Promise<UpdateStatus> {
    if (!this.status.supported || this.status.checking || this.status.downloading) return this.getStatus();
    this.status.checking = true;
    this.status.error = null;
    this.emit();
    try {
      await autoUpdater.checkForUpdates();
    } catch (error) {
      this.status.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.status.checking = false;
      this.emit();
    }
    return this.getStatus();
  }

  async download(): Promise<UpdateStatus> {
    if (!this.status.supported || !this.status.available || this.status.downloaded || this.status.downloading) return this.getStatus();
    this.status.downloading = true;
    this.status.progress = 0;
    this.status.error = null;
    this.emit();
    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      this.status.error = error instanceof Error ? error.message : String(error);
    } finally {
      this.status.downloading = false;
      this.emit();
    }
    return this.getStatus();
  }

  async install(prepare?: () => Promise<void>): Promise<void> {
    if (!this.status.downloaded) return;
    if (this.installPromise) return this.installPromise;
    const run = (async () => {
      this.status.error = null;
      this.emit();
      try {
        await prepare?.();
        await this.backupBeforeInstall();
        autoUpdater.quitAndInstall(false, true);
      } catch (error) {
        this.status.error = error instanceof Error ? error.message : String(error);
        this.emit();
        throw error;
      }
    })();
    this.installPromise = run;
    try {
      await run;
    } finally {
      if (this.installPromise === run) this.installPromise = null;
    }
  }

  dispose(): void {
    if (this.startupTimer) clearTimeout(this.startupTimer);
    if (this.intervalTimer) clearInterval(this.intervalTimer);
    this.startupTimer = null;
    this.intervalTimer = null;
  }

  private emit(): void {
    const status = this.getStatus();
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('updates:status', status);
    }
  }
}
