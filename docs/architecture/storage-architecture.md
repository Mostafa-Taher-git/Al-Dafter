# Storage Architecture — v0.1.0 (Phase 8 docs)

See `database-architecture.md` for the unified SQLite model.

- **Managed files** (Part 18): user-chosen dirs; links + metadata in SQLite.
- **Backup destinations** (Part 23): local directories; integrity = file hash + `PRAGMA quick_check` after restore.
- **Settings**: `config/settings.json` (local-only; Part 2.2).
