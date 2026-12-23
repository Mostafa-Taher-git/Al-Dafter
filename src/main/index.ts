import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, session, shell, Tray, type WebContents } from 'electron';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getDataDir } from '../shared/data/paths.js';
import { Vault } from '../shared/data/vault.js';
import { sanitizeContent } from '../shared/content.js';
import { isSafeOpenInAppExtension } from '../shared/file-signatures.js';
import type { AgentAccessConfig, BlockKind, P2PSyncStatus, WorkspaceSnapshot } from '../shared/types.js';
import type { UpdateManager } from './update-manager.js';
import { fetchLinkPreview } from './link-preview.js';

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

const dataDir = getDataDir();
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
  // A file:// page sends no Referer (or a file Origin), which makes YouTube
  // refuse the player with Error 152/153. Scope a neutral HTTPS app identity
  // to the player hosts and to user-pasted web embeds; never spoof a host.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*', '*://player.vimeo.com/*', 'http://*/*', 'https://*/*'] },
    (details, callback) => {
      const isPlayerHost = /youtube(-nocookie)?\.com/i.test(details.url) || details.url.includes('player.vimeo.com');
      if (!isPlayerHost && details.resourceType !== 'subFrame') { callback({ requestHeaders: details.requestHeaders }); return; }
      const requestHeaders = details.requestHeaders;
      requestHeaders.Referer = details.url.includes('vimeo') ? 'https://vimeo.com/' : 'https://al-dafter.app/';
      for (const key of Object.keys(requestHeaders)) {
        if (key.toLowerCase() === 'origin' && /^(file:|null$)/i.test(requestHeaders[key] ?? '')) delete requestHeaders[key];
      }
      callback({ requestHeaders });
    },
  );
  // Web embeds: the user pasted the URL into their own page, so drop the
  // anti-framing headers (X-Frame-Options / CSP frame-ancestors) on sub-frame
  // responses only. Every other CSP directive of the framed site still applies.
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['http://*/*', 'https://*/*'] },
    (details, callback) => {
      if (details.resourceType !== 'subFrame' || !details.responseHeaders) { callback({ responseHeaders: details.responseHeaders }); return; }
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

function registerIpc(): void {
  cleanupTempPreviews(24 * 60 * 60 * 1000);
  ipcMain.handle('vault:status', () => requireVault().status());
  ipcMain.handle('vault:change-version', () => requireVault().getChangeVersion());
  ipcMain.handle('vault:integrity', () => requireVault().integrityCheck());
  ipcMain.handle('vault:backup', () => {
    const path = requireVault().backup();
    return { path, createdAt: Date.now() };
  });
  ipcMain.handle('vault:show-backup', (_event, path: string) => shell.showItemInFolder(path));
  ipcMain.handle('app:open-external', (_event, url: string) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Only web links can be opened.');
    return shell.openExternal(parsed.href);
  });
  ipcMain.handle('link:preview', (_event, url: unknown) => {
    if (typeof url !== 'string' || !url.trim()) throw new Error('A URL is required.');
    return fetchLinkPreview(url);
  });
  ipcMain.on('window:set-titlebar-theme', (event, theme: unknown) => {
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

  ipcMain.handle('pages:list', async (event, includeTrashed: boolean) => {
    if (process.env.AL_DAFTER_TEST_FAIL_PAGE_LIST_ONCE === '1' && !testPageListFailed && event.sender.getURL().includes('refresh-failure-test')) {
      testPageListFailed = true;
      throw new Error('Temporary page list refresh failure');
    }
    return requireVault().listPages(includeTrashed);
  });
  ipcMain.handle('pages:get', async (event, payload: { id: string; includeTrashed?: boolean }) => {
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
  ipcMain.handle('pages:create', (_event, input: { title: string; icon?: string; parentId?: string | null }) => requireVault().createPage(input));
  ipcMain.handle('pages:import', (_event, input: Parameters<Vault['importPage']>[0]) => requireVault().importPage(input));
  ipcMain.handle('pages:update', async (_event, payload: { id: string; patch: Parameters<Vault['updatePage']>[1] }) => {
    const testDelay = Number(process.env.AL_DAFTER_TEST_PAGE_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return requireVault().updatePage(payload.id, payload.patch);
  });
  ipcMain.handle('pages:move', (_event, payload: { id: string; parentId: string | null; position?: number | null }) => requireVault().movePage(payload.id, payload.parentId, payload.position));
  ipcMain.handle('pages:trash', (_event, id: string) => requireVault().trashPage(id));
  ipcMain.handle('pages:restore', (_event, id: string) => requireVault().restorePage(id));
  ipcMain.handle('pages:delete', (_event, id: string) => requireVault().deletePage(id));
  ipcMain.handle('pages:empty-trash', () => requireVault().emptyTrash());

  ipcMain.handle('blocks:get', (_event, id: string) => requireVault().getBlock(id));
  ipcMain.on('blocks:flush', (event, pending: Array<{ id: string; content: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; expectedRevision?: number; reconcile?: { content: string; kind: BlockKind; checked: boolean; data?: Record<string, unknown> } }>) => {
    try {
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
  ipcMain.handle('blocks:insert', (_event, payload: { pageId: string; blocks: Parameters<Vault['insertBlocks']>[1] }) => requireVault().insertBlocks(payload.pageId, payload.blocks));
  ipcMain.handle('blocks:update', async (_event, payload: { id: string; patch: Parameters<Vault['updateBlock']>[1] }) => {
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
  ipcMain.handle('blocks:move', (_event, payload: { id: string; afterId: string | null; options?: Parameters<Vault['moveBlock']>[2] }) => requireVault().moveBlock(payload.id, payload.afterId, payload.options));
  ipcMain.handle('blocks:delete', (_event, id: string) => requireVault().deleteBlock(id));

  ipcMain.handle('search:query', (_event, payload: { query: string; limit?: number; includeTrashed?: boolean }) => requireVault().search(payload.query, payload.limit, null, payload.includeTrashed));
  ipcMain.handle('backlinks:list', (_event, pageId: string) => requireVault().backlinks(pageId));
  ipcMain.handle('graph:links', () => requireVault().graphLinks());
  ipcMain.handle('export:print-pdf', async (_event, payload: { html: string; fileName: string }) => {
    const result = await dialog.showSaveDialog({
      title: 'Export page as PDF',
      defaultPath: `${payload.fileName.replace(/\.pdf$/i, '')}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return null;
    const printWindow = new BrowserWindow({
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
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
  ipcMain.handle('databases:list', () => requireVault().listDatabases());
  ipcMain.handle('databases:get', (_event, id: string) => requireVault().getDatabase(id));
  ipcMain.handle('databases:create', (_event, input: Parameters<Vault['createDatabase']>[0]) => requireVault().createDatabase(input));
  ipcMain.handle('databases:set-view', (_event, payload: { id: string; viewType: Parameters<Vault['setDatabaseView']>[1]; viewConfig?: Record<string, unknown> }) => requireVault().setDatabaseView(payload.id, payload.viewType, payload.viewConfig));
  ipcMain.handle('databases:update', (_event, payload: { id: string; patch: Parameters<Vault['updateDatabase']>[1] }) => requireVault().updateDatabase(payload.id, payload.patch));
  ipcMain.handle('databases:update-columns', (_event, payload: { id: string; columns: Parameters<Vault['updateDatabaseColumns']>[1]; expectedUpdatedAt?: number }) => requireVault().updateDatabaseColumns(payload.id, payload.columns, payload.expectedUpdatedAt));
  ipcMain.handle('databases:delete', (_event, id: string) => requireVault().deleteDatabase(id));
  ipcMain.handle('databaseRows:add', (_event, payload: { databaseId: string; cells?: Record<string, string | number | boolean | null>; appearance?: { cover?: string | null; icon?: string | null } }) => requireVault().addDatabaseRow(payload.databaseId, payload.cells, payload.appearance));
  ipcMain.handle('databaseRows:update', (_event, payload: { id: string; cells: Record<string, string | number | boolean | null>; expectedRevision?: number; appearance?: { cover?: string | null; icon?: string | null } }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE === '1' && !testRowUpdateFailed && payload.cells.status === 'Ideas') {
      testRowUpdateFailed = true;
      throw new Error('Temporary database row save failure');
    }
    return requireVault().updateDatabaseRow(payload.id, payload.cells, payload.expectedRevision, payload.appearance);
  });
  ipcMain.handle('databaseRows:delete', (_event, id: string) => requireVault().deleteDatabaseRow(id));

  ipcMain.handle('comments:list', (_event, pageId: string) => requireVault().listComments(pageId));
  ipcMain.handle('comments:add', (_event, payload: { pageId: string; content: string; parentId?: string | null; anchor?: { blockId: string; text: string } | null }) => requireVault().addComment(payload.pageId, payload.content, payload.parentId ?? null, payload.anchor ?? null));
  ipcMain.handle('comments:update', (_event, payload: { id: string; content: string }) => requireVault().updateComment(payload.id, payload.content));
  ipcMain.handle('comments:resolve', (_event, payload: { id: string; resolved: boolean }) => requireVault().setCommentResolved(payload.id, payload.resolved));
  ipcMain.handle('comments:delete', (_event, id: string) => requireVault().deleteComment(id));
  ipcMain.handle('comments:toggle-reaction', (_event, payload: { commentId: string; emoji: string; user: string }) => requireVault().toggleCommentReaction(payload.commentId, payload.emoji, payload.user));

  ipcMain.handle('settings:get', (_event, payload: { key: string; fallback: unknown }) => requireVault().getSetting(payload.key, payload.fallback));
  ipcMain.handle('settings:set', (_event, payload: { key: string; value: unknown }) => {
    requireVault().setSetting(payload.key, payload.value);
    if (payload.key === 'app-settings') {
      applyLaunchAtLogin(readDesktopPrefs().launchAtLogin);
      refreshTrayMenu();
    }
  });
  ipcMain.handle('settings:merge', async (event, payload: { key: string; patch: unknown; fallback: unknown }) => {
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
  ipcMain.handle('agent:config', () => agentConfig());
  ipcMain.handle('assets:put-chunk', (_event, input: Parameters<Vault['putAssetChunk']>[0]) => requireVault().putAssetChunk(input));
  ipcMain.handle('assets:get', (_event, id: string) => requireVault().getAsset(id));
  ipcMain.handle('assets:get-bytes', (_event, id: string) => {
    const result = requireVault().getAssetBinary(id);
    return result ? { mime: result.mime, size: result.size, bytes: new Uint8Array(result.bytes) } : null;
  });
  ipcMain.handle('assets:resolve', (_event, id: string) => requireVault().resolveAsset(id));
  ipcMain.handle('assets:open-in-app', async (_event, payload: { id: string; filename: string }) => {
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
  ipcMain.handle('assets:pick-local-file', async (event) => {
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
  ipcMain.handle('assets:read-local-file', (_event, rawPath: string) => {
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
  ipcMain.handle('assets:open-local-file', async (_event, rawPath: string) => {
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
  ipcMain.handle('assets:delete', (_event, id: string) => requireVault().deleteAsset(id));
  ipcMain.handle('p2p:load-state', (_event, roomId: string) => {
    const state = requireVault().getSyncState(roomId);
    return state ? Buffer.from(state).toString('base64') : null;
  });
  ipcMain.handle('p2p:save-state', (_event, payload: { roomId: string; state: string }) => {
    if (typeof payload.state !== 'string' || payload.state.length > 90_000_000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload.state)) {
      throw new Error('The sync document state is invalid.');
    }
    const state = Buffer.from(payload.state, 'base64');
    if (state.byteLength === 0 || state.byteLength > 64 * 1024 * 1024) throw new Error('The sync document state is invalid.');
    requireVault().setSyncState(payload.roomId, new Uint8Array(state));
  });
  ipcMain.handle('p2p:snapshot', () => requireVault().getWorkspaceSnapshot());
  ipcMain.handle('p2p:apply', (_event, snapshot: WorkspaceSnapshot) => requireVault().applyWorkspaceSnapshot(snapshot));
  ipcMain.handle('p2p:is-initialized', (_event, roomId: string) => requireVault().isP2PInitialized(roomId));
  ipcMain.handle('p2p:mark-initialized', (_event, roomId: string) => requireVault().markP2PInitialized(roomId));
  ipcMain.handle('p2p:change-token', () => requireVault().getSyncToken());
  ipcMain.handle('desktop:get-settings', () => ({
    ...readDesktopPrefs(),
    traySupported: Boolean(tray),
  }));
  ipcMain.handle('desktop:set-keep-in-background', (_event, enabled: unknown) => {
    const next = saveDesktopPrefs({ keepInBackground: enabled === true });
    refreshTrayMenu();
    return { keepInBackground: next.keepInBackground };
  });
  ipcMain.handle('desktop:set-launch-at-login', (_event, enabled: unknown) => {
    const next = saveDesktopPrefs({ launchAtLogin: enabled === true });
    applyLaunchAtLogin(next.launchAtLogin);
    refreshTrayMenu();
    return { launchAtLogin: next.launchAtLogin };
  });
  ipcMain.on('desktop:report-sync-status', (_event, status: unknown) => {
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
  ipcMain.handle('desktop:hide-to-tray', () => {
    if (mainWindow && !mainWindow.isDestroyed() && Boolean(tray)) {
      mainWindow.webContents.send('app:flush-before-close');
      mainWindow.hide();
    }
  });
  ipcMain.handle('desktop:quit', () => {
    isQuitting = true;
    app.quit();
  });
  ipcMain.handle('desktop:edit-action', (event, action: unknown) => {
    const sender = event.sender;
    if (sender.isDestroyed()) return;
    if (action === 'cut') sender.cut();
    else if (action === 'copy') sender.copy();
    else if (action === 'paste') sender.paste();
    else if (action === 'pastePlain') sender.pasteAndMatchStyle();
    else if (action === 'selectAll') sender.selectAll();
  });
  ipcMain.handle('updates:status', () => updateManager?.getStatus() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:check', async () => updateManager?.check() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:download', async () => updateManager?.download() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:install', (event) => {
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
