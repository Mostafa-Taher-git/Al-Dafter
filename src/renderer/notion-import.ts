import { api } from './api';
import { uploadAsset } from './assets';
import { htmlToPageBlocks, markdownToBlocks } from './page-format';
import { readZipEntries, type ZipEntry } from './zip-import';
import type { DatabaseColumn, NewBlockInput } from '../shared/types.js';
import { stripNotionUuid } from '../shared/notion-import-shared.js';
export { stripNotionUuid };

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif',
};

/** The vault rejects blocks.insert batches above 200; stay comfortably below it. */
export const BLOCK_INSERT_CHUNK = 150;
const MAX_NESTED_ZIP_DEPTH = 2;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;
const MAX_PAGE_TITLE = 500;

export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

export interface NotionImportResult {
  pages: number;
  databases: number;
  assets: number;
  /** Non-fatal per-file problems; the import still finishes. */
  warnings: string[];
}

/**
 * Insert blocks sequentially in chunks the vault accepts, preserving order.
 * `blocks.insert` appends in order, so no afterId bookkeeping is needed.
 */
export async function insertBlocksChunked(pageId: string, blocks: NewBlockInput[], chunkSize = BLOCK_INSERT_CHUNK): Promise<number> {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0;
  const size = Math.max(1, Math.min(BLOCK_INSERT_CHUNK, Math.floor(chunkSize) || BLOCK_INSERT_CHUNK));
  let inserted = 0;
  for (let offset = 0; offset < blocks.length; offset += size) {
    const chunk = blocks.slice(offset, offset + size);
    await api.blocks.insert(pageId, chunk);
    inserted += chunk.length;
  }
  return inserted;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // Malformed % sequences in a real export filename must never abort the import.
    return value;
  }
}

function basename(path: string): string {
  return safeDecode(path.split('/').filter(Boolean).pop() ?? path);
}

function dirname(path: string): string {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

/** Stable hierarchy key: every segment stripped of its Notion UUID suffix. */
function normalizedPath(path: string): string {
  return path.split('/').filter(Boolean).map((part) => stripNotionUuid(part)).join('/');
}

function parentPath(path: string): string {
  return normalizedPath(dirname(path));
}

function entryTitle(path: string): string {
  const title = stripNotionUuid(basename(path)) || 'Untitled';
  return title.slice(0, MAX_PAGE_TITLE);
}

function decodeEntry(entry: ZipEntry): string {
  return new TextDecoder('utf-8').decode(entry.data);
}

/** Parse a localized number: currency symbols, thousands separators and (1,234). */
export function parseNumericCell(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const negative = /^\(.*\)$/.test(trimmed) || /^-/.test(trimmed);
  const stripped = trimmed
    .replace(/[()]/g, '')
    .replace(/[^\d.,\-]/g, '')
    .replace(/,/g, '');
  if (!/\d/.test(stripped)) return null;
  const parsed = Number(stripped);
  if (!Number.isFinite(parsed)) return null;
  return negative && parsed > 0 ? -parsed : parsed;
}

function databaseColumns(headers: string[], rows: string[][]): DatabaseColumn[] {
  return headers.map((header, index) => {
    const name = header.trim() || `Column ${index + 1}`;
    const values = rows.map((row) => (row[index] ?? '').trim()).filter(Boolean);
    const type: DatabaseColumn['type'] = values.length > 0 && values.every((value) => /^(true|false)$/i.test(value))
      ? 'checkbox'
      : values.length > 0 && values.every((value) => parseNumericCell(value) !== null) ? 'number' : 'text';
    return { id: index === 0 ? 'title' : `column-${index + 1}`, name, type };
  });
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] ?? '';
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') { cell += '"'; index += 1; }
      else if (character === '"') quoted = false;
      else cell += character;
      continue;
    }
    if (character === '"' && cell.length === 0) quoted = true;
    else if (character === delimiter) { row.push(cell); cell = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += character;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((items) => items.some((item) => item.trim()));
}

/**
 * Flatten the export, including Notion's `ExportPart-*.zip` entries nested in
 * an outer export ZIP. Guarded by depth and total uncompressed bytes.
 */
async function readAllEntries(file: File): Promise<ZipEntry[]> {
  const output: ZipEntry[] = [];
  let totalBytes = 0;
  const visit = async (entries: ZipEntry[], prefix: string, depth: number): Promise<void> => {
    for (const entry of entries) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (/\.zip$/i.test(entry.name)) {
        if (depth >= MAX_NESTED_ZIP_DEPTH) continue;
        const innerFile = new File([entry.data.slice().buffer as ArrayBuffer], basename(entry.name), { type: 'application/zip' });
        const inner = await readZipEntries(innerFile);
        await visit(inner, name.replace(/\.zip$/i, ''), depth + 1);
        continue;
      }
      totalBytes += entry.data.byteLength;
      if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error(`${file.name} expands beyond the 250 MB import limit.`);
      }
      output.push({ name, data: entry.data });
    }
  };
  await visit(await readZipEntries(file), '', 0);
  return output;
}

