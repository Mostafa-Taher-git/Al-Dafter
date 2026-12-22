import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, PanelLeft, StickyNote } from 'lucide-react';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { parsePptxDocument, type ParsedPresentation } from '../../../../shared/office-parsers.js';
import { loadAssetBytes } from '../../../assets';
import { useTouchGestures } from '../../../hooks/useTouchGestures';
import { useMobilePlatform } from '../../../viewport';
import type { DocumentViewerProps } from './types';

export default function PresentationDocumentViewer({
  assetUrl, format, height, initialPage, fullscreen, onPageChange, onMeta,
}: DocumentViewerProps): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [deck, setDeck] = useState<ParsedPresentation | null>(null);
  const [imageUrls, setImageUrls] = useState<Map<string, string>>(new Map());
  const [slideIdx, setSlideIdx] = useState(() => Math.max(0, (initialPage || 1) - 1));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const [showThumbs, setShowThumbs] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);

  const callbacksRef = useRef({ onMeta, onPageChange });
  callbacksRef.current = { onMeta, onPageChange };
  const initialPageRef = useRef(initialPage);
  initialPageRef.current = initialPage;

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    setLoading(true);
    setLoadError(null);
    setDeck(null);

    void (async () => {
      try {
        if (format.extension === 'ppt') {
          throw new Error('Legacy .ppt binary decks cannot be previewed in-browser. Open in PowerPoint/LibreOffice or save as .pptx.');
        }
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error('This presentation is not available on this device yet.');
        }
        if (asset.partial) {
          throw new Error(`This linked presentation (${formatFileSize(asset.size)}) is too large for inline preview. Click "Open in app" to open it in PowerPoint.`);
        }
        const parsed = parsePptxDocument(asset.bytes);
        if (cancelled) return;

        const nextUrls = new Map<string, string>();
        for (const slide of parsed.slides) {
          for (const img of slide.images) {
            const copy = new Uint8Array(img.bytes.byteLength);
            copy.set(img.bytes);
            const url = URL.createObjectURL(new Blob([copy], { type: img.mime }));
            createdUrls.push(url);
            nextUrls.set(img.id, url);
          }
        }
        setImageUrls(nextUrls);
        setDeck(parsed);
        const clamped = Math.max(0, Math.min(parsed.slides.length - 1, (initialPageRef.current || 1) - 1));
        setSlideIdx(clamped);
        callbacksRef.current.onMeta({
          slideCount: parsed.slides.length,
          summary: `${parsed.slides.length} slide${parsed.slides.length === 1 ? '' : 's'}`,
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not preview this presentation.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [assetUrl, format.extension]);

  const totalSlides = deck?.slides.length ?? 0;

  const goToSlide = useCallback((nextIdx: number): void => {
    if (totalSlides <= 0) return;
    const clamped = Math.max(0, Math.min(totalSlides - 1, nextIdx));
    setSlideIdx(clamped);
    callbacksRef.current.onPageChange(clamped + 1);
  }, [totalSlides]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.key === ' ' && (tag === 'BUTTON' || tag === 'A' || target?.getAttribute('role') === 'button')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); goToSlide(slideIdx + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); goToSlide(slideIdx - 1); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fullscreen, goToSlide, slideIdx]);

  const slide = deck?.slides[slideIdx] ?? null;
  const isRtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';

  useTouchGestures({
    ref: stageRef,
    enabled: isMobile || fullscreen,
    zoom: 1,
    onSwipeLeft: () => goToSlide(slideIdx + (isRtl ? -1 : 1)),
    onSwipeRight: () => goToSlide(slideIdx + (isRtl ? 1 : -1)),
  });

  return (
    <div className={`doc-viewer doc-ppt-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="doc-viewer-controls">
          {fullscreen && !isMobile && totalSlides > 1 && (
            <button type="button" className={`icon-button small${showThumbs ? ' is-active' : ''}`} aria-label="Toggle slide filmstrip" onClick={() => setShowThumbs((v) => !v)}>
              <PanelLeft size={14} />
            </button>
          )}
          <button type="button" className="icon-button small" aria-label="Previous slide" disabled={slideIdx <= 0} onClick={() => goToSlide(slideIdx - 1)}>
            <ChevronLeft size={14} />
          </button>
          <span className="doc-zoom-label">{totalSlides > 0 ? `${slideIdx + 1} / ${totalSlides}` : '–'}</span>
          <button type="button" className="icon-button small" aria-label="Next slide" disabled={totalSlides === 0 || slideIdx >= totalSlides - 1} onClick={() => goToSlide(slideIdx + 1)}>
            <ChevronRight size={14} />
          </button>
        </div>

        <div className="doc-viewer-controls">
          {slide && (
            <button
              type="button"
              className={`doc-pill-btn${showNotes ? ' is-active' : ''}`}
              onClick={() => setShowNotes((v) => !v)}
              aria-expanded={showNotes}
            >
              <StickyNote size={12} /><span>Notes{slide.notes ? ' •' : ''}</span>
            </button>
          )}
        </div>
      </div>

      <div className="doc-pdf-body" style={fullscreen ? undefined : { height: `${Math.max(240, height - 42)}px` }}>
        {fullscreen && showThumbs && deck && (
          <aside className="pdf-thumb-rail" aria-label="Slide thumbnails">
            {deck.slides.map((item, idx) => (
              <button
                key={item.index}
                type="button"
                className={`ppt-thumb-item${idx === slideIdx ? ' is-active' : ''}`}
                onClick={() => goToSlide(idx)}
                aria-current={idx === slideIdx ? 'page' : undefined}
              >
                <div className="ppt-thumb-mini">
                  <strong>{item.title}</strong>
                </div>
                <span>Slide {item.index}</span>
              </button>
            ))}
          </aside>
        )}

        <div className="doc-ppt-main">
          <div ref={stageRef} className={`doc-ppt-stage${fullscreen && isMobile ? ' has-mobile-pill' : ''}`}>
            {loading && <div className="doc-viewer-status">Parsing presentation…</div>}
            {!loading && loadError && <div className="doc-viewer-status is-error">{loadError}</div>}
            {!loading && !loadError && slide && (
              <section className="doc-ppt-slide" style={{ aspectRatio: String(deck?.aspectRatio ?? 1.777) }} dir="auto">
                <header className="doc-ppt-slide-header">
                  <h2>{slide.title}</h2>
                  <span className="doc-ppt-slide-num">{slide.index}</span>
                </header>
                <div className="doc-ppt-slide-body">
                  {slide.paragraphs.length > 0 && (
                    <ul className="doc-ppt-bullets">
                      {slide.paragraphs.map((p, idx) => (
                        <li key={idx} style={{ marginInlineStart: `${p.level * 18}px`, fontWeight: p.bold ? 600 : undefined }}>
                          {p.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  {slide.tables.map((rows, tIdx) => (
                    <table key={tIdx} className="doc-word-table">
                      <tbody>
                        {rows.map((r, rIdx) => (
                          <tr key={rIdx}>
                            {r.map((cell, cIdx) => (rIdx === 0 ? <th key={cIdx}>{cell}</th> : <td key={cIdx}>{cell}</td>))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ))}
                  {slide.images.length > 0 && (
                    <div className="doc-ppt-media-grid">
                      {slide.images.map((img) => {
                        const src = imageUrls.get(img.id);
                        return src ? <img key={img.id} src={src} alt={img.alt} /> : null;
                      })}
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>

          {showNotes && slide && (
            <div className={`doc-ppt-notes${fullscreen && isMobile ? ' has-mobile-pill' : ''}`} dir="auto">
              <strong>Speaker notes</strong>
              <p>{slide.notes || 'No speaker notes on this slide.'}</p>
            </div>
          )}
        </div>
      </div>

      {fullscreen && isMobile && totalSlides > 0 && (
        <div className="doc-mobile-touch-pill" role="toolbar" aria-label="Mobile slide controls" onMouseDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Previous slide" disabled={slideIdx <= 0} onClick={() => goToSlide(slideIdx - 1)}><ChevronLeft size={18} /></button>
          <span className="doc-mobile-pill-label">{slideIdx + 1} / {totalSlides}</span>
          <button type="button" aria-label="Next slide" disabled={slideIdx >= totalSlides - 1} onClick={() => goToSlide(slideIdx + 1)}><ChevronRight size={18} /></button>
        </div>
      )}
    </div>
  );
}
