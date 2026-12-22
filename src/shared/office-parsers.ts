import { unzipSync } from 'fflate';
import type { CellValue, DatabaseColumn, NewBlockInput } from './types.js';

/** Hardened OOXML archive bounds to prevent ZIP bombs and memory exhaustion. */
export const MAX_OOXML_ENTRIES = 600;
export const MAX_OOXML_ENTRY_BYTES = 25 * 1024 * 1024;
export const MAX_OOXML_TOTAL_BYTES = 64 * 1024 * 1024;
export const MAX_SPREADSHEET_PREVIEW_ROWS = 2000;
export const MAX_SPREADSHEET_PREVIEW_COLS = 80;

const MEDIA_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

export function decodeUtf8(bytes: Uint8Array): string {
  const text = utf8Decoder.decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Safely unpacks an OOXML / ZIP archive with strict entry-count, per-file,
 * total-uncompressed-size, and path-traversal guards before allocating memory.
 */
export function safeUnzipOoxml(bytes: Uint8Array, archiveLabel = 'Office Open XML (.docx / .xlsx / .pptx)'): Map<string, Uint8Array> {
  if (bytes.byteLength < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(`This file is not a valid ${archiveLabel} archive.`);
  }
  let entryCount = 0;
  let totalSize = 0;
  let abortedReason: string | null = null;

  const unpacked = unzipSync(bytes, {
    filter: (info) => {
      if (abortedReason) return false;
      const normalized = info.name.replace(/\\/g, '/');
      if (normalized.endsWith('/')) return false;
      if (normalized.startsWith('/') || normalized.includes('../') || normalized === '..') {
        abortedReason = 'Archive contains an unsafe file path.';
        return false;
      }
      entryCount += 1;
      if (entryCount > MAX_OOXML_ENTRIES) {
        abortedReason = `Archive exceeds the safety limit of ${MAX_OOXML_ENTRIES} entries.`;
        return false;
      }
      const rawSize = Number(info.originalSize || 0);
      if (rawSize > MAX_OOXML_ENTRY_BYTES) {
        abortedReason = 'Archive contains an entry larger than the 25 MB safety limit.';
        return false;
      }
      totalSize += rawSize;
      if (totalSize > MAX_OOXML_TOTAL_BYTES) {
        abortedReason = 'Archive exceeds the 64 MB uncompressed safety limit (possible ZIP bomb).';
        return false;
      }
      return true;
    },
  });

  if (abortedReason) throw new Error(abortedReason);

  const map = new Map<string, Uint8Array>();
  let actualTotal = 0;
  for (const [rawName, data] of Object.entries(unpacked)) {
    actualTotal += data.byteLength;
    if (data.byteLength > MAX_OOXML_ENTRY_BYTES || actualTotal > MAX_OOXML_TOTAL_BYTES) {
      throw new Error('Archive exceeded uncompressed memory safety limits.');
    }
    map.set(rawName.replace(/\\/g, '/'), data);
  }
  return map;
}

/* ============================================================================
   Zero-DOM XML Parser (works identically in Node tests and Chrome 83 WebView)
   ============================================================================ */

export interface XmlNode {
  name: string;
  localName: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export function decodeXmlEntities(input: string): string {
  if (!input.includes('&')) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\uFFFD';
    }
    return '';
  });
}

function localOf(tagName: string): string {
  const idx = tagName.indexOf(':');
  return idx >= 0 ? tagName.slice(idx + 1) : tagName;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw)) !== null) {
    const key = match[1]!;
    const val = decodeXmlEntities(match[2] ?? match[3] ?? '');
    attrs[key] = val;
    const local = localOf(key);
    if (!(local in attrs)) attrs[local] = val;
  }
  return attrs;
}

