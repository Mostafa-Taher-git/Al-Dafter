import { useEffect, useMemo, useRef, useState } from 'react';
import { AlignLeft, CheckSquare, Code2, EyeOff, List, ListOrdered, Plus, Redo2, Search, Undo2 } from 'lucide-react';
import type { DatabaseViewType, PageRecord } from '../../../shared/types.js';
import type { AlDafterEditor } from '../editor/schema.js';
import { WorkspacePopover } from '../RadixUI';
import { MobileBlockActionsSheet } from './MobileBlockActionsSheet.js';

interface MobileInsertItem {
  label: string;
  group: 'Basic' | 'Media & embeds' | 'Advanced' | 'Inline' | 'Database';
  aliases?: string[];
  /** 'convert' replaces only an empty paragraph; 'insert' always inserts below safely. */
  mode?: 'convert' | 'insert';
  block?: Record<string, unknown>;
  inline?: Record<string, unknown>;
  action?: 'page' | 'synced' | `db:${DatabaseViewType}`;
}

function emptySimpleTable(rows = 3, columns = 3): Record<string, unknown> {
  return {
    type: 'table',
    content: {
      type: 'tableContent',
      rows: Array.from({ length: rows }, () => ({
        cells: Array.from({ length: columns }, () => ({
          type: 'tableCell',
          content: [],
          props: { textColor: 'default', backgroundColor: 'default', textAlignment: 'left' },
        })),
      })),
    },
  };
}

function columnBlock(count: number): Record<string, unknown> {
  return {
    type: 'columnList',
    props: { columns: String(count) },
    children: Array.from({ length: count }, () => ({ type: 'paragraph' })),
  };
}

