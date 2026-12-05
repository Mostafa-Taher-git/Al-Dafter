import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowUp, Bold, Bookmark, Check, CheckSquare2, ChevronDown, ChevronLeft, ChevronRight,
  Code2, Copy, Download, FileText, Globe2, Heading1, Heading2, Heading3, Heading4,
  Highlighter, Image, Italic, Link, List, ListChecks, ListOrdered, ListTree,
  Home,
  MessageSquare, Minus, MoreHorizontal, Palette, PenTool, Play, Plus, Quote, Search,
  Sigma, Strikethrough, Table2, Trash2, Type, Underline, Upload, Video, Volume2, WrapText, X, Columns3,
} from 'lucide-react';
import { api } from '../api';
import type {
  BlockKind, BlockMoveOptions, BlockRecord, BacklinkRecord, DatabaseRecord, DatabaseViewType, NewBlockInput, PageDetail, PageRecord, WhiteboardData,
} from '../../shared/types.js';
import { coverUrl, isCoverGradient, PageIcon } from './PageIcon';
import { IconPicker } from './IconPicker';
import { AssetImage, uploadAsset, useAssetUrl } from '../assets';
import { DatabaseView } from './DatabaseView';
import { AudioBlock, BookmarkBlock, EquationBlock, EmbedBlock, FileBlock, ImageBlock, TableBlock, TocBlock, VideoBlock } from './BlockExtras';
import { inlineMathHtml } from '../../shared/math.js';
import { BLOCK_CLIPBOARD_MIME, htmlToBlockInputs, parseBlockClipboard, plainTextToBlockInputs, serializeBlockClipboard } from '../clipboard';
import { PageComments } from './PageComments';
import { editedLabel } from '../edited-label';
import { WhiteboardView } from './WhiteboardView';
import { emojiLabel, emojiMatches } from './emoji-shortcodes.js';

export const BLOCK_LABELS: Record<BlockKind, string> = {
  paragraph: 'Text',
  heading1: 'Heading 1',
  heading2: 'Heading 2',
  heading3: 'Heading 3',
  heading4: 'Heading 4',
  toggle: 'Toggle list',
  toggleHeading1: 'Toggle heading 1',
  toggleHeading2: 'Toggle heading 2',
  toggleHeading3: 'Toggle heading 3',
  toggleHeading4: 'Toggle heading 4',
  table: 'Table',
  image: 'Image',
  audio: 'Audio',
  embed: 'Web embed',
  toc: 'Table of contents',
  equation: 'Equation',
  whiteboard: 'Whiteboard',
  bulleted: 'Bulleted list',
  numbered: 'Numbered list',
  checklist: 'To-do list',
  quote: 'Quote',
  callout: 'Callout',
  code: 'Code',
  divider: 'Divider',
  video: 'Video',
  bookmark: 'Bookmark',
  file: 'File',
  syncedBlock: 'Synced block',
  columnList: 'Columns',
  breadcrumb: 'Breadcrumb',
  page: 'Page',
};

export const BLOCK_ICONS: Record<BlockKind, React.ReactNode> = {
  paragraph: <Type size={15} />,
  heading1: <Heading1 size={15} />,
  heading2: <Heading2 size={15} />,
  heading3: <Heading3 size={15} />,
  heading4: <Heading4 size={15} />,
  toggle: <ChevronRight size={15} />,
  toggleHeading1: <Heading1 size={15} />,
  toggleHeading2: <Heading2 size={15} />,
  toggleHeading3: <Heading3 size={15} />,
  toggleHeading4: <Heading4 size={15} />,
  table: <Table2 size={15} />,
  image: <Image size={15} />,
  audio: <Volume2 size={15} />,
  embed: <Globe2 size={15} />,
  toc: <ListTree size={15} />,
  equation: <Sigma size={15} />,
  whiteboard: <PenTool size={15} />,
  bulleted: <List size={15} />,
  numbered: <ListOrdered size={15} />,
  checklist: <ListChecks size={15} />,
  quote: <Quote size={15} />,
  callout: <MoreHorizontal size={15} />,
  code: <Code2 size={15} />,
  divider: <Minus size={15} />,
  video: <Video size={15} />,
  bookmark: <Bookmark size={15} />,
  file: <FileText size={15} />,
  syncedBlock: <Link size={15} />,
  columnList: <Columns3 size={15} />,
  breadcrumb: <Home size={15} />,
  page: <FileText size={15} />,
};

export const BLOCK_GROUPS: Array<{ label: string; kinds: BlockKind[] }> = [
  { label: 'Basic blocks', kinds: ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'bulleted', 'numbered', 'checklist', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'callout', 'quote', 'table', 'divider'] },
  { label: 'Media', kinds: ['image', 'audio', 'video', 'code', 'file', 'bookmark', 'embed'] },
  { label: 'Advanced', kinds: ['toc', 'equation', 'syncedBlock', 'whiteboard', 'breadcrumb'] },
];

export const BLOCK_SHORTCUTS: Partial<Record<BlockKind, string>> = {
  heading1: '#', heading2: '##', heading3: '###', heading4: '####',
  bulleted: '-', numbered: '1.', checklist: '[]',
  toggleHeading1: '# >', toggleHeading2: '## >', toggleHeading3: '### >', toggleHeading4: '#### >',
  toggle: '>', quote: '"', divider: '---', code: '```',
};

