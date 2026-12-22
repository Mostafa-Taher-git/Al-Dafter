import { useEffect, useRef, useState } from 'react';
import { readPsd, type Layer } from 'ag-psd';
import { Eye, EyeOff, Folder, Grid, Layers, Minus, Plus, RotateCcw, Type, X } from 'lucide-react';
import {
  extractPsdEmbeddedThumbnail, extractXmpThumbnail, MAX_PSD_FULL_DECODE_BYTES,
} from '../../../../shared/adobe-parsers.js';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { loadAssetBytes } from '../../../assets';
import { useTouchGestures } from '../../../hooks/useTouchGestures';
import { useMobilePlatform } from '../../../viewport';
import type { DocumentViewerProps } from './types';

interface LayerNode {
  id: string;
  name: string;
  hidden: boolean;
  isGroup: boolean;
  isText: boolean;
  opacity: number;
  blendMode: string;
  children: LayerNode[];
}

function flattenLayerTree(layers: Layer[] | undefined, prefix = 'l'): LayerNode[] {
  if (!Array.isArray(layers)) return [];
  return layers.map((layer, idx) => ({
    id: `${prefix}-${idx}`,
    name: layer.name || (layer.children ? 'Group' : `Layer ${idx + 1}`),
    hidden: Boolean(layer.hidden),
    isGroup: Array.isArray(layer.children) && layer.children.length > 0,
    isText: Boolean(layer.text),
    opacity: typeof layer.opacity === 'number' ? Math.round((layer.opacity > 1 ? layer.opacity / 255 : layer.opacity) * 100) : 100,
    blendMode: layer.blendMode && layer.blendMode !== 'normal' ? layer.blendMode : '',
    children: flattenLayerTree(layer.children, `${prefix}-${idx}`),
  }));
}

function countLayers(nodes: LayerNode[]): number {
  return nodes.reduce((sum, n) => sum + 1 + countLayers(n.children), 0);
}

