import { buildFolderTree, flattenFolderTree, folderSubtreeIds } from '@/lib/folders';
import { displayTitle, formatDate, typeLabel } from '@/lib/format';
import type { Folder, ObjectListItem, ObjectType, Space } from '@/lib/types';
import { useMemo, useState } from 'react';

interface SpaceViewProps {
  space: Space;
  folders: Folder[];
  objects: ObjectListItem[];
  types: ObjectType[];
  folderFilter: string | null | undefined;
  selectedId: string | null;
  showArchived: boolean;
  busy: boolean;
  onFolderFilterChange: (value: string | null | undefined) => void;
  onShowArchivedChange: (value: boolean) => void;
  onSelectObject: (id: string) => void;
  onCreateObject: (input: {
    typeName: string;
    title: string;
    folderId: string | null;
  }) => Promise<boolean>;
  onCreateFolder: (name: string, parentId: string | null) => Promise<boolean>;
  onCreateType: (typeName: string, label: string) => Promise<string | null>;
}

export function SpaceView({
  space,
  folders,
  objects,
  types,
  folderFilter,
  selectedId,
  showArchived,
  busy,
  onFolderFilterChange,
  onShowArchivedChange,
  onSelectObject,
  onCreateObject,
  onCreateFolder,
  onCreateType,
}: SpaceViewProps): React.ReactElement {
  const [typeName, setTypeName] = useState('note');
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [folderForm, setFolderForm] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderParent, setFolderParent] = useState<string>('');
  const [typeForm, setTypeForm] = useState(false);
  const [typeSlug, setTypeSlug] = useState('');
  const [typeText, setTypeText] = useState('');

  const tree = useMemo(() => buildFolderTree(folders), [folders]);
  const flatFolders = useMemo(() => flattenFolderTree(tree), [tree]);

  const visibleObjects = useMemo(() => {
    if (folderFilter === undefined) return objects;
    if (folderFilter === null) return objects.filter((item) => item.folderId === null);
    const subtree = folderSubtreeIds(folders, folderFilter);
    return objects.filter((item) => item.folderId !== null && subtree.has(item.folderId));
  }, [objects, folders, folderFilter]);

  const submitObject = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const ok = await onCreateObject({
      typeName,
      title: title.trim() || 'Untitled',
      folderId: folderId || null,
    });
    if (ok) setTitle('');
  };

  const submitFolder = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (await onCreateFolder(folderName, folderParent || null)) {
      setFolderName('');
      setFolderForm(false);
    }
  };

  const submitType = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const created = await onCreateType(typeSlug, typeText);
    if (created) {
      setTypeName(created);
      setTypeSlug('');
      setTypeText('');
      setTypeForm(false);
    }
  };

  return (
    <section className="space-view" aria-label={`Space ${space.name}`}>
      <header className="space-header">
        <div>
          <h2>{space.name}</h2>
          <p className="muted small">
            {objects.length} object{objects.length === 1 ? '' : 's'}
            {space.description ? ` · ${space.description}` : ''}
          </p>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => onShowArchivedChange(event.target.checked)}
          />
          Show archived
        </label>
      </header>

      <form className="composer" onSubmit={submitObject}>
        <select
          className="select compact"
          value={typeName}
          onChange={(event) => setTypeName(event.target.value)}
          aria-label="Object type"
        >
          {types.map((type) => (
            <option key={type.typeName} value={type.typeName}>
              {type.label}
            </option>
          ))}
        </select>
        <input
          className="input grow"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder={`New ${typeLabel(typeName).toLowerCase()} title`}
          dir="auto"
        />
        <select
          className="select compact"
          value={folderId}
          onChange={(event) => setFolderId(event.target.value)}
          aria-label="Folder"
        >
          <option value="">Space root</option>
          {flatFolders.map((node) => (
            <option key={node.folder.id} value={node.folder.id}>
              {'  '.repeat(node.depth)}
              {node.folder.name}
            </option>
          ))}
        </select>
        <button className="button primary" type="submit" disabled={busy}>
          Create
        </button>
      </form>

      <div className="type-bar">
        <button
          type="button"
          className="chip is-ghost"
          onClick={() => setTypeForm((value) => !value)}
        >
          + Custom type
        </button>
        {typeForm && (
          <form className="inline-form" onSubmit={submitType}>
            <input
              className="input"
              value={typeSlug}
              onChange={(event) => setTypeSlug(event.target.value)}
              placeholder="slug (e.g. recipe)"
              aria-label="Type slug"
            />
            <input
              className="input"
              value={typeText}
              onChange={(event) => setTypeText(event.target.value)}
              placeholder="Label"
              aria-label="Type label"
              dir="auto"
            />
            <button
              className="button"
              type="submit"
              disabled={!typeSlug.trim() || !typeText.trim()}
            >
              Add type
            </button>
          </form>
        )}
      </div>

      <div className="folder-bar">
        <button
          type="button"
          className={folderFilter === undefined ? 'chip is-active' : 'chip'}
          onClick={() => onFolderFilterChange(undefined)}
        >
          All
        </button>
        <button
          type="button"
          className={folderFilter === null ? 'chip is-active' : 'chip'}
          onClick={() => onFolderFilterChange(null)}
        >
          Root
        </button>
        {flatFolders.map((node) => (
          <button
            key={node.folder.id}
            type="button"
            className={folderFilter === node.folder.id ? 'chip is-active' : 'chip'}
            style={{ marginInlineStart: `${node.depth * 12}px` }}
            onClick={() => onFolderFilterChange(node.folder.id)}
          >
            {node.folder.name}
          </button>
        ))}
        <button
          type="button"
          className="chip is-ghost"
          onClick={() => setFolderForm((value) => !value)}
        >
          + Folder
        </button>
      </div>

      {folderForm && (
        <form className="inline-form folder-form" onSubmit={submitFolder}>
          <input
            className="input"
            value={folderName}
            onChange={(event) => setFolderName(event.target.value)}
            placeholder="Folder name"
            autoFocus
            dir="auto"
          />
          <select
            className="select compact"
            value={folderParent}
            onChange={(event) => setFolderParent(event.target.value)}
            aria-label="Parent folder"
          >
            <option value="">Top level</option>
            {flatFolders.map((node) => (
              <option key={node.folder.id} value={node.folder.id}>
                {'  '.repeat(node.depth)}
                {node.folder.name}
              </option>
            ))}
          </select>
          <button className="button" type="submit" disabled={!folderName.trim()}>
            Add folder
          </button>
        </form>
      )}

      <div className="object-list" role="list">
        {visibleObjects.map((item) => (
          <button
            key={item.placementId}
            type="button"
            role="listitem"
            className={
              item.object.id === selectedId ? 'object-row is-active' : 'object-row'
            }
            onClick={() => onSelectObject(item.object.id)}
          >
            <span className={`type-badge type-${item.object.typeName}`}>
              {typeLabel(item.object.typeName)}
            </span>
            <span className="object-main">
              <span className="object-title" dir="auto">
                {displayTitle(item.object.title, item.alias)}
              </span>
              <span className="muted small">
                {item.object.archivedAt ? 'Archived · ' : ''}
                Updated {formatDate(item.object.updatedAt)}
              </span>
            </span>
            {item.placementKind === 'linked' && <span className="pill">Linked</span>}
          </button>
        ))}
        {visibleObjects.length === 0 && (
          <div className="empty">
            <p>Nothing here yet.</p>
            <p className="muted small">
              Create an object above or choose another folder filter.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
