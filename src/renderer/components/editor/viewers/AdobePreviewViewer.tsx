import { useEffect, useRef, useState } from 'react';
import { Grid, LayoutGrid, Minus, Plus, RotateCcw } from 'lucide-react';
import { extractXdPreview, extractXmpThumbnail } from '../../../../shared/adobe-parsers.js';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { loadAssetBytes } from '../../../assets';
import type { DocumentViewerProps } from './types';

export default function AdobePreviewViewer({
  assetUrl, name, format, height, fullscreen, onMeta, onThumbnail,
}: DocumentViewerProps): React.ReactElement {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [artboards, setArtboards] = useState<Array<{ name: string; width?: number; height?: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [checker, setChecker] = useState(false);

  const callbacksRef = useRef({ onMeta, onThumbnail });
  callbacksRef.current = { onMeta, onThumbnail };

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setLoadError(null);
    setPreviewUrl(null);
    setArtboards([]);

    void (async () => {
      try {
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error(`This ${format.label} file is not available on this device yet.`);
        }

        if (format.family === 'xd') {
          if (asset.partial) {
            setLoadError(`This linked Adobe XD file (${formatFileSize(asset.size)}) is too large for inline preview. Click "Open in app" to open it in Adobe XD.`);
            return;
          }
          const parsed = extractXdPreview(asset.bytes);
          if (cancelled) return;
          setArtboards(parsed.artboards);
          if (parsed.artboards.length > 0) {
            callbacksRef.current.onMeta({
              pageCount: parsed.artboards.length,
              summary: `${parsed.artboards.length} artboard${parsed.artboards.length === 1 ? '' : 's'}`,
            });
          }
          if (parsed.preview) {
            const copy = new Uint8Array(parsed.preview.bytes.byteLength);
            copy.set(parsed.preview.bytes);
            const blob = new Blob([copy], { type: parsed.preview.mime });
            createdUrl = URL.createObjectURL(blob);
            setPreviewUrl(createdUrl);
            callbacksRef.current.onThumbnail?.(blob);
          } else {
            setLoadError('This Adobe XD archive does not contain an embedded thumbnail.');
          }
          return;
        }

        const xmp = extractXmpThumbnail(asset.bytes);
        if (cancelled) return;
        if (xmp) {
          const copy = new Uint8Array(xmp.bytes.byteLength);
          copy.set(xmp.bytes);
          const blob = new Blob([copy], { type: xmp.mime });
          createdUrl = URL.createObjectURL(blob);
          setPreviewUrl(createdUrl);
          callbacksRef.current.onThumbnail?.(blob);
          callbacksRef.current.onMeta({ summary: 'Embedded XMP preview' });
        } else {
          setLoadError(`This ${format.label} file has no embedded XMP preview. Open it in its native Adobe app or export a PDF.`);
        }
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : `Could not preview this ${format.label} file.`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [assetUrl, format.family, format.label]);

  return (
    <div className={`doc-viewer doc-adobe-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="doc-viewer-controls">
          <button type="button" className="icon-button small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}><Minus size={14} /></button>
          <span className="doc-zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><Plus size={14} /></button>
          <button type="button" className="icon-button small" aria-label="Reset zoom" onClick={() => setZoom(1)}><RotateCcw size={13} /></button>
        </div>
        <div className="doc-viewer-controls">
          <button type="button" className={`doc-pill-btn${checker ? ' is-active' : ''}`} onClick={() => setChecker((v) => !v)}>
            <Grid size={13} /><span>Grid</span>
          </button>
        </div>
      </div>

      <div className="doc-pdf-body" style={fullscreen ? undefined : { height: `${Math.max(240, height - 42)}px` }}>
        <div className={`doc-svg-stage${checker ? ' has-checker' : ''}`} style={{ flex: 1 }}>
          {loading && <div className="doc-viewer-status">Extracting {format.label} preview…</div>}
          {!loading && loadError && <div className="doc-viewer-status is-error">{loadError}</div>}
          {!loading && previewUrl && <img src={previewUrl} alt={name} style={{ transform: `scale(${zoom})` }} draggable={false} />}
        </div>

        {artboards.length > 0 && (
          <aside className="psd-layers-panel" aria-label="Artboards">
            <div className="psd-layers-header"><LayoutGrid size={12} /> Artboards ({artboards.length})</div>
            <div className="psd-layers-scroll">
              {artboards.map((board, idx) => (
                <div key={`${board.name}-${idx}`} className="psd-layer-row">
                  <span className="psd-layer-name" dir="auto">{board.name}</span>
                  {board.width && board.height && <span className="psd-layer-meta">{board.width}×{board.height}</span>}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
