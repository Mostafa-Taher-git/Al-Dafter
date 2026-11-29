import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ExternalLink, Globe2, ImagePlus, Maximize2, Plus, Trash2, Volume2, X } from 'lucide-react';
import { api } from '../api';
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
  return (
    <div className="equation-block">
      <input ref={inputRef} value={draft} placeholder="E = mc²" aria-label="Equation expression" dir="auto" onChange={(event) => { setDraft(event.target.value); onChange({ ...value, expression: event.target.value }); }} />
      {draft && <code dir="auto">{draft}</code>}
    </div>
  );
}

export function TocBlock({ detail }: { detail: PageDetail }): React.ReactElement {
  const headings = detail.blocks.filter((block) => /^heading[1-4]$/.test(block.kind));
  const open = (id: string): void => document.querySelector(`[data-block-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  return (
    <div className="toc-block">
      <strong>On this page</strong>
      {headings.length === 0 ? <span>Add headings to build a table of contents.</span> : headings.map((heading) => <button type="button" key={heading.id} className={`toc-${heading.kind}`} onClick={() => open(heading.id)}>{heading.content.replace(/<[^>]*>/g, '') || 'Untitled heading'}</button>)}
    </div>
  );
}
