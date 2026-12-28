import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CheckSquare2, FilePlus2, Search, SlidersHorizontal, Star, X } from 'lucide-react';
import { api } from '../api';
import type { AppSettings, DatabaseColumn, DatabaseDetail, DatabaseRecord, DatabaseRowRecord, HomeSettings, HomeWidgetType, PageRecord } from '../../shared/types.js';
import { PageCoverSurface, PageIcon } from './PageIcon';
import { IconPicker } from './IconPicker';
import { WorkspacePopover } from './RadixUI';
import { renderGreeting } from '../greeting.js';
import { getLockedSectionForDatabase, getLockedSectionForPage } from '../../shared/section-lock.js';

type HomeSettingsUpdate = Partial<HomeSettings> | ((current: HomeSettings) => Partial<HomeSettings>);

const DEFAULT_HOME: HomeSettings = {
  greeting: 'Welcome back, {name}',
  quickNote: '',
  icon: '👋',
  widgets: [
    { id: 'recent', type: 'recent', enabled: true },
    { id: 'tasks', type: 'tasks', enabled: true },
    { id: 'quick-note', type: 'quickNote', enabled: true },
    { id: 'favorites', type: 'favorites', enabled: true },
  ],
};

const WIDGET_LABELS: Record<HomeWidgetType, string> = {
  recent: 'Recently visited',
  tasks: 'My tasks',
  quickNote: 'Quick notes',
  favorites: 'Favorites',
};

interface HomeTask {
  database: DatabaseRecord;
  row: DatabaseRowRecord;
  titleColumn: DatabaseColumn;
  statusColumn?: DatabaseColumn;
  doneColumn?: DatabaseColumn;
  dateColumn?: DatabaseColumn;
}

function titleOf(task: HomeTask): string {
  return String(task.row.cells[task.titleColumn.id] ?? 'Untitled');
}

