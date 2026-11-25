// Phase 2 — Universal objects (OBJ-001) with home and linked placements (Part 6).

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::{CreateObjectInput, Object, ObjectDetail, ObjectListItem};
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "id, type_name, title, content, created_at, updated_at, archived_at, deleted_at";

fn map(row: &Row<'_>) -> rusqlite::Result<Object> {
    Ok(Object {
        id: row.get(0)?,
        type_name: row.get(1)?,
        title: row.get(2)?,
        content: row.get(3)?,
        created_at: row.get(4)?,
        updated_at: row.get(5)?,
        archived_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<Object> {
    conn.query_row(
        &format!("SELECT {COLS} FROM objects WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("object {id}")))
}

pub fn detail(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    let object = get(conn, id)?;
    let placements = super::placements::list_for_object(conn, id)?;
    Ok(ObjectDetail { object, placements })
}

/// One row per object in a space; the home placement (or first visible linked
/// one) supplies the display alias/folder.
pub fn list_in_space(
    conn: &Connection,
    space_id: &str,
    include_archived: bool,
) -> RepoResult<Vec<ObjectListItem>> {
    super::spaces::get(conn, space_id)?;
    let archived_filter = if include_archived {
        ""
    } else {
        "AND o.archived_at IS NULL"
    };
    let sql = format!(
        "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at, \
                o.archived_at, o.deleted_at, p.id, p.kind, p.folder_id, p.alias \
         FROM objects o \
         JOIN placements p ON p.object_id = o.id AND p.id = ( \
             SELECT p2.id FROM placements p2 \
             WHERE p2.object_id = o.id AND p2.space_id = ?1 AND p2.visible = 1 \
             ORDER BY CASE p2.kind WHEN 'home' THEN 0 ELSE 1 END, p2.position, p2.created_at \
             LIMIT 1 \
         ) \
         WHERE o.deleted_at IS NULL {archived_filter} \
         ORDER BY (p.folder_id IS NOT NULL) ASC, p.position ASC, o.title COLLATE NOCASE ASC"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([space_id], |row| {
        Ok(ObjectListItem {
            object: map(row)?,
            placement_id: row.get(8)?,
            placement_kind: row.get(9)?,
            folder_id: row.get(10)?,
            alias: row.get(11)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

/// List trashed objects (`deleted_at IS NOT NULL`), optionally scoped to a space.
pub fn list_trashed(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<ObjectListItem>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(
            "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at, \
                    o.archived_at, o.deleted_at, p.id, p.kind, p.folder_id, p.alias \
             FROM objects o \
             JOIN placements p ON p.object_id = o.id AND p.id = ( \
                 SELECT p2.id FROM placements p2 \
                 WHERE p2.object_id = o.id AND p2.space_id = ?1 \
                 ORDER BY CASE p2.kind WHEN 'home' THEN 0 ELSE 1 END, p2.position, p2.created_at \
                 LIMIT 1 \
             ) \
             WHERE o.deleted_at IS NOT NULL \
             ORDER BY o.deleted_at DESC, o.title COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([sid], |row| {
            Ok(ObjectListItem {
                object: map(row)?,
                placement_id: row.get(8)?,
                placement_kind: row.get(9)?,
                folder_id: row.get(10)?,
                alias: row.get(11)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(
            "SELECT o.id, o.type_name, o.title, o.content, o.created_at, o.updated_at, \
                    o.archived_at, o.deleted_at, p.id, p.kind, p.folder_id, p.alias \
             FROM objects o \
             JOIN placements p ON p.object_id = o.id AND p.kind = 'home' \
             WHERE o.deleted_at IS NOT NULL \
             ORDER BY o.deleted_at DESC, o.title COLLATE NOCASE ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(ObjectListItem {
                object: map(row)?,
                placement_id: row.get(8)?,
                placement_kind: row.get(9)?,
                folder_id: row.get(10)?,
                alias: row.get(11)?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn create(conn: &Connection, input: &CreateObjectInput) -> RepoResult<ObjectDetail> {
    let type_name = input.type_name.trim().to_ascii_lowercase();
    super::types::ensure_exists(conn, &type_name)?;
    super::spaces::get(conn, &input.space_id)?;
    if let Some(folder_id) = input.folder_id.as_deref() {
        let folder = super::folders::get(conn, folder_id)?;
        if folder.space_id != input.space_id {
            return Err(RepoError::Validation(
                "folder belongs to another space".into(),
            ));
        }
    }

    let id = new_id();
    let now = now_ms();
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO objects (id, type_name, title, content, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, type_name, input.title.trim(), input.content, now],
    )?;
    let position: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM placements WHERE space_id = ?1",
        [&input.space_id],
        |r| r.get(0),
    )?;
    tx.execute(
        "INSERT INTO placements \
         (id, object_id, space_id, folder_id, kind, position, visible, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, 'home', ?5, 1, ?6, ?6)",
        params![new_id(), id, input.space_id, input.folder_id, position, now],
    )?;
    tx.commit()?;
    super::search::sync_object_fts(conn, &id)?;
    let _ = super::automation::run_for_event(conn, "object_created", &id, &type_name);
    detail(conn, &id)
}

pub fn update(
    conn: &Connection,
    id: &str,
    title: Option<&str>,
    content: Option<&str>,
) -> RepoResult<ObjectDetail> {
    let before = get(conn, id)?;
    let new_title = title.map(str::trim).unwrap_or(&before.title).to_string();
    let new_content = content.unwrap_or(&before.content).to_string();
    // Keep an undoable revision of the previous state (Phase 4/8).
    if new_title != before.title || new_content != before.content {
        super::revisions::record(conn, id, &before.title, &before.content, "before edit")?;
    }
    let now = now_ms();
    conn.execute(
        "UPDATE objects SET title = ?2, content = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, new_title, new_content, now],
    )?;
    super::search::sync_object_fts(conn, id)?;
    let _ = super::automation::run_for_event(conn, "object_updated", id, &before.type_name);
    detail(conn, id)
}

/// Soft delete: object moves to Trash, placements are preserved (Part 6.4).
pub fn trash(conn: &Connection, id: &str) -> RepoResult<()> {
    let _ = get(conn, id)?;
    let now = now_ms();
    conn.execute(
        "UPDATE objects SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    super::search::sync_object_fts(conn, id)?;
    Ok(())
}

pub fn restore(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    let now = now_ms();
    let changed = conn.execute(
        "UPDATE objects SET deleted_at = NULL, updated_at = ?2 WHERE id = ?1 AND deleted_at IS NOT NULL",
        params![id, now],
    )?;
    if changed == 0 {
        return Err(RepoError::NotFound(format!("trashed object {id}")));
    }
    super::search::sync_object_fts(conn, id)?;
    detail(conn, id)
}

pub fn archive(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    let _ = get(conn, id)?;
    let now = now_ms();
    conn.execute(
        "UPDATE objects SET archived_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    detail(conn, id)
}

pub fn unarchive(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    let _ = get(conn, id)?;
    conn.execute(
        "UPDATE objects SET archived_at = NULL, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms()],
    )?;
    detail(conn, id)
}

/// Duplicate creates an independent object with its own identity (Part 6.4).
pub fn duplicate(conn: &Connection, id: &str) -> RepoResult<ObjectDetail> {
    let source = get(conn, id)?;
    let home = super::placements::home_for_object(conn, id)?;
    let copy_id = super::new_id();
    let now = now_ms();
    let title = if source.title.is_empty() {
        "Untitled (copy)".to_string()
    } else {
        format!("{} (copy)", source.title)
    };

    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT INTO objects (id, type_name, title, content, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![copy_id, source.type_name, title, source.content, now],
    )?;
    let position: i64 = tx.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM placements WHERE space_id = ?1",
        [&home.space_id],
        |r| r.get(0),
    )?;
    tx.execute(
        "INSERT INTO placements \
         (id, object_id, space_id, folder_id, kind, position, visible, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, 'home', ?5, 1, ?6, ?6)",
        params![super::new_id(), copy_id, home.space_id, home.folder_id, position, now],
    )?;
    tx.commit()?;
    super::search::sync_object_fts(conn, &copy_id)?;
    detail(conn, &copy_id)
}

/// Change an object's type without changing its identity or placements.
pub fn set_type(conn: &Connection, id: &str, type_name: &str) -> RepoResult<ObjectDetail> {
    let _ = get(conn, id)?;
    let type_name = type_name.trim().to_ascii_lowercase();
    super::types::ensure_exists(conn, &type_name)?;
    conn.execute(
        "UPDATE objects SET type_name = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, type_name, now_ms()],
    )?;
    detail(conn, id)
}

/// Move the home placement (never duplicates the object).
pub fn move_home(
    conn: &Connection,
    id: &str,
    space_id: &str,
    folder_id: Option<&str>,
) -> RepoResult<ObjectDetail> {
    let _ = get(conn, id)?;
    super::spaces::get(conn, space_id)?;
    if let Some(folder_id) = folder_id {
        let folder = super::folders::get(conn, folder_id)?;
        if folder.space_id != space_id {
            return Err(RepoError::Validation(
                "folder belongs to another space".into(),
            ));
        }
    }
    let home = super::placements::home_for_object(conn, id)?;
    let now = now_ms();
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM placements WHERE space_id = ?1",
        [space_id],
        |r| r.get(0),
    )?;
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "UPDATE placements SET space_id = ?2, folder_id = ?3, position = ?4, updated_at = ?5 \
         WHERE id = ?1",
        params![home.id, space_id, folder_id, position, now],
    )?;
    tx.execute(
        "UPDATE objects SET updated_at = ?2 WHERE id = ?1",
        params![id, now],
    )?;
    tx.commit()?;
    detail(conn, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    struct Fixture {
        db: crate::db::Db,
        space: crate::model::Space,
    }

    fn fixture(tag: &str) -> Fixture {
        let (_dir, db) = temp_db(tag);
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        Fixture { db, space }
    }

    fn input(space_id: &str, title: &str) -> CreateObjectInput {
        CreateObjectInput {
            type_name: "note".into(),
            title: title.into(),
            content: "Hello world".into(),
            space_id: space_id.into(),
            folder_id: None,
        }
    }

    #[test]
    fn creates_object_with_home_placement() {
        let f = fixture("obj-create");
        let detail = create(f.db.conn(), &input(&f.space.id, "  First note  ")).unwrap();
        assert_eq!(detail.object.title, "First note");
        assert_eq!(detail.placements.len(), 1);
        assert_eq!(detail.placements[0].kind, "home");
        assert_eq!(detail.placements[0].space_id, f.space.id);
        assert_eq!(list_in_space(f.db.conn(), &f.space.id, false).unwrap().len(), 1);
    }

    #[test]
    fn rejects_unknown_types_and_foreign_folders() {
        let f = fixture("obj-validation");
        let mut bad_type = input(&f.space.id, "x");
        bad_type.type_name = "unknown_type".into();
        assert!(matches!(
            create(f.db.conn(), &bad_type),
            Err(RepoError::NotFound(_))
        ));

        let ws2 = super::super::workspaces::create(f.db.conn(), "WS2", "").unwrap();
        let other = super::super::spaces::create(f.db.conn(), &ws2.id, "Other", "").unwrap();
        let other_folder = super::super::folders::create(f.db.conn(), &other.id, None, "Root").unwrap();
        let mut bad_folder = input(&f.space.id, "x");
        bad_folder.folder_id = Some(other_folder.id);
        assert!(matches!(
            create(f.db.conn(), &bad_folder),
            Err(RepoError::Validation(_))
        ));
    }

    #[test]
    fn updates_trashes_restores_and_archives() {
        let f = fixture("obj-lifecycle");
        let created = create(f.db.conn(), &input(&f.space.id, "Note")).unwrap();
        let id = created.object.id;

        let updated = update(f.db.conn(), &id, Some("Renamed"), Some("New body")).unwrap();
        assert_eq!(updated.object.title, "Renamed");
        assert_eq!(updated.object.content, "New body");

        trash(f.db.conn(), &id).unwrap();
        assert!(get(f.db.conn(), &id).is_err());
        assert!(list_in_space(f.db.conn(), &f.space.id, false).unwrap().is_empty());
        assert_eq!(list_trashed(f.db.conn(), Some(&f.space.id)).unwrap().len(), 1);
        assert_eq!(list_trashed(f.db.conn(), None).unwrap().len(), 1);

        restore(f.db.conn(), &id).unwrap();
        assert!(list_trashed(f.db.conn(), None).unwrap().is_empty());
        assert_eq!(list_in_space(f.db.conn(), &f.space.id, false).unwrap().len(), 1);

        archive(f.db.conn(), &id).unwrap();
        assert!(list_in_space(f.db.conn(), &f.space.id, false).unwrap().is_empty());
        assert_eq!(list_in_space(f.db.conn(), &f.space.id, true).unwrap().len(), 1);
        unarchive(f.db.conn(), &id).unwrap();
        assert_eq!(list_in_space(f.db.conn(), &f.space.id, false).unwrap().len(), 1);
    }

    #[test]
    fn duplicate_is_independent_and_move_keeps_one_home() {
        let f = fixture("obj-duplicate");
        let created = create(f.db.conn(), &input(&f.space.id, "Original")).unwrap();
        let copied = duplicate(f.db.conn(), &created.object.id).unwrap();
        assert_ne!(copied.object.id, created.object.id);
        assert_eq!(copied.object.content, created.object.content);
        assert_eq!(copied.placements.len(), 1);
        assert_eq!(copied.placements[0].kind, "home");

        // Move home to a second space.
        let ws = super::super::workspaces::create(f.db.conn(), "WS2", "").unwrap();
        let target = super::super::spaces::create(f.db.conn(), &ws.id, "Target", "").unwrap();
        let moved = move_home(f.db.conn(), &created.object.id, &target.id, None).unwrap();
        assert_eq!(moved.placements.len(), 1);
        assert_eq!(moved.placements[0].space_id, target.id);
        assert!(list_in_space(f.db.conn(), &f.space.id, true)
            .unwrap()
            .iter()
            .all(|o| o.object.id != created.object.id));
    }

    #[test]
    fn spaces_list_objects_once_even_with_linked_placements() {
        let f = fixture("obj-placement-dedupe");
        let created = create(f.db.conn(), &input(&f.space.id, "Shared")).unwrap();
        super::super::placements::add(f.db.conn(), &created.object.id, &f.space.id, None, None)
            .unwrap();
        let listed = list_in_space(f.db.conn(), &f.space.id, false).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].placement_kind, "home");
    }
}
