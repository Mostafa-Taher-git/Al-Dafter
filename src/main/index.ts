import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { getDataDir } from '../shared/data/paths.js';
import { Vault } from '../shared/data/vault.js';
import { sanitizeContent } from '../shared/content.js';
import type { AgentAccessConfig, BlockKind } from '../shared/types.js';
import { MobileServer } from './mobile-server.js';
import type { UpdateManager } from './update-manager.js';

const dirname = fileURLToPath(new URL('.', import.meta.url));
const rendererRoot = join(dirname, '../renderer');
let vault: Vault | null = null;
let mobileServer: MobileServer | null = null;
let updateManager: UpdateManager | null = null;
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
    const window = BrowserWindow.getAllWindows()[0];
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });

  void app.whenReady().then(async () => {
    vault = Vault.open(dataDir);
    mobileServer = new MobileServer(dataDir, rendererRoot);
    if (app.isPackaged) {
      const { UpdateManager } = await import('./update-manager.js');
      updateManager = new UpdateManager();
    }
    registerIpc();
    createWindow();
    updateManager?.initialize();
  }).catch((error) => {
    console.error('AL-Dafter failed to start.', error);
    app.quit();
  });
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 480,
    minHeight: 600,
    backgroundColor: '#191919',
    title: 'AL-Dafter',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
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

