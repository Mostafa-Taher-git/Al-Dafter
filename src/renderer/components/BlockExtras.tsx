import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Crop, Download, ExternalLink, FileDown, Globe2, ImagePlus, Maximize2, MoreHorizontal, Play, Plus, Shapes, Trash2, Type, Upload, Volume2, X } from 'lucide-react';
import 'katex/dist/katex.min.css';
import { api } from '../api';
import { uploadAsset, useAssetUrl } from '../assets';
import { renderMath } from '../../shared/math.js';
import type { PageDetail } from '../../shared/types.js';

type JsonObject = Record<string, unknown>;

function objectData(value: JsonObject): JsonObject {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function TableBlock({ data, onChange }: { data: JsonObject; onChange: (data: JsonObject) => void }): React.ReactElement {
  const value = objectData(data);
  const rawRows = Array.isArray(value.rows)
    ? value.rows.filter(Array.isArray).slice(0, 100).map((row) => (row as unknown[]).slice(0, 50))
    : [];
  const rows = rawRows.length > 0 ? rawRows : [['']];
  const updateCell = (rowIndex: number, columnIndex: number, cell: string): void => {
    const next = rows.map((row, r) => row.map((item, c) => r === rowIndex && c === columnIndex ? cell : item));
    onChange({ ...value, rows: next });
  };
  const addColumn = (): void => onChange({ ...value, rows: rows.map((row) => [...row, '']) });
  const addRow = (): void => onChange({ ...value, rows: [...rows, Array.from({ length: Math.max(1, rows[0]?.length ?? 1) }, () => '')] });
  const removeRow = (index: number): void => {
    if (rows.length <= 1) return;
    onChange({ ...value, rows: rows.filter((_, rowIndex) => rowIndex !== index) });
  };
  const removeColumn = (index: number): void => {
    if ((rows[0]?.length ?? 0) <= 1) return;
    onChange({ ...value, rows: rows.map((row) => row.filter((_, columnIndex) => columnIndex !== index)) });
  };
  return (
    <div className="simple-table-block">
      <div className="simple-table-scroll">
        <table>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {(row.length ? row : ['']).map((cell, columnIndex) => (
                  <td key={columnIndex}>
                    <textarea defaultValue={String(cell ?? '')} aria-label={`Table row ${rowIndex + 1} column ${columnIndex + 1}`} dir="auto" onBlur={(event) => updateCell(rowIndex, columnIndex, event.target.value)} />
                    <button type="button" className="simple-table-remove" aria-label={`Remove column ${columnIndex + 1}`} onClick={() => removeColumn(columnIndex)}><X size={11} /></button>
                  </td>
                ))}
                <td className="simple-table-row-action"><button type="button" aria-label={`Remove row ${rowIndex + 1}`} disabled={rows.length <= 1} onClick={() => removeRow(rowIndex)}><Trash2 size={12} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="simple-table-actions"><button type="button" onClick={addRow}><Plus size={13} />Row</button><button type="button" onClick={addColumn}><Plus size={13} />Column</button></div>
    </div>
  );
}

export function ImageBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const resolvedUrl = useAssetUrl(url);
  const caption = text(value.caption);
  const align = value.align === 'left' || value.align === 'right' ? value.align : 'center';
  const width = typeof value.width === 'number' ? Math.max(25, Math.min(100, value.width)) : 100;
  const [captionDraft, setCaptionDraft] = useState(caption);
  const [linkDraft, setLinkDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  const alt = text(value.alt);
  const mask = value.mask === 'circle' || value.mask === 'rounded' ? value.mask : 'none';
  const [menuOpen, setMenuOpen] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [altOpen, setAltOpen] = useState(false);
  const [altDraft, setAltDraft] = useState(alt);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const escape = (event: KeyboardEvent): void => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape); };
  }, [menuOpen]);
  const maskStyle = mask === 'circle' ? { clipPath: 'circle(50% at 50% 50%)' }
    : mask === 'rounded' ? { clipPath: 'inset(0 round 14px)' } : undefined;
  const startCrop = (): void => { setMenuOpen(false); setCropRect(null); setCropMode(true); };
  const saveCrop = (): Promise<void> => {
    if (!resolvedUrl) { setCropMode(false); return Promise.resolve(); }
    const rect = cropRect ?? { x: 0, y: 0, w: 100, h: 100 };
    return (async (): Promise<void> => {
      try {
        const image = new Image();
        if (resolvedUrl.startsWith('data:')) {
          image.src = resolvedUrl;
        } else {
          try {
            const blob = await (await fetch(resolvedUrl)).blob();
            image.src = URL.createObjectURL(blob);
          } catch {
            image.src = resolvedUrl;
          }
        }
        await image.decode();
        const sx = image.naturalWidth * rect.x / 100;
        const sy = image.naturalHeight * rect.y / 100;
        const sw = Math.max(1, image.naturalWidth * rect.w / 100);
        const sh = Math.max(1, image.naturalHeight * rect.h / 100);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(sw);
        canvas.height = Math.round(sh);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Image processing is not available on this device.');
        context.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((result) => result ? resolve(result) : reject(new Error('The image could not be processed.')), 'image/webp', 0.92);
        });
        const reference = await uploadAsset(new File([blob], 'crop.webp', { type: 'image/webp' }));
        onChange({ ...value, url: reference });
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      } finally {
        setCropMode(false);
        setCropRect(null);
      }
    })();
  };
  // Pointer events (not mouse): the editor article calls preventDefault() on
  // pointerdown for canvas clicks, which suppresses the compatibility
  // mousedown/mousemove/mouseup stream the crop drag used to rely on.
  const onCropPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    const stage = event.currentTarget;
    const box = stage.getBoundingClientRect();
    const startX = ((event.clientX - box.left) / box.width) * 100;
    const startY = ((event.clientY - box.top) / box.height) * 100;
    const move = (moveEvent: PointerEvent): void => {
      const endX = Math.max(0, Math.min(100, ((moveEvent.clientX - box.left) / box.width) * 100));
      const endY = Math.max(0, Math.min(100, ((moveEvent.clientY - box.top) / box.height) * 100));
      setCropRect({
        x: Math.min(startX, endX),
        y: Math.min(startY, endY),
        w: Math.max(1, Math.abs(endX - startX)),
        h: Math.max(1, Math.abs(endY - startY)),
      });
    };
    const up = (): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const downloadImage = (): void => {
    setMenuOpen(false);
    if (!resolvedUrl) return;
    const anchor = document.createElement('a');
    anchor.href = resolvedUrl;
    anchor.download = 'image.webp';
    anchor.click();
  };
  const saveAlt = (): void => {
    onChange({ ...value, alt: altDraft.trim() });
    setAltOpen(false);
  };
  useEffect(() => { if (document.activeElement !== captionRef.current) setCaptionDraft(caption); }, [caption]);
  const upload = (file: File): void => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') { onError('Choose a PNG, JPG, GIF, or WebP image.'); return; }
    void uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 })
      .then((reference) => onChange({ ...value, url: reference, caption: captionDraft }))
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const applyLink = (): void => {
    const next = linkDraft.trim();
    if (!/^https?:\/\//i.test(next) && !next.startsWith('data:image/')) { onError('Enter a valid image link.'); return; }
    onChange({ ...value, url: next, caption: captionDraft });
    setLinkDraft('');
  };
  return (
    <div className={`image-block align-${align}`}>
      {resolvedUrl && (
        <img
          src={resolvedUrl}
          alt={alt || caption || 'Block image'}
          title={alt || undefined}
          style={{ width: `${width}%`, ...maskStyle, ...(cropMode ? { opacity: 0.3 } : {}) }}
          data-mask={mask !== 'none' ? mask : undefined}
        />
      )}
      {resolvedUrl && alt && !cropMode && (
        <span
          className="image-alt-badge"
          title={alt}
          data-testid="image-alt-badge"
          style={{
            width: `${width}%`,
            left: 0,
            right: 0,
            marginInline: align === 'left' ? 'auto 0' : align === 'right' ? '0 auto' : 'auto',
          }}
        >ALT</span>
      )}
      {resolvedUrl && cropMode && (
        <div
          className="image-crop-stage"
          role="presentation"
          data-testid="image-crop-stage"
          style={{
            width: `${width}%`,
            left: 0,
            right: 0,
            marginInline: align === 'left' ? 'auto 0' : align === 'right' ? '0 auto' : 'auto',
          }}
          onPointerDown={onCropPointerDown}
        >
          {cropRect && (
            <div
              className="image-crop-rect"
              style={{ left: `${cropRect.x}%`, top: `${cropRect.y}%`, width: `${cropRect.w}%`, height: `${cropRect.h}%` }}
            />
          )}
          <div className="image-crop-actions" onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()}>
            <button type="button" aria-label="Cancel crop" onClick={() => { setCropMode(false); setCropRect(null); }}>Cancel</button>
            <button type="button" aria-label="Save crop" onClick={() => void saveCrop()}>Save</button>
          </div>
        </div>
      )}
      {!resolvedUrl && (
        <div className="image-block-empty">
          <button type="button" onClick={() => inputRef.current?.click()}><ImagePlus size={24} /><span>Upload an image</span></button>
          <div className="image-block-link"><input value={linkDraft} onChange={(event) => setLinkDraft(event.target.value)} placeholder="Paste an image link…" aria-label="Image URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') applyLink(); }} /><button type="button" className="secondary-button" onClick={applyLink}>Apply</button></div>
        </div>
      )}
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload block image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
      {url && !cropMode && (
        <div className="image-block-toolbar" role="toolbar" aria-label="Image layout">
          <button type="button" aria-label="Align image left" aria-pressed={align === 'left'} onClick={() => onChange({ ...value, align: 'left' })}><AlignLeft size={14} /></button>
          <button type="button" aria-label="Align image center" aria-pressed={align === 'center'} onClick={() => onChange({ ...value, align: 'center' })}><AlignCenter size={14} /></button>
          <button type="button" aria-label="Align image right" aria-pressed={align === 'right'} onClick={() => onChange({ ...value, align: 'right' })}><AlignRight size={14} /></button>
          <span />
          <button type="button" aria-label="Image size small" aria-pressed={width === 50} onClick={() => onChange({ ...value, width: 50 })}>50%</button>
          <button type="button" aria-label="Image size medium" aria-pressed={width === 75} onClick={() => onChange({ ...value, width: 75 })}>75%</button>
          <button type="button" aria-label="Image size full" aria-pressed={width === 100} onClick={() => onChange({ ...value, width: 100 })}><Maximize2 size={14} /></button>
          <span />
          <div className="image-block-more" ref={menuRef}>
            <button type="button" aria-label="More image actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}><MoreHorizontal size={14} /></button>
            {menuOpen && (
              <div className="image-block-menu" role="menu" aria-label="Image actions">
                <button type="button" role="menuitem" data-testid="menu-crop-image" onClick={startCrop}><Crop size={13} />Crop image</button>
                <button type="button" role="menuitem" data-testid="menu-alt-text" onClick={() => { setMenuOpen(false); setAltDraft(alt); setAltOpen(true); }}><Type size={13} />Alt text</button>
                <button type="button" role="menuitem" data-testid="menu-download-image" onClick={downloadImage}><Download size={13} />Download image</button>
                <div className="image-block-menu-row" role="group" aria-label="Mask shape">
                  <button type="button" role="menuitem" aria-label="Mask none" aria-pressed={mask === 'none'} onClick={() => { onChange({ ...value, mask: 'none' }); setMenuOpen(false); }}><Shapes size={13} />None</button>
                  <button type="button" role="menuitem" aria-label="Mask circle" aria-pressed={mask === 'circle'} onClick={() => { onChange({ ...value, mask: 'circle' }); setMenuOpen(false); }}>Circle</button>
                  <button type="button" role="menuitem" aria-label="Mask rounded" aria-pressed={mask === 'rounded'} onClick={() => { onChange({ ...value, mask: 'rounded' }); setMenuOpen(false); }}>Rounded</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {altOpen && (
        <div className="image-alt-editor" role="group" aria-label="Alt text">
          <input
            aria-label="Image alt text"
            value={altDraft}
            placeholder="Describe this image for screen readers…"
            dir="auto"
            autoFocus
            onChange={(event) => setAltDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') saveAlt(); if (event.key === 'Escape') setAltOpen(false); }}
          />
          <button type="button" aria-label="Save alt text" onClick={saveAlt}>Save</button>
        </div>
      )}
      {!cropMode && <div className="image-block-caption"><input ref={captionRef} value={captionDraft} placeholder="Write a caption…" aria-label="Image caption" dir="auto" onChange={(event) => { setCaptionDraft(event.target.value); onChange({ ...value, caption: event.target.value }); }} />{url && <button type="button" className="icon-button small" aria-label="Remove block image" onClick={() => onChange({ ...value, url: '', caption: captionDraft })}><Trash2 size={14} /></button>}</div>}
    </div>
  );
}

export function AudioBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const resolvedUrl = useAssetUrl(url);
  const caption = text(value.caption);
  const [captionDraft, setCaptionDraft] = useState(caption);
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== captionRef.current) setCaptionDraft(caption); }, [caption]);
  const upload = (file: File): void => {
    if (!file.type.startsWith('audio/')) { onError('Choose an audio file.'); return; }
    void uploadAsset(file)
      .then((reference) => onChange({ ...value, url: reference, caption: captionDraft }))
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  return (
    <div className="audio-block">
      {resolvedUrl ? <audio src={resolvedUrl} controls preload="metadata" aria-label="Audio block" /> : <button type="button" className="audio-block-empty" onClick={() => inputRef.current?.click()}><Volume2 size={24} /><span>Upload audio</span></button>}
      <input ref={inputRef} className="visually-hidden" type="file" accept="audio/*" tabIndex={-1} aria-label="Upload block audio" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
      <div className="audio-block-caption"><input ref={captionRef} value={captionDraft} placeholder="Write a caption…" aria-label="Audio caption" dir="auto" onChange={(event) => { setCaptionDraft(event.target.value); onChange({ ...value, caption: event.target.value }); }} />{url && <button type="button" className="icon-button small" aria-label="Remove block audio" onClick={() => onChange({ ...value, url: '', caption: captionDraft })}><Trash2 size={14} /></button>}</div>
    </div>
  );
}

const LOOM_SHARE = /^https?:\/\/(?:www\.)?loom\.com\/(?:share|embed)\/([A-Za-z0-9_-]+)/;

/** Loom share links embed as https://www.loom.com/embed/{id}. */
export function loomEmbedUrl(url: string): string | null {
  const match = url.trim().match(LOOM_SHARE);
  return match ? `https://www.loom.com/embed/${match[1]}` : null;
}

/** Google Maps links embed as a maps.google.com output=embed iframe. */
export function mapEmbedUrl(url: string): string | null {
  let parsed: URL;
  try { parsed = new URL(url.trim()); } catch { return null; }
  const host = parsed.hostname;
  const isGoogleMaps = host === 'maps.google.com' || (/(^|\.)google\.[a-z.]+$/.test(host) && parsed.pathname.startsWith('/maps'));
  if (!isGoogleMaps) return null;
  const query = parsed.searchParams.get('query') ?? parsed.searchParams.get('q');
  if (query) return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=14&output=embed`;
  const path = parsed.pathname;
  if (path.startsWith('/maps/search/')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/search/'.length)))}&z=14&output=embed`;
  if (path.startsWith('/maps/place/')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/place/'.length).split('/')[0] ?? '').replace(/\+/g, ' '))}&z=14&output=embed`;
  if (path.startsWith('/maps/@')) return `https://maps.google.com/maps?q=${encodeURIComponent(decodeURIComponent(path.slice('/maps/@'.length).split(',').slice(0, 2).join(',')))}&z=14&output=embed`;
  return null;
}

/** Miro board links embed as https://miro.com/app/live-embed/{id}. */
export function miroEmbedUrl(url: string): string | null {
  const match = url.trim().match(/^https?:\/\/(?:www\.)?miro\.com\/(?:app\/live-embed|app\/board|board)\/([A-Za-z0-9_-]+)/);
  return match ? `https://miro.com/app/live-embed/${match[1]}` : null;
}

/** Typeform links embed as an iframe of the form URL itself. */
export function typeformEmbedUrl(url: string): string | null {
  const trimmed = url.trim();
  return /^https?:\/\/form\.typeform\.com\/to\/[A-Za-z0-9]+/.test(trimmed) ? trimmed : null;
}

export function EmbedBlock({ data, onChange }: { data: JsonObject; onChange: (data: JsonObject) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const [urlDraft, setUrlDraft] = useState(url);
  const urlRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== urlRef.current) setUrlDraft(url); }, [url]);
  const valid = /^https?:\/\//i.test(urlDraft);
  return (
    <div className="embed-block">
      <div className="embed-block-input"><Globe2 size={17} /><input ref={urlRef} value={urlDraft} placeholder="Paste a web link…" aria-label="Web embed URL" dir="ltr" onChange={(event) => { setUrlDraft(event.target.value); onChange({ ...value, url: event.target.value }); }} /></div>
      {valid && (loomEmbedUrl(urlDraft) ? (
        <div className="embed-block-preview embed-loom">
          <iframe className="embed-iframe" src={loomEmbedUrl(urlDraft) as string} title="Loom recording" allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
        </div>
      ) : mapEmbedUrl(urlDraft) ? (
        <div className="embed-block-preview embed-loom">
          <iframe className="embed-iframe" src={mapEmbedUrl(urlDraft) as string} title="Map" allow="fullscreen" />
        </div>
      ) : miroEmbedUrl(urlDraft) ? (
        <div className="embed-block-preview embed-loom">
          <iframe className="embed-iframe" src={miroEmbedUrl(urlDraft) as string} title="Miro board" allow="fullscreen" allowFullScreen />
        </div>
      ) : typeformEmbedUrl(urlDraft) ? (
        <div className="embed-block-preview embed-loom">
          <iframe className="embed-iframe" src={typeformEmbedUrl(urlDraft) as string} title="Typeform survey" allow="fullscreen; encrypted-media" allowFullScreen />
        </div>
      ) : (
        <div className="embed-block-preview"><Globe2 size={24} /><div><strong>{urlDraft}</strong><span>Web embed preview</span></div><button type="button" className="secondary-button" onClick={() => void api.openExternal(urlDraft)}><ExternalLink size={14} />Open</button></div>
      ))}
    </div>
  );
}

