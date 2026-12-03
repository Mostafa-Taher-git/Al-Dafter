import type React from 'react';
import type {
  BlockKind, BlockRecord, DatabaseViewType, NewBlockInput, PageRecord,
} from '../../shared/types.js';
import { BLOCK_CLIPBOARD_MIME, htmlToBlockInputs, parseBlockClipboard, plainTextToBlockInputs } from '../clipboard.js';
import type { uploadAsset } from '../assets';
import { slashItems, wrapSelectionInMath } from './editor-shared.js';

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
    choosePage, chooseMention, chooseCreatedPage, slashQuery, slashIndex, setSlashQuery, setSlashIndex,
    setSlashPosition, mentionQuery, mentionIndex, setMentionQuery, setMentionIndex, setMentionPosition,
  } = ctx;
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
  return onKeyDown;
}
