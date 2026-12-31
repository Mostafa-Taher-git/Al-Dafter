import type { BlockKind, BlockRecord, NewBlockInput, WhiteboardData } from '../../../shared/types.js';
import { sanitizeContent } from '../../../shared/content.js';
import { safeCodeLanguage } from './code-languages.js';

/**
 * Clean-slate bidirectional mapping between BlockNote documents and
 * AL-Dafter's BlockRecord storage model (SQLite `blocks` + Yjs snapshot).
 *
 * There is no legacy contenteditable adapter here: BlockNote blocks are the
 * document, and this module only converts data. Inline page mention / page
 * link chips are serialized as `<a data-page-id href="#page=…">` so backlinks,
 * the graph view, full-text search, MCP tools and P2P sync keep working.
 */

type Json = Record<string, unknown>;
type AnyInline = Json & { type: string };
type AnyBlock = { id: string; type: string; props: Json; content: unknown; children: AnyBlock[] };
type AnyPartialBlock = { id?: string; type?: string; props?: Json; content?: unknown; children?: AnyPartialBlock[] };

export interface BlockNoteRecordEntry {
  id: string;
  input: NewBlockInput;
}

const INLINE_KINDS = new Set<BlockKind>([
  'paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'toggle', 'toggleHeading1',
  'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'bulleted', 'numbered', 'checklist',
  'quote', 'callout', 'code', 'syncedBlock',
]);