function HomeViewBase({ settings, profileName, pages, databases, unlockedSections, onOpenPage, onOpenDatabase, onNewPage, onSearch, onSettings, onError }: {
  settings: AppSettings;
  profileName: string;
  pages: PageRecord[];
  databases: DatabaseRecord[];
  unlockedSections?: ReadonlyMap<string, number>;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onNewPage: () => void;
  onSearch: () => void;
  onSettings: (patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)) => Promise<boolean>;
  onError: (message: string) => void;
}): React.ReactElement {
  const unlockedMap = useMemo(() => unlockedSections ?? new Map<string, number>(), [unlockedSections]);
  const groups = settings.sidebarGroups ?? [];
  const home = settings.home ?? DEFAULT_HOME;
  const persistedNote = home.quickNote;
  const [greeting, setGreeting] = useState(home.greeting);
  const [note, setNote] = useState(home.quickNote);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [iconMenu, setIconMenu] = useState(false);
  const [iconAnchor, setIconAnchor] = useState<HTMLElement | null>(null);
  const [tasks, setTasks] = useState<HomeTask[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const greetingRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (document.activeElement !== noteRef.current) setNote(home.quickNote); }, [home.quickNote]);
  useEffect(() => setGreeting(home.greeting), [home.greeting]);

  // The greeting is a seamless heading: grow with its content, never a box.
  useEffect(() => {
    const input = greetingRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [greeting, profileName]);

  useEffect(() => {
    if (note === persistedNote) return;
    const timer = window.setTimeout(() => {
      void onSettings((current) => ({ home: { ...(current.home ?? DEFAULT_HOME), quickNote: note } }))
        .catch((error) => onError(error instanceof Error ? error.message : String(error)));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [note, persistedNote, onError, onSettings]);

  useEffect(() => {
    const flushNote = (): void => {
      if (note === persistedNote) return;
      void onSettings((current) => ({ home: { ...(current.home ?? DEFAULT_HOME), quickNote: note } }))
        .catch((error) => onError(error instanceof Error ? error.message : String(error)));
    };
    document.addEventListener('al-dafter:flush-blocks', flushNote);
    return () => document.removeEventListener('al-dafter:flush-blocks', flushNote);
  }, [note, persistedNote, onError, onSettings]);

  const unlockedDatabases = useMemo(
    () => databases.filter((database) => !getLockedSectionForDatabase(database, pages, groups, unlockedMap)),
    [databases, groups, pages, unlockedMap],
  );

  useEffect(() => {
    let cancelled = false;
    setLoadingTasks(true);
    void (async () => {
      const next: HomeTask[] = [];
      for (const database of unlockedDatabases.slice(0, 30)) {
        try {
          const detail = await api.databases.get(database.id);
          const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
          if (!titleColumn) continue;
          const statusColumn = detail.database.columns.find((column) => column.id === 'status' || column.type === 'status');
          const doneColumn = detail.database.columns.find((column) => column.id === 'done' || column.type === 'checkbox');
          const dateColumn = detail.database.columns.find((column) => column.type === 'date');
          for (const row of detail.rows) {
            if (row.pageId && getLockedSectionForPage(row.pageId, pages, groups, unlockedMap)) continue;
            const done = doneColumn ? Boolean(row.cells[doneColumn.id]) : statusColumn ? ['done', 'complete', 'completed'].includes(String(row.cells[statusColumn.id] ?? '').toLowerCase()) : false;
            if (done) continue;
            next.push({ database, row, titleColumn, statusColumn, doneColumn, dateColumn });
          }
        } catch {
          // A single unavailable database does not freeze the Home dashboard.
        }
      }
      if (!cancelled) {
        setTasks(next.sort((first, second) => {
          const firstDate = first.dateColumn ? Number(first.row.cells[first.dateColumn.id] ?? 0) : 0;
          const secondDate = second.dateColumn ? Number(second.row.cells[second.dateColumn.id] ?? 0) : 0;
          return firstDate - secondDate || second.row.updatedAt - first.row.updatedAt;
        }).slice(0, 8));
        setLoadingTasks(false);
      }
    })();
    return () => { cancelled = true; };
  }, [groups, pages, unlockedDatabases, unlockedMap]);

  const recent = useMemo(
    () => pages
      .filter((page) => !page.trashedAt && !page.hiddenInTree && !getLockedSectionForPage(page.id, pages, groups, unlockedMap))
      .sort((first, second) => second.updatedAt - first.updatedAt)
      .slice(0, 8),
    [groups, pages, unlockedMap],
  );
  const favorites = useMemo(
    () => pages
      .filter((page) => page.favorite && !page.trashedAt && !getLockedSectionForPage(page.id, pages, groups, unlockedMap))
      .slice(0, 8),
    [groups, pages, unlockedMap],
  );

  const saveHome = async (update: HomeSettingsUpdate): Promise<void> => {
    try {
      await onSettings((current) => {
        const home = current.home ?? DEFAULT_HOME;
        return { home: { ...home, ...(typeof update === 'function' ? update(home) : update) } };
      });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleWidget = (id: string): void => {
    void saveHome((current) => ({ widgets: current.widgets.map((widget) => widget.id === id ? { ...widget, enabled: !widget.enabled } : widget) }));
  };

  const moveWidget = (id: string, direction: -1 | 1): void => {
    void saveHome((current) => {
      const widgets = [...current.widgets];
      const index = widgets.findIndex((widget) => widget.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= widgets.length) return {};
      [widgets[index], widgets[target]] = [widgets[target]!, widgets[index]!];
      return { widgets };
    });
  };

  const toggleTask = async (task: HomeTask): Promise<void> => {
    if (getLockedSectionForDatabase(task.database, pages, groups, unlockedMap)
      || (task.row.pageId && getLockedSectionForPage(task.row.pageId, pages, groups, unlockedMap))) {
      onOpenDatabase(task.database.id);
      return;
    }
    try {
      if (task.doneColumn) {
        await api.databaseRows.update(task.row.id, { ...task.row.cells, [task.doneColumn.id]: !task.row.cells[task.doneColumn.id] }, task.row.revision);
      } else if (task.statusColumn) {
        const options = task.statusColumn.options ?? ['Not started', 'In progress', 'Done'];
        const current = String(task.row.cells[task.statusColumn.id] ?? '');
        const next = current === 'Done' ? options[0] ?? 'Not started' : 'Done';
        await api.databaseRows.update(task.row.id, { ...task.row.cells, [task.statusColumn.id]: next }, task.row.revision);
      }
      setTasks((current) => current.filter((item) => item.row.id !== task.row.id));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const renderPageCard = (page: PageRecord): React.ReactElement => (
    <button type="button" className="recent-page-card" key={page.id} onClick={() => onOpenPage(page.id)}>
      {page.cover ? <div className="recent-page-cover"><PageCoverSurface cover={page.cover} coverPosition={page.coverPosition} /></div> : <div className="recent-page-icon"><PageIcon name={page.icon || 'file-text'} size={28} /></div>}
      <div><strong dir="auto">{page.title || 'Untitled'}</strong><span>{new Date(page.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></div>
    </button>
  );

  const renderWidget = (type: HomeWidgetType): React.ReactElement => {
    if (type === 'recent') {
      return (
        <section className="home-widget" data-home-widget="recent">
          <div className="home-section-heading"><h2>Recently visited</h2><button type="button" onClick={onSearch}>View all</button></div>
          {recent.length ? <div className="recent-pages-grid">{recent.map(renderPageCard)}</div> : <div className="home-widget-empty"><Search size={22} /><span>Pages you open will appear here.</span></div>}
        </section>
      );
    }
    if (type === 'tasks') {
      return (
        <section className="home-widget" data-home-widget="tasks">
          <div className="home-section-heading"><h2>My tasks</h2><span>{tasks.length} open</span></div>
          {loadingTasks ? <div className="home-widget-empty">Loading tasks…</div> : tasks.length ? (
            <div className="home-task-list">
              {tasks.map((task) => (
                <div className="home-task-row" key={`${task.database.id}:${task.row.id}`}>
                  <button type="button" className="home-task-check" aria-label={`Complete ${titleOf(task)}`} onClick={() => void toggleTask(task)}><CheckSquare2 size={17} /></button>
                  <button type="button" className="home-task-title" onClick={() => task.row.pageId ? onOpenPage(task.row.pageId) : onOpenDatabase(task.database.id)} dir="auto">{titleOf(task)}</button>
                  <button type="button" className="home-task-source" onClick={() => onOpenDatabase(task.database.id)}>{task.database.name}</button>
                  {task.dateColumn && task.row.cells[task.dateColumn.id] ? <span className="home-task-date">{String(task.row.cells[task.dateColumn.id])}</span> : null}
                </div>
              ))}
            </div>
          ) : <div className="home-widget-empty"><CheckSquare2 size={22} /><span>No open tasks. You’re all caught up.</span></div>}
        </section>
      );
    }
    if (type === 'quickNote') {
      return (
        <section className="home-widget home-quick-note-widget" data-home-widget="quick-note">
          <div className="home-section-heading"><h2>Quick notes</h2><span>Saved locally and synced</span></div>
          <textarea ref={noteRef} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Jot down a thought, a list, or something for later…" aria-label="Home quick notes" dir="auto" />
        </section>
      );
    }
    return (
      <section className="home-widget" data-home-widget="favorites">
        <div className="home-section-heading"><h2>Favorites</h2><Star size={15} /></div>
        {favorites.length ? <div className="recent-pages-grid">{favorites.map(renderPageCard)}</div> : <div className="home-widget-empty"><Star size={22} /><span>Star a page to keep it close.</span></div>}
      </section>
    );
  };

  return (
    <section className="home-view home-view-live">
      <header className="home-header home-header-editable">
        <div className="home-greeting-icon-wrap">
          <button type="button" className="home-greeting-icon" aria-label="Change home icon" title="Change home icon"
            onClick={(event) => { setIconAnchor(event.currentTarget); setIconMenu(true); }}>
            <PageIcon name={home.icon || '👋'} size={40} />
          </button>
          {iconMenu && (
            <IconPicker
              value={home.icon || '👋'}
              anchor={iconAnchor}
              onSelect={(icon) => { setIconMenu(false); void saveHome({ icon }); }}
              onRemove={() => { setIconMenu(false); void saveHome({ icon: '👋' }); }}
              onClose={() => setIconMenu(false)}
              onError={onError}
            />
          )}
        </div>
        <textarea
          ref={greetingRef}
          className="home-greeting-input"
          rows={1}
          value={renderGreeting(greeting, profileName)}
          onChange={(event) => setGreeting(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          onBlur={() => { if (greeting.trim() && greeting !== home.greeting) void saveHome({ greeting: greeting.trim() }); }}
          aria-label="Home greeting"
          dir="auto"
        />
        <p>Pick up where you left off, capture a thought, or plan what’s next.</p>
      </header>
      <div className="home-quick-actions">
        <button type="button" onClick={onNewPage}><span><FilePlus2 size={20} /></span><strong>New page</strong><small>Capture a fresh idea</small></button>
        <button type="button" onClick={onSearch}><span><Search size={20} /></span><strong>Search</strong><small>Find anything in your workspace</small></button>
        <WorkspacePopover
          open={customizeOpen}
          onOpenChange={setCustomizeOpen}
          className="home-customize-panel"
          role="dialog"
          ariaLabel="Customize Home"
          trigger={<button type="button" aria-expanded={customizeOpen}><span><SlidersHorizontal size={20} /></span><strong>Customize</strong><small>Choose and reorder widgets</small></button>}
        >
          <div className="home-customize-header"><strong>Customize Home</strong><button type="button" className="icon-button small" aria-label="Close Home customization" onClick={() => setCustomizeOpen(false)}><X size={15} /></button></div>
          <p>Show, hide, and reorder your widgets. Changes sync with your paired devices.</p>
          {home.widgets.map((widget) => (
            <div className="home-customize-row" key={widget.id}>
              <label><input type="checkbox" checked={widget.enabled} onChange={() => toggleWidget(widget.id)} /><span>{WIDGET_LABELS[widget.type]}</span></label>
              <div><button type="button" className="icon-button small" aria-label={`Move ${WIDGET_LABELS[widget.type]} up`} onClick={() => moveWidget(widget.id, -1)}><ArrowUp size={14} /></button><button type="button" className="icon-button small" aria-label={`Move ${WIDGET_LABELS[widget.type]} down`} onClick={() => moveWidget(widget.id, 1)}><ArrowDown size={14} /></button></div>
            </div>
          ))}
        </WorkspacePopover>
      </div>
      <div className="home-widgets">
        {home.widgets.filter((widget) => widget.enabled).map((widget) => <div key={widget.id}>{renderWidget(widget.type)}</div>)}
      </div>
    </section>
  );
}

export const HomeView = memo(HomeViewBase);