export function parseXmlTree(xml: string): XmlNode {
  const root: XmlNode = { name: '#root', localName: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<(\/)?([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xml)) !== null) {
    const current = stack[stack.length - 1]!;
    if (match[1] !== undefined) {
      current.text += match[1];
      continue;
    }
    if (match[6] !== undefined) {
      current.text += decodeXmlEntities(match[6]);
      continue;
    }
    const closing = Boolean(match[2]);
    const tagName = match[3];
    if (!tagName) continue;
    const rawAttrs = match[4] ?? '';
    const selfClosing = Boolean(match[5]);
    if (closing) {
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i]!.name === tagName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node: XmlNode = {
      name: tagName,
      localName: localOf(tagName),
      attrs: rawAttrs ? parseAttributes(rawAttrs) : {},
      children: [],
      text: '',
    };
    current.children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root.children[0] ?? root;
}

function firstChild(node: XmlNode | null | undefined, localName: string): XmlNode | undefined {
  return node?.children.find((item) => item.localName === localName);
}

function findAll(node: XmlNode | null | undefined, localName: string, out: XmlNode[] = []): XmlNode[] {
  if (!node) return out;
  for (const child of node.children) {
    if (child.localName === localName) out.push(child);
    findAll(child, localName, out);
  }
  return out;
}

function collectText(node: XmlNode | null | undefined): string {
  if (!node) return '';
  let text = node.text;
  for (const child of node.children) text += collectText(child);
  return text;
}

function parseRelsMap(files: Map<string, Uint8Array>, relPath: string): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  const entry = files.get(relPath);
  if (!entry) return map;
  const tree = parseXmlTree(decodeUtf8(entry));
  for (const rel of findAll(tree, 'Relationship')) {
    const id = rel.attrs.Id;
    const target = rel.attrs.Target;
    if (id && target) map.set(id, { target, type: rel.attrs.Type ?? '' });
  }
  return map;
}

