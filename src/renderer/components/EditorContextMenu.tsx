import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { isMobilePlatform } from '../viewport';
import { getBlockDirectionMode, type TextDirection } from './editor/bidi.js';
import { copyImageToClipboard, downloadMediaAsset } from './editor/image-actions.js';

interface ContextMenuState {
  x: number;
  y: number;
  editable: boolean;
  hasSelection: boolean;
  selectedText: string;
  linkHref: string | null;
  imageTarget: { rawUrl: string; name: string; element: HTMLImageElement } | null;
  targetInput: HTMLInputElement | HTMLTextAreaElement | null;
  targetEditor: HTMLElement | null;
  savedRange: Range | null;
  blockId: string | null;
  blockDirMode: TextDirection | null;
  linkDisplay: { blockId: string; url: string; currentMode: 'url' | 'mention' | 'bookmark' | 'embed' } | null;
}

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'email', 'tel', 'password']);
const NON_BIDI_BLOCK_TYPES = new Set([
  'codeBlock', 'equation', 'mermaid', 'htmlEmbed', 'divider', 'image', 'video', 'audio', 'file', 'whiteboard', 'embed', 'bookmark', 'toc', 'breadcrumb', 'inlinePage',
]);

function isTextInput(element: Element | null): element is HTMLInputElement | HTMLTextAreaElement {
  if (!element) return false;
  if (element instanceof HTMLTextAreaElement) return true;
  if (element instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has((element.type || 'text').toLowerCase());
  }
  return false;
}

