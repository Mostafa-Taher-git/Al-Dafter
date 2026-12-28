import { api as defaultApi } from './api';
import { uploadAsset } from './assets';
import { htmlToPageBlocks } from './page-format';
import { readZipEntries, type ZipEntry } from './zip-import';
import {
  parseRichMarkdownToBlocks,
  parsedPasteBlocksToNewBlocks,
  parseYamlFrontmatter,
  type PastePageRef,
  type ResolvedAttachment,
} from './components/editor/markdown-paste';
import { ALLOWED_ASSET_MIME, ASSET_CHUNK_BYTES, MAX_ATTACHMENT_SIZE, OPEN_IN_APP_ALLOWLIST } from '../shared/asset-limits.js';
import type { ALDafterApi } from '../shared/api.js';
import type { DatabaseColumn, NewBlockInput } from '../shared/types.js';
import { stripExportUuid } from '../shared/workspace-import-shared.js';
export { stripExportUuid };

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  rtf: 'application/rtf',
  psd: 'image/vnd.adobe.photoshop',
  psb: 'image/vnd.adobe.photoshop',
  ai: 'application/illustrator',
  eps: 'application/postscript',
  indd: 'application/x-indesign',
  xd: 'application/octet-stream',
};

const SKIP_PATH_SEGMENTS = new Set(['__MACOSX', '.obsidian', '.git', '.trash', '.svn', 'node_modules']);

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

export interface WorkspaceImportResult {
  folders: number;
  pages: number;
  databases: number;
  assets: number;
  resolvedLinks: number;
  /** Non-fatal per-file problems; the import still finishes. */
  warnings: string[];
}

export interface VaultImportFileEntry {
  path: string;
  data: Uint8Array;
}

/**
 * Insert blocks sequentially in chunks the vault accepts, preserving order.
 * `blocks.insert` appends in order, so no afterId bookkeeping is needed.
 */
