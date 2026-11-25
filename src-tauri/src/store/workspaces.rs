// Phase 2 — Workspaces (WS-001, Part 5.2).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::Workspace;
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str =
    "id, name, description, color, position, created_at, updated_at, deleted_at";

fn map(row: &Row<'_>) -> rusqlite::Result<Workspace> {
    Ok(Workspace {
        id: row.get(0)?,
        name: row.get(1)?,
        description: row.get(2)?,
        color: row.get(3)?,
        position: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

pub fn list(conn: &Connection) -> RepoResult<Vec<Workspace>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM workspaces WHERE deleted_at IS NULL \
         ORDER BY position ASC, name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<Workspace> {
    conn.query_row(
        &format!("SELECT {COLS} FROM workspaces WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("workspace {id}")))
}

pub fn create(conn: &Connection, name: &str, description: &str) -> RepoResult<Workspace> {
    let name = trimmed(name, "workspace name")?;
    let id = new_id();
    let now = now_ms();
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM workspaces",
        [],
        |r| r.get(0),
    )?;
    conn.execute(
        "INSERT INTO workspaces (id, name, description, position, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, name, description, position, now],
    )?;
    get(conn, &id)
}

pub fn update(
    conn: &Connection,
    id: &str,
    name: Option<&str>,
    description: Option<&str>,
) -> RepoResult<Workspace> {
    let _ = get(conn, id)?;
    let now = now_ms();
    if let Some(name) = name {
        let name = trimmed(name, "workspace name")?;
        conn.execute(
            "UPDATE workspaces SET name = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, name, now],
        )?;
    }
    if let Some(description) = description {
        conn.execute(
            "UPDATE workspaces SET description = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, description, now],
        )?;
    }
    get(conn, id)
}

/// Soft delete (Trash foundation, Part 6.4). Objects are never destroyed here.
pub fn soft_delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let _ = get(conn, id)?;
    let now = now_ms();
    conn.execute(
        "UPDATE workspaces SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn creates_lists_updates_and_soft_deletes() {
        let (_dir, db) = temp_db("ws-crud");
        let ws = create(db.conn(), "  Work  ", "Projects").unwrap();
        assert_eq!(ws.name, "Work");
        assert_eq!(list(db.conn()).unwrap().len(), 1);

        let renamed = update(db.conn(), &ws.id, Some("Work & Life"), Some("All projects")).unwrap();
        assert_eq!(renamed.name, "Work & Life");
        assert_eq!(renamed.description, "All projects");

        soft_delete(db.conn(), &ws.id).unwrap();
        assert!(list(db.conn()).unwrap().is_empty());
        assert!(get(db.conn(), &ws.id).is_err());
    }

    #[test]
    fn rejects_empty_or_blank_names() {
        let (_dir, db) = temp_db("ws-validation");
        assert!(matches!(
            create(db.conn(), "   ", ""),
            Err(RepoError::Validation(_))
        ));
    }
}
