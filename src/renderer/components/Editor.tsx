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

const BLOCK_LABELS: Record<BlockKind, string> = {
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

const BLOCK_ICONS: Record<BlockKind, React.ReactNode> = {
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

const BLOCK_GROUPS: Array<{ label: string; kinds: BlockKind[] }> = [
  { label: 'Basic blocks', kinds: ['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'bulleted', 'numbered', 'checklist', 'toggle', 'toggleHeading1', 'toggleHeading2', 'toggleHeading3', 'toggleHeading4', 'callout', 'quote', 'table', 'divider'] },
  { label: 'Media', kinds: ['image', 'audio', 'video', 'code', 'file', 'bookmark', 'embed'] },
  { label: 'Advanced', kinds: ['toc', 'equation', 'syncedBlock', 'whiteboard', 'breadcrumb'] },
];

const BLOCK_SHORTCUTS: Partial<Record<BlockKind, string>> = {
  heading1: '#', heading2: '##', heading3: '###', heading4: '####',
  bulleted: '-', numbered: '1.', checklist: '[]',
  toggleHeading1: '# >', toggleHeading2: '## >', toggleHeading3: '### >', toggleHeading4: '#### >',
  quote: '>', divider: '---', code: '```',
};

type SlashItem = { kind: BlockKind; columnCount?: number } | { page: PageRecord } | { createPage: true } | { database: DatabaseViewType };

function slashItems(query: string, pages: PageRecord[], includeExtras: boolean): SlashItem[] {
  const normalized = query.toLowerCase();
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
    if (!prioritizedDatabases && !prioritizedColumns) items.push(...columnItems, ...databaseItems);
  } else {
    items.push(...kinds.map((kind) => ({ kind })));
  }
  return items;
}

const BLOCK_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
const CODE_LANGUAGES = ['Plain text', 'JavaScript', 'TypeScript', 'HTML', 'CSS', 'JSON', 'Python', 'SQL', 'Shell'] as const;

const COVER_OPTIONS = [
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
const COVER_GRADIENTS = [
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

const COVER_SOLIDS = [
  { name: 'Red', value: '#ffe2dd' }, { name: 'Orange', value: '#fbdcb8' }, { name: 'Yellow', value: '#fdecc8' },
  { name: 'Green', value: '#dbeddb' }, { name: 'Blue', value: '#d3e5ef' }, { name: 'Purple', value: '#e8deee' },
  { name: 'Pink', value: '#f5e0e9' }, { name: 'Brown', value: '#eee0da' }, { name: 'Gray', value: '#e3e2e0' },
];

const TEMPLATES: Array<{ name: string; description: string; blocks: NewBlockInput[] }> = [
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

interface PendingSave {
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

interface ColumnSpec {
  id: string;
  width: number;
}

let draggedBlockId: string | null = null;

function columnSpecs(block: BlockRecord): ColumnSpec[] {
  return Array.isArray(block.data.columns)
    ? block.data.columns.filter((column): column is ColumnSpec => Boolean(column && typeof column === 'object' && typeof (column as { id?: unknown }).id === 'string' && typeof (column as { width?: unknown }).width === 'number')).slice(0, 5)
    : [];
}

interface EditorProps {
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
  onError: (message: string) => void;
  onDatabaseChanged: () => Promise<void>;
}

function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function htmlFragment(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

function insertHtmlAtRange(range: Range, html: string): void {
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

function convertInlineMathAtCaret(editor: HTMLElement): boolean {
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

function wrapSelectionInMath(editor: HTMLElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  if (!editor.contains(range.commonAncestorContainer)) return false;
  const expression = selection.toString().trim();
  if (!expression) return false;
  insertHtmlAtRange(range, inlineMathHtml(expression));
  return true;
}

function mentionTriggerAtCaret(editor: HTMLElement): { range: Range; query: string; kind: '@' | '[[' } | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
  const node = selection.anchorNode;
  if (!(node instanceof Text) || node.parentElement?.closest('code,pre,.inline-equation')) return null;
  const before = node.textContent?.slice(0, selection.anchorOffset) ?? '';
  const bracket = /\[\[([^\[\]\n]*)$/.exec(before);
  const at = /(?:^|\s)@([^\s@]*)$/.exec(before);
  const match = bracket ?? at;
  if (!match) return null;
  const start = selection.anchorOffset - match[0].length + (bracket ? 0 : 1);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, selection.anchorOffset);
  return { range, query: (match[1] ?? '').trim(), kind: bracket ? '[[' : '@' };
}

function textBoundary(editor: HTMLElement, end: boolean): { node: Node; offset: number } {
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

function BlockHandleIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="block-handle-icon">
      <path d="M6.25 4a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m5 0a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m1.25 7.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5M6.25 10a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0m6.25 7.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5M6.25 16a1.25 1.25 0 1 0 2.5 0 1.25 1.25 0 0 0-2.5 0" />
    </svg>
  );
}

function BlockPlusIcon(): React.ReactElement {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="block-plus-icon">
      <path d="M10 3.59a.66.66 0 0 1 .66.66v5.09h5.09a.66.66 0 0 1 0 1.32h-5.09v5.09a.66.66 0 0 1-1.32 0v-5.09H4.25a.66.66 0 0 1 0-1.32h5.09V4.25a.66.66 0 0 1 .66-.66" />
    </svg>
  );
}

function BlockMenu({
  block, query, selectedIndex, onKind, pages, onPage, onCreatePage, onCreateDatabase, style, footer,
  variant = 'slash', onColor, onClose, editedLabel, profileName, blockText,
}: {
  block: BlockRecord;
  query: string;
  selectedIndex: number;
  onKind: (kind: BlockKind, columnCount?: number) => void;
  pages: PageRecord[];
  onPage: (page: PageRecord) => void;
  onCreatePage?: () => Promise<void>;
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
  const [actionQuery, setActionQuery] = useState('');
  const [submenuFocusRequest, setSubmenuFocusRequest] = useState(0);
  const pendingSubmenuFocus = useRef(false);
  const submenuRef = useRef<HTMLDivElement>(null);
  const items = slashItems(query, pages, variant === 'slash');
  const itemIndex = (predicate: (item: SlashItem) => boolean): number => items.findIndex(predicate);
  const pageItems = items.filter((item): item is { page: PageRecord } => 'page' in item);
  const databaseItems = items.filter((item): item is { database: DatabaseViewType } => 'database' in item);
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

  if (variant === 'action') {
    const allKinds = BLOCK_GROUPS.flatMap((group) => group.kinds);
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
        const kinds = group.kinds.filter((kind) => BLOCK_LABELS[kind].toLowerCase().includes(query.toLowerCase()));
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
      {footer}
      <div className="menu-separator" />
      <button type="button" role="menuitem" className="block-menu-close" onMouseDown={(event) => event.preventDefault()} onClick={() => onClose?.()}>
        <span className="block-menu-label">Close menu</span><kbd>esc</kbd>
      </button>
    </div>
  );
  return createPortal(menu, document.body);
}

function MentionMenu({ pages, query, selectedIndex, onSelect, onCreatePage, style }: {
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

function Backlinks({ pageId, revision, onOpenPage, onError }: {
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

function BlockEditor({
  block, detail, depth, index, total, menuFor, setMenuFor, focusBlockId, onFocused, pages, locked, onFocusTitle, profileName,
  columnListId, columnId, onDirtyChange, onSaveBlock, onRecordEdit, onInsert, onMoveBlock, onDeleteBlock, onDuplicateBlock, onCreatePage, onCreateDatabase, onComment, onError,
}: {
  block: BlockRecord;
  detail: PageDetail;
  depth: number;
  pages: PageRecord[];
  index: number;
  total: number;
  menuFor: string | null;
  setMenuFor: (id: string | null) => void;
  focusBlockId: string | null;
  onFocused: () => void;
  locked: boolean;
  onFocusTitle: () => void;
  profileName: string;
  columnListId?: string;
  columnId?: string;
  onDirtyChange: (blockId: string, dirty: boolean) => void;
  onSaveBlock: (id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number, data?: Record<string, unknown>) => Promise<number>;
  onRecordEdit: (id: string, before: BlockRecord, after: BlockRecord) => void;
  onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => Promise<string | null>;
  onMoveBlock: (id: string, afterId: string | null, options?: BlockMoveOptions) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onDuplicateBlock: (id: string) => Promise<void>;
  onCreatePage: () => Promise<PageRecord | null>;
  onCreateDatabase: (type: DatabaseViewType) => Promise<void>;
  onComment: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const editorRef = useRef<HTMLDivElement>(null);
  const blockRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<PendingSave | null>(null);
  const saveInFlightRef = useRef(false);
  const conflictedRef = useRef(false);
  const mountedRef = useRef(true);
  const revisionRef = useRef(block.revision);
  const generationRef = useRef(0);
  const inFlightRef = useRef<{ id: string; content: string; kind?: BlockKind; checked?: boolean; data?: Record<string, unknown>; generation: number } | null>(null);
  const latestRef = useRef(block);
  const [slashQuery, setSlashQuery] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashPosition, setSlashPosition] = useState<React.CSSProperties | undefined>();
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionPosition, setMentionPosition] = useState<React.CSSProperties | undefined>();
  const [actionPosition, setActionPosition] = useState<React.CSSProperties | undefined>();
  const [columnMoveOpen, setColumnMoveOpen] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [columnPreview, setColumnPreview] = useState<ColumnSpec[] | null>(null);
  const [columnMutating, setColumnMutating] = useState(false);
  const columnMutationRef = useRef(false);
  const [dropIndicator, setDropIndicator] = useState<'before' | 'after' | null>(null);
  const [edgeDrop, setEdgeDrop] = useState<'left' | 'right' | null>(null);
  const resizeRef = useRef<{ index: number; startX: number; width: number; columns: ColumnSpec[] } | null>(null);
  latestRef.current = block;

  useEffect(() => {
    if (menuFor !== block.id || slashQuery !== null) return;
    const menu = (): HTMLElement | null => blockRef.current?.querySelector<HTMLElement>('.block-menu')
      ?? document.querySelector<HTMLElement>('.block-action-menu');
    const frame = window.requestAnimationFrame(() => {
      const root = menu();
      // Notion focuses the "Search actions..." field when the block menu opens so
      // the menu is immediately typeable; only fall back to the first row.
      const search = root?.querySelector<HTMLInputElement>('input[aria-label="Search block actions"]');
      if (search) { search.focus(); return; }
      root?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    });
    const close = (event: PointerEvent): void => {
      const target = event.target as HTMLElement;
      if (target.closest('.block-menu') || target.closest(`[data-block-id="${block.id}"]`)) return;
      setMenuFor(null);
      setColumnMoveOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuFor(null);
        handleRef.current?.focus();
        return;
      }
      const buttons = Array.from(menu()?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
      if (buttons.length === 0) return;
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next = current;
      if (event.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % buttons.length;
      else if (event.key === 'ArrowUp') next = current < 0 ? buttons.length - 1 : (current - 1 + buttons.length) % buttons.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = buttons.length - 1;
      else return;
      event.preventDefault();
      buttons[next]?.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKeyDown);
    };
    // `actionPosition` is a dependency because the menu is mounted hidden and only
    // becomes focusable once the measured position is applied.
  }, [block.id, menuFor, setMenuFor, slashQuery, actionPosition]);

  useEffect(() => {
    if (menuFor !== block.id || slashQuery !== null) {
      setActionPosition(undefined);
      return;
    }
    const rect = handleRef.current?.getBoundingClientRect() ?? blockRef.current?.getBoundingClientRect();
    if (!rect) {
      setActionPosition(undefined);
      return;
    }
    const width = 265;
    const estimatedHeight = 470;
    const rtl = document.documentElement.dir === 'rtl';
    const left = rtl
      ? Math.max(8, Math.min(window.innerWidth - width - 8, rect.right + 5))
      : Math.max(8, Math.min(window.innerWidth - width - 8, rect.left - width - 5));
    const centered = rect.top + rect.height / 2 - estimatedHeight / 2;
    const top = Math.max(8, Math.min(window.innerHeight - estimatedHeight - 8, centered));
    setActionPosition({ position: 'fixed', top, left });
    const frame = window.requestAnimationFrame(() => {
      const menu = document.querySelector<HTMLElement>('.block-action-menu');
      if (!menu) return;
      const height = menu.getBoundingClientRect().height;
      if (Math.abs(height - estimatedHeight) < 6) return;
      const measuredTop = Math.max(8, Math.min(window.innerHeight - height - 8, rect.top + rect.height / 2 - height / 2));
      setActionPosition({ position: 'fixed', top: measuredTop, left });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [block.id, menuFor, slashQuery]);

  useEffect(() => {
    if (!pendingRef.current) revisionRef.current = Math.max(revisionRef.current, block.revision);
  }, [block.revision]);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && !pendingRef.current && !conflictedRef.current && document.activeElement !== editor && editor.innerHTML !== block.content) {
      editor.innerHTML = block.content;
    }
  }, [block.content, block.revision]);

  useEffect(() => {
    const applyHistory = (): void => {
      window.requestAnimationFrame(() => {
        const editor = editorRef.current;
        if (!editor || pendingRef.current || conflictedRef.current) return;
        if (editor.innerHTML !== latestRef.current.content) editor.innerHTML = latestRef.current.content;
      });
    };
    document.addEventListener('al-dafter:history-applied', applyHistory);
    return () => document.removeEventListener('al-dafter:history-applied', applyHistory);
  }, []);

  useEffect(() => {
    if (focusBlockId === block.id) {
      editorRef.current?.focus();
      onFocused();
    }
  }, [focusBlockId, block.id, onFocused]);

  const flush = useCallback((): void => {
    const pending = pendingRef.current;
    if (!pending || conflictedRef.current) return;
    const inFlight = inFlightRef.current?.id === pending.id ? inFlightRef.current : undefined;
    const reconcile = inFlight ? { content: inFlight.content, kind: inFlight.kind ?? block.kind, checked: Boolean(inFlight.checked), data: inFlight.data ?? block.data } : undefined;
    const result = api.blocks.flush([{ ...pending, reconcile }]);
    if (result.ok) {
      const before = latestRef.current;
      generationRef.current += 1;
      pendingRef.current = null;
      const savedRevision = result.revisions?.[pending.id];
      revisionRef.current = savedRevision ? Math.max(revisionRef.current, savedRevision) : revisionRef.current + 1;
      recordCommittedEdit(pending, before, revisionRef.current);
      latestRef.current = { ...latestRef.current, content: pending.content, data: pending.data ?? latestRef.current.data, revision: revisionRef.current };
      if (mountedRef.current) onDirtyChange(block.id, false);
    }
  }, [block.id]);

  useEffect(() => {
    mountedRef.current = true;
    const handler = (): void => flush();
    const visibilityHandler = (): void => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('beforeunload', handler);
    window.addEventListener('pagehide', handler);
    document.addEventListener('visibilitychange', visibilityHandler);
    document.addEventListener('al-dafter:flush-blocks', handler);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', handler);
      window.removeEventListener('pagehide', handler);
      document.removeEventListener('visibilitychange', visibilityHandler);
      document.removeEventListener('al-dafter:flush-blocks', handler);
      if (timerRef.current) clearTimeout(timerRef.current);
      flush();
    };
  }, [flush]);

  const notifyDirty = (dirty: boolean): void => {
    if (mountedRef.current) onDirtyChange(block.id, dirty);
  };

  const recordCommittedEdit = (pending: PendingSave, before: BlockRecord, revision: number): void => {
    if (pending.historyRecorded) return;
    pending.historyRecorded = true;
    onRecordEdit(pending.id, before, {
      ...before,
      kind: pending.kind ?? before.kind,
      content: pending.content,
      checked: Boolean(pending.checked),
      data: pending.data ?? before.data,
      revision,
      updatedAt: Date.now(),
    });
  };

  const persistImmediately = (pending: PendingSave): void => {
    if (conflictedRef.current || !window.alDafter || new URLSearchParams(window.location.search).has('async-save-test')) return;
    const inFlight = inFlightRef.current?.id === pending.id ? inFlightRef.current : undefined;
    const reconcile = inFlight ? { content: inFlight.content, kind: inFlight.kind ?? block.kind, checked: Boolean(inFlight.checked), data: inFlight.data ?? block.data } : undefined;
    const result = api.blocks.flush([{ ...pending, reconcile }]);
    if (result.ok) {
      const before = latestRef.current;
      pending.revisionAdjusted = true;
      const savedRevision = result.revisions?.[pending.id];
      revisionRef.current = savedRevision ? Math.max(revisionRef.current, savedRevision) : revisionRef.current + 1;
      recordCommittedEdit(pending, before, revisionRef.current);
      latestRef.current = { ...latestRef.current, content: pending.content, data: pending.data ?? latestRef.current.data, revision: revisionRef.current };
    }
  };

  const save = useCallback(async (): Promise<void> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (saveInFlightRef.current) return;
    const editor = editorRef.current;
    if (!editor && !pendingRef.current) return;
    const content = editor?.innerHTML ?? pendingRef.current?.content ?? latestRef.current.content;
    if (!pendingRef.current && content === latestRef.current.content) return;
    if (!pendingRef.current) {
      pendingRef.current = { id: block.id, content, kind: block.kind, checked: block.checked, data: block.data };
    }
    saveInFlightRef.current = true;
    notifyDirty(true);
    try {
      while (pendingRef.current && !conflictedRef.current) {
        const pending: PendingSave = pendingRef.current;
        const generation = generationRef.current;
        if (pending.revisionAdjusted) {
          if (pendingRef.current === pending) pendingRef.current = null;
          continue;
        }
        try {
          inFlightRef.current = { id: pending.id, content: pending.content, kind: pending.kind, checked: pending.checked, data: pending.data, generation };
          const revision = await onSaveBlock(
            pending.id, pending.content, pending.kind, pending.checked, revisionRef.current, pending.data,
          );
          if (inFlightRef.current?.generation === generation) inFlightRef.current = null;
          revisionRef.current = Math.max(revisionRef.current, revision);
          if (generation !== generationRef.current) continue;
          if (pendingRef.current === pending) pendingRef.current = null;
        } catch (error) {
          if (inFlightRef.current?.generation === generation) inFlightRef.current = null;
          if (generation !== generationRef.current) continue;
          const message = error instanceof Error ? error.message : String(error);
          if (message.startsWith('CONFLICT:')) {
            conflictedRef.current = true;
            onError(message.slice('CONFLICT:'.length).trim());
            break;
          }
          if (pendingRef.current !== pending) continue;
          if ((pending.attempts ?? 0) < 2) {
            pending.attempts = (pending.attempts ?? 0) + 1;
            await new Promise((resolve) => setTimeout(resolve, 500));
            continue;
          }
          onError('Could not save this edit. Your draft is still open and will retry when you leave the page.');
          break;
        }
      }
      if (!pendingRef.current) notifyDirty(false);
    } finally {
      saveInFlightRef.current = false;
    }
  }, [block.id, block.kind, block.checked, notifyDirty, onError, onSaveBlock]);

  const scheduleSave = (): void => {
    const editor = editorRef.current;
    if (!editor) return;
    convertInlineMathAtCaret(editor);
    const trigger = mentionTriggerAtCaret(editor);
    if (trigger) {
      setMentionQuery(trigger.query);
      setMentionIndex(0);
      const caretRect = trigger.range.getBoundingClientRect();
      const editorRect = editor.getBoundingClientRect();
      const anchorX = caretRect.left >= 0 && caretRect.right <= window.innerWidth ? caretRect.left : editorRect.left + 24;
      const anchorY = caretRect.top >= 0 && caretRect.bottom <= window.innerHeight ? caretRect.bottom : editorRect.bottom;
      const menuHeight = Math.min(280, window.innerHeight - 24);
      setMentionPosition({
        left: Math.min(Math.max(12, anchorX), Math.max(12, window.innerWidth - 336)),
        top: window.innerHeight - anchorY - 12 >= menuHeight ? anchorY + 6 : Math.max(12, anchorY - menuHeight - 6),
      });
    } else if (mentionQuery !== null) {
      setMentionQuery(null);
      setMentionPosition(undefined);
    }
    const text = editor.textContent ?? '';
    const trimmed = text.trimStart();
    if (/^\/[^\s]*$/.test(trimmed)) {
      setSlashQuery(trimmed.slice(1));
      setSlashIndex(0);
      setMenuFor(block.id);
      const selection = window.getSelection();
      const caretRect = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).getBoundingClientRect() : null;
      const editorRect = editor.getBoundingClientRect();
      const anchorX = caretRect && caretRect.left >= 0 && caretRect.right <= window.innerWidth ? caretRect.left : editorRect.left + 24;
      const anchorY = caretRect && caretRect.top >= 0 && caretRect.bottom <= window.innerHeight ? caretRect.bottom : editorRect.bottom;
      const menuHeight = Math.min(317, window.innerHeight - 24);
      const left = Math.min(Math.max(12, anchorX), Math.max(12, window.innerWidth - 336));
      const top = window.innerHeight - anchorY - 12 >= menuHeight ? anchorY + 6 : Math.max(12, anchorY - menuHeight - 6);
      setSlashPosition({ left, top });
      return;
    }
    if (slashQuery !== null) {
      setSlashQuery(null);
      setSlashPosition(undefined);
      if (menuFor === block.id) setMenuFor(null);
    }
    const current = pendingRef.current;
    const pending: PendingSave = {
      id: block.id,
      content: editor.innerHTML,
      kind: current?.kind ?? block.kind,
      checked: current?.checked ?? block.checked,
      data: current?.data ?? block.data,
      expectedRevision: revisionRef.current,
    };
    generationRef.current += 1;
    pendingRef.current = pending;
    persistImmediately(pending);
    notifyDirty(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void save(), 450);
  };

  const savePatch = (kind?: BlockKind, checked?: boolean, content?: string, data?: Record<string, unknown>): Promise<void> => {
    const current = pendingRef.current;
    const baseData = current?.data ?? latestRef.current.data ?? block.data;
    const nextData = data ? { ...baseData, ...data } : baseData;
    const pending: PendingSave = {
      id: block.id,
      content: content ?? editorRef.current?.innerHTML ?? current?.content ?? block.content,
      kind: kind ?? current?.kind ?? block.kind,
      checked: checked ?? current?.checked ?? block.checked,
      data: nextData,
      expectedRevision: revisionRef.current,
    };
    generationRef.current += 1;
    pendingRef.current = pending;
    const structuralChange = (kind !== undefined && kind !== (current?.kind ?? block.kind))
      || (checked !== undefined && checked !== (current?.checked ?? block.checked))
      || (data !== undefined && JSON.stringify(nextData) !== JSON.stringify(baseData));
    if (!structuralChange) persistImmediately(pending);
    if (conflictedRef.current) {
      onError('This block changed elsewhere. Reopen the page before saving this draft.');
      return Promise.resolve();
    }
    return save();
  };

  const saveData = (data: Record<string, unknown>): Promise<void> => savePatch(undefined, undefined, undefined, data);

  const chooseKind = async (kind: BlockKind, columnCount = 2): Promise<void> => {
    const isSlash = slashQuery !== null && /^\/[^\s]*$/.test(editorRef.current?.textContent?.trimStart() ?? '');
    if (isSlash && editorRef.current) editorRef.current.innerHTML = '';
    setSlashQuery(null);
    setSlashPosition(undefined);
    setMentionQuery(null);
    setMentionPosition(undefined);
    setMenuFor(null);
    if (kind === 'columnList') {
      const count = Math.max(2, Math.min(5, columnCount));
      const columns = Array.from({ length: count }, () => ({ id: crypto.randomUUID(), width: 100 / count }));
      const data: Record<string, unknown> = { ...block.data, columns };
      delete data.columnListId;
      delete data.columnId;
      await savePatch(kind, undefined, '', data);
      let afterId: string | null = block.id;
      for (const column of columns) {
        const insertedId = await onInsert(afterId, 'paragraph', { columnListId: block.id, columnId: column.id });
        if (!insertedId) break;
        afterId = insertedId;
      }
      return;
    }
    await savePatch(kind, undefined, isSlash ? '' : undefined, kind === 'whiteboard' ? { ...block.data, ...(Array.isArray(block.data.elements) ? {} : { elements: [] }) } : kind === 'syncedBlock' ? { ...block.data, syncOriginal: true, syncSourceId: '' } : kind === 'quote' ? { ...block.data, size: block.data.size === 'large' ? 'large' : 'default' } : undefined);
  };

  const choosePage = (page: PageRecord): void => {
    const editor = editorRef.current;
    if (!editor || slashQuery === null) return;
    editor.innerHTML = `<a href="#page=${page.id}" data-page-id="${page.id}" class="notion-page-mention-token">${page.icon ? `${escapeHtml(page.icon)} ` : ''}${escapeHtml(page.title || 'Untitled')}</a>`;
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    setSlashQuery(null);
    setSlashPosition(undefined);
    setMentionQuery(null);
    setMentionPosition(undefined);
    setMenuFor(null);
    savePatch(undefined, undefined, editor.innerHTML);
  };

  const chooseMention = (page: PageRecord): void => {
    const editor = editorRef.current;
    const trigger = editor ? mentionTriggerAtCaret(editor) : null;
    if (!editor || !trigger) return;
    insertHtmlAtRange(trigger.range, `<a href="#page=${page.id}" data-page-id="${page.id}" class="notion-page-mention-token">${page.icon ? `${escapeHtml(page.icon)} ` : ''}${escapeHtml(page.title || 'Untitled')}</a>&nbsp;`);
    setMentionQuery(null);
    setMentionPosition(undefined);
    savePatch(undefined, undefined, editor.innerHTML);
  };

  const chooseCreatedPage = async (): Promise<void> => {
    const page = await onCreatePage();
    if (!page) return;
    if (mentionQuery !== null) { chooseMention(page); return; }
    // Section 0.5: a subpage is a normal inline `page` block (drag-reorderable like any block).
    if (editorRef.current) editorRef.current.innerHTML = '';
    setSlashQuery(null);
    setSlashPosition(undefined);
    setMentionQuery(null);
    setMentionPosition(undefined);
    setMenuFor(null);
    void onInsert(null, 'page', { pageId: page.id });
  };

  const chooseDatabase = (type: DatabaseViewType): void => {
    if (editorRef.current) editorRef.current.innerHTML = '';
    setSlashQuery(null);
    setSlashPosition(undefined);
    setMentionQuery(null);
    setMentionPosition(undefined);
    setMenuFor(null);
    savePatch(undefined, undefined, '');
    void onCreateDatabase(type);
  };

  const openSlashOnBlock = (blockId: string): void => {
    window.setTimeout(() => {
      const element = document.querySelector<HTMLElement>(`[data-block-id="${blockId}"] .block-editor`);
      if (!element) return;
      element.focus();
      element.textContent = '/';
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '/' }));
    }, 60);
  };

  const addRelative = async (event: React.MouseEvent<HTMLButtonElement>): Promise<void> => {
    const previous = blockRef.current?.previousElementSibling?.getAttribute('data-block-id') ?? null;
    const data = columnListId && columnId ? { columnListId, columnId } : undefined;
    if (event.altKey && !previous) {
      const inserted = await onInsert(null, 'paragraph', data);
      if (inserted) await onMoveBlock(inserted, null, { beforeId: block.id });
      if (inserted) openSlashOnBlock(inserted);
      return;
    }
    // Notion gutter `+`: insert a fresh empty block and open the slash menu on it.
    const inserted = await onInsert(event.altKey ? previous : block.id, 'paragraph', data);
    if (inserted && !event.altKey) openSlashOnBlock(inserted);
  };

  const dataForDrop = (draggedId: string): Record<string, unknown> | undefined => {
    const dragged = detail.blocks.find((item) => item.id === draggedId);
    if (!dragged) return undefined;
    const next = { ...dragged.data };
    if (typeof block.data.columnListId === 'string' && typeof block.data.columnId === 'string') {
      next.columnListId = block.data.columnListId;
      next.columnId = block.data.columnId;
    } else {
      delete next.columnListId;
      delete next.columnId;
    }
    return JSON.stringify(next) === JSON.stringify(dragged.data) ? undefined : next;
  };

  const canDropBlock = (draggedId: string): boolean => {
    if (!draggedId || draggedId === block.id) return false;
    const dragged = detail.blocks.find((item) => item.id === draggedId);
    if (!dragged) return false;
    return !(dragged.kind === 'columnList' && block.data.columnListId === dragged.id);
  };

  const startBlockDrag = (event: React.DragEvent<HTMLElement>): void => {
    event.stopPropagation();
    draggedBlockId = block.id;
    event.dataTransfer.setData('text/al-dafter-block', block.id);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
    const draggedId = draggedBlockId ?? event.dataTransfer.getData('text/al-dafter-block');
    if (!canDropBlock(draggedId)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    setDropIndicator(event.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    const draggedId = draggedBlockId ?? event.dataTransfer.getData('text/al-dafter-block');
    if (!canDropBlock(draggedId)) return;
    const before = dropIndicator === 'before';
    const previous = blockRef.current?.previousElementSibling?.getAttribute('data-block-id') ?? null;
    const data = dataForDrop(draggedId);
    void onMoveBlock(draggedId, before ? previous : block.id, { ...(before ? { beforeId: block.id } : {}), ...(data ? { data } : {}) });
    setDropIndicator(null);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>): void => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDropIndicator(null);
  };

  const insertClipboardBlocks = async (inputs: Array<NewBlockInput & { afterId?: string | null }>): Promise<void> => {
    let afterId: string | null = block.id;
    for (const input of inputs) {
      const target = input.afterId !== undefined ? input.afterId : afterId;
      const id = await onInsert(target, input.kind, input.data);
      if (!id) continue;
      if (input.content || input.checked) await onSaveBlock(id, input.content ?? '', input.kind, input.checked, undefined, input.data);
      afterId = id;
    }
  };

  const onPaste = (event: React.ClipboardEvent<HTMLDivElement>): void => {
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const custom = parseBlockClipboard(clipboard.getData(BLOCK_CLIPBOARD_MIME));
    if (custom) {
      event.preventDefault();
      void insertClipboardBlocks(custom);
      return;
    }
    const image = Array.from(clipboard.items).find((item) => item.type.startsWith('image/'))?.getAsFile();
    if (image) {
      event.preventDefault();
      if (image.type === 'image/svg+xml') { onError('SVG pastes are not supported. Choose a PNG, JPG, GIF, or WebP image.'); return; }
      void uploadAsset(image, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 })
        .then((reference) => insertClipboardBlocks([{ kind: 'image', data: { url: reference } }]))
        .catch((error) => onError(error instanceof Error ? error.message : String(error)));
      return;
    }
    const html = clipboard.getData('text/html');
    const text = clipboard.getData('text/plain');
    const inputs = html ? htmlToBlockInputs(html) : plainTextToBlockInputs(text);
    const structural = inputs.length > 1 || inputs.some((input) => input.kind !== 'paragraph');
    if (structural && inputs.length > 0) {
      event.preventDefault();
      void insertClipboardBlocks(inputs);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      void moveBy(event.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
      event.preventDefault();
      if (editorRef.current && wrapSelectionInMath(editorRef.current)) scheduleSave();
      return;
    }
    if (mentionQuery !== null) {
      const matches = pages.filter((page) => !page.hiddenInTree && !page.trashedAt && (page.title || 'Untitled').toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 8);
      const count = matches.length + 1;
      if (event.key === 'Escape') {
        event.preventDefault(); setMentionQuery(null); setMentionPosition(undefined); return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setMentionIndex((current) => count === 0 ? 0 : (current + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (mentionIndex === 0) void chooseCreatedPage();
        else {
          const page = matches[mentionIndex - 1];
          if (page) chooseMention(page);
        }
        return;
      }
    }
    const query = (slashQuery ?? '').toLowerCase();
    const items = slashItems(query, pages, true);
    if (menuFor === block.id && slashQuery !== null) {
      if (event.key === 'Escape') {
        event.preventDefault(); setMenuFor(null); setSlashQuery(null); setSlashPosition(undefined); return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setSlashIndex((current) => items.length === 0 ? 0 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
        return;
      }
      const selected = items[slashIndex];
      if (event.key === 'Enter' && selected) {
        event.preventDefault();
        if ('kind' in selected) void chooseKind(selected.kind, selected.columnCount);
        else if ('createPage' in selected) void chooseCreatedPage();
        else if ('database' in selected) chooseDatabase(selected.database);
        else choosePage(selected.page);
        return;
      }
    }
    const shortcutFormat = (command: string): void => {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.rangeCount > 0) {
        document.dispatchEvent(new CustomEvent('al-dafter:format-selection', { detail: { command } }));
      } else {
        document.execCommand(command);
        scheduleSave();
      }
    };
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
      event.preventDefault(); shortcutFormat('bold'); return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'i') {
      event.preventDefault(); shortcutFormat('italic'); return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'u') {
      event.preventDefault(); shortcutFormat('underline'); return;
    }
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault(); shortcutFormat('strikeThrough'); return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'e') {
      event.preventDefault();
      document.dispatchEvent(new CustomEvent('al-dafter:format-selection', { detail: { command: 'inlineCode' } }));
      return;
    }
    if (event.key === ' ' && !event.ctrlKey && !event.metaKey && block.kind !== 'code') {
      const value = editorRef.current?.textContent ?? '';
      const heading = /^(#{1,4})\s*(>)?$/.exec(value);
      const shortcut = heading ? [`${heading[1]}${heading[2] ?? ''}`] : (/^[-*]$/.test(value) ? ['-'] : null) ?? (/^\d+[.)]$/.test(value) ? ['1.'] : null) ?? (/^\[(?: |x|X)\]$/.test(value) ? ['[]'] : null) ?? (/^>$/.test(value) ? ['>'] : null) ?? (/^"$/.test(value) ? ['"'] : null) ?? (/^---$/.test(value) ? ['---'] : null) ?? (/^```$/.test(value) ? ['```'] : null);
      if (shortcut) {
        event.preventDefault();
        const token = shortcut[0] ?? '';
        const headingMatch = /^(#{1,4})(>)?$/.exec(token);
        const kind: BlockKind = headingMatch ? `${headingMatch[2] ? 'toggleHeading' : 'heading'}${headingMatch[1]?.length ?? 1}` as BlockKind : token === '-' ? 'bulleted' : token === '1.' ? 'numbered' : token === '[]' ? 'checklist' : token === '>' || token === '"' ? 'quote' : token === '---' ? 'divider' : 'code';
        if (editorRef.current) editorRef.current.innerHTML = '';
        chooseKind(kind);
        return;
      }
    }
    if (event.key === 'Escape' && block.kind === 'code') {
      event.currentTarget.blur();
      return;
    }
    if (event.key === 'Tab' && block.kind === 'code') {
      event.preventDefault();
      if (event.shiftKey) {
        const selection = window.getSelection();
        const editor = editorRef.current;
        if (selection && editor && selection.anchorOffset >= 2 && editor.textContent?.slice(selection.anchorOffset - 2, selection.anchorOffset) === '  ') {
          const range = selection.getRangeAt(0);
          range.setStart(selection.anchorNode!, selection.anchorOffset - 2);
          range.deleteContents();
          editor.dispatchEvent(new Event('input', { bubbles: true }));
          scheduleSave();
        } else {
          event.currentTarget.blur();
        }
      } else {
        document.execCommand('insertText', false, '  ');
        scheduleSave();
      }
      return;
    }
    if (event.key === 'Tab' && !['code', 'whiteboard', 'table', 'image', 'audio', 'embed', 'equation', 'toc'].includes(block.kind)) {
      event.preventDefault();
      const indent = Math.max(0, Math.min(5, Number(block.data.indent ?? 0) + (event.shiftKey ? -1 : 1)));
      saveData({ ...block.data, indent });
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && block.kind !== 'code') {
      event.preventDefault();
      if ((['bulleted', 'numbered', 'checklist'].includes(block.kind) || block.kind.startsWith('toggle')) && !editorRef.current?.textContent?.trim()) {
        savePatch('paragraph'); return;
      }
      const nextKind: BlockKind = ['bulleted', 'numbered', 'checklist'].includes(block.kind) ? block.kind : 'paragraph';
      const indent = block.kind.startsWith('toggle') ? Number(block.data.indent ?? 0) + 1 : ['bulleted', 'numbered', 'checklist'].includes(block.kind) ? Number(block.data.indent ?? 0) : 0;
      const insertData = { indent, ...(columnListId && columnId ? { columnListId, columnId } : {}) };
      void save().then(() => onInsert(block.id, nextKind, insertData));
      return;
    }
    const selection = window.getSelection();
    const atStart = selection?.anchorOffset === 0;
    if (event.key === 'Backspace' && atStart && block.kind !== 'paragraph' && block.kind !== 'code') {
      event.preventDefault(); savePatch('paragraph'); return;
    }
    if (event.key === 'Backspace' && !editorRef.current?.textContent?.trim()) {
      event.preventDefault();
      const previous = editorRef.current?.closest('.page-block')?.previousElementSibling?.querySelector<HTMLElement>('[contenteditable]');
      void onDeleteBlock(block.id).then(() => {
        if (previous) previous.focus();
        else onFocusTitle();
      });
    }
  };

  const moveBy = async (direction: -1 | 1): Promise<void> => {
    const current = blockRef.current ?? document.querySelector(`[data-block-id="${block.id}"]`);
    if (!current) return;
    if (direction === -1) {
      const previous = current.previousElementSibling?.getAttribute('data-block-id');
      if (previous) await onMoveBlock(block.id, null, { beforeId: previous });
    } else {
      const next = current.nextElementSibling?.getAttribute('data-block-id');
      if (next) await onMoveBlock(block.id, next);
    }
    setMenuFor(null);
    window.requestAnimationFrame(() => editorRef.current?.focus());
  };

  const columnMoveTargets = detail.blocks
    .filter((item) => item.kind === 'columnList')
    .flatMap((list) => columnSpecs(list).map((column, index) => ({ listId: list.id, columnId: column.id, label: `Column ${index + 1}` })));
  const moveToColumn = async (listId: string, columnId: string): Promise<void> => {
    const anchor = detail.blocks.filter((item) => item.data.columnListId === listId && item.data.columnId === columnId).at(-1)?.id ?? listId;
    await onMoveBlock(block.id, anchor, { data: { ...block.data, columnListId: listId, columnId } });
    setMenuFor(null);
    setColumnMoveOpen(false);
  };
  const moveOutOfColumn = async (): Promise<void> => {
    if (typeof block.data.columnListId !== 'string') return;
    const data = { ...block.data };
    delete data.columnListId;
    delete data.columnId;
    await onMoveBlock(block.id, block.data.columnListId, { data });
    setMenuFor(null);
    setColumnMoveOpen(false);
  };

  const copySyncedReference = async (): Promise<void> => {
    document.dispatchEvent(new Event('al-dafter:flush-blocks'));
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    const source = await api.blocks.get(block.id);
    const data = { ...source.data, syncOriginal: false, syncSourceId: source.data.syncSourceId || source.id };
    const id = await onInsert(source.id, source.kind, data);
    if (id) await onSaveBlock(id, source.content, source.kind, source.checked, undefined, data);
    setMenuFor(null);
  };

  const blockActionFooter = (
    <>
      {block.kind === 'quote' && (
        <>
          <div className="menu-separator" />
          <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => void saveData({ ...block.data, size: 'default' })}><Quote size={15} />Quote size: Default{block.data.size !== 'large' && <Check size={13} />}</button>
          <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => void saveData({ ...block.data, size: 'large' })}><Quote size={15} />Quote size: Large{block.data.size === 'large' && <Check size={13} />}</button>
        </>
      )}
      {block.kind === 'syncedBlock' && <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => void copySyncedReference()}><Copy size={15} />Copy reference</button>}
      <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMenuFor(null); void navigator.clipboard.writeText(`#block=${block.id}`).catch(() => undefined); }}><Link size={15} />Copy link</button>
      <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMenuFor(null); void onDuplicateBlock(block.id); }}><Copy size={15} />Duplicate</button>
      <button type="button" role="menuitem" disabled={columnMoveTargets.length === 0} onMouseDown={(event) => event.preventDefault()} onClick={() => setColumnMoveOpen((open) => !open)}><Columns3 size={15} />Move to<ChevronDown size={12} /></button>
      {columnMoveOpen && (
        <div className="block-column-move-menu">
          {columnMoveTargets.map((target) => (
            <button key={`${target.listId}:${target.columnId}`} type="button" role="menuitem" disabled={block.data.columnListId === target.listId && block.data.columnId === target.columnId} onMouseDown={(event) => event.preventDefault()} onClick={() => void moveToColumn(target.listId, target.columnId)}>{target.label}</button>
          ))}
          {typeof block.data.columnListId === 'string' && <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => void moveOutOfColumn()}>Move out of column</button>}
        </div>
      )}
      <button type="button" role="menuitem" disabled={index === 0} onMouseDown={(event) => event.preventDefault()} onClick={() => void moveBy(-1)}><ArrowUp size={15} />Move up</button>
      <button type="button" role="menuitem" disabled={index === total - 1} onMouseDown={(event) => event.preventDefault()} onClick={() => void moveBy(1)}><ArrowDown size={15} />Move down</button>
      <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMenuFor(null); onComment(); }}><MessageSquare size={15} />Comment</button>
      <div className="menu-separator" />
      <button type="button" role="menuitem" className="danger-menu-item" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMenuFor(null); void onDeleteBlock(block.id); }}><Trash2 size={15} />Delete</button>
    </>
  );

  const renderColumnList = (): React.ReactElement => {
    const columns = columnPreview ?? columnSpecs(block);
    const safeColumns = columns.length > 0 ? columns : [{ id: 'column-1', width: 50 }, { id: 'column-2', width: 50 }];
    const childrenByColumn = new Map<string, BlockRecord[]>();
    for (const child of detail.blocks) {
      if (child.data.columnListId !== block.id || typeof child.data.columnId !== 'string') continue;
      const list = childrenByColumn.get(child.data.columnId) ?? [];
      list.push(child);
      childrenByColumn.set(child.data.columnId, list);
    }
    const persistColumns = (next: ColumnSpec[]): Promise<void> => saveData({ columns: next });
    const runColumnMutation = async (action: () => Promise<void>): Promise<void> => {
      if (columnMutationRef.current) return;
      columnMutationRef.current = true;
      setColumnMutating(true);
      try {
        await action();
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      } finally {
        columnMutationRef.current = false;
        setColumnMutating(false);
      }
    };
    const addColumn = async (): Promise<void> => {
      if (safeColumns.length >= 5) return;
      const id = crypto.randomUUID();
      const width = 100 / (safeColumns.length + 1);
      const next = [...safeColumns.map((column) => ({ ...column, width })), { id, width }];
      await runColumnMutation(async () => {
        await persistColumns(next);
        const anchor = detail.blocks.filter((child) => child.data.columnListId === block.id).at(-1)?.id ?? block.id;
        await onInsert(anchor, 'paragraph', { columnListId: block.id, columnId: id });
      });
    };
    const removeColumn = async (index: number): Promise<void> => {
      if (safeColumns.length <= 1) return;
      const column = safeColumns[index];
      if (!column) return;
      const remaining = safeColumns.filter((_, itemIndex) => itemIndex !== index);
      const total = remaining.reduce((sum, item) => sum + item.width, 0) || 1;
      await runColumnMutation(async () => {
        for (const child of childrenByColumn.get(column.id) ?? []) await onDeleteBlock(child.id);
        await persistColumns(remaining.map((item) => ({ ...item, width: item.width / total * 100 })));
      });
    };
    const startResize = (index: number, event: React.PointerEvent<HTMLDivElement>): void => {
      if (index >= safeColumns.length - 1 || columnMutationRef.current) return;
      event.preventDefault();
      resizeRef.current = { index, startX: event.clientX, width: event.currentTarget.parentElement?.getBoundingClientRect().width ?? 674, columns: safeColumns.map((column) => ({ ...column })) };
      setColumnPreview(safeColumns.map((column) => ({ ...column })));
      event.currentTarget.setPointerCapture(event.pointerId);
    };
    const moveResize = (event: React.PointerEvent<HTMLDivElement>): void => {
      const resize = resizeRef.current;
      if (!resize) return;
      const total = resize.columns[resize.index]!.width + resize.columns[resize.index + 1]!.width;
      const delta = (event.clientX - resize.startX) / Math.max(1, resize.width) * 100;
      const left = Math.max(5, Math.min(total - 5, resize.columns[resize.index]!.width + delta));
      const next = resize.columns.map((column, itemIndex) => itemIndex === resize.index ? { ...column, width: left } : itemIndex === resize.index + 1 ? { ...column, width: total - left } : column);
      resize.columns = next;
      setColumnPreview(next);
    };
    const finishResize = (): void => {
      const resize = resizeRef.current;
      resizeRef.current = null;
      setColumnPreview(null);
      if (resize) void persistColumns(resize.columns);
    };
    const resizeBy = (index: number, delta: number): void => {
      if (index >= safeColumns.length - 1) return;
      const total = safeColumns[index]!.width + safeColumns[index + 1]!.width;
      const left = Math.max(5, Math.min(total - 5, safeColumns[index]!.width + delta));
      void persistColumns(safeColumns.map((column, itemIndex) => itemIndex === index ? { ...column, width: left } : itemIndex === index + 1 ? { ...column, width: total - left } : column));
    };
    const createColumnFromBlock = async (draggedId: string): Promise<void> => {
      if (!draggedId || safeColumns.length >= 5) return;
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      const dragged = await api.blocks.get(draggedId);
      if (dragged.kind === 'columnList') return;
      const id = crypto.randomUUID();
      const width = 100 / (safeColumns.length + 1);
      const normalized = safeColumns.map((column) => ({ ...column, width }));
      const next = edgeDrop === 'left' ? [{ id, width }, ...normalized] : [...normalized, { id, width }];
      await persistColumns(next);
      const children = detail.blocks.filter((child) => child.data.columnListId === block.id);
      const first = children[0]?.id;
      const last = children.at(-1)?.id;
      const data = { ...dragged.data, columnListId: block.id, columnId: id };
      try {
        if (edgeDrop === 'left') await onMoveBlock(draggedId, null, { beforeId: first && first !== draggedId ? first : block.id, data });
        else await onMoveBlock(draggedId, last && last !== draggedId ? last : block.id, { data });
        const fresh = await api.pages.get(detail.page.id);
        const moved = fresh.blocks.find((item) => item.id === draggedId);
        if (moved?.data.columnListId !== block.id || moved.data.columnId !== id) throw new Error('The block could not be moved into the new column.');
      } catch (error) {
        await persistColumns(safeColumns);
        onError(error instanceof Error ? error.message : String(error));
      }
      setEdgeDrop(null);
    };
    const handleColumnDragOver = (event: React.DragEvent<HTMLDivElement>): void => {
      const draggedId = draggedBlockId ?? event.dataTransfer.getData('text/al-dafter-block');
      if (!draggedId || safeColumns.length >= 5) { setEdgeDrop(null); return; }
      const rect = event.currentTarget.getBoundingClientRect();
      const edge = event.clientX - rect.left < 24 ? 'left' : rect.right - event.clientX < 24 ? 'right' : null;
      if (!edge) { setEdgeDrop(null); return; }
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setEdgeDrop(edge);
    };
    return (
      <div
        ref={blockRef}
        className={`page-block block-columnList ${locked ? 'is-locked' : ''} ${dropIndicator ? `is-drop-${dropIndicator}` : ''}`}
        data-block-id={block.id}
        style={{ paddingInlineStart: depth * 24 }}
        onDragStart={startBlockDrag}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragLeave={handleDragLeave}
        onDragEnd={() => { draggedBlockId = null; setDropIndicator(null); setEdgeDrop(null); }}
      >
        <div className="block-tools">
          <button type="button" tabIndex={-1} className="block-add" title="Click to add below. Alt-click to add a block above" aria-label="Click to add below. Alt-click to add a block above" onClick={(event) => void addRelative(event)}><BlockPlusIcon /></button>
          <button ref={handleRef} type="button" tabIndex={-1} draggable onDragStart={startBlockDrag} className="block-handle" title="Drag to move, click to open menu" aria-label="Drag to move, click to open menu" aria-expanded={menuFor === block.id} onClick={() => setMenuFor(menuFor === block.id ? null : block.id)}><BlockHandleIcon /></button>
        </div>
        <div
          className={`column-list ${edgeDrop ? `is-drop-${edgeDrop}` : ''}`}
          onDragOver={handleColumnDragOver}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEdgeDrop(null); }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const draggedId = draggedBlockId ?? event.dataTransfer.getData('text/al-dafter-block');
            if (edgeDrop && draggedId) void createColumnFromBlock(draggedId);
            setEdgeDrop(null);
          }}
        >
          {safeColumns.map((column, columnIndex) => {
            const children = childrenByColumn.get(column.id) ?? [];
            return (
              <Fragment key={column.id}>
                <div className="block-column" data-column-id={column.id} style={{ flexGrow: column.width, flexBasis: 0 }}>
                  {!locked && (
                    <div className="column-actions">
                      <button type="button" aria-label={`Delete column ${columnIndex + 1}`} title="Delete column" disabled={safeColumns.length <= 1 || columnMutating} onClick={() => void removeColumn(columnIndex)}><Trash2 size={13} /></button>
                    </div>
                  )}
                  {children.map((child, childIndex) => (
                    <BlockEditor
                      key={child.id} block={child} detail={detail} depth={Math.max(0, Math.min(5, Number(child.data.indent ?? 0)))}
                      pages={pages} index={childIndex} total={children.length} menuFor={menuFor} setMenuFor={setMenuFor}
                      focusBlockId={focusBlockId} onFocused={onFocused} locked={locked} onFocusTitle={onFocusTitle}
                      profileName={profileName}
                      columnListId={block.id} columnId={column.id}
                      onDirtyChange={onDirtyChange} onSaveBlock={onSaveBlock} onRecordEdit={onRecordEdit} onInsert={onInsert} onMoveBlock={onMoveBlock}
                      onDeleteBlock={onDeleteBlock} onDuplicateBlock={onDuplicateBlock} onCreatePage={onCreatePage}
                      onCreateDatabase={onCreateDatabase} onComment={onComment} onError={onError}
                    />
                  ))}
                  {children.length === 0 && (locked ? <div className="column-empty">Empty column</div> : <button type="button" className="column-empty" aria-label="Type in empty column" onClick={() => void onInsert(block.id, 'paragraph', { columnListId: block.id, columnId: column.id })}>Type…</button>)}
                </div>
                {columnIndex < safeColumns.length - 1 && (locked ? (
                  <div className="column-resizer is-static" aria-hidden="true"><span /></div>
                ) : (
                  <div
                    className="column-resizer" role="separator" tabIndex={0} aria-label="Resize columns" aria-orientation="vertical"
                    aria-valuemin={5} aria-valuemax={95} aria-valuenow={Math.round(column.width)}
                    onPointerDown={(event) => startResize(columnIndex, event)} onPointerMove={moveResize}
                    onPointerUp={finishResize} onPointerCancel={finishResize}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                        event.preventDefault(); resizeBy(columnIndex, event.key === 'ArrowLeft' ? -2 : 2);
                      }
                    }}
                  ><span /></div>
                ))}
              </Fragment>
            );
          })}
          {!locked && <button type="button" className="column-add" aria-label="Add column" title="Add column" disabled={safeColumns.length >= 5 || columnMutating} onClick={() => void addColumn()}><Plus size={15} /></button>}
        </div>
        {menuFor === block.id && (
          <BlockMenu
            block={block} query="" selectedIndex={0} onKind={chooseKind} pages={pages} onPage={choosePage}
            footer={blockActionFooter} variant="action" style={actionPosition}
            onColor={(color) => { void saveData({ ...block.data, color }); setMenuFor(null); }}
            onClose={() => setMenuFor(null)}
            editedLabel={editedLabel(detail.page.updatedAt).replace(/^Edited /, '')}
            profileName={profileName} blockText={plainText(block.content)}
          />
        )}
      </div>
    );
  };

  if (block.kind === 'columnList') return renderColumnList();

  if (locked) {
    if (block.kind === 'divider') {
      return <div className="page-block block-divider is-locked" data-block-id={block.id} style={{ paddingInlineStart: depth * 24 }}><hr /></div>;
    }
    return (
      <div
        className={`page-block block-${block.kind} block-color-${String(block.data.color ?? 'default')} is-locked ${block.kind === 'checklist' && block.checked ? 'is-checked' : ''}`}
        data-block-id={block.id}
        style={{ paddingInlineStart: depth * 24 }}
      >
        {block.kind === 'checklist' && <span className={`checklist-box ${block.checked ? 'is-checked' : ''}`}>{block.checked && <Check size={13} />}</span>}
        <div className="block-editor block-editor-static" dangerouslySetInnerHTML={{ __html: block.content || `<p>${escapeHtml(plainText(block.content) || BLOCK_LABELS[block.kind])}</p>` }} />
      </div>
    );
  }

  if (block.kind === 'divider') {
    return (
      <div
        ref={blockRef}
        className={`page-block block-divider ${dropIndicator ? `is-drop-${dropIndicator}` : ''}`}
        data-block-id={block.id}
        draggable={false}
        onDragStart={startBlockDrag}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragLeave={handleDragLeave}
        onDragEnd={() => { draggedBlockId = null; setDropIndicator(null); setEdgeDrop(null); }}
      >
        <div className="block-tools">
          <button type="button" tabIndex={-1} className="block-add" title="Click to add below. Alt-click to add a block above" aria-label="Click to add below. Alt-click to add a block above" onClick={(event) => void addRelative(event)}><BlockPlusIcon /></button>
          <button ref={handleRef} type="button" tabIndex={-1} draggable onDragStart={startBlockDrag} className="block-handle" title="Drag to move, click to open menu" aria-label="Drag to move, click to open menu" aria-expanded={menuFor === block.id} onClick={() => setMenuFor(menuFor === block.id ? null : block.id)}><BlockHandleIcon /></button>
        </div>
        <hr />
        {menuFor === block.id && (
          <BlockMenu
            block={block} query="" selectedIndex={0} onKind={chooseKind} pages={pages} onPage={choosePage}
            footer={blockActionFooter} variant="action" style={actionPosition}
            onColor={(color) => { void saveData({ ...block.data, color }); setMenuFor(null); }}
            onClose={() => setMenuFor(null)}
            editedLabel={editedLabel(detail.page.updatedAt).replace(/^Edited /, '')}
            profileName={profileName} blockText={plainText(block.content)}
          />
        )}
      </div>
    );
  }

  const whiteboardData = block.data && Array.isArray(block.data.elements) ? block.data as unknown as WhiteboardData : { elements: [] };
  const specialContent = block.kind === 'whiteboard'
    ? <WhiteboardView data={whiteboardData} revision={block.revision} onChange={(data) => saveData(data as unknown as Record<string, unknown>)} />
    : block.kind === 'table'
      ? <TableBlock data={block.data} onChange={saveData} />
      : block.kind === 'image'
        ? <ImageBlock data={block.data} onChange={saveData} onError={onError} />
        : block.kind === 'audio'
          ? <AudioBlock data={block.data} onChange={saveData} onError={onError} />
          : block.kind === 'embed'
          ? <EmbedBlock data={block.data} onChange={saveData} />
          : block.kind === 'equation'
            ? <EquationBlock data={block.data} onChange={saveData} />
            : block.kind === 'toc'
              ? <TocBlock detail={detail} />
              : block.kind === 'bookmark'
                ? <BookmarkBlock data={block.data} onChange={saveData} onError={onError} />
                : block.kind === 'video'
                  ? <VideoBlock data={block.data} onChange={saveData} onError={onError} />
                  : block.kind === 'file'
                    ? <FileBlock data={block.data} onChange={saveData} onError={onError} />
                    : block.kind === 'page'
                      ? <InlinePageBlock pageId={typeof block.data.pageId === 'string' ? block.data.pageId : ''} pages={pages} />
                      : block.kind === 'breadcrumb'
                        ? <BreadcrumbBlock pageId={detail.page.id} pages={pages} />
                      : null;
  const editor = (
    <div
      ref={editorRef}
      className={`block-editor ${block.kind === 'code' ? 'code-editor' : ''}`}
      contentEditable suppressContentEditableWarning
      dir={block.kind === 'code' ? 'ltr' : 'auto'}
      role="textbox" aria-label={BLOCK_LABELS[block.kind]}
      data-placeholder={block.kind === 'checklist' ? 'To-do' : block.kind === 'code' ? 'Write code…' : 'Press / to insert blocks'}
      onInput={scheduleSave} onBlur={() => void save()} onKeyDown={onKeyDown} onPaste={onPaste}
    />
  );

  return (
    <div
      ref={blockRef}
      className={`page-block block-${block.kind} block-color-${String(block.data.color ?? 'default')} ${block.kind === 'quote' && block.data.size === 'large' ? 'quote-large' : ''} ${block.kind === 'checklist' && block.checked ? 'is-checked' : ''} ${dropIndicator ? `is-drop-${dropIndicator}` : ''}`}
      data-block-id={block.id}
      style={{ paddingInlineStart: depth * 24 }}
      draggable={false}
      onDragStart={startBlockDrag}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onDragLeave={handleDragLeave}
      onDragEnd={() => { draggedBlockId = null; setDropIndicator(null); setEdgeDrop(null); }}
    >
      <div className="block-tools">
        <button type="button" tabIndex={-1} className="block-add" title="Click to add below. Alt-click to add a block above" aria-label="Click to add below. Alt-click to add a block above" onClick={(event) => void addRelative(event)}><BlockPlusIcon /></button>
        <button ref={handleRef} type="button" tabIndex={-1} draggable onDragStart={startBlockDrag} className="block-handle" title="Drag to move, click to open menu" aria-label="Drag to move, click to open menu" aria-expanded={menuFor === block.id} onClick={() => setMenuFor(menuFor === block.id ? null : block.id)}><BlockHandleIcon /></button>
      </div>

      {block.kind === 'syncedBlock' && <div className="synced-block-status">{typeof block.data.syncSourceId === 'string' && block.data.syncSourceId ? 'Synced content' : 'Editing original'}</div>}
      {block.kind === 'callout' && <button type="button" className="callout-icon" aria-label="Change callout icon" title="Change callout icon" onClick={() => {
        const icons = ['💡', '📚', '⚠️', '✅', '📌'];
        const current = String(block.data.icon ?? '💡');
        const next = icons[(icons.indexOf(current) + 1) % icons.length] ?? '💡';
        saveData({ ...block.data, icon: next });
      }}>{String(block.data.icon ?? '💡')}</button>}
      {block.kind.startsWith('toggle') && <button type="button" className="toggle-arrow" aria-label={block.data.collapsed ? `Expand ${BLOCK_LABELS[block.kind]}` : `Collapse ${BLOCK_LABELS[block.kind]}`} aria-expanded={!block.data.collapsed} onClick={() => saveData({ ...block.data, collapsed: !block.data.collapsed })}><ChevronRight size={15} className={block.data.collapsed ? '' : 'is-open'} /></button>}
      {block.kind === 'checklist' && (
        <button type="button" className="checklist-box" aria-label={block.checked ? 'Mark incomplete' : 'Mark complete'} aria-pressed={block.checked} onClick={() => void savePatch(block.kind, !block.checked)}>
          {block.checked && <Check size={13} />}
        </button>
      )}
      {block.kind === 'code' ? (
        <div className={`code-block ${block.data.wrap ? 'is-wrapped' : ''}`}>
          <div className="code-block-toolbar">
            <select aria-label="Code language" value={String(block.data.language ?? 'Plain text')} onChange={(event) => saveData({ ...block.data, language: event.target.value })}>
              {CODE_LANGUAGES.map((language) => <option key={language} value={language}>{language}</option>)}
            </select>
            <button type="button" aria-label="Copy code" title="Copy code" onClick={() => { void navigator.clipboard.writeText(editorRef.current?.innerText ?? '').then(() => { setCodeCopied(true); window.setTimeout(() => setCodeCopied(false), 1500); }).catch(() => onError('Could not copy the code.')); }}>{codeCopied ? <Check size={14} /> : <Copy size={14} />}</button>
            <button type="button" aria-label="Wrap code" title="Wrap code" aria-pressed={Boolean(block.data.wrap)} onClick={() => saveData({ ...block.data, wrap: !block.data.wrap })}><WrapText size={14} /></button>
          </div>
          <div className="code-block-content">{editor}</div>
        </div>
      ) : specialContent ?? editor}

      {mentionQuery !== null && (
        <MentionMenu pages={pages} query={mentionQuery} selectedIndex={mentionIndex} onSelect={chooseMention} onCreatePage={chooseCreatedPage} style={mentionPosition} />
      )}
      {menuFor === block.id && (
        <BlockMenu
          block={block} query={slashQuery ?? ''} selectedIndex={slashIndex} onKind={chooseKind} pages={pages} onPage={choosePage}
          onCreatePage={chooseCreatedPage} onCreateDatabase={chooseDatabase}
          style={slashQuery !== null ? slashPosition : actionPosition}
          variant={slashQuery === null ? 'action' : 'slash'}
          footer={slashQuery === null ? blockActionFooter : undefined}
          onClose={() => { setMenuFor(null); setSlashQuery(null); setSlashPosition(undefined); }}
          onColor={(color) => { void saveData({ ...block.data, color }); setMenuFor(null); }}
          editedLabel={editedLabel(detail.page.updatedAt).replace(/^Edited /, '')}
          profileName={profileName} blockText={plainText(block.content)}
        />
      )}
    </div>
  );
}

