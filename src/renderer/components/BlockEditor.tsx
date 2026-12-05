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
import { settingsSnapshot } from '../settings-snapshot';
import { IconPicker } from './IconPicker';
import { AssetImage, uploadAsset, useAssetUrl } from '../assets';
import { DatabaseView } from './DatabaseView';
import { AudioBlock, BookmarkBlock, EquationBlock, EmbedBlock, FileBlock, ImageBlock, TableBlock, TocBlock, VideoBlock } from './BlockExtras';
import { inlineMathHtml } from '../../shared/math.js';
import { BLOCK_CLIPBOARD_MIME, htmlToBlockInputs, parseBlockClipboard, plainTextToBlockInputs, serializeBlockClipboard } from '../clipboard';
import { PageComments } from './PageComments';
import { editedLabel } from '../edited-label';
import { WhiteboardView } from './WhiteboardView';

import { applyInlineMarkdown, createKeyDownHandler, createPasteHandler, setBlockSelectionActive, snapshotSelectionForToggle, toggleMouseSelectionBlock, InteractionContext } from './block-editor-interactions.js';
import { BLOCK_LABELS, BLOCK_ICONS, BLOCK_GROUPS, BLOCK_SHORTCUTS, SlashItem, slashItems, BLOCK_COLORS, CODE_LANGUAGES, COVER_OPTIONS, COVER_GRADIENTS, COVER_SOLIDS, TEMPLATES, PendingSave, ColumnSpec, columnSpecs, EditorProps, plainText, escapeHtml, htmlFragment, insertHtmlAtRange, convertInlineMathAtCaret, wrapSelectionInMath, mentionTriggerAtCaret, textBoundary, EmojiMenu, BlockHandleIcon, BlockPlusIcon, BlockMenu, MentionMenu, Backlinks, BreadcrumbBlock, InlinePageBlock, databaseDescription } from './editor-shared.js';
import { NotionSelect } from './NotionSelect';

