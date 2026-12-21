import { useEffect, useRef, useState } from 'react';
import { Grid, Minus, Plus, RotateCcw } from 'lucide-react';
import { loadAssetBytes } from '../../../assets';
import type { DocumentViewerProps } from './types';

function sanitizeSvgMarkup(raw: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'image/svg+xml');
  if (doc.querySelector('parsererror')) return '';
  for (const forbidden of Array.from(doc.querySelectorAll('script, foreignObject, iframe, object, embed, animate, set'))) {
    forbidden.remove();
  }
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim();
      if (name.startsWith('on')) { el.removeAttribute(attr.name); continue; }
      if ((name === 'href' || name === 'xlink:href') && /^(?:javascript:|data:text\/html|https?:\/\/)/i.test(val)) {
        el.removeAttribute(attr.name);
      }
    }
  }
  return new XMLSerializer().serializeToString(doc.documentElement);
}

export default function SafeSvgViewer({ assetUrl, name, height, fullscreen, onMeta, onError }: DocumentViewerProps): React.ReactElement {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [checker, setChecker] = useState(true);
  const [loading, setLoading] = useState(true);
  const callbacksRef = useRef({ onMeta, onError });
  callbacksRef.current = { onMeta, onError };

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setLoading(true);
    void loadAssetBytes(assetUrl).then((result) => {
      if (cancelled || !result) return;
      const text = new TextDecoder('utf-8', { fatal: false }).decode(result.bytes);
      const safe = sanitizeSvgMarkup(text);
      if (!safe) { callbacksRef.current.onError('Could not safely preview this SVG file.'); return; }
      created = URL.createObjectURL(new Blob([safe], { type: 'image/svg+xml' }));
      setBlobUrl(created);
      callbacksRef.current.onMeta({ summary: 'Vector graphic' });
    }).catch((err) => {
      if (!cancelled) callbacksRef.current.onError(err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [assetUrl]);

  return (
    <div className={`doc-viewer doc-svg-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar">
        <div className="doc-viewer-controls">
          <button type="button" className="icon-button small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}><Minus size={14} /></button>
          <span className="doc-zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}><Plus size={14} /></button>
          <button type="button" className="icon-button small" aria-label="Reset zoom" title="Reset zoom" onClick={() => setZoom(1)}><RotateCcw size={13} /></button>
        </div>
        <button type="button" className={`doc-pill-btn${checker ? ' is-active' : ''}`} onClick={() => setChecker((v) => !v)} title="Toggle transparency grid">
          <Grid size={13} /><span>Grid</span>
        </button>
      </div>
      <div className={`doc-svg-stage${checker ? ' has-checker' : ''}`} style={fullscreen ? undefined : { height: `${Math.max(220, height - 42)}px` }}>
        {loading && <div className="doc-viewer-status">Loading vector preview…</div>}
        {!loading && blobUrl && <img src={blobUrl} alt={name} style={{ transform: `scale(${zoom})` }} draggable={false} />}
      </div>
    </div>
  );
}
