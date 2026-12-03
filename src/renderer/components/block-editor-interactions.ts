import type React from 'react';
import type {
  BlockKind, BlockRecord, DatabaseViewType, NewBlockInput, PageRecord,
} from '../../shared/types.js';
import { BLOCK_CLIPBOARD_MIME, htmlToBlockInputs, parseBlockClipboard, plainTextToBlockInputs } from '../clipboard.js';
import type { uploadAsset } from '../assets';
import { escapeHtml, slashItems, wrapSelectionInMath } from './editor-shared.js';
import { emojiMatches } from './emoji-shortcodes.js';
import { getLastAppliedColor } from './text-colors.js';

/** The BlockEditor state/handlers the paste and keydown interactions need.
 * Extracted from BlockEditor.tsx (>60 KB split; behaviour-preserving). */
export interface InteractionContext {
  block: BlockRecord;
  pages: PageRecord[];
  editorRef: React.RefObject<HTMLDivElement | null>;
  menuFor: string | null;
  setMenuFor: (id: string | null) => void;
  onFocusTitle: () => void;
  onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => Promise<string | null>;
  onDeleteBlock: (id: string) => Promise<void>;
  onDuplicateBlock: (id: string) => Promise<void>;
  onError: (message: string) => void;
  columnListId?: string;
  columnId?: string;
  scheduleSave: () => void;
  save: () => Promise<void>;
  savePatch: (kind?: BlockKind, checked?: boolean, content?: string, data?: Record<string, unknown>) => Promise<void>;
  saveData: (data: Record<string, unknown>) => Promise<void>;
  moveBy: (direction: -1 | 1) => Promise<void>;
  chooseKind: (kind: BlockKind, columnCount?: number) => Promise<void>;
  chooseDatabase: (type: DatabaseViewType) => void;
  choosePage: (page: PageRecord) => void;
  chooseMention: (page: PageRecord) => void;
  chooseEmoji: (glyph: string) => void;
  chooseCreatedPage: () => Promise<void>;
  insertClipboardBlocks: (inputs: Array<NewBlockInput & { afterId?: string | null }>) => Promise<void>;
  uploadAsset: typeof import('../assets').uploadAsset;
  slashQuery: string | null;
  slashIndex: number;
  setSlashQuery: React.Dispatch<React.SetStateAction<string | null>>;
  setSlashIndex: React.Dispatch<React.SetStateAction<number>>;
  setSlashPosition: React.Dispatch<React.SetStateAction<React.CSSProperties | undefined>>;
  mentionQuery: string | null;
  mentionIndex: number;
  setMentionQuery: React.Dispatch<React.SetStateAction<string | null>>;
  setMentionIndex: React.Dispatch<React.SetStateAction<number>>;
  setMentionPosition: React.Dispatch<React.SetStateAction<React.CSSProperties | undefined>>;
}

/** True only while the selection was made by the block-selection keyboard flows
 * (esc / ctrl+a / shift+arrows). Playwright's fill() selects a whole block's text
 * and presses Delete — that must keep deleting TEXT, not the block. */
let blockSelectionActive = false;

function applyRangeToSelection(range: Range): void {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Select the full contents of an element as a block-level DOM range. */
export function selectBlockContents(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  applyRangeToSelection(range);
}

function intersectingBlockEditors(range: Range): HTMLElement[] {
  const root = document.querySelector('.page-blocks');
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>('.block-editor[contenteditable="true"]')).filter((editor) => {
    try { return range.intersectsNode(editor); } catch { return false; }
  });
}

function rangeFullyCovers(range: Range, element: HTMLElement): boolean {
  const full = document.createRange();
  full.selectNodeContents(element);
  return range.compareBoundaryPoints(Range.START_TO_START, full) <= 0
    && range.compareBoundaryPoints(Range.END_TO_END, full) >= 0;
}

function neighbourBlockEditor(element: HTMLElement, direction: -1 | 1): HTMLElement | null {
  const wrap = element.closest('.page-block');
  const sibling = direction === -1 ? wrap?.previousElementSibling : wrap?.nextElementSibling;
  return sibling?.querySelector<HTMLElement>('.block-editor[contenteditable="true"]') ?? null;
}

/** Markdown style while typing (help TEXT): **bold**, *italic*, `code`, ~strike~
 * convert when the closing marker is typed at the end of the block. */
