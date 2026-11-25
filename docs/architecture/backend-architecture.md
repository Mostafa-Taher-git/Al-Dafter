# Backend Architecture — v0.1.0 (Phase 1, ADR-0001)

- Tauri 2; Rust commands in `src-tauri/src/commands.rs`.
- Modules: `core.rs` (storage paths), `log.rs`, `db.rs` (Phase 1, rusqlite), etc.
- Async commands where needed; `tauri::ipc::InvokeError` → `Result<T, String>` in v0.1.

## Phase 1 deliverables

- `src-tauri/src/db/mod.rs` — `Db` struct wrapping `Connection`, `open`, `query_rows`.
- Storage dirs via `core::data_dir()`.
