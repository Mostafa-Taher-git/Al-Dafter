// Phase 2 — Typed Tauri IPC client. Every call maps to a Rust command in
// src-tauri/src/commands.rs. Errors surface as rejected promises with the
// Rust error string (no silent fallbacks, no fake data).

import { invoke } from '@tauri-apps/api/core';
import type {
  CreateObjectInput,
  Folder,
  ObjectDetail,
  ObjectListItem,
  ObjectType,
  Placement,
  Space,
  Workspace,
} from './types';

export const api = {
  status: () =>
    invoke<{ app: string; phase: number; schemaVersion: number; dataDir: string }>('app_status'),

  workspaces: {
    list: () => invoke<Workspace[]>('workspace_list'),
    create: (name: string, description?: string) =>
      invoke<Workspace>('workspace_create', { name, description }),
    update: (id: string, patch: { name?: string; description?: string }) =>
      invoke<Workspace>('workspace_update', { id, ...patch }),
    remove: (id: string) => invoke<void>('workspace_delete', { id }),
  },

  spaces: {
    list: (workspaceId: string) => invoke<Space[]>('space_list', { workspaceId }),
    create: (workspaceId: string, name: string, description?: string) =>
      invoke<Space>('space_create', { workspaceId, name, description }),
    update: (id: string, patch: { name?: string; description?: string }) =>
      invoke<Space>('space_update', { id, ...patch }),
    remove: (id: string) => invoke<void>('space_delete', { id }),
  },

  folders: {
    list: (spaceId: string) => invoke<Folder[]>('folder_list', { spaceId }),
    create: (spaceId: string, name: string, parentId?: string | null) =>
      invoke<Folder>('folder_create', { spaceId, name, parentId }),
    update: (id: string, name: string) => invoke<Folder>('folder_update', { id, name }),
    move: (id: string, parentId?: string | null) =>
      invoke<Folder>('folder_move', { id, parentId }),
    remove: (id: string) => invoke<void>('folder_delete', { id }),
  },

  objectTypes: {
    list: () => invoke<ObjectType[]>('object_type_list'),
    create: (typeName: string, label: string) =>
      invoke<ObjectType>('object_type_create', { typeName, label }),
  },

  objects: {
    list: (spaceId: string, includeArchived = false) =>
      invoke<ObjectListItem[]>('object_list', { spaceId, includeArchived }),
    get: (id: string) => invoke<ObjectDetail>('object_get', { id }),
    create: (input: CreateObjectInput) => invoke<ObjectDetail>('object_create', { input }),
    update: (id: string, patch: { title?: string; content?: string }) =>
      invoke<ObjectDetail>('object_update', { id, ...patch }),
    trash: (id: string) => invoke<void>('object_trash', { id }),
    restore: (id: string) => invoke<ObjectDetail>('object_restore', { id }),
    archive: (id: string) => invoke<ObjectDetail>('object_archive', { id }),
    unarchive: (id: string) => invoke<ObjectDetail>('object_unarchive', { id }),
    duplicate: (id: string) => invoke<ObjectDetail>('object_duplicate', { id }),
    moveHome: (id: string, spaceId: string, folderId?: string | null) =>
      invoke<ObjectDetail>('object_move_home', { id, spaceId, folderId }),
  },

  placements: {
    list: (objectId: string) => invoke<Placement[]>('placement_list', { objectId }),
    add: (
      objectId: string,
      spaceId: string,
      folderId?: string | null,
      alias?: string,
    ) =>
      invoke<Placement>('placement_add', {
        objectId,
        spaceId,
        folderId,
        alias,
      }),
    update: (
      id: string,
      patch: {
        alias?: string;
        icon?: string;
        color?: string;
        visible?: boolean;
        position?: number;
      },
    ) => invoke<Placement>('placement_update', { id, ...patch }),
    remove: (id: string) => invoke<void>('placement_remove', { id }),
  },
};

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String(error);
}
