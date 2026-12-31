import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { defaultProps } from '@blocknote/core';
import { createReactBlockSpec } from '@blocknote/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  ImagePlus,
  Link2,
  Maximize2,
  MessageSquareText,
  Trash2,
  Upload,
} from 'lucide-react';
import { normalizeAssetReference, uploadAsset, useAssetUrl } from '../../assets';
import { useMobilePlatform } from '../../viewport';
import { WorkspacePopover } from '../RadixUI';
import { useEditorUI } from './editor-context';
import { copyImageToClipboard, downloadMediaAsset } from './image-actions';

type ResizeDir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
type ImageAlign = 'left' | 'center' | 'right';

type AnyEditor = {
  updateBlock: (...args: never[]) => unknown;
  removeBlocks: (...args: never[]) => unknown;
};

function updateImageProps(editor: AnyEditor, blockId: string, props: Record<string, unknown>): void {
  editor.updateBlock(blockId as never, { props } as never);
}

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp,image/svg+xml,image/*';

const RESIZE_HANDLES: Array<{ dir: ResizeDir; label: string }> = [
  { dir: 'nw', label: 'Resize top-left corner' },
  { dir: 'ne', label: 'Resize top-right corner' },
  { dir: 'sw', label: 'Resize bottom-left corner' },
  { dir: 'se', label: 'Resize bottom-right corner' },
  { dir: 'w', label: 'Resize left edge' },
  { dir: 'e', label: 'Resize right edge' },
  { dir: 'n', label: 'Resize top edge' },
  { dir: 's', label: 'Resize bottom edge' },
];

export const imageBlockSpec = createReactBlockSpec(
  {
    type: 'image',
    content: 'none',
    propSchema: {
      textAlignment: defaultProps.textAlignment,
      backgroundColor: defaultProps.backgroundColor,
      name: { default: '' },
      url: { default: '' },
      caption: { default: '' },
      showPreview: { default: true },
      previewWidth: { default: 0 },
    },
  },
  {
    render: ({ block, editor }) => {
      const ui = useEditorUI();
      const isMobile = useMobilePlatform();
      const rawUrl = String(block.props.url ?? '');
      const name = String(block.props.name ?? '');
      const caption = String(block.props.caption ?? '');
      const storedWidth = Number(block.props.previewWidth ?? 0);
      const rawAlign = String(block.props.textAlignment ?? 'left');
      const align: ImageAlign = rawAlign === 'center' || rawAlign === 'right' ? rawAlign : 'left';
      const locked = ui.locked;

      const resolvedAssetUrl = useAssetUrl(rawUrl || null);
      const isAsyncAsset = rawUrl.startsWith('asset:');
      const displaySrc = rawUrl
        ? (isAsyncAsset ? (resolvedAssetUrl ?? '') : (resolvedAssetUrl ?? normalizeAssetReference(rawUrl)))
        : '';

      const rootRef = useRef<HTMLDivElement>(null);
      const frameRef = useRef<HTMLDivElement>(null);
      const toolbarRef = useRef<HTMLDivElement>(null);
      const imgRef = useRef<HTMLImageElement>(null);
      const fileInputRef = useRef<HTMLInputElement>(null);
      const captionInputRef = useRef<HTMLInputElement>(null);
      const liveWidthRef = useRef<number | null>(null);

      const [selected, setSelected] = useState(false);
      const [toolbarPos, setToolbarPos] = useState<{ left: number; top: number; visible: boolean }>({ left: 0, top: 0, visible: false });
      const [copied, setCopied] = useState(false);
      const [busyAction, setBusyAction] = useState<'copy' | 'download' | null>(null);
      const [uploading, setUploading] = useState(false);
      const [draggingFile, setDraggingFile] = useState(false);
      const [emptyTab, setEmptyTab] = useState<'upload' | 'link'>('upload');
      const [linkDraft, setLinkDraft] = useState('');
      const [replaceOpen, setReplaceOpen] = useState(false);
      const [replaceLinkDraft, setReplaceLinkDraft] = useState('');
      const [alignOpen, setAlignOpen] = useState(false);
      const [editingCaption, setEditingCaption] = useState(false);
      const [captionDraft, setCaptionDraft] = useState(caption);
      const [fullscreen, setFullscreen] = useState(false);
      const [liveSize, setLiveSize] = useState<{ width: number; height: number } | null>(null);
      const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
      const [loadError, setLoadError] = useState(false);

      // Position the desktop selection toolbar cleanly ABOVE the selected image
      // (flipping below only when near the top of the viewport) and clamp horizontally
      // inside the main editor pane so it never clips into the sidebar or offscreen.
      const repositionDesktopToolbar = useCallback((): void => {
        if (isMobile || !selected || liveSize || !frameRef.current || !toolbarRef.current) {
          setToolbarPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
          return;
        }
        const frameRect = frameRef.current.getBoundingClientRect();
        const barRect = toolbarRef.current.getBoundingClientRect();
        const barW = barRect.width || 228;
        const barH = barRect.height || 36;
        const mainEl = frameRef.current.closest<HTMLElement>('.peek-content, .main-pane, .main-scroll, .editor-page');
        const mainRect = mainEl?.getBoundingClientRect();
        const minLeft = Math.max(8, (mainRect?.left ?? 8) + 8);
        const maxRight = Math.min(window.innerWidth - 8, (mainRect?.right ?? window.innerWidth) - 8);
        const minTop = Math.max(48, (mainRect?.top ?? 48) + 8);

        if (frameRect.bottom < minTop || frameRect.top > window.innerHeight - 8) {
          setToolbarPos((prev) => (prev.visible ? { ...prev, visible: false } : prev));
          return;
        }

        const idealLeft = frameRect.left + (frameRect.width - barW) / 2;
        const left = Math.round(Math.max(minLeft, Math.min(idealLeft, Math.max(minLeft, maxRight - barW))));
        const aboveTop = frameRect.top - barH - 10;
        const belowTop = frameRect.bottom + 10;
        const top = Math.round(aboveTop >= minTop ? aboveTop : Math.min(window.innerHeight - barH - 8, belowTop));

        setToolbarPos((prev) => (
          prev.visible && prev.left === left && prev.top === top ? prev : { left, top, visible: true }
        ));
      }, [isMobile, liveSize, selected]);

      useLayoutEffect(() => {
        if (isMobile || !selected || liveSize) return;
        repositionDesktopToolbar();
        const onUpdate = (): void => repositionDesktopToolbar();
        window.addEventListener('resize', onUpdate);
        document.addEventListener('scroll', onUpdate, true);
        const ro = typeof ResizeObserver !== 'undefined' && frameRef.current
          ? new ResizeObserver(onUpdate)
          : null;
        if (ro && frameRef.current) ro.observe(frameRef.current);
        return () => {
          window.removeEventListener('resize', onUpdate);
          document.removeEventListener('scroll', onUpdate, true);
          ro?.disconnect();
        };
      }, [align, displaySrc, isMobile, liveSize, repositionDesktopToolbar, selected, storedWidth]);

      useEffect(() => {
        if (!editingCaption) return;
        const keepCaptionVisible = (): void => {
          const input = captionInputRef.current;
          if (!input) return;
          try { input.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior }); } catch { input.scrollIntoView({ block: 'center' }); }
        };
        const raf = window.requestAnimationFrame(keepCaptionVisible);
        const timer = window.setTimeout(keepCaptionVisible, 120);
        const vv = window.visualViewport;
        vv?.addEventListener('resize', keepCaptionVisible);
        vv?.addEventListener('scroll', keepCaptionVisible);
        return () => {
          window.cancelAnimationFrame(raf);
          window.clearTimeout(timer);
          vv?.removeEventListener('resize', keepCaptionVisible);
          vv?.removeEventListener('scroll', keepCaptionVisible);
        };
      }, [editingCaption]);

      useEffect(() => {
        setCaptionDraft(caption);
      }, [caption]);

      useEffect(() => {
        setLoadError(false);
      }, [displaySrc]);

      useEffect(() => {
        if (!selected) return;
        const onOutside = (event: PointerEvent): void => {
          const target = event.target as Node | null;
          if (!target) return;
          if (rootRef.current?.contains(target)) return;
          if ((target as Element).closest?.('.image-block-toolbar, .ws-popover-content, .image-block-popover, .mobile-sheet-backdrop, .editor-context-menu, .embed-fullscreen-overlay')) return;
          setSelected(false);
        };
        const onEscape = (event: KeyboardEvent): void => {
          if (event.key === 'Escape' && !fullscreen && !alignOpen && !replaceOpen && !editingCaption) {
            setSelected(false);
          }
        };
        document.addEventListener('pointerdown', onOutside, true);
        window.addEventListener('keydown', onEscape);
        return () => {
          document.removeEventListener('pointerdown', onOutside, true);
          window.removeEventListener('keydown', onEscape);
        };
      }, [alignOpen, editingCaption, fullscreen, replaceOpen, selected]);

      useEffect(() => {
        if (!fullscreen) return;
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setFullscreen(false);
          }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
      }, [fullscreen]);

      const uploadImageFile = useCallback(async (file: File): Promise<void> => {
        if (!file.type.startsWith('image/')) {
          ui.onError('Choose an image file (PNG, JPG, WebP, GIF, or SVG).');
          return;
        }
        setUploading(true);
        try {
          const opts = file.type === 'image/svg+xml' || file.type === 'image/gif'
            ? {}
            : { maxDimension: 1920, mime: 'image/webp', quality: 0.86 };
          const reference = await uploadAsset(file, opts);
          updateImageProps(editor as unknown as AnyEditor, block.id, {
            url: reference,
            name: file.name || 'image',
          });
          setReplaceOpen(false);
        } catch (error) {
          ui.onError(error instanceof Error ? error.message : String(error));
        } finally {
          setUploading(false);
        }
      }, [block.id, editor, ui]);

      const applyLink = useCallback((value: string): void => {
        const trimmed = value.trim();
        if (!/^https?:\/\//i.test(trimmed)) {
          ui.onError('Enter a valid http:// or https:// image URL.');
          return;
        }
        const inferred = trimmed.split(/[?#]/)[0]?.split('/').pop() || 'image';
        let decodedName = inferred;
        try { decodedName = decodeURIComponent(inferred); } catch { /* keep raw */ }
        updateImageProps(editor as unknown as AnyEditor, block.id, {
          url: trimmed,
          name: decodedName,
        });
        setLinkDraft('');
        setReplaceLinkDraft('');
        setReplaceOpen(false);
      }, [block.id, editor, ui]);

      const handleCopyImage = useCallback(async (): Promise<void> => {
        if (!rawUrl || busyAction) return;
        setBusyAction('copy');
        try {
          await copyImageToClipboard(rawUrl, imgRef.current);
          setCopied(true);
          ui.onNotice?.('Image copied.');
          window.setTimeout(() => setCopied(false), 1500);
        } catch (error) {
          ui.onError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusyAction(null);
        }
      }, [busyAction, rawUrl, ui]);

      const handleDownloadImage = useCallback(async (): Promise<void> => {
        if (!rawUrl || busyAction) return;
        setBusyAction('download');
        try {
          const filename = await downloadMediaAsset(rawUrl, name, 'image/png', imgRef.current);
          ui.onNotice?.(`Downloaded "${filename}".`);
        } catch (error) {
          ui.onError(error instanceof Error ? error.message : String(error));
        } finally {
          setBusyAction(null);
        }
      }, [busyAction, name, rawUrl, ui]);

      const handleDelete = useCallback((): void => {
        if (locked) return;
        try {
          (editor as unknown as AnyEditor).removeBlocks([block.id] as never);
        } catch (error) {
          ui.onError(error instanceof Error ? error.message : String(error));
        }
      }, [block.id, editor, locked, ui]);

      const commitCaption = useCallback((): void => {
        const next = captionDraft.trim();
        if (next !== caption) {
          updateImageProps(editor as unknown as AnyEditor, block.id, { caption: next });
        }
        setEditingCaption(false);
      }, [block.id, caption, captionDraft, editor]);

      const startResize = useCallback((dir: ResizeDir, event: React.PointerEvent<HTMLButtonElement>): void => {
        if (locked) return;
        event.preventDefault();
        event.stopPropagation();

        const frameEl = frameRef.current;
        const rootEl = rootRef.current;
        const imgEl = imgRef.current;
        if (!frameEl || !rootEl) return;

        const frameRect = frameEl.getBoundingClientRect();
        const rootWidth = Math.max(240, Math.floor(rootEl.getBoundingClientRect().width));
        const minWidth = Math.min(120, rootWidth);
        const startWidth = Math.max(minWidth, Math.round(frameRect.width));
        const startHeight = Math.max(40, Math.round(frameRect.height));
        const natW = imgEl?.naturalWidth || naturalSize?.width || startWidth;
        const natH = imgEl?.naturalHeight || naturalSize?.height || startHeight;
        const aspectRatio = natH > 0 ? natW / natH : (startWidth / Math.max(1, startHeight));

        const startX = event.clientX;
        const startY = event.clientY;
        const hScale = align === 'center' ? 2 : 1;
        const isEast = dir === 'e' || dir === 'ne' || dir === 'se';
        const isWest = dir === 'w' || dir === 'nw' || dir === 'sw';
        const isSouth = dir === 's' || dir === 'se' || dir === 'sw';
        const isNorth = dir === 'n' || dir === 'ne' || dir === 'nw';

        const handleEl = event.currentTarget;
        try { handleEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
        setSelected(true);
        liveWidthRef.current = startWidth;
        setLiveSize({ width: startWidth, height: Math.round(startWidth / Math.max(0.1, aspectRatio)) });

        const computeWidth = (clientX: number, clientY: number): number => {
          const dx = clientX - startX;
          const dy = clientY - startY;
          let deltaWidth = 0;

          if ((isEast || isWest) && (isNorth || isSouth)) {
            const dwX = (isEast ? dx : -dx) * hScale;
            const dwY = (isSouth ? dy : -dy) * aspectRatio;
            deltaWidth = Math.abs(dwX) >= Math.abs(dwY) ? dwX : dwY;
          } else if (isEast || isWest) {
            deltaWidth = (isEast ? dx : -dx) * hScale;
          } else {
            deltaWidth = (isSouth ? dy : -dy) * aspectRatio;
          }

          return Math.max(minWidth, Math.min(rootWidth, Math.round(startWidth + deltaWidth)));
        };

        const onMove = (moveEvent: PointerEvent): void => {
          const nextW = computeWidth(moveEvent.clientX, moveEvent.clientY);
          liveWidthRef.current = nextW;
          setLiveSize({ width: nextW, height: Math.max(24, Math.round(nextW / Math.max(0.1, aspectRatio))) });
        };

        const finish = (): void => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finish);
          window.removeEventListener('pointercancel', finish);
          const finalW = liveWidthRef.current;
          liveWidthRef.current = null;
          setLiveSize(null);
          if (typeof finalW === 'number' && finalW >= minWidth && finalW !== storedWidth) {
            updateImageProps(editor as unknown as AnyEditor, block.id, { previewWidth: finalW });
          }
        };

        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', finish);
        window.addEventListener('pointercancel', finish);
      }, [align, block.id, editor, locked, naturalSize, storedWidth]);

      const frameWidthStyle = liveSize
        ? `${liveSize.width}px`
        : storedWidth > 100
          ? `${storedWidth}px`
          : storedWidth >= 25
            ? `${storedWidth}%`
            : undefined;
      const AlignIcon = align === 'center' ? AlignCenter : align === 'right' ? AlignRight : AlignLeft;

      // Empty upload/link dropzone when the user inserts a fresh /image block.
      if (!rawUrl) {
        return (
          <div
            ref={rootRef}
            className={`image-block-root image-block-empty${draggingFile ? ' is-dragging' : ''}`}
            contentEditable={false}
            onDragOver={(event) => {
              if (locked) return;
              event.preventDefault();
              setDraggingFile(true);
            }}
            onDragLeave={() => setDraggingFile(false)}
            onDrop={(event) => {
              if (locked) return;
              event.preventDefault();
              event.stopPropagation();
              setDraggingFile(false);
              const file = event.dataTransfer.files?.[0];
              if (file) void uploadImageFile(file);
            }}
          >
            <div className="image-empty-tabs" role="tablist" aria-label="Add image">
              <button
                type="button"
                role="tab"
                aria-selected={emptyTab === 'upload'}
                className={emptyTab === 'upload' ? 'is-active' : ''}
                onClick={() => setEmptyTab('upload')}
              >
                <Upload size={14} /> Upload
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={emptyTab === 'link'}
                className={emptyTab === 'link' ? 'is-active' : ''}
                onClick={() => setEmptyTab('link')}
              >
                <Link2 size={14} /> Embed link
              </button>
            </div>
            {emptyTab === 'upload' ? (
              <div className="image-empty-body">
                <button
                  type="button"
                  className="image-empty-upload-btn"
                  disabled={locked || uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon size={16} />
                  <span>{uploading ? 'Uploading image…' : 'Choose an image or drop it here'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={IMAGE_ACCEPT}
                  className="visually-hidden"
                  aria-label="Upload image file"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (file) void uploadImageFile(file);
                  }}
                />
              </div>
            ) : (
              <form
                className="image-empty-link-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  applyLink(linkDraft);
                }}
              >
                <input
                  type="url"
                  dir="ltr"
                  value={linkDraft}
                  placeholder="Paste image URL (https://…)"
                  aria-label="Image URL"
                  disabled={locked}
                  onChange={(event) => setLinkDraft(event.target.value)}
                />
                <button type="submit" className="primary-button" disabled={locked || !linkDraft.trim()}>
                  Embed image
                </button>
              </form>
            )}
          </div>
        );
      }

      const imageToolbar = (
        <div
          ref={toolbarRef}
          className={`image-block-toolbar${isMobile ? ' is-mobile-above' : ' is-floating-selection'}`}
          role="toolbar"
          aria-label="Image actions"
          style={!isMobile ? {
            left: `${toolbarPos.left}px`,
            top: `${toolbarPos.top}px`,
            opacity: toolbarPos.visible ? 1 : 0,
            pointerEvents: toolbarPos.visible ? 'auto' : 'none',
          } : undefined}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className={`image-block-tool${copied ? ' is-success' : ''}`}
            aria-label="Copy image"
            title="Copy image (Ctrl+C)"
            disabled={busyAction === 'copy'}
            onClick={() => void handleCopyImage()}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <button
            type="button"
            className="image-block-tool"
            aria-label="Download image"
            title="Download image"
            disabled={busyAction === 'download'}
            onClick={() => void handleDownloadImage()}
          >
            <Download size={14} />
          </button>
          <button
            type="button"
            className="image-block-tool"
            aria-label="Full screen"
            title="View full screen"
            onClick={() => { if (displaySrc) setFullscreen(true); }}
          >
            <Maximize2 size={14} />
          </button>
          {!locked && (
            <>
              <WorkspacePopover
                open={alignOpen}
                onOpenChange={setAlignOpen}
                className="image-block-popover image-align-popover"
                role="menu"
                ariaLabel="Align image"
                side="bottom"
                align="center"
                mobileSheet
                trigger={(
                  <button
                    type="button"
                    className="image-block-tool"
                    aria-label="Align image"
                    title="Align image"
                    aria-expanded={alignOpen}
                  >
                    <AlignIcon size={14} />
                  </button>
                )}
              >
                {([
                  { id: 'left' as const, label: 'Left', Icon: AlignLeft },
                  { id: 'center' as const, label: 'Center', Icon: AlignCenter },
                  { id: 'right' as const, label: 'Right', Icon: AlignRight },
                ]).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={align === id}
                    className={`image-popover-item${align === id ? ' is-active' : ''}`}
                    onClick={() => {
                      updateImageProps(editor as unknown as AnyEditor, block.id, { textAlignment: id });
                      setAlignOpen(false);
                    }}
                  >
                    <Icon size={14} />
                    <span>{label}</span>
                    {align === id && <Check size={13} className="image-popover-check" />}
                  </button>
                ))}
              </WorkspacePopover>
              <button
                type="button"
                className={`image-block-tool${editingCaption || caption ? ' is-active' : ''}`}
                aria-label="Edit caption"
                title={caption ? 'Edit caption' : 'Add caption'}
                onClick={() => {
                  setEditingCaption(true);
                  window.requestAnimationFrame(() => captionInputRef.current?.focus());
                }}
              >
                <MessageSquareText size={14} />
              </button>
              <WorkspacePopover
                open={replaceOpen}
                onOpenChange={(next) => {
                  setReplaceOpen(next);
                  if (next) setReplaceLinkDraft(/^https?:\/\//i.test(rawUrl) ? rawUrl : '');
                }}
                className="image-block-popover image-replace-popover"
                role="dialog"
                ariaLabel="Replace image"
                side="bottom"
                align="end"
                mobileSheet
                trigger={(
                  <button
                    type="button"
                    className="image-block-tool"
                    aria-label="Replace image"
                    title="Replace image"
                    aria-expanded={replaceOpen}
                  >
                    <ImagePlus size={14} />
                  </button>
                )}
              >
                <div className="image-replace-panel">
                  <button
                    type="button"
                    className="secondary-button image-replace-upload"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload size={14} />
                    <span>{uploading ? 'Uploading…' : 'Upload new image'}</span>
                  </button>
                  <form
                    className="image-replace-link"
                    onSubmit={(event) => {
                      event.preventDefault();
                      applyLink(replaceLinkDraft);
                    }}
                  >
                    <input
                      type="url"
                      dir="ltr"
                      value={replaceLinkDraft}
                      placeholder="Or paste image URL…"
                      aria-label="Replace image URL"
                      onChange={(event) => setReplaceLinkDraft(event.target.value)}
                    />
                    <button type="submit" className="primary-button" disabled={!replaceLinkDraft.trim()}>Apply</button>
                  </form>
                </div>
              </WorkspacePopover>
              <button
                type="button"
                className="image-block-tool is-danger"
                aria-label="Delete image"
                title="Delete image"
                onClick={handleDelete}
              >
                <Trash2 size={14} />
              </button>
            </>
          )}
        </div>
      );

      return (
        <div
          ref={rootRef}
          className={`image-block-root is-align-${align}${selected ? ' is-selected' : ''}${liveSize ? ' is-resizing' : ''}`}
          contentEditable={false}
          data-image-block="true"
        >
          {isMobile && selected && !liveSize && !fullscreen && imageToolbar}
          {!isMobile && selected && !liveSize && !fullscreen && createPortal(imageToolbar, document.body)}
          <div
            ref={frameRef}
            className="image-block-frame"
            tabIndex={0}
            role="group"
            aria-label={caption || name || 'Image'}
            style={frameWidthStyle ? { width: frameWidthStyle } : undefined}
            onClick={(event) => {
              event.stopPropagation();
              setSelected(true);
              frameRef.current?.focus({ preventScroll: true });
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              if (displaySrc && !isMobile) setFullscreen(true);
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && !event.shiftKey) {
                if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
                event.preventDefault();
                event.stopPropagation();
                void handleCopyImage();
                return;
              }
              if ((event.key === 'Backspace' || event.key === 'Delete') && !locked) {
                if ((event.target as HTMLElement)?.tagName === 'INPUT') return;
                event.preventDefault();
                event.stopPropagation();
                handleDelete();
              }
            }}
          >

            <input
              ref={fileInputRef}
              type="file"
              accept={IMAGE_ACCEPT}
              className="visually-hidden"
              aria-label="Replace image file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void uploadImageFile(file);
              }}
            />

            {loadError ? (
              <div className="image-block-error">
                <ImageIcon size={20} />
                <span>Image could not be loaded.</span>
                {!locked && (
                  <button type="button" className="secondary-button" onClick={() => setReplaceOpen(true)}>
                    Replace image
                  </button>
                )}
              </div>
            ) : !displaySrc ? (
              <div className="image-block-loading" role="status" aria-label="Loading image">
                <ImageIcon size={18} />
                <span>Loading image…</span>
              </div>
            ) : (
              <img
                ref={imgRef}
                className="image-block-img bn-visual-media"
                src={displaySrc}
                alt={caption || name || ''}
                draggable={false}
                data-image-url={rawUrl}
                data-image-name={name}
                onLoad={(event) => {
                  const img = event.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
                  }
                }}
                onError={() => {
                  if (displaySrc) setLoadError(true);
                }}
              />
            )}

            {!locked && RESIZE_HANDLES.map(({ dir, label }) => (
              <button
                key={dir}
                type="button"
                className={`image-resize-handle is-${dir}${dir.length === 2 ? ' is-corner' : ' is-edge'}`}
                data-resize-dir={dir}
                aria-label={label}
                title="Drag to resize"
                tabIndex={-1}
                onPointerDown={(event) => startResize(dir, event)}
                onClick={(event) => event.stopPropagation()}
              />
            ))}

            {liveSize && (
              <div className="image-resize-badge" aria-live="polite">
                {liveSize.width} × {liveSize.height}
              </div>
            )}
          </div>

          {(editingCaption || caption) && (
            <div className="image-block-caption-wrap" style={frameWidthStyle ? { width: frameWidthStyle } : undefined}>
              {editingCaption && !locked ? (
                <input
                  ref={captionInputRef}
                  type="text"
                  className="image-block-caption-input"
                  dir="auto"
                  value={captionDraft}
                  placeholder="Write a caption…"
                  aria-label="Image caption"
                  onChange={(event) => setCaptionDraft(event.target.value)}
                  onBlur={commitCaption}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      commitCaption();
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      setCaptionDraft(caption);
                      setEditingCaption(false);
                    }
                  }}
                />
              ) : (
                <p
                  className="image-block-caption"
                  dir="auto"
                  onClick={() => {
                    if (locked) return;
                    setEditingCaption(true);
                    window.requestAnimationFrame(() => captionInputRef.current?.focus());
                  }}
                >
                  {caption}
                </p>
              )}
            </div>
          )}

          {fullscreen && displaySrc && createPortal(
            <div
              className="embed-fullscreen-overlay image-fullscreen-overlay"
              role="dialog"
              aria-modal="true"
              aria-label="Image full screen"
              onClick={() => setFullscreen(false)}
            >
              <div className="image-fullscreen-actions" onClick={(event) => event.stopPropagation()}>
                <button
                  type="button"
                  className="image-fullscreen-btn"
                  aria-label="Copy image"
                  onClick={() => void handleCopyImage()}
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  className="image-fullscreen-btn"
                  aria-label="Download image"
                  onClick={() => void handleDownloadImage()}
                >
                  <Download size={15} />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  className="embed-fullscreen-close image-fullscreen-close-btn"
                  aria-label="Exit full screen"
                  onClick={() => setFullscreen(false)}
                >
                  ✕ Exit
                </button>
              </div>
              <img
                className="media-fullscreen-content"
                src={displaySrc}
                alt={caption || name || ''}
                data-image-url={rawUrl}
                data-image-name={name}
                onClick={(event) => event.stopPropagation()}
              />
            </div>,
            document.body,
          )}
        </div>
      );
    },
  },
)();
