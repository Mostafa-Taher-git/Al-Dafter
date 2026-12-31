import { isBlockedEmoji } from '../../../shared/emoji-filter.js';
import type { NewBlockInput } from '../../../shared/types.js';
import { blockNoteToBlockRecords } from './blocknote-persistence.js';
import { safeCodeLanguage } from './code-languages.js';

/**
 * Obsidian-aware Markdown → BlockNote partial-block parser for clipboard paste
 * and file/vault import.
 *
 * Handles full `.md` files from Obsidian, Notion, VS Code, GitHub, or any text
 * editor cleanly and deterministically without ever throwing on unrecognized
 * code-block languages, YAML frontmatter, Obsidian callouts, highlights,
 * wikilinks, embedded attachments, footnotes, partial tasks, ordered list starts,
 * Mermaid diagrams, KaTeX math blocks, RTL HTML wrappers, or tables.
 */

export interface PastePageRef {
  id: string;
  title: string;
  icon?: string;
  /** Optional relative vault path (without extension) and YAML frontmatter aliases for wikilink lookup. */
  path?: string;
  aliases?: string[];
}

export interface ResolvedAttachment {
  kind: 'image' | 'audio' | 'video' | 'file';
  url: string;
  name: string;
  mime?: string;
  size?: number;
}

export interface FrontmatterData {
  title: string | null;
  aliases: string[];
  tags: string[];
  properties: Record<string, string>;
}

export interface RichMarkdownParseOptions {
  /** Resolve local attachment targets like `![[photo.png]]` or `![alt](./doc.pdf)` in place. */
  resolveAttachment?: (target: string) => ResolvedAttachment | null;
  /** When true, render non-title YAML frontmatter properties/tags as a compact metadata callout. */
  includeFrontmatterSummary?: boolean;
  /** Optional counter callback fired when an internal page link resolves to a workspace page. */
  onResolvedLink?: () => void;
}

export interface ParsedPasteBlock {
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: ParsedPasteBlock[];
}

export interface RichMarkdownParseResult {
  title: string | null;
  blocks: ParsedPasteBlock[];
  hadFrontmatter: boolean;
  frontmatter: FrontmatterData;
}

interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  textColor?: string;
  backgroundColor?: string;
}

type InlineNode = Record<string, unknown>;

const CALLOUT_MAP: Record<string, { icon: string; color: string; defaultTitle: string }> = {
  note: { icon: '📝', color: 'blue', defaultTitle: 'Note' },
  info: { icon: 'ℹ️', color: 'blue', defaultTitle: 'Info' },
  todo: { icon: '☑️', color: 'blue', defaultTitle: 'To-do' },
  abstract: { icon: '📋', color: 'blue', defaultTitle: 'Abstract' },
  summary: { icon: '📋', color: 'blue', defaultTitle: 'Summary' },
  tldr: { icon: '📋', color: 'blue', defaultTitle: 'TL;DR' },
  tip: { icon: '💡', color: 'green', defaultTitle: 'Tip' },
  hint: { icon: '💡', color: 'green', defaultTitle: 'Hint' },
  important: { icon: '🔥', color: 'purple', defaultTitle: 'Important' },
  success: { icon: '✅', color: 'green', defaultTitle: 'Success' },
  check: { icon: '✅', color: 'green', defaultTitle: 'Done' },
  done: { icon: '✅', color: 'green', defaultTitle: 'Done' },
  question: { icon: '❓', color: 'yellow', defaultTitle: 'Question' },
  help: { icon: '❓', color: 'yellow', defaultTitle: 'Help' },
  faq: { icon: '❓', color: 'yellow', defaultTitle: 'FAQ' },
  warning: { icon: '⚠️', color: 'orange', defaultTitle: 'Warning' },
  caution: { icon: '⚠️', color: 'orange', defaultTitle: 'Caution' },
  attention: { icon: '⚠️', color: 'orange', defaultTitle: 'Attention' },
  failure: { icon: '❌', color: 'red', defaultTitle: 'Failure' },
  fail: { icon: '❌', color: 'red', defaultTitle: 'Fail' },
  missing: { icon: '❌', color: 'red', defaultTitle: 'Missing' },
  danger: { icon: '🔥', color: 'red', defaultTitle: 'Danger' },
  error: { icon: '❌', color: 'red', defaultTitle: 'Error' },
  bug: { icon: '🐛', color: 'red', defaultTitle: 'Bug' },
  example: { icon: '📌', color: 'purple', defaultTitle: 'Example' },
  quote: { icon: '💬', color: 'gray', defaultTitle: 'Quote' },
  cite: { icon: '💬', color: 'gray', defaultTitle: 'Quote' },
};

function safeCalloutIcon(icon: string): string {
  return isBlockedEmoji(icon) ? '💡' : icon;
}

function safeHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(https?:|mailto:|#)/i.test(trimmed)) return trimmed;
  return null;
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function stripYamlQuotes(value: string): string {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

function parseYamlInlineList(raw: string): string[] {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((item) => stripYamlQuotes(item)).filter(Boolean);
}

/** Parse YAML frontmatter block cleanly into title, aliases, tags, and remaining key/value properties. */
export function parseYamlFrontmatter(source: string): {
  body: string;
  hadFrontmatter: boolean;
  frontmatter: FrontmatterData;
} {
  const empty: FrontmatterData = { title: null, aliases: [], tags: [], properties: {} };
  const match = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source);
  if (!match) return { body: source, hadFrontmatter: false, frontmatter: empty };
  const yaml = match[1] ?? '';
  const rawLines = yaml.split('\n');
  const trimmedLines = rawLines.map((line) => line.trim()).filter(Boolean);
  // Guard against a standalone horizontal rule followed later by another horizontal rule:
  // real YAML frontmatter has at least one `key:` entry and no markdown heading lines.
  const looksLikeYaml = trimmedLines.length > 0
    && trimmedLines.some((line) => /^[A-Za-z0-9_\u0600-\u06FF-]+\s*:/.test(line))
    && !trimmedLines.some((line) => /^#{1,6}\s/.test(line));
  if (!looksLikeYaml) return { body: source, hadFrontmatter: false, frontmatter: empty };

  let title: string | null = null;
  const aliases: string[] = [];
  const tags: string[] = [];
  const properties: Record<string, string> = {};
  let currentListKey: string | null = null;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const listItemMatch = /^-\s+(.+)$/.exec(trimmed);
    if (listItemMatch && currentListKey) {
      const value = stripYamlQuotes(listItemMatch[1]!);
      if (value) {
        if (currentListKey === 'aliases' || currentListKey === 'alias') aliases.push(value);
        else if (currentListKey === 'tags' || currentListKey === 'tag') tags.push(value.replace(/^#/, ''));
        else properties[currentListKey] = properties[currentListKey] ? `${properties[currentListKey]}, ${value}` : value;
      }
      continue;
    }
    const kvMatch = /^([A-Za-z0-9_\u0600-\u06FF-]+)\s*:\s*(.*)$/.exec(trimmed);
    if (!kvMatch) {
      currentListKey = null;
      continue;
    }
    const rawKey = kvMatch[1]!;
    const key = rawKey.toLowerCase();
    const rawVal = (kvMatch[2] ?? '').trim();
    if (!rawVal) {
      currentListKey = key;
      continue;
    }
    currentListKey = null;
    if (key === 'title') {
      const cleaned = stripYamlQuotes(rawVal);
      if (cleaned) title = cleaned.slice(0, 500);
    } else if (key === 'aliases' || key === 'alias') {
      const items = rawVal.startsWith('[') ? parseYamlInlineList(rawVal) : [stripYamlQuotes(rawVal)];
      for (const item of items) if (item) aliases.push(item);
    } else if (key === 'tags' || key === 'tag') {
      const items = rawVal.startsWith('[') ? parseYamlInlineList(rawVal) : rawVal.split(/[,\s]+/).map(stripYamlQuotes);
      for (const item of items) if (item) tags.push(item.replace(/^#/, ''));
    } else {
      const cleaned = rawVal.startsWith('[') ? parseYamlInlineList(rawVal).join(', ') : stripYamlQuotes(rawVal);
      if (cleaned) properties[rawKey] = cleaned;
    }
  }

  return {
    body: source.slice(match[0].length),
    hadFrontmatter: true,
    frontmatter: {
      title,
      aliases: Array.from(new Set(aliases)),
      tags: Array.from(new Set(tags)),
      properties,
    },
  };
}

function stripMarkdownCommentsOutsideCode(source: string): string {
  const lines = source.split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inComment = false;

  for (const line of lines) {
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch && !inComment) {
      const seq = fenceMatch[1]!;
      if (!inFence) {
        inFence = true;
        fenceChar = seq[0]!;
        fenceLen = seq.length;
      } else if (seq[0] === fenceChar && seq.length >= fenceLen && /^[ \t]*$/.test(line.slice(fenceMatch[0].length))) {
        inFence = false;
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (inComment) {
      const closeIdx = line.indexOf('%%');
      if (closeIdx !== -1) {
        inComment = false;
        const rest = line.slice(closeIdx + 2);
        if (rest.trim()) out.push(rest);
      }
      continue;
    }
    // Strip inline %%...%% comments while leaving code spans intact.
    let cleaned = line.replace(/%%[^%\n]*%%/g, '');
    const openIdx = cleaned.indexOf('%%');
    if (openIdx !== -1) {
      inComment = true;
      cleaned = cleaned.slice(0, openIdx);
      if (cleaned.trim()) out.push(cleaned);
      continue;
    }
    out.push(cleaned);
  }
  return out.join('\n');
}

function normalizeLookupKey(raw: string): string {
  let decoded = raw.trim();
  try { decoded = decodeURIComponent(decoded); } catch { /* ignore invalid % escapes */ }
  return decoded
    .replace(/^\.?\//, '')
    .replace(/\.(md|markdown|html|htm|txt)$/i, '')
    .trim()
    .toLowerCase();
}

function buildPageLookup(pages: readonly PastePageRef[]): Map<string, PastePageRef> {
  const map = new Map<string, PastePageRef>();
  const register = (key: string | undefined, page: PastePageRef): void => {
    if (!key) return;
    const normalized = normalizeLookupKey(key);
    if (normalized && !map.has(normalized)) map.set(normalized, page);
  };
  for (const page of pages) {
    register(page.path, page);
    register(page.title, page);
    if (page.path) {
      const stem = page.path.split('/').pop();
      register(stem, page);
    }
    for (const alias of page.aliases ?? []) register(alias, page);
  }
  return map;
}

function lookupPageTarget(rawTarget: string, pageLookup: Map<string, PastePageRef>): PastePageRef | undefined {
  const clean = rawTarget.split('#')[0]?.split('^')[0]?.trim() ?? '';
  if (!clean) return undefined;
  const direct = pageLookup.get(normalizeLookupKey(clean));
  if (direct) return direct;
  const stem = clean.split('/').pop()?.trim();
  if (stem) return pageLookup.get(normalizeLookupKey(stem));
  return undefined;
}

function extractFootnotesOutsideCode(source: string): {
  body: string;
  footnotes: Array<{ id: string; text: string }>;
} {
  const lines = source.split('\n');
  const out: string[] = [];
  const footnotes: Array<{ id: string; text: string }> = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const seq = fenceMatch[1]!;
      if (!inFence) {
        inFence = true;
        fenceChar = seq[0]!;
        fenceLen = seq.length;
      } else if (seq[0] === fenceChar && seq.length >= fenceLen && /^[ \t]*$/.test(line.slice(fenceMatch[0].length))) {
        inFence = false;
      }
      out.push(line);
      i += 1;
      continue;
    }
    if (!inFence) {
      const fnMatch = /^\[\^([^\]\s]+)\]:[ \t]+(.*)$/.exec(line);
      if (fnMatch) {
        const fnId = fnMatch[1]!;
        const fnLines: string[] = [fnMatch[2] ?? ''];
        i += 1;
        while (i < lines.length && /^(?:[ ]{2,}|\t)/.test(lines[i]!)) {
          fnLines.push(lines[i]!.trim());
          i += 1;
        }
        footnotes.push({ id: fnId, text: fnLines.join(' ').trim() });
        continue;
      }
    }
    out.push(line);
    i += 1;
  }
  return { body: out.join('\n'), footnotes };
}

function pushStyledText(out: InlineNode[], text: string, styles: InlineStyle): void {
  if (!text) return;
  const clean: Record<string, string | boolean> = {};
  if (styles.bold) clean.bold = true;
  if (styles.italic) clean.italic = true;
  if (styles.underline) clean.underline = true;
  if (styles.strike) clean.strike = true;
  if (styles.code) clean.code = true;
  if (styles.backgroundColor) clean.backgroundColor = styles.backgroundColor;
  const prev = out[out.length - 1];
  if (
    prev
    && prev.type === 'text'
    && typeof prev.text === 'string'
    && JSON.stringify(prev.styles ?? {}) === JSON.stringify(clean)
  ) {
    prev.text += text;
    return;
  }
  out.push({ type: 'text', text, styles: clean });
}

function findMatchingClosing(text: string, start: number, marker: string): number {
  let cursor = start;
  while (cursor < text.length) {
    if (text[cursor] === '\\') { cursor += 2; continue; }
    if (text[cursor] === '`') {
      let ticks = 1;
      while (text[cursor + ticks] === '`') ticks += 1;
      const close = text.indexOf('`'.repeat(ticks), cursor + ticks);
      if (close !== -1) { cursor = close + ticks; continue; }
    }
    if (text.startsWith(marker, cursor)) {
      if (cursor > start) return cursor;
    }
    cursor += 1;
  }
  return -1;
}

export function parseMarkdownInline(
  raw: string,
  pageLookup: Map<string, PastePageRef>,
  styles: InlineStyle = {},
  options: RichMarkdownParseOptions = {},
): InlineNode[] {
  const text = raw.replace(/<br\s*\/?>/gi, '\n');
  const out: InlineNode[] = [];
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    // Backslash escape
    if (ch === '\\' && i + 1 < text.length && /[\\`*_{}[\]()#+\-.!~=|<>:$]/.test(text[i + 1]!)) {
      pushStyledText(out, text[i + 1]!, styles);
      i += 2;
      continue;
    }

    // Inline code span (`...` or ``...``)
    if (ch === '`') {
      let ticks = 1;
      while (text[i + ticks] === '`') ticks += 1;
      const fence = '`'.repeat(ticks);
      const close = text.indexOf(fence, i + ticks);
      if (close !== -1) {
        let codeText = text.slice(i + ticks, close);
        if (codeText.length >= 2 && codeText.startsWith(' ') && codeText.endsWith(' ') && codeText.trim().length > 0) {
          codeText = codeText.slice(1, -1);
        }
        pushStyledText(out, codeText, { ...styles, code: true });
        i = close + ticks;
        continue;
      }
    }

    // Inline math: $$expr$$ or $expr$ (not currency like "$5 and $10")
    if (ch === '$') {
      if (text[i + 1] === '$') {
        const close = text.indexOf('$$', i + 2);
        if (close !== -1) {
          const expr = text.slice(i + 2, close).trim();
          if (expr && !expr.includes('\n')) {
            out.push({ type: 'inlineEquation', props: { expression: expr } });
            i = close + 2;
            continue;
          }
        }
      } else {
        const nextChar = text[i + 1];
        if (nextChar && nextChar !== ' ' && nextChar !== '\t' && nextChar !== '\n') {
          let close = i + 1;
          while (close < text.length) {
            if (text[close] === '\\') { close += 2; continue; }
            if (text[close] === '\n') { close = -1; break; }
            if (text[close] === '$') break;
            close += 1;
          }
          if (close > i + 1 && close < text.length && text[close - 1] !== ' ' && !/\d/.test(text[close + 1] ?? '')) {
            const expr = text.slice(i + 1, close).trim();
            // Avoid mistaking plain currency amounts like "$50" or "$5 to $10" for math.
            if (expr && !/^\d[\d.,]*$/.test(expr)) {
              out.push({ type: 'inlineEquation', props: { expression: expr } });
              i = close + 1;
              continue;
            }
          }
        }
      }
    }

    // Obsidian wikilink / embed: ![[Page|Alias]] or [[Folder/Page#Heading|Alias]]
    if ((ch === '!' && text.startsWith('![[', i)) || text.startsWith('[[', i)) {
      const isEmbed = ch === '!';
      const start = i + (isEmbed ? 3 : 2);
      const close = text.indexOf(']]', start);
      if (close !== -1 && !text.slice(start, close).includes('\n')) {
        const inner = text.slice(start, close).trim();
        const [rawTarget = '', rawAlias = ''] = inner.split('|');
        const targetPart = rawTarget.split('#')[0]?.split('^')[0]?.trim() ?? '';
        const alias = rawAlias.trim();
        const displayDefault = targetPart.split('/').pop()?.trim() || targetPart || inner;
        const matched = targetPart ? lookupPageTarget(targetPart, pageLookup) : undefined;
        if (matched) {
          options.onResolvedLink?.();
          out.push({
            type: 'pageLink',
            props: {
              pageId: matched.id,
              title: alias || displayDefault || matched.title,
              icon: matched.icon ?? '',
            },
          });
        } else {
          // Preserve exact author casing (e.g. [[Alpha]] -> "Alpha", never lowercased).
          const fallbackLabel = alias || displayDefault;
          pushStyledText(out, fallbackLabel, styles);
        }
        i = close + 2;
        continue;
      }
    }

    // Footnote reference [^1]
    if (ch === '[' && text[i + 1] === '^') {
      const fnEnd = text.indexOf(']', i + 2);
      if (fnEnd !== -1 && text[fnEnd + 1] !== ':' && !/[\s\n]/.test(text.slice(i + 2, fnEnd))) {
        const label = text.slice(i + 2, fnEnd);
        pushStyledText(out, `[${label}]`, { ...styles, italic: true });
        i = fnEnd + 1;
        continue;
      }
    }

    // Inline image ![alt](url) -> keep readable link/alt inline
    if (ch === '!' && text[i + 1] === '[') {
      const altEnd = text.indexOf(']', i + 2);
      if (altEnd !== -1 && text[altEnd + 1] === '(') {
        const urlEnd = text.indexOf(')', altEnd + 2);
        if (urlEnd !== -1) {
          const alt = text.slice(i + 2, altEnd).trim();
          const href = safeHref(text.slice(altEnd + 2, urlEnd).split(/\s+/)[0] ?? '');
          if (href) {
            out.push({ type: 'link', href, content: [{ type: 'text', text: alt || href, styles: {} }] });
          } else if (alt) {
            pushStyledText(out, alt, styles);
          }
          i = urlEnd + 1;
          continue;
        }
      }
    }

    // Markdown link [label](url)
    if (ch === '[') {
      const closeBracket = findMatchingClosing(text, i + 1, ']');
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        let parenDepth = 1;
        let urlEnd = closeBracket + 2;
        while (urlEnd < text.length && parenDepth > 0) {
          if (text[urlEnd] === '\\') { urlEnd += 2; continue; }
          if (text[urlEnd] === '(') parenDepth += 1;
          else if (text[urlEnd] === ')') parenDepth -= 1;
          if (parenDepth > 0) urlEnd += 1;
        }
        if (parenDepth === 0) {
          const label = text.slice(i + 1, closeBracket);
          const rawUrl = text.slice(closeBracket + 2, urlEnd).trim().replace(/^<(.+)>$/, '$1').split(/\s+/)[0] ?? '';
          // Resolve local markdown/HTML relative links against imported vault pages.
          if (!/^[a-z][a-z0-9+.-]*:/i.test(rawUrl) && !rawUrl.startsWith('#')) {
            const matchedPage = lookupPageTarget(rawUrl, pageLookup);
            if (matchedPage) {
              options.onResolvedLink?.();
              out.push({
                type: 'pageLink',
                props: {
                  pageId: matchedPage.id,
                  title: label.trim() || matchedPage.title,
                  icon: matchedPage.icon ?? '',
                },
              });
              i = urlEnd + 1;
              continue;
            }
          }
          const href = safeHref(rawUrl);
          if (href) {
            const inner = parseMarkdownInline(label, pageLookup, styles, options);
            // BlockNote links hold StyledText items only (flatten nested custom inline nodes).
            const linkText = inner.filter((node) => node.type === 'text');
            out.push({
              type: 'link',
              href,
              content: linkText.length > 0 ? linkText : [{ type: 'text', text: label || href, styles: {} }],
            });
            i = urlEnd + 1;
            continue;
          }
          if (/^[a-z][a-z0-9+.-]*:/i.test(rawUrl)) {
            out.push(...parseMarkdownInline(label, pageLookup, styles, options));
            i = urlEnd + 1;
            continue;
          }
        }
      }
    }

    // Autolink <https://...> and inline HTML formatting tags via sticky /y regexes (O(1), zero text.slice(i) copies).
    if (ch === '<') {
      RE_INLINE_AUTOLINK.lastIndex = i;
      const autoMatch = RE_INLINE_AUTOLINK.exec(text);
      if (autoMatch?.[1]) {
        out.push({ type: 'link', href: autoMatch[1], content: [{ type: 'text', text: autoMatch[1], styles: {} }] });
        i += autoMatch[0].length;
        continue;
      }
      RE_INLINE_TAG.lastIndex = i;
      const tagMatch = RE_INLINE_TAG.exec(text);
      if (tagMatch) {
        const tag = tagMatch[1]!.toLowerCase();
        const inner = tagMatch[2] ?? '';
        const delta: InlineStyle = tag === 'u' ? { underline: true }
          : tag === 'mark' ? { backgroundColor: 'yellow' }
            : tag === 'strong' || tag === 'b' ? { bold: true }
              : tag === 'em' || tag === 'i' ? { italic: true }
                : tag === 's' || tag === 'del' ? { strike: true }
                  : tag === 'code' ? { code: true }
                    : {};
        out.push(...parseMarkdownInline(inner, pageLookup, { ...styles, ...delta }, options));
        i += tagMatch[0].length;
        continue;
      }
      RE_INLINE_ANCHOR.lastIndex = i;
      const aMatch = RE_INLINE_ANCHOR.exec(text);
      if (aMatch) {
        const href = safeHref(aMatch[1] ?? '');
        const label = decodeBasicEntities((aMatch[2] ?? '').replace(/<[^>]+>/g, ''));
        if (href) {
          out.push({ type: 'link', href, content: [{ type: 'text', text: label || href, styles: {} }] });
        } else {
          pushStyledText(out, label, styles);
        }
        i += aMatch[0].length;
        continue;
      }
      RE_INLINE_SPAN.lastIndex = i;
      const spanMatch = RE_INLINE_SPAN.exec(text);
      if (spanMatch) {
        out.push(...parseMarkdownInline(spanMatch[1] ?? '', pageLookup, styles, options));
        i += spanMatch[0].length;
        continue;
      }
    }

    // Obsidian highlight ==text==
    if (text.startsWith('==', i) && text[i + 2] !== '=') {
      const close = findMatchingClosing(text, i + 2, '==');
      if (close !== -1) {
        out.push(...parseMarkdownInline(text.slice(i + 2, close), pageLookup, { ...styles, backgroundColor: 'yellow' }));
        i = close + 2;
        continue;
      }
    }

    // Strikethrough ~~text~~
    if (text.startsWith('~~', i) && text[i + 2] !== '~') {
      const close = findMatchingClosing(text, i + 2, '~~');
      if (close !== -1) {
        out.push(...parseMarkdownInline(text.slice(i + 2, close), pageLookup, { ...styles, strike: true }));
        i = close + 2;
        continue;
      }
    }

    // Bold + italic ***text*** or ___text___
    if (text.startsWith('***', i) || text.startsWith('___', i)) {
      const marker = text.slice(i, i + 3);
      const close = findMatchingClosing(text, i + 3, marker);
      if (close !== -1) {
        out.push(...parseMarkdownInline(text.slice(i + 3, close), pageLookup, { ...styles, bold: true, italic: true }));
        i = close + 3;
        continue;
      }
    }

    // Bold **text** or __text__
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      const marker = text.slice(i, i + 2);
      // Do not treat mid-word snake_case__vars as bold
      const wordBoundaryOk = marker === '**' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]!);
      if (wordBoundaryOk) {
        const close = findMatchingClosing(text, i + 2, marker);
        if (close !== -1) {
          out.push(...parseMarkdownInline(text.slice(i + 2, close), pageLookup, { ...styles, bold: true }));
          i = close + 2;
          continue;
        }
      }
    }

    // Italic *text* or _text_
    if ((ch === '*' || ch === '_') && text[i + 1] !== ch && text[i + 1] !== ' ') {
      const wordBoundaryOk = ch === '*' || i === 0 || !/[A-Za-z0-9]/.test(text[i - 1]!);
      if (wordBoundaryOk) {
        const close = findMatchingClosing(text, i + 1, ch);
        if (close !== -1 && text[close - 1] !== ' ' && (ch === '*' || !/[A-Za-z0-9]/.test(text[close + 1] ?? ''))) {
          out.push(...parseMarkdownInline(text.slice(i + 1, close), pageLookup, { ...styles, italic: true }));
          i = close + 1;
          continue;
        }
      }
    }

    // Bare URL https://...
    if ((ch === 'h' || ch === 'H') && (i === 0 || /[\s([{-]/.test(text[i - 1]!))) {
      const urlMatch = /^https?:\/\/[^\s<>()]+/i.exec(text.slice(i));
      if (urlMatch?.[0]) {
        const cleaned = urlMatch[0].replace(/[.,;:!?]+$/, '');
        if (cleaned.length > 8) {
          out.push({ type: 'link', href: cleaned, content: [{ type: 'text', text: cleaned, styles: {} }] });
          i += cleaned.length;
          continue;
        }
      }
    }

    pushStyledText(out, ch, styles);
    i += 1;
  }

  return out;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);
  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i]!;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') && !trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, '')));
}

function parseTableAlignments(line: string): Array<'left' | 'center' | 'right'> {
  return splitTableRow(line).map((cell) => {
    const clean = cell.replace(/\s+/g, '');
    if (clean.startsWith(':') && clean.endsWith(':')) return 'center';
    if (clean.endsWith(':')) return 'right';
    return 'left';
  });
}

function isHorizontalRule(line: string): boolean {
  return /^[ \t]{0,3}(?:(\*[ \t]*){3,}|(-[ \t]*){3,}|(_[ \t]*){3,})$/.test(line);
}

function isFenceStart(line: string): { char: string; len: number; lang: string } | null {
  const match = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/.exec(line);
  if (!match) return null;
  const seq = match[1]!;
  const info = (match[2] ?? '').trim();
  // Backtick fences cannot contain backticks in their info string (CommonMark).
  if (seq[0] === '`' && info.includes('`')) return null;
  return { char: seq[0]!, len: seq.length, lang: info.split(/\s+/)[0] ?? '' };
}

interface ParsedListMatch {
  indent: number;
  kind: 'bullet' | 'numbered' | 'checklist';
  checked: boolean;
  start?: number;
  taskStatus?: string;
  text: string;
}

function matchListItem(line: string): ParsedListMatch | null {
  const expanded = line.replace(/\t/g, '  ');
  // Support standard [ ] / [x] plus Obsidian extended task states ([/], [-], [>], [!], [?]).
  const taskMatch = /^([ ]*)[-*+][ ]+\[([ xX/\->!?])\][ ]+(.*)$/.exec(expanded);
  if (taskMatch) {
    const marker = taskMatch[2]!;
    const rawText = taskMatch[3] ?? '';
    const checked = marker.toLowerCase() === 'x';
    const prefix = marker === '/' ? '◐ '
      : marker === '-' ? '✕ '
        : marker === '>' ? '→ '
          : marker === '!' ? '! '
            : marker === '?' ? '? '
              : '';
    return {
      indent: taskMatch[1]!.length,
      kind: 'checklist',
      checked,
      taskStatus: marker,
      text: prefix ? `${prefix}${rawText}` : rawText,
    };
  }
  const bulletMatch = /^([ ]*)[-*+][ ]+(.*)$/.exec(expanded);
  if (bulletMatch) {
    return {
      indent: bulletMatch[1]!.length,
      kind: 'bullet',
      checked: false,
      text: bulletMatch[2] ?? '',
    };
  }
  const numMatch = /^([ ]*)(\d+)[.)][ ]+(.*)$/.exec(expanded);
  if (numMatch) {
    return {
      indent: numMatch[1]!.length,
      kind: 'numbered',
      checked: false,
      start: Number.parseInt(numMatch[2]!, 10),
      text: numMatch[3] ?? '',
    };
  }
  return null;
}

