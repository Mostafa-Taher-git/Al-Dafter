# Roadmap Phase 1 — Application Foundation (Part 32, Phase 1)

Goal: runnable Linux dev build of AL-Dafter (native app, local config, logging, SQLite init).

## Deliverables

- Tauri 2 app shell (`tauri.conf.json`, `src-tauri/`).
- Storage dirs via `core::data_dir()`.
- Local config (`settings.json`), logging (`logs/`), SQLite init (`db/mod.rs`).
- DB migrations: `al-dafter.sqlite3`, `migration_log`.
- Commands: `app_status`, `db_open`, `db_quick_check` (v0.1).

## Steps

1. Cargo skeleton builds (`cargo check`).
2. `src-tauri/src/db.rs` — open connection, create schema.
3. Logging via tauri-plugin-log (optional, setting).
4. Windows build validation prepared (CI job; validate later).

## Requirements (Part 32)

CORE-001.

## Tests

`cargo test` unit tests (db open, migrations idempotent, quick_check ok).

## Status (Phase 1)

| Item | Status | Evidence |
|---|---|---|
| Skeleton builds | DONE | `cargo check` PASS — `Finished dev profile [unoptimized + debuginfo] target(s) in 1.09s` |
| Data dir creation | DONE | `src-tauri/src/core.rs` (`data_dir()`), wired in `setup` |
| SQLite init + migration | DONE | `src-tauri/src/db.rs` (`Db::open`, `init`, `migration_log`); `PRAGMA user_version = 1` |
| Commands (app_status, db_open, db_quick_check) | DONE | `src-tauri/src/commands.rs`, registered in `lib.rs` |
| Tests | DONE | `cargo test` PASS — 2 unit (db.rs) + 3 integration (tests/db_integration.rs) + 0 doc tests at Phase 1; current suite is larger (see Phase 2) |
| UI smoke | DONE | `npx tauri dev`: Vite 8.3.8 ready, cargo dev build, app process + `WebKitWebProcess` alive, data dirs created, SQLite file created, `PRAGMA quick_check` = ok (see docs/testing/test-results.md) |

## Smoke test commands (Phase 1)

```bash
# terminal A (optional): npx tauri dev
# smoke: invoke app_status via tauri; check logs/ dir + sqlite file in data dir
```
