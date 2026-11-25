# Backend Architecture — v0.3.0 (Phase 3, ADR-0001/0003)

Tauri 2 Rust core in `src-tauri/src/`. No background daemon, no network listener;
everything runs in-process for the single local user.

## Modules

| File | Responsibility |
|---|---|
| `lib.rs` | Tauri builder, command registration, startup setup (dirs, DB open/quick_check, seed, log) |
| `commands.rs` | IPC surface; each command opens the DB, calls one `store` function, maps errors to `String` |
| `core.rs` | Per-OS data dirs (`~/.local/share/AL-Dafter` on Linux), `open_db()` |
| `db.rs` | `Db` wrapper, pragmas (WAL, FK, busy_timeout), append-only migrations, `user_version`, `quick_check` |
| `model.rs` | Serde models (camelCase over IPC) |
| `formula.rs` | Safe deterministic formula lexer, parser, and AST evaluator (no eval/SQL) |
| `log.rs` | Append-only local log (`logs/app.log`); no telemetry, failures are ignored |
| `store/` | Repository functions over `&rusqlite::Connection` |

### Store layer

```
store/
├── mod.rs        # now_ms, new_id (UUIDv4), seed, RepoError/RepoResult
├── error.rs      # NotFound / Validation / Conflict / Sql
├── workspaces.rs
├── spaces.rs
├── folders.rs
├── types.rs
├── objects.rs
├── placements.rs
├── tags.rs       # Global, space-scoped, placement-local tags + merge
├── properties.rs # Reusable typed property definitions & values
├── relations.rs  # 1:1 / 1:N / M:N relations & bidirectional links
├── rollups.rs    # Relation aggregations (count, percent_checked, sum, avg, min, max)
└── databases.rs  # Hybrid databases, structured filters/sorts, 6 views, linked views
```

- Every store function takes `&Connection`; the caller owns the connection and any
  transaction (`unchecked_transaction` for multi-statement writes).
- IDs are UUIDv4 strings generated in Rust; timestamps are Unix milliseconds.
- Validation lives in the store (empty names, cross-space folder parents, cycles,
  unknown types, home-placement protection) so the UI cannot bypass it.
- Errors are typed in the store and flattened to `Result<T, String>` at the IPC
  boundary.

## Startup sequence (`lib.rs`)

1. Create `data/`, `config/`, `logs/` under the data dir.
2. Open/create `al-dafter.sqlite3`, apply pending migrations.
3. Run `PRAGMA quick_check`; abort startup on failure.
4. `store::ensure_seed` — first run creates **Personal** workspace + **Inbox** space.
5. Write `app started; schema vN` to the local log.

The DB is opened per command rather than shared, because `rusqlite::Connection` is
not `Sync`. WAL + `busy_timeout = 5000` keep concurrent reads safe.

## Commands (65)

- App/DB: `app_status`, `db_open`, `db_quick_check`
- Workspaces: `workspace_list/create/update/delete`
- Spaces: `space_list/create/update/delete`
- Folders: `folder_list/create/update/move/delete`
- Types: `object_type_list/create`
- Objects: `object_create/get/list/list_trashed/update/trash/restore/archive/unarchive/duplicate/move_home`
- Placements: `placement_list/add/update/remove`
- Tags: `tag_list/create/update/merge/delete/list_for_object/attach_object/detach_object/list_for_placement/attach_placement/detach_placement`
- Properties: `property_list_definitions/create_definition/update_definition/delete_definition/attach_to_type/list_for_type/set_value/list_for_object`
- Relations & Rollups: `relation_type_list/create`, `relation_link/unlink/list_for_object`, `rollup_list/create/evaluate_for_object`, `formula_validate`
- Databases & Views: `database_list/get/create/add_source/delete`, `database_view_create/update/delete`, `database_link_to_space/list_linked_in_space/unlink_from_space`, `database_query`

`workspace_list`, `space_list`, `object_type_list` and `app_status` append one log
line per call (counts only) so frontend IPC can be verified without a screenshot.

## Tests

- Unit: `#[cfg(test)]` in `db.rs`, `model.rs` and every store module.
- Integration: `tests/db_integration.rs` (schema/reopen), `tests/phase2.rs`
  (seed idempotency, cross-space lifecycle, single-home invariant).
- Run: `cargo test --manifest-path src-tauri/Cargo.toml` (26 tests at Phase 2).

## Deliberately deferred

- Full-text search (FTS5 tables exist in the schema, UI lands Phase 3).
- Background jobs, P2P transport (Phase 9), plugins (Phase 12).
- Windows-specific validation (needs a Windows host).
