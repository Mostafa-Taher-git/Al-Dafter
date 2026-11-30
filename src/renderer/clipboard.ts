import type { BlockKind, NewBlockInput } from '../shared/types.js';
import { sanitizeContent } from '../shared/content.js';

export const BLOCK_CLIPBOARD_MIME = 'application/x-al-dafter-blocks';
const BLOCK_CLIPBOARD_VERSION = 1;

export interface BlockClipboardPayload {
  version: number;
  blocks: NewBlockInput[];
}

export function serializeBlockClipboard(blocks: NewBlockInput[]): string {
  return JSON.stringify({ version: BLOCK_CLIPBOARD_VERSION, blocks } satisfies BlockClipboardPayload);
}

export function parseBlockClipboard(value: string): NewBlockInput[] | null {
  try {
    const parsed = JSON.parse(value) as Partial<BlockClipboardPayload>;
    if (parsed.version !== BLOCK_CLIPBOARD_VERSION || !Array.isArray(parsed.blocks)) return null;
    return parsed.blocks.filter(isBlockInput).slice(0, 500).map((block) => ({
      kind: block.kind,
      content: sanitizeContent(block.content ?? ''),
      checked: Boolean(block.checked),
      data: block.data && typeof block.data === 'object' && !Array.isArray(block.data) ? block.data : {},
    }));
  } catch {
    return null;
  }
}

function isBlockInput(value: unknown): value is NewBlockInput {
  if (!value || typeof value !== 'object') return false;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === 'string' && BLOCK_KINDS.has(kind as BlockKind);
}

const BLOCK_KINDS = new Set<BlockKind>([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1',
  'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'table', 'image', 'audio', 'embed',
  'toc', 'equation', 'whiteboard', 'bulleted', 'numbered', 'checklist', 'quote', 'callout',
  'code', 'divider', 'video', 'bookmark', 'file', 'syncedBlock', 'columnList', 'page',
]);

function inlineHtml(element: Element): string {
  const clone = element.cloneNode(true) as Element;
  clone.querySelectorAll('ul,ol,pre,table,blockquote,h1,h2,h3,h4,hr').forEach((node) => node.remove());
  return sanitizeContent(clone.innerHTML);
}

function textInput(value: string): NewBlockInput {
  return { kind: 'paragraph', content: sanitizeContent(value.replace(/\r/g, '')) };
}

export function htmlToBlockInputs(html: string): NewBlockInput[] {
  const document = new DOMParser().parseFromString(html, 'text/html');
  const blocks: NewBlockInput[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? '';
      if (value.trim()) blocks.push(textInput(value));
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const tag = node.tagName.toLowerCase();
    if (/^h[1-4]$/.test(tag)) {
      blocks.push({ kind: `heading${tag[1]}` as BlockKind, content: sanitizeContent(node.innerHTML) });
      return;
    }
    if (tag === 'p') {
      if (node.textContent?.trim() || node.querySelector('img')) blocks.push({ kind: 'paragraph', content: sanitizeContent(node.innerHTML) });
      return;
    }
    if (tag === 'ul' || tag === 'ol') {
      for (const child of Array.from(node.children)) {
        if (child.tagName.toLowerCase() !== 'li') continue;
        blocks.push({ kind: tag === 'ol' ? 'numbered' : 'bulleted', content: inlineHtml(child), data: { indent: Math.max(0, Math.min(5, Number(child.getAttribute('data-indent') ?? 0))) } });
        for (const nested of Array.from(child.children)) {
          if (nested.tagName.toLowerCase() === 'ul' || nested.tagName.toLowerCase() === 'ol') visit(nested);
        }
      }
      return;
    }
    if (tag === 'li') {
      blocks.push({ kind: 'bulleted', content: inlineHtml(node) });
      return;
    }
    if (tag === 'blockquote') {
      blocks.push({ kind: 'quote', content: sanitizeContent(node.innerHTML), data: { size: 'default' } });
      return;
    }
    if (tag === 'pre') {
      blocks.push({ kind: 'code', content: sanitizeContent(node.querySelector('code')?.innerHTML ?? node.innerHTML), data: { language: node.querySelector('code')?.getAttribute('data-language') ?? 'Plain text' } });
      return;
    }
    if (tag === 'hr') {
      blocks.push({ kind: 'divider', content: '' });
      return;
    }
    if (tag === 'img') {
      const src = node.getAttribute('src') ?? '';
      if (/^(https?:\/\/|data:image\/)/i.test(src)) blocks.push({ kind: 'image', data: { url: src, caption: node.getAttribute('alt') ?? '' } });
      return;
    }
    if (tag === 'table') {
      const rows = Array.from(node.querySelectorAll('tr')).map((row) => Array.from(row.querySelectorAll('td,th')).map((cell) => sanitizeContent(cell.innerHTML))).slice(0, 100);
      if (rows.length > 0) blocks.push({ kind: 'table', data: { rows } });
      return;
    }
    if (tag === 'a' && !node.querySelector('p,div,ul,ol,table,blockquote,pre,h1,h2,h3,h4')) {
      blocks.push({ kind: 'paragraph', content: sanitizeContent(node.outerHTML) });
      return;
    }
    const hasBlockChildren = Array.from(node.children).some((child) => /^(P|DIV|SECTION|ARTICLE|UL|OL|BLOCKQUOTE|PRE|TABLE|H[1-4]|HR)$/.test(child.tagName));
    if (hasBlockChildren) {
      for (const child of Array.from(node.childNodes)) visit(child);
      return;
    }
    if (node.textContent?.trim() || node.querySelector('img,a,strong,em,code,span')) {
      blocks.push({ kind: 'paragraph', content: sanitizeContent(node.innerHTML) });
    }
  };
  for (const child of Array.from(document.body.childNodes)) visit(child);
  return blocks.slice(0, 500);
}

export function plainTextToBlockInputs(value: string): NewBlockInput[] {
  const lines = value.replace(/\r/g, '').split('\n');
  return lines.filter((line) => line.trim().length > 0).slice(0, 500).map((line) => textInput(line));
}
