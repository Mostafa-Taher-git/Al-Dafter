import { api } from '@/lib/api';
import { buildFolderTree, flattenFolderTree } from '@/lib/folders';
import { typeLabel } from '@/lib/format';
import {
  ArchiveIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  HistoryIcon,
  LinkIcon,
  NoteIcon,
  StarIcon,
  TagIcon,
  TrashIcon,
} from '@/lib/icons';
import type { Folder, ObjectDetail, ObjectListItem, Space } from '@/lib/types';
import { ObjectHistoryPanel } from './ObjectHistoryPanel';
import { ObjectMetadataPanel } from './ObjectMetadataPanel';
import { MarkdownPreview } from './MarkdownPreview';
import { useEffect, useMemo, useRef, useState } from 'react';

type EditorTab = 'content' | 'placements' | 'metadata' | 'history';

interface ObjectEditorProps {
  detail: ObjectDetail;
  spaceId: string | null;
  spaceObjects: ObjectListItem[];
  spaces: Space[];
  busy: boolean;
  favorite: boolean;
  onClose: () => void;
  onSave: (id: string, patch: { title: string; content: string }) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onArchiveToggle: (detail: ObjectDetail) => Promise<void>;
  onTrash: (id: string) => Promise<void>;
  onAddPlacement: (
    objectId: string,
    spaceId: string,
    folderId: string | null,
    alias: string,
  ) => Promise<void>;
  onUpdatePlacement: (placementId: string, alias: string) => Promise<void>;
  onRemovePlacement: (placementId: string) => Promise<void>;
  onMoveHome: (objectId: string, spaceId: string, folderId: string | null) => Promise<void>;
  onToggleFavorite: (id: string) => void;
  onRestored: (detail: ObjectDetail) => void;
  onOpenObject: (id: string) => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onMetadataMutated: () => Promise<void>;
}

