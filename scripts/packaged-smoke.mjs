import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { _electron as electron } from '@playwright/test';

const executable = process.env.AL_DAFTER_PACKAGED_EXE || join(process.cwd(), 'release', 'win-unpacked', 'AL-Dafter.exe');
const mcpEntry = join(dirname(executable), 'resources', 'app.asar', 'out', 'mcp', 'mcp', 'server.js');
const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-packaged-'));
const env = { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: dataDir, ELECTRON_RUN_AS_NODE: '1', PATH: '' };

const client = new Client({ name: 'al-dafter-packaged-test', version: '1.0.0' });
const transport = new StdioClientTransport({ command: executable, args: [mcpEntry], env, stderr: 'pipe' });
let app;
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  if (tools.length !== 24) throw new Error(`Expected 24 tools, received ${tools.length}.`);
  const result = await client.callTool({ name: 'al_dafter_status', arguments: {} });
  if (result.isError) throw new Error('Packaged MCP status call failed.');
  console.log(`Packaged MCP: ${tools.length} tools, status ok`);
} finally {
  await client.close();
}

try {
  const guiEnv = { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: dataDir, PATH: '' };
  app = await electron.launch({ executablePath: executable, args: [], env: guiEnv, cwd: process.cwd() });
  const page = await app.firstWindow();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.waitForSelector('.home-view', { timeout: 15000 });
  await page.getByRole('button', { name: 'New page', exact: true }).first().click();
  await page.waitForSelector('.editor-page', { timeout: 15000 });
  await page.screenshot({ path: 'test-results/al-dafter-packaged.png', fullPage: true });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Packaged GUI: home landing and editor loaded without errors');
  const update = await page.evaluate(() => window.alDafter.updates.status());
  if (!update.supported || !update.currentVersion) throw new Error('Packaged updater is not configured.');
  console.log(`Packaged updater: enabled for ${update.currentVersion}`);

  await page.locator('.workspace-button').click();
  await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
  await page.getByRole('button', { name: 'Sync & devices', exact: true }).click();
  await page.getByRole('button', { name: 'Create private room', exact: true }).click();
  await page.waitForSelector('img[alt=\"AL-Dafter private sync pairing QR code\"]');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  const roomId = await page.evaluate(async () => (await window.alDafter.settings.get('app-settings', {})).p2pRoomId);
  await page.waitForFunction(async (id) => await window.alDafter.p2p.isInitialized(id), roomId);
  await page.waitForSelector('.sidebar-sync-dot');
  console.log('Packaged P2P: encrypted room initialized');
} finally {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true });
}
