// Phase 2 — TypeScript mirror of src-tauri/src/model.rs (camelCase).

export interface Workspace {
  id: string;
  name: string;
  description: string;
  color: string | null;
  position: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Space {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  position: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface Folder {
  id: string;
  spaceId: string;
  parentId: string | null;
  name: string;
  position: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface ObjectRecord {
  id: string;
  typeName: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  deletedAt: number | null;
}

export interface Placement {
  id: string;
  objectId: string;
  spaceId: string;
  folderId: string | null;
  kind: 'home' | 'linked';
  position: number;
  alias: string | null;
  icon: string | null;
  color: string | null;
  visible: boolean;
  data: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ObjectDetail {
  object: ObjectRecord;
  placements: Placement[];
}

export interface ObjectListItem {
  object: ObjectRecord;
  placementId: string;
  placementKind: 'home' | 'linked';
  folderId: string | null;
  alias: string | null;
}

export interface ObjectType {
  typeName: string;
  label: string;
  builtin: boolean;
  createdAt: number;
}

export interface CreateObjectInput {
  typeName: string;
  title: string;
  content?: string;
  spaceId: string;
  folderId?: string | null;
}
