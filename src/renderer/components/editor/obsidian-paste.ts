import { isBlockedEmoji } from '../../../shared/emoji-filter.js';
import { safeCodeLanguage } from './code-languages.js';

/**
 * Obsidian-aware Markdown → BlockNote partial-block parser for clipboard paste.
 *
 * Handles full `.md` files copied from Obsidian, VS Code, GitHub, or any text
 * editor cleanly and deterministically without ever throwing on unrecognized
 * code-block languages, YAML frontmatter, Obsidian callouts, highlights,
 * wikilinks, Mermaid diagrams, KaTeX math blocks, RTL HTML wrappers, or tables.
 */

export interface PastePageRef {
  id: string;
  title: string;
  icon?: string;
}

export interface ParsedPasteBlock {
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: ParsedPasteBlock[];
}

export interface ObsidianMarkdownParseResult {
  title: string | null;
  blocks: ParsedPasteBlock[];
  hadFrontmatter: boolean;
}

interface InlineStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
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

function stripFrontmatter(source: string): { body: string; title: string | null; hadFrontmatter: boolean } {
  const match = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source);
  if (!match) return { body: source, title: null, hadFrontmatter: false };
  const yaml = match[1] ?? '';
  // Guard against a standalone horizontal rule followed later by another horizontal rule:
  // real YAML frontmatter has at least one `key:` entry and no markdown heading lines.
  const lines = yaml.split('\n').map((line) => line.trim()).filter(Boolean);
  const looksLikeYaml = lines.length > 0
    && lines.some((line) => /^[A-Za-z0-9_\u0600-\u06FF-]+\s*:/.test(line))
    && !lines.some((line) => /^#{1,6}\s/.test(line));
  if (!looksLikeYaml) return { body: source, title: null, hadFrontmatter: false };

  let title: string | null = null;
  for (const line of lines) {
    const titleMatch = /^title\s*:\s*(.+)$/i.exec(line);
    if (titleMatch?.[1]) {
      const raw = titleMatch[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
      if (raw) title = raw.slice(0, 500);
      break;
    }
  }
  return {
    body: source.slice(match[0].length),
    title,
    hadFrontmatter: true,
  };
}

function stripObsidianCommentsOutsideCode(source: string): string {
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

function buildPageLookup(pages: readonly PastePageRef[]): Map<string, PastePageRef> {
  const map = new Map<string, PastePageRef>();
  for (const page of pages) {
    const key = page.title.trim().toLowerCase();
    if (key && !map.has(key)) map.set(key, page);
  }
  return map;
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

    // Obsidian wikilink / embed: ![[Page|Alias]] or [[Page#Heading|Alias]]
    if ((ch === '!' && text.startsWith('![[', i)) || text.startsWith('[[', i)) {
      const isEmbed = ch === '!';
      const start = i + (isEmbed ? 3 : 2);
      const close = text.indexOf(']]', start);
      if (close !== -1 && !text.slice(start, close).includes('\n')) {
        const inner = text.slice(start, close).trim();
        const [rawTarget = '', rawAlias = ''] = inner.split('|');
        const targetTitle = rawTarget.split('#')[0]?.trim() ?? '';
        const alias = rawAlias.trim();
        const matched = targetTitle ? pageLookup.get(targetTitle.toLowerCase()) : undefined;
        if (matched) {
          out.push({
            type: 'pageLink',
            props: {
              pageId: matched.id,
              title: alias || matched.title || targetTitle,
              icon: matched.icon ?? '',
            },
          });
        } else {
          const fallbackLabel = alias || targetTitle || inner;
          pushStyledText(out, fallbackLabel, styles);
        }
        i = close + 2;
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
          const href = safeHref(rawUrl);
          if (href) {
            const inner = parseMarkdownInline(label, pageLookup, styles);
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
            out.push(...parseMarkdownInline(label, pageLookup, styles));
            i = urlEnd + 1;
            continue;
          }
        }
      }
    }

    // Autolink <https://...>
    if (ch === '<') {
      const autoMatch = /^<(https?:\/\/[^\s<>]+)>/.exec(text.slice(i));
      if (autoMatch?.[1]) {
        out.push({ type: 'link', href: autoMatch[1], content: [{ type: 'text', text: autoMatch[1], styles: {} }] });
        i += autoMatch[0].length;
        continue;
      }
      // Simple inline HTML formatting tags: <u>, <mark>, <strong>, <b>, <em>, <i>, <s>, <del>, <code>, <a href="...">
      const tagMatch = /^<(u|mark|strong|b|em|i|s|del|code|sub|sup)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(text.slice(i));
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
        out.push(...parseMarkdownInline(inner, pageLookup, { ...styles, ...delta }));
        i += tagMatch[0].length;
        continue;
      }
      const aMatch = /^<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i.exec(text.slice(i));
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
      // Strip benign inline span/font wrappers keeping inner text
      const spanMatch = /^<(?:span|font)\b[^>]*>([\s\S]*?)<\/(?:span|font)>/i.exec(text.slice(i));
      if (spanMatch) {
        out.push(...parseMarkdownInline(spanMatch[1] ?? '', pageLookup, styles));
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
  text: string;
}

function matchListItem(line: string): ParsedListMatch | null {
  const expanded = line.replace(/\t/g, '  ');
  const taskMatch = /^([ ]*)[-*+][ ]+\[([ xX])\][ ]+(.*)$/.exec(expanded);
  if (taskMatch) {
    return {
      indent: taskMatch[1]!.length,
      kind: 'checklist',
      checked: taskMatch[2]!.toLowerCase() === 'x',
      text: taskMatch[3] ?? '',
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
  const numMatch = /^([ ]*)\d+[.)][ ]+(.*)$/.exec(expanded);
  if (numMatch) {
    return {
      indent: numMatch[1]!.length,
      kind: 'numbered',
      checked: false,
      text: numMatch[2] ?? '',
    };
  }
  return null;
}

function unwrapContainerHtmlTags(source: string): string {
  // Many Arabic Obsidian notes wrap sections in `<div dir="rtl">...</div>` or `<p dir="rtl">...`.
  return source
    .replace(/<\/?(?:div|section|article|main|header|footer)\b[^>]*>/gi, '\n')
    .replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, '\n$1\n');
}

function parseBlockLines(lines: string[], pageLookup: Map<string, PastePageRef>): ParsedPasteBlock[] {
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
      const children = innerRaw ? parseBlockLines(innerRaw.split('\n'), pageLookup) : [];
      blocks.push({
        type: 'toggle',
        props: { collapsed: false, headingLevel: 0 },
        content: parseMarkdownInline(summaryText, pageLookup),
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
        content: parseMarkdownInline(headingMatch[2]!.trim(), pageLookup),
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
          const children = parseBlockLines(bodyLines, pageLookup);
          blocks.push({
            type: 'callout',
            props: { icon: safeCalloutIcon(style.icon), color: style.color },
            content: parseMarkdownInline(`**${headingText}**`, pageLookup),
            ...(children.length > 0 ? { children } : {}),
          });
        } else {
          const contentNodes: InlineNode[] = [];
          contentNodes.push(...parseMarkdownInline(headingText, pageLookup, { bold: true }));
          if (bodyTrimmed) {
            pushStyledText(contentNodes, '\n', {});
            contentNodes.push(...parseMarkdownInline(bodyTrimmed, pageLookup));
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
          content: parseMarkdownInline(quoteText, pageLookup),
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
            content: parseMarkdownInline(cellText, pageLookup),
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

    // 8. Standalone Image line ![alt](https://...)
    const standaloneImg = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/.exec(trimmed);
    if (standaloneImg) {
      const href = safeHref(standaloneImg[2] ?? '');
      if (href && /^https?:\/\//i.test(href)) {
        blocks.push({
          type: 'image',
          props: { url: href, caption: standaloneImg[1]?.trim() ?? '' },
        });
        i += 1;
        continue;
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
          // Allow single blank line between loose list items if next non-empty line is also a list item
          if (i + 1 < lines.length && matchListItem(lines[i + 1]!)) {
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
            existing.push(...parseMarkdownInline(current.trim(), pageLookup));
            top.content = existing;
            i += 1;
            continue;
          }
          break;
        }
        const block: ParsedPasteBlock = matched.kind === 'checklist'
          ? { type: 'checkListItem', props: { checked: matched.checked }, content: parseMarkdownInline(matched.text, pageLookup) }
          : matched.kind === 'numbered'
            ? { type: 'numberedListItem', content: parseMarkdownInline(matched.text, pageLookup) }
            : { type: 'bulletListItem', content: parseMarkdownInline(matched.text, pageLookup) };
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
        content: parseMarkdownInline(trimmed, pageLookup),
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
        content: parseMarkdownInline(paraText, pageLookup),
      });
    }
  }

  return blocks;
}

/**
 * Parse full Obsidian / GFM Markdown text into BlockNote partial blocks.
 */
export function parseObsidianMarkdownToBlocks(
  markdown: string,
  pages: readonly PastePageRef[] = [],
): ObsidianMarkdownParseResult {
  const normalized = markdown.replace(/\r\n?/g, '\n');
  const { body: withoutFrontmatter, title: frontmatterTitle, hadFrontmatter } = stripFrontmatter(normalized);
  const withoutComments = stripObsidianCommentsOutsideCode(withoutFrontmatter);
  const unwrapped = unwrapContainerHtmlTags(withoutComments);
  const pageLookup = buildPageLookup(pages);
  const blocks = parseBlockLines(unwrapped.split('\n'), pageLookup);

  let derivedTitle = frontmatterTitle;
  if (!derivedTitle && blocks[0]?.type === 'heading' && blocks[0].props?.level === 1 && Array.isArray(blocks[0].content)) {
    const h1Text = (blocks[0].content as InlineNode[])
      .map((item) => typeof item.text === 'string' ? item.text : '')
      .join('')
      .trim();
    if (h1Text) derivedTitle = h1Text.slice(0, 500);
  }

  return { title: derivedTitle, blocks, hadFrontmatter };
}

/**
 * Decide whether clipboard plain text should go through our Obsidian Markdown
 * paste pipeline rather than plain inline text or HTML paste.
 */
export function shouldUseObsidianMarkdownPaste(plainText: string, htmlText = ''): boolean {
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
