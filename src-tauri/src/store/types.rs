// Phase 2 — Object type registry (built-in types + custom types, Part 6.2/9).

use super::{now_ms, trimmed, RepoError, RepoResult};
use crate::model::ObjectType;
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "type_name, label, builtin, created_at";

fn map(row: &Row<'_>) -> rusqlite::Result<ObjectType> {
    Ok(ObjectType {
        type_name: row.get(0)?,
        label: row.get(1)?,
        builtin: row.get::<_, i64>(2)? != 0,
        created_at: row.get(3)?,
    })
}

pub fn list(conn: &Connection) -> RepoResult<Vec<ObjectType>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM object_types ORDER BY builtin DESC, label COLLATE NOCASE ASC"
    ))?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn get(conn: &Connection, type_name: &str) -> RepoResult<ObjectType> {
    conn.query_row(
        &format!("SELECT {COLS} FROM object_types WHERE type_name = ?1"),
        [type_name],
        map,
    )
    .optional()?
    .ok_or_else(|| RepoError::NotFound(format!("object type {type_name}")))
}

pub fn ensure_exists(conn: &Connection, type_name: &str) -> RepoResult<()> {
    get(conn, type_name).map(|_| ())
}

/// Custom types are slug-like and never overwrite built-ins (Part 9).
pub fn create(conn: &Connection, type_name: &str, label: &str) -> RepoResult<ObjectType> {
    let type_name = type_name.trim().to_ascii_lowercase();
    let valid = type_name.len() >= 2
        && type_name.len() <= 32
        && type_name
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_lowercase())
        && type_name
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if !valid {
        return Err(RepoError::Validation(
            "type name must be 2-32 chars: lowercase letters, digits or _".into(),
        ));
    }
    let label = trimmed(label, "type label")?;
    if get(conn, &type_name).is_ok() {
        return Err(RepoError::Conflict(format!(
            "object type {type_name} already exists"
        )));
    }
    conn.execute(
        "INSERT INTO object_types (type_name, label, builtin, created_at) VALUES (?1, ?2, 0, ?3)",
        params![type_name, label, now_ms()],
    )?;
    get(conn, &type_name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn lists_builtins_and_creates_custom_types() {
        let (_dir, db) = temp_db("types");
        let builtins = list(db.conn()).unwrap();
        assert!(builtins.iter().any(|t| t.type_name == "note" && t.builtin));
        assert!(builtins.iter().any(|t| t.type_name == "project" && t.builtin));

        let custom = create(db.conn(), "Recipe", "Recipe").unwrap();
        assert_eq!(custom.type_name, "recipe");
        assert!(!custom.builtin);
        ensure_exists(db.conn(), "recipe").unwrap();
    }

    #[test]
    fn rejects_duplicate_and_invalid_type_names() {
        let (_dir, db) = temp_db("types-validation");
        assert!(matches!(
            create(db.conn(), "note", "Note"),
            Err(RepoError::Conflict(_))
        ));
        assert!(matches!(
            create(db.conn(), "Bad Name", "Bad"),
            Err(RepoError::Validation(_))
        ));
        assert!(matches!(
            ensure_exists(db.conn(), "nope"),
            Err(RepoError::NotFound(_))
        ));
    }
}
