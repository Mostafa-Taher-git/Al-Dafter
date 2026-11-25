// Phase 2 — Spaces (WS-002, Part 5.3).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::Space;
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "id, workspace_id, name, description, position, created_at, updated_at, deleted_at";

fn map(row: &Row<'_>) -> rusqlite::Result<Space> {
    Ok(Space {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        name: row.get(2)?,
        description: row.get(3)?,
        position: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

pub fn list(conn: &Connection, workspace_id: &str) -> RepoResult<Vec<Space>> {
    super::workspaces::get(conn, workspace_id)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM spaces WHERE workspace_id = ?1 AND deleted_at IS NULL \
         ORDER BY position ASC, name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([workspace_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<Space> {
    conn.query_row(
        &format!("SELECT {COLS} FROM spaces WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("space {id}")))
}

pub fn create(
    conn: &Connection,
    workspace_id: &str,
    name: &str,
    description: &str,
) -> RepoResult<Space> {
    super::workspaces::get(conn, workspace_id)?;
    let name = trimmed(name, "space name")?;
    let id = new_id();
    let now = now_ms();
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM spaces WHERE workspace_id = ?1",
        [workspace_id],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT INTO spaces (id, workspace_id, name, description, position, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, workspace_id, name, description, position, now],
    )?;
    get(conn, &id)
}

pub fn update(
    conn: &Connection,
    id: &str,
    name: Option<&str>,
    description: Option<&str>,
) -> RepoResult<Space> {
    let _ = get(conn, id)?;
    let now = now_ms();
    if let Some(name) = name {
        let name = trimmed(name, "space name")?;
        conn.execute(
            "UPDATE spaces SET name = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, name, now],
        )?;
    }
    if let Some(description) = description {
        conn.execute(
            "UPDATE spaces SET description = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, description, now],
        )?;
    }
    get(conn, id)
}

/// Soft-delete an empty space. Non-empty spaces are protected to avoid
/// orphaning objects/placements (move or trash contents first).
pub fn soft_delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let space = get(conn, id)?;
    let folders: i64 = conn.query_row(
        "SELECT COUNT(*) FROM folders WHERE space_id = ?1 AND deleted_at IS NULL",
        [&space.id],
        |r| r.get(0),
    )?;
    let placements: i64 = conn.query_row(
        "SELECT COUNT(*) FROM placements WHERE space_id = ?1",
        [&space.id],
        |r| r.get(0),
    )?;
    if folders > 0 || placements > 0 {
        return Err(RepoError::Conflict(
            "space is not empty; remove its folders and objects first".into(),
        ));
    }
    let now = now_ms();
    conn.execute(
        "UPDATE spaces SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn creates_and_lists_spaces_per_workspace() {
        let (_dir, db) = temp_db("space-crud");
        let a = super::super::workspaces::create(db.conn(), "A", "").unwrap();
        let b = super::super::workspaces::create(db.conn(), "B", "").unwrap();
        let inbox = create(db.conn(), &a.id, "Inbox", "").unwrap();
        create(db.conn(), &b.id, "Other", "").unwrap();
        let listed = list(db.conn(), &a.id).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, inbox.id);
    }

    #[test]
    fn protects_non_empty_spaces_from_delete() {
        let (_dir, db) = temp_db("space-delete");
        let ws = super::super::workspaces::create(db.conn(), "A", "").unwrap();
        let space = create(db.conn(), &ws.id, "Inbox", "").unwrap();
        super::super::folders::create(db.conn(), &space.id, None, "Folder").unwrap();
        assert!(matches!(
            soft_delete(db.conn(), &space.id),
            Err(RepoError::Conflict(_))
        ));
    }
}
