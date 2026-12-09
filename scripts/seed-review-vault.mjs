#!/usr/bin/env node
/**
 * Seed a clean-slate AL-Dafter review vault from a sanitized Notion export.
 *
 *   node scripts/seed-review-vault.mjs --source <workspace-export.json> --target <dataDir> [options]
 *
 * Options:
 *   --shots <dir>        Capture one screenshot per seeded page into <dir>.
 *   --whiteboard <list>  Comma-separated page titles that also get a sample
 *                        native transparent Whiteboard block.
 *   --keep-open          Leave the app running after seeding (for manual review).
 *
 * The script contains no workspace data of its own: every title, icon, cover,
 * block and row comes from the export passed with --source. It launches the
 * real built app against --target and seeds through the public renderer API
 * (window.alDafter), so storage, search indexes and CRDT state stay intact.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from '@playwright/test';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, '..');
const COVERS_DIR = join(REPO_ROOT, 'src', 'renderer', 'public', 'covers', 'notion-gallery');
const COVER_PREFIX = '/covers/notion-gallery/';

function usage() {
  console.log('Usage: node scripts/seed-review-vault.mjs --source <json> --target <dir> [--shots <dir>] [--whiteboard "Title A,Title B"] [--keep-open]');
}

function parseArgs(argv) {
  const args = { source: null, target: null, shots: null, whiteboard: [], keepOpen: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--source') args.source = argv[++index];
    else if (flag === '--target') args.target = argv[++index];
    else if (flag === '--shots') args.shots = argv[++index];
    else if (flag === '--whiteboard') args.whiteboard = String(argv[++index] ?? '').split(',').map((item) => item.trim()).filter(Boolean);
    else if (flag === '--keep-open') args.keepOpen = true;
    else if (flag === '--help' || flag === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${flag}`);
  }
  return args;
}

function assertSafeTarget(target) {
  if (!target || !isAbsolute(target)) throw new Error('--target must be an absolute directory path.');
  const resolved = resolve(target);
  const underTemp = relative(resolve(tmpdir()), resolved);
  const insideRepo = relative(REPO_ROOT, resolved);
  if (resolved === REPO_ROOT || (!insideRepo.startsWith('..') && !isAbsolute(insideRepo))) {
    throw new Error(`Refusing to wipe a directory inside the repository: ${resolved}`);
  }
  if (!underTemp || underTemp.startsWith('..') || isAbsolute(underTemp)) {
    const marker = join(resolved, '.al-dafter-review');
    if (existsSync(resolved) && readdirSync(resolved).length > 0 && !existsSync(marker)) {
      throw new Error(`Refusing to wipe non-empty ${resolved}: it is outside the temp directory and has no .al-dafter-review marker.`);
    }
  }
  return resolved;
}

function bundledCovers() {
  try { return readdirSync(COVERS_DIR).filter((name) => /\.(jpe?g|png|webp)$/i.test(name)).sort(); }
  catch { return []; }
}

function hashString(value) {
  let hash = 0;
  for (const char of value) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash;
}

/** Map a Notion cover reference onto our bundled offline gallery. */
function mapCover(key, covers) {
  if (!key) return null;
  const bare = String(key).replace(/^.*\//, '').replace(/\.(jpe?g|png|webp)$/i, '');
  const family = bare.split(/[_-]/)[0]?.toLowerCase();
  const sameFamily = family ? covers.filter((name) => name.toLowerCase().startsWith(family)) : [];
  if (sameFamily.length) return `${COVER_PREFIX}${sameFamily[hashString(bare) % sameFamily.length]}`;
  if (!covers.length) return null;
  return `${COVER_PREFIX}${covers[hashString(String(key)) % covers.length]}`;
}

function iconOf(value) {
  const text = String(value ?? '').trim();
  if (!text || /change page icon/i.test(text)) return '';
  return text;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function paragraph(text) {
  return `<p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;
}

function blockOf(raw) {
  const text = String(raw.text ?? '');
  switch (raw.type) {
    case 'paragraph': return { kind: 'paragraph', content: paragraph(text) };
    case 'heading_1': return { kind: 'heading1', content: paragraph(text) };
    case 'heading_2': return { kind: 'heading2', content: paragraph(text) };
    case 'heading_3': return { kind: 'heading3', content: paragraph(text) };
    case 'heading_4': return { kind: 'heading4', content: paragraph(text) };
    case 'quote': return { kind: 'quote', content: paragraph(text) };
    case 'bulleted_list': case 'bulleted_list_item': return { kind: 'bulleted', content: paragraph(text) };
    case 'numbered_list': case 'numbered_list_item': return { kind: 'numbered', content: paragraph(text) };
    case 'to_do': return { kind: 'checklist', content: paragraph(text), checked: Boolean(raw.checked) };
    case 'callout': return { kind: 'callout', content: paragraph(text), data: { icon: '💡', color: 'yellow' } };
    case 'divider': return { kind: 'divider', content: '' };
    case 'bookmark': {
      const href = String(raw.href ?? '').trim();
      const title = text.replace(href, '').trim() || href;
      return { kind: 'bookmark', content: '', data: { url: href, title } };
    }
    case 'code': return { kind: 'code', content: paragraph(text), data: { language: String(raw.language ?? 'text') } };
    default: return null;
  }
}

function slug(value) {
  return String(value).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page';
}

/** Derive page parents from subpage blocks, then attach databases by sidebar order. */
function buildModel(exportData, options) {
  const pages = Array.isArray(exportData.pages) ? exportData.pages : [];
  const databases = Array.isArray(exportData.databases) ? exportData.databases : [];
  const sidebar = Array.isArray(exportData.sidebarItems) ? exportData.sidebarItems : [];
  const covers = bundledCovers();
  const parentOf = new Map();
  for (const page of pages) {
    for (const block of page.blocks ?? []) {
      if (block.type !== 'subpage') continue;
      const child = pages.find((candidate) => candidate.title === block.text && candidate.index !== page.index && !parentOf.has(candidate.index));
      if (child) parentOf.set(child.index, page.index);
    }
  }

  // Sidebar views list each database once (plus extra "•" tabs of the same one);
  // mapping them in order onto the export's database list keeps titles generic.
  let lastTopLevel = null;
  const viewParents = new Map();
  let databaseCursor = 0;
  const orderedDatabases = [...databases].sort((a, b) => a.index - b.index);
  for (const item of sidebar) {
    if (!item.isViewLink) {
      const page = pages.find((candidate) => candidate.title === item.title);
      if (page && !parentOf.has(page.index)) lastTopLevel = page.index;
      continue;
    }
    if (String(item.title).startsWith('•') || lastTopLevel === null) continue;
    const database = orderedDatabases[databaseCursor];
    databaseCursor += 1;
    if (database) viewParents.set(database.index, lastTopLevel);
  }
  for (const database of orderedDatabases) {
    if (!viewParents.has(database.index) && lastTopLevel !== null) viewParents.set(database.index, lastTopLevel);
  }

  const pageModels = pages.map((page) => ({
    index: page.index,
    title: String(page.title ?? 'Untitled'),
    icon: iconOf(page.iconEmoji),
    cover: mapCover(page.coverKey, covers),
    fullWidth: Boolean(page.isFullWidth),
    parentIndex: parentOf.get(page.index) ?? null,
    blocks: [],
  }));
  const pageByIndex = new Map(pageModels.map((page) => [page.index, page]));
  for (const page of pages) {
    const model = pageByIndex.get(page.index);
    for (const block of page.blocks ?? []) {
      // Subpages stay real inline page links, exactly like Notion renders them.
      if (block.type === 'subpage') { model.blocks.push({ kind: 'page', subpageTitle: String(block.text ?? '') }); continue; }
      const converted = blockOf(block);
      if (converted) model.blocks.push(converted);
    }
  }
  for (const title of options.whiteboard) {
    const model = pageModels.find((page) => page.title === title);
    if (model) model.blocks.push({ kind: 'whiteboard', content: '', data: { elements: [], width: 720, height: 360 } });
  }

  const databaseModels = orderedDatabases.map((database) => {
    const rawRows = Array.isArray(database.rows) ? database.rows.map((row) => [...row]) : [];
    const headers = Array.isArray(database.colHeaders) ? database.colHeaders : [];
    const width = rawRows.reduce((max, row) => Math.max(max, row.length), 0);
    // Drop a constant leading cell (a hover-action label captured by the crawl).
    if (width > 1 && rawRows.length > 0 && rawRows.every((row) => String(row[0] ?? '') === String(rawRows[0][0] ?? '')) && String(rawRows[0][0] ?? '') !== '') {
      for (const row of rawRows) row.shift();
    }
    const columns = [];
    const used = new Set();
    for (let index = 0; index < Math.max(width, rawRows[0]?.length ?? 0, headers.length); index += 1) {
      if (index >= (rawRows[0]?.length ?? 0) && index >= headers.length) break;
      const values = rawRows.map((row) => row[index]).filter((value) => value !== undefined && value !== null && String(value).trim() !== '');
      const header = String(headers[index] ?? '').trim();
      const name = header || inferColumnName(index, values, used);
      let base = name; let suffix = 2;
      while (used.has(base)) { base = `${name} ${suffix}`; suffix += 1; }
      used.add(base);
      columns.push({ id: index === 0 ? 'title' : `prop-${index + 1}`, name: base, type: index === 0 ? 'text' : inferColumnType(values), ...(inferColumnType(values) === 'status' || inferColumnType(values) === 'select' ? { options: [...new Set(values.map(String))].slice(0, 20) } : {}) });
    }
    if (columns.length === 0) columns.push({ id: 'title', name: 'Name', type: 'text' });

    const viewType = ['table', 'board', 'gallery', 'list', 'calendar'].includes(database.activeViewType) ? database.activeViewType : 'table';
    const rowModels = rawRows.map((row) => {
      const cells = {};
      columns.forEach((column, columnIndex) => {
        if (columnIndex === 0) { cells[column.id] = String(row[columnIndex] ?? 'Untitled'); return; }
        const raw = row[columnIndex] ?? '';
        if (column.type === 'number') {
          const parsed = Number(String(raw).replace(/[$,\s]/g, ''));
          cells[column.id] = Number.isFinite(parsed) && String(raw).trim() !== '' ? parsed : '';
          return;
        }
        cells[column.id] = raw;
      });
      return { cells, icon: '📄' };
    });

    const viewConfig = {};
    if (viewType === 'board') {
      const headers = (database.boardGroups ?? []).map((group) => String(group.header ?? '')).filter((header) => header && header !== 'New page');
      const options = [...new Set(headers)];
      const statusOptions = options.length >= 2 ? options : ['Not started', 'In progress', 'Done'];
      columns.push({ id: 'status', name: 'Status', type: 'status', options: statusOptions });
      rowModels.forEach((row, index) => {
        const groupIndex = (database.boardGroups ?? []).findIndex((group) => group.cards?.some((card) => JSON.stringify(card) === JSON.stringify(rawRows[index])));
        const header = groupIndex >= 0 ? String(database.boardGroups[groupIndex].header ?? '') : '';
        row.cells.status = options.includes(header) ? header : statusOptions[index % statusOptions.length];
      });
      viewConfig.groupBy = 'status';
    }
    return {
      index: database.index,
      name: String(database.title ?? 'Untitled database'),
      icon: '📊',
      pageIndex: viewParents.get(database.index) ?? null,
      viewType,
      viewConfig,
      columns,
      rows: rowModels,
    };
  });

  return {
    pages: pageModels,
    databases: databaseModels,
    marker: { seededAt: new Date().toISOString(), source: 'sanitized-notion-export', pages: pageModels.length, databases: databaseModels.length, rows: databaseModels.reduce((total, database) => total + database.rows.length, 0) },
  };
}

function inferColumnName(index, values, used) {
  if (index === 0) return 'Name';
  const text = values.map(String);
  if (text.length && text.every((value) => /^https?:\/\//i.test(value))) return 'URL';
  if (text.length && text.every((value) => /^[-+]?\$?[\d,.]+$/.test(value) && /\d/.test(value))) return 'Number';
  if (text.length && text.every((value) => !Number.isNaN(Date.parse(value)) && /\d{4}|\d{1,2}[:/]\d/.test(value))) return 'Date';
  if (new Set(text).size <= 10) return used.has('Select') ? 'Category' : 'Select';
  return `Text ${index + 1}`;
}

function inferColumnType(values) {
  const text = values.map(String);
  if (text.length === 0) return 'text';
  if (text.every((value) => /^https?:\/\//i.test(value))) return 'url';
  if (text.every((value) => /^[-+]?\$?[\d,.]+$/.test(value) && /\d/.test(value))) return 'number';
  if (text.every((value) => !Number.isNaN(Date.parse(value)) && /\d{4}|\d{1,2}[:/]\d/.test(value))) return 'date';
  if (new Set(text).size <= 10 && text.every((value) => value.length <= 40)) return 'select';
  return 'text';
}

function orderPages(pages) {
  const byIndex = new Map(pages.map((page) => [page.index, page]));
  const ordered = [];
  const visit = (page) => {
    ordered.push(page);
    for (const child of pages) if (child.parentIndex === page.index) visit(child);
  };
  for (const page of pages) if (page.parentIndex === null || !byIndex.has(page.parentIndex)) visit(page);
  for (const page of pages) if (!ordered.includes(page)) visit(page);
  return ordered;
}

async function launchApp(target) {
  const app = await electron.launch({
    args: ['.'],
    cwd: REPO_ROOT,
    env: { ...process.env, AL_DAFTER_DATA_DIR: target, ELECTRON_RUN_AS_NODE: undefined },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('.app-shell');
  return { app, page };
}

/**
 * A brand-new vault seeds AL-Dafter's reference workspace. The review vault
 * must be a clean slate, so open once, wipe every workspace table (keeping the
 * seed marker so it cannot come back), then seed for real on the next launch.
 */
async function prepareCleanTarget(target) {
  const first = await launchApp(target);
  await first.app.close();
  const db = new DatabaseSync(join(target, 'al-dafter-notion.sqlite'));
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    for (const table of ['database_rows', 'databases', 'blocks', 'comments', 'assets', 'sync_docs', 'pages']) {
      db.exec(`DELETE FROM ${table}`);
    }
    db.exec('VACUUM');
  } finally {
    db.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { usage(); return; }
  if (!args.source || !args.target) { usage(); process.exitCode = 1; return; }
  if (!existsSync(args.source)) throw new Error(`Source export not found: ${args.source}`);
  if (!existsSync(join(REPO_ROOT, 'out', 'main', 'index.js'))) throw new Error('Build the app first: npm run build');

  const exportData = JSON.parse(readFileSync(args.source, 'utf8'));
  const model = buildModel(exportData, args);
  const target = assertSafeTarget(args.target);
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, '.al-dafter-review'), JSON.stringify(model.marker, null, 2));
  await prepareCleanTarget(target);

  const { app, page } = await launchApp(target);
  try {
    const seeded = await page.evaluate(async (payload) => {
      const created = new Map();
      const byTitle = new Map();
      const ordered = payload.pages;
      for (const item of ordered) {
        const parentId = item.parentIndex !== null ? created.get(item.parentIndex) ?? null : null;
        const detail = await window.alDafter.pages.create({ title: item.title, icon: item.icon || undefined, parentId, cover: item.cover, coverPosition: 'center 50%' });
        if (item.fullWidth) await window.alDafter.pages.update(detail.page.id, { fullWidth: true });
        created.set(item.index, detail.page.id);
        if (!byTitle.has(item.title)) byTitle.set(item.title, detail.page.id);
      }
      for (const item of ordered) {
        const pageId = created.get(item.index);
        const blocks = item.blocks
          .map((block) => block.kind === 'page'
            ? { kind: 'page', content: '', data: { pageId: byTitle.get(block.subpageTitle) ?? '' } }
            : block)
          .filter((block) => block.kind !== 'page' || block.data.pageId);
        if (blocks.length) await window.alDafter.blocks.insert(pageId, blocks);
      }
      let databases = 0;
      let rows = 0;
      for (const database of payload.databases) {
        const pageId = database.pageIndex !== null ? created.get(database.pageIndex) ?? null : null;
        const record = await window.alDafter.databases.create({
          name: database.name,
          icon: database.icon,
          pageId,
          viewType: database.viewType,
          viewConfig: database.viewConfig,
          columns: database.columns,
        });
        databases += 1;
        for (const row of database.rows) {
          await window.alDafter.databaseRows.add(record.id, row.cells, { icon: row.icon });
          rows += 1;
        }
      }
      return { pages: created.size, databases, rows };
    }, { pages: orderPages(model.pages), databases: model.databases });

    console.log(`Seeded ${seeded.pages} pages, ${seeded.databases} databases and ${seeded.rows} database rows into ${target}`);

    if (args.shots) {
      const shotsDir = resolve(args.shots);
      rmSync(shotsDir, { recursive: true, force: true });
      mkdirSync(shotsDir, { recursive: true });
      await page.reload();
      await page.waitForSelector('.app-shell');
      const titles = [...new Set(orderPages(model.pages).map((item) => item.title))];
      let shotIndex = 0;
      for (const title of titles) {
        const row = page.locator('.page-tree-row').filter({ hasText: title }).first();
        if (await row.count() === 0) continue;
        await row.click();
        await page.locator('.bn-editor').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        shotIndex += 1;
        const prefix = String(shotIndex).padStart(2, '0');
        await page.screenshot({ path: join(shotsDir, `${prefix}-${slug(title)}.png`) });
        const embedded = page.locator('.database-view').first();
        if (await embedded.count()) {
          await embedded.scrollIntoViewIfNeeded();
          await page.waitForTimeout(250);
          await page.screenshot({ path: join(shotsDir, `${prefix}-db-${slug(title)}.png`) });
        }
      }
      console.log(`Captured ${shotIndex} page screenshots into ${shotsDir}`);
    }

    if (args.keepOpen) {
      console.log('App left running for manual review; close the window to finish.');
      await new Promise((finish) => app.on('close', finish));
    }
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