function insertTextIntoInput(target: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const start = target.selectionStart ?? target.value.length;
  const end = target.selectionEnd ?? start;
  const next = `${target.value.slice(0, start)}${text}${target.value.slice(end)}`;
  const proto = target instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(target, next);
  else target.value = next;
  const caret = start + text.length;
  target.setSelectionRange(caret, caret);
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

export function EditorContextMenu({ onNotice }: { onNotice?: (message: string) => void }): React.ReactElement | null {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((): void => {
    setMenu(null);
    setPosition(null);
    setActiveIndex(-1);
  }, []);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent): void => {
      if (event.defaultPrevented || isMobilePlatform()) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;

      // Never hijack right-click menus inside existing custom menus or dialogs with custom menus.
      if (target.closest('.editor-context-menu, [role="menu"]')) return;

      const inputEl = isTextInput(target) ? target : null;
      const editorEl = target.closest<HTMLElement>('.bn-editor');
      const contentEditableEl = target.closest<HTMLElement>('[contenteditable="true"]');
      const editableHost = inputEl ?? contentEditableEl ?? null;
      const lockedHost = Boolean(target.closest('.is-locked, [contenteditable="false"]'));

      let editable = false;
      let hasSelection = false;
      let selectedText = '';
      let savedRange: Range | null = null;

      if (inputEl) {
        editable = !inputEl.readOnly && !inputEl.disabled;
        const start = inputEl.selectionStart ?? 0;
        const end = inputEl.selectionEnd ?? 0;
        hasSelection = end > start;
        selectedText = hasSelection ? inputEl.value.slice(start, end) : '';
      } else {
        const selection = window.getSelection();
        selectedText = selection && !selection.isCollapsed ? selection.toString() : '';
        hasSelection = selectedText.length > 0;
        if (selection && selection.rangeCount > 0) {
          try { savedRange = selection.getRangeAt(0).cloneRange(); } catch { savedRange = null; }
        }
        editable = Boolean(editableHost && !lockedHost);
      }

      const linkEl = target.closest<HTMLAnchorElement>('a[href]');
      const mentionEl = target.closest<HTMLElement>('.web-mention-token[data-url]');
      const bookmarkEl = target.closest<HTMLElement>('.bookmark-card[data-url]');
      const embedEl = target.closest<HTMLElement>('.embed-block[data-url]');
      const rawHref = linkEl?.getAttribute('href')
        ?? mentionEl?.getAttribute('data-url')
        ?? bookmarkEl?.getAttribute('data-url')
        ?? embedEl?.getAttribute('data-url')
        ?? '';
      const linkHref = /^(https?:|mailto:)/i.test(rawHref) ? rawHref : null;

      const imgEl = target.closest<HTMLImageElement>('img');
      const imgRawUrl = imgEl ? (imgEl.dataset.imageUrl || imgEl.currentSrc || imgEl.getAttribute('src') || '') : '';
      const imageTarget = imgEl && imgRawUrl && !imgEl.closest('.sidebar, .topbar, .icon-picker')
        ? { rawUrl: imgRawUrl, name: imgEl.dataset.imageName || imgEl.alt || '', element: imgEl }
        : null;

      // Only open inside editable fields/editors, images, link text, or content areas where Copy/Select All makes sense.
      const inPageSurface = Boolean(
        editableHost
        || hasSelection
        || linkHref
        || imageTarget
        || target.closest('.editor-page, .page-comments, .home-view, .doc-viewer, .embed-fullscreen-overlay'),
      );
      if (!inPageSurface) return;

      const outerBlock = target.closest<HTMLElement>('.bn-block-outer[data-id]');
      const outerBlockId = outerBlock?.getAttribute('data-id') ?? null;
      const isPageLocked = Boolean(target.closest('.is-locked'));
      let linkDisplay: ContextMenuState['linkDisplay'] = null;
      if (outerBlockId && !isPageLocked && linkHref && /^https?:\/\//i.test(linkHref)) {
        const currentMode: 'url' | 'mention' | 'bookmark' | 'embed' = bookmarkEl
          ? 'bookmark'
          : embedEl
            ? 'embed'
            : mentionEl
              ? 'mention'
              : 'url';
        linkDisplay = { blockId: outerBlockId, url: linkHref, currentMode };
      }

      let blockId: string | null = null;
      let blockDirMode: TextDirection | null = null;
      if (editable && editorEl) {
        const outer = outerBlock;
        const contentEl = outer
          ? Array.from(outer.querySelectorAll<HTMLElement>('.bn-block-content[data-content-type]')).find((el) => el.closest('.bn-block-outer[data-id]') === outer)
          : null;
        const contentType = contentEl?.getAttribute('data-content-type') ?? '';
        if (outer && !NON_BIDI_BLOCK_TYPES.has(contentType)) {
          blockId = outer.getAttribute('data-id');
          blockDirMode = blockId ? getBlockDirectionMode(blockId) : 'auto';
        }
      }

      event.preventDefault();
      setMenu({
        x: event.clientX,
        y: event.clientY,
        editable,
        hasSelection,
        selectedText,
        linkHref,
        imageTarget,
        targetInput: inputEl,
        targetEditor: editorEl ?? contentEditableEl ?? null,
        savedRange,
        blockId,
        blockDirMode,
        linkDisplay,
      });
      setPosition({ left: event.clientX, top: event.clientY });
      setActiveIndex(-1);
    };

    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - rect.height - pad));
    setPosition({ left, top });
  }, [menu]);

  const restoreTargetFocus = useCallback((snapshot: ContextMenuState): void => {
    if (snapshot.targetInput) {
      if (document.activeElement !== snapshot.targetInput) {
        snapshot.targetInput.focus({ preventScroll: true });
      }
      return;
    }
    if (snapshot.targetEditor) {
      const alreadyFocused = document.activeElement === snapshot.targetEditor || snapshot.targetEditor.contains(document.activeElement);
      if (!alreadyFocused) {
        snapshot.targetEditor.focus({ preventScroll: true });
        if (snapshot.savedRange) {
          try {
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(snapshot.savedRange);
          } catch { /* ignore stale range */ }
        }
      }
    }
  }, []);

  const runEditAction = useCallback(async (action: 'cut' | 'copy' | 'paste' | 'pastePlain' | 'selectAll'): Promise<void> => {
    const snapshot = menu;
    if (!snapshot) return;
    close();
    restoreTargetFocus(snapshot);

    if (action === 'selectAll') {
      if (snapshot.targetInput) {
        snapshot.targetInput.select();
        return;
      }
      if (snapshot.targetEditor) {
        // Scope Select All to the editable ProseMirror surface so Cut/Delete never
        // gets blocked by selection endpoints spilling outside contenteditable.
        const range = document.createRange();
        range.selectNodeContents(snapshot.targetEditor);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        return;
      }
    }

    if (action === 'pastePlain') {
      document.dispatchEvent(new Event('al-dafter:paste-plain'));
    }

    if (api.desktop?.editAction) {
      try {
        await api.desktop.editAction(action);
        return;
      } catch {
        // Fall through to browser clipboard fallback below.
      }
    }

    if (action === 'copy') {
      if (snapshot.selectedText) {
        await navigator.clipboard.writeText(snapshot.selectedText).catch(() => {
          try { document.execCommand('copy'); } catch { /* ignore */ }
        });
      }
      return;
    }

    if (action === 'cut') {
      try { document.execCommand('cut'); } catch { /* ignore */ }
      return;
    }

    if (action === 'selectAll') {
      try { document.execCommand('selectAll'); } catch { /* ignore */ }
      return;
    }

    if (action === 'paste' || action === 'pastePlain') {
      try {
        const text = await navigator.clipboard.readText();
        if (!text) return;
        if (snapshot.targetInput) {
          insertTextIntoInput(snapshot.targetInput, text);
          return;
        }
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        const pasteEvt = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        (snapshot.targetEditor ?? document.activeElement)?.dispatchEvent(pasteEvt);
      } catch {
        try { document.execCommand('paste'); } catch { /* ignore */ }
      }
    }
  }, [close, menu, restoreTargetFocus]);

  const applyBlockDirection = useCallback((dir: TextDirection): void => {
    const blockId = menu?.blockId;
    close();
    if (!blockId) return;
    document.dispatchEvent(new CustomEvent('al-dafter:set-block-dir', { detail: { blockId, dir } }));
  }, [close, menu]);

  useEffect(() => {
    if (!menu) return;
    const openedAt = Date.now();
    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node | null)) close();
    };
    const onDismiss = (): void => close();
    const onScrollDismiss = (): void => {
      if (Date.now() - openedAt < 120) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('.editor-context-item:not(:disabled)') ?? []);
      if (buttons.length === 0) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % buttons.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? buttons.length - 1 : prev - 1));
      } else if (event.key === 'Enter' && activeIndex >= 0 && buttons[activeIndex]) {
        event.preventDefault();
        buttons[activeIndex]!.click();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    document.addEventListener('scroll', onScrollDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
      document.removeEventListener('scroll', onScrollDismiss, true);
    };
  }, [activeIndex, close, menu]);

  if (!menu) return null;

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);
  const mod = isMac ? '⌘' : 'Ctrl+';

  const items: Array<{ id: string; label: string; shortcut?: string; disabled?: boolean; onClick: () => void }> = [];
  if (menu.imageTarget) {
    const imgTarget = menu.imageTarget;
    items.push(
      {
        id: 'copyImage',
        label: 'Copy image',
        onClick: () => {
          close();
          void copyImageToClipboard(imgTarget.rawUrl, imgTarget.element)
            .then(() => onNotice?.('Image copied.'))
            .catch((err) => onNotice?.(err instanceof Error ? err.message : 'Could not copy image.'));
        },
      },
      {
        id: 'downloadImage',
        label: 'Download image',
        onClick: () => {
          close();
          void downloadMediaAsset(imgTarget.rawUrl, imgTarget.name, 'image/png', imgTarget.element)
            .then((filename) => onNotice?.(`Downloaded "${filename}".`))
            .catch((err) => onNotice?.(err instanceof Error ? err.message : 'Could not download image.'));
        },
      },
    );
  }
  if (menu.editable) {
    items.push(
      { id: 'cut', label: 'Cut', shortcut: `${mod}X`, disabled: !menu.hasSelection, onClick: () => void runEditAction('cut') },
      { id: 'copy', label: 'Copy', shortcut: `${mod}C`, disabled: !menu.hasSelection, onClick: () => void runEditAction('copy') },
      { id: 'paste', label: 'Paste', shortcut: `${mod}V`, onClick: () => void runEditAction('paste') },
      { id: 'pastePlain', label: 'Paste as plain text', shortcut: `${mod}Shift+V`, onClick: () => void runEditAction('pastePlain') },
      { id: 'selectAll', label: 'Select All', shortcut: `${mod}A`, onClick: () => void runEditAction('selectAll') },
    );
  } else {
    items.push(
      { id: 'copy', label: 'Copy', shortcut: `${mod}C`, disabled: !menu.hasSelection, onClick: () => void runEditAction('copy') },
      { id: 'selectAll', label: 'Select All', shortcut: `${mod}A`, onClick: () => void runEditAction('selectAll') },
    );
  }

  if (menu.linkHref) {
    const href = menu.linkHref;
    items.push({
      id: 'copyLink',
      label: 'Copy link',
      onClick: () => {
        close();
        void navigator.clipboard.writeText(href).then(() => onNotice?.('Link copied.')).catch(() => undefined);
      },
    });
  }

  const enabledIds = items.filter((item) => !item.disabled).map((item) => item.id);

  return createPortal(
    <div
      ref={menuRef}
      className="editor-context-menu"
      role="menu"
      aria-label="Edit actions"
      style={{ left: position?.left ?? menu.x, top: position?.top ?? menu.y }}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => event.preventDefault()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => {
        const enabledIdx = enabledIds.indexOf(item.id);
        const isActive = enabledIdx >= 0 && enabledIdx === activeIndex;
        return (
          <button
            key={item.id}
            type="button"
            role="menuitem"
            className={`editor-context-item${isActive ? ' is-active' : ''}`}
            disabled={item.disabled}
            onMouseEnter={() => { if (enabledIdx >= 0) setActiveIndex(enabledIdx); }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={item.onClick}
          >
            <span>{item.label}</span>
          </button>
        );
      })}
      {menu.linkDisplay && (
        <>
          <div className="editor-context-sep" role="separator" />
          <div className="editor-context-display-row" role="group" aria-label="Display link as">
            <span className="editor-context-dir-label">Display as</span>
            <div className="editor-context-display-pills">
              {([
                { mode: 'url' as const, label: 'URL' },
                { mode: 'mention' as const, label: 'Mention' },
                { mode: 'bookmark' as const, label: 'Bookmark' },
                { mode: 'embed' as const, label: 'Embed' },
              ]).map((opt) => (
                <button
                  key={opt.mode}
                  type="button"
                  className={`editor-context-dir-btn${menu.linkDisplay?.currentMode === opt.mode ? ' is-selected' : ''}`}
                  aria-pressed={menu.linkDisplay?.currentMode === opt.mode}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    const target = menu.linkDisplay;
                    close();
                    if (!target) return;
                    document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', {
                      detail: { blockId: target.blockId, url: target.url, mode: opt.mode },
                    }));
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {menu.editable && menu.blockId && menu.blockDirMode && (
        <>
          <div className="editor-context-sep" role="separator" />
          <div className="editor-context-dir-row" role="group" aria-label="Text direction">
            <span className="editor-context-dir-label">Direction</span>
            <div className="editor-context-dir-pills">
              {(['auto', 'ltr', 'rtl'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={`editor-context-dir-btn${menu.blockDirMode === mode ? ' is-selected' : ''}`}
                  aria-pressed={menu.blockDirMode === mode}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => applyBlockDirection(mode)}
                >
                  {mode === 'auto' ? 'Auto' : mode.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
