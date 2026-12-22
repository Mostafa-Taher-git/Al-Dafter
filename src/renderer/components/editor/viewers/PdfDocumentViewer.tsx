import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark, ChevronLeft, ChevronRight, Highlighter, Link2, Minus, PanelLeft, Plus, Quote, RotateCw, Search, Trash2, X,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist/types/src/display/api';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { loadAssetBytes } from '../../../assets';
import { useTouchGestures } from '../../../hooks/useTouchGestures';
import { useMobilePlatform } from '../../../viewport';
import type { DocumentViewerProps, PdfAnnotation, PdfHighlightColor } from './types';

const HIGHLIGHT_COLORS: ReadonlyArray<{ id: PdfHighlightColor; label: string; swatch: string }> = [
  { id: 'yellow', label: 'Yellow', swatch: '#facc15' },
  { id: 'blue', label: 'Blue', swatch: '#60a5fa' },
  { id: 'green', label: 'Green', swatch: '#4ade80' },
  { id: 'pink', label: 'Pink', swatch: '#f472b6' },
];

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface SearchOccurrence {
  page: number;
  indexOnPage: number;
}

function PdfThumb({ doc, pageNumber, active, onSelect }: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  active: boolean;
  onSelect: (page: number) => void;
}): React.ReactElement {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(pageNumber <= 6);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '120px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    void doc.getPage(pageNumber).then((page) => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const base = page.getViewport({ scale: 1 });
      const scale = 112 / Math.max(1, base.width);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderTask = page.render({ canvasContext: ctx, canvas, viewport });
      return renderTask.promise.catch(() => undefined);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
      try { renderTask?.cancel(); } catch { /* ignore */ }
    };
  }, [doc, pageNumber, visible]);

  return (
    <button
      ref={wrapRef}
      type="button"
      className={`pdf-thumb-item${active ? ' is-active' : ''}`}
      onClick={() => onSelect(pageNumber)}
      aria-label={`Go to page ${pageNumber}`}
      aria-current={active ? 'page' : undefined}
    >
      <canvas ref={canvasRef} />
      <span>{pageNumber}</span>
    </button>
  );
}

