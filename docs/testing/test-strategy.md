# Test Strategy — v0.1.0

> Mandatory from start (Part 33, Part 37.2: no premature completion claims).

## 1. Unit tests (Rust)

Run: `cargo test` (Phase 1+).
- Implemented: schema/migrations, seed idempotency, workspaces, spaces, folders
  (nesting/cycles/guards), object types, object lifecycle, placements (home/link).
- Next: properties, tags, relations, rollups, recurrence (Phase 3), version
  handling (Phase 4), markdown round-trip (POC-001).

## 2. Integration tests (Rust)

`src-tauri/tests/`:
- `db_integration.rs` — SQLite persistence, schema version, reopen idempotency.
- `phase2.rs` — first-run seed, one object across two spaces, single-home invariant,
  trash/restore, `quick_check`.

## 3. Frontend tests (Vitest)

Run: `npm test` (Phase 2).
- `src/lib/folders.test.ts` — tree building, orphan/cycle safety, paths, subtrees.
- `src/lib/format.test.ts` — alias/title fallback and type labels.
- Component/E2E tests await jsdom + Testing Library or tauri-driver.

## 4. P2P tests (Phase 9)

- Pairing, discovery, connection, bidirectional sync, conflict resolution,
  interrupted transfers, duplicate prevention.

## 5. UI verification (Phase 1+)

Launching the app is not proof of usability (Part 33). Current evidence: process,
WebKit web process, frontend IPC log counts (`workspace_list`, `space_list`,
`object_type_list`, `app_status`) and real DB state. Visual/manual UI checks and
automated driving are blocked on this host (Wayland + screenshot denial); see
`known-limitations.md`.

## 6. Evidence

Every phase records `docs/testing/test-results.md` entries with commands run
and outputs observed (Part 37.6).
