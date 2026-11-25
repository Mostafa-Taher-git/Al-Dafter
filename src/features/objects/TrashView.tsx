import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import type { ObjectListItem } from '@/lib/types';

interface TrashViewProps {
  items: ObjectListItem[];
  busy: boolean;
  onRestore: (id: string) => Promise<void>;
  onClose: () => void;
}

export function TrashView({
  items,
  busy,
  onRestore,
  onClose,
}: TrashViewProps): React.ReactElement {
  return (
    <section className="space-view" aria-label="Trash">
      <header className="space-header">
        <div>
          <h2>Trash</h2>
          <p className="muted small">
            {items.length} trashed object{items.length === 1 ? '' : 's'}. Restoring returns an
            object to its placements.
          </p>
        </div>
        <button type="button" className="button" onClick={onClose}>
          Back to space
        </button>
      </header>

      <div className="object-list" role="list">
        {items.map((item) => (
          <div key={item.object.id} role="listitem" className="object-row trash-row">
            <span className={`type-badge type-${item.object.typeName}`}>
              {typeLabel(item.object.typeName)}
            </span>
            <span className="object-main">
              <span className="object-title" dir="auto">
                {displayTitle(item.object.title, item.alias)}
              </span>
              <span className="muted small">
                Trashed {item.object.deletedAt ? formatDate(item.object.deletedAt) : 'recently'}
              </span>
            </span>
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => void onRestore(item.object.id)}
            >
              Restore
            </button>
          </div>
        ))}
        {items.length === 0 && (
          <div className="empty">
            <p>Trash is empty.</p>
            <p className="muted small">Objects moved to Trash appear here until restored.</p>
          </div>
        )}
      </div>
    </section>
  );
}
