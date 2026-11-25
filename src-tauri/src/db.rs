// Phase 1 — Unified SQLite database (ADR-0003).
// Schema from docs/architecture/database-architecture.md (v0.1).

use rusqlite::{Connection, OpenFlags};
use std::path::{Path, PathBuf};

/// Unified database handle (ADR-0003).
pub struct Db {
    conn: Connection,
}

impl Db {
    /// Open the unified database at `path`, creating the schema if missing.
    pub fn open(path: PathBuf) -> Result<Db, DbError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE;
        let conn = Connection::open_with_flags(&path, flags)?;
        let db = Db { conn };
        db.init()?;
        Ok(db)
    }

    fn init(&self) -> Result<(), DbError> {
        let user_version: i64 = self
            .conn
            .query_row("PRAGMA user_version;", [], |r| r.get(0))
            .unwrap_or(0);
        // v0.1 schema — all tables are created idempotently.
        self.conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS migration_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                applied_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS workspaces (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                deleted_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS spaces (
                id TEXT PRIMARY KEY,
                workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                name TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                deleted_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS objects (
                id TEXT PRIMARY KEY,
                type_name TEXT NOT NULL DEFAULT 'note',
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                deleted_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS placements (
                id TEXT PRIMARY KEY,
                object_id TEXT NOT NULL REFERENCES objects(id),
                space_id TEXT NOT NULL REFERENCES spaces(id),
                data TEXT,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                space_id TEXT NOT NULL,
                parent_id TEXT,
                name TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                color TEXT,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS object_tags (
                object_id TEXT NOT NULL,
                tag_id TEXT NOT NULL,
                PRIMARY KEY (object_id, tag_id)
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS devices (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                machine_id TEXT NOT NULL UNIQUE,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS migration_log_entry_v0
            AS SELECT NULL WHERE 0;
            DROP TABLE IF EXISTS migration_log_entry_v0;

            INSERT INTO migration_log (name, applied_at)
            SELECT 'schema_v0', CAST(strftime('%s','now') AS INTEGER) * 1000
            WHERE NOT EXISTS (SELECT 1 FROM migration_log WHERE name = 'schema_v0');

            PRAGMA user_version = 1;
            "#,
        )?;
        // Best-effort: record version marker.
        self.conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('db.user_version', ?1)",
            rusqlite::params![user_version],
        )?;
        Ok(())
    }

    /// Integrity check used in CI and tests (Part 37.2/37.3).
    pub fn quick_check(&self) -> Result<String, DbError> {
        let mut stmt = self.conn.prepare("PRAGMA quick_check;")?;
        let mut rows = stmt.query([])?;
        let mut out = Vec::new();
        while let Some(row) = rows.next()? {
            out.push(row.get::<_, String>(0)?);
        }
        Ok(out.join("\n"))
    }

    /// Underlying connection accessor for Phase 2+ stores.
    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    /// Access underlying connection mutably (bounded: only when no borrow active).
    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }
}

#[derive(Debug)]
pub enum DbError {
    Sqlite(rusqlite::Error),
    Io(std::io::Error),
}

impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        DbError::Sqlite(e)
    }
}

impl From<std::io::Error> for DbError {
    fn from(e: std::io::Error) -> Self {
        DbError::Io(e)
    }
}

impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DbError::Sqlite(e) => write!(f, "sqlite: {e}"),
            DbError::Io(e) => write!(f, "io: {e}"),
        }
    }
}

impl std::error::Error for DbError {}

pub fn db_path(data_dir: &Path) -> PathBuf {
    data_dir.join("al-dafter.sqlite3")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> Db {
        let dir = std::env::temp_dir().join(format!("al-dafter-test-{}", uuid_like()));
        std::fs::create_dir_all(&dir).unwrap();
        Db::open(db_path(&dir)).unwrap()
    }

    fn uuid_like() -> String {
        // v0.1: time-based pseudo id (Phase 2 adds a real uuid dep)
        std::process::id().to_string()
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "al-dafter-test-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn creates_schema_and_quick_check_ok() {
        let dir = temp_dir("creates");
        let db = Db::open(db_path(&dir)).unwrap();
        assert_eq!(db.quick_check().unwrap(), "ok");
        let n: i64 = db
            .conn()
            .query_row("SELECT COUNT(*) FROM migration_log", [], |r| r.get(0))
            .unwrap();
        assert!(n >= 1);
    }

    #[test]
    fn is_idempotent_on_reopen() {
        let dir = temp_dir("reopen");
        let _ = Db::open(db_path(&dir)).unwrap();
        let db2 = Db::open(db_path(&dir)).unwrap();
        assert_eq!(db2.quick_check().unwrap(), "ok");
        let n: i64 = db2
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM migration_log WHERE name = 'schema_v0'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1);
    }
}
