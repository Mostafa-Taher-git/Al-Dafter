// Phase 6 — Habits, streaks and daily logs (Part 15).

use super::{new_id, now_ms, trimmed, RepoError, RepoResult};
use crate::model::HabitRecord;
use rusqlite::{params, Connection, OptionalExtension, Row};

fn today() -> String {
    chrono_date()
}

/// Local date in YYYY-MM-DD without an extra dependency.
fn chrono_date() -> String {
    let secs = now_ms() / 1000;
    let days = secs.div_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    format!("{year:04}-{month:02}-{day:02}")
}

fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn map(conn: &Connection, row: &Row<'_>) -> rusqlite::Result<HabitRecord> {
    let id: String = row.get(0)?;
    let target: i64 = row.get(3)?;
    let today_count: i64 = conn.query_row(
        "SELECT COALESCE(SUM(count), 0) FROM habit_logs WHERE habit_id = ?1 AND log_date = ?2",
        params![id, today()],
        |r| r.get(0),
    ).unwrap_or(0);
    let streak: i64 = conn.query_row(
        "SELECT COUNT(*) FROM habit_logs WHERE habit_id = ?1 AND count >= ?2",
        params![id, target],
        |r| r.get(0),
    ).unwrap_or(0);
    Ok(HabitRecord {
        id,
        name: row.get(1)?,
        frequency: row.get(2)?,
        target_count: target,
        color: row.get(4)?,
        today_count,
        streak,
        created_at: row.get(5)?,
    })
}

pub fn list(conn: &Connection) -> RepoResult<Vec<HabitRecord>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, frequency, target_count, color, created_at FROM habits
         WHERE archived_at IS NULL ORDER BY created_at ASC",
    )?;
    let rows = stmt.query_map([], |r| map(conn, r))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn create(conn: &Connection, name: &str, frequency: &str, target: i64, color: Option<&str>) -> RepoResult<HabitRecord> {
    let name = trimmed(name, "habit name")?;
    let id = new_id();
    conn.execute(
        "INSERT INTO habits (id, name, frequency, target_count, color, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![id, name, frequency, target.max(1), color, now_ms()],
    )?;
    get(conn, &id)
}

pub fn get(conn: &Connection, id: &str) -> RepoResult<HabitRecord> {
    conn.query_row(
        "SELECT id, name, frequency, target_count, color, created_at FROM habits WHERE id = ?1",
        [id],
        |r| map(conn, r),
    ).optional()?.ok_or_else(|| RepoError::NotFound(format!("habit {id}")))
}

pub fn log_today(conn: &Connection, id: &str, count: i64, note: &str) -> RepoResult<HabitRecord> {
    let _ = get(conn, id)?;
    conn.execute(
        "INSERT INTO habit_logs (habit_id, log_date, count, note) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(habit_id, log_date) DO UPDATE SET count = count + excluded.count, note = excluded.note",
        params![id, today(), count.max(1), note],
    )?;
    get(conn, id)
}

pub fn archive(conn: &Connection, id: &str) -> RepoResult<()> {
    let changed = conn.execute("UPDATE habits SET archived_at = ?2 WHERE id = ?1", params![id, now_ms()])?;
    if changed == 0 { return Err(RepoError::NotFound(format!("habit {id}"))); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::test_support::temp_db;

    #[test]
    fn creates_logs_and_archives_habits() {
        let (_dir, db) = temp_db("habits");
        let habit = create(db.conn(), "Read", "daily", 1, None).unwrap();
        assert_eq!(habit.name, "Read");
        assert_eq!(habit.today_count, 0);
        log_today(db.conn(), &habit.id, 1, "done").unwrap();
        let after = get(db.conn(), &habit.id).unwrap();
        assert_eq!(after.today_count, 1);
        assert_eq!(after.streak, 1);
        archive(db.conn(), &habit.id).unwrap();
        assert!(list(db.conn()).unwrap().is_empty());
    }
}