export type SlashItem = { kind: BlockKind; columnCount?: number } | { page: PageRecord } | { createPage: true } | { database: DatabaseViewType } | { action: 'delete' | 'duplicate' };

/** Help TEXT: /h1 /h2 /h3 jump straight to that heading. */
export function slashKindAlias(query: string): BlockKind | null {
  const aliases: Record<string, BlockKind> = { h1: 'heading1', h2: 'heading2', h3: 'heading3', h4: 'heading4' };
  return aliases[query.toLowerCase()] ?? null;
}

export function slashItems(query: string, pages: PageRecord[], includeExtras: boolean): SlashItem[] {
  const normalized = query.toLowerCase();
  const alias = slashKindAlias(normalized);
  if (alias) return [{ kind: alias }];
  const kinds = BLOCK_GROUPS.flatMap((group) => group.kinds)
    .filter((kind) => kind !== 'columnList' && BLOCK_LABELS[kind].toLowerCase().includes(normalized));
  const databaseItems: SlashItem[] = [];
  const columnItems: SlashItem[] = includeExtras
    ? [2, 3, 4, 5]
      .filter((count) => `${count} columns`.includes(normalized))
      .map((count) => ({ kind: 'columnList' as const, columnCount: count }))
    : [];
  if (includeExtras) {
    if ('table view'.includes(normalized)) databaseItems.push({ database: 'table' });
    if ('board view'.includes(normalized)) databaseItems.push({ database: 'board' });
  }
  const exactKindMatch = kinds.some((kind) => BLOCK_LABELS[kind].toLowerCase() === normalized);
  const prioritizedDatabases = normalized.length > 0 && !exactKindMatch
    && databaseItems.some((item) => 'database' in item && `${item.database} view`.startsWith(normalized));
  const prioritizedColumns = normalized.length > 0 && !exactKindMatch && !prioritizedDatabases && columnItems.length > 0;
  const items: SlashItem[] = prioritizedColumns ? [...columnItems] : prioritizedDatabases ? [...databaseItems] : [];
  if (includeExtras) {
    if (!prioritizedDatabases && !prioritizedColumns) items.push(...kinds.map((kind) => ({ kind })));
    if ('page'.includes(normalized)) items.push({ createPage: true });
    items.push(...pages.filter((page) => !page.hiddenInTree && page.title.toLowerCase().includes(normalized)).slice(0, 5).map((page) => ({ page })));
    if (normalized.length >= 3 && 'delete'.includes(normalized)) items.push({ action: 'delete' });
    if (normalized.length >= 3 && 'duplicate'.includes(normalized)) items.push({ action: 'duplicate' });
    if (!prioritizedDatabases && !prioritizedColumns) items.push(...columnItems, ...databaseItems);
  } else {
    items.push(...kinds.map((kind) => ({ kind })));
  }
  return items;
}

export const BLOCK_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
export const CODE_LANGUAGES = ['Plain text', 'JavaScript', 'TypeScript', 'HTML', 'CSS', 'JSON', 'Python', 'SQL', 'Shell'] as const;

export const COVER_OPTIONS = [
  { name: 'Books', value: '/covers/notes-books.jpg' },
  { name: 'Graphic design', value: '/covers/graphic-design.jpg' },
  { name: 'Flutter', value: '/covers/flutter.jpg' },
  { name: 'Ideas', value: '/covers/ideas.jpg' },
  { name: 'Programming', value: '/covers/programming.jpg' },
  { name: 'Courses', value: '/covers/course-calculus.jpg' },
  { name: 'Computer science', value: '/covers/course-cs.jpg' },
  { name: 'Writing', value: '/covers/course-writing.jpg' },
];

// Notion-style Color & Gradient gallery. Rendered directly rather than as an
// image URL so CSS gradients resolve inside the background-image surface.
export const COVER_GRADIENTS = [
  { name: 'Peach', value: 'linear-gradient(135deg, #ffd8c6 0%, #ffe8d6 55%, #fff3e5 100%)' },
  { name: 'Sunset', value: 'linear-gradient(135deg, #ff9a76 0%, #ffd08a 52%, #ffe9b8 100%)' },
  { name: 'Sky', value: 'linear-gradient(135deg, #9fd8ff 0%, #c7e8ff 55%, #eaf7ff 100%)' },
  { name: 'Lemon', value: 'linear-gradient(135deg, #f7d54d 0%, #fbe873 55%, #fff6b3 100%)' },
  { name: 'Lilac', value: 'linear-gradient(135deg, #cfb7f2 0%, #e3d4fb 55%, #f4ecff 100%)' },
  { name: 'Mint', value: 'linear-gradient(135deg, #a8e6cf 0%, #cdf3e1 55%, #ecfbf3 100%)' },
  { name: 'Rose', value: 'linear-gradient(135deg, #ffc1d1 0%, #ffdbe5 55%, #fff0f4 100%)' },
  { name: 'Slate', value: 'linear-gradient(135deg, #aab8c9 0%, #c6d1de 55%, #e8eef4 100%)' },
  { name: 'Midnight', value: 'linear-gradient(135deg, #24354d 0%, #3f5a7d 55%, #6f8db3 100%)' },
  { name: 'Ember', value: 'linear-gradient(135deg, #4c1d1d 0%, #8a3a2a 55%, #d07a4e 100%)' },
  { name: 'Forest', value: 'linear-gradient(135deg, #173b2c 0%, #2c6249 55%, #66a382 100%)' },
  { name: 'Grape', value: 'linear-gradient(135deg, #2e1d4c 0%, #5b3a8a 55%, #9b7ac9 100%)' },
];