function attachmentToBlock(attachment: ResolvedAttachment, captionOrSize = ''): ParsedPasteBlock {
  const widthNum = /^\d{2,4}(?:x\d{2,4})?$/i.test(captionOrSize.trim())
    ? Number.parseInt(captionOrSize.trim().split(/x/i)[0]!, 10)
    : undefined;
  const caption = widthNum ? '' : captionOrSize.trim();
  if (attachment.kind === 'image') {
    return {
      type: 'image',
      props: {
        url: attachment.url,
        name: attachment.name,
        caption,
        ...(widthNum && widthNum >= 60 && widthNum <= 1600 ? { previewWidth: widthNum } : {}),
      },
    };
  }
  if (attachment.kind === 'audio') {
    return { type: 'audio', props: { url: attachment.url, caption: caption || attachment.name } };
  }
  if (attachment.kind === 'video') {
    return { type: 'video', props: { url: attachment.url, caption: caption || attachment.name } };
  }
  return {
    type: 'file',
    props: {
      url: attachment.url,
      name: attachment.name,
      caption,
      displayMode: 'inline',
      ...(attachment.mime ? { fileMime: attachment.mime } : {}),
      ...(typeof attachment.size === 'number' ? { fileSize: attachment.size } : {}),
    },
  };
}

function unwrapContainerHtmlTags(source: string): string {
  // Many Arabic Obsidian notes wrap sections in `<div dir="rtl">...</div>` or `<p dir="rtl">...`.
  return source
    .replace(/<\/?(?:div|section|article|main|header|footer)\b[^>]*>/gi, '\n')
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n');
}

