import { app, BrowserWindow, clipboard, ClipboardItem as ElectronClipboardItem, dialog, ipcMain, Menu, nativeImage, Notification, powerMonitor, session, shell, Tray, type WebContents } from 'electron';
import { spawn } from 'node:child_process';
import { chmodSync, closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname as pathDirname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getDataDir, getDatabasePath, getDefaultDataDir, readCustomDataDir, validateCustomDataDir, writeCustomDataDir } from '../shared/data/paths.js';
import { Vault } from '../shared/data/vault.js';
import { sanitizeContent } from '../shared/content.js';
import { isSafeOpenInAppExtension } from '../shared/file-signatures.js';
import type { AgentAccessConfig, BlockKind, DesktopStorageInfo, P2PSyncStatus, WorkspaceSnapshot } from '../shared/types.js';
import type { UpdateManager } from './update-manager.js';
import { fetchLinkPreview } from './link-preview.js';
import { getLinuxAppImageDir, relocateAppImageFile, syncLinuxDesktopEntry } from './linux-appimage.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));
const rendererRoot = join(dirname, '../renderer');
let vault: Vault | null = null;
let updateManager: UpdateManager | null = null;
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let traySyncStatus: P2PSyncStatus = { state: 'offline', peers: 0, lastSyncedAt: null, message: null };
let lastTrayMenuKey = '';
let trayHintShown = false;
const startHiddenInTray = process.argv.includes('--background');
const PREVIEW_TEMP_ROOT = join(tmpdir(), 'al-dafter-preview');
const createdPreviewFiles = new Set<string>();

function readDesktopPrefs(): { keepInBackground: boolean; launchAtLogin: boolean } {
  const stored = vault?.getSetting<Record<string, unknown>>('app-settings', {}) ?? {};
  return {
    keepInBackground: stored.keepInBackground !== false,
    launchAtLogin: stored.launchAtLogin === true,
  };
}

function saveDesktopPrefs(patch: { keepInBackground?: boolean; launchAtLogin?: boolean }): { keepInBackground: boolean; launchAtLogin: boolean } {
  const current = vault?.getSetting<Record<string, unknown>>('app-settings', {}) ?? {};
  const next = {
    keepInBackground: patch.keepInBackground !== undefined ? patch.keepInBackground : current.keepInBackground !== false,
    launchAtLogin: patch.launchAtLogin !== undefined ? patch.launchAtLogin : current.launchAtLogin === true,
  };
  if (vault) {
    vault.setSetting('app-settings', { ...current, ...next });
  }
  return next;
}

function applyLaunchAtLogin(enabled: boolean): void {
  if (!app.isPackaged) return;
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        ...(process.platform === 'win32' ? { args: enabled ? ['--background'] : [] } : { openAsHidden: enabled }),
      });
    } catch { /* OS policy may forbid modifying login items */ }
  }
}

function showMainWindow(): void {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : BrowserWindow.getAllWindows()[0];
  if (!win) {
    createWindow(false);
    return;
  }
  if (!win.isVisible()) win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
}

function formatTraySyncSummary(status: P2PSyncStatus): { menuLabel: string; tooltip: string } {
  if (status.state === 'synced') {
    const peerLabel = status.peers === 1 ? '1 peer' : `${status.peers} peers`;
    return {
      menuLabel: `P2P Sync: Connected (${peerLabel})`,
      tooltip: `AL-Dafter — Synced (${peerLabel})`,
    };
  }
  if (status.state === 'syncing') {
    return {
      menuLabel: 'P2P Sync: Syncing changes…',
      tooltip: 'AL-Dafter — Syncing changes…',
    };
  }
  if (status.state === 'waiting') {
    return {
      menuLabel: 'P2P Sync: Listening for devices…',
      tooltip: 'AL-Dafter — Background sync ready',
    };
  }
  if (status.state === 'error') {
    return {
      menuLabel: 'P2P Sync: Attention needed',
      tooltip: 'AL-Dafter — Sync error (open to inspect)',
    };
  }
  return {
    menuLabel: 'P2P Sync: Local only (not paired)',
    tooltip: 'AL-Dafter — Local workspace',
  };
}

function loadTrayIcon(): Electron.NativeImage {
  const candidates = [
    join(app.getAppPath(), 'assets', 'al-dafter-logo-transparent.png'),
    join(app.getAppPath(), 'build', 'icons', '32x32.png'),
    join(dirname, '../../assets/al-dafter-logo-transparent.png'),
  ];
  for (const candidate of candidates) {
    try {
      if (!existsSync(candidate)) continue;
      const img = nativeImage.createFromBuffer(readFileSync(candidate));
      if (!img.isEmpty()) {
        return img.resize({ width: process.platform === 'win32' ? 24 : 32, height: process.platform === 'win32' ? 24 : 32, quality: 'best' });
      }
    } catch { /* try next candidate */ }
  }
  return nativeImage.createEmpty();
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const prefs = readDesktopPrefs();
  const syncSummary = formatTraySyncSummary(traySyncStatus);
  const menuKey = `${syncSummary.menuLabel}|${syncSummary.tooltip}|${prefs.keepInBackground}|${prefs.launchAtLogin}`;
  if (menuKey === lastTrayMenuKey) return;
  lastTrayMenuKey = menuKey;
  tray.setToolTip(syncSummary.tooltip);
  const template: Electron.MenuItemConstructorOptions[] = [
    { label: 'Open AL-Dafter', click: () => showMainWindow() },
    { label: syncSummary.menuLabel, enabled: false },
    { type: 'separator' },
    {
      label: 'Keep running in background',
      type: 'checkbox',
      checked: prefs.keepInBackground,
      click: (item) => {
        const next = saveDesktopPrefs({ keepInBackground: item.checked });
        refreshTrayMenu();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('desktop:settings-changed', { keepInBackground: next.keepInBackground });
        }
      },
    },
    ...(process.platform === 'win32' || process.platform === 'darwin' ? [{
      label: 'Launch on system startup',
      type: 'checkbox' as const,
      checked: prefs.launchAtLogin,
      click: (item: Electron.MenuItem) => {
        const next = saveDesktopPrefs({ launchAtLogin: item.checked });
        applyLaunchAtLogin(next.launchAtLogin);
        refreshTrayMenu();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('desktop:settings-changed', { launchAtLogin: next.launchAtLogin });
        }
      },
    }] : []),
    { type: 'separator' },
    {
      label: 'Quit AL-Dafter',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function setupTray(): void {
  if (tray || process.env.AL_DAFTER_DISABLE_TRAY === '1') return;
  try {
    const icon = loadTrayIcon();
    if (icon.isEmpty()) return;
    tray = new Tray(icon);
    tray.on('click', () => showMainWindow());
    tray.on('double-click', () => showMainWindow());
    refreshTrayMenu();
  } catch {
    tray = null;
  }
}

function notifySystemResume(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:system-resume');
  }
}

