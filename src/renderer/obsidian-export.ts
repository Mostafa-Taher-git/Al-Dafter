import { strToU8, zipSync, type Zippable } from 'fflate';
import type { ALDafterApi } from '../shared/api.js';
import type { BlockRecord, PageRecord } from '../shared/types.js';
import { api as defaultApi } from './api';
import { pageToMarkdown } from './page-format';

export interface MarkdownVaultExportResult {
  bytes: Uint8Array;
  blob: Blob;
  filename: string;
  pages: number;
  databases: number;
  assets: number;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

function sanitizeSegment(raw: string, fallback = 'Untitled'): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return (cleaned || fallback).slice(0, 120);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Export the entire workspace as an Obsidian-compatible Markdown vault `.zip`
 * containing nested folders, YAML frontmatter, `[[wikilinks]]`, bundled binary
 * attachments (`attachments/`), and CSV exports of databases.
 */
export async function exportVaultAsMarkdownZip(
  options: { onProgress?: (label: string) => void; targetApi?: ALDafterApi } = {},
): Promise<MarkdownVaultExportResult> {
  const client = options.targetApi ?? defaultApi;
  options.onProgress?.('Reading workspace pages…');
  const snapshot = await client.p2p.snapshot();
  const activePages = snapshot.pages.filter((page) => page.trashedAt === null && !page.hiddenInTree);
  const pageById = new Map<string, PageRecord>(activePages.map((page) => [page.id, page]));
  const pageTitles = new Map<string, string>(activePages.map((page) => [page.id, page.title || 'Untitled']));

  const blocksByPage = new Map<string, BlockRecord[]>();
  for (const block of snapshot.blocks) {
    let list = blocksByPage.get(block.pageId);
    if (!list) { list = []; blocksByPage.set(block.pageId, list); }
    list.push(block);
  }
  for (const list of blocksByPage.values()) list.sort((a, b) => a.position - b.position);

  const childrenByParent = new Map<string | null, PageRecord[]>();
  for (const page of activePages) {
    const parentKey = page.parentId && pageById.has(page.parentId) ? page.parentId : null;
    let list = childrenByParent.get(parentKey);
    if (!list) { list = []; childrenByParent.set(parentKey, list); }
    list.push(page);
  }

  // Collect referenced assets on demand so every embedded image/PDF/audio is bundled cleanly.
  const referencedAssets = new Map<string, string>(); // assetId -> zip path `attachments/<name>`
  const usedAttachmentNames = new Set<string>();
  const reserveAttachmentPath = (assetId: string, preferredName?: string): string => {
    const existing = referencedAssets.get(assetId);
    if (existing) return existing;
    const baseName = sanitizeSegment(preferredName || `${assetId.slice(0, 12)}.bin`, `${assetId.slice(0, 12)}.bin`);
    let candidate = baseName;
    let counter = 2;
    while (usedAttachmentNames.has(candidate.toLowerCase())) {
      const dot = baseName.lastIndexOf('.');
      candidate = dot > 0
        ? `${baseName.slice(0, dot)}-${counter}${baseName.slice(dot)}`
        : `${baseName}-${counter}`;
      counter += 1;
    }
    usedAttachmentNames.add(candidate.toLowerCase());
    const rel = `attachments/${candidate}`;
    referencedAssets.set(assetId, rel);
    return rel;
  };

  const resolveExportAsset = (ref: string, fallbackName?: string): string | null => {
    if (!ref.startsWith('asset:')) return null;
    const assetId = ref.slice('asset:'.length);
    if (!/^[a-f0-9]{64}$/.test(assetId)) return null;
    return reserveAttachmentPath(assetId, fallbackName);
  };

  const archive: Zippable = {};
  const usedPaths = new Set<string>();
  const uniqueZipPath = (rawPath: string): string => {
    let candidate = rawPath;
    let counter = 2;
    while (usedPaths.has(candidate.toLowerCase())) {
      const dot = rawPath.lastIndexOf('.');
      candidate = dot > 0
        ? `${rawPath.slice(0, dot)} (${counter})${rawPath.slice(dot)}`
        : `${rawPath} (${counter})`;
      counter += 1;
    }
    usedPaths.add(candidate.toLowerCase());
    return candidate;
  };

  const walkPages = (parentId: string | null, folderPrefix: string, visited: Set<string>): void => {
    const siblings = (childrenByParent.get(parentId) ?? []).slice().sort((a, b) => a.position - b.position);
    for (const page of siblings) {
      if (visited.has(page.id)) continue;
      visited.add(page.id);
      const safeName = sanitizeSegment(page.title || 'Untitled');
      const children = childrenByParent.get(page.id) ?? [];
      const blocks = blocksByPage.get(page.id) ?? [];
      const md = pageToMarkdown(
        { page, blocks, children },
        { pageTitles, resolveExportAsset, includeFrontmatter: true },
      );
      const filePath = uniqueZipPath(folderPrefix ? `${folderPrefix}/${safeName}.md` : `${safeName}.md`);
      archive[filePath] = [strToU8(md), { level: 6 }];
      if (children.length > 0) {
        const childFolder = folderPrefix ? `${folderPrefix}/${safeName}` : safeName;
        walkPages(page.id, childFolder, visited);
      }
    }
  };

  options.onProgress?.('Formatting Markdown pages…');
  walkPages(null, '', new Set());

  // Export databases as CSV files under Databases/.
  let exportedDatabases = 0;
  for (const db of snapshot.databases) {
    const rows = snapshot.databaseRows.filter((row) => row.databaseId === db.id).sort((a, b) => a.position - b.position);
    const headerLine = db.columns.map((col) => csvCell(col.name)).join(',');
    const bodyLines = rows.map((row) => db.columns.map((col) => csvCell(row.cells[col.id])).join(','));
    const csv = [headerLine, ...bodyLines].join('\n');
    const csvPath = uniqueZipPath(`Databases/${sanitizeSegment(db.name || 'Database')}.csv`);
    archive[csvPath] = [strToU8(csv), { level: 6 }];
    exportedDatabases += 1;
  }

  // Pack referenced attachments with original bytes & proper extensions.
  let packedAssets = 0;
  const assetEntries = Array.from(referencedAssets.entries());
  for (let i = 0; i < assetEntries.length; i += 1) {
    const [assetId, initialPath] = assetEntries[i]!;
    options.onProgress?.(`Packing attachment ${i + 1}/${assetEntries.length}…`);
    const binary = await client.assets.getBytes(assetId).catch(() => null);
    if (!binary) continue;
    let finalPath = initialPath;
    if (finalPath.endsWith('.bin')) {
      const ext = EXT_BY_MIME[binary.mime];
      if (ext) {
        const renamed = `${finalPath.slice(0, -4)}.${ext}`;
        // Rewrite Markdown references if extension was inferred from MIME.
        for (const [entryName, entryVal] of Object.entries(archive)) {
          if (!entryName.endsWith('.md') || !Array.isArray(entryVal)) continue;
          const content = new TextDecoder().decode(entryVal[0] as Uint8Array);
          if (content.includes(finalPath)) {
            archive[entryName] = [strToU8(content.replaceAll(finalPath, renamed)), { level: 6 }];
          }
        }
        finalPath = renamed;
      }
    }
    archive[finalPath] = [binary.bytes, { level: 0 }];
    packedAssets += 1;
  }

  options.onProgress?.('Building Markdown ZIP archive…');
  const bytes = zipSync(archive);
  const blobCopy = new Uint8Array(bytes.byteLength);
  blobCopy.set(bytes);
  const blob = new Blob([blobCopy], { type: 'application/zip' });
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    bytes,
    blob,
    filename: `al-dafter-markdown-${stamp}.zip`,
    pages: activePages.length,
    databases: exportedDatabases,
    assets: packedAssets,
  };
}
