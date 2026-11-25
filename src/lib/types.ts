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

// ---------------------------------------------------------------- Phase 3 types

export type PropertyType =
  | 'text'
  | 'rich_text'
  | 'number'
  | 'currency'
  | 'date'
  | 'date_range'
  | 'checkbox'
  | 'select'
  | 'multi_select'
  | 'url'
  | 'email'
  | 'file'
  | 'relation'
  | 'rating'
  | 'formula'
  | 'created_at'
  | 'modified_at';

export interface Tag {
  id: string;
  name: string;
  color: string | null;
  spaceId: string | null;
  usageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface PropertyDefinition {
  id: string;
  name: string;
  key: string;
  propType: PropertyType;
  spaceId: string | null;
  required: boolean;
  defaultValue: unknown;
  options: Record<string, unknown>;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export interface PropertyValueRecord {
  objectId: string;
  propertyId: string;
  value: unknown;
  textValue: string | null;
  numValue: number | null;
  updatedAt: number;
}

export interface CreatePropertyInput {
  name: string;
  key: string;
  propType: PropertyType;
  spaceId?: string | null;
  required?: boolean;
  defaultValue?: unknown;
  options?: Record<string, unknown>;
  description?: string;
}

export type Cardinality = 'one_to_one' | 'one_to_many' | 'many_to_many';

export interface RelationType {
  id: string;
  name: string;
  inverseName: string;
  cardinality: Cardinality;
  bidirectional: boolean;
  sourceType: string | null;
  targetType: string | null;
  spaceId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ObjectRelationItem {
  id: string;
  relationTypeId: string;
  relationLabel: string;
  direction: 'outgoing' | 'incoming';
  relatedObjectId: string;
  relatedTitle: string;
  relatedTypeName: string;
  position: number;
  data: Record<string, unknown>;
  createdAt: number;
}

export type RollupAggregation =
  | 'count'
  | 'count_checked'
  | 'count_unchecked'
  | 'percent_checked'
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'values';

export interface RelationRollup {
  id: string;
  name: string;
  key: string;
  ownerTypeName: string | null;
  relationTypeId: string;
  targetPropertyId: string | null;
  aggregation: RollupAggregation;
  spaceId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface RollupValue {
  rollupId: string;
  key: string;
  value: unknown;
}

export type DatabaseViewType =
  | 'table'
  | 'list'
  | 'kanban'
  | 'calendar'
  | 'timeline'
  | 'gallery';

export interface StructuredFilter {
  field: string;
  op: string;
  value?: unknown;
}

export interface StructuredSort {
  field: string;
  descending?: boolean;
}

export interface ViewConfig {
  filters?: StructuredFilter[];
  sorts?: StructuredSort[];
  groupBy?: string | null;
  visibleProperties?: string[];
  dateField?: string | null;
  endDateField?: string | null;
  kanbanField?: string | null;
}

export interface DatabaseRecord {
  id: string;
  name: string;
  description: string;
  scope: 'local' | 'global';
  spaceId: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export interface DatabaseSource {
  id: string;
  databaseId: string;
  sourceKind: 'space' | 'type' | 'tag' | 'all';
  sourceRef: string | null;
  createdAt: number;
}

export interface DatabaseView {
  id: string;
  databaseId: string;
  name: string;
  viewType: DatabaseViewType;
  config: ViewConfig;
  position: number;
  createdAt: number;
  updatedAt: number;
}

export interface LinkedDatabaseView {
  id: string;
  spaceId: string;
  databaseId: string;
  databaseName: string;
  viewId: string | null;
  title: string | null;
  position: number;
  createdAt: number;
}

export interface DatabaseDetail {
  database: DatabaseRecord;
  sources: DatabaseSource[];
  views: DatabaseView[];
}

export interface DatabaseRow {
  object: ObjectRecord;
  tags: Tag[];
  properties: Record<string, unknown>;
  rollups: Record<string, unknown>;
  formulas: Record<string, unknown>;
}

export interface DatabaseQueryResult {
  database: DatabaseRecord;
  sources: DatabaseSource[];
  views: DatabaseView[];
  activeView: DatabaseView | null;
  properties: PropertyDefinition[];
  rollups: RelationRollup[];
  rows: DatabaseRow[];
}

// ------------------------------------------------------- daily-use additions

export interface SearchHit {
  object: ObjectRecord;
  snippet: string;
  homeSpaceId: string | null;
  homeSpaceName: string | null;
}

export interface BacklinkItem {
  sourceObjectId: string;
  sourceTitle: string;
  sourceTypeName: string;
  linkText: string;
}

export interface ObjectRevision {
  id: string;
  objectId: string;
  title: string;
  content: string;
  reason: string;
  createdAt: number;
}

export interface TemplateRecord {
  id: string;
  name: string;
  typeName: string;
  titleTemplate: string;
  content: string;
  createdAt: number;
  updatedAt: number;
}

// ------------------------------------------------------- remaining modules

export interface HabitRecord {
  id: string; name: string; frequency: string; targetCount: number;
  color: string | null; todayCount: number; streak: number; createdAt: number;
}
export interface ReminderRecord {
  id: string; title: string; objectId: string | null; remindAt: number;
  recurrence: string; snoozedUntil: number | null; dismissedAt: number | null; createdAt: number;
}
export interface AutomationRule {
  id: string; name: string; triggerEvent: string; filterType: string | null;
  actionKind: string; actionValue: string; enabled: boolean; createdAt: number; updatedAt: number;
}
export interface AutomationLogItem {
  id: string; ruleId: string; ruleName: string; objectId: string;
  status: string; message: string; createdAt: number;
}
export interface AttachmentRecord {
  id: string; objectId: string | null; fileName: string; mimeType: string;
  sizeBytes: number; storedPath: string; sha256Hex: string; createdAt: number;
}
export interface ExternalReferenceRecord {
  id: string; objectId: string | null; label: string; targetPath: string;
  existsOnDisk: boolean; createdAt: number;
}
export interface TrustedDevice {
  id: string; deviceName: string; endpoint: string; lastSyncedAt: number | null; createdAt: number;
}
export interface SyncLogItem {
  id: string; peerId: string | null; direction: string; status: string;
  itemsTransferred: number; conflicts: number; details: string; createdAt: number;
}
export interface BackupInfo {
  fileName: string; path: string; sizeBytes: number; createdAt: number; quickCheckOk: boolean;
}
export interface IntegrityReport {
  quickCheck: string; objects: number; placements: number; orphanPlacements: number;
  objectsWithoutHome: number; brokenWikiLinks: number; trashedObjects: number; healthy: boolean;
}

// ------------------------------------------------------- page-first workspace

export interface PageNode {
  object: ObjectRecord;
  parentId: string | null;
  childCount: number;
  depth: number;
}
export interface PageBlock {
  id: string;
  pageId: string;
  kind: string;
  content: string;
  data: Record<string, unknown>;
  position: number;
  createdAt: number;
  updatedAt: number;
}
export interface WhiteboardNode {
  id: string; kind: string; text: string; x: number; y: number; objectId: string | null;
}
export interface WhiteboardEdge { id: string; from: string; to: string }
export interface WhiteboardDoc {
  objectId: string; nodes: WhiteboardNode[]; edges: WhiteboardEdge[];
}
export interface GraphNode {
  id: string; title: string; typeName: string; spaceId: string | null;
}
export interface GraphEdge { from: string; to: string; kind: string }
export interface GraphData { nodes: GraphNode[]; edges: GraphEdge[] }
