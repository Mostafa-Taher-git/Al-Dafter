import { convert } from 'html-to-text';
import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'a',
  'ul', 'ol', 'li', 'pre', 'code', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'hr',
  'mark', 'sub', 'sup', 'kbd', 'details', 'summary', 'span', 'font',
  'math', 'semantics', 'mrow', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mspace',
  'msub', 'msup', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtable', 'mtr', 'mtd',
  'mover', 'munder', 'munderover', 'menclose', 'mstyle', 'mpadded', 'mphantom',
  'maction', 'annotation', 'annotation-xml',
];

const SAFE_STYLE_VALUE = [/^[a-zA-Z0-9#().,%+\-\s]*$/];
const SAFE_STYLES = Object.fromEntries([
  'color', 'background-color', 'border-color', 'height', 'width', 'min-width', 'max-width',
  'margin', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom', 'padding',
  'padding-left', 'padding-right', 'padding-top', 'padding-bottom', 'border', 'border-width',
  'border-style', 'vertical-align', 'font-size', 'line-height', 'text-align', 'white-space',
  'display', 'position', 'top', 'left', 'right', 'bottom', 'transform',
].map((property) => [property, SAFE_STYLE_VALUE]));

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: {
    '*': ['class', 'style', 'aria-hidden', 'aria-label', 'data-equation', 'data-page-id', 'data-block-id', 'data-date', 'data-label', 'data-reminder', 'encoding', 'xmlns'],
    a: ['href', 'title', 'target', 'rel', 'class', 'data-page-id', 'data-block-id', 'data-site', 'data-title', 'data-author', 'data-icon', 'data-image', 'data-provider'],
    font: ['color'],
  },
  allowedStyles: { '*': SAFE_STYLES },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }),
    font: (tagName, attribs) => {
      const color = attribs.color;
      const safe: Record<string, string> = color && /^#[0-9a-fA-F]{6}$/.test(color) ? { color: color.toLowerCase() } : {};
      return { tagName, attribs: safe };
    },
  },
};

const SANITIZE_CACHE_MAX = 50_000;
const SANITIZE_CACHE_PRUNE = 5_000;
const SANITIZE_CACHE_MAX_LEN = 16_384;
const sanitizeCache = new Map<string, string>();

export function sanitizeContent(html: string): string {
  if (!html) return '';
  if (html.length <= SANITIZE_CACHE_MAX_LEN) {
    const cached = sanitizeCache.get(html);
    if (cached !== undefined) return cached;
  }
  const clean = sanitizeHtml(html, SANITIZE_OPTIONS);
  if (html.length <= SANITIZE_CACHE_MAX_LEN) {
    if (sanitizeCache.size >= SANITIZE_CACHE_MAX) {
      let dropped = 0;
      for (const key of sanitizeCache.keys()) {
        sanitizeCache.delete(key);
        dropped += 1;
        if (dropped >= SANITIZE_CACHE_PRUNE) break;
      }
    }
    sanitizeCache.set(html, clean);
  }
  return clean;
}

export function markdownToHtml(markdown: string): string {
  const rendered = marked.parse(markdown, { async: false, breaks: true, gfm: true });
  return sanitizeContent(String(rendered));
}

export function htmlToPlainText(html: string): string {
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
      { selector: 'img', format: 'skip' },
    ],
  }).replace(/\u00a0/g, ' ').trim();
}

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}
