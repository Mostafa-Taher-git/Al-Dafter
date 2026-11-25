# Database Architecture — v0.1.0 (Phase 0 initial design, Part 7)

> Unified SQLite database; local-first; no cloud.

## 1. Storage paths

Per-OS data directory (Part 3.2 storage arch):

| OS | Path |
|---|---|
| Linux | `~/.local/share/AL-Dafter/` |
| Windows | `%APPDATA%/AL-Dafter/` |

Structure:

```
<data-dir>/
├── al-dafter.sqlite3     # Unified database
├── data/                 # Managed files (Phase 8; PDFs etc. from Phase 10)
├── config/settings.json  # Local settings (Phase 5+)
└── logs/                 # Application logs (Phase 1)
```

## 2. Unified database (ADR-0003)

Single SQLite file, opened via `rusqlite` (bundled) in `src-tauri/`.

Versioning: `PRAGMA user_version` integer; migrations in `src-tauri/migrations/` applied on startup; `migration_log` table records history.

### Integrity checks

- CI/manual: `PRAGMA quick_check` (Part 37.2, 37.3).
- Backup: `src-tauri/backup.rs` (Phase 8) creates timestamped file copies.

## 3. Initial schema (v0.1.0, Phase 1 + Phase 2 seeds)

```sql
-- Workspaces (Part 5.2) and Spaces (Part 5.3)
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,   -- unix ms
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE spaces (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

-- Objects (ADR-0004: universal identity + placements)
CREATE TABLE objects (
  id TEXT PRIMARY KEY,                    -- universal identity
  type_name TEXT NOT NULL DEFAULT 'note',-- built-in or custom type
  content TEXT NOT NULL,                  -- JSON blob (ADR-0005 metadata + markdown)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER                      -- soft delete (Phase 8)
);

CREATE TABLE placements (
  id TEXT PRIMARY KEY,                    -- placement identity
  object_id TEXT NOT NULL REFERENCES objects(id),
  space_id TEXT NOT NULL REFERENCES spaces(id),
  data JSON,                              -- placement-specific overrides (Part 6.3)
  created_at INTEGER NOT NULL
);

-- Folders & hierarchy (Part 5.3, 6.4)
CREATE TABLE folders (
  id TEXT PRIMARY KEY,
  space_id TEXT NOT NULL,
  parent_id TEXT,
  name TEXT NOT NULL
);

-- Tags (Part 8.1)
CREATE TABLE tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  color TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE object_tags (object_id TEXT, tag_id TEXT, PRIMARY KEY(object_id, tag_id));

-- Settings (local-only)
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- FTS5 for search (Part 28, activated in Phase 1)
-- CREATE VIRTUAL TABLE objects_fts USING fts5(...)  -- see Phase 1 docs
```

Phase 2 extends with custom object types (Part 9), rollups (Part 3), etc.

## 4. P2P tables (Phase 9)

- `devices` (trusted device identities)
- `sync_records` / transfer manifests (Phase 9)

## 5. Testing deliverables (Part 33)

- `docs/testing/test-strategy.md`, `test-results.md`, `known-limitations.md`
- Rust unit tests: `#[cfg(test)]` modules + `cargo test`
- Integration tests: `src-tauri/tests/`
- P2P/UI tests after implementation

See `docs/testing/requirements-traceability.md` for the matrix format.
