import type { BlockKind, BlockRecord, NewBlockInput, WhiteboardData } from '../../../shared/types.js';
import { sanitizeContent } from '../../../shared/content.js';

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

const MENTION_CLASS = 'notion-page-mention-token';
const PAGE_LINK_CLASS = 'notion-page-mention-token is-page-link';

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
  if (styles.textColor) clean.textColor = styles.textColor;
  if (styles.backgroundColor) clean.backgroundColor = styles.backgroundColor;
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
      if (color) delta.textColor = color;
      if (background) delta.backgroundColor = background;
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
  if (styles.textColor) html = `<span style="color:${escapeHtml(String(styles.textColor))}">${html}</span>`;
  if (styles.backgroundColor) html = `<span style="background-color:${escapeHtml(String(styles.backgroundColor))}">${html}</span>`;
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
  const color = typeof data.color === 'string' && data.color !== 'default' ? { backgroundColor: data.color } : {};
  switch (block.kind) {
    case 'paragraph': return { ...base, type: 'paragraph', props: color, content: inline };
    case 'heading1': return { ...base, type: 'heading', props: { level: 1, ...color }, content: inline };
    case 'heading2': return { ...base, type: 'heading', props: { level: 2, ...color }, content: inline };
    case 'heading3': return { ...base, type: 'heading', props: { level: 3, ...color }, content: inline };
    case 'heading4': return { ...base, type: 'heading', props: { level: 4, ...color }, content: inline };
    case 'toggle': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 0 }, content: inline };
    case 'toggleHeading1': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 1 }, content: inline };
    case 'toggleHeading2': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 2 }, content: inline };
    case 'toggleHeading3': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 3 }, content: inline };
    case 'toggleHeading4': return { ...base, type: 'toggle', props: { collapsed: Boolean(data.collapsed), headingLevel: 4 }, content: inline };
    case 'bulleted': return { ...base, type: 'bulletListItem', content: inline };
    case 'numbered': return { ...base, type: 'numberedListItem', content: inline };
    case 'checklist': return { ...base, type: 'checkListItem', props: { checked: block.checked }, content: inline };
    case 'quote': return { ...base, type: 'quote', content: inline };
    case 'callout': return { ...base, type: 'callout', props: { icon: String(data.icon ?? '💡'), color: String(data.color ?? 'yellow') }, content: inline };
    case 'code': return { ...base, type: 'codeBlock', props: { language: String(data.language ?? 'text') }, content: plainInlineText(inline) };
    case 'divider': return { ...base, type: 'divider' };
    case 'equation': return { ...base, type: 'equation', props: { expression: String(data.expression ?? plainInlineText(inline)) } };
    case 'whiteboard': {
      const board = whiteboardProps(data);
      return { ...base, type: 'whiteboard', props: { data: JSON.stringify(board), width: board.width ?? 0, height: board.height ?? 0 } };
    }
    case 'image': return { ...base, type: 'image', props: { url: String(data.url ?? ''), caption: String(data.caption ?? ''), name: String(data.name ?? ''), ...(typeof data.width === 'number' ? { previewWidth: data.width } : {}) } };
    case 'video': return { ...base, type: 'video', props: { url: String(data.url ?? ''), caption: String(data.caption ?? '') } };
    case 'audio': return { ...base, type: 'audio', props: { url: String(data.url ?? ''), caption: String(data.caption ?? '') } };
    case 'file': return { ...base, type: 'file', props: { url: String(data.fileData || data.url || ''), caption: String(data.caption ?? ''), name: String(data.name ?? '') } };
    case 'table': return { ...base, type: 'table', content: tableContentFromRows(Array.isArray(data.rows) ? data.rows as unknown[][] : []) };
    case 'bookmark': return { ...base, type: 'bookmark', props: { url: String(data.url ?? ''), title: String(data.title ?? ''), description: String(data.description ?? ''), image: String(data.image ?? '') } };
    case 'embed': return { ...base, type: 'embed', props: { url: String(data.url ?? '') } };
    case 'toc': return { ...base, type: 'toc' };
    case 'syncedBlock': return { ...base, type: 'syncedBlock', props: { syncSourceId: String(data.syncSourceId ?? ''), syncOriginal: data.syncOriginal !== false }, content: inline };
    case 'breadcrumb': return { ...base, type: 'breadcrumb' };
    case 'page': return { ...base, type: 'inlinePage', props: { pageId: String(data.pageId ?? '') } };
    case 'columnList': return { ...base, type: 'columnList', props: { columns: String(data.columns ? (Array.isArray(data.columns) ? (data.columns as unknown[]).length : 2) : 2) } };
    default: return { ...base, type: 'paragraph', content: inline };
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
    case 'toggle': return 'toggle';
    case 'equation': return 'equation';
    case 'whiteboard': return 'whiteboard';
    case 'bookmark': return 'bookmark';
    case 'embed': return 'embed';
    case 'toc': return 'toc';
    case 'syncedBlock': return 'syncedBlock';
    case 'inlinePage': return 'page';
    case 'breadcrumb': return 'breadcrumb';
    case 'columnList': return 'columnList';
    default: return 'paragraph';
  }
}

