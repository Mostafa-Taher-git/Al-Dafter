import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Agent } from 'node:https';
import { Client } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { _electron as electron } from '@playwright/test';

const executable = process.env.AL_DAFTER_PACKAGED_EXE || join(process.cwd(), 'release', 'win-unpacked', 'AL-Dafter.exe');
const mcpEntry = join(dirname(executable), 'resources', 'app.asar', 'out', 'mcp', 'mcp', 'server.js');
const dataDir = mkdtempSync(join(tmpdir(), 'al-dafter-packaged-'));
const env = { ...getDefaultEnvironment(), AL_DAFTER_DATA_DIR: dataDir, ELECTRON_RUN_AS_NODE: '1', PATH: '' };

function secureRequest(url, token, method = 'GET', payload) {
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      agent: new Agent({ rejectUnauthorized: false }),
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
      response.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve({ status: response.statusCode, body });
      });
    });
    req.on('error', reject);
    req.end(payload ? JSON.stringify(payload) : undefined);
  });
}

const client = new Client({ name: 'al-dafter-packaged-test', version: '1.0.0' });
const transport = new StdioClientTransport({ command: executable, args: [mcpEntry], env, stderr: 'pipe' });
let app;
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  if (tools.length !== 23) throw new Error(`Expected 23 tools, received ${tools.length}.`);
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
  await page.waitForSelector('.editor-page', { timeout: 15000 });
  await page.screenshot({ path: 'test-results/al-dafter-packaged.png', fullPage: true });
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('Packaged GUI: editor loaded without errors');
  const update = await page.evaluate(() => window.alDafter.updates.status());
  if (!update.supported || !update.currentVersion) throw new Error('Packaged updater is not configured.');
  console.log(`Packaged updater: enabled for ${update.currentVersion}`);

  const mobile = await page.evaluate(() => window.alDafter.setMobileEnabled(true));
  const mobileUrl = new URL(mobile.url);
  mobileUrl.hash = '';
  const pairingToken = new URLSearchParams(mobile.url.split('#')[1]).get('pair');
  const paired = await secureRequest(new URL('/api/devices/pair', mobileUrl), null, 'POST', {
    pairingToken,
    name: 'Packaged smoke device',
    platform: 'Windows',
  });
  if (paired.status !== 200 || !paired.body.token) throw new Error('Packaged device pairing failed.');
  const response = await secureRequest(new URL('/api/status', mobileUrl), paired.body.token);
  if (response.status !== 200 || response.body.app !== 'AL-Dafter') throw new Error('Packaged mobile API failed.');
  console.log('Packaged mobile API: paired status ok');
  await page.evaluate(() => window.alDafter.setMobileEnabled(false));
} finally {
  await app?.close();
  rmSync(dataDir, { recursive: true, force: true });
}
