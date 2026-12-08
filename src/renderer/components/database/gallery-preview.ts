/**
 * Mini page-content preview for Gallery cards: turns a row page's first blocks
 * into short plain-text lines, skipping media and structural blocks.
 */

export interface PreviewSourceBlock { kind?: string; content?: string }
export interface GalleryPreviewLine { kind: string; text: string }

const SKIP_KINDS = new Set(['image', 'video', 'audio', 'file', 'embed', 'bookmark', 'whiteboard', 'table', 'page', 'syncedBlock', 'columnList', 'equation']);

const ENTITIES: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" };

export function htmlToPreviewText(html: string | undefined): string {
  if (!html) return '';
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|pre)>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, ' ')
    .trim();
}

const DECORATION: Record<string, (text: string) => string> = {
  checklist: (text) => `☐ ${text}`,
  bulleted: (text) => `• ${text}`,
  numbered: (text) => `1. ${text}`,
  toggle: (text) => `▸ ${text}`,
  quote: (text) => `“${text}”`,
};

/** First meaningful blocks as display lines (kind keeps heading/list styling in the card). */
export function galleryPreviewLines(blocks: PreviewSourceBlock[], maxLines = 7): GalleryPreviewLine[] {
  const lines: GalleryPreviewLine[] = [];
  for (const block of blocks) {
    if (lines.length >= maxLines) break;
    const kind = block.kind ?? 'paragraph';
    if (SKIP_KINDS.has(kind)) continue;
    const text = htmlToPreviewText(block.content);
    if (!text) continue;
    const decorate = DECORATION[kind];
    lines.push({ kind, text: decorate ? decorate(text) : text });
    if (kind === 'code' || kind === 'heading1' || kind === 'heading2') {
      // Keep the preview short and airy even when a block is long.
      lines[lines.length - 1] = { kind, text: text.slice(0, 120) };
    }
  }
  return lines;
}

/** One flat string for tests and fallback rendering. */
export function galleryPreviewText(blocks: PreviewSourceBlock[], maxLines = 7): string {
  return galleryPreviewLines(blocks, maxLines).map((line) => line.text).join('\n');
}
