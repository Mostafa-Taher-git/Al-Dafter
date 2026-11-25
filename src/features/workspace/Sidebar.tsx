import type { Space, Workspace } from '@/lib/types';
import { useState } from 'react';

interface SidebarProps {
  workspaces: Workspace[];
  workspaceId: string | null;
  onSelectWorkspace: (id: string) => void;
  spaces: Space[];
  spaceId: string | null;
  onSelectSpace: (id: string) => void;
  onCreateWorkspace: (name: string) => Promise<boolean>;
  onCreateSpace: (name: string) => Promise<boolean>;
}

export function Sidebar({
  workspaces,
  workspaceId,
  onSelectWorkspace,
  spaces,
  spaceId,
  onSelectSpace,
  onCreateWorkspace,
  onCreateSpace,
}: SidebarProps): React.ReactElement {
  const [wsForm, setWsForm] = useState(false);
  const [wsName, setWsName] = useState('');
  const [spaceForm, setSpaceForm] = useState(false);
  const [spaceName, setSpaceName] = useState('');

  const submitWorkspace = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onCreateWorkspace(wsName)) {
      setWsName('');
      setWsForm(false);
    }
  };

  const submitSpace = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onCreateSpace(spaceName)) {
      setSpaceName('');
      setSpaceForm(false);
    }
  };

  return (
    <aside className="sidebar" aria-label="Workspaces and spaces">
      <div className="sidebar-section">
        <div className="sidebar-heading">
          <span>Workspace</span>
          <button
            type="button"
            className="icon-button"
            aria-label="New workspace"
            onClick={() => setWsForm((v) => !v)}
          >
            +
          </button>
        </div>
        <select
          className="select"
          value={workspaceId ?? ''}
          onChange={(event) => onSelectWorkspace(event.target.value)}
          disabled={workspaces.length === 0}
        >
          {workspaces.length === 0 && <option value="">No workspaces</option>}
          {workspaces.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </select>
        {wsForm && (
          <form className="inline-form" onSubmit={submitWorkspace}>
            <input
              className="input"
              value={wsName}
              onChange={(event) => setWsName(event.target.value)}
              placeholder="Workspace name"
              autoFocus
            />
            <button className="button" type="submit" disabled={!wsName.trim()}>
              Add
            </button>
          </form>
        )}
      </div>

      <div className="sidebar-section sidebar-grow">
        <div className="sidebar-heading">
          <span>Spaces</span>
          <button
            type="button"
            className="icon-button"
            aria-label="New space"
            onClick={() => setSpaceForm((v) => !v)}
            disabled={!workspaceId}
          >
            +
          </button>
        </div>
        <nav className="space-list" aria-label="Spaces">
          {spaces.map((space) => (
            <button
              key={space.id}
              type="button"
              className={space.id === spaceId ? 'space-item is-active' : 'space-item'}
              onClick={() => onSelectSpace(space.id)}
            >
              <span className="space-dot" aria-hidden="true" />
              <span className="space-name">{space.name}</span>
            </button>
          ))}
          {spaces.length === 0 && <p className="muted small">No spaces yet.</p>}
        </nav>
        {spaceForm && (
          <form className="inline-form" onSubmit={submitSpace}>
            <input
              className="input"
              value={spaceName}
              onChange={(event) => setSpaceName(event.target.value)}
              placeholder="Space name"
              autoFocus
            />
            <button className="button" type="submit" disabled={!spaceName.trim()}>
              Add
            </button>
          </form>
        )}
      </div>

      <footer className="sidebar-footer">
        <span>Local-first</span>
        <span aria-hidden="true">·</span>
        <span>v0.1</span>
      </footer>
    </aside>
  );
}
