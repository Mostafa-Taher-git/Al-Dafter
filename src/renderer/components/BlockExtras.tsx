import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ExternalLink, FileDown, Globe2, ImagePlus, Maximize2, Play, Plus, Trash2, Upload, Volume2, X } from 'lucide-react';
import 'katex/dist/katex.min.css';
import { api } from '../api';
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
  const caption = text(value.caption);
  const align = value.align === 'left' || value.align === 'right' ? value.align : 'center';
  const width = typeof value.width === 'number' ? Math.max(25, Math.min(100, value.width)) : 100;
  const [captionDraft, setCaptionDraft] = useState(caption);
  const [linkDraft, setLinkDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== captionRef.current) setCaptionDraft(caption); }, [caption]);
  const upload = (file: File): void => {
    if (!file.type.startsWith('image/')) { onError('Choose an image file.'); return; }
    if (file.size > 3 * 1024 * 1024) { onError('Block images must be 3 MB or smaller.'); return; }
    const reader = new FileReader();
    reader.onerror = () => onError('Could not read that image.');
    reader.onload = () => onChange({ ...value, url: String(reader.result ?? ''), caption: captionDraft });
    reader.readAsDataURL(file);
  };
  const applyLink = (): void => {
    const next = linkDraft.trim();
    if (!/^https?:\/\//i.test(next) && !next.startsWith('data:image/')) { onError('Enter a valid image link.'); return; }
    onChange({ ...value, url: next, caption: captionDraft });
    setLinkDraft('');
  };
  return (
    <div className={`image-block align-${align}`}>
      {url ? <img src={url} alt={caption || 'Block image'} style={{ width: `${width}%` }} /> : (
        <div className="image-block-empty">
          <button type="button" onClick={() => inputRef.current?.click()}><ImagePlus size={24} /><span>Upload an image</span></button>
          <div className="image-block-link"><input value={linkDraft} onChange={(event) => setLinkDraft(event.target.value)} placeholder="Paste an image link…" aria-label="Image URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') applyLink(); }} /><button type="button" className="secondary-button" onClick={applyLink}>Apply</button></div>
        </div>
      )}
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload block image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
      {url && (
        <div className="image-block-toolbar" role="toolbar" aria-label="Image layout">
          <button type="button" aria-label="Align image left" aria-pressed={align === 'left'} onClick={() => onChange({ ...value, align: 'left' })}><AlignLeft size={14} /></button>
          <button type="button" aria-label="Align image center" aria-pressed={align === 'center'} onClick={() => onChange({ ...value, align: 'center' })}><AlignCenter size={14} /></button>
          <button type="button" aria-label="Align image right" aria-pressed={align === 'right'} onClick={() => onChange({ ...value, align: 'right' })}><AlignRight size={14} /></button>
          <span />
          <button type="button" aria-label="Image size small" aria-pressed={width === 50} onClick={() => onChange({ ...value, width: 50 })}>50%</button>
          <button type="button" aria-label="Image size medium" aria-pressed={width === 75} onClick={() => onChange({ ...value, width: 75 })}>75%</button>
          <button type="button" aria-label="Image size full" aria-pressed={width === 100} onClick={() => onChange({ ...value, width: 100 })}><Maximize2 size={14} /></button>
        </div>
      )}
      <div className="image-block-caption"><input ref={captionRef} value={captionDraft} placeholder="Write a caption…" aria-label="Image caption" dir="auto" onChange={(event) => { setCaptionDraft(event.target.value); onChange({ ...value, caption: event.target.value }); }} />{url && <button type="button" className="icon-button small" aria-label="Remove block image" onClick={() => onChange({ ...value, url: '', caption: captionDraft })}><Trash2 size={14} /></button>}</div>
    </div>
  );
}