export function ObjectEditor({
  detail,
  spaceId,
  spaceObjects,
  spaces,
  busy,
  favorite,
  onClose,
  onSave,
  onDuplicate,
  onArchiveToggle,
  onTrash,
  onAddPlacement,
  onUpdatePlacement,
  onRemovePlacement,
  onMoveHome,
  onToggleFavorite,
  onRestored,
  onOpenObject,
  onError,
  onNotice,
  onMetadataMutated,
}: ObjectEditorProps): React.ReactElement {
  const [tab, setTab] = useState<EditorTab>('content');
  const [mode, setMode] = useState<'visual' | 'markdown'>('markdown');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(detail.object.title);
  const [content, setContent] = useState(detail.object.content);
  const [linkSpaceId, setLinkSpaceId] = useState('');
  const [linkFolderId, setLinkFolderId] = useState('');
  const [linkFolders, setLinkFolders] = useState<Folder[]>([]);
  const [linkAlias, setLinkAlias] = useState('');
  const [moveSpaceId, setMoveSpaceId] = useState('');
  const [moveFolderId, setMoveFolderId] = useState('');
  const [moveFolders, setMoveFolders] = useState<Folder[]>([]);
  const [editingPlacementId, setEditingPlacementId] = useState<string | null>(null);
  const [editingAlias, setEditingAlias] = useState('');

  const dirty = title !== detail.object.title || content !== detail.object.content;

  useEffect(() => {
    setTitle(detail.object.title);
    setContent(detail.object.content);
    setEditingPlacementId(null);
  }, [detail.object.id, detail.object.updatedAt, detail.object.title, detail.object.content]);

  useEffect(() => {
    const home = detail.placements.find((placement) => placement.kind === 'home');
    const fallback = spaces.find((space) => space.id !== home?.spaceId) ?? spaces[0];
    setLinkSpaceId(fallback?.id ?? '');
    setMoveSpaceId(home?.spaceId ?? spaces[0]?.id ?? '');
    setMoveFolderId(home?.folderId ?? '');
    setLinkAlias('');
    setLinkFolderId('');
  }, [detail.object.id, detail.placements, spaces]);

  useEffect(() => {
    if (!linkSpaceId) {
      setLinkFolders([]);
      return;
    }
    let cancelled = false;
    void api.folders.list(linkSpaceId).then((rows) => {
      if (!cancelled) setLinkFolders(rows);
    }).catch(() => {
      if (!cancelled) setLinkFolders([]);
    });
    return () => { cancelled = true; };
  }, [linkSpaceId]);

  useEffect(() => {
    if (!moveSpaceId) {
      setMoveFolders([]);
      return;
    }
    let cancelled = false;
    void api.folders.list(moveSpaceId).then((rows) => {
      if (!cancelled) setMoveFolders(rows);
    }).catch(() => {
      if (!cancelled) setMoveFolders([]);
    });
    return () => { cancelled = true; };
  }, [moveSpaceId]);

  // Ctrl/Cmd+S saves from anywhere in the editor.
  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (dirty && !busy) void onSave(detail.object.id, { title, content });
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [title, content, dirty, busy, detail.object.id, onSave]);

  const flatLinkFolders = useMemo(
    () => flattenFolderTree(buildFolderTree(linkFolders)),
    [linkFolders],
  );
  const flatMoveFolders = useMemo(
    () => flattenFolderTree(buildFolderTree(moveFolders)),
    [moveFolders],
  );

  const words = content.trim() ? content.trim().split(/\s+/).length : 0;
  const spaceName = (id: string): string =>
    spaces.find((space) => space.id === id)?.name ?? 'Unknown space';

  const submitSave = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    await onSave(detail.object.id, { title, content });
  };

  const submitLink = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!linkSpaceId) return;
    await onAddPlacement(detail.object.id, linkSpaceId, linkFolderId || null, linkAlias);
    setLinkAlias('');
    setLinkFolderId('');
  };

  const insertMarkdown = (before: string, after = ''): void => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = content.slice(start, end);
    const next = `${content.slice(0, start)}${before}${selected}${after}${content.slice(end)}`;
    setContent(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: React.ReactNode }> = [
    { id: 'content', label: 'Content', icon: <NoteIcon size={14} /> },
    { id: 'placements', label: 'Placements', icon: <LinkIcon size={14} /> },
    { id: 'metadata', label: 'Properties', icon: <TagIcon size={14} /> },
    { id: 'history', label: 'History', icon: <HistoryIcon size={14} /> },
  ];

  return (
    <aside className="editor" aria-label="Object editor">
      <header className="editor-header">
        <div className="editor-heading">
          <span className={`type-badge type-${detail.object.typeName}`}>
            {typeLabel(detail.object.typeName)}
          </span>
          {detail.object.archivedAt && <span className="pill">Archived</span>}
          {dirty && <span className="pill is-unsaved">Unsaved</span>}
        </div>
        <div className="editor-header-actions">
          <button
            type="button"
            className={favorite ? 'icon-button is-starred' : 'icon-button'}
            title={favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={() => onToggleFavorite(detail.object.id)}
          >
            <StarIcon size={18} filled={favorite} />
          </button>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close editor">
            <CloseIcon />
          </button>
        </div>
      </header>

      <nav className="editor-tabs" aria-label="Editor sections">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? 'editor-tab is-active' : 'editor-tab'}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>

      <div className="editor-body">
        {tab === 'content' && (
          <>
            <div className="editor-modes" role="tablist" aria-label="Editor modes">
              <button type="button" role="tab" aria-selected={mode === 'visual'}
                className={mode === 'visual' ? 'mode-tab is-active' : 'mode-tab'}
                onClick={() => setMode('visual')}>Visual</button>
              <button type="button" role="tab" aria-selected={mode === 'markdown'}
                className={mode === 'markdown' ? 'mode-tab is-active' : 'mode-tab'}
                onClick={() => setMode('markdown')}>Markdown</button>
            </div>
            <div className="placement-banner">
              <LinkIcon size={14} />
              <span>Single source of truth · Placed in {detail.placements.map((p) => spaceName(p.spaceId)).join(' and ') || 'no spaces'}</span>
            </div>
            <form className="editor-form" onSubmit={submitSave}>
              {mode === 'markdown' && (
                <div className="editor-toolbar" aria-label="Formatting">
                  <button type="button" onClick={() => insertMarkdown('# ')} title="Heading 1">H1</button>
                  <button type="button" onClick={() => insertMarkdown('## ')} title="Heading 2">H2</button>
                  <span className="toolbar-sep" aria-hidden="true" />
                  <button type="button" onClick={() => insertMarkdown('**', '**')} title="Bold"><strong>B</strong></button>
                  <button type="button" onClick={() => insertMarkdown('*', '*')} title="Italic"><em>I</em></button>
                  <button type="button" onClick={() => insertMarkdown('- [ ] ')} title="Checklist">✓</button>
                  <button type="button" onClick={() => insertMarkdown('`', '`')} title="Code">&lt;/&gt;</button>
                  <button type="button" onClick={() => insertMarkdown('[[', ']]')} title="Link object">🔗</button>
                  <span className="toolbar-hint muted small">Type / for blocks</span>
                </div>
              )}
              <label className="field">
                <span>Title</span>
                <input
                  className="input title-input"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  dir="auto"
                  placeholder="Untitled"
                />
              </label>
              {mode === 'markdown' ? (
                <label className="field">
                  <span>
                    Content (Markdown) <span className="muted">· {words} words · Ctrl+S to save</span>
                  </span>
                  <textarea
                    ref={textareaRef}
                    className="textarea"
                    value={content}
                    onChange={(event) => setContent(event.target.value)}
                    rows={14}
                    dir="auto"
                    placeholder="Write in Markdown… Use [[Object title]] to link objects."
                  />
                </label>
              ) : (
                <div className="field">
                  <span>Preview <span className="muted">· {words} words</span></span>
                  <MarkdownPreview source={content} />
                </div>
              )}
              <div className="row-actions">
                <button className="button primary" type="submit" disabled={!dirty || busy}>
                  <CheckIcon size={14} /> Save
                </button>
                <button className="button" type="button" disabled={busy} onClick={() => onDuplicate(detail.object.id)}>
                  <CopyIcon size={14} /> Duplicate
                </button>
                <button className="button" type="button" disabled={busy} onClick={() => onArchiveToggle(detail)}>
                  <ArchiveIcon size={14} /> {detail.object.archivedAt ? 'Unarchive' : 'Archive'}
                </button>
                <button className="button danger" type="button" disabled={busy} onClick={() => onTrash(detail.object.id)}>
                  <TrashIcon size={14} /> Trash
                </button>
              </div>
              <p className="muted small editor-timestamps">
                Created {new Date(detail.object.createdAt).toLocaleString()} · Last updated{' '}
                {new Date(detail.object.updatedAt).toLocaleString()}
              </p>
            </form>
          </>
        )}

        {tab === 'placements' && (
          <section className="panel">
            <h3><LinkIcon size={14} /> Placements</h3>
            <p className="muted small">
              One home placement plus optional linked placements. Removing a link never deletes
              the object.
            </p>
            <ul className="placement-list">
              {detail.placements.map((placement) => (
                <li key={placement.id} className="placement-row">
                  <span className={placement.kind === 'home' ? 'pill is-home' : 'pill'}>
                    {placement.kind === 'home' ? <><StarIcon size={11} filled /> Home</> : 'Linked'}
                  </span>
                  <span className="grow">{spaceName(placement.spaceId)}</span>
                  {editingPlacementId === placement.id ? (
                    <form
                      className="inline-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void onUpdatePlacement(placement.id, editingAlias).then(() =>
                          setEditingPlacementId(null),
                        );
                      }}
                    >
                      <input
                        className="input"
                        value={editingAlias}
                        onChange={(event) => setEditingAlias(event.target.value)}
                        placeholder="Display alias"
                        dir="auto"
                        autoFocus
                      />
                      <button className="button" type="submit" disabled={busy}>Save</button>
                    </form>
                  ) : (
                    <>
                      {placement.alias && <span className="muted small">{placement.alias}</span>}
                      <button
                        type="button"
                        className="link-button"
                        disabled={busy}
                        onClick={() => {
                          setEditingPlacementId(placement.id);
                          setEditingAlias(placement.alias ?? '');
                        }}
                      >
                        Alias
                      </button>
                    </>
                  )}
                  {placement.kind === 'linked' && (
                    <button
                      type="button"
                      className="link-button danger"
                      disabled={busy}
                      onClick={() => onRemovePlacement(placement.id)}
                    >
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>

            <form className="inline-form" onSubmit={submitLink}>
              <select
                className="select compact"
                value={linkSpaceId}
                onChange={(event) => {
                  setLinkSpaceId(event.target.value);
                  setLinkFolderId('');
                }}
                aria-label="Link to space"
              >
                {spaces.map((space) => (
                  <option key={space.id} value={space.id}>{space.name}</option>
                ))}
              </select>
              <select
                className="select compact"
                value={linkFolderId}
                onChange={(event) => setLinkFolderId(event.target.value)}
                aria-label="Link target folder"
              >
                <option value="">Space root</option>
                {flatLinkFolders.map((node) => (
                  <option key={node.folder.id} value={node.folder.id}>
                    {'  '.repeat(node.depth)}{node.folder.name}
                  </option>
                ))}
              </select>
              <input
                className="input"
                value={linkAlias}
                onChange={(event) => setLinkAlias(event.target.value)}
                placeholder="Alias (optional)"
                dir="auto"
              />
              <button className="button" type="submit" disabled={busy || !linkSpaceId}>Link</button>
            </form>

            <form
              className="inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (moveSpaceId) void onMoveHome(detail.object.id, moveSpaceId, moveFolderId || null);
              }}
            >
              <select
                className="select compact"
                value={moveSpaceId}
                onChange={(event) => {
                  setMoveSpaceId(event.target.value);
                  setMoveFolderId('');
                }}
                aria-label="Move home placement"
                disabled={spaces.length === 0}
              >
                {spaces.length === 0 && <option value="">No space</option>}
                {spaces.map((space) => (
                  <option key={space.id} value={space.id}>{space.name}</option>
                ))}
              </select>
              <select
                className="select compact"
                value={moveFolderId}
                onChange={(event) => setMoveFolderId(event.target.value)}
                aria-label="Move home target folder"
              >
                <option value="">Space root</option>
                {flatMoveFolders.map((node) => (
                  <option key={node.folder.id} value={node.folder.id}>
                    {'  '.repeat(node.depth)}{node.folder.name}
                  </option>
                ))}
              </select>
              <button className="button" type="submit" disabled={busy || !moveSpaceId}>
                Move home
              </button>
            </form>
          </section>
        )}

        {tab === 'metadata' && (
          <ObjectMetadataPanel
            detail={detail}
            spaceId={spaceId}
            spaceObjects={spaceObjects}
            onError={onError}
            onNotice={onNotice}
            onMutated={onMetadataMutated}
          />
        )}

        {tab === 'history' && (
          <ObjectHistoryPanel
            detail={detail}
            onError={onError}
            onNotice={onNotice}
            onRestored={onRestored}
            onOpenObject={onOpenObject}
          />
        )}
      </div>
    </aside>
  );
}
