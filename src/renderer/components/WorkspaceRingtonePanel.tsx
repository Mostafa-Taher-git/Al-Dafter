import { useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Check, MoreHorizontal, Music2, Pencil, Play, Plus, Search, Square, Trash2, Upload, Volume2, X } from 'lucide-react';
import { ALLOWED_RINGTONE_EXTENSIONS, ALLOWED_RINGTONE_MIME, MAX_CUSTOM_RINGTONES, MAX_RINGTONE_SIZE } from '../../shared/asset-limits.js';
import { BUILTIN_RINGTONES, formatFileSizeShort } from '../../shared/calendar.js';
import { fileExtension } from '../../shared/file-signatures.js';
import { deriveRingtoneName, useRingtones } from '../ringtone-context';
import { shouldAutoFocusInput } from '../viewport';
import { WorkspacePopover } from './RadixUI';

function formatAddedDate(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '—';
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleDateString();
  }
}

/**
 * Workspace -> Ringtones management panel: preview the 5 built-in compact alert
 * rings, pick the default sound, and upload/rename/delete custom ringtones
 * (strictly capped at 512 KB each so local vaults & P2P sync stay lightweight).
 */
export function WorkspaceRingtonePanel({ onError }: { onError: (message: string) => void }): React.ReactElement {
  const {
    customRingtones, defaultRingtoneId, playingId,
    uploadRingtone, renameRingtone, removeRingtone, setDefaultRingtone,
    togglePreview, stopPreview,
  } = useRingtones();

  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [draftName, setDraftName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => stopPreview(), [stopPreview]);

  const visibleCustom = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return customRingtones;
    return customRingtones.filter((entry) => entry.name.toLowerCase().includes(needle));
  }, [customRingtones, filter]);

  const handleChooseFile = (file: File): void => {
    const ext = fileExtension(file.name);
    const rawMime = (file.type || '').toLowerCase();
    const validType = Boolean((rawMime && ALLOWED_RINGTONE_MIME.has(rawMime)) || (ext && ALLOWED_RINGTONE_EXTENSIONS.has(ext)));
    if (!validType) {
      onError('Choose an MP3, WAV, OGG, M4A, or WebM audio file.');
      return;
    }
    if (file.size <= 0) {
      onError('That audio file is empty.');
      return;
    }
    if (file.size > MAX_RINGTONE_SIZE) {
      onError(`Ringtones must be ${formatFileSizeShort(MAX_RINGTONE_SIZE)} or smaller (selected file is ${formatFileSizeShort(file.size)}).`);
      return;
    }
    setSelectedFile(file);
    if (!draftName.trim()) setDraftName(deriveRingtoneName(file.name));
  };

  const handleSaveUpload = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!selectedFile || uploading) return;
    setUploading(true);
    try {
      const created = await uploadRingtone(selectedFile, draftName);
      if (created) {
        setAdding(false);
        setSelectedFile(null);
        setDraftName('');
      }
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };

  const commitRename = async (id: string): Promise<void> => {
    const ok = await renameRingtone(id, renameDraft);
    if (ok) {
      setRenaming(null);
      setRenameDraft('');
    }
  };

  const maxLabel = formatFileSizeShort(MAX_RINGTONE_SIZE);

  return (
    <div className="ringtone-panel">
      <div className="settings-info-card">
        <BellRing size={18} />
        <div>
          <strong dir="auto">Compact offline alert rings</strong>
          <p dir="auto">
            Choose from 5 tiny built-in tones or upload up to {MAX_CUSTOM_RINGTONES} custom ringtones (max {maxLabel} each).
            Custom rings are saved locally and sync to paired devices through encrypted P2P — no cloud account.
          </p>
        </div>
      </div>

      <section className="ringtone-section" aria-label="Built-in ringtones">
        <div className="ringtone-section-head">
          <h3 dir="auto">Built-in rings ({BUILTIN_RINGTONES.length})</h3>
          <span className="ringtone-meta-note" dir="auto">Synthesized locally · Zero storage overhead</span>
        </div>
        <div className="ringtone-list">
          {BUILTIN_RINGTONES.map((ring) => {
            const isPlaying = playingId === ring.id;
            const isDefault = defaultRingtoneId === ring.id;
            return (
              <div className={`ringtone-row${isDefault ? ' is-default' : ''}`} key={ring.id}>
                <button
                  type="button"
                  className={`ringtone-play-btn${isPlaying ? ' is-playing' : ''}`}
                  aria-label={isPlaying ? `Stop ${ring.name}` : `Play ${ring.name}`}
                  onClick={() => togglePreview(ring.id)}
                >
                  {isPlaying ? <Square size={13} /> : <Play size={13} />}
                </button>
                <div className="ringtone-row-info">
                  <strong dir="auto">{ring.name}</strong>
                  <span dir="auto">{ring.description} · {ring.durationSec.toFixed(1)}s</span>
                </div>
                <span className="ringtone-badge">Built-in</span>
                {isDefault ? (
                  <span className="ringtone-default-pill"><Check size={12} />Default</span>
                ) : (
                  <button
                    type="button"
                    className="secondary-button small"
                    onClick={() => void setDefaultRingtone(ring.id)}
                  >
                    Set default
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="ringtone-section" aria-label="Custom ringtones">
        <div className="ringtone-toolbar">
          <strong dir="auto">Custom ringtones ({customRingtones.length} / {MAX_CUSTOM_RINGTONES})</strong>
          <span className="album-panel-spacer" />
          <label className="album-panel-search">
            <Search size={13} aria-hidden="true" />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Search ringtones"
              aria-label="Search custom ringtones"
            />
            {filter && (
              <button type="button" className="icon-button small" aria-label="Clear ringtone search" onClick={() => setFilter('')}>
                <X size={12} />
              </button>
            )}
          </label>
          <button
            type="button"
            className="primary-button"
            disabled={customRingtones.length >= MAX_CUSTOM_RINGTONES}
            onClick={() => { setAdding((open) => !open); setSelectedFile(null); setDraftName(''); }}
          >
            <Plus size={14} />Upload ringtone
          </button>
        </div>

        {adding && (
          <form className="emoji-add-card ringtone-add-card" onSubmit={(event) => void handleSaveUpload(event)}>
            <button
              type="button"
              className="emoji-upload-drop"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {selectedFile ? <Music2 size={22} /> : <Upload size={22} />}
              <div>
                <strong>{uploading ? 'Saving ringtone…' : selectedFile ? selectedFile.name : 'Choose audio file'}</strong>
                <span>MP3, WAV, OGG, M4A, or WebM · Max {maxLabel}{selectedFile ? ` (${formatFileSizeShort(selectedFile.size)})` : ''}</span>
              </div>
            </button>
            <div className="emoji-add-fields">
              <label htmlFor="workspace-ringtone-name">
                <span>Name</span>
                <input
                  id="workspace-ringtone-name"
                  value={draftName}
                  onChange={(event) => setDraftName(event.target.value)}
                  placeholder="e.g. Morning Bell"
                  maxLength={80}
                  autoFocus={shouldAutoFocusInput()}
                />
              </label>
              <div className="emoji-add-buttons">
                <button type="button" className="secondary-button" onClick={() => { setAdding(false); setSelectedFile(null); setDraftName(''); }}>Cancel</button>
                <button type="submit" className="primary-button" disabled={!selectedFile || uploading}>
                  <Check size={14} />{uploading ? 'Saving…' : 'Save ringtone'}
                </button>
              </div>
            </div>
            <input
              ref={fileRef}
              className="visually-hidden"
              type="file"
              accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,.mp3,.wav,.ogg,.m4a,.webm"
              tabIndex={-1}
              aria-label="Choose custom ringtone file"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) handleChooseFile(file);
              }}
            />
          </form>
        )}

        {visibleCustom.length === 0 ? (
          <div className="settings-empty-state" role="status">
            <Volume2 size={24} />
            <strong>{customRingtones.length === 0 ? 'No custom ringtones yet' : 'No matching ringtones'}</strong>
            <span dir="auto">
              {customRingtones.length === 0
                ? `Click Upload ringtone to add a short audio clip (up to ${maxLabel}) for calendar events and reminders.`
                : 'Try a different search term.'}
            </span>
          </div>
        ) : (
          <div className="ringtone-list">
            {visibleCustom.map((entry) => {
              const isPlaying = playingId === entry.id;
              const isDefault = defaultRingtoneId === entry.id;
              return (
                <div className={`ringtone-row${isDefault ? ' is-default' : ''}`} key={entry.id}>
                  <button
                    type="button"
                    className={`ringtone-play-btn${isPlaying ? ' is-playing' : ''}`}
                    aria-label={isPlaying ? `Stop ${entry.name}` : `Play ${entry.name}`}
                    onClick={() => togglePreview(entry.id)}
                  >
                    {isPlaying ? <Square size={13} /> : <Play size={13} />}
                  </button>
                  <div className="ringtone-row-info">
                    {renaming === entry.id ? (
                      <input
                        className="ringtone-rename-input"
                        autoFocus={shouldAutoFocusInput()}
                        value={renameDraft}
                        aria-label={`Ringtone name ${entry.name}`}
                        onChange={(event) => setRenameDraft(event.target.value)}
                        onBlur={() => void commitRename(entry.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
                          if (event.key === 'Escape') { setRenaming(null); setRenameDraft(''); }
                        }}
                      />
                    ) : (
                      <strong dir="auto">{entry.name}</strong>
                    )}
                    <span dir="auto">
                      {formatFileSizeShort(entry.size)}
                      {entry.durationSec !== undefined ? ` · ${entry.durationSec.toFixed(1)}s` : ''}
                      {' · '}Added {formatAddedDate(entry.addedAt)}
                    </span>
                  </div>
                  {isDefault ? (
                    <span className="ringtone-default-pill"><Check size={12} />Default</span>
                  ) : (
                    <button
                      type="button"
                      className="secondary-button small"
                      onClick={() => void setDefaultRingtone(entry.id)}
                    >
                      Set default
                    </button>
                  )}
                  <WorkspacePopover
                    open={menuFor === entry.id}
                    onOpenChange={(open) => setMenuFor(open ? entry.id : null)}
                    className="album-entry-menu"
                    role="menu"
                    ariaLabel={`${entry.name} actions`}
                    align="end"
                    mobileSheet
                    trigger={
                      <button type="button" className="icon-button small" aria-label={`More actions for ${entry.name}`} aria-expanded={menuFor === entry.id}>
                        <MoreHorizontal size={14} />
                      </button>
                    }
                  >
                    <button type="button" role="menuitem" onClick={() => { setRenaming(entry.id); setRenameDraft(entry.name); setMenuFor(null); }}>
                      <Pencil size={13} />Rename
                    </button>
                    <button type="button" role="menuitem" className="danger-menu-item" onClick={() => { setMenuFor(null); void removeRingtone(entry.id); }}>
                      <Trash2 size={13} />Delete
                    </button>
                  </WorkspacePopover>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