/** Import a Notion Markdown/HTML/CSV ZIP export with hierarchy, media and links. */
export async function importNotionZip(file: File, onProgress?: (progress: ImportProgress) => void): Promise<NotionImportResult> {
  if (file.size > 200 * 1024 * 1024) throw new Error(`${file.name} is larger than the 200 MB import limit.`);
  const entries = (await readAllEntries(file)).filter((entry) => !entry.name.includes('__MACOSX') && !basename(entry.name).startsWith('.'));
  const textEntries = entries.filter((entry) => /\.(md|markdown|txt|html|htm)$/i.test(entry.name));
  const csvEntries = entries.filter((entry) => /\.(csv|tsv)$/i.test(entry.name));
  const mediaEntries = entries.filter((entry) => IMAGE_EXTENSIONS.test(entry.name));
  if (textEntries.length === 0 && csvEntries.length === 0) throw new Error(`${file.name}: no Notion pages or CSV databases found.`);
  const total = textEntries.length + csvEntries.length + mediaEntries.length;
  let current = 0;
  const tick = (label: string): void => { current += 1; onProgress?.({ current, total, label }); };
  const warnings: string[] = [];
  const warn = (label: string, error: unknown): void => {
    warnings.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  };

  const media = new Map<string, string>();
  for (const entry of mediaEntries) {
    const name = basename(entry.name);
    const extension = name.split('.').pop()?.toLowerCase() ?? 'png';
    const mime = MIME[extension] ?? 'image/png';
    try {
      const source = new File([entry.data.slice().buffer as ArrayBuffer], name, { type: mime });
      const reference = await uploadAsset(source, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 });
      media.set(name, reference);
      media.set(safeDecode(entry.name), reference);
    } catch (error) {
      // A broken media file must not abort the whole workspace import.
      warn(`Media ${name}`, error);
    }
    tick(`Imported media: ${name}`);
  }

  const pageIds = new Map<string, string>();
  const titleIds = new Map<string, string>();
  const registerPage = (path: string, id: string): void => {
    const key = normalizedPath(path);
    pageIds.set(key, id);
    const title = entryTitle(path).toLowerCase();
    if (title && !titleIds.has(title)) titleIds.set(title, id);
    const stem = basename(path).replace(/\.[^.]+$/, '').toLowerCase();
    if (stem && !titleIds.has(stem)) titleIds.set(stem, id);
  };
  const resolvePagePath = (path: string): string | null => pageIds.get(normalizedPath(path)) ?? titleIds.get(entryTitle(path).toLowerCase()) ?? null;

  const ordered = [...textEntries].sort((left, right) => left.name.split('/').length - right.name.split('/').length);
  for (const entry of ordered) {
    const title = entryTitle(entry.name);
    const parentId = parentPath(entry.name) ? resolvePagePath(parentPath(entry.name)) : null;
    try {
      const created = await api.pages.create({ title, icon: '📄', parentId });
      registerPage(entry.name, created.page.id);
    } catch (error) {
      warn(`Page ${basename(entry.name)}`, error);
    }
  }

  const mediaEntriesSorted = [...media.entries()].sort((left, right) => right[0].length - left[0].length);
  const resolveMedia = (text: string): string => {
    let result = text;
    for (const [name, reference] of mediaEntriesSorted) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`(?:\\./)?${escaped}`, 'g'), reference);
    }
    return result;
  };
  const linkEntries = [...titleIds.entries()].sort((left, right) => right[0].length - left[0].length);
  const resolveLinks = (text: string): string => {
    let result = text;
    for (const [title, id] of linkEntries) {
      const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\[\\[${escaped}\\]\\]`, 'gi'), `[${title}](#page=${encodeURIComponent(id)})`);
      result = result.replace(new RegExp(`\\]\\(\\.?\\/?${escaped}\\.(?:md|markdown|html)\\)`, 'gi'), `](#page=${encodeURIComponent(id)})`);
    }
    return result;
  };

  for (const entry of ordered) {
    const title = entryTitle(entry.name);
    const pageId = resolvePagePath(entry.name);
    if (!pageId) { tick(`Skipped page: ${title}`); continue; }
    try {
      const raw = resolveLinks(resolveMedia(decodeEntry(entry)));
      const isHtml = /\.(html|htm)$/i.test(entry.name);
      const blocks: NewBlockInput[] = isHtml ? htmlToPageBlocks(raw).blocks : markdownToBlocks(raw);
      // Never append a second image block for an asset the page already shows.
      const seenImages = new Set<string>();
      for (const block of blocks) {
        if (block.kind !== 'image') continue;
        const url = typeof block.data?.url === 'string' ? block.data.url : '';
        if (url) seenImages.add(url);
      }
      for (const [name, reference] of mediaEntriesSorted) {
        if (seenImages.has(reference) || !raw.includes(reference)) continue;
        blocks.push({ kind: 'image', data: { url: reference, caption: name } });
        seenImages.add(reference);
      }
      await insertBlocksChunked(pageId, blocks);
    } catch (error) {
      warn(`Page ${title}`, error);
    }
    tick(`Imported page: ${title}`);
  }

  for (const entry of csvEntries) {
    const label = basename(entry.name);
    try {
      const delimiter = /\.tsv$/i.test(entry.name) ? '\t' : ',';
      const rows = parseDelimited(decodeEntry(entry), delimiter);
      const headers = rows.shift() ?? [];
      if (headers.length === 0) { tick(`Skipped: ${label}`); continue; }
      const columns = databaseColumns(headers, rows);
      const importedRows = rows.map((row) => {
        const cells: Record<string, string | number | boolean | null> = {};
        columns.forEach((column, index) => {
          const value = (row[index] ?? '').trim();
          cells[column.id] = column.type === 'checkbox' ? /^true$/i.test(value)
            : column.type === 'number' ? parseNumericCell(value) : value;
        });
        return cells;
      });
      await api.databases.create({
        name: stripNotionUuid(label.replace(/\.(csv|tsv)$/i, '')).slice(0, MAX_PAGE_TITLE) || 'Imported database',
        description: `Imported from ${file.name}`,
        icon: '📊',
        pageId: null,
        viewType: 'table',
        columns,
        rows: importedRows,
      });
    } catch (error) {
      warn(`Database ${label}`, error);
    }
    tick(`Imported database: ${label}`);
  }

  return { pages: textEntries.length, databases: csvEntries.length, assets: new Set(media.values()).size, warnings };
}