function parseBlockLines(
  lines: string[],
  pageLookup: Map<string, PastePageRef>,
  options: RichMarkdownParseOptions = {},
): ParsedPasteBlock[] {
  const blocks: ParsedPasteBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. HTML <details><summary>...</summary>...</details> -> native toggle block
    if (/^<details\b[^>]*>/i.test(trimmed)) {
      const collected: string[] = [];
      let end = i;
      while (end < lines.length) {
        collected.push(lines[end]!);
        if (/<\/details>/i.test(lines[end]!)) break;
        end += 1;
      }
      const full = collected.join('\n');
      const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(full);
      const summaryText = decodeBasicEntities((summaryMatch?.[1] ?? 'Toggle').replace(/<[^>]+>/g, '')).trim() || 'Toggle';
      const innerRaw = full
        .replace(/^[\s\S]*?<details\b[^>]*>/i, '')
        .replace(/<summary\b[^>]*>[\s\S]*?<\/summary>/i, '')
        .replace(/<\/details>[\s\S]*$/i, '')
        .trim();
      const children = innerRaw ? parseBlockLines(innerRaw.split('\n'), pageLookup, options) : [];
      blocks.push({
        type: 'toggle',
        props: { collapsed: false, headingLevel: 0 },
        content: parseMarkdownInline(summaryText, pageLookup, {}, options),
        ...(children.length > 0 ? { children } : {}),
      });
      i = end + 1;
      continue;
    }

    // 2. Fenced code block (``` or ~~~) -> mermaid block OR crash-safe codeBlock
    const fence = isFenceStart(line);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const candidate = lines[i]!;
        const closeRe = new RegExp(`^[ \\t]{0,3}${fence.char}{${fence.len},}[ \\t]*$`);
        if (closeRe.test(candidate)) {
          i += 1;
          break;
        }
        codeLines.push(candidate);
        i += 1;
      }
      const code = codeLines.join('\n');
      if (fence.lang.toLowerCase() === 'mermaid') {
        blocks.push({ type: 'mermaid', props: { code, preview: true } });
      } else {
        blocks.push({
          type: 'codeBlock',
          props: { language: safeCodeLanguage(fence.lang) },
          content: code,
        });
      }
      continue;
    }

    // 3. Block Math ($$ ... $$ single-line or multi-line)
    if (trimmed.startsWith('$$')) {
      const singleLine = /^\$\$(.+?)\$\$$/.exec(trimmed);
      if (singleLine?.[1]) {
        blocks.push({ type: 'equation', props: { expression: singleLine[1].trim() } });
        i += 1;
        continue;
      }
      if (trimmed === '$$' || /^\$\$[ \t]*$/.test(trimmed)) {
        const mathLines: string[] = [];
        let end = i + 1;
        let closed = false;
        while (end < lines.length) {
          if (lines[end]!.trim() === '$$') {
            closed = true;
            break;
          }
          mathLines.push(lines[end]!);
          end += 1;
        }
        if (closed) {
          blocks.push({ type: 'equation', props: { expression: mathLines.join('\n').trim() } });
          i = end + 1;
          continue;
        }
      }
    }

    // 4. ATX Headings (# .. ######)
    const headingMatch = /^[ \t]{0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*$/.exec(line);
    if (headingMatch) {
      const level = Math.max(1, Math.min(4, headingMatch[1]!.length));
      blocks.push({
        type: 'heading',
        props: { level },
        content: parseMarkdownInline(headingMatch[2]!.trim(), pageLookup, {}, options),
      });
      i += 1;
      continue;
    }

    // 5. Horizontal Rule (--- / *** / ___)
    if (isHorizontalRule(line)) {
      blocks.push({ type: 'divider' });
      i += 1;
      continue;
    }

    // 6. Blockquotes & Obsidian Callouts (> [!type] Title)
    if (/^[ \t]{0,3}>/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^[ \t]{0,3}>/.test(lines[i]!)) {
        quoteLines.push(lines[i]!.replace(/^[ \t]{0,3}>[ ]?/, ''));
        i += 1;
      }
      const firstLine = quoteLines[0] ?? '';
      const calloutMatch = /^\[!([A-Za-z0-9_-]+)\]([+-])?(?:[ \t]+(.*))?$/.exec(firstLine.trim());
      if (calloutMatch) {
        const kindKey = calloutMatch[1]!.toLowerCase();
        const style = CALLOUT_MAP[kindKey] ?? { icon: '💡', color: 'blue', defaultTitle: calloutMatch[1]! };
        const customTitle = (calloutMatch[3] ?? '').trim();
        const headingText = customTitle || style.defaultTitle;
        const bodyLines = quoteLines.slice(1);
        const bodyTrimmed = bodyLines.join('\n').trim();
        const hasComplexBody = bodyLines.some((item) => Boolean(matchListItem(item) || isFenceStart(item) || /^[ \t]{0,3}#{1,6}\s/.test(item)));
        if (hasComplexBody) {
          const children = parseBlockLines(bodyLines, pageLookup, options);
          blocks.push({
            type: 'callout',
            props: { icon: safeCalloutIcon(style.icon), color: style.color },
            content: parseMarkdownInline(`**${headingText}**`, pageLookup, {}, options),
            ...(children.length > 0 ? { children } : {}),
          });
        } else {
          const contentNodes: InlineNode[] = [];
          contentNodes.push(...parseMarkdownInline(headingText, pageLookup, { bold: true }, options));
          if (bodyTrimmed) {
            pushStyledText(contentNodes, '\n', {});
            contentNodes.push(...parseMarkdownInline(bodyTrimmed, pageLookup, {}, options));
          }
          blocks.push({
            type: 'callout',
            props: { icon: safeCalloutIcon(style.icon), color: style.color },
            content: contentNodes,
          });
        }
      } else {
        const quoteText = quoteLines.join('\n').trim();
        blocks.push({
          type: 'quote',
          content: parseMarkdownInline(quoteText, pageLookup, {}, options),
        });
      }
      continue;
    }

    // 7. GFM Table (header + separator + body rows)
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]!)) {
      const headers = splitTableRow(line);
      const alignments = parseTableAlignments(lines[i + 1]!);
      const colCount = Math.max(headers.length, alignments.length);
      const rawRows: string[][] = [headers];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i]!;
        if (!rowLine.trim() || !rowLine.includes('|')) break;
        rawRows.push(splitTableRow(rowLine));
        i += 1;
      }
      const rows = rawRows.slice(0, 200).map((row) => ({
        cells: Array.from({ length: Math.min(60, colCount) }, (_, colIndex) => {
          const cellText = row[colIndex] ?? '';
          const alignment = alignments[colIndex] ?? 'left';
          return {
            type: 'tableCell',
            content: parseMarkdownInline(cellText, pageLookup, {}, options),
            props: { textColor: 'default', backgroundColor: 'default', textAlignment: alignment },
          };
        }),
      }));
      blocks.push({
        type: 'table',
        content: { type: 'tableContent', rows },
      });
      continue;
    }

    // 8a. Standalone Obsidian embedded attachment or page: ![[file.png]] / ![[file.png|300]] / ![[doc.pdf]] / ![[audio.mp3]]
    const standaloneWikiEmbed = /^!\[\[([^\]\n]+)\]\]$/.exec(trimmed);
    if (standaloneWikiEmbed) {
      const inner = standaloneWikiEmbed[1]!.trim();
      const [rawTarget = '', rawAlias = ''] = inner.split('|');
      const target = rawTarget.split('#')[0]?.trim() ?? '';
      const resolved = target && options.resolveAttachment ? options.resolveAttachment(target) : null;
      if (resolved) {
        blocks.push(attachmentToBlock(resolved, rawAlias));
        i += 1;
        continue;
      }
      // Fall through if it's an embedded note `![[OtherPage]]` -> handled cleanly as a pageLink paragraph.
    }

    // 8b. Standalone Markdown Image / Attachment line ![alt](target)
    const standaloneImg = /^!\[([^\]]*)\]\(([^)\n]+?)(?:\s+"[^"]*")?\)$/.exec(trimmed);
    if (standaloneImg) {
      const alt = standaloneImg[1]?.trim() ?? '';
      const rawTarget = (standaloneImg[2] ?? '').trim().replace(/^<(.+)>$/, '$1');
      if (options.resolveAttachment && !/^https?:\/\//i.test(rawTarget)) {
        const resolved = options.resolveAttachment(rawTarget);
        if (resolved) {
          blocks.push(attachmentToBlock(resolved, alt));
          i += 1;
          continue;
        }
      }
      const href = safeHref(rawTarget);
      if (href && /^https?:\/\//i.test(href)) {
        blocks.push({
          type: 'image',
          props: { url: href, caption: alt },
        });
        i += 1;
        continue;
      }
    }

    // 8c. Standalone local file link [label](attachments/doc.pdf)
    const standaloneLink = /^\[([^\]]+)\]\(([^)\n]+?)\)$/.exec(trimmed);
    if (standaloneLink && options.resolveAttachment) {
      const rawTarget = (standaloneLink[2] ?? '').trim().replace(/^<(.+)>$/, '$1');
      if (!/^https?:\/\//i.test(rawTarget) && !rawTarget.startsWith('#')) {
        const resolved = options.resolveAttachment(rawTarget);
        if (resolved) {
          blocks.push(attachmentToBlock(resolved, standaloneLink[1]?.trim() ?? ''));
          i += 1;
          continue;
        }
      }
    }

    // 9. Lists (bulleted, numbered, checklist) with arbitrary nesting
    const firstList = matchListItem(line);
    if (firstList) {
      const stack: Array<{ indent: number; block: ParsedPasteBlock }> = [];
      const roots: ParsedPasteBlock[] = [];
      while (i < lines.length) {
        const current = lines[i]!;
        if (!current.trim()) {
          // Allow single blank line between loose list items ONLY if next item is the same list kind.
          const nextItem = i + 1 < lines.length ? matchListItem(lines[i + 1]!) : null;
          if (nextItem && nextItem.kind === firstList.kind) {
            i += 1;
            continue;
          }
          break;
        }
        const matched = matchListItem(current);
        if (!matched) {
          // Indented continuation line inside the current list item
          if (/^[ \t]{2,}/.test(current) && stack.length > 0) {
            const top = stack[stack.length - 1]!.block;
            const existing = Array.isArray(top.content) ? (top.content as InlineNode[]) : [];
            pushStyledText(existing, '\n', {});
            existing.push(...parseMarkdownInline(current.trim(), pageLookup, {}, options));
            top.content = existing;
            i += 1;
            continue;
          }
          break;
        }
        const block: ParsedPasteBlock = matched.kind === 'checklist'
          ? {
            type: 'checkListItem',
            props: { checked: matched.checked },
            content: parseMarkdownInline(matched.text, pageLookup, matched.taskStatus === '-' ? { strike: true } : {}, options),
          }
          : matched.kind === 'numbered'
            ? {
              type: 'numberedListItem',
              ...(typeof matched.start === 'number' && matched.start > 1 && roots.length === 0 && stack.length === 0 ? { props: { start: matched.start } } : {}),
              content: parseMarkdownInline(matched.text, pageLookup, {}, options),
            }
            : { type: 'bulletListItem', content: parseMarkdownInline(matched.text, pageLookup, {}, options) };
        while (stack.length > 0 && stack[stack.length - 1]!.indent >= matched.indent) {
          stack.pop();
        }
        if (stack.length > 0) {
          const parent = stack[stack.length - 1]!.block;
          parent.children = parent.children ?? [];
          parent.children.push(block);
        } else {
          roots.push(block);
        }
        stack.push({ indent: matched.indent, block });
        i += 1;
      }
      blocks.push(...roots);
      continue;
    }

    // 10. Setext heading (line followed by === or ---)
    if (i + 1 < lines.length && /^[ \t]{0,3}(=+|-+)[ \t]*$/.test(lines[i + 1]!)) {
      const marker = lines[i + 1]!.trim()[0]!;
      blocks.push({
        type: 'heading',
        props: { level: marker === '=' ? 1 : 2 },
        content: parseMarkdownInline(trimmed, pageLookup, {}, options),
      });
      i += 2;
      continue;
    }

    // 11. Paragraph (collect consecutive plain text lines until blank line or block boundary)
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length) {
      const next = lines[i]!;
      const nextTrimmed = next.trim();
      if (
        !nextTrimmed
        || isFenceStart(next)
        || isHorizontalRule(next)
        || /^[ \t]{0,3}#{1,6}[ \t]+/.test(next)
        || /^[ \t]{0,3}>/.test(next)
        || /^<details\b/i.test(nextTrimmed)
        || nextTrimmed.startsWith('$$')
        || /^!\[\[[^\]\n]+\]\]$/.test(nextTrimmed)
        || /^!\[[^\]]*\]\([^)\n]+\)$/.test(nextTrimmed)
        || Boolean(matchListItem(next))
        || (nextTrimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]!))
      ) {
        break;
      }
      paraLines.push(next);
      i += 1;
    }
    const paraText = paraLines.map((item) => item.replace(/[ \t]+$/, '')).join('\n').trim();
    if (paraText) {
      blocks.push({
        type: 'paragraph',
        content: parseMarkdownInline(paraText, pageLookup, {}, options),
      });
    }
  }

  return blocks;
}

