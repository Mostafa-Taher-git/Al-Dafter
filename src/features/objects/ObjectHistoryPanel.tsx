import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { HistoryIcon, LinkIcon, TemplateIcon } from '@/lib/icons';
import type { BacklinkItem, ObjectDetail, ObjectRevision } from '@/lib/types';
import { useEffect, useState } from 'react';

interface ObjectHistoryPanelProps {
  detail: ObjectDetail;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onRestored: (detail: ObjectDetail) => void;
  onOpenObject: (id: string) => void;
}

export function ObjectHistoryPanel({
  detail,
  onError,
  onNotice,
  onRestored,
  onOpenObject,
}: ObjectHistoryPanelProps): React.ReactElement {
  const objectId = detail.object.id;
  const [revisions, setRevisions] = useState<ObjectRevision[]>([]);
  const [backlinks, setBacklinks] = useState<BacklinkItem[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.revisions.list(objectId),
      api.search.backlinks(objectId),
    ])
      .then(([revs, links]) => {
        if (!cancelled) {
          setRevisions(revs);
          setBacklinks(links);
        }
      })
      .catch((cause) => {
        if (!cancelled) onError(errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, [objectId, onError, detail.object.updatedAt]);

  const restore = async (revisionId: string): Promise<void> => {
    setBusy(true);
    try {
      const restored = await api.revisions.restore(revisionId);
      onRestored(restored);
      onNotice('Revision restored. The previous state is kept in history.');
      setRevisions(await api.revisions.list(objectId));
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const saveAsTemplate = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!templateName.trim()) return;
    setBusy(true);
    try {
      await api.templates.createFromObject(objectId, templateName.trim());
      setTemplateName('');
      onNotice('Saved as a reusable template.');
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="history-panel">
      <section className="panel">
        <h3><HistoryIcon size={14} /> Revision history</h3>
        <p className="muted small">Every edit keeps its previous state. Restoring is non-destructive.</p>
        {revisions.length === 0 ? (
          <p className="muted small">No earlier revisions yet.</p>
        ) : (
          <ul className="revision-list">
            {revisions.map((rev, index) => (
              <li key={rev.id} className="revision-row">
                <div className="revision-info">
                  <strong dir="auto">{rev.title || 'Untitled'}</strong>
                  <span className="muted small">
                    {formatDate(rev.createdAt)} · {rev.reason}
                    {index === 0 ? ' · latest' : ''}
                  </span>
                  <span className="revision-excerpt" dir="auto">
                    {rev.content.replace(/[#*`>\[\]]/g, '').trim().slice(0, 80) || 'Empty'}
                  </span>
                </div>
                <button
                  type="button"
                  className="button"
                  disabled={busy}
                  onClick={() => void restore(rev.id)}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h3><LinkIcon size={14} /> Backlinks</h3>
        <p className="muted small">Objects that mention this one with [[wiki links]].</p>
        {backlinks.length === 0 ? (
          <p className="muted small">No backlinks found.</p>
        ) : (
          <div className="backlink-list">
            {backlinks.map((link, index) => (
              <button
                key={`${link.sourceObjectId}-${index}`}
                type="button"
                className="backlink-row"
                onClick={() => onOpenObject(link.sourceObjectId)}
                title={link.sourceTitle}
              >
                <span className="pill">{link.sourceTypeName}</span>
                <span dir="auto">{link.sourceTitle}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h3><TemplateIcon size={14} /> Save as template</h3>
        <form className="inline-form" onSubmit={saveAsTemplate}>
          <input
            className="input"
            value={templateName}
            onChange={(event) => setTemplateName(event.target.value)}
            placeholder="Template name"
            dir="auto"
          />
          <button className="button" type="submit" disabled={busy || !templateName.trim()}>
            Save
          </button>
        </form>
      </section>
    </div>
  );
}