export function applyInlineMarkdown(editor: HTMLDivElement): boolean {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return false;
  const node = selection.anchorNode;
  if (!node || node.nodeType !== Node.TEXT_NODE || !editor.contains(node)) return false;
  const text = node.textContent ?? '';
  if (selection.anchorOffset !== text.length) return false;
  let last: Node = node;
  while (last.parentNode && last.parentNode !== editor) last = last.parentNode;
  if (last.parentNode !== editor) return false;
  let tail: Node | null = editor.lastChild;
  while (tail && tail.nodeType === Node.ELEMENT_NODE && (tail as HTMLElement).tagName === 'BR') tail = tail.previousSibling;
  if (tail !== last) return false;
  const patterns: Array<{ re: RegExp; command: string; marker: number }> = [
    { re: /\*\*([^*\n]+)\*\*$/, command: 'bold', marker: 2 },
    { re: /`([^`\n]+)`$/, command: 'inlineCode', marker: 1 },
    { re: /~([^~\n]+)~$/, command: 'strikeThrough', marker: 1 },
    { re: /(?<!\*)\*([^\s*](?:[^*\n]*[^\s*])?)\*(?!\*)$/, command: 'italic', marker: 1 },
  ];
  for (const { re, command, marker } of patterns) {
    const match = re.exec(text);
    if (!match) continue;
    const inner = match[1] ?? '';
    if (!inner) continue;
    // The prefix keeps its length in the new text, so inner starts at match.index
    // after the markers are stripped (marker offsets only apply to the old text).
    const oldInnerStart = match.index + marker;
    node.textContent = text.slice(0, match.index) + inner + text.slice(oldInnerStart + inner.length + marker);
    const range = document.createRange();
    range.setStart(node, match.index);
    range.setEnd(node, match.index + inner.length);
    applyRangeToSelection(range);
    if (command === 'inlineCode') {
      document.execCommand('insertHTML', false, `<code>${escapeHtml(inner)}</code>`);
    } else {
      document.execCommand(command);
    }
    // Chromium continues the previous inline style when the caret sits at an
    // inline-element boundary (typing lands back inside <b>/<i>). Anchor the caret
    // after a zero-width space in a plain text node instead — a non-empty text
    // node keeps its own (unstyled) continuation. The ZWSP is stripped from the
    // content when the block is saved (see BlockEditor save()).
    let suffix: Node | null = editor.lastChild;
    while (suffix && suffix.nodeType === Node.ELEMENT_NODE && (suffix as HTMLElement).tagName === 'BR') suffix = suffix.previousSibling;
    if (!(suffix && suffix.nodeType === Node.TEXT_NODE && (suffix.textContent ?? '').startsWith('\u200B'))) {
      suffix = document.createTextNode('\u200B');
      const trailingBr = editor.lastChild && editor.lastChild.nodeType === Node.ELEMENT_NODE && (editor.lastChild as HTMLElement).tagName === 'BR'
        ? editor.lastChild : null;
      if (trailingBr) editor.insertBefore(suffix, trailingBr);
      else editor.appendChild(suffix);
    }
    const after = document.createRange();
    after.setStart(suffix, 1);
    after.collapse(true);
    applyRangeToSelection(after);
    return true;
  }
  return false;
}

export function createPasteHandler(ctx: InteractionContext): (event: React.ClipboardEvent<HTMLDivElement>) => void {
  const { insertClipboardBlocks, onError, uploadAsset } = ctx;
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
  return onPaste;
}

export function createKeyDownHandler(ctx: InteractionContext): (event: React.KeyboardEvent<HTMLDivElement>) => void {
  const {
    block, pages, editorRef, menuFor, setMenuFor, onFocusTitle, onInsert, onDeleteBlock, onError,
    columnListId, columnId, scheduleSave, save, savePatch, saveData, moveBy, chooseKind, chooseDatabase,
    choosePage, chooseMention, chooseEmoji, chooseCreatedPage, slashQuery, slashIndex, setSlashQuery, setSlashIndex,
    setSlashPosition, mentionQuery, mentionIndex, setMentionQuery, setMentionIndex, setMentionPosition,
    onDuplicateBlock,
  } = ctx;
    const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        void moveBy(event.key === 'ArrowUp' ? -1 : 1);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'h') {
        // Help TEXT: ctrl+shift+H repeats the last color used from the color panel.
        const last = getLastAppliedColor();
        const selection = window.getSelection();
        const inside = Boolean(editorRef.current && selection?.anchorNode && editorRef.current.contains(selection.anchorNode));
        if (last && inside && selection && !selection.isCollapsed) {
          event.preventDefault();
          document.execCommand(last.command, false, last.hex);
          scheduleSave();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'e') {
        event.preventDefault();
        if (editorRef.current && wrapSelectionInMath(editorRef.current)) scheduleSave();
        return;
      }
      if (mentionQuery !== null) {
        const isEmoji = mentionQuery.startsWith(':');
        const emojiList = isEmoji ? emojiMatches(mentionQuery.slice(1)) : [];
        const matches = isEmoji ? [] : pages.filter((page) => !page.hiddenInTree && !page.trashedAt && (page.title || 'Untitled').toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 8);
        const count = isEmoji ? emojiList.length : matches.length + 1;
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
          if (isEmoji) {
            const glyph = emojiList[mentionIndex];
            if (glyph) chooseEmoji(glyph);
          } else if (mentionIndex === 0) void chooseCreatedPage();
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
          else if ('action' in selected) {
            setMenuFor(null);
            setSlashQuery(null);
            setSlashPosition(undefined);
            if (selected.action === 'delete') void onDeleteBlock(block.id);
            else void onDuplicateBlock(block.id);
          } else choosePage(selected.page);
          return;
        }
      }
      const menuOpen = menuFor === block.id;
    if (!menuOpen && mentionQuery === null && slashQuery === null) {
      // Help TEXT "Edit and move blocks": esc selects the current block (or clears
      // the selection), ctrl+a selects the current block (again = the whole page),
      // shift+up/down expands, arrows move the selection, backspace/delete removes it.
      const selectionState = window.getSelection();
      const selectionActive = Boolean(selectionState && !selectionState.isCollapsed && selectionState.rangeCount > 0);
      if (!selectionActive) blockSelectionActive = false;
      if (event.key === 'Escape' && editorRef.current) {
        if (selectionActive) { blockSelectionActive = false; return; }
        event.preventDefault();
        event.stopPropagation();
        selectBlockContents(editorRef.current);
        blockSelectionActive = true;
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'a' && editorRef.current) {
        event.preventDefault();
        const coversCurrent = selectionActive && selectionState !== null
          && rangeFullyCovers(selectionState.getRangeAt(0), editorRef.current);
        if (coversCurrent) {
          const pageBlocks = editorRef.current.closest<HTMLElement>('.page-blocks');
          const editors = pageBlocks
            ? Array.from(pageBlocks.querySelectorAll<HTMLElement>('.block-editor[contenteditable="true"]'))
            : [];
          if (editors.length > 0) {
            const all = document.createRange();
            all.setStart(editors[0]!, 0);
            const lastEditor = editors.at(-1)!;
            all.setEnd(lastEditor, lastEditor.childNodes.length);
            applyRangeToSelection(all);
          } else if (pageBlocks) {
            selectBlockContents(pageBlocks);
          }
        } else {
          selectBlockContents(editorRef.current);
        }
        blockSelectionActive = true;
        return;
      }
      if (selectionActive && selectionState && selectionState.rangeCount > 0 && editorRef.current) {
        const range = selectionState.getRangeAt(0);
        const editors = intersectingBlockEditors(range);
        if (editors.length > 0) {
          const blockLevel = editors.every((editor) => rangeFullyCovers(range, editor));
          if ((event.key === 'Backspace' || event.key === 'Delete') && blockLevel && blockSelectionActive) {
            event.preventDefault();
            document.dispatchEvent(new CustomEvent('al-dafter:delete-selection'));
            return;
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            const direction = event.key === 'ArrowDown' ? 1 : -1;
            const edge = direction === 1 ? editors.at(-1) : editors[0];
            const target = edge ? neighbourBlockEditor(edge, direction) : null;
            if (event.shiftKey) {
              if (target && direction === 1) range.setEnd(target, target.childNodes.length);
              else if (target && direction === -1) range.setStart(target, 0);
              applyRangeToSelection(range);
            } else if (target) {
              selectBlockContents(target);
            }
            blockSelectionActive = true;
            return;
          }
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && /^[0-8]$/.test(event.key)) {
        event.preventDefault();
        const kinds: Record<string, BlockKind> = {
          '0': 'paragraph', '1': 'heading1', '2': 'heading2', '3': 'heading3', '4': 'checklist',
          '5': 'bulleted', '6': 'numbered', '7': 'toggle', '8': 'code',
        };
        const kind = kinds[event.key];
        if (kind) void chooseKind(kind);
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
        const shortcut = heading ? [`${heading[1]}${heading[2] ?? ''}`] : (/^[-*+]$/.test(value) ? ['-'] : null) ?? (/^(?:\d+[.)]|[aAiI]\.)$/.test(value) ? ['1.'] : null) ?? (/^\[(?:[ xX])?\]$/.test(value) ? ['[]'] : null) ?? (/^>$/.test(value) ? ['>'] : null) ?? (/^"$/.test(value) ? ['"'] : null) ?? (/^---$/.test(value) ? ['---'] : null) ?? (/^```$/.test(value) ? ['```'] : null);
        if (shortcut) {
          event.preventDefault();
          const token = shortcut[0] ?? '';
          const headingMatch = /^(#{1,4})(>)?$/.exec(token);
          const kind: BlockKind = headingMatch ? `${headingMatch[2] ? 'toggleHeading' : 'heading'}${headingMatch[1]?.length ?? 1}` as BlockKind : token === '-' ? 'bulleted' : token === '1.' ? 'numbered' : token === '[]' ? 'checklist' : token === '>' ? 'toggle' : token === '"' ? 'quote' : token === '---' ? 'divider' : 'code';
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
      if (event.key === 'Backspace' && atStart && !event.shiftKey && block.kind === 'paragraph'
        && selection?.isCollapsed && editorRef.current) {
        const current = editorRef.current;
        const previous = current.closest('.page-block')?.previousElementSibling?.querySelector<HTMLElement>('[contenteditable="true"]');
        if (previous) {
          event.preventDefault();
          previous.innerHTML = `${previous.innerHTML}${current.innerHTML}`;
          void onDeleteBlock(block.id).then(() => {
            const range = document.createRange();
            range.selectNodeContents(previous);
            range.collapse(false);
            const merged = window.getSelection();
            merged?.removeAllRanges();
            merged?.addRange(range);
            previous.focus();
            previous.dispatchEvent(new Event('input', { bubbles: true }));
          });
          return;
        }
      }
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
  return onKeyDown;
}
