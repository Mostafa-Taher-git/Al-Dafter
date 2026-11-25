// Phase 8/24 — Read-only data integrity report. Never auto-deletes data.

use super::RepoResult;
use crate::model::IntegrityReport;
use rusqlite::Connection;

pub fn report(conn: &Connection) -> RepoResult<IntegrityReport> {
    let count = |sql: &str| -> rusqlite::Result<i64> {
        conn.query_row(sql, [], |r| r.get(0))
    };
    let quick_check: String = conn.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    let objects = count("SELECT COUNT(*) FROM objects")?;
    let placements = count("SELECT COUNT(*) FROM placements")?;
    let orphan_placements = count(
        "SELECT COUNT(*) FROM placements p LEFT JOIN objects o ON o.id = p.object_id WHERE o.id IS NULL",
    )?;
    let objects_without_home = count(
        "SELECT COUNT(*) FROM objects o WHERE NOT EXISTS (
            SELECT 1 FROM placements p WHERE p.object_id = o.id AND p.kind = 'home')",
    )?;
    let trashed_objects = count("SELECT COUNT(*) FROM objects WHERE deleted_at IS NOT NULL")?;
    // Wiki links that do not resolve to a title or an object id (report only).
    let mut broken = 0;
    let mut stmt = conn.prepare("SELECT content FROM objects WHERE deleted_at IS NULL")?;
    let contents = stmt.query_map([], |r| r.get::<_, String>(0))?;
    for content in contents {
        for link in super::search::extract_wiki_links(&content?) {
            let found: i64 = conn.query_row(
                "SELECT COUNT(*) FROM objects WHERE deleted_at IS NULL AND (id = ?1 OR title = ?1)",
                [&link], |r| r.get(0),
            )?;
            if found == 0 { broken += 1; }
        }
    }
    let healthy = quick_check == "ok" && orphan_placements == 0 && objects_without_home == 0;
    Ok(IntegrityReport {
        quick_check, objects, placements, orphan_placements, objects_without_home,
        broken_wiki_links: broken, trashed_objects, healthy,
    })
}