function buildInsertItems(): MobileInsertItem[] {
  const today = new Date().toISOString().slice(0, 10);
  return [
    // Basic
    { label: 'Text', group: 'Basic', aliases: ['paragraph', 'plain'], mode: 'convert', block: { type: 'paragraph' } },
    { label: 'Heading 1', group: 'Basic', aliases: ['h1', 'title'], mode: 'convert', block: { type: 'heading', props: { level: 1 } } },
    { label: 'Heading 2', group: 'Basic', aliases: ['h2'], mode: 'convert', block: { type: 'heading', props: { level: 2 } } },
    { label: 'Heading 3', group: 'Basic', aliases: ['h3'], mode: 'convert', block: { type: 'heading', props: { level: 3 } } },
    { label: 'Heading 4', group: 'Basic', aliases: ['h4'], mode: 'convert', block: { type: 'heading', props: { level: 4 } } },
    { label: 'To-do', group: 'Basic', aliases: ['checkbox', 'task'], mode: 'convert', block: { type: 'checkListItem' } },
    { label: 'Bulleted list', group: 'Basic', aliases: ['bullet'], mode: 'convert', block: { type: 'bulletListItem' } },
    { label: 'Numbered list', group: 'Basic', aliases: ['ordered'], mode: 'convert', block: { type: 'numberedListItem' } },
    { label: 'Toggle', group: 'Basic', aliases: ['collapse', 'details'], mode: 'convert', block: { type: 'toggle' } },
    { label: 'Callout', group: 'Basic', aliases: ['note', 'info'], mode: 'insert', block: { type: 'callout', props: { icon: '💡', color: 'yellow' } } },
    { label: 'Quote', group: 'Basic', aliases: ['blockquote'], mode: 'convert', block: { type: 'quote' } },
    { label: 'Simple Table', group: 'Basic', aliases: ['table', 'grid'], mode: 'insert', block: emptySimpleTable() },
    { label: 'EX Table', group: 'Basic', aliases: ['ex table', 'text table', 'excel', 'sheet', 'table'], mode: 'insert', block: { type: 'textTable' } },
    { label: 'Divider', group: 'Basic', aliases: ['line', 'hr'], mode: 'insert', block: { type: 'divider' } },
    { label: 'Page', group: 'Basic', aliases: ['subpage', 'child'], action: 'page' },
    // Media & embeds
    { label: 'Code', group: 'Media & embeds', aliases: ['snippet', 'codeblock'], mode: 'convert', block: { type: 'codeBlock' } },
    { label: 'Image', group: 'Media & embeds', aliases: ['photo', 'picture'], mode: 'insert', block: { type: 'image', props: { url: '' } } },
    { label: 'Video', group: 'Media & embeds', aliases: ['movie', 'youtube'], mode: 'insert', block: { type: 'video', props: { url: '' } } },
    { label: 'Audio', group: 'Media & embeds', aliases: ['sound', 'music'], mode: 'insert', block: { type: 'audio', props: { url: '' } } },
    { label: 'File', group: 'Media & embeds', aliases: ['attachment', 'pdf'], mode: 'insert', block: { type: 'file', props: { url: '' } } },
    { label: 'Bookmark', group: 'Media & embeds', aliases: ['link', 'web'], mode: 'insert', block: { type: 'bookmark' } },
    { label: 'Embed', group: 'Media & embeds', aliases: ['iframe', 'youtube', 'figma'], mode: 'insert', block: { type: 'embed' } },
    { label: 'HTML', group: 'Media & embeds', aliases: ['snippet', 'sandbox'], mode: 'insert', block: { type: 'htmlEmbed' } },
    // Advanced
    { label: 'Equation', group: 'Advanced', aliases: ['math', 'latex', 'katex'], mode: 'insert', block: { type: 'equation' } },
    { label: 'Whiteboard', group: 'Advanced', aliases: ['canvas', 'draw'], mode: 'insert', block: { type: 'whiteboard', props: { data: '{"elements":[]}' } } },
    { label: 'Mermaid', group: 'Advanced', aliases: ['diagram', 'flowchart'], mode: 'insert', block: { type: 'mermaid' } },
    { label: 'Tabs', group: 'Advanced', aliases: ['tabbed'], mode: 'insert', block: { type: 'tabs' } },
    { label: '2 Columns', group: 'Advanced', aliases: ['columns', 'layout'], mode: 'insert', block: columnBlock(2) },
    { label: '3 Columns', group: 'Advanced', aliases: ['columns', 'layout'], mode: 'insert', block: columnBlock(3) },
    { label: 'TOC', group: 'Advanced', aliases: ['table of contents', 'outline'], mode: 'insert', block: { type: 'toc' } },
    { label: 'Breadcrumb', group: 'Advanced', aliases: ['path'], mode: 'insert', block: { type: 'breadcrumb' } },
    { label: 'Synced block', group: 'Advanced', aliases: ['mirror', 'reuse'], action: 'synced' },
    // Inline
    { label: 'Date chip', group: 'Inline', aliases: ['date', 'reminder'], inline: { type: 'dateReminder', props: { date: today, label: '', reminder: '' } } },
    { label: 'Inline math', group: 'Inline', aliases: ['equation', 'latex'], inline: { type: 'inlineEquation', props: { expression: 'x^2' } } },
    // Database
    { label: 'Table DB', group: 'Database', aliases: ['database', 'table view'], action: 'db:table' },
    { label: 'Board DB', group: 'Database', aliases: ['kanban', 'board view'], action: 'db:board' },
    { label: 'Gallery DB', group: 'Database', aliases: ['cards', 'gallery view'], action: 'db:gallery' },
    { label: 'List DB', group: 'Database', aliases: ['list view'], action: 'db:list' },
  ];
}

const INSERT_GROUPS: MobileInsertItem['group'][] = ['Basic', 'Media & embeds', 'Advanced', 'Inline', 'Database'];

function blockHasText(content: unknown): boolean {
  if (typeof content === 'string') return content.trim().length > 0;
  if (!Array.isArray(content)) return false;
  return content.some((part) => {
    if (!part || typeof part !== 'object') return false;
    const item = part as { type?: string; text?: string };
    if (item.type === 'text') return Boolean(item.text?.trim());
    return Boolean(item.type);
  });
}

/**
 * Above-keyboard mobile editing toolbar. Every control prevents mousedown
 * default so tapping never blurs the editor or dismisses the keyboard.
 */
