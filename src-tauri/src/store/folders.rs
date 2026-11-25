// Phase 2 — Nested folders (Part 5.3, 6.4). Same-space parenting only.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::Folder;
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str =
    "id, space_id, parent_id, name, position, created_at, updated_at, deleted_at";

fn map(row: &Row<'_>) -> rusqlite::Result<Folder> {
    Ok(Folder {
        id: row.get(0)?,
        space_id: row.get(1)?,
        parent_id: row.get(2)?,
        name: row.get(3)?,
        position: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

pub fn list(conn: &Connection, space_id: &str) -> RepoResult<Vec<Folder>> {
    super::spaces::get(conn, space_id)?;
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM folders WHERE space_id = ?1 AND deleted_at IS NULL \
         ORDER BY parent_id IS NOT NULL ASC, position ASC, name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([space_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<Folder> {
    conn.query_row(
        &format!("SELECT {COLS} FROM folders WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("folder {id}")))
}

fn next_position(
    conn: &Connection,
    space_id: &str,
    parent_id: Option<&str>,
) -> RepoResult<i64> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM folders \
         WHERE space_id = ?1 AND deleted_at IS NULL \
           AND ((?2 IS NULL AND parent_id IS NULL) OR parent_id = ?2)",
        params![space_id, parent_id],
        |r| r.get(0),
    )?)
}

pub fn create(
    conn: &Connection,
    space_id: &str,
    parent_id: Option<&str>,
    name: &str,
) -> RepoResult<Folder> {
    super::spaces::get(conn, space_id)?;
    let name = trimmed(name, "folder name")?;
    if let Some(parent_id) = parent_id {
        let parent = get(conn, parent_id)?;
        if parent.space_id != space_id {
            return Err(RepoError::Validation(
                "parent folder belongs to another space".into(),
            ));
        }
    }
    let id = new_id();
    let now = now_ms();
    let position = next_position(conn, space_id, parent_id)?;
    conn.execute(
        "INSERT INTO folders (id, space_id, parent_id, name, position, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
        params![id, space_id, parent_id, name, position, now],
    )?;
    get(conn, &id)
}

pub fn update(conn: &Connection, id: &str, name: &str) -> RepoResult<Folder> {
    let _ = get(conn, id)?;
    let name = trimmed(name, "folder name")?;
    conn.execute(
        "UPDATE folders SET name = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, name, now_ms()],
    )?;
    get(conn, id)
}

/// Re-parent a folder with cycle protection (nested hierarchy, Part 5.3).
pub fn move_folder(
    conn: &Connection,
    id: &str,
    parent_id: Option<&str>,
) -> RepoResult<Folder> {
    let folder = get(conn, id)?;
    if parent_id == Some(id) {
        return Err(RepoError::Conflict(
            "a folder cannot be its own parent".into(),
        ));
    }
    if let Some(parent_id) = parent_id {
        let parent = get(conn, parent_id)?;
        if parent.space_id != folder.space_id {
            return Err(RepoError::Validation(
                "parent folder belongs to another space".into(),
            ));
        }
        let descendants: i64 = conn.query_row(
            "WITH RECURSIVE subtree(id) AS ( \
                 SELECT id FROM folders WHERE id = ?1 \
                 UNION ALL \
                 SELECT f.id FROM folders f JOIN subtree s ON f.parent_id = s.id \
                 WHERE f.space_id = ?2 AND f.deleted_at IS NULL \
             ) SELECT COUNT(*) FROM subtree WHERE id = ?3",
            params![id, folder.space_id, parent_id],
            |r| r.get(0),
        )?;
        if descendants > 0 {
            return Err(RepoError::Conflict(
                "cannot move a folder into its own subtree".into(),
            ));
        }
    }
    let position = next_position(conn, &folder.space_id, parent_id)?;
    conn.execute(
        "UPDATE folders SET parent_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, parent_id, position, now_ms()],
    )?;
    get(conn, id)
}

/// Soft-delete only empty folders (no child folders, no objects placed here).
pub fn soft_delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let folder = get(conn, id)?;
    let children: i64 = conn.query_row(
        "SELECT COUNT(*) FROM folders WHERE parent_id = ?1 AND deleted_at IS NULL",
        [&folder.id],
        |r| r.get(0),
    )?;
    let placements: i64 = conn.query_row(
        "SELECT COUNT(*) FROM placements WHERE folder_id = ?1",
        [&folder.id],
        |r| r.get(0),
    )?;
    if children > 0 || placements > 0 {
        return Err(RepoError::Conflict(
            "folder is not empty; move its contents first".into(),
        ));
    }
    conn.execute(
        "UPDATE folders SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    fn space(db: &crate::db::Db) -> crate::model::Space {
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        super::super::spaces::create(db.conn(), &ws.id, "Space", "").unwrap()
    }

    #[test]
    fn supports_nesting_and_blocks_cycles() {
        let (_dir, db) = temp_db("folder-tree");
        let space = space(&db);
        let root = create(db.conn(), &space.id, None, "Root").unwrap();
        let child = create(db.conn(), &space.id, Some(&root.id), "Child").unwrap();
        assert_eq!(list(db.conn(), &space.id).unwrap().len(), 2);

        // Root cannot move under its own child.
        assert!(matches!(
            move_folder(db.conn(), &root.id, Some(&child.id)),
            Err(RepoError::Conflict(_))
        ));

        let moved = move_folder(db.conn(), &child.id, None).unwrap();
        assert_eq!(moved.parent_id, None);
    }

    #[test]
    fn protects_non_empty_folders_from_delete() {
        let (_dir, db) = temp_db("folder-delete");
        let space = space(&db);
        let root = create(db.conn(), &space.id, None, "Root").unwrap();
        create(db.conn(), &space.id, Some(&root.id), "Child").unwrap();
        assert!(matches!(
            soft_delete(db.conn(), &root.id),
            Err(RepoError::Conflict(_))
        ));
    }
}