function cleanupTempPreviews(olderThanMs = 0): void {
  try {
    if (!existsSync(PREVIEW_TEMP_ROOT)) return;
    const cutoff = Date.now() - olderThanMs;
    for (const filePath of Array.from(createdPreviewFiles)) {
      try {
        if (existsSync(filePath)) {
          try { chmodSync(filePath, 0o600); } catch { /* ignore */ }
          rmSync(filePath, { force: true });
        }
      } catch { /* ignore in-use file */ }
      createdPreviewFiles.delete(filePath);
    }
    for (const entry of readdirSync(PREVIEW_TEMP_ROOT, { withFileTypes: true })) {
      const full = join(PREVIEW_TEMP_ROOT, entry.name);
      try {
        const stats = statSync(full);
        if (olderThanMs > 0 && stats.mtimeMs > cutoff) continue;
        if (entry.isDirectory()) {
          for (const child of readdirSync(full)) {
            try { chmodSync(join(full, child), 0o600); } catch { /* ignore */ }
          }
        } else {
          try { chmodSync(full, 0o600); } catch { /* ignore */ }
        }
        rmSync(full, { recursive: true, force: true });
      } catch { /* ignore locked preview file */ }
    }
  } catch { /* non-fatal temp cleanup */ }
}
let testBlockSaveFailed = false;
let testBlockSaveSucceeded = false;
let testPageGetFailed = false;
let testPageOpenFailed = false;
let testPageListFailed = false;
let testSettingsMergeFailed = false;
let testRowUpdateFailed = false;

app.setName('AL-Dafter');
app.setAppUserModelId('com.al-dafter.app');
app.enableSandbox();

let dataDir = getDataDir();
app.setPath('userData', dataDir);

const hasLock = app.requestSingleInstanceLock();
if (!hasLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  void app.whenReady().then(async () => {
    vault = Vault.open(dataDir);
    const prefs = readDesktopPrefs();
    applyLaunchAtLogin(prefs.launchAtLogin);
    if (app.isPackaged) {
      const { UpdateManager } = await import('./update-manager.js');
      updateManager = new UpdateManager(() => requireVault().backup());
    }
    registerIpc();
    setupTray();
    const shouldStartHidden = startHiddenInTray && prefs.keepInBackground && Boolean(tray);
    createWindow(shouldStartHidden);
    powerMonitor.on('resume', notifySystemResume);
    powerMonitor.on('unlock-screen', notifySystemResume);
    updateManager?.initialize();
  }).catch((error) => {
    console.error('AL-Dafter failed to start.', error);
    app.quit();
  });
}

function createWindow(startHidden = false): void {
  const useTitleBarOverlay = process.platform === 'win32' || process.platform === 'linux';
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 600,
    show: !startHidden,
    backgroundColor: '#191919',
    title: 'AL-Dafter',
    autoHideMenuBar: true,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(useTitleBarOverlay ? {
      titleBarOverlay: {
        color: '#191919',
        symbolColor: '#d4d4d2',
        height: 40,
      },
    } : {}),
    webPreferences: {
      preload: join(dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      // Keep Yjs/WebRTC P2P sync responsive when the window is hidden in the system tray.
      backgroundThrottling: false,
    },
  });
  mainWindow = window;
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  const rendererPath = join(rendererRoot, 'index.html');
  const allowedFileUrl = pathToFileURL(rendererPath).href;
  const allowedDevUrl = process.env.ELECTRON_RENDERER_URL
    ? new URL(process.env.ELECTRON_RENDERER_URL).href
    : null;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== allowedFileUrl && url !== allowedDevUrl) event.preventDefault();
  });
  // Close handshake: when "Keep running in background" is enabled and the tray
  // is active (and the user did not explicitly quit), flush edits and hide to
  // the system tray so P2P sync keeps catching changes from other devices.
  // Otherwise, give the renderer up to 2s to flush before closing cleanly.
  let readyToClose = false;
  window.on('close', (event) => {
    if (readyToClose) return;
    const prefs = readDesktopPrefs();
    if (!isQuitting && prefs.keepInBackground && Boolean(tray)) {
      event.preventDefault();
      window.webContents.send('app:flush-before-close');
      window.hide();
      if (process.platform === 'win32' && !trayHintShown && app.isPackaged) {
        trayHintShown = true;
        try {
          tray?.displayBalloon({
            title: 'AL-Dafter is running in the background',
            content: 'Peer-to-peer sync stays active. Click the AL-Dafter tray icon to reopen, or right-click to quit.',
          });
        } catch { /* notification balloons are optional */ }
      }
      return;
    }
    event.preventDefault();
    window.webContents.send('app:flush-before-close');
    const finish = (): void => {
      if (readyToClose) return;
      readyToClose = true;
      window.close();
    };
    const timer = setTimeout(finish, 2000);
    ipcMain.once('app:flush-before-close-ack', () => { clearTimeout(timer); finish(); });
  });
  // Default-deny Electron permission handlers: embedded iframes and untrusted
  // subframes can never silently claim camera, mic, geolocation, USB, or HID.
  const ALLOWED_APP_PERMISSIONS = new Set(['clipboard-sanitized-write', 'clipboard-read', 'notifications']);
  const isTrustedAppUrl = (rawUrl: string): boolean => {
    if (!rawUrl) return false;
    const clean = rawUrl.split('#')[0]!.split('?')[0]!;
    if (clean === allowedFileUrl) return true;
    if (allowedDevUrl && rawUrl.startsWith(new URL(allowedDevUrl).origin)) return true;
    return false;
  };
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details.requestingUrl || webContents.getURL();
    callback(isTrustedAppUrl(requestingUrl) && ALLOWED_APP_PERMISSIONS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    const trusted = requestingOrigin === 'file://' || Boolean(allowedDevUrl && requestingOrigin === new URL(allowedDevUrl).origin);
    return trusted && ALLOWED_APP_PERMISSIONS.has(permission);
  });

  // Finalize renderer blob/anchor downloads directly into the OS Downloads folder
  // with collision-safe filenames so exports never stall waiting on a hidden save prompt
  // or leave orphan .tmp files behind.
  session.defaultSession.removeAllListeners('will-download');
  session.defaultSession.on('will-download', (_event, item) => {
    try {
      const downloadsDir = app.getPath('downloads');
      mkdirSync(downloadsDir, { recursive: true });
      const rawName = basename(item.getFilename() || 'al-dafter-export').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
      const safeName = rawName && rawName !== '.' && rawName !== '..' ? rawName : 'al-dafter-export';
      const dot = safeName.lastIndexOf('.');
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const ext = dot > 0 ? safeName.slice(dot) : '';
      let targetPath = join(downloadsDir, safeName);
      let suffix = 1;
      while (existsSync(targetPath) && suffix < 1000) {
        targetPath = join(downloadsDir, `${stem} (${suffix})${ext}`);
        suffix += 1;
      }
      const rel = relative(resolve(downloadsDir), resolve(targetPath));
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
        item.cancel();
        return;
      }
      item.setSavePath(targetPath);
    } catch {
      // Fall back to Electron's default download handling if downloadsDir is unavailable.
    }
  });

  // A file:// page sends no Referer (or a file Origin), which makes YouTube
  // refuse the player with Error 152/153. Scope a neutral HTTPS app identity
  // strictly to known player/embed hosts; never spoof arbitrary hosts.
  const ALLOWED_EMBED_HOSTS = [
    'youtube.com', 'www.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com',
    'vimeo.com', 'player.vimeo.com', 'loom.com', 'www.loom.com',
    'figma.com', 'www.figma.com', 'embed.figma.com',
    'codepen.io', 'codesandbox.io', 'miro.com', 'excalidraw.com',
    'open.spotify.com', 'w.soundcloud.com', 'docs.google.com', 'maps.google.com', 'gist.github.com',
  ];
  const isAllowedEmbedHost = (rawUrl: string): boolean => {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return ALLOWED_EMBED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    } catch {
      return false;
    }
  };
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://player.vimeo.com/*'] },
    (details, callback) => {
      const requestHeaders = details.requestHeaders;
      requestHeaders.Referer = details.url.includes('vimeo') ? 'https://vimeo.com/' : 'https://al-dafter.app/';
      for (const key of Object.keys(requestHeaders)) {
        if (key.toLowerCase() === 'origin' && /^(file:|null$)/i.test(requestHeaders[key] ?? '')) delete requestHeaders[key];
      }
      callback({ requestHeaders });
    },
  );
  // Only drop anti-framing headers on allowlisted embed providers (not every site
  // on the internet) so third-party clickjacking protections stay intact.
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['https://*/*'] },
    (details, callback) => {
      if (details.resourceType !== 'subFrame' || !details.responseHeaders || !isAllowedEmbedHost(details.url)) {
        callback({ responseHeaders: details.responseHeaders });
        return;
      }
      const responseHeaders = { ...details.responseHeaders };
      for (const key of Object.keys(responseHeaders)) {
        const lower = key.toLowerCase();
        if (lower === 'x-frame-options') { delete responseHeaders[key]; continue; }
        if (lower === 'content-security-policy') {
          responseHeaders[key] = (responseHeaders[key] ?? [])
            .map((value) => value.split(';').map((directive) => directive.trim()).filter((directive) => directive !== '' && !/^frame-ancestors\b/i.test(directive)).join('; '))
            .filter(Boolean);
          if ((responseHeaders[key] ?? []).length === 0) delete responseHeaders[key];
        }
      }
      callback({ responseHeaders });
    },
  );
  // Native fullscreen (F11 / OS command) hides the overlay controls, so the
  // renderer must release the 144px titlebar reservation while it lasts.
  const sendFullscreen = (full: boolean): void => { window.webContents.send('window:fullscreen-changed', full); };
  window.on('enter-full-screen', () => sendFullscreen(true));
  window.on('leave-full-screen', () => sendFullscreen(false));
  window.webContents.on('did-finish-load', () => sendFullscreen(window.isFullScreen()));
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    event.preventDefault();
    window.setFullScreen(!window.isFullScreen());
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(rendererPath);
  }
}