/** Breadcrumb block: renders the page's ancestor path, with links to each parent page. */
function BreadcrumbBlock({ pageId, pages }: { pageId: string; pages: PageRecord[] }): React.ReactElement {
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
function InlinePageBlock({ pageId, pages }: { pageId: string; pages: PageRecord[] }): React.ReactElement {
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

function databaseDescription(database: DatabaseRecord): string {
  if (database.name === 'Notes & drafts') return 'Click through the different database tabs to see other views.';
  if (database.name === 'Studue Web') return 'Click a course card to view lecture notes, homework, and course details. Use the New course button to add courses to your semester.';
  return database.description;
}

export function Editor({
  detail, pages, profileName, database, saving, focusTitle, focusBlockId, onFocused, onDirtyChange,
  onTitleSave, onCoverSave, onInsert, onInsertBlocks, onCreateChildPage, onCreateDatabase,
  onSaveBlock, onRecordEdit, onMoveBlock, onDeleteBlock, onDuplicateBlock, commentsRequest, onCommentCountChange, onOpenPage, onError, onDatabaseChanged,
}: EditorProps): React.ReactElement {
  const [title, setTitle] = useState(detail.page.title);
  const [icon, setIcon] = useState(detail.page.icon);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // A document-level Escape listener must exist before any menu opens: the
  // per-block listener is attached only after the menu's state render, which
  // loses an Escape pressed immediately after clicking the gutter handle on
  // slower machines (CI). Keep the current owner in a ref so this listener
  // can be installed once at Editor mount.
  const menuForRef = useRef(menuFor);
  menuForRef.current = menuFor;
  useEffect(() => {
    const onEscape = (event: KeyboardEvent): void => {
      const owner = menuForRef.current;
      if (!owner || event.key !== 'Escape') return;
      event.preventDefault();
      setMenuFor(null);
      document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(owner)}"] .block-handle`)?.focus();
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, []);
  const [iconMenu, setIconMenu] = useState(false);
  const [coverMenu, setCoverMenu] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [coverTab, setCoverTab] = useState<'gallery' | 'upload' | 'link'>('gallery');
  const [coverLink, setCoverLink] = useState('');
  const [repositioning, setRepositioning] = useState(false);
  const [templateMenu, setTemplateMenu] = useState(false);
  const [coverPosition, setCoverPosition] = useState(detail.page.coverPosition ?? 'center 50%');
  const coverAssetUrl = useAssetUrl(detail.page.cover);
  const [selectionTools, setSelectionTools] = useState<{ left: number; top: number; element: HTMLElement; blockIds: string[]; range: Range } | null>(null);
  const [formatTypeOpen, setFormatTypeOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [hasLocalContent, setHasLocalContent] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const blocksRef = useRef<HTMLDivElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const repositionRef = useRef<{ startY: number; startPosition: number; height: number } | null>(null);
  const titleDirtyRef = useRef(false);
  const titleGenerationRef = useRef(0);
  const titleCommitRef = useRef<() => Promise<void>>(async () => undefined);
  const titleSnapshotRef = useRef({ title, icon, pageId: detail.page.id, pageTitle: detail.page.title, onTitleSave, onError });
  const dirtySourcesRef = useRef(new Set<string>());
  const mountedRef = useRef(true);

  useEffect(() => {
    setIcon(detail.page.icon);
    setCoverPosition(detail.page.coverPosition ?? 'center 50%');
    if (!titleDirtyRef.current) setTitle(detail.page.title);
  }, [detail.page.id, detail.page.title, detail.page.icon, detail.page.coverPosition, detail.page.revision]);

  useEffect(() => {
    if (!focusTitle) return;
    titleRef.current?.focus();
    titleRef.current?.select();
  }, [focusTitle, detail.page.id]);

  useEffect(() => {
    if (!commentsRequest || commentsRequest.pageId !== detail.page.id) return;
    setCommentsOpen(true);
    const timer = window.setTimeout(() => {
      document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [commentsRequest, detail.page.id]);

  useEffect(() => {
    if (!coverMenu) return;
    const onKeyDown = (event: KeyboardEvent): void => { if (event.key === 'Escape') setCoverMenu(false); };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as HTMLElement;
      if (!target.closest('.cover-menu, .add-cover-button, .cover-actions')) setCoverMenu(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [coverMenu]);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const hide = (): void => setSelectionTools(null);
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      setSelectionTools(null);
      setFormatTypeOpen(false);
    };
    window.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const markDirty = useCallback((source: string, dirty: boolean): void => {
    if (!mountedRef.current) return;
    if (dirty) {
      dirtySourcesRef.current.add(source);
      if (source !== 'title') setHasLocalContent(true);
    } else dirtySourcesRef.current.delete(source);
    onDirtyChange(dirtySourcesRef.current.size > 0);
  }, [onDirtyChange]);

  const markTitleDirty = (dirty: boolean): void => {
    titleDirtyRef.current = dirty;
    markDirty('title', dirty);
  };

  titleSnapshotRef.current = { title, icon, pageId: detail.page.id, pageTitle: detail.page.title, onTitleSave, onError };
  const commitTitle = async (): Promise<void> => {
    if (!titleDirtyRef.current) return;
    const snapshot = titleSnapshotRef.current;
    const generation = titleGenerationRef.current;
    const next = snapshot.title.trim() || 'Untitled';
    if (next !== snapshot.title) setTitle(next);
    titleDirtyRef.current = false;
    markTitleDirty(false);
    if (next === snapshot.pageTitle) return;
    try {
      await snapshot.onTitleSave(next, snapshot.icon);
    } catch (error) {
      if (generation === titleGenerationRef.current) {
        titleDirtyRef.current = true;
        markTitleDirty(true);
        snapshot.onError(error instanceof Error ? error.message : String(error));
      }
    }
  };
  titleCommitRef.current = commitTitle;

  useEffect(() => {
    const flushTitle = (): void => { void titleCommitRef.current(); };
    document.addEventListener('al-dafter:flush-blocks', flushTitle);
    window.addEventListener('pagehide', flushTitle);
    return () => {
      document.removeEventListener('al-dafter:flush-blocks', flushTitle);
      window.removeEventListener('pagehide', flushTitle);
    };
  }, []);

  useEffect(() => () => { void titleCommitRef.current(); }, []);

  const captureSelection = (): void => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      setSelectionTools(null); return;
    }
    const anchor = selection.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const editable = element?.closest<HTMLElement>('[contenteditable="true"]');
    if (!editable || !blocksRef.current?.contains(editable)) {
      setSelectionTools(null); return;
    }
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect.width && !rect.height) { setSelectionTools(null); return; }
    const blockIds = Array.from(blocksRef.current?.querySelectorAll<HTMLElement>('.block-editor[contenteditable="true"]') ?? [])
      .filter((editor) => {
        try { return range.intersectsNode(editor); } catch { return false; }
      })
      .map((editor) => editor.closest<HTMLElement>('[data-block-id]')?.getAttribute('data-block-id'))
      .filter((id): id is string => Boolean(id));
    if (blockIds.length === 0) { setSelectionTools(null); return; }
    const left = Math.min(Math.max(12, rect.right + 12), Math.max(12, window.innerWidth - 236));
    const top = Math.min(Math.max(12, rect.bottom + 8), Math.max(12, window.innerHeight - 199));
    setSelectionTools({ left, top, element: editable, blockIds, range: range.cloneRange() });
  };

  const currentSelectedBlockIds = (): string[] => {
    if (selectionTools) return selectionTools.blockIds;
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return [];
    const range = selection.getRangeAt(0);
    return Array.from(blocksRef.current?.querySelectorAll<HTMLElement>('.block-editor[contenteditable="true"]') ?? [])
      .filter((editor) => {
        try { return range.intersectsNode(editor); } catch { return false; }
      })
      .map((editor) => editor.closest<HTMLElement>('[data-block-id]')?.getAttribute('data-block-id'))
      .filter((id): id is string => Boolean(id));
  };

  const copySelectedBlocks = (event: React.ClipboardEvent<HTMLDivElement>, cut = false): void => {
    const selected = currentSelectedBlockIds();
    if (selected.length < 2) return;
    event.preventDefault();
    const selectedSet = new Set(selected);
    const ids = detail.blocks.filter((block) => selectedSet.has(block.id) || (block.kind === 'columnList' && selectedSet.has(String(block.data.columnListId ?? '')))).map((block) => block.id);
    const inputs = ids.map((id) => {
      const block = detail.blocks.find((item) => item.id === id)!;
      const content = blocksRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"] .block-editor[contenteditable="true"]`)?.innerHTML ?? block.content;
      return { kind: block.kind, content, checked: block.checked, data: block.data };
    });
    event.clipboardData.setData(BLOCK_CLIPBOARD_MIME, serializeBlockClipboard(inputs));
    event.clipboardData.setData('text/html', `<div>${inputs.map((input) => `<div>${input.content}</div>`).join('')}</div>`);
    event.clipboardData.setData('text/plain', inputs.map((input) => plainText(input.content)).join('\n'));
    if (cut) {
      setSelectionTools(null);
      void (async () => {
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
        await new Promise((resolve) => window.setTimeout(resolve, 0));
        for (const id of ids) await onDeleteBlock(id);
      })();
    }
  };

  const format = (command: string, value?: string): void => {
    if (!selectionTools) return;
    if (command === 'createLink') value = window.prompt('Paste a link', 'https://') ?? undefined;
    const savedRange = selectionTools.range.cloneRange();
    const editors = selectionTools.blockIds
      .map((id) => blocksRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"] .block-editor[contenteditable="true"]`))
      .filter((editor): editor is HTMLElement => Boolean(editor));
    for (const editor of editors) {
      editor.focus();
      if (editors.length === 1) {
        try {
          const selection = window.getSelection();
          selection?.removeAllRanges();
          selection?.addRange(savedRange);
        } catch {
          // Fall back to the full editable when the saved range was detached.
        }
      } else {
        const range = document.createRange();
        range.selectNodeContents(editor);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      if (command === 'inlineCode' || command === 'highlight') {
        const selected = editors.length > 1 ? editor.innerHTML : escapeHtml(window.getSelection()?.toString() ?? editor.textContent ?? '');
        const html = command === 'inlineCode'
          ? `<code>${selected}</code>`
          : `<mark>${selected}</mark>`;
        document.execCommand('insertHTML', false, html);
      } else {
        document.execCommand(command, false, value);
      }
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    try {
      const selection = window.getSelection();
      if (editors.length > 1 && editors[0] && editors.at(-1)) {
        const range = document.createRange();
        const start = textBoundary(editors[0], false);
        const end = textBoundary(editors.at(-1)!, true);
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        selection?.removeAllRanges();
        selection?.addRange(range);
        setSelectionTools({ ...selectionTools, element: editors.at(-1)!, range: range.cloneRange() });
      } else if (savedRange.startContainer.isConnected && savedRange.endContainer.isConnected) {
        selection?.removeAllRanges();
        selection?.addRange(savedRange);
      } else if (editors[0]) {
        const range = document.createRange();
        range.selectNodeContents(editors[0]);
        selection?.removeAllRanges();
        selection?.addRange(range);
        setSelectionTools({ ...selectionTools, range: range.cloneRange() });
      }
    } catch {
      // The selected blocks may have been removed by a bulk action.
    }
  };

  useEffect(() => {
    const handler = (event: Event): void => format((event as CustomEvent<{ command: string }>).detail.command);
    document.addEventListener('al-dafter:format-selection', handler);
    return () => document.removeEventListener('al-dafter:format-selection', handler);
  }, [selectionTools]);

  const runBulkAction = async (action: (id: string) => Promise<void>): Promise<void> => {
    if (!selectionTools) return;
    const ids = [...selectionTools.blockIds];
    document.dispatchEvent(new Event('al-dafter:flush-blocks'));
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    setSelectionTools(null);
    setFormatTypeOpen(false);
    for (const id of ids) await action(id);
  };

  const changeSelectedKind = async (kind: BlockKind): Promise<void> => {
    if (!selectionTools) return;
    const payloads = selectionTools.blockIds.map((id) => ({
      id,
      content: blocksRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"] .block-editor[contenteditable="true"]`)?.innerHTML ?? '',
      block: detail.blocks.find((item) => item.id === id),
    })).filter((item): item is { id: string; content: string; block: BlockRecord } => Boolean(item.block));
    document.dispatchEvent(new Event('al-dafter:flush-blocks'));
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    setSelectionTools(null);
    setFormatTypeOpen(false);
    for (const payload of payloads) {
      const latest = await api.blocks.get(payload.id);
      await onSaveBlock(payload.id, payload.content, kind, undefined, latest.revision);
    }
  };

  const selectIcon = (next: string): void => {
    setIcon(next);
    setIconMenu(false);
    void onTitleSave(title.trim() || 'Untitled', next).catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const removeIcon = (): void => {
    setIcon('');
    setIconMenu(false);
    void onTitleSave(title.trim() || 'Untitled', '').catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };

  const isBlank = !database && !detail.page.locked && !detail.page.cover && !hasLocalContent
    && detail.blocks.every((block) => !plainText(block.content) && !['whiteboard', 'table', 'image', 'audio', 'embed', 'equation', 'columnList', 'page'].includes(block.kind))
    && !detail.children.length;
  const sourceBlocks = database
    ? detail.blocks.filter((block, index) => !(index < 2 && (block.kind === 'paragraph' || (index === 0 && block.kind === 'heading2'))))
    : detail.blocks;
  const renderedBlocks: Array<{ block: BlockRecord; depth: number }> = [];
  let collapsedDepth: number | null = null;
  for (const block of sourceBlocks) {
    if (typeof block.data.columnListId === 'string') {
      const parent = sourceBlocks.find((item) => item.kind === 'columnList' && item.id === block.data.columnListId);
      if (parent && columnSpecs(parent).some((column) => column.id === block.data.columnId)) continue;
    }
    const depth = Math.max(0, Math.min(5, Number(block.data.indent ?? 0)));
    if (collapsedDepth !== null && depth > collapsedDepth) continue;
    collapsedDepth = null;
    renderedBlocks.push({ block, depth });
    if (block.kind.startsWith('toggle') && block.data.collapsed) collapsedDepth = depth;
  }

  const positionValue = Number.parseInt(coverPosition.match(/(\d+)%/)?.[1] ?? '50', 10);
  const uploadCover = async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') { onError('Choose a PNG, JPG, GIF, or WebP cover image.'); return; }
    setCoverUploading(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 });
      await onCoverSave(reference, 'center 50%');
      setCoverMenu(false);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setCoverUploading(false);
    }
  };
  const applyCoverLink = (): void => {
    const url = coverLink.trim();
    if (!/^https?:\/\//i.test(url)) { onError('Enter a valid http or https cover image URL.'); return; }
    void onCoverSave(url, 'center 50%')
      .then(() => { setCoverLink(''); setCoverMenu(false); })
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const startReposition = (event: React.PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const height = event.currentTarget.getBoundingClientRect().height;
    repositionRef.current = { startY: event.clientY, startPosition: positionValue, height };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveReposition = (event: React.PointerEvent<HTMLDivElement>): void => {
    const start = repositionRef.current;
    if (!start) return;
    const next = Math.max(0, Math.min(100, start.startPosition - ((event.clientY - start.startY) / start.height) * 100));
    setCoverPosition(`center ${next.toFixed(2)}%`);
  };
  const finishReposition = (): void => { repositionRef.current = null; };
  const saveReposition = (): void => {
    void onCoverSave(detail.page.cover, coverPosition)
      .then(() => setRepositioning(false))
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const startTranscribing = async (): Promise<void> => {
    if (renderedBlocks.length === 0) {
      await onInsert(null, 'paragraph');
      return;
    }
    blocksRef.current?.querySelector<HTMLElement>('.block-editor')?.focus();
  };

  const focusComments = (): void => {
    setCommentsOpen(true);
    window.setTimeout(() => {
      document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
    }, 0);
  };

  const coverPicker = coverMenu ? (
    <div className="cover-menu" role="dialog" aria-label="Page cover">
      <div className="cover-menu-tabs" role="tablist" aria-label="Cover source">
        {(['gallery', 'upload', 'link'] as const).map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={coverTab === tab} className={coverTab === tab ? 'is-active' : ''} onClick={() => setCoverTab(tab)}>
            {tab === 'gallery' ? 'Gallery' : tab === 'upload' ? 'Upload' : 'Link'}
          </button>
        ))}
        <button type="button" className="cover-menu-remove" onClick={() => { void onCoverSave(null, null).then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }}>Remove</button>
      </div>
      {coverTab === 'gallery' && (
        <>
          <div className="cover-gallery-heading">Color &amp; gradient</div>
          <div className="cover-grid">
            {COVER_SOLIDS.map((cover) => (
              <button type="button" key={cover.value} className="cover-swatch" onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <span style={{ backgroundColor: cover.value }} />
              </button>
            ))}
            {COVER_GRADIENTS.map((cover) => (
              <button type="button" key={cover.name} className="cover-swatch" onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <span style={{ backgroundImage: cover.value }} />
              </button>
            ))}
          </div>
          <div className="cover-gallery-heading">Uploads &amp; scenes</div>
          <div className="cover-grid">
            {COVER_OPTIONS.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} />
              </button>
            ))}
          </div>
        </>
      )}
      {coverTab === 'upload' && (
        <button type="button" className="cover-upload" onClick={() => coverInputRef.current?.click()} disabled={coverUploading}><Upload size={22} /><strong>{coverUploading ? 'Uploading…' : 'Upload image'}</strong><span>PNG, JPG, GIF, or WebP · processed locally</span></button>
      )}
      {coverTab === 'link' && (
        <div className="cover-link-form"><input value={coverLink} onChange={(event) => setCoverLink(event.target.value)} placeholder="Paste an image link…" aria-label="Cover image link" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') applyCoverLink(); }} /><button type="button" className="primary-button" onClick={applyCoverLink}>Apply</button></div>
      )}
      <input ref={coverInputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload cover image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) uploadCover(file); }} />
    </div>
  ) : null;

  const selectedKinds = selectionTools?.blockIds.map((id) => detail.blocks.find((block) => block.id === id)?.kind).filter((kind): kind is BlockKind => Boolean(kind)) ?? [];
  const selectionTypeLabel = selectedKinds.length > 0 && selectedKinds.every((kind) => kind === selectedKinds[0])
    ? selectedKinds[0] === 'paragraph' ? 'Normal Text' : BLOCK_LABELS[selectedKinds[0]!]
    : 'Normal Text';

  const focusEditorAtEnd = (editor: HTMLElement): void => {
    editor.focus();
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };

  const focusBlockAtEnd = (id: string): void => {
    const editor = blocksRef.current?.querySelector<HTMLElement>(`[data-block-id="${id}"] .block-editor[contenteditable="true"]`);
    if (editor) focusEditorAtEnd(editor);
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0 || database || detail.page.locked) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, a, input, textarea, select, [contenteditable="true"], .block-tools, .editor-header, .page-cover, .database-view, .page-comments, .subpages, .format-toolbar, .editor-save-indicator')) return;
    const columnEditor = target.closest('.block-column')?.querySelector<HTMLElement>('.block-editor[contenteditable="true"]');
    if (columnEditor) {
      event.preventDefault();
      focusEditorAtEnd(columnEditor);
      return;
    }
    if (renderedBlocks.length === 1 && renderedBlocks[0]?.block.kind === 'paragraph' && !plainText(renderedBlocks[0].block.content)) {
      event.preventDefault();
      focusBlockAtEnd(renderedBlocks[0].block.id);
      return;
    }
    const blockElements = Array.from(blocksRef.current?.querySelectorAll<HTMLElement>(':scope > .page-block') ?? []);
    if (blockElements.length === 0) {
      event.preventDefault();
      void onInsert(null, 'paragraph');
      return;
    }
    const y = event.clientY;
    const containing = blockElements.find((element) => {
      const rect = element.getBoundingClientRect();
      return y >= rect.top && y <= rect.bottom;
    });
    if (containing?.dataset.blockId) {
      event.preventDefault();
      focusBlockAtEnd(containing.dataset.blockId);
      return;
    }
    const firstRect = blockElements[0]!.getBoundingClientRect();
    if (y < firstRect.top) {
      event.preventDefault();
      focusBlockAtEnd(blockElements[0]!.dataset.blockId!);
      return;
    }
    const previous = [...blockElements].reverse().find((element) => y > element.getBoundingClientRect().bottom);
    event.preventDefault();
    void onInsert(previous?.dataset.blockId ?? null, 'paragraph');
  };

  return (
    <article className={`editor-page font-${detail.page.fontStyle} ${detail.page.smallText ? 'small-text' : ''} ${detail.page.fullWidth ? 'full-width' : ''} ${detail.page.locked ? 'is-locked' : ''} ${isBlank ? 'is-blank' : ''} ${detail.page.cover ? 'has-cover' : 'has-no-cover'} ${icon ? 'has-icon' : ''} ${database ? 'has-database' : ''}`} onPointerDown={handleCanvasPointerDown}>
      {detail.page.cover && (
        <section className={`page-cover ${repositioning ? 'is-repositioning' : ''}`} aria-label="Page cover">
          <div
            className="page-cover-image"
            style={isCoverGradient(detail.page.cover) ? { backgroundImage: detail.page.cover, backgroundPosition: coverPosition } : { backgroundImage: `url("${coverAssetUrl ?? coverUrl(detail.page.cover)}")`, backgroundPosition: coverPosition }}
            tabIndex={repositioning ? 0 : -1}
            role={repositioning ? 'button' : undefined}
            aria-label={repositioning ? 'Drag image to reposition' : undefined}
            onPointerDown={repositioning ? startReposition : undefined}
            onPointerMove={repositioning ? moveReposition : undefined}
            onPointerUp={repositioning ? finishReposition : undefined}
            onPointerCancel={repositioning ? finishReposition : undefined}
            onKeyDown={repositioning ? (event) => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                const next = Math.max(0, Math.min(100, positionValue + (event.key === 'ArrowUp' ? 2 : -2)));
                setCoverPosition(`center ${next}%`);
              }
            } : undefined}
          />
          {!repositioning && !detail.page.locked && (
            <div className="cover-actions">
              <button type="button" onClick={() => { setCoverMenu((open) => !open); }}>Change</button>
              <button type="button" onClick={() => { setRepositioning(true); setCoverMenu(false); }}>Reposition</button>
              <button type="button" aria-label="Download cover" title="Download cover" onClick={() => {
                const anchor = document.createElement('a');
                anchor.href = coverAssetUrl ?? coverUrl(detail.page.cover!);
                anchor.download = 'al-dafter-cover';
                anchor.click();
              }}><Download size={14} /></button>
            </div>
          )}
          {repositioning && (
            <div className="reposition-control"><span>Drag image to reposition</span><button type="button" className="text-button" onClick={() => { setCoverPosition(detail.page.coverPosition ?? 'center 50%'); setRepositioning(false); }}>Cancel</button><button type="button" className="primary-button" onClick={saveReposition}>Save</button></div>
          )}
          {coverPicker}
        </section>
      )}

      <header className="editor-header">
        <div className="editor-header-inner">
          <div className="page-header-actions">
            {!detail.page.locked && !icon && <button type="button" className="add-icon-button" onClick={() => setIconMenu(true)}><span aria-hidden="true">☺</span>Add icon</button>}
            {!detail.page.locked && !detail.page.cover && <button type="button" className="add-cover-button" onClick={() => setCoverMenu((open) => !open)}><Image size={15} />Add cover</button>}
            <Backlinks pageId={detail.page.id} revision={detail.page.revision} onOpenPage={onOpenPage} onError={onError} />
            {!database && <button type="button" className="add-comment-button" onClick={focusComments}><MessageSquare size={15} />Add comment</button>}
          </div>
          {!detail.page.cover && coverPicker}
          <div className={`editor-icon-wrap ${icon || iconMenu ? '' : 'is-empty'}`}>
            {icon && !detail.page.locked && (
              <button type="button" className="page-icon-button" onClick={() => setIconMenu(true)} aria-label="Change page icon" title="Change page icon">
                <PageIcon name={icon} size={78} />
              </button>
            )}
            {icon && detail.page.locked && <PageIcon name={icon} size={78} />}
            {iconMenu && !detail.page.locked && (
              <IconPicker
                value={icon}
                onSelect={selectIcon}
                onRemove={removeIcon}
                onClose={() => setIconMenu(false)}
                onError={onError}
              />
            )}
          </div>
          {detail.page.locked ? (
            <h1 className="editor-title locked-title" dir="auto">{title || 'Untitled'}</h1>
          ) : (
            <input
              ref={titleRef} className="editor-title" value={title}
              onChange={(event) => { titleGenerationRef.current += 1; setTitle(event.target.value); markTitleDirty(true); }}
              onBlur={() => void commitTitle()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault(); event.currentTarget.blur();
                  void startTranscribing();
                }
              }}
              dir="auto" aria-label="Page title" placeholder="New page"
            />
          )}
          {database && <p className="editor-description" dir="auto">{databaseDescription(database)}</p>}
        </div>
      </header>

      {!database && <PageComments pageId={detail.page.id} profileName={profileName} open={commentsOpen} onError={onError} onCountChange={onCommentCountChange} />}

      <div className="editor-body">
        {database && <DatabaseView key={database.id} databaseId={database.id} embedded onError={onError} onChanged={onDatabaseChanged} onOpenPage={onOpenPage} />}
        {(!database || renderedBlocks.length > 0) && (
          <div
            className="page-blocks" ref={blocksRef} onMouseUp={captureSelection} onKeyUp={captureSelection}
            onCopy={(event) => copySelectedBlocks(event)} onCut={(event) => copySelectedBlocks(event, true)}
            onClick={(event) => {
              const anchor = (event.target as HTMLElement).closest('a');
              const href = anchor?.getAttribute('href') ?? '';
              if (href.startsWith('/files/')) {
                event.preventDefault();
                const download = document.createElement('a');
                download.href = href.slice(1);
                download.download = href.split('/').pop() ?? 'file';
                download.click();
              } else if (href.startsWith('#page=') || href.includes('#page=')) {
                event.preventDefault();
                const pageId = new URL(href, window.location.href).hash.match(/^#page=(.+)$/)?.[1];
                if (pageId) onOpenPage(decodeURIComponent(pageId));
              } else if (href.startsWith('https://') || href.startsWith('http://')) {
                event.preventDefault();
                void api.openExternal(href);
              }
            }}
          >
            {renderedBlocks.map(({ block, depth }, index) => (
              <BlockEditor
                key={block.id} block={block} detail={detail} depth={depth} pages={pages} index={index} total={renderedBlocks.length}
                menuFor={menuFor} setMenuFor={setMenuFor} focusBlockId={focusBlockId} onFocused={onFocused}
                locked={detail.page.locked} onFocusTitle={() => titleRef.current?.focus()} profileName={profileName}
                onDirtyChange={markDirty} onSaveBlock={onSaveBlock} onRecordEdit={onRecordEdit} onInsert={onInsert}
                onMoveBlock={onMoveBlock} onDeleteBlock={onDeleteBlock} onDuplicateBlock={onDuplicateBlock}
                onCreatePage={onCreateChildPage} onCreateDatabase={onCreateDatabase} onComment={focusComments} onError={onError}
              />
            ))}
          </div>
        )}

        {/* Section 0.5: no fake `Subpages` box. Subpages are inline `page` blocks in the body. */}

        {isBlank && (
          <div className="get-started">
            <span className="get-started-label">Get started with</span>
            <div className="get-started-options">
              <button type="button" onClick={() => void startTranscribing()}><span className="start-dot" />Start writing</button>
              <button type="button" onClick={() => void onInsertBlocks([{ kind: 'whiteboard', data: { elements: [] } }])}><PenTool size={14} />Whiteboard</button>
              <button type="button" onClick={() => void onCreateDatabase()}><span>▦</span>Database</button>
              <button type="button" onClick={() => void onInsertBlocks([
                { kind: 'heading2', content: '<p>Form</p>' },
                { kind: 'paragraph', content: '<p>Add a short description for your form.</p>' },
                { kind: 'checklist', content: '<p>Question 1</p>' },
                { kind: 'checklist', content: '<p>Question 2</p>' },
              ])}><span>▤</span>Form</button>
              <div className="template-wrap">
                <button type="button" onClick={() => setTemplateMenu((open) => !open)} aria-expanded={templateMenu}><span>▧</span>Templates<ChevronDown size={12} /></button>
                {templateMenu && (
                  <div className="template-menu">
                    {TEMPLATES.map((template) => (
                      <button type="button" key={template.name} onClick={() => { setTemplateMenu(false); void onInsertBlocks(template.blocks); }}>
                        <strong>{template.name}</strong><span>{template.description}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        <span className="editor-save-indicator">{saving ? 'Saving…' : 'Saved locally'}</span>
      </div>

      {selectionTools && (
        <div className="format-toolbar" data-selected-count={selectionTools.blockIds.length} style={{ left: selectionTools.left, top: selectionTools.top }} role="toolbar" aria-label="Text formatting">
          <div className="format-toolbar-panel">
            <button type="button" className="format-block-type" aria-haspopup="menu" aria-expanded={formatTypeOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setFormatTypeOpen((open) => !open)}>
              <Type size={16} /><span>{selectionTypeLabel}</span><ChevronDown size={13} />
            </button>
            {formatTypeOpen && (
              <div className="format-type-menu" role="menu" aria-label="Block type">
                {(['paragraph', 'heading1', 'heading2', 'heading3', 'heading4', 'bulleted', 'numbered', 'checklist', 'quote', 'code'] as BlockKind[]).map((kind) => (
                  <button key={kind} type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => void changeSelectedKind(kind)}>
                    <span>{BLOCK_ICONS[kind]}</span>{BLOCK_LABELS[kind]}
                  </button>
                ))}
              </div>
            )}
            <div className="format-separator" />
            <div className="format-row">
              <button type="button" title="Bold" aria-label="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => format('bold')}><Bold size={15} /></button>
              <button type="button" title="Italic" aria-label="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => format('italic')}><Italic size={15} /></button>
              <button type="button" title="Underline" aria-label="Underline" onMouseDown={(event) => event.preventDefault()} onClick={() => format('underline')}><Underline size={15} /></button>
              <button type="button" title="Strikethrough" aria-label="Strikethrough" onMouseDown={(event) => event.preventDefault()} onClick={() => format('strikeThrough')}><Strikethrough size={15} /></button>
              <button type="button" title="Clear format" aria-label="Clear format" onMouseDown={(event) => event.preventDefault()} onClick={() => format('removeFormat')}><X size={15} /></button>
            </div>
            <div className="format-separator" />
            <div className="format-row">
              <button type="button" title="Highlight" aria-label="Highlight" onMouseDown={(event) => event.preventDefault()} onClick={() => format('highlight')}><Highlighter size={15} /></button>
              <button type="button" title="Add link" aria-label="Add link" onMouseDown={(event) => event.preventDefault()} onClick={() => format('createLink')}><Link size={15} /></button>
              <button type="button" title="Inline code" aria-label="Inline code" onMouseDown={(event) => event.preventDefault()} onClick={() => format('inlineCode')}><Code2 size={15} /></button>
              <button type="button" title="Duplicate selection" aria-label="Duplicate selection" onMouseDown={(event) => event.preventDefault()} onClick={() => void runBulkAction(onDuplicateBlock)}><Copy size={15} /></button>
              <button type="button" title="Delete selection" aria-label="Delete selection" onMouseDown={(event) => event.preventDefault()} onClick={() => void runBulkAction(onDeleteBlock)}><Trash2 size={15} /></button>
            </div>
            <div className="format-separator" />
            <button type="button" className="format-comment" onMouseDown={(event) => event.preventDefault()} onClick={() => { setSelectionTools(null); focusComments(); }}><MessageSquare size={15} />Comment</button>
          </div>
        </div>
      )}
    </article>
  );
}

