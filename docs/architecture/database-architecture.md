# Database Architecture — v0.6.0 (Phase 3 + page-first, schema v5)

> Unified SQLite database; local-first; no cloud; one database per device.

## 1. Storage paths

Per-OS data directory (Part 3.2 storage arch):

| OS | Path |
|---|---|
| Linux | `~/.local/share/AL-Dafter/` |
| Windows | `%APPDATA%/AL-Dafter/` |

Structure:

```
<data-dir>/
├── al-dafter.sqlite3     # Unified database (all workspaces share it)
├── data/                 # Managed files (Phase 8; PDFs etc. from Phase 10)
├── config/settings.json  # Local settings (Phase 5+)
└── logs/                 # Application logs (Phase 1)
```

## 2. Unified database (ADR-0003)

Single SQLite file, opened via `rusqlite` (bundled) in `src-tauri/`.
The app opens it at startup (`src-tauri/src/lib.rs`), runs `PRAGMA quick_check`,
and seeds a Personal workspace + Inbox space on first run.

Connection pragmas (`Db::open` in `src-tauri/src/db.rs`):

- `journal_mode = WAL`
- `foreign_keys = ON`
- `busy_timeout = 5000`

### Migrations

- Append-only list `MIGRATIONS: &[(version, SQL)]` in `db.rs`.
- `PRAGMA user_version` stores the last applied version (`LATEST_SCHEMA_VERSION = 5`).
- Each pending migration runs inside a transaction and records `schema_vN` in `migration_log`.
- Opening a database newer than the build fails with a schema error instead of corrupting it.
- v1 → v2 → v3 upgrade is covered by `db::tests::upgrades_existing_v1_database`.
- FTS5 availability is verified by `db::tests::fts5_is_available_in_bundled_sqlite` (`objects_fts`).

### Schema v5 (page-first)

Adds `objects.parent_id`, `page_blocks`, `whiteboards`, and the `page` built-in type.
Pages remain universal objects; embedded whiteboards and subpage blocks are references.
See `docs/architecture/page-first-architecture.md`.

### Integrity checks

- CI/manual: `PRAGMA quick_check` (Part 37.2, 37.3).
- Backup: `src-tauri/backup.rs` (Phase 8) creates timestamped file copies.

## 3. Schema v2 (Phase 1 + Phase 2)

### Workspaces and organization (Part 5)

| Table | Columns |
|---|---|
| `workspaces` | `id`, `name`, `description`, `color`, `position`, `created_at`, `updated_at`, `deleted_at` |
| `spaces` | `id`, `workspace_id`, `name`, `description`, `position`, `created_at`, `updated_at`, `deleted_at` |
| `folders` | `id`, `space_id`, `parent_id`, `name`, `position`, `created_at`, `updated_at`, `deleted_at` |
| `placements` | see below |

- Folders are nested (`parent_id`) within one space. The store rejects cross-space
  parents and cycles (`folder_move` uses a recursive CTE).
- Spaces/folders can only be soft-deleted while empty; this avoids orphaned objects
  until a full Trash UI lands (Phase 5+).

### Universal objects (Part 6, ADR-0004)

| Table | Columns |
|---|---|
| `objects` | `id`, `type_name`, `title`, `content`, `created_at`, `updated_at`, `archived_at`, `deleted_at` |
| `object_types` | `type_name`, `label`, `builtin`, `created_at` |
| `placements` | `id`, `object_id`, `space_id`, `folder_id`, `kind`, `position`, `alias`, `icon`, `color`, `visible`, `data`, `created_at`, `updated_at` |

- `objects.id` is a UUIDv4 created by the Rust core; never reused.
- Built-in types seeded in v2: `note`, `document`, `task`, `project`, `resource`,
  `event`, `goal`, `journal_entry`, `whiteboard`, `file`, `bookmark`, `image`.
- Custom types are rows in `object_types` (`builtin = 0`); no table per type.
- `objects.content` is Markdown text (ADR-0005). Metadata lives in columns, not a
  single JSON blob.
- Trash = `objects.deleted_at`; archive = `objects.archived_at`. Neither destroys rows.
- Placement `kind` is `home` or `linked`. A partial unique index guarantees at most
  one home placement per object:
  `CREATE UNIQUE INDEX idx_placements_one_home ON placements(object_id) WHERE kind = 'home'`.
- Placement overrides (`alias`, `icon`, `color`, `visible`, `position`, `folder_id`)
  never modify the original object.

### Tags, properties, relations, databases (Schema v3)

| Table | Purpose |
|---|---|
| `tags`, `object_tags`, `placement_tags` | Global, space-scoped, and placement-local tags |
| `property_definitions`, `object_type_properties`, `property_values` | Reusable typed property schemas + indexed values |
| `relation_types`, `object_relations`, `relation_rollups` | Typed 1:1 / 1:N / M:N relations, properties, and rollups |
| `databases`, `database_sources`, `database_views`, `linked_database_views` | Hybrid databases, structured views, and space-linked views |
| `objects_fts` | FTS5 virtual table for full-text indexing |
| `settings` | Local key/value settings |
| `devices` | Trusted device identities for P2P (Phase 9) |

### Indexes

`idx_spaces_workspace`, `idx_folders_space`, `idx_placements_object`,
`idx_placements_space`, `idx_objects_type`, `idx_placements_one_home`.

## 4. P2P tables (Phase 9)

- `devices` (trusted device identities)
- `sync_records` / transfer manifests (Phase 9)

## 5. Testing deliverables (Part 33)

- `docs/testing/test-strategy.md`, `test-results.md`, `known-limitations.md`
- Rust unit tests: `#[cfg(test)]` modules per store module + `cargo test`
- Integration tests: `src-tauri/tests/db_integration.rs`, `src-tauri/tests/phase2.rs`
- Frontend unit tests: `src/lib/folders.test.ts` (`npm test`)
- P2P/UI end-to-end tests after implementation

See `docs/testing/requirements-traceability.md` for the matrix format.
