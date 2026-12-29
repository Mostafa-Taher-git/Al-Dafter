import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createReactBlockSpec } from '@blocknote/react';
import {
  Check, ChevronDown, Download, ExternalLink, Eye, FileUp, FolderOpen, HardDrive, LayoutGrid, Link2,
  Maximize2, Minimize2, Rows3, Upload, X,
} from 'lucide-react';
import { MAX_AUTO_SYNC_SIZE } from '../../../shared/asset-limits.js';
import { detectFileFormat, formatFileSize, inspectFileSignature } from '../../../shared/file-signatures.js';
import { api } from '../../api';
import { AssetImage, decodeDataUrlBytes, loadAssetBytes, uploadAsset, uploadBytesAsset } from '../../assets';
import { useMobilePlatform } from '../../viewport';
import { WorkspacePopover } from '../RadixUI';
import { useEditorUI } from './editor-context';
import { getLazyDocumentViewer, hasRegisteredViewer } from './viewers/registry';
import type { DocumentMeta, FileDisplayMode } from './viewers/types';

type AnyEditor = {
  updateBlock: (...args: never[]) => unknown;
  insertBlocks?: (...args: never[]) => unknown;
};

function updateFileProps(editor: AnyEditor, blockId: string, props: Record<string, unknown>): void {
  editor.updateBlock(blockId as never, { props } as never);
}

function parseMeta(raw: string): DocumentMeta {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed as DocumentMeta : {};
  } catch {
    return {};
  }
}

function metaSummaryChips(meta: DocumentMeta, size: number, family: string, isLinkedLocal = false): string[] {
  const chips: string[] = [];
  if (meta.pageCount) chips.push(`${meta.pageCount} ${family === 'illustrator' || family === 'xd' ? 'artboard' : 'page'}${meta.pageCount === 1 ? '' : 's'}`);
  if (meta.slideCount) chips.push(`${meta.slideCount} slide${meta.slideCount === 1 ? '' : 's'}`);
  if (meta.sheetCount) chips.push(`${meta.sheetCount} sheet${meta.sheetCount === 1 ? '' : 's'}`);
  if (meta.width && meta.height) chips.push(`${meta.width}×${meta.height}${meta.colorMode ? ` ${meta.colorMode}` : ''}`);
  if (!chips.length && meta.summary) chips.push(meta.summary);
  const sizeLabel = formatFileSize(size);
  if (sizeLabel) chips.push(sizeLabel);
  if (isLinkedLocal) chips.push('Linked on disk');
  else if (size > MAX_AUTO_SYNC_SIZE) chips.push('Local only');
  return chips;
}

const DISPLAY_MODES: Array<{ id: FileDisplayMode; label: string; description: string }> = [
  { id: 'compact', label: 'Compact', description: 'Single-line file row' },
  { id: 'card', label: 'Card', description: 'Cached thumbnail preview' },
  { id: 'inline', label: 'Inline View', description: 'Interactive in-page viewer' },
];

const FILE_ACCEPT = [
  '.pdf,.docx,.doc,.xlsx,.xls,.pptx,.ppt,.csv,.tsv,.txt,.md,.rtf',
  '.psd,.psb,.ai,.indd,.xd,.eps,.aep,.prproj,.svg,.zip',
  'application/pdf,image/*,audio/*,video/*,text/*',
].join(',');

