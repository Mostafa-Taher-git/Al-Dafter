import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Image as ImageIcon, MoreHorizontal, Plus, Search, Upload } from 'lucide-react';
import { uploadAsset, useAssetUrl } from '../assets';
import { useCoverAlbum } from '../cover-album-context';
import { coverUrl } from './PageIcon';
import { WorkspacePopover } from './RadixUI';

function formatAddedDate(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '-';
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

function AlbumThumbnail({ cover, alt }: { cover: string; alt: string }): React.ReactElement {
  const isAsset = cover.startsWith('asset:');
  const resolved = useAssetUrl(isAsset ? cover : null);
  const src = isAsset ? resolved : coverUrl(cover);
  if (!src) return <div className="album-thumb-loading" aria-label={alt} />;
  return <img src={src} alt={alt} loading="lazy" />;
}

/** Workspace Cover Album: reusable uploaded/linked covers synced over CRDT P2P. */
export function WorkspaceAlbumPanel({ onError }: { onError: (message: string) => void }): React.ReactElement {
  const { coverAlbum, addCoverToAlbum, renameAlbumCover, removeAlbumCover } = useCoverAlbum();
  const [filter, setFilter] = useState('');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [addOpen, setAddOpen] = useState(false);
  const [link, setLink] = useState('');
  const [uploading, setUploading] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = needle
      ? coverAlbum.filter((entry) => entry.name.toLowerCase().includes(needle) || entry.cover.toLowerCase().includes(needle))
      : coverAlbum;
    return list.slice().sort((left, right) => sortDir === 'desc' ? right.addedAt - left.addedAt : left.addedAt - right.addedAt);
  }, [coverAlbum, filter, sortDir]);

  const handleFile = async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') {
      onError('Choose a PNG, JPG, GIF, or WebP image.');
      return;
    }
    setUploading(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 });
      await addCoverToAlbum({ cover: reference, source: 'upload', name: file.name.replace(/\.[^.]+$/, '') });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };
  const addFromLink = async (): Promise<void> => {
    const url = link.trim();
    if (!/^https?:\/\//i.test(url)) { onError('Enter a valid http(s) image URL.'); return; }
    let host = 'Linked cover';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* keep default */ }
    await addCoverToAlbum({ cover: url, source: 'link', name: host });
    setLink('');
    setAddOpen(false);
  };

  return (
    <div
      className="workspace-album-panel"
      onPaste={(event) => {
        const item = Array.from(event.clipboardData.items).find((entry) => entry.type.startsWith('image/'));
        const file = item?.getAsFile();
        if (file) { event.preventDefault(); void handleFile(file); }
      }}
    >
      <div className="settings-info-card">
        <ImageIcon size={18} />
        <div><strong>Reusable covers, synced locally</strong><p>Uploaded and linked covers are saved here once and can be reused on any page. They sync to your paired devices through end-to-end encrypted P2P — no cloud account.</p></div>
      </div>
      <div className="album-panel-toolbar">
        <strong>{coverAlbum.length} cover{coverAlbum.length === 1 ? '' : 's'}</strong>
        <span className="album-panel-spacer" />
        <label className="album-panel-search">
          <Search size={13} />
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search covers" aria-label="Search covers" />
        </label>
        <button type="button" className="icon-button small" aria-label={sortDir === 'desc' ? 'Sort oldest first' : 'Sort newest first'} title={sortDir === 'desc' ? 'Newest first' : 'Oldest first'} onClick={() => setSortDir((current) => current === 'desc' ? 'asc' : 'desc')}>
          {sortDir === 'desc' ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
        </button>
        <WorkspacePopover
          open={addOpen}
          onOpenChange={setAddOpen}
          className="album-add-menu"
          role="dialog"
          ariaLabel="Add cover to album"
          align="end"
          trigger={<button type="button" className="primary-button" aria-expanded={addOpen}><Plus size={14} />Add cover</button>}
        >
          <button type="button" onClick={() => { setAddOpen(false); fileRef.current?.click(); }}><Upload size={14} />{uploading ? 'Uploading…' : 'Upload image'}</button>
          <div className="album-link-form">
            <input value={link} onChange={(event) => setLink(event.target.value)} placeholder="https://…" aria-label="Cover link" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') void addFromLink(); }} />
            <button type="button" onClick={() => void addFromLink()}>Add</button>
          </div>
          <span className="layout-muted">Or press Ctrl+V to paste an image.</span>
        </WorkspacePopover>
        <input ref={fileRef} className="visually-hidden" type="file" accept="image/*" tabIndex={-1} aria-label="Upload cover to album" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void handleFile(file); }} />
      </div>

      {visible.length === 0 ? (
        <div className="settings-empty-state" role="status">{coverAlbum.length === 0 ? 'No covers yet. Upload or link one to reuse it everywhere.' : 'No covers match your search.'}</div>
      ) : (
        <div className="album-panel-grid">
          {visible.map((entry) => (
            <div className="album-panel-card" key={entry.id}>
              <div className="album-panel-thumb"><AlbumThumbnail cover={entry.cover} alt={entry.name} /></div>
              <div className="album-panel-meta">
                <div className="album-panel-name-row">
                  {renaming === entry.id ? (
                    <input
                      autoFocus
                      value={renameDraft}
                      aria-label={`Cover name ${entry.name}`}
                      onChange={(event) => setRenameDraft(event.target.value)}
                      onBlur={() => { void renameAlbumCover(entry.id, renameDraft); setRenaming(null); }}
                      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } if (event.key === 'Escape') { setRenaming(null); } }}
                    />
                  ) : <strong dir="auto">{entry.name}</strong>}
                  <span className={`album-source-pill is-${entry.source}`}>{entry.source === 'upload' ? 'Upload' : 'Link'}</span>
                </div>
                <small>{formatAddedDate(entry.addedAt)}</small>
              </div>
              <WorkspacePopover
                open={menuFor === entry.id}
                onOpenChange={(open) => setMenuFor(open ? entry.id : null)}
                className="album-entry-menu"
                role="menu"
                ariaLabel={`${entry.name} actions`}
                align="end"
                trigger={<button type="button" className="icon-button small" aria-label={`More actions for ${entry.name}`} aria-expanded={menuFor === entry.id}><MoreHorizontal size={14} /></button>}
              >
                <button type="button" role="menuitem" onClick={() => { setRenaming(entry.id); setRenameDraft(entry.name); setMenuFor(null); }}>Rename</button>
                <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { setMenuFor(null); void removeAlbumCover(entry.id); }}>Delete</button>
              </WorkspacePopover>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