function requireMobileServer(): MobileServer {
  if (!mobileServer) throw new Error('The mobile server is not ready.');
  return mobileServer;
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
  ipcMain.handle('vault:status', () => requireVault().status());
  ipcMain.handle('vault:change-version', () => {
    const status = requireVault().status();
    return status.changeVersion;
  });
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

  ipcMain.handle('pages:list', async (event, includeTrashed: boolean) => {
    if (process.env.AL_DAFTER_TEST_FAIL_PAGE_LIST_ONCE === '1' && !testPageListFailed && event.sender.getURL().includes('refresh-failure-test')) {
      testPageListFailed = true;
      throw new Error('Temporary page list refresh failure');
    }
    return requireVault().listPages(includeTrashed);
  });
  ipcMain.handle('pages:get', async (event, id: string) => {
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
    return requireVault().getPage(id);
  });
  ipcMain.handle('pages:create', (_event, input: { title: string; icon?: string; parentId?: string | null }) => requireVault().createPage(input));
  ipcMain.handle('pages:update', async (_event, payload: { id: string; patch: Parameters<Vault['updatePage']>[1] }) => {
    const testDelay = Number(process.env.AL_DAFTER_TEST_PAGE_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return requireVault().updatePage(payload.id, payload.patch);
  });
  ipcMain.handle('pages:move', (_event, payload: { id: string; parentId: string | null }) => requireVault().movePage(payload.id, payload.parentId));
  ipcMain.handle('pages:trash', (_event, id: string) => requireVault().trashPage(id));
  ipcMain.handle('pages:restore', (_event, id: string) => requireVault().restorePage(id));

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

  ipcMain.handle('search:query', (_event, payload: { query: string; limit?: number }) => requireVault().search(payload.query, payload.limit));
  ipcMain.handle('databases:list', () => requireVault().listDatabases());
  ipcMain.handle('databases:get', (_event, id: string) => requireVault().getDatabase(id));
  ipcMain.handle('databases:create', (_event, input: Parameters<Vault['createDatabase']>[0]) => requireVault().createDatabase(input));
  ipcMain.handle('databases:set-view', (_event, payload: { id: string; viewType: Parameters<Vault['setDatabaseView']>[1]; viewConfig?: Record<string, unknown> }) => requireVault().setDatabaseView(payload.id, payload.viewType, payload.viewConfig));
  ipcMain.handle('databases:update-columns', (_event, payload: { id: string; columns: Parameters<Vault['updateDatabaseColumns']>[1]; expectedUpdatedAt?: number }) => requireVault().updateDatabaseColumns(payload.id, payload.columns, payload.expectedUpdatedAt));
  ipcMain.handle('databaseRows:add', (_event, payload: { databaseId: string; cells?: Record<string, string | number | boolean | null>; appearance?: { cover?: string | null; icon?: string | null } }) => requireVault().addDatabaseRow(payload.databaseId, payload.cells, payload.appearance));
  ipcMain.handle('databaseRows:update', (event, payload: { id: string; cells: Record<string, string | number | boolean | null>; expectedRevision?: number; appearance?: { cover?: string | null; icon?: string | null } }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_ROW_UPDATE_ONCE === '1' && !testRowUpdateFailed && event.sender.getURL().includes('row-failure-test')) {
      testRowUpdateFailed = true;
      throw new Error('Temporary database row save failure');
    }
    return requireVault().updateDatabaseRow(payload.id, payload.cells, payload.expectedRevision, payload.appearance);
  });
  ipcMain.handle('databaseRows:delete', (_event, id: string) => requireVault().deleteDatabaseRow(id));

  ipcMain.handle('comments:list', (_event, pageId: string) => requireVault().listComments(pageId));
  ipcMain.handle('comments:add', (_event, payload: { pageId: string; content: string; parentId?: string | null }) => requireVault().addComment(payload.pageId, payload.content, payload.parentId ?? null));
  ipcMain.handle('comments:update', (_event, payload: { id: string; content: string }) => requireVault().updateComment(payload.id, payload.content));
  ipcMain.handle('comments:resolve', (_event, payload: { id: string; resolved: boolean }) => requireVault().setCommentResolved(payload.id, payload.resolved));
  ipcMain.handle('comments:delete', (_event, id: string) => requireVault().deleteComment(id));

  ipcMain.handle('settings:get', (_event, payload: { key: string; fallback: unknown }) => requireVault().getSetting(payload.key, payload.fallback));
  ipcMain.handle('settings:set', (_event, payload: { key: string; value: unknown }) => requireVault().setSetting(payload.key, payload.value));
  ipcMain.handle('settings:merge', async (event, payload: { key: string; patch: unknown; fallback: unknown }) => {
    if (process.env.AL_DAFTER_TEST_FAIL_SETTINGS_ONCE === '1' && !testSettingsMergeFailed && event.sender.getURL().includes('settings-failure-test')) {
      testSettingsMergeFailed = true;
      throw new Error('Temporary settings save failure');
    }
    const merged = requireVault().mergeSetting(payload.key, payload.patch as Record<string, unknown>, payload.fallback);
    const testDelay = Number(process.env.AL_DAFTER_TEST_SETTINGS_MERGE_DELAY_MS ?? 0);
    if (Number.isFinite(testDelay) && testDelay > 0 && event.sender.getURL().includes('settings-race-test')) {
      await new Promise((resolve) => setTimeout(resolve, testDelay));
    }
    return merged;
  });
  ipcMain.handle('agent:config', () => agentConfig());
  ipcMain.handle('mobile:status', () => mobileServer?.status() ?? { enabled: false, url: '', qrDataUrl: '', pairingExpiresAt: null });
  ipcMain.handle('mobile:set-enabled', (_event, enabled: boolean) => mobileServer?.setEnabled(enabled));
  ipcMain.handle('mobile:regenerate-pairing', () => requireMobileServer().regeneratePairing());
  ipcMain.handle('mobile:devices:list', () => requireMobileServer().listDevices());
  ipcMain.handle('mobile:devices:update', (_event, payload: { id: string; patch: Parameters<MobileServer['updateDevice']>[1] }) => requireMobileServer().updateDevice(payload.id, payload.patch));
  ipcMain.handle('mobile:devices:revoke', (_event, id: string) => requireMobileServer().revokeDevice(id));
  ipcMain.handle('updates:status', () => updateManager?.getStatus() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:check', async () => updateManager?.check() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:download', async () => updateManager?.download() ?? { supported: false, currentVersion: app.getVersion(), checking: false, downloading: false, progress: 0, available: false, version: null, downloaded: false, error: null });
  ipcMain.handle('updates:install', () => updateManager?.install());
}

app.on('window-all-closed', () => {
  vault?.close();
  vault = null;
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  updateManager?.dispose();
  updateManager = null;
  if (mobileServer) void mobileServer.stop();
  mobileServer = null;
  vault?.close();
  vault = null;
});
