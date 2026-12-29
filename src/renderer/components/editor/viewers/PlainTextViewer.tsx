import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { loadAssetBytes } from '../../../assets';
import type { DocumentViewerProps } from './types';

export default function PlainTextViewer({ assetUrl, height, fullscreen, onMeta, onError }: DocumentViewerProps): React.ReactElement {
  const [text, setText] = useState('');
  const [partialNote, setPartialNote] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const callbacksRef = useRef({ onMeta, onError });
  callbacksRef.current = { onMeta, onError };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPartialNote(null);
    setLoadError(null);
    void loadAssetBytes(assetUrl).then((result) => {
      if (cancelled) return;
      if (!result) {
        setLoadError('Could not read this text file.');
        return;
      }
      if (result.partial) {
        setPartialNote(`Large linked file (${formatFileSize(result.size)}) — showing first 4 MB preview.`);
      }
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(result.bytes);
      setText(decoded);
      const lines = decoded.split(/\r?\n/).length;
      callbacksRef.current.onMeta({ summary: `${lines} line${lines === 1 ? '' : 's'}${result.partial ? ' (preview)' : ''}` });
    }).catch((err) => {
      if (!cancelled) {
        const message = err instanceof Error ? err.message : String(err);
        setLoadError(message || 'Could not load this text file.');
        callbacksRef.current.onError(message);
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [assetUrl]);

  const matchCount = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !text) return 0;
    const hay = text.toLowerCase();
    let count = 0;
    let at = 0;
    while ((at = hay.indexOf(q, at)) >= 0) { count += 1; at += q.length; }
    return count;
  }, [query, text]);

  const copyAll = (): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => onError('Could not copy file text.'));
  };

  return (
    <div className={`doc-viewer doc-text-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar">
        <div className="doc-search-input">
          <Search size={13} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in file…" aria-label="Find in file" />
          {query && <span className="doc-search-count">{matchCount}</span>}
          {query && <button type="button" className="icon-button small" aria-label="Clear search" onClick={() => setQuery('')}><X size={12} /></button>}
        </div>
        <button type="button" className="doc-pill-btn" onClick={copyAll}>
          {copied ? <Check size={13} /> : <Copy size={13} />}<span>{copied ? 'Copied' : 'Copy text'}</span>
        </button>
      </div>
      {partialNote && <div className="doc-psd-guard-banner" role="status">{partialNote}</div>}
      {!loading && loadError ? (
        <div className="doc-viewer-status is-error" role="alert">{loadError}</div>
      ) : (
        <pre className="doc-text-stage" dir="auto" style={fullscreen ? undefined : { height: `${Math.max(200, height - 42)}px` }}>
          {loading ? 'Loading text…' : text || '(Empty file)'}
        </pre>
      )}
    </div>
  );
}