function requireVault(): Vault {
  if (!vault) throw new Error('The local vault is not ready.');
  return vault;
}

function requestRendererFlush(sender: WebContents): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (error?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener('updates:flush-ack', onAck);
      if (error) reject(new Error(error));
      else resolve();
    };
    const onAck = (event: Electron.IpcMainEvent, payload: unknown): void => {
      if (event.sender !== sender) return;
      const message = payload && typeof payload === 'object' && 'error' in payload ? (payload as { error?: unknown }).error : undefined;
      finish(typeof message === 'string' && message ? message.slice(0, 500) : undefined);
    };
    const timer = setTimeout(() => finish('The editor did not finish saving before the update could be installed.'), 20_000);
    ipcMain.on('updates:flush-ack', onAck);
    if (sender.isDestroyed()) {
      finish('The editor closed before the update could be installed.');
      return;
    }
    try {
      sender.send('updates:flush-request');
    } catch (error) {
      finish(error instanceof Error ? error.message : String(error));
    }
  });
}

function agentConfig(): AgentAccessConfig {
  if (app.isPackaged) {
    return {
      mode: 'packaged',
      command: process.execPath,
      args: [join(process.resourcesPath, 'app.asar', 'out', 'mcp', 'mcp', 'server.js')],
      env: { ELECTRON_RUN_AS_NODE: '1' },
      configPath: join(getDataDir(), 'agent-access.json'),
    };
  }
  return {
    mode: 'source',
    command: process.platform === 'win32' ? 'node' : 'node',
    args: [join(app.getAppPath(), 'bin', 'al-dafter-mcp.js')],
    env: {},
    configPath: join(getDataDir(), 'agent-access.json'),
  };
}

function assertTrustedSender(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): void {
  const frameUrl = event.senderFrame?.url || event.sender.getURL();
  const expectedFile = pathToFileURL(join(rendererRoot, 'index.html')).href;
  const cleanUrl = frameUrl.split('#')[0]!.split('?')[0]!;
  if (cleanUrl === expectedFile) return;
  if (process.env.ELECTRON_RENDERER_URL) {
    try {
      if (new URL(frameUrl).origin === new URL(process.env.ELECTRON_RENDERER_URL).origin) return;
    } catch { /* fall through */ }
  }
  throw new Error('Untrusted IPC sender rejected.');
}

function handleTrusted<T extends unknown[], R>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: T) => R,
): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedSender(event);
    return handler(event, ...(args as T));
  });
}

