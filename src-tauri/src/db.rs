// Phase 1/2 — Unified SQLite database (ADR-0003).
// Schema from docs/architecture/database-architecture.md (v0.2).
//
// Migrations are append-only and applied in order inside a transaction.
// `PRAGMA user_version` stores the last applied version; `migration_log`
// keeps a human-readable history.

use rusqlite::{params, Connection, OpenFlags};
use std::path::{Path, PathBuf};

/// Latest schema version known to this build.
pub const LATEST_SCHEMA_VERSION: i64 = 5;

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

const SCHEMA_V3: &str = r#"
-- Phase 3: Tags (global + space-scoped + placement-local, Part 8.1).
ALTER TABLE tags ADD COLUMN space_id TEXT REFERENCES spaces(id);
ALTER TABLE tags ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_tags_scope_name
    ON tags(COALESCE(space_id, ''), LOWER(name));

CREATE TABLE IF NOT EXISTS placement_tags (
    placement_id TEXT NOT NULL REFERENCES placements(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (placement_id, tag_id)
);

-- Custom Properties (Part 8.2, 9).
CREATE TABLE IF NOT EXISTS property_definitions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key TEXT NOT NULL,
    prop_type TEXT NOT NULL CHECK (prop_type IN (
        'text', 'rich_text', 'number', 'currency', 'date', 'date_range',
        'checkbox', 'select', 'multi_select', 'url', 'email', 'file',
        'relation', 'rating', 'formula', 'created_at', 'modified_at'
    )),
    space_id TEXT REFERENCES spaces(id),
    required INTEGER NOT NULL DEFAULT 0,
    default_value TEXT,
    options_json TEXT NOT NULL DEFAULT '{}',
    description TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_prop_defs_scope_key
    ON property_definitions(COALESCE(space_id, ''), LOWER(key));

CREATE TABLE IF NOT EXISTS object_type_properties (
    type_name TEXT NOT NULL REFERENCES object_types(type_name),
    property_id TEXT NOT NULL REFERENCES property_definitions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    required_override INTEGER,
    PRIMARY KEY (type_name, property_id)
);

CREATE TABLE IF NOT EXISTS property_values (
    object_id TEXT NOT NULL REFERENCES objects(id),
    property_id TEXT NOT NULL REFERENCES property_definitions(id) ON DELETE CASCADE,
    value_json TEXT NOT NULL,
    text_value TEXT,
    num_value REAL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (object_id, property_id)
);
CREATE INDEX IF NOT EXISTS idx_prop_vals_prop_num ON property_values(property_id, num_value);
CREATE INDEX IF NOT EXISTS idx_prop_vals_prop_text ON property_values(property_id, text_value);

-- Relations & Rollups (Part 8.3).
CREATE TABLE IF NOT EXISTS relation_types (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    inverse_name TEXT NOT NULL,
    cardinality TEXT NOT NULL CHECK (cardinality IN ('one_to_one', 'one_to_many', 'many_to_many')),
    bidirectional INTEGER NOT NULL DEFAULT 1,
    source_type TEXT REFERENCES object_types(type_name),
    target_type TEXT REFERENCES object_types(type_name),
    space_id TEXT REFERENCES spaces(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS object_relations (
    id TEXT PRIMARY KEY,
    relation_type_id TEXT NOT NULL REFERENCES relation_types(id) ON DELETE CASCADE,
    source_object_id TEXT NOT NULL REFERENCES objects(id),
    target_object_id TEXT NOT NULL REFERENCES objects(id),
    position INTEGER NOT NULL DEFAULT 0,
    data_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL,
    UNIQUE(relation_type_id, source_object_id, target_object_id)
);
CREATE INDEX IF NOT EXISTS idx_obj_rel_source ON object_relations(source_object_id, relation_type_id);
CREATE INDEX IF NOT EXISTS idx_obj_rel_target ON object_relations(target_object_id, relation_type_id);

CREATE TABLE IF NOT EXISTS relation_rollups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    key TEXT NOT NULL,
    owner_type_name TEXT REFERENCES object_types(type_name),
    relation_type_id TEXT NOT NULL REFERENCES relation_types(id) ON DELETE CASCADE,
    target_property_id TEXT REFERENCES property_definitions(id) ON DELETE SET NULL,
    aggregation TEXT NOT NULL CHECK (aggregation IN (
        'count', 'count_checked', 'count_unchecked', 'percent_checked',
        'sum', 'avg', 'min', 'max', 'values'
    )),
    space_id TEXT REFERENCES spaces(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rollups_scope_key
    ON relation_rollups(COALESCE(space_id, ''), LOWER(key));

-- Databases, Sources, Views, Linked Database Views (Part 10).
CREATE TABLE IF NOT EXISTS databases (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL CHECK (scope IN ('local', 'global')),
    space_id TEXT REFERENCES spaces(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS database_sources (
    id TEXT PRIMARY KEY,
    database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
    source_kind TEXT NOT NULL CHECK (source_kind IN ('space', 'type', 'tag', 'all')),
    source_ref TEXT,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_db_sources_db ON database_sources(database_id);

CREATE TABLE IF NOT EXISTS database_views (
    id TEXT PRIMARY KEY,
    database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    view_type TEXT NOT NULL CHECK (view_type IN (
        'table', 'list', 'kanban', 'calendar', 'timeline', 'gallery'
    )),
    config_json TEXT NOT NULL DEFAULT '{}',
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_db_views_db ON database_views(database_id, position);

CREATE TABLE IF NOT EXISTS linked_database_views (
    id TEXT PRIMARY KEY,
    space_id TEXT NOT NULL REFERENCES spaces(id),
    database_id TEXT NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
    view_id TEXT REFERENCES database_views(id) ON DELETE SET NULL,
    title TEXT,
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_linked_db_views_space ON linked_database_views(space_id, position);

-- FTS5 index check & foundation (Part 7.3).
CREATE VIRTUAL TABLE IF NOT EXISTS objects_fts USING fts5(
    object_id UNINDEXED,
    title,
    content
);
"#;

const SCHEMA_V4: &str = r#"
-- Phase 4: Object revisions & templates (Part 13, 7.2).
CREATE TABLE IF NOT EXISTS object_revisions (
    id TEXT PRIMARY KEY,
    object_id TEXT NOT NULL REFERENCES objects(id),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT 'save',
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_object ON object_revisions(object_id, created_at DESC);

CREATE TABLE IF NOT EXISTS templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    type_name TEXT NOT NULL REFERENCES object_types(type_name),
    title_template TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Phase 5: Global favorites & dashboards (Part 11, 12).
CREATE TABLE IF NOT EXISTS favorites (
    object_id TEXT PRIMARY KEY REFERENCES objects(id),
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS dashboards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('global', 'workspace')),
    workspace_id TEXT REFERENCES workspaces(id),
    layout_profile TEXT NOT NULL DEFAULT 'default',
    widgets_json TEXT NOT NULL DEFAULT '[]',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Phase 6: Habits, habit logs & reminders (Part 15, 16).
CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'daily',
    target_count INTEGER NOT NULL DEFAULT 1,
    color TEXT,
    created_at INTEGER NOT NULL,
    archived_at INTEGER
);

CREATE TABLE IF NOT EXISTS habit_logs (
    habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    log_date TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (habit_id, log_date)
);

CREATE TABLE IF NOT EXISTS reminders (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    object_id TEXT REFERENCES objects(id),
    remind_at INTEGER NOT NULL,
    recurrence TEXT NOT NULL DEFAULT 'none',
    snoozed_until INTEGER,
    dismissed_at INTEGER,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(dismissed_at, remind_at);

-- Phase 7: Local automation engine (Part 22).
CREATE TABLE IF NOT EXISTS automation_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    trigger_event TEXT NOT NULL CHECK (trigger_event IN ('object_created', 'object_updated', 'object_trashed')),
    filter_type TEXT,
    action_kind TEXT NOT NULL CHECK (action_kind IN ('add_tag', 'set_property', 'create_reminder')),
    action_value TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS automation_logs (
    id TEXT PRIMARY KEY,
    rule_id TEXT NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
    object_id TEXT NOT NULL,
    status TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_automation_logs_created ON automation_logs(created_at DESC);

-- Phase 8: Managed files & external references (Part 18).
CREATE TABLE IF NOT EXISTS attachments (
    id TEXT PRIMARY KEY,
    object_id TEXT REFERENCES objects(id),
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    stored_path TEXT NOT NULL,
    sha256_hex TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS external_references (
    id TEXT PRIMARY KEY,
    object_id TEXT REFERENCES objects(id),
    label TEXT NOT NULL,
    target_path TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

-- Phase 9 & 11: Trusted devices, sync log & installed extensions (Part 25, 29).
CREATE TABLE IF NOT EXISTS trusted_devices (
    id TEXT PRIMARY KEY,
    device_name TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    pair_code_hash TEXT NOT NULL,
    last_synced_at INTEGER,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_log (
    id TEXT PRIMARY KEY,
    peer_id TEXT,
    direction TEXT NOT NULL,
    status TEXT NOT NULL,
    items_transferred INTEGER NOT NULL DEFAULT 0,
    conflicts INTEGER NOT NULL DEFAULT 0,
    details TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS installed_extensions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL DEFAULT '[]',
    enabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
);

-- Backfill FTS5 index for existing active objects.
INSERT INTO objects_fts (object_id, title, content)
SELECT o.id, o.title, o.content
FROM objects o
WHERE o.deleted_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM objects_fts f WHERE f.object_id = o.id);
"#;

const SCHEMA_V5: &str = r#"
-- Page-first architecture (Part: page-first workspace).
-- Pages are objects with parent_id; blocks and whiteboards are structured content.
ALTER TABLE objects ADD COLUMN parent_id TEXT REFERENCES objects(id);

CREATE TABLE IF NOT EXISTS page_blocks (
    id TEXT PRIMARY KEY,
    page_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    data_json TEXT NOT NULL DEFAULT '{}',
    position INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_page_blocks_page ON page_blocks(page_id, position);

CREATE TABLE IF NOT EXISTS whiteboards (
    id TEXT PRIMARY KEY,
    object_id TEXT NOT NULL UNIQUE REFERENCES objects(id) ON DELETE CASCADE,
    data_json TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO object_types (type_name, label, builtin, created_at)
VALUES ('page', 'Page', 1, CAST(strftime('%s','now') AS INTEGER) * 1000);
"#;

const MIGRATIONS: &[(i64, &str)] = &[
    (1, SCHEMA_V1),
    (2, SCHEMA_V2),
    (3, SCHEMA_V3),
    (4, SCHEMA_V4),
    (5, SCHEMA_V5),
];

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
        assert_eq!(db.user_version().unwrap(), LATEST_SCHEMA_VERSION);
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

    #[test]
    fn fts5_is_available_in_bundled_sqlite() {
        let dir = temp_dir("fts5");
        let db = Db::open(db_path(&dir)).unwrap();
        db.conn()
            .execute(
                "INSERT INTO objects_fts (object_id, title, content) VALUES ('o1', 'Roadmap', 'Phase 3 databases')",
                [],
            )
            .unwrap();
        let matched: String = db
            .conn()
            .query_row(
                "SELECT object_id FROM objects_fts WHERE objects_fts MATCH 'databases'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(matched, "o1");
    }
}