export function EquationBlock({ data, onChange }: { data: JsonObject; onChange: (data: JsonObject) => void }): React.ReactElement {
  const value = objectData(data);
  const expression = text(value.expression);
  const [draft, setDraft] = useState(expression);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== inputRef.current) setDraft(expression); }, [expression]);
  const rendered = renderMath(draft, true);
  return (
    <div className="equation-block">
      {rendered.error ? <div className="equation-error" role="status">KaTeX parse error: {rendered.error}</div> : draft ? (
        <div className="equation-preview" dir="ltr" dangerouslySetInnerHTML={{ __html: rendered.html }} />
      ) : null}
      <input ref={inputRef} value={draft} placeholder="Equation (LaTeX)" aria-label="Equation expression" title="Equation (LaTeX)" dir="ltr" onChange={(event) => { setDraft(event.target.value); onChange({ ...value, expression: event.target.value }); }} />
    </div>
  );
}

export function TocBlock({ detail }: { detail: PageDetail }): React.ReactElement {
  const headings = detail.blocks.filter((block) => /^(heading[1-4]|toggleHeading[1-4])$/.test(block.kind));
  const open = (id: string): void => document.querySelector(`[data-block-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return (
    <div className="toc-block">
      <button type="button" className="toc-page-title" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>{detail.page.title || 'Untitled'}</button>
      {headings.map((heading) => <button type="button" key={heading.id} className={`toc-${heading.kind}`} onClick={() => open(heading.id)}>{heading.content.replace(/<[^>]*>/g, '') || 'Untitled'}</button>)}
    </div>
  );
}

function safeHttpUrl(value: string): string {
  return /^https?:\/\//i.test(value) ? value : '';
}

export function BookmarkBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const title = text(value.title);
  const description = text(value.description);
  const image = text(value.image);
  const resolvedImage = useAssetUrl(image);
  const [urlDraft, setUrlDraft] = useState(url);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => { if (document.activeElement?.getAttribute('aria-label') !== 'Bookmark URL') setUrlDraft(url); }, [url]);
  useEffect(() => setImageFailed(false), [image]);
  const create = (): void => {
    const next = urlDraft.trim();
    if (!safeHttpUrl(next)) { onError('Paste a valid http or https link.'); return; }
    onChange({ ...value, url: next, title: title || next });
  };
  if (!url) {
    return (
      <div className="bookmark-block-empty">
        <div><Globe2 size={22} /><strong>Add a web bookmark</strong></div>
        <div className="bookmark-url-form">
          <input value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} placeholder="Paste in https://…" aria-label="Bookmark URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') create(); }} />
          <button type="button" className="primary-button" onClick={create}>Create bookmark</button>
        </div>
        <span>Create a visual bookmark from a link.</span>
      </div>
    );
  }
  return (
    <div className="bookmark-card">
      {resolvedImage && !imageFailed ? <img className="bookmark-preview" src={resolvedImage} alt="" onError={() => setImageFailed(true)} /> : <div className="bookmark-preview bookmark-preview-fallback"><Globe2 size={34} /></div>}
      <div className="bookmark-content">
        <input value={title} placeholder="Bookmark title" aria-label="Bookmark title" dir="auto" onChange={(event) => onChange({ ...value, title: event.target.value })} />
        <input value={description} placeholder="Bookmark description" aria-label="Bookmark description" dir="auto" onChange={(event) => onChange({ ...value, description: event.target.value })} />
        <div className="bookmark-source"><Globe2 size={13} /><span dir="ltr">{url}</span><button type="button" aria-label="Open bookmark" onClick={() => void api.openExternal(url)}><ExternalLink size={14} /></button></div>
        <details className="bookmark-edit"><summary>Edit link</summary><input value={urlDraft} aria-label="Bookmark URL" dir="ltr" onChange={(event) => setUrlDraft(event.target.value)} /><input value={image} placeholder="Preview image URL" aria-label="Bookmark preview image URL" dir="ltr" onChange={(event) => onChange({ ...value, image: event.target.value })} /><button type="button" className="secondary-button" onClick={create}>Apply link</button></details>
      </div>
      <button type="button" className="icon-button small bookmark-remove" aria-label="Remove bookmark" onClick={() => onChange({ ...value, url: '', title: '', description: '', image: '' })}><Trash2 size={14} /></button>
    </div>
  );
}

function videoEmbedUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : '';
    }
    if (/(^|\.)youtube\.com$/.test(parsed.hostname)) {
      const id = parsed.searchParams.get('v') ?? parsed.pathname.match(/\/(?:embed|shorts)\/([^/]+)/)?.[1];
      return id ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}` : '';
    }
    if (/(^|\.)vimeo\.com$/.test(parsed.hostname)) {
      const id = parsed.pathname.match(/\/(?:video\/)?(\d+)/)?.[1];
      return id ? `https://player.vimeo.com/video/${encodeURIComponent(id)}` : '';
    }
  } catch {
    return '';
  }
  return '';
}

