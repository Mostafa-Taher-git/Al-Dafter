import {
  DatabaseIcon,
  FolderIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  TrashIcon,
} from '@/lib/icons';
import type { Space, Workspace } from '@/lib/types';
import { useState } from 'react';

export type ViewMode = 'space' | 'databases' | 'trash' | 'favorites';

interface SidebarProps {
  workspaces: Workspace[];
  workspaceId: string | null;
  onSelectWorkspace: (id: string) => void;
  spaces: Space[];
  spaceId: string | null;
  onSelectSpace: (id: string) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  favoriteCount: number;
  onCreateWorkspace: (name: string) => Promise<boolean>;
  onRenameWorkspace: (id: string, name: string) => Promise<boolean>;
  onCreateSpace: (name: string) => Promise<boolean>;
  onRenameSpace: (id: string, name: string) => Promise<boolean>;
  onDeleteSpace: (id: string) => Promise<boolean>;
}

export function Sidebar({
  workspaces,
  workspaceId,
  onSelectWorkspace,
  spaces,
  spaceId,
  onSelectSpace,
  viewMode,
  onViewModeChange,
  favoriteCount,
  onCreateWorkspace,
  onRenameWorkspace,
  onCreateSpace,
  onRenameSpace,
  onDeleteSpace,
}: SidebarProps): React.ReactElement {
  const [wsForm, setWsForm] = useState(false);
  const [wsName, setWsName] = useState('');
  const [wsRename, setWsRename] = useState(false);
  const [wsRenameText, setWsRenameText] = useState('');
  const [spaceForm, setSpaceForm] = useState(false);
  const [spaceName, setSpaceName] = useState('');
  const [spaceRenameId, setSpaceRenameId] = useState<string | null>(null);
  const [spaceRenameText, setSpaceRenameText] = useState('');

  const activeWorkspace = workspaces.find((w) => w.id === workspaceId) ?? null;

  const submitWorkspace = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onCreateWorkspace(wsName)) {
      setWsName('');
      setWsForm(false);
    }
  };

  const submitWorkspaceRename = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!workspaceId) return;
    if (await onRenameWorkspace(workspaceId, wsRenameText)) setWsRename(false);
  };

  const submitSpace = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onCreateSpace(spaceName)) {
      setSpaceName('');
      setSpaceForm(false);
    }
  };

  const submitSpaceRename = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!spaceRenameId) return;
    if (await onRenameSpace(spaceRenameId, spaceRenameText)) setSpaceRenameId(null);
  };

  return (
    <aside className="sidebar" aria-label="Workspaces and spaces">
      <div className="sidebar-section">
        <div className="sidebar-heading">
          <span>Workspace</span>
          <div className="sidebar-actions">
            {activeWorkspace && (
              <button
                type="button"
                className="icon-button small-icon"
                aria-label="Rename workspace"
                title="Rename workspace"
                onClick={() => {
                  setWsRenameText(activeWorkspace.name);
                  setWsRename((v) => !v);
                }}
              >
                <PencilIcon size={14} />
              </button>
            )}
            <button
              type="button"
              className="icon-button small-icon"
              aria-label="New workspace"
              title="New workspace"
              onClick={() => setWsForm((v) => !v)}
            >
              <PlusIcon size={15} />
            </button>
          </div>
        </div>
        <select
          className="select"
          value={workspaceId ?? ''}
          onChange={(event) => onSelectWorkspace(event.target.value)}
          disabled={workspaces.length === 0}
        >
          {workspaces.length === 0 && <option value="">No workspaces</option>}
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
          ))}
        </select>
        {wsRename && activeWorkspace && (
          <form className="inline-form" onSubmit={submitWorkspaceRename}>
            <input
              className="input"
              value={wsRenameText}
              onChange={(event) => setWsRenameText(event.target.value)}
              placeholder="Workspace name"
              dir="auto"
              autoFocus
            />
            <button className="button" type="submit" disabled={!wsRenameText.trim()}>Save</button>
          </form>
        )}
        {wsForm && (
          <form className="inline-form" onSubmit={submitWorkspace}>
            <input
              className="input"
              value={wsName}
              onChange={(event) => setWsName(event.target.value)}
              placeholder="Workspace name"
              dir="auto"
              autoFocus
            />
            <button className="button" type="submit" disabled={!wsName.trim()}>Add</button>
          </form>
        )}
      </div>

      <div className="sidebar-section sidebar-grow">
        <div className="sidebar-heading">
          <span>Spaces</span>
          <button
            type="button"
            className="icon-button small-icon"
            aria-label="New space"
            title="New space"
            onClick={() => setSpaceForm((v) => !v)}
            disabled={!workspaceId}
          >
            <PlusIcon size={15} />
          </button>
        </div>
        <nav className="space-list" aria-label="Spaces">
          {spaces.map((space) => (
            <div key={space.id} className="space-row">
              <button
                type="button"
                className={
                  viewMode === 'space' && space.id === spaceId ? 'space-item is-active' : 'space-item'
                }
                onClick={() => {
                  onViewModeChange('space');
                  onSelectSpace(space.id);
                }}
              >
                <FolderIcon size={15} />
                <span className="space-name">{space.name}</span>
              </button>
              {space.id === spaceId && viewMode === 'space' && (
                <div className="space-row-actions">
                  <button
                    type="button"
                    className="icon-button small-icon"
                    aria-label={`Rename ${space.name}`}
                    title="Rename space"
                    onClick={() => {
                      setSpaceRenameId(spaceRenameId === space.id ? null : space.id);
                      setSpaceRenameText(space.name);
                    }}
                  >
                    <PencilIcon size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-button small-icon danger-hover"
                    aria-label={`Delete ${space.name}`}
                    title="Delete empty space"
                    onClick={() => void onDeleteSpace(space.id)}
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              )}
            </div>
          ))}
          {spaces.length === 0 && <p className="muted small">No spaces yet.</p>}
        </nav>
        {spaceRenameId && (
          <form className="inline-form" onSubmit={submitSpaceRename}>
            <input
              className="input"
              value={spaceRenameText}
              onChange={(event) => setSpaceRenameText(event.target.value)}
              placeholder="Space name"
              dir="auto"
              autoFocus
            />
            <button className="button" type="submit" disabled={!spaceRenameText.trim()}>Save</button>
          </form>
        )}
        {spaceForm && (
          <form className="inline-form" onSubmit={submitSpace}>
            <input
              className="input"
              value={spaceName}
              onChange={(event) => setSpaceName(event.target.value)}
              placeholder="Space name"
              dir="auto"
              autoFocus
            />
            <button className="button" type="submit" disabled={!spaceName.trim()}>Add</button>
          </form>
        )}
      </div>

      <div className="sidebar-section">
        <div className="sidebar-heading"><span>Library</span></div>
        <button
          type="button"
          className={viewMode === 'favorites' ? 'space-item is-active' : 'space-item'}
          onClick={() => onViewModeChange(viewMode === 'favorites' ? 'space' : 'favorites')}
        >
          <StarIcon size={15} />
          <span className="space-name">Favorites</span>
          {favoriteCount > 0 && <span className="nav-count">{favoriteCount}</span>}
        </button>
        <button
          type="button"
          className={viewMode === 'databases' ? 'space-item is-active' : 'space-item'}
          onClick={() => onViewModeChange(viewMode === 'databases' ? 'space' : 'databases')}
        >
          <DatabaseIcon size={15} />
          <span className="space-name">Databases &amp; Schema</span>
        </button>
        <button
          type="button"
          className={viewMode === 'trash' ? 'space-item is-active' : 'space-item'}
          onClick={() => onViewModeChange(viewMode === 'trash' ? 'space' : 'trash')}
        >
          <TrashIcon size={15} />
          <span className="space-name">Trash</span>
        </button>
      </div>

      <footer className="sidebar-footer">
        <span className="status-dot" aria-hidden="true" />
        <span>Local-first · offline</span>
        <span className="nav-version">v0.3</span>
      </footer>
    </aside>
  );
}
