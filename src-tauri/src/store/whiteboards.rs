// Embedded whiteboards: real objects with structured nodes/edges in their own table.
// A page block references the whiteboard object; it never copies its canvas data.

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::{CreateObjectInput, WhiteboardDoc, WhiteboardEdge, WhiteboardNode};
use rusqlite::{params, Connection, OptionalExtension};

pub fn create(conn: &Connection, space_id: &str, name: &str) -> RepoResult<WhiteboardDoc> {
    let detail = super::objects::create(conn, &CreateObjectInput {
        type_name: "whiteboard".into(), title: name.into(), content: String::new(),
        space_id: space_id.into(), folder_id: None,
    })?;
    ensure(conn, &detail.object.id)
}

pub fn ensure(conn: &Connection, object_id: &str) -> RepoResult<WhiteboardDoc> {
    let object = super::objects::get(conn, object_id)?;
    if object.type_name != "whiteboard" {
        return Err(RepoError::Validation("object must be a whiteboard".into()));
    }
    let existing: Option<String> = conn.query_row(
        "SELECT data_json FROM whiteboards WHERE object_id = ?1", [object_id], |r| r.get(0),
    ).optional()?;
    if existing.is_none() {
        conn.execute(
            "INSERT INTO whiteboards (id, object_id, data_json, created_at, updated_at) VALUES (?1, ?2, '{\"nodes\":[],\"edges\":[]}', ?3, ?3)",
            params![new_id(), object_id, now_ms()],
        )?;
    }
    get(conn, object_id)
}

pub fn get(conn: &Connection, object_id: &str) -> RepoResult<WhiteboardDoc> {
    let raw: String = conn.query_row("SELECT data_json FROM whiteboards WHERE object_id = ?1", [object_id], |r| r.get(0))
        .optional()?.ok_or_else(|| RepoError::NotFound(format!("whiteboard {object_id}")))?;
    let value: serde_json::Value = serde_json::from_str(&raw).map_err(|e| RepoError::Validation(e.to_string()))?;
    let nodes = value.get("nodes").cloned().unwrap_or(serde_json::json!([]));
    let edges = value.get("edges").cloned().unwrap_or(serde_json::json!([]));
    Ok(WhiteboardDoc {
        object_id: object_id.to_string(),
        nodes: serde_json::from_value(nodes).unwrap_or_default(),
        edges: serde_json::from_value(edges).unwrap_or_default(),
    })
}

pub fn save(conn: &Connection, object_id: &str, nodes: &[WhiteboardNode], edges: &[WhiteboardEdge]) -> RepoResult<WhiteboardDoc> {
    let _ = ensure(conn, object_id)?;
    let doc = serde_json::json!({ "nodes": nodes, "edges": edges });
    conn.execute("UPDATE whiteboards SET data_json = ?2, updated_at = ?3 WHERE object_id = ?1",
        params![object_id, doc.to_string(), now_ms()])?;
    get(conn, object_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn whiteboard_nodes_edges_are_persisted_by_reference() {
        let (_dir, db) = temp_db("whiteboards");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let wb = create(db.conn(), &space.id, "Architecture").unwrap();
        let node = WhiteboardNode {
            id: "n1".into(), kind: "sticky".into(), text: "Idea".into(),
            x: 10.0, y: 20.0, object_id: None,
        };
        save(db.conn(), &wb.object_id, &[node], &[]).unwrap();
        let loaded = get(db.conn(), &wb.object_id).unwrap();
        assert_eq!(loaded.nodes.len(), 1);
        assert_eq!(loaded.nodes[0].text, "Idea");
        assert_eq!(super::super::objects::get(db.conn(), &wb.object_id).unwrap().type_name, "whiteboard");
    }
}
