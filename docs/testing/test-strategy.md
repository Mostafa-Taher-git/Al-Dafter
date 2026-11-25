# Test Strategy — v0.1.0

> Mandatory from start (Part 33, Part 37.2: no premature completion claims).

## 1. Unit tests (Rust)

Run: `cargo test` (Phase 1).
- Object creation/validation, property validation, tags, relations, rollups,
  recurrence (Phase 3), placement management, version handling (Phase 4),
  markdown round-trip (POC-001).

## 2. Integration tests (Rust)

`src-tauri/tests/`:
- SQLite persistence + migrations, workspace ops, file storage, backup/restore,
  notification processing.

## 3. Frontend tests (Vitest)

Run: `npm run test` (Phase 1).
- Component tests for Phase 5+ features; headless where possible.

## 4. P2P tests (Phase 9)

- Pairing, discovery, connection, bidirectional sync, conflict resolution,
  interrupted transfers, duplicate prevention.

## 5. UI tests (Phase 1+)

Actually launch the app and interact (Part 33 "A passing build is not proof of
usable functionality"). Manual verification per phase; automated UI tests later.

## 6. Evidence

Every phase records `docs/testing/test-results.md` entries with commands run
and outputs observed (Part 37.6).
