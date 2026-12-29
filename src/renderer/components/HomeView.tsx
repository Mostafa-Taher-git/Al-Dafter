import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, ArrowDown, ArrowUp, Check, CheckSquare2, FilePlus2, Search, Settings2,
  SlidersHorizontal, Square, Star, X,
} from 'lucide-react';
import { api } from '../api';
import type {
  AppSettings, BlockRecord, DatabaseColumn, DatabaseRecord, DatabaseRowRecord,
  HomePageDisplayStyle, HomeSettings, HomeWidgetType, PageRecord,
} from '../../shared/types.js';
import { DEFAULT_HOME_SETTINGS, resolveHomePreferences } from '../../shared/home-settings.js';
import { PageCoverSurface, PageIcon } from './PageIcon';
import { IconPicker } from './IconPicker';
import { WorkspacePopover } from './RadixUI';
import { renderGreeting } from '../greeting.js';
import { getLockedSectionForDatabase, getLockedSectionForPage } from '../../shared/section-lock.js';

type HomeSettingsUpdate = Partial<HomeSettings> | ((current: HomeSettings) => Partial<HomeSettings>);

const WIDGET_LABELS: Record<HomeWidgetType, string> = {
  recent: 'Recently visited',
  tasks: 'My tasks',
  quickNote: 'Quick notes',
  favorites: 'Favorites',
};

const ARCHIVE_BADGE_LABELS: Record<string, string> = {
  '24h': 'Auto-archives after 24h',
  '3d': 'Auto-archives after 3d',
  '7d': 'Auto-archives after 7d',
  '30d': 'Auto-archives after 30d',
};

type HomeTaskItem =
  | {
    kind: 'database';
    key: string;
    title: string;
    completed: boolean;
    updatedAt: number;
    sortDate: number;
    dateLabel?: string;
    sourceId: string;
    sourceName: string;
    database: DatabaseRecord;
    row: DatabaseRowRecord;
    titleColumn: DatabaseColumn;
    statusColumn?: DatabaseColumn;
    doneColumn?: DatabaseColumn;
  }
  | {
    kind: 'checklist';
    key: string;
    title: string;
    completed: boolean;
    updatedAt: number;
    sortDate: number;
    sourceId: string;
    sourceName: string;
    pageId: string;
    block: BlockRecord;
  };

function stripHtmlText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function readRecentOrder(): Map<string, number> {
  const order = new Map<string, number>();
  try {
    const raw = JSON.parse(localStorage.getItem('al-dafter-recents') ?? '[]');
    if (Array.isArray(raw)) {
      raw.forEach((id, index) => {
        if (typeof id === 'string' && !order.has(id)) order.set(id, index);
      });
    }
  } catch {
    // Local-only preference; fall back to updatedAt order cleanly.
  }
  return order;
}

