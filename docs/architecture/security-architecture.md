# Security Architecture — v0.1.0 (Part 24, ADR-0001/0003/0006)

- No AI, no cloud, no external accounts (Part 24).
- Data-at-rest: SQLite local file; optional (Phase 8) file encryption key in OS keychain — see Part 24.
- DevSecOps: no secrets in Git (Part 37.7), `.gitignore` excludes data dirs.
- IPC: Tauri invoke requires a user gesture for sensitive ops where applicable (Phase 5+).

## Phase 1–2 notes

- Logging (Phase 1): `tauri-plugin-log`, writes to `logs/`, opt-out in settings.