function registerIpc(): void {
  cleanupTempPreviews(24 * 60 * 60 * 1000);
  handleTrusted('vault:status', () => requireVault().status());
  handleTrusted('vault:change-version', () => requireVault().getChangeVersion());
  handleTrusted('vault:integrity', () => requireVault().integrityCheck());
  handleTrusted('vault:backup', () => {
    const path = requireVault().backup();
    return { path, createdAt: Date.now() };
  });
  handleTrusted('vault:show-backup', (_event, rawPath: unknown) => {
    if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) {
      throw new Error('Invalid backup path.');
    }
    const backupsRoot = resolve(dataDir, 'backups');
    const resolvedTarget = resolve(rawPath);
    const rel = relative(backupsRoot, resolvedTarget);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(resolvedTarget)) {
      throw new Error('Backup path must reside inside the AL-Dafter backups folder.');
    }
    shell.showItemInFolder(resolvedTarget);
  });
  const restoreVaultFromSqlite = (sourcePath: string): { safetyBackupPath: string } => {
    Vault.validateBackupFile(sourcePath);
    const current = requireVault();
    const targetDbPath = current.path;
    const safetyBackupPath = current.backup();
    current.close();
    vault = null;
    try {
      for (const sidecar of [`${targetDbPath}-wal`, `${targetDbPath}-shm`]) {
        if (existsSync(sidecar)) rmSync(sidecar, { force: true });
      }
      copyFileSync(sourcePath, targetDbPath);
      const reopened = Vault.open(dataDir);
      if (reopened.integrityCheck() !== 'ok') {
        reopened.close();
        throw new Error('Restored vault failed integrity verification.');
      }
      vault = reopened;
      refreshTrayMenu();
      return { safetyBackupPath };
    } catch (error) {
      try {
        for (const sidecar of [`${targetDbPath}-wal`, `${targetDbPath}-shm`]) {
          if (existsSync(sidecar)) rmSync(sidecar, { force: true });
        }
        copyFileSync(safetyBackupPath, targetDbPath);
        vault = Vault.open(dataDir);
      } catch {
        // Leave vault null if rollback also failed; surfaced to caller.
      }
      throw error;
    }
  };
  handleTrusted('backups:list', () => requireVault().listBackups());
  handleTrusted('backups:list-asset-ids', () => requireVault().listAssetMetadata());
  handleTrusted('backups:restore', (_event, rawPath: unknown) => {
    if (typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) {
      throw new Error('Invalid backup path.');
    }
    const backupsRoot = resolve(dataDir, 'backups');
    const resolvedTarget = resolve(rawPath);
    const rel = relative(backupsRoot, resolvedTarget);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !existsSync(resolvedTarget)) {
      throw new Error('Backup must reside inside the AL-Dafter backups folder.');
    }
    return restoreVaultFromSqlite(resolvedTarget);
  });
  handleTrusted('backups:restore-sqlite-file', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win!, {
      title: 'Restore AL-Dafter vault from a SQLite backup',
      properties: ['openFile'],
      filters: [{ name: 'AL-Dafter SQLite Backup', extensions: ['sqlite', 'db'] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const sourcePath = normalize(picked.filePaths[0]);
    const { safetyBackupPath } = restoreVaultFromSqlite(sourcePath);
    return { safetyBackupPath, sourcePath };
  });
  handleTrusted('app:open-external', (_event, url: string) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:' && parsed.protocol !== 'mailto:') {
      throw new Error('Only web or email links can be opened.');
    }
    return shell.openExternal(parsed.href);
  });
  handleTrusted('link:preview', (_event, url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) throw new Error('A URL is required.');
    return fetchLinkPreview(url);
  });
  ipcMain.on('window:set-titlebar-theme', (event, theme: unknown) => {
    try { assertTrustedSender(event); } catch { return; }
    if (theme !== 'dark' && theme !== 'light') return;
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win || win.isDestroyed() || typeof win.setTitleBarOverlay !== 'function') return;
    try {
      win.setTitleBarOverlay({
        color: theme === 'light' ? '#ffffff' : '#191919',
        symbolColor: theme === 'light' ? '#37352f' : '#d4d4d2',
        height: 40,
      });
    } catch {
      // Non-overlay platforms ignore titleBarOverlay updates.
    }
  });

  handleTrusted('pages:list', async (event, includeTrashed: boolean) => {
    if (process.env.AL_DAFTER_TEST_FAIL_PAGE_LIST_ONCE === '1' && !testPageListFailed && event.sender.getURL().includes('refresh-failure-test')) {
      testPageListFailed = true;
      throw new Error('Temporary page list refresh failure');
    }
    return requireVault().listPages(includeTrashed);
  });
  handleTrusted('pages:get', async (event, payload: { id: string; includeTrashed?: boolean }) => {
    const id = payload.id;
    if (process.env.AL_DAFTER_TEST_FAIL_PAGE_OPEN_ONCE === '1' && !testPageOpenFailed && event.sender.getURL().includes('open-failure-test')) {
      testPageOpenFailed = true;
      throw new Error('Temporary page open failure');
    }
    if (process.env.AL_DAFTER_TEST_FAIL_PAGE_GET_ONCE === '1' && testBlockSaveSucceeded && !testPageGetFailed) {
      testPageGetFailed = true;
      throw new Error('Temporary page refresh failure');
    }
    const testDelay = Number(process.env.AL_DAFTER_TEST_PAGE_GET_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0 && event.sender.getURL().includes('dirty-refresh-test')) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return requireVault().getPage(id, payload.includeTrashed);
  });
  handleTrusted('pages:create', (_event, input: { title: string; icon?: string; parentId?: string | null }) => requireVault().createPage(input));
  handleTrusted('pages:import', (_event, input: Parameters<Vault['importPage']>[0]) => requireVault().importPage(input));
  handleTrusted('pages:update', async (_event, payload: { id: string; patch: Parameters<Vault['updatePage']>[1] }) => {
    const testDelay = Number(process.env.AL_DAFTER_TEST_PAGE_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return requireVault().updatePage(payload.id, payload.patch);
  });
  handleTrusted('pages:move', (_event, payload: { id: string; parentId: string | null; position?: number | null }) => requireVault().movePage(payload.id, payload.parentId, payload.position));
  handleTrusted('pages:trash', (_event, id: string) => requireVault().trashPage(id));
  handleTrusted('pages:restore', (_event, id: string) => requireVault().restorePage(id));
  handleTrusted('pages:delete', (_event, id: string) => requireVault().deletePage(id));
  handleTrusted('pages:empty-trash', () => requireVault().emptyTrash());

  handleTrusted('blocks:get', (_event, id: string) => requireVault().getBlock(id));
  handleTrusted('blocks:list-by-kind', (_event, payload: { kind: BlockKind; options?: { pageId?: string; limit?: number } }) => (
    requireVault().listBlocksByKind(payload.kind, payload.options)
  ));
  ipcMain.on('blocks:flush', (event, pending: Array<{ id: string; content: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number; reconcile?: { content: string; kind: BlockKind; checked: boolean; data?: Record<string, unknown> } }>) => {
    try {
      assertTrustedSender(event);
      const revisions: Record<string, number> = {};
      for (const block of pending) {
        let updated;
        try {
          updated = requireVault().updateBlock(block.id, { content: block.content, kind: block.kind, checked: block.checked, data: block.data, expectedRevision: block.expectedRevision });
        } catch (error) {
          if (!block.reconcile) throw error;
          const current = requireVault().getBlock(block.id);
          const sameContent = current.content === sanitizeContent(block.reconcile.content);
          const sameKind = current.kind === block.reconcile.kind;
          const sameChecked = current.checked === Boolean(block.reconcile.checked);
          const sameData = JSON.stringify(current.data) === JSON.stringify(block.reconcile.data ?? {});
          if (!sameContent || !sameKind || !sameChecked || !sameData) throw error;
          updated = requireVault().updateBlock(block.id, { content: block.content, kind: block.kind, checked: block.checked, data: block.data, expectedRevision: current.revision });
        }
        revisions[block.id] = updated.revision;
      }
      event.returnValue = { ok: true, revisions };
    } catch (error) {
      event.returnValue = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  handleTrusted('blocks:insert', (_event, payload: { pageId: string; blocks: Parameters<Vault['insertBlocks']>[1] }) => requireVault().insertBlocks(payload.pageId, payload.blocks));
  handleTrusted('blocks:update', async (_event, payload: { id: string; patch: Parameters<Vault['updateBlock']>[1] }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_BLOCK_ONCE === '1' && !testBlockSaveFailed) {
      testBlockSaveFailed = true;
      throw new Error('Temporary save failure');
    }
    const testDelay = Number(process.env.AL_DAFTER_TEST_BLOCK_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    const updated = requireVault().updateBlock(payload.id, payload.patch);
    testBlockSaveSucceeded = true;
    const responseDelay = Number(process.env.AL_DAFTER_TEST_BLOCK_RESPONSE_DELAY_MS ?? 0);
    if (Number.isFinite(responseDelay) && responseDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, responseDelay));
    }
    return updated;
  });
  handleTrusted('blocks:move', (_event, payload: { id: string; afterId: string | null; options?: Parameters<Vault['moveBlock']>[2] }) => requireVault().moveBlock(payload.id, payload.afterId, payload.options));
  handleTrusted('blocks:delete', (_event, id: string) => requireVault().deleteBlock(id));

  handleTrusted('search:query', (_event, payload: { query: string; limit?: number; includeTrashed?: boolean }) => requireVault().search(payload.query, payload.limit, null, payload.includeTrashed));
  handleTrusted('backlinks:list', (_event, pageId: string) => requireVault().backlinks(pageId));
  handleTrusted('graph:links', () => requireVault().graphLinks());
  handleTrusted('export:print-pdf', async (_event, payload: { html: string; fileName: string }) => {
    const result = await dialog.showSaveDialog({
      title: 'Export page as PDF',
      defaultPath: `${payload.fileName.replace(/\.pdf$/i, '')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, javascript: false },
    });
    try {
      await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(payload.html)}`);
      const pdf = await printWindow.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
      await writeFile(result.filePath, pdf);
      return result.filePath;
    } finally {
      printWindow.destroy();
    }
  });
  handleTrusted('databases:list', () => requireVault().listDatabases());
  handleTrusted('databases:get', (_event, id: string) => requireVault().getDatabase(id));
  handleTrusted('databases:create', (_event, input: Parameters<Vault['createDatabase']>[0]) => requireVault().createDatabase(input));
  handleTrusted('databases:set-view', (_event, payload: { id: string; viewType: Parameters<Vault['setDatabaseView']>[1]; viewConfig?: Record<string, unknown> }) => requireVault().setDatabaseView(payload.id, payload.viewType, payload.viewConfig));
  handleTrusted('databases:update', (_event, payload: { id: string; patch: Parameters<Vault['updateDatabase']>[1] }) => requireVault().updateDatabase(payload.id, payload.patch));
  handleTrusted('databases:update-columns', (_event, payload: { id: string; columns: Parameters<Vault['updateDatabaseColumns']>[1]; expectedUpdatedAt?: number }) => requireVault().updateDatabaseColumns(payload.id, payload.columns, payload.expectedUpdatedAt));
  handleTrusted('databases:delete', (_event, id: string) => requireVault().deleteDatabase(id));
  handleTrusted('databaseRows:add', (_event, payload: { databaseId: string; cells?: Record<string, string | number | boolean | null>; appearance?: { cover?: string | null; icon?: string | null } }) => requireVault().addDatabaseRow(payload.databaseId, payload.cells, payload.appearance));
  handleTrusted('databaseRows:attach-page', (_event, payload: { databaseId: string; pageId: string; cells?: Record<string, string | number | boolean | null> }) => requireVault().attachPageToDatabase(payload.databaseId, payload.pageId, payload.cells));
  handleTrusted('databaseRows:update', (_event, payload: { id: string; cells: Record<string, string | number | boolean | null>; expectedRevision?: number; appearance?: { cover?: string | null; icon?: string | null } }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE === '1' && !testRowUpdateFailed && payload.cells.status === 'Ideas') {
      testRowUpdateFailed = true;
      throw new Error('Temporary database row save failure');
    }
    return requireVault().updateDatabaseRow(payload.id, payload.cells, payload.expectedRevision, payload.appearance);
  });
  handleTrusted('databaseRows:reorder', (_event, payload: { databaseId: string; orderedRowIds: string[] }) => requireVault().reorderDatabaseRows(payload.databaseId, payload.orderedRowIds));
  handleTrusted('databaseRows:delete', (_event, id: string) => requireVault().deleteDatabaseRow(id));

  handleTrusted('comments:list', (_event, pageId: string) => requireVault().listComments(pageId));
  handleTrusted('comments:add', (_event, payload: { pageId: string; content: string; parentId?: string | null; anchor?: { blockId: string; text: string } | null }) => requireVault().addComment(payload.pageId, payload.content, payload.parentId ?? null, payload.anchor ?? null));
  handleTrusted('comments:update', (_event, payload: { id: string; content: string }) => requireVault().updateComment(payload.id, payload.content));
  handleTrusted('comments:resolve', (_event, payload: { id: string; resolved: boolean }) => requireVault().setCommentResolved(payload.id, payload.resolved));
  handleTrusted('comments:delete', (_event, id: string) => requireVault().deleteComment(id));
  handleTrusted('comments:toggle-reaction', (_event, payload: { commentId: string; emoji: string; user: string }) => requireVault().toggleCommentReaction(payload.commentId, payload.emoji, payload.user));

  handleTrusted('settings:get', (_event, payload: { key: string; fallback: unknown }) => requireVault().getSetting(payload.key, payload.fallback));
  handleTrusted('settings:set', (_event, payload: { key: string; value: unknown }) => {
    requireVault().setSetting(payload.key, payload.value);
    if (payload.key === 'app-settings') {
      applyLaunchAtLogin(readDesktopPrefs().launchAtLogin);
      refreshTrayMenu();
    }
  });
  handleTrusted('settings:merge', async (event, payload: { key: string; patch: unknown; fallback: unknown }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_SETTINGS_ONCE === '1' && !testSettingsMergeFailed && event.sender.getURL().includes('settings-failure-test')) {
      testSettingsMergeFailed = true;
      throw new Error('Temporary settings save failure');
    }
    const merged = requireVault().mergeSetting(payload.key, payload.patch as Record<string, unknown>, payload.fallback);
    if (payload.key === 'app-settings') {
      applyLaunchAtLogin(readDesktopPrefs().launchAtLogin);
      refreshTrayMenu();
    }
    const testDelay = Number(process.env.AL_DAFTER_TEST_SETTINGS_MERGE_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0 && event.sender.getURL().includes('settings-race-test')) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return merged;
  });
  handleTrusted('agent:config', () => agentConfig());
  handleTrusted('assets:put-chunk', (_event, input: Parameters<Vault['putAssetChunk']>[0]) => requireVault().putAssetChunk(input));
  handleTrusted('assets:get', (_event, id: string) => requireVault().getAsset(id));
  handleTrusted('assets:get-bytes', (_event, id: string) => {
    const result = requireVault().getAssetBinary(id);
    return result ? { mime: result.mime, size: result.size, bytes: new Uint8Array(result.bytes) } : null;
  });
  handleTrusted('assets:resolve', (_event, id: string) => requireVault().resolveAsset(id));
  handleTrusted('assets:open-in-app', async (_event, payload: { id: string; filename: string }) => {
    const id = typeof payload?.id === 'string' ? payload.id : '';
    const rawName = typeof payload?.filename === 'string' ? payload.filename : '';
    const cleanName = basename(rawName).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
    if (!cleanName || !isSafeOpenInAppExtension(cleanName)) {
      throw new Error('This file type cannot be opened directly in an external app for security reasons. Download it instead.');
    }
    const binary = requireVault().getAssetBinary(id);
    if (!binary) throw new Error('The file is not available on this device yet.');
    const previewDir = join(PREVIEW_TEMP_ROOT, id.slice(0, 16));
    mkdirSync(previewDir, { recursive: true });
    const filePath = join(previewDir, cleanName);
    if (existsSync(filePath)) {
      try { chmodSync(filePath, 0o600); } catch { /* ignore */ }
    }
    writeFileSync(filePath, binary.bytes);
    createdPreviewFiles.add(filePath);
    try { chmodSync(filePath, 0o444); } catch { /* best-effort read-only preview */ }
    const err = await shell.openPath(filePath);
    if (err) throw new Error(err);
    return { path: filePath, readOnly: true };
  });
  const isApprovedLocalPath = (candidate: string): string | null => {
    const clean = typeof candidate === 'string' ? normalize(candidate.trim()) : '';
    if (!clean || !isAbsolute(clean) || clean.includes('\0')) return null;
    const approved = requireVault().getSetting<string[]>('linked-local-paths', []);
    if (approved.some((item) => normalize(item) === clean)) return clean;
    return null;
  };
  handleTrusted('assets:pick-local-file', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? undefined;
    const picked = await dialog.showOpenDialog(win ?? BrowserWindow.getAllWindows()[0]!, {
      title: 'Link a local file (stored on your disk, not copied into SQLite)',
      properties: ['openFile'],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const localPath = normalize(picked.filePaths[0]);
    const stats = statSync(localPath);
    if (!stats.isFile()) throw new Error('Select a file, not a folder.');
    const headBuf = Buffer.alloc(Math.min(64, stats.size));
    if (headBuf.byteLength > 0) {
      const fd = openSync(localPath, 'r');
      try { readSync(fd, headBuf, 0, headBuf.byteLength, 0); } finally { closeSync(fd); }
    }
    const existing = requireVault().getSetting<string[]>('linked-local-paths', []);
    if (!existing.some((item) => normalize(item) === localPath)) {
      requireVault().setSetting('linked-local-paths', [...existing.slice(-499), localPath]);
    }
    return {
      localPath,
      name: basename(localPath),
      size: stats.size,
      headBytes: new Uint8Array(headBuf),
    };
  });
  handleTrusted('assets:read-local-file', (_event, rawPath: string) => {
    const approvedPath = isApprovedLocalPath(rawPath);
    if (!approvedPath || !existsSync(approvedPath)) {
      return { exists: false, size: 0, bytes: new Uint8Array(0), partial: false };
    }
    const stats = statSync(approvedPath);
    if (!stats.isFile()) return { exists: false, size: 0, bytes: new Uint8Array(0), partial: false };
    const fullLimit = 64 * 1024 * 1024;
    if (stats.size <= fullLimit) {
      return { exists: true, size: stats.size, bytes: new Uint8Array(readFileSync(approvedPath)), partial: false };
    }
    // For huge (>64 MiB) linked designer files, read only the first 4 MiB header/thumbnail slice.
    const sliceLen = Math.min(stats.size, 4 * 1024 * 1024);
    const slice = Buffer.alloc(sliceLen);
    const fd = openSync(approvedPath, 'r');
    try { readSync(fd, slice, 0, sliceLen, 0); } finally { closeSync(fd); }
    return { exists: true, size: stats.size, bytes: new Uint8Array(slice), partial: true };
  });
  handleTrusted('assets:open-local-file', async (_event, rawPath: string) => {
    const approvedPath = isApprovedLocalPath(rawPath);
    if (!approvedPath || !existsSync(approvedPath)) {
      throw new Error('This linked file could not be found on this device. Click Relink to locate it.');
    }
    if (!isSafeOpenInAppExtension(basename(approvedPath))) {
      throw new Error('This file type cannot be opened directly in an external app for security reasons.');
    }
    const err = await shell.openPath(approvedPath);
    if (err) throw new Error(err);
    return { path: approvedPath };
  });
  handleTrusted('assets:delete', (_event, id: string) => requireVault().deleteAsset(id));
  handleTrusted('p2p:load-state', (_event, roomId: string) => {
    const state = requireVault().getSyncState(roomId);
    return state ? Buffer.from(state).toString('base64') : null;
  });
  handleTrusted('p2p:save-state', (_event, payload: { roomId: string; state: string }) => {
    if (typeof payload.state !== 'string' || payload.state.length > 90_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload.state)) {
      throw new Error('The sync document state is invalid.');
    }
    const state = Buffer.from(payload.state, 'base64');
    if (state.byteLength === 0 || state.byteLength > 64 * 1024 * 1024) throw new Error('The sync document state is invalid.');
    requireVault().setSyncState(payload.roomId, new Uint8Array(state));
  });
  handleTrusted('p2p:snapshot', () => requireVault().getWorkspaceSnapshot());
  handleTrusted('p2p:apply', (_event, snapshot: WorkspaceSnapshot) => requireVault().applyWorkspaceSnapshot(snapshot));
  handleTrusted('p2p:is-initialized', (_event, roomId: string) => requireVault().isP2PInitialized(roomId));
  handleTrusted('p2p:mark-initialized', (_event, roomId: string) => requireVault().markP2PInitialized(roomId));
  handleTrusted('p2p:change-token', () => requireVault().getSyncToken());
  handleTrusted('desktop:get-settings', () => ({
    ...readDesktopPrefs(),
    traySupported: Boolean(tray),
  }));
  const getInstallDirectories = (): string[] => {
    const dirs = new Set<string>();
    try { dirs.add(resolve(pathDirname(process.execPath))); } catch { /* ignore */ }
    try { dirs.add(resolve(app.getAppPath())); } catch { /* ignore */ }
    try { if (process.resourcesPath) dirs.add(resolve(process.resourcesPath)); } catch { /* ignore */ }
    const appImageDir = getLinuxAppImageDir();
    if (appImageDir) dirs.add(appImageDir);
    return Array.from(dirs);
  };
  const getDesktopStorageInfo = (): DesktopStorageInfo => {
    const envOverride = Boolean(process.env.AL_DAFTER_DATA_DIR?.trim());
    const defaultDir = getDefaultDataDir();
    const rawAppImage = process.platform === 'linux' ? process.env.APPIMAGE?.trim() : undefined;
    const appImagePath = rawAppImage && isAbsolute(rawAppImage) && existsSync(rawAppImage) ? resolve(rawAppImage) : null;
    const installDir = appImagePath
      ? pathDirname(appImagePath)
      : (app.isPackaged ? resolve(pathDirname(process.execPath)) : resolve(app.getAppPath()));
    let databaseSizeBytes = 0;
    try {
      const dbPath = getDatabasePath(dataDir);
      if (existsSync(dbPath)) databaseSizeBytes += statSync(dbPath).size;
      if (existsSync(`${dbPath}-wal`)) databaseSizeBytes += statSync(`${dbPath}-wal`).size;
    } catch { /* non-fatal */ }
    return {
      platform: process.platform,
      dataDir,
      defaultDataDir: defaultDir,
      isCustomDataDir: !envOverride && Boolean(readCustomDataDir(defaultDir)),
      envOverride,
      installDir,
      appImagePath,
      canRelocateApp: process.platform === 'linux' && Boolean(appImagePath),
      databaseSizeBytes,
    };
  };
  const migrateVaultToDir = async (
    targetDir: string,
    options: { isReset: boolean; sender: WebContents },
  ): Promise<{ moved: boolean; targetDir: string; safetyBackupPath: string; restarted: boolean }> => {
    if (process.env.AL_DAFTER_DATA_DIR?.trim()) {
      throw new Error('Workspace storage location is controlled by the AL_DAFTER_DATA_DIR environment variable.');
    }
    const validation = validateCustomDataDir(targetDir, {
      currentDataDir: dataDir,
      installDirs: getInstallDirectories(),
    });
    if (!validation.ok) throw new Error(validation.error);
    const resolvedTarget = validation.resolved;

    // Verify destination is writable before flushing or copying anything.
    mkdirSync(resolvedTarget, { recursive: true, mode: 0o700 });
    const writeProbe = join(resolvedTarget, `.al-dafter-probe-${process.pid}-${Date.now()}.tmp`);
    try {
      writeFileSync(writeProbe, 'ok', 'utf8');
      rmSync(writeProbe, { force: true });
    } catch {
      throw new Error('Cannot write to the selected folder. Check drive permissions or free space and try another folder.');
    }

    await requestRendererFlush(options.sender);
    const current = requireVault();
    const safetyBackupPath = current.backup();

    const targetDbPath = getDatabasePath(resolvedTarget);
    if (existsSync(targetDbPath)) {
      const stamp = new Date().toISOString().replaceAll(/[:.]/g, '-');
      copyFileSync(targetDbPath, join(resolvedTarget, `al-dafter.pre-migration-${stamp}.sqlite`));
    }
    const tempTargetDb = join(resolvedTarget, `.al-dafter-migrate-${process.pid}-${Date.now()}.sqlite`);
    try {
      current.backupTo(tempTargetDb);
      Vault.validateBackupFile(tempTargetDb);
      for (const sidecar of [`${targetDbPath}-wal`, `${targetDbPath}-shm`]) {
        if (existsSync(sidecar)) rmSync(sidecar, { force: true });
      }
      renameSync(tempTargetDb, targetDbPath);
    } catch (error) {
      try { if (existsSync(tempTargetDb)) rmSync(tempTargetDb, { force: true }); } catch { /* ignore */ }
      throw error;
    }

    // Copy existing backups and agent config into the new folder without overwriting newer files.
    const oldBackupsDir = join(dataDir, 'backups');
    const newBackupsDir = join(resolvedTarget, 'backups');
    if (existsSync(oldBackupsDir)) {
      mkdirSync(newBackupsDir, { recursive: true, mode: 0o700 });
      for (const entry of readdirSync(oldBackupsDir)) {
        const src = join(oldBackupsDir, entry);
        const dst = join(newBackupsDir, entry);
        try {
          if (statSync(src).isFile() && !existsSync(dst)) copyFileSync(src, dst);
        } catch { /* non-fatal individual backup copy */ }
      }
    }
    const oldAgentCfg = join(dataDir, 'agent-access.json');
    const newAgentCfg = join(resolvedTarget, 'agent-access.json');
    try {
      if (existsSync(oldAgentCfg) && !existsSync(newAgentCfg)) copyFileSync(oldAgentCfg, newAgentCfg);
    } catch { /* non-fatal */ }

    writeCustomDataDir(options.isReset ? null : resolvedTarget);

    if (process.env.AL_DAFTER_TEST_NO_RELAUNCH === '1') {
      current.close();
      vault = null;
      dataDir = resolvedTarget;
      vault = Vault.open(dataDir);
      refreshTrayMenu();
      return { moved: true, targetDir: resolvedTarget, safetyBackupPath, restarted: false };
    }

    isQuitting = true;
    current.close();
    vault = null;
    app.relaunch();
    app.exit(0);
    return { moved: true, targetDir: resolvedTarget, safetyBackupPath, restarted: true };
  };
  handleTrusted('desktop:get-storage-info', () => getDesktopStorageInfo());
  handleTrusted('desktop:open-data-dir', async () => {
    const err = await shell.openPath(dataDir);
    if (err) throw new Error(err);
  });
  handleTrusted('desktop:open-install-dir', async () => {
    const info = getDesktopStorageInfo();
    const err = await shell.openPath(info.installDir);
    if (err) throw new Error(err);
  });
  handleTrusted('desktop:choose-move-data-dir', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win!, {
      title: 'Choose a new drive or folder for AL-Dafter workspace data',
      buttonLabel: 'Move workspace here',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { moved: false };
    return migrateVaultToDir(picked.filePaths[0], { isReset: false, sender: event.sender });
  });
  handleTrusted('desktop:reset-data-dir', async (event) => {
    const defaultDir = getDefaultDataDir();
    return migrateVaultToDir(defaultDir, { isReset: true, sender: event.sender });
  });
  handleTrusted('desktop:relocate-linux-appimage', async (event) => {
    const info = getDesktopStorageInfo();
    if (!info.canRelocateApp || !info.appImagePath) {
      throw new Error('Moving the application binary from inside AL-Dafter is only available when running as a Linux AppImage.');
    }
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win!, {
      title: 'Choose a drive or folder to install AL-Dafter (AppImage)',
      buttonLabel: 'Install AL-Dafter here',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return { relocated: false };
    await requestRendererFlush(event.sender);
    const targetPath = relocateAppImageFile(info.appImagePath, picked.filePaths[0], { forbiddenDataDir: dataDir });
    const iconCandidate = join(app.getAppPath(), 'assets', 'al-dafter-logo-transparent.png');
    const desktopEntryPath = syncLinuxDesktopEntry(targetPath, {
      iconSourcePath: existsSync(iconCandidate) ? iconCandidate : undefined,
    });
    if (process.env.AL_DAFTER_TEST_NO_RELAUNCH === '1') {
      return { relocated: true, targetPath, desktopEntryPath, restarted: false };
    }
    isQuitting = true;
    vault?.close();
    vault = null;
    const child = spawn(targetPath, [], { detached: true, stdio: 'ignore' });
    child.unref();
    app.exit(0);
    return { relocated: true, targetPath, desktopEntryPath, restarted: true };
  });
  handleTrusted('desktop:set-keep-in-background', (_event, enabled: unknown) => {
    const next = saveDesktopPrefs({ keepInBackground: enabled === true });
    refreshTrayMenu();
    return { keepInBackground: next.keepInBackground };
  });
  handleTrusted('desktop:set-launch-at-login', (_event, enabled: unknown) => {
    const next = saveDesktopPrefs({ launchAtLogin: enabled === true });
    applyLaunchAtLogin(next.launchAtLogin);
    refreshTrayMenu();
    return { launchAtLogin: next.launchAtLogin };
  });
  ipcMain.on('desktop:report-sync-status', (event, status: unknown) => {
    try { assertTrustedSender(event); } catch { return; }
    if (!status || typeof status !== 'object') return;
    const raw = status as Partial<P2PSyncStatus>;
    const validStates = new Set(['offline', 'waiting', 'syncing', 'synced', 'error']);
    const state = typeof raw.state === 'string' && validStates.has(raw.state) ? raw.state : 'offline';
    traySyncStatus = {
      state,
      peers: typeof raw.peers === 'number' && Number.isFinite(raw.peers) ? Math.max(0, Math.round(raw.peers)) : 0,
      lastSyncedAt: typeof raw.lastSyncedAt === 'number' && Number.isFinite(raw.lastSyncedAt) ? raw.lastSyncedAt : null,
      message: typeof raw.message === 'string' ? raw.message.slice(0, 200) : null,
    };
    refreshTrayMenu();
  });
  handleTrusted('desktop:hide-to-tray', () => {
    if (mainWindow && !mainWindow.isDestroyed() && Boolean(tray)) {
      mainWindow.webContents.send('app:flush-before-close');
      mainWindow.hide();
    }
  });
  handleTrusted('desktop:quit', () => {
    isQuitting = true;
    app.quit();
  });
  handleTrusted('desktop:edit-action', (event, action: unknown) => {
    const sender = event.sender;
    if (sender.isDestroyed()) return;
    if (action === 'cut') sender.cut();
    else if (action === 'copy') sender.copy();
    else if (action === 'paste') sender.paste();
    else if (action === 'pastePlain') sender.pasteAndMatchStyle();
    else if (action === 'selectAll') sender.selectAll();
  });
  handleTrusted('desktop:copy-image', async (_event, raw: unknown) => {
    if (!(raw instanceof Uint8Array)) return false;
    if (raw.byteLength === 0 || raw.byteLength > 32 * 1024 * 1024) return false;
    const buf = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
    const image = nativeImage.createFromBuffer(buf);
    if (image.isEmpty()) return false;
    const legacy = clipboard as unknown as { writeImage?: (img: Electron.NativeImage) => void };
    if (typeof legacy.writeImage === 'function') {
      legacy.writeImage(image);
      return true;
    }
    const png = image.toPNG();
    const copy = new Uint8Array(png.byteLength);
    copy.set(png);
    await clipboard.write([new ElectronClipboardItem({ 'image/png': new Blob([copy], { type: 'image/png' }) })]);
    return true;
  });
  handleTrusted('import:pick-folder', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win!, {
      title: 'Choose an Obsidian vault or Markdown folder to import',
      properties: ['openDirectory'],
    });
    if (picked.canceled || !picked.filePaths[0]) return null;
    const rootDir = realpathSync(picked.filePaths[0]);
    const folderName = basename(rootDir) || 'Imported vault';
    const files: Array<{ path: string; data: Uint8Array }> = [];
    const SKIP_DIRS = new Set(['.obsidian', '.git', '.trash', '.svn', 'node_modules', '__MACOSX']);
    const MAX_FILES = 5_000;
    const MAX_BYTES = 250 * 1024 * 1024;
    const MAX_DEPTH = 16;
    let totalBytes = 0;

    const walk = (dir: string, relPrefix: string, depth: number): void => {
      if (depth > MAX_DEPTH || files.length >= MAX_FILES) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        if (files.length >= MAX_FILES) break;
        if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
        const full = join(dir, entry.name);
        let lstat;
        try { lstat = lstatSync(full); } catch { continue; }
        if (lstat.isSymbolicLink()) continue;
        const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (lstat.isDirectory()) {
          walk(full, relPath, depth + 1);
        } else if (lstat.isFile()) {
          if (lstat.size > 50 * 1024 * 1024) continue;
          if (totalBytes + lstat.size > MAX_BYTES) {
            throw new Error(`Folder "${folderName}" exceeds the 250 MB import limit.`);
          }
          totalBytes += lstat.size;
          files.push({ path: relPath, data: new Uint8Array(readFileSync(full)) });
        }
      }
    };

    walk(rootDir, '', 0);
    return { folderName, files };
  });
  handleTrusted('desktop:show-notification', (_event, payload: unknown) => {
    if (!Notification.isSupported() || !payload || typeof payload !== 'object') return false;
    const raw = payload as { title?: unknown; body?: unknown; silent?: unknown; eventId?: unknown };
    const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 140) : 'AL-Dafter';
    const body = typeof raw.body === 'string' ? raw.body.trim().slice(0, 320) : '';
    const eventId = typeof raw.eventId === 'string' ? raw.eventId.slice(0, 120) : undefined;
    try {
      const note = new Notification({
        title,
        body,
        silent: raw.silent === true,
      });
      note.on('click', () => {
        showMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('desktop:notification-clicked', eventId);
        }
      });
      note.show();
      return true;
    } catch {
      return false;
    }
  });
  handleTrusted('updates:status', () => updateManager?.getStatus() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  handleTrusted('updates:check', async () => updateManager?.check() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  handleTrusted('updates:download', async () => updateManager?.download() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  handleTrusted('updates:install', (event) => {
    isQuitting = true;
    return updateManager?.install(() => requestRendererFlush(event.sender));
  });
}

app.on('activate', () => {
  showMainWindow();
});

app.on('window-all-closed', () => {
  if (!isQuitting && readDesktopPrefs().keepInBackground && Boolean(tray)) return;
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  // Mark quitting BEFORE window close handlers run so close-to-tray yields,
  // while keeping SQLite open until `will-quit` so the renderer's close flush
  // can finish persisting pending titles, blocks, and settings!
  isQuitting = true;
  tray?.destroy();
  tray = null;
  lastTrayMenuKey = '';
});

app.on('will-quit', () => {
  cleanupTempPreviews(0);
  updateManager?.dispose();
  updateManager = null;
  vault?.close();
  vault = null;
});
