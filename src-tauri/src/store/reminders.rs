// Phase 6/16 — Local reminders with snooze/dismiss (Part 15, 16).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::ReminderRecord;
use rusqlite::{params, Connection, OptionalExtension, Row};

fn map(row: &Row<'_>) -> rusqlite::Result<ReminderRecord> {
    Ok(ReminderRecord {
        id: row.get(0)?,
        title: row.get(1)?,
        object_id: row.get(2)?,
        remind_at: row.get(3)?,
        recurrence: row.get(4)?,
        snoozed_until: row.get(5)?,
        dismissed_at: row.get(6)?,
        created_at: row.get(7)?,
    })
}

pub fn list(conn: &Connection) -> RepoResult<Vec<ReminderRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, title, object_id, remind_at, recurrence, snoozed_until, dismissed_at, created_at
         FROM reminders ORDER BY remind_at ASC",
    )?;
    let rows = stmt.query_map([], map)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn create(conn: &Connection, title: &str, object_id: Option<&str>, remind_at: i64, recurrence: &str) -> RepoResult<ReminderRecord> {
    let title = trimmed(title, "reminder title")?;
    if let Some(id) = object_id { super::objects::get(conn, id)?; }
    let id = new_id();
    conn.execute(
        "INSERT INTO reminders (id, title, object_id, remind_at, recurrence, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, title, object_id, remind_at, if recurrence.is_empty() { "none" } else { recurrence }, now_ms()],
    )?;
    get(conn, &id)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<ReminderRecord> {
    conn.query_row(
        "SELECT id, title, object_id, remind_at, recurrence, snoozed_until, dismissed_at, created_at
         FROM reminders WHERE id = ?1", [id], map,
    ).optional()?.ok_or_else(|| RepoError::NotFound(format!("reminder {id}")))
}

pub fn snooze(conn: &Connection, id: &str, until: i64) -> RepoResult<ReminderRecord> {
    let _ = get(conn, id)?;
    conn.execute("UPDATE reminders SET snoozed_until = ?2 WHERE id = ?1", params![id, until])?;
    get(conn, id)
}

pub fn dismiss(conn: &Connection, id: &str) -> RepoResult<ReminderRecord> {
    let _ = get(conn, id)?;
    conn.execute("UPDATE reminders SET dismissed_at = ?2 WHERE id = ?1", params![id, now_ms()])?;
    get(conn, id)
}

pub fn delete(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("DELETE FROM reminders WHERE id = ?1", [id])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("reminder {id}"))); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn creates_snoozes_dismisses_reminders() {
        let (_dir, db) = temp_db("reminders");
        let r = create(db.conn(), "Review PRD", None, 9_000_000_000_000, "none").unwrap();
        assert_eq!(r.title, "Review PRD");
        snooze(db.conn(), &r.id, 9_000_000_060_000).unwrap();
        assert!(get(db.conn(), &r.id).unwrap().snoozed_until.is_some());
        dismiss(db.conn(), &r.id).unwrap();
        assert!(get(db.conn(), &r.id).unwrap().dismissed_at.is_some());
    }
}
