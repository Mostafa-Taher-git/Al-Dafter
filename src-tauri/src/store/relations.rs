// Phase 3 — Advanced Relations (Part 8.3): 1:1, 1:N, M:N, bidirectional links,
// relation properties, cross-workspace links, and safe broken/trashed reference handling.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::{ObjectRelationItem, RelationType};
use rusqlite::{params, Connection, OptionalExtension, Row};

fn map_type(row: &Row<'_>) -> rusqlite::Result<RelationType> {
    Ok(RelationType {
        id: row.get(0)?,
        name: row.get(1)?,
        inverse_name: row.get(2)?,
        cardinality: row.get(3)?,
        bidirectional: row.get::<_, i64>(4)? != 0,
        source_type: row.get(5)?,
        target_type: row.get(6)?,
        space_id: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
    })
}

const TYPE_COLS: &str = "id, name, inverse_name, cardinality, bidirectional, source_type, target_type, space_id, created_at, updated_at";

pub fn get_type(conn: &Connection, id: &str) -> RepoResult<RelationType> {
    conn.query_row(
        &format!("SELECT {TYPE_COLS} FROM relation_types WHERE id = ?1"),
        [id],
        map_type,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("relation type {id}")))
}

pub fn list_types(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<RelationType>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(&format!(
            "SELECT {TYPE_COLS} FROM relation_types
             WHERE space_id IS NULL OR space_id = ?1
             ORDER BY name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([sid], map_type)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(&format!(
            "SELECT {TYPE_COLS} FROM relation_types ORDER BY name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([], map_type)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn create_type(
    conn: &Connection,
    name: &str,
    inverse_name: &str,
    cardinality: &str,
    bidirectional: bool,
    source_type: Option<&str>,
    target_type: Option<&str>,
    space_id: Option<&str>,
) -> RepoResult<RelationType> {
    let name = trimmed(name, "relation name")?;
    let inverse_name = trimmed(inverse_name, "inverse relation name")?;
    let cardinality = cardinality.trim().to_ascii_lowercase();
    if !matches!(
        cardinality.as_str(),
        "one_to_one" | "one_to_many" | "many_to_many"
    ) {
        return Err(RepoError::Validation(format!(
            "invalid cardinality '{cardinality}'"
        )));
    }
    if let Some(st) = source_type {
        super::types::ensure_exists(conn, &st.trim().to_ascii_lowercase())?;
    }
    if let Some(tt) = target_type {
        super::types::ensure_exists(conn, &tt.trim().to_ascii_lowercase())?;
    }
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
    }

    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO relation_types
         (id, name, inverse_name, cardinality, bidirectional, source_type, target_type, space_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
        params![
            id,
            name,
            inverse_name,
            cardinality,
            if bidirectional { 1i64 } else { 0i64 },
            source_type.map(|s| s.trim().to_ascii_lowercase()),
            target_type.map(|s| s.trim().to_ascii_lowercase()),
            space_id,
            now
        ],
    )?;
    get_type(conn, &id)
}

pub fn link(
    conn: &Connection,
    relation_type_id: &str,
    source_object_id: &str,
    target_object_id: &str,
    data: Option<&serde_json::Value>,
) -> RepoResult<String> {
    if source_object_id == target_object_id {
        return Err(RepoError::Validation(
            "cannot relate an object to itself".into(),
        ));
    }
    let rel_type = get_type(conn, relation_type_id)?;
    let src = super::objects::get(conn, source_object_id)?;
    let tgt = super::objects::get(conn, target_object_id)?;

    if let Some(expected) = rel_type.source_type.as_deref() {
        if src.type_name != expected {
            return Err(RepoError::Validation(format!(
                "source object must be of type '{expected}'"
            )));
        }
    }
    if let Some(expected) = rel_type.target_type.as_deref() {
        if tgt.type_name != expected {
            return Err(RepoError::Validation(format!(
                "target object must be of type '{expected}'"
            )));
        }
    }

    // Enforce cardinality only across active (non-trashed) targets/sources.
    match rel_type.cardinality.as_str() {
        "one_to_one" => {
            let src_used: i64 = conn.query_row(
                "SELECT COUNT(*) FROM object_relations r
                 JOIN objects t ON t.id = r.target_object_id AND t.deleted_at IS NULL
                 WHERE r.relation_type_id = ?1 AND r.source_object_id = ?2",
                params![relation_type_id, source_object_id],
                |r| r.get(0),
            )?;
            let tgt_used: i64 = conn.query_row(
                "SELECT COUNT(*) FROM object_relations r
                 JOIN objects s ON s.id = r.source_object_id AND s.deleted_at IS NULL
                 WHERE r.relation_type_id = ?1 AND r.target_object_id = ?2",
                params![relation_type_id, target_object_id],
                |r| r.get(0),
            )?;
            if src_used > 0 || tgt_used > 0 {
                return Err(RepoError::Conflict(
                    "one-to-one relation limit reached".into(),
                ));
            }
        }
        "one_to_many" => {
            let tgt_used: i64 = conn.query_row(
                "SELECT COUNT(*) FROM object_relations r
                 JOIN objects s ON s.id = r.source_object_id AND s.deleted_at IS NULL
                 WHERE r.relation_type_id = ?1 AND r.target_object_id = ?2",
                params![relation_type_id, target_object_id],
                |r| r.get(0),
            )?;
            if tgt_used > 0 {
                return Err(RepoError::Conflict(
                    "target already belongs to another object in this one-to-many relation".into(),
                ));
            }
        }
        _ => {}
    }

    let dup: i64 = conn.query_row(
        "SELECT COUNT(*) FROM object_relations
         WHERE relation_type_id = ?1 AND source_object_id = ?2 AND target_object_id = ?3",
        params![relation_type_id, source_object_id, target_object_id],
        |r| r.get(0),
    )?;
    if dup > 0 {
        return Err(RepoError::Conflict("relation already exists".into()));
    }

    let id = new_id();
    let now = now_ms();
    let pos: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM object_relations
         WHERE relation_type_id = ?1 AND source_object_id = ?2",
        params![relation_type_id, source_object_id],
        |r| r.get(0),
    )?;
    let data_str = data
        .map(serde_json::to_string)
        .transpose()
        .map_err(|e| RepoError::Validation(e.to_string()))?
        .unwrap_or_else(|| "{}".to_string());

    conn.execute(
        "INSERT INTO object_relations
         (id, relation_type_id, source_object_id, target_object_id, position, data_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            id,
            relation_type_id,
            source_object_id,
            target_object_id,
            pos,
            data_str,
            now
        ],
    )?;
    Ok(id)
}

pub fn unlink(conn: &Connection, relation_id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM object_relations WHERE id = ?1", [relation_id])?;
    if changed == 0 {
        return Err(RepoError::NotFound(format!("relation {relation_id}")));
    }
    Ok(())
}

/// List all active (non-trashed) outgoing and bidirectional incoming relations for an object.
/// Broken/trashed targets are omitted safely without mutating unrelated objects.
pub fn list_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<ObjectRelationItem>> {
    super::objects::get(conn, object_id)?;
    let mut out = Vec::new();

    // Outgoing
    {
        let mut stmt = conn.prepare(
            "SELECT r.id, r.relation_type_id, rt.name, r.target_object_id, o.title, o.type_name,
                    r.position, r.data_json, r.created_at
             FROM object_relations r
             JOIN relation_types rt ON rt.id = r.relation_type_id
             JOIN objects o ON o.id = r.target_object_id AND o.deleted_at IS NULL
             WHERE r.source_object_id = ?1
             ORDER BY r.position ASC, r.created_at ASC",
        )?;
        let rows = stmt.query_map([object_id], |row| {
            let raw: String = row.get(7)?;
            Ok(ObjectRelationItem {
                id: row.get(0)?,
                relation_type_id: row.get(1)?,
                relation_label: row.get(2)?,
                direction: "outgoing".into(),
                related_object_id: row.get(3)?,
                related_title: row.get(4)?,
                related_type_name: row.get(5)?,
                position: row.get(6)?,
                data: serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})),
                created_at: row.get(8)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    }

    // Incoming (bidirectional / backlinks)
    {
        let mut stmt = conn.prepare(
            "SELECT r.id, r.relation_type_id, rt.inverse_name, r.source_object_id, o.title, o.type_name,
                    r.position, r.data_json, r.created_at
             FROM object_relations r
             JOIN relation_types rt ON rt.id = r.relation_type_id AND rt.bidirectional = 1
             JOIN objects o ON o.id = r.source_object_id AND o.deleted_at IS NULL
             WHERE r.target_object_id = ?1
             ORDER BY r.position ASC, r.created_at ASC",
        )?;
        let rows = stmt.query_map([object_id], |row| {
            let raw: String = row.get(7)?;
            Ok(ObjectRelationItem {
                id: row.get(0)?,
                relation_type_id: row.get(1)?,
                relation_label: row.get(2)?,
                direction: "incoming".into(),
                related_object_id: row.get(3)?,
                related_title: row.get(4)?,
                related_type_name: row.get(5)?,
                position: row.get(6)?,
                data: serde_json::from_str(&raw).unwrap_or_else(|_| serde_json::json!({})),
                created_at: row.get(8)?,
            })
        })?;
        for r in rows {
            out.push(r?);
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CreateObjectInput;
    use crate::store::test_support::temp_db;

    #[test]
    fn enforces_cardinality_bidirectional_and_safe_trash() {
        let (_dir, db) = temp_db("relations");
        let ws1 = super::super::workspaces::create(db.conn(), "WS1", "").unwrap();
        let ws2 = super::super::workspaces::create(db.conn(), "WS2", "").unwrap();
        let s1 = super::super::spaces::create(db.conn(), &ws1.id, "Projects", "").unwrap();
        let s2 = super::super::spaces::create(db.conn(), &ws2.id, "Tasks", "").unwrap();

        let proj = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "project".into(),
                title: "AL-Dafter".into(),
                content: "".into(),
                space_id: s1.id,
                folder_id: None,
            },
        )
        .unwrap();
        let t1 = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "task".into(),
                title: "T1".into(),
                content: "".into(),
                space_id: s2.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();
        let p2 = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "project".into(),
                title: "Other".into(),
                content: "".into(),
                space_id: s2.id,
                folder_id: None,
            },
        )
        .unwrap();

        let rt = create_type(
            db.conn(),
            "Tasks",
            "Project",
            "one_to_many",
            true,
            Some("project"),
            Some("task"),
            None,
        )
        .unwrap();

        // Cross-workspace link succeeds.
        link(
            db.conn(),
            &rt.id,
            &proj.object.id,
            &t1.object.id,
            Some(&serde_json::json!({"role": "core"})),
        )
        .unwrap();

        // Second project cannot claim the same task in one_to_many.
        assert!(matches!(
            link(db.conn(), &rt.id, &p2.object.id, &t1.object.id, None),
            Err(RepoError::Conflict(_))
        ));

        // Bidirectional listing works on both sides.
        let proj_rels = list_for_object(db.conn(), &proj.object.id).unwrap();
        assert_eq!(proj_rels.len(), 1);
        assert_eq!(proj_rels[0].direction, "outgoing");
        let task_rels = list_for_object(db.conn(), &t1.object.id).unwrap();
        assert_eq!(task_rels.len(), 1);
        assert_eq!(task_rels[0].direction, "incoming");
        assert_eq!(task_rels[0].relation_label, "Project");

        // Trashing task hides broken link without touching project.
        super::super::objects::trash(db.conn(), &t1.object.id).unwrap();
        assert!(list_for_object(db.conn(), &proj.object.id).unwrap().is_empty());
        assert!(super::super::objects::get(db.conn(), &proj.object.id).is_ok());

        // Restoring task restores relation cleanly.
        super::super::objects::restore(db.conn(), &t1.object.id).unwrap();
        assert_eq!(list_for_object(db.conn(), &proj.object.id).unwrap().len(), 1);
    }
}
