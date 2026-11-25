import { api, errorMessage } from '@/lib/api';
import { displayTitle, typeLabel } from '@/lib/format';
import type { SearchHit, Space } from '@/lib/types';
import { useEffect, useState } from 'react';

export function TasksView({ spaces, onOpenObject, onError }: {
  spaces: Space[]; onOpenObject: (id: string) => void; onError: (msg: string) => void;
}): React.ReactElement {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void api.search.query('', 'task', 100)
      .then((rows) => { if (!cancelled) setHits(rows); })
      .catch((cause) => { if (!cancelled) onError(errorMessage(cause)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [onError]);

  const done = hits.filter((h) => h.object.content.includes('- [x]')).length;

  return (
    <section className="space-view">
      <header className="space-header">
        <div><h2 className="headline-lg">Tasks</h2><p className="muted small">{hits.length} task(s) · {done} completed</p></div>
      </header>
      {loading ? <p className="muted">Loading tasks…</p> : hits.length === 0 ? (
        <div className="empty"><h3>No tasks yet</h3><p className="muted small">Use quick capture and choose type “Task”.</p></div>
      ) : (
        <div className="object-list">
          {hits.map((hit) => (
            <button key={hit.object.id} type="button" className="object-row" onClick={() => onOpenObject(hit.object.id)}>
              <span className="task-check" aria-hidden="true">{hit.object.content.includes('- [x]') ? '✓' : ''}</span>
              <span className="object-main">
                <span className="object-title" dir="auto">{displayTitle(hit.object.title, null)}</span>
                <span className="muted small">{hit.homeSpaceName ?? 'Unknown space'} · {typeLabel(hit.object.typeName)}</span>
              </span>
              <span className="pill">{spaces.find((s) => s.id === hit.homeSpaceId)?.name ?? '—'}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