export function AudioBlock({ data, onChange, onError }: { data: JsonObject; onChange: (data: JsonObject) => void; onError: (message: string) => void }): React.ReactElement {
  const value = objectData(data);
  const url = text(value.url);
  const caption = text(value.caption);
  const [captionDraft, setCaptionDraft] = useState(caption);
  const inputRef = useRef<HTMLInputElement>(null);
  const captionRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (document.activeElement !== captionRef.current) setCaptionDraft(caption); }, [caption]);
  const upload = (file: File): void => {
    if (!file.type.startsWith('audio/')) { onError('Choose an audio file.'); return; }
    if (file.size > 8 * 1024 * 1024) { onError('Block audio must be 8 MB or smaller.'); return; }
    const reader = new FileReader();
    reader.onerror = () => onError('Could not read that audio file.');
    reader.onload = () => onChange({ ...value, url: String(reader.result ?? ''), caption: captionDraft });
    reader.readAsDataURL(file);
  };
  return (
    <div className="audio-block">
      {url ? <audio src={url} controls preload="metadata" aria-label="Audio block" /> : <button type="button" className="audio-block-empty" onClick={() => inputRef.current?.click()}><Volume2 size={24} /><span>Upload audio</span></button>}
      <input ref={inputRef} className="visually-hidden" type="file" accept="audio/*" tabIndex={-1} aria-label="Upload block audio" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
      <div className="audio-block-caption"><input ref={captionRef} value={captionDraft} placeholder="Write a caption…" aria-label="Audio caption" dir="auto" onChange={(event) => { setCaptionDraft(event.target.value); onChange({ ...value, caption: event.target.value }); }} />{url && <button type="button" className="icon-button small" aria-label="Remove block audio" onClick={() => onChange({ ...value, url: '', caption: captionDraft })}><Trash2 size={14} /></button>}</div>
    </div>
  );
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
      {valid && <div className="embed-block-preview"><Globe2 size={24} /><div><strong>{urlDraft}</strong><span>Web embed preview</span></div><button type="button" className="secondary-button" onClick={() => void api.openExternal(urlDraft)}><ExternalLink size={14} />Open</button></div>}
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
      {image && !imageFailed ? <img className="bookmark-preview" src={image} alt="" onError={() => setImageFailed(true)} /> : <div className="bookmark-preview bookmark-preview-fallback"><Globe2 size={34} /></div>}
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
      {embed ? <iframe src={embed} title="Embedded video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen /> : direct ? <video src={url} controls preload="metadata" aria-label="Video block" /> : <div className="video-link-fallback"><Play size={28} /><a href={url} target="_blank" rel="noopener noreferrer">{url}</a></div>}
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
  const [urlDraft, setUrlDraft] = useState(url);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setUrlDraft(url), [url]);
  const apply = (): void => {
    const next = urlDraft.trim();
    if (!safeHttpUrl(next)) { onError('Paste a valid file URL.'); return; }
    onChange({ ...value, url: next });
  };
  const upload = (file: File): void => {
    if (file.size > 1024 * 1024) { onError('Inline files must be 1 MB or smaller. Use a link for larger files.'); return; }
    const reader = new FileReader();
    reader.onerror = () => onError('Could not read that file.');
    reader.onload = () => onChange({ ...value, url: '', name: file.name, mime: file.type, size: file.size, fileData: String(reader.result ?? '') });
    reader.readAsDataURL(file);
  };
  const href = fileData || url;
  return (
    <div className="file-block">
      <div className="file-block-card"><span className="media-icon"><FileDown size={22} /></span><div><strong dir="auto">{name}</strong><span>{fileData ? `${Number(value.size ?? 0).toLocaleString()} bytes` : url}</span></div>{href && <a className="secondary-button" href={href} download={name} target={url ? '_blank' : undefined} rel={url ? 'noopener noreferrer' : undefined}><FileDown size={14} />Download</a>}</div>
      <div className="file-block-actions"><button type="button" className="secondary-button" onClick={() => inputRef.current?.click()}><Upload size={14} />Upload file</button><input value={urlDraft} onChange={(event) => setUrlDraft(event.target.value)} placeholder="Or paste a file link…" aria-label="File URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') apply(); }} /><button type="button" className="secondary-button" onClick={apply}>Apply</button>{href && <button type="button" className="icon-button small" aria-label="Remove file" onClick={() => onChange({ ...value, url: '', fileData: '', name: '', mime: '', size: 0 })}><Trash2 size={14} /></button>}</div>
      <input ref={inputRef} className="visually-hidden" type="file" tabIndex={-1} aria-label="Upload file block" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) upload(file); }} />
    </div>
  );
}
