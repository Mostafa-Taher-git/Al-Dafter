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

export interface ImportProgress {
  current: number;
  total: number;
  label: string;
}

export interface NotionImportResult {
  pages: number;
  databases: number;
  assets: number;
}

function basename(path: string): string {
  return decodeURIComponent(path.split('/').filter(Boolean).pop() ?? path);
}

function parentPath(path: string): string {
  const parts = path.split('/').filter(Boolean);
  parts.pop();
  return parts.map((part) => stripNotionUuid(part)).join('/');
}

function decodeEntry(entry: ZipEntry): string {
  return new TextDecoder('utf-8').decode(entry.data);
}

function databaseColumns(headers: string[], rows: string[][]): DatabaseColumn[] {
  return headers.map((header, index) => {
    const name = header.trim() || `Column ${index + 1}`;
    const values = rows.map((row) => (row[index] ?? '').trim()).filter(Boolean);
    const type: DatabaseColumn['type'] = values.length > 0 && values.every((value) => /^(true|false)$/i.test(value))
      ? 'checkbox'
      : values.length > 0 && values.every((value) => /^-?\d+(?:\.\d+)?$/.test(value)) ? 'number' : 'text';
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

/** Import a Notion Markdown/HTML/CSV ZIP export with hierarchy, media and links. */
export async function importNotionZip(file: File, onProgress?: (progress: ImportProgress) => void): Promise<NotionImportResult> {
  if (file.size > 200 * 1024 * 1024) throw new Error(`${file.name} is larger than the 200 MB import limit.`);
  const entries = (await readZipEntries(file)).filter((entry) => !entry.name.includes('__MACOSX') && !basename(entry.name).startsWith('.'));
  const textEntries = entries.filter((entry) => /\.(md|markdown|txt|html|htm)$/i.test(entry.name));
  const csvEntries = entries.filter((entry) => /\.(csv|tsv)$/i.test(entry.name));
  const mediaEntries = entries.filter((entry) => IMAGE_EXTENSIONS.test(entry.name));
  if (textEntries.length === 0 && csvEntries.length === 0) throw new Error(`${file.name}: no Notion pages or CSV databases found.`);
  const total = textEntries.length + csvEntries.length + mediaEntries.length;
  let current = 0;
  const tick = (label: string): void => { current += 1; onProgress?.({ current, total, label }); };

  const media = new Map<string, string>();
  for (const entry of mediaEntries) {
    const name = basename(entry.name);
    const extension = name.split('.').pop()?.toLowerCase() ?? 'png';
    const mime = MIME[extension] ?? 'image/png';
    try {
      const source = new File([entry.data.slice().buffer as ArrayBuffer], name, { type: mime });
      media.set(name, await uploadAsset(source, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 }));
      media.set(decodeURIComponent(entry.name), media.get(name)!);
    } catch {
      // A broken media file must not abort the whole workspace import.
    }
    tick(`Imported media: ${name}`);
  }

  const pageIds = new Map<string, string>();
  const ordered = [...textEntries].sort((left, right) => left.name.split('/').length - right.name.split('/').length);
  for (const entry of ordered) {
    const title = stripNotionUuid(basename(entry.name)) || 'Untitled';
    const parentTitle = parentPath(entry.name).split('/').pop() ?? '';
    const parentId = parentTitle ? pageIds.get(parentTitle) ?? null : null;
    const created = await api.pages.create({ title, icon: /[\u0600-\u06FF]/.test(title) ? '📄' : '📄', parentId });
    pageIds.set(title, created.page.id);
    pageIds.set(basename(entry.name).replace(/\.[^.]+$/, ''), created.page.id);
  }

  const resolveMedia = (text: string): string => {
    let result = text;
    for (const [name, reference] of media) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`(?:\\./)?${escaped}`, 'g'), reference);
    }
    return result;
  };
  const resolveLinks = (text: string): string => {
    let result = text;
    for (const [title, id] of pageIds) {
      const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\[\\[${escaped}\\]\\]`, 'g'), `[${title}](#page=${encodeURIComponent(id)})`);
      result = result.replace(new RegExp(`\\]\\(\\.?\\/?${escaped}\\.(?:md|markdown|html)\\)`, 'gi'), `](#page=${encodeURIComponent(id)})`);
    }
    return result;
  };

  for (const entry of ordered) {
    const title = stripNotionUuid(basename(entry.name)) || 'Untitled';
    const pageId = pageIds.get(title);
    if (!pageId) continue;
    const raw = resolveLinks(resolveMedia(decodeEntry(entry)));
    const isHtml = /\.(html|htm)$/i.test(entry.name);
    const blocks: NewBlockInput[] = isHtml ? htmlToPageBlocks(raw).blocks : markdownToBlocks(raw);
    if (media.size > 0) {
      for (const [name, reference] of media) {
        if (name.startsWith('.') || !raw.includes(reference)) continue;
        blocks.push({ kind: 'image', data: { url: reference, caption: name } });
      }
    }
    if (blocks.length > 0) await api.blocks.insert(pageId, blocks.slice(0, 5000));
    tick(`Imported page: ${title}`);
  }

  for (const entry of csvEntries) {
    const delimiter = /\.tsv$/i.test(entry.name) ? '\t' : ',';
    const rows = parseDelimited(decodeEntry(entry), delimiter);
    const headers = rows.shift() ?? [];
    if (headers.length === 0) { tick(`Skipped: ${basename(entry.name)}`); continue; }
    const columns = databaseColumns(headers, rows);
    const importedRows = rows.map((row) => {
      const cells: Record<string, string | number | boolean | null> = {};
      columns.forEach((column, index) => {
        const value = (row[index] ?? '').trim();
        cells[column.id] = column.type === 'checkbox' ? /^true$/i.test(value)
          : column.type === 'number' ? (value ? Number(value) : null) : value;
      });
      return cells;
    });
    await api.databases.create({
      name: stripNotionUuid(basename(entry.name)), description: `Imported from ${file.name}`, icon: '📊',
      pageId: null, viewType: 'table', columns, rows: importedRows,
    });
    tick(`Imported database: ${basename(entry.name)}`);
  }

  return { pages: textEntries.length, databases: csvEntries.length, assets: media.size };
}