export function MobileEditorToolbar({
  editor, profileName, onComment, onCreatePage, onCreateDatabase,
}: {
  editor: AlDafterEditor;
  profileName: string;
  onComment: () => void;
  onCreatePage?: () => Promise<PageRecord | null>;
  onCreateDatabase?: (type?: DatabaseViewType) => Promise<void>;
}): React.ReactElement | null {
  const [focused, setFocused] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [insertQuery, setInsertQuery] = useState('');
  const closingFromInsertRef = useRef(false);
  const allItems = useMemo(() => buildInsertItems(), []);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target as HTMLElement | null;
      setFocused(Boolean(target?.closest('.blocknote-workspace') && !target?.closest('.text-table-block, .database-view, .image-block-root')));
    };
    const onFocusOut = (event: FocusEvent): void => {
      const next = event.relatedTarget as HTMLElement | null;
      if (!next || !next.closest('.blocknote-workspace')) setFocused(false);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('is-mobile-editor-focused', focused);
    return () => { document.documentElement.classList.remove('is-mobile-editor-focused'); };
  }, [focused]);

  const safeCurrent = (): ReturnType<typeof editor.getTextCursorPosition>['block'] | null => {
    try {
      return editor.getTextCursorPosition().block;
    } catch {
      return editor.document[editor.document.length - 1] ?? null;
    }
  };
  const keepFocus = (event: React.MouseEvent | React.PointerEvent): void => event.preventDefault();
  const toggleType = (type: string): void => {
    const block = safeCurrent();
    if (!block) return;
    try { editor.updateBlock(block.id, { type: block.type === type ? 'paragraph' : type } as never); } catch { /* unsupported */ }
  };
  const cycleHeading = (): void => {
    const block = safeCurrent();
    if (!block) return;
    try {
      if (block.type !== 'heading') { editor.updateBlock(block.id, { type: 'heading', props: { level: 1 } } as never); return; }
      const level = Number(block.props.level ?? 1);
      if (level >= 3) editor.updateBlock(block.id, { type: 'paragraph' } as never);
      else editor.updateBlock(block.id, { type: 'heading', props: { level: level + 1 } } as never);
    } catch { /* unsupported */ }
  };
  const toggleStyle = (style: 'bold' | 'italic' | 'underline' | 'code'): void => {
    try { editor.toggleStyles({ [style]: true } as never); } catch { /* no selection */ }
  };
  const cycleAlignment = (): void => {
    const block = safeCurrent();
    if (!block) return;
    const order = ['left', 'center', 'right'] as const;
    const current = String((block.props as Record<string, unknown>)?.textAlignment ?? 'left');
    const next = order[(order.indexOf(current as (typeof order)[number]) + 1) % order.length] ?? 'left';
    try {
      editor.updateBlock(block.id, { props: { textAlignment: next } } as never);
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
    } catch { /* block does not support textAlignment */ }
  };
  const history = (direction: 'undo' | 'redo'): void => {
    const publicApi = editor as unknown as Partial<Record<'undo' | 'redo', () => boolean>>;
    if (typeof publicApi[direction] === 'function') {
      try { publicApi[direction]?.(); return; } catch { /* fall back to TipTap command */ }
    }
    const command = (editor as unknown as { _tiptapEditor?: { commands?: Record<string, (() => boolean) | undefined> } })._tiptapEditor?.commands;
    command?.[direction]?.();
  };

  const applyItem = (item: MobileInsertItem): void => {
    // Always dismiss the bottom sheet first so a block render or focus change
    // can never leave the sheet stuck open over the editor.
    closingFromInsertRef.current = true;
    setInsertOpen(false);
    setInsertQuery('');

    const target = safeCurrent();
    if (item.action?.startsWith('db:')) {
      const viewType = item.action.slice(3) as DatabaseViewType;
      void onCreateDatabase?.(viewType);
      return;
    }
    if (item.action === 'page') {
      void onCreatePage?.().then((page) => {
        if (!page) return;
        const anchor = safeCurrent();
        if (anchor) editor.insertBlocks([{ type: 'inlinePage', props: { pageId: page.id } }] as never, anchor.id, 'after');
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      });
      return;
    }
    if (item.inline) {
      try {
        editor.insertInlineContent([item.inline] as never);
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      } catch {
        if (target) editor.insertBlocks([{ type: 'paragraph', content: [item.inline] }] as never, target.id, 'after');
      }
      return;
    }
    if (!target) return;

    if (item.action === 'synced') {
      try {
        const [inserted] = editor.insertBlocks([{ type: 'syncedBlock', props: { syncOriginal: true } }] as never, target.id, 'after');
        if (inserted) editor.updateBlock(inserted.id, { props: { syncSourceId: inserted.id } } as never);
        document.dispatchEvent(new Event('al-dafter:flush-blocks'));
      } catch { /* ignore */ }
      return;
    }

    if (!item.block) return;
    const isEmptyParagraph = target.type === 'paragraph' && !blockHasText(target.content);
    const shouldConvertInPlace = item.mode === 'convert' && isEmptyParagraph;
    try {
      if (shouldConvertInPlace) {
        editor.updateBlock(target.id, item.block as never);
      } else {
        // Insert structural blocks and inserts from non-empty/code blocks
        // cleanly below the current block so prior content is never wiped or
        // corrupted by an in-place node-type swap.
        editor.insertBlocks([item.block] as never, target.id, 'after');
      }
      document.dispatchEvent(new Event('al-dafter:flush-blocks'));
    } catch {
      try {
        const tail = editor.document[editor.document.length - 1];
        if (tail) editor.insertBlocks([item.block] as never, tail.id, 'after');
      } catch { /* ignore */ }
    }
  };

  const filteredItems = useMemo(() => {
    const needle = insertQuery.trim().toLowerCase();
    if (!needle) return allItems;
    return allItems.filter((item) =>
      item.label.toLowerCase().includes(needle)
      || item.group.toLowerCase().includes(needle)
      || (item.aliases ?? []).some((alias) => alias.toLowerCase().includes(needle)),
    );
  }, [allItems, insertQuery]);

  return (
    <div className={`mobile-editor-toolbar${focused ? '' : ' is-idle'}`} role="toolbar" aria-label="Mobile editor actions" data-testid="mobile-editor-toolbar">
      <div className="mobile-editor-tools-scroll">
        <WorkspacePopover
          open={insertOpen}
          onOpenChange={(next) => { setInsertOpen(next); if (!next) setInsertQuery(''); }}
          className="mobile-insert-menu"
          role="menu"
          ariaLabel="Insert block"
          mobileSheet
          onCloseAutoFocus={(event) => {
            if (closingFromInsertRef.current) {
              closingFromInsertRef.current = false;
              event.preventDefault();
            }
          }}
          trigger={<button type="button" className="mobile-editor-tool" aria-label="Insert block" onMouseDown={keepFocus} onPointerDown={keepFocus}><Plus size={17} /></button>}
        >
          <div className="mobile-sheet-title">Insert block<span className="mobile-sheet-grip" aria-hidden="true" /></div>
          <div className="mobile-insert-search">
            <Search size={14} aria-hidden="true" />
            <input
              value={insertQuery}
              onChange={(event) => setInsertQuery(event.target.value)}
              placeholder="Filter blocks…"
              aria-label="Filter insert blocks"
            />
          </div>
          <div className="mobile-insert-scroll">
            {INSERT_GROUPS.map((group) => {
              const items = filteredItems.filter((item) => item.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="mobile-insert-group">
                  <div className="mobile-insert-group-label">{group}</div>
                  <div className="mobile-insert-grid">
                    {items.map((item) => (
                      <button type="button" key={`${group}-${item.label}`} onMouseDown={keepFocus} onClick={() => applyItem(item)}>
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {filteredItems.length === 0 && <div className="mobile-sheet-empty">No matching blocks.</div>}
          </div>
        </WorkspacePopover>
        <button type="button" className="mobile-editor-tool is-letter" aria-label="Cycle heading" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={cycleHeading}>H</button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle to-do" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('checkListItem')}><CheckSquare size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle bulleted list" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('bulletListItem')}><List size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Toggle numbered list" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleType('numberedListItem')}><ListOrdered size={16} /></button>
        <button type="button" className="mobile-editor-tool is-letter" aria-label="Bold" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('bold')}>B</button>
        <button type="button" className="mobile-editor-tool is-letter is-italic" aria-label="Italic" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('italic')}>I</button>
        <button type="button" className="mobile-editor-tool is-letter is-underline" aria-label="Underline" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('underline')}>U</button>
        <button type="button" className="mobile-editor-tool" aria-label="Inline code" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => toggleStyle('code')}><Code2 size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Cycle text alignment" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={cycleAlignment}><AlignLeft size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Undo" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => history('undo')}><Undo2 size={16} /></button>
        <button type="button" className="mobile-editor-tool" aria-label="Redo" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => history('redo')}><Redo2 size={16} /></button>
      </div>
      <div className="mobile-editor-tools-pinned">
        <MobileBlockActionsSheet editor={editor} profileName={profileName} onComment={onComment} />
        <button type="button" className="mobile-editor-tool mobile-hide-keyboard" aria-label="Hide keyboard" onMouseDown={keepFocus} onPointerDown={keepFocus} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}><EyeOff size={16} /></button>
      </div>
    </div>
  );
}