export function VideoBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const resolvedUrl = useAssetUrl(url);
  const [urlDraft, setUrlDraft] = useState(url);
  useEffect(() => setUrlDraft(url), [url]);
  const apply = (): void => {
    const next = urlDraft.trim();
    if (!safeHttpUrl(next)) { onError('Paste a valid video URL.'); return; }
    onChange({ ...value, url: next });
  };
  if (!url) {
    return <div className="video-block-empty"><VideoIcon /><input value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} placeholder="Paste a YouTube, Vimeo, or video link…" aria-label="Video URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') apply(); }} /><button type="button" className="secondary-button" onClick={apply}>Embed video</button></div>;
  }
  const embed = videoEmbedUrl(url);
  const direct = /\.(mp4|webm|ogg)(?:$|[?#])/i.test(url);
  return (
    <div className="video-block">
      {embed ? <iframe src={embed} title="Embedded video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen /> : direct ? <video src={resolvedUrl ?? url} controls preload="metadata" aria-label="Video block" /> : <div className="video-link-fallback"><Play size={28} /><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></div>}
      <div className="media-link-row"><input value={urlDraft} aria-label="Video URL" dir="ltr" onChange={(event) => setUrlDraft(event.target.value)} /><button type="button" className="secondary-button" onClick={apply}>Apply</button><button type="button" className="icon-button small" aria-label="Remove video" onClick={() => onChange({ ...value, url: '' })}><Trash2 size={14} /></button></div>
    </div>
  );
}

function VideoIcon(): React.ReactElement {
  return <div className="media-icon"><Play size={20} /></div>;
}

export function FileBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const name = text(value.name) || 'Attached file';
  const fileData = text(value.fileData);
  const resolvedFile = useAssetUrl(fileData || url);
  const [urlDraft, setUrlDraft] = useState(url);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setUrlDraft(url), [url]);
  const apply = (): void => {
    const next = urlDraft.trim();
    if (!safeHttpUrl(next)) { onError('Paste a valid file URL.'); return; }
    onChange({ ...value, url: next });
  };
  const upload = (file: File): void => {
    void uploadAsset(file)
      .then((reference) => onChange({ ...value, url: '', name: file.name, mime: file.type, size: file.size, fileData: reference }))
      .catch((error) => onError(error instanceof Error ? error.message : String(error)));
  };
  const href = resolvedFile;
  return (
    <div className="file-block">
      <div className="file-block-card"><span className="media-icon"><FileDown size={22} /></span><div><strong dir="auto">{name}</strong><span>{fileData ? `${Number(value.size ?? 0).toLocaleString()} bytes` : url}</span></div>{href && <a className="secondary-button" href={href} download={name} target={url ? '_blank' : undefined} rel={url ? 'noopener noreferrer' : undefined}><FileDown size={14} />Download</a>}</div>
      <div className="file-block-actions"><button type="button" className="secondary-button" onClick={() => inputRef.current?.click()}><Upload size={14} />Upload file</button><input value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} placeholder="Or paste a file link…" aria-label="File URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') apply(); }} /><button type="button" className="secondary-button" onClick={apply}>Apply</button>{href && <button type="button" className="icon-button small" aria-label="Remove file" onClick={() => onChange({ ...value, url: '', fileData: '', name: '', mime: '', size: 0 })}><Trash2 size={14} /></button>}</div>
      <input ref={inputRef} className="visually-hidden" type="file" tabIndex={-1} aria-label="Upload file block" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
    </div>
  );
}
