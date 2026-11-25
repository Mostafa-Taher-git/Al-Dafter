import { api, errorMessage } from '@/lib/api';
import { useI18n } from '@/features/i18n';
import { useTheme } from '@/features/theme';
import type {
  Folder, LinkedDatabaseView, ObjectDetail, ObjectListItem, ObjectType,
  SearchHit, Space, TemplateRecord, Workspace,
} from '@/lib/types';
import { SpaceView } from '@/features/objects/SpaceView';
import { InboxView } from '@/features/objects/InboxView';
import { ObjectEditor } from '@/features/objects/ObjectEditor';
import { FavoritesView } from '@/features/objects/FavoritesView';
import { TrashView } from '@/features/objects/TrashView';
import { GlobalSearch } from '@/features/search/GlobalSearch';
import { DatabaseWorkspace } from '@/features/databases/DatabaseWorkspace';
import {
  AppHeader, Inspector, NavSidebar, QuickCapture, StatusBar, TabBar, UnavailableView,
} from './AppChrome';
import { GraphView } from '@/features/pages/GraphView';
import { PageView } from '@/features/pages/PageView';
import type { PageNode } from '@/lib/types';
import { HomeDashboard } from './HomeDashboard';
import { TasksView } from './TasksView';
import { TemplatesView } from './TemplatesView';
import {
  AutomationView, BackupView, DevicesView, FilesView, JournalView, RecoveryView,
  SettingsView, TransferView, CalendarView, OnboardingView,
} from '@/features/modules/ModuleScreens';
import { AVAILABLE, type Destination } from './navigation';
import { CloseIcon } from '@/lib/icons';
import { useEffect, useMemo, useState } from 'react';

interface Tab { id: string; label: string; destination: Destination }

