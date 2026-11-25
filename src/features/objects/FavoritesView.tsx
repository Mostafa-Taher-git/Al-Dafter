import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import { StarIcon } from '@/lib/icons';
import type { ObjectListItem } from '@/lib/types';

interface FavoritesViewProps {
  items: ObjectListItem[];
  onOpenObject: (id: string) => void;
  onRemoveFavorite: (id: string) => void;
}

export function FavoritesView({ items, onOpenObject, onRemoveFavorite }: FavoritesViewProps): React.ReactElement {
  return (
    <section className="space-view" aria-label="Favorites">
      <header className="space-header">
        <div>
          <h2>Favorites</h2>
          <p className="muted small">Quick access to the objects you use most.</p>
        </div>
      </header>
      <div className="object-list" role="list">
        {items.map((item) => (
          <div key={item.placementId} className="object-row favorite-row">
            <button
              type="button"
              className="object-open"
              onClick={() => onOpenObject(item.object.id)}
            >
              <span className={`type-badge type-${item.object.typeName}`}>
                {typeLabel(item.object.typeName)}
              </span>
              <span className="object-main">
                <span className="object-title" dir="auto">
                  {displayTitle(item.object.title, item.alias)}
                </span>
                <span className="muted small">Updated {formatDate(item.object.updatedAt)}</span>
              </span>
            </button>
            <button
              type="button"
              className="icon-button star-button"
              title="Remove from favorites"
              aria-label="Remove from favorites"
              onClick={() => onRemoveFavorite(item.object.id)}
            >
              <StarIcon size={18} filled />
            </button>
          </div>
        ))}
        {items.length === 0 && (
          <div className="empty">
            <StarIcon size={28} />
            <h3>No favorites yet</h3>
            <p className="muted small">Star any object to pin it here for quick access.</p>
          </div>
        )}
      </div>
    </section>
  );
}
