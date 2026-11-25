// Phase 2 — Typed Tauri IPC client. Every call maps to a Rust command in
// src-tauri/src/commands.rs. Errors surface as rejected promises with the
// Rust error string (no silent fallbacks, no fake data).

import { invoke } from '@tauri-apps/api/core';
import type {
  CreateObjectInput,
  CreatePropertyInput,
  DatabaseDetail,
  DatabaseQueryResult,
  DatabaseRecord,
  DatabaseView,
  Folder,
  LinkedDatabaseView,
  ObjectDetail,
  ObjectListItem,
  ObjectRecord,
  ObjectRelationItem,
  ObjectType,
  Placement,
  PropertyDefinition,
  PropertyValueRecord,
  RelationRollup,
  RelationType,
  RollupValue,
  SearchHit,
  BacklinkItem,
  ObjectRevision,
  TemplateRecord,
  IntegrityReport,
  HabitRecord,
  ReminderRecord,
  AutomationRule,
  AutomationLogItem,
  AttachmentRecord,
  ExternalReferenceRecord,
  TrustedDevice,
  SyncLogItem,
  BackupInfo,
  PageNode,
  PageBlock,
  WhiteboardDoc,
  WhiteboardNode,
  WhiteboardEdge,
  GraphData,
  Space,
  Tag,
  ViewConfig,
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
    listTrashed: (spaceId?: string | null) =>
      invoke<ObjectListItem[]>('object_list_trashed', { spaceId }),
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
    setType: (id: string, typeName: string) =>
      invoke<ObjectDetail>('object_set_type', { id, typeName }),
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

  tags: {
    list: (spaceId?: string | null) => invoke<Tag[]>('tag_list', { spaceId }),
    create: (name: string, color?: string | null, spaceId?: string | null) =>
      invoke<Tag>('tag_create', { name, color, spaceId }),
    update: (
      id: string,
      patch: { name?: string; color?: string; promoteGlobal?: boolean },
    ) => invoke<Tag>('tag_update', { id, ...patch }),
    merge: (sourceId: string, targetId: string) =>
      invoke<Tag>('tag_merge', { sourceId, targetId }),
    remove: (id: string) => invoke<void>('tag_delete', { id }),
    listForObject: (objectId: string) =>
      invoke<Tag[]>('tag_list_for_object', { objectId }),
    attachObject: (objectId: string, tagId: string) =>
      invoke<Tag[]>('tag_attach_object', { objectId, tagId }),
    detachObject: (objectId: string, tagId: string) =>
      invoke<Tag[]>('tag_detach_object', { objectId, tagId }),
    listForPlacement: (placementId: string) =>
      invoke<Tag[]>('tag_list_for_placement', { placementId }),
    attachPlacement: (placementId: string, tagId: string) =>
      invoke<Tag[]>('tag_attach_placement', { placementId, tagId }),
    detachPlacement: (placementId: string, tagId: string) =>
      invoke<Tag[]>('tag_detach_placement', { placementId, tagId }),
  },

  properties: {
    listDefinitions: (spaceId?: string | null) =>
      invoke<PropertyDefinition[]>('property_list_definitions', { spaceId }),
    createDefinition: (input: CreatePropertyInput) =>
      invoke<PropertyDefinition>('property_create_definition', { input }),
    updateDefinition: (
      id: string,
      patch: {
        name?: string;
        required?: boolean;
        options?: Record<string, unknown>;
        description?: string;
      },
    ) => invoke<PropertyDefinition>('property_update_definition', { id, ...patch }),
    deleteDefinition: (id: string) => invoke<void>('property_delete_definition', { id }),
    attachToType: (typeName: string, propertyId: string, requiredOverride?: boolean) =>
      invoke<void>('property_attach_to_type', { typeName, propertyId, requiredOverride }),
    listForType: (typeName: string) =>
      invoke<PropertyDefinition[]>('property_list_for_type', { typeName }),
    setValue: (objectId: string, propertyId: string, value: unknown) =>
      invoke<PropertyValueRecord | null>('property_set_value', { objectId, propertyId, value }),
    listForObject: (objectId: string) =>
      invoke<PropertyValueRecord[]>('property_list_for_object', { objectId }),
  },

  relations: {
    listTypes: (spaceId?: string | null) =>
      invoke<RelationType[]>('relation_type_list', { spaceId }),
    createType: (input: {
      name: string;
      inverseName: string;
      cardinality: string;
      bidirectional?: boolean;
      sourceType?: string | null;
      targetType?: string | null;
      spaceId?: string | null;
    }) => invoke<RelationType>('relation_type_create', input),
    link: (
      relationTypeId: string,
      sourceObjectId: string,
      targetObjectId: string,
      data?: Record<string, unknown>,
    ) =>
      invoke<string>('relation_link', {
        relationTypeId,
        sourceObjectId,
        targetObjectId,
        data,
      }),
    unlink: (relationId: string) => invoke<void>('relation_unlink', { relationId }),
    listForObject: (objectId: string) =>
      invoke<ObjectRelationItem[]>('relation_list_for_object', { objectId }),
  },

  rollups: {
    list: (spaceId?: string | null) => invoke<RelationRollup[]>('rollup_list', { spaceId }),
    create: (input: {
      name: string;
      key: string;
      ownerTypeName?: string | null;
      relationTypeId: string;
      targetPropertyId?: string | null;
      aggregation: string;
      spaceId?: string | null;
    }) => invoke<RelationRollup>('rollup_create', input),
    evaluateForObject: (objectId: string) =>
      invoke<RollupValue[]>('rollup_evaluate_for_object', { objectId }),
  },

  formula: {
    validate: (expression: string) => invoke<void>('formula_validate', { expression }),
  },

  databases: {
    list: (spaceId?: string | null) => invoke<DatabaseRecord[]>('database_list', { spaceId }),
    get: (id: string) => invoke<DatabaseDetail>('database_get', { id }),
    create: (input: {
      name: string;
      description?: string;
      scope: 'local' | 'global';
      spaceId?: string | null;
      sourceKind: 'space' | 'type' | 'tag' | 'all';
      sourceRef?: string | null;
    }) => invoke<DatabaseDetail>('database_create', input),
    addSource: (databaseId: string, sourceKind: string, sourceRef?: string | null) =>
      invoke<DatabaseDetail>('database_add_source', { databaseId, sourceKind, sourceRef }),
    remove: (id: string) => invoke<void>('database_delete', { id }),
    createView: (
      databaseId: string,
      name: string,
      viewType: string,
      config?: ViewConfig,
    ) => invoke<DatabaseView>('database_view_create', { databaseId, name, viewType, config }),
    updateView: (
      viewId: string,
      patch: { name?: string; viewType?: string; config?: ViewConfig },
    ) => invoke<DatabaseView>('database_view_update', { viewId, ...patch }),
    deleteView: (viewId: string) => invoke<void>('database_view_delete', { viewId }),
    linkToSpace: (
      spaceId: string,
      databaseId: string,
      viewId?: string | null,
      title?: string,
    ) =>
      invoke<LinkedDatabaseView>('database_link_to_space', {
        spaceId,
        databaseId,
        viewId,
        title,
      }),
    listLinkedInSpace: (spaceId: string) =>
      invoke<LinkedDatabaseView[]>('database_list_linked_in_space', { spaceId }),
    unlinkFromSpace: (linkId: string) =>
      invoke<void>('database_unlink_from_space', { linkId }),
    query: (databaseId: string, viewId?: string | null, includeArchived = false) =>
      invoke<DatabaseQueryResult>('database_query', { databaseId, viewId, includeArchived }),
  },

  search: {
    query: (query: string, typeName?: string | null, limit?: number) =>
      invoke<SearchHit[]>('search_query', { query, typeName, limit }),
    backlinks: (objectId: string) =>
      invoke<BacklinkItem[]>('backlinks_for_object', { objectId }),
  },

  favorites: {
    list: () => invoke<ObjectListItem[]>('favorite_list'),
    set: (objectId: string, favorite: boolean) =>
      invoke<boolean>('favorite_set', { objectId, favorite }),
  },

  revisions: {
    list: (objectId: string) => invoke<ObjectRevision[]>('revision_list', { objectId }),
    restore: (revisionId: string) => invoke<ObjectDetail>('revision_restore', { revisionId }),
  },

  templates: {
    list: () => invoke<TemplateRecord[]>('template_list'),
    create: (name: string, typeName: string, titleTemplate: string, content: string) =>
      invoke<TemplateRecord>('template_create', { name, typeName, titleTemplate, content }),
    createFromObject: (objectId: string, name: string) =>
      invoke<TemplateRecord>('template_create_from_object', { objectId, name }),
    instantiate: (templateId: string, spaceId: string, folderId?: string | null, titleOverride?: string | null) =>
      invoke<ObjectDetail>('template_instantiate', { templateId, spaceId, folderId, titleOverride }),
    remove: (id: string) => invoke<void>('template_delete', { id }),
  },

  habits: {
    list: () => invoke<HabitRecord[]>('habit_list'),
    create: (name: string, frequency: string, targetCount: number, color?: string | null) =>
      invoke<HabitRecord>('habit_create', { name, frequency, targetCount, color }),
    log: (id: string, count: number, note: string) => invoke<HabitRecord>('habit_log', { id, count, note }),
    archive: (id: string) => invoke<void>('habit_archive', { id }),
  },

  reminders: {
    list: () => invoke<ReminderRecord[]>('reminder_list'),
    create: (title: string, objectId: string | null, remindAt: number, recurrence: string) =>
      invoke<ReminderRecord>('reminder_create', { title, objectId, remindAt, recurrence }),
    snooze: (id: string, until: number) => invoke<ReminderRecord>('reminder_snooze', { id, until }),
    dismiss: (id: string) => invoke<ReminderRecord>('reminder_dismiss', { id }),
    remove: (id: string) => invoke<void>('reminder_delete', { id }),
  },

  automation: {
    listRules: () => invoke<AutomationRule[]>('automation_list_rules'),
    createRule: (name: string, triggerEvent: string, filterType: string | null, actionKind: string, actionValue: string) =>
      invoke<AutomationRule>('automation_create_rule', { name, triggerEvent, filterType, actionKind, actionValue }),
    toggleRule: (id: string, enabled: boolean) => invoke<AutomationRule>('automation_toggle_rule', { id, enabled }),
    deleteRule: (id: string) => invoke<void>('automation_delete_rule', { id }),
    listLog: () => invoke<AutomationLogItem[]>('automation_list_log'),
  },

  files: {
    attachments: () => invoke<AttachmentRecord[]>('attachment_list'),
    addAttachment: (objectId: string | null, path: string) => invoke<AttachmentRecord>('attachment_add', { objectId, path }),
    removeAttachment: (id: string) => invoke<void>('attachment_remove', { id }),
    external: () => invoke<ExternalReferenceRecord[]>('external_list'),
    addExternal: (objectId: string | null, label: string, path: string) => invoke<ExternalReferenceRecord>('external_add', { objectId, label, path }),
    removeExternal: (id: string) => invoke<void>('external_remove', { id }),
  },

  devices: {
    list: () => invoke<TrustedDevice[]>('device_list'),
    pair: (name: string, endpoint: string, pairCode: string) => invoke<TrustedDevice>('device_pair', { name, endpoint, pairCode }),
    revoke: (id: string) => invoke<void>('device_revoke', { id }),
    log: () => invoke<SyncLogItem[]>('sync_log_list'),
  },

  backup: {
    create: () => invoke<BackupInfo>('backup_create'),
    list: () => invoke<BackupInfo[]>('backup_list'),
    verify: (fileName: string) => invoke<boolean>('backup_verify', { fileName }),
  },

  system: {
    integrity: () => invoke<IntegrityReport>('integrity_report'),
    getSetting: (key: string) => invoke<string | null>('setting_get', { key }),
    setSetting: (key: string, value: string) => invoke<void>('setting_set', { key, value }),
    onboardingStatus: () => invoke<boolean>('onboarding_status'),
    onboardingComplete: () => invoke<void>('onboarding_complete'),
    lockStatus: () => invoke<boolean>('lock_status'),
    setLock: (pin: string) => invoke<void>('lock_set', { pin }),
    verifyLock: (pin: string) => invoke<boolean>('lock_verify', { pin }),
  },

  transfer: {
    exportMarkdown: (dir?: string) => invoke<{ count: number; path: string }>('export_markdown', { dir }),
    exportJson: () => invoke<string>('export_json'),
    importMarkdown: (path: string) => invoke<number>('import_markdown_folder', { path }),
  },

  pages: {
    create: (spaceId: string, parentId: string | null, title: string) =>
      invoke<ObjectDetail>('page_create', { spaceId, parentId, title }),
    tree: (spaceId: string) => invoke<PageNode[]>('page_tree', { spaceId }),
    children: (parentId?: string | null) => invoke<PageNode[]>('page_children', { parentId }),
    move: (id: string, parentId: string | null, spaceId?: string | null) =>
      invoke<void>('page_move', { id, parentId, spaceId }),
    breadcrumbs: (id: string) => invoke<ObjectRecord[]>('page_breadcrumbs', { id }),
  },

  blocks: {
    list: (pageId: string) => invoke<PageBlock[]>('block_list', { pageId }),
    insert: (pageId: string, kind: string, content: string, data?: Record<string, unknown>, position?: number) =>
      invoke<PageBlock>('block_insert', { pageId, kind, content, data, position }),
    update: (id: string, content: string, data?: Record<string, unknown>) =>
      invoke<PageBlock>('block_update', { id, content, data }),
    move: (id: string, position: number) => invoke<void>('block_move', { id, position }),
    remove: (id: string) => invoke<void>('block_delete', { id }),
  },

  whiteboards: {
    create: (spaceId: string, name: string) => invoke<WhiteboardDoc>('whiteboard_create', { spaceId, name }),
    get: (objectId: string) => invoke<WhiteboardDoc>('whiteboard_get', { objectId }),
    save: (objectId: string, nodes: WhiteboardNode[], edges: WhiteboardEdge[]) =>
      invoke<WhiteboardDoc>('whiteboard_save', { objectId, nodes, edges }),
  },

  graph: {
    data: (workspaceId?: string | null, spaceId?: string | null) =>
      invoke<GraphData>('graph_data', { workspaceId, spaceId }),
  },
};

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return String(error);
}
