import { useMemo, useState } from 'react';
import { Archive, ExternalLink } from 'lucide-react';
import type {
  AppSettings,
  DatabaseRecord,
  HomeFavoriteSort,
  HomePageDisplayStyle,
  HomeQuickNoteArchiveAfter,
  HomeQuickNoteDestination,
  HomeSettings,
  HomeTasksDisplayStyle,
  HomeTasksSort,
  HomeTasksSource,
  HomeWidgetType,
  PageRecord,
} from '../../shared/types.js';
import { DEFAULT_HOME_SETTINGS, resolveHomePreferences } from '../../shared/home-settings.js';
import { getLockedSectionForDatabase, getLockedSectionForPage } from '../../shared/section-lock.js';
import { WorkspaceSelect } from './WorkspaceSelect';
import { WorkspacePagePicker } from './WorkspacePagePicker';
import { isUnicodeEmoji } from './emoji-search';

interface Props {
  settings: AppSettings;
  pages: PageRecord[];
  databases: DatabaseRecord[];
  unlockedSections: ReadonlyMap<string, number>;
  onSettings: (patch: Partial<AppSettings>) => Promise<boolean>;
  onArchiveQuickNotes?: () => Promise<void>;
  onOpenPage?: (id: string) => void;
}

function HomeToggle({ checked, onChange, label }: {
  checked: boolean;
  onChange: () => void;
  label: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      className={`toggle-switch ${checked ? 'is-on' : ''}`}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
    >
      <span />
    </button>
  );
}

