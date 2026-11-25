import { useI18n } from '@/features/i18n';
import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import { BoltIcon, FolderIcon, StarIcon } from '@/lib/icons';
import { GeometricPattern } from '@/features/brand/GeometricPattern';
import type { ObjectListItem, Space } from '@/lib/types';
import type { Destination } from './navigation';

interface HomeDashboardProps {
  spaces: Space[];
  objects: ObjectListItem[];
  favorites: ObjectListItem[];
  workspaceName: string;
  onOpenObject: (id: string) => void;
  onNavigate: (d: Destination) => void;
  onSelectSpace: (id: string) => void;
  onQuickCapture: () => void;
  accent?: string | null;
}

export function HomeDashboard({
  spaces, objects, favorites, workspaceName, onOpenObject, onNavigate, onQuickCapture, onSelectSpace, accent,
}: HomeDashboardProps): React.ReactElement {
  const { t } = useI18n();
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const tasks = objects.filter((o) => o.object.typeName === 'task');
  const done = tasks.filter((o) => o.object.content.includes('- [x]')).length;
  const inbox = spaces.find((s) => s.name.toLowerCase() === 'inbox') ?? spaces[0];
  const inboxCount = inbox ? objects.filter((o) => o.placementKind === 'home' && o.object.title).length : 0;

  return (
    <section className="home-dashboard">
      <div className="page-head identity-panel" style={accent ? { ['--workspace-accent' as string]: accent } : undefined}>
        <div>
          <h1 className="headline-lg">{workspaceName || t('personal')}</h1>
          <p className="muted">{today} · Local vault · {spaces.length} space{spaces.length === 1 ? '' : 's'}</p>
        </div>
        <GeometricPattern variant="rub" size={92} opacity={0.16} className="identity-glyph" />
        <button type="button" className="button" onClick={onQuickCapture}><BoltIcon size={15} /> {t('quickCapture')}</button>
      </div>

      <div className="capture-card">
        <div className="capture-row"><BoltIcon size={18} /><span className="muted">Write or paste anything to save immediately to Inbox…</span></div>
        <div className="capture-footer">
          <button type="button" className="chip is-active" onClick={() => onNavigate('space')}>Unclassified</button>
          <button type="button" className="chip" onClick={() => onNavigate('space')}>Note</button>
          <button type="button" className="chip" onClick={() => onNavigate('tasks')}>Task</button>
          <button type="button" className="button primary capture-save" onClick={onQuickCapture}>Save to Inbox</button>
        </div>
      </div>

      <div className="dash-grid">
        <article className="dash-card">
          <header className="dash-card-head"><div><h2 className="headline-sm">Today's tasks</h2><p className="muted small">Due or scheduled today</p></div><span className="mono">{tasks.length ? `${done} / ${tasks.length} done` : 'None'}</span></header>
          {tasks.length === 0 ? (
            <p className="muted small">No tasks yet. Use quick capture with type “Task”.</p>
          ) : (
            <ul className="dash-list">
              {tasks.slice(0, 6).map((item) => (
                <li key={item.placementId}>
                  <button type="button" onClick={() => onOpenObject(item.object.id)}>
                    <span className="task-check" aria-hidden="true">{item.object.content.includes('- [x]') ? '✓' : ''}</span>
                    <span dir="auto">{displayTitle(item.object.title, item.alias)}</span>
                  </button>
                  <span className="type-badge">{typeLabel(item.object.typeName)}</span>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="dash-card">
          <header className="dash-card-head"><div><h2 className="headline-sm">Inbox summary</h2><p className="muted small">{inboxCount} item(s) awaiting triage</p></div><span className="gold-icon"><BoltIcon size={18} /></span></header>
          {objects.length === 0 ? (
            <p className="muted small">Your Inbox is empty. Capture something to begin.</p>
          ) : (
            <ul className="dash-snippets">
              {objects.slice(0, 4).map((item) => (
                <li key={item.placementId}>
                  <button type="button" onClick={() => onOpenObject(item.object.id)}>
                    <span dir="auto">{displayTitle(item.object.title, item.alias)}</span>
                    <span className="mono muted">{typeLabel(item.object.typeName)} · {formatDate(item.object.updatedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <footer className="dash-card-foot"><button type="button" className="link-button" onClick={() => onNavigate('inbox')}>Process Inbox →</button></footer>
        </article>
      </div>

      <section className="dash-section">
        <div className="dash-section-head"><h2 className="headline-sm">Active spaces</h2><button className="link-button" onClick={() => onNavigate('space')}>View all</button></div>
        <div className="project-grid">
          {spaces.length === 0 && <p className="muted">No spaces yet. Create one in the sidebar.</p>}
          {spaces.map((space) => (
            <button key={space.id} type="button" className="project-card" onClick={() => { onNavigate('space'); onSelectSpace(space.id); }}>
              <span className="project-title"><FolderIcon size={16} /> {space.name}</span>
              <span className="muted small">{objects.filter((o) => o.object.typeName === 'task').length} tasks · {objects.length} objects</span>
            </button>
          ))}
        </div>
      </section>

      <section className="dash-section">
        <div className="dash-section-head"><h2 className="headline-sm">Favorites</h2><button className="link-button" onClick={() => onNavigate('favorites')}>View all</button></div>
        <div className="project-grid">
          {favorites.length === 0 && <p className="muted small">Star an object to pin it here.</p>}
          {favorites.slice(0, 3).map((item) => (
            <button key={item.placementId} type="button" className="project-card" onClick={() => onOpenObject(item.object.id)}>
              <span className="project-title"><StarIcon size={15} /> <span dir="auto">{displayTitle(item.object.title, item.alias)}</span></span>
              <span className="muted small">{typeLabel(item.object.typeName)}</span>
            </button>
          ))}
        </div>
      </section>
    </section>
  );
}
