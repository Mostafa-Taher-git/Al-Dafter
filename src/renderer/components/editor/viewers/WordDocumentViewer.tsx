import { useEffect, useMemo, useRef, useState } from 'react';
import { FilePlus2, Minus, Plus, Search, X } from 'lucide-react';
import { formatFileSize } from '../../../../shared/file-signatures.js';
import { docxToEditableBlocks, parseDocxDocument, type ParsedDocxDocument } from '../../../../shared/office-parsers.js';
import { api } from '../../../api';
import { loadAssetBytes, uploadBytesAsset } from '../../../assets';
import { useEditorUI } from '../editor-context';
import type { DocumentViewerProps } from './types';

function highlightText(text: string, query: string): React.ReactNode {
  const needle = query.trim();
  if (!needle) return text;
  const lower = text.toLowerCase();
  const q = needle.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lower.indexOf(q, cursor);
  let key = 0;
  while (idx >= 0) {
    if (idx > cursor) parts.push(text.slice(cursor, idx));
    parts.push(<mark key={key += 1} className="doc-office-mark">{text.slice(idx, idx + needle.length)}</mark>);
    cursor = idx + needle.length;
    idx = lower.indexOf(q, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

export default function WordDocumentViewer({
  assetUrl, name, format, height, fullscreen, onMeta, onError,
}: DocumentViewerProps): React.ReactElement {
  const ui = useEditorUI();
  const [doc, setDoc] = useState<ParsedDocxDocument | null>(null);
  const [imageUrls, setImageUrls] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState('');
  const [importing, setImporting] = useState(false);

  const callbacksRef = useRef({ onMeta, onError });
  callbacksRef.current = { onMeta, onError };

  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];
    setLoading(true);
    setLoadError(null);
    setDoc(null);

    void (async () => {
      try {
        if (format.extension === 'doc' || format.extension === 'rtf') {
          throw new Error(`Legacy .${format.extension} binary files cannot be rendered in-browser. Open in Word/LibreOffice or save as .docx.`);
        }
        const asset = await loadAssetBytes(assetUrl);
        if (cancelled) return;
        if (!asset || asset.bytes.byteLength === 0) {
          throw new Error('This Word document is not available on this device yet.');
        }
        if (asset.partial) {
          throw new Error(`This linked Word document (${formatFileSize(asset.size)}) is too large for inline preview. Click "Open in app" to open it in Word.`);
        }
        const parsed = parseDocxDocument(asset.bytes, name);
        if (cancelled) return;

        const nextUrls = new Map<string, string>();
        for (const el of parsed.elements) {
          if (el.type !== 'image') continue;
          const copy = new Uint8Array(el.bytes.byteLength);
          copy.set(el.bytes);
          const url = URL.createObjectURL(new Blob([copy], { type: el.mime }));
          createdUrls.push(url);
          nextUrls.set(el.id, url);
        }

        setImageUrls(nextUrls);
        setDoc(parsed);
        callbacksRef.current.onMeta({
          pageCount: parsed.pageEstimate,
          summary: `${parsed.wordCount.toLocaleString()} words${parsed.tableCount ? ` · ${parsed.tableCount} table${parsed.tableCount === 1 ? '' : 's'}` : ''}`,
        });
      } catch (err) {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Could not preview this Word document.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
    };
  }, [assetUrl, format.extension, name]);

  const matchCount = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !doc) return 0;
    const hay = doc.plainText.toLowerCase();
    let count = 0;
    let at = 0;
    while ((at = hay.indexOf(q, at)) >= 0) { count += 1; at += q.length; }
    return count;
  }, [doc, query]);

  const handleImportAsPage = async (): Promise<void> => {
    if (!doc || importing) return;
    setImporting(true);
    try {
      const uploaded = new Map<string, string>();
      for (const el of doc.elements) {
        if (el.type !== 'image') continue;
        try {
          const copy = new Uint8Array(el.bytes.byteLength);
          copy.set(el.bytes);
          const ref = await uploadBytesAsset(copy, el.mime);
          uploaded.set(el.id, ref);
        } catch { /* non-fatal single image failure */ }
      }
      const blocks = docxToEditableBlocks(doc, uploaded);
      const created = await api.pages.create({
        title: doc.title || name.replace(/\.docx$/i, '') || 'Imported Word document',
        parentId: ui.pageId || null,
        icon: '📝',
      });
      const newPageId = created.page.id;
      const chunkSize = 150;
      for (let i = 0; i < blocks.length; i += chunkSize) {
        await api.blocks.insert(newPageId, blocks.slice(i, i + chunkSize));
      }
      window.dispatchEvent(new Event('al-dafter:workspace-changed'));
      ui.onOpenPage(newPageId);
    } catch (err) {
      callbacksRef.current.onError(err instanceof Error ? err.message : 'Could not import Word document.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className={`doc-viewer doc-word-viewer${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="doc-viewer-subbar" onMouseDown={(e) => e.stopPropagation()}>
        <div className="doc-search-input">
          <Search size={13} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find in document…" aria-label="Find in Word document" />
          {query && <span className="doc-search-count">{matchCount}</span>}
          {query && <button type="button" className="icon-button small" aria-label="Clear search" onClick={() => setQuery('')}><X size={12} /></button>}
        </div>
        <div className="doc-viewer-controls">
          <button type="button" className="icon-button small" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.7, +(z - 0.1).toFixed(2)))}><Minus size={14} /></button>
          <span className="doc-zoom-label">{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-button small" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}><Plus size={14} /></button>
          {doc && !ui.locked && (
            <button type="button" className="doc-pill-btn is-primary" disabled={importing} onClick={() => void handleImportAsPage()}>
              <FilePlus2 size={13} /><span>{importing ? 'Importing…' : 'Import as page'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="doc-word-stage" style={fullscreen ? undefined : { height: `${Math.max(240, height - 42)}px` }}>
        {loading && <div className="doc-viewer-status">Parsing Word document…</div>}
        {!loading && loadError && <div className="doc-viewer-status is-error">{loadError}</div>}
        {!loading && !loadError && doc && (
          <article className="doc-word-paper" dir="auto" style={{ fontSize: `${Math.round(14 * zoom)}px` }}>
            {doc.elements.length === 0 && <p className="doc-word-empty">(Empty document)</p>}
            {(() => {
              let orderedCounter = 0;
              return doc.elements.map((el, idx) => {
                if (el.type !== 'listItem' || !el.ordered) orderedCounter = 0;
                if (el.type === 'heading') {
                  const Tag = `h${el.level}` as 'h1' | 'h2' | 'h3' | 'h4';
                  return <Tag key={idx} className={`doc-word-h${el.level}`} dir="auto">{highlightText(el.text, query)}</Tag>;
                }
                if (el.type === 'paragraph') {
                  return (
                    <p key={idx} dir="auto">
                      {el.runs.map((run, rIdx) => (
                        <span
                          key={rIdx}
                          style={{
                            fontWeight: run.bold ? 600 : undefined,
                            fontStyle: run.italic ? 'italic' : undefined,
                            textDecoration: [run.underline ? 'underline' : '', run.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
                            color: run.color,
                          }}
                        >
                          {highlightText(run.text, query)}
                        </span>
                      ))}
                    </p>
                  );
                }
                if (el.type === 'listItem') {
                  if (el.ordered) orderedCounter += 1;
                  return (
                    <div key={idx} className={`doc-word-list-item${el.ordered ? ' is-ordered' : ''}`} dir="auto" style={{ paddingInlineStart: `${18 + el.indent * 18}px` }}>
                      <span className="doc-word-bullet" aria-hidden="true">{el.ordered ? `${orderedCounter}.` : '•'}</span>
                      <span>{highlightText(el.text, query)}</span>
                    </div>
                  );
                }
                if (el.type === 'table') {
                  return (
                    <div key={idx} className="doc-word-table-wrap">
                      <table className="doc-word-table">
                        <tbody>
                          {el.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.map((cell, cIdx) => (
                                rIdx === 0
                                  ? <th key={cIdx} dir="auto">{highlightText(cell, query)}</th>
                                  : <td key={cIdx} dir="auto">{highlightText(cell, query)}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                if (el.type === 'image') {
                  const src = imageUrls.get(el.id);
                  return src ? <figure key={idx} className="doc-word-figure"><img src={src} alt={el.alt} /></figure> : null;
                }
                return <hr key={idx} className="doc-word-pagebreak" />;
              });
            })()}
          </article>
        )}
      </div>
    </div>
  );
}
