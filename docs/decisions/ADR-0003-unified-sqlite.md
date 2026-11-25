# ADR-0003 — Database: unified SQLite (v0.1, Phase 1)

**Status:** ACCEPTED (Phase 0)

## Context

The product is a personal digital workspace with relational-ish objects (workspaces, spaces, folders, documents, tasks, projects, tags, relations). We need:

- Local-first, offline, single-user DB.
- Fast local queries, FTS5 full-text search.
- Migrations.

## Decision

One unified SQLite database per user at `~/.local/share/AL-Dafter/data/al-dafter.sqlite3` (or platform equivalent), accessed via `rusqlite` (bundled) in Rust. FTS5 tables for search (Phase 1; see `docs/specifications/` for the initial set).

## Consequences

- Zero cloud dependency; all data stays on-device (Part 2.2).
- Migrations must be additive/rollback-safe; breaking changes require versioned migration scripts (`sqlite3 "PRAGMA user_version"` discipline, per ADR).
- Export/backup = database file + files dir; `PRAGMA quick_check` in tests.

## Phase 1 scope (v0.1)

Tables: `workspaces`, `objects` (base + JSON `content` blob), `tags`, `relations`, `settings`, `migration_log`.

See `docs/architecture/database-architecture.md`.
