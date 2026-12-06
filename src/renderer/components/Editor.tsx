import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown, ArrowUp, Bold, Bookmark, Check, CheckSquare2, ChevronDown, ChevronLeft, ChevronRight,
  Code2, Copy, Download, FileText, Globe2, Heading1, Heading2, Heading3, Heading4,
  Highlighter, Image, Italic, Link, List, ListChecks, ListOrdered, ListTree,
  Home,
  MessageSquare, Minus, MoreHorizontal, PenTool, Play, Plus, Quote, Search,
  Sigma, Strikethrough, Table2, Trash2, Type, Underline, Upload, Video, Volume2, WrapText, X, Columns3,
} from 'lucide-react';
import { api } from '../api';
import type {
  BlockKind, BlockMoveOptions, BlockRecord, BacklinkRecord, DatabaseRecord, DatabaseViewType, NewBlockInput, PageDetail, PageRecord, WhiteboardData,
} from '../../shared/types.js';
import { defaultPageLayout, normalizePageLayout } from '../../shared/types.js';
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

import { BLOCK_LABELS, BLOCK_ICONS, BLOCK_GROUPS, BLOCK_SHORTCUTS, SlashItem, slashItems, BLOCK_COLORS, CODE_LANGUAGES, COVER_OPTIONS, COVER_GRADIENTS, COVER_SOLIDS, COVER_UNSPLASH, COVER_JAMES_WEBB, COVER_NASA, TEMPLATES, PendingSave, ColumnSpec, columnSpecs, EditorProps, plainText, escapeHtml, htmlFragment, insertHtmlAtRange, convertInlineMathAtCaret, wrapSelectionInMath, mentionTriggerAtCaret, textBoundary, BlockHandleIcon, BlockPlusIcon, BlockMenu, MentionMenu, Backlinks, BreadcrumbBlock, InlinePageBlock, databaseDescription } from './editor-shared.js';
import { TEXT_BACKGROUNDS, TEXT_COLORS, currentThemeHex, setLastAppliedColor, type AppliedColor } from './text-colors.js';
import { ReactionPicker } from './Reactions';
import { BlockEditor } from './BlockEditor.js';
import { FindInPageBar } from './FindInPage.js';
function LayoutGridIcon(): React.ReactElement {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="5" height="14" rx="1" />
      <rect x="8" y="1" width="7" height="6" rx="1" />
      <rect x="8" y="9" width="7" height="6" rx="1" />
    </svg>
  );
}