export const documentFileSpec = createReactBlockSpec(
  {
    type: 'file',
    content: 'none',
    propSchema: {
      url: { default: '' },
      name: { default: '' },
      caption: { default: '' },
      displayMode: { default: '' },
      height: { default: 520 },
      lastPage: { default: 1 },
      fileSize: { default: 0 },
      fileMime: { default: '' },
      previewAssetId: { default: '' },
      metaJson: { default: '' },
      localPath: { default: '' },
    },
  },
  {
    render: ({ block, editor }) => {
      const ui = useEditorUI();
      const isMobile = useMobilePlatform();
      const url = String(block.props.url ?? '');
      const localPath = String(block.props.localPath ?? '');
      const name = String(block.props.name ?? '');
      const caption = String(block.props.caption ?? '');
      const storedMode = String(block.props.displayMode ?? '') as '' | FileDisplayMode;
      const height = Math.max(240, Math.min(1200, Number(block.props.height ?? 520) || 520));
      const lastPage = Math.max(1, Number(block.props.lastPage ?? 1) || 1);
      const fileSize = Math.max(0, Number(block.props.fileSize ?? 0) || 0);
      const fileMime = String(block.props.fileMime ?? '');
      const previewAssetId = String(block.props.previewAssetId ?? '');
      const meta = useMemo(() => parseMeta(String(block.props.metaJson ?? '')), [block.props.metaJson]);

      const [uploading, setUploading] = useState(false);
      const [uploadProgress, setUploadProgress] = useState(0);
      const [uploadTab, setUploadTab] = useState<'upload' | 'local' | 'link'>('upload');
      const [localMissing, setLocalMissing] = useState(false);
      const [linkDraft, setLinkDraft] = useState('');
      const [dragging, setDragging] = useState(false);
      const [fullscreen, setFullscreen] = useState(false);
      const [modeMenuOpen, setModeMenuOpen] = useState(false);
      const [liveHeight, setLiveHeight] = useState<number | null>(null);
      const [inViewport, setInViewport] = useState(false);
      const [notice, setNotice] = useState<string | null>(null);
      const [headerBytes, setHeaderBytes] = useState<Uint8Array | null>(null);
      const [jumpRequest, setJumpRequest] = useState<{ page: number; nonce: number } | null>(null);

      const containerRef = useRef<HTMLDivElement>(null);
      const fileInputRef = useRef<HTMLInputElement>(null);
      const fullscreenModalRef = useRef<HTMLDivElement>(null);
      const previousFocusRef = useRef<HTMLElement | null>(null);
      const liveHeightRef = useRef<number | null>(null);
      const metaRef = useRef<DocumentMeta>(meta);
      metaRef.current = meta;
      const metaJsonRef = useRef(String(block.props.metaJson ?? ''));
      metaJsonRef.current = String(block.props.metaJson ?? '');
      const lastPageRef = useRef(lastPage);
      lastPageRef.current = lastPage;
      const previewRef = useRef(previewAssetId);
      previewRef.current = previewAssetId;

      // Viewport-gate Inline View so opening a page with 10 PDFs never boots 10 engines at once.
      useEffect(() => {
        const el = containerRef.current;
        if (!el || inViewport) return;
        if (typeof IntersectionObserver === 'undefined') { setInViewport(true); return; }
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            setInViewport(true);
            observer.disconnect();
          }
        }, { rootMargin: '200px' });
        observer.observe(el);
        return () => observer.disconnect();
      }, [inViewport, url]);

      const effectiveAssetRef = localPath ? `local:${localPath}` : url;
      const supportsDesktopLocalFiles = typeof api.assets.pickLocalFile === 'function';

      // Inspect leading magic bytes lazily ONLY for linked local files (to detect missing disk files)
      // or when an attached file lacks an identifiable extension / is entering Inline View / Fullscreen.
      // Avoids hydrating multi-MB PDFs/PSDs into mobile WebView RAM while sitting in Card/Compact mode!
      const wantsMagicBytes = Boolean(localPath) || fullscreen || storedMode === 'inline' || (!isMobile && !name.includes('.'));
      useEffect(() => {
        if (!wantsMagicBytes || (!effectiveAssetRef.startsWith('asset:') && !effectiveAssetRef.startsWith('local:'))) {
          if (!localPath) setLocalMissing(false);
          return;
        }
        let cancelled = false;
        void loadAssetBytes(effectiveAssetRef).then((res) => {
          if (cancelled) return;
          if (res) {
            setLocalMissing(false);
            setHeaderBytes(res.bytes.subarray(0, 64));
          } else if (localPath) {
            setLocalMissing(true);
            setHeaderBytes(null);
          }
        }).catch(() => {
          if (!cancelled && localPath) setLocalMissing(true);
        });
        return () => { cancelled = true; };
      }, [effectiveAssetRef, localPath, wantsMagicBytes]);

      const openFullscreen = useCallback((): void => {
        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setFullscreen(true);
      }, []);

      const closeFullscreen = useCallback((): void => {
        setFullscreen(false);
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        window.requestAnimationFrame(() => {
          if (prev && prev.isConnected) prev.focus();
          else containerRef.current?.focus();
        });
      }, []);

      // Accessible modal behavior: make `.app-shell` inert, focus inside modal, trap Tab, and close cleanly on Escape.
      useEffect(() => {
        if (!fullscreen) return;
        const appShell = document.querySelector('.app-shell') as (HTMLElement & { inert?: boolean }) | null;
        if (appShell) {
          appShell.setAttribute('inert', '');
          appShell.inert = true;
        }
        const focusTimer = window.requestAnimationFrame(() => {
          const modalEl = fullscreenModalRef.current;
          if (!modalEl) return;
          const exitBtn = modalEl.querySelector<HTMLElement>('button[aria-label="Exit full screen"]');
          (exitBtn ?? modalEl).focus();
        });
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') {
            if (event.defaultPrevented) return;
            const active = document.activeElement as HTMLElement | null;
            if (active?.closest('.doc-pdf-searchbar')) return;
            event.preventDefault();
            closeFullscreen();
            return;
          }
          if (event.key === 'Tab') {
            const modalEl = fullscreenModalRef.current;
            if (!modalEl) return;
            const focusables = Array.from(
              modalEl.querySelectorAll<HTMLElement>(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
              ),
            ).filter((el) => el.offsetParent !== null);
            if (focusables.length === 0) {
              event.preventDefault();
              modalEl.focus();
              return;
            }
            const first = focusables[0]!;
            const last = focusables[focusables.length - 1]!;
            const current = document.activeElement as HTMLElement | null;
            if (event.shiftKey) {
              if (!current || current === first || !modalEl.contains(current)) {
                event.preventDefault();
                last.focus();
              }
            } else if (!current || current === last || !modalEl.contains(current)) {
              event.preventDefault();
              first.focus();
            }
          }
        };
        document.addEventListener('keydown', onKey);
        return () => {
          window.cancelAnimationFrame(focusTimer);
          document.removeEventListener('keydown', onKey);
          if (appShell) {
            appShell.removeAttribute('inert');
            appShell.inert = false;
          }
        };
      }, [closeFullscreen, fullscreen]);

      const format = useMemo(
        () => detectFileFormat(name || localPath || url, fileMime, headerBytes),
        [name, localPath, url, fileMime, headerBytes],
      );
      const isLocalAsset = Boolean(localPath && !localMissing) || url.startsWith('asset:') || url.startsWith('data:');
      const LazyViewer = getLazyDocumentViewer(format.family);
      const canInlineView = Boolean(LazyViewer) && isLocalAsset && (Boolean(localPath) || !fileSize || fileSize <= format.maxPreviewBytes);

      const effectiveMode: FileDisplayMode = useMemo(() => {
        if (storedMode === 'compact' || storedMode === 'card' || storedMode === 'inline') {
          if (storedMode === 'inline' && !canInlineView) return isLocalAsset ? 'card' : 'compact';
          return storedMode;
        }
        if (!isLocalAsset) return 'compact';
        if (isMobile) return format.defaultMobileMode;
        if (format.defaultDesktopMode === 'inline' && canInlineView) return 'inline';
        return format.defaultDesktopMode === 'inline' ? 'card' : format.defaultDesktopMode;
      }, [storedMode, canInlineView, isLocalAsset, isMobile, format.defaultDesktopMode, format.defaultMobileMode]);

      const setMode = (next: FileDisplayMode): void => {
        setModeMenuOpen(false);
        updateFileProps(editor, block.id, { displayMode: next });
      };

      const showBriefNotice = useCallback((message: string): void => {
        setNotice(message);
        window.setTimeout(() => setNotice((curr) => curr === message ? null : curr), 3200);
      }, []);

      const handleFileUpload = async (file: File): Promise<void> => {
        if (uploading) return;
        setUploading(true);
        setUploadProgress(0);
        try {
          const headBuf = new Uint8Array(await file.slice(0, 64).arrayBuffer());
          setHeaderBytes(headBuf);
          const detected = detectFileFormat(file.name, file.type, headBuf);
          const sig = inspectFileSignature(headBuf);
          const initialMeta: DocumentMeta = sig.psdHeader
            ? {
              width: sig.psdHeader.width,
              height: sig.psdHeader.height,
              colorMode: sig.psdHeader.colorMode,
              depth: sig.psdHeader.depth,
            }
            : {};
          const assetRef = await uploadAsset(file, {
            onProgress: (loaded, total) => setUploadProgress(Math.round((loaded / Math.max(1, total)) * 100)),
          });
          const defaultMode: FileDisplayMode = isMobile
            ? detected.defaultMobileMode
            : (detected.defaultDesktopMode === 'inline' && hasRegisteredViewer(detected.family) ? 'inline' : detected.defaultDesktopMode === 'inline' ? 'card' : detected.defaultDesktopMode);
          updateFileProps(editor, block.id, {
            url: assetRef,
            localPath: '',
            name: file.name,
            fileSize: file.size,
            fileMime: file.type || '',
            displayMode: defaultMode,
            lastPage: 1,
            previewAssetId: '',
            metaJson: Object.keys(initialMeta).length > 0 ? JSON.stringify(initialMeta) : '',
          });
        } catch (error) {
          ui.onError?.(error instanceof Error ? error.message : String(error));
        } finally {
          setUploading(false);
          setUploadProgress(0);
        }
      };

      const handlePickLocalFile = async (): Promise<void> => {
        if (!api.assets.pickLocalFile) return;
        try {
          const picked = await api.assets.pickLocalFile();
          if (!picked) return;
          const head = picked.headBytes;
          setHeaderBytes(head);
          setLocalMissing(false);
          const detected = detectFileFormat(picked.name, '', head);
          const sig = inspectFileSignature(head);
          const initialMeta: DocumentMeta = sig.psdHeader
            ? {
              width: sig.psdHeader.width,
              height: sig.psdHeader.height,
              colorMode: sig.psdHeader.colorMode,
              depth: sig.psdHeader.depth,
            }
            : {};
          const defaultMode: FileDisplayMode = detected.defaultDesktopMode === 'inline' && hasRegisteredViewer(detected.family)
            ? 'inline'
            : detected.defaultDesktopMode === 'inline' ? 'card' : detected.defaultDesktopMode;
          updateFileProps(editor, block.id, {
            url: '',
            localPath: picked.localPath,
            name: picked.name,
            fileSize: picked.size,
            fileMime: '',
            displayMode: defaultMode,
            lastPage: 1,
            previewAssetId: '',
            metaJson: Object.keys(initialMeta).length > 0 ? JSON.stringify(initialMeta) : '',
          });
        } catch (error) {
          ui.onError?.(error instanceof Error ? error.message : String(error));
        }
      };

      const handleLinkSubmit = (event: React.FormEvent): void => {
        event.preventDefault();
        const trimmed = linkDraft.trim();
        if (!/^https?:\/\//i.test(trimmed)) {
          ui.onError?.('Enter a valid http:// or https:// file link.');
          return;
        }
        const inferredName = trimmed.split(/[?#]/)[0]?.split('/').pop() || 'Linked file';
        updateFileProps(editor, block.id, {
          url: trimmed,
          name: decodeURIComponent(inferredName),
          fileSize: 0,
          fileMime: '',
          displayMode: 'compact',
          previewAssetId: '',
          metaJson: '',
        });
      };

      const handleDownload = async (): Promise<void> => {
        try {
          const filename = (name.trim() || (localPath ? localPath.split(/[\\/]/).pop() : '') || 'download').trim() || 'download';
          const triggerBlobDownload = (blob: Blob): void => {
            const blobUrl = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = blobUrl;
            anchor.download = filename;
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
            showBriefNotice(`Downloaded "${filename}".`);
          };
          if (effectiveAssetRef.startsWith('asset:') || effectiveAssetRef.startsWith('local:')) {
            const binary = await loadAssetBytes(effectiveAssetRef);
            if (!binary) throw new Error('The file is not available on this device yet.');
            const copy = new Uint8Array(binary.bytes.byteLength);
            copy.set(binary.bytes);
            triggerBlobDownload(new Blob([copy], { type: binary.mime || fileMime || 'application/octet-stream' }));
            return;
          }
          if (url.startsWith('data:')) {
            const decoded = decodeDataUrlBytes(url);
            if (!decoded) throw new Error('The embedded file could not be decoded.');
            const copy = new Uint8Array(decoded.bytes.byteLength);
            copy.set(decoded.bytes);
            triggerBlobDownload(new Blob([copy], { type: decoded.mime || fileMime || 'application/octet-stream' }));
            return;
          }
          if (/^https?:\/\//i.test(url)) {
            if (typeof api.openExternal === 'function') {
              await api.openExternal(url);
            } else {
              window.open(url, '_blank', 'noopener,noreferrer');
            }
            return;
          }
          throw new Error('The file is not available to download.');
        } catch (error) {
          ui.onError?.(error instanceof Error ? error.message : String(error));
        }
      };

      const canOpenInApp = Boolean(
        ((url.startsWith('asset:') && typeof api.assets.openInApp === 'function')
          || (localPath && !localMissing && typeof api.assets.openLocalFile === 'function'))
        && format.safeToOpenInApp,
      );

      const handleOpenInApp = async (): Promise<void> => {
        if (!canOpenInApp) return;
        try {
          if (localPath && api.assets.openLocalFile) {
            await api.assets.openLocalFile(localPath);
            showBriefNotice('Opened linked file in your system app.');
            return;
          }
          if (url.startsWith('asset:') && api.assets.openInApp) {
            const assetId = url.slice('asset:'.length);
            await api.assets.openInApp(assetId, name || `file.${format.extension || 'bin'}`);
            showBriefNotice('Opened read-only preview copy in your system app.');
          }
        } catch (error) {
          ui.onError?.(error instanceof Error ? error.message : String(error));
        }
      };

      const handleMetaUpdate = useCallback((next: DocumentMeta): void => {
        const merged = { ...metaRef.current, ...next };
        const serialized = JSON.stringify(merged);
        if (serialized === metaJsonRef.current) return;
        metaJsonRef.current = serialized;
        updateFileProps(editor, block.id, { metaJson: serialized });
      }, [block.id, editor]);

      const handlePageChange = useCallback((page: number): void => {
        if (page === lastPageRef.current) return;
        lastPageRef.current = page;
        updateFileProps(editor, block.id, { lastPage: page });
      }, [block.id, editor]);

      const handleViewerError = useCallback((message: string): void => {
        setNotice(message);
      }, []);

      const handleThumbnail = useCallback((blob: Blob): void => {
        if (previewRef.current) return;
        void blob.arrayBuffer().then((buf) => uploadBytesAsset(new Uint8Array(buf), blob.type || 'image/webp'))
          .then((assetRef) => {
            if (!previewRef.current) updateFileProps(editor, block.id, { previewAssetId: assetRef });
          })
          .catch(() => undefined);
      }, [block.id, editor]);

      const startResizeHeight = (event: React.PointerEvent<HTMLDivElement>): void => {
        event.preventDefault();
        event.stopPropagation();
        const startY = event.clientY;
        const startH = liveHeight ?? height;
        const move = (moveEvent: PointerEvent): void => {
          const next = Math.max(260, Math.min(1100, Math.round(startH + (moveEvent.clientY - startY))));
          liveHeightRef.current = next;
          setLiveHeight(next);
        };
        const finish = (): void => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', finish, true);
          if (liveHeightRef.current) updateFileProps(editor, block.id, { height: liveHeightRef.current });
          liveHeightRef.current = null;
          setLiveHeight(null);
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', finish, true);
      };

      const chips = metaSummaryChips(meta, fileSize, format.family, Boolean(localPath));
      const displayName = name || (localPath ? localPath.split(/[\\/]/).pop() : '') || (url.startsWith('http') ? url : 'Untitled file');
      const activeHeight = liveHeight ?? height;

      // Deep-link listener: `#page=<pageId>&block=<blockId>&pdfPage=<N>` scrolls to & jumps this document viewer.
      useEffect(() => {
        if (!url && !localPath) return;
        const applyJump = (detail: { blockId?: string; page?: number; ts?: number } | undefined): void => {
          if (!detail || detail.blockId !== block.id || typeof detail.page !== 'number' || detail.page < 1) return;
          if (detail.ts && Date.now() - detail.ts > 6000) return;
          const targetPage = Math.round(detail.page);
          setInViewport(true);
          setJumpRequest({ page: targetPage, nonce: Date.now() + Math.random() });
          updateFileProps(editor, block.id, { lastPage: targetPage });
          containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          if (effectiveMode !== 'inline') {
            if (canInlineView) openFullscreen();
          }
          const win = window as unknown as { __alDafterPendingDocJump?: { blockId?: string } };
          if (win.__alDafterPendingDocJump?.blockId === block.id) delete win.__alDafterPendingDocJump;
        };
        const pending = (window as unknown as { __alDafterPendingDocJump?: { blockId?: string; page?: number; ts?: number } }).__alDafterPendingDocJump;
        if (pending?.blockId === block.id) applyJump(pending);
        const onJump = (event: Event): void => applyJump((event as CustomEvent<{ blockId?: string; page?: number; ts?: number }>).detail);
        window.addEventListener('al-dafter:jump-document-page', onJump);
        return () => window.removeEventListener('al-dafter:jump-document-page', onJump);
      }, [block.id, canInlineView, editor, effectiveMode, localPath, url]);

      const handleCopyPageLink = useCallback((pageNum: number): void => {
        const hash = `#page=${encodeURIComponent(ui.pageId)}&block=${encodeURIComponent(block.id)}&pdfPage=${pageNum}`;
        const fullLink = `${window.location.origin}${window.location.pathname}${hash}`;
        void navigator.clipboard?.writeText(fullLink).catch(() => undefined);
        showBriefNotice(`Copied link to page ${pageNum}.`);
      }, [block.id, showBriefNotice, ui.pageId]);

      const handleInsertQuoteToPage = useCallback((quote: string, pageNum: number, note?: string): void => {
        const cleanQuote = quote.trim();
        if (!cleanQuote) return;
        const hash = `#page=${encodeURIComponent(ui.pageId)}&block=${encodeURIComponent(block.id)}&pdfPage=${pageNum}`;
        const label = `${displayName} · p. ${pageNum}`;
        const content: Array<Record<string, unknown>> = [
          { type: 'text', text: `"${cleanQuote}" `, styles: {} },
          { type: 'link', href: hash, content: [{ type: 'text', text: `(${label})`, styles: { italic: true } }] },
        ];
        if (note?.trim()) {
          content.push({ type: 'text', text: ` — ${note.trim()}`, styles: {} });
        }
        try {
          editor.insertBlocks?.([{ type: 'quote', content }] as never, block.id as never, 'after' as never);
          showBriefNotice(`Inserted quote from page ${pageNum} into page.`);
        } catch (err) {
          ui.onError?.(err instanceof Error ? err.message : 'Could not insert quote into page.');
        }
      }, [block.id, displayName, editor, showBriefNotice, ui]);

      // Empty upload state (when no file is attached yet).
      if (!url && !localPath) {
        return (
          <div
            ref={containerRef}
            className={`doc-file-empty${dragging ? ' is-dragging' : ''}`}
            contentEditable={false}
            onMouseDown={(e) => e.stopPropagation()}
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleFileUpload(file);
            }}
          >
            <div className="doc-file-empty-tabs" role="tablist" aria-label="Attach file source">
              <button type="button" role="tab" aria-selected={uploadTab === 'upload'} className={uploadTab === 'upload' ? 'is-active' : ''} onClick={() => setUploadTab('upload')}>
                <Upload size={13} />Upload file
              </button>
              {supportsDesktopLocalFiles && (
                <button type="button" role="tab" aria-selected={uploadTab === 'local'} className={uploadTab === 'local' ? 'is-active' : ''} onClick={() => setUploadTab('local')}>
                  <HardDrive size={13} />Link local file
                </button>
              )}
              <button type="button" role="tab" aria-selected={uploadTab === 'link'} className={uploadTab === 'link' ? 'is-active' : ''} onClick={() => setUploadTab('link')}>
                <Link2 size={13} />Embed link
              </button>
            </div>
            {uploadTab === 'upload' ? (
              <div className="doc-file-empty-body">
                <FileUp size={20} aria-hidden="true" />
                <div>
                  <strong>{uploading ? `Uploading… ${uploadProgress}%` : 'Drop a PDF, Office, Adobe, or any file'}</strong>
                  <span>Stored locally inside your vault (up to 100 MB) · Offline ready</span>
                </div>
                <button type="button" className="secondary-button small" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                  Choose file
                </button>
              </div>
            ) : uploadTab === 'local' ? (
              <div className="doc-file-empty-body">
                <HardDrive size={20} aria-hidden="true" />
                <div>
                  <strong>Link a file directly from your hard drive</strong>
                  <span>Ideal for large .psd, .aep, .prproj, or .pdf files · Zero vault bloat</span>
                </div>
                <button type="button" className="secondary-button small" onClick={() => void handlePickLocalFile()}>
                  <FolderOpen size={13} /> Browse disk
                </button>
              </div>
            ) : (
              <form className="doc-file-link-form" onSubmit={handleLinkSubmit}>
                <input
                  value={linkDraft}
                  onChange={(e) => setLinkDraft(e.target.value)}
                  placeholder="Paste file link (https://…)"
                  aria-label="File link URL"
                  dir="ltr"
                />
                <button type="submit" className="secondary-button small">Attach</button>
              </form>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept={FILE_ACCEPT}
              className="visually-hidden"
              aria-label="Choose document or file"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleFileUpload(file);
              }}
            />
          </div>
        );
      }

      const handleModeMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]:not([disabled])'));
        if (items.length === 0) return;
        const idx = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          items[(idx + 1 + items.length) % items.length]?.focus();
        } else if (event.key === 'ArrowUp') {
          event.preventDefault();
          items[(idx - 1 + items.length) % items.length]?.focus();
        } else if (event.key === 'Home') {
          event.preventDefault();
          items[0]?.focus();
        } else if (event.key === 'End') {
          event.preventDefault();
          items[items.length - 1]?.focus();
        }
      };

      const modeSwitcher = (
        <WorkspacePopover
          open={modeMenuOpen}
          onOpenChange={setModeMenuOpen}
          className="doc-mode-menu"
          role="menu"
          ariaLabel="Display mode"
          side="bottom"
          align="end"
          trigger={
            <button type="button" className="doc-mode-trigger" aria-label="Change display mode" aria-expanded={modeMenuOpen}>
              {effectiveMode === 'compact' ? <Rows3 size={13} /> : effectiveMode === 'card' ? <LayoutGrid size={13} /> : <Eye size={13} />}
              <span>{DISPLAY_MODES.find((item) => item.id === effectiveMode)?.label}</span>
              <ChevronDown size={12} />
            </button>
          }
        >
          <div onKeyDown={handleModeMenuKeyDown}>
            {DISPLAY_MODES.map((mode) => {
              const disabled = mode.id === 'inline' && !canInlineView;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={effectiveMode === mode.id}
                  disabled={disabled}
                  className={`doc-mode-option${effectiveMode === mode.id ? ' is-selected' : ''}`}
                  onClick={() => setMode(mode.id)}
                >
                  <div>
                    <strong>{mode.label}</strong>
                    <span>{disabled ? 'Preview available in Card or system app' : mode.description}</span>
                  </div>
                  {effectiveMode === mode.id && <Check size={13} />}
                </button>
              );
            })}
          </div>
        </WorkspacePopover>
      );

      const viewerBody = (isFull: boolean): React.ReactElement | null => {
        if (!LazyViewer) return null;
        return (
          <Suspense fallback={<div className="doc-viewer-status">Loading {format.label} viewer…</div>}>
            <LazyViewer
              blockId={block.id}
              assetUrl={effectiveAssetRef}
              name={displayName}
              mime={fileMime}
              format={format}
              size={fileSize}
              height={activeHeight}
              initialPage={lastPage}
              fullscreen={isFull}
              meta={meta}
              jumpRequest={jumpRequest}
              onPageChange={handlePageChange}
              onMeta={handleMetaUpdate}
              onThumbnail={handleThumbnail}
              onInsertQuoteToPage={handleInsertQuoteToPage}
              onCopyPageLink={handleCopyPageLink}
              onError={handleViewerError}
            />
          </Suspense>
        );
      };

      const isRemoteLink = /^https?:\/\//i.test(url) && !localPath;

      return (
        <div ref={containerRef} tabIndex={-1} className={`doc-file-block is-${effectiveMode}`} data-file-family={format.family} data-block-id={block.id} contentEditable={false}>
          {effectiveMode === 'compact' && (
            <div className="doc-file-compact" onMouseDown={(e) => e.stopPropagation()}>
              <span className="doc-format-badge" style={{ '--doc-accent': format.accent } as React.CSSProperties}>{format.badge}</span>
              <div className="doc-file-compact-main" onClick={() => canInlineView ? openFullscreen() : void handleDownload()}>
                <strong dir="auto">{displayName}</strong>
                {chips.length > 0 && <span className="doc-file-chips">{chips.join(' · ')}</span>}
              </div>
              <div className="doc-file-compact-actions">
                {modeSwitcher}
                {canInlineView && (
                  <button type="button" className="icon-button small" aria-label="Open full screen" title="Full screen" onClick={openFullscreen}>
                    <Maximize2 size={14} />
                  </button>
                )}
                {canOpenInApp && (
                  <button type="button" className="icon-button small" aria-label="Open in system app" title="Open in system app (read-only copy)" onClick={() => void handleOpenInApp()}>
                    <ExternalLink size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={isRemoteLink ? 'Open external link' : 'Download file'}
                  title={isRemoteLink ? 'Open link in browser' : 'Download'}
                  onClick={() => void handleDownload()}
                >
                  {isRemoteLink ? <ExternalLink size={14} /> : <Download size={14} />}
                </button>
              </div>
            </div>
          )}

          {effectiveMode === 'card' && (
            <div className="doc-file-card">
              <button
                type="button"
                className="doc-file-card-preview"
                onClick={() => canInlineView ? openFullscreen() : (canOpenInApp ? void handleOpenInApp() : void handleDownload())}
                aria-label={`Open ${displayName}`}
              >
                {previewAssetId ? (
                  <AssetImage reference={previewAssetId} className="doc-file-card-thumb" alt={displayName} />
                ) : (
                  <div className="doc-file-card-poster">
                    <span className="doc-format-badge is-large" style={{ '--doc-accent': format.accent } as React.CSSProperties}>{format.badge}</span>
                    <span className="doc-file-card-label">{format.label}</span>
                  </div>
                )}
                <span className="doc-file-card-pill">
                  <span className="doc-format-dot" style={{ background: format.accent }} />
                  {format.badge}{chips.length > 0 ? ` · ${chips[0]}` : ''}
                </span>
              </button>
              <div className="doc-file-card-footer" onMouseDown={(e) => e.stopPropagation()}>
                <span className="doc-format-badge" style={{ '--doc-accent': format.accent } as React.CSSProperties}>{format.badge}</span>
                <div className="doc-file-card-info">
                  <strong dir="auto">{displayName}</strong>
                  <span>{chips.length > 0 ? chips.join(' · ') : format.label}</span>
                </div>
                <div className="doc-file-card-actions">
                  {canInlineView && (
                    <button type="button" className="doc-pill-btn" onClick={openFullscreen}>
                      <Maximize2 size={12} /><span>Open</span>
                    </button>
                  )}
                  {modeSwitcher}
                  {canOpenInApp && (
                    <button type="button" className="icon-button small" aria-label="Open in system app" title="Open in system app (read-only copy)" onClick={() => void handleOpenInApp()}>
                      <ExternalLink size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={isRemoteLink ? 'Open external link' : 'Download file'}
                    title={isRemoteLink ? 'Open link in browser' : 'Download'}
                    onClick={() => void handleDownload()}
                  >
                    {isRemoteLink ? <ExternalLink size={14} /> : <Download size={14} />}
                  </button>
                </div>
              </div>
            </div>
          )}

          {effectiveMode === 'inline' && (
            <div className="doc-file-inline">
              <div className="doc-file-inline-header" onMouseDown={(e) => e.stopPropagation()}>
                <span className="doc-format-badge" style={{ '--doc-accent': format.accent } as React.CSSProperties}>{format.badge}</span>
                <div className="doc-file-inline-title">
                  <strong dir="auto">{displayName}</strong>
                  {chips.length > 0 && <span>{chips.join(' · ')}</span>}
                </div>
                <div className="doc-file-inline-actions">
                  {modeSwitcher}
                  <button type="button" className="icon-button small" aria-label="Open full screen" title="Full screen" onClick={openFullscreen}>
                    <Maximize2 size={14} />
                  </button>
                  {canOpenInApp && (
                    <button type="button" className="icon-button small" aria-label="Open in system app" title="Open in system app (read-only copy)" onClick={() => void handleOpenInApp()}>
                      <ExternalLink size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={isRemoteLink ? 'Open external link' : 'Download file'}
                    title={isRemoteLink ? 'Open link in browser' : 'Download'}
                    onClick={() => void handleDownload()}
                  >
                    {isRemoteLink ? <ExternalLink size={14} /> : <Download size={14} />}
                  </button>
                </div>
              </div>
              <div className="doc-file-inline-stage">
                {inViewport ? viewerBody(false) : (
                  <div className="doc-viewer-status" style={{ height: `${Math.max(240, activeHeight - 42)}px` }}>
                    Scroll into view to load {format.label}…
                  </div>
                )}
              </div>
              <div
                className="doc-resize-handle"
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize document preview height"
                title="Drag to resize height"
                onPointerDown={startResizeHeight}
              >
                <span />
              </div>
            </div>
          )}

          {localPath && localMissing && (
            <div className="doc-linked-missing-banner" role="status" onMouseDown={(e) => e.stopPropagation()}>
              <HardDrive size={13} aria-hidden="true" />
              <span>Linked on another device or moved on disk{previewAssetId ? ' · Showing cached preview' : ''}.</span>
              {supportsDesktopLocalFiles && (
                <button type="button" className="doc-pill-btn is-primary" onClick={() => void handlePickLocalFile()}>
                  Relink file
                </button>
              )}
            </div>
          )}
          {notice && <div className="doc-file-notice" role="status">{notice}</div>}
          {caption && <div className="doc-file-caption" dir="auto">{caption}</div>}

          {fullscreen && createPortal(
            <div
              className="doc-fullscreen-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label={displayName}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div ref={fullscreenModalRef} tabIndex={-1} className="doc-fullscreen-modal">
                <header className="doc-fullscreen-header">
                  <div className="doc-fullscreen-title">
                    <span className="doc-format-badge" style={{ '--doc-accent': format.accent } as React.CSSProperties}>{format.badge}</span>
                    <strong dir="auto">{displayName}</strong>
                    {chips.length > 0 && <span className="doc-file-chips">{chips.join(' · ')}</span>}
                    {notice && <span className="doc-file-notice" role="status">{notice}</span>}
                  </div>
                  <div className="doc-fullscreen-actions">
                    {canOpenInApp && (
                      <button type="button" className="doc-pill-btn" onClick={() => void handleOpenInApp()}>
                        <ExternalLink size={13} /><span>Open in app</span>
                      </button>
                    )}
                    <button type="button" className="doc-pill-btn" onClick={() => void handleDownload()}>
                      {isRemoteLink ? <ExternalLink size={13} /> : <Download size={13} />}
                      <span>{isRemoteLink ? 'Open link' : 'Download'}</span>
                    </button>
                    <button type="button" className={isMobile ? 'icon-button doc-fullscreen-exit-btn' : 'doc-pill-btn doc-fullscreen-exit-btn'} aria-label="Exit full screen" title="Exit full screen (Esc)" onClick={closeFullscreen}>
                      {isMobile ? <X size={18} /> : <><Minimize2 size={14} /><span>Exit full screen</span></>}
                    </button>
                  </div>
                </header>
                <div className="doc-fullscreen-body">
                  {viewerBody(true)}
                </div>
              </div>
            </div>,
            document.body,
          )}
        </div>
      );
    },
  },
)();