/** Offline texture/pattern covers used by the gallery and the curated tab. */
export const COVER_PATTERNS = [
  { name: 'Linen', value: 'repeating-linear-gradient(45deg, #d8d3c6 0 6px, #cfc9b9 6px 9px)' },
  { name: 'Paper weave', value: 'repeating-linear-gradient(0deg, #e4e0d5 0 3px, #d5d0c2 3px 6px), repeating-linear-gradient(90deg, #e4e0d5 0 3px, #d5d0c2 3px 6px)' },
  { name: 'Slate grain', value: 'radial-gradient(circle at 20% 30%, #6f7a86 0 2px, transparent 3px), radial-gradient(circle at 70% 60%, #8b949e 0 1px, transparent 2px), #5d6874' },
  { name: 'Sand dune', value: 'repeating-radial-gradient(ellipse at 30% 120%, #d7b68f 0 12px, #c9a67c 12px 24px)' },
  { name: 'Blue print', value: 'repeating-linear-gradient(90deg, #1d3b5c 0 2px, transparent 2px 16px), repeating-linear-gradient(0deg, #1d3b5c 0 2px, transparent 2px 16px), #e8eef6' },
  { name: 'Botanical', value: 'repeating-linear-gradient(135deg, #dbe6d6 0 10px, #c8d8c2 10px 20px)' },
  { name: 'Ink wash', value: 'radial-gradient(circle at 70% 20%, #4b5563 0%, transparent 55%), radial-gradient(circle at 20% 80%, #9ca3af 0%, transparent 50%), #e5e7eb' },
  { name: 'Weathered', value: 'repeating-linear-gradient(12deg, #b9ada0 0 4px, #a89a8b 4px 8px)' },
];

