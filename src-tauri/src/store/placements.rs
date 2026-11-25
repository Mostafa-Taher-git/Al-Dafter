// Phase 2 — Object placements: one home + unlimited linked placements (Part 6.3).

use super::{new_id, now_ms, RepoError, RepoResult};
use crate::model::Placement;
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "id, object_id, space_id, folder_id, kind, position, alias, icon, color, \
                    visible, data, created_at, updated_at";

fn map(row: &Row<'_>) -> rusqlite::Result<Placement> {
    Ok(Placement {
        id: row.get(0)?,
        object_id: row.get(1)?,
        space_id: row.get(2)?,
        folder_id: row.get(3)?,
        kind: row.get(4)?,
        position: row.get(5)?,
        alias: row.get(6)?,
        icon: row.get(7)?,
        color: row.get(8)?,
        visible: row.get::<_, i64>(9)? != 0,
        data: row.get(10)?,
        created_at: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<Placement> {
    conn.query_row(
        &format!("SELECT {COLS} FROM placements WHERE id = ?1"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("placement {id}")))
}

pub fn list_for_object(conn: &Connection, object_id: &str) -> RepoResult<Vec<Placement>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM placements WHERE object_id = ?1 \
         ORDER BY CASE kind WHEN 'home' THEN 0 ELSE 1 END, position ASC, created_at ASC"
    ))?;
    let rows = stmt.query_map([object_id], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn home_for_object(conn: &Connection, object_id: &str) -> RepoResult<Placement> {
    conn.query_row(
        &format!(
            "SELECT {COLS} FROM placements WHERE object_id = ?1 AND kind = 'home' LIMIT 1"
        ),
        [object_id],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("home placement for object {object_id}")))
}

fn next_position(conn: &Connection, space_id: &str) -> RepoResult<i64> {
    Ok(conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM placements WHERE space_id = ?1",
        [space_id],
        |r| r.get(0),
    )?)
}

/// Link an object into another space (never copies the object).
pub fn add(
    conn: &Connection,
    object_id: &str,
    space_id: &str,
    folder_id: Option<&str>,
    alias: Option<&str>,
) -> RepoResult<Placement> {
    super::objects::get(conn, object_id)?;
    super::spaces::get(conn, space_id)?;
    if let Some(folder_id) = folder_id {
        let folder = super::folders::get(conn, folder_id)?;
        if folder.space_id != space_id {
            return Err(RepoError::Validation(
                "folder belongs to another space".into(),
            ));
        }
    }
    let id = new_id();
    let now = now_ms();
    let position = next_position(conn, space_id)?;
    let alias = alias.map(str::trim).filter(|a| !a.is_empty());
    conn.execute(
        "INSERT INTO placements \
         (id, object_id, space_id, folder_id, kind, position, alias, visible, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, 'linked', ?5, ?6, 1, ?7, ?7)",
        params![id, object_id, space_id, folder_id, position, alias, now],
    )?;
    get(conn, &id)
}

/// Update placement-specific overrides (Part 6.3). Empty strings clear fields.
pub fn update(
    conn: &Connection,
    id: &str,
    alias: Option<&str>,
    icon: Option<&str>,
    color: Option<&str>,
    visible: Option<bool>,
    position: Option<i64>,
) -> RepoResult<Placement> {
    let _ = get(conn, id)?;
    let now = now_ms();
    if let Some(alias) = alias {
        let v = Some(alias.trim()).filter(|a| !a.is_empty());
        conn.execute(
            "UPDATE placements SET alias = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, v, now],
        )?;
    }
    if let Some(icon) = icon {
        let v = Some(icon.trim()).filter(|a| !a.is_empty());
        conn.execute(
            "UPDATE placements SET icon = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, v, now],
        )?;
    }
    if let Some(color) = color {
        let v = Some(color.trim()).filter(|a| !a.is_empty());
        conn.execute(
            "UPDATE placements SET color = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, v, now],
        )?;
    }
    if let Some(visible) = visible {
        let visible = if visible { 1i64 } else { 0i64 };
        conn.execute(
            "UPDATE placements SET visible = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, visible, now],
        )?;
    }
    if let Some(position) = position {
        conn.execute(
            "UPDATE placements SET position = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, position, now],
        )?;
    }
    get(conn, id)
}

/// Removing a placement must never delete the original object (Part 6.4).
/// The home placement cannot be removed; move the object instead.
pub fn remove(conn: &Connection, id: &str) -> RepoResult<()> {
    let placement = get(conn, id)?;
    if placement.kind == "home" {
        return Err(RepoError::Conflict(
            "home placement cannot be removed; move the object instead".into(),
        ));
    }
    conn.execute("DELETE FROM placements WHERE id = ?1", [id])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    struct Fixture {
        db: crate::db::Db,
        space: crate::model::Space,
        object: crate::model::ObjectDetail,
    }

    fn fixture(tag: &str) -> Fixture {
        let (_dir, db) = temp_db(tag);
        let ws = super::super::workspaces::create(db.conn(), "WS", "").unwrap();
        let space = super::super::spaces::create(db.conn(), &ws.id, "Inbox", "").unwrap();
        let object = super::super::objects::create(
            db.conn(),
            &crate::model::CreateObjectInput {
                type_name: "note".into(),
                title: "Shared note".into(),
                content: "Body".into(),
                space_id: space.id.clone(),
                folder_id: None,
            },
        )
        .unwrap();
        Fixture { db, space, object }
    }

    #[test]
    fn adds_and_removes_linked_placements_without_deleting_object() {
        let f = fixture("placement-linked");
        let linked = add(f.db.conn(), &f.object.object.id, &f.space.id, None, Some("Roadmap"))
            .unwrap();
        assert_eq!(linked.kind, "linked");
        assert_eq!(linked.alias.as_deref(), Some("Roadmap"));
        assert_eq!(list_for_object(f.db.conn(), &f.object.object.id).unwrap().len(), 2);

        remove(f.db.conn(), &linked.id).unwrap();
        assert!(super::super::objects::get(f.db.conn(), &f.object.object.id).is_ok());
        assert_eq!(list_for_object(f.db.conn(), &f.object.object.id).unwrap().len(), 1);
    }

    #[test]
    fn protects_home_placement_from_removal() {
        let f = fixture("placement-home");
        let home = home_for_object(f.db.conn(), &f.object.object.id).unwrap();
        assert!(matches!(
            remove(f.db.conn(), &home.id),
            Err(RepoError::Conflict(_))
        ));
    }

    #[test]
    fn updates_placement_overrides() {
        let f = fixture("placement-update");
        let home = home_for_object(f.db.conn(), &f.object.object.id).unwrap();
        let updated = update(
            f.db.conn(),
            &home.id,
            Some("Alias"),
            Some("star"),
            Some("#fff"),
            Some(false),
            Some(3),
        )
        .unwrap();
        assert_eq!(updated.alias.as_deref(), Some("Alias"));
        assert!(!updated.visible);
        assert_eq!(updated.position, 3);
    }
}
