// Phase 4/8 — Object Revision History (Parts 13, 23).

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::{ObjectDetail, ObjectRevision};
use rusqlite::{params, Connection, OptionalExtension, Row};

fn map(row: &Row<'_>) -> rusqlite::Result<ObjectRevision> {
    Ok(ObjectRevision {
        id: row.get(0)?,
        object_id: row.get(1)?,
        title: row.get(2)?,
        content: row.get(3)?,
        reason: row.get(4)?,
        created_at: row.get(5)?,
    })
}

pub fn record(
    conn: &Connection,
    object_id: &str,
    title: &str,
    content: &str,
    reason: &str,
) -> RepoResult<ObjectRevision> {
    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO object_revisions (id, object_id, title, content, reason, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, object_id, title, content, reason, now],
    )?;
    conn.query_row(
        "SELECT id, object_id, title, content, reason, created_at FROM object_revisions WHERE id = ?1",
        [&id],
        map,
    )
    .map_err(RepoError::from)
}

pub fn list_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<ObjectRevision>> {
    super::objects::get(conn, object_id)?;
    let mut stmt = conn.prepare(
        "SELECT id, object_id, title, content, reason, created_at
         FROM object_revisions
         WHERE object_id = ?1
         ORDER BY created_at DESC
         LIMIT 50",
    )?;
    let rows = stmt.query_map([object_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn restore(conn: &Connection, revision_id: &str) -> RepoResult<ObjectDetail> {
    let rev = conn
        .query_row(
            "SELECT id, object_id, title, content, reason, created_at
             FROM object_revisions WHERE id = ?1",
            [revision_id],
            map,
        )
        .optional()?
        .ok_or_else(|| RepoError::NotFound(format!("revision {revision_id}")))?;
    super::objects::update(conn, &rev.object_id, Some(&rev.title), Some(&rev.content))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CreateObjectInput;
    use crate::store::test_support::temp_db;

    #[test]
    fn records_and_restores_revisions() {
        let (_dir, db) = temp_db("revisions");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let obj = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "note".into(),
                title: "V1".into(),
                content: "Initial text".into(),
                space_id: space.id,
                folder_id: None,
            },
        )
        .unwrap();

        super::super::objects::update(db.conn(), &obj.object.id, Some("V2"), Some("Changed"))
            .unwrap();
        let revs = list_for_object(db.conn(), &obj.object.id).unwrap();
        assert!(!revs.is_empty());

        let v1 = revs.iter().find(|r| r.title == "V1").unwrap();
        let restored = restore(db.conn(), &v1.id).unwrap();
        assert_eq!(restored.object.title, "V1");
        assert_eq!(restored.object.content, "Initial text");
    }
}