/** Curated photography shown in the Unsplash tab (works online; gallery remains usable offline). */
export const COVER_UNSPLASH = [
  { name: 'Star field', value: 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=800&q=80' },
  { name: 'Earth horizon', value: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=800&q=80' },
  { name: 'Deep space', value: 'https://images.unsplash.com/photo-1419242902214-272b3f66ee7a?w=800&q=80' },
  { name: 'Milky way', value: 'https://images.unsplash.com/photo-1534796636912-3b95b3ab5986?w=800&q=80' },
  { name: 'Mountain lake', value: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=800&q=80' },
  { name: 'Forest', value: 'https://images.unsplash.com/photo-1441974231531-c6227db76b6e?w=800&q=80' },
  { name: 'Foggy hills', value: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=800&q=80' },
  { name: 'Night peak', value: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?w=800&q=80' },
];

export const COVER_SOLIDS = [
  { name: 'Red', value: '#ffe2dd' }, { name: 'Orange', value: '#fbdcb8' }, { name: 'Yellow', value: '#fdecc8' },
  { name: 'Green', value: '#dbeddb' }, { name: 'Blue', value: '#d3e5ef' }, { name: 'Purple', value: '#e8deee' },
  { name: 'Pink', value: '#f5e0e9' }, { name: 'Brown', value: '#eee0da' }, { name: 'Gray', value: '#e3e2e0' },
];

export const TEMPLATES: Array<{ name: string; description: string; blocks: NewBlockInput[] }> = [
  {
    name: 'Meeting notes', description: 'Agenda, decisions, and action items',
    blocks: [
      { kind: 'heading2', content: '<p>Meeting notes</p>' },
      { kind: 'paragraph', content: '<p>Date · Attendees</p>' },
      { kind: 'heading3', content: '<p>Agenda</p>' },
      { kind: 'bulleted', content: '<p>Topic one</p>' },
      { kind: 'heading3', content: '<p>Action items</p>' },
      { kind: 'checklist', content: '<p>Follow up</p>' },
    ],
  },
  {
    name: 'Project plan', description: 'Goals, milestones, and tasks',
    blocks: [
      { kind: 'heading2', content: '<p>Project plan</p>' },
      { kind: 'paragraph', content: '<p>What are we building, and why?</p>' },
      { kind: 'heading3', content: '<p>Milestones</p>' },
      { kind: 'checklist', content: '<p>Define the scope</p>' },
      { kind: 'checklist', content: '<p>Build the first version</p>' },
      { kind: 'checklist', content: '<p>Review and ship</p>' },
    ],
  },
  {
    name: 'Weekly review', description: 'Wins, lessons, and next week',
    blocks: [
      { kind: 'heading2', content: '<p>Weekly review</p>' },
      { kind: 'heading3', content: '<p>Wins</p>' },
      { kind: 'bulleted', content: '<p>Something that went well</p>' },
      { kind: 'heading3', content: '<p>Lessons</p>' },
      { kind: 'paragraph', content: '<p>What would I do differently?</p>' },
      { kind: 'heading3', content: '<p>Next week</p>' },
      { kind: 'checklist', content: '<p>Choose the most important task</p>' },
    ],
  },
];

export interface PendingSave {
  id: string;
  content: string;
  kind?: BlockKind;
  checked?: boolean;
  data?: Record<string, unknown>;
  expectedRevision?: number;
  attempts?: number;
  revisionAdjusted?: boolean;
  historyRecorded?: boolean;
}

export interface ColumnSpec {
  id: string;
  width: number;
}


export function columnSpecs(block: BlockRecord): ColumnSpec[] {
  return Array.isArray(block.data.columns)
    ? block.data.columns.filter((column): column is ColumnSpec => Boolean(column && typeof column === 'object' && typeof (column as { id?: unknown }).id === 'string' && typeof (column as { width?: unknown }).width === 'number')).slice(0, 5)
    : [];
}

export interface EditorProps {
  detail: PageDetail;
  pages: PageRecord[];
  profileName: string;
  database: DatabaseRecord | null;
  saving: boolean;
  focusTitle: boolean;
  focusBlockId: string | null;
  onFocused: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onTitleSave: (title: string, icon: string) => Promise<void>;
  onCoverSave: (cover: string | null, coverPosition: string | null) => Promise<void>;
  onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => Promise<string | null>;
  onInsertBlocks: (blocks: NewBlockInput[]) => Promise<void>;
  onCreateChildPage: () => Promise<PageRecord | null>;
  onCreateDatabase: (viewType?: DatabaseViewType) => Promise<void>;
  onSaveBlock: (id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number, data?: Record<string, unknown>) => Promise<number>;
  onRecordEdit: (id: string, before: BlockRecord, after: BlockRecord) => void;
  onMoveBlock: (id: string, afterId: string | null, options?: BlockMoveOptions) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onDuplicateBlock: (id: string) => Promise<void>;
  commentsRequest: { pageId: string; token: number } | null;
  onCommentCountChange: (count: number) => void;
  onOpenPage: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center', nav?: string[]) => void;
  onError: (message: string) => void;
  onDatabaseChanged: () => Promise<void>;
  onCustomizeLayout?: (anchor: { left: number; top: number }) => void;
  onImport?: () => void;
}

export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function htmlFragment(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

export function insertHtmlAtRange(range: Range, html: string): void {
  range.deleteContents();
  const fragment = htmlFragment(html);
  const last = fragment.lastChild;
  range.insertNode(fragment);
  if (last) {
    const caret = document.createRange();
    caret.setStartAfter(last);
    caret.collapse(true);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(caret);
  }
}

export function convertInlineMathAtCaret(editor: HTMLElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return false;
  const node = selection.anchorNode;
  if (!(node instanceof Text) || node.parentElement?.closest('code,pre,.inline-equation')) return false;
  const before = node.textContent?.slice(0, selection.anchorOffset) ?? '';
  const match = /\$\$([^$\n]+)\$\$$/.exec(before);
  if (!match) return false;
  const start = selection.anchorOffset - match[0].length;
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, selection.anchorOffset);
  insertHtmlAtRange(range, inlineMathHtml(match[1] ?? ''));
  return true;
}

export function wrapSelectionInMath(editor: HTMLElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return false;
  const expression = selection.toString().trim();
  if (!expression) return false;
  insertHtmlAtRange(range, inlineMathHtml(expression));
  return true;
}

export function mentionTriggerAtCaret(editor: HTMLElement): { range: Range; query: string; kind: '@' | '[[' | ':' | '+' } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
  const node = selection.anchorNode;
  if (!(node instanceof Text) || node.parentElement?.closest('code,pre,.inline-equation')) return null;
  const before = node.textContent?.slice(0, selection.anchorOffset) ?? '';
  const bracket = /\[\[([^\[\]\n]*)$/.exec(before);
  // Help TEXT "+ commands": type + at the start of a line for the page menu
  // (create-first); [[ is the link-first variant above.
  const plus = /^\+([^\s+]*)$/.exec(before);
  const at = /(?:^|\s)@([^\s@]*)$/.exec(before);
  // Help TEXT: "Type : followed by the name of the emoji you want, like :fire".
  // Require a word boundary before ':' so "Note: text" never opens the menu.
  const colon = /(?:^|[\s(])\:([a-zA-Z0-9_+\-]{0,24})$/.exec(before);
  const match = bracket ?? plus ?? at ?? colon;
  if (!match) return null;
  const start = selection.anchorOffset - match[0].length + (bracket ? 0 : 1);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, selection.anchorOffset);
  return { range, query: (match[1] ?? '').trim(), kind: bracket ? '[[' : plus ? '+' : at ? '@' : ':' };
}

export function textBoundary(editor: HTMLElement, end: boolean): { node: Node; offset: number } {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    last = node;
    node = walker.nextNode();
  }
  if (end && last) return { node: last, offset: last.textContent?.length ?? 0 };
  if (!end && last) {
    const firstWalker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const first = firstWalker.nextNode();
    if (first) return { node: first, offset: 0 };
  }
  return { node: editor, offset: end ? editor.childNodes.length : 0 };
}

export function BlockHandleIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="block-handle-icon">
      <path d="M6.25 4a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m5 0a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m1.25 7.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5M6.25 10a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m6.25 7.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5M6.25 16a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0" />
    </svg>
  );
}

export function BlockPlusIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="block-plus-icon">
      <path d="M10 3.59a.66.66 0 0 1 .66.66v5.09h5.09a.66.66 0 0 1 0 1.32h-5.09v5.09a.66.66 0 0 1-1.32 0v-5.09H4.25a.66.66 0 0 1 0-1.32h5.09V4.25a.66.66 0 0 1 .66-.66" />
    </svg>
  );
}

export function BlockMenu({
  block, query, selectedIndex, onKind, pages, onPage, onCreatePage, onCreateDatabase, onAction, style, footer,
  variant = 'slash', onColor, onClose, editedLabel, profileName, blockText,
}: {
  block: BlockRecord;
  query: string;
  selectedIndex: number;
  onKind: (kind: BlockKind, columnCount?: number) => void;
  pages: PageRecord[];
  onPage: (page: PageRecord) => void;
  onCreatePage?: () => Promise<void>;
  onAction?: (action: 'delete' | 'duplicate') => void;
  onCreateDatabase?: (type: DatabaseViewType) => void;
  style?: React.CSSProperties;
  footer?: React.ReactNode;
  variant?: 'slash' | 'action';
  onColor?: (color: string) => void;
  onClose?: () => void;
  editedLabel?: string;
  profileName?: string;
  blockText?: string;
}): React.ReactElement {
  const [submenu, setSubmenu] = useState<'turn' | 'color' | null>(null);
  // Help TEXT: typing /turn or /color in the slash menu opens that submenu.
  useEffect(() => {
    if (!query) return;
    const q = query.toLowerCase();
    if (q.startsWith('color') || q.startsWith('colour')) setSubmenu('color');
    else if (q.startsWith('turn')) setSubmenu('turn');
  }, [query]);
  const [actionQuery, setActionQuery] = useState('');
  const [submenuFocusRequest, setSubmenuFocusRequest] = useState(0);
  const pendingSubmenuFocus = useRef(false);
  const submenuRef = useRef<HTMLDivElement>(null);
  const items = slashItems(query, pages, variant === 'slash');
  const itemIndex = (predicate: (item: SlashItem) => boolean): number => items.findIndex(predicate);
  const pageItems = items.filter((item): item is { page: PageRecord } => 'page' in item);
  const databaseItems = items.filter((item): item is { database: DatabaseViewType } => 'database' in item);
  const actionItems = items.filter((item): item is { action: 'delete' | 'duplicate' } => 'action' in item);
  const columnItems = items.filter((item): item is { kind: 'columnList'; columnCount: number } => 'kind' in item && item.kind === 'columnList' && typeof item.columnCount === 'number');
  // Opening a submenu by click moves focus into it (hover keeps focus in the search
  // field, matching Notion).
  useEffect(() => {
    if (!pendingSubmenuFocus.current) return;
    pendingSubmenuFocus.current = false;
    submenuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled), button[role="menuitemradio"]:not(:disabled)')?.focus();
  }, [submenu, submenuFocusRequest]);
  const openSubmenu = (kind: 'turn' | 'color'): void => {
    pendingSubmenuFocus.current = true;
    setSubmenu(kind);
    setSubmenuFocusRequest((value) => value + 1);
  };
  const kindButton = (kind: BlockKind, onChoose: () => void): React.ReactElement => (
    <button
      type="button" role="menuitem" key={kind} aria-label={BLOCK_LABELS[kind]}
      className={block.kind === kind ? 'is-selected' : ''}
      onMouseDown={(event) => event.preventDefault()} onClick={onChoose}
    >
      <span className="block-menu-icon">{BLOCK_ICONS[kind]}</span>
      <span className="block-menu-label">{BLOCK_LABELS[kind]}</span>
      {BLOCK_SHORTCUTS[kind] && <kbd>{BLOCK_SHORTCUTS[kind]}</kbd>}
      {block.kind === kind && <Check size={13} />}
    </button>
  );

  const allKinds = BLOCK_GROUPS.flatMap((group) => group.kinds);
  const submenuPanel = (
    <>
      {submenu === 'turn' && (
        <div ref={submenuRef} className="block-submenu block-turn-menu" role="menu" aria-label="Turn into">
          <div className="block-menu-title block-submenu-title">
            <button type="button" className="block-submenu-back" aria-label="Back to block actions" onMouseDown={(event) => event.preventDefault()} onClick={() => setSubmenu(null)}><ChevronLeft size={14} /></button>
            Turn into
          </div>
          {allKinds.map((kind) => kindButton(kind, () => { setSubmenu(null); onKind(kind); }))}
        </div>
      )}
      {submenu === 'color' && (
        <div ref={submenuRef} className="block-submenu block-color-submenu" role="menu" aria-label="Color">
          <div className="block-menu-title block-submenu-title">
            <button type="button" className="block-submenu-back" aria-label="Back to block actions" onMouseDown={(event) => event.preventDefault()} onClick={() => setSubmenu(null)}><ChevronLeft size={14} /></button>
            Color
          </div>
          <div className="block-color-grid">
            {BLOCK_COLORS.map((color) => (
              <button
                type="button" role="menuitemradio" key={color} aria-label={`${color} block color`}
                aria-checked={String(block.data.color ?? 'default') === color}
                className={`block-color-swatch block-color-${color}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => { setSubmenu(null); onColor?.(color); }}
              >
                <span />{color === 'default' ? 'Default' : color}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  if (variant === 'action') {
    const text = blockText ?? '';
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const needle = actionQuery.trim().toLowerCase();
    const matches = needle ? allKinds.filter((kind) => BLOCK_LABELS[kind].toLowerCase().includes(needle)) : [];
    return createPortal(
      <div
        className="block-menu block-action-menu"
        style={style ?? { position: 'fixed', visibility: 'hidden' }}
        role="menu" aria-label="Block actions" aria-orientation="vertical"
      >
        <div className="mobile-sheet-handle" aria-hidden="true" />
        <label className="popover-search-box block-menu-search">
          <Search size={14} aria-hidden="true" />
          <input
            autoFocus type="text" value={actionQuery}
            onChange={(event) => { setActionQuery(event.target.value); setSubmenu(null); }}
            placeholder="Search actions..." aria-label="Search block actions"
          />
        </label>
        {needle ? (
          <>
            <div className="block-menu-title">Actions</div>
            {matches.map((kind) => kindButton(kind, () => onKind(kind)))}
            {matches.length === 0 && <p className="block-menu-empty">No matching actions</p>}
          </>
        ) : (
          <>
            <div className="block-menu-title">Text</div>
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={submenu === 'turn'} className={submenu === 'turn' ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setSubmenu('turn')} onClick={() => openSubmenu('turn')}>
              <span className="block-menu-icon"><Type size={15} /></span>
              <span className="block-menu-label">Turn into</span>
              <ChevronRight size={13} className="block-menu-chevron" />
            </button>
            <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={submenu === 'color'} className={submenu === 'color' ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setSubmenu('color')} onClick={() => openSubmenu('color')}>
              <span className="block-menu-icon"><Palette size={15} /></span>
              <span className="block-menu-label">Color</span>
              <ChevronRight size={13} className="block-menu-chevron" />
            </button>
            <div className="menu-separator" />
            {footer}
            <div className="block-menu-meta">
              <div className="block-menu-meta-title">Last edited</div>
              <div className="block-menu-meta-person">
                <span className="block-menu-avatar">{(profileName || 'You').slice(0, 1).toUpperCase()}</span>
                <span>{profileName || 'You'}</span>
              </div>
              <div className="block-menu-meta-sub">{editedLabel || 'just now'}</div>
              <div className="block-menu-meta-sub">{words} {words === 1 ? 'word' : 'words'}, {text.length} {text.length === 1 ? 'character' : 'characters'}</div>
            </div>
          </>
        )}
        {submenuPanel}
      </div>,
      document.body,
    );
  }

  const menu = (
    <div className="block-menu is-slash" style={style} role="menu" aria-label="Block types" aria-orientation="vertical">
      <div className="block-menu-title">{query ? 'Blocks' : 'Type to search'}</div>
      {items.length === 0 && <p className="block-menu-empty">No matching blocks</p>}
      {databaseItems.length > 0 && items[0] && 'database' in items[0] && (
        <div className="block-menu-group">
          <div className="block-menu-title">Database</div>
          {databaseItems.map(({ database }) => (
            <button type="button" role="menuitem" key={database} aria-label={database === 'table' ? 'Table view' : 'Board view'} className={itemIndex((item) => 'database' in item && item.database === database) === selectedIndex ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => void onCreateDatabase?.(database)}>
              <span className="block-menu-icon"><Table2 size={14} /></span>
              <span className="block-menu-label">{database === 'table' ? 'Table view' : 'Board view'}</span>
            </button>
          ))}
        </div>
      )}
      {columnItems.length > 0 && (
        <div className="block-menu-group">
          <div className="block-menu-title">Columns</div>
          {columnItems.map(({ columnCount }) => (
            <button
              type="button" role="menuitem" key={columnCount}
              aria-label={`${columnCount} columns`}
              className={itemIndex((item) => 'kind' in item && item.kind === 'columnList' && item.columnCount === columnCount) === selectedIndex ? 'is-selected' : ''}
              onMouseDown={(event) => event.preventDefault()} onClick={() => onKind('columnList', columnCount)}
            >
              <span className="block-menu-icon"><Columns3 size={14} /></span>
              <span className="block-menu-label">{columnCount} columns</span>
            </button>
          ))}
        </div>
      )}
      {BLOCK_GROUPS.map((group) => {
        const alias = slashKindAlias(query);
        const kinds = group.kinds.filter((kind) => BLOCK_LABELS[kind].toLowerCase().includes(query.toLowerCase()) || alias === kind);
        if (kinds.length === 0) return null;
        return (
          <div className="block-menu-group" key={group.label}>
            <div className="block-menu-title">{group.label}</div>
            {kinds.map((kind) => {
              const index = itemIndex((item) => 'kind' in item && item.kind === kind);
              return (
                <button
                  type="button" role="menuitem" key={kind} className={index === selectedIndex ? 'is-selected' : ''}
                  aria-label={BLOCK_LABELS[kind]}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => onKind(kind)}
                >
                  <span className="block-menu-icon">{BLOCK_ICONS[kind]}</span>
                  <span className="block-menu-label">{BLOCK_LABELS[kind]}</span>
                  {BLOCK_SHORTCUTS[kind] && <kbd>{BLOCK_SHORTCUTS[kind]}</kbd>}
                  {block.kind === kind && <Check size={13} />}
                </button>
              );
            })}
          </div>
        );
      })}
      {itemIndex((item) => 'createPage' in item) >= 0 && (
        <div className="block-menu-group">
          <div className="block-menu-title">Create</div>
          <button type="button" role="menuitem" aria-label="Page" className={itemIndex((item) => 'createPage' in item) === selectedIndex ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => void onCreatePage?.()}>
            <span className="block-menu-icon"><FileText size={14} /></span><span className="block-menu-label">Page</span>
          </button>
        </div>
      )}
      {pageItems.length > 0 && (
        <div className="block-menu-group">
          <div className="block-menu-title">Link to page</div>
          {pageItems.map(({ page }) => (
            <button type="button" role="menuitem" key={page.id} className={itemIndex((item) => 'page' in item && item.page.id === page.id) === selectedIndex ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => onPage(page)}>
              <span className="block-menu-icon"><FileText size={14} /></span>
              <span className="block-menu-label" dir="auto">{page.title || 'Untitled'}</span>
            </button>
          ))}
        </div>
      )}
      {databaseItems.length > 0 && !(items[0] && 'database' in items[0]) && (
        <div className="block-menu-group">
          <div className="block-menu-title">Database</div>
          {databaseItems.map(({ database }) => (
            <button type="button" role="menuitem" key={database} aria-label={database === 'table' ? 'Table view' : 'Board view'} className={itemIndex((item) => 'database' in item && item.database === database) === selectedIndex ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => void onCreateDatabase?.(database)}>
              <span className="block-menu-icon"><Table2 size={14} /></span>
              <span className="block-menu-label">{database === 'table' ? 'Table view' : 'Board view'}</span>
            </button>
          ))}
        </div>
      )}
      {submenuPanel}
      {actionItems.length > 0 && (
        <div className="block-menu-group">
          <div className="block-menu-title">Actions</div>
          {actionItems.map(({ action }) => (
            <button
              type="button" role="menuitem" key={action}
              aria-label={action === 'delete' ? 'Delete' : 'Duplicate'}
              className={itemIndex((item) => 'action' in item && item.action === action) === selectedIndex ? 'is-selected' : ''}
              onMouseDown={(event) => event.preventDefault()} onClick={() => onAction?.(action)}
            >
              <span className="block-menu-icon">{action === 'delete' ? <Trash2 size={14} /> : <Copy size={14} />}</span>
              <span className="block-menu-label">{action === 'delete' ? 'Delete' : 'Duplicate'}</span>
            </button>
          ))}
        </div>
      )}
      {footer}
      <div className="menu-separator" />
      <button type="button" role="menuitem" className="block-menu-close" onMouseDown={(event) => event.preventDefault()} onClick={() => onClose?.()}>
        <span className="block-menu-label">Close menu</span><kbd>esc</kbd>
      </button>
    </div>
  );
  return createPortal(menu, document.body);
}

export function EmojiMenu({ query, selectedIndex, onSelect, style }: {
  query: string;
  selectedIndex: number;
  onSelect: (glyph: string) => void;
  style?: React.CSSProperties;
}): React.ReactElement {
  const matches = emojiMatches(query);
  const menu = (
    <div className="block-menu mention-menu is-slash emoji-menu" style={style} role="listbox" aria-label="Emoji">
      <div className="block-menu-title">Emoji</div>
      {matches.map((glyph, index) => (
        <button type="button" role="option" aria-selected={selectedIndex === index} className={selectedIndex === index ? 'is-selected' : ''} key={`${glyph}:${index}`} onMouseDown={(event) => event.preventDefault()} onClick={() => onSelect(glyph)}>
          <span className="block-menu-icon emoji-menu-glyph">{glyph}</span>
          <span className="block-menu-label">{emojiLabel(glyph)}</span>
        </button>
      ))}
      {matches.length === 0 && <p className="block-menu-empty">No matching emoji</p>}
    </div>
  );
  return createPortal(menu, document.body);
}

export function MentionMenu({ pages, query, selectedIndex, onSelect, onCreatePage, style }: {
  pages: PageRecord[];
  query: string;
  selectedIndex: number;
  onSelect: (page: PageRecord) => void;
  onCreatePage: () => Promise<void>;
  style?: React.CSSProperties;
}): React.ReactElement {
  const normalized = query.toLowerCase();
  const matches = pages.filter((page) => !page.hiddenInTree && !page.trashedAt && (page.title || 'Untitled').toLowerCase().includes(normalized)).slice(0, 8);
  const menu = (
    <div className="block-menu mention-menu is-slash" style={style} role="listbox" aria-label="Mention a page">
      <div className="block-menu-title">{normalized ? 'Pages' : 'Mention a page'}</div>
      <button type="button" role="option" aria-selected={selectedIndex === 0} className={selectedIndex === 0 ? 'is-selected' : ''} onMouseDown={(event) => event.preventDefault()} onClick={() => void onCreatePage()}>
        <span className="block-menu-icon"><Plus size={14} /></span><span className="block-menu-label">Add new sub-page<small>Create and link a page</small></span>
      </button>
      {matches.map((page, index) => (
        <button type="button" role="option" aria-selected={selectedIndex === index + 1} className={selectedIndex === index + 1 ? 'is-selected' : ''} key={page.id} onMouseDown={(event) => event.preventDefault()} onClick={() => onSelect(page)}>
          <span className="block-menu-icon"><PageIcon name={page.icon} size={15} /></span>
          <span className="block-menu-label" dir="auto">{page.title || 'Untitled'}{page.parentId && <small>Linked page</small>}</span>
        </button>
      ))}
      {matches.length === 0 && <p className="block-menu-empty">No matching pages</p>}
    </div>
  );
  return createPortal(menu, document.body);
}

export function Backlinks({ pageId, revision, onOpenPage, onError }: {
  pageId: string;
  revision: number;
  onOpenPage: (id: string) => void;
  onError: (message: string) => void;
}): React.ReactElement | null {
  const [links, setLinks] = useState<BacklinkRecord[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let cancelled = false;
    void api.backlinks(pageId).then((rows) => { if (!cancelled) setLinks(rows); })
      .catch((error) => { if (!cancelled) onError(error instanceof Error ? error.message : String(error)); });
    return () => { cancelled = true; };
  }, [pageId, revision, onError]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent): void => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);
  if (links.length === 0) return null;
  return (
    <div className="backlinks-wrap" ref={ref}>
      <button type="button" className="backlinks-button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{links.length} backlink{links.length === 1 ? '' : 's'}</button>
      {open && (
        <div className="backlinks-popover" role="dialog" aria-label="Backlinks">
          <strong>Linked to this page</strong>
          {links.map((link) => (
            <button type="button" key={`${link.page.id}:${link.blockId}`} onClick={() => { setOpen(false); onOpenPage(link.page.id); }}>
              <PageIcon name={link.page.icon} size={16} />
              <span><b dir="auto">{link.page.title || 'Untitled'}</b><small dir="auto">{link.snippet}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function BreadcrumbBlock({ pageId, pages }: { pageId: string; pages: PageRecord[] }): React.ReactElement {
  const byId = new Map(pages.map((page) => [page.id, page]));
  const chain: PageRecord[] = [];
  const seen = new Set<string>();
  let current = byId.get(pageId);
  while (current && !seen.has(current.id) && chain.length < 8) {
    chain.unshift(current);
    seen.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return (
    <nav className="breadcrumb-block" aria-label="Breadcrumb">
      {chain.map((page, index) => (
        <Fragment key={page.id}>
          {index > 0 && <ChevronRight size={13} className="breadcrumb-separator" aria-hidden="true" />}
          {index === chain.length - 1 ? (
            <span className="breadcrumb-current"><PageIcon name={page.icon} size={16} /><span dir="auto">{page.title || 'Untitled'}</span></span>
          ) : (
            <a href={`#page=${page.id}`}><PageIcon name={page.icon} size={16} /><span dir="auto">{page.title || 'Untitled'}</span></a>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

/** Inline subpage block: `[Page Icon] Underlined Page Title` + hover Page Preview card. */
export function InlinePageBlock({ pageId, pages }: { pageId: string; pages: PageRecord[] }): React.ReactElement {
  const [hover, setHover] = useState(false);
  const [preview, setPreview] = useState<{ title: string; icon: string; snippet: string } | null>(null);
  const target = pages.find((page) => page.id === pageId);
  const title = target?.title || 'Untitled';
  const icon = target?.icon || '📄';

  useEffect(() => {
    if (!hover || !pageId) return;
    let cancelled = false;
    void api.pages.get(pageId).then((detail) => {
      if (cancelled) return;
      const snippet = detail.blocks.map((block) => plainText(block.content)).filter(Boolean).join(' ').slice(0, 220);
      setPreview({ title: detail.page.title || 'Untitled', icon: detail.page.icon || '📄', snippet });
    }).catch(() => { if (!cancelled) setPreview({ title, icon, snippet: '' }); });
    return () => { cancelled = true; };
  }, [hover, pageId, title, icon]);

  if (!pageId) return <span className="inline-page-block is-empty">Untitled</span>;
  return (
    <span className="inline-page-block-wrap" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <a className="inline-page-block" href={`#page=${encodeURIComponent(pageId)}`} data-page-id={pageId}>
        <span className="inline-page-icon"><PageIcon name={icon} size={18} /></span>
        <span className="inline-page-title" dir="auto">{title}</span>
      </a>
      {hover && (
        <span className="page-preview-card" role="tooltip">
          <span className="page-preview-head"><span className="page-preview-icon"><PageIcon name={(preview?.icon ?? icon)} size={22} /></span><strong dir="auto">{preview?.title ?? title}</strong></span>
          <span className="page-preview-snippet" dir="auto">{preview?.snippet || 'No preview available.'}</span>
        </span>
      )}
    </span>
  );
}

export function databaseDescription(database: DatabaseRecord): string {
  if (database.name === 'Notes & drafts') return 'Click through the different database tabs to see other views.';
  if (database.name === 'Studue Web') return 'Click a course card to view lecture notes, homework, and course details. Use the New course button to add courses to your semester.';
  return database.description;
}