export function HomeSettingsPanel({
  settings,
  pages,
  databases,
  unlockedSections,
  onSettings,
  onArchiveQuickNotes,
  onOpenPage,
}: Props): React.ReactElement {
  const [archiving, setArchiving] = useState(false);
  const groups = settings.sidebarGroups ?? [];
  const home: HomeSettings = settings.home ?? DEFAULT_HOME_SETTINGS;
  const prefs = useMemo(() => resolveHomePreferences(home), [home]);

  const unlockedPages = useMemo(
    () => pages.filter((page) => !page.trashedAt && !page.hiddenInTree && !getLockedSectionForPage(page.id, pages, groups, unlockedSections)),
    [groups, pages, unlockedSections],
  );

  const isPageLocked = (pageId: string): boolean => Boolean(getLockedSectionForPage(pageId, pages, groups, unlockedSections));

  const unlockedDatabases = useMemo(
    () => databases.filter((db) => !getLockedSectionForDatabase(db, pages, groups, unlockedSections)),
    [databases, groups, pages, unlockedSections],
  );

  const isWidgetEnabled = (type: HomeWidgetType): boolean => {
    const found = home.widgets.find((widget) => widget.type === type);
    return found ? found.enabled : true;
  };

  const patchHome = (nextHome: HomeSettings): void => {
    void onSettings({ home: nextHome });
  };

  const toggleWidget = (type: HomeWidgetType): void => {
    const exists = home.widgets.some((widget) => widget.type === type);
    const widgets = exists
      ? home.widgets.map((widget) => (widget.type === type ? { ...widget, enabled: !widget.enabled } : widget))
      : [...home.widgets, { id: type === 'quickNote' ? 'quick-note' : type, type, enabled: true }];
    patchHome({ ...home, widgets });
  };

  const updateRecent = (patch: Partial<typeof prefs.recent>): void => {
    patchHome({ ...home, recent: { ...prefs.recent, ...patch } });
  };

  const updateFavorites = (patch: Partial<typeof prefs.favorites>): void => {
    patchHome({ ...home, favorites: { ...prefs.favorites, ...patch } });
  };

  const updateQuickNotes = (patch: Partial<typeof prefs.quickNotes>): void => {
    patchHome({ ...home, quickNotes: { ...prefs.quickNotes, ...patch } });
  };

  const updateTasks = (patch: Partial<typeof prefs.tasks>): void => {
    patchHome({ ...home, tasks: { ...prefs.tasks, ...patch } });
  };

  const activeArchivePage = useMemo(() => {
    const id = prefs.quickNotes.destinationMode === 'page'
      ? prefs.quickNotes.targetPageId
      : prefs.quickNotes.autoArchivePageId;
    if (!id) return null;
    return unlockedPages.find((page) => page.id === id) ?? null;
  }, [prefs.quickNotes.autoArchivePageId, prefs.quickNotes.destinationMode, prefs.quickNotes.targetPageId, unlockedPages]);

  const hasQuickNoteText = home.quickNote.trim().length > 0;

  const handleArchiveNow = async (): Promise<void> => {
    if (!onArchiveQuickNotes || !hasQuickNoteText || archiving) return;
    setArchiving(true);
    try {
      await onArchiveQuickNotes();
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="home-settings-panel">
      <section className="settings-group" data-home-settings-section="recent">
        <h2>Recently visited</h2>
        <p className="settings-group-description" dir="auto">Choose how recently opened pages are displayed and ordered on Home.</p>
        <div className="setting-row">
          <div dir="auto">
            <strong>Show on Home</strong>
            <span>Display your recently visited pages widget.</span>
          </div>
          <div className="setting-row-control">
            <HomeToggle
              checked={isWidgetEnabled('recent')}
              onChange={() => toggleWidget('recent')}
              label="Show Recently visited on Home"
            />
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Display style</strong>
            <span>Switch between visual cards, compact tiles, or a clean list.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Recently visited display style"
              value={prefs.recent.display}
              onChange={(event) => updateRecent({ display: event.target.value as HomePageDisplayStyle })}
            >
              <option value="cards">Cards</option>
              <option value="compact">Compact</option>
              <option value="list">List</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Sort order</strong>
            <span>Order pages by last visit, last edited time, or title.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Recently visited sort order"
              value={prefs.recent.sort}
              onChange={(event) => updateRecent({ sort: event.target.value as 'recent' | 'updated' | 'title' })}
            >
              <option value="recent">Most recently visited</option>
              <option value="updated">Last edited</option>
              <option value="title">Title (A–Z)</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Max items</strong>
            <span>How many pages to display at once.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Recently visited max items"
              value={String(prefs.recent.limit)}
              onChange={(event) => updateRecent({ limit: Number(event.target.value) })}
            >
              <option value="4">4 pages</option>
              <option value="6">6 pages</option>
              <option value="8">8 pages</option>
              <option value="12">12 pages</option>
              <option value="16">16 pages</option>
            </WorkspaceSelect>
          </div>
        </div>
        {prefs.recent.display === 'cards' && (
          <div className="setting-row">
            <div>
              <strong>Show page covers</strong>
              <span>Display page cover artwork on cards when available.</span>
            </div>
            <div className="setting-row-control">
              <HomeToggle
                checked={prefs.recent.showCovers}
                onChange={() => updateRecent({ showCovers: !prefs.recent.showCovers })}
                label="Show covers on Recently visited cards"
              />
            </div>
          </div>
        )}
      </section>

      <section className="settings-group" data-home-settings-section="favorites">
        <h2>Favorites</h2>
        <p className="settings-group-description" dir="auto">Customize the layout and ordering of your starred pages on Home.</p>
        <div className="setting-row">
          <div dir="auto">
            <strong>Show on Home</strong>
            <span>Display your starred Favorites widget.</span>
          </div>
          <div className="setting-row-control">
            <HomeToggle
              checked={isWidgetEnabled('favorites')}
              onChange={() => toggleWidget('favorites')}
              label="Show Favorites on Home"
            />
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Display style</strong>
            <span>Show Favorites as cards, compact tiles, or a list.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Favorites display style"
              value={prefs.favorites.display}
              onChange={(event) => updateFavorites({ display: event.target.value as HomePageDisplayStyle })}
            >
              <option value="cards">Cards</option>
              <option value="compact">Compact</option>
              <option value="list">List</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Sort order</strong>
            <span>Keep workspace order, or sort by last edited or title.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Favorites sort order"
              value={prefs.favorites.sort}
              onChange={(event) => updateFavorites({ sort: event.target.value as HomeFavoriteSort })}
            >
              <option value="manual">Workspace order</option>
              <option value="updated">Last edited</option>
              <option value="title">Title (A–Z)</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Max items</strong>
            <span>Limit how many favorites appear on Home.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Favorites max items"
              value={String(prefs.favorites.limit)}
              onChange={(event) => updateFavorites({ limit: Number(event.target.value) })}
            >
              <option value="4">4 pages</option>
              <option value="6">6 pages</option>
              <option value="8">8 pages</option>
              <option value="12">12 pages</option>
              <option value="0">All favorites</option>
            </WorkspaceSelect>
          </div>
        </div>
        {prefs.favorites.display === 'cards' && (
          <div className="setting-row">
            <div>
              <strong>Show page covers</strong>
              <span>Display page cover artwork on favorite cards.</span>
            </div>
            <div className="setting-row-control">
              <HomeToggle
                checked={prefs.favorites.showCovers}
                onChange={() => updateFavorites({ showCovers: !prefs.favorites.showCovers })}
                label="Show covers on Favorites cards"
              />
            </div>
          </div>
        )}
      </section>

      <section className="settings-group" data-home-settings-section="quickNote">
        <h2>Quick notes</h2>
        <p className="settings-group-description" dir="auto">Automatically archive your Quick notes draft into a workspace page after a chosen period.</p>
        <div className="setting-row">
          <div dir="auto">
            <strong>Show on Home</strong>
            <span>Display the Quick notes scratchpad on Home.</span>
          </div>
          <div className="setting-row-control">
            <HomeToggle
              checked={isWidgetEnabled('quickNote')}
              onChange={() => toggleWidget('quickNote')}
              label="Show Quick notes on Home"
            />
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Auto-archive after</strong>
            <span>Move Quick notes to your archive page automatically after inactivity.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Quick notes auto-archive after"
              value={prefs.quickNotes.archiveAfter}
              onChange={(event) => updateQuickNotes({ archiveAfter: event.target.value as HomeQuickNoteArchiveAfter })}
            >
              <option value="off">Off (keep on Home)</option>
              <option value="24h">24 hours</option>
              <option value="3d">3 days</option>
              <option value="7d">7 days</option>
              <option value="30d">30 days</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Archive destination</strong>
            <span>Auto-create a dedicated &ldquo;Quick Notes Archive&rdquo; page or pick an existing page.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="Quick notes archive destination"
              value={prefs.quickNotes.destinationMode}
              onChange={(event) => updateQuickNotes({ destinationMode: event.target.value as HomeQuickNoteDestination })}
            >
              <option value="auto">Auto-create &ldquo;Quick Notes Archive&rdquo;</option>
              <option value="page">Specific page</option>
            </WorkspaceSelect>
          </div>
        </div>
        {prefs.quickNotes.destinationMode === 'page' && (
          <div className="setting-row">
            <div>
              <strong>Target page</strong>
              <span>Archived quick notes will be appended to this page.</span>
            </div>
            <div className="setting-row-control">
              <WorkspacePagePicker
                ariaLabel="Quick notes target page"
                value={prefs.quickNotes.targetPageId ?? null}
                pages={pages}
                isPageLocked={isPageLocked}
                emptyLabel="Choose a page…"
                allowClear={Boolean(prefs.quickNotes.targetPageId)}
                clearLabel="Clear selection"
                placeholder="Search pages…"
                onChange={(pageId) => updateQuickNotes({ targetPageId: pageId })}
              />
            </div>
          </div>
        )}
        <div className="home-settings-actions">
          <button
            type="button"
            className="secondary-button small"
            disabled={!hasQuickNoteText || archiving || !onArchiveQuickNotes}
            onClick={() => void handleArchiveNow()}
          >
            <Archive size={14} />
            {archiving ? 'Archiving…' : 'Archive current note now'}
          </button>
          {activeArchivePage && onOpenPage && (
            <button
              type="button"
              className="text-button"
              onClick={() => onOpenPage(activeArchivePage.id)}
            >
              <ExternalLink size={13} />
              Open &ldquo;{activeArchivePage.title || 'Untitled'}&rdquo;
            </button>
          )}
        </div>
      </section>

      <section className="settings-group" data-home-settings-section="tasks">
        <h2>My tasks</h2>
        <p className="settings-group-description" dir="auto">Control which databases, page checklists, or specific pages feed into My tasks and how they look.</p>
        <div className="setting-row">
          <div dir="auto">
            <strong>Show on Home</strong>
            <span>Display the My tasks widget on Home.</span>
          </div>
          <div className="setting-row-control">
            <HomeToggle
              checked={isWidgetEnabled('tasks')}
              onChange={() => toggleWidget('tasks')}
              label="Show My tasks on Home"
            />
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Task source</strong>
            <span>Pull tasks from databases, page to-do checklists, or a single page or database.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="My tasks source"
              value={prefs.tasks.source}
              onChange={(event) => updateTasks({ source: event.target.value as HomeTasksSource })}
            >
              <option value="all">All tasks (databases &amp; checklists)</option>
              <option value="databases">Databases only</option>
              <option value="checklists">Page checklists only</option>
              <option value="page">Specific page</option>
              <option value="database">Specific database</option>
            </WorkspaceSelect>
          </div>
        </div>
        {prefs.tasks.source === 'page' && (
          <div className="setting-row">
            <div>
              <strong>Source page</strong>
              <span>Show to-do checkboxes and any embedded database tasks from this page.</span>
            </div>
            <div className="setting-row-control">
              <WorkspacePagePicker
                ariaLabel="My tasks source page"
                value={prefs.tasks.sourcePageId ?? null}
                pages={pages}
                isPageLocked={isPageLocked}
                emptyLabel="Choose a page…"
                allowClear={Boolean(prefs.tasks.sourcePageId)}
                clearLabel="Clear selection"
                placeholder="Search pages…"
                onChange={(pageId) => updateTasks({ sourcePageId: pageId })}
              />
            </div>
          </div>
        )}
        {prefs.tasks.source === 'database' && (
          <div className="setting-row">
            <div>
              <strong>Source database</strong>
              <span>Show task rows only from this database.</span>
            </div>
            <div className="setting-row-control">
              <WorkspaceSelect
                aria-label="My tasks source database"
                value={prefs.tasks.sourceDatabaseId ?? ''}
                onChange={(event) => updateTasks({ sourceDatabaseId: event.target.value || null })}
              >
                <option value="">Choose a database…</option>
                {unlockedDatabases.map((db) => (
                  <option key={db.id} value={db.id}>{isUnicodeEmoji(db.icon) ? `${db.icon} ` : ''}{db.name || 'Untitled database'}</option>
                ))}
              </WorkspaceSelect>
            </div>
          </div>
        )}
        <div className="setting-row">
          <div dir="auto">
            <strong>Display style</strong>
            <span>View tasks as a standard list, dense compact rows, or grouped by source.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="My tasks display style"
              value={prefs.tasks.display}
              onChange={(event) => updateTasks({ display: event.target.value as HomeTasksDisplayStyle })}
            >
              <option value="list">List</option>
              <option value="compact">Compact</option>
              <option value="grouped">Grouped by source</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Sort order</strong>
            <span>Sort tasks by recency, title, or source name.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="My tasks sort order"
              value={prefs.tasks.sort}
              onChange={(event) => updateTasks({ sort: event.target.value as HomeTasksSort })}
            >
              <option value="recent">Recently updated</option>
              <option value="title">Title (A–Z)</option>
              <option value="source">By source</option>
            </WorkspaceSelect>
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Show completed tasks</strong>
            <span>Keep checked or Done tasks visible on Home instead of hiding them.</span>
          </div>
          <div className="setting-row-control">
            <HomeToggle
              checked={prefs.tasks.showCompleted}
              onChange={() => updateTasks({ showCompleted: !prefs.tasks.showCompleted })}
              label="Show completed tasks on Home"
            />
          </div>
        </div>
        <div className="setting-row">
          <div dir="auto">
            <strong>Max items</strong>
            <span>Maximum number of tasks shown in the widget.</span>
          </div>
          <div className="setting-row-control">
            <WorkspaceSelect
              aria-label="My tasks max items"
              value={String(prefs.tasks.limit)}
              onChange={(event) => updateTasks({ limit: Number(event.target.value) })}
            >
              <option value="5">5 tasks</option>
              <option value="8">8 tasks</option>
              <option value="12">12 tasks</option>
              <option value="20">20 tasks</option>
              <option value="50">50 tasks</option>
            </WorkspaceSelect>
          </div>
        </div>
      </section>
    </div>
  );
}