/**
 * Parse full Obsidian / GFM Markdown text into BlockNote partial blocks.
 */
export function parseRichMarkdownToBlocks(
  markdown: string,
  pages: readonly PastePageRef[] = [],
  options: RichMarkdownParseOptions = {},
): RichMarkdownParseResult {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const { body: withoutFrontmatter, hadFrontmatter, frontmatter } = parseYamlFrontmatter(normalized);
  const withoutComments = stripMarkdownCommentsOutsideCode(withoutFrontmatter);
  const { body: withoutFootnotes, footnotes } = extractFootnotesOutsideCode(withoutComments);
  const unwrapped = unwrapContainerHtmlTags(withoutFootnotes);
  const pageLookup = buildPageLookup(pages);
  const blocks = parseBlockLines(unwrapped.split('\n'), pageLookup, options);

  // Optionally preserve non-title YAML frontmatter properties & tags as a compact metadata callout.
  if (options.includeFrontmatterSummary && hadFrontmatter) {
    const metaParts: string[] = [];
    if (frontmatter.tags.length > 0) metaParts.push(`Tags: ${frontmatter.tags.map((t) => `#${t}`).join(' ')}`);
    if (frontmatter.aliases.length > 0) metaParts.push(`Aliases: ${frontmatter.aliases.join(', ')}`);
    for (const [k, v] of Object.entries(frontmatter.properties)) {
      metaParts.push(`${k}: ${v}`);
    }
    if (metaParts.length > 0) {
      blocks.unshift({
        type: 'callout',
        props: { icon: '🏷️', color: 'gray' },
        content: parseMarkdownInline(metaParts.join(' · '), pageLookup, {}, options),
      });
    }
  }

  // Append footnote definitions cleanly at the bottom of the document.
  if (footnotes.length > 0) {
    blocks.push({ type: 'divider' });
    for (const fn of footnotes) {
      const nodes: InlineNode[] = [];
      pushStyledText(nodes, `[${fn.id}]`, { bold: true });
      pushStyledText(nodes, ' ', {});
      nodes.push(...parseMarkdownInline(fn.text, pageLookup, {}, options));
      blocks.push({ type: 'paragraph', content: nodes });
    }
  }

  let derivedTitle = frontmatter.title;
  if (!derivedTitle && blocks[0]?.type === 'heading' && blocks[0].props?.level === 1 && Array.isArray(blocks[0].content)) {
    const h1Text = (blocks[0].content as InlineNode[])
      .map((item) => typeof item.text === 'string' ? item.text : '')
      .join('')
      .trim();
    if (h1Text) derivedTitle = h1Text.slice(0, 500);
  }

  return { title: derivedTitle, blocks: sanitizePasteBlocks(blocks), hadFrontmatter, frontmatter };
}

interface NumberedImportBlock {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content: unknown;
  children: NumberedImportBlock[];
}

/** Convert parsed Obsidian/BlockNote partial blocks directly into vault NewBlockInput records. */
export function parsedPasteBlocksToNewBlocks(blocks: ParsedPasteBlock[]): NewBlockInput[] {
  let seq = 0;
  const assignIds = (items: ParsedPasteBlock[]): NumberedImportBlock[] =>
    items.map((item) => ({
      id: `imp-${++seq}`,
      type: item.type,
      props: item.props ?? {},
      content: item.content ?? [],
      children: item.children ? assignIds(item.children) : [],
    }));
  return blockNoteToBlockRecords(assignIds(blocks), 'import');
}

/**
 * Decide whether clipboard plain text should go through our Obsidian Markdown
 * paste pipeline rather than plain inline text or HTML paste.
 */
export function shouldUseRichMarkdownPaste(plainText: string, htmlText = ''): boolean {
  const text = plainText.replace(/\r\n?/g, '\n');
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Standalone URLs belong to the Notion "Paste as" menu.
  if (/^https?:\/\/\S+$/i.test(trimmed)) return false;

  const hasMarkdownSignals = (
    /^---[ \t]*\n[\s\S]+?\n---/m.test(text)
    || /^[ \t]{0,3}#{1,6}[ \t]+\S/m.test(text)
    || /^[ \t]{0,3}(`{3,}|~{3,})/m.test(text)
    || /^[ \t]{0,3}>\s*\[![A-Za-z0-9_-]+\]/m.test(text)
    || /^[ \t]{0,3}>\s+\S/m.test(text)
    || /^[ \t]*[-*+][ ]+\[[ xX]\][ ]+/m.test(text)
    || /^[ \t]*[-*+][ ]+\S/m.test(text)
    || /^[ \t]*\d+[.)][ ]+\S/m.test(text)
    || /\n\|[^\n]+\|\n\|[ \t:|-]+\|/m.test(`\n${text}`)
    || /\$\$[\s\S]+?\$\$/.test(text)
    || /==[^\s=][^=\n]*==/.test(text)
    || /\[\[[^\]\n]+\]\]/.test(text)
    || /\*\*[^*\n]+\*\*/.test(text)
    || /~~[^~\n]+~~/.test(text)
    || /\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)/.test(text)
    || /<details\b/i.test(text)
  );

  // If clipboard has rich non-editor HTML (e.g., copied from a web browser article),
  // only override HTML when plain text itself is genuine Markdown (or CodeMirror HTML from Obsidian).
  const isCodeMirrorOrEditorHtml = /cm-line|cm-content|view-lines|markdown-source-view|obsidian/i.test(htmlText);
  if (htmlText.trim() && !isCodeMirrorOrEditorHtml) {
    return hasMarkdownSignals;
  }

  // No HTML (standard Obsidian Ctrl+C / VS Code / Notepad) or CodeMirror HTML:
  // handle any Markdown OR multi-line document cleanly through our parser.
  return hasMarkdownSignals || trimmed.includes('\n');
}

/**
 * Detect structured Notion / rich multi-block HTML clipboard payloads that should
 * be converted through our faithful HTML → BlockNote parser instead of ProseMirror's
 * generic HTML fallback (which flattens headings into inline text or drops callouts/toggles).
 */
export function shouldUseRichHtmlPaste(htmlText: string): boolean {
  const html = htmlText.trim();
  if (!html) return false;
  if (/data-block-id|notion-page-content|notion-selectable|to-do-list|class=["'][^"']*callout/i.test(html)) {
    return true;
  }
  return /<(?:h[1-6]|details|aside|blockquote|pre|table|hr|ul|ol)\b/i.test(html);
}

const HTML_BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'details', 'div', 'dl', 'fieldset', 'figcaption',
  'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main',
  'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'ul',
]);

function pushHtmlText(output: InlineNode[], text: string, style: InlineStyle): void {
  if (!text) return;
  const clean: Record<string, string | boolean> = {};
  if (style.bold) clean.bold = true;
  if (style.italic) clean.italic = true;
  if (style.underline) clean.underline = true;
  if (style.strike) clean.strike = true;
  if (style.code) clean.code = true;
  if (style.backgroundColor) clean.backgroundColor = style.backgroundColor;
  output.push({ type: 'text', text, styles: clean });
}

function parseDomInlineNodes(nodes: Node[], baseStyle: InlineStyle = {}): InlineNode[] {
  const out: InlineNode[] = [];
  for (const node of nodes) {
    if (node.nodeType === 3) {
      const raw = (node.textContent ?? '').replace(/\r\n?/g, '\n');
      // Collapse pure formatting whitespace between block HTML tags while keeping real spaces.
      const normalized = raw.replace(/\s*\n\s*/g, ' ');
      if (normalized) pushHtmlText(out, normalized, baseStyle);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'meta' || tag === 'title') continue;
    if (tag === 'input' && (el.getAttribute('type') ?? '').toLowerCase() === 'checkbox') continue;
    if (tag === 'br') {
      pushHtmlText(out, '\n', baseStyle);
      continue;
    }
    if (tag === 'a') {
      const href = safeHref(el.getAttribute('href') ?? '');
      const inner = parseDomInlineNodes(Array.from(el.childNodes), baseStyle);
      if (href && inner.length > 0) {
        out.push({ type: 'link', href, content: inner });
      } else {
        out.push(...inner);
      }
      continue;
    }
    const nextStyle: InlineStyle = { ...baseStyle };
    if (tag === 'strong' || tag === 'b') nextStyle.bold = true;
    else if (tag === 'em' || tag === 'i') nextStyle.italic = true;
    else if (tag === 'u') nextStyle.underline = true;
    else if (tag === 's' || tag === 'del' || tag === 'strike') nextStyle.strike = true;
    else if (tag === 'code') nextStyle.code = true;
    else if (tag === 'mark') nextStyle.backgroundColor = 'yellow';
    const inlineStyleAttr = el.getAttribute('style') ?? '';
    if (/font-weight\s*:\s*(?:bold|[6-9]00)/i.test(inlineStyleAttr)) nextStyle.bold = true;
    if (/font-style\s*:\s*italic/i.test(inlineStyleAttr)) nextStyle.italic = true;
    if (/text-decoration[^;]*line-through/i.test(inlineStyleAttr)) nextStyle.strike = true;
    if (/text-decoration[^;]*underline/i.test(inlineStyleAttr)) nextStyle.underline = true;
    out.push(...parseDomInlineNodes(Array.from(el.childNodes), nextStyle));
  }
  return out;
}

function hasVisibleInline(items: InlineNode[]): boolean {
  return items.some((item) => {
    if (typeof item.text === 'string') return item.text.trim().length > 0;
    if (item.type === 'link' && Array.isArray(item.content)) return hasVisibleInline(item.content as InlineNode[]);
    return true;
  });
}

function trimInlineEdges(items: InlineNode[]): InlineNode[] {
  const result = items.map((item) => ({ ...item }));
  while (result.length > 0 && typeof result[0]?.text === 'string') {
    const trimmed = (result[0].text as string).replace(/^\s+/, '');
    if (trimmed) { result[0].text = trimmed; break; }
    result.shift();
  }
  while (result.length > 0 && typeof result[result.length - 1]?.text === 'string') {
    const trimmed = (result[result.length - 1]!.text as string).replace(/\s+$/, '');
    if (trimmed) { result[result.length - 1]!.text = trimmed; break; }
    result.pop();
  }
  return result;
}

function parseDomListItems(listEl: Element, kind: 'bulletListItem' | 'numberedListItem'): ParsedPasteBlock[] {
  const blocks: ParsedPasteBlock[] = [];
  for (const child of Array.from(listEl.children)) {
    if (child.tagName.toLowerCase() !== 'li') {
      blocks.push(...parseDomElement(child));
      continue;
    }
    const checkbox = child.querySelector(':scope > input[type="checkbox"], :scope > label > input[type="checkbox"], :scope > div > input[type="checkbox"]');
    const isTodo = Boolean(checkbox) || /to-do/i.test(listEl.className || '') || /to-do/i.test(child.className || '');
    const checked = Boolean(checkbox && (checkbox.hasAttribute('checked') || (checkbox as HTMLInputElement).checked));

    const inlineNodes: Node[] = [];
    const nestedBlocks: ParsedPasteBlock[] = [];
    for (const part of Array.from(child.childNodes)) {
      if (part.nodeType === 1) {
        const pTag = (part as Element).tagName.toLowerCase();
        if (pTag === 'ul' || pTag === 'ol') {
          nestedBlocks.push(...parseDomListItems(part as Element, pTag === 'ol' ? 'numberedListItem' : 'bulletListItem'));
          continue;
        }
        if (pTag === 'div' || pTag === 'p') {
          const innerBlocks = parseDomElement(part as Element);
          if (inlineNodes.length === 0 && innerBlocks.length === 1 && innerBlocks[0]?.type === 'paragraph' && Array.isArray(innerBlocks[0].content)) {
            inlineNodes.push(...Array.from(part.childNodes));
          } else {
            nestedBlocks.push(...innerBlocks);
          }
          continue;
        }
      }
      inlineNodes.push(part);
    }

    const content = trimInlineEdges(parseDomInlineNodes(inlineNodes));
    if (isTodo) {
      blocks.push({
        type: 'checkListItem',
        props: { checked },
        content,
        ...(nestedBlocks.length > 0 ? { children: nestedBlocks } : {}),
      });
    } else {
      blocks.push({
        type: kind,
        content,
        ...(nestedBlocks.length > 0 ? { children: nestedBlocks } : {}),
      });
    }
  }
  return blocks;
}

function parseDomTable(tableEl: Element): ParsedPasteBlock | null {
  // Collect only rows owned directly by this table (never rows inside nested sub-tables).
  const rowEls: Element[] = [];
  for (const child of Array.from(tableEl.children)) {
    const cTag = child.tagName.toLowerCase();
    if (cTag === 'tr') rowEls.push(child);
    else if (cTag === 'thead' || cTag === 'tbody' || cTag === 'tfoot') {
      for (const tr of Array.from(child.children)) {
        if (tr.tagName.toLowerCase() === 'tr') rowEls.push(tr);
      }
    }
  }
  const clampedRows = rowEls.slice(0, 500);
  if (clampedRows.length === 0) return null;
  const maxCols = Math.min(50, clampedRows.reduce((max, row) => Math.max(max, row.querySelectorAll(':scope > th, :scope > td').length), 0));
  if (maxCols === 0) return null;
  const rows = clampedRows.map((rowEl) => {
    const cellEls = Array.from(rowEl.querySelectorAll(':scope > th, :scope > td'));
    const cells = Array.from({ length: maxCols }, (_, idx) => {
      const cellEl = cellEls[idx];
      const isHeader = cellEl?.tagName.toLowerCase() === 'th';
      const content = cellEl ? trimInlineEdges(parseDomInlineNodes(Array.from(cellEl.childNodes), isHeader ? { bold: true } : {})) : [];
      return {
        type: 'tableCell',
        content,
        props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' },
      };
    });
    return { cells };
  });
  return { type: 'table', content: { type: 'tableContent', rows } };
}

function parseDomChildren(parent: Element): ParsedPasteBlock[] {
  const blocks: ParsedPasteBlock[] = [];
  let inlineBuf: Node[] = [];
  const flushInline = (): void => {
    if (inlineBuf.length === 0) return;
    const content = trimInlineEdges(parseDomInlineNodes(inlineBuf));
    inlineBuf = [];
    if (hasVisibleInline(content)) blocks.push({ type: 'paragraph', content });
  };
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 1 && HTML_BLOCK_TAGS.has((child as Element).tagName.toLowerCase())) {
      flushInline();
      blocks.push(...parseDomElement(child as Element));
    } else {
      inlineBuf.push(child);
    }
  }
  flushInline();
  return blocks;
}

function parseDomElement(el: Element): ParsedPasteBlock[] {
  const tag = el.tagName.toLowerCase();
  if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'meta' || tag === 'head' || tag === 'title') {
    return [];
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Math.min(4, Math.max(1, Number(tag.slice(1))));
    const content = trimInlineEdges(parseDomInlineNodes(Array.from(el.childNodes)));
    return hasVisibleInline(content) ? [{ type: 'heading', props: { level }, content }] : [];
  }
  if (tag === 'hr') {
    return [{ type: 'divider' }];
  }
  if (tag === 'pre') {
    const codeEl = el.querySelector('code');
    const langClass = `${codeEl?.className ?? ''} ${el.className ?? ''}`;
    const langMatch = /language-([a-z0-9_+#-]+)/i.exec(langClass);
    const rawCode = (codeEl?.textContent ?? el.textContent ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');
    return [{
      type: 'codeBlock',
      props: { language: safeCodeLanguage(langMatch?.[1] ?? 'text') },
      content: rawCode ? [{ type: 'text', text: rawCode, styles: {} }] : [],
    }];
  }
  if (tag === 'ul' || tag === 'ol') {
    return parseDomListItems(el, tag === 'ol' ? 'numberedListItem' : 'bulletListItem');
  }
  if (tag === 'blockquote') {
    const inner = parseDomChildren(el);
    if (inner.length === 0) return [];
    const first = inner[0]!;
    if (first.type === 'paragraph') {
      return [{
        type: 'quote',
        content: first.content ?? [],
        ...(inner.length > 1 ? { children: inner.slice(1) } : {}),
      }];
    }
    return [{ type: 'quote', content: [], children: inner }];
  }
  if (tag === 'details') {
    const summaryEl = el.querySelector(':scope > summary');
    const summaryContent = summaryEl ? trimInlineEdges(parseDomInlineNodes(Array.from(summaryEl.childNodes))) : [{ type: 'text', text: 'Toggle', styles: {} }];
    const childNodes = Array.from(el.children).filter((child) => child !== summaryEl);
    const children = childNodes.flatMap((child) => parseDomElement(child));
    return [{
      type: 'toggle',
      content: summaryContent,
      ...(children.length > 0 ? { children } : {}),
    }];
  }
  if (tag === 'aside' || /callout/i.test(el.className || '')) {
    const text = (el.textContent ?? '').trim();
    const emojiMatch = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u.exec(text);
    const icon = safeCalloutIcon(emojiMatch?.[1] ?? '💡');
    const inner = parseDomChildren(el);
    const firstContent = inner[0]?.type === 'paragraph' && Array.isArray(inner[0].content)
      ? inner[0].content as InlineNode[]
      : trimInlineEdges(parseDomInlineNodes(Array.from(el.childNodes)));
    // Strip duplicated leading emoji from text when extracted as the callout icon.
    if (emojiMatch?.[1] && firstContent[0] && typeof firstContent[0].text === 'string' && firstContent[0].text.startsWith(emojiMatch[1])) {
      firstContent[0] = { ...firstContent[0], text: firstContent[0].text.slice(emojiMatch[1].length).replace(/^\s+/, '') };
    }
    return [{
      type: 'callout',
      props: { icon, color: 'gray' },
      content: firstContent,
      ...(inner.length > 1 ? { children: inner.slice(1) } : {}),
    }];
  }
  if (tag === 'table') {
    const tableBlock = parseDomTable(el);
    return tableBlock ? [tableBlock] : [];
  }
  if (tag === 'figure') {
    const img = el.querySelector('img');
    const src = safeHref(img?.getAttribute('src') ?? '');
    if (src) {
      const caption = el.querySelector('figcaption')?.textContent?.trim() ?? img?.getAttribute('alt') ?? '';
      return [{ type: 'image', props: { url: src, caption } }];
    }
    return parseDomChildren(el);
  }
  if (tag === 'p') {
    const img = el.children.length === 1 && el.children[0]?.tagName.toLowerCase() === 'img' ? el.children[0] : null;
    if (img) {
      const src = safeHref(img.getAttribute('src') ?? '');
      if (src) return [{ type: 'image', props: { url: src, caption: img.getAttribute('alt') ?? '' } }];
    }
    const content = trimInlineEdges(parseDomInlineNodes(Array.from(el.childNodes)));
    return hasVisibleInline(content) ? [{ type: 'paragraph', content }] : [];
  }
  // Notion to-do block div wrapper
  if (tag === 'div' && el.querySelector(':scope > input[type="checkbox"], :scope > div > input[type="checkbox"]')) {
    const cb = el.querySelector<HTMLInputElement>('input[type="checkbox"]');
    const checked = Boolean(cb && (cb.hasAttribute('checked') || cb.checked));
    const content = trimInlineEdges(parseDomInlineNodes(Array.from(el.childNodes)));
    if (hasVisibleInline(content)) {
      return [{ type: 'checkListItem', props: { checked }, content }];
    }
  }
  // Generic containers (`div`, `section`, `article`, `main`, etc.): recurse cleanly.
  return parseDomChildren(el);
}

/**
 * Convert structured Notion / web HTML clipboard markup into clean BlockNote blocks.
 * Runs offline via DOMParser without executing scripts or fetching external resources.
 */
export function parseRichHtmlToBlocks(htmlText: string): RichMarkdownParseResult {
  const empty: RichMarkdownParseResult = {
    title: null,
    blocks: [],
    hadFrontmatter: false,
    frontmatter: { title: null, aliases: [], tags: [], properties: {} },
  };
  if (!htmlText.trim() || typeof DOMParser === 'undefined') return empty;
  try {
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    const blocks = parseDomChildren(doc.body);
    let derivedTitle: string | null = null;
    if (blocks[0]?.type === 'heading' && blocks[0].props?.level === 1 && Array.isArray(blocks[0].content)) {
      const h1Text = (blocks[0].content as InlineNode[])
        .map((item) => (typeof item.text === 'string' ? item.text : ''))
        .join('')
        .trim();
      if (h1Text) derivedTitle = h1Text.slice(0, 500);
    }
    return { ...empty, title: derivedTitle, blocks: sanitizePasteBlocks(blocks) };
  } catch {
    return empty;
  }
}

const RE_INLINE_AUTOLINK = /<(https?:\/\/[^\s<>]+)>/y;
const RE_INLINE_TAG = /<(u|mark|strong|b|em|i|s|del|code|sub|sup)\b[^>]*>([\s\S]*?)<\/\1>/iy;
const RE_INLINE_ANCHOR = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/iy;
const RE_INLINE_SPAN = /<(?:span|font)\b[^>]*>([\s\S]*?)<\/(?:span|font)>/iy;

const ALLOWED_PASTE_BLOCK_TYPES = new Set([
  'paragraph', 'heading', 'bulletListItem', 'numberedListItem', 'checkListItem',
  'toggle', 'quote', 'callout', 'codeBlock', 'divider', 'image', 'video', 'audio',
  'file', 'bookmark', 'embed', 'equation', 'mermaid', 'html', 'table', 'toc',
  'breadcrumb', 'tabs', 'whiteboard', 'textTable', 'syncedBlock', 'inlinePage',
]);
const LEAF_ONLY_PASTE_BLOCK_TYPES = new Set([
  'divider', 'image', 'video', 'audio', 'file', 'bookmark', 'embed', 'equation',
  'mermaid', 'html', 'table', 'toc', 'breadcrumb', 'tabs', 'whiteboard', 'textTable',
  'inlinePage', 'codeBlock',
]);
const ALLOWED_INLINE_STYLE_KEYS = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'textColor', 'backgroundColor']);
const MAX_PASTE_NESTING_DEPTH = 5;

function sanitizeInlineStyleObj(raw: unknown): InlineStyle {
  if (!raw || typeof raw !== 'object') return {};
  const clean: InlineStyle = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_INLINE_STYLE_KEYS.has(k)) continue;
    if ((k === 'textColor' || k === 'backgroundColor') && typeof v === 'string' && v) {
      clean[k] = v;
    } else if (v === true) {
      (clean as Record<string, unknown>)[k] = true;
    }
  }
  return clean;
}

function sanitizeInlineArray(raw: unknown): InlineNode[] {
  if (!Array.isArray(raw)) return [];
  const clean: InlineNode[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const node = item as Record<string, unknown>;
    if (node.type === 'text') {
      const text = typeof node.text === 'string' ? node.text : '';
      if (!text) continue;
      clean.push({ type: 'text', text, styles: sanitizeInlineStyleObj(node.styles) });
      continue;
    }
    if (node.type === 'link') {
      const href = typeof node.href === 'string' ? safeHref(node.href) : null;
      const inner = sanitizeInlineArray(node.content).filter((child) => child.type === 'text');
      if (href && inner.length > 0) {
        clean.push({ type: 'link', href, content: inner });
      } else if (inner.length > 0) {
        clean.push(...inner);
      } else if (href) {
        clean.push({ type: 'link', href, content: [{ type: 'text', text: href, styles: {} }] });
      }
      continue;
    }
    if (node.type === 'pageLink' || node.type === 'mention' || node.type === 'inlineEquation') {
      if (node.props && typeof node.props === 'object') {
        clean.push({ type: node.type, props: { ...(node.props as Record<string, unknown>) } });
      }
    }
  }
  return clean;
}

function sanitizeTableContent(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as { type?: unknown; rows?: unknown };
  if (obj.type !== 'tableContent' || !Array.isArray(obj.rows) || obj.rows.length === 0) return null;
  const sourceRows = obj.rows.slice(0, 500) as Array<{ cells?: unknown }>;
  const colCount = Math.min(
    50,
    sourceRows.reduce((max, row) => Math.max(max, Array.isArray(row?.cells) ? row.cells.length : 0), 0),
  );
  if (colCount === 0) return null;
  const rows = sourceRows.map((row) => {
    const rawCells = Array.isArray(row?.cells) ? row.cells : [];
    const cells = Array.from({ length: colCount }, (_, idx) => {
      const rawCell = rawCells[idx] as { content?: unknown; props?: Record<string, unknown> } | unknown[] | undefined;
      const content = Array.isArray(rawCell)
        ? sanitizeInlineArray(rawCell)
        : sanitizeInlineArray(rawCell && typeof rawCell === 'object' ? rawCell.content : []);
      const props = rawCell && typeof rawCell === 'object' && !Array.isArray(rawCell) && rawCell.props && typeof rawCell.props === 'object'
        ? {
          textColor: typeof rawCell.props.textColor === 'string' ? rawCell.props.textColor : 'default',
          backgroundColor: typeof rawCell.props.backgroundColor === 'string' ? rawCell.props.backgroundColor : 'default',
          textAlignment: typeof rawCell.props.textAlignment === 'string' ? rawCell.props.textAlignment : 'left',
        }
        : { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' };
      return { type: 'tableCell', content, props };
    });
    return { cells };
  });
  return { type: 'tableContent', rows };
}

/**
 * Guarantee every parsed paste block conforms strictly to BlockNote's alDafterSchema
 * so a single malformed block inside a 500+ block Obsidian or Notion paste can never
 * throw and drop the entire clipboard payload.
 */
export function sanitizePasteBlocks(blocks: ParsedPasteBlock[], depth = 0): ParsedPasteBlock[] {
  const out: ParsedPasteBlock[] = [];
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object') continue;
    const rawType = typeof raw.type === 'string' && ALLOWED_PASTE_BLOCK_TYPES.has(raw.type)
      ? raw.type
      : 'paragraph';
    const rawChildren = Array.isArray(raw.children) ? raw.children : [];
    const sanitizedChildren = rawChildren.length > 0 ? sanitizePasteBlocks(rawChildren, depth + 1) : [];

    const block: ParsedPasteBlock = { type: rawType };
    const props = raw.props && typeof raw.props === 'object' ? { ...raw.props } : undefined;

    if (rawType === 'table') {
      const tableContent = sanitizeTableContent(raw.content);
      if (!tableContent) {
        if (sanitizedChildren.length > 0) out.push(...sanitizedChildren);
        continue;
      }
      block.content = tableContent;
    } else if (rawType === 'divider' || rawType === 'toc' || rawType === 'breadcrumb') {
      if (props) block.props = props;
    } else if (rawType === 'image' || rawType === 'video' || rawType === 'audio' || rawType === 'file' || rawType === 'bookmark' || rawType === 'embed') {
      if (props) block.props = props;
    } else if (rawType === 'equation' || rawType === 'mermaid' || rawType === 'html' || rawType === 'tabs' || rawType === 'whiteboard' || rawType === 'textTable' || rawType === 'inlinePage') {
      if (props) block.props = props;
    } else if (rawType === 'codeBlock') {
      const lang = typeof props?.language === 'string' ? safeCodeLanguage(props.language) : 'text';
      block.props = { ...(props ?? {}), language: lang };
      if (typeof raw.content === 'string') {
        block.content = raw.content;
      } else {
        block.content = sanitizeInlineArray(raw.content).filter((n) => n.type === 'text');
      }
    } else if (rawType === 'heading') {
      const rawLevel = Number(props?.level ?? 1);
      const level = Number.isFinite(rawLevel) ? Math.min(4, Math.max(1, Math.round(rawLevel))) : 1;
      block.props = { ...(props ?? {}), level };
      block.content = sanitizeInlineArray(raw.content);
    } else if (rawType === 'checkListItem') {
      block.props = { ...(props ?? {}), checked: Boolean(props?.checked) };
      block.content = sanitizeInlineArray(raw.content);
    } else if (rawType === 'callout') {
      block.props = {
        ...(props ?? {}),
        icon: safeCalloutIcon(typeof props?.icon === 'string' ? props.icon : '💡'),
        color: typeof props?.color === 'string' && props.color ? props.color : 'gray',
      };
      block.content = sanitizeInlineArray(raw.content);
    } else {
      if (props) block.props = props;
      block.content = sanitizeInlineArray(raw.content);
    }

    if (sanitizedChildren.length > 0) {
      if (LEAF_ONLY_PASTE_BLOCK_TYPES.has(rawType) || depth >= MAX_PASTE_NESTING_DEPTH) {
        out.push(block, ...sanitizedChildren);
      } else {
        block.children = sanitizedChildren;
        out.push(block);
      }
    } else {
      out.push(block);
    }
  }
  return out;
}