const MENTION_CLASS = 'ws-page-mention-token';
const PAGE_LINK_CLASS = 'ws-page-mention-token is-page-link';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal: string) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");
}

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    attributes[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

function styleValue(style: string | undefined, property: string): string | undefined {
  if (!style) return undefined;
  const match = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`, 'i').exec(style);
  return match?.[1]?.trim();
}

interface InlineStyleState {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  textColor?: string;
  backgroundColor?: string;
}

const IGNORED_TAGS = new Set(['script', 'style', 'template', 'head', 'meta', 'title']);

function pushText(output: AnyInline[], text: string, styles: InlineStyleState): void {
  if (!text) return;
  const clean: Record<string, string | boolean> = {};
  if (styles.bold) clean.bold = true;
  if (styles.italic) clean.italic = true;
  if (styles.underline) clean.underline = true;
  if (styles.strike) clean.strike = true;
  if (styles.code) clean.code = true;
  if (styles.textColor && styles.textColor !== 'default') clean.textColor = styles.textColor;
  if (styles.backgroundColor && styles.backgroundColor !== 'default') clean.backgroundColor = styles.backgroundColor;
  output.push({ type: 'text', text, styles: clean });
}

interface Token { close: boolean; tag: string; attributes: Record<string, string>; text?: string }

function tokenize(html: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)((?:\s+[^<>]*?)?)\/?>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    if (match[3] !== undefined) {
      tokens.push({ close: false, tag: '#text', attributes: {}, text: decodeEntities(match[3]) });
      continue;
    }
    const tag = (match[1] ?? '').toLowerCase();
    if (!tag) continue;
    tokens.push({ close: match[0].startsWith('</'), tag, attributes: parseAttributes(match[2] ?? '') });
  }
  return tokens;
}

function styleDelta(tag: string, attributes: Record<string, string>): InlineStyleState {
  switch (tag) {
    case 'strong': case 'b': return { bold: true };
    case 'em': case 'i': return { italic: true };
    case 'u': return { underline: true };
    case 's': case 'strike': case 'del': return { strike: true };
    case 'code': return { code: true };
    case 'mark': return { backgroundColor: styleValue(attributes.style, 'background-color') ?? '#fef08a' };
    case 'span': case 'font': {
      const color = styleValue(attributes.style, 'color') ?? attributes.color;
      const background = styleValue(attributes.style, 'background-color');
      const delta: InlineStyleState = {};
      if (color && color !== 'default') delta.textColor = color;
      if (background && background !== 'default') delta.backgroundColor = background;
      return delta;
    }
    default: return {};
  }
}

function mergeStyle(base: InlineStyleState, delta: InlineStyleState): InlineStyleState {
  return { ...base, ...delta };
}

function parseInlineTokens(tokens: Token[], start: number, end: number, base: InlineStyleState = {}): AnyInline[] {
  const output: AnyInline[] = [];
  let styles = base;
  const stack: Array<{ tag: string; previous: InlineStyleState }> = [];
  let index = start;
  while (index < end) {
    const token = tokens[index]!;
    if (token.tag === '#text') {
      pushText(output, token.text ?? '', styles);
      index += 1;
      continue;
    }
    if (token.tag === 'span' && !token.close) {
      const className = token.attributes.class ?? '';
      // Accept legacy `notion-inline-date` from pre-v0.23.0 vaults alongside `ws-inline-date`.
      const selfContained = className.includes('inline-equation')
        || className.includes('ws-inline-icon')
        || className.includes('ws-inline-date')
        || className.includes('notion-inline-date');
      if (selfContained) {
        if (className.includes('inline-equation')) {
          output.push({ type: 'inlineEquation', props: { expression: token.attributes['data-equation'] ?? '' } });
        } else if (className.includes('ws-inline-icon')) {
          output.push({ type: 'inlineIcon', props: { icon: token.attributes['data-icon'] ?? '' } });
        } else {
          output.push({
            type: 'dateReminder',
            props: {
              date: token.attributes['data-date'] ?? '',
              label: token.attributes['data-label'] ?? '',
              reminder: token.attributes['data-reminder'] ?? '',
            },
          });
        }
        let depth = 1;
        let cursor = index + 1;
        while (cursor < end && depth > 0) {
          const item = tokens[cursor]!;
          if (item.tag === 'span') depth += item.close ? -1 : 1;
          cursor += 1;
        }
        index = cursor;
        continue;
      }
    }
    if (IGNORED_TAGS.has(token.tag)) {
      if (!token.close) {
        let depth = 1;
        let cursor = index + 1;
        while (cursor < end && depth > 0) {
          const item = tokens[cursor]!;
          if (item.tag === token.tag) depth += item.close ? -1 : 1;
          cursor += 1;
        }
        index = cursor;
      } else index += 1;
      continue;
    }
    if (token.tag === 'br') {
      pushText(output, '\n', styles);
      index += 1;
      continue;
    }
    if (token.tag === 'a') {
      if (token.close) { index += 1; continue; }
      let depth = 1;
      let cursor = index + 1;
      while (cursor < end && depth > 0) {
        const item = tokens[cursor]!;
        if (item.tag === 'a') depth += item.close ? -1 : 1;
        cursor += 1;
      }
      if ((token.attributes.class ?? '').includes('web-mention-token')) {
        output.push({
          type: 'webMention',
          props: {
            url: token.attributes.href ?? '',
            site: token.attributes['data-site'] ?? '',
            title: token.attributes['data-title'] ?? '',
            author: token.attributes['data-author'] ?? '',
            icon: token.attributes['data-icon'] ?? '',
            image: token.attributes['data-image'] ?? '',
            provider: token.attributes['data-provider'] ?? 'web',
          },
        });
        index = cursor;
        continue;
      }
      const inner = parseInlineTokens(tokens, index + 1, cursor - 1, styles);
      const pageId = token.attributes['data-page-id'] ?? /^#page=(.+)$/.exec(token.attributes.href ?? '')?.[1];
      if (pageId) {
        const text = inner.map((item) => typeof item.text === 'string' ? item.text : '').join('').trim();
        const icon = text.split(/\s/)[0] ?? '';
        const isEmojiIcon = icon && /\p{Extended_Pictographic}/u.test(icon);
        const kind = (token.attributes.class ?? '').includes('is-page-link') ? 'pageLink' : 'mention';
        output.push({
          type: kind,
          props: { pageId: decodeURIComponent(pageId), title: isEmojiIcon ? text.slice(icon.length).trim() : text, icon: isEmojiIcon ? icon : '' },
        });
      } else if (token.attributes.href) {
        output.push({ type: 'link', href: token.attributes.href, content: inner });
      } else {
        output.push(...inner);
      }
      index = cursor;
      continue;
    }
    if (token.close) {
      const last = stack.pop();
      if (last && last.tag === token.tag) styles = last.previous;
      index += 1;
      continue;
    }
    const delta = styleDelta(token.tag, token.attributes);
    stack.push({ tag: token.tag, previous: styles });
    styles = mergeStyle(styles, delta);
    index += 1;
  }
  return output;
}

export function inlineFromHtml(html: string): AnyInline[] {
  if (!html) return [];
  const tokens = tokenize(html);
  return parseInlineTokens(tokens, 0, tokens.length);
}

function styledTextToHtml(item: AnyInline): string {
  let html = escapeHtml(String(item.text ?? ''));
  const styles = (item.styles ?? {}) as Record<string, string | boolean>;
  if (styles.code) html = `<code>${html}</code>`;
  if (styles.bold) html = `<strong>${html}</strong>`;
  if (styles.italic) html = `<em>${html}</em>`;
  if (styles.underline) html = `<u>${html}</u>`;
  if (styles.strike) html = `<s>${html}</s>`;
  if (styles.textColor && styles.textColor !== 'default') html = `<span style="color:${escapeHtml(String(styles.textColor))}">${html}</span>`;
  if (styles.backgroundColor && styles.backgroundColor !== 'default') html = `<span style="background-color:${escapeHtml(String(styles.backgroundColor))}">${html}</span>`;
  return html;
}

export function inlineToHtml(content: unknown): string {
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const raw of content as AnyInline[]) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.type === 'text') { parts.push(styledTextToHtml(raw)); continue; }
    if (raw.type === 'link') {
      const inner = inlineToHtml(raw.content);
      parts.push(`<a href="${escapeHtml(String(raw.href ?? ''))}">${inner}</a>`);
      continue;
    }
    if (raw.type === 'webMention') {
      const props = (raw.props ?? {}) as Record<string, unknown>;
      const attributes = Object.entries({
        'data-site': props.site, 'data-title': props.title, 'data-author': props.author,
        'data-icon': props.icon, 'data-image': props.image, 'data-provider': props.provider,
      }).filter(([, value]) => typeof value === 'string' && value)
        .map(([key, value]) => `${key}="${escapeHtml(String(value))}"`).join(' ');
      parts.push(`<a class="web-mention-token" href="${escapeHtml(String(props.url ?? ''))}"${attributes ? ` ${attributes}` : ''}>${escapeHtml(String(props.site ?? ''))} ${escapeHtml(String(props.title ?? ''))}</a>`);
      continue;
    }
    if (raw.type === 'mention' || raw.type === 'pageLink') {
      const props = (raw.props ?? {}) as Record<string, unknown>;
      const pageId = String(props.pageId ?? '');
      const title = String(props.title ?? 'Untitled');
      const icon = String(props.icon ?? '');
      const label = `${icon ? `${icon} ` : ''}${title}`;
      const className = raw.type === 'pageLink' ? PAGE_LINK_CLASS : MENTION_CLASS;
      parts.push(`<a href="#page=${encodeURIComponent(pageId)}" data-page-id="${escapeHtml(pageId)}" class="${className}">${escapeHtml(label)}</a>`);
      continue;
    }
    if (raw.type === 'inlineEquation') {
      const expression = String(((raw.props ?? {}) as Record<string, unknown>).expression ?? '');
      parts.push(`<span class="inline-equation" data-equation="${escapeHtml(expression)}">${escapeHtml(expression)}</span>`);
      continue;
    }
    if (raw.type === 'inlineIcon') {
      const icon = String(((raw.props ?? {}) as Record<string, unknown>).icon ?? '');
      parts.push(`<span class="ws-inline-icon" data-icon="${escapeHtml(icon)}"></span>`);
      continue;
    }
    if (raw.type === 'dateReminder') {
      const props = (raw.props ?? {}) as Record<string, unknown>;
      const date = String(props.date ?? '');
      const label = String(props.label ?? '');
      const reminder = String(props.reminder ?? '');
      parts.push(`<span class="ws-inline-date" data-date="${escapeHtml(date)}" data-label="${escapeHtml(label)}" data-reminder="${escapeHtml(reminder)}">📅 ${escapeHtml(label || date || 'Date')}</span>`);
      continue;
    }
    if (typeof raw.text === 'string') parts.push(styledTextToHtml(raw));
  }
  return parts.join('');
}

function plainInlineText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return (content as AnyInline[]).map((item) => {
    if (item.type === 'text') return String(item.text ?? '');
    if (item.type === 'link') return plainInlineText(item.content);
    if (item.type === 'mention' || item.type === 'pageLink') return String((item.props as Json)?.title ?? '');
    if (item.type === 'webMention') return String((item.props as Json)?.title ?? (item.props as Json)?.site ?? '');
    if (item.type === 'dateReminder') return String((item.props as Json)?.label ?? (item.props as Json)?.date ?? '');
    if (item.type === 'inlineEquation') return String((item.props as Json)?.expression ?? '');
    return String(item.text ?? '');
  }).join('');
}

function tableContentFromRows(rows: unknown[][]): Json {
  const safeRows = rows.length ? rows : [['']];
  return {
    type: 'tableContent',
    rows: safeRows.map((row) => ({
      cells: (row.length ? row : ['']).map((cell) => ({
        type: 'tableCell',
        content: typeof cell === 'string' && cell ? [{ type: 'text', text: cell, styles: {} }] : [],
        props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' },
      })),
    })),
  };
}

function rowsFromTableContent(content: unknown): string[][] {
  if (!content || typeof content !== 'object') return [];
  const rows = (content as { rows?: Array<{ cells?: Array<{ content?: unknown }> }> }).rows;
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, 200).map((row) => (row.cells ?? []).slice(0, 60).map((cell) => plainInlineText(cell.content)));
}

function whiteboardProps(data: Json): { elements: WhiteboardData['elements']; width?: number; height?: number; viewport?: WhiteboardData['viewport'] } {
  const elements = Array.isArray(data.elements) ? data.elements as WhiteboardData['elements'] : [];
  return {
    elements,
    width: typeof data.width === 'number' ? data.width : undefined,
    height: typeof data.height === 'number' ? data.height : undefined,
    viewport: data.viewport && typeof data.viewport === 'object' ? data.viewport as WhiteboardData['viewport'] : undefined,
  };
}

/** Convert one stored BlockRecord into a BlockNote partial block. */
export function blockRecordToBlockNote(block: BlockRecord): AnyPartialBlock {
  const data = block.data ?? {};
  const inline = inlineFromHtml(block.content);
  const base = { id: block.id };
  const color: Json = {};
  if (typeof data.backgroundColor === 'string' && data.backgroundColor !== 'default') color.backgroundColor = data.backgroundColor;
  else if (typeof data.color === 'string' && data.color !== 'default') color.backgroundColor = data.color;
  if (typeof data.textColor === 'string' && data.textColor !== 'default') color.textColor = data.textColor;
  if (data.textAlignment === 'center' || data.textAlignment === 'right' || data.textAlignment === 'justify') {
    color.textAlignment = data.textAlignment;
  }
  switch (block.kind) {
    case 'paragraph': return { ...base, type: 'paragraph', props: color, content: inline };
    case 'heading1': return { ...base, type: 'heading', props: { level: 1, ...color }, content: inline };
    case 'heading2': return { ...base, type: 'heading', props: { level: 2, ...color }, content: inline };
    case 'heading3': return { ...base, type: 'heading', props: { level: 3, ...color }, content: inline };
    case 'heading4': return { ...base, type: 'heading', props: { level: 4, ...color }, content: inline };
    case 'toggle': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 0, ...color }, content: inline };
    case 'toggleHeading1': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 1, ...color }, content: inline };
    case 'toggleHeading2': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 2, ...color }, content: inline };
    case 'toggleHeading3': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 3, ...color }, content: inline };
    case 'toggleHeading4': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 4, ...color }, content: inline };
    case 'bulleted': return { ...base, type: 'bulletListItem', props: color, content: inline };
    case 'numbered': return { ...base, type: 'numberedListItem', props: { ...(Number.isInteger(data.start) && Number(data.start) > 1 ? { start: Number(data.start) } : {}), ...color }, content: inline };
    case 'checklist': return { ...base, type: 'checkListItem', props: { checked: block.checked, ...color }, content: inline };
    case 'quote': return { ...base, type: 'quote', props: color, content: inline };
    case 'callout': return { ...base, type: 'callout', props: { icon: String(data.icon ?? '💡'), color: String(data.color ?? 'yellow'), ...(typeof data.textColor === 'string' && data.textColor !== 'default' ? { textColor: data.textColor } : {}) }, content: inline };
    case 'code': return { ...base, type: 'codeBlock', props: { language: safeCodeLanguage(data.language), ...color }, content: plainInlineText(inline) };
    case 'divider': return { ...base, type: 'divider' };
    case 'equation': return { ...base, type: 'equation', props: { expression: String(data.expression ?? plainInlineText(inline)) } };
    case 'whiteboard': {
      const board = whiteboardProps(data);
      return { ...base, type: 'whiteboard', props: { data: JSON.stringify(board), width: board.width ?? 0, height: board.height ?? 0 } };
    }
    case 'image': return { ...base, type: 'image', props: { url: String(data.url ?? ''), caption: String(data.caption ?? ''), name: String(data.name ?? ''), textAlignment: data.align === 'center' || data.align === 'right' ? data.align : 'left', previewWidth: typeof data.width === 'number' && data.width > 0 ? data.width : 0 } };
    case 'video': return { ...base, type: 'video', props: { url: String(data.url ?? ''), caption: String(data.caption ?? ''), textAlignment: data.align === 'center' || data.align === 'right' ? data.align : 'left' } };
    case 'audio': return { ...base, type: 'audio', props: { url: String(data.url ?? ''), caption: String(data.caption ?? ''), textAlignment: data.align === 'center' || data.align === 'right' ? data.align : 'left' } };
    case 'file': return {
      ...base,
      type: 'file',
      props: {
        url: String(data.fileData || data.url || ''),
        caption: String(data.caption ?? ''),
        name: String(data.name ?? ''),
        displayMode: data.displayMode === 'compact' || data.displayMode === 'card' || data.displayMode === 'inline' ? data.displayMode : '',
        height: Number(data.height) > 0 ? Number(data.height) : 520,
        lastPage: Number(data.lastPage) > 0 ? Number(data.lastPage) : 1,
        fileSize: Number(data.fileSize) > 0 ? Number(data.fileSize) : 0,
        fileMime: String(data.fileMime ?? ''),
        previewAssetId: String(data.previewAssetId ?? ''),
        metaJson: typeof data.metaJson === 'string' ? data.metaJson : '',
        localPath: typeof data.localPath === 'string' ? data.localPath : '',
      },
    };
    case 'table': {
      const tableContent = typeof data.tableJson === 'string' ? (() => { try { return JSON.parse(data.tableJson) as unknown; } catch { return null; } })() : null;
      return { ...base, type: 'table', content: tableContent ?? tableContentFromRows(Array.isArray(data.rows) ? data.rows as unknown[][] : []) };
    }
    case 'bookmark': return { ...base, type: 'bookmark', props: { url: String(data.url ?? ''), title: String(data.title ?? ''), description: String(data.description ?? ''), image: String(data.image ?? '') } };
    case 'embed': return { ...base, type: 'embed', props: { url: String(data.url ?? ''), caption: String(data.caption ?? ''), align: data.align === 'center' || data.align === 'right' ? data.align : 'left', ...(Number(data.width) > 0 ? { width: Number(data.width) } : {}) } };
    case 'toc': return { ...base, type: 'toc' };
    case 'syncedBlock': return { ...base, type: 'syncedBlock', props: { syncSourceId: String(data.syncSourceId ?? ''), syncOriginal: data.syncOriginal !== false, ...color }, content: inline };
    case 'breadcrumb': return { ...base, type: 'breadcrumb' };
    case 'page': return { ...base, type: 'inlinePage', props: { pageId: String(data.pageId ?? '') } };
    case 'columnList': return { ...base, type: 'columnList', props: { columns: String(data.columns ? (Array.isArray(data.columns) ? (data.columns as unknown[]).length : 2) : 2) } };
    case 'textTable': return { ...base, type: 'textTable', props: { data: String(data.table ?? '{}') } };
    case 'htmlEmbed': return { ...base, type: 'htmlEmbed', props: { html: String(data.html ?? ''), preview: data.preview !== false } };
    case 'mermaid': return { ...base, type: 'mermaid', props: { code: String(data.code ?? ''), preview: data.preview !== false } };
    case 'tabs': return { ...base, type: 'tabs', props: { labels: String(data.labels ?? '["Tab 1"]'), contents: String(data.contents ?? '[""]'), active: Number(data.active ?? 0) } };
    default: return { ...base, type: 'paragraph', props: color, content: inline };
  }
}

/**
 * Convert stored BlockRecords into a BlockNote document, nesting by the stored
 * indent and grouping column children under their column-list block.
 */
export function blocksToBlockNote(blocks: BlockRecord[]): AnyPartialBlock[] {
  const roots: AnyPartialBlock[] = [];
  const stack: Array<{ depth: number; block: AnyPartialBlock }> = [];
  const columnLists = new Map<string, AnyPartialBlock>();
  for (const block of blocks) {
    const converted = blockRecordToBlockNote(block);
    const columnListId = typeof block.data?.columnListId === 'string' ? block.data.columnListId : null;
    if (columnListId && columnLists.has(columnListId)) {
      const parent = columnLists.get(columnListId)!;
      parent.children = parent.children ?? [];
      parent.children.push(converted);
      continue;
    }
    const depth = Math.max(0, Math.min(5, Number(block.data?.indent ?? 0)));
    while (stack.length && stack[stack.length - 1]!.depth >= depth) stack.pop();
    if (depth > 0 && stack.length) {
      const parent = stack[stack.length - 1]!.block;
      parent.children = parent.children ?? [];
      parent.children.push(converted);
    } else {
      roots.push(converted);
    }
    stack.push({ depth, block: converted });
    if (block.kind === 'columnList') columnLists.set(block.id, converted);
  }
  return roots;
}

function blockTypeToKind(block: AnyBlock): BlockKind {
  switch (block.type) {
    case 'heading': return (`heading${Math.min(4, Math.max(1, Number(block.props.level ?? 1)))}` as BlockKind);
    case 'bulletListItem': return 'bulleted';
    case 'numberedListItem': return 'numbered';
    case 'checkListItem': return 'checklist';
    case 'toggleListItem': return 'toggle';
    case 'codeBlock': return 'code';
    case 'divider': return 'divider';
    case 'image': return 'image';
    case 'video': return 'video';
    case 'audio': return 'audio';
    case 'file': return 'file';
    case 'table': return 'table';
    case 'quote': return 'quote';
    case 'callout': return 'callout';
    case 'toggle': {
      const level = Number(block.props.headingLevel ?? 0);
      return (level >= 1 && level <= 4 ? `toggleHeading${Math.min(4, Math.max(1, level))}` : 'toggle') as BlockKind;
    }
    case 'equation': return 'equation';
    case 'whiteboard': return 'whiteboard';
    case 'bookmark': return 'bookmark';
    case 'embed': return 'embed';
    case 'toc': return 'toc';
    case 'syncedBlock': return 'syncedBlock';
    case 'inlinePage': return 'page';
    case 'breadcrumb': return 'breadcrumb';
    case 'columnList': return 'columnList';
    case 'textTable': return 'textTable';
    case 'htmlEmbed': return 'htmlEmbed';
    case 'mermaid': return 'mermaid';
    case 'tabs': return 'tabs';
    default: return 'paragraph';
  }
}

function recordData(block: AnyBlock, depth: number): Json {
  const props = block.props ?? {};
  const data: Json = {};
  if (depth > 0) data.indent = depth;
  if (typeof props.backgroundColor === 'string' && props.backgroundColor !== 'default') data.color = props.backgroundColor;
  if (typeof props.backgroundColor === 'string' && props.backgroundColor !== 'default') data.backgroundColor = props.backgroundColor;
  if (typeof props.textColor === 'string' && props.textColor !== 'default') data.textColor = props.textColor;
  if (props.textAlignment === 'center' || props.textAlignment === 'right' || props.textAlignment === 'justify') {
    data.textAlignment = props.textAlignment;
  }
  switch (block.type) {
    case 'numberedListItem':
      if (typeof props.start === 'number' && Number.isInteger(props.start) && props.start > 1) {
        data.start = props.start;
      }
      break;
    case 'toggle':
      data.collapsed = Boolean(props.collapsed);
      if (Number(props.headingLevel) > 0) data.headingLevel = Number(props.headingLevel);
      break;
    case 'callout': data.icon = String(props.icon ?? '💡'); data.color = String(props.color ?? 'yellow'); break;
    case 'codeBlock': data.language = String(props.language ?? 'text'); break;
    case 'equation': data.expression = String(props.expression ?? ''); break;
    case 'whiteboard': {
      const parsed = (() => { try { return JSON.parse(String(props.data ?? '{}')) as Json; } catch { return {}; } })();
      data.elements = Array.isArray(parsed.elements) ? parsed.elements : [];
      if (typeof parsed.width === 'number') data.width = parsed.width;
      if (typeof parsed.height === 'number') data.height = parsed.height;
      if (parsed.viewport) data.viewport = parsed.viewport;
      break;
    }
    case 'image':
      data.url = String(props.url ?? '');
      data.caption = String(props.caption ?? '');
      data.name = String(props.name ?? '');
      if (typeof props.previewWidth === 'number' && props.previewWidth > 0) data.width = props.previewWidth;
      if (props.textAlignment && props.textAlignment !== 'left') data.align = String(props.textAlignment);
      break;
    case 'video': case 'audio':
      data.url = String(props.url ?? '');
      data.caption = String(props.caption ?? '');
      if (props.textAlignment && props.textAlignment !== 'left') data.align = String(props.textAlignment);
      break;
    case 'file': {
      const rawUrl = String(props.url ?? '');
      if (/^https?:\/\//i.test(rawUrl)) {
        data.url = rawUrl;
      } else {
        data.fileData = rawUrl;
      }
      data.caption = String(props.caption ?? '');
      data.name = String(props.name ?? '');
      if (props.displayMode === 'compact' || props.displayMode === 'card' || props.displayMode === 'inline') data.displayMode = props.displayMode;
      if (Number(props.height) > 0 && Number(props.height) !== 520) data.height = Number(props.height);
      if (Number(props.lastPage) > 1) data.lastPage = Number(props.lastPage);
      if (Number(props.fileSize) > 0) data.fileSize = Number(props.fileSize);
      if (props.fileMime) data.fileMime = String(props.fileMime);
      if (props.previewAssetId) data.previewAssetId = String(props.previewAssetId);
      if (props.metaJson) data.metaJson = String(props.metaJson);
      if (props.localPath) data.localPath = String(props.localPath);
      break;
    }
    case 'table': data.rows = rowsFromTableContent(block.content); data.tableJson = JSON.stringify(block.content); break;
    case 'bookmark': data.url = String(props.url ?? ''); data.title = String(props.title ?? ''); data.description = String(props.description ?? ''); data.image = String(props.image ?? ''); break;
    case 'embed':
      data.url = String(props.url ?? '');
      if (Number(props.width) > 0) data.width = Number(props.width);
      if (props.caption) data.caption = String(props.caption);
      if (props.align && props.align !== 'left') data.align = String(props.align);
      break;
    // The source block stores no syncSourceId (its own id is the source), so
    // omit the empty value: a `syncSourceId: ''` key would make the source look
    // changed on every pass and fight the vault's sync-group propagation.
    case 'syncedBlock':
      if (props.syncSourceId && props.syncOriginal === false) data.syncSourceId = String(props.syncSourceId);
      data.syncOriginal = props.syncOriginal !== false;
      break;
    case 'inlinePage': data.pageId = String(props.pageId ?? ''); break;
    case 'columnList': data.columns = Array.from({ length: Math.max(1, Math.min(5, Number.parseInt(String(props.columns ?? '2'), 10) || 2)) }, (_, index) => ({ id: `column-${index + 1}`, width: 100 / Math.max(1, Number.parseInt(String(props.columns ?? '2'), 10) || 2) })); break;
    case 'textTable': data.table = String(props.data ?? '{}'); break;
    case 'htmlEmbed': data.html = String(props.html ?? ''); data.preview = props.preview !== false; break;
    case 'mermaid': data.code = String(props.code ?? ''); data.preview = props.preview !== false; break;
    case 'tabs': data.labels = String(props.labels ?? '[]'); data.contents = String(props.contents ?? '[]'); data.active = Number(props.active ?? 0); break;
    default: break;
  }
  return data;
}

function recordContent(block: AnyBlock): string {
  if (['whiteboard', 'equation', 'toc', 'breadcrumb', 'columnList', 'inlinePage', 'textTable', 'htmlEmbed', 'mermaid', 'tabs'].includes(block.type)) return '';
  if (block.type === 'codeBlock') {
    const text = plainContentText(block.content);
    return text ? `<p>${escapeHtml(text)}</p>` : '';
  }
  const inline = inlineToHtml(block.content);
  return inline ? sanitizeContent(`<p>${inline}</p>`) : '';
}

/** Code blocks use BlockNote "plain" content: a string or an array of unstyled text. */
function plainContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Array<{ text?: string }>).map((item) => String(item?.text ?? '')).join('');
}

/**
 * Flatten a BlockNote document back into BlockRecord entries (id + input).
 * Child blocks become `data.indent`; column-list children keep their parent
 * and a column id so the stored workspace model stays flat.
 */
interface CachedRecordInput {
  fingerprint: string;
  depth: number;
  kind: NewBlockInput['kind'];
  content: string;
  checked: boolean;
  data: Record<string, unknown>;
}

// Converting every block (HTML serialization + sanitization) on each keystroke
// makes typing on multi-thousand-block pages take seconds per character.
// Unchanged blocks convert to the identical record, so cache by block id +
// a cheap content fingerprint and only re-convert what actually changed.
const recordInputCache = new Map<string, CachedRecordInput>();

function blockFingerprint(block: AnyBlock): string {
  try {
    return `${block.type}|${block.children?.length ?? 0}|${JSON.stringify(block.content ?? null)}|${JSON.stringify(block.props ?? null)}`;
  } catch {
    return '';
  }
}

export function blockNoteToBlockRecordEntries(bnBlocks: AnyBlock[], pageId: string): BlockNoteRecordEntry[] {
  if (recordInputCache.size > 120000) recordInputCache.clear();
  const entries: BlockNoteRecordEntry[] = [];
  const walk = (blocks: AnyBlock[], depth: number, columnParent?: { id: string; columns: string[] }): void => {
    for (const block of blocks) {
      const fingerprint = blockFingerprint(block);
      const cached = fingerprint ? recordInputCache.get(block.id) : undefined;
      let kind: NewBlockInput['kind'];
      let content: string;
      let checked: boolean;
      let data: Record<string, unknown>;
      if (cached && cached.fingerprint === fingerprint && cached.depth === depth) {
        kind = cached.kind;
        content = cached.content;
        checked = cached.checked;
        data = { ...cached.data };
      } else {
        kind = blockTypeToKind(block);
        data = recordData(block, depth);
        content = recordContent(block);
        checked = block.type === 'checkListItem' ? Boolean(block.props.checked) : false;
        if (fingerprint) {
          recordInputCache.set(block.id, { fingerprint, depth, kind, content, checked, data: { ...data } });
        }
      }
      if (columnParent) {
        data.columnListId = columnParent.id;
        const columnIndex = entries.filter((entry) => entry.input.data?.columnListId === columnParent.id).length % Math.max(1, columnParent.columns.length);
        data.columnId = columnParent.columns[columnIndex] ?? columnParent.columns[0] ?? 'column-1';
      }
      const input: NewBlockInput = {
        kind,
        content,
        checked,
        data,
      };
      entries.push({ id: block.id, input });
      const columns = kind === 'columnList' && Array.isArray(data.columns)
        ? (data.columns as Array<{ id?: string }>).map((column) => String(column.id ?? 'column-1'))
        : undefined;
      if (block.children?.length) walk(block.children, depth + 1, columns ? { id: block.id, columns } : columnParent);
    }
  };
  walk(bnBlocks, 0);
  return entries;
}

export function blockNoteToBlockRecords(bnBlocks: AnyBlock[], pageId: string): NewBlockInput[] {
  void pageId;
  return blockNoteToBlockRecordEntries(bnBlocks, pageId).map((entry) => entry.input);
}

/** Stable signature used by the save layer to detect real changes. */
export function recordSignature(input: NewBlockInput): string {
  return JSON.stringify({ kind: input.kind, content: input.content ?? '', checked: Boolean(input.checked), data: input.data ?? {} });
}