function HomeViewBase({
  settings, profileName, pages, databases, unlockedSections,
  onOpenPage, onOpenDatabase, onNewPage, onSearch, onOpenHomeSettings, onArchiveQuickNotes, onSettings, onError,
}: {
  settings: AppSettings;
  profileName: string;
  pages: PageRecord[];
  databases: DatabaseRecord[];
  unlockedSections?: ReadonlyMap<string, number>;
  onOpenPage: (id: string) => void;
  onOpenDatabase: (id: string) => void;
  onNewPage: () => void;
  onSearch: () => void;
  onOpenHomeSettings?: () => void;
  onArchiveQuickNotes?: (noteText?: string) => Promise<boolean | void>;
  onSettings: (patch: Partial<AppSettings> | ((current: AppSettings) => Partial<AppSettings>)) => Promise<boolean>;
  onError: (message: string) => void;
}): React.ReactElement {
  const unlockedMap = useMemo(() => unlockedSections ?? new Map<string, number>(), [unlockedSections]);
  const groups = settings.sidebarGroups ?? [];
  const home = settings.home ?? DEFAULT_HOME_SETTINGS;
  const prefs = useMemo(() => resolveHomePreferences(home), [home]);
  const persistedNote = home.quickNote;
  const [greeting, setGreeting] = useState(home.greeting);
  const [note, setNote] = useState(home.quickNote);
  const [archivingNote, setArchivingNote] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [iconMenu, setIconMenu] = useState(false);
  const [iconAnchor, setIconAnchor] = useState<HTMLElement | null>(null);
  const [tasks, setTasks] = useState<HomeTaskItem[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteDebounceRef = useRef<number | null>(null);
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
      noteDebounceRef.current = null;
      const updatedAt = note.trim() ? Date.now() : undefined;
      void onSettings((current) => ({
        home: { ...(current.home ?? DEFAULT_HOME_SETTINGS), quickNote: note, quickNoteUpdatedAt: updatedAt },
      })).catch((error) => onError(error instanceof Error ? error.message : String(error)));
    }, 500);
    noteDebounceRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (noteDebounceRef.current === timer) noteDebounceRef.current = null;
    };
  }, [note, persistedNote, onError, onSettings]);

  useEffect(() => {
    const flushNote = (): void => {
      if (note === persistedNote) return;
      const updatedAt = note.trim() ? Date.now() : undefined;
      void onSettings((current) => ({
        home: { ...(current.home ?? DEFAULT_HOME_SETTINGS), quickNote: note, quickNoteUpdatedAt: updatedAt },
      })).catch((error) => onError(error instanceof Error ? error.message : String(error)));
    };
    document.addEventListener('al-dafter:flush-blocks', flushNote);
    return () => document.removeEventListener('al-dafter:flush-blocks', flushNote);
  }, [note, persistedNote, onError, onSettings]);

  const unlockedPagesById = useMemo(() => {
    const map = new Map<string, PageRecord>();
    for (const page of pages) {
      if (!page.trashedAt && !getLockedSectionForPage(page.id, pages, groups, unlockedMap)) {
        map.set(page.id, page);
      }
    }
    return map;
  }, [groups, pages, unlockedMap]);

  const unlockedDatabases = useMemo(
    () => databases.filter((database) => !getLockedSectionForDatabase(database, pages, groups, unlockedMap)),
    [databases, groups, pages, unlockedMap],
  );

  const tasksConfig = prefs.tasks;

  useEffect(() => {
    let cancelled = false;
    setLoadingTasks(true);
    void (async () => {
      const next: HomeTaskItem[] = [];
      const source = tasksConfig.source;
      const includeCompleted = tasksConfig.showCompleted;

      // 1) Database tasks
      const dbTargets: DatabaseRecord[] = (() => {
        if (source === 'checklists') return [];
        if (source === 'database') {
          if (!tasksConfig.sourceDatabaseId) return [];
          const found = unlockedDatabases.find((db) => db.id === tasksConfig.sourceDatabaseId);
          return found ? [found] : [];
        }
        if (source === 'page') {
          if (!tasksConfig.sourcePageId || !unlockedPagesById.has(tasksConfig.sourcePageId)) return [];
          return unlockedDatabases.filter((db) => db.pageId === tasksConfig.sourcePageId);
        }
        return unlockedDatabases.slice(0, 30);
      })();

      for (const database of dbTargets) {
        try {
          const detail = await api.databases.get(database.id);
          const titleColumn = detail.database.columns.find((column) => column.id === 'title') ?? detail.database.columns[0];
          if (!titleColumn) continue;
          const statusColumn = detail.database.columns.find((column) => column.id === 'status' || column.type === 'status');
          const doneColumn = detail.database.columns.find((column) => column.id === 'done' || column.type === 'checkbox');
          const dateColumn = detail.database.columns.find((column) => column.type === 'date');
          for (const row of detail.rows) {
            if (row.pageId && getLockedSectionForPage(row.pageId, pages, groups, unlockedMap)) continue;
            const completed = doneColumn
              ? Boolean(row.cells[doneColumn.id])
              : statusColumn
                ? ['done', 'complete', 'completed'].includes(String(row.cells[statusColumn.id] ?? '').toLowerCase())
                : false;
            if (completed && !includeCompleted) continue;
            const rawDate = dateColumn ? row.cells[dateColumn.id] : undefined;
            const parsedDate = typeof rawDate === 'number'
              ? rawDate
              : typeof rawDate === 'string' && rawDate.trim()
                ? (Date.parse(rawDate) || 0)
                : 0;
            next.push({
              kind: 'database',
              key: `db:${database.id}:${row.id}`,
              title: String(row.cells[titleColumn.id] ?? 'Untitled').trim() || 'Untitled',
              completed,
              updatedAt: row.updatedAt,
              sortDate: Number.isFinite(parsedDate) ? parsedDate : 0,
              dateLabel: rawDate ? String(rawDate) : undefined,
              sourceId: database.id,
              sourceName: database.name || 'Untitled database',
              database,
              row,
              titleColumn,
              statusColumn,
              doneColumn,
            });
          }
        } catch {
          // A single unavailable database does not freeze the Home dashboard.
        }
      }

      // 2) Page checklist tasks
      const loadChecklists = source === 'all' || source === 'checklists' || source === 'page';
      if (loadChecklists) {
        try {
          const targetPageId = source === 'page' ? tasksConfig.sourcePageId : null;
          if (source !== 'page' || (targetPageId && unlockedPagesById.has(targetPageId))) {
            const blocks = await api.blocks.listByKind('checklist', {
              ...(targetPageId ? { pageId: targetPageId } : {}),
              limit: 250,
            });
            for (const block of blocks) {
              const ownerPage = unlockedPagesById.get(block.pageId);
              if (!ownerPage) continue;
              const title = stripHtmlText(block.content);
              if (!title) continue;
              if (block.checked && !includeCompleted) continue;
              next.push({
                kind: 'checklist',
                key: `chk:${block.id}`,
                title,
                completed: Boolean(block.checked),
                updatedAt: block.updatedAt,
                sortDate: 0,
                sourceId: ownerPage.id,
                sourceName: ownerPage.title || 'Untitled',
                pageId: ownerPage.id,
                block,
              });
            }
          }
        } catch {
          // Non-fatal if checklist scan fails on an older host.
        }
      }

      if (!cancelled) {
        next.sort((first, second) => {
          // Open tasks stay ahead of completed tasks when Show completed is ON.
          if (first.completed !== second.completed) return first.completed ? 1 : -1;
          if (tasksConfig.sort === 'title') {
            return first.title.localeCompare(second.title, undefined, { sensitivity: 'base' });
          }
          if (tasksConfig.sort === 'source') {
            return first.sourceName.localeCompare(second.sourceName, undefined, { sensitivity: 'base' })
              || second.updatedAt - first.updatedAt;
          }
          if (first.sortDate && second.sortDate && first.sortDate !== second.sortDate) {
            return first.sortDate - second.sortDate;
          }
          return second.updatedAt - first.updatedAt;
        });
        setTasks(next.slice(0, tasksConfig.limit));
        setLoadingTasks(false);
      }
    })();
    return () => { cancelled = true; };
  }, [
    groups,
    pages,
    tasksConfig.limit,
    tasksConfig.showCompleted,
    tasksConfig.sort,
    tasksConfig.source,
    tasksConfig.sourceDatabaseId,
    tasksConfig.sourcePageId,
    unlockedDatabases,
    unlockedMap,
    unlockedPagesById,
  ]);

  const recent = useMemo(() => {
    const visible = pages.filter((page) => !page.trashedAt && !page.hiddenInTree && !getLockedSectionForPage(page.id, pages, groups, unlockedMap));
    const recencyOrder = prefs.recent.sort === 'recent' ? readRecentOrder() : null;
    visible.sort((first, second) => {
      if (prefs.recent.sort === 'title') {
        return (first.title || 'Untitled').localeCompare(second.title || 'Untitled', undefined, { sensitivity: 'base' });
      }
      if (recencyOrder) {
        const firstRank = recencyOrder.get(first.id);
        const secondRank = recencyOrder.get(second.id);
        if (firstRank !== undefined && secondRank !== undefined) return firstRank - secondRank;
        if (firstRank !== undefined) return -1;
        if (secondRank !== undefined) return 1;
      }
      return second.updatedAt - first.updatedAt;
    });
    return visible.slice(0, prefs.recent.limit);
  }, [groups, pages, prefs.recent.limit, prefs.recent.sort, unlockedMap]);

  const favorites = useMemo(() => {
    const visible = pages.filter((page) => page.favorite && !page.trashedAt && !getLockedSectionForPage(page.id, pages, groups, unlockedMap));
    if (prefs.favorites.sort === 'updated') {
      visible.sort((first, second) => second.updatedAt - first.updatedAt);
    } else if (prefs.favorites.sort === 'title') {
      visible.sort((first, second) => (first.title || 'Untitled').localeCompare(second.title || 'Untitled', undefined, { sensitivity: 'base' }));
    }
    return prefs.favorites.limit > 0 ? visible.slice(0, prefs.favorites.limit) : visible;
  }, [groups, pages, prefs.favorites.limit, prefs.favorites.sort, unlockedMap]);

  const saveHome = async (update: HomeSettingsUpdate): Promise<void> => {
    try {
      await onSettings((current) => {
        const currentHome = current.home ?? DEFAULT_HOME_SETTINGS;
        return { home: { ...currentHome, ...(typeof update === 'function' ? update(currentHome) : update) } };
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

  const toggleTask = async (task: HomeTaskItem): Promise<void> => {
    if (task.kind === 'checklist') {
      if (getLockedSectionForPage(task.pageId, pages, groups, unlockedMap)) {
        onOpenPage(task.pageId);
        return;
      }
      try {
        const nextChecked = !task.completed;
        const updated = await api.blocks.update(task.block.id, {
          checked: nextChecked,
          expectedRevision: task.block.revision,
        });
        setTasks((current) => {
          if (nextChecked && !tasksConfig.showCompleted) {
            return current.filter((item) => item.key !== task.key);
          }
          return current.map((item) => (
            item.key === task.key && item.kind === 'checklist'
              ? { ...item, completed: nextChecked, block: updated, updatedAt: updated.updatedAt }
              : item
          ));
        });
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
      return;
    }

    if (getLockedSectionForDatabase(task.database, pages, groups, unlockedMap)
      || (task.row.pageId && getLockedSectionForPage(task.row.pageId, pages, groups, unlockedMap))) {
      onOpenDatabase(task.database.id);
      return;
    }
    try {
      let updatedRow: DatabaseRowRecord | null = null;
      let nextCompleted = !task.completed;
      if (task.doneColumn) {
        const nextValue = !task.row.cells[task.doneColumn.id];
        nextCompleted = nextValue;
        updatedRow = await api.databaseRows.update(
          task.row.id,
          { ...task.row.cells, [task.doneColumn.id]: nextValue },
          task.row.revision,
        );
      } else if (task.statusColumn) {
        const options = task.statusColumn.options ?? ['Not started', 'In progress', 'Done'];
        const currentVal = String(task.row.cells[task.statusColumn.id] ?? '');
        const isDone = ['done', 'complete', 'completed'].includes(currentVal.toLowerCase());
        const nextVal = isDone ? (options.find((opt) => !['done', 'complete', 'completed'].includes(opt.toLowerCase())) ?? 'Not started') : 'Done';
        nextCompleted = !isDone;
        updatedRow = await api.databaseRows.update(
          task.row.id,
          { ...task.row.cells, [task.statusColumn.id]: nextVal },
          task.row.revision,
        );
      }
      setTasks((current) => {
        if (nextCompleted && !tasksConfig.showCompleted) {
          return current.filter((item) => item.key !== task.key);
        }
        return current.map((item) => (
          item.key === task.key && item.kind === 'database'
            ? { ...item, completed: nextCompleted, row: updatedRow ?? item.row, updatedAt: updatedRow?.updatedAt ?? item.updatedAt }
            : item
        ));
      });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const renderPageCollection = (items: PageRecord[], style: HomePageDisplayStyle, showCovers: boolean): React.ReactElement => {
    if (style === 'list') {
      return (
        <div className="home-pages-list" data-display-style="list">
          {items.map((page) => (
            <button type="button" className="home-page-row" key={page.id} onClick={() => onOpenPage(page.id)}>
              <span className="home-page-row-icon"><PageIcon name={page.icon || 'file-text'} size={17} /></span>
              <strong dir="auto">{page.title || 'Untitled'}</strong>
              <span className="home-page-row-date">{new Date(page.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            </button>
          ))}
        </div>
      );
    }
    if (style === 'compact') {
      return (
        <div className="home-pages-compact" data-display-style="compact">
          {items.map((page) => (
            <button type="button" className="home-page-compact-card" key={page.id} onClick={() => onOpenPage(page.id)}>
              <span className="home-page-compact-icon"><PageIcon name={page.icon || 'file-text'} size={20} /></span>
              <div>
                <strong dir="auto">{page.title || 'Untitled'}</strong>
                <span>{new Date(page.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </div>
            </button>
          ))}
        </div>
      );
    }
    return (
      <div className="recent-pages-grid" data-display-style="cards">
        {items.map((page) => (
          <button type="button" className="recent-page-card" key={page.id} onClick={() => onOpenPage(page.id)}>
            {showCovers && page.cover
              ? <div className="recent-page-cover"><PageCoverSurface cover={page.cover} coverPosition={page.coverPosition} /></div>
              : <div className="recent-page-icon"><PageIcon name={page.icon || 'file-text'} size={28} /></div>}
            <div>
              <strong dir="auto">{page.title || 'Untitled'}</strong>
              <span>{new Date(page.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            </div>
          </button>
        ))}
      </div>
    );
  };

  const renderTaskRow = (task: HomeTaskItem): React.ReactElement => (
    <div className={`home-task-row${task.completed ? ' is-completed' : ''}`} key={task.key}>
      <button
        type="button"
        className={`home-task-check${task.completed ? ' is-checked' : ''}`}
        aria-label={`${task.completed ? 'Mark incomplete' : 'Complete'} ${task.title}`}
        aria-pressed={task.completed}
        onClick={() => void toggleTask(task)}
      >
        {task.completed ? <Check size={15} /> : <Square size={15} />}
      </button>
      <button
        type="button"
        className="home-task-title"
        onClick={() => {
          if (task.kind === 'checklist') onOpenPage(task.pageId);
          else if (task.row.pageId) onOpenPage(task.row.pageId);
          else onOpenDatabase(task.database.id);
        }}
        dir="auto"
      >
        {task.title}
      </button>
      {tasksConfig.display !== 'grouped' && (
        <button
          type="button"
          className="home-task-source"
          onClick={() => (task.kind === 'checklist' ? onOpenPage(task.pageId) : onOpenDatabase(task.database.id))}
          dir="auto"
        >
          {task.sourceName}
        </button>
      )}
      {task.kind === 'database' && task.dateLabel ? <span className="home-task-date">{task.dateLabel}</span> : null}
    </div>
  );

  const groupedTasks = useMemo(() => {
    if (tasksConfig.display !== 'grouped') return [];
    const buckets = new Map<string, { sourceName: string; kind: 'database' | 'checklist'; sourceId: string; items: HomeTaskItem[] }>();
    for (const task of tasks) {
      const bucketKey = `${task.kind}:${task.sourceId}`;
      const existing = buckets.get(bucketKey);
      if (existing) existing.items.push(task);
      else buckets.set(bucketKey, { sourceName: task.sourceName, kind: task.kind, sourceId: task.sourceId, items: [task] });
    }
    return Array.from(buckets.values());
  }, [tasks, tasksConfig.display]);

  const openCount = useMemo(() => tasks.filter((item) => !item.completed).length, [tasks]);

  const handleArchiveNoteNow = async (): Promise<void> => {
    const draft = note;
    if (!onArchiveQuickNotes || !draft.trim() || archivingNote) return;
    // Cancel any pending debounce save so an earlier keystroke cannot resurrect
    // the archived draft after archiveQuickNotes clears settings.home.quickNote.
    if (noteDebounceRef.current !== null) {
      window.clearTimeout(noteDebounceRef.current);
      noteDebounceRef.current = null;
    }
    setArchivingNote(true);
    try {
      const archived = await onArchiveQuickNotes(draft);
      if (archived !== false) setNote('');
    } finally {
      setArchivingNote(false);
    }
  };

  const renderWidget = (type: HomeWidgetType): React.ReactElement => {
    if (type === 'recent') {
      return (
        <section className="home-widget" data-home-widget="recent">
          <div className="home-section-heading">
            <h2>Recently visited</h2>
            <button type="button" onClick={onSearch}>View all</button>
          </div>
          {recent.length
            ? renderPageCollection(recent, prefs.recent.display, prefs.recent.showCovers)
            : <div className="home-widget-empty"><Search size={22} /><span>Pages you open will appear here.</span></div>}
        </section>
      );
    }
    if (type === 'tasks') {
      const needsSourcePick = (tasksConfig.source === 'page' && !tasksConfig.sourcePageId)
        || (tasksConfig.source === 'database' && !tasksConfig.sourceDatabaseId);
      return (
        <section className="home-widget" data-home-widget="tasks" data-display-style={tasksConfig.display}>
          <div className="home-section-heading">
            <h2>My tasks</h2>
            <span>{tasksConfig.showCompleted ? `${openCount} open · ${tasks.length} total` : `${openCount} open`}</span>
          </div>
          {loadingTasks ? (
            <div className="home-widget-empty">Loading tasks…</div>
          ) : needsSourcePick ? (
            <div className="home-widget-empty">
              <CheckSquare2 size={22} />
              <span>Choose a source in Home settings to display tasks here.</span>
              {onOpenHomeSettings && <button type="button" className="text-button" onClick={onOpenHomeSettings}>Open settings</button>}
            </div>
          ) : tasks.length ? (
            tasksConfig.display === 'grouped' ? (
              <div className="home-task-groups">
                {groupedTasks.map((group) => (
                  <div className="home-task-group" key={`${group.kind}:${group.sourceId}`}>
                    <button
                      type="button"
                      className="home-task-group-header"
                      onClick={() => (group.kind === 'checklist' ? onOpenPage(group.sourceId) : onOpenDatabase(group.sourceId))}
                    >
                      <strong dir="auto">{group.sourceName}</strong>
                      <span>{group.items.length}</span>
                    </button>
                    <div className="home-task-list">
                      {group.items.map(renderTaskRow)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={`home-task-list${tasksConfig.display === 'compact' ? ' is-compact' : ''}`}>
                {tasks.map(renderTaskRow)}
              </div>
            )
          ) : (
            <div className="home-widget-empty"><CheckSquare2 size={22} /><span>No open tasks. You’re all caught up.</span></div>
          )}
        </section>
      );
    }
    if (type === 'quickNote') {
      const archiveLabel = ARCHIVE_BADGE_LABELS[prefs.quickNotes.archiveAfter] ?? 'Saved locally and synced';
      return (
        <section className="home-widget home-quick-note-widget" data-home-widget="quick-note">
          <div className="home-section-heading">
            <h2>Quick notes</h2>
            <div className="home-quick-note-actions">
              <span className="home-quick-note-meta">{archiveLabel}</span>
              {onArchiveQuickNotes && note.trim().length > 0 && (
                <button
                  type="button"
                  className="home-quick-note-archive-btn"
                  disabled={archivingNote}
                  onClick={() => void handleArchiveNoteNow()}
                  title="Move Quick notes into your archive page now"
                >
                  <Archive size={12} />
                  <span>{archivingNote ? 'Archiving…' : 'Archive now'}</span>
                </button>
              )}
            </div>
          </div>
          <textarea
            ref={noteRef}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Jot down a thought, a list, or something for later…"
            aria-label="Home quick notes"
            dir="auto"
          />
        </section>
      );
    }
    return (
      <section className="home-widget" data-home-widget="favorites">
        <div className="home-section-heading"><h2>Favorites</h2><Star size={15} /></div>
        {favorites.length
          ? renderPageCollection(favorites, prefs.favorites.display, prefs.favorites.showCovers)
          : <div className="home-widget-empty"><Star size={22} /><span>Star a page to keep it close.</span></div>}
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
          {onOpenHomeSettings && (
            <div className="home-customize-footer">
              <button
                type="button"
                className="secondary-button small"
                onClick={() => { setCustomizeOpen(false); onOpenHomeSettings(); }}
              >
                <Settings2 size={14} />
                <span>Home settings…</span>
              </button>
            </div>
          )}
        </WorkspacePopover>
      </div>
      <div className="home-widgets">
        {home.widgets.filter((widget) => widget.enabled).map((widget) => <div key={widget.id}>{renderWidget(widget.type)}</div>)}
      </div>
    </section>
  );
}

export const HomeView = memo(HomeViewBase);