export default function PdfDocumentViewer({
  assetUrl, format, height, initialPage, fullscreen, meta, jumpRequest, onPageChange, onMeta, onThumbnail, onInsertQuoteToPage, onCopyPageLink, onError,
}: DocumentViewerProps): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(() => Math.max(1, initialPage || 1));
  const [pageInput, setPageInput] = useState(() => String(Math.max(1, initialPage || 1)));
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [rotation, setRotation] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showThumbs, setShowThumbs] = useState(false);
  const [showAnnotations, setShowAnnotations] = useState(false);
  const [selectedText, setSelectedText] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [highlightColor, setHighlightColor] = useState<PdfHighlightColor>('yellow');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [occurrences, setOccurrences] = useState<SearchOccurrence[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const annotations: PdfAnnotation[] = Array.isArray(meta.annotations) ? meta.annotations : [];

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchToggleRef = useRef<HTMLButtonElement>(null);
  const thumbCapturedRef = useRef(false);
  const callbacksRef = useRef({ onMeta, onError, onThumbnail, onPageChange });
  callbacksRef.current = { onMeta, onError, onThumbnail, onPageChange };
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;
  const [stageWidth, setStageWidth] = useState(640);

  // Track stage width for crisp Fit-Width rendering.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = (): void => {
      const next = Math.max(240, Math.round(el.clientWidth - (isMobile ? 20 : 40)));
      setStageWidth((prev) => Math.abs(prev - next) > 8 ? next : prev);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isMobile, showThumbs, fullscreen]);

  // Load PDF binary cleanly and destroy loading task / worker resources on unmount/change.
  useEffect(() => {
    let cancelled = false;
    let loadingTask: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    thumbCapturedRef.current = false;
    setLoading(true);
    setLoadError(null);
    setPdfDoc(null);

    void (async () => {
      try {
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error('This document is not available on this device yet.');
        }
        if (asset.partial) {
          throw new Error(`This linked file (${formatFileSize(asset.size)}) is too large for inline preview. Click "Open in app" to open it in your native PDF reader.`);
        }
        loadingTask = pdfjsLib.getDocument({
          data: asset.bytes.slice(),
          useSystemFonts: true,
        });
        const loadedDoc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        const total = loadedDoc.numPages;
        setPdfDoc(loadedDoc);
        setNumPages(total);
        const clamped = Math.max(1, Math.min(total, initialPageRef.current || 1));
        setPageNumber(clamped);
        setPageInput(String(clamped));
        callbacksRef.current.onMeta({ pageCount: total });
      } catch (err) {
        if (cancelled) return;
        const message = format.family === 'illustrator'
          ? 'This Illustrator file was saved without PDF compatibility. Open it in Illustrator or download it.'
          : (err instanceof Error ? err.message : 'Could not render this PDF document.');
        setLoadError(message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (loadingTask) void loadingTask.destroy().catch(() => undefined);
    };
  }, [assetUrl, format.family]);

  const goToPage = useCallback((next: number): void => {
    if (numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, Math.round(next)));
    setPageInput(String(clamped));
    if (clamped === pageNumber) return;
    setPageNumber(clamped);
    setSelectedText('');
    callbacksRef.current.onPageChange(clamped);
  }, [numPages, pageNumber]);

  // Honor external deep-link jumps (`#page=<id>&block=<id>&pdfPage=<N>`).
  useEffect(() => {
    if (!jumpRequest || numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, Math.round(jumpRequest.page)));
    setPageNumber(clamped);
    setPageInput(String(clamped));
  }, [jumpRequest, numPages]);

  const addAnnotation = (quoteText: string, noteText?: string): void => {
    const cleanQuote = quoteText.trim();
    const cleanNote = noteText?.trim() || undefined;
    if (!cleanQuote && !cleanNote) return;
    const nextItem: PdfAnnotation = {
      id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      page: pageNumber,
      quote: cleanQuote || `Page ${pageNumber} bookmark`,
      note: cleanNote,
      color: highlightColor,
      createdAt: new Date().toISOString(),
    };
    callbacksRef.current.onMeta({ annotations: [...annotations, nextItem] });
    setSelectedText('');
    setDraftNote('');
    window.getSelection()?.removeAllRanges();
  };

  const deleteAnnotation = (id: string): void => {
    callbacksRef.current.onMeta({ annotations: annotations.filter((item) => item.id !== id) });
  };

  const captureTextSelection = useCallback((): void => {
    const sel = window.getSelection();
    const textLayerEl = textLayerRef.current;
    if (!sel || sel.isCollapsed || !textLayerEl) {
      setSelectedText('');
      return;
    }
    const anchorInLayer = sel.anchorNode && textLayerEl.contains(sel.anchorNode);
    const focusInLayer = sel.focusNode && textLayerEl.contains(sel.focusNode);
    if (!anchorInLayer && !focusInLayer) {
      setSelectedText('');
      return;
    }
    const picked = sel.toString().replace(/\s+/g, ' ').trim().slice(0, 600);
    setSelectedText(picked);
  }, []);

  // Sync touch text selection via document `selectionchange` (mobile browsers don't fire mouseup on touch handles).
  useEffect(() => {
    if (!isMobile) return;
    const onSelectionChange = (): void => { captureTextSelection(); };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [captureTextSelection, isMobile]);

  // Layered Escape / Android Back: close Notes drawer before closing Fullscreen modal.
  useEffect(() => {
    if (!showAnnotations) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setShowAnnotations(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [showAnnotations]);

  // Native multi-touch gestures: pinch-to-zoom, double-tap zoom, and horizontal page swipe.
  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  useTouchGestures({
    ref: stageRef,
    enabled: isMobile || fullscreen,
    zoom: zoom === 'fit' ? 1 : zoom,
    minZoom: 0.5,
    maxZoom: 3,
    onZoomChange: (next) => setZoom(next <= 1.02 ? 'fit' : next),
    onDoubleTap: () => setZoom((z) => (z === 'fit' || z < 1.2 ? 2 : 'fit')),
    onPanDelta: (dx, dy) => {
      const stage = stageRef.current;
      if (!stage) return;
      stage.scrollLeft -= dx;
      stage.scrollTop -= dy;
    },
    onSwipeLeft: () => goToPage(pageNumber + (isRtl ? -1 : 1)),
    onSwipeRight: () => goToPage(pageNumber + (isRtl ? 1 : -1)),
  });

  // Render active page canvas + selectable TextLayer (supports copy + RTL + search highlight).
  useEffect(() => {
    if (!pdfDoc || pageNumber < 1 || pageNumber > pdfDoc.numPages) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayerInstance: { render: () => Promise<void>; cancel: () => void } | null = null;

    void pdfDoc.getPage(pageNumber).then(async (page) => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const textLayerEl = textLayerRef.current;
      if (!canvas) return;

      const unscaled = page.getViewport({ scale: 1, rotation });
      const effectiveScale = zoom === 'fit'
        ? Math.max(0.4, Math.min(2.2, stageWidth / Math.max(1, unscaled.width)))
        : zoom;
      const cssViewport = page.getViewport({ scale: effectiveScale, rotation });
      const dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2);
      const renderViewport = page.getViewport({ scale: effectiveScale * dpr, rotation });

      canvas.width = Math.max(1, Math.round(renderViewport.width));
      canvas.height = Math.max(1, Math.round(renderViewport.height));
      canvas.style.width = `${Math.round(cssViewport.width)}px`;
      canvas.style.height = `${Math.round(cssViewport.height)}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      renderTask = page.render({ canvasContext: ctx, canvas, viewport: renderViewport });
      await renderTask.promise;
      if (cancelled) return;

      // Capture lightweight page-1 thumbnail once for Card mode caching.
      if (pageNumber === 1 && !thumbCapturedRef.current && callbacksRef.current.onThumbnail) {
        thumbCapturedRef.current = true;
        try {
          const thumbWidth = Math.min(480, canvas.width);
          const thumbHeight = Math.max(1, Math.round((canvas.height / Math.max(1, canvas.width)) * thumbWidth));
          const thumbCanvas = document.createElement('canvas');
          thumbCanvas.width = thumbWidth;
          thumbCanvas.height = thumbHeight;
          const tctx = thumbCanvas.getContext('2d');
          if (tctx) {
            tctx.fillStyle = '#ffffff';
            tctx.fillRect(0, 0, thumbWidth, thumbHeight);
            tctx.drawImage(canvas, 0, 0, thumbWidth, thumbHeight);
            thumbCanvas.toBlob((blob) => { if (blob && !cancelled) callbacksRef.current.onThumbnail?.(blob); }, 'image/webp', 0.8);
          }
        } catch { /* non-fatal thumbnail cache */ }
      }

      // Build selectable Text Layer over the rendered canvas.
      if (textLayerEl) {
        textLayerEl.innerHTML = '';
        textLayerEl.style.width = `${Math.round(cssViewport.width)}px`;
        textLayerEl.style.height = `${Math.round(cssViewport.height)}px`;
        textLayerEl.style.setProperty('--scale-factor', String(effectiveScale));
        try {
          const textContent = await page.getTextContent();
          if (cancelled) return;
          const TextLayerCtor = (pdfjsLib as unknown as {
            TextLayer?: new (opts: { textContentSource: unknown; container: HTMLElement; viewport: unknown }) => { render: () => Promise<void>; cancel: () => void };
          }).TextLayer;
          if (TextLayerCtor) {
            textLayerInstance = new TextLayerCtor({
              textContentSource: textContent,
              container: textLayerEl,
              viewport: cssViewport,
            });
            await textLayerInstance.render();
            if (!cancelled) {
              const needle = searchQuery.trim().toLowerCase();
              const activeOcc = occurrences[activeMatchIdx];
              const pageAnns = annotations.filter((item) => item.page === pageNumber && item.quote.trim().length >= 3);
              let seenOnPage = 0;
              for (const span of Array.from(textLayerEl.querySelectorAll('span'))) {
                const raw = (span.textContent ?? '').toLowerCase();
                if (needle && raw.includes(needle)) {
                  span.classList.add('is-pdf-match');
                  if (activeOcc && activeOcc.page === pageNumber) {
                    let at = 0;
                    while ((at = raw.indexOf(needle, at)) >= 0) {
                      if (seenOnPage === activeOcc.indexOnPage) span.classList.add('is-pdf-match-active');
                      seenOnPage += 1;
                      at += needle.length;
                    }
                  }
                }
                const hit = pageAnns.find((ann) => {
                  const q = ann.quote.toLowerCase();
                  return raw.trim().length >= 2 && (q.includes(raw.trim()) || raw.includes(q));
                });
                if (hit) {
                  span.classList.add('is-pdf-annotated', `is-hl-${hit.color}`);
                }
              }
            }
          }
        } catch { /* text layer is progressive enhancement */ }
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      try { renderTask?.cancel(); } catch { /* ignore */ }
      try { textLayerInstance?.cancel(); } catch { /* ignore */ }
    };
  }, [pdfDoc, pageNumber, zoom, rotation, stageWidth, isMobile, searchQuery, occurrences, activeMatchIdx, annotations]);

  // Cancellable multi-page text search across the PDF (tracks every occurrence across pages).
  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!pdfDoc || !q) {
      setOccurrences([]);
      setActiveMatchIdx(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      const found: SearchOccurrence[] = [];
      for (let p = 1; p <= pdfDoc.numPages; p += 1) {
        if (cancelled) return;
        try {
          const page = await pdfDoc.getPage(p);
          const content = await page.getTextContent();
          const joined = content.items
            .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
            .join(' ')
            .toLowerCase();
          let indexOnPage = 0;
          let at = 0;
          while ((at = joined.indexOf(q, at)) >= 0) {
            found.push({ page: p, indexOnPage });
            indexOnPage += 1;
            at += q.length;
          }
        } catch { /* skip unreadable page */ }
      }
      if (!cancelled) {
        setOccurrences(found);
        setActiveMatchIdx(0);
        if (found[0]) goToPage(found[0].page);
      }
    })();
    return () => { cancelled = true; };
  }, [pdfDoc, searchQuery, goToPage]);

  // Keyboard shortcuts in fullscreen mode (arrows, PgUp/PgDn, zoom, Ctrl+F).
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        setSearchOpen(true);
        window.requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') { event.preventDefault(); goToPage(pageNumber + 1); }
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp') { event.preventDefault(); goToPage(pageNumber - 1); }
      else if (event.key === '+' || event.key === '=') { event.preventDefault(); setZoom((z) => Math.min(3, +((z === 'fit' ? 1 : z) + 0.25).toFixed(2))); }
      else if (event.key === '-') { event.preventDefault(); setZoom((z) => Math.max(0.5, +((z === 'fit' ? 1 : z) - 0.25).toFixed(2))); }
      else if (event.key === '0') { event.preventDefault(); setZoom('fit'); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fullscreen, goToPage, pageNumber]);

  const totalMatchCount = occurrences.length;
  const stepMatch = (delta: 1 | -1): void => {
    if (occurrences.length === 0) return;
    const next = (activeMatchIdx + delta + occurrences.length) % occurrences.length;
    setActiveMatchIdx(next);
    if (occurrences[next]) goToPage(occurrences[next]!.page);
  };

  const unitLabel = format.family === 'illustrator' ? 'Artboard' : 'Page';

  return (
    <div
      className={`doc-viewer doc-pdf-viewer${fullscreen ? ' is-fullscreen' : ''}`}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault();
          event.stopPropagation();
          setSearchOpen(true);
          window.requestAnimationFrame(() => searchInputRef.current?.focus());
        }
      }}
    >
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        {!(fullscreen && isMobile) && (
          <div className="doc-viewer-controls">
            {fullscreen && !isMobile && numPages > 1 && (
              <button
                type="button"
                className={`icon-button small${showThumbs ? ' is-active' : ''}`}
                aria-label="Toggle page thumbnails"
                title="Page thumbnails"
                onClick={() => setShowThumbs((v) => !v)}
              >
                <PanelLeft size={14} />
              </button>
            )}
            <button type="button" className="icon-button small" aria-label={`Previous ${unitLabel.toLowerCase()}`} disabled={pageNumber <= 1} onClick={() => goToPage(pageNumber - 1)}>
              <ChevronLeft size={14} />
            </button>
            <form
              className="doc-page-jump"
              onSubmit={(e) => { e.preventDefault(); goToPage(Number(pageInput) || pageNumber); }}
            >
              <input
                value={pageInput}
                aria-label={`${unitLabel} number`}
                onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
                onBlur={() => {
                  const parsed = Number(pageInput);
                  if (parsed && parsed !== pageNumber) goToPage(parsed);
                  else setPageInput(String(pageNumber));
                }}
              />
              <span>/ {numPages || '–'}</span>
            </form>
            <button type="button" className="icon-button small" aria-label={`Next ${unitLabel.toLowerCase()}`} disabled={numPages === 0 || pageNumber >= numPages} onClick={() => goToPage(pageNumber + 1)}>
              <ChevronRight size={14} />
            </button>
          </div>
        )}

        <div className="doc-viewer-controls">
          {!(fullscreen && isMobile) && (
            <>
              <button type="button" className="icon-button small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +((z === 'fit' ? 1 : z) - 0.2).toFixed(2)))}>
                <Minus size={14} />
              </button>
              <button type="button" className={`doc-pill-btn${zoom === 'fit' ? ' is-active' : ''}`} onClick={() => setZoom('fit')} title="Fit to width">
                {zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
              </button>
              <button type="button" className="icon-button small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(3, +((z === 'fit' ? 1 : z) + 0.2).toFixed(2)))}>
                <Plus size={14} />
              </button>
            </>
          )}
          <button type="button" className="icon-button small" aria-label="Rotate page" title="Rotate 90°" onClick={() => setRotation((r) => (r + 90) % 360)}>
            <RotateCw size={13} />
          </button>
          {onCopyPageLink && (
            <button
              type="button"
              className="icon-button small"
              aria-label={`Copy link to ${unitLabel.toLowerCase()} ${pageNumber}`}
              title={`Copy link to ${unitLabel.toLowerCase()} ${pageNumber}`}
              onClick={() => onCopyPageLink(pageNumber)}
            >
              <Link2 size={14} />
            </button>
          )}
          <button
            type="button"
            className={`doc-pill-btn${showAnnotations ? ' is-active' : ''}`}
            aria-label="Toggle notes and highlights"
            aria-expanded={showAnnotations}
            title="Notes & highlights"
            onClick={() => setShowAnnotations((v) => !v)}
          >
            <Bookmark size={13} />
            <span>Notes{annotations.length > 0 ? ` (${annotations.length})` : ''}</span>
          </button>
          <button
            ref={searchToggleRef}
            type="button"
            className={`icon-button small${searchOpen ? ' is-active' : ''}`}
            aria-label="Search inside PDF"
            title="Search in PDF (Ctrl+F)"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (!searchOpen) window.requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
          >
            <Search size={14} />
          </button>
        </div>
      </div>

      {selectedText && (
        <div className="doc-pdf-selection-bar" onMouseDown={(e) => e.stopPropagation()}>
          <Highlighter size={13} aria-hidden="true" />
          <span className="doc-pdf-selection-excerpt" title={selectedText}>"{selectedText}"</span>
          <div className="doc-hl-swatches" role="radiogroup" aria-label="Highlight color">
            {HIGHLIGHT_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={highlightColor === c.id}
                aria-label={`${c.label} highlight`}
                className={`doc-hl-swatch${highlightColor === c.id ? ' is-active' : ''}`}
                style={{ background: c.swatch }}
                onClick={() => setHighlightColor(c.id)}
              />
            ))}
          </div>
          <button type="button" className="doc-pill-btn is-primary" onClick={() => { addAnnotation(selectedText); setShowAnnotations(true); }}>
            <Highlighter size={12} /><span>Highlight</span>
          </button>
          {onInsertQuoteToPage && (
            <button type="button" className="doc-pill-btn" onClick={() => { onInsertQuoteToPage(selectedText, pageNumber); setSelectedText(''); }}>
              <Quote size={12} /><span>Quote to page</span>
            </button>
          )}
          <button type="button" className="icon-button small" aria-label="Dismiss selection" onClick={() => setSelectedText('')}><X size={12} /></button>
        </div>
      )}

      {searchOpen && (
        <div className="doc-pdf-searchbar" onMouseDown={(e) => e.stopPropagation()}>
          <Search size={13} aria-hidden="true" />
          <input
            ref={searchInputRef}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Find in PDF…"
            aria-label="Find in PDF"
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); stepMatch(e.shiftKey ? -1 : 1); }
              else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                e.nativeEvent.stopImmediatePropagation();
                setSearchOpen(false);
                setSearchQuery('');
                window.requestAnimationFrame(() => searchToggleRef.current?.focus());
              }
            }}
          />
          {searchQuery.trim() && (
            <span className="doc-search-count">
              {totalMatchCount > 0 ? `${activeMatchIdx + 1}/${totalMatchCount} (p.${occurrences[activeMatchIdx]?.page ?? 1})` : '0 matches'}
            </span>
          )}
          <button type="button" className="icon-button small" disabled={occurrences.length === 0} aria-label="Previous match" onClick={() => stepMatch(-1)}><ChevronLeft size={13} /></button>
          <button type="button" className="icon-button small" disabled={occurrences.length === 0} aria-label="Next match" onClick={() => stepMatch(1)}><ChevronRight size={13} /></button>
          <button type="button" className="icon-button small" aria-label="Close PDF search" onClick={() => { setSearchOpen(false); setSearchQuery(''); window.requestAnimationFrame(() => searchToggleRef.current?.focus()); }}><X size={13} /></button>
        </div>
      )}

      <div className="doc-pdf-body" style={fullscreen ? undefined : { height: `${Math.max(240, height - 42)}px` }}>
        {fullscreen && showThumbs && pdfDoc && (
          <aside className="pdf-thumb-rail" aria-label="Page thumbnails">
            {Array.from({ length: numPages }, (_, idx) => (
              <PdfThumb key={idx + 1} doc={pdfDoc} pageNumber={idx + 1} active={pageNumber === idx + 1} onSelect={goToPage} />
            ))}
          </aside>
        )}

        <div ref={stageRef} className={`doc-pdf-stage${fullscreen && isMobile ? ' has-mobile-pill' : ''}`} onMouseUp={captureTextSelection} onTouchEnd={captureTextSelection} onKeyUp={captureTextSelection}>
          {loading && <div className="doc-viewer-status">Rendering {unitLabel.toLowerCase()}…</div>}
          {!loading && loadError && <div className="doc-viewer-status is-error">{loadError}</div>}
          {!loading && !loadError && (
            <div className="pdf-page-sheet">
              <canvas ref={canvasRef} />
              <div ref={textLayerRef} className="pdf-text-layer" />
            </div>
          )}
        </div>

        {showAnnotations && (
          <aside className="pdf-notes-panel" aria-label="PDF notes and highlights" onMouseDown={(e) => e.stopPropagation()}>
            <div className="psd-layers-header">
              <Bookmark size={12} /> Notes &amp; Highlights ({annotations.length})
              <button type="button" className="icon-button small" style={{ marginInlineStart: 'auto' }} aria-label="Close notes panel" onClick={() => setShowAnnotations(false)}>
                <X size={12} />
              </button>
            </div>
            <form
              className="pdf-note-composer"
              onSubmit={(e) => {
                e.preventDefault();
                addAnnotation(selectedText, draftNote);
              }}
            >
              <div className="pdf-note-composer-top">
                <span>{unitLabel} {pageNumber}</span>
                <div className="doc-hl-swatches">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`${c.label} highlight`}
                      className={`doc-hl-swatch${highlightColor === c.id ? ' is-active' : ''}`}
                      style={{ background: c.swatch }}
                      onClick={() => setHighlightColor(c.id)}
                    />
                  ))}
                </div>
              </div>
              <textarea
                rows={2}
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                placeholder={selectedText ? `Add note for "${selectedText.slice(0, 36)}…"` : `Bookmark or note for ${unitLabel.toLowerCase()} ${pageNumber}…`}
                aria-label="PDF highlight note"
              />
              <button type="submit" className="doc-pill-btn is-primary" disabled={!selectedText && !draftNote.trim()}>
                <Highlighter size={12} /><span>Save on {unitLabel.toLowerCase()} {pageNumber}</span>
              </button>
            </form>
            <div className="psd-layers-scroll">
              {annotations.length === 0 ? (
                <div className="pdf-notes-empty">Select text on any page to highlight it, or save a page bookmark above.</div>
              ) : (
                annotations.map((ann) => (
                  <div key={ann.id} className={`pdf-note-card is-hl-${ann.color}`}>
                    <button type="button" className="pdf-note-card-main" onClick={() => goToPage(ann.page)}>
                      <span className="pdf-note-page">{unitLabel} {ann.page}</span>
                      <blockquote dir="auto">{ann.quote}</blockquote>
                      {ann.note && <p dir="auto">{ann.note}</p>}
                    </button>
                    <div className="pdf-note-card-actions">
                      {onInsertQuoteToPage && (
                        <button type="button" className="icon-button small" title="Send quote to page" aria-label="Send quote to page" onClick={() => onInsertQuoteToPage(ann.quote, ann.page, ann.note)}>
                          <Quote size={12} />
                        </button>
                      )}
                      {onCopyPageLink && (
                        <button type="button" className="icon-button small" title={`Copy link to ${unitLabel.toLowerCase()} ${ann.page}`} aria-label={`Copy link to page ${ann.page}`} onClick={() => onCopyPageLink(ann.page)}>
                          <Link2 size={12} />
                        </button>
                      )}
                      <button type="button" className="icon-button small" title="Delete highlight" aria-label="Delete highlight" onClick={() => deleteAnnotation(ann.id)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {fullscreen && isMobile && numPages > 0 && !showAnnotations && (
        <div className="doc-mobile-touch-pill" role="toolbar" aria-label="Mobile reader controls" onMouseDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label={`Previous ${unitLabel.toLowerCase()}`} disabled={pageNumber <= 1} onClick={() => goToPage(pageNumber - 1)}><ChevronLeft size={18} /></button>
          <span className="doc-mobile-pill-label">{pageNumber} / {numPages}</span>
          <button type="button" aria-label={`Next ${unitLabel.toLowerCase()}`} disabled={pageNumber >= numPages} onClick={() => goToPage(pageNumber + 1)}><ChevronRight size={18} /></button>
          <span className="doc-mobile-pill-sep" aria-hidden="true" />
          <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +((z === 'fit' ? 1 : z) - 0.25).toFixed(2)))}><Minus size={16} /></button>
          <button type="button" className="doc-mobile-pill-fit" onClick={() => setZoom('fit')}>{zoom === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}</button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(3, +((z === 'fit' ? 1 : z) + 0.25).toFixed(2)))}><Plus size={16} /></button>
        </div>
      )}
    </div>
  );
}
