// Phase 1/2 — Unified SQLite database (ADR-0003).
// Schema from docs/architecture/database-architecture.md (v0.2).
//
// Migrations are append-only and applied in order inside a transaction.
// `PRAGMA user_version` stores the last applied version; `migration_log`
// keeps a human-readable history.

use rusqlite::{params, Connection, OpenFlags};
use std::path::{Path, PathBuf};

/// Latest schema version known to this build.
pub const LATEST_SCHEMA_VERSION: i64 = 2;

/// Unified database handle (ADR-0003).
pub struct Db {
    conn: Connection,
}

const SCHEMA_V1: &str = r#"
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
"#;

const SCHEMA_V2: &str = r#"
-- Workspace and space metadata (Part 5).
ALTER TABLE workspaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE workspaces ADD COLUMN color TEXT;
ALTER TABLE workspaces ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

ALTER TABLE spaces ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE spaces ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE spaces ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

-- Folders: timestamps, ordering and trash foundation (Part 5.3/6.4).
ALTER TABLE folders ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE folders ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE folders ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE folders ADD COLUMN deleted_at INTEGER;

-- Objects: title and archive lifecycle (Part 6.4).
ALTER TABLE objects ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE objects ADD COLUMN archived_at INTEGER;

-- Placements: home/linked distinction + per-placement overrides (Part 6.3).
ALTER TABLE placements ADD COLUMN kind TEXT NOT NULL DEFAULT 'home';
ALTER TABLE placements ADD COLUMN folder_id TEXT;
ALTER TABLE placements ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE placements ADD COLUMN alias TEXT;
ALTER TABLE placements ADD COLUMN icon TEXT;
ALTER TABLE placements ADD COLUMN color TEXT;
ALTER TABLE placements ADD COLUMN visible INTEGER NOT NULL DEFAULT 1;
ALTER TABLE placements ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_spaces_workspace ON spaces(workspace_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_folders_space ON folders(space_id, parent_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_placements_object ON placements(object_id);
CREATE INDEX IF NOT EXISTS idx_placements_space ON placements(space_id, folder_id);
CREATE INDEX IF NOT EXISTS idx_objects_type ON objects(type_name, deleted_at);
-- An object has exactly one home placement; linked placements are unlimited.
CREATE UNIQUE INDEX IF NOT EXISTS idx_placements_one_home
    ON placements(object_id) WHERE kind = 'home';

CREATE TABLE IF NOT EXISTS object_types (
    type_name TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    builtin INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO object_types (type_name, label, builtin, created_at) VALUES
    ('note',         'Note',         1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('document',     'Document',     1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('task',         'Task',         1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('project',      'Project',      1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('resource',     'Resource',     1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('event',        'Event',        1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('goal',         'Goal',         1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('journal_entry','Journal Entry',1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('whiteboard',   'Whiteboard',   1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('file',         'File',         1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('bookmark',     'Bookmark',     1, CAST(strftime('%s','now') AS INTEGER) * 1000),
    ('image',        'Image',        1, CAST(strftime('%s','now') AS INTEGER) * 1000);
"#;

const MIGRATIONS: &[(i64, &str)] = &[(1, SCHEMA_V1), (2, SCHEMA_V2)];

impl Db {
    /// Open the unified database at `path`, applying pending migrations.
    pub fn open(path: PathBuf) -> Result<Db, DbError> {
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE;
        let conn = Connection::open_with_flags(&path, flags)?;
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
        // journal_mode returns a row; query it explicitly so rusqlite is happy.
        let _mode: String = conn.query_row("PRAGMA journal_mode = WAL;", [], |r| r.get(0))?;
        let mut db = Db { conn };
        db.init()?;
        Ok(db)
    }

    fn init(&mut self) -> Result<(), DbError> {
        let current: i64 = self
            .conn
            .query_row("PRAGMA user_version;", [], |r| r.get(0))?;
        if current > LATEST_SCHEMA_VERSION {
            return Err(DbError::Schema(format!(
                "database schema v{current} is newer than this build (v{LATEST_SCHEMA_VERSION})"
            )));
        }

        for &(version, sql) in MIGRATIONS {
            if version <= current {
                continue;
            }
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.execute(
                "INSERT INTO migration_log (name, applied_at) VALUES (?1, ?2)",
                params![format!("schema_v{version}"), crate::store::now_ms()],
            )?;
            tx.pragma_update(None, "user_version", version)?;
            tx.commit()?;
        }
        Ok(())
    }

    /// Schema version currently stored in the database.
    pub fn user_version(&self) -> Result<i64, DbError> {
        Ok(self
            .conn
            .query_row("PRAGMA user_version;", [], |r| r.get(0))?)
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

    /// Underlying connection accessor for stores and tests.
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
    Schema(String),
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
            DbError::Schema(e) => write!(f, "schema: {e}"),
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
        assert_eq!(db.user_version().unwrap(), LATEST_SCHEMA_VERSION);
        let n: i64 = db
            .conn()
            .query_row("SELECT COUNT(*) FROM migration_log", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, LATEST_SCHEMA_VERSION);
        let types: i64 = db
            .conn()
            .query_row("SELECT COUNT(*) FROM object_types WHERE builtin = 1", [], |r| r.get(0))
            .unwrap();
        assert!(types >= 9, "built-in object types must be seeded");
    }

    #[test]
    fn is_idempotent_on_reopen() {
        let dir = temp_dir("reopen");
        let _ = Db::open(db_path(&dir)).unwrap();
        let db2 = Db::open(db_path(&dir)).unwrap();
        assert_eq!(db2.quick_check().unwrap(), "ok");
        assert_eq!(db2.user_version().unwrap(), LATEST_SCHEMA_VERSION);
        let n: i64 = db2
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM migration_log WHERE name = 'schema_v1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn upgrades_existing_v1_database() {
        let dir = temp_dir("upgrade");
        let path = db_path(&dir);
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(SCHEMA_V1).unwrap();
            conn.execute(
                "INSERT INTO migration_log (name, applied_at) VALUES ('schema_v0', 1)",
                [],
            )
            .unwrap();
            conn.pragma_update(None, "user_version", 1i64).unwrap();
        }
        let db = Db::open(path).unwrap();
        assert_eq!(db.user_version().unwrap(), 2);
        let has_title: i64 = db
            .conn()
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('objects') WHERE name = 'title'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_title, 1);
        assert_eq!(db.quick_check().unwrap(), "ok");
    }
}