let draggedBlockId: string | null = null;
export function BlockEditor({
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
      // The direct IndexedDB flush bypasses App.saveBlock, so tell the shell to
      // refresh its PageDetail; otherwise an emptied page keeps its stale blocks
      // and the get-started bar never returns.
      document.dispatchEvent(new Event('al-dafter:blocks-flushed'));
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
      document.dispatchEvent(new Event('al-dafter:blocks-flushed'));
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
      setMentionQuery(trigger.kind === ':' ? `:${trigger.query}` : trigger.query);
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

  // A→Z Letter K — help/keyboard-shortcuts: ctrl+alt+T expands or closes all toggles.
  useEffect(() => {
    if (!block.kind.startsWith('toggle')) return;
    const onToggleAll = (event: Event): void => {
      const collapse = Boolean((event as CustomEvent<{ collapse?: boolean }>).detail?.collapse);
      if (Boolean(block.data.collapsed) !== collapse) void saveData({ ...block.data, collapsed: collapse });
    };
    document.addEventListener('al-dafter:toggle-all', onToggleAll);
    return () => document.removeEventListener('al-dafter:toggle-all', onToggleAll);
  }, [block.kind, block.data, saveData]);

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

  const chooseEmoji = (glyph: string): void => {
    const editor = editorRef.current;
    const trigger = editor ? mentionTriggerAtCaret(editor) : null;
    if (!editor || !trigger || trigger.kind !== ':') return;
    insertHtmlAtRange(trigger.range, glyph);
    setMentionQuery(null);
    setMentionPosition(undefined);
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
    if (mentionQuery !== null && !mentionQuery.startsWith(':')) { chooseMention(page); return; }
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

  const interactionCtx: InteractionContext = {
    block, pages, editorRef, menuFor, setMenuFor, onFocusTitle, onInsert, onDeleteBlock, onError,
    columnListId, columnId, scheduleSave, save, savePatch, saveData, moveBy, chooseKind, chooseDatabase,
    choosePage, chooseMention, chooseCreatedPage, uploadAsset, slashQuery, slashIndex, setSlashQuery,
    setSlashIndex, setSlashPosition, mentionQuery, mentionIndex, setMentionQuery, setMentionIndex, chooseEmoji,
    setMentionPosition, insertClipboardBlocks, onDuplicateBlock,
  };
  const onPaste = createPasteHandler(interactionCtx);
  const onKeyDown = createKeyDownHandler(interactionCtx);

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
      {settingsSnapshot().developerMode && (
        <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setMenuFor(null); void navigator.clipboard.writeText(block.id).catch(() => undefined); }}><Copy size={15} />Copy block ID</button>
      )}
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
      onInput={(event) => { applyInlineMarkdown(event.currentTarget); scheduleSave(); }} onBlur={() => void save()} onKeyDown={onKeyDown} onPaste={onPaste}
    />
  );

  return (
    <div
      ref={blockRef}
      className={`page-block block-${block.kind} block-color-${String(block.data.color ?? 'default')} ${block.kind === 'quote' && block.data.size === 'large' ? 'quote-large' : ''} ${block.kind === 'checklist' && block.checked ? 'is-checked' : ''} ${dropIndicator ? `is-drop-${dropIndicator}` : ''}`}
      data-block-id={block.id}
      style={{ paddingInlineStart: depth * 24 }}
      draggable={false}
      tabIndex={(block.kind === 'image' || block.kind === 'embed') ? 0 : undefined}
      onKeyDown={(event) => {
        // help TEXT: space opens a selected image full-screen; ctrl+enter
        // makes images/embeds full-screen. Media blocks have no contenteditable,
        // so the wrapper itself is the focus target.
        if (block.kind !== 'image' && block.kind !== 'embed') return;
        if (event.target !== event.currentTarget) return;
        const mod = event.ctrlKey || event.metaKey;
        if (event.key === ' ' || (mod && event.key === 'Enter')) {
          event.preventDefault();
          document.dispatchEvent(new CustomEvent('al-dafter:fullscreen-block', { detail: { url: String(block.data.url ?? ''), kind: block.kind } }));
        }
      }}
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (target.closest('button, input, textarea, select, a, .block-menu, .block-tools')) return;
        // Media wrappers are focus targets; the article's pointerdown
        // preventDefault suppresses the browser's native focus-on-click.
        if (block.kind === 'image' || block.kind === 'embed') {
          blockRef.current?.focus();
          if (!event.shiftKey) return;
        } else if (!event.shiftKey) return;
        // help TEXT: shift+click selects a block range; alt/shift+click (win)
        // or cmd/shift+click (mac) toggles a single block in/out of the selection.
        const editorEl = blockRef.current?.querySelector<HTMLElement>('.block-editor[contenteditable="true"]');
        if (!editorEl) return;
        event.preventDefault();
        const selection = window.getSelection();
        if (!selection) return;
        const toggleMode = (event.altKey || event.metaKey);
        if (toggleMode) {
          toggleMouseSelectionBlock(block.id);
        } else {
          const anchorNode = selection.anchorNode;
          const anchorEditor = (anchorNode && anchorNode !== document.body
            ? (anchorNode instanceof Element ? anchorNode : anchorNode.parentElement)?.closest<HTMLElement>('.block-editor[contenteditable="true"]')
            : null) ?? editorEl;
          const range = document.createRange();
          const anchorFirst = Boolean(anchorEditor.compareDocumentPosition(editorEl) & Node.DOCUMENT_POSITION_FOLLOWING);
          if (anchorFirst) { range.setStart(anchorEditor, 0); range.setEnd(editorEl, editorEl.childNodes.length); }
          else { range.setStart(editorEl, 0); range.setEnd(anchorEditor, anchorEditor.childNodes.length); }
          selection.removeAllRanges();
          selection.addRange(range);
        }
        setBlockSelectionActive(true);
      }}
      onPointerDownCapture={() => {
        // Preserve the pre-native range for the alt/shift toggle: a native
        // pointerdown rewrites the selection before the click handler runs.
        snapshotSelectionForToggle();
      }}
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
            <NotionSelect aria-label="Code language" value={String(block.data.language ?? 'Plain text')} onChange={(event) => saveData({ ...block.data, language: event.target.value })}>
              {CODE_LANGUAGES.map((language) => <option key={language} value={language}>{language}</option>)}
            </NotionSelect>
            <button type="button" aria-label="Copy code" title="Copy code" onClick={() => { void navigator.clipboard.writeText(editorRef.current?.innerText ?? '').then(() => { setCodeCopied(true); window.setTimeout(() => setCodeCopied(false), 1500); }).catch(() => onError('Could not copy the code.')); }}>{codeCopied ? <Check size={14} /> : <Copy size={14} />}</button>
            <button type="button" aria-label="Wrap code" title="Wrap code" aria-pressed={Boolean(block.data.wrap)} onClick={() => saveData({ ...block.data, wrap: !block.data.wrap })}><WrapText size={14} /></button>
          </div>
          <div className="code-block-content">{editor}</div>
        </div>
      ) : specialContent ?? editor}
      {(() => {
        const reactions = Array.isArray(block.data.reactions)
          ? (block.data.reactions as Array<{ emoji: string; quote?: string; users: string[] }>)
          : [];
        if (reactions.length === 0) return null;
        return (
          <span className="inline-reactions" contentEditable={false}>
            {reactions.map((reaction) => (
              <button
                key={reaction.emoji} type="button" className="reaction-chip" title={reaction.quote ?? ''} aria-label={`Inline reaction ${reaction.emoji}`}
                onClick={() => {
                  const users = reaction.users.includes(profileName) ? reaction.users.filter((name) => name !== profileName) : [...reaction.users, profileName];
                  const next = users.length > 0
                    ? reactions.map((item) => item.emoji === reaction.emoji ? { ...item, users } : item)
                    : reactions.filter((item) => item.emoji !== reaction.emoji);
                  void saveData({ ...block.data, reactions: next });
                }}
              >
                <span>{reaction.emoji}</span>{reaction.users.length > 1 && <span className="reaction-count">{reaction.users.length}</span>}
              </button>
            ))}
          </span>
        );
      })()}

      {mentionQuery !== null && (mentionQuery.startsWith(':') ? (
        <EmojiMenu query={mentionQuery.slice(1)} selectedIndex={mentionIndex} onSelect={chooseEmoji} style={mentionPosition} />
      ) : (
        <MentionMenu pages={pages} query={mentionQuery} selectedIndex={mentionIndex} onSelect={chooseMention} onCreatePage={chooseCreatedPage} style={mentionPosition} />
      ))}
      {menuFor === block.id && (
        <BlockMenu
          block={block} query={slashQuery ?? ''} selectedIndex={slashIndex} onKind={chooseKind} pages={pages} onPage={choosePage}
          onCreatePage={chooseCreatedPage} onCreateDatabase={chooseDatabase}
          onAction={(action) => {
            setMenuFor(null);
            setSlashQuery(null);
            setSlashPosition(undefined);
            if (action === 'delete') void onDeleteBlock(block.id);
            else void onDuplicateBlock(block.id);
          }}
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
