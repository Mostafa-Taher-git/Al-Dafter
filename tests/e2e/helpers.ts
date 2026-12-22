import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { _electron as electron, expect, test } from '@playwright/test';
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { Vault } from '../../src/shared/data/vault.js';

/** Choose an option from a Radix-backed NotionSelect by its underlying value. */
export async function selectOption(trigger: Locator, value: string): Promise<void> {
  await trigger.click();
  await trigger.page().locator(`.notion-select-option[data-value="${value}"]`).click();
  await expect(trigger.page().locator('.notion-select-menu')).toHaveCount(0);
}

/** Collect console errors and uncaught page errors so a test can assert a zero-error UI. */
export function collectPageErrors(page: Page): { errors: string[] } {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    // Chromium emits this permissions-policy notice on Windows CI when a
    // document lacks compute-pressure permission; the app never uses the API.
    if (message.text().includes('Permissions policy violation: compute-pressure')) return;
    errors.push(`console.error: ${message.text()}`);
  });
  return { errors };
}

export function removeTestDir(path: string): void {  try {
    rmSync(path, { recursive: true, force: true });
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    try {
      rmSync(path, { recursive: true, force: true });
    } catch (retryError) {
      if ((retryError as NodeJS.ErrnoException).code !== 'EPERM') throw retryError;
      console.warn(`Windows retained the temporary Electron profile: ${path}`);
    }
  }
}

export async function launch(
  dataDir: string,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.'],
    cwd: process.cwd(),
    env: { ...process.env, AL_DAFTER_DATA_DIR: dataDir, ...extraEnv, ELECTRON_RUN_AS_NODE: undefined },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForSelector('.app-shell');
  // Platform-by-runtime: Electron is desktop unless a spec asks for the
  // mobile runtime via extraEnv AL_DAFTER_PLATFORM (seeded before reload).
  const platformOverride = extraEnv.AL_DAFTER_PLATFORM;
  if (platformOverride) {
    await page.evaluate((value) => localStorage.setItem('al-dafter:platform-override', value), platformOverride);
    await page.reload();
    await page.waitForSelector('.app-shell');
  }
  return { app, page };
}

export async function openSettings(page: Page): Promise<void> {
  await page.locator('.workspace-button').click();
  await page.getByRole('menuitem', { name: 'Notebook settings', exact: true }).click();
}

/** Open the first sidebar page when a test exercises an editor page directly (strict landing page opens Home). */
export async function openFirstPage(page: Page): Promise<void> {
  if (await page.locator('.editor-page').count() > 0) return;
  const openSidebarBtn = page.locator('[aria-label="Open sidebar"]:visible').first();
  if (await openSidebarBtn.count() > 0 && await page.locator('.sidebar.is-mobile-open').count() === 0 && await page.locator('.tree-page-link:visible').count() === 0) {
    await openSidebarBtn.click();
  }
  await page.locator('.tree-page-link').first().click();
  await expect(page.locator('.editor-page')).toBeVisible();
}

export function silentWavDataUrl(): string {  const wav = Buffer.alloc(46);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2, 40);
  return `data:audio/wav;base64,${wav.toString('base64')}`;
}

export async function seedSprint5Database(page: Page): Promise<string> {
  const databaseId = await page.evaluate(async () => {
    const database = await window.alDafter.databases.create({
      name: 'Sprint 5 DB',
      pageId: null,
      viewType: 'table',
      columns: [
        { id: 'title', name: 'Name', type: 'text', width: 280 },
        { id: 'status', name: 'Status', type: 'status', options: ['High', 'Low'] },
      ],
    });
    await window.alDafter.databaseRows.add(database.id, { title: 'Alpha', status: 'High' }, { icon: '📄' });
    await window.alDafter.databaseRows.add(database.id, { title: 'Beta', status: 'Low' }, { icon: '📄' });
    return database.id;
  });
  await page.reload();
  await page.waitForSelector('.app-shell');
  return databaseId;
}
/** Minimal stored-entry ZIP writer for synthetic Notion/DOCX exports in tests. */
export function storedZip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  const names = Object.keys(files);
  for (const name of names) {
    const nameBytes = Buffer.from(name, 'utf8');
    const value = files[name]!;
    const data = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
    const local = Buffer.alloc(30 + nameBytes.length + data.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);
    data.copy(local, 30 + nameBytes.length);
    locals.push(local);
    const directory = Buffer.alloc(46 + nameBytes.length);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(nameBytes.length, 28);
    directory.writeUInt32LE(offset, 42);
    nameBytes.copy(directory, 46);
    central.push(directory);
    offset += local.length;
  }
  const centralSize = central.reduce((total, part) => total + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(names.length, 8);
  eocd.writeUInt16LE(names.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...central, eocd]);
}
export { mkdtempSync, rmSync, tmpdir, join, DatabaseSync, electron, expect, test, Vault };
export type { ElectronApplication, Page };