function LayerList({ nodes, depth = 0 }: { nodes: LayerNode[]; depth?: number }): React.ReactElement {
  return (
    <>
      {nodes.map((node) => (
        <div key={node.id}>
          <div className={`psd-layer-row${node.hidden ? ' is-hidden' : ''}`} style={{ paddingInlineStart: `${10 + depth * 14}px` }}>
            <span className="psd-layer-vis" aria-label={node.hidden ? 'Hidden layer' : 'Visible layer'}>
              {node.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
            </span>
            {node.isGroup ? <Folder size={12} className="psd-layer-kind" /> : node.isText ? <Type size={12} className="psd-layer-kind" /> : null}
            <span className="psd-layer-name" dir="auto" title={node.name}>{node.name}</span>
            <span className="psd-layer-meta">
              {node.blendMode ? `${node.blendMode} · ` : ''}{node.opacity}%
            </span>
          </div>
          {node.children.length > 0 && <LayerList nodes={node.children} depth={depth + 1} />}
        </div>
      ))}
    </>
  );
}

export default function PsdDocumentViewer({
  assetUrl, name, height, fullscreen, onMeta, onThumbnail,
}: DocumentViewerProps): React.ReactElement {
  const isMobile = useMobilePlatform();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [layers, setLayers] = useState<LayerNode[]>([]);
  const [showLayers, setShowLayers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ramGuardNote, setRamGuardNote] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [checker, setChecker] = useState(true);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showLayers) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        setShowLayers(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [showLayers]);

  useTouchGestures({
    ref: stageRef,
    enabled: isMobile || fullscreen,
    zoom,
    minZoom: 0.5,
    maxZoom: 4,
    onZoomChange: setZoom,
    onDoubleTap: () => setZoom((z) => (z > 1.15 ? 1 : 2)),
    onPanDelta: (dx, dy) => {
      const stage = stageRef.current;
      if (!stage) return;
      stage.scrollLeft -= dx;
      stage.scrollTop -= dy;
    },
  });

  const callbacksRef = useRef({ onMeta, onThumbnail });
  callbacksRef.current = { onMeta, onThumbnail };

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    setLoading(true);
    setLoadError(null);
    setRamGuardNote(null);
    setLayers([]);
    setPreviewUrl(null);

    void (async () => {
      try {
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error('This Photoshop file is not available on this device yet.');
        }

        // 1) Header-first RAM check + zero-RAM embedded JPEG thumbnail (8BIM 1036/1033 or XMP).
        const { header, thumbnail } = extractPsdEmbeddedThumbnail(asset.bytes);
        const fallbackThumb = thumbnail ?? extractXmpThumbnail(asset.bytes);

        if (header) {
          callbacksRef.current.onMeta({
            width: header.width,
            height: header.height,
            colorMode: header.colorMode,
            depth: header.depth,
          });
        }

        if (fallbackThumb) {
          const copy = new Uint8Array(fallbackThumb.bytes.byteLength);
          copy.set(fallbackThumb.bytes);
          const blob = new Blob([copy], { type: fallbackThumb.mime });
          const url = URL.createObjectURL(blob);
          createdUrls.push(url);
          setPreviewUrl(url);
          callbacksRef.current.onThumbnail?.(blob);
        }

        // 2) RAM guard: refuse full RGBA composite decode if canvas exceeds 128 MiB or partial linked slice.
        if (asset.partial) {
          setRamGuardNote(`Large linked file (${formatFileSize(asset.size)}) — showing embedded preview to keep memory light.`);
          if (!fallbackThumb) {
            setLoadError('This large linked PSD has no embedded thumbnail. Open it in Photoshop via "Open in app".');
          }
          return;
        }
        if (header && header.estimatedRgbaBytes > MAX_PSD_FULL_DECODE_BYTES) {
          setRamGuardNote(
            `Large canvas (${header.width}×${header.height}, ~${formatFileSize(header.estimatedRgbaBytes)} RGBA) — showing embedded preview to protect RAM.`,
          );
          if (!fallbackThumb) {
            setLoadError(`Canvas is ${header.width}×${header.height} with no embedded preview. Open in Photoshop to inspect.`);
          }
          return;
        }

        // 3) Safe composite decode + layer tree metadata (skipLayerImageData keeps RAM flat!).
        const psd = readPsd(asset.bytes, {
          skipLayerImageData: true,
          skipThumbnail: true,
          useImageData: false,
        });
        if (cancelled) return;

        const tree = flattenLayerTree(psd.children);
        setLayers(tree);
        const totalLayers = countLayers(tree);
        callbacksRef.current.onMeta({
          width: psd.width || header?.width,
          height: psd.height || header?.height,
          colorMode: header?.colorMode,
          depth: header?.depth,
          summary: totalLayers > 0 ? `${totalLayers} layer${totalLayers === 1 ? '' : 's'}` : undefined,
        });

        if (psd.canvas) {
          const blob = await new Promise<Blob | null>((resolve) => psd.canvas!.toBlob((b) => resolve(b), 'image/png'));
          if (blob && !cancelled) {
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            setPreviewUrl(url);
            if (!fallbackThumb) callbacksRef.current.onThumbnail?.(blob);
          }
        } else if (!fallbackThumb) {
          setLoadError('Saved without "Maximize Compatibility" composite preview. Open in Photoshop to view.');
        }
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not render this Photoshop document.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [assetUrl]);

  const totalLayers = countLayers(layers);

  return (
    <div className={`doc-viewer doc-psd-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="doc-viewer-controls">
          <button type="button" className="icon-button small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}><Minus size={14} /></button>
          <span className="doc-zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><Plus size={14} /></button>
          <button type="button" className="icon-button small" aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(1)}><RotateCcw size={13} /></button>
        </div>
        <div className="doc-viewer-controls">
          <button type="button" className={`doc-pill-btn${checker ? ' is-active' : ''}`} onClick={() => setChecker((v) => !v)}>
            <Grid size={13} /><span>Grid</span>
          </button>
          {totalLayers > 0 && (
            <button type="button" className={`doc-pill-btn${showLayers ? ' is-active' : ''}`} onClick={() => setShowLayers((v) => !v)} aria-expanded={showLayers}>
              <Layers size={13} /><span>Layers ({totalLayers})</span>
            </button>
          )}
        </div>
      </div>

      {ramGuardNote && <div className="doc-psd-guard-banner" role="status">{ramGuardNote}</div>}

      <div className="doc-pdf-body" style={fullscreen ? undefined : { height: `${Math.max(240, height - 42)}px` }}>
        <div ref={stageRef} className={`doc-svg-stage${checker ? ' has-checker' : ''}${zoom > 1 ? ' is-zoomed' : ''}${fullscreen && isMobile ? ' has-mobile-pill' : ''}`} style={{ flex: 1 }}>
          {loading && !previewUrl && <div className="doc-viewer-status">Inspecting Photoshop canvas…</div>}
          {!loading && loadError && !previewUrl && <div className="doc-viewer-status is-error">{loadError}</div>}
          {previewUrl && (
            <img
              src={previewUrl}
              alt={name}
              style={zoom > 1
                ? { width: `${Math.round(zoom * 100)}%`, height: 'auto', maxWidth: 'none', maxHeight: 'none' }
                : zoom < 1
                  ? { width: `${Math.round(zoom * 100)}%`, height: 'auto' }
                  : undefined}
              draggable={false}
            />
          )}
        </div>

        {showLayers && layers.length > 0 && (
          <aside className="psd-layers-panel" aria-label="Photoshop layers">
            <div className="psd-layers-header">
              <Layers size={12} /> Layers ({totalLayers})
              <button type="button" className="icon-button small" style={{ marginInlineStart: 'auto' }} aria-label="Close layers panel" onClick={() => setShowLayers(false)}>
                <X size={12} />
              </button>
            </div>
            <div className="psd-layers-scroll">
              <LayerList nodes={layers} />
            </div>
          </aside>
        )}
      </div>

      {fullscreen && isMobile && !showLayers && (
        <div className="doc-mobile-touch-pill" role="toolbar" aria-label="Mobile image controls" onMouseDown={(e) => e.stopPropagation()}>
          <button type="button" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}><Minus size={16} /></button>
          <button type="button" className="doc-mobile-pill-fit" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><Plus size={16} /></button>
        </div>
      )}
    </div>
  );
}
