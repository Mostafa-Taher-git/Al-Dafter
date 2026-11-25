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
