// Phase 3 — Hybrid Tag System (Part 8.1): Global tags, space-specific tags,
// placement-local tags, colors, rename, duplicate merge, and usage statistics.

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::Tag;
use rusqlite::{params, Connection, OptionalExtension, Row};

fn map(row: &Row<'_>) -> rusqlite::Result<Tag> {
    Ok(Tag {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        space_id: row.get(3)?,
        usage_count: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

const SELECT_WITH_USAGE: &str = "
    SELECT t.id, t.name, t.color, t.space_id,
           (
               SELECT COUNT(*) FROM object_tags ot
               JOIN objects o ON o.id = ot.object_id AND o.deleted_at IS NULL
               WHERE ot.tag_id = t.id
           ) + (
               SELECT COUNT(*) FROM placement_tags pt WHERE pt.tag_id = t.id
           ) AS usage_count,
           t.created_at, t.updated_at
    FROM tags t
";

pub fn get(conn: &Connection, id: &str) -> RepoResult<Tag> {
    conn.query_row(
        &format!("{SELECT_WITH_USAGE} WHERE t.id = ?1"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("tag {id}")))
}

/// List tags visible to `space_id` (global tags + that space's tags), or all tags if `None`.
pub fn list(conn: &Connection, space_id: Option<&str>) -> RepoResult<Vec<Tag>> {
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
        let mut stmt = conn.prepare(&format!(
            "{SELECT_WITH_USAGE}
             WHERE t.space_id IS NULL OR t.space_id = ?1
             ORDER BY (t.space_id IS NOT NULL) ASC, t.name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([sid], map)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    } else {
        let mut stmt = conn.prepare(&format!(
            "{SELECT_WITH_USAGE}
             ORDER BY (t.space_id IS NOT NULL) ASC, t.name COLLATE NOCASE ASC"
        ))?;
        let rows = stmt.query_map([], map)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }
}

pub fn create(
    conn: &Connection,
    name: &str,
    color: Option<&str>,
    space_id: Option<&str>,
) -> RepoResult<Tag> {
    let name = trimmed(name, "tag name")?;
    if let Some(sid) = space_id {
        super::spaces::get(conn, sid)?;
    }
    let color = color.map(str::trim).filter(|c| !c.is_empty());
    let duplicate: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tags WHERE COALESCE(space_id, '') = COALESCE(?1, '') AND LOWER(name) = LOWER(?2)",
        params![space_id, name],
        |r| r.get(0),
    )?;
    if duplicate > 0 {
        return Err(RepoError::Conflict(format!(
            "tag '{name}' already exists in this scope"
        )));
    }
    let id = new_id();
    let now = now_ms();
    conn.execute(
        "INSERT INTO tags (id, name, color, space_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, name, color, space_id, now],
    )?;
    get(conn, &id)
}

pub fn update(
    conn: &Connection,
    id: &str,
    name: Option<&str>,
    color: Option<&str>,
    promote_global: bool,
) -> RepoResult<Tag> {
    let existing = get(conn, id)?;
    let now = now_ms();
    let new_name = match name {
        Some(n) => trimmed(n, "tag name")?,
        None => existing.name.clone(),
    };
    let target_space = if promote_global {
        None
    } else {
        existing.space_id.as_deref()
    };
    let duplicate: i64 = conn.query_row(
        "SELECT COUNT(*) FROM tags
         WHERE id != ?1 AND COALESCE(space_id, '') = COALESCE(?2, '') AND LOWER(name) = LOWER(?3)",
        params![id, target_space, new_name],
        |r| r.get(0),
    )?;
    if duplicate > 0 {
        return Err(RepoError::Conflict(format!(
            "tag '{new_name}' already exists in the target scope"
        )));
    }
    let new_color = match color {
        Some(c) => {
            let trimmed_c = c.trim();
            if trimmed_c.is_empty() {
                None
            } else {
                Some(trimmed_c.to_string())
            }
        }
        None => existing.color,
    };
    conn.execute(
        "UPDATE tags SET name = ?2, color = ?3, space_id = ?4, updated_at = ?5 WHERE id = ?1",
        params![id, new_name, new_color, target_space, now],
    )?;
    get(conn, id)
}

/// Merge `source_id` into `target_id` without creating duplicate mappings.
pub fn merge(conn: &Connection, source_id: &str, target_id: &str) -> RepoResult<Tag> {
    if source_id == target_id {
        return Err(RepoError::Validation(
            "cannot merge a tag into itself".into(),
        ));
    }
    let _ = get(conn, source_id)?;
    let _ = get(conn, target_id)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute(
        "INSERT OR IGNORE INTO object_tags (object_id, tag_id)
         SELECT object_id, ?2 FROM object_tags WHERE tag_id = ?1",
        params![source_id, target_id],
    )?;
    tx.execute("DELETE FROM object_tags WHERE tag_id = ?1", [source_id])?;
    tx.execute(
        "INSERT OR IGNORE INTO placement_tags (placement_id, tag_id)
         SELECT placement_id, ?2 FROM placement_tags WHERE tag_id = ?1",
        params![source_id, target_id],
    )?;
    tx.execute("DELETE FROM placement_tags WHERE tag_id = ?1", [source_id])?;
    tx.execute("DELETE FROM tags WHERE id = ?1", [source_id])?;
    tx.commit()?;
    get(conn, target_id)
}

pub fn delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let _ = get(conn, id)?;
    let tx = conn.unchecked_transaction()?;
    tx.execute("DELETE FROM object_tags WHERE tag_id = ?1", [id])?;
    tx.execute("DELETE FROM placement_tags WHERE tag_id = ?1", [id])?;
    tx.execute("DELETE FROM tags WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

pub fn list_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<Tag>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT_WITH_USAGE}
         JOIN object_tags ot ON ot.tag_id = t.id
         WHERE ot.object_id = ?1
         ORDER BY t.name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([object_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn attach_to_object(conn: &Connection, object_id: &str, tag_id: &str) -> RepoResult<Vec<Tag>> {
    super::objects::get(conn, object_id)?;
    let _ = get(conn, tag_id)?;
    conn.execute(
        "INSERT OR IGNORE INTO object_tags (object_id, tag_id) VALUES (?1, ?2)",
        params![object_id, tag_id],
    )?;
    list_for_object(conn, object_id)
}

pub fn detach_from_object(conn: &Connection, object_id: &str, tag_id: &str) -> RepoResult<Vec<Tag>> {
    super::objects::get(conn, object_id)?;
    conn.execute(
        "DELETE FROM object_tags WHERE object_id = ?1 AND tag_id = ?2",
        params![object_id, tag_id],
    )?;
    list_for_object(conn, object_id)
}

pub fn list_for_placement(conn: &Connection, placement_id: &str) -> RepoResult<Vec<Tag>> {
    super::placements::get(conn, placement_id)?;
    let mut stmt = conn.prepare(&format!(
        "{SELECT_WITH_USAGE}
         JOIN placement_tags pt ON pt.tag_id = t.id
         WHERE pt.placement_id = ?1
         ORDER BY t.name COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([placement_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn attach_to_placement(
    conn: &Connection,
    placement_id: &str,
    tag_id: &str,
) -> RepoResult<Vec<Tag>> {
    super::placements::get(conn, placement_id)?;
    let _ = get(conn, tag_id)?;
    conn.execute(
        "INSERT OR IGNORE INTO placement_tags (placement_id, tag_id) VALUES (?1, ?2)",
        params![placement_id, tag_id],
    )?;
    list_for_placement(conn, placement_id)
}

pub fn detach_from_placement(
    conn: &Connection,
    placement_id: &str,
    tag_id: &str,
) -> RepoResult<Vec<Tag>> {
    super::placements::get(conn, placement_id)?;
    conn.execute(
        "DELETE FROM placement_tags WHERE placement_id = ?1 AND tag_id = ?2",
        params![placement_id, tag_id],
    )?;
    list_for_placement(conn, placement_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::CreateObjectInput;
    use crate::store::test_support::temp_db;

    #[test]
    fn supports_global_and_space_tags_rename_merge_and_usage() {
        let (_dir, db) = temp_db("tags");
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let obj = super::super::objects::create(
            db.conn(),
            &CreateObjectInput {
                type_name: "note".into(),
                title: "Tagged".into(),
                content: "".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();

        let t1 = create(db.conn(), "Urgent", Some("#ef4444"), None).unwrap();
        let t2 = create(db.conn(), "urgent-local", Some("#f59e0b"), Some(&space.id)).unwrap();
        assert_eq!(list(db.conn(), Some(&space.id)).unwrap().len(), 2);

        attach_to_object(db.conn(), &obj.object.id, &t1.id).unwrap();
        attach_to_object(db.conn(), &obj.object.id, &t2.id).unwrap();
        assert_eq!(get(db.conn(), &t1.id).unwrap().usage_count, 1);

        // Merge t2 into t1 without duplicate object_tags rows.
        let merged = merge(db.conn(), &t2.id, &t1.id).unwrap();
        assert_eq!(merged.usage_count, 1);
        assert!(get(db.conn(), &t2.id).is_err());

        let renamed = update(db.conn(), &t1.id, Some("Priority"), Some("#dc2626"), false).unwrap();
        assert_eq!(renamed.name, "Priority");

        // Placement-local tag stays independent of global object tags.
        let local = create(db.conn(), "Pinned", None, Some(&space.id)).unwrap();
        attach_to_placement(db.conn(), &obj.placements[0].id, &local.id).unwrap();
        assert_eq!(list_for_placement(db.conn(), &obj.placements[0].id).unwrap().len(), 1);
        assert_eq!(list_for_object(db.conn(), &obj.object.id).unwrap().len(), 1);
    }
}