export async function insertBlocksChunked(
  pageId: string,
  blocks: NewBlockInput[],
  chunkSize = BLOCK_INSERT_CHUNK,
  targetApi: ALDafterApi = defaultApi,
): Promise<number> {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0;
  const size = Math.max(1, Math.min(BLOCK_INSERT_CHUNK, Math.floor(chunkSize) || BLOCK_INSERT_CHUNK));
  let inserted = 0;
  for (let offset = 0; offset < blocks.length; offset += size) {
    const chunk = blocks.slice(offset, offset + size);
    await targetApi.blocks.insert(pageId, chunk);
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

function normalizePathSlashes(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

function isSkippedVaultPath(rawPath: string): boolean {
  const parts = normalizePathSlashes(rawPath).split('/').filter(Boolean);
  if (parts.length === 0) return true;
  return parts.some((part) => SKIP_PATH_SEGMENTS.has(part) || part.startsWith('.'));
}

function basename(path: string): string {
  return safeDecode(normalizePathSlashes(path).split('/').filter(Boolean).pop() ?? path);
}

function dirname(path: string): string {
  const parts = normalizePathSlashes(path).split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/** Stable hierarchy key: every segment stripped of its Notion UUID suffix and extension. */
function normalizedPageKey(path: string): string {
  const parts = normalizePathSlashes(path).split('/').filter(Boolean);
  if (parts.length === 0) return '';
  return parts
    .map((part, idx) => stripExportUuid(idx === parts.length - 1 ? stripExtension(safeDecode(part)) : safeDecode(part)))
    .join('/');
}

function normalizedFolderKey(folderPath: string): string {
  const parts = normalizePathSlashes(folderPath).split('/').filter(Boolean);
  return parts.map((part) => stripExportUuid(safeDecode(part))).join('/');
}

function entryTitle(path: string): string {
  const title = stripExportUuid(stripExtension(basename(path))) || 'Untitled';
  return title.slice(0, MAX_PAGE_TITLE);
}

function decodeEntry(data: Uint8Array): string {
  return new TextDecoder('utf-8').decode(data);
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

function classifyAttachment(name: string): { kind: ResolvedAttachment['kind']; mime: string } | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (!ext || ['md', 'markdown', 'txt', 'html', 'htm', 'csv', 'tsv', 'zip'].includes(ext)) return null;
  const mime = MIME_BY_EXT[ext];
  if (!mime && !OPEN_IN_APP_ALLOWLIST.has(ext)) return null;
  const resolvedMime = mime ?? 'application/octet-stream';
  if (!ALLOWED_ASSET_MIME.has(resolvedMime) && !OPEN_IN_APP_ALLOWLIST.has(ext)) return null;
  if (resolvedMime.startsWith('image/') && resolvedMime !== 'image/vnd.adobe.photoshop') {
    return { kind: 'image', mime: resolvedMime };
  }
  if (resolvedMime.startsWith('audio/')) return { kind: 'audio', mime: resolvedMime };
  if (resolvedMime.startsWith('video/')) return { kind: 'video', mime: resolvedMime };
  return { kind: 'file', mime: resolvedMime };
}

async function uploadRawAssetViaApi(
  bytes: Uint8Array,
  name: string,
  mime: string,
  targetApi: ALDafterApi,
): Promise<string> {
  if (targetApi === defaultApi) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    // Calling uploadAsset without maxDimension preserves original binary bytes and MIME cleanly.
    const file = new File([copy], name, { type: mime });
    return uploadAsset(file);
  }
  if (bytes.byteLength > MAX_ATTACHMENT_SIZE) {
    throw new Error(`Attachments must be ${Math.round(MAX_ATTACHMENT_SIZE / (1024 * 1024))} MB or smaller.`);
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const id = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('');
  if (copy.byteLength === 0) {
    await targetApi.assets.putChunk({ id, mime, size: 0, index: 0, chunk: new Uint8Array(0) });
    return `asset:${id}`;
  }
  let index = 0;
  for (let offset = 0; offset < copy.byteLength; offset += ASSET_CHUNK_BYTES) {
    const part = copy.subarray(offset, Math.min(copy.byteLength, offset + ASSET_CHUNK_BYTES));
    await targetApi.assets.putChunk({ id, mime, size: copy.byteLength, index, chunk: part });
    index += 1;
  }
  return `asset:${id}`;
}

/**
 * Flatten a ZIP export, including Notion's `ExportPart-*.zip` entries nested in
 * an outer export ZIP. Guarded by depth and total uncompressed bytes.
 */
async function readAllEntries(file: File): Promise<VaultImportFileEntry[]> {
  const output: VaultImportFileEntry[] = [];
  let totalBytes = 0;
  const visit = async (entries: ZipEntry[], prefix: string, depth: number): Promise<void> => {
    for (const entry of entries) {
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (/\.zip$/i.test(entry.name)) {
        if (depth >= MAX_NESTED_ZIP_DEPTH) continue;
        const innerFile = new File([entry.data.slice().buffer as ArrayBuffer], basename(entry.name), { type: 'application/zip' });
        const inner = await readZipEntries(innerFile);
        const isExportPart = /^ExportPart[-_ ]?\d+\.zip$/i.test(basename(entry.name));
        await visit(inner, isExportPart ? prefix : name.replace(/\.zip$/i, ''), depth + 1);
        continue;
      }
      totalBytes += entry.data.byteLength;
      if (totalBytes > MAX_TOTAL_UNCOMPRESSED_BYTES) {
        throw new Error(`${file.name} expands beyond the 250 MB import limit.`);
      }
      output.push({ path: name, data: entry.data });
    }
  };
  await visit(await readZipEntries(file), '', 0);
  return output;
}

/**
 * Strip a single redundant outer wrapper folder when every imported file lives inside
 * the same top-level folder (common in both Obsidian ZIPs and folder uploads).
 */
function stripCommonRootFolder(entries: VaultImportFileEntry[]): VaultImportFileEntry[] {
  if (entries.length === 0) return entries;
  const split = entries.map((entry) => normalizePathSlashes(entry.path).split('/').filter(Boolean));
  if (split.some((parts) => parts.length < 2)) return entries;
  const first = split[0]![0];
  if (!first || !split.every((parts) => parts[0] === first)) return entries;
  return entries.map((entry, idx) => ({
    path: split[idx]!.slice(1).join('/'),
    data: entry.data,
  }));
}

/**
 * 2-pass Obsidian & Notion vault importer.
 *
 * Pass 1: Upload all supported binary attachments preserving original format (PNG/JPG/SVG/PDF/MP3/DOCX...),
 *         create folder parent pages for nested directories, create all note pages, and index frontmatter aliases.
 * Pass 2: Parse every Markdown/HTML note with full wikilink resolution, preserved casing, YAML frontmatter
 *         properties, callouts, highlights, footnotes, and in-place embedded attachments (zero raw `[[`/`![[`).
 */
export async function importVaultEntries(
  rawEntries: VaultImportFileEntry[],
  sourceLabel: string,
  onProgress?: (progress: ImportProgress) => void,
  targetApi: ALDafterApi = defaultApi,
): Promise<WorkspaceImportResult> {
  const cleaned = stripCommonRootFolder(
    rawEntries
      .map((entry) => ({ path: normalizePathSlashes(entry.path), data: entry.data }))
      .filter((entry) => !isSkippedVaultPath(entry.path)),
  );
  const textEntries = cleaned.filter((entry) => /\.(md|markdown|txt|html|htm)$/i.test(entry.path));
  const csvEntries = cleaned.filter((entry) => /\.(csv|tsv)$/i.test(entry.path));
  const attachmentEntries = cleaned.filter((entry) => classifyAttachment(entry.path) !== null);

  if (textEntries.length === 0 && csvEntries.length === 0) {
    throw new Error(`${sourceLabel}: no Markdown, HTML, text pages, or CSV databases found.`);
  }

  const total = textEntries.length + csvEntries.length + attachmentEntries.length;
  let current = 0;
  const tick = (label: string): void => { current += 1; onProgress?.({ current, total, label }); };
  const warnings: string[] = [];
  const warn = (label: string, error: unknown): void => {
    warnings.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  };

  // Pass 1a: Upload all attachments in their original binary format (no forced WebP loss!).
  const attachmentsByKey = new Map<string, ResolvedAttachment>();
  const uploadedAssetUrls = new Set<string>();

  for (const entry of attachmentEntries) {
    const info = classifyAttachment(entry.path);
    if (!info) continue;
    const name = basename(entry.path);
    try {
      const reference = await uploadRawAssetViaApi(entry.data, name, info.mime, targetApi);
      uploadedAssetUrls.add(reference);
      const resolved: ResolvedAttachment = {
        kind: info.kind,
        url: reference,
        name,
        mime: info.mime,
        size: entry.data.byteLength,
      };
      const registerAttachmentKey = (k: string): void => {
        const clean = safeDecode(k).replace(/^\.?\//, '').trim().toLowerCase();
        if (clean && !attachmentsByKey.has(clean)) attachmentsByKey.set(clean, resolved);
      };
      registerAttachmentKey(entry.path);
      registerAttachmentKey(name);
      // Also register Notion-UUID-stripped filename if present.
      const strippedName = stripExportUuid(name);
      if (strippedName !== name) registerAttachmentKey(strippedName);
    } catch (error) {
      warn(`Attachment ${name}`, error);
    }
    tick(`Imported attachment: ${name}`);
  }

  const resolveAttachmentForEntry = (entryDir: string) => (rawTarget: string): ResolvedAttachment | null => {
    const decoded = safeDecode(rawTarget).trim();
    if (!decoded) return null;
    const cleanedTarget = decoded.replace(/^\.?\//, '');
    const candidates = [
      entryDir ? `${entryDir}/${cleanedTarget}` : cleanedTarget,
      cleanedTarget,
      basename(cleanedTarget),
    ];
    for (const candidate of candidates) {
      const hit = attachmentsByKey.get(candidate.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };

  // Pre-decode text files and extract frontmatter title & aliases before creating pages.
  interface PreparedTextEntry {
    entry: VaultImportFileEntry;
    rawText: string;
    isHtml: boolean;
    pageKey: string;
    folderKey: string;
    title: string;
    aliases: string[];
  }

  const prepared: PreparedTextEntry[] = textEntries
    .map((entry) => {
      const rawText = decodeEntry(entry.data);
      const isHtml = /\.(html|htm)$/i.test(entry.path);
      const fm = isHtml ? null : parseYamlFrontmatter(rawText.replace(/\r\n?/g, '\n')).frontmatter;
      const title = (fm?.title || entryTitle(entry.path)).slice(0, MAX_PAGE_TITLE);
      const pageKey = normalizedPageKey(entry.path);
      const folderKey = normalizedFolderKey(dirname(entry.path));
      return {
        entry,
        rawText,
        isHtml,
        pageKey,
        folderKey,
        title,
        aliases: fm?.aliases ?? [],
      };
    })
    .sort((left, right) => left.entry.path.split('/').length - right.entry.path.split('/').length);

  // Pass 1b: Create folder parent pages for directories that do not already have a matching same-name note.
  const pageKeyToId = new Map<string, string>();
  const noteKeysLower = new Set(prepared.map((item) => item.pageKey.toLowerCase()));
  const folderDirs = new Set<string>();
  for (const item of prepared) {
    if (!item.folderKey) continue;
    const parts = item.folderKey.split('/').filter(Boolean);
    let acc = '';
    for (const segment of parts) {
      acc = acc ? `${acc}/${segment}` : segment;
      folderDirs.add(acc);
    }
  }
  const orderedFolders = Array.from(folderDirs).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  let folderCount = 0;

  for (const folderKey of orderedFolders) {
    if (noteKeysLower.has(folderKey.toLowerCase())) continue;
    const parentKey = folderKey.includes('/') ? folderKey.slice(0, folderKey.lastIndexOf('/')) : '';
    const parentId = parentKey ? (pageKeyToId.get(parentKey.toLowerCase()) ?? null) : null;
    const folderTitle = (folderKey.split('/').pop() || 'Folder').slice(0, MAX_PAGE_TITLE);
    try {
      const created = await targetApi.pages.create({ title: folderTitle, icon: '📁', parentId });
      pageKeyToId.set(folderKey.toLowerCase(), created.page.id);
      folderCount += 1;
    } catch (error) {
      warn(`Folder ${folderTitle}`, error);
    }
  }

  // Pass 1c: Create every note page under its parent folder (or same-name Notion parent note) and build PastePageRef[].
  const pageRefs: PastePageRef[] = [];
  const entryPageIds = new Map<string, string>();
  let createdPagesCount = 0;

  for (const item of prepared) {
    const parentId = item.folderKey ? (pageKeyToId.get(item.folderKey.toLowerCase()) ?? null) : null;
    const icon = item.isHtml ? '🌐' : '📄';
    try {
      const created = await targetApi.pages.create({ title: item.title, icon, parentId });
      entryPageIds.set(item.entry.path, created.page.id);
      if (!pageKeyToId.has(item.pageKey.toLowerCase())) {
        pageKeyToId.set(item.pageKey.toLowerCase(), created.page.id);
      }
      pageRefs.push({
        id: created.page.id,
        title: item.title,
        icon,
        path: item.pageKey,
        aliases: [
          ...item.aliases,
          stripExtension(basename(item.entry.path)),
          entryTitle(item.entry.path),
        ],
      });
      createdPagesCount += 1;
    } catch (error) {
      warn(`Page ${basename(item.entry.path)}`, error);
    }
  }

  // Pass 2: Parse note bodies with full wikilink, alias, and in-place attachment resolution.
  let resolvedLinks = 0;
  const htmlMediaSorted = Array.from(attachmentsByKey.entries()).sort((a, b) => b[0].length - a[0].length);

  for (const item of prepared) {
    const pageId = entryPageIds.get(item.entry.path);
    if (!pageId) { tick(`Skipped page: ${item.title}`); continue; }
    try {
      let blocks: NewBlockInput[];
      if (item.isHtml) {
        let html = item.rawText;
        for (const [key, attachment] of htmlMediaSorted) {
          const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          html = html.replace(new RegExp(`(?:\\./)?${escaped}`, 'gi'), attachment.url);
        }
        blocks = htmlToPageBlocks(html).blocks;
      } else {
        const parsed = parseRichMarkdownToBlocks(item.rawText, pageRefs, {
          resolveAttachment: resolveAttachmentForEntry(dirname(item.entry.path)),
          includeFrontmatterSummary: true,
          onResolvedLink: () => { resolvedLinks += 1; },
        });
        // Avoid duplicating a top H1 that matches the page title verbatim (may follow a frontmatter metadata callout).
        const h1Idx = parsed.blocks[0]?.type === 'callout' && parsed.blocks[0]?.props?.icon === '🏷️' ? 1 : 0;
        const candidateH1 = parsed.blocks[h1Idx];
        if (
          candidateH1?.type === 'heading'
          && candidateH1.props?.level === 1
          && Array.isArray(candidateH1.content)
        ) {
          const h1Plain = (candidateH1.content as Array<{ text?: string }>)
            .map((node) => typeof node.text === 'string' ? node.text : '')
            .join('')
            .trim();
          if (h1Plain && h1Plain.toLowerCase() === item.title.toLowerCase()) {
            parsed.blocks.splice(h1Idx, 1);
          }
        }
        blocks = parsedPasteBlocksToNewBlocks(parsed.blocks);
      }
      await insertBlocksChunked(pageId, blocks, BLOCK_INSERT_CHUNK, targetApi);
    } catch (error) {
      warn(`Page ${item.title}`, error);
    }
    tick(`Imported page: ${item.title}`);
  }

  // Pass 2b: Import CSV / TSV files as native Table Databases.
  let createdDatabases = 0;
  for (const entry of csvEntries) {
    const label = basename(entry.path);
    try {
      const delimiter = /\.tsv$/i.test(entry.path) ? '\t' : ',';
      const rows = parseDelimited(decodeEntry(entry.data), delimiter);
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
      await targetApi.databases.create({
        name: stripExportUuid(label.replace(/\.(csv|tsv)$/i, '')).slice(0, MAX_PAGE_TITLE) || 'Imported database',
        description: `Imported from ${sourceLabel}`,
        icon: '📊',
        pageId: null,
        viewType: 'table',
        columns,
        rows: importedRows,
      });
      createdDatabases += 1;
    } catch (error) {
      warn(`Database ${label}`, error);
    }
    tick(`Imported database: ${label}`);
  }

  return {
    folders: folderCount,
    pages: createdPagesCount,
    databases: createdDatabases,
    assets: uploadedAssetUrls.size,
    resolvedLinks,
    warnings,
  };
}

/** Import an Obsidian or Notion Markdown/HTML/CSV ZIP export with hierarchy, media and links. */
export async function importWorkspaceZip(
  file: File,
  onProgress?: (progress: ImportProgress) => void,
  targetApi: ALDafterApi = defaultApi,
): Promise<WorkspaceImportResult> {
  if (file.size > 200 * 1024 * 1024) throw new Error(`${file.name} is larger than the 200 MB import limit.`);
  const entries = await readAllEntries(file);
  return importVaultEntries(entries, file.name, onProgress, targetApi);
}

/** Import a picked Obsidian vault or local Markdown folder directly. */
export async function importVaultFolder(
  files: VaultImportFileEntry[],
  folderName: string,
  onProgress?: (progress: ImportProgress) => void,
  targetApi: ALDafterApi = defaultApi,
): Promise<WorkspaceImportResult> {
  return importVaultEntries(files, folderName, onProgress, targetApi);
}