function recordData(block: AnyBlock, depth: number): Json {
  const props = block.props ?? {};
  const data: Json = {};
  if (depth > 0) data.indent = depth;
  if (typeof props.backgroundColor === 'string' && props.backgroundColor !== 'default') data.color = props.backgroundColor;
  switch (block.type) {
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
    case 'image': data.url = String(props.url ?? ''); data.caption = String(props.caption ?? ''); data.name = String(props.name ?? ''); if (typeof props.previewWidth === 'number') data.width = props.previewWidth; break;
    case 'video': case 'audio': data.url = String(props.url ?? ''); data.caption = String(props.caption ?? ''); break;
    case 'file': data.fileData = String(props.url ?? ''); data.caption = String(props.caption ?? ''); data.name = String(props.name ?? ''); break;
    case 'table': data.rows = rowsFromTableContent(block.content); break;
    case 'bookmark': data.url = String(props.url ?? ''); data.title = String(props.title ?? ''); data.description = String(props.description ?? ''); data.image = String(props.image ?? ''); break;
    case 'embed': data.url = String(props.url ?? ''); break;
    // The source block stores no syncSourceId (its own id is the source), so
    // omit the empty value: a `syncSourceId: ''` key would make the source look
    // changed on every pass and fight the vault's sync-group propagation.
    case 'syncedBlock':
      if (props.syncSourceId) data.syncSourceId = String(props.syncSourceId);
      data.syncOriginal = props.syncOriginal !== false;
      break;
    case 'inlinePage': data.pageId = String(props.pageId ?? ''); break;
    case 'columnList': data.columns = Array.from({ length: Math.max(1, Math.min(5, Number.parseInt(String(props.columns ?? '2'), 10) || 2)) }, (_, index) => ({ id: `column-${index + 1}`, width: 100 / Math.max(1, Number.parseInt(String(props.columns ?? '2'), 10) || 2) })); break;
    default: break;
  }
  return data;
}

function recordContent(block: AnyBlock): string {
  if (block.type === 'whiteboard' || block.type === 'equation' || block.type === 'toc' || block.type === 'breadcrumb' || block.type === 'columnList' || block.type === 'inlinePage') return '';
  if (block.type === 'codeBlock') return `<p>${escapeHtml(plainContentText(block.content))}</p>`;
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
export function blockNoteToBlockRecordEntries(bnBlocks: AnyBlock[], pageId: string): BlockNoteRecordEntry[] {
  const entries: BlockNoteRecordEntry[] = [];
  const walk = (blocks: AnyBlock[], depth: number, columnParent?: { id: string; columns: string[] }): void => {
    for (const block of blocks) {
      const kind = blockTypeToKind(block);
      const data = recordData(block, depth);
      if (columnParent) {
        data.columnListId = columnParent.id;
        const columnIndex = entries.filter((entry) => entry.input.data?.columnListId === columnParent.id).length % Math.max(1, columnParent.columns.length);
        data.columnId = columnParent.columns[columnIndex] ?? columnParent.columns[0] ?? 'column-1';
      }
      const input: NewBlockInput = {
        kind,
        content: recordContent(block),
        checked: block.type === 'checkListItem' ? Boolean(block.props.checked) : false,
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