function resolveRelPath(baseDir: string, target: string): string {
  const cleanTarget = target.replace(/\\/g, '/');
  if (cleanTarget.startsWith('/')) return cleanTarget.slice(1);
  const baseParts = baseDir ? baseDir.split('/').filter(Boolean) : [];
  for (const part of cleanTarget.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

function mediaMimeForPath(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  return MEDIA_MIME[ext] ?? 'application/octet-stream';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ============================================================================
   1. Microsoft Word (.docx) Offline Parser
   ============================================================================ */

export interface DocxRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
}

export type DocxElement =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; runs: DocxRun[]; text: string }
  | { type: 'paragraph'; runs: DocxRun[]; text: string }
  | { type: 'listItem'; ordered: boolean; indent: number; runs: DocxRun[]; text: string }
  | { type: 'table'; rows: string[][] }
  | { type: 'image'; id: string; alt: string; mime: string; bytes: Uint8Array }
  | { type: 'pageBreak' };

export interface ParsedDocxDocument {
  title: string;
  elements: DocxElement[];
  wordCount: number;
  tableCount: number;
  imageCount: number;
  pageEstimate: number;
  plainText: string;
}

export function parseDocxDocument(bytes: Uint8Array, filename = 'document.docx'): ParsedDocxDocument {
  const files = safeUnzipOoxml(bytes);
  const docEntry = files.get('word/document.xml');
  if (!docEntry) {
    throw new Error('word/document.xml is missing — this file may be corrupted or not a .docx document.');
  }

  const coreEntry = files.get('docProps/core.xml');
  let title = filename.replace(/\.docx$/i, '').trim() || 'Word Document';
  if (coreEntry) {
    const coreTree = parseXmlTree(decodeUtf8(coreEntry));
    const coreTitle = findAll(coreTree, 'title')[0];
    if (coreTitle && collectText(coreTitle).trim()) title = collectText(coreTitle).trim().slice(0, 500);
  }

  const rels = parseRelsMap(files, 'word/_rels/document.xml.rels');

  // Parse numbering definitions to distinguish bulleted vs numbered lists.
  const numbering = new Map<string, boolean>(); // numId -> ordered
  const numEntry = files.get('word/numbering.xml');
  if (numEntry) {
    const numTree = parseXmlTree(decodeUtf8(numEntry));
    const abstractOrdered = new Map<string, boolean>();
    for (const abs of findAll(numTree, 'abstractNum')) {
      const absId = abs.attrs.abstractNumId ?? '';
      const fmt = findAll(abs, 'numFmt')[0]?.attrs.val ?? '';
      abstractOrdered.set(absId, fmt !== 'bullet');
    }
    for (const num of findAll(numTree, 'num')) {
      const numId = num.attrs.numId ?? '';
      const absId = findAll(num, 'abstractNumId')[0]?.attrs.val ?? '';
      if (numId) numbering.set(numId, abstractOrdered.get(absId) ?? false);
    }
  }

  const docTree = parseXmlTree(decodeUtf8(docEntry));
  const body = firstChild(docTree, 'body') ?? docTree;
  const elements: DocxElement[] = [];
  let imageCount = 0;
  let tableCount = 0;
  let explicitBreaks = 0;

  const extractParagraph = (pNode: XmlNode): void => {
    const pPr = firstChild(pNode, 'pPr');
    const styleVal = firstChild(pPr, 'pStyle')?.attrs.val ?? '';
    const headingMatch = /^(?:heading|h)\s*([1-4])$/i.exec(styleVal);
    const numPr = firstChild(pPr, 'numPr');
    const numId = firstChild(numPr, 'numId')?.attrs.val ?? '';
    const indent = Math.max(0, Math.min(5, Number(firstChild(numPr, 'ilvl')?.attrs.val ?? 0) || 0));

    const runs: DocxRun[] = [];
    const inlineImages: Array<{ id: string; alt: string; mime: string; bytes: Uint8Array }> = [];
    let hasPageBreak = false;

    for (const rNode of findAll(pNode, 'r')) {
      const rPr = firstChild(rNode, 'rPr');
      const bold = Boolean(firstChild(rPr, 'b') && firstChild(rPr, 'b')?.attrs.val !== '0');
      const italic = Boolean(firstChild(rPr, 'i') && firstChild(rPr, 'i')?.attrs.val !== '0');
      const underline = Boolean(firstChild(rPr, 'u') && firstChild(rPr, 'u')?.attrs.val !== 'none');
      const strike = Boolean(firstChild(rPr, 'strike') && firstChild(rPr, 'strike')?.attrs.val !== '0');
      const colorVal = firstChild(rPr, 'color')?.attrs.val ?? '';
      const color = /^[0-9a-f]{6}$/i.test(colorVal) && colorVal.toLowerCase() !== '000000' ? `#${colorVal}` : undefined;

      let runText = '';
      for (const child of rNode.children) {
        if (child.localName === 't') runText += child.text;
        else if (child.localName === 'tab') runText += '\t';
        else if (child.localName === 'br') {
          if (child.attrs.type === 'page') hasPageBreak = true;
          else runText += '\n';
        } else if (child.localName === 'cr') {
          runText += '\n';
        } else if (child.localName === 'drawing' || child.localName === 'pict') {
          for (const blip of findAll(child, 'blip')) {
            const relId = blip.attrs.embed ?? blip.attrs['r:embed'] ?? '';
            const rel = rels.get(relId);
            if (!rel) continue;
            const mediaPath = resolveRelPath('word', rel.target);
            const mediaBytes = files.get(mediaPath);
            if (!mediaBytes) continue;
            imageCount += 1;
            inlineImages.push({
              id: `img-${imageCount}`,
              alt: mediaPath.split('/').pop() ?? `Image ${imageCount}`,
              mime: mediaMimeForPath(mediaPath),
              bytes: mediaBytes,
            });
          }
        }
      }
      if (runText) {
        runs.push({ text: runText, bold, italic, underline, strike, color });
      }
    }

    const fullText = runs.map((r) => r.text).join('').trim();
    if (fullText) {
      if (headingMatch) {
        elements.push({ type: 'heading', level: Number(headingMatch[1]) as 1 | 2 | 3 | 4, runs, text: fullText });
      } else if (numId && numbering.has(numId)) {
        elements.push({ type: 'listItem', ordered: Boolean(numbering.get(numId)), indent, runs, text: fullText });
      } else {
        elements.push({ type: 'paragraph', runs, text: fullText });
      }
    }
    for (const img of inlineImages) elements.push({ type: 'image', ...img });
    if (hasPageBreak) {
      explicitBreaks += 1;
      elements.push({ type: 'pageBreak' });
    }
  };

  for (const child of body.children) {
    if (child.localName === 'p') {
      extractParagraph(child);
    } else if (child.localName === 'tbl') {
      const rows: string[][] = [];
      for (const tr of child.children.filter((c) => c.localName === 'tr')) {
        const cells: string[] = [];
        for (const tc of tr.children.filter((c) => c.localName === 'tc')) {
          const cellText = findAll(tc, 't').map((t) => t.text).join('').trim();
          cells.push(cellText);
        }
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) {
        tableCount += 1;
        elements.push({ type: 'table', rows });
      }
    }
  }

  const plainParts: string[] = [];
  for (const el of elements) {
    if (el.type === 'heading' || el.type === 'paragraph' || el.type === 'listItem') plainParts.push(el.text);
    else if (el.type === 'table') plainParts.push(el.rows.map((r) => r.join(' | ')).join('\n'));
  }
  const plainText = plainParts.join('\n');
  const wordCount = plainText.trim() ? plainText.trim().split(/\s+/).length : 0;
  const pageEstimate = Math.max(1, explicitBreaks + 1, Math.ceil(wordCount / 320));

  return { title, elements, wordCount, tableCount, imageCount, pageEstimate, plainText };
}

function runsToHtml(runs: DocxRun[]): string {
  return runs.map((run) => {
    let html = escapeHtml(run.text).replace(/\n/g, '<br>');
    if (run.color) html = `<span style="color:${run.color}">${html}</span>`;
    if (run.strike) html = `<s>${html}</s>`;
    if (run.underline) html = `<u>${html}</u>`;
    if (run.italic) html = `<em>${html}</em>`;
    if (run.bold) html = `<strong>${html}</strong>`;
    return html;
  }).join('');
}

/** Converts a parsed DOCX into native editable AL-Dafter blocks (images optional via uploader). */
export function docxToEditableBlocks(doc: ParsedDocxDocument, uploadedImages?: Map<string, string>): NewBlockInput[] {
  const blocks: NewBlockInput[] = [];
  for (const el of doc.elements) {
    if (el.type === 'heading') {
      blocks.push({ kind: `heading${el.level}` as NewBlockInput['kind'], content: runsToHtml(el.runs) });
    } else if (el.type === 'paragraph') {
      blocks.push({ kind: 'paragraph', content: runsToHtml(el.runs) });
    } else if (el.type === 'listItem') {
      blocks.push({
        kind: el.ordered ? 'numbered' : 'bulleted',
        content: runsToHtml(el.runs),
        data: el.indent > 0 ? { indent: el.indent } : {},
      });
    } else if (el.type === 'table') {
      blocks.push({ kind: 'table', content: '', data: { rows: el.rows } });
    } else if (el.type === 'image') {
      const ref = uploadedImages?.get(el.id);
      if (ref) blocks.push({ kind: 'image', content: '', data: { url: ref, caption: el.alt } });
    } else if (el.type === 'pageBreak') {
      blocks.push({ kind: 'divider', content: '' });
    }
  }
  return blocks;
}

/* ============================================================================
   2. Microsoft Excel (.xlsx) & CSV / TSV Offline Parser
   ============================================================================ */

export interface SpreadsheetSheet {
  name: string;
  rows: string[][];
  totalRows: number;
  totalCols: number;
  truncated: boolean;
}

export interface ParsedSpreadsheet {
  sheets: SpreadsheetSheet[];
  plainText: string;
}

function columnLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

export function indexToColumnLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

function excelSerialToIsoDate(serial: number): string {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return String(serial);
  // Excel's 1900 date system treats 1900 as a leap year; day 1 = 1900-01-01.
  const utcMs = Date.UTC(1899, 11, 30) + Math.round(serial * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return String(serial);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

const BUILTIN_DATE_NUM_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function parseDateStyleIndexes(files: Map<string, Uint8Array>): Set<number> {
  const dateStyles = new Set<number>();
  const entry = files.get('xl/styles.xml');
  if (!entry) return dateStyles;
  const tree = parseXmlTree(decodeUtf8(entry));
  const customDateIds = new Set<number>();
  for (const numFmt of findAll(tree, 'numFmt')) {
    const id = Number(numFmt.attrs.numFmtId);
    const code = (numFmt.attrs.formatCode ?? '').toLowerCase();
    if (Number.isFinite(id) && /[ymd]/.test(code) && !/\[h\]/.test(code)) {
      customDateIds.add(id);
    }
  }
  const cellXfs = firstChild(tree, 'cellXfs');
  if (cellXfs) {
    cellXfs.children.filter((c) => c.localName === 'xf').forEach((xf, idx) => {
      const fmtId = Number(xf.attrs.numFmtId ?? -1);
      if (BUILTIN_DATE_NUM_FMTS.has(fmtId) || customDateIds.has(fmtId)) {
        dateStyles.add(idx);
      }
    });
  }
  return dateStyles;
}

export function parseCsvText(raw: string, forcedDelimiter?: string): string[][] {
  const text = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = text.split('\n')[0] ?? '';
  const delimiter = forcedDelimiter
    ?? (firstLine.includes('\t') ? '\t' : (firstLine.split(';').length > firstLine.split(',').length ? ';' : ','));

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

export function parseSpreadsheetDocument(bytes: Uint8Array, filename = 'sheet.xlsx'): ParsedSpreadsheet {
  const lower = filename.toLowerCase();
  const isZip = bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (lower.endsWith('.xlsx') && !isZip) {
    throw new Error('This file is not a valid Excel (.xlsx) workbook.');
  }
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || !isZip) {
    const raw = decodeUtf8(bytes);
    const allRows = parseCsvText(raw, lower.endsWith('.tsv') ? '\t' : undefined);
    const totalCols = allRows.reduce((max, r) => Math.max(max, r.length), 0);
    const truncated = allRows.length > MAX_SPREADSHEET_PREVIEW_ROWS || totalCols > MAX_SPREADSHEET_PREVIEW_COLS;
    const rows = allRows.slice(0, MAX_SPREADSHEET_PREVIEW_ROWS).map((r) => r.slice(0, MAX_SPREADSHEET_PREVIEW_COLS));
    const sheetName = filename.replace(/\.(csv|tsv)$/i, '').trim() || 'Sheet1';
    return {
      sheets: [{ name: sheetName, rows, totalRows: allRows.length, totalCols, truncated }],
      plainText: rows.slice(0, 100).map((r) => r.join(' ')).join('\n'),
    };
  }

  const files = safeUnzipOoxml(bytes);
  const workbookEntry = files.get('xl/workbook.xml');
  if (!workbookEntry) {
    throw new Error('xl/workbook.xml is missing — this file may be corrupted or not an .xlsx workbook.');
  }

  // Load shared string table.
  const sharedStrings: string[] = [];
  const ssEntry = files.get('xl/sharedStrings.xml');
  if (ssEntry) {
    const ssTree = parseXmlTree(decodeUtf8(ssEntry));
    for (const si of ssTree.children.filter((c) => c.localName === 'si')) {
      sharedStrings.push(findAll(si, 't').map((t) => t.text).join(''));
    }
  }

  const dateStyles = parseDateStyleIndexes(files);
  const wbRels = parseRelsMap(files, 'xl/_rels/workbook.xml.rels');
  const wbTree = parseXmlTree(decodeUtf8(workbookEntry));
  const sheetNodes = findAll(wbTree, 'sheet');
  const sheets: SpreadsheetSheet[] = [];
  const textParts: string[] = [];

  sheetNodes.forEach((sheetNode, sheetIndex) => {
    const sheetName = sheetNode.attrs.name || `Sheet ${sheetIndex + 1}`;
    const relId = sheetNode.attrs.id ?? sheetNode.attrs['r:id'] ?? '';
    const rel = wbRels.get(relId);
    const targetPath = rel ? resolveRelPath('xl', rel.target) : `xl/worksheets/sheet${sheetIndex + 1}.xml`;
    const sheetEntry = files.get(targetPath);
    if (!sheetEntry) return;

    const sheetTree = parseXmlTree(decodeUtf8(sheetEntry));
    const sheetData = firstChild(sheetTree, 'sheetData') ?? findAll(sheetTree, 'sheetData')[0];
    const parsedRows: string[][] = [];
    let totalRows = 0;
    let totalCols = 0;

    for (const rowNode of (sheetData?.children ?? []).filter((c) => c.localName === 'row')) {
      totalRows += 1;
      if (parsedRows.length >= MAX_SPREADSHEET_PREVIEW_ROWS) continue;
      const cells: string[] = [];
      let fallbackCol = 0;
      for (const cNode of rowNode.children.filter((c) => c.localName === 'c')) {
        const ref = cNode.attrs.r ?? '';
        const colMatch = /^([A-Z]+)/i.exec(ref);
        const colIdx = colMatch ? columnLettersToIndex(colMatch[1]!.toUpperCase()) : fallbackCol;
        fallbackCol = colIdx + 1;
        totalCols = Math.max(totalCols, colIdx + 1);
        if (colIdx >= MAX_SPREADSHEET_PREVIEW_COLS) continue;

        const cellType = cNode.attrs.t ?? '';
        const styleIdx = Number(cNode.attrs.s ?? -1);
        let value = '';
        if (cellType === 's') {
          const idx = Number(firstChild(cNode, 'v')?.text ?? -1);
          value = sharedStrings[idx] ?? '';
        } else if (cellType === 'inlineStr') {
          value = findAll(cNode, 't').map((t) => t.text).join('');
        } else if (cellType === 'b') {
          value = firstChild(cNode, 'v')?.text === '1' ? 'TRUE' : 'FALSE';
        } else {
          const rawVal = firstChild(cNode, 'v')?.text ?? '';
          if (rawVal && cellType !== 'str' && cellType !== 'e' && dateStyles.has(styleIdx)) {
            const num = Number(rawVal);
            value = Number.isFinite(num) ? excelSerialToIsoDate(num) : rawVal;
          } else {
            value = rawVal;
          }
        }
        while (cells.length <= colIdx) cells.push('');
        cells[colIdx] = value;
      }
      if (cells.some((v) => v.length > 0)) parsedRows.push(cells);
    }

    const colWidth = Math.min(totalCols, MAX_SPREADSHEET_PREVIEW_COLS);
    for (const r of parsedRows) {
      while (r.length < colWidth) r.push('');
    }
    const truncated = totalRows > MAX_SPREADSHEET_PREVIEW_ROWS || totalCols > MAX_SPREADSHEET_PREVIEW_COLS;
    sheets.push({ name: sheetName, rows: parsedRows, totalRows, totalCols, truncated });
    textParts.push(`${sheetName}\n${parsedRows.slice(0, 60).map((r) => r.join(' ')).join('\n')}`);
  });

  if (sheets.length === 0) {
    throw new Error('This workbook contains no readable worksheets.');
  }

  return { sheets, plainText: textParts.join('\n') };
}

/**
 * Infers typed AL-Dafter Database columns & normalized row cells from a spreadsheet sheet.
 * Row 0 is treated as headers; remaining non-empty rows become database rows.
 */
export function inferSheetDatabaseSchema(sheet: SpreadsheetSheet, maxRows = 500): {
  columns: DatabaseColumn[];
  rows: Array<Record<string, CellValue>>;
  totalDataRows: number;
  truncatedRows: number;
} {
  if (sheet.rows.length === 0) {
    return { columns: [{ id: 'title', name: 'Name', type: 'text' }], rows: [], totalDataRows: 0, truncatedRows: 0 };
  }
  const headerRow = sheet.rows[0]!;
  const allNonEmptyBody = sheet.rows.slice(1).filter((r) => r.some((cell) => cell.trim() !== ''));
  const totalDataRows = Math.max(allNonEmptyBody.length, Math.max(0, sheet.totalRows - 1));
  const bodyRows = allNonEmptyBody.slice(0, maxRows);
  const truncatedRows = Math.max(0, totalDataRows - bodyRows.length);
  const colCount = Math.max(1, Math.min(30, headerRow.length));

  const columns: DatabaseColumn[] = [];
  const usedIds = new Set<string>();

  for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
    const rawName = (headerRow[colIdx] ?? '').trim() || `Column ${indexToColumnLetters(colIdx)}`;
    const sample = bodyRows.map((r) => (r[colIdx] ?? '').trim()).filter(Boolean);

    if (colIdx === 0) {
      columns.push({ id: 'title', name: rawName, type: 'text' });
      usedIds.add('title');
      continue;
    }

    const baseId = rawName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || `col_${colIdx + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) { id = `${baseId}_${suffix}`; suffix += 1; }
    usedIds.add(id);

    const isBool = (v: string): boolean => /^(true|false|yes|no|✓|☑|☐)$/i.test(v);
    const isNum = (v: string): boolean => /^[$€£¥]?\s*-?\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$|^-?\d+(?:\.\d+)?%?$/.test(v);
    const isDate = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v);

    if (sample.length > 0 && sample.every(isBool)) {
      columns.push({ id, name: rawName, type: 'checkbox' });
    } else if (sample.length > 0 && sample.every(isNum)) {
      columns.push({ id, name: rawName, type: 'number' });
    } else if (sample.length > 0 && sample.every(isDate)) {
      columns.push({ id, name: rawName, type: 'date' });
    } else {
      const unique = Array.from(new Set(sample));
      if (sample.length >= 3 && unique.length >= 2 && unique.length <= 10 && unique.every((v) => v.length <= 40)) {
        columns.push({
          id,
          name: rawName,
          type: 'select',
          options: unique,
        });
      } else {
        columns.push({ id, name: rawName, type: 'text' });
      }
    }
  }

  const rows: Array<Record<string, CellValue>> = bodyRows.map((rawRow) => {
    const record: Record<string, CellValue> = {};
    columns.forEach((col, colIdx) => {
      const val = (rawRow[colIdx] ?? '').trim();
      if (col.type === 'checkbox') {
        record[col.id] = /^(true|yes|✓|☑)$/i.test(val);
      } else if (col.type === 'number') {
        const cleaned = val.replace(/[$€£¥,%\s]/g, '');
        const parsed = Number(cleaned);
        record[col.id] = cleaned && Number.isFinite(parsed) ? parsed : null;
      } else {
        record[col.id] = val;
      }
    });
    return record;
  });

  return { columns, rows, totalDataRows, truncatedRows };
}

/* ============================================================================
   3. Microsoft PowerPoint (.pptx) Offline Slide Deck Parser
   ============================================================================ */

export interface PptxSlideImage {
  id: string;
  alt: string;
  mime: string;
  bytes: Uint8Array;
}

export interface PptxSlide {
  index: number;
  title: string;
  paragraphs: Array<{ text: string; level: number; bold?: boolean }>;
  tables: string[][][];
  images: PptxSlideImage[];
  notes: string;
}

export interface ParsedPresentation {
  slides: PptxSlide[];
  aspectRatio: number;
  plainText: string;
}

export function parsePptxDocument(bytes: Uint8Array): ParsedPresentation {
  const files = safeUnzipOoxml(bytes);
  const presEntry = files.get('ppt/presentation.xml');
  if (!presEntry) {
    throw new Error('ppt/presentation.xml is missing — this file may be corrupted or not a .pptx deck.');
  }

  const presTree = parseXmlTree(decodeUtf8(presEntry));
  const presRels = parseRelsMap(files, 'ppt/_rels/presentation.xml.rels');

  // Read slide dimensions (EMUs) for true aspect ratio (16:9 vs 4:3).
  const sldSz = firstChild(presTree, 'sldSz') ?? findAll(presTree, 'sldSz')[0];
  const cx = Number(sldSz?.attrs.cx ?? 9144000) || 9144000;
  const cy = Number(sldSz?.attrs.cy ?? 5143500) || 5143500;
  const aspectRatio = Math.max(1.1, Math.min(2.4, cx / Math.max(1, cy)));

  // Follow explicit presentation slide order from p:sldIdLst.
  const slidePaths: string[] = [];
  for (const sldId of findAll(presTree, 'sldId')) {
    const relId = sldId.attrs.id ?? sldId.attrs['r:id'] ?? '';
    // Note: sldId has both numeric `id="256"` and `r:id="rId2"`; always prefer `r:id`.
    const trueRelId = sldId.attrs['r:id'] ?? relId;
    const rel = presRels.get(trueRelId);
    if (rel) slidePaths.push(resolveRelPath('ppt', rel.target));
  }
  if (slidePaths.length === 0) {
    const fallback = Array.from(files.keys())
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => Number(/\d+/.exec(a)?.[0] ?? 0) - Number(/\d+/.exec(b)?.[0] ?? 0));
    slidePaths.push(...fallback);
  }

  const slides: PptxSlide[] = [];
  const textParts: string[] = [];

  slidePaths.forEach((slidePath, idx) => {
    const slideEntry = files.get(slidePath);
    if (!slideEntry) return;
    const slideTree = parseXmlTree(decodeUtf8(slideEntry));
    const slideFile = slidePath.split('/').pop() ?? '';
    const slideDir = slidePath.slice(0, Math.max(0, slidePath.lastIndexOf('/')));
    const slideRels = parseRelsMap(files, `${slideDir}/_rels/${slideFile}.rels`);

    let title = '';
    const paragraphs: Array<{ text: string; level: number; bold?: boolean }> = [];
    const tables: string[][][] = [];
    const images: PptxSlideImage[] = [];

    for (const sp of findAll(slideTree, 'sp')) {
      const phType = findAll(sp, 'ph')[0]?.attrs.type ?? '';
      const isTitle = phType === 'title' || phType === 'ctrTitle';
      const isFooter = phType === 'sldNum' || phType === 'dt' || phType === 'ftr';
      if (isFooter) continue;
      const txBody = firstChild(sp, 'txBody');
      if (!txBody) continue;
      for (const p of txBody.children.filter((c) => c.localName === 'p')) {
        const pPr = firstChild(p, 'pPr');
        const level = Math.max(0, Math.min(4, Number(pPr?.attrs.lvl ?? 0) || 0));
        const text = findAll(p, 't').map((t) => t.text).join('').trim();
        if (!text) continue;
        if (isTitle && !title) {
          title = text;
        } else {
          const firstRunProps = findAll(p, 'rPr')[0];
          const bold = firstRunProps?.attrs.b === '1' || firstRunProps?.attrs.b === 'true';
          paragraphs.push({ text, level, bold });
        }
      }
    }

    // Extract tables inside graphic frames.
    for (const tbl of findAll(slideTree, 'tbl')) {
      const rows: string[][] = [];
      for (const tr of tbl.children.filter((c) => c.localName === 'tr')) {
        const cells = tr.children
          .filter((c) => c.localName === 'tc')
          .map((tc) => findAll(tc, 't').map((t) => t.text).join('').trim());
        if (cells.length > 0) rows.push(cells);
      }
      if (rows.length > 0) tables.push(rows);
    }

    // Extract embedded slide images via blip r:embed.
    const seenImgs = new Set<string>();
    for (const blip of findAll(slideTree, 'blip')) {
      const relId = blip.attrs['r:embed'] ?? blip.attrs.embed ?? '';
      const rel = slideRels.get(relId);
      if (!rel) continue;
      const mediaPath = resolveRelPath(slideDir, rel.target);
      if (seenImgs.has(mediaPath)) continue;
      const mediaBytes = files.get(mediaPath);
      if (!mediaBytes) continue;
      seenImgs.add(mediaPath);
      images.push({
        id: `s${idx + 1}-img-${images.length + 1}`,
        alt: mediaPath.split('/').pop() ?? `Slide ${idx + 1} image`,
        mime: mediaMimeForPath(mediaPath),
        bytes: mediaBytes,
      });
    }

    // Extract speaker notes if a notesSlide relationship exists.
    let notes = '';
    for (const rel of slideRels.values()) {
      if (!rel.type.includes('notesSlide')) continue;
      const notesPath = resolveRelPath(slideDir, rel.target);
      const notesEntry = files.get(notesPath);
      if (!notesEntry) continue;
      const notesTree = parseXmlTree(decodeUtf8(notesEntry));
      const noteLines: string[] = [];
      for (const sp of findAll(notesTree, 'sp')) {
        const phType = findAll(sp, 'ph')[0]?.attrs.type ?? '';
        if (phType === 'sldNum' || phType === 'sldImg') continue;
        const lines = findAll(sp, 'p')
          .map((p) => findAll(p, 't').map((t) => t.text).join('').trim())
          .filter(Boolean);
        noteLines.push(...lines);
      }
      notes = noteLines.join('\n').trim();
      break;
    }

    if (!title && paragraphs.length > 0) {
      title = paragraphs.shift()!.text;
    }

    slides.push({ index: idx + 1, title: title || `Slide ${idx + 1}`, paragraphs, tables, images, notes });
    textParts.push([title, ...paragraphs.map((p) => p.text), notes].filter(Boolean).join('\n'));
  });

  if (slides.length === 0) {
    throw new Error('This PowerPoint file contains no readable slides.');
  }

  return { slides, aspectRatio, plainText: textParts.join('\n\n') };
}
