import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, MoreHorizontal, Pencil, Plus, Search, Smile, Trash2, Upload, X } from 'lucide-react';
import { uploadAsset } from '../assets';
import { deriveEmojiName, useCustomEmoji } from '../custom-emoji-context';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';

function formatAddedDate(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

/**
 * Notion-style Workspace → Emoji management panel: upload custom emoji images
 * once, manage/rename/delete them, and reuse them across every page, database,
 * callout, reaction and paired device via CRDT/P2P sync.
 */
export function WorkspaceEmojiPanel({ onError }: { onError: (message: string) => void }): React.ReactElement {
  const { customEmojis, addCustomEmoji, renameCustomEmoji, removeCustomEmoji } = useCustomEmoji();
  const [searchOpen, setSearchOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [adding, setAdding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftIcon, setDraftIcon] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const visibleEmojis = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const list = needle
      ? customEmojis.filter((entry) => entry.name.toLowerCase().includes(needle))
      : customEmojis;
    return list.slice().sort((left, right) => sortDir === 'desc' ? right.addedAt - left.addedAt : left.addedAt - right.addedAt);
  }, [customEmojis, filter, sortDir]);

  const handleFile = async (file: File): Promise<void> => {
    if (!file.type.startsWith('image/')) {
      onError('Choose a PNG, JPG, GIF, or WebP image.');
      return;
    }
    setUploading(true);
    try {
      const ref = await uploadAsset(file, { maxDimension: 128, mime: 'image/webp', quality: 0.9 });
      setDraftIcon(ref);
      if (!draftName.trim()) setDraftName(deriveEmojiName(file.name));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };

  useEffect(() => {
    if (!adding) return;
    const onPaste = (event: ClipboardEvent): void => {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      void handleFile(file);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  const submitAdd = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!draftIcon || saving || uploading) return;
    setSaving(true);
    try {
      const created = await addCustomEmoji({ name: draftName || 'custom-emoji', icon: draftIcon });
      if (created) {
        setAdding(false);
        setDraftIcon(null);
        setDraftName('');
      }
    } finally {
      setSaving(false);
    }
  };

  const commitRename = async (oldName: string): Promise<void> => {
    if (saving) return;
    setSaving(true);
    try {
      if (await renameCustomEmoji(oldName, renameDraft)) {
        setRenaming(null);
        setRenameDraft('');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (name: string): Promise<void> => {
    if (saving) return;
    setMenuFor(null);
    setSaving(true);
    try {
      await removeCustomEmoji(name);
    } finally {
      setSaving(false);
    }
  };

  const countLabel = `${customEmojis.length} ${customEmojis.length === 1 ? 'emoji' : 'emojis'}`;

  return (
    <div className="emoji-panel">
      <p className="emoji-panel-sync-note">
        Uploaded emojis are stored locally and sync automatically across your paired Windows, Linux, Android, and Web devices.
      </p>

      <div className="emoji-toolbar">
        <span className="emoji-count">{countLabel}</span>
        <div className="emoji-toolbar-actions">
          {searchOpen ? (
            <label className="emoji-search-box">
              <Search size={14} aria-hidden="true" />
              <input
                ref={searchRef}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                placeholder="Search emojis…"
                aria-label="Search workspace emojis"
                autoFocus={shouldAutoFocusInput()}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setFilter('');
                    setSearchOpen(false);
                  }
                }}
              />
              <button type="button" className="icon-button small" aria-label="Clear emoji search" onClick={() => { setFilter(''); setSearchOpen(false); }}><X size={13} /></button>
            </label>
          ) : (
            <button
              type="button"
              className="icon-button"
              aria-label="Search emojis"
              title="Search emojis"
              onClick={() => { setSearchOpen(true); if (shouldAutoFocusInput()) window.requestAnimationFrame(() => searchRef.current?.focus()); }}
            >
              <Search size={16} />
            </button>
          )}
          <button
            type="button"
            className="primary-button"
            onClick={() => { setAdding((open) => !open); setDraftIcon(null); setDraftName(''); }}
          >
            <Plus size={15} />Add emoji
          </button>
        </div>
      </div>

      {adding && (
        <form className="emoji-add-card" onSubmit={(event) => void submitAdd(event)}>
          <button
            type="button"
            className="emoji-upload-drop"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
          >
            {draftIcon ? <PageIcon name={draftIcon} size={44} /> : <Upload size={22} />}
            <div>
              <strong>{uploading ? 'Uploading image…' : draftIcon ? 'Change image' : 'Upload emoji image'}</strong>
              <span>PNG, JPG, GIF, or WebP · Ctrl+V to paste</span>
            </div>
          </button>
          <div className="emoji-add-fields">
            <label htmlFor="workspace-emoji-name">
              <span>Name</span>
              <input
                id="workspace-emoji-name"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                placeholder="e.g. icons8-playstation-94"
                maxLength={40}
              />
            </label>
            <div className="emoji-add-buttons">
              <button type="button" className="secondary-button" onClick={() => { setAdding(false); setDraftIcon(null); setDraftName(''); }}>Cancel</button>
              <button type="submit" className="primary-button" disabled={!draftIcon || uploading || saving}>
                <Check size={14} />{saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
          <input
            ref={fileRef}
            className="visually-hidden"
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            tabIndex={-1}
            aria-label="Choose custom emoji image"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void handleFile(file);
            }}
          />
        </form>
      )}

      {visibleEmojis.length === 0 ? (
        <div className="settings-empty-state">
          <Smile size={25} />
          <strong>{customEmojis.length === 0 ? 'No custom emojis yet' : 'No matching emojis'}</strong>
          <span>{customEmojis.length === 0 ? 'Click Add emoji to upload an image and use it anywhere in your workspace.' : 'Try a different search term.'}</span>
        </div>
      ) : (
        <div className="emoji-table-wrap">
          <table className="emoji-table">
            <thead>
              <tr>
                <th className="emoji-col-image">Image</th>
                <th>Name</th>
                <th className="emoji-col-date">
                  <button
                    type="button"
                    className="emoji-sort-button"
                    onClick={() => setSortDir((dir) => dir === 'desc' ? 'asc' : 'desc')}
                  >
                    Date added
                    {sortDir === 'desc' ? <ArrowDown size={12} aria-hidden="true" /> : <ArrowUp size={12} aria-hidden="true" />}
                  </button>
                </th>
                <th className="emoji-col-actions"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleEmojis.map((entry) => (
                <tr key={entry.name}>
                  <td className="emoji-col-image">
                    <span className="custom-emoji-preview">
                      <PageIcon name={entry.icon} size={22} />
                    </span>
                  </td>
                  <td dir="auto">
                    {renaming === entry.name ? (
                      <div className="emoji-rename-inline">
                        <input
                          value={renameDraft}
                          aria-label={`Rename ${entry.name}`}
                          maxLength={40}
                          autoFocus
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') { event.preventDefault(); void commitRename(entry.name); }
                            if (event.key === 'Escape') { setRenaming(null); setRenameDraft(''); }
                          }}
                        />
                        <button type="button" className="icon-button small" aria-label="Save emoji name" onClick={() => void commitRename(entry.name)}><Check size={14} /></button>
                        <button type="button" className="icon-button small" aria-label="Cancel rename" onClick={() => { setRenaming(null); setRenameDraft(''); }}><X size={14} /></button>
                      </div>
                    ) : (
                      <span className="emoji-name-cell">{entry.name}</span>
                    )}
                  </td>
                  <td className="emoji-col-date">{formatAddedDate(entry.addedAt)}</td>
                  <td className="emoji-col-actions">
                    <WorkspacePopover
                      open={menuFor === entry.name}
                      onOpenChange={(open) => setMenuFor(open ? entry.name : null)}
                      className="database-popover emoji-row-menu"
                      role="menu"
                      ariaLabel={`${entry.name} actions`}
                      side="bottom"
                      align="end"
                      trigger={(
                        <button
                          type="button"
                          className="icon-button small"
                          aria-label={`More actions for ${entry.name}`}
                          aria-expanded={menuFor === entry.name}
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      )}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMenuFor(null); setRenaming(entry.name); setRenameDraft(entry.name); }}
                      >
                        <Pencil size={14} />Rename
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        onClick={() => void handleDelete(entry.name)}
                      >
                        <Trash2 size={14} />Delete
                      </button>
                    </WorkspacePopover>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
