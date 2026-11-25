// Phase 2 — Domain models shared by the Rust store, Tauri commands and React UI.
// Serialized as camelCase for the TypeScript client.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub description: String,
    pub color: Option<String>,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    pub description: String,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub space_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Object {
    pub id: String,
    pub type_name: String,
    pub title: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub archived_at: Option<i64>,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    pub id: String,
    pub object_id: String,
    pub space_id: String,
    pub folder_id: Option<String>,
    /// `home` or `linked` (Part 6.3).
    pub kind: String,
    pub position: i64,
    pub alias: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub visible: bool,
    pub data: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectDetail {
    pub object: Object,
    pub placements: Vec<Placement>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectListItem {
    pub object: Object,
    pub placement_id: String,
    pub placement_kind: String,
    pub folder_id: Option<String>,
    pub alias: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectType {
    pub type_name: String,
    pub label: String,
    pub builtin: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateObjectInput {
    pub type_name: String,
    pub title: String,
    #[serde(default)]
    pub content: String,
    pub space_id: String,
    pub folder_id: Option<String>,
}

// ---------------------------------------------------------------- Phase 3 models

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub space_id: Option<String>,
    pub usage_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PropertyDefinition {
    pub id: String,
    pub name: String,
    pub key: String,
    pub prop_type: String,
    pub space_id: Option<String>,
    pub required: bool,
    pub default_value: Option<serde_json::Value>,
    pub options: serde_json::Value,
    pub description: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PropertyValueRecord {
    pub object_id: String,
    pub property_id: String,
    pub value: serde_json::Value,
    pub text_value: Option<String>,
    pub num_value: Option<f64>,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePropertyInput {
    pub name: String,
    pub key: String,
    pub prop_type: String,
    pub space_id: Option<String>,
    #[serde(default)]
    pub required: bool,
    pub default_value: Option<serde_json::Value>,
    #[serde(default)]
    pub options: serde_json::Value,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RelationType {
    pub id: String,
    pub name: String,
    pub inverse_name: String,
    pub cardinality: String,
    pub bidirectional: bool,
    pub source_type: Option<String>,
    pub target_type: Option<String>,
    pub space_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectRelationItem {
    pub id: String,
    pub relation_type_id: String,
    pub relation_label: String,
    pub direction: String, // "outgoing" | "incoming"
    pub related_object_id: String,
    pub related_title: String,
    pub related_type_name: String,
    pub position: i64,
    pub data: serde_json::Value,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RelationRollup {
    pub id: String,
    pub name: String,
    pub key: String,
    pub owner_type_name: Option<String>,
    pub relation_type_id: String,
    pub target_property_id: Option<String>,
    pub aggregation: String,
    pub space_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RollupValue {
    pub rollup_id: String,
    pub key: String,
    pub value: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRecord {
    pub id: String,
    pub name: String,
    pub description: String,
    pub scope: String,
    pub space_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSource {
    pub id: String,
    pub database_id: String,
    pub source_kind: String,
    pub source_ref: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseView {
    pub id: String,
    pub database_id: String,
    pub name: String,
    pub view_type: String,
    pub config: serde_json::Value,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedDatabaseView {
    pub id: String,
    pub space_id: String,
    pub database_id: String,
    pub database_name: String,
    pub view_id: Option<String>,
    pub title: Option<String>,
    pub position: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseDetail {
    pub database: DatabaseRecord,
    pub sources: Vec<DatabaseSource>,
    pub views: Vec<DatabaseView>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseRow {
    pub object: Object,
    pub tags: Vec<Tag>,
    pub properties: serde_json::Map<String, serde_json::Value>,
    pub rollups: serde_json::Map<String, serde_json::Value>,
    pub formulas: serde_json::Map<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseQueryResult {
    pub database: DatabaseRecord,
    pub sources: Vec<DatabaseSource>,
    pub views: Vec<DatabaseView>,
    pub active_view: Option<DatabaseView>,
    pub properties: Vec<PropertyDefinition>,
    pub rollups: Vec<RelationRollup>,
    pub rows: Vec<DatabaseRow>,
}

// ---------------------------------------------------------------- Phase 4–12 models

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ObjectRevision {
    pub id: String,
    pub object_id: String,
    pub title: String,
    pub content: String,
    pub reason: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TemplateRecord {
    pub id: String,
    pub name: String,
    pub type_name: String,
    pub title_template: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub object: Object,
    pub snippet: String,
    pub home_space_id: Option<String>,
    pub home_space_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkItem {
    pub source_object_id: String,
    pub source_title: String,
    pub source_type_name: String,
    pub link_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DashboardRecord {
    pub id: String,
    pub name: String,
    pub scope: String,
    pub workspace_id: Option<String>,
    pub layout_profile: String,
    pub widgets: serde_json::Value,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HabitRecord {
    pub id: String,
    pub name: String,
    pub frequency: String,
    pub target_count: i64,
    pub color: Option<String>,
    pub today_count: i64,
    pub streak: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReminderRecord {
    pub id: String,
    pub title: String,
    pub object_id: Option<String>,
    pub remind_at: i64,
    pub recurrence: String,
    pub snoozed_until: Option<i64>,
    pub dismissed_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationRule {
    pub id: String,
    pub name: String,
    pub trigger_event: String,
    pub filter_type: Option<String>,
    pub action_kind: String,
    pub action_value: String,
    pub enabled: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AutomationLogItem {
    pub id: String,
    pub rule_id: String,
    pub rule_name: String,
    pub object_id: String,
    pub status: String,
    pub message: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentRecord {
    pub id: String,
    pub object_id: Option<String>,
    pub file_name: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub stored_path: String,
    pub sha256_hex: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExternalReferenceRecord {
    pub id: String,
    pub object_id: Option<String>,
    pub label: String,
    pub target_path: String,
    pub exists_on_disk: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub file_name: String,
    pub path: String,
    pub size_bytes: i64,
    pub created_at: i64,
    pub quick_check_ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TrustedDevice {
    pub id: String,
    pub device_name: String,
    pub endpoint: String,
    pub last_synced_at: Option<i64>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncLogItem {
    pub id: String,
    pub peer_id: Option<String>,
    pub direction: String,
    pub status: String,
    pub items_transferred: i64,
    pub conflicts: i64,
    pub details: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionRecord {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub permissions: Vec<String>,
    pub enabled: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IntegrityReport {
    pub quick_check: String,
    pub objects: i64,
    pub placements: i64,
    pub orphan_placements: i64,
    pub objects_without_home: i64,
    pub broken_wiki_links: i64,
    pub trashed_objects: i64,
    pub healthy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PageNode {
    pub object: Object,
    pub parent_id: Option<String>,
    pub child_count: i64,
    pub depth: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PageBlock {
    pub id: String,
    pub page_id: String,
    pub kind: String,
    pub content: String,
    pub data: serde_json::Value,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardNode {
    pub id: String,
    pub kind: String,
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub object_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardEdge {
    pub id: String,
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WhiteboardDoc {
    pub object_id: String,
    pub nodes: Vec<WhiteboardNode>,
    pub edges: Vec<WhiteboardEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub title: String,
    pub type_name: String,
    pub space_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub from: String,
    pub to: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn object_detail_serializes_nested_camel_case() {
        let detail = ObjectDetail {
            object: Object {
                id: "obj-1".into(),
                type_name: "note".into(),
                title: "Hello".into(),
                content: "Body".into(),
                created_at: 1,
                updated_at: 2,
                archived_at: None,
                deleted_at: None,
            },
            placements: vec![],
        };
        let json = serde_json::to_value(detail).unwrap();
        assert!(json.get("object").is_some(), "detail must be nested");
        assert!(json.get("placements").is_some());
        assert!(json.get("typeName").is_none(), "no flattened fields");
        assert_eq!(json["object"]["typeName"], "note");
        assert_eq!(json["object"]["updatedAt"], 2);
    }
}