export function Editor({
  detail, pages, profileName, database, saving, focusTitle, focusBlockId, onFocused, onDirtyChange,
  onTitleSave, onCoverSave, onInsert, onInsertBlocks, onCreateChildPage, onCreateDatabase,
  onSaveBlock, onRecordEdit, onMoveBlock, onDeleteBlock, onDuplicateBlock, commentsRequest, onCommentCountChange, onOpenPage, onOpenPeek, onError, onDatabaseChanged,
  onCustomizeLayout, onImport,
}: EditorProps): React.ReactElement {
  const layout = detail.page.layout ?? defaultPageLayout();
  const databaseLayout = database ? normalizePageLayout((database.viewConfig as Record<string, unknown>).layout) : layout;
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
  const [coverTab, setCoverTab] = useState<'gallery' | 'upload' | 'link' | 'unsplash'>('gallery');
  const [coverLink, setCoverLink] = useState('');
  const [repositioning, setRepositioning] = useState(false);
  const [templateMenu, setTemplateMenu] = useState(false);
  const [getStartedMenu, setGetStartedMenu] = useState(false);
  const [coverPosition, setCoverPosition] = useState(detail.page.coverPosition ?? 'center 50%');
  const coverAssetUrl = useAssetUrl(detail.page.cover);
  const [selectionTools, setSelectionTools] = useState<{ left: number; top: number; element: HTMLElement; blockIds: string[]; range: Range } | null>(null);
  const [formatTypeOpen, setFormatTypeOpen] = useState(false);
  // A→Z Letter K — help/keyboard-shortcuts: ctrl+K over a selection adds a link.
  const [linkDialog, setLinkDialog] = useState<{ url: string } | null>(null);
  // help TEXT: ctrl+enter / space show an image or embed full-screen.
  const [fullscreenBlock, setFullscreenBlock] = useState<{ url: string; kind: string } | null>(null);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [reactionPanelOpen, setReactionPanelOpen] = useState(false);
  const [reactionContext, setReactionContext] = useState<{ blockIds: string[]; quote: string } | null>(null);
  const [recentColors, setRecentColors] = useState<AppliedColor[]>([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<'properties' | 'discussions'>('properties');
  const [pendingCommentAnchor, setPendingCommentAnchor] = useState<{ blockId: string; text: string } | null>(null);
  const [hasLocalContent, setHasLocalContent] = useState(false);
  // Live DOM text keeps the blank state responsive even when the shell's
  // PageDetail is briefly stale after a direct IndexedDB block flush.
  const [localText, setLocalText] = useState<string | null>(null);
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
    setPendingCommentAnchor(null);
  }, [detail.page.id]);
  useEffect(() => {
    const container = blocksRef.current;
    if (!container) return;
    const update = (): void => setLocalText((container.innerText ?? '').replace(/\u200B/g, '').trim());
    update();
    const observer = new MutationObserver(update);
    observer.observe(container, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [detail.page.id, database?.id]);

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
      // Clear the DOM range too, or the next keyup re-captures it.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) selection.removeAllRanges();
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
    const estimatedWidth = 540;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - estimatedWidth / 2), Math.max(8, window.innerWidth - estimatedWidth - 8));
    const top = rect.top > 56 ? Math.max(8, rect.top - 44) : Math.min(Math.max(8, rect.bottom + 8), window.innerHeight - 52);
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

  // A→Z inline reactions (help/comments-mentions-and-reminders#reactions):
  // highlight text → 🙂 in the selection menu → toggle emoji on the blocks.
  const applyReaction = (emoji: string): void => {
    if (!reactionContext) return;
    const { quote, blockIds } = reactionContext;
    setReactionPanelOpen(false);
    setReactionContext(null);
    void (async () => {
      for (const blockId of blockIds) {
        try {
          const latest = await api.blocks.get(blockId);
          const current = Array.isArray(latest.data.reactions)
            ? (latest.data.reactions as Array<{ emoji: string; quote?: string; users: string[] }>)
            : [];
          const found = current.find((item) => item.emoji === emoji);
          let next: typeof current;
          if (found) {
            const users = found.users.includes(profileName) ? found.users.filter((name) => name !== profileName) : [...found.users, profileName];
            next = users.length > 0
              ? current.map((item) => item.emoji === emoji ? { ...item, users } : item)
              : current.filter((item) => item.emoji !== emoji);
          } else {
            next = [...current, { emoji, quote, users: [profileName] }];
          }
          await onSaveBlock(blockId, latest.content, latest.kind, latest.checked, latest.revision, { ...latest.data, reactions: next });
        } catch (error) {
          onError(error instanceof Error ? error.message : String(error));
        }
      }
    })();
  };

  const fullscreenUrl = useAssetUrl(fullscreenBlock ? fullscreenBlock.url : null);
  useEffect(() => {
    const onRequestLink = (): void => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;
      if (!selectionTools) {
        // The toolbar can be hidden by a scroll; recapture so format() has a range.
        document.querySelector('.page-blocks')?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }
      setLinkDialog({ url: 'https://' });
    };
    const onFullscreen = (event: Event): void => {
      const detail = (event as CustomEvent<{ url?: string; kind?: string }>).detail;
      if (detail?.url) setFullscreenBlock({ url: detail.url, kind: detail.kind ?? 'image' });
    };
    document.addEventListener('al-dafter:request-link', onRequestLink);
    document.addEventListener('al-dafter:fullscreen-block', onFullscreen);
    return () => {
      document.removeEventListener('al-dafter:request-link', onRequestLink);
      document.removeEventListener('al-dafter:fullscreen-block', onFullscreen);
    };
  }, [selectionTools]);
  useEffect(() => {
    if (!fullscreenBlock) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      setFullscreenBlock(null);
    };
    const onPointerDown = (event: PointerEvent): void => {
      if ((event.target as HTMLElement).closest('.image-lightbox-frame')) return;
      setFullscreenBlock(null);
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [fullscreenBlock]);

  const applyColor = (command: 'foreColor' | 'hiliteColor', hex: string): void => {
    format(command, hex);
    setLastAppliedColor({ command, hex });
    setRecentColors((prev) => [{ command, hex }, ...prev.filter((entry) => !(entry.command === command && entry.hex === hex))].slice(0, 5));
  };

  const format = (command: string, value?: string): void => {
    if (!selectionTools) return;
    if (command === 'createLink' && value === undefined) { setLinkDialog({ url: 'https://' }); return; }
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

  // Backspace/Delete on a block-level selection (see block-editor-interactions.ts).
  useEffect(() => {
    const deleteSelection = (): void => { void runBulkAction(onDeleteBlock); };
    document.addEventListener('al-dafter:delete-selection', deleteSelection);
    return () => document.removeEventListener('al-dafter:delete-selection', deleteSelection);
  }, [runBulkAction, onDeleteBlock]);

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

  const specialBlocks = detail.blocks.some((block) => ['whiteboard', 'table', 'image', 'audio', 'embed', 'equation', 'columnList', 'page'].includes(block.kind));
  const blocksBlank = localText === null
    ? detail.blocks.every((block) => !plainText(block.content) && !specialBlocks)
    : !localText && !specialBlocks;
  const isBlank = !database && !detail.page.locked && !detail.page.cover
    && blocksBlank && !detail.children.length;
  const sourceBlocks = database
    ? detail.blocks.filter((block, index) => !(index < 2 && (block.kind === 'paragraph' || (index === 0 && block.kind === 'heading2'))))
    : detail.blocks;
  // Customize layout → Subpages: Off hides inline subpage blocks (the sidebar tree remains intact).
  const visibleBlocks = layout.subpages === 'off' ? sourceBlocks.filter((block) => block.kind !== 'page') : sourceBlocks;
  const renderedBlocks: Array<{ block: BlockRecord; depth: number }> = [];
  let collapsedDepth: number | null = null;
  for (const block of visibleBlocks) {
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

  // Help (customize page): ctrl+shift+M adds a comment to the selection.
  useEffect(() => {
    if (!detail.page.pageDiscussions) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== 'm') return;
      event.preventDefault();
      // Anchor the comment to the current selection (help/comments-mentions-and-reminders#comments).
      const selection = window.getSelection();
      const selectedText = selection && !selection.isCollapsed ? selection.toString().replace(/\u200B/g, '').trim() : '';
      let blockId: string | null = null;
      if (selection && selection.rangeCount > 0) {
        const node = selection.getRangeAt(0).startContainer;
        const element = node instanceof Element ? node : node.parentElement;
        blockId = element?.closest<HTMLElement>('[data-block-id]')?.getAttribute('data-block-id') ?? null;
      }
      setPendingCommentAnchor(selectedText && blockId ? { blockId, text: selectedText.slice(0, 500) } : null);
      setCommentsOpen(true);
      window.setTimeout(() => {
        document.querySelector('.page-comments')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        document.querySelector<HTMLTextAreaElement>('.page-comments-composer textarea')?.focus();
      }, 0);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detail.page.pageDiscussions]);

  const coverPicker = coverMenu ? (
    <div className="cover-menu" role="dialog" aria-label="Page cover">
      <div className="cover-menu-tabs" role="tablist" aria-label="Cover source">
        {(['gallery', 'upload', 'link', 'unsplash'] as const).map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={coverTab === tab} className={coverTab === tab ? 'is-active' : ''} onClick={() => setCoverTab(tab)}>
            {tab === 'gallery' ? 'Gallery' : tab === 'upload' ? 'Upload' : tab === 'link' ? 'Link' : 'Unsplash'}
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
          <div className="cover-gallery-heading">James Webb Telescope</div>
          <div className="cover-grid">
            {COVER_JAMES_WEBB.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} />
              </button>
            ))}
          </div>
          <div className="cover-gallery-heading">NASA Archive</div>
          <div className="cover-grid">
            {COVER_NASA.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} />
              </button>
            ))}
          </div>
          <div className="cover-gallery-heading">Curated · Local</div>
          <div className="cover-grid">
            {COVER_OPTIONS.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={coverUrl(cover.value)} alt={cover.name} />
              </button>
            ))}
          </div>
        </>
      )}
      {coverTab === 'unsplash' && (
        <>
          <div className="cover-gallery-heading">Curated · Space &amp; nature</div>
          <div className="cover-grid">
            {COVER_UNSPLASH.map((cover) => (
              <button type="button" key={cover.value} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
                <img src={cover.value} alt={cover.name} />
              </button>
            ))}
          </div>
          <div className="cover-gallery-heading">Museum collection · local</div>
          <div className="cover-grid">
            {COVER_OPTIONS.map((cover) => (
              <button type="button" key={`museum-${cover.value}`} onClick={() => { void onCoverSave(cover.value, 'center 50%').then(() => setCoverMenu(false)).catch((error) => onError(error instanceof Error ? error.message : String(error))); }} title={cover.name}>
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
    if (target.closest('button, a, input, textarea, select, [contenteditable="true"], .block-tools, .editor-header, .page-cover, .database-view, .page-comments, .subpages, .format-toolbar, .editor-save-indicator, .image-crop-stage')) return;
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
      <FindInPageBar />
      {detail.page.cover && layout.showCover && (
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
          {!detail.page.cover && layout.showCover && coverPicker}
          <div className={`editor-icon-wrap ${(icon && layout.showIcon) || iconMenu ? '' : 'is-empty'}`}>
            {icon && layout.showIcon && !detail.page.locked && (
              <button type="button" className="page-icon-button" onClick={() => setIconMenu(true)} aria-label="Change page icon" title="Change page icon">
                <PageIcon name={icon} size={78} />
              </button>
            )}
            {icon && layout.showIcon && detail.page.locked && <PageIcon name={icon} size={78} />}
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
          {/* Dedicated flow row above the title — never absolutely positioned over it. */}
          <div className="page-header-actions">
            {!detail.page.locked && (!icon || !layout.showIcon) && <button type="button" className="add-icon-button" onClick={() => setIconMenu(true)}><span aria-hidden="true">☺</span>Add icon</button>}
            {!detail.page.locked && !detail.page.cover && <button type="button" className="add-cover-button" onClick={() => setCoverMenu((open) => !open)}><Image size={15} />Add cover</button>}
            {detail.page.showBacklinks && layout.backlinks !== 'off' && <Backlinks pageId={detail.page.id} revision={detail.page.revision} onOpenPage={onOpenPage} onError={onError} />}
            {!database && <button type="button" className="add-comment-button" onClick={focusComments}><MessageSquare size={15} />Add comment</button>}
            {!detail.page.locked && <button type="button" className="customize-layout-button" onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              onCustomizeLayout?.({ left: rect.left, top: rect.bottom + 6 });
            }}><LayoutGridIcon />Customize layout</button>}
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
          {database && layout.showDescription && <p className="editor-description" dir="auto">{databaseDescription(database)}</p>}
        </div>
      </header>

      {(() => {
        const commentsSection = !database && detail.page.pageDiscussions && layout.discussions !== 'off' ? (
          <div className={`comments-section comments-${layout.discussions}`} key="discussions">
            <PageComments pageId={detail.page.id} profileName={profileName} open={commentsOpen} onError={onError} onCountChange={onCommentCountChange} pendingAnchor={pendingCommentAnchor} onClearPendingAnchor={() => setPendingCommentAnchor(null)} onDismiss={() => setCommentsOpen(false)} />
          </div>
        ) : null;
        const blocksSection = (!database || renderedBlocks.length > 0) ? (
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
        ) : null;
        const propertiesSection = database ? (
          <DatabaseView key={database.id} databaseId={database.id} embedded onError={onError} onChanged={onDatabaseChanged} onOpenPage={onOpenPage} onOpenPeek={onOpenPeek}
            layoutConfig={{ mode: databaseLayout.propertiesMode, properties: databaseLayout.properties, propertyIcons: databaseLayout.propertyIcons, templates: databaseLayout.databaseTemplates }}
            onCustomizeLayout={() => onCustomizeLayout?.({ left: window.innerWidth / 2 - 160, top: 120 })} />
        ) : null;
        const sectionNodes: Record<'properties' | 'discussions' | 'content', React.ReactNode> = {
          properties: propertiesSection,
          discussions: commentsSection,
          content: blocksSection,
        };
        const panel = layout.panelSections;
        const activePanelTab = panel.includes(panelTab) ? panelTab : panel[0];
        return (
          <>
            {layout.sections.filter((section) => section !== 'heading').map((section) => {
              if (section === 'properties' || section === 'discussions') {
                if (panel.includes(section)) return null;
                return <Fragment key={section}>{sectionNodes[section]}</Fragment>;
              }
              return (
                <div className="editor-body" key={section}>
                  {sectionNodes.content}
                  {isBlank && (
                    <div className="get-started">
                      <span className="get-started-label">Get started with</span>
                      <div className="get-started-options">
                        {/* Offline-only get-started bar: no Ask AI, no transcription, no cloud sharing. */}
                        <button type="button" onClick={() => void onCreateDatabase()}><span>▦</span>Database</button>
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
                        <button type="button" aria-label="Import content" onClick={() => onImport?.()}><Upload size={14} />Import</button>
                        <div className="template-wrap">
                          <button type="button" aria-label="More get started options" aria-expanded={getStartedMenu} onClick={() => setGetStartedMenu((open) => !open)}>•••</button>
                          {getStartedMenu && (
                            <div className="template-menu">
                              <button type="button" onClick={() => { setGetStartedMenu(false); void onInsertBlocks([{ kind: 'whiteboard', data: { elements: [] } }]); }}><strong>Whiteboard</strong><span>Transparent, resizable canvas</span></button>
                              <button type="button" onClick={() => { setGetStartedMenu(false); void onInsertBlocks([
                                { kind: 'heading2', content: '<p>Form</p>' },
                                { kind: 'paragraph', content: '<p>Add a short description for your form.</p>' },
                                { kind: 'checklist', content: '<p>Question 1</p>' },
                                { kind: 'checklist', content: '<p>Question 2</p>' },
                              ]); }}><strong>Form</strong><span>Questions and checklists</span></button>
                              <button type="button" onClick={() => { setGetStartedMenu(false); focusComments(); }}><strong>Add comment</strong><span>Start a local discussion</span></button>
                              <button type="button" onClick={(event) => {
                                setGetStartedMenu(false);
                                const rect = event.currentTarget.getBoundingClientRect();
                                onCustomizeLayout?.({ left: rect.left, top: rect.top });
                              }}><strong>Customize layout</strong><span>Header, properties and modules</span></button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                  <span className="editor-save-indicator">{saving ? 'Saving…' : 'Saved locally'}</span>
                </div>
              );
            })}
            {panel.length > 0 && (
              <div className={`editor-panel${layout.structure === 'tabbed' ? ' is-tabbed' : ' is-stacked'}`}>
                {layout.structure === 'tabbed' && (
                  <div className="editor-panel-tablist" role="tablist" aria-label="Page panel">
                    {panel.map((section) => (
                      <button key={section} type="button" role="tab" aria-selected={activePanelTab === section}
                        className={activePanelTab === section ? 'is-active' : ''} onClick={() => setPanelTab(section)}>
                        {section === 'properties' ? 'Properties' : 'Discussions'}
                      </button>
                    ))}
                  </div>
                )}
                {layout.structure === 'tabbed'
                  ? <div className="editor-panel-body" role="tabpanel">{activePanelTab ? sectionNodes[activePanelTab] : null}</div>
                  : panel.map((section) => <Fragment key={section}>{sectionNodes[section]}</Fragment>)}
              </div>
            )}
          </>
        );
      })()}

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
            {detail.page.pageDiscussions && layout.inlineComments && (
              <button
                type="button"
                className="format-comment"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  const text = selectionTools?.range.toString().replace(/\u200B/g, '').trim() ?? '';
                  const blockId = selectionTools?.blockIds[0] ?? null;
                  setPendingCommentAnchor(text && blockId ? { blockId, text: text.slice(0, 500) } : null);
                  setSelectionTools(null);
                  focusComments();
                }}
              ><MessageSquare size={15} />Comment</button>
            )}
            <div className="format-separator" />
              <button type="button" title="Color" aria-label="Color" aria-expanded={colorPanelOpen} onMouseDown={(event) => event.preventDefault()} onClick={() => setColorPanelOpen((open) => !open)}>
                <span className="format-color-a" aria-hidden="true">A</span>
              </button>
              {colorPanelOpen && (
                <div
                  ref={(element) => {
                    if (!element) return;
                    const toolbar = element.closest('.format-toolbar');
                    if (!toolbar) return;
                    const room = window.innerHeight - toolbar.getBoundingClientRect().bottom;
                    element.classList.toggle('is-up', room < element.offsetHeight + 16);
                  }}
                  className="color-panel" role="dialog" aria-label="Color" onMouseDown={(event) => event.preventDefault()}
                >
                  {recentColors.length > 0 && (
                    <div className="color-panel-section">
                      <div className="color-panel-title">Recently used</div>
                      <div className="color-panel-grid">
                        {recentColors.map((entry, index) => (
                          <button key={`${entry.command}-${entry.hex}-${index}`} type="button" className={`color-swatch${entry.command === 'foreColor' ? ' color-swatch-text' : ''}`} aria-label={`Recent ${entry.hex}`} style={entry.command === 'foreColor' ? { color: entry.hex } : { backgroundColor: entry.hex }} onClick={() => applyColor(entry.command, entry.hex)}>
                            {entry.command === 'foreColor' ? 'A' : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="color-panel-section">
                    <div className="color-panel-title">Text color</div>
                    <div className="color-panel-grid">
                      {TEXT_COLORS.map((color) => {
                        const hex = currentThemeHex(color);
                        return (
                          <button key={color.name} type="button" className="color-swatch color-swatch-text" aria-label={`Text ${color.name}`} title={color.name} style={{ color: hex }} onClick={() => applyColor('foreColor', hex)}>A</button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="color-panel-section">
                    <div className="color-panel-title">Background color</div>
                    <div className="color-panel-grid">
                      {TEXT_BACKGROUNDS.map((color) => {
                        const hex = currentThemeHex(color);
                        return (
                          <button key={color.name} type="button" className="color-swatch" aria-label={`Background ${color.name}`} title={color.name} style={{ backgroundColor: hex }} onClick={() => applyColor('hiliteColor', hex)} />
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              <button type="button" title="Bold" aria-label="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => format('bold')}><Bold size={15} /></button>
              <button type="button" title="Italic" aria-label="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => format('italic')}><Italic size={15} /></button>
              <button type="button" title="Underline" aria-label="Underline" onMouseDown={(event) => event.preventDefault()} onClick={() => format('underline')}><Underline size={15} /></button>
              <button type="button" title="Strikethrough" aria-label="Strikethrough" onMouseDown={(event) => event.preventDefault()} onClick={() => format('strikeThrough')}><Strikethrough size={15} /></button>
              <button type="button" title="Clear format" aria-label="Clear format" onMouseDown={(event) => event.preventDefault()} onClick={() => format('removeFormat')}><X size={15} /></button>
              <div className="format-separator" />
              <span className="format-reaction-wrap" onMouseDown={(event) => event.preventDefault()}>
                <button
                  type="button" title="Add reaction" aria-label="Add reaction" aria-expanded={reactionPanelOpen}
                  onClick={() => {
                    if (selectionTools) setReactionContext({ blockIds: [...selectionTools.blockIds], quote: selectionTools.range.toString().slice(0, 160) });
                    setReactionPanelOpen((open) => !open);
                  }}
                >🙂</button>
                {reactionPanelOpen && <ReactionPicker label="Add inline reaction" onPick={applyReaction} />}
              </span>
            <div className="format-separator" />
              <button type="button" title="Highlight" aria-label="Highlight" onMouseDown={(event) => event.preventDefault()} onClick={() => format('highlight')}><Highlighter size={15} /></button>
              <button type="button" title="Add link" aria-label="Add link" onMouseDown={(event) => event.preventDefault()} onClick={() => format('createLink')}><Link size={15} /></button>
              <button type="button" title="Inline code" aria-label="Inline code" onMouseDown={(event) => event.preventDefault()} onClick={() => format('inlineCode')}><Code2 size={15} /></button>
              <button type="button" title="Duplicate selection" aria-label="Duplicate selection" onMouseDown={(event) => event.preventDefault()} onClick={() => void runBulkAction(onDuplicateBlock)}><Copy size={15} /></button>
              <button type="button" title="Delete selection" aria-label="Delete selection" onMouseDown={(event) => event.preventDefault()} onClick={() => void runBulkAction(onDeleteBlock)}><Trash2 size={15} /></button>
            <div className="format-separator" />
          </div>
        </div>
      )}
      {linkDialog && (
        <div className="link-dialog" role="dialog" aria-label="Add link">
          <input
            value={linkDialog.url}
            aria-label="Page link URL"
            dir="ltr"
            autoFocus
            onChange={(event) => setLinkDialog({ url: event.target.value })}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === 'Enter') {
                const url = linkDialog.url.trim();
                setLinkDialog(null);
                if (url && url !== 'https://') format('createLink', url);
              } else if (event.key === 'Escape') {
                setLinkDialog(null);
              }
            }}
          />
          <button type="button" aria-label="Apply link" onClick={() => {
            const url = linkDialog.url.trim();
            setLinkDialog(null);
            if (url && url !== 'https://') format('createLink', url);
          }}>Apply</button>
          <button type="button" aria-label="Cancel link" onClick={() => setLinkDialog(null)}>Cancel</button>
        </div>
      )}
      {fullscreenBlock && fullscreenUrl && (
        <div className="image-lightbox" role="dialog" aria-label="Full-screen preview">
          <div className="image-lightbox-frame">
            {fullscreenBlock.kind === 'embed'
              ? <iframe src={fullscreenUrl} title="Full-screen embed" allow="fullscreen; encrypted-media" />
              : <img src={fullscreenUrl} alt="" />}
          </div>
          <button type="button" className="image-lightbox-close" aria-label="Close full-screen" onClick={() => setFullscreenBlock(null)}>✕</button>
        </div>
      )}
    </article>
  );
}