export function AppShell(): React.ReactElement {
  const { theme, toggle: toggleTheme } = useTheme();
  const { t, language, toggle: toggleLanguage } = useI18n();

  const [status, setStatus] = useState<{ app: string; phase: number; schemaVersion: number; dataDir: string } | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [objects, setObjects] = useState<ObjectListItem[]>([]);
  const [recent, setRecent] = useState<SearchHit[]>([]);
  const [types, setTypes] = useState<ObjectType[]>([]);
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [favorites, setFavorites] = useState<ObjectListItem[]>([]);
  const [selected, setSelected] = useState<ObjectDetail | null>(null);
  const [folderFilter, setFolderFilter] = useState<string | null | undefined>(undefined);
  const [showArchived, setShowArchived] = useState(false);
  const [destination, setDestination] = useState<Destination>('home');
  const [tabs, setTabs] = useState<Tab[]>([{ id: 'home', label: 'Home', destination: 'home' }]);
  const [activeTab, setActiveTab] = useState('home');
  const [linkedViews, setLinkedViews] = useState<LinkedDatabaseView[]>([]);
  const [pageTree, setPageTree] = useState<PageNode[]>([]);
  const [currentPageId, setCurrentPageId] = useState<string | null>(null);
  const [trashedObjects, setTrashedObjects] = useState<ObjectListItem[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const currentWorkspace = workspaces.find((w) => w.id === workspaceId) ?? null;
  const currentSpace = spaces.find((s) => s.id === spaceId) ?? null;
  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.object.id)), [favorites]);
  const breadcrumb = destination === 'home' ? t('home') : destination === 'space' ? (currentSpace?.name ?? t('spaces')) : t(destination);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 6000);
    return () => window.clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [ws, ts, st, fav, tpl] = await Promise.all([
          api.workspaces.list(), api.objectTypes.list(), api.status(),
          api.favorites.list(), api.templates.list(),
        ]);
        if (cancelled) return;
        setWorkspaces(ws); setTypes(ts); setStatus(st); setFavorites(fav); setTemplates(tpl);
        setWorkspaceId((cur) => cur && ws.some((w) => w.id === cur) ? cur : ws[0]?.id ?? null);
      } catch (cause) { if (!cancelled) setError(errorMessage(cause)); }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!workspaceId) { setSpaces([]); setSpaceId(null); return; }
    let cancelled = false;
    void api.spaces.list(workspaceId).then((rows) => {
      if (cancelled) return;
      setSpaces(rows);
      setSpaceId((cur) => cur && rows.some((s) => s.id === cur) ? cur : rows[0]?.id ?? null);
    }).catch((cause) => { if (!cancelled) setError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [workspaceId]);

  useEffect(() => {
    if (!spaceId) { setFolders([]); setObjects([]); setLinkedViews([]); return; }
    let cancelled = false;
    void Promise.all([
      api.folders.list(spaceId), api.objects.list(spaceId, showArchived), api.databases.listLinkedInSpace(spaceId),
    ]).then(async ([f, o, l]) => {
      if (cancelled) return;
      setFolders(f); setObjects(o); setLinkedViews(l);
      try { const tree = await api.pages.tree(spaceId); if (!cancelled) setPageTree(tree); } catch { if (!cancelled) setPageTree([]); }
    }).catch((cause) => { if (!cancelled) setError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [spaceId, showArchived, refreshSignal]);

  useEffect(() => {
    let cancelled = false;
    void api.search.query('', null, 12).then((rows) => { if (!cancelled) setRecent(rows); })
      .catch(() => { if (!cancelled) setRecent([]); });
    return () => { cancelled = true; };
  }, [refreshSignal]);

  useEffect(() => {
    if (destination !== 'trash') return;
    let cancelled = false;
    void api.objects.listTrashed(null).then((rows) => { if (!cancelled) setTrashedObjects(rows); })
      .catch((cause) => { if (!cancelled) setError(errorMessage(cause)); });
    return () => { cancelled = true; };
  }, [destination]);

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const reloadList = async (sid: string | null): Promise<void> => {
    if (sid) setObjects(await api.objects.list(sid, showArchived));
  };
  const reloadDetail = async (id: string): Promise<void> => { setSelected(await api.objects.get(id)); };

  const navigate = (next: Destination): void => {
    setDestination(next);
    setSelected(null);
    if (next === 'home') setActiveTab('home');
  };

  const selectSpace = (id: string): void => {
    setSpaceId(id);
    setSelected(null);
    setFolderFilter(undefined);
    setDestination('space');
    setTabs((cur) => [...cur.filter((tab) => tab.id !== 'space'), { id: 'space', label: spaces.find((s) => s.id === id)?.name ?? 'Space', destination: 'space' }]);
    setActiveTab('space');
  };

  const openObject = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      const detail = await api.objects.get(id);
      setSelected(detail);
      setDestination((cur) => cur === 'home' ? 'space' : cur);
      setTabs((cur) => cur.some((tab) => tab.id === id) ? cur : [...cur, { id, label: detail.object.title || 'Untitled', destination: 'space' }]);
      setActiveTab(id);
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };

  const openPage = (id: string): void => {
    setCurrentPageId(id);
    setDestination('page');
    setSelected(null);
    if (spaceId) void api.pages.tree(spaceId).then(setPageTree).catch(() => undefined);
    setTabs((cur) => cur.some((t) => t.id === id) ? cur : [...cur, { id, label: 'Page', destination: 'page' }]);
    setActiveTab(id);
  };

  const selectTab = (tab: Tab): void => {
    setActiveTab(tab.id);
    if (tab.id === 'home') { setDestination('home'); setSelected(null); }
    else if (tab.id === 'space') { setDestination('space'); setSelected(null); }
    else if (tab.destination === 'page') { openPage(tab.id); }
    else void openObject(tab.id);
  };

  const closeTab = (tab: Tab): void => {
    const next = tabs.filter((item) => item.id !== tab.id);
    setTabs(next);
    if (activeTab === tab.id) {
      setSelected(null); setActiveTab('home'); setDestination('home');
    }
  };

  const toggleFavorite = async (id: string): Promise<void> => {
    try {
      await api.favorites.set(id, !favoriteIds.has(id));
      setFavorites(await api.favorites.list());
      setNotice(favoriteIds.has(id) ? 'Removed from favorites.' : 'Added to favorites.');
    } catch (cause) { setError(errorMessage(cause)); }
  };

  const createWorkspace = async (name: string): Promise<boolean> => {
    try {
      const ws = await api.workspaces.create(name.trim());
      setWorkspaces((cur) => [...cur, ws]);
      setWorkspaceId(ws.id); setSpaces([]);
      setNotice(`Workspace “${ws.name}” created.`);
      return true;
    } catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const renameWorkspace = async (id: string, name: string): Promise<boolean> => {
    try {
      const updated = await api.workspaces.update(id, { name: name.trim() });
      setWorkspaces((cur) => cur.map((w) => w.id === id ? updated : w));
      setNotice('Workspace renamed.'); return true;
    } catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const createSpace = async (name: string): Promise<boolean> => {
    if (!workspaceId) return false;
    try {
      const space = await api.spaces.create(workspaceId, name.trim());
      setSpaces((cur) => [...cur, space]); selectSpace(space.id);
      setNotice(`Space “${space.name}” created.`); return true;
    } catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const renameSpace = async (id: string, name: string): Promise<boolean> => {
    try {
      const updated = await api.spaces.update(id, { name: name.trim() });
      setSpaces((cur) => cur.map((s) => s.id === id ? updated : s));
      setNotice('Space renamed.'); return true;
    } catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const deleteSpace = async (id: string): Promise<boolean> => {
    try {
      await api.spaces.remove(id);
      const remaining = spaces.filter((s) => s.id !== id);
      setSpaces(remaining);
      if (spaceId === id) setSpaceId(remaining[0]?.id ?? null);
      setNotice('Space deleted.'); return true;
    } catch (cause) { setError(errorMessage(cause)); return false; }
  };

  const createObject = async (input: { typeName: string; title: string; folderId: string | null }): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      const detail = await api.objects.create({ typeName: input.typeName, title: input.title, content: '', spaceId, folderId: input.folderId });
      await reloadList(spaceId); setRefreshSignal((n) => n + 1); setSelected(detail);
      setNotice('Object created.'); return true;
    } catch (cause) { setError(errorMessage(cause)); return false; } finally { setBusy(false); }
  };
  const quickCapture = async (text: string, type: string, targetSpaceId: string): Promise<void> => {
    setBusy(true);
    try {
      await api.objects.create({ typeName: type, title: text.slice(0, 120), content: text, spaceId: targetSpaceId, folderId: null });
      setRefreshSignal((n) => n + 1); await reloadList(spaceId); setNotice('Saved to Inbox.');
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const useTemplate = async (templateId: string): Promise<void> => {
    if (!spaceId) return;
    setBusy(true);
    try {
      const folderId = typeof folderFilter === 'string' ? folderFilter : null;
      const detail = await api.templates.instantiate(templateId, spaceId, folderId);
      await reloadList(spaceId); setSelected(detail); setNotice('Object created from template.');
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const createFolder = async (name: string, parentId: string | null): Promise<boolean> => {
    if (!spaceId) return false;
    try { await api.folders.create(spaceId, name.trim(), parentId); setFolders(await api.folders.list(spaceId)); setNotice('Folder created.'); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const renameFolder = async (id: string, name: string): Promise<boolean> => {
    if (!spaceId) return false;
    try { await api.folders.update(id, name.trim()); setFolders(await api.folders.list(spaceId)); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const moveFolder = async (id: string, parentId: string | null): Promise<boolean> => {
    if (!spaceId) return false;
    try { await api.folders.move(id, parentId); setFolders(await api.folders.list(spaceId)); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const deleteFolder = async (id: string): Promise<boolean> => {
    if (!spaceId) return false;
    try { await api.folders.remove(id); setFolders(await api.folders.list(spaceId)); if (folderFilter === id) setFolderFilter(undefined); return true; }
    catch (cause) { setError(errorMessage(cause)); return false; }
  };
  const createType = async (typeName: string, label: string): Promise<string | null> => {
    try { const created = await api.objectTypes.create(typeName.trim(), label.trim()); setTypes((cur) => [...cur, created]); return created.typeName; }
    catch (cause) { setError(errorMessage(cause)); return null; }
  };

  const saveObject = async (id: string, patch: { title: string; content: string }): Promise<void> => {
    setBusy(true);
    try { const updated = await api.objects.update(id, patch); setSelected(updated); await reloadList(spaceId); setRefreshSignal((n) => n + 1); setNotice('Saved.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const duplicateObject = async (id: string): Promise<void> => {
    setBusy(true);
    try { const copy = await api.objects.duplicate(id); setSelected(copy); await reloadList(spaceId); setNotice('Duplicated.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const toggleArchive = async (detail: ObjectDetail): Promise<void> => {
    setBusy(true);
    try {
      const updated = detail.object.archivedAt ? await api.objects.unarchive(detail.object.id) : await api.objects.archive(detail.object.id);
      setSelected(updated); await reloadList(spaceId); setNotice(updated.object.archivedAt ? 'Archived.' : 'Restored from archive.');
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const trashObject = async (id: string): Promise<void> => {
    setBusy(true);
    try { await api.objects.trash(id); setSelected(null); await reloadList(spaceId); setRefreshSignal((n) => n + 1); setNotice('Moved to Trash.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const restoreObject = async (id: string): Promise<void> => {
    setBusy(true);
    try { await api.objects.restore(id); setTrashedObjects(await api.objects.listTrashed(null)); await reloadList(spaceId); setRefreshSignal((n) => n + 1); setNotice('Object restored.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const addPlacement = async (objectId: string, targetSpaceId: string, folderId: string | null, alias: string): Promise<void> => {
    setBusy(true);
    try { await api.placements.add(objectId, targetSpaceId, folderId, alias.trim() || undefined); await reloadDetail(objectId); await reloadList(spaceId); setNotice('Linked placement added.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const updatePlacement = async (placementId: string, alias: string): Promise<void> => {
    setBusy(true);
    try { await api.placements.update(placementId, { alias }); if (selected) await reloadDetail(selected.object.id); setNotice('Placement updated.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const removePlacement = async (placementId: string): Promise<void> => {
    setBusy(true);
    try { await api.placements.remove(placementId); if (selected) await reloadDetail(selected.object.id); await reloadList(spaceId); setNotice('Link removed.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const moveHome = async (objectId: string, targetSpaceId: string, folderId: string | null): Promise<void> => {
    setBusy(true);
    try { const updated = await api.objects.moveHome(objectId, targetSpaceId, folderId); setSelected(updated); await reloadList(spaceId); setNotice('Home placement moved.'); }
    catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  };
  const unlinkDatabaseView = async (linkId: string): Promise<void> => {
    if (!spaceId) return;
    try { await api.databases.unlinkFromSpace(linkId); setLinkedViews(await api.databases.listLinkedInSpace(spaceId)); setNotice('Linked view removed.'); }
    catch (cause) { setError(errorMessage(cause)); }
  };

  const editor = selected ? (
    <ObjectEditor
      detail={selected} spaceId={spaceId} spaceObjects={objects} spaces={spaces} busy={busy}
      favorite={favoriteIds.has(selected.object.id)}
      onClose={() => setSelected(null)} onSave={saveObject} onDuplicate={duplicateObject}
      onArchiveToggle={toggleArchive} onTrash={trashObject} onAddPlacement={addPlacement}
      onUpdatePlacement={updatePlacement} onRemovePlacement={removePlacement} onMoveHome={moveHome}
      onToggleFavorite={(id) => void toggleFavorite(id)}
      onRestored={(detail) => { setSelected(detail); if (spaceId) void reloadList(spaceId); }}
      onOpenObject={(id) => void openObject(id)}
      onError={setError} onNotice={setNotice}
      onMetadataMutated={async () => { await reloadList(spaceId); setRefreshSignal((n) => n + 1); }}
    />
  ) : null;

  const inboxSpace = spaces.find((s) => s.name.toLowerCase() === 'inbox') ?? currentSpace;
  const mainContent = (() => {
    if (destination === 'graph') {
      return <GraphView workspaces={workspaces} spaces={spaces} workspaceId={workspaceId} spaceId={spaceId}
        onOpenObject={(id) => void openObject(id)} onError={setError} />;
    }
    if (destination === 'page' && currentPageId) {
      return <PageView pageId={currentPageId} spaceId={spaceId} spaces={spaces}
        onOpenPage={openPage} onOpenObject={(id) => void openObject(id)}
        onError={setError} onNotice={setNotice} />;
    }
    if (destination === 'home') {
      return <HomeDashboard spaces={spaces} objects={recent.map((h) => ({
        object: h.object, placementId: h.object.id, placementKind: 'home', folderId: null, alias: null,
      }))} favorites={favorites} workspaceName={currentWorkspace?.name ?? t('personal')}
        onOpenObject={(id) => void openObject(id)} onNavigate={navigate} onSelectSpace={selectSpace} onQuickCapture={() => setCaptureOpen(true)}
        accent={currentWorkspace?.color ?? null} />;
    }
    if (destination === 'tasks') return <TasksView spaces={spaces} onOpenObject={(id) => void openObject(id)} onError={setError} />;
    if (destination === 'favorites') return <FavoritesView items={favorites} onOpenObject={(id) => void openObject(id)} onRemoveFavorite={(id) => void toggleFavorite(id)} />;
    if (destination === 'trash') return <TrashView items={trashedObjects} busy={busy} onRestore={restoreObject} onClose={() => navigate('home')} />;
    if (destination === 'templates') return <TemplatesView onNotice={setNotice} onError={setError} />;
    if (destination === 'calendar') return <CalendarView onNotice={setNotice} onError={setError} />;
    if (destination === 'journal') return <JournalView spaceId={spaceId} onNotice={setNotice} onError={setError} onOpenObject={(id) => void openObject(id)} />;
    if (destination === 'automation') return <AutomationView onNotice={setNotice} onError={setError} />;
    if (destination === 'files') return <FilesView onNotice={setNotice} onError={setError} />;
    if (destination === 'p2p') return <DevicesView onNotice={setNotice} onError={setError} />;
    if (destination === 'backup') return <BackupView onNotice={setNotice} onError={setError} />;
    if (destination === 'recovery') return <RecoveryView onNotice={setNotice} onError={setError} />;
    if (destination === 'settings') return <SettingsView onNotice={setNotice} onError={setError} onNavigate={navigate} />;
    if (destination === 'importexport') return <TransferView onNotice={setNotice} onError={setError} />;
    if (destination === 'system') return <OnboardingView onNotice={setNotice} onError={setError} />;
    if (destination === 'databases') {
      return <div className={selected ? 'workspace has-editor' : 'workspace'}>
        <DatabaseWorkspace spaces={spaces} currentSpaceId={spaceId} types={types}
          selectedObjectId={selected?.object.id ?? null} onSelectObject={(id) => void openObject(id)}
          onError={setError} onNotice={setNotice} refreshSignal={refreshSignal} />{editor}
      </div>;
    }
    if (destination === 'inbox') {
      return <InboxView objects={objects} spaces={spaces}
        onOpenObject={(id) => void openObject(id)} onError={setError} onNotice={setNotice}
        onMutated={() => { if (spaceId) void reloadList(spaceId); setRefreshSignal((n) => n + 1); }} />;
    }
    if (destination === 'space') {
      if (!inboxSpace) return <div className="welcome"><h2>{t('personal')}</h2><p className="muted">Create a space in the sidebar.</p></div>;
      return <div className={selected ? 'workspace has-editor' : 'workspace'}>
        <SpaceView space={currentSpace ?? inboxSpace}
          folders={folders} objects={objects} linkedViews={linkedViews} types={types}
          folderFilter={folderFilter} selectedId={selected?.object.id ?? null} showArchived={showArchived} busy={busy}
          onFolderFilterChange={setFolderFilter} onShowArchivedChange={setShowArchived}
          onSelectObject={(id) => void openObject(id)} onOpenDatabases={() => navigate('databases')}
          onUnlinkDatabaseView={unlinkDatabaseView} onCreateObject={createObject} onCreateFolder={createFolder}
          onRenameFolder={renameFolder} onMoveFolder={moveFolder} onDeleteFolder={deleteFolder} onCreateType={createType}
          templates={templates} onUseTemplate={(id) => void useTemplate(id)}
          favoriteIds={favoriteIds} onToggleFavorite={(id) => void toggleFavorite(id)} />{editor}
      </div>;
    }
    return <UnavailableView title={AVAILABLE.has(destination) ? t(destination) : t(destination)} />;
  })();

  return (
    <div className="app">
      <AppHeader
        destination={destination} onNavigate={navigate}
        workspace={currentWorkspace} workspaces={workspaces} breadcrumb={breadcrumb}
        onSelectWorkspace={(id) => { setWorkspaceId(id); setSpaces([]); setSpaceId(null); }}
        onSearch={() => setSearchOpen(true)} onQuickCapture={() => setCaptureOpen(true)}
        theme={theme} onToggleTheme={toggleTheme} onToggleInspector={() => setInspectorOpen((v) => !v)}
        onToggleLanguage={toggleLanguage}
      />
      <div className="app-body">
        <NavSidebar destination={destination} onNavigate={navigate} spaces={spaces} spaceId={spaceId}
          onSelectSpace={selectSpace} onCreateSpace={(name) => void createSpace(name)}
          favorites={favorites.length} inboxCount={objects.length}
          taskCount={recent.filter((h) => h.object.typeName === 'task').length}
          pageTree={pageTree} onOpenPage={openPage}
          collapsed={sidebarCollapsed} onToggleCollapsed={() => setSidebarCollapsed((v) => !v)} />

        <div className="app-center">
          <TabBar tabs={tabs} activeId={activeTab} onSelect={selectTab} onClose={closeTab} />
          <main className="app-main">{mainContent}</main>
        </div>
        <Inspector detail={selected} visible={inspectorOpen} onClose={() => setInspectorOpen(false)} />
      </div>

      <StatusBar schemaVersion={status?.schemaVersion ?? null} language={language} />

      {(error || notice) && (
        <div className={error ? 'toast is-error' : 'toast'} role={error ? 'alert' : 'status'}>
          <span>{error ?? notice}</span>
          <button type="button" className="header-icon" onClick={() => { setError(null); setNotice(null); }} aria-label="Dismiss"><CloseIcon size={14} /></button>
        </div>
      )}
      {searchOpen && <GlobalSearch onClose={() => setSearchOpen(false)} onOpenObject={(id) => void openObject(id)}
        onPeek={(id) => { setInspectorOpen(true); void openObject(id); }} />}
      {captureOpen && <QuickCapture spaces={spaces} onClose={() => setCaptureOpen(false)} onSave={(text, type, sid) => void quickCapture(text, type, sid)} />}
    </div>
  );
}
