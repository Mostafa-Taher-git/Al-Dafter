import { api, errorMessage } from '@/lib/api';
import type {
  Folder,
  LinkedDatabaseView,
  ObjectDetail,
  ObjectListItem,
  ObjectType,
  Space,
  Workspace,
} from '@/lib/types';
import { useTheme } from '@/features/theme';
import { Sidebar } from '@/features/workspace/Sidebar';
import { SpaceView } from '@/features/objects/SpaceView';
import { ObjectEditor } from '@/features/objects/ObjectEditor';
import { TrashView } from '@/features/objects/TrashView';
import { DatabaseWorkspace } from '@/features/databases/DatabaseWorkspace';
import { useEffect, useState } from 'react';

interface AppStatus {
  app: string;
  phase: number;
  schemaVersion: number;
  dataDir: string;
}

export function AppShell(): React.ReactElement {
  const { theme, setTheme } = useTheme();
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [objects, setObjects] = useState<ObjectListItem[]>([]);
  const [types, setTypes] = useState<ObjectType[]>([]);
  const [selected, setSelected] = useState<ObjectDetail | null>(null);
  const [folderFilter, setFolderFilter] = useState<string | null | undefined>(undefined);
  const [showArchived, setShowArchived] = useState(false);
  const [viewMode, setViewMode] = useState<'space' | 'databases' | 'trash'>('space');
  const [linkedViews, setLinkedViews] = useState<LinkedDatabaseView[]>([]);
  const [trashedObjects, setTrashedObjects] = useState<ObjectListItem[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const currentSpace = spaces.find((space) => space.id === spaceId) ?? null;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [loadedWorkspaces, loadedTypes, loadedStatus] = await Promise.all([
          api.workspaces.list(),
          api.objectTypes.list(),
          api.status(),
        ]);
        if (cancelled) return;
        setWorkspaces(loadedWorkspaces);
        setTypes(loadedTypes);
        setStatus(loadedStatus);
        setWorkspaceId((current) =>
          current && loadedWorkspaces.some((workspace) => workspace.id === current)
            ? current
            : loadedWorkspaces[0]?.id ?? null,
        );
      } catch (cause) {
        if (!cancelled) setError(errorMessage(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!workspaceId) {
      setSpaces([]);
      setSpaceId(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await api.spaces.list(workspaceId);
        if (cancelled) return;
        setSpaces(loaded);
        setSpaceId((current) =>
          current && loaded.some((space) => space.id === current)
            ? current
            : loaded[0]?.id ?? null,
        );
      } catch (cause) {
        if (!cancelled) setError(errorMessage(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useEffect(() => {
    if (!spaceId) {
      setFolders([]);
      setObjects([]);
      setLinkedViews([]);
      setSelected(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const [loadedFolders, loadedObjects, loadedLinked] = await Promise.all([
          api.folders.list(spaceId),
          api.objects.list(spaceId, showArchived),
          api.databases.listLinkedInSpace(spaceId),
        ]);
        if (cancelled) return;
        setFolders(loadedFolders);
        setObjects(loadedObjects);
        setLinkedViews(loadedLinked);
      } catch (cause) {
        if (!cancelled) setError(errorMessage(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [spaceId, showArchived, refreshSignal]);

  useEffect(() => {
    if (viewMode !== 'trash') return;
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await api.objects.listTrashed(null);
        if (!cancelled) setTrashedObjects(loaded);
      } catch (cause) {
        if (!cancelled) setError(errorMessage(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [viewMode]);

  const reloadList = async (sid: string | null, archived = showArchived): Promise<void> => {
    if (!sid) return;
    setObjects(await api.objects.list(sid, archived));
  };

  const reloadTrash = async (): Promise<void> => {
    setTrashedObjects(await api.objects.listTrashed(null));
  };

  const reloadDetail = async (id: string): Promise<void> => {
    setSelected(await api.objects.get(id));
  };

  const selectWorkspace = (id: string): void => {
    setWorkspaceId(id);
    setSpaceId(null);
    setSpaces([]);
    setSelected(null);
    setFolderFilter(undefined);
  };

  const selectSpace = (id: string): void => {
    setSpaceId(id);
    setSelected(null);
    setFolderFilter(undefined);
  };

  const createWorkspace = async (name: string): Promise<boolean> => {
    try {
      const workspace = await api.workspaces.create(name.trim());
      setWorkspaces((current) => [...current, workspace]);
      selectWorkspace(workspace.id);
      setSpaces([]);
      setNotice(`Workspace “${workspace.name}” created.`);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const renameWorkspace = async (id: string, name: string): Promise<boolean> => {
    try {
      const updated = await api.workspaces.update(id, { name: name.trim() });
      setWorkspaces((current) => current.map((w) => (w.id === id ? updated : w)));
      setNotice(`Workspace renamed to “${updated.name}”.`);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const createSpace = async (name: string): Promise<boolean> => {
    if (!workspaceId) return false;
    try {
      const space = await api.spaces.create(workspaceId, name.trim());
      setSpaces((current) => [...current, space]);
      selectSpace(space.id);
      setNotice(`Space “${space.name}” created.`);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const renameSpace = async (id: string, name: string): Promise<boolean> => {
    try {
      const updated = await api.spaces.update(id, { name: name.trim() });
      setSpaces((current) => current.map((s) => (s.id === id ? updated : s)));
      setNotice(`Space renamed to “${updated.name}”.`);
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const deleteSpace = async (id: string): Promise<boolean> => {
    try {
      await api.spaces.remove(id);
      const remaining = spaces.filter((s) => s.id !== id);
      setSpaces(remaining);
      if (spaceId === id) {
        selectSpace(remaining[0]?.id ?? '');
        if (remaining.length === 0) setSpaceId(null);
      }
      setNotice('Space deleted.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    }
  };

  const createObject = async (input: {
    typeName: string;
    title: string;
    folderId: string | null;
  }): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      const detail = await api.objects.create({
        typeName: input.typeName,
        title: input.title,
        content: '',
        spaceId,
        folderId: input.folderId,
      });
      await reloadList(spaceId);
      setSelected(detail);
      setNotice('Object created.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createFolder = async (name: string, parentId: string | null): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      await api.folders.create(spaceId, name.trim(), parentId);
      setFolders(await api.folders.list(spaceId));
      setNotice('Folder created.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const renameFolder = async (id: string, name: string): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      await api.folders.update(id, name.trim());
      setFolders(await api.folders.list(spaceId));
      setNotice('Folder renamed.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const moveFolder = async (id: string, parentId: string | null): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      await api.folders.move(id, parentId);
      setFolders(await api.folders.list(spaceId));
      setNotice('Folder moved.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const deleteFolder = async (id: string): Promise<boolean> => {
    if (!spaceId) return false;
    setBusy(true);
    try {
      await api.folders.remove(id);
      setFolders(await api.folders.list(spaceId));
      if (folderFilter === id) setFolderFilter(undefined);
      setNotice('Folder deleted.');
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const createType = async (typeName: string, label: string): Promise<string | null> => {
    setBusy(true);
    try {
      const created = await api.objectTypes.create(typeName.trim(), label.trim());
      setTypes((current) => [...current, created]);
      setNotice(`Type “${created.label}” created.`);
      return created.typeName;
    } catch (cause) {
      setError(errorMessage(cause));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const openObject = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      setSelected(await api.objects.get(id));
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const saveObject = async (
    id: string,
    patch: { title: string; content: string },
  ): Promise<void> => {
    setBusy(true);
    try {
      const updated = await api.objects.update(id, patch);
      setSelected(updated);
      await reloadList(spaceId);
      setNotice('Saved.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const duplicateObject = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      const copy = await api.objects.duplicate(id);
      setSelected(copy);
      await reloadList(spaceId);
      setNotice('Duplicated as an independent object.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const toggleArchive = async (detail: ObjectDetail): Promise<void> => {
    setBusy(true);
    try {
      const updated = detail.object.archivedAt
        ? await api.objects.unarchive(detail.object.id)
        : await api.objects.archive(detail.object.id);
      setSelected(updated);
      await reloadList(spaceId);
      setNotice(updated.object.archivedAt ? 'Archived.' : 'Restored from archive.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const trashObject = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      await api.objects.trash(id);
      setSelected(null);
      await reloadList(spaceId);
      if (viewMode === 'trash') await reloadTrash();
      setRefreshSignal((n) => n + 1);
      setNotice('Moved to Trash.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const restoreObject = async (id: string): Promise<void> => {
    setBusy(true);
    try {
      await api.objects.restore(id);
      await reloadTrash();
      await reloadList(spaceId);
      setNotice('Object restored.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const addPlacement = async (
    objectId: string,
    targetSpaceId: string,
    targetFolderId: string | null,
    alias: string,
  ): Promise<void> => {
    setBusy(true);
    try {
      await api.placements.add(
        objectId,
        targetSpaceId,
        targetFolderId,
        alias.trim() || undefined,
      );
      await reloadDetail(objectId);
      await reloadList(spaceId);
      setNotice('Linked placement added.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const updatePlacement = async (placementId: string, alias: string): Promise<void> => {
    setBusy(true);
    try {
      await api.placements.update(placementId, { alias });
      if (selected) await reloadDetail(selected.object.id);
      await reloadList(spaceId);
      setNotice('Placement updated.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const removePlacement = async (placementId: string): Promise<void> => {
    setBusy(true);
    try {
      await api.placements.remove(placementId);
      if (selected) await reloadDetail(selected.object.id);
      await reloadList(spaceId);
      setNotice('Link removed. The object itself is untouched.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const moveHome = async (
    objectId: string,
    targetSpaceId: string,
    targetFolderId: string | null,
  ): Promise<void> => {
    setBusy(true);
    try {
      const updated = await api.objects.moveHome(objectId, targetSpaceId, targetFolderId);
      setSelected(updated);
      await reloadList(spaceId);
      setNotice('Home placement moved.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  const unlinkDatabaseView = async (linkId: string): Promise<void> => {
    if (!spaceId) return;
    try {
      await api.databases.unlinkFromSpace(linkId);
      setLinkedViews(await api.databases.listLinkedInSpace(spaceId));
      setNotice('Linked database view removed.');
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            الدفتر
          </span>
          <span className="brand-name">AL-Dafter</span>
        </div>
        <div className="topbar-meta" title={status?.dataDir}>
          <span className="status-dot" aria-hidden="true" />
          <span className="small">
            Local-first · SQLite v{status?.schemaVersion ?? '—'} · Phase {status?.phase ?? 3}
          </span>
        </div>
        <button
          type="button"
          className="button ghost"
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        >
          {theme === 'light' ? 'Dark' : 'Light'} theme
        </button>
      </header>

      <div className="shell">
        <Sidebar
          workspaces={workspaces}
          workspaceId={workspaceId}
          onSelectWorkspace={selectWorkspace}
          spaces={spaces}
          spaceId={spaceId}
          onSelectSpace={selectSpace}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            setViewMode(mode);
            if (mode === 'trash') setSelected(null);
          }}
          onCreateWorkspace={createWorkspace}
          onRenameWorkspace={renameWorkspace}
          onCreateSpace={createSpace}
          onRenameSpace={renameSpace}
          onDeleteSpace={deleteSpace}
        />

        <main className="main">
          {(error || notice) && (
            <div
              className={error ? 'banner is-error' : 'banner'}
              role={error ? 'alert' : 'status'}
            >
              <span>{error ?? notice}</span>
              <button
                type="button"
                className="link-button"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                }}
              >
                Dismiss
              </button>
            </div>
          )}

          {viewMode === 'trash' && (
            <TrashView
              items={trashedObjects}
              busy={busy}
              onRestore={restoreObject}
              onClose={() => setViewMode('space')}
            />
          )}

          {viewMode === 'databases' && (
            <div className={selected ? 'workspace has-editor' : 'workspace'}>
              <DatabaseWorkspace
                spaces={spaces}
                currentSpaceId={spaceId}
                types={types}
                selectedObjectId={selected?.object.id ?? null}
                onSelectObject={(id) => void openObject(id)}
                onError={setError}
                onNotice={setNotice}
                refreshSignal={refreshSignal}
              />
              {selected && (
                <ObjectEditor
                  detail={selected}
                  spaceId={spaceId}
                  spaceObjects={objects}
                  spaces={spaces}
                  busy={busy}
                  onClose={() => setSelected(null)}
                  onSave={saveObject}
                  onDuplicate={duplicateObject}
                  onArchiveToggle={toggleArchive}
                  onTrash={trashObject}
                  onAddPlacement={addPlacement}
                  onUpdatePlacement={updatePlacement}
                  onRemovePlacement={removePlacement}
                  onMoveHome={moveHome}
                  onError={setError}
                  onNotice={setNotice}
                  onMetadataMutated={async () => {
                    await reloadList(spaceId);
                    setRefreshSignal((n) => n + 1);
                  }}
                />
              )}
            </div>
          )}

          {viewMode === 'space' && !workspaceId && (
            <div className="welcome">
              <h1>Welcome to AL-Dafter</h1>
              <p className="muted">
                Your private, offline workspace. Create a workspace in the sidebar to begin.
              </p>
            </div>
          )}

          {viewMode === 'space' && workspaceId && !currentSpace && (
            <div className="welcome">
              <h1>No space selected</h1>
              <p className="muted">Create a space in the sidebar to start adding objects.</p>
            </div>
          )}

          {viewMode === 'space' && currentSpace && (
            <div className={selected ? 'workspace has-editor' : 'workspace'}>
              <SpaceView
                space={currentSpace}
                folders={folders}
                objects={objects}
                linkedViews={linkedViews}
                types={types}
                folderFilter={folderFilter}
                selectedId={selected?.object.id ?? null}
                showArchived={showArchived}
                busy={busy}
                onFolderFilterChange={setFolderFilter}
                onShowArchivedChange={setShowArchived}
                onSelectObject={(id) => void openObject(id)}
                onOpenDatabases={() => setViewMode('databases')}
                onUnlinkDatabaseView={unlinkDatabaseView}
                onCreateObject={createObject}
                onCreateFolder={createFolder}
                onRenameFolder={renameFolder}
                onMoveFolder={moveFolder}
                onDeleteFolder={deleteFolder}
                onCreateType={createType}
              />
              {selected && (
                <ObjectEditor
                  detail={selected}
                  spaceId={spaceId}
                  spaceObjects={objects}
                  spaces={spaces}
                  busy={busy}
                  onClose={() => setSelected(null)}
                  onSave={saveObject}
                  onDuplicate={duplicateObject}
                  onArchiveToggle={toggleArchive}
                  onTrash={trashObject}
                  onAddPlacement={addPlacement}
                  onUpdatePlacement={updatePlacement}
                  onRemovePlacement={removePlacement}
                  onMoveHome={moveHome}
                  onError={setError}
                  onNotice={setNotice}
                  onMetadataMutated={async () => {
                    await reloadList(spaceId);
                    setRefreshSignal((n) => n + 1);
                  }}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
