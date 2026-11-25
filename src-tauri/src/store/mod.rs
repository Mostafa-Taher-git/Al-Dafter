// Phase 2 — Local repository layer over the unified SQLite database.
// Every function takes a Connection so commands can open the DB per call.

pub mod automation;
pub mod backup;
pub mod blocks;
pub mod databases;
pub mod devices;
pub mod error;
pub mod favorites;
pub mod files;
pub mod folders;
pub mod graph;
pub mod habits;
pub mod integrity;
pub mod objects;
pub mod pages;
pub mod placements;
pub mod properties;
pub mod relations;
pub mod reminders;
pub mod revisions;
pub mod rollups;
pub mod search;
pub mod spaces;
pub mod system;
pub mod tags;
pub mod templates;
pub mod transfer;
pub mod types;
pub mod whiteboards;
pub mod workspaces;

pub use error::{RepoError, RepoResult};

use rusqlite::Connection;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

/// Unix milliseconds (all timestamps in the schema use this unit).
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Stable UUIDv4 identity (OBJ-001 / ADR-0004).
pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}

pub(crate) fn trimmed(value: &str, what: &str) -> RepoResult<String> {
    let out = value.trim();
    if out.is_empty() {
        return Err(RepoError::Validation(format!("{what} must not be empty")));
    }
    Ok(out.to_string())
}

/// First-run bootstrap: one personal workspace with an Inbox space.
/// Idempotent; safe on every start.
pub fn ensure_seed(conn: &Connection) -> RepoResult<()> {
    let n: i64 = conn.query_row(
        "SELECT COUNT(*) FROM workspaces WHERE deleted_at IS NULL",
        [],
        |r| r.get(0),
    )?;
    if n == 0 {
        let ws = workspaces::create(conn, "Personal", "My personal workspace")?;
        spaces::create(conn, &ws.id, "Inbox", "Default space")?;
    }
    Ok(())
}

#[cfg(test)]
pub(crate) mod test_support {
    use crate::db::{db_path, Db};
    use std::path::PathBuf;

    pub fn temp_db(tag: &str) -> (PathBuf, Db) {
        let dir = std::env::temp_dir().join(format!(
            "al-dafter-store-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = Db::open(db_path(&dir)).unwrap();
        (dir, db)
    }
}
