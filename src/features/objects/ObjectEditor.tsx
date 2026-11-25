import { typeLabel } from '@/lib/format';
import type { ObjectDetail, Space } from '@/lib/types';
import { useEffect, useState } from 'react';

interface ObjectEditorProps {
  detail: ObjectDetail;
  spaces: Space[];
  busy: boolean;
  onClose: () => void;
  onSave: (id: string, patch: { title: string; content: string }) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onArchiveToggle: (detail: ObjectDetail) => Promise<void>;
  onTrash: (id: string) => Promise<void>;
  onAddPlacement: (objectId: string, spaceId: string, alias: string) => Promise<void>;
  onRemovePlacement: (placementId: string) => Promise<void>;
  onMoveHome: (objectId: string, spaceId: string) => Promise<void>;
}

export function ObjectEditor({
  detail,
  spaces,
  busy,
  onClose,
  onSave,
  onDuplicate,
  onArchiveToggle,
  onTrash,
  onAddPlacement,
  onRemovePlacement,
  onMoveHome,
}: ObjectEditorProps): React.ReactElement {
  const [title, setTitle] = useState(detail.object.title);
  const [content, setContent] = useState(detail.object.content);
  const [linkSpaceId, setLinkSpaceId] = useState('');
  const [linkAlias, setLinkAlias] = useState('');
  const [moveSpaceId, setMoveSpaceId] = useState('');

  useEffect(() => {
    setTitle(detail.object.title);
    setContent(detail.object.content);
  }, [detail.object.id, detail.object.updatedAt, detail.object.title, detail.object.content]);

  useEffect(() => {
    const home = detail.placements.find((placement) => placement.kind === 'home');
    const fallback = spaces.find((space) => space.id !== home?.spaceId) ?? spaces[0];
    const moveTarget = spaces.find((space) => space.id !== home?.spaceId);
    setLinkSpaceId(fallback?.id ?? '');
    setMoveSpaceId(moveTarget?.id ?? '');
    setLinkAlias('');
  }, [detail.object.id, detail.placements, spaces]);

  const homeSpaceId =
    detail.placements.find((placement) => placement.kind === 'home')?.spaceId ?? null;
  const moveTargets = spaces.filter((space) => space.id !== homeSpaceId);

  const dirty = title !== detail.object.title || content !== detail.object.content;
  const spaceName = (id: string): string =>
    spaces.find((space) => space.id === id)?.name ?? 'Unknown space';

  const submitSave = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    await onSave(detail.object.id, { title, content });
  };

  const submitLink = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!linkSpaceId) return;
    await onAddPlacement(detail.object.id, linkSpaceId, linkAlias);
    setLinkAlias('');
  };

  return (
    <aside className="editor" aria-label="Object editor">
      <header className="editor-header">
        <div className="editor-heading">
          <span className={`type-badge type-${detail.object.typeName}`}>
            {typeLabel(detail.object.typeName)}
          </span>
          {detail.object.archivedAt && <span className="pill">Archived</span>}
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close editor">
          ×
        </button>
      </header>

      <form className="editor-form" onSubmit={submitSave}>
        <label className="field">
          <span>Title</span>
          <input
            className="input title-input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            dir="auto"
          />
        </label>
        <label className="field">
          <span>Content (Markdown)</span>
          <textarea
            className="textarea"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            rows={10}
            dir="auto"
            placeholder="Write in Markdown…"
          />
        </label>
        <div className="row-actions">
          <button className="button primary" type="submit" disabled={!dirty || busy}>
            Save
          </button>
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => onDuplicate(detail.object.id)}
          >
            Duplicate
          </button>
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => onArchiveToggle(detail)}
          >
            {detail.object.archivedAt ? 'Unarchive' : 'Archive'}
          </button>
          <button
            className="button danger"
            type="button"
            disabled={busy}
            onClick={() => onTrash(detail.object.id)}
          >
            Move to Trash
          </button>
        </div>
      </form>

      <section className="panel">
        <h3>Placements</h3>
        <p className="muted small">
          One home placement plus optional linked placements. Removing a link never deletes
          the object.
        </p>
        <ul className="placement-list">
          {detail.placements.map((placement) => (
            <li key={placement.id} className="placement-row">
              <span className={placement.kind === 'home' ? 'pill is-home' : 'pill'}>
                {placement.kind === 'home' ? 'Home' : 'Linked'}
              </span>
              <span className="grow">{spaceName(placement.spaceId)}</span>
              {placement.alias && <span className="muted small">{placement.alias}</span>}
              {placement.kind === 'linked' && (
                <button
                  type="button"
                  className="link-button"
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
            onChange={(event) => setLinkSpaceId(event.target.value)}
            aria-label="Link to space"
          >
            {spaces.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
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
          <button className="button" type="submit" disabled={busy || !linkSpaceId}>
            Link
          </button>
        </form>

        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (moveSpaceId) void onMoveHome(detail.object.id, moveSpaceId);
          }}
        >
          <select
            className="select compact"
            value={moveSpaceId}
            onChange={(event) => setMoveSpaceId(event.target.value)}
            aria-label="Move home placement"
            disabled={moveTargets.length === 0}
          >
            {moveTargets.length === 0 && <option value="">No other space</option>}
            {moveTargets.map((space) => (
              <option key={space.id} value={space.id}>
                {space.name}
              </option>
            ))}
          </select>
          <button className="button" type="submit" disabled={busy || !moveSpaceId}>
            Move home here
          </button>
        </form>
      </section>
    </aside>
  );
}
